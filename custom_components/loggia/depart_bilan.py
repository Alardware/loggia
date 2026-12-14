"""Le bilan d'un depart : ce qui reste ouvert, ce qui reste allume (lot B, ADR 0402, C3).

Le jumeau Python de `src/depart.js` (`restesAvantDepart`), pour la partie « ce qui
restera ouvert » : portes de garage et portails motorises, puis portes et fenetres,
puis serrures non verrouillees. Une fixture commune, `tests/fixtures/depart_parite.json`,
est lue par les tests des deux langues ; si l'une bouge sans l'autre, l'un rougit.

Ce qui s'y ajoute, propre au serveur : ce qui reste ALLUME apres un depart
(`encore_allume`) — des lecteurs multimedias en marche, des prises que la personne
a designees comme un fer, une cafetiere ou un radiateur, et les lumieres que le
depart n'a pas eteintes. Jamais par le nom : la classe d'un ouvrant, le domaine d'une
entite, le type choisi dans la fiche d'une prise.

Pur : ni Home Assistant, ni horloge. Les etats sont des objets (`.state`, `.attributes`)
ou des dicts ; `plateforme`, `masque` et `voisins` sont fournis par l'appelant.
"""
from __future__ import annotations

import math
from typing import Any, Callable

# Les `cover` qu'on ferme en partant : pas les volets, seulement ce qui ouvre la maison.
CLASSES_PORTAIL = ("garage", "gate")
CLASSES_PORTE = ("door", "garage_door")
CLASSES_FENETRE = ("window", "opening")
MUETS = ("unavailable", "unknown")
# Le seuil du « fermé » d'un volet roulant ou d'un portail (src/voletecran.js : SEUIL_FERME).
SEUIL_FERME = 2
# Une serrure qui n'est pas verrouillee (src/depart.js : NON_VERROUILLEE).
NON_VERROUILLEE = ("unlocked", "unlocking", "open", "opening", "jammed")
# Un lecteur qui joue, ou qui est en pause, est « reste allume » ; en veille, non.
MEDIAS_ALLUMES = ("on", "playing", "paused", "buffering")
# Les types de prise qu'une personne designe pour ce qui chauffe : un fer, une cafetiere, un radiateur
# (src/prises.js, `TYPES_PRISE` ; le type se CHOISIT dans la fiche, il ne se devine pas du nom).
TYPES_QUI_CHAUFFENT = ("fer", "cafe", "radia")


def _etat(st: Any) -> Any:
    return st.get("state") if isinstance(st, dict) else getattr(st, "state", None)


def _attrs(st: Any) -> dict:
    a = st.get("attributes") if isinstance(st, dict) else getattr(st, "attributes", None)
    return a if isinstance(a, dict) else {}


def _vivant(st: Any) -> bool:
    return st is not None and _etat(st) is not None and str(_etat(st)) not in MUETS


def _nom(haid: str, st: Any) -> str:
    return str(_attrs(st).get("friendly_name") or haid)


def _groupe(haid: str, st: Any, plateforme: Callable[[str], Any]) -> bool:
    return isinstance(_attrs(st).get("entity_id"), list) or plateforme(haid) == "group"


def _nombre(valeur: Any) -> float:
    """`Number(x)` de l'ecran, sur ce que Home Assistant ecrit dans `current_position` : un nombre, une
    chaine de chiffres, ou rien de lisible (NaN)."""
    if isinstance(valeur, bool):
        return float(valeur)
    if isinstance(valeur, (int, float)):
        return float(valeur)
    if valeur is None:
        return 0.0
    if isinstance(valeur, str):
        t = valeur.strip()
        if t == "":
            return 0.0
        try:
            return float(t)
        except ValueError:
            return math.nan
    return math.nan


def _position(st: Any) -> float:
    attrs = _attrs(st)
    p = _nombre(attrs["current_position"]) if "current_position" in attrs else math.nan
    if math.isfinite(p):
        return p
    return 0.0 if _etat(st) == "closed" else 100.0


def _cover_ferme(st: Any, position: float) -> bool:
    return _etat(st) == "closed" or position <= SEUIL_FERME


def famille_ouvrant(device_class: Any) -> str | None:
    if device_class in CLASSES_PORTE:
        return "portes"
    if device_class in CLASSES_FENETRE:
        return "fenetres"
    return None


