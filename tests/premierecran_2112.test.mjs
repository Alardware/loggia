// ────────────────────────────────────────────────────────────────────────────
// Le squelette de la page part sur un premier écran entier, d'un bloc (21/12, suite de l'ADR 0396).
//
// Il partait au premier dessin de Loggia (la barre latérale), et les cartes arrivaient ensuite une à une sous les yeux.
// Désormais il part quand plus rien ne le tient ET que rien de visible n'a été ajouté depuis `CALME_MS`, jamais plus
// de `PLAFOND_PAGE_MS` après le début de la page (et au moins `PLAFOND_MIN_MS` après le premier dessin).
// ────────────────────────────────────────────────────────────────────────────
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE } from './monolithe.mjs';
import { appMontee, tenir, lever, estLeve, reinitialiser, DELAIS } from '../src/premierecran.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const { CALME_MS, PLAFOND_PAGE_MS, PLAFOND_MIN_MS, PATIENCE_MS } = DELAIS;

/* Une horloge qui ne tourne que sur demande, `performance.now()` compris, et une page minimale : `<html>` et ses
 * classes, `#root`, un MutationObserver qu'on déclenche à la main, la hauteur de l'écran. */
let horloge = null;
let page = null;

function horlogeFausse() {
  const vrais = { st: globalThis.setTimeout, ct: globalThis.clearTimeout, perf: Object.getOwnPropertyDescriptor(globalThis, 'performance') };
  const taches = new Map();
  let t = 0, suivant = 1;
  return {
    installer() {
      globalThis.setTimeout = (f, ms) => { const id = suivant++; taches.set(id, { f, a: t + Math.max(0, Number(ms) || 0) }); return id; };
      globalThis.clearTimeout = (id) => { taches.delete(id); };
      Object.defineProperty(globalThis, 'performance', { value: { now: () => t }, configurable: true, writable: true });
    },
    restaurer() {
      globalThis.setTimeout = vrais.st; globalThis.clearTimeout = vrais.ct;
      if (vrais.perf) Object.defineProperty(globalThis, 'performance', vrais.perf); else delete globalThis.performance;
    },
    aller(but) {
      for (;;) {
        const p = [...taches.entries()].filter(([, x]) => x.a <= but).sort((x, y) => x[1].a - y[1].a)[0];
        if (!p) break;
        taches.delete(p[0]); t = p[1].a; p[1].f();
      }
      t = but;
    },
    avancer(ms) { this.aller(t + ms); },
  };
}

function pageFausse({ squelette = true } = {}) {
  const avant = { window: globalThis.window, document: globalThis.document, mo: globalThis.MutationObserver };
  const classes = new Set(squelette ? ['loggia-squelette'] : []);
  const observateurs = [];
  class MO {
    constructor(f) { this.f = f; this.actif = false; observateurs.push(this); }
    observe() { this.actif = true; }
    disconnect() { this.actif = false; }
  }
  return {
    installer() {
      globalThis.window = { innerHeight: 800 };
      globalThis.document = {
        documentElement: { classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) } },
        getElementById: (id) => (id === 'root' ? {} : null),
      };
      globalThis.MutationObserver = MO;
    },
    restaurer() {
      for (const [k, v] of [['window', avant.window], ['document', avant.document], ['MutationObserver', avant.mo]]) {
        if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
      }
    },
    pret: () => classes.has('loggia-pret'),
    // Un élément ajouté, à `top` pixels du haut de l'écran (800 px de haut).
    ajouter(top, { type = 1, hauteur = 100 } = {}) {
      const n = { nodeType: type, getBoundingClientRect: () => ({ top, bottom: top + hauteur, width: 200, height: hauteur }) };
      observateurs.filter(o => o.actif).forEach(o => o.f([{ addedNodes: [n] }]));
    },
    ecoute: () => observateurs.some(o => o.actif),
  };
}

beforeEach(() => {
  reinitialiser();
  horloge = horlogeFausse(); horloge.installer();
  page = pageFausse(); page.installer();
});
afterEach(() => { horloge.restaurer(); page.restaurer(); reinitialiser(); });

test('les délais : un calme court, un plafond qui ne ramène pas l’écran figé', () => {
  assert.equal(CALME_MS, 350);
  assert.equal(PLAFOND_PAGE_MS, 4000);
  // ASSERTION MODIFIÉE (23/12) : 1 s → 1,5 s. Sur une tablette lente, le plafond tombait juste avant la dernière vague.
  assert.equal(PLAFOND_MIN_MS, 1500);
  assert.equal(PATIENCE_MS, 1500);
});

test('sans le squelette d’index.html, rien à attendre', () => {
  page.restaurer(); page = pageFausse({ squelette: false }); page.installer();
  horloge.aller(1500);
  appMontee();
  assert.ok(page.pret() && estLeve());
});

