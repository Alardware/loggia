/* Les écrans du lot B (ADR 0402) : ce qu'ils posent au serveur, et ce qu'ils ne posent jamais.
 *
 * Les réglages se lisent ici dans le texte des fichiers (comme `tests/lotb_seuils.test.mjs`) : ce sont des écrans lazy, sans
 * navigateur dans la boucle. Chaque défaut que l'écran écrit est le même que celui du serveur ; chaque case « Critique » part
 * décochée ; et aucun de ces écrans ne commande l'appareil qu'il surveille. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('le frigo et le congélateur ont, à l’écran et au serveur, les mêmes seuils par défaut', () => {
  const py = lire('custom_components/loggia/surveillance.py');
  const serveur = py.match(/^SEUILS_FROID = \{"frigo": ([\d.-]+), "congelo": ([\d.-]+)\}$/m);
  const ecran = lire('src/surveillancefroid.jsx').match(/^const SEUILS_FROID = \{ frigo: ([\d.-]+), congelo: ([\d.-]+) \};$/m);
  assert.ok(serveur && ecran, 'les deux tables se lisent');
  assert.equal(Number(ecran[1]), Number(serveur[1]), 'frigo');
  assert.equal(Number(ecran[2]), Number(serveur[2]), 'congélateur');
});

test('désigner un frigo, c’est une mesure de température désignée, ordinaire, quinze minutes', () => {
  const f = lire('src/surveillancefroid.jsx');
  assert.match(f, /\{ genre: 'frigo', seuil: SEUILS_FROID\.frigo, duree_min: 15, porte: '', critique: false \}/);
  assert.match(lire('src/fichecapteur.jsx'), /device_class\) === 'temperature' && <ReglageFroid/, 'proposé à une température seulement');
});

test('la pompe se désigne depuis une prise qui MESURE, ordinaire par défaut', () => {
  assert.match(lire('src/ficheprise.jsx'), /\{capteurs\.puissance && <RangeePompe /);
  assert.match(lire('src/pompefiche.jsx'), /\{ puissance, niveau: '', critique: false \}/);
});

test('aucun de ces écrans ne commande ce qu’il surveille', () => {
  for (const f of ['src/pompefiche.jsx', 'src/surveillancefroid.jsx', 'src/onduleur.js']) {
    const src = lire(f);
    assert.doesNotMatch(src, /callService|turn_on|turn_off|\.toggle\b/, f);
    // Ils parlent au serveur par UN seul chemin : la configuration des veilles.
    for (const m of src.matchAll(/type: '(loggia\/[a-z/_]+)'/g)) assert.match(m[1], /^loggia\/veilles\/(etat|config)$/, f);
  }
});

test('la répétition d’un danger a, à l’écran et au serveur, les mêmes défauts : toutes les 5 min, 3 reprises', () => {
  assert.match(lire('src/views/parametres.jsx'), /repetition: \{ min: 5, reprises: 3 \}/);
  const py = lire('custom_components/loggia/alertes.py');
  assert.match(py, /^REPETITION_DEFAUT = \{"min": 5, "reprises": 3\}$/m);
});

test('la chaleur d’une pièce : allumée d’emblée, 27 °C, quinze minutes, et seul l’administrateur la règle', () => {
  const py = lire('custom_components/loggia/veilles.py');
  assert.match(py, /"chaleur": \{"actif": True, "seuil": surveillance\.SEUIL_CHALEUR, "duree_min": 15, "exclues": \[\], "seuils": \{\}\}/);
  assert.match(lire('custom_components/loggia/websocket_api.py'), /Commande\(WS_VEI_CONFIG, _config\(\), _PATCH, acces=ADMIN, module="veilles"\)/);
  const v = lire('src/views/veilles.jsx');
  assert.match(v, /exclues: suivie \? \[\.\.\.exclues, p\.id\] : exclues\.filter/, 'la liste part ENTIÈRE : un patch partiel effacerait les autres pièces');
});

test('le bilan du départ est allumé d’emblée et se coupe d’un geste', () => {
  const v = lire('src/views/presence.jsx');
  assert.match(v, /dep\.bilan !== false/);
  assert.match(v, /enregistrer\(\{ depart: \{ bilan: dep\.bilan === false \} \}\)/);
});

test('l’heure de fin du mode invité se pose, se retire, et se dit « plus que N min » dans les trente dernières', () => {
  const v = lire('src/views/presence.jsx');
  assert.match(v, /enregistrer\(\{ invite: \{ fin: v \} \}\)/);
  assert.match(v, /Plus que \{n\} min/);
  assert.match(v, /finMin != null && finMin > 0 && finMin <= 30/);
});

test('le seuil de charge de l’onduleur a, à l’écran et au serveur, les mêmes bornes', () => {
  const serveur = lire('custom_components/loggia/veilles.py').match(/^SEUIL_ONDULEUR_BORNES = \((\d+), (\d+)\)$/m);
  const ecran = lire('src/views/veilles.jsx').match(/^const CHARGE_ONDULEUR = \{ min: (\d+), max: (\d+) \};$/m);
  assert.ok(serveur && ecran, 'les deux bornes se lisent');
  assert.deepEqual([ecran[1], ecran[2]], [serveur[1], serveur[2]]);
});
