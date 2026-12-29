// ─────────────────────────────────────────────────
// Suite de l'audit (27/12, U24 à U35, ADR 0430) : les scénarios et leur fiche, le
// mode édition, l'orbe de l'Énergie et le ciel du matin.
//
// Les gestes sont joués par le harnais des crochets (tests/crochets.mjs) : la carte
// en édition, la fiche à moitié remplie, les deux appuis. Ce qui tient au dessin se
// lit dans la source ; les contrastes et les débordements ont été mesurés à l'écran.
// ─────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monter, texteDe, parcourir, horlogeFausse } from './crochets.mjs';
import { creerRetour } from '../src/retour.js';
import { ICONES_SCENARIO } from '../src/scenarios.js';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);
const { setLoggiaState } = await import('../src/state.js');
const { CarteScenario } = await import('../src/app/scenarios.jsx');
const FicheScenario = (await import('../src/fichescenario.jsx')).default;
const { FeuilleAlerte, Saisie, useSaisie } = await import('../src/ui.jsx');
const { NOMS_ICONES_SCENARIO } = await import('../src/nomsicones.js');
const { hauteurEau } = await import('../src/anneau.jsx');
const { useRangerLibre } = await import('../src/glisser.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8').replace(/\r\n/g, '\n');
const etatVide = () => setLoggiaState({ index: null, ent: {}, cfg: {}, resolved: null, save: null });
const boutons = (arbre) => { const out = []; parcourir(arbre, (n) => { if (n.type === 'button') out.push(n); }); return out; };

const SCN = { id: 'pars', nom: 'Je pars', icone: 'running', teinte: 'accent', actions: [{ famille: 'lumieres', geste: 'eteindre', portee: 'maison', si: 'toujours' }], integre: false };
const BRIQUES = { ChoixIcone: () => null, FicheRangee: () => null, RmBascule: () => null, boutonEdition: () => ({}), BOUTON_PETIT: {} };
const fiche = (props) => {
  etatVide();
  const m = monter(FicheScenario, { onEnregistrer: () => Promise.resolve(), onClose: () => {}, briques: BRIQUES, ...props });
  const dedans = () => m.arbre.props.children(() => {});
  /* Ce que la fiche déclare de saisi. Le formulaire est joué à part : `quitter(partir)` rend `true` s'il part sans rien demander. */
  const declaree = () => { let p = null; parcourir(dedans(), (n) => { if (n.type === Saisie) p = n.props; }); return p; };
  let quitter = null;
  const saisie = monter((p) => { quitter = useSaisie(p.v, p.titre); return null; }, declaree());
  return { m, dedans, declaree, quitter: (partir) => { saisie.proprietes(declaree()); return quitter(partir); },
    bouton: (re) => boutons(dedans()).filter(b => re.test(texteDe(b))),
    champ: () => { let c = null; parcourir(dedans(), (n) => { if (n.props && n.props.id === 'o-scn-nom' && n.type === 'input') c = n; }); return c; },
    manque: () => { let t = ''; parcourir(dedans(), (n) => { if (n.props && n.props.id === 'o-scn-manque') t = texteDe(n); }); return t; } };
};
/* `alerter` passe par un événement que l'hôte reçoit ; sans hôte, il joue son repli. */

