"""Le confort par EPISODES : une alerte naît d'une durée, ne se répète pas, finit après une marge (lot K, ADR 0413, K6).

Pur : ni Home Assistant, ni horloge — l'appelant donne l'instant, les releves et les entrees du registre. Ce qui se juge ici :

  * une mesure ne devient un episode qu'apres avoir DUREE au-dela du seuil (`delai_min`, propre a chaque famille) :
    une porte ouverte une minute, un four qui chauffe la piece, un pic de bruit ne disent rien ;
  * un episode ne se REDIT JAMAIS parce que le temps passe : il ne repart que si la mesure s'aggrave d'un PAS depuis
    la derniere valeur dite, trois fois au plus (`ESCALADES_MAX`) ;
  * il ne FINIT qu'une fois la mesure franchement revenue (`marge`) : un capteur qui oscille autour du seuil ne rouvre
    pas l'episode dix fois par heure ;
  * une mesure ne se reconnait qu'a sa CLASSE (`device_class`), jamais a un nom ; une piece se reconnait a sa zone de
    Home Assistant ; une ANNEXE (cave, garage, cellier) se reconnait a la configuration de la piece (`loggia_rooms`,
    reglage « Annexe » mis a Oui), jamais a son nom ; une piece du DEHORS n'est pas une piece, rien ne s'y juge ;
  * chaque famille est ETEINTE tant que l'utilisateur ne l'a pas allumee, et ne commande aucun appareil.

Les seuils par defaut sont ceux de l'ecran (`PALIERS` de src/confort.js : « Froid » commence a 16 °C, « Humide » a 70 %,
le CO2 est « Eleve » a 1 400 ppm, le bruit « Bruyant » a 70 dB, les particules « mauvais » a 25 / 45 ug/m3) ;
tests/python/test_lotk_confort.py le verifie sur le fichier de l'ecran. Les delais, les pas et les marges sont des valeurs de
depart, reglables par famille (delai, seuil).
"""
from __future__ import annotations

from typing import Any

from .nombres import lu
from .surveillance import mediane

# Une famille qui s'aggrave se redit trois fois au plus : « 14 », « 13 », « 12 », puis plus rien tant qu'elle dure.
ESCALADES_MAX = 3

DELAI_MIN, DELAI_MAX = 1, 240

# Les familles que l'utilisateur allume, dans l'ordre de l'ecran. « gel » n'en est pas une : c'est la gravite
# « critique » du froid, allumee par la case « Alerte critique » de la famille « froid ».
CONFIGURABLES = ("froid", "humidite", "co2", "particules", "bruit")

# Ce qu'une classe de capteur sait dire : les unites acceptees (None : toutes), et la plage de ce qui est plausible.
MESURES: dict[str, dict[str, Any]] = {
    "temperature": {"unites": None, "plausible": (-30.0, 50.0)},
    "humidity": {"unites": ("%",), "plausible": (0.0, 100.0)},
    "carbon_dioxide": {"unites": ("ppm",), "plausible": (250.0, 10000.0)},
    "pm25": {"unites": ("µg/m³", "μg/m³", "ug/m³", "µg/m3", "μg/m3"), "plausible": (0.0, 1000.0)},
    "pm10": {"unites": ("µg/m³", "μg/m³", "ug/m³", "µg/m3", "μg/m3"), "plausible": (0.0, 1500.0)},
    "sound_pressure": {"unites": ("dB", "dBA", "dB(A)"), "plausible": (20.0, 140.0)},
}

