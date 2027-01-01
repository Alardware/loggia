// ─────────────────────────────────────────────────────────────────────────────
// Le site en ligne, lisible par tous — et par ce qui n'a pas d'yeux (ADR 0063).
//
// Deux publics que la démo oubliait :
//
//   - un moteur de recherche ou un agent IA, qui n'exécute pas JavaScript et ne
//     voyait qu'un `<div id="root">` vide. Le site reçoit une description, des
//     données structurées, un contenu de repli, un `llms.txt`, un plan du site —
//     par le greffon `siteEnLigne`, donc JAMAIS dans le paquet HACS ;
//   - un lecteur d'écran, qui saute de titre en titre et lit le nom des images.
//     L'Accueil n'avait aucun titre ; les caméras et les icônes météo, aucun nom.
//
// Les pages légales ont leur propre fichier (pages_legales.test.mjs).
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');
const SITE = 'https://alardware.github.io/loggia/';
const LEGALES = readdirSync(join(RACINE, 'site', 'legal')).filter((n) => n.endsWith('.html')).sort();

function sources(dir = join(RACINE, 'src'), out = []) {
  for (const nom of readdirSync(dir)) {
    const p = join(dir, nom);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.jsx$/.test(nom)) out.push(p);
  }
  return out;
}

test('la page du paquet HACS reste nue : tout ce qui suit ne vit que sur le site', () => {
  const index = lire('index.html');
  // Les trois repères que le greffon remplace. S'ils bougent, il lève une erreur.
  for (const m of ['<title>Loggia</title>', '</head>', '<div id="root"></div>']) assert.ok(index.includes(m), 'repère disparu : ' + m);
  assert.ok(!/noscript|ld\+json|og:title|rel="canonical"/.test(index), 'la page servie par Home Assistant n’a pas besoin du référencement');
  const vite = lire('vite.config.js');
  assert.ok(vite.includes("transformIndexHtml: {") && vite.includes("order: 'pre',"));
  assert.ok(vite.includes("gabarit('_tete.html').replace('{{version}}', version)") && vite.includes("gabarit('_sans-script.html')"));
  assert.ok(vite.includes("filter: (src) => !basename(src).startsWith('_')"), 'un gabarit s’injecte, il ne se copie pas');
  assert.ok(vite.includes("if (mode === 'demo') config.plugins.push(siteEnLigne);"));
});

test('l’en-tête du site : une description, une adresse canonique, des données structurées valides', () => {
  const t = lire('site', '_tete.html');
  const desc = (t.match(/<meta name="description" content="([^"]+)"/) || [])[1] || '';
  // ASSERTION MODIFIÉE (23/12, ADR 0415) : 160 au plus, au lieu de 200 — au-delà, un moteur de recherche la coupe.
  assert.ok(desc.length >= 70 && desc.length <= 160, 'description de ' + desc.length + ' caractères');
  assert.ok(t.includes('<link rel="canonical" href="' + SITE + '" />'));
  for (const p of ['og:title', 'og:description', 'og:url', 'og:image', 'og:locale']) assert.ok(t.includes('property="' + p + '"'), p);
  // Rien ne se CHARGE d'ailleurs : l'adresse canonique et l'image de partage
  // sont des adresses du site lui-même, l'icône est relative.
  for (const m of t.matchAll(/<(?:link|script|img)\b[^>]*(?:href|src)="(https?:[^"]+)"/g)) assert.ok(m[1].startsWith(SITE), 'ressource externe : ' + m[1]);
  const brut = (t.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/) || [])[1];
  const ld = JSON.parse(brut.replace('{{version}}', '1.2.3'));
  assert.equal(ld['@type'], 'SoftwareApplication');
  assert.equal(ld.softwareVersion, '1.2.3', 'la version vient de package.json, à la construction');
  assert.equal(ld.offers.price, '0');
  assert.equal(ld.isAccessibleForFree, true);
  assert.equal(ld.author.name, 'Guillaume Alard');
  assert.ok(ld.license.endsWith('/LICENSE'));
  /* Audit du 10/12, S8 : une catégorie de la liste de Google, le lien vers le dépôt (« loggia » est aussi un mot
   * d'architecture), la capture de S3. Et JAMAIS de note ni d'avis : Loggia n'en a pas de vrais. */
  assert.equal(ld.applicationCategory, 'HomeApplication');
  assert.deepEqual(ld.sameAs, ['https://github.com/Alardware/loggia']);
  assert.equal(ld.screenshot, SITE + 'partage.jpg');
  assert.ok(!/aggregateRating|"review"|ratingValue|reviewCount/.test(brut), 'une note ou un avis inventé dans les données structurées');
});

