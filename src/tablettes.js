/* La tablette murale qui se décharge (lot C, C20 ; ADR 0405).
 *
 * Les appareils de l'application Home Assistant sont écartés des piles, exprès (`piles.js`) : un téléphone se recharge
 * tous les soirs, sa pile n'est pas une pile à changer, et celle d'une personne se lit déjà dans la feuille Présence. Une
 * TABLETTE posée au mur, elle, n'est le téléphone de personne : si son chargeur se débranche, elle s'éteint un soir sans
 * prévenir, et le tableau de bord avec elle. Ici, une ligne pour le rail des administrateurs (`lignesAdmin`,
 * systemecalc.js) : « Tablette du salon : 14 %, pas sur secteur ».
 *
 * Ce qui compte :
 *  - un appareil de l'application compagnon (`mobile_app`) ou d'un navigateur de kiosque (`fully_kiosk`), reconnu à la
 *    plateforme de ses entités, jamais à son nom ;
 *  - qui n'est celui d'AUCUNE personne : son traceur ne figure dans les `device_trackers` d'aucune `person` — les
 *    téléphones des gens restent hors champ ;
 *  - sa batterie (classe `battery`, en %) SOUS 20 % ;
 *  - et un état de charge CONNU qui dit « pas en charge » : un capteur frère dont la valeur est l'un des mots de la
 *    charge (`charging`, `full` ; `discharging`, `not_charging`, quelle que soit la casse — Android et iOS ne l'écrivent
 *    pas pareil), ou un binaire frère de classe `plug` ou `battery_charging`. Sans état de charge lisible, on ne dit
 *    rien : une tablette à 14 % qui charge n'a pas à inquiéter.
 * Pur : ni React, ni Home Assistant. */
import { tr, comparerTextes } from './i18n.js';

/** Sous ce niveau (en %), la tablette qui ne charge pas se signale. */
export const SEUIL_TABLETTE = 20;
const PLATEFORMES = ['mobile_app', 'fully_kiosk'];
const MOTS_EN_CHARGE = ['charging', 'full'];
const MOTS_HORS_CHARGE = ['discharging', 'not_charging', 'not charging'];
const CLASSES_CHARGE = ['plug', 'battery_charging'];

const nombre = (v) => { const s = String(v == null ? '' : v).trim(); const n = Number(s); return s === '' || !Number.isFinite(n) ? null : n; };

/** Ce que dit un frère sur la charge : true (en charge), false (pas en charge), null (il ne parle pas de la charge). */
export function lectureCharge(id, st, classe) {
  if (!st) return null;
  const v = String(st.state == null ? '' : st.state).trim().toLowerCase();
  if (id.indexOf('binary_sensor.') === 0) return CLASSES_CHARGE.indexOf(classe) >= 0 && (v === 'on' || v === 'off') ? v === 'on' : null;
  if (id.indexOf('sensor.') !== 0) return null;
  if (MOTS_EN_CHARGE.indexOf(v) >= 0) return true;
  return MOTS_HORS_CHARGE.indexOf(v) >= 0 ? false : null;
}

/** Les appareils que portent les personnes : ceux de leurs `device_trackers`. */
function appareilsDesPersonnes(S, meta) {
  const out = new Set();
  Object.keys(S).forEach((id) => {
    if (id.indexOf('person.') !== 0) return;
    const suivis = (S[id] && S[id].attributes && S[id].attributes.device_trackers) || [];
    (Array.isArray(suivis) ? suivis : []).forEach((t) => { const m = meta.get(t); if (m && m.deviceId) out.add(m.deviceId); });
  });
  return out;
}

/**
 * Les tablettes de la maison qui se déchargent : [{ appareil, nom, niveau, id }], la plus basse d'abord. `index` : celui de la
 * découverte (`entityMeta`). Une entité désactivée ne compte pas ; un appareil sans état de charge lisible non plus.
 */
export function tablettesBasses(S, index, seuil = SEUIL_TABLETTE) {
  const meta = index && index.entityMeta;
  if (!S || !meta || typeof meta.forEach !== 'function') return [];
  const personnes = appareilsDesPersonnes(S, meta);
  const parAppareil = new Map();
  meta.forEach((m, id) => {
    if (!m || m.disabled || !m.deviceId || PLATEFORMES.indexOf(m.platform) < 0 || personnes.has(m.deviceId)) return;
    const g = parAppareil.get(m.deviceId) || { appareil: m.deviceId, nom: m.device || null, batterie: null, charge: null };
    parAppareil.set(m.deviceId, g);
    const st = S[id];
    const classe = (st && st.attributes && st.attributes.device_class) || m.deviceClass || null;
    if (id.indexOf('sensor.') === 0 && classe === 'battery' && !g.batterie) { if (nombre(st && st.state) != null) g.batterie = { id, niveau: nombre(st.state) }; return; }
    const c = lectureCharge(id, st, classe);
    // Deux frères qui se contredisent : « en charge » l'emporte — se taire vaut mieux qu'une fausse alerte.
    if (c != null) g.charge = g.charge === true ? true : c;
  });
  const out = [];
  parAppareil.forEach((g) => {
    if (!g.batterie || g.charge !== false || g.batterie.niveau >= seuil) return;
    const st = S[g.batterie.id];
    out.push({ appareil: g.appareil, nom: g.nom || (st && st.attributes && st.attributes.friendly_name) || g.batterie.id, niveau: Math.round(g.batterie.niveau), id: g.batterie.id });
  });
  return out.sort((a, b) => a.niveau - b.niveau || comparerTextes(a.nom, b.nom));
}

/** Les lignes du rail des administrateurs : les props de `LigneMoment` — [{ cle, icone, rgb, nom, sous }]. */
export function lignesTablettes(S, index) {
  return tablettesBasses(S, index).map(t => ({
    cle: 'admin:tablette:' + t.appareil, icone: 'tablet', rgb: 'var(--o-warn2-rgb)',
    nom: t.nom, sous: tr('{n}\u00a0%, pas sur secteur', { n: t.niveau }),
  }));
}
