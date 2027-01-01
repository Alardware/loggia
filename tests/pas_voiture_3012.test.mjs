// « Ce n'est pas une voiture » (30/12, ADR 0443 ; suite de l'ADR 0422) : un vélo électrique publie un compteur, une autonomie et un antivol.
// Rien dans ses entités ne le distingue d'une voiture : un administrateur le dit, une fois, et peut revenir. Le serveur lit la même clé
// (tests/fixtures/appareils_alertes_parite.json, tests/python/test_lotc2_appareils.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const { setLoggiaState, estTraceur, cfgVal, pasUneVoiture, CLE_PAS_VOITURES } = await import('../src/state.js');
const C = await import('../src/composes.js');
const B = await import('../src/composesboot.js');
const { default: ReglagePasVoiture } = await import('../src/pasvoiture.jsx');
const { default: PasVoitures } = await import('../src/views/pasvoitures.jsx');
const { FicheCompose } = await import('../src/cartes/compose.jsx');
const { objetsDeLaMaison } = await import('../src/vues/objets.jsx');

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setTimeout(r, 0));
const TU = new Date().toISOString();

/** Un vélo électrique qui publie tout ce qu'une voiture publie, et une vraie voiture. `position` : le vélo donne-t-il la sienne ? */
function maison({ position = true } = {}) {
  const e = (id, dev, classe, plus = {}) => ({ ...entity(id, { device: dev, platform: dev === 'velo' ? 'marque_de_velos' : 'marque_de_voitures', ...plus }), device_class: classe });
  const s = (id, v, attributs = {}) => { const [i, o] = state(id, v, attributs); return [i, { ...o, last_changed: TU, last_updated: TU }]; };
  const km = { device_class: 'distance', unit_of_measurement: 'km', state_class: 'measurement' };
  return {
    areas: [], floors: [], energyPrefs: null, devices: [device('velo', 'Vélo cargo'), device('auto', 'Berline')],
    entities: ['velo', 'auto'].flatMap(d => [e('sensor.' + d + '_compteur', d, 'distance', { key: 'odometer' }), e('sensor.' + d + '_autonomie', d, 'distance', { key: 'range' }),
      e('sensor.' + d + '_pile', d, 'battery'), e('lock.' + d + '_antivol', d, null), ...(position || d === 'auto' ? [e('device_tracker.' + d, d, null)] : [])]),
    states: states(...['velo', 'auto'].flatMap(d => [s('sensor.' + d + '_compteur', 812, km), s('sensor.' + d + '_autonomie', 60, km),
      s('sensor.' + d + '_pile', 14, { device_class: 'battery', unit_of_measurement: '%' }), s('lock.' + d + '_antivol', 'locked'),
      ...(position || d === 'auto' ? [s('device_tracker.' + d, 'home', { source_type: 'gps', latitude: 48.85, longitude: 2.35, friendly_name: d })] : [])])),
  };
}
const poser = (fx, cfg = {}) => setLoggiaState({ index: fx ? indexOf(fx) : null, ent: {}, cfg, resolved: null });
const MARQUE = { [CLE_PAS_VOITURES]: { velo: true } };
const voitures = (fx) => C.composesDe(indexOf(fx), fx.states).filter(c => c.genre === 'voiture').map(c => c.appareil).sort();
const avec = async (fx, cfg, f) => { poser(fx, cfg); try { return await f(); } finally { poser(null); setLoggiaState({ save: undefined }); } };

test('un appareil sorti des voitures n’en est plus une ; les autres restent, et une valeur abîmée ne sort personne', () => {
  const fx = maison();
  const lues = (cfg) => { poser(fx, cfg); try { return voitures(fx); } finally { poser(null); } };
  assert.deepEqual(lues({}), ['auto', 'velo'], 'sans réglage, le vélo passe pour une voiture : c’est le défaut à corriger');
  assert.deepEqual(lues(MARQUE), ['auto']);
  for (const abimee of [{ velo: 'oui' }, { velo: false }, ['velo'], 'velo', 1]) assert.deepEqual(lues({ [CLE_PAS_VOITURES]: abimee }), ['auto', 'velo'], JSON.stringify(abimee));
});

