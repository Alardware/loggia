// ─────────────────────────────────────────────────
// Relecture avant l'envoi (29/12, ADR 0438) : six petits défauts, tous du même genre —
// quelque chose changeait, et ce qui le montrait gardait l'état d'avant. Une fiche visait une
// carte qui avait changé de clé, un bandeau répondait à un geste déjà remplacé, un halo gardait
// la taille d'avant, une icône gardait l'erreur d'un instant, la démo gardait la maison d'avant.
//
// Chaque geste est joué par le harnais des crochets (tests/crochets.mjs), sur le vrai composant.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, parcourir, texteDe, horlogeFausse, documentFaux } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
await import('../src/App.jsx'); // il prête ses composants aux vues chargées à la demande (outilsvues.js)
const { CustomView } = await import('../src/cartescustom/vue.jsx');
const { BandeauAnnuler } = await import('../src/chrome/bandeauannuler.jsx');
const A = await import('../src/annuler.js');
const FicheScenario = (await import('../src/fichescenario.jsx')).default;
const { Saisie, cvKey } = await import('../src/ui.jsx');
const { ecouterHorsEcran } = await import('../src/horsecran.js');
const { HALO_SIGNAL } = await import('../src/signalpanne.js');
const { maisonLumieresDemo } = await import('../src/demo.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const etatVide = () => setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null, save: null });

// ── 1. La fiche d'une carte suit la carte ───────────────────────────────────

/** Une vue personnalisée en édition, qui range ce qu'on lui enregistre, comme la page. */
function vue(ents) {
  etatVide();
  const st = { entity_id: 'light.salon', state: 'off', attributes: { friendly_name: 'Lampe du salon' }, last_changed: new Date().toISOString() };
  const hass = { states: { 'light.salon': st }, callWS: () => new Promise(() => {}), callService: () => Promise.resolve() };
  let cv = { id: 'v1', name: 'Ma vue', ents };
  const m = monter(CustomView, { cv, hass, edit: true, onSave: (n) => { cv = n; } });
  const fiche = () => m.trouver(e => e.props && typeof e.props.onNom === 'function')[0];
  return { m, fiche, ents: () => cv.ents,
    ouvrir: () => m.appuyer(m.trouver(e => e.props && typeof e.props.onEdit === 'function')[0], 'onEdit'),
    /** Un geste de la fiche, puis la page redessinée avec ce qu'elle vient d'enregistrer. */
    geste: (nom, ...args) => { fiche().props[nom](...args); m.proprietes({ cv }); } };
}

for (const [geste, cle, attendu] of [['onTaille', 'h', 2], ['onLargeur', 'w', 2]]) {
  test(`changer la ${geste === 'onTaille' ? 'taille' : 'largeur'} d’une carte dans sa fiche, puis son nom : les deux restent`, () => {
    const v = vue(['light.salon']);
    v.ouvrir();
    assert.equal(cvKey(v.fiche().props.x), cvKey('light.salon'));
    v.geste(geste, v.fiche().props.x);
    assert.equal(v.ents()[0][cle], attendu);
    assert.notEqual(cvKey(v.ents()[0]), cvKey('light.salon'), 'la clé ne change plus : ce test ne dirait plus rien');
    assert.deepEqual(v.fiche().props.x, v.ents()[0], 'la fiche montre encore la carte d’avant');
    v.geste('onNom', v.fiche().props.x, (y) => ({ ...y, nom: 'Lecture' }));
    assert.equal(v.ents().length, 1);
    assert.equal(v.ents()[0].nom, 'Lecture', 'le nom tapé n’est arrivé nulle part');
    assert.equal(v.ents()[0][cle], attendu, 'et le premier réglage reste');
  });
}

test('un bouton de coin change la carte sans ouvrir sa fiche', () => {
  const v = vue(['light.salon']);
  const outils = v.m.trouver(e => e.props && e.props.ed && typeof e.props.ed.basculerCompact === 'function')[0];
  assert.ok(outils, 'les boutons de coin ne sont plus là où ce test les cherche');
  outils.props.ed.basculerCompact(cvKey('light.salon'));
  v.m.rendre();
  assert.equal(v.ents()[0].h, 2);
  assert.equal(v.fiche(), undefined);
});

// ── 2. « Annulé · l'alarme reste armée » ne répond qu'à son geste ────────────

function bandeau(fn) {
  const h = horlogeFausse(), d = documentFaux({ hass: () => null });
  h.installer(); d.installer();
  const ecoutes = new Map();
  globalThis.window.addEventListener = (type, f) => { ecoutes.set(type, f); };
  globalThis.window.removeEventListener = (type) => { ecoutes.delete(type); };
  etatVide();
  try {
    const m = monter(BandeauAnnuler, {});
    return fn({ m, h, geste: (detail) => { ecoutes.get(A.EVENEMENT_ANNULABLE)({ detail }); m.rendre(); },
      annuler: () => m.appuyer(m.trouver(e => e.type === 'button')[0]),
      suite: () => m.trouver(e => e.props && Array.isArray(e.props.ids))[0] });
  } finally { h.restaurer(); d.restaurer(); }
}
const PANNEAU = 'alarm_control_panel.maison';

test('un geste nouveau clôt la suite de l’alarme : elle ne revient pas une fois son bandeau parti', () => bandeau(({ m, h, geste, annuler, suite }) => {
  geste({ texte: 'Je pars lancé', photo: {}, alarmes: [PANNEAU] });
  annuler();
  assert.deepEqual(suite().props.ids, [PANNEAU]);
  geste({ texte: 'Lumières éteintes', photo: {}, alarmes: [] });
  assert.equal(suite(), undefined);
  h.avancer(60000); m.rendre();
  assert.equal(suite(), undefined, '« Annulé · l’alarme reste armée » revient, une minute après, pour un geste oublié');
}));

test('une simple réponse, elle, laisse la suite reprendre : l’alarme est toujours armée', () => bandeau(({ m, h, geste, annuler, suite }) => {
  geste({ texte: 'Je pars lancé', photo: {}, alarmes: [PANNEAU] });
  annuler();
  geste({ texte: 'Fenêtre ouverte : il reprendra à la fermeture', info: true });
  h.avancer(60000); m.rendre();
  assert.deepEqual(suite().props.ids, [PANNEAU]);
}));

test('un geste qui se défait par sa fonction (un nom, le mode du chauffage) ne regarde pas l’alarme', () => {
  const st = { entity_id: PANNEAU, state: 'disarmed', attributes: {} };
  const d = documentFaux({ hass: () => ({ states: { [PANNEAU]: st }, callService: () => Promise.resolve() }) });
  d.installer();
  const recus = [];
  globalThis.window.dispatchEvent = (e) => { recus.push(e.detail); return true; };
  try {
    A.annulable('Nom changé dans toutes les vues', () => {}, () => {});
    A.annulable('Je pars lancé', () => {});
  } finally { d.restaurer(); }
  assert.deepEqual(recus.map(r => r.alarmes), [[], [PANNEAU]]);
});

// ── 3. « Reprendre l'état actuel » est une saisie ───────────────────────────

const BRIQUES = { ChoixIcone: () => null, FicheRangee: () => null, RmBascule: () => null, boutonEdition: () => ({}), BOUTON_PETIT: {} };
async function scenario(props) {
  etatVide();
  const m = monter(FicheScenario, { onEnregistrer: () => Promise.resolve(), onClose: () => {}, briques: BRIQUES, ...props });
  const calme = async () => { await new Promise(r => setImmediate(r)); m.rendre(); };
  await calme();
  const trouver = (pred) => { const out = []; parcourir(m.arbre.props.children(() => {}), (n) => { if (pred(n)) out.push(n); }); return out; };
  return { calme, declaree: () => JSON.stringify(trouver(n => n.type === Saisie)[0].props.v),
    reprendre: async () => { trouver(n => n.type === 'button' && /^Reprendre/.test(texteDe(n)))[0].props.onClick(); await calme(); } };
}
const ALLUMEE = { 'light.salon': { state: 'on' } }, ETEINTE = { 'light.salon': { state: 'off' } };

test('l’état repris sur un scénario déjà gardé se perdrait : la fiche le déclare', async () => {
  const f = await scenario({ scenario: { id: 'soir', nom: 'Soir', icone: 'moon', teinte: 'accent', actions: [], etats: ALLUMEE }, capturer: () => Promise.resolve(ETEINTE) });
  const depart = f.declaree();
  await f.calme();
  assert.equal(f.declaree(), depart, 'rien touché : rien à perdre');
  await f.reprendre();
  assert.notEqual(f.declaree(), depart, 'l’état repris part sans un mot si l’on touche à côté');
});

test('l’état lu tout seul à l’ouverture d’un nouveau scénario n’est pas une saisie', async () => {
  let rendre = null;
  const f = await scenario({ natureInitiale: 'maison', capturer: () => new Promise(r => { rendre = r; }) });
  const depart = f.declaree();
  rendre(ALLUMEE);
  await f.calme();
  assert.equal(f.declaree(), depart, 'ouverte puis refermée aussitôt, la fiche poserait une question pour rien');
});

// ── 4. Le halo d'une carte muette suit sa taille ────────────────────────────

/** Une carte muette, dans un document qui n'existe pas. */
function carteMuette(l, h) {
  const creer = () => {
    const props = new Map(), attrs = {};
    return { className: '', children: [], props, style: { borderRadius: '18px', setProperty: (k, v) => props.set(k, v) },
      append(...e) { this.children.push(...e); }, setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; } };
  };
  const el = creer();
  Object.assign(el, { ownerDocument: { createElement: creer }, isConnected: true, offsetWidth: l, offsetHeight: h, classList: { contains: (c) => c === 'o-panne' } });
  el.append(creer());
  Object.defineProperty(el, 'childElementCount', { get: () => el.children.length });
  return el;
}
/** Un observateur du navigateur, qu'on rappelle à la main. */
const observateur = () => {
  const o = { suivis: new Set(), coupe: false };
  o.Faux = class { constructor(f) { o.rappel = f; } observe(e) { o.suivis.add(e); } unobserve(e) { o.suivis.delete(e); } disconnect() { o.coupe = true; } };
  return o;
};
function pageAvec(el, Mesureur) {
  let depart = null;
  const doc = { addEventListener: (_, f) => { depart = f; }, removeEventListener() {} };
  const io = observateur();
  const lacher = ecouterHorsEcran(doc, io.Faux, Mesureur);
  depart({ target: el, animationName: 'o-souffle' });
  return { lacher, ecran: (dedans) => io.rappel([{ target: el, isIntersecting: dedans }]) };
}
const avecStyle = (fn) => {
  const avant = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ borderRadius: '18px', borderTopWidth: '1px' });
  try { fn(); } finally { globalThis.getComputedStyle = avant; }
};
const echelles = (el) => { const s = el.children.find(c => c.className === 'o-signal'); return [+s.props.get('--o-sx'), +s.props.get('--o-sy')]; };

