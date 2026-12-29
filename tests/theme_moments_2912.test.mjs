// ─────────────────────────────────────────────────────────────────────────────
// Nuit et Jour, Soir et Aube (29/12, ADR 0440) : quatre moments de la journée, deux thèmes.
//
// Ce qui se vérifie ici, le vrai moteur (theme.js) posé sur une page factice :
//  1. les quatre palettes se lisent, textes, états et texte sur l'accent compris ;
//  2. sous Soir, dont l'accent est un sable, l'encre de l'accent est foncée — et redevient blanche avec une couleur choisie ;
//  3. une maison neuve s'ouvre en Nuit et Jour, une maison déjà installée ne change pas, ses nouveaux écrans non plus ;
//  4. les tuiles montrent les vraies couleurs, une seule est cochée, l'en-tête passe d'un moment au suivant.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composant, rendre } from './rendu.mjs';
import { MONOLITHE } from './monolithe.mjs';
import { contraste, composer, lireCouleur, SEUILS } from '../src/contraste.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const CSS = lire('src', 'index.css');

// Une page factice : les styles posés sur la racine, puis les jetons de la feuille, comme `getComputedStyle` les rend.
const feuille = (debut) => { const i = CSS.indexOf(debut); assert.ok(i >= 0, debut); return Object.fromEntries([...CSS.slice(i, CSS.indexOf('\n}', i)).matchAll(/(--o-[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()])); };
const BASE = feuille('\n:root {\n'), CLAIR = feuille('\nhtml.loggia-light {\n');
const poses = new Map(), classes = new Set(), magasin = new Map();
const racine = {
  style: { setProperty: (k, v) => poses.set(k, String(v)), removeProperty: (k) => poses.delete(k) },
  classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); return on; } },
};
const poserGlobal = (nom, value) => Object.defineProperty(globalThis, nom, { value, configurable: true, writable: true });
poserGlobal('document', { documentElement: racine });
poserGlobal('localStorage', { getItem: (k) => (magasin.has(k) ? magasin.get(k) : null), setItem: (k, v) => { magasin.set(k, String(v)); }, removeItem: (k) => { magasin.delete(k); } });
const lu = (k) => poses.get(k) ?? (classes.has('loggia-light') ? CLAIR[k] : undefined) ?? BASE[k] ?? '';
poserGlobal('getComputedStyle', () => ({ getPropertyValue: lu }));

const T = await composant('theme.js', 'applyTheme').then(() => import('../src/theme.js'));
const { LOOK_DEF } = await import('../src/ui.jsx');
const { MOMENTS, momentDe, RouleauMoments } = await import('../src/moments.jsx');
const { TuilesMoments, TuilesThemes, varianteDe } = await import('../src/views/themestuiles.jsx');
const { LOGGIA_BASE } = await import('../src/themes-bleus.js');

const appliquer = (loggiaTheme, mode, look = {}) => { T.applyTheme({ loggiaTheme, mode, haTheme: '', look: { ...LOOK_DEF, ...look } }, null); };
const opaque = (k) => lireCouleur(lu(k)).slice(0, 3);
const NOMS = ['Nuit', 'Soir', 'Aube', 'Jour'];

test('les quatre moments se lisent : textes, états, filets, texte sur l’accent', () => {
  MOMENTS.forEach(([id, mode], n) => {
    appliquer(id, mode);
    const page = opaque('--o-bg'), carte = opaque('--o-surfB');
    for (const fond of [page, carte]) {
      assert.ok(contraste(opaque('--o-text'), fond) >= 7, NOMS[n] + ' : le texte');
      for (const k of ['--o-text2', '--o-text3']) assert.ok(contraste(opaque(k), fond) >= SEUILS.wcag, NOMS[n] + ' : ' + k + ' ' + contraste(opaque(k), fond).toFixed(2));
      for (const k of ['--o-ok', '--o-warn', '--o-bad']) assert.ok(contraste(opaque(k), fond) >= SEUILS.wcag, NOMS[n] + ' : ' + k + ' ' + contraste(opaque(k), fond).toFixed(2));
    }
    // L'anneau d'une tuile choisie : trois pour un, le seuil d'un repère qui n'est pas un texte.
    assert.ok(contraste(opaque('--o-accent'), carte) >= 3, NOMS[n] + ' : l’anneau');
    const encre = lireCouleur(lu('--o-sur-accent') || '#ffffff').slice(0, 3);
    assert.ok(contraste(encre, opaque('--o-accent-fond')) >= SEUILS.surAccent, NOMS[n] + ' : le texte sur l’accent');
    // Des aplats : cartes pleines, aucun dégradé de page, un filet d'un pixel, titres droits en Figtree.
    assert.equal(classes.has('loggia-frosted'), false, NOMS[n] + ' : une carte en verre');
    assert.ok(!/gradient/.test(poses.get('--o-bggrad') || ''), NOMS[n] + ' : un dégradé de page');
    assert.equal(lu('--o-bw'), '1px');
    assert.equal(classes.has('loggia-titres-droits'), true);
    assert.ok(lu('--o-font').startsWith("'Figtree'"));
  });
});

