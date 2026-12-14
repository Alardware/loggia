"""Le confort par episodes, et UNE notification groupee (lot K, ADR 0413, K6 et K7).

Pourquoi ce module existe
─────────────────────────
« La chambre est a 14 °C depuis une heure » vaut une alerte ; « la chambre est passee a 15,9 °C » non. Le CO2 qui monte
quand on cuisine, l'humidite apres une douche, le bruit d'une fete : rien de tout cela ne vaut un telephone qui sonne
toutes les cinq minutes. Le composant juge donc la DUREE, et dit chaque probleme UNE fois (`confort_episodes.py`).

Ce qui se passe
───────────────
  Chaque famille — froid, humidite, CO2, particules, bruit — est ETEINTE tant que l'utilisateur ne l'a pas allumee
  (Parametres > Veilles). Allumee, elle juge CHAQUE piece de Home Assistant, avec ses capteurs reconnus par leur classe :
  un episode naît quand la mesure tient au-dela de son seuil pendant le delai de la famille, il ne se redit que si la
  mesure s'aggrave d'un pas (trois fois au plus), il finit une fois la mesure revenue de sa marge. Une ANNEXE (la piece
  de la configuration dont le reglage « Annexe » est a Oui) a ses seuils (5 °C de froid, jamais de bruit ni de CO2) ; une
  piece du DEHORS ne juge rien.

  Rien ne part chaque fois : UNE seule notification liste les problemes en cours (meme etiquette : la suivante remplace
  la precedente ; elle s'efface quand tout est revenu). Un nouvel episode attend cinq minutes avant de partir — le
  temps que d'autres le rejoignent. Rien dans les dix minutes qui suivent le demarrage de Home Assistant. Aux heures
  calmes, ou quand personne n'est a la maison, la liste attend : seul le DANGER passe (le gel, quand « Alerte critique »
  est cochee), seul et tout de suite, avec sa propre etiquette. Une famille « info » arrive sans sonner.

  Deux boutons sur le telephone, tenus ICI : « Reporter 4 h » cache ce qui est liste pendant quatre heures (cela revient
  s'il dure encore), « Compris » n'en parle plus tant que l'episode dure. Un compte sans application mobile n'a pas de
  bouton : `prevenir` ne met les boutons que sur les services `mobile_app_*`.

Ce module NE COMMANDE RIEN : il lit, il juge, il previent. La veille de chaleur d'une piece (veilles.py, C4) reste telle
qu'elle est installee, avec sa notification a elle ; la veille du CO2 de veilles.py, qui peut commander une ventilation,
aussi — elle est eteinte d'office, et la famille CO2 d'ici ne commande rien.
"""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback

from . import confort_episodes as ep
from . import surveillance
from .nombres import lu
from .presence import tous_absents
from .regles import SILENCIEUSE, demarrer, etiquette
from .textes import langue_serveur, traduire
from .unites import depuis_celsius, unite_temperature, vers_celsius

if TYPE_CHECKING:  # l'annotation seule — les tests chargent ce module hors paquet
    from .store import LoggiaStore

_LOGGER = logging.getLogger(__name__)

CLE = "loggia_confort"
CLE_ETAT = "loggia_confort_etat"
CLE_PRESENCE = "loggia_presence"
VERSION_ETAT = 1
MODULE = "confort"

# Un nouvel episode attend cinq minutes avant de partir ; rien dans les dix premieres minutes de Home Assistant ;
# « Reporter 4 h » cache quatre heures. Des valeurs de depart, jamais un reglage de l'ecran.
FENETRE_S = 300.0
DEMARRAGE_S = 600.0
REPORT_S = 4 * 3600.0
PAS_DU_TEMPS_S = 60
# Une maison a quelques dizaines de pieces au plus : un plafond, pas un reglage.
MAX_EPISODES = 200

PREFIXE_BOUTON = "LOGGIA_CONFORT_"
GROUPE = "groupe"

