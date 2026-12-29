// ─────────────────────────────────────────────────────────────────────────────
// Le bouton Retour du téléphone, et la hauteur où l'on arrive dans une page
// (audit des utilisateurs du 24/12, U8 et U9 ; ADR 0417).
//
// Le faux historique imite celui du navigateur : `pushState` coupe ce qui est
// devant, `go` recule PLUS TARD (à `avancer()`), et `popstate` ne sonne que
// pour un recul ou une avance, jamais pour une entrée qu'on ajoute.
// ─────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerRetour, pilerPage, reprendreHauteur, PAGES_MAX } from '../src/retour.js';
import { MONOLITHE } from './monolithe.mjs';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

/** Un onglet : deux pages avant Loggia (Home Assistant), Loggia sur la troisième. */
function onglet({ avant = 2, etat = null, vue = 'accueil', occupe = null } = {}) {
  const entrees = [...Array.from({ length: avant }, () => ({ dehors: true })), { etat }];
  let i = avant;
  const ecoutes = {};
  const attente = [];
  const minuteries = [];
  let sorti = false;
  const bouger = (n) => {
    const j = i + n;
    if (n === 0 || j < 0 || j >= entrees.length) return;
    i = j;
    if (entrees[i].dehors) { sorti = true; return; }
    (ecoutes.popstate || []).forEach(f => f({ state: entrees[i].etat }));
  };
  const history = {
    get state() { return entrees[i].etat; },
    pushState(s) { entrees.splice(i + 1); entrees.push({ etat: JSON.parse(JSON.stringify(s)) }); i += 1; },
    replaceState(s) { entrees[i] = { etat: JSON.parse(JSON.stringify(s)) }; },
    go(n) { attente.push(n); },
  };
  const fenetre = {
    history,
    addEventListener: (t, f) => { (ecoutes[t] = ecoutes[t] || []).push(f); },
    removeEventListener: (t, f) => { ecoutes[t] = (ecoutes[t] || []).filter(x => x !== f); },
  };
  const r = creerRetour({ minuter: (f, t) => { const m = { f, t, mort: false }; minuteries.push(m); return m; }, oublier: (m) => { if (m) m.mort = true; } });
  const ecran = { vue };
  const arreter = r.demarrer(fenetre, { vue, ouvrir: (p) => { ecran.vue = p.vue; ecran.y = p.y; }, occupe });
  const o = {
    r, ecran, arreter, entrees,
    place: () => i - avant,
    sorti: () => sorti,
    toucher: () => (ecoutes.pointerdown || []).slice().forEach(f => f({})),
    /** Le doigt sur Retour : une entrée en arrière. */
    retour: () => { bouger(-1); o.avancer(false); },
    /** Les deux moitiés, pour les croiser : notre recul demandé sans être fait, le doigt sans que rien d'autre n'avance. */
    demander: () => minuteries.splice(0).forEach(m => { if (m.mort) return; m.f(); }),
    doigt: () => bouger(-1),
    devant: () => { bouger(1); o.avancer(); },
    /** Le temps passe : les minuteries courtes partent (jamais le filet de secours), puis les reculs demandés. */
    avancer(minuter = true) {
      for (let tour = 0; tour < 10; tour += 1) {
        if (minuter) minuteries.splice(0).forEach(m => { if (m.mort) return; if (m.t > 1000) minuteries.push(m); else m.f(); });
        if (!attente.length) { if (!minuteries.some(m => !m.mort && m.t <= 1000) || !minuter) return; continue; }
        attente.splice(0).forEach(bouger);
      }
    },
    secours: () => minuteries.splice(0).forEach(m => { if (!m.mort) m.f(); }),
    perdre: () => attente.splice(0),
    aller: (v, y = 0) => { r.changerPage(ecran.vue, y, v); ecran.vue = v; },
    ouvrirFiche: (nom, journal) => { const retirer = r.poserCouche(() => { journal.push(nom); }); return retirer; },
  };
  return o;
}

test('rien d’ouvert, sur l’Accueil : Retour sort, comme avant', () => {
  const o = onglet();
  o.toucher();
  assert.equal(o.place(), 0, 'aucune entrée ajoutée');
  o.retour();
  assert.ok(o.sorti());
});

test('Retour ferme la fiche, puis revient à la page précédente, puis seulement sort', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.aller('objets', 640);
  o.ouvrirFiche('fiche', ferme);
  assert.equal(o.place(), 2);
  o.retour();
  assert.deepEqual(ferme, ['fiche']);
  assert.equal(o.ecran.vue, 'objets', 'la page ne bouge pas');
  o.retour();
  assert.deepEqual([o.ecran.vue, o.ecran.y], ['accueil', 640], 'l’Accueil, à la hauteur où on l’avait laissé');
  assert.ok(!o.sorti());
  o.retour();
  assert.ok(o.sorti());
});