/* ASSERTION MODIFIÉE (23/12, sa vidéo de la tablette) : ce test voulait qu'un appareil rapide lève le squelette au premier
 * dessin, « écran déjà prêt ». À cet instant, aucune réponse de Home Assistant n'est arrivée : l'Accueil se montrait
 * incomplet et se remplissait sous les yeux, sans squelette. Il attend désormais comme les autres. */
test('un appareil rapide, dessiné avant que le squelette ne se montre, attend quand même ses données', () => {
  horloge.aller(250);
  const decouverte = tenir();
  appMontee();
  assert.ok(!page.pret(), 'dessiné n’est pas rempli : le squelette reste');
  horloge.avancer(500);
  assert.ok(!page.pret(), 'la découverte n’a pas répondu');
  decouverte();
  horloge.avancer(200);
  page.ajouter(120); // les scénarios arrivent
  horloge.avancer(CALME_MS - 1);
  assert.ok(!page.pret(), 'une vague vient d’arriver');
  horloge.avancer(1);
  assert.ok(page.pret(), 'premier écran entier');
});

test('un appareil rapide où tout est déjà là ne garde pas le squelette : le temps du calme, rien de plus', () => {
  horloge.aller(250);
  appMontee();
  horloge.avancer(CALME_MS);
  assert.ok(page.pret());
});

test('les réglages puis le profil redessinent l’écran : aucun trou entre les deux tenues ne le laisse partir', () => {
  horloge.aller(300);
  const profil = tenir();
  const scenarios = tenir(PATIENCE_MS);
  appMontee();
  horloge.avancer(200);
  scenarios(); // une première rangée, sous l'ancien profil
  horloge.avancer(CALME_MS * 3);
  assert.ok(!page.pret(), 'le profil n’est pas choisi : le calme ne suffit pas');
  profil(); // l'arbre est remonté : l'ancienne rangée part, la nouvelle attend sa réponse
  const relue = tenir(PATIENCE_MS);
  horloge.avancer(CALME_MS * 2);
  assert.ok(!page.pret(), 'la rangée des Scénarios n’est pas encore revenue');
  relue();
  horloge.avancer(CALME_MS);
  assert.ok(page.pret());
});

test('il tient tant qu’un morceau attend, puis part après le calme', () => {
  horloge.aller(1200);
  const relacher = tenir();
  appMontee();
  horloge.avancer(2000);
  assert.ok(!page.pret(), 'la découverte, une case vide, une forme grise : il reste');
  relacher();
  relacher(); // une seule fois
  horloge.avancer(CALME_MS - 1);
  assert.ok(!page.pret(), 'le dernier morceau vient d’arriver : on laisse l’écran se poser');
  horloge.avancer(1);
  assert.ok(page.pret(), 'premier écran entier : il part d’un bloc');
  assert.ok(!page.ecoute(), 'plus rien n’écoute la page après');
});

test('chaque ajout visible relance le calme ; sous le pli ou un texte, non', () => {
  horloge.aller(1000);
  appMontee();
  horloge.avancer(300);
  page.ajouter(120); // une section de l'Accueil arrive à l'écran
  horloge.avancer(300);
  assert.ok(!page.pret(), 'une section vient d’arriver : l’attente repart');
  page.ajouter(900); // la tranche suivante d'Objets, sous le pli
  page.ajouter(100, { type: 3 }); // un texte
  horloge.avancer(50);
  assert.ok(page.pret(), 'ce qui arrive hors de la vue ne retient rien');
});

test('plafond : 4 s après le début de la page, même si un morceau tarde', () => {
  horloge.aller(1000);
  tenir();
  appMontee();
  horloge.aller(PLAFOND_PAGE_MS - 1);
  assert.ok(!page.pret());
  horloge.aller(PLAFOND_PAGE_MS);
  assert.ok(page.pret(), 'un Home Assistant qui ne répond pas : l’écran se montre tel qu’il est');
});

test('plafond : au moins 1,5 s après le premier dessin, si le code a tardé', () => {
  horloge.aller(3600);
  tenir();
  appMontee();
  horloge.avancer(PLAFOND_MIN_MS - 1);
  assert.ok(!page.pret());
  horloge.avancer(1);
  assert.ok(page.pret());
});

test('une tenue bornée se relâche seule : le ciel et l’absence ne mènent jamais au plafond', () => {
  horloge.aller(1000);
  const relacher = tenir(PATIENCE_MS);
  appMontee();
  horloge.avancer(PATIENCE_MS + CALME_MS - 1);
  assert.ok(!page.pret());
  horloge.avancer(1);
  assert.ok(page.pret(), 'le reste est prêt : on ne l’attend pas plus longtemps');
  relacher(); // après coup : sans effet
  assert.ok(estLeve());
});

