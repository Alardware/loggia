/* Lot C (ADR 0405) : appareils et entretien — C20, C21, C22, C23, M3, M4, M8, M13.
 *
 * Ce qui est garanti ici, un test par cas :
 *  - C20 : une tablette (application compagnon, Fully Kiosk) sous 20 % qui ne charge pas se dit dans le rail d'administration ;
 *    ni le téléphone d'une personne, ni une tablette en charge, ni un appareil qui ne dit rien de sa charge ;
 *  - C21 : « environ 5 semaines » vient de la pente de l'historique depuis le dernier remplacement ; un historique court, plat ou
 *    qui monte ne dit rien ;
 *  - C22 : « Faire sonner » demande deux appuis, appelle le serveur pour CETTE personne, et répète sa réponse ;
 *  - C23 : un appareil Zigbee muet dont la qualité de lien était faible reçoit le conseil du signal faible — sur Zigbee seulement,
 *    et seulement s'il publie ce capteur ; l'aide d'une panne se charge à la demande ;
 *  - M3 : « Tester » au calme (deux appuis), « Couper la sirène » d'un geste sur le détecteur qui sonne — seulement si l'appareil
 *    d'un détecteur de fumée, de monoxyde ou de gaz publie le bouton ;
 *  - M4 : la cuve se reconnaît à son volume stocké ; la date de commande n'existe qu'avec un délai saisi ;
 *  - M8 : « Voiture à 14 %, pas branchée » le soir, jamais branchée, en charge ou en route ;
 *  - M13 : une jauge par cartouche à sa couleur ; endormie, l'imprimante reste grise avec ses derniers niveaux (règle 55). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { area, device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter, horlogeFausse, documentFaux } from './crochets.mjs';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const T = await import('../src/tablettes.js');
const R = await import('../src/restant.js');
const P = await import('../src/pannes.js');
const K = await import('../src/composes.js');
const V = await import('../src/reservesvue.js');
const FG = await import('../src/fichegroupe.jsx');
const AP = await import('../src/aidepanne.jsx');
const FP = await import('../src/cartescustom/feuillepresence.jsx');
const RS = await import('../src/reserves.jsx');
const O = await import('../src/objets.js');
const { useJoursRestants } = await import('../src/fichecommune.jsx');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

const ent = (id, dev, o = {}) => ({ ...entity(id, { device: dev, platform: o.platform, key: o.key, category: o.category, disabled: o.disabled }), ...(o.detecteur ? { detecteur: o.detecteur } : {}) });
const maison = (devices, entities, liste) => ({ areas: [area('salon', 'Salon')], devices, entities, floors: [], states: states(...liste), energyPrefs: null });
/** Pose l'index de `fx` le temps de `f(S, index)`. */
function avec(fx, f) {
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: {}, resolved: null });
  try { return f(fx.states, index); } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
}
const tick = () => new Promise(r => setImmediate(r));

/* ── C20 : les tablettes ── */
function maisonTablettes(plus = []) {
  return maison(
    [device('tab', 'Tablette entrée'), device('tel', 'Téléphone de Sam'), device('kiosk', 'Écran cuisine'), device('muette', 'Vieille tablette')],
    [ent('sensor.tab_batterie', 'tab', { platform: 'mobile_app' }), ent('sensor.tab_etat', 'tab', { platform: 'mobile_app' }),
      ent('sensor.tel_batterie', 'tel', { platform: 'mobile_app' }), ent('sensor.tel_etat', 'tel', { platform: 'mobile_app' }), ent('device_tracker.tel', 'tel', { platform: 'mobile_app' }),
      ent('sensor.kiosk_batterie', 'kiosk', { platform: 'fully_kiosk' }), ent('binary_sensor.kiosk_branche', 'kiosk', { platform: 'fully_kiosk' }),
      ent('sensor.muette_batterie', 'muette', { platform: 'mobile_app' })],
    [state('sensor.tab_batterie', 14, { device_class: 'battery', unit_of_measurement: '%' }), state('sensor.tab_etat', 'discharging'),
      state('sensor.tel_batterie', 9, { device_class: 'battery', unit_of_measurement: '%' }), state('sensor.tel_etat', 'discharging'), state('device_tracker.tel', 'home'),
      state('person.sam', 'home', { device_trackers: ['device_tracker.tel'] }),
      state('sensor.kiosk_batterie', 18, { device_class: 'battery', unit_of_measurement: '%' }), state('binary_sensor.kiosk_branche', 'off', { device_class: 'plug' }),
      state('sensor.muette_batterie', 5, { device_class: 'battery', unit_of_measurement: '%' }), ...plus]);
}

