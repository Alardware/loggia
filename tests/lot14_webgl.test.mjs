/* Lot 14 de l'audit du 03/10 : le fond météo et l'orbe, côté WebGL.
 *
 * Mesuré dans la démo (Chrome, écran à 130 Hz) avant la correction :
 *   - la boucle du ciel demandait une image à CHAQUE rafraîchissement
 *     (130 rAF/s) pour en dessiner 27 ;
 *   - elle dessinait encore 22 images/s pour un canevas à top −1169, sous
 *     les cartes qu'on était descendu lire, et réclamait 138 rAF/s sous la
 *     veille ;
 *   - la compilation à froid du shader figeait l'interface 2,2 à 4,7 s au
 *     retour sur l'Accueil (et 2,3 à 8 s quand le cache des programmes
 *     manquait : quatre visites sur vingt dans une série) ;
 *   - chaque visite laissait son contexte WebGL au ramasse-miettes (jusqu'à
 *     5 encore vivants sur la vue suivante), et l'orbe de même (4 après 10
 *     ouvertures).
 *
 * Le 17/10, le ciel a été remplacé par celui du handoff « Loggia themes
 * redesign » : un élément <loggia-ciel> en WebGL brut (src/ciel.js), sans
 * three. Son shader et ses particules viennent tels quels du handoff ; son
 * HÔTE garde tout ce qui précède, et ces tests le vérifient sur le vrai
 * élément, monté dans un navigateur réduit à ce qu'il touche : un faux
 * contexte WebGL qui compte ses images, un faux canevas 2D, le temps virtuel
 * (minuteurs simulés, rAF à 130 Hz, performance.now à la main). */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const NL = String.fromCharCode(10);

/* ── Le banc : un navigateur réduit à ce que touche le ciel ────────────── */
const E = {};
let maintenant = 0, prochainVsync = 0;
const VSYNC = 1000 / 130;

/** Un objet dont toute méthode inconnue ne fait rien ; les constantes GL valent leur nom. */
const souple = (connu) => new Proxy(connu, {
  get(t, k) {
    if (k in t) return t[k];
    if (typeof k === 'string' && /^[A-Z][A-Z0-9_]*$/.test(k)) return k;
    return () => undefined;
  },
  set(t, k, v) { t[k] = v; return true; },
});
const toile2d = () => souple({ clearRect: () => { E.effacements++; }, createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) });

function contexteGL() {
  const gl = souple({
    journal: [],
    getShaderPrecisionFormat: () => ({ precision: 23 }),
    getExtension: (n) => {
      if (n === 'WEBGL_lose_context') return { loseContext: () => gl.journal.push('loseContext') };
      if (n === 'KHR_parallel_shader_compile' && E.parallele) return { COMPLETION_STATUS_KHR: 'COMPLETION_STATUS_KHR' };
      return null;
    },
    getProgramParameter: (pr, p) => {
      gl.journal.push('programme:' + p);
      return p === 'COMPLETION_STATUS_KHR' ? E.compilee : true;
    },
    getShaderParameter: (s, p) => { gl.journal.push('shader:' + p); return true; },
    getUniformLocation: (pr, n) => n,
    getAttribLocation: () => 0,
    uniform1f: (u, v) => { E.uniformes[u] = v; },
    uniform3f: (u, x, y, z) => { E.uniformes[u] = [x, y, z]; },
    // Le ciel en volume (26/12, ADR 0429) dessine d'abord hors de l'écran : seule la passe qui arrive à l'écran compte pour une image.
    createFramebuffer: () => ({}), checkFramebufferStatus: () => (E.horsEcran ? 'FRAMEBUFFER_COMPLETE' : 'FRAMEBUFFER_UNSUPPORTED'),
    bindFramebuffer: (t, fb) => { E.cible = fb || null; },
    drawArrays: () => { if (E.cible) E.passes++; else E.images++; },
    readPixels: () => { E.lectures++; if (E.cible) maintenant += typeof E.lenteur === 'function' ? E.lenteur() : E.lenteur; },
    deleteProgram: () => gl.journal.push('deleteProgram'),
    deleteBuffer: () => gl.journal.push('deleteBuffer'),
  });
  E.contextes.push(gl);
  return gl;
}

function canevas() {
  const c = { style: {}, width: 0, height: 0, retire: false };
  c.getContext = (t) => (t === 'webgl' ? contexteGL() : toile2d());
  c.remove = () => { c.retire = true; };
  return c;
}

