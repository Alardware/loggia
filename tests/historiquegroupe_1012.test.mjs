// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Lire l'historique sans travail en double (rapidité sur appareils lents, 10/12, ADR 0398).
//
// P6a : la fiche Confort et l'historique de Système lisent toutes leurs mesures en UNE requête `history/period`
// (`filter_entity_id` séparé par des virgules), rangée par `entity_id` ; si elle échoue, chaque mesure se relit seule.
// P3b : la même courbe demandée au même moment ne part qu'une fois (`lireUneFois`), gardée cinq secondes.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireUneFois, oublierLectures, rangerParEntite, lireHistoriques, GARDE_LECTURE_MS, EN_VOL_MAX_MS } from '../src/historiquegroupe.js';
import { historiqueDemo } from '../src/demo.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const point = (id, state) => ({ entity_id: id, state, last_changed: '2026-12-10T08:00:00Z' });

test('rangerParEntite : par nom, quel que soit l’ordre ; une entité sans historique a une liste vide', () => {
  const res = [[point('sensor.b', '2'), { state: '3', last_changed: 'x' }], [point('Sensor.A', '1')]];
  const out = rangerParEntite(res, ['sensor.a', 'sensor.b', 'sensor.c']);
  assert.deepEqual(out['sensor.a'].map(p => p.state), ['1'], 'Home Assistant écrit les noms en minuscules : on range sans la casse');
  assert.deepEqual(out['sensor.b'].map(p => p.state), ['2', '3']);
  assert.deepEqual(out['sensor.c'], [], 'pas d’historique dans la fenêtre : pas de liste chez Home Assistant');
  assert.deepEqual(rangerParEntite([[{ state: '5' }]], ['sensor.seul'])['sensor.seul'], [{ state: '5' }], 'une seule entité : la première liste est la sienne');
  assert.deepEqual(rangerParEntite(null, ['sensor.a']), { 'sensor.a': [] });
});

test('lireHistoriques : une seule requête pour toutes les mesures, ids séparés par des virgules', async () => {
  const appels = [];
  const h = { callApi: (m, chemin) => { appels.push([m, chemin]); return Promise.resolve([[point('sensor.hum', '50')], [point('sensor.temp', '21')]]); } };
  const par = await lireHistoriques(h, '2026-12-09T08:00:00.000Z', ['sensor.temp', 'sensor.hum', 'sensor.temp', '']);
  assert.equal(appels.length, 1);
  assert.deepEqual(appels[0], ['GET', 'history/period/2026-12-09T08:00:00.000Z?filter_entity_id=sensor.temp,sensor.hum&minimal_response&no_attributes']);
  assert.deepEqual(Object.keys(par).sort(), ['sensor.hum', 'sensor.temp'], 'chaque entité une fois, les vides écartés');
  assert.equal(par['sensor.temp'][0].state, '21');
  assert.deepEqual(await lireHistoriques(h, 'x', []), {}, 'rien à lire : rien ne part');
  assert.equal(appels.length, 1);
});

test('lireHistoriques : la lecture groupée refusée, chaque mesure se relit seule ; un raté vaut null', async () => {
  const appels = [];
  const h = { callApi: (m, chemin) => {
    appels.push(chemin);
    if (chemin.includes(',')) return Promise.reject(new Error('400'));
    if (chemin.includes('sensor.casse')) return Promise.reject(new Error('400'));
    return Promise.resolve([[{ state: '7' }]]);
  } };
  const par = await lireHistoriques(h, 'd', ['sensor.ok', 'sensor.casse']);
  assert.equal(appels.length, 3, 'la groupée, puis une par mesure');
  assert.deepEqual(par['sensor.ok'], [{ state: '7' }]);
  assert.equal(par['sensor.casse'], null, 'la courbe d’avant peut rester (useSysHist) : un raté n’est pas un historique vide');
  const seule = await lireHistoriques({ callApi: () => { throw new Error('hors ligne'); } }, 'd', ['sensor.seul']);
  assert.deepEqual(seule, { 'sensor.seul': null }, 'un appel qui lève est un raté comme un autre');
});