test('la liste gardée en mémoire se refait quand le réglage change, sans que l’index bouge', () => {
  const fx = maison(), index = indexOf(fx);
  const lues = () => C.composesDe(index, fx.states).filter(c => c.genre === 'voiture').length;
  poser(fx); assert.equal(lues(), 2);
  poser(fx, MARQUE); assert.equal(lues(), 1);
  poser(fx); assert.equal(lues(), 2);
  poser(null);
});

test('avec une position, il prend la carte d’un traceur, et sa pile rejoint les autres ; sans, celle de son antivol', () => avec(maison(), MARQUE, async () => {
  // La découverte se charge à la demande : on l'attend, comme l'écran.
  await new Promise(ok => { B.quandComposes(ok); if (B.composes(indexOf(maison()))) ok(); });
  assert.equal(pasUneVoiture('velo'), true);
  assert.equal(estTraceur('device_tracker.velo'), true);
  assert.equal(estTraceur('device_tracker.auto'), false, 'la vraie voiture garde sa carte');
  assert.equal(estTraceur('sensor.velo_pile'), false);
  const objets = (fx, cfg) => { poser(fx, cfg); return objetsDeLaMaison({ states: fx.states }, [], new Set()); };
  const cles = (o) => o.map(x => x.cle || x.id).filter(k => /velo|auto/.test(k)).sort();
  const pile = (o) => (o.find(x => x.cle === 'groupe:piles') || { membres: [] }).membres.map(x => (x && x.id) || x);
  const avant = objets(maison(), {});
  assert.deepEqual([cles(avant), pile(avant)], [['obj:app:auto', 'obj:app:velo'], []]);
  const apres = objets(maison(), MARQUE);
  assert.deepEqual([cles(apres), pile(apres)], [['device_tracker.velo', 'obj:app:auto'], ['sensor.velo_pile']]);
  assert.deepEqual(cles(objets(maison({ position: false }), MARQUE)), ['lock.velo_antivol', 'obj:app:auto'], 'une carte par appareil : sa commande');
  // Un phare : sa carte de lampe, et la position reste.
  const eclaire = maison();
  eclaire.entities.push(entity('light.velo_phare', { device: 'velo', platform: 'marque_de_velos' }));
  Object.assign(eclaire.states, states(state('light.velo_phare', 'off', { friendly_name: 'Phare' })));
  assert.deepEqual(cles(objets(eclaire, MARQUE)), ['device_tracker.velo', 'light.velo_phare', 'obj:app:auto']);
}));

test('la rangée : à un administrateur seulement ; un appui l’écrit pour cet appareil et propose d’annuler', () => avec(maison(), { [CLE_PAS_VOITURES]: { ancien: true } }, async () => {
  const annonces = [], ecouteur = (e) => annonces.push(e.detail);
  const avantFenetre = globalThis.window;
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  globalThis.window.addEventListener('loggia:annulable', ecouteur);
  setLoggiaState({ save: () => Promise.resolve(true) });
  const props = (admin) => ({ hass: { user: { is_admin: admin } }, appareil: 'velo', nom: 'Vélo cargo' });
  try {
    const ordinaire = monter(ReglagePasVoiture, props(false));
    assert.equal(ordinaire.trouver(e => e.props && e.props.role === 'switch').length, 0);
    ordinaire.demonter();
    const m = monter(ReglagePasVoiture, props(true));
    const bascule = () => m.trouver(e => e.props && e.props.role === 'switch')[0];
    assert.equal(bascule().props['aria-checked'], false);
    m.appuyer(bascule(), 'onClick');
    await tick(); await tick();
    assert.deepEqual(cfgVal(CLE_PAS_VOITURES), { ancien: true, velo: true }, 'les autres appareils ne bougent pas');
    assert.equal(annonces.length, 1);
    assert.equal(annonces[0].texte, 'Vélo cargo n’est plus une voiture');
    annonces[0].defaire();
    await tick();
    assert.deepEqual(cfgVal(CLE_PAS_VOITURES), { ancien: true }, 'Annuler remet la voiture');
    m.demonter();
    // Refusée par le serveur : rien à annuler.
    setLoggiaState({ save: () => Promise.resolve(false) });
    const r = monter(ReglagePasVoiture, props(true));
    r.appuyer(r.trouver(e => e.props && e.props.role === 'switch')[0], 'onClick');
    await tick(); await tick();
    assert.equal(annonces.length, 1);
    r.demonter();
  } finally { globalThis.window.removeEventListener('loggia:annulable', ecouteur); globalThis.window = avantFenetre; }
}));

