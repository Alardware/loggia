"""Les taches qui reviennent : « detartrer la cafetiere tous les 2 mois » (ADR 0401, M15).

Une tache de la liste todo de Home Assistant, rien d'autre
──────────────────────────────────────────────────────────
Aucune donnee n'est mise a part de la liste : la tache reste une tache de HA,
avec son titre et son echeance. Loggia ne tient ICI que sa frequence — tous les
`n` jours, semaines, mois ou ans —, rangee sous la liste et l'identifiant de
l'article. Retiree de HA, la tache perd sa frequence.

Ce qui se passe quand...
────────────────────────
  * la tache passe a « fait » (depuis Loggia, l'application de HA ou une
    automatisation : le serveur regarde la liste, pas l'ecran) : la MEME tache
    redevient « a faire », avec pour echeance le jour du « fait » + sa
    frequence. La fin de mois est ramenee au dernier jour (31 janvier + 1 mois
    = 28 ou 29 fevrier) ; 29 fevrier + 1 an = 28 fevrier ;
  * la remise a faire change la liste a son tour : le module la relit, ne
    trouve plus rien de fait, et s'arrete. Une seule passe a la fois par liste
    (`_en_cours`) : un evenement arrive pendant le travail ne le relance qu'une
    fois ;
  * une liste qui ne sait ni modifier ni dater (`supported_features`) : rien ne
    part, et la frequence ne se pose pas ;
  * Home Assistant redemarre : les listes qui ont une frequence sont relues, ce
    qui a ete fait pendant l'arret revient.

Ce module ne commande AUCUN appareil : il lit une liste, il met a jour ses
articles. La frequence est commune a la maison (une liste l'est) ; qui la pose
doit pouvoir piloter la liste.
"""
from __future__ import annotations

import calendar
import copy
import logging
from datetime import date
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback

from .entites import motif_de

if TYPE_CHECKING:  # l'annotation seule — les tests chargent ce module hors paquet
    from .store import LoggiaStore

_LOGGER = logging.getLogger(__name__)

CLE = "loggia_recurrences"
MODULE = "recurrences"

LISTE = motif_de(("todo",))
UNITES = ("jours", "semaines", "mois", "ans")
MAX_N = 120
MAX_REGLES = 200
MAX_TITRE = 250

# TodoListEntityFeature : creer, modifier, date d'echeance.
CREER, MODIFIER, DATE = 1, 4, 16


# ── Ce qui se calcule, sans Home Assistant ──────────────────────────────────

def liste_valide(haid: Any) -> bool:
    return isinstance(haid, str) and bool(LISTE.fullmatch(haid))


def _mois_plus(d: date, mois: int) -> date:
    """`d` plus `mois` mois, ramene au dernier jour du mois d'arrivee."""
    total = d.year * 12 + (d.month - 1) + mois
    annee, m = divmod(total, 12)
    m += 1
    return date(annee, m, min(d.day, calendar.monthrange(annee, m)[1]))


def ajouter(d: date, n: int, unite: str) -> date:
    """La date `n` `unite` apres `d` : la fin de mois est ramenee au dernier jour."""
    if unite == "jours":
        return date.fromordinal(d.toordinal() + n)
    if unite == "semaines":
        return date.fromordinal(d.toordinal() + 7 * n)
    if unite == "mois":
        return _mois_plus(d, n)
    if unite == "ans":
        return _mois_plus(d, 12 * n)
    raise ValueError("unite : jours, semaines, mois ou ans")


def regle_valide(n: Any, unite: Any) -> bool:
    return (isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= MAX_N and unite in UNITES)


def echeance_suivante(fait_le: date, regle: dict) -> date:
    """Le jour du « fait » + la frequence : « derniere fois + frequence »."""
    return ajouter(fait_le, regle["n"], regle["unite"])


def normaliser(brut: Any) -> dict[str, dict[str, dict[str, Any]]]:
    """La table relue du magasin : `{liste: {uid: {n, unite}}}`. Ce qui est
    illisible s'ecarte, le reste est garde."""
    propre: dict[str, dict[str, dict[str, Any]]] = {}
    if not isinstance(brut, dict):
        return propre
    total = 0
    for liste, articles in brut.items():
        if not liste_valide(liste) or not isinstance(articles, dict):
            continue
        for uid, r in articles.items():
            if not isinstance(uid, str) or not uid or not isinstance(r, dict) or not regle_valide(r.get("n"), r.get("unite")):
                continue
            if total >= MAX_REGLES:
                return propre
            propre.setdefault(liste, {})[uid] = {"n": r["n"], "unite": r["unite"]}
            total += 1
    return propre


