"""Lot K (ADR 0413), K6 et K7 : le confort par épisodes, et UNE notification groupée.

Ce qui compte :
  * une mesure ne devient un épisode qu'après avoir DURÉ ; elle ne se redit JAMAIS parce que le temps passe, seulement
    quand elle s'aggrave d'un pas ; elle ne finit qu'après sa marge ;
  * chaque famille est ÉTEINTE d'office ; une mesure se reconnaît à sa classe, une annexe à la configuration de la
    pièce, jamais à un nom ;
  * UNE notification liste ce qui dure (même étiquette, effacée quand tout va bien), après cinq minutes de regroupement,
    jamais dans les dix premières minutes de Home Assistant, jamais aux heures calmes ni maison vide — sauf le danger,
    seul et tout de suite ;
  * deux boutons, « Reporter 4 h » et « Compris », tenus au serveur, lus d'un compte qui existe ;
  * le module ne commande RIEN.
"""
from __future__ import annotations

import asyncio
import copy
import re
import types

import pytest

from conftest import RACINE, FauxStore, charger
from test_lotb_chaleur import Entree, registres, temp
from test_veilles import FauxEtat, FauxServices, lancer

T0 = 1_800_000_000.0
MIN = 60.0


@pytest.fixture
def ep():
    return charger("confort_episodes")


@pytest.fixture
def module():
    return charger("confort")


# ── Le pur : la configuration ──────────────────────────────────────────────

def test_les_seuils_de_loggia_sont_ceux_de_l_ecran(ep):
    """Les seuils ne sont pas ceux d'une fiche : ce sont les bornes de `PALIERS` (src/confort.js), lues sur le fichier."""
    source = (RACINE / "src" / "confort.js").read_text(encoding="utf-8")

    def bornes(cle: str) -> list[float]:
        ligne = next(l for l in source.splitlines() if re.match(rf"\s+{cle}: \(\) =>", l))
        return [float(b) for b in re.findall(r"\[(\d+(?:\.\d+)?),", ligne)]
    voulu = {"temp": ("temperature", "froid"), "hum": ("humidity", "humidite"), "co2": ("carbon_dioxide", "co2"),
             "bruit": ("sound_pressure", "bruit"), "pm25": ("pm25", "particules"), "pm10": ("pm10", "particules")}
    for palier, (classe, famille) in voulu.items():
        assert ep.FAMILLES[famille]["mesures"][classe]["seuil"] in bornes(palier), (palier, bornes(palier))
    attention = (RACINE / "src" / "attention.js").read_text(encoding="utf-8")
    assert f"SEUIL_CO2 = {int(ep.FAMILLES['co2']['mesures']['carbon_dioxide']['seuil'])};" in attention


def test_seul_un_vrai_booleen_allume_une_famille(ep):
    # Une configuration brute, jamais passee par config_propre : ni l'absence, ni « oui », ni 1 n'allument rien.
    for brut in ({}, {"familles": {}}, {"familles": {"froid": {}}}, {"familles": {"froid": {"actif": "oui"}}},
                 {"familles": {"froid": {"actif": 1}}}, {"familles": {"froid": {"actif": None}}}):
        assert ep.reglage(brut, "froid", "temperature", False) is None, brut
    assert ep.reglage({"familles": {"froid": {"actif": True}}}, "froid", "temperature", False) is not None


def test_tout_est_eteint_par_defaut(ep):
    cfg = ep.config_propre(None)
    assert set(cfg["familles"]) == set(ep.CONFIGURABLES)
    assert all(f["actif"] is False for f in cfg["familles"].values())
    for famille, spec in ep.FAMILLES.items():
        for classe in spec["mesures"]:
            assert ep.reglage(cfg, famille, classe, False) is None, famille


def test_une_famille_ne_s_allume_que_par_un_vrai_booleen(ep):
    for faux in ("oui", 1, "true", [True], None):
        assert ep.config_propre({"familles": {"froid": {"actif": faux}}})["familles"]["froid"]["actif"] is False, faux
    assert ep.config_propre({"familles": {"froid": {"actif": True}}})["familles"]["froid"]["actif"] is True
    assert ep.config_propre("n'importe quoi") == ep.config_propre(None)


def test_seuil_et_delai_restent_dans_leur_plage(ep):
    f = ep.config_propre({"familles": {"froid": {"seuil": 99999, "delai": 0}, "co2": {"seuil": "x", "delai": 99999},
                                       "bruit": {"seuil": 65, "delai": 20.4}}})["familles"]
    assert f["froid"]["seuil"] is None and f["froid"]["delai"] is None, "hors plage : le defaut de Loggia reprend"
    assert f["co2"]["seuil"] is None and f["co2"]["delai"] is None
    assert f["bruit"]["seuil"] == 65.0 and f["bruit"]["delai"] == 20
    assert ep.config_propre({"familles": {"froid": {"seuil": True}}})["familles"]["froid"]["seuil"] is None
    assert ep.config_propre({"familles": {"particules": {"seuil": 40}}})["familles"]["particules"]["seuil"] is None, \
        "deux classes, deux seuils : pas de reglage unique"


