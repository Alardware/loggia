"""Un frontend copie sans redemarrage part compresse lui aussi (10/12, ADR 0395, mise a jour du soir).

`panel._compresser_assets` ne passait qu'au demarrage du composant. Le lot 3,
copie sans redemarrer Home Assistant, servait donc son `boot` de 1 050 560
octets tel quel, quand celui d'avant partait compresse (332 230). La
surveillance (`panel._Surveillance`) refait un passage toutes les cinq secondes,
sans rien relire tant que rien ne bouge.

Les pieges, chacun tenu par un test :
- compresser un fichier EN COURS DE COPIE : le navigateur garderait 31 jours un
  `.gz` tronque. Une source neuve attend d'etre stable d'un passage a l'autre ;
- servir un `.gz` PERIME : une source qui change perd son `.gz` tout de suite ;
- supposer l'outil de copie : un miroir qui efface les `.gz`, un outil qui en
  pose un faux, un dossier en lecture seule ;
- bloquer la boucle d'evenements, ou lancer deux passages a la fois.
"""
from __future__ import annotations

import asyncio
import gzip
import os
import sys
import types
from datetime import timedelta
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
AUTRE = b"export const b=22;" * 400


def tour(dossier: Path, suivi) -> int:
    """Un tour de la surveillance, apres le passage du demarrage."""
    return panel._compresser_assets(dossier, suivi, False)


@pytest.fixture
def lectures(monkeypatch):
    """Les sources lues en entier, dans l'ordre."""
    lues = []
    lire = Path.read_bytes

    def espion(self):
        if not self.name.endswith(".gz"):
            lues.append(self.name)
        return lire(self)

    monkeypatch.setattr(Path, "read_bytes", espion)
    return lues


def test_une_source_arrivee_apres_le_demarrage_part_compressee_au_tour_suivant(tmp_path):
    suivi = panel._Suivi()
    (tmp_path / "boot-AbCdEf12.js").write_bytes(GROS)
    assert panel._compresser_assets(tmp_path, suivi) == 1

    # La copie du lot suivant, sans redemarrage.
    (tmp_path / "boot-ZyXwVu98.js").write_bytes(AUTRE)
    # Premier tour : elle vient d'apparaitre — peut-etre encore en cours de copie.
    assert tour(tmp_path, suivi) == 0
    assert not (tmp_path / "boot-ZyXwVu98.js.gz").exists()
    # Tour suivant : elle n'a pas bouge, elle part compressee.
    assert tour(tmp_path, suivi) == 1
    assert gzip.decompress((tmp_path / "boot-ZyXwVu98.js.gz").read_bytes()) == AUTRE


def test_une_source_qui_bouge_encore_n_est_pas_compressee(tmp_path):
    suivi = panel._Suivi()
    panel._compresser_assets(tmp_path, suivi)
    source = tmp_path / "boot-ZyXwVu98.js"
    source.write_bytes(AUTRE[:3000])           # la copie commence...
    assert tour(tmp_path, suivi) == 0
    source.write_bytes(AUTRE)                  # ... et continue
    assert tour(tmp_path, suivi) == 0
    assert not (tmp_path / "boot-ZyXwVu98.js.gz").exists()
    assert tour(tmp_path, suivi) == 1          # finie : stable d'un tour a l'autre
    assert gzip.decompress((tmp_path / "boot-ZyXwVu98.js.gz").read_bytes()) == AUTRE


def test_rien_n_est_relu_tant_que_rien_ne_bouge(tmp_path, lectures):
    suivi = panel._Suivi()
    for i in range(5):
        (tmp_path / f"morceau{i}-AbCdEf1{i}.js").write_bytes(GROS + bytes([i]))
    assert panel._compresser_assets(tmp_path, suivi) == 5
    assert len(lectures) == 5                  # le demarrage verifie tout
    lectures.clear()
    for _ in range(3):
        assert tour(tmp_path, suivi) == 0
    assert lectures == []                      # ensuite : des dates, aucune lecture


