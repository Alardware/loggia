"""Tests de la fenetre BASCULEE (lot G, ADR 0409 ; M9) : le rappel d'une ouverture sait qu'elle est basculee.

Ce qui compte : la poignee se reconnait a ce qu'elle publie (trois mots dans ses valeurs), jamais a un nom ; le message dit la
bascule et compte depuis le geste de la POIGNEE, sans jamais remonter avant l'ouverture comptee ; sans poignee, ou poignee muette
ou qui dit « ouverte », rien ne change ; le passage de basculee a ouverte (le contact ne bouge pas) ne declenche rien de plus ;
le genre suit la classe.
"""
from __future__ import annotations

import datetime as dt

from conftest import charger
from test_ouvertures import (  # noqa: F401  (les fixtures du module voisin)
    PORTE, OUVRANT, FauxEtat, creer, echoir, evenement, executer, heure, module, ouvrir, rdv,
)

OPTIONS = ["closed", "tilted", "open"]
POIGNEE = "sensor.porte_poignee"


class EtatDate(FauxEtat):
    """Un etat qui sait depuis quand : `last_changed`, comme celui de Home Assistant."""

    def __init__(self, state, attributes=None, il_y_a_s=0.0, maintenant=1_000_000.0):
        super().__init__(state, attributes)
        self.last_changed = dt.datetime.fromtimestamp(maintenant - il_y_a_s, dt.timezone.utc)


def avec_poignee(m, etat, il_y_a_s=0.0, maintenant=1_000_000.0, options=OPTIONS, haid=PORTE):
    m.hass.states.table[POIGNEE] = EtatDate(etat, {"options": options}, il_y_a_s, maintenant)
    m._soeurs = lambda h: [POIGNEE, "binary_sensor.autre"] if h == haid else []


# ── La reconnaissance (basculee.py) ─────────────────────────────────────────

def test_la_poignee_se_reconnait_a_trois_mots_dans_ses_valeurs():
    b = charger("basculee")
    assert b.est_liste_poignee(["closed", "tilted", "open"])
    assert b.est_liste_poignee(["Fermée", "Basculée", "Ouverte"]) and b.est_liste_poignee(["Geschlossen", "Gekippt", "Offen"])
    assert b.est_liste_poignee(["zamknięte", "uchylone", "otwarte"])
    assert not b.est_liste_poignee(["open", "closed"]) and not b.est_liste_poignee(["tilted", "open"]) and not b.est_liste_poignee(None)


def test_jamais_a_un_nom_ni_sur_un_autre_domaine_ni_muette():
    b = charger("basculee")

    class E:
        def __init__(self, state, options):
            self.state, self.attributes = state, {"options": options}

    etats = {"sensor.fenetre_poignee_nom": E("x", ["a", "b"]), "select.p": E("tilted", OPTIONS), "sensor.vraie": E("tilted", OPTIONS)}
    assert b.poignee_de(["sensor.fenetre_poignee_nom", "select.p"], etats) is None
    assert b.poignee_de(["sensor.vraie"], etats) == {"id": "sensor.vraie", "bascule": True}
    assert b.poignee_de(["sensor.vraie"], {"sensor.vraie": E("open", OPTIONS)}) == {"id": "sensor.vraie", "bascule": False}
    for muet in ("unavailable", "unknown"):
        assert b.poignee_de(["sensor.vraie"], {"sensor.vraie": E(muet, OPTIONS)}) is None
    assert b.poignee_de(None, etats) is None


# ── Le rappel ────────────────────────────────────────────────────────────────

def test_basculee_le_rappel_le_dit_et_compte_depuis_la_poignee(creer, rdv, module, monkeypatch):
    horloge = [1_000_000.0]
    monkeypatch.setattr(module.time, "time", lambda: horloge[0])
    m = creer(table={PORTE: {"delai": 10}})
    ouvrir(m, classe="window", nom="Fenêtre chambre")
    # Ouverte à t, rappel à t + 10 min ; la poignée s'est rabattue 3 min avant le rappel.
    avec_poignee(m, "tilted", il_y_a_s=3 * 60, maintenant=1_000_600.0)
    horloge[0] += 600
    echoir(m, rdv)
    (module_, regle, (gabarit, args), pour, critique) = m.regles.envois[0]
    assert (module_, regle, gabarit, pour, critique) == ("ouvertures", "restee", module.MSG_RESTEE_BASCULEE, "presents", False)
    assert args == {"nom": "Fenêtre chambre", "n": 3}, "« depuis 3 min » : le geste de la poignée, pas les 10 minutes d'ouverture"


