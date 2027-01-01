# Le guide de l'interface

Les règles d'interface de Loggia, rassemblées en un seul endroit. Elles ont été fixées une à une, au fil des retours ;
beaucoup ont leur décision dans `decisions/`, certaines n'étaient écrites nulle part. Avant de dessiner une carte, une
popup ou une barre, on lit la partie qui la concerne.

Chaque règle dit :
- **la règle**, en une phrase ;
- **pourquoi** elle existe ;
- un exemple **oui / non** ;
- **tenu par** : le composant ou le jeton à utiliser, la décision, et le test qui la garde quand il y en a un.

Le vocabulaire est celui de `GLOSSAIRE.md`. `tests/guide_ux.test.mjs` vérifie que tout ce que ce guide cite existe
encore : un composant renommé ou une décision déplacée fait échouer la suite, et le guide se corrige avec.

## L'ordre de priorité

Deux règles peuvent tirer en sens contraire. Dans ce cas, on suit cet ordre :

1. **Le gabarit des cartes** (règles 1 à 3). Il prime sur toute maquette.
2. **La maquette**, à la lettre, format par format (règle 43).
3. **L'existant**. Il ne prime jamais sur une maquette.

Une règle de cette page l'emporte sur une habitude du code. Si le code la contredit, c'est le code qui a tort.

---

## 1. Les cartes

### 1. Le gabarit maison

**La règle.** Toute carte suit le même dessin :
- l'icône, seule, en haut à gauche ;
- le chiffre ou le verdict en haut à droite, ce qu'il mesure dessous ; si une bascule ou un dessin tient déjà ce coin (lampe, volet,
  chauffage, prise), le chiffre d'une carte large reste à droite du nom ;
- le titre sous l'icône, avec 10 à 14 px d'air ;
- le contenu ensuite, sur toute la hauteur.

Pas de bordure propre à la carte : seul le liseré du réglage (règle 21).

**Pourquoi.** On lit toutes les cartes de la même façon, d'un coup d'œil, quelle que soit la vue.

**Oui.** Une carte de pièce : l'icône en haut à gauche, « 21,4° » en haut à droite, le nom dessous.
**Non.** Le titre à côté de l'icône, sur la même ligne, parce qu'une maquette l'a dessiné ainsi ; un capteur dont le chiffre est au milieu et
le coin vide.

**Tenu par.** `src/styles.js` › `ICONE_CARTE` · `src/styles.js` › `NOM_CARTE` · `src/cartes/briques.jsx` › `RM_COIN` · `tests/cartes_compactes_gabarit.test.mjs` · `tests/chiffre_coin_0101.test.mjs`

### 2. Deux tailles : 88 et 184 px

**La règle.** Une carte fait 88 px (compacte) ou 184 px (standard) de haut, rien d'autre. Deux compactes l'une sur
l'autre, avec leur espace (88 + 8 + 88), tiennent exactement à côté d'une standard, alignées en haut et en bas.

**Pourquoi.** Une grille où l'on peut mêler compactes et standards sans rien qui dépasse.

**Oui.** Une standard, et à sa droite deux compactes empilées : les trois bords hauts et bas tombent juste.
**Non.** Une carte de 120 px « parce que le contenu tient en 120 ».

**Tenu par.** ADR 0151

### 3. Au téléphone, la carte étroite « 1c »

**La règle.** Au téléphone, une carte étroite montre :
- l'icône et le chiffre en haut ;
- le nom en entier ;
- une phrase d'état ;
- une seule ligne de commandes de 44 px.

Toucher la carte ouvre sa popup. Une lumière a sa bascule en haut à droite et son pourcentage dans la phrase.

**Pourquoi.** Un doigt attrape une cible de 44 px. Un nom coupé ne dit plus de quel appareil il s'agit.

**Oui.** « Lampe du salon », « Allumée · 60 % », la bascule en haut à droite.
**Non.** « Lampe du s… », ou un appui long à découvrir pour ouvrir la popup.

**Tenu par.** ADR 0202, 0380 · `tests/carte_mesure_etroite.test.mjs`

### 4. Le bouton du coin change la taille

**La règle.** En mode édition, le bouton ⤢ du coin d'une carte bascule compacte ↔ standard. Il ne change jamais la
largeur : la largeur simple ou double se règle dans la fiche de la carte.

**Pourquoi.** Un seul geste, un seul sens. Le même bouton ne doit pas faire deux choses selon la vue.

**Oui.** Un appui sur ⤢ : la carte passe de 184 à 88 px de haut.
**Non.** Un appui sur ⤢ : la carte passe sur deux colonnes.

**Tenu par.** ADR 0159 · `tests/lot13r_taille_edition.test.mjs`

### 5. Un appareil = sa carte + sa popup

**La règle.** Un appareil n'a jamais de vue à lui. Il a une carte, et cette carte ouvre une popup (sa fiche) qui porte
tout le reste : réglages, historique, planning.

**Pourquoi.** Une vue par appareil multiplie les entrées de menu et éloigne l'appareil de sa pièce.

**Oui.** Le robot aspirateur : sa carte dans la pièce, sa fiche à onglets au toucher.
**Non.** Une entrée « Robot » dans la barre latérale.

**Tenu par.** ADR 0153

### 6. Pas de boîte dans une boîte

**La règle.** Des cartes ne se posent jamais dans un panneau. Deux panneaux côte à côte ont la même hauteur. Une longue
liste défile dans sa carte. Ce qu'une maquette pleine page ne montre pas s'en va.

**Pourquoi.** Un cadre dans un cadre brouille ce qui est cliquable et ce qui ne l'est pas.

**Oui.** Une rangée de cartes posée sur le fond de la vue, sous un titre de section.
**Non.** Un grand panneau « Pièces » qui contient des cartes de pièces.

**Tenu par.** cette page.

### 7. Rien qui ressemble à une carte sans en être une

**La règle.** Dans une rangée de cartes, chaque élément est une vraie carte. Le chemin « voir tout » est un lien de
l'en-tête de la section. Une rangée trop longue défile (avec des flèches à la souris), elle n'est pas coupée.

**Pourquoi.** Une fausse carte trompe le doigt : on s'attend à un appareil, on tombe sur un lien.

**Oui.** L'en-tête « Scénarios », et à droite « 9 scénarios → ».
**Non.** Une dernière carte « + 6 autres » au bout de la rangée.

**Tenu par.** cette page.

### 8. Un état qui se dessine se dessine

**La règle.** Quand une carte peut montrer son état par un dessin, elle le fait. Le modèle est celui des portes et des
fenêtres : l'ouvrant dessiné en fond, ouvert ou fermé, ambré quand il est ouvert.

**Pourquoi.** Un dessin se lit de loin, avant le texte.

**Oui.** La carte d'une fenêtre ouverte : la fenêtre dessinée entrouverte, teinte ambre. La fiche d'un robot : l'appareil
vu de dessus, le sol qui défile sous lui au travail, figé et gris en pause, posé sur sa base.
**Non.** Une pastille « Ouvert » en texte seul quand un dessin dirait la même chose.

**Tenu par.** cette page · `src/dessinrobot.jsx` › `DessinRobot` · ADR 0389 · `tests/dessin_robot.test.mjs`

---

## 2. Les popups et les menus

### 9. Une popup a la hauteur de son contenu

**La règle.** Une popup prend la hauteur de ce qu'elle contient. Seules les popups à onglets ont une hauteur fixe, pour
ne pas sauter d'un onglet à l'autre.

**Pourquoi.** Une petite popup dans une grande boîte vide paraît cassée ; une popup à onglets qui change de taille fait
bouger la croix sous le doigt.

**Oui.** La fiche d'une prise, courte ; la fiche d'un robot, à onglets, de hauteur constante.
**Non.** Toutes les fiches à 80 % de l'écran.

**Tenu par.** ADR 0055

### 10. Une seule croix pour fermer

**La règle.** Une popup a une seule croix. Elle est la dernière de la ligne d'en-tête, à la taille et sur la ligne de ses
voisins (épingle, roue). Elle n'est jamais posée au-dessus de l'en-tête.

**Pourquoi.** Le doigt va toujours au même endroit pour fermer, et un lecteur d'écran entend partout le même
« Fermer la fiche ».

**Oui.** `<TitreFeuille>{nom}</TitreFeuille>` : le titre à gauche, la croix commune posée d'office à droite. Dans un
en-tête fait main, `<CroixFeuille />` est le dernier enfant de la ligne.
**Non.** Un `<button>×</button>` placé en absolu dans le coin de la feuille.

**Tenu par.** `src/ui.jsx` › `CroixFeuille` · `src/ui.jsx` › `TitreFeuille` · `src/ui.jsx` › `DESSIN_CROIX` ·
ADR 0055, 0374 · `tests/feuilles.test.mjs`

### 11. Jamais de `<select>` natif