def test_une_source_qui_change_perd_son_gz_tout_de_suite(tmp_path):
    suivi = panel._Suivi()
    source = tmp_path / "boot-AbCdEf12.js"
    source.write_bytes(GROS)
    panel._compresser_assets(tmp_path, suivi)
    gz = tmp_path / "boot-AbCdEf12.js.gz"
    assert gz.exists()

    source.write_bytes(AUTRE)
    os.utime(source, ns=(1_800_000_000_000_000_000, 1_800_000_000_000_000_000))
    # Le `.gz` dit l'ancien contenu : il s'en va des ce tour, la source part brute.
    assert tour(tmp_path, suivi) == 0
    assert not gz.exists()
    # Stable au tour suivant : le bon `.gz`.
    assert tour(tmp_path, suivi) == 1
    assert gzip.decompress(gz.read_bytes()) == AUTRE


def test_un_gz_efface_par_une_copie_miroir_est_refait(tmp_path):
    suivi = panel._Suivi()
    (tmp_path / "boot-AbCdEf12.js").write_bytes(GROS)
    panel._compresser_assets(tmp_path, suivi)
    gz = tmp_path / "boot-AbCdEf12.js.gz"
    gz.unlink()                                # robocopy /MIR depuis un paquet sans `.gz`
    assert tour(tmp_path, suivi) == 1
    assert gzip.decompress(gz.read_bytes()) == GROS


def test_un_gz_pose_par_un_outil_et_qui_ne_dit_pas_sa_source_est_refait(tmp_path):
    suivi = panel._Suivi()
    (tmp_path / "boot-AbCdEf12.js").write_bytes(GROS)
    panel._compresser_assets(tmp_path, suivi)
    gz = tmp_path / "boot-AbCdEf12.js.gz"
    gz.write_bytes(gzip.compress(b"un autre contenu"))
    assert tour(tmp_path, suivi) == 1
    assert gzip.decompress(gz.read_bytes()) == GROS


def test_un_gz_qui_dit_deja_sa_source_est_garde_tel_quel(tmp_path):
    """Une copie qui apporte le `.gz` avec sa source : rien a ecrire."""
    suivi = panel._Suivi()
    panel._compresser_assets(tmp_path, suivi)
    (tmp_path / "boot-ZyXwVu98.js").write_bytes(AUTRE)
    (tmp_path / "boot-ZyXwVu98.js.gz").write_bytes(gzip.compress(AUTRE, mtime=0))
    assert tour(tmp_path, suivi) == 0
    assert tour(tmp_path, suivi) == 0
    assert gzip.decompress((tmp_path / "boot-ZyXwVu98.js.gz").read_bytes()) == AUTRE


def test_un_refus_du_disque_n_est_pas_retente_a_chaque_tour(tmp_path, monkeypatch, lectures):
    suivi = panel._Suivi()
    panel._compresser_assets(tmp_path, suivi)

    def refus(gz, donnees):
        raise PermissionError("lecture seule")

    monkeypatch.setattr(panel, "_ecrire_gz", refus)
    (tmp_path / "boot-ZyXwVu98.js").write_bytes(AUTRE)
    (tmp_path / "carte-ZyXwVu98.css").write_bytes(b".a{color:red}" * 200)
    tour(tmp_path, suivi)
    with pytest.raises(PermissionError):
        tour(tmp_path, suivi)
    # Les deux sources ont ete essayees, malgre le refus de la premiere.
    assert sorted(lectures) == ["boot-ZyXwVu98.js", "carte-ZyXwVu98.css"]
    lectures.clear()
    assert tour(tmp_path, suivi) == 0
    assert lectures == []


def test_un_gz_sans_source_s_en_va_mais_pas_le_fichier_temporaire_d_un_autre(tmp_path):
    suivi = panel._Suivi()
    (tmp_path / "boot-AbCdEf12.js").write_bytes(GROS)
    panel._compresser_assets(tmp_path, suivi)
    (tmp_path / "vieux-AbCdEf12.js.gz").write_bytes(gzip.compress(GROS))
    (tmp_path / ".copie.tmp").write_bytes(b"un outil de copie au travail")
    tour(tmp_path, suivi)
    assert sorted(f.name for f in tmp_path.iterdir()) == [
        ".copie.tmp", "boot-AbCdEf12.js", "boot-AbCdEf12.js.gz"]


