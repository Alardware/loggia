# 0406 — L'Énergie dit qui consomme, ce que coûtera le mois et ce que vaudrait l'autre contrat

*13 décembre 2026 — appliqué (v3.103.0) (lot D des cartes du 11/12 : C15, C16, C17, C18, C19, M6, M7 ; M20 et M21 écartés)*

## Le problème

Neuf manques retenus dans le rapport des cartes du 11/12, tous dans la vue Énergie ou autour d'elle.

- Le tableau Énergie de Home Assistant connaît les appareils qui mesurent leur consommation ; Loggia ne disait pas lesquels
  pèsent le plus, ni ce qui reste « non mesuré » (C15).
- Le coût du mois s'arrêtait à aujourd'hui : rien ne disait où il finirait, ni s'il dépassait le mois dernier (C16).
- Le four, la plaque et le chauffe-eau ensemble font sauter le disjoncteur ; la charge par rapport à la puissance souscrite ne
  se voyait pas, et rien ne prévenait (C17).
- « Est-ce que les heures creuses me feraient gagner quelque chose ? » : aucune réponse tirée de la consommation réelle (C18).
- La lampe allumée ne disait pas ce qu'elle tire, ni la pièce ce que tirent ses prises (C19).
- La prévision solaire disait le total du jour, sans le comparer à ce qui est déjà produit, ni dire quand lancer une machine (M6).
- Rien ne disait quand les panneaux seront remboursés (M7).
- La vigilance du réseau électrique (M20) et les voies d'un micro-onduleur (M21).

## La décision

Chaque point suit les règles de la maison : rien n'est reconnu au nom ; tout marche sans rien régler, une saisie ne fait que
compléter la découverte ; ce qui est différé vit au serveur ; aucune commande n'est envoyée à un appareil. Les calculs sont purs,
à part (`energieclasse.js`, `energiecomptes.js`, `puissancepiece.js`, `disjoncteur.py`) ; les cartes et les feuilles se chargent
à la demande, jamais au démarrage.

- **C15.** « Qui consomme le plus », sous l'historique : les appareils du tableau Énergie (`device_consumption`, leur amont
  `included_in_stat` ; un amont inconnu ou une boucle rend l'appareil à la racine) et les prises qui mesurent leur énergie, une
  seule fois chacune. Jour, semaine, mois, année ; la part de chacun, son coût, sa tendance comparée à la période d'avant **au
  même point** (hier à la même heure, la semaine dernière au même moment) — ±5 %, « nouveau » sans valeur avant. Un parent
  montre ses enfants et un « Reste de… » ; « Autres, non mesuré » est le total de la maison (réseau, panneaux et batterie entrants,
  revente et charge sortantes, heure par heure, jamais sous zéro) moins les appareils, et se tait sous 5 Wh ou sans compteur
  d'achat. Cinq lignes, puis « Tout voir » en lien d'en-tête. Un appui ouvre la popup de l'appareil.
- **C16.** « À ce rythme, fin du mois » dans la carte du tarif : le coût du mois ramené au mois entier, l'abonnement en plus,
  l'écart au mois dernier ; rien avant 5 jours ; « hors abonnement » quand il n'est pas connu.
- **C17.** La puissance souscrite n'est **jamais supposée** : saisie (« Réglages de l'énergie », en édition), sinon un capteur en
  kVA ou en VA qui ne mesure pas (diagnostic, configuration ou sans `state_class`) et une seule valeur. Sous la puissance du
  réseau : « 74 % de vos 9 kVA », orange dès 50 %, rouge dès 80 %, seulement quand la maison achète. Au serveur, une veille
  allumée d'emblée mais muette sans souscription : au-delà de 90 % pendant 3 minutes, une notification ordinaire aux personnes à
  la maison, une fois par épisode, retirée quand la charge redescend de dix points ; le point « Disjoncteur presque au maximum »
  au rail. Sa carte dans les veilles (seuil, maintien) n'existe que si la souscription et la mesure sont connues. Elle a sa propre
  écoute : un relevé du compteur ne juge que le disjoncteur. Loggia ne coupe rien.
