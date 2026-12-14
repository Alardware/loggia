"""Frontend embarque : fichiers statiques et panneau lateral.

Le dashboard est servi par Home Assistant lui-meme, sous la meme origine que
l'interface. C'est ce qui permet au frontend de lire l'objet `hass` du document
parent — le meme modele que l'iframe posee a la main, sans les etapes manuelles.
"""
from __future__ import annotations

import gzip
import logging
import os
import re
import struct
import tempfile
import zlib
from datetime import timedelta
from pathlib import Path

from homeassistant.components import frontend
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_interval

_LOGGER = logging.getLogger(__name__)

# Les fichiers a nom unique (rapidite sur appareils lents, 10/12, ADR 0395).
# Vite nomme chaque fichier de `assets/` d'apres son contenu : `boot-BrsRnhY9.js`
# ne change jamais en place, une nouvelle version porte un nouveau nom. C'est ce
# qui permet de les garder 31 jours dans le navigateur, et de poser leur version
# compressee a cote une fois pour toutes.
_NOM_UNIQUE = re.compile(r"-[A-Za-z0-9_-]{8}\.(?:js|css|svg)$")
# En dessous, l'en-tete gzip mange l'essentiel du gain.
_SEUIL_COMPRESSION = 1024
# Les fichiers qui arrivent APRES le demarrage (10/12, ADR 0395, mise a jour du
# soir). Un frontend copie sans redemarrer Home Assistant servait ses nouveaux
# morceaux non compresses jusqu'au redemarrage suivant : 1 050 560 octets pour
# le `boot` du lot 3, au lieu de 332 230 pour celui d'avant. Un tour de `assets/`
# toutes les cinq secondes : la liste du dossier et la date de chaque fichier,
# rien de lu tant que rien ne bouge.
_SURVEILLANCE = timedelta(seconds=5)
_CLE_SURVEILLANCE = "loggia_surveillance_frontend"

# Prefixe des fichiers du frontend. Volontairement different de tout nom de
# dashboard plausible : un chemin statique capture TOUT ce qui commence par lui.
# Nomme « /loggia-dashboard », il avalait le dashboard Lovelace du meme nom, qui
# repondait alors 403 en navigation directe et ne se rechargeait plus (F5).
URL_BASE = "/loggia-static"
# Adresse du panneau dans la barre laterale.
#
# Home Assistant retient la page d'accueil de chaque compte sous cette forme
# (`core.default_panel`), et son selecteur ne propose que les dashboards
# Lovelace : un panneau ne s'y choisit pas. Le reglage se fait donc depuis
# Loggia — Parametres puis Apparence —, ce qui laisse l'adresse libre d'etre
# simplement le nom du projet.
PANEL_PATH = "loggia"
PANEL_TITLE = "Loggia"
PANEL_ICON = "mdi:view-dashboard-variant"


async def _async_serve_files(hass: HomeAssistant, root: Path) -> None:
    """Expose `frontend/` sous URL_BASE.

    `async_register_static_paths` est l'API depuis Home Assistant 2024.7, qui
    est notre minimum (`hacs.json`). Le repli vers l'ancienne
    `register_static_path`, depreciee, visait des versions que Loggia ne sert
    pas : retire le 24/09 (plan S7).
    """
    from homeassistant.components.http import StaticPathConfig

    # Deux chemins (ADR 0395). `assets/` ne porte que des noms uniques : le
    # navigateur les garde 31 jours, comme Home Assistant les siens, sans plus
    # les revérifier un par un apres chaque mise a jour. Le reste — `index.html`,
    # `panel.js`, les polices — garde un nom fixe et reste revérifié a chaque
    # ouverture : une nouvelle version se voit tout de suite. Le plus precis
    # d'abord : selon sa version, aiohttp prend le premier prefixe qui convient.
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(URL_BASE + "/assets", str(root / "assets"), cache_headers=True),
            StaticPathConfig(URL_BASE, str(root), cache_headers=False),
        ]
    )


