# 0442 — Un silence n'est pas toujours une panne

*30 décembre 2026 — appliqué (v3.107.0)*

*Complète les ADR [0305](0305-la-surete-lit-l-appareil-qui-porte-le-binaire.md) (la sûreté lit l'appareil qui porte le binaire), [0405](0405-appareils-et-entretien.md) (hors ligne n'est pas une panne) et [0423](0423-une-pile-qu-on-ne-suit-plus-n-est-pas-a-changer.md) (la pile d'un appareil désactivé).*

## Le problème

Objets comptait des entités « absentes » qui n'étaient en panne ni l'une ni l'autre :

1. **Un flux de caméra que plus rien ne publie.** On retire la haute qualité d'une caméra, et Home Assistant garde l'entité, `unavailable`,
   avec `restored`. Une caméra a une carte pour tous ses flux, prise dans l'ordre des noms : elle tombait sur celui-là, et la caméra passait
   pour en panne alors que l'image d'à côté marchait.
2. **Une détection coupée dans l'application de sa caméra.** Une caméra qui écoute les alarmes de fumée publie un détecteur. Coupez l'écoute :
   le détecteur devient `unavailable`, la caméra continue de filmer. La carte Sécurité passait en ambre, « ne répond plus ».
3. **Une pile sans niveau.** Certains appareils publient une pile et n'en donnent jamais le niveau : `unknown`, pour toujours. La carte Piles
   disait « 1 pile sans nouvelles » à côté d'un appareil qui venait de donner sa température.

Une alarme qui se trompe tous les jours ne se lit plus le jour où elle a raison.

## La décision

- **La carte d'un appareil va à l'entité qui répond.** À rang égal, une entité que plus aucune intégration ne publie, ou un flux de caméra
  muet, cède sa place à sa sœur. Toutes muettes : la carte reste, en panne. Un capteur ordinaire en panne garde la sienne.
- **Une détection `unavailable` dont la caméra répond est « désactivée ».** Ni panne, ni surveillance : elle ne compte pas parmi les
  détecteurs qui veillent, et la carte le dit d'une puce neutre, « 1 détection désactivée ». S'il ne reste qu'elle, la carte ne dit pas
  « rien à signaler ». Sa fiche explique : la caméra répond, cette détection non. Le serveur appliquait déjà cette règle à ses alertes.
- **Une pile `unknown` dont l'appareil donne une autre mesure est « inconnue ».** Elle reste dans la liste, sans couleur, et ne demande rien.
- **Le reste ne change pas.** Caméra muette, détecteur de fumée qui n'est pas une caméra, détection `unknown`, pile `unavailable`, appareil qui
  se tait en entier ou qui n'a que sa pile : signalés comme avant. Dans le doute, Loggia le dit.

## Les conséquences

- Seule l'interface change : pas de redémarrage de Home Assistant.
- Loggia ne sait pas QUI a coupé une détection : « sans doute coupée dans son application » le dit ainsi.
- La démo porte les trois cas : `?demo&silences=faux`.
- Garde : `tests/fausses_pannes_3012.test.mjs`, qui tient autant les vraies pannes que les fausses.
