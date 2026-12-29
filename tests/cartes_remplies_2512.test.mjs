// ───────────────────────────────────────────────────────────
// Le bas des cartes larges (25/12, ADR 0421) : l'objet d'un appareil qu'on reconnaît, la barre d'un pourcentage, la journée du
// reste — ou rien. La bande du jour se calcule à sec ; toutes les cartes d'une page lisent l'historique en UNE demande.
// ───────────────────────────────────────────────────────────
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const J = await import('../src/journeecarte.js');
const { default: Pied, piedOrdinaire } = await import('../src/piedcarte.jsx');
const { RoomGenericCard } = await import('../src/cartes/generique.jsx');
const { RoomLightCard } = await import('../src/cartes/lumiere.jsx');
const { default: CarteBorneContenu } = await import('../src/carteborne.jsx');
const { CarteElectro } = await import('../src/electromenager.jsx');
const { CarteAnimal } = await import('../src/animaux.jsx');
const { vueAnimal } = await import('../src/animauxvue.js');
const { estLinge, enMarche } = await import('../src/electromenager.js');
const { historiqueDemo } = await import('../src/demo.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const DEBUT = new Date(2026, 11, 25).getTime();
const a = (h, m = 0) => new Date(2026, 11, 25, h, m).getTime();
const pt = (t, s) => ({ t, s });
const pres = (x, y, d = .05) => assert.ok(Math.abs(x - y) <= d, x + ' ≠ ' + y);
const st = (state, attributes = {}, change = a(8)) => ({ state: String(state), attributes, last_changed: new Date(change).toISOString() });

/* ─── Le calcul de la bande ─── */

test('ce qui tourne : ses périodes, sa durée, sa place dans la journée', () => {
  const points = [pt(DEBUT, 'off'), pt(a(6), 'on'), pt(a(8, 15), 'off'), pt(a(15, 50), 'on')];
  const liste = J.periodes(points, { debut: DEBUT, maintenant: a(17, 40) });
  assert.deepEqual(liste, [[a(6), a(8, 15)], [a(15, 50), a(17, 40)]], 'encore allumé : la période court jusqu’à maintenant');
  const b = J.bandeDuJour(liste, { debut: DEBUT, maintenant: a(17, 40) });
  assert.equal(b.texte, '4 h 05');
  pres(b.creneaux[0].x, 25); pres(b.creneaux[0].l, 9.375);
  pres(b.la, 73.61); pres(b.creneaux[1].x + b.creneaux[1].l, b.la);
});

test('rien à dire, rien à montrer', () => {
  const o = { debut: DEBUT, maintenant: a(17, 40) };
  assert.equal(J.bandeDuJour([], o), null, 'pas d’activité');
  assert.equal(J.bandeDuJour(null, o), null);
  assert.equal(J.bandeDuJour([[DEBUT, a(17, 40)]], o), null, 'allumé toute la journée : une bande pleine n’apprend rien');
  assert.equal(J.bandeDuJour([[a(1, 0), a(17, 40)]], { ...o, maintenant: a(17, 40) }).texte, '16 h 40', 'une heure éteint la nuit : ça se dit');
  assert.equal(J.bandeDuJour([[a(9), a(9) + 20000]], o), null, 'vingt secondes : « 0 min » ne dit rien');
  assert.equal(J.bandeDuJour([[DEBUT, DEBUT]], { debut: DEBUT, maintenant: DEBUT }), null, 'à minuit pile');
});

test('ce qui se produit dit sa dernière heure ; un passage se voit toujours, jamais dans l’avenir', () => {
  const passages = J.passages([pt(DEBUT, '0'), pt(a(1, 20), '1'), pt(a(5, 50), '2'), pt(a(8), 'unavailable'), pt(a(8, 5), '2'), pt(a(16, 10), '3'), pt(a(17, 39), '4')], { debut: DEBUT });
  assert.deepEqual(passages.map(p => p[0]), [a(1, 20), a(5, 50), a(16, 10), a(17, 39)], 'une hausse, un passage ; un capteur muet n’en est pas un');
  const b = J.bandeDuJour(passages, { debut: DEBUT, maintenant: a(17, 40), dit: 'heure' });
  assert.equal(b.texte, 'à 17:39');
  assert.equal(b.creneaux.length, 4);
  b.creneaux.forEach(c => { assert.ok(c.l >= J.CRENEAU_MIN); assert.ok(c.x + c.l <= b.la + 1e-9, 'rien après maintenant'); });
  assert.deepEqual(J.passages([pt(DEBUT, '4'), pt(a(0, 1), '0'), pt(a(7), '1')], { debut: DEBUT }), [[a(7), a(7)]], 'la remise à zéro de minuit n’est pas un passage');
  // Un mouvement en cours, puis un mouvement fini.
  const mv = (fin) => J.bandeDuJour(J.periodes([pt(DEBUT, 'off'), pt(a(10), 'on'), ...(fin ? [pt(a(10, 2), 'off')] : [])], { debut: DEBUT, maintenant: a(10, 5) }), { debut: DEBUT, maintenant: a(10, 5), dit: 'heure' }).texte;
  assert.equal(mv(false), 'maintenant');
  assert.equal(mv(true), 'à 10:02', 'l’heure de sa fin, comme « Dernier mouvement à »');
});

test('deux passages rapprochés font un seul créneau ; la journée suit le calendrier, pas « 24 h »', () => {
  const b = J.bandeDuJour([[a(9), a(9)], [a(9, 5), a(9, 5)]], { debut: DEBUT, maintenant: a(17), dit: 'heure' });
  assert.equal(b.creneaux.length, 1);
  for (const [m, j] of [[2, 29], [9, 25], [11, 25]]) {
    const debut = new Date(2026, m, j).getTime(), fin = new Date(J.finDuJour(debut));
    assert.equal(fin.getHours() + fin.getMinutes(), 0, 'le minuit suivant, même un jour de changement d’heure');
    assert.equal(fin.getDate(), j + 1);
  }
});

/* ─── Une lecture pour toute la page ─── */

const rangee = (id, points) => points.map(([t, s], i) => ({ ...(i ? {} : { entity_id: id }), state: s, last_changed: new Date(t).toISOString() }));
function maison(rendre) {
  const appels = [];
  return { appels, h: { callApi: (m, chemin) => { appels.push(chemin); return rendre(decodeURIComponent(chemin.match(/filter_entity_id=([^&]+)/)[1]).split(',')); } } };
}
const vider = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

test('trente cartes, une demande ; une bascule ne relit rien', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: a(17, 40) });
  try {
    J.oublierJournees();
    const { h, appels } = maison((ids) => Promise.resolve(ids.map(id => rangee(id, [[DEBUT, 'off'], [a(6), 'on'], [a(8), 'off']]))));
    const ids = Array.from({ length: 30 }, (_, i) => 'switch.x' + i);
    ids.forEach(id => J.suivreEntite(h, id, st('off')));
    ids.forEach(id => J.suivreEntite(h, id, st('off')));
    assert.equal(appels.length, 0, 'les cartes arrivent encore');
    mock.timers.tick(400); await vider();
    assert.equal(appels.length, 1, 'une seule lecture pour toute la page');
    assert.match(appels[0], /&minimal_response&no_attributes$/);
    assert.equal(J.pointsDuJour('switch.x3', DEBUT).length, 3);
    // Elle s'allume : le changement est déjà là, l'historique ne se relit pas.
    mock.timers.tick(60000);
    assert.equal(J.suivreEntite(h, 'switch.x3', st('on', {}, a(17, 41))), true, 'la bande est à redessiner');
    assert.deepEqual(J.pointsDuJour('switch.x3', DEBUT).at(-1), pt(a(17, 41), 'on'));
    assert.equal(J.suivreEntite(h, 'switch.x3', st('on', {}, a(17, 41))), false);
    mock.timers.tick(1000); await vider();
    assert.equal(appels.length, 1);
    // Un aller-retour manqué (même état, changé depuis), ou une page fermée plus de cinq minutes : on relit.
    J.suivreEntite(h, 'switch.x4', st('off', {}, a(17, 41)));
    mock.timers.tick(400); await vider();
    assert.equal(appels.length, 2);
    J.suivreEntite(h, 'switch.x4', st('off', {}, a(17, 41)));
    mock.timers.tick(400); await vider();
    assert.equal(appels.length, 2, 'relu : il ne se redemande pas');
    mock.timers.tick(J.TROU_MS + 1000);
    J.suivreEntite(h, 'switch.x5', st('off'));
    mock.timers.tick(400); await vider();
    assert.equal(appels.length, 3);
  } finally { mock.timers.reset(); J.oublierJournees(); }
});

