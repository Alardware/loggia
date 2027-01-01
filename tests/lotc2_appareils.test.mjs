/* Lot C2 (ADR 0414) : chacun son téléphone, quatre alertes d'appareils, la cuve que l'on désigne.
 *
 * Ce qui est garanti ici, une règle par test :
 *  - C22 : le refus « pas le sien » se dit à l'écran ; la démo suit la règle du serveur par compte (le compte ordinaire ne voit et ne
 *    fait sonner que sa personne, l'administrateur toutes) ; le bouton n'apparaît que pour une personne que le serveur permet ;
 *  - les quatre alertes : l'écran et le serveur reconnaissent la même chose (la fixture `appareils_alertes_parite.json`, jouée aussi par
 *    tests/python/test_lotc2_appareils.py) ; chacune a son interrupteur, allumé par défaut, dans Paramètres › Alertes ;
 *  - `loggia_cuves` : les deux formes se lisent, le délai et la désignation se gardent l'un l'autre ;
 *  - « C'est une cuve » : réservé aux administrateurs, proposé seulement à un capteur qui peut en être un ;
 *  - une cuve désignée a la carte, la popup et le rail d'une cuve reconnue ; la démo porte un capteur de distance qui n'en est pas encore une ;
 *  - le démarrage ne grossit pas : tout cela se charge à la demande. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';

import { area, device, entity, state, states, indexOf } from './fixtures.mjs';
import { monter } from './crochets.mjs';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState, cfgVal } = await import('../src/state.js');
const T = await import('../src/tablettes.js');
const K = await import('../src/composes.js');
const V = await import('../src/reservesvue.js');
const C = await import('../src/cuves.js');
const { default: ReglageCuve } = await import('../src/cuvefiche.jsx');
const { texteRefus, enregistrerRefus } = await import('../src/refus.js');
const { REFUS_TELEPHONE } = await import('../src/refustelephone.js');
const D = await import('../src/demo.js');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PARITE = JSON.parse(lire('tests/fixtures/appareils_alertes_parite.json'));
const tick = () => new Promise(r => setImmediate(r));

/* ── C22 : chacun le sien ── */
test('C22 : le refus « pas le sien » se dit à l’écran, et le bouton s’en sert', () => {
  enregistrerRefus(REFUS_TELEPHONE);
  assert.equal(texteRefus({ code: 'telephone_pas_le_sien', message: 'ce telephone n\'est pas le votre : person.sam' }),
    'Vous ne pouvez faire sonner que votre propre téléphone.');
  const src = lire('src/cartescustom/feuillepresence.jsx');
  assert.ok(src.includes('enregistrerRefus(REFUS_TELEPHONE)'), 'la feuille enregistre le refus en se chargeant');
  assert.ok(src.includes("telephone_pas_le_sien"), 'le bouton reconnaît le refus');
  assert.ok(src.includes('{sonnables.indexOf(p.haid) >= 0 && <BoutonSonner person={p.haid} nom={p.name} />}'), 'le bouton ne vient que de la liste du serveur');
});

const PERSONNES = {
  'person.camille': { state: 'home', attributes: { friendly_name: 'Camille', user_id: 'autre' } },
  'person.alex': { state: 'not_home', attributes: { friendly_name: 'Alex', user_id: 'demo' } },
  'person.demo': { state: 'home', attributes: { friendly_name: 'Démo' } },
  'device_tracker.telephone_de_camille': { state: 'home', attributes: { friendly_name: 'Téléphone de Camille' } },
};
test('C22, démo : un compte ordinaire ne voit que sa personne, un administrateur toutes celles qui ont un téléphone', () => {
  assert.deepEqual(D.telephonesDemo(PERSONNES, true), ['person.alex']);
  assert.deepEqual(D.telephonesDemo(PERSONNES, false), ['person.alex', 'person.camille']);
});

