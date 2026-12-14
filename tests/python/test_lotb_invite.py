"""Lot B (ADR 0402), C25 : l'heure de fin du mode invité.

« Invité jusqu'à 23:30 » : le mode se coupe seul à l'heure choisie, sur le serveur (un minuteur ne vit pas dans
l'écran), sans notification — le journal dit pourquoi. Ce qui compte :
  * « 23:30 » est ce soir, « 01:00 » est cette nuit ; une heure passée depuis plus de six heures est la prochaine ;
  * le minuteur se repose au redémarrage, quand l'heure change, et tombe quand le mode s'éteint ;
  * une main qui rallume l'interrupteur après la coupure le garde (le socle le gèle), et l'heure ne sonne qu'une
    fois par séjour.
"""
from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone

import pytest

# Les fixtures du mode invité existent déjà : on les reprend, pas de seconde maison de test.
from test_presence import (DEHORS, INVITE, MAISON, SANS_INVITE, FauxEtat, cfg_invite, creer, lancer, module,  # noqa: F401
                           rdv, regles_module)

PARIS = timezone(timedelta(hours=2))


def a(heure: str, jour: int = 13) -> datetime:
    h, m = heure.split(":")
    return datetime(2026, 12, jour, int(h), int(m), tzinfo=PARIS)


@pytest.fixture
def horloge(monkeypatch):
    """`dt_util.now` sur une heure que le test pose : le 13/12/2026."""
    etat = {"t": a("20:00")}
    monkeypatch.setattr(sys.modules["homeassistant.util.dt"], "now", lambda *_a: etat["t"], raising=False)
    return etat


def fin_vivants(rdv):
    """Les minuteurs de fin d'invité : on écarte ceux du socle (écriture du journal) et de la demi-heure."""
    return [p for p in rdv.poses
            if not p["annule"] and p["rappel"].__qualname__.startswith("LoggiaPresence._armer_fin_invite")]


# ── L'heure, en pur ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("maintenant, fin, attendu", [
    ("20:00", "23:30", a("23:30")),                 # ce soir
    ("10:00", "23:30", a("23:30")),
    ("22:00", "01:00", a("01:00", 14)),             # cette nuit : après minuit
    ("10:00", "01:00", a("01:00", 14)),             # passée depuis neuf heures : la prochaine
    ("00:30", "01:00", a("01:00")),                 # dans une demi-heure
    ("04:00", "01:00", a("01:00")),                 # passée depuis trois heures : échue, on coupe tout de suite
    ("23:45", "23:30", a("23:30")),                 # passée depuis un quart d'heure : échue
    ("23:30", "23:30", a("23:30")),                 # pile
    ("03:00", "23:30", a("23:30")),                 # ce soir, pas hier soir
    ("07:00", "08:00", a("08:00")),
    ("22:00", "08:00", a("08:00", 14)),             # le lendemain matin
    ("20:00", "9:05", a("09:05", 14)),              # écrit sans zéro
])
def test_l_echeance_de_la_fin(module, maintenant, fin, attendu):
    assert module.echeance_fin_invite(a(maintenant), fin) == attendu


@pytest.mark.parametrize("texte", ["", "25:00", "23:60", "abc", "2330", "23h30", None, 2330, ["23:30"], "23:30:10", "-1:00"])
def test_une_heure_qui_n_en_est_pas_une_n_a_pas_d_echeance(module, texte):
    assert module.echeance_fin_invite(a("20:00"), texte) is None
    assert module.heure_fin_propre(texte) == ""


def test_l_heure_se_range_en_deux_chiffres(module):
    assert module.heure_fin_propre("9:05") == "09:05"
    assert module.heure_fin_propre(" 23:30 ") == "23:30"
    assert module.heure_fin_propre("00:00") == "00:00"


# ── La configuration ────────────────────────────────────────────────────────

def test_sans_heure_choisie_rien_ne_se_coupe_a_l_heure(creer, rdv, horloge):
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_evaluer())
    assert fin_vivants(rdv) == []
    assert lancer(p.async_etat())["invite"]["fin"] == "" and lancer(p.async_etat())["invite"]["fin_a"] is None


def test_une_heure_abimee_est_ecartee_a_la_lecture_et_a_l_ecriture(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "n'importe quoi"}), {**DEHORS, **MAISON, **INVITE})
    assert p.cfg["invite"]["fin"] == ""
    lancer(p.async_enregistrer({"invite": {"fin": "9:05"}}))
    assert p.cfg["invite"]["fin"] == "09:05"
    lancer(p.async_enregistrer({"invite": {"fin": "99:99"}}))
    assert p.cfg["invite"]["fin"] == ""


def cfg(**extra):
    from test_presence import cfg as base
    return base(**extra)


# ── Le minuteur ─────────────────────────────────────────────────────────────

