/* Ce qui demande un regard : la rangée sûreté et le centre d'attention de
 * l'Accueil (refonte, étape 1).
 *
 * L'Accueil ne doit pas ÊTRE une liste d'alertes. Il doit dire en une ligne si
 * tout va bien et, sinon, quoi regarder d'abord. Ce module tire cette ligne de
 * ce que l'installation sait déjà — les états de Home Assistant, le rapport de
 * santé (`health.js`), les veilles et la règle des fenêtres du serveur
 * (`veilles.py`, `fenetres.py`) — sans rien demander de plus.
 *
 * Trois niveaux, pas dix : `danger` quand un détecteur ou l'alarme parlent,
 * `alerte` quand quelque chose cloche sans brûler, `info` quand la maison a
 * agi seule ou qu'une pile se vide. Un point par fait, jamais un total :
 * « 934 problèmes » n'apprend rien à personne (voir `health.js`).
 *
 * Les règles de sûreté sont CELLES de `deriveNotifs` (App.jsx) — même table,
 * mêmes mots, mêmes exclusions — pour que le centre d'attention et les
 * notifications ne se contredisent jamais. Elles sont copiées, pas importées :
 * App.jsx n'est pas un module pur, et tests/attention.test.mjs relit les deux
 * sources pour garantir qu'elles restent identiques.
 *
 * Pur : pas de React, pas de Home Assistant, testable à sec. Le seul import
 * est `tr`, le test le vérifie aussi.
 */
import { tr, trN, comparerTextes, locale } from './i18n.js';

/* LA table des classes de capteurs binaires (audit du 19/10) : l'Accueil, les groupes d'Objets (groupes.js), la vue d'une pièce, la
 * journée d'un binaire et la vue Présence lisent ces listes, et n'en recopient plus. `gate` n'est pas une classe de `binary_sensor` :
 * c'est celle d'un `cover` (un portail motorisé), lu par sa carte de volet. */
export const CLASSES_PORTE = ['door', 'garage_door'];
export const CLASSES_FENETRE = ['window', 'opening'];
export const CLASSES_OUVRANT = [...CLASSES_PORTE, ...CLASSES_FENETRE];
export const CLASSES_MOUVEMENT = ['motion', 'occupancy', 'presence'];
/* Les clés de la table de sûreté de `deriveNotifs`, dans son ordre : c'est à
 * ces binaires-là que l'Accueil s'abonne. */
export const CLASSES_SURETE = ['smoke', 'carbon_monoxide', 'gas', 'moisture', 'safety', 'tamper'];
/* Un `moisture` CALCULÉ n'est pas une fuite (ADR 0022, 16/10) : les modèles « Besoin Eau » de ses plantes sont des `template` de classe
 * `moisture`, sans appareil — « la plante a soif ». La même règle que le serveur (`alertes.py`, PLATEFORMES_CALCULEES), lue à la
 * plateforme que l'index donne ; une entité que le registre ne connaît pas (plateforme nulle) reste une fuite — on ne perd aucun vrai
 * détecteur. L'Accueil, « En ce moment » et Paramètres › Alertes la lisent (chantier Capteurs, étapes 2 et 3, tâche 12). */
// Exportée (audit du 12/11) : health.js en écarte aussi le point « … ne répond plus », la panne d'un calcul vient d'ailleurs.
export const PLATEFORMES_CALCULEES = ['template', 'group'];
export const fuiteCalculee = (plateforme) => PLATEFORMES_CALCULEES.indexOf(plateforme) >= 0;
/* La classe dit CE QU'UN BINAIRE MESURE, l'appareil qui le porte dit QUI le mesure (31/10, ADR 0305) — la règle du serveur
 * (`voisins.py`), lue aux domaines des entités de son appareil (`voisins(id)`, l'index ; [] sans appareil connu : rien ne se perd) :
 * — un `moisture` porté par une tondeuse ou un aspirateur est la PLUIE du robot, pas une fuite (sa tondeuse, à chaque averse) ;
 * — une fumée ou un monoxyde porté par une caméra est une alarme qu'elle ENTEND (ses caméras UniFi) : un point « Alarme entendue par
 *   une caméra », ambre, jamais celui d'un détecteur — le son ne prouve pas un danger dans la maison. */
const ROBOTS = ['lawn_mower', 'vacuum'];
const CLASSES_ENTENDUES = ['smoke', 'carbon_monoxide'];
export const pluieDeRobot = (voisins) => Array.isArray(voisins) && voisins.some(d => ROBOTS.indexOf(d) >= 0);
export const entendueParCamera = (dc, voisins) => CLASSES_ENTENDUES.indexOf(dc) >= 0 && Array.isArray(voisins) && voisins.indexOf('camera') >= 0;
/* « Élevé » : le palier de la table de `confort.js` où le CO₂ passe à
 * l'orange (captures du 19/09 : 1 400 ppm). C'est le défaut de la veille CO₂
 * du serveur ; un seuil qu'on y règle reste le sien, et l'Accueil le lit
 * (`seuilCo2`, audit du 19/10, M16), comme celui d'une pièce (H7). */
export const SEUIL_CO2 = 1400;
/** Le seuil d'aération : celui de la veille CO₂ du serveur, sinon celui de la maison. */
export function seuilCo2(veilles) {
  const s = veilles && veilles.config && veilles.config.co2 ? nombre(veilles.config.co2.seuil) : null;
  return s != null && s > 0 ? Math.round(s) : SEUIL_CO2;
}
/* Une pile : visible (ambre) au seuil de la veille des piles — 15 % par défaut, le
 * réglage de Règles › Veilles —, rouge à 5 %. UN seul seuil (chantier Capteurs,
 * § 19.8) : la carte Piles, le coin d'un capteur, les fiches, la plante, le robot
 * et le point d'attention lisent le même ; `reglerSeuilPile` le relit avec les
 * veilles du serveur, UNE fois, à la racine de l'écran (App.jsx, passe bis du
 * 17/10) : réglé depuis une carte ou une popup, l'Accueil jugeait au défaut tant
 * qu'on n'avait pas ouvert Objets › Capteurs, et chaque montage le remettait à
 * zéro le temps que la veille réponde. */
export const SEUILS_PILE = { alerte: 15, danger: 5 };
let SEUIL_REGLE = null;
/** Retient le seuil de la veille des piles (`loggia/veilles/etat` → `config.batterie.seuil`) et rend les seuils en vigueur. Une réponse
 *  vide ou illisible — pas encore reçue, un seuil hors de 1 à 99 — ne défait pas le dernier seuil connu. */
export function reglerSeuilPile(veilles) {
  const s = veilles && veilles.config && veilles.config.batterie ? nombre(veilles.config.batterie.seuil) : null;
  if (s != null && s > 0 && s < 100) SEUIL_REGLE = Math.round(s);
  return seuilsPile();
}
/** Oublie le seuil relu : le défaut reprend. Pour les tests, qui règlent puis rendent la règle telle qu'ils l'ont trouvée. */
export function oublierSeuilPile() {
  SEUIL_REGLE = null;
  return seuilsPile();
}
/** Les seuils en vigueur : celui de la veille s'il est lu, sinon le défaut ; le critique ne bouge pas. */
export function seuilsPile() {
  return { alerte: SEUIL_REGLE != null ? SEUIL_REGLE : SEUILS_PILE.alerte, danger: SEUILS_PILE.danger };
}
/* Du plus grave au plus doux : c'est aussi l'ordre de tri des points.
 * C'est le vocabulaire de TOUT l'écran : `danger` = action nécessaire (rouge,
 * lavis, point qui bat), `alerte` = attention (ambre, visible, sans battre),
 * `info` = la maison a agi (accent). Le normal n'a pas de niveau : il reste
 * discret, dans la couleur du texte. */