class FauxElement {
  constructor() { this.attrs = new Map(); this.style = {}; this.dataset = {}; this.enfants = []; this.isConnected = false; this.clientWidth = 800; this.clientHeight = 400; }
  getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; }
  hasAttribute(n) { return this.attrs.has(n); }
  setAttribute(n, v) { const vieux = this.getAttribute(n); this.attrs.set(n, String(v)); if (this.attributeChangedCallback && this.constructor.observedAttributes.includes(n)) this.attributeChangedCallback(n, vieux, String(v)); }
  appendChild(c) { this.enfants.push(c); return c; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 800, bottom: 400, width: 800, height: 400 }; }
}

const registre = new Map();
globalThis.HTMLElement = FauxElement;
globalThis.customElements = { get: (n) => registre.get(n), define: (n, c) => registre.set(n, c) };
globalThis.window = { devicePixelRatio: 1, matchMedia: () => ({ matches: false }) };
globalThis.document = {
  hidden: false,
  documentElement: { classList: { contains: (c) => E.classes.has(c) } },
  createElement: () => canevas(),
  addEventListener: (t, f) => E.ecoutes.set(t, f),
  removeEventListener: (t, f) => { if (E.ecoutes.get(t) === f) E.ecoutes.delete(t); },
  querySelectorAll: () => [],
};
globalThis.getComputedStyle = () => ({ getPropertyValue: (p) => (p === '--o-bg' ? E.fond : '') });
const stock = new Map();
globalThis.localStorage = { getItem: (k) => (stock.has(k) ? stock.get(k) : null), setItem: (k, v) => stock.set(k, String(v)), removeItem: (k) => stock.delete(k) };
Object.defineProperty(globalThis, 'performance', { value: { now: () => maintenant }, configurable: true, writable: true });
let n = 0;
globalThis.requestAnimationFrame = (f) => { E.demandes++; E.rafs.set(++n, f); return n; };
globalThis.cancelAnimationFrame = (id) => { E.rafs.delete(id); };
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; E.ro.push(this); } observe() {} disconnect() { this.coupe = true; } };
globalThis.IntersectionObserver = class { constructor(cb) { this.cb = cb; this.cibles = []; E.io.push(this); } observe(c) { this.cibles.push(c); } disconnect() { this.coupe = true; } };
globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; this.cibles = []; E.mo.push(this); } observe(c, o) { this.cibles.push([c, o]); } disconnect() { this.coupe = true; } };

await import(new URL('../src/ciel.js', import.meta.url));
const { CIEL_HA } = await import(new URL('../src/wxpresets.js', import.meta.url));
const Ciel = registre.get('loggia-ciel');

function installe() {
  Object.assign(E, { parallele: true, compilee: false, contextes: [], images: 0, passes: 0, cible: null, horsEcran: true, lenteur: 0, effacements: 0, lectures: 0, vsync: VSYNC, demandes: 0, rafs: new Map(), io: [], mo: [], ro: [], ecoutes: new Map(), classes: new Set(), uniformes: {}, fond: '#0b101b' });
  stock.clear();
  document.hidden = false;
  maintenant = 1000; prochainVsync = 1000 + VSYNC;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
}
function desinstalle() { mock.timers.reset(); }

/** Le temps passe, à la milliseconde : minuteurs, puis l'écran à 130 Hz. */
function avance(ms) {
  for (let i = 0; i < ms; i++) {
    maintenant += 1;
    mock.timers.tick(1);
    if (maintenant >= prochainVsync) {
      prochainVsync += E.vsync;
      const dus = [...E.rafs.values()]; E.rafs.clear();
      dus.forEach((f) => f(maintenant));
    }
  }
}

/** Monte le ciel comme le navigateur le ferait : attributs posés, puis branché. */
function monte(attrs = {}) {
  const el = new Ciel();
  const tous = { meteo: 'rainy', qualite: 'plein', ...attrs };
  for (const k in tous) el.attrs.set(k, tous[k]);
  el.isConnected = true;
  el.connectedCallback();
  return { el, gl: E.contextes[E.contextes.length - 1] };
}
/** Monte, et laisse la compilation finir. */
function monteCompile(attrs) { const m = monte(attrs); E.compilee = true; avance(40); return m; }
const demonte = (el) => { el.isConnected = false; el.disconnectedCallback(); };
const voit = (oui) => { E.io.forEach((o) => o.cb([{ isIntersecting: oui, target: o.cibles[0] }])); };
/** La veille pose ou retire sa classe sur <html> : seuls ceux qui y regardent l'apprennent. */
const classeChange = () => {
  E.mo.filter((o) => !o.coupe && o.cibles.some(([c, opt]) => c === document.documentElement && opt?.attributes))
    .forEach((o) => o.cb([{ type: 'attributes', attributeName: 'class', target: document.documentElement }]));
};

