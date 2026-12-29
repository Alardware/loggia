# 0429 — Un ciel qui a une épaisseur

*26 décembre 2026 — à l'essai (rien de publié)*

*Complète les ADR 0180 (le ciel s'arrête quand personne ne regarde), 0397 (la rapidité sur les appareils lents) et
[0428](0428-un-ciel-paisible-se-dessine-moins-souvent.md). Le ciel précédent reste : c'est le ciel « Léger », et celui des appareils qui ne
peuvent pas dessiner celui-ci. La table des quinze temps de Home Assistant ne change pas.*

## Le problème

Les nuages de l'Accueil étaient une couche plate : un bruit posé sur le ciel, éclairé d'un côté. Pas de dessous sombre, pas de bord qui s'allume
devant le soleil, et presque la même image d'un temps couvert à l'autre. L'éclair éclairait le ciel, jamais la page.

En clair, sous un ciel de nuit ou d'orage, deux boutons du bandeau (« Fermer les volets », « Bonne nuit ») gardaient une encre sombre et ne se
voyaient plus. En sombre, l'heure de l'en-tête s'effaçait sur un ciel de jour.

## La décision

- **Les nuages ont une épaisseur.** La carte graphique les traverse pas à pas, et chaque pas regarde ce qui le sépare du soleil ou de la lune. Le
  dessous d'un nuage est sombre, son bord brûle à contre-jour, la nuit la lune l'argente. (Le voile de glace qui passait
  plus haut par ciel partagé est retiré : [0437](0437-entre-les-nuages-le-ciel-reste-nu.md).)
- **Le soir, le ciel s'assombrit en s'éloignant du soleil.**
- **L'éclair éclaire les nuages de l'intérieur, et le haut des cartes.** Une seule lueur, plus forte près de la foudre, en moins d'une
  demi-seconde. Rien avec « Animations réduites ».
- **Le thème clair a son propre ciel**, plus lumineux : le texte y est sombre, sauf la nuit, sous l'orage et l'averse.
- **« Gouttes sur la vitre »**, coupé d'origine, pour chaque appareil. La ligne ne se montre que là où ce ciel se dessine.
- **Ce qui est posé sur le ciel se lit** : les boutons du moment, les icônes du bandeau, l'heure et la recherche de l'en-tête. En thème clair, le
  ciel dit lui-même à quelle hauteur il devient trop clair pour un titre blanc : 55 % sous l'orage de jour, 72 % au crépuscule, 82 % la nuit. Sur
  une tablette, la ligne « Scénarios » passe ainsi de 1,7 à 9,3 sous l'orage, et de 2,3 à 6,7 au coucher.

### Ce qui le rend possible sur une tablette

- Les nuages se calculent sur une petite image, un quart à la fois. L'écran glisse de la précédente à la suivante : ils avancent de quelques
  pixels par seconde, on ne voit rien.
- Sous la pluie et la neige, seul ce qui tombe garde la pleine cadence. Le ciel derrière en garde vingt par seconde.
- L'éclair est calculé une fois, avant de partir.
- **L'appareil est chronométré avant la première image**, une fois par jour. Il reçoit la finesse qu'il peut tenir. S'il ne peut pas, il garde le
  ciel « Léger » sans rien voir passer. S'il peine ensuite, la finesse baisse d'abord, le ciel change après.
- **Le chargement ne juge pas l'appareil.** Pendant les 25 premières secondes, Home Assistant occupe parfois le navigateur plus d'une seconde
  d'affilée. Le ciel reste alors à vingt images par seconde, et sa fluidité ne compte pas encore. Un coût mesuré à ce moment est repris une fois la
  page calmée, et un premier refus n'est pas définitif.
- **Une gêne d'un moment ne se retient pas.** Les nuages perdent en finesse, puis la retrouvent dix minutes plus tard, ou à l'ouverture suivante.
  La première version l'enregistrait : après un seul chargement lourd, un ordinateur rapide revenait au ciel « Léger » pour la journée.

Écarté : la mer, les aurores, les étoiles filantes, l'arc-en-ciel. Ce ciel montre le temps qu'il fait à la maison ; il n'invente rien.
Écarté aussi : une bibliothèque 3D. Le module pèse moins qu'une image.

## Mesuré

Démo, tablette, processeur ralenti six fois, page au repos. Part du temps où le navigateur travaille :

| | Ciel d'avant (ADR 0428) | Ciel en volume |
|---|---|---|
| Nuageux | 8 % | 5 à 8 % |
| Pluie | 56 % | 49 à 60 % |
| Nuit claire | 7 % | 5 à 8 % |

Sur un ordinateur avec une carte graphique de 2018, une image du ciel d'une tablette (1770 × 542) prend environ une milliseconde. À la toute
première ouverture, le ciel paraît une demi-seconde plus tard qu'avant ; ensuite, au même moment à un dixième de seconde près. La page n'attend pas.

Contraste du texte blanc sur le ciel, thème sombre, tablette. Médiane, sans compter l'ombre portée du texte :

| | Ciel d'avant | Ciel en volume |
|---|---|---|
| Couvert | 2,0 | 4,7 |
| Neige | 2,1 | 4,0 |
| Pluie | 2,8 | 5,6 |
| Soleil | 2,6 | 3,8 |
| Nuageux, à 13 h | 3,3 | 3,1 |
| Coucher du soleil | 5,3 | 4,9 |

Les deux derniers perdent un peu : un nuage éclairé est plus blanc qu'avant. L'ombre portée du texte est là pour eux.

## Les conséquences

Rien à redémarrer. Un appareil jugé avant cette décision se juge de nouveau ; ensuite, « Léger » se retient une journée. Non mesuré : une vraie tablette et un vrai téléphone.

## Tenu par

`tests/ciel_volume.test.mjs` : la finesse, le vent après des mois (ticket #25), le tour du temps, les étoiles, l'éclat des cartes, le réglage.
`tests/lot14_webgl.test.mjs` : les tranches, le repli avant la première image, l'éclair prêt à temps, la cadence des quinze temps, le chargement qui ne
juge pas l'appareil, la gêne d'un moment,
la hauteur où le ciel s'éclaircit.