def test_la_case_critique_n_existe_que_pour_le_froid(ep):
    f = ep.config_propre({"familles": {"froid": {"critique": True}, "co2": {"critique": True}}})["familles"]
    assert f["froid"]["critique"] is True and "critique" not in f["co2"]
    assert ep.config_propre(None)["familles"]["froid"]["critique"] is False, "jamais un defaut"


def test_le_reglage_d_une_famille_allumee(ep):
    cfg = ep.config_propre({"familles": {"froid": {"actif": True, "delai": 30}, "co2": {"actif": True, "seuil": 1200}}})
    froid = ep.reglage(cfg, "froid", "temperature", False)
    assert (froid["seuil"], froid["delai_s"], froid["sens"], froid["gravite"]) == (16.0, 1800.0, "bas", "avertissement")
    co2 = ep.reglage(cfg, "co2", "carbon_dioxide", False)
    assert (co2["seuil"], co2["delai_s"], co2["gravite"]) == (1200.0, 600.0, "info")
    assert ep.reglage(cfg, "humidite", "humidity", False) is None, "eteinte : rien"
    assert ep.reglage(cfg, "froid", "humidity", False) is None, "une famille ne juge que ses classes"


def test_le_gel_suit_le_froid_et_sa_case(ep):
    sans = ep.config_propre({"familles": {"froid": {"actif": True}}})
    avec = ep.config_propre({"familles": {"froid": {"actif": True, "critique": True}}})
    eteint = ep.config_propre({"familles": {"froid": {"actif": False, "critique": True}}})
    assert ep.reglage(sans, "gel", "temperature", False) is None
    assert ep.reglage(eteint, "gel", "temperature", False) is None, "la case ne vaut que famille allumee"
    gel = ep.reglage(avec, "gel", "temperature", False)
    assert gel["gravite"] == "critique" and gel["seuil"] == 3.0
    # Le seuil choisi pour le froid ne deplace JAMAIS le gel.
    haut = ep.config_propre({"familles": {"froid": {"actif": True, "critique": True, "seuil": 19}}})
    assert ep.reglage(haut, "froid", "temperature", False)["seuil"] == 19.0
    assert ep.reglage(haut, "gel", "temperature", False)["seuil"] == 3.0


def test_une_annexe_a_ses_seuils_et_ne_juge_ni_le_bruit_ni_le_co2(ep):
    cfg = ep.config_propre({"familles": {n: {"actif": True, "critique": True, "seuil": None} for n in ep.CONFIGURABLES}})
    assert ep.reglage(cfg, "froid", "temperature", True)["seuil"] == 5.0
    assert ep.reglage(cfg, "gel", "temperature", True)["seuil"] == 0.0
    assert ep.reglage(cfg, "humidite", "humidity", True)["seuil"] == 80.0
    assert ep.reglage(cfg, "particules", "pm25", True)["seuil"] == 25.0
    assert ep.reglage(cfg, "co2", "carbon_dioxide", True) is None
    assert ep.reglage(cfg, "bruit", "sound_pressure", True) is None
    perso = ep.config_propre({"familles": {"froid": {"actif": True, "seuil": 19}}})
    assert ep.reglage(perso, "froid", "temperature", True)["seuil"] == 5.0, "l'annexe a le sien"


def test_le_seuil_du_froid_suit_une_consigne_basse(ep):
    assert ep.seuil_froid(16.0, []) == 16.0 and ep.seuil_froid(16.0, None) == 16.0
    assert ep.seuil_froid(16.0, [21.0]) == 16.0, "consigne haute : le seuil reste"
    assert ep.seuil_froid(16.0, [12.0]) == 11.0, "consigne d'absence a 12 : 14 degres ne font pas sonner"
    assert ep.seuil_froid(16.0, [21.0, 12.0, "x", True]) == 11.0


# ── Le pur : ce que Home Assistant dit ─────────────────────────────────────

def test_une_mesure_se_lit_par_sa_classe_jamais_par_son_nom(ep):
    attrs = {"sensor.co2_dans_le_nom": {"device_class": "temperature"}, "sensor.qualite": {"device_class": "carbon_dioxide"},
             "sensor.pile": {"device_class": "battery"}, "sensor.cpu": {"device_class": "temperature"},
             "sensor.t_cachee": {"device_class": "temperature"}}
    entrees = [Entree("sensor.co2_dans_le_nom", area_id="salon"), Entree("sensor.qualite", area_id="salon"),
               Entree("sensor.pile", area_id="salon"), Entree("sensor.cpu", area_id="salon", entity_category="diagnostic"),
               Entree("sensor.t_cachee", area_id="salon", hidden_by="user"), Entree("climate.salon", area_id="salon"),
               Entree("sensor.sans_zone", area_id=None)]
    attrs["sensor.sans_zone"] = {"device_class": "humidity"}
    pieces = ep.mesures_par_piece(entrees, lambda d: None, lambda z: "Salon", lambda h: attrs.get(h, {}))
    assert list(pieces) == ["salon"]
    assert pieces["salon"]["capteurs"] == {"carbon_dioxide": ["sensor.qualite"], "temperature": ["sensor.co2_dans_le_nom"]}
    assert pieces["salon"]["climats"] == ["climate.salon"]


