// ───────────────────────────────────────────────────────────
// Pas de bande derrière les chiffres de l'Accueil (01/01, ADR 0451). Une brume foncée — pâle en thème clair — passait derrière eux :
// sous la pluie, une barre d'un bord à l'autre. Ils tiennent maintenant par l'ombre de leurs lettres, qui ne s'affichait pas.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const css = lire('src', 'index.css');
const sansNotes = css.replace(/\/\*[\s\S]*?\*\//g, '');
const accueil = lire('src', 'accueil', 'dashboard.jsx');
const regle = (selecteur) => { const i = sansNotes.indexOf('\n' + selecteur + ' {'); assert.ok(i >= 0, selecteur + ' : règle absente'); return sansNotes.slice(i, sansNotes.indexOf('}', i)); };

test('rien ne se pose derrière le nom et les chiffres : ni brume, ni voile, dans aucun thème', () => {
  assert.doesNotMatch(sansNotes, /\.o-banniere::(before|after)/);
  assert.doesNotMatch(sansNotes, /--o-brume|--o-bord-page/);
  assert.doesNotMatch(regle('main.o-ciel-la .o-banner-metrics'), /background/);
});

test('l’ombre est posée sur la tuile elle-même : un bouton n’hérite pas de celle de sa rangée', () => {
  // Les tuiles sont bien des boutons, enfants directs de la rangée.
  const rangee = accueil.slice(accueil.indexOf('const contenu = (icone, valeur'), accueil.indexOf('className="o-banner-metrics"'));
  assert.ok((rangee.match(/<button type="button" key="\w+" className="o-tuile-hero/g) || []).length >= 6);
  assert.match(regle('main.o-ciel-la .o-banner-metrics > button'), /text-shadow: var\(--o-ombre-rangee\);/);
  assert.match(regle('main.o-ciel-la .o-banner-metrics > button i'), /text-shadow: var\(--o-ombre-picto\);/);
  // Foncée sous du blanc, blanche sous de l'encre : la seconde ne vaut pas sous un ciel sombre, où le thème clair écrit en blanc.
  assert.match(regle('main.o-ciel-la .o-banner-metrics'), /--o-ombre-rangee: 0 1px 2px rgba\(8, 12, 20, /);
  assert.match(regle('html.loggia-light main.o-ciel-la:not(.o-ciel-sombre) .o-banner-metrics'), /--o-ombre-rangee: var\(--o-halo-ciel\);/);
  assert.match(sansNotes, /:root \{[^}]*--o-halo-ciel: 0 1px 2px rgba\(255, 255, 255, /);
});

test('la rangée défile, donc coupe ce qui dépasse : sa marge intérieure laisse la place de l’ombre, sans rien déplacer', () => {
  const r = regle('main.o-ciel-la .o-banner-metrics');
  const px = (nom) => Number(r.match(new RegExp('[ ;{]' + nom + ': (-?\\d+)(?:px)?[ ;]'))[1]);
  assert.ok(accueil.includes(`className="o-banner-metrics" style={{ position: 'relative', display: 'flex', gap: 10, marginTop: 10, overflowX: 'auto', paddingBottom: 2 }}`));
  assert.equal(px('margin-top') + px('padding-top'), 10, 'en haut, la même place qu’avant');
  assert.equal(px('margin-bottom') + px('padding-bottom'), 2, 'en bas aussi');
  assert.ok(px('padding-top') >= 10 && px('padding-bottom') >= 10);
  assert.match(r, /margin-top: 0 !important;.*padding-bottom: 10px !important;/, 'le style en ligne l’emporterait');
  // Le bandeau ne coupe pas non plus l'ombre du nom.
  assert.match(regle('main.o-ciel-la .o-banniere'), /overflow: visible !important;/);
});

test('en clair, sur un ciel de jour, tout le bandeau prend l’encre pleine et le même halo : sous la pluie, l’encre adoucie se perdait', () => {
  const clair = (fin) => regle('html.loggia-light main.o-ciel-la ' + fin);
  assert.match(clair('.o-greet-facts'), /color: var\(--o-text\) !important;/);
  assert.match(clair('.o-greet-name'), /color: var\(--o-text\) !important;/);
  assert.match(clair('.o-banner-metrics span'), /color: var\(--o-text\) !important;/);
  assert.match(sansNotes, /\.o-greet-hi,\nhtml\.loggia-light main\.o-ciel-la \.o-greet-facts,\nhtml\.loggia-light main\.o-ciel-la \.o-greet-name \{ text-shadow: var\(--o-halo-ciel\); \}/);
});
