# 0396 — Une attente a la forme de ce qui arrive

*10 décembre 2026 — appliqué (v3.103.0) (audit de rapidité sur appareils lents du 10/12, sa réponse « Les 14 conseillés » ; points
P1a, P1b)*

## Le problème

Sur une tablette murale ou un téléphone lent, Loggia met plusieurs secondes à se dessiner, et chaque vue ou fiche
chargée à la demande en ajoute une. Pendant ce temps, l'écran ne disait rien :

- **La page** (P1a). `index.html` ne portait qu'un `<div id="root">` vide : jusqu'à ce que le boot arrive, soit
  analysé et dessine l'Accueil, l'écran restait du seul fond du thème.
- **Les vues et les fiches** (P1b). Leur frontière `Suspense` attendait sur un repli vide : une surface nue sous
  l'en-tête d'Énergie, de Sécurité, de Système, de Paramètres, du plan des volets, de la Bibliothèque, d'une vue
  personnelle et du Nuancier ; une `<div>` vide de 180 à 260 px dans 21 fiches ; un trou de 534 px sous les scénarios,
  le temps de la bibliothèque Hue ; 360 et 280 px sous l'historique et le calendrier de l'Énergie.

Les squelettes déjà là (tuiles de l'Accueil, carte d'une pièce) ne couvraient que des données en route, pas du code.

## La décision

- **Le squelette de la page** vit dans `index.html`, en frère qui suit `#root` — le repère que le site en ligne
  remplace reste intact. Des formes grises tiennent la place de l'Accueil, format par format, aux seuils de
  l'application : barre latérale et barre du haut sur ordinateur (`pointer: fine`, plus de 820 px), salutation et
  résumé, tuiles, Favoris et Scénarios, pièces sur deux ou trois colonnes, rail à droite dès 1 180 px (346 px dès
  1 440 px), barre du bas au tactile et au téléphone, sauf si elle est coupée. Elles disparaissent dès que Loggia
  dessine quoi que ce soit dans `#root` (`#root:not(:empty) ~ …`). Sans JavaScript, elles ne s'allument pas : c'est le
  script d'amorce qui pose leur classe.
- **Les formes communes** (`src/squelettes.jsx`, sans aucune dépendance) : `SqueletteVue` sous l'en-tête d'une vue (sa
  barre de tête, puis une grille de cartes, ou des rangées pour Paramètres), `SqueletteFiche` dans une feuille (une
  surface, deux rangées de commandes, à la hauteur que tenait le repli vide), `SqueletteBloc` pour une section,
  `SqueletteGrille` pour la bibliothèque Hue.
- **Aucun texte ni chiffre** : rien d'inventé le temps du chargement (ADR 0394).
- **Pas d'éclair gris** : les formes n'apparaissent qu'après 0,3 s pour la page, 0,2 s pour une vue ou une fiche ; un
  morceau déjà en cache arrive avant. Le délai est l'animation elle-même (remplissage `both`), jamais une opacité de
  départ : `index.css` coupe toutes les animations sous « réduire les animations », et les formes s'affichent alors
  aussitôt au lieu de rester invisibles.
- **Une pulsation d'opacité seulement**, sur le conteneur : le compositeur l'anime sans repeindre, pendant que le boot
  occupe le processeur. Le balayage de `.o-skel` repeint chaque forme à chaque image ; il reste aux petits squelettes
  de données qui l'employaient. Immobiles sous « réduire les animations » et « Animations réduites » (la classe de
  `calme.js`, posée dès la première peinture par le script d'amorce).
- **Hors champ** : une feuille chargée tout entière à la demande (fiche d'une pièce, d'un scénario, édition d'une
  carte, agenda, carte d'un traceur…) et les surcouches (assistant, code, accueil des nouveaux) gardent un repli nul. Un
  cadre provisoire jouerait leur ouverture, puis la vraie feuille la rejouerait. Les petites pièces d'une carte
  (pastille, glyphe d'un lecteur) aussi : rien n'y attend.

La règle entre au guide de l'interface (règle 47).

## Ce que ça change

- À l'ouverture, les formes de l'Accueil s'affichent avec la page, avant le boot ; une vue ou une fiche qui tarde
  montre sa forme au lieu d'un vide. Rien ne saute à l'arrivée du contenu : chaque repli garde sa hauteur.
- Vérifié dans la démo construite, réseau « Slow 3G » : l'ouverture de Système montre son squelette en 52 ms, qui
  pulse puis laisse place à la vue ; la page, sur ordinateur (1 440 × 900), tablette (1 280 × 800 tactile) et
  téléphone (390 × 844), en sombre et en clair.
- Pas de redémarrage de Home Assistant : le frontend seul change.

## Tenu par

`index.html` · `src/squelettes.jsx` · `src/index.css` (`.o-squelette`) · `tests/squelettes_1012.test.mjs` ·
`docs/guide-ux.md`, règle 47.