# Le telephone parle la langue du serveur (ADR 0070). Chaque gabarit est une constante du module : la garde des textes
# traduits (tests/python/test_lot16_alertes_traduites.py) les lit sur les envois eux-memes.
TITRE = "Loggia — confort"
MSG_GROUPE = "À surveiller : {liste}"
MSG_GEL = "{piece} : risque de gel, {v}"
# Les lignes de la liste et les titres des boutons : le module les traduit lui-meme (`traduire`), avant de les mettre dans
# la liste ; leurs cles vivent dans CLES_VOIX (scripts/textes_serveur.mjs).
LIGNES = {
    "froid": "{piece} : froid, {v}",
    "humidite": "{piece} : air humide, {v}",
    "co2": "{piece} : air confiné, {v}",
    "particules": "{piece} : particules, {v}",
    "bruit": "{piece} : bruyant, {v}",
}
BOUTON_REPORTER = "Reporter 4 h"
BOUTON_COMPRIS = "Compris"

UNITES = {"humidity": " %", "carbon_dioxide": " ppm", "pm25": " µg/m³", "pm10": " µg/m³", "sound_pressure": " dB"}
POINT_DECIMAL = ("en",)


def cle_de(zone: str, famille: str, classe: str) -> str:
    """L'identifiant d'un episode — celui qui voyage dans un bouton : lettres, chiffres, point, trait bas, tiret."""
    return f"{zone}.{famille}.{classe}"


def nombre_texte(valeur: float, decimales: int, langue: str) -> str:
    """Un nombre ecrit comme sa langue l'ecrit : « 14,5 » en francais, « 14.5 » en anglais."""
    texte = f"{valeur:.{decimales}f}"
    if "." in texte:
        texte = texte.rstrip("0").rstrip(".")
    return texte if langue in POINT_DECIMAL else texte.replace(".", ",")


