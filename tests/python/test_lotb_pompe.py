"""Lot B (ADR 0402), M11 : une pompe qui tourne trop longtemps, ou qui se tait quand l'eau monte.

Ce qui compte :
  * la pompe se DESIGNE — son genre ne se devine jamais — et ne se juge qu'avec la puissance d'une prise qui mesure ;
  * « trop longtemps » se mesure a ce que CETTE pompe fait d'ordinaire (trois fois la mediane de quatorze jours, dix
    passages au moins), et dix minutes tant qu'elle apprend ;
  * UNE notification ordinaire, retiree quand la pompe s'arrete ; « Critique » est une case, jamais un defaut ;
  * AUCUNE commande n'est jamais envoyee a la pompe.
"""
from __future__ import annotations

import sys
import types

import pytest

from conftest import charger
from test_veilles import FauxEtat, FauxServices, creer as creer_veilles, lancer, module, regles_module  # noqa: F401

POMPE = "switch.puisard"
PUISSANCE = "sensor.puisard_puissance"
FLOTTEUR = "binary_sensor.puisard_niveau"
DESIGNEE = {POMPE: {"puissance": PUISSANCE, "niveau": "", "critique": False}}
T0 = 1_800_000_000.0


@pytest.fixture
def p():
    return charger("pompe")


@pytest.fixture
def creer(creer_veilles):
    def fabrique(config=None, etats=None, **plus):
        return creer_veilles(config, etats, notify="mobile_app_pixel", services=FauxServices(("mobile_app_pixel",)), **plus)
    return fabrique


@pytest.fixture
def horloge(module, monkeypatch):
    etat = {"t": T0}
    monkeypatch.setattr(module.time, "time", lambda: etat["t"])
    return etat


class Rdv:
    def __init__(self):
        self.poses = []

    def __call__(self, hass, delai, rappel):
        e = {"delai": delai, "rappel": rappel, "annule": False}
        self.poses.append(e)

        def annuler():
            e["annule"] = True
        return annuler

    def vivants(self):
        return [q for q in self.poses if not q["annule"] and "_poser_echeance" in q["rappel"].__qualname__]


@pytest.fixture
def rdv(monkeypatch):
    r = Rdv()
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_call_later", r)
    return r


def watts(valeur):
    return FauxEtat(str(valeur), {"device_class": "power", "unit_of_measurement": "W"})


def maison(creer, pompes=None, w=0, flotteur=None, simulation=False, critique=False):
    cfg = {"pompes": {"actif": True, "pompes": DESIGNEE if pompes is None else pompes}}
    if critique:
        cfg["pompes"]["pompes"] = {POMPE: {**DESIGNEE[POMPE], "critique": True}}
    if simulation:
        cfg["simulation"] = {"actif": True}
    etats = {POMPE: FauxEtat("on", {"friendly_name": "Pompe du puisard"}), PUISSANCE: watts(w)}
    if flotteur is not None:
        etats[FLOTTEUR] = FauxEtat(flotteur, {})
        cfg["pompes"]["pompes"] = {POMPE: {**cfg["pompes"]["pompes"][POMPE], "niveau": FLOTTEUR}}
    return creer(cfg, etats)


