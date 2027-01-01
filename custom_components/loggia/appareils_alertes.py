"""Les quatre alertes des appareils de la maison, jugees au serveur (lot C2, ADR 0414).

Quatre choses que l'ecran dit deja, et que le telephone doit dire aussi quand l'ecran est ferme :
  * C20 - la tablette murale qui se decharge (`src/tablettes.js`) ;
  * M4  - la cuve presque vide, ou « commandez maintenant » quand la date de commande est atteinte
          (`src/composes.js`, `src/reservesvue.js`, `src/restant.js`) ;
  * M8  - la voiture a brancher, le soir (`voitureABrancher`) ;
  * M13 - l'encre presque vide (`encresVides`).

Ce module est PUR : ni Home Assistant, ni horloge, ni disque. Il recoit une photo du registre (`entrees`, une par entite, la
meme que l'index de l'ecran : appareil, plateforme, classe, cle de traduction, categorie) et les etats, et rend des CAUSES - ce
qui est vrai maintenant, jamais ce qui a deja ete dit : `veilles.py` tient les episodes (une notification par episode, remplacee,
puis retiree). La reconnaissance est celle de l'ecran, a la lettre : classes, plateformes, cles de traduction, JAMAIS un nom et
jamais un identifiant ecrit en dur. `tests/fixtures/appareils_alertes_parite.json` est jouee par les deux langages.

Une entree : {"device", "platform", "classe", "cle", "categorie", "cachee", "desactivee", "appareil"} ; `classe` est la
`device_class` du registre, sinon sa `original_device_class` (comme `deviceClass` de l'index). Un etat : tout objet qui porte
`.state` et `.attributes` (un `State` de Home Assistant)."""
from __future__ import annotations

import math
import re
import unicodedata
from typing import Any

# Les seuils de l'ecran, un par un : src/tablettes.js (SEUIL_TABLETTE), src/composes.js (CUVE_BASSE, ENCRE_VIDE, VOITURE_BASSE).
SEUIL_TABLETTE = 20
CUVE_BASSE = 10
ENCRE_VIDE = 5
VOITURE_BASSE = 20

# Les quatre interrupteurs de Parametres > Alertes (`loggia_alertes.appareils`) : allumes tant qu'on ne les a pas coupes.
INTERRUPTEURS = ("tablette", "cuve", "voiture", "encre")
CLE_CUVES = "loggia_cuves"
# Les appareils qu'un administrateur a sortis des voitures (30/12, ADR 0443) : {appareil: true}, la cle de l'ecran (src/state.js).
CLE_PAS_VOITURES = "loggia_pas_voitures"
DELAI_MAX = 60
UNITES_DISTANCE = {"mm": 1, "cm": 10}

MUETS = ("unavailable", "unknown")


def interrupteurs(alertes: Any) -> dict[str, bool]:
    """Les quatre interrupteurs de `loggia_alertes.appareils` : un interrupteur absent est allume - une alerte qu'on n'a pas
    coupee reste donnee ; seul `False` l'eteint."""
    propres = alertes.get("appareils") if isinstance(alertes, dict) else None
    propres = propres if isinstance(propres, dict) else {}
    return {k: propres.get(k) is not False for k in INTERRUPTEURS}


# ── Lire un etat ──────────────────────────────────────────────────────────────
def _attrs(st: Any) -> dict:
    a = getattr(st, "attributes", None)
    return a if isinstance(a, dict) else {}


def _etat(st: Any) -> str | None:
    """L'etat lisible : jamais « unavailable » ni « unknown »."""
    v = getattr(st, "state", None)
    return None if v is None or str(v) in MUETS else str(v)


def _nombre(st: Any) -> float | None:
    v = _etat(st)
    if v is None or v.strip() == "":
        return None
    try:
        n = float(v)
    except ValueError:
        return None
    return n if math.isfinite(n) else None


def _arrondi(n: float) -> int:
    """L'arrondi de l'ecran (`Math.round` : la moitie monte), pas celui de Python (vers le pair)."""
    return int(math.floor(n + 0.5))


def _allume(st: Any) -> bool:
    return _etat(st) == "on"


