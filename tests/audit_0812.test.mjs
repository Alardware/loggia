/* TEST AJOUTÉ (08/12) — audit du 08/12 : les points cochés A1, W1, W18, A2 (C1 vit dans objets.test.mjs).
 *
 *  - A1 : la liste « Ce que Loggia a trouvé » (premier lancement) arrive d'un bloc, avec l'entrée des autres étapes. Ses lignes
 *    entraient l'une après l'autre depuis `opacity: 0` : la dernière cascade (partie partout le 21/08), et une liste invisible
 *    quand les animations sont réduites, `animation: none` (index.css) coupant leur apparition.
 *  - W1 : `site/llms.txt` ne dit plus que le site ne charge rien d'ailleurs. Les deux exceptions, que la politique de
 *    confidentialité nommait déjà, y sont : les logos des intégrations et le fond de carte de la démo.
 *  - W18 : rien de suivi par git ne nomme les projets comparés lors des revues (règle « pas de source publique »). Les mots
 *    sont écrits en morceaux, pour que ce fichier ne se trouve pas lui-même. Le nom d'une icône de la police (`fi-rr-…`) n'en
 *    est pas un : les feuilles de police sont écartées.
 *  - A2 : la grille des pièces est toute au trait. Le canapé, le lit et l'ourson étaient des tracés pleins ; le lit et l'ourson
 *    viennent de la police, le canapé est un dessin au trait (`TRAIT_SVG`).
 *  - Vu en passant (09/12) : l'écran d'arrivée écrivait « 1 appareils mesurés ». Il prend le singulier par `trN`, comme les
 *    lignes voisines ; le pluriel polonais de Seba882 ne change pas. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282)

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');

test('A1 : la liste de l’arrivée arrive d’un bloc, et reste visible quand les animations sont réduites', () => {
  const onb = lire('src', 'Onboarding.jsx');
  assert.ok(onb.includes("{etape === 'trouve' && (\n          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, animation: entree }}>"),
    'l’étape « Ce que Loggia a trouvé » n’entre plus comme les autres étapes');
  assert.ok(onb.includes("{trouve.map((d) => (\n                  <div key={d.cle} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 13px', borderRadius: 14, background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)' }}>"),
    'une ligne de la liste a retrouvé une animation à elle : la cascade revient');
  assert.ok(!/animationDelay/.test(onb), 'un délai d’animation est revenu sur l’écran d’arrivée');
  assert.ok(!/opacity: 0, animation: 'o-viewIn/.test(onb), 'une ligne de l’arrivée repart à `opacity: 0` : invisible en mouvement réduit');
  // La règle qui coupe tout en mouvement réduit est toujours là : c'est elle qui rendait la ligne invisible.
  assert.match(lire('src', 'index.css'), /@media \(prefers-reduced-motion: reduce\) \{\s*\* \{ animation: none !important; \}/,
    'la coupure générale des animations a changé : revoir A1');
});

test('W1 : llms.txt dit ce que le site charge d’ailleurs', () => {
  const l = lire('site', 'llms.txt');
  assert.ok(!/loads nothing from third parties/i.test(l), 'llms.txt promet de nouveau que rien ne vient d’ailleurs');
  // Des noms d'hôte cherchés comme des mots du texte (expressions ancrées), pas comme des adresses à filtrer.
  const OSM = /(^|[^\w.-])tile\.openstreetmap\.org(?![\w.-])/;
  const MARQUES = /(^|[^\w.-])brands\.home-assistant\.io(?![\w.-])/;
  assert.ok(/`tile\.openstreetmap\.org`/.test(l) && /`brands\.home-assistant\.io`/.test(l), 'llms.txt ne nomme plus les deux exceptions');
  const politique = lire('site', 'legal', 'confidentialite.html');
  assert.ok(OSM.test(politique) && MARQUES.test(politique), 'la politique de confidentialité ne dit plus la même chose');
});

function indexGit() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: RACINE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

test('W18 : aucun fichier suivi ne nomme un projet comparé', (t) => {
  const fichiers = indexGit();
  if (fichiers == null) { t.skip('pas de dépôt git ici'); return; }
  assert.ok(fichiers.length > 100, 'le balayage de l’index est cassé : ' + fichiers.length + ' fichiers');
  const noms = ['Glad' + 'ys', 'Glass' + 'Home', 'Domus' + 'UI', 'Mush' + 'room', 'dwains' + '-dashboard', 'Bobsilvio/' + 'oikos'];
  const motif = new RegExp(noms.join('|'), 'i');
  const texte = /\.(m?js|jsx|css|md|py|json|html|txt|ya?ml|toml)$/;
  const fautifs = fichiers.filter(f => texte.test(f) && !/(^|\/)fonts\//.test(f) && basename(f) !== 'audit_0812.test.mjs'
    && existsSync(join(RACINE, f)) && motif.test(readFileSync(join(RACINE, f), 'utf8')));
  assert.deepEqual(fautifs, [], 'un fichier suivi nomme de nouveau un projet comparé : écrire « revue du JJ/MM »');
});

test('A2 : la grille des pièces est toute au trait', () => {
  const ico = lire('src', 'icones.jsx');
  const custom = ico.slice(ico.indexOf('const CUSTOM_SVG'), ico.indexOf('\n};', ico.indexOf('const CUSTOM_SVG')));
  for (const n of ['couch', 'bed-alt', 'teddy-bear']) assert.ok(!new RegExp("\\n  '?" + n + "'?:").test(custom), n + ' est de nouveau un tracé PLEIN');
  assert.match(ico, /const TRAIT_SVG = \{\n {2}couch: 'M/, 'le canapé au trait a disparu : le Séjour n’aurait plus d’icône');
  assert.ok(ico.includes('<path d={TRAIT_SVG[name]} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />'),
    'le canapé n’est plus dessiné au trait de la police (2 sur 24, bouts ronds)');
  const css = lire('public', 'fonts', 'uicons-regular-rounded.css');
  for (const n of ['bed-alt', 'teddy-bear']) assert.ok(css.includes('.fi-rr-' + n + ':before'), n + ' n’est plus dans la police : la Chambre n’aurait plus d’icône');
});

test('Vu en passant : l’arrivée dit « 1 appareil mesuré » au singulier', async () => {
  const onb = lire('src', 'Onboarding.jsx');
  assert.ok(onb.includes("trN(energie.devices.length, '{n} appareil mesuré', '{n} appareils mesurés')"),
    'l’arrivée ne passe plus par `trN` pour les appareils mesurés');
  assert.ok(!onb.includes("tr('{n} appareils mesurés'"), 'l’arrivée écrit de nouveau le pluriel quel que soit le nombre');
  for (const code of ['en', 'de', 'nl', 'it', 'es', 'pl']) {
    const cat = (await import(`../src/langues/${code}.js`)).default;
    const un = cat['{n} appareil mesuré'];
    assert.equal(typeof un, 'string', `${code} : le singulier manque`);
    assert.ok(un.includes('{n}'), `${code} : le singulier perd le nombre`);
    assert.notEqual(un, cat['{n} appareils mesurés'], `${code} : le singulier recopie le pluriel`);
  }
  // Le pluriel polonais garde les formes de Seba882 ; le singulier ajouté reprend sa forme « one ».
  const pl = (await import('../src/langues/pl.js')).default;
  assert.deepEqual(pl['{n} appareils mesurés'], { one: '{n} mierzone urządzenie', few: '{n} mierzone urządzenia', many: '{n} mierzonych urządzeń', other: '{n} mierzonych urządzeń' });
  assert.equal(pl['{n} appareil mesuré'], pl['{n} appareils mesurés'].one);
});

// ── Lot T (couleur et lumière), suite du 09/12 : T1, T3, T4, T5, T10, T12, T13, T14. ──

const cssT = () => lire('src', 'index.css');
const blocT = (css, debut) => { const d = css.indexOf(debut); assert.ok(d >= 0, debut); return css.slice(d, css.indexOf('}', d)); };
const jetonT = (bloc, nom) => { const m = bloc.match(new RegExp(nom + ':\\s*([^;]+);')); assert.ok(m, nom); return m[1].trim(); };
// Clarté OKLab d'un hex (Björn Ottosson) : assez pour vérifier une échelle commune.
const clarteT = (hex) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4));
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return .2104542553 * l + .793617785 * m - .0040720468 * s;
};

test('T1 : les états partagent une clarté, les flux de l’Énergie parlent de leur sujet', () => {
  const css = cssT(), sombre = blocT(css, '\n:root {'), clair = blocT(css, '\nhtml.loggia-light {');
  // L'alerte sort de l'échelle, un cran plus sombre (L 0,72 / 0,50) : à L 0,80 la teinte 25 n'était qu'un saumon qu'on prenait
  // pour l'orange (planche du 09/12).
  for (const [nom, ls, lc] of [['--o-ok', .80, .46], ['--o-warn', .80, .46], ['--o-bad', .72, .50]]) {
    const s = jetonT(sombre, nom), c = jetonT(clair, nom);
    assert.ok(/^#[0-9a-f]{6}$/i.test(s) && /^#[0-9a-f]{6}$/i.test(c), nom + ' : en hex, la garde ne lit pas oklch()');
    assert.ok(Math.abs(clarteT(s) - ls) < .03, nom + ' sombre hors de l’échelle (L ≈ ' + ls + ') : ' + s);
    assert.ok(Math.abs(clarteT(c) - lc) < .03, nom + ' clair hors de l’échelle (L ≈ ' + lc + ') : ' + c);
  }
  // Réseau gris-bleu, maison neutre chaud : plus de violet ni de rose pour dire le réseau et la maison.
  assert.equal(jetonT(sombre, '--o-flux-reseau'), '#9eb4ca');
  assert.equal(jetonT(sombre, '--o-flux-maison'), '#d8c8b2');
  const theme = lire('src', 'theme.js'), cles = theme.slice(theme.indexOf('const THEME_KEYS = ['), theme.indexOf('const LOGGIA_PRESETS'));
  ['solaire', 'panneau', 'maison', 'reseau', 've', 'batterie'].forEach(n => assert.ok(cles.includes("'--o-flux-" + n + "'"), 'le flux ' + n + ' resterait posé au thème suivant'));
  assert.ok(theme.includes('export function fluxDesEtats(etats)'), 'un thème sombre à palette propre tire ses flux de ses états');
});

test('T3 : une charte du mouvement, plus aucune transition « all »', () => {
  const css = cssT();
  assert.ok(css.includes('html { --o-dur-rapide: .28s; --o-dur: .25s; --o-dur-lente: .45s; --o-courbe: cubic-bezier(.22, .61, .36, 1); --o-rebond: cubic-bezier(.2, .8, .2, 1); --o-dur-vif: .12s; }'));
  // Une déclaration, pas la charte elle-même (son commentaire dit « jamais `all` ») : sur une ligne, hors des accents graves.
  for (const f of [css, lire('src', 'prisme.css')]) assert.ok(!/transition:[^;`\n]*\ball\b/.test(f), 'une transition « all » est revenue');
  assert.ok(!css.includes('.o-carte-meteo { container-type: inline-size; transition'), 'la transition morte de la carte météo est revenue');
});

test('T4 : une bascule commune, et plus de dépassement sur la pastille, le badge LIVE et l’appui d’un scénario', () => {
  const css = cssT(), rond = blocT(css, '.o-bascule-rond {');
  assert.ok(rond.includes('transform: translateX(0); transition: transform var(--o-dur-rapide) var(--o-courbe)'), 'le rond glisse sur la courbe sans rebond');
  assert.ok(css.includes('.o-bascule-rond[data-on] { transform: translateX(var(--o-bascule-course)); }'));
  assert.ok(css.includes('.o-navpill { transition: transform var(--o-dur-rapide) var(--o-courbe), height var(--o-dur) var(--o-courbe); }'));
  assert.ok(css.includes('@keyframes o-scenefxK { 0% { transform: scale(1); } 40% { transform: scale(.95); } 100% { transform: scale(1); } }'));
  const live = css.slice(css.indexOf('@keyframes o-liveIn'), css.indexOf('}', css.indexOf('to {', css.indexOf('@keyframes o-liveIn'))));
  assert.ok(!/scale\(1\.\d+\)/.test(live), 'le badge LIVE dépasse de nouveau sa taille');
});

test('T5 : Saphir ne pose plus de lueur bleue sous la carte survolée', () => {
  const b = lire('src', 'themes-bleus.js');
  assert.ok(!b.includes("'--o-shadow-hover': '0 22px 48px rgba(36,66,143,.45)'"));
  assert.ok(b.includes("'--o-shadow-hover': '0 20px 44px rgba(0,0,0,.5)'"), 'l’ombre neutre, comme Acier');
});

test('T10 : un pas de clarté plutôt qu’un halo', () => {
  assert.ok(cssT().includes('.o-sliding [data-fill] { filter: brightness(1.15); }'), 'le curseur qu’on glisse');
  const a = lire('src', 'views', 'assistant.jsx');
  assert.ok(!a.includes('0 0 10px 1px color-mix'), 'le point d’état de l’assistant a retrouvé son halo');
  assert.ok(a.includes("transition: 'background var(--o-dur) var(--o-courbe)',"));
  assert.ok(!lire('src', 'accueil', 'briques.jsx').includes("0 0 7px rgba(var(--o-warn-rgb)"), 'le point actif d’une carte de pièce');
});

test('T12 : trois flous, plus de chiffres écrits', () => {
  assert.ok(cssT().includes('html { --o-flou-carte: 16px; --o-flou-puce: 12px; --o-flou-fiche: 28px; }'));
  const fichiers = ['index.css', 'prisme.css', 'ui.jsx', 'pinmodal.jsx', 'camcommandes.jsx', 'engraphes.jsx', 'chrome/entete.jsx', 'chrome/navmobile.jsx', 'cartescustom/cartes.jsx', 'cartescustom/galerie.jsx'];
  for (const f of fichiers) {
    // Le seul reste : le dessin sous la bannière (un `filter`, pas du verre).
    const restes = (lire('src', ...f.split('/')).match(/backdrop-filter:\s*blur\(\d|backdropFilter: 'blur\(\d/gi) || []);
    assert.equal(restes.length, 0, f + ' écrit encore un flou en chiffres');
  }
});

test('T13 : l’ombre d’une fiche a sa couleur par thème, Prisme garde la sienne', () => {
  const css = cssT();
  assert.ok(css.includes('0 30px 80px -20px var(--o-ombre-fiche, rgba(0, 0, 0, .7))'));
  assert.ok(css.includes('0 30px 70px -24px var(--o-ombre-fiche, rgba(18, 24, 38, .3))'));
  assert.ok(lire('src', 'theme.js').includes("'--o-ombre-fiche': 'rgba(14,22,44,.35)'"), 'le bleu nuit de Prisme clair');
});

test('T14 : la vignette Pièces de la Bibliothèque suit le thème', () => {
  const b = lire('src', 'edition', 'biblio.jsx');
  assert.ok(!b.includes('#60a5fa'));
  assert.ok(b.includes("bg: 'rgba(var(--o-cold-rgb),.16)', tc: 'var(--o-cold)'"));
  // Les identités du tableau sont tenues par la garde de contraste.
  const c = lire('src', 'contraste.js'), teintes = c.slice(c.indexOf('export const TEINTES = ['), c.indexOf('];', c.indexOf('export const TEINTES = [')));
  for (const n of ['cyan', 'purple', 'bad']) assert.ok(teintes.includes("'--o-" + n + "'"), n + ' échappe à la garde');
});

/* ── Lot C (cartes, fiches et vues) ── */

