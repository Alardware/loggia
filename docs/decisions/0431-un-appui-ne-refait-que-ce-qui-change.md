# 0431 — Un appui ne refait que ce qui change

*27 décembre 2026 — à l'essai (rien de publié) ; audit du mouvement, points U36 à U40*

*Complète l'ADR [0426](0426-aucune-regle-ne-surveille-le-style-de-toute-la-page.md) (aucune règle ne surveille toute la page) et l'ADR
[0430](0430-en-edition-rien-ne-part-et-une-saisie-ne-se-perd-pas.md) (une saisie ne se perd pas).*

## Le problème

- **U36.** Allumer une lampe dans la vue Objets faisait recalculer trois fois les styles des 2 800 éléments de la page. Deux causes : la
  langue de la page était réécrite, identique, à chaque rendu ; et des règles cherchaient le ciel dans toute la page (`main:has(.o-wx3d)`).
- **U37.** Sans le serveur de Loggia, le réglage des cuves est relu à neuf à chaque appel : la liste des appareils se refaisait à chaque fois.
- **U38.** Une fiche ne se fermait au doigt qu'au-delà de 120 pixels. Un geste vif et court la faisait revenir.
- **U39.** Au lâcher d'une carte, toutes les autres changeaient de place d'un coup : on ne voyait pas ce qui avait bougé.
- **U40.** Pendant qu'on cherche une couleur, son nom restait celui d'avant.

## La décision

- **La langue ne s'écrit que si elle change**, et **`<main>` porte la réponse** : `o-ciel-la`, `o-ciel-sombre`, aux mêmes conditions que le
  ciel. Aucune règle ne cherche plus le ciel.
- **La liste des appareils compare le réglage des cuves par son contenu.**
- **Un geste vif ferme la fiche** : plus d'un demi-pixel par milliseconde au moment où le doigt part. Le voile s'éclaircit à mesure. Une fiche
  à remplir garde les 120 pixels, sauf si elle sait demander (`garde`) : elle pose alors sa question. Une fiche qui se remplit sans champ,
  avec des pastilles seulement, le dit par `data-saisie`.
- **Après « Continuer la saisie », la fiche reprend le clavier** : Échap y répond de nouveau.
- **Chaque carte glisse de son ancienne place à la nouvelle**, en 280 ms ; la carte posée part du doigt. Si le serveur rend l'ordre un instant
  plus tard, les cartes attendent sa réponse. Avec « Animations réduites », elles se rangent sans glisser.
- **Le nom de la couleur suit le doigt**, ou la flèche tenue. L'ordre ne part qu'au lâcher. Si la lampe n'a pas répondu après six secondes, le
  nom et le repère reviennent à ce qu'elle est.

Écarté : une bibliothèque d'animation. Le navigateur sait déjà faire tout cela, et le fichier de démarrage est à 2 Ko de sa limite.

## Mesuré

Un appui sur une lampe, dans la démonstration ; durées sur un processeur ralenti quatre fois :

| | Avant | Après |
|---|---|---|
| Éléments recalculés, vue Objets | 9 230 | 972 |
| Éléments recalculés, Accueil | 7 909 | 1 317 |
| Image affichée après l'appui, vue Objets | 218 à 239 ms | 50 à 61 ms |

L'Accueil a les mêmes styles calculés avant et après, élément par élément, de jour, de nuit et sous l'orage, en clair et en sombre, sous les
thèmes Loggia, Prisme, Material et Tokyo Night.

## Les conséquences

- Aucun redémarrage de Home Assistant.
- Les autres fiches à remplir ne demandent pas encore avant de se fermer d'un appui à côté : la règle 73 du guide les attend.

## Tenu par

`tests/audit_motion_2712.test.mjs`, `tests/ciel_volume.test.mjs`, `tests/audit_suite_2712.test.mjs`.
