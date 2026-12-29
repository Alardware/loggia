/* Ce que la galerie de cartes montre dans ses aperçus (24/12, audit des utilisateurs, U14 ; ADR 0418) : un vrai appareil de la
 * maison quand il y en a un, sinon la maison d'exemple de la Bibliothèque — qui RÉPOND, elle : une courbe, un journal et un
 * agenda vides avaient l'air cassés. Pur : ni React, ni Home Assistant. */
import { sansAccents } from '../outils.js';

const JOUR = 24 * 3600e3;
const vivant = (st) => !!st && st.state !== 'unavailable' && st.state !== 'unknown';
const domaine = (id) => String(id).split('.')[0];
const chiffre = (st) => st.state !== '' && Number.isFinite(Number(st.state));

// Ce qui se reconnaît le mieux d'abord ; le reste ne sert que de dernier recours.
const ORDRE = ['light', 'cover', 'climate', 'media_player', 'switch', 'fan', 'lock', 'vacuum'];
// Un capteur qui raconte quelque chose : jamais une pile ni un signal radio.
const MESURES = ['temperature', 'humidity', 'carbon_dioxide', 'power'];

/** L'entité que montre la carte `t`, ou null. `accepte(id, t)` : la carte sait la dessiner ; `cachee(id)` : masquée, désactivée,
 *  de réglage — on ne la pose pas en exemple. */
export function vraiAppareil(t, S, { accepte, cachee = () => false, maintenant = Date.now() } = {}) {
  const ids = Object.keys(S || {}).filter(id => vivant(S[id]) && accepte(id, t) && !cachee(id));
  if (t === 'graph' || t === 'chiffre') {
    const rang = (id) => MESURES.indexOf((S[id].attributes || {}).device_class);
    return ids.filter(id => domaine(id) === 'sensor' && rang(id) >= 0 && chiffre(S[id])).sort((a, b) => rang(a) - rang(b))[0] || null;
  }
  if (t === 'journal') {
    // Le dernier qui a bougé, dans la journée : son journal a de quoi se lire.
    const quand = (id) => Date.parse(S[id].last_changed) || 0;
    return ids.filter(id => ORDRE.includes(domaine(id)) && maintenant - quand(id) < JOUR).sort((a, b) => quand(b) - quand(a))[0] || null;
  }
  if (t === 'compacte' || t === 'riche' || t === 'chip') {
    const rang = (id) => ORDRE.indexOf(domaine(id));
    return ids.filter(id => rang(id) >= 0).sort((a, b) => rang(a) - rang(b))[0] || null;
  }
  return ids[0] || null;
}

/** Trois pastilles, une par famille d'appareils : la rangée de la carte « Chips (groupe) ». */
export function vraiesPastilles(S, options) {
  const pris = [];
  for (const d of ORDRE) {
    const id = Object.keys(S || {}).find(x => domaine(x) === d && vivant(S[x]) && options.accepte(x, 'chip') && !(options.cachee || (() => false))(x));
    if (id) pris.push(id);
    if (pris.length === 3) break;
  }
  return pris;
}

/** Les entrées dont le nom ou la rubrique contient ce qu'on tape, accents et majuscules oubliés ; rien de tapé : toutes. */
export function chercherCartes(entrees, q, titreDe) {
  const cherche = sansAccents(q).trim();
  return !cherche ? entrees : entrees.filter(c => sansAccents(c.lbl + ' ' + titreDe(c)).includes(cherche));
}

/* ── La maison d'exemple ── */

// Une journée ordinaire autour de la valeur du capteur : la nuit plus bas, l'après-midi plus haut.
function historique(S, id, maintenant) {
  const st = S[id];
  if (!st || !chiffre(st)) return [];
  const v = Number(st.state);
  return Array.from({ length: 48 }, (_, i) => {
    const t = maintenant - JOUR + i * (JOUR / 48);
    return { state: String(Math.round((v + Math.sin(i / 6.5) * v * 0.06) * 10) / 10), last_changed: new Date(t).toISOString() };
  });
}

function agenda(noms, maintenant) {
  const a = (jours, h) => { const d = new Date(maintenant); d.setDate(d.getDate() + jours); d.setHours(h, 0, 0, 0); return { dateTime: d.toISOString() }; };
  return [{ summary: noms[0], start: a(1, 9), end: a(1, 10) }, { summary: noms[1], start: a(2, 19), end: a(2, 21) }];
}

// [entité, état, il y a … minutes] : ce que raconte l'activité de la maison d'exemple.
const JOURNAL = [['cover.biblio', 'closed', 6], ['vacuum.biblio', 'docked', 82], ['binary_sensor.biblio_garage', 'on', 109], ['binary_sensor.biblio_porte', 'off', 240]];

/** Le `hass` des exemples : les états de la Bibliothèque, et des réponses à ce que les cartes demandent. Rien ne part. `evenements` :
 *  les deux rendez-vous de l'agenda, dans la langue de l'écran. Le journal est un abonnement : il a sa connexion, à part —
 *  la carte d'une caméra, elle, ouvrirait un direct dès qu'elle en voit une. */
export function maisonExemple(S, evenements, maintenant = Date.now()) {
  const sans = {
    states: S, connected: true, callService: () => {}, callWS: () => Promise.resolve(null),
    callApi: (_, chemin) => {
      const c = String(chemin);
      if (c.startsWith('history/period/')) return Promise.resolve([historique(S, decodeURIComponent((/filter_entity_id=([^&]+)/.exec(c) || [])[1] || ''), maintenant)]);
      return Promise.resolve(c.startsWith('calendars/') ? agenda(evenements, maintenant) : []);
    },
  };
  const lignes = (ids) => (ids && ids.length === 1
    ? [['on', 12], ['off', 95], ['on', 260]].map(([state, min]) => [ids[0], state, min])
    : JOURNAL.filter(([id]) => !ids || ids.includes(id)));
  const connection = {
    subscribeMessage: (cb, msg) => {
      cb({ events: lignes(msg && msg.entity_ids).map(([entity_id, state, min]) => ({ entity_id, state, when: (maintenant - min * 60e3) / 1000 })) });
      return Promise.resolve(() => {});
    },
  };
  return { sans, avecJournal: { ...sans, connection } };
}
