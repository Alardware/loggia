/* Douze défauts trouvés en relisant les lots avant de les publier (01/01, ADR 0448).
 *
 * Un test par défaut. Le curseur de teinte et le ruban `rgbww` sont joués dans la fiche (tests/fiche_lumiere.test.mjs), le rappel du
 * serveur dans tests/python/test_lotc2_appareils.py ; ici, le reste. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { area, device, entity, state, states, indexOf } from './fixtures.mjs';
import { ctxDe } from './maison_capteurs.mjs';
import { monter } from './crochets.mjs';
import { composant } from './rendu.mjs';
import { MONOLITHE } from './monolithe.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState, CLE_PAS_VOITURES } = await import('../src/state.js');
const L = await import('../src/lumieres.js');
const F = await import('../src/lumieresfiche.js');
const G = await import('../src/groupes.js');
const P = await import('../src/piles.js');
const { tuileAlarme } = await import('../src/attention.js');
const { dAilleurs, policesDe } = await import('../src/polices.js');
const { objetsDeLaMaison } = await import('../src/vues/objets.jsx');
const { ArcDuree } = await import('../src/arcduree.jsx');
const { default: PasVoitures } = await import('../src/views/pasvoitures.jsx');
const { maisonLumieresDemo } = await import('../src/demo.js');
const nomDeCamera = await composant('historique.jsx', 'nomDeCamera');
const etatJournal = await composant('historique.jsx', 'etatJournal');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/* ─── Les lampes ─── */
/* Ce que Home Assistant relit d'une ampoule d'aujourd'hui (la gamme C de sa marque) quand on lui demande chaque couleur du disque :
 * elle ne sait pas faire les couleurs de l'écran, elle éclaire la plus proche des siennes. Calculé avec ses formules publiques. */
const RENDUES = { Rouge: [10.4, 100], Orange: [26.8, 89.4], Jaune: [60.3, 74.9], 'Vert citron': [102.9, 74.1], Vert: [135.8, 100], 'Vert menthe': [147.4, 91.8],
  Turquoise: [180, 77.6], Azur: [219.5, 75.7], Bleu: [255.1, 100], Violet: [269.1, 93.7], Magenta: [300, 83.9], Rose: [335.7, 83.1] };

test('1 — une ampoule qui rend sa propre couleur : la touchée reste cerclée, nommée, et elle est prise', () => {
  const vives = F.pastillesCouleur().filter((p) => p.rang === 2);
  assert.deepEqual(vives.map((p) => p.nom).sort(), Object.keys(RENDUES).sort(), 'les douze couleurs ont changé de nom');
  for (const p of vives) {
    const a = { color_mode: 'xy', hs_color: RENDUES[p.nom] };
    assert.equal(F.nomCouleur(a.hs_color), p.nom);
    assert.deepEqual(F.pastillesCouleur().filter((q) => F.estPastille(q, a)).map((q) => q.nom), [p.nom]);
    assert.equal(L.couleurPrise(L.couleurVoulue([p.h, p.s]), a), true, p.nom + ' : la carte attendrait six secondes');
  }
});

test('1 — une couleur changée ailleurs reste une autre couleur', () => {
  const bleu = L.couleurVoulue([240, 100]);
  for (const h of [0, 30, 120, 180, 210, 275, 300]) assert.equal(L.couleurPrise(bleu, { color_mode: 'xy', hs_color: [h, 100] }), false, h + '°');
  assert.equal(L.couleurPrise(bleu, { color_mode: 'xy', hs_color: [240, 50] }), false, 'un bleu pâle n’est pas le bleu vif demandé');
});

test('2 — le blanc d’un ruban `rgbww` se lit dans la part de ses deux blancs', () => {
  const ruban = (c, plus = {}) => ({ color_mode: 'rgbww', rgbww_color: c, hs_color: [27, 35], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6535, ...plus });
  assert.equal(L.kelvinBlanc(ruban([0, 0, 0, 0, 255])), 2000);
  assert.equal(L.kelvinBlanc(ruban([0, 0, 0, 255, 0])), 6535);
  const neutre = ruban([0, 0, 0, 184, 71]);
  assert.ok(Math.abs(L.kelvinBlanc(neutre) - 4000) < 30, String(L.kelvinBlanc(neutre)));
  assert.equal(L.couleurPrise(L.couleurVoulue(4000), neutre), true);
  assert.equal(F.reglageLumiere(neutre).mode, 'blancs');
  assert.ok(!/orange/i.test(F.reglageLumiere(neutre).phrase), F.reglageLumiere(neutre).phrase);
  // Une vraie couleur, un ruban noir ou muet sur ses voies : rien n'est deviné.
  for (const c of [[255, 0, 0, 0, 0], [10, 0, 0, 100, 100], [0, 0, 0, 0, 0], undefined, [0, 0, 0]]) assert.equal(L.kelvinBlanc(ruban(c)), null, String(c));
});

