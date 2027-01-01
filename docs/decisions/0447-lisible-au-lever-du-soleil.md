# 0447 — Lisible au lever du soleil, et trois mots justes

*31 décembre 2026 — appliqué (v3.107.0)*

*Complète l'ADR [0430](0430-en-edition-rien-ne-part-et-une-saisie-ne-se-perd-pas.md), qui avait posé une ombre entre le soleil et le nom.*

*La brume derrière les chiffres est retirée le 1er janvier par l'ADR [0451](0451-pas-de-bande-derriere-les-chiffres.md).*

## Le problème

- **L'Accueil, le matin.** La rangée de chiffres, l'alarme et le bouton du moment tombent sur l'horizon, la partie la plus claire du ciel.
  Écrits en blanc, ils s'y perdaient, surtout en thème clair : entre 1,5 et 2 de contraste, pour 4,5 attendus. À midi et au coucher, les
  chiffres étaient sous 3 en thème sombre.
- **Un rectangle gris autour du nom.** Le nom se coupe par « … » quand il est long ; son ombre se coupait avec lui.
- **Le journal de la sécurité** écrivait l'état brut d'une caméra ou de l'alarme (« idle », « disarmed »), et nommait la caméra d'après l'un
  de ses flux.
- **À propos** annonçait « Manrope · Newsreader » pour tous les thèmes.
- **« Ctrl K » et « Alarme désarmée »**, dans le menu, passaient sous 4,5 dans plusieurs thèmes clairs.

## La décision

- **Une brume derrière la rangée de chiffres**, d'un bord à l'autre de la page, qui naît et s'efface sans trait. Elle prend la couleur du
  thème en sombre, celle de la nuit en clair. Le soleil et les nuages restent visibles à travers.
- **L'alarme garde la teinte de son état, posée sur du foncé.** Posée sur le ciel, elle l'éclaircissait.
- **Une seule ombre de lettres**, la même dans les deux thèmes ; le nom lui laisse sa place.
- **Le matin, la date reste blanche une demi-heure de plus** : le haut du ciel s'éclaire après l'horizon. Le soir, le soleil se couche de son
  côté : elle suit l'horizon.
- **Dans le journal, le mot d'abord.** Une caméra : « En veille », « Enregistrement », « En direct ». L'alarme : les mots de sa tuile. Un état
  que Loggia ne connaît pas : le mot de Home Assistant. Une caméra porte le nom de sa tuile.
- **À propos lit les polices du thème affiché.** Celle de l'appareil n'a pas de nom : la ligne le dit, et ne promet pas qu'elle est hébergée ici.

## Les conséquences

- Mesuré dans la démonstration, au plus mauvais dixième du tour des lettres : dix-sept thèmes au lever du soleil ; Nuit et Jour à dix heures
  de la journée, puis par temps clair, couvert et pluvieux au lever, à midi et au coucher, sur ordinateur et sur téléphone. Tout est à 4,5 ou
  tout près : le plus bas est à 4,1 (« Bonjour » le matin, la date l'après-midi sur un nuage, en thème sombre).
- Le bas du ciel est un peu plus sombre qu'avant, en thème sombre, derrière les chiffres.
- Écarté : un cadre foncé derrière chaque chiffre. Sept boîtes sur le ciel l'auraient caché.
- Guide UX, règle 71. Garde : `tests/quatre_defauts_3112.test.mjs`.
