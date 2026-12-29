"""Quatre veilles : l'air, les piles, le tarif, les consommables.

Pourquoi ce module existe
─────────────────────────
Quatre surveillances de meme forme — une valeur, un seuil, une alerte — que
chaque installation reecrit separement.

  Le CO2. Au-dela de 1000 a 1200 ppm on dort mal et on pense moins bien.
  Personne ne consulte un capteur de CO2 ; il faut qu'il vienne le dire.

  Les piles. Un detecteur d'ouverture a plat ne previent pas qu'il est a plat :
  il se tait, et on croit la porte fermee. C'est la panne la plus silencieuse
  d'une installation domotique.

  Les heures creuses. Le lave-vaisselle attend souvent qu'on y pense.

  Les consommables (ADR 0006). Le filtre d'un aspirateur, la brosse d'un
  robot, le reservoir d'un distributeur : Home Assistant n'a pas de classe
  pour eux, et un nom (« filter », « brush ») ne prouve rien. On ne devine
  donc pas : l'utilisateur DESIGNE ses capteurs une fois, et la veille les
  lit comme des piles — en dessous du seuil, dans l'unite du capteur (le
  plus souvent un pourcentage restant), une seule alerte.

Le service de notification n'est PAS redemande : c'est celui deja choisi dans
Parametres > Alertes. Faire choisir son telephone deux fois serait une facon
de dire qu'on n'a pas regarde ce qui existait.

Ne pas crier deux fois
──────────────────────
Une alerte qui se repete toutes les trente secondes est pire que pas d'alerte :
on l'apprend par coeur et on cesse de la lire. Chaque veille note ce qu'elle a
signale et se tait jusqu'a ce que la valeur redevienne franchement bonne — pas
seulement bonne d'un cheveu, sinon un capteur qui oscille autour du seuil
sonnerait toute la journee.

Audit des capteurs du 19/10 (ADR 0250)
──────────────────────────────────────
  * « Observer sans agir » vaut pour les veilles : la ventilation, les prises
    des heures creuses et le telephone se simulent, comme ailleurs (ADR 0004).
    La surete, elle, n'en fait pas partie : elle agit toujours (alertes.py).
  * Une valeur muette (`unavailable`, `unknown`) ne rearme JAMAIS une alerte :
    seule une vraie valeur, revenue au-dela de l'hysterese, le fait.
  * Ce qui a ete signale vit dans son fichier du magasin
    (`loggia_veilles_etat`), comme le carnet des robots : un redemarrage ne
    re-notifie plus chaque pile basse.
  * Les piles suivent la regle de l'ecran (`pilesDeLaMaison`, piles.js) : le
    seuil compris, les binaires `battery` allumes, ni les telephones ni les
    batteries rechargeables ; un premier passage au demarrage complet.
  * Les veilles se reabonnent quand Home Assistant a fini de demarrer et quand
    le registre des entites change : un capteur apparu apres le demarrage est
    suivi.

Le monoxyde de carbone chiffre (ADR 0251, lot 3 ; decision du 19/10 :
« Telephone, sans reaction »)
──────────────────────────────────────────────────────────────────────
  Un capteur de classe `carbon_monoxide` en ppm (ou en mg/m3, ug/m3, ppb,
  ramenes au ppm : G1-D6, ADR 0300), sur un appareil physique, au-
  dela du palier Danger de la table de l'ecran (SEUIL_CO) : UNE notification,
  par le canal critique — elle passe les heures calmes, comme la surete —,
  jusqu'a son retour franchement sous le seuil. La maison ne reagit pas : ni
  lumieres, ni volets (alertes.py, qui garde les binaires, n'en sait rien).
  Toujours suivi, sans reglage ; la categorie « co » decochee dans
  Parametres > Alertes le tait. « Observer sans agir » le simule.

Le rappel de collecte (chantier G2, S2 ; ADR 0301)
──────────────────────────────────────────────────
  La veille au soir, a l'heure reglee (19:00), « Demain : Verre, Recyclables »
  part aux personnes a la maison, avec un bouton « C'est sorti ». Le calendrier
  ou les capteurs se trouvent seuls (collecte.py) ; un choix dans Parametres
  ne fait que corriger. Ce qui a ete dit et ce qui est sorti vivent dans la
  partie COMMUNE du magasin (`loggia_collecte`) : jamais deux fois, meme apres
  un redemarrage, et le bandeau se tait sur tous les ecrans. Un demarrage plus
  de trois heures apres l'heure saute le rappel. Eteint par defaut ;
  « Observer sans agir » le simule.

L'entretien du poele (01/11, ADR 0308)
──────────────────────────────────────
  Un poele a granules compte les heures de fonctionnement qui le separent de
  son entretien (`ore_prox_manut` d'un MCZ, reconnu a son identifiant stable :
  chauffage_familles.CAPTEURS_POELE). Sous SEUIL_ENTRETIEN, la cle
  `entretien:<capteur>` rejoint ce qui a ete signale, et l'Accueil la montre
  dans le rail : « Entretien du poele dans 38 h ». Rien ne part au telephone —
  aucune veille d'usure n'y part sans qu'on l'allume (piles, consommables) —,
  rien ne se commande : sans reglage, toujours suivi. Le poele envoie parfois
  un 0 d'un instant entre deux vraies valeurs (releve sur dix jours) : la cle
  ne se pose qu'au DEUXIEME passage horaire de suite sous le seuil.

La fraicheur des mesures (01/11, ADR 0311)
──────────────────────────────────────────
  Une mesure physique sans releve depuis six heures (une plante : vingt-quatre)
  est figee. Le serveur seul peut le dire : il lit `last_reported`, que l'ecran
  ne recoit pas (fraicheur.py). L'etat des veilles le porte (`figees`), calcule
  a chaque lecture : rien a garder, rien au telephone, aucun point d'attention.

La sauvegarde ratee (21/11, ADR 0384 ; amende l'ADR 0314)
─────────────────────────────────────────────────────────
  La vue Systeme dit deja qu'une sauvegarde automatique a echoue (ADR 0314) ;
  personne ne l'ouvre le matin. Chaque heure, la veille lit les capteurs de la
  plateforme `backup` PAR LE REGISTRE, a leur cle de traduction, jamais a leur
  nom, et applique la regle de l'ecran (`etatSauvegarde`, systemecalc.js) pour
  l'echec seulement : le gestionnaire est au repos et la derniere tentative est
  plus recente que la derniere reussite (ou rien n'a jamais reussi). UNE fois,
  aux ADMINISTRATEURS — eux seuls peuvent y remedier. La cle
  `sauvegarde:<tentative>` se rearme quand une reussite plus recente arrive.
  Pas de « retard » : l'ecran le dit, le telephone se tait. Sans reglage,
  toujours suivie ; « Observer sans agir » le simule.

La fuite lente de nuit (21/11, ADR 0384)
────────────────────────────────────────
  Le compteur d'eau est celui du tableau Energie de Home Assistant. Une fuite
  fait avancer le compteur TOUTE la nuit ; un robinet, une chasse d'eau, un
  lave-linge n'y suffisent pas. Vers cinq heures (au demarrage, entre 05:00 et
  08:00), la veille relit l'historique du compteur de 01:00 a 05:00 et ne dit
  « une fuite ? » que s'il a AVANCE dans chacune des quatre heures
  (`fuite_nocturne`). Un compteur remis a zero, un releve par jour, trop peu de
  points : pas de verdict. UNE fois par nuit, aux personnes a la maison ; la cle
  `fuite:<compteur>` s'en va apres une nuit sans fuite. Rien ne se ferme tout
  seul : aucune vanne n'est commandee.

A qui (ADR 0301) : les veilles ordinaires et la collecte vont aux personnes a
la maison ; le monoxyde, a tout le monde ; la sauvegarde ratee, aux
administrateurs (`regles.prevenir`, `pour=`).
"""
from __future__ import annotations

import logging
import math
import time
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback

from . import collecte, compresseur, disjoncteur, fraicheur, onduleur, pompe, surveillance
from .chauffage_familles import capteur_poele
from .nombres import lu
from .prises_calcul import watts
from .regles import demarrer, entites_propres, est_entite, etiquette, niveau
from .textes import langue_serveur, traduire
from .unites import depuis_celsius, unite_co, unite_temperature, vers_celsius, vers_ppm_co
from .veilles_appareils import PREFIXES_APPAREILS, VeillesAppareils

if TYPE_CHECKING:  # l'annotation seule — les tests chargent ce module hors paquet
    from .store import LoggiaStore

_LOGGER = logging.getLogger(__name__)

CLE = "loggia_veilles"
CLE_ALERTES = "loggia_alertes"
# Ce qui a ete signale, dans son fichier (audit du 19/10, M2) : ce n'est pas
# une configuration — rien a synchroniser entre appareils, rien a recharger.
CLE_ETAT = "loggia_veilles_etat"
VERSION_ETAT = 1
# Un plafond, pas un reglage : une maison n'a pas mille piles basses.
MAX_SIGNALES = 1000
PREFIXES_SIGNALES = ("co2:", "bat:", "conso:", "co:", "entretien:", "sauvegarde:", "sauvegarde-lieu:", "fuite:", "chaleur:", "froid:", "coupure:", "onduleur:", "pompe:", "niveau:", "compresseur-repos:", "compresseur-marche:") + PREFIXES_APPAREILS
# Le registre change par rafales (une integration qui charge cent entites) :
# on se reabonne une fois, un peu apres la premiere (audit du 19/10, M4). Le
# delai laisse aussi a l'entite neuve le temps d'ecrire son premier etat.
DELAI_REGISTRE = 5.0

MUETS = {"unavailable", "unknown", "none", ""}

# La marge de retour au calme, en proportion du seuil. Un capteur de CO2
# oscille de quelques dizaines de ppm : sans elle, il sonnerait a chaque
# souffle.
HYSTERESE = 0.90

# Ce qui part au telephone (05/10) : des constantes, jamais un litteral glisse
# dans un appel. Chaque gabarit est une cle de textes_catalogue.py, recopiee
# par scripts/textes_serveur.mjs (CLES_TELEPHONE) : retouche ici sans sa cle,
# la veille partait en francais chez un Allemand —
# tests/python/test_lot16_alertes_traduites.py le dit. Les accents absents
# (« aerer », « pile a ») SONT la cle des sept catalogues : les corriger la
# renomme partout, polonais compris.
MSG_CO2 = "{nom} : {v} ppm, il faut aerer"
MSG_PILE = "{nom} : pile a {v} %"
# Une pile binaire (`binary_sensor` de classe `battery`) : `on` veut dire
# faible, sans chiffre (audit du 19/10, M3).
MSG_PILE_FAIBLE = "{nom} : pile faible"
MSG_CONSO = "{nom} : {reste} restant, a remplacer"
MSG_CREUSES = "Heures creuses : c’est le moment de lancer les machines"
# Le monoxyde de carbone au palier Danger (ADR 0251) : critique, sous le titre de la surete.
MSG_CO = "{nom} : monoxyde de carbone à {v} ppm, aérez et sortez"
TITRE = "Loggia — sûreté"

# L'entretien du poele (ADR 0308), en heures de fonctionnement : sous ce seuil,
# le rail le dit. 100 h, c'est une semaine d'hiver a plein regime, trois en
# demi-saison : le temps de prendre rendez-vous ou de sortir l'aspirateur a cendres.
SEUIL_ENTRETIEN = 100
# Le rappel de collecte (ADR 0301) : ce qui passe demain, et le bouton de la
# notification — une cle de CLES_VOIX, comme les boutons du mode enfant.
MSG_COLLECTE = "Demain : {types}"
BOUTON_SORTI = "C’est sorti"
# La sauvegarde automatique ratee (ADR 0384) : les deux phrases de l'ecran
# (`etatSauvegarde`), pour que le telephone et la vue Systeme disent pareil.
MSG_SAUVEGARDE = "La sauvegarde de cette nuit a échoué"
MSG_SAUVEGARDE_ANCIENNE = "La dernière sauvegarde a échoué"
# Une copie qui n'est pas partie vers un emplacement, ou un emplacement qui ne répond plus (lot H, ADR 0410, S2) :
# la sauvegarde existe sur la machine, mais pas partout. Aux administrateurs seuls.
MSG_SAUVEGARDE_LIEU = "La sauvegarde n’est pas partie vers {lieu}"
# La fuite lente de nuit (ADR 0384) : le nom est celui du compteur d'eau.
MSG_FUITE = "{nom} : de l’eau a coulé toute la nuit, une fuite ?"
# Une piece trop chaude, un frigo ou un congelateur trop chaud (lot B, ADR 0402 ; C4, M2). Les volets ne sont
# conseilles que dans une piece qui en a, et dont l'un au moins est ouvert.
MSG_CHALEUR = "{piece} : {t} °{u}. Il fait chaud."
MSG_CHALEUR_VOLETS = "{piece} : {t} °{u}. Fermez les volets côté soleil."
MSG_FROID = "{nom} : {t} °{u}, trop chaud. Vérifiez la porte et l’alimentation."
# Le compresseur d'un frigo, lu a sa prise (lot B2, ADR 0403, M2) : aucun cycle depuis des heures, ou une marche sans pause.
MSG_COMPRESSEUR_REPOS = "{nom} : aucun cycle du compresseur depuis {n} h. Vérifiez l’alimentation."
MSG_COMPRESSEUR_MARCHE = "{nom} : le compresseur marche sans pause depuis {n} h."
# Une piece ou un frigo ne se dit « trop chaud » qu'apres avoir DURE (minutes) ; bornes de l'ecran.
# Un onduleur qui prend le relais (lot B, ADR 0402, M5) : la coupure se dit aux administrateurs, une fois, et se retire
# quand le courant revient ; la batterie presque vide est ordinaire — « Critique » est une case, jamais un defaut.
MSG_COUPURE = "Coupure de courant : l’onduleur tient encore {n} min."
MSG_COUPURE_SANS = "Coupure de courant : l’onduleur a pris le relais."
MSG_ONDULEUR_BAS = "L’onduleur est presque vide ({n} %)."
MSG_ONDULEUR_BAS_SANS = "L’onduleur est presque vide."
# Une pompe designee (lot B, ADR 0402, M11) : une marche trop longue, ou l'eau haute pendant que la pompe se tait.
# Ordinaires — « Critique » est une case, jamais un defaut. Aucune commande n'est jamais envoyee a la pompe.
MSG_POMPE_LONGUE = "{nom} tourne depuis {n} min."
MSG_POMPE_NIVEAU = "{nom} : niveau haut, la pompe ne tourne pas."
# Le disjoncteur presque au maximum (lot D, ADR 0406, C17) : aux personnes a la maison, une fois par episode, retire quand
# la charge est redescendue. Ordinaire : il ne reveille personne, et Loggia ne coupe rien.
MSG_DISJONCTEUR = "La maison tire {p} % de la puissance souscrite : le disjoncteur est presque au maximum."
# Une fois dite, la charge ne se tait qu'une fois redescendue de dix points.
HYSTERESE_DISJONCTEUR = 10
KVA_RELU_S = 600
MAX_POMPES = 10
SEUIL_ONDULEUR_BORNES = (5, 90)
DELAI_COUPURE_BORNES = (0, 600)

DUREE_CHALEUR_MIN = (1, 240)
SEUIL_CHALEUR_BORNES = (20.0, 40.0)
SEUIL_FROID_BORNES = (-40.0, 30.0)
MAX_MESURES_FROID = 20
MAX_PIECES_REGLEES = 100

# La sauvegarde : les cles de traduction des capteurs de la plateforme `backup`.
PLATEFORME_SAUVEGARDE = "backup"
CLE_TENTEE = "last_attempted_automatic_backup"
CLE_REUSSIE = "last_successful_automatic_backup"
CLE_GESTIONNAIRE = "backup_manager_state"
# Une tentative « de cette nuit » : moins de 24 h, partie avant 8 h (comme l'ecran).
NUIT_SAUVEGARDE_S = 86400
NUIT_SAUVEGARDE_H = 8

# La fuite de nuit : de 01:00 a 05:00, heure de la maison, quatre heures de suite.
DEBUT_NUIT_H = 1
HEURES_FUITE = 4
# Le passage qui juge la nuit, et la fin de la fenetre ou un demarrage la rattrape.
HEURE_VERDICT = 5
FIN_RATTRAPAGE_H = 8

