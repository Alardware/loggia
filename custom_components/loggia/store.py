"""Stockage de la configuration Loggia, par utilisateur Home Assistant.

Remplace le localStorage du navigateur, qui est lie a l'appareil ET a l'origine :
une meme personne n'y retrouve pas ses reglages selon qu'elle passe par l'IP
locale ou par Nabu Casa. Ici la configuration suit l'utilisateur.

Le dashboard etant celui de la MAISON, ses reglages vivent dans une section
commune a tous les comptes ; ne restent propres a chacun que ceux qui dependent
de l'appareil devant lequel on se trouve (voir PERSONAL_KEYS).

SEUL un administrateur Home Assistant ecrit dans cette section commune. Les
autres comptes n'ecrivent que la leur : ils gardent leurs preferences sans
pouvoir toucher au dashboard du foyer. L'identite ET le role viennent de la
connexion WebSocket authentifiee, jamais d'un champ envoye par le client.
Voir websocket_api.py.
"""
from __future__ import annotations

import asyncio
import copy
import json
import logging
import time
from typing import Any, Callable

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from . import appareils, profils, versions
from .code_admin import CLE_CLAIR, CLE_HACHE, code_valide, enregistrement_valide, hacher, longueur_de
from .eau_calcul import garder_fermer_sur_fuite
from .refus import RefusNomme

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = "loggia_dashboard_config"
STORAGE_VERSION = 1
# La version des DONNEES, rangee dans le fichier sous `schema` (28/10, ADR
# 0280). `STORAGE_VERSION` est celle du format de Home Assistant : la changer
# rendrait le fichier illisible a une version precedente de Loggia. Les
# reprises d'un fichier ancien se font une fois chacune, dans l'ordre
# (`_migrer_schema`) ; un fichier sans `schema` les rejoue toutes — elles ne
# changent rien a un fichier deja a jour.
SCHEMA = 2

# Nom porte par le fichier avant que le projet ne s'appelle Loggia. Une
# installation existante a toute sa configuration dedans — pieces, entites,
# profils : demarrer sur un fichier vide reviendrait a l'effacer. On le reprend
# une fois, puis on n'y touche plus.
ANCIEN_STORAGE_KEY = "orion_dashboard_config"
# Meme chose pour les cles elles-memes : `orion_rooms` devient `loggia_rooms`.
ANCIEN_PREFIXES = (("orion_", "loggia_"), ("orion-", "loggia-"))

# Cles refusees a l'enregistrement, quoi qu'envoie le client.
#
# Le code administrateur, en clair puis hache, ne s'ecrit pas par la
# configuration : il passe par sa propre commande (`loggia/pin/definir`,
# administrateurs seulement) qui le hache avant de le ranger. Entre le 03/09
# et le 18/09 il etait accepte en clair, au nom d'un code identique sur tous
# les appareils — ce qui reste vrai : il vit dans la partie commune, hache.
FORBIDDEN_KEYS: frozenset[str] = frozenset({CLE_CLAIR, CLE_HACHE})
# Ce qui ne sort JAMAIS du magasin, meme pour un administrateur : le client
# apprend seulement si un code est defini (`loggia_admin_pin_defini`).
SECRETES: frozenset[str] = frozenset({CLE_CLAIR, CLE_HACHE})
# Ce que la lecture de la configuration ne rend pas non plus, sans etre
# secret : les tables que tiennent les rappels et les minuteurs (audit du
# 12/11, S3). Chacune a sa commande (`rappels/etat`, `minuteurs/etat`), qui ne
# rend a un compte que SES rappels et les minuteurs qu'il peut piloter ; par
# `config/get`, tout compte lisait celles des autres, auteur (`par`) et
# entites hors de ses droits compris. Le client ne les lit jamais ici. Elles
# restent dans le magasin : les modules les lisent par `async_get_shared`, et
# les versions precedentes les gardent comme avant. Le dernier lancement de chaque scenario compose et ce qu'il a laisse
# derriere lui (lot F, ADR 0408, C30) les a rejoints : les entites touchees n'ont pas a sortir, l'ecran n'apprend que
# « toujours en place » par `scenarios/etat`, sous les droits du compte.
# Le Wi-Fi des invites (lot F, ADR 0408, C24) y est aussi : son mot de passe ne sort que par `wifi/lire`, aux administrateurs.
# Le compte des refus de connexion sur sept jours (lot I, ADR 0411, S7) aussi : leurs adresses ne sortent que par `acces/etat`,
# aux administrateurs.
# Le carnet des remplacements (lot J, ADR 0412, K18) aussi : trois cents lignes que chaque ecran n'a pas a recevoir a chaque lecture
# de la configuration ; il sort par `remplacements/etat`, sous les droits de lecture du compte.
HORS_LECTURE: frozenset[str] = frozenset({"loggia_rappels", "loggia_minuteurs", "loggia_scenarios_lancements", "loggia_wifi_invite",
                                          "loggia_acces_refus", "loggia_remplacements"})
# La configuration des alertes : « Fermer en cas de fuite » y vit, et ne
# s'ecrit que par sa commande etroite (`_set_locked`, eau_calcul.py).
CLE_ALERTES = "loggia_alertes"

# Le dashboard est celui de la MAISON : ses reglages sont communs a tous les
# comptes Home Assistant, sinon un telephone ou une tablette connectee sous un
# autre compte repart d'un ecran vide.
#
# Ne restent propres a chaque compte que les reglages lies a l'appareil devant
# lequel on se trouve : qui l'utilise, les marges de securite de son ecran, et
# quels panneaux y sont replies.
PERSONAL_KEYS: frozenset[str] = frozenset(
    {
        # Marges de securite de l'ecran et trace du dernier passage : elles
        # decrivent un appareil, pas la maison.
        "loggia-navoffset",
        "loggia-topoffset",
        "loggia-lastseen",
        # LE PROFIL ACTIF revient ici le 10/10. Il avait rejoint la maison le
        # 03/09 — « on veut se retrouver au meme endroit, quel que soit l'ecran
        # que l'on prend » —, et la consequence ne s'est vue qu'avec plusieurs
        # ecrans allumes a la fois : la tablette changeait de profil des que
        # l'ordinateur en changeait.
        #
        # « Si je modifie depuis mon PC avec le profil Nova, ca modifie sur la
        # tablette aussi, qui est sur un autre profil — chaque profil pour la
        # personnalisation est independant. »
        #
        # Un profil dit QUI REGARDE CET ECRAN. Et c'est lui qui permet aux
        # reglages ranges par profil (le menu) de separer deux personnes :
        # indexes sur un profil commun, ils ne separaient rien.
        #
        # Miroir exact de `PERSONNELLES` dans src/state.js : les deux listes
        # doivent dire la meme chose.
        "loggia_active_user",
    }
)
# Sans separateur, a dessein : les cles en place — `loggia-secpanel`,
# `loggia-objpanel`, `loggia-parpanel`, `loggia-enpanel`, `loggia-reglespanel`
# — finissent par « panel » mais pas par « -panel ». Exiger le tiret les
# ferait toutes basculer du cote commun, et chacun retrouverait les panneaux
# replies de quelqu'un d'autre. Le revers est qu'une future cle PARTAGEE
# nommee « ...panel » deviendrait personnelle sans avertissement : a garder
# en tete au moment de nommer.
PERSONAL_SUFFIXES: tuple[str, ...] = ("panel",)

