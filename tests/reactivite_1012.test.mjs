// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ce qu'on touche répond d'abord (rapidité sur appareils lents, 10/12, ADR 0397 ; guide UX, règle 48).
//
// P13a : les petits dessins sans état (icônes, glyphes, pastille de bascule, icône météo figée, texte qui bascule) ne
// se redessinent plus quand rien ne les concerne — `memo`, avec une comparaison qui lit `style` clé par clé. Jamais sur
// ce qui lit la langue ou un réglage au rendu.
// P4a : la recherche affiche la lettre tout de suite et refait sa liste sur la valeur différée ; les noms sans accents
// se préparent une fois par feuille ouverte.
// P13b : Objets montre son premier écran de cartes tout de suite, la suite par tranches ; la position gardée après un
// rechargement attend tant que la page grandit, et lâche dès que l'utilisateur bouge.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monter, horlogeFausse } from './crochets.mjs';
import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en est sorti (ADR 0282)
import { memesProps } from '../src/memes.js';
import { useParTranches } from '../src/partranches.js';

register('./jsx-hooks.mjs', import.meta.url);
// `entete.jsx` tire, au chargement, des modules qui en ont besoin (comme `prises_gestes.test.mjs`).
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const ui = lire('src', 'ui.jsx');
const entete = lire('src', 'chrome', 'entete.jsx');
const objets = lire('src', 'vues', 'objets.jsx');
const app = MONOLITHE;

test('memesProps : style comparé clé par clé, tout le reste à l’identique', () => {
  const f = () => {};
  assert.ok(memesProps({ name: 'bulb', size: 18, style: { color: 'red', opacity: 1 } }, { name: 'bulb', size: 18, style: { color: 'red', opacity: 1 } }),
    'un style écrit en ligne, neuf à chaque rendu mais pareil, ne redessine pas');
  assert.ok(memesProps({ on: true, onClick: f }, { on: true, onClick: f }));
  assert.ok(!memesProps({ name: 'bulb' }, { name: 'blinds' }), 'un autre nom redessine');
  assert.ok(!memesProps({ style: { color: 'red' } }, { style: { color: 'blue' } }), 'une autre couleur redessine');
  assert.ok(!memesProps({ style: { color: 'red' } }, { style: { color: 'red', opacity: 0.5 } }), 'une clé de style en plus redessine');
  assert.ok(!memesProps({ style: { color: 'red' } }, { style: undefined }));
  assert.ok(!memesProps({ size: 18 }, { size: 18, color: 'red' }), 'une prop en plus redessine');
  assert.ok(!memesProps({ onClick: f }, { onClick: () => {} }), 'une fonction neuve redessine : seul `style` a une comparaison à part');
  assert.ok(!memesProps({ children: { type: 'b' } }, { children: { type: 'b' } }), 'un enfant est un élément neuf : il redessine, comme avant');
});

test('P13a : cinq dessins sans état passent par `memo` et gardent un nom lisible', () => {
  const ico = lire('src', 'icones.jsx');
  const wx = lire('src', 'wxutil.jsx');
  for (const [src, decl, nom] of [
    [ico, 'export const Ico = memo(function Ico(', 'Ico'],
    [ui, 'export const Fi = memo(function Fi(', 'Fi'],
    [ui, 'export const RondBascule = memo(function RondBascule(', 'RondBascule'],
    [ui, 'export const FlipText = memo(function FlipText(', 'FlipText'],
    [wx, 'const IcoFigee = memo(function IcoFigee(', 'IcoFigee'],
  ]) {
    assert.ok(src.includes(decl), nom + ' n’est plus mémoïsé');
    const fin = src.indexOf('\n}, memesProps);\n', src.indexOf(decl));
    assert.ok(fin > 0, nom + ' : la comparaison n’est plus `memesProps`');
    assert.ok(src.slice(fin).startsWith(`\n}, memesProps);\n${nom}.displayName = '${nom}';`), nom + ' : sans `displayName`, esbuild l’appelle « ' + nom + '2 »');
  }
  // Ce qui lit la langue ou un réglage au rendu ne se mémoïse pas : un changement de langue redessine sans recharger.
  const briques = lire('src', 'accueil', 'briques.jsx');
  assert.ok(briques.includes('function Num({ v, d = 0,'), 'Num (le séparateur décimal de la langue) reste une fonction ordinaire');
  assert.ok(wx.includes('export function WeatherIco({ wx, size = 42, anime = true }) {'), 'WeatherIco (nom du temps, « Ciel animé ») reste ordinaire');
  assert.ok(lire('src', 'cartes', 'briques.jsx').includes('const GlypheCarte = ({ id,'), 'GlypheCarte (l’icône choisie) reste ordinaire');
  // ASSERTION MODIFIÉE (14/12, ADR 0408) : la pastille reçoit `onArreter` ; son `enCours` local est renommé, celui du serveur (`s.en_cours`) fait « En cours ».
  assert.ok(lire('src', 'app', 'scenarios.jsx').includes('function PastilleScenario({ s, enCours: enCoursLocal = false, onLancer, onArreter = null, dataId = null }) {'), 'PastilleScenario (tr) reste ordinaire');
});

