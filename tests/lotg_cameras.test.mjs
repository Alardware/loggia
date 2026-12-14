/* Lot G (ADR 0409) : sous l'image d'une caméra — M17 (ses positions mémorisées) et M18 (sa dernière heure).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - M17 : le `select` des positions se reconnaît à sa clé de traduction, sur l'appareil de la caméra, état « inconnu » compris ;
 *    jamais à un nom ; sans option ou indisponible, rien. Un appui = `select.select_option`, seulement sur ce geste, et le choix
 *    se voit puis expire. Les caméras Tapo de l'intégration locale se pilotent par crans ;
 *  - M17 (voisin) : un véhicule, un animal ou une ligne franchie ne passent plus pour « du mouvement » ;
 *  - M18 : douze tranches de cinq minutes à trois niveaux, la phrase qui les dit, rien sans détecteur ni sans historique. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

import { device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter, horlogeFausse, documentFaux } from './crochets.mjs';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const CS = await import('../src/camsous.js');
const { ptzDe } = await import('../src/camcmd.js');
const { camDetections } = await import('../src/resolve.js');
const SJ = await import('../src/camsous.jsx');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));
const MIN = 60000;
// `depuis` écrit « il y a 24\u00a0min » : l'espace insécable entre le nombre et l'unité.
const nb = (t) => (t == null ? t : t.replace(/\u00a0/g, ' '));

/** Une caméra et ses voisines : `voisines` = [id, domaine-déjà-dans-l'id, { key, platform, category, disabled }, état, attributs]. */
function maison(voisines, plateforme = 'tapo_cameras') {
  const entites = [entity('camera.cour', { device: 'cam', platform: plateforme, key: 'live_view' })];
  const etats = [state('camera.cour', 'idle')];
  voisines.forEach(([id, o, etat, attrs, dev]) => {
    entites.push(entity(id, { device: dev || 'cam', platform: plateforme, ...o }));
    etats.push(state(id, etat, attrs || {}));
  });
  return { areas: [], devices: [device('cam', 'Caméra cour'), device('autre', 'Autre caméra')], entities: entites, floors: [], states: states(...etats), energyPrefs: null };
}
function avec(fx, f) {
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: {}, resolved: null });
  try { return f(fx.states, index); } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
}
const POS = ['Porte', 'Allée', 'Jardin'];

/* ── M17 : les positions mémorisées ── */

test('M17 : le select des positions se reconnaît à sa clé, sur l’appareil de la caméra — son état reste « inconnu », et c’est le cas ordinaire', () => {
  avec(maison([['select.cour_position', { key: 'preset' }, 'unknown', { options: POS }]]), (S, index) => {
    assert.deepEqual(CS.positionsDe(index, S, 'camera.cour'), { id: 'select.cour_position', options: POS, actuelle: null });
  });
});

test('M17 : Reolink publie la sienne sous `ptz_preset` ; quand l’état nomme une option, elle est la courante', () => {
  avec(maison([['select.cour_ptz', { key: 'ptz_preset' }, 'Allée', { options: POS }]], 'reolink'), (S, index) => {
    assert.deepEqual(CS.positionsDe(index, S, 'camera.cour'), { id: 'select.cour_ptz', options: POS, actuelle: 'Allée' });
  });
});

test('M17 : jamais à un nom — un select « position » sans clé, ou d’une autre clé, n’est pas celui des positions', () => {
  avec(maison([['select.cour_position', {}, 'unknown', { options: POS }], ['select.cour_mode', { key: 'night_vision' }, 'auto', { options: ['auto', 'on'] }]]), (S, index) => {
    assert.equal(CS.positionsDe(index, S, 'camera.cour'), null);
  });
});

test('M17 : sans option, indisponible, désactivé, ou sur un autre appareil : rien', () => {
  const cas = [
    ['select.p', { key: 'preset' }, 'unknown', { options: [] }],
    ['select.p', { key: 'preset' }, 'unavailable', { options: POS }],
    ['select.p', { key: 'preset', disabled: true }, 'unknown', { options: POS }],
    ['select.p', { key: 'preset' }, 'unknown', { options: POS }, 'autre'],
    ['select.p', { key: 'preset' }, 'unknown', {}],
  ];
  cas.forEach((c) => avec(maison([c]), (S, index) => assert.equal(CS.positionsDe(index, S, 'camera.cour'), null, JSON.stringify(c))));
  avec(maison([]), (S, index) => {
    assert.equal(CS.positionsDe(index, S, 'camera.cour'), null, 'une caméra sans position');
    assert.equal(CS.positionsDe(index, S, null), null);
    assert.equal(CS.positionsDe(null, S, 'camera.cour'), null);
  });
});