test('la popup ouverte se ferme quand il n’y a plus rien à montrer, et devient celle du traceur sinon', async () => {
  const fermee = (fx, cfg) => avec(fx, cfg, () => {
    let n = 0;
    const m = monter(FicheCompose, { cle: 'obj:app:velo', hass: { states: fx.states, user: { is_admin: true } }, onClose: () => { n += 1; } });
    m.effets(); m.demonter();
    return n;
  });
  C.composesDe(indexOf(maison()), {});
  assert.equal(await fermee(maison({ position: false }), {}), 0, 'une voiture : la popup reste');
  assert.equal(await fermee(maison({ position: false }), MARQUE), 1, 'sans position : elle se ferme');
  assert.equal(await fermee(maison(), MARQUE), 0, 'avec une position : la fiche du traceur');
  const muette = maison({ position: false }); muette.states = {};
  assert.equal(await fermee({ ...muette, entities: muette.entities.map(e => ({ ...e, translation_key: null })) }, {}), 0, 'une voiture que l’écran ne lit plus un instant garde sa popup');
});

test('Paramètres : une rangée par appareil sorti des voitures, et le geste qui l’y remet', () => avec(maison(), { [CLE_PAS_VOITURES]: { velo: true, disparu: true } }, async () => {
  setLoggiaState({ save: () => Promise.resolve(true) });
  const Rang = ({ titre, desc, children }) => createElement('div', null, titre, ' · ', desc, children);
  const html = renderToStaticMarkup(createElement(PasVoitures, { Rang }));
  assert.ok(html.includes('Vélo cargo · Vous avez dit que ce n’est pas une voiture.') && html.includes('aria-label="Vélo cargo : c’est une voiture"'));
  assert.ok(!html.includes('disparu'), 'un appareil que Home Assistant n’a plus ne se montre pas');
  const m = monter(PasVoitures, { Rang });
  m.appuyer(m.trouver(e => e.type === 'button')[0], 'onClick');
  await tick(); await tick();
  assert.deepEqual(cfgVal(CLE_PAS_VOITURES), { disparu: true });
  m.demonter();
  poser(maison());
  assert.equal(renderToStaticMarkup(createElement(PasVoitures, { Rang })), '', 'rien à dire, rien à montrer');
}));

test('où la rangée se montre, et ce qu’elle ne coûte pas au démarrage', () => {
  assert.ok(lire('src/voiture.jsx').includes('<ReglagePasVoiture hass={hass} appareil={c.appareil} nom={v.nom} rangee={RANGEE} />'));
  assert.ok(lire('src/fichetraceur.jsx').includes('{pasUneVoiture(appareil) && <ReglagePasVoiture hass={hass} appareil={appareil} nom={v.nom} />}'), 'un traceur ordinaire n’en parle pas');
  const p = lire('src/views/parametres.jsx');
  assert.ok(p.includes('<PasVoitures Rang={LigneTel} />') && p.includes('<PasVoitures Rang={Ligne} />'), 'au téléphone et sur grand écran');
  for (const f of ['src/main.jsx', 'src/boot.jsx', 'src/App.jsx', 'src/state.js']) assert.ok(!lire(f).includes("pasvoiture.jsx'"), f);
});

test('l’écran et le serveur lisent la même clé, réservée aux administrateurs', () => {
  assert.ok(lire('custom_components/loggia/appareils_alertes.py').includes('CLE_PAS_VOITURES = "' + CLE_PAS_VOITURES + '"'));
  assert.ok(!lire('custom_components/loggia/store.py').includes(CLE_PAS_VOITURES), 'hors des clés ouvertes à tous');
});
