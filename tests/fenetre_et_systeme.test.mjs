// ─────────────────────────────────────────────────────────────────────────────
// La fenêtre presque pleine de tous les thèmes en verre, et ce que le système demande (ADR 0400).
//
// Le thème Brume est retiré le 14/12 (« le thème Brume je suis pas fan, enlève-le »), mais sa fenêtre reste : « pour les
// popups, le niveau de transparence c'est mieux avec Brume, applique-le aux autres ». Une fiche ou un menu de l'en-tête prend
// la surface des cartes posée sur le fond du thème, à 90 % en sombre et 92 % en clair, et le voile floute la page à 28 px.
//
// Restent aussi, pour tous les thèmes, deux choses venues de Brume : la description blanche de la carte de thème choisie, et
// les trois demandes du système (contraste renforcé, couleurs forcées, transparence réduite — règle 54 du guide).
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { garde, lireCouleur, composer, contraste, JETONS_GARDE } from '../src/contraste.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const css = lire('src', 'index.css'), par = lire('src', 'views', 'parametres.jsx');
const lecteur = (o) => (j) => o[j] || '';

// Des surfaces de verre (Loggia, sombre et clair) et une surface pleine (un thème opaque).
const VERRE_SOMBRE = { '--o-bg': '#0b101b', '--o-surfA': 'rgba(26,36,54,.62)', '--o-surfB': 'rgba(21,29,44,.62)', '--o-text': '#f4f6fb', '--o-bw': '1px' };
const VERRE_CLAIR = { '--o-bg': '#eef2f8', '--o-surfA': 'rgba(255,255,255,.7)', '--o-surfB': 'rgba(255,255,255,.62)', '--o-text': '#141a26', '--o-bw': '1px' };
const OPAQUE = { '--o-bg': '#282a36', '--o-surfA': '#343746', '--o-surfB': '#2d2f3d', '--o-text': '#f8f8f2', '--o-bw': '1px' };

test('la garde calcule la fenêtre : la surface des cartes posée sur le fond, presque pleine', () => {
  for (const [nom, t, opacite] of [['sombre', VERRE_SOMBRE, 0.9], ['clair', VERRE_CLAIR, 0.92]]) {
    const o = garde(lecteur(t)), f = lireCouleur(o['--o-fond-fenetre']);
    assert.ok(f, nom + ' : pas de fenêtre calculée');
    assert.equal(f[3], opacite, nom + ' : la fenêtre n’a pas l’opacité de Brume');
    const attendu = composer(lireCouleur(t['--o-bg']), lireCouleur(o['--o-surfA'] || t['--o-surfA']));
    assert.ok([0, 1, 2].every(i => Math.abs(f[i] - attendu[i]) <= 1), nom + ' : la fenêtre n’est plus la carte posée sur le fond');
    // Le texte du thème s'y lit au moins aussi bien que sur la carte posée sur le fond.
    assert.ok(contraste(lireCouleur(t['--o-text']), composer(lireCouleur(t['--o-bg']), f)) >= 7, nom + ' : le texte principal sur la fenêtre');
  }
  // Une surface déjà pleine le reste : jamais plus transparente qu'avant.
  assert.equal(garde(lecteur(OPAQUE))['--o-fond-fenetre'], '#343746');
  // La fenêtre d'un thème ne reste pas au thème suivant.
  assert.ok(JETONS_GARDE.includes('--o-fond-fenetre'));
});

