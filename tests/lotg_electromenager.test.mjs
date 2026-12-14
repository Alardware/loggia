/* Lot G (ADR 0409) : l'électroménager connecté, en lecture (M1, première étape).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - un appareil d'électroménager se reconnaît à sa PLATEFORME et à un capteur dont les valeurs disent un programme en marche ET fini
 *    ou en pause — dans le vocabulaire de chaque intégration —, jamais à un nom ; une autre plateforme, un aspirateur, un capteur
 *    sans ces mots ne sont pas de l'électroménager ;
 *  - chaque rôle se trie par classe ou par clé de traduction ; un rôle que l'appareil ne publie pas n'existe pas ;
 *  - l'état se replie sur neuf états communs ; l'écran dit la phase, la fin, ce qui reste ; une valeur inconnue s'écrit lisiblement ;
 *  - « Terminé il y a 25 min, porte pas rouverte » se lit dans l'historique, la porte fermée et immobile depuis la fin ;
 *  - le rail ne dit qu'une alerte levée ou l'erreur ; rien d'un programme qui tourne ;
 *  - l'appareil a sa carte et sa popup, sans aucune commande ; la démo en porte deux. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter, horlogeFausse } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const { buildIndex } = await import('../src/discovery.js');
const E = await import('../src/electromenager.js');
const K = await import('../src/composes.js');
const BOOT = await import('../src/composesboot.js');
const O = await import('../src/objets.js');
const ATT = await import('../src/attention.js');
const EJ = await import('../src/electromenager.jsx');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));
const nb = (t) => (t == null ? t : String(t).replace(/ /g, ' '));
const MIN = 60000;
const iso = (t) => new Date(t).toISOString();
const NOW = new Date(2026, 11, 14, 15, 0).getTime();

const HC = ['inactive', 'ready', 'delayedstart', 'run', 'pause', 'actionrequired', 'finished', 'error', 'aborting'];
const MIELE = ['off', 'on', 'programmed', 'waiting_to_start', 'in_use', 'pause', 'program_ended', 'failure', 'program_interrupted', 'idle'];
const ent = (id, o = {}) => entity(id, { device: o.device || 'lv', platform: o.platform || 'home_connect', key: o.key, category: o.category });
const enumEtat = (v, options = HC) => ({ device_class: 'enum', options });

/** Un lave-linge Home Connect complet. */
function lave(plus = {}, { etat = 'run', porte = 'off', fin = iso(NOW + 72 * MIN) } = {}) {
  const fx = {
    areas: [], floors: [], energyPrefs: null, devices: [device('lv', 'Lave-linge')],
    entities: [
      ent('sensor.lv_etat', { key: 'operation_state' }), ent('binary_sensor.lv_porte', { key: 'door' }), ent('sensor.lv_fin', { key: 'program_finish_time' }),
      ent('sensor.lv_programme', { key: 'active_program' }), ent('sensor.lv_phase', { key: 'program_phase' }), ent('sensor.lv_avancement', { key: 'program_progress' }),
      ent('sensor.lv_puissance'), ent('binary_sensor.lv_sel', { key: 'salt_nearly_empty' }),
    ],
    states: states(
      state('sensor.lv_etat', etat, enumEtat()), state('binary_sensor.lv_porte', porte, { device_class: 'door' }),
      state('sensor.lv_fin', fin, { device_class: 'timestamp' }), state('sensor.lv_programme', 'cotton', { options: ['cotton', 'eco_40_60'] }),
      state('sensor.lv_phase', 'spin', { options: ['rinse', 'spin'] }), state('sensor.lv_avancement', 38, { unit_of_measurement: '%' }),
      state('sensor.lv_puissance', 410, { device_class: 'power', unit_of_measurement: 'W' }), state('binary_sensor.lv_sel', 'off'),
    ),
  };
  Object.assign(fx.states, plus);
  return fx;
}
const decouverte = (fx) => K.composesDe(indexOf(fx), fx.states).filter(c => c.genre === 'electromenager');
const unique = (fx) => decouverte(fx)[0] || null;

/* ── La reconnaissance ── */

