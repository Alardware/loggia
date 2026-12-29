# 0436 — Le registre des appareils se lit à un seul endroit

*28 décembre 2026 — appliqué (v3.105.0) ; il complète l'ADR 0435.*

## Le problème

Depuis Home Assistant 2026.9, `device_registry.devices` se parcourt et rend des appareils. S'en servir encore comme d'un dictionnaire
(`.get`, `.values()`, `dict(...)`) est déprécié : chaque accès remonte la pile d'appel pour nommer le fautif, écrit un avertissement au
journal, et cet usage disparaît en 2027.9.

Loggia le faisait à quatre endroits. L'état des prises en payait un par appareil portant un interrupteur, à chaque lecture : environ
5 ms chacun, dans la boucle de Home Assistant, soit l'essentiel de ce qui restait après l'ADR 0435. Le mode enfant et un bouton qui vise
une pièce en payaient un par appareil de la maison. Et l'inventaire, dont vit toute l'interface, serait tombé avec la version 2027.9.

Les essais ne pouvaient pas le voir : leur faux registre était un dictionnaire, comme avant.

## La décision

- `appareils_registre.py` lit le registre en le parcourant, et rend `{identifiant: appareil}`. Une lecture, puis autant de
  consultations qu'on veut.
- Il reconnaît l'ancienne forme, où parcourir rend des identifiants : Loggia accepte Home Assistant depuis 2024.7.
- Aucun autre fichier du composant ne lit `.devices`. Pour un seul appareil, `registre.async_get(identifiant)` va dans toutes les
  versions ; c'est ce que faisaient déjà les autres modules.

Écarté : demander Home Assistant 2026.9 au minimum. Rien d'autre ne l'exige, et l'ancienne forme tient en deux lignes.

## Les conséquences

- La maison lue est la même, dans le même ordre ; aucun écran ne change.
- L'avertissement sur `device_registry.devices` disparaît du journal de Home Assistant.
- Le faux registre des essais (`VueAppareils`, `conftest.py`) a maintenant la forme de 2026.9, et refuse l'ancien usage.

## Tenu par

`tests/python/test_appareils_registre.py` (les deux formes, et personne d'autre ne lit le registre des appareils), et les tests de
l'inventaire, des prises, du mode enfant et des boutons, qui passent par `VueAppareils`.
