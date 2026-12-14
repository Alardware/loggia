# 0404 — La simulation de présence : quelques lampes pendant les vacances, et rien d'autre

*13 décembre 2026 — appliqué (v3.103.0) (lot B3, suite des ADR 0402 et 0403 : M12)*

## Le problème

Une maison vide dont aucune lampe ne s'allume le soir se remarque. La simulation de présence — allumer quelques lampes aux heures
où la maison les allume d'habitude, puis les éteindre — est une demande ancienne ; elle avait été écartée du lot B (ADR 0402) parce
qu'elle **commande des lampes chez l'utilisateur** : une règle qui allume toute seule, et qui éteint, doit pouvoir se prouver — ce
qu'elle touche, ce qu'elle ne touche jamais, quand elle s'arrête.

## La décision

Un module de plus, `habitee` (`habitee.py` pour les ordres, `habitee_calcul.py` pour ce qui se calcule sans Home Assistant : le plan,
la graine, la lecture de la configuration). Dix gardes, chacune avec son test et sa mutation (`tests/python/test_habitee.py`,
`tests/python/test_habitee_calcul.py`, `tests/habitee_ecran.test.mjs`) :

1. **Elle n'agit que si deux conditions sont vraies.** La case « Simulation de présence » cochée par un administrateur
   (**décochée d'emblée** — même si tout le reste marche sans configurer), *et* le mode de la maison en **Vacances** (la date de fin
   comprise : des Vacances finies ne comptent plus). Sans personne suivie (« Qui compte », réglage de Départ et retour), elle n'agit pas
   non plus : un retour ne se verrait pas. Quelqu'un à la maison (franc `home`) ou le mode invité allumé la tait. Une seconde case
   « tous absents longtemps » n'est **pas** ajoutée : les Vacances sont le seul déclencheur.
2. **Seulement les lampes de vie.** Les lampes de la maison (`lumieres_maison.py`, comme le carnet des lumières), sans les veilleuses
   (ni un groupe qui en contient une), sans les prises protégées, sans l'ampoule dont l'alimentation est coupée. L'utilisateur peut les
   restreindre à une liste : la liste **restreint, elle n'élargit jamais** — désigner une veilleuse ne la rend pas éligible.
   L'éligibilité est relue à l'heure de l'ordre, pas seulement au tirage du plan.
3. **Elle n'éteint que ce qu'elle a allumé.** Les lampes qu'elle allume sont mémorisées (`loggia_habitee_etat`, un fichier à part, qui
   ne voyage pas avec la configuration) ; à la fin d'un créneau, comme à l'arrêt, elle n'éteint que celles-là. Une lampe déjà allumée
   n'est jamais touchée (le créneau est sauté, « déjà allumée »). Une main sur la lampe — le geste manuel gèle (`gele`, `regles.py`) —
   la libère : elle reste allumée, la simulation l'oublie ; une lampe éteinte par une autre règle, ou reprise par un palier plus fort,
   n'est plus à elle non plus.
4. **Elle s'arrête à l'instant d'un retour.** Une personne suivie qui passe `home`, le mode invité qui s'allume, le mode Vacances qui
   se coupe, la case qui se décoche : le point se refait aussitôt (écoute des personnes et de l'invité, signal du moteur du chauffage
   quand le mode change — `SIGNAL_MAISON`), les lampes qu'elle avait allumées s'éteignent, **rien ne se relance** le même jour (un
   nouveau plan se fait le lendemain, ou quand un réglage du plan change). Le journal dit pourquoi.
5. **Le plan du jour vient de l'historique d'il y a sept jours** (réglable, 1 à 28), lu dans l'enregistreur de Home Assistant sur la
   plage choisie, avec un **décalage aléatoire stable pour la journée** (±15 min ; graine = règle + lampe + jour, SHA-256 : la même
   après un redémarrage, jamais le `hash` de Python). Une lampe sans historique tire **un créneau au hasard** dans la plage (début dans
   la première moitié, 20 min à 2 h, jamais au-delà de la plage). Plage par défaut 17:00–23:30, réglable. Le plan est écrit au journal de
   Loggia — « Salon : 19:05–20:30 », et d'où il vient — et gardé sur disque : il ne change pas à chaque redémarrage.
