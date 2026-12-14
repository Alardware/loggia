"""Les scenarios : ce que la maison fait d'un seul geste.

Pourquoi ce module existe
─────────────────────────
« Bonne nuit », « Je pars », « Cinema » : les gestes que toutes les maisons
connaissent, et que chaque installation reecrit en scripts. Les ecosystemes
grand public les livrent tous d'avance ; Loggia les proposait par une rangee
de « scenes rapides » sans editeur, qui ne montrait que les six premieres
scenes de Home Assistant — jamais un script, jamais rien de compose.

Loggia les propose donc lui-meme, huit, composes d'apres ce que la maison
possede, et laisse ajouter les siens.

Un scenario est une MAIN, pas une regle
──────────────────────────────────────
Il part avec le contexte de la personne qui l'a lance : les regles y voient
une main (ADR 0002) et gelent ce qu'il a touche ; aucun gel ne le retient —
qui appuie sur « Bonne nuit » veut la maison eteinte, meme la lampe qu'il
vient d'allumer. Il passe donc par `hass.services` directement, pas par
`Regles.agir()`, et note lui-meme au journal ce qu'il a fait.

Compose, ou lie
───────────────
Un scenario COMPOSE decrit des familles et des portees — « toutes les
lumieres », « les volets du sejour » — resolues AU LANCEMENT contre les
registres : une lampe ajoutee demain est prise sans rien toucher. Une scene
Home Assistant fige une liste d'entites ; ici non. Un scenario LIE lance une
scene ou un script existant, et rien d'autre.

Ce que ce module refuse
───────────────────────
Desarmer une alarme, deverrouiller une porte : aucun geste ne le fait, ni par
defaut ni sur demande — le meme principe que le module presence. Armer parce
qu'on part est sans risque ; desarmer parce qu'on appuie sur une carte en est
un.
"""
from __future__ import annotations

import asyncio
import copy
import logging
import re
import time
import unicodedata
from datetime import datetime
from typing import TYPE_CHECKING, Any

from homeassistant.core import Context, HomeAssistant, callback

from .const import DOMAIN
from .discovery import async_index
from .lumieres_maison import (a_epargner, async_alimentations, async_interrupteurs_declares, blanc_borne,
                              hors_tension_dans, lumieres_de_la_maison, par_service,
                              sait_fondre, sait_le_blanc)
from .nombres import lu
from .refus import RefusNomme
from .regles import REFUS_EAU, demarrer
from .nuit import CLE as CLE_NUIT, fait_nuit
from .ouvrants import est_fenetre_de_toit, est_volet, ouvre_et_ferme

if TYPE_CHECKING:  # l'annotation seule — les tests chargent ce module hors paquet
    from .store import LoggiaStore

_LOGGER = logging.getLogger(__name__)

CLE = "loggia_scenarios"
# Les scenes rapides d'avant la v3.28 : reprises une fois, en scenarios lies.
CLE_ANCIENNE = "loggia_quickscenes"
CLE_ALARME = "loggia_alarm"
CLE_PRESENCE = "loggia_presence"
# Ce que chaque scenario compose a laisse a son dernier lancement (lot F, ADR 0408, C30) : le serveur seul l'ecrit, et
# la lecture de la configuration ne le rend pas (store.HORS_LECTURE) - l'ecran n'en apprend que « toujours en place ».
CLE_LANCEMENTS = "loggia_scenarios_lancements"
MODULE = "scenarios"

# Les evenements qui rendent une lecture des registres perimee. Ce sont les
# noms publics de Home Assistant : on les ecrit en clair plutot que d'importer
# trois helpers pour trois constantes.
EVENEMENTS_REGISTRE = (
    "entity_registry_updated",
    "device_registry_updated",
    "area_registry_updated",
)

MAX_SCENARIOS = 24
MAX_ACTIONS = 12
MAX_NOM = 40

TEINTES = ("accent", "ambre", "tendre", "chambre", "bain", "vert", "gris")
PORTEES = ("maison", "piece", "vie")
CONDITIONS = (None, "nuit", "jour")

# Les familles et leurs gestes. Ni « desarmer » ni « deverrouiller » : voir
# le docstring du module.
GESTES: dict[str, tuple[str, ...]] = {
    "lumieres": ("eteindre", "allumer"),
    "volets": ("ouvrir", "fermer"),
    "medias": ("eteindre", "pause", "lecture", "allumer_tv"),
    "chauffage": ("confort", "eco"),
    "alarme": ("absent", "nuit", "maison"),
    "serrures": ("verrouiller",),
}
DOMAINES = {"lumieres": "light", "volets": "cover", "medias": "media_player",
            "chauffage": "climate", "alarme": "alarm_control_panel", "serrures": "lock"}

# Ce qu'un volet est : par `device_class`, jamais par nom — une seule liste,
# celle des regles de volets (ouvrants.py). Un portail, une porte de garage ou
# un clapet n'en est pas un, et une classe ABSENTE non plus depuis le 03/10 :
# le Reveil ouvrait un portail motorise sans classe avec les volets. Une
# fenetre de toit se ferme avec eux si l'option velux est prise, et ne s'ouvre
# jamais par un scenario.

# Les pieces ou l'on ne recoit pas : la portee « pieces de vie » les exclut.
MOTS_INTIMES = ("chambre", "bedroom", "bain", "bath", "wc", "toilet", "douche",
                "shower", "garage", "cave", "cellar", "buanderie", "laundry",
                "grenier", "attic")

SERVICES_ALARME = {"absent": "alarm_arm_away", "nuit": "alarm_arm_night",
                   "maison": "alarm_arm_home"}
# Le prereglage quand le thermostat en a un, la consigne sinon.
PRESETS_CHAUFFAGE = {"confort": ("comfort", 20.0), "eco": ("eco", 17.0)}
BORNES_VALEUR = {"lumieres": (1, 100), "chauffage": (5, 30)}
# Le fondu et le blanc d'une action « lumieres » (ADR 0304), tous deux
# FACULTATIFS : la lampe fait le fondu elle-meme (`transition`, en secondes),
# si elle l'annonce - Loggia n'a rien de differe a tenir ; le blanc
# (`color_temp_kelvin`) va aux lampes qui le prennent, borne par chacune.
FONDU_MAX_S = 3600
BORNES_BLANC = (1500, 10000)
# « La maison telle qu'elle est » (06/11, etape 8 du rapport sur l'usage) : un scenario peut retenir, appareil par
# appareil, l'etat des lumieres et des volets au moment ou on l'enregistre. Cent appareils au plus : vingt-quatre
# scenarios ainsi pleins tiennent sous le plafond d'une cle du magasin (256 Ko).
MAX_ETATS = 100
FAMILLES_ETAT = ("lumieres", "volets")
MODES_COULEUR = ("hs", "xy", "rgb", "rgbw", "rgbww")
ENTITE_ETAT = re.compile(r"^(light|switch|cover)\.[a-z0-9_]{1,120}$")
# Le bit SET_POSITION de CoverEntityFeature.
COVER_POSITION = 4
# « Toujours en place » (lot F, ADR 0408, C30). Le temps que la maison se pose apres un lancement (une lampe qui fond, un
# volet qui roule) : pendant ces secondes, un appareil qui n'a pas encore rejoint son ordre n'est pas un appareil qu'on a
# deplace. Passe ce delai, il l'est.
MARGE_STABILISATION_S = 10
# Les appareils qu'un lancement retient, et les scenarios dont on garde le dernier lancement : de quoi tenir sous le
# plafond d'une cle du magasin, aussi pleins soient-ils.
MAX_VISES = 100
MAX_LANCEMENTS = 64
# L'etat qu'une alarme prend apres chaque service d'armement.
ETAT_ALARME = {"alarm_arm_away": "armed_away", "alarm_arm_night": "armed_night", "alarm_arm_home": "armed_home"}

SLUG = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")


class ScenariosInconnusError(ValueError):
    """Un ordre qui nomme un scenario que la maison n'a pas (audit du 03/10).

    Un `ValueError` a part : la commande WebSocket en fait un `not_found`, pas
    un « format invalide », et le message NOMME les identifiants — le plus
    souvent un scenario supprime depuis un autre ecran entre deux sondages."""

    def __init__(self, idents) -> None:
        self.idents = list(idents)
        super().__init__("scenarios inconnus : " + ", ".join(self.idents))


def _a(famille: str, geste: str, portee: str = "maison", **reste: Any) -> dict[str, Any]:
    d: dict[str, Any] = {"famille": famille, "geste": geste, "portee": portee}
    d.update(reste)
    return d


# Les huit scenarios de Loggia, dans l'ordre ou ils se presentent. `mots` sert
# a reconnaitre une scene ou un script existant qui fait la meme chose ;
# `piece` vaut « la piece de la television » ou « celle de l'enceinte » tant
# que l'utilisateur n'en a pas choisi une.
# Trois ont un fondu (ADR 0304) : « Reveil » monte a 30 % en trois minutes,
# « Bonne nuit » s'eteint en dix secondes, « Cinema » se regle en trois.
INTEGRES: list[dict[str, Any]] = [
    {"id": "reveil", "icone": "sunrise", "teinte": "ambre",
     "mots": ("reveil", "wake", "morning", "matin", "bonjour", "good_morning"),
     "actions": [_a("volets", "ouvrir"), _a("lumieres", "allumer", valeur=30, si="nuit", fondu=180),
                 _a("chauffage", "confort")]},
    {"id": "depart", "icone": "running", "teinte": "bain",
     "mots": ("depart", "je_pars", "pars", "leave", "leaving", "away", "goodbye", "sortie", "absent"),
     "actions": [_a("lumieres", "eteindre"), _a("medias", "eteindre"), _a("chauffage", "eco"),
                 _a("alarme", "absent"), _a("serrures", "verrouiller")]},
    {"id": "retour", "icone": "home", "teinte": "accent",
     "mots": ("retour", "je_rentre", "rentre", "arrive", "coming_home", "im_home", "welcome", "bienvenue"),
     "actions": [_a("lumieres", "allumer", portee="vie", valeur=60, si="nuit"),
                 _a("chauffage", "confort")]},
    {"id": "nuit", "icone": "moon", "teinte": "chambre",
     "mots": ("nuit", "night", "bonne_nuit", "good_night", "dodo", "sleep", "coucher", "bedtime"),
     "actions": [_a("lumieres", "eteindre", sauf_veilleuses=True, fondu=10), _a("volets", "fermer"),
                 _a("medias", "eteindre"), _a("alarme", "nuit"), _a("serrures", "verrouiller")]},
    {"id": "cinema", "icone": "film", "teinte": "vert", "piece": "tv",
     "mots": ("cinema", "film", "movie", "netflix", "soiree_film"),
     "actions": [_a("medias", "pause"), _a("lumieres", "allumer", portee="piece", valeur=10, fondu=3),
                 _a("volets", "fermer", portee="piece"), _a("medias", "allumer_tv", portee="piece")]},
    {"id": "musique", "icone": "music", "teinte": "tendre", "piece": "enceinte",
     "mots": ("musique", "music", "radio", "playlist", "soiree", "party", "fete", "apero"),
     "actions": [_a("medias", "lecture", portee="piece"),
                 _a("lumieres", "allumer", portee="piece", valeur=50)]},
    {"id": "invites", "icone": "users", "teinte": "ambre",
     "mots": ("invite", "guest", "guests", "diner", "dinner", "reception"),
     "actions": [_a("lumieres", "allumer", portee="vie", valeur=100), _a("chauffage", "confort")]},
    {"id": "tout_eteindre", "icone": "power", "teinte": "gris",
     "mots": ("tout_eteindre", "all_off", "eteindre_tout", "everything_off"),
     "actions": [_a("lumieres", "eteindre"), _a("medias", "eteindre")]},
]
IDS_INTEGRES = tuple(s["id"] for s in INTEGRES)


