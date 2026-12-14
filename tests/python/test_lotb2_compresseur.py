"""Lot B2 (ADR 0403), M2 : le compresseur d'un frigo ou d'un congélateur, lu à la prise qui l'alimente.

Ce qui compte :
  * la prise est LIÉE à une mesure de froid désignée — jamais devinée à un nom — et sans prise liée, rien ne se juge ;
  * la part de marche sur 24 h se lit des marches comptées, sur le temps observé (au plus 24 h) ;
  * « aucun cycle depuis 3 h » et « marche sans pause depuis 2 h » : UNE notification ordinaire par épisode, retirée quand
    le compresseur reprend sa vie normale ;
  * une prise ÉTEINTE ne dit rien (qui l'a coupée le sait) et retire ce qui avait été dit ; une prise ou une puissance
    muette non plus ;
  * « Critique » est la case de la mesure de froid, jamais un défaut ; AUCUNE commande n'est jamais envoyée.
"""
from __future__ import annotations

import sys

import pytest

from conftest import charger
from test_veilles import FauxEtat, FauxServices, creer as creer_veilles, lancer, module, regles_module  # noqa: F401

FRIGO = "sensor.frigo_temperature"
PRISE = "switch.frigo_prise"
PUISSANCE = "sensor.frigo_prise_puissance"
T0 = 1_800_000_000.0
H = 3600.0
LIEE = {"genre": "frigo", "seuil": 8, "duree_min": 15, "porte": "", "critique": False,
        "prise": PRISE, "puissance": PUISSANCE, "repos_h": 3, "marche_h": 2}


@pytest.fixture
def c():
    return charger("compresseur")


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


def maison(creer, w=0, prise="on", mesure=None, froid_actif=True, simulation=False, critique=False):
    m = {**LIEE, "critique": critique} if mesure is None else mesure
    cfg = {"froid": {"actif": froid_actif, "mesures": {FRIGO: m}}}
    if simulation:
        cfg["simulation"] = {"actif": True}
    etats = {FRIGO: FauxEtat("4", {"device_class": "temperature", "unit_of_measurement": "°C", "friendly_name": "Frigo cuisine"}),
             PRISE: FauxEtat(prise, {}), PUISSANCE: watts(w)}
    return creer(cfg, etats)


def envoyes(v):
    return [x[2] for x in v.hass.services.appels if x[0] == "notify" and x[2].get("message") != "clear_notification"]


def retires(v):
    return [x[2] for x in v.hass.services.appels if x[0] == "notify" and x[2].get("message") == "clear_notification"]


def avance(v, horloge, secondes):
    horloge["t"] += secondes
    lancer(v._async_surveiller())


# ── Le pur ──────────────────────────────────────────────────────────────────

def test_etat_de_prise(c):
    assert c.etat_de_prise("on") is True and c.etat_de_prise("ON") is True and c.etat_de_prise("off") is False
    for muet in ("unavailable", "unknown", "", None, "autre"):
        assert c.etat_de_prise(muet) is None


def test_une_marche_commence_au_dessus_de_quinze_watts_et_finit_a_cinq(c):
    s = c.suivi_neuf()
    s, m = c.avancer(s, 100, 15.0, True)
    assert s["debut"] is None and m is None, "quinze watts, strictement"
    assert s["repos_depuis"] == 100, "allumée et lisible, au repos : le compte du repos commence"
    s, m = c.avancer(s, 160, 80.0, True)
    assert s["debut"] == 160 and s["repos_depuis"] is None and m is None
    s, m = c.avancer(s, 200, 9.0, True)
    assert s["debut"] == 160 and m is None, "entre les deux, le compresseur n'a pas fini"
    s, m = c.avancer(s, 260, 5.0, True)
    assert s["debut"] is None and m == {"debut": 160, "fin": 260}, "à cinq watts ou moins, c'est fini"
    assert s["repos_depuis"] == 260, "le repos compte depuis la fin de la marche"