/* ── Le ciel ───────────────────────────────────────────────────────────── */

test('sans compilation parallèle, le ciel paraît aussitôt', () => {
  installe();
  try {
    E.parallele = false;
    monte();
    avance(200);
    // ASSERTION MODIFIÉE (26/12, ADR 0429) : c'était « 8 dessins du ciel ». Sous la pluie, le ciel en volume se dessine 20 fois par
    // seconde derrière des gouttes à pleine cadence ; la toile des gouttes compte les images, le ciel compte les siens.
    assert.ok(E.images >= 4 && E.effacements >= 8, 'sans compilation à attendre, le ciel paraît aussitôt (' + E.images + ' ciels, ' + E.effacements + ' images en 200 ms)');
  } finally { desinstalle(); }
});

test('le shader se compile hors du fil principal AVANT la première image', () => {
  installe();
  try {
    const { gl } = monte();
    avance(300);
    assert.equal(E.images, 0, 'une image avant la fin de la compilation : c’est elle qui attend le pilote, sur le fil principal');
    const bloquants = gl.journal.filter((j) => j === 'programme:LINK_STATUS' || j.startsWith('shader:'));
    assert.deepEqual(bloquants, [], 'une question au programme pendant sa compilation le fait attendre : ' + bloquants.join(', '));
    assert.ok(gl.journal.includes('programme:COMPLETION_STATUS_KHR'), 'personne ne demande si la compilation est finie');
    E.compilee = true;
    avance(200);
    // ASSERTION MODIFIÉE (26/12, ADR 0429) : même raison que ci-dessus.
    assert.ok(E.images >= 4 && E.effacements >= 8, 'la compilation finie, le ciel doit paraître (' + E.images + ' ciels, ' + E.effacements + ' images en 200 ms)');
  } finally { desinstalle(); }
});

test('la boucle demande UNE image à l’écran par image dessinée, et garde son plafond', () => {
  installe();
  try {
    monteCompile();
    avance(200);
    // ASSERTION MODIFIÉE (26/12, ADR 0429) : l'image se compte sur la toile de la pluie ; le ciel en volume, lui, garde son pas.
    const i0 = E.effacements, c0 = E.images, d0 = E.demandes;
    avance(3000);
    const images = E.effacements - i0, ciels = E.images - c0, demandes = E.demandes - d0;
    assert.ok(ciels >= 54 && ciels <= 70, ciels + ' ciels en 3 s sous la pluie : 20 par seconde attendus, seules les gouttes filent');
    // « plein » : 60 images/s au plus (le handoff) ; l'écran en offre 130.
    assert.ok(images >= 120 && images <= 200, images + ' images en 3 s : le plafond de 60/s du niveau « plein » a changé');
    // À 60 images sur 130 Hz, « deux rAF par image » laisserait passer une boucle qui
    // demande CHAQUE rafraîchissement : le seuil est donc une demande par image.
    assert.ok(demandes <= images * 1.1, demandes + ' rAF pour ' + images + ' images : la boucle réveille encore le navigateur à chaque rafraîchissement');
  } finally { desinstalle(); }
});

test('« Léger » dessine moitié moins', () => {
  installe();
  try {
    monteCompile({ qualite: 'leger' });
    avance(200);
    const i0 = E.images;
    avance(3000);
    const images = E.images - i0;
    assert.ok(images >= 60 && images <= 100, images + ' images en 3 s : le niveau « léger » plafonne à 30/s');
  } finally { desinstalle(); }
});

/* ── La cadence suit ce qui bouge (26/12, ADR 0428) ────────────────────── */

/** Les images dessinées en `ms`, une fois le fondu d'ouverture passé. */
const imagesEn = (ms) => { const i0 = E.images; avance(ms); return E.images - i0; };

/* ── Le ciel en volume (26/12, ADR 0429) ───────────────────────────────── */

test('le ciel en volume se calcule par tranches : une image n’en paie qu’un quart', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'partlycloudy' });
    assert.ok(el.vol, 'un appareil rapide a le ciel en volume');
    avance(1000);
    const i0 = E.images, p0 = E.passes;
    while (E.images - i0 < 8) avance(1);
    // Huit images à l'écran : huit tranches de nuages, et deux lissages — un par petite image finie.
    assert.equal(E.passes - p0, 10, (E.passes - p0) + ' passes hors de l’écran pour huit images');
    demonte(el);
    assert.equal(el.vol, null, 'démonté, le volume est rendu');
  } finally { desinstalle(); }
});

