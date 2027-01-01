// ─────────────────────────────────────────────────
// Audit du mouvement (27/12, U36 à U40, ADR 0431) : un appui ne refait que ce qui
// change, une fiche se ferme d'un geste vif, une carte glisse à sa place, le nom
// de la couleur suit le doigt.
//
// Les gestes sont joués par le harnais des crochets (tests/crochets.mjs) ; les
// durées et le nombre d'éléments recalculés ont été mesurés dans un navigateur.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monter, parcourir, horlogeFausse, documentFaux } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
/* La vue d'une lampe, la bascule et la barre vivent dans App.jsx, qui ne les exporte pas : sous `?audit_motion`, on les lit. */
register('data:text/javascript,' + encodeURIComponent([
  'export async function load(url, ctx, next) {',
  "  if (!url.endsWith('/src/App.jsx?audit_motion')) return next(url, ctx);",
  "  const r = await next(url.slice(0, -'?audit_motion'.length), ctx);",
  "  return { ...r, source: String(r.source) + ';export { useVueLumiere, RmBascule, RmJauge };' };",
  '}',
].join('\n')));
const { setLoggiaState } = await import('../src/state.js');
const { composesDe } = await import('../src/composes.js');
const { BottomSheet, HoteAlertes } = await import('../src/ui.jsx');
const { useRangerLibre } = await import('../src/glisser.js');
const { preparerLangue } = await import('../src/i18n.js');
const Fiche = (await import('../src/fichelumiere.jsx')).default;
const F = await import(new URL('../src/App.jsx?audit_motion', import.meta.url).href);

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8').replace(/\r\n/g, '\n');
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

// ── U36 : un appui ne refait plus toute la page ──────────────────────────────
test('U36 — la langue de la page ne se réécrit que si elle change', () => {
  const avant = globalThis.document;
  let ecritures = 0, lang = 'en';
  globalThis.document = { documentElement: { get lang() { return lang; }, set lang(v) { ecritures += 1; lang = v; } } };
  try {
    preparerLangue({ language: 'fr' }); assert.deepEqual([lang, ecritures], ['fr', 1]);
    preparerLangue({ language: 'fr' }); preparerLangue({ language: 'fr' });
    assert.equal(ecritures, 1, 'réécrite à chaque rendu, elle fait refaire les styles de toute la page');
  } finally { if (avant === undefined) delete globalThis.document; else globalThis.document = avant; }
});

test('U36 — aucune règle ne cherche le ciel dans la page : `<main>` porte la réponse, et elle dit la même chose que le ciel', () => {
  for (const f of readdirSync(join(RACINE, 'src')).filter(n => n.endsWith('.css'))) assert.ok(!/:has\([^)]*\.o-wx3d/.test(sansCommentaires(lire('src/' + f))), f + ' : `:has(.o-wx3d…)` fait refaire la page à chaque appui');
  const d = lire('src/accueil/dashboard.jsx');
  // ASSERTION MODIFIÉE (31/12, ADR 0447) : le haut du ciel, où est la date, a sa classe ; il s'éclaire après l'horizon, le matin.
  assert.ok(d.includes("<main className={'loggia-main' + (wxFx && fondPret ? ' o-ciel-la' : '') + (wxFx && fondPret && cielSombre && cielVu ? ' o-ciel-sombre' : '') + (wxFx && fondPret && cielBas && cielVu ? ' o-ciel-bas' : '')}"));
  // Les mêmes conditions que le ciel lui-même : l'une ne change pas sans l'autre.
  assert.ok(d.includes("{wxFx && fondPret && (\n        <div className={'o-wx3d' + (cielSombre && cielVu ? ' o-wx3d-sombre' : '')"));
  const css = lire('src/index.css') + lire('src/prisme.css');
  assert.ok(css.includes('main.o-ciel-la .loggia-hdr') && css.includes('main.o-ciel-sombre .loggia-hdr') && css.includes('main.o-ciel-la:not(.o-ciel-sombre)'));
});

