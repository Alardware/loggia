"""Lot F (ADR 0408) : ce que les scenarios disent de ce qui tourne (C29) et de ce qui est toujours en place (C30).

C29 : un scenario lie a un script sait si ce script tourne, combien de fois, quand il a ete lance pour la derniere
fois (`last_triggered`, que Home Assistant garde au redemarrage), et sait l'arreter - avec la main et les droits
de celui qui appuie, et seulement s'il tourne.

C30 : un scenario compose retient, a chaque lancement, ce qu'il a laisse derriere lui (marche, niveau, position,
etat) ; « toujours en place » vaut tant que ces appareils sont comme il les a laisses, au dernier lancement, et qu'aucun
autre scenario n'a repris la main depuis. La marge de dix secondes laisse la maison se poser. Une scene Home Assistant
liee suit la regle de la scene : elle l'annonce, ou trois conditions sont vraies.
"""
from __future__ import annotations

import asyncio
import datetime as dt
import time

import pytest

from conftest import FauxStore, charger
from test_scenarios import FauxEtat, creer, etats_de_base, lancer, module, regles_module  # noqa: F401


class EtatDate(FauxEtat):
    """Un etat qui porte sa date de derniere mise a jour, comme celui de Home Assistant."""

    def __init__(self, state, attributes=None, maj=None):
        super().__init__(state, attributes)
        self.last_updated = maj


def horloge(monkeypatch, valeur):
    """Une horloge qu'on avance : `time.time()` rend `valeur[0]`."""
    monkeypatch.setattr(time, "time", lambda: valeur[0])


def etats_du_depart(**changes):
    """La maison APRES « Je pars » : ce que le scenario vise, appareil par appareil."""
    etats = etats_de_base()
    for haid in ("light.salon", "light.chambre", "light.veilleuse", "light.jardin"):
        etats[haid] = FauxEtat("off")
    etats["media_player.enceinte"] = FauxEtat("off")
    etats["climate.salon"] = FauxEtat("heat", {"preset_modes": ["eco", "comfort"], "temperature": 21, "preset_mode": "eco"})
    etats["climate.chambre"] = FauxEtat("heat", {"temperature": 17.0})
    etats["alarm_control_panel.maison"] = FauxEtat("armed_away")
    etats["lock.entree"] = FauxEtat("locked")
    etats.update({k: v for k, v in changes.items()})
    return etats


def en_place(s, ident="depart"):
    return {x["id"]: x for x in lancer(s.async_etat())["scenarios"]}[ident]["en_place"]


# ── C30 : ce qu'un ordre vise ───────────────────────────────────────────────

def test_C30_ce_que_chaque_ordre_vise(module):
    v = module.vise_de
    assert v("light", "turn_off", {}) == {"on": False}
    assert v("light", "turn_on", {"brightness_pct": 30, "color_temp_kelvin": 2700}) == {"on": True, "niveau": 30, "blanc": 2700}
    assert v("light", "turn_on", {"brightness_pct": 100, "hs_color": [30.04, 80]}) == {"on": True, "niveau": 100, "couleur": [30.0, 80.0]}
    assert v("homeassistant", "turn_on", {}) == {"on": True}, "un interrupteur declare lumiere n'a ni niveau ni blanc"
    assert v("cover", "open_cover", {}) == {"ouvert": True} and v("cover", "close_cover", {}) == {"ouvert": False}
    assert v("cover", "set_cover_position", {"position": 40}) == {"position": 40}
    assert v("media_player", "turn_off", {}) == {"etat": "off"}
    assert v("media_player", "media_pause", {}) == {"etat": "paused"}
    assert v("media_player", "media_play", {}) == {"etat": "playing"}
    assert v("media_player", "turn_on", {}) == {"hors": "off"}
    assert v("climate", "set_preset_mode", {"preset_mode": "eco"}) == {"preset": "eco"}
    assert v("climate", "set_temperature", {"temperature": 17.0}) == {"consigne": 17.0}
    assert v("alarm_control_panel", "alarm_arm_away", {}) == {"etat": "armed_away"}
    assert v("alarm_control_panel", "alarm_arm_night", {}) == {"etat": "armed_night"}
    assert v("lock", "lock", {}) == {"etat": "locked"}
    # Ce que le module ne sait pas relire n'entre pas dans ce qui doit rester en place.
    assert v("light", "toggle", {}) is None and v("scene", "turn_on", {}) is None and v("cover", "stop_cover", {}) is None


