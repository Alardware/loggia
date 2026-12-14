"""Lot B (ADR 0402), C4 et M2 : une pièce trop chaude, un frigo trop chaud.

Ce qui compte :
  * « trop chaud » se juge après une DURÉE, jamais sur un instant, et ne se tait qu'une fois redescendu ;
  * les pièces et leurs thermomètres se reconnaissent à la CLASSE des entités (jamais à un nom) ;
  * UNE notification ordinaire, avec son étiquette, retirée quand la cause est réglée ;
  * un frigo ne se devine pas : il est DÉSIGNÉ, et rien ne part pour un capteur qui ne l'est pas ;
  * « Critique » est une case à cocher, jamais un défaut.
"""
from __future__ import annotations

import sys
import types

import pytest

from conftest import charger
from test_veilles import FauxEtat, FauxServices, creer as creer_veilles, lancer, module, regles_module  # noqa: F401

CHAUD = 28.0


class Entree(types.SimpleNamespace):
    def __init__(self, entity_id, **champs):
        base = dict(area_id="salon", device_id=None, hidden_by=None, disabled_by=None, entity_category=None)
        base.update(champs)
        super().__init__(entity_id=entity_id, **base)


@pytest.fixture
def creer(creer_veilles):
    """Les veilles, avec un téléphone de l'application : seul lui reçoit une étiquette et un retrait."""
    def fabrique(config=None, etats=None, **plus):
        return creer_veilles(config, etats, notify="mobile_app_pixel", services=FauxServices(("mobile_app_pixel",)), **plus)
    return fabrique


@pytest.fixture
def surv():
    return charger("surveillance")


@pytest.fixture
def horloge(module, monkeypatch):
    """`time.time` sur une heure que le test avance."""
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


def registres(monkeypatch, entrees, zones=None):
    """Les trois registres : les entrées, les appareils (aucun), les zones {id: nom}."""
    zones = zones or {"salon": "Salon", "chambre": "Chambre", "garage": "Garage"}
    reg = types.SimpleNamespace(entities={e.entity_id: e for e in entrees})
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda _h: reg)
    monkeypatch.setattr(sys.modules["homeassistant.helpers.device_registry"], "async_get",
                        lambda _h: types.SimpleNamespace(async_get=lambda d: None))
    monkeypatch.setattr(sys.modules["homeassistant.helpers.area_registry"], "async_get",
                        lambda _h: types.SimpleNamespace(async_get_area=lambda z: types.SimpleNamespace(name=zones.get(z))))


def temp(valeur, unite="°C", **plus):
    return FauxEtat(str(valeur), {"device_class": "temperature", "unit_of_measurement": unite, **plus})


def envoyes(v):
    return [c[2] for c in v.hass.services.appels
            if c[0] == "notify" and c[2].get("message") != "clear_notification"]


def retires(v):
    return [c[2] for c in v.hass.services.appels
            if c[0] == "notify" and c[2].get("message") == "clear_notification"]


def piece_chaude(creer, monkeypatch, valeur=CHAUD, config=None, plus_etats=None, plus_entrees=()):
    entrees = [Entree("sensor.salon_t"), *plus_entrees]
    registres(monkeypatch, entrees)
    etats = {"sensor.salon_t": temp(valeur), **(plus_etats or {})}
    return creer({"chaleur": {"actif": True, **(config or {})}}, etats)


# ── Le pur ──────────────────────────────────────────────────────────────────

def test_mediane_et_plausible(surv):
    assert surv.mediane([3, 1, 2]) == 2 and surv.mediane([1, 2, 3, 4]) == 2.5 and surv.mediane([]) is None
    assert surv.mediane([True, "x", None, 4]) == 4
    assert surv.temperature_de_piece([22, 23, 24]) == 23
    assert surv.temperature_de_piece([22, 70]) == 22, "70 °C : la sonde d'une chaudière, pas l'air d'une pièce"
    assert surv.temperature_de_piece([-40, 90]) is None and surv.temperature_de_piece(None) is None