// ── U37 : la mémoire des appareils composés sert aussi sans serveur ──────────
test('U37 — sans serveur, une cuve désignée ne fait plus tout recalculer ; changée, si', () => {
  const doc = documentFaux(); doc.installer();
  try {
    setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null, save: null });
    globalThis.localStorage = globalThis.window.localStorage;
    globalThis.localStorage.setItem('loggia_cuves', JSON.stringify({ d1: { litres: 1000 } }));
    const index = { entityMeta: new Map(), deviceMeta: new Map() }, S = { 'sun.sun': { state: 'above_horizon', attributes: {} } };
    const un = composesDe(index, S);
    assert.equal(composesDe(index, S), un, 'la même liste, pas une copie : rien n’a changé');
    globalThis.localStorage.setItem('loggia_cuves', JSON.stringify({ d1: { litres: 2000 } }));
    assert.notEqual(composesDe(index, S), un, 'le réglage a changé, la liste se refait');
  } finally { delete globalThis.localStorage; doc.restaurer(); }
});

// ── U38 : la fiche se ferme d'un geste vif ───────────────────────────────────
/* La fiche, sa poignée et son voile. `champ` : ce que la feuille porte qui se remplit ; `saisie` : ce que son formulaire déclare,
 * `false` (rien de saisi) ou le titre de la question (ADR 0432). L'hôte des alertes est là : une question posée ne ferme rien. */
function feuille({ champ = null, saisie = null } = {}) {
  const h = horlogeFausse(), d = documentFaux(); h.installer(); d.installer();
  const journal = [];
  globalThis.window.dispatchEvent = () => { journal.push('demande'); return true; };
  const hote = monter(HoteAlertes);
  const m = monter(BottomSheet, { onClose: () => journal.push('fermée'), children: null }, { effets: false });
  if (saisie != null) parcourir(m.arbre, (n) => { if (n.props && n.props.value instanceof Map) n.props.value.set('formulaire', saisie); });
  const voile = m.arbre, boite = voile.props.children;
  const styleVoile = {}, styleBoite = {};
  voile.ref.current = { style: styleVoile };
  boite.ref.current = { style: styleBoite, offsetHeight: 400, querySelector: (s) => (champ && s.includes(champ) ? {} : null), contains: () => false, focus: () => journal.push('clavier') };
  let poignee = null;
  parcourir(boite, (n) => { if (n.props && n.props.style && n.props.style.cursor === 'grab') poignee = n; });
  const cible = { setPointerCapture() {} };
  /* Un geste : des positions et leurs instants, puis le lâcher. */
  const tirer = (points, lache, fin = 'pointerup') => {
    poignee.props.onPointerDown({ clientY: 0, timeStamp: 0, pointerId: 1, currentTarget: cible, preventDefault() {} });
    points.forEach(([y, t]) => cible.onpointermove({ clientY: y, timeStamp: t }));
    const auDoigt = styleVoile.backgroundColor;
    cible['on' + fin]({ type: fin, timeStamp: lache });
    h.avancer(400);
    return auDoigt;
  };
  return { journal, tirer, cible, styleVoile, styleBoite, fin: () => { hote.demonter(); h.restaurer(); d.restaurer(); } };
}
const VIF = [[[30, 16], [60, 32], [90, 48]], 52];

