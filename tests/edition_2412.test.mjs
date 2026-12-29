/* Le mode édition (24/12, audit des utilisateurs, U13 et U14 ; ADR 0418).
 *  - U13 : « Modifier » offre le nom et l'icône sur un favori de l'Accueil comme dans une pièce ; un nom peut valoir pour toutes
 *    les vues du profil, sans jamais en remplacer un autre en silence, et « Annuler » remet tout.
 *  - U14 : la galerie de cartes est rangée sous des titres, se cherche, et ses aperçus montrent un vrai appareil — sinon un
 *    exemple qui a quelque chose à montrer. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { monter } from './crochets.mjs';
import { MONOLITHE } from './monolithe.mjs';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') { globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16); globalThis.cancelAnimationFrame = clearTimeout; }
register('./jsx-hooks.mjs', import.meta.url);
// La galerie n'exporte que ce que l'écran monte ; le test rend aussi son onglet « Par carte ».
register('data:text/javascript,' + encodeURIComponent([
  'export async function load(url, ctx, next) {',
  '  const r = await next(url, ctx);',
  "  return url.endsWith('/src/edition/galeriecartes.jsx') ? { ...r, source: String(r.source) + ';export { Galerie, cvRetype };' } : r;",
  '}',
].join('\n')));
const S = await import('../src/state.js');
await import('../src/App.jsx'); // il prête ses composants aux feuilles (outilsvues.js)
const G = await import('../src/edition/galeriecartes.jsx');
const F = await import('../src/edition/feuilles.jsx');
const N = await import('../src/edition/nompartout.js');
const A = await import('../src/edition/apercus.js');
const { CvTyped, nomCv } = await import('../src/cartescustom/galerie.jsx');
const lire = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const ilYA = (min) => new Date(Date.now() - min * 60e3).toISOString();
const st = (id, state, attributes = {}, min = 30) => ({ entity_id: id, state, attributes: { friendly_name: id, ...attributes }, last_changed: ilYA(min), last_updated: ilYA(min) });
const maison = (l) => ({ states: Object.fromEntries(l.map(e => [e.entity_id, e])), connected: true, callService() {}, callApi: () => new Promise(() => {}), callWS: () => new Promise(() => {}) });
const accepte = () => true;

/* ── U14 ── */

test('chaque aperçu prend l’appareil qui parle le mieux — vivant, et pas une entité cachée', () => {
  const { states } = maison([
    st('cover.salon', 'open'), st('light.morte', 'unavailable'), st('light.cachee', 'on'), st('light.salon', 'on', {}, 300), st('switch.cafe', 'on', {}, 5),
    st('sensor.pile', '40', { device_class: 'battery' }), st('sensor.hum', '47', { device_class: 'humidity' }), st('sensor.temp', '20.4', { device_class: 'temperature' }),
  ]);
  const o = { accepte, cachee: (id) => id === 'light.cachee' };
  assert.equal(A.vraiAppareil('riche', states, o), 'light.salon', 'une lampe se reconnaît avant un volet');
  assert.equal(A.vraiAppareil('graph', states, o), 'sensor.temp', 'une température, jamais une pile');
  assert.equal(A.vraiAppareil('journal', states, o), 'switch.cafe', 'le dernier qui a bougé a un journal à raconter');
  assert.deepEqual(A.vraiesPastilles(states, o), ['light.salon', 'cover.salon', 'switch.cafe'], 'trois familles');
  assert.equal(A.vraiAppareil('meteo', states, { accepte: (id) => id.startsWith('weather.') }), null, 'pas d’appareil : l’exemple');
});

test('la maison d’exemple répond : une courbe, un journal, un agenda — elle ne rendait que du vide', async () => {
  const S0 = { 'sensor.biblio_temp': { state: '21.4', attributes: {} } };
  const { sans, avecJournal } = A.maisonExemple(S0, ['Dentiste', 'Dîner en famille']);
  const [serie] = await sans.callApi('GET', 'history/period/x?filter_entity_id=sensor.biblio_temp&minimal_response');
  assert.ok(serie.length > 20 && serie.every(p => Number.isFinite(Number(p.state))));
  assert.equal((await sans.callApi('GET', 'calendars/calendar.biblio?start=a&end=b')).length, 2);
  assert.equal(sans.connection, undefined, 'la carte d’une caméra n’ouvre pas de direct');
  const recu = [];
  await avecJournal.connection.subscribeMessage((m) => recu.push(...m.events), { type: 'logbook/event_stream', entity_ids: ['light.biblio_rgb'] });
  assert.ok(recu.length > 1 && recu.every(e => e.entity_id === 'light.biblio_rgb' && e.when * 1000 < Date.now()));
});

