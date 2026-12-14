/* Le confort par épisodes, à l'écran et dans la démo (lot K, ADR 0413, K6 et K7).
 *
 * Le serveur juge (tests/python/test_lotk_confort.py) ; l'écran règle cinq familles éteintes d'office, la fiche d'une pièce range
 * une « Annexe », et la démo montre une pièce en épisode. Ce qui compte ici : les chiffres de l'écran sont ceux du serveur, rien
 * n'est en dur côté couleur, aucun menu natif, et un enregistrement des Paramètres ne perd pas l'annexe. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confortDemo, confortPatch } from '../src/demo.js';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ecran = lire('src/views/confortepisodes.jsx');
const serveur = lire('custom_components/loggia/confort_episodes.py');

test('l’écran règle les mêmes familles que le serveur, dans le même ordre', () => {
  const py = serveur.match(/^CONFIGURABLES = \(([^)]*)\)/m)[1].split(',').map(s => s.trim().replace(/"/g, '')).filter(Boolean);
  const js = [...ecran.matchAll(/\{ id: '(\w+)', ico:/g)].map(m => m[1]);
  assert.deepEqual(js, py);
});

test('les seuils proposés sont ceux du serveur', () => {
  const bloc = (famille) => serveur.match(new RegExp('"' + famille + '": \\{"gravite"[\\s\\S]*?\\n    \\},?\\n|"' + famille + '": \\{"gravite"[^\\n]*\\n[^\\n]*\\n'))[0];
  const seuil = (famille) => Number(bloc(famille).match(/"seuil": (\d+(?:\.\d+)?)/)[1]);
  const delai = (famille) => Number(bloc(famille).match(/"delai_min": (\d+)/)[1]);
  for (const [id, s] of [['froid', 16], ['humidite', 70], ['co2', 1400], ['bruit', 70]]) {
    assert.equal(seuil(id), s, id);
    assert.match(ecran, new RegExp("id: '" + id + "'[^}]*seuil: " + s + ','), id + ' : l’écran propose ' + s);
  }
  for (const [id, d] of [['froid', 15], ['humidite', 15], ['co2', 10], ['particules', 10], ['bruit', 10]]) {
    assert.equal(delai(id), d, id);
    assert.match(ecran, new RegExp("id: '" + id + "'[^}]*delai: " + d + '[,}\\s]'), id + ' : le délai de départ est ' + d);
  }
});

test('le panneau est rendu par les veilles, sans menu natif ni couleur en dur', () => {
  assert.match(lire('src/views/veilles.jsx'), /<ConfortReglages hass=\{hass\} cardSt=\{cardSt\} \/>/);
  assert.ok(!/<select/i.test(ecran), 'jamais de <select> natif');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(ecran) && !/rgba?\(/.test(ecran), 'aucune couleur en dur : les jetons du thème');
});

test('l’écran écrit une famille à la fois, sous les droits de l’administrateur', () => {
  assert.match(ecran, /type: 'loggia\/confort\/config', patch: \{ familles: \{ \[id\]: valeurs \} \}/);
  assert.match(ecran, /useEtatServeur\(hass, 'loggia\/confort\/etat'/);
  assert.match(ecran, /cb=\{\(\) => poser\(f\.id, \{ actif: !c\.actif \}\)\}/, 'une famille s’allume par sa seule case');
});

test('une famille éteinte ne montre aucun réglage : l’interrupteur d’abord', () => {
  assert.match(ecran, /\{c\.actif && !plie && \(/);
});

test('la démo : le froid et l’humidité sont allumés, le reste éteint, et la chambre est en épisode', () => {
  const e = confortDemo();
  assert.deepEqual(Object.keys(e.config.familles), ['froid', 'humidite', 'co2', 'particules', 'bruit']);
  assert.deepEqual(Object.entries(e.config.familles).filter(([, f]) => f.actif).map(([id]) => id), ['froid', 'humidite']);
  assert.equal(e.episodes.length, 1);
  assert.equal(e.episodes[0].famille, 'humidite');
  assert.equal(e.episodes[0].texte, '78 %');
  assert.equal(e.affiche, 1);
  assert.ok(e.episodes[0].depuis < Date.now() / 1000 - 30 * 60, 'depuis plus de trente minutes');
});

test('la démo nettoie un réglage comme le serveur', () => {
  const r = confortPatch({ familles: { co2: { actif: 'oui', seuil: 'x', delai: 99999 }, bruit: { actif: true, seuil: 65, delai: 20.4 }, inconnue: { actif: true } } });
  assert.equal(r.config.familles.co2.actif, false, 'un vrai booléen allume, rien d’autre');
  assert.equal(r.config.familles.co2.seuil, null);
  assert.equal(r.config.familles.co2.delai, null);
  assert.deepEqual(r.config.familles.bruit, { actif: true, seuil: 65, delai: 20 });
  assert.ok(!('inconnue' in r.config.familles));
  const eteint = confortPatch({ familles: { humidite: { actif: false } } });
  assert.deepEqual(eteint.etat.episodes, [], 'la famille éteinte, plus d’épisode');
  confortPatch({ familles: { humidite: { actif: true }, bruit: { actif: false, seuil: null, delai: null }, co2: { actif: false } } });
});

test('la démo nomme ses pièces par lieu() : chaque nom a ses six langues', () => {
  const demo = lire('src/demo.js');
  const bloc = demo.slice(demo.indexOf('export function confortDemo'), demo.indexOf('export function confortPatch'));
  assert.ok(!/'(Salon|Chambre|Bureau)'\s*[,\]]/.test(bloc.replace(/lieu\('(Salon|Chambre|Bureau)'\)/g, '')), 'un nom de pièce passe par lieu()');
});

test('la fiche d’une pièce range « Annexe », et un enregistrement des Paramètres la garde', () => {
  const f = lire('src/fichepiece.jsx');
  assert.match(f, /const \[annexe, setAnnexe\] = useState\(!!\(cfg && cfg\.annexe === true\)\)/);
  assert.match(f, /annexe: annexe \? true : undefined/, 'jamais écrite quand elle vaut Non : la clé disparaît');
  assert.match(f, /titre=\{tr\('Annexe'\)\}/);
  const p = lire('src/views/parametres.jsx');
  assert.ok(p.includes('annexe: r.annexe === true') && p.includes('...(r.annexe === true ? { annexe: true } : {})'));
});

test('le serveur ne lit « annexe » que dans la configuration de la pièce', () => {
  assert.match(serveur, /r\.get\("annexe"\) is True/);
  assert.ok(!/annexe.*(casefold|lower)\(\)\.(startswith|endswith|find)|"garage"|"cave"|"cellier"/.test(serveur.replace(/#.*$/gm, '').replace(/"""[\s\S]*?"""/g, '')), 'aucun nom de pièce dans le code');
});
