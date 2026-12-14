"""Lot B (ADR 0402), C3 : le bilan du depart — « Restés ouverts : … Encore allumé : … ».

Ce qui compte :
  * UNE notification ordinaire (jamais critique), apres le depart confirme, et rien quand rien n'est oublie ;
  * ce qui reste allume se reconnait par le domaine, la classe et le type CHOISI d'une prise — jamais par un nom ;
  * le bouton « Eteindre » : un administrateur, la maison toujours vide, et jamais une porte, une fenetre, une
    serrure ni l'eau ;
  * la notification se retire quand quelqu'un rentre, quand on eteint, ou quand ce qu'elle liste se regle seul.
"""
from __future__ import annotations

import asyncio
import sys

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

    def async_entity_ids(self, domaine):
        return [e for e in self.table if e.startswith(domaine + ".")]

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


class Compte:
    def __init__(self, is_admin):
        self.is_admin = is_admin


class FauxAuth:
    comptes = {"admin": Compte(True), "enfant": Compte(False)}

    async def async_get_user(self, uid):
        return self.comptes.get(uid)


class FauxUnites:
    temperature_unit = "°C"


class FauxConfig:
    language = "fr"
    units = FauxUnites()


class FauxBus:
    def async_listen(self, *_a, **_k):
        return lambda: None


class FauxHass:
    def __init__(self, etats):
        self.states = FauxEtats(etats)
        self.services = FauxServices()
        self.auth = FauxAuth()
        self.config = FauxConfig()
        self.bus = FauxBus()
        self.taches = []

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro

    def abandonner(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            coro.close()


class Suivi:
    """`async_track_state_change_event` : garde ce qu'on suit, et rend un desabonnement."""

    def __init__(self):
        self.suivis = []

    def __call__(self, hass, ids, rappel):
        entree = (list(ids), rappel)
        self.suivis.append(entree)
        return lambda: self.suivis.remove(entree) if entree in self.suivis else None


@pytest.fixture
def module():
    return charger("presence")


@pytest.fixture
def suivi(monkeypatch):
    s = Suivi()
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_track_state_change_event", s, raising=False)
    return s


class RegistreNeutre:
    """Un registre des entités qui ne connaît personne : `async_get` rend None, `entities` est vide."""
    entities: dict = {}

    def async_get(self, _haid):
        return None


@pytest.fixture
def creer(module, store_module, suivi, monkeypatch):
    # Un registre à soi : d'autres fichiers de tests laissent le leur dans le module, et le bilan lit la plateforme des entités.
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda _h: RegistreNeutre())
    regles_module = charger("regles")
    faits = []

    def fabrique(etats, config=None, prises=None):
        partage = {"loggia_presence": {"actif": True, "delai_depart": 0, "personnes": ["person.a"],
                                       "depart": {"lumieres": False}, **(config or {})},
                   "loggia_alertes": {"service": "mobile_app_pixel"}}
        if prises is not None:
            partage["loggia_prises"] = prises
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": partage, "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        p = module.LoggiaPresence.__new__(module.LoggiaPresence)
        p.hass = FauxHass(etats)
        p.store = magasin
        p.cfg = lancer(p.async_config())
        p.eteintes, p.consignes, p.dehors, p._minuteur = {}, {}, False, None
        p.dernier_indice, p._indice_note, p._minuteur_invite, p._absents_avant = None, False, None, None
        p.regles = regles_module.Regles(p.hass, magasin)
        p.regles._depot = FauxStore(None)
        p._defait = []
        faits.append(p)
        return p

    yield fabrique
    for p in faits:
        p.hass.abandonner()


def etats(*lignes):
    """`etats(("binary_sensor.fenetre", "on", {"device_class": "window"}), …)` + la personne absente."""
    out = {"person.a": FauxEtat("person.a", "not_home")}
    for haid, etat, attrs in lignes:
        out[haid] = FauxEtat(haid, etat, dict(attrs or {}))
    return out


FENETRE = ("binary_sensor.fenetre_chambre", "on", {"device_class": "window", "friendly_name": "Fenêtre chambre"})
GARAGE = ("cover.garage", "open", {"device_class": "garage", "friendly_name": "Garage", "current_position": 100})
SERRURE = ("lock.entree", "unlocked", {"friendly_name": "Serrure entrée"})
LAMPE = ("light.salon", "on", {"friendly_name": "Salon"})
TELE = ("media_player.tele", "playing", {"friendly_name": "Télé"})
FER = ("switch.prise_a", "on", {"friendly_name": "Prise du fer"})
PRISES = {"types": {"switch.prise_a": "fer", "switch.prise_b": "radia", "switch.prise_c": "fer"},
          "protegees": ["switch.prise_c"]}


def notifications(p):
    return [c for c in p.hass.services.appels if c[0] == "notify" and c[2].get("message") != "clear_notification"]


def retraits(p):
    return [c for c in p.hass.services.appels if c[0] == "notify" and c[2].get("message") == "clear_notification"]


def commandes(p):
    return [c for c in p.hass.services.appels if c[0] != "notify"]