// ── U24 : en édition, rien ne part ───────────────────────────────────────────
test('U24 — en édition, toucher la carte d’un scénario ouvre sa fiche et ne lance rien', () => {
  etatVide();
  const journal = [];
  const props = { s: SCN, onLancer: (id) => journal.push('lancer ' + id), onArreter: (id) => journal.push('arrêter ' + id), onModifier: (s) => journal.push('fiche ' + s.id) };
  const clic = (p) => { const b = boutons(monter(CarteScenario, p).arbre)[0]; b.props.onClick({ currentTarget: null, clientX: 0, clientY: 0 }); return b; };
  assert.equal(clic(props).props['aria-label'], 'Lancer Je pars');
  const b = clic({ ...props, edition: true });
  assert.deepEqual(journal, ['lancer pars', 'fiche pars'], 'en édition, la carte lance encore');
  assert.equal(b.props['aria-label'], 'Modifier Je pars', 'le nom dit encore « Lancer »');
  // Un script qui tourne ne s'arrête pas non plus d'ici ; un script injoignable s'ouvre, c'est là qu'on le répare.
  journal.length = 0;
  clic({ ...props, s: { ...SCN, lien: 'script.x', arretable: true, en_cours: 1 }, edition: true });
  assert.equal(clic({ ...props, s: { ...SCN, lien_indispo: true }, edition: true }).props.disabled, false);
  assert.deepEqual(journal, ['fiche pars', 'fiche pars']);
});

test('U24, U28 — sans le droit de composer, la carte en édition se range et ne fait rien d’autre', () => {
  etatVide();
  const journal = [];
  const b = boutons(monter(CarteScenario, { s: SCN, edition: true, onLancer: () => journal.push('lancé') }).arbre)[0];
  b.props.onClick({ currentTarget: null, clientX: 0, clientY: 0 });
  assert.deepEqual(journal, []);
  assert.equal(b.props['aria-disabled'], true);
  assert.equal(b.props.disabled, false, '`disabled` sortirait la carte du parcours au clavier, devant ses flèches');
});

test('U24 — les ambiances de la page dorment en édition, au doigt comme au clavier', () => {
  const v = lire('src/vues/scenarios.jsx');
  assert.ok(v.includes("<div inert={edit ? '' : undefined}"), '`inert` : ni appui, ni clavier');
  assert.ok(v.indexOf("inert={edit ? '' : undefined}") < v.indexOf('<ScenesContent hass={hass} />'));
});

// ── Le bandeau dit vrai : glisser et flèches, en édition aussi ─────────────────
test('en édition, les flèches du clavier rangent un scénario, avec ou sans le droit de le modifier', () => {
  etatVide();
  const journal = [];
  const touche = (props, key) => { const b = boutons(monter(CarteScenario, { s: SCN, edition: true, onDeplacer: (pas) => journal.push(pas), ...props }).arbre)[0]; let retenue = false; b.props.onKeyDown({ key, preventDefault: () => { retenue = true; } }); return { b, retenue }; };
  assert.equal(touche({ onModifier: () => {} }, 'ArrowRight').retenue, true);
  const sans = touche({}, 'ArrowLeft').b;
  assert.deepEqual(journal, [1, -1]);
  assert.equal(sans.props['aria-disabled'], undefined, 'elle se range encore : elle n’est pas inerte');
  assert.equal(sans.props['aria-label'], 'Déplacer Je pars');
  assert.equal(touche({}, 'Enter').retenue, false, 'Entrée garde son rôle'); assert.equal(journal.length, 2);
  // Hors édition, aucune touche n'est prise.
  assert.equal(boutons(monter(CarteScenario, { s: SCN, onLancer: () => {} }).arbre)[0].props.onKeyDown, undefined);
});

/* Une grille de deux cartes, assez vraie pour le geste : `useRangerLibre` lit des boîtes, une clé et un propriétaire. */
function grille(options) {
  const journal = [];
  const corps = { enfants: 0, appendChild() { this.enfants += 1; } };
  const doc = { body: corps, addEventListener() {}, removeEventListener() {}, getSelection: () => null };
  const carte = (id, x) => { const e = { ownerDocument: doc, attributs: { 'data-id': id }, parentElement: null, tagName: 'BUTTON', classList: { contains: () => false },
    getAttribute: (n) => e.attributs[n] ?? null, setAttribute: (n, v) => { e.attributs[n] = v; }, removeAttribute: (n) => { delete e.attributs[n]; },
    getBoundingClientRect: () => ({ left: x, right: x + 100, top: 0, bottom: 100, width: 100, height: 100 }), closest: () => e, contains: (y) => y === e, setPointerCapture: () => {},
    cloneNode: () => ({ style: {}, remove: () => { corps.enfants -= 1; } }) }; return e; };
  const cartes = [carte('a', 0), carte('b', 100)];
  const boite = { contains: () => true, querySelectorAll: () => cartes };
  const m = monter((p) => ({ type: 'div', props: useRangerLibre(p) }), { onRanger: (x, y) => journal.push(x + ' → ' + y), onPrise: (x) => journal.push('prise ' + x), ...options });
  const g = m.arbre.props;
  const ev = (x, plus) => ({ button: 0, buttons: 1, pointerId: 1, clientX: x, clientY: 50, target: cartes[0], currentTarget: boite, ...plus });
  return { journal, cartes, corps, poser: (type) => g.onPointerDown(ev(50, { pointerType: type })), bouger: (x, plus) => g.onPointerMove(ev(x, plus)), lacher: () => g.onPointerUp({}) };
}

