// ─────────────────────────────────────────────────
// Les cinq petits restes de l'audit d'usage du 24/12 (29/12, ADR 0441) :
//   1  « Annuler » dit la serrure et la lecture qu'il ne remet pas ;
//   2  « Test sonore » de la sirène demande un second appui ;
//   3  Retour termine l'édition, et sort d'une section des Paramètres ;
//   4  une heure sans compteur qui bouge se paie au tarif de cette heure-là ;
//   5  l'étiquette entre − et + à 11 px, dans les sept langues.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, texteDe, horlogeFausse, documentFaux } from './crochets.mjs';
import { MONOLITHE } from './monolithe.mjs';
import { CHARGEURS } from '../src/langues/index.js';
import { prixParHeure, coutHoraire } from '../src/tarif.js';
import { creerRetour } from '../src/retour.js';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const A = await import('../src/annuler.js');
const R = await import('../src/resteannuler.js');
const L = await import('../src/alarmeannuler.js');
const { setLoggiaState } = await import('../src/state.js');
const { BandeauAnnuler } = await import('../src/chrome/bandeauannuler.jsx');
const { default: SuiteAlarme, DIRE_MS } = await import('../src/chrome/suitealarme.jsx');
const { CvSirene } = await import('../src/cartescustom/cartes.jsx');
const { ValeurEtiquette } = await import('../src/cartes/chauffage.jsx');
const { emPhrase } = await import('../src/cartes/briques.jsx');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const PANNEAU = 'alarm_control_panel.maison', PORTE = 'lock.entree', GARAGE = 'lock.garage', MUSIQUE = 'media_player.salon';
const st = (id, state, attributes = {}) => ({ entity_id: id, state, attributes, last_changed: new Date().toISOString() });
const etats = (o) => Object.fromEntries(Object.entries(o).map(([id, s]) => [id, st(id, s)]));

function maison(o) {
  const appels = [];
  const hass = { states: etats(o), callWS: (msg) => { appels.push(msg); return Promise.resolve({ duree: 3 }); },
    callService: (d, s, data, cible) => { appels.push([d + '.' + s, { ...data, ...cible }]); return Promise.resolve(); } };
  return { hass, appels, poser: (id, state) => { hass.states = { ...hass.states, [id]: { ...hass.states[id], state } }; } };
}
async function dans(m, fn) {
  const h = horlogeFausse(), d = documentFaux({ hass: () => m && m.hass });
  h.installer(); d.installer();
  const vraie = Date.now, avancer = h.avancer;
  let t = vraie();
  Date.now = () => t;
  h.avancer = (ms) => { for (let r = ms; r > 0; r -= 100) { const p = Math.min(100, r); t += p; avancer(p); } };
  const recus = [], ecoutes = new Map();
  globalThis.window.addEventListener = (type, f) => { ecoutes.set(type, f); };
  globalThis.window.removeEventListener = (type) => { ecoutes.delete(type); };
  globalThis.window.dispatchEvent = (e) => { recus.push(e); const f = ecoutes.get(e.type); if (f) f(e); return true; };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
  try { return await fn({ h, d, recus, ecoutes }); } finally { Date.now = vraie; h.restaurer(); d.restaurer(); }
}

// ── 1 · « Annuler » ─────────────────────────────────────────────────────────