def restes_avant_depart(etats: dict, *, plateforme: Callable[[str], Any] = lambda _h: None,
                        masque: Callable[[str], bool] = lambda _h: False,
                        voisins: Callable[[str], list] = lambda _h: [],
                        verrouille: bool = False) -> dict[str, list]:
    """Ce qui restera ouvert si l'on part maintenant : `{portails, ouverts, serrures}`, comme `restesAvantDepart`."""
    out: dict[str, list] = {"portails": [], "ouverts": [], "serrures": []}
    if not isinstance(etats, dict):
        return out
    ids = sorted(etats)
    for haid in ids:
        if not haid.startswith("cover."):
            continue
        st = etats[haid]
        if not _vivant(st) or _groupe(haid, st, plateforme) or masque(haid):
            continue
        if _attrs(st).get("device_class") not in CLASSES_PORTAIL:
            continue
        # Un portail qui se ferme deja n'est plus un reste.
        if _etat(st) == "closing" or _cover_ferme(st, _position(st)):
            continue
        out["portails"].append({"id": haid, "nom": _nom(haid, st)})
    portes: list[dict] = []
    fenetres: list[dict] = []
    for haid in ids:
        if not haid.startswith("binary_sensor."):
            continue
        st = etats[haid]
        if not _vivant(st) or _etat(st) != "on" or _groupe(haid, st, plateforme) or masque(haid):
            continue
        dc = _attrs(st).get("device_class")
        famille = famille_ouvrant(dc)
        if not famille:
            continue
        v = voisins(haid)
        # Le capteur de porte de garage que porte l'appareil d'un portail motorise se tait : le portail le dit deja.
        if dc == "garage_door" and isinstance(v, list) and "cover" in v:
            continue
        (portes if famille == "portes" else fenetres).append({"id": haid, "nom": _nom(haid, st), "famille": famille})
    out["ouverts"] = portes + fenetres
    for haid in ids:
        if not haid.startswith("lock."):
            continue
        st = etats[haid]
        if not _vivant(st) or _groupe(haid, st, plateforme) or masque(haid) or str(_etat(st)) not in NON_VERROUILLEE:
            continue
        bloquee = _etat(st) == "jammed"
        code = bool(_attrs(st).get("code_format"))
        # Le scenario la verrouillera : rien a dire.
        if verrouille and not bloquee and not code:
            continue
        out["serrures"].append({"id": haid, "nom": _nom(haid, st), "bloquee": bloquee, "code": code})
    return out


def reste_quelque_chose(r: dict) -> bool:
    return bool(r) and (len(r["portails"]) + len(r["ouverts"]) + len(r.get("serrures") or [])) > 0


def encore_allume(etats: dict, *, lumieres: list[str], types: dict[str, str], protegees: set[str],
                  masque: Callable[[str], bool] = lambda _h: False,
                  plateforme: Callable[[str], Any] = lambda _h: None) -> dict[str, list]:
    """Ce qui reste allume apres le depart, et que le bouton « Eteindre » sait eteindre :
    `{lumieres, medias, prises}`, chacune une liste `{id, nom}` triee.

    `lumieres` : celles que le depart n'a pas eteintes (`presence._async_allumees` : veilleuses et
    ampoules hors tension deja ecartees). `types` : le type CHOISI de chaque prise (`loggia_prises.types`) ;
    seules celles qui chauffent comptent. `protegees` : les prises que la maison ne coupe jamais."""
    out: dict[str, list] = {"lumieres": [], "medias": [], "prises": []}
    for haid in sorted(lumieres):
        st = etats.get(haid)
        if _vivant(st) and str(_etat(st)).lower() == "on":
            out["lumieres"].append({"id": haid, "nom": _nom(haid, st)})
    for haid in sorted(etats):
        st = etats[haid]
        if not _vivant(st) or _groupe(haid, st, plateforme) or masque(haid):
            continue
        if haid.startswith("media_player.") and str(_etat(st)).lower() in MEDIAS_ALLUMES:
            out["medias"].append({"id": haid, "nom": _nom(haid, st)})
        elif (haid.startswith("switch.") and types.get(haid) in TYPES_QUI_CHAUFFENT
              and str(_etat(st)).lower() == "on" and haid not in protegees):
            out["prises"].append({"id": haid, "nom": _nom(haid, st)})
    return out


def rien_d_allume(a: dict) -> bool:
    return not (a["lumieres"] or a["medias"] or a["prises"])


def noms(liste: list[dict]) -> str:
    """Les noms d'une liste, separes par une virgule."""
    return ", ".join(x["nom"] for x in liste)
