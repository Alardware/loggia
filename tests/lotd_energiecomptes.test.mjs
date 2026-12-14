// Lot D (ADR 0406) : les comptes de l'énergie (src/energiecomptes.js).
//
//   C16 — la facture à ce rythme : rien avant 5 jours, « hors abonnement » quand il manque ;
//   C17 — la charge du disjoncteur : la souscription n'est jamais supposée ;
//   C18 — l'autre contrat : l'heure creuse se juge à son milieu, une plage peut passer minuit ;
//   M6  — prévu contre produit, et la fenêtre de soleil ;
//   M7  — l'amortissement : rien avant 90 jours, ni sans gain.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  projectionMois, souscriptionDecouverte, chargeDisjoncteur, plagesSaisies,
  comparerContrats, heuresPrevision, prevuContreProduit, fenetreSoleil, heuresDeCycle, amortissement,
} from '../src/energiecomptes.js';

const H = 3600e3;
const proche = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' ≠ ' + b);

test('C16 — à ce rythme : le coût ramené au mois, l’abonnement en plus, l’écart au mois dernier', () => {
  const t = new Date(2026, 3, 11).getTime(); // 11 avril, minuit : 10 jours écoulés sur 30
  const p = projectionMois({ cout: 20, abonnement: 15, coutAvant: 60, maintenant: t });
  proche(p.total, 20 / 10 * 30 + 15);
  assert.equal(p.horsAbonnement, false);
  assert.equal(p.ecart, Math.round(((75 / 75) - 1) * 100));
  const sans = projectionMois({ cout: 20, coutAvant: 50, maintenant: t });
  assert.equal(sans.horsAbonnement, true);
  assert.equal(sans.ecart, 20);
});

test('C16 — rien avant cinq jours, rien sans coût du mois', () => {
  assert.equal(projectionMois({ cout: 3, maintenant: new Date(2026, 3, 5, 23).getTime() }), null);
  assert.ok(projectionMois({ cout: 3, maintenant: new Date(2026, 3, 6, 1).getTime() }));
  assert.equal(projectionMois({ cout: null, maintenant: new Date(2026, 3, 20).getTime() }), null);
});

test('C17 — la souscription découverte : un réglage du compteur, une seule valeur, jamais une mesure', () => {
  const S = {
    'sensor.souscrite': { state: '9', attributes: { unit_of_measurement: 'kVA' } },
    'sensor.apparente': { state: '3.1', attributes: { unit_of_measurement: 'kVA', state_class: 'measurement' } },
    'sensor.va': { state: '9000', attributes: { unit_of_measurement: 'VA', state_class: 'measurement' } },
    'switch.x': { state: '9', attributes: { unit_of_measurement: 'kVA' } },
  };
  const meta = (id) => (id === 'sensor.va' ? { category: 'diagnostic' } : {});
  assert.deepEqual(souscriptionDecouverte(S, Object.keys(S), meta), { kva: 9, entite: 'sensor.va' },
    'la même valeur deux fois : elle — la dernière entité lue la porte');
  assert.equal(souscriptionDecouverte({ ...S, 'sensor.autre': { state: '12', attributes: { unit_of_measurement: 'kVA' } } }, [...Object.keys(S), 'sensor.autre'], meta), null);
  assert.equal(souscriptionDecouverte({}, [], meta), null, 'rien : rien, jamais 6 kVA');
  assert.equal(souscriptionDecouverte(S, ['sensor.souscrite'], () => ({ hidden: true })), null);
});

test('C17 — la charge : orange dès 50 %, rouge dès 80 %, bornée, rien sans souscription', () => {
  assert.deepEqual(chargeDisjoncteur(2000, 9), { pct: 22, niveau: 'ok' });
  assert.deepEqual(chargeDisjoncteur(4500, 9), { pct: 50, niveau: 'orange' });
  assert.deepEqual(chargeDisjoncteur(7200, 9), { pct: 80, niveau: 'rouge' });
  assert.deepEqual(chargeDisjoncteur(20000, 9), { pct: 100, niveau: 'rouge' });
  assert.equal(chargeDisjoncteur(4500, null), null);
  assert.equal(chargeDisjoncteur(null, 9), null);
});

