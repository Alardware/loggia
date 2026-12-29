# 0422 — Un collier GPS n'est pas une voiture

*25 décembre 2026 — à l'essai (rien de publié) ; signalé par le propriétaire, sur une capture*

*Amende l'ADR [0386](0386-la-serrure-la-voiture-la-litiere-et-la-fontaine.md), A11 : ce qui fait reconnaître une voiture.*

## Le problème

« Pourquoi ça me met une voiture là alors que ça ne l'est pas ? Si chez moi ça le fait, ça va le faire chez d'autres aussi. » La carte du
collier GPS du chien était celle d'une voiture : la photo, et la précision de sa position écrite à la place de l'autonomie.

La règle demandait une distance et un indice : une position suffisait. Or un traceur a une position, une pile, et souvent une distance :
la précision de son GPS (Invoxia), son altitude (Traccar). Sa vraie carte, celle du traceur (ADR 0318), ne se montrait plus : une voiture
prend la place de toutes les entités de son appareil. L'ADR 0386 disait que rien ne changeait chez l'utilisateur ; c'était faux.

Un collier qui publie aussi sa charge aurait en plus fait dire au téléphone, le soir, qu'une voiture restait à brancher.

## La décision

- **Une plateforme de traceurs d'objets n'est jamais une voiture** (`TRACEURS_OBJETS`, la liste de l'ADR 0318).
- **Une voiture compte sa route en kilomètres ou en miles.** Une distance en mètres, en millimètres ou en pieds n'est ni une autonomie ni un
  compteur. Lu dans les intégrations de Renault, de Volvo, de Tesla et de Subaru : toutes publient l'une de ces deux unités.
- **Il faut ce qu'une voiture est seule à avoir** : un verrou, une prise, une batterie de traction ou un carburant que leur clé nomme. Une
  position et une charge ne comptent plus qu'avec une distance que sa clé nomme (« odometer », « range »), des portières ou des pneus.
- **Dans le doute, la carte ordinaire** (règle 66 du guide).
- **Une carte déjà posée garde sa place** : dans une pièce ou en favori, celle de la fausse voiture devient celle du traceur, avec son nom.
- **L'écran et le téléphone jugent pareil** : la même règle dans `composes.js` et dans `appareils_alertes.py`, les mêmes cas joués par les
  deux (`tests/fixtures/appareils_alertes_parite.json`).

## Écarté

- **Reconnaître au nom** (« chien », « collier », « voiture ») : un nom change, et chaque maison a sa langue.
- **Ajouter chaque marque de collier à la liste** : la règle doit tenir pour celles que l'on ne connaît pas.

## Les conséquences

- L'écran se corrige sans redémarrer. Les alertes du téléphone sont côté serveur : elles se corrigent au prochain redémarrage de Home
  Assistant.
- Une voiture reliée à la main (MQTT), sans clé de traduction, qui ne publie ni verrou, ni prise, ni portière, ni pneus, perd sa carte ; ses
  capteurs gardent les leurs.
- Un vélo ou un scooter électrique qui publie un compteur et une autonomie aux clés d'une voiture a toujours la carte d'une voiture.

## Tenu par

`tests/collier_2512.test.mjs`, `tests/lotc2_appareils.test.mjs` et `tests/python/test_lotc2_appareils.py`.