def envoyes(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") != "clear_notification"]


def retires(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") == "clear_notification"]


def passages(n, duree, fin=T0 - 3600):
    return [{"debut": fin - i * 1800 - duree, "fin": fin - i * 1800} for i in range(n)]


# ── Le pur ──────────────────────────────────────────────────────────────────

def test_une_marche_commence_au_dessus_de_quinze_watts_et_finit_a_cinq(p):
    s = p.suivi_neuf()
    s, q = p.avancer(s, 100, 14.0)
    assert s["debut"] is None and q is None, "quinze watts, strictement"
    s, q = p.avancer(s, 110, 120.0)
    assert s["debut"] == 110 and q is None
    s, q = p.avancer(s, 130, 9.0)
    assert s["debut"] == 110 and q is None, "entre les deux, une pompe qui ralentit n'a pas fini"
    s, q = p.avancer(s, 150, 5.0)
    assert s["debut"] is None and q == {"debut": 110, "fin": 150}, "a cinq watts ou moins, c'est fini"


def test_une_mesure_muette_ne_conclut_rien(p):
    s, q = p.avancer({"debut": 110}, 500, None)
    assert s == {"debut": 110} and q is None
    s, q = p.avancer(p.suivi_neuf(), 500, None)
    assert s == {"debut": None} and q is None


def test_une_fin_ne_precede_jamais_son_debut(p):
    _, q = p.avancer({"debut": 200}, 150, 0.0)
    assert q == {"debut": 200, "fin": 200}, "une horloge qui recule ne fait pas un passage negatif"


def test_dix_minutes_tant_que_la_pompe_apprend(p):
    assert p.limite([], T0) == (600.0, True)
    assert p.limite(passages(9, 30), T0) == (600.0, True), "neuf passages : encore en apprentissage"


def test_trois_fois_la_mediane_une_fois_dix_passages_connus(p):
    assert p.limite(passages(10, 30), T0) == (120.0, False), "trois fois 30 s font 90 s : le plancher est de deux minutes"
    assert p.limite(passages(10, 600), T0) == (1800.0, False), "trois fois dix minutes"
    assert p.limite(passages(10, 10 * 3600), T0) == (6 * 3600.0, False), "jamais plus de six heures"
    assert p.limite(passages(10, 20), T0)[0] == 120.0


def test_la_mediane_et_pas_le_passage_extreme(p):
    liste = passages(10, 60) + [{"debut": T0 - 7000, "fin": T0 - 7000 + 5000}]
    assert p.limite(liste, T0) == (180.0, False), "un passage de 5 000 s ne tire pas la limite"


def test_quatorze_jours_pas_plus(p):
    vieux = passages(12, 600, fin=T0 - 15 * 24 * 3600)
    assert p.limite(vieux, T0) == (600.0, True), "des passages vieux de quinze jours ne comptent plus"


def test_les_passages_relus_du_disque_se_nettoient(p):
    brut = [[T0 - 100, T0 - 50], [T0 - 50, T0 - 100], "x", [1], {"debut": "a", "fin": 2}, [T0, T0 + 99999],
            {"debut": T0 - 20, "fin": T0 - 10}, [True, T0 - 5], [T0 - 15 * 24 * 3600, T0 - 15 * 24 * 3600 + 5]]
    assert p.passages_propres(brut, T0) == [{"debut": T0 - 100, "fin": T0 - 50}, {"debut": T0 - 20, "fin": T0 - 10}]
    assert p.passages_propres("n'importe quoi", T0) == []
    assert len(p.passages_propres([[T0 - 100 - i, T0 - 50 - i] for i in range(500)], T0)) == p.PASSAGES_MAX


def test_les_passages_du_jour(p):
    liste = [{"debut": T0 - 100, "fin": T0 - 40}, {"debut": T0 - 10, "fin": T0 - 1}, {"debut": T0 - 90000, "fin": T0 - 89990}]
    assert p.du_jour(liste, T0 - 3600) == {"n": 2, "plus_long_s": 60}
    assert p.du_jour([], T0) == {"n": 0, "plus_long_s": None}


def test_le_niveau_haut_se_tient_deux_minutes(p):
    d = {}
    assert p.niveau_tenu(d, "a", True, 0) is False
    assert p.niveau_tenu(d, "a", True, 119) is False
    assert p.niveau_tenu(d, "a", True, 120) is True
    assert p.niveau_tenu(d, "a", False, 130) is False and d == {}, "retombe : le compte repart de zero"


# ── La marche trop longue ───────────────────────────────────────────────────

def test_rien_pour_une_marche_ordinaire(creer, horloge, rdv):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    horloge["t"] += 30
    v.hass.states.table[PUISSANCE] = watts(0)
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and retires(v) == []
    assert len(v._pompes_passages[POMPE]) == 1, "le passage se compte"


def test_dix_minutes_en_apprentissage_puis_une_notification(creer, horloge, rdv):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    assert rdv.vivants()[0]["delai"] == 600, "le rendez-vous est posé à la limite"
    horloge["t"] += 600
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Pompe du puisard tourne depuis 10 min."
    assert n["data"]["tag"] == "loggia-veilles-pompe-switch.puisard"
    assert "push" not in n["data"] and "channel" not in n["data"], "ordinaire"
    horloge["t"] += 600
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1, "une seule fois par marche"


def test_la_limite_apprise_remplace_les_dix_minutes(creer, horloge, rdv):
    v = maison(creer, w=120)
    v._pompes_passages = {POMPE: passages(12, 40)}
    lancer(v._async_surveiller())
    assert rdv.vivants()[0]["delai"] == 120
    horloge["t"] += 130
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Pompe du puisard tourne depuis 2 min."


def test_quand_la_pompe_s_arrete_la_notification_se_retire(creer, horloge, rdv):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    horloge["t"] += 700
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1 and retires(v) == []
    v.hass.states.table[PUISSANCE] = watts(0)
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-pompe-switch.puisard"]
    assert "pompe:" + POMPE not in v.signales
    lancer(v._async_surveiller())
    assert len(retires(v)) == 1, "le retrait ne se répète pas"


def test_un_nouvel_episode_se_redit(creer, horloge, rdv):
    v = maison(creer, w=120)
    for _ in range(2):
        v.hass.states.table[PUISSANCE] = watts(120)
        lancer(v._async_surveiller())
        horloge["t"] += 700
        lancer(v._async_surveiller())
        v.hass.states.table[PUISSANCE] = watts(0)
        lancer(v._async_surveiller())
    assert len(envoyes(v)) == 2 and len(retires(v)) == 2


def test_une_puissance_muette_ne_dit_rien_et_ne_retire_rien(creer, horloge, rdv):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    horloge["t"] += 700
    lancer(v._async_surveiller())
    v.hass.states.table[PUISSANCE] = FauxEtat("unavailable", {})
    lancer(v._async_surveiller())
    assert retires(v) == [] and len(envoyes(v)) == 1


def test_une_prise_non_designee_ne_dit_rien_meme_si_elle_s_appelle_pompe(creer, horloge, rdv):
    v = maison(creer, pompes={}, w=300)
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []


def test_critique_est_une_case_a_cocher(creer, horloge, rdv):
    v = maison(creer, w=120, critique=True)
    lancer(v._async_surveiller())
    horloge["t"] += 700
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["data"].get("push") or n["data"].get("channel"), "cochée : par le canal critique"


def test_en_observation_le_telephone_se_simule(creer, horloge, rdv):
    v = maison(creer, w=120, simulation=True)
    lancer(v._async_surveiller())
    horloge["t"] += 700
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    journal = lancer(v.regles.journal(limite=10, module="veilles"))
    assert any(j["regle"] == "pompe" for j in journal)


def test_eteinte_la_surveillance_des_pompes_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=120)
    v.cfg["pompes"]["actif"] = False
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []


# ── Le flotteur ─────────────────────────────────────────────────────────────

def test_l_eau_haute_pompe_arretee_deux_minutes_puis_une_notification(creer, horloge, rdv):
    v = maison(creer, w=0, flotteur="on")
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants()[0]["delai"] == 120
    horloge["t"] += 120
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Pompe du puisard : niveau haut, la pompe ne tourne pas."
    assert n["data"]["tag"] == "loggia-veilles-niveau-switch.puisard"
    horloge["t"] += 600
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_l_eau_haute_pompe_en_marche_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=120, flotteur="on")
    lancer(v._async_surveiller())
    horloge["t"] += 300
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "la pompe fait ce qu'on attend d'elle"