# ── Outils purs ───────────────────────────────────────────────────────────────

def normaliser(texte: Any) -> str:
    """« Bonne nuit ! » devient « bonne_nuit » : sans accent, sans casse, un
    seul separateur — ce sur quoi les mots-cles se comparent."""
    s = unicodedata.normalize("NFKD", str(texte or ""))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s


def slug(nom: Any) -> str:
    """L'identifiant d'un scenario personnel, tire de son nom."""
    s = normaliser(nom)[:32]
    return s or "scenario"


def score_integre(integre: dict[str, Any], *textes: Any) -> int:
    """Combien un nom ou un identifiant ressemble a un scenario de Loggia.

    Un texte EGAL a un mot-cle vaut trois, un texte qui le CONTIENT vaut un —
    de sorte que `script.good_night` aille a Bonne nuit (« good_night » et
    « night ») plutot qu'un `bedtime` d'enfant, et que `leaving_home` aille a
    Je pars sans que « home » ne le tire vers Je rentre : « home » seul n'est
    le mot de personne.
    """
    total = 0
    for t in textes:
        n = normaliser(t)
        if not n:
            continue
        for mot in integre.get("mots") or ():
            if n == mot:
                total += 3
            elif mot in n:
                total += 1
    return total


def meilleur_integre(haid: str, nom: Any = None, exclus=()) -> str | None:
    """Le scenario de Loggia auquel une scene ou un script ressemble le plus,
    ou None quand rien ne ressemble a rien."""
    queue = str(haid or "").split(".", 1)[-1]
    meilleur, score = None, 0
    for s in INTEGRES:
        if s["id"] in exclus:
            continue
        sc = score_integre(s, queue, nom)
        if sc > score:
            meilleur, score = s["id"], sc
    return meilleur


def est_lien(haid: Any) -> bool:
    return isinstance(haid, str) and (haid.startswith("scene.") or haid.startswith("script."))


def valider_action(brut: Any) -> dict[str, Any]:
    """Une action telle que l'ecran l'envoie, ou ValueError."""
    if not isinstance(brut, dict):
        raise ValueError("action illisible")
    famille = str(brut.get("famille") or "")
    if famille not in GESTES:
        raise ValueError(f"famille inconnue : {famille!r}")
    geste = str(brut.get("geste") or "")
    if geste not in GESTES[famille]:
        raise ValueError(f"geste inconnu pour {famille} : {geste!r}")
    portee = str(brut.get("portee") or "maison")
    if portee not in PORTEES:
        raise ValueError(f"portee inconnue : {portee!r}")
    si = brut.get("si") or None
    if si not in CONDITIONS:
        raise ValueError(f"condition inconnue : {si!r}")
    action: dict[str, Any] = {"famille": famille, "geste": geste, "portee": portee}
    piece = brut.get("piece")
    if isinstance(piece, str) and piece.strip():
        action["piece"] = piece.strip()[:60]
    if si:
        action["si"] = si
    if brut.get("sauf_veilleuses"):
        action["sauf_veilleuses"] = True
    bornes = BORNES_VALEUR.get(famille)
    if bornes and brut.get("valeur") is not None:
        try:
            v = float(brut["valeur"])
        except (TypeError, ValueError) as err:
            raise ValueError("valeur illisible") from err
        v = max(bornes[0], min(bornes[1], v))
        action["valeur"] = int(v) if famille == "lumieres" else round(v, 1)
    if famille == "lumieres":
        # Le fondu (secondes) et le blanc (K), facultatifs (ADR 0304) : absents,
        # nuls ou vides, l'action reste celle d'avant. Un blanc ne vaut que pour
        # un allumage.
        fondu = _nombre_facultatif(brut.get("fondu"), "fondu illisible")
        if fondu is not None and fondu > 0:
            action["fondu"] = int(max(0, min(FONDU_MAX_S, fondu)))
        blanc = _nombre_facultatif(brut.get("blanc"), "blanc illisible")
        if blanc is not None and blanc > 0 and geste == "allumer":
            action["blanc"] = int(max(BORNES_BLANC[0], min(BORNES_BLANC[1], blanc)))
    return action


def _nombre_facultatif(x: Any, refus: str) -> float | None:
    """Un nombre facultatif d'une action : None pour rien (absent, None, vide),
    sinon un nombre fini - un booleen ou un texte qui ne se lit pas : ValueError."""
    if x is None or x == "":
        return None
    v = lu(x)
    if v is None:
        raise ValueError(refus)
    return round(v)


def valider_etats(brut: Any) -> dict[str, dict[str, Any]] | None:
    """L'etat retenu d'un scenario « maison telle qu'elle est » (etape 8), nettoye, ou ValueError ; None pour aucun.

    Une lampe : allumee ou non ; allumee, son niveau (%), son blanc (K) OU sa couleur (teinte, saturation). Un
    interrupteur declare lumiere : allume ou non. Un volet : sa position (%), ou ouvert / ferme s'il n'en a pas."""
    if brut is None:
        return None
    if not isinstance(brut, dict):
        raise ValueError("etats illisibles")
    if len(brut) > MAX_ETATS:
        raise RefusNomme("trop_d_etats", f"trop d'appareils retenus ({len(brut)}), au plus", MAX_ETATS)
    out: dict[str, dict[str, Any]] = {}
    for haid, e in brut.items():
        if not isinstance(haid, str) or not ENTITE_ETAT.fullmatch(haid) or not isinstance(e, dict):
            raise ValueError(f"etat illisible : {haid!r}")
        if haid.startswith("cover."):
            position = _nombre_facultatif(e.get("position"), "position illisible")
            out[haid] = ({"position": int(max(0, min(100, position)))} if position is not None
                         else {"ouvert": bool(e.get("ouvert"))})
            continue
        v: dict[str, Any] = {"on": bool(e.get("on"))}
        if v["on"] and haid.startswith("light."):
            niveau = _nombre_facultatif(e.get("niveau"), "niveau illisible")
            if niveau is not None and niveau > 0:
                v["niveau"] = int(max(1, min(100, niveau)))
            blanc = _nombre_facultatif(e.get("blanc"), "blanc illisible")
            couleur = e.get("couleur")
            if blanc is not None and blanc > 0:
                v["blanc"] = int(max(BORNES_BLANC[0], min(BORNES_BLANC[1], blanc)))
            elif couleur is not None:
                if not isinstance(couleur, (list, tuple)) or len(couleur) != 2:
                    raise ValueError("couleur illisible")
                teinte, saturation = lu(couleur[0]), lu(couleur[1])
                if teinte is None or saturation is None:
                    raise ValueError("couleur illisible")
                v["couleur"] = [round(teinte % 360, 1), round(max(0.0, min(100.0, saturation)), 1)]
        out[haid] = v
    return out


def valider_scenario(brut: Any) -> dict[str, Any]:
    """Un scenario tel que l'ecran l'envoie, nettoye, ou ValueError."""
    if not isinstance(brut, dict):
        raise ValueError("scenario illisible")
    s: dict[str, Any] = {}
    ident = brut.get("id")
    if ident is not None:
        ident = str(ident)
        # `fullmatch` (26/10) : avec `match`, le `$` de Python accepte un `\n` final.
        if not SLUG.fullmatch(ident):
            raise ValueError(f"identifiant invalide : {ident!r}")
        s["id"] = ident
    nom = brut.get("nom")
    if nom is not None:
        nom = str(nom).strip()[:MAX_NOM]
        s["nom"] = nom or None
    icone = brut.get("icone")
    if icone is not None:
        icone = str(icone).strip().lower()
        if not re.fullmatch(r"^[a-z0-9-]{1,40}$", icone):
            raise ValueError(f"icone invalide : {icone!r}")
        s["icone"] = icone
    teinte = brut.get("teinte")
    if teinte is not None:
        if teinte not in TEINTES:
            raise ValueError(f"teinte inconnue : {teinte!r}")
        s["teinte"] = teinte
    for champ in ("masque", "accueil"):
        if champ in brut:
            s[champ] = bool(brut[champ])
    if "lien" in brut:
        lien = brut["lien"]
        if lien is not None and not est_lien(lien):
            raise ValueError("un lien designe une scene ou un script")
        s["lien"] = lien or None
    if "piece" in brut:
        piece = brut["piece"]
        s["piece"] = (str(piece).strip()[:60] or None) if isinstance(piece, str) else None
    if "actions" in brut:
        actions = brut["actions"]
        if actions is None:
            s["actions"] = None
        else:
            if not isinstance(actions, list):
                raise ValueError("actions illisibles")
            if len(actions) > MAX_ACTIONS:
                # Une limite : son code, et elle-meme apres les deux-points,
                # que l'ecran dit dans sa langue (audit du 03/10).
                raise RefusNomme("trop_d_actions", f"trop d'actions ({len(actions)}), au plus", MAX_ACTIONS)
            s["actions"] = [valider_action(a) for a in actions]
    if "etats" in brut:
        s["etats"] = valider_etats(brut["etats"])
    return s


def config_vide() -> dict[str, Any]:
    return {"version": 1, "integres": {}, "persos": [], "ordre": [], "migre": False}


def lire_config(brut: Any) -> dict[str, Any]:
    """Ce que le magasin contient, ramene a une forme sure."""
    cfg = config_vide()
    if not isinstance(brut, dict):
        return cfg
    integres = brut.get("integres")
    if isinstance(integres, dict):
        cfg["integres"] = {k: dict(v) for k, v in integres.items()
                           if k in IDS_INTEGRES and isinstance(v, dict)}
    persos = brut.get("persos")
    if isinstance(persos, list):
        cfg["persos"] = [dict(p) for p in persos
                         if isinstance(p, dict) and isinstance(p.get("id"), str)]
    ordre = brut.get("ordre")
    if isinstance(ordre, list):
        cfg["ordre"] = [x for x in ordre if isinstance(x, str)]
    cfg["migre"] = bool(brut.get("migre"))
    return cfg


