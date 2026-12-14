# 0394 — Casse de phrase, couleurs d'état sur une échelle, un seul mouvement

*9 décembre 2026 — appliqué (v3.103.0) (audit du 08/12, sa ligne « Je valide : » du 09/12, 48 points)*

## Le problème

L'audit du 08/12 a relevé ce qui, dans Loggia, faisait passe-partout : étiquettes de 11 px en capitales partout,
icônes de toutes les couleurs dans des carrés teintés, couleurs d'état reprises telles quelles d'une palette connue, petits
halos, points qui pulsent sans fin, transitions laissées sans courbe, presque tout en gras, avatars en dégradé, tiret long à
chaque phrase, quelques textes de vitrine plus vendeurs que vrais. Cinq points ont été faits le 09/12 (A1, W1, W18, A2, C1) ;
il a coché 48 des 52 restants. Non cochés, donc gardés : la bordure qui tourne d'un appareil indisponible (T6), les titres en
Newsreader italique (T9), les noms des thèmes (W17), les dégradés des graphes de l'Énergie (C4).

## La décision

- **Casse de phrase** (A6, T8) : plus aucune capitale écrite dans un texte ; « Maison » et « Système » de la barre latérale
  restent en capitales par le style. L'étiquette commune de `src/styles.js` passe à 12 px au moins, 700, sans capitales.
- **Graisses** (A7) : texte courant 500, noms et titres 700, chiffres 800 ; sur l'Accueil, quatre tailles (12, 14, 17, 28).
- **Couleurs d'état** (T1) : une échelle OKLCH, même clarté et même chroma, seule la teinte change (sombre L 0,80, clair
  L 0,46). L'alerte descend d'un cran (L 0,72 en sombre, 0,50 en clair) : à la clarté commune, son rouge n'était qu'un saumon
  qu'on prenait pour l'orange. Les flux de l'Énergie ont leurs jetons `--o-flux-*`, que chaque thème peut porter : réseau
  gris-bleu, maison neutre chaud ; les pastilles du schéma prennent la couleur de leur flux. Les thèmes de la communauté gardent
  leurs couleurs.
- **Lumière** (T5, T10, T12, T13) : plus de lueur colorée au survol, un pas de clarté au lieu d'un halo, trois jetons de flou
  (16, 12, 28), une couleur d'ombre des fiches par thème. L'orbe de l'assistant garde son halo.
- **Mouvement** (T3, T4, A11) : toutes les transitions sur la charte (`--o-dur*`, `--o-courbe*`), aucune sur `all` ni sur
  `ease` ; une seule bascule (`RondBascule`, `.o-bascule-rond`) qui glisse par `translateX` sans dépasser ; plus de pouls sur un
  état qui ne change pas.
- **Accueil et coque** (A3–A19) : avatars en aplat, présence dite par un seul anneau ; icônes neutres dans les menus et les
  Paramètres, la couleur reste aux points « À regarder » ; plus de chiffres inventés le temps du chargement ; l'état de Home
  Assistant et l'heure ne sont plus dits deux fois ; étages nommés d'après Home Assistant au téléphone ; icônes du jeu à la
  place des emojis et des dessins faits main.
- **Cartes et vues** (C2–C21) : la tuile Extérieur ouvre la fiche météo (la deuxième fiche est retirée) ; barre de confort en
  un mot et quatre mesures, sans « / 100 » ni boîtes dans la boîte ; mini-courbes avec minimum et maximum, sans tracé animé ;
  caméras « Direct » ; cartes des vues perso au gabarit ; zones de 44 px ; « Animations réduites » arrête tout ; couleurs en dur
  remplacées par des jetons.
- **Mots** (W2–W19) : le tiret long devient deux phrases ou un deux-points (103 → 3 en français) ; textes de vitrine qui disent
  ce que Loggia fait vraiment ; « fiche » et « tableau de bord » partout.

## Les conséquences

- Pas de redémarrage de Home Assistant : rien ne change côté serveur hors des textes de vitrine.
- Polonais : aucune valeur existante modifiée. Une valeur dont seule la clé française a changé de ponctuation est recopiée
  telle quelle et reste protégée (35 empreintes ajoutées). Le seuil de `tests/polonais_seba882.test.mjs` passe à 1 850.
- Tests : `tests/audit_0812.test.mjs` épingle chaque point ; les assertions changées ailleurs portent « ASSERTION
  MODIFIÉE (audit du 09/12) ».
- Pas fait : la fiche Confort garde son « Indice de confort · X / 100 » (la case visait la barre) ; le nom des cartes de la
  grille reste à 600.
