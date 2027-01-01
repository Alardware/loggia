# 0445 — L'arc d'une durée

*31 décembre 2026 — appliqué (v3.107.0)*

*Précise les ADR [0341](0341-un-minuteur-pour-les-medias.md) et [0418](0418-chercher-agir-editer-lire-son-energie.md) : « Autre durée » d'un minuteur.*

## Le problème

« Autre durée » se réglait avec deux boutons, de 5 en 5 minutes, à partir de 25. Aller à 2 h demandait dix-neuf appuis. Rien ne disait à quelle
heure la lampe s'éteindrait avant d'avoir démarré. Et le minuteur parti, on ne voyait qu'une ligne de texte.

## La décision

- **Un arc, de 5 min à 4 h.** Une heure est tout en haut : la première moitié va de 5 en 5 min, la seconde de 15 en 15. On vise bien là où l'on
  choisit souvent.
- **Au centre, la durée et l'heure de fin** : « 55 min », « S’éteint à 22:40 ». L'heure suit la poignée, avant tout envoi.
- **Trois façons de régler.** Tirer la poignée, toucher l'arc, ou − et + pour 5 min partout. Au clavier, un seul curseur : flèches, Page haut et
  Page bas, Début et Fin.
- **Rien ne part avant « Démarrer ».** Les durées toutes faites, elles, partent toujours d'un appui.
- **Au doigt, seule la poignée se tire.** Un doigt posé sur l'arc fait défiler la fiche ; un appui franc y va. À la souris, on part de partout.
- **Le vide du bas ne se traverse pas.** Passé 4 h on reste à 4 h : jamais de retour à 5 min d'un geste trop long. *Assoupli par l'ADR
  [0446](0446-la-poignee-reste-sous-le-doigt.md) : revenue sur l'arc, la poignée suit le doigt.*
- **Le minuteur qui tourne se voit** : le même arc, sans poignée, se vide avec le temps qui reste ; le décompte et l'heure de fin sont au centre.
  Au-delà de 4 h, il est plein.
- **Les quatre fiches ont le même** : lampe, prise, interrupteur, lecteur. Chacune garde ses mots : « Se coupe à », « S’arrête à ».

## Les conséquences

- Le sous-titre garde sa phrase pendant que le minuteur tourne : l'heure ne s'écrit plus deux fois.
- La fiche d'un lecteur perd sa copie du réglage : la durée libre vit à un seul endroit.
- Le panneau est plus haut quand l'arc est là : 250 px. Il rétrécit sous 292 px de large.
- Où l'heure s'écrit en toutes lettres (« 3 godz. »), l'échelle prend son symbole, « 3 h » ; le centre garde le mot.
- Tout est écrit à la main, sans bibliothèque, et chargé avec la fiche : rien de plus au démarrage.
- « Animations réduites », de l'appareil ou du système : la poignée va à sa place sans glisser.
- Aucun texte nouveau à traduire. Le composant Python ne change pas : il prend déjà toute durée d'une minute à un jour.
- Garde : `tests/arc_duree_3112.test.mjs`.
