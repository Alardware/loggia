/* Lot J (ADR 0412) : les rappels en retard (K2), la fiche d'une personne (K1, K3), le carnet des remplacements (K18).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - K2 : « depuis hier » / « depuis n jours » à la place de « En retard » ; « En retard » seul quand l'heure du jour est passée sans
 *    que le jour le soit ; aucune case sur une liste en lecture seule ; ni point ni récompense ; les puces de listes (deux listes au
 *    moins, par profil, bleu plein) sont celles du lot A ;
 *  - K18 : « Remplacé » presse le bouton de l'appareil quand il existe, sinon dit de remettre le compteur dans l'application de
 *    l'appareil ; jamais un bouton pressé sans un toucher ; le carnet se lit au serveur ; un plan refusé ne note rien ;
 *  - K1, K3 : la fiche d'une personne — sa présence « depuis », la pile de SON téléphone (la classe `battery` de l'appareil de son
 *    traceur), jamais un point « à regarder » ; ses rappels sur son compte seulement ; l'enfant relié par la `person`, jamais par un
 *    prénom ; une maison d'une seule personne n'a que la présence ;
 *  - la démo porte chaque cas ; les sept catalogues ; aucune couleur en dur, aucun <select>, une seule croix. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { monter, texteDe } = await import('./crochets.mjs');
const { lireTodo, joursDeRetard } = await import('../src/todos.js');
const { LigneRappel } = await import('../src/rappelsrail.jsx');
const { OngletEntretien, useJoursRestants } = await import('../src/fichecommune.jsx');
const R = await import('../src/remplacements.js');
const P = await import('../src/personne.js');
const J = await import('../src/journeepresence.js');
const { default: FichePersonne } = await import('../src/fichepersonne.jsx');
const { setLoggiaState } = await import('../src/state.js');

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));
const MAINTENANT = new Date(2026, 11, 14, 14, 0, 0);
const MAISON = { id: 'todo.maison', nom: 'Maison', rgb: '10,20,30' };
const tache = (due, summary = 'Une tâche') => lireTodo({ uid: summary, summary, due, status: 'needs_action' }, MAISON, MAINTENANT);

/* ════════════ K2 — « depuis hier », « depuis n jours » ════════════ */

test('K2 — les jours de retard : la date seule se compte au jour, l’heure passée la veille vaut un jour, l’heure passée aujourd’hui zéro', () => {
  assert.equal(joursDeRetard(tache('2026-12-11'), MAINTENANT), 3);
  assert.equal(joursDeRetard(tache('2026-12-13T21:00:00'), MAINTENANT), 1);
  assert.equal(joursDeRetard(tache('2026-12-14T09:00:00'), MAINTENANT), 0, 'l’heure est passée, le jour non : « En retard » tout court');
  assert.equal(joursDeRetard(tache('2026-12-14'), MAINTENANT), 0, 'aujourd’hui sans heure : pas en retard du tout');
  assert.equal(joursDeRetard(tache('2026-12-20'), MAINTENANT), 0, 'à venir');
  assert.equal(joursDeRetard(tache(null), MAINTENANT), 0, 'sans date');
});

const ligne = (due, o = {}) => monter(LigneRappel, { t: tache(due), onFait: () => {}, cochable: true, maintenant: MAINTENANT, ...o });

test('K2 — la ligne dit « depuis hier », « depuis 3 jours », ou « En retard » quand seule l’heure est passée', () => {
  assert.match(ligne('2026-12-13T21:00:00').texte(), /depuis hier/);
  assert.match(ligne('2026-12-11').texte(), /depuis 3 jours/);
  const du_jour = ligne('2026-12-14T09:00:00').texte();
  assert.match(du_jour, /En retard/);
  assert.ok(!/depuis/.test(du_jour));
  assert.ok(!/En retard|depuis/.test(ligne('2026-12-20').texte()), 'une tâche à venir ne dit rien de retard');
});

