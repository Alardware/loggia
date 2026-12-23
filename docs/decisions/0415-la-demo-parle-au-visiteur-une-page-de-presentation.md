# 0415 — La démo parle la langue de son visiteur, et une page dit ce qu'est Loggia

*23 décembre 2026 — à l'essai (rien de publié) ; analyse du référencement demandée par le propriétaire*

*Complète l'ADR [0063](0063-un-site-lisible-par-tous.md).*

## Le problème

Mesuré le 23/12 sur le site en ligne :

- **La démo en français pour tout le monde.** Avec un navigateur anglais ou
  allemand, le titre et les pièces étaient dans la bonne langue, tous les menus
  en français. `language: 'fr'` était écrit en dur dans la maison de
  démonstration, et `langueDeHA()` lit `hass.language` avant le navigateur.
  `llms.txt` promettait le contraire.
- **Rien n'expliquait Loggia.** Un moteur de recherche ne lisait que la maison
  fictive (« Salon 21,4° ») ; ce que fait Loggia et comment l'installer ne
  vivait que sur GitHub.
- **L'anglais n'avait pas d'adresse.** `?lang=en` a pour adresse canonique la
  page de la démo, en français.

## La décision

- `hass.language` de la démo vaut `LANGUE_DEMO`, la langue choisie par
  `installerDemo`. Une langue hors des sept reste en français.
- **Deux pages statiques**, `site/fr/` et `site/en/`, jumelles, chacune avec son
  adresse canonique et son `hreflang` ; `x-default` va vers l'anglais. Sans
  script, comme les pages légales (ADR 0062). Une feuille partagée,
  `site/presentation.css`.
- La démo **garde son adresse** : `/loggia/` est liée depuis GitHub et ailleurs.
  La pastille de la démo mène à la présentation, et la présentation à la démo.
- Le texte de la pastille raccourcit (« Démo — données factices ») pour faire
  de la place à ce lien ; les mentions légales y restent.
- Les captures viennent de la démo, à une date fixe (14 mai, 18 h 40) : ni
  décompte de Noël, ni date qui vieillit.

Écarté : une page d'accueil devant la démo (elle casserait les liens existants
et ajouterait un clic) ; cinq autres langues (sept pages à tenir à jour pour un
site presque sans visite) ; un balisage FAQ ; une note ou un avis dans les
données structurées, Loggia n'en a pas de vrais.

## Les conséquences

- Rien ne change dans Home Assistant : `demo.js` ne sert qu'à la démo, et
  `site/` ne part pas dans le paquet HACS.
- Changer la présentation demande de changer les **deux** langues :
  `tests/presentation.test.mjs` compare leur structure.
- Les captures se refont à la main quand l'Accueil change nettement.
- Google Search Console, la liste HACS par défaut et les forums demandent les
  comptes du propriétaire : rien n'y est fait.
