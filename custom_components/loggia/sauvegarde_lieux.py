"""Les emplacements de sauvegarde qui ne reçoivent plus de copie (lot H, ADR 0410, S2).

Pur : aucune importation de Home Assistant, testé à sec. La veille (`veilles.py`) lui passe une
description de ce que le gestionnaire de sauvegardes sait, au format de `backup/info` ; il
rend les emplacements dont il faut PRÉVENIR l'administrateur.

Deux faits, deux vitesses :
  * la sauvegarde la plus récente n'est PAS partie vers un emplacement (`failed_agent_ids`
    sans y être dans `agents`) : c'est un fait, il se dit tout de suite ;
  * un emplacement ne répond plus (`agent_errors`) : un nuage injoignable une minute n'est pas
    une panne. Il ne se dit qu'au SECOND passage de suite, une heure plus tard.

Le format n'a pas été vérifié sur une installation : tout champ absent ou illisible est lu
comme « rien à dire ».
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

# Les noms que Home Assistant donne lui-même à ses emplacements courants. Un autre se lit à
# son nom d'agent (`agents`), sinon à la fin de son identifiant.
NOMS_CONNUS = {"cloud.cloud": "Nabu Casa"}


def _instant(brut: Any) -> float | None:
    if not isinstance(brut, str):
        return None
    try:
        return datetime.fromisoformat(brut.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _ids(valeur: Any) -> list[str]:
    """Une liste d'identifiants, qu'on la reçoive en liste, en dictionnaire ou en liste de dictionnaires."""
    if isinstance(valeur, dict):
        return [k for k in valeur if isinstance(k, str) and k]
    if isinstance(valeur, (list, tuple, set, frozenset)):
        sortie = []
        for x in valeur:
            ident = x.get("agent_id") if isinstance(x, dict) else x
            if isinstance(ident, str) and ident:
                sortie.append(ident)
        return sortie
    return []


def nom_lieu(agent_id: str, noms: dict | None = None) -> str:
    """Le nom à dire : celui que Home Assistant connaît, sinon la fin de l'identifiant."""
    if agent_id in NOMS_CONNUS:
        return NOMS_CONNUS[agent_id]
    nom = (noms or {}).get(agent_id)
    if isinstance(nom, str) and nom.strip():
        return nom.strip()
    return agent_id.split(".")[-1] or agent_id


def plus_recente(sauvegardes: Any) -> dict | None:
    """La sauvegarde de date la plus récente, ou None sans aucune date lisible."""
    meilleure, t_max = None, None
    for b in sauvegardes if isinstance(sauvegardes, (list, tuple)) else []:
        t = _instant(b.get("date")) if isinstance(b, dict) else None
        if t is not None and (t_max is None or t > t_max):
            meilleure, t_max = b, t
    return meilleure


def lieux_a_signaler(info: Any, vus_avant: frozenset | set = frozenset()) -> tuple[dict[str, str], frozenset]:
    """`(à_signaler, vus)` : `à_signaler` = {identifiant d'emplacement: nom à dire} ; `vus` = les
    emplacements qui ne répondent pas à CE passage, à repasser au suivant.

    Une description illisible (None, pas un dictionnaire) ne dit rien : ni signal ni vus —
    l'appelant ne doit alors rien réarmer non plus.
    """
    if not isinstance(info, dict):
        return {}, frozenset()
    noms = info.get("noms") if isinstance(info.get("noms"), dict) else {}
    a_dire: dict[str, str] = {}
    derniere = plus_recente(info.get("backups"))
    if derniere is not None:
        arrives = set(_ids(derniere.get("agents")))
        for agent in _ids(derniere.get("failed_agent_ids")):
            if agent not in arrives:
                a_dire[agent] = nom_lieu(agent, noms)
    muets = frozenset(_ids(info.get("agent_errors")))
    for agent in muets:
        if agent in vus_avant:
            a_dire.setdefault(agent, nom_lieu(agent, noms))
    return a_dire, muets