test('trop lent pour le volume : le ciel « Léger » prend sa place avant la première image ; une seconde mesure le confirme pour la journée', () => {
  installe();
  try {
    E.lenteur = 90; // 90 ms pour 192 × 128 points : la petite image d'un bandeau en prendrait plus de 300
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(100);
    assert.equal(el.nom, 'leger'); assert.ok(!el.vol && el.progs[3] !== undefined, 'le ciel du handoff est de retour');
    assert.ok(E.images > 0, 'le ciel paraît');
    assert.ok(!stock.has('loggia-ciel-niveau-v3') && !stock.has('loggia-ciel-cout-v2'), 'un seul refus n’engage pas la journée');
    const p1 = E.passes;
    avance(15000); assert.equal(E.passes, p1, 'pas avant que la page se soit calmée');
    avance(20000); assert.ok(E.passes > p1, 'la seconde mesure n’a pas eu lieu');
    assert.equal(el.nom, 'leger');
    assert.equal(JSON.parse(stock.get('loggia-ciel-niveau-v3')).n, 'leger', 'la prochaine ouverture commence en « Léger »');
    const p2 = E.passes; avance(700000); assert.equal(E.passes, p2, 'jugé deux fois, on ne mesure plus');
    demonte(el);
    const p0 = E.passes, b = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' }).el;
    avance(100);
    assert.equal(b.nom, 'leger'); assert.equal(E.passes - p0, 0, 'l’appareil est jugé pour la journée : pas de nouvelle mesure');
  } finally { desinstalle(); }
});

test('un à-coup au démarrage ne coûte pas le ciel en volume', () => {
  // Un seul passage lent : le chronomètre garde le meilleur.
  installe();
  try {
    let n = 0; E.lenteur = () => (++n === 2 ? 60 : 1);
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(100);
    assert.ok(el.vol && el.nom === 'plein', 'un passage gêné a fait renoncer au volume');
  } finally { desinstalle(); }
  // Tout le démarrage est lent : « Léger » d'abord, puis le volume quand la page s'est calmée.
  installe();
  try {
    E.lenteur = 200;
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(100);
    assert.equal(el.nom, 'leger');
    E.lenteur = 1; avance(35000);
    assert.ok(el.vol && el.nom === 'plein', 'une page chargée au démarrage prive l’appareil de son ciel');
  } finally { desinstalle(); }
});

test('le chargement de la page ne juge pas l’appareil : ni ancien ciel, ni nuages grossiers à l’ouverture suivante', () => {
  installe();
  try {
    // Home Assistant se charge : 5 images par seconde, et une carte graphique occupée, six fois plus lente qu'au calme.
    E.vsync = 200; E.lenteur = 8;
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(22000);
    assert.equal(el.nom, 'plein', 'le chargement a fait renoncer au volume');
    const charge = el.vol.l; assert.ok(charge < 500, 'le coût mesuré pendant le chargement est trop haut (' + charge + ')');
    E.vsync = VSYNC; E.lenteur = 1.3; avance(12000);
    assert.ok(el.vol && el.vol.l > charge, 'la page calmée, les nuages retrouvent leur finesse');
    const fine = el.vol.l;
    demonte(el);
    const b = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' }).el; avance(100);
    assert.equal(b.vol.l, fine, 'l’ouverture suivante part de la bonne mesure');
  } finally { desinstalle(); }
});

test('une gêne d’un moment baisse la finesse, sans la retenir : elle revient dix minutes plus tard, ou à l’ouverture suivante', () => {
  installe();
  try {
    E.lenteur = 1.3;
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(32000); const fine = el.vol.l, note = stock.get('loggia-ciel-cout-v2');
    E.vsync = 100; for (let k = 0; k < 40 && el.vol && el.vol.l === fine; k++) avance(500);
    assert.ok(el.vol && el.vol.l < fine, 'l’appareil peine : des nuages moins fins d’abord');
    assert.equal(stock.get('loggia-ciel-cout-v2'), note, 'une gêne passagère est retenue contre l’appareil');
    E.vsync = VSYNC; avance(590000); assert.ok(el.vol.l < fine, 'pas de va-et-vient');
    avance(30000); assert.equal(el.vol.l, fine, 'la finesse ne revient jamais');
  } finally { desinstalle(); }
});

test('une carte graphique qui ne sait pas dessiner hors de l’écran garde le ciel d’avant, au même niveau', () => {
  installe();
  try {
    E.horsEcran = false;
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'auto' });
    avance(100);
    assert.equal(el.nom, 'plein'); assert.ok(!el.vol, 'pas de volume');
    assert.ok(E.images > 0 && !el.secoursOn, 'le ciel du handoff se dessine');
  } finally { desinstalle(); }
});

