/* Ce qui bouge sans fin est joué par la carte graphique (26/12, ADR 0427).
 *
 * Trois signaux tournaient en permanence sur le fil principal, écran allumé : le liseré « ne répond plus », le point d'une
 * ouverture qui attend, et l'icône météo. Les mesures, chaque mouvement seul, sont dans l'ADR 0427. Le dessin et les durées
 * n'ont pas changé.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { composant, rendre } from './rendu.mjs';
import { MARQUE_SIGNAL, HALO_SIGNAL, poserSignal } from '../src/signalpanne.js';
import { ANIMATIONS_SUSPENDUES, PREFIXES_SUSPENDUS, ecouterHorsEcran } from '../src/horsecran.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (p) => readFileSync(racine + p, 'utf8').replace(/\r\n/g, '\n');
const css = lire('src/index.css');

/** Les propriétés que joue une animation nommée. */
function jouees(nom) {
  const m = new RegExp(`@keyframes ${nom} \\{((?:[^{}]*\\{[^{}]*\\})+)\\s*\\}`).exec(css);
  assert.ok(m, `@keyframes ${nom} introuvable`);
  return [...new Set([...m[1].matchAll(/([a-z-]+)\s*:/g)].map(x => x[1]))].sort();
}

/* ══ Le signal « ne répond plus » ══ */

/** De quoi rejouer ce que fait le navigateur, sans navigateur. */
function carte({ classes = ['o-panne'], enfants = 1, l = 200, h = 100, arrondi = 'var(--o-radius,18px)' } = {}) {
  const doc = {
    createElement: (nom) => {
      const props = new Map();
      return {
        nom, className: '', children: [], attrs: {}, props,
        style: { setProperty: (k, v) => props.set(k, v) },
        append(...e) { this.children.push(...e); }, setAttribute(k, v) { this.attrs[k] = v; },
      };
    },
  };
  const el = doc.createElement('div');
  Object.assign(el, { ownerDocument: doc, offsetWidth: l, offsetHeight: h, classList: { contains: (c) => classes.includes(c) } });
  el.style.borderRadius = arrondi;
  for (let i = 0; i < enfants; i++) el.append(doc.createElement('p'));
  Object.defineProperty(el, 'childElementCount', { get: () => el.children.length });
  return el;
}
const calcule = () => ({ borderRadius: '18px', borderTopWidth: '1px' });

test('le signal se pose une fois, en dernier enfant, et se remet à la taille de la carte', () => {
  const el = carte();
  const s = poserSignal(el, calcule);
  assert.equal(s, el.children[el.children.length - 1], 'React ne touche qu’aux siens : le calque passe après');
  assert.equal(s.className, 'o-signal');
  assert.equal(s.attrs['aria-hidden'], 'true', 'un lecteur d’écran lit « Indisponible », pas le décor');
  assert.deepEqual(s.children.map(c => [c.className, c.children.length]), [['o-signal-halo', 1], ['o-signal-tour', 1]]);
  assert.ok(MARQUE_SIGNAL in el.attrs, 'sans la marque, l’ancien dessin jouerait aussi');
  assert.equal(s.props.get('--o-sr'), 'var(--o-radius,18px)', 'l’arrondi écrit, pas sa valeur du moment : il suit un changement de thème');
  assert.equal(s.props.get('--o-sb'), '1px');
  assert.equal(+s.props.get('--o-sx'), (200 + 2 * HALO_SIGNAL) / 200);
  assert.equal(+s.props.get('--o-sy'), (100 + 2 * HALO_SIGNAL) / 100);
  el.offsetHeight = 184;
  assert.equal(poserSignal(el, calcule), s, 'un seul calque');
  assert.equal(el.children.length, 2);
  assert.equal(+s.props.get('--o-sy'), (184 + 2 * HALO_SIGNAL) / 184);
});

test('l’ancien dessin reste là où les calques ne se posent pas', () => {
  for (const [quoi, reglage] of [['pas en panne', { classes: [] }], ['sans enfant', { enfants: 0 }], ['sans taille', { l: 0 }]]) {
    const el = carte(reglage);
    assert.equal(poserSignal(el, calcule), null, quoi);
    assert.ok(!(MARQUE_SIGNAL in el.attrs), quoi);
  }
  assert.match(css, /\n\.o-panne \{[^}]*animation: o-souffle 2\.6s/, 'le dessin de repli a disparu');
  assert.ok(css.includes(`.o-panne[${MARQUE_SIGNAL}]::before { content: none; }`), 'les deux liserés se superposeraient');
  assert.ok(css.includes(':not(.o-panne) > .o-signal { display: none; }'), 'un appareil revenu garderait son liseré rouge');
});