test('une tenue bornée relâchée à temps ne se relâche pas une seconde fois', () => {
  horloge.aller(1000);
  const ciel = tenir(PATIENCE_MS);
  const morceau = tenir();
  appMontee();
  horloge.avancer(200);
  ciel();
  horloge.avancer(PATIENCE_MS + CALME_MS);
  assert.ok(!page.pret(), 'le minuteur du ciel ne libère pas la tenue du morceau');
  morceau();
  horloge.avancer(CALME_MS);
  assert.ok(page.pret());
});

test('une fois parti, plus rien ne le retient', () => {
  horloge.aller(1000);
  appMontee();
  lever();
  lever();
  assert.ok(page.pret() && estLeve());
  const r = tenir();
  assert.equal(typeof r, 'function');
  r();
});

test('le branchement du 23/12 : le ciel et « Pendant votre absence » partent avec le reste', () => {
  const app = MONOLITHE;
  assert.ok(app.includes('useState(() => PAINT_READY || !estLeve());'), 'sous le squelette, le ciel se prépare aussitôt');
  assert.ok(app.includes("useCallback(() => setCielVu(estLeve() ? 'fondu' : 'net'), []);"), 'net sous le squelette, en fondu après');
  assert.ok(app.includes('useTenir(wxFx && !cielVu, PATIENCE_MS);'), 'le ciel coupé ne retient rien');
  assert.ok(lire('src', 'accueil', 'absence.jsx').includes('useTenir(actif && api && !!sig && !su, PATIENCE_MS);'));
  const css = lire('src', 'index.css');
  assert.ok(css.includes('.o-wx3d:not(.o-wx3d-vu) { opacity: 0; }'), 'pas de voile ni de cadre avant la première image');
  assert.ok(css.includes('.o-wx3d-fondu { transition: opacity .6s ease; }'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .o-wx3d-fondu { transition: none; } }'));
  assert.ok(css.includes('html.loggia-calme .o-wx3d-fondu { transition: none; }'));
});

test('le branchement du 23/12, tablette rapide : le profil et les Scénarios tiennent, rien ne se fie au temps mis à dessiner', () => {
  const app = MONOLITHE;
  assert.ok(app.includes('useTenir(!(profilSu || questionAppareil || discovery.echec));'), 'la question de l’appareil et l’échec le relâchent : ils doivent se voir');
  assert.match(app, /profilRepris\.current = true;\n\s*setProfilSu\(true\);/, 'le profil choisi, et le changement de profil, partent dans le même rendu');
  assert.ok(app.includes('if (!state.available) { setProfilSu(true); reessayer(); return; }'), 'sans réglages de serveur, aucun profil à attendre');
  assert.ok(app.includes("useTenir(!repondu && !!(hass && typeof hass.callWS === 'function'), PATIENCE_MS);"), 'la rangée des Scénarios, bornée');
  assert.ok(!/MONTRE_MS|maintenant\(\) </.test(lire('src', 'premierecran.js')), 'plus de départ au temps écoulé');
});

test('le branchement : la découverte, l’accueil des nouveaux, l’erreur, les cases vides, la grille d’Objets', () => {
  const app = MONOLITHE;
  assert.ok(app.includes('useTenir(!(loggiaRuntime.ready || discovery.echec) && !showOnboarding);'), 'la découverte tient, pas son échec : son bandeau doit se voir');
  // ASSERTION MODIFIÉE (23/12) : il levait dès la découverte, avant de savoir par les réglages du serveur si l'accueil a lieu.
  assert.ok(app.includes('useEffect(() => { if (showOnboarding && profilSu) lever(); }, [showOnboarding, profilSu]);'));
  // ASSERTION MODIFIÉE (28/12, ADR 0434) : l'attente du calme commence au dessin de l'écran, plus au montage de l'application.
  assert.ok(app.includes('useEffect(() => { if (dessin) appMontee(); }, [dessin]);'));
  assert.ok(lire('src', 'boot.jsx').includes('    lever();\n'), 'l’écran de secours se voit');
  for (const f of [['cartes', 'compose.jsx'], ['cartes', 'eauborne.jsx']]) {
    assert.ok(lire('src', ...f).includes("style={chip ? { height: '100%' } : RM_CARD}><Attente /></div>;"), f.join('/') + ' : la case vide tient');
  }
  assert.ok(lire('src', 'cartescustom', 'cartes.jsx').includes('<Suspense fallback={<Attente />}><CarteTraceur'));
  assert.ok(lire('src', 'vues', 'objets.jsx').includes('useTenirJusquaPlein(ed.gridRef, nMontrees < visibles.length);'));
  const squelettes = lire('src', 'squelettes.jsx');
  for (const nom of ['SqueletteBloc', 'SqueletteFiche', 'SqueletteGrille', 'SqueletteVue']) {
    const i = squelettes.indexOf('export function ' + nom);
    assert.ok(squelettes.slice(i, squelettes.indexOf('\n}', i)).includes('  useTenir();'), nom + ' tient le squelette');
  }
});
