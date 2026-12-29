// ────────────────────────────────────────────────────────────────────────────
// Une attente a la forme de ce qui arrive (rapidité sur appareils lents, 10/12, ADR 0396 ; guide UX, règle 47).
//
// P1a : le squelette de la PAGE, dans index.html, tient la place de l'Accueil pendant que le boot arrive et s'exécute.
// P1b : les vues et le contenu des fiches chargés à la demande ont un repli en formes grises (src/squelettes.jsx), au
// lieu d'un vide. Ni l'un ni l'autre ne montre de texte ou de chiffre (ADR 0394), tous deux se figent sous « réduire
// les animations » et « Animations réduites », et ne restent jamais invisibles quand les animations sont coupées.
// ────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const index = lire('index.html');
const css = lire('src', 'index.css');
const squelettes = lire('src', 'squelettes.jsx');

const sources = (dir, out = []) => {
  for (const nom of readdirSync(dir)) {
    const p = join(dir, nom);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.jsx?$/.test(nom)) out.push(p);
  }
  return out;
};
const SRC = sources(join(RACINE, 'src')).map(p => ({ p: p.slice(RACINE.length + 1).replace(/\\/g, '/'), t: readFileSync(p, 'utf8') }));

// Le bloc du squelette dans la page : de son ouverture à la fin de <body>.
const page = index.slice(index.indexOf('<div class="o-squelette-page"'), index.indexOf('</body>'));
const style = (() => { const i = index.indexOf('.o-squelette-page {'); return index.slice(i, index.indexOf('</style>', i)); })();

test('P1a : le squelette de la page suit #root, qui reste le repère intact du site en ligne', () => {
  assert.ok(index.includes('<div id="root"></div>\n  <div class="o-squelette-page" aria-hidden="true">'),
    'le squelette doit être le frère qui suit #root, sans rien toucher au repère');
  // ASSERTION MODIFIÉE (squelette de la page, 21/12, suite de l'ADR 0396) : il partait au premier dessin dans #root (la barre latérale), et les cartes
  // arrivaient ensuite une à une :
  // Loggia se dessine dessous, invisible, et il part d'un bloc sur `loggia-pret` (premierecran.js).
  assert.ok(!style.includes('#root:not(:empty)'), 'plus de départ au premier dessin');
  assert.ok(style.includes('html.loggia-pret .o-squelette-page { display: none; }'));
  assert.ok(style.includes('html.loggia-squelette:not(.loggia-pret) #root { visibility: hidden; opacity: 0; animation: osp-racine 0s 12s forwards; }'),
    'Loggia se dessine dessous, sans appui possible, et réapparaît seul à 12 s si rien ne le lève');
  assert.ok(style.includes('@keyframes osp-fin { to { visibility: hidden; } }') && style.includes('@keyframes osp-racine { to { visibility: visible; opacity: 1; } }'));
  const premier = lire('src', 'premierecran.js');
  assert.ok(premier.includes("r.classList.add('loggia-pret');"), 'la classe que lit index.html');
  assert.ok(/const PLAFOND_PAGE_MS = (\d+);/.test(premier) && Number(premier.match(/const PLAFOND_PAGE_MS = (\d+);/)[1]) <= 4000,
    'jamais plus de 4 s après le début de la page : pas de retour à l’écran figé');
});

test('P1a : aucun texte ni chiffre dans le squelette de la page', () => {
  // Le texte hors balises et hors scripts, lu caractère par caractère (pas d'expression qui filtre du HTML).
  const bas = page.toLowerCase();
  let texte = '', i = 0;
  while (i < page.length) {
    if (bas.startsWith('<script', i)) {
      const fin = bas.indexOf('</script', i);
      i = fin < 0 ? page.length : bas.indexOf('>', fin) + 1 || page.length;
    } else if (page[i] === '<') {
      const fin = page.indexOf('>', i);
      i = fin < 0 ? page.length : fin + 1;
    } else { texte += page[i]; i++; }
  }
  texte = texte.trim();
  assert.equal(texte, '', 'le squelette ne montre que des formes');
});