test('Soir écrit en foncé sur son sable ; une couleur choisie dans l’Apparence reprend le blanc ; le thème suivant aussi', () => {
  appliquer('soiraube', 'dark');
  assert.equal(classes.has('loggia-encre-accent'), true);
  assert.equal(lu('--o-sur-accent'), '#151c19');
  assert.ok(contraste([255, 255, 255], opaque('--o-accent-fond')) < 3, 'le blanc y tiendrait : l’encre foncée ne servirait à rien');
  appliquer('soiraube', 'dark', { accent: '#f5a524' });
  assert.equal(classes.has('loggia-encre-accent'), false);
  assert.equal(poses.has('--o-sur-accent') || poses.has('--o-accent-plein'), false);
  assert.ok(contraste([255, 255, 255], opaque('--o-accent-fond')) >= SEUILS.surAccent, 'le fond de la couleur choisie ne porte plus le blanc');
  for (const [id, mode] of [['soiraube', 'light'], ['nuitjour', 'dark'], ['', 'dark'], ['prisme', 'dark']]) {
    appliquer('soiraube', 'dark'); appliquer(id, mode);
    assert.equal(classes.has('loggia-encre-accent'), false, id + ' ' + mode);
    assert.equal(poses.has('--o-sur-accent'), false, id + ' garde l’encre de Soir');
  }
});

test('l’encre de l’accent : la règle ne vaut que sous sa classe, et les textes posés à côté de la pastille la lisent', () => {
  const regles = [...CSS.matchAll(/^(html\.loggia-encre-accent[^{]*)\{([^}]*)\}/gm)];
  // En FOND seulement : la carte active de la galerie a cette couleur en bord, et son texte virait au foncé sur du foncé.
  assert.ok(CSS.includes('html.loggia-encre-accent [style*="background: var(--o-accent-fond)"],\n') && regles.length >= 2);
  assert.ok(!CSS.includes('html.loggia-encre-accent [style*="--o-accent-fond"]'), 'la règle prendrait aussi un bord ou un texte');
  // Aucun autre sélecteur ne porte la règle : sous les autres thèmes, rien ne change.
  for (const l of CSS.split('\n').filter(x => x.includes('--o-sur-accent)') && x.includes('{'))) assert.ok(l.startsWith('html.loggia-encre-accent '), l);
  assert.ok(lire('src', 'fichecommune.jsx').includes("color: actuel === id ? 'var(--o-sur-accent, #fff)'"));
  assert.ok(lire('src', 'feuillecalendrier.jsx').includes("color: cJour ? 'var(--o-sur-accent, #fff)'"));
});