test('C20 : une tablette qui se décharge sous 20 % se dit au rail d’administration — pas le téléphone d’une personne, pas un appareil muet sur sa charge', () => {
  const fx = maisonTablettes();
  const index = indexOf(fx);
  assert.deepEqual(T.tablettesBasses(fx.states, index).map(t => [t.nom, t.niveau]), [['Tablette entrée', 14], ['Écran cuisine', 18]]);
  const [l] = T.lignesTablettes(fx.states, index);
  assert.deepEqual([l.cle, l.icone, l.nom, l.sous], ['admin:tablette:tab', 'tablet', 'Tablette entrée', '14 %, pas sur secteur']);
  assert.ok(lire('src/systemecalc.js').includes('...lignesTablettes(S, index)'), 'la ligne entre au rail d’administration');
});

test('C20 : en charge, au-dessus du seuil, ou quand deux frères se contredisent, la tablette se tait', () => {
  const fx = maisonTablettes();
  const index = indexOf(fx);
  const S = (m) => ({ ...fx.states, ...m });
  assert.deepEqual(T.tablettesBasses(S({ 'sensor.tab_etat': { state: 'charging' }, 'binary_sensor.kiosk_branche': { state: 'on', attributes: { device_class: 'plug' } } }), index), []);
  assert.deepEqual(T.tablettesBasses(S({ 'sensor.tab_batterie': { state: '20', attributes: { device_class: 'battery' } }, 'sensor.kiosk_batterie': { state: '64', attributes: { device_class: 'battery' } } }), index), []);
  // Le binaire dit « débranchée », l'état dit « en charge » : se taire vaut mieux qu'une fausse alerte.
  const fx2 = maisonTablettes();
  fx2.entities.push(ent('sensor.kiosk_etat', 'kiosk', { platform: 'fully_kiosk' }));
  fx2.states['sensor.kiosk_etat'] = { state: 'charging', attributes: {} };
  assert.deepEqual(T.tablettesBasses(fx2.states, indexOf(fx2)).map(t => t.nom), ['Tablette entrée']);
  // Dans l'autre ordre aussi : « en charge » lu d'abord n'est pas effacé par la prise lue ensuite.
  const fx3 = maisonTablettes();
  fx3.devices.push(device('k2', 'Écran garage'));
  fx3.entities.push(ent('sensor.k2_etat', 'k2', { platform: 'fully_kiosk' }), ent('binary_sensor.k2_prise', 'k2', { platform: 'fully_kiosk' }), ent('sensor.k2_batterie', 'k2', { platform: 'fully_kiosk' }));
  Object.assign(fx3.states, { 'sensor.k2_etat': { state: 'charging', attributes: {} }, 'binary_sensor.k2_prise': { state: 'off', attributes: { device_class: 'plug' } }, 'sensor.k2_batterie': { state: '10', attributes: { device_class: 'battery' } } });
  assert.ok(!T.tablettesBasses(fx3.states, indexOf(fx3)).some(t => t.nom === 'Écran garage'));
  assert.deepEqual([T.lectureCharge('sensor.x', { state: 'Full' }), T.lectureCharge('sensor.x', { state: 'not_charging' }), T.lectureCharge('sensor.x', { state: '12' })], [true, false, null]);
});

/* ── C21 : le temps qui reste ── */
const points = (vals, pas = 1) => vals.map((v, i) => ({ t: Date.UTC(2026, 11, 1) + i * pas * 86400000, v }));

test('C21 : la pente depuis le dernier remplacement donne les jours qui restent ; court, plat ou montant, rien', () => {
  assert.equal(R.joursRestants(points([50, 48, 46, 44, 42]), { niveau: 42 }), 21);
  assert.equal(R.joursRestants(points([50, 48, 46, 44, 42]), { niveau: 42, seuil: 20 }), 11);
  assert.equal(R.joursRestants(points([20, 18, 90, 88, 86, 84]), { niveau: 84 }), 42, 'la pile neuve efface ce qui précède');
  assert.equal(R.joursRestants(points([50, 50, 50, 50]), { niveau: 50 }), null, 'plat');
  assert.equal(R.joursRestants(points([40, 42, 44, 46]), { niveau: 46 }), null, 'il monte');
  assert.equal(R.joursRestants(points([50, 48]), { niveau: 48 }), null, 'deux points');
  assert.equal(R.joursRestants(points([50, 49, 48, 47], 0.25), { niveau: 47 }), null, 'moins de trois jours');
  assert.equal(R.joursRestants(points([100, 99.9, 99.8, 99.7, 99.6]), { niveau: 99.6 }), null, 'au-delà d’un an');
  assert.deepEqual([1, 3, 13, 20, 62, 90].map(R.dureeRestante), ['environ 1 jour', 'environ 3 jours', 'environ 13 jours', 'environ 3 semaines', 'environ 9 semaines', 'environ 3 mois']);
});