def partir(p):
    lancer(p._async_depart())
    while p.hass.taches:
        taches, p.hass.taches = p.hass.taches, []
        for t in taches:
            lancer(t)


# ── Le message ──────────────────────────────────────────────────────────────

def test_une_fenetre_restee_ouverte_part_en_une_notification_ordinaire(creer):
    p = creer(etats(FENETRE, GARAGE))
    partir(p)
    (_, service, charge), = notifications(p)
    assert service == "mobile_app_pixel"
    assert charge["message"] == "Restés ouverts : Garage, Fenêtre chambre"
    data = charge["data"]
    assert data["tag"] == "loggia-presence-bilan-depart"
    assert "channel" not in data and "push" not in data, "jamais critique : le bilan attend les heures calmes"
    assert "actions" not in data, "rien a eteindre : pas de bouton"


def test_une_serrure_ouverte_est_un_reste(creer):
    p = creer(etats(SERRURE))
    partir(p)
    assert notifications(p)[0][2]["message"] == "Restés ouverts : Serrure entrée"


def test_ce_qui_reste_allume_a_son_bouton_eteindre(creer):
    p = creer(etats(LAMPE, TELE))
    partir(p)
    (_, _, charge), = notifications(p)
    assert charge["message"] == "Encore allumé : Salon, Télé"
    assert charge["data"]["actions"] == [{"action": "LOGGIA_DEPART_eteindre", "title": "Éteindre"}]


def test_les_deux_dans_une_seule_notification(creer):
    p = creer(etats(FENETRE, LAMPE))
    partir(p)
    (_, _, charge), = notifications(p)
    assert charge["message"] == "Restés ouverts : Fenêtre chambre. Encore allumé : Salon"


def test_rien_d_oublie_rien_ne_part_et_le_journal_le_dit(creer):
    p = creer(etats(("binary_sensor.fenetre_chambre", "off", {"device_class": "window"})))
    partir(p)
    assert notifications(p) == []
    ligne = lancer(p.regles.journal())[0]
    assert (ligne["module"], ligne["regle"], ligne["quoi"], ligne["detail"]) == (
        "presence", "bilan", "bilan du départ", "rien d’oublié")


def test_le_mode_invite_garde_la_maison_pas_de_bilan(creer):
    p = creer(etats(FENETRE, ("input_boolean.invite", "on", {})),
              config={"invite": {"entite": "input_boolean.invite"}})
    partir(p)
    assert notifications(p) == [] and p.dehors is False


def test_le_bilan_se_coupe_dans_la_configuration(creer):
    p = creer(etats(FENETRE), config={"depart": {"lumieres": False, "bilan": False}})
    partir(p)
    assert notifications(p) == []
    assert lancer(p.regles.journal()) == []


def test_des_etats_illisibles_ne_disent_pas_rien_d_oublie(creer):
    p = creer(etats(FENETRE))
    p.hass.states.async_all = None  # un Home Assistant qui ne se laisse pas lire
    partir(p)
    assert notifications(p) == []
    assert all(j["quoi"] != "bilan du départ" for j in lancer(p.regles.journal()))


def test_une_entite_cachee_ou_un_groupe_n_est_pas_un_reste(creer, module):
    groupe = ("binary_sensor.groupe_fenetres", "on", {"device_class": "window", "entity_id": ["binary_sensor.x"]})
    p = creer(etats(groupe))
    partir(p)
    assert notifications(p) == []


# ── Ce qui reste allume : par domaine, classe et type choisi ────────────────

def test_une_prise_designee_comme_un_fer_compte_pas_une_prise_quelconque(creer):
    quelconque = ("switch.prise_z", "on", {"friendly_name": "Fer à repasser"})   # le NOM ne dit rien
    p = creer(etats(FER, quelconque), prises=PRISES)
    partir(p)
    assert notifications(p)[0][2]["message"] == "Encore allumé : Prise du fer"


def test_une_prise_protegee_ou_eteinte_n_est_jamais_listee(creer):
    protegee = ("switch.prise_c", "on", {"friendly_name": "Prise protégée"})
    eteinte = ("switch.prise_b", "off", {"friendly_name": "Radiateur"})
    p = creer(etats(protegee, eteinte), prises=PRISES)
    partir(p)
    assert notifications(p) == []


def test_un_lecteur_en_veille_n_est_pas_allume(creer):
    p = creer(etats(("media_player.tele", "idle", {}), ("media_player.hifi", "off", {})))
    partir(p)
    assert notifications(p) == []


def test_le_bilan_vient_apres_l_extinction_des_lumieres_du_depart(creer):
    """Le depart eteint d'abord ; le bilan regarde ensuite ce qui reste."""
    p = creer(etats(LAMPE), config={"depart": {"lumieres": True}})
    partir(p)
    assert p.hass.services.appels[0] == ("light", "turn_off", {"entity_id": ["light.salon"]})
    assert [c[0] for c in p.hass.services.appels].index("light") < [c[0] for c in p.hass.services.appels].index("notify")


# ── « Eteindre » ────────────────────────────────────────────────────────────

def depart_puis_appui(p, user="admin", reste="eteindre"):
    partir(p)
    p.hass.services.appels.clear()
    lancer(p._sur_bouton_depart(reste, user))