class LoggiaConfort:
    """Juge le confort de chaque piece par episodes, et previent par une seule notification groupee."""

    def __init__(self, hass: HomeAssistant, store: "LoggiaStore", regles=None) -> None:
        self.hass = hass
        self.store = store
        # Le socle commun : l'envoi au telephone, son journal, ses boutons (regles.prevenir).
        self.regles = regles
        self.cfg: dict[str, Any] = ep.config_propre(None)
        # Les mesures qui ont depasse sans durer encore (`depuis`, en memoire seulement) et celles dont l'episode court.
        self._etats: dict[str, dict[str, Any]] = {}
        # Les episodes en cours : {cle: {famille, classe, zone, piece, valeur, debut, compris, reporte, envoye}}.
        self._eps: dict[str, dict[str, Any]] = {}
        # Ce que la notification groupee affiche : {cle: derniere valeur dite}.
        self._envoye: dict[str, float] = {}
        self._sale: float | None = None
        self._a_garder = False
        self._ne = self._horloge()
        self._depot = None
        self._verrou = asyncio.Lock()
        self._defait: list[Any] = []
        self._defait_boutons = None
        self._arrete = False
        demarrer(hass, self, self._async_demarrer(), MODULE)

    @staticmethod
    def _horloge() -> float:
        """L'heure, en secondes (remplacee dans les tests)."""
        return time.time()

    # ── Le demarrage, l'arret ──────────────────────────────────────────────
    async def _async_demarrer(self) -> None:
        self.cfg = await self.async_config()
        await self._async_lire_etat()
        boutons = getattr(self.regles, "ecouter_boutons", None)
        self._defait_boutons = boutons(PREFIXE_BOUTON, self._sur_bouton) if callable(boutons) else None
        from homeassistant.helpers.event import async_track_time_interval

        self._defait.append(async_track_time_interval(self.hass, self._sur_pas_du_temps, timedelta(seconds=PAS_DU_TEMPS_S)))

    async def _sur_pas_du_temps(self, _now=None) -> None:
        if not self._arrete:
            await self._async_evaluer()

    @callback
    def async_arreter(self) -> None:
        self._arrete = True
        if self._defait_boutons is not None:
            try:
                self._defait_boutons()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia confort : ecoute des boutons deja retiree")
            self._defait_boutons = None
        for defaire in self._defait:
            try:
                defaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia confort : desabonnement sans effet")
        self._defait.clear()

    # ── La configuration ───────────────────────────────────────────────────
    async def async_config(self) -> dict[str, Any]:
        return ep.config_propre(await self.store.async_get_shared(CLE, None))

    async def async_enregistrer(self, patch: dict[str, Any]) -> dict[str, Any]:
        """Relit la configuration (le rechargement passe un patch VIDE) ou y pose `patch` : `{"familles": {nom: {...}}}`,
        famille par famille ; ce qui n'est pas lisible reprend le defaut. La famille eteinte se tait aussitot."""
        if patch:
            nouveaux = patch.get("familles") if isinstance(patch, dict) and isinstance(patch.get("familles"), dict) else {}

            def changer(brut: Any) -> dict[str, Any]:
                cfg = ep.config_propre(brut)
                for nom, valeurs in nouveaux.items():
                    if nom in cfg["familles"] and isinstance(valeurs, dict):
                        cfg["familles"][nom] = ep.famille_propre({**cfg["familles"][nom], **valeurs}, nom)
                return cfg

            self.cfg = ep.config_propre(await self.store.async_modifier_shared(CLE, changer))
        else:
            self.cfg = await self.async_config()
        await self._async_evaluer()
        return self.cfg

    # ── Ce qui est garde sur disque ────────────────────────────────────────
    def _store_etat(self):
        if self._depot is None:
            from homeassistant.helpers.storage import Store

            self._depot = Store(self.hass, VERSION_ETAT, CLE_ETAT)
        return self._depot

    async def _async_lire_etat(self) -> None:
        """Les episodes en cours et ce que le telephone affiche. Illisible ou abime, on repart a vide et on le dit : au
        pire, un episode se redit."""
        try:
            brut = await self._store_etat().async_load()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia confort : etat illisible, on repart a vide")
            brut = None
        eps = brut.get("episodes") if isinstance(brut, dict) and isinstance(brut.get("episodes"), dict) else {}
        for cle, e in list(eps.items())[:MAX_EPISODES]:
            if not isinstance(cle, str) or not isinstance(e, dict):
                continue
            famille, classe = e.get("famille"), e.get("classe")
            if famille not in ep.FAMILLES or classe not in ep.FAMILLES[famille]["mesures"]:
                continue
            debut, dit = lu(e.get("debut")), lu(e.get("valeur"))
            if debut is None or dit is None:
                continue
            self._eps[cle] = {"famille": famille, "classe": classe, "zone": str(e.get("zone") or ""),
                              "piece": str(e.get("piece") or "")[:80], "valeur": dit, "debut": debut,
                              "compris": e.get("compris") is True, "reporte": lu(e.get("reporte")) or 0.0,
                              "envoye": e.get("envoye") is True}
            self._etats[cle] = {"depuis": None, "debut": debut, "dit": dit, "n": int(lu(e.get("n")) or 0)}
        envoye = brut.get("envoye") if isinstance(brut, dict) and isinstance(brut.get("envoye"), dict) else {}
        self._envoye = {k: v for k, v in ((k, lu(v)) for k, v in envoye.items()) if isinstance(k, str) and v is not None}

    async def _async_garder(self) -> None:
        try:
            await self._store_etat().async_save({
                "episodes": {cle: {**e, "n": (self._etats.get(cle) or {}).get("n", 0)} for cle, e in self._eps.items()},
                "envoye": dict(self._envoye)})
            self._a_garder = False
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia confort : etat non enregistre")

    # ── Ce que Home Assistant dit ──────────────────────────────────────────
    def _pieces(self) -> dict | None:
        """Les pieces et leurs capteurs (`confort_episodes.mesures_par_piece`) ; None si le registre ne se lit pas — on ne
        juge rien plutot que de croire toutes les pieces disparues."""
        try:
            from homeassistant.helpers import area_registry as ar
            from homeassistant.helpers import device_registry as dr
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
            appareils = dr.async_get(self.hass)
            zones = ar.async_get(self.hass)
        except Exception:  # noqa: BLE001
            return None

        def zone_appareil(device_id):
            fiche = appareils.async_get(device_id) if device_id else None
            return getattr(fiche, "area_id", None)

        def nom_zone(zone):
            return getattr(zones.async_get_area(zone), "name", None)

        def attributs(haid):
            return getattr(self.hass.states.get(haid), "attributes", None) or {}

        try:
            return ep.mesures_par_piece(entrees, zone_appareil, nom_zone, attributs)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Loggia confort : pieces illisibles, rien n'est juge ce tour", exc_info=True)
            return None

    def _releve(self, haid: str, classe: str) -> float | None:
        """La mesure d'un capteur, dans l'unite que l'ecran lit (°C pour la temperature), ou None si elle ne dit rien."""
        st = self.hass.states.get(haid)
        valeur = lu(getattr(st, "state", None)) if st is not None else None
        if valeur is None:
            return None
        attrs = getattr(st, "attributes", None) or {}
        unite = attrs.get("unit_of_measurement")
        if classe == "temperature":
            return vers_celsius(valeur, "F" if unite in ("°F", "F") else "C")
        return valeur if ep.unite_admise(classe, unite) else None

    def _consignes(self, piece: dict[str, Any]) -> list[float]:
        """Les consignes des `climate` de la piece qui ne sont pas eteints, en °C : ce que la maison veut atteindre."""
        out = []
        for haid in piece.get("climats") or ():
            st = self.hass.states.get(haid)
            if st is None or str(getattr(st, "state", "")).lower() in ep.ETATS_ETEINTS:
                continue
            c = lu((getattr(st, "attributes", None) or {}).get("temperature"))
            if c is not None:
                out.append(vers_celsius(c, unite_temperature(self.hass)))
        return out

    async def _classement(self, pieces: dict) -> tuple[set, set]:
        """(dehors, annexes) : les zones que la configuration des pieces range ainsi."""
        try:
            rooms = await self.store.async_get_shared("loggia_rooms", None)
        except Exception:  # noqa: BLE001
            rooms = None
        rooms = rooms if isinstance(rooms, list) else []
        return surveillance.zones_dehors(pieces, rooms), ep.zones_annexes(pieces, rooms)

    def _texte_valeur(self, classe: str, valeur: float) -> str:
        langue = langue_serveur(self.hass)
        if classe == "temperature":
            unite = unite_temperature(self.hass)
            return nombre_texte(depuis_celsius(valeur, unite), 1, langue) + " °" + unite
        return nombre_texte(valeur, 0, langue) + UNITES.get(classe, "")

    # ── Le jugement ────────────────────────────────────────────────────────
    async def _async_evaluer(self, maintenant: float | None = None) -> None:
        """Un tour : chaque mesure d'une famille allumee est jugee, puis ce qui doit se dire se dit."""
        async with self._verrou:
            now = self._horloge() if maintenant is None else maintenant
            allumees = any(c.get("actif") for c in self.cfg["familles"].values())
            if not allumees and not self._eps and not self._envoye:
                return
            pieces = self._pieces() if allumees or self._eps else {}
            if pieces is None:
                return
            dehors, annexes = await self._classement(pieces) if pieces else (set(), set())
            vus: set[str] = set()
            for zone, piece in pieces.items():
                if zone in dehors:
                    continue
                for famille, spec in ep.FAMILLES.items():
                    for classe in spec["mesures"]:
                        regle = ep.reglage(self.cfg, famille, classe, zone in annexes)
                        if regle is None or classe not in piece["capteurs"]:
                            continue
                        if famille == "froid" and zone not in annexes:
                            regle["seuil"] = ep.seuil_froid(regle["seuil"], self._consignes(piece))
                        cle = cle_de(zone, famille, classe)
                        vus.add(cle)
                        valeur = ep.valeur_de_piece(classe, [self._releve(h, classe) for h in piece["capteurs"][classe]])
                        etat, evt = ep.evaluer(self._etats.get(cle), valeur, regle, now)
                        self._etats[cle] = etat
                        await self._async_evenement(cle, evt, famille, classe, zone, piece["nom"], etat, now)
            # Ce qui ne se juge plus (famille eteinte, piece partie, capteur retire) se termine sans bruit.
            for cle in [c for c in self._eps if c not in vus]:
                await self._async_evenement(cle, "fini", None, None, None, None, None, now)
            for cle in [c for c in self._etats if c not in vus and c not in self._eps]:
                self._etats.pop(cle, None)
            await self._async_montrer(now)
            if self._a_garder:
                await self._async_garder()

    async def _async_evenement(self, cle, evt, famille, classe, zone, nom, etat, now) -> None:
        if evt == "nait" and len(self._eps) < MAX_EPISODES:
            self._eps[cle] = {"famille": famille, "classe": classe, "zone": zone, "piece": nom, "valeur": etat["dit"],
                              "debut": etat["debut"], "compris": False, "reporte": 0.0, "envoye": False}
            self._a_garder = True
        elif evt == "aggrave" and cle in self._eps:
            self._eps[cle].update(valeur=etat["dit"], envoye=False)
            self._a_garder = True
        elif evt == "fini":
            fini = self._eps.pop(cle, None)
            self._etats.pop(cle, None)
            self._a_garder = True
            if fini is not None and fini["envoye"]:
                await self.regles.effacer(MODULE, "gel", etiquette(MODULE, "gel", cle), motif=fini["piece"])

    # ── Ce qui se dit ──────────────────────────────────────────────────────
    def _boutons(self, cible: str) -> list[dict[str, str]]:
        langue = langue_serveur(self.hass)
        return [{"action": PREFIXE_BOUTON + "REPORTER_" + cible, "title": traduire(BOUTON_REPORTER, langue)},
                {"action": PREFIXE_BOUTON + "COMPRIS_" + cible, "title": traduire(BOUTON_COMPRIS, langue)}]

    def _lignes(self, cles: list[str]) -> str:
        """La liste des problemes, une ligne chacun, dans la langue du serveur."""
        langue = langue_serveur(self.hass)
        lignes = []
        for cle in cles:
            e = self._eps[cle]
            lignes.append(traduire((LIGNES[e["famille"]], {"piece": e["piece"], "v": self._texte_valeur(e["classe"], e["valeur"])}), langue))
        return "\n".join(lignes)

    async def _personne(self) -> bool:
        """Personne a la maison : les personnes de la presence, sinon toutes celles de Home Assistant."""
        cfg = await self.store.async_get_shared(CLE_PRESENCE, None)
        personnes = list((cfg or {}).get("personnes") or []) if isinstance(cfg, dict) else []
        if not personnes:
            personnes = list(self.hass.states.async_entity_ids("person"))
        return tous_absents(self.hass.states, personnes)

    async def _async_taire(self, now: float) -> bool:
        """Le groupe doit-il attendre ? Les dix minutes du demarrage, les heures calmes, la maison vide."""
        return now - self._ne < DEMARRAGE_S or await self.regles.calme() or await self._personne()

    async def _async_montrer(self, now: float) -> None:
        """Le danger part seul, tout de suite ; le reste se range dans la liste, qui part avec sa fenetre."""
        immediat = False
        for cle, e in list(self._eps.items()):
            if e["reporte"] and e["reporte"] <= now:
                e["reporte"], immediat = 0.0, True
                self._a_garder = True
        for cle, e in list(self._eps.items()):
            if ep.FAMILLES[e["famille"]]["gravite"] != "critique":
                continue
            visible = not e["compris"] and not e["reporte"]
            marque = etiquette(MODULE, "gel", cle)
            if visible and not e["envoye"]:
                parti = await self.regles.prevenir(
                    MODULE, "gel", (MSG_GEL, {"piece": e["piece"], "v": self._texte_valeur(e["classe"], e["valeur"])}),
                    titre=TITRE, critique=True, pour="presents", etiquette=marque, data={"actions": self._boutons(cle)})
                # Envoye ou personne a qui parler : dans les deux cas, on ne le redit pas a chaque tour.
                e["envoye"] = True
                self._a_garder = True
                _LOGGER.debug("Loggia confort : gel de %s, envoi %s", e["piece"], "parti" if parti else "sans destinataire")
            elif not visible and e["envoye"]:
                await self.regles.effacer(MODULE, "gel", marque, motif=e["piece"])
                e["envoye"] = False
                self._a_garder = True
        zones_gel = {e["zone"] for e in self._eps.values() if e["famille"] == "gel"}
        courant = {cle: e["valeur"] for cle, e in self._eps.items()
                   if ep.FAMILLES[e["famille"]]["gravite"] != "critique" and not e["compris"] and not e["reporte"]
                   and not (e["famille"] == "froid" and e["zone"] in zones_gel)}
        sale = (now - FENETRE_S) if immediat else self._sale
        action, self._sale = ep.decider_groupe(courant, self._envoye, sale, now, FENETRE_S,
                                               await self._async_taire(now) if courant and not self._envoye_a_jour(courant) else False)
        if action == "effacer":
            await self.regles.effacer(MODULE, GROUPE, etiquette(MODULE, GROUPE), motif="liste vide")
            self._envoye = {}
            self._a_garder = True
        elif action in ("envoyer", "mettre_a_jour"):
            cles = sorted(courant, key=lambda c: (self._eps[c]["piece"].casefold(), c))
            liste = self._lignes(cles)
            # Info seule, ou simple correction de la liste : elle arrive sans sonner.
            silencieux = action == "mettre_a_jour" or all(ep.FAMILLES[self._eps[c]["famille"]]["gravite"] == "info" for c in cles)
            data: dict[str, Any] = {"actions": self._boutons(GROUPE)}
            if silencieux:
                data = {**SILENCIEUSE, **data}
            await self.regles.prevenir(MODULE, GROUPE, (MSG_GROUPE, {"liste": liste}), titre=TITRE, pour="presents",
                                       etiquette=etiquette(MODULE, GROUPE), data=data)
            self._envoye = dict(courant)
            self._a_garder = True

    def _envoye_a_jour(self, courant: dict[str, float]) -> bool:
        return courant == self._envoye

    # ── Les boutons du telephone ───────────────────────────────────────────
    async def _sur_bouton(self, reste: str, user_id: str | None) -> None:
        """« Reporter 4 h » ou « Compris » : `reste` = `<REPORTER|COMPRIS>_<groupe | episode>`. Rien n'est lu qui ne soit un
        episode que Loggia suit encore ; le compte vient du contexte de l'evenement, et doit exister."""
        geste, _, cible = reste.partition("_")
        if geste not in ("REPORTER", "COMPRIS"):
            return
        cles = [c for c in self._eps if c in self._envoye] if cible == GROUPE else ([cible] if cible in self._eps else [])
        if not cles or not user_id:
            return
        try:
            utilisateur = await self.hass.auth.async_get_user(user_id)
        except Exception:  # noqa: BLE001
            utilisateur = None
        if utilisateur is None or not getattr(utilisateur, "is_active", True):
            return
        now = self._horloge()
        for cle in cles:
            if geste == "COMPRIS":
                self._eps[cle]["compris"] = True
            else:
                self._eps[cle]["reporte"] = now + REPORT_S
        self._a_garder = True
        async with self._verrou:
            await self._async_montrer(now)
            if self._a_garder:
                await self._async_garder()

    # ── Ce que l'interface lit ─────────────────────────────────────────────
    async def async_etat(self) -> dict[str, Any]:
        """Les familles et leurs reglages, ce qui dure en ce moment, et les pieces qui portent chaque mesure."""
        pieces = self._pieces() or {}
        dehors, annexes = await self._classement(pieces) if pieces else (set(), set())
        capteurs = {nom: sorted(p["nom"] for z, p in pieces.items() if z not in dehors
                                and any(c in p["capteurs"] for c in ep.FAMILLES[nom]["mesures"]))
                    for nom in ep.CONFIGURABLES}
        episodes = [{"id": cle, "famille": e["famille"], "classe": e["classe"], "piece": e["piece"],
                     "valeur": round(e["valeur"], 1), "texte": self._texte_valeur(e["classe"], e["valeur"]),
                     "depuis": e["debut"], "gravite": ep.FAMILLES[e["famille"]]["gravite"],
                     "compris": e["compris"], "reporte": e["reporte"] or None}
                    for cle, e in sorted(self._eps.items(), key=lambda kv: (kv[1]["piece"].casefold(), kv[0]))]
        return {"config": self.cfg, "capteurs": capteurs, "episodes": episodes,
                "annexes": sorted(pieces[z]["nom"] for z in annexes), "affiche": len(self._envoye)}