test('une fiche dans une fiche : la dernière ouverte se ferme la première', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.ouvrirFiche('robot', ferme);
  o.ouvrirFiche('planning', ferme);
  o.retour(); o.retour();
  assert.deepEqual(ferme, ['planning', 'robot']);
  assert.ok(!o.sorti());
});

test('fermée par sa croix, une fiche ne laisse pas de Retour dans le vide', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  const retirer = o.ouvrirFiche('fiche', ferme);
  assert.equal(o.place(), 1);
  retirer();
  o.avancer();
  assert.equal(o.place(), 0, 'l’entrée est rendue');
  assert.deepEqual(ferme, [], 'notre recul ne ferme rien une seconde fois');
  o.retour();
  assert.ok(o.sorti(), 'un seul appui suffit à sortir');
});

test('une fiche qui en remplace une autre ne touche pas à l’historique', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  const a = o.ouvrirFiche('a', ferme);
  a(); o.ouvrirFiche('b', ferme);
  o.avancer();
  assert.equal(o.place(), 1);
  o.retour();
  assert.deepEqual(ferme, ['b']);
});

test('Retour juste après la croix, avant que l’entrée soit rendue : il fait la chose d’avant', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.aller('objets', 10);
  const retirer = o.ouvrirFiche('fiche', ferme);
  retirer();
  o.retour();
  assert.equal(o.ecran.vue, 'accueil');
  o.avancer();
  assert.equal(o.place(), 0);
});

test('le doigt passe devant notre recul : chacun compte une fois', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.aller('objets'); o.aller('energie');
  const retirer = o.ouvrirFiche('fiche', ferme);
  retirer();
  // Notre recul est demandé, pas encore fait ; le doigt recule d'abord.
  o.demander();
  assert.equal(o.r.lire().vise, 2);
  o.doigt();
  assert.equal(o.ecran.vue, 'energie', 'on attend le nôtre');
  o.avancer();
  assert.equal(o.ecran.vue, 'objets');
  assert.deepEqual(ferme, []);
  assert.equal(o.place(), 1);
});

test('la fiche ouverte pendant notre recul reçoit son entrée ensuite', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.ouvrirFiche('a', ferme)();
  o.avancer();
  o.ouvrirFiche('b', ferme);
  assert.equal(o.place(), 1);
  o.retour();
  assert.deepEqual(ferme, ['b']);
});

test('un navigateur qui ne recule pas ne bloque rien', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  const retirer = o.ouvrirFiche('a', ferme);
  retirer();
  o.r.poserCouche(() => {})(); // relance l'accord
  o.secours();  // part la baisse
  o.perdre();   // le navigateur ne fait rien
  o.secours();  // le filet
  assert.equal(o.r.lire().vise, null);
  o.ouvrirFiche('b', ferme);
  o.retour();
  assert.deepEqual(ferme, ['b']);
});

test('l’Accueil est la première page : y aller vide la pile, et Retour sort', () => {
  const o = onglet();
  o.toucher();
  o.aller('objets'); o.aller('energie'); o.aller('accueil');
  o.avancer();
  assert.equal(o.place(), 0);
  o.retour();
  assert.ok(o.sorti());
});

test('deux pages ne se renvoient pas sans fin', () => {
  assert.deepEqual(pilerPage([], 'accueil', 0, 'objets'), [{ vue: 'accueil', y: 0 }]);
  const p = pilerPage([{ vue: 'accueil', y: 0 }], 'objets', 12.4, 'energie');
  assert.deepEqual(p, [{ vue: 'accueil', y: 0 }, { vue: 'objets', y: 12 }]);
  assert.deepEqual(pilerPage(p, 'energie', 0, 'objets'), [{ vue: 'accueil', y: 0 }]);
  let q = [];
  for (let i = 0; i < 40; i += 1) q = pilerPage(q, 'v' + i, 0, 'v' + (i + 1));
  assert.equal(q.length, PAGES_MAX);
});

test('une page qui se recharge n’ajoute rien avant un geste ; ensuite, l’Accueil est derrière', () => {
  const o = onglet({ vue: 'energie' });
  assert.equal(o.place(), 0);
  o.toucher();
  assert.equal(o.place(), 1);
  o.retour();
  assert.equal(o.ecran.vue, 'accueil');
});

