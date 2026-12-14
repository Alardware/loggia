/* Lot H (ADR 0410), S3 : « Tout installer », un élément après l'autre, dans l'ordre.
 *
 * Ce qui est garanti ici, un test par cas :
 *  - le genre d'une mise à jour se lit à sa plateforme et, pour le cœur, à son `title` — jamais à son identifiant ni à son nom ;
 *  - l'ordre : dépôts, modules complémentaires, appareils, Superviseur, puis le cœur EN DERNIER ;
 *  - jamais deux redémarrages d'affilée : le système d'exploitation reste pour plus tard quand le cœur est là, et ferme la marche
 *    quand il est seul ;
 *  - une mise à jour déjà en cours, ou à jour, n'entre pas dans le plan ;
 *  - chaque installation est ATTENDUE avant la suivante ; la première erreur arrête tout ; une installation qui ne prend jamais
 *    est un échec, pas une attente sans fin ;
 *  - l'écran dit l'ordre avant de confirmer, puis où il en est. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR' }, configurable: true });
const O = await import('../src/ordremaj.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const maj = (id, plateforme, titre, o = {}) => ({ id, name: o.name || id, plateforme, titre: titre || null, avail: o.avail !== false, prog: o.prog === undefined ? false : o.prog });
const CORE = maj('update.cœur', 'hassio', 'Home Assistant Core', { name: 'Home Assistant Core' });
const OS = maj('update.systeme', 'hassio', 'Home Assistant Operating System', { name: 'Système' });
const SUP = maj('update.superviseur', 'hassio', 'Home Assistant Supervisor', { name: 'Superviseur' });
const MODULE = maj('update.zigbee', 'hassio', 'Zigbee2MQTT', { name: 'Zigbee' });
const MODULE_B = maj('update.esphome', 'hassio', 'ESPHome', { name: 'ESPHome' });
const FIRMWARE = maj('update.prise_firmware', 'mqtt', null, { name: 'Prise' });
const DEPOT = maj('update.carte_meteo', 'hacs', null, { name: 'Carte météo' });
const ids = (plan) => plan.etapes.map(u => u.id);

test('S3 — le genre se lit à la plateforme et au titre du cœur, jamais au nom', () => {
  assert.equal(O.genreMaj(CORE), 'core');
  assert.equal(O.genreMaj(SUP), 'superviseur');
  assert.equal(O.genreMaj(OS), 'os');
  assert.equal(O.genreMaj(MODULE), 'modules');
  assert.equal(O.genreMaj(DEPOT), 'depots');
  assert.equal(O.genreMaj(FIRMWARE), 'appareils');
  // Un nom (ou un identifiant) qui ressemble au cœur n'en fait pas un cœur : ni la plateforme ni le titre ne le disent.
  assert.equal(O.genreMaj({ id: 'update.home_assistant_core_update', name: 'Home Assistant Core', plateforme: 'mqtt', titre: null }), 'appareils');
  assert.equal(O.genreMaj({ id: 'update.home_assistant_core_update', name: 'Home Assistant Core', plateforme: 'hassio', titre: 'Mon module' }), 'modules', 'un module du Superviseur n’est pas le cœur');
});

test('S3 — l’ordre : dépôts, modules, appareils, Superviseur, puis le cœur en dernier', () => {
  const plan = O.planInstallation([CORE, FIRMWARE, SUP, MODULE_B, DEPOT, MODULE]);
  assert.deepEqual(ids(plan), ['update.carte_meteo', 'update.esphome', 'update.zigbee', 'update.prise_firmware', 'update.superviseur', 'update.cœur']);
  assert.equal(plan.redemarre, 'ha');
  assert.deepEqual(plan.reportees, []);
});

test('S3 — dans un genre, l’ordre alphabétique des noms : le même d’un lancement à l’autre', () => {
  assert.deepEqual(ids(O.planInstallation([MODULE, MODULE_B])), ['update.esphome', 'update.zigbee']);
  assert.deepEqual(ids(O.planInstallation([MODULE_B, MODULE])), ['update.esphome', 'update.zigbee']);
});

test('S3 — jamais deux redémarrages d’affilée : le système reste pour plus tard quand le cœur est là', () => {
  const avecCore = O.planInstallation([OS, CORE, MODULE]);
  assert.deepEqual(ids(avecCore), ['update.zigbee', 'update.cœur']);
  assert.deepEqual(avecCore.reportees.map(u => u.id), ['update.systeme']);
  assert.equal(avecCore.redemarre, 'ha');
  const seul = O.planInstallation([OS, MODULE]);
  assert.deepEqual(ids(seul), ['update.zigbee', 'update.systeme'], 'seul à redémarrer, le système ferme la marche');
  assert.equal(seul.redemarre, 'machine');
  assert.deepEqual(seul.reportees, []);
});

test('S3 — sans cœur ni système, rien ne redémarre', () => {
  const plan = O.planInstallation([MODULE, FIRMWARE]);
  assert.equal(plan.redemarre, null);
  assert.equal(O.phraseOrdre(plan).includes('redémarrera'), false);
});

test('S3 — une mise à jour déjà en cours, ou déjà faite, n’entre pas dans le plan', () => {
  const plan = O.planInstallation([maj('update.a', 'hassio', 'A', { prog: true }), maj('update.b', 'hassio', 'B', { prog: 40 }), maj('update.c', 'hassio', 'C', { avail: false }), MODULE]);
  assert.deepEqual(ids(plan), ['update.zigbee']);
  assert.deepEqual(O.planInstallation(null).etapes, []);
});

test('S3 — la phrase dit l’ordre, ce qui redémarre et ce qui est laissé ; rien à ordonner, rien à dire', () => {
  const p = O.phraseOrdre(O.planInstallation([CORE, OS, MODULE]));
  assert.match(p, /Un à la fois/);
  assert.match(p, /On s’arrête à la première erreur/);
  assert.match(p, /Home Assistant redémarrera à la fin/);
  assert.match(p, /système d’exploitation est laissé/);
  assert.match(O.phraseOrdre(O.planInstallation([OS, MODULE])), /La machine redémarrera à la fin/);
  assert.equal(O.phraseOrdre(O.planInstallation([MODULE])), '');
  assert.equal(O.phraseOrdre(null), '');
});

/* Un faux Home Assistant : chaque installation prend `duree` ms d'horloge fausse, et l'entité suit. */
function monde({ refus = [], duree = {}, sansEffet = [], bloque = [] } = {}) {
  let t = 0;
  const journal = [];
  const etats = {};
  const info = [];
  const io = {
    maintenant: () => t,
    attendre: (ms) => { t += ms; return Promise.resolve(); },
    installer: (u) => {
      journal.push(['install', u.id, t]);
      if (refus.includes(u.id)) return Promise.reject(new Error('refusé'));
      etats[u.id] = { enCours: !bloque.includes(u.id), aJour: false, fin: t + (duree[u.id] || 0) };
      if (sansEffet.includes(u.id)) etats[u.id] = { enCours: false, aJour: false, fin: Infinity };
      return Promise.resolve();
    },
    etat: (u) => {
      const e = etats[u.id];
      if (!e) return { enCours: false, aJour: false };
      if (!sansEffet.includes(u.id) && t >= e.fin) return { enCours: false, aJour: true };
      return { enCours: e.enCours, aJour: false };
    },
    surEtape: (x) => info.push(x),
    surRefusTardif: () => {},
    vivant: () => true,
  };
  return { io, journal, info, temps: () => t };
}

