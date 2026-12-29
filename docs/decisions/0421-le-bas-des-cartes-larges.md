# 0421 — Le bas des cartes larges : l'objet, la barre, la journée, ou rien

*25 décembre 2026 — à l'essai (rien de publié) ; audit des utilisateurs du 24/12, idée C1, choisie sur images par le propriétaire*

## Le problème

Une carte large fait 184 px de haut. Un interrupteur, un purificateur, une borne, une litière n'en remplissent que la moitié : dans la
démo, une vingtaine de cartes avaient le bas vide, côte à côte avec des cartes pleines.

## La décision

Trois façons de s'en servir, dans cet ordre, jamais deux à la fois :

1. **Un appareil qu'on reconnaît à sa forme montre son objet** en 3D : le purificateur, la borne de recharge, le lave-linge, le sèche-linge.
   L'image dit l'état : l'anneau allumé en marche, le câble parti vers la voiture dès que la borne est branchée.
2. **Une carte qui dit déjà un pourcentage le montre aussi en barre** : le filtre d'une fontaine, la batterie d'un vélo, un capteur en %.
3. **Le reste montre sa journée**, de minuit à minuit : quand un radiateur, une lampe sans variateur, une prise sans mesure ont été allumés,
   quand un lave-vaisselle a tourné, quand le chat est passé, quand on a bougé. Ce qui tourne dit sa durée (« 4 h 05 ») ; ce qui se produit,
   sa dernière heure (« à 16:10 »).

**Sinon, rien.** Pas d'activité aujourd'hui, un appareil allumé toute la journée, un appareil muet : la carte reste vide. Une bande pleine
n'apprendrait rien, et un décor posé pour combler ferait croire qu'il dit quelque chose.

- **Les objets suivent la règle de la voiture** : argent sur un thème sombre, graphite sur un clair. Même angle et même lumière pour tous,
  sans marque.
- **Le nom passe avant l'objet.** Il s'arrête avant lui et va à la ligne ; l'objet rapetisse avec la carte. Quand la carte a un chiffre, il
  monte dans le coin, comme sur la voiture.
- **Le linge se reconnaît** à ses programmes, sinon à son nom dans les sept langues ; un lave-vaisselle n'en est pas un.
- **Une seule lecture de l'historique pour toute la page** (`journeecarte.js`). Les cartes s'inscrivent, et la liste part quand plus aucune
  n'arrive. Ensuite, tout vient des états déjà reçus. On relit à minuit, au retour d'une absence, ou si un changement a été manqué.
- **Rien au démarrage.** Le dessin, le calcul et les images se chargent avec la première carte qui en a besoin ; l'image d'un appareil
  absent, jamais, et celle de l'autre thème non plus.

## Ce qui reste vide

Une serrure, une sirène, un détecteur de danger, une vigilance météo, un capteur sans échelle : ce qu'ils ont à dire est déjà sur la carte.

## Écarté

- **Un objet pour chaque appareil.** Un interrupteur n'a pas de forme à lui ; un objet inventé serait un décor.
- **Une lecture par carte.** Trente demandes à l'ouverture d'Objets, six à la fois : la tablette attendait.
- **La vitesse d'un ventilateur en barre.** Elle est déjà dans sa phrase ; la bande dit quand il a tourné, et ne change pas de nature quand
  on l'éteint.
- **La bande sur les cartes compactes.** Elles n'ont pas de vide.

## Tenu par

`tests/cartes_remplies_2512.test.mjs` : le calcul des créneaux, la lecture unique, le choix de chaque carte, les images. Règle 65 du guide.
