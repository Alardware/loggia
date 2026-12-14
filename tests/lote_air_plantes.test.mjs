// Lot E (ADR 0407) : faut-il aérer maintenant (C12), et la pluie qui dispense d'arroser une plante du dehors (M10, première
// étape) — chaque règle avec son cas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { conseilAerer, humiditeAbsolue, dehorsDeLaMaison, foudrePourAerer, DUREE_AERER } = await import('../src/aerer.js');
const { pluieAttendue, SEUIL_PLUIE_MM, SEUIL_PLUIE_PROBA } = await import('../src/pluieattendue.js');
const { nombre } = await import('../src/format.js');

const NB = ' ';
const CALME = { etat: 'partlycloudy', temp: 14, hum: 60, vent: 10, rafale: 20, unite: 'km/h' };
const ppm = (n) => 'CO₂ à ' + nombre(n, 0) + ' ppm';
const aerer = (x = {}) => conseilAerer({ piece: { co2: 1300, hum: 45, temp: 21, ...(x.piece || {}) }, dehors: x.dehors === undefined ? CALME : x.dehors,
  air: x.air || null, pollen: x.pollen || null, pluie: x.pluie || null, foudre: !!x.foudre });

test('C12 — sans raison d’ouvrir, sans entité météo : rien ; muette : « Pas de mesure du dehors »', () => {
  assert.equal(aerer({ piece: { co2: 700 } }), null, 'la pièce va bien');
  assert.equal(aerer({ dehors: null }), null, 'sans entité météo : rien d’affirmé');
  assert.deepEqual(aerer({ dehors: { muet: true } }), { verdict: 'muet', texte: 'Pas de mesure du dehors : rien à conseiller pour aérer.' });
});

test('C12 — le CO₂ dès « Moyen » : 10 minutes, 15 dès « Élevé », 5 quand il fait froid dehors', () => {
  assert.deepEqual(aerer(), { verdict: 'oui', texte: 'Aérez 10 min : ' + ppm(1300) });
  assert.equal(DUREE_AERER, 10);
  assert.equal(aerer({ piece: { co2: 1149 } }), null, 'sous « Moyen » : rien');
  assert.equal(aerer({ piece: { co2: 1450 } }).texte, 'Aérez 15 min : ' + ppm(1450));
  assert.equal(aerer({ dehors: { ...CALME, temp: 3 } }).texte, 'Aérez 5 min : ' + ppm(1300) + ', il fait froid dehors');
});

test('C12 — l’humidité : une raison seulement si l’air du dehors est plus sec en humidité absolue', () => {
  assert.ok(Math.abs(humiditeAbsolue(20, 50) - 8.63) < 0.05);
  assert.equal(humiditeAbsolue(null, 50), null);
  const humide = { co2: 600, hum: 70, temp: 22 };
  assert.equal(aerer({ piece: humide, dehors: { ...CALME, temp: 10, hum: 85 } }).texte, 'Aérez 10 min : humidité à 70' + NB + '%');
  assert.deepEqual(aerer({ piece: humide, dehors: { ...CALME, temp: 24, hum: 90 } }), { verdict: 'non', texte: 'Pas maintenant : l’air dehors est plus humide.' });
  assert.equal(aerer({ piece: { ...humide, temp: null } }), null, 'sans la température de la pièce : pas de comparaison');
  // Le CO₂ reste une raison quand le dehors est plus humide : l'humidité ne s'ajoute simplement pas.
  assert.equal(aerer({ piece: { ...humide, co2: 1300 }, dehors: { ...CALME, temp: 24, hum: 90 } }).texte, 'Aérez 10 min : ' + ppm(1300));
});

test('C12 — l’air du dehors, à son échelle : bon, médiocre (prudent), mauvais (bloquant) ; échelle inconnue, rien', () => {
  const air = (echelle, i) => ({ echelle, rang: { i, n: 6 } });
  assert.equal(aerer({ air: air('atmo', 0) }).texte, 'Aérez 10 min : ' + ppm(1300) + ', l’air dehors est bon');
  assert.equal(aerer({ air: air('atmo', 1) }).texte, 'Aérez 10 min : ' + ppm(1300), 'un air moyen ne se dit pas « bon »');
  assert.deepEqual(aerer({ air: air('atmo', 2) }), { verdict: 'court', texte: 'Pas idéal : air du dehors médiocre · 5 min au plus' });
  assert.deepEqual(aerer({ air: air('atmo', 3) }), { verdict: 'non', texte: 'Pas maintenant : air du dehors mauvais' });
  assert.equal(aerer({ air: air('caqi', 1) }).texte, 'Aérez 10 min : ' + ppm(1300) + ', l’air dehors est bon', 'le CAQI a un rang de plus en tête');
  assert.equal(aerer({ air: air('caqi', 2) }).verdict, 'oui');
  assert.equal(aerer({ air: air('caqi', 3) }).verdict, 'court');
  assert.equal(aerer({ air: air('inconnue', 5) }).verdict, 'oui');
});