test('K2 — aucun point, aucune récompense : la ligne ne parle que de ce qui est à faire', () => {
  for (const f of ['src/rappelsrail.jsx', 'src/todos.js', 'src/fichepersonne.jsx']) {
    assert.ok(!/récompense|\bpoints? de (vie|rappel)|gagn/i.test(lire(f)), f);
  }
});

test('K2 — les droits d’une liste ne changent pas : la case n’existe que si la liste se coche', () => {
  const boutons = (m) => m.trouver(e => e.type === 'button');
  assert.equal(boutons(ligne('2026-12-11', { cochable: false })).length, 0, 'une liste en lecture seule : aucune case');
  assert.equal(boutons(ligne('2026-12-11', { cochable: true })).length, 1);
  const zone = (m) => m.trouver(e => e.type && e.type.name === 'ZoneTexte')[0].props.onClick;
  assert.equal(zone(ligne('2026-12-11', { cochable: false })), null, 'sans geste d’ouverture, le texte n’est pas un bouton');
  assert.equal(typeof zone(ligne('2026-12-11', { cochable: false, onOuvrir: () => {} })), 'function', 'le geste d’ouverture reste celui de la liste');
});

test('K2 — les puces de listes : deux listes au moins, retenues par profil, la choisie en bleu plein', () => {
  const r = lire('src/rappelsrail.jsx'), puces = lire('src/pucesliste.jsx');
  assert.ok(r.includes('rangs.length > 1') && r.includes("cfgVal('loggia_rappelfiltre', '')") && r.includes('cfgSet({ loggia_rappelfiltre: id || null })'));
  assert.ok(lire('src/state.js').includes('loggia_rappelfiltre'), 'une clé par profil');
  assert.ok(puces.includes("'var(--o-accent-fond)'") && puces.includes("'#fff'"), 'choisi = accent plein + texte blanc');
});

/* ════════════ K18 — le carnet des remplacements ════════════ */

test('K18 — la dernière ligne de chaque pièce, et une date sans l’année quand c’est la nôtre', () => {
  const lignes = [{ t: 300, piece: 'sensor.a', nom: 'A', remise: true }, { t: 200, piece: 'sensor.b', nom: 'B', remise: false }, { t: 100, piece: 'sensor.a', nom: 'A', remise: false }];
  const d = R.derniersRemplacements(lignes);
  assert.deepEqual([d['sensor.a'].t, d['sensor.b'].t], [300, 200], 'la plus récente d’abord : la première rencontrée gagne');
  assert.deepEqual(R.derniersRemplacements(null), {});
  const t = new Date(2026, 2, 14, 12).getTime() / 1000;
  assert.match(R.dateRemplacement(t, new Date(2026, 11, 14)), /14/);
  assert.ok(!/2026/.test(R.dateRemplacement(t, new Date(2026, 11, 14))));
  assert.match(R.dateRemplacement(t, new Date(2027, 0, 5)), /2026/);
  assert.equal(R.dateRemplacement('x'), '');
});

const PIECES = [
  { id: 'sensor.filtre', nom: 'Filtre', pct: 30, niveau: 'bas', reset: 'button.filtre_reset', texte: null },
  { id: 'sensor.brosse', nom: 'Brosse', pct: 60, niveau: 'bon', reset: null, texte: null },
  { id: 'sensor.neuf', nom: 'Pièce neuve', pct: 100, niveau: 'bon', reset: 'button.neuf_reset', texte: null },
];
function hassCarnet(lignes = []) {
  const appels = { ws: [], services: [] };
  const carnet = lignes.slice();
  return {
    appels, states: { 'button.filtre_reset': { state: 'unknown', attributes: {} } }, user: { is_admin: false },
    callWS: (m) => {
      appels.ws.push(m);
      if (m.type === 'loggia/remplacements/noter') carnet.unshift({ t: 1797250000, piece: m.piece, nom: m.nom, remise: m.remise });
      return Promise.resolve({ lignes: carnet.slice() });
    },
    callService: (d, s, data, cible) => { appels.services.push(d + '.' + s + ' ' + ((cible && cible.entity_id) || (data && data.entity_id))); return Promise.resolve(); },
  };
}
const remplace = (m, nom) => m.trouver(e => e.type === 'button' && texteDe(e) === 'Remplacé')[nom];
const bouton = (m, texte) => m.trouver(e => e.type === 'button' && texteDe(e) === texte)[0];
const entretien = async (hass) => { const m = monter(OngletEntretien, { hass, pieces: PIECES }); await tick(); m.rendre(); return m; };