test('sous un thème en verre, la fiche, les menus de l’en-tête et le voile prennent la fenêtre de Brume', () => {
  const d = css.indexOf('/* LA FENÊTRE DE TOUS LES THÈMES EN VERRE');
  assert.ok(d > 0, 'la règle de la fenêtre a disparu');
  const bloc = css.slice(d, css.indexOf('/* LES FENÊTRES D\'UN THÈME DE VERRE', d));
  const sel = 'html.loggia-frosted:not([style*="--o-fenetre"]):not(.loggia-verre-leger)';
  assert.ok(bloc.includes(sel + ' .o-sheet:not(.o-sheet-opaque),\n' + sel + ' .loggia-hdr [style*="top: calc(100% + 8px)"][style*="--o-surfA"] {\n  background: var(--o-fond-fenetre, var(--o-surfA)) !important;'));
  assert.ok(bloc.includes('backdrop-filter: blur(var(--o-flou-fiche)) saturate(1.2); }'), 'le flou de la fiche');
  assert.ok(bloc.includes(sel + ' .o-voile { -webkit-backdrop-filter: blur(var(--o-flou-fiche)) saturate(1.2) !important;'), 'le voile floute la page');
  // Avant la règle des thèmes qui déclarent leur fenêtre (Frosted Glass, iOS) : à poids égal, la leur, plus bas, l'emporte.
  assert.ok(d < css.indexOf('html[style*="--o-fenetre"]:not(.loggia-verre-leger) .o-sheet:not(.o-sheet-opaque),'));
  // Rien de cette règle sous un thème opaque : elle ne vise que `loggia-frosted`.
  assert.ok(!/^html(?!\.loggia-frosted)[^{]*\{/m.test(bloc.replace(/\/\*[\s\S]*?\*\//g, '')), 'une fenêtre hors des thèmes en verre');
});

test('« Réduire la transparence » garde le dernier mot sur toutes les fenêtres', () => {
  const i = css.indexOf('@media (prefers-reduced-transparency: reduce)');
  const transp = css.slice(i, css.indexOf('\n}\n', i));
  assert.ok(transp.includes('html.loggia-frosted:not([style*="--o-fenetre"]):not(.loggia-verre-leger) .o-sheet:not(.o-sheet-opaque),\n  html[style*="--o-fenetre"]:not(.loggia-verre-leger) .o-sheet:not(.o-sheet-opaque) { -webkit-backdrop-filter: none !important;'), 'la fiche d’un thème en verre resterait floue');
  assert.ok(transp.includes('html[style*="--o-fenetre"]:not(.loggia-verre-leger) .o-voile { -webkit-backdrop-filter: none !important;'), 'le voile resterait flou');
  // Le bloc vient APRÈS les fenêtres : à poids égal, il l'emporte.
  assert.ok(i > css.indexOf('/* LA FENÊTRE DE TOUS LES THÈMES EN VERRE'));
});

test('la carte de thème choisie écrit sa description en blanc plein (3,76:1 à 82 %)', () => {
  assert.ok(par.includes("color: on ? '#fff' : 'var(--o-text2)'"));
  assert.ok(!par.includes("color: on ? 'rgba(255,255,255,.82)'"));
});

test('les trois demandes du système sont tenues pour tous les thèmes', () => {
  const bloc = (q) => { const i = css.indexOf('@media (' + q + ')'); assert.ok(i >= 0, q + ' manque dans index.css'); return css.slice(i, css.indexOf('\n}\n', i)); };
  // Contraste renforcé : des filets tirés de l'encre du thème, les gris secondaires ramenés au second texte, un focus plus épais.
  const plus = bloc('prefers-contrast: more');
  assert.match(plus, /--o-bd1: color-mix\(in srgb, var\(--o-text\) 46%, transparent\) !important/);
  assert.match(plus, /--o-text3: var\(--o-text1\) !important/);
  assert.match(plus, /:focus-visible \{ outline-width: 3px; \}/);
  // Couleurs forcées : le liseré revient, le choisi et le focus se marquent aux couleurs du système.
  const force = bloc('forced-colors: active');
  assert.match(force, /--o-bw: 1px !important/);
  assert.match(force, /\[aria-pressed="true"\][^{]*\{ outline: 2px solid Highlight;/);
  assert.match(force, /:focus-visible \{ outline: 3px solid CanvasText;/);
  // Transparence réduite : plus aucun flou derrière les cartes, la fiche devient pleine (comme le verre « Léger »).
  const transp = bloc('prefers-reduced-transparency: reduce');
  assert.match(transp, /\[style\*="--o-surfA"\][^{]*\{ -webkit-backdrop-filter: none !important; backdrop-filter: none !important; \}/);
  assert.match(transp, /\.o-sheet:not\(\.o-sheet-opaque\) \{[^}]*backdrop-filter: none !important;[^}]*var\(--o-bg\) !important; \}/);
  // Aucune couleur en dur dans ces blocs, hors mots-clés du système et noir d'un voile.
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(plus + force + transp));
});