def _domaine(haid: str) -> str:
    return haid.split(".", 1)[0]


# ── Regrouper les entites par appareil, comme `composesDe` ───────────────────────
def appareils_de(entrees: dict[str, dict]) -> dict[str, list[str]]:
    """{appareil: [entites]} : sans appareil, cachee ou desactivee, une entite ne compte pas ; les entites sont triees."""
    par: dict[str, list[str]] = {}
    for haid, x in entrees.items():
        if not x or not x.get("device") or x.get("cachee") or x.get("desactivee"):
            continue
        par.setdefault(x["device"], []).append(haid)
    for ids in par.values():
        ids.sort()
    return par


# ── La voiture (src/composes.js : voitureDe) ───────────────────────────────────
def _mots(s: str) -> list[str]:
    return s.split(" ")


_V = {
    # La batterie de TRACTION. `car_battery_percentage` est celle de 12 V (Kia, Hyundai), de la meme classe `battery`.
    "batterie": _mots("charge_state_battery_level charge_state_usable_battery_level battery_percentage ev_battery_level ev_battery_percentage soc"),
    "douze": _mots("car_battery_percentage"),
    "carburant": _mots("fuel_level tanklevelpercent"),
    "compteur": _mots("vehicle_state_odometer mileage odometer"),
    "autonomie": _mots("total_range total_driving_range remaining_range_total charge_state_battery_range battery_autonomy distance_to_empty_battery electric_range ev_range ev_driving_range rangeelectrickm remaining_range_electric fuel_autonomy distance_to_empty_tank range fuel_driving_range rangeliquid remaining_range_fuel"),
    "verrou": _mots("vehicle_state_locked lock door_lock door_locks"),
    "trappe": _mots("charge_state_charge_port_latch"),
    "cable": _mots("charge_state_conn_charge_cable charger_connection_status"),
}
_EN_CHARGE = ("charging", "charge_in_progress")
# Une voiture compte sa route en kilometres ou en miles ; en metres, c'est la precision d'un GPS, une altitude, une hauteur (ADR 0422).
_UNITES_ROUTE = ("km", "mi")
# Les plateformes de traceurs d'objets (src/state.js : TRACEURS_OBJETS) : un collier, un sac, un velo ne sont pas une voiture.
_TRACEURS_OBJETS = ("invoxia", "invoxia_biotracker", "tile", "tractive", "traccar_server")
# Les portieres, la trappe de charge (une `cover`, qui n'en est pas une) et les pneus, comme src/composes.js (OUVRANTS, V.trappeCover, PNEU).
_OUVRANTS = ("door", "window", "opening", "garage_door")
_TRAPPE_COVER = _mots("charge_state_charge_port_door_open charge_port charge_port_door charging_flap")
_PNEU = re.compile("tire|tyre|tpms")


def _premier(ids: list[str], ordre: list[str], tk) -> str | None:
    """Le premier de `ids` dont la cle vient le plus tot dans `ordre` (a egalite, l'ordre des entites), ou None."""
    trouves = [i for i in ids if tk(i) in ordre]
    trouves.sort(key=lambda i: ordre.index(tk(i)))
    return trouves[0] if trouves else None