test('K18 — avec un bouton de l’appareil : « Remplacé » demande, « Oui, 100 % » le presse, et le carnet le note remis', async () => {
  const hass = hassCarnet();
  const m = await entretien(hass);
  m.appuyer(remplace(m, 0));
  assert.match(m.texte(), /Remettre Filtre à 100 % \?/);
  assert.deepEqual(hass.appels.services, [], 'la question n’appuie rien');
  m.appuyer(bouton(m, 'Oui, 100 %'));
  await tick(); m.rendre();
  assert.deepEqual(hass.appels.services, ['button.press button.filtre_reset']);
  const noter = hass.appels.ws.filter(x => x.type === 'loggia/remplacements/noter');
  assert.equal(noter.length, 1);
  assert.deepEqual([noter[0].piece, noter[0].nom, noter[0].remise], ['sensor.filtre', 'Filtre', true]);
  assert.match(m.texte(), /Remplacé le/, 'la date repart');
});

test('K18 — sans bouton : on le dit honnêtement, rien n’est pressé, le carnet note que le compteur reste à remettre', async () => {
  const hass = hassCarnet();
  const m = await entretien(hass);
  m.appuyer(remplace(m, 1));
  assert.match(m.texte(), /Noter le remplacement de Brosse \?/);
  assert.match(m.texte(), /Remettez le compteur dans l’application de l’appareil/);
  assert.deepEqual(hass.appels.services, [], 'la question n’appuie rien');
  m.appuyer(bouton(m, 'Noter'));
  await tick(); m.rendre();
  assert.deepEqual(hass.appels.services, [], 'aucun bouton pressé, jamais');
  const noter = hass.appels.ws.filter(x => x.type === 'loggia/remplacements/noter');
  assert.deepEqual(noter.map(x => [x.piece, x.remise]), [['sensor.brosse', false]]);
  assert.match(m.texte(), /Remplacé le/);
  assert.match(m.texte(), /Remettez le compteur dans l’application de l’appareil/, 'et la ligne de la pièce le répète tant qu’elle n’est pas à 100 %');
});

test('K18 — jamais un bouton pressé sans un toucher : ni à l’ouverture, ni avec la question, ni en annulant', async () => {
  const hass = hassCarnet([{ t: 1797000000, piece: 'sensor.filtre', nom: 'Filtre', remise: true }]);
  const m = await entretien(hass);
  assert.deepEqual(hass.appels.services, []);
  m.appuyer(remplace(m, 0));
  m.appuyer(bouton(m, 'Annuler'));
  assert.deepEqual(hass.appels.services, []);
  assert.equal(hass.appels.ws.filter(x => x.type === 'loggia/remplacements/noter').length, 0, 'annuler ne note rien non plus');
});

test('K18 — à 100 %, « Remplacé » n’existe pas ; l’historique se lit au serveur, la plus récente d’abord', async () => {
  const hass = hassCarnet([{ t: 1797250000, piece: 'sensor.brosse', nom: 'Brosse', remise: false }, { t: 1795000000, piece: 'sensor.filtre', nom: 'Filtre', remise: true }]);
  const m = await entretien(hass);
  assert.equal(m.trouver(e => e.type === 'button' && texteDe(e) === 'Remplacé').length, 2, 'le filtre et la brosse, pas la pièce neuve');
  assert.match(m.texte(), /Remplacements/);
  const lu = hass.appels.ws.find(x => x.type === 'loggia/remplacements/etat');
  assert.deepEqual(lu.pieces, ['sensor.brosse', 'sensor.filtre', 'sensor.neuf'], 'une seule lecture, des pièces de la fiche');
  assert.ok(m.texte().indexOf('Brosse') < m.texte().lastIndexOf('Filtre'));
});

