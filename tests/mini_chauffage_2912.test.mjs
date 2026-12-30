// ─────────────────────────────────────────────────────────────────────────────
// Un chauffage au planning se règle de partout pareil (29/12, ADR 0439) : le
// petit bouton de sa pièce, à l'Accueil, et les − / + de sa compacte passent par
// le moteur, comme sa grande carte. Ils commandaient l'appareil dans son dos.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, horlogeFausse, documentFaux } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { EVENEMENT_ANNULABLE } = await import('../src/annuler.js');
const { setLoggiaState } = await import('../src/state.js');
const { poserEtatChauffage } = await import('../src/chauffageetat.js');
const { basculeClimat } = await import('../src/cartes/chauffage.jsx');
const { CvCard } = await import('../src/cartescustom/cartes.jsx');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const CLIM = 'climate.salon';
const REPONSE = 'Fenêtre ouverte : il reprendra à la fermeture';
const evt = { stopPropagation() {}, preventDefault() {} };
const clim = (state, attributes = {}) => ({ entity_id: CLIM, state, last_changed: new Date().toISOString(),
  attributes: { friendly_name: 'Radiateur', temperature: 20, current_temperature: 18, hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: .5, supported_features: 1, ...attributes } });
/** L'état du moteur : le thermostat, au planning sauf avis contraire. */
const moteur = (o = {}, etat = {}) => ({ simulation: false, maintenant: '2026-12-29T18:00:00+01:00', maison: null,
  chauffages: [{ cle: CLIM, entite: CLIM, famille: 'thermostat', planning: true, source: 'planning', mode: 'confort', applique: 'confort', modes: ['confort', 'eco', 'hors_gel', 'arret'], fin: null, ...o }], ...etat });

/** Joue `fn` avec un thermostat dans l'état donné ; rend ce qui est parti, et ce que l'écran a répondu. */
async function jouer(etat, thermostat, fn) {
  const services = [], main = [], dits = [];
  const hass = { states: { [CLIM]: thermostat },
    callService: (d, s, data, cible) => { services.push([d + '.' + s, { ...data, ...cible }]); return Promise.resolve(); },
    callWS: (m) => { if (m.type === 'loggia/chauffage/main') main.push(m); return Promise.resolve(etat); } };
  const h = horlogeFausse(), d = documentFaux({ hass: () => hass });
  h.installer(); d.installer();
  globalThis.window.addEventListener = () => {};
  globalThis.window.removeEventListener = () => {};
  globalThis.window.dispatchEvent = (e) => { if (e.type === EVENEMENT_ANNULABLE) dits.push(e.detail.texte); return true; };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
  try {
    poserEtatChauffage(etat);
    await fn(hass);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  } finally { h.restaurer(); d.restaurer(); }
  return { services, main, dits };
}
const mini = (etat, thermostat) => jouer(etat, thermostat, (hass) => basculeClimat(hass, CLIM, etat).onToggle());
const appui = (dense, sens, etat, thermostat = clim('heat')) => jouer(etat, thermostat, (hass) => {
  const m = monter(CvCard, { id: CLIM, hass, dense });
  const b = m.trouver(e => e.type === 'button' && String(e.props['aria-label'] || '').startsWith(sens < 0 ? 'Baisser' : 'Monter'));
  assert.equal(b.length, 1);
  m.appuyer(b[0], 'onClick', evt);
  m.demonter();
});

// ── La mini de la pièce ─────────────────────────────────────────────────────

test('la mini, fenêtre ouverte : elle répond, et rien ne part', async () => {
  for (const s of ['off', 'heat']) {
    const r = await mini(moteur({ source: 'fenetre', mode: 'arret', applique: 'arret' }), clim(s));
    assert.deepEqual(r, { services: [], main: [], dits: [REPONSE] }, s + ' : le radiateur repartirait fenêtre ouverte');
  }
});

test('la mini, au planning : une reprise en main jusqu’au prochain changement, comme la grande carte', async () => {
  const coupe = await mini(moteur(), clim('heat'));
  assert.deepEqual(coupe.main, [{ type: 'loggia/chauffage/main', chauffage: CLIM, mode: 'arret', fin: 'prochain' }]);
  const allume = await mini(moteur({ mode: 'arret', applique: 'arret' }), clim('off'));
  assert.deepEqual(allume.main, [{ type: 'loggia/chauffage/main', chauffage: CLIM, mode: 'confort', fin: 'prochain' }]);
  assert.deepEqual([coupe.services, allume.services, coupe.dits, allume.dits], [[], [], [], []], 'l’appareil était commandé dans le dos du moteur');
});

