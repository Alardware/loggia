"""Le composant demarre, s'arrete et redemarre (audit du 03/10).

`__init__.py` n'avait jamais ete execute par un test : 0 ligne sur 164. Ce
qui s'y casse — un nom mal ecrit, un module qui ne sait pas se taire, un
enregistrement fait deux fois au rechargement — ne se voyait qu'au demarrage
de Home Assistant, chez quelqu'un. Ici on le fait tourner pour de vrai : les
quinze modules naissent, le service et le panneau s'enregistrent, le
dechargement les arrete tous, et un rechargement les rebatit sans rien
reenregistrer de ce qui vit jusqu'a l'arret du process.
"""
from __future__ import annotations

import asyncio
import os
import json
import logging
import re
import sys
import types

import pytest

# En CI, ces tests ne se sautent JAMAIS : sans `voluptuous`, ils passeraient
# en silence. Ailleurs, une machine sans lui les saute.
if os.environ.get("CI"):
    import voluptuous as vol
else:
    vol = pytest.importorskip("voluptuous")

from conftest import COMPOSANT, FauxStore, charger  # noqa: E402
from doublures_ha import poser_demarrage, poser_websocket_api  # noqa: E402

poser_websocket_api(vol)
poser_demarrage()


def lancer(coro):
    return asyncio.run(coro)


class FauxServices:
    def __init__(self):
        self.inscrits = {}

    def async_register(self, domaine, nom, gestionnaire, schema=None, **kwargs):
        assert (domaine, nom) not in self.inscrits, "service enregistre deux fois : " + nom
        self.inscrits[(domaine, nom)] = (gestionnaire, schema)

    def has_service(self, domaine, nom):
        return (domaine, nom) in self.inscrits


class FauxHass:
    def __init__(self, comptes=None):
        self.data = {}
        self.commandes = {}
        self.taches = []
        self.taches_de_fond = []
        self.services = FauxServices()
        self.bus = types.SimpleNamespace(async_listen=lambda *a, **k: (lambda: None),
                                         async_listen_once=lambda *a, **k: (lambda: None),
                                         async_fire=lambda *a, **k: None)
        self.states = types.SimpleNamespace(get=lambda e: None, async_entity_ids=lambda d=None: [],
                                            async_all=lambda d=None: [])
        self.config = types.SimpleNamespace(components=set(), path=lambda *p: "/config",
                                            units=types.SimpleNamespace(temperature_unit="°C"),
                                            time_zone="Europe/Paris", latitude=48.85, longitude=2.35)
        self.chemins_statiques = []
        comptes = comptes or {}

        async def enregistrer_chemins(chemins):
            self.chemins_statiques.extend(chemins)

        async def lire_compte(uid):
            return comptes.get(uid)

        # Les vues HTTP (le plan 3D) : la vraie leverait sur une route deja prise.
        self.vues = []

        def enregistrer_vue(vue):
            assert vue.url not in [v.url for v in self.vues], "route enregistree deux fois : " + vue.url
            self.vues.append(vue)

        self.http = types.SimpleNamespace(async_register_static_paths=enregistrer_chemins, register_view=enregistrer_vue)
        self.auth = types.SimpleNamespace(async_get_user=lire_compte)

    def async_create_task(self, coro, *args, **kwargs):
        self.taches.append(coro)
        return coro

    def async_create_background_task(self, coro, name, eager_start=True):
        # La compression du frontend (ADR 0395) ecrirait dans le paquet du depot :
        # elle n'est pas lancee ici, seulement notee. test_rapidite_1012.py la teste
        # sur un dossier a part.
        self.taches_de_fond.append(name)
        coro.close()

    async def async_add_executor_job(self, fonction, *args):
        return fonction(*args)

    def executer(self):
        """Les taches posees au demarrage — `_async_demarrer` de chaque module —
        puis celles qu'elles posent a leur tour : le demarrage ENTIER."""
        for _ in range(5):
            taches, self.taches = self.taches, []
            if not taches:
                return
            for coro in taches:
                if asyncio.iscoroutine(coro):
                    asyncio.run(coro)