test('l’image de partage : la vraie démo, en 1200 × 630, servie par le site seulement (audit du 10/12, S3)', () => {
  const t = lire('site', '_tete.html');
  assert.ok(t.includes('<meta property="og:image" content="' + SITE + 'partage.jpg" />'));
  assert.ok(t.includes('<meta property="og:image:width" content="1200" />') && t.includes('<meta property="og:image:height" content="630" />'));
  const alt = (t.match(/<meta property="og:image:alt" content="([^"]+)"/) || [])[1] || '';
  assert.ok(alt.length >= 40 && alt.includes('démonstration'), 'og:image:alt doit décrire l’image en une phrase');
  assert.ok(t.includes('<meta name="twitter:card" content="summary_large_image" />'));
  // Le fichier : un JPEG, aux dimensions annoncées (lues dans son marqueur SOF), léger.
  const img = readFileSync(join(RACINE, 'site', 'partage.jpg'));
  assert.ok(img[0] === 0xff && img[1] === 0xd8, 'partage.jpg n’est pas un JPEG');
  assert.ok(img.length <= 200 * 1024, 'partage.jpg pèse ' + img.length + ' octets');
  let i = 2, dims = null;
  while (i < img.length - 9 && !dims) {
    if (img[i] !== 0xff) { i++; continue; }
    const m = img[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) dims = [img.readUInt16BE(i + 7), img.readUInt16BE(i + 5)];
    else i += 2 + img.readUInt16BE(i + 2);
  }
  assert.deepEqual(dims, [1200, 630], 'partage.jpg ne mesure pas 1200 × 630');
  // Jamais dans `public/`, que toutes les constructions copient et que HACS livre.
  assert.ok(!existsSync(join(RACINE, 'public', 'partage.jpg')), 'l’image de partage partirait dans le paquet HACS');
});

test('le titre posé au démarrage redit celui que sert la page, Home Assistant compris (audit du 10/12, S1)', () => {
  const titre = 'Loggia — tableau de bord pour Home Assistant (démonstration)';
  assert.ok(titre.includes('Home Assistant'));
  // Le titre servi (vite.config.js) et celui que l'amorce pose : le même texte.
  assert.ok(lire('vite.config.js').includes("'<title>" + titre + "</title>'"), 'le titre servi a changé');
  const main = lire('src', 'main.jsx');
  assert.ok(main.includes("document.title = (cat && cat['" + titre + "'])\n      || '" + titre + "';"), 'le titre posé au démarrage ne redit plus le titre servi');
  assert.equal((main.match(/document\.title\s*=/g) || []).length, 1, 'un autre titre se pose au démarrage');
  assert.ok(!main.includes("'Loggia — démonstration'"), 'l’ancien titre, sans « Home Assistant », revient');
});

test('le titre de la démo garde « Home Assistant » dans les sept langues (audit du 10/12, S1)', async () => {
  const titre = 'Loggia — tableau de bord pour Home Assistant (démonstration)';
  for (const code of ['en', 'de', 'nl', 'it', 'es', 'pl']) {
    const cat = (await import('../src/langues/' + code + '.js')).default;
    assert.ok(typeof cat[titre] === 'string', code + ' : traduction absente du titre de la démo');
    assert.ok(cat[titre].includes('Home Assistant') && cat[titre].startsWith('Loggia — '), code + ' : ' + cat[titre]);
  }
});

test('llms.txt dit dans quelle langue la démo s’ouvre (audit du 10/12, S2)', () => {
  const l = lire('site', 'llms.txt');
  assert.ok(l.includes("the playable demo, in the visitor's browser language when it is one of the seven, French otherwise"));
  assert.ok(!/French by default/i.test(l), 'la démo ne s’ouvre pas en français par défaut : elle suit le navigateur');
  // Ce que la phrase décrit : la langue du navigateur, le français pour une langue hors des sept.
  const main = lire('src', 'main.jsx');
  assert.ok(main.includes('navigator.language') && main.includes('if (CHARGEURS[probable])'));
});

test('le plan du site ne date rien : mieux vaut pas de date qu’une date fausse (audit du 10/12, S5)', () => {
  assert.ok(!lire('site', 'sitemap.xml').includes('lastmod'), 'une date <lastmod> revient : la tenir à jour par un test, ou la retirer');
});

