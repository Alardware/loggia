# 0439 — Un chauffage au planning se règle de partout pareil

*29 décembre 2026 — corrigé, pas encore publié*

*Complète les ADR [0176](0176-un-seul-chef-par-chauffage.md) (un seul chef par chauffage) et
[0417](0417-la-confiance-d-abord-panne-dite-annuler-honnete-retour.md) (fenêtre ouverte, l'écran répond).*

## Le problème

Depuis l'ADR 0417, une fenêtre ouverte, les boutons d'un chauffage répondent « Fenêtre ouverte : il reprendra à la fermeture » et n'envoient
rien. Deux endroits l'ignoraient, et pas seulement pour la fenêtre : ils ne connaissaient pas le planning du tout.

- **Le petit bouton de chauffage d'une pièce, à l'Accueil**, quand la pièce a un vrai thermostat. Un module fil pilote, lui, passait déjà par
  le moteur.
- **Les − et + d'un thermostat posé dans une vue personnalisée**, en carte compacte ou standard.

Tous deux commandaient l'appareil directement. Le radiateur repartait fenêtre ouverte, le moteur y voyait un geste fait ailleurs et le
notait comme tel. Même fenêtre fermée, la reprise en main n'était ni annoncée ni signée.

## La décision

- **Une seule règle dit si le planning tient un thermostat** (`climatAuPlanning`) : son planning est allumé, on n'est pas en « Observer sans
  agir », et il ne refroidit pas. La grande carte, le bouton de la pièce et la petite carte la lisent tous les trois.
- **Au planning, le bouton de la pièce demande une reprise en main**, jusqu'au prochain changement : Confort pour allumer, Arrêt pour éteindre.
- **Au planning, − et + de la petite carte aussi**, d'un cran, avec le même calcul que la grande : le pas et les bornes de l'appareil, le
  décalage de son capteur, un mode plutôt qu'une consigne pour un VTherm.
- **Fenêtre ouverte, la même réponse partout**, et rien ne part.
- **Une reprise en main impossible se dit** : un appareil qui n'accepte ni consigne ni mode affiche son refus, au lieu de rester muet.
- **Sans planning, rien ne change** : l'appareil est commandé, comme avant.
- **La petite carte lit l'état du planning à l'appui**, sans se redessiner à chaque relecture du serveur. Les cartes des autres appareils ne
  lisent rien de plus.

Choisir un mode exprès dans la fiche du chauffage reste permis fenêtre ouverte : la reprise en main s'y voit, et s'y retire.

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Un thermostat `unknown` n'a plus de petit bouton dans sa pièce : on ne commande pas ce qui ne répond pas, comme sur sa grande carte.
- L'écran relit le planning toutes les 60 secondes : une fenêtre ouverte à l'instant peut laisser passer un appui, sur les grandes cartes aussi.
- Dans la démo, les deux thermostats publient ce qu'ils savent faire : leur « + » y était refusé.
- Garde : `tests/mini_chauffage_2912.test.mjs`.
