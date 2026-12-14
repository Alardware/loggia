# 0401 — Les listes se corrigent, les minuteurs se voient, l'agenda dit plus loin

*13 décembre 2026 — appliqué (v3.103.0) (lot A : C5, C6, C9, C10, C11, M16 ; M15 reste à trancher)*

## Le problème

- **Modifier un rendez-vous échouait toujours.** Loggia envoyait à `calendar/event/update` les clés du service
  (`start_date_time`, `end_date_time`…), alors que la commande du websocket attend, dans `event`, `dtstart`, `dtend`, `summary`,
  et en option `description`, `location`, `rrule`. Home Assistant refusait chaque modification ; la démo, qui acceptait
  n'importe quoi, ne le montrait pas.
- Une tâche ou un article de courses ne se corrigeait pas : seul « fait » existait. Une faute de frappe restait jusqu'à
  l'application de Home Assistant. Les achetés restaient dans la liste, sans « Vider les achetés ».
- Les minuteurs en cours ne se voyaient nulle part, alors que leurs commandes étaient connues.
- L'agenda s'arrêtait à sept jours. La collecte ne disait que la veille et le jour même.
- Un rendez-vous ne se créait ni avec un lieu, ni avec une note, ni avec une répétition.

## La décision

- **Le défaut d'abord.** `src/evenementws.js` (chargé à la demande) écrit les dates comme le websocket les lit : des dates
  pour une journée entière (fin exclue, donc le lendemain), des instants avec leur décalage sinon, jamais un mélange. La
  démo n'accepte plus que cette forme et refuse le reste ; un test aller-retour garde l'accord.
- **Lieu, note, répétition à la création**, par `calendar/event/create` avec `rrule`, seulement si l'agenda annonce la création.
  Modifier une série demande « cette fois » ou « celle-ci et les suivantes » (`recurrence_range`). Une règle que Loggia ne sait
  pas écrire (jours choisis, compte…) est renvoyée telle quelle, jamais réécrite.
- **Listes** : abonnement au contenu de chaque liste (`todo/item/subscribe`), repli sur le service à la minute pour une liste
  qui le refuse ; un panneau d'article (renommer, détails, date, supprimer en deux temps) dont chaque champ dépend des bits de
  la liste ; achetés repliés, « Remettre à faire », « Vider les achetés » en deux temps ; une quantité courte devient une
  pastille. Une liste de courses se reconnaît à sa plateforme, jamais à son nom ; une liste n'est jamais rattachée à une
  personne par son nom. Un filtre par liste (puces, bleu plein), propre à chaque profil (`loggia_rappelfiltre`).
- **Minuteurs** : une ligne par minuteur dans « En ce moment », triée par fin, avec décompte à la seconde. Pause / reprendre,
  + 1 min, annuler (en deux temps) seulement quand le service est publié. Une Echo se lit (plateforme et clé, jamais le nom)
  mais ne se commande pas : son annulation n'est pas vérifiée.
- **Agenda** : sous la bande des sept jours, « Dans 12 jours : Vacances à la mer » (journée entière, jusqu'à 60 jours, la
  collecte écartée) ; un appui ouvre la feuille sur ce jour. L'âge d'un anniversaire n'est dit que si la source écrit l'année
  entre parenthèses.
- **Collecte** : un appui sur le bandeau ouvre les prochains passages de chaque bac sur quatorze jours. Le bandeau reste
  muet hors veille et jour même. Les trois formes de Waste Collection Schedule ne se lisent que pour cette plateforme.
- **Écarté** : le format de `timer_list` n'est pas vérifiable ici : non lu. Les tâches qui reviennent (M15) viennent au lot A2,
  section ci-dessous.

## Les conséquences

- Redémarrage de Home Assistant : oui, `store.py` (la clé `loggia_rappelfiltre` rejoint `AGENCEMENT`). Rien d'autre côté Python.
- Tout le nouveau code vit dans des modules chargés à la demande (`evenementws.js`, `lecturetodo.js`, `articletodo.jsx`,
  `pucesliste.jsx`, `grandevenement.jsx`, `fichecollecte.jsx`, `passagescollecte.js`, `minuteursha.jsx`) ; le démarrage en porte
  les appels.
- Sept langues pour chaque texte nouveau (bloc `Lot A (ADR 0401)` de chaque fichier de langue).
- Assertions modifiées : `tests/agenda.test.mjs` (clés iCal), `tests/courses_a_part.test.mjs` (bit 64 de la démo),
  `tests/agenda_rail.test.mjs` (ouvrir sur un jour), `tests/dependances.test.mjs` (`ws` n'est plus lu).

## M15 — les tâches qui reviennent (lot A2)

Une tâche de la liste todo de Home Assistant qui revient d'elle-même : « détartrer la cafetière, tous les 2 mois ».

- **Rien n'est gardé à part de la liste.** La tâche reste une tâche de Home Assistant, avec son titre et son échéance. Le
  serveur de Loggia (`recurrences.py`, module `recurrences`) ne retient que la fréquence (`n` et jours / semaines / mois / ans),
  sous la liste et l'identifiant de l'article, dans `loggia_recurrences` du magasin.
- **Au « Fait », la MÊME tâche revient** : elle repasse « à faire » avec pour échéance le jour du « Fait » plus la fréquence
  (dernière fois + fréquence, pas l'ancienne échéance + fréquence). Une fin de mois est ramenée au dernier jour (31 janvier
  + 1 mois = 28 ou 29 février), 29 février + 1 an = 28 février. Le serveur regarde la liste, pas l'écran : une coche venue de
  l'application de HA ou d'une automatisation compte aussi.
- **Jamais de boucle.** Une passe à la fois par liste ; sa propre mise à jour fait revenir un évènement, que la passe suivante
  lit sans rien trouver de « fait » à relancer. Un évènement arrivé pendant une passe n'en demande qu'une de plus.
- **Une tâche retirée de HA perd sa fréquence** (à la passe suivante). Une liste qui ne répond pas ne fait rien perdre : on ne
  conclut pas à la disparition sans réponse.
- **Aucun appareil.** Le module parle seulement au service `todo` (`get_items`, `add_item`, `update_item`). Une liste qui ne sait
  pas à la fois créer, modifier et dater (bits 1, 4 et 16) n'a ni fréquence ni idées : pas de bouton sur une liste en lecture
  seule, et le serveur refuse aussi.
- **Idées proposées, jamais créées d'elles-mêmes** : cafetière (2 mois), détecteurs de fumée (6 mois), filtre du lave-vaisselle
  (1 mois), radiateurs (1 an), chaudière (1 an), pneus (1 mois). Un appui remplit le titre et la fréquence ; il faut valider.
- **« Bientôt »** : quatorze jours avant l'échéance (de demain au quatorzième jour), dit sur la ligne de la catégorie. « Ne plus
  répéter » dans la feuille de l'article retire la fréquence sans toucher à la tâche.
- **Commandes** : `loggia/recurrences/etat|creer|retirer`, ouvertes à tout compte qui peut piloter la liste.
- **Conséquences** : redémarrage de Home Assistant (nouveau module et trois commandes). Le démarrage du tableau de bord ne porte
  rien de plus : la lecture des fréquences vit dans `lecturetodo.js`, le formulaire et la feuille d'article sont déjà à la demande.
  Assertions modifiées : les décomptes de commandes et de modules vivants (68 -> 71, 22 -> 23) de cinq fichiers de tests Python.