test('C22, démo : « Faire sonner » une autre personne est refusé à un compte ordinaire, avec le code du serveur', async () => {
  await assert.rejects(D.sonnerDemo('person.camille', PERSONNES, true, 1e9), (e) => e.code === 'telephone_pas_le_sien');
  assert.deepEqual(await D.sonnerDemo('person.alex', PERSONNES, true, 2e9), { envoye: true, attendre: 0 });
  assert.deepEqual(await D.sonnerDemo('person.camille', PERSONNES, false, 3e9), { envoye: true, attendre: 0 });
  const deux = await D.sonnerDemo('person.alex', PERSONNES, true, 2e9 + 5000);
  assert.deepEqual([deux.envoye, deux.attendre], [false, 25], 'la même personne attend ses trente secondes');
  await assert.rejects(D.sonnerDemo('person.demo', PERSONNES, false, 4e9), (e) => e.code === 'invalid_format', 'sans téléphone, rien à sonner');
});

/* ── La reconnaissance : la même que le serveur ── */
function monterFixture(cas) {
  const appareils = new Map();
  cas.entrees.forEach((x) => { if (x.device && !appareils.has(x.device)) appareils.set(x.device, x.appareil || x.device); });
  const fx = {
    areas: [area('salon', 'Salon')], floors: [], energyPrefs: null,
    devices: [...appareils].map(([id, nom]) => device(id, nom)),
    entities: cas.entrees.map((x) => entity(x.id, { device: x.device, platform: x.platform, key: x.cle || undefined, category: x.categorie || undefined, hidden: x.cachee, disabled: x.desactivee })),
    states: states(...Object.entries(cas.etats).map(([id, v]) => state(id, v.state, v.attributes))),
  };
  cas.personnes.forEach((p) => { fx.states[p.entity_id] = { entity_id: p.entity_id, state: 'home', attributes: p.attributes }; });
  return { fx, noms: Object.fromEntries(appareils) };
}
function jouer(cas) {
  const { fx, noms } = monterFixture(cas);
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: { ...(cas.cuves ? { [C.CLE_CUVES]: cas.cuves } : {}), ...(cas.pas_voitures ? { loggia_pas_voitures: cas.pas_voitures } : {}) }, resolved: null }); // `pas_voitures` : ADR 0443
  try {
    const S = fx.states;
    const tablette = T.tablettesBasses(S, index).map(t => [Object.keys(noms).find(k => noms[k] === t.nom), t.niveau]);
    const liste = K.composesDe(index, S);
    const cuve = liste.filter(c => c.genre === 'cuve').map(c => [c.appareil, K.niveauCuve(c, S), K.cuveBasse(c, S)]);
    const voiture = cas.nuit ? liste.filter(c => c.genre === 'voiture').map(c => [c.appareil, K.voitureABrancher(c, S)]).filter(x => x[1] != null) : [];
    const encre = liste.filter(c => c.genre === 'imprimante' && K.encresVides(c, S).length).map(c => c.appareil);
    return { tablette, cuve, voiture, encre };
  } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
}
const trier = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)]));
for (const cas of PARITE.cas) {
  test('parité : ' + cas.nom, () => {
    const attendu = cas.attendu || { tablette: [], cuve: [], voiture: [], encre: [] };
    assert.deepEqual(trier(jouer(cas)), trier(attendu));
  });
}

test('parité : la fixture est jouée par les deux côtés', () => {
  assert.ok(PARITE.cas.length >= 40, 'assez de cas pour les quatre alertes');
  assert.ok(lire('tests/python/test_lotc2_appareils.py').includes('appareils_alertes_parite.json'));
});