test('C2 : la tuile Extérieur ouvre sa pièce ; la 2e fiche et ses conseils génériques sont partis', () => {
  const d = lire('src', 'accueil', 'dashboard.jsx'), p = lire('src', 'vues', 'piece.jsx');
  // ASSERTION MODIFIÉE (13/12) : la tuile Extérieur ouvrait la fiche météo ; à sa demande, elle ouvre de nouveau sa pièce,
  // comme les autres tuiles (ses appareils y sont). La fiche du dehors et ses conseils restent partis.
  assert.ok(!d.includes("p.status.kind === 'ext' ? weatherEntity(dashHass) : null;"), 'la tuile Extérieur ouvre encore la météo');
  assert.ok(d.includes("onOpen={() => onOpenRoom && onOpenRoom(p.name)} seuilCo2={co2Maison} />"), 'la tuile n’ouvre plus sa pièce');
  assert.ok(!p.includes('function OutdoorModal(') && !p.includes('outdoorTips') && !d.includes('OutdoorModal'));
});

test('C3 : la mini-courbe écrit son min et son max, garde une amplitude minimale et ne se redessine plus', () => {
  const p = lire('src', 'vues', 'piece.jsx'), f = lire('src', 'ficheconfort.jsx');
  assert.ok(p.includes('function Sparkline({ points, color, amplitude = 0, fmt = null })'));
  assert.ok(!p.includes('o-draw') && !p.includes('PAINT_READY'), 'le tracé animé revient');
  assert.ok(f.includes('{...cf_courbe(m, uniteT)}'));
});

