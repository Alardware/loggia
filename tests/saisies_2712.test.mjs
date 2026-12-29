// ─────────────────────────────────────────────────
// Une saisie ne se perd pas d'un geste à côté (27/12, ADR 0432) : la question de la
// fiche des scénarios (U25) vaut pour toutes les fiches qui se remplissent, et pour
// les formulaires ouverts sur place (un rappel, un article, un rendez-vous).
//
// Les gestes sont joués par le harnais des crochets (tests/crochets.mjs) : la feuille,
// son registre et l'hôte des alertes sont ceux de la page. Les parcours entiers, au doigt
// et à la souris, ont été joués dans la démonstration.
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
/* Les réglages de l'écran (la barre de gauche, son Échap) ne s'exportent pas : sous `?saisies`, on les lit. */
register('data:text/javascript,' + encodeURIComponent([
  'export async function load(url, ctx, next) {',
  "  if (!url.endsWith('/src/app/hooks.jsx?saisies')) return next(url, ctx);",
  "  const r = await next(url.slice(0, -'?saisies'.length), ctx);",
  "  return { ...r, source: String(r.source) + ';export { useReglagesEcran as reglagesEcran };' };",
  '}',
].join('\n')));
const { BottomSheet, HoteAlertes, Saisie, useSaisie, useLaisser, FERMER_TOUT } = await import('../src/ui.jsx');
const { reglagesEcran } = await import(new URL('../src/app/hooks.jsx?saisies', import.meta.url).href);
const { ViewEntSheet } = await import('../src/views/parametres.jsx');
const { setLoggiaState } = await import('../src/state.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8').replace(/\r\n/g, '\n');
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Une page avec l'hôte des alertes : `questions` reçoit ce que `alerter` lui demande de montrer. */
function page() {
  const h = horlogeFausse(), d = documentFaux(); h.installer(); d.installer();
  const questions = [], ecoutes = new Map();
  const w = globalThis.window;
  w.addEventListener = (t, f) => { if (!ecoutes.has(t)) ecoutes.set(t, new Set()); ecoutes.get(t).add(f); };
  w.removeEventListener = (t, f) => { if (ecoutes.has(t)) ecoutes.get(t).delete(f); };
  w.dispatchEvent = (e) => { if (e.detail && e.detail.action) questions.push(e.detail); [...(ecoutes.get(e.type) || [])].forEach((f) => f(e)); return true; };
  const hote = monter(HoteAlertes);
  return { h, d, w, questions, emettre: (type, ev = {}) => [...(ecoutes.get(type) || [])].forEach((f) => f({ type, stopPropagation() {}, preventDefault() {}, ...ev })), fin: () => { hote.demonter(); h.restaurer(); d.restaurer(); } };
}
/** Un formulaire à un champ : `quitter(partir)` est ce que sa croix appelle. */
function formulaire(v, titre) {
  let quitter = null;
  const m = monter((p) => { quitter = useSaisie(p.v, p.titre); return null; }, { v, titre });
  return { ecrire: (n) => m.proprietes({ v: n }), quitter: (f) => quitter(f), demonter: () => m.demonter() };
}

test('intact, un formulaire part tout de suite ; écrit, il demande ; revenu à son point de départ, il part de nouveau', () => {
  const p = page();
  try {
    const partis = [], f = formulaire(['', '18:00']), partir = () => partis.push(1);
    assert.equal(f.quitter(partir), true); assert.deepEqual([partis.length, p.questions.length], [1, 0]);
    f.ecrire(['Arroser', '18:00']);
    assert.equal(f.quitter(partir), false); assert.equal(partis.length, 1, 'parti sans attendre la réponse');
    const q = p.questions[0];
    assert.deepEqual([q.titre, q.texte, q.action.libelle, q.action.rester], ['Abandonner la saisie ?', 'Ce que vous avez saisi n’est pas enregistré.', 'Abandonner', 'Continuer la saisie']);
    q.action.faire(); assert.equal(partis.length, 2, '« Abandonner » part');
    f.ecrire(['', '18:00']); assert.equal(f.quitter(partir), true); assert.equal(p.questions.length, 1);
    f.demonter();
  } finally { p.fin(); }
});

test('sans l’hôte des alertes (l’écran de secours), une fiche remplie se ferme quand même : on ne reste pas enfermé', () => {
  const f = formulaire(['']); f.ecrire(['x']);
  let parti = 0; assert.equal(f.quitter(() => { parti += 1; }), false); assert.equal(parti, 1); f.demonter();
});

