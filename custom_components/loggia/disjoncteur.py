"""La charge du disjoncteur (lot D, ADR 0406, C17).

Pourquoi ce module existe
─────────────────────────
Le disjoncteur general saute quand la maison tire plus que la puissance
souscrite : le four, la plaque et le chauffe-eau ensemble, un soir d'hiver.
L'ecran le montre en direct (« 74 % de vos 9 kVA », `energiecomptes.js`) ;
ici, la veille du serveur le dit au telephone des personnes a la maison quand
la charge reste au-dessus du seuil quelques minutes — sans ecran ouvert, une
fois par episode. Elle ne coupe rien : qui est la decide quoi eteindre.

La puissance souscrite n'est JAMAIS supposee : saisie dans les reglages de
l'energie (`loggia_energie`, `kva`), sinon decouverte — un capteur en kVA ou
en VA qui ne MESURE pas (range en diagnostic ou en configuration, ou sans
`state_class`), et une seule valeur. Ni l'une ni l'autre : rien.

La puissance de la maison est celle du reseau : le flux net de la fiche
Energie (`consoNow`, positif en import), sinon la puissance d'achat
(`gridNow`), sinon les puissances que le tableau Energie de Home Assistant
nomme sur ses sources reseau (`stat_rate`, ses trois formes — `resolve.js`).

Pur : des etats, des reglages et des preferences entrent, des nombres sortent.
"""
from __future__ import annotations

from typing import Any

# La charge, en %, au-dela de laquelle la veille previent ; et combien de minutes elle doit durer.
SEUIL_DEFAUT = 90
DUREE_DEFAUT_MIN = 3
SEUIL_BORNES = (50, 100)
DUREE_BORNES = (1, 30)
# Une souscription au-dela n'en est pas une (36 kVA : le plus haut branchement en basse tension).
KVA_MAX = 36.0


def _nombre(v: Any) -> float | None:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or abs(v) == float("inf"):
        return None
    return float(v)


def _borne(v: Any, bornes: tuple, defaut: int) -> int:
    n = _nombre(v)
    return defaut if n is None else int(max(bornes[0], min(bornes[1], n)))


def propre(brut: Any) -> dict[str, Any]:
    """Le reglage de la veille, relu propre : un vrai booleen (allumee d'emblee), un seuil et une duree bornes."""
    b = brut if isinstance(brut, dict) else {}
    return {"actif": b.get("actif") is not False,
            "seuil": _borne(b.get("seuil"), SEUIL_BORNES, SEUIL_DEFAUT),
            "duree_min": _borne(b.get("duree_min"), DUREE_BORNES, DUREE_DEFAUT_MIN)}


def kva_saisi(reglages: Any) -> float | None:
    """La puissance souscrite saisie (`loggia_energie.kva`), en kVA, ou None."""
    n = _nombre(reglages.get("kva")) if isinstance(reglages, dict) else None
    return n if n is not None and 0 < n <= KVA_MAX else None


def kva_decouvert(lectures) -> float | None:
    """La puissance souscrite DECOUVERTE, en kVA, ou None. `lectures` : des
    `(etat, unite, state_class, categorie)` pour chaque capteur vivant, visible
    et active. Plusieurs valeurs differentes : aucune n'est choisie."""
    vues: set = set()
    for etat, unite, state_class, categorie in lectures or ():
        if unite not in ("kVA", "VA"):
            continue
        if not (categorie in ("diagnostic", "config") or not state_class):
            continue
        try:
            n = float(etat)
        except (TypeError, ValueError):
            continue
        if n != n or n <= 0:
            continue
        kva = n / 1000 if unite == "VA" else n
        if kva <= KVA_MAX:
            vues.add(round(kva, 2))
    return next(iter(vues)) if len(vues) == 1 else None


def _texte(v: Any) -> str | None:
    return v if isinstance(v, str) and v.startswith("sensor.") else None


def puissances_reseau(fiche: Any, prefs: Any) -> list[str]:
    """Les capteurs de la puissance du reseau : un flux net (negatif a la revente) ou une puissance d'achat — le
    plancher a zero de `charge` les lit pareil. La fiche Energie d'abord, le tableau de Home Assistant ensuite ; rien
    sinon."""
    f = fiche if isinstance(fiche, dict) else {}
    conso = _texte(f.get("consoNow"))
    if conso:
        return [conso]
    parts = [x for x in (f.get("consoNowParts") or []) if _texte(x)] if isinstance(f.get("consoNowParts"), list) else []
    if parts:
        return sorted(set(parts))
    achat = _texte(f.get("gridNow"))
    if achat:
        return [achat]

    def rate(x: Any) -> str | None:
        if not isinstance(x, dict):
            return None
        pc = x.get("power_config") if isinstance(x.get("power_config"), dict) else {}
        return _texte(x.get("stat_rate")) or _texte(pc.get("stat_rate"))

    ids: list[str] = []
    sources = (prefs.get("energy_sources") if isinstance(prefs, dict) else None) or []
    for s in sources if isinstance(sources, list) else []:
        if not isinstance(s, dict) or s.get("type") != "grid":
            continue
        for r in [rate(s)] + [rate(p) for p in (s.get("power") if isinstance(s.get("power"), list) else [])]:
            if r and r not in ids:
                ids.append(r)
    return sorted(ids)


def charge(watts_lus, kva: float | None) -> int | None:
    """La charge du disjoncteur, en % (0 a 100), ou None : sans souscription, ou quand aucune mesure ne se lit. Les
    mesures s'additionnent (deux connexions) ; un flux net negatif — la maison revend — ne tire rien du reseau."""
    if kva is None or kva <= 0:
        return None
    lus = [w for w in (watts_lus or ()) if w is not None]
    if not lus:
        return None
    return int(max(0, min(100, round(max(0.0, sum(lus)) / (kva * 1000) * 100))))
