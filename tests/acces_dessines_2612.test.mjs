// ───────────────────────────────────────────────────────────
// Les accès dessinés et l'icône qui tourne (26/12, ADR 0425 ; points C9 et C11 de l'audit) : la serrure, le garage et le portail se
// voient avant de se lire, et ne bouge que ce qui travaille — la pochette d'une enceinte, l'icône d'un appareil en programme.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { createElement } from 'react';
import { renderToStaticMarkup, renderToPipeableStream } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const A = await import('../src/acces.js');
const O = await import('../src/ouverture.js');
const L = await import('../src/lecteur.js');
const { default: DessinAcces, Position3D, largeurAcces } = await import('../src/dessinacces.jsx');
const { default: DessinOuverture } = await import('../src/dessinouverture.jsx');
const { RoomGenericCard } = await import('../src/cartes/generique.jsx');
const { RoomCoverCard } = await import('../src/cartes/volet.jsx');
const { RoomMediaCard } = await import('../src/cartes/media.jsx');
const { cvIcoEntite } = await import('../src/cartescustom/cartes.jsx');
const { iconeJournal } = await import('../src/journaljour.js');
const { CarteElectro } = await import('../src/electromenager.jsx');
const { Ico } = await import('../src/icones.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const CSS = lire('src', 'index.css');
const html = (type, props) => renderToStaticMarkup(createElement(type, props));
/** Le rendu complet : le dessin, chargé à la demande, est attendu. */
const plein = (type, props) => new Promise((ok, ko) => {
  let texte = '';
  const flux = renderToPipeableStream(createElement(type, props), {
    onAllReady() { flux.pipe(new Writable({ write(b, _e, suite) { texte += b; suite(); }, final(fin) { ok(texte); fin(); } })); }, onError: ko });
});
/** Les images d'un dessin : `[src, style]`, le thème sombre d'abord. */
const images = (h) => [...h.matchAll(/<img class="o-acces3d-(sombre|clair)"[^>]*?src="([^"]*)"[^>]*?style="([^"]*)"/g)].map((m) => ({ theme: m[1], src: m[2], style: m[3] }));
const hass = (id, state, attributes = {}) => ({ callService: () => Promise.resolve(),
  states: { [id]: { entity_id: id, state, attributes: { friendly_name: 'Essai', ...attributes }, last_changed: new Date().toISOString() } } });
const serrure = (etat, a) => plein(RoomGenericCard, { id: 'lock.essai', hass: hass('lock.essai', etat, a), onOpen: () => {} });
const couvrant = (etat, a) => plein(RoomCoverCard, { id: 'cover.essai', hass: hass('cover.essai', etat, { supported_features: 11, ...a }), onOpen: () => {} });

/* ─── La serrure ─── */

test('la serrure : le pêne suit l’état publié, jamais l’ordre qui vient de partir', () => {
  assert.equal(A.peneDe('locked'), 'sorti');
  for (const e of ['unlocked', 'open', 'opening']) assert.equal(A.peneDe(e), 'rentre', e);
  for (const e of ['locking', 'unlocking', 'jammed']) assert.equal(A.peneDe(e), 'mi', e + ' : ni verrouillée, ni ouverte');
});

test('la carte d’une serrure la dessine dans son état ; muette, elle ne dessine rien', async () => {
  const ferme = await serrure('locked'), ouvre = await serrure('unlocked'), bloque = await serrure('jammed');
  assert.match(ferme, /<span aria-hidden="true" class="o-acces o-acces-serrure">/, 'un décor');
  assert.match(ferme, /data-dessin="serrure-sorti"/);
  assert.match(ouvre, /data-dessin="serrure-rentre"/);
  assert.match(bloque, /data-dessin="serrure-mi"/);
  assert.match(ferme, /data-objet="serrure"/, 'la phrase lui laisse sa place');
  for (const muet of ['unavailable', 'unknown']) assert.ok(!(await serrure(muet)).includes('data-dessin'), muet + ' : on ne sait pas, on ne dessine pas');
  const autre = await plein(RoomGenericCard, { id: 'switch.essai', hass: hass('switch.essai', 'on'), onOpen: () => {} });
  assert.ok(!autre.includes('data-dessin="serrure'), 'un interrupteur n’en a pas');
});

test('la serrure d’une voiture n’est pas la porte de la maison', () => {
  const g = lire('src', 'cartes', 'generique.jsx');
  assert.ok(g.includes("const serrure = dom === 'lock' && !mort && !entiteDeCompose(id);"));
  assert.equal(g.split('<DessinAcces').length, 2); assert.ok(g.includes('{serrure && <DessinAcces'));
});

test('la couleur de la phrase dit l’état, pas l’ordre parti', () => {
  // « Déverrouillée » restait écrite, en vert, le temps que la serrure réponde.
  assert.ok(lire('src', 'cartes', 'generique.jsx').includes("couleur = s === 'locked' ? 'var(--o-ok)' : 'var(--o-warn2)'"));
});

/* ─── Le garage et le portail ─── */

test('le trajet : la position publiée d’abord ; en manœuvre, jamais arrivé avant l’appareil', () => {
  const t = A.trajetAcces;
  assert.deepEqual(t({ etat: 'closed' }), { ici: 0, vers: 0, lent: false });
  assert.deepEqual(t({ etat: 'open' }), { ici: 100, vers: 100, lent: false });
  assert.deepEqual(t({ etat: 'open', publiee: 40 }), { ici: 40, vers: 40, lent: false });
  assert.deepEqual(t({ etat: 'opening' }), { ici: 0, vers: 90, lent: true }, 'il s’ouvre, sans s’afficher ouvert');
  assert.deepEqual(t({ etat: 'closing' }), { ici: 100, vers: 10, lent: true }, 'il se ferme, sans s’afficher fermé');
  assert.deepEqual(t({ etat: 'closing', publiee: 30 }), { ici: 30, vers: 10, lent: true });
  assert.deepEqual(t({ etat: 'opening', publiee: 95 }), { ici: 95, vers: 95, lent: true }, 'il ne recule pas');
  assert.deepEqual(t({ etat: 'closing', publiee: 4 }), { ici: 4, vers: 4, lent: true });
  assert.deepEqual(t({ etat: 'closed', ordre: 100 }), { ici: 0, vers: 90, lent: true }, 'l’ordre est parti, rien n’est confirmé');
  assert.deepEqual(t({ etat: 'open', publiee: 100, ordre: 40 }), { ici: 100, vers: 40, lent: true });
  assert.deepEqual(t({ etat: 'open', ordre: 100 }), { ici: 100, vers: 100, lent: false }, 'un ordre déjà tenu');
});

test('une carte ouverte en pleine manœuvre reprend le dessin où il en est', () => {
  const x = A.trajetAcces({ etat: 'opening' });
  assert.equal(A.avanceAcces(x, 0), 0);
  assert.ok(Math.abs(A.avanceAcces(x, A.COURSE_ACCES_MS / 2) - 50) < .01, 'la moitié du temps, la moitié du chemin');
  assert.equal(A.avanceAcces(x, 10 * 60000), 90, 'un moteur qui ne finit jamais n’est pas dessiné ouvert');
  assert.ok(Math.abs(A.avanceAcces(A.trajetAcces({ etat: 'closing' }), A.COURSE_ACCES_MS / 4) - 75) < .01);
  assert.equal(A.avanceAcces(x, -5000), 0, 'une horloge en avance');
  assert.equal(A.avanceAcces(x, NaN), 0);
});

test('un garage et un portail motorisés ont leur dessin ; les autres couvrants gardent leur carte', async () => {
  const garage = await couvrant('closed', { device_class: 'garage' }), portail = await couvrant('open', { device_class: 'gate' });
  assert.match(garage, /data-dessin="garage-ferme"/);
  assert.match(portail, /data-dessin="portail-ouvert"/);
  assert.match(garage, /class="o-acces o-acces-haut"/);
  for (const dc of ['door', 'window', undefined]) assert.ok(!(await couvrant('open', { device_class: dc })).includes('data-dessin'), String(dc));
  assert.ok(!(await couvrant('unavailable', { device_class: 'garage' })).includes('data-dessin'), 'muet : on ne sait pas');
});

test('une position publiée garde son chiffre, à côté du dessin ; sans elle, le dessin seul', async () => {
  const avec = await couvrant('open', { device_class: 'garage', current_position: 60, supported_features: 15 });
  assert.match(avec, />60\s?%</);
  assert.match(avec, /class="o-acces o-acces-haut o-acces-bas"/, 'plus petit : la carte porte aussi sa glissière');
  assert.match(avec, /data-dessin="garage-ouvert"/);
  assert.doesNotMatch(await couvrant('open', { device_class: 'garage' }), />100\s?%</, 'pas de « 100 % » inventé');
});

test('sans position, la carte garde la couleur d’un accès ouvert pendant toute la manœuvre', async () => {
  const violet = async (etat) => /background:[^;"]*--o-purple-rgb/.test((await couvrant(etat, { device_class: 'garage' })).slice(0, 900));
  for (const e of ['open', 'opening']) assert.ok(await violet(e), e);
  assert.ok(!(await violet('closed')), 'fermé, la carte est sobre');
});

test('le portail n’a plus l’icône du garage', () => {
  const st = (dc) => ({ state: 'closed', attributes: { device_class: dc } });
  assert.equal(cvIcoEntite('cover', 'cover.p', st('gate'), 'Portail'), 'gate');
  assert.equal(cvIcoEntite('cover', 'cover.g', st('garage'), 'Garage'), 'garage');
  assert.equal(iconeJournal('cover.p', 'gate', 'open', 'ouvertures'), 'gate');
  assert.equal(iconeJournal('cover.g', 'garage', 'open', 'ouvertures'), 'garage');
  assert.equal(iconeJournal('cover.v', 'shutter', 'open', 'ouvertures'), 'blinds');
  assert.ok(lire('src', 'departfeuille.jsx').includes("device_class === 'gate' ? 'gate' : 'garage'"), '« Avant de partir »');
  assert.ok(lire('src', 'cartes', 'volet.jsx').includes("a.device_class === 'gate' ? 'gate'"), 'la plaque de sa carte');
});

test('le capteur d’une porte de garage montre un garage, sur la tuile, la popup et le groupe', () => {
  assert.equal(O.dessinOuverture('garage_door'), 'garage');
  const g = (etat, place = {}) => html(DessinOuverture, { type: 'garage', etat, ...place });
  assert.match(g('ouverte'), /data-dessin="garage-ouvert"/);
  assert.match(g('fermee'), /data-dessin="garage-ferme"/);
  assert.ok(g('muette').includes('data-dessin="garage-ferme"') && /style="[^"]*opacity:0\.55/.test(g('muette')), 'muette, le dessin fermé, éteint');
  const haut = (h) => +/height:([\d.]+)px/.exec(h)[1];
  assert.doesNotMatch(g('ouverte'), /height:[\d.]+px/, 'la tuile : sa hauteur vient de la feuille, qui la réduit au téléphone');
  for (const [hauteur, large] of [[132, 112], [34, 32]]) for (const type of ['porte', 'garage', 'fenetre']) {
    const h = haut(html(DessinOuverture, { type, etat: 'ouverte', hauteur, large }));
    assert.ok(h <= hauteur && largeurAcces(type, h) <= large + .01, type + ' tient dans ' + large + ' × ' + hauteur);
  }
});

test('chaque dessin a une image par thème ; celle de l’autre thème ne se télécharge pas', () => {
  for (const [quoi, etat] of [['serrure', 'locked'], ['garage', 'closed'], ['portail', 'open']]) {
    const h = html(DessinAcces, { quoi, etat }), l = images(h);
    assert.deepEqual(l.map((i) => i.theme), quoi === 'serrure' ? ['sombre', 'clair'] : ['sombre', 'clair', 'sombre', 'clair'], quoi);
    for (const balise of h.match(/<img[^>]*>/g)) {
      assert.ok(balise.indexOf('loading="lazy"') > 0 && balise.indexOf('loading="lazy"') < balise.indexOf('src='), 'posé avant l’adresse, sinon le navigateur charge les deux');
      assert.match(balise, /alt=""/, 'un décor');
    }
  }
  assert.match(CSS, /\.o-acces3d \.o-acces3d-clair \{ display: none; \}/);
  assert.match(CSS, /html\.loggia-light \.o-acces3d \.o-acces3d-sombre \{ display: none; \}/);
  assert.match(CSS, /html\.loggia-light \.o-acces3d \.o-acces3d-clair \{ display: block; \}/);
});

test('une position se dessine avec deux images voisines, chacune à son poids', () => {
  const p = (pos) => images(html(Position3D, { objet: 'garage', pos })).filter((i) => i.theme === 'sombre').map((i) => {
    const t = /translateX\((-?[\d.]+)%\)/.exec(i.style), o = /opacity:([\d.]+)/.exec(i.style);
    return [Math.round(Math.abs(t[1]) * 9 / 100), +(+o[1]).toFixed(2)];
  });
  assert.deepEqual(p(0), [[0, 1], [1, 0]]);
  assert.deepEqual(p(100), [[8, 1], [7, 0]]);
  assert.deepEqual(p(50), [[4, 1], [5, 0]]);
  assert.deepEqual(p(56.25), [[4, .5], [5, .5]], 'à mi-chemin, moitié et moitié');
  assert.deepEqual(p(1), [[0, 1], [1, 0]], 'un moteur arrêté à 1 % est fermé');
  assert.deepEqual(p(-20), [[0, 1], [1, 0]]); assert.deepEqual(p(140), [[8, 1], [7, 0]]);
  assert.match(CSS, /\.o-acces3d img \{[^}]*mix-blend-mode: plus-lighter; \}/, 'la somme des deux reste pleine');
  assert.match(html(Position3D, { objet: 'portail', pos: 1 }), /data-dessin="portail-ferme"/);
  assert.match(html(Position3D, { objet: 'portail', pos: 3 }), /data-dessin="portail-ouvert"/);
});