test('P4a : la lettre s’affiche d’abord, la liste suit la valeur différée', () => {
  // ASSERTION MODIFIÉE (24/12, audit des utilisateurs, U10 ; ADR 0418) : la recherche vit dans son fichier, à la demande.
  const recherche = lire('src', 'chrome', 'recherche.jsx');
  const debut = recherche.indexOf('function SearchSheet(');
  const corps = recherche.slice(debut, recherche.indexOf('\n}\n', debut));
  assert.ok(corps.includes('const qVue = useDeferredValue(q);'));
  assert.ok(corps.includes('const nq = sansAccents(qVue.trim());'), 'la liste se refait sur la valeur différée, pas sur la frappe');
  assert.ok(corps.includes('value={q} onChange={(e) => setQ(e.target.value)}'), 'le champ, lui, suit la frappe');
  assert.ok(corps.includes('  }, [nq, hassVu, rooms, avail, customViews, droits, onNav, onFiche]);'),
    'une flèche ou un survol ne refait pas la liste ; un état neuf de la maison, si (la lampe rallumée ailleurs)');
  assert.ok(corps.includes("{tr('Aucun résultat pour « {q} »', { q: qVue })}"), 'la phrase vide dit ce que la liste cherche');
  assert.ok(corps.includes("else if (e.key === 'Enter') { e.preventDefault(); if (selIdx >= 0) results[selIdx].act(close); }"), 'Entrée agit sur la ligne qu’on voit');
  assert.ok(!/setTimeout|debounce/i.test(corps), 'pas de délai fixe : on n’attend que si l’appareil est occupé');
});

test('P4a : les noms sans accents se préparent une fois — mêmes résultats, gardés dans la feuille', async () => {
  const { appareilsRecherche } = await import('../src/chrome/recherche.jsx');
  const lampe = (id, nom, etat = 'off') => [id, { entity_id: id, state: etat, attributes: { friendly_name: nom } }];
  const hass = { states: Object.fromEntries([lampe('light.salon', 'Lampe du Séjour'), lampe('light.bureau', 'Lampe Bureau', 'on'), lampe('light.cuisine', 'Plafonnier')]) };
  const opts = { onNav: () => {}, droits: [] };
  const parNom = (liste) => liste.filter(r => /lampe/i.test(r.label));
  const sans = appareilsRecherche('lampe', hass, opts);
  const noms = new Map();
  const avec = appareilsRecherche('lampe', hass, { ...opts, noms });
  assert.deepEqual(avec.map(r => [r.cle, r.label, r.run]), sans.map(r => [r.cle, r.label, r.run]));
  // ASSERTION MODIFIÉE (24/12, U10) : le plafonnier, une lampe sans le mot dans son nom, suit les deux qui le portent.
  assert.deepEqual(parNom(avec).map(r => r.cle), ['ent:light.salon', 'ent:light.bureau']);
  assert.deepEqual(avec.map(r => r.cle), ['ent:light.salon', 'ent:light.bureau', 'ent:light.cuisine']);
  assert.equal(noms.get('Lampe du Séjour'), 'lampe du sejour', 'le nom se garde sans accents ni majuscules');
  assert.equal(noms.size, 3, 'chaque nom vu une fois');
  assert.deepEqual(appareilsRecherche('sejour', hass, { ...opts, noms }).map(r => r.cle), ['ent:light.salon'], 'la lettre suivante lit le cache');
  assert.equal(noms.size, 3);
});