test('le ciel en volume dit où il s’éclaircit, avant sa première image : l’encre des titres s’y règle en thème clair', () => {
  installe();
  try {
    const lire = (heure, plus) => { const { el } = monteCompile({ meteo: 'lightning-rainy', lever: '8', coucher: '18', heure, ...plus }); avance(60); assert.ok(el.vu); const bas = el.dataset.bas; demonte(el); return bas; };
    assert.equal(lire('13'), '.55', 'l’orage de jour est clair dès le milieu');
    assert.equal(lire('18.2'), '.72', 'le crépuscule');
    assert.equal(lire('23'), '.82', 'la nuit descend plus bas');
    // Le jour tombe devant l'écran : la limite suit, sans rien remonter.
    const { el } = monteCompile({ meteo: 'partlycloudy', lever: '8', coucher: '18', heure: '18.2' });
    avance(60); assert.equal(el.dataset.bas, '.72'); el.setAttribute('heure', '23'); avance(3000); assert.equal(el.dataset.bas, '.82');
    demonte(el);
    assert.ok(!lire('23', { qualite: 'leger' }), 'le ciel « Léger » garde les limites de wx3d.jsx');
  } finally { desinstalle(); }
  const hote = readFileSync(new URL('../src/wx3d.jsx', import.meta.url), 'utf8');
  assert.ok(hote.includes("mo.observe(gl, { attributes: true, attributeFilter: ['data-bas'] })"), 'la nuit tombe et personne ne remesure les titres');
});

test('« Fixe » dessine le ciel en volume d’un coup, une seule fois', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'partlycloudy', qualite: 'fixe' });
    avance(1500);
    assert.ok(el.vol, 'une seule image : tout appareil peut l’attendre');
    const i0 = E.images;
    avance(20000);
    assert.equal(E.images - i0, 0, 'une image fixe se redessine');
  } finally { desinstalle(); }
});

test('l’éclair est calculé avant de partir, là où il va tomber', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'lightning' });
    let partis = 0;
    for (let i = 0; i < 40000 && partis < 3; i++) {
      const avant = el.flashT; avance(1);
      if (el.flashT != null && avant == null) { partis++; assert.equal(el.vol.eclatDe, el.flashP, 'un éclair part sans que ses nuages soient prêts'); }
    }
    assert.equal(partis, 3, 'l’orage n’a pas d’éclairs');
  } finally { desinstalle(); }
});

test('« Gouttes sur la vitre » change de programme, dans les deux sens, sans perdre le ciel', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'rainy' });
    avance(200);
    assert.ok(el.vol.progs.fin && !el.vol.progs.vitre, 'coupées d’origine');
    el.setAttribute('vitre', 'oui'); avance(200);
    assert.ok(el.vol.progs.vitre, 'les gouttes');
    const i0 = E.images; avance(1000);
    assert.ok(E.images - i0 >= 40, 'elles glissent : le ciel suit chaque image');
    el.setAttribute('vitre', ''); avance(200);
    assert.ok(el.vol.progs.fin && !el.vol.progs.vitre, 'retirées');
  } finally { desinstalle(); }
});

test('un ciel paisible se dessine 20 fois par seconde ; ce qui tombe, souffle ou éclaire garde la pleine cadence', () => {
  const paisibles = ['sunny', 'clear-night', 'partlycloudy', 'cloudy', 'fog'];
  const vifs = ['rainy', 'pouring', 'lightning', 'lightning-rainy', 'hail', 'snowy', 'snowy-rainy', 'windy', 'windy-variant', 'exceptional'];
  assert.deepEqual([...paisibles, ...vifs].sort(), Object.keys(CIEL_HA).sort(), 'un temps de Home Assistant n’est pas rangé');
  for (const meteo of [...paisibles, ...vifs]) {
    installe();
    try {
      const { el } = monteCompile({ meteo });
      avance(200);
      // ASSERTION MODIFIÉE (26/12, ADR 0429) : un temps vif se compte sur la toile de ce qui tombe — le ciel derrière n'en a pas besoin.
      const d0 = E.demandes, e0 = E.effacements, ciels = imagesEn(2000), demandes = E.demandes - d0, images = paisibles.includes(meteo) ? ciels : E.effacements - e0;
      if (paisibles.includes(meteo)) assert.ok(images >= 34 && images <= 44, meteo + ' : ' + images + ' images en 2 s, 40 attendues');
      else assert.ok(images >= 80, meteo + ' : ' + images + ' images en 2 s : ce temps bouge vite, il garde la pleine cadence');
      if (meteo.startsWith('windy')) assert.ok(ciels >= 80, meteo + ' : ' + ciels + ' ciels en 2 s : ses nuages filent, le ciel suit chaque image');
      else assert.ok(ciels >= 34, meteo + ' : ' + ciels + ' ciels en 2 s');
      assert.ok(demandes <= images * 1.1, meteo + ' : ' + demandes + ' rAF pour ' + images + ' images');
      demonte(el);
    } finally { desinstalle(); }
  }
});