def test_le_flotteur_qui_retombe_retire_la_notification(creer, horloge, rdv):
    v = maison(creer, w=0, flotteur="on")
    lancer(v._async_surveiller())
    horloge["t"] += 120
    lancer(v._async_surveiller())
    v.hass.states.table[FLOTTEUR] = FauxEtat("off", {})
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-niveau-switch.puisard"]
    assert "niveau:" + POMPE not in v.signales


def test_un_flotteur_muet_ne_retire_rien(creer, horloge, rdv):
    v = maison(creer, w=0, flotteur="on")
    lancer(v._async_surveiller())
    horloge["t"] += 120
    lancer(v._async_surveiller())
    v.hass.states.table[FLOTTEUR] = FauxEtat("unavailable", {})
    lancer(v._async_surveiller())
    assert retires(v) == [] and "niveau:" + POMPE in v.signales


def test_un_clapotis_de_flotteur_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=0, flotteur="on")
    lancer(v._async_surveiller())
    horloge["t"] += 100
    v.hass.states.table[FLOTTEUR] = FauxEtat("off", {})
    lancer(v._async_surveiller())
    v.hass.states.table[FLOTTEUR] = FauxEtat("on", {})
    lancer(v._async_surveiller())
    horloge["t"] += 100
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "le compte repart de zéro quand le flotteur retombe"