test('1 — ce qui ne revient pas : la serrure dans les deux sens, la lecture coupée ou lancée ; une panne ne dit rien', () => {
  const restes = (avant, apres) => R.restesDe(R.avantSansRetour(etats(avant)), etats(apres));
  assert.deepEqual(restes({ [PORTE]: 'unlocked', [MUSIQUE]: 'playing' }, { [PORTE]: 'locked', [MUSIQUE]: 'paused' }), ['verrouillee:1', 'coupee:1']);
  assert.deepEqual(restes({ [PORTE]: 'unlocked' }, { [PORTE]: 'locking' }), ['verrouillee:1'], 'le moteur tourne encore');
  assert.deepEqual(restes({ [PORTE]: 'locked', [GARAGE]: 'locked' }, { [PORTE]: 'unlocked', [GARAGE]: 'open' }), ['deverrouillee:2']);
  assert.deepEqual(restes({ [MUSIQUE]: 'idle' }, { [MUSIQUE]: 'playing' }), ['lancee:1']);
  assert.deepEqual(restes({ [MUSIQUE]: 'playing' }, { [MUSIQUE]: 'buffering' }), [], 'un tampon n’est pas une coupure');
  for (const e of ['unavailable', 'unknown']) {
    assert.deepEqual(restes({ [PORTE]: 'unlocked', [MUSIQUE]: 'playing' }, { [PORTE]: e, [MUSIQUE]: e }), [], e);
    assert.deepEqual(restes({ [PORTE]: e, [MUSIQUE]: e }, { [PORTE]: 'locked', [MUSIQUE]: 'idle' }), [], 'on ne sait pas ce qu’il y avait');
  }
  assert.deepEqual(restes({ [PORTE]: 'jammed' }, { [PORTE]: 'locked' }), []);
  assert.deepEqual(restes({ [PORTE]: 'locked' }, {}), [], 'une entité disparue');
  assert.deepEqual(R.restesDe(null, null), []);
  assert.deepEqual(R.avantSansRetour({ 'light.a': st('light.a', 'on'), [PORTE]: st(PORTE, 'locked') }), { [PORTE]: 'locked' });
});

test('1 — un scénario, une scène, un script le retiennent ; les lumières et les volets, non', () => {
  const m = maison({ [PORTE]: 'unlocked', [MUSIQUE]: 'playing' });
  return dans(m, ({ recus }) => {
    A.annulable('Bonne nuit lancé', () => {}, null, true);
    A.annulable('Lumières éteintes', () => {});
    A.annulable('Mode changé', () => {}, () => {}, true);
    const autres = recus.filter(e => e.type === A.EVENEMENT_ANNULABLE).map(e => e.detail.autres);
    assert.deepEqual(autres, [{ [PORTE]: 'unlocked', [MUSIQUE]: 'playing' }, null, null]);
    for (const [f, geste] of [['src/app/scenarios.jsx', '() => lancerDirect(h, id)'], ['src/appareils/fiches.jsx', '() => call(svc[0], svc[1])'], ['src/cartescustom/cartes.jsx', 'lancer']]) {
      assert.ok(lire(f).includes(geste + ', null, true)'), f);
    }
  });
});

test('1 — après « Annuler », le bandeau passe la main ; sans rien à surveiller, il s’en va', () => dans(maison({}), ({ ecoutes }) => {
  const m = monter(BandeauAnnuler, {});
  const suite = () => m.trouver(e => e.props && e.props.onFin && Array.isArray(e.props.ids))[0];
  const geste = (d) => { ecoutes.get(A.EVENEMENT_ANNULABLE)({ detail: d }); m.rendre(); };
  geste({ texte: 'Bonne nuit lancé', photo: {}, alarmes: [], autres: { [PORTE]: 'unlocked' } });
  m.appuyer(m.trouver(e => e.type === 'button')[0]);
  assert.deepEqual(suite().props.avant, { [PORTE]: 'unlocked' });
  geste({ texte: 'Lumières éteintes', photo: {}, alarmes: [], autres: null });
  m.appuyer(m.trouver(e => e.type === 'button')[0]);
  assert.equal(suite(), undefined);
}));

test('1 — « Annulé · la serrure reste verrouillée · la lecture ne reprend pas », sans bouton, huit secondes ; rien ne part', () => {
  const m = maison({ [PORTE]: 'locked', [MUSIQUE]: 'idle' });
  return dans(m, ({ h }) => {
    const dit = [];
    let fini = 0;
    const s = monter(SuiteAlarme, { ids: [], avant: { [PORTE]: 'unlocked', [MUSIQUE]: 'playing' }, onDire: (t) => dit.push(t), onFin: () => { fini++; } });
    assert.equal(s.texte(), 'Annulé · la serrure reste verrouillée · la lecture ne reprend pas');
    assert.deepEqual(s.trouver(e => e.type === 'button'), []);
    assert.deepEqual(dit, ['Annulé · la serrure reste verrouillée · la lecture ne reprend pas']);
    h.avancer(DIRE_MS - 1000); s.rendre();
    assert.ok(s.texte());
    h.avancer(2000); s.rendre();
    assert.equal(s.arbre, null, 'lue, elle s’en va');
    assert.equal(fini, 0, 'il guette encore une alarme qui s’armerait');
    h.avancer(L.SUIVI_MS); assert.ok(fini >= 1);
    assert.deepEqual(m.appels, [], 'on ne déverrouille pas, on ne relance pas');
    s.demonter();
  });
});

