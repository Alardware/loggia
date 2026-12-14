"""Lot B3 (ADR 0404) : la simulation de presence, ce qui se calcule — sans Home Assistant.

Le plan du jour sort d'une graine (regle + lampe + jour), pas du hasard du moment : la meme journee redonne le
meme plan, apres un redemarrage aussi, et chaque jour en donne un autre. Ces tests tiennent cette promesse, la
plage, les cases strictes (rien ne s'allume d'office), et ce que le disque rend d'un fichier abime.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from conftest import charger

TZ = timezone(timedelta(hours=1))
JOUR = date(2026, 12, 13)
PLAGE = {"debut": "17:00", "fin": "23:30"}


@pytest.fixture
def calcul():
    return charger("habitee_calcul")


def a(h, m=0, jour=13):
    return datetime(2026, 12, jour, h, m, tzinfo=TZ)


# ── La configuration : rien ne s'allume d'office ────────────────────────────

def test_la_case_est_decochee_par_defaut(calcul):
    assert calcul.config_defaut()["actif"] is False
    assert calcul.lire_config(None)["actif"] is False
    assert calcul.lire_config({})["actif"] is False
    assert calcul.lire_config("n'importe quoi")["actif"] is False


@pytest.mark.parametrize("brut", ["oui", 1, "true", "on", [], {}, None, 0])
def test_seul_un_vrai_booleen_coche_la_case(calcul, brut):
    """Un 1, une chaine « oui » : jamais une case cochee. Elle commande des lampes."""
    assert calcul.lire_config({"actif": brut})["actif"] is False
    assert calcul.lire_config({"simulation": {"actif": brut}})["simulation"]["actif"] is False


def test_la_case_cochee_se_relit(calcul):
    assert calcul.lire_config({"actif": True})["actif"] is True
    assert calcul.lire_config({"simulation": {"actif": True}})["simulation"]["actif"] is True


def test_la_plage_par_defaut_et_ses_refus(calcul):
    assert calcul.lire_config({})["plage"] == PLAGE
    assert calcul.lire_config({"plage": {"debut": "18:15", "fin": "22:00"}})["plage"] == {"debut": "18:15", "fin": "22:00"}
    assert calcul.lire_config({"plage": {"debut": "9:05", "fin": "23:30"}})["plage"] == {"debut": "09:05", "fin": "23:30"}
    # A l'envers, trop etroite (moins d'une heure), illisible : celle d'origine, jamais une moitie.
    for mauvaise in ({"debut": "23:00", "fin": "17:00"}, {"debut": "20:00", "fin": "20:30"},
                     {"debut": "25:00", "fin": "23:00"}, {"debut": "17:00"}, "17:00-23:30", None):
        assert calcul.lire_config({"plage": mauvaise})["plage"] == PLAGE, mauvaise


def test_les_lampes_designees_sont_propres(calcul):
    cfg = calcul.lire_config({"lampes": ["light.b", "light.a", "light.a", "sensor.x", 5, "light.A", "switch.c", "light.x\n"]})
    assert cfg["lampes"] == ["light.a", "light.b", "switch.c"]
    assert calcul.lire_config({"lampes": "light.a"})["lampes"] == []
    assert len(calcul.lire_config({"lampes": ["light.l%d" % i for i in range(100)]})["lampes"]) == calcul.MAX_LAMPES


def test_les_jours_avant_vont_de_un_a_vingt_huit(calcul):
    assert calcul.lire_config({})["jours_avant"] == 7
    assert calcul.lire_config({"jours_avant": 14})["jours_avant"] == 14
    for mauvais in (0, 29, -1, 7.5, "7", True, None):
        assert calcul.lire_config({"jours_avant": mauvais})["jours_avant"] == 7, mauvais


def test_un_patch_se_pose_cle_par_cle_et_ignore_l_inconnu(calcul):
    cfg = calcul.lire_config({"actif": True, "lampes": ["light.a"], "simulation": {"actif": True}})
    neuf = calcul.poser_patch(cfg, {"plage": {"fin": "22:00"}, "inconnue": 1, "jours_avant": 3})
    assert neuf["plage"] == {"debut": "17:00", "fin": "22:00"}
    assert neuf["jours_avant"] == 3
    assert neuf["actif"] is True and neuf["lampes"] == ["light.a"] and neuf["simulation"]["actif"] is True
    assert "inconnue" not in neuf
    assert cfg["plage"] == PLAGE, "le patch ne modifie pas la configuration d'avant"
    # Une valeur illisible retombe au defaut, jamais a moitie ecrite.
    assert calcul.poser_patch(cfg, {"plage": {"fin": "17:30"}})["plage"] == PLAGE
    assert calcul.poser_patch(cfg, "pas un dict") == cfg


def test_ce_qui_oblige_a_refaire_le_plan(calcul):
    base = calcul.lire_config({"actif": True})
    assert not calcul.plan_change(base, calcul.poser_patch(base, {"simulation": {"actif": True}}))
    for patch in ({"actif": False}, {"plage": {"fin": "22:00"}}, {"lampes": ["light.a"]}, {"jours_avant": 3}):
        assert calcul.plan_change(base, calcul.poser_patch(base, patch)), patch


# ── Les vacances ────────────────────────────────────────────────────────────

def test_les_vacances_tiennent_jusqu_a_leur_fin(calcul):
    maintenant = a(19)
    assert calcul.en_vacances({"maison": {"mode": "vacances", "vacances_fin": None}}, maintenant)
    assert calcul.en_vacances({"maison": {"mode": "vacances"}}, maintenant)
    assert calcul.en_vacances({"maison": {"mode": "vacances", "vacances_fin": "2026-12-20T10:00:00+01:00"}}, maintenant)


def test_une_fin_passee_compte_tout_de_suite(calcul):
    """Le moteur du chauffage n'ecrit le retour au planning qu'a son prochain battement : ici, la fin passee suffit."""
    assert not calcul.en_vacances({"maison": {"mode": "vacances", "vacances_fin": "2026-12-13T18:59:00+01:00"}}, a(19))
    assert not calcul.en_vacances({"maison": {"mode": "vacances", "vacances_fin": "2026-12-13T19:00:00+01:00"}}, a(19))


def test_un_autre_mode_n_est_pas_les_vacances(calcul):
    for mode in ("planning", "absence", "ete", None, "Vacances", 5):
        assert not calcul.en_vacances({"maison": {"mode": mode}}, a(19)), mode
    for brut in (None, {}, {"maison": None}, {"maison": "vacances"}, "vacances", []):
        assert not calcul.en_vacances(brut, a(19)), brut


# ── La graine ───────────────────────────────────────────────────────────────

def test_la_graine_ne_depend_pas_du_lancement(calcul):
    """`hash()` change a chaque lancement de Python : un plan fait avec lui ne se retrouverait pas apres un
    redemarrage. La valeur epinglee vient de SHA-256 ; si elle bouge, le plan d'hier n'est plus celui d'aujourd'hui."""
    assert calcul.graine("simulation", "light.salon", JOUR) == 17051086879851553742
    assert calcul.graine("simulation", "light.salon", JOUR) == calcul.graine("simulation", "light.salon", JOUR)


def test_la_graine_change_avec_la_regle_la_lampe_et_le_jour(calcul):
    base = calcul.graine("simulation", "light.salon", JOUR)
    assert calcul.graine("autre", "light.salon", JOUR) != base
    assert calcul.graine("simulation", "light.cuisine", JOUR) != base
    assert calcul.graine("simulation", "light.salon", JOUR + timedelta(days=1)) != base


def test_le_decalage_reste_entre_moins_quinze_et_plus_quinze(calcul):
    vus = set()
    for i in range(400):
        d = calcul.decalage(calcul.graine("simulation", "light.l%d" % i, JOUR))
        assert -15 <= d <= 15
        vus.add(d)
    assert min(vus) == -15 and max(vus) == 15, "toute la fourchette est atteinte"


def test_le_decalage_est_le_meme_pour_tout_le_jour_et_change_d_un_jour_a_l_autre(calcul):
    jours = [JOUR + timedelta(days=i) for i in range(10)]
    decalages = [calcul.decalage(calcul.graine("simulation", "light.salon", j)) for j in jours]
    assert decalages == [calcul.decalage(calcul.graine("simulation", "light.salon", j)) for j in jours]
    assert len(set(decalages)) > 3, "un autre jour, un autre decalage"


# ── Ce que la lampe faisait ─────────────────────────────────────────────────

def test_les_periodes_d_allumage(calcul):
    releves = [(a(18, 50, 6), "on"), (a(21, 0, 6), "off"), (a(22, 10, 6), "on"), (a(22, 40, 6), "off")]
    assert calcul.periodes_allumage(releves, a(17, 0, 6), a(23, 30, 6)) == [(18 * 60 + 50, 21 * 60), (22 * 60 + 10, 22 * 60 + 40)]


def test_une_lampe_deja_allumee_a_l_ouverture_de_la_fenetre(calcul):
    """L'etat a l'ouverture de la fenetre peut dater d'avant : il est ramene au debut de la plage."""
    releves = [(a(15, 0, 6), "on"), (a(20, 0, 6), "off")]
    assert calcul.periodes_allumage(releves, a(17, 0, 6), a(23, 30, 6)) == [(17 * 60, 20 * 60)]


