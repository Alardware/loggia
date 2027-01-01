// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Le guide de l'interface (21/11, son « Oui, rédige-le » sur la planche) : docs/guide-ux.md.
//
// Le guide cite des composants, des jetons, des décisions et des tests. Ce test vérifie qu'ils existent encore : un
// composant renommé, une décision déplacée ou un test retiré fait échouer la suite, et le guide se corrige avec — sinon
// il finirait par mentir sans que personne le voie.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const guide = lire('docs', 'guide-ux.md');

// Les règles : « ### N. Titre », jusqu'à la suivante.
const REGLES = guide.split(/\n(?=### \d+\. )/).filter(b => /^### \d+\. /.test(b))
  .map(b => ({ n: Number(/^### (\d+)\. /.exec(b)[1]), texte: b }));
// Le paragraphe « Tenu par » d'une règle, qui peut tenir sur deux lignes.
const tenuPar = (texte) => { const m = /\*\*Tenu par\.\*\* ([\s\S]*?)(?:\n\n|\n---|$)/.exec(texte); return m ? m[1] : ''; };
const TOUS = REGLES.map(r => tenuPar(r.texte)).join('\n');

// ASSERTION MODIFIÉE (21/11, ADR 0387) : 45 -> 46, « une commande n'apparaît que si l'entité la publie ».
// ASSERTION MODIFIÉE (10/12, ADR 0396) : 46 -> 47, « une attente a la forme de ce qui arrive ».
// ASSERTION MODIFIÉE (10/12, ADR 0397) : 47 -> 48, « ce qu'on touche répond d'abord ».
// ASSERTION MODIFIÉE (10/12, ADR 0398) : 48 -> 50, « un geste groupé se voit comme un geste sur une carte » et « hors de l'écran, rien ne tourne ».
// ASSERTION MODIFIÉE (audit du 10/12, ADR 0399) : 50 -> 53, « un échec reste jusqu'à un appui », « une confirmation garde son verbe », « l'unité tient à son nombre ».
// ASSERTION MODIFIÉE (thème Brume, 13/12, ADR 0400) : 53 -> 54, « le réglage du système a le dernier mot ».
// ASSERTION MODIFIÉE (13/12, ADR 0405) : 54 -> 55, « hors ligne n'est pas une panne ».
// ASSERTION MODIFIÉE (14/12, ADR 0408) : 55 -> 56, « un secret reste là où il est gardé ».
// ASSERTION MODIFIÉE (14/12, ADR 0413) : 56 -> 57, « une alerte naît d'une durée, ne se répète pas, et tient dans une seule notification ».
// ASSERTION MODIFIÉE (24/12, ADR 0417) : 57 -> 61, la confiance : « un geste dit ce qu'il n'a pas fait », « ce qui réveille tout le monde se confirme », « Retour défait une chose à la fois », « une panne se dit ».
// ASSERTION MODIFIÉE (24/12, ADR 0418) : 61 -> 63, « on cherche avec ses mots » et « ce qui parle d'une chose ouvre cette chose ».
// ASSERTION MODIFIÉE (25/12, ADR 0419, 0421 et 0422) : 63 -> 66, l'ambre qui remplit, le bas des cartes larges, la carte ordinaire dans le doute.
// ASSERTION MODIFIÉE (26/12, ADR 0424) : 66 -> 68, un texte se resserre avant de rapetisser ; un appareil, un dessin.
// ASSERTION MODIFIÉE (26/12, ADR 0425) : 68 -> 70, un accès se voit avant de se lire ; ne bouge que ce qui travaille.
// ASSERTION MODIFIÉE (26/12, ADR 0429) : 70 -> 71, ce qui est posé sur le ciel se lit à toute heure.
// ASSERTION MODIFIÉE (27/12, ADR 0430) : 71 -> 73, « en édition, rien ne part » et « ce qu'on a saisi ne se perd pas d'un geste à côté ».
// ASSERTION MODIFIÉE (27/12, ADR 0431) : 73 -> 75, un appui répond tout de suite ; le geste se voit pendant qu'on le fait.
// ASSERTION MODIFIÉE (29/12, ADR 0440) : 75 -> 76, un thème se choisit sur ses vraies couleurs.
// ASSERTION MODIFIÉE (30/12, ADR 0442 et 0443) : 76 -> 78, un silence qui s'explique n'est pas une panne ; ce que Loggia devine se corrige sur place.
// ASSERTION MODIFIÉE (30/12, ADR 0444) : 78 -> 79, ce qu'on choisit se touche, ce qu'on affine se déplie.
// ASSERTION MODIFIÉE (31/12, ADR 0445) : 79 -> 80, un réglage montre sa conséquence avant de partir.
// ASSERTION MODIFIÉE (01/01, ADR 0449) : 80 -> 81, agrandir, c'est montrer plus grand.
test('le guide compte ses 81 règles, dans l’ordre, chacune complète', () => {
  assert.deepEqual(REGLES.map(r => r.n), Array.from({ length: 81 }, (_, i) => i + 1));
  for (const { n, texte } of REGLES) {
    for (const partie of ['**La règle.**', '**Pourquoi.**', '**Oui.**', '**Non.**', '**Tenu par.**']) {
      assert.ok(texte.includes(partie), `règle ${n} : il manque ${partie}`);
    }
  }
});

test('chaque composant cité existe encore là où le guide le dit', () => {
  const cites = [...TOUS.matchAll(/`(src\/[^`]+)` › `(\w+)`/g)];
  assert.ok(cites.length >= 12, 'le guide cite ses composants');
  for (const [, fichier, nom] of cites) {
    assert.ok(existsSync(join(RACINE, fichier)), `${fichier} n'existe plus`);
    assert.match(lire(fichier), new RegExp(`(function|const|class) ${nom}\\b`), `${nom} n'est plus défini dans ${fichier}`);
  }
});

test('chaque décision citée a son fichier', () => {
  const decisions = readdirSync(join(RACINE, 'docs', 'decisions'));
  const numeros = [...TOUS.matchAll(/ADR ((?:\d{4}(?:, )?)+)/g)].flatMap(m => m[1].split(', '));
  assert.ok(numeros.length >= 30, 'le guide renvoie à ses décisions');
  for (const n of numeros) assert.ok(decisions.some(f => f.startsWith(n + '-')), `ADR ${n} introuvable dans docs/decisions`);
});

test('chaque test cité existe encore', () => {
  const tests = [...TOUS.matchAll(/`(tests\/[\w.-]+\.test\.mjs)`/g)].map(m => m[1]);
  assert.ok(tests.length >= 20, 'le guide renvoie à ses tests');
  for (const t of tests) assert.ok(existsSync(join(RACINE, t)), `${t} n'existe plus`);
});

test('chaque jeton cité est un jeton du thème', () => {
  const theme = lire('src', 'theme.js') + lire('src', 'styles.js') + lire('src', 'contraste.js');
  const jetons = [...TOUS.matchAll(/`(--o-[\w-]+)`/g)].map(m => m[1]);
  assert.ok(jetons.length >= 4);
  for (const j of jetons) assert.ok(theme.includes(j), `${j} n'est plus un jeton du thème`);
});

test('les deux README et le glossaire mènent au guide', () => {
  // Le 21/11, à sa demande : le lien vit dans « Développement » / « Development », et en tête du glossaire.
  for (const f of ['README.md', 'README.fr.md']) {
    assert.ok(lire(f).includes('[docs/guide-ux.md](docs/guide-ux.md)'), `${f} ne mène plus au guide`);
  }
  assert.ok(lire('docs', 'GLOSSAIRE.md').includes('[guide-ux.md](guide-ux.md)'), 'le glossaire ne mène plus au guide');
});

test('le guide est public : rien d’une maison réelle', () => {
  // Aucune entité Home Assistant nommée : les exemples restent génériques.
  assert.doesNotMatch(guide, /\b(light|switch|climate|sensor|binary_sensor|cover|media_player|vacuum|lock|camera)\.[a-z0-9_]+\b/);
});