test('K18 — un plan refusé (null tout de suite) ne note rien ; un remplacement noté coupe l’historique de la pente', () => {
  const f = lire('src/fichecommune.jsx');
  assert.ok(f.includes("if (commanderService(hass, p.reset, 'button', 'press', { entity_id: p.reset }) !== null) noter(p.id, p.nom, true);"));
  assert.ok(f.includes('.filter(pt => !d.depuis || pt.t >= d.depuis)') && f.includes('depuis: derniers[p.id] ? derniers[p.id].t * 1000 : 0'));
  assert.equal(typeof useJoursRestants, 'function');
});

test('K18 — sans `callWS` (un écran sans serveur), la fiche s’ouvre et « Noter » ne casse rien', async () => {
  const m = monter(OngletEntretien, { hass: { states: {} }, pieces: PIECES });
  m.appuyer(remplace(m, 1));
  m.appuyer(bouton(m, 'Noter'));
  assert.match(m.texte(), /Brosse/);
});

/* ════════════ K1, K3 — la fiche d'une personne ════════════ */

const etatPersonne = (state, extra = {}, lc = '2026-12-14T12:30:00Z') => ({ state, last_changed: lc, attributes: { friendly_name: 'Alex', ...extra } });
const MAISON_DE_DEUX = () => ({
  'person.alex': etatPersonne('not_home', { device_trackers: ['device_tracker.tel_alex'], user_id: 'u-alex' }),
  'person.lea': etatPersonne('home', { friendly_name: 'Léa', user_id: 'u-lea' }),
  'device_tracker.tel_alex': { state: 'not_home', attributes: {} },
  'sensor.tel_alex_batterie': { state: '18', attributes: { device_class: 'battery', unit_of_measurement: '%' } },
});
const INDEX = () => ({ entityMeta: new Map([
  ['device_tracker.tel_alex', { deviceId: 'd1', platform: 'mobile_app' }],
  ['sensor.tel_alex_batterie', { deviceId: 'd1', platform: 'mobile_app', deviceClass: 'battery' }],
]) });
const fiche = (states, id = 'person.alex', user = { id: 'u-lea', is_admin: false }, extra = {}) => {
  setLoggiaState({ index: INDEX() });
  return monter(FichePersonne, { id, hass: { states, user }, onClose: () => {}, ...extra });
};
const type = (m, nom) => m.trouver(e => e.type && e.type.name === nom);

test('K3 — la présence « depuis », et la pile du téléphone lue sur l’appareil de SON traceur', () => {
  const d = Date.now;
  Date.now = () => Date.parse('2026-12-14T14:05:00Z');
  try {
    const m = fiche(MAISON_DE_DEUX());
    const t = m.texte();
    assert.match(t, /Alex/);
    assert.match(t, /Absent/);
    assert.match(t, /depuis 1 h 35/);
    assert.match(t, /Batterie/);
    assert.match(t, /18\u00a0%/);
  } finally { Date.now = d; }
});

test('K3 — pas de téléphone de l’application, pas de pile : rien d’inventé', () => {
  const S = MAISON_DE_DEUX();
  S['person.alex'].attributes.device_trackers = [];
  assert.ok(!/Batterie/.test(fiche(S).texte()));
  const S2 = MAISON_DE_DEUX();
  S2['sensor.tel_alex_batterie'].state = 'unavailable';
  assert.ok(!/Batterie/.test(fiche(S2).texte()), 'une pile muette ne s’écrit pas');
});

