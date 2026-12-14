/* Le bilan d'un départ, côté écran et côté serveur (lot B, ADR 0402 ; C3).
 *
 * `src/depart.js` (ce qui restera ouvert) et `custom_components/loggia/depart_bilan.py` (le bilan que le serveur envoie
 * au téléphone) disent la MÊME chose : une fixture commune, `tests/fixtures/depart_parite.json`, est lue par les
 * deux. Ici, l'écran la rejoue et doit retrouver l'attendu ; `tests/python/test_depart_parite.py` fait de même côté serveur.
 * Si l'un bouge sans l'autre, l'un des deux rougit. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { restesAvantDepart } from '../src/depart.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const CAS = JSON.parse(readFileSync(join(RACINE, 'tests', 'fixtures', 'depart_parite.json'), 'utf8'));

test('la fixture a de quoi couvrir les portails, les ouvrants et les serrures', () => {
  assert.ok(CAS.length >= 6, 'la fixture a maigri');
  const tout = CAS.map(c => c.attendu);
  assert.ok(tout.some(a => a.portails.length), 'aucun portail ouvert dans la fixture');
  assert.ok(tout.some(a => a.ouverts.length), 'aucun ouvrant dans la fixture');
  assert.ok(tout.some(a => a.serrures.length), 'aucune serrure dans la fixture');
});

for (const c of CAS) {
  test('l’écran rend ce que dit la fixture : ' + c.nom, () => {
    const rendu = restesAvantDepart(c.etats, {
      plateforme: (id) => c.plateformes[id] || null,
      masque: (id) => c.masques.indexOf(id) >= 0,
      voisins: (id) => c.voisins[id] || [],
      verrouille: c.verrouille,
    });
    assert.deepEqual(rendu, c.attendu);
  });
}