def test_une_annexe_se_reconnait_a_la_configuration_jamais_au_nom(ep):
    pieces = {"garage": {"nom": "Garage"}, "cave": {"nom": "Cave"}, "salon": {"nom": "Salon"}, "cour": {"nom": "Cour"}}
    rooms = [{"room": "cave", "annexe": True}, {"room": "Garage"}, {"room": "Cour", "annexe": True, "dehors": True},
             {"room": "Salon", "annexe": "oui"}]
    assert ep.zones_annexes(pieces, rooms) == {"cave"}, "« Garage » sans le reglage n'est pas une annexe ; « oui » n'est pas Oui"
    assert ep.zones_annexes(pieces, None) == set() and ep.zones_annexes(None, rooms) == set()


def test_la_mesure_d_une_piece_est_la_mediane_des_releves_plausibles(ep):
    assert ep.valeur_de_piece("humidity", [40, 50, 60]) == 50
    assert ep.valeur_de_piece("humidity", [40, 150, None, True]) == 40
    assert ep.valeur_de_piece("carbon_dioxide", [3, 5]) is None, "3 ppm : un capteur fou"
    assert ep.valeur_de_piece("battery", [50]) is None and ep.valeur_de_piece("humidity", None) is None


def test_une_unite_inconnue_ne_se_juge_pas(ep):
    assert ep.unite_admise("pm25", "µg/m³") and ep.unite_admise("pm25", None) and ep.unite_admise("temperature", "K")
    assert not ep.unite_admise("pm25", "mg/m³") and not ep.unite_admise("carbon_dioxide", "ppb")


# ── Le pur : la machine d'épisodes ─────────────────────────────────────────

def spec(ep, **plus):
    return {"sens": "haut", "seuil": 1400.0, "pas": 150.0, "marge": 400.0, "delai_s": 600.0, "gravite": "info", **plus}


def suite(ep, valeurs, s=None, debut=0.0, pas=MIN):
    """Rejoue des valeurs, une par minute : [(minute, evenement)]."""
    s, etat, vus = s or spec(ep), None, []
    for i, v in enumerate(valeurs):
        etat, evt = ep.evaluer(etat, v, s, debut + i * pas)
        if evt:
            vus.append((i, evt))
    return vus


def test_un_episode_ne_nait_qu_apres_son_delai(ep):
    assert suite(ep, [1500] * 12) == [(10, "nait")], "10 minutes au-dela, pas une de moins"
    assert suite(ep, [1500] * 10) == [], "9 minutes tenues : rien"
    assert suite(ep, [1500] * 5 + [1300] + [1500] * 9) == [], "un retour sous le seuil remet le compte a zero"


def test_exactement_le_seuil_n_est_pas_au_dela(ep):
    assert suite(ep, [1400] * 30) == []
    assert suite(ep, [16.0] * 30, spec(ep, sens="bas", seuil=16.0, marge=1.0, pas=0.5)) == []


def test_une_valeur_muette_ne_change_rien(ep):
    assert suite(ep, [1500] * 5 + [None] * 3 + [1500] * 4) == [(10, "nait")], "le compte continue, il ne repart pas"
    etat, evt = ep.evaluer({**ep.etat_neuf(), "debut": 0.0, "dit": 1500.0}, None, spec(ep), 99999.0)
    assert evt is None and etat["debut"] == 0.0, "une mesure muette ne termine pas un episode"


def test_le_temps_qui_passe_ne_redit_jamais_rien(ep):
    assert suite(ep, [1500] * 600) == [(10, "nait")], "dix heures a 1500 ppm : UN seul episode, pas de rappel"


def test_il_ne_repart_que_d_un_pas_et_trois_fois_au_plus(ep):
    vus = suite(ep, [1500] * 11 + [1640, 1650, 1790, 1950, 2100, 2300, 2500])
    assert vus == [(10, "nait"), (12, "aggrave"), (14, "aggrave"), (15, "aggrave")]
    assert not any(e == "aggrave" for _, e in suite(ep, [1500] * 11 + [1600, 1610, 1620])), "moins d'un pas : rien"


def test_le_pas_se_compte_depuis_la_derniere_valeur_dite(ep):
    # 1500 dit ; 1640 (+140) ne suffit pas ; 1650 (+150) oui ; puis 1790 (+140 depuis 1650) non.
    assert suite(ep, [1500] * 11 + [1640, 1650, 1790]) == [(10, "nait"), (12, "aggrave")]


def test_un_episode_finit_apres_sa_marge_et_pas_avant(ep):
    assert suite(ep, [1500] * 11 + [1100, 1001, 1100]) == [(10, "nait")], "1001 ppm : pas encore revenu de 400"
    assert suite(ep, [1500] * 11 + [1100, 1000]) == [(10, "nait"), (12, "fini")], "1000 : revenu de la marge"


def test_la_marge_d_un_froid_va_vers_le_haut(ep):
    froid = spec(ep, sens="bas", seuil=16.0, pas=0.5, marge=1.0, delai_s=900.0)
    vus = suite(ep, [14.0] * 16 + [16.5, 16.9, 17.0], froid)
    assert vus == [(15, "nait"), (18, "fini")]
    assert [e for _, e in suite(ep, [14.0] * 16 + [13.4, 13.0, 12.4], froid)] == ["nait", "aggrave", "aggrave"]