**La règle.** Tout menu passe par `ListeChoix`, toute saisie avec suggestions par `ChampSuggere`.

**Pourquoi.** La liste d'un `<select>` natif est dessinée par le système : blanche sous Windows, quel que soit le thème.

**Oui.** `<ListeChoix value={…} options={…} onChange={…} />`.
**Non.** `<select><option>…</option></select>`, même pour deux choix.

**Tenu par.** `src/ui.jsx` › `ListeChoix` · `src/ui.jsx` › `ChampSuggere` · ADR 0051 · `tests/choix.test.mjs`

### 12. Ce qui est commun à toutes les vues est au même endroit

**La règle.** Une commande commune à toutes les vues se trouve au même endroit partout. Le bandeau du mode édition est le
premier enfant du contenu de la vue.

**Pourquoi.** « Pourquoi elle n'est jamais au même endroit ? » : on ne cherche pas deux fois la même commande.

**Oui.** En mode édition, le bandeau est toujours en tête, sous la barre de la vue.
**Non.** Le bandeau en bas d'une vue et en haut d'une autre.

**Tenu par.** `src/edition/briques.jsx` › `BandeauEdition` · ADR 0024 · `tests/edition_en_tete.test.mjs`

### 13. Un réglage ne se règle qu'à un endroit

**La règle.** Paramètres ne répète pas un réglage que la page sait déjà régler.

**Pourquoi.** Deux endroits pour le même réglage, c'est deux endroits qui finissent par se contredire.

**Oui.** La taille d'une carte se règle sur la carte, en mode édition.
**Non.** La même taille aussi dans Paramètres › Vues.

**Tenu par.** `tests/edition_en_tete.test.mjs`

---

## 3. Les barres, les rangées, les puces

### 14. Une barre de tête de vue fait 59 px

**La règle.** Une barre en tête de vue (réglages rapides, confort…) suit la norme de la barre des Scénarios : 59 px de
haut, 10 px de marge, des groupes de 36 à 37 px, sur une seule rangée.

**Pourquoi.** Plus épaisse, la barre est « trop épaisse » et vole la place des cartes.

**Oui.** La barre de confort des pièces, à la hauteur de celle des Scénarios.
**Non.** Une barre de 80 px parce que ses boutons ont des libellés sur deux lignes.

**Tenu par.** ADR 0051

### 15. Au téléphone, une rangée de tuiles reste sur une ligne

**La règle.** Au téléphone, une rangée de tuiles d'état s'adapte à la largeur et reste sur une seule ligne. Elle ne passe
jamais à la ligne et ne force pas deux colonnes.

**Pourquoi.** La rangée se lit comme un tout : Portes, Fenêtres, Mouvement, Caméras côte à côte.

**Oui.** Quatre tuiles plus étroites, sur une ligne.
**Non.** Deux tuiles par ligne, sur deux lignes.

**Tenu par.** cette page.

### 16. Au téléphone, rien à faire glisser pour atteindre une commande

**La règle.** Au téléphone, on ne fait pas glisser une barre d'outils pour atteindre ses commandes. Si elles ne tiennent
pas sur une rangée, la barre passe sur deux.

**Pourquoi.** « Obligé de scroller, on voit mal » : une commande cachée hors de l'écran n'existe pas.

**Oui.** La barre des ambiances en deux rangées au téléphone.
**Non.** Une barre qui défile de côté, avec ses derniers boutons hors champ.

**Tenu par.** ADR 0051 · `tests/barre_ambiances.test.mjs`

### 17. Une puce choisie est en bleu plein

**La règle.** Toute puce choisie (navigation, filtre, onglet, mode, zone, option de menu) prend `--o-accent-fond`, avec un
texte blanc, ou l'encre que le thème donne à son accent (`--o-sur-accent` : foncée sous Soir, dont l'accent est un sable).
Une couleur qui porte un sens devient un petit repère, jamais la teinte de la puce.

**Pourquoi.** On reconnaît « choisi » d'un coup d'œil, sous tous les thèmes et dans toutes les vues.

**Oui.** `style={puce(choisie)}`. Une puce « Alerte » choisie : en bleu, avec un petit point rouge à gauche.
**Non.** Une puce choisie teintée en rouge parce qu'elle parle d'une alerte.

**Tenu par.** `src/styles.js` › `puce` · `--o-accent-fond` · ADR 0051 · `tests/lot15_contraste_puces.test.mjs`

---

## 4. Les thèmes

### 18. Jamais de couleur en dur dans un composant

**La règle.** Un composant ne prend ses couleurs que dans les jetons `--o-…` du thème. Aucun `#fff`, aucun `rgb(…)` posé
pour « faire joli ». Seule exception : le blanc sur l'accent, que la garde calcule pour qu'il se lise. Quand ce texte est posé
à côté du fond d'accent et pas dedans, il s'écrit `var(--o-sur-accent, #fff)`.

**Pourquoi.** Une couleur en dur est juste dans un thème et fausse dans tous les autres.

**Oui.** `color: 'var(--o-text2)'`.
**Non.** `color: '#8a8f98'`.

**Tenu par.** `src/contraste.js` › `garde` · ADR 0060

### 19. Le contraste est tenu par la garde

**La règle.** La garde de contraste ajuste chaque thème : les textes tiennent leur seuil sur la page et sur les cartes,
et le seuil WCAG (4,5:1) sur les puces. Un thème ne la contourne pas, il se règle pour la passer.

**Pourquoi.** Un thème garde sa personnalité, mais aucun texte ne passe sous son seuil de lisibilité.

**Oui.** Un thème clair dont la garde fonce le gris secondaire juste ce qu'il faut.
**Non.** Un jeton figé avec `!important` pour échapper à la garde.

**Tenu par.** `src/contraste.js` › `garde` · `src/contraste.js` › `SEUILS` · ADR 0060 · `tests/contraste.test.mjs`

### 20. L'arrondi suit le thème

**La règle.** Un dessin repris dans tous les thèmes prend l'arrondi du thème appliqué (`--o-radius`), jamais celui du
thème d'où il vient.

**Pourquoi.** Une pilule de Prisme posée dans un thème à angles droits jure avec tout le reste.

**Oui.** `borderRadius: 'var(--o-radius)'`.
**Non.** `borderRadius: 999` recopié du thème d'origine.

**Tenu par.** `--o-radius` · `tests/audit_themes_1311_rayons.test.mjs`

### 21. Les liserés valent pour toutes les cartes

**La règle.** Le réglage « Liserés » (Paramètres › Apparence) borde toutes les cartes et tous les panneaux : un trait de
1 px quand il est activé, aucun quand il est coupé.

**Pourquoi.** Un réglage d'apparence qui ne vaut que pour la moitié de l'écran paraît cassé.

**Oui.** `border: 'var(--o-bw,1px) solid var(--o-bd2)'`.
**Non.** `border: 'none'` en dur sur une carte.

**Tenu par.** `--o-bw` · ADR 0152 · `tests/liseres.test.mjs`

### 22. Les effets valent pour tout le tableau de bord

**La règle.** Les effets nés avec Prisme (survol, verre, filet de lumière des fiches, appui) valent pour tous les thèmes.
La forme et l'écriture, elles, restent propres à chaque thème.

**Pourquoi.** Un geste répond de la même façon partout ; c'est le dessin qui change d'un thème à l'autre.

**Oui.** Une carte qui réagit au survol sous GitHub comme sous Prisme.
**Non.** Un survol réservé à un seul thème.

**Tenu par.** `tests/effets_partout.test.mjs`

### 23. Un décor se fond dans le vrai fond du thème

**La règle.** Un décor (ciel météo, voile, halo) s'efface vers le vrai fond de la page (`--o-bggrad`), jamais vers une
couleur en dur. Une rangée qui défile n'a pas d'ombre rognée.

**Pourquoi.** Un fondu vers le mauvais noir laisse une bande visible sur un thème sur deux.

**Oui.** Un masque qui laisse apparaître le fond de la page.
**Non.** `linear-gradient(transparent, #0b0d12)`.

**Tenu par.** `--o-bggrad` · ADR 0059 · `tests/accueil_ciel_fondu.test.mjs`

### 24. Jamais deux pastilles de la même couleur

**La règle.** Dans un choix de couleurs, deux pastilles n'ont jamais la même couleur. Une option qui ferait doublon avec la
couleur du thème s'en va.

**Pourquoi.** Deux pastilles identiques donnent l'impression d'un choix qui ne fait rien.

**Oui.** Les couleurs d'accent, chacune différente de celle du thème.
**Non.** Une pastille « Bleu » à côté du bleu du thème.

**Tenu par.** ADR 0051

---

## 5. L'Accueil

### 25. L'Accueil ne garde que l'essentiel

**La règle.** L'Accueil ne montre que ce qui sert au quotidien. L'alarme y est une tuile de la bannière qui mène à la
vue Sécurité, pas un grand panneau.

