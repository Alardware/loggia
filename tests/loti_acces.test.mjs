/* Lot I (ADR 0411) : l'accès à Home Assistant, pour l'administrateur — S7 (la page, la révocation) et S8 (la ligne ambre).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - S8 : « n administrateurs sans double authentification » et « n jetons inutilisés depuis 90 jours » — les comptes qui ne sont
 *    pas administrateurs, les comptes désactivés et une double authentification INCONNUE ne comptent pas ; rien quand tout va bien ;
 *  - la page : chargée à la demande (jamais au démarrage), lue UNE fois à son ouverture, rien d'affiché pour un compte ordinaire,
 *    aucun jeton ni identifiant de jeton dans ce qu'elle touche ;
 *  - la révocation : deux gestes qui NOMMENT le jeton et son compte, jamais sur le jeton de la connexion en cours, un refus du
 *    serveur se dit dans les mots de l'écran, un jeton disparu relit la liste, l'armement se défait seul ;
 *  - la démo porte la page, et refuse un compte ordinaire comme le serveur ;
 *  - les sept catalogues, aucune couleur en dur, aucun <select>, pas de rail. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { monter, horlogeFausse, parcourir, texteDe } = await import('./crochets.mjs');
const AH = await import('../src/accesha.js');
const { default: AccesHa } = await import('../src/accesha.jsx');
const { accesDemoRepondre } = await import('../src/demo.js');

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));

const MAINTENANT = Date.UTC(2026, 11, 14, 12, 0) / 1000;
const JOUR = 86400;

const compte = (nom, role, o = {}) => ({ nom, role, actif: true, local: false, mfa: null, sessions: 1, derniere: MAINTENANT - 60, moi: false, ...o });
const jeton = (ref, client, compteNom, role, o = {}) => ({ ref, client, compte: compteNom, role, cree: MAINTENANT - 100 * JOUR, dernier: MAINTENANT - 3600, adresse: null, inutilise: false, en_cours: false, ...o });
const etatType = () => ({
  admin: true, maintenant: MAINTENANT, inutilise_jours: 90,
  comptes: [compte('Alex', 'owner', { mfa: true, moi: true }), compte('Camille', 'admin', { mfa: false }), compte('Léa', 'user', { mfa: false, local: true }), compte('Sam', 'lecture', { actif: false, derniere: null })],
  jetons: [
    jeton('a'.repeat(24), 'Script d’export', 'Alex', 'owner', { inutilise: true, dernier: MAINTENANT - 200 * JOUR }),
    jeton('b'.repeat(24), 'Ardoise du salon', 'Léa', 'user', { inutilise: true, dernier: null }),
    jeton('c'.repeat(24), 'Tablette du couloir', 'Alex', 'owner', { en_cours: true, adresse: '192.0.2.20' }),
  ],
  refus: { jours: 7, depuis: MAINTENANT - 3 * JOUR, total: 4, internet: 3, adresses: [
    { adresse: '8.8.4.4', n: 3, dernier: MAINTENANT - 7200, internet: true, banni: true },
    { adresse: '192.0.2.88', n: 1, dernier: MAINTENANT - 3 * JOUR, internet: false, banni: false }] },
});

/* ════════════ S8 — LA LIGNE AMBRE ════════════ */

test('S8 — un administrateur actif sans double authentification se compte ; un jeton inutilisé d’administrateur aussi', () => {
  const r = AH.resumeAcces(etatType());
  assert.equal(r.sans2fa, 1, 'Camille seule : Léa n’est pas administratrice, Alex a la sienne');
  assert.equal(r.inutilises, 1, 'le script d’Alex ; l’ardoise de Léa (compte ordinaire) est exclue');
  assert.equal(r.jours, 90);
});

test('S8 — un compte désactivé, un compte ordinaire et une double authentification INCONNUE ne comptent pas', () => {
  const e = etatType();
  e.comptes = [compte('A', 'admin', { mfa: null }), compte('B', 'admin', { mfa: false, actif: false }), compte('C', 'user', { mfa: false }), compte('D', 'lecture', { mfa: false }), compte('E', 'owner', { mfa: true })];
  assert.equal(AH.resumeAcces(e).sans2fa, 0);
  e.comptes.push(compte('F', 'owner', { mfa: false }));
  assert.equal(AH.resumeAcces(e).sans2fa, 1, 'le propriétaire compte comme un administrateur');
});