6. **Elle passe par `regles.agir`, au palier de la présence + 5** (85) : au-dessus du départ (80), qu'elle peut défaire en allumant
   ce que le départ avait éteint ; au-dessus de la nuit et du confort, qui ne la défont pas ; **sous la sûreté (100), qui gagne
   toujours** — une lampe tenue par la sûreté n'est ni allumée ni éteinte par elle.
7. **« Observer sans agir »** (Paramètres › Règles) la compte parmi les modules : aucun appel de service, le journal dit ce qui
   serait fait (« simulé »), rien de faux n'est gardé sur disque. Basculer en observation (ou en sortir) finit d'abord ce qui tournait,
   dans le mode où ça tournait.
8. **Les essais se font en démo et en mode à blanc, avec des doublures.** Aucun appel à un vrai Home Assistant, aucun identifiant réel
   dans les tests ; le code n'en écrit aucun (un test le garde).
9. **L'écran.** Une ligne dans la feuille des Vacances — « Simulation : active, N lampes », ou la raison pour laquelle elle n'agit pas
   — avec le plan du jour ; les réglages dans Paramètres › Règles › Départ et retour (case, plage, jours en arrière, lampes). Tout se
   charge à la demande : **+0 octet au démarrage**.
10. **Les rendez-vous sont reposés au démarrage.** Un seul minuteur serveur (le prochain début de créneau, la fin de la lampe
    allumée, ou minuit) plus un battement d'une minute ; au redémarrage de Home Assistant, ce qu'elle tenait est repris (`tenir`), puis
    le point est fait — **sans tolérance** : un créneau dont l'heure est passée est sauté, jamais rattrapé en retard. Un rendez-vous qui
    sonne quelques secondes tard (au plus deux minutes) allume encore.

Détails de bord : un ordre d'extinction refusé est répété au battement suivant, trois fois au plus ; une lampe injoignable à l'heure
de l'éteindre est attendue deux heures, puis lâchée ; une case décochée sans lampe allumée ne coûte ni abonnement ni minuteur.

## Les conséquences

- **Redémarrage de Home Assistant : oui** (module Python nouveau — `habitee.py`, `habitee_calcul.py` ; `__init__.py`, `websocket_api.py`,
  `rechargement.py`, `chauffage.py`, `chauffage_config.py` modifiés). Le frontend se recharge seul.
- Démarrage de l'écran : **+0 octet** (`boot-*.js` : 1 060 705 avant, 1 060 705 après). La ligne et le plan vivent dans le module de la
  barre Maison (chargé à la demande) ; les réglages sont dans le panneau de Départ et retour, qui les prend à la demande. Un lien statique
  entre les deux aurait coûté 18 octets de préchargement : il est dynamique.
- Deux commandes de plus (`loggia/habitee/etat`, ouverte, lue sous les droits du compte ; `loggia/habitee/config`, administrateurs).
- Les défauts sont sûrs : la case est décochée, la configuration absente ne coche rien, un module muet ne compte pas dans « tous ».
- Limites dites : au redémarrage de Home Assistant, une lampe basculée pendant l'arrêt est supposée être celle de la simulation si elle
  était sur le disque ; un retour qui arrive en même temps que « Rallumer les lumières » du départ peut se croiser avec elle (la simulation
  s'arrête dès qu'elle voit la personne `home`) ; sans enregistreur ou sans historique, les créneaux sont tirés au hasard.
- Pas fait : une seconde case « tous absents longtemps » ; la reprise d'une journée après un arrêt ; la lecture d'un historique ailleurs que
  dans l'enregistreur.