**Pourquoi.** L'Accueil est la page qu'on regarde dix fois par jour : chaque bloc doit mériter sa place.

**Oui.** Une tuile « Alarme · désarmée » qui ouvre Sécurité.
**Non.** Le clavier de l'alarme en entier sur l'Accueil.

**Tenu par.** ADR 0035

### 26. « En ce moment » ne montre que des événements

**La règle.** « En ce moment » montre ce qui se passe : une lecture, un robot qui tourne, un lave-vaisselle, le
chauffage, un volet qui bouge. Jamais les prises ni les interrupteurs.

**Pourquoi.** Une prise allumée n'est pas un événement ; vingt lignes de prises noient ce qui compte.

**Oui.** « Robot aspirateur · en cours, 12 min ».
**Non.** « Prise du bureau · allumée ».

**Tenu par.** ADR 0035

### 27. « À surveiller » est sur le côté, et rare

**La règle.** « À surveiller » vit sur le côté (le rail), pas dans la colonne principale. Un point d'attention doit être
actionnable et rare. Une information de faible valeur (appareils hors ligne, chute d'entités) est du bruit. Un point s'en va avec ce
dont il parle : un appareil désactivé dans Home Assistant n'a plus rien à surveiller.

**Pourquoi.** Ce qui prend de la place pour rien finit par ne plus être lu, même quand c'est important.

**Oui.** « Fenêtre ouverte, chauffage en marche » avec un bouton pour agir.
**Non.** « 3 appareils hors ligne » en permanence au milieu de l'Accueil, ou la pile faible d'un appareil débranché, sous son nom technique.

**Tenu par.** ADR 0025, 0028, 0423 · `tests/pile_desactivee_2612.test.mjs`

### 28. Le rail est une colonne qui défile seule

**La règle.** Sur ordinateur et tablette, le rail de l'Accueil est une colonne collante de la hauteur de la fenêtre. Elle
défile seule, avec tous ses widgets dépliés.

**Pourquoi.** Le rail reste à portée sans repousser le contenu principal, et rien ne se replie en lignes illisibles.

**Oui.** Le rail qui défile pendant que les cartes restent en place.
**Non.** Les widgets du rail repliés en lignes compactes, ou qui débordent sous les caméras.

**Tenu par.** ADR 0150 · `tests/rail_defilant.test.mjs`

### 29. Au téléphone : deux pages au doigt, pas d'onglets

**La règle.** Au téléphone, l'Accueil a deux pages (Maison, En ce moment) qu'on fait glisser au doigt, avec deux petits
points pour repère. Jamais une barre d'onglets en boutons. Les boutons d'armement de l'alarme restent des boutons.

**Pourquoi.** Le geste naturel d'un téléphone, et toute la hauteur pour le contenu.

**Oui.** Un glissement vers la gauche, le second point s'allume.
**Non.** Deux boutons « Maison | En ce moment » en haut de l'écran.

**Tenu par.** ADR 0025

---

## 6. Les écrans et les profils

### 30. La disposition est propre à chaque type d'écran

**La règle.** L'ordre, la largeur et la taille des cartes sont propres à chaque type d'écran : ordinateur, tablette,
téléphone. Seul le contenu (ajouter, modifier, retirer une carte ou une entité) se synchronise.

**Pourquoi.** Ce qui est bien rangé sur un écran de 27 pouces ne l'est pas sur un téléphone.

**Oui.** Une carte déplacée sur la tablette ne bouge pas sur le téléphone ; une carte ajoutée apparaît partout.
**Non.** Un rangement fait au téléphone qui chamboule l'ordinateur.

**Tenu par.** ADR 0052 · `tests/disposition.test.mjs`

### 31. L'interface est propre à chaque profil

**La règle.** Les favoris, les sections et widgets de l'Accueil et le rangement appartiennent à chaque profil, Admin
compris. Un geste de l'Admin ne se recopie pas chez les autres. Seules les cartes d'une vue restent partagées.

**Pourquoi.** « L'interface est propre à chacun » : chacun range sa maison comme il la vit.

**Oui.** L'Admin retire un widget de son Accueil ; les autres profils le gardent.
**Non.** Un favori ajouté par l'Admin qui apparaît chez tout le monde.

**Tenu par.** ADR 0223, 0323 · `tests/reglages_par_profil.test.mjs`

### 32. Ranger ses cartes n'est pas un privilège d'administrateur

**La règle.** Tout profil peut ranger ses cartes. Les droits séparent ce qu'une erreur coûte, pas ce qui est commun ou
personnel.

**Pourquoi.** Déplacer une carte ne casse rien ; le refuser n'apprend rien à personne.

**Oui.** Un profil sans droit d'administration déplace et redimensionne ses cartes.
**Non.** Le mode édition caché à tous les profils sauf l'Admin.

**Tenu par.** ADR 0125

### 33. Un geste vaut partout, à la souris comme au doigt

**La règle.** Un geste ou une fonction s'applique partout où il a du sens (toutes les vues, toutes les grilles) et sur
tous les écrans (ordinateur à la souris, téléphone au doigt). Un essai partiel ne se livre pas comme fini.

**Pourquoi.** Un geste qui marche dans une vue et pas dans sa voisine passe pour une panne.

**Oui.** Glisser une carte marche à la souris et au doigt, dans toutes les vues.
**Non.** Le glisser-déposer à la souris seulement, « le doigt viendra plus tard ».

**Tenu par.** cette page.

### 34. Au téléphone, pas une carte par rangée quand trois tiennent

**La règle.** Au téléphone, un choix de cartes ou de vignettes se met par trois (par deux sous 350 px), jamais une par
rangée quand trois tiennent.

**Pourquoi.** Une colonne de grandes vignettes oblige à faire défiler pour comparer.

**Oui.** Les thèmes de Paramètres › Apparence par trois dans une fenêtre étroite ; les quatre premiers par deux au téléphone, les autres en boutons.
**Non.** Tous les thèmes l'un sous l'autre.

**Tenu par.** ADR 0051

### 35. Le bouton de l'assistant est un micro

**La règle.** Le bouton de l'assistant est un micro :
- dans l'en-tête, un rond gris comme ses voisins ;
- au milieu de la barre du bas, un carré arrondi rose → violet, pris dans les jetons.

Aux deux endroits, il dicte.

**Pourquoi.** On parle à l'assistant : le micro le dit avant toute explication.

**Oui.** Un appui sur le micro de la barre du bas : la dictée démarre.
**Non.** Une bulle de discussion, ou un micro qui ouvre seulement une fenêtre de texte.

**Tenu par.** ADR 0053

---

## 7. Le comportement

### 36. Ce qui se passe plus tard vit dans Home Assistant

**La règle.** Tout ce qui doit se produire plus tard (minuteur, planning, extinction) est tenu par le composant
Home Assistant, jamais par l'onglet du navigateur. L'écran montre un décompte à la seconde.

**Pourquoi.** Un onglet se ferme, un téléphone se met en veille : le minuteur, lui, doit tenir.

**Oui.** « Extinction dans 4 min 12 s », et la lampe s'éteint même si l'onglet est fermé.
**Non.** Un `setTimeout` dans le navigateur.

**Tenu par.** ADR 0064, 0066 · `tests/decompte_minuteur.test.mjs`

### 37. Un état optimiste expire

**La règle.** Quand l'écran montre un état avant que Home Assistant l'ait confirmé, cet état passe par `useOptimiste` et
expire. Home Assistant fait autorité. « Fermé » ne se décide pas sur un zéro pile : le seuil est réglable.

**Pourquoi.** Une carte qui garde un état que la maison n'a pas pris ment, et longtemps.

**Oui.** `const [ov, setOv] = useOptimiste(etat)` : sans confirmation, l'avance expire et la carte revient à l'état
réel.
**Non.** Un `useState` qui affiche « allumée » pour toujours après l'appui.

**Tenu par.** `src/optimiste.js` › `useOptimiste` · ADR 0105 · `tests/optimiste.test.mjs`

### 38. Tout marche sans configurer

**La règle.** Chez quelqu'un d'autre, tout doit marcher sans rien configurer. Une fiche de réglage complète la
découverte, elle ne la remplace jamais. La découverte travaille par famille ou par emplacement, jamais par domaine.

**Pourquoi.** Loggia s'installe chez des gens qui n'ont pas la même maison, ni les mêmes noms.

**Oui.** Un volet trouvé tout seul, qu'on peut ensuite corriger dans sa fiche.
**Non.** Une carte vide « Choisissez vos entités » à la première ouverture.

**Tenu par.** ADR 0164

---

## 8. Les textes et les langues

### 39. Aucun texte en clair dans le JSX

**La règle.** Tout texte affiché passe par `tr()`, et chaque clé existe dans les sept langues.

**Pourquoi.** Un texte en clair reste en français dans l'interface allemande.

**Oui.** `{tr('Fermer la fiche')}`.
**Non.** `<span>Fermer</span>`.

**Tenu par.** `src/i18n.js` › `tr` · ADR 0146 · `tests/tout_tr_traduit.test.mjs`

### 40. Le français vouvoie, les autres langues tutoient

**La règle.** Le français vouvoie. L'allemand, l'espagnol, l'italien et le néerlandais tutoient partout, comme
l'interface de Home Assistant. On ne passe jamais une langue au vouvoiement parce que le français vouvoie.

**Pourquoi.** On lit Loggia à côté de Home Assistant : le même registre, sinon tout sonne faux.

**Oui.** « Choisissez une pièce » ; « Wähle einen Raum ».
**Non.** « Wählen Sie einen Raum ».

**Tenu par.** `tests/langues_registre_de.test.mjs` · `tests/langues_registre_it_nl.test.mjs`

### 41. Les textes polonais existants ne se réécrivent pas

**La règle.** Une valeur polonaise existante ne se réécrit jamais : elle vient d'un contributeur polonais. On peut ajouter
des clés neuves. Si un mot est long, c'est la mise en page qui s'adapte, pas le mot.

**Pourquoi.** Une traduction relue par quelqu'un dont c'est la langue vaut mieux qu'une correction faite de loin.

**Oui.** Une puce qui passe sur deux lignes pour un mot polonais long.
**Non.** Un mot polonais raccourci pour tenir dans la puce.

**Tenu par.** ADR 0141 · `tests/polonais_seba882.test.mjs`

### 42. Un texte de vitrine dit ce que Loggia fait vraiment

**La règle.** Un texte de vitrine (README, bandeau, notes de version, présentation) décrit ce que Loggia fait vraiment,
sur un ton personnel et calme, à la première personne. Pas de slogan, rien de repris tel quel d'ailleurs.

**Pourquoi.** Loggia est fait par un particulier pour sa maison, puis partagé. Une promesse en trop déçoit.

**Oui.** « Je l'ai fait pour ma maison, puis je l'ai adapté pour le partager. »
**Non.** « La solution domotique ultime. »

**Tenu par.** cette page.

---

## 9. Les maquettes

### 43. Une maquette se reprend à la lettre, format par format

**La règle.** Une maquette se reprend à la lettre, pour chaque format qu'elle montre : ordinateur, tablette, téléphone.
On ne garde pas l'existant à sa place. Seul le gabarit des cartes passe avant elle (voir l'ordre de priorité).