test('C21 : l’historique se lit une fois pour toute la liste, et seule une estimation positive sort', async () => {
  const appels = [];
  const t0 = Date.now() - 6 * 86400000;
  const liste = (id, vals) => vals.map((v, i) => ({ ...(i ? {} : { entity_id: id }), state: String(v), last_changed: new Date(t0 + i * 86400000).toISOString() }));
  const hass = { callApi: (m, chemin) => { appels.push(chemin); return Promise.resolve([liste('sensor.a', [60, 58, 56, 54, 52, 50, 48]), liste('sensor.b', [30, 30, 30, 30])]); } };
  const Sonde = ({ hass: h }) => createElement('i', { r: useJoursRestants(h, [{ id: 'sensor.a', niveau: 48 }, { id: 'sensor.b', niveau: 30 }]) });
  const m = monter(Sonde, { hass });
  await tick(); await tick(); m.effets();
  assert.equal(appels.length, 1, 'une seule requête');
  assert.match(appels[0], /filter_entity_id=sensor\.a,sensor\.b/);
  assert.deepEqual(m.trouver(e => e && e.type === 'i')[0].props.r, { 'sensor.a': 24 });
  m.demonter();
  assert.ok(lire('src/fichecommune.jsx').includes('texte: dureeRestante(restants[q.id])'), 'la pièce d’usure dit son temps');
  assert.ok(lire('src/fichegroupe.jsx').includes("tr('à changer dans {quand}', { quand: dureeRestante(restants[p.id]) })"), 'la pile aussi');
});

/* ── C22 : faire sonner ── */
test('C22 : « Faire sonner » part au second appui, pour cette personne, et dit la réponse du serveur — puis se tait', async () => {
  const horloge = horlogeFausse();
  const doc = documentFaux();
  const appels = [];
  let reponse = { envoye: true, attendre: 0 };
  horloge.installer(); doc.installer();
  doc.suivre(() => ({ states: {}, callWS: (msg) => { appels.push(msg); return Promise.resolve(reponse); } }));
  try {
    const m = monter(FP.BoutonSonner, { person: 'person.sam', nom: 'Sam' });
    const bouton = () => m.trouver(e => e && e.props && typeof e.props.onConfirme === 'function')[0];
    assert.deepEqual([bouton().props.libelle, bouton().props.nom], ['Faire sonner', 'Faire sonner le téléphone de Sam']);
    assert.equal(appels.length, 0, 'rien ne part sans le geste');
    m.appuyer(bouton(), 'onConfirme');
    assert.deepEqual(appels, [{ type: 'loggia/telephone/sonner', person: 'person.sam' }]);
    await tick(); await tick(); m.effets();
    assert.match(m.texte(), /Le téléphone sonne\. S’il reste muet, autorisez les alertes critiques/);
    horloge.avancer(5000); m.effets();
    assert.doesNotMatch(m.texte(), /Le téléphone sonne/);
    reponse = { envoye: false, attendre: 21 };
    m.appuyer(bouton(), 'onConfirme');
    await tick(); await tick(); m.effets();
    assert.match(m.texte(), /Il vient de sonner : réessayez dans 21 s\./);
    m.demonter();
  } finally { doc.restaurer(); horloge.restaurer(); }
  assert.ok(lire('src/cartescustom/feuillepresence.jsx').includes('{sonnables.indexOf(p.haid) >= 0 && <BoutonSonner person={p.haid} nom={p.name} />}'),
    'le bouton n’apparaît que pour une personne dont le serveur peut faire sonner le téléphone');
});

/* ── C23 : le signal faible ── */
test('C23 : un appareil Zigbee muet au lien faible reçoit le conseil du signal faible — Zigbee seulement, et avec un LQI connu', () => {
  const base = { id: 'light.couloir', st: { state: 'unavailable' }, plateforme: 'zha' };
  assert.match(P.aidePanne({ ...base, lqi: 38 }).conseil, /^Signal faible \(38 sur 255\) avant de se taire : rapprochez de lui un appareil Zigbee branché sur secteur/);
  for (const cas of [{ lqi: 120 }, { lqi: null }, { plateforme: 'zwave_js', lqi: 38 }, { plateforme: 'shelly', lqi: 38 }]) {
    assert.doesNotMatch(P.aidePanne({ ...base, ...cas }).conseil, /Signal faible/, JSON.stringify(cas));
  }
  // Derrière un pont Zigbee2MQTT, MQTT est Zigbee.
  assert.match(P.aidePanne({ ...base, plateforme: 'mqtt', pont: { fabricant: 'Zigbee2MQTT', modele: 'Bridge' }, lqi: 60 }).conseil, /^Signal faible \(60 sur 255\)/);
  assert.deepEqual([P.dernierLqi([{ state: '120' }, { state: '38' }, { state: 'unavailable' }]), P.dernierLqi([]), P.dernierLqi([{ state: 'unknown' }])], [38, null, null]);
});

