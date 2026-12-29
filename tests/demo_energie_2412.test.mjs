// ─────────────────────────────────────────────────────────────────────────────
// La démo raconte UNE maison (24/12, audit des utilisateurs, U20 ; ADR 0418).
//
// Le mois disait 184,6 kWh en haut et 74,8 au calendrier. Toutes les tuiles et
// toutes les statistiques d'énergie sortent maintenant d'un même modèle, heure
// par heure : ici, on vérifie que les additions tombent juste, à toute heure et
// en toute saison.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maisonPrisesDemo, maisonDeLEauDemo, prefsEnergieDemo, ficheEnergieDemo } from '../src/demo.js';
import { registresDuComposant, buildIndex } from '../src/discovery.js';
import { resolveEnergy } from '../src/resolve.js';
import { piecesMaison, bilanMaison } from '../src/energiemaison.js';

/* Un jour passé dont l'heure ne dépend pas de celle du test : le modèle s'arrête à l'horloge qu'on lui donne. */
const INSTANTS = [[2026, 0, 1, 0, 25], [2026, 1, 11, 9, 5], [2026, 2, 29, 13, 10], [2026, 5, 21, 15, 40], [2026, 9, 25, 22, 0], [2026, 10, 30, 3, 0]];
const E = (id) => 'sensor.' + id;
function maison(q) {
  const quand = new Date(...q).getTime();
  const m = maisonPrisesDemo({ quand });
  const etat = (id) => Number(m.states[E(id)].state);
  const lire = (id, period, debut, fin = quand) => (m.statistiques({ type: 'recorder/statistics_during_period', statistic_ids: [E(id)], period, types: ['change'],
    start_time: new Date(debut).toISOString(), end_time: new Date(fin).toISOString() })[E(id)] || []);
  const somme = (...a) => lire(...a).reduce((n, l) => n + l.change, 0);
  return { quand, m, etat, lire, somme, minuit: new Date(q[0], q[1], q[2]).getTime(), mois: new Date(q[0], q[1], 1).getTime(), an: new Date(q[0], 0, 1).getTime() };
}
const assertPresque = (a, b, dit, marge = 0.011) => assert.ok(Math.abs(a - b) <= marge, dit + ' : ' + a + ' ≠ ' + b);

test('le jour : la tuile est la somme des heures, quelle que soit l’heure', () => {
  for (const q of INSTANTS) {
    const x = maison(q);
    for (const id of ['conso_jour', 'conso_jour_hc', 'conso_jour_hp', 'production_jour', 'solaire_est_jour', 'solaire_ouest_jour', 'injection_jour',
      'batterie_rendu', 'batterie_stocke', 'cout_du_jour', 'revente_du_jour', 'pc_bureau_jour', 'lave_vaisselle_jour']) assertPresque(x.etat(id), x.somme(id, 'hour', x.minuit), q + ' ' + id);
  }
});

test('le mois et l’année des tuiles sont ceux du calendrier', () => {
  for (const q of INSTANTS) {
    const x = maison(q);
    for (const id of ['conso_mois', 'production_mois', 'cout_du_mois', 'eco_du_mois']) assertPresque(x.etat(id), x.somme(id, 'day', x.mois), q + ' ' + id, 0.02);
    for (const id of ['conso_annee', 'production_annee']) assertPresque(x.etat(id), x.somme(id, 'month', x.an), q + ' ' + id, 0.02);
    // Les mêmes heures, comptées par jour ou par mois.
    assertPresque(x.somme('conso_annee', 'day', x.an), x.somme('conso_annee', 'month', x.an), q + ' jours et mois', 0.05);
  }
});

test('chaque heure s’équilibre : ce qui entre dans la maison en sort', () => {
  for (const q of INSTANTS) {
    const x = maison(q);
    const serie = (id) => new Map(x.lire(id, 'hour', x.quand - 40 * 864e5).map(l => [l.start, l.change]));
    const s = Object.fromEntries(['conso_jour', 'conso_jour_hc', 'conso_jour_hp', 'production_jour', 'injection_jour', 'batterie_rendu', 'batterie_stocke', 'conso_mois'].map(id => [id, serie(id)]));
    for (const [t, maisonKwh] of s.conso_mois) {
      const v = (id) => s[id].get(t);
      assertPresque(v('conso_jour') + v('production_jour') + v('batterie_rendu'), maisonKwh + v('injection_jour') + v('batterie_stocke'), new Date(t).toISOString(), 0.001);
      assertPresque(v('conso_jour'), v('conso_jour_hc') + v('conso_jour_hp'), 'creuses et pleines', 0.001);
      assert.ok(maisonKwh >= 0 && v('conso_jour') >= 0 && v('injection_jour') >= 0);
    }
  }
});