def test_un_capteur_qui_oscille_ne_rouvre_pas_l_episode(ep):
    vus = suite(ep, [1500] * 11 + [1350, 1450] * 20)
    assert vus == [(10, "nait")], "entre le seuil et sa marge, l'episode dure, il ne se redit pas"


def test_un_episode_fini_peut_renaitre_apres_son_delai(ep):
    vus = suite(ep, [1500] * 11 + [900] + [1500] * 11)
    assert [e for _, e in vus] == ["nait", "fini", "nait"]


# ── Le pur : la liste groupée ──────────────────────────────────────────────

def test_la_liste_attend_sa_fenetre(ep):
    a, sale = ep.decider_groupe({"a": 1.0}, {}, None, 1000.0, 300.0, False)
    assert (a, sale) == (None, 1000.0)
    assert ep.decider_groupe({"a": 1.0}, {}, 1000.0, 1299.0, 300.0, False) == (None, 1000.0)
    assert ep.decider_groupe({"a": 1.0}, {}, 1000.0, 1300.0, 300.0, False) == ("envoyer", None)


def test_un_probleme_de_plus_dans_la_fenetre_part_avec_les_autres(ep):
    a, sale = ep.decider_groupe({"a": 1.0}, {}, None, 1000.0, 300.0, False)
    a, sale = ep.decider_groupe({"a": 1.0, "b": 2.0}, {}, sale, 1200.0, 300.0, False)
    assert (a, sale) == (None, 1000.0), "la fenetre court depuis le PREMIER, pas depuis le dernier"
    assert ep.decider_groupe({"a": 1.0, "b": 2.0}, {}, sale, 1300.0, 300.0, False)[0] == "envoyer"


def test_se_taire_retient_la_liste_sans_la_perdre(ep):
    a, sale = ep.decider_groupe({"a": 1.0}, {}, 0.0, 5000.0, 300.0, True)
    assert (a, sale) == (None, 0.0)
    assert ep.decider_groupe({"a": 1.0}, {}, sale, 5001.0, 300.0, False)[0] == "envoyer", "des que cela se leve : tout de suite"


def test_une_aggravation_se_redit_un_retrait_se_corrige_sans_bruit(ep):
    assert ep.decider_groupe({"a": 2.0}, {"a": 1.0}, None, 0.0, 300.0, False) == (None, 0.0)
    assert ep.decider_groupe({"a": 1.0}, {"a": 1.0, "b": 2.0}, None, 0.0, 300.0, False) == ("mettre_a_jour", None)
    assert ep.decider_groupe({"a": 1.0}, {"a": 1.0}, None, 0.0, 300.0, False) == (None, None), "rien de neuf : rien"


def test_plus_rien_a_montrer_efface_ce_qui_est_affiche(ep):
    assert ep.decider_groupe({}, {"a": 1.0}, 5.0, 0.0, 300.0, True) == ("effacer", None), "meme en se taisant"
    assert ep.decider_groupe({}, {}, None, 0.0, 300.0, False) == (None, None)


# ── Le module : une maison ─────────────────────────────────────────────────

class Compte:
    def __init__(self, actif=True):
        self.is_active = actif


class FauxAuth:
    comptes = {"u1": Compte(), "u2": Compte(False)}

    async def async_get_user(self, uid):
        return self.comptes.get(uid)


class FauxConfig:
    language = "fr"


class Maison:
    """Un Home Assistant minimal : un telephone de l'application, un compte actif, un inactif."""

    def __init__(self, etats, services):
        from test_veilles import FauxHass
        self.base = FauxHass(etats, services)
        self.states, self.services, self.auth = self.base.states, self.base.services, FauxAuth()
        self.config = FauxConfig()

    def async_create_task(self, coro):
        return self.base.async_create_task(coro)


@pytest.fixture
def creer(module, store_module, regles_module_c, monkeypatch):
    monkeypatch.setattr(module, "demarrer", lambda hass, mod, coro, nom: coro.close())
    faits = []

    def fabrique(familles=None, etats=None, entrees=None, rooms=None, plus=None, services=("mobile_app_pixel",), depuis=7200.0):
        entrees = entrees if entrees is not None else [Entree("sensor.salon_t", area_id="salon"),
                                                       Entree("sensor.salon_h", area_id="salon"),
                                                       Entree("sensor.salon_c", area_id="salon")]
        registres(monkeypatch, entrees, {"salon": "Salon", "chambre": "Chambre", "garage": "Garage", "cave": "Cave", "jardin": "Jardin"})
        partage = {"loggia_confort": {"familles": familles or {}}, "loggia_alertes": {"service": "mobile_app_pixel"},
                   "loggia_rooms": rooms or [], **(plus or {})}
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": partage, "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        hass = Maison(etats or {}, FauxServices(services))
        regles = regles_module_c.Regles(hass, magasin)
        regles._depot = FauxStore(None)
        c = module.LoggiaConfort(hass, magasin, regles)
        c.cfg = lancer(c.async_config())
        c._depot = FauxStore(None)
        c._ne = T0 - depuis
        faits.append(hass.base)
        return c

    yield fabrique
    for h in faits:
        h.abandonner()


@pytest.fixture
def regles_module_c():
    return charger("regles")