test('la galerie : six rubriques, toutes les cartes rangées, la météo revenue ; chaque titre est un vrai titre', () => {
  S.setLoggiaState({ index: null, cfg: {}, resolved: null });
  const titres = Object.keys(G.RUBRIQUES());
  const cartes = G.CV_GALERIE();
  assert.ok(cartes.every(c => titres.includes(c.r) && (c.seule || c.ex)), 'une carte sans rubrique, ou sans rien à montrer, ne paraîtrait pas');
  assert.ok(titres.every(r => cartes.some(c => c.r === r)), 'une rubrique vide');
  const html = renderToStaticMarkup(createElement(G.Galerie, { hass: maison([]), dc: {}, grille: {}, onChoisir() {}, template: null }));
  assert.equal((html.match(/<h3/g) || []).length, titres.length + 1, 'les rubriques, et la carte template');
  assert.equal((html.match(/class="o-apercu"/g) || []).length, cartes.length);
  assert.ok(html.includes('Météo · Exemple') && html.includes('aria-label="Rechercher une carte"'));
  assert.ok(!html.includes('Aucune pastille'), 'la rangée de pastilles montre des pastilles');
});

test('un vrai appareil dans l’aperçu quand la maison l’a ; le libellé ne dit « Exemple » que des autres', () => {
  const html = renderToStaticMarkup(createElement(G.Galerie, { hass: maison([st('light.bureau', 'on', { friendly_name: 'Lampe du bureau' }), st('camera.rue', 'idle', { friendly_name: 'Caméra de la rue' })]),
    dc: { card: () => null }, grille: {}, onChoisir() {}, template: null }));
  assert.ok(html.includes('Lampe du bureau') && html.includes('Caméra de la rue'));
  assert.ok(!html.includes('Compacte · Exemple') && !html.includes('Caméra · Exemple') && html.includes('Agenda · Exemple'));
  assert.ok(!html.includes('<video'), 'aucun direct pour une vignette');
});

test('la recherche : le nom d’une carte ou d’une rubrique, sans accent ni majuscule', () => {
  const cartes = G.CV_GALERIE(), titres = G.RUBRIQUES(), titre = (c) => titres[c.r];
  assert.deepEqual(A.chercherCartes(cartes, 'METEO', titre).map(c => c.t).sort(), ['agenda', 'calendrier', 'horloge', 'meteo'], 'le nom, et toute sa rubrique');
  assert.deepEqual(A.chercherCartes(cartes, 'graphique', titre).map(c => c.t), ['graph']);
  assert.equal(A.chercherCartes(cartes, ' ', titre).length, cartes.length);
  assert.equal(A.chercherCartes(cartes, 'zzz', titre).length, 0);
});

/* ── U13 ── */

const USERS = [{ name: 'Un', role: 'Admin' }, { name: 'Deux', role: 'Utilisateur' }];
const profils = (cfg) => S.setLoggiaState({ cfg: { loggia_users: USERS, loggia_active_user: '0', ...cfg }, server: true, index: null, resolved: null });
const labels = (cle, scope) => ((S.cfgVal(cle, {})[scope]) || {}).labels || {};