test('une carte muette qui change de taille à l’écran garde un halo de 7 px', () => avecStyle(() => {
  const el = carteMuette(400, 184), ro = observateur(), p = pageAvec(el, ro.Faux);
  p.ecran(true);
  assert.ok(ro.suivis.has(el));
  el.offsetWidth = 160; // la tablette passe en portrait
  ro.rappel([{ target: el }]);
  assert.deepEqual(echelles(el), [(160 + 2 * HALO_SIGNAL) / 160, (184 + 2 * HALO_SIGNAL) / 184]);
  assert.equal(el.children.length, 2, 'un seul calque');
  p.ecran(false);
  assert.ok(!ro.suivis.has(el), 'hors de l’écran, on ne la mesure plus');
  p.ecran(true);
  p.lacher();
  assert.ok(ro.coupe);
}));

test('sans l’observateur de taille, le signal se pose comme avant', () => avecStyle(() => {
  const el = carteMuette(400, 184), p = pageAvec(el, null);
  p.ecran(true);
  assert.deepEqual(echelles(el), [(400 + 2 * HALO_SIGNAL) / 400, (184 + 2 * HALO_SIGNAL) / 184]);
  p.lacher();
}));

// ── 5. Une icône météo ne garde pas l'erreur d'un instant ───────────────────