def tour(c, minutes, valeurs=None, depuis=0.0):
    """Joue `minutes` minutes, un tour par minute ; `valeurs` : {entity_id: etat} pose avant le premier tour."""
    for haid, st in (valeurs or {}).items():
        c.hass.states.table[haid] = st
    for i in range(minutes):
        lancer(c._async_evaluer(T0 + depuis + i * MIN))
    c._t = T0 + depuis + minutes * MIN
    c._horloge = lambda: c._t
    return c._t


def humain(c):
    return [x[2] for x in c.hass.services.appels if x[0] == "notify" and x[2].get("message") != "clear_notification"]


def retires(c):
    return [x[2] for x in c.hass.services.appels if x[0] == "notify" and x[2].get("message") == "clear_notification"]


def humide(valeur):
    return FauxEtat(str(valeur), {"device_class": "humidity", "unit_of_measurement": "%"})


def co2(valeur):
    return FauxEtat(str(valeur), {"device_class": "carbon_dioxide", "unit_of_measurement": "ppm"})


FROID = {"froid": {"actif": True}}


def test_rien_ne_part_tant_qu_aucune_famille_n_est_allumee(creer):
    c = creer({}, {"sensor.salon_t": temp(5), "sensor.salon_h": humide(95), "sensor.salon_c": co2(3000)})
    tour(c, 90)
    assert humain(c) == [] and c._eps == {} and c.hass.services.appels == []


def test_un_froid_qui_dure_part_une_fois_apres_la_fenetre(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 15)
    assert humain(c) == [] and list(c._eps) == []
    tour(c, 10, depuis=15 * MIN)  # l'episode naît a la 15e minute ; la fenetre de 5 minutes court depuis
    (m,) = humain(c)
    assert m["message"] == "À surveiller : Salon : froid, 14 °C"
    assert m["title"] == "Loggia — confort"
    assert m["data"]["tag"] == "loggia-confort-groupe"
    assert [b["title"] for b in m["data"]["actions"]] == ["Reporter 4 h", "Compris"]
    assert all(b["action"].startswith("LOGGIA_CONFORT_") for b in m["data"]["actions"])
    assert "channel" not in m["data"], "un avertissement n'est pas critique"


def test_le_temps_qui_passe_ne_redit_rien(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 200)
    assert len(humain(c)) == 1, "trois heures de froid : UNE notification"


def test_une_famille_info_arrive_sans_sonner(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85)})
    tour(c, 30)
    (m,) = humain(c)
    assert m["message"] == "À surveiller : Salon : air humide, 85 %"
    assert m["data"]["importance"] == "low" and m["data"]["push"]["sound"] == "none"
    assert "channel" not in m["data"]


def test_plusieurs_problemes_partent_dans_une_seule_notification(creer):
    c = creer({"froid": {"actif": True}, "humidite": {"actif": True}}, {"sensor.salon_t": temp(14), "sensor.salon_h": humide(85)})
    tour(c, 30)
    (m,) = humain(c)
    assert m["message"].splitlines() == ["À surveiller : Salon : froid, 14 °C", "Salon : air humide, 85 %"]
    assert "importance" not in m["data"], "un avertissement parmi eux : elle sonne"


def test_une_aggravation_remplace_la_liste_une_seule_fois(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    tour(c, 30, {"sensor.salon_t": temp(13)}, depuis=25 * MIN)
    envois = humain(c)
    assert [m["message"] for m in envois] == ["À surveiller : Salon : froid, 14 °C", "À surveiller : Salon : froid, 13 °C"]
    assert {m["data"]["tag"] for m in envois} == {"loggia-confort-groupe"}, "meme etiquette : l'une remplace l'autre"


def test_la_liste_s_efface_quand_tout_va_bien(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    tour(c, 5, {"sensor.salon_t": temp(16.5)}, depuis=25 * MIN)
    assert retires(c) == [], "16,5 : pas encore revenu de la marge"
    tour(c, 5, {"sensor.salon_t": temp(17.2)}, depuis=30 * MIN)
    assert len(retires(c)) == 1 and retires(c)[0]["data"] == {"tag": "loggia-confort-groupe"}
    assert c._envoye == {} and c._eps == {}
    tour(c, 60, depuis=35 * MIN)
    assert len(humain(c)) == 1 and len(retires(c)) == 1, "puis le silence : jamais de « tout va bien »"


def test_un_probleme_qui_part_corrige_la_liste_sans_bruit(creer):
    c = creer({"froid": {"actif": True}, "humidite": {"actif": True}}, {"sensor.salon_t": temp(14), "sensor.salon_h": humide(85)})
    tour(c, 30)
    tour(c, 5, {"sensor.salon_h": humide(55)}, depuis=30 * MIN)
    envois = humain(c)
    assert len(envois) == 2 and envois[1]["message"] == "À surveiller : Salon : froid, 14 °C"
    assert envois[1]["data"]["importance"] == "low", "une correction ne sonne pas"


def episode_deja_la(c, debut=T0 - 3600):
    """Un episode d'humidite qui dure deja — comme apres un redemarrage de Home Assistant."""
    c._eps["salon.humidite.humidity"] = {"famille": "humidite", "classe": "humidity", "zone": "salon", "piece": "Salon",
                                         "valeur": 85.0, "debut": debut, "compris": False, "reporte": 0.0, "envoye": False}
    c._etats["salon.humidite.humidity"] = {"depuis": None, "debut": debut, "dit": 85.0, "n": 0}


def test_rien_dans_les_dix_minutes_apres_le_demarrage(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85)}, depuis=2 * MIN)
    episode_deja_la(c)
    tour(c, 7)
    assert humain(c) == [], "huit minutes avant la fin des dix premieres : la liste attend"
    tour(c, 3, depuis=7 * MIN)
    assert len(humain(c)) == 1, "puis elle part : la fenetre de regroupement etait deja ecoulee"


