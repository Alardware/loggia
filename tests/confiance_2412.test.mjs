// ─────────────────────────────────────────────────
// « La confiance d'abord » (audit des utilisateurs du 24/12, ADR 0417) :
//   U2  « Annuler » ne désarme pas, et le dit, avec « Désarmer » ;
//   U3  une sirène demande un second appui avant de sonner ;
//   U4  fenêtre ouverte, le « + » d'un chauffage répond et n'envoie rien ;
//   U5  « Tout éteindre » dit ce qui reste allumé ;
//   U7  deux conseils pour un appareil, un rappel : à la puce de sa sorte.
// U1, U6 : demarrage_rate_2412.test.mjs. U8, U9 : retour_2412.test.mjs.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { monter, texteDe, horlogeFausse, documentFaux } from './crochets.mjs';
import { MONOLITHE } from './monolithe.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const A = await import('../src/annuler.js');
const L = await import('../src/alarmeannuler.js');
const C = await import('../src/conseils.js');
const Lu = await import('../src/lumieres.js');
const { setLoggiaState } = await import('../src/state.js');
const { BandeauAnnuler } = await import('../src/chrome/bandeauannuler.jsx');
const SuiteAlarme = (await import('../src/chrome/suitealarme.jsx')).default;
const { CvSirene, CvCard } = await import('../src/cartescustom/cartes.jsx');
const { CvBigToggle } = await import('../src/cartescustom/galerie.jsx');
const { RoomGenericCard } = await import('../src/cartes/generique.jsx');
const FicheSwitch = (await import('../src/ficheswitch.jsx')).default;
const { RoomPilotCard, RoomClimateCard, basculeModule } = await import('../src/cartes/chauffage.jsx');
const { poserEtatChauffage } = await import('../src/chauffageetat.js');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const PANNEAU = 'alarm_control_panel.maison';
const st = (id, state, attributes = {}) => ({ entity_id: id, state, attributes, last_changed: new Date().toISOString() });

/** Une maison qui note ses appels ; `documentFaux` la rend à `getHass`. */
function maison(etats) {
  const appels = [];
  const hass = { states: Object.fromEntries(etats.map(e => [e.entity_id, e])), callWS: () => new Promise(() => {}),
    callService: (d, s, data, cible) => { appels.push([d + '.' + s, { ...data, ...cible }]); return Promise.resolve(); } };
  return { hass, appels, poser: (id, state) => { hass.states = { ...hass.states, [id]: { ...hass.states[id], state } }; } };
}
async function dans(m, fn) {
  const h = horlogeFausse(), d = documentFaux({ hass: () => m && m.hass });
  h.installer(); d.installer();
  // L'heure suit la fausse horloge.
  const vraie = Date.now, avancer = h.avancer;
  let t = vraie();
  Date.now = () => t;
  h.avancer = (ms) => { for (let r = ms; r > 0; r -= 100) { const p = Math.min(100, r); t += p; avancer(p); } };
  const recus = [], ecoutes = new Map();
  globalThis.window.addEventListener = (type, f) => { ecoutes.set(type, f); };
  globalThis.window.removeEventListener = (type) => { ecoutes.delete(type); };
  globalThis.window.dispatchEvent = (e) => { recus.push(e); const f = ecoutes.get(e.type); if (f) f(e); return true; };
  setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null });
  try { return await fn({ h, d, recus, ecoutes }); } finally { Date.now = vraie; h.restaurer(); d.restaurer(); }
}
const boutons = (m) => m.trouver(e => e.type === 'button').map(texteDe);
const annonces = (recus) => recus.filter(e => e.type === A.EVENEMENT_ANNULABLE).map(e => e.detail);

// ── U2 ──────────────────────────────────────────────────────────────────────

