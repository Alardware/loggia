/* ── Faut-il aérer maintenant ? (lot E, ADR 0407, C12) ──────────────────────────────────────────────────────────────────────
 *
 * Une phrase dans la fiche de confort d'une pièce : « Aérez 10 min : CO₂ à 1 300 ppm, l'air dehors est bon », « Pas idéal : pluie
 * dans 15 min · 5 min au plus », « Pas maintenant : orage, rafales à 85 km/h ». Elle croise ce que la pièce demande avec ce que le
 * dehors permet ; rien n'est affirmé sans donnée du dehors.
 *
 * 1. Une RAISON D'OUVRIR : la zone « aérez » de la pièce, aux seuils de Loggia (confort.js) — le CO₂ dès « Moyen » ; l'humidité dès
 *    « Humide », SEULEMENT si l'air du dehors est plus sec en humidité ABSOLUE (grammes d'eau par m³, formule de Magnus) : un air
 *    du dehors plus chargé en eau n'assèche rien, il dit « Pas maintenant ». Sans la température de la pièce, pas de comparaison,
 *    pas de raison d'humidité. Sans raison d'ouvrir : rien (la fiche dit déjà que la pièce va bien).
 * 2. Des raisons d'ATTENDRE, chacune seulement si sa donnée existe, PRUDENTE (« Pas idéal » : une aération courte) ou BLOQUANTE
 *    (« Pas maintenant ») :
 *    - l'air du dehors (son rang sur une échelle connue, airdehors.js) : médiocre = prudent, mauvais = bloquant ;
 *    - le pollen du jour : élevé = prudent, très élevé et au-delà = bloquant ;
 *    - la pluie de l'heure de Météo-France : en cours, ou dans 30 minutes au plus = prudent ; sans elle, la condition de l'entité
 *      météo (pluie, neige) = prudent ; averses fortes, orage, grêle, temps exceptionnel = bloquant ;
 *    - une foudre de moins de 30 minutes (foudre.js) = bloquant ;
 *    - le vent : 40 km/h prudent, 60 bloquant ; les rafales : 60 prudent, 80 bloquant — l'unité de l'entité ramenée au km/h ;
 *    - la chaleur : plus chaud dehors que dedans et 30 °C dehors = bloquant ; plus chaud dehors et 25 °C dedans = prudent.
 * 3. La durée : 10 minutes, 15 quand le CO₂ est « Élevé » ou pire ; 5 au plus quand c'est « Pas idéal » ou qu'il fait moins de
 *    5 °C dehors.
 * 4. « L'air dehors est bon » ne se dit que si un indice de l'air le dit (son meilleur rang).
 * 5. Sans entité météo : rien. Entité météo muette : « Pas de mesure du dehors », jamais un air supposé bon.
 *
 * Chargé à la demande avec la fiche de confort ; `conseilAerer` est pur, `dehorsDeLaMaison` lit ce que la maison publie.
 */
import { tr } from './i18n.js';
import { nombre } from './format.js';
import { versKmh, versCelsius } from './unites.js';
import { zoneMesure } from './confort.js';
import { capteursMeteo, pluieDansLheure, nombreOuNull } from './meteo.js';
import { weatherEntity } from './wxutil.jsx';
import { airDuDehors, pollensDuDehors } from './airdehors.js';
import { capteursFoudre, foudreProche, foudreRecente } from './foudre.js';

/** L'humidité absolue de l'air, en g/m³ (formule de Magnus) : `t` en °C, `hr` en % ; null sans les deux. */
export function humiditeAbsolue(t, hr) {
  const T = nombreOuNull(t), H = nombreOuNull(hr);
  if (T == null || H == null) return null;
  return 6.112 * Math.exp((17.67 * T) / (T + 243.5)) * H * 2.1674 / (273.15 + T);
}

/* Les crans de l'air du dehors, par échelle : le premier rang « médiocre » (prudent) et le premier « mauvais » (bloquant) ; et
 * jusqu'où l'air se dit bon. Une échelle absente ne compte pas. ATMO et l'AQI de l'EPA : 3 et 4 (101 et 151) ; le CAQI européen et
 * l'indice de Google, qui ont un rang de plus en tête (« Excellent ») : leur quatrième et leur cinquième. */