def test_le_demarrage_n_arrete_pas_le_danger(creer):
    c = creer({"froid": {"actif": True, "critique": True}}, {"sensor.salon_t": temp(1)}, depuis=1 * MIN)
    tour(c, 11)
    assert [m["message"] for m in humain(c)] == ["Salon : risque de gel, 1 °C"]


def test_la_liste_attend_sa_fenetre_apres_la_naissance_de_l_episode(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85)})
    tour(c, 15)
    assert humain(c) == [] and len(c._eps) == 0, "quinze minutes : le delai n'est pas encore ecoule"
    tour(c, 5, depuis=15 * MIN)
    assert len(c._eps) == 1 and humain(c) == [], "l'episode est ne ; la fenetre de cinq minutes court"
    tour(c, 2, depuis=20 * MIN)
    assert len(humain(c)) == 1


def test_aux_heures_calmes_la_liste_attend(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85)})

    async def calme():
        return True
    c.regles.calme = calme
    tour(c, 60)
    assert humain(c) == [] and len(c._eps) == 1, "l'episode est la ; il n'est pas dit"
    del c.regles.calme
    tour(c, 2, depuis=60 * MIN)
    assert len(humain(c)) == 1, "des que le calme finit"


def test_maison_vide_la_liste_attend(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85), "person.a": FauxEtat("not_home")})
    tour(c, 60)
    assert humain(c) == []
    tour(c, 2, {"person.a": FauxEtat("home")}, depuis=60 * MIN)
    assert len(humain(c)) == 1


def test_le_gel_part_seul_et_tout_de_suite_et_critique(creer):
    c = creer({"froid": {"actif": True, "critique": True}}, {"sensor.salon_t": temp(1)})

    async def calme():
        return True
    c.regles.calme = calme
    c.hass.states.table["person.a"] = FauxEtat("not_home")
    tour(c, 12)
    gel = [m for m in humain(c) if "gel" in m["message"]]
    assert len(gel) == 1, "le calme et la maison vide ne l'arretent pas"
    assert gel[0]["message"] == "Salon : risque de gel, 1 °C"
    assert gel[0]["data"]["channel"] == "alarm_stream", "le canal critique de Loggia"
    assert gel[0]["data"]["tag"] == "loggia-confort-gel-salon.gel.temperature"
    assert gel[0]["title"] == "Loggia — confort"
    assert [b["title"] for b in gel[0]["data"]["actions"]] == ["Reporter 4 h", "Compris"]
    assert not any("À surveiller" in m["message"] for m in humain(c)), "il n'est pas dans la liste du calme"


def test_le_gel_n_est_pas_redit_dans_la_liste_du_froid(creer):
    c = creer({"froid": {"actif": True, "critique": True}}, {"sensor.salon_t": temp(1)})
    tour(c, 40)
    messages = [m["message"] for m in humain(c)]
    assert messages == ["Salon : risque de gel, 1 °C"], messages


def test_le_gel_finit_et_s_efface(creer):
    c = creer({"froid": {"actif": True, "critique": True}}, {"sensor.salon_t": temp(1)})
    tour(c, 12)
    tour(c, 3, {"sensor.salon_t": temp(8)}, depuis=12 * MIN)
    assert [r["data"]["tag"] for r in retires(c)][0] == "loggia-confort-gel-salon.gel.temperature"


def test_sans_la_case_critique_rien_n_est_critique(creer):
    c = creer({"froid": {"actif": True}}, {"sensor.salon_t": temp(1)})
    tour(c, 60)
    assert all("channel" not in m.get("data", {}) for m in humain(c))
    assert all("gel" not in m["message"] for m in humain(c))


# ── L'annexe, le dehors, la consigne ──────────────────────────────────────

def test_une_annexe_se_juge_a_ses_seuils(creer):
    entrees = [Entree("sensor.g_t", area_id="garage"), Entree("sensor.s_t", area_id="salon")]
    etats = {"sensor.g_t": temp(8), "sensor.s_t": temp(8)}
    c = creer(FROID, etats, entrees, rooms=[{"room": "Garage", "annexe": True}])
    tour(c, 30)
    (m,) = humain(c)
    assert m["message"] == "À surveiller : Salon : froid, 8 °C", "le garage a 8 degres est dans son seuil ; le salon non"
    tour(c, 40, {"sensor.g_t": temp(4)}, depuis=30 * MIN)
    assert "Garage : froid, 4 °C" in humain(c)[-1]["message"]


def test_un_garage_sans_le_reglage_est_une_piece_comme_les_autres(creer):
    c = creer(FROID, {"sensor.g_t": temp(8)}, [Entree("sensor.g_t", area_id="garage")], rooms=[{"room": "Garage"}])
    tour(c, 30)
    assert humain(c) and "Garage : froid" in humain(c)[0]["message"], "jamais reconnu a son nom"


