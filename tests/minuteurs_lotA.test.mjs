/* Les minuteurs en cours (ADR 0401, C6). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { minuteursEnCours } = await import('../src/minuteursha.jsx');

const t0 = Date.parse('2026-12-13T10:00:00Z');
const iso = (s) => new Date(t0 + s * 1000).toISOString();
const plat = (m) => (id) => m[id] || null;
const cle = (m) => (id) => m[id] || null;

test('un minuteur actif et un en pause : le premier d’abord, le second avec son reste', () => {
  const S = {
    'timer.a': { state: 'active', attributes: { friendly_name: 'Pâtes', finishes_at: iso(252) } },
    'timer.b': { state: 'paused', attributes: { friendly_name: 'Gâteau', remaining: '0:06:00' } },
    'timer.c': { state: 'idle', attributes: { friendly_name: 'Repos' } },
  };
  const l = minuteursEnCours(S, t0, plat({}), cle({}));
  assert.deepEqual(l.map(x => [x.nom, x.pause, x.reste]), [['Pâtes', false, null], ['Gâteau', true, 360]]);
  assert.ok(l.every(x => x.ha));
});

test('tri par fin ; un minuteur échu ne se montre pas', () => {
  const S = {
    'timer.long': { state: 'active', attributes: { friendly_name: 'Long', finishes_at: iso(900) } },
    'timer.court': { state: 'active', attributes: { friendly_name: 'Court', finishes_at: iso(60) } },
    'timer.fini': { state: 'active', attributes: { friendly_name: 'Fini', finishes_at: iso(-5) } },
  };
  assert.deepEqual(minuteursEnCours(S, t0, plat({}), cle({})).map(x => x.nom), ['Court', 'Long']);
});

test('une Echo : lue seulement par sa plateforme ET sa clé, jamais par son nom, en lecture seule', () => {
  const S = {
    'sensor.echo_minuteur': { state: iso(300), attributes: { friendly_name: 'Minuteur cuisine', sorted_active: [['id1', { timerLabel: 'Riz', triggerTime: t0 + 300000 }]] } },
    'sensor.timer_maison': { state: iso(100), attributes: { friendly_name: 'Timer' } },
  };
  const l = minuteursEnCours(S, t0, plat({ 'sensor.echo_minuteur': 'alexa_media', 'sensor.timer_maison': 'template' }), cle({ 'sensor.echo_minuteur': 'next_timer', 'sensor.timer_maison': 'next_timer' }));
  assert.deepEqual(l.map(x => [x.nom, x.ha]), [['Riz', false]]);
  const sans = minuteursEnCours(S, t0, plat({ 'sensor.echo_minuteur': 'alexa_media' }), cle({ 'sensor.echo_minuteur': 'autre' }));
  assert.deepEqual(sans, []);
});

test('une Echo sans détail : la fin du plus proche, sans libellé inventé', () => {
  const S = { 'sensor.e': { state: iso(120), attributes: {} } };
  const l = minuteursEnCours(S, t0, plat({ 'sensor.e': 'alexa_devices' }), cle({ 'sensor.e': 'timer' }));
  assert.equal(l.length, 1);
  assert.equal(l[0].ha, false);
});
