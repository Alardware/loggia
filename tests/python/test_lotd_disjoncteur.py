"""Lot D (ADR 0406), C17 : la charge du disjoncteur.

Ce qui compte :
  * la puissance souscrite n'est JAMAIS supposee : saisie, sinon un capteur en kVA ou en VA qui ne mesure pas (diagnostic,
    configuration, ou sans `state_class`) ; deux valeurs differentes, ou rien : aucune ;
  * la puissance du reseau vient de la fiche Energie, sinon des preferences du tableau Energie (ses trois formes) ;
  * la veille previent UNE fois, apres le maintien, les personnes a la maison, et se retire quand la charge redescend de
    dix points ; elle n'envoie aucune commande ;
  * sans souscription, ou sans mesure, rien.
"""
from __future__ import annotations

import sys

import pytest

from conftest import charger
from test_veilles import FauxEtat, FauxServices, creer as creer_veilles, lancer, module, regles_module  # noqa: F401


@pytest.fixture
def dj():
    return charger("disjoncteur")


@pytest.fixture
def creer(creer_veilles):
    def fabrique(config=None, etats=None, partage=None):
        v = creer_veilles(config, etats, notify="mobile_app_pixel", services=FauxServices(("mobile_app_pixel",)))
        for cle, valeur in (partage or {}).items():
            lancer(v.store.async_set_shared(cle, valeur))
        return v
    return fabrique


@pytest.fixture
def horloge(module, monkeypatch):
    etat = {"t": 1_800_000_000.0}
    monkeypatch.setattr(module.time, "time", lambda: etat["t"])
    return etat


@pytest.fixture
def rdv(monkeypatch):
    poses = []

    def poser(_hass, delai, rappel):
        poses.append(delai)
        return lambda: None
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_call_later", poser)
    return poses