test('S3 — chaque installation est attendue avant la suivante', async () => {
  const m = monde({ duree: { 'update.zigbee': 20000, 'update.prise_firmware': 7000 } });
  const bilan = await O.installerEnOrdre(O.planInstallation([FIRMWARE, MODULE]), m.io);
  assert.equal(bilan.faites, 2);
  assert.equal(bilan.arret, null);
  const [a, b] = m.journal;
  assert.equal(a[1], 'update.zigbee');
  assert.equal(b[1], 'update.prise_firmware');
  assert.ok(b[2] >= a[2] + 20000, 'le second ne part qu’une fois le premier fini : ' + JSON.stringify(m.journal));
});

test('S3 — la première erreur arrête tout : la suite n’est pas lancée, l’écran nomme l’arrêt', async () => {
  const m = monde({ refus: ['update.zigbee'] });
  const bilan = await O.installerEnOrdre(O.planInstallation([MODULE_B, MODULE, FIRMWARE, SUP]), m.io);
  assert.deepEqual(m.journal.map(x => x[1]), ['update.esphome', 'update.zigbee'], 'rien après le refus');
  assert.equal(bilan.faites, 1);
  assert.equal(bilan.arret.u.id, 'update.zigbee');
  assert.equal(bilan.arret.motif, 'refus');
  const arret = m.info.find(x => x.etat === 'arret');
  assert.equal(arret.u.id, 'update.zigbee');
  assert.match(O.texteEtape(arret).texte, /Arrêté à Zigbee : Home Assistant a refusé\. Les suivantes n’ont pas été lancées\./);
  assert.equal(O.texteEtape(arret).ton, 'arret');
});

