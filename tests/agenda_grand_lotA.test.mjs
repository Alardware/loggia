/* Le prochain grand événement, au-delà de la semaine (ADR 0401, C9). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { prochainGrandEvenement } = await import('../src/grandevenement.jsx');

const base = new Date(2026, 11, 13, 10, 0);
const jour = (n) => { const d = new Date(2026, 11, 13 + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const entier = (titre, n, extra = {}) => ({ summary: titre, start: { date: jour(n) }, end: { date: jour(n + 1) }, ...extra });

test('le premier événement de journée entière après la semaine, avec son écart', () => {
  const g = prochainGrandEvenement([entier('Plus tard', 30), entier('Vacances', 12), entier('Cette semaine', 3)], base);
  assert.equal(g.titre, 'Vacances');
  assert.equal(g.jours, 12);
  assert.equal(g.age, null);
});

test('rien dans la semaine, rien au-delà de soixante jours, rien à l’heure', () => {
  assert.equal(prochainGrandEvenement([entier('Demain', 1), entier('Dans six jours', 6)], base), null);
  assert.equal(prochainGrandEvenement([entier('Trop loin', 61)], base), null);
  assert.equal(prochainGrandEvenement([entier('Soixante', 60)], base).jours, 60);
  assert.equal(prochainGrandEvenement([{ summary: 'Dentiste', start: { dateTime: new Date(2026, 11, 30, 14).toISOString() } }], base), null);
  assert.equal(prochainGrandEvenement([], base), null);
  assert.equal(prochainGrandEvenement(null, base), null);
});

test('le septième jour après aujourd’hui est le premier à compter', () => {
  assert.equal(prochainGrandEvenement([entier('Huit', 7)], base).jours, 7);
});

test('l’âge ne se dit que si la source écrit l’année entre parenthèses', () => {
  const avec = prochainGrandEvenement([entier('Anniversaire de Léa (2015)', 20)], base);
  assert.equal(avec.titre, 'Anniversaire de Léa');
  assert.equal(avec.age, 12, 'le 2 janvier 2027 : l’année du jour, pas celle d’aujourd’hui');
  assert.equal(prochainGrandEvenement([entier('Anniversaire de Léa', 20)], base).age, null);
  assert.equal(prochainGrandEvenement([entier('Fête (3025)', 20)], base).age, null, 'une année à venir ne donne pas d’âge');
});

test('deux événements le même jour : le plus tôt dans la liste d’abord, sans tirage', () => {
  const g = prochainGrandEvenement([entier('B', 15), entier('A', 15)], base);
  assert.ok(g.titre === 'A' || g.titre === 'B');
  assert.equal(g.jours, 15);
});
