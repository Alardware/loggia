// Lot F : le markdown léger et sûr des réponses de l'assistant, et le texte DIT — chaque règle avec son cas, les entrées
// hostiles comprises. Le rendu se lit sur le HTML que React sort (`renderToStaticMarkup`) : on affirme sur ce que l'écran
// montrerait, pas sur la forme du code.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { composant, rendre } from './rendu.mjs';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const modMarkdown = await import('../src/markdownsur.js');
const modRendu = await import('../src/rendumarkdown.jsx');
const { analyserMarkdown, texteParle } = modMarkdown;
const RenduMarkdown = await composant('rendumarkdown.jsx', 'RenduMarkdown');

const rendu = (texte) => rendre(RenduMarkdown, { texte });
const ENVELOPPE = /^<div style="word-break:break-word">([\s\S]*)<\/div>$/;
/** Le HTML sans l'enveloppe, pour lire les blocs un à un. */
const corps = (texte) => {
  const m = ENVELOPPE.exec(rendu(texte));
  assert.ok(m, 'une enveloppe avec word-break');
  return m[1];
};
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const PARA = '<p style="margin:0">';
const PARA_SUIVANT = '<p style="margin:0.5em 0 0">';

/* Ce que le rendu a le droit de produire : ces balises, ces attributs, et des adresses http(s). Toute autre chose, écrite
 * en clair dans le HTML, est une faille. Dans ce HTML, un `<` de texte est TOUJOURS `&lt;` : chaque `<` ouvre donc une
 * vraie balise, et chaque `>` en ferme une. */
const BALISES = new Set(['div', 'p', 'strong', 'em', 'code', 'pre', 'a', 'br', 'ul', 'ol', 'li']);
const ATTRIBUTS = new Set(['style', 'href', 'target', 'rel', 'start']);
function inspecter(html) {
  for (const balise of html.match(/<[^>]*>/g) || []) {
    const m = /^<\/?([a-z0-9]+)/.exec(balise);
    assert.ok(m && BALISES.has(m[1]), `balise inattendue : ${balise}`);
    const sansValeurs = balise.replace(/"[^"]*"/g, '""');
    for (const [, nom] of sansValeurs.matchAll(/\s([^\s=/>]+)/g)) assert.ok(ATTRIBUTS.has(nom), `attribut inattendu : ${nom} dans ${balise}`);
  }
  for (const [, href] of html.matchAll(/ href="([^"]*)"/g)) assert.match(href, /^https?:\/\//i, `adresse hors http(s) : ${href}`);
}
const liens = (html) => [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]);

/* ── 1. Chaque forme reconnue ─────────────────────────────────────────── */

test('paragraphes : une ligne vide les sépare, un retour simple devient <br>', () => {
  assert.equal(corps('Bonjour'), `${PARA}Bonjour</p>`);
  assert.equal(corps('a\nb'), `${PARA}a<br/>b</p>`);
  assert.equal(corps('a\n\nb'), `${PARA}a</p>${PARA_SUIVANT}b</p>`);
  assert.equal(corps('a\n\n\n\nb'), `${PARA}a</p>${PARA_SUIVANT}b</p>`);
  assert.equal(corps('  a  \n   b  '), `${PARA}a<br/>b</p>`, 'les lignes sont rognées');
  assert.equal(corps(''), '');
  assert.equal(corps('\n\n  \n'), '');
});

test('code en ligne : le contenu reste du texte, sans autre analyse', () => {
  const html = corps('tape `ls **-a** <b>x</b>` ici');
  assert.ok(html.includes('<code style="font-family:var(--o-mono, ui-monospace, monospace)'));
  assert.ok(html.includes('ls **-a** &lt;b&gt;x&lt;/b&gt;</code>'), 'ni gras, ni balise dans un code');
  assert.ok(!html.includes('<strong'));
  assert.ok(html.startsWith(`${PARA}tape <code`) && html.endsWith('</code> ici</p>'));
  assert.deepEqual(analyserMarkdown('`a_b_c`')[0].enfants, [{ type: 'code', texte: 'a_b_c' }]);
  assert.deepEqual(analyserMarkdown('`` a`b ``')[0].enfants, [{ type: 'code', texte: 'a`b' }], 'une suite de deux accents graves ferme avec deux');
  assert.deepEqual(analyserMarkdown('`vide')[0].enfants, [{ type: 'texte', texte: '`vide' }], 'sans fermeture : du texte');
});

test('bloc de code : <pre><code>, avec ou sans ligne de langue, clôture ouverte comprise', () => {
  assert.ok(corps('```\nx = 1\ny = 2\n```').includes('<pre style="margin:0;'));
  assert.ok(corps('```\nx = 1\ny = 2\n```').includes('<code>x = 1\ny = 2</code></pre>'));
  const avec = corps('```python\nprint(1)\n```');
  assert.ok(avec.includes('<code>print(1)</code></pre>'), 'la ligne de langue disparaît');
  assert.ok(!avec.includes('python'));
  // Une réponse encore en flux : la clôture manque, le bloc couvre jusqu'à la fin.
  assert.ok(corps('avant\n```sh\nls\npwd').includes('<code>ls\npwd</code></pre>'));
  assert.ok(corps('```\nouvert').includes('<code>ouvert</code>'));
  // Le contenu d'un bloc n'est jamais lu comme du markdown ni comme du HTML.
  const brut = corps('```\n# pas un titre\n**pas gras** <b>x</b>\n- pas une liste\n```');
  assert.ok(brut.includes('# pas un titre\n**pas gras** &lt;b&gt;x&lt;/b&gt;\n- pas une liste</code>'));
  assert.ok(!brut.includes('<strong') && !brut.includes('<li') && !brut.includes('<b>'));
  // Le texte autour reprend son cours, avant et après.
  const entre = analyserMarkdown('avant\n```\nx\n```\naprès');
  assert.deepEqual(entre.map((b) => b.type), ['paragraphe', 'code', 'paragraphe']);
  assert.equal(entre[1].texte, 'x');
  // Quatre accents graves ouvrent : trois n'y ferment pas.
  assert.equal(analyserMarkdown('````\na\n```\nb\n````')[0].texte, 'a\n```\nb');
  // Un bloc vide n'est pas un bloc ; trois accents sur une ligne avec du texte, du code en ligne.
  assert.deepEqual(analyserMarkdown('```\n```'), []);
  assert.deepEqual(analyserMarkdown('```'), []);
  assert.deepEqual(analyserMarkdown('```x```')[0].enfants, [{ type: 'code', texte: 'x' }]);
  // Un code posé sous une étape numérotée (retrait) est un bloc aussi, et la liste reprend avec son numéro.
  const etapes = analyserMarkdown('1. un\n   ```\n   x\n   ```\n2. deux');
  assert.deepEqual(etapes.map((b) => b.type), ['liste', 'code', 'liste']);
  assert.equal(etapes[1].texte, 'x', 'le retrait de l\'ouverture est retiré du contenu');
  assert.equal(etapes[2].debut, 2);
});