export const NIVEAUX = ['danger', 'alerte', 'info'];

/* LA table de sûreté de l'écran : [la famille, ce qui s'est passé]. Le titre d'un
 * point est la seconde forme — « Fumée détectée » se lit seul, « Fumée » non.
 * `deriveNotifs` (l'Accueil), la fiche et la carte d'un binaire (`BIN_ETATS()`) et
 * la carte Sécurité la lisent toutes : un danger porte UN mot à l'écran (audit
 * du 19/10, lot 4) — il y en avait trois pour le monoxyde (« CO détecté »,
 * « Monoxyde détecté »…) et deux pour un sabotage. Le téléphone garde ses
 * phrases longues (« Monoxyde de carbone détecté : … », textes_catalogue.py). */
const TABLE_SURETE = {
  smoke: ['Fumée', 'Fumée détectée'],
  carbon_monoxide: ['Monoxyde de carbone', 'Monoxyde détecté'],
  gas: ['Gaz', 'Gaz détecté'],
  moisture: ["Fuite d'eau", 'Fuite détectée'],
  safety: ['Sécurité', 'Alerte de sécurité'],
  tamper: ['Sabotage', 'Boîtier ouvert'],
};
/** Les mots d'une famille de sûreté, `[la famille, ce qui s'est passé]` — « Fumée », « Fumée détectée » —, ou null : la carte
 *  Sécurité d'Objets › Capteurs (groupes.js) parle comme l'Accueil (chantier Capteurs, étape 2, C23). */
export function motsSurete(classe) {
  return TABLE_SURETE[classe] || null;
}
/* Ce qui brûle ou empoisonne est un danger ; l'eau et le sabotage, une alerte :
 * on ne réveille pas la maison pour une fuite sous l'évier, on la lui montre. */
const NIVEAU_SURETE = { smoke: 'danger', carbon_monoxide: 'danger', gas: 'danger', moisture: 'alerte', safety: 'alerte', tamper: 'alerte' };

/* Toutes dans la police regular — tests/attention.test.mjs le vérifie. Cette
 * police n'a ni `siren` ni `plug` : la cloche qui sonne dit l'alarme, le point
 * d'exclamation la santé de l'installation. */
export const ICONES_ATTENTION = {
  portes: 'door-closed', fenetres: 'window-alt', mouvement: 'eye', cameras: 'camera',
  alarme: 'bell-ring', smoke: 'fire-smoke', carbon_monoxide: 'flame', gas: 'flame',
  moisture: 'water', safety: 'shield-exclamation', tamper: 'shield-exclamation', meteo: 'umbrella',
  ouvrant: 'door-open', co2: 'wind', camera: 'camera', chauffage: 'flame', pile: 'battery-quarter', sante: 'exclamation',
  tempo: 'bolt', entendue: 'camera', defaut: 'triangle-warning', entretien: 'wrench-simple', borne: 'charging-station', fuite: 'raindrops',
  serrure: 'lock', voiture: 'car-side', pneu: 'tire-pressure-warning', litiere: 'inbox', fontaine: 'glass', electromenager: 'soap', disjoncteur: 'bolt',
};

/* Une entité muette ne dit rien : elle ne compte ni fermée ni ouverte. Sans
 * cette garde, un détecteur à plat passerait pour une porte fermée — la panne
 * la plus silencieuse d'une installation (voir `veilles.py`). */
const MUETS = ['unavailable', 'unknown'];
const estObjet = (v) => !!v && typeof v === 'object';
const estMuet = (st) => !estObjet(st) || st.state == null || MUETS.indexOf(String(st.state)) >= 0;
const attrs = (st) => (estObjet(st) && estObjet(st.attributes)) ? st.attributes : {};
/* Un nombre, LU STRICTEMENT (audit du 19/10) : « 21,5 » vaut 21,5, « 1,659 » ne vaut plus 1, « 12 % » et « nan » ne valent rien. */
const nombre = (v) => { const t = typeof v === 'number' ? v : String(v == null ? '' : v).trim().replace(/^(-?\d+),(\d+)$/, '$1.$2'); const n = t === '' ? NaN : Number(t); return Number.isFinite(n) ? n : null; };
// Un chiffre écrit à la manière de la langue, l'unité après une espace insécable : « 1 480 ppm », « 12 % ».
const chiffre = (n, unite) => Math.round(n).toLocaleString(locale()) + '\u00a0' + unite;
/* Un binaire que l'Accueil ne compte pas (audit du 19/10, M14), comme Objets : un GROUPE de Home Assistant — sa plateforme, ou ses
 * membres en attribut (`entity_id`) — redirait ce que ses membres disent déjà ; une entité masquée ou désactivée (`masque`, l'index). */
const ecarte = (id, st, plateforme, masque) => Array.isArray(attrs(st).entity_id) || plateforme(id) === 'group' || !!masque(id);
const idsDe = (S) => (estObjet(S) ? Object.keys(S) : []);

function nomDe(id, st) {
  const n = attrs(st).friendly_name;
  return (n != null && String(n).trim() !== '') ? String(n) : id;
}

/* Les caméras de l'Accueil s'appellent `name` dans `deriveAccueil` et `nom`
 * ici : on lit les deux, pour ne pas imposer un renommage à l'intégration. */
function nomCamera(cam, i) {
  const n = cam.nom != null ? cam.nom : cam.name;
  if (n != null && String(n) !== '') return String(n);
  return (typeof cam.haid === 'string' && cam.haid) ? cam.haid : tr('Caméra') + ' ' + (i + 1);
}

export function familleOuvrant(deviceClass) {
  if (CLASSES_PORTE.indexOf(deviceClass) >= 0) return 'portes';
  if (CLASSES_FENETRE.indexOf(deviceClass) >= 0) return 'fenetres';
  return null;
}

/** Les comptes de la rangée sûreté. `S` est `hass.states` (ou n'importe quel
 * objet {id: {state, attributes}}), `cams` la liste de l'Accueil.
 *
 * Une famille sans capteur vaut `null` : une maison sans caméra n'a pas
 * « 0/0 caméras en ligne », elle n'a pas de tuile. `ok` ne regarde que ce qui
 * doit être clos ou joignable : du mouvement chez soi n'est pas un problème. */
