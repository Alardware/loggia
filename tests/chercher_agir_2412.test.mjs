// « Chercher, agir » (24/12, audit des utilisateurs, U10 à U12 et U21 à U23 ; ADR 0418).
//
// Ce qu'on tape n'est pas toujours un nom : « lampe » trouve les lampes. Ce qui se lit se touche : une pile faible ouvre sa fiche, la
// sonnette sa caméra, « 3 autres » le reste. L'heure est sur la tablette, et le mode enfant dit s'il y a un code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { MONOLITHE } from './monolithe.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { motsDe, famillesDe, reglagesDe, repondeur } = await import('../src/motscourants.js');
const { versObjets, FILTRE_DEMANDE } = await import('../src/versobjets.js');
const { setLoggiaState } = await import('../src/state.js');
const { optionsReglages } = await import('../src/reglagesindex.js');
const { appareilsRecherche, famillesRecherche } = await import('../src/chrome/recherche.jsx');

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cles = (mot, l = 'fr') => famillesDe(mot, l).map(f => f.cle);

test('U10 : les mots courants désignent une famille, dans les sept langues', () => {
  for (const [mot, cle] of [['lampe', 'lumieres'], ['lampes', 'lumieres'], ['lum', 'lumieres'], ['volet', 'volets'], ['rideaux', 'volets'], ['radiateur', 'chauffage'],
    ['prises', 'prises'], ['tele', 'multimedia'], ['aspirateur', 'iot'], ['pile', 'capteurs'], ['camera', 'cameras'], ['alarme', 'securite'], ['electricite', 'energie']]) assert.deepEqual(cles(mot), [cle], mot);
  for (const [l, mot] of [['en', 'lamp'], ['de', 'licht'], ['nl', 'verlichting'], ['it', 'luci'], ['es', 'bombilla'], ['pl', 'lampa']]) assert.deepEqual(cles(mot, l), ['lumieres'], l + ' ' + mot);
});

test('U10 : un mot qui ressemble n’est pas le mot', () => {
  assert.deepEqual(cles('telephone'), [], '« telephone » commence par « tele »');
  assert.deepEqual(cles('la'), [], 'deux lettres ne désignent rien');
  assert.deepEqual(cles('pistache'), []);
  assert.deepEqual(motsDe('  lampe   salon '), ['lampe', 'salon']);
  const repond = repondeur(['lampe', 'salon'], 'fr');
  assert.equal(repond({ nom: 'plafonnier', piece: 'salon', domaine: 'light' }), true, 'une lampe du salon qui ne s’appelle ni lampe ni salon');
  assert.equal(repond({ nom: 'plafonnier', piece: 'cuisine', domaine: 'light' }), false, 'pas celle de la cuisine');
  assert.equal(repond({ nom: 'television', piece: 'salon', domaine: 'media_player' }), false, 'pas la télévision du salon');
  assert.equal(repondeur([], 'fr')({ nom: 'x', domaine: 'light' }), false);
  const prise = repondeur(['prise'], 'fr');
  assert.equal(prise({ nom: 'nas', domaine: 'switch', prise: () => true }), true);
  assert.equal(prise({ nom: 'relais', domaine: 'switch', prise: () => false }), false, 'un switch qui ne mesure rien n’est pas une prise');
});

const MAISON = () => {
  const e = (id, nom, state = 'off') => [id, { entity_id: id, state, attributes: { friendly_name: nom } }];
  return { states: Object.fromEntries([e('light.plafond_cuisine', 'Plafonnier'), e('light.lampe_bureau', 'Lampe du bureau'), e('camera.jardin', 'Jardin', 'idle'), e('lock.entree', 'Entrée', 'locked')]) };
};
const ZONES = { 'light.plafond_cuisine': 'Cuisine', 'light.lampe_bureau': 'Bureau', 'camera.jardin': 'Extérieur', 'lock.entree': 'Entrée' };

test('U10 : « lampe » trouve le plafonnier, après la lampe qui en porte le nom ; caméra et serrure se cherchent aussi', () => {
  setLoggiaState({ index: { areaNameOf: (id) => ZONES[id] || null, entityMeta: new Map() } });
  try {
    const vues = [];
    const chercher = (q) => appareilsRecherche(q, MAISON(), { onNav: (v) => vues.push(v), droits: [] });
    assert.deepEqual(chercher('lampe').map(r => r.label), ['Lampe du bureau', 'Plafonnier']);
    assert.deepEqual(chercher('lampe cuisine').map(r => r.label), ['Plafonnier']);
    const [cam] = chercher('camera');
    assert.equal(cam.label, 'Jardin');
    cam.act(() => {});
    chercher('serrure')[0].act(() => {});
    assert.deepEqual(vues, ['securite', 'securite']);
  } finally { setLoggiaState({ index: null }); }
});

