/* La consommation de la maison n'est pas son achat (24/12, audit des utilisateurs, U16 et U17 ; ADR 0418).
 *
 * Un matin : 13,1 kWh « consommés », 13,1 achetés au réseau, alors que les panneaux avaient produit 0,2. Le chiffre du
 * jour était celui du compteur d'achat. Le bilan juste — achat + production − revente, + décharge − charge — se dit dès
 * que chaque pièce connue se lit ; sinon l'étiquette dit « Achat ». Jamais une « consommation » qui oublie une pièce.
 */
Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { sourcesMaison } from '../src/energieclasse.js';
import { fluxMaison, piecesMaison, bilanMaison, seriesMaison, capteurOuBilan, partNonAchetee } from '../src/energiemaison.js';
import { consoJourKwh, autosuffisance } from '../src/bilan.js';
import { bilanDuJour } from '../src/bilanjour.js';

const lire = (chemin) => readFileSync(new URL('../' + chemin, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const rond = (v) => (v == null ? v : Math.round(v * 1000) / 1000);
const PREFS = { energy_sources: [
  { type: 'grid', stat_energy_from: 'achat', stat_energy_to: 'vente' },
  { type: 'solar', stat_energy_from: 'pv' },
  { type: 'battery', stat_energy_from: 'rendu', stat_energy_to: 'stocke' },
] };
const SOLEIL = { energy_sources: PREFS.energy_sources.slice(0, 2) };
const lecteur = (o) => (id) => (id in o ? o[id] : null);

test('les compteurs du tableau Énergie, pièce par pièce — et `sourcesMaison` n’a pas changé', () => {
  assert.deepEqual(fluxMaison(PREFS), { achat: ['achat'], vente: ['vente'], prod: ['pv'], decharge: ['rendu'], charge: ['stocke'] });
  assert.deepEqual(sourcesMaison(PREFS), { plus: ['achat', 'pv', 'rendu'], moins: ['stocke', 'vente'], reseau: true });
  // L'ancien format, deux connexions sous une source ; un compteur déclaré deux fois ne compte qu'une.
  const ancien = { energy_sources: [{ type: 'grid', flow_from: [{ stat_energy_from: 'hp' }, { stat_energy_from: 'hc' }, { stat_energy_from: 'hc' }], flow_to: [{ stat_energy_to: 'v' }] }] };
  assert.deepEqual(fluxMaison(ancien), { achat: ['hp', 'hc'], vente: ['v'], prod: [], decharge: [], charge: [] });
  assert.deepEqual(fluxMaison(null), { achat: [], vente: [], prod: [], decharge: [], charge: [] });
});

test('le matin de l’audit : 13,1 achetés, 0,2 produits, rien revendu — 13,3 consommés', () => {
  const p = piecesMaison({ consoJour: 'achat', prodJour: 'pv', injectionJour: 'vente' }, SOLEIL);
  const b = bilanMaison(13.1, p, lecteur({ achat: 13.1, pv: 0.2, vente: 0 }), 'achat');
  assert.deepEqual([rond(b.kwh), b.achatSeul], [13.3, false]);
});

test('toutes les pièces : achat + production − revente + décharge − charge', () => {
  const EN = { consoJour: 'achat', prodJour: 'pv', injectionJour: 'vente', batRate: 'w_bat' };
  const p = piecesMaison(EN, PREFS);
  assert.equal(rond(bilanMaison(5, p, lecteur({ achat: 5, pv: 8, vente: 2, rendu: 1.5, stocke: 3 })).kwh), 9.5);
  // Jamais sous zéro : deux compteurs qui n'arrondissent pas pareil.
  assert.equal(bilanMaison(0, p, lecteur({ achat: 0, pv: 1, vente: 1.01, rendu: 0, stocke: 0 })).kwh, 0);
});

test('une pièce connue mais muette : l’achat, dit comme tel — pour chacune des quatre', () => {
  const EN = { consoJour: 'achat', prodJour: 'pv', injectionJour: 'vente' };
  const tout = { achat: 5, pv: 8, vente: 2, rendu: 1.5, stocke: 3 };
  for (const muette of ['pv', 'vente', 'rendu', 'stocke']) {
    const b = bilanMaison(5, piecesMaison(EN, PREFS), lecteur({ ...tout, [muette]: null }));
    assert.deepEqual(b, { kwh: 5, achatSeul: true, complet: false }, muette);
  }
  // Un onduleur sur deux muet : la production n'est pas connue en entier.
  const deux = piecesMaison({ consoJour: 'achat', prodJourParts: ['pv', 'pv2'] }, SOLEIL);
  assert.equal(bilanMaison(5, deux, lecteur({ ...tout, pv2: null })).achatSeul, true);
});

test('une pièce connue par sa puissance seule, sans compteur : l’achat aussi', () => {
  const seul = { energy_sources: [{ type: 'grid', stat_energy_from: 'achat' }] };
  const dit = (EN) => bilanMaison(5, piecesMaison({ consoJour: 'achat', ...EN }, seul), lecteur({ achat: 5, pv: 1, vente: 0 })).achatSeul;
  assert.equal(dit({ solarNow: 'w' }), true, 'des panneaux sans compteur');
  assert.equal(dit({ solarNowParts: ['w1', 'w2'] }), true);
  assert.equal(dit({ batSoc: 'niveau' }), true, 'une batterie sans compteurs');
  assert.equal(dit({ prodJour: 'pv', surplusNow: 'w' }), true, 'une revente sans compteur');
  assert.equal(dit({ prodJour: 'pv', surplusNow: 'w', injectionJour: 'vente' }), false);
});

test('sans panneaux ni batterie, l’achat EST la consommation', () => {
  const seul = { energy_sources: [{ type: 'grid', stat_energy_from: 'achat' }] };
  assert.deepEqual(bilanMaison(5, piecesMaison({ consoJour: 'achat' }, seul), lecteur({ achat: 5 })), { kwh: 5, achatSeul: false, complet: true });
  assert.deepEqual(bilanMaison(null, piecesMaison({ consoJour: 'achat' }, seul), lecteur({})), { kwh: null, achatSeul: false, complet: false }, 'muet : un tiret, pas un zéro');
});

test('un compteur désigné à la main et inconnu du tableau : peut-être déjà le total, on n’y ajoute rien', () => {
  const EN = { consoJour: 'maison', prodJour: 'pv', injectionJour: 'vente' };
  const b = bilanMaison(9, piecesMaison(EN, SOLEIL), lecteur({ maison: 9, achat: 5, pv: 6, vente: 2 }), 'maison');
  assert.deepEqual(b, { kwh: 9, achatSeul: false, complet: false }, '9 mesurés, et non 9 + 6 − 2');
  // Le même, qui vaut ce que comptent les compteurs d'achat : c'en est un.
  const c = bilanMaison(5, piecesMaison(EN, SOLEIL), lecteur({ maison: 5, achat: 5.02, pv: 6, vente: 2 }), 'maison');
  assert.deepEqual([rond(c.kwh), c.achatSeul], [9, false]);
  // Ou la somme de ses heures creuses et pleines.
  const hchp = piecesMaison({ ...EN, consoJourHc: 'hc', consoJourHp: 'hp' }, null);
  assert.equal(rond(bilanMaison(5, hchp, lecteur({ maison: 5, hc: 2, hp: 3, pv: 6, vente: 2 }), 'maison').kwh), 9);
  assert.equal(rond(bilanMaison(9, hchp, lecteur({ maison: 9, hc: 2, hp: 3, pv: 6, vente: 2 }), 'maison').kwh), 9, '9 mesurés : déjà le total');
  // Sans aucun témoin, rien n'est sûr : tel quel.
  assert.deepEqual(bilanMaison(5, piecesMaison(EN, null), lecteur({ maison: 5, pv: 6, vente: 2 }), 'maison'), { kwh: 5, achatSeul: false, complet: false });
});

// Deux jeux de compteurs d'achat qui s'écartent de 4 % (chiffres inventés) : au-delà des 2 % tolérés.
test('un seul jeu de compteurs suffit à reconnaître l’achat : 10 achetés, 4 de soleil, 1 revendu — 13', () => {
  const EN = { consoJour: 'fiche', consoJourHc: 'hc', consoJourHp: 'hp', consoHcToday: 'thc', consoHpToday: 'thp', consoReseauToday: 'total', prodJour: 'pv', injectionJour: 'vente' };
  const prefs = { energy_sources: [{ type: 'grid', stat_energy_from: 'thc' }, { type: 'grid', stat_energy_from: 'thp', stat_energy_to: 'vente' }, { type: 'solar', stat_energy_from: 'pv' }] };
  const mesures = lecteur({ fiche: 10, hc: 6, hp: 4, thc: 6, thp: 4.4, total: 10.4, pv: 4, vente: 1 });
  const b = bilanMaison(10, piecesMaison(EN, prefs), mesures, 'fiche');
  assert.deepEqual([rond(b.kwh), b.achatSeul, b.complet], [13, false, true]);
  assert.equal(partNonAchetee(b.kwh, 10), 23, 'trois kWh sur treize ne viennent pas du réseau');
  // La carte d'une vue personnalisée dit le même chiffre ; un compteur muet, et c'est l'achat, sous son nom.
  assert.equal(rond(bilanDuJour(EN, prefs, mesures).kwh), 13);
  const sansSoleil = bilanDuJour(EN, prefs, (id) => (id === 'pv' ? null : mesures(id)));
  assert.deepEqual([sansSoleil.kwh, sansSoleil.achatSeul], [10, true]);
});

test('la carte « Énergie maison » ne lit plus l’état du compteur d’achat', () => {
  const g = lire('src/cartescustom/galerie.jsx');
  assert.ok(g.includes('const jour = useBilanJour(hass, EN, energyPrefs);') && !g.includes('lit(EN.consoJour, kwhDe)'));
  assert.ok(g.includes("tuile(jour.achatSeul ? tr('Achat du jour') : tr(\"Aujourd'hui\"), jour.kwh != null ? decMax(jour.kwh, 1) + ' kWh' : null)"));
});

test('l’exemple de la galerie garde son total du jour : son compteur dit sa remise à zéro', () => {
  assert.ok(/'sensor\.biblio_conso_jour': s\(7\.4, \{[^}]*last_reset: new Date\(/.test(lire('src/cartescustom/galerie.jsx')));
});

test('heures creuses et pleines, ou le total du réseau : des achats, sans rien demander au tableau', () => {
  for (const EN of [{ consoJourHc: 'hc', consoJourHp: 'hp' }, { consoHcToday: 'hc', consoHpToday: 'hp' }, { consoReseauToday: 'r' }]) {
    const p = piecesMaison({ ...EN, prodJour: 'pv', injectionJour: 'vente' }, null);
    assert.equal(rond(bilanMaison(5, p, lecteur({ hc: 2, hp: 3, r: 5, pv: 3, vente: 1 })).kwh), 7);
  }
});

test('plusieurs connexions du tableau : leur somme, si toutes se lisent', () => {
  assert.equal(consoJourKwh({ parts: 6 }), 6);
  assert.equal(consoJourKwh({ jour: 4, parts: 6 }), 4, 'la fiche d’abord');
  assert.equal(consoJourKwh({ hc: 2, hpMuet: true, parts: 6 }), 6);
  assert.equal(consoJourKwh({ reseau: 5, parts: 6 }), 5);
  assert.equal(consoJourKwh({ parts: null }), null);
});

test('l’autosuffisance : avec une batterie, elle suit le bilan ; sans, les deux calculs tombent d’accord', () => {
  assert.equal(partNonAchetee(8, 4), 50);
  assert.equal(partNonAchetee(6, 0), 100);
  assert.equal(partNonAchetee(4, 5), 0, 'la batterie se charge au réseau : jamais négatif');
  assert.equal(partNonAchetee(0, 0), null);
  for (const [achat, prod, vente] of [[5, 8, 2], [13.1, 0.2, 0], [0, 4, 1], [3, 0, 0]]) assert.equal(partNonAchetee(achat + prod - vente, achat), autosuffisance(prod, achat, vente));
});

test('une période : la même règle, case par case, et le total avec elle', () => {
  const p = piecesMaison({ consoJour: 'achat', prodJour: 'pv', injectionJour: 'vente' }, SOLEIL);
  const b = seriesMaison({ achat: [1, 2, null, 0.5], pv: [null, 1, 3, 2], vente: [0, 0.5, 1, 2.6] }, p);
  assert.deepEqual(b.valeurs.map(rond), [1, 2.5, null, 0], 'sans achat lu, pas de case ; jamais sous zéro');
  assert.equal(rond(b.total), 3.4, 'le total ne s’écrête qu’à la fin');
  assert.deepEqual([rond(b.achat), b.achatSeul], [3.5, false]);
  // La production n'a pas une ligne sur toute la période : l'achat, dit comme tel.
  const muet = seriesMaison({ achat: [1, 2], vente: [0, 0], pv: [null, null] }, p);
  assert.deepEqual([muet.valeurs, muet.total, muet.achatSeul], [[1, 2], 3, true]);
  assert.equal(seriesMaison({ pv: [1] }, p), null, 'aucun achat lu : rien');
  // Un compteur inconnu reste tel quel, sur une période aussi — sauf s'il vaut l'achat du tableau.
  const main = piecesMaison({ consoJour: 'maison', prodJour: 'pv', injectionJour: 'vente' }, SOLEIL);
  assert.equal(seriesMaison({ maison: [4, 5], achat: [2, 3], pv: [2, 2], vente: [0, 0] }, main).total, 9);
  assert.equal(seriesMaison({ maison: [2, 3], achat: [2, 3], pv: [2, 2], vente: [0, 0] }, main).total, 9);
});

test('le capteur du mois de la fiche : gardé, sauf s’il ne compte que l’achat', () => {
  const bilan = { total: 250, achat: 180, achatSeul: false, sur: true };
  assert.deepEqual(capteurOuBilan(240, bilan), { kwh: 240, achatSeul: false }, 'il dit autre chose que l’achat : il sait mieux que nous');
  assert.deepEqual(capteurOuBilan(181, bilan), { kwh: 250, achatSeul: false }, 'il dit l’achat : le bilan');
  assert.deepEqual(capteurOuBilan(181, { ...bilan, total: 180, achatSeul: true }), { kwh: 181, achatSeul: true }, 'une pièce muette : le capteur, dit « Achat »');
  assert.deepEqual(capteurOuBilan(null, bilan), { kwh: 250, achatSeul: false });
  assert.deepEqual(capteurOuBilan(240, null), { kwh: 240, achatSeul: false });
  assert.deepEqual(capteurOuBilan(null, null), { kwh: null, achatSeul: false });
});

test('la vue : le total dit ce qu’il est, le coût reste celui de l’achat', () => {
  const vue = lire('src/views/energie.jsx');
  assert.ok(vue.includes("tr(bilanJour.achatSeul ? 'Achat du jour' : 'Consommation du jour')") || /bilanJour\.achatSeul \? tr\('Achat du jour'\) : tr\('Consommation du jour'\)/.test(vue));
  assert.ok(vue.includes('{bilanJour.kwh != null ? <Num v={bilanJour.kwh} d={1} /> : \'—\'}'));
  assert.ok(vue.includes("{ l: tr('Réseau importé'), v: dec(totalToday, 1), u: 'kWh' }"), 'l’achat reste sous son vrai nom');
  assert.ok(vue.includes('const coutJour = euroJour(EN.coutJour);'), 'le coût du jour ne change pas');
  const h = lire('src/views/energiehisto.jsx');
  assert.ok(!/v: sommeDe\(consoIds\)/.test(h) && !/totalDe\(consoIds\)/.test(h), 'l’historique ne redit pas l’achat sous « Consommation »');
  assert.equal((h.match(/seriesMaison\(/g) || []).length >= 4, true, 'historique, feuille du jour, calendrier et bilans suivent la même règle');
});

test('U17 : sous la production de l’année, plus l’économie du mois', () => {
  const h = lire('src/views/energiehisto.jsx');
  const tuile = h.slice(h.indexOf("tr('Production de l’année')"), h.indexOf("tr('Panneaux remboursés')"));
  assert.ok(tuile && !tuile.includes('économisés') && !h.includes('économisés'));
  assert.ok(h.includes("l: tr('Économie du mois'), v: '+' + dec(num(EN.ecoMois), 2)"), 'elle reste dite, sous son nom, dans la carte du tarif');
});