# Chaque famille : sa gravite, ses mesures (sens, seuil, pas d'aggravation, marge de retour, delai en minutes), et ce
# qu'elle devient dans une ANNEXE (`None` : rien, une annexe n'a pas de bruit ni de CO2 a juger ; `{classe: {...}}` :
# ce qui change). Les seuils viennent de l'ecran ; le froid d'une annexe (5 °C) et son gel (0 °C) sont des valeurs de depart.
FAMILLES: dict[str, dict[str, Any]] = {
    "froid": {"gravite": "avertissement",
              "mesures": {"temperature": {"sens": "bas", "seuil": 16.0, "pas": 0.5, "marge": 1.0, "delai_min": 15}},
              "annexe": {"temperature": {"seuil": 5.0}}},
    "gel": {"gravite": "critique", "depend": "froid",
            "mesures": {"temperature": {"sens": "bas", "seuil": 3.0, "pas": 1.0, "marge": 1.0, "delai_min": 10}},
            "annexe": {"temperature": {"seuil": 0.0}}},
    "humidite": {"gravite": "info",
                 "mesures": {"humidity": {"sens": "haut", "seuil": 70.0, "pas": 5.0, "marge": 10.0, "delai_min": 15}},
                 "annexe": {"humidity": {"seuil": 80.0}}},
    "co2": {"gravite": "info",
            "mesures": {"carbon_dioxide": {"sens": "haut", "seuil": 1400.0, "pas": 150.0, "marge": 400.0, "delai_min": 10}},
            "annexe": None},
    "particules": {"gravite": "avertissement",
                   "mesures": {"pm25": {"sens": "haut", "seuil": 25.0, "pas": 10.0, "marge": 10.0, "delai_min": 10},
                               "pm10": {"sens": "haut", "seuil": 45.0, "pas": 15.0, "marge": 15.0, "delai_min": 10}},
                   "annexe": {"pm25": {}, "pm10": {}}},
    "bruit": {"gravite": "info",
              "mesures": {"sound_pressure": {"sens": "haut", "seuil": 70.0, "pas": 5.0, "marge": 10.0, "delai_min": 10}},
              "annexe": None},
}

# Un climatiseur ou un radiateur « eteint » ne dit rien de la consigne de la piece.
ETATS_ETEINTS = ("off", "unavailable", "unknown", "")


def nombre_propre(brut: Any, bas: float, haut: float) -> float | None:
    """Un nombre fini dans [bas, haut], ou None : rien n'est devine, la valeur par defaut reprend."""
    v = lu(brut)
    if v is None or isinstance(brut, bool) or not (bas <= v <= haut):
        return None
    return float(v)


def famille_propre(brut: Any, nom: str) -> dict[str, Any]:
    """Une famille de la configuration, nettoyee : `actif` est un vrai booleen (eteint par defaut), `seuil` et `delai`
    ne valent que dans leur plage (sinon None : le defaut de Loggia), `critique` n'existe que pour le froid."""
    b = brut if isinstance(brut, dict) else {}
    propre: dict[str, Any] = {"actif": b.get("actif") is True, "seuil": None, "delai": None}
    mesures = FAMILLES[nom]["mesures"]
    if len(mesures) == 1:
        classe = next(iter(mesures))
        bas, haut = MESURES[classe]["plausible"]
        propre["seuil"] = nombre_propre(b.get("seuil"), bas, haut)
    delai = nombre_propre(b.get("delai"), DELAI_MIN, DELAI_MAX)
    propre["delai"] = None if delai is None else int(round(delai))
    if nom == "froid":
        propre["critique"] = b.get("critique") is True
    return propre


def config_propre(brut: Any) -> dict[str, Any]:
    """La configuration `loggia_confort`, defauts compris : `{"familles": {nom: {...}}}`. Tout est eteint d'office."""
    familles = brut.get("familles") if isinstance(brut, dict) and isinstance(brut.get("familles"), dict) else {}
    return {"familles": {nom: famille_propre(familles.get(nom), nom) for nom in CONFIGURABLES}}


def reglage(config: dict[str, Any], famille: str, classe: str, annexe: bool) -> dict[str, Any] | None:
    """Ce qui vaut pour (famille, classe) dans une piece : `{sens, seuil, pas, marge, delai_s, gravite}` — ou None : famille
    eteinte, classe qu'elle ne juge pas, rien a juger dans une annexe. « gel » suit « froid » : allumee quand le froid l'est
    ET que sa case « Alerte critique » est cochee. Le seuil choisi par l'utilisateur vaut hors annexe seulement : l'annexe a le sien."""
    spec = FAMILLES.get(famille)
    if spec is None or classe not in spec["mesures"]:
        return None
    nom = spec.get("depend", famille)
    c = (config.get("familles") or {}).get(nom) or {}
    if c.get("actif") is not True or (famille == "gel" and c.get("critique") is not True):
        return None
    base = dict(spec["mesures"][classe])
    if annexe:
        if spec["annexe"] is None:
            return None
        base.update(spec["annexe"].get(classe) or {})
    elif famille != "gel" and c.get("seuil") is not None:
        base["seuil"] = float(c["seuil"])
    delai = c.get("delai") if famille != "gel" else None
    return {"sens": base["sens"], "seuil": base["seuil"], "pas": base["pas"], "marge": base["marge"],
            "delai_s": float(delai if delai is not None else base["delai_min"]) * 60.0, "gravite": spec["gravite"]}


