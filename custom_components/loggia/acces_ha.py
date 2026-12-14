"""L'accès à Home Assistant, pour l'administrateur (lot I, ADR 0411, S7 et S8).

Trois choses se lisent ici, et seul un administrateur les lit :

  * les COMPTES (comptes système exclus) : rôle, actif, connexion locale seulement, double authentification, nombre de
    sessions, dernière activité ;
  * les JETONS LONGUE DURÉE : nom du client, compte, création, dernière utilisation, dernière adresse, les inutilisés
    d'abord ;
  * les REFUS DE CONNEXION des sept derniers jours : Home Assistant n'en garde aucun historique, il écrit seulement une ligne
    dans son journal de bannissement. Un gestionnaire branché sur ce journal compte chaque refus (adresse, nombre, dernier
    essai, Internet ou local), garde sept jours et un plafond d'adresses, et n'envoie AUCUNE notification : Home Assistant
    prévient déjà lui-même.

Et un geste : RÉVOQUER un jeton longue durée. Il est séparé de la lecture, réservé à un administrateur, journalisé, et il ne
touche jamais à une session ordinaire (jeton de rafraîchissement normal) ni au jeton qui porte la connexion en cours : un
administrateur ne se coupe pas lui-même de Home Assistant.

CE QUI NE SORT JAMAIS DU SERVEUR : un jeton, son hachage, sa clé de signature, l'identifiant de jeton de Home Assistant. Pour
désigner un jeton à révoquer, l'écran n'a qu'une RÉFÉRENCE opaque, calculée avec une clé tirée au chargement du module : le
serveur la retrouve parmi les jetons longue durée qui existent encore, ou refuse. Les adresses des refus restent dans le
magasin du serveur (`store.HORS_LECTURE`, `versions.GARDEES_AU_RETOUR`) et ne sortent que par `acces/etat`, aux
administrateurs. L'adresse demandée, l'agent et l'adresse web que Home Assistant écrit dans sa ligne de journal ne sont pas
gardés : seule l'adresse de celui qui s'est vu refuser l'est.

Le paquet de Home Assistant n'est pas installé sur la machine où Loggia se construit : ses champs d'authentification (compte,
jeton, groupes, double authentification) sont donc lus un par un, défensivement, avec les noms que son stockage écrit. Un champ
absent ou d'une autre forme ne montre rien ; il n'est jamais deviné.
"""
from __future__ import annotations

import hashlib
import hmac
import inspect
import ipaddress
import logging
import math
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from .refus import RefusNomme

_LOGGER = logging.getLogger(__name__)

# La clé du magasin commun : les refus comptés. Hors de la lecture de la configuration, hors des copies des versions.
CLE = "loggia_acces_refus"
MODULE = "acces_ha"

# Le journal où Home Assistant écrit le refus d'une connexion et le bannissement d'une adresse.
LOGGER_BANNISSEMENT = "homeassistant.components.http.ban"

JOURS_REFUS = 7                    # ce que la page montre, et ce qui est gardé
PLAFOND_ADRESSES = 200             # au-delà, les adresses les plus anciennes s'en vont
COMPTE_JOUR_MAX = 100_000          # un jour d'une adresse ne grossit pas sans fin
JOURS_INUTILISE = 90               # un jeton longue durée ni créé ni utilisé depuis ce temps est « inutilisé »
INTERVALLE_ECRITURE_S = 600        # le compte est écrit au plus toutes les dix minutes, et à l'arrêt
LONGUEUR_REF = 24                  # la référence opaque d'un jeton : 24 caractères hexadécimaux
MAX_COMPTES = 200
MAX_JETONS = 300
LONGUEUR_NOM_MAX = 80

# Les types de jeton de Home Assistant (auth/models.py), tels qu'ils sont écrits dans son stockage.
JETON_NORMAL = "normal"
JETON_LONGUE_DUREE = "long_lived_access_token"
GROUPE_ADMIN = "system-admin"
GROUPE_LECTURE = "system-read-only"

CODE_INCONNU = "not_found"
CODE_EN_COURS = "jeton_en_cours"
CODE_CONNEXION_INCONNUE = "connexion_inconnue"
CODE_INDISPONIBLE = "not_available"
CODE_NON_ADMIN = "unauthorized"
CODE_ECHEC = "revocation_impossible"


