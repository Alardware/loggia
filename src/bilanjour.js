/* La consommation du jour, hors de la vue Énergie (24/12, audit des utilisateurs, U16 ; ADR 0418).
 *
 * La carte « Énergie maison » d'une vue personnalisée lisait l'ÉTAT du compteur d'achat : 10 kWh sous « Aujourd'hui »
 * quand la vue Énergie en dit 13 — et, sur un index qui ne se remet pas à zéro, tout l'index. Elle suit la même règle :
 * les mêmes compteurs, relus de la même façon (jourstat.js), le même bilan (energiemaison.js), la même étiquette. */
import { useEffect, useState } from 'react';
import { consoJourKwh } from './bilan.js';
import { idsDe, sommeLue } from './energieparts.js';
import { piecesMaison, bilanMaison } from './energiemaison.js';
import { compteurDuJour, totalDuJour, useTotauxJour } from './jourstat.js';
import { armerReleve } from './releve.js';
import { facteurKwh, kwhDe } from './unites.js';

/** Le bilan du jour d'une fiche, `lire(id)` rendant les kWh du jour d'un compteur, ou null. */
export function bilanDuJour(EN, prefs, lire) {
  const de = (a, b) => (EN[a] ? lire(EN[a]) : lire(EN[b]));
  const muet = (a, b) => !!(EN[a] || EN[b]) && de(a, b) == null;
  const parts = EN.consoJour ? [] : idsDe(EN, 'consoJour');
  const achat = consoJourKwh({
    jour: lire(EN.consoJour), hc: de('consoJourHc', 'consoHcToday'), hp: de('consoJourHp', 'consoHpToday'), reseau: lire(EN.consoReseauToday),
    parts: parts.length && parts.every(id => lire(id) != null) ? sommeLue(parts, lire) : null,
    hcMuet: muet('consoJourHc', 'consoHcToday'), hpMuet: muet('consoJourHp', 'consoHpToday'),
  });
  return bilanMaison(achat, piecesMaison(EN, prefs), lire, lire(EN.consoJour) != null ? EN.consoJour : null);
}

/** `{ kwh, achatSeul, complet }` pour aujourd'hui ; relu toutes les cinq minutes, comme la vue. */
export function useBilanJour(hass, EN, prefs) {
  const S = (hass && hass.states) || {};
  const [tour, setTour] = useState(0);
  useEffect(() => armerReleve(() => setTour(n => n + 1), 5 * 60000), []);
  const ids = [EN.consoJour, EN.consoReseauToday, ...piecesMaison(EN, prefs).ids].filter(id => id && S[id]);
  const totaux = useTotauxJour(hass, [...new Set(ids)].filter(id => !compteurDuJour(S[id])), tour);
  return bilanDuJour(EN, prefs, (id) => {
    if (!id || !S[id]) return null;
    if (compteurDuJour(S[id])) return kwhDe(S[id]);
    const v = totalDuJour(parseFloat(S[id].state), totaux[id]);
    return v == null || !isFinite(v) ? null : v * facteurKwh((S[id].attributes && S[id].attributes.unit_of_measurement) || '');
  });
}