test('1 — avec l’alarme : une seule phrase, et « Désarmer » ; une porte déverrouillée se dit en ambre', () => {
  const m = maison({ [PANNEAU]: 'armed_away', [PORTE]: 'unlocked' });
  return dans(m, ({ h }) => {
    const s = monter(SuiteAlarme, { ids: [PANNEAU], avant: { [PORTE]: 'locked' }, onDire: () => {}, onFin: () => {} });
    assert.equal(s.texte(), 'Annulé · l’alarme reste armée · la serrure reste déverrouilléeDésarmer');
    assert.equal(s.trouver(e => e.type === 'span' && e.props.style && e.props.style.color === 'var(--o-warn)').length, 2);
    h.avancer(DIRE_MS + 2000); s.rendre();
    assert.ok(s.texte().includes('déverrouillée'), 'tant que le bandeau est là, la phrase est entière');
    s.demonter();
  });
});

test('1 — un lecteur qui change de morceau s’arrête un instant : rien ne se dit avant deux lectures pareilles', () => {
  const m = maison({ [MUSIQUE]: 'playing' });
  return dans(m, ({ h }) => {
    const s = monter(SuiteAlarme, { ids: [], avant: { [MUSIQUE]: 'playing' }, onDire: () => {}, onFin: () => {} });
    assert.equal(s.arbre, null);
    m.poser(MUSIQUE, 'idle'); h.avancer(L.PAS_MS); m.poser(MUSIQUE, 'playing'); h.avancer(L.PAS_MS); s.rendre();
    assert.equal(s.arbre, null);
    m.poser(MUSIQUE, 'idle'); h.avancer(2 * L.PAS_MS); s.rendre();
    assert.equal(s.texte(), 'Annulé · la lecture ne reprend pas');
    m.poser(MUSIQUE, 'playing'); h.avancer(2 * L.PAS_MS); s.rendre();
    assert.equal(s.arbre, null, 'relancée à la main : il n’y a plus rien à dire');
    s.demonter();
  });
});

// ── 2 · « Test sonore » ─────────────────────────────────────────────────────

test('2 — le premier appui pose la question sur le bouton, le second fait sonner ; six secondes la défont', () => {
  const m = maison({ 'siren.interieure': 'off' });
  return dans(m, ({ h }) => {
    const c = monter(CvSirene, { id: 'siren.interieure', hass: m.hass });
    const bouton = () => c.trouver(e => e.type === 'button' && texteDe(e).includes('sonore'))[0];
    const annonce = () => texteDe(c.trouver(e => e.props && e.props['aria-live'] === 'polite')[0]);
    c.appuyer(bouton());
    assert.equal(texteDe(bouton()), 'Test sonore (3 s) ?');
    assert.equal(annonce(), 'Test sonore (3 s) ?');
    assert.deepEqual(m.appels, []);
    h.avancer(6100); c.rendre();
    assert.equal(texteDe(bouton()), 'Test sonore (3 s)', 'la question est tombée');
    c.appuyer(bouton()); c.appuyer(bouton());
    assert.deepEqual(m.appels, [{ type: 'loggia/sirene/tester', entity_id: 'siren.interieure' }]);
    c.demonter();
  });
});

// ── 3 · Le bouton Retour ────────────────────────────────────────────────────

test('3 — l’édition et une section des Paramètres sont des couches, comme une fiche', () => {
  assert.ok(MONOLITHE.includes('useCoucheRetour(editMode && peutEditer, () => setEditMode(false));'));
  const par = lire('src/views/parametres.jsx');
  assert.ok(par.includes("const racineTab = avecRail ? 'hub' : 'apparence';"), 'le sommaire sur un écran large, Apparence au téléphone');
  assert.ok(par.includes('useCoucheRetour(tab !== racineTab && tab !== arrivee.current, () => { parRetour.current = true; setTab(arrivee.current); });'));
});

