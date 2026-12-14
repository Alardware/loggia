# 0409 — Les positions d'une caméra, la fenêtre basculée, la dernière heure d'une caméra, le temps de jeu d'une console, l'électroménager qui se lit

*14 décembre 2026 — appliqué (v3.103.0) (lot G des cartes du 11/12 : M17, M9, M18, M22, M1 phase 1)*

## Le problème

Cinq manques retenus dans le rapport des cartes du 11/12, autour d'appareils que Loggia reconnaît sans réglage.

- Une caméra qui sait aller à des positions mémorisées ne les offrait pas : il fallait ouvrir Home Assistant (M17).
- Une fenêtre basculée (le battant incliné) se disait « ouverte », comme une fenêtre grande ouverte : même mot, même alerte, même
  rappel du serveur (M9).
- On ne savait pas ce qu'une caméra avait vu dans la dernière heure sans ouvrir son historique (M18).
- Une console de jeu est un lecteur parmi les autres : sa popup ne disait pas combien de temps le foyer avait joué (M22).
- Un lave-linge, un lave-vaisselle, un sèche-linge d'une intégration d'électroménager tombaient dans la fiche générique : ni
  programme, ni fin, ni porte (M1).

## La décision

Chaque point suit les règles de la maison : rien n'est reconnu au nom (une plateforme, une clé de traduction, une classe, des
valeurs de liste) ; une commande n'existe que si l'appareil la publie ; tout marche sans régler ; tout ce qui est neuf se charge à
la demande ; aucun appareil n'est commandé par les essais.

- **M17, positions.** Le `select` de positions d'une caméra (clés `preset`, `ptz_preset`), sur le même appareil, devient une rangée
  de pastilles sous l'image de la popup — la choisie en bleu plein, une liste au-delà de huit. Un état « inconnu » est accepté (un
  `select` de positions n'a pas de valeur courante) ; « indisponible » ou sans option : rien. Le choix passe par `select.select_option`.
  La table des boutons d'orientation reçoit la famille `tapo_cameras` (pas à pas : haut, bas, gauche, droite). Le capteur de
  mouvement ne prend plus, par défaut, le premier capteur de classe `motion` venu : il écarte ceux que leur clé range ailleurs
  (personne, véhicule, animal, colis, pleurs…).
- **M18, la dernière heure.** Douze tranches de cinq minutes sous l'image, trois niveaux (une détection, plusieurs, en cours),
  colorées par les jetons du thème, relues toutes les soixante secondes, en UNE lecture d'historique pour tous les détecteurs de la
  caméra. Une phrase au-dessus : « Dernier pleur · 12 min » seulement avec un capteur de pleurs qui a un historique ; sinon la
  dernière détection ; « Rien dans l'heure » sinon. Sans détecteur ou sans historique : rien.
- **M9, la fenêtre basculée.** La poignée est le `sensor` du MÊME appareil que le contact dont les valeurs disent la bascule, l'ouvert
  ET le fermé (dans les sept langues : `tilted`, `gekippt`, `uchylone`…) — jamais un nom. Le contact reste maître : fermé, il n'y a
  pas de bascule. La tuile dit « Basculée depuis 52 min » (depuis le geste de la poignée), la popup « Basculée », le vantail se dessine
  incliné en ambre et respire (immobile sous « Animations réduites » et dans le mode calme). Le serveur dit « basculée » dans
  son rappel et compte depuis la poignée, sans jamais remonter avant l'ouverture comptée ; passer de basculée à ouverte (le contact ne
  bouge pas) ne déclenche rien de plus. Les listes de mots sont écrites deux fois (`basculee.js`, `basculee.py`) et un test les compare.
- **M22, le temps de jeu.** Une ligne sous le volume de la popup d'une console (plateformes `playstation_network` et `xbox` seulement) :
  « 1 h 20 de jeu aujourd'hui » ou « Pas de jeu aujourd'hui ». Le calcul est l'historique depuis minuit : « en lecture » et « en
  pause » comptent, indisponible non, l'intervalle en cours s'arrête à maintenant ; chez Xbox, l'historique est lu avec ses attributs
  et une application (`media_content_type` : `app`) ne compte pas. Relue à chaque changement d'état et toutes les cinq minutes. Sans
  historique, la ligne se tait. Aucune commande.
- **M1 phase 1, l'électroménager qui se lit.** Un nouveau genre d'appareil composé : une plateforme d'électroménager (Home
  Connect, Miele, SmartThings, LG ThinQ, Whirlpool, Liebherr, Matter, hOn) ET un capteur dont les valeurs disent un programme en
  marche et fini ou en pause. Le type (lave-linge, four) n'est pas deviné. Neuf états communs repliés (prêt, départ différé, en
  marche, pause, action requise, terminé, erreur, interrompu, éteint) ; la phase quand l'appareil la publie, « Fin à 16:12 · reste
  1 h 12 », la barre du programme, la porte, la puissance. « Terminé il y a 25 min, porte pas rouverte » se lit dans l'historique de
  48 h (jamais `last_changed` seul) : appareil fini, porte fermée et immobile depuis la fin. Le rail ne dit qu'une alerte levée
  (sel, rinçage, réservoir) ou une erreur. La porte et les alertes de l'appareil ne comptent plus dans « la maison ».
- **Écartés dans ce lot.** M1 phase 2 (démarrer, pause, arrêter) : chaque intégration publie ses commandes à sa façon (bouton,
  option d'une liste, service) et aucune n'a été vérifiée sur une installation ; une commande devinée sur le vocabulaire d'une
  intégration est ce que la règle « une commande n'existe que si l'appareil la publie » interdit. M1 phase 3 (fin de cycle prévenue
  par le serveur) : elle doit se tenir avec le suivi de cycle des prises (`prises.py`, ADR 0194) pour ne pas prévenir deux fois, et
  demande un réglage par appareil ; elle mérite son propre lot. La bascule d'une fenêtre dans la popup d'un groupe, le départ différé,
  l'énergie et l'eau du cycle, la cave à vin et le Styler : hors lot.

## Les conséquences

- **Home Assistant doit redémarrer** : le composant change (le rappel d'ouverture dit « basculée », un module neuf `basculee.py`,
  deux phrases du téléphone). L'écran marche dès le rechargement de la page.
- Rien n'est reconnu dans une installation vérifiée : les clés `preset`, `ptz_preset`, `baby_cry`, les boutons `move_*` de la
  famille `tapo_cameras`, les valeurs de liste des intégrations d'électroménager et celles d'une poignée de fenêtre viennent de
  la documentation, pas d'une installation. Un appareil dont les mots diffèrent n'est simplement pas reconnu : rien ne se casse.
- Le démarrage passe de 1 059 183 à 1 059 887 octets (+704, plafond 1 065 000 non relevé) : quelques lignes de la coquille de la popup
  d'une caméra et la liste des plateformes d'électroménager ; tout le reste est chargé à l'ouverture.
- Tests : `tests/lotg_cameras.test.mjs`, `tests/lotg_ouvertures.test.mjs`, `tests/lotg_consoles.test.mjs`,
  `tests/lotg_electromenager.test.mjs`, `tests/python/test_ouvertures_basculee.py`. Le nombre de cartes de la démo des médias
  passe de huit à neuf (la console du salon), et la tuile d'ouverture lit aussi la poignée.
