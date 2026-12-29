/* ── « Annuler » ne désarme pas, et il le dit (24/12, U2 de l'audit ; ADR 0417) ──
 *
 * « Je pars » éteint, baisse les volets et arme l'alarme. « Annuler » remettait tout sauf l'alarme — une règle voulue
 * (annuler.js) : on ne désarme pas d'un geste de rattrapage —, mais rien ne le disait : on croyait avoir tout annulé, et la
 * sirène partait en remontant. La règle reste ; le bandeau dit « Annulé · l'alarme reste armée » et propose « Désarmer »,
 * qui demande le code quand le panneau l'exige (`chrome/suitealarme.jsx`).
 *
 * Avant un geste groupé, on retient les panneaux DÉSARMÉS ; après « Annuler », ceux d'entre eux qui s'arment ou sont armés
 * sont l'affaire de ce geste. Une alarme déjà armée avant lui ne se propose jamais. Pur, sauf l'ordre de désarmer. */
import { commanderService } from './actions.js';

const DOMAINE = 'alarm_control_panel';
/** Le temps où l'on regarde encore après « Annuler » : un scénario arme parfois en dernier, quelques secondes plus tard. */
export const SUIVI_MS = 15000;
/** Le temps où « Désarmer » reste proposé ; il part plus tôt si l'alarme se désarme. */
export const OFFRE_MS = 30000;
/** Le pas de la lecture, pendant ce temps seulement. */
export const PAS_MS = 500;

/** Les panneaux désarmés, avant le geste : `[id]`. */
export function alarmesDesarmees(S) {
  return Object.keys(S || {}).filter(id => id.split('.')[0] === DOMAINE && S[id] && S[id].state === 'disarmed');
}

const enCours = (etat) => etat === 'arming' || etat === 'pending';
const armee = (etat) => enCours(etat) || etat === 'triggered' || /^armed_/.test(String(etat));

/** Ceux de `ids` que le geste a armés : `{ ids, enCours, code }`, ou null. `enCours` : ils s'arment encore ; `code` : l'un en veut un. */
export function alarmesRestees(ids, S) {
  const la = (ids || []).filter(id => S && S[id] && armee(S[id].state));
  if (!la.length) return null;
  return { ids: la, enCours: la.every(id => enCours(S[id].state)), code: la.some(id => !!(S[id].attributes || {}).code_format) };
}

/** Désarmer, par le service que la carte de l'alarme appelle ; un refus se dit au bandeau des refus, comme pour elle. */
export function desarmer(hass, ids, code = null) {
  return Promise.all((ids || []).map(id => commanderService(hass, id, DOMAINE, 'alarm_disarm', { entity_id: id, ...(code ? { code } : {}) })));
}