class _Suivi:
    """Ce qu'un passage sur `assets/` laisse au suivant (ADR 0395, mise a jour du 10/12).

    `verifies` : pour chaque source, sa signature (taille, date a la nanoseconde)
    et celle de son `.gz`, prises quand le `.gz` a ete verifie, ecrit — ou refuse
    par le disque. Tant qu'aucune des deux ne bouge, rien n'est relu : un dossier
    en lecture seule ne se relit pas toutes les cinq secondes.

    `vus` : la signature de chaque source au passage precedent. Une source neuve
    n'est lue que si elle n'a pas bouge d'un passage a l'autre — sinon on
    compresserait un fichier en cours de copie, que le navigateur garderait
    ensuite 31 jours. On ne se fie pas a la date elle-meme : robocopy pose celle
    de la source, l'horloge d'un autre appareil.
    """

    def __init__(self) -> None:
        self.verifies: dict[str, tuple] = {}
        self.vus: dict[str, tuple[int, int]] = {}


def _signature(chemin: Path) -> tuple[int, int] | None:
    """Taille et date d'ecriture (nanosecondes) d'un fichier, ou None s'il n'existe pas."""
    try:
        etat = chemin.stat()
    except OSError:
        return None
    return (etat.st_size, etat.st_mtime_ns)


def _compresser_assets(dossier: Path, suivi: _Suivi | None = None, premier: bool = True) -> int:
    """Pose a cote de chaque fichier a nom unique sa version `.gz`. Rend le nombre ecrit.

    Home Assistant envoyait les 2 Mo de Loggia sans compression : 13,7 s pour
    afficher l'Accueil sur un telephone lent, 7,0 s compresse (mesure du 10/12).
    Le serveur de fichiers d'aiohttp sert de lui-meme `boot-X.js.gz` a la place
    de `boot-X.js` quand le navigateur accepte gzip — c'est ainsi que Home
    Assistant sert ses propres fichiers. Il ne regarde pas la date du `.gz` :
    on ne le pose donc qu'a cote d'un nom UNIQUE, qui ne change jamais en place.
    Les noms fixes (`index.html`…) recoivent le leur au pack, livre avec eux.

    Ecrit d'abord sous un nom temporaire, puis renomme : un navigateur ne recoit
    jamais un `.gz` a moitie ecrit. Un `.gz` dont la source a disparu s'en va.
    Un `.gz` deja la n'est garde que si sa fin — l'empreinte CRC-32 et la taille
    que tout fichier gzip porte sur ses huit derniers octets — dit encore sa
    source : un fichier remplace sous le meme nom n'est jamais servi perime.

    `premier` : le passage du demarrage, qui verifie tout. Les suivants
    (`_Surveillance`, toutes les cinq secondes) ne relisent que ce qui a bouge
    depuis `suivi` : une source neuve des qu'elle est stable d'un passage a
    l'autre ; une source qui change perd son `.gz` sur-le-champ (elle part alors
    non compressee) et le retrouve une fois stable ; un `.gz` efface ou remplace
    par un outil de copie est reverifie. Un refus du disque est leve a la fin du
    passage, une fois le reste fait ; le fichier refuse n'est retente que s'il
    change.
    """
    suivi = suivi if suivi is not None else _Suivi()
    if not dossier.is_dir():
        suivi.verifies.clear()
        suivi.vus = {}
        return 0
    ecrits = 0
    erreur: OSError | None = None
    vus: dict[str, tuple[int, int]] = {}
    # Un seul parcours du dossier donne les noms et les dates : un tour sans
    # changement ne coute qu'une lecture de repertoire.
    with os.scandir(dossier) as lecture:
        entrees = {e.name: e for e in lecture if e.is_file()}
    noms = set(entrees)

    def signature(nom: str) -> tuple[int, int] | None:
        entree = entrees.get(nom)
        if entree is None:
            return None
        try:
            etat = entree.stat()
        except OSError:
            return None
        return (etat.st_size, etat.st_mtime_ns)

    for nom in sorted(noms):
        chemin = dossier / nom
        try:
            if nom.startswith(".") and nom.endswith(".tmp"):
                # Le reste d'une ecriture coupee net (Home Assistant arrete en
                # route). Au demarrage seulement : ensuite, ce peut etre celle
                # d'un outil de copie au travail.
                if premier:
                    chemin.unlink(missing_ok=True)
                continue
            if nom.endswith(".gz"):
                if nom[:-3] not in noms:
                    chemin.unlink(missing_ok=True)
                continue
            if not _NOM_UNIQUE.search(nom):
                continue
            source = signature(nom)
            if source is None or source[0] < _SEUIL_COMPRESSION:
                continue
            vus[nom] = source
            gz = chemin.with_name(nom + ".gz")
            connu = suivi.verifies.get(nom)
            if connu == (source, signature(nom + ".gz")):
                continue
            if not premier:
                if connu is not None and connu[0] != source:
                    # La source a change depuis sa verification : son `.gz` ne la
                    # dit plus. Il s'en va tout de suite, la source part brute.
                    suivi.verifies.pop(nom, None)
                    connu = None
                    gz.unlink(missing_ok=True)
                if connu is None and suivi.vus.get(nom) != source:
                    continue
            donnees = chemin.read_bytes()
            if _signature(chemin) != source:
                # Elle a bouge pendant la lecture : au passage suivant.
                continue
            if not _gz_dit_sa_source(gz, donnees):
                _ecrire_gz(gz, donnees)
                ecrits += 1
        except OSError as err:
            erreur = erreur or err
            if nom not in vus:
                continue
        suivi.verifies[nom] = (vus[nom], _signature(chemin.with_name(nom + ".gz")))
    suivi.vus = vus
    for nom in [n for n in suivi.verifies if n not in vus]:
        del suivi.verifies[nom]
    if erreur is not None:
        raise erreur
    return ecrits


