# 0432 — Toute fiche remplie demande avant de se fermer

*27 décembre 2026 — à l'essai (rien de publié) ; suite des points U25 et U38*

*Complète l'ADR [0430](0430-en-edition-rien-ne-part-et-une-saisie-ne-se-perd-pas.md) (la fiche d'un scénario demande) et l'ADR
[0431](0431-un-appui-ne-refait-que-ce-qui-change.md), dont elle remplace la `garde` et le `data-saisie`.*

## Le problème

- **La saisie se perdait partout ailleurs.** Seule la fiche d'un scénario demandait avant de se fermer. Un nom de pièce, un profil, un code,
  un rendez-vous, les réglages d'un bouton partaient d'un appui à côté, d'Échap, de la croix ou de la poignée.
- **Un formulaire gardait les champs du premier.** Dans Rappels, Courses et le calendrier, ouvrir un second article ou un second rendez-vous
  pendant qu'un premier était ouvert montrait le nom, la date et la note du PREMIER sous le titre du second. « Enregistrer » les aurait
  écrits sur le second.
- **« Entités de cette vue » se réécrivait pendant la saisie.** Choisir un compteur, une alarme ou une météo ne marquait pas la fiche comme
  touchée : un réglage arrivé d'un autre écran remettait l'ancienne valeur.
- **Échap repliait la barre de gauche** d'un ordinateur, sans qu'aucune fiche soit ouverte.

## La décision

- **Un formulaire déclare ce qu'il a de saisi, la feuille pose la question.** `<Saisie v={…} />` se place dans la feuille avec tout ce qui s'y
  remplit ; `useSaisie(v)` fait la même chose pour un formulaire ouvert sur place, et rend de quoi le quitter. La feuille tient le registre et
  demande une seule fois, de la même façon pour les cinq gestes : à côté, Échap, la poignée, la croix, Retour.
- **On compare à ce qui était là à l'ouverture.** Revenu à son point de départ, le formulaire n'a plus rien à perdre et ne demande rien.
- **Enregistrer et « Annuler » ne demandent rien**, le retour à l'accueil d'un écran oublié non plus : personne n'est là pour répondre.
- **Un autre article, un autre rendez-vous repart de ses propres champs.** Si le premier était commencé, la question vient d'abord.
- **Toute la fiche « Entités de cette vue » se marque au premier changement.**
- **Échap ne ferme que ce qu'il a ouvert** : le tiroir du téléphone, de la tablette et d'une fenêtre étroite. Sur un ordinateur, la barre de
  gauche fait partie de la page.

Laissées sans question, parce qu'elles ne perdent rien : les recherches, les phrases à dire ou à envoyer, le code d'une alarme ou d'une
serrure, et les réglages gardés à mesure (veilles, présence, volets, énergie).

Écarté : une question sur chaque fermeture. Demander à qui n'a fait que lire apprend à répondre sans lire.

## Les conséquences

- Une fiche qui reçoit un champ doit déclarer sa saisie : un test la refuse sinon, ou demande d'écrire pourquoi elle ne perd rien.
- La démonstration retrouve Rappels, Courses et Agenda : ils se déclaraient après l'ouverture de la maison, et n'y paraissaient plus.
- Aucun redémarrage de Home Assistant.

## Tenu par

`tests/saisies_2712.test.mjs`, `tests/audit_suite_2712.test.mjs`, `tests/audit_motion_2712.test.mjs`, `tests/retour_2412.test.mjs`.
