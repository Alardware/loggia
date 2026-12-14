// Lot F (ADR 0408) : ce que les écrans et les scénarios savent faire — la pièce d'un écran (C27), la frise « Aujourd'hui »
// complète (C28), un script « En cours » qu'on arrête et un scénario « Toujours en place » (C29, C30), le Wi-Fi des invités (C24),
// et la démo qui porte chaque cas.
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const { pieceDeCetEcran, vueDeRetour, agentSaitLire, texteVersAgent, plateformeAgent } = await import('../src/pieceecran.js');
const { motScenario, peutArreter } = await import('../src/scenarios.js');
const { composant } = await import('./rendu.mjs');
const momentsDuJour = await composant('views/reglesjour.jsx', 'momentsDuJour');
const { maisonLumieresDemo, wifiDemoRepondre } = await import('../src/demo.js');

// ── C27 — « Cet écran est dans [pièce] » ─────────────────────────────────────

test('C27 — la pièce d’un écran : celle de sa fiche, tant que la maison la connaît', () => {
  const pieces = ['Salon', 'Cuisine'];
  assert.equal(pieceDeCetEcran({ piece: 'Cuisine' }, pieces), 'Cuisine');
  assert.equal(pieceDeCetEcran({ piece: ' Cuisine ' }, pieces), 'Cuisine', 'les blancs autour ne comptent pas');
  assert.equal(pieceDeCetEcran({ piece: 'Garage' }, pieces), '', 'une pièce supprimée depuis est ignorée, sans erreur');
  assert.equal(pieceDeCetEcran({}, pieces), '', 'sans réglage, rien ne change');
  assert.equal(pieceDeCetEcran(null, pieces), '');
  assert.equal(pieceDeCetEcran({ piece: 'Salon' }, null), '');
});

test('C27 — deux écrans, deux pièces : chaque fiche porte la sienne', () => {
  const pieces = ['Salon', 'Cuisine'];
  assert.equal(pieceDeCetEcran({ piece: 'Salon' }, pieces), 'Salon');
  assert.equal(pieceDeCetEcran({ piece: 'Cuisine' }, pieces), 'Cuisine');
});

test('C27 — le retour après inactivité : sa pièce si on l’a demandé, l’Accueil sinon', () => {
  assert.equal(vueDeRetour('Cuisine', true), 'room:Cuisine');
  assert.equal(vueDeRetour('Cuisine', false), 'accueil', 'sans la case cochée, comme avant');
  assert.equal(vueDeRetour('', true), 'accueil', 'sans pièce, l’Accueil');
});

test('C27 — la pièce n’est dite qu’à un agent qui sait la lire ; un agent intégré ou inconnu reçoit la phrase telle quelle', () => {
  assert.equal(agentSaitLire('conversation'), false);
  assert.equal(agentSaitLire('homeassistant'), false);
  assert.equal(agentSaitLire(''), false, 'une plateforme inconnue : dans le doute, rien');
  assert.equal(agentSaitLire(undefined), false);
  assert.equal(agentSaitLire('un_modele_de_langage'), true);
  assert.equal(texteVersAgent('Allume', 'Cuisine', 'un_modele_de_langage', 'Dans Cuisine :'), 'Dans Cuisine : Allume');
  assert.equal(texteVersAgent('Allume', 'Cuisine', 'conversation', 'Dans Cuisine :'), 'Allume');
  assert.equal(texteVersAgent('Allume', '', 'un_modele_de_langage', 'Dans Cuisine :'), 'Allume', 'sans pièce, rien');
  assert.equal(plateformeAgent({ entities: { 'conversation.x': { platform: 'p' } } }, 'conversation.x'), 'p');
  assert.equal(plateformeAgent({ entities: {} }, 'conversation.x'), '');
  assert.equal(plateformeAgent(null, 'conversation.x'), '');
});

// ── C29, C30 — un script « En cours » qu'on arrête, un scénario « Toujours en place » ─────────────────

test('C29, C30 — le mot que porte un scénario : en cours, indisponible, toujours en place, ou rien', () => {
  assert.deepEqual(motScenario({ en_cours: 1 }), { id: 'cours', texte: 'En cours' });
  assert.deepEqual(motScenario({ en_cours: 2 }), { id: 'cours', texte: '2 en cours' }, 'dès deux, le nombre se dit');
  assert.deepEqual(motScenario({ en_cours: 3 }), { id: 'cours', texte: '3 en cours' });
  assert.deepEqual(motScenario({ en_cours: 0, lien_indispo: true }), { id: 'indispo', texte: 'Indisponible' });
  assert.deepEqual(motScenario({ en_place: true }), { id: 'place', texte: 'Toujours en place' });
  // En cours l'emporte sur le reste ; un lien indisponible sur « en place ».
  assert.equal(motScenario({ en_cours: 1, en_place: true }).id, 'cours');
  assert.equal(motScenario({ lien_indispo: true, en_place: true }).id, 'indispo');
  assert.equal(motScenario({}), null, 'un scénario au repos ne porte rien');
  assert.equal(motScenario(null), null);
});

