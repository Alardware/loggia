// ─────────────────────────────────────────────────
// Un démarrage raté se dit (U1), et « Réessayer » ne se propose que s'il
// peut marcher (U6) — audit des utilisateurs du 24/12, ADR 0417.
//
// L'écran vit dans index.html : c'est le code de Loggia qui manque. Le script
// de la page est JOUÉ tel quel, sur un faux document et une fausse horloge.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const HTML = lire('index.html');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('__loggiaPanne'));
const TEXTES = vm.runInNewContext('(' + /var T = (\{[\s\S]*?\n {6}\});/.exec(SCRIPT)[1] + ')');

/** Laisse passer les promesses du script. */
const souffler = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

/** Une page : `servi(url)` dit ce que le serveur rend — `null` : pas de réponse. */
function page({ langue = 'fr', stocke = {}, dansHa = true, navigation = 'navigate', servi = () => null } = {}) {
  const noeud = (nom) => ({ nom, enfants: [], attributs: {}, textContent: '',
    setAttribute(k, v) { this.attributs[k] = v; },
    appendChild(e) { this.enfants.push(e); e.parentNode = this; return e; },
    removeChild(e) { this.enfants = this.enfants.filter(x => x !== e); } });
  const racine = { childNodes: [] };
  const corps = noeud('body');
  const classes = new Set();
  let maintenant = 0, suite = 0;
  const minuteurs = new Map(), ecoutes = {}, demandes = [];
  let recharges = 0, observateur = null;
  const monde = {
    document: { getElementById: (id) => (id === 'root' ? racine : null), createElement: noeud, body: corps, documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } } },
    localStorage: { getItem: (k) => (k in stocke ? stocke[k] : null) },
    navigator: { language: langue },
    location: { href: 'http://ha.test/loggia/index.html', reload: () => { recharges++; } },
    performance: { getEntriesByType: () => [{ type: navigation }] },
    fetch: (u, o) => {
      demandes.push((o.method || 'GET') + ' ' + u);
      const r = servi(String(u));
      return r == null ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ ok: r.ok !== false, status: r.status || 200, text: () => Promise.resolve(r.texte || '') });
    },
    MutationObserver: class { constructor(f) { observateur = f; } observe() {} disconnect() { observateur = null; } },
    setTimeout: (f, ms) => { minuteurs.set(++suite, { f, a: maintenant + ms }); return suite; },
    clearTimeout: (n) => { minuteurs.delete(n); },
    addEventListener: (type, f, capture) => { ecoutes[type] = { f, capture }; },
    URL, Promise, String, Math, JSON, RegExp,
  };
  monde.window = monde;
  monde.top = dansHa ? {} : monde;
  vm.runInNewContext(SCRIPT, monde);
  const boite = () => corps.enfants[0] || null;
  const texte = (n) => (n ? n.textContent + n.enfants.map(texte).join('') : '');
  return {
    boite, classes, demandes, ecoutes, racine,
    dit: () => texte(boite()),
    noeudDe: (nom) => (boite() ? boite().enfants.find(e => e.nom === nom) : null),
    recharges: () => recharges,
    panne: (e) => monde.__loggiaPanne(e),
    dessiner: () => { racine.childNodes = [{}]; if (observateur) observateur(); },
    async avancer(ms) {
      const fin = maintenant + ms;
      for (;;) {
        const [n, m] = [...minuteurs.entries()].filter(([, x]) => x.a <= fin).sort((a, b) => a[1].a - b[1].a)[0] || [];
        if (!m) break;
        maintenant = m.a; minuteurs.delete(n); m.f(); await souffler();
      }
      maintenant = fin; await souffler();
    },
  };
}
const MANQUE = new TypeError('Failed to fetch dynamically imported module: http://ha.test/loggia/assets/boot-abc.js');
const PAGE_SERVIE = { texte: '<script type="module" src="./assets/index-1.js"></script><link rel="modulepreload" href="./assets/boot-1.js">' };

test('U1 — l’écran parle les sept langues de Loggia, avec les mêmes textes partout', () => {
  const langues = readdirSync(new URL('../src/langues', import.meta.url)).filter(f => /^[a-z]{2}\.js$/.test(f)).map(f => f.slice(0, 2));
  assert.deepEqual(Object.keys(TEXTES).sort(), [...new Set(['fr', ...langues])].sort());
  const cles = Object.keys(TEXTES.fr).sort();
  for (const [l, t] of Object.entries(TEXTES)) {
    assert.deepEqual(Object.keys(t).sort(), cles, l);
    for (const [k, v] of Object.entries(t)) assert.ok(v && v.trim(), l + ' ' + k);
    assert.ok(t.essai.includes('{n}'), l);
  }
});

