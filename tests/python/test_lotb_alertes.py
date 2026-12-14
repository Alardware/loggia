"""Lot B (ADR 0402), alertes de danger : « Je m'en occupe », la repetition, le retrait.

Ce qui compte :
  * un danger porte un bouton « Je m'en occupe » et une etiquette stable ; une porte ou un sabotage, non ;
  * sans reponse, le serveur redit le danger toutes les 5 minutes, 3 fois au plus, puis se tait ;
  * UN appui — d'un compte qui existe, sur un danger que Loggia suit — arrete tout pour tous et retire la notification ;
  * un danger qui passe retire sa notification, mais jamais celle qu'un capteur qui bat va devoir refaire ;
  * le danger part seul et tout de suite : rien de tout cela ne le retarde.
"""
from __future__ import annotations

import asyncio
import sys
from datetime import datetime

import pytest

from conftest import FauxStore, charger


def lancer(coro):
    return asyncio.run(coro)


class FauxEtat:
    def __init__(self, entity_id, state, attributes=None):
        self.entity_id = entity_id
        self.state = state
        self.attributes = attributes or {}


class FauxEtats:
    def __init__(self, table):
        self.table = dict(table)

    def get(self, haid):
        return self.table.get(haid)

    def async_all(self, domaine):
        return [s for h, s in self.table.items() if h.startswith(domaine + ".")]


class FauxServices:
    def __init__(self):
        self.appels = []

    def has_service(self, domaine, service):
        return domaine == "notify" and service == "mobile_app_pixel"

    def async_services(self):
        return {"notify": {"mobile_app_pixel": object()}}

    async def async_call(self, domaine, service, data, blocking=False, context=None):
        self.appels.append((domaine, service, dict(data)))


class FauxBus:
    def async_listen(self, *_a, **_k):
        return lambda: None


class Compte:
    def __init__(self, name, is_active=True):
        self.name = name
        self.is_active = is_active


class FauxAuth:
    comptes = {"u1": Compte("Alice"), "u2": Compte("Bob", is_active=False)}

    async def async_get_user(self, uid):
        return self.comptes.get(uid)


class FauxConfig:
    language = "fr"