const CRANS_AIR = {
  atmo: [2, 3, 0], epa: [2, 3, 0], epa_choix: [2, 3, 0], accuweather: [2, 3, 0], caqi: [3, 4, 1], uaqi: [3, 4, 1],
};
// Les conditions de l'entité météo qui font attendre : prudentes, puis bloquantes.
const CIEL_PRUDENT = { rainy: () => tr('il pleut'), snowy: () => tr('il neige'), 'snowy-rainy': () => tr('pluie et neige') };
const CIEL_BLOQUANT = { pouring: () => tr('averses fortes'), lightning: () => tr('orage'), 'lightning-rainy': () => tr('orage'), hail: () => tr('grêle'), exceptional: () => tr('temps exceptionnel') };
const SEUILS_VENT = [40, 60];
const SEUILS_RAFALES = [60, 80];
export const DUREE_AERER = 10;
const PLUIE_PROCHE_MIN = 30;

/**
 * Le conseil d'aérer : `{ verdict, texte }` — `verdict` 'oui' (« Aérez 10 min : … »), 'court' (« Pas idéal : … · 5 min au plus »),
 * 'non' (« Pas maintenant : … ») ou 'muet' (« Pas de mesure du dehors ») ; null quand la pièce ne demande rien, ou sans entité
 * météo.
 *  - `piece` : `{ co2, hum, temp }`, la température en °C ;
 *  - `dehors` : null sans entité météo, `{ muet: true }` quand elle ne répond pas, sinon `{ etat, temp, hum, vent, rafale, unite }`
 *    (la température en °C, le vent et les rafales dans l'unité `unite` de l'entité) ;
 *  - `air` : ce que rend `airDuDehors` ; `pollen` : ce que rend `pollensDuDehors` ; `pluie` : ce que rend `pluieDansLheure` ;
 *    `foudre` : vrai pour une foudre de moins de 30 minutes.
 */
export function conseilAerer({ piece = {}, dehors = null, air = null, pollen = null, pluie = null, foudre = false } = {}) {
  const zc = zoneMesure('co2', piece.co2);
  const zh = zoneMesure('hum', piece.hum);
  const ouvrir = [];
  if (zc && zc.i >= 2) ouvrir.push(tr('CO₂ à {n} ppm', { n: nombre(piece.co2, 0) }));
  const humide = !!(zh && zh.i >= 6);
  if (!ouvrir.length && !humide) return null;
  if (!dehors) return null;
  if (dehors.muet) return { verdict: 'muet', texte: tr('Pas de mesure du dehors : rien à conseiller pour aérer.') };
  // L'humidité : une raison seulement si le dehors est plus sec en humidité absolue ; plus humide dehors, il faut attendre.
  const absDedans = humiditeAbsolue(piece.temp, piece.hum);
  const absDehors = humiditeAbsolue(dehors.temp, dehors.hum);
  let plusHumideDehors = false;
  if (humide && absDedans != null && absDehors != null) {
    if (absDehors < absDedans) ouvrir.push(tr('humidité à {n} %', { n: nombre(piece.hum, 0) }));
    else plusHumideDehors = true;
  }
  if (!ouvrir.length) return plusHumideDehors ? { verdict: 'non', texte: tr('Pas maintenant : l’air dehors est plus humide.') } : null;

  const prudent = [], bloquant = [];
  const crans = air && air.rang ? CRANS_AIR[air.echelle] : null;
  if (crans && air.rang.i >= crans[1]) bloquant.push(tr('air du dehors mauvais'));
  else if (crans && air.rang.i >= crans[0]) prudent.push(tr('air du dehors médiocre'));
  // Le pollen : élevé, puis très élevé — l'avant-dernier et le dernier tiers de son échelle (6 rangs chez Atmo France, 5 sinon).
  const rp = pollen && pollen.rang;
  if (rp && rp.i >= rp.n - 2) bloquant.push(tr('pollen très élevé'));
  else if (rp && rp.i >= rp.n - 3) prudent.push(tr('pollen élevé'));
  const procheDit = !!(pluie && pluie.dans != null && pluie.dans <= PLUIE_PROCHE_MIN);
  if (procheDit) prudent.push(pluie.dans > 0 ? tr('pluie dans {n} min', { n: pluie.dans }) : tr('pluie en cours'));
  const etat = String(dehors.etat || '');
  if (CIEL_BLOQUANT[etat]) bloquant.push(CIEL_BLOQUANT[etat]());
  else if (CIEL_PRUDENT[etat] && !procheDit) prudent.push(CIEL_PRUDENT[etat]());
  if (foudre) bloquant.push(tr('foudre récente'));
  const u = dehors.unite || 'km/h';
  const vent = nombreOuNull(dehors.vent), rafale = nombreOuNull(dehors.rafale);
  const ecrit = (v) => Math.round(v) + ' ' + u;
  const kv = vent == null ? null : versKmh(vent, u), kr = rafale == null ? null : versKmh(rafale, u);
  if (kv != null && kv >= SEUILS_VENT[1]) bloquant.push(tr('vent à {v}', { v: ecrit(vent) }));
  else if (kv != null && kv >= SEUILS_VENT[0]) prudent.push(tr('vent à {v}', { v: ecrit(vent) }));
  if (kr != null && kr >= SEUILS_RAFALES[1]) bloquant.push(tr('rafales à {v}', { v: ecrit(rafale) }));
  else if (kr != null && kr >= SEUILS_RAFALES[0]) prudent.push(tr('rafales à {v}', { v: ecrit(rafale) }));
  const tIn = nombreOuNull(piece.temp), tOut = nombreOuNull(dehors.temp);
  if (tIn != null && tOut != null && tOut > tIn) {
    if (tOut >= 30) bloquant.push(tr('plus chaud dehors qu’à l’intérieur'));
    else if (tIn >= 25) prudent.push(tr('plus chaud dehors qu’à l’intérieur'));
  }

  if (bloquant.length) return { verdict: 'non', texte: tr('Pas maintenant : {raisons}', { raisons: [...bloquant, ...prudent].slice(0, 3).join(', ') }) };
  const froid = tOut != null && tOut < 5;
  if (prudent.length) return { verdict: 'court', texte: tr('Pas idéal : {raisons} · {n} min au plus', { raisons: prudent.slice(0, 3).join(', '), n: 5 }) };
  const n = froid ? 5 : zc && zc.i >= 3 ? DUREE_AERER + 5 : DUREE_AERER;
  const bon = crans && air.rang.i <= crans[2];
  const raisons = [...ouvrir, ...(bon ? [tr('l’air dehors est bon')] : []), ...(froid ? [tr('il fait froid dehors')] : [])];
  return { verdict: 'oui', texte: tr('Aérez {n} min : {raisons}', { n, raisons: raisons.join(', ') }) };
}