def effectifs(cfg: dict[str, Any]) -> list[dict[str, Any]]:
    """Les scenarios tels qu'ils se presentent : les huit de Loggia, chacun
    avec ce que l'utilisateur y a change, puis les siens ; dans l'ordre
    choisi, les inconnus de l'ordre a la suite."""
    out: list[dict[str, Any]] = []
    for base in INTEGRES:
        o = (cfg.get("integres") or {}).get(base["id"]) or {}
        actions = o.get("actions")
        out.append({
            "id": base["id"], "integre": True,
            "nom": o.get("nom") or None,
            "icone": o.get("icone") or base["icone"],
            "teinte": o.get("teinte") or base["teinte"],
            "masque": bool(o.get("masque")),
            "accueil": bool(o.get("accueil", True)),
            "lien": o.get("lien") or None,
            "piece": o.get("piece") or None,
            "piece_auto": base.get("piece"),
            "actions": copy.deepcopy(actions if isinstance(actions, list) else base["actions"]),
            "etats": copy.deepcopy(o["etats"]) if isinstance(o.get("etats"), dict) else None,
            "modifie": bool(o),
        })
    for p in cfg.get("persos") or []:
        actions = p.get("actions")
        out.append({
            "id": p["id"], "integre": False,
            "nom": p.get("nom") or p["id"],
            "icone": p.get("icone") or "sparkles",
            "teinte": p.get("teinte") if p.get("teinte") in TEINTES else "accent",
            "masque": bool(p.get("masque")),
            "accueil": bool(p.get("accueil", True)),
            "lien": p.get("lien") or None,
            "piece": p.get("piece") or None,
            "piece_auto": None,
            "actions": copy.deepcopy(actions) if isinstance(actions, list) else [],
            "etats": copy.deepcopy(p["etats"]) if isinstance(p.get("etats"), dict) else None,
            "modifie": True,
        })
    ordre = cfg.get("ordre") or []
    if ordre:
        rang = {ident: i for i, ident in enumerate(ordre)}
        out.sort(key=lambda s: rang.get(s["id"], len(rang)))
    return out


def intime(piece: Any) -> bool:
    n = normaliser(piece)
    return any(mot in n for mot in MOTS_INTIMES)


def dans_la_portee(entite: dict[str, Any], portee: str, piece: str | None) -> bool:
    if portee == "maison":
        return True
    ou = entite.get("piece")
    if portee == "piece":
        return bool(piece) and bool(ou) and normaliser(ou) == normaliser(piece)
    # « pieces de vie » : une piece connue, et pas une ou l'on dort ni ou l'on
    # se lave. Une entite sans piece n'est pas une piece de vie.
    return bool(ou) and not intime(ou)


def piece_de(scenario: dict[str, Any], maison: dict[str, Any]) -> str | None:
    """La piece d'un scenario : celle qu'on a choisie, sinon celle de la
    television (cinema) ou de l'enceinte (musique), sinon aucune."""
    if scenario.get("piece"):
        return scenario["piece"]
    auto = scenario.get("piece_auto")
    if not auto:
        return None
    for haid in sorted(maison.get("entites") or {}):
        e = maison["entites"][haid]
        if not haid.startswith("media_player.") or not e.get("piece"):
            continue
        est_tv = e.get("classe") == "tv"
        if (auto == "tv" and est_tv) or (auto == "enceinte" and not est_tv):
            return e["piece"]
    return None


# Le seuil de l'ecran (V12, voletecran.js `SEUIL_FERME`) : deux pour cent aux
# deux bouts. Sa chambre bute a 1 % et elle est fermee.
SEUIL_FERME = 2


def volet_deja_au_bout(geste: str, etat: str, attrs: dict[str, Any] | None) -> bool:
    """Le volet est-il deja la ou le geste l'enverrait ? (audit du 19/10)

    L'etat seul ne suffit pas : `open` vaut pour tout volet qui n'est pas en
    bas — 30 % apres la protection solaire, 1 % pour sa chambre —, et le
    Reveil ne les ouvrait pas. La position tranche quand elle est publiee ;
    `closed` fait foi, comme a l'ecran (`coverFerme`) : chez Netatmo l'etat
    bascule d'abord, la position suit une a trois minutes apres."""
    p = (attrs or {}).get("current_position")
    pos = p if isinstance(p, (int, float)) and not isinstance(p, bool) else None
    if geste == "fermer":
        return etat == "closed" or (pos is not None and pos <= SEUIL_FERME)
    if geste == "ouvrir":
        if etat == "closed":
            return False
        return pos >= 100 - SEUIL_FERME if pos is not None else etat == "open"
    return False


def cibles(action: dict[str, Any], maison: dict[str, Any], piece: str | None,
           veilleuses=(), alarme: str | None = None, nuit: bool = False) -> list[str]:
    """Les entites qu'une action toucherait MAINTENANT — celles qui ont
    quelque chose a faire : on n'eteint pas une lampe eteinte, on ne ferme
    pas un volet ferme. C'est ce qui rend le journal vrai."""
    si = action.get("si")
    if (si == "nuit" and not nuit) or (si == "jour" and nuit):
        return []
    famille, geste = action["famille"], action["geste"]
    if famille == "alarme":
        return [alarme] if alarme else []
    portee = action.get("portee") or "maison"
    ou = action.get("piece") or piece
    domaine = DOMAINES[famille] + "."
    entites = maison.get("entites") or {}
    # Les lumieres : la definition commune a toutes les regles (lumieres_maison,
    # audit du 19/10), quand le contexte l'a calculee (`maison["lumieres"]` :
    # l'interrupteur declare compris, un groupe efface devant ses membres) ;
    # sinon les `light.*` de l'inventaire. Les veilleuses sont epargnees
    # PARTOUT (sa decision, retouches du 19/10, R6) : une EXTINCTION epargne
    # toujours la veilleuse de la regle Nuit - et le groupe qui en contient
    # une, son `turn_off` l'eteindrait -, que l'option « sauf les veilleuses »
    # soit cochee ou non ; un allumage n'est pas concerne.
    candidats = maison.get("lumieres") if famille == "lumieres" else None
    if candidats is None:
        candidats = [h for h in sorted(entites) if h.startswith(domaine)]
    epargnees: set = set()
    if famille == "lumieres" and geste == "eteindre":
        attributs = {h: (e.get("attrs") or {}) for h, e in entites.items()
                     if h.startswith("light.") and isinstance(e, dict)}
        epargnees = a_epargner(attributs, veilleuses or ())
    if famille == "lumieres":
        # Une ampoule dont l'interrupteur est coupe n'a plus de courant (ADR
        # 0369) : son etat est celui d'avant la coupure, et aucun geste - ni
        # eteindre, ni allumer - ne lui parvient. Le contexte les nomme.
        epargnees = set(epargnees) | set(maison.get("hors_tension") or ())
    out = []
    for haid in sorted(candidats):
        if haid in epargnees or haid not in entites:
            continue
        e = entites[haid]
        if not dans_la_portee(e, portee, ou):
            continue
        etat = str(e.get("etat") or "").lower()
        if etat in ("unavailable", "unknown", ""):
            continue
        if famille == "lumieres":
            if geste == "eteindre" and etat != "on":
                continue
        elif famille == "volets":
            classe = e.get("classe")
            velux = geste == "fermer" and bool(maison.get("velux")) and est_fenetre_de_toit(classe)
            if not (est_volet(classe) or velux):
                continue
            # « Tilt seul » : il ferait refuser l'appel groupe entier (19/10).
            if not ouvre_et_ferme((e.get("attrs") or {}).get("supported_features")):
                continue
            if volet_deja_au_bout(geste, etat, e.get("attrs")):
                continue
        elif famille == "medias":
            tv = e.get("classe") == "tv"
            if geste == "eteindre" and etat == "off":
                continue
            if geste == "pause" and etat != "playing":
                continue
            if geste == "lecture" and (tv or etat == "playing"):
                continue
            if geste == "allumer_tv" and not tv:
                continue
        elif famille == "serrures":
            if etat == "locked":
                continue
        out.append(haid)
    return out


def sait_la_couleur(attrs: Any) -> bool:
    """La lampe prend-elle une couleur (`hs_color`) ? Un mode couleur parmi les siens."""
    modes = attrs.get("supported_color_modes") if isinstance(attrs, dict) else None
    return isinstance(modes, (list, tuple, set)) and any(m in MODES_COULEUR for m in modes)


def sait_la_position(attrs: Any) -> bool:
    """Le volet recoit-il `set_cover_position` ? Sans `supported_features` lisible, on se fie a la position publiee."""
    f = lu((attrs or {}).get("supported_features")) if isinstance(attrs, dict) else None
    return f is None or f == 0 or (int(f) & COVER_POSITION) != 0


def lampe_deja_ainsi(v: dict[str, Any], a: Any) -> bool:
    """La lampe ALLUMEE est-elle deja comme l'etat retenu le veut ? Son niveau a un point pres, son blanc a 50 K
    pres, sa couleur a un degre et un point pres - ce qu'elle ne sait pas faire ne compte pas."""
    a = a if isinstance(a, dict) else {}
    b = lu(a.get("brightness"))
    if v.get("niveau") and (b is None or abs(b * 100 / 255 - v["niveau"]) > 1.5):
        return False
    if v.get("blanc") and sait_le_blanc(a):
        k = lu(a.get("color_temp_kelvin"))
        return a.get("color_mode") == "color_temp" and k is not None and abs(k - blanc_borne(a, v["blanc"])) <= 50
    if v.get("couleur") and sait_la_couleur(a):
        hs = a.get("hs_color")
        if a.get("color_mode") == "color_temp" or not isinstance(hs, (list, tuple)) or len(hs) != 2:
            return False
        teinte, saturation = lu(hs[0]), lu(hs[1])
        if teinte is None or saturation is None:
            return False
        return abs((teinte - v["couleur"][0] + 180) % 360 - 180) <= 1 and abs(saturation - v["couleur"][1]) <= 1
    return True


# ── « Toujours en place » et « en cours » (lot F, ADR 0408, C29 et C30) ──────

def vise_de(domaine: str, service: str, data: Any = None) -> dict[str, Any] | None:
    """Ce qu'un ordre vise sur CHAQUE entite qu'il touche : l'etat que le scenario laisse derriere lui.

    Les lampes parlent comme `capturer` (marche, niveau, blanc, couleur : `lampe_deja_ainsi` les compare avec la meme
    tolerance), les volets en ouvert ou ferme ou en position, le reste en etat ou en attribut. Un service que ce module ne
    sait pas relire rend `None` : il n'entre pas dans ce qui doit rester en place."""
    d = data if isinstance(data, dict) else {}
    if domaine in ("light", "switch", "homeassistant"):
        if service == "turn_off":
            return {"on": False}
        if service != "turn_on":
            return None
        v: dict[str, Any] = {"on": True}
        niveau, kelvin, hs = lu(d.get("brightness_pct")), lu(d.get("color_temp_kelvin")), d.get("hs_color")
        if niveau:
            v["niveau"] = int(max(1, min(100, round(niveau))))
        if kelvin:
            v["blanc"] = int(round(kelvin))
        elif isinstance(hs, (list, tuple)) and len(hs) == 2 and lu(hs[0]) is not None and lu(hs[1]) is not None:
            v["couleur"] = [round(lu(hs[0]), 1), round(lu(hs[1]), 1)]
        return v
    if domaine == "cover":
        if service == "set_cover_position":
            p = lu(d.get("position"))
            return {"position": int(max(0, min(100, round(p))))} if p is not None else None
        if service in ("open_cover", "close_cover"):
            return {"ouvert": service == "open_cover"}
        return None
    if domaine == "media_player":
        etat = {"turn_off": "off", "media_pause": "paused", "media_play": "playing"}.get(service)
        if etat:
            return {"etat": etat}
        # Allumer une television : « pas eteinte » - elle se dit `on`, `idle` ou `playing` selon la marque.
        return {"hors": "off"} if service == "turn_on" else None
    if domaine == "climate":
        if service == "set_preset_mode" and isinstance(d.get("preset_mode"), str):
            return {"preset": d["preset_mode"]}
        consigne = lu(d.get("temperature")) if service == "set_temperature" else None
        return {"consigne": float(consigne)} if consigne is not None else None
    if domaine == "alarm_control_panel":
        return {"etat": ETAT_ALARME[service]} if service in ETAT_ALARME else None
    if domaine == "lock" and service == "lock":
        return {"etat": "locked"}
    return None


