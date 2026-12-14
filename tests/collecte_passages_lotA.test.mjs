/* Les prochains passages, un par bac (ADR 0401, C11). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { passagesParBac, lireWcs } from '../src/passagescollecte.js';

const now = new Date(2026, 11, 13, 9, 0);
const jour = (n) => { const d = new Date(2026, 11, 13 + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ev = (nom, n) => ({ summary: nom, start: { date: jour(n) }, end: { date: jour(n + 1) }, _cal: 'calendar.c' });

test('un calendrier : une ligne par famille, la première fois qu’elle passe, du plus proche au plus lointain', () => {
  const l = passagesParBac({ calendrier: 'calendar.c', evenements: [ev('Verre', 12), ev('Verre', 3), ev('Ordures', 1), ev('Jaune', 6), ev('Autre agenda', 2)].map((e, i) => (i === 4 ? { ...e, _cal: 'calendar.x' } : e)) }, now);
  assert.deepEqual(l.map(x => [x.nom, x.jours]), [['Ordures', 1], ['Verre', 3], ['Jaune', 6]]);
});

test('au-delà de quatorze jours, ou déjà passé : rien', () => {
  assert.deepEqual(passagesParBac({ calendrier: 'calendar.c', evenements: [ev('Verre', 14), ev('Verre', -1)] }, now), []);
  assert.equal(passagesParBac({ calendrier: 'calendar.c', evenements: [ev('Verre', 13)] }, now)[0].jours, 13);
});

test('deux noms de la même famille le même jour ne font qu’une ligne', () => {
  const l = passagesParBac({ calendrier: 'calendar.c', evenements: [ev('Verre', 4), ev('Glas', 4)] }, now);
  assert.equal(l.length, 1);
});

test('Waste Collection Schedule : un attribut par type, une liste upcoming, l’état', () => {
  assert.deepEqual(lireWcs({ state: 'x', attributes: { friendly_name: 'WCS', Papier: 'in 3 days', Verre: 'tomorrow', icon: 'mdi:x' } }, now),
    [{ nom: 'Papier', jours: 3 }, { nom: 'Verre', jours: 1 }]);
  assert.deepEqual(lireWcs({ state: 'x', attributes: { upcoming: [{ date: jour(5), types: ['Bio', 'Verre'] }] } }, now),
    [{ nom: 'Bio', jours: 5 }, { nom: 'Verre', jours: 5 }]);
  assert.deepEqual(lireWcs({ state: 'Papier, Verre in 4 days', attributes: {} }, now),
    [{ nom: 'Papier', jours: 4 }, { nom: 'Verre', jours: 4 }]);
  assert.deepEqual(lireWcs({ state: 'unknown', attributes: {} }, now), []);
});

test('les formes de Waste Collection Schedule ne se lisent que pour cette plateforme', () => {
  const etats = { 'sensor.a': { state: 'x', attributes: { friendly_name: 'Poubelle jaune', Papier: 'in 3 days' } } };
  const sans = passagesParBac({ capteurs: ['sensor.a'], etats, wcs: new Set() }, now);
  assert.deepEqual(sans, [], 'sans la plateforme, « Papier: in 3 days » n’est pas lu');
  const avec = passagesParBac({ capteurs: ['sensor.a'], etats, wcs: new Set(['sensor.a']) }, now);
  assert.deepEqual(avec.map(x => [x.nom, x.jours]), [['Papier', 3]]);
});

test('un capteur ordinaire garde la lecture de toujours', () => {
  const etats = { 'sensor.b': { state: '2026-12-20', attributes: { friendly_name: 'Verre', device_class: 'date' } } };
  const l = passagesParBac({ capteurs: ['sensor.b'], etats, wcs: new Set() }, now);
  assert.deepEqual(l.map(x => [x.nom, x.jours]), [['Verre', 7]]);
});