test('la démo publie la couleur d’un blanc, comme Home Assistant', () => {
  const a = maisonLumieresDemo().states['light.ampoule_chambre'].attributes;
  assert.equal(a.color_mode, 'color_temp');
  assert.ok(Array.isArray(a.hs_color) && a.hs_color[0] > 20 && a.hs_color[0] < 35 && a.hs_color[1] > 50, JSON.stringify(a.hs_color));
});

/* ─── L'arc d'une durée ─── */
test('3 — un second doigt posé pendant qu’on tire ne fige pas la poignée', () => {
  const sur = (place) => { const t = (135 + 270 * place) * Math.PI / 180; return [146 + 122 * Math.cos(t), 146 + 122 * Math.sin(t)]; };
  const choix = [];
  const props = { minutes: 30, fin: 'S’éteint à 22:40', onChoisir: (n) => { choix.push(n); props.minutes = n; m.proprietes({ ...props }); } };
  const m = monter(ArcDuree, props);
  const geste = (nom, place, plus) => {
    const [x, y] = sur(place), ici = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 292, height: 250 }) };
    m.trouver((e) => e.props && e.props.role === 'slider')[0].props[nom]({ clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0,
      currentTarget: ici, target: { closest: () => ({}) }, preventDefault() {}, stopPropagation() {}, ...plus });
    m.rendre();
  };
  const tenue = () => m.arbre.props.className.includes('o-arcduree-tenu'), second = { pointerId: 2, isPrimary: false };
  geste('onPointerDown', 0.25); geste('onPointerMove', 0.5);
  assert.deepEqual([choix.at(-1), tenue()], [60, true]);
  geste('onPointerDown', 0.9, second); geste('onPointerUp', 0.9, second); geste('onClick', 0.9, second);
  assert.deepEqual([choix.at(-1), tenue()], [60, true], 'le second doigt ne change rien');
  geste('onPointerMove', 0.75);
  assert.equal(choix.at(-1), 150, 'le premier tire toujours');
  geste('onPointerUp', 0.75);
  assert.equal(tenue(), false, 'lâchée, elle rejoint son cran');
  // Un geste dont la fin s'est perdue : le suivant repart de zéro.
  geste('onPointerDown', 0.75); geste('onPointerMove', 0.5);
  geste('onPointerDown', 0.5); geste('onPointerUp', 0.5);
  assert.equal(tenue(), false);
});

/* ─── L'Accueil, la sécurité, À propos ─── */
test('4 — tablette : l’heure reste à droite, même quand le ciel donne ses marges au nom', () => {
  const css = lire('src/index.css');
  const nom = css.indexOf('main.o-ciel-la .o-greet-name { padding: 14px 18px; margin: -14px -18px; }'), heure = css.indexOf('main.o-ciel-la .o-greet-heure { margin-left: auto; }');
  assert.ok(nom > 0 && heure > nom, 'à force égale, la dernière règle gagne');
});

test('5 — une caméra qui dit déjà « caméra » ne le dit pas deux fois, dans aucune langue', () => {
  for (const n of ['Caméra du jardin', 'Kamera Einfahrt', 'Cámara jardín', 'Telecamera giardino', 'Kamera garaż', 'Garden camera', 'Webcam', 'Cam 2', 'Cam_allee']) assert.equal(nomDeCamera(n), n);
  for (const n of ['Allée', 'Slaapkamer', 'Camille', 'Camping']) assert.equal(nomDeCamera(n), 'Caméra ' + n);
});

