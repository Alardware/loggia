# 0441 — Les cinq petits restes de l'audit d'usage

*29 décembre 2026 — fait, pas encore publié*

*Complète les ADR [0417](0417-la-confiance-d-abord-panne-dite-annuler-honnete-retour.md) (la confiance d'abord), [0424](0424-les-petits-defauts-des-cartes.md) (les petits défauts) et la règle
du prix heure par heure.*

## Le problème

Cinq points de l'audit d'usage de la démo du 24/12 avaient été notés, et laissés pour plus tard :

1. « Annuler » après un scénario remettait les lampes et les volets, disait que l'alarme restait armée, et ne disait rien d'une serrure
   verrouillée ni d'une musique coupée.
2. « Test sonore (3 s) » faisait sonner la sirène au premier appui, alors que la déclencher en demande deux.
3. Le bouton Retour d'un téléphone Android quittait la page en plein rangement, et depuis une section des Paramètres.
4. Une heure entièrement couverte par le soleil ou la batterie n'a aucun compteur qui bouge : elle prenait le prix de l'heure d'avant. De 10 h
   à 17 h au soleil, les heures creuses de 13 h à 16 h se payaient au prix plein.
5. Entre les − et + d'une carte étroite, « Programma », « Programación » et « Harmonogram » descendaient à 8 ou 9 px.

## La décision

- **« Annuler » dit ce qu'il ne remet pas.** « Annulé · l'alarme reste armée · la serrure reste verrouillée · la lecture ne reprend pas » : une
  seule phrase, huit secondes, puis elle s'en va. Loggia ne déverrouille pas et ne relance pas une lecture à la place de quelqu'un. L'ambre va
  à l'alarme et à une porte déverrouillée, le reste se lit en texte normal. Seuls un scénario, une scène ou un script sont concernés : éteindre
  les lumières d'une pièce ne touche pas à la musique.
- **Un lecteur se croit à la deuxième lecture.** Entre deux morceaux, il s'arrête un instant : rien ne se dit avant deux états pareils.
- **Le « Test sonore » pose sa question** sur le bouton, « Test sonore (3 s) ? », six secondes, comme le déclenchement.
- **L'édition et une section des Paramètres sont des couches.** Retour ferme la fiche ouverte, puis termine l'édition, puis quitte la page. Dans
  les Paramètres, il ramène d'abord à la section par laquelle on est entré.
- **Une heure sans compteur prend le prix de la même heure, un autre jour qui ressemble à celui-ci** : l'heure connue juste avant y avait le même
  tarif. Le même jour de la semaine se cherche d'abord, puis le plus proche, jusqu'à un mois. Un jour d'une autre couleur ne sert pas. Aucun
  jour semblable : le prix de l'heure d'avant, comme jusqu'ici.
- **L'étiquette d'une carte étroite a une forme courte**, langue par langue : « Orario », « Horario », « Plan », « Target ». La carte large garde
  le mot entier. À 11 px dans les sept langues, dès 360 px d'écran.

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Un coût du jour, du mois ou d'un cycle peut bouger de quelques centimes dans une maison à plusieurs tarifs avec des panneaux ou une batterie.
  Avec un seul tarif, rien ne bouge.
- L'heure en cours, que Home Assistant n'a pas encore comptée, suit la même règle : à 13 h 20, elle ne se paie plus au prix de midi.
- L'année de « Qui consomme le plus » se lit par journées entières : ce point ne la touche pas.
- À 320 px d'écran, un mot peut encore passer sous 11 px plutôt que d'être coupé.
- Garde : `tests/petits_restes_2912.test.mjs`.