export function comptesSecurite(S, cams = [], { plateforme = () => null, masque = () => false } = {}) {
  const portes = { total: 0, ouverts: 0, noms: [] };
  const fenetres = { total: 0, ouverts: 0, noms: [] };
  const mouvement = { total: 0, actifs: 0, noms: [] };
  idsDe(S).forEach(id => {
    if (id.indexOf('binary_sensor.') !== 0) return;
    const st = S[id];
    if (estMuet(st) || ecarte(id, st, plateforme, masque)) return;
    const dc = attrs(st).device_class;
    const on = st.state === 'on';
    const fam = familleOuvrant(dc);
    if (fam) {
      const c = fam === 'portes' ? portes : fenetres;
      c.total += 1;
      if (on) { c.ouverts += 1; c.noms.push(nomDe(id, st)); }
    } else if (CLASSES_MOUVEMENT.indexOf(dc) >= 0) {
      mouvement.total += 1;
      if (on) { mouvement.actifs += 1; mouvement.noms.push(nomDe(id, st)); }
    }
  });
  /* `online === false` seulement : `online` vient de `cameraEnLigne`, la même
   * règle sur l'Accueil et dans la vue Sécurité (audit du 12/11). */
  const liste = (Array.isArray(cams) ? cams : []).filter(estObjet);
  const cameras = { total: liste.length, enLigne: 0, noms: [] };
  liste.forEach((cam, i) => {
    if (cam.online === false) cameras.noms.push(nomCamera(cam, i));
    else cameras.enLigne += 1;
  });
  const ou = (c) => (c.total ? c : null);
  return {
    portes: ou(portes), fenetres: ou(fenetres), mouvement: ou(mouvement), cameras: ou(cameras),
    ok: portes.ouverts === 0 && fenetres.ouverts === 0 && cameras.enLigne === cameras.total,
  };
}

/** Une caméra de la maison est-elle en ligne ? UNE règle pour l'Accueil, le
 * compteur et les tuiles de la vue Sécurité (audit du 12/11) : le compteur
 * tenait `unknown` pour joignable et les tuiles non, la vue disait « 3/4 en
 * ligne » au-dessus de deux tuiles « HORS LIGNE ».
 *  - sans entité (`haid`), elle ne peut rien montrer : hors ligne ;
 *  - son état connu : en ligne sauf `unavailable` et `unknown` (la fiche
 *    caméra dit déjà « Indisponible » pour les deux) ;
 *  - son entité absente de l'instant : le drapeau gardé avec elle
 *    (`online`), joignable s'il ne dit pas le contraire — comme avant. */
export function cameraEnLigne(cam, S) {
  if (!estObjet(cam) || typeof cam.haid !== 'string' || !cam.haid) return false;
  const st = estObjet(S) ? S[cam.haid] : null;
  if (estObjet(st)) return st.state !== 'unavailable' && st.state !== 'unknown';
  return cam.online !== false;
}

/** La liste des caméras de la vue Sécurité, compteur ET tuiles (audit du
 * 12/11) : celle de l'utilisateur (`loggia_cameras`, la liste de l'Accueil)
 * quand il en a une — une caméra sans entité y reste, et s'affiche en panne —,
 * chacune complétée par ce que la résolution sait d'elle (ses détecteurs) ;
 * sinon celles de la résolution. Le compteur lisait la première, les tuiles
 * la seconde, qui écarte les caméras sans entité : la caméra en panne
 * disparaissait. */
export function camerasDeLaMaison(choisies, resolues) {
  const res = (Array.isArray(resolues) ? resolues : []).filter(estObjet);
  const liste = (Array.isArray(choisies) ? choisies : []).filter(estObjet);
  if (!liste.length) return res.map(c => ({ ...c, haid: c.haid || c.id || null })).filter(c => c.haid);
  return liste.map(c => {
    const r = c.haid ? res.find(x => (x.haid || x.id) === c.haid) : null;
    return r ? { ...c, ...r, name: c.name || r.name, label: c.label || c.name || r.label } : { ...c };
  });
}

/** Le mot et la couleur de la pastille de la vue Sécurité (audit du 12/11).
 * Elle disait « Tout est calme » porte d'entrée ouverte : elle ne regardait que
 * l'alarme et le mouvement des caméras. Dans l'ordre : état inconnu, alarme
 * déclenchée, mouvement (caméras OU détecteurs), ouvrants ouverts, et le calme
 * seulement quand rien de tout cela. Ambre dès qu'il y a un mouvement ou un
 * ouvert ; au calme, vert alarme désarmée et ambre alarme armée, comme avant.
 *  `alarme` : 'unknown' | 'triggered' | autre ; `mouvementCamera` : une
 *  caméra détecte ; `comptes` : ceux de `comptesSecurite`.
 *  → { titre, rgb } (`rgb` : la variable `--o-…-rgb` de la teinte). */
export function etatSecurite({ alarme = null, mouvementCamera = false, comptes = null } = {}) {
  const c = estObjet(comptes) ? comptes : {};
  const n = (v) => Number(v) || 0;
  if (alarme === 'unknown') return { titre: tr('État inconnu'), rgb: 'var(--o-text3-rgb)' };
  if (alarme === 'triggered') return { titre: tr('Alarme déclenchée'), rgb: 'var(--o-bad-rgb)' };
  if (mouvementCamera || n(c.mouvement && c.mouvement.actifs) > 0) return { titre: tr('Mouvement détecté'), rgb: 'var(--o-warn-rgb)' };
  const ouverts = n(c.portes && c.portes.ouverts) + n(c.fenetres && c.fenetres.ouverts);
  if (ouverts > 0) return { titre: trN(ouverts, '{n} ouvrant ouvert', '{n} ouvrants ouverts'), rgb: 'var(--o-warn-rgb)' };
  return { titre: tr('Tout est calme'), rgb: alarme && alarme !== 'off' ? 'var(--o-warn-rgb)' : 'var(--o-ok-rgb)' };
}

/** La sous-ligne de la sécurité, en un mot : « Tout est sécurisé », sinon ce
 * qui ne l'est pas — les ouvrants ouverts d'abord, une caméra injoignable
 * ensuite. La même phrase sur l'Accueil et dans la vue Sécurité (ADR 0033). */
export function resumeSecurite(comptes) {
  const c = estObjet(comptes) ? comptes : {};
  if (c.ok) return tr('Tout est sécurisé');
  const n = (v) => Number(v) || 0;
  const ouverts = n(c.portes && c.portes.ouverts) + n(c.fenetres && c.fenetres.ouverts);
  return ouverts > 1 ? tr('{n} ouvrants ouverts', { n: ouverts }) : ouverts === 1 ? tr('{n} ouvrant ouvert', { n: 1 }) : tr('Caméra hors ligne');
}

/** Ce que la carte Alarme dit entre son nom et ses boutons — ou rien (ADR 0034).
 *  - déclenchée : par quel(s) capteur(s), si le panneau le dit (`open_sensors`
 *    d'Alarmo), sinon « Alarme déclenchée » ;
 *  - armée ou en cours d'armement avec un ouvrant ouvert : lesquels — d'après
 *    le panneau, sinon d'après nos comptes — et ce que le panneau contourne
 *    (`bypassed_sensors`) ;
 *  - désarmée : rien. Un ouvrant ouvert de jour n'est pas un message.
 *  `S` sert à nommer les capteurs que le panneau cite par leur identifiant.
 *  → { niveau: 'danger' | 'warn', texte } | null */
