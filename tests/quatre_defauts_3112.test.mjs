// ─────────────────────────────────────────────────
// Quatre petits défauts du 31/12 (ADR 0447).
//
//  1. L'Accueil au lever du soleil : le blanc posé sur l'horizon ne se lisait pas, surtout en thème clair. L'alarme et le
//     bouton du moment ont un verre foncé, et l'ombre du nom n'est plus coupée au carré. La brume posée derrière les chiffres est
//     repartie le 01/01 (ADR 0451) : sous la pluie, une barre sombre.
//  2. Le journal de la sécurité écrivait « idle », « disarmed », et le nom d'un flux vidéo à la place de celui de la caméra.
//  3. À propos annonçait « Manrope · Newsreader » quel que soit le thème.
//  4. « Ctrl K » et « Alarme désarmée » (le menu) s'écrivaient trop pâles en clair.
// ─────────────────────────────────────────────────
Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contraste } from '../src/contraste.js';
import { policesDe, premierePolice } from '../src/polices.js';
import { composant } from './rendu.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');
const css = lire('src', 'index.css');
const etatJournal = await composant('historique.jsx', 'etatJournal');
const nomDeCamera = await composant('historique.jsx', 'nomDeCamera');

/* ─── 1. L'Accueil au lever du soleil ─── */
const poser = (dessus, part, dessous) => dessous.map((v, i) => part * dessus[i] + (1 - part) * v);
const HORIZON = [242, 206, 170]; // la bande la plus claire du ciel, au lever
const BLANC = [255, 255, 255], NUIT = css.match(/--o-nuit-rgb: (\d+), (\d+), (\d+);/).slice(1).map(Number);
const CLAIR = 'html.loggia-light main.o-ciel-sombre ';

