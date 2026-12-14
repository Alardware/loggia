"""Une fenetre BASCULEE : la poignee qui le dit (lot G, ADR 0409 ; M9).

Le jumeau de `src/basculee.js` : le serveur previent aussi (« Fenetre est basculee depuis 20 min »), et il doit reconnaitre la
poignee comme l'ecran — mêmes mots, memes regles. `tests/lotg_ouvertures.test.mjs` lit les deux listes et refuse qu'elles divergent.

La poignee ne se reconnait ni a un nom ni a un identifiant : c'est un `sensor` du meme appareil que le contact dont la liste de
valeurs (`options`) contient a la fois un mot de la bascule, un mot de l'ouvert et un mot du ferme. Sans elle, rien ne change : le
contact seul decide. Le contact reste maitre de « ouverte ou fermee » ; « basculee » ne vient que preciser une ouverture.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any, Iterable, Mapping

RACINES_BASCULE = ("tilt", "kipp", "gekipp", "inclin", "bascul", "basculat", "kantel", "gekanteld", "uchyl", "ribalt", "oscillo")
MOTS_OUVERT = ("open", "opened", "opening", "ouvert", "ouverte", "offen", "geoffnet", "abierto", "abierta", "aperto", "aperta", "otwarte", "otwarty", "geopend")
MOTS_FERME = ("closed", "close", "closing", "ferme", "fermee", "geschlossen", "zu", "cerrado", "cerrada", "chiuso", "chiusa", "zamkniete", "zamkniety", "gesloten", "dicht")


def mots_de(valeur: Any) -> list[str]:
    """Les mots d'une valeur, sans accents ni casse ni ponctuation."""
    brut = "" if valeur is None else str(valeur)
    sans = "".join(c for c in unicodedata.normalize("NFD", brut) if not unicodedata.combining(c)).lower()
    return [m for m in re.split(r"[^a-z0-9]+", sans) if m]


def dit_bascule(valeur: Any) -> bool:
    return any(m.startswith(RACINES_BASCULE) for m in mots_de(valeur))


def dit_ouvert(valeur: Any) -> bool:
    return not dit_bascule(valeur) and any(m in MOTS_OUVERT for m in mots_de(valeur))


def dit_ferme(valeur: Any) -> bool:
    return not dit_bascule(valeur) and any(m in MOTS_FERME for m in mots_de(valeur))


def est_liste_poignee(options: Any) -> bool:
    """Les trois mots a la fois, ni un de moins."""
    liste = [o for o in options if isinstance(o, str)] if isinstance(options, (list, tuple)) else []
    return any(map(dit_bascule, liste)) and any(map(dit_ouvert, liste)) and any(map(dit_ferme, liste))


def poignee_de(ids: Iterable[str], etats: Mapping[str, Any]) -> dict[str, Any] | None:
    """La poignee parmi les entites d'un appareil : `{id, bascule}`, ou None. Une poignee muette n'est pas lue."""
    for haid in ids or ():
        if not isinstance(haid, str) or not haid.startswith("sensor."):
            continue
        st = etats.get(haid) if etats is not None else None
        if st is None or not est_liste_poignee((getattr(st, "attributes", None) or {}).get("options")):
            continue
        if str(st.state) in ("unavailable", "unknown"):
            return None
        return {"id": haid, "bascule": dit_bascule(st.state)}
    return None
