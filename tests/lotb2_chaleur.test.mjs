/* Le seuil de chaleur d'une pièce, à l'écran (lot B2, ADR 0403, C4).
 *
 * `src/chaleurpiece.js` lit et écrit la carte {pièce: seuil en °C}. Ce qui compte : la pièce prend son seuil, sinon celui de la
 * règle ; un seuil posé égal à la règle s'efface (la pièce la suit ensuite) ; la carte part ENTIÈRE ; et les chiffres sont ceux
 * du serveur — un seuil que l'écran accepte et que le serveur borne autrement ne dirait pas la même chose des deux côtés. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { seuilDePiece, seuilDeLaRegle, seuilsApres, SEUIL_CHALEUR_BORNES } from '../src/chaleurpiece.js';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('une pièce prend son seuil, sinon celui de la règle, sinon 27 °C', () => {
  const chal = { seuil: 26, seuils: { chambre: 25, bureau: 28 } };
  assert.equal(seuilDePiece(chal, 'chambre'), 25);
  assert.equal(seuilDePiece(chal, 'bureau'), 28);
  assert.equal(seuilDePiece(chal, 'salon'), 26, 'sans seuil à elle : celui de la règle');
  assert.equal(seuilDePiece({ seuils: {} }, 'salon'), 27, 'sans règle non plus : 27 °C');
  assert.equal(seuilDePiece(null, 'salon'), 27);
  assert.equal(seuilDePiece({ seuil: 26, seuils: { salon: 'chaud' } }, 'salon'), 26, 'un texte n’est pas un seuil');
  assert.equal(seuilDePiece({ seuil: 26, seuils: { salon: NaN } }, 'salon'), 26);
  assert.equal(seuilDeLaRegle({ seuil: null }), 27);
});

test('poser le seuil d’une pièce garde celui des autres : la carte part entière', () => {
  const chal = { seuil: 27, seuils: { chambre: 25 } };
  assert.deepEqual(seuilsApres(chal, 'bureau', 28), { chambre: 25, bureau: 28 });
  assert.deepEqual(seuilsApres(chal, 'chambre', 24), { chambre: 24 });
  assert.deepEqual(chal, { seuil: 27, seuils: { chambre: 25 } }, 'la configuration reçue ne bouge pas');
});

test('un seuil posé égal à celui de la règle s’efface : la pièce la suit ensuite', () => {
  const chal = { seuil: 27, seuils: { chambre: 25, bureau: 28 } };
  assert.deepEqual(seuilsApres(chal, 'bureau', 27), { chambre: 25 });
  assert.deepEqual(seuilsApres({ seuil: 26, seuils: { salon: 28 } }, 'salon', 26), {});
  assert.deepEqual(seuilsApres({ seuils: {} }, 'salon', 27), {}, 'sans règle : 27 °C est la règle');
  assert.deepEqual(seuilsApres(chal, 'salon', NaN), { chambre: 25, bureau: 28 }, 'une valeur absurde ne pose rien');
});

test('l’écran a, du serveur, le seuil par défaut et les bornes de la chaleur', () => {
  const ecran = lire('src/chaleurpiece.js');
  const py = lire('custom_components/loggia/veilles.py');
  const surv = lire('custom_components/loggia/surveillance.py');
  assert.match(py, /^SEUIL_CHALEUR_BORNES = \((\d+)\.0, (\d+)\.0\)$/m);
  const b = py.match(/^SEUIL_CHALEUR_BORNES = \((\d+)\.0, (\d+)\.0\)$/m);
  assert.deepEqual([SEUIL_CHALEUR_BORNES.min, SEUIL_CHALEUR_BORNES.max], [Number(b[1]), Number(b[2])]);
  const defaut = surv.match(/^SEUIL_CHALEUR = (\d+)\.0$/m);
  assert.ok(defaut, 'le seuil par défaut du serveur se lit');
  assert.match(ecran, new RegExp('^const SEUIL_CHALEUR = ' + defaut[1] + ';$', 'm'));
});

test('la vue envoie la carte entière, et montre une pièce du dehors comme non suivie', () => {
  const v = lire('src/views/veilles.jsx');
  assert.match(v, /enregistrer\(\{ chaleur: \{ seuils: seuilsApres\(chal, id, /);
  assert.match(v, /const suivie = exclues\.indexOf\(p\.id\) < 0 && !p\.dehors;/);
  assert.match(v, /disabled=\{!!p\.dehors\}/, 'le réglage « du dehors » vit dans la fiche de la pièce : la puce ne le défait pas');
  assert.match(v, /piecesSuivies = \(etat\.pieces \|\| \[\]\)\.filter\(p => !p\.dehors && /, 'un champ de seuil seulement pour les pièces suivies');
});
