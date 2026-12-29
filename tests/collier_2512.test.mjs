// ─────────────────────────────────────────────────────────────────────────────
// Un collier GPS n'est pas une voiture (25/12, ADR 0422 ; amende l'ADR 0386).
//
// Le collier d'un chien avait la carte d'une voiture : une position, une pile, et la PRÉCISION de sa position, une distance en
// mètres, lue comme une autonomie. Les cas joués aussi par le serveur sont dans tests/fixtures/appareils_alertes_parite.json.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const C = await import('../src/composes.js');
const { setLoggiaState, estTraceur, TRACEURS_OBJETS } = await import('../src/state.js');
const { CarteCompose } = await import('../src/cartes/compose.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8').replace(/\r\n/g, '\n');

const TU = new Date().toISOString();
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: TU, last_updated: TU });
const km = (n, plus = {}) => st(n, { device_class: 'distance', unit_of_measurement: 'km', state_class: 'measurement', ...plus });
const metres = (n, plus = {}) => st(n, { device_class: 'distance', unit_of_measurement: 'm', ...plus });
/** Un index à la main : `{ id: [appareil, plateforme, clé, classe] }`. */
function index(table, noms = {}) {
  const entityMeta = new Map(Object.entries(table).map(([id, [deviceId, platform, translationKey, deviceClass]]) =>
    [id, { deviceId, platform, translationKey: translationKey || null, deviceClass: deviceClass || null, hidden: false, disabled: false }]));
  return { entityMeta, deviceMeta: new Map(Object.entries(noms).map(([d, name]) => [d, { name }])) };
}
const genres = (table, S) => C.composesDe(index(table), S).map(c => c.genre);
const poser = (i) => setLoggiaState({ index: i, ent: {}, cfg: {}, resolved: null });

/** Un collier d'une plateforme donnée : sa position, sa pile, sa charge et une distance. */
const collier = (plateforme, cle = 'location_accuracy') => ({
  'device_tracker.c': ['c', plateforme, null, null], 'sensor.c_pile': ['c', plateforme, null, 'battery'],
  'binary_sensor.c_charge': ['c', plateforme, null, 'battery_charging'], 'sensor.c_distance': ['c', plateforme, cle, 'distance'],
});
const etats = (distance) => ({
  'device_tracker.c': st('home', { source_type: 'gps', friendly_name: 'Collier' }), 'sensor.c_pile': st(52, { device_class: 'battery', unit_of_measurement: '%' }),
  'binary_sensor.c_charge': st('off', { device_class: 'battery_charging' }), 'sensor.c_distance': distance,
});

test('la précision d’un GPS, une altitude, en mètres : jamais une voiture, même d’une marque inconnue', () => {
  assert.deepEqual(genres(collier('une_marque'), etats(metres(30))), []);
  assert.deepEqual(genres(collier('une_marque', 'altitude'), etats(metres(120, { state_class: 'measurement' }))), []);
  assert.deepEqual(genres(collier('une_marque', null), etats(metres(90, { unit_of_measurement: 'ft', state_class: 'measurement' }))), []);
  // En mètres, même sous une clé de voiture : « range » est aussi la portée d'une radio.
  assert.deepEqual(genres(collier('une_marque', 'range'), etats(metres(30))), []);
});

test('à deux kilomètres de la maison : une position, une pile et une charge ne font pas une voiture', () => {
  assert.deepEqual(genres(collier('une_marque', null), etats(km(2))), []);
});

test('chaque plateforme de traceurs reste un traceur, quoi qu’elle publie', () => {
  assert.ok(TRACEURS_OBJETS.length >= 5);
  try {
    TRACEURS_OBJETS.forEach(p => {
      assert.deepEqual(genres(collier(p, 'mileage'), etats(km(2))), [], p);
      poser(index(collier(p)));
      assert.equal(estTraceur('device_tracker.c'), true, p);
    });
  } finally { poser(null); }
});

