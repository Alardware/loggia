/* Lot H (ADR 0410) : la santé du système pour l'administrateur — S1, S2, S5, S6, S15 (S3 : loth_ordremaj.test.mjs).
 *
 * Ce qui est garanti ici, un test par cas :
 *  - S2 : les emplacements qui ne répondent pas (`agent_errors`, trois formes, aucune obligatoire), la frise des trente derniers jours
 *    (jours au calendrier, un jour complet l'emporte sur un jour en échec, une tentative ratée au repos compte, une en cours non),
 *    « Sauvegarder maintenant » (administrateur, service publié, gestionnaire au repos, deux gestes) ;
 *  - S5 : la pente (au moins sept jours, une pente nulle ou négative se tait, une échéance au-delà de six mois se tait), le disque
 *    qui sera plein le premier, l'alerte seulement sous un mois ;
 *  - S6 : le journal regroupé par intégration (dix erreurs ou plus, vingt-quatre heures, avertissements écartés, intégrations
 *    ignorées), « Relancer » seulement pour un administrateur, si le service est publié et l'entrée connue, en deux gestes ;
 *  - S15 : la configuration vérifiée à l'ouverture de la feuille d'alimentation, « Redémarrer HA » grisé si elle est invalide,
 *    « Recharger la configuration » seulement si le service est publié ;
 *  - S1 : un point par zone, jamais de note sur 100, les points « info » ne comptent pas, un lien par zone. */
process.env.TZ = 'Europe/Paris';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { monter, horlogeFausse } = await import('./crochets.mjs');
const LX = await import('../src/sauvegardelieux.js');
const DP = await import('../src/disquepente.js');
const JB = await import('../src/journalbruit.js');
const SS = await import('../src/santesysteme.js');
const SC = await import('../src/systemecalc.js');
const UI = await import('../src/systemesante.jsx');
const { MONOLITHE } = await import('./monolithe.mjs');
const lire = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setImmediate(r));

const JOUR = 86400000;
const NOW = new Date(2026, 11, 14, 15, 0).getTime();
const jourAvant = (k, h = 3) => new Date(2026, 11, 14 - k, h, 0).toISOString();

/* ════════════ S2 — LES EMPLACEMENTS ET LA FRISE ════════════ */

const sauv = (date, o = {}) => ({ backup_id: date, date, agents: o.agents || { 'hassio.local': {}, 'cloud.cloud': {} }, failed_agent_ids: o.ko || [], failed_addons: o.addons || [], failed_folders: o.dossiers || [] });

test('S2 — un emplacement qui ne répond pas se lit en objet, en liste, en liste d’objets ; un champ absent ne dit rien', () => {
  for (const forme of [{ 'cloud.cloud': 'Timeout' }, ['cloud.cloud'], [{ agent_id: 'cloud.cloud' }]]) {
    assert.deepEqual(LX.emplacementsInjoignables({ agent_errors: forme }), ['cloud.cloud']);
  }
  for (const rien of [undefined, null, {}, { agent_errors: {} }, { agent_errors: 7 }, { agent_errors: 'x' }, { agent_errors: [null, 3] }]) {
    assert.deepEqual(LX.emplacementsInjoignables(rien), [], JSON.stringify(rien));
  }
});

test('S2 — un emplacement muet est dit « ne répond pas » et fait un échec, même si la dernière copie y est arrivée', () => {
  const info = { agent_errors: { 'cloud.cloud': 'Timeout' }, backups: [sauv(jourAvant(0))] };
  const l = LX.lieuxSauvegarde(info, [{ agent_id: 'cloud.cloud', name: 'Autre nom' }]);
  const nuage = l.lieux.find(x => x.id === 'cloud.cloud');
  assert.equal(nuage.injoignable, true);
  assert.equal(nuage.ok, false);
  assert.equal(nuage.nom, 'Nabu Casa');
  assert.equal(l.echec, true);
  assert.equal(l.lieux.find(x => x.id === 'hassio.local').ok, true);
  assert.equal(LX.aDireLieux(l), true);
});

test('S2 — sans sauvegarde mais avec un emplacement muet, il y a encore quelque chose à dire ; sans rien, null', () => {
  assert.equal(LX.lieuxSauvegarde({ agent_errors: { 'cloud.cloud': 'x' }, backups: [] }).lieux[0].injoignable, true);
  assert.equal(LX.lieuxSauvegarde({ agent_errors: {}, backups: [] }), null);
  assert.equal(LX.lieuxSauvegarde(null), null);
});

test('S2 — la frise : trente cases, du plus ancien à aujourd’hui, un jour complet, un jour en échec, un jour vide', () => {
  const info = { backups: [sauv(jourAvant(1)), sauv(jourAvant(2), { ko: ['cloud.cloud'], agents: { 'hassio.local': {} } }), sauv(jourAvant(40))] };
  const f = LX.frise30Jours(info, NOW);
  assert.equal(f.cases.length, 30);
  assert.equal(f.cases[29].etat, 'rien', 'aujourd’hui : rien encore');
  assert.equal(f.cases[28].etat, 'ok', 'hier');
  assert.equal(f.cases[27].etat, 'echec', 'avant-hier : une copie manque');
  assert.equal(f.cases[0].etat, 'rien', 'les sauvegardes de plus de trente jours n’y sont pas');
  assert.ok(f.cases[0].t < f.cases[29].t, 'du plus ancien au plus récent');
  assert.equal(f.reussies, 1); assert.equal(f.echecs, 1); assert.equal(f.sans, 28);
});