test('un formulaire enregistré ou refermé ne laisse rien derrière lui : ce qui l’a ouvert part sans question', () => {
  const p = page();
  try {
    let laisser = null; monter(() => { laisser = useLaisser(); return null; });
    let parti = 0; const partir = () => { parti += 1; };
    const f = formulaire(['']);
    f.ecrire(['x']); assert.equal(laisser(partir), false, 'ouvrir un autre article effacerait celui-ci'); assert.equal(parti, 0);
    f.demonter(); assert.equal(laisser(partir), true); assert.equal(parti, 1);
  } finally { p.fin(); }
});

/** Une feuille ouverte, avec un formulaire dedans, et ses quatre façons de partir. */
function feuille(p, titre) {
  const fermee = [];
  const m = monter(BottomSheet, { onClose: () => fermee.push(1), children: null });
  let registre = null, croix = null, poignee = null;
  parcourir(m.arbre, (n) => { const v = n.props && n.props.value; if (v instanceof Map) registre = { ctx: n.type._context || n.type, v }; else if (typeof v === 'function') croix = v; if (n.props && n.props.style && n.props.style.cursor === 'grab') poignee = n; });
  const voile = m.arbre, boite = voile.props.children;
  voile.ref.current = { style: {} };
  boite.ref.current = { style: {}, offsetHeight: 400, querySelector: () => ({}), querySelectorAll: () => [], contains: () => false, focus() {} };
  // Le formulaire se rend DANS la feuille : le registre qu'il lit est le sien, pas celui de la page.
  const dedans = (faire) => { const avant = registre.ctx._currentValue; registre.ctx._currentValue = registre.v; try { return faire(); } finally { registre.ctx._currentValue = avant; } };
  const s = dedans(() => monter((x) => Saisie(x), { v: ['Salon'], titre }));
  const cible = { setPointerCapture() {} };
  return { fermee, m, croix, ecrire: (v) => dedans(() => s.proprietes({ v: [v] })),
    voile: () => { const e = { target: 1, currentTarget: 1, stopPropagation() {}, preventDefault() {} }; for (const g of ['onMouseDown', 'onPointerDown', 'onClick']) if (voile.props[g]) voile.props[g](e); },
    poignee: () => { poignee.props.onPointerDown({ clientY: 0, timeStamp: 0, pointerId: 1, currentTarget: cible, preventDefault() {} }); [[65, 200], [130, 400]].forEach(([y, t]) => cible.onpointermove({ clientY: y, timeStamp: t })); cible.onpointerup({ type: 'pointerup', timeStamp: 700 }); return boite.ref.current.style.transform; } };
}

test('la feuille : le voile, la croix et la poignée posent la même question, et ne ferment rien', () => {
  for (const geste of ['voile', 'croix', 'poignee']) {
    let p = page();
    try {
      const f = feuille(p); f[geste](); p.h.avancer(500);
      assert.deepEqual([f.fermee.length, p.questions.length], [1, 0], geste + ' : une fiche qu’on n’a fait qu’ouvrir se ferme sans question');
    } finally { p.fin(); }
    p = page();
    try {
      const f = feuille(p, 'Abandonner les changements ?'); f.ecrire('Salon bis');
      const ou = f[geste](); p.h.avancer(500);
      assert.deepEqual([f.fermee.length, p.questions.length], [0, 1], geste + ' : la saisie se perdait');
      assert.equal(p.questions[0].titre, 'Abandonner les changements ?');
      if (geste === 'poignee') assert.equal(ou, 'translate(-50%, 0)', 'la fiche reste baissée derrière la question');
      p.questions[0].action.faire(); p.h.avancer(500); assert.equal(f.fermee.length, 1, geste + ' : « Abandonner » ferme');
    } finally { p.fin(); }
  }
});

test('le retour à l’accueil d’un écran oublié ferme la feuille sans question', () => {
  const p = page();
  try {
    const f = feuille(p); f.ecrire('Salon bis');
    p.emettre(FERMER_TOUT); p.h.avancer(500);
    assert.deepEqual([f.fermee.length, p.questions.length], [1, 0], 'une question sur un écran mural sans personne devant y resterait');
  } finally { p.fin(); }
});