test('C29 — « Arrêter » n’existe que pour un script lié qui tourne', () => {
  assert.equal(peutArreter({ arretable: true, en_cours: 1 }), true);
  assert.equal(peutArreter({ arretable: true, en_cours: 0 }), false, 'rien à arrêter');
  assert.equal(peutArreter({ arretable: false, en_cours: 1 }), false, 'un scénario sans script lié');
  assert.equal(peutArreter(null), false);
});

test('C29 — l’arrêt demande confirmation avant d’appeler le serveur, et dit ce que le serveur refuse', () => {
  const s = lire('src/app/scenarios.jsx');
  const arreter = s.slice(s.indexOf('const arreter = '), s.indexOf('const arreter = ') + 900);
  assert.ok(arreter.indexOf('alerter(') > 0 && arreter.indexOf('alerter(') < arreter.indexOf('arreterDirect('), 'la confirmation vient avant l’arrêt');
  assert.match(s, /type: 'loggia\/scenarios\/arreter'/);
  assert.match(s, /refusees > 0|refusees\s*>\s*0/, 'un refus du serveur se dit');
  // La pastille de l'Accueil et la carte de la vue passent le même geste.
  assert.match(lire('src/accueil/briques.jsx'), /onArreter=\{sc\.arreter\}/);
  assert.match(lire('src/vues/scenarios.jsx'), /onArreter=\{sc\.arreter\}/);
});

// ── C28 — « Aujourd'hui » complet : le chauffage et les robots ──────────────────

const MAINTENANT = new Date(2026, 10, 3, 10, 0);   // un mardi, 10:00
const iso = (h, m, jour = 3) => new Date(2026, 10, jour, h, m).toISOString();

test('C28 — le prochain changement du planning de chauffe, s’il tombe aujourd’hui ; rangé par minute et par mode', () => {
  const ch = (fin, puis = 'eco', extra = {}) => ({ planning: true, source: 'planning', fin, puis, ...extra });
  const m = momentsDuJour({ chauffages: [ch(iso(17, 30)), ch(iso(17, 30)), ch(iso(22, 0), 'confort')], maintenant: MAINTENANT });
  assert.equal(m.length, 2);
  assert.equal(m[0].k, 'orange');
  assert.equal(m[0].ico, 'flame');
  assert.match(m[0].t, /^Éco 2 · /, m[0].t);
  assert.match(m[1].t, /^Confort · /, m[1].t);
});

test('C28 — pas de moment pour un chauffage hors planning, passé, de demain, ou sans mode connu', () => {
  const base = { planning: true, source: 'planning', puis: 'eco' };
  const m = momentsDuJour({ maintenant: MAINTENANT, chauffages: [
    { ...base, source: 'main', fin: iso(17, 0) },          // une reprise en main : ce n'est pas le planning
    { ...base, fin: iso(9, 0) },                           // déjà passé
    { ...base, fin: iso(7, 0, 4) },                        // demain
    { ...base, fin: iso(17, 0), puis: 'inconnu' },         // un mode que l'écran ne sait pas dire
    { ...base, fin: iso(17, 0), planning: false },         // pas de planning
    { ...base, fin: 'pas une date' },
    null,
  ] });
  assert.deepEqual(m, []);
});

test('C28 — les départs de robot : un planning actif, un jour coché (lundi vaut 0), une heure à venir', () => {
  const robots = { config: { plannings: [
    { robot: 'a', actif: true, heure: '14:30', jours: [1] },       // mardi
    { robot: 'b', actif: true, heure: '15:00', jours: [0, 2] },    // pas mardi
    { robot: 'c', actif: false, heure: '16:00', jours: [1] },      // éteint
    { robot: 'd', actif: true, heure: '09:00', jours: [1] },       // déjà parti
    { robot: 'e', actif: true, heure: 'midi', jours: [1] },        // illisible
  ] } };
  const m = momentsDuJour({ robots, nomsRobots: { a: 'Aspirateur' }, maintenant: MAINTENANT });
  assert.equal(m.length, 1);
  assert.equal(m[0].h, 14.5);
  assert.equal(m[0].t, 'Départ · Aspirateur');
  assert.equal(m[0].k, 'ok');
  assert.equal(m[0].ico, 'broom');
  // Sans nom connu, le départ se dit quand même.
  assert.equal(momentsDuJour({ robots, maintenant: MAINTENANT })[0].t, 'Départ');
});

