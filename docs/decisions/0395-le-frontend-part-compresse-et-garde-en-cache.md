# 0395 — Le frontend part compressé, ses fichiers à nom unique restent en cache

*10 décembre 2026 — appliqué (v3.103.0) (audit de rapidité sur appareils lents du 10/12, sa réponse « Les 14 conseillés » ; points
P7a, P14a, P3a)*

## Le problème

Mesuré le 10/12 sur un téléphone lent simulé (Slow 4G, processeur divisé par quatre), paquet servi comme par Home
Assistant : 13,7 s avant l'Accueil. Trois causes côté serveur et construction :

- **Aucune compression** (P7a). Home Assistant envoyait les 2 Mo du frontend tels quels ; compressés, l'Accueil
  arrive en 7,0 s. `index.html` (feuille de style comprise) pèse 112 Ko, 22 Ko compressé ; la feuille des icônes 147 Ko,
  18 Ko compressée.
- **Aucune durée de cache** (P14a). Le paquet était servi sans `Cache-Control` : le navigateur revérifiait ou
  retéléchargeait les fichiers de `assets/` selon sa propre règle, alors que leur nom change avec leur contenu.
- **La feuille téléchargée deux fois** (P3a). `pack_frontend.py` intègre la feuille de style à la page. Vite la cite
  pourtant dans la liste `__vite__mapDeps` de chaque morceau chargé à la demande, et son chargeur ne la reconnaît que
  par une balise `<link>`. Au premier `import()`, il la retéléchargeait : 109 Ko, demandés vers 14,7 s.

## La décision

- **Compression.** Le serveur de fichiers d'aiohttp sert de lui-même `x.gz` à la place de `x` quand le navigateur
  accepte gzip, comme Home Assistant pour ses propres fichiers. Il ne compare pas leurs dates : un `.gz` qui ne dit plus
  sa source servirait l'ancien contenu. D'où deux règles.
  - Les fichiers à **nom unique** de `assets/` (js, css, svg de 1 Ko et plus) reçoivent leur `.gz` au démarrage du
    composant, en tâche de fond, hors de la boucle (`panel._compresser_assets`). Écriture sous un nom temporaire puis
    renommage ; un `.gz` dont la source a disparu s'en va ; un `.gz` déjà là n'est gardé que si son CRC-32 et sa taille
    (les huit derniers octets de tout fichier gzip) sont ceux de la source. Un dossier en lecture seule laisse les
    fichiers partir sans compression, comme avant.
  - Les fichiers à **nom fixe** (`index.html`, `panel.js`, les feuilles des polices, les grands dessins de plantes)
    partent du pack avec leur `.gz` (règle 6 de `pack_frontend.py`, 4 Ko et plus). Ils voyagent ensemble : jamais l'un
    sans l'autre. Un `.gz` n'est réécrit que si son contenu décompressé diffère, pour que la CI, qui rejoue le pack avec
    un autre zlib, retrouve le paquet à l'octet près.
- **Cache.** `assets/` est enregistré à part, avec le cache de Home Assistant (31 jours), avant le chemin général.
  `index.html`, `panel.js` et les polices restent sans durée : une nouvelle version se voit à la prochaine ouverture.
- **Feuille.** Un greffon de construction (`scripts/feuille_de_la_page.mjs`) passe après Vite et ôte de ces listes les
  seules feuilles que la page porte elle-même (celles de l'entrée et de ce qu'elle importe). Une feuille propre à un
  morceau reste. L'option prévue par Vite (`build.modulePreload.resolveDependencies`) ne convient pas : elle ne reçoit
  jamais les feuilles, Vite les rajoute après elle. Vite calcule l'empreinte d'un morceau avant d'écrire sa liste : le
  greffon mêle donc une marque à celle de chaque morceau qui charge à la demande. Ils changent de nom une fois, et un nom
  ne désigne jamais deux contenus, ce que le cache de 31 jours exige. Le pack ne livre plus la feuille intégrée quand
  aucun morceau ne la cite ; la page d'avant garde la sienne.