test('S8 — les mots : singulier, pluriel, le nombre de jours que le serveur annonce, rien quand tout va bien', () => {
  assert.deepEqual(AH.lignesAcces(etatType()).map(l => l.texte), ['1 administrateur sans double authentification', '1 jeton inutilisé depuis 90 jours']);
  const e = etatType();
  e.comptes.push(compte('Z', 'admin', { mfa: false }));
  e.jetons.push(jeton('d'.repeat(24), 'x', 'Alex', 'owner', { inutilise: true }));
  e.inutilise_jours = 60;
  assert.deepEqual(AH.lignesAcces(e).map(l => l.texte), ['2 administrateurs sans double authentification', '2 jetons inutilisés depuis 60 jours']);
  e.comptes = e.comptes.map(c => ({ ...c, mfa: true }));
  e.jetons = e.jetons.map(j => ({ ...j, inutilise: false }));
  assert.deepEqual(AH.lignesAcces(e), []);
});

test('S8 — une réponse vide, abîmée ou absente ne dit rien et ne plante pas', () => {
  for (const rien of [null, undefined, 3, 'x', {}, { comptes: 'non', jetons: {} }, { comptes: [null, 3], jetons: [null] }, { admin: false, comptes: [], jetons: [], refus: null }]) {
    assert.deepEqual(AH.lignesAcces(rien), [], JSON.stringify(rien));
  }
  assert.equal(AH.resumeAcces({ inutilise_jours: -3 }).jours, 90, 'un nombre de jours absurde retombe sur 90');
});

test('S8 — la ligne ne compte PAS dans « n points à regarder » : elle ne se lit que dans la page', () => {
  const sys = lire('src/views/systeme.jsx') + lire('src/santesysteme.js') + lire('src/systemecalc.js') + lire('src/attention.js');
  assert.ok(!/accesha/.test(lire('src/santesysteme.js') + lire('src/systemecalc.js') + lire('src/attention.js')), 'ni les points de santé, ni le rail, ni les points d’attention ne lisent cette page');
  assert.ok(/import\('\.\.\/accesha\.jsx'\)/.test(sys), 'la vue Système la charge à la demande');
});

/* ════════════ LES MOTS ════════════ */

test('un rôle se dit en mots ; un rôle inconnu se lit « Utilisateur »', () => {
  assert.deepEqual(['owner', 'admin', 'user', 'lecture', 'inconnu', null].map(AH.libelleRole), ['Propriétaire', 'Administrateur', 'Utilisateur', 'Lecture seule', 'Utilisateur', 'Utilisateur']);
});

test('un refus de révocation se dit dans les mots de l’écran, sans jamais nommer ce que le serveur ne nomme pas', () => {
  const codes = ['jeton_en_cours', 'connexion_inconnue', 'not_found', 'unauthorized', 'revocation_impossible', undefined, 'autre'];
  const textes = codes.map(AH.messageRevocation);
  assert.equal(new Set(textes.slice(0, 4)).size, 4, 'quatre causes, quatre phrases');
  assert.equal(textes[4], textes[5]);
  assert.equal(textes[5], textes[6], 'tout autre code retombe sur le même mot');
  assert.match(textes[0], /connexion/);
  assert.match(textes[2], /n’existe plus/);
});

test('les refus sont comptés « depuis » seulement quand le suivi est plus récent que la fenêtre', () => {
  assert.equal(AH.suiviDepuis({ depuis: MAINTENANT - 3 * JOUR, jours: 7 }, MAINTENANT), MAINTENANT - 3 * JOUR);
  assert.equal(AH.suiviDepuis({ depuis: MAINTENANT - 7 * JOUR - 1, jours: 7 }, MAINTENANT), null);
  for (const rien of [null, {}, { depuis: 'hier' }, { depuis: NaN }]) assert.equal(AH.suiviDepuis(rien, MAINTENANT), null);
  assert.equal(AH.suiviDepuis({ depuis: MAINTENANT - JOUR }, MAINTENANT), MAINTENANT - JOUR, 'sans `jours`, la fenêtre est de sept');
});