test('C28 — sans chauffage ni robot, la frise garde ce qu’elle avait (les arguments nouveaux sont facultatifs)', () => {
  assert.deepEqual(momentsDuJour({ maintenant: MAINTENANT }), []);
  assert.deepEqual(momentsDuJour({ chauffages: null, robots: null, maintenant: MAINTENANT }), []);
});

// ── La démo porte chaque cas ──────────────────────────────────────────────────

test('C29, C30 — la démo : un script d’arrosage qui tourne se voit « En cours » et s’arrête ; l’arrêt le ramène au repos', () => {
  const m = maisonLumieresDemo();
  const arrosage = m.scenarios().find(s => s.id === 'perso_arrosage');
  assert.ok(arrosage, 'le scénario lié à un script est dans la démo');
  assert.equal(arrosage.en_cours, 1);
  assert.equal(arrosage.arretable, true);
  const r = m.arreterScenario('perso_arrosage');
  assert.deepEqual(r, { id: 'perso_arrosage', arrete: true, refusees: 0 });
  const apres = m.scenarios().find(s => s.id === 'perso_arrosage');
  assert.equal(apres.en_cours, 0);
  assert.equal(apres.arretable, false);
  assert.deepEqual(m.arreterScenario('perso_arrosage'), { id: 'perso_arrosage', arrete: false, refusees: 0 }, 'ce qui ne tourne pas ne s’arrête pas');
  assert.equal(m.arreterScenario('inconnu'), null);
});

test('C30 — la démo : un seul scénario composé est « toujours en place », le dernier lancé', () => {
  const m = maisonLumieresDemo();
  m.lancerScenario('tout_eteindre');
  const enPlace = m.scenarios().filter(s => s.en_place).map(s => s.id);
  assert.deepEqual(enPlace, ['tout_eteindre']);
});

test('C24 — la démo : le réseau des invités, le mot de passe réservé à un administrateur, l’écriture et l’effacement', async () => {
  const etat = await wifiDemoRepondre({ type: 'loggia/wifi/etat' }, false);
  assert.equal(etat.regle, true);
  assert.equal('motdepasse' in etat, false, 'l’état, pour tout compte, ne porte pas le mot de passe');
  await assert.rejects(wifiDemoRepondre({ type: 'loggia/wifi/lire' }, false), { code: 'unauthorized' });
  await assert.rejects(wifiDemoRepondre({ type: 'loggia/wifi/regler', reseau: { effacer: true } }, false), { code: 'unauthorized' });
  const lu = await wifiDemoRepondre({ type: 'loggia/wifi/lire' }, true);
  assert.ok(lu.ssid && lu.motdepasse);
  const regle = await wifiDemoRepondre({ type: 'loggia/wifi/regler', reseau: { ssid: 'Autre', securite: 'WPA', motdepasse: 'un-autre-mot-2026' } }, true);
  assert.deepEqual(regle, { regle: true, ssid: 'Autre', securite: 'WPA', protege: true });
  // Sans mot de passe dans la demande, l'ancien reste.
  await wifiDemoRepondre({ type: 'loggia/wifi/regler', reseau: { ssid: 'Autre', securite: 'WPA' } }, true);
  assert.equal((await wifiDemoRepondre({ type: 'loggia/wifi/lire' }, true)).motdepasse, 'un-autre-mot-2026');
  assert.deepEqual(await wifiDemoRepondre({ type: 'loggia/wifi/regler', reseau: { effacer: true } }, true), { regle: false, ssid: '', securite: '', protege: false });
  await assert.rejects(wifiDemoRepondre({ type: 'loggia/wifi/lire' }, true), { code: 'not_found' });
  // Remis comme la démo le donne, pour les autres tests de ce processus.
  await wifiDemoRepondre({ type: 'loggia/wifi/regler', reseau: { ssid: 'Invites-Maison', securite: 'WPA', motdepasse: 'demo-invites-2026' } }, true);
});

// ── Les branchements ───────────────────────────────────────────────────────────

const NEUFS = ['src/pieceecran.js', 'src/feuillewifi.jsx', 'src/wifiqr.js', 'src/qr.js', 'src/markdownsur.js', 'src/rendumarkdown.jsx'];
const SANS_ENTITE = /'(sensor|switch|light|binary_sensor|weather|calendar|event|person|lock|cover|script|scene|image|conversation|climate)\.[a-z0-9_]+'/;

