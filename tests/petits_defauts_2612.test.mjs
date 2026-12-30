// ───────────────────────────────────────────────────────────
// Les petits défauts des cartes (26/12, ADR 0424) : la jauge du CO₂ part de l'air du dehors, le badge d'une caméra dit vrai avec sa
// couleur, deux appareils différents n'ont pas la même icône, et aucun texte ne descend sous 11 px.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const C = await import('../src/confort.js');
const { CameraTile, tuileCamera, sousCamera, cvIcoEntite } = await import('../src/cartescustom/cartes.jsx');
const { CvCamera } = await import('../src/cartescustom/galerie.jsx');
const { iconeElectro, vueElectro } = await import('../src/electromenager.js');
const { vueAnimal } = await import('../src/animauxvue.js');
const { ICONES_ATTENTION } = await import('../src/attention.js');
const { emPhrase } = await import('../src/cartes/briques.jsx');
const { ValeurEtiquette } = await import('../src/cartes/chauffage.jsx');
const { setLoggiaState } = await import('../src/state.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const CSS = lire('src', 'index.css');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const html = (type, props) => renderToStaticMarkup(createElement(type, props));

/* ─── La jauge du CO₂ (C7) ─── */

test('la jauge du CO₂ part de l’air du dehors : une bonne pièce n’est plus collée au bord', () => {
  const pos = (v) => C.barreMesure('co2', v).pos;
  assert.ok(pos(400) <= 1, 'l’air du dehors, le début de la jauge');
  assert.ok(pos(538) > 8 && pos(538) < 12, '538 ppm : ' + pos(538));
  assert.ok(pos(612) - pos(538) > 4, 'deux bonnes pièces ne se confondent plus');
  assert.ok(pos(612) < pos(900) && pos(900) > 30 && pos(900) < 40, 'le premier palier au tiers : ' + pos(900));
  assert.ok(pos(2100) >= 99, 'au-delà, le bout de la jauge');
  const e = C.echelleMesure('co2');
  assert.deepEqual(e.reperes.map(r => r.v), [900, 1150, 1400, 1600], 'les paliers ne bougent pas');
  for (const r of e.reperes) assert.ok(r.pos > 0 && r.pos < 100, r.v + ' : dans la jauge');
  assert.deepEqual([538, 612, 1500].map(v => !!C.zoneMesure('co2', v).bon), [true, true, false], 'ni les jugements');
});

/* ─── Le badge d'une caméra (C8) ─── */

const badge = (h) => /<div class="[^"]*o-livebadge[^"]*"[^>]*>(.*?)<\/div>/.exec(h)[1];

test('« Direct » en vert et qui bat, « Hors ligne » et « Privé » en gris et immobiles', () => {
  const tuile = (c) => badge(html(CameraTile, { c: { label: 'Entrée', grad: 'none', glow: 'none', ...c } }));
  const direct = tuile({ tag: 'Direct', online: true });
  assert.match(direct, /class="o-livedot"[^>]*background:var\(--o-ok\)/, 'le direct');
  for (const c of [{ tag: 'Hors ligne', online: false }, { tag: 'Privé', online: true, prive: true }]) {
    const b = tuile(c);
    assert.ok(b.includes(c.tag) && b.includes('background:var(--o-text3)') && !b.includes('o-livedot'), c.tag + ' : ' + b);
  }
  // La sous-ligne d'une caméra hors ligne : la même couleur que son badge ; le rouge reste à la sonnette.
  assert.ok(html('div', { children: sousCamera(false, null) }).includes('var(--o-text3)'));
  assert.ok(html('div', { children: sousCamera(true, { enCours: true, genre: 'sonnette', libelle: 'On sonne' }) }).includes('var(--o-bad)'));
  assert.equal(tuileCamera({ name: 'Entrée', haid: 'camera.entree', online: false }, 0, null).online, false);
  assert.ok(lire('src', 'views', 'securite.jsx').includes("return prive ? { ...tuile, online: true, prive: true, tag: tr('Privé')"), 'la vue Sécurité');
});

test('la carte d’une vue personnelle dit la même chose, une caméra privée comprise', () => {
  const S = { 'camera.entree': { entity_id: 'camera.entree', state: 'idle', attributes: { friendly_name: 'Entrée' } }, 'camera.cour': { entity_id: 'camera.cour', state: 'unavailable', attributes: { friendly_name: 'Cour' } } };
  const carte = (id) => badge(html(CvCamera, { id, hass: { states: S } }));
  assert.ok(carte('camera.entree').includes('Direct') && carte('camera.entree').includes('o-livedot') && carte('camera.entree').includes('var(--o-ok)'));
  assert.ok(carte('camera.cour').includes('Hors ligne') && !carte('camera.cour').includes('o-livedot'));
  assert.ok(lire('src', 'cartescustom', 'galerie.jsx').includes('camPrivee(LOGGIA_INDEX,'), '« Direct » ne s’écrit pas sur une caméra dont l’objectif est fermé');
  // Le badge est posé sur une image, sombre dans tous les thèmes : son vert et son gris sont ceux de l'îlot sombre.
  assert.match(html(CvCamera, { id: 'camera.entree', hass: { states: S } }), /class="o-livebadge o-sombre"/);
});

test('le halo prend la couleur du point : vert, comme lui', () => {
  assert.ok(CSS.includes('.o-livedot::before { background: rgba(var(--o-ok-rgb), .55); opacity: 0;'));
});

/* ─── Une icône par appareil (C6) ─── */

const st = (state, attributes = {}) => ({ state: String(state), attributes });
const electro = (nom, options = ['run', 'finished'], programme = []) => {
  const c = { genre: 'electromenager', etat: 'sensor.appareil_etat', programme: programme.length ? 'sensor.appareil_programme' : null, alertes: [] };
  const S = { 'sensor.appareil_etat': st('run', { options }), 'sensor.appareil_programme': st(programme[0], { options: programme }) };
  return { c, S, nom };
};

test('chaque appareil d’électroménager a son dessin, d’après son nom puis ses programmes', () => {
  const ico = (nom, prog) => { const e = electro(nom, undefined, prog); return iconeElectro(e.c, e.S, e.nom); };
  for (const [nom, attendu] of [['Lave-linge', 'washer'], ['Sèche-linge', 'dryer'], ['Lave-vaisselle', 'dishwasher'], ['Four', 'oven'], ['Réfrigérateur', 'fridge'], ['Machine à café', 'coffee-machine'],
    ['Micro-ondes', 'microwave'], ['Hotte', 'hood'], ['Plaque de cuisson', 'cooktop'],
    ['Waschmaschine', 'washer'], ['Geschirrspüler', 'dishwasher'], ['Backofen', 'oven'], ['Wasdroger', 'dryer'], ['Forno', 'oven'], ['Horno', 'oven'], ['Piekarnik', 'oven'], ['Zmywarka', 'dishwasher']]) {
    assert.equal(ico(nom), attendu, nom);
  }
  // Un nom qui ne dit rien : ce que l'appareil publie. « washer » se cache dans « dishwasher ».
  assert.equal(ico('Bosch série 6', ['dishcare_dishwasher_program_eco_50']), 'dishwasher');
  assert.equal(ico('Miele', ['laundry_care_washer_program_cotton']), 'washer');
  assert.equal(ico('Miele', ['laundry_care_dryer_program_mix']), 'dryer');
  assert.equal(ico('Siemens', ['cooking_oven_program_heating_mode_pre_heating']), 'oven');
  assert.equal(ico('Appareil'), 'soap', 'ce qu’on ne reconnaît pas garde l’icône de la famille');
  assert.equal(ico('Four', ['dishcare_dishwasher_program_eco_50']), 'oven', 'le nom d’abord : c’est le foyer qui l’a écrit');
  const e = electro('Sèche-linge');
  assert.equal(vueElectro({ ...e, maintenant: Date.now() }).icone, 'dryer', 'la carte et la popup la lisent au même endroit');
});

test('la litière, la fontaine et le distributeur ont chacun la leur ; l’arrivée d’eau garde ses vagues', () => {
  const litiere = vueAnimal({ c: { genre: 'litiere', etat: 'sensor.l', visites: [] }, S: { 'sensor.l': st('idle') } });
  const fontaine = vueAnimal({ c: { genre: 'fontaine', pompe: 'switch.f' }, S: { 'switch.f': st('on') } });
  assert.deepEqual([litiere.icone, fontaine.icone], ['inbox', 'glass']);
  assert.deepEqual([ICONES_ATTENTION.litiere, ICONES_ATTENTION.fontaine], ['inbox', 'glass'], 'dans « À surveiller » aussi');
  assert.equal(new Set(['paw', 'water', litiere.icone, fontaine.icone]).size, 4);
});

test('une sirène, un programme et un radiateur ne sont plus trois éclairs', () => {
  assert.equal(cvIcoEntite('siren', 'siren.interieure', st('off'), 'Sirène intérieure'), 'bell-ring');
  assert.equal(cvIcoEntite('switch', 'switch.schedule_bureau', st('on', { icon: 'mdi:calendar-clock' }), 'Planning radiateur bureau'), 'calendar-clock', 'un programme, même s’il nomme un radiateur');
  assert.equal(cvIcoEntite('schedule', 'schedule.semaine', st('on'), 'Semaine'), 'calendar-clock');
  assert.equal(cvIcoEntite('switch', 'switch.radiateur_salon', st('on'), 'Radiateur salon'), 'radiator');
  assert.equal(cvIcoEntite('switch', 'switch.sirene_garage', st('off'), 'Sirène garage'), 'bell-ring');
  assert.equal(cvIcoEntite('switch', 'switch.guirlande', st('on'), 'Arrosage'), 'bolt', 'le reste ne change pas');
});

test('aucune icône dessinée ne passe par la police, qui ne la connaît pas', () => {
  // Une icône dessinée (`radiator`, ou celle que l'on choisit) ne s'affiche que par `Ico` : `Fi` ne laissait qu'un vide.
  for (const f of ['src/cartescustom/galerie.jsx', 'src/edition/galeriecartes.jsx']) assert.ok(!/<Fi i=\{(cvIcoEntite|c\.ic)/.test(lire(...f.split('/'))), f);
  const e = lire('src', 'electromenager.jsx');
  assert.ok(!/<Fi i=\{v\.icone\}/.test(e) && e.includes('<Ico name={v.icone}'), 'la carte et la popup');
});

/* ─── Aucun texte sous 11 px (C10) ─── */

/** Les règles de la carte étroite. */
const etroit = CSS.slice(CSS.indexOf('@container (width < 188px) {\n  .o-seul-large'), CSS.indexOf('\n}\n', CSS.indexOf('@container (width < 188px) {\n  .o-seul-large')));
const regle = (sel) => { const i = etroit.indexOf('\n  ' + sel + ' {'); assert.ok(i >= 0, sel); return etroit.slice(i, etroit.indexOf('}', i)); };

test('les planchers des cartes : 11 px pour la phrase, la valeur et les kWh ; l’étiquette, d’après la vraie largeur de son mot', () => {
  assert.ok(regle('.o-gab-phrase').includes('font-size: clamp(11px,'));
  assert.ok(regle('.o-gab-valeur').includes('font-size: clamp(11px,'));
  assert.ok(regle('.o-gab-valeur[data-kwh]').includes('font-size: clamp(11px,'));
  assert.ok(regle('.o-gab-etiquette').includes('font-size: clamp(8px, calc((100cqi - var(--o-reserve)) / var(--o-larg, 5)), 11px);'));
  assert.ok(CSS.includes('.o-gab-etiquette { font-size: 11px; }'), 'sur une carte large, 11 px');
  assert.ok(!CSS.includes('o-gab-pastille-mot'), 'le mot « Protégée » ne se réduit plus : le cadenas le dit');
  // Les clamp aussi (la garde de l'audit du 10/12 ne lisait que les tailles fixes) : un plancher sous 11 px s'écrit ici.
  const EXCEPTIONS = [
    '.o-gab-etiquette { font-size: clamp(8px,', // à 320 px seulement : dès 360, chaque langue a sa forme courte (29/12, ADR 0441)
  ];
  const fautes = sansCommentaires(CSS).split('\n').filter(l => [...l.matchAll(/font-size: *(?:clamp|max)\(([\d.]+)px/g)].some(m => Number(m[1]) < 11) && !EXCEPTIONS.some(x => l.includes(x)));
  assert.deepEqual(fautes, []);
  // … et les tailles choisies par un test (`etroit ? 10.5 : 12`).
  const jsx = readdirSync(join(RACINE, 'src'), { recursive: true }).map(String).filter(f => /\.jsx$/.test(f));
  const petites = jsx.flatMap(f => [...sansCommentaires(readFileSync(join(RACINE, 'src', f), 'utf8')).matchAll(/fontSize: *[\w.]+ *\? *([\d.]+) *: *([\d.]+)/g)].filter(m => Math.min(m[1], m[2]) < 11).map(m => f + ' : ' + m[0]));
  assert.deepEqual(petites, []);
});

test('une phrase longue se resserre au lieu de rapetisser : tout ce qui tenait à 10,5 px tient encore', () => {
  const m = /letter-spacing: clamp\(-([\d.]+)px, calc\(100cqi \/ var\(--o-n, 20\) - ([\d.]+)px\), 0px\)/.exec(regle('.o-gab-phrase'));
  assert.ok(m, regle('.o-gab-phrase'));
  const [serre, parLettre] = [Number(m[1]), Number(m[2])];
  assert.ok(Math.abs(parLettre - 0.58 * 11) < 0.005, 'la largeur majorée d’une lettre à 11 px');
  assert.ok(serre / 11 < 0.03, 'moins de 3 % d’em : le dessin des mots ne change pas');
  // Pour toute phrase de 0,58 em par lettre au plus, 11 px resserrés prennent au plus la place de 10,5 px.
  for (const em of [0.45, 0.5, 0.55, 0.58]) assert.ok(em * 11 - serre <= em * 10.5 + 1e-9, em + ' em');
});

test('« Consigne » tient à 11 px entre − et +, sans prendre un pixel aux boutons', () => {
  const v = html(ValeurEtiquette, { valeur: '20,5°', dit: 'Consigne', etiquette: 'Consigne' });
  assert.ok(v.includes('margin:0 calc(-1 * var(--o-pas-ecart, 0px))'), 'la valeur prend les deux écarts de 4 px, que rien n’occupe');
  assert.ok(v.includes('--o-larg:' + emPhrase('Consigne')), 'sa largeur, posée pour la feuille');
  const k = html(ValeurEtiquette, { valeur: '1,2 kWh', etiquette: 'Aujourd’hui', kwh: true });
  assert.ok(!k.includes('--o-pas-ecart'), 'les kWh d’une prise n’ont pas de bouton à droite');
  const vars = /\.o-gabarit > \* \{([^}]*)\}/.exec(etroit)[1];
  assert.ok(vars.includes('--o-reserve: calc(2 * var(--o-pas) + 2px);'), '1 px d’air de chaque côté');
  // Les boutons : 44 px dans les 142 px d'Objets à 390 px, comme avant.
  const pas = (contenu, mot = 0) => Math.min(44, Math.max(28, (contenu - 8 - Math.max(46, 6.5 * mot - 6)) / 2));
  assert.ok(vars.includes('--o-pas: clamp(28px, calc((100cqi - 8px - max(46px, 6.5px * var(--o-mot, 0) - 6px)) / 2), 44px);'), vars);
  assert.deepEqual([pas(142), pas(127)], [44, 36.5]);
  // Les étiquettes françaises, mesurées en 11 px / 700 dans la démo (26/12) : 11 px à 390 et à 360 px d'écran.
  for (const [mot, largeur] of [['Consigne', 51], ['Planning', 46.9], ['Manuel', 39.2]]) {
    assert.ok(emPhrase(mot) * 11 >= largeur, mot + ' : l’estimation majore la mesure');
    for (const contenu of [142, 127]) assert.ok((contenu - 2 * pas(contenu) - 2) / emPhrase(mot) >= 11, mot + ' à ' + contenu + ' px de contenu');
  }
  // « Vorstbeveiliging », le Hors-gel néerlandais, 88 px en 11 px / 800 pour 84 : il se resserre, et ne perd plus sa fin.
  assert.ok(/letter-spacing: clamp\(-\.3px, calc\(\(100cqi - var\(--o-reserve\)\) \/ var\(--o-n, 5\) - 6\.5px\), 0px\)/.test(regle('.o-gab-valeur')));
  assert.ok(88 - 16 * 0.3 <= 142 - 2 * pas(142, 16) - 2);
  // Un mot de mode long, en 11 px / 800 : « Frostschutz » 64,1 px, « Wyłączone » 58 — la place vient à eux.
  for (const [mot, largeur] of [['Frostschutz', 64.1], ['Wyłączone', 58], ['Hors-gel', 46.7]]) {
    for (const contenu of [142, 127]) assert.ok(contenu - 2 * pas(contenu, mot.length) - 2 >= largeur, mot + ' à ' + contenu);
  }
});

test('une prise protégée : le cadenas seul, et les kWh du jour en entier', () => {
  const p = lire('src', 'cartes', 'prise.jsx');
  assert.ok(p.includes("'--o-reserve': v.protegee ? '36px' : '54px'"), 'la pastille (26), l’écart (8), 2 px d’air');
  assert.ok(p.includes('<Fi i="lock" size={12} /></span>'), 'plus de mot dans la pastille : elle garde son nom, et sa bulle');
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
});