def seuil_froid(base: float, consignes) -> float:
    """Le seuil du froid d'une piece que la maison chauffe : jamais au-dessus d'un degre sous la consigne la plus basse
    publiee. Une consigne d'absence (12 °C) ne fait pas sonner une piece a 14 °C ; sans consigne, le seuil reste le sien."""
    vues = [float(c) for c in consignes or () if isinstance(c, (int, float)) and not isinstance(c, bool) and c == c]
    return min(float(base), min(vues) - 1.0) if vues else float(base)


def unite_admise(classe: str, unite: Any) -> bool:
    """Une mesure sans unite publiee passe ; une unite qu'on ne sait pas lire (des particules en autre chose que des
    microgrammes) ne se juge pas."""
    admises = (MESURES.get(classe) or {}).get("unites")
    return admises is None or unite is None or str(unite).strip() in admises


def valeur_de_piece(classe: str, releves) -> float | None:
    """La mesure d'une piece : la mediane de ses releves plausibles. Aucun releve plausible : None, la piece ne juge rien."""
    plage = (MESURES.get(classe) or {}).get("plausible")
    if plage is None:
        return None
    return mediane(v for v in (releves or ()) if isinstance(v, (int, float)) and not isinstance(v, bool)
                   and plage[0] <= v <= plage[1])


def mesures_par_piece(entrees, zone_appareil, nom_zone, attributs) -> dict[str, dict[str, Any]]:
    """Les pieces de Home Assistant et les capteurs qu'elles portent, reconnus par la CLASSE : `{zone: {"nom", "capteurs":
    {classe: [entity_id]}, "climats": [entity_id]}}`. Hors diagnostic, hors entite cachee ou desactivee ; une entite sans zone
    ne fait pas de piece. `entrees`, `zone_appareil`, `nom_zone`, `attributs` : comme `surveillance.pieces_de`."""
    pieces: dict[str, dict[str, Any]] = {}
    for e in entrees or ():
        haid = str(getattr(e, "entity_id", "") or "")
        if "." not in haid or getattr(e, "disabled_by", None) or getattr(e, "hidden_by", None):
            continue
        zone = getattr(e, "area_id", None) or zone_appareil(getattr(e, "device_id", None))
        if not zone:
            continue
        domaine = haid.split(".", 1)[0]
        classe = (attributs(haid) or {}).get("device_class")
        if domaine == "sensor" and classe in MESURES and not getattr(e, "entity_category", None):
            piece = pieces.setdefault(zone, {"nom": nom_zone(zone) or str(zone), "capteurs": {}, "climats": []})
            piece["capteurs"].setdefault(classe, []).append(haid)
        elif domaine == "climate":
            piece = pieces.setdefault(zone, {"nom": nom_zone(zone) or str(zone), "capteurs": {}, "climats": []})
            piece["climats"].append(haid)
    for piece in pieces.values():
        piece["capteurs"] = {c: sorted(set(v)) for c, v in sorted(piece["capteurs"].items())}
        piece["climats"] = sorted(set(piece["climats"]))
    return {z: p for z, p in pieces.items() if p["capteurs"]}


def zones_annexes(pieces, rooms) -> set[str]:
    """Les zones que la configuration range en ANNEXE (`loggia_rooms`, reglage « Annexe » mis a Oui) : la piece de la
    configuration est celle de la zone de meme nom. L'annexe n'est JAMAIS reconnue a son nom."""
    annexes = {str(r.get("room") or "").strip().casefold() for r in rooms or ()
               if isinstance(r, dict) and r.get("annexe") is True and r.get("dehors") is not True}
    annexes.discard("")
    return {zone for zone, piece in (pieces or {}).items() if str(piece.get("nom") or "").strip().casefold() in annexes}