test('U2 — seuls les panneaux désarmés AVANT le geste sont son affaire, et seulement une fois armés', () => {
  const avant = { [PANNEAU]: st(PANNEAU, 'disarmed'), 'alarm_control_panel.garage': st('alarm_control_panel.garage', 'armed_home'), 'light.a': st('light.a', 'on') };
  const ids = L.alarmesDesarmees(avant);
  assert.deepEqual(ids, [PANNEAU], 'une alarme déjà armée ne se proposerait jamais');
  assert.equal(L.alarmesRestees(ids, avant), null);
  const apres = (etat, attributes) => L.alarmesRestees(ids, { ...avant, [PANNEAU]: st(PANNEAU, etat, attributes) });
  assert.deepEqual(apres('arming'), { ids: [PANNEAU], enCours: true, code: false });
  assert.deepEqual(apres('armed_away', { code_format: 'number' }), { ids: [PANNEAU], enCours: false, code: true });
  assert.ok(apres('triggered'));
  for (const e of ['disarmed', 'unavailable', 'unknown']) assert.equal(apres(e), null, e);
  assert.deepEqual(L.alarmesDesarmees(null), []);
});

// ASSERTION MODIFIÉE (29/12, ADR 0438) : un geste qui se défait par sa fonction ne regarde plus l'alarme ; il n'arme rien.
test('U2 — le geste emporte les panneaux désarmés, jamais ceux armés avant lui ; Annuler ne désarme toujours pas', () => {
  const m = maison([st(PANNEAU, 'disarmed'), st('light.a', 'on')]);
  return dans(m, ({ recus }) => {
    A.annulable('Je pars lancé', () => { m.poser(PANNEAU, 'armed_away'); m.poser('light.a', 'off'); });
    A.annulable('Volets fermés', () => {});
    const [un, deux] = annonces(recus);
    assert.deepEqual(un.alarmes, [PANNEAU]);
    assert.deepEqual(deux.alarmes, [], 'elle est armée depuis : ce second geste n’y est pour rien');
    A.defaireAnnulable(un);
    assert.deepEqual(m.appels.map(a => a[0]), ['light.turn_on']);
  });
});

test('U2 — après « Annuler », le bandeau passe la main à la suite de l’alarme — sauf si rien n’était désarmé', () => dans(maison([]), ({ ecoutes }) => {
  const m = monter(BandeauAnnuler, {});
  const suite = () => m.trouver(e => e.props && Array.isArray(e.props.ids))[0];
  const geste = (d) => { ecoutes.get(A.EVENEMENT_ANNULABLE)({ detail: d }); m.rendre(); };
  geste({ texte: 'Je pars lancé', photo: {}, alarmes: [PANNEAU] });
  assert.equal(suite(), undefined, 'pas avant « Annuler »');
  m.appuyer(m.trouver(e => e.type === 'button')[0]);
  assert.deepEqual(suite().props.ids, [PANNEAU]);
  suite().props.onFin(); m.rendre();
  assert.equal(suite(), undefined);
  geste({ texte: 'Lumières éteintes', photo: {}, alarmes: [] });
  m.appuyer(m.trouver(e => e.type === 'button')[0]);
  assert.equal(suite(), undefined);
}));

test('U2 — « Annulé · l’alarme reste armée », « Désarmer », et le bandeau part une fois désarmée', () => {
  const m = maison([st(PANNEAU, 'arming')]);
  return dans(m, async ({ h }) => {
    const dit = [];
    let fini = 0;
    const s = monter(SuiteAlarme, { ids: [PANNEAU], onDire: (t) => dit.push(t), onFin: () => { fini++; } });
    assert.equal(s.texte(), 'Annulé · l’alarme continue de s’armerDésarmer');
    m.poser(PANNEAU, 'armed_away'); h.avancer(L.PAS_MS); s.rendre();
    assert.equal(s.texte(), 'Annulé · l’alarme reste arméeDésarmer');
    s.appuyer(s.trouver(e => e.type === 'button')[0]);
    assert.deepEqual(m.appels, [['alarm_control_panel.alarm_disarm', { entity_id: PANNEAU }]]);
    assert.equal(s.trouver(e => e.type === 'button')[0].props.disabled, true, 'un ordre à la fois');
    assert.equal(fini, 0);
    m.poser(PANNEAU, 'disarmed'); h.avancer(L.PAS_MS); s.rendre();
    assert.equal(fini, 1);
    assert.deepEqual(dit, ['Annulé · l’alarme continue de s’armer', 'Annulé · l’alarme reste armée', 'Alarme désarmée']);
    s.demonter();
  });
});

