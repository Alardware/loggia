# 0451 — Pas de bande derrière les chiffres de l'Accueil

*1er janvier 2027 — appliqué (v3.107.0)*

*Remplace la brume de l'ADR [0447](0447-lisible-au-lever-du-soleil.md) et le voile V3 de l'ADR [0290](0290-finitions-au-telephone.md).*

## Le problème

« Pourquoi il y a une grande barre sombre, là ? » Une brume passait derrière la rangée de chiffres pour qu'ils se lisent au lever du soleil.
Sous la pluie, le ciel est uni : on voyait la bande, d'un bord à l'autre. En thème clair, de jour, un voile pâle faisait de même derrière le
nom et les chiffres, avec un bord visible à droite.

La brume compensait un défaut qu'on n'avait pas vu. Chaque chiffre est un bouton, et **le navigateur retire l'ombre du texte d'un bouton** :
celle de la rangée était écrite dans la feuille, et ne s'affichait pas.

## La décision

- **Plus rien derrière le nom et les chiffres**, dans aucun thème. Le ciel passe entier.
- **L'ombre est posée sur chaque tuile.** Foncée sous des lettres blanches, blanche sous des lettres foncées. Celle des icônes est plus
  douce : trop serrée, elle en remplissait le creux.
- **La rangée laisse la place de cette ombre** au-dessus et au-dessous ; rien ne se déplace.
- **En clair, sous un ciel de jour, tout le bandeau prend l'encre pleine du thème** et le même halo blanc. L'encre adoucie tombait à 3,4 sous
  la pluie, une fois le voile parti.
- **En clair, sous un ciel sombre, le verre de l'alarme est un peu plus foncé**, puisque la brume n'est plus dessous.

## Les conséquences

Mesuré dans la démonstration, au plus mauvais dixième du tour des lettres, au lever, à midi et au coucher, par temps clair, couvert et
pluvieux, sur ordinateur et sur téléphone, en clair et en sombre :

- sous la pluie et par temps couvert, tout le bandeau est à 5 ou plus dans les thèmes Nuit et Jour, Loggia, Prisme et Saphir ;
- par ciel clair, les chiffres sont à 4,4 ou plus, sauf à midi sur un nuage blanc, en thème sombre : un chiffre descend à 3,5. Sans ombre
  ni brume, il était à 1,8 ;
- Tokyo Night en clair, dont l'encre est pâle, descend à 4,2 pour « Bon après-midi » sous la pluie ; avec le voile, il était à 5,7. Le
  reste de son bandeau est à 4,6 ou plus.

## Ce qui a été écarté

- **Une brume plus légère, ou limitée à la rangée.** Sur un ciel uni, toute forme posée se voit. C'est la leçon de l'ADR
  [0437](0437-entre-les-nuages-le-ciel-reste-nu.md).
- **Un fond derrière chaque chiffre.** Sept boîtes sur le ciel.

## Tenu par

`--o-ombre-rangee` dans `src/index.css` · règle 71 du guide · `tests/sans_bande_0101.test.mjs`