/* Un champ à remplir appelle une décision : la fiche déclare sa saisie, ou l'on dit ici pourquoi elle ne perd rien. */
const SANS_QUESTION = {
  'src/courses.jsx': 'un article s’ajoute d’une ligne, dans la page ; la fiche d’un article (articletodo.jsx) demande',
  'src/fichecommune.jsx': 'le champ d’heure partagé : c’est la fiche qui le pose qui déclare',
  'src/fichemedia.jsx': 'une phrase à dire ou à écrire sur la TV : elle part ou elle s’oublie',
  'src/cartescustom/cartes.jsx': 'le code d’une alarme ou d’une serrure',
  'src/cartescustom/vue.jsx': 'le nom d’une vue, dans la page',
  'src/chrome/recherche.jsx': 'une recherche',
  'src/edition/briques.jsx': 'une recherche',
  'src/edition/galeriecartes.jsx': 'une recherche',
  'src/views/appareils.jsx': 'le nom de cet écran, gardé à mesure',
  'src/views/assistant.jsx': 'une phrase à dire à l’assistant',
  'src/views/energiereglages.jsx': 'gardé à mesure',
  'src/views/fenetres.jsx': 'gardé à mesure',
  'src/views/nuit.jsx': 'gardé à mesure',
  'src/views/presence.jsx': 'gardé à mesure',
  'src/views/veilles.jsx': 'gardé à mesure',
  'src/views/volets.jsx': 'gardé à mesure',
};
const PAS_DE_TEXTE = ['search', 'range', 'checkbox', 'radio', 'file', 'color'];

test('toute fiche qui a un champ déclare ce qu’elle a de saisi, ou dit pourquoi elle ne perd rien', () => {
  const fichiers = readdirSync(join(RACINE, 'src'), { recursive: true }).map((f) => 'src/' + String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.jsx'));
  const sans = [];
  for (const f of fichiers) {
    const code = sansCommentaires(lire(f));
    const champs = [...code.matchAll(/<(?:input|textarea|ChampSuggere)\b/g)].filter((m) => {
      const suite = code.slice(m.index, m.index + 500), fin = suite.indexOf('/>'), type = /type="([\w-]+)"/.exec(fin < 0 ? suite : suite.slice(0, fin));
      return !(type && PAS_DE_TEXTE.includes(type[1]));
    });
    if (champs.length && !/<Saisie |useSaisie\(/.test(code)) sans.push(f);
  }
  assert.deepEqual(sans.sort(), Object.keys(SANS_QUESTION).sort(), 'un champ de plus : poser `<Saisie v={…} />` dans sa fiche, ou dire ici pourquoi elle ne perd rien');
});

test('un fichier à plusieurs fiches les déclare toutes', () => {
  const compte = (f) => (sansCommentaires(lire(f)).match(/<Saisie /g) || []).length;
  assert.equal(compte('src/views/parametres.jsx'), 4, 'le code admin, un profil, une vue, les entités d’une vue');
  assert.equal(compte('src/ui.jsx'), 1, 'le modèle');
  // Aucune feuille n'a sa question à elle : la même, posée au même endroit.
  for (const f of readdirSync(join(RACINE, 'src'), { recursive: true }).map(String).filter((x) => x.endsWith('.jsx'))) assert.ok(!/<BottomSheet[^>]*\bgarde=/.test(sansCommentaires(lire('src/' + f))), f);
});

// ── Passer d'un article à l'autre ─────────────────────────────────────────────
test('ouvrir un autre article ou un autre rendez-vous repart de SES champs, et demande si le premier était commencé', () => {
  /* Sans clé, React gardait le formulaire en place : titre, date et note du PREMIER, qu'« Enregistrer » écrivait sur le second. */
  for (const f of ['src/courses.jsx', 'src/rappelsrail.jsx']) {
    const c = sansCommentaires(lire(f));
    assert.match(c, /<ArticleTodo key=\{ouvert\.cle\}/, f);
    assert.ok(c.includes('const ouvrir = (t) => (ouvert && ouvert.cle !== t.cle ? quitter(() => setOuvert(t)) : setOuvert(t));'), f);
  }
  const cal = sansCommentaires(lire('src/feuillecalendrier.jsx'));
  assert.ok(cal.includes('<NouvelEvenement key={cleEdition(edition)}'));
  assert.ok(cal.includes('if (cleEdition(e) !== cleEdition(edition)) quitter('), 'le crayon d’un autre rendez-vous');
  for (const f of ['src/articletodo.jsx', 'src/nouveaurappel.jsx', 'src/formevenement.jsx']) assert.ok(lire(f).includes("onClick={() => quitter(onClose)} aria-label={tr('Fermer')}"), f + ' : la croix du formulaire');
});

// ── Entités de cette vue ──────────────────────────────────────────────────────
test('« Entités de cette vue » : dès qu’on y touche, la fiche le dit et ne se laisse plus réécrire', () => {
  const p = page();
  const st = (state) => ({ state, attributes: {}, last_updated: '', last_changed: '' });
  const hass = { states: { 'sensor.a': st('1') }, callWS: () => new Promise(() => {}), config: {} };
  p.d.suivre(() => hass);
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null, save: null });
  try {
    const m = monter(ViewEntSheet, { hass, vue: 'home', view: 'home', onClose: () => {} });
    const declaree = () => { let v = null; const voir = (n) => { if (n.type === Saisie) v = n.props.v; }; const corps = (a) => { let c = null; parcourir(a, (n) => { if (n.type === BottomSheet) c = n.props.children; }); return c; }; const c = corps(m.arbre); parcourir(typeof c === 'function' ? c(() => {}) : c, voir); return v; };
    assert.equal(declaree(), false, 'rien de touché');
  } finally { p.fin(); }
  const c = sansCommentaires(lire('src/views/parametres.jsx'));
  assert.ok(c.includes('setEnt: (f) => { setEntTouched(true); setEnt(f); }'), 'un compteur ou une météo choisis ne marquaient rien : une configuration venue d’un autre écran les effaçait pendant la saisie');
});

