"""Lot H (ADR 0410), S2 : un emplacement de sauvegarde qui ne reçoit plus de copie.

Ce qui est verrouillé ici :
  * `lieux_a_signaler` (pur) : la copie d'une sauvegarde qui n'est pas partie se dit tout de suite ; un emplacement qui ne
    répond pas ne se dit qu'au SECOND passage de suite ; un champ absent ou illisible ne dit rien ;
  * la veille : UNE fois par emplacement, aux administrateurs, la clé posée seulement si l'envoi est parti, réarmée quand
    l'emplacement va mieux, jamais par une lecture impossible ; coupée avec la sauvegarde ; simulée en observation ;
  * le préfixe est gardé au redémarrage.

Aucun appel à Home Assistant : des doublures, et un `prevenir` qui note ses appels.
"""
from __future__ import annotations

import importlib.util
import pathlib
import sys

import pytest

from test_chantier_2011_lot4 import ecouter, lancer  # noqa: F401  (aides réutilisées)
from test_veilles import creer, module, regles_module  # noqa: F401  (fixtures réutilisées)

_CHEMIN = pathlib.Path(__file__).resolve().parents[2] / "custom_components" / "loggia" / "sauvegarde_lieux.py"
_spec = importlib.util.spec_from_file_location("loggia_sauvegarde_lieux_test", _CHEMIN)
L = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = L
_spec.loader.exec_module(L)

NUAGE = "cloud.cloud"
LOCAL = "hassio.local"


def info(agents=(LOCAL, NUAGE), echecs=(), erreurs=None, date="2026-12-14T03:00:00+00:00", noms=None):
    return {"agent_errors": erreurs if erreurs is not None else {},
            "backups": [{"backup_id": "b1", "date": date, "agents": {a: {} for a in agents}, "failed_agent_ids": list(echecs)}],
            "noms": noms or {}}


# ── la règle, en fonction pure ──────────────────────────────────────────────

def test_une_copie_partie_partout_ne_dit_rien():
    assert L.lieux_a_signaler(info()) == ({}, frozenset())


def test_une_copie_qui_n_est_pas_partie_se_dit_tout_de_suite():
    a_dire, vus = L.lieux_a_signaler(info(agents=(LOCAL,), echecs=(NUAGE,)))
    assert a_dire == {NUAGE: "Nabu Casa"}
    assert vus == frozenset()


def test_un_echec_suivi_d_une_arrivee_n_est_pas_un_echec():
    assert L.lieux_a_signaler(info(agents=(LOCAL, NUAGE), echecs=(NUAGE,)))[0] == {}


def test_seule_la_plus_recente_compte():
    anciennes = {"agent_errors": {}, "noms": {}, "backups": [
        {"backup_id": "vieille", "date": "2026-12-01T03:00:00+00:00", "agents": {LOCAL: {}}, "failed_agent_ids": [NUAGE]},
        {"backup_id": "neuve", "date": "2026-12-14T03:00:00+00:00", "agents": {LOCAL: {}, NUAGE: {}}, "failed_agent_ids": []}]}
    assert L.lieux_a_signaler(anciennes)[0] == {}


def test_un_emplacement_muet_ne_se_dit_qu_au_second_passage():
    muet = info(erreurs={NUAGE: "Timeout"})
    a_dire, vus = L.lieux_a_signaler(muet, frozenset())
    assert a_dire == {} and vus == frozenset({NUAGE}), "le premier passage note, ne dit rien"
    a_dire, vus = L.lieux_a_signaler(muet, vus)
    assert a_dire == {NUAGE: "Nabu Casa"}


def test_un_emplacement_qui_repond_de_nouveau_sort_des_vus():
    _, vus = L.lieux_a_signaler(info(), frozenset({NUAGE}))
    assert vus == frozenset()


@pytest.mark.parametrize("brut", [None, 3, "x", [], {"backups": "non"}, {"backups": [None, 4, {"date": "pas une date"}]}, {"agent_errors": 5}])
def test_une_description_illisible_ne_dit_rien(brut):
    assert L.lieux_a_signaler(brut, frozenset({NUAGE}))[0] == {}


def test_les_erreurs_se_lisent_en_dictionnaire_en_liste_ou_en_liste_d_objets():
    for forme in ({NUAGE: "x"}, [NUAGE], [{"agent_id": NUAGE}]):
        assert L.lieux_a_signaler(info(erreurs=forme), frozenset({NUAGE}))[0] == {NUAGE: "Nabu Casa"}