test('3 — une fiche ouverte en rangeant se ferme avant l’édition ; l’édition, avant la page', () => {
  const vu = [];
  const hist = { state: null, pile: [], pushState(s) { this.pile.push(s); this.state = s; }, replaceState(s) { this.state = s; }, go() {} };
  const ecoutes = {};
  const r = creerRetour({ minuter: () => 0, oublier: () => {} });
  r.demarrer({ history: hist, addEventListener: (t, f) => { ecoutes[t] = f; }, removeEventListener() {} }, { vue: 'accueil', ouvrir: (p) => vu.push('page ' + p.vue) });
  ecoutes.pointerdown();
  const retour = () => { const { rang } = r.lire(); hist.state = { loggia: rang - 1, pages: [] }; ecoutes.popstate({ state: hist.state }); };
  r.changerPage('accueil', 0, 'objets');
  r.poserCouche(() => { vu.push('édition'); });
  r.poserCouche(() => { vu.push('fiche'); });
  retour(); retour(); retour();
  assert.deepEqual(vu, ['fiche', 'édition', 'page accueil']);
});

// ── 4 · Le prix d'une heure sans compteur ───────────────────────────────────

const h = (jour, heure) => new Date(2026, 5, jour, heure).getTime(); // juin 2026 : le 1er est un lundi
/** Au dix-millième : un prix qui sort d'une division n'est pas rond. */
const rond = (x) => Math.round(x * 1e4) / 1e4;
const CREUSES = (n) => n < 6 || (n >= 13 && n < 16);
/** Des journées complètes, sauf les heures de `soleil` où aucun compteur ne bouge. */
function compteurs(jours, { creuses = CREUSES, soleil = () => false } = {}) {
  const hc = {}, hp = {};
  for (const j of jours) for (let n = 0; n < 24; n++) if (!soleil(j, n)) (creuses(n, j) ? hc : hp)[h(j, n)] = 0.3;
  return [{ prix: 0.16, heures: hc }, { prix: 0.21, heures: hp }];
}

test('4 — de 10 h à 17 h au soleil : les creuses de 13 h se paient au prix creux, lu la veille', () => {
  const prix = prixParHeure(compteurs([9, 10], { soleil: (j, n) => j === 10 && n >= 10 && n < 17 }));
  assert.deepEqual([12, 13, 15, 16].map(n => rond(prix(h(10, n)))), [0.21, 0.16, 0.16, 0.21]);
  // Avant : tout au prix de 9 h.
  const lave = [13, 14, 15].map(n => ({ debut: h(10, n), kwh: 1 }));
  assert.ok(Math.abs(coutHoraire(lave, compteurs([9, 10], { soleil: (j, n) => j === 10 && n >= 10 && n < 17 })) - 0.48) < 1e-9);
});

test('4 — un week-end tout en creuses ne se lit pas sur un vendredi : le même jour de la semaine d’abord', () => {
  const weekend = (n, j) => j % 7 === 6 || j % 7 === 0 || CREUSES(n);
  // Le 13 est un samedi ; la batterie l'a couvert de 6 h à 20 h, et rien ne le distingue du vendredi 12 avant 6 h.
  const prix = prixParHeure(compteurs([5, 6, 7, 8, 9, 10, 11, 12, 13], { creuses: weekend, soleil: (j, n) => j === 13 && n >= 6 && n < 20 }));
  assert.equal(rond(prix(h(13, 10))), 0.16, 'comme samedi dernier');
  assert.equal(rond(prix(h(12, 10))), 0.21);
});

