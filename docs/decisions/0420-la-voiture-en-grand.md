# 0420 — La voiture en grand

*25 décembre 2026 — appliqué (v3.105.0) ; audit d'usage de la démo du 24/12, idée C3, choisie sur images*

*Revient sur deux points de l'ADR [0392](0392-la-voiture-a-sa-fiche-a-onglets.md) : le filigrane de 112 px, et le chiffre au milieu à droite.*

## Le problème

La photo de la voiture était belle, et on ne la voyait pas : 112 px de large, à 60 % d'opacité, derrière le pourcentage.

## La décision

- **La photo prend le bas de la carte** : 160 px de large, 148 sur une carte étroite, sans transparence.
- **Le chiffre monte dans le coin** du haut sur la carte large. Il y était déjà sur la carte étroite.
- **Le texte passe d'abord.** La photo occupe la place qui reste entre la phrase et la barre : une phrase longue, un nom sur deux lignes, et
  c'est elle qui rétrécit. Le nom reste à la hauteur de celui des cartes voisines.
- **Ce qu'elle dit ne change pas** : le câble vert, le courant qui coule en charge, une portière ouverte. Pas de photo sur une carte
  compacte, ni sur une voiture qui ne répond plus.

## Écarté

- **Le chiffre en bas, sous la photo.** Il aurait repoussé la barre de la batterie.
- **Le chiffre dans le coin sur toutes les cartes.** (Repris le 01/01 pour celles dont le coin est libre, ADR [0450](0450-le-chiffre-en-haut-a-droite.md).) Le choix du 15 octobre tient : ailleurs, il s'aligne sur la phrase. Seules les cartes
  dont le bas porte une image font exception (voir l'ADR [0421](0421-le-bas-des-cartes-larges.md)).

## Tenu par

`tests/voiture_grand_2512.test.mjs` et `tests/voiture_0392.test.mjs`.
