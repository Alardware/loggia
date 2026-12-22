"""« Ou est mon telephone ? » (lot C, ADR 0405, C22).

Depuis la feuille Presence, deux touchers font sonner le telephone d'une
personne, meme en silencieux : la notification CRITIQUE de la maison
(`regles.CRITIQUE`), vers ses seuls telephones DECOUVERTS (`mobile_app_*`,
destinataires.py) - jamais vers un service choisi a la main, ni vers le repli
de Parametres > Alertes. Le `tag` est stable : deux sonneries de suite se
remplacent sur l'ecran du telephone au lieu de s'empiler.

Ouvert a tout compte (on cherche son telephone depuis la tablette de la
maison, qui porte un compte ordinaire), une fois par personne toutes les
trente secondes, et chaque sonnerie laisse sa ligne au journal de la maison.
"""
from __future__ import annotations

from typing import Any

from .refus import RefusNomme
from .regles import etiquette

MODULE = "telephone"
TITRE = "Loggia — téléphone"
MSG_SONNER = "Vous cherchiez ce téléphone : il sonne depuis Loggia."


def siennes(hass: Any, user_id: Any) -> frozenset[str]:
    """Les personnes que ce compte porte : celles dont l'attribut `user_id` est le sien. Un compte inconnu, ou une
    lecture qui echoue, n'en porte aucune - jamais « toutes »."""
    if not isinstance(user_id, str) or not user_id:
        return frozenset()
    try:
        return frozenset(haid for haid in hass.states.async_entity_ids("person")
                         if (getattr(hass.states.get(haid), "attributes", None) or {}).get("user_id") == user_id)
    except Exception:  # noqa: BLE001
        return frozenset()


async def permises(regles: Any, user_id: Any, admin: bool) -> list[str]:
    """Les personnes dont CE compte peut faire sonner le telephone : toutes celles qui en ont un pour un administrateur, la
    sienne seulement pour un compte ordinaire (`loggia/telephones`)."""
    tous = await regles.telephones()
    if admin:
        return tous
    miennes = siennes(regles.hass, user_id)
    return [p for p in tous if p in miennes]


async def sonner(regles: Any, person: Any, *, user_id: Any = None, admin: bool = False) -> dict[str, Any]:
    """Fait sonner les telephones de `person`, pour le compte `user_id` (`admin` : il administre la maison).

    Rend `{"envoye": bool, "attendre": s}` : `attendre`, les secondes avant
    qu'une nouvelle sonnerie soit permise (0 quand celle-ci est partie). Une
    personne sans telephone decouvert leve ValueError ; une personne qui n'est
    pas celle du compte (hors administrateur) leve `telephone_pas_le_sien`, AVANT toute
    autre lecture : un compte ordinaire n'apprend pas qui a un telephone."""
    if not isinstance(person, str) or not person.startswith("person."):
        raise ValueError("person : une entite person")
    if not admin and person not in siennes(regles.hass, user_id):
        raise RefusNomme("telephone_pas_le_sien", "ce telephone n'est pas le votre", person)
    attendre = regles.sonnerie_attente(person)
    if attendre:
        return {"envoye": False, "attendre": attendre}
    if person not in await regles.telephones():
        raise ValueError("aucun telephone a faire sonner pour cette personne")
    regles.sonnerie_notee(person)
    parti = await regles.prevenir(MODULE, "sonner", MSG_SONNER, titre=TITRE, critique=True,
                                  personne=person, etiquette=etiquette(MODULE, "sonner", person))
    return {"envoye": bool(parti), "attendre": 0}
