"""La simulation de presence : la maison a l'air habitee pendant les vacances (lot B3, ADR 0404).

Quand la maison est en vacances, que personne n'y est et qu'un administrateur a
coche la case, quelques lampes « de vie » s'allument et s'eteignent a des heures
plausibles — celles que la lampe avait la semaine passee, un peu decalees, ou un
creneau tire au hasard faute d'historique. Le calcul du plan est dans
`habitee_calcul.py` ; ici vivent les ORDRES et leurs gardes.

Les gardes, dans l'ordre ou le code les tient
─────────────────────────────────────────────
  1. Rien ne part si la case n'est pas cochee (elle ne l'est jamais d'office)
     ET si la maison n'est pas en mode vacances ET si une personne suivie — celle
     de « Depart et retour » — peut dire qu'elle n'est pas rentree.
  2. Seulement les lampes « de vie » : celles de la maison (`lumieres_maison`),
     sans les veilleuses, sans les prises protegees, sans l'ampoule dont
     l'alimentation est coupee ; et, si l'utilisateur en designe, celles-la.
  3. Elle sait ce qu'ELLE a allume, et le garde sur le disque. A la fin d'un
     creneau, a l'arret, elle n'eteint que cela — et seulement si la lampe est
     encore allumee et tenue par elle. Une lampe deja allumee, ou reprise a la
     main entre-temps, n'est jamais touchee : la main gele (`regles.gele`) et
     la simulation lache la lampe.
  4. Elle s'arrete a l'instant ou quelqu'un rentre, ou ou le mode vacances se
     coupe, ou ou le mode invite s'allume : elle eteint ses lampes et ne
     relance rien de la journee.
  5. Le plan du jour se fait une fois par jour, au premier battement ou tout
     est reuni ; il s'ecrit au journal. Il est garde sur le disque : un
     redemarrage reprend le meme.
  6. Elle commande par `regles.agir`, au palier « presence » juste au-dessus
     du depart : elle peut rallumer une lampe que le depart a eteinte, et la
     nuit ne la rend pas. La surete — le danger, la fumee — reste au-dessus, et
     gagne toujours.
  7. « Observer sans agir » : aucun service n'est appele, le journal dit ce qui
     serait fait.
  8. Les rendez-vous du plan (un seul, le prochain) sont reposes a chaque
     demarrage. Un creneau dont l'heure est passee est SAUTE, jamais rattrape.

Ce que la simulation ne sait pas : si, pendant que Home Assistant etait arrete,
une lampe qu'elle avait allumee a ete eteinte puis rallumee a la main. Elle la
garde alors pour sienne et l'eteint a l'heure — rien de pire qu'une lampe de
vacances eteinte un peu tot.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from functools import partial
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback

from . import habitee_calcul as calcul
from .chauffage_config import SIGNAL_MAISON
from .lumieres_maison import (MUETS, a_epargner, async_alimentations, async_interrupteurs_declares, async_veilleuses,
                              attributs_des_lumieres, hors_tension_dans, lumieres_de_la_maison, par_service,
                              registre_de)
from .presence import CLE as CLE_PRESENCE
from .presence import invite_present, quelquun_est_la
from .prises_calcul import CLE as CLE_PRISES
from .prises_calcul import lire_config as lire_prises
from .regles import demarrer, entites_propres, est_entite, niveau

if TYPE_CHECKING:  # l'annotation seule — les tests chargent ce module hors paquet
    from .store import LoggiaStore

_LOGGER = logging.getLogger(__name__)

CLE = calcul.CLE
MODULE = calcul.MODULE
REGLE = calcul.REGLE

# Le palier « presence », cinq crans au-dessus du depart (80) : la simulation peut allumer ce que le depart a
# eteint et tient, et la nuit (60) ne la defait pas. La surete (100) reste au-dessus.
PRIORITE = niveau("presence", 5)

# Le temps qu'un rendez-vous peut arriver en retard sans que le creneau soit juge passe.
TOLERANCE_S = 120
# Une lampe injoignable a l'heure de l'eteindre est attendue au plus ce temps ; ensuite la simulation la lache.
ATTENTE_MUETTE_S = 2 * 3600
# Un ordre d'extinction refuse par Home Assistant est repete a chaque battement, trois fois au plus.
ESSAIS_MAX = 3
BATTEMENT = timedelta(seconds=60)

# Pourquoi la simulation s'arrete, ecrit EN ENTIER : c'est la cle de l'ecran (journalmots.js).
MOTIFS_ARRET = {
    "desactivee": "simulation désactivée",
    "pas_en_vacances": "le mode vacances est coupé",
    "quelqu_un_est_la": "quelqu’un est rentré",
    "invite": "mode invité allumé",
    "personne_suivie": "plus de personne suivie",
    "observation": "observation sans agir",
}

# Ce qu'un creneau dit de lui quand il n'a pas eu lieu, ou s'est arrete en route.
RAISON_PASSEE = "heure passée"
RAISON_ALLUMEE = "déjà allumée"
RAISON_ECARTEE = "lampe écartée"
RAISON_MUETTE = "lampe injoignable"
RAISON_RETENUE = "lampe retenue"
RAISON_ARRETEE = "simulation arrêtée"
RAISON_REPRISE = "lampe reprise"


class LoggiaHabitee:
    """Allume et eteint des lampes de vie pendant les vacances, a des heures plausibles."""

    # Valeur de CLASSE : un objet bati sans `__init__` la trouve quand meme.
    _interrupteurs: frozenset = frozenset()
    _arrete = False
    _au_demarrage = None
    _rdv = None
    _suivis = None
    _code = "desactivee"
    _depot = None

    def __init__(self, hass: HomeAssistant, store: "LoggiaStore", regles=None) -> None:
        self.hass = hass
        self.store = store
        self.regles = regles
        self.cfg: dict[str, Any] = calcul.config_defaut()
        # Le plan du jour : {"jour", "creneaux": [{lampe, debut, fin, source, etat, raison}]}, debut et fin en secondes.
        self.plan: dict[str, Any] | None = None
        # Les lampes que la simulation a allumees : {entite: {"depuis", "jusqua", "essais"[, "simule"]}}. Sur le disque.
        self.miennes: dict[str, dict[str, Any]] = {}
        # Les lampes de vie, telles qu'on les a lues la derniere fois : ce qu'on ecoute pour les mains.
        self._eligibles: list[str] = []
        self._possibles: list[str] = []
        self._verrou = asyncio.Lock()
        self._defait: list[Any] = []
        demarrer(hass, self, self._async_demarrer(), "habitee")

    # ── Le demarrage ───────────────────────────────────────────────────────
    async def _async_demarrer(self) -> None:
        self.cfg = await self.async_config()
        await self._async_lire_etat()
        # Le rattrapage attend que Home Assistant ait FINI de demarrer : une lampe pas encore creee par son
        # integration se lirait « absente » et la simulation la prendrait pour eteinte.
        from homeassistant.helpers.start import async_at_started

        self._au_demarrage = async_at_started(self.hass, self._async_rattraper)

    async def _async_rattraper(self, _hass=None) -> None:
        """Les rendez-vous sont reposes (garde 8) : ce que la simulation tenait, elle le tient encore, puis
        le point est fait comme a chaque battement — un creneau dont l'heure est passee est SAUTE."""
        self._au_demarrage = None
        if self._arrete:
            return
        reelles = [h for h, e in self.miennes.items() if not e.get("simule")]
        self.regles.tenir(MODULE, REGLE, reelles, PRIORITE)
        await self._async_evaluer("demarrage", redemarrage=True)

    # ── Ce que dit la configuration, la maison, les lampes ─────────────────
    async def async_config(self) -> dict[str, Any]:
        return calcul.lire_config(await self.store.async_get_shared(CLE, None))

    def _simule(self) -> bool:
        """Observer sans agir : le journal dit, rien ne bouge."""
        return bool((self.cfg.get("simulation") or {}).get("actif"))

    def _maintenant(self) -> datetime:
        from homeassistant.util import dt as dt_util

        return dt_util.now()

    def _etat_de(self, haid: str) -> str | None:
        st = self.hass.states.get(haid)
        return str(getattr(st, "state", "")).lower() if st is not None else None

    def _nom(self, haid: str) -> str:
        st = self.hass.states.get(haid)
        nom = (getattr(st, "attributes", None) or {}).get("friendly_name") if st is not None else None
        return str(nom) if nom else haid

    async def _async_conditions(self, maintenant: datetime) -> tuple[str, tuple[tuple[str, ...], str]]:
        """(le code de ce qui se passe, ce qu'il faut ecouter). `active` quand tout est reuni ; sinon la
        PREMIERE raison qui l'empeche — la case, les vacances, une personne suivie, un retour, un invite."""
        presence = await self.store.async_get_shared(CLE_PRESENCE, None)
        presence = presence if isinstance(presence, dict) else {}
        personnes = entites_propres(presence.get("personnes"))
        invite = (presence.get("invite") or {}).get("entite") if isinstance(presence.get("invite"), dict) else ""
        invite = invite if est_entite(invite) else ""
        ecoutes = (tuple(personnes), invite)
        if not self.cfg.get("actif"):
            return "desactivee", ecoutes
        if not calcul.en_vacances(await self.store.async_get_shared(calcul.CLE_CHAUFFAGE, None), maintenant):
            return "pas_en_vacances", ecoutes
        # Sans personne suivie, un retour ne se verrait pas : la simulation resterait allumee devant quelqu'un.
        if not personnes:
            return "personne_suivie", ecoutes
        if quelquun_est_la({h: self.hass.states.get(h) for h in personnes}, personnes):
            return "quelqu_un_est_la", ecoutes
        if invite and invite_present(self.hass.states, invite):
            return "invite", ecoutes
        return "active", ecoutes

    async def _async_eligibles(self) -> list[str]:
        """Les lampes que la simulation a le droit d'allumer (garde 2) : les lampes de la maison, sans les
        veilleuses (ni le groupe qui en contient une), sans les prises protegees, sans l'ampoule hors tension ;
        et, si l'utilisateur en a designe, celles-la parmi elles."""
        self._interrupteurs = frozenset(await async_interrupteurs_declares(self.store))
        try:
            attributs = attributs_des_lumieres(self.hass, self._interrupteurs)
            lumieres = lumieres_de_la_maison(attributs, registre_de(self.hass), self._interrupteurs)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Loggia habitee : lampes illisibles, la simulation n'allumera rien", exc_info=True)
            self._eligibles, self._possibles = [], []
            return []
        ecartees = a_epargner(attributs, await async_veilleuses(self.store))
        ecartees |= hors_tension_dans(self.hass, await async_alimentations(self.store))
        ecartees |= set(lire_prises(await self.store.async_get_shared(CLE_PRISES, None))["protegees"])
        choisies = set(self.cfg.get("lampes") or ())
        # Les possibles : de vie, avant la designation - ce que l'ecran propose a l'utilisateur de restreindre.
        self._possibles = sorted(h for h in lumieres if h not in ecartees)
        self._eligibles = [h for h in self._possibles if not choisies or h in choisies]
        return list(self._eligibles)

    # ── Un point : tout part d'ici ─────────────────────────────────────────
    async def _async_evaluer(self, raison: str = "battement", redemarrage: bool = False) -> None:
        """Le point de la simulation. Appele a chaque rendez-vous, a chaque battement (une minute), quand une
        personne ou l'invite change, quand le mode de la maison change, quand un reglage est ecrit. Un seul a
        la fois : le verrou garde les ordres de se croiser."""
        if self._arrete:
            return
        async with self._verrou:
            if self._arrete:
                return
            maintenant = self._maintenant()
            try:
                code, ecoutes = await self._async_conditions(maintenant)
                self._code = code
                if code == "active":
                    await self._async_planifier(maintenant)
                    await self._async_avancer(maintenant, redemarrage)
                else:
                    await self._async_arret(code)
                self._reecouter(ecoutes)
            except Exception:  # noqa: BLE001
                # Une erreur ne coupe ni le battement ni le rendez-vous : le prochain point reprend.
                _LOGGER.exception("Loggia habitee : le point (%s) a echoue", raison)
            finally:
                self._armer(maintenant)

    # ── Le plan du jour ────────────────────────────────────────────────────
    def _instant(self, maintenant: datetime, minute: int) -> float:
        """La minute (depuis minuit, heure murale) de CE jour, en secondes."""
        return maintenant.replace(hour=minute // 60, minute=minute % 60, second=0, microsecond=0).timestamp()

    def _heure(self, ts: float, maintenant: datetime) -> str:
        return datetime.fromtimestamp(ts, maintenant.tzinfo).strftime("%H:%M")

    async def _async_planifier(self, maintenant: datetime) -> None:
        """Le plan du jour, une fois par jour (garde 5) : fait au premier point ou tout est reuni, puis garde
        sur le disque. Un creneau deja commence est saute, jamais rattrape."""
        jour = maintenant.date()
        if self.plan is not None and self.plan.get("jour") == jour.isoformat():
            return
        lampes = await self._async_eligibles()
        historiques = await self._async_historiques(lampes, maintenant)
        ts = maintenant.timestamp()
        creneaux = []
        for c in calcul.construire_plan(jour, lampes, historiques, self.cfg["plage"]):
            creneau = {"lampe": c["lampe"], "debut": self._instant(maintenant, c["debut"]),
                       "fin": self._instant(maintenant, c["fin"]), "source": c["source"],
                       "etat": calcul.ATTENTE, "raison": ""}
            if creneau["debut"] <= ts:
                creneau["etat"], creneau["raison"] = calcul.SAUTE, RAISON_PASSEE
            creneaux.append(creneau)
        self.plan = {"jour": jour.isoformat(), "creneaux": creneaux}
        await self._async_garder()
        await self._async_noter_plan(maintenant)

    async def _async_noter_plan(self, maintenant: datetime) -> None:
        """Le plan du jour au journal de Loggia : qui s'allume, de quelle heure a quelle heure, et d'ou il vient."""
        creneaux = self.plan["creneaux"]
        a_venir: dict[str, list[str]] = {}
        for c in creneaux:
            if c["etat"] == calcul.ATTENTE:
                a_venir.setdefault(c["lampe"], []).append(
                    "%s–%s" % (self._heure(c["debut"], maintenant), self._heure(c["fin"], maintenant)))
        motif: list[Any] = []
        if any(c["source"] == "historique" for c in creneaux):
            n = self.cfg["jours_avant"]
            motif.append(("d’après il y a {n} jours", {"n": n}) if n > 1 else "d’après hier")
        if any(c["source"] == "hasard" for c in creneaux):
            motif.append("au hasard dans la plage")
        detail: Any = [("{lampe} : {creneaux}", {"lampe": self._nom(h), "creneaux": ", ".join(v)})
                       for h, v in sorted(a_venir.items())] or "Aucun créneau à venir aujourd’hui"
        await self.regles.noter(MODULE, "plan", "plan du jour", cibles=sorted(a_venir), motif=motif, detail=detail,
                                simule=self._simule())

    async def _async_historiques(self, lampes: list[str], maintenant: datetime) -> dict[str, Any]:
        """Pour chaque lampe, ses periodes d'allumage du jour de reference — ou None quand l'enregistreur n'en
        garde rien (pas d'historique, lampe neuve) : elle prend alors un creneau au hasard."""
        debut_min = calcul.minutes_de(self.cfg["plage"]["debut"])
        fin_min = calcul.minutes_de(self.cfg["plage"]["fin"])
        jours = timedelta(days=self.cfg["jours_avant"])
        debut = maintenant.replace(hour=debut_min // 60, minute=debut_min % 60, second=0, microsecond=0) - jours
        fin = maintenant.replace(hour=fin_min // 60, minute=fin_min % 60, second=0, microsecond=0) - jours
        sortie: dict[str, Any] = {}
        for haid in lampes:
            releves = await self._async_releves(haid, debut, fin)
            sortie[haid] = calcul.periodes_allumage(releves, debut, fin) if releves else None
        return sortie

    async def _async_releves(self, haid: str, debut: datetime, fin: datetime) -> list[tuple[datetime, str]] | None:
        """Les changements d'etat de la lampe entre `debut` et `fin`, relus de l'enregistreur de Home Assistant ;
        None s'il n'en garde rien ou n'est pas la."""
        try:
            from homeassistant.components.recorder import get_instance, history

            lus = await get_instance(self.hass).async_add_executor_job(partial(
                history.state_changes_during_period, self.hass, debut, fin, haid,
                no_attributes=True, include_start_time_state=True))
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia habitee : pas d'historique pour %s", haid, exc_info=True)
            return None
        releves = [(e.last_updated, e.state) for e in (lus or {}).get(haid, [])
                   if isinstance(getattr(e, "last_updated", None), datetime)]
        return releves or None

    # ── Avancer le plan : finir, puis commencer ────────────────────────────
    async def _async_avancer(self, maintenant: datetime, redemarrage: bool = False) -> None:
        ts = maintenant.timestamp()
        # Ce qui doit finir, d'abord : une lampe rendue peut etre reprise par le creneau suivant.
        dues = [h for h, e in self.miennes.items() if e["jusqua"] <= ts]
        if dues:
            await self._async_eteindre(dues, "fin du créneau")
        await self._async_commencer(ts, redemarrage)

    async def _async_commencer(self, ts: float, redemarrage: bool) -> None:
        if not self.plan:
            return
        tolerance = 0 if redemarrage else TOLERANCE_S
        modifie = False
        a_tenter = []
        for c in self.plan["creneaux"]:
            if c["etat"] != calcul.ATTENTE or c["debut"] > ts:
                continue
            modifie = True
            if ts - c["debut"] > tolerance or ts >= c["fin"]:
                c["etat"], c["raison"] = calcul.SAUTE, RAISON_PASSEE     # jamais rattrape (garde 8)
            else:
                a_tenter.append(c)
        if not a_tenter:
            if modifie:
                await self._async_garder()
            return
        eligibles = set(await self._async_eligibles())
        simule = self._simule()
        allumables = []
        for c in a_tenter:
            etat = self._etat_de(c["lampe"])
            if c["lampe"] not in eligibles:
                c["etat"], c["raison"] = calcul.SAUTE, RAISON_ECARTEE
            elif etat is None or etat in MUETS:
                c["etat"], c["raison"] = calcul.SAUTE, RAISON_MUETTE
            elif etat != "off":
                # Allumee avant nous : elle n'est pas a nous, et nous n'y touchons jamais (garde 3).
                c["etat"], c["raison"] = calcul.SAUTE, RAISON_ALLUMEE
            else:
                allumables.append(c)
        allumees: list[str] = []
        for domaine, service, lot in par_service([c["lampe"] for c in allumables], True):
            allumees += await self.regles.agir(MODULE, REGLE, domaine, service, lot, None, quoi="allumer",
                                               motif="simulation de présence", priorite=PRIORITE, tenir=True,
                                               jusqu_a_relacher=True, simuler=simule)
        for c in allumables:
            if c["lampe"] in allumees:
                c["etat"] = calcul.EN_COURS
                self.miennes[c["lampe"]] = {"depuis": ts, "jusqua": c["fin"], "essais": 0,
                                            **({"simule": True} if simule else {})}
            else:
                # Une main l'a touchee, ou une regle plus forte la tient : la simulation passe son tour.
                c["etat"], c["raison"] = calcul.SAUTE, RAISON_RETENUE
        await self._async_garder()

    async def _async_eteindre(self, haids: list[str], motif: str) -> list[str]:
        """Eteint, parmi `haids`, ce que la simulation a allume ET tient encore (garde 3). Rend ce qui est parti.

        Une lampe n'est eteinte que si elle est encore allumee, et si la simulation la tient encore : une
        main, une regle plus forte ou le gel l'ont reprise sinon — elle est alors LACHEE, pas eteinte. Une lampe
        injoignable est attendue ; un ordre refuse est repete, trois fois au plus."""
        reelles, virtuelles, quittees, terminees = [], [], [], []
        for h in haids:
            e = self.miennes.get(h)
            if e is None:
                continue
            if e.get("simule"):
                virtuelles.append(h)
                continue
            etat = self._etat_de(h)
            if etat is None or etat in MUETS:
                if self._maintenant().timestamp() - e["jusqua"] > ATTENTE_MUETTE_S:
                    quittees.append(h)
                continue
            if etat != "on" or not self.regles.tient(MODULE, REGLE, h):
                quittees.append(h)
                continue
            reelles.append(h)
        partis: list[str] = []
        for domaine, service, lot in par_service(reelles, False):
            partis += await self.regles.agir(MODULE, REGLE, domaine, service, lot, None, quoi="eteindre",
                                             motif=motif, priorite=PRIORITE, simuler=False)
        for domaine, service, lot in par_service(virtuelles, False):
            partis += await self.regles.agir(MODULE, REGLE, domaine, service, lot, None, quoi="eteindre",
                                             motif=motif, priorite=PRIORITE, simuler=True)
        for h in reelles:
            if h in partis:
                terminees.append(h)
            elif self.regles.gele(h) or not self.regles.tient(MODULE, REGLE, h):
                quittees.append(h)
            else:
                e = self.miennes[h]
                e["essais"] = e.get("essais", 0) + 1
                if e["essais"] >= ESSAIS_MAX:
                    quittees.append(h)
        finies = set(terminees) | set(quittees) | set(virtuelles)
        for h in finies:
            self.miennes.pop(h, None)
        if self.plan:
            for c in self.plan["creneaux"]:
                if c["etat"] == calcul.EN_COURS and c["lampe"] in finies:
                    c["etat"] = calcul.FINI
                    c["raison"] = RAISON_REPRISE if c["lampe"] in quittees else ""
        self.regles.relacher(MODULE, REGLE, cibles=finies)
        if finies:
            await self._async_garder()
        return partis

    async def _async_arret(self, code: str, simule: bool | None = None) -> None:
        """La simulation s'arrete (garde 4) : les lampes qu'elle a allumees s'eteignent, et ce qui restait du
        plan du jour est abandonne — rien ne se relance. Sans rien d'allume ni de prevu, rien ne se passe.
        `simule` : le mode dans lequel la ligne du journal se note — celui d'AVANT, quand un reglage vient de
        le changer."""
        restes = [c for c in (self.plan or {}).get("creneaux", []) if c["etat"] == calcul.ATTENTE]
        if not self.miennes and not restes:
            return
        motif = MOTIFS_ARRET.get(code, "simulation désactivée")
        partis = await self._async_eteindre(list(self.miennes), motif)
        for c in restes:
            c["etat"], c["raison"] = calcul.SAUTE, RAISON_ARRETEE
        if not partis:
            await self.regles.noter(MODULE, REGLE, "simulation arrêtée", motif=motif,
                                    simule=self._simule() if simule is None else simule)
        await self._async_garder()

    # ── Une main sur une lampe qu'on a allumee ─────────────────────────────
    def _perdre(self, haid: str) -> None:
        """La simulation lache cette lampe : une main, ou quelqu'un, l'a reprise. Ce qui s'est fait de son
        eclairage ne la regarde plus (garde 3)."""
        if self.miennes.pop(haid, None) is None:
            return
        self.regles.relacher(MODULE, REGLE, cibles=[haid])
        if self.plan:
            for c in self.plan["creneaux"]:
                if c["etat"] == calcul.EN_COURS and c["lampe"] == haid:
                    c["etat"], c["raison"] = calcul.FINI, RAISON_REPRISE
        self.hass.async_create_task(self._async_garder())

    def _sur_main(self, haid: str) -> None:
        """Le socle a vu une main se poser sur une lampe suivie."""
        if haid in self.miennes:
            self._perdre(haid)
            self.hass.async_create_task(self.regles.noter(MODULE, REGLE, RAISON_REPRISE, cibles=[haid], motif="main"))

    # ── Ce qu'on ecoute ────────────────────────────────────────────────────
    def _desabonner(self) -> None:
        for defaire in self._defait:
            try:
                defaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia habitee : abonnement deja retire")
        self._defait.clear()

    def _reecouter(self, ecoutes: tuple[tuple[str, ...], str]) -> None:
        """Les personnes et l'invite, le mode de la maison, les lampes (pour les mains), le battement. Rien
        du tout tant que la case est decochee et que rien n'est allume (garde 1) : la simulation ne coute
        alors pas un abonnement."""
        voulu = (ecoutes, tuple(sorted(set(self._eligibles) | set(self.miennes))))
        if self._suivis == voulu and self._defait:
            return
        self._desabonner()
        self._suivis = voulu
        if not (self.cfg.get("actif") or self.miennes):
            self.regles.suivre(MODULE, [])
            return
        from homeassistant.helpers.dispatcher import async_dispatcher_connect
        from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval

        (personnes, invite), lampes = voulu
        ids = list(personnes) + ([invite] if invite else []) + sorted(self.miennes)
        if ids:
            self._defait.append(async_track_state_change_event(self.hass, ids, self._sur_etat))
        self.regles.suivre(MODULE, lampes)
        self._defait.append(self.regles.ecouter_mains(self._sur_main))
        self._defait.append(async_dispatcher_connect(self.hass, SIGNAL_MAISON, self._sur_maison))
        self._defait.append(async_track_time_interval(self.hass, self._sur_battement, BATTEMENT))

    @callback
    def _sur_etat(self, event) -> None:
        """Une personne, l'invite ou une lampe que la simulation a allumee vient de changer."""
        data = getattr(event, "data", None) or {}
        haid = data.get("entity_id")
        if haid in self.miennes:
            neuf = data.get("new_state")
            etat = str(getattr(neuf, "state", "")).lower() if neuf is not None else ""
            if etat == "off":
                self._perdre(haid)          # eteinte par quelqu'un d'autre : elle n'est plus a nous
                return
            if etat in MUETS or self.miennes[haid]["jusqua"] > self._maintenant().timestamp():
                return                      # un attribut qui bouge, ou une lampe qui n'a pas fini
        self.hass.async_create_task(self._async_evaluer("etat"))

    @callback
    def _sur_maison(self, *_args) -> None:
        """Le mode de la maison vient de changer (le moteur du chauffage le dit)."""
        self.hass.async_create_task(self._async_evaluer("maison"))

    @callback
    def _sur_battement(self, _now=None) -> None:
        self.hass.async_create_task(self._async_evaluer("battement"))

    @callback
    def _sur_echeance(self, _now=None) -> None:
        self._rdv = None
        self.hass.async_create_task(self._async_evaluer("echeance"))

    def _desarmer(self) -> None:
        annule, self._rdv = self._rdv, None
        if annule is not None:
            try:
                annule()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia habitee : rendez-vous deja passe")

    def _armer(self, maintenant: datetime) -> None:
        """UN rendez-vous, le prochain : le debut d'un creneau, la fin d'une lampe allumee, ou minuit (le plan
        du lendemain). Repose a chaque point, et donc a chaque demarrage (garde 8)."""
        self._desarmer()
        if self._arrete or not (self.cfg.get("actif") or self.miennes):
            return
        ts = maintenant.timestamp()
        candidats = [e["jusqua"] for e in self.miennes.values()]
        for c in (self.plan or {}).get("creneaux", []):
            if c["etat"] == calcul.ATTENTE:
                candidats.append(c["debut"])
            elif c["etat"] == calcul.EN_COURS:
                candidats.append(c["fin"])
        minuit = (maintenant.replace(hour=0, minute=0, second=5, microsecond=0) + timedelta(days=1)).timestamp()
        quand = min([t for t in candidats + [minuit] if t > ts])
        from homeassistant.helpers.event import async_track_point_in_time

        self._rdv = async_track_point_in_time(self.hass, self._sur_echeance, datetime.fromtimestamp(quand, timezone.utc))

    # ── Ce qui reste sur le disque ─────────────────────────────────────────
    def _store_etat(self):
        if self._depot is None:
            from homeassistant.helpers.storage import Store

            self._depot = Store(self.hass, calcul.VERSION_ETAT, calcul.CLE_ETAT)
        return self._depot

    async def _async_lire_etat(self) -> None:
        """Le plan du jour et les lampes allumees avant l'arret. Illisible ou abime, on repart a vide : au pire
        un plan refait."""
        try:
            brut = await self._store_etat().async_load()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia habitee : etat illisible, on repart a vide")
            brut = None
        self.plan, self.miennes = calcul.lire_etat(brut)
        # Un creneau « en cours » n'a de sens que tant que la lampe est a nous.
        for c in (self.plan or {}).get("creneaux", []):
            if c["etat"] == calcul.EN_COURS and c["lampe"] not in self.miennes:
                c["etat"] = calcul.FINI

    async def _async_garder(self) -> None:
        """Ecrit le plan et les lampes allumees — tout de suite : une lampe allumee dont on perd la trace reste
        allumee toute la nuit. Les lampes du mode « observer sans agir » ne s'ecrivent pas : elles ne sont
        pas vraiment allumees."""
        ecrit = {"plan": self.plan,
                 "miennes": {h: {k: v for k, v in e.items() if k != "simule"}
                             for h, e in self.miennes.items() if not e.get("simule")}}
        try:
            await self._store_etat().async_save(ecrit)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia habitee : l'etat n'a pas ete enregistre")

    # ── Ce que l'interface lit et ecrit ────────────────────────────────────
    async def async_etat(self, user: Any = None) -> dict[str, Any]:
        """L'etat pour l'ecran, sous les droits de LECTURE du compte : une lampe qu'il ne peut pas lire n'y est pas."""
        from .discovery import _lecture_autorisee

        lecture = _lecture_autorisee(user)

        def lisible(haid: str) -> bool:
            return lecture is None or lecture(haid)

        code, ecoutes = await self._async_conditions(self._maintenant())
        eligibles = await self._async_eligibles()
        plan = None
        if self.plan is not None and self.plan.get("jour") == self._maintenant().date().isoformat():
            plan = {"jour": self.plan["jour"],
                    "creneaux": [dict(c) for c in self.plan["creneaux"] if lisible(c["lampe"])]}
        return {"config": self.cfg or await self.async_config(), "code": code, "simule": self._simule(),
                "lampes": [h for h in eligibles if lisible(h)], "possibles": [h for h in self._possibles if lisible(h)],
                "personnes": len(ecoutes[0]), "plan": plan,
                "en_cours": sorted(h for h in self.miennes if lisible(h)),
                "journal": await self.regles.journal(limite=40, module=MODULE)}

    async def async_enregistrer(self, patch: dict[str, Any]) -> dict[str, Any]:
        """Un reglage de l'ecran, ecrit d'un seul tenant sous le verrou du magasin. Le plan du jour se refait
        si ce qui le fait change. Passer a « observer sans agir » (ou en sortir) finit d'abord ce qui tournait,
        dans le mode ou ca tournait : la simulation repart de ce que la maison EST."""
        avant = self.cfg

        def changer(brut: Any) -> dict[str, Any]:
            return calcul.poser_patch(calcul.lire_config(brut), patch)

        cfg = await self.store.async_modifier_shared(CLE, changer)
        async with self._verrou:
            self.cfg = cfg
            if self._arrete:
                return cfg
            simulait = bool((avant.get("simulation") or {}).get("actif"))
            if simulait != self._simule():
                await self._async_arret("observation", simulait)
                self.plan = None
            elif calcul.plan_change(avant, cfg):
                self.plan = None
        await self._async_evaluer("reglage")
        return cfg

    @callback
    def async_arreter(self) -> None:
        """Un rechargement ou l'arret de Home Assistant : plus d'ecoute, plus de rendez-vous. Les lampes allumees
        ne sont PAS eteintes — elles restent sur le disque, et le demarrage suivant les reprend."""
        self._arrete = True
        annule, self._au_demarrage = self._au_demarrage, None
        if annule is not None:
            try:
                annule()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia habitee : attente du demarrage deja retiree")
        self._desarmer()
        self._desabonner()
