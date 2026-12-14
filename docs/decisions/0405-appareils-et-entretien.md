# 0405 — Les appareils disent ce qui va manquer, et un appareil qui dort n'est pas en panne

*13 décembre 2026 — appliqué (v3.103.0) (lot C des cartes du 11/12 : C20, C21, C22, C23, M3, M4, M8, M13)*

## Le problème

Huit manques retenus dans le rapport des cartes du 11/12, tous du même côté : ce qu'un appareil publie et que l'écran ne disait pas.

- Une tablette murale qui se décharge s'éteint sans prévenir (C20).
- « 12 jours restants » ne s'écrivait que si l'appareil publie lui-même ce chiffre : une pile à 34 %, une brosse à 22 % ne disaient
  rien de leur rythme (C21).
- Un téléphone perdu dans le canapé : rien pour le faire sonner (C22).
- Un appareil Zigbee muet recevait la piste générale de la maille, même quand son lien était faible juste avant (C23).
- Les détecteurs de fumée qui publient un bouton de test ou de silence ne le montraient pas (M3).
- Le fioul, le propane : aucune cuve, aucun « il reste environ 18 jours » (M4).
- La voiture électrique presque vide et pas branchée le soir n'était pas dite — l'ADR 0392 l'avait laissée hors champ (M8).
- Aucune imprimante : ni l'encre par couleur, ni la différence entre une imprimante qui dort et une imprimante en panne (M13).

## La décision

Chaque point suit les règles de la maison : un bouton, une jauge ou une ligne n'existe que si l'appareil le publie (règle 46), la
découverte suffit sans rien régler, un appareil a sa carte et sa popup, une information va au rail, un point d'attention reste rare
et dit quoi faire. Rien n'est reconnu au nom : la plateforme, la clé de traduction, la classe, l'unité, ou un drapeau que le
composant pose dans l'index à la clé stable du bouton.

- **C20.** Une ligne du rail d'administration (`tablettes.js`, chargé avec `systemecalc.js`) : une application compagnon ou un
  Fully Kiosk sous 20 %, qui dit ne pas charger (`discharging`, `not_charging`, une prise ou une charge binaire éteinte), et
  qu'aucune personne ne porte. « Tablette entrée : 14 %, pas sur secteur ». Deux frères qui se contredisent : on se tait.
- **C21.** `restant.js` : la pente de l'historique depuis le dernier remplacement (une remontée d'au moins 15 points), au moins
  3 points sur 3 jours, une pente d'au moins 0,05 %/j, un an au plus ; sinon rien. Sous une pièce d'usure (« environ 5 semaines »)
  et sous une pile qui tombera sous son seuil dans les deux mois (« à changer dans environ 3 semaines »). L'historique se lit une
  fois pour toute la liste.
- **C22.** « Faire sonner » dans la feuille de la maisonnée, en deux appuis, pour une personne dont la découverte connaît un
  téléphone de l'application. Le serveur envoie au seul téléphone de CETTE personne, en son critique, avec une étiquette stable —
  jamais au service de repli ni aux autres (`regles.prevenir(personne=…)`) — et une fois toutes les 30 s par personne. Deux
  commandes neuves, ouvertes : `loggia/telephones`, `loggia/telephone/sonner`. Les textes du téléphone vivent dans `telephone.py`.
- **C23.** Dans l'aide d'une panne, sur un réseau Zigbee seulement : si l'appareil publie sa qualité de lien (clé `lqi` de ZHA,
  unité « lqi » de Zigbee2MQTT ; le capteur doit être activé) et que la dernière valeur connue — lue dans sa semaine d'historique,
  il se tait presque toujours avec l'appareil — est sous 80, « Signal faible (38 sur 255) avant de se taire : rapprochez de lui un
  appareil Zigbee branché sur secteur ». L'aide d'une panne (`aidepanne.jsx`, `pannes.js`) ne se charge plus qu'à l'ouverture de
  la fiche d'une entité muette ; le nom d'une intégration, lu par le rail au démarrage, vit à part (`nomsintegrations.js`).
