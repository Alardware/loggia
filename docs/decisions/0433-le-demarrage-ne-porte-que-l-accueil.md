# 0433 — Le démarrage ne porte que ce que l'Accueil montre

*27 décembre 2026 — appliqué (v3.105.0) ; il complète les ADR 0274, 0283 et 0378.*

## Le problème

Le fichier de démarrage pesait 1 074 149 octets pour une borne de 1 075 000 : il restait 851 octets, moins qu'une correction
ordinaire. En pesant ses 225 modules un à un, trois ne servent jamais à l'Accueil :

- la vue Objets (24,5 Ko), qui rend aussi Lumières, Climat, Volets et Médias ; l'Accueil ne lui empruntait qu'un compte, « les
  zones qui chauffent » ;
- l'index des réglages (6,8 Ko), tiré pour une fonction de trois lignes ;
- la vue Scénarios (6,3 Ko).

## La décision

- Les deux vues se chargent à la demande (`vueDifferee`, `src/vues/simples.jsx`). Pendant l'attente, l'en-tête de Loggia et un
  squelette tiennent la place : jamais un écran vide.
- Leur code se prépare trois secondes après le démarrage, quand le navigateur n'a rien d'autre à faire, puis celui d'Énergie
  (ADR 0378) : l'une après l'autre, chacune à un moment calme. Pas en mode « économie de données ».
- Une vue préparée se monte d'un coup. `lazy` passe toujours par son repli, même quand le code est là : l'en-tête se serait
  remonté sous le doigt. Le choix se fait au montage et n'en bouge plus, sinon le filtre choisi se perdrait.
- Le compte des zones qui chauffent rejoint les cartes du chauffage (`src/cartes/chauffage.jsx`), dont il applique la règle ;
  `oublierSectionSiQuittee` a son fichier (`src/quitterreglages.js`).
- La vue d'une pièce (11,8 Ko) reste au démarrage : c'est l'appui le plus fréquent depuis l'Accueil.

## Les conséquences

- 1 074 149 → 1 041 910 octets (342 → 333 Ko compressé). La borne descend de 1 075 000 à 1 060 000, et pas d'autant : elle
  n'aurait laissé que les 851 octets d'avant. La marge est d'environ 18 Ko.
- Le temps d'affichage de l'Accueil ne change pas de façon mesurable, processeur ralenti six fois : l'écart d'un essai à l'autre
  dépasse celui des deux versions. Ce lot fait de la place ; il ne se vend pas comme une accélération.
- Qui ouvre Objets dans les trois premières secondes voit le squelette le temps que 22 Ko arrivent : 20 à 120 ms sur un réseau
  local, environ une seconde à 400 Ko/s et 300 ms de latence.

## Tenu par

`tests/demarrage_leger_2712.test.mjs` (les imports suivis depuis l'amorce, l'attente et la préparation),
`tests/lot14_chargement.test.mjs` (la borne), `tests/fluidite_lot_b.test.mjs` (l'ordre de la préparation).
