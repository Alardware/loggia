# 0407 — La météo dit la force de la pluie, le vent et la foudre ; la maison dit quand aérer, ce qui s'est passé et ce que sera demain

*14 décembre 2026 — appliqué (v3.103.0) (lot E des cartes du 11/12 : C7, C8, C12, C13, C14, M10, M19)*

## Le problème

Sept manques retenus dans le rapport des cartes du 11/12, autour de la météo, de l'air des pièces et de la journée.

- La pluie de l'heure disait quand elle commence et combien de temps elle dure, pas sa force ni sa forme ; une prévision vieille
  d'une heure passait encore pour fraîche (C13).
- La fiche météo ne disait ni les rafales, ni la pression et sa tendance ; un vent fort ne se distinguait pas (C14).
- Un détecteur de foudre publié dans Home Assistant ne se voyait nulle part (M19).
- La fiche de confort disait « aérez la pièce » sans regarder dehors : pluie, orage, air pollué, pollen, vent, chaleur (C12).
- Une plante du jardin au sol sec disait « Arrosez-la » alors qu'il pleut, ou qu'il va pleuvoir (M10).
- Rien ne disait ce qui s'est passé dans la maison depuis le matin (C7).
- Rien ne disait, la veille, que demain est férié, en vacances ou pas travaillé (C8).

## La décision

Chaque point suit les règles de la maison : une mesure n'apparaît que si une entité la publie ; rien n'est reconnu au nom (une
plateforme, une clé de traduction, une classe) ; tout marche sans régler ; une information va dans sa fiche ou dans le rail, jamais
en point d'attention ; aucune commande n'est envoyée à un appareil. Les règles sont pures et testées à part (`meteofiche.js`,
`foudre.js`, `aerer.js`, `pluieattendue.js`, `demain.js`, `journaljour.js`) ; tout ce qui est neuf se charge à la demande.

- **C13.** La pluie de l'heure se lit tranche par tranche en un niveau (sec, faible, modérée, forte ; un « données indisponibles »
  reste un trou, jamais du sec ; les codes 1 à 4 aussi). La phrase de la fiche ajoute le mot de la force (« … · modérée »), celui
  de l'averse en cours ou à venir, jamais d'une averse passée. Dessous, douze segments de 5 minutes à partir de l'heure de la
  prévision : une tranche de 10 minutes en couvre deux ; teinte du froid du thème, plus pleine avec la force ; vide et à contour
  quand la tranche ne dit rien ; estompé quand il est passé ; le segment de l'instant cerclé. La prévision se périme à **20
  minutes** (Météo-France la refait toutes les 5) : la phrase se tait, la fiche dit « prévision périmée ». La bande ne parle pas
  aux lecteurs d'écran : le mot est dans la phrase.
- **C14.** La tuile Vent ajoute « Rafales 54 km/h » quand l'entité publie `wind_gust_speed`, dans son unité ; le vent est « fort » à
  50 km/h (le cran « fort » des mots du vent), jugé sur la rafale quand elle existe, l'unité ramenée au km/h — la ligne passe à
  l'orange du thème. Une tuile Pression quand l'entité publie `pressure`, dans son unité (`pressure_unit`), avec sa tendance sur
  trois heures lue dans l'historique de l'entité (ses attributs) : un hectopascal ou plus, « En hausse » ou « En baisse sur
  3 h » ; moins, « Stable » ; une unité inconnue ne se compare pas. Le lien avec la règle « vent » des volets n'est pas fait : elle
  a son anémomètre et son seuil à elle.
