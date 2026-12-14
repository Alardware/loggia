// ─────────────────────────────────────────────────────────────────────────────
// Les listes de tâches et de courses (lot A, ADR 0401) : lecture vivante, quantité
// et note, corriger ou supprimer un article, vider les achetés, remettre à faire,
// toute liste de courses reconnue à sa plateforme, et le filtre par liste.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, horlogeFausse } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const { setLoggiaState } = await import('../src/state.js');
const { listesTodo, lireTodo, rangerTodos, estCourses, deLaListe, peutDecrire } = await import('../src/todos.js');
const L = await import('../src/lecturetodo.js');
const A = await import('../src/articletodo.jsx');
const C = await import('../src/courses.jsx');
const R = await import('../src/rappelsrail.jsx');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const AUJ = new Date(2026, 10, 1, 14, 0, 0);
function avecIndex(plateformes, f) {
  const meta = new Map(Object.entries(plateformes).map(([id, platform]) => [id, { platform }]));
  setLoggiaState({ index: { entityMeta: meta } });
  try { return f(); } finally { setLoggiaState({ index: null }); }
}
const ACHATS = 'todo.achats';
const MAISON = 'todo.maison';
const TRAVAIL = 'todo.travail';
// 1 créer · 2 supprimer · 4 modifier · 8 déplacer · 16 date · 32 heure · 64 description
const ETAT = (n, bits, nom) => ({ state: String(n), attributes: { friendly_name: nom, supported_features: bits } });

// ── Quelles listes sont des listes de courses ───────────────────────────────

test('toute liste de courses se reconnaît à sa plateforme, jamais à son nom', () => {
  for (const plateforme of ['shopping_list', 'bring', 'ourgroceries', 'mealie', 'picnic', 'cookidoo', 'kitchenowl', 'anylist']) {
    avecIndex({ 'todo.x': plateforme }, () => assert.equal(estCourses('todo.x'), true, plateforme));
  }
  for (const plateforme of ['local_todo', 'todoist', 'google_tasks', 'caldav', 'alexa_devices', 'grocy', 'remote_calendar']) {
    avecIndex({ 'todo.x': plateforme }, () => assert.equal(estCourses('todo.x'), false, plateforme + ' reste une liste de rappels'));
  }
  // Le nom ne compte pas : « Courses » sur une liste locale reste une liste de rappels.
  avecIndex({ 'todo.courses': 'local_todo' }, () => assert.equal(estCourses('todo.courses'), false));
  assert.ok(!/ourgroceries|bring|mealie/.test(lire('src/courses.jsx')), 'aucune plateforme nommée dans la carte');
});

test('un article d’une liste Bring! ne tombe plus dans « Plus tard »', () => {
  avecIndex({ [ACHATS]: 'bring', [MAISON]: 'local_todo' }, () => {
    const S = { [ACHATS]: ETAT(1, 1 | 2 | 4 | 64, 'Courses'), [MAISON]: ETAT(1, 1 | 2 | 4, 'Maison') };
    const l = Object.fromEntries(listesTodo(S).map(x => [x.id, x]));
    const r = rangerTodos([lireTodo({ uid: 'a', summary: 'Pommes' }, l[ACHATS], AUJ), lireTodo({ uid: 'm', summary: 'Ranger' }, l[MAISON], AUJ)], AUJ);
    assert.deepEqual(r.plustard.map(t => t.titre), ['Ranger']);
  });
});

// ── La quantité et la note ──────────────────────────────────────────────────

test('la quantité d’un article est lue, et seulement si la liste la publie', () => {
  const t = lireTodo({ uid: 'a', summary: 'Pommes', description: '  1 kg ' }, { id: ACHATS, nom: 'Courses', rgb: '1,2,3' }, AUJ);
  assert.equal(t.description, '1 kg');
  assert.equal(lireTodo({ uid: 'b', summary: 'Pain' }, null, AUJ).description, '');
  assert.equal(peutDecrire(ETAT(1, 1 | 2 | 4, 'x')), false);
  assert.equal(peutDecrire(ETAT(1, 64, 'x')), true);
});

// ── La lecture vivante ──────────────────────────────────────────────────────

