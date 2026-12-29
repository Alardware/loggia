# 0416 — Les caméras de la démo en ligne montrent une image

*23 décembre 2026 — à l'essai (rien de publié) ; demande du propriétaire*

*Complète l'ADR [0049](0049-la-demo-en-ligne.md).*

## Le problème

La démo n'a aucun flux : ses tuiles de caméras montraient un fond dégradé, et la
fiche ouverte en grand aussi. Des images ont été modélisées pour la vidéo de
présentation : « mets aussi ces images de caméras dans la démo en ligne ».

## La décision

- L'entrée est un petit film muet : quelqu'un remonte l'allée avec un colis et
  attend à la porte. Il se joue à chaque affichage, sans boucle ; avec « moins
  d'animations », on voit directement la dernière image. Le garage et la
  terrasse sont des images fixes.
- Les lieux et la personne sont modélisés pour la démo : aucune vraie maison,
  aucun vrai visage. Aucune heure n'est incrustée, elle serait fausse.
- **Rien ne part dans le paquet HACS.** Les fichiers vivent dans
  `site/cameras/`, le composant dans `site/_cameras.jsx`, et le greffon
  `scripts/cameras_demo.mjs` les branche dans la construction « demo »
  seulement. `src/` ne change pas.
- La caméra du jardin **reste hors ligne** : c'est elle qui montre ce que
  Loggia signale quand une caméra ne répond plus.

Écarté : mettre les images dans `public/`, que le paquet HACS embarque ; passer
par `src/camera.jsx`, qui aurait porté du code de démo dans chaque installation.

## Les conséquences

- `?demo` sur une installation garde ses fonds dégradés.
- Un changement de `CamLive` qui ferait disparaître le repère du greffon arrête
  la construction de la démo, au lieu de perdre les images en silence.
- Les images sont des scènes du soir, quelle que soit l'heure du visiteur.
- Tests : `tests/cameras_demo.test.mjs`.
