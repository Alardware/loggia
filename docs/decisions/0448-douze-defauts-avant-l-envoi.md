# 0448 — Douze défauts corrigés avant la version 3.107.0

*1er janvier 2027 — appliqué (v3.107.0)*

*Précise les ADR [0442](0442-un-silence-n-est-pas-toujours-une-panne.md), [0443](0443-ce-n-est-pas-une-voiture.md),
[0444](0444-le-disque-de-couleurs-d-une-lampe.md), [0445](0445-l-arc-d-une-duree.md) et [0447](0447-lisible-au-lever-du-soleil.md).*

## Le problème

Une relecture de tout ce qui attendait la version 3.107.0 a trouvé douze défauts. Aucun ne casse Loggia ; tous font dire ou faire à l'écran
autre chose que la vérité.

## La décision

**Les lampes**

- **Une ampoule éclaire sa propre couleur.** Beaucoup d'ampoules ne savent pas faire le bleu, le vert ou le rouge de l'écran : elles donnent
  le leur, et Home Assistant le lit un peu plus loin sur la roue. On touchait « Bleu », Loggia disait « Violet » six secondes plus tard. Ces
  trois couleurs ont un second repère, et une couleur vive peut revenir un peu moins vive.
- **Depuis un blanc, « Teinte » donne une couleur vive.** Home Assistant publie aussi la couleur d'un blanc ; le curseur la prenait pour un
  ton pâle.
- **Un ruban sans mode « température »** éclaire en blanc avec ses deux blancs : leur part dit la température. « Blanc neutre » finissait en
  « Orange pâle ».

**L'arc d'une durée**

- **Un second doigt ne prend rien** pendant que le premier tire. Il figeait la poignée.

**L'Accueil, la sécurité, À propos**

- **Sur tablette, l'heure est à droite.** Les marges du nom, sur un ciel, la ramenaient contre lui.
- **Une caméra ne se dit pas deux fois** : « Kamera Kamera Einfahrt ». Le mot est reconnu dans les sept langues.
- **Un délai d'entrée n'est pas un armement.** Quelqu'un vient d'entrer et il reste quelques secondes pour désarmer : « Délai d'entrée », et
  « Alerte dans 20 s » quand le panneau donne son délai. Un désarmement en cours se dit aussi. Partout : la tuile, la carte, le menu, le journal.
- **« Auto-hébergée »** ne se dit que d'une police servie par Loggia, pas de celle d'un thème suivi de Home Assistant.

**Les appareils**

- **« Ce n'est pas une voiture » retire la notification tout de suite**, même si la batterie ne répond pas à ce moment-là. De même quand on
  coupe une alerte. Une valeur muette ne retient que ce que personne n'a fermé.
- **« C'est une voiture »** ne se montre pas à un compte que le serveur refuserait.
- **Le contact d'une porte n'est pas une détection de caméra.** Muet, il manque, même porté par une caméra qui répond.
- **« Dernier signal » n'est pas une mesure.** Un appareil mort garde la sienne ; elle ne prouve plus que la pile va bien.

## Les conséquences

- Les ampoules des premières générations font un vert presque jaune, et un turquoise presque blanc. L'écran dit alors la couleur qu'elles
  éclairent, pas celle qu'on a touchée.
- Les couleurs des ampoules viennent d'un calcul avec les formules publiques de Home Assistant, pas d'un essai sur une lampe.
- La démo publie maintenant la couleur d'un blanc, comme Home Assistant.
- Home Assistant est à redémarrer pour le rappel des voitures.
- Gardes : `tests/relecture_0101.test.mjs`, `tests/fiche_lumiere.test.mjs`, `tests/python/test_lotc2_appareils.py`.
