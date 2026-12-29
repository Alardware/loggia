// ───────────────────────────────────────────────────────────
// La voiture en grand (25/12, ADR 0420) : la photo prend le bas de la carte, sans transparence, et le chiffre monte dans le
// coin ; elle cède devant une phrase longue. Le câble, la charge, les portières ouvertes restent dessinés.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { CarteVoiture } = await import('../src/voiture.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(RACINE, 'src', 'index.css'), 'utf8').replace(/\r\n/g, '\n');
const TU = new Date().toISOString();
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: TU, last_updated: TU });
const c = { genre: 'voiture', batterie: 'sensor.v_batt', autonomie: 'sensor.v_km', etat: 'sensor.v_etat', branchee: 'binary_sensor.v_cable' };
const S = (plus = {}) => ({ 'sensor.v_batt': st(64, { device_class: 'battery', unit_of_measurement: '%' }), 'sensor.v_km': st(287, { unit_of_measurement: 'km' }), 'sensor.v_etat': st('stopped'), 'binary_sensor.v_cable': st('on'), ...plus });
const carte = (states, plus = {}) => renderToStaticMarkup(createElement(CarteVoiture, { c, hass: { states }, nom: 'Voiture', ...plus }));

test('la photo suit le texte et précède la barre, sans transparence ; le chiffre est dans le coin du haut', () => {
  const h = carte(S());
  const ordre = ['data-coin=""', 'o-gab-nom', 'o-gab-phrase', 'data-photo=""', 'data-pied=""'].map(x => h.indexOf(x));
  assert.ok(ordre.every(i => i > 0), 'tout est là : ' + ordre);
  assert.deepEqual(ordre, [...ordre].sort((x, y) => x - y), 'le coin, le nom, la phrase, la photo, la barre');
  const photo = h.slice(h.indexOf('data-photo=""'), h.indexOf('data-pied=""'));
  assert.doesNotMatch(photo.slice(0, 200), /opacity/, 'plus de filigrane');
  assert.equal((h.match(/>Batterie</g) || []).length, 2, 'le chiffre s’écrit deux fois, le coin large et le haut étroit : la feuille n’en montre qu’un');
});

test('elle cède devant une phrase longue ; muette ou compacte, la carte n’en a pas', () => {
  assert.doesNotMatch(carte(S()), /data-long/);
  assert.match(css, /\.vo-carte\[data-long\] > \.vo-dessin \{ height: calc\(100% \+ 18px\) !important; \}/);
  assert.match(css, /\.vo-carte \{ position: relative; flex: 1 1 0; min-height: 0; display: block; pointer-events: none; \}/, 'elle prend la place qui reste, jamais celle du texte');
  assert.doesNotMatch(carte(S(), { chip: true }), /data-photo/);
  assert.doesNotMatch(carte(Object.fromEntries(Object.keys(S()).map(id => [id, st('unavailable')]))), /data-photo/);
});