def voiture_de(ids: list[str], etats: dict, entrees: dict[str, dict]) -> dict | None:
    """Les roles d'une voiture sur les entites `ids` d'un appareil, ou None si ce n'en est pas une - ceux que l'alerte lit."""
    def tk(i: str) -> str:
        return entrees[i].get("cle") or ""

    def cls(i: str) -> str:
        return _attrs(etats.get(i)).get("device_class") or entrees[i].get("classe") or ""

    def de(domaine: str, classes: tuple | list | None = None) -> list[str]:
        return [i for i in ids if _domaine(i) == domaine and (not classes or cls(i) in classes)]

    # Ni un robot (une tondeuse a un compteur et une position), ni un telephone (son podometre est une distance), ni un traceur d'objet.
    if (de("vacuum") or de("lawn_mower") or any(entrees[i].get("platform") == "mobile_app" for i in ids)
            or any(entrees[i].get("platform") in _TRACEURS_OBJETS for i in de("device_tracker"))):
        return None

    def classe_etat(i: str) -> str:
        return _attrs(etats.get(i)).get("state_class") or ""

    def de_route(i: str) -> bool:
        return tk(i) in _V["autonomie"] or tk(i) in _V["compteur"]

    def en_km(i: str) -> bool:
        u = _attrs(etats.get(i)).get("unit_of_measurement")
        return u in _UNITES_ROUTE if u else de_route(i)

    # En kilometres ou en miles ; sans unite publiee, seulement une distance que sa cle nomme.
    distances = [i for i in de("sensor", ["distance"]) if en_km(i)]
    if not any(de_route(i) or classe_etat(i) not in ("total_increasing", "total") for i in distances):
        return None
    verrous = [i for i in de("lock") if tk(i) not in _V["trappe"]]
    batteries = [i for i in de("sensor", ["battery"]) if tk(i) not in _V["douze"]]
    batterie_nommee = _premier(batteries, _V["batterie"], tk)
    prise = (de("binary_sensor", ["plug"]) or [None])[0] or next((i for i in ids if tk(i) in _V["cable"]), None)
    charge = (de("binary_sensor", ["battery_charging"]) or [None])[0] or next(
        (i for i in de("sensor") if isinstance(_attrs(etats.get(i)).get("options"), list)
         and any(o in _EN_CHARGE for o in _attrs(etats.get(i))["options"])), None)
    v = {
        "genre": "voiture",
        "position": (de("device_tracker") or [None])[0],
        "verrou": verrous[0] if len(verrous) == 1 else _premier(verrous, _V["verrou"], tk),
        "verrous": de("binary_sensor", ["lock"]),
        "prise": prise,
        "charge": charge,
        "batterie": batterie_nommee or (batteries[0] if len(batteries) == 1 else None),
        "carburant": _premier(de("sensor"), _V["carburant"], tk),
        "mouvement": (de("binary_sensor", ["moving"]) or [None])[0],
        "vitesse": (de("sensor", ["speed"]) or [None])[0],
    }
    # Un INDICE FORT, ce qu'une voiture est seule a avoir : un verrou, une prise, ou une batterie de traction et un carburant que leur
    # cle nomme. Ni une pile, ni une position, ni une charge : un collier GPS a les trois (ADR 0422). Les deux dernieres ne comptent
    # qu'avec une distance que sa cle nomme, des portieres ou des pneus.
    if v["verrou"] or v["verrous"] or v["prise"] or batterie_nommee or v["carburant"]:
        return v
    ouvrants = de("binary_sensor", _OUVRANTS) or [i for i in de("cover", ["door"]) if tk(i) not in _TRAPPE_COVER]
    pneus = [i for i in de("binary_sensor", ["problem"]) if _PNEU.search(tk(i))]
    preuves = any(de_route(i) for i in distances) or ouvrants or pneus or len(de("sensor", ["pressure", "atmospheric_pressure"])) > 1
    return v if (v["position"] or v["charge"]) and preuves else None


def voiture_a_brancher(c: dict, etats: dict) -> int | None:
    """Le niveau de la batterie de traction, en % entiers, si la voiture est basse et pas branchee ; None sinon. Il faut qu'elle
    dise si elle est branchee (une prise ou un etat de charge), et qu'elle ne roule pas."""
    if not c or not c.get("batterie") or (not c.get("prise") and not c.get("charge")):
        return None
    n = _nombre(etats.get(c["batterie"]))
    if n is None or n >= VOITURE_BASSE:
        return None
    branchee = _allume(etats.get(c["prise"])) or _etat(etats.get(c["prise"])) == "connected"
    en_charge = _allume(etats.get(c["charge"])) or _etat(etats.get(c["charge"])) in _EN_CHARGE
    vitesse = _nombre(etats.get(c["vitesse"]))
    en_route = _allume(etats.get(c["mouvement"])) or (vitesse is not None and vitesse > 0)
    return None if branchee or en_charge or en_route else _arrondi(n)


