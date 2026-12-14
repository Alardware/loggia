# 0397 — Ce qu'on touche répond d'abord

*10 décembre 2026 — appliqué (v3.103.0) (audit de rapidité sur appareils lents du 10/12, sa réponse « Les 14 conseillés » ; points
P13a, P4a, P13b ; P4a « à la demande », pas un délai fixe)*

## Le problème

Sur une tablette murale ou un téléphone lent, un geste attendait tout ce qu'il déclenchait avant de se voir :

- **Les petits dessins se redessinaient pour rien** (P13a). Une bascule de lumière sur l'Accueil redessinait 520
  composants dans la démo, dont des centaines d'icônes, de glyphes et de pastilles dont rien n'avait changé.
- **La recherche refaisait toute sa liste à chaque lettre** (P4a), avant d'afficher la lettre, et recalculait les noms
  sans accents de toute la maison à chaque fois.
- **Ouvrir Objets gelait l'écran** (P13b) : toutes les cartes d'un bloc, 1 915 composants dans la démo. Au processeur
  ×6, les premières cartes arrivaient à 6,0 s, et l'écran ne répondait plus pendant 5 s d'une seule tâche.

## La décision

- **`memo` sur cinq dessins sans état** : `Ico`, `Fi`, `RondBascule`, `FlipText`, `IcoFigee`. Leur comparaison,
  `memesProps` (`src/memes.js`), lit `style` clé par clé — un style écrit en ligne est neuf à chaque rendu mais pareil —
  et tout le reste à l'identique : une fonction neuve, un enfant neuf redessinent comme avant. Chacun garde un
  `displayName` : esbuild renomme la fonction gardée (« Ico2 »).
- **Jamais `memo` sur ce qui lit la langue ou un réglage au rendu** : un changement de langue redessine l'application
  sans la remonter. `Num` (le séparateur décimal), `WeatherIco` (le nom du temps, « Ciel animé »), `GlypheCarte`
  (l'icône choisie) et `PastilleScenario` restent des fonctions ordinaires.
- **La recherche suit la valeur différée** (`useDeferredValue`) : la lettre s'affiche tout de suite, la liste suit dès
  que l'appareil est libre, et une lettre qui arrive entre-temps l'emporte. Pas de délai fixe : un appareil rapide ne
  change pas. La liste ne se refait que si ce qu'elle montre change (`useMemo`) — l'état de la maison en fait partie,
  pour qu'une lampe rallumée ailleurs reçoive le bon ordre. Les noms sans accents se préparent une fois par feuille
  ouverte. Entrée agit sur la ligne qu'on voit.
- **Objets s'affiche par tranches** (`useParTranches`, `src/partranches.js`) : huit cartes d'abord, le premier écran
  d'un téléphone, puis huit de plus à chaque tour libre ; entre deux, le navigateur peint et traite les appuis. Un
  autre filtre repart de la première tranche. En édition, tout d'un coup : on range les cartes, et glisser vers une
  carte pas encore dessinée serait impossible ; quitter l'édition garde tout ce qu'elle a montré. Les sections de
  Capteurs gardent leur liste entière.
- **Pas de transition pour les tranches.** Une transition recommence à chaque mise à jour ordinaire ; la barre de
  lecture d'un média en fait trois par seconde. Mesuré : avec des transitions, la dernière carte arrivait à 14 s.
- **La position gardée attend la page** (App.jsx) : après un rechargement, elle attend tant que la page grandit, quinze
  secondes au plus, et lâche au premier geste (molette, doigt, touche, clic) : on ne reprend pas une page qu'on a
  commencé à faire défiler.

La règle entre au guide de l'interface (règle 48).

## Ce que ça change

Mesuré sur la démo construite, format ordinateur (1 440 × 900) :

- **Rendus** (processeur normal) : une bascule de lumière redessine 230 composants au lieu de 520 ; cinq lettres dans
  la recherche, 134 au lieu de 268 ; l'Accueil au repos, 55 au lieu de 92.
- **Ouvrir Objets** (processeur ×6, médianes de trois passages) : premières cartes à 1,1 s au lieu de 6,0 s ; l'appui
  rend la main en 1,1 s au lieu de 5,1 s ; la plus longue tâche dure 1,0 s au lieu de 5,0 s. La grille complète arrive
  plus tard, à 8,8 s au lieu de 6,0 s : le travail total ne baisse pas, il ne bloque plus l'écran d'un seul tenant.
- **Ce qui ne bouge pas de façon mesurable** au processeur ×6 : la durée d'une bascule (médianes de sept passages,
  352 ms avant, 368 ms après — l'écart d'un passage à l'autre dépasse la différence) et celle de la première lettre de la
  recherche (environ 240 ms avant comme après). Le profil de cette lettre montre surtout du travail du navigateur
  (styles, mise en page), peu de JavaScript ; les lettres suivantes passent sous 16 ms, avant comme après.
- Essayé dans la démo au processeur ×6, ordinateur, tablette (1 280 × 800 tactile) et téléphone (390 × 844) :
  tranches de huit, position rendue après un rechargement (3 500 px à 4,1 s sur ordinateur, 2 600 px à 2,4 s au
  téléphone, 2 000 px à 3,2 s sur tablette), abandonnée après un coup de molette, édition entière, résultats de la
  recherche identiques à ceux d'avant mot pour mot.
- Pas de redémarrage de Home Assistant : le frontend seul change.

## Hors champ

- Le retour à l'Accueil par étapes et la navigation en transition : sous les mises à jour fréquentes de Home
  Assistant, une transition recommencerait sans fin, et elle se combine mal avec le chargement des vues à la demande.
- `HeaderCtx` mis en cache : sa valeur porte l'état de la maison, qui change à chaque mise à jour ; rien à gagner.

## Tenu par

`src/memes.js` › `memesProps` · `src/partranches.js` › `useParTranches` · `src/chrome/entete.jsx` › `SearchSheet` ·
`src/App.jsx` (position gardée) · `tests/reactivite_1012.test.mjs` · `docs/guide-ux.md`, règle 48.
