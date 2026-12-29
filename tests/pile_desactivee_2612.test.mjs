// ─────────────────────────────────────────────────────────────────────────────
// Une pile qu'on ne suit plus ne reste pas à changer (26/12, ADR 0423).
//
// Un appareil remplacé puis DÉSACTIVÉ dans Home Assistant n'a plus d'état. L'Accueil disait encore « Pile faible », avec
// l'identifiant technique pour tout nom : il n'y avait plus rien à changer. Le ménage du serveur est joué dans
// tests/python/test_veilles_capteurs.py ; ici, ce que l'écran en fait sans attendre un redémarrage.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });

const { pointsAttention } = await import('../src/attention.js');
const { pilesASignaler, pointsDeSante } = await import('../src/santesysteme.js');
const { vueTraceur } = await import('../src/traceur.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const et = (state, attributes = {}) => ({ state: String(state), attributes });
const PORTE = 'sensor.porte_batterie', ANCIEN = 'sensor.ancien_traceur_batterie';
const S = { [PORTE]: et(9, { device_class: 'battery', friendly_name: 'Porte' }) };
const cles = (signales, etats = S) => pointsAttention({ S: etats, veilles: { signales } }).map(p => p.cle);

/* ════════════ L'ACCUEIL ════════════ */

test('une pile dont l’entité n’existe plus ne fait pas de point ; les autres restent', () => {
  assert.deepEqual(cles(['bat:' + ANCIEN, 'bat:' + PORTE]), ['pile:' + PORTE]);
  assert.deepEqual(cles(['bat:' + ANCIEN]), []);
});

test('une pile muette reste signalée : elle est peut-être à plat', () => {
  for (const muet of ['unavailable', 'unknown']) {
    assert.deepEqual(cles(['bat:' + PORTE], { [PORTE]: et(muet, { device_class: 'battery', friendly_name: 'Porte' }) }), ['pile:' + PORTE], muet);
  }
});

test('le CO₂, l’entretien et le disjoncteur suivent la même règle ; la fuite d’eau, jamais', () => {
  assert.deepEqual(cles(['co2:sensor.parti', 'entretien:sensor.parti', 'disjoncteur:sensor.parti']), []);
  // Une fuite se dit même si son compteur s'est tu : le risque prime (ADR 0384).
  assert.deepEqual(cles(['fuite:sensor.parti']), ['fuite:sensor.parti']);
});

/* ════════════ LA VUE SYSTÈME ════════════ */

test('« piles à changer » de la vue Système compte comme l’Accueil', () => {
  assert.equal(pilesASignaler(['bat:' + ANCIEN, 'bat:' + PORTE], S), 1);
  assert.deepEqual(pointsDeSante({ piles: pilesASignaler(['bat:' + ANCIEN], S) }), [], 'plus rien à changer, plus de ligne');
  assert.ok(lire('src/views/systeme.jsx').includes('pilesASignaler(veilles && veilles.signales, S)'), 'la vue donne ses états');
});

/* ════════════ L'ÉTAT DU TRACEUR ════════════ */

const TRACEUR = 'device_tracker.sac', ETAT = 'sensor.sac_etat';
const index = {
  entityMeta: new Map([
    [TRACEUR, { deviceId: 'd', platform: 'invoxia' }],
    [ETAT, { deviceId: 'd', platform: 'invoxia', translationKey: 'tracker_state' }],
  ]),
  entitiesByDevice: new Map([['d', [TRACEUR, ETAT]]]),
};
const etat = (mot, traduire) => vueTraceur({ id: TRACEUR, S: { [TRACEUR]: et('home'), [ETAT]: et(mot) }, index, traduire }).etat;

test('l’état du traceur se lit en français : « online », « offline » ; un mot inconnu reste tel quel', () => {
  assert.equal(etat('online'), 'En ligne');
  assert.equal(etat('OFFLINE'), 'Hors ligne');
  assert.equal(etat('sleep'), 'sleep', 'un mot du service que Loggia ne connaît pas');
  assert.equal(etat('unavailable'), null);
});

test('la traduction de Home Assistant passe d’abord, et sa panne ne casse rien', () => {
  assert.equal(etat('operational', () => 'Opérationnel'), 'Opérationnel');
  assert.equal(etat('online', (st) => st.state), 'En ligne', 'Home Assistant rend le mot brut : le nôtre');
  assert.equal(etat('online', () => { throw new Error('pas prêt'); }), 'En ligne');
  assert.equal(etat('sleep', () => null), 'sleep');
  assert.ok(lire('src/fichetraceur.jsx').includes('traduire: hass && typeof hass.formatEntityState'), 'la fiche donne celle de Home Assistant');
});