# ── Les genres que l'ecran reconnait AVANT la cuve et l'imprimante ───────────────
_PLATEFORMES_ANIMAUX = ("litterrobot", "petkit", "petlibro")
_PLATEFORMES_ELECTRO = ("home_connect", "homeconnect_ws", "miele", "smartthings", "lg_thinq", "whirlpool", "liebherr", "matter", "hon")
# [domaine, cles] : les roles qui font d'un appareil une litiere ou une fontaine, par leurs cles de traduction (src/composes.js, table A).
_ROLES_ANIMAL = (("binary_sensor", "wastebin waste_bin rubbish_full_state"), ("sensor", "waste_drawer"),
                 ("sensor", "status_code litter_state max_work_state running_state"), ("sensor", "litter_level"),
                 ("binary_sensor", "litter sand_lack"), ("binary_sensor", "water_level lack_warning"),
                 ("sensor", "filter filter_percent"), ("sensor", "filter_left_days remaining_filter_days"),
                 ("binary_sensor", "replace_filter"))


def _animal(ids: list[str], entrees: dict[str, dict]) -> bool:
    """Une litiere ou une fontaine (src/composes.js : animalDe) : un role de litiere ou de fontaine, sur une plateforme d'animaux."""
    for i in ids:
        if entrees[i].get("platform") not in _PLATEFORMES_ANIMAUX:
            continue
        cle = entrees[i].get("cle")
        if any(_domaine(i) == d and cle in _mots(cles) for d, cles in _ROLES_ANIMAL):
            return True
    return False


def _norm(s: Any) -> str:
    sans = unicodedata.normalize("NFD", str("" if s is None else s).lower())
    return re.sub(r"[^a-z0-9]+", "", "".join(c for c in sans if not unicodedata.combining(c)))


_MARCHE = ("run", "running", "inuse", "autocleaning", "operation")
_PAUSE = ("pause", "paused")
_TERMINE = ("finished", "programended", "end", "ended", "completed", "complete", "done")
_PAS_UN_ELECTRO = ("vacuum", "lawn_mower", "climate", "water_heater", "camera", "media_player", "cover")


def _liste_etat(options: Any) -> bool:
    if not isinstance(options, list):
        return False
    mots = [_norm(o) for o in options]
    return any(m in _MARCHE for m in mots) and any(m in _TERMINE or m in _PAUSE for m in mots)


def _electromenager(ids: list[str], etats: dict, entrees: dict[str, dict]) -> bool:
    """Un appareil d'electromenager connecte (src/electromenager.js : electromenagerDe) : une plateforme de la liste et un
    capteur dont les options sont celles d'un etat de programme."""
    if not any(entrees[i].get("platform") in _PLATEFORMES_ELECTRO for i in ids) or any(_domaine(i) in _PAS_UN_ELECTRO for i in ids):
        return False
    return any(_domaine(i) == "sensor" and _liste_etat(_attrs(etats.get(i)).get("options")) for i in ids)


# ── L'imprimante (src/composes.js : imprimanteDe) ──────────────────────────────
_ENCRE_BROTHER = re.compile(r"^(black|cyan|magenta|yellow)_(toner|ink)_remaining$")


def imprimante_de(ids: list[str], etats: dict, entrees: dict[str, dict]) -> dict | None:
    """Les encres d'une imprimante IPP ou Brother, ou None. Un marqueur IPP de toner USAGE (`waste...`) se remplit : ce n'est pas une
    encre."""
    plateforme = next((p for p in ("ipp", "brother") if any(entrees[i].get("platform") == p for i in ids)), None)
    if not plateforme:
        return None

    def tk(i: str) -> str:
        return entrees[i].get("cle") or ""

    capteurs = [i for i in ids if _domaine(i) == "sensor" and entrees[i].get("platform") == plateforme]
    ipp = plateforme == "ipp"
    def est_etat(i: str) -> bool:
        if ipp:
            return tk(i) == "printer" or _attrs(etats.get(i)).get("uri_supported") is not None
        return tk(i) in ("status", "printer_status")

    etat = next((i for i in capteurs if est_etat(i)), None)
    if ipp:
        encres = [i for i in capteurs if (tk(i) == "marker" or _attrs(etats.get(i)).get("marker_type") is not None)
                  and not re.search(r"waste", str(_attrs(etats.get(i)).get("marker_type") or ""))]
    else:
        encres = [i for i in capteurs if _ENCRE_BROTHER.match(tk(i))]
    if not etat and not encres:
        return None
    return {"genre": "imprimante", "etat": etat, "encres": encres}