**Pourquoi.** Une maquette est une décision déjà prise. La réinterpréter, c'est la défaire.

**Oui.** La maquette téléphone montre deux colonnes : le téléphone a deux colonnes.
**Non.** « J'ai gardé une colonne au téléphone, c'était déjà comme ça. »

**Tenu par.** cette page.

### 44. Une couleur de maquette s'applique en entier

**La règle.** Quand une maquette colore une carte, toute la couleur s'applique : le lavis, l'icône et le repère.

**Pourquoi.** Une couleur réduite « par prudence » ne ressemble plus à la maquette.

**Oui.** La carte de la maquette en ambre : le fond lavé d'ambre, l'icône ambre, le repère ambre.
**Non.** Seule l'icône en ambre, sur un fond neutre.

**Tenu par.** cette page.

### 45. Ce qu'une capture montre s'applique tel quel

**La règle.** Les valeurs, les seuils et l'ordre des couleurs écrits sur une capture s'appliquent tels quels. On ne
redemande pas ce qui est écrit dessus.

**Pourquoi.** « Les valeurs sont inscrites sur les photos » : redemander fait perdre du temps à celui qui les a écrites.

**Oui.** La capture montre une jauge verte jusqu'à 800, orange jusqu'à 1 200 : la jauge fait cela.
**Non.** « Quels seuils voulez-vous pour la jauge ? »

**Tenu par.** cette page.

---

## 10. Les appareils

### 46. Une commande n'apparaît que si l'entité la publie

**La règle.** Une fiche ne montre une commande, un mode, une vitesse, une mesure ou un onglet que si l'appareil le publie
vraiment dans Home Assistant : le bit de son `supported_features`, sa liste (`preset_modes`, `percentage_step`), ou une
entité sœur reconnue à sa clé de traduction, disponible. Ce qu'il ne publie pas n'apparaît pas — ni case vide, ni bouton
grisé — et les phrases ne parlent pas de ce qu'il n'a pas.

**Pourquoi.** « Les commandes doivent correspondre à l'entité : l'écran, moi je l'ai, mais pas tout le monde. » Une commande
qu'un appareil n'a pas trompe et ne fait rien.

**Oui.** Un purificateur sans écran ni verrou : Marche/Arrêt et Minuterie seulement ; sans mode nuit, pas de pilule Nuit ni
de plage « Nuit » au planning ; sans crans, aucun « vitesse moyenne » dans le bandeau. « Choisir l'espèce » d'une plante
seulement si l'intégration Open Plantbook publie ses actions.
**Non.** Un bouton Écran grisé « parce que d'autres en ont un », ou cinq pilules dont deux ne font rien.

**Tenu par.** `src/purificateur.js` › `vuePurificateur` · ADR 0387 · `tests/purificateur_commandes.test.mjs` ·
`src/especes.js` › `plantbookDisponible` · ADR 0390 · `tests/plantes_especes.test.mjs`

---

## 11. Le chargement

### 47. Une attente a la forme de ce qui arrive

**La règle.** Tant qu'une page, une vue ou le contenu d'une fiche n'est pas arrivé, des formes grises tiennent sa place, à
la hauteur qu'il prendra, sans texte ni chiffre. Elles n'apparaissent qu'après un court délai, pulsent en opacité
seulement, restent immobiles sous « réduire les animations » et « Animations réduites », et disparaissent dès que le
contenu est là. Au démarrage, le squelette de la page ne part qu'une fois le premier écran entier, d'un bloc, et au plus
4 s après le début du chargement, sur un appareil rapide comme sur un lent ; le ciel, « Pendant votre absence » et la
rangée des Scénarios partent avec lui, attendus 1,5 s au plus. Une feuille chargée tout entière à la demande et les
surcouches (assistant, code, accueil des nouveaux) n'en ont pas : un cadre provisoire rejouerait leur ouverture une seconde fois.

**Pourquoi.** Sur une tablette murale ou un téléphone lent, une vue met plusieurs secondes à arriver : un écran vide fait
croire que rien ne se passe, et un chiffre inventé le temps du chargement trompe (ADR 0394). Un écran qui se remplit
ensuite sous les yeux, carte après carte, fait justement ce que le squelette devait éviter.

**Oui.** `<Suspense fallback={<SqueletteFiche hauteur={260} />}>` dans une feuille ; `<SqueletteVue />` sous l'en-tête d'une
vue ; le squelette de l'Accueil dans `index.html`, avant que Loggia démarre.
**Non.** `fallback={null}` ou une `<div>` vide de 260 px sous l'en-tête d'une fiche ; une tuile « 0 W » le temps que la
mesure arrive ; le squelette de la page qui part au premier dessin de la barre latérale, puis les cartes une à une.

**Tenu par.** `src/squelettes.jsx` › `SqueletteFiche` · `src/squelettes.jsx` › `SqueletteVue` ·
`src/premierecran.js` › `tenir` · ADR 0394, 0396 · `tests/squelettes_1012.test.mjs` · `tests/premierecran_2112.test.mjs`

---

## 12. La réactivité

### 48. Ce qu'on touche répond d'abord

**La règle.** Une frappe, un appui ou un choix de menu se voit tout de suite ; ce qu'il entraîne de lourd suit dès que
l'appareil est libre. Une liste qui se refait à chaque lettre suit la valeur différée, jamais un délai fixe. Une longue
grille montre son premier écran de cartes, puis la suite par tranches — toute d'un coup en édition, où l'on range. Un
petit dessin sans état (icône, glyphe, pastille) ne se redessine que si ses props changent ; jamais `memo` sur ce qui lit
la langue ou un réglage au rendu, qu'un changement de langue doit pouvoir redessiner.

**Pourquoi.** Sur un téléphone lent, la frappe traînait derrière les doigts et l'ouverture d'Objets gelait l'écran plus
de cinq secondes : une réponse qui tarde fait appuyer deux fois.

**Oui.** `const qVue = useDeferredValue(q)` dans la recherche ; `visibles.slice(0, nMontrees)` dans Objets ;
`export const Fi = memo(function Fi(…), memesProps)`.
**Non.** Un `setTimeout` de 200 ms sur chaque lettre, qui ralentit aussi un ordinateur rapide ; `memo` sur `Num`, qui
lit le séparateur décimal de la langue.

**Tenu par.** `src/partranches.js` › `useParTranches` · `src/memes.js` › `memesProps` · `src/chrome/entete.jsx` ›
`SearchSheet` · ADR 0397 · `tests/reactivite_1012.test.mjs`