test('au-delà de soixante, une seconde demande ; refusée, elle ne tourne pas en boucle ; sans connexion, rien', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: a(9) });
  try {
    J.oublierJournees();
    const { h, appels } = maison((ids) => Promise.resolve(ids.map(id => rangee(id, [[DEBUT, 'off']]))));
    Array.from({ length: 70 }, (_, i) => 'switch.y' + i).forEach(id => J.suivreEntite(h, id, st('off')));
    mock.timers.tick(400); await vider();
    assert.equal(appels.length, 2, 'l’adresse d’une demande a une longueur');
    assert.ok(appels.every(c => c.length < 6000));

    const refus = maison(() => Promise.reject(new Error('400')));
    J.suivreEntite(refus.h, 'switch.z', st('on'));
    mock.timers.tick(400); await vider();
    assert.equal(refus.appels.length, 1);
    J.suivreEntite(refus.h, 'switch.z', st('on')); mock.timers.tick(5000); await vider();
    assert.equal(refus.appels.length, 1, 'un refus attend le prochain retour');
    assert.equal(J.pointsDuJour('switch.z', DEBUT), null, 'sans historique, pas de bande');

    assert.equal(J.suivreEntite(null, 'switch.a', st('on')), false);
    assert.equal(J.suivreEntite({ states: {} }, 'switch.a', st('on')), false, 'un aperçu sans connexion ne demande rien');
  } finally { mock.timers.reset(); J.oublierJournees(); }
});