def encres_vides(c: dict, etats: dict) -> list[str]:
    """Les cartouches presque vides, lues maintenant."""
    out = []
    for i in c.get("encres") or []:
        n = _nombre(etats.get(i))
        if n is not None and n <= ENCRE_VIDE:
            out.append(i)
    return out


# ── La cuve (src/composes.js : cuveDe ; src/cuves.js) ───────────────────────────
_UNITES_CUVE = ("L", "l", "m³", "gal", "ft³")
_PAS_UNE_CUVE = ("water_heater", "climate", "vacuum", "lawn_mower", "humidifier", "fan")


def _entier_positif(v: Any) -> int:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0
    return max(0, _arrondi(n)) if math.isfinite(n) else 0


def reglage_cuve(table: Any, appareil: str) -> dict:
    """Ce que `loggia_cuves` dit d'un appareil : {delai, mesure, hauteur, unite}. Deux formes se lisent : un nombre (l'ancienne -
    le delai de livraison, en jours) et un objet {delai, mesure, hauteur, unite}. Une designation sans capteur ne designe rien."""
    brut = table.get(appareil) if isinstance(table, dict) else None
    if isinstance(brut, dict):
        mesure = brut.get("mesure")
        mesure = mesure if isinstance(mesure, str) and mesure.find(".") > 0 else None
        try:
            hauteur = max(0.0, float(brut.get("hauteur") or 0))
        except (TypeError, ValueError):
            hauteur = 0.0
        if not math.isfinite(hauteur):
            hauteur = 0.0
        unite = brut.get("unite") if mesure and brut.get("unite") in UNITES_DISTANCE else None
        return {"delai": _entier_positif(brut.get("delai")), "mesure": mesure, "hauteur": hauteur if mesure else 0.0, "unite": unite}
    return {"delai": _entier_positif(brut), "mesure": None, "hauteur": 0.0, "unite": None}


def pourcent_de_distance(mesure: Any, unite_mesure: Any, hauteur: Any, unite_hauteur: Any) -> float | None:
    """Le niveau d'une cuve en distance, en % : la mesure / la hauteur de la cuve pleine, toutes deux ramenees au millimetre ;
    entre 0 et 100, au dixieme. None sans hauteur, sans unite connue, ou sans mesure."""
    f, g = UNITES_DISTANCE.get(unite_mesure), UNITES_DISTANCE.get(unite_hauteur)
    try:
        v, h = float(mesure), float(hauteur)
    except (TypeError, ValueError):
        return None
    if not f or not g or mesure is None or mesure == "" or not math.isfinite(v) or not math.isfinite(h) or h <= 0:
        return None
    return math.floor(max(0.0, min(100.0, (v * f) / (h * g) * 100)) * 10 + 0.5) / 10


def cuve_de(ids: list[str], etats: dict, entrees: dict[str, dict], declaree: dict | None = None) -> dict | None:
    """La cuve de l'appareil : un volume stocke (classe `volume_storage`, en litres, metres cubes ou gallons) - son pourcentage
    est le capteur en % sans classe, hors diagnostic -, ou une jauge que l'administrateur a DESIGNEE (`loggia_cuves`) : une
    distance avec la hauteur de la cuve pleine, ou un pourcentage sans classe."""
    def cls(i: str) -> str:
        return _attrs(etats.get(i)).get("device_class") or entrees[i].get("classe") or ""

    if any(_domaine(i) in _PAS_UNE_CUVE for i in ids):
        return None
    capteurs = [i for i in ids if _domaine(i) == "sensor"]
    volume = next((i for i in capteurs if cls(i) == "volume_storage" and _attrs(etats.get(i)).get("unit_of_measurement") in _UNITES_CUVE), None)
    if volume:
        niveau = next((i for i in capteurs if not cls(i) and _attrs(etats.get(i)).get("unit_of_measurement") == "%"
                       and not entrees[i].get("categorie")), None)
        return {"genre": "cuve", "volume": volume, "niveau": niveau, "distance": None}
    if not declaree or not declaree.get("mesure") or declaree["mesure"] not in capteurs:
        return None
    if not declaree.get("unite"):
        return {"genre": "cuve", "volume": None, "niveau": declaree["mesure"], "distance": None}
    if declaree.get("hauteur", 0) > 0:
        return {"genre": "cuve", "volume": None, "niveau": declaree["mesure"],
                "distance": {"hauteur": declaree["hauteur"], "unite": declaree["unite"]}}
    return None