/* ════════════ LA PAGE ════════════ */

const hassAvec = (reponses, appels) => ({
  user: { is_admin: true },
  callWS: (msg) => { appels.push(msg); const r = reponses(msg); return r instanceof Error ? Promise.reject(r) : Promise.resolve(r); },
});
/* Les lignes de la page sont des composants sans état : le banc ne les rend pas, on les DÉVELOPPE en les appelant. */
const developper = (n) => {
  if (n == null || typeof n !== 'object') return n;
  if (Array.isArray(n)) return n.map(developper);
  if (typeof n.type === 'function') return developper(n.type(n.props));
  return n.props && n.props.children !== undefined ? { ...n, props: { ...n.props, children: developper(n.props.children) } } : n;
};
const vue = (m) => developper(m.arbre);
const texte = (m) => texteDe(vue(m));
const boutons = (m) => { const out = []; parcourir(vue(m), (e) => { if (e.type === 'button') out.push(e); }); return out; };
const bouton = (m, attr) => boutons(m).filter(e => e.props[attr] !== undefined);

test('la page lit UNE fois à son ouverture, et rien d’autre avant un geste', async () => {
  const appels = [];
  const m = monter(AccesHa, { hass: hassAvec(() => etatType(), appels) });
  assert.match(texte(m), /Chargement/);
  await tick(); m.rendre();
  assert.deepEqual(appels, [{ type: 'loggia/acces/etat' }]);
  const t = texte(m);
  for (const mot of ['Alex', 'Camille', 'Léa', 'Sam', 'Propriétaire', 'Lecture seule', 'Désactivé', 'Connexion locale seulement', 'Script d’export', 'Tablette du couloir', 'Connexion en cours', '8.8.4.4', 'Internet', 'Adresse bloquée', 'Réseau local', '3 essais', 'Comptés depuis']) {
    assert.ok(t.includes(mot), 'manque : ' + mot);
  }
  assert.match(t, /1 administrateur sans double authentification/);
  assert.match(t, /1 jeton inutilisé depuis 90 jours/);
  assert.match(t, /4 essais refusés en 7 jours · dont 3 venant d’Internet/);
});

test('un suivi plus ancien que la fenêtre ne dit pas « comptés depuis » : « aucun refus » est alors vrai', async () => {
  const e = etatType(); e.refus.depuis = MAINTENANT - 30 * JOUR;
  const m = monter(AccesHa, { hass: hassAvec(() => e, []) });
  await tick(); m.rendre();
  assert.ok(!/Comptés depuis/.test(texte(m)));
});

test('un compte ordinaire ne voit rien : la réponse vide du serveur ne dessine aucune page', async () => {
  const appels = [];
  const m = monter(AccesHa, { hass: hassAvec(() => ({ admin: false, comptes: [], jetons: [], refus: null }), appels) });
  await tick(); m.rendre();
  assert.equal(m.arbre, null);
});

test('une lecture qui échoue se dit, et « Réessayer » relit', async () => {
  const appels = [];
  let panne = true;
  const m = monter(AccesHa, { hass: hassAvec(() => (panne ? new Error('coupure') : etatType()), appels) });
  await tick(); m.rendre();
  assert.match(texte(m), /Lecture impossible pour le moment\./);
  panne = false;
  m.appuyer(boutons(m)[0]);
  await tick(); m.rendre();
  assert.match(texte(m), /Camille/);
  assert.equal(appels.length, 2);
});

