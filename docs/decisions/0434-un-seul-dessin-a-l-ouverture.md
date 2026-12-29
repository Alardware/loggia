# 0434 — Un seul dessin à l'ouverture

*28 décembre 2026 — appliqué (v3.105.0) ; il complète les ADR 0276, 0396 et 0433.*

## Le problème

À l'ouverture, Loggia dessinait son écran trois fois sous le squelette de la page. Les réglages du serveur puis le profil du
compte remontent chacun tout l'arbre (la clé `srv:…` d'App.jsx) : le premier dessin partait sans réglages, le deuxième avec le
mauvais profil, et seul le troisième se voyait. Les deux premiers occupaient l'appareil et envoyaient à Home Assistant, en
double, les demandes de toutes les cartes ; les réponses attendues arrivaient derrière elles. Sur un appareil lent, le squelette
partait même avant le dernier dessin : l'écran se refaisait sous les yeux.

## La décision

- Rien ne se dessine tant que le profil n'est pas choisi (`useDessin`, `src/squelettes.jsx`) : la condition est celle qui
  retient déjà le squelette. La question « quel est cet appareil ? » et une découverte en échec libèrent le dessin elles aussi.
- L'attente est bornée : la moitié du temps qui reste au squelette (`patienceDessin`, `src/premierecran.js`). Passé ce délai,
  Loggia se dessine avec ce qu'elle a, comme avant. Une fois dessinée, elle ne disparaît plus. Sans squelette, aucune attente.
- Le profil se demande en même temps que les réglages, et ne se lit qu'après eux. Si le serveur n'a pas encore de liste de
  profils, la réponse est oubliée et le profil redemandé : la liste gardée par le navigateur doit partir avant. Les préférences d'énergie partent en même temps
  que l'inventaire : elles n'en dépendent pas, et l'écran attend les deux.

Écarté : attendre aussi l'inventaire. Sur une tablette rapide, l'écran arrivait 0,7 s plus tard, sans gain net ailleurs.

## Les conséquences

Mesuré sur la démo, réponses retardées, médianes de 2 à 5 ouvertures ; « achevé » : plus rien ne s'ajoute à la partie visible.

| Appareil | Écran achevé, avant | après |
| --- | --- | --- |
| PC | 1,7 s | 1,0 s |
| Tablette rapide | 2,7 s | 2,0 s |
| Tablette, processeur ralenti 4 fois | 5,4 s | 3,9 s |
| Tablette la plus lente | 7,2 s | 6,5 s |
| Téléphone, processeur ralenti 4 fois | 4,0 s | 3,0 s |
| Téléphone le plus lent | 7,9 s | 5,6 s |
| Serveur lent | 4,0 s | 3,4 s |

- Un dessin au lieu de trois, et environ moitié moins de demandes à Home Assistant avant l'affichage.
- Sur la tablette la plus lente, le squelette part 0,5 s plus tard, sur un écran fini au lieu d'un écran qui se refait.
- Un Home Assistant qui ne répond pas au profil : même délai qu'avant (4 s), avec un seul dessin. Si l'appareil est en plus très
  lent, l'attente peut ajouter jusqu'à 0,75 s.
- Un effet qui cherche un élément de l'écran au montage d'App ne le trouve plus : il doit dépendre de `dessin`, ou vivre dans la
  vue.

## Tenu par

`tests/un_seul_dessin_2812.test.mjs`, `tests/premierecran_2112.test.mjs`, `tests/squelettes_1012.test.mjs`.
