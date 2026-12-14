// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ce qu'on commande se voit tout de suite (rapidité sur appareils lents, 10/12, ADR 0398).
//
// P10a : une commande aboutie fait relire le pont aussitôt (30 ms), puis à 600 ms — plus d'attente du relevé de 2 s.
// P10b : les gestes groupés de l'Accueil — la tuile d'une pièce, « Tout éteindre », les actions du moment, la feuille
//        « Avant de partir » — passent par l'avance des cartes : celle des lumières, la course des volets.
// P11a : les images loin de l'écran ne se chargent qu'en y arrivant ; toutes se décodent hors du fil principal.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { horlogeFausse } from './crochets.mjs';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const { surCommande, commandeEnvoyee } = await import('../src/relecture.js');
const { commanderService } = await import('../src/actions.js');
const { abonnerPont } = await import('../src/app/noyau.jsx');
const { bougerVolets } = await import('../src/cartes/volet.jsx');
const C = await import('../src/voletcourse.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const AU_REPOS = { repeter: () => 0, arreterMinuterie: () => {}, plusTard: () => 0, annuler: () => {} };

// ── P10a ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('relecture.js : chaque écoute est prévenue, une écoute qui lève ne prive pas les autres', () => {
  const vus = [];
  const fin1 = surCommande(() => { vus.push('a'); throw new Error('cassée'); });
  const fin2 = surCommande(() => vus.push('b'));
  commandeEnvoyee();
  assert.deepEqual(vus, ['a', 'b']);
  fin1(); fin2();
  commandeEnvoyee();
  assert.deepEqual(vus, ['a', 'b'], 'désabonnées, plus rien');
});

test('une commande aboutie le dit, par la route des capacités comme par la route directe ; ratée, non', async () => {
  let n = 0;
  const fin = surCommande(() => { n++; });
  try {
    const S = { 'light.salon': { state: 'off', attributes: { supported_color_modes: ['onoff'], friendly_name: 'Salon' } } };
    const appels = [];
    const hass = { states: S, callService: (...a) => { appels.push(a); return Promise.resolve(); } };
    await commanderService(hass, 'light.salon', 'light', 'turn_on', { entity_id: 'light.salon' });
    assert.ok(appels.length >= 1, 'la commande est partie');
    assert.equal(n, 1, 'Home Assistant a répondu : l’écran relit');
    await commanderService(hass, 'light.salon', 'homeassistant', 'turn_off', { entity_id: ['light.salon'] });
    assert.equal(n, 2, 'la route directe aussi');
    /* Ratée, rien : le refus se relance ORPHELIN, exprès (le toast « Commande non exécutée » l'attend) — le banc le compterait
     * comme une erreur ; c'est donc le texte qui le dit : la relecture suit l'`await` réussi, ou la branche réussie de `reglee`. */
    const act = lire('src', 'actions.js');
    assert.ok(act.includes("    await hass.callService(plan.domain, plan.service, plan.data, plan.target);\n    // Home Assistant a répondu : l'écran relit l'état tout de suite plutôt qu'au relevé suivant (ADR 0398, P10a).\n    commandeEnvoyee();\n    return { ok: true, plan };"));
    // ASSERTION MODIFIÉE (audit du 10/12, H7) : le rejet relancé porte l'appareil et l'appel à rejouer.
    assert.ok(act.includes('const reglee = (p, entite, rejouer) => Promise.resolve(p).then(() => { commandeEnvoyee(); return null; }, (e) => { Promise.reject(avecAppareil(e, entite, rejouer)); return null; });'));
    assert.equal((act.match(/commandeEnvoyee\(\)/g) || []).length, 3, 'service, commande WebSocket, route directe : nulle part ailleurs');
  } finally { fin(); }
});

test('le pont relit 30 ms puis 600 ms après une commande ; une commande qui suit remplace ; sans abonné, rien', () => {
  const horloge = horlogeFausse();
  horloge.installer();
  try {
    commandeEnvoyee();
    assert.equal(horloge.attentes().length, 0, 'personne ne suit la maison : aucune relecture');
    let n = 0;
    const fin = abonnerPont(() => { n++; });
    commandeEnvoyee();
    assert.deepEqual(horloge.attentes().map(a => a.ms).sort((a, b) => a - b), [30, 600]);
    horloge.avancer(30);
    assert.equal(n, 1, 'aussitôt : l’état confirmé est déjà dans `hass`');
    commandeEnvoyee();
    assert.equal(horloge.attentes().length, 2, 'la commande suivante remplace les deux relectures, elles ne s’empilent pas');
    horloge.avancer(600);
    assert.equal(n, 3, '30 ms, puis 600 ms pour l’appareil qui confirme en différé');
    assert.equal(horloge.intervalles().length, 1, 'le relevé régulier ne bouge pas');
    commandeEnvoyee();
    fin();
    assert.equal(horloge.attentes().length, 0, 'le dernier abonné parti, les relectures prévues s’en vont');
  } finally { horloge.restaurer(); }
});

