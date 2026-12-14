/* L'ambiance d'une piece, en une ligne (ADR 0029, etape 2 de la refonte).
 *
 * La carte d'une piece disait « 4 lampes allumees » ou « Tout eteint » : le
 * compte des lumieres, rien d'autre. Elle dit maintenant ce qui compte, dans
 * cet ordre :
 *   - un PROBLEME s'il y en a un : une fenetre ou une porte ouverte, un CO2
 *     au palier « charge » ;
 *   - sinon l'ACTIVITE : « 4 lumieres · TV · Chauffe » ;
 *   - sinon le CALME : « Tout est eteint ».
 * Rien d'invente : chaque mot vient d'un etat de Home Assistant, range dans
 * la piece par sa zone. Pur : pas de React, pas de Home Assistant.
 */
import { tr, trN, langue } from './i18n.js';
import { CLASSES_PORTE, CLASSES_FENETRE, SEUIL_CO2 } from './attention.js';

export const NIVEAUX_PIECE = ['probleme', 'actif', 'calme'];
/* Le probleme en orange (comme le badge CO2 « charge »), l'activite en ambre
 * (la couleur qu'avait deja « 4 lampes allumees »), le calme en retrait. */
export const COULEURS_PIECE = { probleme: 'var(--o-warn2)', actif: 'var(--o-warn)', calme: 'var(--o-text3)' };

/* Un seuil illisible, nul ou negatif (`null` ferait `ppm >= 0` : toujours eleve) retombe sur le palier d'avant. */
const seuilLu = (s) => (Number(s) > 0 ? Number(s) : SEUIL_CO2);

/** La ligne d'etat d'une piece. `medias` = [{ tv: bool }] en lecture,
 * `ouverts` = [{ famille: 'porte'|'fenetre' }]. `seuil` : le seuil de CO2 de
 * la piece s'il est regle, sinon celui de la maison (audit du 12/11, B12) — a
 * 1 400 fixes, la carte criait quand « A surveiller » et le rail se taisaient,
 * ou l'inverse. Sans lui, le palier d'avant. */
/** « 1 lumière allumée, rafraîchit » : après la virgule, la suite reprend en minuscule (audit du 10/12, H4).
 * L'allemand garde ses majuscules (ses noms en portent), un sigle aussi (« TV », « CO₂ »). */
function enListe(parties) {
  const de = langue() === 'de';
  return parties.map((p, i) => (i === 0 || de || /^\p{Lu}{2}/u.test(p) ? p : p.charAt(0).toLocaleLowerCase() + p.slice(1))).join(', ');
}

export function ambiancePiece({ lumieres = 0, lampes = null, medias = [], chauffe = false, froid = false, ouverts = [], co2 = null, seuil = SEUIL_CO2 } = {}) {
  const problemes = [];
  const liste = Array.isArray(ouverts) ? ouverts.filter(Boolean) : [];
  const portes = liste.filter(o => o.famille === 'porte').length;
  const fenetres = liste.filter(o => o.famille === 'fenetre').length;
  if (portes && fenetres) problemes.push(tr('{n} ouvrants ouverts', { n: portes + fenetres }));
  else if (fenetres) problemes.push(fenetres > 1 ? tr('{n} fenêtres ouvertes', { n: fenetres }) : tr('Fenêtre ouverte'));
  else if (portes) problemes.push(portes > 1 ? tr('{n} portes ouvertes', { n: portes }) : tr('Porte ouverte'));
  const ppm = Number(co2);
  if (co2 != null && !isNaN(ppm) && ppm >= seuilLu(seuil)) problemes.push(tr('CO₂ élevé'));
  /* Une liste à virgules, plus une chaîne de points médians (audit du 10/12, H4) : « Fenêtre ouverte, CO₂ élevé ». */
  if (problemes.length) return { niveau: 'probleme', texte: enListe(problemes), couleur: COULEURS_PIECE.probleme, icone: 'triangle-warning' };

  const actifs = [];
  const n = Number(lumieres) || 0;
  if (n > 0) actifs.push(trN(n, '{n} lumière', '{n} lumières'));
  const lecteurs = Array.isArray(medias) ? medias.filter(Boolean) : [];
  if (lecteurs.some(m => m.tv)) actifs.push(tr('TV'));
  if (lecteurs.some(m => !m.tv)) actifs.push(tr('Musique'));
  if (chauffe) actifs.push(tr('Chauffe'));
  else if (froid) actifs.push(tr('Rafraîchit'));
  if (actifs.length) return { niveau: 'actif', texte: enListe(actifs), couleur: COULEURS_PIECE.actif, icone: null };

  /* Ticket #34 : « Tout est éteint » s'affichait aussi dans une pièce SANS
   * lampe, où il n'y a rien à éteindre. `lampes` : le nombre de lumières de la
   * pièce, `null` quand l'appelant ne le sait pas (le texte d'avant). */
  const texte = lampes === 0 ? tr('Tout est calme') : tr('Tout est éteint');
  return { niveau: 'calme', texte, couleur: COULEURS_PIECE.calme, icone: null };
}