# Cles de la maison qu un compte ordinaire a le droit d ecrire.
#
# OU PASSE LA FRONTIERE (01/10)
#
# « Meme si je ne suis pas administrateur je dois pouvoir enregistrer ma
# disposition des cartes, ce n est pas un privilege admin. » Il a raison, et la
# ligne etait mal tracee : elle separait ce qui est COMMUN de ce qui est propre
# a un appareil, alors que la vraie question est ce qu une erreur coute.
#
# Reste reserve aux administrateurs ce qui CONFIGURE la maison : quelles
# pieces, quels appareils, quelles cameras, quels profils, quelle alarme. S y
# tromper casse le dashboard de tout le foyer, et il faut un compte qui en
# reponde. `loggia_users` surtout, qui porte les roles : c etait le vrai
# danger, et il ne bouge pas.
#
# Sont ouverts a tous l AGENCEMENT et l APPARENCE. Ils ne cassent rien : on
# deplace des cartes, on change un theme. Au pire quelqu un range autrement, et
# le suivant range a nouveau — exactement ce que deux administrateurs peuvent
# deja se faire. Les refuser n ajoutait aucune securite ; ca rendait seulement
# le dashboard inutilisable depuis un compte ordinaire, avec un refus a chaque
# sortie du mode edition.
#
# `loggia_active_user` dit QUI se sert du dashboard en ce moment. Elle
# appartient a la maison depuis le 03/09 — on veut se retrouver au meme
# endroit quel que soit l ecran que l on prend — mais la refuser aux comptes
# ordinaires empecherait une tablette de famille de changer de profil, ce qui
# est son usage premier.
#
# Ce n est pas une porte derobee. Les profils Loggia ne sont pas une frontiere
# de securite : ils ne changent rien aux droits Home Assistant, et le composant
# le dit deja ailleurs.

# Ou se posent les cartes, dans quel ordre, de quelle taille, et par format
# d ecran. `loggia_histo` archive ces memes agencements : le separer de ce
# qu il archive ferait echouer une sortie d edition sur deux.
#
# Les trois dernieres rangent le MENU, et elles l ont rejoint le 10/10 : quelles
# vues y figurent, lesquelles sont remises, dans quel ordre. Elles sont arrivees
# avec leur passage du stockage de l appareil a la configuration — sans cela, un
# compte ordinaire aurait vu son menu revenir au rechargement, le symptome meme
# que la note d APPARENCE decrit plus bas.
#
# Elles sont ici et non dans la configuration de la maison parce qu une erreur
# n y coute rien : une vue masquee se reaffiche. Elles ne decident ni de ce que
# Loggia COMMANDE, ni de ce qui EXISTE — creer une vue perso
# (`loggia_customviews`) reste reserve, puisqu une vue perso decide de ce
# qu elle montre.
AGENCEMENT: frozenset[str] = frozenset(
    {
        "loggia_accueil",
        "loggia_histo",
        "loggia_roomlayout",
        "loggia_objlayout",
        "loggia_coverlayout",
        "loggia_enlayout",
        "loggia_seclayout",
        "loggia_camdispo",
        "loggia_vuepieces",
        "loggia_scnordre",
        "loggia_epingles",
        # Les playlists Spotify qu un profil a decochees (ADR 0345) : une coche
        # se remet, rien ne s y commande.
        "loggia_spotify_cachees",
        # La liste que les Rappels du rail montrent, quand il y en a plusieurs
        # (ADR 0401) : un filtre d'affichage, qui se retire d'un geste.
        "loggia_rappelfiltre",
        "loggia-hiddenviews",
        "loggia-shownviews",
        "loggia-vueordre",
    }
)

# Ce a quoi le dashboard ressemble. Rien ici ne decide de ce qu il COMMANDE.
#
# Le glyphe choisi pour une entite (`loggia_icones`) et le quart de tour du
# plan du robot (`loggia_vacrot`) l ont rejointe le 03/10. Ils etaient restes
# reserves faute d avoir ete ranges, pas par decision : ils ne font que
# remplacer un dessin ou tourner une image, et une erreur ne coute rien — on
# rend l icone d origine, on tourne encore d un quart. Refuses, le geste
# s affichait, un message le disait non enregistre, et il disparaissait au
# rechargement. Leur voisine `loggia_vacplan` ne suit pas : associer une
# couleur du plan a une piece decide de ce que le robot nettoie.
APPARENCE: frozenset[str] = frozenset(
    {
        "loggia_look",
        "loggia-theme",
        "loggia-mode",
        "loggia-navbar",
        "loggia-wxfx",
        "loggia-langue",
        "loggia_icones",
        "loggia_vacrot",
        # L'apparence par profil, et par ecran qui la veut (ADR 0223).
        "loggia_apparence",
    }
)

# `loggia_appareils` (ADR 0220) : la fiche de l'ecran ou l'on se trouve, et le
# profil qu'il regarde. Ouverte pour la meme raison que `loggia_active_user`,
# mais elle ne s'ecrit jamais d'un bloc : `appareils.fusionner` n'y touche que
# les fiches envoyees.
OUVERTES_A_TOUS: frozenset[str] = (
    frozenset({"loggia_active_user", appareils.CLE_APPAREILS}) | AGENCEMENT | APPARENCE
)

# Le signal aux ecrans abonnes (ADR 0067) : le compte et les cles qui ont
# change, jamais les valeurs. Par le repartiteur interne, pas par le bus —
# un evenement de bus finirait dans l'enregistreur, et Home Assistant reserve
# `subscribe_events` aux administrateurs pour ce qui n'est pas a lui.
SIGNAL_CONFIG = "loggia_configuration_changee"


def est_personnelle(key: str) -> bool:
    """Cette cle reste-t-elle attachee a un seul compte ?"""
    return key in PERSONAL_KEYS or key.endswith(PERSONAL_SUFFIXES)

