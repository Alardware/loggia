// ────────────────────────────────────────────────────────────────────────────
// Un seul dessin à l'ouverture (28/12, ADR 0434).
//
// Les réglages du serveur puis le profil du compte remontent chacun tout l'écran. Sous le squelette de la page, Loggia
// le dessinait donc trois fois, et envoyait trois fois ses demandes à Home Assistant ; seul le dernier dessin se voyait.
// Désormais rien ne se dessine avant que le profil ne soit choisi, ou qu'un délai borné ne soit passé.
// ────────────────────────────────────────────────────────────────────────────
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE } from './monolithe.mjs';
import { patienceDessin, lever, reinitialiser, DELAIS } from '../src/premierecran.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const app = MONOLITHE;
const { PLAFOND_PAGE_MS, PLAFOND_MIN_MS } = DELAIS;

/** Le texte d'une fonction de premier niveau, prise dans la source. */
const fonction = (source, debut) => {
  const i = source.indexOf(debut);
  assert.ok(i >= 0, debut + ' : introuvable');
  return source.slice(i, source.indexOf('\n}', i) + 2).replace(/^export /, '');
};

let maintenant = 0;
let vrais = null;
function page(classes) {
  const c = new Set(classes);
  globalThis.document = { documentElement: { classList: { contains: (x) => c.has(x), add: (x) => c.add(x) } }, getElementById: () => null };
}
beforeEach(() => {
  vrais = { document: globalThis.document, perf: Object.getOwnPropertyDescriptor(globalThis, 'performance') };
  maintenant = 0;
  Object.defineProperty(globalThis, 'performance', { value: { now: () => maintenant }, configurable: true, writable: true });
  reinitialiser();
  page(['loggia-squelette']);
});
afterEach(() => {
  reinitialiser();
  if (vrais.document === undefined) delete globalThis.document; else globalThis.document = vrais.document;
  if (vrais.perf) Object.defineProperty(globalThis, 'performance', vrais.perf); else delete globalThis.performance;
});

test('l’attente prend la moitié de ce qui reste au squelette : l’autre moitié sert à dessiner', () => {
  maintenant = 200;
  assert.equal(patienceDessin(), (PLAFOND_PAGE_MS - 200) / 2);
  maintenant = 3600; // un appareil lent : le code a tardé
  assert.equal(patienceDessin(), PLAFOND_MIN_MS / 2);
});

test('sans squelette, ou une fois levé, rien à attendre : on dessine tout de suite', () => {
  page([]);
  assert.equal(patienceDessin(), 0);
  page(['loggia-squelette']);
  lever();
  assert.equal(patienceDessin(), 0);
});

/* `useDessin` sur un React réduit à trois crochets : l'état, la référence, l'effet et sa minuterie. */
function monter(patience) {
  const cases = [], minuteries = [];
  let k = 0, effets = [], attend = true, rendus = 0, dernier = null;
  const useState = (v) => { const i = k++; if (!(i in cases)) cases[i] = typeof v === 'function' ? v() : v; return [cases[i], (n) => { cases[i] = n; rendre(); }]; };
  const useRef = (v) => { const i = k++; if (!(i in cases)) cases[i] = { current: v }; return cases[i]; };
  const useEffect = (f, deps) => { const i = k++; const cle = JSON.stringify(deps); if (cases[i] !== cle) { cases[i] = cle; effets.push(f); } };
  const setTimeout = (f, ms) => { minuteries.push({ f, ms }); return minuteries.length; };
  const clearTimeout = () => {};
  const useDessin = new Function('useState', 'useRef', 'useEffect', 'patienceDessin', 'setTimeout', 'clearTimeout',
    fonction(lire('src', 'squelettes.jsx'), 'export function useDessin(') + '\nreturn useDessin;')(useState, useRef, useEffect, () => patience, setTimeout, clearTimeout);
  function rendre() { k = 0; effets = []; rendus++; dernier = useDessin(attend); const e = effets; e.forEach(f => f()); return dernier; }
  return { rendre: (a) => { attend = a; return rendre(); }, lire: () => dernier, minuteries };
}

test('tant que les réglages et le profil ne sont pas là, rien ne se dessine ; le profil choisi, si', () => {
  const m = monter(1900);
  assert.equal(m.rendre(true), false);
  assert.equal(m.rendre(true), false, 'les réglages sont arrivés, pas le profil');
  assert.equal(m.rendre(false), true);
});

test('un Home Assistant qui tarde : au bout du délai, Loggia se dessine avec ce qu’elle a', () => {
  const m = monter(1900);
  m.rendre(true);
  assert.deepEqual(m.minuteries.map(x => x.ms), [1900], 'une minuterie, une seule');
  m.minuteries[0].f();
  assert.equal(m.lire(), true);
});