test('K3 — la pile se lit sur l’appareil du traceur, jamais sur un nom', () => {
  const S = MAISON_DE_DEUX();
  S['sensor.tablette_batterie'] = { state: '5', attributes: { device_class: 'battery' } };
  const plat = (id) => (id === 'device_tracker.tel_alex' ? 'mobile_app' : null);
  const voisin = (tel) => (tel === 'device_tracker.tel_alex' ? 'sensor.tel_alex_batterie' : null);
  assert.equal(J.pileDuTelephone(S, 'person.alex', plat, voisin), 18);
  assert.equal(J.pileDuTelephone(S, 'person.alex', () => 'tile', voisin), null, 'un traceur d’objet n’est pas un téléphone');
  assert.equal(J.pileDuTelephone(S, 'person.lea', plat, voisin), null);
  const src = lire('src/fichepersonne.jsx') + lire('src/journeepresence.js') + lire('src/personne.js');
  assert.ok(!/batterie['"]?\s*\)?\.(test|includes)|toLowerCase\(\)\.(includes|indexOf)\(['"]bat/i.test(src), 'jamais reconnu par un nom');
});

test('K3 — information seulement : la pile ne change ni la présence, ni un point « à regarder »', () => {
  assert.ok(!/attention/.test(lire('src/fichepersonne.jsx') + lire('src/personne.js') + lire('src/journeepresence.js')), 'rien n’importe les points d’attention');
  assert.ok(!/journeepresence|fichepersonne|personne\.js/.test(lire('src/attention.js')), 'et les points d’attention ne lisent pas la fiche');
  const bas = MAISON_DE_DEUX(); bas['sensor.tel_alex_batterie'].state = '3';
  const haut = MAISON_DE_DEUX();
  const tete = (m) => type(m, 'TitreFeuille').length;
  assert.equal(tete(fiche(bas)), tete(fiche(haut)));
  assert.match(fiche(bas).texte(), /Absent/, 'un téléphone presque vide ne rend personne présent ni absent');
});

test('K3 — « depuis » : minutes, heures, jours, et rien sans date', () => {
  const t = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(J.depuisTexte('2026-12-14T11:25:00Z', t), 'depuis 35 min');
  assert.equal(J.depuisTexte('2026-12-14T10:35:00Z', t), 'depuis 1 h 25');
  assert.equal(J.depuisTexte('2026-12-11T12:00:00Z', t), 'depuis 3 j');
  assert.equal(J.depuisTexte('2026-12-14T12:00:00Z', t), 'depuis 1 min', 'jamais « depuis 0 min »');
  assert.equal(J.depuisTexte(null, t), '');
  assert.equal(J.depuisTexte('hier', t), '');
});

test('K3 — distance et direction : rien. Aucune intégration de proximité n’est lue, et aucune distance n’est calculée', () => {
  const src = lire('src/fichepersonne.jsx') + lire('src/personne.js');
  assert.ok(!/proximity|latitude|longitude|distance/i.test(src));
});

test('K1 — ses rappels : sur son compte seulement ; un autre n’en a pas ; la maison de deux ou plus', () => {
  const S = MAISON_DE_DEUX();
  const moi = fiche(S, 'person.lea', { id: 'u-lea' });
  assert.equal(type(moi, 'RappelsDeMoi').length, 1, 'sa propre fiche : ses rappels du jour');
  const autre = fiche(S, 'person.alex', { id: 'u-lea' });
  assert.equal(type(autre, 'RappelsDeMoi').length, 0, 'la fiche d’un autre ne montre pas les rappels de la maison sous son nom');
  const sansCompte = fiche(S, 'person.lea', undefined, { hass: { states: S, user: null }, id: 'person.lea' });
  assert.equal(type(sansCompte, 'RappelsDeMoi').length, 0);
});

test('K1 — une maison d’une seule personne : la présence, et c’est tout', () => {
  const S = MAISON_DE_DEUX(); delete S['person.lea'];
  const m = fiche(S, 'person.alex', { id: 'u-alex' });
  assert.match(m.texte(), /Absent/);
  assert.equal(type(m, 'RappelsDeMoi').length + type(m, 'CarteEnfantDePersonne').length, 0);
  assert.equal(P.maisonDePlusieurs(S), false);
  assert.equal(P.maisonDePlusieurs(MAISON_DE_DEUX()), true);
});

test('K1 — la carte de l’enfant est reliée par la `person`, jamais par un prénom', () => {
  const etat = { profils: {
    chambre: { nom: 'Léa', actif: true, personne: 'person.lea', appareils: [] },
    salon: { nom: 'Léa', actif: true, appareils: [] },
    cuisine: { nom: 'Alex', actif: true, appareils: [] },
    jeux: { nom: 'Autre', actif: true, personne: 'person.alex', appareils: [] },
  } };
  assert.deepEqual(P.profilsDePersonne(etat, 'person.lea').map(([i]) => i), ['chambre'], 'le profil « Léa » sans lien ne compte pas');
  assert.deepEqual(P.profilsDePersonne(etat, 'person.alex').map(([i]) => i), ['jeux'], 'le profil « Alex » sans lien ne compte pas non plus');
  assert.deepEqual(P.profilsDePersonne(etat, 'person.inconnue'), []);
  assert.deepEqual(P.profilsDePersonne(null, 'person.lea'), []);
  const m = fiche(MAISON_DE_DEUX(), 'person.lea', { id: 'u-lea' });
  assert.equal(type(m, 'CarteEnfantDePersonne').length, 1);
});

test('K1 — ce que la carte de l’enfant dit : désactivé, limites levées, ou le temps d’écran du jour — en lecture seule', () => {
  const etat = { lecteurs: { 'media_player.tv': { ecran: { utilise_s: 3300 } } } };
  const base = { nom: 'Lino', actif: true, appareils: [{ entite: 'media_player.tv', ecran: true }] };
  assert.equal(P.resumeEnfant({ ...base, actif: false }, etat).sous, 'Désactivé : aucune limite');
  assert.match(P.resumeEnfant({ ...base, leve_jusqua: 1797250000 }, etat).sous, /^Limites levées jusqu’à \d\d:\d\d$/);
  assert.equal(P.resumeEnfant(base, etat).sous, '55 min utilisées aujourd’hui');
  assert.equal(P.resumeEnfant({ nom: 'Lino', actif: true, appareils: [] }, etat).sous, 'Limites en place');
  assert.ok(!/callWS|callService|commanderService/.test(lire('src/personne.js')), 'la carte ne commande rien');
});

test('K1 — la fiche : une croix en dernier, la hauteur au contenu, chargée à la demande, jamais dans le menu des vues', () => {
  const f = lire('src/fichepersonne.jsx');
  assert.ok(f.includes('<TitreFeuille') && !f.includes('CroixFeuille'), 'une seule croix : celle de TitreFeuille, posée en dernier de l’en-tête');
  assert.ok(!/<BottomSheet[^>]*\blarge\b/.test(f) && !/maxHeight|minHeight/.test(f), 'hauteur au contenu : ni `large`, ni hauteur imposée');
  for (const g of ['src/cartescustom/galerie.jsx', 'src/cartescustom/feuillepresence.jsx']) {
    assert.ok(lire(g).includes("lazyRecharge(() => import('../fichepersonne.jsx'))"), g);
  }
  // Rien dans le menu des vues ni ailleurs : deux fichiers seulement l'ouvrent, chacun d'un toucher sur une personne.
  const chercher = (dir) => readdirSync(join(RACINE, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? chercher(dir + '/' + e.name) : /\.jsx?$/.test(e.name) ? [dir + '/' + e.name] : []));
  const ouvrent = chercher('src').filter(f => /import\('[^']*fichepersonne\.jsx'\)/.test(lire(f))).sort();
  assert.deepEqual(ouvrent, ['src/cartescustom/feuillepresence.jsx', 'src/cartescustom/galerie.jsx']);
});

test('K1 — elle s’ouvre d’un toucher sur une personne : la ligne de la feuille Présence, la carte Personne', () => {
  const p = lire('src/cartescustom/feuillepresence.jsx'), g = lire('src/cartescustom/galerie.jsx');
  assert.ok(p.includes('onClick={() => setFiche(p.haid)}') && p.includes('<FichePersonne id={fiche}'));
  assert.ok(g.includes('<Surface onClick={() => setFiche(true)}') && g.includes('<FichePersonne id={id}'));
  assert.ok(g.includes('<CvPerson id={id} hass={hass} onOpen={dc ? dc.ouvrir : null} compacte={compacte} />'), 'l’appel de la carte ne change pas');
});

test('K1 — un compte qui n’est pas le sien : son identifiant se lit sur la `person`, pas sur un nom', () => {
  const moi = etatPersonne('home', { user_id: 'u-1' });
  assert.equal(P.estMonCompte(moi, { user: { id: 'u-1' } }), true);
  assert.equal(P.estMonCompte(moi, { user: { id: 'u-2' } }), false);
  assert.equal(P.estMonCompte(etatPersonne('home'), { user: { id: 'u-1' } }), false, 'une personne sans compte n’est le compte de personne');
  assert.equal(P.estMonCompte(moi, {}), false);
});

/* ════════════ Le profil enfant — le choix de la personne ════════════ */

test('K1 — le parent relie le profil à une personne par une liste de choix, jamais un menu natif', () => {
  const f = lire('src/ficheenfant.jsx');
  assert.ok(f.includes('data-panneau="personne"') && f.includes("ecrire({ personne: v || null })"));
  assert.ok(!/<select/.test(f));
  assert.ok(f.includes('comparerTextes(a.label, b.label)'), 'triée selon la langue');
});

/* ════════════ La démo, les catalogues, la garde ════════════ */

test('la démo porte chaque cas : retards de plusieurs jours, personne absente avec pile, remplacements avec et sans bouton, enfant relié', () => {
  const d = lire('src/demo.js');
  assert.ok(d.includes("due: j(-3)") && d.includes("due: j(-2)") && d.includes("due: h(-1, 21)"), 'depuis hier, depuis 3 jours, depuis 2 jours (liste en lecture seule)');
  assert.ok(d.includes("device_trackers: ['device_tracker.telephone_d_alex']") && d.includes("'sensor.telephone_d_alex_batterie': s(18"), 'Alex absent, son téléphone à 18 %');
  assert.ok(d.includes("loggia/remplacements/etat") && d.includes("loggia/remplacements/noter") && d.includes('remise: false') && d.includes('remise: true'));
  assert.ok(d.includes('user_id: ID_COMPTE_DEMO }') && d.includes('user: { id: ID_COMPTE_DEMO,'), 'le compte de la démo est celui d’Alex : sa fiche montre ses rappels, celle de Léa non');
  assert.ok(d.includes("personne: 'person.lea'") && d.includes('...(p.personne ? { personne: p.personne } : null)'));
  assert.ok(!/proximity|\bdistance_de_|direction_of_travel/i.test(d.split('telephone_d_alex')[0].slice(-400)), 'aucune distance dans la démo');
  for (const nom of ['Rapporter les livres', 'Payer la cantine', 'Téléphone d’Alex', 'Téléphone']) assert.ok(d.includes("  '" + nom + "': {"), nom);
});

test('les sept catalogues : le lot est posé dans les six, le polonais seulement en ajouts, les formes du pluriel', async () => {
  for (const l of ['en', 'de', 'es', 'it', 'nl', 'pl']) {
    const s = lire('src/langues/' + l + '.js');
    assert.ok(s.includes('// Lot J (ADR 0412) — début') && s.includes('// Lot J (ADR 0412) — fin'), l);
    const bloc = s.slice(s.indexOf('// Lot J (ADR 0412) — début'), s.indexOf('// Lot J (ADR 0412) — fin'));
    assert.equal((bloc.match(/^  '/gm) || []).length, 12, l + ' : douze clés');
  }
  assert.match(lire('src/langues/pl.js'), /'depuis \{n\} jours': \{ few: [\s\S]*?, many: [\s\S]*?, other: /);
});

test('une couleur du thème, jamais en dur ; pas de `entity_id` écrit ; pas de nom de personne dans le code', () => {
  for (const f of ['src/fichepersonne.jsx', 'src/personne.js', 'src/remplacements.js']) {
    const s = lire(f);
    assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(s), f + ' : couleur en dur');
    assert.ok(!/['"](sensor|person|button|number|light|media_player)\.[a-z_]+['"]/.test(s), f + ' : identifiant écrit en dur');
  }
});