test('U2 — le panneau veut un code : la saisie de la carte Alarme, à la place de la phrase ; vide, rien ne part', () => {
  const m = maison([st(PANNEAU, 'armed_away', { code_format: 'number' })]);
  return dans(m, ({ h }) => {
    let fini = 0;
    const s = monter(SuiteAlarme, { ids: [PANNEAU], onDire: () => {}, onFin: () => { fini++; } });
    s.appuyer(s.trouver(e => e.type === 'button')[0]);
    assert.equal(m.appels.length, 0, 'Home Assistant refuserait sans le code');
    const saisie = () => s.trouver(e => e.props && typeof e.props.onValider === 'function')[0];
    s.appuyer(saisie(), 'onValider');
    assert.equal(m.appels.length, 0);
    // On tape encore : le bandeau ne s'en va pas sous les doigts.
    h.avancer(L.OFFRE_MS + 2000); s.rendre();
    assert.equal(fini, 0);
    saisie().props.setCode('1234'); s.rendre();
    s.appuyer(saisie(), 'onValider');
    assert.deepEqual(m.appels, [['alarm_control_panel.alarm_disarm', { entity_id: PANNEAU, code: '1234' }]]);
    s.demonter();
  });
});

test('U2 — l’alarme peut s’armer juste après « Annuler » ; si rien ne s’arme, le bandeau n’a jamais paru', () => {
  const m = maison([st(PANNEAU, 'disarmed')]);
  return dans(m, ({ h }) => {
    let fini = 0;
    const s = monter(SuiteAlarme, { ids: [PANNEAU], onDire: () => {}, onFin: () => { fini++; } });
    assert.equal(s.arbre, null);
    h.avancer(4000); m.poser(PANNEAU, 'arming'); h.avancer(L.PAS_MS); s.rendre();
    assert.ok(s.texte().includes('l’alarme continue de s’armer'));
    s.demonter();
    m.poser(PANNEAU, 'disarmed');
    fini = 0;
    const t = monter(SuiteAlarme, { ids: [PANNEAU], onDire: () => {}, onFin: () => { fini++; } });
    h.avancer(L.SUIVI_MS - 1000); assert.equal(fini, 0);
    h.avancer(2000); assert.ok(fini >= 1);
    t.demonter();
  });
});

// ── U3 ──────────────────────────────────────────────────────────────────────

const QUESTION = 'Déclencher la sirène ?';
const bascule = (m) => m.trouver(e => e.props && typeof e.props.onToggle === 'function')[0];
const roleSwitch = (m) => m.trouver(e => e.props && e.props.role === 'switch')[0];
const evt = { stopPropagation() {}, preventDefault() {} };