test('titres : # à ###### deviennent un simple paragraphe en gras, jamais un h1..h6', () => {
  assert.equal(corps('# Titre'), `${PARA}<strong>Titre</strong></p>`);
  for (let n = 1; n <= 6; n++) assert.equal(corps('#'.repeat(n) + ' Un titre'), `${PARA}<strong>Un titre</strong></p>`, `niveau ${n}`);
  assert.ok(!/<h[1-6]/.test(rendu('# a\n## b\n### c')));
  assert.equal(corps('## Titre ##'), `${PARA}<strong>Titre</strong></p>`, 'les dièses de fin sont retirés');
  assert.equal(corps('avant\n# Titre\naprès'), `${PARA}avant</p>${PARA_SUIVANT}<strong>Titre</strong></p>${PARA_SUIVANT}après</p>`, 'un titre interrompt le paragraphe');
  assert.equal(analyserMarkdown('## T')[0].niveau, 2);
  // Ce qui n'est pas un titre reste du texte.
  for (const t of ['####### sept', '#hashtag', '#', '## ', 'a # b']) assert.equal(texteParle(t), t.trim(), t);
  assert.equal(analyserMarkdown('#hashtag')[0].type, 'paragraphe');
});

test('listes à puces : les quatre signes, une espace derrière', () => {
  for (const signe of ['-', '*', '•', '+']) {
    assert.equal(corps(`${signe} un\n${signe} deux`), '<ul style="margin:0;padding-left:1.4em"><li style="margin:0">un</li><li style="margin:0.2em 0 0">deux</li></ul>', signe);
  }
  assert.equal(corps('- a\n* b\n• c\n+ d').match(/<li/g).length, 4, 'les signes se mêlent dans une même liste');
  // Sans espace derrière, ce n'est pas une puce.
  for (const t of ['-un', '*un', '---', '**gras** seul', '-']) assert.equal(analyserMarkdown(t)[0].type, 'paragraphe', t);
});

test('listes numérotées : « 1. » et « 1) », et le premier numéro est gardé (start)', () => {
  assert.equal(corps('1. a\n2. b'), '<ol start="1" style="margin:0;padding-left:1.4em"><li style="margin:0">a</li><li style="margin:0.2em 0 0">b</li></ol>');
  assert.equal(corps('1) a\n2) b').match(/<ol start="1"/).length, 1);
  assert.ok(corps('3. a\n4. b').startsWith('<ol start="3"'));
  assert.ok(corps('7) a').startsWith('<ol start="7"'));
  assert.equal(analyserMarkdown('5. a\n6. b')[0].debut, 5);
  assert.equal(analyserMarkdown('0. a')[0].debut, 0);
  // Sans espace derrière, ou trop de chiffres : du texte.
  for (const t of ['1.5 litre', '1.a', '1234567890. x', 'a. b']) assert.equal(analyserMarkdown(t)[0].type, 'paragraphe', t);
  // Une liste qui reprend après un code garde son numéro, au lieu de repartir à 1.
  assert.ok(rendu('1. a\n```\nx\n```\n2. b').includes('<ol start="2"'));
});

test('changer de type de liste commence une nouvelle liste', () => {
  const blocs = analyserMarkdown('- a\n- b\n1. c\n2. d\n- e');
  assert.deepEqual(blocs.map((b) => [b.type, b.ordonnee, b.elements.length]), [['liste', false, 2], ['liste', true, 2], ['liste', false, 1]]);
  const html = corps('- a\n1. b');
  assert.ok(html.includes('</ul><ol start="1" style="margin:0.5em 0 0;'), 'la seconde liste porte la marge entre blocs');
  // La suite d'une liste après un titre ou un paragraphe : une autre liste.
  assert.equal(analyserMarkdown('- a\ntexte\n- b').length, 3);
  // Une ligne vide entre deux éléments du même type ne coupe pas la liste (et ne ramène pas le numéro à 1).
  const lache = analyserMarkdown('1. a\n\n2. b\n\n3. c');
  assert.equal(lache.length, 1);
  assert.equal(lache[0].elements.length, 3);
});

test('une ligne indentée de deux espaces ou plus prolonge l\'élément précédent ; pas de liste imbriquée', () => {
  assert.equal(corps('- a\n  suite\n- b'), '<ul style="margin:0;padding-left:1.4em"><li style="margin:0">a<br/>suite</li><li style="margin:0.2em 0 0">b</li></ul>');
  assert.ok(corps('1. a\n   détail\n   encore\n2. b').includes('<li style="margin:0">a<br/>détail<br/>encore</li>'));
  // Un signe de liste indenté prolonge, il n'ouvre pas une liste dans la liste.
  const imbrique = analyserMarkdown('- a\n  - b\n- c');
  assert.equal(imbrique.length, 1);
  assert.equal(imbrique[0].elements.length, 2);
  assert.ok(!/<ul[^]*<ul/.test(corps('- a\n  - b')), 'un seul <ul>');
  // Une ligne non indentée qui n'est pas un élément termine la liste.
  assert.deepEqual(analyserMarkdown('- a\nb').map((b) => b.type), ['liste', 'paragraphe']);
});