test('U10 : la famille elle-même est un résultat, une seule fois, et mène à sa puce d’Objets', () => {
  const garde = new Map(), dits = [], vues = [];
  const avant = [globalThis.sessionStorage, globalThis.window, globalThis.CustomEvent];
  globalThis.sessionStorage = { setItem: (k, v) => garde.set(k, v), getItem: (k) => garde.get(k) ?? null };
  globalThis.window = { dispatchEvent: (e) => dits.push([e.type, e.detail]) };
  globalThis.CustomEvent = class { constructor(type, o) { this.type = type; this.detail = o.detail; } };
  try {
    const f = famillesRecherche('lampe lumiere', { onNav: (v) => vues.push(v) });
    assert.deepEqual(f.map(r => [r.cle, r.label]), [['fam:lumieres', 'Lumières']]);
    let ferme = 0;
    f[0].act(() => { ferme++; });
    assert.deepEqual([vues, garde.get('loggia-objets-filtre'), dits, ferme], [['objets'], 'lumieres', [[FILTRE_DEMANDE, 'lumieres']], 1]);
    assert.deepEqual(famillesRecherche('alarme', { onNav: () => {}, dejaLa: ['Sécurité'] }), [], 'la vue déjà trouvée par son nom ne se redit pas');
    assert.deepEqual(famillesRecherche('electricite', { onNav: () => {}, avail: { energie: { ok: false } } }), [], 'une vue indisponible ne se propose pas');
    versObjets(null);
    assert.equal(garde.get('loggia-objets-filtre'), 'tous');
  } finally { [globalThis.sessionStorage, globalThis.window, globalThis.CustomEvent] = avant; }
});

test('U10 : « sauvegarde » trouve « Exporter la configuration »', () => {
  assert.deepEqual(reglagesDe('sauvegarde', 'fr'), ['about/configuration']);
  assert.ok(optionsReglages(['about'], { sections: false }).some(o => o.id === 'about/configuration'), 'le réglage est dans l’index');
});

test('U10 : la recherche se charge à la demande, et s’ouvre au doigt depuis Objets', () => {
  const ent = lire('src/chrome/entete.jsx'), obj = lire('src/vues/objets.jsx'), css = lire('src/index.css');
  assert.ok(ent.includes("const SearchSheet = lazyRecharge(() => import('./recherche.jsx'));"));
  assert.ok(!/from '\.\.\/motscourants\.js'/.test(ent), 'les mots ne pèsent pas au démarrage');
  assert.ok(ent.includes('window.addEventListener(OUVRIR_RECHERCHE, ouvrir);') && ent.includes('window.removeEventListener(OUVRIR_RECHERCHE, ouvrir);'));
  assert.ok(obj.includes('window.dispatchEvent(new Event(OUVRIR_RECHERCHE))') && obj.includes("aria-label={tr('Rechercher')}"));
  assert.ok(obj.includes('window.addEventListener(FILTRE_DEMANDE, suivre);'), 'menée à une famille, la vue déjà ouverte suit');
  assert.ok(css.includes('.o-loupe { display: none; }') && /html\.loggia-tactile \.o-loupe \{[^}]*width: 44px; height: 44px;/.test(css), 'au doigt seulement, 44 px');
});

test('U11, U12 : les lignes de l’Accueil ouvrent ce dont elles parlent', () => {
  const abs = lire('src/accueil/absence.jsx'), dash = lire('src/accueil/dashboard.jsx'), bri = lire('src/accueil/briques.jsx');
  assert.ok(bri.includes("const versFiche = (p) => !!(onOuvrir && p.vue === 'objets' && p.haid && S[p.haid]);"), 'une pile faible ouvre sa fiche, pas Objets sur le chauffage');
  assert.ok(abs.includes("if (l.genre !== 'sonnette' && l.genre !== 'colis') return l.id;") && abs.includes('cameraPorte(e, LOGGIA_INDEX,'), 'la sonnette ouvre sa caméra');
  assert.ok(abs.includes('{cible && <Surface onClick={() => onOuvrir(cible)} label={nomCarte(t.titre, t.detail)} />}'), 'sans rien à ouvrir, la ligne reste du texte');
  assert.ok(abs.includes('{reste > 0 && <LigneAutres n={reste} onClick={() => setTous(true)} />}'));
  assert.ok(dash.includes("onClick={() => voirSection('attention')} label={resumeAttention(points)}"), 'la phrase mène aux points');
});

test('U21 : l’heure sur la tablette seulement, et la veille proposée à son premier lancement', () => {
  const css = lire('src/index.css'), on = lire('src/Onboarding.jsx');
  assert.ok(/\.o-greet-heure \{ display: none;/.test(css) && css.includes('@media (min-width: 761px) { html.loggia-tactile .o-greet-heure { display: block; } }'));
  assert.ok(css.includes('html.loggia-tactile main:has([data-sec="heure"]) .o-greet-heure { display: none; }'), 'pas deux heures à l’écran');
  assert.ok(on.includes("{format === 'tablette' && onVeille && (") && on.includes('cb={() => onVeille(veille > 0 ? 0 : 5)}'));
  assert.ok(MONOLITHE.includes('<Onboarding runtime={loggiaRuntime} veille={ambient} onVeille={onAmbient}'));
});

test('U23 : le contour du clavier sur les teintes d’une lampe et l’option visée d’un menu, blanc sur le bleu plein', () => {
  const lum = lire('src/fichelumiere.jsx');
  assert.ok(!/outline:/.test(lum), 'un `outline` en ligne bat le contour du clavier');
  // ASSERTION MODIFIÉE (30/12, ADR 0444) : les couleurs sont sur le disque ; leur anneau, celui de la pastille choisie, laisse passer le contour du clavier.
  assert.equal(lum.split(' data-teinte ').length - 1, 1, 'les blancs');
  assert.ok(!/outline:/.test(lire('src/disquecouleur.jsx')) && !/\.o-pastille[^{]*\{[^}]*outline/.test(lire('src/index.css')));
  assert.ok(lire('src/index.css').includes(':where([data-teinte][aria-pressed="true"]) { outline: 2px solid var(--o-text); outline-offset: 2px; }'), 'sans poids : le contour du clavier passe devant');
  assert.ok(lire('src/ui.jsx').includes("boxShadow: survol && auClavier ? 'inset 0 0 0 2px ' + (on ? '#fff' : 'var(--o-accent)') : 'none'"));
});
