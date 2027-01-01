// Trois silences qui ne sont pas des pannes (30/12, ADR 0442) : un flux de caméra que plus rien ne publie, une détection coupée dans
// l'application de sa caméra, une pile dont l'appareil n'a pas de niveau à donner. Et l'envers, tenu ici autant : une vraie panne reste dite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { area, device, entity, state, states, indexOf } from './fixtures.mjs';
import { ctxDe } from './maison_capteurs.mjs';
import { buildIndex, registresDuComposant } from '../src/discovery.js';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const { setLoggiaState } = await import('../src/state.js');
const G = await import('../src/groupes.js');
const P = await import('../src/piles.js');
const { objetsDeLaMaison, jugerObjet } = await import('../src/vues/objets.jsx');
const { ordreCandidats, roomEntitiesBrutes } = await import('../src/app/decouverte.jsx');
const { statsObjets } = await import('../src/objets.js');
const { RoomBinarySheet } = await import('../src/fichecapteur.jsx');
const { BRIQUES_CAPTEUR } = await import('../src/appareils/fiches.jsx');
const D = await import('../src/demo.js');

const SEUILS = { alerte: 15, danger: 5 };
/** Un porche (une caméra à deux flux, sa détection de fumée, son mouvement), un détecteur seul, un thermomètre et un bouton. */
function maison(v = {}) {
  const val = { haut: 'idle', bas: 'idle', fumee: 'off', mouvement: 'off', seul: 'off', temp: '20.4', pileTemp: '80', pileBouton: '60', restored: false, ...v };
  const cap = (id, dev, classe, o = {}) => ({ ...entity(id, { device: dev, ...o }), device_class: classe });
  const s = (id, x, classe, plus = {}) => state(id, x, { friendly_name: id, ...(classe ? { device_class: classe } : {}), ...plus });
  return {
    areas: [area('porche', 'Porche'), area('atelier', 'Atelier')], floors: [], energyPrefs: null,
    devices: [device('cam', 'Caméra porche', 'porche'), device('det', 'Détecteur atelier', 'atelier'), device('th', 'Thermomètre atelier', 'atelier'), device('bt', 'Bouton atelier', 'atelier')],
    entities: [cap('camera.porche_haute', 'cam', null), cap('camera.porche_moyenne', 'cam', null), cap('binary_sensor.porche_fumee', 'cam', 'smoke'), cap('binary_sensor.porche_mouvement', 'cam', 'motion'),
      cap('binary_sensor.atelier_fumee', 'det', 'smoke'), cap('sensor.atelier_temperature', 'th', 'temperature'), cap('sensor.atelier_thermometre_pile', 'th', 'battery', { category: 'diagnostic' }),
      cap('sensor.atelier_bouton_pile', 'bt', 'battery', { category: 'diagnostic' })],
    states: states(s('camera.porche_haute', val.haut, null, val.restored ? { restored: true } : {}), s('camera.porche_moyenne', val.bas), s('binary_sensor.porche_fumee', val.fumee, 'smoke'),
      s('binary_sensor.porche_mouvement', val.mouvement, 'motion'), s('binary_sensor.atelier_fumee', val.seul, 'smoke'), s('sensor.atelier_temperature', val.temp, 'temperature', { unit_of_measurement: '°C' }),
      s('sensor.atelier_thermometre_pile', val.pileTemp, 'battery', { unit_of_measurement: '%' }), s('sensor.atelier_bouton_pile', val.pileBouton, 'battery', { unit_of_measurement: '%' })),
  };
}
const PIECES = ['Porche', 'Atelier'];
function avec(v, f) {
  const fx = maison(v);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: { loggia_rooms: PIECES.map(room => ({ room })) }, resolved: null });
  try { return f(fx, objetsDeLaMaison({ states: fx.states }, [], new Set())); } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
}
const noms = (ids) => new Map(ids.map(id => [id, id.split('.')[1]]));
const DET = ['binary_sensor.porche_fumee', 'binary_sensor.atelier_fumee'];

/* ── Un flux que plus rien ne publie ── */
test('une caméra dont un flux n’existe plus garde la carte de celui qui répond', () => {
  const carte = (v) => avec(v, (fx) => roomEntitiesBrutes({ states: fx.states }, 'Porche').filter(id => id.startsWith('camera.')));
  assert.deepEqual(carte({}), ['camera.porche_haute'], 'les deux répondent : l’ordre des noms, comme avant');
  assert.deepEqual(carte({ haut: 'unavailable', restored: true }), ['camera.porche_moyenne']);
  assert.deepEqual(carte({ haut: 'unavailable' }), ['camera.porche_moyenne'], 'un flux muet cède aussi à celui qui répond');
  assert.deepEqual(carte({ haut: 'unavailable', bas: 'unavailable', restored: true }), ['camera.porche_haute'], 'toute la caméra muette : une carte, en panne');
});

