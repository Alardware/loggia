/* Partir en vacances dit qui baisse et qui ne change pas (24/12, audit des utilisateurs, U19 ; ADR 0418).
 *
 * La règle est celle du serveur (`async_evaluer` et `_evaluer_un`, chauffage.py) : le mode de la maison ne part qu'aux
 * chauffages dont le planning est ALLUMÉ, et encore, pas à un appareil injoignable, qui refroidit, que son propre
 * programme commande ou qu'un autre thermostat pilote. Le premier test la relit dans le Python : si elle change là-bas,
 * la phrase de l'écran mentirait.
 */
process.env.TZ = 'Europe/Paris';
Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

register('./jsx-hooks.mjs', import.meta.url);
const { suiviVacances, LigneSuivi } = await import('../src/barremaison.jsx');
const { maisonChauffageDemo } = await import('../src/demo.js');

const lire = (chemin) => readFileSync(new URL('../' + chemin, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TOUS = ['confort', 'confort_1', 'confort_2', 'eco', 'hors_gel', 'arret'];
const ch = (nom, o = {}) => ({ cle: nom, entite: 'climate.' + nom.toLowerCase(), nom, famille: 'thermostat', planning: true, modes: TOUS, source: 'planning', avertissements: [], ...o });
const etat = (chauffages, maison = {}, o = {}) => ({ chauffages, maison: { mode: 'planning', vacances_fin: null, absence: 'eco', vacances: 'hors_gel', ...maison }, simulation: false, plannings_allumes: true, ...o });
const texte = (e) => [...renderToStaticMarkup(createElement(LigneSuivi, { etat: e })).matchAll(/>([^<]+)</g)].map(m => m[1].replace(/&#x27;/g, '’'));

test('la règle que l’écran raconte est bien celle du serveur', () => {
  const py = lire('custom_components/loggia/chauffage.py');
  assert.ok(py.includes('if c.get("planning") and (cles is None or cle in cles):'), 'seuls les chauffages au planning allumé sont évalués');
  assert.ok(py.includes('return                                  # son planning passe par son VTherm / Better Thermostat (19/10)'));
  assert.ok(py.includes('if refroidit(c["famille"], etat):'), 'un appareil qui refroidit n’est pas touché');
  assert.ok(py.includes('if programme and cible["mode"] != "arret":'), 'son propre programme commande, sauf l’Arrêt');
  assert.ok(py.includes('if mode in ("vacances", "ete") and mode != avant and self.reprises:'), 'partir efface les reprises en main');
  assert.ok(lire('custom_components/loggia/chauffage_calcul.py').includes('return {"mode": reglage_maison(maison, regime), "source": "maison", "fin": None, "puis": None}'));
  // Les replis d'un mode que l'appareil n'a pas : la même table des deux côtés.
  const replis = lire('custom_components/loggia/chauffage_familles.py').match(/REPLIS = \{[\s\S]*?\}/)[0];
  const table = Object.fromEntries([...replis.matchAll(/"(\w+)": \(([^)]*)\)/g)].map(m => [m[1], [...m[2].matchAll(/"(\w+)"/g)].map(x => x[1])]));
  for (const mode of TOUS) for (const repli of TOUS) {
    const seul = suiviVacances(etat([ch('A', { modes: [repli] })], { vacances: mode }));
    assert.equal(seul.suivent.length, mode === repli || table[mode].includes(repli) ? 1 : 0, mode + ' sur un appareil qui n’a que ' + repli);
  }
});

test('un planning allumé suit, un planning éteint ne change pas — avec leurs noms', () => {
  const e = etat([ch('Bureau'), ch('Poêle', { planning: false }), ch('Salon', { planning: false })]);
  assert.deepEqual(suiviVacances(e), { muet: null, mode: 'hors_gel', suivent: ['Bureau'], inchanges: ['Poêle', 'Salon'], sansPlanning: true });
  assert.deepEqual(texte(e), ['1 appareil suit les Vacances, en Hors-gel : Bureau', '2 appareils ne changent pas : Poêle, Salon',
    'Sans planning allumé, un chauffage garde son réglage.']);
  // Tous au planning : une seule ligne, rien d'inquiétant à lire.
  assert.deepEqual(texte(etat([ch('Bureau'), ch('Salon')])), ['2 appareils suivent les Vacances, en Hors-gel : Bureau, Salon']);
  // Aucun au planning : cela se dit aussi.
  assert.deepEqual(texte(etat([ch('Poêle', { planning: false })], {}, { plannings_allumes: false })),
    ['Aucun appareil ne suit les Vacances.', '1 appareil ne change pas : Poêle', 'Sans planning allumé, un chauffage garde son réglage.']);
});

test('au planning, mais hors de portée : la raison suit le nom', () => {
  const e = etat([
    ch('Bureau'), ch('Chambre', { avertissements: ['injoignable'], modes: [] }), ch('Clim', { avertissements: ['refroidit'] }),
    ch('Poêle', { avertissements: ['programme_appareil'] }), ch('Granulés', { avertissements: ['puissance_fixe'] }),
  ]);
  const r = suiviVacances(e);
  assert.deepEqual(r.suivent, ['Bureau']);
  assert.deepEqual(r.inchanges, ['Chambre (appareil injoignable)', 'Clim (il refroidit)', 'Poêle (son programme)', 'Granulés (manuel)']);
  assert.equal(r.sansPlanning, false, 'aucun n’est sans planning : la phrase du planning se tait');
  // Les Vacances réglées sur l'Arrêt : l'Arrêt passe, même sous son propre programme.
  assert.deepEqual(suiviVacances(etat([ch('Poêle', { avertissements: ['programme_appareil'] })], { vacances: 'arret' })).suivent, ['Poêle']);
});

test('une reprise en main : effacée au départ, gardée pendant le séjour', () => {
  const main = ch('Salon', { source: 'main', reprise: { mode: 'confort' } });
  assert.deepEqual(suiviVacances(etat([main])).suivent, ['Salon'], 'le départ efface la reprise');
  const pendant = suiviVacances(etat([main], { mode: 'vacances' }));
  assert.deepEqual([pendant.suivent, pendant.inchanges], [[], ['Salon (reprise en main)']], 'changer la date ne l’efface pas');
});

test('un thermostat piloté par un autre ne compte pas deux fois ; un introuvable ne compte pas', () => {
  const e = etat([ch('VTherm salon', { entite: 'climate.vt' }), ch('Radiateur salon', { planning: false, avertissements: ['commande_par'], commande_par: 'climate.vt' }),
    ch('Perdu', { entite: null, avertissements: ['introuvable'] })]);
  const r = suiviVacances(e);
  assert.deepEqual([r.suivent, r.inchanges], [['VTherm salon'], []]);
});

test('un mode que l’appareil n’a pas : celui qu’il prendra se dit à côté de son nom', () => {
  const r = suiviVacances(etat([ch('Bureau'), ch('Cave', { modes: ['confort', 'eco'] })]));
  assert.deepEqual(r.suivent, ['Bureau', 'Cave (Éco)']);
});

test('« Observer sans agir », ou le moteur à l’arrêt : aucun appareil n’est promis', () => {
  assert.deepEqual(texte(etat([ch('Bureau')], {}, { simulation: true })), ['Observer sans agir : aucun appareil ne changera.']);
  assert.deepEqual(texte(etat([ch('Bureau')], {}, { demarrage: false })), ['Le planning de chauffe n’a pas démarré : il ne commande rien. Redémarrez Home Assistant.']);
  for (const vide of [null, {}, etat([])]) assert.equal(suiviVacances(vide), null);
});

test('la démo : ce que la ligne annonce est ce que le moteur fait ensuite', async () => {
  const m = maisonChauffageDemo();
  const avant = await m.ws({ type: 'loggia/chauffage/etat' });
  const r = suiviVacances(avant);
  await m.ws({ type: 'loggia/chauffage/maison', mode: 'vacances', fin: null });
  const apres = await m.ws({ type: 'loggia/chauffage/etat' });
  const parNom = Object.fromEntries(apres.chauffages.map(c => [c.nom, c]));
  assert.ok(r.suivent.length > 0 && r.inchanges.length > 0, 'la démo porte les deux cas');
  for (const nom of r.suivent) assert.ok(parNom[nom].source === 'maison' || parNom[nom].source === 'fenetre', nom + ' : ' + parNom[nom].source);
  for (const nom of r.inchanges) assert.ok(parNom[nom.replace(/ \(.*\)$/, '')].planning === false, nom);
  await m.ws({ type: 'loggia/chauffage/maison', mode: 'planning', fin: null });
});

test('la ligne se lit avant de valider : au-dessus du bouton, dans la feuille des Vacances', () => {
  const s = lire('src/barremaison.jsx');
  const feuille = s.slice(s.indexOf('function FeuilleVacances('), s.indexOf('export default function BarreMaison'));
  assert.ok(feuille.includes('<LigneSuivi etat={etat} />'));
  assert.ok(feuille.indexOf('<LigneSuivi') < feuille.indexOf("tr('Partir en vacances')"));
});