test('le coût est celui de l’achat, au prix de chaque heure', () => {
  for (const q of INSTANTS) {
    const x = maison(q);
    assertPresque(x.etat('cout_du_jour'), x.somme('conso_jour_hc', 'hour', x.minuit) * x.etat('prix_hc') + x.somme('conso_jour_hp', 'hour', x.minuit) * x.etat('prix_hp'), q + ' jour');
    assertPresque(x.etat('cout_du_mois'), x.somme('conso_jour_hc', 'day', x.mois) * x.etat('prix_hc') + x.somme('conso_jour_hp', 'day', x.mois) * x.etat('prix_hp'), q + ' mois', 0.02);
    assertPresque(x.etat('revente_du_jour'), x.etat('injection_jour') * 0.1269, q + ' revente');
  }
});

test('les appareils tiennent dans la maison, et le PC dans son tableau', () => {
  for (const q of INSTANTS) {
    const x = maison(q);
    const maisonJour = x.somme('conso_mois', 'hour', x.minuit);
    const postes = ['pc_bureau_jour', 'nas_jour', 'lave_vaisselle_jour', 'radiateur_chambre_jour', 'box_internet_jour'].reduce((n, id) => n + x.etat(id), 0);
    const classes = ['borne_energie', 'tableau_bureau_energie', 'prise_nas_zephyr_energy', 'prise_lave_vaisselle_energy', 'poele_energy'].reduce((n, id) => n + x.somme(id, 'hour', x.minuit), 0);
    assert.ok(postes <= maisonJour + 0.02, q + ' : ' + postes + ' de postes pour ' + maisonJour);
    assert.ok(classes <= maisonJour + 0.02, q + ' : ' + classes + ' classés pour ' + maisonJour);
    assert.ok(x.somme('prise_pc_bureau_atlas_energy', 'hour', x.minuit) <= x.somme('tableau_bureau_energie', 'hour', x.minuit) + 0.02, q + ' : le PC');
  }
});

test('la saison est à l’endroit : l’hiver chauffe, l’été produit', () => {
  const x = maison([2026, 11, 20, 12, 0]);
  const parMois = (id) => x.lire(id, 'month', x.an).map(l => l.change);
  const maisonM = parMois('conso_annee'), soleil = parMois('production_annee');
  assert.equal(maisonM.length, 12);
  assert.ok(maisonM[0] > maisonM[6] && soleil[6] > soleil[0]);
  // Rien après maintenant, rien d'avant le début de l'historique : une case vide dit « pas encore » (ADR 0030).
  assert.ok(x.lire('conso_annee', 'day', x.mois, x.quand + 20 * 864e5).every(l => l.start <= x.quand));
  assert.deepEqual(x.lire('conso_annee', 'month', new Date(2020, 0, 1).getTime(), new Date(2021, 0, 1).getTime()), []);
});

test('Loggia en tire « Consommation », toutes les pièces lues : le total de la maison, pas l’achat', async () => {
  const m = maisonDeLEauDemo();
  const r = await registresDuComposant({ callWS: async () => ({ index: m.index() }) });
  const e = resolveEnergy({ index: buildIndex({ ...r, states: m.states }), states: m.states, energyPrefs: prefsEnergieDemo(), userCfg: {} });
  const lire = (id) => { const n = m.states[id] ? parseFloat(m.states[id].state) : NaN; return Number.isFinite(n) ? n : null; };
  // La fiche d'abord, le tableau pour ce qu'elle ne dit pas : ce que fait `enHaids` (state.js).
  const pieces = piecesMaison({ ...e.haids, ...ficheEnergieDemo() }, prefsEnergieDemo());
  const b = bilanMaison(lire(E('conso_jour')), pieces, lire);
  assert.equal(b.achatSeul, false);
  assertPresque(b.kwh, lire(E('conso_jour')) + lire(E('production_jour')) + lire(E('batterie_rendu')) - lire(E('injection_jour')) - lire(E('batterie_stocke')), 'le bilan', 0.03);
});
