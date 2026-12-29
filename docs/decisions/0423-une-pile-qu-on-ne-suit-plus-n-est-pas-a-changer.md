# 0423 — Une pile qu'on ne suit plus n'est pas à changer

*26 décembre 2026 — à l'essai (rien de publié) ; trouvé en vérifiant l'ADR 0422, corrigé à la demande du propriétaire*

*Amende l'ADR [0250](0250-l-audit-des-capteurs-cote-serveur.md) (ce qui sort des alertes signalées) et l'ADR
[0318](0318-un-traceur-d-objet-a-sa-carte-et-sa-popup-et-n-est-pas-une-personne.md) (l'état du traceur).*

## Le problème

Un traceur hors d'usage est remplacé, et l'ancien désactivé dans Home Assistant. L'Accueil disait encore « Pile faible », avec
l'identifiant technique de son capteur pour tout nom. Rien n'aurait effacé ce point : ni une pile neuve, ni un redémarrage.

La veille des piles retient ce qu'elle a déjà dit, pour ne pas le redire. Elle l'oubliait quand l'entité n'avait plus ni état, ni entrée au
registre. Or Home Assistant garde l'entrée d'un appareil désactivé. Une pile masquée avait le même sort : la veille ne la suivait plus, donc
ne pouvait plus constater qu'elle avait été changée.

## La décision

- **Un appareil désactivé sort des alertes signalées**, au passage suivant de la veille (une fois par heure). Réactivé et toujours bas, il
  se redit une fois. Cela vaut pour les piles, le CO₂ découvert, le monoxyde, l'entretien du poêle.
- **Une pile qu'on ne suit plus en sort aussi** : masquée, sans appareil, rechargeable, un téléphone.
- **Une entité encore au registre, active, mais pas encore créée garde son alerte** : au démarrage, Zigbee2MQTT arrive après la veille, et la
  pile repartirait au téléphone à chaque redémarrage. C'était la raison de l'ancienne règle, elle reste.
- **L'écran n'attend pas le serveur** : un point dont l'entité n'a plus d'état ne se montre pas, sur l'Accueil comme dans le compte des piles
  de la vue Système. Une pile muette a encore un état : elle reste, elle est peut-être à plat.
- **La fuite d'eau fait exception** : elle se dit même si son compteur a disparu (ADR 0384). Le risque prime.
- **L'état d'un traceur se lit dans la langue de l'écran** : la traduction de Home Assistant d'abord, puis « En ligne » et « Hors ligne ». Un
  mot que Loggia ne connaît pas reste tel quel.

## Écarté

- **Cacher seulement le nom technique** : le point resterait, pour une pile que personne ne peut changer.
- **Effacer dès qu'il n'y a plus d'état** : chaque redémarrage renverrait les alertes de piles au téléphone.

## Les conséquences

- L'écran se corrige sans redémarrer. Le ménage côté serveur se fait après le prochain redémarrage de Home Assistant.
- Rien à régler, et rien ne part au téléphone.

## Tenu par

`tests/pile_desactivee_2612.test.mjs`, `tests/attention.test.mjs` et `tests/python/test_veilles_capteurs.py`.
