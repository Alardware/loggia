# 0408 — Un code pour le Wi-Fi des invités, un assistant qui se lit, un écran qui connaît sa pièce, des scénarios qui disent s'ils tournent

*14 décembre 2026 — appliqué (v3.103.0) (lot F des cartes du 11/12 : C24, C26, C27, C28, C29, C30 ; M14 écarté)*

## Le problème

Six manques retenus dans le rapport des cartes du 11/12, autour des écrans, de l'assistant et des scénarios.

- Un invité demande le mot de passe du Wi-Fi ; on le dicte, lettre par lettre (C24).
- L'assistant répond parfois en listes et en gras : l'écran affichait les astérisques, et la voix les lisait (C26).
- Une tablette murale ne sait pas dans quelle pièce elle est accrochée : l'assistant ne peut pas répondre « la lumière » sans
  demander laquelle, et la veille n'en dit rien (C27).
- « Aujourd'hui », dans Règles, montrait le passé et les volets, mais ni le prochain changement du chauffage ni le départ d'un
  robot (C28).
- Un scénario qui lance un script de plusieurs minutes (un arrosage) ne disait pas qu'il tourne, et on ne pouvait pas l'arrêter
  d'ici (C29).
- Un scénario lancé ne disait pas si la maison était encore comme il l'avait laissée (C30).
- (M14 : des plannings qui connaissent les jours fériés. Écarté, voir plus bas.)

## La décision

Chaque point suit les règles de la maison : rien n'est reconnu au nom (une plateforme, une clé de traduction, une classe) ; une
commande n'apparaît que si l'appareil la publie ; tout marche sans régler ; tout ce qui est neuf se charge à la demande ; aucun
appareil n'est commandé par les essais.

- **C24, deux sources, dans cet ordre.** (A) L'image « code Wi-Fi invité » que la box publie déjà, reconnue par le composant à sa
  plateforme et à sa clé stable (`voisins.qr_wifi` : Fritz!Box, UniFi — son image est désactivée par défaut dans Home Assistant,
  l'écran le dit —, devolo) ; l'écran n'affiche que l'image que Home Assistant sert. (B) Le réseau que l'administrateur écrit
  lui-même : nom, sécurité (WPA, WPA3, WEP, ouvert), mot de passe. Le mot de passe vit dans le magasin du serveur
  (`wifi_invite.py`), **hors** de ce que `config/get` rend, et il est gardé au retour d'une ancienne version. Trois commandes :
  `loggia/wifi/etat` (ouverte : le nom, la sécurité, « protégé » — jamais le mot de passe), `loggia/wifi/lire` et
  `loggia/wifi/regler` (administrateur). Une écriture refusée dit le champ, jamais la valeur ; un mot de passe absent de la
  demande garde l'ancien. La feuille (`feuillewifi.jsx`, chargée à la demande) dessine le code à partir de la chaîne standard
  `WIFI:T:…;S:…;P:…;;` avec un encodeur écrit pour la maison (`qr.js`, mode octets, correction M, versions 1 à 40, sans
  dépendance), noir sur blanc quel que soit le thème. Le mot de passe est masqué, se recache seul après 30 secondes, se copie ;
  il n'est écrit nulle part. Un réseau ouvert ou en WEP s'affiche avec son avertissement. Le bouton de la carte « Mode invité »
  n'existe que s'il y a de quoi montrer, ou un administrateur pour régler. Règle générale ajoutée au guide : n° 56.
- **C26.** Le texte de l'assistant passe par un analyseur de markdown qui ne rend que des nœuds React (titres, listes, gras, italique,
  code, liens `http(s)` seulement, jamais de HTML) ; la voix reçoit le texte nettoyé (`texteParle`), sans symboles.
- **C27.** Un réglage sur la fiche d'appareil, jamais un réglage partagé : « Cet écran est dans [pièce] » (Paramètres › Écrans ›
  Avancé), plus « Revenir dans cette pièce » après l'inactivité. L'assistant le sait : une suggestion « Dans [pièce] », et la pièce
  en tête de la phrase pour un agent qui sait la lire (jamais pour les agents intégrés de Home Assistant, dont la grammaire ne la
  comprend pas ; une plateforme inconnue n'en reçoit pas). La veille affiche le nom discrètement. Une pièce supprimée depuis est
  ignorée sans erreur.
- **C28.** La frise ajoute le prochain changement de chaque planning de chauffe (rangé par minute et par mode, « Éco 3 ») et les
  départs des robots prévus aujourd'hui (planning actif, jour coché, heure à venir). Elle lit ce que l'écran a déjà ; rien de neuf
  côté serveur.
- **C29.** Quand le script lié à un scénario tourne : le mot « En cours » (« 2 en cours »), et une puce « Arrêter » sur la carte,
  avec confirmation (« Ce que le script a déjà fait reste fait »). Le serveur coupe le script avec l'identité du compte qui le
  demande : un compte qui n'a pas le droit voit un refus dit en clair. Commande ouverte (`loggia/scenarios/arreter`).
- **C30.** « Toujours en place » : le serveur retient ce que le scénario visait (lampes, volets, scène liée) et dit si, dix
  secondes après son lancement, les appareils y sont encore. Une scène liée se juge sur l'état des lampes qu'elle règle. Un
  scénario lancé hors de Loggia n'est pas suivi : l'écran le dit dans le titre du mot. Le calcul vit dans le composant, pas à
  l'écran.
- **M14 écarté.** Faire suivre aux plannings les jours fériés demande de substituer le plan d'un autre jour dans la semaine du
  chauffage, des volets, des robots et du distributeur, côté serveur et côté écran, avec le même résultat des deux côtés : un
  changement qui touche tous les plannings de la maison, pour une valeur que Loggia ne peut pas prouver sans une installation qui
  porte le capteur de jours ouvrés. Il vaut mieux le décider seul (voir « À trancher »).

Écartés aussi : la lecture seule du planificateur dans la frise, un réglage `?piece=` dans l'adresse, et la pièce envoyée au
composant d'assistant dédié (il n'a pas de champ pour elle).

## Les conséquences

- **Redémarrage de Home Assistant : oui.** Le composant change : scénarios (suivi des lancements, arrêt, « en place »), fiche
  d'appareil (la pièce), trois commandes Wi-Fi, un module `wifi_invite.py`, la reconnaissance des images de code Wi-Fi.
- Deux clés ajoutées à ce que `config/get` ne rend pas : les lancements de scénarios et le Wi-Fi des invités. Les deux sont gardées
  au retour d'une ancienne version.
- 79 commandes WebSocket (75 avant, plus `scenarios/arreter`, `wifi/etat`, `wifi/lire` et `wifi/regler` ; les tests qui les
  épinglent le disent, avec leur classement ouvert ou administrateur).
- Le démarrage ne grossit pas : l'encodeur et la feuille se chargent à l'ouverture.
- Sept langues : chaque texte neuf est dans les sept catalogues.
- Pas encore fait : lire le code produit par `qr.js` avec un vrai téléphone (les tests relisent la matrice avec un lecteur écrit à
  part, pas avec un appareil photo) ; la clé stable de l'image devolo est celle de la documentation de l'intégration, non vérifiée
  sur une installation.
