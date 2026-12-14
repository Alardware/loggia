"""Le bilan d'un depart, cote serveur (lot B, ADR 0402 ; C3).

`custom_components/loggia/depart_bilan.py` est le jumeau de `src/depart.js` : une fixture commune,
`tests/fixtures/depart_parite.json`, est lue par les tests des deux langues
(`tests/depart_parite.test.mjs` cote ecran). Ici, le serveur la rejoue et doit retrouver l'attendu.
"""
from __future__ import annotations

import json

import pytest

from conftest import RACINE, charger

CAS = json.loads((RACINE / "tests" / "fixtures" / "depart_parite.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("cas", CAS, ids=[c["nom"][:50] for c in CAS])
def test_le_serveur_rend_ce_que_dit_la_fixture(cas):
    bilan = charger("depart_bilan")
    rendu = bilan.restes_avant_depart(
        cas["etats"],
        plateforme=lambda haid: cas["plateformes"].get(haid),
        masque=lambda haid: haid in cas["masques"],
        voisins=lambda haid: cas["voisins"].get(haid, []),
        verrouille=cas["verrouille"])
    assert rendu == cas["attendu"]


def test_une_fixture_vide_ou_maigre_ne_prouve_rien():
    assert len(CAS) >= 6
    assert any(c["attendu"]["portails"] for c in CAS) and any(c["attendu"]["ouverts"] for c in CAS)
    assert any(c["attendu"]["serrures"] for c in CAS)


def test_rien_a_dire_quand_rien_ne_reste():
    bilan = charger("depart_bilan")
    vide = bilan.restes_avant_depart({})
    assert vide == {"portails": [], "ouverts": [], "serrures": []}
    assert bilan.reste_quelque_chose(vide) is False
    assert bilan.restes_avant_depart(None) == vide
