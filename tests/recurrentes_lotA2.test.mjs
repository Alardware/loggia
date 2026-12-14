// ─────────────────────────────────────────────────────────────────────────────
// Les tâches qui reviennent (lot A2, ADR 0401, M15) : la fréquence se choisit à la création, des idées sont
// proposées sans jamais se créer d'elles-mêmes, « bientôt » vaut 14 jours avant l'échéance, et rien de tout
// cela n'existe sur une liste en lecture seule.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const Rec = await import('../src/recurrentes.js');
const { lireTodo } = await import('../src/todos.js');
const Form = (await import('../src/nouveaurappel.jsx')).default;
const Art = (await import('../src/articletodo.jsx')).default;
const L = await import('../src/lecturetodo.js');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const AUJ = new Date(2026, 11, 13, 10, 0, 0);
const jour = (n) => new Date(2026, 11, 13 + n, 8, 0, 0);
const ETAT = (bits) => ({ state: '1', attributes: { friendly_name: 'Maison', supported_features: bits } });
const TOUT = 1 | 2 | 4 | 16 | 32;
const hassAvec = (bits, appels = []) => ({
  states: { 'todo.maison': ETAT(bits) },
  callWS: (m) => { appels.push(m); return Promise.resolve({ regles: {} }); },
  callService: () => Promise.resolve(),
});

test('la fréquence se dit en toutes lettres', () => {
  assert.equal(Rec.libelleFrequence({ n: 1, unite: 'mois' }), 'Chaque mois');
  assert.equal(Rec.libelleFrequence({ n: 2, unite: 'mois' }), 'Tous les 2 mois');
  assert.equal(Rec.libelleFrequence({ n: 1, unite: 'ans' }), 'Chaque année');
  assert.equal(Rec.libelleFrequence({ n: 3, unite: 'semaines' }), 'Toutes les 3 semaines');
  assert.equal(Rec.libelleFrequence(null), '');
});

test('« bientôt » : de demain à quatorze jours avant l’échéance, ni plus tôt, ni le jour même, ni en retard', () => {
  assert.equal(Rec.estBientot(jour(14), AUJ), true);
  assert.equal(Rec.estBientot(jour(1), AUJ), true);
  assert.equal(Rec.estBientot(jour(15), AUJ), false);
  assert.equal(Rec.estBientot(jour(0), AUJ), false);
  assert.equal(Rec.estBientot(jour(-3), AUJ), false);
  assert.equal(Rec.estBientot(null, AUJ), false);
});

test('les idées sont six, sans appareil nommé, et rien ne se crée de soi-même', () => {
  const i = Rec.idees();
  assert.equal(i.length, 6);
  assert.deepEqual(i.map(x => x.n + x.unite), ['2mois', '6mois', '1mois', '1ans', '1ans', '1mois']);
  const src = lire('src/recurrentes.js') + lire('src/nouveaurappel.jsx');
  assert.ok(!/callWS\([^)]*idees|idees\(\)\.(forEach|map)\([^)]*creerRecurrente/.test(src), 'une idée ne part jamais seule');
});

test('marquerRecurrentes pose la fréquence, « Bientôt », et laisse les autres tâches telles quelles', () => {
  const liste = { id: 'todo.maison', nom: 'Maison', rgb: '1,2,3' };
  const t = (uid, due) => lireTodo({ uid, summary: uid, status: 'needs_action', due }, liste, AUJ);
  const taches = [t('loin', '2027-02-01'), t('proche', '2026-12-20'), t('autre', '2026-12-20')];
  const regles = { 'todo.maison': { loin: { n: 2, unite: 'mois' }, proche: { n: 6, unite: 'mois' } } };
  const out = Rec.marquerRecurrentes(taches, regles, AUJ);
  assert.equal(out[0].categorie, 'Maison · Tous les 2 mois');
  assert.equal(out[0].bientot, false);
  assert.equal(out[1].categorie, 'Maison · Tous les 6 mois · Bientôt');
  assert.equal(out[1].bientot, true);
  assert.equal(out[2], taches[2], 'sans fréquence : la même tâche');
  assert.equal(Rec.marquerRecurrentes(taches, {}, AUJ), taches);
});

test('le serveur muet : aucune fréquence, rien ne casse', async () => {
  assert.deepEqual(await Rec.lireFrequences({ callWS: () => Promise.reject(new Error('inconnu')) }), {});
  assert.deepEqual(await Rec.lireFrequences({ callWS: () => Promise.resolve(undefined) }), {});
  assert.equal(await Rec.creerRecurrente({}, { liste: 'todo.maison', titre: 'x', frequence: { n: 1, unite: 'mois' } }), false);
  assert.equal(await Rec.creerRecurrente({ callWS: () => Promise.reject(new Error('non')) }, { liste: 'todo.maison', titre: 'x', frequence: { n: 1, unite: 'mois' } }), false);
});

test('créer envoie la liste, le titre, la fréquence et le premier jour au serveur', async () => {
  const appels = [];
  const ok = await Rec.creerRecurrente(hassAvec(TOUT, appels), { liste: 'todo.maison', titre: 'Purger', frequence: { n: 1, unite: 'ans' }, jour: '2027-01-05' });
  assert.equal(ok, true);
  assert.deepEqual(appels, [{ type: 'loggia/recurrences/creer', entity_id: 'todo.maison', titre: 'Purger', n: 1, unite: 'ans', premiere: '2027-01-05' }]);
});

