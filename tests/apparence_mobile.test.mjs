// ─────────────────────────────────────────────────────────────────────────────
// Apparence : les thèmes par trois au téléphone ; plus de second bleu.
//
// Retour du 19/09 : « dans Apparence, sur mobile, je pense qu'il y a moyen
// d'afficher par 3 les thèmes ; les couleurs d'accent, le 2e bleu pas la
// peine, je sais pas ce qu'il fait là ».
// - Une carte de thème par rangée au téléphone : six thèmes descendaient sur
//   650 px. Trois par rangée, la carte s'adapte ; deux sous 350 px.
// - « Bleu » (#4f8cff) était l'accent du thème d'origine, déjà offert par la
//   pastille « Couleur du thème ». Celle-ci montre maintenant l'accent DU
//   THÈME : elle lisait l'accent courant, et un choix la teintait aussi.
// L'ordinateur et la tablette ne changent pas. Voir l'ADR 0051 (v3.56.3).
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const PAR = lire('src', 'views', 'parametres.jsx');
/* Le theme est sorti dans `src/theme.js` (27/09, audit point 9) : on relit
 * donc le monolithe ET ce qui en est parti. */
const APP = [MONOLITHE, lire('src', 'theme.js')].join(String.fromCharCode(10));
const CSS = lire('src', 'index.css');
const fonction = (src, nom) => {
  /* `export` tolere : le theme est sorti dans `src/theme.js` le 27/09, et ses
   * fonctions y sont exportees. Et l'introuvable rend une chaine VIDE, au lieu
   * de `slice(-1)` : cette aide rendait le DERNIER caractere du fichier, donc
   * une assertion qui echouait sans dire pourquoi. */
  let i = src.indexOf('\nfunction ' + nom + '(');
  if (i < 0) i = src.indexOf('\nexport function ' + nom + '(');
  if (i < 0) return '';
  return src.slice(i, src.indexOf('\n}\n', i) + 3);
};
// Le bloc des thèmes au téléphone (≤ 620 px).
const DEBUT_TEL = '@media (max-width: 620px) {\n  .grid-par-pal {';
const TEL = CSS.slice(CSS.indexOf(DEBUT_TEL), CSS.indexOf('\n}\n', CSS.indexOf(DEBUT_TEL)));

test('les couleurs d’accent : la couleur du thème, puis quatre teintes — plus de second bleu', () => {
  const m = PAR.match(/const ACCENTS = (\[.*\]);\n/);
  assert.ok(m, 'la liste des couleurs d’accent a changé de forme');
  const accents = JSON.parse(m[1].replace(/'/g, '"'));
  // ASSERTION MODIFIÉE (audit du 08/12, T14) : Cyan, Violet et Rouge sont les jetons du thème, plus des hex de Tailwind ;
  // un ancien choix est repris par `readLook`.
  assert.deepEqual(accents.map(a => a[0]), ['', 'var(--o-cyan)', 'var(--o-purple)', '#f5a524', 'var(--o-bad)']);
  // ASSERTION MODIFIÉE (audit du 09/12, T14) : les reprises d'un ancien accent (« Bleu », Cyan, Violet, Rouge) sont UNE table,
  // `REPRISE_ACCENTS`, hors de la fonction ; `readLook` la lit. Mêmes reprises qu'avant.
  const reprise = APP.match(/const REPRISE_ACCENTS = Object\.freeze\((\{[^}]*\})\);/);
  assert.ok(reprise, 'la table des reprises d’accent a disparu');
  assert.deepEqual(JSON.parse(reprise[1].replace(/'/g, '"')), { '#4f8cff': '', '#2dd4bf': 'var(--o-cyan)', '#a78bfa': 'var(--o-purple)', '#f87171': 'var(--o-bad)' },
    'un ancien accent garderait sa teinte en dur, ou un ancien « Bleu » resterait choisi sans pastille pour le dire');
  assert.ok(fonction(APP, 'readLook').includes('L.accent = REPRISE_ACCENTS[L.accent];'), '`readLook` ne reprend plus les anciens accents');
  assert.deepEqual(accents[0], ['', 'Du thème']);
});

test('la pastille « Couleur du thème » montre l’accent du thème, pas l’accent choisi', () => {
  assert.ok(PAR.includes("background: c || 'var(--o-accent-theme, var(--o-accent))'"), 'la pastille reprendrait la couleur choisie : deux pastilles pareilles');
  const look = fonction(APP, 'applyLook');
  const lu = look.indexOf("root.style.setProperty('--o-accent-theme', getComputedStyle(root).getPropertyValue('--o-accent').trim());");
  assert.ok(lu > 0, 'l’accent du thème n’est plus relevé');
  // Relevé AVANT que l'accent choisi ne le remplace, et après la purge du thème.
  assert.ok(lu < look.indexOf('  if (L.accent) {'), 'l’accent du thème est relevé après avoir été remplacé');
  assert.ok(APP.includes("'--o-accent', '--o-accent-rgb',"), '`--o-accent` n’est plus purgé au changement de thème');
});

/* TEST MODIFIÉ (29/12, ADR 0440) : la carte de thème est une tuile, la même à tous les formats (themestuiles.jsx). Sur une
 * fenêtre étroite, la grille reste par trois, par deux sous 350 px ; ce qui change là vit toujours dans ce bloc. */
test('au téléphone, les thèmes par trois — par deux sous 350 px', () => {
  assert.ok(CSS.indexOf(DEBUT_TEL) > 0, 'le bloc des thèmes au téléphone a changé de forme');
  assert.ok(TEL.includes('.grid-par-pal { grid-template-columns: repeat(3, minmax(0, 1fr)) !important;'), 'les thèmes ne passent plus par trois au téléphone');
  assert.ok(CSS.includes('@media (max-width: 350px) { .grid-par-pal { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; } }'));
  assert.doesNotMatch(CSS, /\.grid-par-pal \{ grid-template-columns: 1fr/, 'une carte par rangée est revenue');
  // Le nom sur deux lignes au plus, dans une tuile de cent pixels ; la coche reste, plus petite.
  assert.ok(TEL.includes('.o-theme-nom > span { white-space: normal;') && TEL.includes('-webkit-line-clamp: 2;'));
  assert.ok(TEL.includes('.o-theme-ok { top: -9px; right: -8px; width: 20px; height: 20px; }'));
  const TUILES = lire('src', 'views', 'themestuiles.jsx');
  for (const classe of ['o-theme', 'o-theme-nom', 'o-theme-ok', 'o-theme-pts', 'o-theme-pt']) {
    assert.ok(TUILES.includes('className="' + classe + '"'), classe + ' a disparu de la tuile de thème');
    assert.ok(CSS.includes('\n.' + classe + ' {'), classe + ' n’a plus de règle');
  }
});