def test_C30_chaque_appareil_se_compare_a_ce_qu_on_lui_a_dit(module):
    r = module.vise_respecte
    lampe = {"brightness": 128, "color_mode": "color_temp", "color_temp_kelvin": 2700, "supported_color_modes": ["color_temp"]}
    assert r({"on": False}, "off", {}) is True and r({"on": False}, "on", {}) is False
    assert r({"on": True, "niveau": 50}, "on", lampe) is True, "128/255 = 50 %"
    assert r({"on": True, "niveau": 80}, "on", lampe) is False, "le niveau a bouge"
    assert r({"on": True, "blanc": 2700}, "on", lampe) is True
    assert r({"on": True, "blanc": 4000}, "on", lampe) is False, "le blanc a bouge"
    assert r({"on": True}, "off", lampe) is False
    for incomparable in ("unavailable", "unknown", ""):
        assert r({"on": False}, incomparable, {}) is None, incomparable
    assert r({"ouvert": False}, "closed", {}) is True and r({"ouvert": False}, "open", {"current_position": 60}) is False
    assert r({"ouvert": False}, "closing", {"current_position": 60}) is True, "il roule dans le bon sens"
    assert r({"ouvert": True}, "closing", {"current_position": 60}) is False
    assert r({"position": 40}, "open", {"current_position": 41}) is True, "a un point pres"
    assert r({"position": 40}, "open", {"current_position": 70}) is False
    assert r({"position": 40}, "closing", {"current_position": 70}) is True and r({"position": 40}, "opening", {"current_position": 70}) is False
    assert r({"etat": "locked"}, "locking", {}) is True and r({"etat": "locked"}, "unlocked", {}) is False
    assert r({"etat": "armed_away"}, "arming", {}) is True and r({"etat": "armed_away"}, "disarmed", {}) is False
    assert r({"etat": "playing"}, "buffering", {}) is True and r({"etat": "paused"}, "playing", {}) is False
    assert r({"hors": "off"}, "idle", {}) is True and r({"hors": "off"}, "off", {}) is False
    assert r({"preset": "eco"}, "heat", {"preset_mode": "eco"}) is True and r({"preset": "eco"}, "heat", {"preset_mode": "comfort"}) is False
    assert r({"consigne": 17.0}, "heat", {"temperature": 17.0}) is True and r({"consigne": 17.0}, "heat", {"temperature": 19}) is False


# ── C30 : « toujours en place » ─────────────────────────────────────────────

def test_C30_un_lancement_retient_ce_qu_il_a_laisse_derriere_lui(creer, monkeypatch):
    horloge(monkeypatch, [1_000_000.0])
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    brut = lancer(s.store.async_get_shared("loggia_scenarios_lancements"))
    assert brut["depart"]["ts"] == 1_000_000.0
    vise = brut["depart"]["vise"]
    assert vise["light.salon"] == {"on": False} and vise["lock.entree"] == {"etat": "locked"}
    assert vise["alarm_control_panel.maison"] == {"etat": "armed_away"}
    assert vise["climate.salon"] == {"preset": "eco"} and vise["climate.chambre"] == {"consigne": 17.0}
    assert vise["media_player.enceinte"] == {"etat": "off"}
    # Une scene liee ne retient rien : la scene sait elle-meme.
    t = creer(config={"integres": {"nuit": {"lien": "scene.bonne_nuit"}}})
    lancer(t.async_lancer("nuit"))
    assert lancer(t.store.async_get_shared("loggia_scenarios_lancements")) is None