def test_le_nom_vient_de_home_assistant_sinon_de_la_fin_de_l_identifiant():
    assert L.nom_lieu("backup.nas_salon", {"backup.nas_salon": "NAS du salon"}) == "NAS du salon"
    assert L.nom_lieu("backup.nas_salon") == "nas_salon"
    assert L.nom_lieu("cloud.cloud", {"cloud.cloud": "autre"}) == "Nabu Casa"


# ── la veille ───────────────────────────────────────────────────────────────

def lire_info(v, contenu):
    async def _lire():
        return contenu["info"]
    v._lire_sauvegardes = _lire


def test_la_copie_manquante_part_une_fois_aux_administrateurs(creer):
    v = creer({})
    appels = ecouter(v)
    contenu = {"info": info(agents=(LOCAL,), echecs=(NUAGE,))}
    lire_info(v, contenu)
    for _ in range(3):
        lancer(v._async_sauvegarde_lieux())
    assert len(appels) == 1, "une seule fois"
    module_, regle, message, kw = appels[0]
    assert (module_, regle) == ("veilles", "sauvegarde-lieu")
    assert message == ("La sauvegarde n’est pas partie vers {lieu}", {"lieu": "Nabu Casa"})
    assert kw["pour"] == "admins" and kw["simuler"] is False
    assert v.signales == {"sauvegarde-lieu:" + NUAGE}
    assert v._depot.contenu["signales"] == ["sauvegarde-lieu:" + NUAGE], "gardée sur le disque"


def test_l_emplacement_qui_va_mieux_rearme_et_un_nouvel_echec_se_redit(creer):
    v = creer({})
    appels = ecouter(v)
    contenu = {"info": info(agents=(LOCAL,), echecs=(NUAGE,))}
    lire_info(v, contenu)
    lancer(v._async_sauvegarde_lieux())
    contenu["info"] = info()
    lancer(v._async_sauvegarde_lieux())
    assert v.signales == set(), "réarmée"
    contenu["info"] = info(agents=(LOCAL,), echecs=(NUAGE,), date="2026-12-15T03:00:00+00:00")
    lancer(v._async_sauvegarde_lieux())
    assert len(appels) == 2


def test_un_envoi_qui_n_est_pas_parti_ne_pose_pas_la_cle(creer):
    v = creer({})
    appels = ecouter(v, parti=False)
    lire_info(v, {"info": info(agents=(LOCAL,), echecs=(NUAGE,))})
    lancer(v._async_sauvegarde_lieux())
    assert v.signales == set()
    appels.reponse["oui"] = True
    lancer(v._async_sauvegarde_lieux())
    assert len(appels) == 2, "retenté au passage suivant"
    assert v.signales == {"sauvegarde-lieu:" + NUAGE}


def test_un_emplacement_muet_ne_previent_qu_au_second_passage_de_la_veille(creer):
    v = creer({})
    appels = ecouter(v)
    lire_info(v, {"info": info(erreurs={NUAGE: "Timeout"})})
    lancer(v._async_sauvegarde_lieux())
    assert appels == [], "un nuage injoignable une heure n'est pas une panne"
    lancer(v._async_sauvegarde_lieux())
    assert len(appels) == 1


def test_une_lecture_impossible_ne_dit_ni_ne_rearme(creer):
    v = creer({})
    appels = ecouter(v)
    v.signales = {"sauvegarde-lieu:" + NUAGE}
    lire_info(v, {"info": None})
    lancer(v._async_sauvegarde_lieux())
    assert appels == [] and v.signales == {"sauvegarde-lieu:" + NUAGE}


def test_la_lecture_sans_composant_de_sauvegarde_rend_none(creer):
    v = creer({})
    assert lancer(v._lire_sauvegardes()) is None, "pas de gestionnaire ici : rien à dire"


def test_la_sauvegarde_se_coupe_dans_la_configuration(creer):
    v = creer({"sauvegarde": {"actif": False}})
    appels = ecouter(v)
    lire_info(v, {"info": info(agents=(LOCAL,), echecs=(NUAGE,))})
    lancer(v._async_sauvegarde_lieux())
    assert appels == []


def test_en_observation_l_emplacement_se_simule(creer):
    v = creer({"simulation": {"actif": True}})
    appels = ecouter(v)
    lire_info(v, {"info": info(agents=(LOCAL,), echecs=(NUAGE,))})
    lancer(v._async_sauvegarde_lieux())
    assert appels and appels[0][3]["simuler"] is True


def test_le_prefixe_est_garde_au_redemarrage_et_le_passage_horaire_le_juge(module):
    assert "sauvegarde-lieu:" in module.PREFIXES_SIGNALES
    import inspect
    assert "_async_sauvegarde_lieux" in inspect.getsource(module.LoggiaVeilles._async_horaire)