test('U38 — un geste vif ferme la fiche avant les 120 px ; lent, ou arrêté avant de lâcher, elle revient', () => {
  let f = feuille();
  try { f.tirer(...VIF); assert.deepEqual(f.journal, ['fermée']); assert.ok(f.styleVoile.animation.startsWith('o-fadeOut'), 'le voile s’efface avec elle'); } finally { f.fin(); }
  f = feuille();
  try {
    f.tirer([[30, 200], [60, 400], [90, 600]], 610);
    assert.deepEqual(f.journal, [], 'un geste lent de 90 px ne ferme pas');
    assert.equal(f.styleBoite.transform, 'translate(-50%, 0)'); assert.equal(f.styleVoile.backgroundColor, 'rgba(0,0,0,.32)');
  } finally { f.fin(); }
  f = feuille();
  try { f.tirer(VIF[0], 400); assert.deepEqual(f.journal, [], 'le doigt s’est arrêté : il ne lance plus rien'); } finally { f.fin(); }
  f = feuille();
  try { f.tirer([[10, 8], [20, 16]], 18); assert.deepEqual(f.journal, [], 'vingt pixels : un tremblement'); } finally { f.fin(); }
  f = feuille();
  try { assert.equal(f.tirer([[65, 200], [130, 400]], 700), 'rgba(0,0,0,' + 0.32 * (1 - 130 / 400) + ')', 'le voile s’éclaircit à mesure'); assert.deepEqual(f.journal, ['fermée'], 'au-delà de 120 px, comme avant'); } finally { f.fin(); }
});

test('U38 — un geste repris par le téléphone (`pointercancel`) ne ferme rien', () => {
  const f = feuille();
  try {
    f.tirer(...VIF, 'pointercancel');
    assert.deepEqual(f.journal, [], 'le même geste, interrompu et non lâché');
    assert.equal(f.styleBoite.transform, 'translate(-50%, 0)', 'la fiche revient à sa place');
  } finally { f.fin(); }
});

test('U38 — une fiche à remplir ne part pas d’un geste vif, sauf si elle sait demander', () => {
  // ASSERTIONS MODIFIÉES (27/12, ADR 0432) : une fiche dit elle-même ce qu'elle a de saisi (`Saisie`) ; `data-saisie` et `garde` sont partis.
  for (const champ of ['input:not([type="search"])', 'textarea']) {
    const f = feuille({ champ });
    try { f.tirer(...VIF); assert.deepEqual(f.journal, [], champ + ' : la saisie se perdait d’un coup de pouce'); } finally { f.fin(); }
  }
  let f = feuille({ champ: 'input' });
  try { f.tirer([[65, 200], [130, 400]], 700); assert.deepEqual(f.journal, ['fermée'], 'tirée franchement, elle se ferme comme avant'); } finally { f.fin(); }
  // Remplie, le geste vif pose la question ; la fiche revient, et reprend le clavier : Échap y répond de nouveau.
  f = feuille({ champ: 'input', saisie: 'Abandonner ?' });
  try { f.tirer(...VIF); assert.deepEqual(f.journal, ['clavier', 'demande']); assert.equal(f.styleBoite.transform, 'translate(-50%, 0)'); } finally { f.fin(); }
  f = feuille({ champ: 'input', saisie: false });
  try { f.tirer(...VIF); assert.deepEqual(f.journal, ['clavier', 'fermée'], 'intacte, elle se ferme sans rien demander'); } finally { f.fin(); }
  // La fiche d'un bouton se compose sans champ : elle déclare ses choix comme les autres.
  assert.ok(lire('src/views/interrupteurs.jsx').includes('<Saisie v={[geste, entite, libre, lum, coul]} />'));
  for (const f2 of ['src/ui.jsx', 'src/views/interrupteurs.jsx', 'src/fichescenario.jsx']) assert.ok(!lire(f2).includes('data-saisie'), f2);
});

