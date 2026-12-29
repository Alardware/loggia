/* La simulation de présence à l'écran (lot B3, ADR 0404) : ce qu'elle dit, ce qu'elle écrit, et ce qu'elle ne fait jamais.
 *
 * L'écran LIT l'état du serveur (`loggia/habitee/etat`) : la ligne « Simulation : active, N lampes », le plan du jour, la raison
 * pour laquelle elle n'agit pas. Il ÉCRIT des réglages (`loggia/habitee/config`) — jamais une lampe. « Observer sans agir »
 * (Paramètres › Règles) la compte parmi les modules qu'il met en observation.
 *
 * Fuseau de Paris et langue française fixés AVANT l'import : les heures du plan se lisent à l'heure du pays. */
process.env.TZ = 'Europe/Paris';
Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { composant, rendre } = await import('./rendu.mjs');
const { VueSimulation } = await import('../src/barremaison.jsx');
const P = await import('../src/views/parametres.jsx');
const { bilanEcritures } = await import('../src/refus.js');
void composant;

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const INCONNUE = { code: 'unknown_command', message: 'Unknown command.' };
const NON_ADMIN = { code: 'unauthorized', message: 'Unauthorized' };

function faux(reponses) {
  const recus = [];
  return {
    recus,
    callWS(msg) {
      recus.push(msg);
      const r = Object.prototype.hasOwnProperty.call(reponses, msg.type) ? reponses[msg.type] : { rejet: INCONNUE };
      return r && r.rejet ? Promise.reject(r.rejet) : Promise.resolve(r);
    },
  };
}

const hass = { states: {
  'light.salon': { attributes: { friendly_name: 'Salon' } }, 'light.cuisine': { attributes: { friendly_name: 'Cuisine' } },
  'light.chambre': { attributes: { friendly_name: 'Chambre' } },
} };
const T = (h, m = 0) => new Date(2026, 11, 13, h, m).getTime() / 1000;
const creneau = (lampe, debut, fin, etat = 'attente', raison = '') => ({ lampe, debut: T(...debut), fin: T(...fin), source: 'historique', etat, raison });
const etatDe = (o = {}) => ({
  config: { actif: true, plage: { debut: '17:00', fin: '23:30' }, lampes: [], jours_avant: 7, simulation: { actif: false } },
  code: 'active', simule: false, lampes: ['light.salon', 'light.cuisine', 'light.chambre'], possibles: ['light.salon', 'light.cuisine', 'light.chambre'],
  personnes: 1, plan: { jour: '2026-12-13', creneaux: [] }, en_cours: [], journal: [], ...o,
});
const vue = (etat) => rendre(VueSimulation, { hass, etat });

// ── Ce que la ligne dit ──────────────────────────────────────────────────────

test('« Simulation : active, N lampes » — le nombre de lampes qu’elle peut allumer, au pluriel ou au singulier', () => {
  assert.match(vue(etatDe()), />Simulation : active, 3 lampes</);
  assert.match(vue(etatDe({ lampes: ['light.salon'] })), />Simulation : active, 1 lampe</);
  assert.match(vue(etatDe({ lampes: [] })), />Simulation : aucune lampe de vie à allumer</);
});

test('elle dit pourquoi elle n’agit pas : chaque raison du serveur a sa phrase', () => {
  const dit = {
    desactivee: 'Simulation : désactivée',
    pas_en_vacances: 'Simulation : prête, elle démarre avec les vacances',
    quelqu_un_est_la: 'Simulation : en pause, quelqu’un est là',
    invite: 'Simulation : en pause, le mode invité est allumé',
    personne_suivie: 'Simulation : inactive, aucune personne suivie',
  };
  for (const [code, phrase] of Object.entries(dit)) {
    const html = vue(etatDe({ code, plan: null }));
    assert.ok(html.includes('>' + phrase + '<'), code);
    assert.doesNotMatch(html, /Plan du jour/, code + ' : pas de plan quand elle n’agit pas');
  }
  // Les codes que l'écran sait dire sont ceux que le serveur rend, ni plus ni moins.
  const py = lire('custom_components/loggia/habitee.py');
  const serveur = [...py.matchAll(/return "([a-z_]+)", ecoutes/g)].map(m => m[1]);
  assert.deepEqual([...new Set(serveur)].sort(), [...Object.keys(dit), 'active'].sort());
});

test('rien tant que l’état n’est pas lu — et jamais de plan sans sa ligne', () => {
  assert.equal(vue(null), '');
  assert.equal(vue(undefined), '');
});

test('en « Observer sans agir », elle le dit', () => {
  assert.match(vue(etatDe({ simule: true })), />Observer sans agir</);
  assert.doesNotMatch(vue(etatDe()), />Observer sans agir</);
});

// ── Le plan du jour ──────────────────────────────────────────────────────────