def _ecrire_gz(gz: Path, donnees: bytes) -> None:
    """Ecrit `gz` sous un nom temporaire, puis renomme : jamais un `.gz` a moitie ecrit."""
    descripteur, provisoire = tempfile.mkstemp(dir=gz.parent, prefix=".", suffix=".tmp")
    try:
        with os.fdopen(descripteur, "wb") as sortie:
            sortie.write(gzip.compress(donnees, compresslevel=9, mtime=0))
        os.replace(provisoire, gz)
    except BaseException:
        Path(provisoire).unlink(missing_ok=True)
        raise


def _gz_dit_sa_source(gz: Path, donnees: bytes) -> bool:
    """La fin du `.gz` (CRC-32 puis taille, petit-boutiste) est-elle celle de `donnees` ?"""
    try:
        with gz.open("rb") as entree:
            entree.seek(-8, os.SEEK_END)
            fin = entree.read(8)
    except OSError:
        return False
    return fin == struct.pack("<II", zlib.crc32(donnees) & 0xFFFFFFFF, len(donnees) & 0xFFFFFFFF)


async def _async_compresser(
    hass: HomeAssistant, dossier: Path, suivi: _Suivi | None = None, premier: bool = True
) -> None:
    """La compression, hors de la boucle : quelques secondes sur un petit boitier."""
    try:
        ecrits = await hass.async_add_executor_job(_compresser_assets, dossier, suivi, premier)
    except OSError as err:
        # Un dossier en lecture seule : les fichiers partent sans compression,
        # comme avant. Rien de casse.
        _LOGGER.debug("Loggia : compression du frontend impossible (%s)", err)
        return
    if ecrits:
        _LOGGER.debug("Loggia : %d fichiers du frontend compresses", ecrits)