test('M1 : un lave-linge Home Connect — la plateforme et ses rôles, triés par classe et par clé de traduction', () => {
  const c = unique(lave());
  assert.deepEqual({ ...c, nom: undefined, appareil: undefined }, {
    genre: 'electromenager', plateforme: 'home_connect', nom: undefined, appareil: undefined, etat: 'sensor.lv_etat', porte: 'binary_sensor.lv_porte',
    fin: 'sensor.lv_fin', restant: null, avancement: 'sensor.lv_avancement', programme: 'sensor.lv_programme', phase: 'sensor.lv_phase',
    puissance: 'sensor.lv_puissance', alertes: ['binary_sensor.lv_sel'],
  });
  assert.deepEqual([c.appareil, c.nom], ['lv', 'Lave-linge']);
});

test('M1 : le vocabulaire de chaque intégration — Miele (`in_use`, `program_ended`), Matter (`running`, `paused`)', () => {
  [['miele', MIELE], ['matter', ['stopped', 'running', 'paused', 'error']], ['smartthings', ['run', 'pause', 'stop']], ['lg_thinq', ['power_off', 'initial', 'running', 'end']]]
    .forEach(([plateforme, options]) => {
      const fx = { areas: [], floors: [], energyPrefs: null, devices: [device('x', 'Appareil')],
        entities: [ent('sensor.x_etat', { device: 'x', platform: plateforme, key: 'status' })], states: states(state('sensor.x_etat', options[0], enumEtat(options[0], options))) };
      assert.equal(unique(fx) && unique(fx).plateforme, plateforme, plateforme);
    });
});

test('M1 : pas de nom — une autre plateforme, un aspirateur, un capteur sans les mots : rien', () => {
  const ailleurs = lave();
  ailleurs.entities = ailleurs.entities.map(e => ({ ...e, platform: 'demo' }));
  assert.equal(unique(ailleurs), null, 'une plateforme qui n’est pas d’électroménager');
  const aspi = lave();
  aspi.entities.push(ent('vacuum.lv_robot'));
  aspi.states['vacuum.lv_robot'] = { state: 'docked', attributes: {} };
  assert.equal(unique(aspi), null, 'un robot sur le même appareil n’est pas de l’électroménager');
  const sansMots = lave({ 'sensor.lv_etat': { state: 'on', attributes: { device_class: 'enum', options: ['on', 'off'] } } });
  assert.equal(unique(sansMots), null, 'des valeurs sans « en marche » ni « fini » ni « pause »');
  const marcheSeule = lave({ 'sensor.lv_etat': { state: 'run', attributes: { device_class: 'enum', options: ['run', 'off'] } } });
  assert.equal(unique(marcheSeule), null, '« en marche » sans « fini » ni « pause » : trop peu pour un programme');
  const nommee = lave();
  nommee.states['sensor.lv_etat'] = { state: 'run', attributes: { friendly_name: 'Lave-linge état' } };
  assert.equal(unique(nommee), null, 'le nom ne remplace jamais les valeurs');
});

test('M1 : les mots sont ceux d’un programme — sans casse, sans accents, sans séparateurs', () => {
  assert.equal(E.estListeEtat(['In use', 'Program ended']), true);
  assert.equal(E.estListeEtat(['RUN', 'FINISHED']), true);
  assert.equal(E.estListeEtat(['running', 'paused']), true);
  assert.equal(E.estListeEtat(['run']), false);
  assert.equal(E.estListeEtat(['finished', 'error']), false);
  [null, undefined, 'run finished', 42, {}].forEach(x => assert.equal(E.estListeEtat(x), false, String(x)));
});

test('M1 : chaque rôle manquant est null — un appareil minimal n’invente rien', () => {
  const fx = { areas: [], floors: [], energyPrefs: null, devices: [device('x', 'Four')], entities: [ent('sensor.x_etat', { device: 'x', platform: 'whirlpool' })],
    states: states(state('sensor.x_etat', 'run', enumEtat('run'))) };
  const c = unique(fx);
  assert.deepEqual([c.porte, c.fin, c.restant, c.avancement, c.programme, c.phase, c.puissance, c.alertes], [null, null, null, null, null, null, null, []]);
});