test('le glissement ne change une image que quand elle ne pèse rien, et finit sur la position dessinée', () => {
  for (const [de, vers] of [[0, 90], [100, 10], [90, 100], [30, 31], [40, 95], [62.5, 12.5]]) {
    const l = A.cheminAcces(de, vers);
    assert.equal(l.length, 2);
    for (const [i, points] of l.entries()) {
      assert.equal(points[0].part, 0); assert.ok(Math.abs(points.at(-1).part - 1) < 1e-9);
      points.slice(1).forEach((p, k) => {
        assert.ok(p.part >= points[k].part - 1e-9, 'dans l’ordre');
        if (p.rang !== points[k].rang) assert.ok(p.poids < 1e-6 && points[k].poids < 1e-6 && Math.abs(p.part - points[k].part) < 1e-9, de + ' → ' + vers + ' : une image change à vue');
      });
      const fin = A.couchesAcces(vers)[i];
      assert.ok(Math.abs(points.at(-1).poids - fin.poids) < 1e-6, 'le poids d’arrivée');
      if (fin.poids > 1e-6) assert.equal(points.at(-1).rang, fin.rang);
    }
    // À tout moment, les deux poids font un.
    l[0].forEach((p, k) => assert.ok(Math.abs(p.poids + l[1][k].poids - 1) < 1e-6 && Math.abs(p.part - l[1][k].part) < 1e-9));
  }
});