test('en édition, la souris saisit dès qu’elle bouge, le doigt après 200 ms ; hors édition, une demi-seconde pour les deux', () => {
  const h = horlogeFausse(); h.installer();
  try {
    let g = grille({ edition: true });
    g.poser('mouse'); g.bouger(53); assert.deepEqual(g.journal, [], 'trois pixels : un clic');
    g.bouger(60); assert.deepEqual(g.journal, ['prise a']); assert.equal(g.cartes[0].attributs['data-range'], 'prise');
    g.bouger(150); g.lacher(); assert.deepEqual(g.journal, ['prise a', 'a → b']);
    assert.equal(g.corps.enfants, 0, 'la copie reste à l’écran'); assert.equal(g.cartes[1].attributs['data-range'], undefined);
    g = grille({ edition: true });
    g.poser('touch'); h.avancer(150); assert.deepEqual(g.journal, []); h.avancer(60); assert.deepEqual(g.journal, ['prise a']); g.lacher();
    // Un doigt qui part avant fait défiler : il ne saisit rien.
    g = grille({ edition: true });
    g.poser('touch'); g.bouger(80); h.avancer(600); assert.deepEqual(g.journal, []);
    // Relâchée hors de la grille, la souris revient sans bouton : rien n'est saisi.
    g = grille({ edition: true });
    g.poser('mouse'); g.bouger(90, { buttons: 0 }); g.bouger(150, { buttons: 0 }); assert.deepEqual(g.journal, []);
    g = grille({});
    g.poser('mouse'); h.avancer(300); assert.deepEqual(g.journal, []); h.avancer(250); assert.deepEqual(g.journal, ['prise a']); g.lacher();
  } finally { h.restaurer(); }
});

test('les favoris de l’Accueil se glissent en édition : la section leur laisse la main, la rangée défile', () => {
  const a = lire('src/accueil/briques.jsx'), css = lire('src/index.css');
  assert.ok(a.includes('const rangerFav = useRangerLibre({ edition: edit, onPrise: () => { appuiRef.current = false; }, onRanger:'), 'saisi, un favori n’ouvre pas sa fiche au lâcher');
  assert.ok(a.includes("<div {...rangerFav} data-cartes={edit ? '1' : undefined} className=\"o-favrow\""));
  assert.ok(css.includes('.o-favrow[data-cartes] .o-pointille { touch-action: pan-x pan-y !important; }'));
  assert.ok(css.includes('[data-range="prise"] { opacity: .35 !important;'), 'la carte saisie reste pleine sous sa copie');
});