test('M1 : la fin ne se lit que dans une heure que sa clé dit « fin » — jamais celle d’un départ ; l’avancement exclut une pile', () => {
  const fx = lave();
  fx.entities.push(ent('sensor.lv_depart', { key: 'program_start_time' }), ent('sensor.lv_pile', { key: 'battery' }));
  fx.states['sensor.lv_depart'] = { state: iso(NOW - 30 * MIN), attributes: { device_class: 'timestamp' } };
  fx.states['sensor.lv_pile'] = { state: '80', attributes: { device_class: 'battery', unit_of_measurement: '%' } };
  const c = unique(fx);
  assert.deepEqual([c.fin, c.avancement], ['sensor.lv_fin', 'sensor.lv_avancement']);
  const seul = lave();
  seul.entities = seul.entities.filter(e => e.entity_id !== 'sensor.lv_fin' && e.entity_id !== 'sensor.lv_avancement');
  seul.entities.push(ent('sensor.lv_depart', { key: 'program_start_time' }), ent('sensor.lv_pourcent'));
  seul.states['sensor.lv_depart'] = { state: iso(NOW), attributes: { device_class: 'timestamp' } };
  seul.states['sensor.lv_pourcent'] = { state: '12', attributes: { unit_of_measurement: '%' } };
  const d = unique(seul);
  assert.deepEqual([d.fin, d.avancement], [null, 'sensor.lv_pourcent'], 'une heure de départ n’est pas une fin ; le seul pourcentage est l’avancement');
});

test('M1 : un pourcentage de pile n’est pas un avancement ; une porte n’est jamais une alerte', () => {
  const fx = lave();
  fx.entities = fx.entities.filter(e => e.entity_id !== 'sensor.lv_avancement');
  fx.entities.push(ent('sensor.lv_pile', { key: 'battery' }), ent('binary_sensor.lv_porte_pleine', { key: 'door_open_low' }));
  fx.states['sensor.lv_pile'] = { state: '80', attributes: { device_class: 'battery', unit_of_measurement: '%' } };
  fx.states['binary_sensor.lv_porte_pleine'] = { state: 'on', attributes: { device_class: 'door' } };
  const c = unique(fx);
  assert.equal(c.avancement, null);
  assert.ok(c.alertes.indexOf('binary_sensor.lv_porte_pleine') < 0);
});

test('M1 : la porte est un binaire de classe porte ; une alerte, un binaire de problème ou une clé « vide, plein, bas »', () => {
  const fx = lave();
  fx.entities.push(ent('binary_sensor.lv_defaut'), ent('binary_sensor.lv_reservoir', { key: 'water_tank_full' }), ent('binary_sensor.lv_connecte', { key: 'connectivity' }));
  fx.states['binary_sensor.lv_defaut'] = { state: 'off', attributes: { device_class: 'problem' } };
  fx.states['binary_sensor.lv_reservoir'] = { state: 'off', attributes: {} };
  fx.states['binary_sensor.lv_connecte'] = { state: 'on', attributes: { device_class: 'connectivity' } };
  const c = unique(fx);
  assert.equal(c.porte, 'binary_sensor.lv_porte');
  assert.deepEqual(c.alertes.sort(), ['binary_sensor.lv_defaut', 'binary_sensor.lv_reservoir', 'binary_sensor.lv_sel']);
});

test('M1 : l’appareil composé n’est plus « la maison » — sa porte et ses alertes n’entrent pas dans les portes ni les défauts', () => {
  const fx = lave();
  const index = indexOf(fx);
  assert.equal(K.appareilCompose(index, fx.states, 'lv'), true);
  assert.equal(K.appareilCompose(index, fx.states, 'autre'), false);
  assert.deepEqual(K.entitesCompose(unique(fx)).sort(), ['binary_sensor.lv_porte', 'binary_sensor.lv_sel', 'sensor.lv_avancement', 'sensor.lv_etat', 'sensor.lv_fin', 'sensor.lv_phase', 'sensor.lv_programme', 'sensor.lv_puissance']);
});

/* ── L'état commun ── */

test('M1 : neuf états communs, par les mots de chaque intégration', () => {
  const attendu = {
    marche: ['run', 'running', 'in_use', 'In use'], pause: ['pause', 'paused'], differe: ['delayedstart', 'waiting_to_start'], action: ['actionrequired', 'rinse_hold'],
    termine: ['finished', 'program_ended', 'end', 'completed'], erreur: ['error', 'failure'], abandon: ['aborting', 'program_interrupted', 'cancelled'],
    eteint: ['off', 'power_off'], pret: ['inactive', 'ready', 'idle', 'programmed', 'stopped'],
  };
  Object.keys(attendu).forEach(g => attendu[g].forEach(v => assert.equal(E.etatCommun(v), g, v)));
  ['', 'quelquechose', 'super_cooling', null, undefined].forEach(v => assert.equal(E.etatCommun(v), null, String(v)));
});