test('gras et italique, les deux écritures, et l\'un dans l\'autre', () => {
  assert.equal(corps('**gras**'), `${PARA}<strong>gras</strong></p>`);
  assert.equal(corps('__gras__'), `${PARA}<strong>gras</strong></p>`);
  assert.equal(corps('*italique*'), `${PARA}<em>italique</em></p>`);
  assert.equal(corps('_italique_'), `${PARA}<em>italique</em></p>`);
  assert.equal(corps('un **gras** et un _italique_ !'), `${PARA}un <strong>gras</strong> et un <em>italique</em> !</p>`);
  assert.equal(corps('**gras avec *italique* dedans**'), `${PARA}<strong>gras avec <em>italique</em> dedans</strong></p>`);
  assert.equal(corps('*italique avec **gras** dedans*'), `${PARA}<em>italique avec <strong>gras</strong> dedans</em></p>`);
  assert.equal(corps('***les deux***'), `${PARA}<em><strong>les deux</strong></em></p>`);
  assert.equal(corps('**un** puis **deux**'), `${PARA}<strong>un</strong> puis <strong>deux</strong></p>`);
  assert.equal(corps('**note :** texte'), `${PARA}<strong>note :</strong> texte</p>`);
  assert.equal(corps('(*x*) et « _y_ »'), `${PARA}(<em>x</em>) et « <em>y</em> »</p>`);
  // Un seul niveau : un gras ne s'emboîte pas dans un gras, ni un italique dans un italique.
  assert.equal(corps('**a **b** c**'), `${PARA}**a <strong>b</strong> c**</p>`);
  assert.equal(corps('*a *b* c*'), `${PARA}*a <em>b</em> c*</p>`);
  // Dans un titre, dans une liste, à travers une ligne.
  assert.equal(corps('# un **mot**'), `${PARA}<strong>un <strong>mot</strong></strong></p>`);
  assert.ok(corps('- un **mot**').includes('<li style="margin:0">un <strong>mot</strong></li>'));
  assert.equal(corps('**a\nb**'), `${PARA}<strong>a<br/>b</strong></p>`);
  // Un code ou un lien dans un gras : les deux restent ce qu'ils sont.
  assert.equal(corps('**voir `x`**'), `${PARA}<strong>voir <code style="font-family:var(--o-mono, ui-monospace, monospace);background:var(--o-s2);border-radius:min(6px, var(--o-radius, 6px));padding:0.1em 0.35em;font-size:92%">x</code></strong></p>`);
  assert.ok(corps('**[a](https://a.test)**').startsWith(`${PARA}<strong><a href="https://a.test"`));
  // Des marques de signes différents qui se croisent : rien ne se chevauche, ce qui n'a pas de partenaire reste du texte.
  const croise = corps('*a __b* c__');
  assert.ok(!croise.includes('</em></strong>') && croise.includes('<em>a __b</em>'), croise);
  assert.equal(analyserMarkdown('*a __b* c__').length, 1);
});

test('liens : http et https, sans tenir compte de la casse, avec des parenthèses équilibrées dans l\'adresse', () => {
  const lien = (href, texte) => `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">${texte}</a>`;
  assert.equal(corps('[doc](http://a.test/x)'), `${PARA}${lien('http://a.test/x', 'doc')}</p>`);
  assert.equal(corps('[doc](https://a.test/x?q=1&r=2#f)'), `${PARA}${lien('https://a.test/x?q=1&amp;r=2#f', 'doc')}</p>`, 'l\'esperluette de l\'adresse est échappée');
  assert.equal(corps('[doc](HTTPS://a.test)'), `${PARA}${lien('HTTPS://a.test', 'doc')}</p>`);
  assert.equal(corps('[doc](HtTp://a.test)'), `${PARA}${lien('HtTp://a.test', 'doc')}</p>`);
  assert.equal(corps('[doc](  https://a.test  )'), `${PARA}${lien('https://a.test', 'doc')}</p>`, 'les espaces autour de l\'adresse sont retirées');
  assert.equal(corps('voir [la doc](https://a.test) ici'), `${PARA}voir ${lien('https://a.test', 'la doc')} ici</p>`);
  assert.equal(corps('[un](https://a.test) et [deux](https://b.test)').match(/<a /g).length, 2);
  assert.equal(corps('([doc](https://a.test))'), `${PARA}(${lien('https://a.test', 'doc')})</p>`, 'la parenthèse qui entoure le lien ne lui appartient pas');
  assert.equal(corps('[w](https://fr.test/wiki/Foo_(bar))'), `${PARA}${lien('https://fr.test/wiki/Foo_(bar)', 'w')}</p>`);
  assert.equal(analyserMarkdown('[x](https://a.test/a(b)c)')[0].enfants[0].href, 'https://a.test/a(b)c');
  // Une parenthèse en trop ferme l'adresse, pas plus : le reste est du texte.
  assert.deepEqual(analyserMarkdown('[x](https://a.test/))))')[0].enfants, [{ type: 'lien', texte: 'x', href: 'https://a.test/' }, { type: 'texte', texte: ')))' }]);
  // Un accent grave dans l'adresse la coupe : le code en ligne l'emporte, aucun lien.
  assert.ok(!rendu('[x](https://a.test/a`b`c)').includes('<a '));
  // Le texte d'un lien est du texte : pas de marque dedans.
  assert.equal(analyserMarkdown('[**x**](https://a.test)')[0].enfants[0].texte, '**x**');
  assert.deepEqual(analyserMarkdown('[a\nb](https://a.test)')[0].enfants[0].texte, 'a b');
  // Un crochet ouvert dans le texte n'est pas un lien : seul le dernier ouvre, et il garde un texte sans crochet.
  assert.deepEqual(analyserMarkdown('[a [b](https://a.test)')[0].enfants, [{ type: 'texte', texte: '[a ' }, { type: 'lien', texte: 'b', href: 'https://a.test' }]);
  assert.ok(!rendu('[a [b] c](https://a.test)').includes('<a '));
  // Ni vide, ni nu.
  assert.ok(!corps('[](https://a.test)').includes('<a '));
  assert.ok(!corps('https://a.test/seul').includes('<a '), 'un lien nu reste du texte');
  assert.ok(!corps('[x](https://)').includes('<a '));
  // Dans une liste, un titre.
  assert.ok(corps('- [x](https://a.test)').includes('<li style="margin:0"><a href="https://a.test"'));
});

/* ── 2. Les entrées hostiles ──────────────────────────────────────────── */

