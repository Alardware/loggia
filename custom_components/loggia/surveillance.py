"""Une mesure qui reste trop haute, et les pieces qui la portent (lot B, ADR 0402 ; C4 la chaleur d'une piece, M2 le
froid d'un frigo ou d'un congelateur).

Pur : ni Home Assistant, ni horloge — l'appelant donne l'instant et les entrees du registre. Ce qui se juge ici :

  * une mesure n'est « trop haute » qu'apres avoir DURE : un depassement d'un instant (une porte ouverte, un soleil
    qui passe) ne dit rien ; `tenu` garde depuis quand ;
  * elle ne redevient « bonne » qu'une fois franchement redescendue (`en_cours`, l'hysterese) : un capteur qui
    oscille autour du seuil ne sonne pas toute la journee ;
  * le thermometre d'une piece se choisit par la CLASSE de ses entites, jamais par un nom : un capteur
    `temperature` dans la zone, hors diagnostic, hors valeur absurde (le processeur d'un boitier n'est pas l'air d'une
    chambre) ; la mediane des capteurs d'une meme piece, pas le plus chaud d'entre eux ;
  * une piece que la maison traite deja — un climatiseur qui refroidit, un ventilateur qui tourne — ne previent
    personne : `piece_traitee` le lit par le DOMAINE de l'appareil et sa zone, jamais par son nom ;
  * une piece du dehors (la configuration de la piece, `zones_dehors`) n'est pas une piece : un jardin a 30 °C
    n'est pas « trop chaud ».
"""
from __future__ import annotations

from typing import Any

# Au-dela, ou en deca, ce n'est pas l'air d'une piece : la sonde d'une chaudiere, d'un four, d'un bassin.
PLAUSIBLE = (-30.0, 50.0)

# Une piece redescend de 0,5 °C sous le seuil avant d'etre dite « revenue » ; un frigo d'un degre.
HYSTERESE_PIECE = 0.5
HYSTERESE_FROID = 1.0

# Une alerte deja dite se redit si la mesure monte encore d'un degre au-dessus de la derniere valeur dite, deux
# fois au plus : « 28 » puis « 29 » puis « 30 », jamais « 28 » toutes les cinq minutes. Un EPISODE n'est pas une
# cadence : rien ne se redit parce que le temps passe.
ESCALADE_PAS = 1.0
ESCALADES_MAX = 2

# Les volets d'une piece : la classe de leurs entites `cover`.
CLASSES_VOLET = ("shutter", "blind", "curtain", "awning")

# Un `fan` qui partage son appareil avec une mesure de l'air (particules, indice de qualite, composes organiques)
# est un purificateur : il nettoie l'air, il ne rafraichit pas. Home Assistant les range pourtant tous deux sous `fan`.
CLASSES_AIR = ("pm1", "pm25", "pm10", "aqi", "volatile_organic_compounds", "volatile_organic_compounds_parts")

# Ce que fait un climatiseur qui traite la chaleur : l'action qu'il publie (« cooling », « fan », « drying ») ; sans
# action publiee, le mode qu'on lui a donne (« cool », « fan_only », « dry »). Un chauffage qui chauffe ne la traite pas.
ACTIONS_QUI_TRAITENT = ("cooling", "fan", "drying")
MODES_QUI_TRAITENT = ("cool", "fan_only", "dry")

# Le seuil par defaut d'une piece trop chaude, en °C : le debut de la zone « Un peu chaud » de l'ecran
# (`PALIERS` de src/confort.js) — tests/audit_capteurs_lot3.test.mjs verifie que les deux chiffres sont les memes.
SEUIL_CHALEUR = 27.0

# Les seuils par defaut d'une mesure de froid, en °C, selon ce que l'utilisateur DESIGNE (frigo ou congelateur) :
# jamais devine au nom de la mesure.
SEUILS_FROID = {"frigo": 8.0, "congelo": -15.0}


def mediane(valeurs) -> float | None:
    """La mediane d'une liste de nombres ; None si elle est vide."""
    vus = sorted(float(v) for v in valeurs or () if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v)
    if not vus:
        return None
    milieu = len(vus) // 2
    return vus[milieu] if len(vus) % 2 else (vus[milieu - 1] + vus[milieu]) / 2


def temperature_de_piece(releves) -> float | None:
    """L'air d'une piece, en °C : la mediane de ses releves plausibles. Aucun releve plausible : None, la piece
    ne juge rien (une valeur muette ne declenche ni ne rearme)."""
    bas, haut = PLAUSIBLE
    return mediane(v for v in (releves or ()) if isinstance(v, (int, float)) and not isinstance(v, bool)
                   and bas <= v <= haut)


def en_cours(valeur, seuil, hysteresis: float, deja_dit: bool) -> bool:
    """La mesure est-elle « trop haute » ? Au-dessus du seuil ; une fois dite, elle ne se tait qu'une fois
    redescendue de l'hysterese. Une valeur ou un seuil illisible : non."""
    if valeur is None:
        return False
    try:
        seuil = float(seuil)
    except (TypeError, ValueError):
        return False
    if seuil != seuil:
        return False
    return valeur > (seuil - hysteresis if deja_dit else seuil)


