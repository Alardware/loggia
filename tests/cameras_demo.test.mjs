// ─────────────────────────────────────────────────────────────────────────────
// Les caméras de la démo en ligne montrent une image (ADR 0416) — et rien de cela
// ne part dans le paquet HACS : ni les images, ni le composant qui les affiche.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { monter } from './crochets.mjs';
import { brancherCameras } from '../scripts/cameras_demo.mjs';

register('./jsx-hooks.mjs', import.meta.url);
const { CameraDemo } = await import('../site/_cameras.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const camera = lire('src', 'camera.jsx');
const composant = lire('site', '_cameras.jsx');

/** Tous les éléments d'un arbre rendu, à plat. */
const aplatir = (n) => (Array.isArray(n) ? n.flatMap(aplatir) : n && typeof n === 'object' ? [n, ...aplatir(n.props && n.props.children)] : []);
const rendu = (props) => { const h = monter(CameraDemo, props); const e = aplatir(h.arbre); h.demonter(); return e; };

test('le greffon met les images là où la démo ne montrait rien, et s’arrête si le repère disparaît', () => {
  const apres = brancherCameras(camera, '/x/_cameras.jsx');
  assert.ok(apres.startsWith('import { CameraDemo } from "/x/_cameras.jsx";\n'));
  assert.ok(apres.includes("if (mode === 'off') return <CameraDemo haid={haid} online={online} "));
  assert.ok(!apres.includes("if (mode === 'off') return null;"));
  assert.throws(() => brancherCameras('rien', '/x'), /a changé/);
});

test('seule la construction « demo » porte le greffon ; src/ n’en sait rien', () => {
  const vite = lire('vite.config.js');
  assert.ok(vite.includes("if (mode === 'demo') config.plugins.push(greffonCamerasDemo());"));
  assert.equal(vite.split('greffonCamerasDemo()').length - 1, 1);
  assert.ok(!camera.includes('CameraDemo'));
  assert.ok(!existsSync(join(RACINE, 'public', 'cameras')), 'public/ partirait dans le paquet HACS');
  // Un changement du greffon seul republie la démo.
  assert.ok(lire('.github', 'workflows', 'demo.yml').includes("- 'scripts/cameras_demo.mjs'"));
});

test('chaque caméra en ligne de la démo a son image, nommée ; l’entrée est un film muet qui ne boucle pas', () => {
  const demo = lire('src', 'demo.js');
  const enLigne = [...demo.matchAll(/haid: '(camera\.\w+)', online: true/g)].map((m) => m[1]);
  assert.deepEqual(enLigne, ['camera.entree', 'camera.garage', 'camera.terrasse']);
  for (const haid of enLigne) {
    const e = rendu({ haid, online: true, dit: 'Caméra X' }).find((n) => n.type === 'img' || n.type === 'video');
    assert.ok(e, haid);
    assert.equal(e.props.alt || e.props['aria-label'], 'Caméra X');
    assert.ok(existsSync(join(RACINE, 'site', e.props.src)), e.props.src);
    if (haid !== 'camera.entree') continue;
    assert.equal(e.type, 'video');
    assert.equal(e.props.muted, true); assert.equal(e.props.playsInline, true); assert.ok(!e.props.loop);
    assert.ok(existsSync(join(RACINE, 'site', e.props.poster)));
  }
});

test('moins d’animations : l’entrée est une image, pas un film', () => {
  const avant = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  try {
    const e = rendu({ haid: 'camera.entree', online: true, dit: 'x' });
    assert.ok(e.some((n) => n.type === 'img' && n.props.src === './cameras/entree.webp'));
    assert.ok(!e.some((n) => n.type === 'video'));
  } finally { if (avant === undefined) delete globalThis.matchMedia; else globalThis.matchMedia = avant; }
});

test('hors ligne ou inconnue : rien, le fond de la tuile reste', () => {
  assert.equal(rendu({ haid: 'camera.entree', online: false, dit: 'x' }).length, 0);
  assert.equal(rendu({ haid: 'camera.autre', online: true, dit: 'x' }).length, 0);
});

test('les images restent légères, et toutes servent', () => {
  const dossier = join(RACINE, 'site', 'cameras');
  const noms = readdirSync(dossier);
  assert.ok(noms.reduce((s, n) => s + statSync(join(dossier, n)).size, 0) < 450 * 1024);
  for (const n of noms) assert.ok(composant.includes(n) || composant.includes("'" + n.replace('.webp', '') + "'"), 'inutilisée : ' + n);
});
