// Lot D (ADR 0406) : la puissance d'une lampe et d'une pièce (C19), le point du disjoncteur au rail (C17), et ce que
// chaque vue branche — à la demande, sans `entity_id` en dur, sans <select>, et la démo qui porte chaque cas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });

const { capteurPuissanceLampe, puissanceLampe, puissancePiece } = await import('../src/puissancepiece.js');
const { pointsAttention, iconePoint } = await import('../src/attention.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const W = (w, plus = {}) => ({ state: String(w), attributes: { device_class: 'power', unit_of_measurement: 'W', ...plus } });

test('C19 — la lampe allumée dit ce que tire SON capteur, s’il est seul et visible', () => {
  const S = { 'light.l': { state: 'on', attributes: {} }, 'sensor.p': W(8.4), 'sensor.diag': W(1), 'sensor.t': { state: '21', attributes: { device_class: 'temperature' } } };
  const meta = (id) => (id === 'sensor.diag' ? { category: 'diagnostic' } : {});
  const voisins = ['light.l', 'sensor.p', 'sensor.diag', 'sensor.t'];
  assert.equal(capteurPuissanceLampe('light.l', voisins, S, meta), 'sensor.p');
  assert.equal(puissanceLampe('light.l', voisins, S, meta), 8.4);
  // Deux capteurs de puissance : on ne choisit pas lequel est celui de l'ampoule.
  assert.equal(puissanceLampe('light.l', [...voisins, 'sensor.p2'], { ...S, 'sensor.p2': W(3) }, meta), null);
  assert.equal(puissanceLampe('light.l', voisins, { ...S, 'light.l': { state: 'off', attributes: {} } }, meta), null, 'éteinte : rien');
  assert.equal(puissanceLampe('light.l', voisins, { ...S, 'sensor.p': W('unavailable') }, meta), null);
  assert.equal(puissanceLampe('light.l', voisins, S, (id) => (id === 'sensor.p' ? { hidden: true } : meta(id))), null);
  assert.equal(puissanceLampe('light.l', ['light.l', 'sensor.k'], { ...S, 'sensor.k': W(0.012, { unit_of_measurement: 'kW' }) }, meta), 12);
});

test('C19 — la pièce : les prises allumées qui mesurent, un capteur partagé compté une fois', () => {
  const S = {
    'switch.a': { state: 'on' }, 'switch.b': { state: 'on' }, 'switch.c': { state: 'on' }, 'switch.d': { state: 'off' }, 'switch.e': { state: 'on' },
    'sensor.pa': W(1000), 'sensor.multi': W(250), 'sensor.pd': W(40),
  };
  const lire = (id) => ({ 'switch.a': { prise: true, puissance: 'sensor.pa' }, 'switch.b': { prise: true, puissance: 'sensor.multi' },
    'switch.c': { prise: true, puissance: 'sensor.multi' }, 'switch.d': { prise: true, puissance: 'sensor.pd' }, 'switch.e': { prise: true } })[id];
  const p = puissancePiece(['switch.a', 'switch.b', 'switch.c', 'switch.d', 'switch.e', 'light.x'], S, lire);
  assert.equal(p.n, 3, 'éteinte ou sans mesure : elle ne compte pas');
  assert.equal(p.watts, 1250);
  assert.equal(p.prises[0].id, 'switch.a');
  assert.equal(puissancePiece(['switch.d', 'switch.e'], S, lire), null, 'sans mesure, rien');
});

test('C17 — le rail : « Disjoncteur presque au maximum », une alerte qui mène à l’Énergie', () => {
  const S = { 'sensor.reseau': { state: '5800', attributes: { friendly_name: 'Compteur', unit_of_measurement: 'W' } } };
  const pts = pointsAttention({ S, veilles: { signales: ['disjoncteur:sensor.reseau'] } });
  assert.equal(pts.length, 1);
  assert.equal(pts[0].titre, 'Disjoncteur presque au maximum');
  assert.equal(pts[0].niveau, 'alerte');
  assert.equal(pts[0].vue, 'energie');
  assert.equal(iconePoint(pts[0]), 'bolt');
});

test('C17 — la carte des veilles : seulement souscription ET mesure connues, bornes du serveur, sans commande', () => {
  const v = lire('src/views/veilles.jsx');
  assert.match(v, /\{etat\.disjoncteur && etat\.disjoncteur\.kva > 0 && etat\.disjoncteur\.mesure && \(/);
  assert.match(v, /const CHARGE_DISJONCTEUR = \{ min: 50, max: 100 \};\nconst DUREE_DISJONCTEUR = \{ min: 1, max: 30 \};/);
  assert.match(lire('custom_components/loggia/disjoncteur.py'), /SEUIL_BORNES = \(50, 100\)\nDUREE_BORNES = \(1, 30\)/);
  assert.match(v, /\{signaux\('disjoncteur', valeurBrute\)\}/);
});

const SANS_ENTITE = /'(sensor|switch|light|binary_sensor)\.[a-z0-9_]+'/;

test('lot D — les nouveaux fichiers ne nomment aucune entité, et aucun menu natif', () => {
  for (const f of ['src/energieclasse.js', 'src/energiecomptes.js', 'src/puissancepiece.js', 'src/puissancepiece.jsx', 'src/views/energieclasse.jsx', 'src/views/energiereglages.jsx']) {
    const s = lire(f);
    assert.doesNotMatch(s, SANS_ENTITE, f + ' nomme une entité');
    assert.doesNotMatch(s, /<select\b/, f + ' : un <select> natif');
    assert.doesNotMatch(s, /#[0-9a-fA-F]{3,6}\b|rgba?\(/, f + ' : une couleur en dur');
  }
});

test('lot D — la vue Énergie charge « Qui consomme le plus » et ses feuilles à la demande, la carte en approchant', () => {
  const e = lire('src/views/energie.jsx');
  assert.match(e, /const QuiConsomme = lazyRecharge\(\(\) => import\('\.\/energieclasse\.jsx'\)/);
  assert.match(e, /const FeuilleReglagesEnergie = lazyRecharge\(\(\) => import\('\.\/energiereglages\.jsx'\)/);
  assert.match(e, /<QuandVisible hauteur=\{320\}>\s*<Suspense fallback=\{null\}>\s*<QuiConsomme /);
  // Les réglages ne s'ouvrent qu'en édition : la découverte d'abord.
  assert.match(e, /\{edit && <BandeauEdition [^]*?extra=\{<button type="button" onClick=\{\(\) => setReglages\(true\)\}/);
  // Le jeton du disjoncteur : la saisie l'emporte sur la découverte, et rien quand la maison revend.
  assert.match(e, /const souscrit = kvaSaisi > 0 \? \{ kva: kvaSaisi \} : souscriptionDecouverte\(/);
  assert.match(e, /const charge = !exporting && souscrit \? chargeDisjoncteur\(importW, souscrit\.kva\) : null;/);
  const h = lire('src/views/energiehisto.jsx');
  assert.match(h, /const FeuilleContrat = lazyRecharge\(\(\) => import\('\.\/energiereglages\.jsx'\)/);
  assert.match(h, /\{!multi && !varie && prix\.valeur != null && compteursConso\(EN\)\.length > 0 && \(/, 'pas de comparaison à plus de deux prix ni sur un prix qui varie');
  const p = lire('src/vues/piece.jsx');
  assert.match(p, /const PuissancePiece = lazyRecharge\(\(\) => import\('\.\.\/puissancepiece\.jsx'\)\);/);
});

test('lot D — « Me prévenir » au soleil passe par la sorte serveur, et rien ne se lance', () => {
  const c = lire('src/conseilsui.jsx');
  assert.match(c, /sorte="soleil"/);
  assert.doesNotMatch(c, /turn_on|callService\(/);
  assert.match(lire('custom_components/loggia/rappels.py'), /SORTES = \("hc", "creux", "soleil"\)/);
});

test('lot D — la démo porte chaque cas, ses noms dans les six langues', () => {
  const d = lire('src/demo.js');
  assert.match(d, /stat_consumption: 'sensor\.prise_pc_bureau_atlas_energy', included_in_stat: 'sensor\.tableau_bureau_energie'/);
  assert.match(d, /'sensor\.compteur_puissance_souscrite': s\(9, \{ friendly_name: 'Compteur puissance souscrite', unit_of_measurement: 'kVA' \}\)/);
  assert.match(d, /: \/\^\(light\\\.ampoule_chambre\|sensor\\\.ampoule_chambre_puissance\)\$\/\.test\(id\) \? 'ampoule_chambre'/);
  // La carte « Disjoncteur » des veilles : la souscription du compteur de la démo, et la veille allumée d'emblée.
  assert.match(d, /    disjoncteur: \{ kva: 9, mesure: true \},/);
  assert.match(d, /  disjoncteur: \{ actif: true, seuil: 90, duree_min: 3 \},/);
  for (const nom of ['Tableau du bureau', 'Compteur puissance souscrite', 'Ampoule Chambre puissance']) {
    assert.match(d, new RegExp("^  '" + nom + "': \\{ en: '[^']+', de: '[^']+', nl: '[^']+', it: '[^']+', es: '[^']+', pl: '[^']+' \\},$", 'm'), nom);
  }
});

test('lot D — chaque texte du lot a sa traduction dans les six catalogues', () => {
  const bloc = (l) => {
    const s = lire('src/langues/' + l + '.js');
    const i = s.indexOf('// Lot D (ADR 0406) — début'), j = s.indexOf('// Lot D (ADR 0406) — fin');
    assert.ok(i > 0 && j > i, l + ' : bloc du lot D introuvable');
    return [...s.slice(i, j).matchAll(/^ {2}'([^']+)': /gm)].map(m => m[1]);
  };
  const en = bloc('en');
  assert.ok(en.length >= 50);
  for (const l of ['de', 'nl', 'it', 'es', 'pl']) assert.deepEqual(bloc(l), en, l);
  // Un pluriel polonais a ses trois formes.
  assert.match(lire('src/langues/pl.js'), /^ {2}'\{n\} prises allumées': \{ few: '[^']+', many: '[^']+', other: '[^']+' \},$/m);
});