/** Ce que rapporte une sirène au repos, appui après appui, puis la même allumée. */
const ATTENDU = ['1 appui : question, rien envoyé', 'six secondes : question tombée', '2 appuis : turn_on', 'allumée, 1 appui : turn_off'];
function suite(Comp, id, props, appuyer) {
  const m = maison([st(id, 'off', { friendly_name: 'Sirène' })]);
  return dans(m, ({ h }) => {
    const vu = [];
    const parti = (x) => x.appels.map(a => a[0].split('.')[1]).join(', ') || 'rien envoyé';
    const c = monter(Comp, { id, hass: m.hass, ...props });
    const demande = () => c.texte().includes(QUESTION) || c.trouver(e => e.props && String(e.props.sous || '').includes(QUESTION)).length > 0;
    appuyer(c);
    vu.push('1 appui : ' + (demande() ? 'question' : 'pas de question') + ', ' + parti(m));
    h.avancer(6100); c.rendre();
    vu.push('six secondes : question ' + (demande() ? 'encore là' : 'tombée'));
    appuyer(c); appuyer(c);
    vu.push('2 appuis : ' + parti(m));
    c.demonter();
    const n = maison([st(id, 'on', { friendly_name: 'Sirène' })]);
    const d = monter(Comp, { id, hass: n.hass, ...props });
    appuyer(d);
    vu.push('allumée, 1 appui : ' + parti(n));
    d.demonter();
    return vu;
  });
}
const parToggle = (c) => c.appuyer(bascule(c), 'onToggle');
const parSwitch = (c) => c.appuyer(roleSwitch(c), 'onClick', evt);

test('U3 — la carte Sirène, même choisie à la main et nommée autrement : un second appui pour sonner, un seul pour l’éteindre', async () => {
  assert.deepEqual(await suite(CvSirene, 'siren.interieure', {}, parToggle), ATTENDU);
  assert.deepEqual(await suite(CvSirene, 'switch.klaxon', {}, parToggle), ATTENDU);
});
test('U3 — la carte d’une pièce', async () => {
  assert.deepEqual(await suite(RoomGenericCard, 'siren.interieure', { onOpen: () => {} }, parToggle), ATTENDU);
});
test('U3 — la compacte', async () => {
  assert.deepEqual(await suite(CvCard, 'siren.interieure', { dense: true, onOpen: () => {} }, parSwitch), ATTENDU);
});
test('U3 — le gros interrupteur', async () => {
  assert.deepEqual(await suite(CvBigToggle, 'switch.sirene_jardin', {}, (c) => c.appuyer(c.arbre)), ATTENDU);
});
test('U3 — la fiche d’un interrupteur nommé sirène', async () => {
  const vide = () => null;
  const briques = { FicheEntete: vide, FicheRangee: vide, FicheIndispo: vide, RmBascule: vide, RangeeDernier: vide, zoneDe: () => null, FicheValeur: vide, useSeconde: () => {} };
  assert.deepEqual(await suite(FicheSwitch, 'switch.sirene_jardin', { briques },
    (c) => { const r = c.trouver(e => e.props && e.props.droite && e.props.droite.props && e.props.droite.props.onToggle)[0]; c.appuyer(r.props.droite, 'onToggle'); }), ATTENDU);
});
test('U3 — un interrupteur ordinaire part toujours au premier appui ; la ligne d’une fiche suit la règle', () => {
  const m = maison([st('switch.pompe', 'off', { friendly_name: 'Pompe' })]);
  return dans(m, () => {
    const c = monter(CvBigToggle, { id: 'switch.pompe', hass: m.hass });
    c.appuyer(c.arbre);
    assert.equal(m.appels.length, 1);
    const f = lire('src/appareils/fiches.jsx');
    const ligne = f.slice(f.indexOf('function LigneEntite('), f.indexOf('function BoutonEpingle('));
    assert.ok(ligne.includes('const qs = useQuestionSirene(id, st, allume);') && ligne.includes('if (!qs.passe()) return;'));
    assert.ok(ligne.includes("qs.posee ? tr('Déclencher la sirène ?') : label"));
  });
});

// ── U4 ──────────────────────────────────────────────────────────────────────

const REPONSE = 'Fenêtre ouverte : il reprendra à la fermeture';
const MODES = ['confort', 'eco', 'hors_gel', 'arret'];
const OPTIONS = { confort: 'comfort', eco: 'eco', hors_gel: 'frost_protection', arret: 'off' };
const SEL = 'select.radiateur_chambre', CLIM = 'climate.salon';
const etatMoteur = (source, o = {}) => ({ simulation: false, maintenant: '2026-12-24T18:00:00+01:00', maison: null,
  chauffages: [
    { cle: SEL, entite: SEL, famille: 'fil_pilote', planning: true, source, mode: 'arret', applique: 'arret', modes: MODES, options: OPTIONS, fin: null, ...o },
    { cle: CLIM, entite: CLIM, famille: 'thermostat', planning: true, source, mode: 'arret', applique: 'arret', modes: MODES, fin: null, ...o },
  ] });