test('la maison fictive des aperçus ne lit pas pour la vraie, ni l’inverse', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: a(9) });
  try {
    J.oublierJournees();
    const vraie = maison((ids) => Promise.resolve(ids.map(id => rangee(id, [[DEBUT, 'off'], [a(6), 'on'], [a(8), 'off']]))));
    const fausse = maison(() => Promise.resolve([]));
    J.suivreEntite(vraie.h, 'switch.v1', st('off'));
    J.suivreEntite(fausse.h, 'switch.exemple', st('off'));
    J.suivreEntite({ ...vraie.h, states: {} }, 'switch.v2', st('off')); // un autre `hass`, la même connexion
    J.suivreEntite(fausse.h, 'switch.exemple2', st('off'));
    mock.timers.tick(400); await vider();
    assert.equal(vraie.appels.length, 1);
    assert.match(decodeURIComponent(vraie.appels[0]), /filter_entity_id=switch\.v1,switch\.v2&/);
    assert.equal(fausse.appels.length, 1);
    assert.equal(J.pointsDuJour('switch.v1', DEBUT).length, 3);
    assert.equal(J.pointsDuJour('switch.exemple', DEBUT), null);
  } finally { mock.timers.reset(); J.oublierJournees(); }
});

test('des cartes qui arrivent sans cesse n’attendent pas plus de deux secondes ; une demande sans réponse ne bloque pas', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: a(9) });
  try {
    J.oublierJournees();
    const { h, appels } = maison(() => new Promise(() => {}));
    for (let i = 0; i < 12; i++) { J.suivreEntite(h, 'switch.l' + i, st('off')); mock.timers.tick(200); }
    await vider();
    assert.ok(appels.length >= 1, 'une page qui se remplit lentement a déjà sa première lecture');
    const n = appels.length;
    J.suivreEntite(h, 'switch.l0', st('off')); mock.timers.tick(400); await vider();
    const m = appels.length;
    mock.timers.tick(40000);
    J.suivreEntite(h, 'switch.l0', st('off')); mock.timers.tick(400); await vider();
    assert.ok(m >= n && appels.length === m + 1, 'restée muette, la lecture se redemande');
  } finally { mock.timers.reset(); J.oublierJournees(); }
});

/* ─── Ce que montre chaque carte ─── */