test('c’est l’observateur de l’écran qui le pose, quand la carte est visible', () => {
  let rappel = null, depart = null;
  const doc = { addEventListener: (_, f) => { depart = f; }, removeEventListener() {} };
  ecouterHorsEcran(doc, class { constructor(f) { rappel = f; } observe() {} unobserve() {} disconnect() {} });
  const avant = globalThis.getComputedStyle;
  globalThis.getComputedStyle = calcule;
  try {
    const el = carte();
    Object.assign(el, { isConnected: true, removeAttribute(k) { delete this.attrs[k]; } });
    depart({ target: el, animationName: 'o-souffle' });
    rappel([{ target: el, isIntersecting: false }]);
    assert.equal(el.children.length, 1, 'hors de l’écran, rien à poser');
    rappel([{ target: el, isIntersecting: true }]);
    assert.equal(el.children.length, 2);
  } finally { globalThis.getComputedStyle = avant; }
});

test('le signal et le point d’une ouverture ne bougent que par transform et opacity', () => {
  assert.deepEqual(jouees('o-signal-tour'), ['transform']);
  assert.deepEqual(jouees('o-signal-halo'), ['opacity', 'transform']);
  assert.deepEqual(jouees('o-ouv-pouls'), ['opacity', 'transform']);
  // Mêmes durées et même débord que `o-tour`, `o-souffle` : le signal n'a pas changé de rythme.
  assert.match(css, /animation: o-tour 3\.4s linear infinite;/);
  assert.match(css, /animation: o-signal-tour 3\.4s linear infinite;/);
  assert.match(css, /animation: o-signal-halo 2\.6s ease-in-out infinite;/);
  assert.equal(HALO_SIGNAL, 7);
});

test('hors de l’écran, sous la veille et en animations réduites, ils se taisent', () => {
  assert.ok(ANIMATIONS_SUSPENDUES.includes('o-ouv-pouls'));
  for (const r of ['.o-panne[data-o-hors] > .o-signal { display: none; }', '.loggia-ambient-on .o-signal span { animation-play-state: paused; }',
    'html.loggia-calme .o-signal span { animation: none; }', 'html.loggia-calme .o-ouv-pouls::before { animation: none; }',
    '.loggia-ambient-on .o-ouv-pouls::before { animation-play-state: paused; }']) assert.ok(css.includes(r), r);
});

/* ══ L'icône météo ══ */

const { separer } = await import('../src/wxcouches.jsx');
const D = 'src/assets/wx/';
const FICHIERS = [...readdirSync(racine + D), ...readdirSync(racine + D + 'clair').map(f => 'clair/' + f)].filter(f => f.endsWith('.svg'));
const clair = (image) => decodeURIComponent(image.slice('data:image/svg+xml,'.length));