def tenu(depuis: dict, cle: str, depasse: bool, maintenant: float, duree_s: float) -> bool:
    """Le depassement dure-t-il depuis `duree_s` ? `depuis` : {cle: instant du premier depassement}, que cette
    fonction tient a jour — un retour sous le seuil le remet a zero."""
    if not depasse:
        depuis.pop(cle, None)
        return False
    debut = depuis.setdefault(cle, maintenant)
    return maintenant - debut >= duree_s


def prochaine_echeance(depuis: dict, duree_s: float, deja_dites=()) -> float | None:
    """L'instant du plus proche depassement qui aura dure assez, hors ceux deja dits ; None s'il n'y en a pas.
    Un capteur stable n'envoie rien : sans ce rendez-vous, « depuis quinze minutes » ne serait jamais juge."""
    attendus = [debut + duree_s for cle, debut in depuis.items() if cle not in deja_dites]
    return min(attendus) if attendus else None


def escalade(derniere_dite, valeur, deja_faites: int = 0) -> bool:
    """Faut-il le redire ? La mesure a monte de `ESCALADE_PAS` au-dessus de la derniere valeur dite, et on ne le
    redit que `ESCALADES_MAX` fois."""
    if derniere_dite is None or valeur is None or deja_faites >= ESCALADES_MAX:
        return False
    return valeur >= derniere_dite + ESCALADE_PAS


def pieces_de(entrees, zone_appareil, nom_zone, attributs) -> dict[str, dict[str, Any]]:
    """Les pieces de Home Assistant, avec ce qu'elles contiennent, reconnu par la CLASSE des entites.

    `entrees` : les entrees du registre des entites (`entity_id`, `area_id`, `device_id`, `disabled_by`, `hidden_by`,
    `entity_category`) ; `zone_appareil(device_id)` : la zone de l'appareil ; `nom_zone(zone)` : son nom ;
    `attributs(entity_id)` : les attributs de son etat. Rend {zone: {"nom", "capteurs", "volets", "climats"}}, les
    seules pieces qui portent au moins un thermometre. « ventilos » : les `fan` de la zone qui ne sont pas des
    purificateurs (`CLASSES_AIR`)."""
    pieces: dict[str, dict[str, Any]] = {}
    appareils_de_l_air = {getattr(e, "device_id", None) for e in entrees or ()
                          if str(getattr(e, "entity_id", "")).startswith("sensor.")
                          and (attributs(str(e.entity_id)) or {}).get("device_class") in CLASSES_AIR
                          and getattr(e, "device_id", None)}
    for e in entrees or ():
        haid = str(getattr(e, "entity_id", "") or "")
        if "." not in haid or getattr(e, "disabled_by", None) or getattr(e, "hidden_by", None):
            continue
        zone = getattr(e, "area_id", None) or zone_appareil(getattr(e, "device_id", None))
        if not zone:
            continue
        domaine = haid.split(".", 1)[0]
        classe = (attributs(haid) or {}).get("device_class")
        if domaine == "sensor" and classe == "temperature" and not getattr(e, "entity_category", None):
            genre = "capteurs"
        elif domaine == "cover" and classe in CLASSES_VOLET:
            genre = "volets"
        elif domaine == "climate":
            genre = "climats"
        elif domaine == "fan" and getattr(e, "device_id", None) not in appareils_de_l_air:
            genre = "ventilos"
        else:
            continue
        piece = pieces.setdefault(zone, {"nom": nom_zone(zone) or str(zone), "capteurs": [], "volets": [], "climats": [],
                                         "ventilos": []})
        piece[genre].append(haid)
    for piece in pieces.values():
        for genre in ("capteurs", "volets", "climats", "ventilos"):
            piece[genre] = sorted(set(piece[genre]))
    return {z: p for z, p in pieces.items() if p["capteurs"]}


def climat_traite(etat, attributs) -> bool:
    """Ce climatiseur traite-t-il la chaleur de la piece ? Son action quand il en publie une, son mode sinon."""
    action = (attributs or {}).get("hvac_action")
    if action is not None:
        return str(action).lower() in ACTIONS_QUI_TRAITENT
    return str(etat).lower() in MODES_QUI_TRAITENT


def piece_traitee(climats, ventilos) -> bool:
    """La maison traite-t-elle deja la chaleur de cette piece ? `climats` : [(etat, attributs)] de ses `climate` ;
    `ventilos` : [etat] de ses `fan`. Un ventilateur « on » la traite ; un etat muet ne dit rien."""
    return (any(climat_traite(e, a) for e, a in climats or ())
            or any(str(e).lower() == "on" for e in ventilos or ()))


def zones_dehors(pieces, rooms) -> set[str]:
    """Les zones que la configuration de Loggia range « du dehors » (`loggia_rooms`, reglage « Pièce du dehors » mis a
    Oui) : la piece de la configuration est celle de la zone de meme nom. Le reglage « Auto » — la regle des noms de
    l'ecran — n'est JAMAIS lu ici : rien ne se reconnait a un nom."""
    dehors = {str(r.get("room") or "").strip().casefold() for r in rooms or ()
              if isinstance(r, dict) and r.get("dehors") is True}
    dehors.discard("")
    return {zone for zone, piece in (pieces or {}).items() if str(piece.get("nom") or "").strip().casefold() in dehors}