const LISTES = [{ id: ACHATS, nom: 'Courses', rgb: '1,2,3' }, { id: MAISON, nom: 'Maison', rgb: '4,5,6' }];
const flux = () => {
  const abonnements = [];
  return {
    abonnements,
    connection: { subscribeMessage: (rappel, msg) => { const a = { rappel, msg, ferme: false }; abonnements.push(a); return Promise.resolve(() => { a.ferme = true; }); } },
    callWS: () => Promise.reject(new Error('pas de service ici')),
  };
};
const laisser = () => new Promise(r => setImmediate(r));

test('on s’abonne au contenu de chaque liste, et un changement poussé se voit aussitôt', async () => {
  const h = flux();
  const recus = [];
  const suivi = L.suivreListes(h, () => LISTES, (t) => recus.push(t));
  await laisser();
  assert.deepEqual(h.abonnements.map(a => a.msg), [{ type: 'todo/item/subscribe', entity_id: ACHATS }, { type: 'todo/item/subscribe', entity_id: MAISON }]);
  h.abonnements[0].rappel({ items: [{ uid: 'a', summary: 'Pommes', status: 'needs_action', description: '1 kg' }] });
  assert.deepEqual(recus.at(-1).map(t => [t.titre, t.description, t.listeId, t.fait]), [['Pommes', '1 kg', ACHATS, false]]);
  // Renommé depuis l'application de la liste : sans que le nombre d'articles ne bouge.
  h.abonnements[0].rappel({ items: [{ uid: 'a', summary: 'Pommes bio', status: 'needs_action', description: '1 kg' }] });
  assert.equal(recus.at(-1)[0].titre, 'Pommes bio');
  suivi.stop();
  assert.ok(h.abonnements.every(a => a.ferme), 'se désabonner à la fermeture');
});

test('une liste qui refuse l’abonnement se relit par le service, terminés compris', async () => {
  const appels = [];
  const h = {
    connection: { subscribeMessage: () => Promise.reject({ code: 'unknown_command' }) },
    callWS: (m) => { appels.push(m); return Promise.resolve({ response: { [m.target.entity_id]: { items: [{ uid: 'z', summary: 'Pain', status: 'completed' }] } } }); },
  };
  const recus = [];
  const suivi = L.suivreListes(h, () => [LISTES[0]], (t) => recus.push(t));
  await laisser(); await laisser();
  // ASSERTION MODIFIÉE (13/12, ADR 0401, M15) : la lecture des fréquences passe aussi par `callWS` — on ne compte que le service.
  const parService = appels.filter(m => m.type === 'call_service');
  assert.deepEqual(parService[0].service_data.status, ['needs_action', 'completed']);
  assert.deepEqual(recus.at(-1).map(t => [t.titre, t.fait]), [['Pain', true]]);
  suivi.stop();
});

test('les articles terminés sont en nombre borné', () => {
  const items = Array.from({ length: 70 }, (_, i) => ({ uid: 'f' + i, status: 'completed' })).concat([{ uid: 'k', status: 'needs_action' }]);
  const gardes = L.garderTermines(items);
  assert.equal(gardes.filter(x => x.status === 'completed').length, L.TERMINES_GARDES);
  assert.ok(gardes.some(x => x.uid === 'k'), 'ce qui reste à faire ne se perd jamais');
  assert.equal(gardes.find(x => x.status === 'completed').uid, 'f30', 'on garde les derniers');
});

test('useTodos se désabonne au démontage, et ne réabonne pas quand un compte bouge', () => {
  const src = lire('src/rappelsrail.jsx');
  assert.match(src, /import\('\.\/lecturetodo\.js'\)/, 'la lecture se charge à la demande');
  assert.match(src, /suivi\.current\.stop\(\)/);
  assert.match(src, /\}, \[pret, ids\]\);/, 'l’abonnement ne dépend que des identifiants');
});

// ── Corriger un article ─────────────────────────────────────────────────────

const tache = (o = {}) => lireTodo({ uid: 'u1', summary: 'Pommes', status: 'needs_action', description: '1 kg', due: '2026-11-03', ...o }, { id: MAISON, nom: 'Maison', rgb: '1,2,3' }, AUJ);
const TOUT = ETAT(1, 1 | 2 | 4 | 16 | 32 | 64, 'Liste');

