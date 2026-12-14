"""La simulation de presence : ce qui se calcule, sans Home Assistant (lot B3, ADR 0404).

Quand la maison est declaree en vacances et que plus personne n'y est, quelques
lampes « de vie » s'allument et s'eteignent comme si quelqu'un habitait. Ce
module ne sait que COMPTER : lire une configuration, dire si les vacances
tiennent, deviner ce que chaque lampe faisait il y a sept jours, et en tirer le
plan du jour. Rien d'ici ne commande une lampe ; `habitee.py` s'en sert.

Le plan du jour
───────────────
Chaque lampe a, pour la journee, une liste de creneaux (debut, fin) a l'interieur
d'une plage (17:00 a 23:30 par defaut) :

  * avec un historique : ce que la lampe faisait le meme jour de la semaine
    passee (`jours_avant`, sept par defaut) — ses periodes d'allumage, decalees
    d'un meme nombre de minutes pour toute la journee, entre -15 et +15, puis
    ramenees dans la plage ;
  * sans historique (pas d'enregistreur, lampe toute neuve) : UN creneau tire au
    hasard — il commence dans la premiere moitie de la plage, dure de 20 min a
    2 h, et ne depasse jamais la plage.

Le decalage et le hasard sortent d'une graine (regle + lampe + jour) : la meme
journee redonne le meme plan, apres un redemarrage aussi, et chaque jour en
donne un autre. La graine passe par SHA-256 et non par `hash()`, que Python
change a chaque lancement.

Le temps est compte en MINUTES depuis minuit, heure murale : un plan ne depend
ni du fuseau ni du passage a l'heure d'ete ; `habitee.py` pose ensuite chaque
minute sur la bonne date.
"""
from __future__ import annotations

import copy
import hashlib
import random
import re
from datetime import date, datetime
from typing import Any

from .chauffage_config import lire_instant

CLE = "loggia_habitee"
CLE_ETAT = "loggia_habitee_etat"
VERSION_ETAT = 1
MODULE = "habitee"
REGLE = "simulation"

# La configuration du chauffage porte le mode de la maison (« vacances »).
CLE_CHAUFFAGE = "loggia_chauffage"

PLAGE_DEFAUT = {"debut": "17:00", "fin": "23:30"}
# Une plage plus etroite qu'une heure ne laisse pas la place d'un creneau de 20 min
# tire au hasard dans sa premiere moitie.
LARGEUR_MIN = 60
JOURS_AVANT_DEFAUT = 7
JOURS_AVANT_MAX = 28
DECALAGE_MAX = 15           # minutes, de part et d'autre
DUREE_MIN = 20              # minutes, d'un creneau tire au hasard
DUREE_MAX = 120
CRENEAU_MIN = 5             # un creneau plus court, apres decalage et rognage, n'allume rien
MAX_LAMPES = 40

HEURE = re.compile(r"(?:[01]?\d|2[0-3]):[0-5]\d")
ENTITE = re.compile(r"(?:light|switch)\.[a-z0-9_]+")

# Ce qu'un creneau devient : en attente de son heure, en cours (la lampe est allumee par la simulation),
# fini, ou saute (jamais rattrape).
ATTENTE, EN_COURS, FINI, SAUTE = "attente", "en_cours", "fini", "saute"
ETATS = (ATTENTE, EN_COURS, FINI, SAUTE)
SOURCES = ("historique", "hasard")


# ── La configuration ────────────────────────────────────────────────────────

def minutes_de(texte: Any) -> int | None:
    """« 17:30 » -> 1050 ; None si ce n'est pas une heure."""
    if not isinstance(texte, str) or not HEURE.fullmatch(texte.strip()):
        return None
    h, m = texte.strip().split(":")
    return int(h) * 60 + int(m)


