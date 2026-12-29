/* Lot G (ADR 0409) : une fenêtre BASCULÉE (M9).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - la poignée se reconnaît à ce qu'elle PUBLIE — un `sensor` du même appareil dont les valeurs disent la bascule, l'ouvert ET le
 *    fermé, dans l'une des sept langues —, jamais à un nom ; indisponible, elle n'est pas lue ;
 *  - la tuile dit « Basculée depuis 4 min » (depuis le geste de la POIGNÉE), la popup « Basculée » et son alerte ; le contact reste
 *    maître : fermé, il n'y a pas de bascule ; une poignée qui se tait, ou qu'on n'a pas lue, ne change rien de ce qui était dit ;
 *  - le dessin incline le vantail, respire, et s'immobilise sous « Animations réduites » ;
 *  - les listes de mots du serveur et de l'écran sont les mêmes (`basculee.py`, `basculee.js`) ;
 *  - la démo porte le cas : une fenêtre de chambre basculée depuis 52 minutes, ouverte en grand avant. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter, documentFaux, horlogeFausse } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const B = await import('../src/basculee.js');
const O = await import('../src/ouverture.js');
const { default: Dessin } = await import('../src/dessinouverture.jsx');
const { default: CarteOuverture } = await import('../src/carteouverture.jsx');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));
const MIN = 60000;
const nb = (t) => (t == null ? t : String(t).replace(/\u00a0/g, ' '));
const iso = (t) => new Date(t).toISOString();

const A = (h, m) => new Date(2026, 11, 14, h, m).getTime();
const MINUIT = A(0, 0);
const NOW = A(17, 30);
const contact = (state_, lc, classe = 'window') => ({ state: state_, last_changed: iso(lc), attributes: { device_class: classe, friendly_name: 'Fenêtre' } });
const poignee = (state_, lc) => ({ state: state_, last_changed: iso(lc), attributes: { options: ['closed', 'tilted', 'open'] } });

/* ── La reconnaissance ── */

test('M9 : une poignée dit la bascule, l’ouvert ET le fermé — dans les sept langues ; deux mots sur trois, ce n’est pas une poignée', () => {
  [['closed', 'tilted', 'open'], ['fermée', 'basculée', 'ouverte'], ['Geschlossen', 'Gekippt', 'Offen'], ['cerrada', 'inclinada', 'abierta'],
    ['chiusa', 'ribaltata', 'aperta'], ['gesloten', 'gekanteld', 'geopend'], ['zamknięte', 'uchylone', 'otwarte'], ['closed', 'Kippstellung', 'opened'],
  ].forEach(l => assert.equal(B.estListePoignee(l), true, l.join(' / ')));
  [['open', 'closed'], ['tilted', 'open'], ['tilted', 'closed'], ['on', 'off', 'tilted'], [], null, 'tilted open closed', [1, 2, 3]]
    .forEach(l => assert.equal(B.estListePoignee(l), false, JSON.stringify(l)));
});

test('M9 : « basculée » n’est ni ouvert ni fermé ; les accents, la casse et la ponctuation ne comptent pas', () => {
  assert.equal(B.ditBascule('Basculée'), true);
  assert.equal(B.ditBascule('TILTED'), true);
  assert.equal(B.ditBascule('oscillo-battante'), true);
  assert.equal(B.ditOuvert('tilted'), false);
  assert.equal(B.ditOuvert('Ouverte'), true);
  assert.equal(B.ditFerme('Fermée'), true);
  assert.equal(B.ditFerme('entrouverte'), false, 'des mots entiers');
  assert.deepEqual(B.motsDe('Fermée / à clé'), ['fermee', 'a', 'cle']);
});

const maison = (voisins, devPoignee = 'f') => ({
  areas: [], devices: [device('f', 'Fenêtre'), device('g', 'Autre')], floors: [], energyPrefs: null,
  entities: [entity('binary_sensor.fenetre', { device: 'f' }), ...voisins.map(([id, dev]) => entity(id, { device: dev || devPoignee }))],
  states: {},
});