def niveau_cuve(c: dict, etats: dict) -> float | None:
    """Le niveau d'une cuve en % : celui de l'appareil, ou - pour une distance - la mesure / la hauteur de la cuve pleine."""
    if not c or not c.get("niveau"):
        return None
    v = _nombre(etats.get(c["niveau"]))
    if v is None or not c.get("distance"):
        return v
    return pourcent_de_distance(v, _attrs(etats.get(c["niveau"])).get("unit_of_measurement"), c["distance"]["hauteur"], c["distance"]["unite"])


# ── Ce qui est vrai maintenant ───────────────────────────────────────────────────
def _nom_appareil(entrees: dict[str, dict], ids: list[str]) -> str | None:
    for i in ids:
        n = entrees[i].get("appareil")
        if n:
            return str(n)
    return None


def fait_nuit(soleil: Any, heure: float) -> bool:
    """Le soir, comme l'ecran (`soleilCouche`) : `sun.sun` quand il parle, sinon de 21 h a 7 h."""
    v = _etat(soleil)
    if v in ("below_horizon", "above_horizon"):
        return v == "below_horizon"
    return heure >= 21 or heure < 7


def tablettes_basses(entrees: dict[str, dict], etats: dict, personnes: list[Any]) -> list[dict]:
    """Les tablettes de la maison qui se dechargent (src/tablettes.js) : [{appareil, nom, niveau, id}], la plus basse d'abord. Un
    appareil de l'application compagnon ou d'un kiosque, celui d'AUCUNE personne, sa batterie (classe `battery`, en %) sous 20 %,
    et un etat de charge CONNU qui dit « pas en charge » : sans etat de charge lisible, on ne dit rien."""
    appareils_des_gens: set[str] = set()
    for p in personnes:
        suivis = _attrs(p).get("device_trackers")
        for t in suivis if isinstance(suivis, list) else []:
            m = entrees.get(t)
            if m and m.get("device"):
                appareils_des_gens.add(m["device"])
    groupes: dict[str, dict] = {}
    for haid, m in entrees.items():
        if not m or m.get("desactivee") or not m.get("device") or m.get("platform") not in ("mobile_app", "fully_kiosk") \
                or m["device"] in appareils_des_gens:
            continue
        g = groupes.setdefault(m["device"], {"appareil": m["device"], "nom": m.get("appareil"), "batterie": None, "charge": None})
        st = etats.get(haid)
        classe = _attrs(st).get("device_class") or m.get("classe") or None
        brut = str(getattr(st, "state", "") or "").strip()
        if haid.startswith("sensor.") and classe == "battery" and not g["batterie"]:
            n = _nombre_brut(brut)
            if n is not None:
                g["batterie"] = {"id": haid, "niveau": n}
            continue
        c = lecture_charge(haid, st, classe)
        # Deux freres qui se contredisent : « en charge » l'emporte - se taire vaut mieux qu'une fausse alerte.
        if c is not None:
            g["charge"] = True if g["charge"] is True else c
    sortie = []
    for g in groupes.values():
        if not g["batterie"] or g["charge"] is not False or g["batterie"]["niveau"] >= SEUIL_TABLETTE:
            continue
        st = etats.get(g["batterie"]["id"])
        nom = g["nom"] or _attrs(st).get("friendly_name") or g["batterie"]["id"]
        sortie.append({"appareil": g["appareil"], "nom": str(nom), "niveau": _arrondi(g["batterie"]["niveau"]), "id": g["batterie"]["id"]})
    return sorted(sortie, key=lambda t: (t["niveau"], t["nom"].casefold()))