test('la pluie arrive : pleine cadence dès le fondu ; elle s’en va : le fondu reste fluide, puis le ciel ralentit', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'sunny' });
    avance(500);
    assert.ok(imagesEn(1000) <= 22, 'paisible avant la pluie');
    el.setAttribute('meteo', 'rainy');
    avance(60); // au pire une image de l'ancienne cadence
    assert.ok(imagesEn(1000) >= 40, 'le fondu vers la pluie saccade');
    el.setAttribute('meteo', 'sunny');
    avance(60);
    assert.ok(imagesEn(1000) >= 40, 'le fondu vers le beau temps saccade');
    avance(5000);
    assert.ok(imagesEn(1000) <= 22, 'le beau temps revenu, le ciel garde la cadence de la pluie');
  } finally { desinstalle(); }
});

test('ciel paisible : la toile des particules est effacée une fois, et le ciel ne se relit plus', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'rainy' });
    avance(500);
    assert.ok(E.lectures > 0 && E.effacements > 5, 'sous la pluie, l’encre des gouttes se lit et la toile se redessine');
    el.setAttribute('meteo', 'sunny');
    avance(6000);
    const e0 = E.effacements, l0 = E.lectures;
    avance(3000);
    assert.equal(E.effacements - e0, 0, 'une toile vide s’efface encore à chaque image');
    assert.equal(E.lectures - l0, 0, 'le ciel se relit pour une encre dont rien ne se sert');
    el.setAttribute('meteo', 'snowy');
    avance(300);
    assert.ok(E.effacements > e0 && E.lectures > l0, 'la neige arrive : la toile et l’encre reprennent');
  } finally { desinstalle(); }
});

test('« Auto » juge l’appareil à pleine cadence avant de ralentir, et rejuge un « léger » après dix minutes', () => {
  installe();
  try {
    const { el } = monteCompile({ meteo: 'sunny', qualite: 'auto' });
    assert.equal(el.nom, 'plein');
    avance(3000);
    // ASSERTION MODIFIÉE (26/12, ADR 0429) : pendant que la page se charge (25 s), on ne juge pas et le ciel reste paisible.
    assert.ok(imagesEn(1000) <= 22, 'le ciel pèse sur une page qui se charge encore');
    avance(20000);
    assert.ok(imagesEn(1000) >= 40, 'le jugement se fait à pleine cadence');
    avance(6000);
    assert.equal(el.nom, 'plein');
    assert.ok(imagesEn(1000) <= 22, 'jugé rapide, le ciel paisible ralentit');
    assert.equal(JSON.parse(stock.get('loggia-ciel-niveau-v3')).n, 'plein', 'le niveau jugé est retenu');
    demonte(el);
    // Passé en « léger » par une mauvaise passe : dix minutes plus tard, il se rejuge et remonte.
    stock.set('loggia-ciel-niveau-v3', JSON.stringify({ n: 'leger', t: Date.now() }));
    const b = monteCompile({ meteo: 'sunny', qualite: 'auto' }).el;
    assert.equal(b.nom, 'leger');
    avance(10000);
    assert.ok(imagesEn(1000) <= 22, 'léger et paisible : 20 images par seconde');
    b.depuis -= 6e5; b.reessai -= 6e5;
    avance(10000);
    assert.equal(b.nom, 'plein', 'à 20 images par seconde, un appareil redevenu rapide n’est jamais reconnu');
  } finally { desinstalle(); }
});

test('un appareil lent est toujours reconnu sous un ciel paisible : plein, léger, puis fixe', () => {
  installe();
  try {
    E.vsync = 40; // 25 images par seconde au mieux : trop lent pour « plein », assez pour « léger »
    const { el } = monteCompile({ meteo: 'sunny', qualite: 'auto' });
    // ASSERTION MODIFIÉE (26/12, ADR 0429) : 16 s -> 38 s, le jugement attend que la page soit chargée.
    avance(38000);
    assert.equal(el.nom, 'leger', 'la cadence paisible cache un appareil lent');
    demonte(el);
    E.vsync = 90; // 11 par seconde : même « léger » est de trop
    const b = monteCompile({ meteo: 'sunny', qualite: 'auto' }).el;
    avance(60000);
    assert.equal(b.nom, 'fixe', 'un appareil très lent garde un ciel qui bouge');
  } finally { desinstalle(); }
});