test('la mini, sans planning, en « Observer sans agir » ou en froid : l’appareil, comme avant', async () => {
  const cas = [['sans moteur', null], ['inconnu du moteur', { chauffages: [] }], ['planning éteint', moteur({ planning: false })], ['observé', moteur({}, { simulation: true })], ['en froid', moteur({ avertissements: ['refroidit'] })]];
  for (const [nom, etat] of cas) {
    const coupe = await mini(etat, clim('heat')), allume = await mini(etat, clim('off'));
    assert.deepEqual(coupe.services, [['climate.set_hvac_mode', { entity_id: CLIM, hvac_mode: 'off' }]], nom);
    assert.deepEqual(allume.services, [['climate.set_hvac_mode', { entity_id: CLIM, hvac_mode: 'heat' }]], nom);
    assert.deepEqual([coupe.main, allume.main], [[], []], nom);
  }
  // Le premier mode que l'appareil connaît, le chauffage d'abord.
  const mode = async (hvac_modes) => (await mini(null, clim('off', { hvac_modes }))).services[0][1].hvac_mode;
  assert.deepEqual([await mode(['off', 'cool']), await mode(['off', 'cool', 'auto'])], ['cool', 'auto']);
});

test('la mini d’un thermostat muet n’existe pas ; le froid garde sa couleur', () => {
  const b = (s) => basculeClimat({ states: s ? { [CLIM]: s } : {} }, CLIM, moteur());
  assert.deepEqual([b(null), b(clim('unavailable')), b(clim('unknown'))], [null, null, null]);
  assert.deepEqual([b(clim('off')), b(clim('heat')), b(clim('cool')), b(clim('auto', { hvac_action: 'cooling' }))].map(x => [x.on, x.froid]),
    [[false, false], [true, false], [true, true], [true, true]]);
});

test('l’Accueil lit le planning pour un thermostat, plus seulement pour un module', () => {
  const d = lire('src/accueil/dashboard.jsx');
  assert.ok(d.includes('return ex && ex.clim ? basculeClimat(dashHass, ex.clim, etatChauffage) : null;'));
  assert.ok(d.includes('.some(k => roomExtras[k].module || roomExtras[k].clim)'), 'sans état, une fenêtre ouverte ne se saurait pas');
  assert.ok(!d.includes("'set_hvac_mode'"), 'l’Accueil commande de nouveau un thermostat lui-même');
});

// ── La compacte et la standard d'une vue ────────────────────────────────────

test('− et + d’une compacte, d’une standard : la réponse fenêtre ouverte, une reprise en main au planning, l’appareil sinon', async () => {
  for (const dense of [true, false]) {
    const nom = dense ? 'compacte' : 'standard';
    assert.deepEqual(await appui(dense, 1, moteur({ source: 'fenetre' })), { services: [], main: [], dits: [REPONSE] }, nom);
    for (const [sens, temperature] of [[-1, 19.5], [1, 20.5]]) {
      assert.deepEqual(await appui(dense, sens, moteur()), { services: [], main: [{ type: 'loggia/chauffage/main', chauffage: CLIM, temperature, fin: 'prochain' }], dits: [] }, nom);
      const direct = await appui(dense, sens, moteur({ planning: false }));
      assert.deepEqual([direct.services.map(([s, x]) => [s, x.temperature]), direct.main], [[['climate.set_temperature', temperature]], []], nom);
    }
  }
});

test('au planning : le décalage du capteur, la borne de l’appareil, un VTherm par ses modes, une consigne illisible', async () => {
  assert.equal((await appui(true, 1, moteur({ decalage: 1 }))).main[0].temperature, 19.5, 'la consigne de la PIÈCE, comme sur la grande carte');
  const borne = await appui(true, 1, moteur(), clim('heat', { temperature: 30 }));
  assert.deepEqual([borne.main, borne.services], [[], []], 'une reprise posée pour rien');
  const vt = await appui(true, -1, moteur({ famille: 'vtherm' }));
  assert.deepEqual(vt.main.map(m => [m.mode, m.temperature]), [['eco', undefined]], 'un VTherm ne reçoit jamais de consigne');
  const rien = await appui(true, 1, moteur(), clim('heat', { temperature: null }));
  assert.deepEqual([rien.main, rien.services], [[], []]);
  // Refusée d'avance : rien ne part, et l'écran le dit, par le canal de tout refus (une promesse rejetée ; actions.js).
  const refus = [];
  const vraiRejet = Promise.reject;
  Promise.reject = function (e) { refus.push(e && e.entite); return Promise.resolve(null); };
  try { assert.deepEqual(await appui(true, 1, moteur(), clim('heat', { supported_features: 0 })), { services: [], main: [], dits: [] }); } finally { Promise.reject = vraiRejet; }
  assert.deepEqual(refus, [CLIM], 'le bouton ne répondait pas');
});

test('les thermostats de la démo savent régler une consigne', async () => {
  const d = lire('src/demo.js');
  const debuts = [...d.matchAll(/^ {4}'(climate\.[a-z_]+)': s\(/gm)];
  assert.ok(debuts.length >= 5);
  for (const m of debuts) assert.match(d.slice(m.index, d.indexOf(' }),', m.index)), /supported_features: (385|401|403)/, m[1] + ' : « + » y serait refusé');
});

test('seule la carte d’un thermostat lit le planning', () => {
  const S = { 'light.a': { entity_id: 'light.a', state: 'on', attributes: {} }, [CLIM]: clim('heat') };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
  const veille = (id) => { const m = monter(CvCard, { id, hass: { states: S }, dense: true }); const n = m.trouver(e => typeof e.type === 'function' && e.type.name === 'VeilleChauffage').length; m.demonter(); return n; };
  assert.deepEqual([veille('light.a'), veille(CLIM)], [0, 1]);
});
