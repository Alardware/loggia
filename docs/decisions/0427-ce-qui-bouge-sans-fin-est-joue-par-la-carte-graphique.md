# 0427 — Ce qui bouge sans fin est joué par la carte graphique

*26 décembre 2026 — à l'essai (rien de publié) ; trouvé en mesurant ce qui occupe une tablette lente quand personne ne la touche*

*Complète les ADR 0397 (la rapidité sur les appareils lents), 0398 (hors de l'écran, rien ne tourne) et
[0425](0425-un-acces-se-voit-avant-de-se-lire.md) (ne bouge que ce qui travaille). Garde le signal de l'ADR 0048 et les icônes de
l'ADR 0273, au pixel près.*

## Le problème

Trois petits mouvements tournent tant que l'écran est allumé :

- le liseré et le halo rouges d'un appareil qui ne répond plus ;
- le point d'une ouverture qui attend ;
- l'icône météo de l'Accueil.

Aucun ne passait par la carte graphique. Le premier animait une ombre et un angle, le deuxième une ombre, le troisième un SVG animé de
l'intérieur : le navigateur refaisait l'image à chaque pas, jusqu'à cent fois par seconde. Une seule carte muette suffisait à occuper une
tablette lente ; un nuage de 64 px lui prenait près de la moitié de son temps. Un appui attendait son tour.

## La décision

- **Une boucle sans fin ne joue que `transform` et `opacity`.** Le navigateur les confie à la carte graphique et ne refait plus la page.
- **Le signal « ne répond plus »** se dessine avec quatre calques posés sur la carte quand elle est à l'écran (`src/signalpanne.js`). Le
  dessin d'avant reste pour un navigateur qui ne sait pas dire ce qui est à l'écran.
- **Le point d'une ouverture** étale un disque au lieu d'une ombre.
- **L'icône météo** est relue et séparée : ce qui ne bouge pas d'un côté, chaque goutte, flocon ou rayon de l'autre (`src/wxcouches.jsx`).
  Les fichiers des icônes ne changent pas et restent la seule source. L'image d'avant s'affiche tant que les calques ne sont pas prêts.
- **Le vent garde son image animée.** Son trait se trace, et un tracé ne tient pas dans ces deux propriétés.

Écarté : ralentir ou arrêter ces mouvements. Le signal rouge doit se remarquer, et l'icône animée est voulue.

## Mesuré

Démo, processeur ralenti six fois, page au repos. Part du temps où le navigateur travaille :

| À l'écran | Avant | Après |
|---|---|---|
| Une carte muette (Accueil, tablette) | 83 à 88 % | 5 à 18 % |
| Deux cartes muettes (Objets, tablette) | 94 % | 11 % |
| L'icône météo, page défilée, le ciel hors de l'écran | 31 à 51 % | 5 à 9 % |
| L'icône météo et le ciel animé, en haut de l'Accueil | 33 à 40 % | 26 à 39 % |

**En haut de l'Accueil, le gain est faible.** Le ciel redessine la page une cinquantaine de fois par seconde, et coûte à lui seul une vingtaine
de points ; chaque image refait passer les calques de l'icône. Il reste tel quel : il est voulu, il s'arrête hors de l'écran, et il baisse de
lui-même sa cadence sur un appareil lent (`src/ciel.js`).

*Corrigé le soir même.* Une première version de ce tableau donnait « Accueil 93 → 9 % » à l'icône météo. Une caméra muette était aussi à
l'écran : l'essentiel de ce gain venait de son signal rouge. Chaque mouvement est maintenant mesuré seul, plusieurs fois, en alternant avec et sans.

Les deux dessins ont été comparés figés au même instant : 26 icônes à six instants, les cartes muettes en sombre, en clair et sous Prisme, sur
PC, tablette et téléphone. Les seuls écarts sont dans le lissage des bords.

## Les conséquences

Rien à redémarrer. Une icône météo ajoutée à `src/assets/wx` doit se séparer : le test le demande.

## Tenu par

`tests/signal_et_meteo_2612.test.mjs`, `tests/lot14_animations.test.mjs`.
