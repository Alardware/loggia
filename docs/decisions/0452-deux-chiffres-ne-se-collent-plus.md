# 0452 — Deux chiffres voisins ne se collent plus sous une jauge

*1er janvier 2027 — appliqué (v3.107.0) ; vu à l'écran en vérifiant les ADR 0450 et 0451*

*Complète l'ADR [0424](0424-les-petits-defauts-des-cartes.md) : « 1 600 » se taisait sous 220 px de contenu.*

## Le problème

Sous la jauge du CO₂, on lisait « 1 4001 600 ». Sur un écran de 1920 px, avec le menu de Home Assistant ouvert, une carte a 220 px de
contenu : « 1 400 » et « 1 600 » y tenaient, à 1 px l'un de l'autre. L'espace de « 1 400 » en fait déjà presque 3 : rien ne disait où
le premier finissait. Sur un écran de 1280 px, « 1 150 » et « 1 400 » n'étaient guère mieux, à 4 px.

## La décision

- **Deux chiffres voisins gardent au moins 2 px, et 5,5 quand l'un des deux a des milliers.** Un test le vérifie pour toutes les jauges, à
  chaque largeur de 104 à 420 px. Seul le CO₂ était en défaut.
- **Sur une carte large de moins de 260 px de contenu, « 1 400 » se tait** : il reste « 900 · 1 150 · 1 600 », bien séparés. C'était
  « 1 600 », et sous 220 px seulement. Les couleurs de la jauge ne changent pas.
- **Le monoxyde en µg/m³ garde ses deux nombres**, « 10 310 · 40 096 ». Ils sont à 5,8 px sur la carte large la plus étroite : à 6 px
  exigés, le second se taisait sur toutes les cartes de moins de 260 px, où il a la place.
- La carte étroite du téléphone ne change pas : elle écrit « 900 · 1 400 ».

## Ce qui a été écarté

- **Retirer l'espace des milliers.** « 1400 » se lit moins bien, et chaque langue a le sien.
- **Des chiffres plus petits.** 11 px est le plancher.

## Les conséquences

L'écran seul change : pas de redémarrage de Home Assistant.

## Tenu par

`data-serre-large` dans `src/index.css` · `reperesSerres` dans `src/cartes/mesure.jsx` · `tests/carte_mesure_etroite.test.mjs`