test('S2 — un jour qui a une sauvegarde complète l’emporte sur une incomplète du même jour', () => {
  const f = LX.frise30Jours({ backups: [sauv(jourAvant(3, 3), { addons: ['x'] }), sauv(jourAvant(3, 17))] }, NOW);
  assert.equal(f.cases[26].etat, 'ok');
  const g = LX.frise30Jours({ backups: [sauv(jourAvant(3, 17)), sauv(jourAvant(3, 3), { dossiers: ['share'] })] }, NOW);
  assert.equal(g.cases[26].etat, 'ok', 'l’ordre de la liste n’y change rien');
});

test('S2 — un dossier ou un module manqué fait un échec', () => {
  assert.equal(LX.frise30Jours({ backups: [sauv(jourAvant(1), { addons: ['zigbee'] })] }, NOW).cases[28].etat, 'echec');
  assert.equal(LX.frise30Jours({ backups: [sauv(jourAvant(1), { dossiers: ['share'] })] }, NOW).cases[28].etat, 'echec');
});

test('S2 — la tentative automatique ratée, au repos, marque son jour ; en cours, rien', () => {
  const base = { backups: [sauv(jourAvant(1))], last_completed_automatic_backup: jourAvant(1), last_attempted_automatic_backup: jourAvant(0), state: 'idle' };
  assert.equal(LX.frise30Jours(base, NOW).cases[29].etat, 'echec');
  assert.equal(LX.frise30Jours({ ...base, state: 'create_backup' }, NOW).cases[29].etat, 'rien', 'une sauvegarde en cours n’a pas échoué');
  assert.equal(LX.frise30Jours({ ...base, last_completed_automatic_backup: jourAvant(0) }, NOW).cases[29].etat, 'rien', 'réussie après sa tentative');
});

test('S2 — une frise illisible ou toute vide ne se dessine pas', () => {
  for (const x of [null, undefined, {}, { backups: 'non' }, { backups: [] }, { backups: [{ date: 'pas une date' }, null] }]) assert.equal(LX.frise30Jours(x, NOW), null, JSON.stringify(x));
});

test('S2 — la frise suit le calendrier : le changement d’heure ne saute ni ne double aucun jour', () => {
  const dst = new Date(2026, 9, 26, 15, 0).getTime();
  const f = LX.frise30Jours({ backups: [sauv(new Date(2026, 9, 25, 3, 0).toISOString())] }, dst);
  assert.equal(f.cases.length, 30);
  const jours = f.cases.map(c => new Date(c.t).getDate() + '/' + new Date(c.t).getMonth());
  assert.equal(new Set(jours).size, 30, 'trente jours distincts');
  assert.equal(f.cases[28].etat, 'ok');
});

test('S2 — la frise se dessine en image nommée, résumée, jamais par la seule couleur', () => {
  const f = LX.frise30Jours({ backups: [sauv(jourAvant(1)), sauv(jourAvant(2), { addons: ['x'] })] }, NOW);
  const m = monter(UI.FriseSauvegardes, { frise: f });
  const img = m.trouver(e => e.props && e.props.role === 'img')[0];
  assert.match(img.props['aria-label'], /Sauvegardes des 30 derniers jours : 1 réussie, 1 en échec, 28 jours sans sauvegarde/);
  const cases = m.trouver(e => e.type === 'span' && e.props && e.props.title);
  assert.equal(cases.length, 30);
  assert.ok(cases.every(c => /: (sauvegarde réussie|échec|aucune sauvegarde)$/.test(c.props.title)), 'chaque case dit son état en toutes lettres');
  assert.match(m.texte(), /1 réussie, 1 en échec, 28 jours sans sauvegarde/);
  assert.equal(monter(UI.FriseSauvegardes, { frise: null }).arbre, null);
});

const adminHass = (o = {}) => ({ user: { is_admin: true }, callService: o.callService || (() => Promise.resolve()), services: o.services });
const INDEX_SAUV = { services: { backup: { create_automatic: { fields: [] } } } };

test('S2 — « Sauvegarder maintenant » : administrateur, service publié, gestionnaire au repos — sinon pas de bouton', () => {
  const bouton = (hass, index, etat) => monter(UI.SauvegarderMaintenant, { hass, index, etat }).arbre;
  assert.ok(bouton(adminHass(), INDEX_SAUV, 'idle'));
  assert.equal(bouton({ ...adminHass(), user: { is_admin: false } }, INDEX_SAUV, 'idle'), null, 'un compte ordinaire');
  assert.equal(bouton({ ...adminHass(), user: {} }, INDEX_SAUV, 'idle'), null, 'droits inconnus : pas de bouton');
  assert.equal(bouton(adminHass(), { services: {} }, 'idle'), null, 'service non publié');
  assert.equal(bouton(adminHass(), null, 'idle'), null);
  assert.equal(bouton({ user: { is_admin: true } }, INDEX_SAUV, 'idle'), null, 'pas de callService');
  assert.ok(bouton(adminHass({ services: { backup: { create_automatic: {} } } }), { services: {} }, 'idle'), 'les services vivants font foi');
  assert.equal(bouton(adminHass({ services: { light: { turn_on: {} } } }), INDEX_SAUV, 'idle'), null, 'vivants présents mais sans lui : pas de bouton');
});