test('ne part que ce qui a changé', () => {
  const t = tache();
  const meme = { titre: 'Pommes', description: '1 kg', jour: '2026-11-03', heure: '' };
  assert.equal(A.donneesMiseAJour(t, TOUT, meme), null, 'rien à envoyer');
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { ...meme, titre: ' Pommes bio ' }), { entity_id: MAISON, item: 'u1', rename: 'Pommes bio' });
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { ...meme, description: '2 kg' }), { entity_id: MAISON, item: 'u1', description: '2 kg' });
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { ...meme, description: '' }), { entity_id: MAISON, item: 'u1', description: null }, 'vider une note, c’est la poser à vide');
});

test('la date et l’heure suivent les deux bits de la liste', () => {
  const t = tache();
  const v = { titre: 'Pommes', description: '1 kg', jour: '2026-11-05', heure: '' };
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, v), { entity_id: MAISON, item: 'u1', due_date: '2026-11-05' });
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { ...v, heure: '18:30' }), { entity_id: MAISON, item: 'u1', due_datetime: '2026-11-05 18:30:00' });
  // Une liste qui ne date qu'au jour : l'heure ne part pas.
  assert.deepEqual(A.donneesMiseAJour(t, ETAT(1, 4 | 16, 'x'), { ...v, heure: '18:30' }), { entity_id: MAISON, item: 'u1', due_date: '2026-11-05' });
  // Une liste sans date : rien, même si le formulaire en porte une.
  assert.equal(A.donneesMiseAJour(t, ETAT(1, 4, 'x'), v), null);
  // Retirer la date : `null`, sous la clé qu'elle avait.
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { ...v, jour: '' }), { entity_id: MAISON, item: 'u1', due_date: null });
  const avecHeure = tache({ due: '2026-11-03T09:15:00' });
  assert.deepEqual(A.donneesMiseAJour(avecHeure, TOUT, { titre: 'Pommes', description: '1 kg', jour: '', heure: '' }), { entity_id: MAISON, item: 'u1', due_datetime: null });
});

test('une liste en lecture seule ne reçoit rien', () => {
  const lecture = ETAT(1, 0, 'x');
  assert.equal(A.donneesMiseAJour(tache(), lecture, { titre: 'Autre', description: 'x', jour: '', heure: '' }), null);
});

test('sans identifiant, l’article se désigne par son titre', () => {
  const t = tache({ uid: undefined });
  assert.deepEqual(A.donneesMiseAJour(t, TOUT, { titre: 'Poires', description: '1 kg', jour: '2026-11-03', heure: '' }), { entity_id: MAISON, item: 'Pommes', rename: 'Poires' });
});

test('supprimer, vider les achetés et remettre à faire : les trois commandes de Home Assistant', async () => {
  const appels = [];
  const hass = { callService: (d, s, data) => { appels.push([d, s, data]); return Promise.resolve(); } };
  assert.equal(await A.supprimerArticle(hass, tache()), true);
  assert.equal(await A.viderTermines(hass, MAISON), true);
  assert.equal(await A.rouvrirArticle(hass, tache()), true);
  assert.deepEqual(appels, [
    ['todo', 'remove_item', { entity_id: MAISON, item: 'u1' }],
    ['todo', 'remove_completed_items', { entity_id: MAISON }],
    ['todo', 'update_item', { entity_id: MAISON, item: 'u1', status: 'needs_action' }],
  ]);
  const refuse = { callService: () => Promise.reject(new Error('non')) };
  assert.equal(await A.supprimerArticle(refuse, tache()), false, 'un refus se dit, il ne lève pas');
});

