/* ── La puissance d'une lampe et d'une pièce (lot D, ADR 0406, C19) ────────────
 *
 * Deux lectures, sans rien commander :
 *   — UNE LAMPE allumée dit ce qu'elle tire quand son appareil porte UN capteur
 *     de puissance, visible et hors diagnostic. Deux capteurs : on ne choisit
 *     pas (lequel serait celui de l'ampoule ?) ; aucun : rien.
 *   — UNE PIÈCE dit combien de ses prises sont allumées et ce qu'elles tirent :
 *     un capteur partagé (la mesure commune d'une multiprise) ne compte qu'une
 *     fois, et une prise sans mesure ne compte pas.
 *
 * Pur : l'état, l'index et la reconnaissance des prises arrivent en arguments —
 * celle de la découverte (`priseDe`), jamais un nom.
 */
import { wattsDe } from './unites.js';

const estPuissance = (st) => !!(st && st.attributes && st.attributes.device_class === 'power');

/** Le capteur de puissance de la lampe `id`, ou null. `voisins` : les entités de son appareil ; `meta(id)` : l'index. */
export function capteurPuissanceLampe(id, voisins, states, meta = () => null) {
  const S = states || {};
  const vus = (voisins || []).filter((e) => {
    if (e === id || String(e).indexOf('sensor.') !== 0 || !estPuissance(S[e])) return false;
    const m = meta(e) || {};
    return !m.hidden && !m.disabled && !m.category;
  });
  return vus.length === 1 ? vus[0] : null;
}

/** Ce que tire la lampe : des watts, ou null si elle est éteinte, sans capteur unique, ou muette. */
export function puissanceLampe(id, voisins, states, meta) {
  const S = states || {};
  if (!S[id] || S[id].state !== 'on') return null;
  const c = capteurPuissanceLampe(id, voisins, S, meta);
  const w = c ? wattsDe(S[c]) : null;
  return w != null && w >= 0 ? w : null;
}

/**
 * Les prises allumées d'une pièce : `{ n, watts, prises }` — `prises` de la plus gourmande à la plus sobre —, ou null
 * quand aucune prise allumée ne mesure. `ids` : les entités de la pièce ; `lire(id)` : `{ prise, puissance }`.
 */
export function puissancePiece(ids, states, lire) {
  const S = states || {};
  const capteurs = new Set();
  const prises = [];
  let watts = 0;
  for (const id of ids || []) {
    if (String(id).indexOf('switch.') !== 0 || !S[id] || S[id].state !== 'on') continue;
    const p = lire(id) || {};
    if (!p.prise || !p.puissance) continue;
    const w = wattsDe(S[p.puissance]);
    if (w == null) continue;
    prises.push({ id, watts: Math.max(0, w) });
    if (!capteurs.has(p.puissance)) { capteurs.add(p.puissance); watts += Math.max(0, w); }
  }
  if (!prises.length) return null;
  return { n: prises.length, watts, prises: prises.sort((a, b) => b.watts - a.watts) };
}