test('rien de ce qui sort du serveur n’est un jeton : la page ne tient que des références opaques, et n’écrit nulle part', () => {
  const src = lire('src/accesha.jsx');
  assert.ok(!/localStorage|sessionStorage|cfgSet|saveCfg|setItem/.test(src), 'la page ne garde rien sur l’appareil');
  assert.ok(!/\.token\b|jwt|refresh_token|access_token/.test(src), 'aucun jeton, aucun identifiant de jeton');
  const appelsWS = [...src.matchAll(/type: '([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(appelsWS.sort(), ['loggia/acces/etat', 'loggia/acces/revoquer']);
  assert.ok(/jeton: j\.ref\b/.test(src), 'la révocation n’envoie que la référence');
});

/* ════════════ LA RÉVOCATION ════════════ */

const revoquer = (m) => bouton(m, 'data-acces-revoquer');

test('révoquer : deux gestes, le premier nomme le jeton ET son compte, rien ne part avant le second', async () => {
  const appels = [];
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(AccesHa, { hass: hassAvec((msg) => (msg.type === 'loggia/acces/etat' ? etatType() : { revoque: true }), appels) });
    await tick(); m.rendre();
    const premier = revoquer(m)[0];
    assert.equal(premier.props['data-acces-revoquer'], 'a'.repeat(24));
    m.appuyer(premier);
    assert.equal(appels.filter(a => a.type === 'loggia/acces/revoquer').length, 0, 'le premier geste arme seulement');
    assert.match(texte(m), /Le jeton « Script d’export » du compte « Alex » perdra son accès à Home Assistant/);
    assert.match(texte(m), /Révoquer \?/, 'le second geste garde son verbe (règle 52)');
    m.appuyer(revoquer(m)[0]);
    assert.deepEqual(appels.filter(a => a.type === 'loggia/acces/revoquer'), [{ type: 'loggia/acces/revoquer', jeton: 'a'.repeat(24) }]);
    await tick(); await tick(); m.rendre();
    assert.match(texte(m), /Jeton révoqué\./);
    assert.equal(appels.filter(a => a.type === 'loggia/acces/etat').length, 2, 'la liste est relue après la révocation');
  } finally { h.restaurer(); }
});

test('révoquer : l’armement se défait seul au bout de quatre secondes, et « Annuler » le défait aussitôt', async () => {
  const appels = [];
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(AccesHa, { hass: hassAvec(() => etatType(), appels) });
    await tick(); m.rendre();
    m.appuyer(revoquer(m)[0]);
    assert.match(texte(m), /perdra son accès/);
    h.avancer(4001); m.rendre();
    assert.ok(!/perdra son accès/.test(texte(m)), 'désarmé seul');
    m.appuyer(revoquer(m)[0]);
    const annuler = boutons(m).find(b => /Annuler/.test(texteDe(b)));
    assert.ok(annuler, 'un bouton « Annuler » paraît avec la question');
    m.appuyer(annuler);
    assert.ok(!/perdra son accès/.test(texte(m)));
    assert.equal(appels.filter(a => a.type === 'loggia/acces/revoquer').length, 0);
  } finally { h.restaurer(); }
});

test('révoquer : le jeton de la connexion en cours n’a PAS de bouton', async () => {
  const m = monter(AccesHa, { hass: hassAvec(() => etatType(), []) });
  await tick(); m.rendre();
  const refs = revoquer(m).map(b => b.props['data-acces-revoquer']);
  assert.deepEqual(refs, ['a'.repeat(24), 'b'.repeat(24)], 'la tablette du couloir (en cours) n’en porte pas');
});

test('révoquer : un refus du serveur se dit dans les mots de l’écran ; un jeton disparu relit la liste', async () => {
  for (const [code, motif, relit] of [['jeton_en_cours', /jeton de cette connexion/, false], ['connexion_inconnue', /ne dit pas quel jeton/, false], ['not_found', /n’existe plus/, true], ['revocation_impossible', /n’a pas révoqué/, false]]) {
    const appels = [];
    const h = horlogeFausse(); h.installer();
    try {
      const m = monter(AccesHa, { hass: hassAvec((msg) => (msg.type === 'loggia/acces/etat' ? etatType() : Object.assign(new Error('x'), { code })), appels) });
      await tick(); m.rendre();
      m.appuyer(revoquer(m)[0]); m.appuyer(revoquer(m)[0]);
      await tick(); await tick(); m.rendre();
      assert.match(texte(m), motif, code);
      assert.ok(!/Jeton révoqué/.test(texte(m)), code + ' : un échec ne se dit pas réussi');
      assert.equal(appels.filter(a => a.type === 'loggia/acces/etat').length, relit ? 2 : 1, code);
    } finally { h.restaurer(); }
  }
});

