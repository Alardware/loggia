// ─────────────────────────────────────────────────
// Deux textes mal lisibles vus en essayant le thème Brume (14/12).
//
// 1. Le chiffre des notifications non lues, blanc sur `--o-bad` : trop peu
//    de contraste en thème sombre. Il prend le rouge qui porte du blanc,
//    `--o-bad-fond` (contraste.js, couvert par audit_themes_1311_moteur, M5),
//    comme les boutons armés — de même que le bandeau d'alerte, qui écrivait
//    du blanc de 12 px sur le même rouge.
// 2. La nuit, en thème clair, sous un fond dégradé (Saphir, Acier, Brume), la
//    ligne « Favoris » — et « Épinglez un appareil depuis sa fiche » — tombait
//    sur le fondu déjà clair du ciel masqué et s'écrivait en blanc dessus.
// ─────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE } from './monolithe.mjs';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');

test('le chiffre des notifications non lues se lit, au PC comme au tactile', () => {
  const pastille = /<span aria-hidden="true" style=\{\{ position: 'absolute'[^}]*?background: '([^']+)', color: '#fff'[^}]*\}\}>\{nbNonVues > 9 \? '9\+' : nbNonVues\}<\/span>/;
  for (const f of [['src', 'chrome', 'entete.jsx'], ['src', 'chrome', 'barrelaterale.jsx']]) {
    const m = lire(...f).match(pastille);
    assert.ok(m, f.join('/') + ' : la pastille du nombre a changé de forme');
    assert.equal(m[1], 'var(--o-bad-fond)', f.join('/') + ' : le chiffre blanc est retombé sur le rouge qui écrit');
  }
});

test('le bandeau d’alerte écrit son blanc sur le rouge qui le porte', () => {
  assert.ok(/const BANDEAU_ALERTE = \{[^}]*background: 'var\(--o-bad-fond\)', color: '#fff'/.test(MONOLITHE), 'le bandeau d’alerte est retombé sur `--o-bad`');
});

test('sous un ciel masqué, le blanc de nuit s’arrête là où le ciel est encore sombre', () => {
  const hote = lire('src', 'wx3d.jsx');
  assert.ok(hote.includes("const cs = getComputedStyle(ciel), masque = (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none';"), 'le ciel ne regarde plus s’il est masqué');
  // ASSERTION MODIFIÉE (26/12, ADR 0429) : le ciel en volume dit lui-même où il s'éclaircit ; la plus haute des deux limites vaut.
  assert.ok(hote.includes('const part = Math.min(masque ? 0.72 : 0.85, Number(gl && gl.dataset.bas) || 1), limSombre = c.top + c.height * part;'), 'la limite du blanc sous un ciel masqué a bougé');
  // Les titres de jour gardent leur limite de 85 % ; sans masque, rien ne change.
  assert.ok(hote.includes("l.classList.toggle('o-ciel-titre', (r.top + r.bottom) / 2 < lim)"), 'les titres posés sur le ciel ne sont plus repérés');
  // Le masque part de 58 % : 72 % reste dans la part encore sombre du ciel.
  assert.ok(lire('src', 'index.css').includes('mask-image: linear-gradient(180deg, #000 0%, #000 58%, rgba(0,0,0,.86) 66%, rgba(0,0,0,.62) 74%'), 'le masque du ciel a changé : remesurer la limite de 72 %');
});

// ASSERTIONS MODIFIÉES (27/12, U36, ADR 0431) : `<main>` porte la classe du ciel ; plus aucune règle ne la cherche dans la page.
test('dans le fondu, la ligne garde l’encre du thème et son halo clair', () => {
  const css = lire('src', 'index.css');
  assert.ok(css.includes('html.loggia-light main.o-ciel-sombre .o-ciel-titre.o-sur-ciel { --o-ciel-encre: var(--o-bg); --o-ciel-encre2: var(--o-bg); --o-ciel-halo: var(--o-text); }'), 'l’encre claire de nuit ne se limite plus au ciel sombre');
  assert.ok(!css.includes('html.loggia-light main.o-ciel-sombre .o-ciel-titre {'), 'l’encre claire de nuit vaut de nouveau pour toute ligne sur le ciel, fondu compris');
});