# Le palier Danger du monoxyde, en ppm : AU-DELA de 35 (« jusqu'a 35 » est
# Moyen). UNE source : la table de l'ecran, `PALIERS.co` de src/confort.js —
# tests/audit_capteurs_lot3.test.mjs verifie que les deux chiffres sont les
# memes.
SEUIL_CO = 35

# Ce que les veilles commandent a sa place dans l'echelle de la maison : la
# ventilation (l'air qu'on respire) passe devant le confort ; les prises des
# heures creuses sont du confort. Sans rang declare, tout partait a 0 — sous
# tout le monde, et une prise tenue ailleurs restait froide (audit 18/09).
PRIORITES = {"co2": niveau("nuit", 10), "creuses": niveau("confort", 5)}

DEFAUT: dict[str, Any] = {
    "co2": {"actif": False, "seuil": 1400, "capteurs": [], "ventilation": []},
    "batterie": {"actif": False, "seuil": 15},
    "creuses": {"actif": False, "entite": "", "valeur": "", "prises": []},
    # Les consommables : des capteurs DESIGNES, jamais devines (ADR 0006).
    "consommables": {"actif": False, "seuil": 10, "capteurs": []},
    # Le rappel de collecte (ADR 0301) : eteint, 19:00, la source decouverte.
    # `source` ne sert qu'a CORRIGER la decouverte (un calendrier, un capteur).
    "collecte": {"actif": False, "heure": collecte.HEURE_DEFAUT, "source": ""},
    # Observer sans agir (ADR 0004 ; audit du 19/10, H3) : le drapeau des
    # autres modules, que l'interrupteur des Regles pose avec eux.
    "simulation": {"actif": False},
    # La sauvegarde ratee aux administrateurs et la fuite de nuit (ADR 0384) :
    # allumees, sans reglage a poser — le telephone n'est dit qu'une fois.
    "sauvegarde": {"actif": True},
    "fuite_nuit": {"actif": True},
    # Une piece trop chaude (lot B, ADR 0402, C4) : allumee d'emblee — un message ordinaire, apres quinze minutes.
    # `seuils` : le seuil propre a une piece (par zone de Home Assistant) ; `exclues` : les pieces dont on ne dit rien.
    "chaleur": {"actif": True, "seuil": surveillance.SEUIL_CHALEUR, "duree_min": 15, "exclues": [], "seuils": {}},
    # Le froid d'un frigo ou d'un congelateur (lot B, ADR 0402, M2) : rien tant qu'on n'a pas DESIGNE de mesure —
    # le genre d'un appareil ne se devine jamais a son nom. `mesures` : {mesure: {genre, seuil, duree_min, porte,
    # critique}}.
    "froid": {"actif": True, "mesures": {}},
    # Un onduleur (NUT, apcupsd), s'il y en a un (lot B, ADR 0402, M5) : allume d'emblee, sans effet quand la maison
    # n'en a pas. `delai_s` : une coupure de quelques secondes ne dit rien ; `seuil` : la charge, en %, sous laquelle
    # l'onduleur est « presque vide » sur batterie ; `critique` : la case de la batterie presque vide, decochee.
    "onduleur": {"actif": True, "critique": False, "seuil": 20, "delai_s": 30},
    # Les pompes DESIGNEES (jamais devinees au nom) : {interrupteur: {puissance, niveau, critique}} — la prise qui
    # mesure, le capteur de puissance a lire, un flotteur de niveau haut facultatif (lot B, ADR 0402, M11).
    "pompes": {"actif": True, "pompes": {}},
    # La charge du disjoncteur (lot D, ADR 0406, C17) : allumee d'emblee, sans effet tant qu'aucune puissance souscrite
    # n'est saisie ni decouverte. Au-dela de `seuil` % pendant `duree_min` minutes.
    "disjoncteur": {"actif": True, "seuil": disjoncteur.SEUIL_DEFAUT, "duree_min": disjoncteur.DUREE_DEFAUT_MIN},
}

# Les listes d'entites de la configuration, relues a chaque lecture et a
# chaque ecriture (audit du 19/10, M24).
LISTES = (("co2", "capteurs"), ("co2", "ventilation"), ("creuses", "prises"),
          ("consommables", "capteurs"))


def _borne(valeur: Any, bornes: tuple, defaut: float) -> float:
    """Un nombre dans ses bornes ; ce qui n'en est pas un (ou un booleen, `nan`, `inf`) reprend le defaut."""
    if isinstance(valeur, bool) or not isinstance(valeur, (int, float)) or valeur != valeur or abs(valeur) == float("inf"):
        return defaut
    v = max(bornes[0], min(bornes[1], float(valeur)))
    return int(v) if v.is_integer() else v


def chaleur_propre(brut: Any) -> dict[str, Any]:
    """La configuration de la chaleur d'une piece, relue propre a la lecture comme a l'ecriture : un vrai
    booleen, un seuil et une duree bornes, des zones qui sont des textes courts — jamais ce qu'un fichier abime
    y aurait mis."""
    b = brut if isinstance(brut, dict) else {}
    defaut = DEFAUT["chaleur"]

    def zone(z: Any) -> bool:
        return isinstance(z, str) and 0 < len(z) <= 128

    exclues = [z for z in (b.get("exclues") if isinstance(b.get("exclues"), list) else []) if zone(z)]
    seuils = b.get("seuils") if isinstance(b.get("seuils"), dict) else {}
    return {"actif": b.get("actif") is True,
            "seuil": _borne(b.get("seuil"), SEUIL_CHALEUR_BORNES, defaut["seuil"]),
            "duree_min": int(_borne(b.get("duree_min"), DUREE_CHALEUR_MIN, defaut["duree_min"])),
            "exclues": sorted(set(exclues))[:MAX_PIECES_REGLEES],
            "seuils": {z: _borne(v, SEUIL_CHALEUR_BORNES, defaut["seuil"])
                       for z, v in list(seuils.items())[:MAX_PIECES_REGLEES] if zone(z)
                       and isinstance(v, (int, float)) and not isinstance(v, bool)}}


def onduleur_propre(brut: Any) -> dict[str, Any]:
    """Le reglage de l'onduleur, relu propre : de vrais booleens, un seuil et un delai bornes (un delai illisible
    revient a trente secondes, jamais a « jamais »)."""
    b = brut if isinstance(brut, dict) else {}
    d = DEFAUT["onduleur"]
    return {
        "actif": b.get("actif") is True,
        "critique": b.get("critique") is True,
        "seuil": int(_borne(b.get("seuil"), SEUIL_ONDULEUR_BORNES, d["seuil"])),
        "delai_s": int(_borne(b.get("delai_s"), DELAI_COUPURE_BORNES, d["delai_s"])),
    }


def pompes_propre(brut: Any) -> dict[str, Any]:
    """Les pompes designees, relues propres : un interrupteur (`switch.`), le capteur de puissance a lire (`sensor.`),
    un flotteur (`binary_sensor.`) ou rien, un vrai booleen pour « critique ». Une pompe sans capteur de puissance
    n'a rien a mesurer : elle s'ecarte."""
    b = brut if isinstance(brut, dict) else {}
    pompes: dict[str, dict[str, Any]] = {}
    for haid, m in list((b.get("pompes") if isinstance(b.get("pompes"), dict) else {}).items())[:MAX_POMPES]:
        if not est_entite(haid) or not haid.startswith("switch.") or not isinstance(m, dict):
            continue
        puissance, niveau = m.get("puissance"), m.get("niveau")
        if not est_entite(puissance) or not puissance.startswith("sensor."):
            continue
        pompes[haid] = {"puissance": puissance,
                        "niveau": niveau if est_entite(niveau) and niveau.startswith("binary_sensor.") else "",
                        "critique": m.get("critique") is True}
    return {"actif": b.get("actif") is not False, "pompes": pompes}


def froid_propre(brut: Any) -> dict[str, Any]:
    """Les mesures de froid designees, relues propres : un capteur (`sensor.`), un genre connu, un seuil et une
    duree bornes, une porte (`binary_sensor.`) ou rien, un vrai booleen pour « critique »."""
    b = brut if isinstance(brut, dict) else {}
    mesures: dict[str, dict[str, Any]] = {}
    prises: set[str] = set()
    for haid, m in list((b.get("mesures") if isinstance(b.get("mesures"), dict) else {}).items())[:MAX_MESURES_FROID]:
        if not est_entite(haid) or not haid.startswith("sensor.") or not isinstance(m, dict):
            continue
        genre = m.get("genre") if m.get("genre") in surveillance.SEUILS_FROID else "frigo"
        porte = m.get("porte")
        mesures[haid] = {
            "genre": genre,
            "seuil": _borne(m.get("seuil"), SEUIL_FROID_BORNES, surveillance.SEUILS_FROID[genre]),
            "duree_min": int(_borne(m.get("duree_min"), DUREE_CHALEUR_MIN, 15)),
            "porte": porte if est_entite(porte) and porte.startswith("binary_sensor.") else "",
            "critique": m.get("critique") is True}
        # Le compresseur (lot B2, M2) : la prise qui l'alimente et le capteur de puissance a lire. Les quatre cles ne
        # s'ecrivent QUE pour une mesure liee : sans prise, la configuration garde sa forme d'avant. Une prise ne sert
        # qu'une mesure (un frigo, un compresseur).
        prise, puissance = m.get("prise"), m.get("puissance")
        if (est_entite(prise) and prise.startswith("switch.") and est_entite(puissance) and puissance.startswith("sensor.")
                and prise not in prises):
            prises.add(prise)
            mesures[haid].update({
                "prise": prise, "puissance": puissance,
                "repos_h": int(_borne(m.get("repos_h"), compresseur.HEURES_BORNES, compresseur.REPOS_H_DEFAUT)),
                "marche_h": int(_borne(m.get("marche_h"), compresseur.HEURES_BORNES, compresseur.MARCHE_H_DEFAUT))})
    return {"actif": b.get("actif") is not False, "mesures": mesures}


def nombre(etat):
    """La valeur d'un capteur, ou None si elle ne veut rien dire."""
    if etat is None:
        return None
    brut = str(getattr(etat, "state", "")).lower()
    if brut in MUETS:
        return None
    # « nan », « inf » : pas un nombre, comme une valeur muette (contre-relecture du lot 3).
    return lu(brut)


def capteurs_de(etats: dict, classe: str) -> list:
    """Les entites d'une `device_class` donnee, quel que soit leur nom.

    On ne devine pas au nom de l'entite : Home Assistant dit lui-meme ce
    qu'elle mesure.
    """
    trouves = []
    for haid, st in (etats or {}).items():
        attrs = getattr(st, "attributes", None) or {}
        if attrs.get("device_class") == classe:
            trouves.append(haid)
    return sorted(trouves)


def au_dessus(valeur, seuil, deja_signale: bool) -> bool:
    """Faut-il signaler ? Avec la marge de retour au calme."""
    if valeur is None:
        return False
    try:
        seuil = float(seuil)
    except (TypeError, ValueError):
        return False
    if deja_signale:
        # On ne se tait qu'une fois franchement redescendu.
        return valeur > seuil * HYSTERESE
    return valeur > seuil


def en_dessous(valeur, seuil, deja_signale: bool, inclus: bool = False) -> bool:
    """Le pendant, pour ce qui se vide : une pile, une reserve.

    `inclus` : le seuil lui-meme compte (audit du 19/10, M3) — l'ecran dit
    « a changer » a 15 % pour un seuil de 15 (`niveauPile`, `<=`)."""
    if valeur is None:
        return False
    try:
        seuil = float(seuil)
    except (TypeError, ValueError):
        return False
    if deja_signale:
        # Une pile ne remonte pas toute seule : il faut un vrai changement.
        return valeur < seuil / HYSTERESE
    return valeur <= seuil if inclus else valeur < seuil


def sauvegarde_ratee(tentee, reussie, etat_gestionnaire) -> bool:
    """L'echec d'une sauvegarde automatique : le MIROIR de l'ecran
    (`etatSauvegarde`, systemecalc.js), pour l'echec seulement.

    `tentee`, `reussie` : des instants (secondes epoch) ou None ; `etat_gestionnaire` :
    l'etat du capteur `backup_manager_state` (None sans capteur : au repos, comme
    l'ecran). Une sauvegarde en cours (`create_backup`…) n'est pas un echec : sa
    tentative est deja notee, sa reussite pas encore. Echec = la tentative est plus
    recente que la reussite, ou rien n'a jamais reussi."""
    if etat_gestionnaire not in (None, "idle"):
        return False
    if tentee is None:
        return False
    return reussie is None or tentee > reussie


def tentee_de_nuit(tentee, maintenant) -> bool:
    """La tentative est-elle « de cette nuit » ? Moins de 24 h, et partie avant
    8 h dans le fuseau de la maison — la phrase de l'ecran, pour ne pas dire
    « cette nuit » d'un echec de lundi. `maintenant` : un instant AVEC fuseau."""
    if tentee is None or maintenant is None:
        return False
    try:
        if maintenant.timestamp() - tentee >= NUIT_SAUVEGARDE_S:
            return False
        from datetime import datetime

        return datetime.fromtimestamp(tentee, maintenant.tzinfo).hour < NUIT_SAUVEGARDE_H
    except (TypeError, ValueError, OverflowError, OSError):
        return False


def fuite_nocturne(points, debut):
    """Le compteur d'eau a-t-il coule TOUTE la nuit ?

    `points` : [(t_epoch, valeur)] tries, l'historique du compteur ; `debut` : 01:00,
    en epoch. Vrai seulement si le compteur a AVANCE (strictement) dans chacune des
    quatre heures 1-2, 2-3, 3-4 et 4-5 : la valeur a un instant est la derniere
    connue a cet instant. Une baisse (un compteur remis a zero) n'est pas une
    fuite. None = pas de verdict : moins de points qu'il n'en faut pour quatre
    avances (un compteur qui ne se met a jour qu'une fois par jour ne declenche
    donc jamais), ou aucune valeur connue au debut."""
    vus = []
    for p in points or ():
        try:
            t, v = float(p[0]), lu(p[1])
        except (TypeError, ValueError, IndexError):
            continue
        if v is not None and math.isfinite(t):
            vus.append((t, v))
    vus.sort(key=lambda p: p[0])
    if len(vus) < HEURES_FUITE + 1 or vus[0][0] > debut:
        return None
    valeurs = []
    for k in range(HEURES_FUITE + 1):
        borne, connue = debut + 3600 * k, None
        for t, v in vus:
            if t > borne:
                break
            connue = v
        valeurs.append(connue)
    return all(valeurs[k + 1] > valeurs[k] for k in range(HEURES_FUITE))


def _instant_iso(etat):
    """L'instant d'un capteur d'horodatage (un ISO 8601), en secondes epoch ;
    None s'il est muet, absent ou illisible."""
    if etat is None:
        return None
    brut = str(getattr(etat, "state", "")).strip()
    if brut.lower() in MUETS:
        return None
    try:
        from homeassistant.util import dt as dt_util

        quand = dt_util.parse_datetime(brut)
        return quand.timestamp() if quand is not None else None
    except Exception:  # noqa: BLE001
        return None


# Les onduleurs : leur batterie se recharge, ce n'est pas une pile a changer (audit du 19/10, M13).
ONDULEURS = ("nut", "apcupsd")


def _rechargeable(soeurs: list, classes: dict) -> bool:
    """Une batterie RECHARGEABLE, comme l'ecran la reconnait (piles.js) : son
    appareil porte un aspirateur, une tondeuse, un `battery_charging`, une
    prise branchee (`plug` : la tablette, la voiture) ou une puissance de
    charge (audit du 19/10, M13)."""
    return any(h.startswith(("vacuum.", "lawn_mower.")) or classes.get(h) in ("battery_charging", "plug")
               or (h.startswith("sensor.") and classes.get(h) == "power" and "charg" in h)
               for h in soeurs)


