"""Lot B (ADR 0402), M5 : un onduleur qui prend le relais.

Ce qui compte :
  * un onduleur se reconnaît à la PLATEFORME de ses entités et à leur CLASSE — jamais à un nom ;
  * l'état se lit dans le vocabulaire du protocole ; un état inconnu ou muet ne dit RIEN (ni coupure, ni retour) ;
  * la coupure se dit UNE fois aux administrateurs, après un court délai, et se retire quand le courant revient ;
  * la batterie presque vide est ordinaire : « Critique » est une case à cocher, jamais un défaut ;
  * aucune commande n'est jamais envoyée à l'onduleur.
La lecture de l'état est la même que celle de l'écran (src/onduleur.js) : tests/fixtures/onduleur_parite.json.
"""
from __future__ import annotations

import json
import sys
import types
from pathlib import Path

import pytest

from conftest import charger
from test_veilles import FauxEtat, FauxServices, creer as creer_veilles, lancer, module, regles_module  # noqa: F401

FIXTURE = json.loads((Path(__file__).resolve().parents[1] / "fixtures" / "onduleur_parite.json").read_text(encoding="utf-8"))


class Ent(types.SimpleNamespace):
    def __init__(self, entity_id, **champs):
        base = dict(platform="nut", device_id="ups1", disabled_by=None, hidden_by=None, translation_key=None,
                    entity_category=None, area_id=None)
        base.update(champs)
        super().__init__(entity_id=entity_id, **base)


@pytest.fixture
def ond():
    return charger("onduleur")


@pytest.fixture
def creer(creer_veilles):
    def fabrique(config=None, etats=None, **plus):
        return creer_veilles(config, etats, notify="mobile_app_pixel", services=FauxServices(("mobile_app_pixel",)), **plus)
    return fabrique


@pytest.fixture
def horloge(module, monkeypatch):
    etat = {"t": 1_800_000_000.0}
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
        return [p for p in self.poses if not p["annule"] and "_poser_echeance" in p["rappel"].__qualname__]


@pytest.fixture
def rdv(monkeypatch):
    r = Rdv()
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_call_later", r)
    return r


def registres(monkeypatch, entrees):
    reg = types.SimpleNamespace(entities={e.entity_id: e for e in entrees})
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda _h: reg)