test('S2 — « Sauvegarder maintenant » : deux gestes, rien au premier, et pas pendant une sauvegarde', async () => {
  const appels = [];
  const hass = adminHass({ callService: (...a) => { appels.push(a); return Promise.resolve(); } });
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(UI.SauvegarderMaintenant, { hass, index: INDEX_SAUV, etat: 'idle' });
    const bouton = () => m.trouver(e => e.type === 'button')[0];
    assert.match(m.texte(), /Sauvegarder maintenant/);
    m.appuyer(bouton());
    assert.deepEqual(appels, [], 'le premier geste arme seulement');
    assert.match(m.texte(), /Confirmer : sauvegarder maintenant/);
    h.avancer(4100);
    m.rendre();
    assert.match(m.texte(), /^Sauvegarder maintenant/, 'l’armement retombe au bout de quatre secondes');
    m.appuyer(bouton()); m.appuyer(bouton());
    assert.deepEqual(appels, [['backup', 'create_automatic', {}]]);
    assert.match(m.texte(), /Sauvegarde en cours…/);
    await tick(); m.rendre();
    assert.match(m.texte(), /Sauvegarde terminée\./);
  } finally { h.restaurer(); }
  const occupe = monter(UI.SauvegarderMaintenant, { hass, index: INDEX_SAUV, etat: 'create_backup' });
  assert.equal(occupe.trouver(e => e.type === 'button')[0].props.disabled, true, 'le gestionnaire travaille déjà');
});

test('S2 — « Sauvegarder maintenant » : un refus de Home Assistant se dit', async () => {
  const hass = adminHass({ callService: () => Promise.reject(new Error('non')) });
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(UI.SauvegarderMaintenant, { hass, index: INDEX_SAUV, etat: null });
    const b = () => m.trouver(e => e.type === 'button')[0];
    m.appuyer(b()); m.appuyer(b());
    await tick(); m.rendre();
    assert.match(m.texte(), /Home Assistant n’a pas pu sauvegarder\./);
  } finally { h.restaurer(); }
});

/* ════════════ S5 — LA PENTE DU DISQUE ════════════ */

const lignesPente = (n, depart, pente, debutJours = 0) => Array.from({ length: n }, (_, i) => ({ start: NOW - (n - i + debutJours) * JOUR, end: NOW - (n - i - 1 + debutJours) * JOUR, mean: depart + pente * i }));

test('S5 — les moyennes quotidiennes se lisent en millisecondes ou en dates, les trous sont écartés', () => {
  const p = DP.pointsDeStatistiques([{ start: 1000, mean: 4 }, { start: '1970-01-02T00:00:00Z', mean: 5 }, { start: 2000, mean: null }, null, { start: 'x', mean: 1 }, { start: 3000, mean: 'abc' }]);
  assert.deepEqual(p, [{ t: 1000, v: 4 }, { t: 86400000, v: 5 }]);
  assert.deepEqual(DP.pointsDeStatistiques(undefined), []);
});

test('S5 — la droite : pente en points de pourcentage par jour', () => {
  const d = DP.droite(DP.pointsDeStatistiques(lignesPente(10, 40, 0.5)));
  assert.ok(Math.abs(d.pente - 0.5) < 1e-9);
  assert.equal(DP.droite([{ t: 1, v: 1 }]), null);
  assert.equal(DP.droite([{ t: 5, v: 1 }, { t: 5, v: 2 }]), null, 'tous le même instant : pas de droite');
});

test('S5 — moins de sept jours : pas de verdict ; sept : un verdict', () => {
  const six = DP.pointsDeStatistiques(lignesPente(6, 40, 1));
  const sept = DP.pointsDeStatistiques(lignesPente(7, 40, 1));
  assert.equal(DP.prevoirDisque(six, 46).etat, 'insuffisant');
  assert.equal(DP.prevoirDisque(sept, 46).etat, 'prevu');
  assert.equal(DP.JOURS_MIN, 7);
});

test('S5 — plusieurs relevés le même jour ne font pas sept jours', () => {
  const memeJour = Array.from({ length: 20 }, (_, i) => ({ t: NOW - 3 * JOUR + i * 60000, v: 40 + i }));
  assert.equal(DP.prevoirDisque(memeJour, 60).etat, 'insuffisant');
});

test('S5 — une pente nulle ou négative se tait', () => {
  assert.equal(DP.prevoirDisque(DP.pointsDeStatistiques(lignesPente(20, 50, 0)), 50).etat, 'stable');
  assert.equal(DP.prevoirDisque(DP.pointsDeStatistiques(lignesPente(20, 70, -0.4)), 62).etat, 'stable');
  assert.equal(DP.premierPlein({ a: lignesPente(20, 70, -0.4) }, { a: 62 }), null);
});

test('S5 — les jours restants partent du pourcentage d’à l’instant', () => {
  const p = DP.pointsDeStatistiques(lignesPente(30, 20, 1));
  const v = DP.prevoirDisque(p, 50);
  assert.equal(v.etat, 'prevu');
  assert.equal(v.jours, 50, '(100 − 50) / 1 point par jour');
  assert.equal(DP.prevoirDisque(p, 100).etat, 'plein');
  assert.equal(DP.prevoirDisque(p, undefined).etat, 'prevu', 'sans valeur courante : le dernier relevé');
});

