// ─────────────────────────────────────────────────────────────────────────────
// Tout ce qui passe par tr() a sa traduction (24/09, plan S6).
//
// Quatre tests recopiaient à la main une liste de libellés — « les mots de
// l'accueil ont leur traduction », « les mots du composeur », et deux autres —
// et vérifiaient que chacun était au catalogue. L'intention était bonne. La
// liste, elle, ne se met pas à jour toute seule : six des dix-sept libellés de
// l'accueil n'existaient plus à l'écran, et le test les tenait pour vivants.
//
// Ce test-ci ne recopie rien : il LIT les appels. Tout texte littéral passé à
// `tr()` ou `trN()` dans `src/` doit avoir sa clé. Il couvre 1 953 textes au
// lieu d'une cinquantaine, et il ne peut pas rouiller.
//
// Il a trouvé deux manques en naissant : les étiquettes de lecteur d'écran
// `tr('Rechercher')` et `tr('Nom')` sortaient en français dans les six langues.
//
// L'INVERSE — une clé de catalogue que plus rien n'appelle — est vérifié par
// `catalogue_sans_appel` ci-dessous. Les deux ensemble tiennent les catalogues
// exactement à la taille de ce qui s'affiche.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

const parcourir = (dir, filtre, sortie = []) => {
  for (const nom of readdirSync(dir)) {
    const p = join(dir, nom);
    if (statSync(p).isDirectory()) { if (nom !== 'langues') parcourir(p, filtre, sortie); }
    else if (filtre.test(nom)) sortie.push(p);
  }
  return sortie;
};

const court = (p) => p.slice(RACINE.length).replace(/\\/g, '/');
/* TEST MODIFIÉ (audit du 10/12, H11) : un échappement `\u00A0` (l'espace insécable entre un nombre et son unité) se lit
 * comme le caractère qu'il écrit — c'est la clé que le catalogue porte. */