test('la carte ordinaire choisit d’après son entité', () => {
  const p = (id, state, attributes) => piedOrdinaire(id, st(state, attributes));
  for (const d of ['switch', 'input_boolean', 'fan', 'humidifier']) assert.deepEqual(p(d + '.x', 'on'), { dit: 'duree' });
  assert.deepEqual(p('binary_sensor.x', 'off', { device_class: 'motion' }), { dit: 'heure' });
  assert.deepEqual(p('binary_sensor.x', 'off', { device_class: 'running' }), { dit: 'duree' });
  assert.deepEqual(p('binary_sensor.x', 'off'), { dit: 'heure' });
  for (const c of ['smoke', 'gas', 'moisture', 'problem', 'connectivity', 'lock', 'battery']) assert.equal(p('binary_sensor.x', 'off', { device_class: c }), null, c);
  for (const id of ['lock.x', 'siren.x', 'camera.x', 'sensor.x']) assert.equal(p(id, 'on'), null, id);
  assert.deepEqual(p('sensor.x', '62', { unit_of_measurement: '%' }), { pct: 62 });
  assert.equal(p('sensor.x', '140', { unit_of_measurement: '%' }), null, 'au-delà de 100, ce n’est pas un niveau');
  assert.equal(p('sensor.x', 'unavailable', { unit_of_measurement: '%' }), null);
});

const rendre = (C, p) => renderToStaticMarkup(createElement(C, p));
/** Rendre deux fois : la première demande le pied, la seconde le montre. */
async function rendrePlein(C, p) {
  rendre(C, p);
  await new Promise(r => setTimeout(r, 60));
  return rendre(C, p);
}

test('l’objet : deux images, argent et graphite, cachées aux lecteurs d’écran ; la barre ; la bande et son texte', async () => {
  const o = rendre(Pied, { objet: 'purificateur-marche' });
  assert.match(o, /^<span aria-hidden="true" class="o-objet" data-vue="purificateur-marche">/);
  assert.equal((o.match(/loading="lazy"/g) || []).length, 2);
  assert.ok(o.indexOf('loading=') < o.indexOf('src='), '`loading` avant `src` : sinon l’image cachée se télécharge aussi');
  assert.equal(rendre(Pied, { objet: 'inconnu' }), '');
  assert.match(rendre(Pied, { pct: 38 }), /data-pied="barre".*width:38%/);
  assert.match(rendre(Pied, { pct: 180 }), /width:100%/);
  assert.equal(rendre(Pied, { jour: [] }), '');

  // Un radiateur allumé depuis une heure et quart, lu puis dessiné.
  J.oublierJournees();
  const n = Date.now(), minuit = new Date(n).setHours(0, 0, 0, 0);
  if (n - minuit > 2 * 3600000) { // passé 2 h du matin : la période tient dans la journée
    const S = { 'switch.r': st('on', {}, n - 75 * 60000) };
    const h = { states: S, callApi: () => Promise.resolve([rangee('switch.r', [[minuit, 'off'], [n - 75 * 60000, 'on']])]) };
    assert.equal(rendre(Pied, { entite: 'switch.r', hass: h }), '', 'pas encore lu : la carte s’affiche sans');
    J.suivreEntite(h, 'switch.r', S['switch.r']);
    await new Promise(r => setTimeout(r, 450));
    const b = rendre(Pied, { entite: 'switch.r', hass: h });
    assert.match(b, /Aujourd’hui<\/span>.*1 h 15<\/span>/);
    assert.equal((b.match(/data-creneau/g) || []).length, 1);
    assert.match(b, /<div aria-hidden="true"/, 'la bande est un dessin ; sa ligne se lit');
    assert.match(b, /pointer-events:none/, 'un appui dessus ouvre la fiche, comme ailleurs sur la carte');
  }
  J.oublierJournees();
});

