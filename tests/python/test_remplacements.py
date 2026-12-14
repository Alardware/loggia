"""Lot J (ADR 0412, K18) : le carnet des remplacements.

Les regles tenues ici, une par defaut qu'on veut empecher :
  * le carnet garde trois cents lignes au plus, les plus anciennes partent d'abord ;
  * une ligne dit la piece, son nom, la date et si le compteur a ete remis a zero depuis Loggia - jamais qui l'a fait ;
  * seul un capteur ou un nombre de la maison se note, avec un nom d'une ligne et un oui / non ;
  * un compte ne lit ni ne note une piece que Home Assistant lui cache ;
  * rien n'est commande : le carnet ne parle qu'au magasin ;
  * le carnet ne sort ni par la lecture de la configuration, ni par une copie des versions.
"""
from __future__ import annotations

import asyncio
import os
import types

import pytest

if os.environ.get("CI"):
    import voluptuous as vol
else:
    vol = pytest.importorskip("voluptuous")

from conftest import charger  # noqa: E402
from doublures_ha import poser_websocket_api  # noqa: E402

poser_websocket_api(vol)
R = charger("remplacements")


def lancer(coro):
    return asyncio.run(coro)


# ── Le carnet, sans Home Assistant ──────────────────────────────────────────

def test_une_ligne_dit_la_piece_son_nom_la_date_et_la_remise_et_rien_d_autre():
    lignes = R.ajouter([], "sensor.filtre", "Filtre", True, 1000)
    assert lignes == [{"t": 1000.0, "piece": "sensor.filtre", "nom": "Filtre", "remise": True}]


def test_le_carnet_garde_trois_cents_lignes_les_plus_recentes():
    lignes = []
    for i in range(305):
        lignes = R.ajouter(lignes, "sensor.filtre", "Filtre", False, 1000 + i)
    assert len(lignes) == R.MAX_LIGNES == 300
    assert lignes[0]["t"] == 1005 and lignes[-1]["t"] == 1304


def test_la_relecture_ecarte_ce_qui_est_abime_et_garde_le_reste_dans_l_ordre():
    brut = [
        {"t": 30, "piece": "sensor.b", "nom": "B", "remise": True},
        {"t": 10, "piece": "sensor.a", "nom": "A", "remise": "oui"},
        {"t": 20, "piece": "light.salon", "nom": "Pas une piece", "remise": False},
        {"t": -1, "piece": "sensor.c", "nom": "C", "remise": False},
        {"t": True, "piece": "sensor.c", "nom": "C", "remise": False},
        {"t": 40, "piece": "sensor.d", "nom": "", "remise": False},
        "texte",
    ]
    lu = R.lire(brut)
    assert [(x["piece"], x["remise"]) for x in lu] == [("sensor.a", False), ("sensor.b", True)]
    assert R.lire(None) == [] and R.lire({"t": 1}) == []


@pytest.mark.parametrize("piece,nom,remise", [
    ("light.salon", "Filtre", True),        # pas un capteur ni un nombre
    ("sensor.filtre", "", True),            # sans nom
    ("sensor.filtre", "a" * 61, True),      # trop long
    ("sensor.filtre", "Filtre", "oui"),     # pas un oui / non
    (None, "Filtre", True),
])
def test_ce_qui_n_est_pas_une_piece_un_nom_ou_un_oui_non_se_refuse(piece, nom, remise):
    with pytest.raises(ValueError):
        R.ajouter([], piece, nom, remise, 1)


def test_un_retour_a_la_ligne_se_range_en_espace():
    assert R.ajouter([], "sensor.filtre", "deux\nlignes", True, 1)[0]["nom"] == "deux lignes"


def test_un_nom_avec_un_caractere_de_controle_se_refuse():
    with pytest.raises(ValueError):
        R.ajouter([], "sensor.filtre", "Fil\x00tre", True, 1)


def test_la_vue_donne_la_plus_recente_d_abord_et_ne_garde_que_les_pieces_demandees():
    lignes = R.ajouter(R.ajouter(R.ajouter([], "sensor.a", "A", True, 1), "sensor.b", "B", False, 2), "sensor.a", "A", False, 3)
    assert [x["t"] for x in R.vue(lignes)["lignes"]] == [3, 2, 1]
    assert [x["t"] for x in R.vue(lignes, ["sensor.a"])["lignes"]] == [3, 1]
    assert R.vue(lignes, ["sensor.zzz"]) == {"lignes": []}
    # Une liste de pieces mal formee ne rend pas tout : elle ne retient que les pieces valides.
    assert R.vue(lignes, ["pas-une-piece"]) == {"lignes": []}


def test_la_vue_ecarte_les_pieces_que_le_compte_ne_lit_pas():
    lignes = R.ajouter(R.ajouter([], "sensor.a", "A", True, 1), "sensor.b", "B", True, 2)
    assert [x["piece"] for x in R.vue(lignes, None, lambda h: h == "sensor.b")["lignes"]] == ["sensor.b"]


# ── Les commandes, executees comme Home Assistant les execute ───────────────