test('C5 : les pastilles du schéma Énergie prennent un puits du thème', () => {
  const e = lire('src', 'views', 'energie.jsx');
  assert.ok(e.includes("const FOND_PASTILLE = 'var(--o-well2)'") && !e.includes('rgba(8,13,22'));
});

test('C6 : « Animations réduites » arrête aussi le purificateur, l’ouverture et le halo de l’Énergie', () => {
  const css = lire('src', 'index.css');
  assert.ok(css.includes('html.loggia-calme :is(.pu-pt, .pu-anime .pu-halo, .pu-pales) { animation: none; }'));
  // ASSERTION MODIFIÉE (26/12, ADR 0427) : ce qui bat est le disque derrière le point (`::before`), joué par la carte graphique ; il s'arrête toujours.
  assert.ok(css.includes('html.loggia-calme .o-ouv-pouls::before { animation: none; }'));
  assert.ok(lire('src', 'views', 'energie.jsx').includes('!lireCalme()'));
});

test('C7 : un seul dessin de fenêtre, celui de la fiche Ouvertures', () => {
  assert.ok(lire('src', 'fichegroupe.jsx').includes('<DessinOuverture type={dessinOuverture(a.device_class)}'));
  for (const f of [['cartes', 'briques.jsx'], ['appareils', 'fiches.jsx']]) assert.ok(!lire('src', ...f).includes('IlluOuvrant'), f.join('/'));
});