- **M3.** Le composant reconnaît le bouton de test ou de silence d'un détecteur à sa clé, par intégration (Shelly, Matter, Bosch
  SHC, ZHA ; Zigbee2MQTT par la fin de l'`unique_id`) et pose `detecteur: 'test' | 'silence'` dans l'index. Dans la popup
  Sécurité, sur l'appareil d'un détecteur de fumée, de monoxyde ou de gaz : « Tester » en deux appuis, jamais pendant une alarme ;
  « Couper la sirène » d'un geste, sur le détecteur qui sonne seulement. Le danger reste à l'écran tant que le détecteur le dit.
- **M4.** Une cuve est un appareil qui publie un volume stocké (classe `volume_storage`, en L, m³ ou gallons ; ni un chauffe-eau,
  ni un thermostat, ni un robot). Sa carte et sa popup : « Environ 18 jours à ce rythme » (la pente de C21, une hausse de 3 points
  est une recharge), sa quantité, son pourcentage s'il le publie. « Commandez avant le 4 janvier » seulement quand un
  administrateur a saisi un délai de livraison (clé commune `loggia_cuves`) ; « Commandez maintenant » quand ce délai dépasse ce
  qui reste. Au rail : « Cuve presque vide » à 10 % et moins.
- **M8.** « Voiture à 14 %, pas branchée » au rail, le soir seulement, sous 20 % de la batterie de traction, quand la voiture dit
  si elle est branchée : branchée (le câble suffit), en charge ou en route (`moving`, une vitesse), rien. La carte de l'ADR 0392 ne
  change pas.
- **M13.** Une imprimante est un appareil IPP ou Brother, reconnu à ses capteurs (états, marqueurs, clés `<couleur>_toner_remaining`,
  `<couleur>_ink_remaining`, `…_remaining_life`) ; un marqueur de toner usagé n'est pas une encre. Une jauge par cartouche, à sa
  couleur quand l'intégration la dit (Brother), neutre sinon (IPP) ; ambre à 15 %, rouge à 5 % ; « environ 5 semaines » dans la
  popup ; les pièces d'usure. Au rail : le bourrage (IPP `media-jam`) et l'encre à 5 % et moins. **Endormie n'est pas en panne**
  (règle 55 du guide) : éteinte, elle se dit « Hors ligne depuis 14:20 » en gris, avec ses derniers niveaux connus, sans alerte.

Écartés, ou laissés à trancher : la notification au téléphone d'une tablette basse, d'une cuve à commander, d'une voiture à
brancher, d'une encre vide (l'écran seul, comme le rapport le dit) ; le calcul au serveur des jours restants ; le silence des
détecteurs qui le publient en interrupteur (Tuya, certaines variantes ZHA) et ceux d'Overkiz ; une jauge Mopeka (une distance en
mm, qui demande la hauteur de la cuve) ; un capteur de cuve en % sans classe, que rien ne distingue d'un autre pourcentage ; la
couleur d'une cartouche IPP, qui ne se lirait qu'au nom du marqueur ; le bourrage d'une Brother, dont l'état est un texte libre
dans la langue de l'imprimante ; les intégrations HP hors du cœur.

## Les conséquences

- **Redémarrage de Home Assistant : oui** — un module neuf (`telephone.py`), deux commandes WebSocket, un drapeau de plus dans
  l'index (`detecteur`).
- Démarrage : l'aide d'une panne et ses règles sortent du démarrage ; la cuve et l'imprimante se chargent avec la découverte des
  appareils composés, dans un seul morceau (`reserves.jsx`), seulement dans une maison qui en a.
- Démo : la tablette murale à 14 %, la pile d'une porte et le filtre de l'aspirateur qui baissent, le détecteur de l'entrée muet
  au lien faible, le bouton de test du détecteur de la cuisine, la cuve de fioul (délai de 7 jours), l'imprimante Brother au jaune
  presque vide ; `?demo&voiture=basse`, le soir, pour la voiture.
- Tests : `tests/lotc_appareils.test.mjs`, `tests/python/test_lotc_appareils.py` ; le guide gagne la règle 55 ; les comptes de
  commandes passent de 73 à 75.
