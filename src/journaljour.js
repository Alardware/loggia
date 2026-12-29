/* ── Le journal de la journée (lot E, ADR 0407, C7) ─────────────────────────────────────────────────────────────────────────
 *
 * « 14:12 Sonnette · 13:40 Garage fermé · 12:05 Léa est à la maison » : ce qui s'est passé dans la maison depuis minuit, lu dans
 * le journal de Home Assistant (`logbook/get_events`, toute la maison), dans une feuille ouverte depuis « En ce moment ».
 *  - Un genre par entrée, d'après le domaine et la classe de l'entité, jamais son nom : Personnes (`person`, `device_tracker`, et
 *    la sonnette : un `event` de classe `doorbell`), Ouvertures (`lock`, `cover`, un capteur binaire de porte, de fenêtre, de
 *    porte de garage, d'ouverture), Alertes (`alarm_control_panel`, `siren`, un capteur binaire de fumée, de fuite, de gaz, de
 *    monoxyde, de sécurité, de problème, de sabotage), Appareils (le reste).
 *  - Ce qui n'est pas un événement de la maison ne s'y lit pas : automatisations, scripts, mises à jour, boutons, scènes ; les
 *    détecteurs de mouvement et de présence d'une pièce (des dizaines par jour) ; une entrée sans entité ; « indisponible ».
 *  - Les parties de la journée : nuit (avant 6 h), matin (avant 12 h), après-midi (avant 18 h), soir ; le plus récent en tête ;
 *    les répétitions qui se suivent — même entité, même état, même partie — repliées en « ×N ».
 *  - Le texte : l'état écrit par Home Assistant (le formatage de l'écran), sinon le message du journal ; jamais une valeur brute.
 * Pur : la feuille (feuillejournal.jsx) lit Home Assistant et pose les pixels.
 */
import { tr } from './i18n.js';
import { instantDe, libelleDetection } from './evenement.js';

export const GENRES_JOURNAL = ['personnes', 'ouvertures', 'alertes', 'appareils'];
const TUS = new Set(['automation', 'script', 'update', 'button', 'input_button', 'scene', 'conversation', 'tts', 'stt', 'logbook', 'system_log']);
const BRUIT = new Set(['motion', 'occupancy', 'presence', 'moving', 'vibration', 'sound']);
const OUVERTURES = new Set(['door', 'window', 'garage_door', 'opening']);
const ALERTES = new Set(['smoke', 'moisture', 'gas', 'carbon_monoxide', 'safety', 'problem', 'tamper']);
const MUETS = new Set(['unavailable', 'unknown']);
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;
// Les icônes de la maison, par genre ; la sonnette a la sienne.
const ICONES_JOURNAL = { personnes: 'user', ouvertures: 'door-open', alertes: 'triangle-warning', appareils: 'bulb', sonnette: 'bell' };
/** L'icône d'une entrée : d'après le domaine, la classe et l'état (ouvert ou fermé), sinon celle de son genre. */
export function iconeJournal(id, classe, etat, genre) {
  const dom = String(id || '').split('.')[0];
  if (dom === 'lock') return etat === 'locked' ? 'lock' : 'unlock';
  if (dom === 'cover') return classe === 'garage' || classe === 'gate' ? classe : 'blinds';
  if (dom === 'alarm_control_panel') return 'shield-check';
  if (dom === 'binary_sensor' && OUVERTURES.has(classe)) return etat === 'off' ? 'door-closed' : 'door-open';
  if (classe === 'smoke' || classe === 'gas' || classe === 'carbon_monoxide') return 'smoke';
  if (classe === 'moisture') return 'raindrops';
  if (dom === 'switch') return 'plug';
  return ICONES_JOURNAL[genre] || 'bulb';
}

/** L'état écrit par Loggia quand Home Assistant ne l'écrit pas (sans son formatage) : les états courants de la maison, dans la
 *  langue de l'écran ; null pour les autres. */
export function etatParDefaut(id, etat, classe = null) {
  const dom = String(id || '').split('.')[0];
  const e = String(etat == null ? '' : etat);
  if (dom === 'person' || dom === 'device_tracker') return e === 'home' ? tr('À la maison') : e === 'not_home' ? tr('Absent') : e || null;
  if (dom === 'lock') return { locked: tr('Verrouillé'), unlocked: tr('Déverrouillé') }[e] || null;
  if (dom === 'cover') return { open: tr('Ouvert'), closed: tr('Fermé'), opening: tr('Ouverture'), closing: tr('Fermeture') }[e] || null;
  if (dom === 'alarm_control_panel') return e === 'disarmed' ? tr('Désarmée') : e === 'triggered' ? tr('Déclenchée') : e.indexOf('armed_') === 0 ? tr('Armée') : null;
  if (dom === 'binary_sensor' && OUVERTURES.has(classe)) return e === 'on' ? tr('Ouvert') : e === 'off' ? tr('Fermé') : null;
  if (dom === 'binary_sensor' && ALERTES.has(classe)) return e === 'on' ? tr('Détecté') : e === 'off' ? tr('Normal') : null;
  return e === 'on' ? tr('Allumé') : e === 'off' ? tr('Éteint') : null;
}

