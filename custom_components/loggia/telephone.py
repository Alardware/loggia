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

from .regles import etiquette

MODULE = "telephone"
TITRE = "Loggia — téléphone"
MSG_SONNER = "Vous cherchiez ce téléphone : il sonne depuis Loggia."


async def sonner(regles: Any, person: Any) -> dict[str, Any]:
    """Fait sonner les telephones de `person`.

    Rend `{"envoye": bool, "attendre": s}` : `attendre`, les secondes avant
    qu'une nouvelle sonnerie soit permise (0 quand celle-ci est partie). Une
    personne sans telephone decouvert leve ValueError."""
    if not isinstance(person, str) or not person.startswith("person."):
        raise ValueError("person : une entite person")
    attendre = regles.sonnerie_attente(person)
    if attendre:
        return {"envoye": False, "attendre": attendre}
    if person not in await regles.telephones():
        raise ValueError("aucun telephone a faire sonner pour cette personne")
    regles.sonnerie_notee(person)
    parti = await regles.prevenir(MODULE, "sonner", MSG_SONNER, titre=TITRE, critique=True,
                                  personne=person, etiquette=etiquette(MODULE, "sonner", person))
    return {"envoye": bool(parti), "attendre": 0}