test('M17 : les caméras Tapo de l’intégration locale se pilotent par crans, sans arrêt à envoyer', () => {
  const fx = maison([['button.cour_haut', { key: 'move_up' }, 'unknown'], ['button.cour_gauche', { key: 'move_left' }, 'unknown']]);
  avec(fx, (S, index) => assert.deepEqual(ptzDe(index, S, 'camera.cour'), { mode: 'pas', haut: 'button.cour_haut', gauche: 'button.cour_gauche' }));
  avec(maison([['button.cour_haut', { key: 'move_up' }, 'unknown']], 'une_autre'), (S, index) => assert.equal(ptzDe(index, S, 'camera.cour'), null, 'une autre plateforme : pas de croix'));
});

/* Le composant : un appui, un seul service ; le choix se voit, puis expire. */
test('M17 : un appui sur une position appelle select.select_option, une fois ; rien sans le geste ; le choix se voit puis expire', async () => {
  const horloge = horlogeFausse();
  const doc = documentFaux();
  const appels = [];
  const fx = maison([['select.cour_position', { key: 'preset' }, 'unknown', { options: POS }]]);
  const hass = { states: fx.states, callService: (...a) => { appels.push(JSON.stringify(a)); return Promise.resolve(); }, callApi: () => Promise.resolve([]) };
  horloge.installer(); doc.installer();
  doc.suivre(() => hass);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: {}, resolved: null });
  try {
    const m = monter(SJ.CamPositions, { hass, haid: 'camera.cour', nom: 'Cour' });
    const pastilles = () => m.trouver(e => e && e.type === 'button' && e.props['aria-pressed'] !== undefined);
    assert.deepEqual(pastilles().map(b => b.props.children), POS);
    assert.equal(appels.length, 0, 'rien ne part sans le geste');
    assert.equal(pastilles().filter(b => b.props['aria-pressed']).length, 0, 'inconnue : aucune pastille choisie');
    m.appuyer(pastilles()[1]);
    await tick(); await tick();
    assert.equal(appels.length, 1);
    assert.ok(appels[0].includes('select') && appels[0].includes('select_option') && appels[0].includes('select.cour_position') && appels[0].includes('Allée'), appels[0]);
    m.rendre();
    assert.deepEqual(pastilles().filter(b => b.props['aria-pressed']).map(b => b.props.children), ['Allée'], 'le choix se voit d’avance');
    const choisie = pastilles()[1].props.style;
    assert.deepEqual([choisie.background, choisie.color], ['var(--o-accent-fond)', '#fff'], 'choisie : bleu plein, texte blanc');
    horloge.avancer(7000); m.rendre();
    assert.equal(pastilles().filter(b => b.props['aria-pressed']).length, 0, 'la caméra ne dit jamais où elle est : le choix expire');
    m.demonter();
  } finally { doc.restaurer(); horloge.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
});

test('M17 : sans position, le composant ne montre rien', () => {
  const fx = maison([]);
  const doc = documentFaux();
  const hass = { states: fx.states };
  doc.installer(); doc.suivre(() => hass);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: {}, resolved: null });
  try {
    const m = monter(SJ.CamPositions, { hass, haid: 'camera.cour' });
    assert.equal(m.arbre, null);
    m.demonter();
  } finally { doc.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
});

test('M17 : au-delà de huit positions, une liste à choix et non des pastilles sur quatre lignes', () => {
  const douze = Array.from({ length: 12 }, (_, i) => 'Position ' + (i + 1));
  const fx = maison([['select.cour_position', { key: 'preset' }, 'unknown', { options: douze }]]);
  const doc = documentFaux();
  const hass = { states: fx.states };
  doc.installer(); doc.suivre(() => hass);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: {}, resolved: null });
  try {
    const m = monter(SJ.CamPositions, { hass, haid: 'camera.cour' });
    assert.equal(m.trouver(e => e && e.props && Array.isArray(e.props.options) && e.props.options.length === 12).length, 1, 'une ListeChoix des douze');
    assert.equal(m.trouver(e => e && e.type === 'button').length, 0);
    m.demonter();
  } finally { doc.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
});