test('S5 — une échéance au-delà de six mois se tait', () => {
  const lent = DP.pointsDeStatistiques(lignesPente(30, 20, 0.1));
  assert.equal(DP.prevoirDisque(lent, 40).etat, 'loin');
  assert.equal(DP.HORIZON_JOURS, 180);
  assert.equal(DP.prevoirDisque(DP.pointsDeStatistiques(lignesPente(30, 20, 0.34)), 40).etat, 'prevu', '60 / 0,34 = 176 jours : encore dit');
});

test('S5 — le niveau : sous une semaine mauvais, sous un mois à regarder, au-delà de l’information', () => {
  assert.equal(DP.niveauPrevision(3), 'bad');
  assert.equal(DP.niveauPrevision(6), 'bad');
  assert.equal(DP.niveauPrevision(7), 'warn');
  assert.equal(DP.niveauPrevision(29), 'warn');
  assert.equal(DP.niveauPrevision(30), 'info');
});

test('S5 — parmi plusieurs disques, le premier plein', () => {
  const r = DP.premierPlein({ lent: lignesPente(30, 20, 0.5), vite: lignesPente(30, 20, 2), plat: lignesPente(30, 20, 0), court: lignesPente(3, 20, 5) }, { lent: 40, vite: 80, plat: 60, court: 90 });
  assert.equal(r.id, 'vite');
  assert.equal(r.jours, 10);
  assert.equal(r.niveau, 'warn');
  assert.equal(DP.premierPlein({}, {}), null);
  assert.equal(DP.premierPlein(null, null), null);
  assert.match(DP.textePrevision(r), /Plein dans environ 10 jours/);
  assert.match(DP.textePrevision({ jours: 1 }), /Plein dans environ 1 jour$/);
  assert.equal(DP.textePrevision(null), '');
});

test('S5 — l’alerte ne vient que sous un mois, et se range avec le disque', () => {
  const base = { disquePct: 50, enLigne: true };
  const clés = (x) => SC.alertesSysteme({ ...base, ...x }).map(a => a.cle);
  assert.ok(clés({ disquePrevision: { jours: 12, niveau: 'warn' } }).includes('disque-prevision'));
  assert.ok(!clés({ disquePrevision: { jours: 45, niveau: 'info' } }).includes('disque-prevision'), '45 jours : la tuile le dit, sans alerter');
  assert.ok(!clés({ disquePrevision: { jours: 0, niveau: 'bad' } }).includes('disque-prevision'), 'déjà plein : l’alerte du disque le dit');
  assert.ok(!clés({}).includes('disque-prevision'));
  const a = SC.alertesSysteme({ ...base, disquePrevision: { jours: 5, niveau: 'bad' } }).find(x => x.cle === 'disque-prevision');
  assert.equal(a.niveau, 'bad');
  assert.match(a.texte, /Le disque sera plein dans environ 5 jours/);
});

test('S5 — la lecture : trente jours de moyennes quotidiennes, administrateur seulement, six disques au plus', async () => {
  const appels = [];
  const hass = { user: { is_admin: true }, callWS: (m) => { appels.push(m); return Promise.resolve({ [m.statistic_ids[0]]: lignesPente(30, 20, 1) }); } };
  const h = horlogeFausse(); h.installer();
  try {
    const ids = ['sensor.d1', 'sensor.d2', 'sensor.d3', 'sensor.d4', 'sensor.d5', 'sensor.d6', 'sensor.d7'];
    const m = monter(({ hass: x }) => UI.usePrevisionDisque(x, ids, { 'sensor.d1': 50 }), { hass });
    assert.equal(appels.length, 6, 'six disques au plus');
    assert.ok(appels.every(a => a.type === 'recorder/statistics_during_period' && a.period === 'day' && a.types.length === 1 && a.types[0] === 'mean'));
    const debut = Date.parse(appels[0].start_time);
    assert.ok(Math.abs((Date.now() - debut) / JOUR - 30) < 0.01, 'trente jours');
    await tick(); await tick(); m.rendre();
    assert.equal(m.arbre.id, 'sensor.d1', 'le premier plein, d’après son pourcentage d’à l’instant');
    assert.equal(h.intervalles().some(i => i.ms === 30 * 60000), true, 'relu toutes les trente minutes');
    const ordinaire = [];
    monter(({ hass: x }) => UI.usePrevisionDisque(x, ids, {}), { hass: { user: { is_admin: false }, callWS: (m2) => { ordinaire.push(m2); return Promise.resolve({}); } } });
    assert.deepEqual(ordinaire, [], 'un compte ordinaire ne lit rien');
  } finally { h.restaurer(); }
});

/* ════════════ S6 — LE JOURNAL, PAR INTÉGRATION ════════════ */

const err = (nom, msg, count, minutes, level = 'ERROR') => ({ name: nom, message: [msg], level, count, timestamp: (NOW - minutes * 60000) / 1000 });

test('S6 — le journal se regroupe par intégration, additionne, et ne montre que dix erreurs ou plus', () => {
  const erreurs = [
    err('homeassistant.components.mqtt.client', 'Erreur A', 6, 10), err('homeassistant.components.mqtt.client', 'Erreur B', 28, 20),
    err('custom_components.hacs.base', 'Une fois', 1, 30), err('homeassistant.components.rest.data', 'Timeout', 3, 40),
    err('homeassistant.components.zha.core', 'Dix pile', 10, 50), err('homeassistant.components.cast', 'Neuf', 9, 60),
  ];
  const r = JB.integrationsBruyantes({ erreurs, maintenant: NOW });
  assert.deepEqual(r.frequentes.map(g => [g.origine, g.compte]), [['mqtt', 34], ['zha', 10]]);
  assert.equal(r.frequentes[0].message, 'Erreur B', 'le message le plus courant de l’intégration');
  assert.equal(r.occasionnelles, 1 + 3 + 9, 'le reste tient en un compte');
  assert.equal(r.total, 34 + 10 + 13);
  assert.equal(JB.SEUIL_FREQUENT, 10);
});