class _Surveillance:
    """Le passage du demarrage, puis un tour toutes les cinq secondes (ADR 0395, mise a jour du 10/12).

    Ce qu'un outil de copie depose dans `assets/` sans redemarrage — robocopy,
    HACS, une copie a la main : on ne suppose rien de lui — part compresse au
    plus tard une dizaine de secondes apres la fin de la copie. Rien dans la
    boucle d'evenements : le tour lui-meme est une tache de fond qui passe la
    main au pool de Home Assistant. Jamais deux passages a la fois : un tour qui
    tombe pendant le precedent (le premier, sur un petit boitier) ne fait rien.
    """

    def __init__(self, hass: HomeAssistant, dossier: Path) -> None:
        self._hass = hass
        self._dossier = dossier
        self._suivi = _Suivi()
        self._tache = None

    def demarrer(self) -> None:
        self._tache = self._hass.async_create_background_task(
            _async_compresser(self._hass, self._dossier, self._suivi, True),
            "loggia_compresser_frontend",
        )

    @callback
    def tour(self, _maintenant=None) -> None:
        if getattr(self._hass, "is_stopping", False):
            return
        if self._tache is not None and not self._tache.done():
            return
        self._tache = self._hass.async_create_background_task(
            _async_compresser(self._hass, self._dossier, self._suivi, False),
            "loggia_surveiller_frontend",
        )


def _arreter_surveillance(hass: HomeAssistant) -> None:
    annuler = hass.data.pop(_CLE_SURVEILLANCE, None)
    if annuler is not None:
        annuler()


def _horodatage(chemin: Path) -> int | None:
    """Date de derniere ecriture du fichier, ou None s'il n'existe pas.

    Sert de jeton anti-cache : la version du manifeste ne change qu'aux
    publications, alors qu'un frontend reconstruit doit etre re-telecharge tout
    de suite. Sans cela, un appareil garde l'ancien `index.html` — et donc
    l'ancien code — jusqu'a ce que son cache expire de lui-meme.
    """
    try:
        return int(chemin.stat().st_mtime)
    except OSError:
        return None


async def async_register_panel(hass: HomeAssistant, version: str) -> None:
    """Sert le dashboard et l'ajoute au menu lateral."""
    root = Path(__file__).parent / "frontend"
    # `stat()` est synchrone : dans la boucle asyncio, Home Assistant le
    # signalerait comme appel bloquant.
    empreinte = await hass.async_add_executor_job(_horodatage, root / "index.html")
    if empreinte is None:
        _LOGGER.warning("Loggia : frontend absent de %s — panneau non enregistre", root)
        return

    await _async_serve_files(hass, root)
    # En tache de fond : le demarrage de Home Assistant ne l'attend pas, et les
    # premiers fichiers demandes avant la fin partent simplement non compresses.
    # Puis la surveillance : un frontend copie plus tard part compresse lui
    # aussi, sans attendre le redemarrage suivant (ADR 0395, mise a jour).
    _arreter_surveillance(hass)
    surveillance = _Surveillance(hass, root / "assets")
    surveillance.demarrer()
    hass.data[_CLE_SURVEILLANCE] = async_track_time_interval(hass, surveillance.tour, _SURVEILLANCE)

    if PANEL_PATH in hass.data.get("frontend_panels", {}):
        return

    # `?v=` porte la version ET la date du build : sans le second, deux
    # frontends differents de meme version partageraient la meme URL, et
    # l'appareil garderait le premier.
    jeton = f"{version}.{empreinte}"
    # Panneau CUSTOM et non « iframe » : le type natif impose sa barre d'outils
    # en haut de l'ecran. Notre element occupe toute la zone de contenu et n'y
    # dessine qu'un cadre — sans kiosk-mode pour masquer l'entete ni card-mod
    # pour etirer la carte, dont le chargement n'est pas garanti a temps.
    frontend.async_register_built_in_panel(
        hass,
        "custom",
        PANEL_TITLE,
        PANEL_ICON,
        frontend_url_path=PANEL_PATH,
        config={
            "_panel_custom": {
                "name": "loggia-panel",
                "module_url": f"{URL_BASE}/panel.js?v={jeton}",
                "embed_iframe": False,
                "trust_external": False,
            },
            "url": f"{URL_BASE}/index.html?v={jeton}",
        },
        require_admin=False,
    )
    _LOGGER.info("Loggia : panneau disponible sur /%s", PANEL_PATH)


def async_remove_panel(hass: HomeAssistant) -> None:
    """Retire le panneau du menu lateral, et arrete la surveillance de `assets/`."""
    _arreter_surveillance(hass)
    if PANEL_PATH in hass.data.get("frontend_panels", {}):
        frontend.async_remove_panel(hass, PANEL_PATH)
