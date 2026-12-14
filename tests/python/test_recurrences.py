"""Tests des taches qui reviennent (ADR 0401, M15).

Ce qui compte : l'echeance suivante (fin de mois, annees bissextiles), la remise
a faire d'une tache FAITE sans jamais boucler sur sa propre mise a jour, la
frequence qui part avec la tache retiree de HA, et qu'aucune commande ne touche
un appareil — le module ne parle qu'au service `todo`.
"""
from __future__ import annotations

import asyncio
from datetime import date

import pytest

from conftest import charger


def lancer(coro):
    return asyncio.run(coro)


@pytest.fixture
def rec():
    return charger("recurrences")


# ── Le calcul de l'echeance ─────────────────────────────────────────────────

@pytest.mark.parametrize("depart,n,unite,attendu", [
    (date(2027, 1, 31), 1, "mois", date(2027, 2, 28)),          # fin de mois ramenee au dernier jour
    (date(2028, 1, 31), 1, "mois", date(2028, 2, 29)),          # annee bissextile
    (date(2027, 2, 28), 1, "mois", date(2027, 3, 28)),          # on ne remonte pas a la fin du mois
    (date(2026, 12, 31), 2, "mois", date(2027, 2, 28)),         # le passage d'annee
    (date(2026, 11, 30), 3, "mois", date(2027, 2, 28)),
    (date(2028, 2, 29), 1, "ans", date(2029, 2, 28)),           # 29 fevrier + 1 an
    (date(2028, 2, 29), 4, "ans", date(2032, 2, 29)),           # ... et 4 ans
    (date(2026, 8, 31), 6, "mois", date(2027, 2, 28)),
    (date(2026, 12, 13), 14, "jours", date(2026, 12, 27)),
    (date(2026, 12, 25), 2, "semaines", date(2027, 1, 8)),
    (date(2026, 12, 13), 12, "mois", date(2027, 12, 13)),
])
def test_echeance_suivante(rec, depart, n, unite, attendu):
    assert rec.ajouter(depart, n, unite) == attendu
    assert rec.echeance_suivante(depart, {"n": n, "unite": unite}) == attendu


def test_une_unite_inconnue_est_refusee(rec):
    with pytest.raises(ValueError):
        rec.ajouter(date(2026, 1, 1), 1, "siecles")


def test_la_frequence_est_bornee(rec):
    assert rec.regle_valide(1, "mois") and rec.regle_valide(120, "ans")
    for n, u in [(0, "mois"), (121, "mois"), (True, "mois"), (1.5, "mois"), ("2", "mois"), (2, "lustres")]:
        assert not rec.regle_valide(n, u), (n, u)


# ── La table ────────────────────────────────────────────────────────────────

def test_normaliser_ecarte_le_illisible(rec):
    brut = {"todo.maison": {"u1": {"n": 2, "unite": "mois"}, "u2": {"n": 0, "unite": "mois"}, "": {"n": 1, "unite": "ans"}},
            "switch.x": {"u": {"n": 1, "unite": "mois"}}, "todo.vide": {}, "todo.mal": 3}
    assert rec.normaliser(brut) == {"todo.maison": {"u1": {"n": 2, "unite": "mois"}}}
    assert rec.normaliser(None) == {} and rec.normaliser([]) == {}


def test_poser_et_retirer_ne_modifient_pas_la_table_d_origine(rec):
    t0 = {}
    t1 = rec.poser(t0, "todo.maison", "u1", 6, "mois")
    assert t0 == {} and t1 == {"todo.maison": {"u1": {"n": 6, "unite": "mois"}}}
    t2 = rec.retirer(t1, "todo.maison", "u1")
    assert t2 == {} and t1["todo.maison"]["u1"]["n"] == 6
    with pytest.raises(ValueError):
        rec.poser(t0, "switch.x", "u1", 1, "mois")


def test_le_plafond_de_taches_qui_reviennent(rec):
    t = {}
    for i in range(rec.MAX_REGLES):
        t = rec.poser(t, "todo.maison", "u%d" % i, 1, "mois")
    with pytest.raises(ValueError):
        rec.poser(t, "todo.maison", "de-trop", 1, "mois")
    # Une frequence qu'on CHANGE ne compte pas deux fois.
    assert rec.poser(t, "todo.maison", "u0", 2, "mois")["todo.maison"]["u0"]["n"] == 2


