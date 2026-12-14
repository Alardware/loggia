"""Le carnet des remplacements : « filtre changé le 14 mars » (lot J, ADR 0412, K18).

Ce que ce fichier tient, et ce qu'il ne fait jamais
────────────────────────────────────────────────────
Une ligne par remplacement qu'on a DIT sur l'ecran d'une piece d'usure : l'entite qui porte le niveau, son nom tel qu'il
s'affichait ce jour-la, la date, et si le compteur de l'appareil a ete remis a zero depuis Loggia (`remise`). Trois cents lignes
au plus, les plus anciennes partent d'abord. Le carnet vit dans la partie commune du magasin : ce qui dure vit au serveur, et
tous les ecrans de la maison lisent le meme.

Ce fichier ne commande RIEN. Le bouton de remise a zero d'un appareil, quand il en a un, s'appuie depuis l'ecran, sous les
droits du compte et apres un geste — jamais d'ici, jamais tout seul. Ici, on note seulement qu'on l'a dit. Sans bouton, la
ligne le dit aussi (`remise` faux) : le compteur reste a remettre dans l'application de l'appareil.

Aucun nom d'utilisateur n'est garde : le carnet dit CE QUI a ete remplace et QUAND, pas qui l'a fait.
"""
from __future__ import annotations

import time
from typing import Any

from .entites import motif_de

CLE = "loggia_remplacements"
MAX_LIGNES = 300
MAX_NOM = 60
MAX_PIECES = 40

# Une piece d'usure se lit sur un capteur ou un nombre ; le bouton de remise a zero, lui, reste cote ecran.
PIECE = motif_de(("sensor", "number"))


def piece_valide(haid: Any) -> bool:
    return isinstance(haid, str) and bool(PIECE.fullmatch(haid))


def nom_valide(nom: Any) -> str | None:
    """Le nom tel qu'on le range : court, imprimable, sans retour a la ligne ; None s'il ne se range pas."""
    if not isinstance(nom, str):
        return None
    t = " ".join(nom.split())
    if not t or len(t) > MAX_NOM or not t.isprintable():
        return None
    return t


def lire(brut: Any) -> list[dict[str, Any]]:
    """Le carnet relu du magasin, avec mefiance : une ligne abimee s'ecarte, le reste se garde, les plus recentes en fin."""
    propre: list[dict[str, Any]] = []
    for it in brut if isinstance(brut, list) else []:
        if not isinstance(it, dict) or not piece_valide(it.get("piece")):
            continue
        t, nom = it.get("t"), nom_valide(it.get("nom"))
        if isinstance(t, bool) or not isinstance(t, (int, float)) or t <= 0 or nom is None:
            continue
        propre.append({"t": float(t), "piece": it["piece"], "nom": nom, "remise": it.get("remise") is True})
    propre.sort(key=lambda x: x["t"])
    return propre[-MAX_LIGNES:]


def ajouter(lignes: list[dict[str, Any]], piece: Any, nom: Any, remise: Any, quand: float | None = None) -> list[dict[str, Any]]:
    """Le carnet AVEC un remplacement de plus (une copie) ; refuse ce qui n'est pas une piece, un nom ou un oui / non."""
    if not piece_valide(piece):
        raise ValueError("piece : un capteur ou un nombre")
    propre = nom_valide(nom)
    if propre is None:
        raise ValueError("nom : un texte court, d'une ligne")
    if not isinstance(remise, bool):
        raise ValueError("remise : vrai ou faux")
    ligne = {"t": float(time.time() if quand is None else quand), "piece": piece, "nom": propre, "remise": remise}
    return (list(lignes) + [ligne])[-MAX_LIGNES:]


def vue(lignes: list[dict[str, Any]], pieces: Any = None, autorise: Any = None) -> dict[str, Any]:
    """Ce que l'ecran lit : les lignes de `pieces` (toutes si on n'en nomme pas), la plus recente d'abord, et seulement celles
    que le compte a le droit de lire. Rien d'autre que ce qui est dans le carnet."""
    voulues = set(p for p in pieces if piece_valide(p)) if isinstance(pieces, list) else None
    sortie = []
    for it in reversed(lignes):
        if voulues is not None and it["piece"] not in voulues:
            continue
        if autorise is not None and not autorise(it["piece"]):
            continue
        sortie.append(dict(it))
    return {"lignes": sortie}