test('le navigateur joue le glissement : ni boucle de dessin, ni image cachée animée', () => {
  const d = lire('src', 'dessinacces.jsx');
  assert.ok(!/requestAnimationFrame|setInterval/.test(d), 'une image posée d’ici recalcule la page');
  assert.ok(d.includes("filter((im) => im.getClientRects().length)"), 'celles du thème affiché seulement');
  assert.ok(d.includes('im.animate(chemins[+im.dataset.couche], allure)'));
});

test('ADR 0426 : aucune règle ne cherche un style en ligne dans toute la page', () => {
  for (const f of ['index.css', 'prisme.css']) {
    const css = lire('src', f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/:has\(/g)) {
      let n = 1, i = m.index + 5; while (n && i < css.length) { if (css[i] === '(') n++; if (css[i] === ')') n--; i++; }
      assert.ok(!css.slice(m.index, i).includes('[style'), f + ' : ' + css.slice(m.index, i));
    }
  }
});

test('vingt images légères, une par objet, par état et par thème', () => {
  const D = join(RACINE, 'src', 'assets', 'acces'), F = readdirSync(D).sort();
  assert.equal(F.length, 20);
  for (const f of F) {
    assert.match(f, /^(serrure-(sorti|mi|rentre)|porte-(fermee|ouverte)|fenetre-(fermee|basculee|ouverte)|garage|portail)-(argent|graphite)\.webp$/);
    // Le garage et le portail portent neuf positions.
    assert.ok(statSync(join(D, f)).size < (/^(garage|portail)/.test(f) ? 100000 : 20000), f);
  }
});