def test_une_annexe_ne_juge_ni_le_co2_ni_le_bruit(creer):
    c = creer({"co2": {"actif": True}, "bruit": {"actif": True}},
              {"sensor.c": co2(3000), "sensor.b": FauxEtat("95", {"device_class": "sound_pressure", "unit_of_measurement": "dB"})},
              [Entree("sensor.c", area_id="cave"), Entree("sensor.b", area_id="cave")], rooms=[{"room": "Cave", "annexe": True}])
    tour(c, 60)
    assert humain(c) == [] and c._eps == {}


def test_une_piece_du_dehors_ne_juge_rien(creer):
    c = creer(FROID, {"sensor.j_t": temp(-5)}, [Entree("sensor.j_t", area_id="jardin")], rooms=[{"room": "Jardin", "dehors": True}])
    tour(c, 90)
    assert humain(c) == [] and c._eps == {}


def test_une_consigne_basse_empeche_une_fausse_alerte(creer):
    entrees = [Entree("sensor.salon_t", area_id="salon"), Entree("climate.salon", area_id="salon")]
    etats = {"sensor.salon_t": temp(14), "climate.salon": FauxEtat("heat", {"temperature": 12})}
    c = creer(FROID, etats, entrees)
    tour(c, 40)
    assert humain(c) == [], "consigne d'absence a 12 : 14 degres, c'est ce qu'on veut"
    tour(c, 40, {"climate.salon": FauxEtat("off", {"temperature": 12})}, depuis=40 * MIN)
    assert len(humain(c)) == 1, "le chauffage eteint : la consigne ne dit plus rien"


def test_une_famille_eteinte_termine_ses_episodes_sans_bruit(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 30)
    assert len(c._eps) == 1
    c.cfg = copy.deepcopy(c.cfg)
    c.cfg["familles"]["froid"]["actif"] = False
    tour(c, 2, depuis=30 * MIN)
    assert c._eps == {} and len(retires(c)) == 1, "la liste s'efface"


# ── Les boutons ────────────────────────────────────────────────────────────

def bouton(c, geste, cible="groupe", compte="u1"):
    lancer(c._sur_bouton(f"{geste}_{cible}", compte))


