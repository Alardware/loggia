# 0430 — En édition, rien ne part ; et une saisie ne se perd pas

*27 décembre 2026 — à l'essai (rien de publié)*

*Complète les ADR 0125 (ranger ses cartes n'est pas réservé à l'administrateur), 0417 et 0418 (l'audit du 24 décembre) et
[0429](0429-un-ciel-qui-a-une-epaisseur.md). Aucun réglage enregistré ne change de forme.*

## Le problème

La suite de l'audit a essayé les scénarios, le mode édition et les quinze thèmes. Douze points, dont un grave :

- **En édition, toucher la carte d'un scénario le lançait** (U24). On voulait la modifier, la maison s'éteignait. Les ambiances lumineuses de
  la même page s'appliquaient elles aussi.
- La fiche d'un scénario à moitié remplie disparaissait d'un toucher à côté, d'Échap ou de la croix (U25). Elle montrait quarante icônes avant de
  demander ce que le scénario fait (U26), laissait enregistrer un scénario sans action (U29), et « Remettre d'origine » effaçait tout d'un
  appui (U30). L'icône choisie s'appelait « sparkles » (U31).
- Ajouter un scénario demandait de passer par le mode édition (U27). Un compte ordinaire remplissait toute la fiche avant d'apprendre que le serveur
  la refuse (U28).
- « Supprimer » débordait de son bouton sur toutes les cartes d'un téléphone de 360 à 390 px (U32). Les ciels à essayer recouvraient les chiffres de
  l'Accueil (U33).
- Dans l'orbe de l'Énergie, le texte se perdait sur le vert : 1,3 pour 1 dans un thème (U34). Le matin, le soleil se levait derrière le nom et les
  chiffres (U35).

## La décision

- **Le mode édition ne commande rien.** Toucher une carte ouvre sa fiche ; pour un compte qui ne peut pas la modifier, elle ne fait que se ranger.
  Les ambiances dorment pendant ce temps (`inert`).
- **Une fiche sait dire non.** `BottomSheet` accepte une `garde` : le voile, Échap, la poignée, la croix et Retour passent par elle. Une fiche où l'on a
  écrit pose la question ; une fiche intacte se ferme comme avant. Une fiche qui se ferme d'elle-même — enregistrée, ou l'écran rendu à l'accueil —
  n'a rien à demander.
- **Le bouton bleu ne perd rien.** Dans cette question, « Continuer la saisie » vient en premier et reçoit le clavier ; « Abandonner » passe dessous, en
  rouge. C'est la seule exception à la règle d'un bouton unique par alerte.
- **Un bouton grisé dit pourquoi** : « Donnez un nom au scénario. », « Ajoutez au moins une action. », « Choisissez une pièce. » Un scénario déjà
  enregistré se renomme et se masque toujours, même s'il n'a aucune action.
- **Le nom, les actions, puis l'icône.** Les quarante icônes proposées ont un nom dans les sept langues.
- **« Ajouter » est à droite du titre**, pour qui peut composer un scénario.
- **« Pièce de la TV ou de l'enceinte »** ne se propose qu'aux scénarios dont le serveur trouve cette pièce tout seul. Ailleurs, « Une pièce » demande
  laquelle : sans elle, l'action ne visait rien.
- **« Modifier » et « Supprimer » prennent chacun la place de leur mot.** Quand la carte est trop étroite pour les deux (360 px en français, 390 en
  néerlandais), le crayon et la corbeille les remplacent ; le nom lu par un lecteur d'écran reste entier.
- **Les ciels à essayer ont leur rangée**, sous les chiffres.
- **Dans l'orbe, chaque ligne suit l'eau.** Blanche et ombrée en thème sombre ; en thème clair, blanche seulement quand l'eau la couvre entièrement.
  L'orbe elle-même ne change pas.
- **Le matin, l'ombre est d'abord autour des lettres.** Un voile large éteignait le soleil : il n'en reste qu'un quart, tant que le soleil est de ce
  côté. L'ombre serrée des lettres, elle, vaut toute la journée en thème sombre.

## Complément du même jour : le bandeau dit vrai

Vu en vérifiant le lot posé. Le bandeau d'édition, commun à toutes les vues, annonce « maintenez une carte, puis glissez-la » et « Tab jusqu'à une
carte, puis les flèches ». Essayé partout : vrai dans les Pièces, les Objets, les Volets, l'Énergie et la Sécurité ; faux dans les Scénarios, où seuls
les petits chevrons rangeaient, et pour les favoris de l'Accueil, qui ne connaissaient que les flèches.

- **Le geste est ajouté, la phrase reste.** L'outil qui range déjà hors édition (`useRangerLibre`) sert aussi en édition à ces deux endroits, aux mesures
  des autres vues : 200 ms au doigt, cinq pixels à la souris. Les scénarios se rangent aussi aux flèches, pour tous les comptes.
- **La section des favoris laisse la main à ses cartes** (`data-cartes`) : elle captait l'appui, et toucher un favori n'ouvrait pas sa fiche. Au
  téléphone, leur rangée défile de nouveau pendant qu'on range.
- **Un conseil d'énergie dit le jour** : « Dernier cycle en heures pleines, fini hier à 13:15 ». Lue à 11:18, l'heure seule semblait à venir.

## Ce qui a été mesuré

| | Avant | Après |
|---|---|---|
| Orbe de l'Énergie, le plus faible des quinze thèmes, clair et sombre, quatre niveaux d'eau | 1,3 | au-dessus de 4,5 pour les petits mots, de 3 pour le chiffre |
| Cartes d'Objets dont « Supprimer » déborde, de 360 à 390 px | 100 sur 100 | 0, dans les sept langues, de 320 à 430 px |
| Ciels à essayer posés sur un chiffre de l'Accueil | oui, au téléphone et sur ordinateur | non |

## Ce qui n'a pas été retenu

- **Enregistrer un brouillon tout seul** quand la fiche se ferme : une fiche abandonnée exprès reviendrait.
- **Un voile franc sur la moitié du ciel** le matin : le texte y gagnait, le soleil disparaissait.
- **Un fond uni derrière les mots de l'orbe** : une étiquette posée sur l'eau.

## Conséquences

- Une fiche qui se remplit peut passer une `garde` à `BottomSheet`. Seule celle des scénarios le fait aujourd'hui.
- Une couche du bouton Retour (`src/retour.js`) peut refuser de se fermer en rendant `false`.
- Deux règles de plus au guide : la 72 et la 73.
- Rien à redémarrer : tout est dans l'interface.