class RefusAcces(RefusNomme):
    """Un refus qui porte son code. Le message est écrit pour le journal : il ne nomme jamais un jeton ni un compte."""


# ── Ce qui se calcule, sans Home Assistant ──────────────────────────────────

def _jour(instant: float) -> str:
    return datetime.fromtimestamp(instant, timezone.utc).strftime("%Y-%m-%d")


_FORME_JOUR = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def jours_valides(maintenant: float, jours: int = JOURS_REFUS) -> list[str]:
    """Les jours (UTC, aujourd'hui compris) que la page montre : du plus ancien au plus récent."""
    aujourdhui = datetime.fromtimestamp(maintenant, timezone.utc).date()
    return [(aujourdhui - timedelta(days=k)).isoformat() for k in range(jours - 1, -1, -1)]


def normaliser_adresse(brut: Any) -> str | None:
    """Une adresse IP lisible, écrite d'une seule façon, ou None. Une adresse IPv4 portée par de l'IPv6 redevient IPv4."""
    if not isinstance(brut, str) or not 2 <= len(brut) <= 64:
        return None
    try:
        adresse = ipaddress.ip_address(brut.split("%", 1)[0])
    except ValueError:
        return None
    mappee = getattr(adresse, "ipv4_mapped", None)
    return str(mappee if mappee is not None else adresse)


def est_internet(adresse: str) -> bool:
    """Vrai si l'adresse est joignable depuis Internet. Privée, boucle locale, lien local, partage d'opérateur ou
    réservée : c'est le réseau de la maison, ou un réseau superposé à elle."""
    try:
        a = ipaddress.ip_address(adresse)
    except ValueError:
        return False
    mappee = getattr(a, "ipv4_mapped", None)
    if mappee is not None:
        a = mappee
    return bool(a.is_global)


_PREFIXE_REFUS = "Login attempt or request with invalid authentication from "
_MARQUE_ADRESSE_WEB = " Requested URL: '"
_FIN_ADRESSE = re.compile(r"\(([^()\s]+)\)\.?\s*$")
_BANNISSEMENT = re.compile(r"^Banned IP (\S+) for too many login attempts\s*$")
_LECTURE_MAX = 600


def analyser(message: Any) -> tuple[str, str] | None:
    """Une ligne du journal de bannissement : `("refus", adresse)`, `("ban", adresse)`, ou None si elle n'en est pas une.

    La ligne d'un refus porte, dans l'ordre, le nom d'hôte de l'adresse, l'adresse entre parenthèses, puis l'adresse web
    demandée et l'agent. Seule l'adresse de celui qui s'est vu refuser est lue : le nom d'hôte, l'adresse web et l'agent
    viennent du réseau, ils ne sont ni gardés ni cités. L'adresse est la dernière parenthèse AVANT l'adresse web demandée ;
    un nom d'hôte qui imiterait cette forme pourrait fausser le compte d'une adresse, jamais autre chose."""
    if not isinstance(message, str):
        return None
    if message.startswith(_PREFIXE_REFUS):
        reste = message[len(_PREFIXE_REFUS):len(_PREFIXE_REFUS) + _LECTURE_MAX]
        coupe = reste.find(_MARQUE_ADRESSE_WEB)
        zone = reste if coupe < 0 else reste[:coupe]
        trouve = _FIN_ADRESSE.search(zone)
        adresse = normaliser_adresse(trouve.group(1)) if trouve else None
        return ("refus", adresse) if adresse else None
    ban = _BANNISSEMENT.match(message[:_LECTURE_MAX])
    if ban:
        adresse = normaliser_adresse(ban.group(1))
        return ("ban", adresse) if adresse else None
    return None


