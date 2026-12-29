// ─────────────────────────────────────────────────────────────────────────────
// La voiture reconnue après coup (27/12) : la découverte des appareils composés arrive à la demande (`composesboot.js`,
// ADR 0386). Lus avant elle, les groupes et les piles gardaient en mémoire les portières et la batterie de la voiture, même une
// fois la voiture reconnue : « 2 ouvertes sur 10 » au lieu de 6, en rechargeant la page sur Objets.
// Un fichier à lui : la découverte ne se charge qu'une fois par processus.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { device, entity, state, states, indexOf } from './fixtures.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const { objetsDeLaMaison } = await import('../src/vues/objets.jsx');
const B = await import('../src/composesboot.js');
const { documentFaux } = await import('./crochets.mjs');

const ent = (id, dev, o = {}) => entity(id, { device: dev, platform: 'esphome', ...o });
const porte = (id, etat) => state(id, etat, { device_class: 'door', friendly_name: id });
const pile = (id, n) => state(id, n, { device_class: 'battery', unit_of_measurement: '%' });
const FX = {
  areas: [], floors: [], energyPrefs: null,
  devices: [device('entree', 'Porte entrée'), device('auto', 'Voiture')],
  entities: [ent('binary_sensor.entree', 'entree'), ent('sensor.entree_pile', 'entree'),
    ent('binary_sensor.auto_portiere', 'auto'), ent('binary_sensor.auto_coffre', 'auto'), ent('lock.auto', 'auto'),
    // Le registre dit la distance : c'est elle qui fait venir la découverte (`aNourrir`).
    { ...ent('sensor.auto_autonomie', 'auto'), original_device_class: 'distance' }, ent('sensor.auto_batterie', 'auto')],
  states: states(porte('binary_sensor.entree', 'on'), pile('sensor.entree_pile', 90),
    porte('binary_sensor.auto_portiere', 'off'), porte('binary_sensor.auto_coffre', 'off'), state('lock.auto', 'locked'),
    state('sensor.auto_autonomie', 287, { device_class: 'distance', unit_of_measurement: 'km', state_class: 'measurement' }), pile('sensor.auto_batterie', 64)),
};

test('la voiture reconnue, ses portières et sa batterie quittent les groupes et les piles, sans attendre un autre relevé', async () => {
  const index = indexOf(FX);
  setLoggiaState({ index, ent: {}, cfg: { loggia_rooms: [{ room: 'Séjour' }] }, resolved: null });
  // Le même relevé, le même index : seule la découverte change entre les deux lectures.
  // `getHass` lit ce relevé-là : la voiture se reconnaît à ses états (une autonomie en kilomètres).
  const lire = () => {
    const doc = documentFaux({ hass: () => ({ states: FX.states }) });
    doc.installer();
    let l;
    try { l = objetsDeLaMaison({ states: FX.states }, [], new Set()); } finally { doc.restaurer(); }
    const membres = (cle) => ((l.find(o => o.cle === cle) || {}).membres || []).slice().sort();
    return { ouvertures: membres('groupe:ouvertures'), piles: membres('groupe:piles'), voiture: l.some(o => o.domaine === 'voiture') };
  };
  assert.equal(B.composesAttendus(index), true, 'cette maison attend la découverte');
  const venue = new Promise(r => { B.quandComposes(r); });
  const avant = lire();
  assert.equal(avant.voiture, false, 'la découverte n’est pas encore là');
  assert.equal(avant.ouvertures.length, 3, 'd’ici là, les portières se comptent avec les portes');
  await venue;
  const apres = lire();
  assert.equal(apres.voiture, true, 'la voiture a sa carte');
  assert.deepEqual(apres.ouvertures, ['binary_sensor.entree']);
  assert.deepEqual(apres.piles, ['sensor.entree_pile']);
});