test('après un rechargement, les pages derrière sont retrouvées dans l’état de l’entrée', () => {
  const etat = { loggia: 2, pages: [{ vue: 'accueil', y: 300 }, { vue: 'objets', y: 40 }] };
  const o = onglet({ avant: 4, etat, vue: 'energie' });
  assert.deepEqual(o.r.lire(), { rang: 2, pages: etat.pages, couches: 0, vise: null });
  // Un état écrit par autre chose, ou abîmé, ne casse rien.
  assert.deepEqual(onglet({ etat: { loggia: 'x' }, vue: 'objets' }).r.lire().pages, [{ vue: 'accueil', y: 0 }]);
  assert.deepEqual(onglet({ etat: { loggia: 1, pages: [null, { vue: 3 }, 'x'] }, vue: 'objets' }).r.lire().pages, [{ vue: 'accueil', y: 0 }]);
});

test('« Avancer » ne rouvre rien, et Retour sort toujours', () => {
  const o = onglet(), ferme = [];
  o.toucher();
  o.ouvrirFiche('a', ferme);
  o.retour();
  o.devant();
  assert.equal(o.place(), 0);
  assert.deepEqual(ferme, ['a']);
});

test('l’écran de veille : Retour le réveille, et ne change rien derrière', () => {
  let veille = true;
  const o = onglet({ occupe: () => { const v = veille; veille = false; return v; } });
  o.toucher();
  o.aller('objets');
  o.retour();
  assert.equal(o.ecran.vue, 'objets');
  assert.equal(o.place(), 1, 'l’entrée est reposée');
  o.retour();
  assert.equal(o.ecran.vue, 'accueil');
});

/* ── U8 : où l'on arrive ─────────────────────────────────────────────────── */
function page(hauteur) {
  const ecoutes = {}, sauts = [];
  const p = {
    sauts, ecoutes, innerHeight: 800, hauteur,
    document: { documentElement: { get scrollHeight() { return p.hauteur; } } },
    addEventListener: (t, g) => { ecoutes[t] = g; }, removeEventListener: (t) => { delete ecoutes[t]; },
    scrollTo: (o) => sauts.push(o.top),
  };
  return p;
}

test('la hauteur se reprend quand la page est assez haute, et un geste l’arrête', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = page(900);
  reprendreHauteur(500, p);
  t.mock.timers.tick(0);
  assert.deepEqual(p.sauts, [], 'trop courte : on attend');
  p.hauteur = 1400;
  t.mock.timers.tick(60);
  assert.deepEqual(p.sauts, [500]);
  assert.deepEqual(Object.keys(p.ecoutes), [], 'les écoutes partent avec elle');
  const q = page(900);
  reprendreHauteur(500, q);
  q.ecoutes.touchstart();
  q.hauteur = 2000;
  t.mock.timers.tick(500);
  assert.deepEqual(q.sauts, [], 'on ne reprend pas la page des mains de quelqu’un');
  reprendreHauteur(0, q);
  assert.deepEqual(Object.keys(q.ecoutes), []);
});

test('une page ouverte depuis le menu commence en haut ; par Retour, à sa hauteur', () => {
  const app = MONOLITHE;
  assert.ok(app.includes('allerVue(vue, 0);'));
  assert.ok(app.includes('ouvrir: (p) => allerVue(p.vue, p.y || 0),'));
  const i = app.indexOf('const vuePosee = useRef(view);');
  const bloc = app.slice(i, app.indexOf('}, [view]);', i));
  assert.ok(bloc.includes('useLayoutEffect(() => {'), 'avant la première image : la page ne saute pas sous les yeux');
  assert.ok(bloc.indexOf('window.scrollTo({ top: 0') < bloc.indexOf('reprendreHauteur(hauteurVoulue.current)'));
});

test('tout ce qui se pose sur la page passe par la même brique', () => {
  const ui = lire('src/ui.jsx');
  // ASSERTION MODIFIÉE (27/12, ADR 0430) : le bouton Retour passe par la garde de la fiche, comme la croix et Échap.
  assert.ok(ui.includes('useCoucheRetour(true, demander);'), 'les fiches');
  assert.ok(ui.includes('useCoucheRetour(open, () => fermer(true));'), 'les menus');
  assert.ok(lire('src/pinmodal.jsx').includes('useCoucheRetour(true, onClose);'), 'le pavé du code');
  assert.ok(lire('src/chrome/entete.jsx').includes('useCoucheRetour(notifOpen || userOpen,'), 'les notifications et les profils');
  assert.ok(lire('src/app/hooks.jsx').includes('useCoucheRetour(navOpen && '), 'le tiroir de navigation');
});
