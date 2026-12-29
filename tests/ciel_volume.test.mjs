/* Le ciel en volume et l'éclair sur les cartes (26/12, ADR 0429).
 *
 * Ce qui se calcule hors de la carte graphique : la finesse qu'un appareil peut tenir, les décalages du vent (ticket #25 : un
 * nombre qui grandit sans fin finit par brouiller les nuages), le tour du temps, le rythme des étoiles, la forme de l'éclat.
 * L'hôte — tranches, repli, éclair prêt à temps — est dans lot14_webgl. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOUR, TRANCHES, decalages, finessePour, programmes } from '../src/cielvolume.js';
import { DUREE_ECLAT, eclairerCartes, forceEclat, formesEclat } from '../src/eclatcartes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const volume = lire('src/cielvolume.js'), css = lire('src/index.css').replace(/\r\n/g, '\n');

/* ── La finesse ────────────────────────────────────────────────────────── */

test('la finesse suit l’appareil : belle s’il est rapide, moindre s’il peine, nulle s’il n’y arrive pas', () => {
  const [l, h] = [1180, 361];
  const vite = finessePour(.05, l, h), peine = finessePour(.12, l, h);
  assert.ok(vite >= .5 && vite <= .9, 'rapide : ' + vite);
  assert.ok(peine < vite && peine >= .25, 'moyen : ' + peine);
  assert.equal(finessePour(4, l, h), 0, 'lent : le ciel « Léger »');
  assert.ok(peine * peine * l * h * .12 <= 20000 + 1, 'la petite image tient dans son budget de 20 ms');
  // Un petit écran a droit à une image plus fine : elle coûte moins.
  assert.ok(finessePour(.05, 390, 304) > vite);
  assert.ok(finessePour(.05, 390, 304) <= .9);
  assert.ok(finessePour(0, l, h) > 0, 'une horloge trop grossière pour mesurer n’exclut personne');
});

/* ── Le vent et le temps (ticket #25) ──────────────────────────────────── */

test('après des mois de vent, chaque décalage reste entre 0 et 256 et avance du même pas', () => {
  for (const vent of [0, 1, 12345.678, 9e6]) {
    const a = decalages(vent, 40), b = decalages(vent + .5, 40);
    assert.equal(a.length, 24, 'huit finesses, trois axes : `uniform vec3 uV[8]`');
    for (const v of a) assert.ok(v >= 0 && v <= 256, 'décalage ' + v + ' au vent ' + vent);
    for (let i = 0; i < 24; i += 3) {
      const pas = ((b[i] - a[i]) % 256 + 256) % 256, attendu = ((decalages(.5, 40)[i] - decalages(0, 40)[i]) % 256 + 256) % 256;
      assert.ok(Math.abs(pas - attendu) < 1e-3, 'finesse ' + i / 3 + ' : le nuage avance de ' + pas + ' au lieu de ' + attendu + ' au vent ' + vent);
    }
  }
});

test('le temps fait un tour sans couture : chaque vitesse du shader y fait un nombre entier de motifs', () => {
  assert.equal(TOUR, 25600);
  const vitesses = [...volume.matchAll(/u?[tT]\*(\.\d+)/g)].map((m) => +m[1]);
  assert.ok(vitesses.length >= 8, 'des vitesses à lire dans le shader : ' + vitesses.length);
  for (const v of vitesses) {
    const cents = Math.round(v * 100);
    assert.ok(Math.abs(v * 100 - cents) < 1e-9, v + ' n’est pas un multiple de 0,01 : le ciel sauterait toutes les sept heures');
  }
});

/* ── Les étoiles ───────────────────────────────────────────────────────── */