test('C12 — le pollen : élevé prudent, très élevé bloquant, sur l’échelle de sa source', () => {
  assert.equal(aerer({ pollen: { rang: { i: 2, n: 6 } } }).verdict, 'oui');
  assert.deepEqual(aerer({ pollen: { rang: { i: 3, n: 6 } } }), { verdict: 'court', texte: 'Pas idéal : pollen élevé · 5 min au plus' });
  assert.deepEqual(aerer({ pollen: { rang: { i: 4, n: 6 } } }), { verdict: 'non', texte: 'Pas maintenant : pollen très élevé' });
  assert.equal(aerer({ pollen: { rang: { i: 2, n: 5 } } }).verdict, 'court');
  assert.equal(aerer({ pollen: { rang: { i: 3, n: 5 } } }).verdict, 'non');
});

test('C12 — la pluie et le ciel : la pluie de l’heure d’abord, puis la condition ; orage, grêle bloquent', () => {
  assert.equal(aerer({ pluie: { dans: 15 } }).texte, 'Pas idéal : pluie dans 15 min · 5 min au plus');
  assert.equal(aerer({ pluie: { dans: 0 } }).texte, 'Pas idéal : pluie en cours · 5 min au plus');
  assert.equal(aerer({ pluie: { dans: 45 } }).verdict, 'oui', 'plus de 30 minutes : rien');
  assert.equal(aerer({ dehors: { ...CALME, etat: 'rainy' } }).texte, 'Pas idéal : il pleut · 5 min au plus');
  assert.equal(aerer({ dehors: { ...CALME, etat: 'rainy' }, pluie: { dans: 0 } }).texte, 'Pas idéal : pluie en cours · 5 min au plus', 'pas dit deux fois');
  assert.equal(aerer({ dehors: { ...CALME, etat: 'lightning-rainy' } }).texte, 'Pas maintenant : orage');
  assert.equal(aerer({ dehors: { ...CALME, etat: 'hail' } }).texte, 'Pas maintenant : grêle');
  assert.equal(aerer({ dehors: { ...CALME, etat: 'pouring' } }).texte, 'Pas maintenant : averses fortes');
});

test('C12 — la foudre récente bloque ; le vent et les rafales, dans l’unité de l’entité', () => {
  assert.equal(aerer({ foudre: true }).texte, 'Pas maintenant : foudre récente');
  assert.equal(aerer({ dehors: { ...CALME, vent: 45 } }).texte, 'Pas idéal : vent à 45' + NB + 'km/h · 5 min au plus');
  assert.equal(aerer({ dehors: { ...CALME, vent: 65 } }).texte, 'Pas maintenant : vent à 65' + NB + 'km/h');
  assert.equal(aerer({ dehors: { ...CALME, rafale: 65 } }).verdict, 'court');
  assert.equal(aerer({ dehors: { ...CALME, rafale: 85 } }).texte, 'Pas maintenant : rafales à 85' + NB + 'km/h');
  assert.equal(aerer({ dehors: { ...CALME, vent: 30, rafale: 30, unite: 'mph' } }).texte, 'Pas idéal : vent à 30' + NB + 'mph · 5 min au plus', '30 mph = 48 km/h');
  assert.equal(aerer({ dehors: { ...CALME, vent: 39, rafale: 59 } }).verdict, 'oui', 'sous les seuils');
});

test('C12 — la chaleur : plus chaud dehors et 30 °C bloque ; plus chaud dehors et 25 °C dedans, prudent', () => {
  assert.equal(aerer({ dehors: { ...CALME, temp: 31 } }).texte, 'Pas maintenant : plus chaud dehors qu’à l’intérieur');
  assert.equal(aerer({ piece: { temp: 26 }, dehors: { ...CALME, temp: 28 } }).verdict, 'court');
  assert.equal(aerer({ piece: { temp: 22 }, dehors: { ...CALME, temp: 28 } }).verdict, 'oui');
});

test('C12 — les bloquants en tête, trois raisons au plus', () => {
  const r = aerer({ foudre: true, dehors: { ...CALME, etat: 'lightning-rainy', vent: 45, rafale: 85 }, pluie: { dans: 5 } });
  assert.equal(r.verdict, 'non');
  assert.equal(r.texte, 'Pas maintenant : orage, foudre récente, rafales à 85' + NB + 'km/h');
});