test('S6 — vingt-quatre heures, erreurs seulement : un avertissement ou une vieille ligne n’entre pas', () => {
  const erreurs = [
    err('homeassistant.components.mqtt.client', 'Hier', 50, 25 * 60), err('homeassistant.components.cast', 'Avertissement', 50, 5, 'WARNING'),
    err('homeassistant.components.zha', 'Critique', 12, 5, 'CRITICAL'), { name: 'x', message: 'sans date', level: 'ERROR', count: 99 },
    null, err('homeassistant.components.hue', 'Sans compte', undefined, 5),
  ];
  const r = JB.integrationsBruyantes({ erreurs, maintenant: NOW });
  assert.deepEqual(r.frequentes.map(g => g.origine), ['zha']);
  assert.equal(r.occasionnelles, 1, 'sans compte : une fois');
  assert.deepEqual(JB.integrationsBruyantes({ erreurs: null, maintenant: NOW }), { frequentes: [], occasionnelles: 0, total: 0 });
});

test('S6 — une intégration ignorée disparaît du groupe, du compte et de l’occasionnel', () => {
  const erreurs = [err('homeassistant.components.mqtt.client', 'A', 34, 10), err('homeassistant.components.rest.data', 'B', 3, 10)];
  const r = JB.integrationsBruyantes({ erreurs, maintenant: NOW, ignores: ['mqtt', 'rest'] });
  assert.deepEqual(r, { frequentes: [], occasionnelles: 0, total: 0 });
  assert.deepEqual(JB.ecarter(['mqtt'], 'mqtt'), ['mqtt'], 'pas de doublon');
  assert.deepEqual(JB.ecarter(null, 'zha'), ['zha']);
});

test('S6 — l’ordre des intégrations : le plus bavard d’abord, puis l’ordre alphabétique', () => {
  const erreurs = ['b', 'a', 'c'].map((x, i) => err('homeassistant.components.' + x, 'x', i === 2 ? 40 : 12, 5));
  assert.deepEqual(JB.integrationsBruyantes({ erreurs, maintenant: NOW }).frequentes.map(g => g.origine), ['c', 'a', 'b']);
});

test('S6 — les entrées de configuration par intégration : les désactivées sont écartées, un format inattendu ne casse rien', () => {
  const r = JB.entreesParDomaine([{ domain: 'mqtt', entry_id: 'e1' }, { domain: 'mqtt', entry_id: 'e2', disabled_by: 'user' }, { domain: 'zha', entry_id: 'e3' }, null, { domain: 4 }, { domain: 'x' }]);
  assert.deepEqual(r, { mqtt: ['e1'], zha: ['e3'] });
  assert.deepEqual(JB.entreesParDomaine({ pas: 'une liste' }), {});
});

const bruitDe = () => JB.integrationsBruyantes({ erreurs: [err('homeassistant.components.mqtt.client', 'Erreur B', 34, 10), err('homeassistant.components.rest.data', 'x', 3, 10)], maintenant: NOW });
const INDEX_RELANCE = { services: { homeassistant: { reload_config_entry: { fields: [] } } } };

test('S6 — « Relancer » : administrateur, service publié, entrée connue — sinon pas de bouton', () => {
  const rendre = (hass, index, entrees) => monter(UI.BlocBruit, { hass, index, bruit: bruitDe(), entrees, ignores: [], onIgnorer() {}, onReafficher() {} });
  const relancer = (m) => m.trouver(e => e.type === 'button' && e.props['data-relancer']);
  assert.equal(relancer(rendre(adminHass(), INDEX_RELANCE, { mqtt: ['e1'] })).length, 1);
  assert.equal(relancer(rendre({ ...adminHass(), user: { is_admin: false } }, INDEX_RELANCE, { mqtt: ['e1'] })).length, 0, 'compte ordinaire');
  assert.equal(relancer(rendre(adminHass(), { services: {} }, { mqtt: ['e1'] })).length, 0, 'service non publié');
  assert.equal(relancer(rendre(adminHass(), INDEX_RELANCE, {})).length, 0, 'entrée inconnue : pas de bouton qui ne saurait pas quoi relancer');
  assert.equal(relancer(rendre(adminHass(), INDEX_RELANCE, { zha: ['e9'] })).length, 0, 'l’entrée d’une autre intégration ne compte pas');
  const ordinaire = rendre({ ...adminHass(), user: { is_admin: false } }, INDEX_RELANCE, { mqtt: ['e1'] });
  assert.equal(ordinaire.trouver(e => e.type === 'button' && e.props['data-ignorer']).length, 0, 'ignorer est un réglage d’administrateur');
  assert.match(ordinaire.texte(), /mqtt : 34 erreurs en 24 h/, 'mais l’information se lit');
});