export function messageAlarme(st, comptes, S) {
  if (!estObjet(st) || !st.state) return null;
  const a = attrs(st);
  const etats = estObjet(S) ? S : {};
  const nom = (x) => estObjet(x) ? String(x.name || x.entity_id || '') : nomDe(String(x), etats[String(x)]);
  const noms = (v) => Array.isArray(v) ? v.map(nom).filter(Boolean) : estObjet(v) ? Object.keys(v).map(k => nomDe(k, etats[k])).filter(Boolean) : [];
  const ouvertsPanneau = noms(a.open_sensors);
  const contournes = noms(a.bypassed_sensors);
  const etat = String(st.state);
  if (etat === 'triggered') {
    return { niveau: 'danger', texte: ouvertsPanneau.length ? tr('Déclenchée par {noms}', { noms: ouvertsPanneau.join(', ') }) : tr('Alarme déclenchée') };
  }
  const armee = etat === 'arming' || etat === 'pending' || etat.indexOf('armed_') === 0;
  if (!armee) return null;
  const c = estObjet(comptes) ? comptes : {};
  const nosOuverts = [].concat((c.portes && c.portes.noms) || [], (c.fenetres && c.fenetres.noms) || []);
  const ouverts = ouvertsPanneau.length ? ouvertsPanneau : nosOuverts;
  const parts = [];
  if (ouverts.length) parts.push(ouverts.length > 1 ? tr('{n} ouvrants ouverts : {noms}', { n: ouverts.length, noms: ouverts.join(', ') }) : tr('1 ouvrant ouvert : {noms}', { noms: ouverts[0] }));
  if (contournes.length) parts.push(contournes.length > 1 ? tr('{n} capteurs contournés', { n: contournes.length }) : tr('1 capteur contourné'));
  return parts.length ? { niveau: 'warn', texte: parts.join(' · ') } : null;
}

/** L'icône de chaque armement — la même sur les boutons de la carte Alarme et
 * sur la tuile de la bannière (ADR 0035). */
export const ICONES_ARMEMENT = { alarm_disarm: 'shield', alarm_arm_home: 'home', alarm_arm_away: 'plane-departure', alarm_arm_night: 'moon', alarm_arm_vacation: 'umbrella-beach' };

/** La tuile ALARME de la bannière : l'état et le mode en trois mots, l'icône
 * du mode, la couleur — d'après l'état du panneau. Sans panneau, ou muet :
 * null, pas de tuile. */
export function tuileAlarme(st) {
  if (!estObjet(st) || !st.state || st.state === 'unavailable' || st.state === 'unknown') return null;
  const s = String(st.state);
  // `rgb` : la teinte du verre de la tuile — vert désarmée, bleu maison, orange
  // absent et vacances, violet nuit, ambre en cours d'armement, rouge déclenchée.
  if (s === 'triggered') return { texte: tr('Déclenchée'), icone: 'bell-ring', couleur: 'var(--o-bad)', rgb: 'var(--o-bad-rgb)' };
  // `pending` n'est pas un armement : quelqu'un vient d'entrer, et il reste quelques secondes pour désarmer (01/01, ADR 0448).
  const enChemin = { arming: tr('Activation…'), pending: tr('Délai d’entrée'), disarming: tr('Désactivation…') }[s];
  if (enChemin) return { texte: enChemin, icone: 'shield', couleur: 'var(--o-warn)', rgb: 'var(--o-warn-rgb)' };
  if (s === 'disarmed') return { texte: tr('Désarmée'), icone: ICONES_ARMEMENT.alarm_disarm, couleur: 'var(--o-ok)', rgb: 'var(--o-ok-rgb)' };
  const modes = {
    armed_home: [tr('Armée · Maison'), ICONES_ARMEMENT.alarm_arm_home, 'var(--o-accent-soft)', 'var(--o-accent-rgb)'],
    armed_away: [tr('Armée · Absent'), ICONES_ARMEMENT.alarm_arm_away, 'var(--o-warn2)', 'var(--o-warn2-rgb)'],
    armed_night: [tr('Armée · Nuit'), ICONES_ARMEMENT.alarm_arm_night, 'var(--o-purple)', 'var(--o-purple-rgb)'],
    armed_vacation: [tr('Armée · Vacances'), ICONES_ARMEMENT.alarm_arm_vacation, 'var(--o-warn2)', 'var(--o-warn2-rgb)'],
  }[s];
  if (modes) return { texte: modes[0], icone: modes[1], couleur: modes[2], rgb: modes[3] };
  return { texte: tr('Armée'), icone: 'shield-check', couleur: 'var(--o-warn2)', rgb: 'var(--o-warn2-rgb)' };
}

/** Les mots du type `siren` de `MOTS_PRISE` (src/prises.js), recopiés tels
 *  quels : ce module n'importe que i18n. tests/python/test_prises_types.py et
 *  tests/prises.test.mjs tiennent les trois listes d'accord (audit du 19/10). */
const MOTS_SIRENE = ['sirene', 'siren', 'alarme sonore', 'syrena', 'sirena'];

/** Une sirène : le domaine `siren`, ou un interrupteur qui se nomme ainsi —
 * beaucoup de sirènes Zigbee n'arrivent dans Home Assistant qu'en `switch`
 * (ADR 0035). Le nom se lit sans accent ni casse, dans l'identifiant et le
 * nom affiché : « siren » n'importe où, ou un mot ENTIER de `MOTS_SIRENE`
 * (« Alarme sonore », « Syrena ») — le jumeau du serveur, `est_sirene`, lit
 * pareil. */