def envoyes(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") != "clear_notification"]


def retires(v):
    return [c[2] for c in v.hass.services.appels if c[0] == "notify" and c[2].get("message") == "clear_notification"]


# ── Le module pur ───────────────────────────────────────────────────────────

def test_le_reglage_se_relit_borne(dj):
    assert dj.propre(None) == {"actif": True, "seuil": 90, "duree_min": 3}
    assert dj.propre({"actif": False, "seuil": 300, "duree_min": 0}) == {"actif": False, "seuil": 100, "duree_min": 1}
    assert dj.propre({"seuil": True, "duree_min": "beaucoup"}) == {"actif": True, "seuil": 90, "duree_min": 3}


def test_la_souscription_saisie_est_bornee(dj):
    assert dj.kva_saisi({"kva": 9}) == 9.0
    assert dj.kva_saisi({"kva": 0}) is None
    assert dj.kva_saisi({"kva": 120}) is None, "au-dela de 36 kVA, ce n'est pas une souscription"
    assert dj.kva_saisi({"kva": True}) is None
    assert dj.kva_saisi(None) is None


def test_la_souscription_decouverte_ne_suppose_rien(dj):
    assert dj.kva_decouvert([("9", "kVA", None, None)]) == 9.0
    assert dj.kva_decouvert([("6000", "VA", "measurement", "diagnostic")]) == 6.0
    # Une MESURE en kVA (une puissance apparente qui bouge) n'est pas une souscription.
    assert dj.kva_decouvert([("3.2", "kVA", "measurement", None)]) is None
    # Deux valeurs differentes : aucune n'est choisie ; deux fois la meme : elle.
    assert dj.kva_decouvert([("9", "kVA", None, None), ("12", "kVA", None, None)]) is None
    assert dj.kva_decouvert([("9", "kVA", None, None), ("9000", "VA", None, "config")]) == 9.0
    # Ni des watts, ni des amperes, ni un etat muet.
    assert dj.kva_decouvert([("9000", "W", None, None), ("45", "A", None, None), ("unavailable", "kVA", None, None)]) is None
    assert dj.kva_decouvert([]) is None


def test_la_puissance_du_reseau_vient_de_la_fiche_puis_du_tableau(dj):
    assert dj.puissances_reseau({"consoNow": "sensor.net"}, None) == ["sensor.net"]
    assert dj.puissances_reseau({"consoNowParts": ["sensor.b", "sensor.a", 4]}, None) == ["sensor.a", "sensor.b"]
    assert dj.puissances_reseau({"gridNow": "sensor.achat"}, None) == ["sensor.achat"]
    prefs = {"energy_sources": [
        {"type": "grid", "stat_rate": "sensor.c1"},
        {"type": "grid", "power": [{"stat_rate": "sensor.c2"}, {"power_config": {"stat_rate": "sensor.c3"}}]},
        {"type": "solar", "stat_rate": "sensor.soleil"},
    ]}
    assert dj.puissances_reseau(None, prefs) == ["sensor.c1", "sensor.c2", "sensor.c3"]
    assert dj.puissances_reseau({"consoNow": "switch.x"}, None) == [], "seul un capteur se lit"
    assert dj.puissances_reseau(None, None) == []


def test_la_charge_se_borne_et_ne_suppose_rien(dj):
    assert dj.charge([4500], 9) == 50
    assert dj.charge([3000, 3000], 6) == 100
    assert dj.charge([-800], 6) == 0, "la maison qui revend ne tire rien"
    assert dj.charge([20000], 6) == 100
    assert dj.charge([4500], None) is None
    assert dj.charge([None], 9) is None


# ── La veille ───────────────────────────────────────────────────────────────

FICHE = {"loggia_energyHaids": {"consoNow": "sensor.reseau"}, "loggia_energie": {"kva": 6}}


def reseau(w):
    return {"sensor.reseau": FauxEtat(str(w), {"unit_of_measurement": "W", "device_class": "power"})}


def test_rien_sous_le_seuil(creer, horloge, rdv):
    v = creer(None, reseau(3000), FICHE)
    assert lancer(v._async_disjoncteur()) is None
    assert not envoyes(v) and not v.signales


def test_le_disjoncteur_se_dit_une_fois_apres_le_maintien(creer, horloge, rdv):
    v = creer(None, reseau(5800), FICHE)
    echeance = lancer(v._async_disjoncteur())
    assert echeance == horloge["t"] + 180, "trois minutes de maintien avant de parler"
    assert not envoyes(v)
    horloge["t"] += 180
    lancer(v._async_disjoncteur())
    dits = envoyes(v)
    assert len(dits) == 1 and "97" in dits[0]["message"]
    assert "disjoncteur:sensor.reseau" in v.signales
    horloge["t"] += 600
    lancer(v._async_disjoncteur())
    assert len(envoyes(v)) == 1, "une fois par episode"
    # Ni service ni commande : seul le telephone a ete appele.
    assert all(c[0] == "notify" for c in v.hass.services.appels)


def test_un_creux_remet_le_maintien_a_zero(creer, horloge, rdv):
    v = creer(None, reseau(5800), FICHE)
    lancer(v._async_disjoncteur())
    horloge["t"] += 120
    v.hass.states.table.update(reseau(2000))
    lancer(v._async_disjoncteur())
    v.hass.states.table.update(reseau(5800))
    horloge["t"] += 120
    lancer(v._async_disjoncteur())
    assert not envoyes(v), "le maintien repart du dernier depassement"


def test_la_notification_se_retire_quand_la_charge_redescend(creer, horloge, rdv):
    v = creer({"disjoncteur": {"duree_min": 1}}, reseau(5800), FICHE)
    lancer(v._async_disjoncteur())
    horloge["t"] += 60
    lancer(v._async_disjoncteur())
    assert len(envoyes(v)) == 1
    # 85 % : sous le seuil, pas encore sous l'hysterese (90 - 10) — la cle reste.
    v.hass.states.table.update(reseau(5100))
    lancer(v._async_disjoncteur())
    assert "disjoncteur:sensor.reseau" in v.signales and not retires(v)
    v.hass.states.table.update(reseau(2000))
    lancer(v._async_disjoncteur())
    assert "disjoncteur:sensor.reseau" not in v.signales
    assert len(retires(v)) == 1


def test_sans_souscription_rien_n_est_dit(creer, horloge, rdv):
    v = creer(None, reseau(20000), {"loggia_energyHaids": {"consoNow": "sensor.reseau"}})
    assert lancer(v._async_disjoncteur()) is None
    horloge["t"] += 3600
    lancer(v._async_disjoncteur())
    assert not envoyes(v) and not v.signales


def test_la_souscription_decouverte_suffit(creer, horloge, rdv):
    etats = {**reseau(8800), "sensor.compteur_souscription": FauxEtat("9", {"unit_of_measurement": "kVA"})}
    v = creer({"disjoncteur": {"duree_min": 1}}, etats, {"loggia_energyHaids": {"consoNow": "sensor.reseau"}})
    lancer(v._async_disjoncteur())
    horloge["t"] += 60
    lancer(v._async_disjoncteur())
    assert len(envoyes(v)) == 1 and "98" in envoyes(v)[0]["message"]


def test_eteinte_elle_ne_lit_rien(creer, horloge, rdv):
    v = creer({"disjoncteur": {"actif": False, "duree_min": 1}}, reseau(5800), FICHE)
    lancer(v._async_disjoncteur())
    horloge["t"] += 60
    lancer(v._async_disjoncteur())
    assert not envoyes(v)


def test_le_message_a_sa_cle_dans_les_catalogues(module):
    """Le gabarit du telephone se traduit : il est dans CLES_TELEPHONE, donc dans textes_catalogue.py."""
    catalogue = charger("textes_catalogue")
    assert all(module.MSG_DISJONCTEUR in catalogue.TEXTES[langue] for langue in ("en", "de", "nl", "it", "es", "pl"))


def test_l_ecran_sait_si_la_carte_a_un_sens(creer, horloge, rdv):
    """La carte des veilles ne se montre que si la souscription ET la mesure du reseau sont connues."""
    assert lancer(creer(None, reseau(1000), FICHE).async_etat())["disjoncteur"] == {"kva": 6.0, "mesure": True}
    sans_kva = lancer(creer(None, reseau(1000), {"loggia_energyHaids": {"consoNow": "sensor.reseau"}}).async_etat())
    assert sans_kva["disjoncteur"] == {"kva": None, "mesure": True}
    sans_mesure = lancer(creer(None, {}, {"loggia_energie": {"kva": 9}}).async_etat())
    assert sans_mesure["disjoncteur"] == {"kva": 9.0, "mesure": False}