test('lecturetodo lit les fréquences et marque les tâches', async () => {
  const items = [{ uid: 'a', summary: 'Détartrer', status: 'needs_action', due: '2026-12-20' }];
  const recus = [];
  const hass = {
    callWS: (m) => (m.type === 'loggia/recurrences/etat' ? Promise.resolve({ regles: { 'todo.maison': { a: { n: 2, unite: 'mois' } } } }) : Promise.resolve({})),
    connection: { subscribeMessage: (cb) => { cb({ items }); return Promise.resolve(() => {}); } },
  };
  const s = L.suivreListes(hass, () => [{ id: 'todo.maison', nom: 'Maison', rgb: '1,2,3' }], (t) => recus.push(t));
  await new Promise(r => setTimeout(r, 20));
  s.stop();
  const derniere = recus[recus.length - 1];
  assert.equal(derniere[0].repete.n, 2);
  assert.match(derniere[0].categorie, /Tous les 2 mois/);
});

// ── Le formulaire ───────────────────────────────────────────────────────────

const sansDescendance = (m, label) => m.trouver(e => e.props && e.props.label === label);

test('le formulaire propose la fréquence et les idées quand la liste sait créer, modifier et dater', () => {
  const m = monter(Form, { hass: hassAvec(TOUT), listes: [{ id: 'todo.maison', nom: 'Maison' }], onAjouter: () => Promise.resolve(true) });
  assert.equal(sansDescendance(m, 'Se répète').length, 1);
  assert.match(m.texte(), /Idées à reprendre/);
  assert.match(m.texte(), /Détartrer la cafetière/);
  m.demonter();
});

test('une liste en lecture seule, ou qui ne date pas, n’a ni fréquence ni idées', () => {
  for (const bits of [0, 1 | 4, 1 | 16, 4 | 16]) {
    const m = monter(Form, { hass: hassAvec(bits), listes: [{ id: 'todo.maison', nom: 'Maison' }], onAjouter: () => Promise.resolve(true) });
    assert.equal(sansDescendance(m, 'Se répète').length, 0, 'bits ' + bits);
    assert.doesNotMatch(m.texte(), /Idées à reprendre/);
    m.demonter();
  }
});

test('une idée remplit le titre et la fréquence sans rien envoyer ; valider crée la tâche qui revient', async () => {
  const appels = [];
  const ajouts = [];
  const m = monter(Form, { hass: hassAvec(TOUT, appels), listes: [{ id: 'todo.maison', nom: 'Maison' }], onAjouter: (...a) => { ajouts.push(a); return Promise.resolve(true); }, onChange: () => {}, onClose: () => {} });
  const idee = m.trouver(e => e.type === 'button' && e.props.children === 'Détartrer la cafetière')[0];
  m.appuyer(idee);
  assert.deepEqual(appels, [], 'une idée ne crée rien');
  assert.equal(sansDescendance(m, 'Se répète')[0].props.value, '2:mois');
  const valider = m.trouver(e => e.type === 'button' && e.props.children === 'Ajouter le rappel')[0];
  m.appuyer(valider);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(appels.length, 1);
  assert.equal(appels[0].type, 'loggia/recurrences/creer');
  assert.equal(appels[0].titre, 'Détartrer la cafetière');
  assert.deepEqual([appels[0].n, appels[0].unite], [2, 'mois']);
  assert.deepEqual(ajouts, [], 'une tâche qui revient ne passe pas par l’ajout ordinaire');
  m.demonter();
});

// ── La feuille d'un article ─────────────────────────────────────────────────

test('« Ne plus répéter » n’existe que pour une tâche qui revient, dans une liste qu’on peut modifier', async () => {
  const appels = [];
  const base = { uid: 'a', titre: 'Détartrer', listeId: 'todo.maison', description: '', echeance: null, avecHeure: false };
  const avec = monter(Art, { hass: hassAvec(TOUT, appels), t: { ...base, repete: { n: 2, unite: 'mois' } }, onClose: () => {}, onChange: () => {} });
  const bouton = avec.trouver(e => e.type === 'button' && e.props.children === 'Ne plus répéter')[0];
  assert.ok(bouton);
  avec.appuyer(bouton);
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(appels, [{ type: 'loggia/recurrences/retirer', entity_id: 'todo.maison', uid: 'a' }]);
  avec.demonter();
  const sans = monter(Art, { hass: hassAvec(TOUT), t: base });
  assert.doesNotMatch(sans.texte(), /Ne plus répéter/);
  sans.demonter();
  const lecture = monter(Art, { hass: hassAvec(0), t: { ...base, repete: { n: 2, unite: 'mois' } } });
  assert.doesNotMatch(lecture.texte(), /Ne plus répéter/);
  lecture.demonter();
});

test('le démarrage ne porte rien de tout cela', () => {
  for (const f of ['src/rappelsrail.jsx', 'src/accueil/dashboard.jsx', 'src/todos.js']) {
    assert.ok(!/recurrentes/.test(lire(f)), f + ' ne charge pas les tâches qui reviennent');
  }
});
