/* Le disque de couleurs d'une lampe (30/12, ADR 0444) : src/disquecouleur.jsx et ce que src/lumieresfiche.js y pose.
 *
 * Ce qui est garanti : dix-huit couleurs et un blanc, chacun son nom ; la pastille cerclée est celle que la lampe éclaire vraiment ;
 * la couleur demandée se voit tout de suite, sur la fiche et sur la carte, et s'en va si la lampe ne la prend pas ; seul un appui
 * choisit ; les flèches vont partout ; rien ne bouge quand les animations sont réduites. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { monter, horlogeFausse, documentFaux } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
register('data:text/javascript,' + encodeURIComponent([
  'export async function load(url, ctx, next) {',
  "  if (!url.endsWith('/src/App.jsx?disque')) return next(url, ctx);",
  "  const r = await next(url.slice(0, -'?disque'.length), ctx);",
  "  return { ...r, source: String(r.source) + ';export { useVueLumiere };' };",
  '}',
].join('\n')));
const { setLoggiaState } = await import('../src/state.js');
const { useVueLumiere } = await import(new URL('../src/App.jsx?disque', import.meta.url).href);
const D = await import(new URL('../src/disquecouleur.jsx', import.meta.url).href);
const F = await import('../src/lumieresfiche.js');
const L = await import('../src/lumieres.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const couleur = (h, s) => ({ color_mode: 'xy', hs_color: [h, s] });

test('dix-huit couleurs, chacune son nom et sa place ; les pâles au milieu', () => {
  const p = F.pastillesCouleur();
  assert.deepEqual(p.filter(x => x.rang === 1).map(x => x.nom), ['Rouge pâle', 'Jaune pâle', 'Vert pâle', 'Turquoise pâle', 'Bleu pâle', 'Magenta pâle']);
  assert.equal(p.filter(x => x.rang === 2).length, 12);
  assert.equal(new Set(p.map(x => x.nom)).size, 18, 'aucun nom deux fois');
  assert.equal(new Set(p.map(x => x.rgb.join())).size, 18, 'jamais deux pastilles pareilles');
  assert.ok(p.every(x => x.s === (x.rang === 1 ? F.SATURATION_PALE : 100)));
});

test('la pastille cerclée est celle de la lampe : à peu près, et une seule', () => {
  const choisies = (a) => F.pastillesCouleur().filter(p => F.estPastille(p, a)).map(p => p.nom);
  assert.deepEqual(choisies(couleur(0, 100)), ['Rouge']);
  assert.deepEqual(choisies(couleur(355.4, 97)), ['Rouge'], 'la lampe arrondit, et 355° est près de 0°');
  assert.deepEqual(choisies(couleur(184, 41)), ['Turquoise pâle']);
  // ASSERTION MODIFIÉE (01/01, ADR 0448) : 15° est un rouge pour l'œil, et a sa pastille ; 45° reste entre l'orange et le jaune.
  assert.deepEqual(choisies(couleur(45, 100)), [], 'entre deux pastilles : aucune ne ment');
  assert.deepEqual(choisies(couleur(180, 10)), [], 'presque blanche : aucune couleur');
  assert.deepEqual(choisies({ color_mode: 'color_temp', color_temp_kelvin: 2700, hs_color: [28, 65] }), [], 'en blanc, la couleur équivalente que publie Home Assistant ne compte pas');
  for (let h = 0; h < 360; h += 1) for (const s of [30, 45, 80, 100]) assert.ok(choisies(couleur(h, s)).length <= 1, h + '° ' + s);
});

test('le nom : pâle entre 20 et 55 % de saturation, et la phrase le dit en minuscules', () => {
  assert.deepEqual([[120, 100], [120, 60], [120, 54], [120, 20]].map(F.nomCouleur), ['Vert', 'Vert', 'Vert pâle', 'Vert pâle']);
  assert.equal(F.reglageLumiere(couleur(300, 45)).phrase, 'magenta pâle');
  assert.equal(F.nomCouleur([120]), 'Vert', 'sans saturation publiée : vive');
});

test('jamais deux blancs pareils : une ampoule aux bornes étroites ne montre que ceux qu’elle sait faire', () => {
  const noms = (min, max) => F.blancsDe({ min, max }).map(w => w[1]);
  assert.deepEqual(noms(2000, 6535), ['Chaude', 'Douce', 'Neutre', 'Froide']);
  assert.deepEqual(noms(2200, 4000), ['Chaude', 'Douce', 'Neutre'], '« Froide » aurait été « Neutre »');
  assert.deepEqual(noms(2700, 6500), ['Douce', 'Neutre', 'Froide']);
  assert.deepEqual(noms(2200, 2700), ['Chaude', 'Douce']);
  for (let min = 1800; min <= 4000; min += 100) for (let max = min + 100; max <= 7000; max += 100) {
    const l = F.blancsDe({ min, max }), k = l.map(w => F.blancBorne(w[0], { min, max }));
    assert.ok(l.length >= 1 && k.every((x, i) => !i || x - k[i - 1] >= 100), min + '–' + max + ' : ' + k);
  }
});

test('la couleur demandée est prise quand la lampe la dit, à l’arrondi près', () => {
  const v = L.couleurVoulue([240, 45]);
  assert.deepEqual([v.color_mode, v.hs_color], ['hs', [240, 45]]);
  assert.equal(L.couleurPrise(v, couleur(243, 40)), true, 'demandée en `hs`, rendue en `xy`');
  assert.equal(L.couleurPrise(v, couleur(240, 100)), false, 'le bleu vif d’avant n’est pas le bleu pâle demandé');
  assert.equal(L.couleurPrise(v, { color_mode: 'color_temp', color_temp_kelvin: 4000 }), false);
  assert.equal(L.couleurPrise(L.couleurVoulue([0, 0]), couleur(210, 2)), true, 'un blanc n’a pas de teinte');
  assert.equal(L.couleurPrise(L.couleurVoulue(4000), { color_mode: 'color_temp', color_temp_kelvin: 4016 }), true);
  assert.equal(L.couleurPrise(L.couleurVoulue(4000), { color_mode: 'color_temp', color_temp_kelvin: 2700 }), false);
  assert.equal(L.couleurPrise(L.couleurVoulue('white'), { color_mode: 'white' }), true);
});

// ── La carte et la fiche prennent la couleur ensemble ────────────────────────
function lampeJouee() {
  const h = horlogeFausse(), d = documentFaux(); h.installer(); d.installer();
  globalThis.document.documentElement = { classList: { contains: () => false } };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
  const etat = (attributs, t) => ({ states: { 'light.essai': { entity_id: 'light.essai', state: 'on', last_changed: '2026-12-30T17:00:00Z', last_updated: t,
    attributes: { friendly_name: 'Essai', supported_color_modes: ['color_temp', 'xy'], brightness: 200, ...attributs } } }, callService: () => Promise.resolve(), callWS: () => new Promise(() => {}) });
  let hass = etat({ color_mode: 'xy', hs_color: [0, 100], rgb_color: [255, 0, 0] }, '2026-12-30T17:00:00Z');
  let vue = null;
  const m = monter(() => { vue = useVueLumiere(hass, 'light.essai'); return null; });
  return { h, vue: () => { m.rendre(); return vue; }, dire: (a, t) => { hass = etat(a, t); }, fin: () => { m.demonter(); h.restaurer(); d.restaurer(); } };
}

test('la couleur choisie peint la carte tout de suite ; la lampe qui la prend a le dernier mot', () => {
  const f = lampeJouee();
  try {
    assert.equal(f.vue().couleurs.rgb, '255,0,0');
    f.vue().colorer([240, 100]);
    assert.equal(f.vue().couleurs.rgb, '0,0,255');
    assert.deepEqual([f.vue().vus.hs_color, f.vue().attributs.hs_color], [[240, 100], [0, 100]], '`attributs` reste ce que la lampe a dit');
    // Un écho de l'ancienne couleur ne fait pas revenir en arrière.
    f.dire({ color_mode: 'xy', hs_color: [0, 100], rgb_color: [255, 0, 0] }, '2026-12-30T17:00:01Z');
    assert.equal(f.vue().couleurs.rgb, '0,0,255');
    f.dire({ color_mode: 'xy', hs_color: [242, 98], rgb_color: [13, 5, 255] }, '2026-12-30T17:00:02Z');
    assert.equal(f.vue().couleurs.rgb, '13,5,255', 'la vraie, dès qu’elle répond');
    f.dire({ color_mode: 'xy', hs_color: [120, 100], rgb_color: [0, 255, 0] }, '2026-12-30T17:00:03Z');
    assert.equal(f.vue().couleurs.rgb, '0,255,0', 'changée ailleurs ensuite : on la suit');
  } finally { f.fin(); }
});

test('la lampe ne prend pas la couleur : au bout de six secondes, l’écran redit la vraie', () => {
  const f = lampeJouee();
  try {
    f.vue().colorer(4000);
    assert.equal(f.vue().vus.color_mode, 'color_temp');
    f.h.avancer(5900); assert.equal(f.vue().vus.color_mode, 'color_temp');
    f.h.avancer(200); assert.equal(f.vue().couleurs.rgb, '255,0,0');
    f.vue().colorer([240, 100]); f.vue().colorer(null);
    assert.equal(f.vue().couleurs.rgb, '255,0,0', 'un effet choisi : la couleur demandée s’oublie');
  } finally { f.fin(); }
});

// ── Le disque lui-même ───────────────────────────────────────────────────────
const points = (choisi = null) => [{ cle: 'blanc', rang: 0, angle: 0, nom: 'Blanc', fond: '#fff', choisi: choisi === 'Blanc', choisir() {} }]
  .concat(F.pastillesCouleur().map(p => ({ cle: p.nom, rang: p.rang, angle: p.h, nom: p.nom, fond: 'rgb(' + p.rgb + ')', choisi: p.nom === choisi, choisir() {} })));

test('les flèches vont partout : le tour d’un cercle, et d’un cercle à l’autre', () => {
  const p = points(), nom = (i) => p[i].nom, de = (n) => p.findIndex(x => x.nom === n), aller = (n, k) => nom(D.versPastille(p, de(n), 'Arrow' + k));
  assert.equal(aller('Rouge', 'Right'), 'Orange');
  assert.equal(aller('Rouge', 'Left'), 'Rose', 'le tour du cercle');
  assert.equal(aller('Magenta pâle', 'Right'), 'Rouge pâle');
  assert.equal(aller('Vert', 'Down'), 'Vert pâle');
  assert.equal(aller('Vert pâle', 'Down'), 'Blanc');
  assert.equal(aller('Blanc', 'Down'), 'Blanc', 'au centre, on ne va pas plus loin');
  assert.equal(aller('Rouge', 'Up'), 'Rouge', 'ni au bord');
  assert.equal(aller('Blanc', 'Right'), 'Blanc');
  // Toutes s'atteignent depuis la première.
  const vues = new Set([0]), file = [0];
  while (file.length) { const i = file.pop(); for (const k of ['Right', 'Left', 'Up', 'Down']) { const j = D.versPastille(p, i, 'Arrow' + k); if (!vues.has(j)) { vues.add(j); file.push(j); } } }
  assert.equal(vues.size, 19);
});

test('une seule étape de tabulation, sur la couleur choisie ; chaque pastille dit son nom et si elle est choisie', () => {
  const html = (choisi) => renderToStaticMarkup(createElement(D.default, { label: 'Couleurs', points: points(choisi), arc: 'red', anneau: choisi ? '#00f' : null }));
  const h = html('Bleu');
  assert.equal(h.split('tabindex="0"').length - 1, 1);
  assert.match(h, /aria-label="Bleu"[^>]*aria-pressed="true"[^>]*tabindex="0"/);
  assert.ok(h.startsWith('<div role="group" aria-label="Couleurs" class="o-nuancier o-nuancier-choisi"'));
  assert.match(html(null), /class="o-nuancier"/);
  assert.match(html(null), /aria-label="Blanc"[^>]*tabindex="0"/, 'rien de choisi : le centre');
});

test('le doigt écarte ses voisines, jamais la pastille qu’il vise ; au plus un vingtième du disque', () => {
  assert.deepEqual(D.ecartDuDoigt([0, 0], 300), [0, 0]);
  assert.deepEqual(D.ecartDuDoigt([10, 10], 300), [0, 0], 'sous le doigt, elle ne fuit pas');
  assert.deepEqual(D.ecartDuDoigt([200, 0], 300), [0, 0], 'trop loin');
  const [x, y] = D.ecartDuDoigt([40, 0], 300);
  assert.ok(x > 0 && x < 15 && y === 0, 'elle s’éloigne : ' + x);
});

test('seul un appui choisit : le défilement reste à la page, et aucun geste du doigt ne commande', () => {
  const src = lire('src/disquecouleur.jsx'), css = lire('src/index.css');
  assert.match(css, /\.o-pastille \{[^}]*touch-action: pan-y/);
  assert.equal(src.split('.choisir()').length - 1, 1);
  assert.ok(src.includes('onClick={() => choisir(p)}') && !src.includes('preventDefault(); choisir') && !/setPointerCapture/.test(src));
  let choisi = 0;
  const h = horlogeFausse(), d = documentFaux(); h.installer(); d.installer();
  try {
    const m = monter(D.default, { label: 'Couleurs', points: points().map(p => ({ ...p, choisir: () => { choisi += 1; } })), arc: 'red' }, { effets: false });
    const ecoutes = new Map(), pastille = { style: { left: '60%', top: '50%' } };
    m.arbre.ref.current = { addEventListener: (n, f) => ecoutes.set(n, f), removeEventListener: (n) => ecoutes.delete(n), querySelectorAll: () => [pastille], getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }) };
    m.effets();
    assert.deepEqual([...ecoutes.keys()], ['pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'pointercancel']);
    for (const f of ecoutes.values()) f({ clientX: 150, clientY: 150, pointerType: 'touch' });
    assert.equal(choisi, 0);
    m.appuyer(m.trouver(e => e.type === 'button')[3]);
    assert.equal(choisi, 1);
    m.demonter();
    assert.equal(ecoutes.size, 0, 'partie, elle n’écoute plus');
  } finally { h.restaurer(); d.restaurer(); }
});

test('« Animations réduites », de l’appareil ou du système : ni écart, ni rebond, ni glissement', () => {
  const src = lire('src/disquecouleur.jsx'), css = lire('src/index.css');
  assert.ok(src.includes('\nconst immobile = () => REDUCE_MOTION || lireCalme();'));
  assert.equal(src.split('immobile()').length - 1, 2, 'l’écart et le rebond');
  for (const garde of ['@media (prefers-reduced-motion: reduce) { .o-nuancier-fond, .o-pastille,', 'html.loggia-calme :is(.o-nuancier-fond, .o-pastille,']) assert.ok(css.includes(garde), garde);
});

test('le disque ne pèse rien au démarrage, et ne garde aucun nom d’une autre feuille', () => {
  const clients = ['src/App.jsx', 'src/main.jsx', 'src/ui.jsx', 'src/cartes/lumiere.jsx'].filter(f => lire(f).includes('disquecouleur'));
  assert.deepEqual(clients, [], 'chargé avec la fiche d’une lampe, à la demande');
  // `.o-disque` est la pochette qui tourne d'une enceinte : la reprendre la cassait.
  assert.ok(!lire('src/disquecouleur.jsx').includes('o-disque'));
});
