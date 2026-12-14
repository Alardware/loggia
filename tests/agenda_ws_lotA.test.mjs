// ─────────────────────────────────────────────────────────────────────────────
// Modifier un rendez-vous, et créer celui qui se répète (lot A, ADR 0401).
//
// `calendar/event/update` et `calendar/event/create` n'ont pas les clés du
// service `calendar.create_event` : leur objet `event` attend `dtstart`,
// `dtend` (une date OU une date-heure, du même type pour les deux), `summary`
// et, en option, `description`, `location`, `rrule`. Loggia envoyait les clés
// du service : toute modification était refusée. Ce fichier tient la forme
// de Home Assistant, et l'aller-retour avec la lecture du formulaire.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entityCaps } from '../src/capabilities.js';
import { planAction, runPlan, champsDepuisEvenement } from '../src/actions.js';
import {
  datesEvenementWs, corpsEvenementWs, regleRepetition, lireRepetition, finRepetitionValide,
} from '../src/evenementws.js';

const AGENDA = { state: 'off', attributes: { friendly_name: 'Maison', supported_features: 7 } };
const LECTURE = { state: 'off', attributes: { friendly_name: 'Fériés', supported_features: 0 } };
const CTX = { states: { 'calendar.maison': AGENDA, 'calendar.feries': LECTURE }, services: { calendar: { create_event: {} } } };