test('M9 : la poignée est le sensor du MÊME appareil que le contact — jamais un autre appareil, jamais un nom', () => {
  const S = {
    'sensor.fenetre_poignee': poignee('tilted', NOW - 5 * MIN), 'sensor.autre_poignee': poignee('tilted', NOW),
    'sensor.fenetre_etat': { state: 'x', attributes: { friendly_name: 'Poignée de la fenêtre' } },
    'binary_sensor.fenetre': contact('on', NOW - 60 * MIN),
  };
  assert.deepEqual(B.poigneeDe(['binary_sensor.fenetre', 'sensor.fenetre_etat', 'sensor.fenetre_poignee'], S), { id: 'sensor.fenetre_poignee', bascule: true });
  assert.equal(B.poigneeDe(['binary_sensor.fenetre', 'sensor.fenetre_etat'], S), null, 'un nom « poignée » sans les trois mots ne suffit pas');
  assert.equal(B.poigneeDe([], S), null);
  assert.equal(B.poigneeDe(null, S), null);
  assert.deepEqual(B.poigneeDe(['sensor.fenetre_poignee'], { 'sensor.fenetre_poignee': poignee('open', NOW) }), { id: 'sensor.fenetre_poignee', bascule: false });
  assert.equal(B.poigneeDe(['select.fenetre_poignee'], { 'select.fenetre_poignee': poignee('tilted', NOW) }), null, 'un sensor, pas un select');
});

test('M9 : une poignée qui ne répond pas n’est pas lue — le contact décide seul', () => {
  ['unavailable', 'unknown'].forEach(e => assert.equal(B.poigneeDe(['sensor.p'], { 'sensor.p': poignee(e, NOW) }), null, e));
});