/* ── Ce que la carte dit ── */

const vue = (fx, opt = {}) => E.vueElectro({ c: unique(fx), S: fx.states, nom: 'Lave-linge', maintenant: NOW, ...opt });

test('M1 : en marche — la phase, « Fin à 16:12 · reste 1 h 12 », la barre, la puissance, une plaque violette', () => {
  const v = vue(lave());
  assert.deepEqual([v.phrase.texte, v.phrase.encre, v.plaque, v.etat], ['Spin', 'var(--o-purple)', ['rgba(var(--o-purple-rgb),.16)', 'var(--o-purple)'], 'marche']);
  assert.deepEqual([nb(v.fin), nb(v.reste), v.avancement, v.puissance, v.programme, v.phase], ['Fin à 16:12', '1 h 12', 38, { v: 410, u: 'W' }, 'Cotton', 'Spin']);
  assert.deepEqual([nb(v.chiffre.v), v.chiffre.nom], ['1 h 12', 'Reste']);
  assert.deepEqual(v.porte, { ouverte: false, texte: 'Porte fermée' });
});

test('M1 : sans phase publiée, « En marche » ; la phase ne parle que d’un programme qui tourne', () => {
  const fx = lave({}, { etat: 'run' });
  fx.entities = fx.entities.filter(e => e.entity_id !== 'sensor.lv_phase');
  assert.equal(vue(fx).phrase.texte, 'En marche');
  assert.equal(vue(lave({}, { etat: 'pause' })).phrase.texte, 'En pause', 'en pause, pas la phase');
});

test('M1 : pause, départ différé, action requise — l’ambre ; erreur et interrompu — le rouge ; terminé — le vert', () => {
  const AMB = ['rgba(var(--o-warn-rgb),.18)', 'var(--o-warn)'];
  [['pause', 'En pause'], ['delayedstart', 'Départ différé'], ['actionrequired', 'Action requise']].forEach(([e, t]) => {
    const v = vue(lave({}, { etat: e }));
    assert.deepEqual([v.phrase.texte, v.plaque], [t, AMB], e);
  });
  [['error', 'Erreur'], ['aborting', 'Interrompu']].forEach(([e, t]) => {
    const v = vue(lave({}, { etat: e }));
    assert.deepEqual([v.phrase.texte, v.phrase.encre], [t, 'var(--o-bad)'], e);
  });
  const fini = vue(lave({}, { etat: 'finished' }));
  assert.deepEqual([fini.phrase.texte, fini.plaque, fini.chiffre, fini.avancement, fini.fin, fini.puissance], ['Terminé', ['rgba(var(--o-ok-rgb),.16)', 'var(--o-ok)'], null, null, null, null], 'rien n’est à venir une fois fini');
  assert.equal(vue(lave({}, { etat: 'ready' })).phrase.texte, 'Prêt');
  assert.equal(vue(lave({}, { etat: 'inactive' })).plaque[1], 'var(--o-text1)', 'prêt : gris');
});

test('M1 : indisponible — « Indisponible » en rouge sur une plaque éteinte, rien à venir ; une valeur inconnue s’écrit lisiblement', () => {
  const mort = vue(lave({ 'sensor.lv_etat': { state: 'unavailable', attributes: enumEtat() } }));
  assert.deepEqual([mort.mort, mort.phrase.texte, mort.plaque, mort.chiffre], [true, 'Indisponible', ['var(--o-s1)', 'var(--o-text3)'], null]);
  const inconnue = vue(lave({ 'sensor.lv_etat': { state: 'super_cooling', attributes: enumEtat('x', [...HC, 'super_cooling']) } }));
  assert.deepEqual([inconnue.etat, inconnue.phrase.texte, inconnue.phrase.encre], [null, 'Super cooling', 'var(--o-text2)']);
});

test('M1 : les mots de Home Assistant d’abord — `formatEntityState` ; sinon la valeur lisible', () => {
  const fx = lave();
  const hass = { formatEntityState: (st) => ({ spin: 'Essorage', cotton: 'Coton' }[st.state] || st.state) };
  const v = E.vueElectro({ c: unique(fx), S: fx.states, nom: 'Lave-linge', hass, maintenant: NOW });
  assert.deepEqual([v.phrase.texte, v.programme, v.phase], ['Essorage', 'Coton', 'Essorage']);
  assert.equal(E.lisibleEnum(fx.states, 'sensor.lv_programme', { formatEntityState: () => { throw new Error('x'); } }), 'Cotton');
  assert.equal(E.lisibleEnum(fx.states, 'sensor.absent'), null);
});

