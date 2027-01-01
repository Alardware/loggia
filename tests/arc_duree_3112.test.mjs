/* L'arc d'une durée (31/12, ADR 0445, 0446) : src/arcduree.jsx, et les quatre fiches qui le posent.
 *
 * Ce qui est garanti : de 5 min à 4 h, une heure en haut ; au doigt la poignée se tire et le reste de l'arc attend un appui franc ;
 * la poignée est sous le doigt dès qu'il est sur l'arc, et un geste trop long reste à 4 h ; rien ne part avant « Démarrer » ; un seul
 * curseur au clavier, qui dit sa durée et son heure de fin ; le minuteur parti, l'arc se vide ; rien ne bouge quand les animations sont réduites. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { monter, texteDe } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const A = await import('../src/arcduree.jsx');
const { placeDuree, dureeDePlace, dureeAuClavier, dureeSuivante, placeDuPoint, placeTenue, ArcDuree, ArcReste } = A;
const { AutreDuree, MinuteurEnMarche } = await import('../src/minuteurlibre.jsx');
const { AUTRE_DUREE, finTexte } = await import('../src/minuteurmedia.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/* Un point du dessin, à la place voulue : le cadre fait 292 × 250, le centre est en 146, le rayon 122. */
const sur = (place, rayon = 122) => { const a = (135 + 270 * place) * Math.PI / 180; return [146 + rayon * Math.cos(a), 146 + rayon * Math.sin(a)]; };

/** L'arc monté, avec un cadre à l'écran : les gestes partent d'une place de l'arc. */
function poser(minutes = 25) {
  const choix = [];
  const props = { minutes, fin: 'S’éteint à 22:40', onChoisir: (m) => { choix.push(m); props.minutes = m; m0.proprietes({ ...props }); } };
  const m0 = monter(ArcDuree, props);
  const curseur = () => m0.trouver(e => e.props && e.props.role === 'slider')[0];
  const evt = ([x, y], plus = {}) => ({ clientX: 10 + x, clientY: 20 + y, pointerId: 1, pointerType: 'touch', button: 0, currentTarget: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 292, height: 250 }) }, preventDefault() {}, stopPropagation() {},
    target: { closest: () => (plus.poignee ? {} : null) }, ...plus });
  const geste = (nom, point, plus) => { curseur().props[nom](evt(point, plus)); m0.rendre(); };
  return { m: m0, choix, curseur, geste, evt, tenu: () => m0.arbre.props.className.includes('o-arcduree-tenu') };
}

test('la graduation : une heure en haut, quatre au bout ; tous les crans vont et reviennent', () => {
  assert.deepEqual([placeDuree(30), placeDuree(60), placeDuree(240), placeDuree(900)], [0.25, 0.5, 1, 1], 'au-delà de 4 h : plein');
  const crans = [];
  for (let m = 5; m <= 60; m += 5) crans.push(m);
  for (let m = 75; m <= 240; m += 15) crans.push(m);
  assert.equal(crans.length, 24);
  for (const m of crans) assert.equal(dureeDePlace(placeDuree(m)), m);
  assert.deepEqual([dureeDePlace(0), dureeDePlace(1), dureeDePlace(3)], [AUTRE_DUREE.min, AUTRE_DUREE.max, AUTRE_DUREE.max]);
});

test('au clavier : un cran, une demi-heure, les bornes', () => {
  assert.deepEqual([dureeAuClavier(25, 'ArrowRight'), dureeAuClavier(25, 'ArrowDown'), dureeAuClavier(60, 'ArrowUp'), dureeAuClavier(75, 'ArrowLeft')], [30, 20, 75, 60]);
  assert.deepEqual([dureeAuClavier(65, 'ArrowRight'), dureeAuClavier(65, 'ArrowLeft')], [75, 60], 'entre deux crans, on rejoint le voisin');
  assert.deepEqual([dureeAuClavier(25, 'PageUp'), dureeAuClavier(25, 'PageDown'), dureeAuClavier(25, 'Home'), dureeAuClavier(25, 'End')], [55, 5, 5, 240]);
  assert.deepEqual([dureeAuClavier(240, 'ArrowUp'), dureeAuClavier(5, 'ArrowDown'), dureeAuClavier(25, 'Tab')], [240, 5, null]);
  assert.deepEqual([dureeSuivante(60, 1), dureeSuivante(240, 1), dureeSuivante(5, -1)], [65, 240, 5], '− et + gardent les 5 min');
  const p = poser(25);
  let pris = 0;
  const touche = (key) => { p.curseur().props.onKeyDown({ key, preventDefault() { pris++; }, stopPropagation() {} }); p.m.rendre(); };
  touche('ArrowRight'); touche('Tab');
  assert.deepEqual([p.choix, pris], [[30], 1], 'Tab passe au bouton suivant');
});