def heure_de(minutes: int) -> str:
    """1050 -> « 17:30 »."""
    return "%02d:%02d" % (minutes // 60, minutes % 60)


def lampe_valide(haid: Any) -> bool:
    # `fullmatch` : avec `match`, le `$` de Python accepte un saut de ligne final.
    return isinstance(haid, str) and len(haid) <= 255 and ENTITE.fullmatch(haid) is not None


def config_defaut() -> dict[str, Any]:
    """Tout est eteint : la simulation n'agit que si un administrateur coche sa case."""
    return {"actif": False, "plage": dict(PLAGE_DEFAUT), "lampes": [], "jours_avant": JOURS_AVANT_DEFAUT,
            "simulation": {"actif": False}}


def plage_propre(brut: Any) -> dict[str, str]:
    """La plage lue : deux heures du meme jour, la fin au moins une heure apres le debut. Autrement, celle
    d'origine — une plage a l'envers ou trop etroite ne se garde pas a moitie."""
    if isinstance(brut, dict):
        debut, fin = minutes_de(brut.get("debut")), minutes_de(brut.get("fin"))
        if debut is not None and fin is not None and fin - debut >= LARGEUR_MIN:
            return {"debut": heure_de(debut), "fin": heure_de(fin)}
    return dict(PLAGE_DEFAUT)


def lire_config(brut: Any) -> dict[str, Any]:
    """La configuration relue du magasin : ce qui est illisible se remplace par le defaut, jamais par une
    valeur approchee. Les cases sont STRICTES (`True` ou rien) : une chaine « oui » n'allume pas la simulation."""
    cfg = config_defaut()
    if not isinstance(brut, dict):
        return cfg
    cfg["actif"] = brut.get("actif") is True
    cfg["plage"] = plage_propre(brut.get("plage"))
    lampes = brut.get("lampes")
    if isinstance(lampes, list):
        cfg["lampes"] = sorted({h for h in lampes if lampe_valide(h)})[:MAX_LAMPES]
    jours = brut.get("jours_avant")
    if isinstance(jours, int) and not isinstance(jours, bool) and 1 <= jours <= JOURS_AVANT_MAX:
        cfg["jours_avant"] = jours
    simulation = brut.get("simulation")
    cfg["simulation"] = {"actif": isinstance(simulation, dict) and simulation.get("actif") is True}
    return cfg


def poser_patch(cfg: dict[str, Any], patch: Any) -> dict[str, Any]:
    """Le patch de l'ecran pose sur `cfg` ; rend la configuration NEUVE, relue. Une cle inconnue s'ignore,
    une section se pose cle par cle."""
    neuve = copy.deepcopy(cfg)
    if isinstance(patch, dict):
        for cle, valeur in patch.items():
            if cle not in neuve:
                continue
            if isinstance(neuve[cle], dict) and isinstance(valeur, dict):
                neuve[cle] = {**neuve[cle], **valeur}
            else:
                neuve[cle] = valeur
    return lire_config(neuve)


def plan_change(avant: dict[str, Any], apres: dict[str, Any]) -> bool:
    """Ce qui oblige a refaire le plan du jour : la case, la plage, les lampes, l'historique visee."""
    return any(avant.get(cle) != apres.get(cle) for cle in ("actif", "plage", "lampes", "jours_avant"))


# ── Les vacances ────────────────────────────────────────────────────────────

def en_vacances(chauffage: Any, maintenant: datetime) -> bool:
    """La maison est-elle en vacances ? Le mode se pose a la main (« Partir en vacances ») ; une date de fin
    deja passee le ramene au planning, et ici elle compte tout de suite — le moteur du chauffage ne l'ecrit
    que a son prochain battement."""
    maison = chauffage.get("maison") if isinstance(chauffage, dict) else None
    if not isinstance(maison, dict) or maison.get("mode") != "vacances":
        return False
    fin = lire_instant(maison.get("vacances_fin"))
    return fin is None or fin > maintenant


# ── Le plan du jour ─────────────────────────────────────────────────────────

def graine(regle: str, lampe: str, jour: date) -> int:
    """La graine d'une lampe pour un jour : regle + lampe + jour. SHA-256, pas `hash()` : la valeur est la
    meme d'un lancement a l'autre, donc d'un redemarrage a l'autre."""
    brut = "%s|%s|%s" % (regle, lampe, jour.isoformat())
    return int.from_bytes(hashlib.sha256(brut.encode("utf-8")).digest()[:8], "big")


def decalage(germe: int) -> int:
    """Le decalage de la journee, en minutes, de -15 a +15 : le meme pour tous les creneaux d'une lampe."""
    return random.Random(germe).randint(-DECALAGE_MAX, DECALAGE_MAX)


def _minute(instant: datetime, vers_le_haut: bool = False) -> int:
    m = instant.hour * 60 + instant.minute
    if vers_le_haut and (instant.second or instant.microsecond):
        m += 1
    return m


def periodes_allumage(releves: Any, debut: datetime, fin: datetime) -> list[tuple[int, int]]:
    """Les periodes ou la lampe etait allumee entre `debut` et `fin` (deux instants avec fuseau, le meme
    jour local), en minutes depuis minuit.

    `releves` : [(instant, etat)] — les changements d'etat que l'enregistreur a gardes, le premier pouvant
    dater d'avant `debut` (l'etat a l'ouverture de la fenetre). Seul « on » compte comme allume : une lampe
    injoignable n'est pas une lampe allumee."""
    periodes: list[tuple[datetime, datetime]] = []
    depuis = None
    for instant, etat in sorted(releves or (), key=lambda r: r[0]):
        instant = max(debut, min(instant, fin))
        if str(etat).lower() == "on":
            if depuis is None:
                depuis = instant
        elif depuis is not None:
            periodes.append((depuis, instant))
            depuis = None
    if depuis is not None:
        periodes.append((depuis, fin))
    sortie = []
    for a, b in periodes:
        ma, mb = _minute(a.astimezone(debut.tzinfo)), _minute(b.astimezone(debut.tzinfo), True)
        if mb > ma:
            sortie.append((ma, mb))
    return sortie


def creneaux_depuis(periodes: Any, ecart: int, plage_debut: int, plage_fin: int) -> list[tuple[int, int]]:
    """Les periodes d'un autre jour, decalees de `ecart` minutes puis RAMENEES dans la plage ; un morceau
    qui n'y tient plus, ou devenu trop court, disparait ; ce qui se touche se joint."""
    bruts = []
    for a, b in periodes or ():
        a, b = max(a + ecart, plage_debut), min(b + ecart, plage_fin)
        if b - a >= CRENEAU_MIN:
            bruts.append((a, b))
    joints: list[tuple[int, int]] = []
    for a, b in sorted(bruts):
        if joints and a <= joints[-1][1]:
            joints[-1] = (joints[-1][0], max(joints[-1][1], b))
        else:
            joints.append((a, b))
    return joints


def creneau_au_hasard(germe: int, plage_debut: int, plage_fin: int) -> tuple[int, int]:
    """Sans historique : UN creneau, tire au hasard. Il commence dans la premiere moitie de la plage, dure
    de 20 min a 2 h et s'arrete au plus tard avec la plage."""
    hasard = random.Random(germe)
    debut = plage_debut + hasard.randint(0, (plage_fin - plage_debut) // 2)
    duree = hasard.randint(DUREE_MIN, DUREE_MAX)
    return debut, min(debut + duree, plage_fin)


def construire_plan(jour: date, lampes: Any, historiques: dict[str, Any], plage: dict[str, str],
                    regle: str = REGLE) -> list[dict[str, Any]]:
    """Le plan du jour : [{"lampe", "debut", "fin", "source"}], minutes depuis minuit, par heure de debut.

    `historiques[lampe]` : les periodes d'allumage du jour de reference (`periodes_allumage`), ou None quand
    la lampe n'a pas d'historique — elle prend alors un creneau au hasard. Une lampe qui a un historique
    mais n'y est jamais allumee n'a pas de creneau : ce jour-la, elle restait eteinte."""
    pd = minutes_de(plage.get("debut")) if isinstance(plage, dict) else None
    pf = minutes_de(plage.get("fin")) if isinstance(plage, dict) else None
    if pd is None or pf is None or pf - pd < LARGEUR_MIN:
        pd, pf = minutes_de(PLAGE_DEFAUT["debut"]), minutes_de(PLAGE_DEFAUT["fin"])
    plan = []
    for lampe in sorted({h for h in lampes or () if lampe_valide(h)}):
        germe = graine(regle, lampe, jour)
        periodes = (historiques or {}).get(lampe)
        if periodes is None:
            a, b = creneau_au_hasard(germe, pd, pf)
            plan.append({"lampe": lampe, "debut": a, "fin": b, "source": "hasard"})
            continue
        for a, b in creneaux_depuis(periodes, decalage(germe), pd, pf):
            plan.append({"lampe": lampe, "debut": a, "fin": b, "source": "historique"})
    return sorted(plan, key=lambda c: (c["debut"], c["lampe"]))


# ── Ce que le disque garde ──────────────────────────────────────────────────

def _nombre(x: Any) -> float | None:
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) and x == x else None


def lire_etat(brut: Any) -> tuple[dict[str, Any] | None, dict[str, dict[str, Any]]]:
    """(le plan du jour, les lampes que la simulation a allumees) relus du fichier d'etat. Ce qui est abime
    s'ecarte : au pire, un plan refait, et une lampe que la simulation n'ose plus eteindre."""
    if not isinstance(brut, dict):
        return None, {}
    miennes: dict[str, dict[str, Any]] = {}
    lues = brut.get("miennes")
    for haid, e in (lues.items() if isinstance(lues, dict) else ()):
        if not lampe_valide(haid) or not isinstance(e, dict):
            continue
        depuis, jusqua = _nombre(e.get("depuis")), _nombre(e.get("jusqua"))
        if depuis is None or jusqua is None:
            continue
        essais = e.get("essais")
        miennes[haid] = {"depuis": depuis, "jusqua": jusqua,
                         "essais": essais if isinstance(essais, int) and not isinstance(essais, bool) and essais >= 0 else 0}
        if len(miennes) >= MAX_LAMPES:
            break
    plan = None
    brut_plan = brut.get("plan")
    if isinstance(brut_plan, dict) and isinstance(brut_plan.get("jour"), str):
        creneaux = []
        for c in brut_plan.get("creneaux") if isinstance(brut_plan.get("creneaux"), list) else ():
            if not isinstance(c, dict) or not lampe_valide(c.get("lampe")):
                continue
            debut, fin = _nombre(c.get("debut")), _nombre(c.get("fin"))
            etat = c.get("etat")
            if debut is None or fin is None or fin <= debut or etat not in ETATS:
                continue
            source = c.get("source")
            raison = c.get("raison")
            creneaux.append({"lampe": c["lampe"], "debut": debut, "fin": fin,
                             "source": source if source in SOURCES else "hasard", "etat": etat,
                             "raison": raison if isinstance(raison, str) else ""})
        plan = {"jour": brut_plan["jour"], "creneaux": creneaux[: MAX_LAMPES * 8]}
    return plan, miennes