def envoyes(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") != "clear_notification"]


def retires(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") == "clear_notification"]


ENTREES = [
    Ent("sensor.ups_status"),
    Ent("sensor.ups_charge"),
    Ent("sensor.ups_runtime", translation_key="battery_runtime"),
    Ent("sensor.ups_runtime_low", translation_key="battery_runtime_low"),
]


def etats(statut="OL", charge=100, autonomie=1800, unite="s"):
    return {
        "sensor.ups_status": FauxEtat(statut, {"friendly_name": "Onduleur salon"}),
        "sensor.ups_charge": FauxEtat(str(charge), {"device_class": "battery", "unit_of_measurement": "%"}),
        "sensor.ups_runtime": FauxEtat(str(autonomie), {"device_class": "duration", "unit_of_measurement": unite}),
        "sensor.ups_runtime_low": FauxEtat("300", {"device_class": "duration", "unit_of_measurement": "s"}),
    }


def onduleur(creer, monkeypatch, statut="OL", config=None, entrees=None, simulation=False, **mesures):
    registres(monkeypatch, ENTREES if entrees is None else entrees)
    cfg = {"onduleur": {"actif": True, **(config or {})}}
    if simulation:
        cfg["simulation"] = {"actif": True}
    return creer(cfg, etats(statut, **mesures))


def pose(v, statut=None, **mesures):
    """Change ce que dit l'onduleur, sans toucher à la maison."""
    nouveau = etats(statut or "OL", **mesures)
    for haid, st in nouveau.items():
        if statut is not None or haid != "sensor.ups_status":
            v.hass.states.table[haid] = st


# ── Le pur ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("etat,attendu", FIXTURE["statuts"])
def test_l_etat_se_lit_dans_le_vocabulaire_du_protocole(ond, etat, attendu):
    assert ond.statut(etat) == attendu


@pytest.mark.parametrize("valeur,unite,attendu", FIXTURE["autonomies"])
def test_l_autonomie_se_lit_dans_son_unite(ond, valeur, unite, attendu):
    assert ond.autonomie_minutes(valeur, unite) == attendu


@pytest.mark.parametrize("liste,attendu", FIXTURE["pires"])
def test_la_pire_lecture_l_emporte(ond, liste, attendu):
    assert ond.pire(liste) == attendu


def test_un_onduleur_se_reconnait_a_sa_plateforme_pas_a_son_nom(ond):
    entrees = [Ent("sensor.ups_status"), Ent("sensor.onduleur_garage", platform="template", device_id="autre"),
               Ent("sensor.ups_charge"), Ent("sensor.ups_runtime", translation_key="battery_runtime")]
    lus = etats("OL")
    lus["sensor.onduleur_garage"] = FauxEtat("OL", {})
    groupes = ond.onduleurs_de(entrees, lambda h: (lus[h].state, lus[h].attributes) if h in lus else None)
    assert list(groupes) == ["ups1"], "un « onduleur » d'une autre plateforme n'en est pas un"
    assert groupes["ups1"] == {"statut": ["sensor.ups_status"], "charge": ["sensor.ups_charge"], "autonomie": ["sensor.ups_runtime"]}


def test_une_duree_qui_n_est_pas_l_autonomie_est_ecartee(ond):
    lus = etats("OL")
    groupes = ond.onduleurs_de(ENTREES, lambda h: (lus[h].state, lus[h].attributes))
    assert groupes["ups1"]["autonomie"] == ["sensor.ups_runtime"], "le seuil `battery_runtime_low` n'est pas l'autonomie"


def test_deux_durees_possibles_aucune_n_est_choisie_au_hasard(ond):
    entrees = [Ent("sensor.ups_status"), Ent("sensor.d1", translation_key="battery_runtime"), Ent("sensor.d2", translation_key="runtime")]
    lus = {"sensor.ups_status": FauxEtat("OL", {}), "sensor.d1": FauxEtat("10", {"device_class": "duration", "unit_of_measurement": "min"}),
           "sensor.d2": FauxEtat("20", {"device_class": "duration", "unit_of_measurement": "min"})}
    groupes = ond.onduleurs_de(entrees, lambda h: (lus[h].state, lus[h].attributes))
    assert groupes["ups1"]["autonomie"] == []


def test_un_onduleur_muet_reste_un_onduleur_et_un_nombre_n_est_pas_un_etat(ond):
    entrees = [Ent("sensor.ups_status"), Ent("sensor.ups_load")]
    lus = {"sensor.ups_status": FauxEtat("unavailable", {}), "sensor.ups_load": FauxEtat("34", {})}
    groupes = ond.onduleurs_de(entrees, lambda h: (lus[h].state, lus[h].attributes))
    assert groupes["ups1"]["statut"] == ["sensor.ups_status"], "le chiffre de charge n'est pas un état ; le muet reste candidat"


def test_une_entite_desactivee_ou_sans_appareil_est_ignoree(ond):
    entrees = [Ent("sensor.a", disabled_by="user"), Ent("sensor.b", device_id=None)]
    assert ond.onduleurs_de(entrees, lambda h: ("OL", {})) == {}


# ── La coupure ──────────────────────────────────────────────────────────────

def test_rien_tant_que_le_courant_est_la(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OL")
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and retires(v) == []


def test_une_coupure_se_dit_une_fois_apres_le_delai(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB DISCHRG")
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "trente secondes : une coupure d'un instant ne dit rien"
    assert rdv.vivants()[0]["delai"] == 30
    horloge["t"] += 30
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Coupure de courant : l’onduleur tient encore 30 min."
    assert n["data"]["tag"] == "loggia-veilles-coupure-ups1"
    assert "push" not in n["data"] and "channel" not in n["data"], "la coupure est ordinaire"
    horloge["t"] += 600
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1, "une seule notification par coupure"


def test_la_coupure_part_aux_administrateurs(module):
    import ast
    arbre = ast.parse(Path(module.__file__).read_text(encoding="utf-8"))
    pour = []
    for n in ast.walk(arbre):
        if isinstance(n, ast.AsyncFunctionDef) and n.name == "_async_onduleur":
            for c in ast.walk(n):
                if isinstance(c, ast.Call) and getattr(c.func, "attr", None) == "_async_prevenir":
                    pour += [k.value.value for k in c.keywords if k.arg == "pour" and isinstance(k.value, ast.Constant)]
    assert pour and set(pour) == {"admins"}, "chaque envoi de l'onduleur dit « admins »"


def test_le_retour_du_courant_retire_la_notification(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB")
    lancer(v._async_surveiller())
    horloge["t"] += 30
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1 and retires(v) == []
    pose(v, "OL")
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-coupure-ups1"]
    assert not [k for k in v.signales if k.startswith(("coupure:", "onduleur:"))]
    lancer(v._async_surveiller())
    assert len(retires(v)) == 1, "le retrait ne se répète pas"


def test_une_coupure_d_un_instant_ne_dit_rien_ni_ne_retire(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB")
    lancer(v._async_surveiller())
    horloge["t"] += 5
    pose(v, "OL")
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and retires(v) == []
    pose(v, "OB")
    lancer(v._async_surveiller())
    horloge["t"] += 26
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "le délai repart de zéro à chaque coupure : 31 s depuis la première, 26 depuis la seconde"


def test_un_etat_muet_ou_inconnu_ne_dit_rien_et_ne_retire_rien(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB")
    lancer(v._async_surveiller())
    horloge["t"] += 30
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1
    for mot in ("unavailable", "unknown", "BYPASS", "RB"):
        pose(v, mot)
        lancer(v._async_surveiller())
    assert retires(v) == [] and len(envoyes(v)) == 1, "muet : on ne sait pas, on ne retire pas"
    assert "coupure:ups1" in v.signales


def test_batterie_presque_vide_sans_delai_et_ordinaire(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB LB", charge=12, autonomie=240)
    lancer(v._async_surveiller())
    messages = [n["message"] for n in envoyes(v)]
    assert "L’onduleur est presque vide (12 %)." in messages
    assert "Coupure de courant : l’onduleur tient encore 4 min." in messages, "« bas » ne laisse pas attendre le délai"
    assert all("push" not in n["data"] and "channel" not in n["data"] for n in envoyes(v)), "rien de critique par défaut"


def test_la_charge_sous_le_seuil_sur_batterie_dit_presque_vide(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", charge=18)
    lancer(v._async_surveiller())
    assert [n["message"] for n in envoyes(v)] == ["L’onduleur est presque vide (18 %)."], "la coupure attend son délai"
    pose(v, charge=15)
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1, "une seule fois par coupure"


def test_la_charge_basse_sur_le_secteur_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OL CHRG", charge=5)
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "un onduleur qui se recharge n'est pas presque vide"


def test_critique_est_une_case_a_cocher(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB LB", config={"critique": True}, charge=10)
    lancer(v._async_surveiller())
    bas = next(n for n in envoyes(v) if "presque vide" in n["message"])
    coupure = next(n for n in envoyes(v) if "Coupure" in n["message"])
    assert bas["data"].get("push") or bas["data"].get("channel"), "cochée : par le canal critique"
    assert "push" not in coupure["data"] and "channel" not in coupure["data"], "la case ne vaut que pour la batterie presque vide"


def test_le_seuil_se_regle(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", config={"seuil": 50}, charge=45)
    lancer(v._async_surveiller())
    assert [n["message"] for n in envoyes(v)] == ["L’onduleur est presque vide (45 %)."]


def test_sans_autonomie_connue_il_a_pris_le_relais(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", autonomie=27, unite="")
    lancer(v._async_surveiller())
    horloge["t"] += 30
    lancer(v._async_surveiller())
    assert [n["message"] for n in envoyes(v)] == ["Coupure de courant : l’onduleur a pris le relais."]


def test_le_delai_se_regle_et_zero_dit_tout_de_suite(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", config={"delai_s": 0})
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_un_nouveau_cycle_apres_le_retour_du_courant(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", config={"delai_s": 0})
    lancer(v._async_surveiller())
    pose(v, "OL")
    lancer(v._async_surveiller())
    pose(v, "OB")
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 2 and len(retires(v)) == 1


def test_un_signalement_garde_au_redemarrage_se_retire_si_le_courant_est_revenu(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OL")
    # Au redémarrage, Loggia ne se souvient plus de qui a reçu l'étiquette : il écrit aux téléphones découverts.
    v.hass.services.async_services = lambda: {"notify": {"mobile_app_pixel": object()}}
    v.signales.add("coupure:ups1")
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-coupure-ups1"]


def test_aucun_onduleur_dans_la_maison_rien_ne_se_passe(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", entrees=[])
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []
    assert lancer(v.async_etat())["onduleurs"] == []


def test_un_registre_illisible_ne_juge_rien_et_ne_purge_rien(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB")
    v.signales.add("coupure:ups1")

    def casse(_h):
        raise RuntimeError("registre fermé")
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", casse)
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and "coupure:ups1" in v.signales


def test_un_onduleur_retire_du_registre_oublie_son_signalement(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OL")
    v.signales.add("coupure:fantome")
    lancer(v._async_surveiller())
    assert "coupure:fantome" not in v.signales


def test_eteint_l_onduleur_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", config={"actif": False, "delai_s": 0})
    lancer(v._async_surveiller())
    assert envoyes(v) == []


def test_en_observation_le_telephone_se_simule(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB", config={"delai_s": 0}, simulation=True)
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    journal = lancer(v.regles.journal(limite=10, module="veilles"))
    assert any(j["regle"] == "onduleur" for j in journal), "ce qui serait parti se note"


def test_jamais_une_commande_a_l_onduleur(creer, monkeypatch, horloge, rdv):
    v = onduleur(creer, monkeypatch, "OB LB", config={"delai_s": 0, "critique": True}, charge=3)
    lancer(v._async_surveiller())
    pose(v, "OL")
    lancer(v._async_surveiller())
    assert {c[0] for c in v.hass.services.appels} == {"notify"}, "des notifications, jamais un ordre à une entité"


def test_les_entites_de_l_onduleur_sont_ecoutees(creer, monkeypatch):
    v = onduleur(creer, monkeypatch, "OL")
    assert {"sensor.ups_status", "sensor.ups_charge", "sensor.ups_runtime"} <= set(v._suivis_surveillance())
    assert "sensor.ups_runtime_low" not in v._suivis_surveillance()


def test_l_ecran_sait_s_il_y_a_un_onduleur(creer, monkeypatch):
    v = onduleur(creer, monkeypatch, "OL")
    assert lancer(v.async_etat())["onduleurs"] == [{"id": "ups1", "nom": "Onduleur salon"}]


def test_le_reglage_de_l_onduleur_d_emblee_et_relu_propre(module):
    d = module.DEFAUT["onduleur"]
    assert d == {"actif": True, "critique": False, "seuil": 20, "delai_s": 30}, "allumé, ordinaire, vingt pour cent, trente secondes"
    propre = module.onduleur_propre({"actif": "oui", "critique": 1, "seuil": 1000, "delai_s": -4})
    assert propre == {"actif": False, "critique": False, "seuil": 90, "delai_s": 0}
    assert module.onduleur_propre("n'importe quoi") == {"actif": False, "critique": False, "seuil": 20, "delai_s": 30}
    assert module.onduleur_propre({"actif": True, "seuil": "x", "delai_s": None})["seuil"] == 20