// ── U25 : une fiche à moitié remplie ne se perd pas ──────────────────────────
test('U25 — une fiche intacte se ferme ; dès qu’on a écrit, elle demande', () => {
  const f = fiche({ scenario: null });
  // ASSERTIONS MODIFIÉES (27/12, ADR 0432) : la fiche déclare ce qu'elle a de saisi (`Saisie`), la feuille pose la question.
  assert.equal(f.quitter(() => {}), true, 'une fiche qu’on n’a fait qu’ouvrir pose une question');
  f.champ().props.onChange({ target: { value: 'Soirée jeux' } }); f.m.rendre();
  const fermee = [];
  assert.equal(f.quitter(() => fermee.push(1)), false, 'la fiche se ferme et perd la saisie');
  // Sans hôte des alertes (l'écran de secours), le repli ferme : on ne reste jamais enfermé.
  assert.deepEqual(fermee, [1]);
  // Revenue à son point de départ, elle se ferme de nouveau sans rien demander.
  f.champ().props.onChange({ target: { value: '' } }); f.m.rendre();
  assert.equal(f.quitter(() => {}), true);
});

test('U25 — la question : « Continuer la saisie » d’abord, « Abandonner » dessous', () => {
  const code = lire('src/fichescenario.jsx');
  assert.ok(code.includes("tr('Abandonner les changements ?') : tr('Abandonner ce scénario ?')"));
  // ASSERTION MODIFIÉE (27/12, ADR 0432) : la question vit dans `ui.jsx`, la même pour toutes les fiches.
  assert.ok(lire('src/ui.jsx').includes("action: { libelle: tr('Abandonner'), faire: partir, rester: tr('Continuer la saisie') }, repli: partir }"));
  const journal = [];
  const f = monter(FeuilleAlerte, { titre: 'Abandonner ?', texte: 'x', action: { libelle: 'Abandonner', faire: () => journal.push('abandon'), rester: 'Continuer' }, onClose: () => {} });
  const bs = boutons(f.arbre.props.children(() => journal.push('fermée')));
  assert.deepEqual(bs.map(texteDe), ['Continuer', 'Abandonner'], 'le premier bouton, celui du clavier, ne doit rien perdre');
  assert.equal(bs[0].props.style.background, 'var(--o-accent-fond)');
  assert.equal(bs[1].props.style.color, 'var(--o-bad)');
  bs[0].props.onClick(); assert.deepEqual(journal, ['fermée']);
  bs[1].props.onClick(); assert.deepEqual(journal, ['fermée', 'fermée', 'abandon']);
  // Une alerte ordinaire garde son seul bouton bleu.
  const g = monter(FeuilleAlerte, { titre: 'Import', texte: 'x', action: { libelle: 'Effacer', faire: () => {} }, onClose: () => {} });
  const un = boutons(g.arbre.props.children(() => {}));
  assert.equal(un.length, 1); assert.equal(un[0].props.style.background, 'var(--o-accent-fond)');
});

test('U25 — tous les gestes de fermeture passent par la question de la feuille', () => {
  const ui = lire('src/ui.jsx');
  const b = ui.slice(ui.indexOf('export function BottomSheet('), ui.indexOf('\n}\n', ui.indexOf('export function BottomSheet(')));
  // ASSERTIONS MODIFIÉES (27/12, ADR 0432) : la question vient du registre des saisies (`laisser`), la même pour les cinq gestes et pour
  // toutes les fiches ; plus aucune feuille ne reçoit sa garde à elle.
  assert.ok(b.includes('return laisser(saisies.values(), partir);'));
  assert.ok(b.includes('const demander = () => quitter(close);'));
  assert.ok(b.includes('partiDuVoile.current) demander(); }}'), 'le voile');
  assert.ok(b.includes("if (e.key === 'Escape') { e.stopPropagation(); demander(); return; }"), 'Échap');
  assert.ok(b.includes('if (!(dy > 120 || lance) || !quitter(descendre)) {'), 'la poignée');
  assert.ok(b.includes('useCoucheRetour(true, demander);'), 'Retour');
  assert.ok(b.includes('<FermerCtx.Provider value={demander}>'), 'la croix');
  assert.ok(b.includes('children(close)'), 'une fiche enregistrée se ferme sans question');
});