test('C23 : le capteur de lien se reconnaît à sa clé (ZHA) ou à son unité (Zigbee2MQTT), activé, sur le même appareil — et la fiche le lit', () => {
  const fx = maison([device('lampe', 'Couloir'), device('prise', 'Prise'), device('vieux', 'Vieux')],
    [ent('light.couloir', 'lampe', { platform: 'zha' }), ent('sensor.couloir_rssi', 'lampe', { platform: 'zha', key: 'rssi' }), ent('sensor.couloir_lqi', 'lampe', { platform: 'zha', key: 'lqi' }),
      ent('switch.prise', 'prise', { platform: 'mqtt' }), ent('sensor.prise_linkquality', 'prise', { platform: 'mqtt' }),
      ent('light.vieux', 'vieux', { platform: 'zha' }), ent('sensor.vieux_lqi', 'vieux', { platform: 'zha', key: 'lqi', disabled: true })],
    [state('light.couloir', 'unavailable'), state('sensor.couloir_rssi', '-80', { unit_of_measurement: 'dBm' }), state('sensor.couloir_lqi', '38'),
      state('switch.prise', 'on'), state('sensor.prise_linkquality', '90', { unit_of_measurement: 'lqi' }), state('light.vieux', 'unavailable')]);
  avec(fx, (S) => {
    assert.deepEqual(['light.couloir', 'switch.prise', 'light.vieux'].map(id => AP.capteurLqi(id, S)), ['sensor.couloir_lqi', 'sensor.prise_linkquality', null]);
    const html = renderToStaticMarkup(createElement(AP.AidePanne, { id: 'light.couloir', hass: { states: S } }));
    assert.match(html, /Signal faible \(38 sur 255\)/);
  });
  const FICHES = lire('src/appareils/fiches.jsx');
  assert.ok(FICHES.includes("lazyRecharge(() => import('../aidepanne.jsx').then(m => ({ default: m.AidePanne })))"), 'l’aide se charge à la demande');
  assert.ok(FICHES.includes("st && st.state === 'unavailable' ? <Suspense fallback={null}><AidePanneDifferee"), 'seulement pour une entité muette');
});

/* ── M3 : tester, couper la sirène ── */
function maisonDetecteurs() {
  return maison([device('fumee', 'Fumée salon'), device('fumee2', 'Fumée couloir'), device('fuite', 'Fuite')],
    [ent('binary_sensor.fumee', 'fumee', { platform: 'shelly' }), ent('button.fumee_test', 'fumee', { platform: 'shelly', detecteur: 'test' }),
      ent('button.fumee_silence', 'fumee', { platform: 'shelly', detecteur: 'silence' }),
      ent('binary_sensor.fumee2', 'fumee2', { platform: 'matter' }), ent('button.fumee2_test', 'fumee2', { platform: 'matter', detecteur: 'test' }),
      ent('binary_sensor.fuite', 'fuite', { platform: 'shelly' }), ent('button.fuite_test', 'fuite', { platform: 'shelly', detecteur: 'test' })],
    [state('binary_sensor.fumee', 'off', { device_class: 'smoke' }), state('button.fumee_test', 'unknown'), state('button.fumee_silence', 'unknown'),
      state('binary_sensor.fumee2', 'off', { device_class: 'smoke' }), state('button.fumee2_test', 'unknown'),
      state('binary_sensor.fuite', 'off', { device_class: 'moisture' }), state('button.fuite_test', 'unknown')]);
}
const SOEURS = { 'binary_sensor.fumee': ['button.fumee_test', 'button.fumee_silence'], 'binary_sensor.fumee2': ['button.fumee2_test'], 'binary_sensor.fuite': ['button.fuite_test'] };
const BRIQUES = { etatsBinaires: () => ({ smoke: ['Fumée détectée', 'Pas de fumée', true], moisture: ['Fuite', 'Sec', true] }), pileDe: () => null, soeursDe: (id) => SOEURS[id] || [] };
const securite = (S) => renderToStaticMarkup(createElement(FG.Securite, { ids: ['binary_sensor.fumee', 'binary_sensor.fumee2'], S, noms: new Map([['binary_sensor.fumee', 'Salon'], ['binary_sensor.fumee2', 'Couloir']]), briques: BRIQUES, journee: null, onMembre: () => {}, hass: { states: S } }));

