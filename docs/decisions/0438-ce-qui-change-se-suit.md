# 0438 — Ce qui change sous les yeux, l'écran le suit

*29 décembre 2026 — à l'essai (rien de publié) ; relecture de tout ce qui attend d'être publié*

*Complète les ADR [0417](0417-la-confiance-d-abord-panne-dite-annuler-honnete-retour.md) (« Annuler » et l'alarme),
[0418](0418-chercher-agir-editer-lire-son-energie.md) (la fiche d'une carte),
[0427](0427-ce-qui-bouge-sans-fin-est-joue-par-la-carte-graphique.md) (le signal et les icônes météo) et
[0432](0432-toute-fiche-remplie-demande-avant-de-se-fermer.md) (les saisies).*

## Le problème

La relecture a trouvé six petits défauts du même genre : quelque chose changeait, et ce qui le montrait gardait l'état d'avant.

- **Un nom perdu.** Dans une vue personnalisée, changer la taille ou la largeur d'une carte compacte depuis sa fiche change sa clé. La fiche
  visait l'ancienne : le nom tapé ensuite n'arrivait nulle part.
- **Un bandeau qui revient.** « Annulé · l'alarme reste armée » reparaissait après le bandeau d'un autre geste. Et renommer une carte
  « dans toutes les vues » surveillait l'alarme, sans raison.
- **Un état repris, perdu sans un mot.** Sur un scénario déjà gardé, « Reprendre l'état actuel » n'était pas compté comme une saisie.
- **Un halo à l'ancienne taille.** Une carte muette gardait le halo de sa première mesure quand la tablette tournait.
- **La démo ne montrait plus un scénario lancé.** « Je pars » n'éteignait rien à l'écran avant le geste suivant : depuis le 26/12, l'écran y
  reçoit une copie des états.
- **Une icône météo figée.** Une erreur passagère du serveur la privait de mouvement jusqu'au rechargement de la page.

## La décision

- **La fiche suit la carte**, quel que soit le réglage : une seule fonction range la carte et met la fiche à jour. Un bouton de coin change
  la carte sans ouvrir sa fiche.
- **Un nouveau geste clôt la suite du précédent.** Une simple réponse (« Fenêtre ouverte… ») ne la clôt pas : l'alarme est toujours armée.
- **Un geste qui a sa propre façon de se défaire ne regarde pas l'alarme** : un nom, le mode du chauffage. Il n'arme rien lui-même.
- **L'état repris compte comme une saisie sur un scénario qui en gardait déjà un.** Celui que la fiche lit toute seule à l'ouverture d'un
  nouveau scénario, non : elle demanderait pour rien.
- **La carte muette se remesure quand elle change de taille**, tant qu'elle est à l'écran.
- **Une erreur du serveur ne se garde pas** : l'icône suivante redemande son fichier. Un dessin illisible, lui, garde l'image d'avant.
- **Dans la démo, un scénario lancé, arrêté ou fini se publie**, comme n'importe quel appui.
- **Le pourcentage d'un portail ou d'un garage ne touche plus son dessin.** Il s'écarte de 10 px de plus pour un portail, plus large une fois
  ouvert. Sur la carte étroite du téléphone, où les deux ne tiennent pas, il s'efface : la ligne d'état dit déjà « Ouvert à 40 % ».

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Une automatisation de Home Assistant qui armerait l'alarme au changement du mode du chauffage ne serait plus signalée par « Annuler ».

## Les tests

`tests/relecture_2912.test.mjs`. Deux assertions modifiées : `tests/edition_2412.test.mjs`, `tests/confiance_2412.test.mjs`.