/** La meme ligne en toutes lettres, pour la carte standard de l'Accueil (sa maquette du 08/11) : « 4 lumières allumées, musique
 * en cours », « CO₂ élevé : pensez à aérer » (audit du 10/12, H4). La carte compacte garde `ambiancePiece`, plus courte. Une fenetre deja ouverte :
 * pas de conseil d'aerer. Les medias seuls se disent en bleu ; des qu'une lampe brule, l'ambre de l'activite. */
export function phrasePiece(args = {}) {
  const amb = ambiancePiece(args);
  if (amb.niveau === 'calme') return amb;
  if (amb.niveau === 'probleme') {
    const ppm = Number(args.co2);
    // Le meme seuil que la ligne courte (B12).
    const aerer = args.co2 != null && !isNaN(ppm) && ppm >= seuilLu(args.seuil) && !(Array.isArray(args.ouverts) && args.ouverts.some(Boolean));
    // Le conseil suit le constat : deux idées, un deux-points (H4).
    return aerer ? { ...amb, texte: tr('{a} : {b}', { a: amb.texte, b: tr('pensez à aérer') }) } : amb;
  }
  const { lumieres = 0, medias = [], chauffe = false, froid = false } = args;
  const n = Number(lumieres) || 0;
  const lecteurs = Array.isArray(medias) ? medias.filter(Boolean) : [];
  const parties = [];
  if (n > 0) parties.push(trN(n, '{n} lumière allumée', '{n} lumières allumées'));
  if (lecteurs.some(m => m.tv)) parties.push(tr('TV'));
  if (lecteurs.some(m => !m.tv)) parties.push(tr('Musique en cours'));
  if (chauffe) parties.push(tr('Chauffe'));
  else if (froid) parties.push(tr('Rafraîchit'));
  return { ...amb, texte: enListe(parties), couleur: n === 0 && lecteurs.length && !chauffe && !froid ? 'var(--o-accent-soft)' : amb.couleur };
}

/** Une passe sur les etats : ce que chaque zone a de vivant — lecteurs en
 * lecture (et s'ils sont une television), chauffage qui chauffe ou
 * rafraichit, portes et fenetres ouvertes. Cle = zone normalisee par `norm`
 * (celle de l'appelant, pour comparer comme lui). Une entite sans zone
 * n'appartient a aucune piece ; une entite muette ne compte pas. */
export function ambiancesParPiece(S, areaNameOf, norm = (s) => String(s || '').toLowerCase()) {
  const out = {};
  const piece = (id) => {
    const nom = typeof areaNameOf === 'function' ? areaNameOf(id) : null;
    if (!nom) return null;
    const k = norm(nom);
    return out[k] || (out[k] = { medias: [], chauffe: false, froid: false, ouverts: [] });
  };
  for (const id in (S || {})) {
    const st = S[id];
    if (!st || st.state === 'unavailable' || st.state === 'unknown') continue;
    const a = st.attributes || {};
    if (id.indexOf('media_player.') === 0) {
      if (st.state !== 'playing') continue;
      const r = piece(id); if (r) r.medias.push({ id, tv: a.device_class === 'tv' });
    } else if (id.indexOf('climate.') === 0) {
      if (a.hvac_action !== 'heating' && a.hvac_action !== 'cooling') continue;
      const r = piece(id); if (r) { if (a.hvac_action === 'heating') r.chauffe = true; else r.froid = true; }
    } else if (id.indexOf('binary_sensor.') === 0) {
      if (st.state !== 'on') continue;
      const famille = CLASSES_PORTE.indexOf(a.device_class) >= 0 ? 'porte' : CLASSES_FENETRE.indexOf(a.device_class) >= 0 ? 'fenetre' : null;
      if (!famille) continue;
      const r = piece(id); if (r) r.ouverts.push({ id, nom: a.friendly_name || id, famille });
    }
  }
  return out;
}