test('la borne : son objet, le câble parti dès qu’elle est branchée, la puissance dans le coin', async () => {
  const S = (statut, w) => ({ 'sensor.b_w': st(w, { unit_of_measurement: 'W', device_class: 'power' }), 'sensor.b_s': st(statut) });
  const borne = { puissance: 'sensor.b_w', statut: 'sensor.b_s' };
  const carte = (statut, w) => rendrePlein(CarteBorneContenu, { borne, hass: { states: S(statut, w) }, nom: 'Borne' });
  const charge = await carte('charging', 7200);
  assert.match(charge, /data-objet="borne"/);
  assert.match(charge, /data-vue="borne-branchee"/);
  assert.match(charge, /data-coin="" class="o-seul-large"/);
  assert.ok(charge.indexOf('data-coin') < charge.indexOf('o-gab-nom'), 'le chiffre est dans la ligne du haut');
  assert.match(await carte('disconnected', 0), /data-vue="borne-libre"/);
  const muette = await carte('unavailable', 'unavailable');
  assert.doesNotMatch(muette, /data-objet|o-objet/, 'muette, la carte se tait');
});

test('le linge se reconnaît à ses programmes ou à son nom ; un lave-vaisselle montre sa journée', async () => {
  const c = { etat: 'sensor.m_etat', programme: 'sensor.m_prog' };
  const S = (options) => ({ 'sensor.m_etat': st('ready', { options: ['ready', 'run'] }), 'sensor.m_prog': st('x', { options }) });
  assert.equal(estLinge(c, S(['laundry_care_washer_program_cotton']), 'Miele'), true);
  assert.equal(estLinge(c, S(['laundry_care_dryer_program_mix']), 'Miele'), true);
  assert.equal(estLinge(c, S(['dishcare_dishwasher_program_eco_50']), 'Miele'), false, '« washer » se cache dans « dishwasher »');
  for (const nom of ['Lave-linge', 'Sèche-linge', 'Waschmaschine', 'Wäschetrockner', 'Wasdroger', 'Asciugatrice', 'Lavadora', 'Pralka']) assert.equal(estLinge(c, S([]), nom), true, nom);
  for (const nom of ['Lave-vaisselle', 'Four', 'Geschirrspüler']) assert.equal(estLinge(c, S([]), nom), false, nom);
  assert.equal(enMarche('run'), true); assert.equal(enMarche('ready'), false);

  const carte = (nom, etat = 'ready') => rendrePlein(CarteElectro, { c, nom, hass: { states: { ...S([]), 'sensor.m_etat': st(etat, { options: ['ready', 'run'] }) } } });
  assert.match(await carte('Sèche-linge'), /data-objet="linge".*data-vue="linge-arret"/s);
  assert.match(await carte('Sèche-linge', 'run'), /data-vue="linge-marche"/);
  assert.doesNotMatch(await carte('Lave-vaisselle'), /o-objet|data-objet/);
});

test('la fontaine a sa barre ; l’ambre y est vif quand le filtre est usé ; la litière garde ses passages', async () => {
  const S = { 'sensor.f': st('38', { unit_of_measurement: '%' }), 'binary_sensor.f_use': st('off'), 'switch.f_pompe': st('on') };
  const c = { genre: 'fontaine', filtre: 'sensor.f', filtreChanger: 'binary_sensor.f_use', pompe: 'switch.f_pompe' };
  const f = await rendrePlein(CarteAnimal, { c, hass: { states: S }, nom: 'Fontaine' });
  assert.match(f, /data-pied="barre".*width:38%/s);
  const use = await rendrePlein(CarteAnimal, { c, hass: { states: { ...S, 'binary_sensor.f_use': st('on') } }, nom: 'Fontaine' });
  assert.match(use, /width:38%;height:100%;border-radius:3px;background:var\(--o-warn-vif, var\(--o-warn\)\)/);
  const passages = (S2, c2) => vueAnimal({ c: { genre: 'litiere', etat: 'sensor.l', ...c2 }, S: { 'sensor.l': st('idle'), 'sensor.l_n': st('5'), 'sensor.l_a': st('2'), 'sensor.l_b': st('3'), ...S2 } }).passages;
  assert.deepEqual(passages({}, { passages: 'sensor.l_n', visites: ['sensor.l_a', 'sensor.l_b'] }), ['sensor.l_n'], 'le compteur de l’appareil');
  assert.deepEqual(passages({}, { visites: ['sensor.l_a', 'sensor.l_b'] }), ['sensor.l_a', 'sensor.l_b'], 'sinon ceux de chaque chat');
});