@pytest.fixture
def composant(monkeypatch, store_module):
    """`__init__.py` charge sous le paquet de test, et un .storage en memoire."""
    maison = {"users": {}, "migrated": True, "shared": {}}
    monkeypatch.setattr(store_module, "Store",
                        lambda hass, version, cle: FauxStore(maison if cle == store_module.STORAGE_KEY else None))
    monkeypatch.setattr(sys.modules["homeassistant.helpers.storage"], "Store",
                        lambda hass, version, cle: FauxStore(None))
    return charger("__init__")


def test_le_demarrage_cree_les_quinze_modules_le_service_et_le_panneau(composant, caplog):
    hass = FauxHass()
    caplog.set_level(logging.WARNING)
    assert lancer(composant.async_setup_entry(hass, object())) is True
    hass.executer()
    # Chaque module se met en place a l'abri d'un `try` qui JOURNALISE : sans
    # cette ligne, un module casse au demarrage passerait le test en silence.
    erreurs = [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]
    assert erreurs == [], erreurs
    data = hass.data[composant.DOMAIN]
    manquants = [nom for nom in composant.MODULES_VIVANTS if data.get(nom) is None]
    assert manquants == [], "modules absents apres le demarrage : %s" % manquants
    # 34 depuis le 05/10 (ADR 0155) : `loggia/distributeurs/etat` et
    # `loggia/distributeurs/config` s'ajoutent aux 32. 38 avec les quatre du
    # chauffage (chantier Chauffage, § 8.2), 39 avec les manoeuvres d'un volet
    # (chantier Volets, spec 6.5), 41 avec les deux des prises (chantier
    # Prises, spec 6.1), 43 avec les deux du carnet des lumieres (chantier
    # Lumieres, spec 6.2), 49 avec les six du mode enfant (chantier Mode
    # enfant, spec 7.4), 50 avec le depart d'un robot (chantier IoT, I3 A).
    # ASSERTION MODIFIEE (chantier Mode enfant, tache 3) : 43 -> 49.
    # ASSERTION MODIFIEE (chantier IoT, tache 4, 18/10) : 49 -> 50, `loggia/robots/lancer`.
    # ASSERTION MODIFIEE (passe bis 2 de la tranche robots 2, 20/10) : 50 -> 51, `loggia/robots/scripts` — la roue de la popup.
    # ASSERTION MODIFIEE (etape 3 IoT, 25/10 ; I28, I29) : 52 -> 54, `loggia/eau/etat` et `loggia/eau/regle`.
    # ASSERTION MODIFIEE (ADR 0276, 27/10) : 54 -> 55, `loggia/profils/moi`.
    # ASSERTION MODIFIEE (29/10, versions) : 55 -> 57
    # ASSERTION MODIFIÉE (30/10, G2-1 ; ADR 0301) : 57 -> 59, la collecte et qui recoit quoi.
    # ASSERTION MODIFIÉE (06/11, étape 8) : 59 -> 60, `loggia/scenarios/capturer`.
    # ASSERTION MODIFIÉE (07/11, étape 11) : 60 -> 63, les rappels.
    # ASSERTION MODIFIÉE (09/11, ADR 0340) : 63 -> 64, les montees en temperature.
    # ASSERTION MODIFIÉE (11/11, ADR 0344) : 64 -> 65, Spotify.
    # ASSERTION MODIFIÉE (11/11, ADR 0346) : 65 -> 66, les playlists Spotify.
    # ASSERTION MODIFIÉE (21/11, ADR 0387) : 66 -> 68, le planning des purificateurs (etat, regler).
    # ASSERTION MODIFIÉE (13/12, ADR 0401, M15) : 68 -> 71, les taches qui reviennent (etat, creer, retirer).
    # ASSERTION MODIFIÉE (13/12, ADR 0404) : 71 -> 73, la simulation de presence (etat, config).
    # ASSERTION MODIFIÉE (13/12, ADR 0405) : 73 -> 75, faire sonner un telephone (liste, sonner).
    # ASSERTION MODIFIÉE (14/12, ADR 0408) : 75 -> 79, arreter un script de scenario et le Wi-Fi des invites (etat, lire, regler).
    # ASSERTION MODIFIÉE (14/12, ADR 0411) : 79 -> 81, l'acces a Home Assistant (etat, revoquer).
    # ASSERTION MODIFIÉE (14/12, ADR 0412) : 81 -> 83, le carnet des remplacements (etat, noter).
    # ASSERTION MODIFIÉE (14/12, ADR 0413) : 83 -> 85, le confort par épisodes (etat, config).
    assert data.get("ws") is True and len(hass.commandes) == 85
    assert hass.services.has_service(composant.DOMAIN, "scenario")
    assert "loggia" in hass.data.get("frontend_panels", {}), "le panneau n'est pas dans le menu"
    # La compression du frontend part en tache de fond, sans retenir le demarrage (ADR 0395).
    assert hass.taches_de_fond == ["loggia_compresser_frontend"]
    hass.executer()