test('U25 — Retour sur une fiche qui refuse : sa couche reste, et le Retour suivant la redemande', () => {
  const entrees = [{ etat: null }]; let i = 0; const ecoutes = {};
  const minuteries = [];
  const r = creerRetour({ minuter: (f, t) => { const m = { f, t }; minuteries.push(m); return m; }, oublier: (m) => { if (m) m.f = () => {}; } });
  const history = { get state() { return entrees[i].etat; }, pushState(s) { entrees.splice(i + 1); entrees.push({ etat: s }); i += 1; }, replaceState(s) { entrees[i] = { etat: s }; }, go() {} };
  const arreter = r.demarrer({ history, addEventListener: (t, f) => { (ecoutes[t] = ecoutes[t] || []).push(f); }, removeEventListener: () => {} }, { vue: 'scenes', ouvrir: () => {}, occupe: () => false });
  const passer = () => minuteries.splice(0).forEach(m => { if (m.t <= 1000) m.f(); });
  let refuse = true; const journal = [];
  r.poserCouche(() => { journal.push('demande'); return refuse ? false : undefined; });
  (ecoutes.pointerdown || []).forEach(f => f({})); passer();
  assert.equal(r.lire().couches, 1);
  const retour = () => { i = Math.max(0, i - 1); (ecoutes.popstate || []).forEach(f => f({ state: entrees[i].etat })); passer(); };
  retour();
  assert.deepEqual(journal, ['demande']);
  assert.equal(r.lire().couches, 1, 'la fiche encore ouverte a perdu sa couche : le Retour suivant quitterait la page');
  refuse = false; retour();
  assert.deepEqual(journal, ['demande', 'demande']);
  assert.equal(r.lire().couches, 0);
  arreter();
});

// ── U26, U29, U30, U31 : la fiche ─────────────────────────────────────────────
test('U26 — la fiche demande le nom, puis les actions, puis l’icône et la teinte', () => {
  const c = lire('src/fichescenario.jsx');
  const ordre = ['id="o-scn-nom"', "{tr('Nature')}</div>", "nature === 'maison' ? blocMaison :", '<ChoixIcone ', "{trSens('Teinte · carte')}</div>", "titre={tr('Sur l’Accueil')}"].map(x => c.indexOf(x, c.indexOf('<BottomSheet')));
  assert.ok(ordre.every(x => x > 0), 'un bloc de la fiche a changé de nom : ' + ordre);
  assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b), 'l’ordre des blocs');
});

test('U29 — « Enregistrer » grisé dit ce qui manque : un nom, une action, la pièce d’une action', () => {
  const f = fiche({ scenario: null });
  const enregistrer = () => f.bouton(/^Enregistrer$/)[0];
  assert.equal(enregistrer().props.disabled, true); assert.equal(f.manque(), 'Donnez un nom au scénario.');
  f.champ().props.onChange({ target: { value: 'Apéro' } }); f.m.rendre();
  assert.equal(enregistrer().props.disabled, true); assert.equal(f.manque(), 'Ajoutez au moins une action.');
  assert.equal(enregistrer().props['aria-describedby'], 'o-scn-manque', 'un lecteur d’écran ne sait pas pourquoi il est grisé');
  f.bouton(/^Lumières$/)[0].props.onClick(); f.m.rendre();
  assert.equal(enregistrer().props.disabled, false); assert.equal(f.manque(), '');
  f.bouton(/^Une pièce$/)[0].props.onClick(); f.m.rendre();
  assert.equal(f.manque(), 'Choisissez une pièce.', 'une action « Une pièce » sans pièce ne viserait rien');
});

test('U29 — un scénario déjà là se renomme et se masque sans qu’on lui réclame d’action', () => {
  const vide = fiche({ scenario: { ...SCN, actions: [] } });
  assert.equal(vide.manque(), '');
  // Mais lui retirer sa dernière action demande d'en remettre une.
  const plein = fiche({ scenario: SCN });
  plein.bouton(/^$/).find(b => b.props.title === 'Retirer').props.onClick(); plein.m.rendre();
  assert.equal(plein.manque(), 'Ajoutez au moins une action.');
});