test('lot F — les fichiers neufs ne nomment aucune entité, n’ont ni menu natif ni couleur en dur (hors le noir et le blanc du code)', () => {
  for (const f of NEUFS) {
    const s = lire(f);
    assert.doesNotMatch(s, SANS_ENTITE, f + ' nomme une entité');
    assert.doesNotMatch(s, /<select\b/, f + ' : un <select> natif');
    assert.doesNotMatch(s, /#(?!fff\b|000\b)[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/, f + ' : une couleur en dur');
  }
});

test('C24 — la feuille du code Wi-Fi est chargée à la demande, et le mot de passe n’est écrit nulle part', () => {
  const p = lire('src/views/presence.jsx');
  assert.match(p, /const FeuilleWifi = lazyRecharge\(\(\) => import\('\.\.\/feuillewifi\.jsx'\)/);
  const f = lire('src/feuillewifi.jsx');
  for (const interdit of [/localStorage/, /sessionStorage/, /console\./, /location\./, /indexedDB/, /document\.cookie/]) {
    assert.doesNotMatch(f, interdit, 'le mot de passe ne doit sortir ni par ' + interdit);
  }
  // Seules deux sorties : l'écriture au serveur, et le presse-papiers à la demande.
  assert.match(f, /navigator\.clipboard\.writeText\(secret\.motdepasse\)/);
  // Il se recache seul, et le champ de saisie est masqué.
  assert.match(f, /REMASQUER_MS = 30000;/);
  assert.match(f, /type="password"/);
  // Une seule croix, celle de l'en-tête.
  assert.equal((f.match(/CroixFeuille/g) || []).length, 0, 'TitreFeuille porte la croix : pas de seconde');
  assert.match(f, /<TitreFeuille/);
});

test('C24 — le bouton du Wi-Fi n’existe que s’il y a de quoi montrer, ou un administrateur pour le régler', () => {
  const p = lire('src/views/presence.jsx');
  assert.match(p, /imagesWifi\.length > 0 \|\| \(wifi && wifi\.regle\) \|\| admin/);
  assert.match(p, /compteOrdinaire\(hass\)/);
});

test('C24 — la box publie le code : le composant le reconnaît, l’écran lit son drapeau', () => {
  assert.match(lire('src/discovery.js'), /qrWifi: e\.qr_wifi === true/);
  assert.match(lire('src/state.js'), /export function imagesQrWifi/);
});

test('C26 — l’assistant affiche le markdown en nœuds React et ne dit à voix haute que le texte nettoyé', () => {
  const a = lire('src/views/assistant.jsx');
  assert.match(a, /texteParle/);
  assert.match(a, /RenduMarkdown/);
  assert.doesNotMatch(lire('src/rendumarkdown.jsx'), /dangerouslySetInnerHTML/, 'jamais de HTML injecté');
});

test('C27 — l’écran dit sa pièce à l’assistant et à la veille ; le réglage est sur la fiche de l’appareil, jamais partagé', () => {
  assert.match(lire('src/views/appareils.jsx'), /poser\(\{ piece: v \}\)/);
  assert.match(lire('src/ecranveille.jsx'), /pieceDeCetEcran/);
  assert.match(lire('src/app/hooks.jsx'), /vueDeRetour\(piece, retourPiece\)/);
  assert.match(lire('custom_components/loggia/appareils.py'), /PIECE_MAX/);
});

test('C28 — la frise lit le chauffage et les robots que l’écran a déjà', () => {
  const r = lire('src/views/reglesjour.jsx');
  assert.match(r, /useEtatChauffage\(true\)/);
  assert.match(r, /'loggia\/robots\/etat'/);
});

test('C24 — le drapeau qr_wifi du composant arrive jusqu’à l’index, et l’écran ne retient que les images qui existent encore', async () => {
  const { registresDuComposant, buildIndex } = await import('../src/discovery.js');
  const { setLoggiaState, imagesQrWifi } = await import('../src/state.js');
  const reg = await registresDuComposant({ callWS: async () => ({ index: { version: 1,
    areas: [], floors: [], devices: [{ id: 'box', name: 'Box' }],
    entities: [{ id: 'image.b_code', device: 'box', qr_wifi: true }, { id: 'image.a_code', device: 'box', qr_wifi: true },
      { id: 'image.autre', device: 'box' }, { id: 'image.fantome', device: 'box', qr_wifi: true }],
  } }) });
  assert.deepEqual(Object.fromEntries(reg.entities.map(e => [e.entity_id, e.qr_wifi])),
    { 'image.b_code': true, 'image.a_code': true, 'image.autre': false, 'image.fantome': true });
  const index = buildIndex({ areas: reg.areas, devices: reg.devices, entities: reg.entities, floors: reg.floors || [],
    states: { 'image.b_code': { state: 'x', attributes: {} }, 'image.a_code': { state: 'x', attributes: {} }, 'image.autre': { state: 'x', attributes: {} } } });
  setLoggiaState({ index });
  const S = { 'image.b_code': {}, 'image.a_code': {}, 'image.autre': {} };
  assert.deepEqual(imagesQrWifi(S), ['image.a_code', 'image.b_code'], 'triées ; l’image sans drapeau et celle que Home Assistant ne sert plus sont écartées');
  assert.deepEqual(imagesQrWifi(null), []);
  setLoggiaState({ index: null });
  assert.deepEqual(imagesQrWifi(S), [], 'sans index, rien');
});