def test_compris_n_en_parle_plus_tant_que_ca_dure(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    bouton(c, "COMPRIS")
    assert len(retires(c)) == 1 and c._envoye == {}
    tour(c, 30, {"sensor.salon_t": temp(12)}, depuis=25 * MIN)
    assert len(humain(c)) == 1, "ni rappel ni escalade"
    tour(c, 5, {"sensor.salon_t": temp(18)}, depuis=55 * MIN)
    tour(c, 40, {"sensor.salon_t": temp(14)}, depuis=60 * MIN)
    assert len(humain(c)) == 2, "un nouvel episode, c'est un nouveau probleme"


def test_reporter_cache_quatre_heures_puis_revient_s_il_dure(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    fin = tour(c, 25)
    bouton(c, "REPORTER")
    assert len(retires(c)) == 1
    tour(c, 230, depuis=25 * MIN)
    assert len(humain(c)) == 1, "quatre heures de silence"
    tour(c, 40, depuis=255 * MIN)
    assert len(humain(c)) == 2, "toujours la : elle revient, tout de suite"
    assert fin > T0


def test_reporter_ne_revient_pas_si_le_probleme_est_regle(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    bouton(c, "REPORTER")
    tour(c, 10, {"sensor.salon_t": temp(19)}, depuis=25 * MIN)
    tour(c, 250, depuis=35 * MIN)
    assert len(humain(c)) == 1


def test_un_bouton_d_un_compte_inconnu_ou_inactif_ne_fait_rien(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    for compte in (None, "inconnu", "u2"):
        bouton(c, "COMPRIS", compte=compte)
    assert not any(e["compris"] for e in c._eps.values()) and retires(c) == []


def test_un_bouton_fabrique_ne_lit_que_ce_que_loggia_suit(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 25)
    for reste in ("COMPRIS_salon.humidite.humidity", "AUTRE_groupe", "COMPRIS_", "REPORTER_../x", "x"):
        lancer(c._sur_bouton(reste, "u1"))
    assert not any(e["compris"] or e["reporte"] for e in c._eps.values())


def test_un_bouton_de_gel_ne_touche_que_son_episode(creer):
    c = creer({"froid": {"actif": True, "critique": True}, "humidite": {"actif": True}},
              {"sensor.salon_t": temp(1), "sensor.salon_h": humide(85)})
    tour(c, 30)
    bouton(c, "COMPRIS", "salon.gel.temperature")
    assert c._eps["salon.gel.temperature"]["compris"] is True
    assert c._eps["salon.humidite.humidity"]["compris"] is False
    assert any("gel" in r["data"]["tag"] for r in retires(c))


def test_sans_telephone_rien_ne_part_et_rien_ne_se_repete(creer):
    c = creer(FROID, {"sensor.salon_t": temp(14)}, services=(), plus={"loggia_alertes": {"service": ""}})
    tour(c, 120)
    assert humain(c) == [] and c.hass.services.appels == []
    journal = [l for l in lancer(c.regles.journal(limite=50, module="confort"))]
    assert len(journal) == 1, "une ligne au journal, pas une par minute"


# ── La langue, la persistance, l'etat ──────────────────────────────────────

def test_la_liste_parle_la_langue_du_serveur(creer):
    c = creer({"humidite": {"actif": True}}, {"sensor.salon_h": humide(85)})
    c.hass.config.language = "de"
    tour(c, 30)
    (m,) = humain(c)
    textes = charger("textes").TEXTES["de"]
    assert m["title"] == textes["Loggia — confort"]
    assert m["message"] == textes["À surveiller : {liste}"].replace("{liste}", textes["{piece} : air humide, {v}"].replace("{piece}", "Salon").replace("{v}", "85 %"))
    assert [b["title"] for b in m["data"]["actions"]] == [textes["Reporter 4 h"], textes["Compris"]]


def test_la_virgule_et_le_point_suivent_la_langue(module):
    assert module.nombre_texte(14.5, 1, "fr") == "14,5" and module.nombre_texte(14.5, 1, "en") == "14.5"
    assert module.nombre_texte(14.0, 1, "fr") == "14" and module.nombre_texte(1400.0, 0, "fr") == "1400"


def test_les_episodes_survivent_a_un_redemarrage(creer, module):
    c = creer(FROID, {"sensor.salon_t": temp(14)})
    tour(c, 30)
    bouton(c, "REPORTER")
    assert c._depot.contenu["episodes"] and c._depot.contenu["envoye"] == {} or c._depot.contenu["envoye"] is not None
    d = creer(FROID, {"sensor.salon_t": temp(14)})
    d._depot = c._depot
    lancer(d._async_lire_etat())
    assert d._eps == c._eps and d._envoye == c._envoye
    tour(d, 60, depuis=40 * MIN)
    assert humain(d) == [], "le report tient encore : rien n'est redit parce que Home Assistant a redemarre"


def test_un_etat_abime_repart_a_vide(creer):
    c = creer(FROID, {})
    c._depot = FauxStore({"episodes": {"x": 3, "salon.froid.temperature": {"famille": "froid", "classe": "humidity", "debut": 1, "valeur": 1},
                                       "b.froid.temperature": {"famille": "froid", "classe": "temperature", "debut": "x", "valeur": 1}},
                          "envoye": {"a": "x", "b": 3}})
    lancer(c._async_lire_etat())
    assert c._eps == {} and c._envoye == {"b": 3.0}


def test_l_etat_dit_ce_qui_dure_et_ce_qui_se_mesure(creer):
    c = creer({"froid": {"actif": True}, "humidite": {"actif": True}}, {"sensor.salon_t": temp(14), "sensor.salon_h": humide(85)})
    tour(c, 30)
    etat = lancer(c.async_etat())
    assert etat["capteurs"]["froid"] == ["Salon"] and etat["capteurs"]["co2"] == [] and etat["capteurs"]["bruit"] == []
    assert [(e["famille"], e["piece"], e["texte"], e["gravite"]) for e in etat["episodes"]] == [
        ("froid", "Salon", "14 °C", "avertissement"), ("humidite", "Salon", "85 %", "info")]
    assert etat["affiche"] == 2 and etat["annexes"] == []


def test_enregistrer_pose_une_famille_et_la_nettoie(creer):
    c = creer({}, {})
    cfg = lancer(c.async_enregistrer({"familles": {"froid": {"actif": True, "seuil": 18, "delai": 99999}, "inconnue": {"actif": True}}}))
    assert cfg["familles"]["froid"]["actif"] is True and cfg["familles"]["froid"]["seuil"] == 18.0
    assert cfg["familles"]["froid"]["delai"] is None and "inconnue" not in cfg["familles"]
    assert lancer(c.async_config())["familles"]["froid"]["seuil"] == 18.0
    cfg = lancer(c.async_enregistrer({"familles": {"froid": {"actif": False}}}))
    assert cfg["familles"]["froid"]["actif"] is False and cfg["familles"]["froid"]["seuil"] == 18.0


def test_le_module_ne_commande_rien(creer):
    c = creer({n: {"actif": True, "critique": True} for n in ("froid", "humidite", "co2", "particules", "bruit")},
              {"sensor.salon_t": temp(1), "sensor.salon_h": humide(95), "sensor.salon_c": co2(3000)})
    tour(c, 90)
    domaines = {x[0] for x in c.hass.services.appels}
    assert domaines == {"notify"}, domaines


def test_le_code_n_appelle_aucun_service_de_commande():
    for nom in ("confort", "confort_episodes"):
        source = (RACINE / "custom_components" / "loggia" / f"{nom}.py").read_text(encoding="utf-8")
        assert "async_call(" not in source and ".agir(" not in source and "turn_on" not in source, nom


def test_la_liste_blanche_des_modules_du_telephone_connait_le_confort():
    """La garde de tests/python/test_lot16_alertes_traduites.py lit les envois de ce module : il y est."""
    source = (RACINE / "tests" / "python" / "test_lot16_alertes_traduites.py").read_text(encoding="utf-8")
    assert '"confort"' in source.split("MODULES = (", 1)[1].split(")", 1)[0]
