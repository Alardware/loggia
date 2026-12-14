# 0412 — « En retard depuis trois jours », la fiche d'une personne, le carnet des remplacements

*14 décembre 2026 — appliqué (v3.103.0) (lot J des cartes du 11/12 : K2, K3, K18, K1 ; K4 et K5 écartés ; K6 et K7 viennent dans un lot suivant ; K8 à K17 et K19 ne sont pas retenus)*

## Le problème

- **Les rappels.** Une tâche en retard disait « En retard », qu'elle le soit depuis une heure ou depuis trois semaines.
- **Les personnes.** Toucher une personne ouvrait la fiche générique d'une entité. Rien ne disait, au même endroit, où elle est et depuis
  quand, la pile de son téléphone, ses rappels du jour, ni le mode enfant que le parent a posé pour elle.
- **Les pièces d'usure.** « Remplacé » n'existait que pour un appareil qui a un bouton de remise à zéro. Pour les autres, rien :
  l'écran ne se souvenait pas qu'on avait changé la brosse, et ne disait pas comment remettre le compteur.

## La décision

- **K2 — « depuis hier », « depuis n jours ».** À la place de « En retard » : un jour de retard dit « depuis hier », deux et plus
  « depuis n jours » ; quand seule l'heure du jour est passée, « En retard » reste. Aucun point, aucune récompense. Les droits ne
  changent pas : la case n'existe que si la liste se coche. **Les puces de listes** (« Toutes · … », à partir de deux listes, retenues
  par profil, la choisie en bleu plein) étaient déjà posées par le lot A (M16) : rien n'est refait.
- **K18 — le carnet des remplacements.** Le serveur tient une ligne par remplacement dit sur l'écran : la pièce, son nom ce jour-là, la
  date, et si le compteur de l'appareil a été remis à zéro depuis Loggia. Trois cents lignes, les plus anciennes partent d'abord ; aucun
  nom de compte n'est gardé. Deux commandes ouvertes, `loggia/remplacements/etat` et `loggia/remplacements/noter`, sous les droits de
  LECTURE du compte (une pièce qu'il ne lit pas ne se lit ni ne se note). La clé du carnet est hors de la lecture de la configuration
  et hors des copies des versions. Dans l'onglet Entretien, « Remplacé » existe pour toute pièce qui n'est pas à 100 % :
  - avec un bouton de remise à zéro, la question habituelle, puis le bouton est pressé — un plan refusé tout de suite ne note rien ;
  - sans bouton, « Noter le remplacement de … ? » dit « Remettez le compteur dans l'application de l'appareil » ; rien n'est pressé, la
    ligne est notée avec `remise` faux, et la pièce garde ce rappel tant qu'elle n'est pas à 100 % ;
  - **jamais un bouton pressé sans un toucher** ;
  - « Remplacé le … » se lit sous la pièce, la liste des dix derniers remplacements en dessous, et la pente de C21 (« environ 5
    semaines ») repart de la date du remplacement noté.
  Le purificateur et la fontaine gardent leurs propres boutons « Remplacé » : ils ne passent pas par le carnet.
- **K3 — la présence, la pile.** Dans la fiche : « depuis 35 min » (toujours lu sur `last_changed`), et la pile du téléphone de la
  personne — le capteur de classe `battery` de l'appareil de son traceur de l'application compagnon, jamais un nom. C'est une
  information : elle ne rend personne absent ni présent, et n'est jamais un point « à regarder ». **La distance et la direction ne sont
  pas faites** : le format de l'intégration de proximité (quel attribut relie un capteur à sa personne, quelles classes) n'est pas
  établi sans lire son code, et rien n'est calculé à partir de la position (« sinon rien »).
- **K1 — la fiche d'une personne.** Une feuille, ouverte d'un toucher sur une personne (une ligne de la feuille Présence, la carte
  Personne), chargée à la demande, rien dans le menu des vues. Hauteur au contenu, une seule croix, en dernier.
  - Où elle est et depuis quand ; la pile de son téléphone.
  - **Ses rappels du jour** (en retard en tête, cochables selon les droits de leur liste) : **sur son compte seulement**. Home
    Assistant ne rattache pas une liste à une personne ; montrer les rappels de la maison sous le nom d'un autre dirait une chose
    fausse.
  - **La carte du mode enfant**, quand le parent a relié un profil à cette personne. Le lien est un choix du parent (« Personne
    reliée », dans les réglages du profil, une liste de choix) : l'entité `person` est rangée dans le profil. Jamais un prénom. La
    carte est en lecture : le nom du profil et son état (désactivé, limites levées jusqu'à, temps d'écran du jour).
  - **Une maison d'une seule personne** n'a que la présence : rien à relier, rien à départager.
  - La position d'une personne n'apparaît que là où elle l'était déjà : la fiche ne s'ouvre que depuis ces endroits.

## Les conséquences

- **Redémarrer Home Assistant : oui.** Deux nouvelles commandes WebSocket, enregistrées une fois par processus ; le carnet vit dans le
  fichier commun existant. La clé facultative `personne` d'un profil enfant se relit sans migration (absente par défaut).
- Rien ne change au démarrage de l'écran de plus de quelques dizaines d'octets (le mot de retard) ; la fiche, le carnet côté écran et
  la logique des personnes se chargent à la demande.
- Le polonais reçoit des ajouts seulement.
- Non fait : K3 distance et direction (format à établir) ; K4 et K5 (écartés) ; K6 et K7 (un lot suivant). Une liste de tâches ne
  peut pas encore être reliée à une personne : un choix explicite du parent le permettrait, et montrerait ses rappels sur la fiche de
  chacun.