def vise_respecte(vise: dict[str, Any], etat: Any, attrs: Any) -> bool | None:
    """L'appareil est-il toujours comme le scenario l'a laisse ? `None` quand on ne peut pas le dire : injoignable,
    inconnu. Un volet qui roule dans le bon sens, une alarme qui s'arme, une serrure qui se ferme y sont encore."""
    etat = str(etat or "").lower()
    if etat in ("unavailable", "unknown", ""):
        return None
    a = attrs if isinstance(attrs, dict) else {}
    if "on" in vise:
        if not vise["on"]:
            return etat == "off"
        return etat == "on" and lampe_deja_ainsi(vise, a)
    if "ouvert" in vise or "position" in vise:
        p = lu(a.get("current_position"))
        if "position" in vise:
            cible = int(vise["position"])
            if p is None:
                return etat == ("open" if cible > SEUIL_FERME else "closed")
            if abs(p - cible) <= 1:
                return True
            return etat == ("opening" if p < cible else "closing")
        if vise["ouvert"]:
            return etat == "opening" or volet_deja_au_bout("ouvrir", etat, a)
        return etat == "closing" or volet_deja_au_bout("fermer", etat, a)
    if "etat" in vise:
        accepte = {"playing": ("playing", "buffering"), "locked": ("locked", "locking")}.get(vise["etat"], (vise["etat"],))
        if vise["etat"].startswith("armed_"):
            accepte = (vise["etat"], "arming")
        return etat in accepte
    if "hors" in vise:
        return etat != vise["hors"]
    if "preset" in vise:
        return a.get("preset_mode") == vise["preset"]
    if "consigne" in vise:
        t = lu(a.get("temperature"))
        return t is not None and abs(t - vise["consigne"]) <= 0.1
    return None


def toujours_en_place(enregistrement: Any, etats: dict[str, tuple[Any, Any]], maintenant: float,
                      suivants: Any = ()) -> bool:
    """La maison est-elle encore comme ce lancement l'a laissee ?

    `enregistrement` : `{"ts", "vise": {haid: ce que le lancement vise}}` ; `etats` : `{haid: (etat, attributs)}` ; `suivants` :
    les enregistrements des AUTRES scenarios. Vrai si chaque appareil qu'on peut lire est comme voulu. Un appareil que le
    lancement n'a plus la main sur (injoignable) ne compte pas, mais s'ils le sont tous, on ne sait rien : faux.
    Un scenario lance plus tard sur l'un de ces appareils reprend la main : faux, meme s'il disait la meme chose.
    Pendant `MARGE_STABILISATION_S`, un appareil qui n'a pas encore rejoint son ordre se pose : on ne le juge pas."""
    if not isinstance(enregistrement, dict):
        return False
    vises = enregistrement.get("vise")
    ts = lu(enregistrement.get("ts"))
    if not isinstance(vises, dict) or not vises or ts is None:
        return False
    for autre in suivants:
        autre_ts = lu(autre.get("ts")) if isinstance(autre, dict) else None
        if autre_ts is not None and autre_ts > ts and set(autre.get("vise") or ()) & set(vises):
            return False
    verdicts = []
    for haid, v in vises.items():
        etat, attrs = etats.get(haid, (None, None))
        verdicts.append(vise_respecte(v, etat, attrs))
    lisibles = [x for x in verdicts if x is not None]
    if not lisibles:
        return False
    return all(lisibles) or maintenant - ts <= MARGE_STABILISATION_S


def lancements_lus(brut: Any) -> dict[str, dict[str, Any]]:
    """Ce que le magasin garde des lancements, relu avec mefiance : seuls passent les scenarios aux dates et aux appareils
    lisibles, au plus `MAX_VISES` appareils chacun, `MAX_LANCEMENTS` scenarios, les plus recents."""
    if not isinstance(brut, dict):
        return {}
    out: dict[str, dict[str, Any]] = {}
    for ident, e in brut.items():
        ts = lu(e.get("ts")) if isinstance(e, dict) else None
        vise = e.get("vise") if isinstance(e, dict) else None
        if not isinstance(ident, str) or ts is None or not isinstance(vise, dict):
            continue
        out[ident] = {"ts": float(ts), "vise": {h: v for h, v in list(vise.items())[:MAX_VISES]
                                               if isinstance(h, str) and isinstance(v, dict)}}
    recents = sorted(out, key=lambda i: out[i]["ts"], reverse=True)[:MAX_LANCEMENTS]
    return {i: out[i] for i in recents}


def script_en_cours(etat: Any, attrs: Any) -> int:
    """Combien de fois ce script tourne : 0 au repos ; `current` quand le script accepte plusieurs executions a la
    fois, au moins 1 des qu'il est `on`."""
    if str(etat or "").lower() != "on":
        return 0
    n = lu((attrs or {}).get("current")) if isinstance(attrs, dict) else None
    return max(1, int(n)) if n is not None else 1


def scene_active(attrs: Any, activation: float | None, lumieres: dict[str, float | None],
                 autres: list[tuple[float, set[str]]]) -> bool:
    """Une scene Home Assistant est « active » quand elle l'annonce (`is_active`, les scenes intelligentes), sinon quand
    trois choses sont vraies : sa derniere activation est connue ; aucune autre scene n'a regle l'une de SES lumieres
    depuis (`autres` : `(activation, lumieres)`) ; aucune de ses lumieres n'a bouge depuis, a `MARGE_STABILISATION_S`
    pres (`lumieres` : `{haid: derniere mise a jour}`). Une scene sans lumiere reconnue n'est jamais active : on ne le
    saurait pas."""
    annonce = (attrs or {}).get("is_active") if isinstance(attrs, dict) else None
    if isinstance(annonce, bool):
        return annonce
    if activation is None or not lumieres:
        return False
    if any(t > activation and set(lumieres) & lampes for t, lampes in autres):
        return False
    return not any(maj is not None and maj > activation + MARGE_STABILISATION_S for maj in lumieres.values())


def capturer(maison: dict[str, Any], veilleuses=(), familles=FAMILLES_ETAT, portee: str = "maison",
             piece: str | None = None) -> dict[str, dict[str, Any]]:
    """L'etat des lumieres et des volets MAINTENANT, appareil par appareil (06/11, etape 8) : ce que « Enregistrer la
    maison telle qu'elle est » retient. Les definitions d'un scenario compose : les lumieres de la maison
    (interrupteurs declares compris, un groupe efface devant ses membres), les volets par leur classe et s'ils
    s'ouvrent et se ferment. Jamais une veilleuse de la regle Nuit, ni le groupe qui en contient une (sa decision,
    R6) : la relancer l'allumerait ou l'eteindrait. Un appareil injoignable n'est pas retenu."""
    entites = maison.get("entites") or {}
    etats: dict[str, dict[str, Any]] = {}
    if portee == "piece" and not piece:
        return etats
    if "lumieres" in familles:
        lampes = maison.get("lumieres")
        if lampes is None:
            lampes = [h for h in entites if h.startswith("light.")]
        attributs = {h: (e.get("attrs") or {}) for h, e in entites.items()
                     if h.startswith("light.") and isinstance(e, dict)}
        # Ni une ampoule sans courant (ADR 0369) : son etat n'est pas le sien.
        epargnees = a_epargner(attributs, veilleuses or ()) | set(maison.get("hors_tension") or ())
        for haid in sorted(lampes):
            e = entites.get(haid)
            if not isinstance(e, dict) or haid in epargnees or not dans_la_portee(e, portee, piece):
                continue
            etat = str(e.get("etat") or "").lower()
            if etat not in ("on", "off"):
                continue
            v: dict[str, Any] = {"on": etat == "on"}
            a = e.get("attrs") or {}
            if v["on"] and haid.startswith("light."):
                b = lu(a.get("brightness"))
                if b is not None and b > 0:
                    v["niveau"] = int(max(1, min(100, round(b * 100 / 255))))
                k, hs = lu(a.get("color_temp_kelvin")), a.get("hs_color")
                if a.get("color_mode") == "color_temp" and k:
                    v["blanc"] = int(round(k))
                elif (a.get("color_mode") in MODES_COULEUR and isinstance(hs, (list, tuple)) and len(hs) == 2
                      and lu(hs[0]) is not None and lu(hs[1]) is not None):
                    v["couleur"] = [round(lu(hs[0]), 1), round(lu(hs[1]), 1)]
            etats[haid] = v
    if "volets" in familles:
        for haid in sorted(entites):
            e = entites[haid]
            if not haid.startswith("cover.") or not isinstance(e, dict) or not est_volet(e.get("classe")):
                continue
            a = e.get("attrs") or {}
            etat = str(e.get("etat") or "").lower()
            if (etat in ("unavailable", "unknown", "") or not dans_la_portee(e, portee, piece)
                    or not ouvre_et_ferme(a.get("supported_features"))):
                continue
            p = lu(a.get("current_position"))
            etats[haid] = ({"position": int(max(0, min(100, round(p))))} if p is not None and sait_la_position(a)
                           else {"ouvert": etat in ("open", "opening")})
    return etats


def ordres_etats(etats: dict[str, dict[str, Any]],
                 maison: dict[str, Any]) -> list[tuple[str, str, list[str], dict[str, Any]]]:
    """Les appels qui remettent la maison dans l'etat retenu (etape 8) - seulement ce qui en differe, comme un
    scenario compose : on n'eteint pas une lampe eteinte, on ne renvoie pas un volet a la position ou il est. Un
    appareil disparu ou injoignable est passe. Les lampes dont l'ordre est le meme partent ensemble ; le blanc va
    a la lampe qui le prend, borne par elle, la couleur a celle qui la prend."""
    entites = maison.get("entites") or {}
    # Une ampoule sans courant en ce moment (ADR 0369) est passee, comme un
    # appareil injoignable : rien ne lui parviendrait.
    coupees = set(maison.get("hors_tension") or ())
    eteindre: list[str] = []
    allumer_tels_quels: list[str] = []
    lampes: dict[str, tuple[list[str], dict[str, Any]]] = {}
    positions: dict[int, list[str]] = {}
    ouvrir: list[str] = []
    fermer: list[str] = []
    for haid in sorted(etats or {}):
        v, e = etats[haid], entites.get(haid)
        if not isinstance(v, dict) or not isinstance(e, dict) or haid in coupees:
            continue
        etat = str(e.get("etat") or "").lower()
        if etat in ("unavailable", "unknown", ""):
            continue
        a = e.get("attrs") or {}
        if haid.startswith("cover."):
            p = lu(a.get("current_position"))
            if "position" in v:
                cible = int(v["position"])
                if p is not None and abs(p - cible) <= 1 and not etat.endswith("ing"):
                    continue
                if sait_la_position(a):
                    positions.setdefault(cible, []).append(haid)
                else:
                    (ouvrir if cible > SEUIL_FERME else fermer).append(haid)
            elif v.get("ouvert"):
                if not volet_deja_au_bout("ouvrir", etat, a):
                    ouvrir.append(haid)
            elif not volet_deja_au_bout("fermer", etat, a):
                fermer.append(haid)
            continue
        if not v.get("on"):
            if etat != "off":
                eteindre.append(haid)
            continue
        if not haid.startswith("light."):
            if etat != "on":
                allumer_tels_quels.append(haid)
            continue
        if etat == "on" and lampe_deja_ainsi(v, a):
            continue
        data: dict[str, Any] = {}
        if v.get("niveau"):
            data["brightness_pct"] = int(v["niveau"])
        if v.get("blanc") and sait_le_blanc(a):
            data["color_temp_kelvin"] = blanc_borne(a, v["blanc"])
        elif v.get("couleur") and sait_la_couleur(a):
            data["hs_color"] = list(v["couleur"])
        lampes.setdefault(repr(sorted(data.items())), ([], data))[0].append(haid)
    out: list[tuple[str, str, list[str], dict[str, Any]]] = []
    for d, s, lot in par_service(eteindre, False):
        out.append((d, s, lot, {}))
    for d, s, lot in par_service(allumer_tels_quels, True):
        out.append((d, s, lot, {}))
    out.extend(("light", "turn_on", lot, data) for lot, data in lampes.values())
    out.extend(("cover", "set_cover_position", lot, {"position": p}) for p, lot in sorted(positions.items()))
    if ouvrir:
        out.append(("cover", "open_cover", ouvrir, {}))
    if fermer:
        out.append(("cover", "close_cover", fermer, {}))
    return out