test('P1a : il ne se montre que si le script tourne, et jamais invisible quand les animations sont coupées', () => {
  // Sans JavaScript, Loggia ne démarre pas : la classe posée par le script d'amorce l'allume.
  assert.ok(index.includes("document.documentElement.classList.add('loggia-squelette');"));
  assert.match(style, /^\.o-squelette-page \{[^}]*display: none;/, 'caché par défaut');
  assert.ok(style.includes('html.loggia-squelette .o-squelette-page { display: flex; }'));
  // Le délai d'apparition EST l'animation (remplissage `both`) : index.css coupe toutes les animations sous « réduire
  // les animations » ; une opacité de départ à 0 laisserait alors l'écran vide.
  assert.doesNotMatch(style.slice(0, style.indexOf('}')), /opacity:/, 'pas d’opacité de départ');
  // ASSERTION MODIFIÉE (squelette de la page, 21/12, suite de l'ADR 0396) : la garde des 12 s s'ajoute à l'animation.
  assert.ok(style.includes('animation: osp-voir 0s .3s both, osp-pouls 1.4s .3s ease-in-out infinite alternate, osp-fin 0s 12s forwards;'));
  assert.ok(/\* \{ animation: none !important; \}/.test(css), 'la coupure générale du mouvement réduit a changé : revoir le squelette');
  // « Animations réduites » (calme.js) : la même clé que l'application, posée dès la première peinture.
  assert.ok(index.includes("localStorage.getItem('loggia-calme') === '1'") && lire('src', 'calme.js').includes("const CLE_CALME = 'loggia-calme';"));
  // ASSERTION MODIFIÉE (squelette de la page, 21/12, suite de l'ADR 0396) : la garde des 12 s reste quand la pulsation s'arrête.
  assert.ok(style.includes('html.loggia-calme .o-squelette-page { animation: osp-voir 0s .3s both, osp-fin 0s 12s forwards; }'));
  assert.ok(style.includes('@media (prefers-reduced-motion: reduce) { .o-squelette-page { animation: osp-voir 0s .3s both, osp-fin 0s 12s forwards; } }'));
  // La barre du bas coupée n'y est pas dessinée (même clé que hooks.jsx).
  assert.ok(index.includes("localStorage.getItem('loggia-navbar') === '0'") && lire('src', 'app', 'hooks.jsx').includes("localStorage.getItem('loggia-navbar') !== '0'"));
});

test('P1a : chaque format a sa forme, aux seuils de l’application', () => {
  // 820 px : la barre latérale passe en tiroir (index.css) ; `pointer: coarse` : la tablette (ecran.jsx) ;
  // 1 180 et 1 440 px : le rail de l'Accueil et sa largeur (dashboard.jsx).
  const dash = lire('src', 'accueil', 'dashboard.jsx');
  assert.ok(css.includes('@media (max-width: 820px) {'));
  assert.ok(dash.includes('useWide(1180)') && dash.includes('useWide(1440)'));
  for (const m of ['@media (min-width: 821px) {', '@media (min-width: 1180px) {', '@media (min-width: 1440px)', '@media (min-width: 821px) and (pointer: fine) {']) {
    assert.ok(style.includes(m), 'seuil absent : ' + m);
  }
  for (const c of ['osp-cote', 'osp-barre', 'osp-tuiles', 'osp-puces', 'osp-pieces', 'osp-rail', 'osp-nav']) {
    assert.ok(page.includes('class="' + c + '"'), 'forme absente : ' + c);
  }
});