test('M1 : ce qui reste — l’heure de la fin d’abord, sinon la durée publiée en secondes, minutes ou heures ; jamais négatif', () => {
  const c = { fin: 'sensor.f', restant: 'sensor.r' };
  const S = (f, r, u) => ({ 'sensor.f': f ? { state: f, attributes: {} } : undefined, 'sensor.r': r != null ? { state: String(r), attributes: { unit_of_measurement: u } } : undefined });
  assert.equal(E.resteMs(c, S(iso(NOW + 10 * MIN)), NOW), 10 * MIN);
  assert.equal(E.resteMs(c, S(iso(NOW - 10 * MIN)), NOW), 0, 'une fin dépassée : 0');
  assert.equal(E.resteMs(c, S(null, 45, 'min'), NOW), 45 * MIN);
  assert.equal(E.resteMs(c, S(null, 2, 'h'), NOW), 120 * MIN);
  assert.equal(E.resteMs(c, S(null, 90, 's'), NOW), 90000);
  assert.equal(E.resteMs(c, S(null, null), NOW), null);
  assert.equal(E.resteMs({ fin: null, restant: null }, {}, NOW), null);
});

/* ── Le rappel de la porte ── */

const P = (t, s) => ({ t, s });
const DEBUT = NOW - 48 * 60 * MIN;

test('M1 : « Terminé il y a 25 min, porte pas rouverte » — terminé, porte fermée, immobile depuis la fin', () => {
  const etat = [P(DEBUT, 'idle'), P(NOW - 150 * MIN, 'in_use'), P(NOW - 25 * MIN, 'program_ended')];
  const porte = [P(DEBUT, 'off'), P(NOW - 160 * MIN, 'on'), P(NOW - 95 * MIN, 'off')];
  const r = E.rappelPorte(etat, porte, DEBUT);
  assert.deepEqual(r, { depuis: NOW - 25 * MIN, avant: false });
  const fx = lave({}, { etat: 'finished' });
  const v = vue(fx, { rappel: r });
  assert.equal(nb(v.rappel.texte), 'Terminé il y a 25 min, porte pas rouverte');
});

test('M1 : la porte rouverte après la fin, ou ouverte, ou un état pas fini : aucun rappel', () => {
  const etat = [P(DEBUT, 'run'), P(NOW - 25 * MIN, 'finished')];
  assert.equal(E.rappelPorte(etat, [P(DEBUT, 'off'), P(NOW - 10 * MIN, 'on'), P(NOW - 8 * MIN, 'off')], DEBUT), null, 'rouverte puis refermée depuis la fin');
  assert.equal(E.rappelPorte(etat, [P(DEBUT, 'off'), P(NOW - 10 * MIN, 'on')], DEBUT), null, 'ouverte');
  assert.equal(E.rappelPorte([P(DEBUT, 'run')], [P(DEBUT, 'off')], DEBUT), null, 'toujours en marche');
  assert.equal(E.rappelPorte([P(DEBUT, 'run'), P(NOW - 25 * MIN, 'finished'), P(NOW - 5 * MIN, 'ready')], [P(DEBUT, 'off')], DEBUT), null, 'redevenu prêt');
});

test('M1 : la fin est le DÉBUT de la période « terminé » — deux valeurs finales d’affilée n’avancent pas l’heure', () => {
  const etat = [P(DEBUT, 'run'), P(NOW - 30 * MIN, 'finished'), P(NOW - 25 * MIN, 'program_ended')];
  assert.equal(E.rappelPorte(etat, [P(DEBUT, 'off'), P(NOW - 28 * MIN, 'on'), P(NOW - 27 * MIN, 'off')], DEBUT), null, 'la porte a bougé après la vraie fin');
  assert.deepEqual(E.rappelPorte(etat, [P(DEBUT, 'off')], DEBUT), { depuis: NOW - 30 * MIN, avant: false });
});

test('M1 : une minute de grâce — la porte « déverrouillée » par l’appareil à la fin ne défait pas le rappel', () => {
  const etat = [P(DEBUT, 'run'), P(NOW - 25 * MIN, 'finished')];
  assert.notEqual(E.rappelPorte(etat, [P(DEBUT, 'on'), P(NOW - 25 * MIN + 30000, 'off')], DEBUT), null, '30 s après la fin');
  assert.equal(E.rappelPorte(etat, [P(DEBUT, 'on'), P(NOW - 25 * MIN + 90000, 'off')], DEBUT), null, '90 s après la fin : quelqu’un l’a refermée');
});