def test_en_cours_avec_hysterese(surv):
    assert surv.en_cours(27.1, 27, 0.5, False) and not surv.en_cours(27, 27, 0.5, False)
    assert surv.en_cours(26.6, 27, 0.5, True), "dite : elle dure tant qu'elle n'est pas redescendue de l'hystérèse"
    assert not surv.en_cours(26.4, 27, 0.5, True)
    assert not surv.en_cours(None, 27, 0.5, False) and not surv.en_cours(30, "x", 0.5, False)
    assert not surv.en_cours(30, float("nan"), 0.5, False)


def test_tenu_compte_depuis_le_premier_depassement(surv):
    depuis = {}
    assert surv.tenu(depuis, "a", True, 100, 900) is False and depuis == {"a": 100}
    assert surv.tenu(depuis, "a", True, 999, 900) is False
    assert surv.tenu(depuis, "a", True, 1000, 900) is True
    assert surv.tenu(depuis, "a", False, 1001, 900) is False and depuis == {}, "redescendue : le compte repart de zéro"


def test_la_prochaine_echeance_ignore_ce_qui_est_deja_dit(surv):
    assert surv.prochaine_echeance({"a": 100, "b": 50}, 900) == 950
    assert surv.prochaine_echeance({"a": 100, "b": 50}, 900, {"b"}) == 1000
    assert surv.prochaine_echeance({}, 900) is None


# ASSERTION MODIFIÉE (13/12, lot B2, ADR 0403) : le pas de l'escalade passe de deux degrés à UN (la fiche de C4 : « pas
# de nouvel envoi avant +1 °C ») ; les deux reprises au plus et la règle « jamais une cadence » restent.
def test_escalade_par_pas_d_un_degre_deux_fois(surv):
    assert not surv.escalade(28, 28.9) and surv.escalade(28, 29)
    assert surv.escalade(28, 29, 1) and not surv.escalade(28, 29, 2)
    assert not surv.escalade(None, 40) and not surv.escalade(28, None)


def test_les_pieces_se_reconnaissent_a_la_classe_pas_au_nom(surv):
    entrees = [
        Entree("sensor.nom_trompeur", area_id="salon"),                                  # classe temperature
        Entree("sensor.temperature_du_salon", area_id="salon"),                          # un nom qui dit « température »…
        Entree("sensor.cpu", area_id="salon", entity_category="diagnostic"),             # diagnostic : écarté
        Entree("sensor.cachee", area_id="salon", hidden_by="user"),
        Entree("sensor.coupee", area_id="salon", disabled_by="user"),
        Entree("sensor.sans_zone", area_id=None),
        Entree("cover.volet", area_id="salon"),
        Entree("climate.clim", area_id="salon"),
        Entree("cover.porte_garage", area_id="salon"),                                   # `garage` : pas un volet
        Entree("sensor.garage_t", area_id="garage"),
        Entree("light.lampe", area_id="chambre"),                                        # pas de thermomètre : pas de pièce
    ]
    attrs = {"sensor.nom_trompeur": {"device_class": "temperature"},
             "sensor.temperature_du_salon": {"device_class": "humidity"},                # …mais qui mesure autre chose
             "sensor.cpu": {"device_class": "temperature"}, "sensor.cachee": {"device_class": "temperature"},
             "sensor.coupee": {"device_class": "temperature"}, "sensor.sans_zone": {"device_class": "temperature"},
             "cover.volet": {"device_class": "shutter"}, "cover.porte_garage": {"device_class": "garage"},
             "sensor.garage_t": {"device_class": "temperature"}}
    pieces = surv.pieces_de(entrees, lambda d: None, lambda z: {"salon": "Salon", "garage": "Garage"}.get(z),
                            lambda h: attrs.get(h))
    assert sorted(pieces) == ["garage", "salon"]
    # ASSERTION MODIFIÉE (13/12, lot B2, ADR 0403) : une pièce porte aussi ses ventilateurs (`ventilos`), vides ici.
    assert pieces["salon"] == {"nom": "Salon", "capteurs": ["sensor.nom_trompeur"], "volets": ["cover.volet"],
                               "climats": ["climate.clim"], "ventilos": []}


