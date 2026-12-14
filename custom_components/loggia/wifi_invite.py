"""Le Wi-Fi des invités : de quoi montrer un code à scanner, sans jamais montrer le mot de passe à qui n'a pas à le lire
(lot F, ADR 0408, C24).

Deux sources, dans cet ordre :

  A. L'image que la box publie déjà — une entité `image` de Fritz!Box, d'UniFi ou de devolo : Home Assistant la sert, elle ne
     contient rien que Loggia ait à garder. Elle se reconnaît à sa plateforme et à sa clé stable (`voisins.qr_wifi`), jamais au
     nom ; elle n'est pas dans ce fichier.
  B. Le nom du réseau et son mot de passe, que l'administrateur écrit UNE fois ici. Le mot de passe ne vit que dans le
     magasin du serveur (`CLE`, hors de la lecture de la configuration, hors des copies de versions) : il ne va ni dans le
     stockage du navigateur, ni dans le journal, ni dans un message d'erreur, ni dans une adresse. Seul un administrateur le lit
     (`wifi/lire`), au moment d'ouvrir la feuille ; tout compte apprend seulement que le réseau existe et s'il est protégé.

Ce fichier ne sait rien de Home Assistant : il valide et il range.
"""
from __future__ import annotations

from typing import Any

CLE = "loggia_wifi_invite"

# Les types de sécurité du format Wi-Fi des codes à scanner : « WPA » (aussi pour WPA2), « SAE » (WPA3), « WEP », « nopass ».
SECURITES: tuple[str, ...] = ("WPA", "SAE", "WEP", "nopass")
SSID_MAX_OCTETS = 32          # la norme : trente-deux octets
MDP_MAX = 63                  # WPA : de 8 à 63 caractères
MDP_MIN_WPA = 8
LONGUEURS_WEP = (5, 10, 13, 26)

REFUS = "invalid_format"


class WifiInvalide(ValueError):
    """Un champ refusé. Le message dit QUEL champ, jamais sa valeur : un mot de passe ne se retrouve pas dans un journal."""


def _ssid(brut: Any) -> str:
    if not isinstance(brut, str) or not brut.strip():
        raise WifiInvalide("nom de réseau absent")
    if len(brut.encode("utf-8")) > SSID_MAX_OCTETS:
        raise WifiInvalide("nom de réseau trop long")
    return brut


def _motdepasse_valide(motdepasse: str, securite: str) -> str:
    if securite == "nopass":
        return ""
    if len(motdepasse) > MDP_MAX:
        raise WifiInvalide("mot de passe trop long")
    if securite == "WEP":
        if len(motdepasse) not in LONGUEURS_WEP:
            raise WifiInvalide("clé WEP de longueur invalide")
    elif len(motdepasse) < MDP_MIN_WPA:
        raise WifiInvalide("mot de passe trop court")
    return motdepasse


def lire(brut: Any) -> dict[str, str] | None:
    """Ce que le magasin garde, relu avec méfiance : un contenu abîmé n'est pas un réseau."""
    if not isinstance(brut, dict):
        return None
    try:
        ssid = _ssid(brut.get("ssid"))
        securite = brut.get("securite")
        if securite not in SECURITES:
            return None
        motdepasse = brut.get("motdepasse", "")
        if not isinstance(motdepasse, str):
            return None
        return {"ssid": ssid, "securite": securite, "motdepasse": _motdepasse_valide(motdepasse, securite)}
    except WifiInvalide:
        return None


def appliquer(ancien: Any, demande: Any) -> dict[str, str] | None:
    """Le réseau après une écriture de l'administrateur : `None` s'il est effacé.

    `demande` : `{"effacer": True}`, ou `{"ssid", "securite"}` et, facultatif, `"motdepasse"` — absent, l'ancien reste (on
    change le nom sans retaper le mot de passe) ; une chaîne vide l'ôte. Une sécurité `nopass` n'a pas de mot de passe."""
    if not isinstance(demande, dict):
        raise WifiInvalide("demande illisible")
    if demande.get("effacer") is True:
        return None
    ssid = _ssid(demande.get("ssid"))
    securite = demande.get("securite")
    if securite not in SECURITES:
        raise WifiInvalide("sécurité inconnue")
    ancien = lire(ancien)
    if "motdepasse" in demande:
        motdepasse = demande["motdepasse"]
        if not isinstance(motdepasse, str):
            raise WifiInvalide("mot de passe illisible")
    else:
        motdepasse = (ancien or {}).get("motdepasse", "")
    return {"ssid": ssid, "securite": securite, "motdepasse": _motdepasse_valide(motdepasse, securite)}


def vue_publique(reseau: Any) -> dict[str, Any]:
    """Ce qu'apprend tout compte : le réseau existe-t-il, son nom, sa sécurité, est-il protégé. JAMAIS le mot de passe."""
    r = lire(reseau)
    if r is None:
        return {"regle": False, "ssid": "", "securite": "", "protege": False}
    return {"regle": True, "ssid": r["ssid"], "securite": r["securite"], "protege": bool(r["motdepasse"])}


def vue_secrete(reseau: Any) -> dict[str, str] | None:
    """Ce que lit un administrateur au moment d'afficher le code : le réseau en entier, ou None."""
    return lire(reseau)
