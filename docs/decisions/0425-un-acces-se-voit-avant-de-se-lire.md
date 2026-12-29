# 0425 — Un accès se voit avant de se lire

*26 décembre 2026 — à l'essai (rien de publié) ; points C9 et C11 de l'audit par des utilisateurs simulés du 24/12, et le choix du
propriétaire du 26/12 (« Je garde la 3D »)*

*Complète l'ADR [0421](0421-le-bas-des-cartes-larges.md) (les objets en 3D). Remplace les dessins au trait de l'ADR
[0388](0388-les-ouvertures-ont-leur-tuile-leur-popup-et-leur-rappel.md) et le vantail qui « respire » de l'ADR 0409. Revient sur un point de
l'ADR [0424](0424-les-petits-defauts-des-cartes.md) : le portail et le garage n'ont plus la même icône.*

## Le problème

- **La serrure, le garage et le portail motorisés ne montraient pas leur état.** Un mot sous le nom, et un « 100 % » inventé quand
  l'appareil ne publie pas sa position.
- **Le capteur d'une porte de garage montrait une porte ordinaire.**
- **Rien ne bougeait sur ce qui travaille**, alors que les pannes, elles, bougent.
- Les portes et les fenêtres étaient dessinées au trait, à côté d'appareils en 3D : deux familles sur le même écran.

## La décision

- **Cinq objets en 3D**, de la famille des appareils (même angle, même lumière, argent sur un thème sombre, graphite sur un clair) : la
  serrure, la porte, la fenêtre, la porte de garage, le portail à deux battants. Ouvert, un accès laisse passer une lumière chaude ; fermé,
  il est sobre.
- **La serrure montre l'état publié, jamais l'ordre qui vient de partir.** Le pêne sorti veut dire « verrouillée » ; en course ou bloquée, il
  s'arrête à mi-chemin. La phrase prend la couleur de l'état, pas celle de l'ordre.
- **Le garage et le portail suivent la position publiée.** Sans elle, le dessin avance à l'allure d'un moteur, dix-huit secondes pour toute
  la course, et s'arrête à 10 % du bout tant que l'appareil n'a pas confirmé. Une carte affichée en pleine manœuvre reprend où il en est.
- **Plus de chiffre inventé** : le pourcentage ne s'écrit que publié.
- **Muet, rien** : on ne sait pas, on ne dessine pas. Sur la tuile d'une ouverture, le dessin fermé s'éteint, comme avant.
- **La serrure d'une voiture n'est pas dessinée** : ce n'est pas la porte de la maison.
- **Ne bouge que ce qui travaille, et petit** : la pochette d'une enceinte est un disque qui fait un tour en sept secondes ; l'icône d'un
  appareil en programme tourne en trois. En pause, fini, hors de l'écran, sous la veille ou avec « Animations réduites », tout s'arrête.
- **Le mouvement est joué par la carte graphique.** Deux images voisines se fondent l'une dans l'autre ; une image ne change que quand elle
  est transparente.

## Mesuré

Processeur ralenti six fois, page Objets, pendant l'ouverture du garage : 17 % du processeur avant ce lot, 8,5 % après, l'ADR
[0426](0426-aucune-regle-ne-surveille-le-style-de-toute-la-page.md) comprise. Un premier essai posait chaque image depuis React : la page
recalculait ses styles à chaque fois, et la tablette n'avait plus de temps pour rien d'autre.

## Écarté

- **Garder les dessins au trait** pour les seules portes et fenêtres : proposé, le propriétaire a choisi la 3D partout.
- **Un portail coulissant** : Home Assistant ne dit pas si un portail coulisse ou pivote.
- **Un vantail basculé qui « respire »** : une fenêtre basculée ne travaille pas ; le point ambre de son état bat déjà.
- **Le chiffre en haut à droite sur les cartes larges** (point C4) : il ne serait plus à la même hauteur d'une carte à l'autre.

## Les conséquences

- Vingt images, 482 Ko en tout ; un écran n'en charge que celles de son thème, avec la première carte qui en a besoin. Le démarrage n'en
  porte rien.
- Au téléphone, une phrase longue finit encore en « … », comme avant. Sur une carte large, elle va à la ligne avant le dessin.
- Une baie vitrée que Home Assistant annonce comme une porte garde l'image d'une porte.
- Rien à régler, aucun redémarrage de Home Assistant.

## Tenu par

`tests/acces_dessines_2612.test.mjs`, `tests/lotg_ouvertures.test.mjs`, `tests/ouvrants.test.mjs`, `tests/carte_media.test.mjs`.
