"""Rapidite sur appareils lents, lot serveur (10/12, ADR 0395).

Home Assistant servait les 2 Mo du frontend de Loggia sans compression et sans
duree de cache : 13,7 s avant l'Accueil sur un telephone lent simule (Slow 4G,
processeur divise par quatre), 7,0 s une fois compresse. Trois gestes :

- les fichiers a nom unique de `assets/` recoivent leur `.gz` au demarrage du
  composant (`panel._compresser_assets`), que le serveur de fichiers d'aiohttp
  sert de lui-meme a qui accepte gzip ;
- `assets/` est servi avec un cache de 31 jours, le reste sans ;
- les fichiers a nom fixe partent du pack avec leur `.gz` (regle 6 de
  `scripts/pack_frontend.py`, testee dans test_pack_frontend.py).

Le piege commun : aiohttp ne compare pas les dates d'un fichier et de son `.gz`.
Un `.gz` qui ne dit plus sa source servirait l'ancien contenu.
"""
from __future__ import annotations

import asyncio
import gzip
import logging
import os
import sys
import types
from pathlib import Path

import pytest

sys.path.insert(0, os.path.dirname(__file__))
try:
    import voluptuous as vol
except ImportError:  # pragma: no cover
    pytest.skip("voluptuous absent", allow_module_level=True)

from conftest import charger  # noqa: E402
from doublures_ha import poser_demarrage, poser_websocket_api  # noqa: E402

poser_websocket_api(vol)
poser_demarrage()

panel = charger("panel")

GROS = b"export const a=1;" * 400  # 6,8 Ko : au-dessus du seuil


def poser(dossier: Path, fichiers: dict[str, bytes]) -> None:
    dossier.mkdir(parents=True, exist_ok=True)
    for nom, octets in fichiers.items():
        (dossier / nom).write_bytes(octets)


def test_seuls_les_noms_uniques_assez_gros_recoivent_leur_gz(tmp_path):
    poser(tmp_path, {
        "boot-AbCd_f12.js": GROS,
        "index-AbCd-f12.css": b".a{color:red}" * 200,
        "neige-AbCdEf12.svg": b"<svg>" + b"<g/>" * 400 + b"</svg>",
        "petit-AbCdEf12.js": b"export const b=2;",   # sous le seuil
        "photo-AbCdEf12.webp": GROS,                   # deja compresse
        "sans-empreinte.js": GROS,                     # nom fixe : jamais ici
    })

    assert panel._compresser_assets(tmp_path) == 3

    for nom in ("boot-AbCd_f12.js", "index-AbCd-f12.css", "neige-AbCdEf12.svg"):
        assert gzip.decompress((tmp_path / (nom + ".gz")).read_bytes()) == (tmp_path / nom).read_bytes(), nom
    for nom in ("petit-AbCdEf12.js", "photo-AbCdEf12.webp", "sans-empreinte.js"):
        assert not (tmp_path / (nom + ".gz")).exists(), nom


def test_un_second_demarrage_ne_reecrit_rien(tmp_path):
    poser(tmp_path, {"boot-AbCdEf12.js": GROS})
    assert panel._compresser_assets(tmp_path) == 1
    gz = tmp_path / "boot-AbCdEf12.js.gz"
    avant = gz.read_bytes()
    os.utime(gz, (1_700_000_000, 1_700_000_000))

    assert panel._compresser_assets(tmp_path) == 0
    assert gz.read_bytes() == avant and gz.stat().st_mtime == 1_700_000_000
    # Deterministe : pas de date dans l'en-tete gzip.
    assert avant[4:8] == b"\x00\x00\x00\x00"


def test_un_gz_qui_ne_dit_plus_sa_source_est_refait(tmp_path):
    """Un fichier remplace sous le meme nom : son ancien `.gz` servirait l'ancien contenu."""
    poser(tmp_path, {"boot-AbCdEf12.js": GROS, "boot-AbCdEf12.js.gz": gzip.compress(b"l'ancien boot")})

    assert panel._compresser_assets(tmp_path) == 1
    assert gzip.decompress((tmp_path / "boot-AbCdEf12.js.gz").read_bytes()) == GROS


def test_un_gz_sans_source_et_une_ecriture_coupee_s_en_vont(tmp_path):
    poser(tmp_path, {
        "boot-AbCdEf12.js": GROS,
        "vieux-AbCdEf12.js.gz": gzip.compress(GROS),
        ".tmpk3j2.tmp": b"\x1f\x8b moitie",
    })

    panel._compresser_assets(tmp_path)

    assert sorted(f.name for f in tmp_path.iterdir()) == ["boot-AbCdEf12.js", "boot-AbCdEf12.js.gz"]


def test_un_dossier_absent_ne_casse_rien(tmp_path):
    assert panel._compresser_assets(tmp_path / "assets") == 0


def test_un_dossier_en_lecture_seule_laisse_les_fichiers_partir_sans_compression(monkeypatch, caplog):
    # DOUBLURE MODIFIEE (10/12, ADR 0395, mise a jour) : `_compresser_assets` recoit aussi
    # le suivi de la surveillance et le drapeau du premier passage.
    def refus(dossier, *suite):
        raise PermissionError("lecture seule")

    monkeypatch.setattr(panel, "_compresser_assets", refus)

    async def executer(fonction, *args):
        return fonction(*args)

    hass = types.SimpleNamespace(async_add_executor_job=executer)
    caplog.set_level(logging.WARNING)
    asyncio.run(panel._async_compresser(hass, Path("assets")))
    assert [r for r in caplog.records if r.levelno >= logging.WARNING] == []


def test_assets_est_garde_31_jours_et_le_reste_reverifie(tmp_path):
    chemins = []

    async def enregistrer(liste):
        chemins.extend(liste)

    hass = types.SimpleNamespace(http=types.SimpleNamespace(async_register_static_paths=enregistrer))
    asyncio.run(panel._async_serve_files(hass, tmp_path))

    assert [(c.url_path, c.path, c.cache_headers) for c in chemins] == [
        # Le plus precis d'abord.
        (panel.URL_BASE + "/assets", str(tmp_path / "assets"), True),
        # `index.html`, `panel.js`, les polices : noms fixes, sans cache long.
        (panel.URL_BASE, str(tmp_path), False),
    ]


def test_le_motif_des_noms_uniques_est_celui_du_pack():
    """Le composant et le pack doivent reconnaitre les memes noms hashes."""
    pack = (Path(__file__).resolve().parents[2] / "scripts" / "pack_frontend.py").read_text(encoding="utf-8")
    assert "-[A-Za-z0-9_-]{8}" in pack
    assert "-[A-Za-z0-9_-]{8}" in panel._NOM_UNIQUE.pattern