/**
 * Ce que la maison sait du dehors, pour `conseilAerer` : l'entité météo (sa condition, sa température en °C, son humidité, son
 * vent et ses rafales dans son unité), l'air et le pollen à échelle connue, la pluie de l'heure de Météo-France de la même ville,
 * et les capteurs de la foudre. `meta(id)` : ce que l'index sait d'une entité.
 */
export function dehorsDeLaMaison(hass, meta, maintenant = Date.now()) {
  const S = (hass && hass.states) || {};
  const id = weatherEntity(hass);
  const st = id ? S[id] : null;
  let dehors = null, pluie = null;
  if (st && (st.state === 'unavailable' || st.state === 'unknown')) dehors = { muet: true };
  else if (st) {
    const a = st.attributes || {};
    const uT = /F/.test(String(a.temperature_unit || '')) ? 'F' : 'C';
    const t = nombreOuNull(a.temperature);
    dehors = { etat: st.state, temp: t == null ? null : versCelsius(t, uT), hum: nombreOuNull(a.humidity), vent: nombreOuNull(a.wind_speed), rafale: nombreOuNull(a.wind_gust_speed), unite: a.wind_speed_unit || 'km/h' };
    const cm = capteursMeteo(S, id, meta);
    pluie = pluieDansLheure(cm.pluie_heure ? S[cm.pluie_heure] : null, maintenant);
  }
  return { dehors, pluie, air: airDuDehors(S, meta), pollen: pollensDuDehors(S, meta), foudreIds: capteursFoudre(S, meta) };
}

/** La foudre récente pour le conseil : vraie quand le dernier impact connu (`impact`, ms) a moins de 30 minutes et que les capteurs
 *  disent encore une distance. */
export const foudrePourAerer = (S, foudreIds, impact, maintenant = Date.now()) => foudreRecente(foudreProche(S, foudreIds, impact, maintenant), maintenant);