test('sous le doigt : la bande et rien d’autre — ni le milieu, ni le dehors', () => {
  assert.ok(Math.abs(placeDuPoint(...sur(0.5)) - 0.5) < 1e-9 && Math.abs(placeDuPoint(...sur(0.25, 110)) - 0.25) < 1e-9);
  assert.equal(placeDuPoint(146, 146), null);
  assert.equal(placeDuPoint(...sur(0.5, 160)), null);
  // ASSERTION MODIFIÉE (31/12, ADR 0446) : le milieu du vide n'est nulle part ; tout contre un bout, c'est ce bout.
  assert.equal(placeDuPoint(146, 268), null, 'le vide du bas');
  assert.deepEqual([placeDuPoint(...sur(1.04)), placeDuPoint(...sur(-0.04))], [1, 0]);
});

// ASSERTION MODIFIÉE (31/12, ADR 0446) : revenue sur l'arc de l'autre côté, la poignée y suit le doigt ; elle restait au bout d'où il venait.
test('la poignée est sous le doigt dès qu’il est sur l’arc ; dans le vide du bas, elle attend au bout d’où il vient', () => {
  assert.equal(placeTenue(1.15, 0.95), 1, 'passé 4 h, on y reste');
  assert.equal(placeTenue(1.2, 0.1), placeDuree(5), 'et de même au départ');
  assert.equal(placeTenue(0.3, 0.98), 0.3, 'revenu de l’autre côté, elle y est');
  assert.equal(placeTenue(1.05, 0.04), 1, 'une largeur de doigt passé 4 h, c’est encore 4 h');
  assert.equal(placeTenue(0.6, 0.55), 0.6);
});

test('en coupant par le milieu : la poignée arrive où le doigt arrive, vite ou lentement', () => {
  const tenue = { poignee: true };
  for (const [de, vers] of [[25, 240], [15, 180], [10, 240], [30, 240], [25, 180], [180, 15], [240, 30], [120, 5]]) {
    for (const releves of [1, 4, 40]) {
      const p = poser(de), A0 = sur(placeDuree(de)), B0 = sur(placeDuree(vers));
      p.geste('onPointerDown', A0, tenue);
      for (let i = 1; i <= releves; i++) p.geste('onPointerMove', [A0[0] + (B0[0] - A0[0]) * i / releves, A0[1] + (B0[1] - A0[1]) * i / releves], tenue);
      p.geste('onPointerUp', B0, tenue);
      assert.equal(p.choix.at(-1), vers, de + ' → ' + vers + ' en ' + releves + ' relevé(s)');
    }
  }
});

test('passé 4 h, un geste trop long reste à 4 h ; prise par son bord du bas, la poignée de 5 min se tire quand même', () => {
  const long = poser(180), tenue = { poignee: true };
  long.geste('onPointerDown', sur(placeDuree(180)), tenue);
  for (const place of [0.9, 1, 1.05, 1.1, 1.17, 1.22]) long.geste('onPointerMove', sur(place), tenue);
  long.geste('onPointerUp', sur(1.22), tenue);
  assert.equal(long.choix.at(-1), 240);
  const bord = poser(5);
  bord.geste('onPointerDown', sur(-0.005), tenue);
  for (const place of [0.05, 0.12, 0.2, 0.3]) bord.geste('onPointerMove', sur(place), tenue);
  bord.geste('onPointerUp', sur(0.3), tenue);
  assert.equal(bord.choix.at(-1), 40, 'l’écart du début se garde');
});