def test_le_repos_garde_son_premier_instant(c):
    s, _ = c.avancer(c.suivi_neuf(), 100, 0.0, True)
    s, _ = c.avancer(s, 5000, 2.0, True)
    assert s["repos_depuis"] == 100


def test_une_prise_eteinte_ou_muette_ferme_la_marche_et_remet_les_compteurs_a_zero(c):
    for allumee, w in ((False, 80.0), (None, 80.0), (True, None), (False, None)):
        s, m = c.avancer({"debut": 100, "repos_depuis": None}, 400, w, allumee)
        assert s == c.suivi_neuf(), (allumee, w)
        assert m == {"debut": 100, "fin": 400}
        s, m = c.avancer({"debut": None, "repos_depuis": 50}, 400, w, allumee)
        assert s == c.suivi_neuf() and m is None, "le repos ne se compte pas à travers un trou"


def test_une_fin_ne_precede_jamais_son_debut(c):
    _, m = c.avancer({"debut": 200, "repos_depuis": None}, 150, 0.0, True)
    assert m == {"debut": 200, "fin": 200}


def test_le_jugement_trois_heures_de_repos_deux_heures_de_marche(c):
    repos = {"debut": None, "repos_depuis": 0}
    assert c.jugement(repos, 3 * H - 1, 3, 2) is None and c.jugement(repos, 3 * H, 3, 2) == "repos"
    marche = {"debut": 0, "repos_depuis": None}
    assert c.jugement(marche, 2 * H - 1, 3, 2) is None and c.jugement(marche, 2 * H, 3, 2) == "marche"
    assert c.jugement(c.suivi_neuf(), 10 * H, 3, 2) is None, "rien d'observé : rien à dire"
    assert c.jugement(repos, 5 * H, 6, 2) is None and c.jugement(repos, 6 * H, 6, 2) == "repos", "les heures se règlent"
    assert c.jugement(marche, 1 * H, 3, 1) == "marche"


def test_l_echeance_est_l_instant_du_prochain_jugement(c):
    assert c.echeance({"debut": None, "repos_depuis": 100}, 3, 2) == 100 + 3 * H
    assert c.echeance({"debut": 100, "repos_depuis": None}, 3, 2) == 100 + 2 * H
    assert c.echeance(c.suivi_neuf(), 3, 2) is None


def test_les_heures_dites_ne_sont_jamais_sous_le_seuil(c):
    assert c.heures_ecoulees(0, 3 * H + 5, 3) == 3
    assert c.heures_ecoulees(0, 3 * H + 40 * 60, 3) == 3
    assert c.heures_ecoulees(0, 5 * H + 1, 3) == 5, "un jugement tardif dit les heures réelles"
    assert c.heures_ecoulees(0, 2 * H - 1, 2) == 2


def test_part_de_marche_sur_le_temps_observe(c):
    p = [{"debut": T0 - 3600, "fin": T0 - 1800}, {"debut": T0 - 600, "fin": T0 - 300}]
    part, observe = c.part_de_marche(p, c.suivi_neuf(), T0 - 7200, T0)
    assert observe == 7200 and part == pytest.approx((1800 + 300) / 7200)


def test_part_de_marche_ne_depasse_pas_vingt_quatre_heures(c):
    p = [{"debut": T0 - 30 * H, "fin": T0 - 29 * H}, {"debut": T0 - 3600, "fin": T0 - 1800}]
    part, observe = c.part_de_marche(p, c.suivi_neuf(), T0 - 100 * H, T0)
    assert observe == 24 * H
    assert part == pytest.approx(1800 / (24 * H)), "une marche d'il y a trente heures n'entre pas dans la fenêtre"


def test_part_de_marche_coupe_la_marche_a_cheval_sur_la_fenetre(c):
    p = [{"debut": T0 - 25 * H, "fin": T0 - 23 * H}]
    part, _ = c.part_de_marche(p, c.suivi_neuf(), T0 - 100 * H, T0)
    assert part == pytest.approx(1 / 24), "une heure de la marche tombe dans les 24 dernières"


