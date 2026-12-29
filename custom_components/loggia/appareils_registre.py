"""Les appareils du registre de Home Assistant, par identifiant.

Pourquoi ce module existe
─────────────────────────
Jusqu'a Home Assistant 2026.8, `device_registry.devices` se lit comme un
dictionnaire : le parcourir rend des identifiants. Depuis 2026.9, le parcourir
rend les APPAREILS ; s'en servir encore comme d'un dictionnaire (`.get`,
`.values()`, `[identifiant]`, `dict(...)`) est deprecie, et disparait en 2027.9.
D'ici la, chaque acces remonte la pile d'appel pour nommer le fautif : environ
5 ms, dans la boucle, et autant de fois qu'il y a d'appareils (28/12, ADR 0436).

Loggia accepte Home Assistant depuis 2024.7 : les deux formes se lisent donc ici,
et nulle part ailleurs (`tests/python/test_appareils_registre.py` y veille). Pour
UN appareil dont on a l'identifiant, `registre.async_get(identifiant)` va dans
toutes les versions.
"""
from __future__ import annotations

from typing import Any


def appareils_par_id(registre: Any) -> dict[str, Any]:
    """{identifiant: appareil}, dans l'ordre du registre. Une copie : a lire une
    fois, puis a consulter autant qu'on veut."""
    appareils = registre.devices
    parcourus = list(appareils)
    if parcourus and isinstance(parcourus[0], str):
        return dict(appareils)
    return {appareil.id: appareil for appareil in parcourus}