def _nombre_brut(s: str) -> float | None:
    if s.strip() == "":
        return None
    try:
        n = float(s)
    except ValueError:
        return None
    return n if math.isfinite(n) else None


_EN_CHARGE_MOTS = ("charging", "full")
_HORS_CHARGE_MOTS = ("discharging", "not_charging", "not charging")
_CLASSES_CHARGE = ("plug", "battery_charging")


def lecture_charge(haid: str, st: Any, classe: str | None) -> bool | None:
    """Ce que dit un frere sur la charge : True (en charge), False (pas en charge), None (il ne parle pas de la charge)."""
    if st is None:
        return None
    v = str(getattr(st, "state", "") or "").strip().lower()
    if haid.startswith("binary_sensor."):
        return (v == "on") if classe in _CLASSES_CHARGE and v in ("on", "off") else None
    if not haid.startswith("sensor."):
        return None
    if v in _EN_CHARGE_MOTS:
        return True
    return False if v in _HORS_CHARGE_MOTS else None


def appareils_composes(entrees: dict[str, dict], etats: dict, cuves: Any = None, pas_voitures: Any = None) -> list[dict]:
    """La liste que l'ecran tire de `composesDe`, restreinte a ce que les alertes lisent : [{appareil, nom, genre, ...roles}].
    L'ordre de reconnaissance est le sien : voiture, litiere ou fontaine, electromenager, imprimante, cuve. `pas_voitures` : les
    appareils sortis des voitures a la main (un velo electrique) ; une valeur abimee ne sort personne."""
    sortis = pas_voitures if isinstance(pas_voitures, dict) else {}
    liste = []
    for appareil, ids in appareils_de(entrees).items():
        c = None if sortis.get(appareil) is True else voiture_de(ids, etats, entrees)
        if c is None and (_animal(ids, entrees) or _electromenager(ids, etats, entrees)):
            continue
        if c is None:
            c = imprimante_de(ids, etats, entrees) or cuve_de(ids, etats, entrees, reglage_cuve(cuves, appareil) if cuves else None)
        if c:
            liste.append({"appareil": appareil, "nom": _nom_appareil(entrees, ids), **c})
    liste.sort(key=lambda c: c["appareil"])
    return liste