test('S6 — « Relancer » : deux gestes, un appel par entrée, jamais seul', async () => {
  const appels = [];
  const hass = adminHass({ callService: (...a) => { appels.push(a); return Promise.resolve(); } });
  const h = horlogeFausse(); h.installer();
  try {
    const m = monter(UI.BlocBruit, { hass, index: INDEX_RELANCE, bruit: bruitDe(), entrees: { mqtt: ['e1', 'e2'] }, ignores: [], onIgnorer() {}, onReafficher() {} });
    const b = () => m.trouver(e => e.type === 'button' && e.props['data-relancer'])[0];
    await tick();
    assert.deepEqual(appels, [], 'rien ne se relance à l’ouverture');
    m.appuyer(b());
    assert.deepEqual(appels, [], 'le premier geste arme seulement');
    assert.match(m.texte(), /Confirmer : relancer/);
    m.appuyer(b());
    assert.deepEqual(appels, [['homeassistant', 'reload_config_entry', { entry_id: 'e1' }], ['homeassistant', 'reload_config_entry', { entry_id: 'e2' }]]);
    await tick(); await tick(); m.rendre();
    assert.match(m.texte(), /mqtt relancée\./);
  } finally { h.restaurer(); }
});

test('S6 — le bloc dit le compte, le message, le reste en une ligne grise ; « Ignorer » appelle son rappel ; tout se réaffiche', () => {
  const vus = [];
  const m = monter(UI.BlocBruit, { hass: adminHass(), index: INDEX_RELANCE, bruit: bruitDe(), entrees: {}, ignores: ['zha'], onIgnorer: (o) => vus.push(o), onReafficher: () => vus.push('tout') });
  const t = m.texte();
  assert.match(t, /mqtt : 34 erreurs en 24 h/);
  assert.match(t, /Erreur B/);
  assert.match(t, /3 erreurs occasionnelles/);
  assert.match(t, /1 intégration ignorée/);
  m.appuyer(m.trouver(e => e.type === 'button' && e.props['data-ignorer'] === 'mqtt')[0]);
  m.appuyer(m.trouver(e => e.type === 'button' && /Tout réafficher/.test(JSON.stringify(e.props.children)))[0]);
  assert.deepEqual(vus, ['mqtt', 'tout']);
  assert.equal(monter(UI.BlocBruit, { hass: adminHass(), index: null, bruit: { frequentes: [], occasionnelles: 0, total: 0 }, entrees: {}, ignores: [] }).arbre, null, 'rien à dire : rien dans le journal');
});

test('S6 — les entrées de configuration ne se lisent qu’une fois, pour un administrateur qui en a besoin', async () => {
  const appels = [];
  const hass = { user: { is_admin: true }, callWS: (m) => { appels.push(m.type); return Promise.resolve([{ domain: 'mqtt', entry_id: 'e1' }]); } };
  const m = monter(({ actif }) => UI.useEntreesIntegrations(hass, actif), { actif: true });
  await tick(); await tick(); m.rendre();
  assert.deepEqual(appels, ['config_entries/get']);
  assert.deepEqual(m.arbre, { mqtt: ['e1'] });
  monter(({ actif }) => UI.useEntreesIntegrations(hass, actif), { actif: false });
  monter(({ actif }) => UI.useEntreesIntegrations({ ...hass, user: { is_admin: false } }, actif), { actif: true });
  assert.equal(appels.length, 1, 'ni sans besoin, ni pour un compte ordinaire');
});

test('S6 — « ignorer » suit le profil de l’administrateur qui regarde', () => {
  assert.ok(lire('src/state.js').includes("  'loggia_journal_ignores',\n"), 'dans PAR_PROFIL');
  const s = lire('src/views/systeme.jsx');
  assert.ok(s.includes("cfgSet({ loggia_journal_ignores: n })"));
  assert.ok(s.includes("cfgVal('loggia_journal_ignores', [])"));
});

/* ════════════ S15 — LA CONFIGURATION, AVANT DE REDÉMARRER ════════════ */

test('S15 — la configuration est vérifiée à l’ouverture, par un administrateur seulement', async () => {
  const lecture = (reponse, admin = true) => {
    const appels = [];
    const hass = { user: { is_admin: admin }, callApi: (...a) => { appels.push(a); return reponse instanceof Error ? Promise.reject(reponse) : Promise.resolve(reponse); } };
    const m = monter(() => UI.useVerifConfiguration(hass, true));
    return { m, appels };
  };
  let r = lecture({ result: 'valid', errors: null });
  assert.deepEqual(r.appels, [['POST', 'config/core/check_config']]);
  assert.equal(r.m.arbre.etat, 'verif');
  await tick(); r.m.rendre();
  assert.equal(r.m.arbre.etat, 'conforme');
  r = lecture({ result: 'invalid', errors: 'Invalid config for [automation]' });
  await tick(); r.m.rendre();
  assert.deepEqual(r.m.arbre, { etat: 'invalide', erreurs: 'Invalid config for [automation]' });
  r = lecture(new Error('404'));
  await tick(); r.m.rendre();
  assert.equal(r.m.arbre.etat, 'inconnu', 'une vérification qui échoue ne bloque rien : Home Assistant refuse seul de redémarrer sur une configuration cassée');
  r = lecture({ result: 'autre chose' });
  await tick(); r.m.rendre();
  assert.equal(r.m.arbre.etat, 'inconnu');
  r = lecture({ result: 'valid' }, false);
  assert.deepEqual(r.appels, [], 'un compte ordinaire ne vérifie rien');
});