test('M3 : le test et le silence d’un détecteur ne viennent que de SES boutons — fumée, monoxyde ou gaz, et joignables', () => {
  avec(maisonDetecteurs(), (S) => {
    assert.deepEqual(FG.boutonsDetecteur('binary_sensor.fumee', S, SOEURS['binary_sensor.fumee']), { test: 'button.fumee_test', silence: 'button.fumee_silence' });
    assert.deepEqual(FG.boutonsDetecteur('binary_sensor.fuite', S, SOEURS['binary_sensor.fuite']), { test: null, silence: null }, 'une fuite ne se teste pas d’ici');
    assert.deepEqual(FG.boutonsDetecteur('binary_sensor.fumee2', { ...S, 'button.fumee2_test': { state: 'unavailable' } }, SOEURS['binary_sensor.fumee2']), { test: null, silence: null });
  });
});

test('M3 : au calme « Tester » sur chaque détecteur ; pendant une alarme, plus aucun test, et « Couper la sirène » sur celui qui sonne', () => {
  avec(maisonDetecteurs(), (S) => {
    const calme = securite(S);
    assert.equal((calme.match(/data-geste-detecteur="test"/g) || []).length, 2);
    assert.ok(!calme.includes('data-geste-detecteur="silence"'));
    const alarme = securite({ ...S, 'binary_sensor.fumee': { state: 'on', attributes: { device_class: 'smoke' } } });
    assert.ok(alarme.includes('data-geste-detecteur="silence"') && !alarme.includes('data-geste-detecteur="test"'), alarme);
    assert.match(alarme, />Couper la sirène</);
    // Le couloir sait aussi se taire, mais il ne sonne pas : pas de silence chez lui.
    SOEURS['binary_sensor.fumee2'] = ['button.fumee2_test', 'button.fumee2_silence'];
    try {
      const S2 = { ...S, 'binary_sensor.fumee': { state: 'on', attributes: { device_class: 'smoke' } }, 'button.fumee2_silence': { state: 'unknown', attributes: {} } };
      const fx = maisonDetecteurs();
      fx.entities.push(ent('button.fumee2_silence', 'fumee2', { platform: 'matter', detecteur: 'silence' }));
      avec({ ...fx, states: S2 }, (S3) => assert.equal((securite(S3).match(/data-geste-detecteur="silence"/g) || []).length, 1));
    } finally { SOEURS['binary_sensor.fumee2'] = ['button.fumee2_test']; }
  });
  // « Tester » demande deux appuis (BoutonConfirme) ; « Couper la sirène » part d'un geste, par `button.press`.
  const appels = [];
  const hass = { states: { 'button.fumee_silence': { state: 'unknown', attributes: {} } }, callService: (d, s, data, cible) => { appels.push([d, s, { ...data, ...cible }]); return Promise.resolve(); } };
  const test = monter(FG.GesteDetecteur, { geste: 'test', bouton: 'button.fumee_test', hass, nom: 'Salon' });
  const confirme = test.trouver(e => e && e.props && typeof e.props.onConfirme === 'function')[0];
  assert.deepEqual([confirme.props.libelle, confirme.props.nom], ['Tester', 'Tester Salon']);
  test.demonter();
  const silence = monter(FG.GesteDetecteur, { geste: 'silence', bouton: 'button.fumee_silence', hass, nom: 'Salon' });
  silence.appuyer(silence.trouver(e => e && e.type === 'button')[0]);
  assert.deepEqual(appels, [['button', 'press', { entity_id: 'button.fumee_silence' }]]);
  assert.match(silence.texte(), /Silence demandé au détecteur\./);
  silence.demonter();
});

/* ── M4 : la cuve ── */
test('M4 : la cuve se reconnaît à son volume stocké en litres — ni les millilitres d’un lave-linge, ni le ballon d’un chauffe-eau', () => {
  const fx = maison([device('cuve', 'Cuve'), device('lave', 'Lave-linge'), device('ballon', 'Ballon')],
    [ent('sensor.cuve_volume', 'cuve', { platform: 'esphome' }), ent('sensor.cuve_niveau', 'cuve', { platform: 'esphome' }), ent('sensor.cuve_pile', 'cuve', { platform: 'esphome' }),
      ent('sensor.lessive', 'lave', { platform: 'home_connect' }), ent('water_heater.ballon', 'ballon', { platform: 'demo' }), ent('sensor.ballon_volume', 'ballon', { platform: 'demo' })],
    [state('sensor.cuve_volume', 1110, { device_class: 'volume_storage', unit_of_measurement: 'L' }), state('sensor.cuve_niveau', 37, { unit_of_measurement: '%' }),
      state('sensor.cuve_pile', 80, { device_class: 'battery', unit_of_measurement: '%' }), state('sensor.lessive', 400, { device_class: 'volume_storage', unit_of_measurement: 'mL' }),
      state('water_heater.ballon', 'eco'), state('sensor.ballon_volume', 150, { device_class: 'volume_storage', unit_of_measurement: 'L' })]);
  avec(fx, (S, index) => {
    const cuves = K.composesDe(index, S).filter(c => c.genre === 'cuve');
    assert.deepEqual(cuves.map(c => [c.appareil, c.volume, c.niveau]), [['cuve', 'sensor.cuve_volume', 'sensor.cuve_niveau']]);
    assert.deepEqual([O.filtresObjet({ domaine: 'cuve', type: 'app' }), O.filtresObjet({ domaine: 'imprimante', type: 'app' })], [['capteurs'], ['iot']]);
  });
  assert.ok(lire('src/composesboot.js').includes("m.deviceClass === 'volume_storage'"), 'une cuve fait charger la découverte');
});