class RegistreRefus:
    """Les refus de connexion, adresse par adresse, un compte PAR JOUR : sept jours, un plafond d'adresses.

    Pas de table d'évènements : un tableau de jours suffit à dire « combien en sept jours », « quand le dernier », et il ne
    grossit pas avec une attaque. Pas de verrou ici : celui qui l'appelle tient le sien."""

    def __init__(self, plafond: int = PLAFOND_ADRESSES, jours: int = JOURS_REFUS) -> None:
        self.plafond = plafond
        self.jours = jours
        self.depuis: float | None = None
        self._adresses: dict[str, dict[str, Any]] = {}

    def __len__(self) -> int:
        return len(self._adresses)

    def commencer(self, instant: float) -> None:
        """La date à partir de laquelle on compte : posée une fois, gardée ensuite. « 0 refus » ne veut rien dire avant."""
        if self.depuis is None:
            self.depuis = instant

    def noter(self, adresse: str, instant: float, banni: bool = False) -> None:
        nouvelle = adresse not in self._adresses
        entree = self._adresses.setdefault(adresse, {"j": {}, "d": 0.0, "b": 0.0})
        if banni:
            entree["b"] = max(entree["b"], instant)
        else:
            jour = _jour(instant)
            entree["j"][jour] = min(entree["j"].get(jour, 0) + 1, COMPTE_JOUR_MAX)
        entree["d"] = max(entree["d"], instant)
        # Le plafond se tient APRÈS la mise à jour : l'adresse qui vient d'arriver est la plus récente, elle reste.
        if nouvelle and len(self._adresses) > self.plafond:
            self.elaguer(instant)

    def elaguer(self, instant: float) -> None:
        """Retire les jours trop vieux, les adresses qui n'ont plus rien à dire, puis les plus anciennes au-delà du plafond."""
        valides = set(jours_valides(instant, self.jours))
        for adresse in list(self._adresses):
            e = self._adresses[adresse]
            e["j"] = {j: n for j, n in e["j"].items() if j in valides}
            if e["b"] and _jour(e["b"]) not in valides:
                e["b"] = 0.0
            if not e["j"] and not e["b"]:
                del self._adresses[adresse]
        if len(self._adresses) > self.plafond:
            gardees = sorted(self._adresses.items(), key=lambda kv: kv[1]["d"], reverse=True)[:self.plafond]
            self._adresses = dict(gardees)

    def vue(self, instant: float) -> dict[str, Any]:
        """Ce que la page lit : les adresses de la fenêtre, Internet d'abord puis les plus récentes, et les totaux."""
        valides = set(jours_valides(instant, self.jours))
        lignes = []
        for adresse, e in self._adresses.items():
            n = sum(c for j, c in e["j"].items() if j in valides)
            banni = bool(e["b"]) and _jour(e["b"]) in valides
            if not n and not banni:
                continue
            lignes.append({"adresse": adresse, "n": n, "dernier": e["d"], "internet": est_internet(adresse), "banni": banni})
        lignes.sort(key=lambda ligne: (not ligne["internet"], -ligne["dernier"]))
        return {
            "jours": self.jours,
            "depuis": self.depuis,
            "total": sum(ligne["n"] for ligne in lignes),
            "internet": sum(ligne["n"] for ligne in lignes if ligne["internet"]),
            "adresses": lignes,
        }

    def en_stockage(self) -> dict[str, Any]:
        """Ce que le magasin garde : une LISTE (une adresse n'est jamais une clé de dictionnaire, la forme du magasin que
        montrent les diagnostics ne les énumère donc pas)."""
        return {
            "v": 1,
            "depuis": self.depuis,
            "adresses": [{"a": a, "j": dict(e["j"]), "d": e["d"], "b": e["b"]} for a, e in self._adresses.items()],
        }

    def reprendre(self, brut: Any) -> None:
        """Ajoute au registre ce que le magasin gardait. Chaque champ est relu avec méfiance : un contenu abîmé s'écarte."""
        if not isinstance(brut, dict):
            return
        depuis = _nombre(brut.get("depuis"))
        if depuis is not None and (self.depuis is None or depuis < self.depuis):
            self.depuis = depuis
        liste = brut.get("adresses")
        if not isinstance(liste, list):
            return
        for e in liste[:self.plafond * 2]:
            if not isinstance(e, dict):
                continue
            adresse = normaliser_adresse(e.get("a"))
            jours = e.get("j")
            if adresse is None or not isinstance(jours, dict):
                continue
            entree = self._adresses.setdefault(adresse, {"j": {}, "d": 0.0, "b": 0.0})
            for jour, n in jours.items():
                if isinstance(jour, str) and _FORME_JOUR.match(jour) and isinstance(n, int) and not isinstance(n, bool) and n > 0:
                    entree["j"][jour] = min(entree["j"].get(jour, 0) + n, COMPTE_JOUR_MAX)
            entree["d"] = max(entree["d"], _nombre(e.get("d")) or 0.0)
            entree["b"] = max(entree["b"], _nombre(e.get("b")) or 0.0)


