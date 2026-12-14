// La feuille de la page n'est plus redemandée par les morceaux chargés à la demande (10/12, ADR 0395).
//
// Mesuré le 10/12 sur un téléphone lent simulé : au premier `import()`, le navigateur retéléchargeait
// `index-<hash>.css` (109 Ko, vers 14,7 s) alors que `pack_frontend.py` l'avait déjà intégrée à la page. Vite la cite
// dans le `__vite__mapDeps` de chaque morceau ; son chargeur ne la reconnaît que par un `<link>`, que la page intégrée
// n'a plus. scripts/feuille_de_la_page.mjs l'ôte de ces listes après Vite.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARQUE, feuillesDeLaPage, greffonFeuilleDeLaPage, oterFeuillesDeLaPage } from '../scripts/feuille_de_la_page.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');

// Un morceau tel que Vite l'écrit : la liste en tête, puis des appels qui désignent ses cases par leur rang.
const MORCEAU = 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./a-AAAAAAAA.js","./index-PAGEPAGE.css",'
  + '"./b-BBBBBBBB.js","./b-BBBBBBBB.css"])))=>i.map(i=>d[i]);\n'
  + 'const x=()=>p(()=>import("./a-AAAAAAAA.js"),__vite__mapDeps([0,1]),import.meta.url);'
  + 'const y=()=>p(()=>import("./b-BBBBBBBB.js"),__vite__mapDeps([2,1,3]),import.meta.url);'
  + 'const z=()=>p(()=>import("./c-CCCCCCCC.js"),__vite__mapDeps([1]),import.meta.url);';

test('la feuille de la page sort des listes, les autres restent', () => {
  const sortie = oterFeuillesDeLaPage(MORCEAU, new Set(['index-PAGEPAGE.css']));
  assert.ok(!sortie.includes('index-PAGEPAGE.css'), 'la feuille de la page est encore citée');
  // La liste garde sa longueur : les rangs des autres cases ne bougent pas.
  assert.ok(sortie.includes('m.f=["./a-AAAAAAAA.js","","./b-BBBBBBBB.js","./b-BBBBBBBB.css"]'));
  assert.ok(sortie.includes('__vite__mapDeps([0])'));
  // La feuille propre à un morceau reste : la page ne la porte pas.
  assert.ok(sortie.includes('__vite__mapDeps([2,3])'));
  assert.ok(sortie.includes('__vite__mapDeps([])'));
});

test('un morceau sans liste, ou dont la liste ne se lit pas, ne bouge pas', () => {
  const feuilles = new Set(['index-PAGEPAGE.css']);
  assert.equal(oterFeuillesDeLaPage('export const a=1;', feuilles), 'export const a=1;');
  const calcule = 'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=[base+"index-PAGEPAGE.css"])))=>i;';
  assert.equal(oterFeuillesDeLaPage(calcule, feuilles), calcule);
  assert.equal(oterFeuillesDeLaPage(MORCEAU, new Set(['autre-ZZZZZZZZ.css'])), MORCEAU);
});

test('les feuilles de la page : celles de l’entrée et de ce qu’elle importe, pas celles d’un morceau à la demande', () => {
  const morceau = (fileName, extra) => ({ type: 'chunk', fileName, isEntry: false, imports: [], viteMetadata: { importedCss: new Set() }, ...extra });
  const bundle = {
    'assets/index-E.js': morceau('assets/index-E.js', { isEntry: true, imports: ['assets/vendor-V.js'], viteMetadata: { importedCss: new Set(['assets/index-PAGEPAGE.css']) } }),
    'assets/vendor-V.js': morceau('assets/vendor-V.js', { viteMetadata: { importedCss: new Set(['assets/vendor-VVVVVVVV.css']) } }),
    'assets/carte-C.js': morceau('assets/carte-C.js', { viteMetadata: { importedCss: new Set(['assets/carte-CCCCCCCC.css']) } }),
    'assets/index-PAGEPAGE.css': { type: 'asset', fileName: 'assets/index-PAGEPAGE.css' },
  };
  assert.deepEqual([...feuillesDeLaPage(bundle)].sort(), ['index-PAGEPAGE.css', 'vendor-VVVVVVVV.css']);
});

test('le greffon passe après Vite, et les deux constructions l’ont', () => {
  const greffon = greffonFeuilleDeLaPage();
  assert.equal(greffon.apply, 'build');
  // Vite écrit `__vite__mapDeps` dans son propre `generateBundle` : passer avant lui ne trouverait rien à ôter.
  assert.equal(greffon.generateBundle.order, 'post');
  const config = readFileSync(join(RACINE, 'vite.config.js'), 'utf8');
  assert.match(config, /^config\.plugins\.push\(greffonFeuilleDeLaPage\(\)\);$/m);
});

test('un morceau changé change de nom : jamais deux contenus sous un même nom', () => {
  // `assets/` est gardé 31 jours par le navigateur : un morceau d'hier, gardé sous un nom du jour, réclamerait la feuille
  // que le paquet ne livre plus. Seuls les morceaux qui chargent à la demande portent une liste, eux seuls changent de nom.
  const { augmentChunkHash } = greffonFeuilleDeLaPage();
  assert.equal(augmentChunkHash({ dynamicImports: ['assets/fiche-AAAAAAAA.js'] }), MARQUE);
  assert.equal(augmentChunkHash({ dynamicImports: [] }), undefined);
});

test('aucun morceau de la page livrée ne redemande la feuille intégrée', () => {
  const dossier = join(RACINE, 'custom_components', 'loggia', 'frontend', 'assets');
  const html = readFileSync(join(RACINE, 'custom_components', 'loggia', 'frontend', 'index.html'), 'utf8');
  // Ce que la page du jour finit par demander, de proche en proche (même parcours que pack_frontend.py).
  const vus = new Set();
  const aVoir = [...html.matchAll(/assets\/([A-Za-z0-9._-]+\.js)/g)].map((m) => m[1]);
  const fautifs = [];
  while (aVoir.length) {
    const f = aVoir.pop();
    if (vus.has(f) || !existsSync(join(dossier, f))) continue;
    vus.add(f);
    const texte = readFileSync(join(dossier, f), 'utf8');
    if (/["/]index-[A-Za-z0-9_-]+\.css"/.test(texte)) fautifs.push(f);
    aVoir.push(...[...texte.matchAll(/["'/]([A-Za-z0-9._-]+\.js)["']/g)].map((m) => m[1]));
  }
  assert.ok(vus.size > 10, 'la page livrée n’a pas pu être parcourue');
  assert.deepEqual(fautifs, [], 'ces morceaux redemandent la feuille que la page porte déjà — relancer `npm run build` puis le pack');
});