- Écartés : la compression à la volée par Home Assistant (elle n'existe pas pour les fichiers statiques) ; brotli
  (Python ne sait pas l'écrire sans une dépendance de plus).

## Les conséquences

- **Redémarrage de Home Assistant nécessaire** : `panel.py` change. Sans redémarrage, rien ne casse ; les fichiers
  partent simplement non compressés et sans cache long.
- Une fois, à l'installation : les morceaux qui chargent à la demande changent de nom (la marque du greffon), et sont
  retéléchargés. `vendor` et `three` gardent le leur.
- Les `.gz` des noms uniques ne sont pas dans le dépôt : chaque installation les écrit au démarrage qui suit une mise à
  jour — et, depuis la mise à jour ci-dessous, dans les secondes qui suivent une copie (mesuré le 10/12 : 241 fichiers,
  3,2 Mo pour 9,9 Mo d'assets sur deux générations, 1,3 s sur un PC ; les démarrages suivants n'écrivent rien). Ceux des
  noms fixes sont dans le dépôt, avec leur source.
- Tests : `tests/python/test_rapidite_1012.py`, quatre cas de plus dans `tests/python/test_pack_frontend.py`,
  `tests/feuille_de_la_page.test.mjs` ; le faux Home Assistant de `test_demarrage.py` note la tâche de fond sans la
  lancer (elle écrirait dans le paquet du dépôt).

## Mise à jour du 10 décembre au soir : un frontend copié sans redémarrage

**Le constat.** Le passage de compression ne tournait qu'au démarrage du composant. Le lot suivant, copié dans
l'installation sans redémarrer Home Assistant, servait donc son `boot` de 1 050 560 octets tel quel, quand celui d'avant
partait compressé (332 230). Chaque lot qui ne touche que le frontend aurait eu le même trou jusqu'au redémarrage suivant.

**La décision.** Après le passage du démarrage, inchangé, un tour de `assets/` toutes les cinq secondes
(`panel._Surveillance`, `async_track_time_interval`). Le tour est une tâche de fond qui confie le travail au pool de Home
Assistant (`async_add_executor_job`) : rien dans la boucle d'événements. Jamais deux passages à la fois ; plus de tour
pendant l'arrêt. Un tour lit le dossier une fois (`os.scandir`) et ne relit aucun fichier tant que la taille et la date
d'une source et de son `.gz` n'ont pas bougé depuis leur vérification (`panel._Suivi`). On ne suppose rien de l'outil
qui copie :

- une source **neuve** n'est compressée que si elle n'a pas bougé d'un tour à l'autre : sinon on compresserait un
  fichier en cours de copie, que le navigateur garderait 31 jours. La date seule ne suffit pas à le dire : robocopy pose
  celle de la source, prise à l'horloge d'un autre appareil ;
- une source qui **change** perd son `.gz` sur-le-champ — elle part alors non compressée — et le retrouve une fois
  stable ;
- un `.gz` **effacé** (une copie en miroir depuis un paquet qui n'en a pas) ou **remplacé** est revérifié par sa fin
  (CRC-32 et taille), refait s'il ne dit pas sa source ; un `.gz` qui la dit déjà est gardé tel quel ;
- un `.gz` sans source s'en va ; le fichier temporaire d'un autre outil reste (seuls les nôtres, laissés par un arrêt
  brutal, s'en vont au démarrage) ;
- un refus du disque n'empêche pas le reste du passage ; le fichier refusé n'est retenté que s'il change.

L'écriture sous un nom temporaire puis le renommage, et le contrôle par la fin du `.gz`, sont ceux du démarrage.

**Écartés.**

- Les `.gz` des noms uniques livrés par le pack : aucun délai et aucun redémarrage, mais mesuré sur le paquet installé
  le 10/12 — 240 fichiers, 3,1 Mo de `.gz` pour 9,6 Mo d'assets sur deux générations —, le zip de HACS passerait de
  4,6 à 7,8 Mo (+69 %) : un `.gz` ne se recompresse pas dans le zip. Le dépôt grossirait d'autant à chaque version, git
  ne sachant pas décrire un `.gz` par différence avec le précédent.
- La compression à la première demande : il faudrait remplacer, pour `assets/`, le serveur de fichiers de Home
  Assistant (en-têtes de cache, contrôle des chemins, requêtes partielles) — plus de code exposé, pour gagner quelques
  secondes sur la surveillance.

**Ce que ça coûte**, mesuré sur une copie des 255 fichiers de `assets/` de l'installation (495 avec leurs `.gz`), sur
un PC : un tour sans changement, 6,7 ms (médiane de vingt), aucune lecture de fichier ; un nouveau `boot` de
1 063 611 octets n'est pas touché au premier tour, compressé au second en 248 ms dans le pool (336 521 octets). Un
nouveau fichier part donc compressé au plus tard deux tours — une dizaine de secondes — après la fin de sa copie.

**Redémarrage.** Une fois, pour que ce `panel.py` entre en service : c'est du code Python, chargé au démarrage. Ce
redémarrage compresse aussi ce qui a été copié avant lui. Ensuite, un lot qui ne touche que le frontend n'en demande plus.

**Ce qui reste.** Une copie qui cale plus d'un tour au milieu d'un fichier peut faire compresser sa moitié ; ce `.gz`
s'en va dès que la copie reprend, puisque la source change. Pendant ce temps, la source elle-même est servie à moitié :
c'est le risque de toute copie sans renommage, pas un risque nouveau.

Tests : `tests/python/test_compression_a_chaud_1012.py` ; `tests/python/test_rapidite_1012.py` (doublure adaptée).