const HOSTILES = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<a href="javascript:alert(1)">x</a>',
  '<iframe src="https://a.test"></iframe>',
  '[x](javascript:alert(1))',
  '[x](JaVaScRiPt:alert(1))',
  '[x]( javascript:alert(1))',
  '[x](\tjavascript:alert(1))',
  '[x](java\nscript:alert(1))',
  '[x](data:text/html;base64,AAAA)',
  '[x](vbscript:x)',
  '[x](file:///etc/passwd)',
  '[x](ftp://a.test/f)',
  '[x](mailto:quelquun)',
  '[x](//exemple.test/a)',
  '[x](/chemin)',
  '[x](chemin/relatif)',
  '[x](#ancre)',
  '[x](https://a.test/a b)',
  '[x](https://a.test/a\tb)',
  '[x](https://a.test/\u0000)',
  '[x](https://a.test/\u0007)',
  '[x](https://a.test/​)',
  '[x](https://a.test/‮)',
  '![img](https://a.test/x.png)',
  '![](https://a.test/x.png)',
  '[x](',
  '[x](https://a.test',
  '[x](https://a.test/a(b',
  '[x](https://a.test/((((',
  '[x](https://a.test/a(b)',
  '[x]((https://a.test))',
  '[x](https://)',
  '[x](http:/a.test)',
  '[x](httpx://a.test)',
  '[x](xhttps://a.test)',
  '[x] (https://a.test)',
  '[x',
  '[x]',
  ']x[',
  '[[x](https://a.test',
  '**',
  '****',
  '__',
  '______',
  '*',
  '_',
  '**gras sans fin',
  '__gras sans fin',
  'sans début**',
  '*italique sans fin',
  '_italique sans fin',
  '`code sans fin',
  '> citation',
  '---',
  '[ ] case',
  '[x] fait',
  '| a | b |\n|---|---|\n| 1 | 2 |',
];

test('entrées hostiles : rien ne sort en balise, ni en adresse hors http(s)', () => {
  for (const entree of HOSTILES) {
    const html = rendu(entree);
    inspecter(html);
    assert.ok(!/<(script|img|iframe|b|table|blockquote|hr|h[1-6]|input)\b/.test(html), `balise brute pour ${JSON.stringify(entree)}`);
    assert.ok(!liens(html).length, `un lien est sorti pour ${JSON.stringify(entree)} : ${liens(html)}`);
    assert.ok(!html.includes('href="javascript') && !html.includes('href="data') && !html.includes('href="vbscript') && !html.includes('href="//'), JSON.stringify(entree));
    assert.ok(html.includes(esc(entree.split('\n')[0])), `le texte reste affiché tel quel pour ${JSON.stringify(entree)}`);
  }
});