test('Objets ne compte pas ce flux parmi les absentes, et compte la caméra quand elle se tait en entier', () => {
  const absentes = (v) => avec(v, (fx, objets) => statsObjets(objets).absentes);
  assert.equal(absentes({}), 0);
  assert.equal(absentes({ haut: 'unavailable', restored: true }), 0);
  assert.ok(absentes({ haut: 'unavailable', bas: 'unavailable', restored: true }) >= 1, 'une vraie panne reste dite');
});

test('la règle ne touche pas aux pannes ordinaires : ni rang, ni classe, ni autre domaine ne cède sa place', () => {
  const S = { 'sensor.a': { state: 'unavailable', attributes: { device_class: 'temperature' } }, 'sensor.b': { state: '20', attributes: { device_class: 'temperature' } } };
  const tri = (s) => [{ id: 'sensor.b', rang: 1 }, { id: 'sensor.a', rang: 1 }].sort(ordreCandidats(s)).map(x => x.id);
  assert.deepEqual(tri(S), ['sensor.a', 'sensor.b'], 'un capteur en panne garde sa carte');
  const R = { ...S, 'sensor.a': { state: 'unavailable', attributes: { device_class: 'temperature', restored: true } } };
  assert.deepEqual(tri(R), ['sensor.b', 'sensor.a'], 'sauf quand plus rien ne le publie');
  assert.deepEqual([{ id: 'sensor.b', rang: 2 }, { id: 'light.x', rang: 0 }].sort(ordreCandidats({ ...S, 'light.x': { state: 'unavailable', attributes: { restored: true } } })).map(x => x.id), ['light.x', 'sensor.b'], 'la commande reste devant');
});

/* ── Une détection coupée dans son application ── */
test('Sécurité : une détection coupée se dit, sans être une panne ni compter parmi ceux qui veillent', () => {
  const fx = maison({ fumee: 'unavailable' }), ctx = ctxDe(fx, PIECES);
  const v = G.vueSecurite(DET, fx.states, noms(DET), ctx);
  assert.deepEqual([v.phrase, v.ton, v.regarder, v.muets, v.coupees], ['1 détecteur, rien à signaler', null, false, [], ['binary_sensor.porche_fumee']]);
  assert.deepEqual(v.puces.at(-1), { t: '1 détection désactivée', glyphe: 'ban', ton: null });
  // Il n'en reste qu'elles : la carte ne promet pas de surveiller.
  const seule = G.vueSecurite(['binary_sensor.porche_fumee'], fx.states, noms(DET), ctx);
  assert.deepEqual([seule.phrase, seule.puces, seule.regarder], ['1 détection désactivée', [], false]);
});

test('Sécurité : caméra muette, détecteur sans caméra, valeur inconnue : une panne, comme avant', () => {
  const dire = (v, ids = DET) => { const fx = maison(v); return G.vueSecurite(ids, fx.states, noms(ids), ctxDe(fx, PIECES)); };
  assert.deepEqual(dire({ fumee: 'unavailable', haut: 'unavailable', bas: 'unavailable' }).muets, ['binary_sensor.porche_fumee'], 'la caméra entière ne répond plus');
  assert.deepEqual(dire({ seul: 'unavailable' }).muets, ['binary_sensor.atelier_fumee'], 'un vrai détecteur de fumée muet');
  assert.equal(dire({ seul: 'unavailable' }).regarder, true);
  assert.deepEqual(dire({ fumee: 'unknown' }).muets, ['binary_sensor.porche_fumee'], '`unknown` n’est pas un arrêt');
  // Elle sonne : une fumée entendue passe toujours devant.
  assert.equal(dire({ fumee: 'on' }).ton, 'bad');
  // Sans contexte (un appel ancien), rien n'est excusé.
  const fx = maison({ fumee: 'unavailable' });
  assert.deepEqual(G.vueSecurite(DET, fx.states, noms(DET)).muets, ['binary_sensor.porche_fumee']);
});

test('Objets et Présence : la même règle', () => {
  avec({ fumee: 'unavailable', mouvement: 'unavailable' }, (fx, objets) => {
    const g = objets.find(o => o.cle === 'groupe:securite');
    assert.deepEqual([g.membres.length, g.muetsMembres], [2, 0]);
    assert.equal(jugerObjet({ states: fx.states }, g), 'bonne');
    assert.equal(statsObjets(objets).absentes, 0);
  });
  avec({ seul: 'unavailable' }, (fx, objets) => assert.equal(jugerObjet({ states: fx.states }, objets.find(o => o.cle === 'groupe:securite')), 'regarder'));
  const fx = maison({ mouvement: 'unavailable' }), id = 'binary_sensor.porche_mouvement';
  assert.match(G.vuePresence([id], fx.states, noms([id]), {}, Date.now(), ctxDe(fx, PIECES)).puces[0].t, / · désactivée$/);
  const mort = maison({ mouvement: 'unavailable', haut: 'unavailable', bas: 'unavailable' });
  assert.match(G.vuePresence([id], mort.states, noms([id]), {}, Date.now(), ctxDe(mort, PIECES)).puces[0].t, / · muet$/);
});

