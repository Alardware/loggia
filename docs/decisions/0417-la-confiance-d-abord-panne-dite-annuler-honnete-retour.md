# 0417 — La confiance d'abord : une panne se dit, « Annuler » est honnête, Retour revient en arrière

*24 décembre 2026 — à l'essai (rien de publié) ; audit des utilisateurs du 24/12, points U1 à U9, choisis par le propriétaire*

*Complète les ADR [0330](0330-annuler-cinq-secondes-apres-un-geste-groupe.md) et [0145](0145-une-mise-a-jour-hacs-ne-casse-plus-l-ecran.md).*

## Le problème

Huit personnes simulées ont utilisé la démo le 24/12. Neuf points touchaient la même chose : on ne pouvait pas croire l'écran.

- **U1.** Un fichier qui n'arrive pas au démarrage laissait un écran vide, sans un mot ni un bouton.
- **U2.** « Annuler » après « Je pars » laissait l'alarme armée sans le dire.
- **U3.** Une sirène partait d'un seul appui.
- **U4.** Fenêtre ouverte, le « + » d'un radiateur avait l'air actif et ne faisait rien. Il posait en fait, sans le dire, une reprise
  en main que le moteur gardait pour la fermeture.
- **U5.** « Tout éteindre » disait « Lumières éteintes » et laissait une veilleuse allumée.
- **U6.** « Réessayer » était proposé quand un fichier de Loggia manquait : il ne pouvait pas marcher.
- **U7.** Deux conseils pour le même lave-vaisselle partageaient un seul rappel : poser l'un allumait les deux.
- **U8.** Une page ouverte depuis le menu commençait au milieu, à la hauteur de la précédente.
- **U9.** Le bouton Retour du téléphone quittait Loggia, quoi qu'il y ait à l'écran.

## La décision

- **L'écran de panne vit dans `index.html`** (U1), puisque c'est le code de Loggia qui manque : un petit script, ses sept langues, aucun
  import. Il réessaie seul (8, 8, 15 puis 30 s) et ne recharge que si le serveur sert la page ET ses fichiers. Au bout de douze secondes
  sans rien, il dit « plus de temps que prévu », et s'efface dès que Loggia arrive.
- **« Annuler » ne désarme toujours pas** (U2, règle du 06/11 gardée), mais il le dit : « Annulé · l'alarme reste armée », avec
  « Désarmer », trente secondes. Le code habituel est demandé quand le panneau en veut un.
- **Déclencher une sirène demande un second appui** (U3), dans les six secondes ; l'éteindre reste immédiat. Partout où elle se commande :
  sa carte, celle d'une pièce, la compacte, le gros interrupteur, les fiches.
- **Fenêtre ouverte, − et + répondent** (U4) : « Fenêtre ouverte : il reprendra à la fermeture », et n'envoient rien. Un bouton grisé
  n'aurait rien expliqué. La fiche complète, elle, continue de poser une reprise : elle s'y voit et s'y annule.
- **« Lumières éteintes, sauf 1 veilleuse »** (U5), ou « sauf n lampes » quand ce qui reste n'est pas que des veilleuses. Le bandeau
  passe sur deux lignes plutôt que de couper sa phrase.
- **Un seul bouton, « Recharger »,** quand un fichier manque (U6) ; « Réessayer » reste pour une erreur de rendu.
- **Un rappel appartient à la puce de sa sorte** (U7). Le serveur en garde un par appareil : poser l'autre le déplace.
- **Une page ouverte commence en haut** (U8). Par Retour ou après un rechargement, elle reprend sa hauteur.
- **Retour défait une chose à la fois** (U9) : la fiche ou le menu, puis la page précédente, puis il sort. L'Accueil est la première
  page : y aller vide la pile. Rien ne s'ajoute à l'historique avant un premier geste.

Écarté : désarmer d'office avec « Annuler » (un geste maladroit ouvrirait la maison), une fenêtre de confirmation pour la sirène.

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Tests : `demarrage_rate_2412`, `confiance_2412`, `retour_2412`. Les anciennes assertions touchées portent la date et la raison.
- Règles 58 à 61 du guide de l'interface.
- Pas fait : « Annuler » ne rouvre pas non plus une serrure et ne relance pas un média, sans le dire encore ; « Test sonore (3 s) »
  part au premier appui ; Retour ne ferme ni le mode édition ni une section des Paramètres.
- Retour a été essayé dans un navigateur, dans une page encadrée comme celle de Home Assistant. L'application du téléphone reste à
  essayer sur un vrai appareil.