test('4 — trois tarifs et plus : un jour d’une autre couleur ne sert pas ; sans jour semblable, l’heure d’avant', () => {
  const bleu = { prix: 0.16, heures: {} }, blanc = { prix: 0.19, heures: {} }, blancCreux = { prix: 0.14, heures: {} };
  for (let n = 6; n < 22; n++) bleu.heures[h(9, n)] = 0.3;
  for (let n = 6; n < 10; n++) blanc.heures[h(10, n)] = 0.3;
  const trois = [bleu, blanc, blancCreux];
  assert.equal(rond(prixParHeure(trois)(h(10, 14))), 0.19, 'hier était bleu');
  for (let n = 6; n < 14; n++) blanc.heures[h(8, n)] = 0.3;
  blancCreux.heures[h(8, 14)] = 0.3;
  assert.equal(rond(prixParHeure(trois)(h(10, 14))), 0.14, 'avant-hier était blanc');
});

test('4 — l’heure en cours, pas encore comptée : son tarif, pas celui de l’heure d’avant ; un appel à 13 h 40 aussi', () => {
  const prix = prixParHeure(compteurs([9, 10], { soleil: (j, n) => j === 10 && n >= 13 }));
  assert.equal(rond(prix(h(10, 13))), 0.16);
  const cycle = new Date(2026, 5, 9, 13, 40).getTime(); // `coutCycle` peut demander le prix d'un instant, pas d'un début d'heure
  assert.equal(rond(prix(cycle)), 0.16);
});

test('4 — une seule journée, ou des tranches d’un jour : comme avant', () => {
  const seule = prixParHeure(compteurs([10], { soleil: (j, n) => n >= 10 && n < 17 }));
  assert.equal(rond(seule(h(10, 14))), 0.21, 'rien ne dit l’heure : celle d’avant');
  const jours = prixParHeure([{ prix: 0.16, heures: { [h(1, 0)]: 5 } }, { prix: 0.21, heures: { [h(2, 0)]: 5 } }]);
  assert.equal(rond(jours(h(4, 0))), 0.21);
  // « Qui consomme le plus » donne les compteurs de la période d'avant aussi : sur un jour, la veille.
  assert.ok(lire('src/views/energieclasse.jsx').includes('compteurs[c] = [...lu.prev[c], ...(lu.cur[c] || [])];'));
});

// ── 5 · 11 px entre − et + ──────────────────────────────────────────────────

test('5 — l’étiquette d’une carte étroite tient à 11 px dans les sept langues, dès 360 px d’écran', async () => {
  const src = lire('src/cartes/chauffage.jsx');
  for (const mot of ['Planning', 'Manuel', 'Consigne']) assert.ok(src.includes("trCourt('" + mot + " · court')"), mot);
  const PLACE = 52; // 142 px de contenu à 390 px, 127 à 360 : 44 et 36,5 px de bouton, 2 px d'air (petits_defauts_2612.test.mjs)
  const fautes = [];
  for (const mot of ['Planning', 'Manuel', 'Consigne', 'Mode']) if (emPhrase(mot) * 11 > PLACE) fautes.push('fr ' + mot);
  for (const [code, charger] of Object.entries(CHARGEURS)) {
    const cat = (await charger()).default;
    for (const mot of ['Planning', 'Manuel', 'Consigne', 'Mode']) {
      const dit = cat[mot + ' · court'] || cat[mot];
      assert.ok(dit, code + ' ' + mot);
      if (emPhrase(dit) * 11 > PLACE) fautes.push(code + ' ' + dit);
    }
  }
  assert.deepEqual(fautes, []);
});

test('5 — la carte large garde le mot entier, l’étroite la forme courte ; pareilles, un seul mot', () => {
  const deux = monter(ValeurEtiquette, { valeur: '20,5°', etiquette: 'Harmonogram', court: 'Plan' });
  const lus = (c) => texteDe(deux.trouver(e => e.props && e.props.className === c)[0]);
  assert.deepEqual([lus('o-seul-large'), lus('o-seul-etroit')], ['Harmonogram', 'Plan']);
  const etiquette = deux.trouver(e => e.props && e.props.className === 'o-gab-etiquette')[0];
  assert.equal(etiquette.props.style['--o-larg'], emPhrase('Plan'), 'la feuille compte la forme affichée');
  const un = monter(ValeurEtiquette, { valeur: '20,5°', etiquette: 'Planning' });
  assert.equal(un.trouver(e => e.props && /o-seul/.test(e.props.className || '')).length, 0);
});
