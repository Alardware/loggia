/* Un onduleur qui prend le relais, côté écran et côté serveur (lot B, ADR 0402 ; M5).
 *
 * `src/onduleur.js` (la ligne « Coupure de courant » du rail) et `custom_components/loggia/onduleur.py` (la notification du
 * téléphone) lisent l'état d'un onduleur de la MÊME façon : `tests/fixtures/onduleur_parite.json` est lu par les deux.
 * Ici, l'écran la rejoue ; `tests/python/test_lotb_onduleur.py` fait de même côté serveur. Si l'un bouge sans l'autre, l'un
 * des deux rougit.
 *
 * Et ce que l'écran garantit seul : la ligne ne dit rien d'un onduleur sur le secteur ni d'un état qu'elle ne connaît pas, elle
 * se reconnaît à la plateforme et à la classe (jamais à un nom), et elle ne commande rien. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
const O = await import('../src/onduleur.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = JSON.parse(readFileSync(join(RACINE, 'tests', 'fixtures', 'onduleur_parite.json'), 'utf8'));
const lire = (p) => readFileSync(join(RACINE, p), 'utf8');

test('la fixture a de quoi couvrir les trois états, le muet et les unités', () => {
  const attendus = new Set(FIXTURE.statuts.map(x => x[1]));
  ['secteur', 'batterie', 'bas', null].forEach(a => assert.ok(attendus.has(a), 'la fixture a maigri : ' + a));
  assert.ok(FIXTURE.autonomies.length >= 10 && FIXTURE.pires.length >= 4);
});

for (const [etat, attendu] of FIXTURE.statuts) {
  test('l’écran lit « ' + etat + ' » comme la fixture : ' + attendu, () => assert.equal(O.statutOnduleur(etat), attendu));
}
for (const [valeur, unite, attendu] of FIXTURE.autonomies) {
  test('l’écran lit l’autonomie ' + valeur + ' ' + unite + ' : ' + attendu, () => assert.equal(O.autonomieMinutes(valeur, unite), attendu));
}
for (const [liste, attendu] of FIXTURE.pires) {
  test('la pire lecture de ' + JSON.stringify(liste) + ' : ' + attendu, () => assert.equal(O.pireStatut(liste), attendu));
}

const META = (plus = {}) => ({ deviceId: 'ups1', platform: 'nut', disabled: false, translationKey: null, deviceClass: null, ...plus });
const INDEX = (extra = {}) => ({
  entityMeta: new Map(Object.entries({
    'sensor.ups_status': META(), 'sensor.ups_charge': META({ deviceClass: 'battery' }),
    'sensor.ups_runtime': META({ translationKey: 'battery_runtime', deviceClass: 'duration' }),
    'sensor.ups_runtime_low': META({ translationKey: 'battery_runtime_low', deviceClass: 'duration' }),
    ...extra,
  })),
});
const ETATS = (statut, plus = {}) => ({
  'sensor.ups_status': { state: statut, attributes: { friendly_name: 'Onduleur salon' } },
  'sensor.ups_charge': { state: '80', attributes: { device_class: 'battery', unit_of_measurement: '%' } },
  'sensor.ups_runtime': { state: '1800', attributes: { device_class: 'duration', unit_of_measurement: 's' } },
  'sensor.ups_runtime_low': { state: '300', attributes: { device_class: 'duration', unit_of_measurement: 's' } },
  ...plus,
});

test('sur le secteur, la ligne ne dit rien', () => {
  assert.deepEqual(O.lignesCoupure(ETATS('OL'), INDEX()), []);
  assert.deepEqual(O.lignesCoupure(ETATS('OL CHRG'), INDEX()), []);
});

test('sur batterie, une ligne dit combien de temps l’onduleur tient — et l’autre durée, le seuil, n’est pas l’autonomie', () => {
  const l = O.lignesCoupure(ETATS('OB DISCHRG'), INDEX());
  assert.equal(l.length, 1);
  assert.equal(l[0].nom, 'Coupure de courant : l’onduleur tient encore 30 min');
  assert.equal(l[0].sous, 'Onduleur salon');
  assert.equal(l[0].cle, 'admin:coupure:ups1');
  assert.equal(l[0].rgb, 'var(--o-warn2-rgb)');
});

test('presque vide, la ligne passe au rouge', () => {
  const l = O.lignesCoupure(ETATS('OB LB'), INDEX());
  assert.equal(l[0].rgb, 'var(--o-bad-rgb)');
});

test('sans autonomie connue, l’onduleur « a pris le relais »', () => {
  const e = ETATS('OB', { 'sensor.ups_runtime': { state: '27', attributes: { device_class: 'duration' } } });
  assert.equal(O.lignesCoupure(e, INDEX())[0].nom, 'Coupure de courant : l’onduleur a pris le relais');
});

test('un état muet ou inconnu ne dit rien', () => {
  ['unavailable', 'unknown', 'BYPASS', 'RB'].forEach(m => assert.deepEqual(O.lignesCoupure(ETATS(m), INDEX()), [], m));
});

test('un onduleur se reconnaît à sa plateforme, jamais à un nom', () => {
  const autre = INDEX({ 'sensor.ups_status': META({ platform: 'template' }) });
  assert.deepEqual(O.lignesCoupure(ETATS('OB'), { entityMeta: new Map([...autre.entityMeta].filter(([id]) => id === 'sensor.ups_status')) }), []);
  const nomme = { entityMeta: new Map([['sensor.onduleur_salon', META({ platform: 'zha' })]]) };
  assert.deepEqual(O.lignesCoupure({ 'sensor.onduleur_salon': { state: 'OB', attributes: {} } }, nomme), []);
});

test('deux durées possibles : aucune n’est choisie au hasard', () => {
  const idx = INDEX({ 'sensor.autre_duree': META({ translationKey: 'runtime', deviceClass: 'duration' }) });
  const e = ETATS('OB', { 'sensor.autre_duree': { state: '10', attributes: { device_class: 'duration', unit_of_measurement: 'min' } } });
  delete e['sensor.ups_runtime_low'];
  assert.equal(O.lignesCoupure(e, idx)[0].nom, 'Coupure de courant : l’onduleur a pris le relais');
});

test('une entité désactivée ou sans appareil est ignorée', () => {
  const idx = { entityMeta: new Map([['sensor.a', META({ disabled: true })], ['sensor.b', META({ deviceId: null })]]) };
  assert.deepEqual(O.onduleursDe({ 'sensor.a': { state: 'OB', attributes: {} }, 'sensor.b': { state: 'OB', attributes: {} } }, idx), []);
});

test('la ligne vient du rail administrateur, chargé à la demande : zéro octet de plus au démarrage', () => {
  assert.match(lire('src/systemecalc.js'), /import \{ lignesCoupure \} from '\.\/onduleur\.js'/);
  // ASSERTION MODIFIÉE (13/12, ADR 0405) : la tablette qui se décharge (C20) suit la coupure ; la coupure reste la première.
  assert.match(lire('src/systemecalc.js'), /return \[\.\.\.lignesCoupure\(S, index\), \.\.\.lignesTablettes\(S, index\), \.\.\.out\]/);
  assert.doesNotMatch(lire('src/accueil/dashboard.jsx'), /onduleur/i, 'l’Accueil n’importe rien : il charge systemecalc.js à la demande');
});

test('l’écran ne commande jamais l’onduleur', () => {
  const src = lire('src/onduleur.js');
  assert.doesNotMatch(src, /callService|callWS|turn_off|turn_on/);
});

test('l’écran des veilles : la carte n’existe que s’il y a un onduleur, et « Critique » est décochée d’emblée', () => {
  const v = lire('src/views/veilles.jsx');
  assert.match(v, /\(etat\.onduleurs \|\| \[\]\)\.length > 0 &&/);
  assert.match(v, /aria-pressed=\{!!ond\.critique\}/);
  const py = lire('custom_components/loggia/veilles.py');
  assert.match(py, /"onduleur": \{"actif": True, "critique": False, "seuil": 20, "delai_s": 30\}/);
});
