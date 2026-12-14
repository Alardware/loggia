/* Lot G (ADR 0409) : le temps de jeu d'une console, aujourd'hui (M22).
 *
 * Garanti ici, un test par cas :
 *  - seules deux plateformes de consoles sont lues, reconnues à la PLATEFORME ; une autre n'a pas de ligne ;
 *  - le temps compte « en lecture » et « en pause » depuis minuit ; l'intervalle en cours s'arrête à maintenant ; un trou
 *    (éteinte, indisponible) ne compte pas ; un intervalle commencé avant minuit est coupé à minuit ;
 *  - chez Xbox, une application (type « app ») ne compte pas ; sans attribut, l'intervalle compte ;
 *  - Xbox est lue AVEC ses attributs, les autres au plus léger ; pas d'historique : la ligne se tait ;
 *  - la phrase : « 1 h 20 de jeu aujourd'hui », « Pas de jeu aujourd'hui » ; une minute au moins pour un jeu commencé ;
 *  - la popup n'ajoute aucune commande ; la démo porte le cas. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';

import { monter, horlogeFausse } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const J = await import('../src/tempsdejeu.js');
const { minuitDe } = await import('../src/journeelue.js');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));
const nb = (t) => (t == null ? t : String(t).replace(/ /g, ' '));
const MIN = 60000;
const MINUIT = new Date(2026, 11, 14, 0, 0).getTime();
const A = (h, m) => new Date(2026, 11, 14, h, m).getTime();
const p = (t, s, type = null) => ({ t, s, type });

test('M22 : seules deux plateformes de consoles sont lues — à la plateforme, jamais à un nom', () => {
  assert.deepEqual(J.PLATEFORMES_JEU, ['playstation_network', 'xbox']);
  ['playstation_network', 'xbox'].forEach(x => assert.equal(J.estConsole(x), true, x));
  ['cast', 'apple_tv', 'alexa_media', 'sonos', 'playstation', 'xbox_live', '', null, undefined].forEach(x => assert.equal(J.estConsole(x), false, String(x)));
});

test('M22 : en lecture et en pause comptent ; éteinte, veille et inactive non', () => {
  const pts = [p(A(9, 0), 'off'), p(A(10, 0), 'playing'), p(A(10, 30), 'paused'), p(A(10, 40), 'standby'), p(A(11, 0), 'idle'), p(A(12, 0), 'off')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(13, 0)), 40 * MIN);
});

test('M22 : l’intervalle en cours s’arrête à maintenant — la durée avance avec l’horloge', () => {
  const pts = [p(A(9, 0), 'off'), p(A(16, 0), 'playing')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(16, 20)), 20 * MIN);
  assert.equal(J.msDeJeu(pts, MINUIT, A(17, 30)), 90 * MIN);
});

test('M22 : ce qui est daté après maintenant ne compte pas (une horloge en retard sur le serveur)', () => {
  const pts = [p(A(15, 0), 'playing'), p(A(18, 0), 'off')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(15, 30)), 30 * MIN);
  assert.equal(J.msDeJeu([p(A(16, 0), 'playing')], MINUIT, A(15, 30)), 0);
});

test('M22 : un intervalle commencé avant minuit est coupé à minuit ; une lecture qui finit avant ne compte pas', () => {
  const pts = [p(MINUIT - 3600e3, 'playing'), p(A(0, 40), 'off')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(12, 0)), 40 * MIN);
  assert.equal(J.msDeJeu([p(MINUIT - 7200e3, 'playing'), p(MINUIT - 3600e3, 'off')], MINUIT, A(12, 0)), 0);
});

test('M22 : indisponible ne joue pas — le silence ne compte pas', () => {
  const pts = [p(A(10, 0), 'playing'), p(A(10, 15), 'unavailable'), p(A(11, 0), 'playing'), p(A(11, 10), 'off')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(12, 0)), 25 * MIN);
});

test('M22 : chez Xbox, une application ne compte pas ; sans type, l’intervalle compte', () => {
  const pts = [p(A(10, 0), 'playing', 'game'), p(A(10, 20), 'playing', 'app'), p(A(10, 30), 'playing', 'application'), p(A(10, 40), 'playing', null), p(A(10, 50), 'off')];
  assert.equal(J.msDeJeu(pts, MINUIT, A(12, 0)), 30 * MIN, '20 min de jeu + 10 min sans type ; 20 min d’applications écartées');
});

test('M22 : la lecture des points — triés, le type en minuscules, illisible = pas d’historique', () => {
  const r = J.pointsJeu([{ state: 'playing', last_changed: '2026-12-14T10:00:00Z', attributes: { media_content_type: 'GAME' } }, { state: 'off', last_updated: '2026-12-14T09:00:00Z' }]);
  assert.deepEqual(r.map(x => [x.s, x.type]), [['off', null], ['playing', 'game']]);
  [null, undefined, [], 'x', [{ state: 'on' }]].forEach(x => assert.equal(J.pointsJeu(x), null, JSON.stringify(x)));
});

test('M22 : la phrase — « 1 h 20 de jeu aujourd’hui », « Pas de jeu aujourd’hui », une minute au moins', () => {
  assert.equal(nb(J.phraseJeu(80 * MIN)), '1 h 20 de jeu aujourd’hui');
  assert.equal(nb(J.phraseJeu(45 * MIN)), '45 min de jeu aujourd’hui');
  assert.equal(J.phraseJeu(0), 'Pas de jeu aujourd’hui');
  assert.equal(J.phraseJeu(NaN), 'Pas de jeu aujourd’hui');
  assert.equal(nb(J.phraseJeu(5000)), '1 min de jeu aujourd’hui');
});

test('M22 : Xbox est lue avec ses attributs et tous ses changements, les autres au plus léger', () => {
  assert.equal(J.suiteHistorique('xbox'), '&significant_changes_only=0');
  assert.equal(J.suiteHistorique('playstation_network'), '&minimal_response&no_attributes');
});

/* ── Le crochet, monté ── */

