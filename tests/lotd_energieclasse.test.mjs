// Lot D (ADR 0406), C15 : « Qui consomme le plus » et ses fondations (src/energieclasse.js).
//
//   F1 — les appareils du tableau Énergie et leur amont : un amont inconnu ou une boucle rend l'appareil à la racine ;
//   F2 — le total de la maison, entrées moins sorties, heure par heure, jamais sous zéro ;
//   F3 — la période d'avant AU MÊME POINT ;
//   et le classement : racines seules, « Reste de… » sous un parent, « Autres, non mesuré » jamais négatif.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appareilsTableau, ajouterPrises, sourcesMaison, parTranche, sommeTranches, totalParTranche, bornesMemePoint, tendance,
  classement,
} from '../src/energieclasse.js';

const H = 3600e3;

test('F1 — les appareils du tableau, sans doublon ; un amont inconnu rend la racine', () => {
  const a = appareilsTableau({ device_consumption: [
    { stat_consumption: 'sensor.a', name: ' Lave-linge ' },
    { stat_consumption: 'sensor.a', name: 'doublon' },
    { stat_consumption: 'sensor.b', included_in_stat: 'sensor.a' },
    { stat_consumption: 'sensor.c', included_in_stat: 'sensor.inconnu' },
    { name: 'sans compteur' },
  ] });
  assert.deepEqual(a.map(x => [x.id, x.nom, x.parent]), [['sensor.a', 'Lave-linge', null], ['sensor.b', null, 'sensor.a'], ['sensor.c', null, null]]);
  assert.deepEqual(appareilsTableau(null), []);
});

test('F1 — une boucle (A dans B dans A) se coupe : on ne devine pas', () => {
  const a = appareilsTableau({ device_consumption: [
    { stat_consumption: 'sensor.a', included_in_stat: 'sensor.b' },
    { stat_consumption: 'sensor.b', included_in_stat: 'sensor.a' },
    { stat_consumption: 'sensor.s', included_in_stat: 'sensor.s' },
  ] });
  // Il reste au moins une racine, et aucun appareil n'est son propre ancêtre.
  assert.ok(a.some(x => x.parent == null));
  assert.equal(a.find(x => x.id === 'sensor.s').parent, null);
  const parId = new Map(a.map(x => [x.id, x]));
  for (const x of a) {
    const vus = new Set([x.id]);
    for (let p = x.parent; p; p = parId.get(p).parent) { assert.ok(!vus.has(p), 'boucle restée : ' + x.id); vus.add(p); }
  }
});

test('C15 — une prise dont le compteur est déjà au tableau n’est pas comptée deux fois', () => {
  const tableau = appareilsTableau({ device_consumption: [{ stat_consumption: 'sensor.pc_energy', name: 'PC' }] });
  const a = ajouterPrises(tableau, [
    { prise: 'switch.pc', energie: 'sensor.pc_energy', nom: 'Prise PC' },
    { prise: 'switch.nas', energie: 'sensor.nas_energy', nom: 'Prise NAS', puissance: 'sensor.nas_power' },
    { prise: 'switch.sans', energie: null },
  ]);
  assert.deepEqual(a.map(x => [x.id, x.nom, x.prise]), [['sensor.pc_energy', 'PC', 'switch.pc'], ['sensor.nas_energy', 'Prise NAS', 'switch.nas']]);
  assert.equal(tableau[0].prise, null, 'la liste d’origine ne bouge pas');
});

test('F2 — les compteurs de la maison : réseau (deux formats), panneaux, batterie ; le drapeau du réseau', () => {
  const ancien = sourcesMaison({ energy_sources: [
    { type: 'grid', flow_from: [{ stat_energy_from: 'sensor.hc' }, { stat_energy_from: 'sensor.hp' }], flow_to: [{ stat_energy_to: 'sensor.vente' }] },
    { type: 'solar', stat_energy_from: 'sensor.pv' },
    { type: 'battery', stat_energy_from: 'sensor.bat_out', stat_energy_to: 'sensor.bat_in' },
  ] });
  assert.deepEqual(ancien, { plus: ['sensor.bat_out', 'sensor.hc', 'sensor.hp', 'sensor.pv'], moins: ['sensor.bat_in', 'sensor.vente'], reseau: true });
  const recent = sourcesMaison({ energy_sources: [{ type: 'grid', stat_energy_from: 'sensor.achat', stat_energy_to: 'sensor.vente' }] });
  assert.deepEqual(recent, { plus: ['sensor.achat'], moins: ['sensor.vente'], reseau: true });
  assert.equal(sourcesMaison({ energy_sources: [{ type: 'solar', stat_energy_from: 'sensor.pv' }] }).reseau, false,
    'sans compteur d’achat, le total n’est pas celui de la maison');
});