test('les étoiles du volume scintillent sans clignoter, chacune à son rythme', () => {
  const m = volume.match(/float sc=([.\d]+)\+([.\d]+)\*\(([.\d]+)\*sin\(uT\*kh\*floor\(([.\d]+)\+r2\*([.\d]+)\)\+r3\*6\.2831853\)\+([.\d]+)\*sin\(uT\*kh\*floor\(([.\d]+)\+r3\*([.\d]+)\)\+r2\*6\.2831853\)\)/);
  assert.ok(m, 'le scintillement doit être lisible');
  assert.match(volume, /kh=6\.2831853\/25600\./, 'des périodes entières sur un tour du temps');
  const [base, ampl, a1, f1, e1, a2, f2, e2] = m.slice(1).map(Number), kh = 2 * Math.PI / TOUR;
  assert.ok(base - ampl * (a1 + a2) >= .55, 'une étoile ne s’éteint jamais');
  assert.ok(base + ampl * (a1 + a2) <= 1.0001);
  let graine = 7; const tir = () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
  const etoiles = Array.from({ length: 24 }, () => [tir(), tir()]);
  const serie = ([r2, r3]) => Array.from({ length: 400 }, (_, i) => { const t = 5000 + i * .1; return a1 * Math.sin(t * kh * Math.floor(f1 + r2 * e1) + r3 * 6.2831853) + a2 * Math.sin(t * kh * Math.floor(f2 + r3 * e2) + r2 * 6.2831853); });
  const S = etoiles.map(serie), norme = (a) => Math.sqrt(a.reduce((x, y) => x + y * y, 0));
  let somme = 0, n = 0;
  for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { somme += Math.abs(S[i].reduce((x, v, k) => x + v * S[j][k], 0) / (norme(S[i]) * norme(S[j]))); n++; }
  assert.ok(somme / n < .25, 'elles clignotent ensemble : corrélation moyenne ' + (somme / n).toFixed(2));
});

/* ── Les programmes ────────────────────────────────────────────────────── */

