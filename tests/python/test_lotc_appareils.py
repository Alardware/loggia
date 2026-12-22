"""Lot C (ADR 0405) : faire sonner un telephone (C22), les boutons d'un detecteur (M3).

Les regles tenues ici, une par defaut qu'on veut empecher :
  * « Faire sonner » ne part qu'au telephone de LA personne choisie, en son
    critique (il traverse le mode silencieux) - jamais au service de repli de
    Parametres > Alertes, ni aux telephones des autres ;
  * une deuxieme sonnerie dans les 30 s ne part pas : le serveur dit combien
    attendre ;
  * une personne sans telephone de l'application est refusee, sans envoi ;
  * le bouton de test ou de silence d'un detecteur se reconnait a sa cle stable
    (par integration) et l'index ne porte que le role, jamais l'identifiant.
"""
from __future__ import annotations

import asyncio
from datetime import datetime

import pytest

import test_discovery as banc_index
from conftest import FauxStore, charger
from test_discovery import entite, poser
from test_lotb_socle import FauxHass, FauxMagasin

decouverte = banc_index.decouverte


def lancer(coro):
    return asyncio.run(coro)


@pytest.fixture
def regles_module():
    return charger("regles")


@pytest.fixture
def telephone():
    return charger("telephone")


GENS = [
    {"person": "person.alex", "nom": "Alex", "present": True, "admin": True,
     "appareils": [{"service": "mobile_app_pixel", "nom": "Pixel"}]},
    {"person": "person.sam", "nom": "Sam", "present": False, "admin": False,
     "appareils": [{"service": "mobile_app_iphone", "nom": "iPhone"}, {"service": "telegram", "nom": "Telegram"}]},
    {"person": "person.lou", "nom": "Lou", "present": True, "admin": False, "appareils": []},
]


@pytest.fixture
def regles(regles_module, monkeypatch):
    async def decouvrir(_hass):
        return GENS

    monkeypatch.setattr(regles_module.destinataires, "decouvrir", decouvrir)
    r = regles_module.Regles(FauxHass(), FauxMagasin({"service": "mobile_app_pixel"}))
    r._depot = FauxStore(None)
    r._maintenant = lambda: datetime(2026, 12, 13, 14, 0)
    return r


def test_seules_les_personnes_qui_ont_un_telephone_de_l_application_se_font_sonner(regles):
    assert lancer(regles.telephones()) == ["person.alex", "person.sam"]


def test_sonner_part_au_seul_telephone_de_la_personne_en_son_critique(regles, telephone, regles_module):
    # ASSERTION MODIFIÉE (15/12, ADR 0414) : « chacun le sien » - la sonnerie d'une autre personne demande un administrateur.
    r = lancer(telephone.sonner(regles, "person.sam", admin=True))
    assert r == {"envoye": True, "attendre": 0}
    appels = regles.hass.services.appels
    assert [(d, s) for d, s, _ in appels] == [("notify", "mobile_app_iphone")], "ni le repli, ni Telegram, ni le telephone d'Alex"
    charge = appels[0][2]
    assert charge["message"] == telephone.MSG_SONNER and charge["title"] == telephone.TITRE
    assert charge["data"]["push"] == regles_module.CRITIQUE["push"]
    assert charge["data"]["tag"] == regles_module.etiquette("telephone", "sonner", "person.sam")


def test_une_deuxieme_sonnerie_dans_les_30_s_attend(regles, telephone):
    # ASSERTION MODIFIÉE (15/12, ADR 0414) : un administrateur, pour que les deux personnes soient permises.
    assert lancer(telephone.sonner(regles, "person.alex", admin=True))["envoye"] is True
    deuxieme = lancer(telephone.sonner(regles, "person.alex", admin=True))
    assert deuxieme["envoye"] is False and 1 <= deuxieme["attendre"] <= 30
    assert len(regles.hass.services.appels) == 1
    # L'attente est PAR personne : Sam peut sonner tout de suite.
    assert lancer(telephone.sonner(regles, "person.sam", admin=True))["envoye"] is True


def test_une_personne_sans_telephone_est_refusee_sans_envoi(regles, telephone):
    for qui in ("person.lou", "person.inconnu", "sensor.pas_une_personne"):
        with pytest.raises(ValueError):
            lancer(telephone.sonner(regles, qui, admin=True))
    assert regles.hass.services.appels == []


def test_prevenir_pour_une_personne_ne_retombe_jamais_sur_le_repli(regles):
    """Le telephone refuse : rien d'autre ne part a sa place."""
    async def refuse(*_a, **_k):
        raise RuntimeError("hors ligne")

    regles.hass.services.async_call = refuse
    assert lancer(regles.prevenir("telephone", "sonner", "x", personne="person.sam")) is False


def test_le_bouton_d_un_detecteur_se_reconnait_a_sa_cle():
    v = charger("voisins")
    assert v.bouton_detecteur("button", "shelly", None, "self_test") == "test"
    assert v.bouton_detecteur("button", "shelly", None, "mute_alarm") == "silence"
    assert v.bouton_detecteur("button", "matter", None, "self_test_request") == "test"
    assert v.bouton_detecteur("button", "matter", None, "temporary_mute_request") == "silence"
    assert v.bouton_detecteur("button", "bosch_shc", None, "smoke_test") == "test"
    assert v.bouton_detecteur("button", "mqtt", "0x00158d0001_selftest_zigbee2mqtt", None) == "test"
    assert v.bouton_detecteur("button", "mqtt", "0x00158d0001_silence_zigbee2mqtt", None) == "silence"
    # Ni une autre cle, ni une autre plateforme, ni un autre domaine.
    assert v.bouton_detecteur("button", "shelly", None, "reboot") is None
    assert v.bouton_detecteur("button", "esphome", None, "self_test") is None
    assert v.bouton_detecteur("switch", "shelly", None, "mute_alarm") is None
    assert v.bouton_detecteur("button", "mqtt", "0x00158d0001_restart_zigbee2mqtt", None) is None


def test_l_index_porte_le_role_du_bouton_et_pas_son_identifiant(decouverte):
    hass = poser(
        decouverte,
        entites=[entite("button.fumee_test", platform="mqtt", unique_id="0xabcdef_selftest_zigbee2mqtt"),
                 entite("button.fumee_redemarrer", platform="mqtt", unique_id="0xabcdef_restart_zigbee2mqtt")],
        etats={"button.fumee_test": {}, "button.fumee_redemarrer": {}},
    )
    index = decouverte.async_index(hass)
    roles = {e["id"]: e.get("detecteur") for e in index["entities"]}
    assert roles == {"button.fumee_test": "test", "button.fumee_redemarrer": None}
    assert "selftest_zigbee2mqtt" not in repr(index)