# Garde-fous de taille : une configuration Loggia complete pese quelques dizaines
# de Ko. Au-dela, c'est une erreur ou un abus — on refuse plutot que de laisser
# grossir un fichier du dossier .storage.
MAX_KEYS_PER_USER = 128
MAX_VALUE_BYTES = 256 * 1024
MAX_TOTAL_BYTES = 1024 * 1024


def _cles_changees(avant: dict, apres: dict) -> list[str]:
    """Les cles dont la valeur differe entre deux etats — ajoutees, retirees
    ou modifiees. Une ecriture qui ne change rien ne signale rien."""
    return sorted(k for k in set(avant) | set(apres) if avant.get(k) != apres.get(k))


def _taille(contenu: dict) -> int:
    """Poids JSON d'un dictionnaire de reglages, en octets.

    Sert a mesurer ce qui est CONSERVE, pas ce qui arrive : une suite de petites
    requetes acceptees une a une peut laisser un fichier enorme.
    """
    try:
        return len(json.dumps(contenu, ensure_ascii=False).encode("utf-8"))
    except (TypeError, ValueError) as err:
        # Non serialisable : refuse ICI, clairement. Rendre 0 contournait les
        # plafonds et laissait la sauvegarde echouer plus loin (audit 18/09).
        raise ValueError("valeur non serialisable") from err


class MaisonReserveeError(PermissionError):
    """Un compte non administrateur a tente d'ecrire un reglage de la maison.

    Distincte de `ValueError`, que la couche WebSocket traduit en
    « format invalide » : ce n'est pas la forme du message qui pose
    probleme, c'est le droit de l'ecrire. Le client doit pouvoir faire la
    difference pour le dire clairement.
    """


class MagasinIllisibleError(RuntimeError):
    """Le fichier de configuration n'a pas pu etre lu, ni mis de cote (ADR 0280)."""


