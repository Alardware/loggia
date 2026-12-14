# 0410 — La santé du système, pour l'administrateur : « Tout installer » en ordre, les sauvegardes à l'œil, le disque qui se remplit, le journal qui bavarde

*14 décembre 2026 — appliqué (v3.103.0) (lot H des cartes du 11/12 : S3, S2, S5, S6, S15, S1 ; S4, S7 à S14 et S16 non touchés)*

## Le problème

La vue Système et la section des mises à jour savaient lire l'état d'une machine, mais pas le garder.

- « Tout installer » envoyait toutes les mises à jour d'un coup : un module, un firmware et Home Assistant lui-même partaient ensemble,
  sans attendre la fin de chacun. Le cas qui casse est celui d'un cœur qui redémarre pendant qu'un module s'installe (S3).
- La sauvegarde qui « réussit » sur la machine mais ne part pas chez Nabu Casa se lisait déjà (ADR 0383) ; pas l'emplacement qui ne
  répond plus, ni les trente derniers jours, ni un geste pour sauvegarder tout de suite (S2).
- Le rail dit « Disque plein à 92 % » quand il est tard : rien ne disait la pente (S5).
- Le journal de Home Assistant est une liste de messages dédoublonnés : une intégration qui écrit trente fois la même erreur y tient
  une ligne parmi dix autres (S6).
- Redémarrer Home Assistant sur une configuration cassée ne revient pas, et rien ne la vérifiait avant (S15).
- Sept lignes d'alertes ne disaient pas combien de choses demandent un regard, ni où aller (S1).

## La décision

Tout est réservé à l'administrateur, rien n'agit seul, et un bouton n'existe que si Home Assistant publie son service
(`update.install`, `backup.create_automatic`, `homeassistant.reload_config_entry`, `homeassistant.reload_all`). Aucune ligne n'est
ajoutée au rail de l'Accueil. Tout ce qui est neuf se charge avec la vue Système ou les Paramètres, à la demande.

