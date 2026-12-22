# 0414 — Chacun son téléphone, quatre alertes d'appareils sur le téléphone, la cuve que l'on désigne

*15 décembre 2026 — appliqué (v3.104.0) (lot C2 des cartes du 11/12 : C22 corrigé, C20, M4, M8 et M13 sur le téléphone, M4 pour les cuves qui ne se reconnaissent pas seules)*

## Le problème

Trois choses du lot C (ADR 0405) ne tenaient pas.

- « Faire sonner » faisait sonner le téléphone de **n'importe quelle personne** pour n'importe quel compte : un compte ordinaire pouvait
  sonner celui d'un autre, en alerte critique, sans que le silence du téléphone l'arrête.
- Quatre points d'attention — la tablette murale qui se décharge, la cuve presque vide, la voiture à brancher, l'encre vide — ne
  vivaient que dans l'écran. Si personne n'ouvre Loggia, personne ne le sait.
- Une cuve n'existait que si son capteur publiait un volume stocké (classe `volume_storage`). Une cuve de pluie à ultrasons — une
  **distance** en millimètres — ou une jauge en pourcentage sans classe n'avait ni carte, ni popup, ni alerte.

## La décision

- **C22 — chacun le sien.** Un compte ordinaire ne fait sonner que le téléphone de **sa** personne : celle dont l'attribut `user_id`
  est le compte connecté. Un administrateur les fait toutes sonner.
  - C'est le **serveur** qui tranche, jamais l'écran seul. `loggia/telephone/sonner` refuse une autre personne avec le code
    `telephone_pas_le_sien`, **avant** toute autre lecture (un compte ordinaire n'apprend pas qui a un téléphone) ; rien n'est envoyé.
    `loggia/telephones` ne liste que les téléphones que le compte peut sonner.
  - L'écran n'affiche le bouton que pour les personnes de cette liste ; le refus se dit en toutes lettres si l'on arrive quand même à le
    provoquer. La démo suit la même règle : `?demo&compte=ordinaire` a sa personne et son téléphone, l'administrateur voit un bouton par
    personne qui en a un.
  - Une lecture des personnes qui échoue ne donne jamais « toutes » : elle donne aucune.
- **Quatre alertes sur le téléphone, allumées d'office.** Le serveur les juge lui-même (`appareils_alertes.py`, `veilles_appareils.py`),
  avec la **même reconnaissance que l'écran** — classes, plateformes, rôles ; jamais un nom ni un `entity_id` écrit en dur — et les mêmes
  seuils. Une fixture commune (`tests/fixtures/appareils_alertes_parite.json`) est jouée par l'écran et par le serveur.
  - **Tablette murale** (C20) : sous 20 %, sans chargeur ni câble. Aux administrateurs.
  - **Cuve** (M4) : sous 10 %, « presque vide » ; et « commandez maintenant » quand la date de commande arrive — la date de commande
    n'existe qu'avec un **délai de livraison saisi**, comme à l'écran. Aux personnes à la maison.
  - **Voiture** (M8) : le soir, sous 20 % de la batterie de traction (jamais la 12 V), pas branchée, pas en charge, pas en route.
  - **Encre** (M13) : une cartouche sous 5 % d'une imprimante qui publie ses cartouches (pas le toner usagé, pas le bac de récupération).
  - **Le mécanisme est celui de l'ADR 0402** : une notification **par épisode**, à une étiquette stable, remplacée si elle change, **retirée**
    (`effacer`) dès que la cause est réglée ; les heures calmes et l'observation s'appliquent comme aux autres veilles. Une valeur muette ne
    ferme jamais un épisode. Une cuve ne se tait qu'une fois remontée au-dessus de 15 % ; « commandez » ne se retire qu'avec trois jours de marge.
  - **Chacune a son interrupteur** dans Paramètres › Alertes (« Les appareils de la maison »), allumé tant qu'on ne l'a pas coupé ; en
    couper un retire aussitôt sa notification.
  - **La date de commande** relit l'historique de la cuve (la pente, comme l'écran), **au plus toutes les six heures par cuve et seulement
    quand un délai est saisi** : jamais une lecture lourde pour rien.
  - Les textes du téléphone sont dans `CLES_TELEPHONE`, en sept langues.
  - Le jugement tourne une fois par heure, au démarrage de Home Assistant, et à chaque changement de `loggia_alertes` ou de `loggia_cuves`.
