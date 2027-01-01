# 0450 — Le chiffre en haut à droite

*1er janvier 2027 — appliqué (v3.107.0) ; audit d'usage de la démo du 24/12, idée C4*

*Revient sur une ligne écartée par l'ADR [0420](0420-la-voiture-en-grand.md) : « le chiffre dans le coin sur toutes les cartes ».*

## Le problème

Sur un ordinateur ou une tablette, le chiffre d'un capteur était à droite du nom, au milieu de la carte. Sur un téléphone, il est en haut à
droite. Le coin du haut restait vide, et le nom cédait sa place : « Cuve d'eau de pluie hauteur » finissait par « … » à côté d'un vide.

## La décision

- **Le chiffre est en haut à droite quand ce coin est libre**, avec ce qu'il mesure dessous : capteurs, piles, imprimante, robots,
  distributeur, litière et fontaine, chauffe-eau, cuve, machine à laver, traceur, plantes, groupes. La voiture et la borne y étaient déjà.
- **Une lampe, un volet, un chauffage et une prise ne bougent pas.** Leur coin a une bascule ou un dessin ; leur chiffre reste à droite du nom.
- **Le nom a toute la largeur** sur les cartes qui changent. Il ne cède plus rien au chiffre.
- **Un capteur muet garde dans ce coin ce qu'il mesure** (« PM2,5 »).
- Les cartes compactes et celles du téléphone ne changent pas.

## Ce qui a été écarté

- **Le chiffre en haut partout, la bascule plus bas.** Une bascule se cherche en haut à droite, sur toutes les cartes qui en ont une.
- **Deux chiffres de tailles différentes.** Celui du coin garde ses 25 px ; un très long (« 1 013,25 hPa ») rétrécit jusqu'à 14 px, comme avant.

## Tenu par

`RM_COIN` dans `src/cartes/briques.jsx` · règle 1 du guide · `tests/chiffre_coin_0101.test.mjs`