test('1 — en clair, le bouton du moment porte un verre de nuit : son blanc se lit sur l’horizon', () => {
  const m = css.match(/html\.loggia-light main\.o-ciel-sombre \.o-actions-moment > button \{ color: #fff !important; background: rgba\(var\(--o-nuit-rgb\), (\.\d+)\) !important;/);
  assert.ok(m, 'le bouton est retombé sur un blanc transparent');
  assert.ok(contraste(BLANC, poser(BLANC, 0.14, HORIZON)) < 1.6, 'le défaut corrigé : du blanc sur un ciel pâle éclairci');
  assert.ok(contraste(BLANC, poser(NUIT, Number(m[1]), HORIZON)) >= 4.2, 'avant même l’ombre des lettres');
});

// ASSERTIONS MODIFIÉES (01/01, ADR 0451) : plus de brume sous la tuile ; son verre est foncé d'autant.
test('1 — l’alarme garde la teinte de son état, posée sur du foncé', () => {
  const r = css.match(/html\.loggia-light main\.o-ciel-sombre \{ --o-fond-alarme: rgba\(var\(--o-nuit-rgb\), (\.\d+)\); --o-al-part: (\.\d+); \}/);
  assert.ok(r, 'le verre et la teinte du thème clair ont changé de forme');
  const [verre, teinte] = r.slice(1).map(Number);
  assert.ok(teinte >= 0.25, 'plus pâle, la tuile redevient grise : l’état ne se voit plus');
  const fond = poser(NUIT, verre, HORIZON);
  // Un vert, un ambre, un rouge de thème clair, inventés ici ; avant même l'ombre des lettres.
  for (const etat of [[10, 104, 60], [150, 92, 8], [178, 30, 38]]) assert.ok(contraste(BLANC, poser(etat, teinte, fond)) >= 5.5, etat.join(','));
  // Le survol fonce la teinte : sans cette règle, celle du ciel l'emportait et l'effacerait.
  assert.ok(css.includes(CLAIR + '.o-tuile-alarme:is(:hover, :focus-visible) { --o-al-part: .44; }'));
  assert.ok(css.includes(CLAIR + '.o-tuile-alarme { background: linear-gradient(rgba(var(--al-rgb), var(--o-al-part, .16)), rgba(var(--al-rgb), var(--o-al-part, .16))), var(--o-fond-alarme, transparent) !important; }'));
});

// ASSERTION MODIFIÉE (01/01, ADR 0451) : les chiffres ont leur ombre à eux (tests/sans_bande_0101).
test('1 — la même ombre sous les lettres dans les deux thèmes, et jamais coupée autour du nom', () => {
  assert.ok(css.includes(CLAIR + '.o-greet-facts,\n' + CLAIR + '.o-greet-name { text-shadow: var(--o-ombre-ciel); }'), 'le thème clair a de nouveau une ombre plus faible');
  const m = css.match(/main\.o-ciel-la \.o-greet-name \{ padding: (\d+)px (\d+)px; margin: -(\d+)px -(\d+)px; \}/);
  assert.ok(m, 'le nom coupe de nouveau son ombre : un rectangle gris l’entoure');
  assert.ok(m[1] === m[3] && m[2] === m[4], 'la marge doit rendre la place prise, sinon le bandeau bouge');
  const flou = Math.max(...css.match(/--o-ombre-ciel: ([^;]+);/)[1].match(/0 0 (\d+)px/g).map((x) => Number(x.match(/(\d+)px/)[1])));
  assert.ok(Number(m[2]) >= flou, 'l’ombre déborde encore de sa place');
});

test('1 — le matin, le haut du ciel s’éclaire après l’horizon : la date garde son blanc une demi-heure de plus', () => {
  const d = lire('src', 'accueil', 'dashboard.jsx');
  const ligne = d.split('\n').find((l) => l.includes('const cielBas = '));
  assert.ok(ligne, 'la date suit de nouveau l’horizon');
  const bas = (arc, sombre) => new Function('cielSombre', 'arcCiel', ligne.replace('const cielBas =', 'return'))(sombre, arc);
  assert.equal(bas(0.02, true), true); assert.equal(bas(0.06, false), true, 'le matin, juste après la bascule');
  assert.equal(bas(0.2, false), false, 'le jour levé'); assert.equal(bas(0.5, false), false);
  assert.equal(bas(0.95, false), false, 'le soir, le soleil est du côté de la date'); assert.equal(bas(1.1, true), true);
  assert.ok(d.includes("(wxFx && fondPret && cielBas && cielVu ? ' o-ciel-bas' : '')"));
  assert.ok(css.includes('html.loggia-light main.o-ciel-bas .loggia-hdr .o-hdr-date,'));
});

/* ─── 2. Le journal ─── */
test('2 — une caméra se dit en français, plus « idle »', () => {
  assert.equal(etatJournal('camera.allee', 'idle', {}), 'En veille');
  assert.equal(etatJournal('camera.allee', 'recording', {}), 'Enregistrement');
  assert.equal(etatJournal('camera.allee', 'streaming', {}), 'En direct');
  assert.equal(etatJournal('camera.allee', 'unavailable', {}), etatJournal('light.a', 'unavailable', {}), 'muette, comme tout le reste');
});

test('2 — l’alarme prend les mots de sa tuile', () => {
  assert.equal(etatJournal('alarm_control_panel.essai', 'disarmed', {}), 'Désarmée');
  assert.equal(etatJournal('alarm_control_panel.essai', 'armed_away', {}), 'Armée · Absent');
  for (const s of ['armed_home', 'armed_night', 'armed_vacation', 'triggered', 'arming', 'pending']) assert.notEqual(etatJournal('alarm_control_panel.essai', s, {}), s, s);
});

test('2 — un état que Loggia ne connaît pas prend le mot de Home Assistant, et reste tel quel sans lui', () => {
  const h = lire('src', 'historique.jsx');
  assert.ok(h.includes("const motHA = (dom, classe, st) => (classe ? trHA('component.' + dom + '.entity_component.' + classe + '.state.' + st) : null)"));
  assert.equal(etatJournal('lock.essai', 'jammed', {}), 'jammed');
  assert.equal(etatJournal('sensor.essai', '21.5', { 'sensor.essai': { attributes: { unit_of_measurement: '°C' } } }), '21.5 °C', 'une mesure garde son unité');
  // Ce qui avait déjà ses mots les garde.
  assert.equal(etatJournal('lock.essai', 'locked', {}), 'Verrouillée'); assert.equal(etatJournal('cover.essai', 'opening', {}), 'Ouverture…');
});

test('2 — la caméra porte le nom de sa tuile, pas celui d’un de ses flux', () => {
  const h = lire('src', 'historique.jsx'), s = lire('src', 'views', 'securite.jsx');
  assert.ok(h.includes('{(noms && noms[e.entity_id]) || e.name || '), 'le nom donné par la page ne passe plus en premier');
  const corps = s.match(/noms=\{(Object\.fromEntries\(camList[^\n]+)\}\n/);
  assert.ok(corps, 'la page Sécurité ne donne plus le nom de ses caméras');
  // ASSERTION MODIFIÉE (01/01, ADR 0448) : la page passe par `nomDeCamera`, qui reconnaît « caméra » dans les sept langues.
  const noms = new Function('camList', 'nomDeCamera', 'return ' + corps[1])([{ haid: 'camera.a', label: 'Allée' }, { haid: 'camera.b', label: 'Caméra du jardin' }, { haid: 'camera.c', label: '' }, { haid: null, label: 'Sans' }], nomDeCamera);
  assert.deepEqual(noms, { 'camera.a': 'Caméra Allée', 'camera.b': 'Caméra du jardin' });
});

/* ─── 3. Les polices d'À propos ─── */
test('3 — les polices annoncées sont celles du thème affiché', () => {
  assert.deepEqual(policesDe("'Figtree', 'Manrope', sans-serif", "'Figtree', 'Manrope', sans-serif"), { noms: ['Figtree'], appareil: false });
  assert.deepEqual(policesDe("'Manrope', -apple-system, sans-serif", "'Newsreader', serif"), { noms: ['Manrope', 'Newsreader'], appareil: false });
  assert.deepEqual(policesDe("-apple-system,'SF Pro Display',sans-serif", "-apple-system,'SF Pro Display',sans-serif"), { noms: [], appareil: true });
  assert.deepEqual(policesDe('', ''), { noms: [], appareil: false });
  assert.equal(premierePolice('  "Mona Sans" , x'), 'Mona Sans');
});

test('3 — chaque thème : une police hébergée par Loggia, ou celle de l’appareil — jamais un nom que la feuille ignore', () => {
  const hebergees = new Set([...lire('public', 'fonts', 'fonts.css').matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]));
  const piles = [...lire('src', 'theme.js').matchAll(/\b(?:font|serif): "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(piles.length > 20, 'les thèmes ont changé d’écriture');
  for (const p of piles) { const n = premierePolice(p); assert.ok(n === null || hebergees.has(n), 'À propos dirait « Auto-hébergée » pour ' + p); }
  const pa = lire('src', 'views', 'parametres.jsx');
  assert.ok(!pa.includes("'Manrope · Newsreader'"), 'la ligne est de nouveau écrite d’avance');
  assert.equal(pa.split('desc={policesDesc}><span style={texte}>{polices}</span>').length - 1, 2, 'l’ordinateur et le téléphone');
});

/* ─── 4. « Ctrl K » et l'alarme du menu ─── */
test('4 — « Ctrl K » et « Alarme désarmée » ne s’écrivent plus dans une encre pâle', () => {
  assert.match(lire('src', 'chrome', 'entete.jsx'), /className="o-hdr-kbd" style=\{\{ flexShrink: 0, fontSize: 12, fontWeight: 700, color: 'var\(--o-text1\)'/);
  const b = lire('src', 'chrome', 'barrelaterale.jsx');
  assert.ok(b.includes("color: `color-mix(in srgb, ${encreDe(ha ? ha.alarmRgb : 'var(--o-text3-rgb)')} 74%, var(--o-text))`"), 'le mot est retombé sur la teinte seule');
  // Un vert, un ambre de thème clair (inventés) sur leur propre lavis de 16 % : la teinte seule passe sous 4,5, tirée vers l'encre elle tient.
  for (const t of [[24, 128, 78], [160, 98, 10]]) { const lavis = poser(t, 0.16, [238, 239, 243]);
    assert.ok(contraste(t, lavis) < 4.5); assert.ok(contraste(poser(t, 0.74, [24, 28, 40]), lavis) >= 4.5, t.join(',')); }
});

test('les mots neufs sont dans les six catalogues', () => {
  for (const l of ['en', 'de', 'nl', 'it', 'es', 'pl']) { const c = lire('src', 'langues', l + '.js');
    for (const k of ['Enregistrement', 'Celle de l’appareil', 'Rien à télécharger']) assert.equal(c.split("\n  '" + k + "': ").length - 1, 1, l + ' : ' + k); }
});