test('le serveur refuse une icône météo une fois : la suivante la redemande, et l’obtient', async () => {
  const IcoCalques = (await import('../src/wxcouches.jsx')).default;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g><circle cx="32" cy="32" r="8" fill="#fff"/><animateTransform attributeName="transform" type="rotate" values="0 32 32; 360 32 32" dur="6s" repeatCount="indefinite"/></g></svg>';
  const reponses = [{ ok: false, status: 503, text: async () => '<html>' }, { ok: true, status: 200, text: async () => svg }];
  const avant = globalThis.fetch;
  let demandes = 0;
  globalThis.fetch = async () => reponses[Math.min(demandes++, 1)];
  const d = documentFaux({}); d.installer();
  const jouer = async () => {
    const m = monter(IcoCalques, { src: 'une-icone.svg', size: 64, nom: 'Soleil', children: 'image' });
    for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r));
    m.rendre();
    const vu = m.arbre;
    m.demonter();
    return vu;
  };
  try {
    globalThis.document.createElement ||= () => ({ append() {} });
    globalThis.document.head ||= { append() {} };
    assert.equal(await jouer(), 'image', 'l’image d’avant reste');
    const vu = await jouer();
    assert.equal(demandes, 2, 'l’icône est restée figée jusqu’au rechargement de la page');
    assert.equal(vu.props && vu.props.className, 'o-wx-ico');
  } finally { globalThis.fetch = avant; d.restaurer(); }
});