test('S3 — une installation qui ne prend jamais est un échec, pas une attente sans fin', async () => {
  const m = monde({ sansEffet: ['update.zigbee'] });
  const bilan = await O.installerEnOrdre(O.planInstallation([MODULE, FIRMWARE]), m.io);
  assert.equal(bilan.arret.motif, 'inabouti');
  assert.deepEqual(m.journal.map(x => x[1]), ['update.zigbee']);
  assert.ok(m.temps() >= O.GRACE_MS && m.temps() < O.GRACE_MS + 2 * O.PAS_MS, 'après la minute de grâce, pas avant ni bien après : ' + m.temps());
});

test('S3 — une installation qui dure toujours finit par être dite trop longue', async () => {
  const m = monde({ duree: { 'update.zigbee': 10 * 3600000 } });
  const bilan = await O.installerEnOrdre(O.planInstallation([MODULE, FIRMWARE]), m.io);
  assert.equal(bilan.arret.motif, 'trop_long');
  assert.equal(m.journal.length, 1);
  assert.match(O.texteEtape(m.info.find(x => x.etat === 'arret')).texte, /dure trop longtemps/);
});

test('S3 — le cœur ferme la marche : on le lance, on ne l’attend pas, on dit qu’il redémarre', async () => {
  const m = monde({ duree: { 'update.zigbee': 4000 } });
  // Le cœur ne rend jamais la main (la liaison tombe) : le plan ne doit pas rester pendu.
  const lance = m.io.installer;
  m.io.installer = (u) => (u.id === 'update.cœur' ? (m.journal.push(['install', u.id, m.temps()]), new Promise(() => {})) : lance(u));
  const bilan = await O.installerEnOrdre(O.planInstallation([CORE, MODULE]), m.io);
  assert.deepEqual(m.journal.map(x => x[1]), ['update.zigbee', 'update.cœur']);
  assert.equal(bilan.parti, true);
  assert.equal(bilan.faites, 2);
  const fin = m.info[m.info.length - 1];
  assert.equal(fin.etat, 'termine');
  assert.match(O.texteEtape(fin).texte, /Installation de Home Assistant Core lancée : Home Assistant va redémarrer\./);
});