def test_la_zone_d_un_appareil_vaut_celle_de_son_entite(surv):
    e = Entree("sensor.x", area_id=None, device_id="d1")
    pieces = surv.pieces_de([e], lambda d: "chambre" if d == "d1" else None, lambda z: "Chambre",
                            lambda h: {"device_class": "temperature"})
    assert list(pieces) == ["chambre"]


# ── C4 : une pièce trop chaude ──────────────────────────────────────────────

def test_rien_avant_quinze_minutes_puis_une_notification(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    (r,) = rdv.vivants()
    assert r["delai"] == 15 * 60, "le capteur ne bouge plus : le rendez-vous juge à l'heure dite"
    horloge["t"] += 14 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    horloge["t"] += 61
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Salon : 28 °C. Il fait chaud."
    assert n["data"]["tag"] == "loggia-veilles-chaleur-salon"
    assert "channel" not in n["data"] and "push" not in n["data"], "ordinaire : jamais critique"
    assert "chaleur:salon" in v.signales


def test_le_rendez_vous_sonne_et_juge(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    (r,) = rdv.vivants()
    horloge["t"] += 15 * 60
    r["rappel"](None)
    lancer(v.hass.taches.pop())
    assert len(envoyes(v)) == 1


def test_une_seule_notification_par_episode(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    for _ in range(4):
        lancer(v._async_surveiller())
        horloge["t"] += 300
    assert len(envoyes(v)) == 1


def test_redescendue_la_notification_se_retire_et_se_rearme(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    v.hass.states.table["sensor.salon_t"] = temp(26.8)      # dans la bande d'hystérèse : ça dure
    lancer(v._async_surveiller())
    assert retires(v) == [] and "chaleur:salon" in v.signales
    v.hass.states.table["sensor.salon_t"] = temp(26.0)
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-chaleur-salon"]
    assert "chaleur:salon" not in v.signales
    # Un nouvel épisode se redit, après sa propre durée.
    v.hass.states.table["sensor.salon_t"] = temp(29)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 2


def test_un_pic_de_moins_de_quinze_minutes_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 10 * 60
    v.hass.states.table["sensor.salon_t"] = temp(25)         # redescend : le compte repart de zéro
    lancer(v._async_surveiller())
    v.hass.states.table["sensor.salon_t"] = temp(29)
    horloge["t"] += 60
    lancer(v._async_surveiller())
    horloge["t"] += 10 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []


def test_une_piece_que_la_maison_refroidit_deja_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("climate.clim")],
                     plus_etats={"climate.clim": FauxEtat("cool", {"hvac_action": "cooling"})})
    lancer(v._async_surveiller())
    horloge["t"] += 30 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []


def test_les_volets_ne_sont_conseilles_que_s_il_y_en_a_d_ouverts(creer, monkeypatch, horloge, rdv):
    ouvert = FauxEtat("open", {"device_class": "shutter", "current_position": 100})
    ferme = FauxEtat("closed", {"device_class": "shutter", "current_position": 0})
    for etat, attendu in ((ouvert, "Salon : 28 °C. Fermez les volets côté soleil."), (ferme, "Salon : 28 °C. Il fait chaud."),
                          (None, "Salon : 28 °C. Il fait chaud.")):
        plus_e = {"cover.volet": etat} if etat is not None else {}
        plus_n = [Entree("cover.volet")] if etat is not None else []
        v = piece_chaude(creer, monkeypatch, plus_etats=plus_e, plus_entrees=plus_n)
        lancer(v._async_surveiller())
        horloge["t"] += 16 * 60
        lancer(v._async_surveiller())
        assert envoyes(v)[0]["message"] == attendu
        horloge["t"] += 3600


def test_un_chauffage_en_marche_ne_conseille_pas_les_volets(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch,
                     plus_entrees=[Entree("cover.volet"), Entree("climate.poele")],
                     plus_etats={"cover.volet": FauxEtat("open", {"device_class": "shutter"}),
                                 "climate.poele": FauxEtat("heat", {"hvac_action": "heating"})})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert envoyes(v)[0]["message"] == "Salon : 28 °C. Il fait chaud."


def test_une_piece_exclue_ou_un_seuil_propre(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, config={"exclues": ["salon"]})
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []
    v = piece_chaude(creer, monkeypatch, valeur=28, config={"seuils": {"salon": 30}})
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == []


def test_le_seuil_se_regle(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, valeur=24, config={"seuil": 23, "duree_min": 5})
    lancer(v._async_surveiller())
    horloge["t"] += 5 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


# ASSERTION MODIFIÉE (13/12, lot B2, ADR 0403) : un degré de plus (et non deux) redit la pièce, deux fois au plus.
def test_si_ca_monte_encore_d_un_degre_deux_fois_au_plus(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    for valeur in (28.5, 28.9, 29, 29.9, 30, 31, 34, 40):
        v.hass.states.table["sensor.salon_t"] = temp(valeur)
        lancer(v._async_surveiller())
    assert [n["message"] for n in envoyes(v)] == ["Salon : 28 °C. Il fait chaud.", "Salon : 29 °C. Il fait chaud.",
                                                  "Salon : 30 °C. Il fait chaud."]
    assert len({n["data"]["tag"] for n in envoyes(v)}) == 1, "même étiquette : la notification se remplace"


def test_plusieurs_capteurs_la_mediane_et_pas_la_sonde_absurde(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, valeur=22,
                     plus_entrees=[Entree("sensor.autre_t"), Entree("sensor.chaudiere_t")],
                     plus_etats={"sensor.autre_t": temp(23), "sensor.chaudiere_t": temp(80)})
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == []


def test_une_mesure_muette_ne_dit_ni_ne_rearme(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    v.hass.states.table["sensor.salon_t"] = FauxEtat("unavailable", {"device_class": "temperature"})
    lancer(v._async_surveiller())
    assert retires(v) == [] and "chaleur:salon" in v.signales
    # Et un capteur qui revient chaud après un long silence ne profite pas de l'attente d'avant.
    v2 = piece_chaude(creer, monkeypatch)
    lancer(v2._async_surveiller())
    horloge["t"] += 10 * 60
    v2.hass.states.table["sensor.salon_t"] = FauxEtat("unavailable", {"device_class": "temperature"})
    lancer(v2._async_surveiller())
    v2.hass.states.table["sensor.salon_t"] = temp(29)
    horloge["t"] += 10 * 60
    lancer(v2._async_surveiller())
    assert envoyes(v2) == []


def test_un_registre_illisible_ne_juge_rien_et_ne_purge_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert "chaleur:salon" in v.signales

    def casse(_h):
        raise RuntimeError("registre illisible")
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", casse)
    lancer(v._async_surveiller())
    assert "chaleur:salon" in v.signales and len(envoyes(v)) == 1


def test_une_piece_qui_disparait_oublie_son_signalement(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    registres(monkeypatch, [])
    lancer(v._async_surveiller())
    assert "chaleur:salon" not in v.signales


def test_en_fahrenheit_le_message_parle_fahrenheit(creer, monkeypatch, horloge, rdv):
    registres(monkeypatch, [Entree("sensor.salon_t")])
    v = creer({"chaleur": {"actif": True}}, {"sensor.salon_t": temp(82.4, "°F")})
    v.hass.config = types.SimpleNamespace(units=types.SimpleNamespace(temperature_unit="°F"))
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert envoyes(v)[0]["message"] == "Salon : 82 °F. Il fait chaud."


def test_eteinte_la_chaleur_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, config={"actif": False})
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []


def test_en_observation_le_telephone_se_simule(creer, monkeypatch, horloge, rdv):
    registres(monkeypatch, [Entree("sensor.salon_t")])
    v = creer({"chaleur": {"actif": True}, "simulation": {"actif": True}}, {"sensor.salon_t": temp(CHAUD)})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    assert any(j["regle"] == "surchauffe" and j["simule"] for j in lancer(v.regles.journal(module="veilles")))


def test_la_chaleur_est_allumee_d_emblee_sans_rien_regler(module, creer):
    v = creer({}, {})
    assert v.cfg["chaleur"] == {"actif": True, "seuil": 27, "duree_min": 15, "exclues": [], "seuils": {}}
    assert v.cfg["froid"] == {"actif": True, "mesures": {}}


def test_la_configuration_abimee_se_relit_propre(module):
    c = module.chaleur_propre({"actif": "oui", "seuil": 99, "duree_min": -3, "exclues": ["a", "a", 3, "", "b" * 200],
                               "seuils": {"salon": 5, "x": "chaud", "y": True, 3: 30, "z": 31}})
    assert c == {"actif": False, "seuil": 40, "duree_min": 1, "exclues": ["a"], "seuils": {"salon": 20, "z": 31}}
    assert module.chaleur_propre(None)["actif"] is False, "un vrai booléen : « oui » n'allume rien"
    assert module.chaleur_propre({"seuil": float("nan")})["seuil"] == 27


# ── M2 : un frigo, un congélateur ───────────────────────────────────────────

FRIGO = {"sensor.frigo_t": {"genre": "frigo", "seuil": 8, "duree_min": 15, "porte": "", "critique": False}}


def frigo(creer, valeur=12, mesures=None, etats=None, simulation=False):
    cfg = {"froid": {"actif": True, "mesures": mesures if mesures is not None else FRIGO}}
    if simulation:
        cfg["simulation"] = {"actif": True}
    return creer(cfg, {"sensor.frigo_t": temp(valeur, friendly_name="Frigo cuisine"), **(etats or {})})


def test_un_frigo_trop_chaud_depuis_quinze_minutes(creer, horloge, rdv):
    v = frigo(creer)
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    assert rdv.vivants()[0]["delai"] == 15 * 60
    horloge["t"] += 15 * 60
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["message"] == "Frigo cuisine : 12 °C, trop chaud. Vérifiez la porte et l’alimentation."
    assert n["data"]["tag"] == "loggia-veilles-froid-sensor.frigo_t"
    assert "channel" not in n["data"] and "push" not in n["data"], "ordinaire par défaut"


def test_critique_est_une_case_a_cocher(creer, horloge, rdv):
    v = frigo(creer, mesures={"sensor.frigo_t": {**FRIGO["sensor.frigo_t"], "critique": True}})
    lancer(v._async_surveiller())
    horloge["t"] += 15 * 60
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert n["data"].get("push") or n["data"].get("channel"), "cochée : par le canal critique"


def test_la_porte_ouverte_suspend_le_decompte(creer, horloge, rdv):
    mesures = {"sensor.frigo_t": {**FRIGO["sensor.frigo_t"], "porte": "binary_sensor.porte_frigo"}}
    v = frigo(creer, mesures=mesures, etats={"binary_sensor.porte_frigo": FauxEtat("on")})
    lancer(v._async_surveiller())
    horloge["t"] += 60 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == [], "porte ouverte : un frigo qu'on range se réchauffe"
    v.hass.states.table["binary_sensor.porte_frigo"] = FauxEtat("off")
    lancer(v._async_surveiller())
    horloge["t"] += 14 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == [], "le décompte repart à la fermeture"
    horloge["t"] += 61
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_un_degre_d_hysterese_puis_la_notification_se_retire(creer, horloge, rdv):
    v = frigo(creer)
    lancer(v._async_surveiller())
    horloge["t"] += 15 * 60
    lancer(v._async_surveiller())
    v.hass.states.table["sensor.frigo_t"] = temp(7.5)
    lancer(v._async_surveiller())
    assert retires(v) == []
    v.hass.states.table["sensor.frigo_t"] = temp(6.9)
    lancer(v._async_surveiller())
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-froid-sensor.frigo_t"]
    assert "froid:sensor.frigo_t" not in v.signales


def test_un_capteur_non_designe_ne_dit_rien_meme_s_il_s_appelle_frigo(creer, horloge, rdv):
    v = frigo(creer, mesures={})
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []


def test_une_mesure_muette_ne_dit_ni_ne_retire(creer, horloge, rdv):
    v = frigo(creer)
    lancer(v._async_surveiller())
    horloge["t"] += 15 * 60
    lancer(v._async_surveiller())
    v.hass.states.table["sensor.frigo_t"] = FauxEtat("unavailable", {"device_class": "temperature"})
    lancer(v._async_surveiller())
    assert retires(v) == [] and "froid:sensor.frigo_t" in v.signales


def test_en_observation_le_froid_se_simule(creer, horloge, rdv):
    v = frigo(creer, simulation=True)
    lancer(v._async_surveiller())
    horloge["t"] += 15 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    assert any(j["regle"] == "froid" and j["simule"] for j in lancer(v.regles.journal(module="veilles")))


def test_la_configuration_du_froid_se_relit_propre(module):
    f = module.froid_propre({"mesures": {
        "sensor.a": {"genre": "congelo"},                                 # le seuil du genre
        "sensor.b": {"genre": "cave", "seuil": 99, "duree_min": 0, "porte": "light.x", "critique": "oui"},
        "light.c": {"genre": "frigo"}, "sensor.d": "x", 3: {}}})
    assert f["mesures"]["sensor.a"] == {"genre": "congelo", "seuil": -15, "duree_min": 15, "porte": "", "critique": False}
    assert f["mesures"]["sensor.b"] == {"genre": "frigo", "seuil": 30, "duree_min": 1, "porte": "", "critique": False}
    assert sorted(f["mesures"]) == ["sensor.a", "sensor.b"] and f["actif"] is True
    assert module.froid_propre({"mesures": {"sensor.a": {}}, "actif": False})["actif"] is False


def test_une_designation_se_garde_par_l_ecriture(creer, horloge, rdv):
    v = creer({}, {"sensor.frigo_t": temp(5)})
    lancer(v.async_enregistrer({"froid": {"mesures": {"sensor.frigo_t": {"genre": "congelo"}}}}))
    assert v.cfg["froid"]["mesures"]["sensor.frigo_t"]["seuil"] == -15
    assert lancer(v.async_config())["froid"]["mesures"]["sensor.frigo_t"]["genre"] == "congelo"


# ── Lot B2 : C4 aligné sur sa fiche (un appareil qui traite, une pièce du dehors, +1 °C, une alerte = un épisode) ──

def test_climat_traite_par_son_action_puis_par_son_mode(surv):
    assert surv.climat_traite("cool", {"hvac_action": "cooling"}) and surv.climat_traite("fan_only", {"hvac_action": "fan"})
    assert surv.climat_traite("dry", {"hvac_action": "drying"})
    assert not surv.climat_traite("cool", {"hvac_action": "idle"}), "réglé sur froid, mais au repos : il ne traite rien"
    assert not surv.climat_traite("heat", {"hvac_action": "heating"}) and not surv.climat_traite("off", {"hvac_action": "off"})
    # Sans action publiée : le mode qu'on lui a donné.
    assert surv.climat_traite("cool", {}) and surv.climat_traite("fan_only", None) and surv.climat_traite("dry", {})
    assert not surv.climat_traite("heat", {}) and not surv.climat_traite("off", {}) and not surv.climat_traite("auto", {}), \
        "« auto » sans action : on ne sait pas, on ne dit pas qu'il traite"
    assert not surv.climat_traite("unavailable", {})


def test_piece_traitee_par_un_climatiseur_ou_un_ventilateur_allume(surv):
    assert surv.piece_traitee([("cool", {"hvac_action": "cooling"})], [])
    assert surv.piece_traitee([], ["on"]) and surv.piece_traitee([("heat", {"hvac_action": "heating"})], ["off", "on"])
    assert not surv.piece_traitee([], ["off", "unavailable"]) and not surv.piece_traitee([], []) \
        and not surv.piece_traitee(None, None)


def test_un_ventilateur_allume_traite_la_piece(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("fan.salon")], plus_etats={"fan.salon": FauxEtat("on")})
    lancer(v._async_surveiller())
    horloge["t"] += 30 * 60
    lancer(v._async_surveiller())
    assert envoyes(v) == []
    # Il s'arrête : la pièce, toujours chaude, est dite après sa durée.
    v.hass.states.table["fan.salon"] = FauxEtat("off")
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_un_purificateur_n_est_pas_un_ventilateur(creer, monkeypatch, horloge, rdv):
    """Home Assistant range les purificateurs sous `fan` : un `fan` qui partage son appareil avec une mesure de l'air
    nettoie l'air, il ne rafraîchit pas. Reconnu à la classe de ses voisins, jamais à son nom."""
    v = piece_chaude(creer, monkeypatch,
                     plus_entrees=[Entree("fan.salon", device_id="d1"), Entree("sensor.pm", device_id="d1")],
                     plus_etats={"fan.salon": FauxEtat("on"), "sensor.pm": FauxEtat("8", {"device_class": "pm25"})})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_un_ventilateur_d_une_autre_piece_ne_traite_pas_celle_ci(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("fan.chambre", area_id="chambre")],
                     plus_etats={"fan.chambre": FauxEtat("on")})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1, "lu par la zone : le ventilateur de la chambre ne rafraîchit pas le salon"


def test_un_nom_qui_dit_ventilateur_n_y_change_rien(creer, monkeypatch, horloge, rdv):
    """Un `switch` qu'on a nommé « ventilateur » n'est pas un `fan` : ni domaine, ni zone, ni traitement."""
    v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("switch.ventilateur_salon")],
                     plus_etats={"switch.ventilateur_salon": FauxEtat("on")})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_un_climatiseur_sans_action_publiee_se_lit_a_son_mode(creer, monkeypatch, horloge, rdv):
    for mode, attendu in (("cool", 0), ("fan_only", 0), ("heat", 1), ("off", 1)):
        v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("climate.clim")],
                         plus_etats={"climate.clim": FauxEtat(mode, {})})
        lancer(v._async_surveiller())
        horloge["t"] += 16 * 60
        lancer(v._async_surveiller())
        assert len(envoyes(v)) == attendu, mode
        horloge["t"] += 3600