test('S15 — la feuille d’alimentation : « Redémarrer HA » grisé si invalide, « Recharger » seulement si publié, deux gestes', () => {
  const s = lire('src/views/systeme.jsx');
  const a = (x, m) => assert.ok(s.includes(x), m || x);
  a("const verif = useVerifConfiguration(hass, true);");
  a("const invalide = verif.etat === 'invalide';");
  a("service: 'restart', bloque: invalide }");
  a("if (ac.bloque) return;", 'un bouton grisé ne s’arme pas');
  a("disabled={!!ac.bloque}");
  a("serviceDisponible(hass, LOGGIA_INDEX, 'homeassistant', 'reload_all') && !!(hass && hass.user && hass.user.is_admin === true)");
  a("...(recharge ? [{ id: 'recharge'");
  a("domaine: 'homeassistant', service: 'reload_all' }]");
  a('role="alert" data-config-invalide=""');
  a('<FeuilleAlimentation hass={hass} onClose');
  // « Recharger » reste possible configuration invalide : il est fait pour corriger sans redémarrer.
  assert.equal(s.includes("service: 'reload_all', bloque"), false);
});

/* ════════════ S1 — LES POINTS À REGARDER ════════════ */

const al = (cle, niveau, texte) => ({ cle, niveau, texte });

test('S1 — un point par zone : trois modules en erreur font une ligne, deux défauts du disque aussi', () => {
  const p = SS.pointsDeSante({ alertes: [al('module:a', 'bad', 'A est en erreur.'), al('module:b', 'bad', 'B est en erreur.'), al('module:c', 'bad', 'C est en erreur.'),
    al('disque', 'warn', 'Partition /data à 88 %'), al('disque-prevision', 'warn', 'Plein bientôt')] });
  assert.deepEqual(p.map(x => x.zone), ['modules', 'disque']);
  assert.match(p[0].texte, /3 modules sont en erreur/);
  assert.equal(p[0].n, 3);
  assert.equal(p[1].n, 2);
  assert.equal(SS.pointsDeSante({ alertes: [al('module:a', 'bad', 'A est en erreur.')] })[0].texte, 'A est en erreur.');
});

test('S1 — la zone prend le texte et le niveau de son pire défaut', () => {
  const p = SS.pointsDeSante({ alertes: [al('memoire', 'warn', 'Mémoire à 88 %'), al('horsligne', 'bad', 'Machine hors ligne.')] });
  assert.equal(p.length, 1);
  assert.equal(p[0].zone, 'machine');
  assert.equal(p[0].niveau, 'bad');
  assert.equal(p[0].texte, 'Machine hors ligne.');
  const q = SS.pointsDeSante({ alertes: [al('horsligne', 'bad', 'Machine hors ligne.'), al('memoire', 'warn', 'Mémoire à 88 %')] });
  assert.deepEqual([q[0].niveau, q[0].texte], ['bad', 'Machine hors ligne.'], 'quel que soit l’ordre où les alertes arrivent');
});

test('S1 — l’ordre : les graves d’abord, puis l’ordre fixe des zones', () => {
  const p = SS.pointsDeSante({
    alertes: [al('sauvegarde', 'warn', 'S'), al('module:a', 'bad', 'M'), al('temperature', 'warn', 'T')],
    muettes: [{ scope: 'zha' }], bruyantes: [{ origine: 'mqtt', compte: 34 }], majEnAttente: 2, piles: 3,
  });
  assert.deepEqual(p.map(x => x.zone), ['modules', 'machine', 'sauvegarde', 'integrations', 'journal', 'maj', 'piles']);
});

test('S1 — mises à jour et piles sont de l’information : elles ne comptent pas dans les points à regarder', () => {
  const info = SS.pointsDeSante({ majEnAttente: 3, piles: 2 });
  assert.deepEqual(info.map(x => x.niveau), ['info', 'info']);
  assert.equal(SS.aRegarder(info), 0, '« Tout fonctionne » reste vrai');
  assert.match(info[0].texte, /3 mises à jour en attente/);
  assert.match(info[1].texte, /2 piles à changer/);
  assert.equal(SS.aRegarder(SS.pointsDeSante({ alertes: [al('disque', 'warn', 'x')], majEnAttente: 3 })), 1);
  assert.equal(SS.aRegarder(null), 0);
  assert.deepEqual(SS.pointsDeSante({}), []);
  assert.deepEqual(SS.pointsDeSante(), []);
});

test('S1 — le journal dit le compte pour une intégration, le nombre d’intégrations pour plusieurs', () => {
  assert.match(SS.pointsDeSante({ bruyantes: [{ origine: 'mqtt', compte: 34 }] })[0].texte, /mqtt : 34 erreurs dans le journal/);
  assert.match(SS.pointsDeSante({ bruyantes: [{ origine: 'a', compte: 12 }, { origine: 'b', compte: 11 }] })[0].texte, /2 intégrations écrivent beaucoup d’erreurs/);
});

test('S1 — pas de note sur 100 : ni dans le calcul, ni à l’écran', () => {
  for (const f of ['src/santesysteme.js', 'src/systemesante.jsx', 'src/views/systeme.jsx']) {
    const s = lire(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(/\/\s*100\b|score|\bnote\b/i.test(s.replace(/pct \/ 100|\/ 100\)/g, '')), false, f + ' : un score ?');
  }
  assert.match(lire('src/views/systeme.jsx'), /trN\(nbPoints, '\{n\} point à regarder', '\{n\} points à regarder'\)/);
});

