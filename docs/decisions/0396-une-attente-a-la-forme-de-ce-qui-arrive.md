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
  1 440 px), barre du bas au tactile et au téléphone, sauf si elle est coupée. Elles disparaissaient dès que Loggia
  dessinait quoi que ce soit dans `#root` (`#root:not(:empty) ~ …`) : remplacé le 21/12, voir plus bas. Sans
  JavaScript, elles ne s'allument pas : c'est le script d'amorce qui pose leur classe.
- **Les formes communes** (`src/squelettes.jsx`, sans autre dépendance que React et `premierecran.js` depuis le 21/12) : `SqueletteVue` sous l'en-tête d'une vue (sa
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

## Suite du 21 décembre : le squelette de la page part d'un bloc

*21 décembre 2026 — sa remarque : « j'ai bien le squelette mais ensuite les cartes reviennent une à une » ; sa réponse
« Envoie » après les captures avant / après.*

**Le problème.** Le squelette de la page partait au premier dessin dans `#root`, c'est-à-dire la barre latérale et
l'en-tête. Le contenu arrivait ensuite par vagues, sous les yeux. Mesuré sur la démo, processeur ralenti six fois,
chaque réponse de Home Assistant retardée de 150 à 600 ms :

- à l'Accueil, six à huit vagues entre 2 et 7 s, chaque section avec sa réponse (scénarios, interrupteurs, conso,
  présences, journal) ;
- dans Objets, une vue vide jusqu'à la réponse de la découverte (`!loggiaRuntime.ready`), puis 8 cartes, puis 16
  (`useParTranches`), puis une case vide le temps qu'une carte chargée à part arrive.

**La décision.**

- Loggia se dessine **sous** le squelette, invisible et sans appui possible : `#root` est caché tant que `<html>` porte
  `loggia-squelette` sans `loggia-pret`. Le squelette part d'un seul coup sur `loggia-pret` (`src/premierecran.js`).
- Il part quand plus rien ne le **tient** et que l'écran est **calme**. Le tiennent : la découverte (`App.jsx`), une
  forme grise encore montée (`useTenir` dans `SqueletteBloc`, `SqueletteFiche`, `SqueletteGrille`, `SqueletteVue`), la
  case vide d'une carte dont le code arrive (`<Attente />` dans les replis de `compose.jsx`, `eauborne.jsx` et de la
  carte d'un traceur, qui reste nulle à l'écran), la grille d'Objets tant qu'elle ne remplit pas l'écran
  (`useTenirJusquaPlein`). Calme : aucun élément ajouté dans la partie visible depuis 350 ms. Un texte qui change en
  place, ou un ajout sous le pli, ne compte pas.
- **Plafond** : jamais plus de 4 s après le début du chargement de la page, et au moins 1 s après le premier dessin de
  Loggia si son code a tardé. Passé ce délai, l'écran se montre tel qu'il est, comme avant : pas de retour à l'écran
  figé de 5 s. Une garde CSS rend l'écran à 12 s, même sans script (`osp-fin`, `osp-racine`).
- Il part **aussitôt** : sur un appareil qui a tout dessiné avant que le squelette ne se montre (0,3 s ; retiré le
  23/12, voir plus bas), devant l'accueil de la première installation, sur l'écran d'erreur (`boot.jsx`) et quand la découverte échoue (son bandeau
  doit se voir).
- Rien de tout cela ne vit après le démarrage : une fois levé, `tenir` ne fait plus rien et l'observateur est coupé.
- Écarté : un plafond compté depuis la réponse de la découverte (+1,5 s, 6 s au plus). Il gardait le squelette 5,2 à
  5,5 s au téléphone et à la tablette.

**Ce que ça change** (mêmes conditions de mesure) :

- l'écran entier arrive au même moment qu'avant, à quelques dixièmes près : téléphone 4,8 s, ordinateur 4,7 s, Objets
  4,6 s, ordinateur rapide 1,9 s. Disparaît l'écran partiel montré 0,6 à 2 s plus tôt, qui changeait ensuite ;
- décalage cumulé (CLS) : ordinateur 0,12 → 0,03, Objets 0,13 → 0,00, ordinateur rapide 0,14 → 0,03, tablette
  0,19 → 0,14 ;
- pas de travail du processeur en plus (mises en page égales ou moins nombreuses) ; +0,75 Ko de JavaScript compressé,
  +0,2 Ko d'`index.html` compressé.

**Reste** (réglé le 23/12, voir plus bas) : le journal « pendant votre absence », la donnée la plus lente, s'insère tard
dans le rail et fait passer la ligne d'en-tête du téléphone sur deux lignes ; à la tablette ralentie, une vague peut encore
suivre le plafond.

## Suite du 23 décembre : le ciel et « Pendant votre absence » partent avec le reste

*23 décembre 2026 — appliqué (v3.104.1) — sa réponse « Chargement » à la liste de ce qui arrivait encore après le squelette.*

**Le problème.** Une fois le squelette parti, quatre choses bougeaient encore : le ciel s'allumait d'un coup ; « Pendant
votre absence » s'insérait en tête du rail et le poussait ; sa phrase faisait passer l'en-tête du téléphone sur deux
lignes ; sur une tablette lente, le plafond tombait juste avant la dernière vague de données.

**La décision.**

- **Le ciel** attendait 600 ms après la première peinture, pour laisser passer le contenu. Sous le squelette, rien n'est
  montré : il se prépare aussitôt. Il ne paraît qu'avec sa première image (`paraitre`, `ciel.js`) : net sous le
  squelette, en fondu de 0,6 s s'il arrive après (sans fondu quand les animations sont réduites). Le texte ne passe au blanc,
  sous un ciel sombre en thème clair, qu'une fois ce ciel dessiné.