test('M4 : « Environ 12 jours à ce rythme » ; la date de commande seulement avec un délai ; presque vide au rail', () => {
  const c = { genre: 'cuve', appareil: 'cuve', nom: 'Cuve', volume: 'sensor.v', niveau: 'sensor.n' };
  const S = (n) => ({ 'sensor.v': { state: '1110', attributes: { unit_of_measurement: 'L' } }, 'sensor.n': { state: String(n), attributes: { unit_of_measurement: '%' } } });
  const midi = Date.UTC(2026, 11, 13, 12);
  const v = V.vueCuve({ c, S: S(37), jours: 12, maintenant: midi });
  assert.deepEqual([v.phrase.texte, v.commande, v.quantite, v.chiffre.v], ['Environ 12 jours à ce rythme', null, '1 110 L', '37']);
  const avecDelai = V.vueCuve({ c, S: S(37), jours: 26, delai: 7, maintenant: midi });
  assert.match(avecDelai.commande.texte, /^Commandez avant le 1\s?janvier$/);
  assert.equal(avecDelai.commande.ton, null);
  assert.equal(V.vueCuve({ c, S: S(37), jours: 15, delai: 7, maintenant: midi }).commande.ton, 'warn', 'dans deux semaines : bientôt');
  assert.deepEqual(V.vueCuve({ c, S: S(37), jours: 5, delai: 7, maintenant: midi }).commande, { texte: 'Commandez maintenant', ton: 'bad' });
  assert.equal(V.vueCuve({ c, S: S(37), jours: null, delai: 7 }).commande, null, 'sans historique, aucune date inventée');
  assert.deepEqual(K.alertesComposes([c], S(37)), []);
  assert.deepEqual(K.alertesComposes([c], S(8)).map(a => [a.cle, a.niveau, a.titre, a.haid]), [['cuve:cuve', 'alerte', 'Cuve presque vide', 'sensor.n']]);
  assert.deepEqual(K.alertesComposes([{ ...c, niveau: null }], S(8)), [], 'sans pourcentage, on ne sait pas');
  assert.equal(V.vueCuve({ c, S: S(8), jours: 6 }).phrase.texte, 'Presque vide');
});

/* ── M8 : la voiture à brancher ── */
test('M8 : « Voiture à 14 %, pas branchée » le soir — jamais branchée, en charge, en route, ni sans prise publiée', () => {
  const c = { genre: 'voiture', appareil: 'v', nom: 'Voiture', batterie: 'sensor.bat', prise: 'binary_sensor.cable', charge: 'sensor.charge', mouvement: 'binary_sensor.roule', vitesse: 'sensor.vitesse', pneus: [], ouvrants: [], verrous: [], verrou: null };
  const S = (m = {}) => ({ 'sensor.bat': { state: '14' }, 'binary_sensor.cable': { state: 'off' }, 'sensor.charge': { state: 'disconnected' }, 'binary_sensor.roule': { state: 'off' }, 'sensor.vitesse': { state: '0' }, ...m });
  const dit = (s, o = { nuit: true }, x = c) => K.alertesComposes([x], s, o).filter(a => a.cle.indexOf('recharge:') === 0).map(a => [a.niveau, a.titre, a.haid]);
  assert.deepEqual(dit(S()), [['alerte', 'Voiture à 14 %, pas branchée', 'sensor.bat']]);
  assert.deepEqual(dit(S(), { nuit: false }), [], 'le jour, rien');
  for (const m of [{ 'binary_sensor.cable': { state: 'on' } }, { 'sensor.charge': { state: 'charging' } }, { 'sensor.bat': { state: '20' } }, { 'binary_sensor.roule': { state: 'on' } }, { 'sensor.vitesse': { state: '50' } }, { 'sensor.bat': { state: 'unavailable' } }]) {
    assert.deepEqual(dit(S(m)), [], JSON.stringify(m));
  }
  assert.deepEqual(dit(S(), { nuit: true }, { ...c, prise: null, charge: null }), [], 'sans prise ni charge publiées, on ne sait pas');
});

