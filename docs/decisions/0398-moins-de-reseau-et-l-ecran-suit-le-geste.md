# 0398 — Moins de réseau, et l'écran suit le geste

*10 décembre 2026 — appliqué (v3.103.0) (audit de rapidité sur appareils lents du 10/12, sa réponse « Les 14 conseillés » ; points
P3b, P6a, P10a, P10b, P11a, P11b)*

## Le problème

Sur un réseau lent ou un appareil modeste, Loggia attendait le réseau plus que nécessaire, et l'écran attendait la
maison :

- **Une requête par mesure** (P6a). La fiche Confort d'une pièce lisait chaque mesure à part — température, humidité,
  CO₂, bruit : quatre `history/period` — et l'historique de Système chacune de ses courbes. Un navigateur ne mène que
  six requêtes à la fois vers un même serveur : elles s'attendaient.
- **La même courbe lue deux fois** (P3b). La carte d'un chauffage et la fiche du thermostat, ouverte pendant que la
  carte lisait, demandaient la même courbe de 24 h : le cache ne servait qu'une réponse déjà venue.
- **Jusqu'à deux secondes après chaque commande** (P10a). Le pont relève l'état de Home Assistant toutes les deux
  secondes ; une commande confirmée attendait le relevé suivant pour se voir là où rien ne l'affichait d'avance.
- **Les gestes groupés sans avance** (P10b). La tuile d'une pièce, « Tout éteindre », les actions du moment et la
  feuille « Avant de partir » envoyaient leurs ordres sans rien montrer : la phrase de la tuile restait sur l'ancien
  état, et le bouton des volets attendait que Home Assistant dise `closing` — chez certains, jamais.
- **Ce qui est hors de l'écran consommait** (P11a, P11b). Les pochettes et les photos de plantes se téléchargeaient
  loin de l'écran ; une caméra plus bas dans la page gardait son direct, ou relisait une vignette toutes les deux
  secondes.

## La décision

- **Plusieurs mesures, une requête** (`src/historiquegroupe.js`, `lireHistoriques`). `filter_entity_id` reçoit la liste
  séparée par des virgules ; la réponse se range par `entity_id` (sans la casse), l'ordre n'étant pas garanti. Si la
  lecture groupée échoue, chaque mesure se relit seule, comme avant : une entité refusée ne prive pas les autres de leur
  courbe. Une mesure dont la lecture rate vaut `null`, et l'historique de Système garde sa courbe d'avant, comme avant.
  La démo répond aux listes comme Home Assistant.
- **Une même lecture ne part qu'une fois** (`lireUneFois`). La courbe de 24 h (`useHistorique24`) demandée au même
  moment se partage : la promesse en vol, ou répondue depuis moins de cinq secondes. Un échec ne se garde pas ; une
  lecture sans réponse au bout de trente secondes ne retient plus les suivantes. La réponse partagée ne se modifie pas.
  La journée d'une ouverture (`useJournee`) n'en profite pas exprès : elle relit quand la porte change, et une réponse
  vieille de trois secondes aurait manqué ce changement.
- **Relire après une commande** (`src/relecture.js`). `actions.js` dit quand une commande a abouti (service, commande
  WebSocket, route directe) ; le pont relit aussitôt (30 ms), puis à 600 ms pour l'appareil qui confirme en différé. Une
  commande qui suit remplace les deux relectures ; sans abonné, rien ; le relevé régulier ne change pas. Une commande
  refusée ne relit rien : l'avance d'écran expire seule.
- **Les gestes groupés passent par l'avance des cartes.** Les lumières : `avancerLumieres`, déjà posée par l'en-tête des
  Lumières et l'annulation — la tuile, son compte et « Tout éteindre » la lisent ; elle ne se pose que pour un ordre
  parti et tient six secondes au plus, tant que la lampe n'a pas répondu. Les volets : `bougerVolets`
  (`src/cartes/volet.jsx`) donne à chacun l'ordre qu'il ACCEPTE (`gestesCover` : la position 0 sans « fermer ») et lance
  sa course, comme l'en-tête d'Objets ; la tuile lit le sens de la course jouée. « Fermé » se lit toujours comme avant
  (`coverFerme`), jamais sur 0 %.
- **Hors de l'écran, rien ne tourne.** Les images loin de l'écran (pochettes, photos de plantes, logos des listes de
  Paramètres et de Système) se chargent en y arrivant (`loading="lazy"`) ; celles qui se voient dès l'ouverture (la
  photo de la veille et la suivante, la maison d'Énergie, la pochette de la fiche) se chargent tout de suite. Toutes se
  décodent hors du fil principal (`decoding="async"`). Une caméra suit sa place (`useALEcran`, IntersectionObserver) : la
  vignette s'arrête dès qu'elle sort de l'écran, le direct après la grâce de la veille (30 s), pour qu'un défilement
  rapide ne coupe rien ; une caméra jamais venue à l'écran ne négocie rien. Sans IntersectionObserver, rien ne change.

## Ce que ça change

Mesuré sur la démo construite, format ordinateur (1 440 × 900), contextes neufs, onglet au premier plan :

- **Fiche Confort du Salon** : une requête d'historique au lieu de quatre ; **Système** : une au lieu de deux. Les
  courbes et leurs chiffres sont les mêmes qu'avant.
- **Après un appui** sur l'interrupteur de lumières d'une tuile (six essais) : la phrase de la tuile change en 10 à
  28 ms, contre 0,3 à 1,8 s avant (médiane environ 1 s). Le bouton des volets de la tuile (quatre essais) : 11 à
  27 ms, contre 0,5 s, 3,8 s, et deux essais sans changement en 6 s avant. Le pont relit vers 30 ms puis vers 620 ms
  après la commande.
- **Objets** : les trois images de la démo sont paresseuses ; la photo de plante plus bas ne se charge qu'en y
  arrivant.
- **Pas mesuré dans la démo** : les caméras (factices, la démo n'en montre pas de flux) et les lectures en double
  (P3b) — la démo n'en fait pas à l'Accueil ni dans Objets ; le partage sert quand une fiche s'ouvre pendant que sa
  carte lit. Les tests couvrent ces deux points.
- Pas de redémarrage de Home Assistant : le frontend seul change.

## Hors champ

- Les relevés d'état du serveur en pause écran caché (P3c), les courbes de 24 h des cartes regroupées en une requête
  (P6b) : non retenus.
- Les serrures n'ont pas d'avance d'écran : « Avant de partir » les verrouille comme avant.
- Les commandes envoyées directement par la fiche d'un lecteur, la feuille d'un robot ou les rappels ne passent pas par
  `actions.js` : elles ne déclenchent pas la relecture immédiate, le relevé de deux secondes les montre.

## Tenu par

`src/historiquegroupe.js` › `lireHistoriques`, `lireUneFois` · `src/relecture.js` › `commandeEnvoyee` ·
`src/app/noyau.jsx` (relectures du pont) · `src/cartes/volet.jsx` › `bougerVolets` · `src/accueil/dashboard.jsx` ·
`src/camera.jsx` › `useALEcran` · `tests/historiquegroupe_1012.test.mjs` · `tests/commandes_1012.test.mjs` ·
`tests/cameras_ecran_1012.test.mjs` · `docs/guide-ux.md`, règles 49 et 50.
