# 0393 — Un thermostat que le planning laisse éteint reçoit quand même sa consigne

*1er décembre 2026 — appliqué (v3.102.0) (sa demande du 01/12 ; sa réponse « C oui à voir ce que ça peut donner »)*

*Complète l'ADR [0375](0375-un-thermostat-eteint-de-lui-meme-n-est-pas-un-geste.md) (le planning n'allume pas ce qui est déjà
chaud).*

## Le problème

Depuis l'ADR 0375, un thermostat éteint dont la propre mesure est déjà à la consigne n'est pas allumé : il attend qu'elle
redescende. Mais rien ne lui part, pas même la consigne. Un poêle, par exemple, s'éteint de lui-même au chaud avec 17 °C reçus
en Éco ; le planning passe ensuite en Confort −1 à 19 °C — et l'application du poêle affiche toujours 17, qu'on ne comprend pas.
Il repartira bien sur 19 (l'allumage envoie les deux), mais d'ici là il montre une consigne fausse.

Un second défaut est apparu en le corrigeant : éteint, une consigne qui change (l'application de l'appareil, ou Loggia)
changeait la signature de l'appareil — `("off", 17)` puis `("off", 19)` —, et le moteur y voyait un geste, ou une extinction à
attendre.

## La décision

- **La consigne seule.** Quand le planning laisse un thermostat éteint parce qu'il est déjà assez chaud, le moteur lui envoie
  `climate.set_temperature` SEUL — jamais `set_hvac_mode` : il reste éteint, et son écran dit la consigne voulue (écart du capteur
  compris, au pas de l'appareil). Une fois par valeur : un appareil qui ne la garde pas éteint ne la reçoit pas à chaque mesure.
  Rien si elle y est déjà ; rien en « Observer sans agir » ; une panne n'empêche rien (il s'allumera sur la bonne consigne).
- **Éteint, il le reste : pas un geste.** Un thermostat qui passe d'éteint à éteint — seule sa consigne a bougé — n'est ni une
  reprise en main, ni une extinction à attendre. Le moteur n'y répond pas.
- Tout thermostat, aucune marque. Ni journal en plus (la ligne « déjà au-dessus de la consigne » de l'ADR 0375 reste la seule),
  ni texte d'écran.

Écarté : allumer pour poser la consigne (c'est l'allumage pour rien que l'ADR 0375 évite) ; ignorer une mesure aberrante (une
sonde qui lit n'importe quoi : c'est à l'intégration de l'appareil de la gérer, et Loggia se battrait avec elle).

## Les conséquences

- Une intégration qui allumerait l'appareil sur un simple `set_temperature` ferait mentir « il reste éteint » ; Home Assistant
  ne le prévoit pas, et l'intégration MCZ, par exemple, n'envoie que la consigne (`async_set_temperature`).
- Tests : `consigne_au_repos` (chauffage_familles) ; dans le moteur, la consigne seule posée une fois, son écho qui n'est pas un
  geste, une consigne changée ailleurs sur un appareil éteint, rien en observation. Une assertion modifiée (ADR 0375 : il ne
  recevait rien, il reçoit la consigne seule).
- Redémarrage de Home Assistant (code serveur).