/* ── loggia_cuves : deux formes, rien de perdu ── */
test('cuves.js : l’ancienne forme (un nombre) est le délai, la nouvelle porte la désignation, et chacune garde l’autre', () => {
  assert.deepEqual(C.reglageCuve({ c: 7 }, 'c'), { delai: 7, mesure: null, hauteur: 0, unite: null });
  assert.deepEqual(C.reglageCuve({ c: { delai: 5, mesure: 'sensor.x', hauteur: 1800, unite: 'mm' } }, 'c'), { delai: 5, mesure: 'sensor.x', hauteur: 1800, unite: 'mm' });
  assert.equal(C.reglageCuve(null, 'c').delai, 0);
  assert.equal(C.reglageCuve({ c: { mesure: 'pas un identifiant' } }, 'c').mesure, null);
  assert.equal(C.reglageCuve({ c: { mesure: 'sensor.x', unite: 'km' } }, 'c').unite, null);
  // Un délai seul reste un nombre (la forme d'avant) ; désigner le garde ; retirer la désignation garde le délai.
  const t1 = C.avecDelai({}, 'c', 9);
  assert.equal(t1.c, 9);
  const t2 = C.avecCuve(t1, 'c', 'sensor.x', 'mm');
  assert.deepEqual(t2.c, { delai: 9, mesure: 'sensor.x', hauteur: 0, unite: 'mm' });
  const t3 = C.avecHauteur(t2, 'c', 1800);
  assert.equal(C.avecDelai(t3, 'c', 12).c.mesure, 'sensor.x', 'régler le délai garde la désignation');
  assert.equal(C.avecDelai(t3, 'c', 12).c.hauteur, 1800);
  assert.equal(C.sansCuve(t3, 'c').c, 9, 'retirer la désignation garde le délai');
  assert.equal(C.avecDelai({}, 'c', 500).c, C.DELAI_MAX, 'le plafond du délai');
  assert.equal(C.avecCuve(t3, 'c', 'sensor.x', 'mm').c.hauteur, 1800, 'redésigner le même capteur garde la hauteur');
  assert.equal(C.avecCuve(t3, 'c', 'sensor.y', 'mm').c.hauteur, 0, 'un autre capteur : la hauteur est à redire');
  assert.deepEqual(C.avecDelai({ autre: 3 }, 'c', 2), { autre: 3, c: 2 }, 'les autres cuves ne bougent pas');
});

test('cuves.js : le pourcentage d’une distance, dans la même unité, entre 0 et 100', () => {
  assert.equal(C.pourcentDeDistance(900, 'mm', 1800, 'mm'), 50);
  assert.equal(C.pourcentDeDistance(90, 'cm', 1800, 'mm'), 50);
  assert.equal(C.pourcentDeDistance(900, 'mm', 180, 'cm'), 50);
  assert.equal(C.pourcentDeDistance(150, 'mm', 1800, 'mm'), 8.3);
  assert.equal(C.pourcentDeDistance(5000, 'mm', 1800, 'mm'), 100);
  assert.equal(C.pourcentDeDistance(-4, 'mm', 1800, 'mm'), 0);
  for (const mauvais of [[900, 'mm', 0, 'mm'], [900, 'km', 1800, 'mm'], [null, 'mm', 1800, 'mm'], ['', 'mm', 1800, 'mm'], ['abc', 'mm', 1800, 'mm']]) {
    assert.equal(C.pourcentDeDistance(...mauvais), null, JSON.stringify(mauvais));
  }
});

/* ── Ce qui peut être une cuve ── */
const meta = (o = {}) => ({ deviceId: 'd', category: null, deviceClass: '', ...o });
test('cuves.js : seule une distance en mm ou cm, ou un pourcentage sans classe, peut être désignée', () => {
  const st = (u, classe) => ({ state: '540', attributes: { unit_of_measurement: u, ...(classe ? { device_class: classe } : {}) } });
  assert.equal(C.formeDeCuve('sensor.a', st('mm', 'distance'), meta()), 'distance');
  assert.equal(C.formeDeCuve('sensor.a', st('cm', 'distance'), meta()), 'distance');
  assert.equal(C.formeDeCuve('sensor.a', st('km', 'distance'), meta()), null, 'des kilomètres : non');
  assert.equal(C.formeDeCuve('sensor.a', st('%'), meta()), 'pourcentage');
  for (const classe of ['battery', 'humidity', 'moisture', 'volume_storage', 'power_factor']) {
    assert.equal(C.formeDeCuve('sensor.a', st('%', classe), meta({ deviceClass: classe })), null, classe);
  }
  assert.equal(C.formeDeCuve('sensor.a', st('%'), meta({ category: 'diagnostic' })), null, 'un diagnostic n’est pas une jauge');
  assert.equal(C.formeDeCuve('sensor.a', st('%'), meta({ deviceId: null })), null, 'sans appareil, pas de cuve');
  assert.equal(C.formeDeCuve('binary_sensor.a', st('%'), meta()), null);
  assert.equal(C.formeDeCuve('sensor.a', null, meta()), null);
});