test('M9 : les listes de mots sont les mêmes à l’écran et au serveur', () => {
  const js = lire('src/basculee.js');
  const py = lire('custom_components/loggia/basculee.py');
  const deJs = (nom) => [...js.match(new RegExp('export const ' + nom + ' = \\[([^\\]]*)\\]'))[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const dePy = (nom) => [...py.match(new RegExp('^' + nom + ' = \\(([^)]*)\\)', 'm'))[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  ['RACINES_BASCULE', 'MOTS_OUVERT', 'MOTS_FERME'].forEach(n => {
    assert.ok(deJs(n).length > 5, n);
    assert.deepEqual(dePy(n), deJs(n), n);
  });
});

/* ── La tuile ── */

const DEBUT = MINUIT;
const jourPoignee = [{ t: NOW - 130 * MIN, s: 'open' }, { t: NOW - 52 * MIN, s: 'tilted' }];
const vue = (o) => O.vueTuileOuverture({ debut: DEBUT, maintenant: NOW, ...o });

test('M9 : la tuile — « Basculée depuis 52 min », « basculée à 16:38 » : depuis le geste de la poignée, pas depuis l’ouverture', () => {
  const v = vue({ st: contact('on', NOW - 130 * MIN), etats: [{ t: NOW - 130 * MIN, s: 'on' }], bascule: { etats: jourPoignee, st: poignee('tilted', NOW - 52 * MIN) } });
  assert.deepEqual([nb(v.etat), nb(v.sous), v.ton, v.bascule, v.ouvert], ['Basculée depuis 52 min', 'basculée à 16:38', 'ouvert', true, true]);
});

test('M9 : le contact reste maître — fermé, la poignée n’y change rien ; sans bascule, la tuile dit « Ouverte » comme avant', () => {
  const ferme = vue({ st: contact('off', NOW - 3 * MIN), etats: [{ t: NOW - 3 * MIN, s: 'off' }], bascule: { etats: jourPoignee, st: poignee('tilted', NOW - 52 * MIN) } });
  assert.deepEqual([ferme.etat, ferme.ouvert, ferme.bascule], ['Fermée', false, undefined]);
  const ouverte = vue({ st: contact('on', NOW - 130 * MIN), etats: [{ t: NOW - 130 * MIN, s: 'on' }], bascule: null });
  assert.deepEqual([nb(ouverte.etat), ouverte.bascule], ['Ouverte depuis 2 h 10', undefined]);
});

test('M9 : poignée pas encore lue : « Basculée » seul ; basculée depuis avant minuit : « depuis plus de » — comme l’ouverte', () => {
  const st = contact('on', NOW - 600 * MIN);
  const sansLecture = vue({ st, etats: null, bascule: { etats: null, st: poignee('tilted', NOW - 5 * MIN) } });
  assert.deepEqual([sansLecture.etat, sansLecture.sous], ['Basculée', null]);
  const hier = vue({ st, etats: [{ t: MINUIT - 600 * MIN, s: 'on' }], bascule: { etats: [{ t: MINUIT - 60 * MIN, s: 'tilted' }], st: poignee('tilted', MINUIT - 60 * MIN) } });
  assert.deepEqual([nb(hier.etat), hier.sous], ['Basculée depuis plus de 17 h 30', 'basculée avant minuit']);
});

test('M9 : un ouvrant sans nom (`opening`) est « basculé »', () => {
  const v = vue({ st: contact('on', NOW - 130 * MIN, 'opening'), etats: [{ t: NOW - 130 * MIN, s: 'on' }], bascule: { etats: jourPoignee, st: poignee('tilted', NOW - 52 * MIN) } });
  assert.deepEqual([nb(v.etat), nb(v.sous)], ['Basculé depuis 52 min', 'basculé à 16:38']);
});

/* ── La popup ── */

test('M9 : le haut de la popup — « Basculée », « depuis 52 min 00 s » à la seconde, « Basculée à 16:38 »', () => {
  const h = O.vueHautOuverture({ st: contact('on', NOW - 130 * MIN), jour: { fois: 1 }, depuis: NOW - 130 * MIN, debut: DEBUT, maintenant: NOW, bascule: { depuis: NOW - 52 * MIN } });
  assert.deepEqual([nb(h.etat), nb(h.depuis), nb(h.sous), h.ouvert, h.bascule], ['Basculée', 'depuis 52 min 00 s', 'Basculée à 16:38', true, true]);
  const ferme = O.vueHautOuverture({ st: contact('off', NOW - 3 * MIN), jour: { fois: 1, finDerniere: NOW - 3 * MIN }, depuis: NOW - 3 * MIN, debut: DEBUT, maintenant: NOW, bascule: { depuis: NOW - 52 * MIN } });
  assert.deepEqual([ferme.etat, ferme.bascule], ['Fermée', undefined], 'le contact reste maître');
  const hier = O.vueHautOuverture({ st: contact('on', MINUIT - 60 * MIN), jour: { fois: 0 }, depuis: null, debut: DEBUT, maintenant: NOW, bascule: { depuis: null } });
  assert.deepEqual([nb(hier.etat), nb(hier.depuis), hier.sous], ['Basculée', 'depuis plus de 17 h 30', 'Basculée avant minuit']);
});

test('M9 : l’alerte parle de la bascule, depuis le geste de la poignée — et se tait avant le délai', () => {
  const st = contact('on', NOW - 130 * MIN);
  assert.equal(O.alerteOuverture({ st, depuis: NOW - 52 * MIN, delai: 30, maintenant: NOW, bascule: true }), 'Basculée depuis plus de 30 min. Pensez à la fermer.');
  assert.equal(O.alerteOuverture({ st, depuis: NOW - 5 * MIN, delai: 30, maintenant: NOW, bascule: true }), null);
  assert.equal(O.alerteOuverture({ st, depuis: NOW - 52 * MIN, delai: 0, maintenant: NOW, bascule: true }), null, '« Jamais »');
  assert.equal(O.alerteOuverture({ st: contact('on', 0, 'opening'), depuis: NOW - 52 * MIN, delai: 30, maintenant: NOW, bascule: true }), 'Basculé depuis plus de 30 min. Pensez à le fermer.');
  assert.equal(O.alerteOuverture({ st, depuis: NOW - 52 * MIN, delai: 30, maintenant: NOW }), 'Ouverte depuis plus de 30 min. Pensez à la fermer.', 'sans bascule, comme avant');
});

/* ── Le dessin ── */

// ASSERTIONS MODIFIÉES (26/12, ADR 0425) : les ouvertures sont en 3D. Le vantail incliné laisse passer la lumière ; il ne « respire » plus :
// ne bouge que ce qui travaille, et le point ambre de l'état bat déjà.
test('M9 : le vantail incliné a son image ; une porte « basculée » se dessine ouverte', () => {
  const html = renderToStaticMarkup(createElement(Dessin, { type: 'fenetre', etat: 'basculee', hauteur: 70 }));
  assert.match(html, /data-dessin="fenetre-basculee"/);
  assert.doesNotMatch(html, /#[0-9a-fA-F]{3,6}\b/, 'que des jetons de thème');
  assert.match(renderToStaticMarkup(createElement(Dessin, { type: 'porte', etat: 'basculee' })), /data-dessin="porte-ouverte"/);
  assert.match(renderToStaticMarkup(createElement(Dessin, { type: 'fenetre', etat: 'ouverte' })), /data-dessin="fenetre-ouverte"/, 'les autres états ne bougent pas');
});

test('M9 : le vantail ne bouge pas ; le point de l’état bat, et s’immobilise sous « Animations réduites »', () => {
  const css = lire('src/index.css');
  assert.doesNotMatch(css, /o-ouv-respire/);
  // ASSERTION MODIFIÉE (26/12, ADR 0427) : ce qui bat est le disque derrière le point (`::before`), joué par la carte graphique ; il s'arrête toujours.
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .o-ouv-pouls::before { animation: none; } }'));
  assert.ok(css.includes('html.loggia-calme .o-ouv-pouls::before { animation: none; }'));
});

/* ── La tuile, montée ── */

function tuile(etatPoignee, etatContact = 'on', classe = 'window') {
  const fx = maison([['sensor.fenetre_poignee']]);
  const S = {
    'binary_sensor.fenetre': { entity_id: 'binary_sensor.fenetre', ...contact(etatContact, Date.now() - 130 * MIN, classe) },
    'sensor.fenetre_poignee': { entity_id: 'sensor.fenetre_poignee', ...poignee(etatPoignee, Date.now() - 52 * MIN) },
  };
  const demandes = [];
  const l = (id, ms, s, premier) => ({ ...(premier ? { entity_id: id } : {}), state: s, last_changed: iso(ms) });
  const hass = { states: S, callApi: (m, chemin) => { demandes.push(chemin); return Promise.resolve([
    [l('binary_sensor.fenetre', Date.now() - 130 * MIN, 'on', true)],
    [l('sensor.fenetre_poignee', Date.now() - 130 * MIN, 'open', true), l('sensor.fenetre_poignee', Date.now() - 52 * MIN, 'tilted')],
  ]); } };
  return { fx, S, hass, demandes };
}

/** 17 h 30, le temps d'un test : à l'heure réelle, « depuis 52 min » passait la veille entre minuit et 2 h 10, et la tuile disait « avant minuit ». */
const figerHeure = (t) => t.mock.timers.enable({ apis: ['Date'], now: NOW });

async function monterTuile(c) {
  const doc = documentFaux();
  doc.installer(); doc.suivre(() => c.hass);
  setLoggiaState({ index: indexOf({ ...c.fx, states: c.S }), ent: {}, cfg: {}, resolved: null });
  const m = monter(CarteOuverture, { id: 'binary_sensor.fenetre', hass: c.hass, nom: 'Fenêtre' });
  await tick(); await tick(); m.effets(); m.rendre();
  return { m, fin: () => { m.demonter(); doc.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); } };
}

test('M9 : la tuile montée — « Basculée depuis 52 min », le dessin incliné, UNE seule lecture pour le contact et la poignée', async (t) => {
  figerHeure(t);
  const c = tuile('tilted');
  const { m, fin } = await monterTuile(c);
  try {
    assert.match(nb(m.texte()), /Basculée depuis 52 min/);
    assert.match(nb(m.texte()), /basculée à \d\d:\d\d/);
    assert.equal(m.trouver(e => e && e.type === Dessin)[0].props.etat, 'basculee');
    assert.equal(c.demandes.length, 1);
    assert.deepEqual(decodeURIComponent(c.demandes[0].match(/filter_entity_id=([^&]+)/)[1]).split(',').sort(), ['binary_sensor.fenetre', 'sensor.fenetre_poignee']);
  } finally { fin(); }
});

test('M9 : poignée rabattue sur « ouverte » : la tuile redit « Ouverte », le dessin du vantail ouvert ; contact fermé : « Fermée »', async (t) => {
  figerHeure(t);
  const a = await monterTuile(tuile('open'));
  try {
    assert.match(nb(a.m.texte()), /Ouverte depuis 2 h 10/);
    assert.equal(a.m.trouver(e => e && e.type === Dessin)[0].props.etat, 'ouverte');
  } finally { a.fin(); }
  const b = await monterTuile(tuile('tilted', 'off'));
  try {
    assert.match(b.m.texte(), /Fermée/);
    assert.equal(b.m.trouver(e => e && e.type === Dessin)[0].props.etat, 'fermee', 'une poignée en retard ne rouvre pas la fenêtre');
  } finally { b.fin(); }
});

test('M9 : sans poignée, rien ne change — aucune lecture de plus, le même texte', async (t) => {
  figerHeure(t);
  const c = tuile('tilted');
  const sans = { ...c, fx: maison([]), S: { 'binary_sensor.fenetre': c.S['binary_sensor.fenetre'] } };
  sans.hass = { states: sans.S, callApi: (m, chemin) => { sans.demandes.push(chemin); return Promise.resolve([]); } };
  const { m, fin } = await monterTuile(sans);
  try {
    assert.match(nb(m.texte()), /Ouverte/);
    assert.doesNotMatch(m.texte(), /Basculée/);
    assert.ok(sans.demandes.every(d => !/poignee/.test(d)));
  } finally { fin(); }
});

/* ── La popup et la démo ── */

test('M9 : la popup lit la poignée avec la semaine, en une requête, et la suit', () => {
  const src = lire('src/ficheouverture.jsx');
  assert.ok(src.includes("const ids = poigneeId ? [id, poigneeId] : [id];"), 'une requête pour le contact et la poignée');
  assert.ok(src.includes("etat={haut.muet ? 'muette' : haut.bascule ? 'basculee' : haut.ouvert ? 'ouverte' : 'fermee'}"), 'le dessin de la popup');
  assert.ok(src.includes('bascule: !!bascule'), 'l’alerte parle de la bascule');
});

test('M9 : la démo porte le cas — la poignée de la chambre, basculée depuis 52 minutes, ouverte en grand avant', async () => {
  const { maisonCapteursDemo } = await import('../src/demo.js');
  const t = Date.now();
  const m = maisonCapteursDemo({ quand: t });
  const st = m.states['sensor.fenetre_chambre_poignee'];
  assert.deepEqual([st.state, st.attributes.options], ['tilted', ['closed', 'tilted', 'open']]);
  assert.ok(B.estListePoignee(st.attributes.options));
  assert.equal(Math.round((t - Date.parse(st.last_changed)) / MIN), 52);
  const ents = new Map(m.index().entities.map(e => [e.id, e]));
  assert.equal(ents.get('sensor.fenetre_chambre_poignee').device, ents.get('binary_sensor.fenetre_chambre').device, 'le même appareil que le contact');
  assert.equal(ents.get('sensor.fenetre_chambre_poignee').category, null);
  const h = m.historique('history/period/' + iso(t - 6 * 3600e3) + '?filter_entity_id=sensor.fenetre_chambre_poignee&minimal_response&no_attributes');
  assert.deepEqual(h[0].map(p => p.state), ['closed', 'open', 'tilted'], 'fermée au début de la lecture, ouverte en grand, puis basculée');
  const deux = m.historique('history/period/' + iso(t - 6 * 3600e3) + '?filter_entity_id=binary_sensor.fenetre_chambre,sensor.fenetre_chambre_poignee&minimal_response&no_attributes');
  assert.deepEqual(deux.map(l => l[0].entity_id).sort(), ['binary_sensor.fenetre_chambre', 'sensor.fenetre_chambre_poignee']);
});
