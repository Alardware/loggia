/* Une durée libre pour le minuteur d'une lampe (24/12, audit des utilisateurs, U15 ; ADR 0418) : le réglage de la télé, de 5 en 5 min. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, texteDe } from './crochets.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') { globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16); globalThis.cancelAnimationFrame = clearTimeout; }
register('./jsx-hooks.mjs', import.meta.url);
const { AutreDuree } = await import('../src/minuteurlibre.jsx');
// ASSERTION MODIFIÉE (31/12, ADR 0445) : le réglage est un arc, ses calculs vivent avec lui (arcduree.jsx).
const { ArcDuree, dureeSuivante } = await import('../src/arcduree.jsx');
const { AUTRE_DUREE } = await import('../src/minuteurmedia.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const bouton = (m, nom) => m.trouver(e => e.type === 'button' && (e.props['aria-label'] === nom || texteDe(e) === nom))[0];

test('fermé : un seul bouton ; ouvert : −, la durée, +, « Démarrer » — et la durée choisie part', () => {
  const parties = [];
  const m = monter(AutreDuree, { peut: true, libre: true, onDemarrer: (n) => parties.push(n) });
  assert.equal(m.trouver(e => e.type === 'button').length, 1);
  assert.equal(bouton(m, 'Autre durée').props['aria-expanded'], false);
  m.appuyer(bouton(m, 'Autre durée'));
  // ASSERTION MODIFIÉE (31/12, ADR 0445) : la durée, − et + sont dans l'arc ; lui choisit, « Démarrer » envoie.
  const arc = () => m.trouver(e => e.type === ArcDuree)[0].props;
  assert.ok(arc().minutes === 25 && bouton(m, 'Démarrer'), 'part de 25 min, comme la télé');
  const a = monter(ArcDuree, { minutes: 25, fin: 'S’éteint à 22:40', onChoisir: arc().onChoisir });
  a.appuyer(bouton(a, '5 min de plus'));
  m.rendre();
  assert.equal(arc().minutes, 30);
  assert.deepEqual(parties, [], 'choisir n’envoie rien');
  m.appuyer(bouton(m, 'Démarrer'));
  assert.deepEqual(parties, [30]);
  a.demonter(); m.demonter();
});

test('les bornes de la télé, que le serveur accepte', () => {
  assert.equal(dureeSuivante(AUTRE_DUREE.min, -1), AUTRE_DUREE.min);
  assert.equal(dureeSuivante(AUTRE_DUREE.max, 1), AUTRE_DUREE.max);
  assert.equal(dureeSuivante(60, 1), 65);
  const py = lire('custom_components/loggia/minuteurs.py');
  const max = /PAS_MAX = (\d+) \* (\d+)/.exec(py);
  assert.ok(max && AUTRE_DUREE.max <= Number(max[1]) * Number(max[2]), 'quatre heures tiennent dans ce que le serveur prend en une fois');
  assert.ok(py.includes('not isinstance(minutes, int)') && py.includes('n < 1 or n > PAS_MAX'), 'toute durée entière, pas une liste fermée');
});

test('éteinte ou un appel en vol : rien ne part', () => {
  const parties = [];
  const eteinte = monter(AutreDuree, { peut: false, libre: true, onDemarrer: (n) => parties.push(n) });
  eteinte.appuyer(bouton(eteinte, 'Autre durée'));
  assert.equal(eteinte.trouver(e => e.props && 'data-autre-duree' in e.props).length, 0);
  const m = monter(AutreDuree, { peut: true, libre: true, onDemarrer: (n) => parties.push(n) });
  m.appuyer(bouton(m, 'Autre durée'));
  m.proprietes({ peut: true, libre: false, onDemarrer: (n) => parties.push(n) });
  assert.equal(bouton(m, 'Démarrer').props['aria-disabled'], true);
  m.appuyer(bouton(m, 'Démarrer'));
  assert.deepEqual(parties, []);
  // Une lampe qui s'éteint referme le réglage.
  m.proprietes({ peut: false, libre: true, onDemarrer: () => {} });
  assert.equal(m.trouver(e => e.props && 'data-autre-duree' in e.props).length, 0);
  eteinte.demonter(); m.demonter();
});

test('la prise et l’interrupteur l’ont aussi, sous les mêmes conditions que leurs quatre durées', () => {
  // ASSERTION MODIFIÉE (31/12, ADR 0445) : chacune dit l'heure de fin avec ses mots (`finDe`).
  assert.ok(lire('src/ficheprise.jsx').includes("<AutreDuree peut={on} libre={libre} finDe={seCoupe} onDemarrer={(n) => minuteur({ type: 'loggia/minuteurs/poser', entity_id: id, minutes: n })} />"));
  assert.ok(lire('src/ficheswitch.jsx').includes('<AutreDuree peut={!mort && !eteint} libre={libre} finDe={sEteint} onDemarrer={poser} />'));
});

test('la fiche d’une lampe le pose dans sa grille de durées ; des cibles de 44 px', () => {
  const fiche = lire('src/fichelumiere.jsx');
  assert.ok(fiche.includes("<AutreDuree peut={v.on} libre={libre} onDemarrer={(n) => minuteur({ type: 'loggia/minuteurs/poser', entity_id: id, minutes: n })} />"));
  // ASSERTION MODIFIÉE (31/12, ADR 0445) : − et + sont ceux de l'arc, dans la feuille de styles.
  assert.ok(lire('src/minuteurlibre.jsx').includes('height: 44') && /\.o-arcduree-pas \{[^}]*width: 44px; height: 44px;/.test(lire('src/index.css')));
});