def test_le_dechargement_arrete_chaque_module_et_retire_le_panneau(composant, monkeypatch):
    hass = FauxHass()
    lancer(composant.async_setup_entry(hass, object()))
    data = hass.data[composant.DOMAIN]
    arretes = []

    def espion(nom, arreter):
        def arreter_et_noter():
            arretes.append(nom)
            return arreter()
        return arreter_et_noter

    for nom in composant.MODULES_VIVANTS:
        module = data[nom]
        arreter = getattr(module, "async_arreter", None) or getattr(module, "arreter")
        monkeypatch.setattr(module, arreter.__name__, espion(nom, arreter))
    assert lancer(composant.async_unload_entry(hass, object())) is True
    assert sorted(arretes) == sorted(composant.MODULES_VIVANTS), \
        "modules jamais arretes : %s" % (set(composant.MODULES_VIVANTS) - set(arretes))
    assert all(nom not in data for nom in composant.MODULES_VIVANTS), "un module arrete est reste dans hass.data"
    assert "loggia" not in hass.data.get("frontend_panels", {})
    # Ce qui vit jusqu'a l'arret du process reste : le magasin, ses commandes.
    assert data.get("store") is not None and data.get("ws") is True
    hass.executer()


def test_un_rechargement_rebatit_les_modules_sans_rien_reenregistrer(composant, caplog):
    hass = FauxHass()
    caplog.set_level(logging.WARNING)
    lancer(composant.async_setup_entry(hass, object()))
    avant = dict(hass.data[composant.DOMAIN])
    lancer(composant.async_unload_entry(hass, object()))
    # `FauxServices.async_register` refuse un deuxieme enregistrement : ce
    # rechargement echouerait s'il reinscrivait le service.
    lancer(composant.async_setup_entry(hass, object()))
    data = hass.data[composant.DOMAIN]
    for nom in composant.MODULES_VIVANTS:
        assert data.get(nom) is not None, nom + " n'a pas ete rebati"
        assert data[nom] is not avant[nom], nom + " est l'ancienne instance"
    # ASSERTION MODIFIEE (chantier Mode enfant, tache 3) : 43 -> 49.
    # ASSERTION MODIFIEE (chantier IoT, tache 4, 18/10) : 49 -> 50, `loggia/robots/lancer`.
    # ASSERTION MODIFIEE (passe bis 2 de la tranche robots 2, 20/10) : 50 -> 51, `loggia/robots/scripts`.
    # ASSERTION MODIFIEE (etape 3 IoT, 25/10 ; I28, I29) : 52 -> 54, le carnet de l'eau.
    # ASSERTION MODIFIEE (ADR 0276, 27/10) : 54 -> 55, le profil du compte.
    # ASSERTION MODIFIEE (29/10, versions) : 55 -> 57
    # ASSERTION MODIFIÉE (30/10, G2-1 ; ADR 0301) : 57 -> 59, la collecte et qui recoit quoi.
    # ASSERTION MODIFIÉE (06/11, étape 8) : 59 -> 60, `loggia/scenarios/capturer`.
    # ASSERTION MODIFIÉE (07/11, étape 11) : 60 -> 63, les rappels.
    # ASSERTION MODIFIÉE (09/11, ADR 0340) : 63 -> 64, les montees en temperature.
    # ASSERTION MODIFIÉE (11/11, ADR 0344) : 64 -> 65, Spotify.
    # ASSERTION MODIFIÉE (11/11, ADR 0346) : 65 -> 66, les playlists Spotify.
    # ASSERTION MODIFIÉE (21/11, ADR 0387) : 66 -> 68, le planning des purificateurs.
    # ASSERTION MODIFIÉE (13/12, ADR 0401, M15) : 68 -> 71, les taches qui reviennent.
    # ASSERTION MODIFIÉE (13/12, ADR 0404) : 71 -> 73, la simulation de presence.
    # ASSERTION MODIFIÉE (13/12, ADR 0405) : 73 -> 75, faire sonner un telephone.
    # ASSERTION MODIFIÉE (14/12, ADR 0408) : 75 -> 79, arreter un script de scenario et le Wi-Fi des invites.
    # ASSERTION MODIFIÉE (14/12, ADR 0411) : 79 -> 81, l'acces a Home Assistant (etat, revoquer).
    # ASSERTION MODIFIÉE (14/12, ADR 0412) : 81 -> 83, le carnet des remplacements (etat, noter).
    # ASSERTION MODIFIÉE (14/12, ADR 0413) : 83 -> 85, le confort par épisodes (etat, config).
    assert len(hass.commandes) == 85
    assert "loggia" in hass.data.get("frontend_panels", {})
    # La vue du plan 3D vit jusqu'a l'arret du process : une seule fois.
    # ASSERTION MODIFIEE (ADR 0289, 30/10) : et celle de la photo de fond, au meme regime.
    assert [v.url for v in hass.vues] == ["/api/loggia/plan/{etage}", "/api/loggia/fond"]
    hass.executer()
    erreurs = [r.getMessage() for r in caplog.records if r.levelno >= logging.ERROR]
    assert erreurs == [], erreurs