def test_une_lampe_encore_allumee_a_la_fin_de_la_plage(calcul):
    assert calcul.periodes_allumage([(a(22, 0, 6), "on")], a(17, 0, 6), a(23, 30, 6)) == [(22 * 60, 23 * 60 + 30)]


def test_seul_on_compte_comme_allume(calcul):
    releves = [(a(18, 0, 6), "on"), (a(19, 0, 6), "unavailable"), (a(20, 0, 6), "on"), (a(21, 0, 6), "unknown")]
    assert calcul.periodes_allumage(releves, a(17, 0, 6), a(23, 30, 6)) == [(18 * 60, 19 * 60), (20 * 60, 21 * 60)]
    assert calcul.periodes_allumage([(a(18, 0, 6), "off")], a(17, 0, 6), a(23, 30, 6)) == []
    assert calcul.periodes_allumage([], a(17, 0, 6), a(23, 30, 6)) == []


def test_les_releves_arrivent_dans_le_desordre(calcul):
    releves = [(a(21, 0, 6), "off"), (a(18, 0, 6), "on")]
    assert calcul.periodes_allumage(releves, a(17, 0, 6), a(23, 30, 6)) == [(18 * 60, 21 * 60)]


def test_une_seconde_de_trop_arrondit_la_fin_vers_le_haut(calcul):
    fin = a(21, 0, 6) + timedelta(seconds=20)
    assert calcul.periodes_allumage([(a(18, 0, 6), "on"), (fin, "off")], a(17, 0, 6), a(23, 30, 6)) == [(18 * 60, 21 * 60 + 1)]