test('lireUneFois : la même lecture en vol, ou répondue depuis moins de 5 s, se partage', async () => {
  oublierLectures();
  let n = 0;
  const reponses = [];
  const lire = () => { n++; return new Promise(ok => { reponses.push(ok); }); };
  const a = lireUneFois('h24:sensor.a|', lire, { maintenant: 1000 });
  const b = lireUneFois('h24:sensor.a|', lire, { maintenant: 1100 });
  assert.equal(a, b, 'la carte et la fiche attendent la même réponse');
  assert.equal(n, 1);
  lireUneFois('h24:sensor.b|', lire, { maintenant: 1100 });
  assert.equal(n, 2, 'une autre courbe part de son côté');
  // L'heure de la réponse est figée : sans cela, une milliseconde entre le code et le test suffit à sortir de la garde (CI).
  const fin = Date.now(), vraiNow = Date.now;
  Date.now = () => fin;
  try {
    reponses[0]([[1]]);
    reponses[1]([[2]]);
    await b;
    assert.equal(lireUneFois('h24:sensor.a|', lire, { maintenant: fin + GARDE_LECTURE_MS - 1 }), a, 'répondue à l’instant : encore partagée');
    assert.equal(n, 2);
    lireUneFois('h24:sensor.a|', lire, { maintenant: fin + GARDE_LECTURE_MS });
    assert.equal(n, 3, 'cinq secondes passées : on relit');
  } finally { Date.now = vraiNow; oublierLectures(); }
});

test('lireUneFois : un échec ne se garde pas, une lecture sans réponse ne retient pas les suivantes', async () => {
  oublierLectures();
  let n = 0;
  const rate = lireUneFois('k', () => { n++; return Promise.reject(new Error('réseau')); }, { maintenant: 0 });
  await rate.catch(() => {});
  lireUneFois('k', () => { n++; return Promise.resolve(1); }, { maintenant: 10 });
  assert.equal(n, 2, 'après un raté, la demande suivante relit');
  oublierLectures();
  lireUneFois('muette', () => { n++; return new Promise(() => {}); }, { maintenant: 0 });
  lireUneFois('muette', () => { n++; return new Promise(() => {}); }, { maintenant: EN_VOL_MAX_MS - 1 });
  assert.equal(n, 3, 'encore en vol : partagée');
  lireUneFois('muette', () => { n++; return Promise.resolve(1); }, { maintenant: EN_VOL_MAX_MS });
  assert.equal(n, 4, 'trente secondes sans réponse : on relit');
  const leve = lireUneFois('leve', () => { throw new Error('pas de connexion'); }, { maintenant: 0 });
  await assert.rejects(leve, /pas de connexion/, 'un appel qui lève rend une promesse rejetée');
  oublierLectures();
});

test('P6a : la fiche Confort et Système lisent en une requête ; P3b : useHistorique24 partage sa lecture en vol', () => {
  const confort = lire('src', 'ficheconfort.jsx');
  assert.ok(confort.includes("import { lireHistoriques } from './historiquegroupe.js';"));
  assert.ok(confort.includes('lireHistoriques(h, start, list.map(x => x.id)).then(par => list.map(x => ({ k: x.k, arr: par[x.id] || [] })))'));
  assert.ok(!confort.includes('Promise.all(list.map('), 'plus une requête par mesure');
  const histo = lire('src', 'historique.jsx');
  const j = histo.indexOf('export function useSysHist(');
  const sys = histo.slice(j, histo.indexOf('\n}', j));
  assert.ok(sys.includes('lireHistoriques(hass, start, ids)'));
  assert.ok(!sys.includes("hass.callApi('GET'"), 'plus une requête par courbe');
  const fiches = lire('src', 'appareils', 'fiches.jsx');
  assert.ok(fiches.includes("lireUneFois('historique24:' + id + '|' + (attribut || ''), () => hass.callApi('GET', q))"));
});

test('la démo répond à une lecture groupée comme Home Assistant : une liste par entité, son nom en tête', () => {
  const states = {
    'sensor.salon_temperature': { state: '21.4', attributes: { device_class: 'temperature', unit_of_measurement: '°C' } },
    'sensor.salon_humidite': { state: '48', attributes: { device_class: 'humidity', unit_of_measurement: '%' } },
  };
  const debut = new Date(Date.now() - 86400000).toISOString();
  const res = historiqueDemo('history/period/' + debut + '?filter_entity_id=sensor.salon_temperature,sensor.salon_humidite&minimal_response&no_attributes', states);
  assert.equal(res.length, 2);
  const par = rangerParEntite(res, ['sensor.salon_humidite', 'sensor.salon_temperature']);
  assert.ok(par['sensor.salon_temperature'].length > 2 && par['sensor.salon_humidite'].length > 2, 'chaque mesure a sa courbe');
  const seule = historiqueDemo('history/period/' + debut + '?filter_entity_id=sensor.salon_humidite&minimal_response&no_attributes', states);
  assert.deepEqual(par['sensor.salon_humidite'].slice(1).map(p => p.state), seule[0].slice(1).map(p => p.state), 'la même courbe qu’une lecture seule');
});