test('le panneau n’offre que ce que la liste permet, et « Supprimer » se confirme', () => {
  const montrer = (bits) => monter(A.default, { hass: { states: { [MAISON]: ETAT(1, bits, 'Maison') }, callService: () => Promise.resolve() }, t: tache() });
  const champs = (m) => m.trouver(e => e.type === 'input').map(e => e.props['aria-label']);
  assert.deepEqual(champs(montrer(1 | 2 | 4 | 16 | 32 | 64)), ['Titre', 'Détails', 'Jour', 'Heure (facultative)']);
  assert.deepEqual(champs(montrer(2 | 4)), ['Titre'], 'ni détails ni dates');
  assert.deepEqual(champs(montrer(2)), [], 'supprimer seul : rien à modifier');
  const m = montrer(2 | 4);
  assert.match(m.texte(), /Supprimer/);
  assert.equal(m.trouver(e => e.type === 'button' && /Enregistrer/.test(JSON.stringify(e.props.children || ''))).length, 1);
  assert.equal(montrer(4).texte().includes('Supprimer'), false, 'pas de bouton qui ne peut pas agir');
});

test('Supprimer part au second appui seulement', async () => {
  const appels = [];
  const hass = { states: { [MAISON]: ETAT(1, 2 | 4, 'Maison') }, callService: (d, s, data) => { appels.push([s, data]); return Promise.resolve(); } };
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(A.default, { hass, t: tache(), onChange: () => {}, onClose: () => {} });
    const sup = () => m.trouver(e => e.type === 'button' && /Supprimer/.test(JSON.stringify(e.props.children)))[0];
    m.appuyer(sup());
    assert.deepEqual(appels, [], 'le premier appui arme');
    assert.match(m.texte(), /Supprimer \?/);
    m.appuyer(sup());
    await laisser();
    assert.deepEqual(appels, [['remove_item', { entity_id: MAISON, item: 'u1' }]]);
  } finally { h.restaurer(); }
});

// ── La carte des courses : achetés, vider, remettre à faire ─────────────────

const ETATS = { [ACHATS]: ETAT(2, 1 | 2 | 4 | 64, 'Courses'), [MAISON]: ETAT(1, 1 | 2 | 4, 'Maison') };
const PLATEFORMES = { [ACHATS]: 'bring', [MAISON]: 'local_todo' };
const lesTaches = () => {
  const l = Object.fromEntries(listesTodo(ETATS).map(x => [x.id, x]));
  return [
    lireTodo({ uid: 'a1', summary: 'Pommes', status: 'needs_action', description: '1 kg' }, l[ACHATS], AUJ),
    lireTodo({ uid: 'a2', summary: 'Lait', status: 'completed' }, l[ACHATS], AUJ),
    lireTodo({ uid: 'a3', summary: 'Pain', status: 'completed' }, l[ACHATS], AUJ),
  ];
};
const carte = (extra = {}, etats = ETATS) => avecIndex(PLATEFORMES, () => {
  const liste = listesTodo(etats).find(l => l.id === ACHATS);
  const appels = [];
  const hass = { states: etats, callService: (d, s, data) => { appels.push([s, data]); return Promise.resolve(); } };
  return { appels, m: monter(C.CarteCourses, { hass, liste, taches: lesTaches(), onFait: () => {}, onAjouter: () => Promise.resolve(true), onChange: () => {}, ...extra }) };
});

test('les achetés se montrent repliés, avec leur compte ; la carte compte ce qui reste', () => {
  const { m } = carte();
  assert.match(m.texte(), /1 article à acheter/);
  assert.match(m.texte(), /Achetés · 2/);
  assert.ok(!m.texte().includes('Lait'), 'repliés');
  assert.deepEqual(C.achetesDe(lesTaches(), ACHATS).map(t => t.titre), ['Lait', 'Pain']);
  assert.deepEqual(C.articlesDe(lesTaches(), ACHATS).map(t => t.titre), ['Pommes']);
});

test('dépliés, on remet un article à faire d’un appui sur sa pastille', async () => {
  const { m, appels } = carte();
  m.appuyer(m.trouver(e => e.props && e.props['aria-expanded'] !== undefined && /Achetés/.test(JSON.stringify(e.props.children)))[0]);
  assert.match(m.texte(), /Lait/);
  m.appuyer(m.trouver(e => e.props && e.props['aria-label'] === 'Remettre à faire : Lait')[0]);
  await laisser();
  assert.deepEqual(appels, [['update_item', { entity_id: ACHATS, item: 'a2', status: 'needs_action' }]]);
});