def test_une_tache_retiree_de_ha_perd_sa_frequence(rec):
    t = {"todo.maison": {"u1": {"n": 1, "unite": "mois"}, "u2": {"n": 2, "unite": "mois"}}}
    assert rec.elaguer(t, "todo.maison", {"u2"}) == {"todo.maison": {"u2": {"n": 2, "unite": "mois"}}}
    assert rec.elaguer(t, "todo.maison", set()) == {}


def test_les_droits_d_une_liste(rec):
    assert rec.peut_reprogrammer(4 | 16) and not rec.peut_reprogrammer(4) and not rec.peut_reprogrammer(16)
    assert not rec.peut_reprogrammer(None) and not rec.peut_reprogrammer("x")
    assert rec.peut_creer(1 | 4 | 16) and not rec.peut_creer(4 | 16)


def test_a_relancer_ne_prend_que_le_fait_avec_frequence(rec):
    items = [{"uid": "a", "status": "completed"}, {"uid": "b", "status": "needs_action"}, {"uid": "c", "status": "completed"},
             {"uid": "a2", "status": "completed"}, "n'importe quoi"]
    regles = {"a": {"n": 1, "unite": "mois"}, "b": {"n": 1, "unite": "mois"}}
    assert rec.a_relancer(items, regles, date(2026, 12, 13)) == [("a", date(2027, 1, 13))]


# ── Le module, avec une liste de taches simulee ─────────────────────────────

class FauxEtat:
    def __init__(self, features):
        self.attributes = {"supported_features": features}


class FauxServices:
    def __init__(self, liste):
        self.liste = liste
        self.appels = []

    async def async_call(self, domaine, service, data, blocking=False, return_response=False):
        self.appels.append((domaine, service, dict(data)))
        L = self.liste
        if service == "get_items":
            if L.panne:
                raise RuntimeError("liste muette")
            return {data["entity_id"]: {"items": [dict(i) for i in L.items]}}
        if service == "update_item":
            for it in L.items:
                if it["uid"] == data["item"]:
                    it["status"] = data["status"]
                    it["due"] = data["due_date"]
        if service == "add_item":
            L.items.append({"uid": "n%d" % (len(L.items) + 1), "summary": data["item"], "status": "needs_action",
                            "due": data.get("due_date")})
        L.surchanges += 1
        return None


class FauxListe:
    def __init__(self, items, features=1 | 4 | 16):
        self.items = items
        self.features = features
        self.panne = False
        self.surchanges = 0


class FauxHass:
    def __init__(self, liste, nom="todo.maison"):
        self.liste = liste
        self.services = FauxServices(liste)
        self._nom = nom

        class Etats:
            def get(_s, haid):
                return FauxEtat(liste.features) if haid == nom else None
        self.states = Etats()
        self.taches = []

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro


class FauxMagasin:
    def __init__(self):
        self.ecrit = []

    async def async_set_shared(self, cle, valeur):
        self.ecrit.append((cle, valeur))


@pytest.fixture
def fabrique(rec):
    def faire(items, table, features=1 | 4 | 16, aujourdhui=date(2026, 12, 13)):
        liste = FauxListe(items, features)
        m = rec.LoggiaRecurrences.__new__(rec.LoggiaRecurrences)
        m.hass = FauxHass(liste)
        m.store = FauxMagasin()
        m.table = table
        m._en_cours = set()
        m._rejouer = set()
        m._aujourdhui = lambda: aujourdhui
        return m, liste
    return faire


REGLE = {"todo.maison": {"u1": {"n": 2, "unite": "mois"}}}


def maj(liste):
    return [a for a in liste_appels(liste) if a[1] == "update_item"]


def liste_appels(liste):
    return liste.appels


def test_une_tache_faite_revient_avec_son_echeance(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "Detartrer", "status": "completed", "due": "2026-12-01"}],
                        {k: dict(v) for k, v in REGLE.items()})
    liste.appels = m.hass.services.appels
    lancer(m._async_traiter("todo.maison"))
    ups = [a for a in m.hass.services.appels if a[1] == "update_item"]
    assert ups == [("todo", "update_item", {"entity_id": "todo.maison", "item": "u1", "status": "needs_action", "due_date": "2027-02-13"})]
    assert liste.items[0]["status"] == "needs_action"


def test_la_mise_a_jour_ne_boucle_pas_sur_elle_meme(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "completed", "due": None}], {k: dict(v) for k, v in REGLE.items()})
    lancer(m._async_traiter("todo.maison"))
    # Les evenements que sa propre mise a jour provoque : autant qu'on veut, aucune ecriture de plus.
    for _ in range(5):
        lancer(m._async_traiter("todo.maison"))
    assert len([a for a in m.hass.services.appels if a[1] == "update_item"]) == 1