test('un favori garde son nom : il change de dessin, de taille ; vidé, il redevient ce qu’il était', () => {
  const x = N.cvAvecNom('light.a', '  Lampe de lecture ');
  assert.deepEqual(x, { t: 'compacte', id: 'light.a', nom: 'Lampe de lecture' });
  assert.equal(N.cvAvecNom(x, ''), 'light.a');
  assert.deepEqual(G.cvRetype({ ...x, w: 2 }, 'riche'), { t: 'riche', id: 'light.a', w: 2, nom: 'Lampe de lecture' });
  assert.equal(G.cvRetype('light.a', 'compacte'), 'light.a');
  assert.equal(nomCv(x, maison([st('light.a', 'on')])), 'Lampe de lecture');
  // La carte le porte : par son étiquette, ou par une copie des états pour celles qui lisent le nom de l'appareil.
  const h = maison([st('light.a', 'on'), st('sensor.t', '20', { device_class: 'temperature', unit_of_measurement: '°C' })]);
  assert.ok(renderToStaticMarkup(createElement(CvTyped, { x, hass: h, dc: {} })).includes('Lampe de lecture'));
  assert.ok(renderToStaticMarkup(createElement(CvTyped, { x: { t: 'chiffre', id: 'sensor.t', nom: 'Dehors' }, hass: h, dc: {} })).includes('Dehors'));
  assert.equal(h.states['sensor.t'].attributes.friendly_name, 'sensor.t', 'les états de la maison ne bougent pas');
});

test('toutes les vues : seulement celles où la carte se montre, dans ce profil — et l’inverse remet tout', () => {
  profils({
    loggia_objlayout: { __profils: { 0: { objets: { labels: { 'light.a': 'Ancien', 'light.b': 'Autre' } } }, 1: { objets: { labels: { 'light.a': 'À Deux' } } } } },
    loggia_roomlayout: { __profils: { 0: { Bureau: { removed: ['light.a'] } } } },
    loggia_epingles: { __profils: { 0: ['light.a', { t: 'journal', id: 'light.a', nom: 'Son journal' }, 'light.b'], 1: ['light.a'] } },
  });
  const vues = N.vuesDeLaCarte('light.a', [
    { cle: 'loggia_objlayout', scope: 'objets', titre: 'Objets', derive: true },
    { cle: 'loggia_roomlayout', scope: 'Salon', titre: 'Salon', derive: true },
    { cle: 'loggia_roomlayout', scope: 'Bureau', titre: 'Bureau', derive: true },
    { cle: 'loggia_coverlayout', scope: 'volets', titre: 'Volets', derive: false },
  ], 'Favoris');
  assert.deepEqual(vues.map(v => v.titre + ':' + v.nom), ['Objets:Ancien', 'Salon:', 'Favoris:', 'Favoris:Son journal'], 'ni la pièce d’où on l’a retirée, ni les volets');
  assert.deepEqual(N.nomsRemplaces(vues, 'Lecture').map(v => v.nom), ['Ancien', 'Son journal'], 'ce que la feuille annonce');
  const avantCfg = JSON.stringify(S.LOGGIA_CFG);
  const avant = N.poserNoms('light.a', vues.map(v => ({ ...v, nom: 'Lecture' })));
  assert.deepEqual(labels('loggia_objlayout', 'objets'), { 'light.a': 'Lecture', 'light.b': 'Autre' });
  assert.deepEqual(labels('loggia_roomlayout', 'Salon'), { 'light.a': 'Lecture' });
  assert.deepEqual(S.cfgVal('loggia_epingles', []), [{ t: 'compacte', id: 'light.a', nom: 'Lecture' }, { t: 'journal', id: 'light.a', nom: 'Lecture' }, 'light.b']);
  // L'autre profil n'a rien vu passer.
  assert.equal(S.LOGGIA_CFG.loggia_objlayout.__profils[1].objets.labels['light.a'], 'À Deux');
  assert.deepEqual(S.LOGGIA_CFG.loggia_epingles.__profils[1], ['light.a']);
  N.poserNoms('light.a', avant);
  assert.deepEqual(JSON.parse(JSON.stringify(S.LOGGIA_CFG)), JSON.parse(avantCfg), 'Annuler remet chaque nom, et chaque favori');
});

// La feuille telle que l'écran la monte : le corps que `BottomSheet` reçoit.
const Corps = ({ fermer, ...p }) => F.CardEditSheet(p).props.children(fermer);
const segment = (m) => m.trouver(e => e.props && e.props.options && e.props.label === 'Où ce nom s’applique')[0];