test('C12 — le dehors de la maison : l’entité météo en °C, une entité muette, la foudre récente', () => {
  const d = dehorsDeLaMaison({ states: { 'weather.w': { state: 'sunny', attributes: { temperature: 50, temperature_unit: '°F', humidity: 40, wind_speed: 12, wind_speed_unit: 'mph' } } } }, () => null);
  assert.equal(d.dehors.etat, 'sunny');
  assert.ok(Math.abs(d.dehors.temp - 10) < 0.01);
  assert.equal(d.dehors.unite, 'mph');
  assert.equal(d.pluie, null);
  assert.deepEqual(dehorsDeLaMaison({ states: { 'weather.w': { state: 'unavailable', attributes: {} } } }, () => null).dehors, { muet: true });
  assert.equal(dehorsDeLaMaison({ states: {} }, () => null).dehors, null);
  const S = { 'sensor.n': { state: '3' }, 'sensor.d': { state: '9', attributes: { unit_of_measurement: 'km' } } };
  const ids = { compteur: 'sensor.n', distance: 'sensor.d' };
  assert.equal(foudrePourAerer(S, ids, 1000 - 60000, 1000), true);
  assert.equal(foudrePourAerer(S, ids, 1000 - 31 * 60000, 1000), false);
  assert.equal(foudrePourAerer(S, null, 1000, 1000), false);
});

const T0 = Date.parse('2026-12-14T08:00:00Z');
const heure = (h, mm, p = null) => ({ datetime: new Date(T0 + h * 3600000).toISOString(), precipitation: mm, ...(p != null ? { precipitation_probability: p } : {}) });

test('M10 — il pleut maintenant : l’arrosage peut attendre', () => {
  for (const etat of ['rainy', 'pouring', 'lightning-rainy']) assert.equal(pluieAttendue({ etat, maintenant: T0 }).texte, 'Il pleut : l’arrosage peut attendre.');
  assert.equal(pluieAttendue({ etat: 'sunny', maintenant: T0 }), null, 'sans prévision : rien');
});

test('M10 — 2 mm ou plus dans les 24 h : la pluie dispense d’arroser ; au-delà de 24 h, rien ne compte', () => {
  assert.equal(SEUIL_PLUIE_MM, 2);
  const r = pluieAttendue({ heures: [heure(0, 1), heure(1, 1.4), heure(2, 0.6)], etat: 'cloudy', maintenant: T0 });
  assert.equal(r.texte, '3' + NB + 'mm de pluie attendus d’ici 24 h : l’arrosage peut attendre.');
  assert.equal(pluieAttendue({ heures: [heure(0, 0.5), heure(1, 0.5), heure(25, 9)], etat: 'cloudy', maintenant: T0 }), null, 'la pluie de demain soir ne compte pas');
  assert.equal(pluieAttendue({ heures: [heure(0, 0), heure(1, 0)], maintenant: T0 }), null, 'sec : rien');
  assert.equal(pluieAttendue({ heures: [{ datetime: heure(0).datetime }], maintenant: T0 }), null, 'sans quantité publiée : rien');
});

test('M10 — par jour, la part du jour qui tombe dans les 24 h ; en pouces, ramenés en mm pour le seuil', () => {
  const jours = [{ datetime: new Date(T0 - 12 * 3600000).toISOString(), precipitation: 6 }];
  assert.equal(pluieAttendue({ jours, maintenant: T0 }).cumul, 3, 'la moitié du jour reste à venir');
  assert.match(pluieAttendue({ heures: [heure(0, 0.1)], unite: 'in', maintenant: T0 }).texte, /^0,10\u00a0in de pluie/);
  assert.equal(pluieAttendue({ heures: [heure(0, 0.07)], unite: 'in', maintenant: T0 }), null, '0,07 in = 1,8 mm');
});

test('M10 — une pluie probable (70 % et plus) dispense aussi, si une quantité est annoncée', () => {
  assert.equal(SEUIL_PLUIE_PROBA, 70);
  assert.equal(pluieAttendue({ heures: [heure(0, 0.4, 80)], maintenant: T0 }).texte, 'Pluie probable (80' + NB + '%) d’ici 24 h : l’arrosage peut attendre.');
  assert.equal(pluieAttendue({ heures: [heure(0, 0, 80)], maintenant: T0 }), null, 'probable mais rien d’annoncé : rien');
  assert.equal(pluieAttendue({ heures: [heure(0, 0.4, 60)], maintenant: T0 }), null);
});