def test_une_passe_a_la_fois_et_une_seule_de_plus(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "needs_action", "due": None}], {k: dict(v) for k, v in REGLE.items()})
    passes = []
    original = m._async_une_passe

    async def une(liste_id):
        passes.append(liste_id)
        if len(passes) == 1:
            # Pendant la passe, trois evenements arrivent : ils ne demandent qu'UNE passe de plus.
            for _ in range(3):
                await m._async_traiter(liste_id)
        await original(liste_id)

    m._async_une_passe = une
    lancer(m._async_traiter("todo.maison"))
    assert len(passes) == 2
    assert not m._en_cours and not m._rejouer


def test_une_tache_non_faite_ne_bouge_pas(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "needs_action", "due": "2027-01-01"}], {k: dict(v) for k, v in REGLE.items()})
    lancer(m._async_traiter("todo.maison"))
    assert [a for a in m.hass.services.appels if a[1] != "get_items"] == []
    assert m.store.ecrit == []


def test_une_tache_retiree_de_ha_perd_sa_frequence_au_serveur(fabrique):
    m, liste = fabrique([{"uid": "autre", "summary": "X", "status": "needs_action", "due": None}], {k: dict(v) for k, v in REGLE.items()})
    lancer(m._async_traiter("todo.maison"))
    assert m.table == {}
    assert m.store.ecrit[-1] == ("loggia_recurrences", {})


def test_une_liste_muette_ne_perd_rien(fabrique):
    m, liste = fabrique([], {k: dict(v) for k, v in REGLE.items()})
    liste.panne = True
    lancer(m._async_traiter("todo.maison"))
    assert m.table == REGLE and m.store.ecrit == [], "pas de reponse : on ne conclut pas que la tache a disparu"


def test_une_liste_en_lecture_seule_n_est_pas_touchee(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "completed", "due": None}], {k: dict(v) for k, v in REGLE.items()}, features=0)
    lancer(m._async_traiter("todo.maison"))
    assert [a for a in m.hass.services.appels if a[1] == "update_item"] == []


def test_creer_une_tache_qui_revient(fabrique):
    m, liste = fabrique([{"uid": "u0", "summary": "Vieille", "status": "needs_action", "due": None}], {})
    etat = lancer(m.async_creer("todo.maison", "  Tester les detecteurs ", 6, "mois"))
    assert etat == {"regles": {"todo.maison": {"n2": {"n": 6, "unite": "mois"}}}}
    ajout = [a for a in m.hass.services.appels if a[1] == "add_item"][0]
    assert ajout[2] == {"entity_id": "todo.maison", "item": "Tester les detecteurs", "due_date": "2027-06-13"}
    assert m.store.ecrit[-1][0] == "loggia_recurrences"


def test_creer_refuse_ce_qui_ne_peut_pas_revenir(fabrique):
    m, _ = fabrique([], {}, features=1)
    with pytest.raises(ValueError):
        lancer(m.async_creer("todo.maison", "X", 1, "mois"))
    m2, _ = fabrique([], {})
    with pytest.raises(PermissionError):
        lancer(m2.async_creer("todo.maison", "X", 1, "mois", controle=lambda _e: False))
    for mauvais in [("switch.lampe", "X", 1, "mois"), ("todo.maison", "", 1, "mois"), ("todo.maison", "X", 0, "mois"), ("todo.maison", "X", 1, "lustres")]:
        with pytest.raises(ValueError):
            lancer(m2.async_creer(*mauvais))
    assert [a for a in m2.hass.services.appels if a[1] == "add_item"] == []


def test_retirer_oublie_la_frequence_sans_toucher_la_tache(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "needs_action", "due": None}], {k: dict(v) for k, v in REGLE.items()})
    etat = lancer(m.async_retirer("todo.maison", "u1"))
    assert etat == {"regles": {}}
    assert [a for a in m.hass.services.appels if a[1] not in ("get_items",)] == []
    with pytest.raises(PermissionError):
        lancer(m.async_retirer("todo.maison", "u1", controle=lambda _e: False))


def test_aucune_commande_ne_touche_un_appareil(fabrique):
    m, liste = fabrique([{"uid": "u1", "summary": "D", "status": "completed", "due": None}], {k: dict(v) for k, v in REGLE.items()})
    lancer(m._async_traiter("todo.maison"))
    lancer(m.async_creer("todo.maison", "Autre", 1, "mois"))
    assert {a[0] for a in m.hass.services.appels} == {"todo"}