test('C8 : horloge, gros interrupteur, personne et météo au gabarit ; personne et météo ouvrent leur fiche ; plus de halo', () => {
  const g = lire('src', 'cartescustom', 'galerie.jsx');
  assert.ok(g.includes('function GabaritCv({ icone, chiffre = null, nom, sous: sousProp = null, sousCouleur = null, compacte = false, children = null })'));
  assert.ok(g.includes("if (t === 'personne') return <CvPerson id={id} hass={hass} onOpen={dc ? dc.ouvrir : null} compacte={compacte} />;"));
  assert.ok(g.includes("if (t === 'meteo') return <CvWeather id={id} hass={hass} onOpen={dc ? dc.ouvrir : null} compacte={compacte} />;"));
  assert.ok(!g.includes('0 0 22px') && !g.includes('0 0 12px rgba(var(--o-ok-rgb)'), 'un halo revient');
});

test('C9 : « Direct » traduit sans le nom, et l’heure est celle de l’image ou rien', () => {
  const c = lire('src', 'cartescustom', 'cartes.jsx');
  assert.ok(c.includes('export function heureImage(') && !c.includes("'LIVE · '"));
  assert.ok(c.includes("tag: cam.online === false ? tr('Hors ligne') : tr('Direct')"));
});

test('C11 : « Valider », la croix du code d’alarme et « Distribuer » ont la zone de 44 px', () => {
  const c = lire('src', 'cartescustom', 'cartes.jsx');
  assert.equal((c.match(/<button type="button" className="o-doigt" onClick=\{on(Valider|Annuler)\}/g) || []).length, 2);
  assert.ok(lire('src', 'cartes', 'distributeur.jsx').includes("className={chip ? 'o-doigt' : 'o-rmbtn'}"));
});