class LoggiaStore:
    """Acces au fichier de configuration, avec cache memoire."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._ancien: Store = Store(hass, STORAGE_VERSION, ANCIEN_STORAGE_KEY)
        self._data: dict[str, Any] | None = None
        # `async_save` serialise le dictionnaire dans un executor pendant que la
        # boucle continue de tourner. Sans verrou, une seconde ecriture — un
        # autre onglet, un autre appareil — mute le MEME objet en cours de
        # serialisation. Le cycle charger / fusionner / ecrire est donc exclusif.
        self._lock = asyncio.Lock()
        # Pour signaler ce qui change aux ecrans abonnes (ADR 0067).
        self.hass = hass
        # Les versions precedentes, dans un fichier a part (ADR 0285).
        self._versions = versions.Versions(Store(hass, versions.STORAGE_VERSION, versions.STORAGE_KEY), hass)

    async def _load(self) -> dict[str, Any]:
        if self._data is None:
            # Un seul chargement, meme quand lecteurs et ecrivains arrivent
            # ensemble au demarrage : sans ce verrou, le dernier arrive
            # ecrasait le cache avec une version d'avant l'ecriture de l'autre.
            verrou = self.__dict__.setdefault("_chargement", asyncio.Lock())
            async with verrou:
                if self._data is None:
                    await self._charger_une_fois()
        return self._data

    async def _charger_une_fois(self) -> None:
        raw = await self._lire_fichier()
        renomme = False
        if raw is not None and (not isinstance(raw, dict) or not raw):
            raw = None
        if raw is None and not getattr(self, "_illisible", False):
            raw, renomme = await self._reprendre_ancien()
        if not isinstance(raw, dict):
            raw = {}
        raw.setdefault("users", {})
        if not isinstance(raw["users"], dict):
            raw["users"] = {}
        raw.setdefault("shared", {})
        if not isinstance(raw["shared"], dict):
            raw["shared"] = {}
        # ORDRE IMPORTANT : la remontee d'abord, le menage ensuite.
        # `_migrer` prend la configuration d'un compte pour en faire
        # celle de la maison ; purger avant elle effacerait la seule
        # copie existante, et le dashboard repartirait vide.
        repris = await self._migrer_schema(raw)
        # Un fichier d'une version plus recente (None) n'est pas touche du
        # tout : ni reprise, ni menage.
        menage = self._purger_ombres(raw) if repris is not None else False
        if (repris or menage or renomme) and not getattr(self, "_illisible", False):
            await self._ecrire(raw)
        self._data = raw

    async def _lire_fichier(self) -> Any:
        """Le fichier tel que Home Assistant le lit — ou None, sans jamais le
        perdre (28/10, ADR 0280).

        Un JSON abime, Home Assistant le met lui-meme de cote (`.corrupt.<date>`)
        et rend None. Mais une autre panne de lecture — droits, disque, version
        de format inconnue — levait ici, et toutes les commandes `config/*`
        echouaient a chaque appel. Desormais le magasin repart VIDE : le fichier
        illisible est d'abord COPIE a cote (`<fichier>.corrupt.<horodatage>`),
        jamais deplace. Tant que la copie n'est pas faite, rien ne s'ecrit :
        la premiere sauvegarde ecraserait la seule version de la configuration.
        """
        self._illisible = False
        try:
            return await self._store.async_load()
        except Exception:  # noqa: BLE001 — repartir vide plutot que tout bloquer
            _LOGGER.exception("Loggia : la configuration n'a pas pu etre lue, le magasin repart vide")
        copie = await self._mettre_de_cote()
        if copie is None:
            self._illisible = True
            _LOGGER.error("Loggia : le fichier illisible n'a pas pu etre copie : rien ne sera ecrit "
                          "par-dessus avant le prochain redemarrage")
        elif copie:
            _LOGGER.warning("Loggia : le fichier illisible est garde sous %s", copie)
        return None

    async def _mettre_de_cote(self) -> str | None:
        """Copie le fichier illisible a cote de lui. Rend son chemin, '' s'il
        n'y avait pas de fichier a copier, None si la copie a echoue. Le
        fichier des versions fait de meme (`versions.copier_a_cote`)."""
        return await versions.copier_a_cote(getattr(self, "hass", None), self._store)

    async def _ecrire(self, contenu: dict[str, Any], *, compte: str | None = None, garder: bool = True) -> None:
        """La seule porte vers le fichier. Fermee tant qu'un fichier illisible
        n'a pas ete mis de cote (ADR 0280).

        Avant d'ecrire, ce qui est sur le disque est garde dans les versions
        precedentes (ADR 0285) - au plus une copie par quart d'heure. Une
        copie qui echoue ne retient JAMAIS l'ecriture : elle se saute, et le
        journal le dit. `compte` : le nom Home Assistant de qui ecrit, s'il
        est connu."""
        if getattr(self, "_illisible", False):
            raise MagasinIllisibleError(
                "configuration illisible et non copiee : rien n'est ecrit avant le prochain redemarrage")
        if garder:
            await self._garder_version(compte)
        await self._store.async_save(contenu)

    async def _garder_version(self, compte: str | None) -> None:
        """Le cache EST le disque : il n'est remplace qu'une fois l'ecriture
        faite. Au premier chargement (cache vide), rien a garder."""
        gardien = getattr(self, "_versions", None)
        avant = getattr(self, "_data", None)
        if gardien is None or avant is None:
            return
        await gardien.async_garder(avant, compte=compte)

    async def _migrer_schema(self, raw: dict[str, Any]) -> bool | None:
        """Les reprises d'un fichier ancien, chacune une fois, dans l'ordre
        (28/10, ADR 0280 — un bloc sans version en tenait lieu).

        1. la remontee d'une configuration de compte vers la maison (`_migrer`) ;
        2. le code administrateur en clair devenu un hache (`_migrer_code`).

        La version gagnee est notee dans `schema` ; elle part avec la prochaine
        ecriture, et seule une reprise qui change quelque chose fait ecrire —
        un fichier deja a jour n'est pas reecrit pour une etiquette. Un
        fichier d'une version PLUS recente de Loggia (retour arriere) n'est
        pas touche : ses donnees sont peut-etre d'une forme que ce code ignore
        (None).
        """
        depuis = raw.get("schema")
        if isinstance(depuis, bool) or not isinstance(depuis, int) or depuis < 0:
            depuis = 0
        if depuis > SCHEMA:
            _LOGGER.warning("Loggia : configuration d'une version plus recente (%d), elle est lue sans reprise", depuis)
            return None
        change = False
        if depuis < 1:
            change = self._migrer(raw) or change
        if depuis < 2:
            change = self._migrer_code(raw, await self._hache_a_migrer(raw)) or change
        raw["schema"] = SCHEMA
        return change

    async def _reprendre_ancien(self) -> tuple[dict[str, Any], bool]:
        """Reprend la configuration ecrite sous l'ancien nom du projet.

        L'ancien fichier n'est pas efface : le nouveau est ecrit a cote, et une
        version precedente du dashboard retrouverait la sienne intacte. Le cout
        est un fichier orphelin dans `.storage`, la contrepartie est qu'un
        retour arriere ne perd rien.
        """
        ancien = getattr(self, "_ancien", None)
        if ancien is None:
            return {}, False
        try:
            data = await ancien.async_load()
        except Exception:  # noqa: BLE001 — un ancien fichier illisible ne doit rien bloquer
            _LOGGER.warning("Loggia : ancienne configuration illisible, elle est ignoree")
            return {}, False
        if not isinstance(data, dict) or not data:
            return {}, False
        _LOGGER.info("Loggia : reprise de la configuration ecrite sous le nom Orion")
        return self._renommer_cles(data), True

    @staticmethod
    def _renommer_cles(data: dict[str, Any]) -> dict[str, Any]:
        """`orion_rooms` devient `loggia_rooms`, partout ou une cle est stockee."""

        def renomme(cle: str) -> str:
            # `orion-skyorion` portait deux fois le nom du projet : changer le
            # prefixe ne suffit pas a lui donner son nouveau nom.
            if cle == "orion-skyorion":
                return "loggia-ciel"
            for avant, apres in ANCIEN_PREFIXES:
                if cle.startswith(avant):
                    return apres + cle[len(avant):]
            return cle

        sortie: dict[str, Any] = dict(data)
        users = data.get("users")
        if isinstance(users, dict):
            sortie["users"] = {
                uid: ({renomme(k): v for k, v in reglages.items()} if isinstance(reglages, dict) else reglages)
                for uid, reglages in users.items()
            }
        partage = data.get("shared")
        if isinstance(partage, dict):
            sortie["shared"] = {renomme(k): v for k, v in partage.items()}
        return sortie

    @staticmethod
    def _migrer(raw: dict[str, Any]) -> bool:
        """Fait remonter une configuration deja en place vers la partie commune.

        Sans cela, activer le partage repartirait d'un dashboard vide : la
        configuration existante resterait prisonniere du compte qui l'a ecrite.
        On prend celle du compte le mieux garni — c'est celui qui a fait la
        configuration — et on ne touche pas a ce qui serait deja commun.
        """
        # Un marqueur explicite, jamais deduit du contenu : une partie commune
        # vide est un etat LEGITIME (l'admin a tout efface), et s'en servir de
        # temoin ressusciterait au redemarrage suivant ce qu'il venait de
        # supprimer.
        if raw.get("migrated") or not raw["users"]:
            raw["migrated"] = True
            return False
        # Le compte le mieux garni, sans verifier qu'il est administrateur — le
        # role ne vit pas ici, `_migrer` ne voit que des configurations.
        #
        # En theorie, un compte non-admin qui se serait gonfle de cles avant la
        # migration verrait les siennes promues en commun. En pratique la
        # fenetre est nulle : sur une installation neuve, `raw["users"]` est
        # vide au premier chargement et le marqueur est pose avant qu'aucune
        # donnee n'existe. Ce chemin ne sert qu'a reprendre l'ancien projet
        # prive, jamais une installation publique.
        #
        # Ecrit ici parce qu'un audit l'a releve, et que le prochain lecteur se
        # posera la meme question.
        source = max(
            raw["users"].values(),
            key=lambda c: len(c) if isinstance(c, dict) else 0,
        )
        raw["migrated"] = True
        if not isinstance(source, dict) or len(source) <= 1:
            return True
        raw["shared"] = {k: v for k, v in source.items() if not est_personnelle(k)}
        # La source garde sinon une copie de chaque cle remontee — et cette
        # copie, prioritaire a la lecture, masquerait pour ce compte toute mise
        # a jour faite ensuite par un autre.
        for cle in raw["shared"]:
            source.pop(cle, None)
        _LOGGER.info(
            "Loggia : %d reglages remontes vers la configuration commune",
            len(raw["shared"]),
        )
        return True

    async def _hache_a_migrer(self, raw: dict[str, Any]) -> dict[str, Any] | None:
        """Le hache du code en clair d'avant le 18/09, calcule HORS de la boucle.

        Cent mille tours de PBKDF2 tenaient la boucle d'evenements arretee une
        centaine de millisecondes (97 a 118 ms en mediane, mesurees) au premier
        chargement d'un fichier ancien, quand l'ADR 0045 veut le hachage hors d'elle :
        `loggia/pin/definir` et `verifier` l'y envoyaient deja, la migration
        non (lot 15 de l'audit du 03/10). Appele APRES `_migrer`, dont la
        remontee peut apporter le clair d'une section de compte. None s'il n'y
        a rien a hacher : pas de clair, un clair illisible, un hache valide.
        """
        clair = raw["shared"].get(CLE_CLAIR)
        if clair is None or not code_valide(str(clair)) or enregistrement_valide(raw["shared"].get(CLE_HACHE)):
            return None
        hass = getattr(self, "hass", None)
        if hass is not None:
            return await hass.async_add_executor_job(hacher, str(clair))
        # Sans Home Assistant (un test) : l'executeur de la boucle, meme effet.
        return await asyncio.get_running_loop().run_in_executor(None, hacher, str(clair))

    @staticmethod
    def _migrer_code(raw: dict[str, Any], hache: dict[str, Any] | None) -> bool:
        """Le code administrateur en clair devient un hache, et disparait de partout.

        Un fichier ecrit avant le 18/09 porte `loggia_admin_pin` en clair dans
        la partie commune (et parfois dans des sections de compte, ombres
        d'avant le 03/09). On le hache une fois, on efface le clair, et l'on
        jette un hache abime : un enregistrement qu'on ne sait pas verifier ne
        vaut pas mieux que rien.
        """
        change = False
        clair = raw["shared"].pop(CLE_CLAIR, None)
        if clair is not None:
            change = True
            # Le hache vient de `_hache_a_migrer`, hors de la boucle ; None
            # quand le clair est illisible ou qu'un hache valide est deja la.
            if hache is not None:
                raw["shared"][CLE_HACHE] = hache
                _LOGGER.info("Loggia : code administrateur hache, l'ancien code en clair est efface")
        for reglages in raw["users"].values():
            if isinstance(reglages, dict):
                for cle in (CLE_CLAIR, CLE_HACHE):
                    if cle in reglages:
                        reglages.pop(cle, None)
                        change = True
        if CLE_HACHE in raw["shared"] and not enregistrement_valide(raw["shared"][CLE_HACHE]):
            raw["shared"].pop(CLE_HACHE, None)
            change = True
        return change

    @staticmethod
    def _purger_ombres(raw: dict[str, Any]) -> bool:
        """Retire des sections de compte tout ce qui appartient a la maison.

        `async_get_user` ignore deja ces cles a la lecture : le dashboard est
        donc juste des cette version, purge ou non. Ce menage sert a ce que le
        fichier dise la meme chose que le code — sans lui, chaque section garde
        une liste de profils fantome, une de plus par compte, que personne ne
        lit et que le prochain lecteur du fichier prendra pour la verite.

        Rien n'est remonte vers le commun au passage, et c'est voulu. Trois
        appareils peuvent porter trois codes administrateur differents ; en
        choisir un reviendrait a tirer au sort. Le commun garde ce qu'il a, et
        ce qui lui manque se redonne une fois depuis un compte administrateur.
        """
        change = False
        for uid, reglages in list(raw["users"].items()):
            if not isinstance(reglages, dict):
                continue
            ombres = [k for k in reglages if not est_personnelle(k)]
            if not ombres:
                continue
            for cle in ombres:
                reglages.pop(cle, None)
            change = True
            _LOGGER.info(
                "Loggia : %d reglages de maison retires de la section du compte %s",
                len(ombres),
                uid[:8],
            )
        return change

    async def async_get_shared(self, key: str, default: Any = None) -> Any:
        """Une valeur de la partie commune, pour les modules serveur.

        Les alertes lisent ici : leur configuration appartient a la maison,
        pas a un compte. Bon marche — le fichier est en cache memoire.
        """
        data = await self._load()
        return data["shared"].get(key, default)

    async def async_set_shared(self, key: str, value: Any) -> None:
        """Ecriture SERVEUR d'une cle commune.

        Reservee aux modules du composant : le client, lui, passe par
        async_set_user qui verifie le role. Meme verrou que le reste.

        LES MEMES PLAFONDS QU'AILLEURS. Cette methode passait a cote : le
        controle de volume vivait dans `_set_locked`, sur le chemin du client,
        et les six commandes de configuration par module — volets, fenetres,
        presence, nuit, veilles, interrupteurs — arrivaient ici avec le contenu
        du client sans jamais y toucher. Le plafond referme en aout se
        rouvrait donc par une autre porte, celle-la meme qu'ont empruntee tous
        les modules ajoutes ensuite.

        Etre reserve aux administrateurs ne suffit pas : un plafond n'est pas
        la contre la malveillance, il est la pour qu'une boucle ou un client
        fautif ne laisse pas un fichier de plusieurs dizaines de Mo dans
        `.storage`, resserialise a chaque reglage.

        Le volume se mesure APRES ecriture, comme dans `_set_locked` : une
        suite de petits appels acceptes un a un laisse sinon passer n'importe
        quelle taille.
        """
        await self.async_modifier_shared(key, lambda _avant: value)

    async def async_modifier_shared(self, key: str, modifier: Callable[[Any], Any]) -> Any:
        """Lire, changer et ecrire une cle commune d'un seul tenant.

        Les modules lisaient leur configuration, la changeaient, puis
        l'ecrivaient par `async_set_shared` : la lecture se faisait HORS du
        verrou, et le cache n'est remplace qu'une fois le disque d'accord.
        Deux enregistrements partis ensemble relisaient donc la meme
        configuration, et le second effacait le premier — deux boutons d'une
        telecommande affectes coup sur coup, le premier perdu sans un mot
        (lot 15 de l'audit du 03/10).

        `modifier` recoit une COPIE de la valeur en place (None si elle
        manque) et rend la nouvelle ; ce qu'il leve n'ecrit rien. Il est
        SYNCHRONE, et ne rappelle pas le magasin : `asyncio.Lock` n'est pas
        reentrant, un appel d'ici a `async_set_shared` attendrait sa propre
        fin. La fusion reste celle de chaque module — un patch de
        `planning.volets` remplace toujours la table entiere, que l'ecran
        envoie entiere. Memes plafonds que `async_set_shared`, qui passe
        d'ailleurs par ici. Rend la valeur ecrite.
        """
        async with self._lock:
            data = await self._load()
            value = modifier(copy.deepcopy(data["shared"].get(key)))
            if asyncio.iscoroutine(value):
                value.close()
                raise TypeError("async_modifier_shared : une modification synchrone, pas une coroutine")
            taille_valeur = _taille({key: value})
            # Un plafond est un refus PREVISIBLE (audit du 03/10) : son code,
            # que l'ecran traduit, et la cle apres les deux-points quand il en
            # nomme une (refus.py). Le reste du message est pour le journal.
            if taille_valeur > MAX_VALUE_BYTES:
                raise RefusNomme(
                    "payload_too_large",
                    f"valeur trop volumineuse ({taille_valeur} > {MAX_VALUE_BYTES} octets)",
                    key,
                )
            commun = dict(data["shared"])
            commun[key] = value
            if len(commun) > MAX_KEYS_PER_USER:
                raise RefusNomme(
                    "payload_too_large",
                    f"trop de cles communes ({len(commun)} > {MAX_KEYS_PER_USER})",
                )
            taille = _taille(commun)
            if taille > MAX_TOTAL_BYTES:
                raise RefusNomme(
                    "payload_too_large",
                    f"stockage commun trop volumineux ({taille} > {MAX_TOTAL_BYTES} octets)",
                )
            nouveau = {**data, "shared": commun}
            await self._ecrire(nouveau)
            self._data = nouveau
            return value

    async def async_profil_du_compte(self, user_id: str, nom: str, is_admin: bool) -> dict[str, Any]:
        """Le profil Loggia de ce compte Home Assistant, relie ou cree d'office
        (ADR 0276, `profils.py`). N'ecrit que si la liste change, et le signale
        alors aux ecrans abonnes, qui relisent les profils.

        `user_id`, `nom` et `is_admin` viennent de la CONNEXION authentifiee :
        un compte ne relie ou ne cree que son propre profil."""
        async with self._lock:
            data = await self._load()
            avant = data["shared"].get(profils.CLE_PROFILS)
            index, liste, change = profils.profil_du_compte(avant, user_id, nom, is_admin)
            if change:
                commun = {**data["shared"], profils.CLE_PROFILS: liste}
                if _taille({profils.CLE_PROFILS: liste}) > MAX_VALUE_BYTES:
                    raise RefusNomme("payload_too_large", "trop de profils", profils.CLE_PROFILS)
                nouveau = {**data, "shared": commun}
                await self._ecrire(nouveau, compte=nom)
                self._data = nouveau
                self._signaler(None, communes=[profils.CLE_PROFILS])
            return {"index": index, "profils": liste, "cree": change}

    async def async_get_user(self, user_id: str) -> dict[str, Any]:
        """Configuration vue par un utilisateur : le commun, puis ses cles d'appareil.

        SEULE une cle PERSONNELLE peut couvrir la valeur commune. La regle a
        l'air evidente ; elle ne l'etait pas, et c'est ce qui a fait mentir le
        dashboard.

        La fusion s'ecrivait `{**shared, **perso}`, sans filtre. N'importe
        quelle cle restee dans la section d'un compte l'emportait donc sur la
        maison, definitivement :

        - un compte NON administrateur ecrit tout chez lui (voir _set_locked),
          et le dashboard pousse `loggia_users` de lui-meme pour y inscrire
          l'identifiant Home Assistant du profil reconnu. Une tablette
          connectee sous un compte ordinaire se figeait ainsi sur la liste des
          profils du jour ou elle avait servi, et plus rien de ce qui se faisait
          ailleurs ne l'atteignait. Vider le cache du navigateur n'y changeait
          rien : l'ombre etait sur le SERVEUR.
        - le code administrateur et le profil actif etaient personnels avant le
          03/09. Les copies ecrites avant cette date sont restees en place et
          masquaient toujours la valeur commune — un code par appareil, ce que
          le partage devait justement supprimer.

        Ce filtre rend le commun visible partout sans rien effacer.
        `_purger_ombres` fait ensuite le menage dans le fichier.
        """
        return self._vue(await self._load(), user_id)

    @staticmethod
    def _vue(data: dict[str, Any], user_id: str | None) -> dict[str, Any]:
        """Ce qu'un compte voit : la lecture ET la reponse d'une ecriture.
        Une seule fonction, sinon l'une oublie le filtre de l'autre — la
        reponse de `config/set` rendait le hache du code a tout compte
        (audit du 19/10)."""
        value = data["users"].get(user_id)
        perso = dict(value) if isinstance(value, dict) else {}
        couvre = {k: v for k, v in perso.items() if est_personnelle(k)}
        # Les secrets restent ici ; le client sait seulement s'il y a un code.
        # Les rappels et les minuteurs aussi : ils se lisent par leur commande,
        # sous les droits du compte (audit du 12/11, S3 ; HORS_LECTURE).
        commun = {k: v for k, v in data["shared"].items() if k not in SECRETES and k not in HORS_LECTURE}
        commun["loggia_admin_pin_defini"] = enregistrement_valide(data["shared"].get(CLE_HACHE))
        # Et combien de chiffres il compte, pour que le pave sache quand
        # verifier (ADR 0278) — jamais le code lui-meme. Une valeur ecrite par
        # un client ne compte pas : seul le hache la dit.
        commun.pop("loggia_admin_pin_longueur", None)
        longueur = longueur_de(data["shared"].get(CLE_HACHE)) if commun["loggia_admin_pin_defini"] else None
        if longueur:
            commun["loggia_admin_pin_longueur"] = longueur
        if appareils.CLE_APPAREILS in commun:
            commun[appareils.CLE_APPAREILS] = appareils.pour_l_ecran(commun[appareils.CLE_APPAREILS])
        return {**commun, **couvre}

    async def async_pour_diagnostics(self) -> dict[str, Any]:
        """Le contenu du magasin, pour `diagnostics.py` (ADR 0325), qui n'en garde que la FORME."""
        return await self._load()

    async def async_get_code_admin(self) -> dict[str, Any] | None:
        """L'enregistrement du code (sel, hache), ou None s'il n'a jamais ete defini."""
        data = await self._load()
        e = data["shared"].get(CLE_HACHE)
        return dict(e) if enregistrement_valide(e) else None

    async def async_set_code_admin(self, enregistrement: dict[str, Any]) -> None:
        """Range un enregistrement deja hache (code_admin.hacher). Jamais un code en clair."""
        if not enregistrement_valide(enregistrement):
            raise ValueError("enregistrement de code invalide")
        async with self._lock:
            data = await self._load()
            nouveau = {**data, "shared": {**data["shared"], CLE_HACHE: dict(enregistrement)}}
            await self._ecrire(nouveau)
            self._data = nouveau
            # Les ecrans n'apprennent que le fait, jamais le code (ADR 0067).
            self._signaler(None, communes=["loggia_admin_pin_defini", "loggia_admin_pin_longueur"])

    async def async_apprendre_longueur_code(self, sel: str, hache: str, longueur: int) -> bool:
        """Ajoute sa longueur a un code d'avant le 27/10 (ADR 0278).

        SOUS LE VERROU, et seulement si le code range est encore celui qui
        vient d'etre verifie (meme sel, meme hache) et n'a pas de longueur.
        La verification lit l'enregistrement, puis passe des dizaines de
        millisecondes dans PBKDF2 : un administrateur peut definir un nouveau
        code entre-temps. Reecrire l'enregistrement lu ramenerait l'ancien
        code — il rouvrirait l'Admin, et le nouveau ne marcherait plus."""
        if not isinstance(longueur, int) or isinstance(longueur, bool) or not 4 <= longueur <= 8:
            return False
        async with self._lock:
            data = await self._load()
            e = data["shared"].get(CLE_HACHE)
            if (not enregistrement_valide(e) or e.get("sel") != sel or e.get("hache") != hache
                    or longueur_de(e) is not None):
                return False
            nouveau = {**data, "shared": {**data["shared"], CLE_HACHE: {**e, "longueur": longueur}}}
            await self._ecrire(nouveau)
            self._data = nouveau
            self._signaler(None, communes=["loggia_admin_pin_longueur"])
            return True

    async def async_set_user(
        self,
        user_id: str,
        patch: dict[str, Any],
        *,
        replace: bool = False,
        is_admin: bool = False,
        compte: str | None = None,
    ) -> dict[str, Any]:
        """Fusionne (ou remplace) la configuration d'un utilisateur.

        Une valeur a None supprime la cle : c'est ainsi que le frontend efface un
        reglage sans avoir besoin d'une commande dediee.

        SEUL un administrateur Home Assistant ecrit dans la partie commune.
        Sans cette regle, n'importe quel compte authentifie pourrait vider ou
        reecrire la configuration de tout le foyer — et, en reecrivant
        `loggia_users`, se donner le role administrateur dans Loggia.

        Les autres comptes se voyaient jusqu'ici REROUTER vers leur propre
        section : leur reglage semblait pris, il l'etait meme, mais chez eux
        seuls. L'intention etait douce ; l'effet ne l'etait pas. Le dashboard
        pousse `loggia_users` de lui-meme, alors une tablette connectee sous un
        compte ordinaire se fabriquait une liste de profils privee des le
        premier chargement, puis s'y tenait — et vider le cache du navigateur
        n'y changeait rien, l'ombre etant sur le serveur.

        Un refus explicite vaut mieux qu'un enregistrement qui ne sert a
        personne : l'appelant apprend que ce reglage appartient a la maison, le
        fichier reste propre, et le meme dashboard s'affiche partout.

        `compte` : le nom Home Assistant de l'appelant, que porte la version
        precedente gardee avant l'ecriture (ADR 0285). Rien d'autre.
        """
        async with self._lock:
            return await self._set_locked(user_id, patch, replace=replace, is_admin=is_admin, compte=compte)

    async def _set_locked(
        self,
        user_id: str,
        patch: dict[str, Any],
        *,
        replace: bool,
        is_admin: bool,
        compte: str | None = None,
    ) -> dict[str, Any]:
        maison = sorted(
            k for k in patch
            if not est_personnelle(k) and k not in OUVERTES_A_TOUS
        )
        if maison and not is_admin:
            # Nomme les cles : le client saura lesquelles retirer, et le
            # journal dira pourquoi un reglage n'a pas pris.
            raise MaisonReserveeError(
                "reglages reserves aux administrateurs Home Assistant : "
                + ", ".join(maison)
            )
        data = await self._load()
        # `replace` ne remet a zero QUE la section de l'appelant. Vider la partie
        # commune effacerait le dashboard de tout le foyer sur un simple appel
        # d'un seul appareil ; pour retirer une cle commune, un administrateur
        # envoie explicitement sa valeur a None.
        if replace:
            perso: dict[str, Any] = {}
        else:
            value = data["users"].get(user_id)
            perso = dict(value) if isinstance(value, dict) else {}
        commun: dict[str, Any] = dict(data["shared"])

        # Les appareils ne s'ecrivent jamais d'un bloc (ADR 0220) : l'ecran
        # n'envoie que SA fiche, et la liste rangee la recoit. Les retirer tous
        # d'un `None` reste l'affaire d'un administrateur.
        if appareils.CLE_APPAREILS in patch:
            demande = patch[appareils.CLE_APPAREILS]
            if demande is None and not is_admin:
                raise MaisonReserveeError(
                    "reglages reserves aux administrateurs Home Assistant : "
                    + appareils.CLE_APPAREILS
                )
            if demande is not None:
                patch = {**patch, appareils.CLE_APPAREILS: appareils.fusionner(
                    commun.get(appareils.CLE_APPAREILS), demande,
                    compte=user_id, is_admin=is_admin,
                    maintenant=int(time.time() * 1000))}

        # « Fermer en cas de fuite » ne s'ecrit que par `loggia/eau/regle`
        # (chantier IoT, etape 3, passe bis, point 6) : Parametres envoie
        # `loggia_alertes` ENTIERE, depuis ce qu'il a lu a l'ouverture, et la
        # bascule de la popup, changee entre-temps, revenait a l'ancienne
        # valeur. Sous ce verrou, la valeur du disque reste.
        if CLE_ALERTES in patch:
            patch = {**patch, CLE_ALERTES: garder_fermer_sur_fuite(commun.get(CLE_ALERTES), patch[CLE_ALERTES])}

        for key, value in patch.items():
            if key in FORBIDDEN_KEYS:
                _LOGGER.warning("Loggia : cle refusee a l'enregistrement (%s)", key)
                continue
            # Le droit d'ecrire le commun, une fois pour les trois branches.
            # Il tenait auparavant a `is_admin` seul : la cle ouverte a tous
            # echappait bien au refus, mais l'aiguillage la rangeait quand meme
            # dans la section du compte — une ombre de plus, celle-la creee par
            # le correctif lui-meme.
            peut_commun = is_admin or key in OUVERTES_A_TOUS
            vers_commun = peut_commun and not est_personnelle(key)
            if value is None:
                # On efface des DEUX cotes : une cle ayant change de categorie
                # laisserait sinon une valeur orpheline, invisible mais agissante.
                perso.pop(key, None)
                if peut_commun:
                    commun.pop(key, None)
            elif vers_commun:
                commun[key] = value
                perso.pop(key, None)
            else:
                perso[key] = value
                # Meme raison en sens inverse : sans ce nettoyage, l'ancienne
                # valeur commune resterait visible par tous les autres comptes.
                if peut_commun:
                    commun.pop(key, None)

        if len(perso) > MAX_KEYS_PER_USER or len(commun) > MAX_KEYS_PER_USER:
            # Un plafond : son code, que l'ecran traduit (audit du 03/10).
            raise RefusNomme(
                "payload_too_large",
                f"trop de cles ({max(len(perso), len(commun))} > {MAX_KEYS_PER_USER})",
            )

        # Le plafond de taille ne portait que sur la requete recue. Apres fusion,
        # seul le NOMBRE de cles etait verifie : 128 cles de 256 Kio ecrites en
        # requetes separees passaient une a une et laissaient un fichier de
        # 32 Mio, resserialise et reecrit a chaque reglage modifie. Le volume
        # conserve se mesure donc ici, apres fusion, et non a l'entree.
        for nom, contenu in (("compte", perso), ("commun", commun)):
            taille = _taille(contenu)
            if taille > MAX_TOTAL_BYTES:
                raise RefusNomme(
                    "payload_too_large",
                    f"stockage {nom} trop volumineux ({taille} > {MAX_TOTAL_BYTES} octets)",
                )

        # Copie avant ecriture : le cache n'est remplace qu'une fois le disque
        # d'accord. Sans cela, une ecriture refusee laissait en memoire une
        # configuration jamais enregistree, que TOUTE ecriture suivante
        # retentait en vain (audit 18/09).
        nouveau = {**data, "users": {**data["users"], user_id: perso}, "shared": commun}
        await self._ecrire(nouveau, compte=compte)
        self._data = nouveau
        # Ce qui a VRAIMENT change, pour les autres ecrans (ADR 0067).
        avant_perso = data["users"].get(user_id)
        self._signaler(user_id,
                       perso=_cles_changees(avant_perso if isinstance(avant_perso, dict) else {}, perso),
                       communes=_cles_changees(data["shared"], commun))
        # La meme vue que la lecture : jamais les secrets (audit du 19/10).
        return self._vue(nouveau, user_id)

    async def async_versions(self) -> list[dict[str, Any]]:
        """Les versions precedentes, sans leur contenu (ADR 0285)."""
        async with self._lock:
            return await self._gardien().async_liste()

    async def async_rendre_version(self, ident: str, *, compte: str | None = None) -> dict[str, Any]:
        """Remet une version precedente, d'un bloc, sous le verrou (ADR 0285).

        AVANT le remplacement, l'etat actuel est garde - hors de la regle du
        quart d'heure -, pour qu'on puisse revenir sur le retour ; s'il ne
        peut pas l'etre, rien ne se remet. Ce qu'un retour laisse tel quel :
        `versions.GARDEES_AU_RETOUR`, et « Fermer en cas de fuite », qui ne
        change que par sa commande (`garder_fermer_sur_fuite`). Les ecrans et
        les modules l'apprennent comme apres une ecriture (`_signaler`)."""
        async with self._lock:
            data = await self._load()
            gardien = self._gardien()
            copie = await gardien.async_lire(ident)
            nouveau = versions.rendre(data, copie)
            commun = nouveau["shared"]
            if CLE_ALERTES in commun:
                commun[CLE_ALERTES] = garder_fermer_sur_fuite(data["shared"].get(CLE_ALERTES), commun[CLE_ALERTES])
            # Les plafonds de `_set_locked` : une copie les a passes le jour ou
            # elle a ete prise, mais le fichier des versions se lit du disque.
            for nom, contenu in [("commun", commun), *(("compte", c) for c in nouveau["users"].values())]:
                taille = _taille(contenu)
                if len(contenu) > MAX_KEYS_PER_USER or taille > MAX_TOTAL_BYTES:
                    raise RefusNomme("payload_too_large", f"stockage {nom} trop volumineux ({taille} octets)")
            if not await gardien.async_garder(data, compte=compte, motif=versions.MOTIF_RETOUR, forcer=True):
                raise RefusNomme("versions_indisponibles", "la configuration actuelle n'a pas pu etre gardee")
            await self._ecrire(nouveau, garder=False)
            self._data = nouveau
            communes = _cles_changees(data["shared"], commun)
            self._signaler(None, communes=communes)
            cles = set(communes)
            for uid in sorted(set(data["users"]) | set(nouveau["users"])):
                avant, apres = data["users"].get(uid), nouveau["users"].get(uid)
                perso = _cles_changees(avant if isinstance(avant, dict) else {}, apres if isinstance(apres, dict) else {})
                self._signaler(uid, perso=perso)
                cles.update(perso)
            # `cles` : ce que l'ecran du retour oublie de son stockage local
            # avant de se recharger (src/versions.js) - des noms, comme le signal.
            return {"rendue": ident, "cles": sorted(cles), "versions": await gardien.async_liste()}

    def _gardien(self) -> versions.Versions:
        gardien = getattr(self, "_versions", None)
        if gardien is None:
            raise RefusNomme("versions_indisponibles", "pas de fichier des versions")
        return gardien

    def _signaler(self, user_id: str | None, perso=(), communes=()) -> None:
        """Dit aux ecrans abonnes ce qui vient de changer — les CLES et le
        compte, jamais les valeurs : chacun relit ensuite sous ses propres
        droits (ADR 0067). Sans Home Assistant (un test), rien ne part."""
        perso, communes = list(perso), list(communes)
        if not perso and not communes:
            return
        hass = getattr(self, "hass", None)
        if hass is None:
            return
        try:
            from homeassistant.helpers.dispatcher import async_dispatcher_send

            async_dispatcher_send(hass, SIGNAL_CONFIG,
                                  {"user_id": user_id, "perso": perso, "communes": communes})
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia : le signal de configuration n'est pas parti")

    def signaler_communes(self, cles) -> None:
        """Un MODULE vient de changer des cles communes que les ecrans lisent EUX-MEMES par `config/get` — la description
        de la maison (`loggia_entities`), que la roue d'un robot modifie par `loggia/robots/scripts` (passe bis 2 de la tranche
        robots 2, 20/10). Les ecritures de module ne signalent rien d'ordinaire : leurs cles ne se lisent que par leurs
        commandes. Celle-la est une cle du client : les autres ecrans la relisent (ADR 0067)."""
        self._signaler(None, communes=[str(c) for c in cles if c])

    async def async_delete_user(self, user_id: str) -> None:
        """Efface les reglages propres a un compte.

        La configuration commune n'est PAS touchee : elle appartient a la
        maison, et l'effacer depuis un appareil viderait le dashboard de tous
        les autres.
        """
        async with self._lock:
            data = await self._load()
            if user_id in data["users"]:
                anciennes = data["users"][user_id]
                nouveau = {**data, "users": {k: v for k, v in data["users"].items() if k != user_id}}
                await self._ecrire(nouveau)
                self._data = nouveau
                self._signaler(user_id, perso=sorted(anciennes) if isinstance(anciennes, dict) else [])