test('S1 — un lien par zone : une ancre de la page, Paramètres › Mises à jour, ou l’Accueil', () => {
  for (const z of SS.ORDRE_ZONES) assert.ok(SS.lienDeZone(z), z);
  assert.deepEqual(SS.lienDeZone('maj'), { type: 'vue', vue: 'parametres', section: 'maj' });
  assert.deepEqual(SS.lienDeZone('journal'), { type: 'ancre', cible: 'journal' });
  assert.equal(SS.lienDeZone('piles').vue, 'accueil');
  const s = lire('src/views/systeme.jsx');
  for (const ancre of ['mesures', 'versions', 'modules', 'journal']) assert.ok(s.includes('data-sante="' + ancre + '"'), 'ancre ' + ancre);
  assert.ok(s.includes("window.sessionStorage.setItem('loggia-par-section', l.section)"));
  assert.ok(MONOLITHE.includes('<SystemeView hass={hass} onNav={setView} />'));
});

test('S1 — chaque alerte de la vue a sa zone ; un module se reconnaît à sa clé', () => {
  assert.deepEqual(['horsligne', 'memoire', 'temperature', 'disque', 'disque-prevision', 'sauvegarde', 'sauvegarde-lieu', 'module:zigbee'].map(SS.zoneDe),
    ['machine', 'machine', 'machine', 'disque', 'disque', 'sauvegarde', 'sauvegarde', 'modules']);
  assert.equal(SS.zoneDe('inconnue'), null);
  assert.equal(SS.zoneDe(undefined), null);
});

test('S1 — « Voir » est un bouton qui dit sa zone, et la rangée garde sa place pour les points légers', () => {
  const points = SS.pointsDeSante({ alertes: [al('disque', 'warn', 'Partition /data à 88 %')], majEnAttente: 1 });
  const vus = [];
  const m = monter(UI.PanneauPoints, { points, onVoir: (z) => vus.push(z) });
  const boutons = m.trouver(e => e.type === 'button');
  assert.equal(boutons.length, 2);
  assert.match(boutons[0].props['aria-label'], /^Voir : Partition \/data à 88 %/);
  m.appuyer(boutons[1]);
  assert.deepEqual(vus, ['maj']);
  assert.equal(monter(UI.PanneauPoints, { points: [], onVoir() {} }).arbre, null, 'rien à regarder : pas de panneau');
});

test('S1 — les piles se comptent aux clés `bat:` de la veille, pas aux autres', () => {
  assert.equal(SS.pilesASignaler(['bat:a', 'bat:b', 'coupure:onduleur', 'sauvegarde-lieu:cloud.cloud', 3]), 2);
  assert.equal(SS.pilesASignaler(undefined), 0);
});

test('S1 — un service est publié quand Home Assistant le dit ; sans lui, l’index du composant', () => {
  const idx = { services: { backup: { create_automatic: {} } } };
  assert.equal(SS.serviceDisponible({ services: { backup: { create_automatic: {} } } }, null, 'backup', 'create_automatic'), true);
  assert.equal(SS.serviceDisponible({ services: { light: {} } }, idx, 'backup', 'create_automatic'), false, 'les vivants font foi');
  assert.equal(SS.serviceDisponible({ services: {} }, idx, 'backup', 'create_automatic'), true, 'vivants vides : l’index');
  assert.equal(SS.serviceDisponible(null, idx, 'backup', 'create_automatic'), true);
  assert.equal(SS.serviceDisponible(null, null, 'backup', 'create_automatic'), false);
  assert.equal(SS.serviceDisponible(null, idx, 'backup', 'autre'), false);
});

/* ════════════ LA DÉMO PORTE CHAQUE POINT ════════════ */

test('la démo porte chaque point du lot : emplacements, frise, pente, journal bruyant, relance, configuration, piles', async () => {
  const d = lire('src/demo.js');
  const a = (x, m) => assert.ok(d.includes(x), m || x);
  a("if (msg && msg.type === 'backup/info') return Promise.resolve(sauvegardesDemo());");
  a("if (msg && msg.type === 'backup/agents/info')");
  a("if (msg && msg.type === 'config_entries/get')");
  a("id === 'sensor.system_monitor_disk_use_percent' && msg.period === 'day'");
  a("chemin === 'config/core/check_config'");
  a("backup: { create_automatic: { fields: [] } }");
  a("reload_config_entry: { fields: ['entry_id'] }, reload_all: { fields: [] }");
  // ASSERTION MODIFIÉE (24/12, U11, ADR 0418) : de vraies piles de la démo, que l'Accueil nomme et ouvre.
  a("'bat:sensor.pile_porte_entree'");
  a("domaine === 'backup' && service === 'create_automatic'");
  // Le détail, sur les vraies fonctions de la démo : la frise a ses trois états, la pente un verdict, le journal deux bruyantes.
  const src = d.slice(d.indexOf('const JOURS_SANS_SAUVEGARDE_DEMO'), d.indexOf('function logbookDemo'));
  assert.ok(src.includes("failed_agent_ids: sansNuage ? ['cloud.cloud'] : []"), 'la veille n’est pas partie chez Nabu Casa');
  const erreurs = d.slice(d.indexOf('function erreursDemo()'), d.indexOf('/* Les sauvegardes de la démo'));
  assert.ok(/count: 34/.test(erreurs) && /count: 15/.test(erreurs), 'deux intégrations au-dessus de dix');
});