test('C13 : une suggestion porte l’ampoule, plus les étincelles', () => {
  assert.ok(lire('src', 'fichescenario.jsx').includes('<Fi i="bulb" size={12} />{tr(\'Suggestion : {x}\''));
});

test('C18 : les couleurs en dur citées passent par les jetons', () => {
  assert.ok(!lire('src', 'navigateurmedias.jsx').includes('rgba(255,255,255,.06)'));
  const s = lire('src', 'scenes.jsx');
  assert.ok(!s.includes('#1a1f2e') && !s.includes('#5f6c87'));
  assert.ok(!lire('src', 'cartes', 'briques.jsx').includes('rgba(150,162,184'));
  // ASSERTION MODIFIÉE (audit du 09/12, finition du lot C) : le jeton existe (index.css) ; plus de repli en dur.
  assert.ok(lire('src', 'camprive.jsx').includes("background: 'var(--o-sombre-fond)'") && !lire('src', 'camprive.jsx').includes('rgba('));
  assert.ok(lire('src', 'index.css').includes('--o-sombre-fond:rgba(8,12,20,.78);'), 'le voile d’une image n’a plus son jeton');
});

test('C19 et W14 : « Aucune pile à surveiller », et le titre de la carte Énergie a sa clé', () => {
  const e = lire('src', 'views', 'energie.jsx');
  assert.ok(e.includes("tr('Aucune pile à surveiller')") && e.includes("trSens('Aperçu · énergie')"));
});

test('C21 : la barre de confort dit un mot, sans « / 100 » ni boîtes dans la boîte', () => {
  const b = lire('src', 'barreconfort.jsx');
  const code = b.slice(b.indexOf('*/') + 2);
  assert.ok(!code.includes('INDICE DE CONFORT') && !code.includes('/100') && !code.includes('cl_hexRgb'));
});

test('W15 : la fiche confort sans capteur dit quoi faire', () => {
  assert.ok(lire('src', 'ficheconfort.jsx').includes("Aucun capteur trouvé pour cette pièce : rangez-en un dans la zone Home Assistant du même nom."));
});

test('A13 : les croix du code d’alarme et de la vue perso sont des icônes', () => {
  for (const f of ['cartes.jsx', 'galerie.jsx']) {
    const code = lire('src', 'cartescustom', f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!code.includes('✕') && !/>\s*×\s*</.test(code), f + ' : une croix tapée');
  }
});