export function estSirene(id, st) {
  const dom = String(id || '').split('.')[0];
  if (dom === 'siren') return true;
  if (dom !== 'switch' && dom !== 'input_boolean') return false;
  const texte = (String(id) + ' ' + String(attrs(st).friendly_name || '')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mots = ' ' + texte.replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  return /siren/.test(texte) || MOTS_SIRENE.some(m => mots.indexOf(' ' + m + ' ') >= 0);
}

/** Les tuiles de la rangée, dans l'ordre de lecture : portes, fenêtres,
 * mouvement, caméras — seulement les familles présentes. `nom` est le titre
 * au-dessus de la valeur ; `alerte` : quelque chose d'ouvert ou d'injoignable ;
 * `actif` : du mouvement, qui se montre sans inquiéter. */
export function tuilesSecurite(comptes) {
  if (!estObjet(comptes)) return [];
  const out = [];
  const p = comptes.portes, f = comptes.fenetres, m = comptes.mouvement, c = comptes.cameras;
  const n = (v) => Number(v) || 0;
  if (estObjet(p) && n(p.total)) {
    out.push({ cle: 'portes', nom: tr('Portes'), icone: ICONES_ATTENTION.portes, valeur: (n(p.total) - n(p.ouverts)) + '/' + n(p.total), libelle: tr('fermées'), alerte: n(p.ouverts) > 0, actif: false });
  }
  if (estObjet(f) && n(f.total)) {
    out.push({ cle: 'fenetres', nom: tr('Fenêtres'), icone: ICONES_ATTENTION.fenetres, valeur: (n(f.total) - n(f.ouverts)) + '/' + n(f.total), libelle: tr('fermées'), alerte: n(f.ouverts) > 0, actif: false });
  }
  if (estObjet(m) && n(m.total)) {
    const a = n(m.actifs);
    /* Au repos, la phrase ENTIÈRE dans la valeur et un libellé vide (audit du
     * 03/10). « Aucun » venait de Home Assistant (`ui.common.none`) et
     * « mouvement » du catalogue : traduits chacun de son côté, ils donnaient
     * « None motion », « Brak ruch », « Ninguno movimiento » — un déterminant
     * s'accorde avec son nom, et chaque langue le fait à sa façon (génitif en
     * polonais, « Sin » en espagnol). « Aucun mouvement » est la clé de la
     * carte d'un détecteur au repos : la tuile dit la même chose qu'elle. */
    out.push({ cle: 'mouvement', nom: tr('Mouvement'), icone: ICONES_ATTENTION.mouvement, valeur: a ? String(a) : tr('Aucun mouvement'), libelle: a ? (a > 1 ? tr('détectés') : tr('détecté')) : '', alerte: false, actif: a > 0 });
  }
  if (estObjet(c) && n(c.total)) {
    out.push({ cle: 'cameras', nom: tr('Caméras'), icone: ICONES_ATTENTION.cameras, valeur: n(c.enLigne) + '/' + n(c.total), libelle: tr('en ligne'), alerte: n(c.enLigne) < n(c.total), actif: false });
  }
  return out;
}

/** L'icône d'un point, d'après sa clé : `genre:détail…`. Le genre suffit,
 * sauf pour la sûreté où la classe du capteur fait l'icône. */
export function iconePoint(point) {
  const cle = String((estObjet(point) && point.cle) || '');
  const morceaux = cle.split(':');
  const genre = morceaux[0];
  if (genre === 'surete') return ICONES_ATTENTION[morceaux[1]] || ICONES_ATTENTION.safety;
  if (genre === 'fenetre') return ICONES_ATTENTION.chauffage;
  return ICONES_ATTENTION[genre] || ICONES_ATTENTION.sante;
}

/* LA VIGILANCE MÉTÉO, lue en UN endroit (lot 6 du 31/10, ADR 0310). Le widget et la popup météo (meteo.js), la carte Vigilance
 * (vigilance.js), les notifications (derive.jsx), le point d'attention et la ligne du rail (ci-dessous) lisent le niveau ici ; il y
 * en avait trois copies, et elles ne disaient pas la même chose d'une alerte orange de MeteoAlarm.
 * — Le capteur d'alerte départementale de Météo-France (`sensor`) : son état EST le niveau (« Vert »… « Rouge »), ses attributs
 *   disent le niveau de chaque phénomène (« Orages » : « Rouge ») ; le détail est la liste des phénomènes AU niveau de l'alerte.
 * — Le binaire MeteoAlarm (`safety`) : la couleur de `awareness_level` (« 3; orange; Severe ») ; à défaut, la gravité, à l'échelle
 *   de MeteoAlarm elle-même — Minor vert, Moderate jaune, Severe ORANGE, Extreme rouge. « Severe » valait le rouge jusqu'ici : une
 *   alerte orange passait pour rouge. Allumé sans rien de cela : le jaune, comme avant. Éteint : vert s'il le dit, sinon rien. */
const COULEURS_VIGILANCE = { vert: 'vert', green: 'vert', jaune: 'jaune', yellow: 'jaune', orange: 'orange', rouge: 'rouge', red: 'rouge' };
const GRAVITES_METEOALARM = { minor: 'vert', moderate: 'jaune', severe: 'orange', extreme: 'rouge' };
/** Le niveau d'un mot de couleur — « Jaune », « yellow » —, ou null. */
export const niveauVigilanceDe = (mot) => COULEURS_VIGILANCE[String(mot == null ? '' : mot).trim().toLowerCase()] || null;
/** MeteoAlarm : un `safety` qui porte `awareness_level`, ou dont l'identifiant ou l'attribution nomment MeteoAlarm. */
export function estMeteoAlarm(id, a) {
  const x = estObjet(a) ? a : {};
  return x.device_class === 'safety' && (x.awareness_level != null || /meteoalarm/i.test(String(id)) || /meteoalarm/i.test(x.attribution || ''));
}
/** Le niveau d'une source de vigilance DÉJÀ reconnue (le capteur de Météo-France, ou le binaire MeteoAlarm) :
 *  `{ niveau: 'vert' | 'jaune' | 'orange' | 'rouge', detail }`, ou null — muette, ou sans niveau connu. */
export function lireVigilance(id, st) {
  if (estMuet(st)) return null;
  const a = attrs(st);
  let niveau = null, detail = null;
  if (String(id).indexOf('binary_sensor.') === 0) {
    const on = st.state === 'on';
    const couleur = niveauVigilanceDe(String(a.awareness_level || '').split(';')[1]);
    niveau = on ? couleur || GRAVITES_METEOALARM[String(a.severity || '').toLowerCase()] || 'jaune' : (couleur === 'vert' ? 'vert' : null);
    detail = on ? (a.event || a.headline || null) : null;
  } else {
    niveau = niveauVigilanceDe(st.state);
    const phenomenes = niveau && niveau !== 'vert' ? Object.keys(a).filter(k => niveauVigilanceDe(a[k]) === niveau) : [];
    detail = phenomenes.length ? phenomenes.join(', ') : null;
  }
  return niveau ? { niveau, detail } : null;
}
/** Le mot d'un niveau : « Vigilance orange ». */
function motVigilance(niveau) {
  return ({ vert: tr('Vigilance verte'), jaune: tr('Vigilance jaune'), orange: tr('Vigilance orange'), rouge: tr('Vigilance rouge') })[niveau] || null;
}
/** La phrase d'une vigilance lue : la couleur et le phénomène, « Vigilance rouge · Orages ». Un événement qui dit déjà la vigilance
 *  (« Vigilance jaune orages », chez MeteoAlarm) ne la redit pas. */
export function texteVigilance(v) {
  const mot = estObjet(v) ? motVigilance(v.niveau) : null;
  if (!mot) return null;
  return !v.detail ? mot : /vigilance/i.test(v.detail) ? String(v.detail) : mot + ' · ' + v.detail;
}
/* LE CHOIX PAR DÉFAUT, réversible (ADR 0310 ; sa règle : l'information va dans le rail, un point d'attention est actionnable et
 * rare). Le ROUGE est un point d'attention — un danger ; l'ORANGE, une ligne du rail, dans « En ce moment » ; le jaune et le vert
 * restent dans le widget et la popup, comme avant. Changer d'avis, c'est changer ces deux niveaux. */
export const VIGILANCE_POINT = 'rouge';
export const VIGILANCE_RAIL = 'orange';
/** La ligne du rail d'une vigilance ORANGE : `{ cle, titre, sous, haid }` — « Vigilance orange », « Orages » —, ou null. `id` est
 *  le capteur de vigilance de la maison (`capteurVigilance`, vigilance.js : Météo-France d'abord, MeteoAlarm sinon). */
export function vigilanceRail(S, id) {
  const st = typeof id === 'string' && estObjet(S) ? S[id] : null;
  const v = st ? lireVigilance(id, st) : null;
  if (!v || v.niveau !== VIGILANCE_RAIL) return null;
  return { cle: 'vigilance:' + id, titre: motVigilance(v.niveau), sous: v.detail || tr('Alerte météo en cours'), haid: id };
}

/* Un incident dit son compte ; à défaut, ses entités ou ses appareils. */
function compteIncident(i) {
  const n = Number(i.count);
  if (Number.isFinite(n) && n > 0) return n;
  const liste = Array.isArray(i.entities) ? i.entities : (Array.isArray(i.devices) ? i.devices : []);
  return liste.length;
}

/** Les points d'attention, du plus grave au plus doux puis par titre.
 *
 * ctx = { S, cams, pieces, sante, veilles, fenetres, plantes, plateforme, voisins, nomAppareil, tempoDemain, vigilance, borneEnPanne, bornesEnPanne, autres } — chaque
 * morceau peut manquer : l'Accueil se dessine avant que le serveur ait répondu,
 * et un ctx vide donne simplement une liste vide.
 *
 * Chaque point : { cle, niveau, icone, titre, sous, vue, haid }. La clé est
 * stable d'un rendu à l'autre (React s'en sert) et unique : un fait déjà
 * porté par une règle n'est pas redit par une autre. */
export function pointsAttention(ctx) {
  const c = estObjet(ctx) ? ctx : {};
  const S = estObjet(c.S) ? c.S : {};
  const ids = idsDe(S);
  const cles = new Set();
  const out = [];
  const ajouter = (cle, niveau, titre, sous, vue, haid) => {
    if (cles.has(cle)) return;
    cles.add(cle);
    const p = { cle, niveau, icone: null, titre, sous, vue: vue || null, haid: haid || null };
    p.icone = iconePoint(p);
    out.push(p);
  };

  /* 1. L'alarme qui sonne passe avant tout. Au passage, on retient si un
   * panneau est armé : la règle 3 en dépend. */
  let armee = false;
  ids.forEach(id => {
    if (id.indexOf('alarm_control_panel.') !== 0) return;
    const st = S[id];
    const etat = estObjet(st) && st.state != null ? String(st.state) : '';
    if (etat === 'triggered') ajouter('alarme:' + id, 'danger', tr('Alarme déclenchée'), nomDe(id, st), 'securite', id);
    else if (etat.indexOf('armed') === 0) armee = true;
  });

  /* 2. La sûreté, sans configuration : la device_class porte le sens, jamais
   * le nom. Deux exclusions, celles de `deriveNotifs` :
   * — `moisture` d'une plante (binaire `<base>_besoin_eau`), ou calculé par un
   *   modèle ou un groupe (`plateforme(id)`, l'index ; ADR 0022, 16/10) : une
   *   dracaena assoiffée n'est pas un dégât des eaux ; ni la pluie d'un robot
   *   (`voisins(id)`, ADR 0305) — et ce qu'une caméra entend est dit à part ;
   * — `safety` de MeteoAlarm, `on` des jours entiers en vigilance jaune : une
   *   vigilance, pas un capteur de sécurité — la règle 10 la dit, rouge seulement.
   * 3. Un ouvrant ouvert PENDANT que l'alarme est armée : de jour, alarme
   *   désarmée, une fenêtre ouverte n'est qu'une fenêtre ouverte. */
  const bases = (Array.isArray(c.plantes) ? c.plantes : []).filter(b => typeof b === 'string' && b);
  const estPlante = (id) => bases.some(b => id.indexOf(b) === 0 && (id.length === b.length || id.charAt(b.length) === '_'));
  const plateforme = typeof c.plateforme === 'function' ? c.plateforme : () => null;
  const masque = typeof c.masque === 'function' ? c.masque : () => false;
  const voisins = typeof c.voisins === 'function' ? c.voisins : () => [];
  const nomAppareil = typeof c.nomAppareil === 'function' ? c.nomAppareil : () => null;
  ids.forEach(id => {
    if (id.indexOf('binary_sensor.') !== 0) return;
    const st = S[id];
    if (!estObjet(st) || st.state !== 'on' || ecarte(id, st, plateforme, masque)) return;
    const a = attrs(st);
    const dc = a.device_class;
    const nom = nomDe(id, st);
    if (CLASSES_SURETE.indexOf(dc) >= 0) {
      // MeteoAlarm est une vigilance : la règle 10 la lit, avec Météo-France (ADR 0310).
      if (dc === 'safety' && estMeteoAlarm(id, a)) return;
      if (dc === 'moisture' && (estPlante(id) || fuiteCalculee(plateforme(id)) || pluieDeRobot(voisins(id)))) return;
      if (entendueParCamera(dc, voisins(id))) {
        ajouter('entendue:' + id, 'alerte', tr('Alarme entendue par une caméra'), nom, 'securite', id);
        return;
      }
      ajouter('surete:' + dc + ':' + id, NIVEAU_SURETE[dc], tr(TABLE_SURETE[dc][1]), nom, 'securite', id);
      return;
    }
    /* Un défaut que l'APPAREIL signale (`problem`, 01/11, ADR 0307) : l'alarme d'un poêle, un disque qui lâche, un pont Zigbee à
     * redémarrer. Il ne se voyait que dans sa fiche. Un appareil seulement (`voisins(id)` non vide : il a un appareil au registre) —
     * ni un modèle ni un groupe qui calculent (« la plante a soif »), ni le besoin d'eau d'une plante. Le nom de l'appareil d'abord. */
    if (dc === 'problem') {
      if (!voisins(id).length || PLATEFORMES_CALCULEES.indexOf(plateforme(id)) >= 0 || estPlante(id)) return;
      ajouter('defaut:' + id, 'alerte', tr('Défaut signalé'), nomAppareil(id) || nom, 'objets', id);
      return;
    }
    if (armee && familleOuvrant(dc)) ajouter('ouvrant:' + id, 'alerte', tr('Ouvert, alarme armée'), nom, 'securite', id);
  });

  /* 4. L'air d'une pièce : au seuil, on le dit — celui de la pièce s'il est
   * réglé (`seuil`, H7), sinon celui de la veille CO₂ (`seuilCo2`, M16). `haid`
   * (le capteur de la pièce) sert à ne pas redire la même chose depuis la veille
   * du serveur, règle 7. */
  const co2Haids = new Set();
  const seuilMaison = seuilCo2(c.veilles);
  (Array.isArray(c.pieces) ? c.pieces : []).forEach(p => {
    if (!estObjet(p)) return;
    const nom = p.nom != null ? String(p.nom) : (p.name != null ? String(p.name) : '');
    const co2 = nombre(p.co2);
    const sp = nombre(p.seuil);
    const niv = niveauCo2(co2, sp != null && sp > 0 ? Math.round(sp) : seuilMaison);
    if (!nom || !niv) return;
    const haid = typeof p.haid === 'string' ? p.haid : null;
    if (haid) co2Haids.add(haid);
    ajouter('co2:' + nom, niv, tr('CO₂ élevé'), nom + ' · ' + chiffre(co2, 'ppm'), 'room:' + nom, haid);
  });

  /* 5. Une caméra injoignable : on ne voit plus, c'est une alerte. */
  (Array.isArray(c.cams) ? c.cams : []).forEach((cam, i) => {
    if (!estObjet(cam) || cam.online !== false) return;
    const nom = nomCamera(cam, i);
    ajouter('camera:' + nom, 'alerte', tr('Caméra hors ligne'), nom, 'securite', typeof cam.haid === 'string' ? cam.haid : null);
  });

  /* 6. La maison a agi seule : le chauffage coupé d'une pièce dont la fenêtre
   * est ouverte (`fenetres.py`, `coupes` = {pièce: [chauffages coupés]}). Une
   * info, pour qu'on ne cherche pas pourquoi le radiateur est froid. */
  const coupes = (estObjet(c.fenetres) && estObjet(c.fenetres.coupes)) ? c.fenetres.coupes : {};
  Object.keys(coupes).forEach(piece => {
    const liste = coupes[piece];
    if (!Array.isArray(liste) || !liste.length) return;
    ajouter('fenetre:' + piece, 'info', tr('Chauffage coupé'), tr('{x} · fenêtre ouverte', { x: piece }), 'room:' + piece, null);
  });

  /* 7. Les veilles du serveur (`veilles.py`) : `signales` liste des clés
   * `bat:<haid>`, `co2:<haid>`, `fuite:<haid>`, `entretien:<haid>` et `disjoncteur:<haid>` (`sauvegarde:<haid>` ne s'y montre pas : la vue Système
   * le dit déjà, `systemecalc.js`, et le serveur ne l'envoie qu'au téléphone des administrateurs). La pile est une info qui attend ; le CO₂ une
   * alerte, sauf si la pièce l'a déjà dit (règle 4). L'entretien du poêle (ADR 0308) : le serveur le
   * signale sous son seuil, en heures de fonctionnement ; une info, une alerte quand il est dû.
   * Une entité que Home Assistant ne donne plus — son appareil désactivé ou retiré — n'a plus rien à dire (ADR 0423) : le point
   * montrait son identifiant technique, et une pile qu'on ne peut plus changer. Muette, elle a encore un état, et reste. La fuite
   * d'eau se dit toujours : le risque prime. */
  const signales = (estObjet(c.veilles) && Array.isArray(c.veilles.signales)) ? c.veilles.signales : [];
  signales.forEach(cle => {
    if (typeof cle !== 'string') return;
    const sep = cle.indexOf(':');
    if (sep < 0) return;
    const genre = cle.slice(0, sep), haid = cle.slice(sep + 1);
    if (!haid) return;
    const st = S[haid];
    if (!estObjet(st) && genre !== 'fuite') return;
    const nom = nomDe(haid, st);
    const val = estObjet(st) ? nombre(st.state) : null;
    if (genre === 'bat') {
      // Le serveur signale au seuil réglé ; la couleur suit la charge réelle :
      // une pile à 4 % est une action, pas une information.
      ajouter('pile:' + haid, niveauPile(val) || 'info', tr('Pile faible'), val != null ? nom + ' · ' + chiffre(val, '%') : nom, 'objets', haid);
    } else if (genre === 'co2') {
      if (co2Haids.has(haid) || cles.has('co2:' + haid)) return;
      ajouter('co2:' + haid, 'alerte', tr('CO₂ élevé'), val != null ? nom + ' · ' + chiffre(val, 'ppm') : nom, null, haid);
    } else if (genre === 'fuite') {
      /* La fuite lente de nuit (ADR 0384) : le compteur d'eau a avancé quatre heures de suite, de 01 h à 05 h. Une alerte,
       * qui mène à l'Énergie, où vit le compteur. Rien ne se ferme tout seul : on va voir. */
      ajouter('fuite:' + haid, 'alerte', tr('De l’eau a coulé toute la nuit'), nom, 'energie', haid);
    } else if (genre === 'entretien') {
      const du = val != null && val <= 0;
      ajouter('entretien:' + haid, du ? 'alerte' : 'info',
        val != null && !du ? tr('Entretien du poêle dans {n} h', { n: Math.round(val).toLocaleString(locale()) }) : tr('Entretien du poêle à faire'),
        nomAppareil(haid) || nom, 'objets', haid);
    } else if (genre === 'disjoncteur') {
      // La maison tire presque toute la puissance souscrite depuis quelques minutes (lot D, ADR 0406, C17) : rare, et on y peut quelque chose.
      ajouter('disjoncteur:' + haid, 'alerte', tr('Disjoncteur presque au maximum'), nomAppareil(haid) || nom, 'energie', haid);
    }
  });

  /* 8. La santé de l'installation (`health.js`) : des incidents, pas des
   * symptômes. Seuls comptent une intégration entière qui ne répond plus et
   * une passerelle hors service. Les `residus` (entrées de registre sans
   * définition) sont du bruit ; « appareils hors ligne » et « chute
   * simultanée » ont été retirés le 16/09 à la demande de l'utilisateur —
   * « prend de la place pour rien » : un appareil à piles ou une imprimante
   * qui dort n'est pas une panne, et une pile faible, la veille le dit. */
  // L'appareil d'une entité (06/11, étape 9) : on compte des APPAREILS, et MQTT derrière un pont Zigbee2MQTT se dit Zigbee2MQTT.
  const appareil = typeof c.appareil === 'function' ? c.appareil : () => null;
  // Son nom lisible, donné par l'écran (`pannes.js`) : le module reste pur ; sans lui, l'identifiant.
  const nomIntegration = typeof c.nomIntegration === 'function' ? c.nomIntegration : (p) => p;
  const incidents = (estObjet(c.sante) && Array.isArray(c.sante.incidents)) ? c.sante.incidents : [];
  incidents.forEach((i) => {
    if (!estObjet(i)) return;
    const n = compteIncident(i);
    const scope = i.scope != null ? String(i.scope) : '';
    if (i.kind === 'integration') {
      /* Lisible (06/11, étape 9 ; toujours l'intégration ENTIÈRE, sa décision redite) : « Zigbee2MQTT ne répond plus ·
       * 5 appareils » plutôt que « Intégration muette · mqtt · 12 entités ». */
      const apps = (Array.isArray(i.entities) ? i.entities : []).map(e => appareil(e)).filter(x => estObjet(x) && x.id);
      const nom = nomIntegration(scope, apps.length ? apps[0].pont : null) || scope;
      const nApps = new Set(apps.map(x => x.id)).size;
      ajouter('sante:integration:' + scope, 'alerte', tr('{x} ne répond plus', { x: nom }),
        nApps ? trN(nApps, '{n} appareil', '{n} appareils') : trN(n, '{n} entité', '{n} entités'), 'systeme', null);
    } else if (i.kind === 'passerelle') {
      ajouter('sante:passerelle:' + (i.deviceId || scope), 'alerte', tr('Passerelle hors service'), scope, 'systeme', null);
    }
  });

  /* 9. DEMAIN, JOUR ROUGE (chantier G3, E4 ; ADR 0302). Le contrat à couleurs
   * annonce la veille un jour où le kilowattheure coûte plusieurs fois le
   * prix d'un jour bleu. C'est rare (une vingtaine de jours par hiver) et
   * actionnable : on décale le lave-linge, on baisse le chauffage d'avance.
   * Seulement ROUGE : un jour blanc n'est pas un point d'attention. La couleur
   * du lendemain est celle que la résolution désigne (`tempoDemain`). */
  const td = typeof c.tempoDemain === 'string' ? c.tempoDemain : null;
  if (td && estObjet(S[td]) && jourRouge(S[td].state)) {
    ajouter('tempo:' + td, 'info', tr('Demain : jour rouge'), tr('Décalez ce qui peut attendre'), 'energie', td);
  }

  /* 10. LA VIGILANCE ROUGE (lot 6 du 31/10, ADR 0310) : un danger, rare et actionnable — rentrer le salon de jardin, ne pas
   * prendre la route. La couleur et le phénomène : « Vigilance rouge », « Orages ». L'orange va au rail (`vigilanceRail`), le
   * jaune et le vert ne font pas de point. La source est CELLE du widget : `vigilance`, le capteur de la maison
   * (`capteurVigilance` : Météo-France d'abord, MeteoAlarm sinon) — une alerte ne se dit pas deux fois. Sans ce morceau du
   * contexte, chaque binaire MeteoAlarm est lu, comme avant. */
  const sourcesVig = c.vigilance !== undefined ? [c.vigilance].filter(id => typeof id === 'string' && estObjet(S[id]))
    : ids.filter(id => id.indexOf('binary_sensor.') === 0 && estMeteoAlarm(id, attrs(S[id])));
  sourcesVig.forEach(id => {
    if (ecarte(id, S[id], plateforme, masque)) return;
    const v = lireVigilance(id, S[id]);
    if (!v || v.niveau !== VIGILANCE_POINT) return;
    ajouter('meteo:' + id, 'danger', motVigilance(v.niveau), v.detail || tr('Alerte météo en cours'), 'securite', id);
  });

  /* 11. LA BORNE EN PANNE (chantier du 20/11, F1 ; ADR 0381) : son statut dit `error` ou `faulted` — la voiture ne
   * chargera pas de la nuit. Rare et actionnable. `borneEnPanne` : le capteur de statut de la borne, quand l'écran l'a trouvée en
   * panne (`statutEnPanne`, borne.js) — le module reste pur. */
  const panne = typeof c.borneEnPanne === 'string' && c.borneEnPanne ? c.borneEnPanne : null;
  if (panne) ajouter('borne:' + panne, 'alerte', tr('Borne en défaut'), nomAppareil(panne) || nomDe(panne, S[panne]), 'objets', panne);
  /* PLUSIEURS BORNES (A7, ADR 0385) : « Borne en défaut » vaut pour chacune, au nom de son appareil. `bornesEnPanne` : les capteurs
   * de statut de toutes les bornes en panne (`statutsEnPanne`, borne.js) ; la première, déjà dite, ne se redit pas (clé unique). */
  (Array.isArray(c.bornesEnPanne) ? c.bornesEnPanne : []).forEach(id => {
    if (typeof id === 'string' && id) ajouter('borne:' + id, 'alerte', tr('Borne en défaut'), nomAppareil(id) || nomDe(id, S[id]), 'objets', id);
  });

  /* 12. UNE SERRURE BLOQUÉE (chantier du 20/11, A4 ; ADR 0386) : `jammed`, l'état que Home Assistant donne à un pêne
   * coincé à mi-course — la porte n'est tenue par rien, et seule la carte le disait. Rare et actionnable. Ni un groupe ni une
   * entité masquée, comme les ouvrants. */
  ids.forEach(id => {
    const st = S[id];
    if (id.indexOf('lock.') === 0 && estObjet(st) && st.state === 'jammed' && !ecarte(id, st, plateforme, masque)) ajouter('serrure:' + id, 'alerte', tr('Serrure bloquée'), nomDe(id, st), 'securite', id);
  });

  /* 13. LES APPAREILS COMPOSÉS (A11 et A12, ADR 0386) : la voiture ouverte ou déverrouillée la nuit, un pneu bas, le bac de la
   * litière plein, la fontaine à remplir — `autres`, des points déjà faits par l'écran (`alertesComposes`, composes.js) : le
   * module reste pur, et n'en apprend rien de plus. */
  (Array.isArray(c.autres) ? c.autres : []).forEach(p => { if (estObjet(p) && p.cle) ajouter(p.cle, p.niveau, p.titre, p.sous, p.vue, p.haid); });

  /* Du plus grave au plus doux, puis par titre — puis par sous-titre et clé :
   * un ordre entièrement déterminé, pour que la liste ne saute pas d'un rendu
   * à l'autre quand Home Assistant réordonne ses états. Les textes se rangent
   * dans la langue de l'écran (audit du 03/10 : c'était le français en dur). */
  const rang = (niveau) => { const r = NIVEAUX.indexOf(niveau); return r < 0 ? NIVEAUX.length : r; };
  const cmp = (a, b) => comparerTextes(String(a), String(b));
  out.sort((a, b) => (rang(a.niveau) - rang(b.niveau)) || cmp(a.titre, b.titre) || cmp(a.sous, b.sous) || cmp(a.cle, b.cle));
  return out;
}

/** Un état Tempo dit-il ROUGE ? « Rouge », « red », « TEMPO_ROUGE » — mot par mot, accents et casse ignorés (les mots de tarifs.py). */
export function jourRouge(etat) {
  const mots = String(etat == null ? '' : etat).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/);
  return mots.indexOf('rouge') >= 0 || mots.indexOf('red') >= 0;
}

