// Les capteurs d'ouvrant (retour user du 15/09) : la carte d'avant, plus une
// illustration en filigrane — posee comme celle des plantes — qui suit l'etat.
// Pas de bouton Historique, pas de « depuis » : ce n'etait pas demande.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = MONOLITHE;
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('la carte d’un ouvrant : celle d’avant, plus le filigrane qui suit l’etat', () => {
  const c = bloc('function RoomGenericCard(', NL + 'function ');
  assert.ok(c.includes("const ouvrant = dom === 'binary_sensor' && OUVRANT_DCS.indexOf(a.device_class) >= 0;"), 'porte, fenetre, garage, ouverture, portail');
  // ASSERTION MODIFIÉE (22/11, ADR 0388) : ses maquettes du 22/11 donnent à l'ouvrant sa tuile (carteouverture.jsx, à la
  // demande) ; le dessin, porte ou vantaux, ouvert ou fermé, y vit (dessinouverture.jsx). `IlluOuvrant` reste aux rangées du groupe.
  // ASSERTION MODIFIÉE (26/12, ADR 0425) : les dessins sont en 3D ; la tuile laisse leur hauteur à la feuille, une rangée donne sa place.
  // ASSERTION MODIFIÉE (14/12, ADR 0409) : une fenêtre dont la poignée dit « basculée » se dessine inclinée (`v.bascule`).
  assert.ok(c.includes('<CarteOuvertureContent id={id} hass={hass} nom={nom} ico={ico} pile={pile} onOpen={onOpen} />')
    && readFileSync(join(RACINE, 'src', 'carteouverture.jsx'), 'utf8').includes("<DessinOuverture type={dessinOuverture(classe)} etat={v.muet ? 'muette' : v.bascule ? 'basculee' : v.ouvert ? 'ouverte' : 'fermee'} />"), 'l’illustration, fenetre ou porte, ouverte ou fermee');
  assert.ok(!c.includes("tr('Historique')") && !c.includes('depuis {d}') && !c.includes('useMinute') && !c.includes('reperOuvrant'), 'rien d’autre n’a bouge : ni bouton, ni duree, ni repere');
  assert.ok(c.includes('<Fi i="video-camera" size={15} />') && c.includes("color: direct ? icoTexte : 'var(--o-text3)'"), 'le repere de la camera est celui d’avant');
  // ASSERTION MODIFIÉE (12/11, audit) : le nom porte la classe de la grille commune (deux lignes sur la carte étroite, E6) ; il reste sans retrait.
  assert.ok(c.includes('<div className="o-gab-nom" style={RM_NAME}>{nom}</div>'), 'le nom sans retrait : le filigrane est derriere, comme la plante');
  // ASSERTION MODIFIÉE (audit du 08/12, C7) : `IlluOuvrant`, le second dessin de fenêtre, est parti ; les rangées du groupe
  // prennent le dessin de la fiche Ouvertures, `DessinOuverture`.
  assert.ok(!src.includes('function IlluOuvrant('), 'le second dessin de fenêtre est revenu');
  assert.ok(readFileSync(join(RACINE, 'src', 'fichegroupe.jsx'), 'utf8').includes("<DessinOuverture type={dessinOuverture(a.device_class)} etat={muet ? 'muette' : ouvert ? 'ouverte' : 'fermee'} hauteur={34} large={32} />"), 'les rangées du groupe');
});

test('la fiche du capteur est restee celle d’avant', () => {
  // ASSERTION MODIFIÉE (chantier Capteurs, tâche 1) : la fiche d'un capteur binaire est chargée à la demande, de son propre fichier.
  const fc = readFileSync(join(RACINE, 'src', 'fichecapteur.jsx'), 'utf8');
  const d = fc.indexOf('export function RoomBinarySheet(');
  assert.ok(d >= 0, 'la fiche d’un capteur binaire introuvable');
  const f = fc.slice(d, fc.indexOf(NL + '}', d));
  assert.ok(!f.includes('RoomActivityCard'), 'pas de journal ajoute');
  assert.ok(!src.includes('dureeDepuis'), 'plus de duree nulle part');
});

test('plus de petit carre : le coin haut droit d’un capteur montre sa pile, ou rien', () => {
  const c = bloc('function RoomGenericCard(', NL + 'function ');
  assert.ok(!c.includes("'square'"), 'le bouche-trou a disparu');
  assert.ok(c.includes("const pile = (dom === 'binary_sensor' || dom === 'sensor') && !mort ? pileDe(S, id) : null;"), 'la pile vient du capteur soeur, pour les capteurs seulement');
  assert.ok(c.includes(': pile != null ? <PileRepere n={pile} onOuvrir={ouvrable ? () => onOpen(id) : null} /> : null}'), 'la pile, sinon rien — et son clic ouvre la fiche, comme la surface qu’il recouvre');
  const p = bloc('function PileRepere(', NL + '}');
  // ASSERTIONS MODIFIÉES (chantier Capteurs, étapes 2 et 3, tâche 11 ; C32) : la glyphe et la couleur viennent de la seule règle de la maison
  // (`glyphePile`, piles.js ; `couleurPile`, attention.js) — l'ambre au seuil de la veille des piles, le rouge au critique, rien avant.
  assert.ok(p.includes('const ico = glyphePile(n);'), 'l’icone suit le niveau');
  assert.ok(p.includes("const col = couleurPile(n, 'var(--o-text3)');"), 'la couleur de la maison, comme la rangee Pile de la fiche');
});