test('hors du cadre, plus rien ne se dessine ni ne se demande ; au retour, le ciel repart', () => {
  installe();
  try {
    const { el } = monteCompile();
    assert.ok(E.io.some((o) => o.cibles.includes(el)), 'personne n’observe le ciel : il défile hors de l’écran et continue de dessiner (22 images/s à top −1169)');
    avance(100);
    voit(false);
    avance(50); // une image déjà demandée peut tomber
    const i0 = E.images, d0 = E.demandes;
    avance(2000);
    assert.equal(E.images - i0, 0, 'des images dessinées hors du cadre');
    assert.equal(E.demandes - d0, 0, 'des rAF demandés hors du cadre');
    voit(true);
    avance(300);
    assert.ok(E.images - i0 >= 7, 'revenu dans le cadre, le ciel ne repart pas');
  } finally { desinstalle(); }
});

test('sous la veille et onglet caché, la boucle dort ; la fin de l’arrêt la relance', () => {
  installe();
  try {
    monteCompile();
    avance(100);
    E.classes.add('loggia-ambient-on'); classeChange();
    avance(50);
    let d0 = E.demandes, i0 = E.images;
    avance(2000);
    assert.equal(E.demandes - d0, 0, (E.demandes - d0) + ' rAF sous la veille : la boucle tourne à vide (138/s mesurés)');
    assert.equal(E.images - i0, 0, 'des images sous la veille');
    E.classes.delete('loggia-ambient-on'); classeChange();
    avance(300);
    assert.ok(E.images - i0 >= 7, 'la veille partie, le ciel ne repart pas : rien ne regarde la classe de <html>');

    document.hidden = true; E.ecoutes.get('visibilitychange')?.();
    avance(50);
    d0 = E.demandes; i0 = E.images;
    avance(2000);
    assert.equal(E.demandes - d0, 0, 'des rAF onglet caché');
    document.hidden = false;
    assert.equal(typeof E.ecoutes.get('visibilitychange'), 'function', 'rien n’écoute le retour de l’onglet : la boucle ne repartirait pas');
    E.ecoutes.get('visibilitychange')();
    avance(300);
    assert.ok(E.images - i0 >= 7, 'l’onglet revenu, le ciel ne repart pas');
  } finally { desinstalle(); }
});

test('le démontage rend le contexte, après avoir tout libéré, et coupe ses écoutes', () => {
  installe();
  try {
    const { el, gl } = monteCompile();
    avance(200);
    demonte(el);
    const j = gl.journal;
    assert.ok(j.includes('loseContext'), 'le contexte reste au ramasse-miettes : jusqu’à 5 encore vivants sur la vue suivante');
    assert.ok(j.lastIndexOf('deleteProgram') < j.indexOf('loseContext') && j.lastIndexOf('deleteBuffer') < j.indexOf('loseContext'), 'programme et tampon doivent partir avant le contexte');
    assert.ok([...E.io, ...E.mo, ...E.ro].every((o) => o.coupe), 'un observateur survit au démontage');
    assert.equal(E.ecoutes.has('visibilitychange'), false, 'l’écoute de visibilité survit au démontage');
    assert.ok(el.enfants.every((c) => c.retire), 'les canevas restent dans l’élément démonté');
    const i0 = E.images, d0 = E.demandes;
    avance(1000);
    assert.equal(E.images - i0 + E.demandes - d0, 0, 'la boucle tourne encore après le démontage');
  } finally { desinstalle(); }
});

test('démonté pendant la compilation : rien ne se dessine, l’attente s’arrête, le contexte est rendu', () => {
  installe();
  try {
    const { el, gl } = monte();
    avance(100);
    demonte(el);
    const questions = gl.journal.filter((j) => j === 'programme:COMPLETION_STATUS_KHR').length;
    E.compilee = true;
    avance(500);
    assert.equal(gl.journal.filter((j) => j === 'programme:COMPLETION_STATUS_KHR').length, questions, 'l’attente de la compilation continue après le démontage');
    assert.ok(gl.journal.includes('loseContext'), 'le contexte n’est jamais rendu');
    assert.equal(E.images, 0, 'un ciel démonté a dessiné');
  } finally { desinstalle(); }
});

/* ── Ce que Loggia lui passe ───────────────────────────────────────────── */