test('chaque icône météo se sépare en calques, sauf le vent, qui se trace', () => {
  assert.equal(FICHIERS.length, 28);
  for (const f of FICHIERS) {
    const calques = separer(lire(D + f));
    if (f.endsWith('wind.svg')) { assert.equal(calques, null, f + ' : un trait qui se trace ne tient pas dans transform et opacity'); continue; }
    assert.ok(calques, f + ' ne se sépare plus : son mouvement repasserait au fil principal');
    const mouvements = calques.flatMap(c => c.chaine.flatMap(k => k.mouvements));
    assert.equal(mouvements.length, (lire(D + f).match(/<animate/g) || []).length, f + ' : un mouvement perdu');
    for (const m of mouvements) for (const p of m.images.matchAll(/[{;]([a-z-]+):/g)) {
      assert.ok(['transform', 'opacity', 'animation-timing-function'].includes(p[1]), f + ' anime ' + p[1]);
    }
    for (const c of calques) assert.ok(!clair(c.image).includes('<animate') && clair(c.image).startsWith('<svg '), f + ' : un calque bouge encore de lui-même');
  }
});

test('chaque dessin est dans un calque et un seul', () => {
  const formes = (t) => [...t.replace(/<clipPath[\s\S]*?<\/clipPath>/g, '').matchAll(/<(?:path|circle|line|polygon)\b[^>]*?\s(?:d|r|x1|points)="([^"]*)"[^>]*>/g)].length;
  for (const f of FICHIERS) {
    const calques = separer(lire(D + f));
    if (calques) assert.equal(calques.reduce((n, c) => n + formes(clair(c.image)), 0), formes(lire(D + f)), f);
  }
});

test('un mouvement garde ses valeurs, sa durée, son départ et son attente', () => {
  const [nuage, goutte, deuxieme] = separer(lire(D + 'rain.svg'));
  assert.equal(nuage.chaine.length, 0, 'le nuage ne bouge pas : il est dessiné une fois');
  const [chute, fondu] = goutte.chaine[0].mouvements;
  assert.equal(chute.duree, 1, '0,67 s de chute, puis 0,33 s d’attente');
  assert.equal(chute.images, '0%{transform:translate(0%,-11.7188%)}67%{transform:translate(0%,11.7188%)}to{transform:translate(0%,11.7188%)}');
  assert.equal(fondu.images, '0%{opacity:0}16.75%{opacity:1}67%{opacity:0}to{opacity:0}');
  assert.equal(goutte.chaine[0].opacite, 0, 'avant son départ, une goutte ne se voit pas');
  assert.ok(!/ opacity="0"/.test(clair(goutte.image)), 'l’opacité passe au calque : gardée dans l’image, la goutte ne se verrait jamais');
  assert.equal(deuxieme.chaine[0].mouvements[0].retard, .33);
  const rayons = separer(lire(D + 'clear-day.svg'))[1].chaine[0].mouvements[0];
  assert.equal(rayons.origine, '50% 50%', 'le soleil tourne sur son centre');
  assert.equal(rayons.images, '0%{transform:rotate(0deg)}100%{transform:rotate(45deg)}');
});

test('l’horizon reste en place pendant que les rayons tournent', () => {
  for (const f of ['sunrise.svg', 'sunset.svg']) {
    const [disque, rayons, sol] = separer(lire(D + f));
    assert.ok(rayons.masque && !disque.masque && !sol.masque, f);
    assert.match(clair(rayons.masque), /fill="black"/, 'la forme de la découpe est écrite sans remplissage : vide, le masque cacherait tout');
    assert.ok(!clair(rayons.image).includes('clip-path='), f + ' : coupés au repos, les rayons du dessous manqueraient en tournant');
    assert.ok(clair(disque.image).includes('clip-path='), f);
  }
});

test('ce qui ne se comprend pas n’est pas séparé : l’image d’avant reste', () => {
  const svg = (dedans) => `<svg viewBox="0 0 512 512">${dedans}</svg>`;
  const bouge = '<animateTransform attributeName="transform" type="translate" values="0 0; 1 0" dur="1s" repeatCount="indefinite"/>';
  assert.ok(separer(svg(`<path d="M0 0">${bouge}</path>`)));
  assert.equal(separer(svg('<path d="M0 0"/>')), null, 'rien ne bouge');
  assert.equal(separer(svg(`<path d="M0 0" transform="scale(2)">${bouge}</path>`)), null);
  assert.equal(separer(svg(`<text>a</text><path d="M0 0">${bouge}</path>`)), null);
  assert.equal(separer(`<svg viewBox="0 0 512 256"><path d="M0 0">${bouge}</path></svg>`), null);
  assert.equal(separer(svg('<path d="M0 0"><animate attributeName="d" values="a;b" dur="1s" repeatCount="indefinite"/></path>')), null);
});

test('l’icône s’affiche tout de suite, et reste si les calques ne viennent pas', async () => {
  const IcoCalques = await composant('wxcouches.jsx');
  assert.equal(rendre(IcoCalques, { src: 'x.svg', size: 64, nom: 'Pluie', children: 'avant' }), 'avant');
  const wx = lire('src/wxutil.jsx');
  assert.ok(wx.includes("const IcoCalques = lazyRecharge(() => import('./wxcouches.jsx'), { decor: true });"));
  assert.ok(wx.includes('<Suspense fallback={image}><IcoCalques src={src} size={size} nom={nom}>{image}</IcoCalques></Suspense>'));
  // Leur nom les met en pause hors de l'écran et sous la veille.
  assert.ok(PREFIXES_SUSPENDUS.some(p => 'o-ic-wx-1'.startsWith(p)));
  assert.match(lire('src/wxcouches.jsx'), /nom = 'o-ic-wx-' \+/);
});