test('C18 — les plages saisies, et l’heure creuse jugée à son milieu, minuit passé', () => {
  const plages = plagesSaisies('22:30-06:30; 12:00-14:00');
  assert.deepEqual(plages, [{ de: 720, a: 840 }, { de: 1350, a: 390 }]);
  assert.deepEqual(plagesSaisies(''), []);
  assert.deepEqual(plagesSaisies('n’importe quoi'), []);
  const a = (h, m = 0) => new Date(2026, 0, 10, h, m).getTime();
  // Une heure seule, payée dans les deux contrats : tous ses kWh sont creux, ou aucun.
  const heureCreuse = (t, p) => comparerContrats({ heures: [{ debut: t, kwh: 1 }], plages: p, base: 0.2, hc: 0.1, hp: 0.3 }).part === 1;
  assert.equal(heureCreuse(a(21), plages), false);
  assert.equal(heureCreuse(a(22), plages), true, 'le milieu de 22 h, 22 h 30, ouvre la plage : la moitié creuse l’emporte');
  assert.equal(heureCreuse(a(23), plages), true);
  assert.equal(heureCreuse(a(3), plages), true);
  assert.equal(heureCreuse(a(6), plages), false, '6 h 30 : la plage est finie');
  assert.equal(heureCreuse(a(13), plages), true);
});

test('C18 — deux contrats sur la même année : ramenée à un an quand elle est plus courte', () => {
  const plages = [{ de: 22 * 60, a: 6 * 60 }];
  const debut = new Date(2026, 0, 1).getTime();
  const heures = [];
  for (let i = 0; i < 24 * 73; i++) heures.push({ debut: debut + i * H, kwh: 0.5 });
  const c = comparerContrats({ heures, plages, base: 0.25, hc: 0.2, hp: 0.27, aboBase: 15, aboHcHp: 16 });
  assert.equal(c.jours, 73);
  assert.equal(c.ramene, true);
  proche(c.part, 8 / 24);
  proche(c.kwh, 0.5 * 24 * 365);
  proche(c.base, c.kwh * 0.25 + 15 * 365 / 30.44);
  proche(c.hchp, c.creux * 0.2 + (c.kwh - c.creux) * 0.27 + 16 * 365 / 30.44);
  assert.equal(c.horsAbonnement, false);
  assert.equal(c.pareil, Math.abs(c.ecart) < 0.02);
});

test('C18 — un abonnement manquant : aucun n’est compté ; un prix manquant : ce contrat est null', () => {
  const heures = [{ debut: new Date(2026, 0, 1, 23).getTime(), kwh: 1 }];
  const c = comparerContrats({ heures, plages: [{ de: 1320, a: 360 }], base: 0.25, hc: 0.2, hp: 0.27, aboBase: 15 });
  assert.equal(c.horsAbonnement, true);
  assert.equal(comparerContrats({ heures, plages: [], base: 0.25 }).hchp, null);
  assert.equal(comparerContrats({ heures: [] }), null);
});

test('M6 — les heures prévues : la somme des entrées, une par heure, en kWh', () => {
  const r = { a: { wh_hours: { '2026-06-01T10:00:00Z': 1000, '2026-06-01T11:00:00Z': 500 } }, b: { wh_hours: { '2026-06-01T10:00:00Z': 250 } } };
  assert.deepEqual(heuresPrevision(r, ['a', 'b', 'a']), [
    { debut: Date.parse('2026-06-01T10:00:00Z'), kwh: 1.25 }, { debut: Date.parse('2026-06-01T11:00:00Z'), kwh: 0.5 }]);
  assert.deepEqual(heuresPrevision(null, ['a']), []);
});

const journee = (jour, kwh = 1) => [8, 9, 10, 11, 12, 13, 14, 15, 16].map(h => ({ debut: new Date(2026, 5, jour, h).getTime(), kwh }));