/* ── La cuve désignée a tout d'une cuve ── */
function maisonPluie() {
  return {
    areas: [area('salon', 'Salon')], floors: [], energyPrefs: null,
    devices: [device('pluie', 'Cuve de pluie'), device('boite', 'Boîte')],
    entities: [entity('sensor.pluie_hauteur', { device: 'pluie', platform: 'esphome' }), entity('sensor.pluie_signal', { device: 'pluie', platform: 'esphome', category: 'diagnostic' }),
      entity('sensor.boite_humidite', { device: 'boite', platform: 'esphome' }), entity('sensor.boite_pile', { device: 'boite', platform: 'esphome' })],
    states: states(state('sensor.pluie_hauteur', 540, { device_class: 'distance', unit_of_measurement: 'mm' }), state('sensor.pluie_signal', 60, { unit_of_measurement: '%' }),
      state('sensor.boite_humidite', 40, { device_class: 'humidity', unit_of_measurement: '%' }), state('sensor.boite_pile', 70, { device_class: 'battery', unit_of_measurement: '%' })),
  };
}
const avecCuves = (fx, cuves, f) => {
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: cuves ? { [C.CLE_CUVES]: cuves } : {}, resolved: null });
  try { return f(fx.states, index); } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
};

test('une distance non désignée n’est pas une cuve ; désignée avec sa hauteur, elle a le niveau, l’alerte et le temps qui reste', () => {
  const fx = maisonPluie();
  avecCuves(fx, null, (S, index) => assert.deepEqual(K.composesDe(index, S).filter(c => c.genre === 'cuve'), []));
  avecCuves(fx, { pluie: { delai: 0, mesure: 'sensor.pluie_hauteur', hauteur: 0, unite: 'mm' } }, (S, index) => {
    assert.deepEqual(K.composesDe(index, S).filter(c => c.genre === 'cuve'), [], 'sans hauteur, aucun niveau : pas de cuve');
  });
  avecCuves(fx, { pluie: { delai: 7, mesure: 'sensor.pluie_hauteur', hauteur: 1800, unite: 'mm' } }, (S, index) => {
    const [c] = K.composesDe(index, S).filter(c => c.genre === 'cuve');
    assert.equal(c.appareil, 'pluie');
    assert.equal(c.declaree, true);
    assert.equal(K.niveauCuve(c, S), 30);
    assert.equal(K.cuveBasse(c, S), false);
    const bas = { ...S, 'sensor.pluie_hauteur': { state: '150', attributes: { device_class: 'distance', unit_of_measurement: 'mm' } } };
    assert.equal(K.niveauCuve(c, bas), 8.3);
    assert.deepEqual(K.alertesComposes([c], bas).map(a => [a.cle, a.titre]), [['cuve:pluie', 'Cuve presque vide']]);
    assert.deepEqual(K.alertesComposes([c], S), []);
    const v = V.vueCuve({ c, S: bas, jours: 6 });
    assert.equal(v.phrase.texte, 'Presque vide');
  });
});

test('la cuve est presque vide à 10 %, pas à 11 % ; une distance au bord de sa hauteur dit 100 %', () => {
  const c = { genre: 'cuve', appareil: 'c', volume: null, niveau: 'sensor.n' };
  const S = (n) => ({ 'sensor.n': { state: String(n), attributes: { unit_of_measurement: '%' } } });
  assert.deepEqual([K.cuveBasse(c, S(10)), K.cuveBasse(c, S(11)), K.cuveBasse(c, S(9.9))], [true, false, true]);
  assert.equal(K.CUVE_BASSE, 10);
});

