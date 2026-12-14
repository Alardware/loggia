/* ── Demain : férié, vacances, jour non travaillé (lot E, ADR 0407, C8) ─────────────────────────────────────────────────────
 *
 * Une ligne dans la carte Agenda du rail, le soir ou un jour non travaillé seulement : « Demain : férié · Assomption »,
 * « Vacances : retour dans 7 jours », « Demain : week-end », « Demain : jour non travaillé ». Jamais un lundi-vendredi deviné.
 *
 * Les sources, chacune facultative, reconnues à leur PLATEFORME, jamais à leur nom :
 *  - les jours fériés : un calendrier de l'intégration Holiday (`holiday`) ; un de ses événements couvre demain ;
 *  - le jour ouvré : un capteur binaire de l'intégration Workday (`workday`) — son attribut `workdays` (les jours de la semaine
 *    travaillés : mon … sun) dit le week-end ; « demain est-il ouvré ? » se lit dans son état quand son décalage
 *    (`days_offset`) vaut 1, sinon par son action `workday.check_date` (avec réponse), gardée six heures ;
 *  - les vacances : le calendrier choisi dans la feuille de l'agenda (« Calendrier des vacances », `loggia_cal_vacances`, vide
 *    par défaut) — aucune plateforme ne dit des vacances, et un nom ne se devine pas. L'événement le plus long qui couvre demain ;
 *    le retour est son dernier jour, exclu.
 * Dans l'ordre : férié, vacances, week-end, jour non travaillé ; sinon rien (un jour ordinaire n'a rien à dire).
 * Le moment : à partir de 17 h, ou toute la journée quand AUJOURD'HUI n'est pas un jour travaillé — selon `workdays` s'il y a un
 * capteur Workday, sinon samedi et dimanche (le moment d'afficher, pas une affirmation sur demain).
 */
import { tr, trN } from './i18n.js';
import { evenementsDuJour, debutDe, finDe, ecartJours, jourPlus } from './agenda.js';

const PLATEFORME_FERIES = 'holiday';
const PLATEFORME_OUVRE = 'workday';
export const CLE_VACANCES = 'loggia_cal_vacances';
export const HEURE_DU_SOIR = 17;
const JOURS_HA = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const visible = (m) => !!(m && !m.hidden && !m.disabled);

/** Les sources de « demain » : `{ ouvre, feries }` — le capteur Workday (le premier, dans l'ordre des identifiants) et les
 *  calendriers Holiday, visibles. `meta(id)` : ce que l'index sait d'une entité. */
export function sourcesDemain(S, meta) {
  const ids = Object.keys(S || {}).sort();
  const de = (pl, dom) => ids.filter(id => id.indexOf(dom + '.') === 0 && typeof meta === 'function' && visible(meta(id)) && meta(id).platform === pl);
  return { ouvre: de(PLATEFORME_OUVRE, 'binary_sensor')[0] || null, feries: de(PLATEFORME_FERIES, 'calendar') };
}

/** Un jour travaillé selon l'attribut `workdays` du capteur Workday : true, false, ou null sans attribut lisible. */
export function jourTravaille(workdays, jour) {
  if (!Array.isArray(workdays) || !workdays.length) return null;
  return workdays.map(x => String(x).toLowerCase()).indexOf(JOURS_HA[jour.getDay()]) >= 0;
}

/** Faut-il dire demain maintenant ? À partir de 17 h, ou quand aujourd'hui n'est pas travaillé. */
export function momentDeDemain(maintenant, workdays = null) {
  const d = new Date(maintenant);
  if (d.getHours() >= HEURE_DU_SOIR) return true;
  const t = jourTravaille(workdays, d);
  return t == null ? d.getDay() === 0 || d.getDay() === 6 : !t;
}

/* L'événement le plus long qui couvre un jour. */
const plusLong = (evts, jour) => evenementsDuJour(evts, jour)
  .reduce((m, e) => (!m || finDe(e) - debutDe(e) > finDe(m) - debutDe(m) ? e : m), null);

/**
 * La ligne de demain : `{ genre, texte }` — 'ferie', 'vacances', 'weekend', 'conge' — ou null.
 *  - `feries` : les événements des calendriers Holiday ; `vacances` : ceux du calendrier des vacances ;
 *  - `workdays` : l'attribut du capteur Workday ; `ouvre` : demain est-il ouvré selon lui (true, false, null : on ne sait pas).
 */
export function ligneDemain({ maintenant = Date.now(), feries = null, vacances = null, workdays = null, ouvre = null } = {}) {
  const auj = jourPlus(new Date(maintenant), 0);
  const demain = jourPlus(auj, 1);
  const f = plusLong(feries || [], demain);
  if (f) return { genre: 'ferie', texte: f.summary ? tr('Demain : férié · {nom}', { nom: String(f.summary).trim() }) : tr('Demain : férié') };
  const v = plusLong(vacances || [], demain);
  if (v) {
    // Le retour : le dernier jour de l'événement, exclu (une journée entière finit le lendemain à minuit).
    const fin = finDe(v);
    const n = Math.max(1, ecartJours(auj, fin));
    return { genre: 'vacances', texte: trN(n, 'Vacances : retour dans {n} jour', 'Vacances : retour dans {n} jours') };
  }
  if (jourTravaille(workdays, demain) === false) return { genre: 'weekend', texte: tr('Demain : week-end') };
  if (ouvre === false) return { genre: 'conge', texte: tr('Demain : jour non travaillé') };
  return null;
}

/** La date d'un jour au format de `workday.check_date` : AAAA-MM-JJ, à l'heure locale. */
export function dateIso(jour) {
  const p = (n) => String(n).padStart(2, '0');
  return jour.getFullYear() + '-' + p(jour.getMonth() + 1) + '-' + p(jour.getDate());
}

/** La réponse de `workday.check_date` : `{ <capteur>: { workday: bool } }` ; null si elle ne dit rien de ce capteur. */
export function lireOuvre(reponse, id) {
  const r = reponse && reponse.response ? reponse.response : reponse;
  const x = r && typeof r === 'object' ? r[id] : null;
  return x && typeof x.workday === 'boolean' ? x.workday : null;
}