def poser(table: dict, liste: str, uid: str, n: Any, unite: Any) -> dict:
    """Une NOUVELLE table avec cette frequence."""
    if not liste_valide(liste):
        raise ValueError("liste : une liste de taches")
    if not isinstance(uid, str) or not uid:
        raise ValueError("uid : un article")
    if not regle_valide(n, unite):
        raise ValueError("frequence : 1 a %d, en jours, semaines, mois ou ans" % MAX_N)
    neuve = copy.deepcopy(table or {})
    if sum(len(v) for v in neuve.values()) - (1 if uid in neuve.get(liste, {}) else 0) >= MAX_REGLES:
        raise ValueError("trop de taches qui reviennent")
    neuve.setdefault(liste, {})[uid] = {"n": n, "unite": unite}
    return neuve


def retirer(table: dict, liste: str, uid: str) -> dict:
    neuve = copy.deepcopy(table or {})
    if uid in neuve.get(liste, {}):
        del neuve[liste][uid]
        if not neuve[liste]:
            del neuve[liste]
    return neuve


def elaguer(table: dict, liste: str, presents: set[str]) -> dict:
    """Sans les articles que Home Assistant n'a plus : une tache retiree de HA
    perd sa frequence."""
    neuve = copy.deepcopy(table or {})
    for uid in [u for u in neuve.get(liste, {}) if u not in presents]:
        del neuve[liste][uid]
    if liste in neuve and not neuve[liste]:
        del neuve[liste]
    return neuve


def a_relancer(items: Any, regles: dict, fait_le: date) -> list[tuple[str, date]]:
    """Les articles FAITS qui ont une frequence : `[(uid, prochaine echeance)]`."""
    sortie: list[tuple[str, date]] = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict) or it.get("status") != "completed":
            continue
        uid = it.get("uid")
        if isinstance(uid, str) and uid in (regles or {}):
            sortie.append((uid, echeance_suivante(fait_le, regles[uid])))
    return sortie


def peut_reprogrammer(features: Any) -> bool:
    """Une liste qui sait modifier ET dater : sans l'un, la tache ne reviendrait pas."""
    return isinstance(features, int) and (features & MODIFIER) == MODIFIER and (features & DATE) == DATE


def peut_creer(features: Any) -> bool:
    return peut_reprogrammer(features) and (features & CREER) == CREER


# ── Le module ───────────────────────────────────────────────────────────────