- **S3, « Tout installer » en ordre.** `src/ordremaj.js`. L'ordre : les dépôts de modules personnalisés, les modules complémentaires,
  les appareils et services (leurs firmwares), le Superviseur, puis Home Assistant Core EN DERNIER. Une mise à jour se reconnaît à sa
  plateforme et, pour les trois du cœur, au `title` que l'intégration pose en dur — jamais à son identifiant ni à son nom. Jamais deux
  redémarrages d'affilée : le système d'exploitation est laissé pour une prochaine fois quand le cœur est là, et ferme la marche
  quand il est seul. Une installation est attendue (l'appel rend la main, puis l'entité n'est plus « à installer » ni en cours) avant
  la suivante ; la première erreur arrête tout et l'écran dit où ; une installation qui ne prend jamais est un échec après 45 s,
  une qui dure plus de 45 min aussi. La dernière (le cœur ou le système) est lancée sans être attendue : la liaison tombe avec son
  redémarrage, et cette perte n'est pas un refus. La sauvegarde d'avant reste celle de chaque mise à jour qui la propose (bit 8) et du
  réglage « Sauvegarder avant d'installer » : une sauvegarde qui échoue fait échouer son installation, donc arrête la suite. L'écran
  dit l'ordre AVANT de confirmer (un à la fois, ce qui redémarre, ce qui est laissé), puis où il en est, puis où il s'est arrêté.
- **S2, les sauvegardes.** `agent_errors` : un emplacement qui ne répond pas est dit « ne répond pas » (trois formes lues, aucune
  obligatoire). Une frise de trente cases, une par jour au calendrier : réussie, en échec (une copie ou un élément manque, ou la
  tentative automatique ratée, gestionnaire au repos), sans sauvegarde ; nommée, résumée, jamais par la seule couleur. « Sauvegarder
  maintenant » (administrateur, service publié, gestionnaire au repos) en deux gestes. Côté serveur, une veille horaire de plus
  (`sauvegarde_lieux.py`, `veilles.py`) : « La sauvegarde n'est pas partie vers {lieu} », aux administrateurs seuls, UNE fois par
  emplacement ; une copie manquante se dit tout de suite, un emplacement muet seulement au second passage de suite ; réarmée quand
  l'emplacement va mieux, jamais par une lecture impossible ; simulée en observation.
- **S5, la pente du disque.** `src/disquepente.js`. Les moyennes quotidiennes de trente jours des disques que la maison suit
  (System Monitor, Glances, DSM — pas celui du Superviseur, lu à l'instant), une droite des moindres carrés, et « Plein dans environ
  N jours » sous la tuile du disque. Trois silences : moins de sept jours de relevés, une pente nulle ou négative, une échéance au-delà
  de six mois. Une alerte de la vue seulement sous un mois ; rien au rail.
- **S6, le journal par intégration.** `src/journalbruit.js`. Les erreurs des vingt-quatre dernières heures regroupées par intégration ;
  dix ou plus, une ligne avec son compte et son message le plus courant ; le reste en une ligne grise. « Relancer » (deux gestes,
  administrateur, service publié, entrée de configuration connue) ne relance jamais seul ; « Ignorer ce message » écarte
  l'intégration, par profil. Les avertissements n'entrent pas.
- **S15, avant de redémarrer.** La feuille d'alimentation vérifie la configuration à l'ouverture (`config/core/check_config`) :
  invalide, « Redémarrer HA » est grisé et les erreurs sont dites ; la vérification qui échoue ne bloque rien (Home Assistant refuse
  de lui-même). « Recharger la configuration » (deux gestes, service publié) reste possible configuration invalide : il sert à corriger.
- **S1, les points à regarder.** `src/santesysteme.js`. Un point par ZONE (la machine, le disque, les sauvegardes, les modules, les
  intégrations muettes, le journal, les mises à jour, les piles), jamais un par incident ; un lien par zone (une ancre de la page, ou
  Paramètres › Mises à jour, ou l'Accueil). La pastille dit « {n} points à regarder » ou « Tout fonctionne » ; les mises à jour et les
  piles sont de l'information, écrites plus discrètement, et ne comptent pas. Pas de note sur 100.

Écarté : une note sur 100 (refusée) ; « Internet coupé » au rail (refusé, sans variante) ; la relance automatique d'une
intégration ; les certificats ; la liste des appareils muets au rail ; Git, entités orphelines, purge et base de données ; S4, S7 à S14, S16.

## Les conséquences

- **Redémarrage de Home Assistant : oui**, pour la veille des emplacements (`veilles.py`, `sauvegarde_lieux.py`, le texte du téléphone).
  Le reste est du frontend : une compression à chaud suffit.
- `PAR_PROFIL` reçoit `loggia_journal_ignores` (le regard de l'administrateur qui ignore) ; rien à ajouter à `AGENCEMENT` : la clé n'est
  écrite que par un administrateur.
- Boot : +72 octets (le lien `onNav` de la vue Système, une clé de profil, deux paramètres d'`alertesSysteme`) ; tout le reste est dans
  la vue Système, les Paramètres, ou leurs modules.
- Sept langues : les textes du lot sont dans le bloc « Lot H (ADR 0410) » ; la phrase du téléphone est dans `CLES_TELEPHONE`.
- Non vérifié sur une installation : le format de `backup/info` (`agent_errors`), de `backup/agents/info`, de `config_entries/get` et de
  `config/core/check_config`. Chaque lecture est défensive : un champ absent ou illisible ne montre rien.
- Pas fait : une sauvegarde commune pour « Tout installer » (il faudrait attendre l'état du gestionnaire sans format vérifié) ; le seuil de
  dix erreurs et l'horizon de six mois ne se règlent pas ; le disque du Superviseur n'a pas de prévision.