test('P1b : les formes communes ne dépendent de rien et ne disent rien', () => {
  // ASSERTION MODIFIÉE (squelette de la page, 21/12, suite de l'ADR 0396) : « aucun import » devient : squelettes.jsx entre au démarrage et ne tire que
  // React et premierecran.js, qui ne tire rien.
  // ASSERTION MODIFIÉE (28/12, ADR 0434) : `useDessin` y entre, avec les crochets dont il a besoin ; toujours ces deux modules, et eux seuls.
  assert.deepEqual(squelettes.match(/^import .*$/gm), ["import { useEffect, useLayoutEffect, useRef, useState } from 'react';", "import { patienceDessin, tenir } from './premierecran.js';"]);
  assert.doesNotMatch(lire('src', 'premierecran.js'), /^import /m, 'premierecran.js : aucun import');
  assert.doesNotMatch(squelettes, /\btr\(|trN\(/, 'aucun texte');
  for (const nom of ['SqueletteBloc', 'SqueletteFiche', 'SqueletteGrille', 'SqueletteVue']) {
    assert.match(squelettes, new RegExp('export function ' + nom + '\\b'));
  }
  // Aucun texte JSX : entre deux balises, rien d'autre que des expressions ou des blancs.
  const code = squelettes.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /<\/?[A-Za-z][^>]*>\s*[A-Za-zÀ-ÿ0-9][^<{]*</, 'texte en clair');
  assert.equal((squelettes.match(/aria-hidden="true"/g) || []).length, 4, 'chaque forme est muette pour les lecteurs d’écran');
});

test('P1b : le dessin pulse en opacité, après 0,2 s, et se fige avec les animations réduites', () => {
  assert.ok(css.includes('.o-squelette { animation: o-squelette-voir 0s .2s both, o-squelette-pouls 1.4s .2s ease-in-out infinite alternate; }'));
  assert.ok(css.includes('html.loggia-calme .o-squelette { animation: o-squelette-voir 0s .2s both; }'));
  assert.ok(css.includes('@keyframes o-squelette-pouls { from { opacity: 1; } to { opacity: .55; } }'), 'opacité seulement : le compositeur anime seul');
  assert.doesNotMatch(css, /\.o-squelette \{[^}]*opacity:/, 'pas d’opacité de départ');
  assert.ok(css.includes('.o-squelette-forme { background: var(--o-s1); }'), 'la couleur suit le thème');
});

test('P1b : plus aucun repli vide sous une vue ou dans le contenu d’une fiche', () => {
  const vides = [];
  for (const { p, t } of SRC) {
    // Une <div> vide à hauteur fixe ; la barre de la maison (59 px, une rangée) garde la sienne.
    for (const m of t.matchAll(/fallback=\{<div style=\{\{ minHeight: (\d+) \}\} \/>\}/g)) if (m[1] !== '59') vides.push(p + ' : ' + m[0]);
    if (t.includes(`fallback={<div className="loggia-content" style={{ padding: '26px 28px 56px' }} />}`)) vides.push(p + ' : vue vide');
    if (t.includes('fallback={<main className="loggia-main" style={{ flex: 1, minWidth: 0 }} />}')) vides.push(p + ' : main vide');
    if (t.includes('fallback={<div style={{ marginTop: 8, minHeight: 534 }} />}')) vides.push(p + ' : bibliothèque Hue vide');
  }
  assert.deepEqual(vides, []);
  const compte = (nom) => SRC.reduce((n, { t }) => n + (t.match(new RegExp('<' + nom + '[ />]', 'g')) || []).length, 0);
  assert.equal(compte('SqueletteFiche'), 21, 'le contenu de chaque fiche à la demande');
  // ASSERTION MODIFIÉE (27/12, ADR 0433) : 8 devient 9, Objets et Scénarios partagent le repli de `vueDifferee`.
  assert.equal(compte('SqueletteVue'), 9, 'Objets et Scénarios, Énergie, Sécurité, Système, Paramètres, volets, Bibliothèque, vue perso, Nuancier');
  assert.equal(compte('SqueletteBloc'), 2, 'l’historique et le calendrier de l’Énergie');
  assert.ok(lire('src', 'vues', 'simples.jsx').includes('<Suspense fallback={<SqueletteVue forme="liste" />}>'), 'Paramètres : des rangées');
});