# ── Jamais une commande ─────────────────────────────────────────────────────

def test_jamais_une_commande_a_la_pompe(creer, horloge, rdv):
    v = maison(creer, w=120, flotteur="on", critique=True)
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    v.hass.states.table[PUISSANCE] = watts(0)
    lancer(v._async_surveiller())
    assert {c[0] for c in v.hass.services.appels} == {"notify"}, "des notifications, jamais un ordre à la prise"


# ── Ce qui se garde, ce que l'écran lit ─────────────────────────────────────

def test_les_passages_se_gardent_et_se_relisent(creer, horloge, rdv):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    horloge["t"] += 30
    v.hass.states.table[PUISSANCE] = watts(0)
    lancer(v._async_surveiller())
    assert v._pompes_a_garder is True
    lancer(v._async_garder())
    assert v._depot.contenu["pompes"] == {POMPE: [[T0, T0 + 30]]}
    v2 = maison(creer, w=0)
    v2._depot = v._depot
    lancer(v2._async_lire_etat())
    assert v2._pompes_passages == {POMPE: [{"debut": T0, "fin": T0 + 30}]}


def test_sans_pompe_l_etat_garde_sa_forme_d_avant(creer, horloge, rdv):
    v = maison(creer, pompes={}, w=0)
    lancer(v._async_garder())
    assert "pompes" not in v._depot.contenu


def test_l_ecran_lit_les_passages_du_jour_et_la_limite(creer, horloge, rdv, monkeypatch):
    v = maison(creer, w=120)
    lancer(v._async_surveiller())
    etat = lancer(v.async_etat())["pompes"][POMPE]
    assert etat["apprentissage"] is True and etat["limite_s"] == 600 and etat["depuis"] == T0
    assert etat["passages_jour"] == 0 and etat["plus_long_s"] is None


def test_la_configuration_des_pompes_se_relit_propre(module):
    d = module.DEFAUT["pompes"]
    assert d == {"actif": True, "pompes": {}}, "allumé d'emblée, aucune pompe tant qu'on n'en a pas désigné"
    propre = module.pompes_propre({"actif": "oui", "pompes": {
        "switch.a": {"puissance": "sensor.a_w", "niveau": "binary_sensor.a_n", "critique": 1},
        "switch.sans_mesure": {"puissance": ""},
        "light.pas_une_prise": {"puissance": "sensor.x"},
        "switch.b": {"puissance": "switch.pas_un_capteur"},
        "switch.c": {"puissance": "sensor.c_w", "niveau": "sensor.pas_un_flotteur"},
        "switch.d": "x"}})
    assert propre == {"actif": True, "pompes": {
        "switch.a": {"puissance": "sensor.a_w", "niveau": "binary_sensor.a_n", "critique": False},
        "switch.c": {"puissance": "sensor.c_w", "niveau": "", "critique": False}}}
    assert module.pompes_propre("n'importe quoi") == {"actif": True, "pompes": {}}
    trop = {"pompes": {f"switch.p{i}": {"puissance": f"sensor.w{i}"} for i in range(30)}}
    assert len(module.pompes_propre(trop)["pompes"]) == module.MAX_POMPES


def test_les_entites_de_la_pompe_sont_ecoutees(creer):
    v = maison(creer, w=0, flotteur="off")
    assert {PUISSANCE, FLOTTEUR} <= set(v._suivis_surveillance())
