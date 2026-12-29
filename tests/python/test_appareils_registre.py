"""Les appareils du registre, dans toutes les versions de Home Assistant (28/12, ADR 0436).

Depuis 2026.9, `device_registry.devices` se parcourt et rend des appareils ;
s'en servir comme d'un dictionnaire est deprecie (fin en 2027.9), et chaque acces
fige la boucle quelques millisecondes. Avant, il etait un dictionnaire. Les deux
formes doivent donner la meme maison.
"""
from __future__ import annotations

import re
import types
from collections import UserDict
from pathlib import Path

import pytest

from conftest import VueAppareils, charger

MAISON = {i: types.SimpleNamespace(id=i, name=n) for i, n in (("d2", "Lampe"), ("d1", "Prise"), ("d3", "Volet"))}
COMPOSANT = Path(__file__).resolve().parents[2] / "custom_components" / "loggia"


@pytest.mark.parametrize("forme", [dict, UserDict, VueAppareils], ids=["dict", "avant 2026.9", "depuis 2026.9"])
def test_les_deux_formes_du_registre_donnent_la_meme_maison(forme):
    lire = charger("appareils_registre").appareils_par_id
    lus = lire(types.SimpleNamespace(devices=forme(MAISON)))
    assert type(lus) is dict and lus == MAISON and list(lus) == ["d2", "d1", "d3"]
    assert lire(types.SimpleNamespace(devices=forme({}))) == {}


def test_c_est_une_copie_que_le_registre_ne_partage_pas():
    source = dict(MAISON)
    charger("appareils_registre").appareils_par_id(types.SimpleNamespace(devices=source)).clear()
    assert source == MAISON


def test_personne_d_autre_ne_lit_le_registre_des_appareils():
    """Un acces de plus ailleurs marcherait aujourd'hui, en figeant Home Assistant,
    et casserait en 2027.9. Un seul appareil : `registre.async_get(identifiant)`."""
    fautifs = [f"{f.name}:{n}" for f in sorted(COMPOSANT.glob("*.py")) if f.name != "appareils_registre.py"
               for n, ligne in enumerate(f.read_text(encoding="utf-8").splitlines(), 1)
               if re.search(r"\.(devices|child_devices|deleted_devices)\b", ligne)]
    assert fautifs == []