// ── P10b ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('bougerVolets : à chacun l’ordre qu’il accepte et sa course tout de suite ; un muet ou un geste absent, rien', () => {
  let t = 1000;
  C.reglerCourses({ horloge: () => t, ...AU_REPOS });
  const S = {
    'cover.ouvre': { state: 'open', attributes: { supported_features: 15, current_position: 100 } },
    'cover.position': { state: 'open', attributes: { supported_features: 4, current_position: 80 } },
    'cover.muet': { state: 'unavailable', attributes: { supported_features: 15 } },
    'cover.monte_seulement': { state: 'open', attributes: { supported_features: 1, current_position: 100 } },
  };
  const appels = [];
  // `callService(domaine, service, données, cible)` : l'entité voyage dans la cible.
  const hass = { states: S, callService: (d, s, data, cible) => { appels.push([d, s, (cible && cible.entity_id) || (data && data.entity_id)]); return Promise.resolve(); } };
  const n = bougerVolets(hass, Object.keys(S), false);
  assert.equal(n, 2, 'deux ordres partis');
  assert.deepEqual(appels.map(a => [a[0], a[1], [].concat(a[2])[0]]).sort(), [
    ['cover', 'close_cover', 'cover.ouvre'],
    ['cover', 'set_cover_position', 'cover.position'],
  ], 'sans CLOSE, la position 0 ; rien au muet, rien à qui ne sait pas descendre');
  t += 100;
  for (const id of ['cover.ouvre', 'cover.position']) {
    const c = C.afficherCourse(id, S[id]);
    assert.equal(c.enCourse, true, id + ' : sa course se joue à l’écran sans attendre Home Assistant');
    assert.equal(c.sens, 'fermeture');
  }
  assert.equal(C.afficherCourse('cover.muet', S['cover.muet']).enCourse, false);
  assert.equal(bougerVolets(hass, [], true), 0);
  C.reglerCourses(AU_REPOS);
});

test('les gestes groupés de l’Accueil passent par l’avance des cartes', () => {
  const d = lire('src', 'accueil', 'dashboard.jsx');
  assert.ok(d.includes("import { avancerLumieres, avanceDe, useAvancesLumieres } from '../lumieresetat.js';"));
  assert.ok(d.includes('const avancerSiParti = (r, ids, on, S) => { if (r != null) avancerLumieres(ids, on, S); return r; };'),
    'l’avance ne se pose que pour un ordre parti');
  assert.ok(d.includes("() => avancerSiParti(commanderService(dashHass, ids, 'homeassistant', svc, { entity_id: ids }), ids, svc === 'turn_on', S));"), 'la tuile d’une pièce');
  assert.ok(d.includes("() => avancerSiParti(commanderService(dashHass, ids, 'homeassistant', 'turn_off', { entity_id: ids }), ids, false, (dashHass && dashHass.states) || {}));"), '« Tout éteindre »');
  assert.ok(d.includes('const roomLightsOf = (name) => avancees(lumieresDePiece(name));'), 'la tuile et son compte lisent l’avance');
  assert.ok(d.includes('const on = avance != null ? avance : st.state === \'on\';'), 'les lampes désignées à la main aussi');
  assert.ok(d.includes('const sensVolets = useSensCourses(idsVoletsPieces, dashHass && dashHass.states);'));
  assert.ok(d.includes("if (sensVolets[id]) return sensVolets[id] === 'ouverture';"), 'la tuile dit « Ouvrir » dès que les volets descendent');
  assert.ok(d.includes('() => { bougerVolets(dashHass, ex.covers, !open); }'));
  assert.ok(!/commanderService\(dashHass, ex\.covers, 'cover'/.test(d), 'plus d’ordre groupé sans course');
  assert.ok(lire('src', 'accueil', 'actionsmoment.jsx').includes("bougerVolets(hass, a.volets, a.service === 'open_cover');"), 'les actions du moment');
  assert.ok(lire('src', 'departfeuille.jsx').includes('const fermer = (id) => { bougerVolets(hass, [id], false); };'), 'la feuille « Avant de partir »');
});

// ── P11a ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('les images loin de l’écran attendent d’y arriver ; toutes se décodent hors du fil principal', () => {
  const balises = (p) => [...lire(...p).matchAll(/<img\s[^]*?\/>/g)].map(m => m[0]);
  const paresseuses = [['src', 'cartes', 'media.jsx'], ['src', 'cartescustom', 'cartes.jsx'], ['src', 'cartes', 'plante.jsx'],
    ['src', 'views', 'parametres.jsx'], ['src', 'views', 'systeme.jsx']];
  for (const p of paresseuses) {
    const imgs = balises(p).filter(b => !b.includes('logo.png'));
    assert.ok(imgs.length, p.join('/'));
    for (const b of imgs) assert.ok(b.includes('loading="lazy"') && b.includes('decoding="async"'), p.join('/') + ' : ' + b.slice(0, 60));
  }
  // Visibles dès l'ouverture (la photo de la veille et la suivante, la maison d'Énergie, la pochette de la fiche) : chargées
  // tout de suite, décodées sans bloquer.
  for (const p of [['src', 'ecranveille.jsx'], ['src', 'views', 'energie.jsx'], ['src', 'fichemedia.jsx']]) {
    const imgs = balises(p);
    assert.ok(imgs.length, p.join('/'));
    for (const b of imgs) {
      assert.ok(b.includes('decoding="async"'), p.join('/') + ' : ' + b.slice(0, 60));
      assert.ok(!b.includes('loading="lazy"'), p.join('/') + ' : visible à l’ouverture, elle ne doit pas attendre');
    }
  }
});