def test_C30_toujours_en_place_tant_que_la_maison_n_a_pas_bouge(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    assert en_place(s) is False, "jamais lance : rien a dire"
    lancer(s.async_lancer("depart", user_id="u1"))
    # Dans la marge, la maison n'a pas fini de se poser : elle n'est pas jugee.
    assert en_place(s) is True
    t[0] += 60
    assert en_place(s) is False, "passee la marge, des lampes allumees ne sont pas ce que « Je pars » a laisse"
    s.hass.states.table = etats_du_depart()
    assert en_place(s) is True


def test_C30_une_lampe_rallumee_apres_la_marge_defait_le_mot(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    s.hass.states.table = etats_du_depart()
    t[0] += 120
    assert en_place(s) is True
    s.hass.states.table["light.chambre"] = FauxEtat("on")
    assert en_place(s) is False


VOLETS = {"enregistrer": {"nom": "Volets", "actions": [{"famille": "volets", "geste": "ouvrir", "portee": "maison"}]}}


def volets(position, etat, **autres):
    attrs = {"device_class": "shutter", "current_position": position}
    return {haid: FauxEtat(etat, attrs) for haid in ("cover.volet_salon", "cover.volet_cuisine")} | autres


def test_C30_un_volet_qui_bouge_defait_le_mot_et_celui_qui_roule_encore_non(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    # Des volets deja ouverts ne sont pas touches : rien a retenir, donc rien a dire.
    s = creer(etats={**etats_de_base(), **volets(100, "open")})
    lancer(s.async_enregistrer(VOLETS))
    lancer(s.async_lancer("perso_volets", user_id="u1"))
    assert lancer(s.store.async_get_shared("loggia_scenarios_lancements"))["perso_volets"]["vise"] == {}
    assert en_place(s, "perso_volets") is False
    # Fermes, ils s'ouvrent : le scenario retient ceux qu'il a envoyes.
    s = creer(etats={**etats_de_base(), **volets(0, "closed")})
    lancer(s.async_enregistrer(VOLETS))
    lancer(s.async_lancer("perso_volets", user_id="u1"))
    vise = lancer(s.store.async_get_shared("loggia_scenarios_lancements"))["perso_volets"]["vise"]
    assert vise["cover.volet_salon"] == {"ouvert": True} and vise["cover.volet_cuisine"] == {"ouvert": True}
    t[0] += 120
    s.hass.states.table.update(volets(40, "opening"))
    assert en_place(s, "perso_volets") is True, "il monte encore : il fait ce qu'on lui a dit"
    s.hass.states.table.update(volets(100, "open"))
    assert en_place(s, "perso_volets") is True
    s.hass.states.table["cover.volet_salon"] = FauxEtat("closed", {"device_class": "shutter", "current_position": 0})
    assert en_place(s, "perso_volets") is False


def test_C30_un_scenario_lance_plus_tard_sur_les_memes_appareils_reprend_la_main(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 30
    lancer(s.async_lancer("tout_eteindre", user_id="u1"))
    t[0] += 60
    s.hass.states.table = etats_du_depart()
    assert en_place(s, "tout_eteindre") is True
    assert en_place(s, "depart") is False, "le plus recent a repris les memes lampes, meme s'il dit la meme chose"


def test_C30_un_scenario_sur_d_autres_appareils_ne_defait_pas_le_premier(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer(etats={**etats_de_base(), **volets(0, "closed")})
    lancer(s.async_enregistrer(VOLETS))
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 30
    lancer(s.async_lancer("perso_volets", user_id="u1"))
    brut = lancer(s.store.async_get_shared("loggia_scenarios_lancements"))
    assert not set(brut["perso_volets"]["vise"]) & set(brut["depart"]["vise"]), "aucun appareil en commun"
    t[0] += 60
    s.hass.states.table.update(etats_du_depart())
    s.hass.states.table.update(volets(100, "open"))
    assert en_place(s, "depart") is True and en_place(s, "perso_volets") is True


def test_C30_un_redemarrage_ne_l_efface_pas(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 3600
    s.hass.states.table = etats_du_depart()
    apres = creer(etats=etats_du_depart(), partage={"loggia_scenarios_lancements":
                  lancer(s.store.async_get_shared("loggia_scenarios_lancements"))})
    assert apres._derniers == {}, "rien en memoire : le magasin seul parle"
    etat = {x["id"]: x for x in lancer(apres.async_etat())["scenarios"]}["depart"]
    assert etat["en_place"] is True and etat["dernier"] == 1_000_000.0


def test_C30_un_appareil_injoignable_ne_compte_pas_mais_tous_injoignables_on_ne_sait_pas(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 120
    s.hass.states.table = etats_du_depart()
    s.hass.states.table["light.salon"] = FauxEtat("unavailable")
    assert en_place(s) is True, "une lampe hors ligne n'est pas une lampe deplacee"
    vises = lancer(s.store.async_get_shared("loggia_scenarios_lancements"))["depart"]["vise"]
    s.hass.states.table.update({h: FauxEtat("unavailable") for h in vises})
    assert en_place(s) is False, "on ne sait plus rien : pas de mot"


def test_C30_un_scenario_qui_n_a_rien_touche_ne_dit_rien(creer, monkeypatch):
    horloge(monkeypatch, [1_000_000.0])
    etats = {k: v for k, v in etats_de_base().items() if not k.startswith(("light.", "media_player.", "climate.", "lock.", "alarm"))}
    s = creer(etats=etats)
    lancer(s.async_lancer("depart", user_id="u1"))
    assert en_place(s) is False


def test_C30_modifier_un_scenario_efface_ce_qu_il_visait_mais_garde_sa_date(creer, monkeypatch):
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 120
    s.hass.states.table = etats_du_depart()
    assert en_place(s) is True
    lancer(s.async_enregistrer({"enregistrer": {"id": "depart", "nom": "Au revoir"}}))
    brut = lancer(s.store.async_get_shared("loggia_scenarios_lancements"))
    assert brut["depart"] == {"ts": 1_000_000.0, "vise": {}}
    etat = {x["id"]: x for x in lancer(s.async_etat())["scenarios"]}["depart"]
    assert etat["en_place"] is False and etat["dernier"] == 1_000_000.0
    lancer(s.async_enregistrer({"enregistrer": {"nom": "Apero"}}))
    lancer(s.async_lancer("perso_apero"))
    assert "perso_apero" in lancer(s.store.async_get_shared("loggia_scenarios_lancements"))
    lancer(s.async_enregistrer({"supprimer": "perso_apero"}))
    assert "perso_apero" not in lancer(s.store.async_get_shared("loggia_scenarios_lancements"))


def test_C30_le_magasin_relu_avec_mefiance(module):
    lus = module.lancements_lus({
        "a": {"ts": 5, "vise": {"light.x": {"on": False}, 3: {"on": True}, "light.y": "texte"}},
        "b": {"ts": "hier", "vise": {}}, "c": {"vise": {}}, "d": 12, 7: {"ts": 1, "vise": {}},
        "e": {"ts": 9, "vise": "rien"},
    })
    assert lus == {"a": {"ts": 5.0, "vise": {"light.x": {"on": False}}}}
    assert module.lancements_lus(None) == {} and module.lancements_lus([1]) == {}
    plein = {f"s{i}": {"ts": float(i), "vise": {}} for i in range(100)}
    gardes = module.lancements_lus(plein)
    assert len(gardes) == module.MAX_LANCEMENTS and "s99" in gardes and "s0" not in gardes, "les plus recents"
    gros = module.lancements_lus({"a": {"ts": 1, "vise": {f"light.l{i}": {"on": True} for i in range(300)}}})
    assert len(gros["a"]["vise"]) == module.MAX_VISES


def test_C30_la_marge_est_de_dix_secondes(creer, monkeypatch, module):
    assert module.MARGE_STABILISATION_S == 10
    t = [1_000_000.0]
    horloge(monkeypatch, t)
    s = creer()
    lancer(s.async_lancer("depart", user_id="u1"))
    t[0] += 10
    assert en_place(s) is True, "a dix secondes pile, la maison se pose encore"
    t[0] += 1
    assert en_place(s) is False


# ── C30 : une scene Home Assistant liee ─────────────────────────────────────

LANCEE = "2026-09-15T22:00:00+00:00"
LANCEE_S = dt.datetime.fromisoformat(LANCEE).timestamp()


def maj(secondes):
    return dt.datetime.fromtimestamp(LANCEE_S + secondes, dt.timezone.utc)


def scene_liee(creer, etats):
    return creer(config={"integres": {"nuit": {"lien": "scene.bonne_nuit"}}}, etats=etats)


def etats_scene(scene_attrs=None, **lampes):
    """Une scene lancee a 22:00 sur deux lampes ; `lampes` : la mise a jour de chacune, en secondes apres le lancement."""
    etats = etats_de_base()
    etats["scene.bonne_nuit"] = EtatDate(LANCEE, {"friendly_name": "Bonne nuit", "entity_id": ["light.salon", "light.chambre"],
                                                  **(scene_attrs or {})})
    for haid in ("light.salon", "light.chambre"):
        etats[haid] = EtatDate("off", {}, maj(lampes.get(haid.split(".")[1], 2)))
    return etats


def test_C30_une_scene_qui_l_annonce_est_active_sans_autre_regle(module):
    assert module.scene_active({"is_active": True}, None, {}, []) is True
    assert module.scene_active({"is_active": False}, LANCEE_S, {"light.a": None}, []) is False
    assert module.scene_active({}, None, {"light.a": None}, []) is False, "sa derniere activation est inconnue"
    assert module.scene_active({}, LANCEE_S, {}, []) is False, "sans lumiere reconnue, on ne saurait pas"


def test_C30_une_scene_active_tant_que_ses_lumieres_n_ont_pas_bouge(creer, module):
    s = scene_liee(creer, etats_scene(salon=5, chambre=10))
    assert en_place(s, "nuit") is True, "dix secondes pile : la marge"
    s = scene_liee(creer, etats_scene(salon=5, chambre=11))
    assert en_place(s, "nuit") is False, "une lampe a bouge apres la marge"


def test_C30_une_autre_scene_sur_les_memes_lumieres_reprend_la_main(creer):
    etats = etats_scene()
    etats["scene.cinema"] = EtatDate("2026-09-15T22:05:00+00:00", {"entity_id": ["light.salon"]})
    s = scene_liee(creer, etats)
    assert en_place(s, "nuit") is False
    etats["scene.cinema"] = EtatDate("2026-09-15T22:05:00+00:00", {"entity_id": ["light.jardin"]})
    assert en_place(scene_liee(creer, etats), "nuit") is True, "une scene sur d'autres lampes ne change rien"
    etats["scene.cinema"] = EtatDate("2026-09-15T21:00:00+00:00", {"entity_id": ["light.salon"]})
    assert en_place(scene_liee(creer, etats), "nuit") is True, "une scene plus ancienne non plus"


def test_C30_les_lumieres_d_une_scene_viennent_de_ses_attributs_puis_de_son_appareil_puis_de_sa_zone(creer, module, monkeypatch):
    etats = etats_scene()
    etats["light.groupe"] = EtatDate("off", {"entity_id": ["light.salon", "light.jardin"]}, maj(1))
    etats["scene.bonne_nuit"] = EtatDate(LANCEE, {"entity_id": ["light.groupe"]})
    s = scene_liee(creer, etats)
    registre, _ = s._lire_registres()
    lampes = ["light.chambre", "light.jardin", "light.salon"]
    assert s._lumieres_de_scene("scene.bonne_nuit", registre, lampes) == ["light.jardin", "light.salon"], "un groupe se developpe"
    # Sans attribut : le meme appareil, sinon la meme zone.
    etats["scene.bonne_nuit"] = EtatDate(LANCEE, {})
    index = {"areas": [{"id": "a_salon", "name": "Salon"}, {"id": "a_ch", "name": "Chambre"}],
             "devices": [{"id": "d_hue", "area": "a_ch"}],
             "entities": [{"id": "scene.bonne_nuit", "device": "d_hue"}, {"id": "light.chambre", "device": "d_hue"},
                          {"id": "light.salon", "area": "a_salon"}, {"id": "light.autre", "area": "a_ch"}]}
    monkeypatch.setattr(module, "async_index", lambda hass, user=None: index)
    s = scene_liee(creer, etats)
    registre, _ = s._lire_registres()
    assert s._lumieres_de_scene("scene.bonne_nuit", registre, ["light.autre", "light.chambre", "light.salon"]) == ["light.chambre"]
    index["entities"][0] = {"id": "scene.bonne_nuit", "area": "a_salon"}
    s = scene_liee(creer, etats)
    registre, _ = s._lire_registres()
    assert s._lumieres_de_scene("scene.bonne_nuit", registre, ["light.autre", "light.chambre", "light.salon"]) == ["light.salon"]
    index["entities"][0] = {"id": "scene.bonne_nuit"}
    s = scene_liee(creer, etats)
    registre, _ = s._lire_registres()
    assert s._lumieres_de_scene("scene.bonne_nuit", registre, ["light.salon"]) == [], "ni attribut, ni appareil, ni zone"


def test_C30_jamais_par_le_nom(creer):
    """Une scene qui s'appelle comme une piece ne regle pas les lumieres de cette piece : seuls comptent ses attributs, son
    appareil et sa zone."""
    etats = etats_scene()
    etats["scene.bonne_nuit"] = EtatDate(LANCEE, {"friendly_name": "Salon"})
    s = scene_liee(creer, etats)
    registre, _ = s._lire_registres()
    assert s._lumieres_de_scene("scene.bonne_nuit", registre, ["light.salon"]) == []
    assert en_place(s, "nuit") is False


# ── C29 : un script lie qui tourne ──────────────────────────────────────────

def lie_au_script(creer, etat, attrs=None, **plus):
    etats = etats_de_base()
    etats["script.leaving_home"] = FauxEtat(etat, {"friendly_name": "Leaving home", **(attrs or {})})
    return creer(config={"integres": {"depart": {"lien": "script.leaving_home"}}}, etats=etats, **plus)


def depart(s):
    return {x["id"]: x for x in lancer(s.async_etat())["scenarios"]}["depart"]


def test_C29_un_script_au_repos_ne_tourne_pas(creer):
    d = depart(lie_au_script(creer, "off", {"current": 0}))
    assert d["en_cours"] == 0 and d["arretable"] is False and d["lien_indispo"] is False


def test_C29_un_script_qui_tourne_se_dit_et_se_compte(creer):
    d = depart(lie_au_script(creer, "on", {"current": 1}))
    assert d["en_cours"] == 1 and d["arretable"] is True
    assert depart(lie_au_script(creer, "on", {"current": 3}))["en_cours"] == 3
    assert depart(lie_au_script(creer, "on"))["en_cours"] == 1, "`on` sans `current` : il tourne, une fois"
    assert depart(lie_au_script(creer, "on", {"current": 0}))["en_cours"] == 1, "`on` prime : au moins une"


def test_C29_une_scene_ne_tourne_jamais(creer):
    s = creer(config={"integres": {"nuit": {"lien": "scene.bonne_nuit"}}})
    n = {x["id"]: x for x in lancer(s.async_etat())["scenarios"]}["nuit"]
    assert n["en_cours"] == 0 and n["arretable"] is False


def test_C29_un_script_injoignable_se_dit(creer):
    d = depart(lie_au_script(creer, "unavailable"))
    assert d["lien_indispo"] is True and d["en_cours"] == 0 and d["arretable"] is False


def test_C29_le_dernier_lancement_d_un_script_est_celui_que_home_assistant_garde(creer):
    quand = dt.datetime(2026, 12, 14, 8, 30, tzinfo=dt.timezone.utc)
    s = lie_au_script(creer, "off", {"last_triggered": quand})
    assert depart(s)["dernier"] == quand.timestamp() and s._derniers == {}, "rien en memoire : ce qu'il garde survit"
    assert depart(lie_au_script(creer, "off", {"last_triggered": None}))["dernier"] is None
    # Sous forme de texte aussi (un etat relu du disque).
    assert depart(lie_au_script(creer, "off", {"last_triggered": "2026-12-14T08:30:00+00:00"}))["dernier"] == quand.timestamp()


def test_C29_arreter_appelle_script_turn_off_avec_la_main_de_celui_qui_appuie(creer):
    s = lie_au_script(creer, "on", {"current": 1})
    r = lancer(s.async_stopper("depart", user_id="u1"))
    assert r == {"id": "depart", "arrete": True, "refusees": 0}
    (domaine, service, data, ctx), = s.hass.services.appels
    assert (domaine, service, data) == ("script", "turn_off", {"entity_id": ["script.leaving_home"]})
    assert ctx.user_id == "u1", "une main, pas une regle"
    journal = lancer(s.regles.journal(module="scenarios"))
    assert journal and journal[0]["regle"] == "depart" and journal[0]["motif"] == "arret"


def test_C29_on_n_arrete_que_ce_qui_tourne(creer):
    s = lie_au_script(creer, "off")
    assert lancer(s.async_stopper("depart", user_id="u1")) == {"id": "depart", "arrete": False, "refusees": 0}
    assert s.hass.services.appels == []
    s = lie_au_script(creer, "unavailable")
    assert lancer(s.async_stopper("depart"))["arrete"] is False and s.hass.services.appels == []


def test_C29_on_n_arrete_ni_une_scene_ni_un_scenario_compose_ni_un_inconnu(creer):
    s = creer(config={"integres": {"nuit": {"lien": "scene.bonne_nuit"}}})
    assert lancer(s.async_stopper("nuit")) is None
    assert lancer(s.async_stopper("depart")) is None, "un scenario compose n'est pas un script"
    assert lancer(s.async_stopper("fantome")) is None
    assert s.hass.services.appels == []


def test_C29_un_compte_qui_n_a_pas_la_main_sur_le_script_ne_l_arrete_pas(creer, module):
    from test_scenarios import _Compte
    s = lie_au_script(creer, "on")
    ctrl = module.controle_de(_Compte(refusees=["script.leaving_home"]))
    r = lancer(s.async_stopper("depart", user_id="u2", controle=ctrl))
    assert r == {"id": "depart", "arrete": False, "refusees": 1} and s.hass.services.appels == []
    r = lancer(s.async_stopper("depart", user_id="u2", controle=module.controle_de(_Compte(refusees=["light.salon"]))))
    assert r["arrete"] is True, "un autre refus ne l'empeche pas"


def test_C29_un_arret_qui_echoue_se_dit(creer):
    s = lie_au_script(creer, "on")

    async def casse(*a, **k):
        raise RuntimeError("service indisponible")

    s.hass.services.async_call = casse
    assert lancer(s.async_stopper("depart", user_id="u1")) == {"id": "depart", "arrete": False, "refusees": 0, "erreurs": 1}


# ── C27 : la piece d'un ecran, sur SA fiche d'appareil ──────────────────────

TABLETTE = "tablette0001"
PC = "ordinateur01"


def test_C27_la_fiche_d_un_ecran_retient_sa_piece():
    appareils = charger("appareils")
    rangees = appareils.fusionner({}, {TABLETTE: {"piece": "  Cuisine "}}, compte="famille", is_admin=False, maintenant=1_760_700_000_000)
    assert rangees[TABLETTE]["piece"] == "Cuisine"
    # Deux ecrans, deux pieces : chacun la sienne, l'un ne reprend pas l'autre.
    rangees = appareils.fusionner(rangees, {PC: {"piece": "Bureau"}}, compte="famille", is_admin=False, maintenant=1_760_700_000_001)
    assert rangees[TABLETTE]["piece"] == "Cuisine" and rangees[PC]["piece"] == "Bureau"


def test_C27_vider_la_piece_la_retire_et_les_autres_champs_restent():
    appareils = charger("appareils")
    rangees = appareils.fusionner({}, {TABLETTE: {"piece": "Cuisine", "nom": "Tablette", "format": "tablette"}},
                                  compte="famille", is_admin=False, maintenant=1_760_700_000_000)
    for vide in ("", None, "   "):
        suite = appareils.fusionner(rangees, {TABLETTE: {"piece": vide}}, compte="famille", is_admin=False, maintenant=1_760_700_000_001)
        assert suite[TABLETTE]["piece"] == "" and suite[TABLETTE]["nom"] == "Tablette"
    assert appareils.fusionner(rangees, {TABLETTE: {"nom": "Cuisine murale"}}, compte="famille", is_admin=False,
                               maintenant=1_760_700_000_002)[TABLETTE]["piece"] == "Cuisine", "une autre ecriture ne touche pas la piece"


def test_C27_une_piece_mal_formee_est_refusee_ou_coupee():
    appareils = charger("appareils")
    for mauvais in (3, ["Salon"], {"a": 1}, True):
        with pytest.raises(ValueError):
            appareils.fusionner({}, {TABLETTE: {"piece": mauvais}}, compte="famille", is_admin=False, maintenant=1)
    long = appareils.fusionner({}, {TABLETTE: {"piece": "x" * 500}}, compte="famille", is_admin=False, maintenant=1)
    assert len(long[TABLETTE]["piece"]) == appareils.PIECE_MAX


def test_C27_la_piece_n_est_pas_un_reglage_partage_mais_celui_de_l_ecran():
    """Elle vit dans `loggia_appareils` (la fiche) : l'ecran d'un autre compte la lit sans l'identifiant du proprietaire,
    et un compte ordinaire ecrit la sienne sans droit d'administrateur (ranger son ecran n'est pas un privilege)."""
    appareils = charger("appareils")
    rangees = appareils.fusionner({}, {TABLETTE: {"piece": "Cuisine"}}, compte="lea", is_admin=False, maintenant=1_760_700_000_000)
    lu = appareils.pour_l_ecran(rangees)
    assert lu[TABLETTE]["piece"] == "Cuisine" and "compte" not in lu[TABLETTE]


# ── C24 : le Wi-Fi des invites ──────────────────────────────────────────────

def test_C24_le_code_de_la_box_se_reconnait_a_sa_plateforme_et_a_sa_cle_jamais_au_nom():
    voisins = charger("voisins")
    q = voisins.qr_wifi
    assert q("image", "fritz", "AA:BB:CC:DD:EE:FF_guest_wifi_qr_code", None) is True
    assert q("image", "fritz", "AA:BB:CC_wan_connection", None) is False
    assert q("image", "unifi", "x", "wlan_qr_code") is True and q("image", "unifi", "x", "autre") is False
    assert q("image", "devolo_home_network", "x", "image_guest_wifi") is True
    # Le domaine, la plateforme : un code qui ressemble sans l'etre ne compte pas, et un nom n'y change rien.
    assert q("sensor", "fritz", "x_guest_wifi_qr_code", None) is False
    assert q("image", "esphome", "x_guest_wifi_qr_code", "wlan_qr_code") is False
    assert q("image", None, None, None) is False and q("image", "fritz", None, None) is False


def test_C24_l_index_marque_l_image_de_la_box_et_elle_seule():
    from test_discovery import entite as ent, poser as poser_registre
    d = charger("discovery")
    hass = poser_registre(d, entites=[
        ent("image.box_invites", platform="fritz", unique_id="x_guest_wifi_qr_code"),
        ent("image.box_autre", platform="fritz", unique_id="x_autre"),
        ent("image.wifi_invites_nom_trompeur", platform="template", unique_id="t1"),
    ])
    index = d.async_index(hass)
    par_id = {e["id"]: e for e in index["entities"]}
    assert par_id["image.box_invites"].get("qr_wifi") is True
    assert "qr_wifi" not in par_id["image.box_autre"] and "qr_wifi" not in par_id["image.wifi_invites_nom_trompeur"]


def test_C24_le_reseau_se_valide_champ_par_champ():
    w = charger("wifi_invite")
    ok = w.appliquer(None, {"ssid": "Maison", "securite": "WPA", "motdepasse": "unmotdepasse"})
    assert ok == {"ssid": "Maison", "securite": "WPA", "motdepasse": "unmotdepasse"}
    for mauvais in ({"ssid": "", "securite": "WPA", "motdepasse": "unmotdepasse"},
                    {"ssid": "x" * 33, "securite": "WPA", "motdepasse": "unmotdepasse"},
                    {"ssid": "é" * 17, "securite": "WPA", "motdepasse": "unmotdepasse"},
                    {"ssid": "Maison", "securite": "RIEN", "motdepasse": "unmotdepasse"},
                    {"ssid": "Maison", "securite": "WPA", "motdepasse": "court"},
                    {"ssid": "Maison", "securite": "WPA", "motdepasse": "x" * 64},
                    {"ssid": "Maison", "securite": "WEP", "motdepasse": "1234567"},
                    {"ssid": "Maison", "securite": "WPA", "motdepasse": 12345678},
                    "texte", None):
        with pytest.raises(w.WifiInvalide):
            w.appliquer(None, mauvais)
    assert w.appliquer(None, {"ssid": "Maison", "securite": "WEP", "motdepasse": "12345"})["motdepasse"] == "12345"
    assert w.appliquer(None, {"ssid": "Cafe ouvert", "securite": "nopass", "motdepasse": "reste"})["motdepasse"] == "", \
        "un reseau ouvert n'a pas de mot de passe"
    assert w.appliquer(ok, {"effacer": True}) is None


def test_C24_changer_le_nom_garde_le_mot_de_passe_et_une_chaine_vide_l_ote():
    w = charger("wifi_invite")
    ok = {"ssid": "Maison", "securite": "WPA", "motdepasse": "unmotdepasse"}
    assert w.appliquer(ok, {"ssid": "Maison 2", "securite": "WPA"})["motdepasse"] == "unmotdepasse"
    with pytest.raises(w.WifiInvalide):
        w.appliquer(ok, {"ssid": "Maison", "securite": "WPA", "motdepasse": ""})
    assert w.appliquer(ok, {"ssid": "Maison", "securite": "nopass", "motdepasse": ""})["motdepasse"] == ""


def test_C24_la_vue_publique_ne_dit_jamais_le_mot_de_passe_et_une_erreur_non_plus():
    w = charger("wifi_invite")
    ok = {"ssid": "Maison", "securite": "WPA", "motdepasse": "unsecretlong"}
    vue = w.vue_publique(ok)
    assert vue == {"regle": True, "ssid": "Maison", "securite": "WPA", "protege": True}
    assert "unsecretlong" not in repr(vue)
    assert w.vue_publique(None) == {"regle": False, "ssid": "", "securite": "", "protege": False}
    # Un reseau ouvert n'est pas protege : l'ecran ne le dit pas a tort.
    assert w.vue_publique({"ssid": "Cafe", "securite": "nopass", "motdepasse": ""})["protege"] is False
    assert w.vue_publique({"ssid": "", "securite": "WPA"}) == {"regle": False, "ssid": "", "securite": "", "protege": False}
    with pytest.raises(w.WifiInvalide) as err:
        w.appliquer(None, {"ssid": "Maison", "securite": "WPA", "motdepasse": "zq7k"})
    assert "zq7k" not in str(err.value), "le message dit le champ, pas la valeur"


def test_C24_un_contenu_abime_n_est_pas_un_reseau():
    w = charger("wifi_invite")
    assert w.lire({"ssid": "Maison", "securite": "WPA", "motdepasse": "court"}) is None
    assert w.lire({"ssid": "Maison", "securite": "WPA", "motdepasse": 5}) is None
    assert w.lire([1, 2]) is None and w.lire(None) is None


def test_C24_le_mot_de_passe_reste_au_serveur():
    store = charger("store")
    versions = charger("versions")
    cle = charger("wifi_invite").CLE
    assert cle in store.HORS_LECTURE, "la configuration lue par l'ecran ne le rend pas"
    assert cle in versions.GARDEES_AU_RETOUR, "ni une copie des versions ne le garde, ni un retour ne le remet"