test('M6 — prévu contre produit : le reste, et un statut seulement après 0,2 kWh attendus ; rien la nuit', () => {
  const heures = journee(1);
  const midi = new Date(2026, 5, 1, 12).getTime();
  assert.deepEqual(prevuContreProduit(heures, 4, midi), { reste: 5, statut: 'ligne' });
  assert.equal(prevuContreProduit(heures, 5, midi).statut, 'avance');
  assert.equal(prevuContreProduit(heures, 3, midi).statut, 'retard');
  assert.equal(prevuContreProduit(heures, 0, new Date(2026, 5, 1, 8, 6).getTime()).statut, null, '0,1 kWh attendu : trop tôt pour juger');
  assert.equal(prevuContreProduit(heures, 9, new Date(2026, 5, 1, 22).getTime()), null, 'la nuit, rien');
});

test('M6 — la fenêtre de soleil : la meilleure somme, l’heure en cours si moins d’un quart est passé, sinon demain', () => {
  const heures = [...journee(1).map((h, i) => ({ ...h, kwh: [0.2, 0.5, 1, 1.5, 1.6, 1.4, 1, 0.5, 0.2][i] })), ...journee(2)];
  const f = fenetreSoleil(heures, 2, new Date(2026, 5, 1, 7, 30).getTime());
  assert.deepEqual([new Date(f.debut).getHours(), new Date(f.fin).getHours(), f.demain], [11, 13, false]);
  assert.equal(new Date(fenetreSoleil(heures, 2, new Date(2026, 5, 1, 11, 10).getTime()).debut).getHours(), 11, 'un quart pas encore passé');
  assert.equal(new Date(fenetreSoleil(heures, 2, new Date(2026, 5, 1, 11, 20).getTime()).debut).getHours(), 12);
  const soir = fenetreSoleil(heures, 3, new Date(2026, 5, 1, 19).getTime());
  assert.equal(soir.demain, true);
  assert.equal(fenetreSoleil(journee(1, 0.1), 2, new Date(2026, 5, 1, 7).getTime()), null, 'sous 1 kWh, pas de conseil');
});

test('M6 — la durée d’un cycle : la médiane, de 1 à 4 heures, deux sans cycle connu', () => {
  const c = (h) => ({ debut: '2026-06-01T08:00:00Z', fin: new Date(Date.parse('2026-06-01T08:00:00Z') + h * H).toISOString() });
  assert.equal(heuresDeCycle([]), 2);
  assert.equal(heuresDeCycle([c(2.5), c(2.6), c(1)]), 3);
  assert.equal(heuresDeCycle([c(9)]), 4);
  assert.equal(heuresDeCycle([c(0.3)]), 1);
});

test('M7 — l’amortissement : la part remboursée, l’année, rien avant 90 jours ni sans gain', () => {
  const mois = Array.from({ length: 24 }, () => ({ prod: 300, export: 100 }));
  const t = new Date(2026, 5, 15).getTime();
  const a = amortissement({ mois, jours: 730, cout: 9000, prixAchat: 0.25, prixVente: 0.1, maintenant: t });
  // Un mois : 200 kWh autoconsommés à 0,25 + 100 revendus à 0,10 = 60 ; 24 mois = 1 440 ; un an = 720.
  proche(a.gainAn, 720);
  proche(a.part, 1440 / 9000);
  assert.equal(a.annee, new Date(t + (9000 - 1440) / 720 * 365.25 * 864e5).getFullYear());
  proche(a.autoconso, 2 / 3);
  assert.equal(amortissement({ mois, jours: 60, cout: 9000, prixAchat: 0.25, maintenant: t }), null);
  assert.equal(amortissement({ mois: [{ prod: 0, export: 0 }], jours: 200, cout: 9000, prixAchat: 0.25, maintenant: t }), null);
  assert.equal(amortissement({ mois, jours: 730, cout: null, prixAchat: 0.25, maintenant: t }), null);
  const fini = amortissement({ mois, jours: 730, cout: 1000, prixAchat: 0.25, prixVente: 0.1, maintenant: t });
  assert.equal(fini.part, 1);
  assert.equal(fini.annee, null);
});