def test_la_bascule_ne_remonte_jamais_avant_l_ouverture_comptee(creer, rdv, module, monkeypatch):
    horloge = [1_000_000.0]
    monkeypatch.setattr(module.time, "time", lambda: horloge[0])
    m = creer(table={PORTE: {"delai": 10}})
    ouvrir(m, classe="window")
    # La poignée dit « basculée » depuis une heure (avant un redémarrage) : le compte reste celui de l'ouverture connue.
    avec_poignee(m, "tilted", il_y_a_s=3600, maintenant=1_000_600.0)
    horloge[0] += 600
    echoir(m, rdv)
    assert m.regles.envois[0][2][1]["n"] == 10
    assert m.regles.envois[0][2][0] == module.MSG_RESTEE_BASCULEE


def test_poignee_qui_dit_ouverte_ou_muette_ou_absente_rien_ne_change(creer, rdv, module):
    for etat in ("open", "unavailable", "unknown", "closed"):
        m = creer(table={PORTE: {"delai": 10}})
        ouvrir(m, classe="window")
        avec_poignee(m, etat)
        echoir(m, rdv)
        assert m.regles.envois[0][2][0] == module.MSG_RESTEE_OUVERTE, etat
        rdv.poses.clear()
    m = creer(table={PORTE: {"delai": 10}})
    ouvrir(m, classe="window")
    m._soeurs = lambda h: []
    echoir(m, rdv)
    assert m.regles.envois[0][2][0] == module.MSG_RESTEE_OUVERTE, "sans poignée, comme avant"


def test_un_ouvrant_sans_nom_basculee_est_basculee_au_masculin(creer, rdv, module):
    m = creer(table={OUVRANT: {"delai": 5}})
    ouvrir(m, OUVRANT, classe="opening", nom="Trappe")
    avec_poignee(m, "tilted", haid=OUVRANT)
    echoir(m, rdv)
    assert m.regles.envois[0][2][0] == module.MSG_RESTE_BASCULE


def test_passer_de_basculee_a_ouverte_ne_declenche_rien_de_plus(creer, rdv, heure):
    heure(23, 30)
    m = creer(table={PORTE: {"delai": 10, "nuit": True}})
    ouvrir(m, classe="window")
    executer(m)
    envois, poses = len(m.regles.envois), len(rdv.poses)
    avec_poignee(m, "open")
    # Le contact ne bouge pas (« on » → « on ») : la poignée seule a changé, le serveur n'est même pas réveillé pour elle.
    m._sur_ouverture(evenement(PORTE, "on", "on"))
    executer(m)
    assert (len(m.regles.envois), len(rdv.poses)) == (envois, poses)


def test_le_registre_d_entites_n_est_lu_qu_au_rappel_et_son_absence_ne_casse_rien(creer, module):
    m = creer(table={PORTE: {"delai": 10}})
    # Hors Home Assistant (les tests), le registre est absent : aucune poignée, aucune erreur.
    assert module.LoggiaOuvertures._soeurs(m, PORTE) == []
    assert m._bascule_depuis(PORTE, 1.0) is None


def test_les_deux_phrases_du_telephone_sont_declarees_et_traduites():
    import json
    import pathlib
    racine = pathlib.Path(__file__).resolve().parents[2]
    serveur = (racine / "scripts" / "textes_serveur.mjs").read_text(encoding="utf-8")
    cat = (racine / "custom_components" / "loggia" / "textes_catalogue.py").read_text(encoding="utf-8")
    module = charger("ouvertures")
    for phrase in (module.MSG_RESTEE_BASCULEE, module.MSG_RESTE_BASCULE):
        assert json.dumps(phrase, ensure_ascii=False)[1:-1] in cat and "'" + phrase + "'" in serveur, phrase