test('révoquer : un seul geste à la fois — pendant l’appel, le bouton se grise', async () => {
  let rendre = null;
  const hass = { user: { is_admin: true }, callWS: (msg) => (msg.type === 'loggia/acces/etat' ? Promise.resolve(etatType()) : new Promise((ok) => { rendre = ok; })) };
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(AccesHa, { hass });
    await tick(); m.rendre();
    m.appuyer(revoquer(m)[0]); m.appuyer(revoquer(m)[0]);
    assert.equal(revoquer(m)[0].props.disabled, true);
    rendre({ revoque: true });
    await tick(); await tick();
  } finally { h.restaurer(); }
});

/* ════════════ OÙ LA PAGE S'AFFICHE, ET CE QU'ELLE COÛTE ════════════ */

test('la vue Système la montre à l’administrateur seulement, fermée, chargée au clic', () => {
  const src = lire('src/views/systeme.jsx');
  assert.ok(/\{admin && <PanneauAcces hass=\{hass\} \/>\}/.test(src), 'un compte ordinaire n’a pas ce panneau');
  assert.ok(/const AccesHa = lazyRecharge\(\(\) => import\('\.\.\/accesha\.jsx'\)\)/.test(src));
  assert.ok(/\{ouvert && <Suspense/.test(src), 'fermée, rien ne se charge ni ne se lit');
  assert.ok(!/import \{[^}]*\} from '\.\.\/accesha\.jsx'|import AccesHa from/.test(src), 'jamais d’import statique du contenu');
});

test('rien dans le démarrage n’importe la page : un seul importeur, dynamique', () => {
  const lister = (dir, sortie = []) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) lister(p, sortie); else if (/\.(js|jsx)$/.test(n)) sortie.push(p); } return sortie; };
  const importeurs = lister(join(RACINE, 'src')).filter(p => /(?:import\(|from )\s*'[^']*accesha\.jsx'/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(importeurs.map(p => p.slice(RACINE.length).replace(/\\/g, '/')), ['src/views/systeme.jsx']);
});