def test_le_mode_allume_pose_le_minuteur_de_l_heure_choisie(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    assert r["delai"] == 3.5 * 3600
    invite = lancer(p.async_etat())["invite"]
    assert invite["fin"] == "23:30" and invite["fin_a"] == a("23:30").timestamp()


def test_l_heure_venue_le_mode_se_coupe_sans_notification_et_le_journal_dit_pourquoi(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == [("input_boolean", "turn_off", {"entity_id": ["input_boolean.invite"]})]
    j = lancer(p.regles.journal(module="presence"))[0]
    assert (j["regle"], j["quoi"], j["motif"]) == ("invite", "couper", "fin du mode invité (heure choisie)")
    assert all(c[0] != "notify" for c in p.hass.services.appels), "l'heure choisie ne dérange personne"
    assert lancer(p.async_etat())["invite"]["fin_a"] is None, "le minuteur a sonné : plus d'échéance"


def test_une_heure_deja_passee_depuis_peu_coupe_tout_de_suite(creer, rdv, horloge):
    horloge["t"] = a("23:45")
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    assert r["delai"] == 0


def test_apres_minuit_l_heure_de_la_nuit_est_celle_de_demain(creer, rdv, horloge):
    horloge["t"] = a("22:00")
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "01:00"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    assert r["delai"] == 3 * 3600


def test_le_minuteur_ne_se_double_pas_a_chaque_evaluation(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    for _ in range(3):
        lancer(p._async_evaluer())
    assert len(fin_vivants(rdv)) == 1


def test_le_mode_eteint_a_la_main_le_minuteur_tombe(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    p.hass.states.table["input_boolean.invite"] = FauxEtat("off")
    lancer(p._async_evaluer())
    assert r["annule"] and fin_vivants(rdv) == []
    assert lancer(p.async_etat())["invite"]["fin_a"] is None


def test_sonnerie_sans_invite_ne_commande_rien(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    p.hass.states.table["input_boolean.invite"] = FauxEtat("off")      # éteint sans qu'on ait évalué
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == []


def test_changer_l_heure_repose_le_minuteur(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (ancien,) = fin_vivants(rdv)
    lancer(p.async_enregistrer({"invite": {"fin": "22:00"}}))
    assert ancien["annule"]
    (neuf,) = fin_vivants(rdv)
    assert neuf["delai"] == 2 * 3600
    lancer(p.async_enregistrer({"invite": {"fin": ""}}))
    assert neuf["annule"] and fin_vivants(rdv) == []


def test_l_heure_ne_sonne_qu_une_fois_par_sejour(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    p.hass.services.appels.clear()
    # Le mode est resté allumé (une main l'a gardé) : une autre évaluation ne rappelle pas l'heure.
    horloge["t"] = a("23:40")
    lancer(p._async_evaluer())
    assert fin_vivants(rdv) == [r] or all(x["annule"] or x is r for x in fin_vivants(rdv))
    assert [x for x in fin_vivants(rdv) if x is not r] == []
    # Éteint, puis rallumé pour un autre séjour avant l'heure du lendemain : l'heure revient.
    p.hass.states.table["input_boolean.invite"] = FauxEtat("off")
    lancer(p._async_evaluer())
    p.hass.states.table["input_boolean.invite"] = FauxEtat("on")
    horloge["t"] = a("10:00", 14)
    lancer(p._async_evaluer())
    assert len([x for x in fin_vivants(rdv) if x is not r]) == 1


def test_une_main_qui_a_rallume_l_interrupteur_le_garde(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    lancer(p.regles.geler("interrupteurs", "bouton", ["input_boolean.invite"]))
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == [], "le socle écarte ce qu'une main tient"


def test_la_regle_eteinte_ne_coupe_rien(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    p.cfg["actif"] = False
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == []


def test_en_observation_la_coupure_se_note_sans_rien_commander(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}, simulation={"actif": True}),
              {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == []
    j = lancer(p.regles.journal(module="presence"))[0]
    assert j["simule"] and j["motif"] == "fin du mode invité (heure choisie)"


def test_au_redemarrage_le_minuteur_se_repose(creer, rdv, horloge, monkeypatch):
    """Un minuteur ne survit pas au redémarrage : le mode est resté allumé, l'heure choisie le suit toujours."""
    monkeypatch.setattr(sys.modules["homeassistant.helpers.event"], "async_track_state_change_event",
                        lambda hass, ids, cb: (lambda: None), raising=False)
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_rattraper())          # le point fait une fois Home Assistant demarre
    (r,) = fin_vivants(rdv)
    assert r["delai"] == 3.5 * 3600


def test_arreter_le_module_retire_le_minuteur(creer, rdv, horloge):
    p = creer(cfg(invite={"entite": "input_boolean.invite", "fin": "23:30"}), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    (r,) = fin_vivants(rdv)
    p._au_demarrage = p._defait_registre = p._reabonnement = None
    p.async_arreter()
    assert r["annule"]
