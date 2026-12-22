/* Lot C2 (ADR 0414), suite : la cuve possible a sa carte dans Objets › Capteurs, et sa fiche porte « C'est une cuve ».
 *
 * Avant : un capteur de distance (mm, cm) ou un pourcentage sans classe n'avait aucune carte — Objets ne garde que les classes d'une
 * pièce —, et sa fiche, la seule à proposer « C'est une cuve », restait introuvable sans l'épingler à la main. Maintenant il entre,
 * pour tous les comptes ; la désignation reste aux administrateurs. Seulement les vrais candidats : rien d'un radar de présence, d'un
 * onduleur ou d'une prise, rien d'un appareil qui publie déjà un volume stocké, jamais des kilomètres.
 * Et le champ de la hauteur est vide, pas « 0 », tant qu'elle n'est pas dite. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { area, device, entity, state, states, indexOf } from './fixtures.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const { objetsDeLaMaison } = await import('../src/vues/objets.jsx');
const C = await import('../src/cuves.js');
const { default: ReglageCuve } = await import('../src/cuvefiche.jsx');
const { monter } = await import('./crochets.mjs');
const B = await import('../src/composesboot.js');

const mm = (id, v, classe, unite, plus = {}) => state(id, v, { ...(classe ? { device_class: classe } : {}), ...(unite ? { unit_of_measurement: unite } : {}), state_class: 'measurement', ...plus });
const ent = (id, dev, o = {}) => entity(id, { device: dev, platform: 'esphome', ...o });

function maison() {
  return {
    areas: [area('garage', 'Garage')], floors: [], energyPrefs: null,
    devices: [...['pluie', 'mopeka', 'radar', 'onduleur', 'fioul', 'jauge', 'orage'].map(d => device(d, d)), device('citerne', 'citerne', 'garage'),
      device('nuage', 'nuage', null, { entry_type: 'service' })],
    entities: [
      ent('sensor.pluie_hauteur', 'pluie'), ent('sensor.pluie_signal', 'pluie', { category: 'diagnostic' }),
      ent('sensor.mopeka_niveau', 'mopeka'), ent('sensor.mopeka_temperature', 'mopeka'), ent('sensor.mopeka_pile', 'mopeka'),
      ent('sensor.radar_distance', 'radar'), ent('binary_sensor.radar_occupation', 'radar'),
      ent('sensor.onduleur_charge', 'onduleur'), ent('sensor.onduleur_puissance', 'onduleur'),
      ent('sensor.fioul_volume', 'fioul'), ent('sensor.fioul_niveau', 'fioul'),
      ent('sensor.jauge_niveau', 'jauge'),
      ent('sensor.orage_distance', 'orage'),
      ent('sensor.citerne_niveau', 'citerne'), ent('sensor.nuage_niveau', 'nuage'),
    ],
    states: states(
      mm('sensor.pluie_hauteur', 540, 'distance', 'mm'), mm('sensor.pluie_signal', 60, null, '%'),
      mm('sensor.mopeka_niveau', 31, 'distance', 'cm'), mm('sensor.mopeka_temperature', 8, 'temperature', '°C'), mm('sensor.mopeka_pile', 90, 'battery', '%'),
      mm('sensor.radar_distance', 120, 'distance', 'cm'), state('binary_sensor.radar_occupation', 'on', { device_class: 'occupancy' }),
      mm('sensor.onduleur_charge', 22, null, '%'), mm('sensor.onduleur_puissance', 140, 'power', 'W'),
      mm('sensor.fioul_volume', 1110, 'volume_storage', 'L'), mm('sensor.fioul_niveau', 37, null, '%'),
      mm('sensor.jauge_niveau', 64, null, '%'),
      mm('sensor.orage_distance', 12, 'distance', 'km'),
      mm('sensor.citerne_niveau', 900, 'distance', 'mm'), mm('sensor.nuage_niveau', 50, null, '%'),
    ),
  };
}
function avec(fx, f) {
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: { loggia_rooms: [{ room: 'Séjour' }] }, resolved: null });
  try { return f(); } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
}
const voisins = (fx, id) => { const d = fx.entities.find(e => e.entity_id === id).device_id; return fx.entities.filter(e => e.device_id === d).map(e => e.entity_id); };
const candidat = (fx, id) => C.candidatCuve(id, fx.states, { deviceId: fx.entities.find(e => e.entity_id === id).device_id, category: null, deviceClass: '' }, voisins(fx, id));

/* Premier test du fichier, exprès : la découverte n'est pas encore chargée. Tant qu'elle doit venir, une jauge d'imprimante, de
 * litière ou de fontaine passerait pour une cuve possible : Objets n'en propose aucune ; elle arrivée, la vraie cuve possible entre. */