test('la page n’a ni couleur en dur, ni <select>, ni rail, ni point d’attention', () => {
  for (const f of ['src/accesha.jsx', 'src/accesha.js']) {
    const src = lire(f);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(src.replace(/&#\d+;/g, '')), f + ' : une couleur hexadécimale en dur');
    assert.ok(!/\brgba?\(\s*\d/.test(src), f + ' : une couleur rgb en dur');
    assert.ok(!/<select\b/.test(src), f + ' : un <select> natif');
    assert.ok(!/localeCompare/.test(src), f + ' : tri hors `comparerTextes`');
  }
  assert.ok(!/accesha/.test(lire('src/attention.js')), 'rien au rail');
});

/* ════════════ LA DÉMO ════════════ */

test('la démo : un compte ordinaire est refusé comme le serveur, un administrateur lit des comptes et des jetons fictifs', async () => {
  await assert.rejects(accesDemoRepondre({ type: 'loggia/acces/etat' }, false), { code: 'unauthorized' });
  await assert.rejects(accesDemoRepondre({ type: 'loggia/acces/revoquer', jeton: 'x' }, false), { code: 'unauthorized' });
  const e = await accesDemoRepondre({ type: 'loggia/acces/etat' }, true);
  assert.equal(e.admin, true);
  assert.ok(e.comptes.length >= 3 && e.jetons.length >= 3 && e.refus.adresses.length >= 2);
  assert.ok(e.jetons.some(j => j.en_cours) && e.jetons.some(j => j.inutilise), 'la démo montre le jeton en cours et un inutilisé');
  assert.ok(AH.lignesAcces(e).length === 2, 'la ligne ambre a de quoi se montrer');
  assert.ok(e.refus.adresses.some(a => a.internet) && e.refus.adresses.some(a => !a.internet));
  assert.ok(e.jetons.every(j => /^[0-9a-f]{24}$/.test(j.ref) && !('token' in j) && !('id' in j)), 'des références opaques, comme le serveur');
  for (const a of e.refus.adresses.filter(x => x.internet)) assert.match(a.adresse, /^(203\.0\.113|198\.51\.100)\./, 'une adresse de documentation, qui n’existe sur aucun réseau');
});

test('la démo : révoquer retire le jeton ; le jeton en cours et un jeton inconnu se refusent', async () => {
  const avant = await accesDemoRepondre({ type: 'loggia/acces/etat' }, true);
  const encours = avant.jetons.find(j => j.en_cours);
  await assert.rejects(accesDemoRepondre({ type: 'loggia/acces/revoquer', jeton: encours.ref }, true), { code: 'jeton_en_cours' });
  await assert.rejects(accesDemoRepondre({ type: 'loggia/acces/revoquer', jeton: '0'.repeat(24) }, true), { code: 'not_found' });
  const cible = avant.jetons.find(j => !j.en_cours);
  assert.deepEqual(await accesDemoRepondre({ type: 'loggia/acces/revoquer', jeton: cible.ref }, true), { revoque: true });
  const apres = await accesDemoRepondre({ type: 'loggia/acces/etat' }, true);
  assert.equal(apres.jetons.length, avant.jetons.length - 1);
  assert.ok(!apres.jetons.some(j => j.ref === cible.ref));
  await assert.rejects(accesDemoRepondre({ type: 'loggia/acces/revoquer', jeton: cible.ref }, true), { code: 'not_found' }, 'une seconde fois, il n’existe plus');
});

test('la démo répond aux deux commandes, et au compte ordinaire comme `require_admin`', () => {
  const src = lire('src/demo.js');
  assert.ok(/indexOf\('loggia\/acces\/'\) === 0\) return accesDemoRepondre\(msg, !ordinaire\)/.test(src));
});

/* ════════════ LES SEPT LANGUES ════════════ */

const CLES_LOT = ['Accès à Home Assistant', 'Jetons longue durée', 'Connexions refusées', '{n} administrateurs sans double authentification', '{n} jetons inutilisés depuis {j} jours',
  'Le jeton « {client} » du compte « {compte} » perdra son accès à Home Assistant. Tout ce qui l’utilise sera déconnecté.', 'Révoquer', 'Adresse bloquée', '{n} essais refusés en {j} jours'];

test('chaque phrase du lot est traduite dans les six langues ; le polonais accorde ses pluriels', async () => {
  for (const lg of ['en', 'de', 'es', 'it', 'nl', 'pl']) {
    const cat = (await import(pathToFileURL(join(RACINE, 'src', 'langues', lg + '.js')).href)).default;
    for (const cle of CLES_LOT) assert.ok(cat[cle] != null && cat[cle] !== '', lg + ' : ' + cle);
    if (lg === 'pl') {
      for (const cle of ['{n} administrateurs sans double authentification', '{n} jetons inutilisés depuis {j} jours', '{n} essais', '{n} sessions ouvertes', '{n} essais refusés en {j} jours']) {
        assert.ok(cat[cle] && typeof cat[cle] === 'object' && cat[cle].few && cat[cle].many && cat[cle].other, 'pl : formes de ' + cle);
      }
    }
    const marques = [...Object.entries(cat)].filter(([, v]) => typeof v === 'string' && /\{(client|compte|quand|j)\}/.test(v));
    assert.ok(marques.length > 0, lg + ' : les repères {client} {compte} {quand} {j} sont gardés');
  }
});

test('l’allemand, l’espagnol, l’italien et le néerlandais tutoient dans ce lot', async () => {
  const lot = (s) => s.slice(s.indexOf('// Lot I (ADR 0411) — début'), s.indexOf('// Lot I (ADR 0411) — fin'));
  assert.ok(!/\b(Sie|Ihr|Ihre|Ihnen)\b/.test(lot(lire('src/langues/de.js'))), 'de : « Sie »');
  assert.ok(!/\b(usted|ustedes)\b/i.test(lot(lire('src/langues/es.js'))), 'es : « usted »');
  assert.ok(!/\b(Lei|Suo|Sua)\b/.test(lot(lire('src/langues/it.js'))), 'it : « Lei »');
  assert.ok(!/\b(u|uw)\b/.test(lot(lire('src/langues/nl.js'))), 'nl : « u / uw »');
  for (const lg of ['en', 'de', 'es', 'it', 'nl', 'pl']) assert.ok(lot(lire('src/langues/' + lg + '.js')).length > 500, lg + ' : bloc du lot présent');
});