test('U30 — « Remettre d’origine » demande deux appuis, et se désarme en quatre secondes', () => {
  const h = horlogeFausse(); h.installer();
  try {
    const partis = [];
    const f = fiche({ scenario: { ...SCN, id: 'cinema', integre: true, modifie: true }, onEnregistrer: (p) => { partis.push(p); return Promise.resolve(); } });
    const b = () => f.bouton(/^Remettre d’origine( \?)?$/)[0];
    b().props.onClick(); f.m.rendre();
    assert.deepEqual(partis, []); assert.equal(texteDe(b()), 'Remettre d’origine ?'); assert.equal(b().props.style.background, 'var(--o-bad)');
    h.avancer(4000); f.m.effets();
    assert.equal(texteDe(b()), 'Remettre d’origine');
    b().props.onClick(); f.m.rendre(); b().props.onClick();
    assert.deepEqual(partis, [{ reinitialiser: 'cinema' }]);
  } finally { h.restaurer(); }
});

test('U31 — « Pièce de la TV ou de l’enceinte » ne se propose qu’aux scénarios qui savent la trouver', () => {
  const choix = (scenario) => { const f = fiche({ scenario }); let l = ''; parcourir(f.dedans(), (n) => { if (n.props && Array.isArray(n.props.options) && n.props.options[0] && n.props.options[0].id === '') l = l || n.props.options[0].label; }); return l; };
  const piece = [{ famille: 'lumieres', geste: 'eteindre', portee: 'piece', piece: null, si: 'toujours' }];
  assert.equal(choix({ ...SCN, actions: piece }), 'Choisir…');
  assert.equal(choix({ ...SCN, id: 'cinema', integre: true, actions: piece }), 'Pièce de la TV ou de l’enceinte');
});

test('U31 — les quarante icônes d’un scénario ont un nom, dans les sept langues', async () => {
  const icones = ICONES_SCENARIO; assert.equal(icones.length, 40);
  const noms = NOMS_ICONES_SCENARIO();
  assert.deepEqual(icones.filter(i => !noms[i]), [], 'des icônes sans nom : la fiche écrirait leur identifiant anglais');
  assert.equal(new Set(Object.values(noms)).size, Object.keys(noms).length, 'deux icônes du même nom');
  for (const l of ['en', 'de', 'nl', 'it', 'es', 'pl']) {
    const cat = (await import('../src/langues/' + l + '.js')).default;
    assert.deepEqual(Object.values(noms).filter(n => !cat[n]), [], l);
  }
});

// ── U27, U28 : ajouter se voit, à qui le peut ─────────────────────────────────
test('U27, U28 — « Ajouter » à droite du titre pour un administrateur ; un compte ordinaire range seulement', () => {
  const v = lire('src/vues/scenarios.jsx');
  assert.ok(v.includes('const peutComposer = !compteOrdinaire(hass);'));
  assert.ok(v.includes("<Fi i=\"plus\" size={13} />{tr('Ajouter')}"));
  assert.ok(v.includes("onAjouter={peutComposer ? () => setFiche('nouveau') : null}"));
  assert.ok(v.includes('{peutComposer && <button onClick={() => setFiche(s)}'), 'le crayon');
  assert.ok(v.includes("{edit && peutComposer && (\n            <button onClick={() => setFiche('nouveau')}"), 'la case de fin de grille');
  assert.ok(v.includes("tr('Mode édition : avancez ou reculez un scénario.')"));
});

// ── U32, U33 : le mode édition ────────────────────────────────────────────────
test('U32 — chaque bouton d’une carte prend la place de son mot, et un pictogramme quand elle manque', () => {
  const e = lire('src/edition/briques.jsx'), a = lire('src/accueil/briques.jsx'), css = lire('src/index.css');
  assert.ok(e.includes("({ flex: '1 1 auto', minWidth: 'max-content',"));
  assert.equal((e.match(/className="o-ed-paire" data-mots=\{motsEdition\(\)\}/g) || []).length, 2, 'les cartes d’entités, standard et compacte');
  assert.equal((a.match(/className="o-ed-paire" data-mots=\{motsEdition\(\)\}/g) || []).length, 2, 'les cartes des pièces');
  assert.ok(css.includes('.o-ed-paire { container-type: inline-size; }'));
  for (const px of [113, 131, 149]) assert.ok(css.includes('@container (max-width: ' + px + 'px) { .o-ed-paire'), px + ' px');
});