class LoggiaVeilles(VeillesAppareils):
    """Surveille l'air, les piles et le tarif, et le dit une seule fois."""

    # Ce que le constructeur pose apres coup (audit du 19/10) : des valeurs
    # simples, que chaque instance remplace par les siennes.
    _depot = None
    _au_demarrage = None
    _defait_registre = None
    _reabonnement = None
    _horaire = None
    _arrete = False
    # Les emplacements de sauvegarde muets au dernier passage (lot H, ADR 0410, S2) : il en faut deux de suite pour prévenir.
    _lieux_vus: frozenset = frozenset()
    # Le rappel de collecte : son rendez-vous du soir, et l'ecoute du bouton.
    _rdv_collecte = None
    _defait_action = None
    # Un seul rappel a la fois (relecture du 30/10, point 5) : le rendez-vous
    # de 19 h et le rattrapage du demarrage peuvent tomber ensemble. Cree a la
    # demande — les tests batissent l'instance sans `__init__`.
    _verrou_collecte = None
    # Les rappels SIMULES de ce processus : jamais ecrits au magasin, ils ne
    # bloquent pas le vrai rappel si l'observation est coupee le meme soir.
    _collecte_simulee = None
    # L'entretien du poele : les capteurs vus sous le seuil au passage d'avant,
    # pas encore signales (un 0 d'un instant ne compte pas). En memoire seulement.
    _entretien_bas: frozenset = frozenset()
    # L'historique du compteur d'eau : dit UNE fois quand il ne se lit pas.
    _historique_dit = False
    # Les mesures trop hautes (C4, M2) : depuis quand chaque cle depasse (en memoire : un redemarrage recompte), la
    # derniere valeur dite et le nombre de rappels (C4), et le rendez-vous du prochain jugement.
    _depuis_haut: dict | None = None
    _chaleur_dite: dict | None = None
    _chaleur_rappels: dict | None = None
    _rdv_surveillance = None
    _coupure_depuis = None
    _pompes_suivi = None
    _pompes_passages = None
    _pompes_niveau = None
    _pompes_a_garder = False
    # Le compresseur d'un frigo (lot B2, M2) : le suivi en memoire, les marches des dernieres 24 h et l'instant de la
    # premiere observation (gardes sur disque au plus une fois par heure).
    _compresseurs_suivi = None
    _compresseurs_passages = None
    _compresseurs_depuis = None
    _compresseurs_a_garder = False
    # Les capteurs de la puissance du reseau que la veille du disjoncteur ecoute (lot D, C17) : relus a chaque jugement,
    # gardes pour le prochain abonnement.
    _disjoncteur_capteurs: tuple = ()
    # Son rendez-vous (une charge stable ne renvoie rien) et la souscription decouverte, relue au plus toutes les 10 min.
    _rdv_disjoncteur = None
    _kva_lu: tuple | None = None

    def __init__(self, hass: HomeAssistant, store: "LoggiaStore", regles=None) -> None:
        self.hass = hass
        self.store = store
        # Le socle commun : journal, geste manuel, et le telephone — voir
        # `regles.py`. Tout ce qui sort d'ici passe par lui.
        self.regles = regles
        self.cfg: dict[str, Any] = {}
        # Ce qui a deja ete signale, pour ne pas le redire.
        self.signales: set = set()
        self.creuses_en_cours = False
        self._defait: list[Any] = []
        demarrer(hass, self, self._async_demarrer(), "veilles")

    async def _async_demarrer(self) -> None:
        self.cfg = await self.async_config()
        await self._async_lire_etat()
        # Le bouton « C'est sorti » de la notification revient en evenement.
        bus = getattr(self.hass, "bus", None)
        if bus is not None and self._defait_action is None:
            self._defait_action = bus.async_listen("mobile_app_notification_action", self._sur_action)
        await self._async_reabonner()
        # Le suivi se repose quand Home Assistant a FINI de demarrer (audit du
        # 19/10, M4) : avant, une integration n'a peut-etre pas encore cree ses
        # capteurs, et le CO2 decouvert restait vide jusqu'au prochain
        # enregistrement. Deja demarre (un rechargement), le rappel part aussitot.
        from homeassistant.helpers.start import async_at_started

        self._au_demarrage = async_at_started(self.hass, self._async_rattraper)
        # Les alertes des appareils (lot C2, ADR 0414) : un passage par heure, et la configuration ecoutee.
        self._appareils_brancher()

    async def _async_rattraper(self, _hass=None) -> None:
        """Home Assistant a demarre : l'ecoute du registre, le suivi repose,
        et le premier passage des piles et des consommables — pas une heure
        apres (audit du 19/10, M3)."""
        self._au_demarrage = None
        if self._arrete:
            return
        bus = getattr(self.hass, "bus", None)
        if bus is not None and self._defait_registre is None:
            self._defait_registre = bus.async_listen("entity_registry_updated", self._sur_registre)
        await self._async_reabonner()
        await self._async_horaire(rattrapage=True)
        # Les appareils aussi (lot C2) : une tablette a plat au demarrage se dit tout de suite.
        await self._async_appareils()
        # Un redemarrage dans les trois heures qui suivent l'heure du rappel.
        await self._async_collecte(rattrapage=True)

    @callback
    def _sur_registre(self, event) -> None:
        """Une entite arrive, part ou change de nom : si c'est un capteur, on
        se reabonne — une fois par rafale, un peu apres."""
        d = getattr(event, "data", None) or {}
        haid = str(d.get("entity_id") or "")
        if self._arrete or self._reabonnement is not None or not haid.startswith(("sensor.", "binary_sensor.")):
            return
        from homeassistant.helpers.event import async_call_later

        @callback
        def echu(_now) -> None:
            self._reabonnement = None
            if not self._arrete:
                self.hass.async_create_task(self._async_reabonner())

        self._reabonnement = async_call_later(self.hass, DELAI_REGISTRE, echu)

    async def _async_reabonner(self) -> None:
        for defaire in self._defait:
            try:
                defaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : abonnement deja retire")
        self._defait.clear()

        from homeassistant.helpers.event import (async_track_state_change_event,
                                                 async_track_time_interval)

        suivis = []
        co2 = self.cfg.get("co2") or {}
        if co2.get("actif"):
            suivis.extend(co2.get("capteurs") or self._capteurs_co2())
        creuses = self.cfg.get("creuses") or {}
        if creuses.get("actif") and creuses.get("entite"):
            suivis.append(creuses["entite"])
        # Le monoxyde chiffre : toujours suivi (ADR 0251).
        suivis.extend(self._capteurs_co(self._tous_les_etats()))
        # La puissance du reseau, pour la charge du disjoncteur (lot D, C17) : lue avant la liste.
        actif = (self.cfg.get("disjoncteur") or {}).get("actif")
        self._disjoncteur_capteurs = tuple(await self._async_capteurs_disjoncteur()) if actif else ()
        # Les thermometres des pieces et les mesures de froid designees (lot B, C4 et M2).
        suivis.extend(self._suivis_surveillance())
        if suivis:
            self._defait.append(
                async_track_state_change_event(self.hass, sorted(set(suivis)), self._sur_etat)
            )
        # La puissance du reseau bouge toutes les quelques secondes : sa propre ecoute, qui ne juge QUE le disjoncteur —
        # pas les pieces, les frigos et les pompes a chaque releve du compteur.
        if self._disjoncteur_capteurs:
            self._defait.append(
                async_track_state_change_event(self.hass, list(self._disjoncteur_capteurs), self._sur_reseau)
            )
        # Ce que ces veilles PILOTENT — la ventilation, les prises — est declare
        # au socle : une main posee dessus les gele.
        self.regles.suivre("veilles", list(co2.get("ventilation") or []) + list(creuses.get("prises") or []))

        # Les piles ne se surveillent pas a l'evenement : elles changent
        # lentement, et une entite qui tombe a 14 % ne merite pas qu'on ecoute
        # toute l'installation. Un passage par heure suffit — pour les
        # consommables aussi, qui s'usent encore plus lentement.
        #
        # L'intervalle se pose UNE fois, et se retire quand plus rien ne le
        # demande (relecture du lot 2, point 7) : repose a chaque reabonnement,
        # une rafale du registre repoussait le passage des piles sans fin.
        horaire = bool((self.cfg.get("batterie") or {}).get("actif")
                       or (self.cfg.get("consommables") or {}).get("actif")
                       or self._capteurs_co(self._tous_les_etats())
                       or self._compteurs_entretien()
                       or (self.cfg.get("sauvegarde") or {}).get("actif")
                       or (self.cfg.get("fuite_nuit") or {}).get("actif"))
        if horaire and self._horaire is None:
            from datetime import timedelta

            self._horaire = async_track_time_interval(self.hass, self._sur_heure, timedelta(hours=1))
        elif not horaire and self._horaire is not None:
            try:
                self._horaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : passage horaire deja retire")
            self._horaire = None
        self._poser_collecte()
        # En debug (point 7) : un reabonnement par rafale du registre.
        _LOGGER.debug("Loggia veilles : %d entites suivies", len(set(suivis)))

    def _tous_les_etats(self) -> dict:
        try:
            ids = list(self.hass.states.async_entity_ids("sensor"))
            ids += list(self.hass.states.async_entity_ids("binary_sensor"))
        except Exception:  # noqa: BLE001
            # Le module qui empeche les pannes silencieuses ne doit pas en avoir une.
            _LOGGER.warning("Loggia veilles : capteurs illisibles, aucune veille ce tour", exc_info=True)
            return {}
        return {i: self.hass.states.get(i) for i in ids}

    def _capteurs_co2(self) -> list:
        return capteurs_de(self._tous_les_etats(), "carbon_dioxide")

    @callback
    def _sur_etat(self, _event) -> None:
        self.hass.async_create_task(self._async_evaluer())

    @callback
    def _sur_heure(self, _now) -> None:
        self.hass.async_create_task(self._async_horaire())

    async def _async_horaire(self, rattrapage: bool = False) -> None:
        """Ce qui se vide lentement : un passage par heure. Le monoxyde chiffre
        aussi (contre-relecture du lot 3) : un danger deja la au demarrage
        complet se dit, et un envoi rate se retente — une fois tant que la cle
        est gardee. `rattrapage` : le demarrage de Home Assistant, qui juge aussi
        la nuit passee (la fuite) s'il tombe entre 05:00 et 08:00."""
        await self._async_batteries()
        await self._async_consommables()
        await self._async_co()
        await self._async_entretien()
        await self._async_surveiller()
        if self._pompes_a_garder or self._compresseurs_a_garder:
            await self._async_garder()
        # ADR 0384 : chacune seule — une panne de lecture (registre, historique)
        # ne coupe pas la veille d'apres, et le dit.
        try:
            await self._async_sauvegarde()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : la sauvegarde ratee n'a pas pu etre jugee")
        try:
            await self._async_sauvegarde_lieux()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : les emplacements de sauvegarde n'ont pas pu etre juges")
        try:
            await self._async_fuite(rattrapage=rattrapage)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : la fuite de nuit n'a pas pu etre jugee")

    async def _async_evaluer(self) -> None:
        await self._async_co2()
        await self._async_co()
        await self._async_creuses()
        await self._async_surveiller()

    # ── L'air ──────────────────────────────────────────────────────────────
    async def _async_co2(self) -> None:
        c = self.cfg.get("co2") or {}
        if not c.get("actif"):
            return
        etats = self._tous_les_etats()
        cibles = c.get("capteurs") or capteurs_de(etats, "carbon_dioxide")
        # Le defaut de la maison (1400, confort.js), jamais un autre chiffre :
        # le repli a 1200 le contredisait (audit du 19/10).
        seuil = c.get("seuil", DEFAUT["co2"]["seuil"])
        avant = set(self.signales)
        # Designes : la liste fait foi. Decouverts : seulement ce qui n'existe
        # plus (contre-relecture, point A).
        self._purger("co2:", c.get("capteurs") or None)
        for haid in cibles:
            valeur = nombre(etats.get(haid))
            if valeur is None:
                # Muet : ni alerte ni rearmement (audit du 19/10, M2).
                continue
            cle = "co2:" + haid
            deja = cle in self.signales
            if au_dessus(valeur, seuil, deja):
                if not deja:
                    self.signales.add(cle)
                    motif = ("{v} ppm", {"v": int(valeur)})
                    await self._async_prevenir(
                        "co2", (MSG_CO2, {"nom": self._nom(haid, etats), "v": int(valeur)}),
                        motif=motif)
                    ventilation = c.get("ventilation") or []
                    if ventilation:
                        await self._async_service("homeassistant", "turn_on", ventilation,
                                                  regle="co2", quoi="ventiler", motif=motif)
            elif deja:
                self.signales.discard(cle)
        if self.signales != avant:
            await self._async_garder()

    # ── La chaleur d'une piece, le froid d'un frigo (lot B, ADR 0402 ; C4, M2) ──
    def _suivis_surveillance(self) -> list:
        """Les entites a ecouter : les thermometres des pieces (si la chaleur est allumee), les mesures de froid
        designees et leurs portes."""
        suivis: list = []
        c = self.cfg.get("chaleur") or {}
        if c.get("actif"):
            for piece in (self._pieces() or {}).values():
                suivis.extend(piece["capteurs"] + piece["climats"] + piece["ventilos"])
        f = self.cfg.get("froid") or {}
        if f.get("actif"):
            for haid, m in (f.get("mesures") or {}).items():
                suivis.append(haid)
                suivis.extend(x for x in (m.get("porte"), m.get("prise"), m.get("puissance")) if x)
        if (self.cfg.get("onduleur") or {}).get("actif"):
            for g in (self._onduleurs() or {}).values():
                suivis.extend(g["statut"] + g["charge"] + g["autonomie"])
        p = self.cfg.get("pompes") or {}
        if p.get("actif"):
            for m in (p.get("pompes") or {}).values():
                suivis.extend(x for x in (m.get("puissance"), m.get("niveau")) if x)
        return suivis

    def _pieces(self) -> dict | None:
        """Les pieces de Home Assistant et ce qu'elles contiennent (`surveillance.pieces_de`) ; None si le
        registre ne se lit pas — on ne juge rien plutot que de croire toutes les pieces disparues."""
        try:
            from homeassistant.helpers import area_registry as ar
            from homeassistant.helpers import device_registry as dr
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
            appareils = dr.async_get(self.hass)
            zones = ar.async_get(self.hass)
        except Exception:  # noqa: BLE001
            return None

        def zone_appareil(device_id):
            fiche = appareils.async_get(device_id) if device_id else None
            return getattr(fiche, "area_id", None)

        def nom_zone(zone):
            return getattr(zones.async_get_area(zone), "name", None)

        def attributs(haid):
            return getattr(self.hass.states.get(haid), "attributes", None) or {}

        try:
            return surveillance.pieces_de(entrees, zone_appareil, nom_zone, attributs)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Loggia veilles : pieces illisibles, pas de veille de chaleur ce tour", exc_info=True)
            return None

    def _onduleurs(self) -> dict | None:
        """Les onduleurs de la maison (`onduleur.onduleurs_de`) ; None si le registre ne se lit pas — on ne juge rien
        plutot que de croire tous les onduleurs disparus."""
        try:
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
        except Exception:  # noqa: BLE001
            return None

        def lire(haid):
            st = self.hass.states.get(haid)
            return None if st is None else (st.state, getattr(st, "attributes", None) or {})

        try:
            return onduleur.onduleurs_de(entrees, lire)
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Loggia veilles : onduleurs illisibles, pas de veille de coupure ce tour", exc_info=True)
            return None

    def _celsius(self, haid: str) -> float | None:
        """La mesure d'un capteur de temperature, en °C, dans SON unite (un capteur en °F reste lu en °F)."""
        st = self.hass.states.get(haid)
        valeur = nombre(st)
        if valeur is None:
            return None
        unite = (getattr(st, "attributes", None) or {}).get("unit_of_measurement")
        return vers_celsius(valeur, "F" if unite in ("°F", "F") else "C")

    async def _async_surveiller(self) -> None:
        """Juge la chaleur des pieces et le froid des frigos, et pose le rendez-vous du prochain jugement : un
        capteur stable n'envoie plus rien, et « depuis quinze minutes » ne se jugerait jamais."""
        if self._arrete:
            return
        echeances = []
        for juger in (self._async_chaleur, self._async_froid, self._async_compresseurs, self._async_onduleur,
                      self._async_pompes):
            try:
                echeance = await juger()
            except Exception:  # noqa: BLE001
                _LOGGER.exception("Loggia veilles : une surveillance n'a pas pu etre jugee")
                continue
            if echeance is not None:
                echeances.append(echeance)
        self._poser_echeance(min(echeances) if echeances else None)

    def _poser_echeance(self, instant: float | None) -> None:
        annule, self._rdv_surveillance = self._rdv_surveillance, None
        if annule:
            try:
                annule()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : rendez-vous de la surveillance deja passe")
        if instant is None or self._arrete:
            return
        from homeassistant.helpers.event import async_call_later

        @callback
        def echu(_now) -> None:
            self._rdv_surveillance = None
            if not self._arrete:
                self.hass.async_create_task(self._async_surveiller())

        self._rdv_surveillance = async_call_later(self.hass, max(1.0, instant - time.time()), echu)

    def _a_ouvert(self, volets: list) -> bool:
        """Un volet de la piece est-il ouvert ? Par l'etat, et la position quand il en a une."""
        for haid in volets:
            st = self.hass.states.get(haid)
            if st is None:
                continue
            position = (getattr(st, "attributes", None) or {}).get("current_position")
            if isinstance(position, (int, float)) and not isinstance(position, bool):
                if position > 2:
                    return True
            elif str(getattr(st, "state", "")).lower() in ("open", "opening"):
                return True
        return False

    def _climat(self, climats: list, action: str) -> bool:
        return any((getattr(self.hass.states.get(h), "attributes", None) or {}).get("hvac_action") == action
                   for h in climats)

    def _traitee(self, piece: dict) -> bool:
        """Un climatiseur qui refroidit ou un ventilateur qui tourne dans la piece : la maison la traite deja
        (`surveillance.piece_traitee`) — par le domaine de l'appareil et sa zone, jamais par son nom."""
        def lu(haid):
            st = self.hass.states.get(haid)
            return getattr(st, "state", None), (getattr(st, "attributes", None) or {})

        return surveillance.piece_traitee([lu(h) for h in piece["climats"]], [lu(h)[0] for h in piece["ventilos"]])

    async def _zones_dehors(self, pieces: dict) -> set:
        """Les zones que la configuration range du dehors (`surveillance.zones_dehors`, la cle `loggia_rooms`)."""
        try:
            rooms = await self.store.async_get_shared("loggia_rooms", None)
        except Exception:  # noqa: BLE001
            return set()
        return surveillance.zones_dehors(pieces, rooms if isinstance(rooms, list) else [])

    async def _async_chaleur(self) -> float | None:
        """Une piece trop chaude : UNE notification ordinaire apres `duree_min` au-dessus du seuil, retiree quand la
        piece est redescendue. Rien si la maison la traite deja (un climatiseur qui refroidit, un ventilateur qui
        tourne) ; une piece redite si elle monte encore d'un degre, deux fois au plus. Rend l'instant du prochain jugement."""
        c = self.cfg.get("chaleur") or {}
        if not c.get("actif"):
            return None
        pieces = self._pieces()
        if pieces is None:
            return None
        if self._depuis_haut is None:
            self._depuis_haut, self._chaleur_dite, self._chaleur_rappels = {}, {}, {}
        unite = unite_temperature(self.hass)
        maintenant = time.time()
        duree = float(c.get("duree_min", 15)) * 60
        # Une piece decochee, ou rangee « du dehors » dans la configuration, ne dit rien : une annexe n'est jamais
        # reconnue a son nom.
        exclues = set(c.get("exclues") or []) | await self._zones_dehors(pieces)
        avant = set(self.signales)
        self._purger("chaleur:", set(pieces))
        for zone, piece in pieces.items():
            cle = "chaleur:" + zone
            if zone in exclues:
                self._depuis_haut.pop(cle, None)
                if cle in self.signales:
                    # Decochee apres coup : ce qui avait ete dit n'a plus lieu d'etre.
                    self.signales.discard(cle)
                    self._chaleur_dite.pop(zone, None)
                    self._chaleur_rappels.pop(zone, None)
                    await self.regles.effacer("veilles", "surchauffe", etiquette("veilles", "chaleur", zone),
                                              motif=piece["nom"], simuler=self._simule())
                continue
            t = surveillance.temperature_de_piece([self._celsius(h) for h in piece["capteurs"]])
            if t is None:
                # Muette : ni alerte ni rearmement, et la duree ne se prolonge pas sur du silence.
                self._depuis_haut.pop(cle, None)
                continue
            seuil = (c.get("seuils") or {}).get(zone, c.get("seuil", surveillance.SEUIL_CHALEUR))
            deja = cle in self.signales
            depasse = (surveillance.en_cours(t, seuil, surveillance.HYSTERESE_PIECE, deja)
                       and not self._traitee(piece))
            if surveillance.tenu(self._depuis_haut, cle, depasse, maintenant, duree):
                degres = round(depuis_celsius(t, unite))
                refait = deja and surveillance.escalade(self._chaleur_dite.get(zone), t,
                                                        self._chaleur_rappels.get(zone, 0))
                if not deja or refait:
                    volets = (piece["volets"] and self._a_ouvert(piece["volets"])
                              and not self._climat(piece["climats"], "heating"))
                    # Deux envois, une constante chacun : un texte qui part au telephone se nomme dans l'appel.
                    # Le journal dit « surchauffe » : « chaleur » est aussi le nom d'un dessin, que le code ne doit pas citer.
                    motif = ("{t} °{u}", {"t": degres, "u": unite})
                    marque = etiquette("veilles", "chaleur", zone)
                    if volets:
                        parti = await self._async_prevenir(
                            "surchauffe", (MSG_CHALEUR_VOLETS, {"piece": piece["nom"], "t": degres, "u": unite}),
                            motif=motif, etiquette=marque)
                    else:
                        parti = await self._async_prevenir(
                            "surchauffe", (MSG_CHALEUR, {"piece": piece["nom"], "t": degres, "u": unite}),
                            motif=motif, etiquette=marque)
                    if parti:
                        self.signales.add(cle)
                        self._chaleur_dite[zone] = t
                        if refait:
                            self._chaleur_rappels[zone] = self._chaleur_rappels.get(zone, 0) + 1
            elif deja and not depasse:
                self.signales.discard(cle)
                self._chaleur_dite.pop(zone, None)
                self._chaleur_rappels.pop(zone, None)
                await self.regles.effacer("veilles", "surchauffe", etiquette("veilles", "chaleur", zone),
                                          motif=piece["nom"], simuler=self._simule())
        if self.signales != avant:
            await self._async_garder()
        deja_dites = {"chaleur:" + z for z in pieces if "chaleur:" + z in self.signales}
        attendus = {k: v for k, v in self._depuis_haut.items() if k.startswith("chaleur:")}
        return surveillance.prochaine_echeance(attendus, duree, deja_dites)

    async def _async_froid(self) -> float | None:
        """Un frigo ou un congelateur trop chaud : UNE notification apres `duree_min` au-dessus du seuil, ordinaire
        — ou critique si l'utilisateur l'a coche —, retiree quand la mesure est redescendue d'un degre. La porte
        ouverte, si elle est designee, suspend le decompte : un frigo qu'on range se rechauffe. La mesure est
        DESIGNEE (froid.mesures), jamais devinee a son nom. Rend l'instant du prochain jugement."""
        f = self.cfg.get("froid") or {}
        mesures = f.get("mesures") or {}
        if not f.get("actif") or not mesures:
            return None
        if self._depuis_haut is None:
            self._depuis_haut, self._chaleur_dite, self._chaleur_rappels = {}, {}, {}
        unite = unite_temperature(self.hass)
        maintenant = time.time()
        avant = set(self.signales)
        self._purger("froid:", set(mesures))
        attendus: list = []
        for haid, m in mesures.items():
            cle = "froid:" + haid
            duree = float(m.get("duree_min", 15)) * 60
            t = self._celsius(haid)
            if t is None:
                self._depuis_haut.pop(cle, None)
                continue
            porte = m.get("porte")
            if porte and str(getattr(self.hass.states.get(porte), "state", "")).lower() == "on":
                # Porte ouverte : le decompte repart quand elle se ferme ; ni alerte ni retour au calme.
                self._depuis_haut.pop(cle, None)
                continue
            deja = cle in self.signales
            depasse = surveillance.en_cours(t, m.get("seuil"), surveillance.HYSTERESE_FROID, deja)
            if surveillance.tenu(self._depuis_haut, cle, depasse, maintenant, duree):
                if not deja:
                    degres = round(depuis_celsius(t, unite))
                    if await self._async_prevenir(
                            "froid", (MSG_FROID, {"nom": self._nom(haid, {}), "t": degres, "u": unite}),
                            motif=("{t} °{u}", {"t": degres, "u": unite}),
                            etiquette=etiquette("veilles", "froid", haid), critique=bool(m.get("critique"))):
                        self.signales.add(cle)
            elif deja and not depasse:
                self.signales.discard(cle)
                await self.regles.effacer("veilles", "froid", etiquette("veilles", "froid", haid),
                                          motif=self._nom(haid, {}), simuler=self._simule())
            if cle in self._depuis_haut and cle not in self.signales:
                attendus.append(self._depuis_haut[cle] + duree)
        if self.signales != avant:
            await self._async_garder()
        return min(attendus) if attendus else None

    async def _async_onduleur(self) -> float | None:
        """Une coupure de courant : l'onduleur est passe sur batterie. Apres `delai_s` (une coupure d'un instant ne dit
        rien), UNE notification aux administrateurs — « il tient encore N min » quand l'onduleur le publie —, retiree
        quand le courant revient. La batterie presque vide — l'etat « bas » du protocole, ou la charge sous le seuil —
        se dit sans delai, ordinaire, ou critique si l'utilisateur l'a coche. Une lecture muette ne dit rien : ni
        coupure, ni retour du courant. Aucune commande, jamais. Rend l'instant du prochain jugement."""
        o = self.cfg.get("onduleur") or {}
        if not o.get("actif"):
            return None
        if self._coupure_depuis is None:
            self._coupure_depuis = {}
        groupes = self._onduleurs()
        if groupes is None:
            return None
        maintenant = time.time()
        avant = set(self.signales)
        self._purger("coupure:", set(groupes))
        self._purger("onduleur:", set(groupes))
        attendus: list = []
        for appareil, g in groupes.items():
            etat = onduleur.pire(onduleur.statut(getattr(self.hass.states.get(h), "state", None)) for h in g["statut"])
            if etat is None:
                continue
            cle_coupure, cle_bas = "coupure:" + appareil, "onduleur:" + appareil
            etiq_coupure = etiquette("veilles", "coupure", appareil)
            etiq_bas = etiquette("veilles", "onduleur", appareil)
            if etat == onduleur.SECTEUR:
                self._coupure_depuis.pop(appareil, None)
                for cle, etiq, motif in ((cle_coupure, etiq_coupure, "courant revenu"), (cle_bas, etiq_bas, "courant revenu")):
                    if cle in self.signales:
                        self.signales.discard(cle)
                        await self.regles.effacer("veilles", "onduleur", etiq, motif=motif, simuler=self._simule())
                continue
            depuis = self._coupure_depuis.setdefault(appareil, maintenant)
            nom = self._nom(g["statut"][0], {})
            charge = None
            for h in g["charge"]:
                st = self.hass.states.get(h)
                charge = nombre(st) if charge is None else charge
            autonomie = None
            for h in g["autonomie"]:
                st = self.hass.states.get(h)
                autonomie = onduleur.autonomie_minutes(getattr(st, "state", None),
                                                       (getattr(st, "attributes", None) or {}).get("unit_of_measurement"))
            if cle_coupure not in self.signales:
                delai = float(o.get("delai_s", 30))
                if maintenant - depuis >= delai or etat == onduleur.BAS:
                    if autonomie is not None:
                        dit = await self._async_prevenir("onduleur", (MSG_COUPURE, {"n": autonomie}), motif=nom,
                                                         pour="admins", etiquette=etiq_coupure)
                    else:
                        dit = await self._async_prevenir("onduleur", MSG_COUPURE_SANS, motif=nom, pour="admins",
                                                         etiquette=etiq_coupure)
                    if dit:
                        self.signales.add(cle_coupure)
                else:
                    attendus.append(depuis + delai)
            bas = etat == onduleur.BAS or (charge is not None and charge <= float(o.get("seuil", 20)))
            if bas and cle_bas not in self.signales:
                critique = bool(o.get("critique"))
                if charge is not None:
                    dit = await self._async_prevenir("onduleur", (MSG_ONDULEUR_BAS, {"n": int(round(charge))}), motif=nom,
                                                     pour="admins", etiquette=etiq_bas, critique=critique)
                else:
                    dit = await self._async_prevenir("onduleur", MSG_ONDULEUR_BAS_SANS, motif=nom, pour="admins",
                                                     etiquette=etiq_bas, critique=critique)
                if dit:
                    self.signales.add(cle_bas)
        if self.signales != avant:
            await self._async_garder()
        return min(attendus) if attendus else None

    # ── La charge du disjoncteur (lot D, ADR 0406, C17) ──────────────────────
    async def _async_capteurs_disjoncteur(self) -> list:
        """Les capteurs de la puissance du reseau (`disjoncteur.puissances_reseau`) : la fiche Energie, sinon le tableau
        Energie de Home Assistant. Illisibles : aucun — on ne juge rien."""
        fiche = await self.store.async_get_shared("loggia_energyHaids", None)
        if not isinstance(fiche, dict):
            entites = await self.store.async_get_shared("loggia_entities", None)
            fiche = entites.get("energy") if isinstance(entites, dict) else None
        prefs: Any = None
        if not (isinstance(fiche, dict) and any(fiche.get(k) for k in ("consoNow", "consoNowParts", "gridNow"))):
            try:
                from homeassistant.components.energy.data import async_get_manager

                prefs = (await async_get_manager(self.hass)).data or {}
            except Exception:  # noqa: BLE001
                prefs = None
        return disjoncteur.puissances_reseau(fiche, prefs)

    async def _async_kva(self) -> float | None:
        """La puissance souscrite : saisie dans les reglages de l'energie, sinon decouverte (`disjoncteur.kva_decouvert`) ;
        None sinon — jamais un chiffre suppose."""
        saisi = disjoncteur.kva_saisi(await self.store.async_get_shared("loggia_energie", None))
        if saisi is not None:
            return saisi
        if self._kva_lu is not None and time.monotonic() - self._kva_lu[0] < KVA_RELU_S:
            return self._kva_lu[1]
        try:
            from homeassistant.helpers import entity_registry as er

            registre = er.async_get(self.hass)
        except Exception:  # noqa: BLE001
            registre = None
        lectures = []
        for haid in self.hass.states.async_entity_ids("sensor"):
            st = self.hass.states.get(haid)
            attrs = getattr(st, "attributes", None) or {}
            unite = attrs.get("unit_of_measurement")
            if unite not in ("kVA", "VA"):
                continue
            entree = registre.async_get(haid) if registre is not None else None
            if entree is not None and (getattr(entree, "hidden_by", None) or getattr(entree, "disabled_by", None)):
                continue
            categorie = getattr(entree, "entity_category", None)
            lectures.append((getattr(st, "state", None), unite, attrs.get("state_class"), getattr(categorie, "value", categorie)))
        self._kva_lu = (time.monotonic(), disjoncteur.kva_decouvert(lectures))
        return self._kva_lu[1]

    @callback
    def _sur_reseau(self, _event) -> None:
        self.hass.async_create_task(self._async_juger_disjoncteur())

    async def _async_juger_disjoncteur(self, relire: bool = False) -> None:
        """Un releve du reseau, ou le rendez-vous : le disjoncteur seul est juge, et son prochain rendez-vous pose."""
        if self._arrete:
            return
        try:
            instant = await self._async_disjoncteur(relire=relire)
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : la charge du disjoncteur n'a pas pu etre jugee")
            return
        annule, self._rdv_disjoncteur = self._rdv_disjoncteur, None
        if annule:
            try:
                annule()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : rendez-vous du disjoncteur deja passe")
        if instant is None or self._arrete:
            return
        from homeassistant.helpers.event import async_call_later

        @callback
        def echu(_now) -> None:
            self._rdv_disjoncteur = None
            if not self._arrete:
                self.hass.async_create_task(self._async_juger_disjoncteur())

        self._rdv_disjoncteur = async_call_later(self.hass, max(1.0, instant - time.time()), echu)

    async def _async_disjoncteur(self, relire: bool = True) -> float | None:
        """La maison tire plus de `seuil` % de la puissance souscrite pendant `duree_min` minutes : UNE notification aux
        personnes a la maison, ordinaire, retiree quand la charge est redescendue de dix points. Sans puissance souscrite
        (ni saisie, ni decouverte) ou sans mesure du reseau : rien. Aucune commande, jamais. Rend l'instant du prochain
        jugement. `relire` : les capteurs du reseau se relisent ; sinon, ceux de l'abonnement (un releve du compteur)."""
        d = self.cfg.get("disjoncteur") or {}
        if not d.get("actif"):
            return None
        capteurs = await self._async_capteurs_disjoncteur() if relire else list(self._disjoncteur_capteurs)
        avant = set(self.signales)
        self._purger("disjoncteur:", set(capteurs[:1]))
        if self._depuis_haut is None:
            self._depuis_haut, self._chaleur_dite, self._chaleur_rappels = {}, {}, {}
        attendu = None
        if capteurs:
            cle, etiq = "disjoncteur:" + capteurs[0], etiquette("veilles", "disjoncteur", capteurs[0])
            duree = float(d.get("duree_min", disjoncteur.DUREE_DEFAUT_MIN)) * 60
            pct = disjoncteur.charge([self._puissance_de(h) for h in capteurs], await self._async_kva())
            deja = cle in self.signales
            depasse = surveillance.en_cours(pct, d.get("seuil", disjoncteur.SEUIL_DEFAUT), HYSTERESE_DISJONCTEUR, deja)
            if pct is None:
                # Muet, ou plus de souscription : ni alerte ni retour au calme.
                self._depuis_haut.pop(cle, None)
            elif surveillance.tenu(self._depuis_haut, cle, depasse, time.time(), duree):
                if not deja and await self._async_prevenir("disjoncteur", (MSG_DISJONCTEUR, {"p": pct}),
                                                           motif=("{p} %", {"p": pct}), etiquette=etiq):
                    self.signales.add(cle)
            elif deja and not depasse:
                self.signales.discard(cle)
                await self.regles.effacer("veilles", "disjoncteur", etiq, motif="charge redescendue", simuler=self._simule())
            if cle in self._depuis_haut and cle not in self.signales:
                attendu = self._depuis_haut[cle] + duree
        if self.signales != avant:
            await self._async_garder()
        return attendu

    def _puissance_de(self, haid: str) -> float | None:
        st = self.hass.states.get(haid)
        return watts(getattr(st, "state", None), (getattr(st, "attributes", None) or {}).get("unit_of_measurement"))

    async def _async_pompes(self) -> float | None:
        """Une pompe designee. Un PASSAGE se compte de la puissance qui monte a celle qui retombe (`pompe.avancer`) ;
        une marche plus longue que d'ordinaire — trois fois la mediane des quatorze derniers jours, dix minutes tant
        que dix passages ne sont pas connus — se dit UNE fois, retiree quand la pompe s'arrete. Un flotteur designe, haut
        pendant deux minutes alors que la pompe ne tourne pas, se dit de meme. Ordinaire, ou critique si la case est
        cochee. AUCUNE commande n'est envoyee a la pompe. Rend l'instant du prochain jugement."""
        c = self.cfg.get("pompes") or {}
        pompes = c.get("pompes") or {}
        if not c.get("actif") or not pompes:
            return None
        if self._pompes_suivi is None:
            self._pompes_suivi = {}
        if self._pompes_passages is None:
            self._pompes_passages = {}
        if self._pompes_niveau is None:
            self._pompes_niveau = {}
        maintenant = time.time()
        avant = set(self.signales)
        self._purger("pompe:", set(pompes))
        self._purger("niveau:", set(pompes))
        attendus: list = []
        for haid, m in pompes.items():
            nom = self._nom(haid, {})
            suivi, passage = pompe.avancer(self._pompes_suivi.get(haid) or pompe.suivi_neuf(), maintenant,
                                           self._puissance_de(m["puissance"]))
            self._pompes_suivi[haid] = suivi
            passages = self._pompes_passages.setdefault(haid, [])
            if passage is not None:
                passages.append(passage)
                del passages[:-pompe.PASSAGES_MAX]
                self._pompes_a_garder = True
            cle, cle_niveau = "pompe:" + haid, "niveau:" + haid
            en_marche = suivi["debut"] is not None
            if en_marche:
                limite, _ = pompe.limite(passages, maintenant)
                echeance = suivi["debut"] + limite
                if maintenant >= echeance and cle not in self.signales:
                    n = max(1, int((maintenant - suivi["debut"]) // 60))
                    if m.get("critique"):
                        dit = await self._async_prevenir("pompe", (MSG_POMPE_LONGUE, {"nom": nom, "n": n}), motif=nom,
                                                         etiquette=etiquette("veilles", "pompe", haid), critique=True)
                    else:
                        dit = await self._async_prevenir("pompe", (MSG_POMPE_LONGUE, {"nom": nom, "n": n}), motif=nom,
                                                         etiquette=etiquette("veilles", "pompe", haid))
                    if dit:
                        self.signales.add(cle)
                elif cle not in self.signales:
                    attendus.append(echeance)
            elif cle in self.signales:
                self.signales.discard(cle)
                await self.regles.effacer("veilles", "pompe", etiquette("veilles", "pompe", haid),
                                          motif=nom, simuler=self._simule())
            if m.get("niveau"):
                st = self.hass.states.get(m["niveau"])
                haut = str(getattr(st, "state", "")).lower() == "on" and not en_marche
                if pompe.niveau_tenu(self._pompes_niveau, haid, haut, maintenant):
                    if cle_niveau not in self.signales:
                        if m.get("critique"):
                            dit = await self._async_prevenir("pompe", (MSG_POMPE_NIVEAU, {"nom": nom}), motif=nom,
                                                             etiquette=etiquette("veilles", "niveau", haid), critique=True)
                        else:
                            dit = await self._async_prevenir("pompe", (MSG_POMPE_NIVEAU, {"nom": nom}), motif=nom,
                                                             etiquette=etiquette("veilles", "niveau", haid))
                        if dit:
                            self.signales.add(cle_niveau)
                elif haut and cle_niveau not in self.signales:
                    attendus.append(self._pompes_niveau[haid] + pompe.DELAI_NIVEAU_S)
                elif not haut and cle_niveau in self.signales and str(getattr(st, "state", "")).lower() == "off":
                    # Le flotteur est retombe : ce qui avait ete dit est regle.
                    self.signales.discard(cle_niveau)
                    await self.regles.effacer("veilles", "pompe", etiquette("veilles", "niveau", haid),
                                              motif=nom, simuler=self._simule())
        if self.signales != avant:
            await self._async_garder()
        return min(attendus) if attendus else None

    async def _async_compresseurs(self) -> float | None:
        """Le compresseur d'un frigo, lu a la prise qui l'alimente (lot B2, ADR 0403, M2). Une MARCHE se compte de la
        puissance qui monte a celle qui retombe (`compresseur.avancer`) ; la prise allumee dont la puissance n'a pas
        monte depuis `repos_h` heures (trois d'emblee) dit « aucun cycle », une marche qui dure `marche_h` heures (deux)
        dit « sans pause » — chacune UNE fois par episode, retiree quand le compresseur reprend sa vie normale.
        Ordinaire, ou critique si la mesure de froid l'est. Une prise ETEINTE ne dit rien et retire ce qui avait ete dit ;
        une prise ou une puissance muette non plus. AUCUNE commande n'est envoyee. Rend l'instant du prochain jugement."""
        f = self.cfg.get("froid") or {}
        liees = {h: m for h, m in (f.get("mesures") or {}).items() if m.get("prise") and m.get("puissance")} if f.get("actif") else {}
        avant = set(self.signales)
        self._purger("compresseur-repos:", set(liees))
        self._purger("compresseur-marche:", set(liees))
        for table in (self._compresseurs_suivi, self._compresseurs_passages, self._compresseurs_depuis):
            for haid in [h for h in (table or {}) if h not in liees]:
                del table[haid]
                if table is not self._compresseurs_suivi:
                    self._compresseurs_a_garder = True
        if not liees:
            if self.signales != avant:
                await self._async_garder()
            return None
        if self._compresseurs_suivi is None:
            self._compresseurs_suivi = {}
        if self._compresseurs_passages is None:
            self._compresseurs_passages = {}
        if self._compresseurs_depuis is None:
            self._compresseurs_depuis = {}
        maintenant = time.time()
        attendus: list = []
        for haid, m in liees.items():
            nom = self._nom(haid, {})
            repos_h = m.get("repos_h", compresseur.REPOS_H_DEFAUT)
            marche_h = m.get("marche_h", compresseur.MARCHE_H_DEFAUT)
            allumee = compresseur.etat_de_prise(getattr(self.hass.states.get(m["prise"]), "state", None))
            w = self._puissance_de(m["puissance"])
            suivi, marche = compresseur.avancer(self._compresseurs_suivi.get(haid) or compresseur.suivi_neuf(),
                                                maintenant, w, allumee)
            self._compresseurs_suivi[haid] = suivi
            lisible = allumee is True and w is not None
            if lisible and haid not in self._compresseurs_depuis:
                self._compresseurs_depuis[haid] = maintenant
                self._compresseurs_a_garder = True
            passages = self._compresseurs_passages.setdefault(haid, [])
            if marche is not None:
                passages.append(marche)
                self._compresseurs_a_garder = True
            passages[:] = [p for p in passages if p["fin"] >= maintenant - compresseur.FENETRE_S][-compresseur.PASSAGES_MAX:]
            cle_repos, cle_marche = "compresseur-repos:" + haid, "compresseur-marche:" + haid
            if allumee is False:
                # Coupee a la main : qui l'a coupee le sait. Ce qui avait ete dit n'a plus lieu d'etre.
                if cle_repos in self.signales:
                    self.signales.discard(cle_repos)
                    await self.regles.effacer("veilles", "compresseur", etiquette("veilles", "compresseur-repos", haid),
                                              motif=nom, simuler=self._simule())
                if cle_marche in self.signales:
                    self.signales.discard(cle_marche)
                    await self.regles.effacer("veilles", "compresseur", etiquette("veilles", "compresseur-marche", haid),
                                              motif=nom, simuler=self._simule())
                continue
            if not lisible:
                continue
            en_marche = suivi["debut"] is not None
            verdict = compresseur.jugement(suivi, maintenant, repos_h, marche_h)
            if verdict == "repos" and cle_repos not in self.signales:
                n = compresseur.heures_ecoulees(suivi["repos_depuis"], maintenant, repos_h)
                if await self._async_prevenir("compresseur", (MSG_COMPRESSEUR_REPOS, {"nom": nom, "n": n}), motif=nom,
                                              etiquette=etiquette("veilles", "compresseur-repos", haid),
                                              critique=bool(m.get("critique"))):
                    self.signales.add(cle_repos)
            elif en_marche and cle_repos in self.signales:
                self.signales.discard(cle_repos)
                await self.regles.effacer("veilles", "compresseur", etiquette("veilles", "compresseur-repos", haid),
                                          motif=nom, simuler=self._simule())
            if verdict == "marche" and cle_marche not in self.signales:
                n = compresseur.heures_ecoulees(suivi["debut"], maintenant, marche_h)
                if await self._async_prevenir("compresseur", (MSG_COMPRESSEUR_MARCHE, {"nom": nom, "n": n}), motif=nom,
                                              etiquette=etiquette("veilles", "compresseur-marche", haid),
                                              critique=bool(m.get("critique"))):
                    self.signales.add(cle_marche)
            elif not en_marche and cle_marche in self.signales:
                self.signales.discard(cle_marche)
                await self.regles.effacer("veilles", "compresseur", etiquette("veilles", "compresseur-marche", haid),
                                          motif=nom, simuler=self._simule())
            quand = compresseur.echeance(suivi, repos_h, marche_h)
            deja = cle_marche in self.signales if en_marche else cle_repos in self.signales
            if quand is not None and not deja:
                attendus.append(quand)
        if self.signales != avant:
            await self._async_garder()
        return min(attendus) if attendus else None

    # ── Les piles ──────────────────────────────────────────────────────────
    async def _async_batteries(self) -> None:
        b = self.cfg.get("batterie") or {}
        if not b.get("actif"):
            return
        etats = self._tous_les_etats()
        exclues = await self._piles_exclues(etats)
        seuil = b.get("seuil", DEFAUT["batterie"]["seuil"])
        avant = set(self.signales)
        suivies = [h for h in capteurs_de(etats, "battery") if h not in exclues]
        self._purger("bat:")
        # Ecartee (masquee, sans appareil, rechargeable…), une pile n'est plus relue : sa cle ne se rearmerait jamais,
        # meme pile changee (ADR 0423).
        self.signales -= {"bat:" + haid for haid in exclues}
        for haid in suivies:
            cle = "bat:" + haid
            deja = cle in self.signales
            if haid.startswith("binary_sensor."):
                # Une pile binaire : `on` = faible, `off` = changee. Le reste —
                # un silence — ne dit rien (audit du 19/10, M2 et M3).
                brut = str(getattr(etats.get(haid), "state", "")).lower()
                # La cle seulement si c'est parti (relecture du lot 2, point
                # 4) : un telephone pas encore pret ne fait rien perdre.
                if brut == "on" and not deja:
                    if await self._async_prevenir(
                            "batterie", (MSG_PILE_FAIBLE, {"nom": self._nom(haid, etats)}), motif="faible"):
                        self.signales.add(cle)
                elif brut == "off" and deja:
                    self.signales.discard(cle)
                continue
            valeur = nombre(etats.get(haid))
            if valeur is None:
                # Muette : elle ne rearme pas (audit du 19/10, M2).
                continue
            if en_dessous(valeur, seuil, deja, inclus=True):
                if not deja and await self._async_prevenir(
                        "batterie", (MSG_PILE, {"nom": self._nom(haid, etats), "v": int(valeur)}),
                        motif=("{v} %", {"v": int(valeur)})):
                    self.signales.add(cle)
            elif deja:
                # Pile changee : on redevient capable de prevenir.
                self.signales.discard(cle)
        if self.signales != avant:
            await self._async_garder()

    async def _piles_exclues(self, etats: dict) -> set:
        """Les piles que l'ecran ne montre pas sur la carte Piles
        (`pilesDeLaMaison`, piles.js), donc que la veille ne dit pas non plus
        (audit du 19/10, M3) : masquees ou desactivees, les telephones
        (`mobile_app`), les batteries rechargeables (un robot, ce que
        l'appareil charge, un onduleur), la batterie de la maison (le role
        `batSoc` d'Energie) ; une pile sans APPAREIL PHYSIQUE (audit du 19/10,
        M13 : un `min_max` « pile la plus basse » ou un modele sans appareil
        redisait une pile deja comptee) ; et une pile binaire d'un appareil qui
        a deja une pile chiffree. Un registre illisible n'ecarte que la
        batterie de la maison : mieux vaut une pile de trop qu'une de moins."""
        piles = capteurs_de(etats, "battery")
        exclues = set(await self._batterie_maison(etats))
        try:
            from homeassistant.helpers import entity_registry as er

            entrees = {e.entity_id: e for e in er.async_get(self.hass).entities.values()}
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia veilles : registre illisible, les piles ne sont pas triees", exc_info=True)
            return exclues
        par_appareil: dict[str, list] = {}
        classes: dict[str, Any] = {}
        for haid, e in entrees.items():
            if getattr(e, "device_id", None):
                par_appareil.setdefault(e.device_id, []).append(haid)
            attrs = getattr(etats.get(haid), "attributes", None) or {}
            classes[haid] = (attrs.get("device_class") or getattr(e, "device_class", None)
                             or getattr(e, "original_device_class", None))
        appareils_maison = {getattr(entrees.get(h), "device_id", None) for h in exclues} - {None}
        chiffrees: set = set()
        for haid in piles:
            e = entrees.get(haid)
            if e is None:
                # Inconnue du registre (YAML, un modele) : sans appareil, comme
                # a l'ecran (audit du 19/10, M13), elle ne compte pas.
                exclues.add(haid)
                continue
            appareil = getattr(e, "device_id", None)
            if (getattr(e, "hidden_by", None) is not None or getattr(e, "disabled_by", None) is not None
                    or getattr(e, "platform", None) in ("mobile_app",) + ONDULEURS
                    or not appareil or appareil in appareils_maison
                    or _rechargeable(par_appareil.get(appareil, []), classes)):
                exclues.add(haid)
            elif haid.startswith("sensor."):
                chiffrees.add(appareil)
        try:
            from homeassistant.helpers import device_registry as dr

            appareils = dr.async_get(self.hass)
        except Exception:  # noqa: BLE001
            appareils = None
        for haid in piles:
            if haid in exclues:
                continue
            appareil = getattr(entrees.get(haid), "device_id", None)
            try:
                fiche = appareils.async_get(appareil) if appareils is not None and appareil else None
            except Exception:  # noqa: BLE001
                fiche = None
            # Un appareil de SERVICE n'est pas physique (C16) : ni sa pile
            # chiffree (audit du 19/10, M13), ni son binaire.
            if (str(getattr(fiche, "entry_type", None) or "").endswith("service")
                    or (haid.startswith("binary_sensor.") and appareil in chiffrees)):
                exclues.add(haid)
        return exclues

    async def _batterie_maison(self, etats: dict) -> set:
        """La batterie de la maison et ses piles, comme l'ecran la trouve
        (`enHaids().batSoc`, state.js) : la fiche Energie d'abord
        (`loggia_energyHaids`, sinon `loggia_entities`), et des qu'elle nomme
        la famille de la batterie, elle seule ; sinon le tableau de bord
        Energie de Home Assistant — les piles de l'appareil de sa batterie."""
        famille = ("batNow", "batSoc", "batChargeNow", "batDechargeNow")
        fiche = await self.store.async_get_shared("loggia_energyHaids", None)
        if not isinstance(fiche, dict):
            entites = await self.store.async_get_shared("loggia_entities", None)
            fiche = entites.get("energy") if isinstance(entites, dict) else None
        if isinstance(fiche, dict) and any(k in fiche for k in famille):
            soc = fiche.get("batSoc")
            return {soc} if est_entite(soc) else set()
        try:
            from homeassistant.components.energy.data import async_get_manager

            prefs = (await async_get_manager(self.hass)).data or {}
            from homeassistant.helpers import entity_registry as er

            reg = er.async_get(self.hass)
            sources = [s for s in (prefs.get("energy_sources") or [])
                       if isinstance(s, dict) and s.get("type") == "battery"]
            # Le niveau que Home Assistant NOMME (`stat_soc`, chantier G3, ADR 0302) : l'ecran le
            # prend avant le voisin — il est a l'energie, ou que soit son appareil.
            nommes = {s.get("stat_soc") for s in sources if est_entite(s.get("stat_soc"))}
            compteurs = [s.get(k) for s in sources
                         for k in ("stat_energy_from", "stat_energy_to", "stat_rate", "stat_soc")]
            appareils = {getattr(reg.async_get(c), "device_id", None) for c in compteurs if isinstance(c, str)}
            appareils.discard(None)
            if not appareils:
                return nommes
            return nommes | {h for h in capteurs_de(etats, "battery")
                             if getattr(reg.async_get(h), "device_id", None) in appareils}
        except Exception:  # noqa: BLE001
            # Pas de tableau Energie (ou illisible) : pas de batterie de la maison.
            return set()

    # ── Les consommables (ADR 0006) ────────────────────────────────────────
    async def _async_consommables(self) -> None:
        c = self.cfg.get("consommables") or {}
        if not c.get("actif"):
            return
        # Seulement ce qui a ete DESIGNE : la veille n'inspecte aucun nom.
        avant = set(self.signales)
        designes = [h for h in (c.get("capteurs") or []) if isinstance(h, str)]
        self._purger("conso:", designes)
        for haid in designes:
            st = self.hass.states.get(haid)
            valeur = nombre(st)
            if valeur is None:
                # Muet : ni alerte ni rearmement (audit du 19/10, M2).
                continue
            cle = "conso:" + haid
            deja = cle in self.signales
            if en_dessous(valeur, c.get("seuil", 10), deja):
                if not deja:
                    unite = str((getattr(st, "attributes", None) or {}).get("unit_of_measurement") or "").strip()
                    reste = ("%g %s" % (valeur, unite)).strip()
                    # La cle seulement si c'est parti (relecture du lot 2, point 4).
                    if await self._async_prevenir(
                            "consommables", (MSG_CONSO, {"nom": self._nom(haid, {haid: st}), "reste": reste}),
                            motif=reste):
                        self.signales.add(cle)
            elif deja:
                # Remplace : on redevient capable de prevenir.
                self.signales.discard(cle)
        if self.signales != avant:
            await self._async_garder()

    # ── L'entretien du poele (ADR 0308) ─────────────────────────────────────
    def _compteurs_entretien(self) -> list:
        """Les compteurs d'entretien des poeles, reconnus a leur identifiant
        stable (chauffage_familles.capteur_poele), jamais a leur nom. Un
        registre illisible n'en connait aucun : ce n'est pas un danger."""
        try:
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
        except Exception:  # noqa: BLE001
            return []
        return sorted(str(e.entity_id) for e in entrees
                      if getattr(e, "disabled_by", None) is None
                      and capteur_poele(str(e.entity_id).split(".", 1)[0], getattr(e, "platform", None),
                                        getattr(e, "unique_id", None)) == "entretien")

    async def _async_entretien(self) -> None:
        """Sous le seuil deux passages de suite : la cle, que le rail lit. Rien
        au telephone. Revenu franchement au-dessus (l'entretien fait, le compteur
        reparti), elle s'en va."""
        avant = set(self.signales)
        self._purger("entretien:")
        bas = set()
        for haid in self._compteurs_entretien():
            valeur = nombre(self.hass.states.get(haid))
            if valeur is None:
                # Muet : ni signal ni rearmement.
                continue
            cle = "entretien:" + haid
            deja = cle in self.signales
            if en_dessous(valeur, SEUIL_ENTRETIEN, deja, inclus=True):
                if deja:
                    continue
                if haid in self._entretien_bas:
                    self.signales.add(cle)
                else:
                    bas.add(haid)
            elif deja:
                self.signales.discard(cle)
        self._entretien_bas = frozenset(bas)
        if self.signales != avant:
            await self._async_garder()

    # ── La sauvegarde ratee (ADR 0384) ─────────────────────────────────────
    def _entites_sauvegarde(self) -> dict[str, str]:
        """{cle de traduction: entity_id} des capteurs de la plateforme `backup`,
        lus au REGISTRE — jamais a leur nom. Un registre illisible n'en connait
        aucun : pas de verdict."""
        try:
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
        except Exception:  # noqa: BLE001
            return {}
        return {str(e.translation_key): str(e.entity_id) for e in entrees
                if getattr(e, "platform", None) == PLATEFORME_SAUVEGARDE
                and getattr(e, "disabled_by", None) is None
                and getattr(e, "translation_key", None) in (CLE_TENTEE, CLE_REUSSIE, CLE_GESTIONNAIRE)}

    async def _async_sauvegarde(self) -> None:
        """Une sauvegarde automatique ratee, UNE fois, aux administrateurs. La cle
        `sauvegarde:<tentative>` ne se pose que si l'envoi est parti, et se rearme
        quand l'echec n'est plus vrai (une reussite plus recente). Un etat muet ne
        rearme rien ; une sauvegarde en cours ne change rien non plus."""
        if self._arrete or not (self.cfg.get("sauvegarde") or {}).get("actif"):
            return
        ids = self._entites_sauvegarde()
        haid = ids.get(CLE_TENTEE)
        if not haid:
            return
        avant = set(self.signales)
        self._purger("sauvegarde:")
        tentee = _instant_iso(self.hass.states.get(haid))
        reussie_etat = self.hass.states.get(ids.get(CLE_REUSSIE, ""))
        gestionnaire = self.hass.states.get(ids.get(CLE_GESTIONNAIRE, ""))
        etat = str(getattr(gestionnaire, "state", "")).strip().lower() if gestionnaire is not None else None
        # Muet : la tentative, la reussite ou le gestionnaire ne disent rien —
        # ni signal ni rearmement. Une reussite « unknown » veut dire « jamais » (Home
        # Assistant), comme sur l'ecran ; « unavailable », rien.
        muet = (tentee is None
                or (reussie_etat is not None and str(getattr(reussie_etat, "state", "")).strip().lower() == "unavailable")
                or (etat is not None and etat in MUETS))
        if muet or etat not in (None, "idle"):
            if self.signales != avant:
                await self._async_garder()
            return
        reussie = _instant_iso(reussie_etat)
        cle = "sauvegarde:" + haid
        deja = cle in self.signales
        ratee = sauvegarde_ratee(tentee, reussie, etat)
        if ratee and not deja:
            simule = self._simule()
            # Deux phrases, deux constantes : la garde des textes lit chaque envoi.
            # Une etiquette stable (lot B, ADR 0402) : la reussite qui suit retire cette notification.
            marque = etiquette("veilles", "sauvegarde", haid)
            if tentee_de_nuit(tentee, self._maintenant()):
                parti = await self.regles.prevenir("veilles", "sauvegarde", MSG_SAUVEGARDE, motif=haid,
                                                   simuler=simule, pour="admins", etiquette=marque)
            else:
                parti = await self.regles.prevenir("veilles", "sauvegarde", MSG_SAUVEGARDE_ANCIENNE, motif=haid,
                                                   simuler=simule, pour="admins", etiquette=marque)
            # La cle seulement si c'est parti : un telephone pas encore pret ne fait rien perdre.
            if parti:
                self.signales.add(cle)
        elif not ratee and deja:
            self.signales.discard(cle)
            # Une sauvegarde reussie depuis : l'echec n'a plus lieu d'etre affiche (lot B, ADR 0402).
            await self.regles.effacer("veilles", "sauvegarde", etiquette("veilles", "sauvegarde", haid),
                                      motif=haid, simuler=self._simule())
        if self.signales != avant:
            await self._async_garder()

    async def _lire_sauvegardes(self) -> dict | None:
        """Ce que le gestionnaire de sauvegardes de Home Assistant sait, au format de `backup/info` : les
        sauvegardes, les emplacements en erreur, leurs noms. None s'il ne se lit pas (composant absent,
        interface changée) : on ne dit rien et on ne réarme rien. Le format n'a pas été vérifié sur une
        installation (ADR 0410)."""
        try:
            from homeassistant.components.backup.const import DATA_MANAGER

            gestionnaire = self.hass.data.get(DATA_MANAGER)
            if gestionnaire is None:
                return None
            sauvegardes, erreurs = await gestionnaire.async_get_backups()
            agents = getattr(gestionnaire, "backup_agents", None) or {}
            return {
                "agent_errors": {str(k): str(v) for k, v in (erreurs or {}).items()},
                "backups": [
                    {"backup_id": str(getattr(b, "backup_id", "")), "date": str(getattr(b, "date", "")),
                     "agents": {str(k): {} for k in (getattr(b, "agents", None) or {})},
                     "failed_agent_ids": [str(x) for x in (getattr(b, "failed_agent_ids", None) or [])]}
                    for b in (sauvegardes or {}).values()
                ],
                "noms": {str(k): getattr(a, "name", None) for k, a in agents.items()},
            }
        except Exception:  # noqa: BLE001
            return None

    async def _async_sauvegarde_lieux(self) -> None:
        """Une copie qui n'est pas partie, UNE fois par emplacement, aux administrateurs. La clé
        `sauvegarde-lieu:<emplacement>` ne se pose que si l'envoi est parti, et se réarme quand l'emplacement
        n'est plus en défaut (la sauvegarde suivante y est arrivée, il répond de nouveau). Un état illisible ne
        réarme rien."""
        if self._arrete or not (self.cfg.get("sauvegarde") or {}).get("actif"):
            return
        info = await self._lire_sauvegardes()
        if info is None:
            return
        from .sauvegarde_lieux import lieux_a_signaler

        a_dire, vus = lieux_a_signaler(info, self._lieux_vus)
        self._lieux_vus = vus
        avant = set(self.signales)
        for agent, nom in a_dire.items():
            cle = "sauvegarde-lieu:" + agent
            if cle in self.signales:
                continue
            marque = etiquette("veilles", "sauvegarde-lieu", agent)
            parti = await self.regles.prevenir("veilles", "sauvegarde-lieu", (MSG_SAUVEGARDE_LIEU, {"lieu": nom}),
                                               motif=agent, simuler=self._simule(), pour="admins", etiquette=marque)
            # La cle seulement si c'est parti : un telephone pas encore pret ne fait rien perdre.
            if parti:
                self.signales.add(cle)
        for cle in [c for c in self.signales if c.startswith("sauvegarde-lieu:")]:
            agent = cle.split(":", 1)[1]
            if agent not in a_dire and agent not in vus:
                self.signales.discard(cle)
                await self.regles.effacer("veilles", "sauvegarde-lieu", etiquette("veilles", "sauvegarde-lieu", agent),
                                          motif=agent, simuler=self._simule())
        if self.signales != avant:
            await self._async_garder()

    # ── La fuite lente de nuit (ADR 0384) ──────────────────────────────────
    async def _compteurs_eau(self) -> list[str]:
        """Les compteurs d'eau du tableau Energie de Home Assistant (`stat_energy_from`
        d'une source `water`) : l'identifiant de la statistique est, dans le cas
        courant, l'entity_id du capteur cumulatif. Pas de tableau, ou illisible :
        aucun compteur."""
        try:
            from homeassistant.components.energy.data import async_get_manager

            prefs = (await async_get_manager(self.hass)).data or {}
        except Exception:  # noqa: BLE001
            return []
        trouves = []
        for source in prefs.get("energy_sources") or []:
            if isinstance(source, dict) and source.get("type") == "water":
                haid = source.get("stat_energy_from")
                if est_entite(haid) and haid not in trouves:
                    trouves.append(haid)
        return sorted(trouves)

    async def _points_compteur(self, haid: str, debut: float) -> list | None:
        """L'historique du compteur, de `debut` a `debut` + quatre heures :
        [(t_epoch, valeur)], la valeur au debut comprise (`include_start_time_state`).
        None s'il ne se lit pas — dit une fois, pas a chaque nuit."""
        from datetime import datetime, timezone
        from functools import partial

        try:
            from homeassistant.components.recorder import get_instance, history

            lus = await get_instance(self.hass).async_add_executor_job(partial(
                history.state_changes_during_period, self.hass,
                datetime.fromtimestamp(debut, timezone.utc),
                datetime.fromtimestamp(debut + 3600 * HEURES_FUITE, timezone.utc),
                haid, no_attributes=True, include_start_time_state=True))
        except Exception:  # noqa: BLE001
            if not self._historique_dit:
                self._historique_dit = True
                _LOGGER.warning("Loggia veilles : historique du compteur d'eau illisible, "
                                "pas de veille de fuite", exc_info=True)
            return None
        self._historique_dit = False
        points = []
        for e in (lus or {}).get(haid, []):
            quand = getattr(e, "last_updated", None)
            valeur = nombre(e)
            if quand is not None and valeur is not None:
                points.append((quand.timestamp(), valeur))
        return points

    async def _async_fuite(self, rattrapage: bool = False) -> None:
        """Le passage de cinq heures (au demarrage, entre 05:00 et 08:00) : le
        compteur d'eau a-t-il avance dans chacune des quatre heures de 01:00 a
        05:00 ? UNE fois par nuit ; la cle `fuite:<compteur>` ne se pose que si
        l'envoi est parti, et s'en va apres une nuit sans fuite. Rien ne se ferme."""
        if self._arrete or not (self.cfg.get("fuite_nuit") or {}).get("actif"):
            return
        maintenant = self._maintenant()
        if not (maintenant.hour == HEURE_VERDICT or (rattrapage and HEURE_VERDICT <= maintenant.hour < FIN_RATTRAPAGE_H)):
            return
        debut = maintenant.replace(hour=DEBUT_NUIT_H, minute=0, second=0, microsecond=0).timestamp()
        # Une nuit de changement d'heure peut etre trop courte : pas de verdict sur le futur.
        if maintenant.timestamp() < debut + 3600 * HEURES_FUITE:
            return
        compteurs = await self._compteurs_eau()
        avant = set(self.signales)
        self._purger("fuite:")
        for haid in compteurs:
            verdict = fuite_nocturne(await self._points_compteur(haid, debut), debut)
            cle = "fuite:" + haid
            deja = cle in self.signales
            if verdict is True and not deja:
                if await self.regles.prevenir("veilles", "fuite", (MSG_FUITE, {"nom": self._nom(haid, {})}),
                                              motif=haid, simuler=self._simule(), pour="presents"):
                    self.signales.add(cle)
            elif verdict is False and deja:
                self.signales.discard(cle)
        if self.signales != avant:
            await self._async_garder()

    # ── Le tarif ───────────────────────────────────────────────────────────
    async def _async_creuses(self) -> None:
        c = self.cfg.get("creuses") or {}
        if not c.get("actif") or not c.get("entite"):
            return
        st = self.hass.states.get(c["entite"])
        if st is None:
            return
        valeur = str(getattr(st, "state", "")).strip().lower()
        attendu = str(c.get("valeur") or "").strip().lower()
        if not attendu:
            return
        dedans = valeur == attendu
        if dedans and not self.creuses_en_cours:
            self.creuses_en_cours = True
            await self._async_prevenir(
                "creuses", MSG_CREUSES,
                motif=attendu)
            prises = c.get("prises") or []
            if prises:
                await self._async_service("homeassistant", "turn_on", prises,
                                          regle="creuses", quoi="allumer", motif=attendu)
        elif not dedans:
            self.creuses_en_cours = False

    # ── Le monoxyde de carbone chiffre (ADR 0251) ──────────────────────────
    def _capteurs_co(self, etats: dict) -> list:
        """Les capteurs de monoxyde CHIFFRES, sur un appareil PHYSIQUE (C16) :
        ni un modele, ni un service. En ppm, ou dans une unite qui s'y ramene —
        mg/m3, ug/m3, ppb (G1-D6, ADR 0300 ; `unite_co`, la regle de l'ecran) ;
        dans une autre, rien ne dit des ppm. Un registre illisible les garde
        tous : mieux vaut un capteur de trop qu'un danger tu."""
        cibles = [h for h in capteurs_de(etats, "carbon_monoxide") if h.startswith("sensor.")
                  and unite_co((getattr(etats.get(h), "attributes", None) or {}).get("unit_of_measurement")) is not None]
        if not cibles:
            return []
        try:
            from homeassistant.helpers import device_registry as dr
            from homeassistant.helpers import entity_registry as er

            entites = er.async_get(self.hass)
            appareils = dr.async_get(self.hass)
            entites.async_get("sensor.loggia")  # lisible ?
        except Exception:  # noqa: BLE001
            return cibles

        def physique(haid: str) -> bool:
            e = entites.async_get(haid)
            appareil = getattr(e, "device_id", None) if e is not None else None
            if not appareil:
                return False
            try:
                fiche = appareils.async_get(appareil)
            except Exception:  # noqa: BLE001
                fiche = None
            return not str(getattr(fiche, "entry_type", None) or "").endswith("service")
        return [h for h in cibles if physique(h)]

    async def _co_tait(self) -> bool:
        """La categorie « co » decochee dans Parametres > Alertes : rien ne
        part (ADR 0250, une categorie decochee coupe tout)."""
        cfg = await self.store.async_get_shared(CLE_ALERTES, None)
        cats = cfg.get("categories") if isinstance(cfg, dict) else None
        return isinstance(cats, dict) and cats.get("co") is False

    async def _async_co(self) -> None:
        etats = self._tous_les_etats()
        cibles = self._capteurs_co(etats)
        avant = set(self.signales)
        self._purger("co:")
        tait = await self._co_tait()
        for haid in cibles:
            # En ppm, quelle que soit l'unite du capteur (G1-D6) : le seuil et le message parlent en ppm.
            st = etats.get(haid)
            valeur = vers_ppm_co(nombre(st), (getattr(st, "attributes", None) or {}).get("unit_of_measurement"))
            if valeur is None:
                # Muet : ni alerte ni rearmement.
                continue
            cle = "co:" + haid
            deja = cle in self.signales
            if au_dessus(valeur, SEUIL_CO, deja):
                # La cle seulement si c'est parti : un telephone pas encore pret ne fait rien perdre.
                # Arrondi VERS LE HAUT : 35,4 ppm est un danger, « 35 ppm » ne le dirait pas.
                v = math.ceil(valeur)
                if not deja and not tait and await self.regles.prevenir(
                        "veilles", "co", (MSG_CO, {"nom": self._nom(haid, etats), "v": v}),
                        titre=TITRE, critique=True, motif=("{v} ppm", {"v": v}), simuler=self._simule(),
                        pour="tous"):
                    self.signales.add(cle)
            elif deja:
                self.signales.discard(cle)
        if self.signales != avant:
            await self._async_garder()

    # ── Le rappel de collecte (ADR 0301) ───────────────────────────────────
    def _maintenant(self):
        from homeassistant.util import dt as dt_util

        return dt_util.now()

    def _poser_collecte(self) -> None:
        """Le rendez-vous du soir, repose a chaque reabonnement : l'heure a pu
        changer, le rappel a pu s'eteindre."""
        if self._rdv_collecte is not None:
            try:
                self._rdv_collecte()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : rendez-vous de la collecte deja retire")
            self._rdv_collecte = None
        c = self.cfg.get("collecte") or {}
        if self._arrete or not c.get("actif"):
            return
        from homeassistant.helpers.event import async_track_time_change

        hhmm = collecte.heure_de(c.get("heure")) or collecte.HEURE_DEFAUT
        self._rdv_collecte = async_track_time_change(self.hass, self._sur_heure_collecte,
                                                     hour=int(hhmm[:2]), minute=int(hhmm[3:]), second=0)

    @callback
    def _sur_heure_collecte(self, _now) -> None:
        self.hass.async_create_task(self._async_collecte())

    async def _async_collecte(self, rattrapage: bool = False) -> bool:
        """La veille au soir : ce qui passe demain, aux personnes a la maison.
        Jamais deux fois ; rien si c'est deja sorti ; au demarrage, seulement
        dans les trois heures qui suivent l'heure."""
        c = self.cfg.get("collecte") or {}
        if self._arrete or not c.get("actif"):
            return False
        if self._verrou_collecte is None:
            import asyncio

            self._verrou_collecte = asyncio.Lock()
        async with self._verrou_collecte:
            return await self._async_collecte_seul(c, rattrapage)

    async def _async_collecte_seul(self, c: dict[str, Any], rattrapage: bool) -> bool:
        """Le corps du rappel, sous le verrou."""
        from datetime import timedelta

        maintenant = self._maintenant()
        if rattrapage and not collecte.dans_la_fenetre(maintenant, c.get("heure")):
            return False
        demain = (maintenant + timedelta(days=1)).date()
        cle = demain.isoformat()
        etat = collecte.etat_de(await self.store.async_get_shared(collecte.CLE_ETAT, None))
        if cle in (etat["rappele"], etat["sorti"]):
            return False
        if self._simule() and cle in (self._collecte_simulee or set()):
            return False
        types = await self._types_collecte(maintenant, demain, c.get("source"))
        if not types:
            return False
        return await self._async_rappel_collecte(types, cle)

    async def _async_rappel_collecte(self, types: str, cle: str) -> bool:
        """L'envoi, avec son bouton ; retenu (persiste) seulement s'il est parti."""
        boutons = {"actions": [{"action": collecte.action_sorti(cle),
                                "title": traduire(BOUTON_SORTI, langue_serveur(self.hass))}]}
        simule = self._simule()
        parti = await self.regles.prevenir("veilles", "collecte", (MSG_COLLECTE, {"types": types}), motif=cle,
                                           data=boutons, simuler=simule, pour="presents",
                                           etiquette=etiquette("veilles", "collecte", cle))
        if parti and simule:
            # Observer sans agir : retenu en memoire seulement (relecture du
            # 30/10, point 4) — le vrai rappel reste possible ce soir.
            self._collecte_simulee = (self._collecte_simulee or set()) | {cle}
        elif parti:
            await self._ecrire_collecte(lambda brut: collecte.poser_rappel(brut, cle))
        return parti

    def _plateformes(self):
        """`plateforme(entity_id)` d'apres le registre ; un registre illisible
        ne connait aucune plateforme, et le nom prend le relais."""
        try:
            from homeassistant.helpers import entity_registry as er

            registre = er.async_get(self.hass)
            registre.async_get("sensor.loggia")  # lisible ?
        except Exception:  # noqa: BLE001
            return lambda _h: None

        def plateforme(haid: str):
            e = registre.async_get(haid)
            return getattr(e, "platform", None) if e is not None else None
        return plateforme

    def _sources_collecte(self, source: Any) -> tuple[str | None, list[str]]:
        """(calendrier, capteurs) : la source choisie dans Parametres si elle
        existe, sinon la decouverte — un calendrier d'abord."""
        if isinstance(source, str) and source and self.hass.states.get(source) is not None:
            return (source, []) if source.startswith("calendar.") else (None, [source])
        plateforme = self._plateformes()
        entrees = []
        try:
            for domaine in ("calendar", "sensor"):
                for haid in self.hass.states.async_entity_ids(domaine):
                    st = self.hass.states.get(haid)
                    attrs = getattr(st, "attributes", None) or {}
                    entrees.append((haid, attrs.get("friendly_name"), plateforme(haid), attrs,
                                    getattr(st, "state", None)))
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Loggia veilles : etats illisibles pour la collecte", exc_info=True)
            return None, []
        return collecte.source(collecte.sources(entrees))

    async def _types_collecte(self, maintenant, demain, source: Any) -> str:
        """Ce qui passe demain, en texte : « Verre, Recyclables » ; '' sinon."""
        calendrier, capteurs = self._sources_collecte(source)
        noms: list[str] = []
        if calendrier:
            from datetime import datetime, time as heure, timedelta

            # La journee de demain, dans le fuseau de la maison.
            debut = datetime.combine(demain, heure.min, tzinfo=maintenant.tzinfo)
            try:
                rep = await self.hass.services.async_call(
                    "calendar", "get_events",
                    {"entity_id": calendrier, "start_date_time": debut.isoformat(),
                     "end_date_time": (debut + timedelta(days=1)).isoformat()},
                    blocking=True, return_response=True)
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : %s illisible pour la collecte", calendrier, exc_info=True)
                return ""
            evenements = ((rep or {}).get(calendrier) or {}).get("events") if isinstance(rep, dict) else None
            noms = collecte.types_du_jour(evenements, demain)
        elif capteurs:
            lus = []
            for haid in capteurs:
                st = self.hass.states.get(haid)
                if st is None:
                    continue
                lus.append((self._nom(haid, {haid: st}),
                            collecte.lire_capteur(getattr(st, "state", None), getattr(st, "attributes", None) or {},
                                                  maintenant.date())))
            # Les capteurs dont le passage tombe DEMAIN (relecture du 30/10,
            # point 3) : le verre d'aujourd'hui ne cache pas le papier de demain.
            noms = collecte.types_des_capteurs(lus, demain)
        return ", ".join(noms)

    async def _ecrire_collecte(self, changer) -> dict[str, str]:
        """La partie commune, sous le verrou du magasin ; les ecrans relisent."""
        etat = await self.store.async_modifier_shared(collecte.CLE_ETAT, changer)
        signaler = getattr(self.store, "signaler_communes", None)
        if callable(signaler):
            signaler([collecte.CLE_ETAT])
        return etat

    async def async_sorti(self, jour: Any, sorti: Any) -> dict[str, str]:
        """« C'est sorti », du bandeau de l'Accueil (`loggia/collecte/sorti`,
        ouvert a tout compte : sortir les bacs n'est pas un privilege) ou du
        bouton de la notification. Le meme endroit pour les deux."""
        cle = collecte.date_iso(jour)
        if cle is None:
            raise ValueError("date : AAAA-MM-JJ")
        etat = await self._ecrire_collecte(lambda brut: collecte.poser_sorti(brut, cle, bool(sorti)))
        # Les bacs sont sortis : le rappel de ce jour-la, s'il est parti, disparait des telephones (lot B,
        # ADR 0402). Sans rappel envoye ce jour-la, il n'y a rien a retirer.
        if sorti and isinstance(etat, dict) and etat.get("rappele") == cle:
            await self.regles.effacer("veilles", "collecte", etiquette("veilles", "collecte", cle), motif=cle)
        return etat

    async def _sur_action(self, event) -> None:
        """Le bouton de la notification : il porte le jour du ramassage."""
        cle = collecte.lire_action((getattr(event, "data", None) or {}).get("action"))
        if cle is None or self._arrete:
            return
        await self.async_sorti(cle, True)

    # ── Outils ─────────────────────────────────────────────────────────────
    def _nom(self, haid: str, etats: dict) -> str:
        st = etats.get(haid) or self.hass.states.get(haid)
        attrs = getattr(st, "attributes", None) or {}
        return str(attrs.get("friendly_name") or haid)

    async def _async_prevenir(self, regle: str, message: str, motif: str = "", *, etiquette: str | None = None,
                              critique: bool = False, pour: str = "presents") -> bool:
        """Par le socle : les telephones des personnes a la maison (ADR 0301),
        le service de Parametres > Alertes en repli, et les heures calmes — ces
        veilles ne reveillent personne, elles attendent. En observation, le
        telephone aussi se simule (ADR 0004). `etiquette` : la notification se
        remplace et se retire quand la cause est reglee (lot B). `critique` : ce
        que l'utilisateur a coche — jamais par defaut — passe les heures calmes."""
        if pour == "admins" and critique:
            return await self.regles.prevenir("veilles", regle, message, motif=motif, simuler=self._simule(),
                                              pour="admins", etiquette=etiquette, titre=TITRE, critique=True)
        if pour == "admins":
            return await self.regles.prevenir("veilles", regle, message, motif=motif, simuler=self._simule(),
                                              pour="admins", etiquette=etiquette)
        if critique:
            return await self.regles.prevenir("veilles", regle, message, motif=motif, simuler=self._simule(),
                                              pour="presents", etiquette=etiquette, titre=TITRE, critique=True)
        return await self.regles.prevenir("veilles", regle, message, motif=motif, simuler=self._simule(),
                                          pour="presents", etiquette=etiquette)

    async def _async_service(self, domaine: str, service: str, cibles: list, *,
                             regle: str = "", quoi: str = "", motif: str = "") -> list:
        """Commande par le socle : il ecarte ce qu'une main tient, et note."""
        return await self.regles.agir("veilles", regle, domaine, service, cibles,
                                      quoi=quoi or service, motif=motif,
                                      priorite=PRIORITES.get(regle, 0), simuler=self._simule())

    def _purger(self, prefixe: str, designes=None) -> None:
        """Ne garde de `prefixe` que les cles encore suivies (relecture du lot
        2, point 6) : la limite de MAX_SIGNALES ne jette jamais une vraie cle.

        `designes` : la liste de l'utilisateur fait foi — un capteur qu'on ne
        designe plus sort. Sans elle (les piles, le CO2 decouvert), ne sort
        QUE ce qui n'existe plus : ni etat, ni entree au registre des entites
        (contre-relecture, point A). Au premier passage du demarrage,
        Zigbee2MQTT n'a pas toujours cree ses entites : leur cle etait purgee,
        effacee du disque, et la pile toujours basse repartait au telephone a
        chaque redemarrage. Un registre illisible : on ne sait pas, on garde.

        Une entree DESACTIVEE n'est pas « pas encore creee » (ADR 0423) : Home
        Assistant garde l'entree d'un appareil desactive, et ne lui rendra pas
        d'etat. Sa cle sort ; reactivee et toujours basse, elle se redira."""
        if designes is not None:
            garder = set(designes).__contains__
        else:
            try:
                from homeassistant.helpers import entity_registry as er

                registre = er.async_get(self.hass)
                registre.async_get("sensor.loggia")  # lisible ?
            except Exception:  # noqa: BLE001
                return

            def garder(haid: str) -> bool:
                entree = registre.async_get(haid)
                if entree is not None:
                    return getattr(entree, "disabled_by", None) is None
                return self.hass.states.get(haid) is not None

        self.signales = {k for k in self.signales
                         if not k.startswith(prefixe) or garder(k[len(prefixe):])}

    def _simule(self) -> bool:
        """« Observer sans agir » (audit du 19/10, H3) : les veilles notent ce
        qu'elles feraient, et ne touchent a rien."""
        return bool((self.cfg.get("simulation") or {}).get("actif"))

    def _repartir_de_zero(self) -> None:
        """Du simule au reel, ou l'inverse : la veille repart de ce que la
        maison EST (ADR 0004). Une alerte simulee n'est jamais partie : revenu
        au reel, on doit pouvoir la dire pour de vrai."""
        # L'entretien du poele reste : il ne part nulle part, il n'a rien de simule.
        self.signales = {k for k in self.signales if k.startswith("entretien:")}
        self._depuis_haut, self._chaleur_dite, self._chaleur_rappels = {}, {}, {}
        self._coupure_depuis = {}
        self._pompes_niveau = {}
        self._compresseurs_suivi = {}
        self.creuses_en_cours = False
        self._collecte_simulee = None
        self.regles.relacher("veilles")

    # ── Ce qui a ete signale, sur le disque (audit du 19/10, M2) ───────────
    def _store_etat(self):
        if self._depot is None:
            from homeassistant.helpers.storage import Store

            self._depot = Store(self.hass, VERSION_ETAT, CLE_ETAT)
        return self._depot

    async def _async_lire_etat(self) -> None:
        """Ce qui a ete signale avant l'arret. Illisible ou abime, on repart a
        vide et on le dit : au pire, une alerte de plus."""
        try:
            brut = await self._store_etat().async_load()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : etat illisible, on repart a vide")
            brut = None
        liste = brut.get("signales") if isinstance(brut, dict) else None
        if not isinstance(liste, list):
            liste = []
        self.signales = {s for s in liste if isinstance(s, str) and s.startswith(PREFIXES_SIGNALES)}
        if len(self.signales) > MAX_SIGNALES:
            self.signales = set(sorted(self.signales)[:MAX_SIGNALES])
        # Les passages des pompes (lot B, M11) : ce que chaque pompe fait d'ordinaire, gardé quatorze jours.
        passages = brut.get("pompes") if isinstance(brut, dict) else None
        maintenant = time.time()
        self._pompes_passages = {h: pompe.passages_propres(v, maintenant) for h, v in list(passages.items())[:MAX_POMPES]
                                 if isinstance(h, str) and h.startswith("switch.")} if isinstance(passages, dict) else {}
        # Le compresseur d'un frigo (lot B2, M2) : ses marches des dernieres 24 h, et depuis quand on l'observe.
        compresseurs = brut.get("compresseurs") if isinstance(brut, dict) else None
        self._compresseurs_passages, self._compresseurs_depuis = {}, {}
        for h, v in list(compresseurs.items())[:MAX_MESURES_FROID] if isinstance(compresseurs, dict) else ():
            if not (isinstance(h, str) and h.startswith("sensor.") and isinstance(v, dict)):
                continue
            self._compresseurs_passages[h] = pompe.passages_propres(v.get("passages"), maintenant, compresseur.FENETRE_S,
                                                                    compresseur.PASSAGES_MAX)
            d = v.get("depuis")
            if isinstance(d, (int, float)) and not isinstance(d, bool) and d == d and d <= maintenant + 60:
                self._compresseurs_depuis[h] = float(d)

    async def _async_garder(self) -> None:
        """Ecrit ce qui a ete signale. Il change rarement — une pile, un CO2 —,
        on l'ecrit donc tout de suite."""
        try:
            ecrit: dict[str, Any] = {"signales": sorted(self.signales)[:MAX_SIGNALES]}
            # Les passages des pompes ne s'ecrivent que s'il y en a : sans pompe designee, l'etat garde sa forme d'avant.
            passages = {h: [[p["debut"], p["fin"]] for p in v] for h, v in (self._pompes_passages or {}).items() if v}
            if passages:
                ecrit["pompes"] = passages
            # Les compresseurs de frigo, de meme : rien d'ecrit tant qu'aucune mesure n'est liee a une prise.
            compresseurs = {h: {"depuis": d, "passages": [[p["debut"], p["fin"]] for p in (self._compresseurs_passages or {}).get(h) or []]}
                            for h, d in (self._compresseurs_depuis or {}).items()}
            if compresseurs:
                ecrit["compresseurs"] = compresseurs
            await self._store_etat().async_save(ecrit)
            self._pompes_a_garder = False
            self._compresseurs_a_garder = False
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Loggia veilles : etat non enregistre")

    # ── Ce que l'interface lit et ecrit ────────────────────────────────────
    async def async_config(self) -> dict[str, Any]:
        return self._config_de(await self.store.async_get_shared(CLE, None))

    def _config_de(self, brut: Any) -> dict[str, Any]:
        """La configuration, defauts compris. Synchrone : `async_enregistrer`
        la rebatit sous le verrou du magasin (lot 15 de l'audit du 03/10)."""
        cfg = {k: dict(v) for k, v in DEFAUT.items()}
        cfg["co2"]["capteurs"] = []
        cfg["co2"]["ventilation"] = []
        cfg["creuses"]["prises"] = []
        cfg["consommables"]["capteurs"] = []
        cfg["chaleur"]["exclues"] = []
        cfg["chaleur"]["seuils"] = {}
        cfg["froid"]["mesures"] = {}
        cfg["pompes"]["pompes"] = {}
        if isinstance(brut, dict):
            for section, valeurs in brut.items():
                if section in cfg and isinstance(valeurs, dict):
                    cfg[section].update(valeurs)
        self._nettoyer(cfg)
        return cfg

    @staticmethod
    def _nettoyer(cfg: dict[str, Any]) -> None:
        """Les listes ne portent que des identifiants d'entite, l'entite du
        tarif aussi, et le drapeau d'observation est un vrai booleen (audit du
        19/10, M24). A la lecture comme a l'ecriture : une configuration deja
        abimee par une version d'avant se relit propre."""
        for section, cle in LISTES:
            cfg[section][cle] = entites_propres(cfg[section].get(cle))
        entite = cfg["creuses"].get("entite")
        cfg["creuses"]["entite"] = entite if est_entite(entite) else ""
        cfg["simulation"] = {"actif": cfg["simulation"].get("actif") is True}
        # Un vrai booleen (ADR 0384) : « oui », 1 ou une liste ne l'allument pas.
        cfg["sauvegarde"] = {"actif": cfg["sauvegarde"].get("actif") is True}
        cfg["fuite_nuit"] = {"actif": cfg["fuite_nuit"].get("actif") is True}
        cfg["chaleur"] = chaleur_propre(cfg["chaleur"])
        cfg["froid"] = froid_propre(cfg["froid"])
        cfg["onduleur"] = onduleur_propre(cfg["onduleur"])
        cfg["pompes"] = pompes_propre(cfg["pompes"])
        cfg["disjoncteur"] = disjoncteur.propre(cfg["disjoncteur"])
        c = cfg["collecte"]
        source = c.get("source")
        cfg["collecte"] = {
            "actif": c.get("actif") is True,
            "heure": collecte.heure_de(c.get("heure")) or collecte.HEURE_DEFAUT,
            "source": source if est_entite(source) and source.startswith(("calendar.", "sensor.")) else "",
        }

    async def async_etat(self) -> dict[str, Any]:
        etats = self._tous_les_etats()
        alertes = await self.store.async_get_shared(CLE_ALERTES, None)
        return {
            "config": self.cfg or await self.async_config(),
            # Ce que la decouverte propose, pour que l'interface n'ait rien a deviner.
            "capteurs_co2": capteurs_de(etats, "carbon_dioxide"),
            "capteurs_batterie": capteurs_de(etats, "battery"),
            # Sans telephone decouvert ni service de repli, ces veilles n'ont
            # personne a qui parler (ADR 0301).
            "notification": bool(str((alertes or {}).get("service") or "").strip())
            or await self.regles.a_qui_parler("presents"),
            "signales": sorted(self.signales),
            # Les pieces que la chaleur surveille, avec leur thermometre du moment (lot B, C4).
            "pieces": self._pieces_pour_ecran(await self._zones_dehors(self._pieces() or {})),
            # Les onduleurs de la maison [{id, nom}] : la case « Critique » ne se montre que s'il y en a un (lot B, M5).
            "onduleurs": self._onduleurs_pour_ecran(),
            # Ce que chaque pompe designee a fait aujourd'hui, et la limite au-dela de laquelle elle est dite trop longue.
            "pompes": self._pompes_pour_ecran(),
            # Le compresseur de chaque frigo lie a une prise : la part de marche sur 24 h, et ce qu'il fait en ce moment.
            "compresseurs": self._compresseurs_pour_ecran(),
            # La charge du disjoncteur (lot D, C17) : sa carte ne se montre que si la souscription ET la mesure du reseau
            # sont connues — sans elles, la veille ne dit rien, et une case a cocher mentirait.
            "disjoncteur": {"kva": await self._async_kva(), "mesure": bool(await self._async_capteurs_disjoncteur())},
            # Les mesures figees et l'instant de leur dernier releve (ADR 0311).
            "figees": await self._figees(),
            # Le rappel de collecte : ce qui a ete dit, ce qui est sorti.
            "collecte": collecte.etat_de(await self.store.async_get_shared(collecte.CLE_ETAT, None)),
            "journal": await self.regles.journal(limite=40, module="veilles"),
        }

    def _pompes_pour_ecran(self) -> dict[str, dict[str, Any]]:
        """{interrupteur: {passages_jour, plus_long_s, limite_s, apprentissage, depuis}} pour chaque pompe designee."""
        from homeassistant.util import dt as dt_util

        pompes = (self.cfg.get("pompes") or {}).get("pompes") or {}
        maintenant = time.time()
        minuit = dt_util.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        sortie = {}
        for haid in pompes:
            passages = (self._pompes_passages or {}).get(haid) or []
            limite, apprentissage = pompe.limite(passages, maintenant)
            jour = pompe.du_jour(passages, minuit)
            depuis = ((self._pompes_suivi or {}).get(haid) or {}).get("debut")
            sortie[haid] = {"passages_jour": jour["n"], "plus_long_s": jour["plus_long_s"], "limite_s": round(limite),
                            "apprentissage": apprentissage, "depuis": depuis}
        return sortie

    def _compresseurs_pour_ecran(self) -> dict[str, dict[str, Any]]:
        """{mesure: {prise, etat, depuis, part_24h, observe_s, repos_h, marche_h}} pour chaque mesure de froid liee a une
        prise. `etat` : « marche », « repos », « coupee » (la prise est eteinte) ou « muette » (on ne sait pas) ;
        `part_24h` : entre 0 et 1, ou None tant que l'observation tient en moins de dix minutes."""
        maintenant = time.time()
        sortie = {}
        for haid, m in ((self.cfg.get("froid") or {}).get("mesures") or {}).items():
            if not (m.get("prise") and m.get("puissance")):
                continue
            suivi = (self._compresseurs_suivi or {}).get(haid) or compresseur.suivi_neuf()
            allumee = compresseur.etat_de_prise(getattr(self.hass.states.get(m["prise"]), "state", None))
            w = self._puissance_de(m["puissance"])
            part, observe = compresseur.part_de_marche((self._compresseurs_passages or {}).get(haid) or [], suivi,
                                                       (self._compresseurs_depuis or {}).get(haid), maintenant)
            if allumee is False:
                etat, depuis = "coupee", None
            elif allumee is None or w is None:
                etat, depuis = "muette", None
            elif suivi.get("debut") is not None:
                etat, depuis = "marche", suivi["debut"]
            else:
                etat, depuis = "repos", suivi.get("repos_depuis")
            sortie[haid] = {"prise": m["prise"], "etat": etat, "depuis": depuis,
                            "part_24h": None if part is None else round(part, 3), "observe_s": round(observe),
                            "repos_h": m.get("repos_h", compresseur.REPOS_H_DEFAUT),
                            "marche_h": m.get("marche_h", compresseur.MARCHE_H_DEFAUT)}
        return sortie

    def _onduleurs_pour_ecran(self) -> list[dict[str, Any]]:
        sortie = [{"id": appareil, "nom": self._nom(g["statut"][0], {})} for appareil, g in (self._onduleurs() or {}).items()]
        return sorted(sortie, key=lambda x: (x["nom"].casefold(), x["id"]))

    def _pieces_pour_ecran(self, dehors: set | frozenset = frozenset()) -> list[dict[str, Any]]:
        """[{id, nom, t, dehors}] : les pieces qui portent un thermometre, la temperature en °C (None si muette),
        « dehors » quand la configuration de la piece la range du dehors — l'ordre est celui des noms."""
        pieces = self._pieces() or {}
        sortie = []
        for zone, piece in pieces.items():
            t = surveillance.temperature_de_piece([self._celsius(h) for h in piece["capteurs"]])
            sortie.append({"id": zone, "nom": piece["nom"], "t": None if t is None else round(t, 1),
                           "dehors": zone in dehors})
        return sorted(sortie, key=lambda x: (x["nom"].casefold(), x["id"]))

    async def _figees(self) -> dict[str, int]:
        """Les mesures figees (fraicheur.py), lues a chaque demande : l'instant
        avance tout seul, rien n'est garde. Un registre illisible ne juge
        rien : mieux vaut une mesure crue fraiche qu'une maison entiere dite
        figee."""
        try:
            from homeassistant.helpers import device_registry as dr
            from homeassistant.helpers import entity_registry as er

            entrees = list(er.async_get(self.hass).entities.values())
            appareils = dr.async_get(self.hass)
        except Exception:  # noqa: BLE001
            return {}
        try:
            plantes = await self.store.async_get_shared(fraicheur.CLE_PLANTES, None)
        except Exception:  # noqa: BLE001
            plantes = None
        bases = [p.get("base") for p in plantes if isinstance(p, dict)] if isinstance(plantes, list) else []

        def physique(appareil: str) -> bool:
            try:
                fiche = appareils.async_get(appareil)
            except Exception:  # noqa: BLE001
                return False
            return fiche is not None and not str(getattr(fiche, "entry_type", None) or "").endswith("service")

        return fraicheur.figees(entrees, self.hass.states.get, physique, bases, time.time())

    def _poser_patch(self, cfg: dict[str, Any], patch: dict[str, Any]) -> None:
        """Le patch de l'ecran, pose sur `cfg`, seuils bornes. Synchrone :
        sous le verrou."""
        for section, valeurs in (patch or {}).items():
            if section in cfg and isinstance(valeurs, dict):
                cfg[section].update(valeurs)
        # Ce qui n'est pas une entite est ecarte, jamais ecrit (audit du 19/10, M24).
        self._nettoyer(cfg)
        # Les seuils se bornent ICI, pas seulement dans le navigateur (audit du
        # 23/09) : l'ecran clampait, l'API non. Un seuil illisible ou negatif
        # passait, et la veille devenait muette pour toujours sans rien dire.
        # Meme regime que les tentatives des volets.
        #
        # Le consommable n'a PAS de borne haute : son seuil est dans l'unite du
        # capteur, et un reservoir se compte en millilitres autant qu'un filtre
        # en pour-cent. On refuse seulement ce qui n'est pas un nombre positif.
        for section, mini, maxi in (("batterie", 1, 100), ("co2", 400, 5000), ("consommables", 1, None)):
            s = cfg.get(section)
            if not isinstance(s, dict) or "seuil" not in s:
                continue
            try:
                v = float(s["seuil"])
                if v != v or v in (float("inf"), float("-inf")):
                    raise ValueError(s["seuil"])
                v = max(mini, v if maxi is None else min(maxi, v))
                s["seuil"] = int(v) if float(v).is_integer() else v
            except (TypeError, ValueError):
                s["seuil"] = DEFAUT[section]["seuil"]

    async def async_enregistrer(self, patch: dict[str, Any]) -> dict[str, Any]:
        # D'un seul tenant, sous le verrou du magasin (lot 15 de l'audit du
        # 03/10 ; voir store.async_modifier_shared).
        simulait = False
        collectait = False

        def changer(brut: Any) -> dict[str, Any]:
            nonlocal simulait, collectait
            cfg = self._config_de(brut)
            simulait = cfg["simulation"]["actif"]
            collectait = cfg["collecte"]["actif"]
            self._poser_patch(cfg, patch)
            return cfg

        cfg = await self.store.async_modifier_shared(CLE, changer)
        self.cfg = cfg
        repart = cfg["simulation"]["actif"] != simulait
        if repart:
            self._repartir_de_zero()
            await self._async_garder()
        await self._async_reabonner()
        if repart:
            # Revenu au reel, un monoxyde deja dangereux se dit tout de suite.
            await self._async_co()
        if cfg["collecte"]["actif"] and not collectait:
            # Allume a 19:30 : le rappel de ce soir part quand meme.
            await self._async_collecte(rattrapage=True)
        return cfg

    @callback
    def async_arreter(self) -> None:
        # L'attente du demarrage, l'ecoute du registre et le reabonnement en
        # attente partent avec le reste (audit du 19/10, M4) : sans eux, une
        # instance retiree se reabonnerait encore.
        self._arrete = True
        self._appareils_debrancher()
        for nom in ("_au_demarrage", "_defait_registre", "_reabonnement", "_horaire", "_rdv_collecte",
                    "_defait_action", "_rdv_surveillance", "_rdv_disjoncteur"):
            defaire = getattr(self, nom, None)
            if defaire is not None:
                try:
                    defaire()
                except Exception:  # noqa: BLE001
                    _LOGGER.debug("Loggia veilles : %s deja retire", nom)
                setattr(self, nom, None)
        for defaire in self._defait:
            try:
                defaire()
            except Exception:  # noqa: BLE001
                _LOGGER.debug("Loggia veilles : desabonnement sans effet")
        self._defait.clear()
