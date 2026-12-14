"""Lot B « prevenir » (ADR 0402) : le socle — l'etiquette stable, le retrait d'une
notification, la lecture d'un bouton.

Trois regles, une par defaut qu'on veut empecher :
  * une notification dont la cause est reglee (une porte refermee) restait
    affichee : elle porte donc un `tag` STABLE, et `effacer` le retire ;
  * le retrait ne parle qu'aux telephones `mobile_app_*` : un autre service en
    lirait le message « clear_notification » comme un texte ;
  * un bouton n'est lu que s'il a la forme que Loggia a emise, et le compte qui
    a appuye vient du CONTEXTE de l'evenement, jamais de ses donnees.
"""
from __future__ import annotations

import asyncio
from datetime import datetime

import pytest

from conftest import FauxStore, charger


def lancer(coro):
    return asyncio.run(coro)


class FauxServices:
    def __init__(self, notify=("mobile_app_pixel", "mobile_app_iphone", "telegram")):
        self.appels = []
        self.notify = set(notify)

    def has_service(self, domaine, service):
        return domaine == "notify" and service in self.notify

    def async_services(self):
        return {"notify": {s: object() for s in self.notify}}

    async def async_call(self, domaine, service, data, blocking=False, context=None):
        self.appels.append((domaine, service, dict(data)))


class FauxBus:
    def __init__(self):
        self.ecoutes = []

    def async_listen(self, evenement, rappel):
        self.ecoutes.append((evenement, rappel))
        return lambda: self.ecoutes.remove((evenement, rappel))


