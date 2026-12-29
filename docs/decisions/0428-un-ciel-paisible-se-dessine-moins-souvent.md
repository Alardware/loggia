# 0428 — Un ciel paisible se dessine moins souvent

*26 décembre 2026 — à l'essai (rien de publié) ; suite de la mesure de l'ADR 0427, qui laissait le ciel tel quel*

*Complète les ADR 0180 (le ciel s'arrête quand personne ne regarde), 0397 (la rapidité sur les appareils lents) et
[0427](0427-ce-qui-bouge-sans-fin-est-joue-par-la-carte-graphique.md). Ne touche ni au dessin du ciel, ni à la table des météos.*

## Le problème

Le ciel de l'Accueil se dessinait jusqu'à soixante fois par seconde, par tous les temps. Sans pluie, sans neige et sans vent, ses nuages avancent
d'environ quatre pixels par seconde. Deux images qui se suivent étaient donc les mêmes, à un ou deux niveaux de couleur près sur 255, et
l'appareil passait un cinquième de son temps à les refaire. Il lisait aussi la couleur du ciel et nettoyait la toile de la pluie quand il ne pleuvait pas.

## La décision

- **Un ciel paisible se dessine vingt fois par seconde.** Paisible : ni pluie, ni neige, ni grêle, ni orage, et un vent qui ne pousse pas les nuages.
  C'est le cas du soleil, de la nuit claire, du temps nuageux ou couvert et du brouillard.
- **Tout le reste garde sa pleine cadence** : la pluie, la neige, les éclairs, le vent, et le fondu d'un temps à l'autre.
- **La toile des particules est effacée une fois**, puis laissée en paix jusqu'à la première goutte.
- **La qualité « Auto » juge toujours à pleine cadence.** À vingt images par seconde, un appareil lent a l'air rapide : il garderait un dessin trop
  lourd pour lui sous la pluie. Le ciel monte donc en cadence le temps de juger, puis redescend.

Écarté : dix images par seconde. Les étoiles qui scintillent le montrent.

## Mesuré

Démo, tablette, processeur ralenti six fois, page au repos, le ciel seul à l'écran. Part du temps où le navigateur travaille, quatre relevés :

| | Relevés |
|---|---|
| Avant | 18, 20, 30 et 31 % |
| Après | 5, 6, 7 et 12 % |

Avec l'icône météo en plus, les relevés varient trop pour donner un chiffre.

Entre deux images à vingt par seconde, 99,99 % des pixels changent d'un ou deux niveaux au plus. Les étoiles changent de treize niveaux au plus,
et leur scintillement le plus rapide dure 0,77 seconde.

## Les conséquences

Rien à redémarrer. Le gain n'existe que par temps paisible : sous la pluie, rien ne change.

## Tenu par

`tests/lot14_webgl.test.mjs` : la cadence de chacune des quinze conditions de Home Assistant, l'arrivée et la fin de la pluie, la toile effacée une
seule fois, le jugement à pleine cadence.