test('U33 — les ciels à essayer ont leur rangée sous les chiffres du bandeau', () => {
  const d = lire('src/accueil/dashboard.jsx');
  assert.ok(!d.includes("position: 'absolute', bottom: 14, right: 18"), 'les icônes recouvrent de nouveau les chiffres');
  const i = d.indexOf('className="o-essai-ciel o-doigt-serre"');
  assert.ok(i > d.indexOf('className="o-banner-metrics"'), 'la rangée vient après les chiffres');
  assert.match(lire('src/index.css'), /\.o-essai-ciel \{ position: relative; display: flex; flex-wrap: wrap;/);
});

// ── U34, U35 : ce qui se lit ──────────────────────────────────────────────────
test('U34 — les mots de l’orbe passent au blanc quand l’eau est derrière eux', () => {
  assert.equal(hauteurEau(0), 0.16); assert.ok(Math.abs(hauteurEau(100) - 0.78) < 1e-9);
  assert.equal(hauteurEau(-5), hauteurEau(0)); assert.equal(hauteurEau(140), hauteurEau(100));
  const e = lire('src/views/energie.jsx'), css = lire('src/index.css');
  assert.ok(e.includes('const eau = hauteurEau(partPropre);'), 'l’encre et le niveau suivent la même part');
  // Du plus haut au plus bas : le titre se noie en dernier.
  const seuils = [...e.matchAll(/'o-en-coeur' \+ \(eau > (\.\d+) \? ' o-en-noye' : ''\)/g)].map(m => Number(m[1]));
  assert.equal(seuils.length, 3); assert.deepEqual(seuils, [...seuils].sort((a, b) => b - a));
  assert.ok(seuils[0] < hauteurEau(100), 'pleine, l’orbe laisse le titre en encre sombre sous l’eau');
  assert.match(css, /\.o-en-coeur \{ color: #fff; text-shadow:/);
  assert.match(css, /html\.loggia-light \.o-en-coeur:not\(\.o-en-noye\) \{ color: var\(--o-text\);/);
});

// ASSERTIONS MODIFIÉES (27/12, U36, ADR 0431) : `<main>` porte la classe du ciel ; plus aucune règle ne la cherche dans la page.
test('U35 — le matin, une ombre passe entre le soleil et les textes, et le nom est blanc', () => {
  const d = lire('src/accueil/dashboard.jsx'), css = lire('src/index.css');
  assert.ok(d.includes('{levant > 0 && <div className="o-wx3d-levant" style={{ opacity: levant }} />}'));
  const ligne = d.split('\n').find(l => l.includes('const levant = '));
  // La règle de l'écran, jouée : pleine le matin, partie passé midi, absente la nuit et sous un ciel couvert.
  const levant = (arcCiel, cover) => new Function('cielDe', 'cond3d', 'arcCiel', ligne.replace('const levant =', 'return'))(() => ({ cover }), '', arcCiel);
  assert.equal(levant(0.1, 0.1), 1); assert.equal(levant(0.35, 0.46), 1);
  assert.ok(levant(0.45, 0.1) > 0 && levant(0.45, 0.1) < 1);
  for (const [a, c] of [[0.6, 0.1], [0.9, 0.1], [1.3, 0], [-0.3, 0], [0.1, 0.88]]) assert.ok(!(levant(a, c) > 0), a + ' / ' + c);
  assert.ok(css.includes('html.loggia-light .o-wx3d-levant { display: none; }'));
  assert.ok(css.includes('main.o-ciel-la .o-greet-name,\nmain.o-ciel-la .o-greet-facts { color: #fff !important; }'));
});