TOUT = etats(FENETRE, GARAGE, SERRURE, LAMPE, TELE, FER, ("water_heater.cumulus", "on", {}),
             ("valve.eau", "open", {}), ("switch.vanne", "on", {}))


def test_eteindre_ne_touche_que_lumieres_lecteurs_et_prises_qui_chauffent(creer):
    p = creer(dict(TOUT), prises=PRISES)
    depart_puis_appui(p)
    assert sorted(commandes(p)) == sorted([
        ("light", "turn_off", {"entity_id": ["light.salon"]}),
        ("media_player", "turn_off", {"entity_id": ["media_player.tele"]}),
        ("switch", "turn_off", {"entity_id": ["switch.prise_a"]})])
    domaines = {c[0] for c in commandes(p)}
    assert not domaines & {"cover", "lock", "valve", "water_heater", "binary_sensor"}, "jamais portes, fenetres, serrures, eau"
    assert len(retraits(p)) == 1, "la notification se retire"


def test_eteindre_est_reserve_aux_administrateurs(creer):
    p = creer(dict(TOUT), prises=PRISES)
    depart_puis_appui(p, user="enfant")
    assert commandes(p) == [] and retraits(p) == []
    p.hass.services.appels.clear()
    lancer(p._sur_bouton_depart("eteindre", None))
    lancer(p._sur_bouton_depart("eteindre", "inconnu"))
    assert commandes(p) == []


def test_eteindre_n_a_plus_d_effet_si_quelqu_un_est_rentre(creer):
    p = creer(dict(TOUT), prises=PRISES)
    partir(p)
    p.hass.services.appels.clear()
    p.hass.states.table["person.a"] = FauxEtat("person.a", "home")
    lancer(p._sur_bouton_depart("eteindre", "admin"))
    assert commandes(p) == []


def test_eteindre_n_a_plus_d_effet_si_le_mode_invite_est_allume(creer):
    base = dict(TOUT)
    p = creer(base, prises=PRISES, config={"invite": {"entite": "input_boolean.invite"}})
    partir(p)
    p.hass.services.appels.clear()
    p.hass.states.table["input_boolean.invite"] = FauxEtat("input_boolean.invite", "on")
    lancer(p._sur_bouton_depart("eteindre", "admin"))
    assert commandes(p) == []


def test_un_identifiant_inattendu_est_ignore(creer):
    p = creer(dict(TOUT), prises=PRISES)
    for reste in ("tout", "eteindre ", "ETEINDRE", "", "eteindre_et_ouvrir"):
        depart_puis_appui(p, reste=reste)
        assert commandes(p) == [], reste


def test_sans_bilan_en_cours_le_bouton_ne_fait_rien(creer):
    p = creer(dict(TOUT), prises=PRISES)
    p.dehors = True
    lancer(p._sur_bouton_depart("eteindre", "admin"))
    assert commandes(p) == []


def test_en_observation_eteindre_ne_commande_rien(creer):
    p = creer(dict(TOUT), prises=PRISES, config={"simulation": {"actif": True}})
    partir(p)
    assert notifications(p) == [], "le bilan se simule : il se note, il ne part pas"
    assert any(j["regle"] == "bilan" and j["simule"] for j in lancer(p.regles.journal()))
    # En observation, le bilan n'est ni envoye ni suivi : le bouton n'a rien a presser.
    lancer(p._sur_bouton_depart("eteindre", "admin"))
    assert commandes(p) == []


# ── Le retrait ──────────────────────────────────────────────────────────────

def test_quelqu_un_rentre_la_notification_se_retire(creer):
    p = creer(dict(TOUT), prises=PRISES)
    partir(p)
    p.hass.states.table["person.a"] = FauxEtat("person.a", "home")
    lancer(p._async_retour())
    assert len(retraits(p)) == 1 and p._bilan is None


def test_sans_bilan_le_retour_ne_retire_rien(creer):
    p = creer(etats(), prises=PRISES)
    lancer(p._async_retour())
    assert retraits(p) == []


def test_la_notification_suit_ce_qu_elle_liste_et_se_retire_quand_tout_est_regle(creer, suivi):
    p = creer(etats(FENETRE, LAMPE))
    partir(p)
    (ids, rappel), = suivi.suivis
    assert ids == ["binary_sensor.fenetre_chambre", "light.salon"]
    # La fenetre est refermee : il reste la lampe, la notification reste.
    p.hass.states.table["binary_sensor.fenetre_chambre"].state = "off"
    rappel(None)
    partir(p)
    assert retraits(p) == []
    p.hass.states.table["light.salon"].state = "off"
    rappel(None)
    partir(p)
    assert len(retraits(p)) == 1 and suivi.suivis == []


def test_arreter_le_module_retire_l_ecoute(creer, suivi):
    p = creer(etats(FENETRE))
    retire = []
    p._defait_bouton_depart = lambda: retire.append(True)
    p._au_demarrage = p._defait_registre = p._reabonnement = None
    partir(p)
    assert suivi.suivis
    p.async_arreter()
    assert suivi.suivis == [] and retire == [True]