# ── Du jour de reference au plan du jour ────────────────────────────────────

def test_le_decalage_deplace_la_periode_et_la_plage_la_rogne(calcul):
    pd, pf = 17 * 60, 23 * 60 + 30
    assert calcul.creneaux_depuis([(19 * 60, 21 * 60)], 10, pd, pf) == [(19 * 60 + 10, 21 * 60 + 10)]
    assert calcul.creneaux_depuis([(19 * 60, 21 * 60)], -15, pd, pf) == [(18 * 60 + 45, 20 * 60 + 45)]
    # La fin deborde de la plage : rognee, jamais au-dela.
    assert calcul.creneaux_depuis([(22 * 60, 23 * 60 + 25)], 15, pd, pf) == [(22 * 60 + 15, pf)]
    # Le debut recule sous la plage : ramene au debut.
    assert calcul.creneaux_depuis([(17 * 60 + 5, 18 * 60)], -15, pd, pf) == [(pd, 17 * 60 + 45)]


def test_un_morceau_qui_ne_tient_plus_disparait(calcul):
    pd, pf = 17 * 60, 23 * 60 + 30
    assert calcul.creneaux_depuis([(17 * 60, 17 * 60 + 8)], -15, pd, pf) == []          # tout sous la plage
    assert calcul.creneaux_depuis([(23 * 60 + 27, 23 * 60 + 40)], 0, pd, pf) == []      # 3 min avant la fin : trop court
    assert calcul.creneaux_depuis([(23 * 60 + 25, 23 * 60 + 40)], 0, pd, pf) == [(23 * 60 + 25, pf)]   # 5 min : le seuil
    assert calcul.creneaux_depuis([(17 * 60 + 10, 17 * 60 + 12)], 0, pd, pf) == []      # deux minutes : pas un allumage