test('le dessin laisse sa place au texte, et rétrécit sur la carte étroite', () => {
  assert.match(CSS, /\[data-objet="serrure"\] \{ --o-objet: 92px; \}/);
  assert.match(CSS, /\.o-ouverture \.o-ouv-sous \{ max-width: calc\(100cqi - var\(--o-objet\)\);/);
  assert.match(CSS, /@container \(width >= 188px\) \{\n {2}\.o-ouverture \.o-ouv-texte > :not\(\.o-gab-nom\) \{ max-width: calc\(100cqi - var\(--o-objet\)\); \}/);
  const etroit = CSS.slice(CSS.indexOf('@container (width < 188px) {\n  .o-acces-serrure'));
  for (const r of ['.o-acces-serrure { right: 2px; --o-acces-h: 82px; }', '.o-acces-haut { right: 2px; --o-acces-h: 62px; }', '.o-ouverture > .o-ouv-dessin { right: 2px; --o-acces-h: 60px; }',
    // La carte est elle-même le conteneur : la place se pose sur le texte, une règle `@container` ne touche pas la carte.
    '.o-ouverture .o-ouv-sous { --o-objet: 58px; }', '@container (width < 118px) {\n  .o-ouverture > .o-ouv-dessin { --o-acces-h: 48px; }', '.o-rmcard[data-objet="serrure"] :is(.o-gab-phrase, [data-phrase]) { max-width: calc(100cqi - 14px); }']) assert.ok(etroit.includes(r), r);
});

/* ─── L'icône qui tourne ─── */

test('la musique est un disque ; un écran, un film ou un jeu gardent leur image', () => {
  const d = (x) => L.enDisque({ classe: null, mtype: null, ...x });
  assert.ok(d({ mtype: 'music' }) && d({}) && d({ classe: 'speaker', mtype: 'podcast' }) && d({ mtype: 'channel' }), 'la radio d’une enceinte est un « channel »');
  assert.ok(!d({ classe: 'tv', mtype: 'music' }));
  for (const m of ['video', 'movie', 'tvshow', 'season', 'episode', 'game', 'app', 'image']) assert.ok(!d({ mtype: m }), m);
  assert.equal(L.enDisque(null), false);
});

test('la carte d’une enceinte : le disque tourne en lecture, s’arrête en pause', () => {
  const carte = (etat, a = {}) => html(RoomMediaCard, { id: 'media_player.essai', onOpen: () => {}, hass: hass('media_player.essai', etat,
    { supported_features: 21389, media_title: 'Titre', media_content_type: 'music', entity_picture: '/pochette.png', volume_level: .3, ...a }) });
  assert.match(carte('playing'), /class="o-disque" data-tourne=""/);
  assert.match(carte('paused'), /class="o-disque"(?! data-tourne)/);
  const tv = carte('playing', { device_class: 'tv' });
  assert.ok(!tv.includes('o-disque') && tv.includes('/pochette.png'), 'une télévision garde son image carrée');
  assert.ok(!carte('playing', { entity_picture: undefined }).includes('o-disque'), 'sans pochette, le glyphe');
});

test('la compacte prend le même disque', () => {
  assert.ok(lire('src', 'cartescustom', 'cartes.jsx').includes('<DisquePochette src={vd.l.art} tourne={vd.playing} />'));
});

test('un appareil en programme anime son icône, doucement ; fini, elle est immobile', () => {
  const c = { genre: 'electromenager', nom: 'Lave-linge', etat: 'sensor.linge' };
  const carte = (etat, chip) => html(CarteElectro, { c, hass: hass('sensor.linge', etat), nom: 'Lave-linge', chip, onOpen: () => {} });
  for (const chip of [false, true]) {
    assert.match(carte('run', chip), /class="o-ico-lent"/, 'en marche');
    for (const e of ['finished', 'pause', 'ready']) assert.ok(!carte(e, chip).includes('o-ico-lent'), e);
    assert.match(carte('finished', chip), /class="o-ico-fige"/);
  }
  assert.ok(!html(Ico, { name: 'washer', anime: true }).includes('class='), 'l’aperçu du choix d’une icône garde son rythme');
});

test('ce qui tourne se tait hors de l’écran, sous la veille et avec « Animations réduites »', async () => {
  const H = await import('../src/horsecran.js');
  assert.ok(H.ANIMATIONS_SUSPENDUES.includes('o-disque'));
  assert.match(CSS, /@keyframes o-disque \{/);
  assert.match(CSS, /\.o-disque \{[^}]*animation: o-disque 7s linear infinite paused/, 'arrêté tant qu’il ne joue pas');
  assert.match(CSS, /\.o-disque\[data-tourne\] \{ animation-play-state: running; \}/);
  assert.match(CSS, /\.loggia-ambient-on :is\(\.loggia-main, \.loggia-aside\) \.o-disque \{ animation-play-state: paused; \}/);
  assert.match(CSS, /html\.loggia-calme \.o-disque \{ animation: none; \}/);
  assert.match(CSS, /prefers-reduced-motion: reduce\) \{ \.o-disque \{ animation: none; \} \}/);
  assert.match(CSS, /\.o-ico-lent \[style\*="o-ic-spin"\] \{ animation-duration: 3s !important; \}/);
  // Le garage et le portail : sous « Animations réduites », de l'appareil ou de Loggia, le dessin saute à la dernière position connue.
  const d = lire('src', 'dessinacces.jsx');
  assert.ok(d.includes('const fixe = REDUCE_MOTION || lireCalme();') && d.includes('but = fixe ? ici : lent ? vers : ici;') && d.includes('if (fixe || de === but'));
});

test('le dessin ne pèse pas au démarrage', () => {
  assert.match(lire('src', 'cartes', 'acces.jsx'), /lazyRecharge\(\(\) => import\('\.\.\/dessinacces\.jsx'\), \{ decor: true \}\)/, 'un décor introuvable ne casse pas la carte');
  for (const f of ['generique.jsx', 'volet.jsx']) assert.ok(!lire('src', 'cartes', f).includes("from '../dessinacces.jsx'"), f);
});
