// Lot E (ADR 0407) : ce que chaque vue branche — à la demande, sans `entity_id` en dur, sans <select>, sans couleur en dur —, ce
// qui ne s'affiche que si une entité le publie, et la démo qui porte chaque cas, ses noms dans les six langues.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const NEUFS = ['src/foudre.js', 'src/aerer.js', 'src/pluieattendue.js', 'src/demain.js', 'src/lignedemain.jsx', 'src/journaljour.js', 'src/feuillejournal.jsx'];
const SANS_ENTITE = /'(sensor|switch|light|binary_sensor|weather|calendar|event|person|lock|cover)\.[a-z0-9_]+'/;

test('lot E — les nouveaux fichiers ne nomment aucune entité, n’ont ni menu natif ni couleur en dur', () => {
  for (const f of NEUFS) {
    const s = lire(f);
    assert.doesNotMatch(s, SANS_ENTITE, f + ' nomme une entité');
    assert.doesNotMatch(s, /<select\b/, f + ' : un <select> natif');
    // Une teinte vient d'un jeton du thème (`rgba(var(--o-…-rgb), …)`), jamais d'un chiffre.
    assert.doesNotMatch(s, /#[0-9a-fA-F]{3,6}\b|rgba?\(\s*\d/, f + ' : une couleur en dur');
  }
  for (const f of ['src/fichemeteo.jsx', 'src/ficheconfort.jsx', 'src/ficheplante.jsx', 'src/feuilleagenda.jsx', 'src/meteofiche.js']) {
    assert.doesNotMatch(lire(f), SANS_ENTITE, f + ' nomme une entité');
  }
});

test('C7 — le journal : un lien d’en-tête d’« En ce moment », chargé à la demande, une seule croix, des puces bleues', () => {
  const d = lire('src/accueil/dashboard.jsx');
  assert.match(d, /const JournalDuJour = lazyRecharge\(\(\) => import\('\.\.\/feuillejournal\.jsx'\)\);/);
  assert.match(d, /const railPanel = \(title, sub, tag, tagCol, rows, lien = null\) =>/);
  // Le lien se pose dans l'en-tête, après la pastille.
  assert.match(d, /const railPanel = [^]*?\{tag \? <span [^\n]*\n {16}\{lien\}\n {14}<\/div>/);
  assert.match(d, /const railMoment = railPanel\(tr\('En ce moment'\),[^]*?<JournalDuJour hass=\{dashHass\} onEntite=\{dc\.ouvrir\} \/><\/Suspense>\);/);
  const f = lire('src/feuillejournal.jsx');
  assert.equal((f.match(/<CroixFeuille \/>/g) || []).length, 1);
  assert.match(f, /type: 'logbook\/get_events', start_time: debut\.toISOString\(\), end_time: fin/);
  assert.doesNotMatch(f, /entity_ids/, 'toute la maison, sans liste d’entités');
  assert.match(f, /const iv = setInterval\(lire, 60000\);/);
  assert.match(f, /\{ \.\.\.puceHaute\(on\),/);
  assert.match(f, /aria-label=\{tr\('Journal de la journée'\)\}/);
  // Le journal ne se lit que feuille ouverte : le bouton du rail ne lit rien.
  assert.match(f, /\{ouvert && <FeuilleJournal /);
});

test('C8 — la ligne de demain se charge avec le prochain grand événement ; le calendrier des vacances est un réglage d’administrateur', () => {
  assert.match(lire('src/agendarail.jsx'), /const LigneGrand = lazyRecharge\(\(\) => import\('\.\/grandevenement\.jsx'\)\);/);
  const g = lire('src/grandevenement.jsx');
  assert.match(g, /export default function LignesAgenda\(props\) \{\n {2}return <><LigneDemain hass=\{props\.hass\} jourAuj=\{props\.jourAuj\} onOuvrir=\{props\.onOuvrir\} \/><LigneGrand \{\.\.\.props\} \/><\/>;/);
  const l = lire('src/lignedemain.jsx');
  assert.match(l, /if \(!ligne \|\| !momentDeDemain\(maintenant, d\.workdays\)\) return null;/);
  // Rien n'est commandé : `workday.check_date` ne fait que répondre.
  assert.match(l, /domain: 'workday', service: 'check_date', service_data: \{ check_date: demainIso \}, target: \{ entity_id: id \}, return_response: true/);
  assert.doesNotMatch(l, /callService\(/);
  const a = lire('src/feuilleagenda.jsx');
  assert.match(a, /function ChoixVacances\(\{ hass, cals \}\) \{\n[^]*?if \(compteOrdinaire\(hass\)\) return null;/);
  assert.match(a, /<ListeChoix /);
  assert.match(a, /cfgSet\(\{ \[CLE_VACANCES\]: v \|\| null \}\)|cfgSet\(\{ loggia_cal_vacances: v \|\| null \}\)/);
});

test('C12, C13, C14, M19, M10 — chaque fiche ne montre que ce qu’une entité publie', () => {
  const m = lire('src/fichemeteo.jsx');
  assert.match(m, /\{\(phenomenes\.length > 0 \|\| foudre\) && \(/, 'la foudre rejoint la vigilance, sans en être un point d’attention');
  assert.match(m, /const foudre = foudreProche\(S, foudreIds, impact, t\);/);
  const c = lire('src/ficheconfort.jsx');
  assert.match(c, /if \(dehorsPiece \|\| !etats\) return null;/, 'jamais dans une pièce du dehors');
  assert.match(c, /\{aerer && <div /);
  const p = lire('src/ficheplante.jsx');
  assert.match(p, /const aArroser = !!\(ecrite\.hum && ecrite\.hum\.presse && pl\.room && estDehors\(pl\.room\)\);/, 'une plante du dehors au sol sec, seulement');
  assert.match(p, /const idMeteo = aArroser \? weatherEntity\(hass\) : null;/, 'les prévisions ne se lisent que dans ce cas');
  assert.match(p, /const conseilsVus = pluie \? \[pluie\.texte, \.\.\.conseils\.slice\(1\)\] : conseils;/);
  const f = lire('src/meteofiche.js');
  assert.match(f, /\.\.\.\(rafale != null \? \{ ligne: tr\('Rafales \{n\}'/);
  assert.match(f, /const pres = nombreOuNull\(a\.pressure\);\n {2}if \(pres != null\) \{/);
  // La pluie de l'heure se périme à 20 minutes, au même endroit que la phrase.
  assert.match(lire('src/meteo.js'), /export const PERIME_PLUIE = 1200000;/);
  assert.match(lire('src/meteo.js'), /if \(maintenant > ref \+ PERIME_PLUIE \|\| debut > maintenant \+ 3600000\) return null;/);
});

test('lot E — la démo porte chaque cas, ses noms dans les six langues', () => {
  const d = lire('src/demo.js');
  // C7 : le journal de toute la maison, sans toucher à celui des prises.
  assert.match(d, /if \(msg && msg\.type === 'logbook\/get_events' && !Array\.isArray\(msg\.entity_ids\)\) return Promise\.resolve\(journalMaisonDemo\(msg, states\)\);/);
  // C8 : Holiday et Workday reconnus à leur plateforme ; la question du jour ouvré ; les deux variantes.
  assert.match(d, /\[\['calendar\.jours_feries', 'holiday', null, null\], \['binary_sensor\.jour_ouvre', 'workday', null, null\],/);
  assert.match(d, /msg\.domain === 'workday' && msg\.service === 'check_date'/);
  assert.match(d, /const VARIANTES_DEMAIN = \['ferie', 'vacances'\];/);
  assert.match(d, /\.\.\.\(VARIANTE_DEMAIN === 'vacances' \? \{ loggia_cal_vacances: 'calendar\.vacances_scolaires' \} : \{\}\),/);
  // M19, C14, C13, M10 : l'orage.
  assert.match(d, /const VARIANTES_METEO = \['orage'\];/);
  assert.match(d, /\[FOUDRE_DEMO\.compteur, 'blitzortung', 'lightning_counter', 'foudre'\], \[FOUDRE_DEMO\.distance, 'blitzortung', 'lightning_distance', 'foudre'\]/);
  assert.match(d, /\.\.\.\(VARIANTE_METEO === 'orage' \? \[\{ base: 'sensor\.tomates', name: etiquette\('Tomates'\), room: lieu\('Jardin'\) \}\] : \[\]\),/);
  assert.match(d, /varianteMeteo\(states, VARIANTE_METEO\);/);
  // C14 : la pression de la météo a son unité.
  assert.match(d, /pressure: 1014, pressure_unit: 'hPa'/);
  // C13 : la pluie de l'heure se relit toutes les cinq minutes.
  // ASSERTION MODIFIÉE (26/12, ADR 0425) : la démo pose une liste NEUVE à chaque relevé, comme Home Assistant.
  assert.match(d, /setInterval\(\(\) => \{ Object\.assign\(states, capteursMeteoFranceDemo\(\)\); el\.hass = \{ \.\.\.el\.hass, states: \{ \.\.\.states \} \}; \}, 300000\);/);
  for (const nom of ['Jours fériés', 'Jour ouvré', 'Noël', 'Fête locale', 'Vacances scolaires', 'Compteur de foudre', 'Distance de la foudre', 'Tomates']) {
    assert.match(d, new RegExp("^  '" + nom + "': \\{ en: '[^']+', de: '[^']+', nl: '[^']+', it: '[^']+', es: '[^']+', pl: '[^']+' \\},$", 'm'), nom);
  }
});

test('lot E — chaque texte du lot a sa traduction dans les six catalogues, dans un seul bloc', () => {
  const bloc = (l) => {
    const s = lire('src/langues/' + l + '.js');
    const i = s.indexOf('// Lot E (ADR 0407) — début'), j = s.indexOf('// Lot E (ADR 0407) — fin');
    assert.ok(i > 0 && j > i, l + ' : bloc du lot E introuvable');
    return [...s.slice(i, j).matchAll(/^ {2}'([^']+)': /gm)].map(m => m[1]);
  };
  const en = bloc('en');
  assert.ok(en.length >= 55);
  for (const l of ['de', 'nl', 'it', 'es', 'pl']) assert.deepEqual(bloc(l), en, l);
  // Les pluriels polonais ont leurs trois formes ; l'allemand tutoie.
  const pl = lire('src/langues/pl.js');
  assert.match(pl, /^ {2}'Vacances : retour dans \{n\} jours': \{ few: '[^']+', many: '[^']+', other: '[^']+' \},$/m);
  assert.match(pl, /^ {2}'\{n\} alertes actives': \{ few: '[^']+', many: '[^']+', other: '[^']+' \},$/m);
  assert.match(lire('src/langues/de.js'), /^ {2}'Aérez \{n\} min : \{raisons\}': 'Lüfte \{n\} Min\.: \{raisons\}',$/m);
});