test('« Vider les achetés » se confirme, puis vide la liste', async () => {
  const { m, appels } = carte();
  m.appuyer(m.trouver(e => e.props && e.props['aria-expanded'] !== undefined && /Achetés/.test(JSON.stringify(e.props.children)))[0]);
  const vider = () => m.trouver(e => e.type === 'button' && /Vider les achetés/.test(JSON.stringify(e.props.children)))[0];
  m.appuyer(vider());
  assert.deepEqual(appels, [], 'le premier appui arme');
  m.appuyer(vider());
  await laisser();
  assert.deepEqual(appels, [['remove_completed_items', { entity_id: ACHATS }]]);
});

test('une liste qui ne sait ni modifier ni supprimer : ni pastille de retour, ni « Vider »', () => {
  const lecture = { ...ETATS, [ACHATS]: ETAT(2, 1, 'Courses') };
  const { m } = carte({}, lecture);
  m.appuyer(m.trouver(e => e.props && e.props['aria-expanded'] !== undefined && /Achetés/.test(JSON.stringify(e.props.children)))[0]);
  assert.equal(m.trouver(e => e.props && /Remettre à faire/.test(e.props['aria-label'] || '')).length, 0);
  assert.ok(!m.texte().includes('Vider'));
});

// ── Le filtre par liste ─────────────────────────────────────────────────────

const TRAVAIL_ETATS = { [MAISON]: ETAT(1, 1 | 2 | 4, 'Maison'), [TRAVAIL]: ETAT(1, 1 | 2 | 4, 'Travail') };
/* La carte relit l'heure chaque minute : un minuteur à nous pendant TOUT le test (les effets partent au premier geste), sinon
 * l'intervalle réel tiendrait le processus ouvert. */
const avecRappels = (etats, taches, f) => {
  const h = horlogeFausse(); h.installer();
  try {
    return avecIndex({ [MAISON]: 'local_todo', [TRAVAIL]: 'local_todo' }, () => {
      const m0 = monter(R.CarteRappels, { hass: { states: etats }, taches, onFait: () => {}, onAjouter: () => {}, onChange: () => {} });
      const el = m0.trouver(e => e.type && e.type.name === 'Rappels')[0];
      return f(monter(el.type, el.props, { effets: false }));
    });
  } finally { h.restaurer(); }
};
const duJour = (S) => {
  const l = Object.fromEntries(listesTodo(S).map(x => [x.id, x]));
  const auj = new Date();
  const jour = auj.getFullYear() + '-' + String(auj.getMonth() + 1).padStart(2, '0') + '-' + String(auj.getDate()).padStart(2, '0');
  return [
    lireTodo({ uid: '1', summary: 'Tâche maison', status: 'needs_action', due: jour }, l[MAISON], auj),
    lireTodo({ uid: '2', summary: 'Tâche travail', status: 'needs_action', due: jour }, l[TRAVAIL], auj),
  ];
};

// Les puces vivent dans `pucesliste.jsx`, chargé à la demande : la carte porte l'élément et ses propriétés.
const rangee = (m) => m.trouver(e => e.props && Array.isArray(e.props.rangs) && 'onChoisir' in e.props)[0];

test('le filtre ne se montre qu’avec deux listes ou plus, en une rangée de puces', () => {
  avecRappels(TRAVAIL_ETATS, duJour(TRAVAIL_ETATS), (deux) => {
    const r = rangee(deux);
    assert.ok(r, 'la rangée de puces');
    assert.deepEqual(r.props.rangs.map(l => l.id), [MAISON, TRAVAIL]);
    assert.equal(r.props.filtre, '', 'Toutes d’abord');
  });
  avecRappels({ [MAISON]: ETAT(1, 7, 'Maison') }, duJour(TRAVAIL_ETATS).slice(0, 1), (une) => {
    assert.equal(rangee(une), undefined, 'une seule liste : pas de rangée');
  });
});

const choisir = (m, id) => m.appuyer({ props: { onClick: () => rangee(m).props.onChoisir(id) } });

