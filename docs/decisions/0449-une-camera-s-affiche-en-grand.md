# 0449 — Une caméra s'affiche en grand

*1er janvier 2027 — appliqué (v3.107.0)*

*Remplace la fin de l'ADR [0061](0061-cameras-disposition-bibliotheque.md) : « toute la tuile agrandit » ouvre maintenant la caméra, plus sa fiche.*

## Le problème

« Il y a ce bouton mais il ne sert à rien. Je voudrais juste que la caméra s'affiche en plus grand, et sur mobile tout l'écran. »

Le ⤢ d'une tuile ouvrait la fiche de la caméra. L'image y avait la taille de la tuile, sous un titre et au-dessus des réglages. Elle ouvrait
aussi un second flux : quelques secondes d'attente, et deux connexions pour une seule caméra.

## La décision

- **Un appui montre la caméra, et elle seule.** Sur un ordinateur ou une tablette, l'image prend la fenêtre, moins 24 px autour. Sur un
  téléphone, tout l'écran.
- **Au téléphone tenu debout, une image large se couche d'un quart de tour**, comme une vidéo en plein écran : à plat, elle aurait la taille de
  la tuile. On tourne le téléphone ; si l'écran tourne avec lui, l'image se redresse. Une image en hauteur, celle d'une sonnette, reste droite.
- **Rien n'est rogné.** Le cadre prend la forme de l'image reçue.
- **Un seul lecteur, qu'on déplace** (`camflux.jsx`). L'image en cours continue, à l'aller comme au retour ; aucune nouvelle connexion.
- **La fiche reste à un appui**, par un bouton sur l'image, quand la caméra a des réglages, des positions ou une dernière heure. La tuile de la
  fiche s'agrandit aussi.
- **Sans image, pas d'agrandissement.** Hors ligne ou privée, l'appui ouvre la fiche, et le ⤢ disparaît.
- **Fermer** : la croix, Échap, le bouton Retour, ou un appui à côté de l'image. Le son allumé en grand se coupe en fermant.
- Le son et les flèches d'une caméra motorisée sont là aussi, sur fond sombre : un verre clair ne se voit pas sur un ciel.

## Ce qui a été écarté

- **Le plein écran du navigateur.** L'iPhone ne l'accorde qu'à son propre lecteur vidéo, qui remplace nos boutons. L'image remplit la page de
  Loggia ; dans l'application Home Assistant, c'est l'écran.
- **Remplir aussi les bandes noires** d'un téléphone plus long que l'image : il faudrait en couper le haut et le bas.
- **La caméra qui s'ouvre quand on sonne** garde sa fiche, d'où l'image s'agrandit.

## Tenu par

`src/camflux.jsx`, `src/camgrand.jsx`, `.o-camgrand` dans `src/index.css` · règle 81 du guide · `tests/camera_en_grand_0101.test.mjs`