def _nombre(valeur: Any) -> float | None:
    if isinstance(valeur, bool) or not isinstance(valeur, (int, float)) or not math.isfinite(valeur):
        return None
    return float(valeur)


class LiaisonBannissement(logging.Handler):
    """Branché sur le journal de bannissement de Home Assistant : compte chaque refus, ne dit et n'écrit rien d'autre.

    `emit` ne doit JAMAIS lever (un gestionnaire de journal qui tombe ferait tomber celui qui écrit), ne touche pas au disque
    et n'écrit pas dans le journal : il met un compte en mémoire, c'est tout."""

    marque_loggia = True

    def __init__(self, registre: RegistreRefus, verrou: threading.Lock, horloge=time.time, apres=None) -> None:
        super().__init__(level=logging.WARNING)
        self._registre = registre
        self._verrou = verrou
        self._horloge = horloge
        self._apres = apres

    def emit(self, record: logging.LogRecord) -> None:
        try:
            lu = analyser(record.getMessage())
            if lu is None:
                return
            genre, adresse = lu
            with self._verrou:
                self._registre.noter(adresse, self._horloge(), banni=genre == "ban")
            if self._apres is not None:
                self._apres()
        except Exception:  # noqa: BLE001
            pass


def retirer_liaisons(journal: logging.Logger) -> int:
    """Retire du journal toute liaison de Loggia (une relance qui n'aurait pas arrêté la précédente n'en laisse pas deux)."""
    n = 0
    for h in list(journal.handlers):
        if getattr(h, "marque_loggia", False):
            journal.removeHandler(h)
            n += 1
    return n


# ── Ce qui se lit chez Home Assistant, défensivement ────────────────────────

def _instant(valeur: Any) -> float | None:
    if isinstance(valeur, bool):
        return None
    if isinstance(valeur, (int, float)):
        return _nombre(valeur)
    horodatage = getattr(valeur, "timestamp", None)
    if callable(horodatage):
        try:
            return _nombre(horodatage())
        except (TypeError, ValueError, OverflowError, OSError):
            return None
    if isinstance(valeur, str):
        try:
            return datetime.fromisoformat(valeur.replace("Z", "+00:00")).timestamp()
        except ValueError:
            return None
    return None


_CARACTERES_DE_CONTROLE = re.compile(r"[\x00-\x1f\x7f-\x9f  ]")


def texte_sur(valeur: Any, maximum: int = LONGUEUR_NOM_MAX) -> str:
    """Un nom écrit par une personne (client, compte) : sans caractère de contrôle, borné. Il est affiché, jamais interprété."""
    if not isinstance(valeur, str):
        return ""
    return _CARACTERES_DE_CONTROLE.sub(" ", valeur).strip()[:maximum]


def adresse_sure(valeur: Any) -> str | None:
    return normaliser_adresse(valeur)


def _groupes(utilisateur: Any) -> set[str]:
    sortie: set[str] = set()
    for g in getattr(utilisateur, "groups", None) or []:
        ident = g if isinstance(g, str) else getattr(g, "id", None)
        if isinstance(ident, str):
            sortie.add(ident)
    return sortie


def role_de(utilisateur: Any) -> str:
    """`owner`, `admin`, `lecture` (lecture seule) ou `user`. Le propriétaire est aussi administrateur."""
    if getattr(utilisateur, "is_owner", False) is True:
        return "owner"
    groupes = _groupes(utilisateur)
    if GROUPE_ADMIN in groupes:
        return "admin"
    if GROUPE_LECTURE in groupes:
        return "lecture"
    return "user"


def _jetons_de(utilisateur: Any) -> list[Any]:
    brut = getattr(utilisateur, "refresh_tokens", None)
    if isinstance(brut, dict):
        return list(brut.values())
    if isinstance(brut, (list, tuple, set, frozenset)):
        return list(brut)
    return []