test('la feuille : « Cette vue » par défaut ; « Toutes les vues » nomme ce qu’elle remplace, enregistre, et s’annule', () => {
  profils({ loggia_objlayout: { __profils: { 0: { objets: { added: ['light.a'], labels: { 'light.a': 'Ancien' } } } } }, loggia_epingles: { __profils: { 0: ['light.a'] } } });
  const evts = [];
  const fenetre = globalThis.window;
  globalThis.window = { dispatchEvent: (e) => { evts.push(e.detail); return true; }, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  try {
    const poses = [];
    const ed = { ou: { cle: 'loggia_roomlayout', scope: 'Salon' }, labelOf: () => null, rename: (id, n) => poses.push([id, n]), rafraichir() {} };
    const hass = maison([st('light.a', 'on')]);
    const m = monter(Corps, { ed, id: 'light.a', nom: 'light.a', origine: 'light.a', hass, onClose() {}, fermer() {} });
    assert.equal(segment(m).props.value, false);
    assert.ok(m.texte().includes('Ce nom ne vaut que pour cette vue'));
    const champ = () => m.trouver(e => e.type === 'input' && e.props.autoFocus)[0];
    const enregistrer = () => m.trouver(e => e.type === 'button' && JSON.stringify(e.props.children).includes('Enregistrer'))[0];
    champ().props.onChange({ target: { value: 'Lecture' } }); m.rendre();
    m.appuyer(enregistrer());
    assert.deepEqual(poses, [['light.a', 'Lecture']], 'cette vue seulement');
    assert.deepEqual(labels('loggia_objlayout', 'objets'), { 'light.a': 'Ancien' });

    segment(m).props.onChange(true); m.rendre();
    assert.ok(m.texte().includes('S’applique aussi à : Objets, Favoris.') && m.texte().includes('Remplace : Objets · Ancien.'), m.texte());
    m.appuyer(enregistrer());
    assert.equal(labels('loggia_objlayout', 'objets')['light.a'], 'Lecture');
    assert.equal(labels('loggia_roomlayout', 'Salon')['light.a'], 'Lecture', 'la vue d’où l’on écrit aussi');
    assert.equal(S.cfgVal('loggia_epingles', [])[0].nom, 'Lecture');
    const bandeau = evts.find(e => e && e.texte === 'Nom changé dans toutes les vues');
    assert.ok(bandeau && typeof bandeau.defaire === 'function', 'le bandeau « Annuler »');
    bandeau.defaire();
    assert.equal(labels('loggia_objlayout', 'objets')['light.a'], 'Ancien');
    assert.deepEqual(labels('loggia_roomlayout', 'Salon'), {});
    assert.deepEqual(S.cfgVal('loggia_epingles', []), ['light.a']);
  } finally { if (fenetre === undefined) delete globalThis.window; else globalThis.window = fenetre; }
});

test('une carte qui n’est nulle part ailleurs, un compteur de l’Énergie, une vue personnalisée : pas de choix à faire', () => {
  profils({});
  const hass = maison([st('light.a', 'on')]);
  const p = { nom: 'x', origine: 'x', hass, onClose() {}, fermer() {} };
  const ed = { labelOf: () => null, rename() {} };
  assert.equal(segment(monter(Corps, { ...p, id: 'dev:light.a', ed: { ...ed, ou: { cle: 'loggia_enlayout', scope: 'energie' } } })), undefined);
  assert.equal(segment(monter(Corps, { ...p, id: 'light.a', ed })), undefined);
});

test('« Modifier » un favori : la feuille des pièces, avec « Changer la carte » ; sans entité, la petite fiche', () => {
  profils({ loggia_epingles: { __profils: { 0: ['light.a'] } } });
  const hass = maison([st('light.a', 'on', { friendly_name: 'Lampe' })]);
  const faits = [];
  const base = { hass, cle: 'loggia_epingles', nom: 'Lampe', sous: null, onClose() {}, onNom: (x, f) => faits.push(f(x)), onRelire() {}, onTaille: () => faits.push('taille'), onLargeur: () => faits.push('largeur'), onChanger: (x) => faits.push(x), onRetirer: () => faits.push('retire') };
  const e = G.FicheCarte({ ...base, x: 'light.a' });
  assert.equal(e.type, F.CardEditSheet, 'la même feuille que partout');
  assert.equal(e.props.origine, 'Lampe');
  e.props.ed.rename('light.a', 'Lecture'); e.props.onChanger('Lecture'); e.props.ed.basculerCompact(); e.props.ed.basculerLarge(); e.props.ed.remove();
  assert.deepEqual(faits, [{ t: 'compacte', id: 'light.a', nom: 'Lecture' }, { t: 'compacte', id: 'light.a', nom: 'Lecture' }, 'taille', 'largeur', 'retire']);
  const m = monter(Corps, { ...e.props, fermer() {} });
  assert.ok(m.texte().includes('Changer la carte') && !m.texte().includes('Épinglée'), 'pas de réglage en double avec « Supprimer »');
  assert.ok(m.trouver(x => x.type && x.type.name === 'ChoixIcone').length === 1, 'l’icône se choisit');
  for (const x of [{ t: 'horloge', id: 'horloge:1' }, { t: 'tpl', id: 'tpl:1', name: 'T', src: '' }]) assert.notEqual(G.FicheCarte({ ...base, x }).type, F.CardEditSheet);
  // Sans clé de profil (une vue personnalisée, commune à la maison), le nom ne vaudrait que pour elle.
  assert.equal(G.FicheCarte({ ...base, cle: null, x: 'light.a' }).props.ed.ou, null);
  assert.notEqual(G.FicheCarte({ ...base, onNom: null, x: 'light.a' }).type, F.CardEditSheet);
});

test('l’aperçu de la feuille montre l’icône du domaine : un plafonnier n’est pas une prise', () => {
  assert.ok(lire('src/edition/feuilles.jsx').includes('domActuel && domActuel.fi ? <Fi i={domActuel.fi} size={22} /> : <PlugIcon size={22} />'));
});

test('au doigt, « Mode édition » referme le menu : il restait par-dessus les cartes à modifier', () => {
  assert.ok(MONOLITHE.includes('() => { setEditMode(e => !e); if (tactile || (window.innerWidth || 0) <= 820) setNavOpen(false); }'), 'sur une tablette aussi, où le menu est un tiroir');
});

test('une rangée de pastilles trop longue part de la première : centrée, elle la coupait', () => {
  assert.ok(/className="o-chipsrow" style=\{\{[^}]*justifyContent: 'safe center'/.test(lire('src/cartescustom/galerie.jsx')));
});

test('une vue personnalisée ouvre la même feuille ; le nom reste dans son entrée, sans « Toutes les vues »', () => {
  const vue = lire('src/cartescustom/vue.jsx');
  // ASSERTION MODIFIÉE (29/12, ADR 0438) : le nom, la taille et la largeur passent par `majCarte` ; le geste est joué dans relecture_2912.
  assert.ok(vue.includes('if (fiche && cvKey(fiche) === cvKey(x)) setFiche(n);'));
  const appel = vue.slice(vue.indexOf('<FicheCarte '), vue.indexOf('onClose={() => setFiche(null)} />'));
  assert.ok(appel.includes('hass={hass} onNom={majCarte}') && !appel.includes('cle='), 'commune à toute la maison, elle n’écrit pas dans les vues d’un profil');
});

test('l’Accueil branche ses favoris, et la galerie ne pèse plus sur le démarrage', () => {
  const b = lire('src/accueil/briques.jsx');
  assert.ok(b.includes('hass={hass} cle="loggia_epingles" onNom={majCarte} onRelire={() => setEps(lireEpingles())}'));
  assert.ok(b.includes('if (fiche && cvKey(fiche) === cvKey(x)) setFiche(n);'), 'nommée, une compacte change de clé : la fiche la suit');
  const g = lire('src/cartescustom/galerie.jsx');
  assert.ok(!/^function (FicheCarte|CarteAjoutSheet|ChipsEditSheet|CarteApercu)\(/m.test(g) && (g.match(/import\('\.\.\/edition\/galeriecartes\.jsx'\)/g) || []).length === 3);
  assert.ok(!/from '\.\.?\/(edition\/)?(galeriecartes|nompartout|apercus)/.test(g + b + lire('src/edition/disposition.jsx') + lire('src/edition/briques.jsx')), 'un import statique la ramènerait');
});