test('choisir une liste ne montre que ses tâches ; « Toutes » les rend toutes', () => {
  avecRappels(TRAVAIL_ETATS, duJour(TRAVAIL_ETATS), (m) => {
    // Les lignes sont des composants enfants : on lit leurs props.
    const titres = () => m.trouver(e => e.type && e.type.name === 'LigneRappel').map(e => e.props.t.titre);
    assert.deepEqual(titres(), ['Tâche maison', 'Tâche travail']);
    choisir(m, TRAVAIL);
    assert.deepEqual(titres(), ['Tâche travail']);
    assert.match(m.texte(), /1 à faire aujourd’hui/, 'le compte suit le filtre');
    assert.equal(rangee(m).props.filtre, TRAVAIL);
    choisir(m, '');
    assert.deepEqual(titres(), ['Tâche maison', 'Tâche travail']);
    m.demonter();
  });
});

test('le filtre pur : une liste inconnue ne vide rien côté appelant', () => {
  const t = duJour(TRAVAIL_ETATS);
  assert.equal(deLaListe(t, '').length, 2);
  assert.deepEqual(deLaListe(t, TRAVAIL).map(x => x.titre), ['Tâche travail']);
  assert.ok(lire('src/rappelsrail.jsx').includes("rangs.some(l => l.id === choix) ? choix : ''"), 'une liste disparue retombe sur « Toutes »');
});

test('le choix se retient par profil, ouvert à tout compte', () => {
  assert.ok(lire('src/state.js').includes("  'loggia_rappelfiltre',\n"), 'dans PAR_PROFIL');
  assert.ok(lire('custom_components/loggia/store.py').includes('        "loggia_rappelfiltre",\n'), 'dans AGENCEMENT : un filtre d’affichage');
  assert.ok(lire('src/rappelsrail.jsx').includes("cfgSet({ loggia_rappelfiltre: id || null })"));
});

test('la puce choisie est bleu plein, et la rangée reste sur une ligne', () => {
  const src = lire('src/pucesliste.jsx');
  assert.ok(src.includes("background: on ? 'var(--o-accent-fond)' : 'transparent', color: on ? '#fff' : 'var(--o-text1)'"));
  assert.ok(src.includes("display: 'flex', gap: 6, overflowX: 'auto'"), 'une ligne qui défile, jamais deux colonnes forcées');
  assert.ok(src.includes("whiteSpace: 'nowrap'"));
});

// ── Quantité : la pastille et la ligne ──────────────────────────────────────

test('une quantité courte est une pastille à droite, une note longue passe sous le titre', () => {
  const tl = (description) => ({ ...lesTaches()[0], description, categorie: '' });
  const court = monter(R.LigneRappel, { t: tl('2 kg'), onFait: () => {}, cochable: true });
  assert.ok(court.texte().includes('2 kg'));
  assert.equal(court.trouver(e => e.props && e.props.style && e.props.style.borderRadius === 999).length, 1, 'une pastille');
  const longue = monter(R.LigneRappel, { t: tl('Plutôt la marque habituelle'), onFait: () => {}, cochable: true });
  assert.equal(longue.trouver(e => e.props && e.props.style && e.props.style.borderRadius === 999).length, 0, 'pas de pastille');
  assert.ok(longue.texte().includes('Plutôt la marque habituelle'));
  assert.equal(monter(R.LigneRappel, { t: tl(''), onFait: () => {}, cochable: true }).trouver(e => e.props && e.props.style && e.props.style.borderRadius === 999).length, 0);
});

test('le texte d’une ligne ouvre la feuille, seulement quand l’écran la propose', () => {
  const t = { ...lesTaches()[0], categorie: '' };
  const ouverts = [];
  const avec = monter(R.LigneRappel, { t, onFait: () => {}, cochable: true, onOuvrir: (x) => ouverts.push(x.titre) });
  const zone = avec.trouver(e => e.type && e.type.name === 'ZoneTexte' && e.props.label === 'Modifier : Pommes')[0];
  zone.props.onClick();
  assert.deepEqual(ouverts, ['Pommes']);
  assert.ok(!monter(R.LigneRappel, { t, onFait: () => {}, cochable: true }).trouver(e => e.type && e.type.name === 'ZoneTexte')[0].props.onClick, 'sans onOuvrir : un simple bloc');
});
