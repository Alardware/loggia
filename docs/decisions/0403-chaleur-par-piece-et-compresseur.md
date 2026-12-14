# 0403 — La chaleur d'une pièce suit sa fiche, le compresseur d'un frigo se lit à sa prise

*13 décembre 2026 — appliqué (v3.103.0) (lot B2, suite de l'ADR 0402 : C4 aligné sur sa fiche, M2 : le compresseur ; M12 faite ensuite, dans l'ADR 0404)*

## Le problème

- **C4 (« pièce trop chaude ») ne suivait pas sa fiche.** Une alerte se redisait tous les 2 °C et non tous les degrés ; seul un climatiseur
  qui *refroidit* écartait l'alerte (un ventilateur allumé, un climatiseur en « ventilation » ou « déshumidification » la laissaient
  partir) ; une annexe ne s'écartait que si on pensait à la décocher ; le seuil propre à une pièce existait au serveur, mais aucun champ
  ne le posait.
- **M2 (le frigo) ne disait rien du compresseur.** Un frigo dont le compresseur ne démarre plus, ou ne s'arrête plus, se réchauffe
  ensuite — quand la mesure de température le dit, c'est déjà tard. La prise qui l'alimente, si elle mesure sa puissance, voit le
  compresseur bien avant.

## La décision

- **C4 — un degré, un épisode.** Une alerte déjà dite se redit si la pièce monte encore d'un degré (et non deux), deux fois au plus : un
  plafond de sécurité, jamais une cadence. Une pièce qui reste à 28 °C six heures ne dit rien de plus que la première fois.
- **C4 — un appareil qui traite déjà la pièce.** Un climatiseur dont l'action publiée est `cooling`, `fan` ou `drying` — son mode
  `cool`, `fan_only` ou `dry` quand il n'en publie pas —, ou un `fan` allumé de la pièce, écarte l'alerte. Lu par le domaine et la zone,
  jamais par le nom. Un `fan` qui partage son appareil avec une mesure de l'air (particules, indice de qualité, composés organiques)
  est un purificateur : il nettoie l'air, il ne rafraîchit pas — reconnu à la classe de ses voisins, jamais à son nom. Un chauffage qui
  chauffe n'est pas un appareil qui traite.
- **C4 — une annexe se reconnaît à la configuration de la pièce.** Le réglage « Pièce du dehors » de la fiche d'une pièce, mis à **Oui**
  (`loggia_rooms`), l'écarte ; la pièce de la configuration est celle de la zone de même nom (casse et espaces ignorés, comme le choix
  de la sonde du chauffage). « Auto » — la règle des noms de l'écran — et « Non » n'écartent personne : rien ne se reconnaît à un nom.
  La carte « Pièce trop chaude » montre une telle pièce non suivie, sans pouvoir la cocher (le réglage vit dans sa fiche).
- **C4 — le seuil de chaque pièce se règle.** Un champ par pièce suivie sous la liste (une chambre à 25 °C, un bureau à 28 °C) ; un seuil
  posé égal à celui de la règle s'efface, pour que la pièce le suive quand on le change. 20 à 40 °C, comme le seuil de la règle.
- **C4 — pas de « trop froid ».** Il n'existe pas dans C4 tel que livré, et il n'est pas ajouté ici (la consigne de la pièce chauffée − 1 °C
  serait à écrire avec le chauffage, pas à deviner). Pas de score dans la barre.
- **M2 — le compresseur, par la prise liée.** La prise (qui mesure sa puissance) se LIE à une mesure de froid désignée, depuis sa fiche
  (« Compresseur d'un frigo »). Une marche va de 15 W à 5 W — les seuils d'un électroménager (`prises_calcul.py`), sans leurs délais.
  - *Part de marche sur 24 h* : le temps de marche sur le temps observé (au plus 24 h), « en cours de mesure » sous dix minutes, « sur N h »
    tant que les 24 h ne sont pas pleines. Montrée dans la fiche de la prise et dans celle du capteur de température.
  - *« Aucun cycle depuis 3 h »* : la prise est allumée, la puissance lisible, et n'a pas dépassé 15 W depuis 3 h (réglable, 1 à 24 h).
  - *« Marche sans pause depuis 2 h »* : la puissance n'est pas retombée à 5 W depuis 2 h (réglable, 1 à 24 h).
  - Une notification ordinaire par épisode (« Critique » est la case de la mesure de froid), retirée quand le compresseur reprend sa vie
    normale. **Une prise éteinte ne dit rien** — qui l'a coupée le sait — et retire ce qui avait été dit ; son compte repart à zéro quand elle
    se rallume. Une prise ou une puissance muette ne dit rien non plus.
  - Une prise ne sert qu'une mesure ; une prise désignée comme pompe n'est pas un frigo (la rangée de l'une se tait pour l'autre).
  - Aucune commande n'est jamais envoyée au frigo ni à sa prise.

## Les conséquences

- **Redémarrage de Home Assistant : oui** (code Python nouveau : `compresseur.py`, et `surveillance.py`, `veilles.py`, `pompe.py`
  modifiés). Le frontend se recharge seul.
- Démarrage de l'écran : **+0 octet** (`boot-*.js` : 1 060 705 avant, 1 060 705 après). Le module pur `src/compresseur.js`, la rangée de la
  fiche de la prise et le champ de seuil par pièce se chargent avec la fiche d'une prise et avec la vue des veilles.
- Les défauts sont sûrs : sans prise liée, rien ne se juge ; la configuration garde sa forme d'avant tant qu'aucune prise n'est liée
  (les quatre clés `prise`, `puissance`, `repos_h`, `marche_h` ne s'écrivent que pour une mesure liée), et l'état gardé sur disque de même.
- Limites dites : le suivi des marches vit en mémoire et ne se garde sur disque qu'au plus une fois par heure ; un redémarrage de Home
  Assistant recompte le repos depuis la première mesure lisible (pas d'alerte inventée), et un trou — prise éteinte, Home Assistant arrêté
  — compte comme du repos dans la part de marche. L'historique de Home Assistant n'est pas lu : la part de marche est celle que Loggia a
  vue.
- Pas fait ici : M12, la simulation de présence (faite dans l'ADR 0404).