- **« C'est une cuve » (M4).** Dans la fiche d'un capteur, un **administrateur** peut dire qu'un capteur de **distance** (mm ou cm) ou en
  **pourcentage sans classe** est une cuve.
  - Pour une distance, il écrit la **hauteur de la cuve pleine** ; le niveau vaut la distance ÷ la hauteur, dans la même unité (ramenée au
    millimètre). Sans hauteur, il n'y a pas de niveau, donc pas de cuve — la fiche le dit.
  - Cela se range dans la clé commune `loggia_cuves`, **réservée aux administrateurs côté serveur** (elle n'est pas dans `OUVERTES_A_TOUS`).
    **Deux formes se lisent** : l'ancienne (un nombre, le délai de livraison en jours) et la nouvelle (`{ delai, mesure, hauteur, unite }`).
    Régler le délai garde la désignation, retirer la désignation garde le délai.
  - La proposition n'apparaît **que** pour un capteur qui peut en être un : jamais une batterie, une humidité, un diagnostic, ni un appareil qui
    porte déjà un volume stocké.
  - Une cuve désignée a la **même carte, la même popup et le même rail** qu'une cuve reconnue, et les mêmes alertes.
  - La démo porte un capteur à ultrasons (distance en mm) qui n'est **pas encore** une cuve.
  - **Sa fiche se trouve** : une cuve possible a sa carte dans **Objets › Capteurs**, pour tous les comptes (la désignation reste aux
    administrateurs). Sans elle, la fiche — seule à proposer « C'est une cuve » — n'était joignable qu'en épinglant le capteur à la main.
    N'entrent que les vrais candidats : rien d'un appareil qui porte aussi une **présence** (un radar publie ses distances de cible en cm),
    du **courant** (un onduleur publie sa charge en %, une prise sa puissance) ou déjà un **volume stocké** ; jamais des kilomètres ; une
    carte par appareil, comme partout dans Objets. Elle entre aussi **hors des pièces de Loggia** (garage, cave, dehors), jamais sans
    appareil physique. Tant que la découverte des appareils composés doit arriver et n'est pas là, **aucune** n'est proposée : l'encre
    d'une imprimante, le niveau d'une litière passeraient pour des cuves. Une fois désignée, la cuve prend la carte Cuve à la place.
  - Le champ de la hauteur reste **vide** tant qu'elle n'est pas dite (pas « 0 »).

## Les conséquences

- **Home Assistant doit redémarrer** : `telephone.py`, `websocket_api.py` et `veilles.py` changent, deux modules de plus. L'écran se sert
  tout seul.
- **Le démarrage de l'écran grossit à peine** : tout est chargé à la demande (la fiche du capteur, la feuille des présences, Paramètres),
  sauf la petite règle de la cuve possible, lue par Objets.
- **Deux tests anciens changent** (`test_lotc_appareils.py`) : ils faisaient sonner une personne sans compte ; ils le font maintenant en
  administrateur. Ils portent la marque `ASSERTION MODIFIÉE (15/12, ADR 0414)`.
- **Ce qui est à trancher** : les destinataires de chaque alerte (la tablette va aux administrateurs, les trois autres aux personnes à la
  maison) ; une cuve ne se désigne que pour un capteur qui a un appareil ; le bourrage d'une imprimante ne part pas sur le téléphone (le
  brief ne demandait que l'encre).
- **Ce qui n'est pas fait** : une alerte de cuve en distance qui prendrait la hauteur du vide au lieu de celle du liquide ; une cuve sans
  appareil.