// ── U39 : au lâcher, chaque carte glisse à sa nouvelle place ─────────────────
/* Trois cartes sur une ligne ; `ranger` les réordonne et prévient la veille, comme React le fait. */
function grille({ calme = false, reduit = false, plusTard = false } = {}) {
  const h = horlogeFausse(); h.installer();
  const avant = { MO: globalThis.MutationObserver };
  let veille = null, coupee = 0;
  globalThis.MutationObserver = class { constructor(f) { veille = f; } observe() {} disconnect() { coupee += 1; veille = null; } };
  const images = [], mouvements = [];
  const vue = { innerHeight: 800, matchMedia: () => ({ matches: reduit }), requestAnimationFrame: (f) => { images.push(f); return images.length; }, cancelAnimationFrame() {}, scrollBy() {}, getComputedStyle: () => ({}) };
  const doc = { defaultView: vue, documentElement: { classList: { contains: (c) => calme && c === 'loggia-calme' } }, body: { appendChild() {} }, addEventListener() {}, removeEventListener() {}, getSelection: () => null };
  let cartes = [];
  const rect = (x, y = 0) => ({ left: x, right: x + 100, top: y, bottom: y + 100, width: 100, height: 100 });
  const carte = (id) => { const e = { id, ownerDocument: doc, parentElement: null, classList: { contains: () => false }, getAttribute: () => id, setAttribute() {}, removeAttribute() {},
    getBoundingClientRect: () => rect(cartes.indexOf(e) * 100), closest: () => e, contains: (y) => y === e, setPointerCapture() {}, cloneNode: () => ({ style: {}, remove() {}, getBoundingClientRect: () => rect(230, 40) }),
    animate: (k, o) => mouvements.push([id, k[0].transform, k[0].zIndex, o.duration]) }; return e; };
  cartes = ['a', 'b', 'c'].map(carte);
  const [a] = cartes;
  const ranger = () => { cartes = [cartes[1], cartes[2], cartes[0]]; if (veille) veille(); };
  const boite = { contains: () => true, querySelectorAll: () => cartes };
  const m = monter((p) => ({ type: 'div', props: useRangerLibre(p) }), { onRanger: () => { if (!plusTard) ranger(); } });
  const g = m.arbre.props, ev = (x) => ({ button: 0, buttons: 1, pointerId: 1, pointerType: 'touch', clientX: x, clientY: 50, target: a, currentTarget: boite });
  g.onPointerDown(ev(50)); h.avancer(600); g.onPointerMove(ev(250)); g.onPointerUp({});
  return { mouvements, ranger, images, h, coupee: () => coupee, fin: () => { h.restaurer(); if (avant.MO === undefined) delete globalThis.MutationObserver; else globalThis.MutationObserver = avant.MO; } };
}

test('U39 — au lâcher, la carte posée part du doigt et les autres de leur ancienne place', () => {
  const g = grille();
  try {
    assert.deepEqual(g.mouvements, [['b', 'translate(100px,0px)', 1, 280], ['c', 'translate(100px,0px)', 1, 280], ['a', 'translate(30px,40px)', 2, 280]]);
    assert.equal(g.coupee(), 1, 'la veille s’arrête dès que les cartes sont parties');
  } finally { g.fin(); }
});

test('U39 — un ordre rendu par le serveur, un instant plus tard : chaque carte part de sa place au repos', () => {
  const g = grille({ plusTard: true });
  try {
    assert.deepEqual(g.mouvements, []);
    g.images.forEach(f => f());
    g.ranger();
    assert.deepEqual(g.mouvements.map(x => x.slice(0, 2)), [['b', 'translate(100px,0px)'], ['c', 'translate(100px,0px)'], ['a', 'translate(-200px,0px)']], 'la carte posée était revenue à sa place : elle ne repart pas du doigt');
  } finally { g.fin(); }
  const refus = grille({ plusTard: true });
  try { refus.h.avancer(1600); assert.equal(refus.coupee(), 1, 'refusé, l’ordre ne vient pas : la veille ne reste pas'); refus.ranger(); assert.deepEqual(refus.mouvements, []); } finally { refus.fin(); }
});

test('U39 — « Animations réduites », de l’appareil ou du système : les cartes se rangent sans glisser', () => {
  for (const o of [{ calme: true }, { reduit: true }]) { const g = grille(o); try { assert.deepEqual(g.mouvements, []); } finally { g.fin(); } }
});