def causes(entrees: dict[str, dict], etats: dict, personnes: list[Any], *, cuves: Any = None, nuit: bool = False,
           actifs: dict[str, bool] | None = None, pas_voitures: Any = None) -> dict[str, dict[str, dict]]:
    """Ce qui est vrai MAINTENANT, par alerte : {"tablette": {appareil: {...}}, "cuve": ..., "voiture": ..., "encre": ...}. Une alerte
    coupee dans Parametres > Alertes ne rend rien. La cuve : {nom, niveau, basse}, `basse` etant « presque vide » ; la date de
    commande, elle, se juge a part (`veilles.py`, qui lit l'historique)."""
    actifs = actifs or {k: True for k in INTERRUPTEURS}
    out: dict[str, dict[str, dict]] = {k: {} for k in INTERRUPTEURS}
    if actifs.get("tablette"):
        for t in tablettes_basses(entrees, etats, personnes):
            out["tablette"][t["appareil"]] = {"nom": t["nom"], "niveau": t["niveau"], "id": t["id"]}
    if not (actifs.get("cuve") or actifs.get("voiture") or actifs.get("encre")):
        return out
    for c in appareils_composes(entrees, etats, cuves, pas_voitures):
        nom = c.get("nom")
        if c["genre"] == "voiture" and actifs.get("voiture") and nuit:
            n = voiture_a_brancher(c, etats)
            if n is not None:
                out["voiture"][c["appareil"]] = {"nom": nom or _attrs(etats.get(c["batterie"])).get("friendly_name") or c["batterie"],
                                                 "niveau": n, "id": c["batterie"]}
        elif c["genre"] == "imprimante" and actifs.get("encre"):
            vides = encres_vides(c, etats)
            if vides:
                out["encre"][c["appareil"]] = {"nom": nom or _attrs(etats.get(vides[0])).get("friendly_name") or vides[0], "id": vides[0]}
        elif c["genre"] == "cuve" and actifs.get("cuve"):
            n = niveau_cuve(c, etats)
            suivi = c.get("niveau") or c.get("volume")
            # De quoi estimer la date de commande, comme l'ecran (`useVueReserve`) : le niveau en % - une distance se ramene a la
            # hauteur de la cuve -, sinon le volume ; une recharge, c'est 3 points de la cuve, ou 3 % de ce qu'elle contient.
            if c.get("niveau"):
                actuel, saut = n, 3
            else:
                actuel = _nombre(etats.get(suivi))
                saut = max(20, actuel * 0.03) if actuel is not None else 20
            echelle = 1.0
            if c.get("distance"):
                f = UNITES_DISTANCE.get(_attrs(etats.get(c["niveau"])).get("unit_of_measurement")) or 1
                echelle = 100 / (c["distance"]["hauteur"] * UNITES_DISTANCE[c["distance"]["unite"]]) * f
            out["cuve"][c["appareil"]] = {"nom": nom or _attrs(etats.get(suivi)).get("friendly_name") or suivi, "niveau": n,
                                          "basse": n is not None and n <= CUVE_BASSE, "pct": _arrondi(n) if n is not None else None, "id": suivi, "suivi": suivi,
                                          "actuel": actuel, "saut": saut, "echelle": echelle}
    return out


# ── La date de commande (src/restant.js : joursRestants) ───────────────────────
def _depuis_remplacement(points: list[tuple[float, float]], saut: float) -> list[tuple[float, float]]:
    debut = 0
    for i in range(1, len(points)):
        if points[i][1] - points[i - 1][1] >= saut:
            debut = i
    return points[debut:]


def _pente_par_jour(points: list[tuple[float, float]]) -> float | None:
    n = len(points)
    if n < 2:
        return None
    t0 = points[0][0]
    sx = sy = sxx = sxy = 0.0
    for t, v in points:
        x = (t - t0) / 86400
        sx += x
        sy += v
        sxx += x * x
        sxy += x * v
    d = n * sxx - sx * sx
    return None if d == 0 else (n * sxy - sx * sy) / d


def jours_restants(points: list[tuple[float, float]], *, niveau: float | None = None, seuil: float = 0, saut: float = 15,
                   pente_min: float = 0.05, min_points: int = 3, min_jours: float = 3, plafond: float = 365) -> int | None:
    """Les jours qui restent avant que le niveau touche `seuil`, ou None quand on ne peut pas le dire. `points` : [(secondes, valeur)]
    dans l'ordre du temps. La regle de l'ecran : depuis le dernier remplacement (une remontee d'au moins `saut`), au moins trois
    points sur trois jours, la pente des moindres carres, rien sous 0,05 %/j ni au-dela d'un an."""
    pts = _depuis_remplacement(list(points), saut)
    if len(pts) < min_points or (pts[-1][0] - pts[0][0]) / 86400 < min_jours:
        return None
    pente = _pente_par_jour(pts)
    if pente is None or -pente < pente_min:
        return None
    v = float(niveau) if niveau is not None and math.isfinite(float(niveau)) else pts[-1][1]
    jours = (v - seuil) / -pente
    if not math.isfinite(jours) or jours > plafond:
        return None
    return max(0, _arrondi(jours))


def commande_atteinte(jours: int | None, delai: int) -> bool:
    """« Commandez maintenant » : il reste moins de jours que le delai de livraison. Sans delai saisi, ou sans estimation (l'ecran ne
    garde que les estimations positives), aucune date n'est inventee."""
    return delai > 0 and jours is not None and jours > 0 and jours - delai <= 0


# Les lectures que `veilles_appareils.py` reprend telles quelles.
etat_lisible = _etat
nombre_de = _nombre
arrondi = _arrondi
