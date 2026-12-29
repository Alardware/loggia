"""Doublures de Home Assistant, pour tester le composant sans l'installer.

`store.py` n'importe de Home Assistant que deux noms : `HomeAssistant` (pour
l'annotation de type) et `Store` (le fichier de `.storage`). Aucun des deux ne
sert reellement a la logique testee — c'est du stockage, pas de la domotique.

Installer Home Assistant entier pour ces tests figerait une version, allongerait
la CI de plusieurs minutes et rendrait la suite fragile a chaque montee de
version. Ces doublures tiennent en vingt lignes et laissent les tests tourner
partout, y compris sur une machine sans Home Assistant.

Si un jour le composant depend vraiment du coeur (entites, services, boucle
d'evenements), il faudra passer a `pytest-homeassistant-custom-component`.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
import types
from pathlib import Path

import pytest

RACINE = Path(__file__).resolve().parents[2]
COMPOSANT = RACINE / "custom_components" / "loggia"


def _poser_doublures() -> None:
    """Declare les modules `homeassistant.*` dont le composant a besoin."""
    if "homeassistant.helpers.storage" in sys.modules:
        return
    for nom, attrs in (
        ("homeassistant", ()),
        ("homeassistant.core", ("HomeAssistant", "Event")),
        ("homeassistant.helpers", ()),
        ("homeassistant.helpers.storage", ("Store",)),
        # `discovery.py` lit les registres. Les doublures ci-dessous portent
        # juste `async_get`, que les tests remplacent par leurs propres donnees.
        ("homeassistant.helpers.area_registry", ("async_get",)),
        ("homeassistant.helpers.device_registry", ("async_get",)),
        ("homeassistant.helpers.entity_registry", ("async_get",)),
        ("homeassistant.helpers.floor_registry", ("async_get",)),
        # `volets.py` demande l'heure locale a Home Assistant plutot qu'au
        # systeme : la doublure renvoie l'heure du systeme, ce qui suffit a
        # decider d'un jour de la semaine.
        ("homeassistant.util", ()),
        ("homeassistant.util.dt", ("now",)),
        # `presence.py` et `volets.py` posent des abonnements et des rendez-vous
        # quand on enregistre leur configuration. Les doublures ne font rien :
        # aucun test ne veut declencher un vrai minuteur.
        ("homeassistant.helpers.event", ("async_track_state_change_event",
                                         "async_call_later", "async_track_sunrise",
                                         "async_track_sunset", "async_track_time_change",
                                         "async_track_time_interval", "async_track_point_in_time")),
        # `store.py` signale ce qui change aux ecrans abonnes (ADR 0067) ; la
        # doublure n'envoie rien, un test qui veut le voir la remplace.
        ("homeassistant.helpers.dispatcher", ("async_dispatcher_send", "async_dispatcher_connect")),
        # `minuteurs.py` et `sirene.py` rattrapent apres le demarrage complet.
        ("homeassistant.helpers.start", ("async_at_started",)),
    ):
        module = types.ModuleType(nom)
        for attr in attrs:
            setattr(module, attr, type(attr, (), {}))
        sys.modules[nom] = module
    # `@callback` decore les fonctions du composant : sans lui, l'import echoue.
    sys.modules["homeassistant.core"].callback = lambda f: f

    # `Context` porte deux choses qui comptent pour `regles.py` : un `id`
    # unique — c'est lui qui permet de reconnaitre nos propres ordres — et un
    # `user_id`, rempli quand le changement vient d'une personne. La doublure
    # doit donc etre un vrai objet, pas une classe vide : un `id` partage
    # entre deux contextes ferait passer une main pour une regle.
    class _Context:
        _n = 0

        def __init__(self, user_id=None, parent_id=None, id=None):  # noqa: A002
            _Context._n += 1
            self.id = id or ("ctx-%d" % _Context._n)
            self.user_id = user_id
            self.parent_id = parent_id

    sys.modules["homeassistant.core"].Context = _Context
    # `from homeassistant.util import dt` va chercher un ATTRIBUT du paquet,
    # pas seulement une entree de `sys.modules` : il faut relier les deux.
    import datetime as _dt
    sys.modules["homeassistant.util.dt"].now = _dt.datetime.now
    sys.modules["homeassistant.util.dt"].utcnow = lambda: _dt.datetime.now(_dt.timezone.utc)
    # Ces helpers renvoient normalement une fonction de desabonnement : la
    # doublure en rend une qui ne fait rien, pour que le code de production
    # puisse la stocker et l'appeler comme d'habitude.
    _ev = sys.modules["homeassistant.helpers.event"]
    for _nom in ("async_track_state_change_event", "async_call_later",
                 "async_track_sunrise", "async_track_sunset",
                 "async_track_time_change", "async_track_time_interval",
                 "async_track_point_in_time"):
        setattr(_ev, _nom, lambda *a, **k: (lambda: None))
    sys.modules["homeassistant.helpers"].event = _ev
    _disp = sys.modules["homeassistant.helpers.dispatcher"]
    _disp.async_dispatcher_send = lambda *a, **k: None
    _disp.async_dispatcher_connect = lambda *a, **k: (lambda: None)
    sys.modules["homeassistant.helpers"].dispatcher = _disp

    # Comme le vrai quand Home Assistant TOURNE deja : le rappel part aussitot,
    # en tache. Un test qui veut le demarrage en cours remplace la doublure.
    def _au_demarrage(hass, rappel):
        retour = rappel(hass)
        if asyncio.iscoroutine(retour):
            hass.async_create_task(retour)
        return lambda: None

    sys.modules["homeassistant.helpers.start"].async_at_started = _au_demarrage
    sys.modules["homeassistant.helpers"].start = sys.modules["homeassistant.helpers.start"]
    sys.modules["homeassistant.util"].dt = sys.modules["homeassistant.util.dt"]


_poser_doublures()


def declaration(source: str, debut: str) -> str:
    """Le texte d'une ligne de table, de `debut` a sa parenthese fermante (lot 8, ADR 0291).

    `Commande(WS_ROB_SCRIPTS,` dans websocket_api.py, `Module("robots",` dans
    __init__.py : ce que les tests de cablage relisent depuis que les
    commandes et les modules sont declares en table."""
    i = source.index(debut)
    profondeur = 0
    for j in range(i, len(source)):
        if source[j] == "(":
            profondeur += 1
        elif source[j] == ")":
            profondeur -= 1
            if profondeur == 0:
                return source[i:j + 1]
    raise ValueError(debut)


PAQUET = "loggia_test"


def charger(nom: str):
    """Charge un module du composant, sous un paquet synthetique.

    Le paquet n'a pas d'`__init__` : le vrai, celui du composant, tire la
    configuration de Home Assistant et n'a rien a faire dans un test. Mais il
    a un `__path__`, et c'est ce qui permet a un module d'ecrire
    `from .regles import niveau` — l'echelle des priorites vit dans le socle,
    et chaque module y prend son niveau.

    Un module charge une fois est rendu tel quel ensuite : `regles` doit etre
    LE MEME objet pour le test qui le charge et pour le module qui l'importe.
    """
    if PAQUET not in sys.modules:
        paquet = types.ModuleType(PAQUET)
        paquet.__path__ = [str(COMPOSANT)]
        sys.modules[PAQUET] = paquet
    complet = f"{PAQUET}.{nom}"
    if complet in sys.modules:
        return sys.modules[complet]
    chemin = COMPOSANT / f"{nom}.py"
    spec = importlib.util.spec_from_file_location(complet, chemin)
    module = importlib.util.module_from_spec(spec)
    sys.modules[complet] = module
    try:
        spec.loader.exec_module(module)
    except Exception:
        del sys.modules[complet]
        raise
    return module


class FauxStore:
    """Remplace le `Store` de Home Assistant : garde le JSON en memoire.

    Serialise a l'ecriture et deserialise a la lecture, comme le vrai : sans
    cela un test pourrait muter par erreur l'objet deja « ecrit » et croire a
    tort que la sauvegarde a fonctionne.
    """

    def __init__(self, depart=None):
        self.contenu = json.loads(json.dumps(depart)) if depart is not None else None
        self.ecritures = 0

    async def async_load(self):
        return json.loads(json.dumps(self.contenu)) if self.contenu is not None else None

    async def async_save(self, data):
        # Le vrai `Store` planifie la serialisation dans un executor : la boucle
        # continue de tourner pendant ce temps, et un autre appel peut muter le
        # MEME objet. On rend donc la main ici — sans quoi les ecritures ne
        # s'entrelacent jamais et le test de concurrence ne prouverait rien.
        instantane = json.loads(json.dumps(data))
        await asyncio.sleep(0)
        self.contenu = instantane
        self.ecritures += 1


@pytest.fixture
def store_module():
    """Le module `store.py` du composant."""
    return charger("store")


@pytest.fixture
def creer_store(store_module):
    """Fabrique un `LoggiaStore` pose sur un contenu de depart donne."""

    def fabrique(depart=None, ancien=None):
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore(depart)
        # Fichier ecrit sous l'ancien nom du projet. Vide par defaut : la
        # plupart des tests n'ont rien a reprendre.
        magasin._ancien = FauxStore(ancien)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        return magasin

    return fabrique


class VueAppareils:
    """`device_registry.devices` tel que Home Assistant le rend depuis 2026.9 : on
    le PARCOURT, et il rend les appareils. S'en servir comme d'un dictionnaire y
    est deprecie, lent, et disparaitra (ADR 0436) : ici, c'est un echec."""

    def __init__(self, par_id):
        self._par_id = par_id

    def __iter__(self):
        return iter(list(self._par_id.values()))

    def __len__(self):
        return len(self._par_id)

    def __getitem__(self, cle):
        raise AssertionError("device_registry.devices lu comme un dictionnaire : appareils_par_id (ADR 0436)")

    def __getattr__(self, nom):
        if nom.startswith("_"):
            raise AttributeError(nom)
        raise AssertionError(f"device_registry.devices.{nom} : appareils_par_id (ADR 0436)")