test('une maison neuve s’ouvre en Nuit et Jour ; une maison installée ne change pas, ses nouveaux écrans non plus', () => {
  assert.equal(T.THEME_NEUF, 'nuitjour');
  assert.equal(T.themeDeLaMaison({}), 'nuitjour', 'première ouverture');
  assert.equal(T.themeDeLaMaison(null), 'nuitjour');
  assert.equal(T.themeDeLaMaison({ loggia_onboarded: 1 }), '', 'une maison d’avant : Loggia');
  assert.equal(T.themeDeLaMaison({ loggia_onboarded: 1, loggia_theme_maison: 'nuitjour' }), 'nuitjour', 'le deuxième écran d’une maison neuve');
  assert.equal(T.themeDeLaMaison({ loggia_onboarded: 1, loggia_theme_maison: 'brume' }), '', 'un thème retiré');
  // L'écran : ce qu'il a enregistré l'emporte, Loggia (`''`) compris ; rien d'enregistré n'est pas « Loggia ».
  magasin.clear(); assert.equal(T.themeEnregistre(), null);
  magasin.set('loggia-theme', ''); assert.equal(T.themeEnregistre(), '', 'un écran resté sur Loggia y reste');
  magasin.set('loggia-theme', 'dracula'); assert.equal(T.themeEnregistre(), 'dracula');
  magasin.set('loggia-theme', 'givre'); assert.equal(T.themeEnregistre(), '');
  assert.ok(MONOLITHE.includes("const loggiaTheme = themeEcran != null ? themeEcran : serverOk ? themeDeLaMaison(serverCfg) : '';"));
  assert.ok(MONOLITHE.includes("if (themeEcran != null || serverOk) localStorage.setItem('loggia-theme', loggiaTheme);"), 'un écran qui n’a pas encore lu la maison enregistrerait Loggia');
  assert.ok(MONOLITHE.includes('loggia_onboarded: CONFIG_VERSION, loggia_theme_maison: THEME_NEUF'), 'la maison ne note plus son premier thème');
  // La démo s'ouvre comme une maison neuve.
  assert.ok(lire('src', 'demo.js').includes("loggia_theme_maison: 'nuitjour',"));
});

test('l’en-tête passe d’un moment au suivant ; sous un autre thème, la lune et le soleil', () => {
  assert.deepEqual(MOMENTS, [['nuitjour', 'dark'], ['soiraube', 'dark'], ['soiraube', 'light'], ['nuitjour', 'light']]);
  assert.deepEqual([momentDe('nuitjour', false), momentDe('soiraube', false), momentDe('soiraube', true), momentDe('nuitjour', true), momentDe('', true), momentDe('prisme', false)], [0, 1, 2, 3, -1, -1]);
  const vu = (p) => { const h = rendre(RouleauMoments, p); return [h.match(/translateY\((-?\d+)px\)/)[1], (h.match(/<svg/g) || []).length].join('/'); };
  assert.deepEqual([0, 1, 2, 3].map(moment => vu({ moment, clair: moment > 1 })), ['0/4', '-22/4', '-44/4', '-66/4']);
  assert.deepEqual([vu({ moment: -1, clair: false }), vu({ moment: -1, clair: true })], ['0/2', '-22/2']);
  // `toggle` : le moment suivant pose le thème ET le mode ; ailleurs, la bascule clair / foncé d'avant.
  assert.ok(MONOLITHE.includes('const [id, mode] = MOMENTS[(moment + 1) % MOMENTS.length];\n    setLoggiaTheme(id); setThemeMode(mode);'));
  assert.ok(MONOLITHE.includes("if (moment < 0) { setThemeMode(m => m === 'light' ? 'dark' : 'light'); return; }"));
  assert.ok(MONOLITHE.includes("const moment = haTheme === 'FOLLOW' ? -1 : momentDe(loggiaTheme, lightMode);"));
});

const tuiles = (Comp, p) => [...rendre(() => Comp({ onPick() {}, suivi: false, ...p })).matchAll(/<button[^>]*>.*?<\/button>/g)].map(m => m[0]);
const cochees = (l) => l.map((h, i) => (h.includes('aria-pressed="true"') ? i : -1)).filter(i => i >= 0);

test('les tuiles : quatre moments, une seule cochée, aucune quand on suit Home Assistant', () => {
  const l = tuiles(TuilesMoments, { theme: 'soiraube', clair: true });
  assert.equal(l.length, 4);
  l.forEach((h, i) => assert.ok(h.includes('<span>' + NOMS[i] + '</span>'), NOMS[i]));
  assert.deepEqual(cochees(l), [2]);
  assert.deepEqual(cochees(tuiles(TuilesMoments, { theme: 'nuitjour', clair: false })), [0]);
  assert.deepEqual(cochees(tuiles(TuilesMoments, { theme: 'prisme', clair: false })), []);
  assert.deepEqual(cochees(tuiles(TuilesMoments, { theme: 'nuitjour', clair: false, suivi: true })), []);
  // Le geste rend le thème ET le mode.
  const recu = []; TuilesMoments({ theme: '', clair: false, suivi: false, onPick: (...a) => recu.push(a) }).forEach(e => e.props.onClick());
  assert.deepEqual(recu, MOMENTS);
});