/** Le niveau d'une pile d'après sa charge, ou null si elle tient. */
export function niveauPile(pct) {
  const n = nombre(pct);
  if (n == null) return null;
  const s = seuilsPile();
  if (n <= s.danger) return 'danger';
  if (n <= s.alerte) return 'alerte';
  return null;
}

/** Le niveau d'un CO₂ : une alerte au seuil — celui de la maison par défaut —, sinon rien. */
export function niveauCo2(ppm, seuil = SEUIL_CO2) {
  const n = nombre(ppm);
  return n != null && n >= seuil ? 'alerte' : null;
}

/** Le point qui bat est réservé au danger : ailleurs, l'œil n'a rien à
 * rattraper. `pulse` est défini dans index.css.
 *
 * Trois battements à l'apparition, puis le point se tient fixe (audit du 10/12, H9, comme le badge des notifications en
 * A11) : il battait sans fin tant que le danger durait, parfois des heures. La couleur et le texte portent l'alerte ;
 * le battement ne sert qu'à attirer l'œil quand elle arrive. `pulse 1.2s` reste écrit tel quel : la veille et
 * « Animations réduites » le reconnaissent à ces mots (index.css). */
const PULSATIONS_DANGER = 'pulse 1.2s var(--o-courbe) 3';
export function animationNiveau(niveau) {
  return niveau === 'danger' ? PULSATIONS_DANGER : 'none';
}