function Ligne({ hass, id = 'media_player.console', plateforme = 'xbox', relire = null }) {
  const j = J.useTempsDeJeu(hass, id, plateforme, relire);
  return createElement('div', { 'data-jeu': '' }, j ? j.texte : '—');
}
const reponse = (id, points) => [points.map((q, i) => ({ ...(i ? {} : { entity_id: id }), state: q[1], last_changed: new Date(q[0]).toISOString(), attributes: q[2] ? { media_content_type: q[2] } : {} }))];

async function monterLigne(props, callApi) {
  const h = horlogeFausse();
  h.installer();
  const demandes = [];
  const hass = { states: {}, callApi: (m, chemin) => { demandes.push(chemin); return Promise.resolve(callApi(chemin)); } };
  const m = monter(Ligne, { hass, ...props });
  await tick(); await tick(); m.effets(); m.rendre();
  return { m, h, demandes, fin: () => { m.demonter(); h.restaurer(); } };
}

test('M22 : montée — séance depuis minuit : la phrase, une lecture avec les attributs de Xbox', async () => {
  const minuit = minuitDe(Date.now());
  const x = await monterLigne({}, () => reponse('media_player.console', [[minuit, 'playing', 'game']]));
  try {
    assert.match(nb(x.m.texte()), /de jeu aujourd’hui/);
    assert.equal(x.demandes.length, 1);
    assert.match(x.demandes[0], /filter_entity_id=media_player\.console&significant_changes_only=0$/);
  } finally { x.fin(); }
});

test('M22 : montée — rien joué : « Pas de jeu aujourd’hui » ; une application seule : pareil', async () => {
  const minuit = minuitDe(Date.now());
  const a = await monterLigne({}, () => reponse('media_player.console', [[minuit, 'off']]));
  const b = await monterLigne({}, () => reponse('media_player.console', [[minuit, 'playing', 'app']]));
  try {
    assert.equal(a.m.texte(), 'Pas de jeu aujourd’hui');
    assert.equal(b.m.texte(), 'Pas de jeu aujourd’hui');
  } finally { a.fin(); b.fin(); }
});