/* ── M17 (voisin) : ce qui est « du mouvement » ── */

test('M17 : un véhicule, un animal ou une ligne franchie de classe `motion` ne passent plus pour le mouvement', () => {
  const classe = { device_class: 'motion' };
  const fx = maison([
    ['binary_sensor.cour_vehicule', { key: 'vehicle' }, 'off', classe],
    ['binary_sensor.cour_ligne', { key: 'line_crossing' }, 'off', classe],
    ['binary_sensor.cour_zone', { key: 'area_intrusion' }, 'off', classe],
    ['binary_sensor.cour_animal', { key: 'pet' }, 'off', classe],
    ['binary_sensor.cour_mouvement', { key: 'motion' }, 'off', classe],
  ], 'reolink');
  avec(fx, (S, index) => assert.equal(camDetections(index, S, 'camera.cour').motion, 'binary_sensor.cour_mouvement'));
  // La clé `motion` passe d'abord, quel que soit l'ordre des entités.
  const sans = maison([['binary_sensor.cour_vehicule', { key: 'vehicle' }, 'off', classe], ['binary_sensor.cour_ligne', { key: 'line_crossing' }, 'off', classe]], 'reolink');
  avec(sans, (S, index) => assert.equal(camDetections(index, S, 'camera.cour').motion, null, 'rien que des détections particulières : pas de mouvement inventé'));
  // Un détecteur de mouvement sans clé de traduction reste pris, comme avant.
  avec(maison([['binary_sensor.cour_pir', {}, 'off', classe]], 'zigbee'), (S, index) => assert.equal(camDetections(index, S, 'camera.cour').motion, 'binary_sensor.cour_pir'));
});

/* ── M18 : la dernière heure ── */

const T0 = Date.UTC(2026, 11, 14, 12, 0, 0);
const pt = (min, s) => ({ t: T0 + min * MIN, s });

test('M18 : douze tranches de cinq minutes, le plus parlant gagne, le calme reste calme', () => {
  const dets = [{ genre: 'motion', id: 'b.m' }, { genre: 'pleurs', id: 'b.p' }];
  const h = {
    'b.m': [pt(-60, 'off'), pt(-52, 'on'), pt(-51, 'off'), pt(-31, 'on'), pt(-29.5, 'off')],
    'b.p': [pt(-60, 'off'), pt(-27, 'on'), pt(-24, 'off'), pt(-9, 'on'), pt(-8, 'off')],
  };
  const n = CS.tranchesHeure(h, dets, T0);
  assert.equal(n.length, 12);
  assert.equal(n[1], 2, '-52 min : tranche 2 (de -55 à -50)');
  assert.equal(n[5], 2, '-31 à -29,5 : tranche 6 (de -35 à -30)');
  assert.equal(n[6], 3, 'pleurs de -27 à -24 : tranche 7 (de -30 à -25)');
  assert.equal(n[7], 3, '… et tranche 8 (de -25 à -20)');
  assert.equal(n[10], 3, 'pleurs à -9 : tranche 11 (de -10 à -5)');
  assert.deepEqual(n.filter((v, i) => ![1, 5, 6, 7, 10].includes(i)), new Array(7).fill(1), 'le reste est calme');
});

test('M18 : un détecteur déjà actif au début de la fenêtre colore ses premières tranches ; un détecteur encore actif colore jusqu’à maintenant', () => {
  const h = { 'b.m': [pt(-60, 'on'), pt(-52, 'off'), pt(-3, 'on')] };
  const n = CS.tranchesHeure(h, [{ genre: 'motion', id: 'b.m' }], T0);
  assert.deepEqual(n.slice(0, 2), [2, 2], 'actif depuis avant la fenêtre : -60 à -52 min');
  assert.equal(n[2], 1);
  assert.equal(n[11], 2, 'encore actif : la dernière tranche');
});

test('M18 : les niveaux — personne, sonnette et pleurs au plus haut ; véhicule, animal, colis, bruit, mouvement au milieu', () => {
  const t = (genre) => CS.tranchesHeure({ x: [pt(-60, 'off'), pt(-3, 'on')] }, [{ genre, id: 'x' }], T0)[11];
  assert.deepEqual(['pleurs', 'person', 'sonnette'].map(t), [3, 3, 3]);
  assert.deepEqual(['vehicle', 'animal', 'colis', 'son', 'motion'].map(t), [2, 2, 2, 2, 2]);
});