test('une adresse inconnue tombe sur une page de Loggia, pas sur celle de GitHub (audit du 10/12, S7)', () => {
  const h = lire('site', '404.html');
  assert.ok(h.includes('<html lang="fr">') && h.includes('<div lang="fr">') && h.includes('<div lang="en">'), 'en français et en anglais');
  assert.ok(h.includes('<meta name="viewport" content="width=device-width, initial-scale=1" />'));
  assert.equal(h.split('<h1').length - 1, 1);
  assert.ok(!/<script/i.test(h), 'la page 404 se lit sans JavaScript');
  assert.ok(h.includes('<a href="/loggia/">'), 'un lien vers la démo');
  // Servie à n'importe quelle profondeur : chaque chemin part de la racine du site, rien ne se charge d'ailleurs.
  for (const m of h.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(m[1].startsWith('/loggia/'), 'chemin relatif ou externe dans 404.html : ' + m[1]);
  // Hors du paquet HACS, et hors du plan du site.
  assert.ok(!existsSync(join(RACINE, 'public', '404.html')), '404.html partirait dans le paquet HACS');
  assert.ok(!lire('site', 'sitemap.xml').includes('404'));
});

test('sans JavaScript, la page dit ce qu’est Loggia et où aller — en français et en anglais', () => {
  const n = lire('site', '_sans-script.html');
  assert.ok(n.startsWith('<noscript>') && n.trimEnd().endsWith('</noscript>'));
  assert.equal(n.split('<h1').length - 1, 1);
  assert.ok(n.includes('<div lang="fr">') && n.includes('<div lang="en"'));
  assert.ok(n.includes('href="https://github.com/Alardware/loggia"'));
  for (const p of LEGALES) assert.ok(n.includes('href="./legal/' + p + '"'), 'page légale absente du repli : ' + p);
  assert.ok(!/<script|<img|<iframe/i.test(n), 'le repli ne charge rien');
});

test('llms.txt et le plan du site nomment chaque page', () => {
  const l = lire('site', 'llms.txt');
  assert.ok(l.startsWith('# Loggia\n') || l.startsWith('# Loggia\r\n'), 'un titre de niveau 1 en tête');
  assert.match(l, /^> .{80,}/m, 'un résumé en citation');
  assert.ok(l.includes('](https://github.com/Alardware/loggia)') && l.includes('](' + SITE + ')'));
  const plan = lire('site', 'sitemap.xml');
  assert.ok(plan.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(plan.includes('<loc>' + SITE + '</loc>'));
  for (const p of LEGALES) {
    assert.ok(l.includes('](' + SITE + 'legal/' + p + ')'), 'llms.txt oublie ' + p);
    assert.ok(plan.includes('<loc>' + SITE + 'legal/' + p + '</loc>'), 'le plan du site oublie ' + p);
  }
  // ASSERTION MODIFIÉE (23/12, ADR 0415) : la démo, les pages légales, et les deux pages de présentation.
  for (const l2 of ['fr', 'en']) assert.ok(l.includes('](' + SITE + l2 + '/)') && plan.includes('<loc>' + SITE + l2 + '/</loc>'), 'présentation oubliée : ' + l2);
  assert.equal(plan.split('<loc>').length - 1, LEGALES.length + 3, 'le plan du site nomme une page qui n’existe plus');
});

test('le site annonce les langues que Loggia parle VRAIMENT — les sept, pas deux', async () => {
  /* Audit du 03/10 : les données structurées, le repli sans JavaScript et
   * `llms.txt` disaient encore « français et anglais » bien après l'arrivée des
   * cinq autres langues (v3.70.0, ADR 0070) — et un moteur de recherche ou un
   * agent IA ne lit QUE ces textes-là. La liste qui fait foi est celle du
   * sélecteur : une huitième langue fera échouer ce test tant que le site ne
   * la nomme pas. */
  const { LANGUES, LOCALES } = await import('../src/langues/index.js');
  const codes = LANGUES.map((l) => l.code).filter((c) => c !== 'auto');
  const ANGLAIS = { fr: 'French', en: 'English', de: 'German', nl: 'Dutch', it: 'Italian', es: 'Spanish', pl: 'Polish' };
  const t = lire('site', '_tete.html');
  const n = lire('site', '_sans-script.html');
  const l = lire('site', 'llms.txt');
  for (const [nom, s] of [['_tete.html', t], ['_sans-script.html', n], ['llms.txt', l]]) {
    assert.ok(!/fran[çc]ais et (en )?anglais|French and English/i.test(s), nom + ' ne parle encore que de deux langues');
  }
  const ld = JSON.parse(t.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1].replace('{{version}}', '1.2.3'));
  assert.deepEqual(ld.inLanguage, codes, 'inLanguage ne suit plus la liste des langues');
  assert.ok(t.includes('<meta property="og:locale" content="' + LOCALES.fr.replace('-', '_') + '" />'));
  for (const x of codes.filter((y) => y !== 'fr')) {
    assert.ok(t.includes('<meta property="og:locale:alternate" content="' + LOCALES[x].replace('-', '_') + '" />'), 'og:locale:alternate oublie ' + x);
  }
  // Le repli reste bilingue : chaque bloc nomme les langues dans la sienne.
  const [blocFr, blocEn] = n.split('<div lang="en"');
  for (const c of codes) {
    const nomFr = LANGUES.find((x) => x.code === c).enFrancais;
    assert.ok(ANGLAIS[c], 'nom anglais inconnu pour ' + c + ' : l’ajouter ici, puis au site');
    assert.ok(ld.description.toLowerCase().includes(nomFr), 'la description des données structurées oublie : ' + nomFr);
    assert.ok(blocFr.includes(nomFr), 'le repli français oublie : ' + nomFr);
    assert.ok(blocEn.includes(ANGLAIS[c]), 'le repli anglais oublie : ' + ANGLAIS[c]);
    assert.ok(l.includes(ANGLAIS[c]) && l.includes('`' + c + '`'), 'llms.txt oublie : ' + c);
  }
});

test('chaque vue a un titre, et l’Accueil des titres de section', () => {
  const app = MONOLITHE;
  /* Les ambiances Hue — et leur titre de section — vivent depuis le 11/10
   * dans scenes.jsx, chargé à la demande ; le style des titres est partagé
   * par styles.js (tâche 6 bis du chantier Chauffage). Les cinq titres se
   * comptent donc sur les deux fichiers. */
  const sections = app + '\n' + lire('src', 'scenes.jsx');
  assert.ok(app.includes("<h1 className=\"o-vh\">{tr('Accueil')}</h1>"), 'l’Accueil n’a plus de titre de page');
  assert.ok(lire('src', 'index.css').includes('.o-vh { position: absolute !important; width: 1px; height: 1px;'), 'lu, pas vu');
  assert.ok(!sections.includes('<div style={sectionTitle}>'), 'un titre de section est redevenu un simple bloc');
  assert.equal(sections.split('<h2 style={sectionTitle}>').length - 1, 5);
  // Un h2 sans ces deux annulations changerait de taille et de marge à l'œil.
  assert.ok(lire('src', 'styles.js').includes("export const sectionTitle = { margin: 0, fontWeight: 400,"));
});

test('aucune image sans texte alternatif, et celles qui disent quelque chose ont un nom', () => {
  for (const p of sources()) {
    const s = readFileSync(p, 'utf8');
    // Jusqu'au `/>` : un `=>` dans un attribut fermerait trop tôt une regex naïve.
    // L'espace écarte les `<img>` cités dans un commentaire.
    for (const m of s.matchAll(/<img\s/g)) {
      const balise = s.slice(m.index, s.indexOf('/>', m.index) + 2);
      assert.ok(/\salt=/.test(balise), p + ' : <img> sans alt — ' + balise.slice(0, 70));
    }
  }
  // Le flux d'une caméra porte le nom de la caméra, sous ses trois formes.
  const cam = lire('src', 'camera.jsx');
  assert.ok(cam.includes("const dit = nom ? tr('Caméra {x}, en direct', { x: nom }) : tr('Flux de la caméra');"));
  // ASSERTION MODIFIÉE (10/12, ADR 0398, P11b) : la vignette porte aussi `actif`, sa place à l'écran.
  assert.ok(cam.includes('<video ref={vidRef} aria-label={dit}') && cam.includes('<img ref={imgRef} alt={dit}') && cam.includes('kind="camera" alt={dit} actif={vueVignette} />'));
  const app = MONOLITHE;
  // ASSERTION MODIFIÉE (01/01, ADR 0449) : le lecteur se déplace vers la vue en grand ; les tuiles donnent le nom à `CamFlux`, qui le lui passe.
  assert.ok(app.includes('online={c.online} nom={c.label} grand=') && app.includes('online={online} nom={nom} grand='), 'les tuiles ne donnent plus le nom de la caméra');
  assert.ok(lire('src', 'camflux.jsx').includes('<CamLive hass={hass} haid={haid} online={online} nom={nom} />'), 'le nom arrive jusqu’au lecteur');
  // L'icône météo dit la condition — plus « météo », et jamais alt vide + étiquette.
  const wx = lire('src', 'wxutil.jsx');
  assert.ok(wx.includes('<img src={src} alt={nom}') && wx.includes('role="img" aria-label={nom}'));
  assert.ok(!wx.includes("aria-label={tr('météo')}") && !/alt=""\s+aria-label/.test(wx));
  const en = lire('src', 'langues', 'en.js');
  for (const c of ["'Tornade':", "'Lever du soleil':", "'Coucher du soleil':", "'Caméra {x}, en direct':"]) assert.ok(en.includes(c), 'traduction absente : ' + c);
});

test('l’audit de contraste se rejoue : ?theme= dans la démo', () => {
  const main = lire('src', 'main.jsx');
  assert.ok(main.includes("const th = q.get('theme');"));
  assert.ok(main.includes("if (th != null && /^[a-z]{0,20}$/.test(th)) localStorage.setItem('loggia-theme', th);"));
});
