// ───────────────────────────────────────────────────────────
// L'ambre qui remplit et l'ambre qui écrit (25/12, ADR 0419) : en thème clair, une jauge n'est plus brune et un texte reste
// foncé ; en sombre, rien ne change. La garde de contraste cale l'ambre vif sur les cartes de chaque thème.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMBRES, vif, encreDe } from '../src/ambrevif.js';
import { AMBRES as JETONS, JETONS_GARDE, SEUILS, garde, lireCouleur, contraste, composer } from '../src/contraste.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const css = lire('src', 'index.css');

test('`vif` : le remplissage d’un ambre, avec l’encre en repli ; le reste passe tel quel', () => {
  assert.equal(vif('var(--o-warn)'), 'var(--o-warn-vif, var(--o-warn))');
  assert.equal(vif('linear-gradient(90deg, var(--o-gold), var(--o-orange))'), 'linear-gradient(90deg, var(--o-gold-vif, var(--o-gold)), var(--o-orange-vif, var(--o-orange)))');
  for (const c of ['var(--o-ok)', 'var(--o-accent)', 'var(--o-warn-lavis)', 'rgba(var(--o-warn-rgb),.2)', '#fff', null, undefined, 3]) assert.equal(vif(c), c);
});

test('`encreDe` : l’encre qui va avec un lavis — l’ambre par son jeton, les autres par leur compagnon', () => {
  for (const a of AMBRES) assert.equal(encreDe('var(--o-' + a + '-rgb)'), 'var(--o-' + a + ')');
  assert.equal(encreDe('var(--o-ok-rgb)'), 'rgb(var(--o-ok-rgb))');
  assert.equal(encreDe('12,34,56'), 'rgb(12,34,56)');
});

/** Les jetons d'un bloc de la feuille. */
const jetons = (bloc) => Object.fromEntries([...bloc.matchAll(/(--o-[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const debut = css.indexOf('--o-warn-vif:#');
const clair = jetons(css.slice(css.lastIndexOf('{', css.lastIndexOf('--o-ok:', debut)), css.indexOf('}', debut)));

test('les six mêmes ambres des deux côtés, et la garde les purge au changement de thème', () => {
  assert.deepEqual(JETONS, AMBRES.map(a => '--o-' + a));
  for (const j of JETONS) assert.ok(JETONS_GARDE.includes(j + '-vif'), j);
});

test('Loggia clair : l’encre se lit, le remplissage se voit, et leur compagnon « r,g,b » est celui du remplissage', () => {
  const page = lireCouleur('#eef2f8').slice(0, 3), carte = [255, 255, 255];
  for (const j of JETONS) {
    const encre = lireCouleur(clair[j]), plein = lireCouleur(clair[j + '-vif']);
    assert.ok(contraste(encre, page) >= SEUILS.wcag, j + ' : l’encre');
    assert.ok(contraste(plein, carte) >= SEUILS.accent && contraste(plein, page) >= 3, j + ' : le remplissage');
    assert.ok(plein[0] - plein[2] > 150, j + ' : un ambre, pas un brun');
    assert.equal(clair[j + '-rgb'], plein.slice(0, 3).join(','), j + ' : les lavis suivent le remplissage');
    // L'encre se lit encore sur le lavis d'un état (« Fenêtre ouverte » sur sa pastille).
    assert.ok(contraste(encre, composer(carte, [...plein.slice(0, 3), .2])) >= SEUILS.wcag, j + ' : l’encre sur son lavis');
  }
});

test('la garde cale l’ambre vif d’un thème clair à 3:1 ; un thème sans ambre garde sa teinte ; en sombre, elle n’en pose pas', () => {
  const base = { '--o-bg': '#d8c9a8', '--o-bggrad': '', '--o-surfA': '#e3d6b8', '--o-surfB': '#dccfae', '--o-text': '#1c160a', '--o-text2': '#4a4028', '--o-text3': '#5a4f35',
    '--o-accent': '#104fca', '--o-accent-soft': '#114cbf', ...Object.fromEntries(JETONS.flatMap(j => [[j, clair[j]], [j + '-rgb', clair[j + '-rgb']], [j + '-vif', clair[j + '-vif']]])) };
  const o = garde((j) => base[j] || '');
  for (const j of JETONS) {
    const plein = lireCouleur(o[j + '-vif'] || base[j + '-vif']);
    for (const f of ['--o-surfA', '--o-surfB', '--o-bg']) assert.ok(contraste(plein, lireCouleur(base[f])) >= 2.99, j + ' sur ' + f);
    assert.equal(o[j + '-rgb'], plein.slice(0, 3).join(','));
  }
  // Un soleil bleu nuit (Saphir) : pas d'ambre à rendre.
  const bleu = garde((j) => ({ ...base, '--o-gold': '#1f3a8a' })[j] || '');
  const g = lireCouleur(bleu['--o-gold-vif']);
  assert.ok(g[2] > g[0], 'il reste bleu');
  const sombre = garde((j) => ({ '--o-bg': '#0b101b', '--o-surfA': '#161d2a', '--o-surfB': '#101622', '--o-text': '#eaf0fb', '--o-text2': '#97a3bc', '--o-text3': '#818ea9', '--o-accent': '#4f8cff', '--o-accent-soft': '#6ea8ff', '--o-warn': '#eeb154', '--o-gold': '#ffd166' })[j] || '');
  assert.ok(!Object.keys(sombre).some(j => /-vif$/.test(j)), 'en sombre, `vif` retombe sur l’encre');
});

test('un îlot sombre dans un thème clair (caméra, veille) n’a pas d’ambre vif', () => {
  const ilot = css.slice(css.indexOf('\n.o-sombre {'), css.indexOf('}', css.indexOf('\n.o-sombre {')));
  for (const j of JETONS) assert.ok(ilot.includes(j + '-vif:initial'), j);
});

/* ─── Les sources : la règle tient dans le code ─── */

const fichiers = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'langues' || f === 'assets' ? [] : fichiers(p)) : /\.jsx?$/.test(f) && f !== 'demo.js' ? [p] : []; });
const A = AMBRES.join('|');

test('aucun ambre d’encre ne remplit, aucun ambre vif n’écrit', () => {
  const pleins = [], ecrits = [];
  for (const p of fichiers(join(RACINE, 'src'))) {
    lire(relative(RACINE, p)).split('\n').forEach((l, i) => {
      const ou = relative(RACINE, p).replace(/\\/g, '/') + ':' + (i + 1);
      // Une étiquette pleine à l'écriture blanche garde l'encre foncée : c'est elle qui rend le blanc lisible.
      // Le tronc du petit sapin est brun, et c'est voulu.
      if (/sapin\.jsx/.test(ou) && /<rect /.test(l)) return;
      if (new RegExp("(background|backgroundColor|fill|stroke|stopColor)(: *|=)[\"']var\\(--o-(" + A + ")\\)[\"']").test(l) && !/color: *'#fff'/.test(l)) pleins.push(ou);
      if (new RegExp("(^|[^a-zA-Z])color: *'rgb\\(var\\(--o-(" + A + ")-rgb\\)\\)'").test(l) || /(^|[^a-zA-Z])color: *vif\(/.test(l)) ecrits.push(ou);
    });
  }
  assert.deepEqual(pleins, [], 'un remplissage passe par `vif`');
  assert.deepEqual(ecrits, [], 'un texte, une icône passent par l’encre (`encreDe`)');
});
