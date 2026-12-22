// Ce que le plan de la maison sait d'une piece (chantier Plan de la maison, 15/12) :
// la teinte du degrade 18 → 24 °C, la mesure ancienne au-dela de 2 h, le cadenas
// du mode enfant, la projection d'une etiquette.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rgbDe, teinteDegrade, ageMesure, etatMesure, zoneDePiece, pieceProtegee, lampesDePiece, versPixels,
  SEUIL_ANCIENNE_MIN,
} from '../src/planmaison.js';

const C = { froid: [0, 0, 255], milieu: [200, 200, 200], chaud: [255, 100, 0] };

test('rgbDe lit les trois ecritures d’une couleur du theme', () => {
  assert.deepEqual(rgbDe('#89c3fe'), [137, 195, 254]);
  assert.deepEqual(rgbDe(' #abc '), [170, 187, 204]);
  assert.deepEqual(rgbDe('rgb(12, 34, 56)'), [12, 34, 56]);
  assert.deepEqual(rgbDe('rgba(1,2,3,.5)'), [1, 2, 3]);
  assert.equal(rgbDe(''), null);
  assert.equal(rgbDe('var(--o-cold)'), null);
});

test('le degrade : froid a 18 °C, neutre a 21 °C, chaud a 24 °C', () => {
  assert.equal(teinteDegrade(18, C), 'rgb(0, 0, 255)');
  assert.equal(teinteDegrade(21, C), 'rgb(200, 200, 200)');
  assert.equal(teinteDegrade(24, C), 'rgb(255, 100, 0)');
});

test('le degrade est CONTINU entre deux reperes, pas en paliers', () => {
  assert.equal(teinteDegrade(19.5, C), 'rgb(100, 100, 228)');
  assert.equal(teinteDegrade(22.5, C), 'rgb(228, 150, 100)');
  assert.notEqual(teinteDegrade(20.9, C), teinteDegrade(20.8, C));
});

test('le degrade est borne : sous 18 °C le froid, au-dela de 24 °C le chaud', () => {
  assert.equal(teinteDegrade(12, C), teinteDegrade(18, C));
  assert.equal(teinteDegrade(30, C), teinteDegrade(24, C));
});

test('sans temperature ou sans couleurs du theme : pas de teinte', () => {
  assert.equal(teinteDegrade(null, C), null);
  assert.equal(teinteDegrade('abc', C), null);
  assert.equal(teinteDegrade(20, null), null);
  assert.equal(teinteDegrade(20, { ...C, milieu: null }), null);
  assert.equal(teinteDegrade('20.5', C), teinteDegrade(20.5, C));
});

const T0 = Date.parse('2026-12-15T12:00:00Z');
const il = (min) => new Date(T0 - min * 60000).toISOString();

test('l’age d’une mesure : la plus recente des trois dates de HA', () => {
  assert.equal(ageMesure({ last_updated: il(30), last_changed: il(90) }, T0), 30);
  /* Un capteur qui redit la meme valeur : `last_reported` avance seul. */
  assert.equal(ageMesure({ last_updated: il(300), last_changed: il(300), last_reported: il(4) }, T0), 4);
  assert.equal(ageMesure({}, T0), null);
  assert.equal(ageMesure(null, T0), null);
});

test('« Mesure ancienne » : au-dela de 2 h, pas avant', () => {
  assert.equal(SEUIL_ANCIENNE_MIN, 120);
  assert.equal(etatMesure({ state: '20.1', last_updated: il(119) }, T0), 'fraiche');
  assert.equal(etatMesure({ state: '20.1', last_updated: il(120) }, T0), 'fraiche');
  assert.equal(etatMesure({ state: '20.1', last_updated: il(121) }, T0), 'ancienne');
  assert.equal(etatMesure({ state: '20.1', last_updated: il(185) }, T0), 'ancienne');
});

test('une mesure absente : pas d’etat, indisponible, ou pas un nombre', () => {
  assert.equal(etatMesure(null, T0), 'absente');
  assert.equal(etatMesure({ state: 'unavailable', last_updated: il(1) }, T0), 'absente');
  assert.equal(etatMesure({ state: 'unknown', last_updated: il(1) }, T0), 'absente');
  assert.equal(etatMesure({ state: '', last_updated: il(1) }, T0), 'absente');
});

test('la zone d’une piece : la sienne, sinon celle qui porte son nom', () => {
  const zones = [{ id: 'chambre', name: 'Chambre' }, { id: 'sdb', name: 'Salle de bain' }];
  assert.equal(zoneDePiece({ name: 'X', live: { area: 'bureau' } }, zones), 'bureau');
  assert.equal(zoneDePiece({ name: 'Salle de bain' }, zones), 'sdb');
  assert.equal(zoneDePiece({ name: 'chambre' }, zones), 'chambre');
  assert.equal(zoneDePiece({ name: 'Grenier' }, zones), null);
});

test('le cadenas : une piece dont la zone porte un profil actif du mode enfant', () => {
  const zones = [{ id: 'chambre', name: 'Chambre' }];
  const cfg = { profils: { chambre: { actif: true } } };
  assert.equal(pieceProtegee({ name: 'Chambre' }, zones, cfg), true);
  assert.equal(pieceProtegee({ name: 'Salon' }, zones, cfg), false);
  assert.equal(pieceProtegee({ name: 'Chambre' }, zones, { profils: { chambre: { actif: false } } }), false);
  assert.equal(pieceProtegee({ name: 'Chambre' }, zones, null), false);
  assert.equal(pieceProtegee({ name: 'Chambre' }, zones, { profils: {} }), false);
});

test('les lampes d’une piece : celles qui existent, et combien sont allumees', () => {
  const S = { 'light.a': { state: 'on' }, 'light.b': { state: 'off' }, 'switch.c': { state: 'on' } };
  assert.deepEqual(lampesDePiece({ live: { lights: ['light.a', 'light.b', 'switch.c', 'light.absente'] } }, S), { ids: ['light.a', 'light.b', 'switch.c'], allumees: 2 });
  assert.deepEqual(lampesDePiece({ live: {} }, S), { ids: [], allumees: 0 });
});

test('la projection d’une etiquette : le centre du cadre, les coins, rien derriere la camera', () => {
  assert.deepEqual(versPixels({ x: 0, y: 0, z: 0.5 }, 800, 600), { x: 400, y: 300 });
  assert.deepEqual(versPixels({ x: -1, y: 1, z: 0.5 }, 800, 600), { x: 0, y: 0 });
  assert.deepEqual(versPixels({ x: 1, y: -1, z: 0.5 }, 800, 600), { x: 800, y: 600 });
  assert.equal(versPixels({ x: 0, y: 0, z: 1.2 }, 800, 600), null);
  assert.equal(versPixels({ x: NaN, y: 0, z: 0.5 }, 800, 600), null);
  assert.equal(versPixels(null, 800, 600), null);
});

test('le plan reste dans son morceau : ni le boot ni l’Accueil n’importent planmaison.js', () => {
  const lire = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
  for (const f of ['App.jsx', 'accueil/dashboard.jsx', 'accueil/briques.jsx']) {
    assert.ok(!/planmaison\.js/.test(lire(f)), f + ' ne doit pas importer planmaison.js');
  }
  assert.match(lire('accueil/briques.jsx'), /lazyRecharge\(\(\) => import\('\.\.\/planpieces\.jsx'\)\)/);
});

test('le degrade suit le theme : aucune couleur en dur dans planmaison.js', () => {
  const src = readFileSync(new URL('../src/planmaison.js', import.meta.url), 'utf8');
  assert.ok(!/#[0-9a-f]{6}\b/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')));
});