/** Le schéma de Home Assistant (`WEBSOCKET_EVENT_SCHEMA`), réécrit à la main : clés requises, mêmes types, rien d'autre. */
function schemaHa(ev) {
  const permises = new Set(['dtstart', 'dtend', 'summary', 'description', 'location', 'rrule']);
  for (const k of Object.keys(ev)) assert.ok(permises.has(k), 'clé inconnue de Home Assistant : ' + k);
  for (const k of ['dtstart', 'dtend', 'summary']) assert.ok(ev[k], 'clé manquante : ' + k);
  const date = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const dateHeure = (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(v);
  assert.ok((date(ev.dtstart) && date(ev.dtend)) || (dateHeure(ev.dtstart) && dateHeure(ev.dtend)), 'deux dates, ou deux date-heures');
}

// ── La forme de Home Assistant ──────────────────────────────────────────────

test('un rendez-vous à l’heure : deux date-heures avec leur décalage', () => {
  const ev = corpsEvenementWs({ titre: 'Dentiste', journee: false, dDebut: '2026-09-10', hDebut: '09:00', dFin: '2026-09-10', hFin: '10:00' });
  schemaHa(ev);
  assert.equal(ev.summary, 'Dentiste');
  assert.ok(new Date(ev.dtend) - new Date(ev.dtstart) === 3600000, 'une heure');
});

test('une journée entière : deux dates, la fin EXCLUSIVE', () => {
  const d = datesEvenementWs(true, '2026-09-10', '', '2026-09-10', '');
  assert.deepEqual(d, { dtstart: '2026-09-10', dtend: '2026-09-11' });
  assert.deepEqual(datesEvenementWs(true, '2026-12-30', '', '2027-01-02', ''), { dtstart: '2026-12-30', dtend: '2027-01-03' });
});

test('aller-retour : ce que le formulaire écrit, il le relit à l’identique', () => {
  const cas = [
    [true, '2026-09-10', '', '2026-09-10', ''], [true, '2026-12-30', '', '2027-01-02', ''],
    [false, '2026-09-10', '09:30', '2026-09-10', '10:45'], [false, '2026-10-24', '21:30', '2026-10-25', '05:15'],
  ];
  for (const [j, a, ha, b, hb] of cas) {
    const w = datesEvenementWs(j, a, ha, b, hb);
    // Ce que l'API des agendas rend pour cet événement : `date` / `dateTime`.
    const api = j ? { start: { date: w.dtstart }, end: { date: w.dtend } } : { start: { dateTime: w.dtstart }, end: { dateTime: w.dtend } };
    const c = champsDepuisEvenement(api);
    assert.deepEqual([c.journee, c.dDebut, c.hDebut, c.dFin, c.hFin], [j, a, ha, b, hb]);
  }
});

test('lieu et note : à la création seulement remplis ; à la modification toujours, pour pouvoir les effacer', () => {
  const base = { titre: 'X', journee: true, dDebut: '2026-09-10', hDebut: '', dFin: '2026-09-10', hFin: '' };
  const cree = corpsEvenementWs({ ...base, lieu: '', note: '' });
  assert.equal('location' in cree, false);
  assert.equal('description' in cree, false);
  const modifie = corpsEvenementWs({ ...base, lieu: '', note: '', toujours: true });
  assert.equal(modifie.location, '');
  assert.equal(modifie.description, '');
  const rempli = corpsEvenementWs({ ...base, lieu: 'Cabinet', note: 'Carte vitale', rrule: 'FREQ=YEARLY' });
  schemaHa(rempli);
  assert.equal(rempli.location, 'Cabinet');
  assert.equal(rempli.rrule, 'FREQ=YEARLY');
});

// ── La répétition ───────────────────────────────────────────────────────────

test('la règle : une fréquence, avec ou sans dernier jour', () => {
  assert.equal(regleRepetition(false, 'hebdo', ''), 'FREQ=WEEKLY');
  assert.equal(regleRepetition(true, 'annuel', '2030-06-01'), 'FREQ=YEARLY;UNTIL=20300601');
  assert.match(regleRepetition(false, 'quotidien', '2026-09-30'), /^FREQ=DAILY;UNTIL=\d{8}T\d{6}Z$/);
  assert.equal(regleRepetition(false, 'aucune', ''), null);
  assert.equal(regleRepetition(false, 'inconnue', ''), null);
});

test('lire une règle : la simple se montre, les autres se gardent « personnalisées »', () => {
  assert.deepEqual(lireRepetition('FREQ=MONTHLY'), { freq: 'mensuel', jusquau: '' });
  assert.deepEqual(lireRepetition('RRULE:FREQ=DAILY;INTERVAL=1'), { freq: 'quotidien', jusquau: '' });
  assert.deepEqual(lireRepetition('FREQ=YEARLY;UNTIL=20300601'), { freq: 'annuel', jusquau: '2030-06-01' });
  assert.deepEqual(lireRepetition('FREQ=WEEKLY;INTERVAL=2'), { perso: true });
  assert.deepEqual(lireRepetition('FREQ=WEEKLY;BYDAY=MO,WE'), { perso: true });
  assert.deepEqual(lireRepetition('FREQ=WEEKLY;COUNT=4'), { perso: true });
  assert.equal(lireRepetition(''), null);
  assert.equal(lireRepetition(undefined), null);
});

test('écrire puis lire une règle à l’heure rend le même dernier jour', () => {
  const r = regleRepetition(false, 'hebdo', '2026-09-30');
  assert.deepEqual(lireRepetition(r), { freq: 'hebdo', jusquau: '2026-09-30' });
});

test('la fin d’une répétition ne précède pas le premier jour', () => {
  assert.equal(finRepetitionValide('2026-09-10', ''), true);
  assert.equal(finRepetitionValide('2026-09-10', '2026-09-10'), true);
  assert.equal(finRepetitionValide('2026-09-10', '2026-09-09'), false);
});

// ── Les commandes ───────────────────────────────────────────────────────────

// ASSERTION MODIFIÉE (13/12, ADR 0401, reprise du démarrage) : la création qui se répète n'a plus de plan dans `actions.js` — le
// formulaire (chargé à la demande) envoie `calendar/event/create` lui-même, après que le plan du service a dit que l'agenda crée.
test('créer qui se répète : commande WebSocket, seulement si l’agenda sait créer', () => {
  const src = readFileSync(new URL('../src/formevenement.jsx', import.meta.url), 'utf8');
  assert.match(src, /type: 'calendar\/event\/create', entity_id: cal, event: corpsEvenementWs\(champs\)/);
  assert.ok(src.indexOf("actionsPlan(cal, 'creer_evenement'") < src.indexOf("type: 'calendar/event/create'"), 'le droit d’abord');
  assert.ok(!entityCaps('calendar.feries', LECTURE, null).can.has('creer_evenement'), 'une agenda en lecture seule : pas de plan');
  assert.equal(planAction('calendar.feries', 'creer_evenement', 'Piano', CTX, {}).ok, false);
});

test('le plan part en commande WebSocket, avec l’objet event tel quel', async () => {
  const envoyes = [];
  const hass = { callWS: (m) => { envoyes.push(m); return Promise.resolve({}); } };
  const ev = corpsEvenementWs({ titre: 'Piano', journee: true, dDebut: '2026-09-10', hDebut: '', dFin: '2026-09-10', hFin: '', rrule: 'FREQ=WEEKLY' });
  const p = planAction('calendar.maison', 'modifier_evenement', 'uid-1', CTX, { event: ev, recurrence_id: '20260910', recurrence_range: 'THISANDFUTURE' });
  const r = await runPlan(hass, p);
  assert.equal(r.ok, true);
  assert.equal(envoyes[0].type, 'calendar/event/update');
  assert.equal(envoyes[0].recurrence_range, 'THISANDFUTURE');
  schemaHa(envoyes[0].event);
});

// ── Le formulaire s'en sert ─────────────────────────────────────────────────

test('le formulaire envoie l’objet WebSocket à la modification, jamais les clés du service', () => {
  const src = readFileSync(new URL('../src/formevenement.jsx', import.meta.url), 'utf8');
  assert.match(src, /corpsEvenementWs\(\{ \.\.\.champs, toujours: true \}\)/);
  assert.doesNotMatch(src, /event: \{ summary: t, \.\.\.dates \}/);
  // Une occurrence ne porte pas la règle ; « celle-ci et les suivantes » la garde.
  assert.match(src, /recurrence_range: 'THISANDFUTURE'/);
});