test('au doigt : la poignée se tire ; la bande, elle, attend un appui franc', () => {
  // Un doigt posé sur la bande pour faire défiler la fiche : le navigateur ne rend pas de `click`.
  const d = poser(25);
  d.geste('onPointerDown', sur(0.7)); d.geste('onPointerMove', sur(0.8)); d.geste('onPointerCancel', sur(0.8));
  assert.deepEqual([d.choix, d.tenu()], [[], false]);
  // Un appui franc y va ; au milieu, il ne fait rien.
  d.geste('onPointerDown', sur(0.75)); d.geste('onPointerUp', sur(0.75)); d.geste('onClick', sur(0.75));
  assert.deepEqual(d.choix, [150]);
  d.geste('onClick', [146, 146]); d.geste('onClick', [146, 268]);
  assert.deepEqual(d.choix, [150], 'ni le centre, ni le vide du bas');
  // La poignée se tire, et le `click` qui suit ne compte pas une seconde fois.
  const p = poser(30), tenue = { poignee: true };
  p.geste('onPointerDown', sur(0.25), tenue);
  assert.deepEqual([p.choix, p.tenu()], [[], false], 'la toucher ne change rien');
  p.geste('onPointerMove', sur(0.5), tenue);
  assert.ok(p.tenu(), 'elle suit le doigt, sans transition');
  p.geste('onPointerMove', sur(0.5), { ...tenue, pointerId: 2 });
  p.geste('onPointerUp', sur(0.5), tenue);
  p.geste('onClick', sur(0.9));
  assert.deepEqual([p.choix, p.tenu()], [[60], false]);
});

test('la poignée prise par son bord, ou d’un doigt qui tremble, ne change pas la durée', () => {
  const p = poser(65), tenue = { poignee: true };
  const [x, y] = sur(placeDuree(65));
  p.geste('onPointerDown', [x + 12, y + 3], tenue);
  p.geste('onPointerMove', [x + 14, y + 4], tenue);
  p.geste('onPointerUp', [x + 14, y + 4], tenue);
  assert.deepEqual(p.choix, [], '« 1 h 05 » reste');
});

test('à la souris : on part de n’importe où sur la bande ; le clic droit et le vide n’y touchent pas', () => {
  const s = poser(25), souris = { pointerType: 'mouse' };
  s.geste('onPointerDown', sur(0.75), { ...souris, button: 2 });
  s.geste('onPointerDown', [146, 146], souris); s.geste('onPointerDown', [146, 268], souris);
  assert.deepEqual(s.choix, []);
  s.geste('onPointerDown', sur(0.75), souris); s.geste('onPointerMove', sur(1), souris); s.geste('onPointerMove', [146, 268], souris); s.geste('onPointerUp', [146, 268], souris);
  s.geste('onClick', [146, 268], souris);
  assert.deepEqual([s.choix[0], s.choix.at(-1)], [150, 240]);
});

test('un seul curseur, qui dit la durée et l’heure de fin ; − et + à côté, inertes à leur borne', () => {
  const html = renderToStaticMarkup(createElement(ArcDuree, { minutes: 25, fin: 'S’éteint à 22:40', onChoisir() {} }));
  assert.equal(html.split('role="slider"').length, 2);
  assert.ok(html.includes('aria-valuemin="5" aria-valuemax="240" aria-valuenow="25" aria-valuetext="25 min · S’éteint à 22:40"'), html.slice(0, 500));
  // Un curseur n'a pas d'enfant pour un lecteur d'écran : les deux boutons sont ses voisins.
  const curseur = monter(ArcDuree, { minutes: 5, fin: '', onChoisir() {} });
  const [c] = curseur.trouver(e => e.props && e.props.role === 'slider');
  assert.ok(!JSON.stringify(c.props.children, (k, v) => (k === '_owner' || k === '_store' ? undefined : v)).includes('"button"'));
  const boutons = curseur.trouver(e => e.type === 'button');
  assert.deepEqual(boutons.map(b => [b.props['aria-label'], b.props['aria-disabled']]), [['5 min de moins', true], ['5 min de plus', undefined]]);
  for (const r of ['>15<', '>30<', '>45<', '>1 h<', '>2 h<', '>3 h<', '>4 h<']) assert.ok(html.includes(r), r);
});

