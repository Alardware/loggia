// ─────────────────────────────────────────────────────────────────────────────
// La page de présentation du site en ligne, et la langue de la démo (ADR 0415).
//
// `site/fr/` et `site/en/` disent ce qu'est Loggia à qui ne l'a pas : un moteur
// de recherche ne voyait que la maison fictive. Ces tests tiennent quatre
// choses : la page se lit sans script, les deux langues restent jumelles, ce
// qu'elle affirme reste vrai, et la démo parle la langue de son visiteur.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');
const SITE = 'https://alardware.github.io/loggia/';
const PAGES = { fr: lire('site', 'fr', 'index.html'), en: lire('site', 'en', 'index.html') };
const attribut = (h, re) => (h.match(re) || [])[1] || '';

test('la maison de démonstration parle la langue de la démo, jamais « fr » en dur', () => {
  /* Le défaut du 23/12 : sans `?lang=`, un visiteur anglais avait le titre et les pièces en anglais, et tous les menus en
   * français — `hass.language` l'emportait sur la langue du navigateur. */
  const demo = lire('src', 'demo.js');
  const hass = demo.slice(demo.indexOf('  el.hass = {'), demo.indexOf('    callWS:', demo.indexOf('  el.hass = {')));
  assert.ok(hass.length > 200, 'repère disparu : el.hass');
  assert.match(hass, /\n {4}language: LANGUE_DEMO,\n/);
  assert.ok(!/language: '/.test(hass), 'une langue écrite en dur revient');
});

test('hass.language décide de la langue quand rien n’est choisi', async () => {
  const { preparerLangue, langueDeHA } = await import('../src/i18n.js');
  assert.equal(langueDeHA({ language: 'en' }), 'en');
  assert.equal(langueDeHA({ language: 'de' }), 'de');
  assert.equal(typeof preparerLangue, 'function');
});

test('la pastille de la démo mène à la présentation, dans une langue qui existe', () => {
  const demo = lire('src', 'demo.js');
  assert.ok(demo.includes("page.hreflang = LANGUE_DEMO === 'fr' ? 'fr' : 'en';") && demo.includes("page.href = './' + page.hreflang + '/';"));
  assert.ok(demo.includes('badge.append(texte, page, lien);'), 'les mentions légales restent sur la pastille (LCEN)');
});

for (const [langue, h] of Object.entries(PAGES)) {
  const autre = langue === 'fr' ? 'en' : 'fr';

  test('présentation ' + langue + ' : lisible sans JavaScript, un seul titre, un titre et une description de bonne longueur', () => {
    assert.ok(h.includes('<html lang="' + langue + '">'));
    assert.ok(h.includes('<meta name="viewport" content="width=device-width, initial-scale=1" />'));
    assert.equal(h.split('<h1').length - 1, 1);
    // Des données structurées, oui ; du code, non.
    assert.ok(!/<script(?! type="application\/ld\+json")/i.test(h), 'la page exécute un script');
    assert.ok(h.includes('<main id="contenu">') && h.includes('href="#contenu"'), 'lien d’évitement');
    const titre = attribut(h, /<title>([^<]+)<\/title>/);
    assert.ok(titre.startsWith('Loggia — ') && titre.includes('Home Assistant') && titre.length <= 62, titre);
    const desc = attribut(h, /<meta name="description" content="([^"]+)"/);
    assert.ok(desc.length >= 70 && desc.length <= 160, desc.length + ' caractères');
    const texte = h.slice(h.indexOf('<body>')).replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
    assert.ok(texte.length >= 350, 'il ne reste que ' + texte.length + ' mots à lire');
  });

  test('présentation ' + langue + ' : sa propre adresse, et sa jumelle annoncée dans les deux sens', () => {
    assert.ok(h.includes('<link rel="canonical" href="' + SITE + langue + '/" />'));
    assert.equal(h.split('rel="canonical"').length - 1, 1);
    for (const [code, ou] of [['fr', 'fr'], ['en', 'en'], ['x-default', 'en']]) {
      assert.ok(h.includes('<link rel="alternate" hreflang="' + code + '" href="' + SITE + ou + '/" />'), 'hreflang ' + code);
    }
    assert.ok(h.includes('href="../' + autre + '/" hreflang="' + autre + '"'), 'le lien vers l’autre langue');
    assert.ok(h.includes('href="../?lang=' + langue + '"'), 'la démo s’ouvre dans la langue de la page');
  });

  test('présentation ' + langue + ' : chaque fichier existe, chaque image se décrit, rien ne se charge d’ailleurs', () => {
    for (const [, src] of h.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)) {
      // La page est un cran sous la racine du site : une image s'y prend toujours par « ../ », et une seule fois.
      assert.ok(src.startsWith('../') && !src.includes('..', 2), 'chemin inattendu : ' + src);
      const nom = src.slice(3);
      assert.ok(existsSync(join(RACINE, 'site', nom)) || existsSync(join(RACINE, 'public', nom)), 'image absente : ' + src);
    }
    for (const [balise] of h.matchAll(/<img\b[^>]*>/g)) {
      assert.match(balise, /\bwidth="\d+" height="\d+"/, 'sans dimensions, la page saute au chargement');
      if (!balise.includes('logo.png')) assert.match(balise, /\balt="[^"]{25,}"/);
    }
    for (const [, u] of h.matchAll(/<(?:link|img|script)\b[^>]*(?:href|src)="(https?:[^"]+)"/g)) assert.ok(u.startsWith(SITE), 'ressource externe : ' + u);
    // Une capture en trop, ou oubliée après un changement.
    const servies = readdirSync(join(RACINE, 'site', 'images', langue));
    for (const f of servies) assert.ok(h.includes('../images/' + langue + '/' + f), 'capture inutilisée : ' + f);
    assert.ok(!h.includes('images/' + autre + '/'), 'une capture dans l’autre langue');
  });

  test('présentation ' + langue + ' : ce qu’elle affirme reste vrai', async () => {
    const ld = JSON.parse(attribut(h, /<script type="application\/ld\+json">([\s\S]+?)<\/script>/));
    const { LANGUES } = await import('../src/langues/index.js');
    assert.equal(ld['@type'], 'SoftwareApplication');
    assert.equal(ld.url, SITE + langue + '/');
    assert.deepEqual(ld.inLanguage, LANGUES.map((l) => l.code).filter((c) => c !== 'auto'));
    assert.ok(!/aggregateRating|"review"|ratingValue/.test(h), 'une note ou un avis inventé');
    // La version minimale est celle que HACS vérifie.
    const mini = JSON.parse(lire('hacs.json')).homeassistant.split('.').slice(0, 2).join('.');
    assert.ok(h.split('Home Assistant ' + mini).length - 1 >= 2, 'version minimale : ' + mini);
    for (const m of ['mentions-legales', 'confidentialite', 'accessibilite']) assert.ok(h.includes('../legal/' + m + '.html'), m);
  });
}

test('les deux langues disent la même chose : mêmes titres, mêmes images, mêmes liens', () => {
  const plan = (h) => [...h.matchAll(/<(h[1-3]|section|img|li|dt|a)\b/g)].map((m) => m[1]).join(' ');
  assert.equal(plan(PAGES.fr), plan(PAGES.en));
  assert.deepEqual(readdirSync(join(RACINE, 'site', 'images', 'fr')).sort(), readdirSync(join(RACINE, 'site', 'images', 'en')).sort());
});

test('la présentation ne part jamais dans le paquet HACS', () => {
  for (const f of ['fr', 'en', 'images', 'presentation.css', 'partage-en.jpg']) assert.ok(!existsSync(join(RACINE, 'public', f)), f);
  const css = lire('site', 'presentation.css');
  assert.ok(!css.includes('@import') && !/url\(/.test(css), 'la feuille de style charge une ressource');
});
