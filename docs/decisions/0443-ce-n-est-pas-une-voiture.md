# 0443 — « Ce n'est pas une voiture »

*30 décembre 2026 — appliqué (v3.107.0)*

*Complète l'ADR [0422](0422-un-collier-gps-n-est-pas-une-voiture.md) (un traceur n'est pas une voiture).*

## Le problème

Loggia reconnaît une voiture à ce qu'elle publie : une distance parcourue, une autonomie, une batterie, un verrou. Depuis le 25/12, un traceur
GPS ne s'y trompe plus. Mais un vélo ou une trottinette électrique publie parfois exactement la même chose, sous les mêmes noms. Il prenait la
carte d'une voiture, et l'alerte « Voiture à brancher » arrivait le soir sur les téléphones. Aucune règle ne les sépare sans se tromper dans
l'autre sens, et rien ne permettait de le dire à Loggia.

## La décision

- **Un administrateur le dit, une fois.** Dernière rangée de l'onglet Voiture : « Ce n'est pas une voiture ». L'appareil redevient ordinaire :
  la carte d'un traceur s'il donne sa position, même à côté de celle de son phare ; sinon celle de sa première commande ou de ses mesures. Sa
  pile rejoint les autres. La carte déjà posée dans une pièce ou en favori garde sa place et son nom.
- **On revient en arrière de partout.** « Annuler », cinq secondes ; la même rangée dans la popup du traceur ; et Paramètres › Alertes, sous
  « Les appareils de la maison », où chaque appareil sorti des voitures a sa rangée. Sans cette liste, un appareil sans position n'aurait plus
  d'endroit où changer d'avis.
- **Le serveur suit.** Il lit la même clé, `loggia_pas_voitures`, et oublie le rappel tout de suite, avec la notification en cours.
- **Le choix vaut pour la maison**, pas pour une personne : c'est un fait sur l'appareil. Un compte ordinaire ne voit pas la rangée.

## Les conséquences

- Le composant Python change : l'écran suit dès l'installation, le rappel du téléphone après un redémarrage de Home Assistant.
- Rien n'est ajouté au démarrage, à part la lecture de la clé.
- Le contraire (« C'est une voiture », pour un appareil que Loggia n'a pas reconnu) n'est pas fait : sans distance ni verrou, la carte d'une
  voiture serait vide.
- Garde : `tests/pas_voiture_3012.test.mjs`, et trois cas de plus dans la table que l'écran et le serveur jouent tous les deux.