class FauxHass:
    def __init__(self, notify=("mobile_app_pixel", "mobile_app_iphone", "telegram")):
        self.services = FauxServices(notify)
        self.bus = FauxBus()
        self.taches = []

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro

    def executer(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            lancer(coro)


class FauxMagasin:
    def __init__(self, alertes):
        self.alertes = alertes

    async def async_get_shared(self, cle, defaut=None):
        return self.alertes if cle == "loggia_alertes" else defaut


class Evenement:
    def __init__(self, action, user_id=None, extra=None):
        from homeassistant.core import Context

        self.data = {"action": action, **(extra or {})}
        self.context = Context(user_id=user_id)


@pytest.fixture
def regles_module():
    return charger("regles")


@pytest.fixture
def socle(regles_module):
    def fabrique(repli="mobile_app_pixel", notify=("mobile_app_pixel", "mobile_app_iphone", "telegram")):
        r = regles_module.Regles(FauxHass(notify), FauxMagasin({"service": repli}))
        r._depot = FauxStore(None)
        r._maintenant = lambda: datetime(2026, 12, 13, 14, 0)
        return r

    return fabrique


# ── L'etiquette stable ──────────────────────────────────────────────────────

def test_l_etiquette_est_stable_et_lisible(regles_module):
    e = regles_module.etiquette("ouvertures", "restee", "binary_sensor.Porte_Garage")
    assert e == "loggia-ouvertures-restee-binary_sensor.porte_garage"
    assert e == regles_module.etiquette("ouvertures", "restee", "binary_sensor.Porte_Garage")
    assert regles_module.etiquette("alertes", "fumee") == "loggia-alertes-fumee"
    # Rien d'autre que des minuscules, des chiffres et _ . - : un espace, un accent ou un « ; » n'y entrent pas.
    assert regles_module.etiquette("a b", "é;ç") == "loggia-a-b"


def test_le_tag_stable_part_au_telephone(socle, regles_module):
    r = socle()
    e = regles_module.etiquette("ouvertures", "restee", "binary_sensor.porte")
    assert lancer(r.prevenir("ouvertures", "restee", "La porte est ouverte", etiquette=e)) is True
    (domaine, service, charge) = r.hass.services.appels[0]
    assert (domaine, service) == ("notify", "mobile_app_pixel")
    assert charge["data"]["tag"] == e


def test_sans_etiquette_aucun_tag_ne_part(socle):
    r = socle()
    lancer(r.prevenir("veilles", "co2", "CO2"))
    assert "data" not in r.hass.services.appels[0][2]


def test_le_tag_stable_ne_touche_pas_au_regime_du_son(socle, regles_module):
    """L'etiquette s'ajoute au son critique, elle ne le remplace pas."""
    r = socle()
    lancer(r.prevenir("alertes", "fumee", "Fumee", critique=True, etiquette="loggia-alertes-fumee"))
    data = r.hass.services.appels[0][2]["data"]
    assert data["tag"] == "loggia-alertes-fumee" and data["channel"] == "alarm_stream"


# ── Retirer une notification ────────────────────────────────────────────────

def test_effacer_retire_chez_ceux_qui_l_ont_recue(socle):
    r = socle()
    e = "loggia-ouvertures-restee-porte"
    lancer(r.prevenir("ouvertures", "restee", "La porte est ouverte", etiquette=e))
    r.hass.services.appels.clear()
    assert lancer(r.effacer("ouvertures", "restee", e, motif="refermee")) is True
    assert r.hass.services.appels == [("notify", "mobile_app_pixel", {"message": "clear_notification", "data": {"tag": e}})]
    ligne = lancer(r.journal())[0]
    assert (ligne["module"], ligne["regle"], ligne["quoi"], ligne["n"]) == ("ouvertures", "restee", "retirer", 1)
    assert ligne["detail"] == "notification retirée (cause réglée)" and ligne["simule"] is False


def test_effacer_ne_parle_qu_aux_telephones_de_l_application(socle):
    """Un repli Telegram a recu le texte ; lui envoyer « clear_notification » l'afficherait."""
    r = socle(repli="telegram")
    e = "loggia-ouvertures-restee-porte"
    lancer(r.prevenir("ouvertures", "restee", "La porte est ouverte", etiquette=e))
    r.hass.services.appels.clear()
    assert lancer(r.effacer("ouvertures", "restee", e)) is False
    assert r.hass.services.appels == []


def test_apres_un_redemarrage_effacer_ecrit_aux_telephones_decouverts(socle):
    """La memoire des etiquettes est en RAM : une etiquette inconnue part a tous les `mobile_app_*`, jamais au reste."""
    r = socle()
    e = "loggia-alertes-fumee-binary_sensor.cuisine"
    assert lancer(r.effacer("alertes", "fumee", e)) is True
    services = sorted(s for _, s, _ in r.hass.services.appels)
    assert services == ["mobile_app_iphone", "mobile_app_pixel"]
    assert all(a[2] == {"message": "clear_notification", "data": {"tag": e}} for a in r.hass.services.appels)


def test_effacer_en_mode_a_blanc_n_envoie_rien(socle):
    r = socle()
    e = "loggia-ouvertures-restee-porte"
    lancer(r.prevenir("ouvertures", "restee", "La porte est ouverte", etiquette=e))
    r.hass.services.appels.clear()
    assert lancer(r.effacer("ouvertures", "restee", e, simuler=True)) is True
    assert r.hass.services.appels == []
    assert lancer(r.journal())[0]["simule"] is True


def test_prevenir_en_mode_a_blanc_ne_retient_aucune_etiquette(socle):
    r = socle()
    e = "loggia-ouvertures-restee-porte"
    lancer(r.prevenir("ouvertures", "restee", "x", etiquette=e, simuler=True))
    assert r._etiquettes == {}


def test_effacer_refuse_une_etiquette_qui_n_est_pas_de_loggia(socle):
    r = socle()
    for e in ("", None, "autre-tag", "porte"):
        assert lancer(r.effacer("ouvertures", "restee", e)) is False
    assert r.hass.services.appels == []


def test_les_etiquettes_retenues_sont_bornees(socle, regles_module):
    r = socle()
    for i in range(regles_module.ETIQUETTES_MAX + 25):
        lancer(r.prevenir("v", "r", "x", etiquette="loggia-v-r-%d" % i))
    assert len(r._etiquettes) == regles_module.ETIQUETTES_MAX
    assert "loggia-v-r-0" not in r._etiquettes


# ── Lire un bouton ──────────────────────────────────────────────────────────

def brancher(r, prefixe="LOGGIA_TEST_"):
    recus = []

    async def rappel(reste, user_id):
        recus.append((reste, user_id))

    r.ecouter_boutons(prefixe, rappel)
    (evenement, ecoute), = r.hass.bus.ecoutes
    assert evenement == "mobile_app_notification_action"

    def appuyer(action, user_id=None, extra=None):
        ecoute(Evenement(action, user_id, extra))
        r.hass.executer()

    return recus, appuyer


def test_un_bouton_emis_par_loggia_est_lu_avec_son_compte(socle):
    r = socle()
    recus, appuyer = brancher(r)
    appuyer("LOGGIA_TEST_danger.fumee", user_id="u1")
    assert recus == [("danger.fumee", "u1")]


def test_le_compte_vient_du_contexte_jamais_des_donnees(socle):
    r = socle()
    recus, appuyer = brancher(r)
    appuyer("LOGGIA_TEST_x", user_id=None, extra={"user_id": "admin-de-mentir", "reply_text": "u2"})
    assert recus == [("x", None)]


def test_un_bouton_d_un_autre_module_ou_mal_forme_est_ignore(socle):
    r = socle()
    recus, appuyer = brancher(r)
    for faux in ("LOGGIA_ENFANT_jeton", "LOGGIA_TEST_", "LOGGIA_TEST_a b", "LOGGIA_TEST_a;b", "LOGGIA_TEST_é",
                 "LOGGIA_TEST_" + "a" * 201, "", "loggia_test_x", "autre"):
        appuyer(faux, user_id="u1")
    assert recus == []


def test_l_ecoute_se_retire(socle):
    r = socle()

    async def rappel(reste, user_id):
        pass

    retirer = r.ecouter_boutons("LOGGIA_TEST_", rappel)
    assert len(r.hass.bus.ecoutes) == 1
    retirer()
    assert r.hass.bus.ecoutes == []


def test_un_compte_admin_se_reconnait(socle):
    r = socle()

    class Compte:
        is_admin = True

    class Auth:
        async def async_get_user(self, uid):
            return Compte() if uid == "a" else None

    r.hass.auth = Auth()
    assert lancer(r.est_admin("a")) is True
    assert lancer(r.est_admin("inconnu")) is False
    assert lancer(r.est_admin(None)) is False