### 49. Un geste groupé se voit comme un geste sur une carte

**La règle.** Un geste qui commande plusieurs appareils d'un coup — la tuile d'une pièce, « Tout éteindre », une action
du moment, « Avant de partir » — se montre tout de suite par l'avance des cartes : celle des lumières, la course des
volets, chaque volet recevant l'ordre qu'il accepte. Après une commande qui aboutit, l'écran relit l'état sans attendre
le relevé suivant. L'avance expire si la maison ne confirme pas (règle 37).

**Pourquoi.** Sur un appareil lent, la tuile restait jusqu'à deux secondes sur l'ancien état après l'appui, et le
bouton des volets attendait que Home Assistant dise `closing` — chez certains, jamais : on appuyait une seconde fois.

**Oui.** `avancerSiParti(commanderService(…), ids, on, S)` sur la tuile ; `bougerVolets(hass, ids, monter)`.
**Non.** `commanderService(hass, volets, 'cover', 'close_cover', …)` d'un bloc, sans course : rien ne bouge à l'écran.

**Tenu par.** `src/cartes/volet.jsx` › `bougerVolets` · `src/relecture.js` › `commandeEnvoyee` · ADR 0398 ·
`tests/commandes_1012.test.mjs`

### 50. Hors de l'écran, rien ne tourne

