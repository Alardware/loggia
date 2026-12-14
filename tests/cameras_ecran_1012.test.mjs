// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Une caméra hors de l'écran ne consomme plus rien (rapidité sur appareils lents, 10/12, ADR 0398, P11b).
//
// `useALEcran` suit la place de la caméra (IntersectionObserver) : la vignette s'arrête dès que la caméra sort de
// l'écran, le direct après la grâce de la veille (30 s) ; une caméra jamais venue à l'écran ne négocie rien ; sans
// observateur, tout reste comme avant. `HaImage` ne télécharge plus rien quand `actif` est faux.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { monter, horlogeFausse } from './crochets.mjs';
import { GRACE_DIRECT } from '../src/regard.js';

register('./jsx-hooks.mjs', import.meta.url);
const { useALEcran, HaImage } = await import('../src/camera.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');

/* Un IntersectionObserver de poche : chaque instance garde son rappel, ses cibles et ses options. */
function observateurFaux() {
  const instances = [];
  const avant = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb, options) { this.cb = cb; this.options = options; this.cibles = []; this.coupe = false; instances.push(this); }
    observe(el) { this.cibles.push(el); }
    disconnect() { this.coupe = true; }
    voir(dedans) { this.cb([{ isIntersecting: dedans, target: this.cibles[0] }]); }
  };
  return { instances, restaurer() { if (avant === undefined) delete globalThis.IntersectionObserver; else globalThis.IntersectionObserver = avant; } };
}

const Sonde = ({ el, grace }) => useALEcran(el, grace);

test('sans IntersectionObserver, la caméra est toujours à l’écran : rien ne change', () => {
  const h = monter(Sonde, { el: {}, grace: GRACE_DIRECT });
  assert.equal(h.arbre, true);
  h.demonter();
});

test('la vignette suit l’écran tout de suite ; une caméra jamais vue ne part pas', () => {
  const io = observateurFaux();
  try {
    const el = { nom: 'cadre' };
    const h = monter(Sonde, { el, grace: 0 });
    assert.equal(h.arbre, false, 'pas encore vue : rien ne se télécharge avant le premier relevé');
    assert.equal(io.instances.length, 1);
    assert.deepEqual(io.instances[0].cibles, [el]);
    assert.equal(io.instances[0].options.rootMargin, '100px 0px', 'un peu avant d’arriver, pour que l’image soit là');
    io.instances[0].voir(true); h.rendre();
    assert.equal(h.arbre, true);
    io.instances[0].voir(false); h.rendre();
    assert.equal(h.arbre, false, 'sortie de l’écran : la vignette s’arrête aussitôt');
    h.demonter();
    assert.equal(io.instances[0].coupe, true, 'démontée, elle ne suit plus rien');
  } finally { io.restaurer(); }
});

test('le direct tient la grâce de la veille : un défilement rapide ne coupe rien, une absence longue coupe', () => {
  const io = observateurFaux();
  const horloge = horlogeFausse();
  horloge.installer();
  try {
    const h = monter(Sonde, { el: {}, grace: GRACE_DIRECT });
    const o = io.instances[0];
    o.voir(false); h.rendre();
    assert.equal(h.arbre, false, 'jamais vue : pas de grâce, aucune session ne s’ouvre pour une caméra plus bas dans la page');
    o.voir(true); h.rendre();
    assert.equal(h.arbre, true);
    o.voir(false); h.rendre();
    horloge.avancer(GRACE_DIRECT - 1); h.rendre();
    assert.equal(h.arbre, true, 'pendant la grâce, le direct reste ouvert');
    o.voir(true); h.rendre();
    horloge.avancer(GRACE_DIRECT); h.rendre();
    assert.equal(h.arbre, true, 'revenue avant l’échéance : rien n’a été coupé');
    o.voir(false); h.rendre();
    horloge.avancer(GRACE_DIRECT); h.rendre();
    assert.equal(h.arbre, false, 'absente plus que la grâce : le direct se ferme');
    o.voir(true); h.rendre();
    assert.equal(h.arbre, true, 'de retour : il repart');
    o.voir(false); h.rendre();
    h.demonter();
    assert.equal(horloge.attentes().length, 0, 'démontée pendant la grâce : plus aucune minuterie');
  } finally { horloge.restaurer(); io.restaurer(); }
});

test('HaImage : hors de l’écran, plus aucune vignette ne se télécharge ; de retour, une part aussitôt', async () => {
  const appels = [];
  const fetchAvant = globalThis.fetch;
  const urlAvant = globalThis.URL.createObjectURL;
  const horloge = horlogeFausse();
  horloge.installer();
  globalThis.fetch = (url) => { appels.push(url); return Promise.resolve({ ok: true, blob: () => Promise.resolve('octets') }); };
  globalThis.URL.createObjectURL = () => 'blob:vignette';
  try {
    const hass = { auth: { data: { access_token: 'jeton-de-test' } } };
    const h = monter(HaImage, { hass, haid: 'camera.entree', refreshMs: 2000, actif: false });
    assert.equal(appels.length, 0, 'jamais à l’écran : rien');
    assert.equal(horloge.intervalles().length, 0);
    h.proprietes({ actif: true });
    assert.equal(appels.length, 1, 'à l’écran : une vignette tout de suite');
    assert.equal(horloge.intervalles().length, 1);
    h.proprietes({ actif: false });
    assert.equal(horloge.intervalles().length, 0, 'sortie de l’écran : la boucle s’arrête');
    horloge.avancer(10000);
    assert.equal(appels.length, 1);
    h.demonter();
  } finally {
    horloge.restaurer();
    globalThis.fetch = fetchAvant;
    globalThis.URL.createObjectURL = urlAvant;
  }
});

test('CamLive suit sa place : le cadre est observé, le direct après la grâce, la vignette tout de suite', () => {
  const cam = lire('src', 'camera.jsx');
  assert.ok(cam.includes("<span ref={setCadre} aria-hidden=\"true\" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />"),
    'un repère toujours affiché : la vidéo et l’image en `display: none` ne coupent jamais l’écran');
  assert.ok(cam.includes('const vueVignette = useALEcran(cadre, 0);') && cam.includes('const vueDirect = useALEcran(cadre, GRACE_DIRECT);'));
  assert.ok(cam.includes('const regardee = useRegard(GRACE_DIRECT) && vueDirect;'));
  assert.equal((cam.match(/kind="camera" alt=\{dit\} actif=\{vueVignette\} \/>/g) || []).length, 2, 'les deux vignettes de CamLive suivent l’écran');
});