class FauxHass:
    def __init__(self, etats):
        self.states = FauxEtats(etats)
        self.services = FauxServices()
        self.bus = FauxBus()
        self.auth = FauxAuth()
        self.config = FauxConfig()
        self.taches = []

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro

    def abandonner(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            coro.close()


class Rendezvous:
    """`async_call_later` sans attendre : garde le delai et le rappel."""

    def __init__(self):
        self.poses = {}
        self._n = 0

    def __call__(self, hass, delai, rappel):
        if not rappel.__qualname__.startswith("LoggiaAlertes"):
            return lambda: None  # l'ecriture differee du journal n'est pas notre affaire
        self._n += 1
        cle = self._n
        self.poses[cle] = (delai, rappel)
        return lambda: self.poses.pop(cle, None)

    def sonner(self):
        cle = max(self.poses)
        _delai, rappel = self.poses.pop(cle)
        rappel(None)


FUMEE = FauxEtat("binary_sensor.cuisine_fumee", "on", {"device_class": "smoke", "friendly_name": "Fumée cuisine"})
PORTE = FauxEtat("binary_sensor.entree", "on", {"device_class": "door", "friendly_name": "Porte d'entrée"})
ALARME = FauxEtat("alarm_control_panel.maison", "triggered", {"friendly_name": "Alarme"})
SOUS_FUMEE = {FUMEE.entity_id: FUMEE}
BOUTON_FUMEE = "fumee_binary_sensor.cuisine_fumee"
ETIQUETTE_FUMEE = "loggia-alertes-fumee-binary_sensor.cuisine_fumee"


@pytest.fixture
def module():
    return charger("alertes")


@pytest.fixture
def rdv(monkeypatch):
    r = Rendezvous()
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_call_later", r, raising=False)
    return r


@pytest.fixture
def horloge(module, monkeypatch):
    t = [10_000.0]
    monkeypatch.setattr(module.time, "monotonic", lambda: t[0])
    return t


@pytest.fixture
def creer(module, store_module, rdv, horloge):
    regles_module = charger("regles")
    faits = []

    def fabrique(config=None, etats=None):
        cfg = {"actif": True, "service": "mobile_app_pixel", "cooldown_min": 5,
               "categories": {c: True for c in ("fumee", "gaz", "co", "fuite", "alarme", "portes")}}
        cfg.update(config or {})
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": {"loggia_alertes": cfg}, "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        a = module.LoggiaAlertes.__new__(module.LoggiaAlertes)
        a._hass = FauxHass(etats or {})
        a._store = magasin
        a._dernier, a._dangers, a._avant, a._vannes_coupees = {}, {}, {}, []
        a._connu, a._rendus_au_silence, a._muets, a._muets_dits = {}, set(), {}, set()
        a._au_demarrage = None
        a._demarre = True
        a._depot = FauxStore(None)
        a._regles = regles_module.Regles(a._hass, magasin)
        a._regles._depot = FauxStore(None)
        a._regles._maintenant = lambda: datetime(2026, 12, 13, 14, 0)
        a._mains_pendant = set()
        a._defait_mains = a._regles.ecouter_mains(a._sur_main)
        faits.append(a)
        return a

    yield fabrique
    for a in faits:
        a._hass.abandonner()


def envois(a):
    return a._hass.services.appels


def retraits(a):
    return [c for c in envois(a) if c[2].get("message") == "clear_notification"]


def alertes(a):
    return [c for c in envois(a) if c[2].get("message") != "clear_notification"]


def dire_fumee(a):
    lancer(a._envoyer(FUMEE, "fumee", module_msg(a)))


def module_msg(a):
    return sys.modules[type(a).__module__].BINAIRES["smoke"][1]


# ── Le bouton et l'etiquette ────────────────────────────────────────────────

def test_un_danger_porte_son_bouton_et_son_etiquette(creer):
    a = creer()
    dire_fumee(a)
    (_, service, charge), = alertes(a)
    assert service == "mobile_app_pixel"
    data = charge["data"]
    assert data["tag"] == ETIQUETTE_FUMEE
    assert data["actions"] == [{"action": "LOGGIA_DANGER_" + BOUTON_FUMEE, "title": "Je m’en occupe"}]
    assert data["channel"] == "alarm_stream", "le bouton s'ajoute au regime critique, il ne le remplace pas"


def test_une_porte_n_a_ni_bouton_ni_etiquette(creer):
    a = creer()
    lancer(a._envoyer(PORTE, "portes", "Ouverture pendant que l’alarme est armée"))
    assert "data" not in alertes(a)[0][2]


def test_l_identifiant_du_bouton_a_la_forme_que_le_socle_lit(creer, module):
    import re

    ident = module.PREFIXE_BOUTON + BOUTON_FUMEE
    assert re.fullmatch(r"[A-Za-z0-9_.-]{1,200}", ident[len(module.PREFIXE_BOUTON):])


# ── La repetition ───────────────────────────────────────────────────────────

def test_sans_reponse_le_danger_est_redit_cinq_minutes_trois_fois_puis_plus(creer, rdv):
    a = creer(etats=SOUS_FUMEE)
    dire_fumee(a)
    assert len(alertes(a)) == 1 and rdv.poses and list(rdv.poses.values())[0][0] == 300
    for _ in range(3):
        rdv.sonner()
        while a._hass.taches:
            taches, a._hass.taches = a._hass.taches, []
            for t in taches:
                lancer(t)
    assert len(alertes(a)) == 4, "le premier envoi et trois reprises"
    assert rdv.poses == {}, "la quatrieme reprise n'est pas programmee"
    assert {c[2]["data"]["tag"] for c in alertes(a)} == {ETIQUETTE_FUMEE}, "une seule notification a l'ecran"


def test_la_repetition_suit_le_reglage_de_parametres(creer, rdv):
    a = creer({"repetition": {"min": 2, "reprises": 1}}, etats=SOUS_FUMEE)
    dire_fumee(a)
    assert list(rdv.poses.values())[0][0] == 120
    rdv.sonner()
    for t in a._hass.taches:
        lancer(t)
    a._hass.taches = []
    assert len(alertes(a)) == 2 and rdv.poses == {}


def test_zero_reprise_coupe_la_repetition_mais_garde_le_bouton(creer, rdv):
    a = creer({"repetition": {"min": 5, "reprises": 0}})
    dire_fumee(a)
    assert rdv.poses == {}
    assert "actions" in alertes(a)[0][2]["data"]
    lancer(a._sur_bouton(BOUTON_FUMEE, "u1"))
    assert len(retraits(a)) == 1


def test_un_reglage_illisible_garde_le_defaut(module):
    assert module.repetition_de({}) == (5, 3)
    assert module.repetition_de(None) == (5, 3)
    assert module.repetition_de({"repetition": {"min": "vite", "reprises": True}}) == (5, 3)
    assert module.repetition_de({"repetition": {"min": 0, "reprises": 99}}) == (1, 10)
    assert module.repetition_de({"repetition": {"min": 999, "reprises": -4}}) == (60, 0)
    assert module.repetition_de({"repetition": {"min": 7.9, "reprises": 2.0}}) == (7, 2)


def test_le_danger_cesse_sans_off_vu_la_repetition_s_arrete_et_retire(creer, rdv):
    a = creer(etats={FUMEE.entity_id: FauxEtat(FUMEE.entity_id, "off", FUMEE.attributes)})
    dire_fumee(a)
    a._dernier.clear()
    rdv.sonner()
    for t in a._hass.taches:
        lancer(t)
    a._hass.taches = []
    assert len(alertes(a)) == 1, "rien n'est redit : le capteur est retombe"
    assert len(retraits(a)) == 1 and rdv.poses == {}


def test_un_capteur_devenu_muet_n_est_plus_redit_et_rien_n_est_retire(creer, rdv):
    a = creer(etats={FUMEE.entity_id: FauxEtat(FUMEE.entity_id, "unavailable", FUMEE.attributes)})
    dire_fumee(a)
    rdv.sonner()
    for t in a._hass.taches:
        lancer(t)
    a._hass.taches = []
    assert len(alertes(a)) == 1 and retraits(a) == [] and rdv.poses == {}


def test_l_alarme_declenchee_se_repete_aussi(creer, rdv):
    a = creer(etats={ALARME.entity_id: ALARME})
    lancer(a._envoyer(ALARME, "alarme", "Alarme déclenchée", urgent=True))
    assert list(rdv.poses.values())[0][0] == 300
    rdv.sonner()
    for t in a._hass.taches:
        lancer(t)
    a._hass.taches = []
    assert len(alertes(a)) == 2


# ── « Je m'en occupe » ──────────────────────────────────────────────────────

def test_un_appui_arrete_la_repetition_pour_tous_et_retire_la_notification(creer, rdv):
    a = creer()
    dire_fumee(a)
    assert rdv.poses
    lancer(a._sur_bouton(BOUTON_FUMEE, "u1"))
    assert rdv.poses == {}, "plus de reprise"
    (_, service, charge), = retraits(a)
    assert service == "mobile_app_pixel" and charge["data"] == {"tag": ETIQUETTE_FUMEE}
    journal = lancer(a._regles.journal())
    prise = [j for j in journal if j["quoi"] == "prise en charge"]
    assert len(prise) == 1 and prise[0]["detail"] == "pris en charge par Alice"
    assert (prise[0]["module"], prise[0]["regle"], prise[0]["cibles"]) == ("alertes", "fumee", [FUMEE.entity_id])
    # Un second appui (l'autre telephone) ne fait plus rien.
    lancer(a._sur_bouton(BOUTON_FUMEE, "u1"))
    assert len(retraits(a)) == 1


@pytest.mark.parametrize("reste,user", [
    ("gaz_binary_sensor.cuisine_fumee", "u1"),      # la categorie n'est pas celle du danger suivi
    ("fumee_binary_sensor.autre", "u1"),            # un danger que Loggia ne suit pas
    ("portes_binary_sensor.cuisine_fumee", "u1"),   # une categorie qui n'est pas un danger
    ("fumee_pas une entite", "u1"),                  # forme invalide
    (BOUTON_FUMEE, None),                            # aucun compte dans le contexte
    (BOUTON_FUMEE, "inconnu"),                       # un compte qui n'existe pas
    (BOUTON_FUMEE, "u2"),                            # un compte desactive
])
def test_un_appui_qui_n_est_pas_ce_que_loggia_a_emis_est_ignore(creer, rdv, reste, user):
    a = creer()
    dire_fumee(a)
    lancer(a._sur_bouton(reste, user))
    assert retraits(a) == [] and rdv.poses, "le danger reste suivi, la repetition continue"


# ── La fin du danger ────────────────────────────────────────────────────────

def test_un_danger_passe_retire_sa_notification_et_arrete_la_repetition(creer, rdv, horloge):
    a = creer()
    dire_fumee(a)
    horloge[0] += 400          # au-dela de l'anti-rafale
    lancer(a._danger_passe(FUMEE.entity_id))
    assert rdv.poses == {}
    (_, _, charge), = retraits(a)
    assert charge["data"] == {"tag": ETIQUETTE_FUMEE}


def test_un_capteur_qui_bat_n_efface_pas_l_alerte_que_l_anti_rafale_empechera_de_refaire(creer, rdv, horloge):
    """on (alerte), off dans la minute, on de nouveau : l'anti-rafale supprime la seconde alerte. Si le off avait
    retire la premiere, le telephone ne montrerait plus rien pendant que le danger est la."""
    a = creer()
    dire_fumee(a)
    horloge[0] += 60
    lancer(a._danger_passe(FUMEE.entity_id))
    assert retraits(a) == [], "pas tout de suite : l'anti-rafale court encore"
    assert len(rdv.poses) == 1 and list(rdv.poses.values())[0][0] == pytest.approx(240)
    horloge[0] += 30
    dire_fumee(a)              # la seconde alerte, supprimee par l'anti-rafale
    assert len(alertes(a)) == 1
    assert rdv.poses == {}, "le retrait differe est annule : la premiere notification reste affichee"
    assert retraits(a) == []


def test_un_retrait_differe_part_quand_le_danger_ne_revient_pas(creer, rdv, horloge):
    a = creer()
    dire_fumee(a)
    horloge[0] += 60
    lancer(a._danger_passe(FUMEE.entity_id))
    rdv.sonner()
    for t in a._hass.taches:
        lancer(t)
    a._hass.taches = []
    assert len(retraits(a)) == 1


def test_un_capteur_qui_se_tait_pendant_le_danger_ne_retire_rien(creer, rdv, horloge):
    a = creer()
    dire_fumee(a)
    horloge[0] += 400
    lancer(a._danger_passe(FUMEE.entity_id, muet=True))
    assert retraits(a) == [] and rdv.poses == {}, "la fin est incertaine : la notification reste, la repetition cesse"


def test_arreter_le_module_retire_minuteurs_et_ecoute(creer, rdv):
    a = creer()
    retire = []
    a._defait_boutons = lambda: retire.append(True)
    a._defait = None
    dire_fumee(a)
    assert rdv.poses
    a.async_arreter()
    assert rdv.poses == {} and retire == [True]


def test_le_danger_part_sans_attendre_le_reste(creer, rdv):
    """La premiere alerte part pendant l'appel meme : la repetition, elle, n'est qu'un minuteur apres coup."""
    a = creer()
    dire_fumee(a)
    assert len(alertes(a)) == 1 and a._hass.taches == []


def test_chaque_alerte_part_a_tous_les_foyers(module):
    """Un danger se dit à tout le monde, pas aux seuls administrateurs : l'envoi d'une alerte porte `pour="tous"`."""
    import ast
    from pathlib import Path
    arbre = ast.parse(Path(module.__file__).read_text(encoding="utf-8"))
    pour = []
    for n in ast.walk(arbre):
        if isinstance(n, ast.AsyncFunctionDef) and n.name == "_envoyer":
            for c in ast.walk(n):
                if isinstance(c, ast.Call) and getattr(c.func, "attr", None) == "prevenir":
                    pour += [k.value.value for k in c.keywords if k.arg == "pour" and isinstance(k.value, ast.Constant)]
    assert pour and set(pour) == {"tous"}, "le danger n'est jamais réservé aux administrateurs"