// ── U40 : le nom de la couleur suit le doigt ─────────────────────────────────
const lampe = (attributs) => ({ entity_id: 'light.salon', state: 'on', last_changed: new Date().toISOString(), last_updated: new Date().toISOString(),
  attributes: { friendly_name: 'Salon', supported_color_modes: ['color_temp', 'hs'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500, brightness: 200, ...attributs } });
function couleur() {
  const h = horlogeFausse(), d = documentFaux(); h.installer(); d.installer();
  globalThis.document.documentElement = { classList: { contains: () => false } };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null, save: null });
  const appels = [];
  const hass = { states: { 'light.salon': lampe({ color_mode: 'hs', hs_color: [30, 100] }) }, callService: (dom, s, x) => { appels.push(x.hs_color || x.color_temp_kelvin); return Promise.resolve(); }, callWS: () => new Promise(() => {}) };
  const Hote = (p) => Fiche({ id: 'light.salon', vue: F.useVueLumiere(p.hass, 'light.salon'), piece: 'Salon', bascule: F.RmBascule, jauge: F.RmJauge, onFiche() {}, glyphe: null, epingle: null });
  const m = monter(Hote, { hass });
  const mot = m.trouver(e => e.type === 'span' && e.ref && e.props.children === 'Orange')[0];
  assert.ok(mot, 'le nom de la couleur, « Orange », à droite de « Couleur »');
  mot.ref.current = { textContent: 'Orange' };
  const c = m.trouver(e => e.type && e.type.name === 'CurseurPeint' && e.props.label === 'Teinte')[0];
  const j = monter(c.type, c.props);
  const rep = { style: {} };
  const el = { getBoundingClientRect: () => ({ left: 0, width: 360 }), querySelector: () => rep, setPointerCapture() {} };
  return { h, appels, rep, el, j, dit: () => mot.ref.current.textContent, poser: (x) => j.arbre.props.onPointerDown({ currentTarget: el, clientX: x, pointerId: 1, preventDefault() {} }), fin: () => { h.restaurer(); d.restaurer(); } };
}

test('U40 — pendant le geste, le nom de la couleur suit le doigt ; l’ordre ne part qu’au lâcher', () => {
  const f = couleur();
  try {
    f.poser(30); assert.equal(f.dit(), 'Orange');
    f.el.onpointermove({ clientX: 120 }); assert.equal(f.dit(), 'Vert');
    f.el.onpointermove({ clientX: 230 }); assert.equal(f.dit(), 'Bleu');
    assert.deepEqual(f.appels, []);
    f.el.onpointerup(); assert.deepEqual(f.appels, [[230, 100]]); assert.equal(f.dit(), 'Bleu', 'le mot attend la lampe, il ne revient pas en arrière');
    // La lampe n'a jamais répondu : le mot et le repère redisent ce qu'elle est.
    f.h.avancer(5900); assert.equal(f.dit(), 'Bleu');
    f.h.avancer(200); assert.equal(f.dit(), 'Orange'); assert.equal(f.rep.style.left, (30 / 360) * 100 + '%');
  } finally { f.fin(); }
});

test('U40 — repris par la page qui défile, le geste rend le mot de la lampe ; les flèches le font suivre aussi', () => {
  const f = couleur();
  try {
    f.poser(120); assert.equal(f.dit(), 'Vert');
    f.el.onpointercancel(); assert.equal(f.dit(), 'Orange'); assert.deepEqual(f.appels, []);
    for (let i = 0; i < 18; i++) f.j.arbre.props.onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {}, currentTarget: f.el });
    assert.equal(f.dit(), 'Vert'); assert.deepEqual(f.appels, [], 'une flèche tenue n’envoie rien');
    f.j.arbre.props.onKeyUp({ currentTarget: f.el }); assert.equal(f.appels.length, 1);
  } finally { f.fin(); }
});