# ── Le service loggia.scenario dit ses refus ────────────────────────────────

def _gestionnaire(hass, composant):
    return hass.services.inscrits[(composant.DOMAIN, "scenario")][0]


def test_un_scenario_inconnu_fait_echouer_l_automatisation(composant):
    hass = FauxHass()
    lancer(composant.async_setup_entry(hass, object()))
    appel = types.SimpleNamespace(data={"id": "faute_de_frappe"}, context=types.SimpleNamespace(user_id=None))
    with pytest.raises(sys.modules["homeassistant.exceptions"].ServiceValidationError) as refus:
        lancer(_gestionnaire(hass, composant)(appel))
    assert refus.value.translation_key == "scenario_inconnu"
    assert refus.value.translation_placeholders == {"id": "faute_de_frappe"}
    hass.executer()


def test_un_compte_illisible_fait_echouer_au_lieu_d_elargir(composant):
    hass = FauxHass(comptes={})
    lancer(composant.async_setup_entry(hass, object()))
    appel = types.SimpleNamespace(data={"id": "nuit"}, context=types.SimpleNamespace(user_id="u-fantome"))
    with pytest.raises(sys.modules["homeassistant.exceptions"].ServiceValidationError) as refus:
        lancer(_gestionnaire(hass, composant)(appel))
    assert refus.value.translation_key == "compte_illisible"
    hass.executer()


def test_chaque_refus_du_service_est_traduit_dans_les_sept_langues():
    source = (COMPOSANT / "__init__.py").read_text(encoding="utf-8")
    cles = set(re.findall(r'_refus\("([a-z_]+)"', source))
    assert cles == {"scenario_inconnu", "scenarios_indisponibles", "compte_illisible"}, cles
    fichiers = sorted((COMPOSANT / "translations").glob("*.json"))
    assert len(fichiers) == 7
    for fichier in fichiers:
        exceptions = json.loads(fichier.read_text(encoding="utf-8")).get("exceptions", {})
        for cle in cles:
            assert exceptions.get(cle, {}).get("message"), "%s : message absent pour %s" % (fichier.name, cle)
        assert "{id}" in exceptions["scenario_inconnu"]["message"], fichier.name + " perd le nom du scenario"