def test_un_dossier_qui_disparait_puis_revient_est_reverifie(tmp_path):
    suivi = panel._Suivi()
    dossier = tmp_path / "assets"
    dossier.mkdir()
    (dossier / "boot-AbCdEf12.js").write_bytes(GROS)
    panel._compresser_assets(dossier, suivi)
    # HACS remplace le dossier entier.
    for f in dossier.iterdir():
        f.unlink()
    dossier.rmdir()
    assert tour(dossier, suivi) == 0
    dossier.mkdir()
    (dossier / "boot-AbCdEf12.js").write_bytes(GROS)
    assert tour(dossier, suivi) == 0
    assert tour(dossier, suivi) == 1


# ── La surveillance dans Home Assistant ──────────────────────────────────────

class Tache:
    def __init__(self, coro, nom):
        self.nom = nom
        self.finie = False
        coro.close()        # jamais lancee ici : elle ecrirait dans le paquet du depot

    def done(self):
        return self.finie


class FauxHass:
    def __init__(self):
        self.data = {}
        self.taches = []
        self.is_stopping = False
        self.chemins = []

        async def enregistrer(chemins):
            self.chemins.extend(chemins)

        self.http = types.SimpleNamespace(async_register_static_paths=enregistrer)

    def async_create_background_task(self, coro, nom, eager_start=True):
        tache = Tache(coro, nom)
        self.taches.append(tache)
        return tache

    async def async_add_executor_job(self, fonction, *args):
        return fonction(*args)


@pytest.fixture
def minuteries(monkeypatch):
    posees = []

    def poser(hass, action, intervalle):
        minuterie = types.SimpleNamespace(action=action, intervalle=intervalle, annulee=False)

        def annuler():
            minuterie.annulee = True

        posees.append(minuterie)
        return annuler

    monkeypatch.setattr(panel, "async_track_time_interval", poser)
    return posees


def test_le_panneau_pose_le_passage_du_demarrage_puis_un_tour_toutes_les_cinq_secondes(minuteries):
    hass = FauxHass()
    asyncio.run(panel.async_register_panel(hass, "0.0.0"))
    assert [t.nom for t in hass.taches] == ["loggia_compresser_frontend"]
    assert len(minuteries) == 1 and minuteries[0].intervalle == timedelta(seconds=5)

    # Un tour pendant le premier passage (petit boitier) : rien.
    minuteries[0].action(None)
    assert [t.nom for t in hass.taches] == ["loggia_compresser_frontend"]
    hass.taches[0].finie = True
    minuteries[0].action(None)
    assert [t.nom for t in hass.taches] == ["loggia_compresser_frontend", "loggia_surveiller_frontend"]

    # Pendant l'arret de Home Assistant : plus de tour.
    hass.taches[-1].finie = True
    hass.is_stopping = True
    minuteries[0].action(None)
    assert len(hass.taches) == 2


def test_retirer_le_panneau_arrete_la_surveillance_et_un_rechargement_n_en_pose_qu_une(minuteries):
    hass = FauxHass()
    asyncio.run(panel.async_register_panel(hass, "0.0.0"))
    panel.async_remove_panel(hass)
    assert minuteries[0].annulee and panel._CLE_SURVEILLANCE not in hass.data
    asyncio.run(panel.async_register_panel(hass, "0.0.0"))
    asyncio.run(panel.async_register_panel(hass, "0.0.0"))
    assert [m.annulee for m in minuteries] == [True, True, False]


def test_le_tour_passe_par_le_pool_jamais_par_la_boucle():
    """Le tour ne lit ni n'ecrit lui-meme : il confie le passage a `async_add_executor_job`."""
    source = Path(panel.__file__).read_text(encoding="utf-8")
    corps = source[source.index("class _Surveillance"):source.index("def _arreter_surveillance")]
    assert "async_add_executor_job" not in corps and "_compresser_assets(" not in corps
    assert "_async_compresser(" in corps
    async_compresser = source[source.index("async def _async_compresser"):source.index("class _Surveillance")]
    assert "hass.async_add_executor_job(_compresser_assets," in async_compresser