test('U4 — fenêtre ouverte, −, + et la bascule répondent, et rien ne part ; refermée, ils commandent', async () => {
  const m = maison([st(SEL, 'off', { options: Object.values(OPTIONS), friendly_name: 'Radiateur' }), st(CLIM, 'off', { temperature: 20, current_temperature: 18, hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: .5, supported_features: 1 })]);
  const ws = [];
  m.hass.callWS = (msg) => { ws.push(msg.type); return Promise.resolve(etatMoteur('planning')); };
  await dans(m, async ({ recus }) => {
    const zone = { id: 'z', name: 'Chambre', modeEnt: SEL, decouvert: true };
    const cartes = () => [['module', monter(RoomPilotCard, { zone, hass: m.hass })], ['thermostat', monter(RoomClimateCard, { id: CLIM, hass: m.hass })]];
    poserEtatChauffage(etatMoteur('fenetre'));
    for (const [nom, c] of cartes()) {
      const plus = c.trouver(e => e.type === 'button').pop();
      assert.ok(!plus.props.disabled, nom + ' : un bouton gris ne répondrait pas');
      const avant = annonces(recus).length;
      c.appuyer(plus, 'onClick', evt);
      if (bascule(c)) c.appuyer(bascule(c), 'onToggle');
      const dits = annonces(recus).slice(avant);
      assert.ok(dits.length >= 1 && dits.every(d => d.texte === REPONSE && d.info === true), nom + ' ' + JSON.stringify(dits));
      c.demonter();
    }
    basculeModule(m.hass, zone, etatMoteur('fenetre')).onToggle();
    assert.equal(annonces(recus).pop().texte, REPONSE, 'la mini de la pièce, à l’Accueil');
    assert.deepEqual([m.appels, ws.filter(t => t === 'loggia/chauffage/main')], [[], []], 'une reprise posée ferait repartir le radiateur en Hors-gel');
    // La fenêtre refermée.
    const n = annonces(recus).length;
    poserEtatChauffage(etatMoteur('planning'));
    for (const [, c] of cartes()) { c.appuyer(c.trouver(e => e.type === 'button').pop(), 'onClick', evt); for (let i = 0; i < 8; i++) await Promise.resolve(); c.demonter(); }
    assert.equal(annonces(recus).length, n);
    assert.equal(ws.filter(t => t === 'loggia/chauffage/main').length, 2);
  });
});

test('U4 — une réponse se lit en entier, sans « Annuler »', () => dans(maison([]), ({ ecoutes }) => {
  const m = monter(BandeauAnnuler, {});
  ecoutes.get(A.EVENEMENT_ANNULABLE)({ detail: { texte: REPONSE, info: true } }); m.rendre();
  assert.deepEqual(boutons(m), []);
  assert.ok(m.texte().includes(REPONSE));
  const phrase = m.trouver(e => e.type === 'span')[0];
  assert.notEqual(phrase.props.style.whiteSpace, 'nowrap', 'elle finirait en « … » au téléphone');
}));

// ── U5 ──────────────────────────────────────────────────────────────────────