test('6 — l’alarme : un délai d’entrée et un désarmement ne se disent ni « Activation… » ni « Armée »', () => {
  const mot = (s) => etatJournal('alarm_control_panel.essai', s, {});
  assert.deepEqual(['arming', 'pending', 'disarming'].map(mot), ['Activation…', 'Délai d’entrée', 'Désactivation…']);
  assert.deepEqual(['arming', 'pending', 'disarming'].map((s) => tuileAlarme({ state: s }).rgb), Array(3).fill('var(--o-warn-rgb)'));
  // Le menu et la carte aussi : plus d'endroit où `pending` passe pour un armement.
  const c = lire('src/cartescustom/cartes.jsx');
  for (const t of [MONOLITHE, c]) assert.ok(!/'pending'\) \? (\{ t: |\[?\(?cpt)/.test(t));
  assert.ok(MONOLITHE.includes("ast === 'pending' ? { t: tr('Alarme · délai d’entrée')"));
  assert.equal(c.split('motEnChemin(').length - 1, 4, 'la pastille et la carte prennent le même mot');
  for (const l of ['en', 'de', 'nl', 'it', 'es', 'pl']) for (const k of ['Délai d’entrée', 'Désactivation…', 'Alerte dans {n} s', 'Alarme · délai d’entrée', 'Alarme · désactivation…'])
    assert.equal(lire('src/langues/' + l + '.js').split("\n  '" + k + "': ").length - 1, 1, l + ' : ' + k);
});

test('7 — À propos : la police d’un thème de Home Assistant n’est pas dite hébergée par Loggia', () => {
  const faces = [{ family: '"Manrope"' }, { family: 'Newsreader' }];
  assert.equal(dAilleurs(['Manrope', 'Newsreader'], faces), false);
  assert.equal(dAilleurs(['Comic Neue'], faces), true);
  assert.equal(dAilleurs(['Manrope', 'Comic Neue'], faces), true);
  assert.equal(dAilleurs([], faces), false);
  assert.equal(dAilleurs(['Manrope'], []), false, 'sans liste à lire, on ne dit rien de plus');
  assert.deepEqual(policesDe("'Comic Neue', sans-serif", "'Comic Neue', sans-serif").noms, ['Comic Neue']);
  assert.ok(lire('src/views/parametres.jsx').includes("lues.noms.length && !lues.ailleurs ? tr('Auto-hébergée, sans CDN')"));
});

/* ─── Voitures, contacts, piles ─── */
test('8 — « C’est une voiture » ne se montre pas à un compte que le serveur refuserait', () => {
  const fx = { areas: [], floors: [], energyPrefs: null, devices: [device('velo', 'Vélo cargo')], entities: [entity('lock.velo', { device: 'velo' })], states: states(state('lock.velo', 'locked')) };
  const Rang = ({ titre, children }) => createElement('div', null, titre, children);
  const html = (is_admin) => {
    const w = globalThis.window, d = globalThis.document;
    globalThis.window = {}; globalThis.document = { querySelector: () => ({ hass: { states: fx.states, user: { is_admin } } }) };
    setLoggiaState({ index: indexOf(fx), ent: {}, cfg: { [CLE_PAS_VOITURES]: { velo: true } }, resolved: null });
    try { return renderToStaticMarkup(createElement(PasVoitures, { Rang })); } finally { globalThis.window = w; globalThis.document = d; setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
  };
  assert.ok(html(true).includes('C’est une voiture'));
  assert.equal(html(false), '');
});

/** Un porche : une caméra qui répond, le contact de sa porte et sa détection de mouvement ; un thermomètre à pile et son dernier signal. */
function maison({ contact = 'off', mouvement = 'off', temp = '20.4', vu = '2027-01-01T08:00:00+00:00' } = {}) {
  const cap = (id, dev, classe, o = {}) => ({ ...entity(id, { device: dev, ...o }), device_class: classe });
  const s = (id, x, classe, plus = {}) => state(id, x, { friendly_name: id, ...(classe ? { device_class: classe } : {}), ...plus });
  return { areas: [area('porche', 'Porche')], floors: [], energyPrefs: null, devices: [device('cam', 'Caméra porche', 'porche'), device('th', 'Thermomètre', 'porche')],
    entities: [cap('camera.porche', 'cam', null), cap('binary_sensor.porche_porte', 'cam', 'door'), cap('binary_sensor.porche_mouvement', 'cam', 'motion'),
      cap('sensor.porche_temperature', 'th', 'temperature'), cap('sensor.porche_vu', 'th', 'timestamp'), cap('sensor.porche_pile', 'th', 'battery', { category: 'diagnostic' })],
    states: states(s('camera.porche', 'idle'), s('binary_sensor.porche_porte', contact, 'door'), s('binary_sensor.porche_mouvement', mouvement, 'motion'),
      s('sensor.porche_temperature', temp, 'temperature', { unit_of_measurement: '°C' }), s('sensor.porche_vu', vu, 'timestamp'), s('sensor.porche_pile', 'unknown', 'battery', { unit_of_measurement: '%' })) };
}

test('9 — le contact muet porté par une caméra compte parmi les absents ; sa détection coupée, non', () => {
  const fx = maison({ contact: 'unavailable', mouvement: 'unavailable' });
  assert.equal(G.detectionCoupee('binary_sensor.porche_porte', fx.states, ['camera.porche']), false);
  assert.equal(G.detectionCoupee('binary_sensor.porche_mouvement', fx.states, ['camera.porche']), true);
  setLoggiaState({ index: indexOf(fx), ent: {}, cfg: { loggia_rooms: [{ room: 'Porche' }] }, resolved: null });
  try {
    const objets = objetsDeLaMaison({ states: fx.states }, [], new Set()), muets = (g) => objets.find((o) => o.cle === 'groupe:' + g).muetsMembres;
    assert.deepEqual([muets('ouvertures'), muets('presence')], [1, 0]);
  } finally { setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null }); }
});

test('10 — « dernier signal » ne prouve pas qu’un appareil répond ; une mesure, si', () => {
  const pile = (v) => { const fx = maison(v); return P.pilesDeLaMaison(fx.states, ctxDe(fx, ['Porche'])).find((x) => x.id === 'sensor.porche_pile'); };
  assert.deepEqual([pile({}).muette, pile({}).sansNiveau], [false, true], 'il donne sa température');
  assert.equal(pile({ temp: 'unavailable' }).muette, true, 'il ne lui reste que l’heure de son dernier signal');
});