- **M19.** Un détecteur de foudre de la plateforme `blitzortung` : son compteur (`lightning_counter`) et sa distance
  (`lightning_distance`), d'un même appareil. Dans le bloc Vigilance de la fiche météo, une ligne d'information violette : « Foudre
  à 12 km, il y a 4 min ». L'instant est celui de la dernière **montée** du compteur, lue dans son historique des deux dernières
  heures puis suivie tant que la fiche est ouverte — jamais `last_changed` (après un redémarrage, il vaut l'heure du redémarrage) ;
  sans montée connue, la distance seule. Compteur à zéro ou muet : rien. Pas de point d'attention.
- **C12.** Sous le conseil de la fiche de confort, « faut-il aérer maintenant ? », jamais dans une pièce du dehors. Une raison
  d'ouvrir : le CO₂ dès « Moyen », l'humidité dès « Humide » **seulement** si l'air du dehors est plus sec en humidité absolue
  (formule de Magnus ; plus humide dehors : « Pas maintenant : l'air dehors est plus humide. »). Des raisons d'attendre, chacune
  seulement si sa donnée existe : l'air du dehors à son échelle (médiocre prudent, mauvais bloquant), le pollen (élevé prudent, très
  élevé bloquant), la pluie de l'heure (en cours ou dans 30 min : prudent), la condition (pluie, neige : prudent ; averses fortes,
  orage, grêle, temps exceptionnel : bloquant), une foudre de moins de 30 minutes (bloquant), le vent (40 / 60 km/h) et les
  rafales (60 / 80 km/h), la chaleur (plus chaud dehors et 30 °C : bloquant ; plus chaud dehors et 25 °C dedans : prudent).
  « Aérez 10 min : … », 15 dès « Élevé », 5 quand il fait moins de 5 °C dehors ; « Pas idéal : … · 5 min au plus » ; « Pas
  maintenant : … », les bloquants en tête, trois raisons au plus. « L'air dehors est bon » seulement si un indice le dit. Sans
  entité météo : rien ; entité muette : « Pas de mesure du dehors ».
- **M10** (première étape). Une plante **du dehors** (sa pièce est la pièce du dehors réglée dans sa fiche, sinon devinée comme
  partout dans Loggia) au sol sec : « Arrosez-la » devient « Il pleut : l'arrosage peut attendre. », « 6 mm de pluie attendus d'ici
  24 h : … » (2 mm et plus, prévisions horaires, sinon la part du jour qui tombe dans les 24 h ; les pouces ramenés en mm) ou
  « Pluie probable (80 %) d'ici 24 h : … » (70 % et plus, avec une quantité annoncée). Les prévisions ne se lisent que dans ce
  cas. Les zones d'arrosage (deuxième étape) ne sont pas faites.
- **C7.** Un bouton dans l'en-tête d'« En ce moment » (un lien d'en-tête, pas une carte ; une pastille de 28 px dans une cible de
  40 au doigt) ouvre « Journal de la journée » : une seule lecture du journal de Home Assistant pour toute la maison depuis minuit
  (websocket, REST en repli), relue chaque minute **tant que la feuille est ouverte**. Un genre par entrée, d'après le domaine et la
  classe : Personnes (la sonnette y compris), Ouvertures, Alertes, Appareils ; écartés : automatisations, scripts, mises à jour,
  boutons, scènes, détecteurs de mouvement et de présence, « indisponible ». Par partie de la journée (nuit, matin, après-midi,
  soir), le plus récent en tête, les répétitions qui se suivent repliées en « ×N ». Le texte : l'état écrit par Home Assistant,
  sinon par Loggia pour les états courants, sinon le message du journal ; un `event` se dit « Sonnette » ou « Événement », jamais
  par sa date. Des puces par genre (bleu plein choisies), douze lignes puis « Tout afficher (N) » ; la pastille dit les alertes
  encore actives (leur état du moment), sinon le nombre d'événements ; vide et erreur dits en toutes lettres ; une ligne ouvre la
  popup de l'appareil. Au téléphone, le même bouton sur la page « En ce moment ».