test('M22 : montée — sans historique (liste vide, lecture refusée) la ligne se tait, elle ne dit pas « pas de jeu »', async () => {
  const a = await monterLigne({}, () => []);
  const b = await monterLigne({}, () => { throw new Error('refusé'); });
  try {
    assert.equal(a.m.texte(), '—');
    assert.equal(b.m.texte(), '—');
  } finally { a.fin(); b.fin(); }
});

test('M22 : montée — une plateforme qui n’est pas une console ne lit rien', async () => {
  const x = await monterLigne({ plateforme: 'cast' }, () => reponse('media_player.console', [[minuitDe(Date.now()), 'playing']]));
  try {
    assert.equal(x.m.texte(), '—');
    assert.equal(x.demandes.length, 0);
  } finally { x.fin(); }
});

test('M22 : montée — relue toutes les cinq minutes, une seule minuterie', async () => {
  const minuit = minuitDe(Date.now());
  const x = await monterLigne({}, () => reponse('media_player.console', [[minuit, 'playing', 'game']]));
  try {
    assert.deepEqual(x.h.intervalles().map(i => i.ms), [5 * 60000]);
    const avant = x.demandes.length;
    x.h.avancer(5 * 60000);
    await tick(); await tick(); x.m.effets(); x.m.rendre();
    assert.equal(x.demandes.length, avant + 1);
  } finally { x.fin(); }
  assert.deepEqual(x.h.intervalles(), [], 'rendue au démontage');
});

/* ── La popup et la démo ── */

test('M22 : la popup ne porte qu’une phrase — la ligne est sous le volume, sans bouton, et la plateforme décide', () => {
  const src = lire('src/fichemedia.jsx');
  assert.ok(src.includes("useTempsDeJeu(hass, id, plateformeDe(id), relire)"));
  assert.ok(src.includes('{vivante && <LigneJeu hass={v.hass} id={id} relire={(S[id] && S[id].state) || null} />}'), 'relue quand l’état du lecteur change');
  const ligne = src.match(/function LigneJeu[\s\S]*?\n}\n/)[0];
  assert.doesNotMatch(ligne, /onClick|commanderService|callService/, 'aucune commande');
  const mod = lire('src/tempsdejeu.js');
  assert.doesNotMatch(mod, /callService|commanderService|media_play\b|turn_on/, 'ni service, ni lecture, ni allumage');
});

test('M22 : la démo porte le cas — une Xbox du salon : 20 min de jeu, 10 min d’application écartées, puis 60 min en cours = 1 h 20', async () => {
  const { maisonMediasDemo, historiqueDemo } = await import('../src/demo.js');
  // L'horloge de la démo : maintenant ; le début de lecture, six heures avant (le test ne dépend pas de l'heure à laquelle il tourne).
  const t = Date.now();
  const debut = t - 6 * 3600e3;
  const m = maisonMediasDemo({ quand: t });
  const id = 'media_player.console_salon';
  const st = m.states[id];
  assert.deepEqual([st.state, st.attributes.media_content_type], ['playing', 'game']);
  const ents = new Map(m.index().entities.map(e => [e.id, e]));
  const devs = new Map(m.index().devices.map(d => [d.id, d]));
  assert.equal(devs.get(ents.get(id).device).integration, 'xbox', 'reconnue à la plateforme de son appareil');
  const reponse_ = historiqueDemo('history/period/' + new Date(debut).toISOString() + '?filter_entity_id=' + id + '&significant_changes_only=0', m.states);
  const pts = J.pointsJeu(reponse_[0]);
  assert.ok(pts.some(q => q.type === 'app'), 'la démo porte aussi une application, qui ne compte pas');
  assert.equal(nb(J.phraseJeu(J.msDeJeu(pts, debut, t + 1000))), '1 h 20 de jeu aujourd’hui');
});
