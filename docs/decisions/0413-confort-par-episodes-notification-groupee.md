# 0413 — Le confort se juge par épisodes, et tout ce qui dure tient dans une seule notification

*14 décembre 2026 — appliqué (v3.103.0) (lot K des cartes du 11/12 : K6 et K7 ; K8 à K13 ne sont pas retenus, K13 est exclu : le lot ne commande rien)*

## Le problème

Une pièce à 15,9 °C, un CO₂ qui monte quand on cuisine, l'humidité après une douche, le bruit d'une fête : rien de cela ne vaut un
téléphone qui sonne. Et ce qui vaut une alerte (une chambre à 12 °C depuis une heure) ne doit se dire qu'une fois, pas toutes les cinq
minutes. La veille de chaleur d'une pièce (ADR 0402, C4) juge déjà la durée pour la chaleur ; le froid, l'humidité, le CO₂, les particules
et le bruit n'avaient rien de pareil — et plusieurs alertes de confort à la fois feraient plusieurs notifications.

## La décision

- **K6 — des épisodes.** Une famille juge chaque pièce de Home Assistant, avec ses capteurs reconnus par leur **classe** (jamais un nom).
  - Un épisode **naît** quand la mesure tient au-delà de son seuil pendant le délai de la famille ; il **ne se redit jamais** parce que le
    temps passe, seulement si la mesure gagne un pas de plus depuis la dernière valeur dite (trois fois au plus) ; il **finit** une fois la
    mesure revenue de sa marge. Une valeur muette ne change rien.
  - Cinq familles, **toutes éteintes d'office**, allumées une à une dans Paramètres › Veilles : pièce trop froide, air humide, air confiné
    (CO₂), particules fines, bruit. Le seuil et le délai se règlent par famille (jamais plus d'un seuil pour les particules, qui en ont deux).
  - **Les seuils sont ceux de Loggia**, pas ceux de la fiche : le début de « Froid » (16 °C), de « Trop humide » (70 %), le CO₂ « Élevé »
    (1 400 ppm), le bruit « Bruyant » (70 dB), les particules « mauvais » (25 / 45 µg/m³) — un test les lit sur `src/confort.js`. Les délais,
    les pas et les marges de la fiche sont des valeurs de départ (froid 15 min, +0,5 °C, marge 1 °C ; humidité 15 min, 5 points, marge 10 ;
    CO₂ 10 min, 150 ppm, marge 400 ; particules 10 min ; bruit 10 min, 5 dB, marge 10).
  - **Le froid suit le chauffage** : si un `climate` de la pièce est allumé avec une consigne publiée, le seuil ne dépasse pas la consigne
    moins un degré — une consigne d'absence à 12 °C ne fait pas sonner une pièce à 14 °C.
  - **Une annexe** (cave, garage, cellier) se reconnaît au réglage **« Annexe »** de la fiche de la pièce (`loggia_rooms[].annexe`), **jamais à
    son nom** ; elle prend ses propres seuils (froid 5 °C, humidité 80 %), et ne juge ni le CO₂ ni le bruit. Une pièce du dehors ne juge rien.
  - **Gravités.** « info » (humidité, CO₂, bruit) arrive sans sonner ; « avertissement » (froid, particules) sonne normalement ; **« critique »
    n'existe que pour le gel** : la case « Gel : alerte critique » de la famille « froid », décochée d'office, ajoute un épisode à 3 °C (0 °C
    en annexe) qui part seul, tout de suite, sur le canal critique de Loggia.
  - **Le module ne commande rien.** Il lit, juge et prévient ; aucun service de commande n'est appelé (un test lit le source).
- **K7 — une seule notification.** La liste de ce qui dure part dans UNE notification, avec une étiquette stable : la suivante la remplace,
  et elle s'efface quand tout est revenu. Jamais de « tout va bien ».
  - **Cinq minutes de regroupement** depuis le premier changement. **Rien dans les dix premières minutes** de Home Assistant. **Aux heures
    calmes ou maison vide**, la liste attend — elle n'est pas perdue, elle part dès que cela se lève. Seul le gel passe, seul, avec sa propre
    étiquette. Quand un problème quitte la liste, elle se corrige sans bruit.
  - **Deux boutons** sur le téléphone, tenus au serveur par l'événement des actions de l'application compagnon : « Reporter 4 h » cache ce
    qui est listé pendant quatre heures (cela revient si cela dure), « Compris » n'en parle plus tant que l'épisode dure — ni rappel ni
    escalade. Le compte qui appuie doit exister et être actif ; un identifiant fabriqué ne lit rien. Un compte sans application mobile n'a pas de
    bouton : `prevenir` ne met les boutons que sur les services `mobile_app_*` et le repli.
- **C4 reste telle qu'installée** : la notification d'une pièce trop chaude, son étiquette, ses deux reprises, ne changent pas. Elle ne
  rejoint pas la liste : son comportement installé ne se modifie pas sans le dire. **La veille du CO₂ de veilles.py**, éteinte d'office, peut
  commander une ventilation ; elle reste telle qu'elle est — la famille « Air confiné » ne commande rien. Les allumer toutes deux fait
  prévenir deux fois du même CO₂ : c'est dit dans la note de livraison, à trancher.
- **Écarté.** K8 à K13 ne sont pas retenus ; K13 est exclu (commander un appareil). L'indice de qualité d'air n'est pas une famille : son
  échelle n'est pas la même d'une intégration à l'autre.

## Les conséquences

- **Home Assistant doit redémarrer** : un module de plus, deux commandes WebSocket (`loggia/confort/etat`, `loggia/confort/config`), un
  fichier d'état (`loggia_confort_etat`, dans `.storage`). Un redémarrage de Home Assistant ne redit rien : les épisodes en cours et ce que
  le téléphone affiche sont relus ; seul le compte « depuis combien de temps le seuil tient » repart de zéro.
- **L'écran** : une carte « Confort par épisodes » dans Paramètres › Veilles (chargée avec elles, rien au démarrage), « En ce moment » en
  tête quand quelque chose dure ; « Annexe » dans la fiche de la pièce ; la démo montre la chambre humide depuis quarante minutes.
- **Sept langues.** Les lignes de la liste et les titres des boutons sont traduits par le serveur, dans la langue de Home Assistant.
- **Règle d'interface 57** du guide : une alerte naît d'une durée et ne se répète pas.
- **Ce qui n'est pas fait** : une famille propre à l'indice de qualité d'air ; une famille pour la chaleur (C4 la tient) ; un réglage par
  pièce du seuil de chaque famille ; la liste dans le rail d'administration.
