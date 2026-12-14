/* Les seuils du lot B (ADR 0402) que le serveur et l'écran se partagent.
 *
 * La chaleur d'une pièce (C4) prévient au-dessus du seuil que le serveur connaît (`SEUIL_CHALEUR`, surveillance.py) : c'est la
 * fin de la zone « Un peu chaud » de l'écran (`PALIERS.temp`, confort.js), le début de « Chaud ». Deux chiffres, une source :
 * si l'écran déplace sa zone, le téléphone ne dit plus autre chose que ce que la jauge montre. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
const C = await import('../src/confort.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('le seuil de chaleur du téléphone est la fin de « Un peu chaud » sur la jauge', () => {
  const py = lire('custom_components/loggia/surveillance.py');
  const seuil = Number(py.match(/^SEUIL_CHALEUR = ([\d.]+)$/m)[1]);
  const zones = C.zonesMesure('temp');
  const z = zones.find(x => x.a === seuil);
  assert.ok(z, 'une zone de la jauge finit au seuil du serveur');
  assert.equal(z.de, 26, '« Un peu chaud » : de 26 au seuil');
  assert.equal(z.rgb, 'var(--o-warn-rgb)', 'ambre');
  assert.equal(z.bon, false, 'plus une zone « bonne »');
  assert.equal(z.inclus, true, 'le seuil lui-même est « Un peu chaud » : le serveur prévient au-dessus (>), pas à partir de');
  const suivante = zones[zones.indexOf(z) + 1];
  assert.equal(suivante.de, seuil, 'au-dessus du seuil commence « Chaud »');
  assert.equal(suivante.rgb, 'var(--o-warn2-rgb)', 'orange');
});

test('le froid d’un frigo n’a pas de zone à lui : ses seuils sont ceux que l’utilisateur désigne', () => {
  const py = lire('custom_components/loggia/surveillance.py');
  assert.match(py, /SEUILS_FROID = \{"frigo": 8\.0, "congelo": -15\.0\}/, 'la table des seuils par défaut');
});