class LoggiaRecurrences:
    """Tient les frequences et remet a faire une tache faite."""

    def __init__(self, hass: HomeAssistant, store: "LoggiaStore", regles=None) -> None:
        self.hass = hass
        self.store = store
        self.table: dict[str, dict[str, dict[str, Any]]] = {}
        self._en_cours: set[str] = set()
        self._rejouer: set[str] = set()
        self._ecoute = None
        self._au_demarrage = None
        from .regles import demarrer

        demarrer(hass, self, self._async_demarrer(), "recurrences")

    def _aujourdhui(self) -> date:
        from homeassistant.util import dt as dt_util

        return dt_util.now().date()

    async def _async_demarrer(self) -> None:
        self.table = normaliser(await self.store.async_get_shared(CLE, None))
        from homeassistant.helpers.start import async_at_started

        self._au_demarrage = async_at_started(self.hass, self._async_rattraper)
        self._ecoute = self.hass.bus.async_listen("state_changed", self._sur_changement)

    async def _async_rattraper(self, _hass=None) -> None:
        self._au_demarrage = None
        for liste in list(self.table):
            await self._async_traiter(liste)

    @callback
    def _sur_changement(self, event: Any) -> None:
        liste = (getattr(event, "data", None) or {}).get("entity_id")
        if isinstance(liste, str) and liste in self.table:
            self.hass.async_create_task(self._async_traiter(liste))

    # ── La passe d'une liste ───────────────────────────────────────────────
    async def _async_lire(self, liste: str) -> list[dict] | None:
        try:
            rep = await self.hass.services.async_call(
                "todo", "get_items", {"entity_id": liste}, blocking=True, return_response=True)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia recurrences : %s illisible", liste)
            return None
        items = ((rep or {}).get(liste) or {}).get("items") if isinstance(rep, dict) else None
        return items if isinstance(items, list) else None

    async def _async_traiter(self, liste: str) -> None:
        """Une passe : retire les frequences des articles disparus, remet a faire
        ceux qui viennent d'etre faits. Jamais deux passes en meme temps sur une
        liste ; un evenement arrive pendant la passe en demande UNE de plus."""
        if liste in self._en_cours:
            self._rejouer.add(liste)
            return
        self._en_cours.add(liste)
        try:
            while True:
                self._rejouer.discard(liste)
                await self._async_une_passe(liste)
                if liste not in self._rejouer:
                    break
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia recurrences : la passe de %s a echoue", liste)
        finally:
            self._en_cours.discard(liste)
            self._rejouer.discard(liste)

    async def _async_une_passe(self, liste: str) -> None:
        regles = self.table.get(liste)
        if not regles:
            return
        items = await self._async_lire(liste)
        if items is None:
            return
        presents = {it.get("uid") for it in items if isinstance(it, dict) and isinstance(it.get("uid"), str)}
        neuve = elaguer(self.table, liste, presents)
        if neuve != self.table:
            self.table = neuve
            await self._sauver()
            regles = self.table.get(liste)
            if not regles:
                return
        st = self.hass.states.get(liste)
        if st is None or not peut_reprogrammer((getattr(st, "attributes", None) or {}).get("supported_features")):
            return
        for uid, prochaine in a_relancer(items, regles, self._aujourdhui()):
            await self.hass.services.async_call(
                "todo", "update_item",
                {"entity_id": liste, "item": uid, "status": "needs_action", "due_date": prochaine.isoformat()},
                blocking=True)

    async def _sauver(self) -> None:
        await self.store.async_set_shared(CLE, copy.deepcopy(self.table))

    # ── Ce que l'interface lit et ecrit ────────────────────────────────────
    def async_etat(self) -> dict[str, Any]:
        return {"regles": copy.deepcopy(self.table)}

    async def async_creer(self, liste: Any, titre: Any, n: Any, unite: Any, premiere: Any = None,
                          controle: Any = None) -> dict[str, Any]:
        """Ajoute la tache a la liste (sa premiere echeance : celle qu'on donne,
        sinon aujourd'hui + la frequence) et lui donne sa frequence."""
        if not liste_valide(liste):
            raise ValueError("liste : une liste de taches")
        if not isinstance(titre, str) or not titre.strip() or len(titre) > MAX_TITRE:
            raise ValueError("titre : un texte court")
        if not regle_valide(n, unite):
            raise ValueError("frequence : 1 a %d, en jours, semaines, mois ou ans" % MAX_N)
        if controle is not None and not controle(liste):
            raise PermissionError("pas le droit de piloter %s" % liste)
        st = self.hass.states.get(liste)
        if st is None:
            raise ValueError("liste inconnue : %s" % liste)
        if not peut_creer((getattr(st, "attributes", None) or {}).get("supported_features")):
            raise ValueError("cette liste ne sait pas garder une tache qui revient")
        if premiere is None:
            echeance = ajouter(self._aujourdhui(), n, unite)
        else:
            try:
                echeance = date.fromisoformat(str(premiere))
            except ValueError as err:
                raise ValueError("premiere : une date") from err
        avant = await self._async_lire(liste)
        if avant is None:
            raise ValueError("la liste ne repond pas")
        connus = {it.get("uid") for it in avant if isinstance(it, dict)}
        await self.hass.services.async_call(
            "todo", "add_item", {"entity_id": liste, "item": titre.strip(), "due_date": echeance.isoformat()}, blocking=True)
        apres = await self._async_lire(liste)
        neufs = [it for it in (apres or []) if isinstance(it, dict) and isinstance(it.get("uid"), str)
                 and it["uid"] not in connus]
        # Le titre d'abord : deux ajouts presque en meme temps ne se confondent pas.
        choisi = next((it for it in neufs if it.get("summary") == titre.strip()), neufs[0] if neufs else None)
        if choisi is None:
            raise ValueError("la tache n'a pas ete retrouvee dans la liste")
        self.table = poser(self.table, liste, choisi["uid"], n, unite)
        await self._sauver()
        return self.async_etat()

    async def async_retirer(self, liste: Any, uid: Any, controle: Any = None) -> dict[str, Any]:
        if liste_valide(liste) and controle is not None and not controle(liste):
            raise PermissionError("pas le droit de piloter %s" % liste)
        if liste_valide(liste) and isinstance(uid, str):
            neuve = retirer(self.table, liste, uid)
            if neuve != self.table:
                self.table = neuve
                await self._sauver()
        return self.async_etat()

    @callback
    def async_arreter(self) -> None:
        if self._au_demarrage:
            self._au_demarrage()
            self._au_demarrage = None
        if self._ecoute:
            self._ecoute()
            self._ecoute = None