def ordre_lumiere(action: dict[str, Any], attrs: Any, allumer: bool) -> dict[str, Any]:
    """L'ordre d'une lampe (`light.*`) pour une action « lumieres » : allumee, son
    niveau (`brightness_pct`) ; un fondu (`transition`) si l'action en a un et si la
    lampe sait fondre ; allumee, un blanc (`color_temp_kelvin`) si l'action en a un
    et si la lampe le prend, ramene a ses bornes (ADR 0304)."""
    data: dict[str, Any] = {"brightness_pct": int(action.get("valeur") or 100)} if allumer else {}
    if action.get("fondu") and sait_fondre(attrs):
        data["transition"] = int(action["fondu"])
    if allumer and action.get("blanc") and sait_le_blanc(attrs):
        data["color_temp_kelvin"] = blanc_borne(attrs, action["blanc"])
    return data


def capacites_lumieres(maison: dict[str, Any], haids) -> dict[str, bool]:
    """Ce que les lampes `haids` savent faire d'un scenario : `fondu`, une au moins
    sait fondre ; `blanc`, une au moins prend un blanc. L'ecran n'offre les puces
    du fondu et du blanc qu'a ce compte (ADR 0304)."""
    attrs = [((maison.get("entites") or {}).get(h) or {}).get("attrs") for h in haids if h.startswith("light.")]
    return {"fondu": any(sait_fondre(a) for a in attrs), "blanc": any(sait_le_blanc(a) for a in attrs)}


def ordres(action: dict[str, Any], haids: list[str],
           maison: dict[str, Any]) -> list[tuple[str, str, list[str], dict[str, Any]]]:
    """Les appels de service d'une action, sur ses cibles."""
    if not haids:
        return []
    famille, geste = action["famille"], action["geste"]
    domaine = DOMAINES[famille]
    if famille == "lumieres":
        # Chacun par son service (lumieres_maison) : une lampe par `light`,
        # avec son niveau ; un interrupteur declare lumiere par `homeassistant`,
        # tel quel - il n'a pas de niveau. Le fondu et le blanc (ADR 0304) ne
        # vont qu'a la lampe qui les prend, le blanc borne par elle : les lampes
        # dont l'ordre est le meme partent ensemble, les autres a part.
        allumer = geste != "eteindre"
        out = []
        for d, s, lot in par_service(haids, allumer):
            if d != "light":
                out.append((d, s, lot, {}))
                continue
            lots: dict[str, tuple[list[str], dict[str, Any]]] = {}
            for haid in lot:
                data = ordre_lumiere(action, ((maison.get("entites") or {}).get(haid) or {}).get("attrs"), allumer)
                lots.setdefault(repr(sorted(data.items())), ([], data))[0].append(haid)
            out.extend((d, s, cibles_, data) for cibles_, data in lots.values())
        return out
    if famille == "volets":
        return [(domaine, "open_cover" if geste == "ouvrir" else "close_cover", haids, {})]
    if famille == "medias":
        service = {"eteindre": "turn_off", "pause": "media_pause",
                   "lecture": "media_play", "allumer_tv": "turn_on"}[geste]
        return [(domaine, service, haids, {})]
    if famille == "chauffage":
        preset, defaut = PRESETS_CHAUFFAGE[geste]
        consigne = float(action.get("valeur") or defaut)
        par_preset, par_consigne = [], []
        for haid in haids:
            modes = ((maison.get("entites") or {}).get(haid) or {}).get("attrs", {}).get("preset_modes") or []
            (par_preset if preset in modes else par_consigne).append(haid)
        out = []
        if par_preset:
            out.append((domaine, "set_preset_mode", par_preset, {"preset_mode": preset}))
        if par_consigne:
            out.append((domaine, "set_temperature", par_consigne, {"temperature": consigne}))
        return out
    if famille == "alarme":
        return [(domaine, SERVICES_ALARME[geste], haids, {})]
    return [(domaine, "lock", haids, {})]


def migrer_quickscenes(cfg: dict[str, Any], anciennes: Any) -> dict[str, Any]:
    """Les scenes rapides d'avant deviennent des scenarios lies : celle qui
    ressemble a un scenario de Loggia lui donne son lien, les autres
    deviennent des scenarios personnels. Une seule fois."""
    cfg = copy.deepcopy(cfg)
    pris = {i for i, o in cfg["integres"].items() if o.get("lien")}
    for entree in anciennes if isinstance(anciennes, list) else []:
        if not isinstance(entree, dict) or not est_lien(entree.get("haid")):
            continue
        haid, nom = entree["haid"], entree.get("name")
        cible = meilleur_integre(haid, nom, exclus=pris)
        if cible:
            cfg["integres"][cible] = {**cfg["integres"].get(cible, {}), "lien": haid}
            pris.add(cible)
            continue
        base = "perso_" + slug(nom or haid.split(".", 1)[-1])
        ident, n = base, 2
        existants = {p["id"] for p in cfg["persos"]}
        while ident in existants or ident in IDS_INTEGRES:
            ident, n = f"{base}_{n}", n + 1
        cfg["persos"].append({"id": ident,
                              "nom": str(nom or haid.split(".", 1)[-1].replace("_", " "))[:MAX_NOM],
                              "icone": str(entree.get("icon") or "sparkles"), "teinte": "accent",
                              "lien": haid, "actions": []})
    cfg["migre"] = True
    return cfg