test('une cuve possible attend la découverte quand la maison doit la charger', async () => {
  const fx = maison();
  fx.devices.push(device('imprimante', 'imprimante'));
  fx.entities.push(ent('sensor.imprimante_noir', 'imprimante', { platform: 'ipp', key: 'marker' }));
  fx.states['sensor.imprimante_noir'] = { entity_id: 'sensor.imprimante_noir', state: '40', attributes: { unit_of_measurement: '%' } };
  const ids = () => avec(fx, () => new Set(objetsDeLaMaison({ states: fx.states }, [], new Set()).map(o => o.id)));
  // Une maison qui n'a rien à découvrir n'attend rien : son pourcentage sans classe est proposé tout de suite.
  const seule = { areas: [], floors: [], energyPrefs: null, devices: [device('jauge', 'jauge')], entities: [ent('sensor.jauge_niveau', 'jauge')],
    states: states(mm('sensor.jauge_niveau', 64, null, '%')) };
  assert.equal(avec(seule, () => B.composesAttendus(indexOf(seule))), false, 'rien à découvrir, rien à attendre');
  assert.ok(avec(seule, () => objetsDeLaMaison({ states: seule.states }, [], new Set()).some(o => o.id === 'sensor.jauge_niveau')));
  assert.equal(B.composesAttendus(indexOf(fx)), true, 'la découverte doit venir et n’est pas là');
  const avant = ids();
  assert.ok(!avant.has('sensor.pluie_hauteur') && !avant.has('sensor.imprimante_noir'), 'rien tant qu’elle est attendue');
  await new Promise(r => { B.quandComposes(r); avec(fx, () => B.composes(indexOf(fx))); });
  assert.equal(B.composesAttendus(indexOf(fx)), false);
  const apres = ids();
  assert.ok(apres.has('sensor.pluie_hauteur'), 'la vraie cuve possible entre');
  assert.ok(!apres.has('sensor.imprimante_noir'), 'l’encre d’une imprimante n’est jamais une cuve');
});

test('candidatCuve : une distance en mm ou cm, un pourcentage sans classe ; rien que son appareil contredit', () => {
  const fx = maison();
  assert.equal(candidat(fx, 'sensor.pluie_hauteur'), true, 'une distance en mm, seule');
  assert.equal(candidat(fx, 'sensor.mopeka_niveau'), true, 'une distance en cm, à côté d’une température et d’une pile');
  assert.equal(candidat(fx, 'sensor.jauge_niveau'), true, 'un pourcentage sans classe');
  assert.equal(candidat(fx, 'sensor.radar_distance'), false, 'un radar de présence : ses distances sont celles d’une cible');
  assert.equal(candidat(fx, 'sensor.onduleur_charge'), false, 'un onduleur : sa charge n’est pas un niveau');
  assert.equal(candidat(fx, 'sensor.fioul_niveau'), false, 'un volume stocké : la cuve est déjà reconnue');
  assert.equal(candidat(fx, 'sensor.orage_distance'), false, 'des kilomètres');
  assert.equal(candidat(fx, 'sensor.mopeka_pile'), false, 'une pile');
  // Chaque voisin compte seul : la tension, le courant, l’énergie, la puissance apparente, un NAS ou un routeur ; la présence et le mouvement.
  for (const [classe, dom] of [['voltage', 'sensor'], ['current', 'sensor'], ['energy', 'sensor'], ['apparent_power', 'sensor'], ['data_size', 'sensor'], ['data_rate', 'sensor'],
    ['motion', 'binary_sensor'], ['presence', 'binary_sensor']]) {
    const f2 = maison(); const v = dom + '.jauge_voisin';
    f2.entities.push(ent(v, 'jauge')); f2.states[v] = { entity_id: v, state: '1', attributes: { device_class: classe } };
    assert.equal(candidat(f2, 'sensor.jauge_niveau'), false, classe);
  }
  // Une classe de présence sur un capteur (et non un binaire) ne dit rien ; une puissance sur un binaire non plus.
  const f3 = maison();
  f3.entities.push(ent('sensor.jauge_x', 'jauge'), ent('binary_sensor.jauge_y', 'jauge'));
  f3.states['sensor.jauge_x'] = { entity_id: 'sensor.jauge_x', state: '1', attributes: { device_class: 'occupancy' } };
  f3.states['binary_sensor.jauge_y'] = { entity_id: 'binary_sensor.jauge_y', state: 'on', attributes: { device_class: 'power' } };
  assert.equal(candidat(f3, 'sensor.jauge_niveau'), true);
});

test('Objets › Capteurs : la cuve possible a sa carte, même au garage ; les autres non', () => {
  const fx = maison();
  // Les pièces de Loggia ne comptent pas le garage : une mesure y serait écartée (C17), une cuve possible y entre.
  const ids = avec(fx, () => new Set(objetsDeLaMaison({ states: fx.states }, [], new Set()).map(o => o.id)));
  for (const id of ['sensor.pluie_hauteur', 'sensor.mopeka_niveau', 'sensor.jauge_niveau', 'sensor.citerne_niveau']) assert.ok(ids.has(id), id + ' : une carte');
  for (const id of ['sensor.radar_distance', 'sensor.onduleur_charge', 'sensor.fioul_niveau', 'sensor.orage_distance', 'sensor.pluie_signal', 'sensor.mopeka_pile',
    'sensor.nuage_niveau'])
    assert.ok(!ids.has(id), id + ' : pas de carte');
});

test('« Hauteur de la cuve pleine » : le champ est vide tant qu’elle n’est pas dite, puis porte la valeur', () => {
  const champ = (hauteur) => {
    const fx = maison();
    setLoggiaState({ index: indexOf(fx), ent: {}, cfg: { [C.CLE_CUVES]: { pluie: { delai: 0, mesure: 'sensor.pluie_hauteur', hauteur, unite: 'mm' } } }, resolved: null });
    const m = monter(ReglageCuve, { hass: { states: fx.states, user: { is_admin: true } }, id: 'sensor.pluie_hauteur' });
    try { return m.trouver(e => e && e.props && typeof e.props.nom === 'string' && e.props.nom.indexOf('Hauteur de la cuve pleine') === 0)[0].props.valeur; }
    finally { m.demonter(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
  };
  assert.equal(champ(0), '', 'pas « 0 »');
  assert.equal(champ(1800), 1800);
});
