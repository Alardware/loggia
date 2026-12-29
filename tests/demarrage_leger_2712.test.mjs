/* Le démarrage ne porte que ce que l'Accueil montre (27/12, ADR 0433).
 *
 * La borne de poids (lot14_chargement.test.mjs) se mesure sur la page CONSTRUITE : un import de trop s'y noie dans la marge. Ici,
 * on suit les imports statiques depuis l'amorce : une vue sortie du démarrage n'y revient pas par une fonction empruntée. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const lire = (p) => readFileSync(join(SRC, p), 'utf8').replace(/\r\n/g, '\n');
const court = (p) => relative(SRC, p).split(sep).join('/');

/** Tout ce qu'un module charge avec lui : ses imports et ses ré-exports statiques, de proche en proche. `import()` n'en est pas. */
function charges(depart) {
  const vus = new Map(), pile = [[join(SRC, depart), null]];
  while (pile.length) {
    const [p, par] = pile.pop();
    if (vus.has(p)) continue;
    vus.set(p, par);
    if (!/\.jsx?$/.test(p)) continue;
    const texte = readFileSync(p, 'utf8');
    for (const m of texte.matchAll(/^(?:import|export)\b(?:[^;'"]*?\bfrom)?\s*['"](\.[^'"]+)['"]/gm)) {
      const cible = join(dirname(p), m[1].split('?')[0]);
      if (existsSync(cible)) pile.push([cible, p]);
    }
  }
  return new Map([...vus].map(([p, par]) => [court(p), par && court(par)]));
}

test('le démarrage ne charge aucun écran que l’Accueil ne montre pas', () => {
  const boot = charges('boot.jsx');
  // Le relevé marche : l'application, l'Accueil, la vue d'une pièce — l'appui le plus fréquent — y sont bien.
  for (const p of ['App.jsx', 'accueil/dashboard.jsx', 'vues/piece.jsx', 'vues/simples.jsx', 'cartes/chauffage.jsx', 'quitterreglages.js']) assert.ok(boot.has(p), p + ' manque au relevé');
  const dehors = ['vues/objets.jsx', 'vues/scenarios.jsx', 'reglagesindex.js', 'edition/feuilles.jsx', 'chrome/recherche.jsx', 'scenes.jsx',
    'views/energie.jsx', 'views/securite.jsx', 'views/systeme.jsx', 'views/parametres.jsx'];
  for (const p of dehors) {
    assert.ok(existsSync(join(SRC, p)), p + ' : fichier disparu, la garde ne garde plus rien');
    assert.ok(!boot.has(p), p + ' est revenu au démarrage, tiré par ' + boot.get(p));
  }
});

test('Objets et Scénarios : un squelette sous l’en-tête en attendant, la vue d’un coup une fois préparée', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
  register('./jsx-hooks.mjs', import.meta.url);
  if (typeof globalThis.requestAnimationFrame !== 'function') { globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16); globalThis.cancelAnimationFrame = (id) => clearTimeout(id); }
  const V = await import('../src/vues/simples.jsx');
  const rendre = (vue) => renderToStaticMarkup(createElement(vue, { hass: { states: {} }, onNav() {}, filtre: null, edit: false, onEnt: null }));
  for (const nom of ['ObjetsView', 'ScenariosView']) {
    const avant = rendre(V[nom]);
    assert.ok(avant.includes('loggia-main') && avant.includes('o-squelette') && avant.includes('aria-busy="true"'), nom + ' : l’attente a la forme de ce qui arrive');
    await V[nom].preparer();
    const apres = rendre(V[nom]);
    assert.ok(!apres.includes('aria-busy="true"'), nom + ' : préparée, elle ne repasse pas par son repli');
    assert.equal((apres.match(/<main/g) || []).length, 1, nom + ' : un seul <main>, celui de la vue');
  }
});

test('changer de composant en route perdrait le filtre choisi : le choix se fait au montage', () => {
  const s = lire('vues/simples.jsx');
  assert.ok(s.includes('const [Contenu] = useState(() => prete || Attendue);'));
  assert.ok(s.includes('const Attendue = lazyRecharge(charger);'), 'le premier appui garde la garde des pages périmées (ADR 0145)');
});