test('le plan du jour : chaque lampe par son nom, ses heures, et où elle en est — dans l’ordre des heures', () => {
  const html = vue(etatDe({ plan: { jour: '2026-12-13', creneaux: [
    creneau('light.chambre', [21, 20], [22, 30]),
    creneau('light.salon', [18, 50], [21, 10], 'en_cours'),
    creneau('light.cuisine', [18, 5], [19, 0], 'saute', 'heure passée'),
  ] } }));
  assert.match(html, />Plan du jour</);
  assert.ok(html.indexOf('Cuisine') < html.indexOf('Salon') && html.indexOf('Salon') < html.indexOf('Chambre'), 'rangé par heure de début');
  assert.match(html, />18:50 – 21:10</);
  assert.match(html, />21:20 – 22:30</);
  assert.match(html, />Allumée</, 'celle qui brille en ce moment');
  assert.match(html, />heure passée</, 'et la raison d’un créneau sauté');
  assert.doesNotMatch(html, /light\./, 'jamais un identifiant à l’écran');
});

test('un plan resté du matin ne se montre pas une fois qu’elle ne joue plus — quelqu’un est rentré', () => {
  const plan = { jour: '2026-12-13', creneaux: [creneau('light.salon', [18, 50], [21, 10], 'saute', 'simulation arrêtée')] };
  const html = vue(etatDe({ code: 'quelqu_un_est_la', plan }));
  assert.doesNotMatch(html, /Plan du jour|Salon|18:50/);
  assert.match(vue(etatDe({ code: 'active', plan })), /Plan du jour/);
});

test('un plan vide se dit', () => {
  assert.match(vue(etatDe()), />Aucun créneau à venir aujourd’hui</);
});

test('une lampe inconnue de l’écran se lit par son identifiant, sans planter', () => {
  const html = rendre(VueSimulation, { hass: { states: {} }, etat: etatDe({ plan: { jour: 'x', creneaux: [creneau('light.entree', [19, 0], [20, 0])] } }) });
  assert.match(html, />entree</);
});