/* ── M13 : l'imprimante ── */
function maisonImprimantes(plus = {}) {
  return maison([device('bro', 'Laser'), device('ipp', 'Jet')],
    [ent('sensor.bro_etat', 'bro', { platform: 'brother', key: 'status' }), ent('sensor.bro_jaune', 'bro', { platform: 'brother', key: 'yellow_toner_remaining' }),
      ent('sensor.bro_noir', 'bro', { platform: 'brother', key: 'black_toner_remaining' }), ent('sensor.bro_magenta', 'bro', { platform: 'brother', key: 'magenta_toner_remaining' }),
      ent('sensor.bro_tambour', 'bro', { platform: 'brother', key: 'drum_remaining_life' }), ent('sensor.bro_pages', 'bro', { platform: 'brother', key: 'page_counter' }),
      ent('sensor.ipp_etat', 'ipp', { platform: 'ipp', key: 'printer' }), ent('sensor.ipp_noir', 'ipp', { platform: 'ipp', key: 'marker' }), ent('sensor.ipp_usage', 'ipp', { platform: 'ipp', key: 'marker' })],
    [state('sensor.bro_etat', 'ready'), state('sensor.bro_jaune', 4, { unit_of_measurement: '%' }), state('sensor.bro_noir', 62, { unit_of_measurement: '%' }),
      state('sensor.bro_magenta', 12, { unit_of_measurement: '%' }), state('sensor.bro_tambour', 71, { unit_of_measurement: '%' }), state('sensor.bro_pages', 4120),
      state('sensor.ipp_etat', 'idle', { uri_supported: 'ipp://jet.local/ipp/print' }), state('sensor.ipp_noir', 55, { marker_type: 'ink-cartridge', friendly_name: 'Jet Black ink' }),
      state('sensor.ipp_usage', 30, { marker_type: 'waste-ink', friendly_name: 'Jet Waste' }), ...Object.entries(plus)]);
}

test('M13 : l’imprimante se reconnaît à ses capteurs — les cartouches dans l’ordre des couleurs, sans le toner usagé', () => {
  avec(maisonImprimantes(), (S, index) => {
    const [bro, ipp] = ['bro', 'ipp'].map(a => K.composesDe(index, S).find(c => c.appareil === a));
    assert.deepEqual([bro.genre, bro.etat, bro.encres, bro.usures], ['imprimante', 'sensor.bro_etat', ['sensor.bro_noir', 'sensor.bro_magenta', 'sensor.bro_jaune'], ['sensor.bro_tambour']]);
    assert.deepEqual(bro.couleurs, { 'sensor.bro_noir': 'black', 'sensor.bro_magenta': 'magenta', 'sensor.bro_jaune': 'yellow' });
    assert.deepEqual([ipp.etat, ipp.encres], ['sensor.ipp_etat', ['sensor.ipp_noir']]);
    const v = V.vueImprimante({ c: bro, S, nom: 'Laser' });
    assert.deepEqual(v.cartouches.map(e => [e.nom, e.teinte, e.ton]), [['Noir', 'var(--o-text)', null], ['Magenta', 'var(--o-rose)', 'warn'], ['Jaune', 'var(--o-gold)', 'bad']]);
    assert.deepEqual([v.phrase.texte, v.phrase.encre], ['Jaune presque vide', 'var(--o-bad)']);
    assert.deepEqual(K.alertesComposes([bro], S).map(a => [a.cle, a.titre, a.haid]), [['imprimante:bro', 'Encre presque vide', 'sensor.bro_jaune']]);
    // IPP : la couleur n'est pas publiée — la jauge reste neutre, le nom est celui du marqueur.
    assert.deepEqual(V.vueImprimante({ c: ipp, S, nom: 'Jet' }).cartouches.map(e => [e.nom, e.teinte]), [['Black ink', 'var(--o-text3)']]);
  });
});

test('M13 : papier coincé (IPP `media-jam`) se dit en rouge, au rail aussi ; arrêtée sans bourrage aussi, sans alerte', () => {
  avec(maisonImprimantes({ 'sensor.ipp_etat': { state: 'stopped', attributes: { uri_supported: 'x', state_reason: 'media-jam-error', state_message: 'Retirez le papier' } } }), (S, index) => {
    const ipp = K.composesDe(index, S).find(c => c.appareil === 'ipp');
    const v = V.vueImprimante({ c: ipp, S, nom: 'Jet' });
    assert.deepEqual([v.phrase.texte, v.message], ['Bourrage papier', 'Retirez le papier']);
    assert.deepEqual(K.alertesComposes([ipp], S).map(a => a.titre), ['Bourrage papier']);
    const S2 = { ...S, 'sensor.ipp_etat': { state: 'stopped', attributes: { uri_supported: 'x', state_reason: 'cover-open-error' } } };
    assert.equal(V.vueImprimante({ c: ipp, S: S2, nom: 'Jet' }).phrase.texte, 'Arrêtée');
    assert.deepEqual(K.alertesComposes([ipp], S2), []);
  });
});