// ── Échap et la barre de gauche ───────────────────────────────────────────────
test('Échap referme le tiroir du téléphone, et laisse la barre de gauche d’un ordinateur ouverte', () => {
  const jouer = ({ largeur, doigt }) => {
    const p = page();
    p.w.innerWidth = largeur;
    p.w.matchMedia = (q) => ({ matches: doigt && q.includes('coarse'), addEventListener() {}, removeEventListener() {} });
    globalThis.document.documentElement = { classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, style: { setProperty() {}, removeProperty() {} }, dataset: {}, setAttribute() {}, removeAttribute() {} };
    globalThis.localStorage = p.w.localStorage;
    try {
      const rien = () => {}; let r = null;
      const m = monter((x) => { r = reglagesEcran(x); return null; }, { haTheme: '', look: {}, setHaTheme: rien, setLoggiaTheme: rien, setThemeMode: rien, setView: rien, view: 'home' });
      const depart = r.navOpen;
      if (!depart) { r.setNavOpen(true); m.effets(); }
      assert.equal(r.navOpen, true);
      p.emettre('keydown', { key: 'Escape' }); m.effets();
      const apres = r.navOpen; m.demonter();
      return [depart, apres];
    } finally { delete globalThis.localStorage; p.fin(); }
  };
  assert.deepEqual(jouer({ largeur: 1440, doigt: false }), [true, true], 'ordinateur : Échap repliait la barre sans qu’on ait rien ouvert');
  assert.deepEqual(jouer({ largeur: 1180, doigt: true }), [false, false], 'tablette : le tiroir se ferme');
  assert.deepEqual(jouer({ largeur: 390, doigt: true }), [false, false], 'téléphone : le tiroir se ferme');
  assert.deepEqual(jouer({ largeur: 700, doigt: false }), [false, false], 'une fenêtre étroite : le tiroir aussi');
});

test('la question existe dans les sept langues', async () => {
  for (const l of ['en', 'de', 'nl', 'it', 'es', 'pl']) {
    const c = (await import('../src/langues/' + l + '.js')).default;
    for (const cle of ['Abandonner la saisie ?', 'Continuer la saisie', 'Abandonner', 'Ce que vous avez saisi n’est pas enregistré.']) assert.ok(typeof c[cle] === 'string' && c[cle] && c[cle] !== cle, l + ' : ' + cle);
  }
});

test('la démonstration part avec toute sa maison : rien ne se déclare après la dernière publication', () => {
  /* La connexion naît avec une copie des états : ce qui se déclarait ensuite (agendas, listes, assistants) n'y était pas, et l'Accueil
   * de la démo n'avait plus ni Rappels, ni Courses, ni Agenda tant que rien n'avait bougé. */
  const d = lire('src/demo.js');
  const derniere = d.lastIndexOf("\n  states['"), fin = d.indexOf('// ── 3. Le badge', derniere), publie = d.indexOf('\n  el.hass = { ...el.hass, states: { ...states } };\n', derniere);
  assert.ok(derniere > d.indexOf('el.hass = {\n') && publie > derniere && publie < fin);
});
