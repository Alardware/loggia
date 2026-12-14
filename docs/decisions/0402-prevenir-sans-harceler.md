# 0402 — Prévenir sans harceler : une notification se remplace et se retire, un danger se répète, un départ se vérifie

*13 décembre 2026 — appliqué (v3.103.0) (lot B « prévenir » : C1, C2, C3, C4, C25, M2, M5, M11 ; M12 faite ensuite, dans l'ADR 0404)*

## Le problème

- **Une notification ne partait jamais.** Une porte restée ouverte, une sauvegarde ratée, une pile faible : Loggia disait la cause
  et se taisait quand elle était réglée. Le téléphone gardait « porte ouverte » une heure après la fermeture.
- **Un danger se disait une fois.** Une fumée détectée, un téléphone au fond d'une poche : rien ne le redisait.
- **Un départ ne se vérifiait pas.** La maison se vidait, les lumières s'éteignaient, mais personne ne disait ce qui restait
  ouvert ou allumé.
- **Une pièce trop chaude, un frigo qui se réchauffe, une coupure de courant, une pompe qui tourne sans fin** : aucune veille ne les
  regardait, alors que Home Assistant a tout ce qu'il faut pour les voir.
- **Le mode invité ne se coupait que quand on y pensait.**

## La décision

- **Le socle d'abord** (`regles.py`) : une étiquette stable par cause (`loggia-<module>-<cause>-<entité>`), qui remplace la
  notification précédente au lieu d'en empiler ; `effacer`, qui la retire du téléphone quand la cause est réglée — aux seuls
  téléphones `mobile_app_*`, jamais à un Telegram ou un courriel qui en lirait le texte ; `est_admin` ; `ecouter_boutons`, qui ne lit
  un bouton que s'il porte le préfixe que Loggia a posé, et prend le compte dans le contexte de l'événement, jamais dans ses
  données. Mode à blanc : rien ne part, le journal dit ce qui aurait été retiré.
- **C1 — le retrait.** Les ouvertures, les sauvegardes ratées, la collecte et la fuite se retirent quand la cause est réglée.
- **C2 — le rappel d'un danger.** Une fumée, un gaz, un monoxyde, une fuite, un sabotage : un bouton « Je m'en occupe » ; tant
  que personne n'a répondu, le danger se redit toutes les 5 minutes, 3 fois (réglable dans Paramètres › Alertes, de 1 à 60 min et
  de 0 à 10 reprises). Le danger part toujours seul et sans attendre : le rappel ne retarde rien. La répétition vit au serveur et
  se recrée au redémarrage.
- **C3 — le bilan du départ.** Quand la maison se vide, UNE notification dit ce qui reste ouvert (portes, fenêtres, portails) ou
  allumé. « Éteindre » n'est proposé qu'aux administrateurs, ne fait rien si quelqu'un est rentré, et ne touche jamais une porte,
  une fenêtre, une serrure ou l'eau. Le bilan se retire au retour. Un état illisible ne dit pas « rien d'oublié » : il ne dit rien.
- **C4 — une pièce trop chaude.** Au-dessus de 27 °C pendant 15 minutes (la fin de la zone « Un peu chaud » de l'écran) : une
  notification ordinaire, retirée quand la pièce est redescendue d'un demi-degré ; rien si un climatiseur la refroidit déjà ; « fermez
  les volets » seulement s'il y en a d'ouverts et qu'aucun chauffage ne marche ; à nouveau si ça monte de 2 °C, deux fois au plus
  (un degré, depuis l'ADR 0403).
  Les pièces et leurs thermomètres se reconnaissent à la classe des entités, la médiane de la pièce (jamais la sonde absurde). Une
  pièce se décoche, et prend un seuil propre.
- **C25 — l'heure de fin du mode invité.** Un champ « Se coupe à » : le serveur coupe l'interrupteur à l'heure choisie, la veille de
  cette heure si elle est passée de plus de 6 h. Sans effet si le mode invité est éteint ; le gel (une main posée) le respecte.
- **M2 — le froid d'un frigo.** La mesure est DÉSIGNÉE dans la fiche du capteur de température (frigo 8 °C, congélateur −15 °C), jamais
  devinée à son nom ; 15 minutes ; une porte désignée suspend le décompte ; un degré d'hystérésis. Ordinaire par défaut ; « Critique »
  est une case.
- **M5 — l'onduleur.** Reconnu à la plateforme (NUT, apcupsd) et à la classe de ses capteurs, son état lu dans le vocabulaire du
  protocole (`OL`, `OB`, `LB`, `ONLINE`, `ONBATT`…) ; la même lecture à l'écran (ligne « Coupure de courant : l'onduleur tient encore N
  min » du rail, administrateur seulement, chargée à la demande) et au serveur (une notification aux administrateurs, après 30 s,
  retirée quand le courant revient). Batterie presque vide : ordinaire, « Critique » est une case, montrée seulement s'il y a un
  onduleur. Un état muet ou inconnu ne dit rien, ni coupure, ni retour. Aucune commande n'est jamais envoyée à l'onduleur.
- **M11 — une pompe.** La prise (qui mesure sa puissance) se DÉSIGNE dans sa fiche. Un passage va de 15 W à 5 W ; une marche est
  « trop longue » au-delà de trois fois la médiane des passages des 14 derniers jours (10 passages au moins), 10 minutes fixes
  « en apprentissage » avant. Un flotteur facultatif : haut deux minutes pendant que la pompe se tait. Ordinaire par défaut.
  Aucune commande n'est jamais envoyée à la pompe.
- **Écarté ici, fait ensuite : M12, la simulation de présence.** Elle commande des lampes chez l'utilisateur et demande un journal
  des allumages, un planning et la garantie de n'éteindre que ce qu'elle a allumé : trop gros pour être livré avec ce lot. Elle a son
  propre lot, ses dix gardes et son ADR : 0404.

## Les conséquences

- **Redémarrage de Home Assistant : oui** (code Python nouveau : `onduleur.py`, `pompe.py`, `surveillance.py`, `depart_bilan.py`,
  et les modules qui les appellent). Le frontend se recharge seul.
- Les défauts sont sûrs et tous réglables : rien de critique d'office ; la chaleur, le froid et l'onduleur sont allumés mais muets
  tant qu'aucune pièce, mesure ou onduleur ne les concerne ; le froid et la pompe ne jugent que ce qu'on a désigné.
- Rien au démarrage de l'écran : les nouveaux réglages vivent dans des fichiers déjà chargés à la demande (veilles, présence,
  fiches).
- Garde ajoutée : les gabarits du téléphone restent des constantes `MSG_*` ; chaque envoi dit « pour qui » ; la lecture de l'état
  d'un onduleur et le bilan du départ sont tenus d'accord entre l'écran et le serveur par une fixture commune.
- Pas fait : les statistiques du compresseur d'un frigo (faites dans l'ADR 0403), M12 (faite dans l'ADR 0404), et le bouton « Éteindre » pour autre chose que
  les lumières et prises non protégées.