test('S3 — un refus du cœur, venu vite, arrête et se dit ; la perte de la liaison, plus tard, n’en est pas un', async () => {
  const m = monde();
  m.io.installer = (u) => { m.journal.push(['install', u.id, m.temps()]); return Promise.reject(new Error('sauvegarde impossible')); };
  // Un refus « venu vite » : avant l'échéance de l'attente (la vraie horloge la laisse courir cinq secondes).
  m.io.attendre = () => new Promise(() => {});
  const bilan = await O.installerEnOrdre(O.planInstallation([CORE]), m.io);
  assert.equal(bilan.arret.motif, 'refus');
  assert.equal(bilan.parti, false);

  const m2 = monde();
  const tardifs = [];
  m2.io.surRefusTardif = (u, e) => tardifs.push([u.id, e.code || e.message]);
  let rejeter;
  m2.io.installer = () => new Promise((ok, ko) => { rejeter = ko; });
  const b2 = await O.installerEnOrdre(O.planInstallation([CORE]), m2.io);
  assert.equal(b2.parti, true);
  rejeter({ code: 3 });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(tardifs, [], 'la liaison coupée par le redémarrage n’est pas un refus');
  const m3 = monde();
  const t3 = [];
  m3.io.surRefusTardif = (u, e) => t3.push(e.message);
  let rejeter3;
  m3.io.installer = () => new Promise((ok, ko) => { rejeter3 = ko; });
  await O.installerEnOrdre(O.planInstallation([CORE]), m3.io);
  rejeter3(new Error('sauvegarde échouée'));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(t3, ['sauvegarde échouée'], 'un vrai refus tardif se dit');
});

test('S3 — le système seul ferme la marche et annonce la machine', async () => {
  const m = monde();
  m.io.installer = (u) => { m.journal.push(['install', u.id]); return new Promise(() => {}); };
  const bilan = await O.installerEnOrdre(O.planInstallation([OS]), m.io);
  assert.equal(bilan.parti, true);
  assert.match(O.texteEtape(m.info[m.info.length - 1]).texte, /la machine va redémarrer/);
});

test('S3 — quitter la page arrête l’enchaînement sans rien dire', async () => {
  const m = monde({ duree: { 'update.zigbee': 9000 } });
  let vivant = true;
  m.io.vivant = () => vivant;
  const attendre = m.io.attendre;
  m.io.attendre = (ms) => { vivant = false; return attendre(ms); };
  const bilan = await O.installerEnOrdre(O.planInstallation([MODULE, FIRMWARE]), m.io);
  assert.equal(bilan.arret.motif, 'quitte');
  assert.equal(m.journal.length, 1);
  assert.equal(m.info.some(x => x.etat === 'arret'), false, 'rien n’est dit à une page qui n’est plus là');
});

test('S3 — Paramètres : le plan, l’appel direct, l’état relu sur le hass du moment, la phrase avant le geste', () => {
  const s = lire('src/views/parametres.jsx');
  const a = (x, m) => assert.ok(s.includes(x), m || x);
  a("import { planInstallation, phraseOrdre, installerEnOrdre, texteEtape } from '../ordremaj.js';");
  a('lancerTout(planInstallation(ups));', '« Tout installer » passe par le plan');
  assert.equal(s.includes('ups.filter(u => u.avail && u.prog === false).forEach'), false, 'plus d’envoi groupé');
  a("h.callService('update', 'install', donneesInstall(u, updSauver))", 'la sauvegarde d’avant suit la bascule, mise à jour par mise à jour');
  a('hassMaj.current = hass;');
  a('titre: at.title,', 'le cœur se reconnaît à son title');
  a("disabled={!!(suiteMaj && suiteMaj.etat === 'cours')}", 'le bouton ne se rejoue pas pendant l’enchaînement');
  a('data-tout-installer=');
});

test('S3 — le geste reste en deux temps et réservé à la section des administrateurs', () => {
  const s = lire('src/views/parametres.jsx');
  assert.ok(s.includes('if (!updAllConfirm) { setUpdAllConfirm(true); setTimeout(() => setUpdAllConfirm(false), 4000); return; }'));
  assert.ok(s.includes("{tab === 'maj' && aD('maj') && (() => {"));
  assert.ok(s.includes("sub: upsAvail ? tr('Firmwares et modules') : tr('Tout est à jour'), big: String(upsAvail || 0), unit: upsAvail ? tr('en attente') : tr('à jour'), admin: true, dot: upsAvail > 0"));
});