test('M1 : sans historique lu, pas de rappel — jamais au hasard ; fini depuis plus de la fenêtre : « depuis plus de »', () => {
  [[null, null], [[], []], [[P(DEBUT, 'finished')], null], [null, [P(DEBUT, 'off')]]].forEach(([a, b]) => assert.equal(E.rappelPorte(a, b, DEBUT), null));
  const r = E.rappelPorte([P(DEBUT, 'finished')], [P(DEBUT, 'off')], DEBUT);
  assert.deepEqual(r, { depuis: DEBUT, avant: true });
  assert.match(nb(vue(lave({}, { etat: 'finished' }), { rappel: r }).rappel.texte), /^Terminé depuis plus de 48 h, porte pas rouverte$/);
  assert.equal(vue(lave({}, { etat: 'finished', porte: 'on' }), { rappel: r }).rappel, null, 'la porte ouverte : plus de rappel à l’écran');
  assert.equal(vue(lave({}, { etat: 'run' }), { rappel: r }).rappel, null, 'et rien tant que ça tourne');
});

/* ── Le rail et Objets ── */

test('M1 : le rail ne dit qu’une alerte levée ou l’erreur — rien d’un programme qui tourne, finit ou attend', () => {
  const quoi = (fx) => K.alertesComposes(decouverte(fx), fx.states).map(p => [p.cle, p.niveau, p.titre, p.sous, p.haid]);
  ['run', 'finished', 'pause', 'delayedstart', 'ready'].forEach(e => assert.deepEqual(quoi(lave({}, { etat: e })), [], e));
  assert.deepEqual(quoi(lave({ 'binary_sensor.lv_sel': { state: 'on', attributes: {} } })), [['electromenager:alerte:lv', 'info', 'lv_sel', 'Lave-linge', 'binary_sensor.lv_sel']]);
  const err = quoi(lave({}, { etat: 'error' }));
  assert.deepEqual(err, [['electromenager:erreur:lv', 'alerte', 'Lave-linge en erreur', 'Lave-linge', 'sensor.lv_etat']]);
  assert.equal(ATT.iconePoint({ cle: 'electromenager:erreur:lv' }), 'soap');
});

test('M1 : le titre d’une alerte retire le nom de l’appareil de celui de l’entité', () => {
  const S = { 'binary_sensor.lv_sel': { state: 'on', attributes: { friendly_name: 'Lave-linge Sel presque vide' } }, 'binary_sensor.lv_x': { state: 'on', attributes: { friendly_name: 'Réservoir plein' } } };
  assert.equal(E.nomSansAppareil(S, 'binary_sensor.lv_sel', 'Lave-linge'), 'Sel presque vide');
  assert.equal(E.nomSansAppareil(S, 'binary_sensor.lv_x', 'Lave-linge'), 'Réservoir plein');
  assert.equal(E.nomSansAppareil({}, 'binary_sensor.lv_sel', 'Lave-linge'), 'lv_sel');
  const c = { appareil: 'lv', etat: 'sensor.e', alertes: ['binary_sensor.lv_sel'] };
  assert.deepEqual(E.alertesElectro(c, { 'sensor.e': { state: 'run', attributes: {} }, ...S }, 'Lave-linge').map(p => p.titre), ['Sel presque vide']);
});

test('M1 : Objets compte « actif » un programme qui tourne, rien d’autre ; l’appareil est un IoT', () => {
  const fx = lave();
  const c = unique(fx);
  assert.equal(K.composeActif(c, fx.states), true);
  ['finished', 'pause', 'ready', 'error'].forEach(e => assert.equal(K.composeActif(c, lave({}, { etat: e }).states), false, e));
  assert.ok(O.DOMAINES_IOT.indexOf('electromenager') >= 0);
  assert.equal(K.nomGenre('electromenager'), 'Électroménager');
});

