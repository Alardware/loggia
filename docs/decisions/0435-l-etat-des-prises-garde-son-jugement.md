# 0435 — L'état des prises garde son jugement

*28 décembre 2026 — appliqué (v3.105.0) ; il complète les ADR 0118 et 0434.*

## Le problème

Chaque écran demande l'état des prises (`loggia/prises/etat`) à l'ouverture, puis chaque minute, et toutes les quinze secondes
pendant qu'une fiche de prise est ouverte. À chaque fois, le serveur relisait le registre et repassait tous les interrupteurs de la
maison à la règle « est une prise ». La règle croise les noms de toutes les sorties d'un appareil avec ceux de ses capteurs, et
redécoupait ces noms à chaque comparaison : pour un appareil d'une vingtaine de sorties, le calcul s'emballe.

Dans une maison de plus de 2 500 entités et 160 interrupteurs, la réponse prenait trois quarts de seconde. Le calcul se fait dans la
boucle de Home Assistant : pendant ce temps, tout attend, une lampe comme une page. À l'ouverture, cette seule demande retenait les
réglages et l'inventaire, partis avec elle.

## La décision

- Le serveur garde, par appareil, ce que la règle a lu et ce qu'elle a conclu (`_juger`, `prises.py`). À la lecture suivante, il relit
  tout, et ne rejuge que l'appareil où quelque chose a changé.
- Ce qui est lu est la clé : les entités actives de l'appareil avec leur nom, leur classe et leur catégorie, l'appareil lui-même, les
  lumières déclarées, le fil pilote et les compteurs de la maison. La règle ne dépend de rien d'autre : la même lecture donne la même
  réponse. Une prise ajoutée ou renommée se voit donc toujours à la lecture suivante.
- La règle ne redécoupe plus les mêmes noms : les mots d'un nom et le type deviné se gardent (`prises_types.py`), et ceux des capteurs
  se découpent une fois par interrupteur.

Écarté : écouter les changements du registre pour vider ce qui est gardé. Le nom affiché vient de l'état de l'entité, les lumières
des réglages, les compteurs du tableau de bord Énergie : une écoute oubliée laisserait une prise fausse sans que rien ne le dise.

Écarté aussi : espacer les demandes de l'écran. Home Assistant se serait figé moins souvent, mais autant.

## Les conséquences

- Sur une maison inventée de cette taille, une lecture passe de 440 à 8 ms ; après un changement, 24 ms.
- La règle rend exactement ce qu'elle rendait : 39 000 interrupteurs tirés au sort, comparés à la version d'avant.
- Ce que la règle lit de neuf doit entrer dans la clé. Le test change une à une chaque chose lue et compare à un calcul refait.

## Tenu par

`tests/python/test_prises.py` (rien n'est rejugé sans changement, un changement ne rejuge que son appareil, ce qui est gardé vaut ce
qu'on recalculerait), `tests/python/test_prises_types.py` et la fixture commune aux deux langues.