**La règle.** Une caméra sortie de l'écran s'arrête : la vignette aussitôt, le direct après la grâce de la veille, pour
qu'un défilement rapide ne coupe rien. Une image loin de l'écran (pochette, photo de plante, logo d'une liste) ne se
charge qu'en y arrivant ; une image visible dès l'ouverture se charge tout de suite. Toute image se décode hors du fil
principal.

**Pourquoi.** Au téléphone, une caméra plus bas dans la page gardait son direct ouvert sans que personne la voie, et les
pochettes se téléchargeaient loin de l'écran, au détriment de ce qu'on regarde.

**Oui.** `const regardee = useRegard(GRACE_DIRECT) && vueDirect` ; `<img loading="lazy" decoding="async">` sur une
pochette.
**Non.** `loading="lazy"` sur la photo de l'écran de veille, qui doit être prête pour le fondu.

**Tenu par.** `useALEcran` (le lecteur de caméra) · ADR 0398 · `tests/cameras_ecran_1012.test.mjs` ·
`tests/commandes_1012.test.mjs`

## 13. Les messages

### 51. Un échec reste jusqu'à un appui, et dit qui a échoué

**La règle.** Le bandeau d'un refus de Home Assistant ne part pas seul : il reste jusqu'à un appui sur sa croix. Il nomme
l'appareil quand l'appel le connaît, compte les appareils d'un geste groupé, et propose « Réessayer » quand le geste peut
se rejouer. Le détail technique va à la console, jamais à l'écran.

**Pourquoi.** Un refus qui disparaissait en quelques secondes passait inaperçu ; et « Home Assistant a refusé » sans nom
laissait chercher lequel des appareils n'avait pas suivi.

**Oui.** `tr('{nom} : Home Assistant a refusé ou n’a pas répondu.', { nom })`, avec la croix et « Réessayer ».
**Non.** `setTimeout(() => setToast(null), 4000)` ; `String(e.message)` dans le bandeau.

**Tenu par.** `src/chrome/bandeauannuler.jsx` › `BandeauRefus` · ADR 0399 · `tests/audit_1012.test.mjs` ·
`tests/commandes_1012.test.mjs`

### 52. Une confirmation garde son verbe

**La règle.** Un bouton qui demande un second appui dit, armé, ce que ce second appui va faire : son propre libellé suivi
de « ? » (« Supprimer ? », « Ouvrir le portail ? »).

**Pourquoi.** « Confirmer ? » ne disait plus quoi : sur une feuille à plusieurs boutons rouges, on ne savait pas lequel on
venait d'armer.

**Oui.** `tr('{action} ?', { action: libelle })`.
**Non.** `tr('Confirmer ?')`.

**Tenu par.** `src/fichecommune.jsx` › `BoutonConfirme` · ADR 0399 · `tests/audit_1211_lot3bis_profil.test.mjs`

### 53. L'unité tient à son nombre

**La règle.** Entre un nombre et son unité (« % », « °C », « W », « kWh »), une espace insécable, jusque dans les clés de
traduction (`\u00A0`). Un nom de commande est une phrase entière à traduire, jamais un verbe collé au nom d'un appareil.

**Pourquoi.** Une fin de ligne coupait « 45 » de son « % », et « Fermer » + nom ne se traduit pas dans les langues qui
mettent le verbe à la fin.

**Oui.** `fmtPourcent(v)` ; `tr('Ouvert à {n}\u00A0%', { n })` ; `tr('Fermer {nom}', { nom })`.
**Non.** `Math.round(v) + '%'` ; `tr('Fermer') + ' ' + nom`.

**Tenu par.** `src/format.js` › `fmtPourcent` · ADR 0399 · `tests/tout_tr_traduit.test.mjs` ·
`tests/lot16_watts_partout.test.mjs`

## 14. Ce que le système demande

### 54. Le réglage du système a le dernier mot

**La règle.** Quand l'appareil demande un contraste renforcé, des couleurs forcées ou moins de transparence, Loggia suit,
pour tous les thèmes et sans JavaScript : filets plus marqués et gris secondaires ramenés au second texte, choisi et focus
marqués aux couleurs du système, plus aucun flou derrière les cartes. Ces règles ne font que foncer ou simplifier : elles
ne repassent jamais sous ce que la garde de contraste a tenu.

**Pourquoi.** Le contraste élevé de Windows effaçait le choisi d'une puce (qui ne se distinguait que par son fond), et
rien ne répondait à « contraste renforcé » ni à « réduire la transparence ».

**Oui.** Dans `src/index.css`, un filet tiré de l'encre du thème : `--o-bd1: color-mix(in srgb, var(--o-text) 46%,
transparent)` ; un choisi marqué `outline: 2px solid Highlight`.
**Non.** Une couleur en dur dans ces blocs ; un réglage du système ignoré parce que le thème est en verre.

**Tenu par.** `--o-bd1` · `--o-text3` · ADR 0400 · `tests/fenetre_et_systeme.test.mjs`

## 15. Le repos des appareils

### 55. Hors ligne n'est pas une panne

**La règle.** Un appareil qui s'éteint ou s'endort de lui-même (une imprimante, une tablette, un écran) se dit « Hors ligne
depuis 14:20 », en gris : jamais en rouge, jamais en point d'attention. Il garde ses dernières valeurs connues, lues dans son
historique, sans couleur d'alerte. Le rouge reste à ce qui demande d'agir : un bourrage, une encre vide, un appareil arrêté.

**Pourquoi.** Une imprimante passe la plupart de son temps éteinte. La dire en panne chaque soir apprend à ignorer le rouge — et
le jour d'un vrai défaut, plus personne ne le voit.

**Oui.** La carte de l'imprimante éteinte : la plaque grise, « Hors ligne depuis 14:20 », ses jauges en gris au dernier niveau
connu ; aucun point « Encre presque vide » tant qu'elle dort.
**Non.** « Indisponible » en rouge sur la carte, la classe `o-panne`, ou une alerte tirée d'un niveau lu avant qu'elle s'éteigne.

**Tenu par.** `src/reservesvue.js` › `vueImprimante` · ADR 0405 · `tests/lotc_appareils.test.mjs`

## 16. Les secrets

### 56. Un secret reste là où il est gardé

**La règle.** Un mot de passe que Loggia doit pouvoir montrer (le Wi-Fi des invités) est gardé par le serveur, et lui seul. Tout
compte apprend qu'il existe (son nom, sa sécurité) ; seul un administrateur le lit, à la demande, quand il ouvre la feuille qui
le montre. Il est masqué d'abord, se recache seul au bout de trente secondes, et n'est écrit ni dans le stockage du navigateur,
ni dans un journal, ni dans une adresse, ni dans un message d'erreur. Un refus dit le champ en cause, jamais la valeur.

**Pourquoi.** Un secret copié dans le navigateur d'une tablette murale y reste pour tous ceux qui passent devant, et un message
d'erreur qui le reprend l'envoie dans les journaux. Une valeur qui n'est qu'en mémoire le temps d'une feuille disparaît avec elle.

**Oui.** La feuille du Wi-Fi des invités : le code à scanner d'abord, le mot de passe masqué dessous, un œil pour le voir, un
bouton pour le copier ; fermée, il n'existe plus nulle part côté écran.
**Non.** Garder le mot de passe dans les réglages partagés, le renvoyer dans la réponse d'une écriture, ou le citer dans une erreur.

**Tenu par.** `src/feuillewifi.jsx` › `FeuilleWifi` · ADR 0408 · `tests/lotf_ecrans.test.mjs`

## 17. Les alertes de confort

### 57. Une alerte naît d'une durée, ne se répète pas, et tient dans une seule notification

**La règle.** Une alerte de confort (le froid, l'humidité, le CO₂, les particules, le bruit) ne naît que si la mesure tient au-delà de son
seuil pendant un délai ; elle ne se redit jamais parce que le temps passe, seulement quand la mesure s'aggrave d'un pas ; elle ne finit
qu'après un retour de marge. Ce qui dure tient dans UNE notification, qui se remplace et s'efface quand tout est revenu. Chaque famille
est éteinte tant que la personne ne l'a pas allumée, et seul un danger (le gel) sonne seul.

**Pourquoi.** Une alerte répétée à cadence fixe s'apprend par cœur et ne se lit plus ; trois alertes qui arrivent ensemble font trois
téléphones qui sonnent. Un seuil franchi une minute ne dit rien ; une pièce qui oscille autour du sien ne doit pas rouvrir l'alerte.

**Oui.** « À surveiller : Chambre : froid, 14 °C », une seule fois, avec « Reporter 4 h » et « Compris » ; la liste se corrige sans bruit
quand l'humidité redescend, puis disparaît.
**Non.** Un « rappel » toutes les dix minutes, une notification par pièce, une famille allumée d'office, ou un « tout va bien » quand tout est revenu.

**Tenu par.** `src/views/confortepisodes.jsx` › `ConfortReglages` · ADR 0413 · `tests/lotk_confort.test.mjs`

## 18. La confiance

### 58. Un geste dit ce qu'il n'a pas fait

**La règle.** Un bouton qui a l'air actif répond toujours : il agit, ou il dit pourquoi il n'agit pas. Un geste groupé nomme ce qu'il a
laissé de côté, et « Annuler » nomme ce qu'il ne défait pas, avec le bouton qui le ferait. La phrase se lit en entier, sur deux lignes
s'il le faut.

**Pourquoi.** Une lampe restée allumée après « Lumières éteintes », une alarme restée armée après « Annulé » : on cesse de croire l'écran,
et l'on va vérifier à la main.

**Oui.** « Lumières éteintes, sauf 1 veilleuse » ; « Annulé · l'alarme reste armée · la serrure reste verrouillée », avec « Désarmer » ;
« Fenêtre ouverte : il reprendra à la fermeture ».
**Non.** Un « + » qui ne fait rien sans rien dire, ou « Lumières éteintes, sauf 1 veilleu… ».

**Tenu par.** `src/chrome/bandeauannuler.jsx` › `BandeauAnnuler` · `src/lumieres.js` › `phraseEteintes` · `src/resteannuler.js` ›
`restesDe` · ADR 0417, 0441 · `tests/confiance_2412.test.mjs`

### 59. Ce qui réveille tout le monde se confirme

**La règle.** Déclencher une sirène demande un second appui dans les six secondes, partout où elle se commande : la carte pose la question à
la place de son état. Un essai aussi : le bouton « Test sonore » garde son libellé et pose la question. L'arrêter est immédiat.

**Pourquoi.** Un doigt posé par erreur sur une tablette murale ne doit pas réveiller la maison. Quand elle sonne, chaque appui de trop compte.

**Oui.** « Déclencher la sirène ? » sous le nom, puis le second appui.
**Non.** Une fenêtre de confirmation au milieu de l'écran, ou une confirmation pour l'éteindre.

**Tenu par.** `src/confirmersirene.js` › `useQuestionSirene` · ADR 0417, 0441 · `tests/confiance_2412.test.mjs`

### 60. Retour défait une chose à la fois

**La règle.** Le bouton Retour du téléphone ferme ce qui est ouvert, puis revient à la page précédente, puis seulement sort. Ce qui
s'ouvre par-dessus la page s'y déclare, et aussi ce qui change son mode : l'édition, une section des Paramètres. Une page ouverte depuis le menu commence en haut ; par Retour, elle reprend la hauteur où on l'a laissée.

**Pourquoi.** C'est le geste le plus appris d'un téléphone. S'il quitte l'application, on perd sa place et l'on n'ose plus s'en servir.

**Oui.** Une nouvelle feuille passe par `BottomSheet`, ou appelle `useCoucheRetour`.
**Non.** Un panneau qui couvre l'écran et que Retour ignore.

**Tenu par.** `src/ui.jsx` › `useCoucheRetour` · `src/retour.js` › `creerRetour` · ADR 0417, 0441 · `tests/retour_2412.test.mjs`

### 61. Une panne se dit, et n'offre que le bouton qui marche

**La règle.** Quand Loggia ne peut pas démarrer, l'écran dit ce qui se passe, réessaie tout seul et garde un bouton. Quand un fichier manque
en cours d'usage, un seul bouton : « Recharger ».

**Pourquoi.** Un écran noir sans un mot fait croire que tout est cassé. Un bouton qui ne peut pas marcher fait croire que rien ne marchera.

**Oui.** « Loggia n'a pas pu démarrer. Un fichier n'est pas arrivé de Home Assistant. Nouvel essai dans 8 s. »
**Non.** « Réessayer » à côté de « Recharger » quand seul le second peut réussir.

**Tenu par.** `src/ui.jsx` › `Barriere` · ADR 0417 · `tests/demarrage_rate_2412.test.mjs`

### 62. On cherche avec ses mots, pas avec les nôtres

**La règle.** La recherche trouve un appareil par son nom, par sa pièce et par le mot courant de sa famille, dans la langue de l'écran. Un
nouveau genre d'appareil apporte ses mots. Elle s'ouvre au doigt comme au clavier.

**Pourquoi.** Personne ne se rappelle le nom donné à une ampoule il y a deux ans. On tape « lampe », et « Aucun résultat » fait croire
qu'il n'y en a pas.

**Oui.** « lampe salon » trouve « Plafonnier », dans le salon.
**Non.** Une recherche qui exige le nom exact, ou qui n'existe qu'à la souris.

**Tenu par.** `src/motscourants.js` › `repondeur` · `src/chrome/recherche.jsx` › `appareilsRecherche` · ADR 0418 · `tests/chercher_agir_2412.test.mjs`

### 63. Ce qui parle d'une chose ouvre cette chose

**La règle.** Une ligne qui nomme un appareil ouvre la fiche de cet appareil, pas la page où il se trouve quelque part. « 3 autres » montre
les trois autres. Une ligne sans rien à ouvrir reste du texte, sans chevron.

**Pourquoi.** Arriver sur une page de cent cartes, filtrée sur autre chose, oblige à rechercher ce qu'on venait de lire.

**Oui.** « Pile faible, Détecteur d'entrée » ouvre ce détecteur ; « Sonnette » ouvre la caméra de la porte.
**Non.** Une ligne qui mène à Objets sur le dernier filtre, ou un « 3 autres » qui ne se touche pas.

**Tenu par.** `src/accueil/briques.jsx` › `CarteAttention` · `src/accueil/absence.jsx` › `CarteAbsence` · ADR 0418 · `tests/chercher_agir_2412.test.mjs`

### 64. L'ambre qui remplit n'est pas l'ambre qui écrit

**La règle.** Une jauge, une barre, un point, une courbe prennent l'ambre vif (`vif`). Un texte, une icône prennent l'ambre foncé, celui du
jeton. Sur une étiquette pleine, l'écriture blanche demande l'ambre foncé.

**Pourquoi.** Sur du blanc, l'ambre qui se lit est presque brun. Étalé sur une barre, il fait croire à une autre couleur : le soleil de
l'Énergie était marron.

**Oui.** `background: vif('var(--o-gold)')` pour la barre du solaire, `color: 'var(--o-warn)'` pour « Fenêtre ouverte ».
**Non.** `background: 'var(--o-gold)'`, ou un texte en `rgb(var(--o-warn-rgb))`.

**Tenu par.** `src/ambrevif.js` › `vif` · `src/contraste.js` › `garde` · ADR 0419 · `tests/ambre_vif_2512.test.mjs`

### 65. Le bas d'une carte large dit quelque chose, ou reste vide

**La règle.** Dans cet ordre : l'objet d'un appareil qu'on reconnaît à sa forme ; la barre d'un pourcentage déjà écrit sur la carte ; la
bande du jour. Une seule des trois. Quand il n'y a rien à dire, la carte reste vide. Le nom passe avant l'objet et va à la ligne.

**Pourquoi.** Une moitié de carte vide se remarque, mais un remplissage se lit comme une information. Une bande pleine du matin au soir
n'apprend rien.

**Oui.** Le radiateur : « Aujourd'hui, 4 h 05 », et les deux moments où il a chauffé.
**Non.** Un dessin sur un interrupteur ordinaire, une bande sur un appareil allumé toute la journée, une lecture de l'historique par carte.

**Tenu par.** `src/cartes/pied.jsx` › `PiedCarte` · `src/journeecarte.js` › `bandeDuJour` · ADR 0421 · `tests/cartes_remplies_2512.test.mjs`

### 66. Dans le doute, la carte ordinaire

**La règle.** Une carte dessinée pour un genre d'appareil (une voiture, une litière, une cuve) demande une preuve que lui seul peut donner.
Ce que d'autres appareils publient aussi, une position, une pile, une distance, ne prouve rien. Sans preuve, la carte ordinaire.

**Pourquoi.** Une carte ordinaire dit moins. Une carte qui se trompe de chose fait douter de toutes les autres.

**Oui.** Un collier GPS a la carte d'un traceur : sa zone, sa pile, son dernier signal.
**Non.** La photo d'une voiture sur le collier du chien, et la précision de son GPS lue comme une autonomie.

**Tenu par.** `src/composes.js` › `composesDe` · `src/state.js` › `estTraceur` · ADR 0422 · `tests/collier_2512.test.mjs`

### 67. Un texte se resserre avant de rapetisser

**La règle.** Aucun texte ne descend sous 11 px. Une phrase trop longue rétrécit de 12 à 11 px, puis se resserre d'au plus 0,3 px par lettre,
puis finit en « … ». Un bouton ne cède jamais sa taille à un mot. Un mot trop long dans une langue y reçoit une forme courte (`trCourt`).
Une exception s'écrit dans le test, avec sa raison.

**Pourquoi.** Un téléphone se lit à bout de bras. À 8 px, « Aujourd'hui » n'était plus qu'un trait gris.

**Oui.** « Consigne » en 11 px entre deux boutons de 44 px, en prenant les écarts vides.
**Non.** `clamp(8px, …)` pour faire tenir un mot français, ou un bouton réduit pour lui faire de la place.

**Tenu par.** `src/index.css` › `o-gab-phrase` · ADR 0424, 0441 · `tests/petits_defauts_2612.test.mjs`

### 68. Un appareil, un dessin

**La règle.** Deux appareils différents n'ont pas la même icône. Le dessin vient du nom, puis de ce que l'appareil publie. Un appareil qu'on ne
reconnaît pas garde l'icône générale de son genre ; l'icône choisie par l'utilisateur l'emporte toujours.

**Pourquoi.** L'icône se voit avant le nom. Une même patte pour la litière et le distributeur oblige à lire les deux.

**Oui.** Un bac pour la litière, un verre pour la fontaine, des vagues pour l'arrivée d'eau.
**Non.** Un éclair pour un radiateur, une sirène et un programme de chauffe.

**Tenu par.** `src/electromenager.js` › `iconeElectro` · `src/animauxvue.js` › `vueAnimal` · ADR 0424 · `tests/petits_defauts_2612.test.mjs`

### 69. Un accès se voit avant de se lire

**La règle.** Une serrure, une porte, une fenêtre, un garage et un portail montrent leur état par un objet en 3D. L'objet montre ce que
l'appareil publie, jamais l'ordre qui vient de partir : pendant une manœuvre, il ne se dit ni ouvert ni fermé avant la confirmation.

**Pourquoi.** Un dessin se croit plus vite qu'un mot. Un portail dessiné fermé pendant qu'il se ferme fait partir quelqu'un devant un portail ouvert.

**Oui.** Un pêne qui ne sort qu'à « verrouillée » ; un garage qui attend à 90 % que l'appareil réponde ; rien pour un appareil muet.
**Non.** « 100 % » pour un portail qui ne publie pas sa position ; la porte d'une maison sur la serrure d'une voiture.

**Tenu par.** `src/acces.js` › `trajetAcces` · `src/dessinacces.jsx` · ADR 0425 · `tests/acces_dessines_2612.test.mjs`

### 70. Ne bouge que ce qui travaille

**La règle.** Un mouvement qui dure dit qu'un appareil travaille en ce moment, et il reste petit : la pochette, l'icône, le dessin d'une
manœuvre. Il s'arrête avec le travail, hors de l'écran, sous la veille et avec « Animations réduites ». C'est la carte graphique qui le joue :
il ne change que la place et la transparence, et ne redessine pas la page. Le signal d'un appareil muet et l'icône météo suivent la même règle.

**Pourquoi.** Ce qui bouge attire l'œil. Si tout bouge, plus rien ne se remarque, et une tablette lente ne répond plus aux doigts.

**Oui.** Le disque d'une enceinte en lecture ; le tambour d'un lave-linge en programme ; le garage pendant qu'il s'ouvre.
**Non.** Une fenêtre basculée qui « respire » ; un décor animé derrière les cartes ; une image posée soixante fois par seconde depuis le code.

**Tenu par.** `src/dessinacces.jsx` · `src/horsecran.js` · `src/signalpanne.js` · `src/wxcouches.jsx` · ADR 0425, 0426 et 0427 ·
`tests/acces_dessines_2612.test.mjs` · `tests/signal_et_meteo_2612.test.mjs`

### 71. Ce qui est posé sur le ciel se lit à toute heure

**La règle.** Un texte, une icône ou un bouton posé sur le ciel de l'Accueil prend l'encre du ciel qu'il a derrière lui, pas celle du thème :
blanche avec une ombre sur un ciel sombre, l'encre du thème sur un ciel clair. Un bouton y garde un fond à lui, foncé sous des lettres
blanches : un blanc transparent éclaircit l'horizon au lieu d'aider. Rien ne se pose derrière un texte pour l'aider, ni bande ni voile : sur un
ciel de pluie, sa forme se voit ; l'ombre des lettres suffit, posée sur le bouton lui-même. Une ombre de lettres ne se coupe jamais. Tout nouvel élément du bandeau
ou de l'en-tête se vérifie le matin (le soleil se lève derrière le nom), à midi, au coucher, la nuit et sous l'orage, en clair et en sombre.

**Pourquoi.** Le thème ne change pas quand la nuit tombe, le ciel si. Une encre grise faite pour un fond noir disparaît sur un ciel bleu.

**Oui.** L'heure de l'en-tête en blanc sur un ciel de jour, en thème sombre.
**Non.** « Fermer les volets » en encre sombre sur un ciel de nuit, en thème clair ; un rectangle gris autour du nom, là où son ombre s'arrête ;
une barre sombre derrière les chiffres, sous la pluie.

**Tenu par.** `src/index.css` › `o-ciel-sombre` · ADR 0429, 0430, 0431, 0447 et 0451 · `tests/ciel_volume.test.mjs` ·
`tests/quatre_defauts_3112.test.mjs` · `tests/sans_bande_0101.test.mjs`

### 72. En édition, rien ne part

**La règle.** Le mode édition range et règle. Toucher une carte y ouvre sa fiche, ou ne fait rien ; jamais un scénario, une ambiance ou un
appareil ne se commande depuis ce mode. Ce qu'un compte n'a pas le droit de modifier n'y montre pas de bouton. Le geste que le bandeau
annonce — glisser une carte, la ranger aux flèches — marche dans toutes les vues qui le montrent.

**Pourquoi.** On touche une carte pour la modifier, et la maison s'éteint. Un bouton qui refuse après coup fait remplir une fiche pour rien.

**Oui.** « Modifier Je pars » au toucher de la carte ; les ambiances lumineuses grisées pendant qu'on range ; les flèches pour tout le monde.
**Non.** Une carte qui lance son scénario pendant qu'on la déplace ; « Ajouter un scénario » montré à un compte que le serveur refuse.

**Tenu par.** `src/app/scenarios.jsx` › `CarteScenario` · `src/vues/scenarios.jsx` · ADR 0430 · `tests/audit_suite_2712.test.mjs`

### 73. Ce qu'on a saisi ne se perd pas d'un geste à côté

**La règle.** Une fiche où l'on a écrit quelque chose demande avant de se fermer, quel que soit le geste : à côté, Échap, la poignée, la croix ou
Retour. Le bouton bleu, le premier, garde la saisie ; celui qui l'abandonne passe dessous, en rouge. Une fiche intacte, ou revenue à son point
de départ, se ferme sans rien demander ; enregistrer non plus ne demande rien. Un formulaire ouvert sur place suit la même règle : ouvrir un
autre article demande d'abord, puis montre les champs de celui-ci. Un bouton « Enregistrer » grisé dit en dessous ce qui lui manque.

**Pourquoi.** Sur un téléphone, le voile est à un doigt de la fiche. Dix réglages perdus d'un toucher ne se refont pas de bon cœur.

**Oui.** « Abandonner ce scénario ? » avec « Continuer la saisie » en premier ; « Ajoutez au moins une action. » sous le bouton grisé.
**Non.** Demander confirmation pour une fiche qu'on n'a fait que lire, ou pour une phrase à dire ; un champ ajouté à une fiche sans le déclarer
(`<Saisie v={…} />`) ; un bouton grisé sans un mot.

**Tenu par.** `src/ui.jsx` › `Saisie`, `useSaisie`, `BottomSheet` · ADR 0430 et 0432 · `tests/saisies_2712.test.mjs`, `tests/audit_suite_2712.test.mjs`

### 74. Un appui répond tout de suite

**La règle.** Commander un appareil ne redessine que ce qui change. Aucune règle de style ne cherche quelque chose dans toute la page : celui
qui connaît la réponse la porte, par une classe à lui. On n'écrit pas sur la page une valeur qu'elle a déjà. Une nouvelle carte se mesure sur un
appareil lent, pas seulement sur un ordinateur.

**Pourquoi.** Une page de trois mille éléments refaite à chaque appui fait attendre un quart de seconde sur une tablette ancienne. On appuie
une deuxième fois, et la lampe se rallume.

**Oui.** `<main>` porte `o-ciel-sombre` quand le ciel est sombre.
**Non.** `main:has(.o-wx3d-sombre)` ; réécrire la langue de la page à chaque rendu.

**Tenu par.** `src/accueil/dashboard.jsx` › `o-ciel-la` · `src/i18n.js` · ADR 0426 et 0431 · `tests/audit_motion_2712.test.mjs`

### 75. Le geste se voit pendant qu'on le fait

**La règle.** Ce que le doigt déplace le suit, et ce qu'il choisit s'écrit tout de suite : la fiche descend avec lui et son voile s'éclaircit, le
nom de la couleur change sous le curseur. Un geste vif compte autant qu'un geste long. Au lâcher, chaque carte glisse à sa nouvelle place. La
commande, elle, ne part qu'au lâcher. Avec « Animations réduites », tout se range sans glisser.

**Pourquoi.** Un écran qui ne répond qu'à la fin laisse deviner. Des cartes qui changent de place d'un coup obligent à chercher la sienne.

**Oui.** « Vert » qui devient « Bleu » pendant qu'on fait glisser la teinte ; une fiche renvoyée d'un coup de pouce.
**Non.** Une commande envoyée à chaque pixel ; une fiche à moitié remplie qui part d'un geste vif sans rien demander.

**Tenu par.** `src/ui.jsx` › `BottomSheet` · `src/glisser.js` › `glisserAuxPlaces` · `src/fichelumiere.jsx` › `CurseurPeint` · ADR 0431 ·
`tests/audit_motion_2712.test.mjs`

### 76. Un thème se choisit sur ses vraies couleurs

**La règle.** La tuile d'un thème porte son fond, son filet, son écriture et ses pastilles, lus dans sa palette, dans la moitié claire ou foncée
qu'on a sous les yeux. Choisie, elle prend un anneau et une coche ronde, à l'accent du thème appliqué. Cela ne vaut que pour ces tuiles : une
puce choisie reste pleine (règle 17). Le focus du clavier garde son propre contour.

**Pourquoi.** Trois points de couleur sur une carte grise ne disent pas à quoi ressemblera la maison. Et une tuile remplie de bleu pour dire
« choisie » cacherait les couleurs qu'on vient regarder.

**Oui.** « Aube » écrite en brun sur son rose, cerclée quand elle est choisie.
**Non.** Une couleur de thème recopiée dans les réglages ; deux pastilles pareilles côte à côte.

**Tenu par.** `src/views/themestuiles.jsx` › `TuilesMoments` · `src/moments.jsx` · ADR 0440 · `tests/theme_moments_2912.test.mjs`

### 77. Un silence qui s'explique n'est pas une panne

**La règle.** Avant de dire « ne répond plus », Loggia regarde l'appareil entier. Une image coupée à côté d'une autre qui marche, une détection
arrêtée sur une caméra qui filme, une pile sans niveau sur un capteur qui mesure : cela se dit, en neutre, et ne compte pas parmi les pannes. Ce
qui est désactivé ne compte pas non plus parmi ce qui veille. Dans le doute, c'est une panne.

**Pourquoi.** Un avertissement qui se trompe tous les jours ne se lit plus. Et une carte qui dit « rien à signaler » en comptant un détecteur
éteint promet une surveillance qui n'existe pas.

**Oui.** « 4 détecteurs, rien à signaler » avec la puce « 1 détection désactivée ».
**Non.** De l'ambre pour une option qu'on a soi-même coupée ; un détecteur de fumée muet rangé avec les options.

**Tenu par.** `src/groupes.js` › `detectionCoupee` · `src/piles.js` › `sansNiveau` · `src/app/decouverte.jsx` › `ordreCandidats` · ADR 0442 ·
`tests/fausses_pannes_3012.test.mjs`

### 78. Ce que Loggia devine se corrige sur place

**La règle.** Quand Loggia reconnaît un appareil toute seule, la popup de cet appareil permet de dire qu'elle s'est trompée. Un geste suffit, il
s'annule, et le chemin du retour reste dans les Paramètres quand la carte n'est plus là. C'est un réglage de la maison : un administrateur le
fait, tout le monde le voit.

**Pourquoi.** Aucune règle ne reconnaît tout. Sans ce geste, une erreur de Loggia reste sur l'écran pour toujours, avec les alertes qui vont
avec.

**Oui.** « Ce n'est pas une voiture », en bas de la popup d'un vélo électrique ; « C'est une cuve », dans la fiche d'un capteur.
**Non.** Un fichier à modifier dans Home Assistant ; un appareil sorti de sa famille et qu'on ne retrouve plus.

**Tenu par.** `src/pasvoiture.jsx` › `ReglagePasVoiture` · `src/views/pasvoitures.jsx` › `PasVoitures` · `src/cuvefiche.jsx` · ADR 0414 et 0443 ·
`tests/pas_voiture_3012.test.mjs`

### 79. Ce qu'on choisit se touche, ce qu'on affine se déplie

**La règle.** Quand un réglage a quelques bonnes réponses, elles sont devant, et un seul appui suffit : pas d'onglet à ouvrir, pas de curseur à
viser. Le réglage continu reste, replié sous « Réglage fin ». Ce qu'on a touché se voit tout de suite, partout où la valeur s'affiche, et
s'efface si l'appareil ne la prend pas. Une palette ne commande que sur un appui, jamais sur un doigt qui fait défiler la page.

**Pourquoi.** On veut « bleu pâle », pas 212 degrés à 45 %. Un curseur demande de viser, surtout au téléphone.

**Oui.** Le disque de couleurs d'une lampe : dix-huit couleurs et un blanc, les curseurs dessous, repliés.
**Non.** Un onglet « Blancs » et un onglet « Couleurs » ; une roue continue où l'on ne retrouve jamais la même nuance.

**Tenu par.** `src/disquecouleur.jsx` › `DisqueCouleur` · `src/fichelumiere.jsx` · `src/cartes/lumiere.jsx` › `colorer` · ADR 0444 ·
`tests/disque_couleur_3012.test.mjs`

### 80. Un réglage montre sa conséquence avant de partir

**La règle.** Une valeur qu'on ajuste montre, pendant qu'on l'ajuste, ce qu'elle donnera : l'heure de fin d'une durée, à côté de la durée. Rien ne
part avant un appui sur le bouton qui le dit. Sur une forme qu'on tire au doigt, seule la poignée retient le geste ; le reste laisse défiler la
page et répond à un appui franc. On ne passe jamais d'un bout de l'échelle à l'autre par accident.

**Pourquoi.** On ne veut pas « 95 minutes », on veut « avant minuit ». Et un doigt qui fait défiler la page ne doit rien régler.

**Oui.** L'arc d'« Autre durée » : « 55 min », « S’éteint à 22:40 », puis « Démarrer ».
**Non.** Un minuteur qui part pendant qu'on cherche sa durée ; 4 h qui redeviennent 5 min parce que le doigt est allé trop loin.

**Tenu par.** `src/arcduree.jsx` › `ArcDuree` · `src/minuteurlibre.jsx` › `AutreDuree` · ADR 0445 · `tests/arc_duree_3112.test.mjs`

### 81. Agrandir, c'est montrer plus grand

**La règle.** Un bouton qui agrandit montre la chose elle-même, plus grande, et rien d'autre. Sur un ordinateur ou une tablette, elle prend la
place de la fenêtre ; sur un téléphone, tout l'écran. Rien n'est rogné et rien ne recommence : l'image en cours continue. Les réglages sont à un
appui de là, et seulement s'il y en a. Quand il n'y a rien à agrandir, le signe ⤢ disparaît.

**Pourquoi.** On touche une caméra pour mieux voir qui est à la porte, pas pour lire ses options.

**Oui.** Un appui sur une caméra la montre en grand ; au téléphone, l'image se couche pour remplir l'écran, comme une vidéo.
**Non.** Un ⤢ qui ouvre une popup où l'image a la même taille ; quelques secondes de noir le temps d'une nouvelle connexion.

**Tenu par.** `src/camflux.jsx` › `CamFlux` · `src/camgrand.jsx` › `CamGrand` · ADR 0449 · `tests/camera_en_grand_0101.test.mjs`
