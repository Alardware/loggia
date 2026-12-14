/* ── La pluie qui arrive, pour une plante du dehors (lot E, ADR 0407, M10, première étape) ───────────────────────────────────
 *
 * Une plante rangée dans une pièce DU DEHORS (la notion de Loggia : le réglage « Pièce du dehors » de la pièce, sinon son nom), au
 * sol sous le minimum de son espèce, n'a pas besoin d'être arrosée si la pluie arrive : sa fiche le dit à la place de « Arrosez-la ».
 *  - Il pleut maintenant (la condition de l'entité météo : pluie, averses fortes, orage avec pluie, pluie et neige, grêle) : « Il
 *    pleut : l'arrosage peut attendre. »
 *  - La prévision des 24 heures qui viennent (horaire, sinon journalière) : le cumul de ses précipitations, chaque prévision comptant
 *    pour la part de sa durée (1 h, 24 h) qui tombe dans la fenêtre, et la plus forte probabilité. 2 mm ou plus : « 6 mm de pluie
 *    attendus d'ici 24 h : l'arrosage peut attendre. » ; 70 % ou plus avec un peu de pluie : « Pluie probable (80 %) d'ici 24 h : … ».
 *  - Une prévision en pouces se ramène au millimètre pour le seuil, et s'écrit dans son unité.
 * Sans prévision ni pluie : rien, le conseil d'arroser reste. Pure, chargée avec la fiche de la plante.
 */
import { tr } from './i18n.js';
import { nombre } from './format.js';
import { lectureDate, nombreOuNull } from './meteo.js';

export const SEUIL_PLUIE_MM = 2;
export const SEUIL_PLUIE_PROBA = 70;
const FENETRE = 24 * 3600000;
const PLEUT = new Set(['rainy', 'pouring', 'lightning-rainy', 'snowy-rainy', 'hail']);

/**
 * La pluie qui rend l'arrosage inutile : `{ texte, cumul, proba, maintenant }` ou null.
 *  - `heures`, `jours` : les prévisions de l'entité météo (`weather/subscribe_forecast`) ; les heures d'abord ;
 *  - `etat` : l'état de l'entité météo (sa condition), `unite` : son `precipitation_unit` (mm par défaut).
 */
export function pluieAttendue({ heures = null, jours = null, etat = null, unite = 'mm', maintenant = Date.now() } = {}) {
  if (PLEUT.has(String(etat || ''))) return { texte: tr('Il pleut : l’arrosage peut attendre.'), cumul: null, proba: null, maintenant: true };
  const H = Array.isArray(heures) && heures.length ? heures : null;
  const liste = H || (Array.isArray(jours) && jours.length ? jours : null);
  if (!liste) return null;
  const duree = H ? 3600000 : 24 * 3600000;
  const fin = maintenant + FENETRE;
  let cumul = 0, proba = null, lu = false;
  liste.forEach(p => {
    const d = lectureDate(p);
    if (isNaN(d)) return;
    const part = Math.max(0, Math.min(d + duree, fin) - Math.max(d, maintenant)) / duree;
    if (part <= 0) return;
    const mm = nombreOuNull(p.precipitation);
    if (mm != null) { cumul += mm * part; lu = true; }
    const pr = nombreOuNull(p.precipitation_probability);
    if (pr != null) proba = Math.max(proba == null ? 0 : proba, pr);
  });
  if (!lu) return null;
  const pouces = String(unite || 'mm').toLowerCase() === 'in';
  const enMm = pouces ? cumul * 25.4 : cumul;
  const ecrit = pouces ? nombre(cumul, 2) + ' in' : nombre(Math.round(cumul), 0) + ' mm';
  if (enMm >= SEUIL_PLUIE_MM) return { texte: tr('{n} de pluie attendus d’ici 24 h : l’arrosage peut attendre.', { n: ecrit }), cumul, proba, maintenant: false };
  if (proba != null && proba >= SEUIL_PLUIE_PROBA && cumul > 0) return { texte: tr('Pluie probable ({p} %) d’ici 24 h : l’arrosage peut attendre.', { p: Math.round(proba) }), cumul, proba, maintenant: false };
  return null;
}