test('entrées hostiles : le texte d\'un lien et ses attributs ne se lisent jamais comme du HTML', () => {
  for (const entree of [
    '[<b onmouseover=x>](https://a.test)',
    '[<script>alert(1)</script>](https://a.test)',
    '[" onmouseover="x](https://a.test)',
    '[x](https://a.test/"onmouseover="x)',
    '[x](https://a.test/\'onmouseover=\'x)',
    '[x](https://a.test/<script>)',
    '[x](https://a.test/&quot;)',
  ]) {
    const html = rendu(entree);
    inspecter(html);
    assert.ok(!html.includes('<script') && !html.includes('<b '), entree);
    assert.ok(!/ onmouseover=/.test(html.replace(/&quot;|&#x27;/g, '')) || !/<a [^>]* onmouseover=/.test(html), entree);
  }
  const html = rendu('[<b onmouseover=x>](https://a.test)');
  assert.ok(html.includes('>&lt;b onmouseover=x&gt;</a>'), 'le texte du lien est échappé');
  // Les attributs de l'adresse ne s'échappent pas de leur guillemets.
  const guill = rendu('[x](https://a.test/"onmouseover="alert(1))');
  assert.ok(!/<a [^>]* onmouseover=/.test(guill));
  assert.equal(liens(guill).length, 1);
  assert.ok(guill.includes('href="https://a.test/&quot;onmouseover=&quot;alert(1)"'));
});

test('entrées hostiles : les marques sans partenaire restent du texte, mot pour mot', () => {
  for (const entree of ['**', '****', '__', '______', '*', '_', '**gras sans fin', '__gras sans fin', 'sans début**', '*italique sans fin', '`code sans fin', '[x](', '[x', 'a ** b', 'a __ b', '** a **', '2 ** 3']) {
    const html = rendu(entree);
    assert.ok(!html.includes('<strong') && !html.includes('<em') && !html.includes('<code'), `aucune marque pour ${JSON.stringify(entree)}`);
    assert.equal(texteParle(entree), entree, JSON.stringify(entree));
  }
});

test('entrées hostiles : un million de caractères se lit vite, sans retour arrière catastrophique', () => {
  const M = 1e6;
  const chronometre = (texte) => {
    const t0 = performance.now();
    const blocs = analyserMarkdown(texte);
    const ms = performance.now() - t0;
    return { blocs, ms };
  };
  // Les deux entrées demandées : moins de 200 ms.
  for (const [nom, texte] of [['accents graves', '`'.repeat(M)], ['étoiles', '*'.repeat(M)], ['tirets bas', '_'.repeat(M)], ['étoiles après un mot', 'a ' + '*'.repeat(M)]]) {
    const { ms } = chronometre(texte);
    assert.ok(ms < 200, `${nom} : ${ms.toFixed(0)} ms`);
  }
  // Un million de caractères de ces motifs : le temps reste linéaire. La borne est large (la machine de la CI n'est pas
  // la nôtre) ; un balayage quadratique en demanderait des dizaines de secondes.
  const MOTIFS = {
    'accents graves alternés': '`a'.repeat(M / 2),
    'suites d\'accents graves de longueurs croissantes': Array.from({ length: 1400 }, (_, k) => '`'.repeat(k + 1) + ' ').join(''),
    'ouvertures d\'italique': '*a '.repeat(M / 3),
    'ouvertures de gras': '**a '.repeat(M / 4),
    'marques mêlées imbriquées': '*a **a '.repeat(M / 16) + 'a* a** '.repeat(M / 16),
    'marques des deux signes': '_a *a '.repeat(M / 12) + 'a* a_ '.repeat(M / 12),
    'liens jamais fermés': '[x](https://'.repeat(M / 12),
    'liens fermés derrière une espace': '[x](https://'.repeat(M / 24) + ' ' + ')'.repeat(M / 24),
    'crochets': '['.repeat(M),
    'adresses sans fin': '[x]('.repeat(M / 5),
    'lien aux espaces sans fin': '[' + ' '.repeat(M) + '](https://a.test)',
    'clôtures de code': '```\n'.repeat(M / 4),
    'puces dans la puce': '- '.repeat(M / 2),
    'un million d\'éléments': '- a\n'.repeat(M / 4),
    'lignes vides': '\n'.repeat(M),
    'dièses': '#'.repeat(M) + ' x',
    'espaces': ' '.repeat(M) + 'a',
  };
  for (const [nom, texte] of Object.entries(MOTIFS)) {
    const t0 = performance.now();
    analyserMarkdown(texte);
    texteParle(texte);
    const ms = performance.now() - t0;
    assert.ok(ms < 3000, `${nom} : ${ms.toFixed(0)} ms`);
  }
  // Et rendus : un million d'étoiles ou d'accents graves ne sort que du texte.
  const html = rendu('a' + '`'.repeat(M));
  assert.ok(html.length >= M && !html.includes('<code'));
});

test('entrées hostiles : ce qui n\'est pas listé reste du texte (tableau, image, citation, règle, case, HTML)', () => {
  assert.equal(texteParle('> une citation'), '> une citation');
  assert.equal(texteParle('---'), '---');
  assert.equal(texteParle('***'), '***');
  assert.equal(texteParle('- [ ] à faire'), '[ ] à faire');
  assert.equal(texteParle('| a | b |'), '| a | b |');
  assert.equal(texteParle('![alt](https://a.test/x.png)'), '![alt](https://a.test/x.png)');
  assert.equal(texteParle('<b>gras</b>'), '<b>gras</b>');
  assert.equal(corps('<b>gras</b>'), `${PARA}&lt;b&gt;gras&lt;/b&gt;</p>`);
  assert.ok(corps('- [ ] à faire').includes('<li style="margin:0">[ ] à faire</li>') && !rendu('- [ ] à faire').includes('<input'), 'une case à cocher reste du texte dans sa puce');
  assert.equal(corps('> citation'), `${PARA}&gt; citation</p>`);
  assert.equal(corps('https://a.test/nu'), `${PARA}https://a.test/nu</p>`);
});

/* ── 3. Les liens qui sortent ─────────────────────────────────────────── */

test('chaque lien porte target="_blank" et rel="noopener noreferrer", rien d\'autre en plus', () => {
  const html = rendu('[a](https://a.test) et [b](http://b.test/x) et **[c](https://c.test)**\n\n- [d](https://d.test)\n\n1. [e](HTTPS://e.test)');
  const balises = liens(html);
  assert.equal(balises.length, 5);
  for (const a of balises) {
    assert.ok(a.includes(' target="_blank"'), a);
    assert.ok(a.includes(' rel="noopener noreferrer"'), a);
    assert.ok(a.includes('style="color:inherit;text-decoration:underline"'), a);
    assert.ok(/^<a href="[^"]+" target="_blank" rel="noopener noreferrer" style="[^"]*">$/.test(a), a);
  }
  inspecter(html);
});

/* ── 4. L'italique et les mots ────────────────────────────────────────── */

test('italique : un _ ou un * collé à un mot n\'en fait pas, une espace autour non plus', () => {
  // Le `_` ou le `*` entre deux caractères alphanumériques ne fait rien — ce choix vaut aussi pour `5*6*7` : les
  // étoiles collées à des chiffres, entre deux nombres, restent un produit.
  for (const t of ['snake_case_name', 'a_b_c', 'a_b', 'mon_fichier_final.txt', '__init__ est lu', 'x_1 et x_2', '2 * 3 * 4', '2* 3 *4', '5*6*7', '5*6', 'a*b*c', 'https://a.test/un_chemin_long', 'MAX_VALEUR_PAR_DEFAUT']) {
    const html = rendu(t);
    inspecter(html);
    if (t === '__init__ est lu') {
      assert.ok(html.includes('<strong>init</strong>'), 'un nom à doubles tirets bas ouvre bien un gras aux bords du mot');
      continue;
    }
    assert.ok(!html.includes('<em') && !html.includes('<strong'), `pas d'italique pour ${t} : ${html}`);
    assert.equal(texteParle(t), t, t);
  }
  assert.equal(corps('snake_case_name'), `${PARA}snake_case_name</p>`);
  assert.equal(corps('2 * 3 * 4'), `${PARA}2 * 3 * 4</p>`);
  assert.equal(corps('5*6*7'), `${PARA}5*6*7</p>`);
  // Le vrai italique : en bord de phrase, entre espaces, contre une ponctuation.
  assert.equal(corps('*vrai italique*'), `${PARA}<em>vrai italique</em></p>`);
  assert.equal(corps('_vrai italique_'), `${PARA}<em>vrai italique</em></p>`);
  assert.equal(corps('un _vrai italique_ ici'), `${PARA}un <em>vrai italique</em> ici</p>`);
  assert.equal(corps('un *vrai italique* ici'), `${PARA}un <em>vrai italique</em> ici</p>`);
  assert.equal(corps('fin de *phrase*.'), `${PARA}fin de <em>phrase</em>.</p>`);
  assert.equal(corps('Il a dit _non_, puis _oui_!'), `${PARA}Il a dit <em>non</em>, puis <em>oui</em>!</p>`);
  assert.equal(corps('l\'*italique*'), `${PARA}l&#x27;<em>italique</em></p>`);
  // Un mot à tirets bas et un italique dans la même ligne : seul l'italique en est un.
  assert.equal(corps('mon_fichier_final et _ceci_'), `${PARA}mon_fichier_final et <em>ceci</em></p>`);
  assert.equal(corps('a_b *c* d_e'), `${PARA}a_b <em>c</em> d_e</p>`);
  // Une marque entourée d'espaces ne ferme rien.
  assert.equal(corps('*a * b*'), `${PARA}<em>a * b</em></p>`);
  assert.equal(corps('_ a _'), `${PARA}_ a _</p>`);
});

/* ── 5. Le flux ───────────────────────────────────────────────────────── */

const REPONSE = 'Voici **le gras** et *l\'italique* : voir [la doc](https://doc.test/a_b) ou `ls -a`.\n\n'
  + '- premier point avec du texte\n- second **point** à lire\n\n1. un\n2. deux\n\n'
  + '```sh\necho "ok"\nls -la /tmp\n```\n\n# Un titre pour finir\nFin de la réponse, merci. Je reste à ta disposition pour _toute_ autre question sur la maison : **chauffage**, volets, lumières ou alarme.';

test('flux : chaque préfixe d\'une réponse se lit, se dit et se rend sans lever', () => {
  assert.ok(REPONSE.length >= 300, `${REPONSE.length} caractères`);
  for (let n = 0; n <= REPONSE.length; n++) {
    const prefixe = REPONSE.slice(0, n);
    const blocs = analyserMarkdown(prefixe);
    assert.ok(Array.isArray(blocs));
    const dit = texteParle(prefixe);
    assert.equal(typeof dit, 'string');
    assert.ok(dit.length <= prefixe.length, `la parole ne grossit pas (${n})`);
    assert.ok(!dit.includes('```'), `pas de clôture dans la parole (${n})`);
    const html = rendu(prefixe);
    inspecter(html);
    assert.ok(!html.includes('<script'));
  }
  const dit = texteParle(REPONSE);
  assert.equal(dit, 'Voici le gras et l\'italique : voir la doc ou ls -a.\npremier point avec du texte\nsecond point à lire\nun\ndeux\nUn titre pour finir\nFin de la réponse, merci. Je reste à ta disposition pour toute autre question sur la maison : chauffage, volets, lumières ou alarme.');
});

test('flux : une liste non terminée, une clôture ouverte, un lien à demi écrit', () => {
  // Une puce vide qui vient d'arriver : un élément, pas d'erreur.
  assert.deepEqual(analyserMarkdown('- a\n- ')[0].elements.length, 2);
  assert.equal(texteParle('- a\n- '), 'a');
  assert.equal(texteParle('- a\n- b'), 'a\nb');
  assert.equal(texteParle('1. a\n2'), 'a\n2');
  // Une clôture ouverte : le code, jamais dit.
  assert.equal(texteParle('avant\n```js\nconst x = 1;\nconst y'), 'avant');
  assert.equal(texteParle('```'), '');
  assert.equal(texteParle('``'), '``');
  assert.ok(corps('```js\nconst x').includes('<code>const x</code>'));
  // Un lien à demi écrit : le texte, tel quel, tant qu'il n'est pas fermé.
  for (const [partiel, attendu] of [
    ['[', '['], ['[tex', '[tex'], ['[texte]', '[texte]'], ['[texte](', '[texte]('],
    ['[texte](http', '[texte](http'], ['[texte](https://', '[texte](https://'],
    ['[texte](https://a.test', '[texte](https://a.test'], ['[texte](https://a.test/a(b', '[texte](https://a.test/a(b'],
    ['[texte](https://a.test)', 'texte'], ['voir [texte](https://a.test) puis [aut', 'voir texte puis [aut'],
  ]) {
    assert.equal(texteParle(partiel), attendu, partiel);
    assert.equal(liens(rendu(partiel)).length, attendu === partiel ? 0 : 1, partiel);
  }
  // Un gras ou un italique pas encore fermé : les signes se voient, sans rien casser.
  assert.equal(corps('un **gras en cou'), `${PARA}un **gras en cou</p>`);
  assert.equal(corps('un **gras** et *itali'), `${PARA}un <strong>gras</strong> et *itali</p>`);
  assert.equal(texteParle('un **gras** et *itali'), 'un gras et *itali');
});

/* ── 6. Le texte dit ──────────────────────────────────────────────────── */

test('texteParle : plus de marques, cas par cas', () => {
  const cas = [
    ['**gras**', 'gras'], ['__gras__', 'gras'], ['*italique*', 'italique'], ['_italique_', 'italique'],
    ['***les deux***', 'les deux'], ['un **gras** et _ital_ !', 'un gras et ital !'],
    ['# Titre', 'Titre'], ['###### Petit titre', 'Petit titre'], ['## Titre ##', 'Titre'],
    ['- a\n- b', 'a\nb'], ['* a\n* b', 'a\nb'], ['• a\n• b', 'a\nb'], ['+ a\n+ b', 'a\nb'],
    ['1. a\n2. b', 'a\nb'], ['1) a\n2) b', 'a\nb'], ['3. a', 'a'],
    ['[texte](https://a.test/p)', 'texte'], ['voir [la doc](https://a.test) ici', 'voir la doc ici'], ['[a](http://x.test) [b](https://y.test)', 'a b'],
    ['tape `ls -a` ici', 'tape ls -a ici'], ['`a`', 'a'],
    ['avant\n```js\nx = 1\n```\naprès', 'avant\naprès'], ['```\nseul\n```', ''], ['avant\n```\nouvert', 'avant'],
    ['a\n\nb', 'a\nb'], ['a\nb', 'a\nb'], ['a\n\n\n\nb', 'a\nb'],
    ['  a   b  \n  c ', 'a b\nc'], ['a\t\tb', 'a b'],
    ['- **gras** et [lien](https://a.test)', 'gras et lien'],
    ['# T\ntexte\n- a\n1. b\n```\ncode\n```\nfin', 'T\ntexte\na\nb\nfin'],
    ['', ''], ['   ', ''], ['\n\n', ''],
  ];
  for (const [entree, attendu] of cas) assert.equal(texteParle(entree), attendu, JSON.stringify(entree));
  // Ce qui n'est pas du texte ne plante pas.
  assert.equal(texteParle(null), '');
  assert.equal(texteParle(undefined), '');
  assert.equal(texteParle(42), '42');
  assert.deepEqual(analyserMarkdown(null), []);
  assert.deepEqual(analyserMarkdown(undefined), []);
});

test('texteParle : ni étoile, ni tiret de liste, ni dièse, ni accent grave, ni clôture, ni adresse', () => {
  const dit = texteParle('# Titre\n\n**Gras**, *italique* et `code`.\n\n- un\n- deux\n\n1. trois\n\n```\ncode\n```\n\n[lien](https://a.test/secret?token=1)');
  assert.equal(dit, 'Titre\nGras, italique et code.\nun\ndeux\ntrois\nlien');
  for (const interdit of ['*', '_', '#', '`', '- ', 'http', 'token', '](']) assert.ok(!dit.includes(interdit), interdit);
});

test('texteParle : un texte sans marque revient inchangé, `_` et `*` d\'un mot restent', () => {
  for (const t of [
    'Bonjour, il fait 21,5 °C dans le salon.', 'Salut ! Ça va ?', 'snake_case et snake_case_name', '2 * 3 = 6', '5*6*7', 'a_b_c', 'x * y * z',
    'Un texte avec des accents : é è à ù ç œ.', 'Prix : 3,50 € (TTC)', 'a < b et b > c', '<b>pas du html</b>', 'a ** b', 'la clé _ du système',
    'https://a.test/un_chemin_long', '![image](https://a.test/x.png)', '[x](javascript:alert(1))', '> citation', 'un seul mot',
    '日本語のテキスト', 'emoji 😀 ok', 'a ` b',
  ]) assert.equal(texteParle(t), t, JSON.stringify(t));
});

test('texteParle : idempotent sur un lot de textes', () => {
  for (const t of CORPUS) assert.equal(texteParle(texteParle(t)), texteParle(t), JSON.stringify(t));
});

/** Un lot de réponses de toutes les formes. */
const CORPUS = [
  REPONSE,
  'Bonjour **Alice**, il est *tard*.',
  '# Titre\n\nUn paragraphe.\n\n## Sous-titre\n\n- a\n- b\n  suite\n\n1. un\n2. deux',
  'Voici le code :\n\n```python\nprint("**pas gras**")\n```\n\nEt `une ligne` en plus.',
  'Voir [la page](https://a.test/x_y_z?q=1&r=2) ou [l\'autre](http://b.test/(c)).',
  'snake_case_name, 2 * 3 * 4 et 5*6*7 ; _vrai italique_ et *autre*.',
  '**gras avec *italique* dedans** et *italique avec **gras** dedans*',
  '<script>alert(1)</script> [x](javascript:alert(1)) ![i](https://a.test/x.png)',
  '- a\n- b\n1. c\n2. d\n- e',
  '1. étape\n   ```\n   commande\n   ```\n2. suite',
  '**non fermé et `code non fermé et [lien non fermé](https://a.test',
  'Une phrase avec des insécables !',
  '  espaces   en   trop  \n\n\n  autre ligne  ',
  '',
  'Texte simple sans aucune marque.',
];

test('texteParle et le rendu lisent la même chose : le texte visible du rendu est le texte dit', () => {
  const decoder = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&');
  const visible = (texte) => {
    const sansCode = rendu(texte).replace(/<pre[^>]*>[\s\S]*?<\/pre>/g, '');
    let brut = sansCode.replace(/<br\/>|<\/p>|<\/li>|<\/div>/g, '\n'), avant;
    do { avant = brut; brut = brut.replace(/<[^>]*>/g, ''); } while (brut !== avant);
    const lignes = decoder(brut).split('\n');
    return lignes.map((l) => l.replace(/[ \t]{2,}/g, ' ').trim()).filter((l) => l !== '').join('\n');
  };
  for (const t of CORPUS) assert.equal(texteParle(t), visible(t), JSON.stringify(t));
});

test('cohérence : une marque que le rendu applique est une marque que le texte dit retire, et inversement', () => {
  // Gras, italique, lien, code : le rendu en fait un nœud, la parole retire la marque.
  for (const [t, balise] of [['**x**', '<strong>'], ['__x__', '<strong>'], ['*x*', '<em>'], ['_x_', '<em>'], ['`x`', '<code'], ['[x](https://a.test)', '<a ']]) {
    assert.ok(rendu(t).includes(balise), t);
    assert.equal(texteParle(t), 'x', t);
  }
  // Un `_collé_au_mot` que le rendu ne met pas en italique reste intact dans la parole.
  for (const t of ['mot_collé_au_mot', 'a_b', 'un_mot_ici', '5*6*7']) {
    assert.ok(!rendu(t).includes('<em'), t);
    assert.equal(texteParle(t), t);
  }
  // Et pour chaque texte du lot : exactement les marques que la parole retire sont celles que le rendu pose.
  for (const t of CORPUS) {
    const arbre = JSON.stringify(analyserMarkdown(t));
    const rendu_ = rendu(t);
    assert.equal(/"type":"(gras|titre)"/.test(arbre), rendu_.includes('<strong>'), t);
    assert.equal(/"type":"italique"/.test(arbre), rendu_.includes('<em>'), t);
    assert.equal(/"type":"lien"/.test(arbre), rendu_.includes('<a '), t);
  }
});

/* ── La forme du rendu ────────────────────────────────────────────────── */

test('le rendu : un <div> qui casse les mots, des marges serrées, rien avant le premier ni après le dernier', () => {
  const html = rendu('un\n\ndeux\n\n- a\n- b\n\n```\nx\n```\n\ntrois');
  assert.ok(html.startsWith('<div style="word-break:break-word">') && html.endsWith('</div>'));
  assert.ok(html.includes(`<div style="word-break:break-word">${PARA}un</p>`), 'le premier bloc sans marge haute');
  assert.ok(html.includes(`${PARA_SUIVANT}deux</p>`) && html.includes(`${PARA_SUIVANT}trois</p>`));
  assert.ok(html.endsWith(`${PARA_SUIVANT}trois</p></div>`), 'le dernier bloc sans marge basse');
  // Aucune marge basse nulle part : tout l'espace est au-dessus du bloc, donc le dernier n'a rien dessous.
  for (const [, marge] of html.matchAll(/margin:([^;"]*)/g)) assert.match(marge, /^(0|0\.5em 0 0|0\.2em 0 0)$/, marge);
  assert.ok(html.includes('<ul style="margin:0.5em 0 0;padding-left:1.4em">'));
  assert.equal(rendu('').replace(/\s/g, ''), '<divstyle="word-break:break-word"></div>');
});

test('le rendu : le bloc de code est préformaté, défile en travers et prend les variables du thème', () => {
  const html = corps('```\nligne longue\n```');
  assert.ok(html.startsWith('<div style="margin:0"><pre style="'));
  const style = /<pre style="([^"]*)"/.exec(html)[1];
  assert.ok(style.includes('margin:0;'), style);
  assert.ok(style.includes('overflow-x:auto'), style);
  assert.ok(style.includes('background:var(--o-s2)'), style);
  assert.ok(style.includes('font-family:var(--o-mono, ui-monospace, monospace)'), style);
  assert.ok(html.endsWith('<code>ligne longue</code></pre></div>'));
  // Un bloc de code qui n'est pas le premier : la marge est sur l'enveloppe, pas sur le <pre>.
  assert.ok(corps('a\n\n```\nx\n```').includes('<div style="margin:0.5em 0 0"><pre style="margin:0;'));
});

test('le rendu : aucune couleur écrite en dur, rien que les variables du thème', () => {
  const html = rendu(REPONSE + '\n\n' + CORPUS.join('\n\n'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(html) && !/rgba?\(|hsla?\(/.test(html), 'pas de couleur');
  assert.ok(html.includes('var(--o-s2)') && html.includes('color:inherit'));
  assert.ok(!/(^|[;"])color:(?!inherit)/.test(html), 'seul `color:inherit` pose une couleur');
});

test('le rendu : sans propriété `texte`, ou avec autre chose qu\'une chaîne, il ne lève pas', () => {
  assert.equal(rendre(RenduMarkdown, {}).replace(/\s/g, ''), '<divstyle="word-break:break-word"></div>');
  assert.equal(rendre(RenduMarkdown, { texte: null }).replace(/\s/g, ''), '<divstyle="word-break:break-word"></div>');
  assert.ok(rendre(RenduMarkdown, { texte: 12 }).includes('12'));
  // Les fins de ligne de Windows se lisent comme les autres.
  assert.equal(corps('a\r\nb\r\n\r\nc'), `${PARA}a<br/>b</p>${PARA_SUIVANT}c</p>`);
  assert.equal(corps('- a\r\n- b'), corps('- a\n- b'));
});

test('l\'arbre : des blocs, des lignes en ligne, une forme stable', () => {
  assert.deepEqual(analyserMarkdown('Bonjour **toi**\n- a\n1. b\n## T\n```\nc\n```'), [
    { type: 'paragraphe', enfants: [{ type: 'texte', texte: 'Bonjour ' }, { type: 'gras', enfants: [{ type: 'texte', texte: 'toi' }] }] },
    { type: 'liste', ordonnee: false, debut: 1, elements: [[{ type: 'texte', texte: 'a' }]] },
    { type: 'liste', ordonnee: true, debut: 1, elements: [[{ type: 'texte', texte: 'b' }]] },
    { type: 'titre', niveau: 2, enfants: [{ type: 'texte', texte: 'T' }] },
    { type: 'code', texte: 'c' },
  ]);
  assert.deepEqual(analyserMarkdown('a\nb')[0].enfants, [{ type: 'texte', texte: 'a' }, { type: 'saut' }, { type: 'texte', texte: 'b' }]);
  assert.deepEqual(analyserMarkdown('[x](https://a.test)')[0].enfants, [{ type: 'lien', texte: 'x', href: 'https://a.test' }]);
  // Pure : même entrée, même arbre, et l'entrée n'est pas modifiée.
  assert.deepEqual(analyserMarkdown(REPONSE), analyserMarkdown(REPONSE));
});

/* ── 7. La source ─────────────────────────────────────────────────────── */

test('la source : ni dangerouslySetInnerHTML, ni innerHTML, ni eval, ni new Function, ni localeCompare, ni couleur en dur, ni CR', () => {
  for (const chemin of ['src/markdownsur.js', 'src/rendumarkdown.jsx']) {
    const brut = readFileSync(new URL('../' + chemin, import.meta.url), 'utf8');
    assert.ok(!brut.includes('\r'), `${chemin} : LF seulement`);
    for (const interdit of [/dangerouslySetInnerHTML/, /innerHTML/, /outerHTML/, /insertAdjacentHTML/, /\beval\s*\(/, /new\s+Function/, /localeCompare/, /document\.write/]) {
      assert.doesNotMatch(brut, interdit, `${chemin} : ${interdit}`);
    }
    assert.doesNotMatch(brut, /#[0-9a-fA-F]{3,8}\b/, `${chemin} : pas de couleur hexadécimale`);
    assert.doesNotMatch(brut, /\brgba?\s*\(|\bhsla?\s*\(/, `${chemin} : pas de couleur rgb / hsl`);
    assert.doesNotMatch(brut, /\p{Extended_Pictographic}/u, `${chemin} : pas d'emoji`);
  }
});

test('la source : les modules purs n\'importent ni React ni le navigateur ; le rendu ne mémoïse qu\'un appel', () => {
  const pur = lire('src/markdownsur.js');
  assert.doesNotMatch(pur, /^import\b/m, 'markdownsur.js n\'importe rien');
  assert.doesNotMatch(pur, /\b(window|document|navigator|localStorage)\b/);
  const jsx = lire('src/rendumarkdown.jsx');
  assert.match(jsx, /useMemo\(\(\) => analyserMarkdown\(texte\), \[texte\]\)/, 'une analyse par texte');
  assert.deepEqual([...jsx.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['react', './markdownsur.js']);
  // Les expressions régulières ne touchent pas le texte libre : seulement des classes de caractères et des chaînes bornées.
  assert.doesNotMatch(pur, /\(\.\*\)|\.\*\?|\(\[\^[^\]]*\]\*\)[*+]/, 'pas d\'expression à retour arrière');
});

test('les exports : exactement ceux que les appelants importent', () => {
  assert.deepEqual(Object.keys(modMarkdown).sort(), ['analyserMarkdown', 'texteParle']);
  assert.deepEqual(Object.keys(modRendu), ['RenduMarkdown']);
  assert.equal(typeof analyserMarkdown, 'function');
  assert.equal(typeof texteParle, 'function');
  assert.equal(typeof RenduMarkdown, 'function');
});
