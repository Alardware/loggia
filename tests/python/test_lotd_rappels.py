"""Lot D (ADR 0406), M6 : « Me prévenir » à la fenêtre de soleil.

La fenêtre de soleil d'un conseil d'énergie se pose comme les heures creuses : une SORTE de plus, son message, nommant la
machine ou non, traduit comme les autres. Rien d'autre ne change : le serveur prévient, il ne lance rien.
"""
from __future__ import annotations

import pytest

from conftest import charger

T = 1_800_000_000.0


@pytest.fixture
def rap():
    return charger("rappels")


def test_le_soleil_est_une_sorte_de_rappel(rap):
    table = rap.poser({}, T + 3600, "soleil", "switch.lave_linge", "u1", T, "r1")
    assert table["r1"]["sorte"] == "soleil"
    # Relu du magasin, il reste : la relecture connaît la sorte.
    assert rap.normaliser(table)["r1"]["sorte"] == "soleil"


def test_une_sorte_inconnue_reste_refusee(rap):
    with pytest.raises(ValueError, match="hc, creux ou soleil"):
        rap.poser({}, T + 3600, "lune", None, "u1", T, "r2")
    assert rap.normaliser({"r3": {"quand": T, "par": "u1", "entite": None, "sorte": "lune"}}) == {}


def test_le_message_du_soleil_nomme_la_machine_et_se_traduit(rap):
    catalogue = charger("textes_catalogue")
    avec = rap.MESSAGES[rap.cle_message({"sorte": "soleil", "entite": "switch.lave_linge"}, "Lave-linge")]
    sans = rap.MESSAGES[rap.cle_message({"sorte": "soleil", "entite": None}, None)]
    assert avec == ("rappel", "{nom} : le soleil arrive sur vos panneaux")
    assert sans == ("rappel", "Le soleil arrive sur vos panneaux")
    for langue in ("en", "de", "nl", "it", "es", "pl"):
        assert avec[1] in catalogue.TEXTES[langue] and sans[1] in catalogue.TEXTES[langue]
