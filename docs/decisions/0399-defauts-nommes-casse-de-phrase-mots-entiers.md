# 0399 — Défauts nommés, interface à la casse de phrase, mots entiers, une démo qui dit ce qu'elle est

*11 décembre 2026 — appliqué (v3.103.0) (audit du 10/12, ses coches du 11/12, 31 points)*

## Le problème

L'audit du 10/12 a relevé ce qui restait après l'audit du 08/12 (ADR 0394) : un refus de Home Assistant qui disparaissait
seul au bout de quelques secondes sans dire quel appareil avait refusé ; une confirmation « Confirmer ? » qui ne disait pas
ce que le second appui allait faire ; des étiquettes encore en capitales espacées, sous 11 px, ou animées en largeur ; des
points médians entre des idées qui demandaient une phrase ; des abréviations (« Avert. », « Maint. », « Sam. ») ; un
nombre décollé de son unité en fin de ligne ; des noms de commande faits d'un verbe collé au nom de l'appareil, qui ne se
traduisent pas ; et une démo dont le titre, la langue et l'image de partage ne disaient pas ce qu'elle était. Il a coché
31 points le 11/12.

## La décision

**Défauts.**
- **Le refus reste et se nomme** (H7) : le bandeau d'échec reste jusqu'à un appui sur sa croix ; il nomme l'appareil quand
  l'appel le connaît (« Lampe du salon : Home Assistant a refusé ou n'a pas répondu. »), compte les appareils d'un geste
  groupé, et propose « Réessayer » quand le geste peut se rejouer. Le moteur d'actions pose l'appareil et l'appel à refaire
  sur chaque rejet. 14 px, largeur au contenu, et une pile nommée des trois bandeaux du bas (alerte, nouvelle version,
  annuler, refus) ; le badge de la démo s'efface quand un refus s'affiche.
- **La connexion perdue** (I4) dit que Loggia se reconnecte seul et de quand datent les valeurs ; la découverte
  interrompue a son bouton « Recharger ». L'assistant qui ne répond pas dit quoi faire ; le détail brut part à la console
  (I6). Le code d'un profil trop court se dit en phrase, plus par son code d'erreur.

**Interface.**
- **Casse de phrase** (H1) : plus de capitales espacées dans les étiquettes, les légendes, les intertitres des feuilles et
  des fiches ; l'étiquette commune partout.
- **Tailles** (H3) : 12 px pour un libellé, 11 px au moins pour l'utilitaire (axes, heures, badges). Les repères d'une
  mesure étroite passent de 9,5 à 11 px : ceux qui se toucheraient se taisent, en deux crans selon la largeur de la carte.
- **Mouvement** (H2, H8, H9) : la feuille commune sur la charte du mouvement ; jauges, barres, store du volet et compte à
  rebours de l'alarme glissent en `transform` au lieu d'animer leur largeur ou leur hauteur ; plus de halo autour des
  points ; le point d'un danger bat trois fois puis se fixe.
- **Thème du navigateur** (H6) : `color-scheme` suit le mode clair ou sombre.
- **La confirmation garde son verbe** (I2) : armé, le bouton dit « Supprimer ? », « Ouvrir le portail ? » — une seule clé,
  `{action} ?`.
- **Le pavé du code** (H10) a les icônes du jeu et un nom pour « Effacer » ; les deux champs du code parent ont un libellé
  qui reste (I11) ; l'assistant écrit dans la police du thème, à 12 px, en casse de phrase (H12).

**Mots.**
- **Un point médian, pas plus** (H4) : entre un objet et son état (« Salon · mouvement il y a 5 min ») ; ailleurs, une
  virgule, des parenthèses ou deux-points. Plus de tiret long collé dans le JSX (I12).
- **Des mots entiers** (I9) : « Avertissement », « Maintenant », « Samedi 13 décembre », « moyenne 12 %, pic 40 % » ;
  « Maintenant » prend la largeur de son mot dans la rangée des heures de la météo.
- **L'unité tient à son nombre** (H11) : une espace insécable entre le nombre et « % », « °C », « W », jusque dans les
  clés de traduction.
- **Une commande se nomme par une phrase entière** (I10) : `tr('Fermer {nom}', { nom })`, jamais `tr('Fermer') + ' ' + nom`.
- **La pièce vide** (I3) dit quoi faire dans Home Assistant ; la ligne sous le prénom de l'Accueil (H5) dit « tout est
  éteint » au lieu d'un chiffre nul.

**Site de la démo.**
- Le titre posé au démarrage garde « Home Assistant » (S1) ; la description dit vrai sur la langue (S2) ; une image de
  partage de la vraie démo, en 1200 × 630, et la carte large (S3) ; plus de fausses dates dans le plan du site (S5) ; une
  canonique sur chaque page légale (S6) ; une page 404 de Loggia, sans script, hors du paquet HACS (S7) ; des données
  structurées `HomeApplication`, sans note ni avis (S8). L'inscription à Search Console (S4) reste à faire par le
  propriétaire du site : la marche à suivre est dans le rapport du lot.

**Gardé, et pourquoi.**
- La barre latérale anime sa **largeur** (264 → 72 px) : elle est dans le flux et le contenu se recompose avec elle ; en
  `transform`, elle laisserait un trou. La pastille d'un groupe de l'Accueil aussi : à l'échelle, ses bouts ronds se
  déformeraient.
- **Trois tailles sous 11 px** : les cinq onglets du robot (10,5 px ; à 11, l'italien sort de la barre au téléphone),
  une icône de `reglesjour` qui n'est pas un texte, et les repères serrés d'une mesure (épinglés comme exception).
- « **Maison** » et « **Système** », titres de groupe de la barre latérale, restent en capitales par le style (ADR 0394).
- Les sigles (RAS, COV), « Volume {n} · max {m} » d'un lecteur, et les durées par unité dont les pluriels polonais
  porteraient une réécriture.

## Les conséquences

- Pas de redémarrage de Home Assistant : ces décisions ne changent aucun fichier Python du composant.
- Polonais : aucune valeur réécrite. Les 56 clés renommées gardent leur valeur polonaise telle quelle ; celles qui étaient
  protégées le restent sous la nouvelle clé (26 empreintes ajoutées). Les 37 clés sans lecteur sont retirées. Le seuil de
  `tests/polonais_seba882.test.mjs` passe à 1 848.
- Tests : `tests/audit_1012.test.mjs` épingle chaque point, lot par lot ; les assertions changées ailleurs portent
  « ASSERTION MODIFIÉE (audit du 10/12, <point>) ». Le guide de l'interface gagne trois règles (51 à 53).
- Pas fait : les quelque cent points médians fabriqués par `join(' · ')` dans le code (chaque phrase demande sa
  rédaction) ; l'encart « Ancienne liste de repas » des Paramètres ; rien n'a été regardé à l'écran — la pile des bandeaux
  du bas et les repères des mesures étroites sont à voir sur PC et au téléphone.