test('un pourcentage sans classe, désigné, est le niveau tel quel ; une autre jauge de l’appareil ne se confond pas', () => {
  const fx = maisonPluie();
  avecCuves(fx, { pluie: { delai: 0, mesure: 'sensor.pluie_signal', hauteur: 0, unite: null } }, (S, index) => {
    const [c] = K.composesDe(index, S).filter(c => c.genre === 'cuve');
    assert.deepEqual([c.appareil, K.niveauCuve(c, S)], ['pluie', 60]);
  });
  // Un capteur désigné qui n'est pas de cet appareil ne fait pas de cuve.
  avecCuves(fx, { boite: { delai: 0, mesure: 'sensor.pluie_signal', hauteur: 0, unite: null } }, (S, index) => {
    assert.deepEqual(K.composesDe(index, S).filter(c => c.genre === 'cuve'), []);
  });
});

test('le délai de livraison d’une cuve reconnue (ancienne forme) se lit toujours', () => {
  const fx = maison_volume();
  avecCuves(fx, { cuve: 7 }, (S, index) => {
    const [c] = K.composesDe(index, S).filter(c => c.genre === 'cuve');
    assert.deepEqual([c.appareil, c.volume, c.declaree || false], ['cuve', 'sensor.cuve_volume', false]);
    assert.equal(C.reglageCuve(cfgVal(C.CLE_CUVES), 'cuve').delai, 7);
  });
});
function maison_volume() {
  return {
    areas: [], floors: [], energyPrefs: null, devices: [device('cuve', 'Cuve fioul')],
    entities: [entity('sensor.cuve_volume', { device: 'cuve', platform: 'esphome' }), entity('sensor.cuve_niveau', { device: 'cuve', platform: 'esphome' })],
    states: states(state('sensor.cuve_volume', 1110, { device_class: 'volume_storage', unit_of_measurement: 'L' }), state('sensor.cuve_niveau', 37, { unit_of_measurement: '%' })),
  };
}

/* ── « C'est une cuve », dans la fiche du capteur ── */
function fiche(id, { fx = maisonPluie(), admin = true, cuves = null } = {}) {
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: cuves ? { [C.CLE_CUVES]: cuves } : {}, resolved: null });
  const hass = { states: fx.states, user: { is_admin: admin } };
  const m = monter(ReglageCuve, { hass, id });
  return { m, fin: () => { m.demonter(); setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); } };
}
const bascules = (m) => m.trouver(e => e && e.props && e.props.role === 'switch');

test('« C’est une cuve » : proposé à un administrateur pour une distance ou un pourcentage seulement', () => {
  const dit = (id, o) => { const f = fiche(id, o); try { return bascules(f.m).length; } finally { f.fin(); } };
  assert.equal(dit('sensor.pluie_hauteur'), 1);
  assert.equal(dit('sensor.pluie_signal'), 0, 'un diagnostic ne se propose pas');
  assert.equal(dit('sensor.boite_humidite'), 0, 'jamais une humidité');
  assert.equal(dit('sensor.boite_pile'), 0, 'jamais une batterie');
  assert.equal(dit('sensor.pluie_hauteur', { admin: false }), 0, 'jamais à un compte ordinaire');
  // Un appareil qui porte déjà un volume stocké est déjà une cuve : rien à proposer.
  const fx = maisonPluie();
  fx.entities.push(entity('sensor.pluie_volume', { device: 'pluie', platform: 'esphome' }));
  fx.states['sensor.pluie_volume'] = { state: '900', attributes: { device_class: 'volume_storage', unit_of_measurement: 'L' } };
  assert.equal(dit('sensor.pluie_hauteur', { fx }), 0);
});

