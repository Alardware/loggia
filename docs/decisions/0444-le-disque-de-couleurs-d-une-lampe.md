# 0444 — Le disque de couleurs d'une lampe

*30 décembre 2026 — appliqué (v3.107.0)*

*Remplace la palette de l'ADR [0197](0197-la-carte-et-la-fiche-d-une-lumiere.md) pour une lampe à couleurs.*

## Le problème

La fiche d'une lampe à couleurs avait deux onglets, Blancs et Couleurs, un curseur de teinte et six boutons rectangulaires. Le curseur demande
de viser. Six couleurs, c'est peu, et aucune n'est douce : une veilleuse rose pâle ne se réglait pas depuis Loggia.

## La décision

- **Un disque, sans onglet.** Un blanc au centre, six tons pâles autour, puis douze couleurs, tous les 30 degrés. Chacune a son nom, dit au
  lecteur d'écran et écrit en haut du panneau : « Turquoise pâle ». Un appui suffit.
- **L'anneau dit la couleur du moment.** Arc-en-ciel quand la lampe est éteinte, il prend la couleur touchée, avec un petit rebond. La pastille
  cerclée est celle que la lampe éclaire vraiment ; entre deux pastilles, aucune ne l'est, et l'anneau montre la vraie.
- **Les blancs restent.** Le neutre est au centre ; Chaude, Douce et Froide sont dessous. Un ruban sans blanc réglable a le sien au centre.
- **Jamais deux blancs pareils.** Une ampoule qui s'arrête à 4 000 K ne montre plus « Froide » : c'était la même lumière que « Neutre ».
- **Les curseurs aussi**, repliés sous « Réglage fin ». Le curseur de teinte garde la force d'un ton pâle.
- **La couleur se voit tout de suite**, sur la fiche et sur la carte derrière, sans attendre la lampe. Si elle ne la prend pas, l'écran redit la
  vraie au bout de six secondes, comme pour l'allumage et la luminosité.
- **Un ton pâle est envoyé à 45 % de saturation**, et se dit pâle entre 20 et 55 %. En dessous de 20, c'est un blanc, comme avant.
- **Seul un appui choisit.** Un doigt posé sur une pastille pour faire défiler la fiche ne commande rien.

## Les conséquences

- Une lampe qui n'a que des blancs garde sa fiche : un curseur et ses blancs, sans disque.
- Le panneau est plus haut qu'avant : le disque prend 292 px. Sous 300 px de large, il rétrécit, et ses pastilles avec lui.
- Tout est écrit à la main, sans bibliothèque, et chargé avec la fiche : rien de plus au démarrage qu'une attente partagée de la couleur.
- « Animations réduites », de l'appareil ou du système : ni écart, ni rebond.
- Le composant Python ne change pas.
- Garde : `tests/disque_couleur_3012.test.mjs`.
