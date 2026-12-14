/* ── « Plein dans environ N jours » (lot H, ADR 0410, S5) ──
 *
 * Pur, chargé avec la vue Système. Le rail dit « Disque plein à 92 % » quand il est déjà tard. Ici, la PENTE : les moyennes
 * quotidiennes du capteur de disque sur trente jours (`recorder/statistics_during_period`, période « day »), une droite des
 * moindres carrés, et le nombre de jours avant 100 %.
 *
 * Trois silences, pour ne jamais annoncer ce qu'on ne sait pas :
 *  - moins de sept jours de relevés : pas de verdict (une droite sur trois points est du bruit) ;
 *  - une pente nulle ou négative : le disque ne se remplit pas (un nettoyage vient de passer, ou rien n'écrit) ;
 *  - une échéance au-delà de six mois : ce n'est plus une alerte, c'est de la prospective.
 * Seuls les disques que la maison SUIT (System Monitor, Glances, DSM…) sont prévus : le disque du Superviseur, lu à l'instant,
 * n'a pas d'historique chez nous. */
import { tr, trN } from './i18n.js';

export const JOURS_MIN = 7;
export const FENETRE_JOURS = 30;
export const HORIZON_JOURS = 180;
// Sous une semaine, c'est une urgence ; sous un mois, un point à regarder ; au-delà, une simple information.
const SEUIL_URGENT = 7;
const SEUIL_ATTENTION = 30;
const JOUR = 86400000;

/** Les moyennes quotidiennes d'une série de `recorder/statistics_during_period` → `[{ t, v }]` (jours en ms, pourcentage). */
export function pointsDeStatistiques(lignes) {
  if (!Array.isArray(lignes)) return [];
  return lignes.map(l => {
    if (!l || l.mean == null) return null;
    const t = typeof l.start === 'number' ? l.start : Date.parse(l.start);
    const v = Number(l.mean);
    return Number.isFinite(t) && Number.isFinite(v) ? { t, v } : null;
  }).filter(Boolean).sort((a, b) => a.t - b.t);
}

/** La droite des moindres carrés de `points` : `{ pente (points de % par jour), v0 }`, ou null sans assez de jours distincts. */
export function droite(points) {
  const p = Array.isArray(points) ? points : [];
  if (p.length < 2) return null;
  const t0 = p[0].t;
  const xs = p.map(q => (q.t - t0) / JOUR);
  const n = p.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = p.reduce((a, q) => a + q.v, 0) / n;
  let sxx = 0, sxy = 0;
  p.forEach((q, i) => { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (q.v - my); });
  if (sxx === 0) return null;
  const pente = sxy / sxx;
  return { pente, v0: my - pente * mx };
}

/**
 * Le verdict pour un disque. `points` : ses moyennes quotidiennes ; `courant` : son pourcentage d'à l'instant (la prévision part
 * de là, pas du dernier point d'hier). Rend `{ etat, jours?, pente? }` :
 *  'insuffisant' (moins de sept jours), 'stable' (pente ≤ 0), 'loin' (au-delà de l'horizon), 'plein' (déjà à 100 %),
 *  'prevu' (`jours` entier ≥ 1).
 */
export function prevoirDisque(points, courant) {
  const p = (Array.isArray(points) ? points : []).filter(q => q && Number.isFinite(q.v));
  const jours = new Set(p.map(q => Math.floor(q.t / JOUR)));
  if (jours.size < JOURS_MIN) return { etat: 'insuffisant' };
  const d = droite(p);
  if (!d) return { etat: 'insuffisant' };
  if (!(d.pente > 0)) return { etat: 'stable', pente: d.pente };
  const actuel = Number.isFinite(courant) ? courant : p[p.length - 1].v;
  if (actuel >= 100) return { etat: 'plein', jours: 0, pente: d.pente };
  const reste = (100 - actuel) / d.pente;
  if (reste > HORIZON_JOURS) return { etat: 'loin', pente: d.pente };
  return { etat: 'prevu', jours: Math.max(1, Math.round(reste)), pente: d.pente };
}

/** Le niveau d'un nombre de jours : 'bad' sous une semaine, 'warn' sous un mois, 'info' au-delà. */
export const niveauPrevision = (jours) => (jours < SEUIL_URGENT ? 'bad' : jours < SEUIL_ATTENTION ? 'warn' : 'info');

/**
 * Parmi plusieurs disques, celui qui sera plein le premier : `{ id, jours, niveau }`, ou null quand aucun n'a de verdict.
 * `lectures` : `{ id: [lignes de statistiques] }` ; `courants` : `{ id: pourcentage }`.
 */
export function premierPlein(lectures, courants) {
  let pire = null;
  Object.keys(lectures || {}).forEach(id => {
    const v = prevoirDisque(pointsDeStatistiques(lectures[id]), courants ? courants[id] : NaN);
    if (v.etat !== 'prevu' && v.etat !== 'plein') return;
    if (!pire || v.jours < pire.jours) pire = { id, jours: v.jours, niveau: niveauPrevision(v.jours) };
  });
  return pire;
}

/** La phrase, ou '' : « Plein dans environ 12 jours ». */
export function textePrevision(p) {
  if (!p) return '';
  if (p.jours <= 0) return tr('Le disque est plein');
  return trN(p.jours, 'Plein dans environ {n} jour', 'Plein dans environ {n} jours');
}
