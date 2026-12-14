"""Chaque commande WebSocket : son nom, son niveau d'acces, ses champs (lot 8, 30/10).

Le gros `async_register` est devenu un registre declaratif (ADR 0291). C'est
un rangement : memes commandes, memes droits, memes champs. Cette table a ete
relevee sur l'ANCIEN code, avant le registre, et ce test passait dessus ; il
doit passer a l'identique apres. Une commande nouvelle, retiree ou dont le
niveau change fait echouer ce test : c'est a dessein.

Le niveau se constate en EXECUTANT la commande, sous un compte ordinaire sans
laissez-passer, comme Home Assistant la ferait tourner :
  - `admin` : refusee en « unauthorized » (`require_admin`) ;
  - `code` : refusee en « code_admin_requis » (le code de la maison ou un
    administrateur, ADR du mode enfant) ;
  - `ouverte` : ni l'un ni l'autre.
Les champs sont ceux du schema (`?` = facultatif), hors `type`.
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

# ASSERTION MODIFIÉE (30/10, G2-1) : deux commandes de plus (ADR 0301) — « C'est sorti » depuis le
# bandeau, ouvert a tout compte, et qui recoit quoi, pour Parametres > Alertes, aux administrateurs.
EPINGLE = {
    'loggia/chauffage/config': ('admin', 'patch'),
    'loggia/chauffage/etat': ('ouverte', ''),
    'loggia/chauffage/historique': ('ouverte', 'chauffage ?jours'),
    'loggia/chauffage/main': ('ouverte', 'chauffage ?fin ?mode ?reprendre ?temperature'),
    'loggia/chauffage/maison': ('ouverte', '?fin mode'),
    'loggia/chauffage/montees': ('ouverte', 'chauffage'),
    'loggia/collecte/sorti': ('ouverte', 'date sorti'),
    # ASSERTION MODIFIÉE (14/12, ADR 0413) : le confort par épisodes - ce qui dure (ouvert), les familles allumées (admin).
    'loggia/confort/config': ('admin', 'patch'),
    'loggia/confort/etat': ('ouverte', ''),
    'loggia/config/delete': ('ouverte', ''),
    'loggia/config/get': ('ouverte', ''),
    'loggia/config/set': ('ouverte', 'config ?replace'),
    'loggia/config/suivre': ('ouverte', ''),
    'loggia/discovery': ('ouverte', ''),
    'loggia/distributeurs/config': ('admin', 'patch'),
    'loggia/distributeurs/etat': ('ouverte', '?detail'),
    'loggia/eau/etat': ('ouverte', ''),
    'loggia/eau/regle': ('admin', 'actif'),
    'loggia/enfant/config': ('code', 'patch'),
    'loggia/enfant/demander': ('ouverte', 'profil'),
    'loggia/enfant/dormir': ('ouverte', 'profil son'),
    'loggia/enfant/etat': ('ouverte', ''),
    'loggia/enfant/lever': ('code', 'minutes profil'),
    'loggia/enfant/repondre': ('code', 'accorder profil'),
    'loggia/fenetres/config': ('admin', 'patch'),
    'loggia/fenetres/etat': ('ouverte', ''),
    # ASSERTION MODIFIÉE (13/12, ADR 0404) : la simulation de presence.
    'loggia/habitee/config': ('admin', 'patch'),
    'loggia/habitee/etat': ('ouverte', ''),
    'loggia/interrupteurs/affecter': ('admin', 'action cle gestes ?nom'),
    'loggia/interrupteurs/ecouter': ('admin', 'duree'),
    'loggia/interrupteurs/etat': ('ouverte', ''),
    'loggia/lumieres/etat': ('ouverte', ''),
    'loggia/lumieres/journal': ('ouverte', 'entity_id'),
    'loggia/minuteurs/annuler': ('ouverte', 'entity_id'),
    # ASSERTION MODIFIÉE (21/11, ADR 0387) : le planning des purificateurs.
    'loggia/purificateurs/etat': ('ouverte', ''),
    'loggia/purificateurs/regler': ('admin', '?actif entity_id ?semaine'),
    'loggia/minuteurs/etat': ('ouverte', ''),
    'loggia/minuteurs/poser': ('ouverte', 'entity_id minutes'),
    'loggia/spotify/jouer': ('ouverte', 'entity_id ?sortie uri'),
    'loggia/spotify/playlists': ('ouverte', 'entity_id'),
    'loggia/nuit/config': ('admin', 'patch'),
    'loggia/notifications/destinataires': ('admin', ''),
    'loggia/nuit/etat': ('ouverte', ''),
    'loggia/pin/definir': ('admin', 'pin'),
    'loggia/pin/verifier': ('ouverte', 'pin'),
    'loggia/presence/config': ('admin', 'patch'),
    'loggia/presence/etat': ('ouverte', ''),
    'loggia/prises/config': ('admin', 'patch'),
    'loggia/prises/etat': ('ouverte', ''),
    'loggia/profils/moi': ('ouverte', ''),
    # ASSERTION MODIFIÉE (07/11, étape 11) : « Me prévenir » d'un conseil d'énergie, les rappels du compte.
    'loggia/rappels/annuler': ('ouverte', 'id_rappel'),
    'loggia/rappels/etat': ('ouverte', ''),
    'loggia/rappels/poser': ('ouverte', '?entity_id quand sorte'),
    # ASSERTION MODIFIÉE (13/12, ADR 0401, M15) : les taches qui reviennent (etat, creer, retirer).
    'loggia/recurrences/creer': ('ouverte', 'entity_id n ?premiere titre unite'),
    'loggia/recurrences/etat': ('ouverte', ''),
    'loggia/recurrences/retirer': ('ouverte', 'entity_id uid'),
    # ASSERTION MODIFIÉE (14/12, ADR 0412) : le carnet des remplacements (etat, noter), ouvert, sous les droits de lecture.
    'loggia/remplacements/etat': ('ouverte', '?pieces'),
    'loggia/remplacements/noter': ('ouverte', 'nom piece ?pieces remise'),
    'loggia/regles/degeler': ('admin', 'entity_id'),
    'loggia/regles/etat': ('ouverte', '?limite ?module'),
    'loggia/robots/config': ('admin', 'patch'),
    'loggia/robots/etat': ('ouverte', ''),
    'loggia/robots/lancer': ('ouverte', '?localiser robot ?role ?script ?zones'),
    'loggia/robots/scripts': ('admin', 'role script'),
    # ASSERTION MODIFIEE (06/11, etape 8) : la capture de la maison telle qu'elle est, pour composer.
    'loggia/scenarios/arreter': ('ouverte', 'scenario'),
    # ASSERTION MODIFIÉE (14/12, ADR 0411) : l'acces a Home Assistant - lire (comptes, jetons, refus), puis revoquer un jeton
    # longue duree, designe par une reference opaque. Les deux sont reservees aux administrateurs.
    'loggia/acces/etat': ('admin', ''),
    'loggia/acces/revoquer': ('admin', 'jeton'),
    'loggia/wifi/etat': ('ouverte', ''),
    'loggia/wifi/lire': ('admin', ''),
    'loggia/wifi/regler': ('admin', 'reseau'),
    'loggia/scenarios/capturer': ('admin', 'familles ?piece ?portee'),
    'loggia/scenarios/config': ('admin', 'patch'),
    'loggia/scenarios/etat': ('ouverte', ''),
    'loggia/scenarios/lancer': ('ouverte', 'scenario'),
    'loggia/scenarios/ordre': ('ouverte', 'ordre'),
    'loggia/sirene/tester': ('ouverte', 'entity_id'),
    # ASSERTION MODIFIÉE (13/12, ADR 0405) : faire sonner le telephone d'une personne.
    'loggia/telephone/sonner': ('ouverte', 'person'),
    'loggia/telephones': ('ouverte', ''),
    'loggia/veilles/config': ('admin', 'patch'),
    'loggia/veilles/etat': ('ouverte', ''),
    'loggia/versions/liste': ('admin', ''),
    'loggia/versions/rendre': ('admin', 'version'),
    'loggia/volets/config': ('admin', 'patch'),
    'loggia/volets/etat': ('ouverte', ''),
    'loggia/volets/manoeuvres': ('ouverte', 'depuis entity_id'),
}


class _Hass:
    def __init__(self):
        self.commandes = {}
        self.data = {}

    async def async_add_executor_job(self, fonction, *args):
        return fonction(*args)


class _Connexion:
    def __init__(self):
        self.user = types.SimpleNamespace(id="u-registre", name="u-registre", is_admin=False, is_owner=False,
                                          permissions=None)
        self.erreurs = []
        self.resultats = []
        self.subscriptions = {}

    def send_result(self, mid, resultat=None):
        self.resultats.append((mid, resultat))

    def send_error(self, mid, code, message):
        self.erreurs.append((mid, code, message))

    def send_message(self, message):
        pass


class _Enfant:
    """Le mode enfant present : sa garde du code passe apres sa disponibilite."""

    async def async_etat(self, user=None):
        return {}


def _champs(gestionnaire) -> str:
    noms = []
    for cle in gestionnaire._ws_brut:
        if str(cle) == "type":
            continue
        noms.append(("?" if isinstance(cle, vol.Optional) else "") + str(cle))
    return " ".join(sorted(noms, key=lambda n: n.lstrip("?")))


def _niveau(hass, gestionnaire, nom) -> str:
    cx = _Connexion()
    try:
        retour = gestionnaire(hass, cx, {"id": 1, "type": nom})
        if asyncio.iscoroutine(retour):
            asyncio.run(retour)
    except Exception:  # noqa: BLE001 - la garde est passee, le reste n'importe pas ici
        pass
    codes = [code for _, code, _ in cx.erreurs]
    if "unauthorized" in codes:
        return "admin"
    if "code_admin_requis" in codes:
        return "code"
    return "ouverte"


@pytest.fixture
def inscrites(creer_store):
    module = charger("websocket_api")
    hass = _Hass()
    magasin = creer_store({"users": {}, "migrated": True, "shared": {}})
    module.async_register(hass, magasin, lambda nom: {"enfant": _Enfant()}.get(nom))
    return hass


def test_chaque_commande_garde_son_nom_son_niveau_et_ses_champs(inscrites):
    assert sorted(inscrites.commandes) == sorted(EPINGLE), "une commande est apparue ou a disparu"
    # ASSERTION MODIFIÉE (30/10, G2-1) : 57 + « C'est sorti » + qui recoit quoi (ADR 0301).
    # ASSERTION MODIFIÉE (06/11, étape 8) : 59 -> 60, `loggia/scenarios/capturer` (la maison telle qu'elle est).
    # ASSERTION MODIFIÉE (07/11, étape 11) : 60 -> 63, les rappels (etat, poser, annuler).
    # ASSERTION MODIFIÉE (09/11, ADR 0340) : 63 -> 64, les montees en temperature.
    # ASSERTION MODIFIÉE (11/11, ADR 0344) : 64 -> 65, Spotify (l'enceinte, puis la playlist).
    # ASSERTION MODIFIÉE (11/11, ADR 0346) : 65 -> 66, les playlists Spotify, que Spotify joue ou non.
    # ASSERTION MODIFIÉE (21/11, ADR 0387) : 66 -> 68, le planning des purificateurs (etat, regler).
    # ASSERTION MODIFIÉE (13/12, ADR 0401, M15) : 68 -> 71, les taches qui reviennent.
    # ASSERTION MODIFIÉE (13/12, ADR 0404) : 71 -> 73, la simulation de presence (etat, config).
    # ASSERTION MODIFIÉE (13/12, ADR 0405) : 73 -> 75, faire sonner un telephone (liste, sonner).
    # ASSERTION MODIFIÉE (14/12, ADR 0408) : 75 -> 76, arreter le script qu'un scenario lie a lance ; 76 -> 79, le Wi-Fi des
    # invites (etat, lire, regler).
    # ASSERTION MODIFIÉE (14/12, ADR 0411) : 79 -> 81, l'acces a Home Assistant (etat, revoquer).
    # ASSERTION MODIFIÉE (14/12, ADR 0412) : 81 -> 83, le carnet des remplacements (etat, noter).
    # ASSERTION MODIFIÉE (14/12, ADR 0413) : 83 -> 85, le confort par épisodes (etat, config).
    assert len(inscrites.commandes) == 85
    for nom, gestionnaire in sorted(inscrites.commandes.items()):
        niveau, champs = EPINGLE[nom]
        assert _niveau(inscrites, gestionnaire, nom) == niveau, nom + " a change de niveau d'acces"
        assert bool(getattr(gestionnaire, "_exige_admin", False)) == (niveau == "admin"), nom
        assert _champs(gestionnaire) == champs, nom + " a change de champs"
