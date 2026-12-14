/* Combien de temps il reste à une pile, un filtre, une brosse, une cartouche (lot C, C21 ; ADR 0405).
 *
 * Loggia écrivait « 12 jours restants » seulement quand l'appareil publie lui-même ce chiffre ; pour un niveau en %, rien.
 * Ici, la PENTE de son historique : « environ 5 semaines » sous la brosse latérale à 22 %, « environ 3 semaines » sous la
 * pile la plus basse. La règle, la même pour tous :
 *  - les points depuis le dernier REMPLACEMENT seulement : un niveau qui remonte d'un coup (`saut`, 15 points par défaut —
 *    une pile neuve, un filtre remis à 100 %) efface ce qui précède ;
 *  - au moins `minPoints` points (3) sur au moins `minJours` jours (3) : moins, c'est du bruit ;
 *  - la pente des moindres carrés, en points par jour ; sous `penteMin` (0,05 %/j), le niveau ne bouge pas — on ne dit
 *    rien plutôt qu'« environ 4 ans » ;
 *  - jours restants = (niveau − seuil) ÷ pente ; au-delà de `plafond` (365 j), rien non plus.
 * Rien n'est inventé : un historique trop court, plat ou qui monte ne donne aucune estimation. Pur : ni React, ni Home
 * Assistant ; la lecture de l'historique est à celui qui affiche (`lireHistoriques`, historiquegroupe.js). */
import { tr, trN } from './i18n.js';

const JOUR_MS = 86400000;

/** Les points `{ t, v }` d'une liste de `history/period` (réponse minimale) : les états numériques, dans l'ordre du temps. */
export function pointsDeListe(liste) {
  const out = [];
  (Array.isArray(liste) ? liste : []).forEach((e) => {
    if (!e) return;
    const brut = String(e.state == null ? '' : e.state).trim();
    const v = Number(brut);
    const t = Date.parse(e.last_changed || e.last_updated || '');
    if (brut !== '' && Number.isFinite(v) && Number.isFinite(t)) out.push({ t, v });
  });
  return out.sort((a, b) => a.t - b.t);
}

/** Les points depuis le dernier remplacement : après la dernière remontée d'au moins `saut` points. */
function depuisRemplacement(points, saut = 15) {
  let debut = 0;
  for (let i = 1; i < points.length; i++) if (points[i].v - points[i - 1].v >= saut) debut = i;
  return points.slice(debut);
}

/** La pente des moindres carrés, en unités par jour ; null sous deux points ou sur un instant unique. */
function penteParJour(points) {
  const n = points.length;
  if (n < 2) return null;
  const t0 = points[0].t;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  points.forEach(({ t, v }) => { const x = (t - t0) / JOUR_MS; sx += x; sy += v; sxx += x * x; sxy += x * v; });
  const d = n * sxx - sx * sx;
  return d === 0 ? null : (n * sxy - sx * sy) / d;
}

/**
 * Les jours qui restent avant que le niveau touche `seuil`, ou null quand on ne peut pas le dire. `points` : ceux de
 * `pointsDeListe`, dans l'ordre du temps ; `niveau` : celui du moment (le dernier point sinon).
 */
export function joursRestants(points, { niveau = null, seuil = 0, saut = 15, penteMin = 0.05, minPoints = 3, minJours = 3, plafond = 365 } = {}) {
  const pts = depuisRemplacement(Array.isArray(points) ? points : [], saut);
  if (pts.length < minPoints || (pts[pts.length - 1].t - pts[0].t) / JOUR_MS < minJours) return null;
  const pente = penteParJour(pts);
  if (pente == null || -pente < penteMin) return null;
  const v = niveau != null && Number.isFinite(Number(niveau)) ? Number(niveau) : pts[pts.length - 1].v;
  const jours = (v - seuil) / -pente;
  if (!Number.isFinite(jours) || jours > plafond) return null;
  return Math.max(0, Math.round(jours));
}

/** « environ 5 jours », « environ 3 semaines », « environ 2 mois » : les jours sous deux semaines, les semaines sous neuf, puis les mois. */
export function dureeRestante(jours) {
  if (jours == null) return null;
  if (jours < 14) return trN(Math.max(1, jours), 'environ {n} jour', 'environ {n} jours');
  if (jours < 63) return trN(Math.round(jours / 7), 'environ {n} semaine', 'environ {n} semaines');
  // Neuf semaines et plus : deux mois au moins — le pluriel seul, que le polonais décline au catalogue.
  return tr('environ {n} mois', { n: Math.round(jours / 30) });
}
