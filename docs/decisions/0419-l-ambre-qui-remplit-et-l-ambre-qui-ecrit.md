# 0419 — L'ambre qui remplit et l'ambre qui écrit

*25 décembre 2026 — à l'essai (rien de publié) ; audit des utilisateurs du 24/12, idée C5, choisie sur images par le propriétaire*

## Le problème

En thème clair, les jauges et les graphiques ambre étaient presque marron : le solaire de l'Énergie, « Moyen » sur une mesure, la barre
d'une lampe, la chauffe. Une seule couleur servait à tout. Pour que « Fenêtre ouverte » se lise sur du blanc, il faut un ambre très foncé ;
le même, étalé sur une barre, est un brun. En sombre, rien de tel : l'ambre y est clair, il écrit et il remplit.

## La décision

- **Deux couleurs pour chaque ambre, en clair seulement.** L'encre (`--o-warn`, `--o-warn2`, `--o-lampe`, `--o-gold`, `--o-orange`,
  `--o-piece-ambre`) ne change pas : textes et icônes. Le remplissage (`--o-warn-vif`, …) est un vrai ambre : jauges, barres, points, courbes.
- **Le compagnon « r,g,b » suit le remplissage.** Il ne servait qu'aux lavis et aux dégradés : les fonds d'état cessent d'être beiges.
- **Deux fonctions, une règle** (`src/ambrevif.js`). `vif(couleur)` pour ce qui remplit ; sans ambre vif, elle rend l'encre, et le sombre
  ne bouge pas. `encreDe(rgb)` pour un texte ou une icône posés sur un lavis.
- **La garde de contraste cale le remplissage** sur les cartes de chaque thème clair : 3:1, le seuil d'un graphique, celui de l'accent. Un
  thème dont le soleil n'est pas ambre garde sa teinte.
- **Une étiquette pleine à l'écriture blanche garde l'encre foncée.** C'est elle qui rend le blanc lisible.
- **Un brun voulu reste brun** : le tronc du petit sapin.
- **Un îlot sombre dans un thème clair** (caméra, veille, schéma) n'a pas d'ambre vif.

## Ce que cela change ailleurs

En sombre, quelques icônes et une pastille prennent exactement la teinte de leur texte, quand elles en étaient à un cheveu : `encreDe` les a
réunies. L'œil ne le voit pas ; une comparaison d'images, si.

## Écarté

- **Un ambre plus clair encore.** Plus gai, mais sous 3:1 : une jauge pâle sur du blanc ne se voit plus au soleil.
- **Foncer les cartes claires** pour garder un seul ambre : tout le thème aurait changé pour six couleurs.
- **Calculer le remplissage depuis l'encre.** Éclaircir un brun donne un beige ; la teinte doit partir d'un ambre.

## Tenu par

`tests/ambre_vif_2512.test.mjs` : les deux seuils, le repli en sombre, la garde sur un thème étranger, et la lecture de toutes les sources —
aucun ambre d'encre ne remplit, aucun ambre vif n'écrit. Règle 64 du guide.