test('U1 — la langue choisie dans Loggia, sinon celle devinée, sinon celle du navigateur ; inconnue, le français', () => {
  const titre = (o) => { const p = page(o); p.panne(MANQUE); assert.equal(p.boite().lang, o.attendue); return p.noeudDe('h1').textContent; };
  assert.equal(titre({ langue: 'de-DE', attendue: 'de' }), TEXTES.de.titre);
  assert.equal(titre({ langue: 'de-DE', stocke: { 'loggia-langue': '"pl"' }, attendue: 'pl' }), TEXTES.pl.titre);
  assert.equal(titre({ langue: 'de-DE', stocke: { 'loggia-langue': '"auto"', 'loggia-langue-active': 'it' }, attendue: 'it' }), TEXTES.it.titre);
  assert.equal(titre({ langue: 'ja-JP', attendue: 'fr' }), TEXTES.fr.titre);
});

test('U1 — un fichier manque : la phrase, le décompte, le bouton et la sortie vers Home Assistant', async () => {
  const p = page();
  p.panne(MANQUE);
  assert.equal(p.noeudDe('h1').textContent, 'Loggia n’a pas pu démarrer');
  assert.ok(p.dit().includes('Un fichier n’est pas arrivé de Home Assistant. Nouvel essai dans 8 s.'), p.dit());
  assert.equal(p.noeudDe('button').textContent, 'Réessayer');
  assert.deepEqual([p.noeudDe('a').textContent, p.noeudDe('a').href, p.noeudDe('a').target], ['Ouvrir Home Assistant', '/profile', '_top']);
  assert.ok(p.classes.has('loggia-panne'), 'le squelette reste dessous');
  assert.ok(!p.noeudDe('code'), 'une adresse de fichier n’aide personne');
  await p.avancer(3000);
  assert.ok(p.dit().includes('Nouvel essai dans 5 s.'), p.dit());
  // Hors du panneau, ni Home Assistant à accuser, ni sortie à proposer.
  const seul = page({ dansHa: false });
  seul.panne(MANQUE);
  assert.ok(seul.dit().includes('Un fichier n’est pas arrivé. Nouvel essai'), seul.dit());
  assert.equal(seul.noeudDe('a'), undefined);
});

test('U1 — elle ne repart que si le serveur sert la page ET ses fichiers', async () => {
  let etat = 'muet';
  const p = page({ servi: (u) => (etat === 'muet' ? null : u.endsWith('.js') ? { ok: etat === 'pret' } : PAGE_SERVIE) });
  p.panne(MANQUE);
  await p.avancer(8100);
  assert.equal(p.recharges(), 0, 'recharger maintenant laisserait la page d’erreur du navigateur');
  assert.ok(p.dit().includes('Nouvel essai dans'), p.dit());
  etat = 'page';
  await p.avancer(9000);
  assert.equal(p.recharges(), 0, 'la page est là, pas son fichier');
  assert.ok(p.demandes.includes('HEAD http://ha.test/loggia/assets/boot-1.js') && p.demandes.includes('HEAD http://ha.test/loggia/assets/index-1.js'), p.demandes.join('\n'));
  etat = 'pret';
  // Le bouton n'attend pas le décompte.
  p.noeudDe('button').onclick();
  assert.ok(p.dit().includes('Nouvel essai…'), p.dit());
  await souffler();
  assert.equal(p.recharges(), 1);
});

test('U1 — déjà rechargée et encore en panne : elle espace ses essais', () => {
  const p = page({ navigation: 'reload' });
  p.panne(MANQUE);
  assert.ok(p.dit().includes('Nouvel essai dans 30 s.'), p.dit());
});

test('U1 — Loggia arrêtée sur une erreur : elle le dit, avec le détail, et ne tourne pas en rond', async () => {
  const p = page();
  p.panne(new Error('x is not a function'));
  assert.ok(p.dit().includes('Une erreur l’empêche de s’ouvrir.') && !p.dit().includes('Nouvel essai'), p.dit());
  assert.equal(p.noeudDe('code').textContent, 'x is not a function');
  await p.avancer(60000);
  assert.equal(p.demandes.length, 0);
});