test('chaque raison que le serveur écrit à un créneau, et chaque motif d’arrêt, est au catalogue des sept langues', async () => {
  const py = lire('custom_components/loggia/habitee.py');
  const mots = [...py.matchAll(/^RAISON_[A-Z]+ = "([^"]+)"$/gm)].map(m => m[1]);
  const arret = py.slice(py.indexOf('MOTIFS_ARRET = {'), py.indexOf('}', py.indexOf('MOTIFS_ARRET = {')));
  mots.push(...[...arret.matchAll(/: "([^"]+)"/g)].map(m => m[1]));
  assert.ok(mots.length >= 13, 'les treize mots se lisent : ' + mots.length);
  for (const lg of ['en', 'de', 'es', 'it', 'nl', 'pl']) {
    const cat = (await import(new URL('../src/langues/' + lg + '.js', import.meta.url))).default;
    for (const m of mots) assert.ok(m in cat, lg + ' : « ' + m + ' » n’a pas de traduction');
  }
});

// ── « Observer sans agir » ───────────────────────────────────────────────────

test('« Observer sans agir » lit le drapeau de la simulation dans sa configuration, et le compte parmi les modules', async () => {
  const h = faux({ 'loggia/habitee/etat': { config: { simulation: { actif: true } } } });
  const lus = await P.lireObservation(h);
  assert.equal(lus.habitee, true);
  assert.deepEqual(h.recus.filter(m => m.type === 'loggia/habitee/etat'), [{ type: 'loggia/habitee/etat' }]);
  assert.equal((await P.lireObservation(faux({ 'loggia/habitee/etat': { config: {} } }))).habitee, false);
  // Muette (Home Assistant pas encore redémarré) : ni dans l'interrupteur ni pour « tous ».
  const muet = await P.lireObservation(faux({ 'loggia/volets/etat': { config: { simulation: { actif: true } } } }));
  assert.equal(muet.habitee, undefined);
  assert.ok(!P.etatObservation(muet).lus.includes('habitee'));
});

test('la bascule écrit le patch exact, sous la clé loggia_habitee, et un refus la nomme', async () => {
  const h = faux({ 'loggia/habitee/config': { config: {} } });
  const envois = P.ecrituresObservation(h, ['habitee'], true);
  assert.deepEqual(envois.map(([cle]) => cle), ['loggia_habitee']);
  assert.deepEqual(h.recus, [{ type: 'loggia/habitee/config', patch: { simulation: { actif: true } } }]);
  assert.equal(await bilanEcritures(envois), '');
  const refuse = faux({ 'loggia/habitee/config': { rejet: NON_ADMIN } });
  assert.match(await bilanEcritures(P.ecrituresObservation(refuse, ['habitee'], true)), /loggia_habitee/);
  // Un module muet ne reçoit rien.
  const muet = faux({});
  await bilanEcritures(P.ecrituresObservation(muet, ['volets'], true));
  assert.ok(!muet.recus.some(m => m.type === 'loggia/habitee/config'));
});

test('l’observation nomme la simulation, et le journal aussi', () => {
  assert.match(lire('src/views/parametres.jsx'), /habitee: tr\('Simulation de présence'\)/);
  assert.match(lire('src/views/journal.jsx'), /habitee: tr\('Simulation de présence'\)/);
});

// ── Les réglages ─────────────────────────────────────────────────────────────

test('les réglages partent par UNE commande, avec les patchs que le serveur attend', () => {
  const v = lire('src/views/habitee.jsx');
  assert.deepEqual([...new Set([...v.matchAll(/type: '(loggia\/[a-z/_]+)'/g)].map(m => m[1]))].sort(), ['loggia/habitee/config']);
  assert.match(v, /enregistrer\(\{ actif: !cfg\.actif \}\)/, 'la case');
  assert.match(v, /enregistrer\(\{ plage: \{ debut: v \} \}\)/);
  assert.match(v, /enregistrer\(\{ plage: \{ fin: v \} \}\)/);
  assert.match(v, /enregistrer\(\{ jours_avant: n \}\)/);
  assert.match(v, /enregistrer\(\{ lampes: \[\] \}\)/, '« toutes » vide la liste');
  assert.match(v, /enregistrer\(\{ lampes: on \? choisies\.filter\(x => x !== l\.id\) : \[\.\.\.choisies, l\.id\] \}\)/, 'la liste part ENTIÈRE');
});

test('l’écran ne commande aucune lampe et n’écrit aucun identifiant', () => {
  for (const f of ['src/views/habitee.jsx', 'src/barremaison.jsx']) {
    const src = lire(f);
    assert.doesNotMatch(src, /callService|turn_on|turn_off|\.toggle\b/, f);
    assert.doesNotMatch(src, /['"`](light|switch|person|input_boolean)\.[a-z0-9_]+['"`]/, f + ' : aucun identifiant en dur');
  }
});

test('les défauts et les bornes de l’écran sont ceux du serveur', () => {
  const calcul = lire('custom_components/loggia/habitee_calcul.py');
  const max = Number(calcul.match(/^JOURS_AVANT_MAX = (\d+)$/m)[1]);
  const defaut = Number(calcul.match(/^JOURS_AVANT_DEFAUT = (\d+)$/m)[1]);
  assert.match(lire('src/views/habitee.jsx'), new RegExp('const JOURS = \\{ defaut: ' + defaut + ', min: 1, max: ' + max + ' \\};'));
  const plage = calcul.match(/^PLAGE_DEFAUT = \{"debut": "(\d\d:\d\d)", "fin": "(\d\d:\d\d)"\}$/m);
  assert.ok(plage, 'la plage par défaut se lit');
  assert.match(lire('src/views/habitee.jsx'), new RegExp("plage\\.debut \\|\\| '" + plage[1] + "'"));
  assert.match(lire('src/views/habitee.jsx'), new RegExp("plage\\.fin \\|\\| '" + plage[2] + "'"));
});

test('la simulation est DÉCOCHÉE d’emblée, à l’écran de la démo comme au serveur', () => {
  assert.match(lire('custom_components/loggia/habitee_calcul.py'), /"actif": False, "plage"/);
});

// ── Où elle se montre ────────────────────────────────────────────────────────

test('la ligne est dans la feuille des Vacances, chargée à la demande avec elle — et le panneau « Départ et retour » porte les réglages', () => {
  const b = lire('src/barremaison.jsx');
  assert.match(b, /^function LigneSimulation\(\{ hass \}\) \{/m);
  const h = lire('src/views/habitee.jsx');
  assert.match(h, /const VueSimulation = lazyRecharge\(\(\) => import\('\.\.\/barremaison\.jsx'\)\.then\(m => \(\{ default: m\.VueSimulation \}\)\), \{ decor: true \}\);/, 'un seul dessin pour les deux écrans, pris à la demande');
  assert.doesNotMatch(h, /^import .* from '\.\.\/barremaison\.jsx';/m, 'jamais un lien statique : il pèserait au démarrage');
  assert.match(b, /<LigneSimulation hass=\{hass\} \/>/);
  // ASSERTION MODIFIÉE (24/12, U19) : la feuille reçoit aussi l'état du planning, pour nommer ce que les Vacances baissent.
  assert.match(b, /<FeuilleVacances hass=\{hass\} etat=\{etat\} maison=\{maison\}/);
  const par = lire('src/views/parametres.jsx');
  assert.match(par, /import \{ PresenceEtSimulation \} from '\.\/habitee\.jsx';/);
  assert.match(par, /\['presence', 'ok', PresenceEtSimulation\]/);
  // Rien dans le démarrage : ni l'Accueil ni App ne l'importent.
  for (const f of ['src/App.jsx', 'src/main.jsx']) {
    let src = '';
    try { src = lire(f); } catch { continue; }
    assert.doesNotMatch(src, /views\/habitee/, f);
  }
});

test('la démo répond à l’état et à la configuration, comme le serveur', () => {
  const d = lire('src/demo.js');
  assert.match(d, /msg\.type === 'loggia\/habitee\/etat'\) return Promise\.resolve\(habiteeDemo\(\)\)/);
  assert.match(d, /msg\.type === 'loggia\/habitee\/config'/);
  assert.match(d, /const HAB_CFG = \{ actif: true,/, 'cochée dans la démo : on y voit le plan');
});