test('trois programmes ; les gouttes n’alourdissent que si on les demande', () => {
  const sans = programmes(false), avec = programmes(true);
  assert.deepEqual(sans.map((p) => p.cle), ['nuages', 'net', 'fin']);
  assert.deepEqual(avec.map((p) => p.cle), ['nuages', 'net', 'vitre']);
  assert.ok(!sans.some((p) => p.fs.startsWith('#define VITRE')) && avec[2].fs.includes('#define VITRE'));
  for (const p of avec) for (const u of p.uni) assert.ok(new RegExp('\\b' + u.replace(/\[.*/, '') + '\\b').test(p.fs), p.cle + ' : « ' + u + ' » n’est pas dans le programme');
  assert.equal(TRANCHES, 4);
});

// ASSERTION MODIFIÉE (29/12, ADR 0437) : le voile de nuages hauts est parti ; ses bandes étirées s'ouvraient en éventail.
test('entre les nuages, il n’y a que l’air : aucune couche étirée derrière eux', () => {
  const nuages = programmes(false)[0].fs, principal = nuages.slice(nuages.indexOf('void main()'));
  assert.equal(principal.match(/\bciel=/g).length, 1, 'le fond du ciel se pose une fois, et rien ne le retouche');
  assert.match(principal, /vec3 ciel=air\(rd\);/);
  const avant = principal.slice(0, principal.indexOf('for(int i=0;i<N;i++)'));
  assert.ok(!/n3\(/.test(avant), 'aucun bruit dessiné avant la traversée des nuages');
});

/* ── L'éclair sur les cartes ───────────────────────────────────────────── */

const boite = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const carte = (r, parent, rayon = '18px') => ({ getBoundingClientRect: () => r, parentElement: { getBoundingClientRect: () => parent }, firstElementChild: null, rayon });
const style = (e) => ({ borderRadius: e.rayon || '0px' });

test('l’éclat suit la forme de chaque carte, coupée par ce qui la fait défiler, et faiblit au loin', () => {
  const page = boite(0, -100, 1200, 3000), rangee = boite(20, 300, 600, 60), F = { x: 100, y: 50 };
  const formes = formesEclat([
    carte(boite(20, 300, 200, 60), rangee),
    carte(boite(560, 300, 200, 60), rangee),       // coupée à droite par la rangée
    carte(boite(640, 300, 200, 60), rangee),       // hors de la rangée
    carte(boite(20, -40, 300, 200), page),         // son haut est au-dessus de l'écran
    carte(boite(900, 700, 200, 184), page, '0px'), // loin, sans arrondi à elle
    carte(boite(20, 1500, 200, 184), page),        // sous l'écran
  ], page, 820, F, style);
  assert.equal(formes.length, 3);
  assert.deepEqual([formes[0].x, formes[0].y, formes[0].l, formes[0].h, formes[0].rayon], [20, 400, 200, 60, '18px'], 'dans le repère de la page');
  assert.equal(formes[1].l, 60, 'coupée au bord de la rangée');
  assert.equal(formes[2].rayon, 'var(--o-radius, 18px)', 'faute d’arrondi lisible, celui du thème');
  assert.ok(formes[0].force > formes[2].force && formes[2].force >= .25, 'plus fort près de la foudre');
  assert.equal(forceEclat(0, 0, 500), 1);
});

test('une seule lueur, une seule animation, sur l’opacité ; elle part avec l’éclair, et rien ne vient sous « Animations réduites »', () => {
  const poses = [], animations = [];
  const noeud = () => { const n = { style: {}, enfants: [], attrs: {}, append: (c) => n.enfants.push(c), setAttribute: (k, v) => { n.attrs[k] = v; }, remove: () => { n.parti = true; }, animate: (f, o) => { const a = { f, o }; animations.push(a); return a; } }; return n; };
  const page = { animate() {}, getBoundingClientRect: () => boite(0, 0, 1200, 2000), append: (n) => poses.push(n) };
  let calme = false;
  const doc = { querySelector: () => page, querySelectorAll: () => [carte(boite(20, 300, 200, 60), boite(0, 0, 1200, 2000))], createElement: noeud, documentElement: { classList: { contains: (c) => c === 'loggia-calme' && calme } } };
  const G = globalThis, vieux = [G.innerHeight, G.getComputedStyle]; G.innerHeight = 820; G.getComputedStyle = style;
  try {
    const lueur = eclairerCartes({ x: 100, y: 50 }, doc);
    assert.equal(poses.length, 1); assert.equal(lueur, poses[0]); assert.equal(animations.length, 1);
    assert.equal(lueur.attrs['aria-hidden'], 'true');
    for (const image of animations[0].f) assert.deepEqual(Object.keys(image).filter((k) => k !== 'offset'), ['opacity'], 'seule l’opacité bouge : la carte graphique s’en charge');
    assert.equal(animations[0].o.duration, DUREE_ECLAT); assert.ok(DUREE_ECLAT <= 500); assert.ok(!animations[0].o.iterations, 'une fois');
    animations[0].onfinish(); assert.ok(lueur.parti, 'finie, la lueur s’en va');
    calme = true; assert.equal(eclairerCartes({ x: 1, y: 1 }, doc), null); assert.equal(poses.length, 1);
  } finally { [G.innerHeight, G.getComputedStyle] = vieux; }
});

test('la lueur ne prend ni place ni clic, et l’hôte la demande', () => {
  const regle = css.match(/\n\.o-eclat \{([^}]*)\}/)[1];
  assert.match(regle, /position: absolute/); assert.match(regle, /pointer-events: none/); assert.match(regle, /opacity: 0/);
  assert.match(lire('src/wx3d.jsx'), /data-eclat/);
});

/* ── Ce qui est posé sur le ciel se lit ────────────────────────────────── */

test('en clair sous un ciel sombre, les boutons du moment et les icônes passent au blanc', () => {
  // ASSERTIONS MODIFIÉES (27/12, U36, ADR 0431) : `<main>` porte la réponse, plus aucun `:has()`.
  assert.match(css, /html\.loggia-light main\.o-ciel-sombre[^{]*\.o-actions-moment > button[^{]*\{[^}]*color: #fff/);
  assert.match(css, /main\.o-ciel-la[^{]*\.o-tuile-hero:not\(\.o-tuile-alarme\) i[^{]*\{[^}]*color: #fff/);
  assert.match(css, /html:not\(\.loggia-light\) main\.o-ciel-la \.loggia-hdr \.o-hdr-date \* \{ color: #fff/);
});

/* ── Le réglage des gouttes ────────────────────────────────────────────── */

test('« Gouttes sur la vitre » : coupé d’origine, pour cet appareil, et relu aussitôt par le ciel', async () => {
  const stock = new Map(), evts = [], G = globalThis, vieux = [G.localStorage, G.window];
  G.localStorage = { getItem: (k) => (stock.has(k) ? stock.get(k) : null), setItem: (k, v) => stock.set(k, v), removeItem: (k) => stock.delete(k) };
  G.window = { dispatchEvent: (e) => evts.push(e.type) };
  try {
    const { lireVitreCiel, ecrireVitreCiel, EVT_QUALITE_CIEL } = await import('../src/wxpresets.js');
    assert.equal(lireVitreCiel(), false);
    ecrireVitreCiel(true); assert.equal(lireVitreCiel(), true); assert.deepEqual(evts, [EVT_QUALITE_CIEL]);
    ecrireVitreCiel(false); assert.equal(lireVitreCiel(), false); assert.equal(stock.size, 0, 'coupé ne laisse rien derrière lui');
  } finally { [G.localStorage, G.window] = vieux; }
  const par = lire('src/views/parametres.jsx');
  assert.equal(par.split("tr('Gouttes sur la vitre')").length - 1, 4, 'une ligne sur PC, une au téléphone, chacune avec son nom et son interrupteur');
  assert.equal(par.split('{cielEnVolume && ').length - 1, 2, 'la ligne ne se montre que là où le ciel en volume se dessine');
});
