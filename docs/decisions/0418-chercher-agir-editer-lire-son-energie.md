# 0418 — Chercher, agir, éditer, lire son énergie

*24 décembre 2026 — à l'essai (rien de publié) ; audit des utilisateurs du 24/12, points U10 à U23, demandés par le propriétaire*

*Suite de l'ADR [0417](0417-la-confiance-d-abord-panne-dite-annuler-honnete-retour.md).*

## Le problème

Les mêmes huit personnes simulées, sur la démo du 24/12. Ces quatorze points ne faisaient pas douter de l'écran ; ils faisaient perdre du
temps.

- **U10.** « lampe » répondait « Aucun résultat » dans une maison pleine de lampes : la recherche ne lisait que des noms. Au doigt, elle
  n'existait pas : l'en-tête qui la porte est caché sur téléphone et tablette.
- **U11.** « Pile faible » menait à Objets sur le dernier filtre utilisé, le chauffage souvent, sans la pile.
- **U12.** La sonnette, « 3 autres » et « 6 points à surveiller » étaient du texte.
- **U13.** Renommer une lampe dans Salon ne la renommait pas dans Objets, et rien ne le disait assez. « Modifier » un favori ou une carte
  d'une vue personnalisée n'offrait ni le nom ni l'icône.
- **U14.** La galerie de cartes montrait des courbes, un journal et un agenda vides, sans rubrique ni recherche. La carte Météo y manquait.
- **U15.** Quatre durées fixes pour éteindre une lampe, une durée libre pour la télé.
- **U16.** « Consommation du jour » donnait l'achat au réseau : le soleil consommé sur place n'y était pas.
- **U17.** Sous « Production de l'année », l'économie du mois.
- **U18.** « Heures creuses à partir de 13:00 », au-dessus d'une barre qui ne montrait rien à 13 h, dans une couleur qui changeait d'un
  endroit à l'autre.
- **U19.** « Partir en vacances » ne disait pas quels chauffages suivraient.
- **U20.** Les chiffres d'énergie de la démo se contredisaient d'une tuile à l'autre.
- **U21.** L'Accueil de la tablette n'avait pas l'heure, et personne ne savait qu'un écran de veille l'affiche en grand.
- **U22.** Le mode enfant annonçait « code demandé pour modifier » dans une maison sans code.
- **U23.** Au clavier, aucun contour sur les couleurs d'une lampe, et un contour presque invisible dans les menus.

## La décision

- **La recherche comprend les mots courants** (U10), dans les sept langues : `motscourants.js` range sous dix familles les mots qu'on tape
  pour elles. Le nom exact passe d'abord ; puis la famille et la pièce (« lampe salon » trouve « Plafonnier »). Un seul mot propose aussi la
  famille entière, qui ouvre Objets sur sa puce. Les caméras et les serrures se cherchent. « Sauvegarde » trouve « Exporter la configuration ».
- **Une loupe dans Objets, au doigt** (U10). Pas une nouvelle barre partout : c'est là que la liste est longue.
- **La recherche quitte le démarrage** : `chrome/recherche.jsx` se charge quand on l'ouvre.
- **Une ligne ouvre ce dont elle parle** (U11, U12) : la pile, l'encre, l'appareil en défaut ouvrent leur fiche ; la sonnette et le colis, la
  caméra de la porte ; le mouvement et l'ouverture, leur capteur. « 3 autres » déplie. La phrase du bandeau mène à « À surveiller ». Une ligne
  sans rien à ouvrir reste du texte, sans chevron.
- **Un nom vaut ici, ou dans toutes les vues** (U13). « Cette vue » reste le choix par défaut. « Toutes les vues » nomme les vues touchées et
  les noms qu'elle remplace AVANT d'enregistrer, puis se défait cinq secondes. Elle n'écrit que dans le profil actif.
- **« Modifier » ouvre la même feuille partout** (U13) : pièces, Objets, favoris de l'Accueil, vues personnalisées. Une horloge ou une rangée
  de pastilles, sans entité à renommer, gardent la petite fiche.
- **La galerie montre vos appareils** (U14), sous six rubriques, avec une recherche. Ce que la maison n'a pas est un exemple, et le dit. Une
  vraie caméra n'y montre que son nom : ouvrir son direct réveillerait une caméra sur pile. La galerie se charge à l'ouverture.