test('M1 : le chargement ne part que dans une maison qui a une plateforme d’électroménager', async () => {
  const fx = lave();
  fx.entities.forEach(e => { e.platform = 'demo'; });
  assert.equal(BOOT.composes(indexOf(fx)), null);
  await tick(); await tick();
  assert.equal(BOOT.composes(indexOf(fx)), null, 'rien à charger sans plateforme');
  assert.deepEqual(BOOT.PLATEFORMES_ELECTRO, ['home_connect', 'homeconnect_ws', 'miele', 'smartthings', 'lg_thinq', 'whirlpool', 'liebherr', 'matter', 'hon']);
  const avec = lave();
  assert.equal(BOOT.composes(indexOf(avec)), null, 'la première fois : le morceau part');
  // Le morceau arrive par import() : sur une machine lente (la CI), trois tours ne suffisent pas.
  for (let i = 0; i < 200 && !BOOT.composes(indexOf(avec)); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(BOOT.composes(indexOf(avec)), 'puis il est là');
});

/* ── La carte et la popup ── */

function rendre(fx, props = {}, Comp = EJ.CarteElectro) {
  return renderToStaticMarkup(createElement(Comp, { c: unique(fx), hass: { states: fx.states }, nom: 'Lave-linge', ...props }));
}

test('M1 : la carte large — le nom SOUS l’icône, l’état, ce qui reste à droite, la barre au pied ; la compacte, une ligne', () => {
  const h = rendre(lave());
  assert.match(h, /data-electromenager="marche"/);
  assert.ok(h.includes('Lave-linge') && h.includes('Spin'));
  assert.match(h, /data-barre/);
  assert.match(h, /translateX\(-62%\)/, '38 % : la barre décalée de ce qui manque');
  const chip = rendre(lave(), { chip: true });
  assert.match(chip, /o-cvdense/);
  assert.doesNotMatch(chip, /data-barre/);
  assert.doesNotMatch(h + chip, /<button/, 'aucune commande');
});

test('M1 : la carte d’un appareil qui ne répond plus — le liseré de panne, jamais un défaut ; fini : sans barre', () => {
  assert.match(rendre(lave({ 'sensor.lv_etat': { state: 'unavailable', attributes: enumEtat() } })), /o-panne/);
  assert.doesNotMatch(rendre(lave({}, { etat: 'finished' })), /data-barre/);
});

test('M1 : les couleurs sont des jetons du thème — aucune couleur écrite dans la carte ni dans la vue', () => {
  const src = lire('src/electromenager.jsx') + lire('src/electromenager.js');
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), /#[0-9a-fA-F]{3,8}\b|\brgb\(|\bhsl\(/);
});

test('M1 : la popup — l’état en tête, « Fin à », les rangées que l’appareil publie, « L’appareil » ; la croix est celle de l’en-tête', () => {
  const h = rendre(lave(), { onFiche: () => {} }, EJ.FicheElectro);
  assert.match(nb(h), /Spin/);
  assert.match(nb(h), /Fin à 1[0-9]:[0-9]{2}/);
  ['programme', 'phase', 'avancement', 'porte', 'puissance'].forEach(r => assert.ok(h.includes('data-rangee="' + r + '"'), r));
  assert.ok(h.includes('L’appareil'));
  assert.doesNotMatch(h, /<button[^>]*>(?!.*L’appareil)[^<]*(Démarrer|Pause|Arrêter|Reprendre)/, 'aucune commande');
  const minimal = lave();
  minimal.entities = minimal.entities.filter(e => ['sensor.lv_etat'].indexOf(e.entity_id) >= 0);
  const mh = rendre(minimal, {}, EJ.FicheElectro);
  assert.ok(!mh.includes('data-rangee='), 'un appareil qui ne publie que son état : aucune rangée inventée');
});

test('M1 : aucun mot de commande dans le code de la carte — ni service, ni bouton de départ', () => {
  const src = lire('src/electromenager.jsx') + lire('src/electromenager.js');
  assert.doesNotMatch(src, /callService|commanderService|start_program|pause_program|turn_on|turn_off|press/, 'lecture seule');
});