test('les vraies voitures restent des voitures', () => {
  const V = (plus, cle = null) => ({ 'sensor.v_autonomie': ['v', 'une_marque', cle, 'distance'], 'sensor.v_pile': ['v', 'une_marque', null, 'battery'], ...plus });
  const S = (unite = 'km') => ({ 'sensor.v_autonomie': km(210, { unit_of_measurement: unite }), 'sensor.v_pile': st(64, { device_class: 'battery' }) });
  const un = (id, classe = null) => ({ [id]: ['v', 'une_marque', null, classe] });
  const position = un('device_tracker.v');
  // Sa distance se nomme : une position, ou une charge, suffit — comme avant.
  assert.deepEqual(genres(V(position, 'battery_autonomy'), S()), ['voiture']);
  assert.deepEqual(genres(V(un('binary_sensor.v_charge', 'battery_charging'), 'range'), S('mi')), ['voiture']);
  // Sans clé : ce qu'elle est seule à avoir.
  assert.deepEqual(genres(V(un('lock.v')), S()), ['voiture'], 'un verrou');
  assert.deepEqual(genres(V(un('binary_sensor.v_verrou', 'lock')), S()), ['voiture'], 'un verrou qui se lit');
  assert.deepEqual(genres(V(un('binary_sensor.v_prise', 'plug')), S()), ['voiture'], 'une prise');
  assert.deepEqual(genres(V({ ...position, ...un('binary_sensor.v_porte', 'door') }), S()), ['voiture'], 'une portière');
  assert.deepEqual(genres(V({ ...position, ...un('sensor.v_p1', 'pressure'), ...un('sensor.v_p2', 'pressure') }), S()), ['voiture'], 'des pneus');
  assert.deepEqual(genres(V(position), S()), [], 'une position seule ne suffit plus');
  // Avant les états, une distance que sa clé nomme suffit : la carte n'attend pas.
  assert.deepEqual(genres(V(position, 'mileage'), {}), ['voiture']);
});

test('une voiture n’a pas pour autonomie une distance en mètres', () => {
  const T = { 'sensor.v_altitude': ['v', 'x', null, 'distance'], 'sensor.v_autonomie': ['v', 'x', 'range', 'distance'], 'lock.v': ['v', 'x', null, null] };
  const [v] = C.composesDe(index(T), { 'sensor.v_altitude': metres(120), 'sensor.v_autonomie': km(210), 'lock.v': st('locked') });
  assert.deepEqual([v.autonomie, v.autonomies], ['sensor.v_autonomie', ['sensor.v_autonomie']]);
});

test('une carte déjà posée devient celle du traceur : même place, même nom', async () => {
  poser(index(collier('invoxia_biotracker'), { c: 'Collier' }));
  try {
    const hass = { states: etats(metres(30)) };
    const rendu = (cle, plus = {}) => renderToStaticMarkup(createElement(CarteCompose, { cle, hass, onOpen: () => {}, ...plus }));
    // La carte du traceur est un morceau à part : le premier rendu montre l'attente, le temps qu'il arrive.
    let html = '';
    for (let i = 0; i < 40 && !/data-traceur/.test(html); i++) { html = rendu('obj:app:c', { label: 'Le chien' }); await new Promise(r => setTimeout(r, 25)); }
    assert.match(html, /data-traceur=""/);
    assert.match(html, /Le chien/);
    assert.ok(!/data-voiture|data-photo/.test(html), 'plus de voiture');
    assert.match(rendu('obj:app:c', { chip: true }), /o-cvdense/, 'la compacte aussi');
    // Un appareil que personne ne connaît : toujours rien.
    assert.equal(rendu('obj:app:inconnu'), '');
  } finally { poser(null); }
});

test('la popup de cette carte est celle du traceur ; la démo porte le cas', () => {
  const f = lire('src/cartes/compose.jsx');
  assert.ok(f.includes('<FicheTraceur id={traceur} hass={hass} onClose={onClose} />'));
  assert.ok(f.includes("const CarteTraceur = lazyRecharge(() => import('../cartetraceur.jsx'));"), 'chargée à la demande');
  assert.ok(lire('src/demo.js').includes("['sensor.velo_precision_position', 'location_accuracy', 'diagnostic']"), 'le vélo de la démo publie la précision de sa position');
});

test('l’écran et le serveur ont la même liste de traceurs et les mêmes unités', () => {
  const py = lire('custom_components/loggia/appareils_alertes.py');
  const liste = (nom) => (new RegExp(nom + ' = \\(([^)]*)\\)').exec(py) || [])[1].split(',').map(x => x.trim().replace(/"/g, '')).filter(Boolean);
  assert.deepEqual(liste('_TRACEURS_OBJETS'), TRACEURS_OBJETS);
  assert.deepEqual(liste('_UNITES_ROUTE'), ['km', 'mi']);
  assert.ok(lire('src/composes.js').includes("const UNITES_ROUTE = ['km', 'mi'];"));
});