/** Le genre d'une entrée : 'personnes', 'ouvertures', 'alertes', 'appareils' — ou null pour ce qui ne se lit pas dans le journal.
 *  `classe` : la classe de l'entité (son index, sinon ses attributs). */
export function genreJournal(id, classe = null) {
  const dom = String(id || '').split('.')[0];
  if (!id || !dom || TUS.has(dom)) return null;
  if (dom === 'person' || dom === 'device_tracker') return 'personnes';
  if (dom === 'event') return classe === 'doorbell' ? 'personnes' : 'appareils';
  if (dom === 'lock' || dom === 'cover') return 'ouvertures';
  if (dom === 'alarm_control_panel' || dom === 'siren') return 'alertes';
  if (dom === 'binary_sensor') {
    if (BRUIT.has(classe)) return null;
    if (OUVERTURES.has(classe)) return 'ouvertures';
    if (ALERTES.has(classe)) return 'alertes';
  }
  return 'appareils';
}

/** La partie de la journée d'un instant : 'nuit', 'matin', 'apresmidi', 'soir'. */
export function partieDe(ms) {
  const h = new Date(ms).getHours();
  return h < 6 ? 'nuit' : h < 12 ? 'matin' : h < 18 ? 'apresmidi' : 'soir';
}
export const PARTIES_DU_JOUR = () => ({ nuit: tr('Nuit'), matin: tr('Matin'), apresmidi: tr('Après-midi'), soir: tr('Soir') });

/**
 * Les entrées lisibles : `[{ cle, id, quand, genre, nom, texte, icone, partie, fois }]`, le plus récent en tête, les répétitions
 * repliées. `entrees` : la réponse de `logbook/get_events` ; `S` : les états (nom, classe, formatage) ; `meta(id)` : l'index ;
 * `ecrire(id, etat)` : l'état écrit par Home Assistant (null sans formatage).
 */
export function lignesJournal(entrees, { S = {}, meta = null, ecrire = null } = {}) {
  const out = [];
  (Array.isArray(entrees) ? entrees : []).forEach((e, k) => {
    if (!e || !e.entity_id) return;
    const etat = e.state == null ? null : String(e.state);
    if (etat != null && MUETS.has(etat)) return;
    const st = S[e.entity_id] || null;
    const m = typeof meta === 'function' ? meta(e.entity_id) : null;
    const classe = (m && m.deviceClass) || (st && st.attributes && st.attributes.device_class) || null;
    const genre = genreJournal(e.entity_id, classe);
    const quand = instantDe(e.when);
    if (!genre || quand == null) return;
    // Un `event` a pour état l'instant où il a eu lieu : la sonnette se dit « Sonnette », un autre « Événement », jamais une date.
    const evenement = e.entity_id.indexOf('event.') === 0;
    const sonnette = evenement && classe === 'doorbell';
    const brut = etat != null && !evenement && !INSTANT.test(etat) ? etat : null;
    const nom = e.name || (st && st.attributes && st.attributes.friendly_name) || (m && m.name) || e.entity_id;
    const ecrit = brut != null && typeof ecrire === 'function' ? ecrire(e.entity_id, brut) : null;
    const texte = sonnette ? libelleDetection('sonnette') : ecrit || (brut != null ? etatParDefaut(e.entity_id, brut, classe) : null) || e.message || (evenement ? tr('Événement') : brut);
    if (!texte) return;
    out.push({ cle: e.entity_id + '|' + quand + '|' + k, id: e.entity_id, quand, genre, nom, texte, icone: sonnette ? ICONES_JOURNAL.sonnette : iconeJournal(e.entity_id, classe, etat, genre), partie: partieDe(quand), fois: 1 });
  });
  out.sort((a, b) => b.quand - a.quand);
  // Les répétitions qui se suivent : la plus récente garde sa place, et compte les autres.
  const plie = [];
  out.forEach(l => {
    const p = plie[plie.length - 1];
    if (p && p.id === l.id && p.texte === l.texte && p.partie === l.partie) p.fois += 1;
    else plie.push(l);
  });
  return plie;
}

/** Les entrées par partie de la journée, dans l'ordre de la liste (le plus récent en tête) : `[{ partie, lignes }]`. */
export function parParties(lignes) {
  const out = [];
  (lignes || []).forEach(l => {
    const p = out[out.length - 1];
    if (p && p.partie === l.partie) p.lignes.push(l);
    else out.push({ partie: l.partie, lignes: [l] });
  });
  return out;
}

/* Une alerte encore active : la porte du capteur binaire ouverte au danger, l'alarme qui sonne, la sirène qui hurle. */
const ACTIVE = (id, etat) => (id.indexOf('alarm_control_panel.') === 0 ? etat === 'triggered' : etat === 'on');
/** Les alertes du journal encore actives (leur état actuel), une fois chacune. */
export function alertesActives(lignes, S = {}) {
  const ids = new Set();
  (lignes || []).forEach(l => { if (l.genre === 'alertes' && S[l.id] && ACTIVE(l.id, String(S[l.id].state))) ids.add(l.id); });
  return [...ids];
}