def test_un_climatiseur_au_repos_ne_traite_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, plus_entrees=[Entree("climate.clim")],
                     plus_etats={"climate.clim": FauxEtat("cool", {"hvac_action": "idle"})})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1


def test_une_piece_du_dehors_de_la_configuration_ne_dit_rien(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v.store.async_set_shared("loggia_rooms", [{"room": "Salon", "dehors": True}, {"room": "Chambre"}]))
    lancer(v._async_surveiller())
    horloge["t"] += 3600
    lancer(v._async_surveiller())
    assert envoyes(v) == [] and rdv.vivants() == []
    etat = lancer(v.async_etat())
    assert [(p["id"], p["dehors"]) for p in etat["pieces"]] == [("salon", True)]


def test_une_annexe_ne_se_reconnait_jamais_a_son_nom(creer, monkeypatch, horloge, rdv):
    """« Garage » est juge comme une piece : le reglage « Auto » (la regle des noms de l'ecran), « Non », ou rien du
    tout n'excluent personne. Seul « Oui » — la configuration — le fait."""
    for rooms in ([], [{"room": "Garage"}], [{"room": "Garage", "dehors": False}], [{"room": "Garage", "dehors": "oui"}]):
        entrees = [Entree("sensor.garage_t", area_id="garage")]
        registres(monkeypatch, entrees)
        v = creer({"chaleur": {"actif": True}}, {"sensor.garage_t": temp(CHAUD)})
        lancer(v.store.async_set_shared("loggia_rooms", rooms))
        lancer(v._async_surveiller())
        horloge["t"] += 16 * 60
        lancer(v._async_surveiller())
        assert len(envoyes(v)) == 1, rooms
        horloge["t"] += 3600