- **Une durée libre pour les lampes, les prises et les interrupteurs** (U15) : le réglage de la télé, de 5 min à 4 h.
- **Au doigt, « Mode édition » referme le menu**, qui restait par-dessus les cartes à modifier.
- **La consommation est un bilan** (U16) : achat + production − revente, + décharge − charge de la batterie. Il se dit seulement si chaque
  pièce connue se lit ; sinon l'étiquette devient « Achat du jour ». Le coût reste celui de l'achat. La règle vaut pour le jour, l'historique,
  le calendrier, les bilans du mois et de l'année, et la carte « Énergie maison » des vues personnalisées.
- **Un compteur désigné à la main n'est complété que s'il est reconnu** (U16) : il vaut, à 2 % près, ce qu'un jeu de compteurs d'achat a
  compté. Un seul jeu suffit. Le compteur du tableau et ceux de la fiche peuvent s'écarter de quelques pour cent dans la journée : comparé au
  seul tableau, un capteur désigné ne serait pas reconnu, et rien ne changerait à l'écran.
- **L'économie du mois ne se dit plus sous l'année** (U17) ; elle reste dans la carte du tarif, sous son nom.
- **La barre du tarif montre ce qui vient** (U18), en plus clair, des mêmes plages que la phrase. Le tarif n'en publie pas, ou le capteur les
  contredit : elle s'arrête à maintenant. Les heures creuses sont vertes partout.
- **« Partir en vacances » nomme qui suit et qui ne change pas** (U19), avec la raison, d'après la règle du serveur.
- **La démo raconte une seule maison** (U20) : tout sort d'un modèle heure par heure, où ce qui entre égale ce qui sort.
- **L'heure est dans le bandeau de la tablette** (U21), à côté des personnes ; pas au téléphone, dont la barre d'état la porte, ni à côté du
  widget « Heure ». Le premier lancement propose l'écran de veille à une tablette, éteint : c'est une proposition.
- **Le mode enfant dit la vérité sur son code** (U22). L'audit proposait « aucun code : tout le monde peut modifier ». C'était faux : sans
  code, le composant n'ouvre qu'aux administrateurs (ADR 0279). L'écran dit donc « aucun code créé », explique qu'un écran connecté en
  administrateur laisse tout modifier à qui le tient, et crée le code sur place. Avec un code : « demandé aux autres comptes ».
- **Le contour du clavier est le même partout** (U23) : aucun `outline` en ligne sur les teintes ; l'option visée d'un menu porte l'accent,
  ou le blanc sur le bleu plein.

## Écarté

- **Chercher par approximation** (« lanpe »). Une faute de frappe se voit ; une réponse à côté se croit.
- **Ouvrir la liste de toutes les piles depuis une pile.** Un point parle d'un appareil : on ouvre celui-là. La liste reste dans Objets.
- **Proposer la veille à chaque tablette déjà installée.** Une proposition qui revient sur l'Accueil de tous les jours est du bruit ; le
  réglage reste dans Paramètres › Apparence.
- **Renommer dans Home Assistant.** Le nom y sert aussi aux automatisations et à la voix ; Loggia n'y touche pas.
- **« Toutes les vues » par défaut.** Un nom court choisi pour une petite carte ne doit pas gagner les autres sans qu'on l'ait demandé.
- **Additionner toujours la production.** Un capteur désigné à la main mesure peut-être déjà toute la maison : le soleil y compterait deux fois.
- **« Baissés à 17° ».** Un planning à l'Arrêt remonte, lui, en Hors-gel : on dit « suit », et le mode.
- **Le prix d'une heure entièrement couverte par le soleil ou la batterie** reste celui de l'heure précédente (`prixParHeure`) : à revoir le
  jour où une maison à batterie le demande.

## Ce que ça donne

`src/chrome/recherche.jsx`, `src/motscourants.js`, `src/versobjets.js`, `src/accueil/briques.jsx` (`LigneAutres`, `HeureBandeau`,
`CarteAttention`), `src/accueil/absence.jsx`, `src/ficheenfant.jsx`, `src/edition/nompartout.js`, `src/edition/apercus.js`,
`src/edition/galeriecartes.jsx`, `src/minuteurlibre.jsx`, `src/energiemaison.js`,
`src/bilanjour.js`, `src/tarif.js` (`journeeTarif`), `src/barremaison.jsx` (`suiviVacances`). Rien ne change côté composant Home Assistant.

**Tenu par.** `tests/chercher_agir_2412.test.mjs`, `tests/fiche_enfant.test.mjs`, `tests/edition_2412.test.mjs`, `tests/minuteur_lampe_2412.test.mjs`, `tests/bilan_maison_2412.test.mjs`,
`tests/tarif_a_venir_2412.test.mjs`, `tests/vacances_qui_suit_2412.test.mjs`, `tests/demo_energie_2412.test.mjs`