export function niveauMax(points) {
  const liste = Array.isArray(points) ? points : [];
  for (const n of NIVEAUX) if (liste.some(p => estObjet(p) && p.niveau === n)) return n;
  return null;
}

export function resumeAttention(points) {
  const n = (Array.isArray(points) ? points : []).filter(estObjet).length;
  if (n === 0) return tr('Tout va bien');
  return n === 1 ? tr('{n} point à surveiller', { n }) : tr('{n} points à surveiller', { n });
}

/* Les jetons du thème, jamais une couleur en dur : le mode clair et les thèmes
 * d'utilisateur les redéfinissent. Sans niveau, c'est que tout va bien. */
export function couleurNiveau(niveau) {
  if (niveau === 'danger') return { col: 'var(--o-bad)', rgb: 'var(--o-bad-rgb)' };
  if (niveau === 'alerte') return { col: 'var(--o-warn)', rgb: 'var(--o-warn-rgb)' };
  if (niveau === 'info') return { col: 'var(--o-accent)', rgb: 'var(--o-accent-rgb)' };
  return { col: 'var(--o-ok)', rgb: 'var(--o-ok-rgb)' };
}

/** La couleur d'une pile : celle de son niveau ; sinon `calme` (le texte secondaire par défaut) ; sans valeur, le texte effacé.
 *  La seule règle (C32) : la carte Piles, le coin d'un capteur, la rangée Pile des fiches, la plante et les robots. */
export function couleurPile(pct, calme = 'var(--o-text2)') {
  const n = niveauPile(pct);
  if (n) return couleurNiveau(n).col;
  return pct == null ? 'var(--o-text3)' : calme;
}