def test_part_de_marche_compte_la_marche_en_cours(c):
    part, _ = c.part_de_marche([], {"debut": T0 - 1800, "repos_depuis": None}, T0 - 3600, T0)
    assert part == pytest.approx(0.5)


def test_part_de_marche_attend_dix_minutes_d_observation(c):
    assert c.part_de_marche([], c.suivi_neuf(), T0 - 599, T0) == (None, 599)
    part, observe = c.part_de_marche([], c.suivi_neuf(), T0 - 600, T0)
    assert part == 0.0 and observe == 600
    assert c.part_de_marche([], c.suivi_neuf(), None, T0) == (None, 0.0), "jamais observé"


def test_part_de_marche_reste_entre_zero_et_un(c):
    p = [{"debut": T0 - 3000, "fin": T0 - 100}, {"debut": T0 - 3000, "fin": T0 - 100}]
    part, _ = c.part_de_marche(p, c.suivi_neuf(), T0 - 3600, T0)
    assert part == 1.0, "deux marches qui se chevauchent ne font pas plus que le temps écoulé"


# ── Aucun cycle depuis trois heures ─────────────────────────────────────────

def test_aucun_cycle_depuis_trois_heures_une_notification(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    assert rdv.vivants()[0]["delai"] == 3 * H, "le rendez-vous est posé à l'heure du jugement"
    avance(v, horloge, 3 * H - 1)
    assert envoyes(v) == []
    avance(v, horloge, 1)
    (n,) = envoyes(v)
    assert n["message"] == "Frigo cuisine : aucun cycle du compresseur depuis 3 h. Vérifiez l’alimentation."
    assert n["data"]["tag"] == "loggia-veilles-compresseur-repos-sensor.frigo_temperature"
    assert "push" not in n["data"] and "channel" not in n["data"], "ordinaire : jamais critique"
    assert "compresseur-repos:" + FRIGO in v.signales


def test_une_seule_notification_par_episode(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    for _ in range(8):
        avance(v, horloge, H)
    assert len(envoyes(v)) == 1, "un épisode, jamais une cadence"


def test_un_jugement_tardif_dit_les_heures_reelles(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 5 * H + 60)
    assert envoyes(v)[0]["message"].endswith("depuis 5 h. Vérifiez l’alimentation.")


def test_un_cycle_qui_reprend_retire_la_notification_et_rearme(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    assert len(envoyes(v)) == 1 and retires(v) == []
    v.hass.states.table[PUISSANCE] = watts(90)
    avance(v, horloge, 60)
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-compresseur-repos-sensor.frigo_temperature"]
    assert "compresseur-repos:" + FRIGO not in v.signales
    v.hass.states.table[PUISSANCE] = watts(1)
    avance(v, horloge, 1200)
    avance(v, horloge, 3 * H)
    assert len(envoyes(v)) == 2, "un nouvel épisode se redit, après ses propres trois heures"


def test_un_cycle_avant_les_trois_heures_remet_le_compte_a_zero(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 2 * H)
    v.hass.states.table[PUISSANCE] = watts(90)
    avance(v, horloge, 600)
    v.hass.states.table[PUISSANCE] = watts(0)
    avance(v, horloge, 600)
    avance(v, horloge, 2 * H + 30 * 60)
    assert envoyes(v) == [], "deux heures et demie depuis la fin du cycle : pas encore"
    avance(v, horloge, 30 * 60)
    assert len(envoyes(v)) == 1


# ── Marche sans pause depuis deux heures ────────────────────────────────────

def test_marche_sans_pause_depuis_deux_heures_une_notification(creer, horloge, rdv):
    v = maison(creer, w=85)
    lancer(v._async_surveiller())
    assert rdv.vivants()[0]["delai"] == 2 * H
    avance(v, horloge, 2 * H - 1)
    assert envoyes(v) == []
    avance(v, horloge, 1)
    (n,) = envoyes(v)
    assert n["message"] == "Frigo cuisine : le compresseur marche sans pause depuis 2 h."
    assert n["data"]["tag"] == "loggia-veilles-compresseur-marche-sensor.frigo_temperature"
    assert "push" not in n["data"] and "channel" not in n["data"]
    avance(v, horloge, 4 * H)
    assert len(envoyes(v)) == 1, "une seule fois par marche"


def test_quand_le_compresseur_s_arrete_la_notification_se_retire(creer, horloge, rdv):
    v = maison(creer, w=85)
    lancer(v._async_surveiller())
    avance(v, horloge, 2 * H)
    assert len(envoyes(v)) == 1
    v.hass.states.table[PUISSANCE] = watts(0)
    avance(v, horloge, 60)
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-compresseur-marche-sensor.frigo_temperature"]
    assert "compresseur-marche:" + FRIGO not in v.signales
    avance(v, horloge, 60)
    assert len(retires(v)) == 1, "le retrait ne se répète pas"


def test_une_marche_ordinaire_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=85)
    lancer(v._async_surveiller())
    for _ in range(6):
        avance(v, horloge, 1500)
        v.hass.states.table[PUISSANCE] = watts(0)
        avance(v, horloge, 600)
        v.hass.states.table[PUISSANCE] = watts(85)
    assert envoyes(v) == [] and retires(v) == []


# ── Une prise coupée à la main, une mesure muette ───────────────────────────

def test_une_prise_coupee_a_la_main_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=0, prise="off")
    lancer(v._async_surveiller())
    for _ in range(12):
        avance(v, horloge, H)
    assert envoyes(v) == [] and retires(v) == [] and rdv.vivants() == [], "dix heures éteinte : pas un mot, pas un rendez-vous"


def test_couper_la_prise_retire_ce_qui_avait_ete_dit(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    assert len(envoyes(v)) == 1
    v.hass.states.table[PRISE] = FauxEtat("off", {})
    avance(v, horloge, 60)
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-compresseur-repos-sensor.frigo_temperature"]
    assert not any(k.startswith("compresseur-") for k in v.signales)


def test_rallumee_le_compte_repart_de_zero(creer, horloge, rdv):
    v = maison(creer, w=0, prise="off")
    lancer(v._async_surveiller())
    avance(v, horloge, 10 * H)
    v.hass.states.table[PRISE] = FauxEtat("on", {})
    avance(v, horloge, 60)
    avance(v, horloge, 3 * H - 1)
    assert envoyes(v) == [], "dix heures d'extinction ne comptent pas comme du repos"
    avance(v, horloge, 1)
    assert len(envoyes(v)) == 1


def test_une_prise_muette_ne_dit_rien_et_ne_retire_rien(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    assert len(envoyes(v)) == 1
    v.hass.states.table[PRISE] = FauxEtat("unavailable", {})
    avance(v, horloge, H)
    assert retires(v) == [] and len(envoyes(v)) == 1, "on ne sait pas : on ne conclut pas"
    assert "compresseur-repos:" + FRIGO in v.signales


def test_une_puissance_muette_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=0)
    v.hass.states.table[PUISSANCE] = FauxEtat("unavailable", {})
    lancer(v._async_surveiller())
    for _ in range(6):
        avance(v, horloge, H)
    assert envoyes(v) == [] and rdv.vivants() == []


def test_un_trou_dans_la_mesure_ne_compte_pas_comme_du_repos(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 2 * H)
    v.hass.states.table[PUISSANCE] = FauxEtat("unavailable", {})
    avance(v, horloge, 3 * H)
    v.hass.states.table[PUISSANCE] = watts(0)
    avance(v, horloge, 60)
    avance(v, horloge, 2 * H)
    assert envoyes(v) == [], "le compte repart quand la mesure revient"
    avance(v, horloge, H)
    assert len(envoyes(v)) == 1


# ── Ce qui n'est pas lié, pas désigné, pas allumé ───────────────────────────

def test_sans_prise_liee_rien_ne_se_juge(creer, horloge, rdv):
    sans = {k: v for k, v in LIEE.items() if k not in ("prise", "puissance", "repos_h", "marche_h")}
    v = maison(creer, w=0, mesure=sans)
    lancer(v._async_surveiller())
    for _ in range(6):
        avance(v, horloge, H)
    assert envoyes(v) == [] and rdv.vivants() == []
    assert lancer(v.async_etat())["compresseurs"] == {}


def test_une_prise_qui_s_appelle_frigo_mais_n_est_pas_liee_ne_dit_rien(creer, horloge, rdv):
    v = creer({"froid": {"actif": True, "mesures": {}}},
              {"switch.frigo_cuisine": FauxEtat("on", {"friendly_name": "Frigo"}), "sensor.frigo_cuisine_puissance": watts(0)})
    lancer(v._async_surveiller())
    avance(v, horloge, 10 * H)
    assert envoyes(v) == [] and rdv.vivants() == [], "un nom ne désigne jamais un frigo"


def test_la_surveillance_du_froid_eteinte_ne_dit_rien(creer, horloge, rdv):
    v = maison(creer, w=0, froid_actif=False)
    lancer(v._async_surveiller())
    avance(v, horloge, 10 * H)
    assert envoyes(v) == [] and rdv.vivants() == []


def test_critique_est_la_case_de_la_mesure_de_froid(creer, horloge, rdv):
    v = maison(creer, w=0, critique=True)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    (n,) = envoyes(v)
    assert n["data"].get("push") or n["data"].get("channel"), "cochée : par le canal critique"


def test_critique_vaut_aussi_pour_la_marche_sans_pause(creer, horloge, rdv):
    v = maison(creer, w=85, critique=True)
    lancer(v._async_surveiller())
    avance(v, horloge, 2 * H)
    (n,) = envoyes(v)
    assert n["data"].get("push") or n["data"].get("channel")


def test_une_puissance_muette_ne_retire_pas_la_marche_sans_pause(creer, horloge, rdv):
    v = maison(creer, w=85)
    lancer(v._async_surveiller())
    avance(v, horloge, 2 * H)
    assert len(envoyes(v)) == 1
    v.hass.states.table[PUISSANCE] = FauxEtat("unavailable", {})
    avance(v, horloge, 60)
    assert retires(v) == [] and "compresseur-marche:" + FRIGO in v.signales, "on ne sait pas : on ne conclut pas"


def test_les_heures_reglees_sont_celles_du_jugement(creer, horloge, rdv):
    v = maison(creer, w=0, mesure={**LIEE, "repos_h": 1, "marche_h": 1})
    lancer(v._async_surveiller())
    assert rdv.vivants()[0]["delai"] == H
    avance(v, horloge, H)
    assert envoyes(v)[0]["message"] == "Frigo cuisine : aucun cycle du compresseur depuis 1 h. Vérifiez l’alimentation."
    v = maison(creer, w=85, mesure={**LIEE, "repos_h": 1, "marche_h": 1})
    lancer(v._async_surveiller())
    avance(v, horloge, H)
    assert envoyes(v)[0]["message"] == "Frigo cuisine : le compresseur marche sans pause depuis 1 h."
    v = maison(creer, w=85, mesure={**LIEE, "repos_h": 1, "marche_h": 5})
    lancer(v._async_surveiller())
    avance(v, horloge, 4 * H)
    assert envoyes(v) == []


def test_en_observation_le_telephone_se_simule(creer, horloge, rdv):
    v = maison(creer, w=0, simulation=True)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    assert envoyes(v) == []
    journal = lancer(v.regles.journal(limite=10, module="veilles"))
    assert any(j["regle"] == "compresseur" for j in journal)


def test_jamais_une_commande_au_frigo_ni_a_sa_prise(creer, horloge, rdv):
    v = maison(creer, w=0, critique=True)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    v.hass.states.table[PUISSANCE] = watts(90)
    avance(v, horloge, 3 * H)
    v.hass.states.table[PRISE] = FauxEtat("off", {})
    avance(v, horloge, 60)
    assert {x[0] for x in v.hass.services.appels} == {"notify"}, "des notifications, jamais un ordre à la prise"


def test_delier_la_mesure_retire_ce_qui_avait_ete_dit_et_oublie_les_marches(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    avance(v, horloge, 3 * H)
    assert "compresseur-repos:" + FRIGO in v.signales
    v.cfg["froid"]["mesures"][FRIGO] = {k: x for k, x in LIEE.items() if k not in ("prise", "puissance", "repos_h", "marche_h")}
    lancer(v._async_surveiller())
    assert not any(k.startswith("compresseur-") for k in v.signales)
    assert FRIGO not in v._compresseurs_suivi and FRIGO not in v._compresseurs_depuis


# ── La part de marche, vue de l'écran ───────────────────────────────────────

def test_l_ecran_lit_la_part_de_marche_et_l_etat(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    assert lancer(v.async_etat())["compresseurs"][FRIGO]["part_24h"] is None, "moins de dix minutes d'observation"
    # Une heure : vingt minutes de marche, quarante de repos.
    v.hass.states.table[PUISSANCE] = watts(90)
    lancer(v._async_surveiller())
    horloge["t"] += 1200
    v.hass.states.table[PUISSANCE] = watts(0)
    lancer(v._async_surveiller())
    avance(v, horloge, 2400)
    e = lancer(v.async_etat())["compresseurs"][FRIGO]
    assert e["etat"] == "repos" and e["prise"] == PRISE and e["repos_h"] == 3 and e["marche_h"] == 2
    assert e["observe_s"] == 3600
    assert e["part_24h"] == pytest.approx(0.333, abs=0.001)
    assert e["depuis"] == T0 + 1200, "au repos depuis la fin de la marche"


def test_l_ecran_dit_marche_coupee_ou_muette(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    v.hass.states.table[PUISSANCE] = watts(90)
    avance(v, horloge, 60)
    e = lancer(v.async_etat())["compresseurs"][FRIGO]
    assert e["etat"] == "marche" and e["depuis"] == T0 + 60
    v.hass.states.table[PRISE] = FauxEtat("off", {})
    assert lancer(v.async_etat())["compresseurs"][FRIGO]["etat"] == "coupee"
    v.hass.states.table[PRISE] = FauxEtat("unavailable", {})
    assert lancer(v.async_etat())["compresseurs"][FRIGO]["etat"] == "muette"
    v.hass.states.table[PRISE] = FauxEtat("on", {})
    v.hass.states.table[PUISSANCE] = FauxEtat("unknown", {})
    assert lancer(v.async_etat())["compresseurs"][FRIGO]["etat"] == "muette"


# ── Ce qui se garde ─────────────────────────────────────────────────────────

def test_les_marches_et_la_premiere_observation_se_gardent_et_se_relisent(creer, horloge, rdv):
    v = maison(creer, w=0)
    lancer(v._async_surveiller())
    v.hass.states.table[PUISSANCE] = watts(90)
    avance(v, horloge, 60)
    v.hass.states.table[PUISSANCE] = watts(0)
    avance(v, horloge, 1200)
    assert v._compresseurs_a_garder is True
    lancer(v._async_garder())
    assert v._depot.contenu["compresseurs"] == {FRIGO: {"depuis": T0, "passages": [[T0 + 60, T0 + 1260]]}}
    assert v._compresseurs_a_garder is False
    v2 = maison(creer, w=0)
    v2._depot = v._depot
    lancer(v2._async_lire_etat())
    assert v2._compresseurs_passages == {FRIGO: [{"debut": T0 + 60, "fin": T0 + 1260}]}
    assert v2._compresseurs_depuis == {FRIGO: T0}


def test_sans_prise_liee_l_etat_garde_sa_forme_d_avant(creer, horloge, rdv):
    v = maison(creer, w=0, mesure={k: x for k, x in LIEE.items() if k not in ("prise", "puissance", "repos_h", "marche_h")})
    lancer(v._async_surveiller())
    lancer(v._async_garder())
    assert "compresseurs" not in v._depot.contenu


def test_un_etat_abime_se_relit_propre(creer, horloge, rdv):
    v = maison(creer, w=0)
    v._depot.contenu = {"signales": [], "compresseurs": {
        FRIGO: {"depuis": "hier", "passages": [[T0 - 100, T0 - 50], "x", [T0 - 50, T0 - 100], [T0 - 30 * H, T0 - 29 * H]]},
        "switch.pas_une_mesure": {"depuis": T0, "passages": []}, "sensor.autre": "x"}}
    lancer(v._async_lire_etat())
    assert v._compresseurs_passages == {FRIGO: [{"debut": T0 - 100, "fin": T0 - 50}]}, "ni le texte, ni l'inversée, ni la trop vieille"
    assert FRIGO not in v._compresseurs_depuis, "une date illisible n'est pas une date"
    v._depot.contenu = {"signales": [], "compresseurs": "n'importe quoi"}
    lancer(v._async_lire_etat())
    assert v._compresseurs_passages == {} and v._compresseurs_depuis == {}


def test_un_redemarrage_ne_dit_rien_d_emblee(creer, horloge, rdv):
    """Le suivi vit en mémoire : après un redémarrage, le repos se recompte depuis la première mesure lisible."""
    v = maison(creer, w=0)
    v._depot.contenu = {"signales": [], "compresseurs": {FRIGO: {"depuis": T0 - 20 * H, "passages": [[T0 - 19 * H, T0 - 18 * H]]}}}
    lancer(v._async_lire_etat())
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "dix-huit heures sans marche connue, mais un redémarrage : on ne l'invente pas"
    avance(v, horloge, 3 * H)
    assert len(envoyes(v)) == 1


# ── La configuration ────────────────────────────────────────────────────────

def test_la_configuration_du_compresseur_se_relit_propre(module):
    lie = {"genre": "frigo", "prise": "switch.a", "puissance": "sensor.a_w", "repos_h": 99, "marche_h": 0}
    propre = module.froid_propre({"mesures": {
        "sensor.f1": lie,
        "sensor.f2": {"genre": "congelo", "prise": "light.pas_une_prise", "puissance": "sensor.x"},
        "sensor.f3": {"genre": "frigo", "prise": "switch.b", "puissance": "switch.pas_un_capteur"},
        "sensor.f4": {"genre": "frigo", "prise": "switch.b"},
        "sensor.f5": {"genre": "frigo", "prise": "switch.a", "puissance": "sensor.a_w"}}})["mesures"]
    assert propre["sensor.f1"]["prise"] == "switch.a" and propre["sensor.f1"]["puissance"] == "sensor.a_w"
    assert propre["sensor.f1"]["repos_h"] == 24 and propre["sensor.f1"]["marche_h"] == 1, "les heures restent dans leurs bornes"
    for sans in ("sensor.f2", "sensor.f3", "sensor.f4", "sensor.f5"):
        assert not ({"prise", "puissance", "repos_h", "marche_h"} & set(propre[sans])), sans + " : pas de lien, pas de clé"
    assert set(propre["sensor.f2"]) == {"genre", "seuil", "duree_min", "porte", "critique"}, "la forme d'avant, sans lien"


def test_les_heures_par_defaut(module):
    propre = module.froid_propre({"mesures": {"sensor.f": {"prise": "switch.a", "puissance": "sensor.a_w"}}})["mesures"]["sensor.f"]
    assert (propre["repos_h"], propre["marche_h"]) == (3, 2)


def test_les_entites_du_compresseur_sont_ecoutees(creer):
    v = maison(creer, w=0)
    assert {FRIGO, PRISE, PUISSANCE} <= set(v._suivis_surveillance())
