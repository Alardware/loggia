# 0446 — La poignée reste sous le doigt

*31 décembre 2026 — appliqué (v3.107.0)*

*Assouplit l'ADR [0445](0445-l-arc-d-une-duree.md) : l'arc de « Autre durée ».*

## Le problème

Une garde empêchait de sauter de 4 h à 5 min par le vide du bas de l'arc. Elle retenait trop :

- Tirée tout droit de 25 min vers 4 h, la poignée passait sous le centre, tombait à 5 min et y restait, même le doigt revenu sur l'arc. De 3 h
  vers 15 min, elle restait à 4 h.
- À 5 min, prise par son bord du bas, elle ne bougeait plus.
- À la souris, un clic dans le vide du bas changeait la durée.

## La décision

- **Le doigt est sur l'arc : la poignée est dessous**, par où qu'il soit passé, vite ou lentement.
- **Dans le vide du bas, elle attend au bout d'où il vient.** Un geste trop long, passé 4 h, reste à 4 h.
- **Une largeur de doigt passé un bout, c'est encore ce bout.** Viser 4 h un peu trop bas donne 4 h.
- **Au milieu du vide, un clic ne fait rien**, à la souris comme au doigt.

## Les conséquences

- Un doigt qui ferait tout le tour du vide, jusqu'à l'autre bout, y emmènerait la poignée. Rien ne part avant « Démarrer », et la durée est au
  centre.
- En coupant sous le centre, la poignée passe d'un bout à l'autre d'un coup.
- Rien d'autre ne change : ni le dessin, ni les textes, ni le clavier.
- Garde : `tests/arc_duree_3112.test.mjs`.