def test_ce_qui_se_touche_se_joint(calcul):
    pd, pf = 17 * 60, 23 * 60 + 30
    assert calcul.creneaux_depuis([(18 * 60, 19 * 60), (19 * 60, 20 * 60), (21 * 60, 22 * 60)], 0, pd, pf) == [
        (18 * 60, 20 * 60), (21 * 60, 22 * 60)]


def test_un_creneau_au_hasard_tient_dans_la_plage(calcul):
    pd, pf = 17 * 60, 23 * 60 + 30
    debuts = set()
    for i in range(500):
        debut, fin = calcul.creneau_au_hasard(i * 7919, pd, pf)
        assert pd <= debut <= pd + (pf - pd) // 2, "il commence dans la premiere moitie"
        assert fin <= pf, "il ne depasse jamais la plage"
        assert 20 <= fin - debut <= 120, "de 20 minutes a deux heures"
        debuts.add(debut)
    assert len(debuts) > 50, "le hasard varie"


def test_une_plage_etroite_donne_encore_un_creneau_d_au_moins_vingt_minutes(calcul):
    pd, pf = 20 * 60, 21 * 60
    for i in range(300):
        debut, fin = calcul.creneau_au_hasard(i, pd, pf)
        assert pd <= debut <= pf and fin <= pf and fin - debut >= 20


def test_le_plan_d_une_lampe_avec_historique_vient_de_son_historique(calcul):
    germe = calcul.graine("simulation", "light.salon", JOUR)
    ecart = calcul.decalage(germe)
    plan = calcul.construire_plan(JOUR, ["light.salon"], {"light.salon": [(19 * 60, 21 * 60)]}, PLAGE)
    assert plan == [{"lampe": "light.salon", "debut": 19 * 60 + ecart, "fin": 21 * 60 + ecart, "source": "historique"}]


def test_le_plan_d_une_lampe_sans_historique_est_au_hasard(calcul):
    plan = calcul.construire_plan(JOUR, ["light.salon"], {"light.salon": None}, PLAGE)
    assert len(plan) == 1 and plan[0]["source"] == "hasard"
    assert 17 * 60 <= plan[0]["debut"] and plan[0]["fin"] <= 23 * 60 + 30
    # Une lampe que le dictionnaire ne connait pas : pas d'historique non plus.
    assert calcul.construire_plan(JOUR, ["light.salon"], {}, PLAGE)[0]["source"] == "hasard"


def test_une_lampe_toujours_eteinte_ce_jour_la_reste_eteinte(calcul):
    """Un historique sans allumage n'est pas un historique absent : la lampe ne s'allume pas."""
    assert calcul.construire_plan(JOUR, ["light.salon"], {"light.salon": []}, PLAGE) == []


