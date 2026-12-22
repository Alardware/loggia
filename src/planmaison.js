/* Ce que le plan de la maison sait d'une piece, sans rien dessiner (chantier
 * Plan de la maison, 15/12) : la teinte de son sol, l'age de sa mesure, le
 * mode enfant. Charge avec le plan seulement — rien ici n'entre dans le boot.
 *
 *  — La teinte : un DEGRADE continu de 18 °C (froid) a 24 °C (chaud), pas les
 *    paliers de confort.js. Les trois couleurs viennent du theme (`--o-cold`,
 *    `--o-text1`, `--o-warn2`), lues par l'appelant : aucune couleur en dur.
 *  — La mesure : « ancienne » au-dela de 2 h sans nouvelle du capteur ;
 *    « absente » sans capteur, ou quand il ne rend pas de nombre.
 *  — Le cadenas : une piece dont la zone porte un profil du mode enfant
 *    (`loggia_enfant.profils`, range par zone). */

export const DEGRADE_DE = 18;
export const DEGRADE_MILIEU = 21;
export const DEGRADE_A = 24;
export const SEUIL_ANCIENNE_MIN = 120;

/** `#rgb`, `#rrggbb` ou `rgb(a, b, c)` → [r, g, b], ou null. */
export function rgbDe(css) {
  const v = String(css == null ? '' : css).trim();
  let m = v.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map((c) => parseInt(c + c, 16));
  m = v.match(/^#([0-9a-f]{6})/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (m) return [m[1], m[2], m[3]].map((x) => Math.round(Number(x)));
  return null;
}

const melange = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));

/**
 * La teinte d'une temperature sur le degrade : `rgb(r, g, b)`, ou null sans
 * temperature ou sans couleurs. Bornee : sous 18 °C le froid, au-dela de
 * 24 °C le chaud.
 * @param couleurs { froid, milieu, chaud } — des [r, g, b]
 */
export function teinteDegrade(t, couleurs) {
  if (t == null || t === '' || !Number.isFinite(Number(t)) || !couleurs) return null;
  const { froid, milieu, chaud } = couleurs;
  if (!froid || !milieu || !chaud) return null;
  const v = Math.min(DEGRADE_A, Math.max(DEGRADE_DE, Number(t)));
  const c = v <= DEGRADE_MILIEU
    ? melange(froid, milieu, (v - DEGRADE_DE) / (DEGRADE_MILIEU - DEGRADE_DE))
    : melange(milieu, chaud, (v - DEGRADE_MILIEU) / (DEGRADE_A - DEGRADE_MILIEU));
  return 'rgb(' + c.join(', ') + ')';
}

/** Les minutes depuis la derniere nouvelle du capteur, ou null si on ne sait
 * pas. `last_reported` (un capteur qui redit la meme valeur) compte aussi. */
export function ageMesure(st, maintenant = Date.now()) {
  if (!st) return null;
  const t = [st.last_reported, st.last_updated, st.last_changed]
    .map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite);
  if (!t.length) return null;
  return Math.max(0, Math.floor((maintenant - Math.max(...t)) / 60000));
}

/** 'absente' | 'ancienne' | 'fraiche'. */
export function etatMesure(st, maintenant = Date.now(), seuil = SEUIL_ANCIENNE_MIN) {
  if (!st || st.state == null || st.state === '' || !Number.isFinite(Number(st.state))) return 'absente';
  const age = ageMesure(st, maintenant);
  return age != null && age > seuil ? 'ancienne' : 'fraiche';
}

const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** La zone de HA d'une piece : la sienne, sinon celle qui porte son nom. */
export function zoneDePiece(piece, zones = []) {
  if (!piece) return null;
  const area = piece.area || (piece.live && piece.live.area);
  if (area) return area;
  const n = norm(piece.name);
  const z = (zones || []).find((x) => norm(x.name) === n || norm(x.id) === n);
  return z ? z.id : null;
}

/** Une piece sous mode enfant : sa zone porte un profil actif. */
export function pieceProtegee(piece, zones, configEnfant) {
  const profils = configEnfant && typeof configEnfant === 'object' ? configEnfant.profils : null;
  if (!profils || typeof profils !== 'object') return false;
  const zone = zoneDePiece(piece, zones);
  const p = zone ? profils[zone] : null;
  return !!(p && typeof p === 'object' && p.actif !== false);
}

/** Les lampes d'une piece et combien sont allumees. */
export function lampesDePiece(piece, states = {}) {
  const ids = (piece && piece.live && Array.isArray(piece.live.lights) ? piece.live.lights : []).filter((id) => states[id]);
  return { ids, allumees: ids.filter((id) => states[id].state === 'on').length };
}

/** Le point d'un repere 3D projete (coordonnees normalisees -1..1) en pixels
 * du cadre ; null derriere la camera. */
export function versPixels(ndc, largeur, hauteur) {
  if (!ndc || !(ndc.z < 1) || !Number.isFinite(ndc.x) || !Number.isFinite(ndc.y)) return null;
  return { x: (ndc.x + 1) / 2 * largeur, y: (1 - ndc.y) / 2 * hauteur };
}