test('U1 — rien au bout de douze secondes : « plus de temps que prévu », et l’écran s’efface dès que Loggia arrive', async () => {
  const p = page();
  await p.avancer(11900);
  assert.equal(p.boite(), null);
  await p.avancer(200);
  assert.equal(p.noeudDe('h1').textContent, 'Loggia met plus de temps que prévu');
  p.dessiner();
  assert.equal(p.boite(), null);
  assert.ok(!p.classes.has('loggia-panne'));
  // Arrivée à temps : jamais rien.
  const vite = page();
  vite.dessiner();
  await vite.avancer(20000);
  assert.equal(vite.boite(), null);
  // Une panne déjà dite ne se transforme pas en « lent ».
  const casse = page();
  casse.panne(new Error('non'));
  await casse.avancer(13000);
  assert.equal(casse.noeudDe('h1').textContent, 'Loggia n’a pas pu démarrer');
});

test('U1 — le fichier d’amorce lui-même manque : la page l’entend, en capture ; une image manquée ne dit rien', () => {
  const p = page();
  assert.equal(p.ecoutes.error.capture, true);
  p.ecoutes.error.f({ target: { tagName: 'IMG' } });
  p.ecoutes.error.f({ target: { tagName: 'SCRIPT', type: 'text/javascript' } });
  assert.equal(p.boite(), null);
  p.ecoutes.error.f({ target: { tagName: 'SCRIPT', type: 'module' } });
  assert.equal(p.noeudDe('h1').textContent, 'Loggia n’a pas pu démarrer');
});

test('U1 — l’amorce lui envoie son échec, et l’écran précède tout fichier de Loggia', () => {
  assert.match(lire('src/main.jsx'), /console\.error\('Loggia : démarrage impossible', e\);\s*if \(typeof window\.__loggiaPanne === 'function'\) window\.__loggiaPanne\(e\);/);
  assert.ok(HTML.indexOf('__loggiaPanne') < HTML.indexOf('<link rel="stylesheet"'), 'une feuille lente retiendrait le script');
  assert.ok(HTML.indexOf('__loggiaPanne') < HTML.indexOf('type="module"'));
});

// ── U6 ──────────────────────────────────────────────────────────────────────

test('U6 — un import qui a échoué pour de bon porte sa marque', async () => {
  const { creerRecharge } = await import('../src/recharge.js');
  // La page a déjà été rechargée à l'instant : l'échec est définitif, il remonte.
  const memoire = new Map([['loggia_recharge_module', String(Date.now())]]);
  const r = creerRecharge({ stockage: () => ({ getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v), removeItem: (k) => memoire.delete(k) }),
    maintenant: () => Date.now(), recharger: () => {}, enLigne: () => true, pageServie: () => Promise.resolve(true), attendre: () => Promise.resolve() });
  const e = new TypeError('Failed to fetch dynamically imported module: x');
  await assert.rejects(r.charger(() => Promise.reject(e)), (x) => x === e && x.fichierManquant === true);
  // Une erreur figée remonte quand même, telle quelle.
  const figee = Object.freeze(new TypeError('Failed'));
  await assert.rejects(r.charger(() => Promise.reject(figee)), (x) => x === figee);
});

test('U6 — un fichier manque : un seul bouton, « Recharger », et une phrase qui le dit', async () => {
  // ui.jsx attend la première image peinte dès son chargement.
  globalThis.requestAnimationFrame ??= (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
  const { register } = await import('node:module');
  register('./jsx-hooks.mjs', import.meta.url);
  const { texteDe, parcourir } = await import('./crochets.mjs');
  const { Barriere } = await import('../src/ui.jsx');
  const ecran = (err) => {
    const b = new Barriere({ children: null });
    b.state = { ...b.state, ...Barriere.getDerivedStateFromError(err) };
    const arbre = b.render(), boutons = [];
    parcourir(arbre, n => { if (n.type === 'button') boutons.push(texteDe(n)); });
    return { boutons, texte: texteDe(arbre) };
  };
  const manque = ecran(Object.assign(new TypeError('Failed to fetch dynamically imported module'), { fichierManquant: true }));
  assert.deepEqual(manque.boutons, ['Recharger']);
  assert.ok(manque.texte.includes('Un fichier de Loggia n’est pas arrivé. Rechargez la page pour le reprendre.') && !manque.texte.includes('dynamically'), manque.texte);
  const autre = ecran(new Error('boum'));
  assert.deepEqual(autre.boutons, ['Réessayer', 'Recharger']);
  assert.ok(autre.texte.includes('boum'));
});