def test_le_meme_jour_redonne_le_meme_plan_et_un_autre_jour_un_autre(calcul):
    lampes = ["light.salon", "light.cuisine", "light.chambre"]
    histo = {h: [(19 * 60, 21 * 60)] for h in lampes}
    base = calcul.construire_plan(JOUR, lampes, histo, PLAGE)
    assert base == calcul.construire_plan(JOUR, lampes, histo, PLAGE)
    assert base == calcul.construire_plan(JOUR, list(reversed(lampes)), histo, PLAGE), "l'ordre des lampes ne compte pas"
    jours_differents = sum(calcul.construire_plan(JOUR + timedelta(days=i), lampes, histo, PLAGE) != base for i in range(1, 8))
    assert jours_differents >= 6
    hasard = {h: None for h in lampes}
    assert calcul.construire_plan(JOUR, lampes, hasard, PLAGE) == calcul.construire_plan(JOUR, lampes, hasard, PLAGE)


def test_le_plan_est_trie_et_dans_la_plage(calcul):
    lampes = ["light.l%d" % i for i in range(12)]
    plan = calcul.construire_plan(JOUR, lampes, {h: None for h in lampes}, {"debut": "18:00", "fin": "22:00"})
    assert [c["debut"] for c in plan] == sorted(c["debut"] for c in plan)
    assert all(18 * 60 <= c["debut"] < c["fin"] <= 22 * 60 for c in plan)


def test_une_entite_qui_n_est_pas_une_lampe_n_entre_pas_dans_le_plan(calcul):
    plan = calcul.construire_plan(JOUR, ["sensor.x", "light.ok", None, 5, "lock.porte"], {}, PLAGE)
    assert [c["lampe"] for c in plan] == ["light.ok"]


# ── Ce que le disque rend ───────────────────────────────────────────────────

def test_le_fichier_d_etat_se_relit(calcul):
    brut = {"plan": {"jour": "2026-12-13", "creneaux": [
        {"lampe": "light.salon", "debut": 100.0, "fin": 200.0, "source": "hasard", "etat": "en_cours", "raison": ""}]},
        "miennes": {"light.salon": {"depuis": 100.0, "jusqua": 200.0, "essais": 1}}}
    plan, miennes = calcul.lire_etat(brut)
    assert plan["jour"] == "2026-12-13" and plan["creneaux"][0]["etat"] == "en_cours"
    assert miennes == {"light.salon": {"depuis": 100.0, "jusqua": 200.0, "essais": 1}}


def test_un_fichier_abime_repart_a_vide(calcul):
    assert calcul.lire_etat(None) == (None, {})
    assert calcul.lire_etat("x") == (None, {})
    assert calcul.lire_etat({"plan": 5, "miennes": []}) == (None, {})
    plan, miennes = calcul.lire_etat({
        "plan": {"jour": "2026-12-13", "creneaux": [
            {"lampe": "sensor.x", "debut": 1, "fin": 2, "etat": "attente"},                 # pas une lampe
            {"lampe": "light.a", "debut": 5, "fin": 2, "etat": "attente"},                  # fin avant debut
            {"lampe": "light.a", "debut": 1, "fin": 2, "etat": "inconnu"},                  # etat inconnu
            {"lampe": "light.a", "debut": True, "fin": 2, "etat": "attente"},               # un booleen n'est pas une heure
            {"lampe": "light.b", "debut": 1, "fin": 2, "etat": "attente", "source": "?", "raison": 5}]},
        "miennes": {"sensor.x": {"depuis": 1, "jusqua": 2}, "light.a": {"depuis": "1", "jusqua": 2},
                    "light.b": {"depuis": 1, "jusqua": 2, "essais": -3}}})
    assert [c["lampe"] for c in plan["creneaux"]] == ["light.b"]
    assert plan["creneaux"][0]["source"] == "hasard" and plan["creneaux"][0]["raison"] == ""
    assert miennes == {"light.b": {"depuis": 1.0, "jusqua": 2.0, "essais": 0}}
