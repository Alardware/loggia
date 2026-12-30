# 0440 — Nuit et Jour, le thème d'une maison neuve

*29 décembre 2026 — fait, pas encore publié*

*Complète les ADR [0060](0060-chaque-theme-adapte.md) (chaque thème adapté) et
[0434](0434-un-seul-dessin-a-l-ouverture.md) (un seul dessin à l'ouverture).*

## Le problème

Loggia s'ouvrait sur son bleu nuit d'origine, en verre. Dans Paramètres › Apparence, chaque thème se montrait par trois points de couleur
recopiés à la main sur une carte grise, et la carte choisie se remplissait d'un lavis bleu : on choisissait sans voir.

## La décision

- **Deux thèmes nouveaux, quatre moments de la journée.** « Nuit et Jour » (`nuitjour`) et « Soir et Aube » (`soiraube`). Des aplats, des cartes
  pleines, un filet d'un pixel, une ombre courte, les titres droits, la police Figtree (SIL OFL 1.1, embarquée).
- **Nuit et Jour est le thème d'une maison neuve.** À la fin du premier lancement, la maison note le sien (`loggia_theme_maison`), et ses autres
  écrans s'ouvrent pareil.
- **Une maison déjà installée ne change pas.** Un écran garde ce qu'il a enregistré, « Loggia » compris. Un écran neuf dans une maison d'avant
  s'ouvre sur Loggia, comme les autres écrans de cette maison.
- **Les quatre moments se choisissent d'un appui**, le thème et son clair ou foncé ensemble. En mode Auto, Nuit alterne avec Jour, Soir avec Aube.
- **Le bouton clair / foncé de l'en-tête passe au moment suivant** sous ces deux thèmes : Nuit, Soir, Aube, Jour. Sous un autre, il bascule comme
  avant. Son icône glisse de la lune au soleil.
- **Chaque tuile de thème porte ses vraies couleurs**, lues dans les palettes. Choisie, elle prend un anneau et une coche. Les petits boutons
  choisis restent pleins (règle 17 du guide).
- **L'accent peut avoir son encre.** L'accent de Soir est un sable : le blanc n'y tient que 2,2 pour 1. Le thème donne son encre
  (`--o-sur-accent`) et la garde de contraste ajuste le fond contre elle. Une seule règle de style l'applique à ce qui porte l'accent, sous une
  classe que ce thème est seul à poser : pour les autres, rien ne change. Une couleur choisie dans l'Apparence reprend le blanc.

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Loggia, le bleu nuit d'origine, reste dans la liste, en première place après les quatre moments.
- Sous Soir, les couleurs d'alerte sont claires, proches de la crème du texte : l'icône et les mots portent l'alerte autant que la couleur.
- Les fiches des thèmes ne recopient plus leurs couleurs : quarante-cinq de moins dans les réglages.
- Garde : `tests/theme_moments_2912.test.mjs`.
