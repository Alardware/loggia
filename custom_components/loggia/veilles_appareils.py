"""Les alertes des appareils sur le telephone : la tablette, la cuve, la voiture, l'encre (lot C2, ADR 0414).

Le jugement vit dans `appareils_alertes.py` (pur) ; ici, les EPISODES, par le mecanisme de l'ADR 0402 : une notification par
episode, a une etiquette stable (elle se remplace, jamais en double), retiree (`effacer`) quand la cause est reglee. Ce que
l'ecran dit deja, le telephone le dit aussi quand l'ecran est ferme.

  * C20 - la tablette murale sous 20 % qui ne charge pas : aux administrateurs, comme le rail ;
  * M4  - la cuve presque vide (10 %), et « commandez maintenant » quand la date de commande est atteinte, aux personnes a la
          maison ; la date vient de la pente de l'historique (`restant.js`, rejouee a l'identique), lu au plus toutes les six heures
          et seulement pour une cuve dont l'administrateur a saisi un delai de livraison ;
  * M8  - la voiture a brancher, le soir seulement, aux personnes a la maison ;
  * M13 - l'encre presque vide, aux personnes a la maison.

Un interrupteur par alerte, dans Parametres > Alertes (`loggia_alertes.appareils`), tous allumes tant qu'on ne les a pas coupes :
couper une alerte retire aussi sa notification en cours. Un passage par heure, un au demarrage de Home Assistant, et un des que
`loggia_alertes`, `loggia_cuves` ou `loggia_pas_voitures` change - l'interrupteur, la cuve designee, le velo sorti des voitures se voient tout de suite. Jamais une commande : on lit,
on previent. Une valeur muette ne ferme jamais un episode ; le mode « observer sans agir » (ADR 0004) simule le telephone ici
comme ailleurs. Un melange pour `LoggiaVeilles` (veilles.py), qui tient `signales` et ses ecritures."""
from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from homeassistant.core import callback

from . import appareils_alertes as aa
from .regles import etiquette

_LOGGER = logging.getLogger(__name__)

CLE_ALERTES = "loggia_alertes"
CLE_CUVES = aa.CLE_CUVES
CLE_PAS_VOITURES = aa.CLE_PAS_VOITURES
CLES_REJUGEES = frozenset({CLE_ALERTES, CLE_CUVES, CLE_PAS_VOITURES})

# Les quatre messages du telephone. Le nom est celui de l'appareil ; le niveau, en pourcentage entier.
MSG_TABLETTE = "{nom} : {n} %, pas sur secteur"
MSG_CUVE_BASSE = "{nom} : presque vide ({n} %)"
MSG_CUVE_COMMANDE = "{nom} : commandez maintenant"
MSG_VOITURE = "{nom} : {n} %, pas branchée"
MSG_ENCRE = "{nom} : encre presque vide"

# Les prefixes des cles d'episode gardees dans `signales` (veilles.py : PREFIXES_SIGNALES).
PREFIXES_APPAREILS = ("tablette:", "cuve:", "commande:", "voiture:", "encre:")
# Une cuve dite « presque vide » ne se tait qu'une fois remontee de cinq points ; une commande, quand il reste plus de trois jours
# au-dela du delai : une mesure qui oscille autour du seuil ne sonne pas toute la journee.
HYSTERESE_CUVE = 5
HYSTERESE_COMMANDE_J = 3
# L'historique d'une cuve n'est relu qu'au plus toutes les six heures : trente jours de points, pour une pente qui bouge lentement.
RELIRE_JOURS_S = 6 * 3600
JOURS_LUS = 30


