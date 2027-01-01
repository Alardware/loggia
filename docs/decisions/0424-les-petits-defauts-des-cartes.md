# 0424 — Les petits défauts des cartes

*26 décembre 2026 — appliqué (v3.105.0) ; points C6, C7, C8 et C10 de l'audit d'usage de la démo du 24/12*

*Amende l'ADR [0202](0202-la-carte-etroite-une-grille-commune.md) (les tailles de la carte étroite) et l'audit du 10/12, H3 (le plancher
de 11 px, qui laissait des exceptions).*

*Complétée par l'ADR [0452](0452-deux-chiffres-ne-se-collent-plus.md) (01/01) : sur une carte large, c'est « 1 400 » qui se tait, sous 260 px de contenu.*

## Le problème

Quatre défauts qui se mesurent, sans rien redessiner :

- **La jauge du CO₂ partait de 850 ppm.** Toute bonne pièce était collée au bord gauche : 538 et 612 ppm tombaient au même point.
- **Le point du direct d'une caméra était rouge et battait**, comme une alerte. « Hors ligne » l'était aussi. Une caméra rendue privée, dans
  une vue personnelle, se lisait « Hors ligne ».
- **Deux appareils différents portaient la même icône** : le lave-linge et le sèche-linge un flacon, la litière et le distributeur une patte,
  l'arrivée d'eau et la fontaine des vagues, un radiateur, une sirène et un programme un éclair.
- **Au téléphone, des textes descendaient à 10,5, 10, 9 et jusqu'à 8 px** : la phrase d'une carte, « Consigne », « Aujourd'hui », les onglets
  du robot.

## La décision

- **La jauge du CO₂ va de 400 à 1 800 ppm**, linéaire. L'air du dehors est au bord, le premier palier (900) au tiers. Les paliers et les
  jugements ne bougent pas. Leurs chiffres se rapprochent : ceux qui se toucheraient se taisent, sur la carte étroite (« 1 150 » et
  « 1 600 ») comme sur une carte large de moins de 220 px de contenu (« 1 600 »).
- **Une caméra : vert qui bat pour « Direct », gris immobile pour « Hors ligne » et « Privé »**, avec un seul composant (`PointCamera`),
  la vue Sécurité, l'Accueil et les vues personnelles compris. Le liseré rouge d'une caméra en panne reste.
- **Un appareil, un dessin** : lave-linge, sèche-linge, lave-vaisselle, four, micro-ondes, hotte, plaque, réfrigérateur, cafetière d'après leur
  nom puis leurs programmes ; un bac pour la litière, un verre pour la fontaine ; une cloche pour une sirène, un calendrier pour un
  programme, un radiateur pour un radiateur. Un appareil non reconnu garde le dessin d'avant ; l'icône choisie par l'utilisateur l'emporte.
- **Aucun texte français sous 11 px dès 360 px d'écran.** Un texte trop long se resserre d'abord, d'au plus 0,3 px par lettre : il prend la
  place de ses 10,5 px d'avant, donc rien de plus ne finit en « … ». Entre − et +, l'étiquette prend les deux écarts de 4 px, que rien
  n'occupait : les boutons gardent leur taille.
- **Une prise protégée, au téléphone, ne montre que son cadenas**, comme sur la carte large. Le mot « Protégée » réduisait les kWh à 10,6 px
  et « Aujourd'hui » à 8. Son nom se lit toujours, et sa bulle le dit.

## Ce qui reste sous 11 px

- Un mot trop long d'une autre langue entre − et + (« Harmonogram », « Programación », « Handmatig »), de 8 à 10 px : plus grand qu'avant.
- Sous 360 px d'écran, les cinq onglets du robot, et la barre du bas dans les langues les plus longues.

## Écarté

- **Une échelle de CO₂ en deux pentes** : 538 et 612 ppm se seraient séparés davantage, mais une jauge dont le pas change ment sur les écarts.
- **Réduire les boutons − et +** pour faire tenir « Consigne » : les boutons restent entiers (décidé le 12/10).
- **Passer la phrase sur deux lignes** : la hauteur de la carte n'en a pas la place.
- **Le portail et la porte de garage** gardent la même icône : leur dessin est le point C9, montré en images avant d'être écrit.

## Les conséquences

- Quatre dessins (four, micro-ondes, hotte, plaque) reviennent dans le fichier chargé au démarrage, puisque le code les cite.
- Rien à régler, aucun redémarrage de Home Assistant.

## Tenu par

`tests/petits_defauts_2612.test.mjs`, `tests/chiffre_carte_etroite.test.mjs`, `tests/carte_mesure_etroite.test.mjs`,
`tests/lot14_animations.test.mjs`.