def _comptes_reels(utilisateurs: Any) -> list[Any]:
    """Les comptes de personnes : jamais ceux que Home Assistant crée pour lui-même (Superviseur, etc.)."""
    return [u for u in (utilisateurs or []) if getattr(u, "system_generated", False) is not True]


def reference_jeton(cle: bytes, compte_id: str, jeton_id: str) -> str:
    """La référence opaque d'un jeton : calculée avec une clé du serveur, sans rapport lisible avec l'identifiant de Home
    Assistant. Elle ne sert qu'à le retrouver ici, tant que le module vit."""
    return hmac.new(cle, f"{compte_id}\x00{jeton_id}".encode("utf-8"), hashlib.sha256).hexdigest()[:LONGUEUR_REF]


_FORME_REF = re.compile(rf"^[0-9a-f]{{{LONGUEUR_REF}}}$")


def vue_comptes(utilisateurs: Any, double_auth: dict[str, bool | None], moi: str | None = None) -> list[dict[str, Any]]:
    """Les comptes de personnes, propriétaire et administrateurs d'abord. Un champ que Home Assistant ne donne pas vaut None."""
    classement = {"owner": 0, "admin": 1, "user": 2, "lecture": 3}
    lignes = []
    for u in _comptes_reels(utilisateurs)[:MAX_COMPTES]:
        uid = getattr(u, "id", None)
        if not isinstance(uid, str):
            continue
        jetons = _jetons_de(u)
        derniers = [t for t in (_instant(getattr(j, "last_used_at", None)) for j in jetons
                                if getattr(j, "token_type", None) in (JETON_NORMAL, JETON_LONGUE_DUREE)) if t is not None]
        lignes.append({
            "nom": texte_sur(getattr(u, "name", None)),
            "role": role_de(u),
            "actif": getattr(u, "is_active", True) is not False,
            "local": getattr(u, "local_only", False) is True,
            "mfa": double_auth.get(uid),
            "sessions": sum(1 for j in jetons if getattr(j, "token_type", None) == JETON_NORMAL),
            "derniere": max(derniers) if derniers else None,
            "moi": uid == moi,
        })
    lignes.sort(key=lambda c: (classement[c["role"]], c["nom"].casefold()))
    return lignes


def vue_jetons(utilisateurs: Any, cle: bytes, maintenant: float, courant: str | None) -> list[dict[str, Any]]:
    """Les jetons longue durée, les inutilisés d'abord (les plus anciens en tête). Ni jeton, ni identifiant de jeton."""
    limite = JOURS_INUTILISE * 86400
    lignes = []
    for u in _comptes_reels(utilisateurs):
        uid = getattr(u, "id", None)
        if not isinstance(uid, str):
            continue
        for j in _jetons_de(u):
            jid = getattr(j, "id", None)
            if getattr(j, "token_type", None) != JETON_LONGUE_DUREE or not isinstance(jid, str):
                continue
            cree = _instant(getattr(j, "created_at", None))
            dernier = _instant(getattr(j, "last_used_at", None))
            repere = dernier if dernier is not None else cree
            lignes.append({
                "ref": reference_jeton(cle, uid, jid),
                "client": texte_sur(getattr(j, "client_name", None)),
                "compte": texte_sur(getattr(u, "name", None)),
                # Le rôle du compte, pour que l'écran ne compte que les jetons des administrateurs (S8) : un nom n'est pas unique.
                "role": role_de(u),
                "cree": cree,
                "dernier": dernier,
                "adresse": adresse_sure(getattr(j, "last_used_ip", None)),
                "inutilise": repere is not None and maintenant - repere >= limite,
                "en_cours": courant is not None and jid == courant,
            })
    lignes.sort(key=lambda t: (not t["inutilise"], t["dernier"] if t["dernier"] is not None else (t["cree"] or 0.0)))
    return lignes[:MAX_JETONS]


def reponse_vide() -> dict[str, Any]:
    """Ce que reçoit un compte qui n'est pas administrateur : rien à montrer."""
    return {"admin": False, "comptes": [], "jetons": [], "refus": None}