const decode = (s) => s.replace(/\\n/g, '\n').replace(/\\'/g, "'")
  .replace(/\\"/g, '"').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\\/g, '\\');

/* Un littéral simple, apostrophes échappées comprises. Les gabarits `...` et
 * les expressions sont hors de portée : ce ne sont pas des clés fixes. */
const LIT = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"`;
const TR = new RegExp(String.raw`\btr\(\s*(?:${LIT})`, 'g');
const TRN = new RegExp(String.raw`\btrN\(\s*[^,()]+,\s*(?:${LIT})\s*,\s*(?:${LIT})`, 'g');
/* `tr(n > 1 ? 'des' : 'un')` : la condition passe avant le texte. Trois
 * endroits l'écrivent ainsi, et une extraction qui ne les voit pas laisserait
 * six textes sans garde. */
const TERNAIRE = new RegExp(String.raw`\btr\(\s*[^'"(),]+\?\s*(?:${LIT})\s*:\s*(?:${LIT})`, 'g');

const APPELS = new Map(); // texte -> premier fichier vu
for (const p of parcourir(join(RACINE, 'src'), /\.(js|jsx)$/)) {
  const s = readFileSync(p, 'utf8');
  const poser = (brut) => {
    const t = decode(brut);
    if (t && !APPELS.has(t)) APPELS.set(t, court(p));
  };
  for (const m of s.matchAll(TR)) poser(m[1] ?? m[2]);
  for (const m of s.matchAll(TRN)) { poser(m[1] ?? m[2]); poser(m[3] ?? m[4]); }
  for (const m of s.matchAll(TERNAIRE)) { poser(m[1] ?? m[2]); poser(m[3] ?? m[4]); }
}

const en = (await import(pathToFileURL(join(RACINE, 'src', 'langues', 'en.js')).href)).default;
const CLES = new Set(Object.keys(en));

test('tout texte passé à tr() ou trN() a sa clé au catalogue', () => {
  const manquants = [...APPELS].filter(([t]) => !CLES.has(t))
    .map(([t, f]) => `${JSON.stringify(t)} — ${f}`);
  assert.deepEqual(manquants, [],
    'ces textes s’affichent en français dans les six langues : ajoute-les aux catalogues');
});

test('le balayage trouve bien les appels : il en voit plus d’un millier', () => {
  // Sans ce garde-fou, une expression régulière cassée rendrait le test
  // ci-dessus toujours vert — et silencieux.
  assert.ok(APPELS.size > 1500, `seulement ${APPELS.size} appels trouvés : le balayage est cassé`);
});

/* Le corpus où une clé peut être appelée : l'interface, et le composant, qui
 * envoie ses mots de journal et ses notifications en français — `journalmots.js`
 * les repasse par `tr`. `scripts/` porte la liste des clés du téléphone. */
const CORPUS = [
  ...parcourir(join(RACINE, 'src'), /\.(js|jsx)$/),
  ...parcourir(join(RACINE, 'custom_components', 'loggia'), /\.(py|json|yaml)$/)
    .filter(p => !/__pycache__|frontend/.test(p)),
  /* `scripts/` par le même chemin que les deux au-dessus (10/10) : il était lu
   * à plat, dossiers compris, et `readFileSync` sur un dossier lève EISDIR.
   * Invisible en intégration continue, où le dossier est propre ; mais lancer
   * le pack une fois crée `scripts/__pycache__`, et le test tombait sur une
   * machine de développement sans rien avoir à voir avec les traductions. */
  ...parcourir(join(RACINE, 'scripts'), /\.(mjs|js|py)$/).filter(p => !/__pycache__/.test(p)),
].map(p => readFileSync(p, 'utf8')).join('\n');

/* TEST MODIFIÉ (19/10) : une clé COURTE se cherche ENTRE GUILLEMETS. « N »,
 * « NE », « SO » — les points cardinaux abrégés — se trouvaient dans n'importe
 * quel mot du corpus (« Notifications », « NE » de « CONNEXION »…) : la
 * sous-chaîne les disait vivantes, et rien ne les appelait. Pour une clé de
 * quatre caractères ou moins, seul le littéral compte : `'N'`, `"N"` ou
 * `` `N` ``, sous sa forme échappée s'il le faut. Une clé plus longue garde la
 * sous-chaîne : elle traverse des tables, des gabarits du serveur, des
 * concaténations — et la chercher entre guillemets tuerait du vivant. */
const COURTE = 4;
const echapper = (c, q) => c.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').split(q).join('\\' + q);
const citee = (c) => ["'", '"', '`'].some(q => CORPUS.includes(q + c + q) || CORPUS.includes(q + echapper(c, q) + q));

test('aucune clé de catalogue que plus rien n’appelle', () => {
  /* La clé EST le texte français. On la cherche telle quelle, PARTOUT — pas
   * seulement dans un `tr('…')` : beaucoup de textes transitent par une table
   * (`MESURES_NOMS`, `WX_NOMS`) avant d'y arriver, et les gabarits du serveur
   * vivent dans les `.py`. Chercher le littéral est la seule méthode qui ne
   * tue pas de vivant. */
  /* TEST MODIFIÉ (audit du 10/12, H11) : une clé qui porte une espace insécable se trouve aussi sous sa forme échappée. */
  const ecrite = (c) => [c, c.replace(/\u00A0/g, '\\u00A0'), c.replace(/\u00A0/g, '\\u00a0')].some(f => CORPUS.includes(f));
  const orphelines = [...CLES].filter(c => !ecrite(c) || (c.length <= COURTE && !citee(c)));
  assert.deepEqual(orphelines, [],
    'ces clés sont traduites six fois et ne s’afficheront jamais : retire-les des catalogues');
});

test('une clé courte n’est vivante qu’entre guillemets', () => {
  // Le garde-fou de la recherche : une clé courte qu'on appelle se trouve, une sous-chaîne seule ne suffit pas.
  assert.ok(citee('OK') || citee('Auto'), 'la recherche entre guillemets ne trouve plus rien : elle est cassée');
  const piege = 'NOTIFICATIONS';
  assert.ok(piege.includes('NO') && !["'", '"', '`'].some(q => piege.includes(q + 'NO' + q)), 'une sous-chaîne passerait pour un appel');
});

test('un gabarit que le serveur écrit au journal s’écrit en entier, et a sa clé', () => {
  /* Relecture du 03/10. `journalmots.js` traduit un texte composé par son
   * GABARIT : le gabarit doit donc être une clé. La présence le recomposait à
   * partir du genre d'indice, le planning des volets à partir du moment : le
   * texte entier n'était écrit nulle part, ni au catalogue, et le journal
   * d'une maison polonaise lisait « lever du soleil +15 min » ou
   * « ouverture : Drzwi wejściowe ». Chaque genre — ceux d'INDICES, et
   * « main », le geste posé sur une entité pilotée — a maintenant le sien. */
  const lire = (f) => readFileSync(join(RACINE, 'custom_components', 'loggia', f), 'utf8');
  const presence = lire('presence.py');
  const volets = lire('volets.py');
  assert.ok(!presence.includes('genre + " : {nom}"'), 'la présence recompose son motif');
  assert.ok(!volets.includes('moment + " {d} min"'), 'le planning des volets recompose son motif');
  const indices = presence.match(/^INDICES = \{[^}]*\}/m);
  assert.ok(indices, 'INDICES introuvable dans presence.py');
  const genres = new Set([...indices[0].matchAll(/: "(\w+)"/g)].map(m => m[1]).concat('main'));
  assert.ok(genres.size >= 3, 'la lecture des genres a échoué');
  const gabarits = [...genres].map(g => g + ' : {nom}').concat(['lever du soleil {d} min', 'coucher du soleil {d} min']);
  for (const gab of gabarits) {
    assert.ok((presence + volets).includes('"' + gab + '"'), 'écrit nulle part en entier : ' + gab);
    assert.ok(CLES.has(gab), 'sans clé, il s’affiche en français dans les sept langues : ' + gab);
  }
});