test('chaque tuile porte les vraies couleurs de son thème, jamais deux pastilles pareilles, et son nom se lit', () => {
  const p = lire('src', 'views', 'parametres.jsx');
  const fiches = p.slice(p.indexOf('export const PRESET_META'), p.indexOf('\n];', p.indexOf('export const PRESET_META')));
  const themes = [...fiches.matchAll(/\{ id: '([a-z]*)'/g)].map(m => ({ id: m[1], name: m[1] || 'Loggia' }));
  assert.ok(themes.length >= 17);
  assert.ok(!/\bcols:|#[0-9a-f]{6}/i.test(fiches), 'les fiches recopient de nouveau des couleurs');
  for (const clair of [false, true]) {
    const l = tuiles(TuilesThemes, { themes, theme: '', clair });
    assert.equal(l.length, themes.length);
    assert.deepEqual(cochees(l), [0], 'Loggia seul');
    l.forEach((h, i) => {
      const { id, name } = themes[i], v = varianteDe(id, clair);
      assert.ok(id === '' ? v === LOGGIA_BASE[clair ? 'light' : 'dark'] : v !== LOGGIA_BASE[clair ? 'light' : 'dark'], name + ' : sa palette est introuvable, la tuile montrerait Loggia');
      const pastilles = [...h.matchAll(/class="o-theme-pt" style="background:([^"]+)"/g)].map(m => m[1]);
      assert.equal(new Set(pastilles).size, pastilles.length, name + ' : deux pastilles pareilles');
      assert.ok(pastilles.length >= 3 && pastilles.includes(v.accent), name);
      const fond = lireCouleur(v.bg).slice(0, 3), encre = lireCouleur(h.match(/--t-encre:([^;"]+)/)[1]);
      assert.ok(contraste(composer(fond, encre), fond) >= 4.5, name + (clair ? ' (clair)' : ' (foncé)') + ' : le nom sur sa tuile');
    });
  }
});

test('la tuile de Loggia montre les couleurs de la feuille, pas une copie qui divergerait', () => {
  const norme = (c) => lireCouleur(c).map(x => Math.round(x * 100) / 100);
  for (const [v, f] of [[LOGGIA_BASE.dark, BASE], [LOGGIA_BASE.light, { ...BASE, ...CLAIR }]]) {
    for (const [cle, jeton] of [['bg', '--o-bg'], ['surface', '--o-surfB'], ['text', '--o-text'], ['muted', '--o-text2'], ['border', '--o-bd1'], ['accent', '--o-accent']]) {
      assert.deepEqual(norme(v[cle]), norme(f[jeton]), cle + ' : ' + v[cle] + ' ici, ' + f[jeton] + ' dans index.css');
    }
  }
});

test('l’anneau est une ombre, le focus du clavier garde le sien ; animations réduites, rien ne glisse', () => {
  assert.ok(CSS.includes('.o-theme[aria-pressed="true"] { box-shadow: 0 0 0 4px var(--o-accent); }'));
  assert.ok(!/\.o-theme[^{]*\{[^}]*outline:/.test(CSS), 'l’anneau du choix masquerait celui du clavier');
  assert.ok(CSS.includes('@media (prefers-reduced-motion: reduce) { .o-theme, .o-theme-ok, .o-rouleau > span { transition: none; } .o-theme:hover { transform: none; } }'));
  assert.ok(CSS.includes('html.loggia-calme :is(.o-theme, .o-theme-ok, .o-rouleau > span) { transition: none; }'), '« Animations réduites » de Loggia');
  assert.match(CSS, /\.o-moments \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.ok(CSS.includes('@media (min-width: 621px) { .o-moments { grid-template-columns: repeat(4, minmax(0, 1fr)); } }'), 'sur une tablette, une seule rangée');
});