def test_la_piece_du_dehors_se_reconnait_a_sa_configuration_pas_a_la_casse(surv):
    pieces = {"salon": {"nom": "Salon"}, "jardin": {"nom": " Jardin "}, "garage": {"nom": "Garage"}}
    rooms = [{"room": "jardin", "dehors": True}, {"room": "GARAGE", "dehors": False}, "x", None, {"dehors": True}]
    assert surv.zones_dehors(pieces, rooms) == {"jardin"}
    assert surv.zones_dehors(pieces, None) == set() and surv.zones_dehors(None, rooms) == set()


def test_une_piece_decochee_apres_coup_retire_ce_qui_avait_ete_dit(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert "chaleur:salon" in v.signales
    v.cfg["chaleur"]["exclues"] = ["salon"]
    lancer(v._async_surveiller())
    assert "chaleur:salon" not in v.signales
    assert [r["data"]["tag"] for r in retires(v)] == ["loggia-veilles-chaleur-salon"]


def test_une_chambre_a_25_et_un_bureau_a_28(creer, monkeypatch, horloge, rdv):
    """Le seuil est celui de la pièce : 26 °C est trop chaud pour une chambre réglée à 25, pas pour un bureau à 28."""
    entrees = [Entree("sensor.chambre_t", area_id="chambre"), Entree("sensor.bureau_t", area_id="bureau")]
    registres(monkeypatch, entrees, {"chambre": "Chambre", "bureau": "Bureau"})
    v = creer({"chaleur": {"actif": True, "seuils": {"chambre": 25, "bureau": 28}}},
              {"sensor.chambre_t": temp(26), "sensor.bureau_t": temp(27.5)})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert [n["message"] for n in envoyes(v)] == ["Chambre : 26 °C. Il fait chaud."]


def test_le_retour_au_calme_se_juge_a_cinq_dixiemes_sous_le_seuil_de_la_piece(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch, valeur=26.2, config={"seuils": {"salon": 25}})
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1
    v.hass.states.table["sensor.salon_t"] = temp(24.6)       # 25 - 0,5 = 24,5 : encore dans la bande
    lancer(v._async_surveiller())
    assert retires(v) == []
    v.hass.states.table["sensor.salon_t"] = temp(24.5)
    lancer(v._async_surveiller())
    assert len(retires(v)) == 1


def test_une_alerte_est_un_episode_jamais_une_cadence(creer, monkeypatch, horloge, rdv):
    """Une pièce qui reste à 28 °C pendant six heures ne dit rien de plus que la première fois."""
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    for _ in range(72):
        horloge["t"] += 300
        lancer(v._async_surveiller())
    assert len(envoyes(v)) == 1 and retires(v) == []


def test_la_chaleur_est_un_avertissement_jamais_critique(creer, monkeypatch, horloge, rdv):
    v = piece_chaude(creer, monkeypatch)
    lancer(v._async_surveiller())
    horloge["t"] += 16 * 60
    lancer(v._async_surveiller())
    (n,) = envoyes(v)
    assert "channel" not in n["data"] and "push" not in n["data"] and "ttl" not in n["data"]
