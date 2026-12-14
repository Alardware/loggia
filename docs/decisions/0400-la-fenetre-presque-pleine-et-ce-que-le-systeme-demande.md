# 0400 — La fenêtre presque pleine pour tous les thèmes en verre, et ce que le système demande

*14 décembre 2026 — appliqué (v3.103.0) (le thème Brume, choisi le 13/12, essayé le 14/12 puis
retiré à sa demande ; sa fenêtre gardée et donnée aux autres thèmes)*

## Le problème

Il avait demandé un thème « pro, en respectant les normes d'aujourd'hui ». Deux directions ont été construites et
comparées au thème par défaut ; il a choisi « Brume », un thème en verre dépoli sur une ardoise presque noire.

Une fois Brume essayé : « le thème Brume je suis pas fan, enlève-le ». Mais une chose lui a plu : « pour les
popups, le niveau de transparence c'est mieux avec Brume, applique-le aux autres ».

Ce qui faisait ce rendu, mesuré sur la démo :
- **la fiche** (et les menus de l'en-tête) avait un fond à elle, presque plein : la surface des cartes posée sur le fond du
  thème, à 90 % en sombre et 92 % en clair. Sous les autres thèmes en verre, la fiche n'était que le verre des cartes (62 %
  chez Loggia) : la page se lisait au travers ;
- **le voile** derrière la fiche floutait la page au cran « fiche » (28 px) au lieu de 4 px : autour de la fiche, plus rien
  ne se lit, seules des couleurs restent.

Le verre des cartes, dans la fiche, n'y était pour rien : il est le même que dans la page.

## La décision

**Brume est retiré**, comme les thèmes retirés le 19/11 : plus de préréglage, plus de carte dans Paramètres, plus de nom
dans les listes, plus de description dans les catalogues. Un écran ou un profil qui l'avait choisi retombe sur **Loggia**,
le thème par défaut, et Paramètres coche Loggia (`THEMES_RETIRES`, `themeConnu`).

**Sa fenêtre est donnée à tous les thèmes en verre**, chacun dans ses couleurs :
- la garde de contraste calcule `--o-fond-fenetre` : la surface des cartes du thème posée sur son fond, à 90 % en sombre,
  92 % en clair. Jamais plus transparente qu'avant : une surface déjà pleine le reste ;
- la fiche et les menus de l'en-tête la prennent, avec un flou de 28 px ; le voile floute la page à 28 px ;
- les thèmes concernés : Loggia, Prisme, Saphir, Acier, Atrium.

Ce qui ne change pas, et pourquoi :
- **les thèmes opaques** (Neumorphix, Google, Dracula, GitHub, One Dark Pro, Tokyo Night, Night Owl, Material Theme) ont
  déjà une fiche pleine, sans flou : ni verre ni flou n'y entrent (règle des effets du 17/11) ;
- **iOS** avait déjà sa propre fenêtre à 90 % ;
- **Frosted Glass** garde la sienne, à 35 % : sa transparence est ce qui fait ce thème : la lui retirer le changerait
  de nature.

Le réglage « Verre des cartes » continue d'agir : en « Léger », la fiche reste pleine et sans flou, comme avant. « Réduire
la transparence » du système aussi, et il a maintenant le dernier mot sur toutes les fenêtres : avant, la fenêtre propre à
Frosted Glass et à iOS pesait plus lourd que lui et gardait son flou.

**Restent de Brume, pour tous les thèmes :**
- **la carte de thème choisie** écrit sa description en blanc plein : 4,75:1 au lieu de 3,76:1 ;
- **contraste renforcé** (`prefers-contrast: more`) : des filets tirés de l'encre du thème, les deux gris secondaires
  ramenés au second texte, un anneau de focus de 3 px ;
- **couleurs forcées** (`forced-colors: active`) : le liseré revient, le choisi est marqué d'un trait `Highlight`, le focus
  d'un trait `CanvasText` de 3 px, les aperçus de thème gardent leurs couleurs ;
- **transparence réduite** (`prefers-reduced-transparency: reduce`) : le même effet que le verre « Léger ».

Règle 54 du guide.

## Les conséquences

Pas de redémarrage de Home Assistant.

Le texte le plus faible de la fiche d'une lampe (« 1 % », sous le curseur), en clair, avec la page derrière :

| Thème | Avant | Après |
|---|---|---|
| Loggia | 3,99:1 | 4,89:1 |
| Prisme | 4,04:1 | 4,97:1 |
| Saphir | 4,19:1 | 5,13:1 |
| Acier | 4,54:1 | 5,54:1 |
| Atrium | 4,00:1 | 4,93:1 |

En sombre, rien ne descend : 4,82 à 7,40:1. Les thèmes opaques gardent leurs chiffres.

`tests/fenetre_et_systeme.test.mjs` épingle la fenêtre calculée par la garde, ses règles, le dernier mot de « Réduire la
transparence », le blanc de la carte choisie et les trois blocs du système. `tests/themes_retires.test.mjs` compte Brume
parmi les retirés. Le plafond de `tests/couleurs_en_dur.test.mjs` ne monte pas.

Huit thèmes natifs : au téléphone, trois rangées (trois, trois, deux).