# ── Le module ───────────────────────────────────────────────────────────────

class LoggiaAccesHa:
    """Compte les refus de connexion, lit les comptes et les jetons, révoque un jeton longue durée sur demande."""

    def __init__(self, hass: Any, store: Any, horloge=time.time) -> None:
        self.hass = hass
        self.store = store
        self._horloge = horloge
        self._registre = RegistreRefus()
        self._verrou = threading.Lock()
        self._cle_ref = secrets.token_bytes(32)
        self._sale = False
        self._arrete = False
        self._liaison: LiaisonBannissement | None = None
        self._minuterie = None
        self._derniere_ecriture = 0.0
        self._registre.commencer(horloge())
        # La liaison d'abord : un refus qui arrive pendant le chargement est compté tout de même (il s'ajoute à ce que le
        # magasin rendra, une seule fois).
        self._brancher()
        from .regles import demarrer

        demarrer(hass, self, self._async_demarrer(), "acces_ha")

    # La liaison au journal de Home Assistant -------------------------------------------------------------------------
    def _brancher(self) -> None:
        journal = logging.getLogger(LOGGER_BANNISSEMENT)
        retirer_liaisons(journal)
        self._liaison = LiaisonBannissement(self._registre, self._verrou, self._horloge, apres=self._noter_changement)
        journal.addHandler(self._liaison)

    def _noter_changement(self) -> None:
        self._sale = True

    async def _async_demarrer(self) -> None:
        brut = await self.store.async_get_shared(CLE, None)
        with self._verrou:
            self._registre.reprendre(brut)
            self._registre.elaguer(self._horloge())
        if self._arrete:
            return
        from homeassistant.helpers.event import async_track_time_interval

        self._minuterie = async_track_time_interval(self.hass, self._async_tour, timedelta(seconds=INTERVALLE_ECRITURE_S))
        self._sale = True

    async def _async_tour(self, _maintenant: Any = None) -> None:
        await self._async_ecrire()

    async def _async_ecrire(self) -> None:
        """Écrit le compte s'il a changé. Un refus d'écriture (plafond du magasin) se dit sans rien citer des adresses."""
        if not self._sale:
            return
        with self._verrou:
            self._registre.elaguer(self._horloge())
            contenu = self._registre.en_stockage()
            self._sale = False
        try:
            await self.store.async_set_shared(CLE, contenu)
        except Exception:  # noqa: BLE001
            self._sale = True
            _LOGGER.warning("Loggia accès : le compte des refus de connexion n'a pas pu être écrit")

    def async_arreter(self) -> None:
        """Au déchargement : la liaison est retirée du journal de Home Assistant, la minuterie coupée, le compte écrit."""
        self._arrete = True
        journal = logging.getLogger(LOGGER_BANNISSEMENT)
        retirer_liaisons(journal)
        self._liaison = None
        if self._minuterie is not None:
            try:
                self._minuterie()
            except Exception:  # noqa: BLE001
                pass
            self._minuterie = None
        if self._sale:
            self.hass.async_create_task(self._async_ecrire())

    # La lecture ----------------------------------------------------------------------------------------------------------
    async def _utilisateurs(self) -> list[Any]:
        auth = getattr(self.hass, "auth", None)
        lire = getattr(auth, "async_get_users", None)
        if not callable(lire):
            raise RefusAcces(CODE_INDISPONIBLE, "gestionnaire d'authentification indisponible")
        resultat = lire()
        if inspect.isawaitable(resultat):
            resultat = await resultat
        return list(resultat or [])

    async def _double_auth(self, utilisateur: Any) -> bool | None:
        """Vrai ou faux si Home Assistant le dit, None s'il ne sait pas le dire : jamais deviné."""
        lire = getattr(getattr(self.hass, "auth", None), "async_get_enabled_mfa", None)
        if not callable(lire):
            return None
        try:
            modules = lire(utilisateur)
            if inspect.isawaitable(modules):
                modules = await modules
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia accès : double authentification illisible pour un compte")
            return None
        return bool(modules) if isinstance(modules, (dict, list, tuple, set, frozenset)) else None

    async def async_etat(self, appelant: Any, jeton_courant: str | None) -> dict[str, Any]:
        """Comptes, jetons longue durée et refus des sept jours, pour un administrateur ; rien pour tout autre compte."""
        if getattr(appelant, "is_admin", False) is not True:
            return reponse_vide()
        maintenant = self._horloge()
        utilisateurs = await self._utilisateurs()
        double_auth = {}
        for u in _comptes_reels(utilisateurs)[:MAX_COMPTES]:
            uid = getattr(u, "id", None)
            if isinstance(uid, str):
                double_auth[uid] = await self._double_auth(u)
        with self._verrou:
            refus = self._registre.vue(maintenant)
        return {
            "admin": True,
            "maintenant": maintenant,
            "inutilise_jours": JOURS_INUTILISE,
            "comptes": vue_comptes(utilisateurs, double_auth, getattr(appelant, "id", None)),
            "jetons": vue_jetons(utilisateurs, self._cle_ref, maintenant, jeton_courant),
            "refus": refus,
        }

    # La révocation ---------------------------------------------------------------------------------------------------------
    async def async_revoquer(self, ref: Any, appelant: Any, jeton_courant: str | None) -> dict[str, Any]:
        """Révoque UN jeton longue durée. Tout est revérifié ici, rien n'est cru de l'écran :

          1. l'appelant est administrateur ;
          2. la référence a la forme voulue, puis désigne un jeton longue durée qui existe encore (une session ordinaire n'a
             pas de référence : elle ne peut pas être désignée) ;
          3. ce n'est pas le jeton qui porte la connexion en cours — et si cette connexion ne dit pas quel jeton elle porte,
             on refuse : on ne coupe pas ce qu'on ne sait pas reconnaître.
        """
        if getattr(appelant, "is_admin", False) is not True:
            raise RefusAcces(CODE_NON_ADMIN, "réservé aux administrateurs")
        if not isinstance(ref, str) or not _FORME_REF.match(ref):
            raise RefusAcces("invalid_format", "référence de jeton illisible")
        if not isinstance(jeton_courant, str) or not jeton_courant:
            raise RefusAcces(CODE_CONNEXION_INCONNUE, "le jeton de la connexion en cours est inconnu : rien n'est révoqué")
        cible = None
        proprietaire = None
        for u in _comptes_reels(await self._utilisateurs()):
            uid = getattr(u, "id", None)
            if not isinstance(uid, str):
                continue
            for j in _jetons_de(u):
                jid = getattr(j, "id", None)
                if getattr(j, "token_type", None) != JETON_LONGUE_DUREE or not isinstance(jid, str):
                    continue
                if hmac.compare_digest(reference_jeton(self._cle_ref, uid, jid), ref):
                    cible, proprietaire = j, u
        if cible is None:
            raise RefusAcces(CODE_INCONNU, "ce jeton longue durée n'existe plus")
        if getattr(cible, "id", None) == jeton_courant:
            raise RefusAcces(CODE_EN_COURS, "c'est le jeton qui porte cette connexion")
        client = texte_sur(getattr(cible, "client_name", None))
        compte = texte_sur(getattr(proprietaire, "name", None))
        retirer = getattr(self.hass.auth, "async_remove_refresh_token", None)
        if not callable(retirer):
            raise RefusAcces(CODE_INDISPONIBLE, "révocation indisponible")
        try:
            suite = retirer(cible)
            if inspect.isawaitable(suite):
                await suite
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Loggia accès : un jeton longue durée n'a pas pu être révoqué")
            raise RefusAcces(CODE_ECHEC, "la révocation a échoué") from None
        relire = getattr(self.hass.auth, "async_get_refresh_token", None)
        if callable(relire):
            reste = relire(cible.id)
            if inspect.isawaitable(reste):
                reste = await reste
            if reste is not None:
                raise RefusAcces(CODE_ECHEC, "le jeton existe encore après la révocation")
        # Une trace pour l'administrateur : qui a coupé quoi. Le nom du client et celui du compte, rien d'autre.
        _LOGGER.warning("Loggia accès : jeton longue durée « %s » du compte « %s » révoqué par « %s »",
                        client or "sans nom", compte, texte_sur(getattr(appelant, "name", None)))
        return {"revoque": True}
