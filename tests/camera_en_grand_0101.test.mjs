/* Une caméra s'affiche en grand (01/01, ADR 0449 ; règle 81 du guide).
 *
 * Le ⤢ ouvrait une fiche où l'image avait la taille de la tuile. Ici : ce que l'appui ouvre, la forme du cadre, le lecteur qu'on
 * déplace sans le couper, et ce que la feuille de style promet aux trois formats. Le trajet complet — une seule connexion pour huit
 * allers-retours, la vidéo qui continue — a été joué dans un vrai navigateur, sur une liaison WebRTC simulée. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { gesteCamera, poserFlux } = await import('../src/camflux.jsx');
const { formeImage, ficheUtile } = await import('../src/camgrand.jsx');
const { CameraTile, tuileCamera } = await import('../src/cartescustom/cartes.jsx');
const { CvCamera } = await import('../src/cartescustom/galerie.jsx');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = (type, props) => renderToStaticMarkup(createElement(type, props));

test('un appui montre la caméra en grand ; sans image, sa fiche', () => {
  assert.equal(gesteCamera({ online: true }), 'grand');
  assert.equal(gesteCamera({}), 'grand', 'une caméra dont on ne sait rien est tentée');
  assert.equal(gesteCamera({ online: false }), 'fiche', 'hors ligne : la fiche dit pourquoi');
  assert.equal(gesteCamera({ online: true, prive: true }), 'fiche', 'privée : la fiche rouvre l’objectif');
  assert.equal(gesteCamera({ online: true, enFiche: true }), 'grand', 'la tuile de la fiche s’agrandit aussi');
  assert.equal(gesteCamera({ online: false, enFiche: true }), null, 'la fiche ne s’ouvre pas dans elle-même');
});

test('la tuile : le ⤢ seulement quand il y a une image à agrandir', () => {
  const hass = { states: { 'camera.cour': { state: 'idle', attributes: {} } } };
  const tuile = (cam, props) => html(CameraTile, { c: tuileCamera({ name: 'Cour', haid: 'camera.cour', ...cam }, 0, hass), ...props });
  const enLigne = tuile({ online: true });
  assert.match(enLigne, /aria-label="Agrandir Cour"/);
  assert.match(enLigne, /o-camzoom/);
  assert.match(enLigne, /aria-label="Caméra Cour, en direct"/, 'la vidéo porte le nom de sa caméra');
  const coupee = tuile({ online: false });
  assert.match(coupee, /aria-label="Agrandir Cour"/, 'l’appui ouvre la fiche');
  assert.doesNotMatch(coupee, /o-camzoom/, 'mais rien ne promet une image');
  assert.match(tuile({ online: true }, { enFiche: true }), /o-camzoom/);
  assert.doesNotMatch(tuile({ online: false }, { enFiche: true }), /aria-label="Agrandir Cour"|o-camzoom/);
});

test('la carte caméra d’une vue personnelle suit la même règle', () => {
  const hass = (state) => ({ connection: {}, states: { 'camera.cour': { state, attributes: { friendly_name: 'Cour' } } } });
  const src = lire('src/cartescustom/galerie.jsx');
  assert.ok(src.includes("const geste = vivant ? gesteCamera({ online, prive }) : 'fiche';") && src.includes('onClick={() => setOuvert(geste)}'));
  assert.match(html(CvCamera, { id: 'camera.cour', hass: hass('idle') }), /aria-label="Agrandir Cour"/);
  assert.match(html(CvCamera, { id: 'camera.cour', hass: hass('unavailable') }), /Hors ligne/);
});

test('le cadre prend la forme de l’image reçue, et n’en rogne rien', () => {
  const v = (l, h, display = 'block') => ({ videoWidth: l, videoHeight: h, style: { display } });
  assert.equal(formeImage([v(1920, 1080)]), 1920 / 1080);
  assert.equal(formeImage([v(1200, 1600)]), 0.75, 'une sonnette filme en hauteur');
  assert.equal(formeImage([v(1920, 1080, 'none'), { naturalWidth: 640, naturalHeight: 480, style: { display: 'block' } }]), 640 / 480, 'le lecteur caché ne compte pas');
  assert.equal(formeImage([v(0, 0)]), null, 'rien encore : on ne devine pas');
  assert.equal(formeImage([]), null);
  assert.equal(formeImage([v(10000, 10)]), 4, 'une forme absurde reste regardable');
});

test('le lecteur se déplace ; la vidéo qui jouait continue, celle qui était arrêtée le reste', () => {
  const joue = { paused: false, relancee: 0, play() { this.relancee++; this.paused = false; return Promise.resolve(); } };
  const arretee = { paused: true, relancee: 0, play() { this.relancee++; } };
  const hote = { parentNode: null, querySelectorAll: () => [joue, arretee] };
  // Le navigateur met en pause ce qu'on retire de la page.
  const place = (nom) => ({ nom, appendChild(n) { n.parentNode = this; joue.paused = true; } });
  const tuile = place('tuile'), grand = place('grand');
  poserFlux(hote, grand);
  assert.equal(hote.parentNode, grand);
  assert.equal(joue.relancee, 1, 'relancée');
  assert.equal(arretee.relancee, 0, 'laissée à l’arrêt');
  poserFlux(hote, grand);
  assert.equal(joue.relancee, 1, 'déjà là : rien ne bouge');
  poserFlux(hote, tuile);
  assert.equal(hote.parentNode, tuile);
  poserFlux(hote, null);
  assert.equal(hote.parentNode, tuile, 'une tuile partie ne fait pas tomber la vue');
});

test('un seul lecteur par caméra : ni la tuile, ni la vue en grand n’en dessinent un second', () => {
  const flux = lire('src/camflux.jsx');
  assert.equal(flux.split('<CamLive ').length, 2, 'le lecteur, une fois');
  for (const f of ['src/camgrand.jsx', 'src/cartescustom/cartes.jsx', 'src/cartescustom/galerie.jsx']) assert.ok(!lire(f).includes('<CamLive '), f);
  assert.ok(flux.includes('lazyRecharge(() => import(\'./camgrand.jsx\'))'), 'la vue en grand se charge au premier appui');
});

test('le bouton de la fiche ne se montre que si elle a quelque chose à dire', () => {
  const index = (meta) => ({ entityMeta: new Map(Object.entries(meta)) });
  const seule = index({ 'camera.cour': { deviceId: 'd', platform: 'autre' } });
  assert.equal(ficheUtile(seule, null, { 'camera.cour': { state: 'idle', attributes: {} } }, 'camera.cour'), false);
  const s = lire('src/camgrand.jsx');
  assert.ok(s.includes('cameraModes(index, S, haid).length > 0 || !!positionsDe(index, S, haid) || detecteursHeure(index, S, haid, cam).length > 0'), 'ses modes, ses positions, sa dernière heure');
  assert.ok(s.includes('{fiche && <button type="button" onClick={onFiche}'));
});

test('la vue en grand tient ce qu’une feuille promet : nommée, Échap, Retour, page endormie, clavier rendu', () => {
  const s = lire('src/camgrand.jsx');
  for (const [quoi, morceau] of Object.entries({
    'un dialogue nommé': "role=\"dialog\" aria-label={nom || tr('Caméra')}",
    'Échap': "if (e.key === 'Escape') { fermer(); return; }",
    'le bouton Retour': 'useCoucheRetour(true, fermer);',
    'la page endormie': 'inerterAutour(voile.current)',
    'le clavier rendu': 'rendreFocus(avant, feuille)',
    'le retour à l’accueil la ferme': 'window.addEventListener(FERMER_TOUT, surFermer)',
    'un appui à côté': 'if (!cadre.current.contains(e.target)) fermer();',
    'dans <body>, hors des cartes animées': '</div>, document.body);',
  })) assert.ok(s.includes(morceau), quoi);
  assert.ok(s.indexOf('reveiller(); rendreFocus') > 0, 'la page se réveille avant de reprendre le clavier');
});

test('le son allumé en grand se coupe en fermant ; celui de la tuile reste', () => {
  const s = lire('src/camcommandes.jsx');
  assert.ok(s.includes('allumeEnGrand.current = grand && !ecoute;'));
  assert.ok(s.includes('if (grand || !allumeEnGrand.current) return;'));
});

test('la feuille de style : la fenêtre, tout l’écran au téléphone, couchée s’il est debout', () => {
  const css = lire('src/index.css'), d = css.indexOf('/* ── Une caméra en grand'), bloc = css.slice(d, css.indexOf('@keyframes spin {', d));
  assert.ok(d > 0);
  const cadre = /\.o-camgrand-cadre \{([^}]*)\}/.exec(bloc)[1];
  assert.match(cadre, /--bord: 48px/, '24 px autour');
  assert.match(cadre, /aspect-ratio: var\(--forme\)/, 'la forme de l’image : rien n’est rogné');
  assert.ok(cadre.indexOf('100vh') < cadre.indexOf('100dvh'), 'un navigateur ancien garde une taille');
  const tel = bloc.slice(bloc.indexOf('@media (max-width: 760px), (max-height: 500px)'));
  assert.match(tel, /html\.loggia-tactile \.o-camgrand-cadre \{ --bord: 0px; border-radius: 0; \}/, 'bord à bord');
  assert.match(tel, /orientation: portrait\) \{\s*html\.loggia-tactile \.o-camgrand-cadre\.large \{[^}]*rotate\(90deg\)/, 'couchée');
  assert.match(tel, /\.large \[data-croix\] \{ order: -1; \}/, 'la croix en haut à droite du téléphone debout');
  for (const r of bloc.matchAll(/rotate\(90deg\)/g)) assert.ok(bloc.lastIndexOf('loggia-tactile', r.index) > bloc.lastIndexOf('}', bloc.lastIndexOf('{', r.index)), 'jamais sur un ordinateur');
  assert.match(bloc, /html\.loggia-tactile :is\(\.o-camgrand-haut button, \.o-camgrand \.o-camson\) \{ width: 44px !important; height: 44px !important; \}/, '44 px sous le doigt');
});