class VeillesAppareils:
    """Le melange des alertes d'appareils : branche, juge, et debranche."""

    _rdv_appareils = None
    _defait_config_appareils = None
    _verrou_appareils = None
    # Les jours qui restent, par cuve : {appareil: (instant de la lecture, jours | None, niveau)}. En memoire.
    _jours_cuves: dict | None = None
    # L'entite que chaque episode surveille ({cle: entite}) : une lecture muette ne le ferme pas. En memoire.
    _suivi_appareils: dict | None = None

    # ── Brancher ─────────────────────────────────────────────────────────────────
    def _appareils_brancher(self) -> None:
        """Le passage de l'heure, et l'ecoute de la configuration generale. Une seule fois : un reabonnement ne les repose pas."""
        from datetime import timedelta

        from homeassistant.helpers.dispatcher import async_dispatcher_connect
        from homeassistant.helpers.event import async_track_time_interval

        from .store import SIGNAL_CONFIG

        if self._rdv_appareils is None:
            self._rdv_appareils = async_track_time_interval(self.hass, self._appareils_heure, timedelta(hours=1))
        if self._defait_config_appareils is None:
            self._defait_config_appareils = async_dispatcher_connect(self.hass, SIGNAL_CONFIG, self._appareils_config)

    def _appareils_debrancher(self) -> None:
        for nom in ("_rdv_appareils", "_defait_config_appareils"):
            defaire = getattr(self, nom, None)
            if defaire is not None:
                try:
                    defaire()
                except Exception:  # noqa: BLE001
                    _LOGGER.debug("Loggia veilles : %s deja retire", nom)
                setattr(self, nom, None)

    @callback
    def _appareils_heure(self, _now) -> None:
        self.hass.async_create_task(self._async_appareils())

    @callback
    def _appareils_config(self, info: Any) -> None:
        """Un interrupteur coupe ou allume, une cuve designee, un appareil sorti des voitures : on rejuge tout de suite."""
        communes = info.get("communes") if isinstance(info, dict) else None
        if isinstance(communes, (list, tuple, set)) and CLES_REJUGEES.intersection(communes) and not self._arrete:
            self.hass.async_create_task(self._async_appareils())

    # ── Lire la maison ───────────────────────────────────────────────────────────
    def _entrees_registre(self) -> dict[str, dict] | None:
        """La photo du registre que l'ecran a en main (l'index) : une entree par entite. None si le registre ne se lit pas : on ne
        sait pas, on ne juge pas."""
        try:
            from homeassistant.helpers import device_registry as dr
            from homeassistant.helpers import entity_registry as er

            registre = er.async_get(self.hass)
            appareils = dr.async_get(self.hass)
            entrees: dict[str, dict] = {}
            noms: dict[str, Any] = {}
            for e in list(registre.entities.values()):
                nom = None
                if e.device_id:
                    if e.device_id not in noms:
                        d = appareils.async_get(e.device_id)
                        noms[e.device_id] = (getattr(d, "name_by_user", None) or getattr(d, "name", None)) if d else None
                    nom = noms[e.device_id]
                categorie = getattr(e, "entity_category", None)
                entrees[e.entity_id] = {
                    "device": e.device_id, "platform": e.platform,
                    "classe": e.device_class or e.original_device_class or "",
                    "cle": getattr(e, "translation_key", None) or "",
                    "categorie": getattr(categorie, "value", categorie) or None,
                    "cachee": bool(getattr(e, "hidden_by", None)), "desactivee": bool(getattr(e, "disabled_by", None)),
                    "appareil": nom,
                }
            return entrees
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia veilles : registre illisible, les appareils ne sont pas juges ce tour", exc_info=True)
            return None

    # ── Juger ────────────────────────────────────────────────────────────────────
    async def _async_appareils(self) -> None:
        """Le passage : ce qui est vrai maintenant, puis les episodes. Un a la fois ; une panne de lecture le dit, sans rien casser."""
        if self._arrete:
            return
        if self._verrou_appareils is None:
            self._verrou_appareils = asyncio.Lock()
        async with self._verrou_appareils:
            try:
                await self._async_juger_appareils()
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Loggia veilles : les appareils n'ont pas pu etre juges")

    async def _async_juger_appareils(self) -> None:
        alertes = await self.store.async_get_shared(CLE_ALERTES, None)
        actifs = aa.interrupteurs(alertes)
        cuves = await self.store.async_get_shared(CLE_CUVES, None)
        pas_voitures = await self.store.async_get_shared(CLE_PAS_VOITURES, None)
        entrees = self._entrees_registre()
        if entrees is None:
            return
        etats = {s.entity_id: s for s in self.hass.states.async_all()}
        personnes = [s for i, s in etats.items() if i.startswith("person.")]
        maintenant = self._maintenant()
        nuit = aa.fait_nuit(etats.get("sun.sun"), maintenant.hour + maintenant.minute / 60)
        vrai = aa.causes(entrees, etats, personnes, cuves=cuves, nuit=nuit, actifs=actifs, pas_voitures=pas_voitures)
        if self._suivi_appareils is None:
            self._suivi_appareils = {}
        avant = set(self.signales)
        sortis = pas_voitures if isinstance(pas_voitures, dict) else {}

        await self._episodes("tablette:", "tablette", vrai["tablette"], self._dire_tablette, etats, renonce=lambda a: not actifs["tablette"])
        # La cuve : « presque vide » (10 %), puis « commandez maintenant » - pas les deux a la fois : une cuve vide se commande deja.
        basses = {a: x for a, x in vrai["cuve"].items() if x["basse"]}
        await self._episodes("cuve:", "cuve", basses, self._dire_cuve_basse, etats, renonce=lambda a: not actifs["cuve"],
                             tient=lambda a: (vrai["cuve"].get(a) or {}).get("niveau") is not None
                             and vrai["cuve"][a]["niveau"] <= aa.CUVE_BASSE + HYSTERESE_CUVE)
        commandes, a_peine = await self._commandes(vrai["cuve"], cuves, actifs.get("cuve", True))
        await self._episodes("commande:", "commande", commandes, self._dire_cuve_commande, etats, tient=lambda a: a in a_peine,
                             renonce=lambda a: not actifs["cuve"])
        await self._episodes("voiture:", "voiture", vrai["voiture"], self._dire_voiture, etats,
                             renonce=lambda a: not actifs["voiture"] or sortis.get(a) is True)
        await self._episodes("encre:", "encre", vrai["encre"], self._dire_encre, etats, renonce=lambda a: not actifs["encre"])
        if self.signales != avant:
            await self._async_garder()

    # ── Les cinq envois ───────────────────────────────────────────────────────────
    # Chacun dit son gabarit en toutes lettres (`MSG_*`), a la forme que `tests/python/test_lot16_alertes_traduites.py` lit : le texte
    # est traduit dans la langue de Home Assistant, jamais ecrit ici. Aux administrateurs pour la tablette, aux personnes a la maison
    # pour les autres ; l'etiquette est stable (la suivante remplace, `effacer` retire).
    async def _dire_tablette(self, appareil: str, x: dict) -> bool:
        return await self.regles.prevenir("veilles", "tablette", (MSG_TABLETTE, {"nom": x["nom"], "n": x["niveau"]}), motif=x["nom"],
                                          simuler=self._simule(), pour="admins", etiquette=etiquette("veilles", "tablette", appareil))

    async def _dire_cuve_basse(self, appareil: str, x: dict) -> bool:
        return await self.regles.prevenir("veilles", "cuve", (MSG_CUVE_BASSE, {"nom": x["nom"], "n": x["pct"]}), motif=x["nom"],
                                          simuler=self._simule(), pour="presents", etiquette=etiquette("veilles", "cuve", appareil))

    async def _dire_cuve_commande(self, appareil: str, x: dict) -> bool:
        return await self.regles.prevenir("veilles", "commande", (MSG_CUVE_COMMANDE, {"nom": x["nom"]}), motif=x["nom"],
                                          simuler=self._simule(), pour="presents", etiquette=etiquette("veilles", "commande", appareil))

    async def _dire_voiture(self, appareil: str, x: dict) -> bool:
        return await self.regles.prevenir("veilles", "voiture", (MSG_VOITURE, {"nom": x["nom"], "n": x["niveau"]}), motif=x["nom"],
                                          simuler=self._simule(), pour="presents", etiquette=etiquette("veilles", "voiture", appareil))

    async def _dire_encre(self, appareil: str, x: dict) -> bool:
        return await self.regles.prevenir("veilles", "encre", (MSG_ENCRE, {"nom": x["nom"]}), motif=x["nom"],
                                          simuler=self._simule(), pour="presents", etiquette=etiquette("veilles", "encre", appareil))

    async def _episodes(self, prefixe: str, regle: str, causes: dict[str, dict], dire, etats: dict, *, tient=None, renonce=None) -> None:
        """Un episode par appareil : la notification part une fois (une etiquette stable), puis se retire quand la cause est
        reglee. `tient(appareil)` : la cause a lache, mais pas franchement - l'episode reste ouvert. `renonce(appareil)` : quelqu'un a
        coupe l'alerte, ou sorti l'appareil des voitures - la notification part, meme si la valeur est muette (01/01, ADR 0448)."""
        for appareil, x in causes.items():
            cle = prefixe + appareil
            self._suivi_appareils[cle] = x.get("id")
            if cle in self.signales:
                continue
            dit = await dire(appareil, x)
            if dit:
                self.signales.add(cle)
        for cle in sorted(k for k in self.signales if k.startswith(prefixe)):
            appareil = cle[len(prefixe):]
            if appareil in causes:
                continue
            suivie = self._suivi_appareils.get(cle)
            muet = suivie is not None and aa.etat_lisible(etats.get(suivie)) is None
            voulu = renonce is not None and renonce(appareil)
            if not voulu and (muet or (tient is not None and tient(appareil))):
                continue
            self.signales.discard(cle)
            self._suivi_appareils.pop(cle, None)
            await self.regles.effacer("veilles", regle, etiquette("veilles", regle, appareil), motif="cause reglee", simuler=self._simule())

    # ── La date de commande d'une cuve ─────────────────────────────────────────────
    async def _commandes(self, cuves_vues: dict[str, dict], cuves: Any, actif: bool) -> tuple[dict, set]:
        """Les cuves dont la date de commande est atteinte : il reste moins de jours que le delai de livraison saisi. Rend
        (celles qui le sont, celles qui le restent encore de peu). Sans delai, ou sans estimation, aucune date n'est inventee."""
        atteintes: dict[str, dict] = {}
        a_peine: set[str] = set()
        if not actif:
            return atteintes, a_peine
        for appareil, x in cuves_vues.items():
            delai = aa.reglage_cuve(cuves, appareil)["delai"]
            if delai <= 0 or x["basse"] or x.get("suivi") is None or x.get("actuel") is None:
                continue
            jours = await self._jours_cuve(appareil, x)
            if jours is None or jours <= 0:
                continue
            if aa.commande_atteinte(jours, delai):
                atteintes[appareil] = {"nom": x["nom"], "id": x["suivi"]}
            if jours - delai <= HYSTERESE_COMMANDE_J:
                a_peine.add(appareil)
        return atteintes, a_peine

    async def _jours_cuve(self, appareil: str, x: dict) -> int | None:
        """Les jours qui restent a la cuve, de l'historique de trente jours - relu au plus toutes les six heures."""
        if self._jours_cuves is None:
            self._jours_cuves = {}
        maintenant = time.time()
        vu = self._jours_cuves.get(appareil)
        if vu and maintenant - vu[0] < RELIRE_JOURS_S and vu[2] == x["suivi"]:
            return vu[1]
        points = await self._points_cuve(x["suivi"], maintenant - JOURS_LUS * 86400, maintenant)
        jours = None
        if points:
            echelle = x.get("echelle") or 1
            points = [(t, v * echelle) for t, v in points] if echelle != 1 else points
            jours = aa.jours_restants(points, niveau=x["actuel"], saut=x["saut"])
        self._jours_cuves[appareil] = (maintenant, jours, x["suivi"])
        return jours

    async def _points_cuve(self, haid: str, debut: float, fin: float) -> list | None:
        """L'historique de la jauge de la cuve : [(secondes, valeur)], la valeur au debut comprise. None s'il ne se lit pas."""
        from datetime import datetime, timezone
        from functools import partial

        try:
            from homeassistant.components.recorder import get_instance, history

            lus = await get_instance(self.hass).async_add_executor_job(partial(
                history.state_changes_during_period, self.hass,
                datetime.fromtimestamp(debut, timezone.utc), datetime.fromtimestamp(fin, timezone.utc),
                haid, no_attributes=True, include_start_time_state=True))
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia veilles : historique de la cuve illisible", exc_info=True)
            return None
        points = []
        for e in (lus or {}).get(haid, []):
            quand = getattr(e, "last_updated", None)
            valeur = aa.nombre_de(e)
            if quand is not None and valeur is not None:
                points.append((quand.timestamp(), valeur))
        return points
