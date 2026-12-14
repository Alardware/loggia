"""Une pompe qui tourne trop longtemps, ou qui ne tourne pas quand l'eau monte (lot B, ADR 0402, M11).

Pur : ni Home Assistant, ni horloge — l'appelant donne l'instant et la puissance lue. Aucune commande : ce module ne
connait aucun service, il juge et il compte.

La pompe se DESIGNE (une prise qui mesure, un puisard, un puits, un surpresseur) : son genre ne se devine jamais a son
nom. Un PASSAGE est une marche entre le moment ou la puissance passe au-dessus de DEBUT_W et celui ou elle retombe a FIN_W
ou moins — les memes seuils que le cycle d'un electromenager (prises_calcul.py), sans leurs delais : une pompe de puisard
tourne trente secondes, pas dix minutes.

« Trop longtemps » se mesure a ce que cette pompe fait d'ordinaire : trois fois la mediane de ses passages des quatorze
derniers jours, avec au moins dix passages — avant, dix minutes fixes (« en apprentissage »). Une pompe qui n'a jamais
fini un passage n'a pas d'habitude : elle n'invente pas une limite plus serree que ces dix minutes.
"""
from __future__ import annotations

from typing import Any

from .prises_calcul import DEBUT_W, FIN_W
from .surveillance import mediane

# Le passage le plus court qu'on garde (un parasite d'une demi-seconde n'est pas une marche), et le plus long qu'on croit.
PASSAGE_MIN_S = 1.0
FENETRE_S = 14 * 24 * 3600
PASSAGES_MAX = 300

# Tant que l'habitude n'est pas connue : dix passages, et dix minutes.
APPRENTISSAGE_PASSAGES = 10
LIMITE_FIXE_S = 600.0

# Au-dela de ce que fait d'ordinaire la pompe : trois fois, avec au moins une minute de plus, et jamais moins de deux
# minutes ni plus de six heures (le plafond d'un cycle, `DUREE_MAX_S`).
FACTEUR = 3.0
MARGE_S = 60.0
PLANCHER_S = 120.0
PLAFOND_S = 6 * 3600.0

# L'eau est haute et la pompe ne tourne pas : deux minutes avant de le dire (un flotteur qui clapote).
DELAI_NIVEAU_S = 120.0


def suivi_neuf() -> dict[str, Any]:
    """Une pompe a l'arret : `debut` est l'instant ou la marche en cours a commence, None sinon."""
    return {"debut": None}


def avancer(suivi: dict[str, Any], t: float, w: float | None) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Une mesure de puissance a l'instant `t` : (le suivi, le passage qui vient de finir ou None).

    Une marche commence au-dessus de DEBUT_W et finit a FIN_W ou moins ; entre les deux, rien ne change (une pompe qui
    ralentit n'a pas fini). Une mesure muette (`w` None) ne change rien : on ne sait pas, on ne conclut pas."""
    debut = suivi.get("debut")
    if w is None:
        return suivi, None
    if debut is None:
        return ({"debut": t}, None) if w > DEBUT_W else (suivi, None)
    if w <= FIN_W:
        fin = max(t, debut)
        return {"debut": None}, {"debut": debut, "fin": fin}
    return suivi, None


def passages_propres(brut: Any, maintenant: float, fenetre: float = FENETRE_S,
                     maximum: int = PASSAGES_MAX) -> list[dict[str, float]]:
    """Les passages relus du disque : des paires [debut, fin] lisibles, ni dans le futur ni plus vieilles que la fenetre
    (quatorze jours d'emblee ; le compresseur d'un frigo, 24 h), les plus recentes d'abord gardees jusqu'a `maximum`."""
    sortie: list[dict[str, float]] = []
    for p in brut if isinstance(brut, list) else ():
        if isinstance(p, dict):
            d, f = p.get("debut"), p.get("fin")
        elif isinstance(p, (list, tuple)) and len(p) == 2:
            d, f = p
        else:
            continue
        if not all(isinstance(x, (int, float)) and not isinstance(x, bool) and x == x for x in (d, f)):
            continue
        if f < d or f > maintenant + 60 or f < maintenant - fenetre:
            continue
        sortie.append({"debut": float(d), "fin": float(f)})
    sortie.sort(key=lambda p: p["fin"])
    return sortie[-maximum:]


def durees(passages, maintenant: float) -> list[float]:
    """Les durees, en secondes, des passages des quatorze derniers jours."""
    return [p["fin"] - p["debut"] for p in passages or ()
            if p["fin"] >= maintenant - FENETRE_S and p["fin"] - p["debut"] >= PASSAGE_MIN_S]


def limite(passages, maintenant: float) -> tuple[float, bool]:
    """(la duree au-dela de laquelle une marche est « trop longue », en secondes ; vrai tant que la pompe est en
    apprentissage)."""
    vues = durees(passages, maintenant)
    if len(vues) < APPRENTISSAGE_PASSAGES:
        return LIMITE_FIXE_S, True
    m = mediane(vues)
    return min(PLAFOND_S, max(PLANCHER_S, m * FACTEUR, m + MARGE_S)), False


def du_jour(passages, debut_du_jour: float) -> dict[str, Any]:
    """Les passages finis depuis `debut_du_jour` : {"n", "plus_long_s"} (None sans passage)."""
    vus = [p["fin"] - p["debut"] for p in passages or () if p["fin"] >= debut_du_jour]
    return {"n": len(vus), "plus_long_s": round(max(vus)) if vus else None}


def niveau_tenu(depuis: dict[str, float], cle: str, haut_et_a_l_arret: bool, t: float) -> bool:
    """L'eau est-elle haute, pompe a l'arret, depuis DELAI_NIVEAU_S ? `depuis` garde le premier instant."""
    if not haut_et_a_l_arret:
        depuis.pop(cle, None)
        return False
    return t - depuis.setdefault(cle, t) >= DELAI_NIVEAU_S
