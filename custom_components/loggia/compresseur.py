"""Le compresseur d'un frigo ou d'un congelateur, lu a la prise qui l'alimente (lot B2, ADR 0403, M2).

Pur : ni Home Assistant, ni horloge — l'appelant donne l'instant, la puissance lue et l'etat de la prise. Aucune commande :
ce module ne connait aucun service, il juge et il compte.

La prise est LIEE a une mesure de froid que l'utilisateur a designee (jamais devinee a un nom). Une MARCHE est la periode
pendant laquelle la puissance reste au-dessus de FIN_W apres avoir depasse DEBUT_W — les memes seuils que le cycle d'un
electromenager (prises_calcul.py), sans leurs delais : un compresseur de frigo tourne vingt minutes, deux heures a
l'ete, pas dix secondes.

Trois lectures :
  * la PART DE MARCHE sur 24 h : le temps ou le compresseur a tourne, sur le temps observe (au plus 24 h) ;
  * « aucun cycle depuis N h » (3 h d'emblee) : la prise est allumee, lisible, et la puissance n'a pas depasse DEBUT_W
    depuis N heures — un compresseur mort, ou un courant qui ne passe plus derriere une prise restee « allumee » ;
  * « marche sans pause depuis N h » (2 h d'emblee) : la puissance n'est pas retombee a FIN_W depuis N heures.

Une prise ETEINTE — a la main, par une automatisation — ne dit rien : qui l'a coupee le sait, et le compte repart a zero
quand elle se rallume. Une prise ou une puissance muette (« unavailable ») ne dit rien non plus : on ne sait pas, on ne
conclut pas.
"""
from __future__ import annotations

from typing import Any

from .prises_calcul import DEBUT_W, FIN_W

REPOS_H_DEFAUT = 3
MARCHE_H_DEFAUT = 2
HEURES_BORNES = (1, 24)

FENETRE_S = 24 * 3600
PASSAGES_MAX = 300
# Sous dix minutes d'observation, une « part de marche » ne veut rien dire : l'ecran ne la montre pas.
OBSERVE_MIN_S = 600.0


def suivi_neuf() -> dict[str, Any]:
    """Un compresseur dont on ne sait rien : `debut` est l'instant ou la marche en cours a commence, `repos_depuis`
    celui depuis lequel la prise, allumee et lisible, n'a pas depasse DEBUT_W."""
    return {"debut": None, "repos_depuis": None}


def etat_de_prise(etat: Any) -> bool | None:
    """L'etat d'une prise : True allumee, False eteinte, None quand il ne dit rien (« unavailable »...)."""
    s = str(etat).strip().lower() if etat is not None else ""
    return True if s == "on" else False if s == "off" else None


def avancer(suivi: dict[str, Any], t: float, w: float | None,
            allumee: bool | None) -> tuple[dict[str, Any], dict[str, float] | None]:
    """Une mesure a l'instant `t` : (le suivi, la marche qui vient de finir ou None).

    Une prise eteinte ou muette, ou une puissance muette, ferme la marche en cours a cet instant et remet les compteurs
    a zero : on ne compte ni le repos ni la marche a travers un trou."""
    debut = suivi.get("debut")
    if allumee is not True or w is None:
        fin = {"debut": debut, "fin": max(t, debut)} if debut is not None else None
        return suivi_neuf(), fin
    if debut is None:
        if w > DEBUT_W:
            return {"debut": t, "repos_depuis": None}, None
        return {"debut": None, "repos_depuis": suivi.get("repos_depuis") if suivi.get("repos_depuis") is not None else t}, None
    if w <= FIN_W:
        return {"debut": None, "repos_depuis": t}, {"debut": debut, "fin": max(t, debut)}
    return suivi, None


def jugement(suivi: dict[str, Any], t: float, repos_h: float, marche_h: float) -> str | None:
    """Ce que dit le compresseur a l'instant `t` : "marche" (sans pause depuis `marche_h`), "repos" (aucun cycle depuis
    `repos_h`) ou None."""
    debut, repos = suivi.get("debut"), suivi.get("repos_depuis")
    if debut is not None:
        return "marche" if t - debut >= marche_h * 3600 else None
    if repos is not None and t - repos >= repos_h * 3600:
        return "repos"
    return None


def echeance(suivi: dict[str, Any], repos_h: float, marche_h: float) -> float | None:
    """L'instant ou `jugement` dira quelque chose si rien ne change d'ici la, ou None."""
    debut, repos = suivi.get("debut"), suivi.get("repos_depuis")
    if debut is not None:
        return debut + marche_h * 3600
    if repos is not None:
        return repos + repos_h * 3600
    return None


def heures_ecoulees(depuis: float, t: float, au_moins: float) -> int:
    """Les heures pleines depuis `depuis`, dites dans le message : jamais moins que le seuil qui l'a declenche."""
    return max(int(au_moins), int((t - depuis) // 3600))


def part_de_marche(passages, suivi: dict[str, Any], observe_depuis: float | None, t: float) -> tuple[float | None, float]:
    """(la part de marche sur les dernieres 24 h entre 0 et 1, le temps observe en secondes). None sous dix minutes
    d'observation : une moyenne de quelques secondes ne dit rien."""
    if observe_depuis is None:
        return None, 0.0
    observe = max(0.0, min(FENETRE_S, t - observe_depuis))
    if observe < OBSERVE_MIN_S:
        return None, observe
    debut_fenetre = t - observe
    tourne = 0.0
    for p in passages or ():
        d, f = max(p["debut"], debut_fenetre), min(p["fin"], t)
        if f > d:
            tourne += f - d
    en_cours = suivi.get("debut")
    if en_cours is not None:
        d = max(en_cours, debut_fenetre)
        if t > d:
            tourne += t - d
    return max(0.0, min(1.0, tourne / observe)), observe
