# 0411 — L'accès à Home Assistant, pour l'administrateur : les comptes, les jetons longue durée, les connexions refusées, et révoquer un jeton

*14 décembre 2026 — appliqué (v3.103.0) (lot I des cartes du 11/12 : S7, S8 ; S4, S9 à S14 et S16 non touchés ; le certificat, les modules et les connexions sortantes sont écartés)*

## Le problème

Loggia sait dire ce que fait la maison, pas qui peut y entrer. Un administrateur qui se demande « qui a accès, avec quoi, et est-ce que
quelqu'un essaie d'entrer ? » devait ouvrir le profil de chaque compte, puis le journal de Home Assistant, sans rien qui les rassemble.

- Les comptes : leur rôle, s'ils sont actifs, s'ils n'ouvrent que depuis le réseau local, s'ils ont la double authentification, depuis
  quand ils n'ont rien fait.
- Les jetons longue durée : ils ouvrent Home Assistant sans mot de passe, jusqu'à ce qu'on les révoque. Une tablette murale en porte un ;
  un script d'export oublié aussi.
- Les connexions refusées : Home Assistant les écrit dans son journal et finit par bannir l'adresse, mais personne ne lit ce journal à
  heure fixe.
- « Un administrateur sans double authentification », « un jeton que personne n'a utilisé depuis trois mois » : deux faits qu'on veut
  voir, sans qu'on soit prié d'agir.

## La décision

Une page « Accès à Home Assistant » dans la vue Système, pour l'administrateur seulement, à côté de ce que le lot H a posé. **Lecture
d'abord** ; une seule écriture, révoquer un jeton longue durée.

- **Le serveur** (`acces_ha.py`, module vivant, deux commandes). `loggia/acces/etat` lit le gestionnaire d'authentification de Home
  Assistant : les comptes (le système exclu : rôle, actif, connexion locale seulement, double authentification oui / non / inconnue,
  nombre de sessions, dernière activité), les jetons longue durée (client, compte et son rôle, créé le, dernière utilisation, dernière
  adresse, les inutilisés d'abord) et les connexions refusées. `loggia/acces/revoquer` retire un jeton longue durée. Les deux sont
  `require_admin` ; le module redit la garde et répond VIDE à qui n'est pas administrateur.
- **Les refus des sept derniers jours.** Une liaison au journal du bannissement de Home Assistant compte chaque refus : l'adresse,
  le nombre par jour, le dernier essai, « Internet » (adresse publique) ou « réseau local », et si l'adresse a été bannie. Sept jours,
  deux cents adresses au plus, un plafond par jour. Ni l'adresse web demandée, ni l'agent, ni le nom d'hôte ne sont gardés. **Aucune
  notification** : rien n'est envoyé nulle part. Le magasin (`loggia_acces_refus`) est écrit au plus toutes les dix minutes quand il a
  changé, et à l'arrêt ; la liaison est retirée au déchargement et ne s'attache jamais deux fois. Il passe dans `HORS_LECTURE` (jamais
  lu par `config/get`) et dans les exclusions des versions, comme le Wi-Fi des invités ; il est écrit en LISTE, jamais avec une adresse
  pour clé, pour que la forme que montrent les diagnostics n'en énumère aucune. Le champ `depuis` dit à partir de quand on compte :
  avant, « aucun refus » ne serait pas vrai.
- **Révoquer.** Une commande à part, administrateur seulement, jamais déclenchée depuis le rail. L'écran ne détient jamais un jeton ni
  son identifiant dans Home Assistant : il n'a qu'une référence opaque (un HMAC du compte et du jeton, calculé avec une clé tirée à
  chaque chargement du module). Le serveur la revérifie : l'appelant est administrateur, la référence est bien formée, elle désigne un
  jeton longue durée qui existe encore. Une session ordinaire n'a pas de référence et ne peut donc pas être désignée. Le serveur
  **refuse le jeton qui porte la connexion en cours** (`connection.refresh_token_id`), et refuse aussi quand la connexion ne dit pas
  le sien : on ne coupe pas ce qu'on ne sait pas reconnaître. L'écran fait le geste en deux temps, le premier nomme le jeton et son
  compte, le second garde son verbe (règle 52) ; l'armement se défait seul au bout de quatre secondes. La révocation est journalisée
  côté serveur (le nom du jeton, son compte, l'appelant ; jamais une référence ni un jeton) et relue pour vérifier qu'elle a eu lieu.
- **Comment Loggia lui-même se connecte.** Le panneau est un panneau personnalisé de Home Assistant : il reçoit l'objet `hass` du
  frontend, avec la session du compte connecté, et passe par `hass.callWS` et le jeton d'accès de courte durée de cette session. Le
  composant serveur tourne dans le processus de Home Assistant, sans jeton. Loggia n'utilise donc JAMAIS de jeton longue durée, et ne
  peut pas se couper en révoquant l'un d'eux. Seule une tablette murale qui s'authentifie par un jeton longue durée peut tomber sur le
  sien : c'est pourquoi le jeton de la connexion en cours est refusé.
- **S8, la ligne ambre**, dans cette page seulement : « n administrateurs sans double authentification » et « n jetons inutilisés
  depuis 90 jours ». Les comptes qui ne sont pas administrateurs (les comptes d'enfants) sont exclus, ainsi qu'un compte désactivé ;
  une double authentification inconnue ne compte pas. Aucun geste : la double authentification se règle dans le profil, sous Home
  Assistant. Pas de rail, pas de point d'attention, et le compte n'entre pas dans « n points à regarder » du lot H.
- **La page** se charge à la demande : fermée, un titre et « Afficher » ; le contenu (`accesha.jsx`) ne se charge, et le serveur n'est
  lu, qu'au clic. Le démarrage ne change pas d'un octet. La démo (`src/demo.js`) la porte avec des comptes, des jetons et des
  adresses de documentation fictifs.

## Les conséquences

- **Redémarrer Home Assistant : oui.** Un nouveau module et deux nouvelles commandes WebSocket, enregistrées une fois par processus.
- Le compte des refus ne voit que ce que Home Assistant écrit : si le journal de `homeassistant.components.http.ban` est relevé
  au-dessus de l'avertissement, rien n'est compté. Les formats de ses lignes sont lus tels qu'on les connaît et n'ont pas été vérifiés
  sur une installation (c'est écrit dans la note du lot). Un nom d'hôte hostile (résolution inverse) pourrait fausser l'adresse
  lue ; seule une adresse valide est retenue, et seul le compte de CETTE adresse en pâtit.
- Une coupure peut perdre jusqu'à dix minutes de compte au rechargement.
- Les champs de l'authentification sont lus de façon défensive : un champ que Home Assistant ne donne pas vaut « inconnu », jamais une
  valeur devinée.
- Pas de notification, pas de rail, pas de réglage : tout se lit dans la page. Aucune règle n'est ajoutée au guide.
- Non fait : le certificat (3.2), les modules (3.5), les connexions sortantes (3.6), S4, S9 à S14, S16.