test('P13b : useParTranches montre le premier écran, puis la suite à chaque tour libre', () => {
  const h = horlogeFausse();
  h.installer();
  try {
    const Grille = ({ total, cle = '', tout = false }) => useParTranches(total, { premier: 16, pas: 16, cle, tout });
    const m = monter(Grille, { total: 40, cle: 'tous' });
    assert.equal(m.arbre, 16, 'le premier écran tout de suite');
    h.avancer(0); m.rendre();
    assert.equal(m.arbre, 32, 'une tranche de plus au tour suivant');
    h.avancer(0); m.rendre();
    assert.equal(m.arbre, 40, 'jamais plus que la liste');
    assert.equal(h.attentes().length, 0, 'complète, plus rien n’attend');
    m.proprietes({ total: 40, cle: 'lumieres' });
    assert.equal(m.arbre, 16, 'un autre filtre repart de la première tranche');
    m.proprietes({ total: 40, cle: 'lumieres', tout: true });
    assert.equal(m.arbre, 40, 'en édition, tout d’un coup : on range les cartes');
    m.proprietes({ total: 40, cle: 'lumieres', tout: false });
    assert.equal(m.arbre, 40, 'quitter l’édition ne fait pas retomber la grille à sa première tranche');
    m.proprietes({ total: 40, cle: 'tous', tout: true });
    assert.equal(m.arbre, 40, 'un autre filtre en édition : tout aussi');
    m.proprietes({ total: 60, cle: 'tous', tout: false });
    assert.equal(m.arbre, 40, 'des appareils de plus après l’édition…');
    h.avancer(0); m.rendre();
    assert.equal(m.arbre, 56, '… arrivent par la tranche suivante');
    assert.equal(monter(Grille, { total: 5 }).arbre, 5, 'une liste courte n’a qu’une tranche');
  } finally { h.restaurer(); }
});

test('P13b : Objets s’affiche par tranches, l’édition et les sections de Capteurs restent entières', () => {
  // ASSERTION MODIFIÉE (squelette de la page, 21/12, suite de l'ADR 0396) : Objets importe aussi `useTenirJusquaPlein`.
  assert.ok(objets.includes("import { useParTranches, useTenirJusquaPlein } from '../partranches.js';"));
  assert.ok(objets.includes('const nMontrees = useParTranches(visibles.length, { cle: actuel, tout: edit });'));
  assert.ok(objets.includes('{visibles.slice(0, nMontrees).map(o => (edit'), 'la grille ne dessine que les tranches arrivées');
  assert.ok(objets.includes('<SectionsCapteursVive hass={hass} titre={titreFiltre} objets={visibles} cellule={cellule} />'), 'les sections de Capteurs gardent toute la liste');
  const tranches = lire('src', 'partranches.js');
  assert.ok(tranches.includes('const id = setTimeout(() => setN(x => x + pas), 0);'), 'une tranche par tour : le navigateur peint et répond entre deux');
  // Une transition recommencerait à chaque mise à jour ordinaire (la barre de lecture d'un média, trois fois par seconde) :
  // sur un téléphone lent, la tranche n'arrivait qu'à l'échéance de React, cinq secondes plus tard.
  assert.ok(!/startTransition\(/.test(tranches), 'pas de transition pour les tranches');
});

test('P13b : la position gardée attend tant que la page grandit, et lâche au premier geste', () => {
  // ASSERTION MODIFIÉE (24/12, ADR 0417) : la même attente sert le bouton Retour ; elle vit dans `reprendreHauteur` (retour.js).
  const retour = lire('src', 'retour.js');
  const bloc = retour.slice(retour.indexOf('export function reprendreHauteur('));
  assert.ok(app.includes("const cle = 'loggia-defilement';") && app.includes('const lacher = reprendreHauteur(y);'), 'le rechargement passe par elle');
  assert.ok(bloc.includes("const GESTES_LACHER = ['wheel', 'touchstart', 'keydown', 'pointerdown'];"));
  assert.ok(bloc.includes('if (!(y > 0)) return () => {};') && bloc.includes('if (fini) return;'), 'un geste de l’utilisateur arrête l’attente');
  assert.ok(bloc.includes('if (h > hauteur) { hauteur = h; essais = 0; } else essais++;'), 'une page qui grandit remet le compte à zéro');
  assert.ok(bloc.includes('if (essais > 24 || ++total > 250) { finir(); return; }'), 'quinze secondes au plus');
  assert.ok(bloc.includes('GESTES_LACHER.forEach(g => fenetre.removeEventListener(g, finir));') && bloc.includes('return finir;'), 'les écoutes partent avec l’effet');
});