def _epoch(texte: Any) -> float | None:
    """L'etat d'une scene est la date de son dernier lancement, en ISO ; le
    script la garde en attribut (`last_triggered`), que Home Assistant rend
    en date plutot qu'en texte. Illisible : rien."""
    if isinstance(texte, datetime):
        return texte.timestamp()
    if not isinstance(texte, str) or not texte or texte in ("unknown", "unavailable"):
        return None
    try:
        return datetime.fromisoformat(texte.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def controle_de(user: Any) -> Any:
    """Le test `(entity_id) -> bool` des permissions de CONTROLE d'un compte, ou
    None si tout lui est permis — un administrateur, ou une installation sans
    politique d'entites (le cas de presque toutes). Miroir de
    `discovery._lecture_autorisee`, pour l'ecriture."""
    if user is None or getattr(user, "is_admin", False):
        return None
    verif = getattr(getattr(user, "permissions", None), "check_entity", None)
    if verif is None:
        return None
    return lambda entity_id: bool(verif(entity_id, "control"))


def compte_resolu(uid: Any, utilisateur: Any) -> bool:
    """Un appel qui PORTE un identifiant de compte doit pouvoir le resoudre.

    Sans identifiant — une automatisation, un interrupteur sans fil — il n'y a
    rien a resoudre : la maison agit sous ses propres droits, c'est voulu.
    Mais un identifiant PRESENT que l'on n'arrive pas a lire ne doit jamais
    valoir « aucun filtre » : `controle_de(None)` rend precisement cela, et le
    scenario partait alors avec les droits de la maison entiere au lieu de ceux
    de la personne. L'inverse exact de l'ADR 0045 (24/09, plan M10).
    """
    return not uid or utilisateur is not None


def filtrer_autorisees(haids, controle: Any) -> tuple[list, list]:
    """(gardees, ecartees) : ce que le compte peut piloter, et le reste."""
    if controle is None:
        return list(haids), []
    gardees, ecartees = [], []
    for h in haids:
        (gardees if controle(h) else ecartees).append(h)
    return gardees, ecartees


class LoggiaScenarios:
    """Compose, garde et lance les scenarios de la maison."""

    # Valeurs de CLASSE : un objet bati sans passer par `__init__` — ce que
    # font les tests — garde un cache vide au lieu de lever. Immuables toutes
    # les deux : une liste de classe serait partagee entre les instances.
    _registres: tuple[dict[str, dict[str, Any]], list[str]] | None = None
    _defait: tuple = ()

    def __init__(self, hass: HomeAssistant, store: "LoggiaStore", regles=None) -> None:
        self.hass = hass
        self.store = store
        self.regles = regles
        # Le dernier lancement de chaque scenario compose, en memoire : un
        # scenario lie a sa date dans l'etat de sa scene.
        self._derniers: dict[str, float] = {}
        # Les registres, relus seulement quand ils changent (24/09, plan M9).
        self._registres: tuple[dict[str, dict[str, Any]], list[str]] | None = None
        self._defait: list = []
        for evenement in EVENEMENTS_REGISTRE:
            try:
                self._defait.append(hass.bus.async_listen(evenement, self._oublier_registres))
            except Exception:  # noqa: BLE001
                _LOGGER.warning(
                    "Loggia scenarios : %s inecoutable, l'inventaire se refera a chaque appel",
                    evenement, exc_info=True)
        demarrer(hass, self, self._async_demarrer(), "scenarios")

    @callback
    def _oublier_registres(self, _evenement=None) -> None:
        """Une piece renommee, un appareil deplace : on refera la lecture."""
        self._registres = None

    async def _async_demarrer(self) -> None:
        try:
            await self.async_migrer()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia scenarios : reprise des scenes rapides impossible")

    # ── La maison, telle qu'elle est maintenant ─────────────────────────────
    def _ids(self, domaine: str) -> list[str]:
        try:
            return list(self.hass.states.async_entity_ids(domaine))
        except Exception:  # noqa: BLE001
            # Une liste vide vaut « ce scenario n'a rien a faire » : il passe
            # sans rien toucher, et sans rien dire (24/09, plan M10).
            _LOGGER.warning(
                "Loggia scenarios : etats du domaine %s illisibles, "
                "les scenarios le croiront vide", domaine, exc_info=True)
            return []

    def _lire_registres(self) -> tuple[dict[str, dict[str, Any]], list[str]]:
        """Ce que les REGISTRES disent : par entite sa piece, sa classe, sa
        categorie et si elle est cachee ; et les noms des pieces de la maison.

        Relu seulement quand ils changent (24/09, plan M9). L'ecran sonde
        `loggia/scenarios/etat` toutes les cinq secondes, et chaque appel
        refaisait l'index complet des zones, des appareils et des entites —
        douze fois par minute et par ecran ouvert, pour des registres qui ne
        bougent qu'au renommage d'une piece ou a l'ajout d'un appareil. Les
        trois evenements de registre le font oublier.

        Les ETATS, eux, ne sont jamais mis en cache : ils changent tout le
        temps, c'est le sujet meme de l'inventaire.
        """
        if self._registres is not None:
            return self._registres
        try:
            index = async_index(self.hass)
        except Exception:  # noqa: BLE001
            _LOGGER.warning(
                "Loggia scenarios : registres illisibles, l'inventaire sera vide",
                exc_info=True)
            # On ne retient PAS un echec : la lecture suivante reessaiera.
            return {}, []
        zones = {a.get("id"): a.get("name") for a in index.get("areas") or [] if a.get("id")}
        appareils = {d.get("id"): d.get("area") for d in index.get("devices") or [] if d.get("id")}
        registre: dict[str, dict[str, Any]] = {}
        for e in index.get("entities") or []:
            if not e.get("id"):
                continue
            zone = e.get("area") or appareils.get(e.get("device"))
            registre[e["id"]] = {"piece": zones.get(zone), "classe": e.get("device_class"),
                                 "categorie": e.get("category"), "cache": bool(e.get("hidden")),
                                 "appareil": e.get("device")}
        noms = sorted({z for z in zones.values() if z})
        self._registres = (registre, noms)
        return self._registres

    @callback
    def inventaire(self) -> dict[str, Any]:
        """Les entites pilotables, avec leur piece (celle de l'entite, sinon
        de son appareil), leur classe et leur etat. Une entite de
        configuration ou de diagnostic — la diode d'une borne — n'y est pas."""
        registre, noms_zones = self._lire_registres()
        entites: dict[str, dict[str, Any]] = {}
        for domaine in DOMAINES.values():
            for haid in self._ids(domaine):
                r = registre.get(haid) or {}
                if r.get("categorie") or r.get("cache"):
                    continue
                st = self.hass.states.get(haid)
                attrs = dict(getattr(st, "attributes", None) or {})
                entites[haid] = {"piece": r.get("piece"),
                                 "classe": r.get("classe") or attrs.get("device_class"),
                                 "etat": str(getattr(st, "state", "") or ""),
                                 "attrs": attrs,
                                 "nom": str(attrs.get("friendly_name") or haid)}
        return {"zones": noms_zones, "entites": entites}

    async def _velux(self) -> bool:
        """L'option velux des reglages de volets : les fenetres de toit se
        ferment avec eux (ouvrants.py)."""
        volets = await self.store.async_get_shared("loggia_volets", None)
        v = volets.get("velux") if isinstance(volets, dict) else None
        return bool(isinstance(v, dict) and v.get("actif"))

    async def _veilleuses(self) -> list[str]:
        nuit = await self.store.async_get_shared(CLE_NUIT, None)
        v = (nuit or {}).get("veilleuse") if isinstance(nuit, dict) else None
        lampes = (v or {}).get("lampes") if isinstance(v, dict) else None
        return [h for h in (lampes or []) if isinstance(h, str)]

    async def _alarme(self, maison: dict[str, Any]) -> str | None:
        """Le panneau : celui choisi dans Parametres, sinon celui du module
        presence, sinon le seul qu'il y a."""
        choix = await self.store.async_get_shared(CLE_ALARME, None)
        if isinstance(choix, dict):
            choix = choix.get("haid") or choix.get("id") or choix.get("main")
        if isinstance(choix, str) and choix.startswith("alarm_control_panel."):
            return choix
        presence = await self.store.async_get_shared(CLE_PRESENCE, None)
        entite = (((presence or {}).get("depart") or {}).get("alarme") or {}).get("entite") \
            if isinstance(presence, dict) else None
        if isinstance(entite, str) and entite.startswith("alarm_control_panel."):
            return entite
        for haid in sorted(maison.get("entites") or {}):
            if haid.startswith("alarm_control_panel."):
                return haid
        return None

    def _nuit(self) -> bool:
        return fait_nuit(self.hass.states.get("sun.sun"))

    async def _contexte(self) -> dict[str, Any]:
        maison = self.inventaire()
        maison["velux"] = await self._velux()
        maison["lumieres"] = self._lumieres(maison, await async_interrupteurs_declares(self.store))
        # Les ampoules sans courant en ce moment (ADR 0369) : `cibles`,
        # `capturer` et `ordres_etats` les ecartent.
        maison["hors_tension"] = hors_tension_dans(self.hass, await async_alimentations(self.store))
        return {"maison": maison, "veilleuses": await self._veilleuses(),
                "alarme": await self._alarme(maison), "nuit": self._nuit()}

    def _lumieres(self, maison: dict[str, Any], declares: set[str]) -> list[str]:
        """Les lumieres de la maison, par la definition commune a toutes les
        regles (lumieres_maison, audit du 19/10) : les `light.*` de
        l'inventaire - deja sans configuration ni cache -, plus les
        interrupteurs declares lumieres, qui ENTRENT dans l'inventaire pour
        que `cibles` lise leur etat et leur piece ; un groupe s'efface devant
        ses membres."""
        registre, _ = self._lire_registres()
        entites = maison["entites"]
        for haid in sorted(declares):
            r = registre.get(haid) or {}
            st = self.hass.states.get(haid)
            if haid in entites or st is None or r.get("categorie") or r.get("cache"):
                continue
            attrs = dict(getattr(st, "attributes", None) or {})
            entites[haid] = {"piece": r.get("piece"), "classe": r.get("classe") or attrs.get("device_class"),
                             "etat": str(getattr(st, "state", "") or ""), "attrs": attrs,
                             "nom": str(attrs.get("friendly_name") or haid)}
        attributs = {h: (e.get("attrs") or {}) for h, e in entites.items()
                     if h.startswith("light.") or h in declares}
        return lumieres_de_la_maison(attributs, registre, declares)

    def _resume(self, s: dict[str, Any], ctx: dict[str, Any]) -> tuple[str | None, list[dict[str, Any]]]:
        piece = piece_de(s, ctx["maison"])
        resume = []
        for a in s["actions"]:
            haids = cibles(a, ctx["maison"], piece, ctx["veilleuses"], ctx["alarme"], ctx["nuit"])
            resume.append({"famille": a["famille"], "geste": a["geste"], "portee": a.get("portee") or "maison",
                           "piece": a.get("piece") or (piece if (a.get("portee") == "piece") else None),
                           "valeur": a.get("valeur"), "si": a.get("si"), "n": len(haids)})
        if s.get("etats"):
            # La maison telle qu'elle etait (etape 8) : combien d'appareils il ferait bouger maintenant.
            n = sum(len(lot) for _, _, lot, _ in ordres_etats(s["etats"], ctx["maison"]))
            resume.append({"famille": "etat", "geste": "appliquer", "portee": "piece" if s.get("piece") else "maison",
                           "piece": s.get("piece"), "valeur": None, "si": None, "n": n})
        return piece, resume

    # ── Lancer ──────────────────────────────────────────────────────────────
    async def async_lancer(self, ident: str, user_id: str | None = None,
                           controle: Any = None) -> dict[str, Any] | None:
        """Lance un scenario. Rend ce qui est parti, ou None s'il n'existe pas.

        `controle` : le test `(entity_id) -> bool` des permissions du compte qui
        lance (`controle_de`), ou None quand tout lui est permis. Le composant
        appelle les services LUI-MEME, sans passer par la verification que Home
        Assistant applique a un appel direct du client : sans ce filtre, un
        compte restreint a certaines entites pilotait les autres par un
        scenario (audit 18/09). Une cible refusee est ecartee et comptee, pas
        le scenario entier.
        """
        cfg = await self.async_config()
        s = next((x for x in effectifs(cfg) if x["id"] == ident), None)
        if s is None:
            return None
        ctx = Context(user_id=user_id) if user_id else Context()
        nom = s.get("nom") or s["id"]
        fait: list[dict[str, Any]] = []
        touchees: list[str] = []
        refusees: list[str] = []
        eau_retenue: list[str] = []
        vises: dict[str, dict[str, Any]] = {}
        erreurs = 0
        if s.get("lien"):
            lien = s["lien"]
            domaine = lien.split(".", 1)[0]
            if controle is not None and not controle(lien):
                refusees.append(lien)
                fait.append({"famille": "lien", "geste": domaine, "n": 0})
                self._derniers[s["id"]] = time.time()
                await self._noter_lancement(s, nom, touchees, refusees, fait, erreurs)
                return {"id": s["id"], "fait": fait, "n": 0, "refusees": len(refusees), "erreurs": 0}
            try:
                await self.hass.services.async_call(domaine, "turn_on", {"entity_id": [lien]},
                                                    blocking=False, context=ctx)
                fait.append({"famille": "lien", "geste": domaine, "n": 1})
                touchees.append(lien)
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Loggia scenarios : %s a echoue", lien)
                erreurs += 1
        else:
            c = await self._contexte()
            piece = piece_de(s, c["maison"])

            async def executer(domaine: str, service: str, cibles_: list[str], data: dict[str, Any]) -> int:
                """Un ordre, d'une action ou de l'etat retenu (etape 8) ; rend le nombre d'entites touchees."""
                nonlocal erreurs
                # Un scenario ne ROUVRE jamais l'eau (passe bis 2 de l'etape 3 IoT ; ADR 0217) : la prise designee, une
                # vanne d'eau, sont retenues et comptees au journal ; le reste de l'ordre part.
                eau = await self.regles.eau_retenue(service, cibles_, data) if self.regles is not None else []
                if eau:
                    eau_retenue.extend(eau)
                    cibles_ = [h for h in cibles_ if h not in eau]
                    if not cibles_:
                        return 0
                charge: dict[str, Any] = {"entity_id": list(cibles_)}
                charge.update(data)
                # Un ordre de fondu a SON contexte, enfant de celui du lancement et au nom du meme compte : seul
                # lui est annonce au carnet (ADR 0304). Partage, il faisait avaler un autre ordre du scenario -
                # « allumer le salon a 20 % » apres « eteindre en 10 s » (contre-relecture du 31/10).
                contexte_ordre = ctx
                if domaine == "light" and data.get("transition"):
                    contexte_ordre = Context(user_id=user_id, parent_id=ctx.id) if user_id else Context(parent_id=ctx.id)
                    self._annoncer_fondu(cibles_, data["transition"], service == "turn_off", user_id, contexte_ordre.id)
                try:
                    await self.hass.services.async_call(domaine, service, charge,
                                                        blocking=False, context=contexte_ordre)
                except Exception:  # noqa: BLE001
                    _LOGGER.exception("Loggia scenarios : %s.%s a echoue", domaine, service)
                    erreurs += 1
                    return 0
                touchees.extend(cibles_)
                # Ce que l'ordre laisse derriere lui, appareil par appareil (C30) : « toujours en place » le relira.
                vise = vise_de(domaine, service, data)
                if vise is not None:
                    vises.update({h: dict(vise) for h in cibles_})
                return len(cibles_)

            if s.get("etats"):
                # La maison telle qu'elle etait (06/11, etape 8) : appareil par appareil, ce qui differe de l'etat
                # retenu ; les permissions du compte filtrent chaque ordre, comme celles d'une action.
                n = 0
                for domaine, service, cibles_, data in ordres_etats(s["etats"], c["maison"]):
                    cibles_, ecartees = filtrer_autorisees(cibles_, controle)
                    refusees.extend(ecartees)
                    if cibles_:
                        n += await executer(domaine, service, cibles_, data)
                fait.append({"famille": "etat", "geste": "appliquer", "n": n, "piece": s.get("piece")})
            for a in ([] if s.get("etats") else s["actions"]):
                haids = cibles(a, c["maison"], piece, c["veilleuses"], c["alarme"], c["nuit"])
                haids, ecartees = filtrer_autorisees(haids, controle)
                refusees.extend(ecartees)
                n = 0
                for domaine, service, cibles_, data in ordres(a, haids, c["maison"]):
                    n += await executer(domaine, service, cibles_, data)
                fait.append({"famille": a["famille"], "geste": a["geste"], "n": n,
                             "piece": a.get("piece") or (piece if a.get("portee") == "piece" else None)})
        self._derniers[s["id"]] = time.time()
        if not s.get("lien"):
            await self._retenir(s["id"], vises)
        await self._noter_lancement(s, nom, touchees, refusees, fait, erreurs, eau_retenue)
        # `erreurs` : des commandes que Home Assistant a refusees — l'ecran doit
        # le dire au lieu de feindre un succes (audit 18/09).
        return {"id": s["id"], "fait": fait, "n": len(touchees), "refusees": len(refusees), "erreurs": erreurs}

    async def _retenir(self, ident: str, vises: dict[str, dict[str, Any]]) -> None:
        """Garde, pour ce scenario, l'heure du lancement et ce qu'il a laisse derriere lui (lot F, ADR 0408, C30). Le
        magasin le porte, pas la memoire : « toujours en place » et le dernier lancement survivent a un redemarrage, et
        tous les ecrans voient pareil. Un echec ne retient jamais le lancement."""
        maintenant = time.time()
        gardes = dict(sorted(vises.items())[:MAX_VISES])

        def changer(brut: Any) -> dict[str, Any]:
            lus = lancements_lus(brut)
            lus[ident] = {"ts": maintenant, "vise": gardes}
            return lancements_lus(lus)

        try:
            await self.store.async_modifier_shared(CLE_LANCEMENTS, changer)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia scenarios : lancement non retenu", exc_info=True)

    async def _oublier(self, idents, supprime: bool = False) -> None:
        """Un scenario modifie n'a plus de lancement a relire : ce qu'il visait n'est plus ce qu'il dit. Sa date reste
        (c'est son dernier lancement) ; supprime, il ne laisse rien."""
        idents = {i for i in idents if isinstance(i, str)}
        if not idents:
            return

        def changer(brut: Any) -> dict[str, Any]:
            lus = lancements_lus(brut)
            if supprime:
                return {i: e for i, e in lus.items() if i not in idents}
            return {i: ({"ts": e["ts"], "vise": {}} if i in idents else e) for i, e in lus.items()}

        try:
            await self.store.async_modifier_shared(CLE_LANCEMENTS, changer)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia scenarios : lancement non oublie", exc_info=True)

    async def async_stopper(self, ident: str, user_id: str | None = None,
                            controle: Any = None) -> dict[str, Any] | None:
        """Arrete le script qu'un scenario lie lance, s'il tourne (lot F, ADR 0408, C29). Rend ce qui s'est passe, ou
        None si ce scenario n'existe pas ou n'est pas lie a un script.

        Meme main et memes droits qu'un lancement : l'arret part avec le compte, et un script que ses permissions
        ne lui laissent pas piloter n'est pas arrete. Un script qui ne tourne pas n'a rien a arreter : `arrete`
        est faux, sans erreur - l'ecran se relit."""
        cfg = await self.async_config()
        s = next((x for x in effectifs(cfg) if x["id"] == ident), None)
        lien = s.get("lien") if s else None
        if not isinstance(lien, str) or not lien.startswith("script."):
            return None
        st = self.hass.states.get(lien)
        if not script_en_cours(getattr(st, "state", None), getattr(st, "attributes", None)):
            return {"id": ident, "arrete": False, "refusees": 0}
        if controle is not None and not controle(lien):
            return {"id": ident, "arrete": False, "refusees": 1}
        ctx = Context(user_id=user_id) if user_id else Context()
        try:
            await self.hass.services.async_call("script", "turn_off", {"entity_id": [lien]}, blocking=False, context=ctx)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia scenarios : %s n'a pas pu etre arrete", lien)
            return {"id": ident, "arrete": False, "refusees": 0, "erreurs": 1}
        if self.regles is not None:
            try:
                await self.regles.noter(MODULE, ident, s.get("nom") or ident, cibles=[lien], motif="arret")
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia scenarios : journal indisponible")
        return {"id": ident, "arrete": True, "refusees": 0}

    def _annoncer_fondu(self, haids: list[str], duree: Any, eteindre: bool, user_id: str | None,
                        origine: Any = None) -> None:
        """Le carnet des lumieres apprend le fondu AVANT l'ordre (ADR 0304) : ses
        paliers ne rempliront pas le journal. Sans carnet - le module absent ou en
        panne -, le scenario part quand meme."""
        donnees = getattr(self.hass, "data", None)
        carnet = (donnees.get(DOMAIN) or {}).get("lumieres") if isinstance(donnees, dict) else None
        annoncer = getattr(carnet, "annoncer_fondu", None)
        if annoncer is None:
            return
        try:
            annoncer(list(haids), duree, eteindre, user_id, origine)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia scenarios : fondu non annonce au carnet", exc_info=True)

    async def _noter_lancement(self, s, nom, touchees, refusees, fait, erreurs=0, eau=()) -> None:
        if self.regles is None:
            return
        # Des parties, une par famille : « lumieres 3 · volets 2 », que l'ecran
        # traduit gabarit par gabarit (ADR 0070).
        detail: list = [(f["famille"] + " {n}", {"n": f["n"]}) for f in fait]
        if eau:
            detail.append(REFUS_EAU)
        if refusees:
            detail.append(("{n} cible(s) refusee(s) par les permissions du compte", {"n": len(refusees)}))
        if erreurs:
            detail.append(("{n} commande(s) refusee(s) par Home Assistant", {"n": erreurs}))
        try:
            await self.regles.noter(MODULE, s["id"], nom, cibles=touchees,
                                    motif="lie" if s.get("lien") else "compose", detail=detail)
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia scenarios : journal indisponible")

    # ── Ce que l'interface lit et ecrit ─────────────────────────────────────
    async def async_config(self) -> dict[str, Any]:
        return lire_config(await self.store.async_get_shared(CLE, None))

    async def async_migrer(self) -> dict[str, Any]:
        # Sous le meme verrou que ranger et enregistrer (audit du 03/10) : la
        # reprise tourne au demarrage, quand un ecran deja ouvert peut ranger.
        # Lu avant elle et ecrit apres, un rangement remettait `migre` a faux
        # et perdait les scenarios repris jusqu'au demarrage suivant.
        async with self._verrou_config():
            cfg = await self.async_config()
            if cfg.get("migre"):
                return cfg
            anciennes = await self.store.async_get_shared(CLE_ANCIENNE, None)

            # Relecture du lot 15 : la reprise repart de ce que le magasin
            # tient SOUS son verrou. Le verrou du module ne voit que ses
            # propres gestes : un import parti au demarrage par
            # `loggia/config/set` etait recouvert par la copie lue avant lui.
            # Deja reprise (un import en apporte une) : la valeur reste telle.
            def changer(brut: Any) -> Any:
                lu = lire_config(brut)
                return brut if lu["migre"] else migrer_quickscenes(lu, anciennes)

            return lire_config(await self.store.async_modifier_shared(CLE, changer))

    def _dernier(self, s: dict[str, Any], lancements: dict[str, dict[str, Any]] | None = None) -> float | None:
        """Le dernier lancement : la memoire, ce que le magasin a retenu (il survit a un redemarrage), et pour un scenario
        lie la date que son entite garde - l'etat d'une scene, `last_triggered` d'un script (lot F, ADR 0408, C29)."""
        fois = [self._derniers.get(s["id"]), ((lancements or {}).get(s["id"]) or {}).get("ts")]
        if s.get("lien"):
            st = self.hass.states.get(s["lien"])
            if s["lien"].startswith("script."):
                fois.append(_epoch((getattr(st, "attributes", None) or {}).get("last_triggered")))
            else:
                fois.append(_epoch(getattr(st, "state", None)))
        fois = [f for f in fois if f]
        return max(fois) if fois else None

    def _lumieres_de_scene(self, haid: str, registre: dict[str, dict[str, Any]], lampes: list[str]) -> list[str]:
        """Les lumieres qu'une scene regle (lot F, ADR 0408, C30), par ce qu'elle publie et jamais par son nom : les
        entites qu'elle declare (`entity_id`, un groupe de lumieres developpe en ses membres), sinon celles du meme
        APPAREIL du registre, sinon celles de sa ZONE."""
        attrs = getattr(self.hass.states.get(haid), "attributes", None) or {}
        declarees = attrs.get("entity_id")
        trouvees: set[str] = set()
        for h in declarees if isinstance(declarees, (list, tuple)) else ():
            if not isinstance(h, str) or not h.startswith("light."):
                continue
            membres = (getattr(self.hass.states.get(h), "attributes", None) or {}).get("entity_id")
            if isinstance(membres, (list, tuple)) and membres:
                trouvees.update(m for m in membres if isinstance(m, str) and m.startswith("light."))
            else:
                trouvees.add(h)
        if trouvees:
            return sorted(trouvees)
        r = registre.get(haid) or {}
        if r.get("appareil"):
            memes = [h for h in lampes if (registre.get(h) or {}).get("appareil") == r["appareil"]]
            if memes:
                return memes
        if r.get("piece"):
            return [h for h in lampes if (registre.get(h) or {}).get("piece") == r["piece"]]
        return []

    def _scenes_connues(self, registre: dict[str, dict[str, Any]], lampes: list[str]) -> dict[str, tuple]:
        """Pour chaque scene de la maison : sa derniere activation, ses lumieres, ses attributs - d'une seule passe,
        pour qu'une centaine de scenes ne coute pas une centaine de relectures."""
        infos = {}
        for haid in self._ids("scene"):
            st = self.hass.states.get(haid)
            infos[haid] = (_epoch(getattr(st, "state", None)), set(self._lumieres_de_scene(haid, registre, lampes)),
                           dict(getattr(st, "attributes", None) or {}))
        return infos

    def _scene_est_active(self, haid: str, infos: dict[str, tuple]) -> bool:
        activation, lampes, attrs = infos.get(haid) or (None, set(), {})
        lumieres = {h: _epoch(getattr(self.hass.states.get(h), "last_updated", None)) for h in lampes}
        autres = [(a, l) for h, (a, l, _) in infos.items() if h != haid and a is not None]
        return scene_active(attrs, activation, lumieres, autres)

    def _etats_de(self, haids) -> dict[str, tuple[Any, Any]]:
        """`{haid: (etat, attributs)}` des appareils demandes, tels que Home Assistant les tient."""
        out = {}
        for h in haids:
            st = self.hass.states.get(h)
            if st is not None:
                out[h] = (getattr(st, "state", None), getattr(st, "attributes", None))
        return out

    async def async_etat(self) -> dict[str, Any]:
        cfg = await self.async_config()
        c = await self._contexte()
        maison = c["maison"]
        liens = []
        for domaine in ("scene", "script"):
            for haid in sorted(self._ids(domaine)):
                st = self.hass.states.get(haid)
                nom = (getattr(st, "attributes", None) or {}).get("friendly_name")
                liens.append({"haid": haid, "nom": str(nom or haid.split(".", 1)[-1].replace("_", " "))})
        pris = {s["lien"] for s in effectifs(cfg) if s.get("lien")}
        # Ce que chaque lancement a laisse derriere lui, et les scenes de la maison : de quoi dire « toujours en place »
        # (lot F, ADR 0408, C30). Les scenes ne se lisent que si un scenario en lie une.
        lancements = lancements_lus(await self.store.async_get_shared(CLE_LANCEMENTS, None))
        scenes = (self._scenes_connues(self._lire_registres()[0], maison.get("lumieres") or [])
                  if any(str(x).startswith("scene.") for x in pris) else {})
        maintenant = time.time()
        scenarios = []
        for s in effectifs(cfg):
            piece, resume = self._resume(s, c)
            suggestion = None
            if s["integre"] and not s.get("lien"):
                base = next(b for b in INTEGRES if b["id"] == s["id"])
                meilleur, score = None, 0
                for lien in liens:
                    if lien["haid"] in pris:
                        continue
                    sc = score_integre(base, lien["haid"].split(".", 1)[-1], lien["nom"])
                    if sc > score:
                        meilleur, score = lien["haid"], sc
                suggestion = meilleur
            lien = s.get("lien") or ""
            st_lien = self.hass.states.get(lien) if lien else None
            en_cours = (script_en_cours(getattr(st_lien, "state", None), getattr(st_lien, "attributes", None))
                        if lien.startswith("script.") else 0)
            if lien.startswith("scene."):
                en_place = self._scene_est_active(lien, scenes)
            elif lien:
                en_place = False
            else:
                rec = lancements.get(s["id"])
                en_place = toujours_en_place(rec, self._etats_de((rec or {}).get("vise") or ()), maintenant,
                                             [e for i, e in lancements.items() if i != s["id"]])
            scenarios.append({**{k: v for k, v in s.items() if k != "piece_auto"},
                              "piece_effective": piece, "resume": resume,
                              "dernier": self._dernier(s, lancements), "suggestion": suggestion,
                              "lien_absent": bool(s.get("lien")) and st_lien is None,
                              # C29 : un script lie qui tourne (combien de fois) et qu'on peut arreter ; injoignable, il se grise.
                              "en_cours": en_cours, "arretable": en_cours > 0,
                              "lien_indispo": st_lien is not None and str(getattr(st_lien, "state", "")).lower() == "unavailable",
                              # C30 : la maison est encore comme ce scenario l'a laissee.
                              "en_place": bool(en_place)})
        journal = []
        if self.regles is not None:
            try:
                journal = await self.regles.journal(limite=40, module=MODULE)
            except Exception:  # noqa: BLE001
                journal = []
        # Ce que les lampes savent faire d'un fondu et d'un blanc, par portee
        # (ADR 0304) : la fiche n'offre ces puces qu'ou une lampe visee le sait.
        lampes = maison.get("lumieres") or []
        entites = maison.get("entites") or {}
        def dans(portee: str, piece: str | None = None) -> list[str]:
            return [h for h in lampes if dans_la_portee(entites.get(h) or {}, portee, piece)]

        capacites = {"maison": capacites_lumieres(maison, lampes), "vie": capacites_lumieres(maison, dans("vie")),
                     "pieces": {z: capacites_lumieres(maison, dans("piece", z)) for z in maison["zones"]}}
        # `instantane` (etape 8) : ce composant sait retenir la maison telle qu'elle est - l'ecran n'offre le bouton
        # qu'a ce signe ; un composant d'avant ne garderait pas l'etat, et le scenario partirait vide.
        return {"scenarios": scenarios, "liens": liens, "pieces": maison["zones"],
                "alarme": c["alarme"], "journal": journal, "lampes": capacites, "instantane": True}

    async def async_capturer(self, familles: Any = FAMILLES_ETAT, portee: str = "maison",
                             piece: str | None = None) -> dict[str, Any]:
        """L'etat des lumieres et des volets maintenant (06/11, etape 8), pour la fiche : elle le montre, puis
        l'envoie avec le scenario, et `valider_etats` le relit. Rien n'est ecrit ici."""
        familles = tuple(f for f in (familles or ()) if f in FAMILLES_ETAT)
        if portee not in ("maison", "piece"):
            raise ValueError(f"portee inconnue : {portee!r}")
        c = await self._contexte()
        return {"etats": capturer(c["maison"], c["veilleuses"], familles, portee, piece)}

    def _verrou_config(self) -> asyncio.Lock:
        """Un seul « lire, changer, ecrire » a la fois sur `loggia_scenarios`
        (audit du 03/10).

        Ranger est ouvert a tout compte depuis `async_ordonner`. Un compte
        ordinaire qui rangeait pendant qu'un administrateur ajoutait un
        scenario lisait la configuration d'avant l'ajout, attendait le verrou
        du magasin, puis l'ecrivait : le scenario ajoute disparaissait sans un
        mot. Le verrou du magasin ne couvrait que l'ecriture ; celui-ci couvrait
        la lecture avec, mais pour les seuls gestes du module : un import par
        `loggia/config/set` passait a cote. Depuis la relecture du lot 15,
        `async_modifier_shared` lit, change et ecrit sous le verrou du
        magasin ; celui-ci ne fait plus que garder les gestes du module en
        file. Toujours pris AVANT celui du magasin, jamais dans un `changer` :
        `asyncio.Lock` n'est pas reentrant. Pose a la demande : les tests
        batissent l'objet sans `__init__`."""
        return self.__dict__.setdefault("_verrou", asyncio.Lock())

    async def async_enregistrer(self, patch: dict[str, Any]) -> dict[str, Any]:
        """Quatre gestes, dans cet ordre : enregistrer un scenario (le sien ou
        ce qu'on change a l'un de Loggia), en supprimer un personnel,
        remettre d'origine un scenario de Loggia, choisir l'ordre. Par
        `loggia/scenarios/config`, reservee aux administrateurs."""
        async with self._verrou_config():
            config = await self._enregistrer(patch)
        if isinstance(patch, dict):
            # Un scenario modifie, remis d'origine ou supprime n'est plus celui qu'on avait lance (C30).
            enregistre = patch.get("enregistrer")
            await self._oublier([patch.get("supprimer")], supprime=True)
            await self._oublier([patch.get("reinitialiser"), enregistre.get("id") if isinstance(enregistre, dict) else None])
        return config

    async def async_ordonner(self, ordre: Any) -> dict[str, Any]:
        """Choisir l'ordre, et RIEN d'autre (audit du 03/10).

        Ranger les scenarios est de l'agencement (ADR 0125) : ouvert a tout
        compte par `loggia/scenarios/ordre`, quand creer, modifier ou
        supprimer restent aux administrateurs. D'ou une porte a part plutot
        qu'un droit de plus sur `async_enregistrer` : n'y passent que des
        identifiants que la maison connait deja, chacun une fois — ni un
        scenario, ni une chaine choisie par le client. Un inconnu fait tout
        refuser en se nommant (`ScenariosInconnusError`) : l'ecran dit ce qui
        n'a pas pris, au lieu d'un ordre ecrit a moitie. `async_enregistrer`,
        lui, l'ecarte en silence."""
        if not isinstance(ordre, list) or not all(isinstance(x, str) for x in ordre):
            raise ValueError("ordre illisible")
        if len(set(ordre)) != len(ordre):
            raise ValueError("ordre illisible : un scenario y figure deux fois")

        # Juge et ecrit sous le verrou du MAGASIN (relecture du lot 15) :
        # celui des scenarios ne voit pas `loggia/config/set`, et un import ou
        # une remise a zero partis pendant le rangement etaient recouverts par
        # la copie lue avant eux. Un inconnu leve ici : rien n'est ecrit.
        def changer(brut: Any) -> dict[str, Any]:
            cfg = lire_config(brut)
            connus = {s["id"] for s in effectifs(cfg)}
            inconnus = [x for x in ordre if x not in connus]
            if inconnus:
                raise ScenariosInconnusError(inconnus)
            cfg["ordre"] = list(ordre)
            return cfg

        async with self._verrou_config():
            return await self.store.async_modifier_shared(CLE, changer)

    async def _enregistrer(self, patch: dict[str, Any]) -> dict[str, Any]:
        # Lire, changer, ecrire d'un seul tenant, sous le verrou du magasin
        # (relecture du lot 15, voir `async_ordonner`). Ce que `_appliquer`
        # leve n'ecrit rien.
        return await self.store.async_modifier_shared(
            CLE, lambda brut: self._appliquer(lire_config(brut), patch))

    def _appliquer(self, cfg: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
        """Les quatre gestes de `async_enregistrer` sur `cfg`. SYNCHRONE :
        `async_modifier_shared` refuse une coroutine."""
        if not isinstance(patch, dict):
            raise ValueError("patch illisible")
        if "enregistrer" in patch:
            s = valider_scenario(patch["enregistrer"])
            ident = s.get("id")
            if ident in IDS_INTEGRES:
                ancien = cfg["integres"].get(ident) or {}
                neuf = {**ancien, **{k: v for k, v in s.items() if k != "id"}}
                # Des actions remises a None = les actions d'origine.
                if neuf.get("actions") is None:
                    neuf.pop("actions", None)
                cfg["integres"][ident] = neuf
            else:
                persos = cfg["persos"]
                existant = next((p for p in persos if p["id"] == ident), None) if ident else None
                if existant is None:
                    if len(persos) >= MAX_SCENARIOS:
                        # Meme forme que les actions (audit du 03/10).
                        raise RefusNomme("trop_de_scenarios", "trop de scenarios personnels, au plus",
                                         MAX_SCENARIOS)
                    base = "perso_" + slug(s.get("nom") or "scenario")
                    ident, n = base, 2
                    pris = {p["id"] for p in persos}
                    while ident in pris or ident in IDS_INTEGRES:
                        ident, n = f"{base}_{n}", n + 1
                    neuf = {"id": ident, "nom": s.get("nom") or ident, "icone": s.get("icone") or "sparkles",
                            "teinte": s.get("teinte") or "accent", "lien": s.get("lien"),
                            "piece": s.get("piece"), "actions": s.get("actions") or [], "etats": s.get("etats"),
                            "masque": bool(s.get("masque")), "accueil": bool(s.get("accueil", True))}
                    persos.append(neuf)
                else:
                    existant.update({k: v for k, v in s.items() if k != "id"})
                    if existant.get("actions") is None:
                        existant["actions"] = []
        if "supprimer" in patch:
            ident = str(patch["supprimer"])
            if ident in IDS_INTEGRES:
                raise ValueError("un scenario de Loggia se masque, il ne se supprime pas")
            cfg["persos"] = [p for p in cfg["persos"] if p["id"] != ident]
            cfg["ordre"] = [x for x in cfg["ordre"] if x != ident]
        if "reinitialiser" in patch:
            cfg["integres"].pop(str(patch["reinitialiser"]), None)
        if "ordre" in patch:
            ordre = patch["ordre"]
            if not isinstance(ordre, list):
                raise ValueError("ordre illisible")
            connus = {s["id"] for s in effectifs(cfg)}
            cfg["ordre"] = [x for x in ordre if isinstance(x, str) and x in connus]
        return cfg

    @callback
    def async_arreter(self) -> None:
        """Les trois abonnements aux registres ; aucune minuterie."""
        for defaire in list(self._defait):
            try:
                defaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia scenarios : desabonnement sans effet")
        self._defait = ()