test('M13, règle 55 : endormie, l’imprimante n’est pas en panne — grise, ses derniers niveaux, aucune alerte', () => {
  const muet = { state: 'unavailable', attributes: {}, last_changed: new Date(Date.now() - 3600000).toISOString() };
  avec(maisonImprimantes({ 'sensor.bro_etat': muet, 'sensor.bro_jaune': muet, 'sensor.bro_noir': muet, 'sensor.bro_magenta': muet }), (S, index) => {
    const bro = K.composesDe(index, S).find(c => c.appareil === 'bro');
    const v = V.vueImprimante({ c: bro, S, nom: 'Laser', derniers: { 'sensor.bro_jaune': 3, 'sensor.bro_noir': 60 } });
    assert.match(v.phrase.texte, /^Hors ligne depuis /);
    assert.equal(v.phrase.encre, 'var(--o-text2)');
    assert.deepEqual(v.plaque, ['var(--o-s1)', 'var(--o-text3)']);
    assert.deepEqual(v.cartouches.map(e => [e.nom, e.niveau, e.ton, e.ancien]), [['Noir', 60, null, true], ['Magenta', null, null, false], ['Jaune', 3, null, true]]);
    assert.deepEqual(K.alertesComposes([bro], S), [], 'aucune alerte tant qu’elle dort');
    const html = renderToStaticMarkup(createElement(RS.CarteReserve, { c: bro, hass: { states: S }, nom: 'Laser' }));
    assert.ok(html.includes('Hors ligne depuis') && !html.includes('var(--o-bad)') && !html.includes('o-panne'), html);
  });
});

test('M4, M13 : une carte et une popup par appareil, chargées à la demande', () => {
  const COQUILLE = lire('src/cartes/compose.jsx');
  assert.ok(COQUILLE.includes("const reserves = () => import('../reserves.jsx');"));
  assert.ok(/cuve: CarteReserve, imprimante: CarteReserve/.test(COQUILLE) && /cuve: FicheReserve, imprimante: FicheReserve/.test(COQUILLE));
  assert.ok(!lire('src/composes.js').includes("from './reserves"), 'la découverte ne tire pas la carte');
});

test('les seuils du lot, à leur bord : tablette 20 %, lien 80, encre 15 et 5 %, cuve 10 %, voiture 20 %', () => {
  const fx = maisonTablettes();
  const index = indexOf(fx);
  const a = (n) => ({ ...fx.states, 'sensor.tab_batterie': { state: String(n), attributes: { device_class: 'battery' } } });
  assert.equal(T.SEUIL_TABLETTE, 20);
  assert.deepEqual([19, 20].map(n => T.tablettesBasses(a(n), index).some(t => t.nom === 'Tablette entrée')), [true, false]);
  const conseil = (lqi) => P.aidePanne({ id: 'light.x', st: { state: 'unavailable' }, plateforme: 'zha', lqi }).conseil;
  assert.deepEqual([P.LQI_FAIBLE - 1, P.LQI_FAIBLE].map(n => /Signal faible/.test(conseil(n))), [true, false]);
  assert.deepEqual([V.ENCRE_BASSE + 1, V.ENCRE_BASSE, K.ENCRE_VIDE + 1, K.ENCRE_VIDE, null].map(V.tonEncre), [null, 'warn', 'warn', 'bad', null]);
  const enc = { encres: ['sensor.e1', 'sensor.e2', 'sensor.e3'] };
  assert.deepEqual(K.encresVides(enc, { 'sensor.e1': { state: '5' }, 'sensor.e2': { state: '6' }, 'sensor.e3': { state: 'unavailable' } }), ['sensor.e1']);
  const cuve = { niveau: 'sensor.n' };
  assert.deepEqual([K.CUVE_BASSE, K.CUVE_BASSE + 1].map(n => K.cuveBasse(cuve, { 'sensor.n': { state: String(n) } })), [true, false]);
  assert.equal(K.cuveBasse(cuve, { 'sensor.n': { state: 'unknown' } }), false);
  const voiture = { genre: 'voiture', batterie: 'sensor.bat', prise: 'binary_sensor.cable', charge: null, mouvement: null, vitesse: null };
  const bat = (n) => ({ 'sensor.bat': { state: String(n) }, 'binary_sensor.cable': { state: 'off' } });
  assert.equal(K.voitureABrancher(voiture, bat(K.VOITURE_BASSE)), null);
  assert.equal(K.voitureABrancher(voiture, bat(K.VOITURE_BASSE - 1)), K.VOITURE_BASSE - 1);
});