test('en polonais, l’heure s’écrit en toutes lettres au centre, et par son symbole sur l’échelle', async () => {
  const { preparerLangue, langue } = await import('../src/i18n.js');
  for (let i = 0; i < 100 && langue() !== 'pl'; i++) { preparerLangue({ language: 'pl' }); await new Promise(ok => setTimeout(ok, 10)); }
  assert.equal(langue(), 'pl');
  try {
    const html = renderToStaticMarkup(createElement(ArcDuree, { minutes: 225, fin: '', onChoisir() {} }));
    assert.ok(html.includes('<b class="o-arcduree-long">3 godz. 45</b>'), html.slice(-900));
    assert.ok(html.includes('>3\u00A0h<') && !html.includes('>3 godz.<'));
  } finally { preparerLangue({ language: 'fr' }); }
});

test('« Autre durée » : l’heure de fin suit la durée, avec les mots de l’appareil ; rien ne part avant « Démarrer »', () => {
  const T = new Date(2026, 11, 31, 21, 0).getTime(), parties = [];
  const m = monter(AutreDuree, { peut: true, libre: true, finDe: (f) => finTexte('arreter', f), maintenant: T, onDemarrer: (n) => parties.push(n) });
  const bouton = (t) => m.trouver(e => e.type === 'button' && texteDe(e) === t)[0];
  m.appuyer(bouton('Autre durée'));
  const arc = () => m.trouver(e => e.type === ArcDuree)[0].props;
  assert.equal(arc().fin, 'S’arrête à 21:25');
  arc().onChoisir(90); m.rendre();
  assert.equal(arc().fin, 'S’arrête à 22:30');
  assert.deepEqual(parties, []);
  m.appuyer(bouton('Démarrer'));
  assert.deepEqual(parties, [90]);
});

test('le minuteur qui tourne : l’arc se vide, et sa phrase dit tout', () => {
  const T = 1767200000000;
  const plein = (html) => Number(/stroke-dasharray="([\d.]+) 2000"/.exec(html)[1]);
  const en = (reste) => renderToStaticMarkup(createElement(ArcReste, { reste, fin: 'S’éteint à 22:40', phrase: 'S’éteint à 22:40 · dans un moment' }));
  assert.deepEqual([240, 60, 30].map(m => plein(en(m * 60000))), [1000, 500, 250]);
  assert.equal(plein(en(9 * 3600000)), 1000, 'plus de 4 h : plein');
  assert.ok(plein(en(1000)) < 1 && plein(en(-5000)) < 1);
  assert.ok(en(1799000).includes('role="img" aria-label="S’éteint à 22:40 · dans un moment"') && en(1799000).includes('<b>29 min 59 s</b>'));
  assert.ok(!en(1799000).includes('data-poignee') && !en(1799000).includes('<button'), 'il se regarde, il ne se règle pas');
  const m = monter(MinuteurEnMarche, { fin: T + 60000, maintenant: T, phrase: 'x' });
  assert.equal(m.arbre.props.reste, 60000);
  assert.ok(m.arbre.props.fin.startsWith('S’éteint à '));
});

test('les quatre fiches montrent l’arc qui se vide ; le lecteur n’a plus sa copie du réglage', () => {
  for (const f of ['fichelumiere', 'ficheprise', 'ficheswitch', 'fichemedia']) {
    const src = lire('src/' + f + '.jsx');
    assert.ok(src.includes('<MinuteurEnMarche ') && src.includes('<AutreDuree '), f);
  }
  assert.ok(!lire('src/fichemedia.jsx').includes('AUTRE_DUREE'), 'la durée libre vit à un seul endroit');
});

test('la feuille de styles : seule la poignée retient le doigt ; rien ne glisse en animations réduites', () => {
  const css = lire('src/index.css');
  assert.ok(/\.o-arcduree-poignee \{[^}]*width: 52px; height: 52px;[^}]*touch-action: none;/.test(css));
  assert.ok(!/\.o-arcduree(-curseur)? \{[^}]*touch-action: none/.test(css), 'l’arc laisse défiler la fiche');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .o-arcduree-plein, .o-arcduree-tige, .o-arcduree-poignee::before { transition: none; } }'));
  assert.ok(css.includes('html.loggia-calme :is(.o-arcduree-plein, .o-arcduree-tige, .o-arcduree-poignee::before) { transition: none; }'));
});