test('U5 — la phrase dit ce qui reste allumé', () => {
  const S = { 'light.v1': st('light.v1', 'on'), 'light.v2': st('light.v2', 'on'), 'switch.nas': st('switch.nas', 'on') };
  const V = ['light.v1', 'light.v2'];
  const p = (restent, piece) => Lu.phraseEteintes(restent, S, V, piece);
  assert.equal(p([]), 'Lumières éteintes');
  assert.equal(p(['light.v1']), 'Lumières éteintes, sauf 1 veilleuse');
  assert.equal(p(V), 'Lumières éteintes, sauf 2 veilleuses');
  assert.equal(p(['light.v1', 'switch.nas']), 'Lumières éteintes, sauf 2 lampes', 'une prise gardée n’est pas une veilleuse');
  assert.equal(p(['switch.nas']), 'Lumières éteintes, sauf 1 lampe');
  assert.equal(p([], 'Salon'), 'Salon : lumières éteintes');
  assert.equal(p(['light.v1'], 'Salon'), 'Salon : lumières éteintes, sauf 1 veilleuse');
  assert.equal(p(['switch.nas'], 'Salon'), 'Salon : lumières éteintes, sauf 1 lampe');
});

test('U5 — elle se lit en entier : « sauf 1 veilleu… » taisait ce qu’elle devait dire', () => dans(maison([]), ({ ecoutes }) => {
  const m = monter(BandeauAnnuler, {});
  ecoutes.get(A.EVENEMENT_ANNULABLE)({ detail: { texte: 'Lumières éteintes, sauf 1 veilleuse', photo: {}, alarmes: [] } }); m.rendre();
  const style = m.trouver(e => e.type === 'span')[0].props.style;
  assert.ok(style.whiteSpace !== 'nowrap' && style.textOverflow !== 'ellipsis');
  assert.deepEqual(boutons(m), ['Annuler']);
}));

test('U5 — les quatre « éteindre » passent par elle', () => {
  assert.ok(lire('src/entetelumieres.jsx').includes('annulable(phraseEteintes(restent(), S, veilleuses), () => toutEteindre(hass, cibles))'));
  const d = lire('src/accueil/dashboard.jsx');
  assert.ok(d.includes("svc === 'turn_off' ? phraseEteintes(restentAllumees([name], ids), S, veilleuses, name)"), 'le bouton d’une pièce');
  assert.ok(d.includes('const eteindrePieces = (ids, noms) => annulable(phraseEteintes(restentAllumees(noms, ids),') && d.includes('eteindrePieces(ids, piecesVues.map(p => p.name))'), 'l’en-tête des Pièces');
  assert.ok(lire('src/scenes.jsx').includes('annulable(phraseEteintes(restent(), S || {}, veilleuses), () => {'), 'Éteindre, dans les ambiances');
  assert.ok(!/annulable\(tr\('Lumières éteintes'\)/.test(MONOLITHE + lire('src/scenes.jsx') + lire('src/entetelumieres.jsx')));
});

// ── U7 ──────────────────────────────────────────────────────────────────────

test('U7 — le rappel est à la puce de sa sorte ; l’autre reste « Me prévenir »', () => {
  const t = Date.now();
  const etat = (sorte) => ({ rappels: [{ id: 'r', quand: t / 1000 + 3600, entite: 'switch.lv', sorte }] });
  const deux = ['soleil', 'hc'];
  assert.equal(C.rappelDeLaPuce(etat('hc'), 'switch.lv', 'hc', deux).id, 'r');
  assert.equal(C.rappelDeLaPuce(etat('hc'), 'switch.lv', 'soleil', deux), null);
  // Seule à l'écran (la fiche de la prise, ou un seul conseil), une puce montre le rappel posé : il existe.
  assert.equal(C.rappelDeLaPuce(etat('soleil'), 'switch.lv', 'hc').id, 'r');
  assert.equal(C.rappelDeLaPuce(etat('creux'), 'switch.lv', 'hc', deux).id, 'r');
  assert.equal(C.rappelDeLaPuce({ rappels: [] }, 'switch.lv', 'hc', deux), null);
  const u = lire('src/conseilsui.jsx');
  assert.ok(u.includes("sortes={m && !m.enCours ? ['soleil', m.sorte] : ['soleil']}") && u.includes("sortes={auSoleil.has(a.id) ? [m.sorte, 'soleil'] : [m.sorte]}"));
});
