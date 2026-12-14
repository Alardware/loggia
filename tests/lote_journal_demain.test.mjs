// Lot E (ADR 0407) : le journal de la journée (C7) et la ligne « demain » de l'agenda (C8) — chaque règle avec son cas, et la
// démo qui les porte.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { genreJournal, partieDe, lignesJournal, parParties, alertesActives, etatParDefaut, iconeJournal, GENRES_JOURNAL } = await import('../src/journaljour.js');
const { sourcesDemain, jourTravaille, momentDeDemain, ligneDemain, dateIso, lireOuvre, CLE_VACANCES, HEURE_DU_SOIR } = await import('../src/demain.js');
const { genreDuJour, genresDesCalendriers } = await import('../src/feuilleagenda.jsx');
const { setLoggiaState } = await import('../src/state.js');
const { journalMaisonDemo, ouvreDemo } = await import('../src/demo.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const A = (h, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const ev = (h, m, entity_id, state, plus = {}) => ({ when: A(h, m) / 1000, entity_id, state, ...plus });

test('C7 — un genre par entrée, d’après le domaine et la classe, jamais le nom', () => {
  assert.deepEqual(GENRES_JOURNAL, ['personnes', 'ouvertures', 'alertes', 'appareils']);
  assert.equal(genreJournal('person.a'), 'personnes');
  assert.equal(genreJournal('device_tracker.t'), 'personnes');
  assert.equal(genreJournal('event.s', 'doorbell'), 'personnes');
  assert.equal(genreJournal('event.c'), 'appareils');
  assert.equal(genreJournal('lock.p'), 'ouvertures');
  assert.equal(genreJournal('cover.g', 'garage'), 'ouvertures');
  for (const c of ['door', 'window', 'garage_door', 'opening']) assert.equal(genreJournal('binary_sensor.x', c), 'ouvertures', c);
  for (const c of ['smoke', 'moisture', 'gas', 'carbon_monoxide', 'safety', 'problem', 'tamper']) assert.equal(genreJournal('binary_sensor.x', c), 'alertes', c);
  assert.equal(genreJournal('alarm_control_panel.m'), 'alertes');
  assert.equal(genreJournal('siren.s'), 'alertes');
  assert.equal(genreJournal('light.l'), 'appareils');
  assert.equal(genreJournal('binary_sensor.x'), 'appareils');
  // Ce qui n'est pas un événement de la maison.
  for (const id of ['automation.a', 'script.s', 'update.u', 'button.b', 'scene.s', 'input_button.b']) assert.equal(genreJournal(id), null, id);
  for (const c of ['motion', 'occupancy', 'presence']) assert.equal(genreJournal('binary_sensor.x', c), null, c);
  assert.equal(genreJournal(''), null);
  assert.equal(genreJournal(null), null);
});

test('C7 — l’icône : le domaine, la classe et l’état, sinon le genre', () => {
  assert.equal(iconeJournal('lock.p', null, 'locked', 'ouvertures'), 'lock');
  assert.equal(iconeJournal('lock.p', null, 'unlocked', 'ouvertures'), 'unlock');
  assert.equal(iconeJournal('cover.g', 'garage', 'open', 'ouvertures'), 'garage');
  assert.equal(iconeJournal('cover.v', 'shutter', 'open', 'ouvertures'), 'blinds');
  assert.equal(iconeJournal('binary_sensor.f', 'window', 'on', 'ouvertures'), 'door-open');
  assert.equal(iconeJournal('binary_sensor.f', 'smoke', 'on', 'alertes'), 'smoke');
  assert.equal(iconeJournal('binary_sensor.f', 'moisture', 'on', 'alertes'), 'raindrops');
  assert.equal(iconeJournal('alarm_control_panel.m', null, 'disarmed', 'alertes'), 'shield-check');
  assert.equal(iconeJournal('switch.p', null, 'on', 'appareils'), 'plug');
  assert.equal(iconeJournal('person.a', null, 'home', 'personnes'), 'user');
  assert.equal(iconeJournal('binary_sensor.t', 'tamper', 'on', 'alertes'), 'triangle-warning');
});

test('C7 — les parties de la journée : nuit avant 6 h, matin avant 12 h, après-midi avant 18 h, soir', () => {
  assert.deepEqual([[5, 59], [6, 0], [11, 59], [12, 0], [17, 59], [18, 0], [23, 59]].map(([h, m]) => partieDe(A(h, m))),
    ['nuit', 'matin', 'matin', 'apresmidi', 'apresmidi', 'soir', 'soir']);
});

test('C7 — l’état écrit par Loggia quand Home Assistant ne l’écrit pas', () => {
  assert.equal(etatParDefaut('person.a', 'home'), 'À la maison');
  assert.equal(etatParDefaut('person.a', 'not_home'), 'Absent');
  assert.equal(etatParDefaut('person.a', 'Travail'), 'Travail', 'une zone garde son nom');
  assert.equal(etatParDefaut('lock.p', 'unlocked'), 'Déverrouillé');
  assert.equal(etatParDefaut('cover.g', 'open'), 'Ouvert');
  assert.equal(etatParDefaut('alarm_control_panel.m', 'armed_night'), 'Armée');
  assert.equal(etatParDefaut('alarm_control_panel.m', 'triggered'), 'Déclenchée');
  assert.equal(etatParDefaut('binary_sensor.p', 'on', 'door'), 'Ouvert');
  assert.equal(etatParDefaut('binary_sensor.f', 'on', 'smoke'), 'Détecté');
  assert.equal(etatParDefaut('switch.s', 'off'), 'Éteint');
  assert.equal(etatParDefaut('climate.c', 'heat'), null);
});

test('C7 — les lignes : le plus récent en tête, les répétitions repliées, le bruit écarté', () => {
  const S = {
    'event.sonnette': { state: 'x', attributes: { device_class: 'doorbell', friendly_name: 'Sonnette entrée' } },
    'binary_sensor.porte': { state: 'off', attributes: { device_class: 'door', friendly_name: 'Porte' } },
    'binary_sensor.mvt': { state: 'off', attributes: { device_class: 'motion' } },
    'light.salon': { state: 'on', attributes: { friendly_name: 'Salon' } },
  };
  const entrees = [
    ev(8, 0, 'binary_sensor.porte', 'on'), ev(8, 1, 'binary_sensor.porte', 'off'),
    ev(8, 2, 'binary_sensor.mvt', 'on'), ev(8, 3, 'automation.matin', 'on'), ev(8, 4, 'light.salon', 'unavailable'),
    ev(11, 58, 'event.sonnette', new Date(A(11, 58)).toISOString()), ev(12, 2, 'event.sonnette', new Date(A(12, 2)).toISOString()),
    ev(14, 10, 'event.sonnette', new Date(A(14, 10)).toISOString()), ev(14, 12, 'event.sonnette', new Date(A(14, 12)).toISOString()),
    ev(15, 0, 'light.salon', 'on', { name: 'Lampe du salon' }), { when: 'x', entity_id: 'light.salon', state: 'off' }, { when: A(15, 1) / 1000, state: 'on' },
  ];
  const l = lignesJournal(entrees, { S });
  assert.deepEqual(l.map(x => [x.id, x.texte, x.fois, x.partie]), [
    ['light.salon', 'Allumé', 1, 'apresmidi'],
    ['event.sonnette', 'Sonnette', 3, 'apresmidi'],
    ['event.sonnette', 'Sonnette', 1, 'matin'],
    ['binary_sensor.porte', 'Fermé', 1, 'matin'],
    ['binary_sensor.porte', 'Ouvert', 1, 'matin'],
  ]);
  assert.equal(l[0].nom, 'Lampe du salon', 'le nom du journal d’abord');
  assert.equal(l[3].nom, 'Porte');
  assert.equal(l[1].icone, 'bell');
  assert.deepEqual([l[0].icone, l[3].icone, l[4].icone], ['bulb', 'door-closed', 'door-open'], 'l’icône suit le domaine, la classe et l’état');
  assert.deepEqual(parParties(l).map(p => [p.partie, p.lignes.length]), [['apresmidi', 2], ['matin', 3]]);
});

test('C7 — le texte : Home Assistant d’abord, puis Loggia, puis le message ; un événement ne se dit jamais par sa date', () => {
  const S = { 'climate.c': { state: 'heat', attributes: {} }, 'event.colis': { state: 'x', attributes: {} } };
  const ecrire = (id, etat) => (id === 'light.l' ? 'Allumée' : null);
  const l = lignesJournal([ev(9, 0, 'light.l', 'on'), ev(9, 1, 'climate.c', 'heat', { message: 'est passé en chauffe' }), ev(9, 2, 'event.colis', new Date(A(9, 2)).toISOString()),
    ev(9, 3, 'sensor.t', '2026-12-14T09:03:00+00:00')], { S, ecrire });
  // Le capteur dont l'état est un instant ne dit rien de lisible : il ne s'écrit pas.
  assert.deepEqual(l.map(x => x.texte), ['Événement', 'est passé en chauffe', 'Allumée']);
});

test('C7 — les alertes encore actives : leur état du moment, une fois chacune', () => {
  const S = { 'binary_sensor.fumee': { state: 'on', attributes: { device_class: 'smoke' } }, 'binary_sensor.fuite': { state: 'off', attributes: { device_class: 'moisture' } },
    'alarm_control_panel.m': { state: 'triggered', attributes: {} } };
  const l = lignesJournal([ev(9, 0, 'binary_sensor.fumee', 'on'), ev(9, 5, 'binary_sensor.fumee', 'off'), ev(9, 6, 'binary_sensor.fumee', 'on'),
    ev(9, 1, 'binary_sensor.fuite', 'on'), ev(9, 2, 'alarm_control_panel.m', 'triggered')], { S });
  assert.deepEqual(alertesActives(l, S).sort(), ['alarm_control_panel.m', 'binary_sensor.fumee']);
  assert.deepEqual(alertesActives(l, { ...S, 'alarm_control_panel.m': { state: 'disarmed' }, 'binary_sensor.fumee': { state: 'off' } }), []);
  // Une alarme armée veille, elle n'alerte pas : seule `triggered` compte.
  assert.deepEqual(alertesActives(l, { ...S, 'alarm_control_panel.m': { state: 'armed_away' }, 'binary_sensor.fumee': { state: 'off' } }), []);
});

test('C7 — la démo : toute la maison depuis minuit, la sonnette deux fois, les mises à jour écartées', () => {
  const t = Date.now();
  const S = {
    'event.camera_entree_sonnette': { state: 'x', attributes: { device_class: 'doorbell', friendly_name: 'Sonnette' } },
    'cover.porte_garage': { state: 'closed', attributes: { friendly_name: 'Garage' } }, 'lock.porte_entree': { state: 'locked', attributes: {} },
    'person.lea': { state: 'home', attributes: {} }, 'binary_sensor.porte_entree': { state: 'off', attributes: { device_class: 'door' } },
    'alarm_control_panel.maison': { state: 'disarmed', attributes: {} }, 'person.alex': { state: 'not_home', attributes: {} }, 'update.esphome_update': { state: 'on', attributes: {} },
  };
  const brut = journalMaisonDemo({ start_time: new Date(t - 8 * 3600000).toISOString() }, S);
  assert.ok(brut.some(e => e.entity_id === 'update.esphome_update'), 'le journal brut porte une mise à jour');
  const l = lignesJournal(brut, { S });
  assert.equal(l[0].id, 'event.camera_entree_sonnette');
  assert.equal(l[0].fois, 2);
  assert.ok(!l.some(x => x.id.indexOf('update.') === 0));
  assert.ok(l.some(x => x.genre === 'ouvertures') && l.some(x => x.genre === 'personnes') && l.some(x => x.genre === 'alertes'));
  const court = journalMaisonDemo({ start_time: new Date(t - 10 * 60000).toISOString() }, S);
  assert.ok(court.every(e => e.when * 1000 >= t - 10 * 60000), 'rien d’avant le début demandé');
});

const SAM = new Date(2026, 11, 19), LUN = new Date(2026, 11, 14), VEN = new Date(2026, 11, 18);
const OUVRES = ['mon', 'tue', 'wed', 'thu', 'fri'];
const jour = (uid, summary, de, a) => ({ uid, summary, start: { date: de }, end: { date: a } });

test('C8 — les sources : le capteur Workday et les calendriers Holiday, à leur plateforme, visibles', () => {
  const S = { 'binary_sensor.b': {}, 'binary_sensor.a': {}, 'calendar.f': {}, 'calendar.g': {}, 'calendar.cache': {}, 'calendar.perso': {} };
  const meta = (id) => ({ 'binary_sensor.a': { platform: 'workday' }, 'binary_sensor.b': { platform: 'workday' }, 'calendar.f': { platform: 'holiday' },
    'calendar.g': { platform: 'holiday' }, 'calendar.cache': { platform: 'holiday', hidden: true }, 'calendar.perso': { platform: 'local_calendar' } })[id];
  assert.deepEqual(sourcesDemain(S, meta), { ouvre: 'binary_sensor.a', feries: ['calendar.f', 'calendar.g'] });
  assert.deepEqual(sourcesDemain(S, () => null), { ouvre: null, feries: [] });
});

test('C8 — le jour travaillé selon `workdays`, et le moment de le dire : le soir ou un jour non travaillé', () => {
  assert.equal(jourTravaille(OUVRES, SAM), false);
  assert.equal(jourTravaille(OUVRES, LUN), true);
  assert.equal(jourTravaille(null, SAM), null);
  assert.equal(HEURE_DU_SOIR, 17);
  assert.equal(momentDeDemain(A(10), OUVRES), false, 'lundi matin : rien');
  assert.equal(momentDeDemain(A(17), OUVRES), true, 'lundi 17 h');
  assert.equal(momentDeDemain(new Date(2026, 11, 19, 10).getTime(), OUVRES), true, 'samedi');
  assert.equal(momentDeDemain(A(10), ['tue', 'wed']), true, 'lundi non travaillé chez lui');
  assert.equal(momentDeDemain(new Date(2026, 11, 20, 10).getTime(), null), true, 'sans Workday : le dimanche');
  assert.equal(momentDeDemain(A(10), null), false);
});

test('C8 — la ligne : férié, puis vacances, puis week-end, puis jour non travaillé ; rien un jour ordinaire', () => {
  const m = A(18);
  const noel = [jour('n', 'Noël', '2026-12-15', '2026-12-16')];
  const vac = [jour('v', 'Vacances', '2026-12-12', '2026-12-21')];
  assert.deepEqual(ligneDemain({ maintenant: m, feries: noel, vacances: vac }), { genre: 'ferie', texte: 'Demain : férié · Noël' });
  assert.equal(ligneDemain({ maintenant: m, feries: [jour('n', '', '2026-12-15', '2026-12-16')] }).texte, 'Demain : férié');
  assert.deepEqual(ligneDemain({ maintenant: m, vacances: vac }), { genre: 'vacances', texte: 'Vacances : retour dans 7 jours' });
  assert.equal(ligneDemain({ maintenant: m, vacances: [jour('v', 'V', '2026-12-10', '2026-12-16')] }).texte, 'Vacances : retour dans 2 jours');
  assert.equal(ligneDemain({ maintenant: m, feries: [jour('n', 'Noël', '2026-12-14', '2026-12-15')] }), null, 'un férié aujourd’hui ne dit rien de demain');
  assert.deepEqual(ligneDemain({ maintenant: VEN.getTime() + 18 * 3600000, workdays: OUVRES }), { genre: 'weekend', texte: 'Demain : week-end' });
  assert.deepEqual(ligneDemain({ maintenant: m, workdays: OUVRES, ouvre: false }), { genre: 'conge', texte: 'Demain : jour non travaillé' });
  assert.equal(ligneDemain({ maintenant: m, workdays: OUVRES, ouvre: true }), null);
  assert.equal(ligneDemain({ maintenant: VEN.getTime() + 18 * 3600000 }), null, 'sans Workday, le week-end ne se devine pas');
});

test('C8 — la question au capteur Workday : la date de demain, et sa réponse lue', () => {
  assert.equal(dateIso(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(lireOuvre({ response: { 'binary_sensor.o': { workday: false } } }, 'binary_sensor.o'), false);
  assert.equal(lireOuvre({ 'binary_sensor.o': { workday: true } }, 'binary_sensor.o'), true);
  assert.equal(lireOuvre({ response: { 'binary_sensor.x': { workday: false } } }, 'binary_sensor.o'), null);
  assert.equal(lireOuvre(null, 'binary_sensor.o'), null);
  assert.equal(lireOuvre({ response: { 'binary_sensor.o': {} } }, 'binary_sensor.o'), null, 'une réponse sans booléen ne dit rien');
  assert.equal(lireOuvre({ response: { 'binary_sensor.o': { workday: 'off' } } }, 'binary_sensor.o'), null);
});

test('C8 — la feuille de l’agenda : férié avant vacances, la même clé que la ligne de demain', () => {
  const genres = new Map([['calendar.f', 'ferie'], ['calendar.v', 'vacances']]);
  const evts = [{ ...jour('n', 'Noël', '2026-12-25', '2026-12-26'), _cal: 'calendar.f' }, { ...jour('v', 'Vacances', '2026-12-19', '2027-01-04'), _cal: 'calendar.v' },
    { ...jour('a', 'Anniversaire', '2026-12-28', '2026-12-29'), _cal: 'calendar.autre' }];
  assert.equal(genreDuJour(evts, new Date(2026, 11, 25), genres), 'ferie');
  assert.equal(genreDuJour(evts, new Date(2026, 11, 24), genres), 'vacances');
  assert.equal(genreDuJour(evts, new Date(2026, 11, 28), genres), 'vacances');
  assert.equal(genreDuJour(evts, new Date(2026, 11, 10), genres), null);
  // Un férié de deux jours commencé avant les vacances : lu en premier, il garde la case.
  const avant = [{ ...jour('p', 'Pont', '2026-12-18', '2026-12-20'), _cal: 'calendar.f' }, { ...jour('v', 'Vacances', '2026-12-19', '2027-01-04'), _cal: 'calendar.v' }];
  assert.equal(genreDuJour(avant, new Date(2026, 11, 19), genres), 'ferie');
  assert.equal(CLE_VACANCES, 'loggia_cal_vacances');
  assert.ok(lire('src/feuilleagenda.jsx').includes("const CLE_VACANCES = '" + CLE_VACANCES + "';"), 'la feuille et la ligne lisent la même clé');
});

test('C8 — les calendriers du mois : les fériés à leur plateforme, les vacances au réglage, jamais au nom', () => {
  const hass = { states: { 'calendar.feries': { state: 'off' }, 'calendar.cache': { state: 'off' }, 'calendar.ecole': { state: 'off' }, 'calendar.vacances_scolaires': { state: 'off' } } };
  setLoggiaState({ index: { entityMeta: new Map([
    ['calendar.feries', { platform: 'holiday' }], ['calendar.cache', { platform: 'holiday', hidden: true }],
    ['calendar.ecole', { platform: 'remote_calendar' }], ['calendar.vacances_scolaires', { platform: 'local_calendar' }]]) } });
  try {
    assert.deepEqual([...genresDesCalendriers(hass, null)], [['calendar.feries', 'ferie']], 'un nom qui dit « vacances » ne suffit pas');
    assert.deepEqual([...genresDesCalendriers(hass, 'calendar.ecole')], [['calendar.feries', 'ferie'], ['calendar.ecole', 'vacances']]);
    assert.equal(genresDesCalendriers(hass, 'calendar.feries').get('calendar.feries'), 'ferie', 'le calendrier des fériés reste férié');
  } finally {
    setLoggiaState({ index: null });
  }
});

test('C8 — la démo : du lundi au vendredi, hors jours fériés', () => {
  assert.equal(ouvreDemo(LUN, LUN.getTime()), true);
  assert.equal(ouvreDemo(SAM, LUN.getTime()), false);
  assert.equal(ouvreDemo(new Date(2026, 11, 25), LUN.getTime()), false, 'Noël, un vendredi');
  assert.equal(ouvreDemo(new Date(2027, 0, 1), LUN.getTime()), false, 'le jour de l’an de l’année suivante');
});