- **C8.** Dans la carte Agenda, au-dessus du prochain grand événement, une ligne **le soir (dès 17 h) ou un jour non travaillé** :
  « Demain : férié · Noël », « Vacances : retour dans 7 jours », « Demain : week-end », « Demain : jour non travaillé » — dans cet
  ordre ; rien un jour ordinaire. Sans capteur Workday, le samedi et le dimanche comptent comme non travaillés pour le **moment**
  d'afficher seulement : la ligne ne dit jamais « week-end » sans lui. Les jours fériés : un calendrier de la plateforme `holiday`. Le week-end : l'attribut `workdays` du
  capteur de la plateforme `workday`, **jamais un lundi-vendredi deviné** ; « demain est-il ouvré ? » : son état quand il regarde
  déjà demain (`days_offset` 1), sinon son action `workday.check_date` (avec réponse, elle ne commande rien), gardée six heures.
  Les vacances : le calendrier choisi dans la feuille de l'agenda (« Calendrier des vacances », un `ListeChoix`, vide par défaut,
  réglage de la maison pour un administrateur) — aucune plateforme ne dit des vacances, et un nom ne se devine pas ; le retour est la
  fin, exclue, de l'événement le plus long qui couvre demain. La feuille de l'agenda teinte les jours fériés (violet) et les
  vacances (orange) du mois, aux jetons du thème. Un appui sur la ligne ouvre la feuille sur demain.

Écartés, ou laissés à trancher :

- **C7** : l'option « Tout le journal » (automatisations, scripts, mises à jour compris) n'est pas faite.
- **C8** : le rôle n'est pas posé par le composant ; l'écran reconnaît la plateforme que l'index transmet déjà, et pose la question
  `workday.check_date` lui-même par le websocket (la fiche d'étude préférait le serveur). « Prochaines vacances dans N jours », la
  progression « jour N sur total » et le filtre des journées de pré-rentrée ne sont pas faits.
- **C12** : le pollen prudent dès « Élevé », bloquant dès « Très élevé » ; les seuils du vent et de la chaleur ci-dessus sont des
  défauts à confirmer.
- **C14** : le lien avec la règle « vent » des volets.
- **M10** : la deuxième étape (zones d'arrosage).
- **M19** : la foudre devant la condition dans la pastille d'état et « orage prévu à H » ne sont pas faits ; les clés de traduction
  viennent de la documentation publique de l'intégration, pas d'un registre réel.

## Les conséquences

- **Redémarrage de Home Assistant : non** — rien ne change dans le composant.
- Réglage neuf : la clé de la maison `loggia_cal_vacances` (un `calendar.*`, ou rien), écrite par un administrateur.
- Démarrage : le bouton et la feuille du journal, la ligne de demain, le conseil d'aérer, la foudre et la pluie attendue sont dans
  des morceaux chargés à la demande ; seule la constante `PERIME_PLUIE` et l'appel du bouton restent au démarrage.
- Démo : la pression monte de 3 hPa en trois heures ; l'averse modérée dans 20 minutes (la pluie de l'heure est relue toutes les
  cinq minutes) ; dans la chambre, trop chargée en CO₂, « Pas idéal : pluie dans 20 min · 5 min au plus » ; le journal de la maison (l'alarme désarmée, la porte, Léa rentrée, la porte du
  garage, la sonnette deux fois) ; un calendrier des jours fériés et un capteur du jour ouvré. `?demo&meteo=orage` : la foudre à
  12 km il y a 4 minutes, des rafales à 72 km/h, la pression qui baisse, une pluie forte en cours, « Pas maintenant : orage, foudre
  récente, pluie en cours » dans la chambre, et les tomates du jardin au sol sec que la pluie dispense d'arroser. `?demo&demain=ferie` : un jour férié demain ; `?demo&demain=vacances` : des vacances en
  cours, retour dans 7 jours.
- Aucune règle neuve au guide UX : les règles 17, 26, 27, 33, 38, 46 et 53 suffisent.
- Tests : `tests/lote_meteo.test.mjs`, `tests/lote_air_plantes.test.mjs`, `tests/lote_journal_demain.test.mjs`,
  `tests/lote_branchements.test.mjs`.