// ── 6. La démo montre ce qu'un scénario a fait ──────────────────────────────

test('dans la démo, un scénario lancé, arrêté ou fini redonne la maison à l’écran', () => {
  const h = horlogeFausse();
  h.installer();
  try {
    const m = maisonLumieresDemo();
    let vue = { ...m.states }, publications = 0;
    const publier = () => { vue = { ...m.states }; publications++; };
    m.lancerScenario('depart', publier);
    assert.equal(vue['alarm_control_panel.maison'].state, 'armed_away', '« Je pars » ne se voyait pas avant le geste suivant');
    m.arreterScenario('perso_arrosage', publier);
    assert.equal(vue['script.arrosage_jardin'].state, 'off');
    m.lancerScenario('perso_arrosage', publier);
    assert.equal(vue['script.arrosage_jardin'].state, 'on');
    h.avancer(20000);
    assert.equal(vue['script.arrosage_jardin'].state, 'off', 'le script finit seul, l’écran le garde en marche');
    assert.equal(publications, 4);
  } finally { h.restaurer(); }
  const d = lire('src/demo.js');
  for (const f of ['scenariosLancer', 'scenariosArreter']) assert.ok(d.includes(`Promise.resolve(${f}(msg.scenario, states, publier))`), f);
});

// ── Et le chiffre d'un portail ──────────────────────────────────────────────

test('le pourcentage d’un portail se range à côté du dessin ; sur la carte étroite, la ligne d’état suffit', () => {
  assert.ok(lire('src/cartes/volet.jsx').includes("(gestes.placer ? 56 : acces === 'portail' ? 84 : 74)"));
  // Mesuré à 390 px : le chiffre finissait 10 px dans le dessin.
  assert.ok(lire('src/cartes/volet.jsx').includes("className={acces ? 'o-acces-chiffre' : undefined}"));
  assert.match(lire('src/index.css'), /@container \(width < 188px\) \{[^@]*\n  \.o-acces-chiffre \{ display: none; \}/);
});