test('A6 (lot C) : plus de capitales écrites ni forcées dans les cartes, les fiches et les vues', () => {
  const fichiers = ['cartes/chauffage.jsx', 'cartes/plante.jsx', 'cartescustom/cartes.jsx', 'cartescustom/galerie.jsx', 'views/assistant.jsx', 'views/parcommun.jsx',
    'views/partel.jsx', 'views/systeme.jsx', 'views/voletsplan.jsx', 'vues/volets.jsx', 'fichemeteo.jsx', 'ficheouverture.jsx', 'fichecapteur.jsx', 'fichepiece.jsx',
    'fichepurificateur.jsx', 'fichescenario.jsx', 'scenes.jsx', 'camprive.jsx'];
  for (const f of fichiers) {
    const s = lire('src', ...f.split('/'));
    // Les initiales d'un avatar (`charAt(0)`, `slice(0, 2)`) ne sont pas des capitales de style.
    assert.ok(!s.includes("textTransform: 'uppercase'") && !/(?<!charAt\(0\)|slice\(0, 2\))\.toUpperCase\(\)\}/.test(s), f + ' : des capitales forcées');
    // « RAS » et « COV » sont des sigles : ils restent.
    const caps = (s.match(/tr\('[^a-zà-ÿ']*[A-ZÀ-Ý]{3,}[^a-zà-ÿ']*'/g) || []).filter(x => !/tr\('(RAS|COV)'/.test(x));
    assert.deepEqual(caps, [], f);
  }
  for (const f of ['cartes/groupe.jsx', 'cartes/mesure.jsx', 'cartes/robot.jsx', 'fichechauffage.jsx', 'ficherobot.jsx', 'fichecommune.jsx']) {
    assert.ok(!lire('src', ...f.split('/')).includes('petitesCapitales'), f);
  }
});

/* Lot A (Accueil et coque) de la suite du 09/12 : un test court par point. Ils lisent le code, comme les autres. */
const DASH = () => lire('src', 'accueil', 'dashboard.jsx');
const ENTETE = () => lire('src', 'chrome', 'entete.jsx');
const BARRE = () => lire('src', 'chrome', 'barrelaterale.jsx');
const PARAM = () => lire('src', 'views', 'parametres.jsx');

test('A3 : rien d’inventé tant que la maison n’a pas répondu', () => {
  const d = DASH();
  assert.ok(d.includes('if (!S) return { txt: [], alerte: false, charge: true };'), 'la ligne sous le prénom invente de nouveau des faits');
  assert.ok(!d.includes("tr('{n} lumières allumées', { n: 2 })"), '« 2 lumières allumées » d’exemple est revenu');
  assert.ok(d.includes(': [];') && !/grad:\s*'linear-gradient\(135deg,var\(--o-rose\)/.test(d), 'des avatars sans personne derrière sont revenus');
  assert.ok(d.includes('faits.charge && !attentionLigne ? <Skel'), 'le squelette de la ligne des faits a disparu');
});

test('A4 : l’arrivée dit le format reconnu en une ligne, sans fausses cartes', () => {
  const onb = lire('src', 'Onboarding.jsx');
  assert.ok(onb.includes("tr('Reconnu : {ecran}', { ecran: nom })"), 'la ligne « Reconnu : … » manque');
  assert.ok(onb.includes('ECRANS.filter(([id]) => id === format)'), 'les trois formats sont de nouveau tous montrés');
});

test('A5 : « En ce moment » vide ne le dit qu’une fois', () => {
  const d = DASH();
  assert.ok(!d.includes("tr('RIEN EN COURS')"), 'la pastille « RIEN EN COURS » est revenue');
  assert.ok(d.includes("nEnCours ? tr('{n} en cours', { n: nEnCours }) : null"), 'la pastille ne vient plus seulement avec quelque chose en cours');
  assert.ok(d.includes("{sub ? <div"), 'le sous-titre du panneau est de nouveau obligatoire');
});

test('A6 et T8 : casse de phrase, capitales seulement par le style pour Maison et Système', () => {
  const styles = lire('src', 'styles.js');
  assert.ok(!/textTransform:\s*'uppercase'|letterSpacing/.test(styles.slice(styles.indexOf('export const etiquette'), styles.indexOf('export const petitesCapitales'))),
    'l’étiquette commune remet des capitales');
  assert.ok(styles.includes('export const petitesCapitales = etiquette;'), 'l’ancien nom ne pointe plus sur l’étiquette en casse de phrase');
  assert.ok(ENTETE().includes("{ group: 'Maison', items: [") && ENTETE().includes("{ group: 'Système', reglages: true"), 'les groupes du menu sont de nouveau écrits en capitales');
  assert.ok(BARRE().includes("textTransform: 'uppercase'"), 'Maison / Système ont perdu leurs capitales de style');
  const d = DASH();
  for (const k of ["tr('ALARME')", "tr('QUALITÉ AIR')", "'OUVRANTS OUVERTS'", "'LUMIÈRES ALLUMÉES'", "'MÉDIAS EN LECTURE'", "tr('EN CE MOMENT')", "tr('ORDINATEUR')", '.toUpperCase()']) {
    assert.ok(!d.includes(k), `l’Accueil écrit de nouveau ${k}`);
  }
  // Toutes les tuiles de la bannière ont le même dessin : une icône, le chiffre, le libellé.
  assert.equal((d.match(/\{contenu\('/g) || []).length + (d.match(/\{contenu\(alarmeTuile/g) || []).length, 7, 'une tuile de la bannière a quitté le dessin commun');
  for (const k of ["tr('NOM')", "tr('RÔLE')", "tr('COULEUR')", "tr('VUES AUTORISÉES')", "tr('AUTORISATIONS')", "tr('ICÔNE')", "tr('OU UNE CARTE TEMPLATE')", 'l.toUpperCase()', 'c.label.toUpperCase()']) {
    assert.ok(!PARAM().includes(k), `Paramètres écrit de nouveau ${k}`);
  }
  // ASSERTION MODIFIÉE (audit du 09/12) : App.jsx se lit avec ce qui en est sorti (MONOLITHE, ADR 0282), comme le veut monolithe.test.mjs.
  assert.ok(!MONOLITHE.includes("tr('ALARME DÉCLENCHÉE')"), 'le bandeau de l’alarme est de nouveau en capitales');
  assert.ok(!lire('src', 'Onboarding.jsx').includes("'ÉTAPE {a} SUR {b}'"), 'l’arrivée écrit de nouveau « ÉTAPE 1 SUR 4 »');
});

test('A7 : l’Accueil et la coque gardent quatre crans et trois graisses', () => {
  const fichiers = ['dashboard.jsx', 'briques.jsx', 'absence.jsx', 'actionsmoment.jsx'].map(f => lire('src', 'accueil', f))
    .concat(['barrelaterale.jsx', 'entete.jsx', 'avatar.jsx', 'navmobile.jsx', 'bandeauannuler.jsx'].map(f => lire('src', 'chrome', f)));
  const tout = fichiers.join('\n');
  assert.ok(!/fontWeight: 600\b/.test(tout), 'une graisse 600 est revenue');
  assert.ok(!/fontSize: (11|11\.5|12\.5|13|13\.5)\b/.test(tout), 'une taille hors des crans 12 / 14 / 17 / 28 est revenue');
});

test('A8 : des icônes neutres dans les menus, l’accent pour l’entrée active', () => {
  const e = ENTETE();
  const nav = e.slice(e.indexOf('const NAV = ['), e.indexOf('];', e.indexOf('const NAV = [')));
  assert.ok(!/color=/.test(nav), 'une entrée du menu a retrouvé sa couleur à elle');
  const p = PARAM();
  const sections = p.slice(p.indexOf('  const SECTIONS = ['), p.indexOf('].filter(Boolean);', p.indexOf('  const SECTIONS = [')));
  assert.ok(!/bg: '/.test(sections), 'une section des Paramètres a retrouvé son carré teinté');
  assert.equal((sections.match(/col: '([^']+)'/g) || []).filter(c => c !== "col: 'var(--o-text2)'").length, 0, 'une section des Paramètres a retrouvé sa couleur');
});

test('A9 et A10 : le message d’erreur au-dessus de la barre du bas, le bandeau sous l’encoche', () => {
  // ASSERTION MODIFIÉE (audit du 09/12) : App.jsx se lit avec ce qui en est sorti (MONOLITHE, ADR 0282), comme le veut monolithe.test.mjs.
  const app = MONOLITHE;
  assert.ok(app.includes("bottom: 'calc(24px + max(var(--o-navh, 0px), var(--o-safe-bottom, 0px)))'"), 'le toast se pose de nouveau sur la barre du bas');
  assert.ok(app.includes("padding: 'calc(7px + var(--o-safe-top,0px)) 14px 7px'"), 'la marge de l’encoche est retombée en bas du bandeau');
});

test('A11 : la cloche montre le nombre, sans pouls', () => {
  const e = ENTETE();
  assert.ok(!e.includes('o-livedot'), 'le point qui pulse est revenu sur la cloche');
  assert.ok(e.includes("{nbNonVues > 9 ? '9+' : nbNonVues}"), 'la cloche ne montre plus le nombre de non lues');
  // Le point d'état du bas de la barre ne bat que Home Assistant perdu (etats.test.mjs), et sans halo vert quand tout va bien.
  assert.ok(!/0 0 7px var\(--o-(ok|bad)\)/.test(BARRE()), 'le halo du point d’état est revenu');
});

test('A12 : le ciel se choisit par les icônes météo, la variante morte est partie', () => {
  const d = DASH();
  assert.ok(d.includes('<WeatherIco wx={id} size={18} anime={false} />'), 'le choix du ciel ne passe plus par WeatherIco');
  assert.ok(!/[\u2600-\u27BF]\uFE0F|\u{1F327}|\u{1F32C}|\u{1F319}/u.test(d.slice(d.indexOf('const modes = ['), d.indexOf('const modes = [') + 400)), 'un emoji est revenu dans le choix du ciel');
  assert.ok(!lire('src', 'accueil', 'briques.jsx').includes('💧'), 'la variante de carte de pièce à la goutte est revenue');
});

test('A13 et A18 : les icônes du jeu, partout', () => {
  assert.ok(!ENTETE().includes('M19.4 15a1.65'), 'la roue dentée façon Feather est revenue dans le menu profil');
  assert.ok(!/>×</.test(PARAM()), 'une croix tapée est revenue dans Paramètres');
  assert.ok(lire('src', 'edition', 'briques.jsx').includes('<Fi i="check" size={12} />{tr(\'Terminer\')}'), '« Terminer » porte de nouveau une croix');
  assert.ok(lire('src', 'accueil', 'briques.jsx').includes('<Fi i="plus" size={18} />{tr(\'Ajouter une carte\')}'), 'le bouton d’ajout des Favoris est de nouveau un « + » tapé');
  assert.ok(ENTETE().includes('const TEXTE_SANS_NOTIF = () => tr(\'Aucune notification. '), 'la cloche vide ne dit plus ce qui arrivera là');
});

test('A14 : avatars en aplat, un seul signe de présence, l’initiale dans l’en-tête', () => {
  const d = DASH();
  assert.ok(!/TEINTES_AVATAR|teinteAvatar/.test(d), 'les dégradés des avatars sont revenus');
  assert.ok(d.includes("const ANNEAU_PRESENT = '0 0 0 2px var(--o-ok)';"), 'la présence n’est plus un anneau simple');
  assert.ok(!/0 0 9px rgba\(var\(--o-ok-rgb\)/.test(d), 'le halo de présence est revenu');
  assert.ok(ENTETE().includes('{initialeProfil(cur)}</button>'), 'le bouton Profil de l’en-tête a perdu son initiale');
  assert.ok(!/linear-gradient/.test(lire('src', 'chrome', 'avatar.jsx')), 'l’avatar commun reprend un dégradé');
});

test('A15 : l’état de Home Assistant dit une fois, l’heure pas posée d’emblée', () => {
  assert.ok(!BARRE().includes("tr('APPAREILS EN LIGNE')"), 'la ligne d’état sous le logo est revenue');
  assert.ok(lire('src', 'accueil', 'briques.jsx').includes("const ACC_AJOUTEES_DEFAUT = ['co2'];"), 'le widget Heure est de nouveau posé par défaut');
});

test('A16 : plus de halo derrière l’heure de la veille', () => {
  const v = lire('src', 'ecranveille.jsx');
  assert.ok(!v.includes('rgba(74,118,190'), 'le halo bleu de la veille est revenu');
});

test('A19 : au téléphone, un étage garde un nom lisible', async () => {
  const { nomCourt } = await import('../src/etages.js');
  assert.equal(nomCourt('Rez-de-chaussée'), 'RdC');
  assert.equal(nomCourt('Étage'), 'Étage');
  assert.equal(nomCourt('Premier étage'), 'Premier');
});

test('C13, T14, W7, W14 : Paramètres', () => {
  const p = PARAM();
  assert.ok(p.includes('useState(cv ? cv.icon : ICONE_VUE_PERSO)') && lire('src', 'styles.js').includes("export const ICONE_VUE_PERSO = 'layout-fluid';"), 'une vue perso reprend les étincelles par défaut');
  assert.ok(p.includes("['var(--o-cyan)', 'Cyan'], ['var(--o-purple)', 'Violet'], ['#f5a524', 'Ambre'], ['var(--o-bad)', 'Rouge']"), 'les accents reprennent les teintes de Tailwind');
  assert.ok(lire('src', 'theme.js').includes("'#2dd4bf': 'var(--o-cyan)'"), 'un ancien accent Cyan n’est plus repris');
  assert.ok(!p.includes('Rien ne sort de chez vous.') && p.includes('Ni télémétrie, ni police ou script venus d’ailleurs.'), 'À propos promet de nouveau que rien ne sort');
  assert.ok(p.includes("tr('Aperçu du thème')") && !p.includes("tr('Aperçu')"), 'l’aperçu du thème partage de nouveau la clé « Aperçu »');
});

/* Lot S (09/12) : T3, T4, A7 et A14 dans le reste de src. */
const SOURCES = (() => {
  const out = [];
  const tour = (d) => {
    for (const e of readdirSync(join(RACINE, d), { withFileTypes: true })) {
      const rel = d + '/' + e.name;
      if (e.isDirectory()) { if (e.name !== 'langues') tour(rel); } else if (/\.(jsx|js)$/.test(e.name)) out.push(rel);
    }
  };
  tour('src');
  return out;
})();

test('T3 : une transition écrite dans un composant n’a ni `all` ni courbe par défaut', () => {
  const fautes = [];
  for (const f of SOURCES) {
    const s = lire(f);
    // La valeur va jusqu'à la propriété suivante ; chaque texte entre guillemets compte (les deux branches d'un `? :`).
    for (const m of s.matchAll(/transition\s*[:=]([^\n]*)/g)) {
      const valeur = m[1].split(/,\s*[A-Za-z]+\s*:\s/)[0];
      for (const [, v] of valeur.matchAll(/['"`]([^'"`]*)['"`]/g)) {
        if (/\ball\b/.test(v) || /(^|[\s,])ease(-in|-out|-in-out)?\b/.test(v) || /cubic-bezier\(\.34,\s*1\.56/.test(v)) fautes.push(f + ' : ' + v);
      }
    }
  }
  assert.deepEqual(fautes, [], 'une transition `all`, `ease` ou à dépassement est revenue');
});

test('T4 : une seule pastille de bascule, `.o-bascule-rond`, qui glisse sans dépasser', () => {
  const ui = lire('src', 'ui.jsx');
  // ASSERTION MODIFIÉE (rapidité sur appareils lents, 10/12, ADR 0397) : la pastille est un `memo`.
  assert.ok(ui.includes('export const RondBascule = memo(function RondBascule('), 'la pastille commune a disparu de ui.jsx');
  const css = lire('src', 'index.css');
  assert.ok(css.includes('.o-bascule-rond'), 'la règle `.o-bascule-rond` a disparu');
  const copies = SOURCES.filter((f) => /\brondBascule\b|left:\s*on\s*\?\s*\d+\s*:\s*\d+/.test(lire(f)));
  assert.deepEqual(copies, [], 'une copie de la pastille (position par `left`) est revenue');
});

test('A7 : 500 pour le texte courant, plus aucun 600 dans les composants', () => {
  const restes = SOURCES.filter((f) => /fontWeight\s*:[^,}\n]*\b600\b/.test(lire(f)));
  assert.deepEqual(restes, [], 'une graisse 600 est revenue');
});

test('A14 : les pastilles d’initiales de Paramètres sont en aplat, par l’avatar commun', () => {
  const p = PARAM();
  assert.ok(p.includes("from '../chrome/avatar.jsx'"), 'Paramètres ne lit plus l’avatar commun');
  assert.ok(!/\buserBg\b/.test(p), 'un fond d’avatar en dégradé est revenu dans Paramètres');
});