class Hass:
    def __init__(self):
        self.commandes = {}
        self.data = {}
        self.states = types.SimpleNamespace(get=lambda h: {"sensor.filtre": object(), "sensor.brosse": object(), "sensor.cache": object(), "light.salon": object()}.get(h))
        self.appels = []

    async def async_add_executor_job(self, f, *a):
        return f(*a)


class Connexion:
    def __init__(self, uid="u-lea", admin=False, interdites=()):
        perms = types.SimpleNamespace(check_entity=lambda haid, _p: haid not in interdites) if interdites else None
        self.user = types.SimpleNamespace(id=uid, name="Nom visible", is_admin=admin, is_owner=False, permissions=perms)
        self.resultats, self.erreurs = [], []

    def send_result(self, mid, resultat=None):
        self.resultats.append((mid, resultat))

    def send_error(self, mid, code, message):
        self.erreurs.append((mid, code, message))


async def envoyer(hass, cx, message):
    commande = hass.commandes[message["type"]]
    try:
        msg = commande._ws_schema(message)
    except vol.Invalid as err:
        cx.send_error(message["id"], "invalid_format", str(err))
        return
    retour = commande(hass, cx, msg)
    if asyncio.iscoroutine(retour):
        await retour


@pytest.fixture
def banc(creer_store):
    module = charger("websocket_api")
    magasin = creer_store({"users": {}, "migrated": True, "shared": {}})
    hass = Hass()
    module.async_register(hass, magasin, lambda nom: None)
    return types.SimpleNamespace(hass=hass, store=magasin)


def noter(banc, cx, **champs):
    lancer(envoyer(banc.hass, cx, {"id": 7, "type": "loggia/remplacements/noter", **champs}))


def test_noter_range_la_ligne_au_serveur_et_rend_celles_de_la_piece(banc):
    cx = Connexion()
    noter(banc, cx, piece="sensor.filtre", nom="Filtre", remise=True)
    assert cx.erreurs == []
    (mid, rep), = cx.resultats
    assert [(x["piece"], x["nom"], x["remise"]) for x in rep["lignes"]] == [("sensor.filtre", "Filtre", True)]
    assert set(rep["lignes"][0]) == {"t", "piece", "nom", "remise"}, "ni auteur, ni compte"
    rangee = lancer(banc.store.async_get_shared(R.CLE, None))
    assert len(rangee) == 1 and rangee[0]["piece"] == "sensor.filtre"
    # Un autre compte lit la meme chose.
    autre = Connexion(uid="u-papa")
    lancer(envoyer(banc.hass, autre, {"id": 8, "type": "loggia/remplacements/etat"}))
    assert [x["nom"] for x in autre.resultats[0][1]["lignes"]] == ["Filtre"]


def test_noter_sans_bouton_se_range_avec_remise_fausse(banc):
    cx = Connexion()
    noter(banc, cx, piece="sensor.brosse", nom="Brosse", remise=False)
    assert cx.resultats[0][1]["lignes"][0]["remise"] is False


def test_une_piece_inconnue_ou_qui_n_est_pas_un_capteur_se_refuse_sans_rien_ecrire(banc):
    # « light.salon » existe dans Home Assistant : c'est le motif de la pièce qui le refuse, pas son absence.
    for piece in ("sensor.absent", "light.salon", "sensor.filtre; drop"):
        cx = Connexion()
        noter(banc, cx, piece=piece, nom="X", remise=True)
        assert cx.resultats == [] and [e[1] for e in cx.erreurs] == ["invalid_format"], piece
    assert lancer(banc.store.async_get_shared(R.CLE, None)) is None


def test_un_compte_restreint_ne_note_ni_ne_lit_une_piece_cachee(banc):
    noter(banc, Connexion(uid="u-papa"), piece="sensor.cache", nom="Secret", remise=True)
    restreint = Connexion(interdites=("sensor.cache",))
    noter(banc, restreint, piece="sensor.cache", nom="Secret", remise=True)
    assert restreint.resultats == [] and [e[1] for e in restreint.erreurs] == ["unauthorized"]
    lancer(envoyer(banc.hass, restreint, {"id": 9, "type": "loggia/remplacements/etat"}))
    assert restreint.resultats == [(9, {"lignes": []})]


def test_un_nom_trop_long_ou_une_remise_qui_n_est_pas_un_booleen_se_refuse(banc):
    cx = Connexion()
    noter(banc, cx, piece="sensor.filtre", nom="a" * 61, remise=True)
    noter(banc, cx, piece="sensor.filtre", nom="Filtre", remise="oui")
    assert cx.resultats == [] and len(cx.erreurs) == 2
    assert lancer(banc.store.async_get_shared(R.CLE, None)) is None


def test_la_commande_ne_commande_aucun_appareil():
    src = (R.__file__ and open(R.__file__, encoding="utf-8").read())
    assert "async_call" not in src and "services" not in src, "le carnet ne parle qu'au magasin"


def test_le_carnet_ne_sort_pas_par_la_configuration_ni_par_les_versions():
    assert R.CLE in charger("store").HORS_LECTURE
    assert R.CLE in charger("versions").GARDEES_AU_RETOUR