test('« C’est une cuve » : un appui désigne le capteur (clé commune, fonction de mise à jour), la hauteur se demande ensuite', async () => {
  const ecrits = [];
  setLoggiaState({ save: (patch) => { ecrits.push(patch); return Promise.resolve(true); } });
  const f = fiche('sensor.pluie_hauteur');
  try {
    assert.equal(f.m.texte().includes('Hauteur de la cuve pleine'), false, 'pas de hauteur tant que ce n’est pas une cuve');
    f.m.appuyer(bascules(f.m)[0], 'onClick');
    await tick(); await tick(); f.m.effets();
    assert.ok(f.m.texte().includes('Hauteur de la cuve pleine'), 'une distance demande la hauteur de la cuve pleine');
    assert.ok(f.m.texte().includes('Sans cette hauteur, Loggia ne peut pas calculer le niveau.'));
    assert.deepEqual(cfgVal(C.CLE_CUVES).pluie, { delai: 0, mesure: 'sensor.pluie_hauteur', hauteur: 0, unite: 'mm' });
    // Un second appui retire la désignation.
    f.m.appuyer(bascules(f.m)[0], 'onClick');
    await tick(); await tick(); f.m.effets();
    assert.equal(cfgVal(C.CLE_CUVES).pluie, 0);
  } finally { f.fin(); setLoggiaState({ save: undefined }); }
});

test('« C’est une cuve » : la fiche d’un capteur la monte, chargée avec elle seulement', () => {
  assert.ok(lire('src/fichecapteur.jsx').includes("import ReglageCuve from './cuvefiche.jsx'"));
  assert.ok(lire('src/fichecapteur.jsx').includes('<ReglageCuve hass={H} id={id} />'));
  assert.ok(!lire('src/main.jsx').includes('cuvefiche'), 'rien au démarrage');
});

/* ── Les quatre interrupteurs ── */
test('Paramètres › Alertes : quatre interrupteurs d’appareils, allumés tant qu’on ne les a pas coupés', () => {
  const src = lire('src/views/parametres.jsx');
  assert.ok(src.includes('appareils: { tablette: true, cuve: true, voiture: true, encre: true }'), 'allumés par défaut');
  for (const k of ['tablette', 'cuve', 'voiture', 'encre']) assert.ok(src.includes("['" + k + "', tr("), k);
  assert.equal((src.match(/tr\('Les appareils de la maison'\)/g) || []).length, 2, 'au téléphone et sur grand écran');
  assert.ok(src.includes('save({ appareils: { ...cfg.appareils, [k]: !cfg.appareils[k] } })'), 'chaque interrupteur écrit sa clé sans toucher aux autres');
});

test('le démarrage : une cuve désignée fait charger la découverte, un pourcentage sans classe seul ne la charge pas', async () => {
  const { composes } = await import('../src/composesboot.js');
  const fx = { areas: [], floors: [], energyPrefs: null, devices: [device('p', 'Boîte')], entities: [entity('sensor.p_niveau', { device: 'p', platform: 'esphome' })],
    states: states(state('sensor.p_niveau', 40, { unit_of_measurement: '%' })) };
  const index = indexOf(fx);
  setLoggiaState({ index, ent: {}, cfg: {}, resolved: null });
  assert.equal(composes(index), null);
  await tick(); await tick();
  assert.equal(composes(index), null, 'rien à nourrir : rien ne se télécharge');
  setLoggiaState({ cfg: { [C.CLE_CUVES]: { p: 3 } } });
  composes(index); await tick(); await tick();
  assert.equal(composes(index), null, 'l’ancienne forme (un délai) ne désigne rien');
  setLoggiaState({ cfg: { [C.CLE_CUVES]: { p: { delai: 0, mesure: 'sensor.p_niveau', hauteur: 0, unite: null } } } });
  composes(index);
  for (let i = 0; i < 20 && !composes(index); i++) await new Promise(r => setTimeout(r, 25));
  assert.ok(composes(index) && typeof composes(index).composesDe === 'function', 'une cuve désignée charge la découverte');
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
});

test('le démarrage ne grossit pas : la désignation déclenche le chargement, rien n’est importé d’avance', () => {
  const boot = lire('src/composesboot.js');
  assert.ok(boot.includes('loggia_cuves') || boot.includes('CLE_CUVES'));
  const importes = (f) => [...lire(f).matchAll(/^import .* from '(.+)'/gm)].map(m => m[1]);
  for (const f of ['src/main.jsx', 'src/boot.js']) {
    try { assert.ok(!importes(f).some(x => /cuvefiche|appareils_alertes/.test(x)), f); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
  }
});