test('le soleil suit le VRAI lever : à 7 h 48, levé si le jour commence à 7 h 30', () => {
  installe();
  try {
    // Le handoff a figé le 9 octobre (lever 8 h 06) : à 7 h 48, le soleil y serait encore couché.
    const a = monteCompile({ heure: '7.8' });
    assert.ok(E.uniformes.uSun[2] < 0, 'sans lever donné, le repli du handoff (8 h 06) : soleil couché');
    demonte(a.el);
    const { el } = monteCompile({ heure: '7.8', lever: '7.5', coucher: '19.2' });
    avance(100);
    assert.ok(E.uniformes.uSun[2] > 0, 'lever donné à 7 h 30 : à 7 h 48 le soleil doit être levé');
    el.setAttribute('lever', 'n’importe quoi');
    assert.deepEqual(el.soleil(), [], 'un lever illisible doit retomber sur le repli, pas sur NaN');
  } finally { desinstalle(); }
});

test('le ciel dit quand sa première image est là, une seule fois (23/12)', () => {
  installe();
  try {
    let fois = 0;
    const { el } = monteCompile();
    el.surVu = () => { fois++; };
    if (!el.vu) { assert.equal(E.images, 0, 'rien n’est annoncé avant la première image'); avance(100); }
    assert.ok(el.vu && E.images > 0, 'une image dessinée : l’Accueil peut montrer le ciel');
    avance(300);
    assert.ok(fois <= 1, 'annoncé une seule fois');
    demonte(el);
    // Sans WebGL : le dégradé de secours vaut une première image, dessinée avant que l'hôte n'écoute.
    const s = new Ciel(); let annonce = 0; s.surVu = () => { annonce++; };
    s.setAttribute('meteo', 'sunny');
    s.secours(); s.secours();
    assert.ok(s.vu && annonce === 1);
  } finally { desinstalle(); }
});

test('la couleur du fond se lit aussi en rgb() : le thème « Suivre HA » ne donne pas toujours #rrggbb', () => {
  installe();
  try {
    E.fond = 'rgb(240, 242, 245)';
    monteCompile();
    avance(100);
    const [r, g, b] = E.uniformes.uFond;
    assert.ok(r > 0.9 && g > 0.9 && b > 0.9, 'un fond clair en rgb() lu comme le bleu nuit de repli : le ciel se fondrait dans la mauvaise couleur');
  } finally { desinstalle(); }
});

test('quand personne ne regarde, le vent repart de presque rien (ticket #25)', () => {
  installe();
  try {
    const { el } = monteCompile();
    avance(100);
    el.drift = 5000; // une tablette murale après des jours de vent
    voit(false);
    assert.ok(el.drift < 10, 'la coordonnée du vent grandit sans fin : le float finit par manquer (voir wx3d_hash)');
    voit(true);
    const i0 = E.images;
    avance(200);
    assert.ok(E.images > i0, 'le ciel ne repart pas après la remise à zéro');
  } finally { desinstalle(); }
});

test('au téléphone, le fondu garde les proportions du bandeau de 440 px', () => {
  installe();
  try {
    /* Le handoff garde 250 px de ciel pur : à 304 px de haut (36vh d'un
     * téléphone), il ne restait que ~97 px pour fondre, contre ~213 avec
     * l'ancien ciel. « En bas c'est moins fondu qu'avant » (17/10). */
    const a = monte(); a.el.clientHeight = 304; E.compilee = true; avance(60);
    assert.ok(Math.abs(E.uniformes.uZone - (1 - 250 / 440)) < 1e-6, 'au téléphone, la zone du fondu se tasse sous 250 px de ciel pur (uZone = ' + E.uniformes.uZone + ')');
    demonte(a.el);
    const b = monte(); b.el.clientHeight = 528; avance(60);
    assert.ok(Math.abs(E.uniformes.uZone - (1 - 250 / 528)) < 1e-6, 'au-delà de 440 px, le ciel du handoff tel quel');
  } finally { desinstalle(); }
});

/* ── L'orbe : le même nettoyage, rien d'autre ──────────────────────────── */

test('l’orbe rend aussi son contexte, après dispose()', () => {
  const src = readFileSync(join(RACINE, 'src', 'orbe.jsx'), 'utf8');
  const d = src.indexOf('    dispose() {');
  assert.ok(d > 0, 'dispose() de l’orbe introuvable');
  const corps = src.slice(d, src.indexOf(NL + '    },', d));
  assert.ok(corps.includes('renderer.forceContextLoss();'), 'une ouverture de l’assistant, un contexte laissé au ramasse-miettes (4 vivants après 10 ouvertures)');
  assert.ok(corps.indexOf('renderer.dispose();') < corps.indexOf('renderer.forceContextLoss();'), 'le contexte se perd après dispose(), pas avant');
});