test('M18 : le détecteur de pleurs se reconnaît à sa clé ; un bruit n’est jamais des pleurs ; sans détecteur, rien', () => {
  const classe = { device_class: 'sound' };
  const fx = maison([
    ['binary_sensor.cour_pleurs', { key: 'baby_cry' }, 'off', classe],
    ['binary_sensor.cour_bruit', { key: 'glass_break' }, 'off', classe],
    ['binary_sensor.cour_mouvement', { key: 'motion' }, 'off', { device_class: 'motion' }],
    ['binary_sensor.cour_autre', { key: 'autre' }, 'off', {}],
  ], 'reolink');
  avec(fx, (S, index) => {
    const d = CS.detecteursHeure(index, S, 'camera.cour');
    assert.deepEqual(d.map(x => [x.genre, x.id]), [['pleurs', 'binary_sensor.cour_pleurs'], ['son', 'binary_sensor.cour_bruit'], ['motion', 'binary_sensor.cour_mouvement']]);
  });
  avec(maison([]), (S, index) => assert.deepEqual(CS.detecteursHeure(index, S, 'camera.cour'), []));
  // Le détecteur choisi par l'utilisateur (la caméra résolue) prime sur la découverte.
  avec(fx, (S, index) => assert.equal(CS.detecteursHeure(index, S, 'camera.cour', { motion: 'binary_sensor.cour_autre' }).find(x => x.genre === 'motion').id, 'binary_sensor.cour_autre'));
});

test('M18 : la phrase — pleurs en cours, dernier pleur, aucun pleur ; sans détecteur de pleurs, le dernier événement', () => {
  const dets = [{ genre: 'pleurs', id: 'b.p' }];
  assert.equal(nb(CS.phraseHeure({ 'b.p': [pt(-60, 'off'), pt(-2, 'on')] }, dets, T0)), 'Pleurs en cours');
  assert.equal(nb(CS.phraseHeure({ 'b.p': [pt(-60, 'off'), pt(-27, 'on'), pt(-24, 'off')] }, dets, T0)), 'Dernier pleur · il y a 24 min', 'la date d’un pleur est celle de sa fin');
  assert.equal(nb(CS.phraseHeure({ 'b.p': [pt(-60, 'off')] }, dets, T0)), 'Aucun pleur dans l’heure');
  const mv = [{ genre: 'motion', id: 'b.m' }, { genre: 'person', id: 'b.q' }];
  assert.equal(nb(CS.phraseHeure({ 'b.m': [pt(-60, 'off'), pt(-3, 'on'), pt(-2, 'off')], 'b.q': [pt(-60, 'off'), pt(-40, 'on'), pt(-39, 'off')] }, mv, T0)), 'Mouvement · il y a 2 min');
  assert.equal(nb(CS.phraseHeure({ 'b.m': [pt(-60, 'off')], 'b.q': [pt(-60, 'off')] }, mv, T0)), 'Rien dans l’heure');
});

test('M18 : sans détecteur, ou sans historique lu, aucune phrase — on ne dit pas « rien » de ce qu’on n’a pas vu', () => {
  assert.equal(nb(CS.phraseHeure({}, [], T0)), null);
  assert.equal(nb(CS.phraseHeure({ 'b.m': null }, [{ genre: 'motion', id: 'b.m' }], T0)), null, 'lecture échouée');
  assert.equal(nb(CS.phraseHeure({ 'b.m': [] }, [{ genre: 'motion', id: 'b.m' }], T0)), null, 'aucun point : pas d’historique');
  assert.equal(nb(CS.phraseHeure(null, [{ genre: 'motion', id: 'b.m' }], T0)), null);
  // Des pleurs sans historique, mais un mouvement lu : la phrase parle du mouvement, pas d’« aucun pleur ».
  const dets = [{ genre: 'pleurs', id: 'b.p' }, { genre: 'motion', id: 'b.m' }];
  assert.equal(nb(CS.phraseHeure({ 'b.p': null, 'b.m': [pt(-60, 'off'), pt(-3, 'on'), pt(-2, 'off')] }, dets, T0)), 'Mouvement · il y a 2 min');
});