test('sa fiche dit « Désactivée » et pourquoi, sans liseré de panne ; une panne garde « Indisponible »', () => {
  const fiche = (v) => avec(v, (fx) => renderToStaticMarkup(createElement(RoomBinarySheet, { id: 'binary_sensor.porche_fumee', briques: BRIQUES_CAPTEUR, hass: { states: fx.states } })));
  const coupee = fiche({ fumee: 'unavailable' });
  assert.ok(coupee.includes('Désactivée') && coupee.includes('elle est sans doute coupée dans son application'));
  assert.ok(!coupee.includes('o-panne') && !coupee.includes('Indisponible'));
  const morte = fiche({ fumee: 'unavailable', haut: 'unavailable', bas: 'unavailable' });
  assert.ok(morte.includes('Indisponible') && !morte.includes('Désactivée'));
});

test('l’écran et le serveur ont la même règle : un silence de caméra qui répond n’est pas une panne', () => {
  const py = readFileSync(new URL('../custom_components/loggia/alertes.py', import.meta.url), 'utf8');
  assert.match(py, /def _entendue/);
});

/* ── Une pile sans niveau ── */
test('Piles : l’appareil répond sans donner de niveau : ni muette, ni « à regarder »', () => {
  const lirePiles = (v) => { const fx = maison(v); return P.pilesDeLaMaison(fx.states, ctxDe(fx, PIECES)); };
  const p = (v) => lirePiles(v).find(x => x.id === 'sensor.atelier_thermometre_pile');
  assert.deepEqual([p({ pileTemp: 'unknown' }).muette, p({ pileTemp: 'unknown' }).sansNiveau], [false, true]);
  const vue = P.vuePiles(lirePiles({ pileTemp: 'unknown' }), SEUILS);
  assert.deepEqual([vue.regarder, vue.ton, vue.muettes.length, vue.aChanger.length], [false, null, 0, 0]);
  assert.deepEqual(vue.ordre.map(x => x.id), ['sensor.atelier_bouton_pile', 'sensor.atelier_thermometre_pile'], 'elle est listée, après celles qui ont un niveau');
  avec({ pileTemp: 'unknown' }, (fx, objets) => assert.equal(objets.find(o => o.cle === 'groupe:piles').muetsMembres, 0));
});

test('Piles : `unavailable`, un appareil qui se tait en entier, ou qui n’a que sa pile : muette, comme avant', () => {
  const p = (v, id = 'sensor.atelier_thermometre_pile') => { const fx = maison(v); return P.pilesDeLaMaison(fx.states, ctxDe(fx, PIECES)).find(x => x.id === id); };
  assert.equal(p({ pileTemp: 'unavailable' }).muette, true, 'une pile à plat fait cela');
  assert.equal(p({ pileTemp: 'unknown', temp: 'unknown' }).muette, true);
  assert.equal(p({ pileBouton: 'unknown' }, 'sensor.atelier_bouton_pile').muette, true, 'rien ne dit que ce bouton marche encore');
  assert.equal(p({ pileTemp: '12' }).muette, false);
  const fx = maison({ pileTemp: '12' });
  assert.equal(P.vuePiles(P.pilesDeLaMaison(fx.states, ctxDe(fx, PIECES)), SEUILS).aChanger.length, 1);
});

/* ── La démo porte les trois ── */
test('la démo : `?demo&silences=faux` pose les trois silences, et aucun ne s’ajoute aux absentes', async () => {
  const lireDemo = async (variante) => {
    const m = D.maisonDeLEauDemo({});
    D.varianteSilences(m.states, variante);
    const r = await registresDuComposant({ callWS: async () => ({ index: m.index() }) });
    setLoggiaState({ index: buildIndex({ ...r, states: m.states }), ent: {}, cfg: { loggia_rooms: ['Entrée', 'Salon', 'Cuisine'].map(room => ({ room })) }, resolved: null });
    try {
      const o = objetsDeLaMaison({ states: m.states }, [], new Set());
      return { S: m.states, absentes: statsObjets(o).absentes, surete: o.find(x => x.cle === 'groupe:securite').membres, cameras: roomEntitiesBrutes({ states: m.states }, 'Entrée').filter(id => id.startsWith('camera.')) };
    } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
  };
  const avant = await lireDemo(null), apres = await lireDemo('faux');
  assert.equal(avant.S[D.SILENCES_DEMO.detection], undefined, 'la démo ordinaire n’en a pas');
  assert.equal(apres.S[D.SILENCES_DEMO.flux].attributes.restored, true);
  assert.equal(apres.S[D.SILENCES_DEMO.pile].state, 'unknown');
  assert.ok(apres.surete.includes(D.SILENCES_DEMO.detection), 'la détection coupée est dans Sécurité');
  assert.deepEqual(apres.cameras, ['camera.entree'], 'la carte reste au flux qui répond');
  assert.equal(apres.absentes, avant.absentes);
});