- **« Pendant votre absence »** lisait la présence après la découverte, qui ne lui sert à rien : elle part dès le premier
  rendu. Seul ce qui s'est passé pendant l'absence attend l'index (la sonnette, le colis, les entités masquées). Ce
  qu'on a lu est gardé par l'écran (`loggia-absence-lue`) et reparaît à l'ouverture suivante, relu derrière. La clé
  porte le compte, l'état de chaque personne et l'heure de son dernier changement : un départ, un retour ou un autre
  compte l'écarte.
- **Tenir, mais borné** : ces deux-là retiennent le squelette 1,5 s au plus depuis le premier dessin de l'Accueil
  (`PATIENCE_MS`). Un historique lent ou un pilote graphique qui compile longtemps ne mènent pas au plafond.
- **Plafond** : 4 s, inchangé ; au moins 1,5 s (au lieu de 1 s) après le premier dessin quand le code a tardé.

**Ce que ça change.** Démo, processeur ralenti six fois, réponses retardées de 150 à 600 ms, passages alternés avant et
après, deux au téléphone et deux à la tablette : décalage cumulé après le départ du squelette 0,018 → 0 et 0,025 à
0,028 → 0 ; aucun élément visible ajouté ensuite ; le squelette ne part pas plus tard. Avec un historique à 2,5 s par
lecture, il part au même moment qu'avant, à 0,2 s près, et la carte arrive ensuite, cette fois-là seulement.

## Suite du 23 décembre, au soir : un appareil rapide attend aussi

*23 décembre 2026 — appliqué (v3.104.2) — sa remarque, vidéo de la tablette à l'appui : « sur tablette le chargement est toujours le même, pas
de squelette ».*

**Le problème.** Un appareil qui avait dessiné Loggia moins de 0,4 s après le début de la page levait le squelette
aussitôt : « personne ne l'a vu, l'écran est déjà prêt ». Dessiné n'est pas rempli : à cet instant, aucune réponse de Home
Assistant n'est arrivée. Sur une tablette au code déjà en cache, l'Accueil se montrait incomplet et se remplissait par
vagues, sans squelette. La même tablette passait d'un côté ou de l'autre du seuil d'une ouverture à l'autre. Les mesures
précédentes ne l'avaient pas vu : processeur ralenti six fois, ou cache interdit, Loggia se dessinait toujours après 0,4 s ;
et la démo n'a ni réglages de serveur ni profil de compte.

Ces deux-là redessinent pourtant tout l'écran, l'un puis l'autre (la clé `srv:…` de `App.jsx`) : l'Accueil se montrait sous
« Administrateur », puis le vrai profil arrivait, les Scénarios disparaissaient et revenaient avec leur réponse.

**La décision.**

- **Plus de départ au temps écoulé.** Seuls les tenues et le calme disent que l'écran est prêt.
- **Le profil tient le squelette** (`profilSu`) : les réglages du serveur lus et le profil du compte choisi. Il ne tient plus
  si le serveur ne donne pas de réglages (la démo, un composant absent), si la découverte échoue, ou devant la question
  « Cet écran est-il l'un de ceux-ci ? », qui attend une réponse.
- **La rangée des Scénarios tient le squelette** jusqu'à sa réponse, 1,5 s au plus, à chaque montage.
- **L'accueil de la première installation** ne lève le squelette qu'une fois les réglages lus : avant, on ne sait pas s'il a
  lieu.
- Le plafond de 4 s ne change pas.

**Ce que ça change.** Démo construite, code en cache, réponses retardées de 150 à 600 ms, réglages de serveur et profil de
compte simulés :

| Appareil | Vagues visibles après le départ | Décalage cumulé | Départ |
|---|---|---|---|
| Tablette | 5 → 0 | 0,25 → 0,00 | 0,4 s → 2,7 s |
| Téléphone | 3 → 0 | 0,09 → 0,01 | 0,3 s → 2,5 s |
| Ordinateur | 6 → 0 | 0,17 → 0,00 | 0,3 s → 2,6 s |
| Objets, tablette | 3 → 0 | 0,21 → 0,01 | 0,2 s → 2,2 s |

- Cinq autres tirages de délais à la tablette, jusqu'à 780 ms par réponse : 3 à 7 vagues → 0.
- L'écran entier se montre 0,35 s après son dernier ajout, le temps du calme : c'est le prix, et l'écran partiel ne se voit
  plus. Une maison qui répond en moins de 30 ms se montre à 1,3 s.
- Processeur ralenti trois fois : 0 à 1 vague → 0, même départ (4,0 à 4,2 s).

**Reste.** Processeur ralenti six fois, avec les réglages et le profil, le plafond lève le squelette avant la fin : une à six
vagues le suivent encore, comme avant. L'effacer demanderait un plafond plus long, donc un écran figé plus longtemps.

## Tenu par

`index.html` · `src/squelettes.jsx` · `src/premierecran.js` · `src/index.css` (`.o-squelette`) ·
`tests/squelettes_1012.test.mjs` · `tests/premierecran_2112.test.mjs` · `docs/guide-ux.md`, règle 47. Depuis le 23/12 :
`src/App.jsx` (`profilSu`) · `src/accueil/briques.jsx` (`ScenariosAccueil`) · `src/ciel.js` · `src/wx3d.jsx` · `src/absence.js` · `src/accueil/absence.jsx` · `tests/absence.test.mjs` · `tests/lot14_webgl.test.mjs`.