test('un appareil muet, une carte compacte et une lampe à variateur ne changent pas', async () => {
  const muet = await rendrePlein(RoomGenericCard, { id: 'switch.m', hass: { states: { 'switch.m': st('unavailable') } } });
  assert.doesNotMatch(muet, /data-pied|o-objet/);
  const compacte = await rendrePlein(CarteBorneContenu, { chip: true, borne: { puissance: 'sensor.b_w' }, hass: { states: { 'sensor.b_w': st(0, { unit_of_measurement: 'W' }) } } });
  assert.doesNotMatch(compacte, /o-objet|data-objet/);
  const L = lire('src', 'cartes', 'lumiere.jsx');
  assert.match(L, /\{!v\.variable && !inerte && <PiedCarte jour=\{\[id\]\}/, 'la bande remplace la barre absente, jamais une barre');
  assert.match(lire('src', 'cartes', 'prise.jsx'), /\{!v\.mesure && !v\.muet && <PiedCarte jour=\{\[id\]\} hass=\{hass\} className="o-seul-large" \/>\}/);
  assert.ok(RoomLightCard);
});

/* ─── La mise en page, les images, le démarrage ─── */

test('un nom long s’arrête avant l’objet, à toutes les largeurs', () => {
  const css = lire('src', 'index.css');
  for (const g of ['purificateur', 'borne', 'linge']) assert.match(css, new RegExp('\\[data-objet="' + g + '"\\] \\{ --o-objet: \\d+px; \\}'));
  assert.match(css, /\.o-rmcard\[data-objet\] \.o-gab-nom \{ max-width: calc\(100cqi - var\(--o-objet\)\); white-space: normal !important;/);
  assert.match(css, /@container \(width < 220px\) \{\n {2}\.o-objet \{ height: 96px; \}/);
  assert.match(css, /\.o-objet \{ height: 80px; right: 6px; \}/);
  assert.match(css, /html\.loggia-light \.o-objet \.o-objet-sombre \{ display: none; \}/);
});

test('douze images légères ; le démarrage n’en porte que l’adresse du module', () => {
  const D = join(RACINE, 'src', 'assets', 'objets'), F = readdirSync(D).sort();
  assert.equal(F.length, 12);
  for (const f of F) { assert.match(f, /^(borne-(branchee|libre)|linge-(arret|marche)|purificateur-(arret|marche))-(argent|graphite)\.webp$/); assert.ok(statSync(join(D, f)).size < 20000, f); }
  const P = lire('src', 'cartes', 'pied.jsx');
  assert.match(P, /lazyRecharge\(\(\) => import\('\.\.\/piedcarte\.jsx'\), \{ decor: true \}\)/);
  for (const f of ['generique.jsx', 'lumiere.jsx', 'prise.jsx']) assert.doesNotMatch(lire('src', 'cartes', f), /piedcarte|journeecarte/, f);
});

test('la démo a des heures crédibles, demandées ensemble', () => {
  const minuit = new Date().setHours(0, 0, 0, 0), S = Object.fromEntries(['switch.radiateur_salon', 'switch.schedule_radiateur_bureau', 'switch.applique_exterieur'].map(id => [id, st('on', {}, Date.now() - 900000)]));
  S['sensor.litiere_passages'] = st('5'); S['binary_sensor.lave_linge_vibration'] = st('off', { device_class: 'vibration' });
  const r = historiqueDemo('history/period/' + new Date(minuit).toISOString() + '?filter_entity_id=' + Object.keys(S).map(encodeURIComponent).join(',') + '&minimal_response&no_attributes', S);
  assert.deepEqual(r.map(l => l[0].entity_id), Object.keys(S), 'une liste par entité, la première ligne la nomme');
  const de = (id) => r.find(l => l[0].entity_id === id);
  assert.equal(de('switch.schedule_radiateur_bureau').length, 1, 'allumé toute la journée : sa carte reste vide');
  assert.equal(de('switch.applique_exterieur').at(-1).state, 'on', 'la fin rejoint l’état du moment');
  r.forEach(l => l.reduce((t, p) => { const x = Date.parse(p.last_changed); assert.ok(x >= t && x <= Date.now(), 'dans l’ordre, jamais dans l’avenir'); return x; }, 0));
});