# ── L'episode : une machine par (piece, famille, classe) ────────────────────

def etat_neuf() -> dict[str, Any]:
    """Une mesure au repos : rien n'a depasse, aucun episode. `depuis` : le premier instant au-dela du seuil ;
    `debut` : le debut de l'episode ; `dit` : la derniere valeur dite ; `n` : combien de fois il s'est aggrave."""
    return {"depuis": None, "debut": None, "dit": None, "n": 0}


def hors_seuil(valeur: float, spec: dict[str, Any]) -> bool:
    return valeur < spec["seuil"] if spec["sens"] == "bas" else valeur > spec["seuil"]


def revenue(valeur: float, spec: dict[str, Any]) -> bool:
    """La mesure est-elle franchement revenue ? Le seuil, et la MARGE au-dela : « 16 °C » ne finit pas un froid, « 17 »."""
    return valeur >= spec["seuil"] + spec["marge"] if spec["sens"] == "bas" else valeur <= spec["seuil"] - spec["marge"]


def s_aggrave(valeur: float, dit: float, spec: dict[str, Any]) -> bool:
    """La mesure a-t-elle gagne un PAS depuis la derniere valeur dite ?"""
    return valeur <= dit - spec["pas"] if spec["sens"] == "bas" else valeur >= dit + spec["pas"]


def evaluer(etat: dict[str, Any] | None, valeur, spec: dict[str, Any], maintenant: float) -> tuple[dict[str, Any], str | None]:
    """Un jugement. Rend le nouvel etat et l'evenement : « nait » (le seuil a tenu `delai_s`), « aggrave » (un pas de plus,
    `ESCALADES_MAX` fois au plus), « fini » (revenue de la marge), ou None. Une valeur muette (None) ne change RIEN : elle ne
    declenche pas, ne rearme pas, ne termine pas. Le temps qui passe ne redit jamais rien."""
    etat = {**etat_neuf(), **(etat or {})}
    if valeur is None:
        return etat, None
    if etat["debut"] is None:
        if not hors_seuil(valeur, spec):
            etat["depuis"] = None
            return etat, None
        if etat["depuis"] is None:
            etat["depuis"] = maintenant
        if maintenant - etat["depuis"] >= spec["delai_s"]:
            return {"depuis": None, "debut": maintenant, "dit": float(valeur), "n": 0}, "nait"
        return etat, None
    if revenue(valeur, spec):
        return etat_neuf(), "fini"
    if etat["n"] < ESCALADES_MAX and s_aggrave(valeur, etat["dit"], spec):
        etat.update(dit=float(valeur), n=etat["n"] + 1)
        return etat, "aggrave"
    return etat, None


# ── Le groupe : la liste de ce qui dure, une seule notification ────────────

def decider_groupe(courant: dict[str, float], envoye: dict[str, float], sale_depuis: float | None, maintenant: float,
                   fenetre_s: float, tait: bool) -> tuple[str | None, float | None]:
    """Que faire de la notification groupee ? `courant` : {episode: derniere valeur dite} de ce qui est a montrer ;
    `envoye` : ce que le telephone affiche. Rend (action, `sale_depuis`) :

      * « effacer » : plus rien a montrer, et le telephone affiche encore une liste ;
      * « mettre_a_jour » : seuls des episodes sont partis de la liste — elle se corrige sans bruit, tout de suite ;
      * « envoyer » : un episode de plus (ou un de plus aggrave) ; il attend la FENETRE de regroupement depuis le premier
        changement, et `tait` (demarrage, heures calmes, maison vide) le retient — il part des que cela se leve ;
      * None : rien.
    """
    if not courant:
        return ("effacer" if envoye else None), None
    ajout = any(k not in envoye or envoye[k] != v for k, v in courant.items())
    if not ajout:
        return ("mettre_a_jour" if set(courant) != set(envoye) else None), None
    depuis = maintenant if sale_depuis is None else sale_depuis
    if maintenant - depuis >= fenetre_s and not tait:
        return "envoyer", None
    return None, depuis
