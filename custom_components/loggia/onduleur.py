"""Un onduleur qui prend le relais : la coupure de courant et la batterie presque vide (lot B, ADR 0402, M5).

Pur : ni Home Assistant, ni horloge. L'appelant donne les entrees du registre et ce que chaque entite dit.

Un onduleur ne se reconnait pas a son nom : c'est la PLATEFORME de ses entites (NUT, apcupsd) qui le dit, puis la
CLASSE de chacune — la charge est une `battery`, l'autonomie une `duration`, et l'etat une valeur de texte dont le
VOCABULAIRE est celui du protocole (« OL », « OB DISCHRG », « LB » pour NUT ; « ONLINE », « ONBATT » pour apcupsd ; ou
les mots d'un texte lisible : « On Battery », « Low Battery »). Un etat qu'aucun de ces mots ne reconnait ne dit rien :
ni coupure, ni retour du courant.

Meme lecture, mot pour mot, cote ecran (src/onduleur.js, la ligne du rail de l'Accueil) : tests/fixtures/onduleur_parite.json
est lu par les deux.
"""
from __future__ import annotations

import re
from typing import Any

# Les integrations qui parlent a un onduleur — la meme liste que `veilles.ONDULEURS` et src/piles.js.
PLATEFORMES = ("nut", "apcupsd")

SECTEUR = "secteur"
BATTERIE = "batterie"
BAS = "bas"

# Les mots de chaque etat, une fois le texte coupe sur tout ce qui n'est pas une lettre ou un chiffre.
_MOTS_SECTEUR = {"ol", "online", "boost", "trim", "chrg", "charging"}
_MOTS_BATTERIE = {"ob", "onbatt", "dischrg", "discharging"}
_MOTS_BAS = {"lb", "lowbatt"}

# Une classe de capteur qui n'est pas un etat de texte : une charge, une tension, une duree ne sont jamais « OL ».
_CLASSES_NON_TEXTE = {"battery", "duration", "voltage", "current", "power", "energy", "frequency", "temperature",
                      "apparent_power", "power_factor", "timestamp", "date"}

# Une duree qui n'est pas « combien de temps l'onduleur tient » : le seuil, un minuteur, un delai.
_CLES_PAS_AUTONOMIE = ("low", "timer", "delay", "shutdown", "start", "transfer", "interval", "period")

# (multiplicateur, diviseur) : 1 800 s font 30 min EXACTEMENT — un facteur 1/60 en faisait 29,999…, donc 29.
_UNITES_MINUTES = {"s": (1, 60), "sec": (1, 60), "min": (1, 1), "mn": (1, 1), "h": (60, 1), "d": (1440, 1)}


def statut(etat: Any) -> str | None:
    """Ce que dit l'etat d'un capteur de texte d'onduleur : `bas`, `batterie` (sur batterie), `secteur`, ou None —
    muet, inconnu, ou un mot que ce vocabulaire ne connait pas."""
    if etat is None or isinstance(etat, bool):
        return None
    mots = set(re.findall(r"[a-z0-9]+", str(etat).lower()))
    if not mots:
        return None
    if mots & _MOTS_BAS or {"low", "battery"} <= mots:
        return BAS
    if mots & _MOTS_BATTERIE or {"on", "battery"} <= mots:
        return BATTERIE
    if mots & _MOTS_SECTEUR:
        return SECTEUR
    return None


def _numerique(etat: Any) -> bool:
    try:
        float(str(etat))
    except ValueError:
        return False
    return True


def pire(statuts) -> str | None:
    """Le plus grave de plusieurs lectures du MEME onduleur (NUT en publie deux : la brute et la lisible) : `bas`,
    puis `batterie`, puis `secteur` ; None quand aucune ne dit rien."""
    vus = {s for s in statuts or () if s}
    for gravite in (BAS, BATTERIE, SECTEUR):
        if gravite in vus:
            return gravite
    return None


def autonomie_minutes(valeur: Any, unite: Any) -> int | None:
    """L'autonomie annoncee, en minutes entieres, dans l'unite de l'entite. Une unite inconnue ou absente : None —
    on ne devine pas si « 27 » sont des secondes ou des minutes."""
    if isinstance(valeur, bool) or valeur is None:
        return None
    try:
        v = float(valeur)
    except (TypeError, ValueError):
        return None
    facteur = _UNITES_MINUTES.get(str(unite or "").strip().lower())
    if facteur is None or v != v or v < 0 or v == float("inf"):
        return None
    return int(v * facteur[0] / facteur[1])


def onduleurs_de(entrees, lire) -> dict[str, dict[str, list[str]]]:
    """Les onduleurs, un par APPAREIL de Home Assistant : {appareil: {"statut": [...], "charge": [...],
    "autonomie": [...]}}. `entrees` : le registre des entites (`entity_id`, `platform`, `device_id`, `disabled_by`,
    `translation_key`) ; `lire(entity_id)` : `(etat, attributs)` ou None. N'y entre que l'appareil dont un capteur
    de texte peut dire l'etat d'un onduleur : de la plateforme, sans classe de mesure, et qui n'est pas un nombre.
    Muet (« unavailable »), il reste candidat — l'onduleur ne disparait pas parce qu'il ne repond plus ; c'est
    `statut` qui ne dit rien alors."""
    groupes: dict[str, dict[str, list[str]]] = {}
    for e in entrees or ():
        haid = str(getattr(e, "entity_id", "") or "")
        if not haid.startswith("sensor.") or getattr(e, "platform", None) not in PLATEFORMES:
            continue
        appareil = getattr(e, "device_id", None)
        if not appareil or getattr(e, "disabled_by", None):
            continue
        lu = lire(haid)
        etat, attrs = (lu if lu else ("", {}))
        classe = (attrs or {}).get("device_class")
        g = groupes.setdefault(str(appareil), {"statut": [], "charge": [], "autonomie": []})
        if classe == "battery":
            g["charge"].append(haid)
        elif classe == "duration":
            cle = str(getattr(e, "translation_key", "") or "").lower()
            if not any(mot in cle for mot in _CLES_PAS_AUTONOMIE):
                g["autonomie"].append(haid)
        elif classe not in _CLASSES_NON_TEXTE and not _numerique(etat):
            g["statut"].append(haid)
    sortie: dict[str, dict[str, list[str]]] = {}
    for appareil, g in groupes.items():
        if not g["statut"]:
            continue
        sortie[appareil] = {
            "statut": sorted(set(g["statut"])),
            "charge": sorted(set(g["charge"])),
            # Deux durees possibles : on n'en choisit aucune au hasard.
            "autonomie": sorted(set(g["autonomie"])) if len(set(g["autonomie"])) == 1 else [],
        }
    return sortie
