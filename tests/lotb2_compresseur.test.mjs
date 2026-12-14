/* Le compresseur d'un frigo, lié à sa prise, à l'écran (lot B2, ADR 0403, M2).
 *
 * `src/compresseur.js` écrit la carte des mesures de froid une fois la prise liée, déliée ou ses heures réglées. Ce qui compte : la
 * carte part ENTIÈRE ; une prise ne sert qu'UNE mesure ; les heures déjà réglées survivent à un nouveau choix de la même prise ; et
 * les chiffres sont ceux du serveur. Ce que l'écran garantit seul : il ne commande ni le frigo ni sa prise, et il ne parle au serveur
 * que par la configuration des veilles. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { mesureLiee, lierPrise, reglerHeures, heuresProposees, REPOS_H, MARCHE_H } from '../src/compresseur.js';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const FRIGO = { genre: 'frigo', seuil: 8, duree_min: 15, porte: '', critique: false };
const CONGELO = { genre: 'congelo', seuil: -15, duree_min: 15, porte: 'binary_sensor.porte', critique: true };

test('lier une prise ajoute ses quatre clés, avec les heures d’emblée, et garde le reste de la mesure', () => {
  const mesures = { 'sensor.frigo': FRIGO, 'sensor.congelo': CONGELO };
  const apres = lierPrise(mesures, 'sensor.frigo', 'switch.prise', 'sensor.prise_w');
  assert.deepEqual(apres['sensor.frigo'], { ...FRIGO, prise: 'switch.prise', puissance: 'sensor.prise_w', repos_h: 3, marche_h: 2 });
  assert.deepEqual(apres['sensor.congelo'], CONGELO, 'l’autre mesure ne bouge pas');
  assert.deepEqual(Object.keys(apres), ['sensor.frigo', 'sensor.congelo'], 'l’ordre des mesures est gardé');
  assert.deepEqual(mesures, { 'sensor.frigo': FRIGO, 'sensor.congelo': CONGELO }, 'la configuration reçue ne bouge pas');
});

test('une prise ne sert qu’une mesure : la lier ailleurs la retire d’ici', () => {
  const mesures = { 'sensor.frigo': { ...FRIGO, prise: 'switch.prise', puissance: 'sensor.prise_w', repos_h: 6, marche_h: 4 }, 'sensor.congelo': CONGELO };
  const apres = lierPrise(mesures, 'sensor.congelo', 'switch.prise', 'sensor.prise_w');
  assert.deepEqual(apres['sensor.frigo'], FRIGO, 'le frigo n’a plus ni prise, ni puissance, ni heures');
  assert.equal(apres['sensor.congelo'].prise, 'switch.prise');
  assert.equal(apres['sensor.congelo'].repos_h, 3, 'les heures de l’autre mesure ne suivent pas la prise');
});

test('choisir « Aucun » délie la prise de sa mesure, et d’elle seule', () => {
  const mesures = { 'sensor.frigo': { ...FRIGO, prise: 'switch.prise', puissance: 'sensor.prise_w', repos_h: 6, marche_h: 4 },
    'sensor.congelo': { ...CONGELO, prise: 'switch.autre', puissance: 'sensor.autre_w', repos_h: 3, marche_h: 2 } };
  const apres = lierPrise(mesures, '', 'switch.prise', 'sensor.prise_w');
  assert.deepEqual(apres['sensor.frigo'], FRIGO);
  assert.equal(apres['sensor.congelo'].prise, 'switch.autre', 'l’autre prise reste liée');
});

test('relier la même prise garde ses heures ; une autre prise sur la mesure les remet', () => {
  const mesures = { 'sensor.frigo': { ...FRIGO, prise: 'switch.prise', puissance: 'sensor.prise_w', repos_h: 6, marche_h: 4 } };
  const meme = lierPrise(mesures, 'sensor.frigo', 'switch.prise', 'sensor.prise_w');
  assert.deepEqual([meme['sensor.frigo'].repos_h, meme['sensor.frigo'].marche_h], [6, 4]);
  const autre = lierPrise(mesures, 'sensor.frigo', 'switch.autre', 'sensor.autre_w');
  assert.deepEqual([autre['sensor.frigo'].prise, autre['sensor.frigo'].repos_h, autre['sensor.frigo'].marche_h], ['switch.autre', 3, 2]);
});

test('lier une mesure inconnue ne crée rien', () => {
  const mesures = { 'sensor.frigo': FRIGO };
  assert.deepEqual(lierPrise(mesures, 'sensor.inconnue', 'switch.prise', 'sensor.w'), mesures);
  assert.deepEqual(lierPrise(null, 'sensor.frigo', 'switch.prise', 'sensor.w'), {});
});

test('la mesure liée à une prise se retrouve, jamais par un nom', () => {
  const mesures = { 'sensor.a': FRIGO, 'sensor.b': { ...FRIGO, prise: 'switch.p', puissance: 'sensor.w', repos_h: 3, marche_h: 2 } };
  assert.equal(mesureLiee(mesures, 'switch.p'), 'sensor.b');
  assert.equal(mesureLiee(mesures, 'switch.frigo'), '', 'une prise qui s’appelle « frigo » n’est liée à rien');
  assert.equal(mesureLiee(null, 'switch.p'), '');
});

test('régler les heures garde la carte entière et refuse ce qui n’est pas un nombre', () => {
  const mesures = { 'sensor.frigo': { ...FRIGO, prise: 'switch.p', puissance: 'sensor.w', repos_h: 3, marche_h: 2 }, 'sensor.congelo': CONGELO };
  const apres = reglerHeures(mesures, 'sensor.frigo', { repos_h: 6, marche_h: 'beaucoup', autre: 1 });
  assert.equal(apres['sensor.frigo'].repos_h, 6);
  assert.equal(apres['sensor.frigo'].marche_h, 2, 'un texte ne se pose pas');
  assert.equal('autre' in apres['sensor.frigo'], false, 'seules les heures se règlent ici');
  assert.deepEqual(apres['sensor.congelo'], CONGELO);
  assert.equal(reglerHeures(mesures, 'sensor.frigo', { repos_h: NaN })['sensor.frigo'].repos_h, 3);
});

test('les heures proposées restent triées et gardent celle qui est déjà réglée', () => {
  assert.deepEqual(heuresProposees(3), [1, 2, 3, 4, 6, 8, 12, 24]);
  assert.deepEqual(heuresProposees(5), [1, 2, 3, 4, 5, 6, 8, 12, 24], 'un réglage venu d’ailleurs ne disparaît pas de la liste');
  assert.deepEqual(heuresProposees(undefined), [1, 2, 3, 4, 6, 8, 12, 24]);
});

test('l’écran a, du serveur, les heures d’emblée et les bornes du compresseur', () => {
  const py = lire('custom_components/loggia/compresseur.py');
  assert.equal(Number(py.match(/^REPOS_H_DEFAUT = (\d+)$/m)[1]), REPOS_H);
  assert.equal(Number(py.match(/^MARCHE_H_DEFAUT = (\d+)$/m)[1]), MARCHE_H);
  const bornes = py.match(/^HEURES_BORNES = \((\d+), (\d+)\)$/m);
  const proposees = heuresProposees();
  assert.deepEqual([proposees[0], proposees[proposees.length - 1]], [Number(bornes[1]), Number(bornes[2])], 'la liste va de la borne basse à la borne haute');
});

test('la rangée est dans la fiche d’une prise qui MESURE, et se tait pour une pompe', () => {
  assert.match(lire('src/ficheprise.jsx'), /\{capteurs\.puissance && <RangeeCompresseur /);
  const f = lire('src/compresseurfiche.jsx');
  assert.match(f, /if \(!h \|\| !etat \|\| !puissance \|\| etat\.pompe\) return null;/);
  assert.match(f, /patch: \{ froid: \{ mesures: suivantes \} \}/, 'la carte part ENTIÈRE : un patch partiel effacerait les autres mesures');
  assert.match(lire('src/pompefiche.jsx'), /!puissance \|\| etat\.compresseur\) return null;/, 'une prise du frigo n’est pas une pompe');
});

test('ces écrans ne commandent ni le frigo ni sa prise, et ne parlent au serveur que par les veilles', () => {
  for (const fichier of ['src/compresseurfiche.jsx', 'src/compresseur.js', 'src/surveillancefroid.jsx']) {
    const src = lire(fichier);
    assert.doesNotMatch(src, /callService|turn_on|turn_off|\.toggle\b/, fichier);
    for (const m of src.matchAll(/type: '(loggia\/[a-z/_]+)'/g)) assert.match(m[1], /^loggia\/veilles\/(etat|config)$/, fichier);
  }
});

test('la part de marche se dit « en cours de mesure » tant qu’elle ne se chiffre pas, et « sur N h » avant 24 h pleines', () => {
  for (const fichier of ['src/compresseurfiche.jsx', 'src/surveillancefroid.jsx']) {
    const src = lire(fichier);
    assert.match(src, /part_24h == null/, fichier);
    assert.match(src, /Part de marche : en cours de mesure/, fichier);
    assert.match(src, /Part de marche : \{p\} % sur \{n\} h/, fichier);
    assert.match(src, /observe_s < (JOUR_S|24 \* 3600) - 60/, fichier);
  }
});
