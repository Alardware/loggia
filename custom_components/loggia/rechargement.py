"""Une configuration ecrite par l'ecran est reprise tout de suite (03/10).

Dix modules gardent leur configuration en memoire : la nuit, les volets, la
presence, les fenetres, les veilles, les robots, le planning du distributeur
(05/10, ADR 0155), le moteur du chauffage, les prises, et le carnet des
lumieres (les interrupteurs declares lumieres). Ils la relisent a leur
demarrage, et quand l'ecran l'enregistre par LEUR commande — qui les
reabonne et repose leurs rendez-vous.

Mais elle s'ecrit aussi par la configuration generale (`loggia/config/set`) :
un IMPORT la remplace d'un bloc, une REMISE A ZERO l'efface. Le fichier
changeait, pas le module. La vue Nuit montrait l'ancienne heure du coucher,
et a cette heure-la la maison s'eteignait selon l'ancienne regle — jusqu'au
redemarrage suivant de Home Assistant, dont personne ne parlait (relecture du
lot 1 de l'audit du 03/10).

Le magasin signale deja, cle par cle, ce que la configuration generale vient
de changer (`SIGNAL_CONFIG`, ADR 0067). On l'ecoute, et le module dont la cle
a change se recharge par sa propre methode d'enregistrement, avec un patch
VIDE : elle relit la cle, la normalise, la range et se reabonne — exactement
ce que fait un enregistrement depuis l'ecran.

Pas de boucle : ce que les modules ecrivent passe par `async_modifier_shared`
(directement, ou par `async_set_shared`), qui ne signale rien.
"""
from __future__ import annotations

import logging
from typing import Any

from homeassistant.core import HomeAssistant, callback

from .store import SIGNAL_CONFIG

_LOGGER = logging.getLogger(__name__)

# La cle de configuration de chaque module qui la garde en memoire. Les
# scenarios et les alertes relisent la leur a chaque usage, les interrupteurs
# aussi : rien a recharger pour eux.
CLES_DES_MODULES: dict[str, str] = {
    "loggia_nuit": "nuit",
    "loggia_volets": "volets",
    "loggia_presence": "presence",
    # La simulation de presence (ADR 0404) : un import change sa case, sa plage, ses lampes.
    "loggia_habitee": "habitee",
    "loggia_fenetres": "fenetres",
    "loggia_veilles": "veilles",
    # Le confort par episodes (lot K, ADR 0413) : un import change les familles allumees, leurs seuils, leurs delais.
    "loggia_confort": "confort",
    "loggia_robots": "robots",
    # Le planning de Loggia seulement : `loggia_feeder` (Parametres) est relu
    # a chaque depart et a chaque etat, rien a recharger pour lui.
    "loggia_distributeurs": "distributeurs",
    # Le moteur du chauffage (chantier Chauffage) : un import remplace ses
    # plannings, il les reprend tout de suite.
    "loggia_chauffage": "chauffage",
    # Les prises (chantier Prises) : la protection, les types imposes, les
    # alertes de fin de cycle - et donc les prises dont on suit le cycle.
    "loggia_prises": "prises",
    # Le carnet des lumieres (chantier Lumieres) : un interrupteur declare
    # lumiere - Parametres > Entites, un import - se suit tout de suite.
    "loggia_switchlights": "lumieres",
    # Le mode enfant (chantier Mode enfant) : un import remplace ses profils,
    # il les recense tout de suite. Son ETAT du jour (`loggia_enfant_etat`)
    # est un fichier a part, pas une configuration : rien a recharger.
    "loggia_enfant": "enfant",
    # Le carnet de l'eau (chantier IoT, etape 3) : la vanne designee dans
    # Parametres > Alertes - un import, « Quelle vanne » - se suit tout de
    # suite, et la regle que la popup dit suit la configuration. Les alertes,
    # elles, relisent la leur a chaque usage.
    "loggia_alertes": "eau",
    # Les plantes (passe bis de l'etape 3, point 13) : le besoin d'eau d'une
    # plante ajoutee n'est pas un detecteur de fuite - le carnet le sait tout
    # de suite, sans attendre le redemarrage.
    "loggia_plants": "eau",
    # Le rappel des ouvertures (ADR 0388) : la popup d'une porte ecrit son delai
    # par la configuration generale - il compte, ou se tait, tout de suite.
    "loggia_ouvertures": "ouvertures",
}


def modules_a_recharger(communes: Any) -> list[str]:
    """Les modules touches par une ecriture, chacun une fois, dans l'ordre."""
    if not isinstance(communes, (list, tuple, set)):
        return []
    return sorted({CLES_DES_MODULES[c] for c in communes if c in CLES_DES_MODULES})


class LoggiaRechargement:
    """Ecoute la configuration generale et recharge les modules concernes.

    `data` est `hass.data[DOMAIN]` : le module est cherche AU MOMENT du
    signal, pour qu'un rechargement de l'integration, qui les rebatit, ne
    laisse pas cet ecouteur sur d'anciennes instances.
    """

    def __init__(self, hass: HomeAssistant, data: dict[str, Any]) -> None:
        from homeassistant.helpers.dispatcher import async_dispatcher_connect

        self.hass = hass
        self._data = data
        self._defaire = async_dispatcher_connect(hass, SIGNAL_CONFIG, self._recu)

    @callback
    def _recu(self, info: Any) -> None:
        communes = info.get("communes") if isinstance(info, dict) else None
        for nom in modules_a_recharger(communes):
            module = self._data.get(nom)
            if module is None or not hasattr(module, "async_enregistrer"):
                continue
            self.hass.async_create_task(self._async_recharger(nom, module))

    async def _async_recharger(self, nom: str, module: Any) -> None:
        try:
            await module.async_enregistrer({})
        except Exception:  # noqa: BLE001
            # Un module qui ne se recharge pas garde son ancienne
            # configuration jusqu'au redemarrage : on le dit au journal, sans
            # empecher les autres de se recharger.
            _LOGGER.exception("Loggia %s : configuration non reprise apres son changement", nom)

    @callback
    def async_arreter(self) -> None:
        if self._defaire is not None:
            self._defaire()
            self._defaire = None