test('F2 — tranche par tranche, plancher à zéro ; une tranche sans entrée n’existe pas', () => {
  const m = parTranche([{ start: 0, change: 1 }, { start: new Date(H).toISOString(), change: 0.5 }, { start: 2 * H, change: null }], 1000);
  assert.deepEqual([...m], [[0, 1000], [H, 500]]);
  assert.equal(sommeTranches(new Map()), null);
  const total = totalParTranche([new Map([[0, 2], [H, 1]])], [new Map([[0, 0.5], [H, 3], [2 * H, 9]])]);
  assert.deepEqual([...total], [[0, 1.5], [H, 0]]);
});

test('F3 — la période d’avant au même point, sans dépasser sa propre fin', () => {
  const t = new Date(2026, 2, 31, 14, 30).getTime(); // mardi 31 mars, 14 h 30
  const jour = bornesMemePoint('jour', t);
  assert.equal(jour.debut, new Date(2026, 2, 31).getTime());
  assert.equal(jour.debutAvant, new Date(2026, 2, 30).getTime());
  assert.equal(jour.finAvant, new Date(2026, 2, 30, 14, 30).getTime());
  assert.equal(jour.pas, 'hour');
  const semaine = bornesMemePoint('semaine', t);
  assert.equal(semaine.debut, new Date(2026, 2, 30).getTime(), 'la semaine commence le lundi');
  const mois = bornesMemePoint('mois', t);
  assert.equal(mois.finAvant, new Date(2026, 2, 1).getTime(), 'le 31 mars se compare au mois de février entier');
  const an = bornesMemePoint('annee', t);
  assert.equal(an.pas, 'day');
  assert.equal(an.debutAvant, new Date(2025, 0, 1).getTime());
});

test('C15 — la tendance : ±5 %, « nouveau » sans valeur avant', () => {
  assert.equal(tendance(10.6, 10), 'hausse');
  assert.equal(tendance(9.4, 10), 'baisse');
  assert.equal(tendance(10.4, 10), 'stable');
  assert.equal(tendance(3, null), 'nouveau');
  assert.equal(tendance(3, 0), 'nouveau');
  assert.equal(tendance(0, null), null);
  assert.equal(tendance(null, 3), null);
});

test('C15 — le classement : les racines, leurs enfants, « Reste de », « Autres »', () => {
  const appareils = [
    { id: 'sensor.bureau', nom: 'Bureau', parent: null }, { id: 'sensor.pc', nom: 'PC', parent: 'sensor.bureau', prise: 'switch.pc' },
    { id: 'sensor.four', nom: 'Four', parent: null }, { id: 'sensor.muet', nom: 'Muet', parent: null },
  ];
  const c = classement({
    appareils, kwh: { 'sensor.bureau': 3, 'sensor.pc': 1.2, 'sensor.four': 4 }, avant: { 'sensor.four': 2, 'sensor.bureau': 3 },
    cout: { 'sensor.bureau': 0.6, 'sensor.pc': 0.24, 'sensor.four': 0.8 }, total: 10, coutTotal: 2,
  });
  assert.deepEqual(c.lignes.map(l => l.id), ['sensor.four', 'sensor.bureau'], 'le muet ne se montre pas ; l’enfant ne se classe pas');
  const bureau = c.lignes[1];
  assert.deepEqual(bureau.enfants.map(e => e.id), ['sensor.pc']);
  assert.ok(Math.abs(bureau.reste.kwh - 1.8) < 1e-9);
  assert.ok(Math.abs(bureau.reste.cout - 0.36) < 1e-9);
  assert.equal(c.lignes[0].tendance, 'hausse');
  assert.equal(c.lignes[0].part, 0.4);
  assert.ok(Math.abs(c.autres.kwh - 3) < 1e-9);
  assert.ok(Math.abs(c.autres.cout - 0.6) < 1e-9);
});

test('C15 — « Autres » ne descend jamais sous zéro et se tait sous 5 Wh', () => {
  const appareils = [{ id: 'sensor.a', parent: null }];
  // Le total plus petit que les appareils (un compteur en retard) : le total devient la somme, rien d'autre.
  assert.equal(classement({ appareils, kwh: { 'sensor.a': 5 }, total: 3 }).autres, null);
  assert.equal(classement({ appareils, kwh: { 'sensor.a': 5 }, total: 5.002 }).autres, null);
  // Sans total : les parts se rapportent aux appareils mesurés, et pas d'« Autres ».
  const sans = classement({ appareils: [...appareils, { id: 'sensor.b', parent: null }], kwh: { 'sensor.a': 3, 'sensor.b': 1 } });
  assert.equal(sans.autres, null);
  assert.equal(sans.lignes[0].part, 0.75);
});

test('C15 — à égalité, l’identifiant départage : l’ordre ne bouge pas', () => {
  const appareils = [{ id: 'sensor.z', parent: null }, { id: 'sensor.a', parent: null }];
  const c = classement({ appareils, kwh: { 'sensor.z': 1, 'sensor.a': 1 } });
  assert.deepEqual(c.lignes.map(l => l.id), ['sensor.a', 'sensor.z']);
});
