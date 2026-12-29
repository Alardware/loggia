# 0426 — Aucune règle ne surveille le style de toute la page

*26 décembre 2026 — à l'essai (rien de publié) ; trouvé en mesurant le mouvement de l'ADR
[0425](0425-un-acces-se-voit-avant-de-se-lire.md)*

*Complète l'ADR 0397 (la rapidité sur les appareils lents). Garde le voile de nuit de l'ADR
[0287](0287-un-ecran-mural-qui-s-efface-la-nuit.md).*

## Le problème

Le voile de nuit s'efface devant l'écran de veille. Il le reconnaissait à son style : `body:has(.o-sombre[style*="position: fixed"])`.

Pour répondre à cette question, le navigateur surveille l'attribut `style` de **chaque** élément de la page. La moindre barre d'avancement
d'une enceinte, une fois par seconde, lui faisait recalculer les 2 836 éléments de la vue Objets. La règle pesait même quand la nuit de
l'écran était éteinte.

## La décision

- **L'écran de veille porte une classe**, `o-ecran-veille`, et la règle la cherche. Le voile fait la même chose qu'avant.
- **Aucun `:has()` ne contient `[style`.** Une classe ou un attribut à soi suffit toujours.

## Mesuré

Page Objets, processeur ralenti six fois, une enceinte en lecture, pendant huit secondes :

| | Avec la règle | Sans elle |
|---|---|---|
| Temps passé à recalculer les styles | 3 202 ms | 24 ms |
| Processeur occupé | 50 % | 8 % |
| Tâches de plus de 50 ms, qui font attendre un appui | 16 | 0 |

## Tenu par

`tests/acces_dessines_2612.test.mjs` (aucun `:has()` ne contient `[style`), `tests/nuit_ecran.test.mjs`.