test('dessinée, elle le reste : la question de l’appareil se ferme avant que le profil ne soit choisi', () => {
  const m = monter(1900);
  m.rendre(true);
  assert.equal(m.rendre(false), true, 'la question se montre');
  assert.equal(m.rendre(true), true, 'la réponse donnée, l’écran ne disparaît pas');
});

test('sans squelette, le premier rendu dessine', () => {
  const m = monter(0);
  assert.equal(m.rendre(true), true);
  assert.equal(m.minuteries.length, 0);
});

test('le branchement : la même attente que le squelette, et le plafond compté depuis le vrai dessin', () => {
  const tenue = app.match(/useTenir\((!\(profilSu [^;]+)\);/);
  const dessin = app.match(/const dessin = useDessin\(([^;]+)\);/);
  assert.ok(tenue && dessin, 'le squelette et le dessin attendent le profil');
  assert.equal(dessin[1], tenue[1], 'une condition différente laisserait partir le squelette sur un écran vide');
  assert.ok(app.includes('useEffect(() => { if (dessin) appMontee(); }, [dessin]);'));
  const i = app.indexOf('if (!dessin) return <div');
  assert.ok(i > 0 && i < app.indexOf('<LoggiaContext.Provider value={loggiaRuntime}>'), 'rien de l’écran avant ce retour');
  // Un crochet React après un retour anticipé casserait le rendu suivant.
  const j = app.indexOf('\n}\n', i);
  assert.ok(j > i, 'la fin d’App');
  const fin = app.slice(i, j);
  assert.doesNotMatch(fin, /\buse(State|Effect|LayoutEffect|Ref|Memo|Callback|Tenir)\(/);
});

test('le profil se demande avec les réglages, et ne se lit qu’après eux', () => {
  const s = app.indexOf('const sonde = configProbe(h);');
  assert.ok(s > 0 && app.slice(s, s + 120).includes('demandeProfil.current = demanderProfil(h);'), 'les réglages partent les premiers, le profil juste après, sans attendre leur réponse');
  const effet = app.slice(app.indexOf('(demandeProfil.current || demanderProfil(h)).then('));
  assert.ok(effet.slice(0, effet.indexOf('useEffect(')).includes('}, [serverOk]);'), 'lu une fois les réglages arrivés');
  /* Une maison sans liste de profils sur le serveur, et un navigateur qui en garde une : elle part d'abord, et la réponse
   * demandée trop tôt — un profil neuf, au rang 0 — ouvrirait l'écran sur le profil d'un autre. */
  const ap = app.slice(app.indexOf('const appliquer = (h, state) => {'));
  const oubli = ap.match(/if \((!\(\(state\.config [^\n]+\.length)\) demandeProfil\.current = null;/);
  assert.ok(oubli && oubli.index < ap.indexOf('setServerOk(') && oubli.index < ap.indexOf('completerDepuisLocal('), 'oubliée avant que l’écran ne la lise');
  const redemander = new Function('state', 'return ' + oubli[1] + ';');
  assert.equal(redemander({ config: { loggia_users: [{ name: 'A' }] } }), false);
  for (const config of [undefined, {}, { loggia_users: null }, { loggia_users: [] }]) assert.equal(redemander({ config }), true);
});

test('une demande de profil refusée se tait, et rend quand même le refus à qui la lit', async () => {
  const demanderProfil = new Function(app.slice(app.indexOf('const demanderProfil = '), app.indexOf('\n};', app.indexOf('const demanderProfil = ')) + 3) + '\nreturn demanderProfil;')();
  assert.equal(demanderProfil(null), null);
  assert.equal(demanderProfil({}), null);
  const vus = [];
  const p = demanderProfil({ callWS: (m) => { vus.push(m.type); return Promise.reject(new Error('unknown_command')); } });
  await assert.rejects(p, /unknown_command/);
  assert.deepEqual(vus, ['loggia/profils/moi']);
});

test('les préférences d’énergie partent avec l’inventaire, sans attendre sa réponse', async () => {
  const source = lire('src', 'discovery.js');
  const demandes = [];
  let repondre = null;
  const hass = { callWS: ({ type }) => { demandes.push(type); return type === 'loggia/discovery' ? new Promise(ok => { repondre = ok; }) : Promise.resolve({ energy_sources: [] }); } };
  const fetchRegistries = new Function('registresDuComposant', 'safeWS', 'REG', fonction(source, 'async function safeWSObj(') + '\n' + fonction(source, 'async function fetchRegistries(') + '\nreturn fetchRegistries;')(
    async (h) => { const r = await h.callWS({ type: 'loggia/discovery' }); return r ? { areas: [] } : null; }, null, {});
  const attente = fetchRegistries(hass);
  await Promise.resolve();
  assert.deepEqual([...demandes].sort(), ['energy/get_prefs', 'loggia/discovery'], 'les deux demandes sont parties ensemble');
  repondre({ index: {} });
  const r = await attente;
  assert.deepEqual(r.energyPrefs, { energy_sources: [] });
  assert.equal(r.source, 'composant');
});