test('M1 : la popup lit l’historique et dit le rappel — relue quand l’état ou la porte change', async () => {
  const fx = lave({}, { etat: 'finished' });
  const demandes = [];
  const l = (id, ms, s, premier) => ({ ...(premier ? { entity_id: id } : {}), state: s, last_changed: iso(ms) });
  const hass = { states: fx.states, callApi: (m, chemin) => { demandes.push(chemin); return Promise.resolve([
    [l('sensor.lv_etat', Date.now() - 300 * MIN, 'run', true), l('sensor.lv_etat', Date.now() - 25 * MIN, 'finished')],
    [l('binary_sensor.lv_porte', Date.now() - 300 * MIN, 'off', true)],
  ]); } };
  const h = horlogeFausse();
  h.installer();
  const m = monter(EJ.FicheElectro, { c: unique(fx), hass, nom: 'Lave-linge' });
  try {
    await tick(); await tick(); m.effets(); m.rendre();
    assert.match(nb(m.texte()), /Terminé il y a 25 min, porte pas rouverte/);
    assert.equal(demandes.length, 1);
    assert.deepEqual(decodeURIComponent(demandes[0].match(/filter_entity_id=([^&]+)/)[1]).split(',').sort(), ['binary_sensor.lv_porte', 'sensor.lv_etat']);
  } finally { m.demonter(); h.restaurer(); }
});

test('M1 : en marche, la popup ne lit rien — pas de rappel à chercher', async () => {
  const fx = lave();
  const demandes = [];
  const h = horlogeFausse();
  h.installer();
  const m = monter(EJ.FicheElectro, { c: unique(fx), hass: { states: fx.states, callApi: (mm, chemin) => { demandes.push(chemin); return Promise.resolve([]); } }, nom: 'Lave-linge' });
  try {
    await tick(); await tick(); m.effets(); m.rendre();
    assert.equal(demandes.length, 0);
    assert.doesNotMatch(m.texte(), /porte pas rouverte/);
  } finally { m.demonter(); h.restaurer(); }
});

test('M1 : la coquille charge la carte et la popup à la demande, et la découverte ne tire pas la carte', () => {
  const COQUILLE = lire('src/cartes/compose.jsx');
  assert.ok(COQUILLE.includes("const electro = () => import('../electromenager.jsx');"));
  assert.ok(/electromenager: CarteElectro \}/.test(COQUILLE) && /electromenager: FicheElectro \}/.test(COQUILLE));
  assert.ok(!lire('src/composes.js').includes("from './electromenager.jsx"), 'la découverte ne tire pas la carte');
  assert.ok(lire('src/composes.js').includes("from './electromenager.js'"));
});

/* ── La démo ── */

test('M1 : la démo porte deux appareils — un lave-linge qui tourne, un sèche-linge fini dont la porte n’a pas été rouverte', async () => {
  const { maisonCapteursDemo, historiqueDemo } = await import('../src/demo.js');
  const t = Date.now();
  const m = maisonCapteursDemo({ quand: t });
  const r = m.index();
  const index = buildIndex({ areas: r.areas.map(a => ({ area_id: a.id, name: a.name })), devices: r.devices.map(d => ({ ...d, area_id: d.area })),
    entities: r.entities.map(e => ({ entity_id: e.id, device_id: e.device, area_id: e.area, entity_category: e.category, name: e.name, device_class: e.device_class, platform: e.platform, translation_key: e.key || null })), states: m.states });
  const liste = K.composesDe(index, m.states).filter(c => c.genre === 'electromenager');
  assert.deepEqual(liste.map(c => [c.appareil, c.plateforme, c.nom]).sort(), [['lave_linge', 'home_connect', 'Lave-linge'], ['seche_linge', 'miele', 'Sèche-linge']]);
  const [lv, sl] = ['lave_linge', 'seche_linge'].map(id => liste.find(c => c.appareil === id));
  assert.deepEqual([K.composeActif(lv, m.states), K.composeActif(sl, m.states)], [true, false]);
  const vl = E.vueElectro({ c: lv, S: m.states, nom: lv.nom, maintenant: t });
  assert.deepEqual([vl.etat, nb(vl.reste), vl.avancement], ['marche', '1 h 12', 38]);
  const lu = (id) => historiqueDemo('history/period/' + iso(t - 48 * 3600e3) + '?filter_entity_id=' + id, m.states)[0].map(p => ({ t: Date.parse(p.last_changed), s: p.state }));
  const rappel = E.rappelPorte(lu(sl.etat), lu(sl.porte), t - 48 * 3600e3);
  assert.equal(Math.round((t - rappel.depuis) / MIN), 25, 'terminé depuis 25 minutes');
  assert.equal(E.rappelPorte(lu(lv.etat), lu(lv.porte), t - 48 * 3600e3), null, 'le lave-linge tourne : rien');
  const zone = new Map(r.devices.map(d => [d.id, d.area]));
  assert.deepEqual([zone.get('lave_linge'), zone.get('seche_linge')], ['sdb', 'sdb']);
});