test('M18 : pointsDe lit la réponse de l’historique, triée ; une réponse illisible vaut « pas d’historique »', () => {
  const l = [{ state: 'on', last_changed: new Date(T0 - 5 * MIN).toISOString() }, { state: 'off', last_changed: new Date(T0 - 9 * MIN).toISOString() }];
  assert.deepEqual(CS.pointsDe(l).map(p => p.s), ['off', 'on']);
  assert.equal(CS.pointsDe(null), null);
  assert.equal(CS.pointsDe('x'), null);
  assert.deepEqual(CS.pointsDe([{ state: 'on' }]), [], 'sans date, le point est ignoré');
});

test('M18 : le composant lit UNE fois l’historique de l’heure, de tous les détecteurs ; sans détecteur, aucune lecture', async () => {
  const horloge = horlogeFausse();
  const doc = documentFaux();
  const demandes = [];
  const maintenant = Date.now();
  const fx = maison([
    ['binary_sensor.cour_mouvement', { key: 'motion' }, 'off', { device_class: 'motion' }],
    ['binary_sensor.cour_pleurs', { key: 'baby_cry' }, 'off', { device_class: 'sound' }],
  ], 'reolink');
  const l = (id, min, s) => ({ ...(min === 'premier' ? { entity_id: id } : {}), state: s, last_changed: new Date(maintenant - (min === 'premier' ? 60 : min) * MIN).toISOString() });
  const hass = { states: fx.states, callApi: (methode, chemin) => {
    demandes.push(chemin);
    return Promise.resolve([[l('binary_sensor.cour_mouvement', 'premier', 'off'), l('', 3, 'on'), l('', 2, 'off')], [l('binary_sensor.cour_pleurs', 'premier', 'off'), l('', 20, 'on'), l('', 18, 'off')]]);
  } };
  horloge.installer(); doc.installer(); doc.suivre(() => hass);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: {}, resolved: null });
  try {
    const m = monter(SJ.CamHeure, { hass, haid: 'camera.cour' });
    await tick(); await tick(); m.effets(); m.rendre();
    assert.equal(demandes.length, 1, 'une seule requête pour les deux détecteurs');
    assert.match(demandes[0], /^history\/period\/[^?]+\?filter_entity_id=[^&]+&minimal_response&no_attributes$/);
    assert.deepEqual(demandes[0].match(/filter_entity_id=([^&]+)/)[1].split(',').sort(), ['binary_sensor.cour_mouvement', 'binary_sensor.cour_pleurs']);
    assert.equal(m.trouver(e => e && e.props && e.props['data-niveau'] !== undefined).length, 12, 'douze barres');
    assert.match(nb(m.texte()), /Dernier pleur · il y a 18 min/);
    assert.match(m.texte(), /−60 min/);
    // Le temps passe : une minute plus tard, l'heure se relit.
    horloge.avancer(60000); await tick(); await tick(); m.effets();
    assert.equal(demandes.length, 2, 'relue toutes les minutes');
    m.demonter();
  } finally { doc.restaurer(); horloge.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
  // Une caméra sans détecteur ne lit rien.
  const nu = maison([]);
  const demandes2 = [];
  const doc2 = documentFaux(); const hass2 = { states: nu.states, callApi: (...a) => { demandes2.push(a); return Promise.resolve([]); } };
  doc2.installer(); doc2.suivre(() => hass2);
  setLoggiaState({ index: indexOf(nu), ent: {}, cfg: {}, resolved: null });
  try {
    const m = monter(SJ.CamHeure, { hass: hass2, haid: 'camera.cour' });
    await tick(); m.effets();
    assert.equal(demandes2.length, 0);
    assert.equal(m.arbre, null);
    m.demonter();
  } finally { doc2.restaurer(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
});

test('M18 / M17 : la popup d’une caméra charge ces lignes à la demande, hors du démarrage', () => {
  assert.ok(lire('src/camdiffere.jsx').includes("lazyRecharge(() => import('./camsous.jsx'))"), 'chargé à la demande');
  assert.ok(lire('src/cartescustom/cartes.jsx').includes('<CamSousImage hass={hass} haid={haid} nom={nom} />'), 'posé sous l’image de la popup');
  assert.ok(!/from '\.\.?\/camsous\.jsx?'/.test(lire('src/cartescustom/cartes.jsx')), 'le démarrage n’importe pas le module');
});