- **C18.** « Et avec un autre contrat ? » sous la carte du tarif, pour un prix unique ou deux (ni plus, ni un prix qui varie) :
  la consommation des douze derniers mois, heure par heure, payée au tarif Base et en heures creuses et pleines, ramenée à un an
  si l'historique est plus court ; la part en heures creuses ; un verdict (« à peu près pareil » sous 2 % d'écart). L'autre offre
  se saisit (prix, abonnement) ; les créneaux viennent de la découverte, sinon se tapent (« 22:30-06:30 ») ; une heure est creuse
  si son milieu l'est. Sans abonnement des deux côtés, aucun n'est compté, et cela se dit.
- **C19.** La fiche d'une lampe allumée ajoute « · 8,4 W » quand son appareil publie UN capteur de puissance visible ; un appui
  ouvre ce capteur. La vue d'une pièce dit « 2 prises allumées · 1 250 W », par les prises allumées qui mesurent (un capteur
  partagé compté une fois). Lecture seule.
- **M6.** La tuile « Prévu aujourd'hui » dit « Encore 5 kWh à venir » et « en avance », « dans la ligne » ou « en retard sur la
  prévision » (85 % et 110 %, seulement après 0,2 kWh attendus ; rien la nuit). Pour une machine au repos, un conseil « Soleil de
  11:00 à 14:00 » : la meilleure fenêtre de la durée d'un de ses cycles (médiane, 1 à 4 heures), au moins 1 kWh prévu, aujourd'hui
  ou demain ; « Me prévenir » pose un rappel serveur de la sorte `soleil`, comme les heures creuses.
- **M7.** « Panneaux remboursés » dans les bilans, quand le coût des panneaux est saisi (aides déduites) : la part déjà rendue
  par l'autoconsommation (au prix moyen d'achat) et la revente (au prix de rachat déclaré), l'année prévue, le gain par an ; rien
  avant 90 jours de production, ni sans gain.

Écartés, ou laissés à trancher :

- **M20** (la vigilance du réseau électrique) : la documentation publique de l'intégration ne dit ni ses états ni ses attributs,
  et la reconnaître sans eux serait deviner. À reprendre sur un relevé de ses entités.
- **M21** (micro-onduleurs) : il faudrait les clés de traduction de chaque intégration pour distinguer les puissances AC, DC et
  par voie d'un même appareil. Pas tenu proprement sans elles.
- C16 attend 5 jours (le rapport suggérait 3). C17 ne lit que kVA et VA : ni des ampères (monophasé ou triphasé inconnu), ni des
  watts, ni une option tarifaire ; les seuils 50 / 80 et l'alerte à 90 % pendant 3 minutes sont à confirmer. C18 ne rejoue pas
  les tarifs à jours (Tempo et assimilés). M7 ne suppose ni hausse des prix, ni remplacement de l'onduleur ; l'autoconsommation
  est calculée mais pas affichée. C19 vit dans la vue de la pièce, pas dans sa feuille d'édition.

## Les conséquences

- **Redémarrage de Home Assistant : oui** — un module neuf (`disjoncteur.py`), une veille de plus dans `veilles.py`, une sorte de
  rappel de plus (`rappels.py`), trois textes du téléphone (`textes_catalogue.py`).
- Réglages : la clé commune `loggia_energie` (`kva`, `installation`, `offre`, `plages`), écrite par un administrateur ; la veille
  `disjoncteur` (`actif`, `seuil`, `duree_min`) dans la configuration des veilles.
- Démarrage : « Qui consomme le plus », les deux feuilles et la puissance de la pièce sont des morceaux à part ; la lecture d'un an
  au pas horaire (C18) ne part qu'à l'ouverture de la feuille, et est gardée six heures.
- Démo : un « Tableau du bureau » dont la prise du PC est l'enfant (C15), un compteur qui publie 9 kVA (C17, visible dans les
  réglages : la démo revend, le jeton ne s'affiche donc pas), l'ampoule de la chambre à 8,4 W (C19).
- Tests : `tests/lotd_energieclasse.test.mjs`, `tests/lotd_energiecomptes.test.mjs`, `tests/lotd_branchements.test.mjs`,
  `tests/python/test_lotd_disjoncteur.py`, `tests/python/test_lotd_rappels.py`.
