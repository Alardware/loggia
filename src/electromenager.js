/* ── L'électroménager connecté : sa découverte et ce que sa carte dit (lot G, ADR 0409 ; M1, première étape) ─────────────────
 *
 * Un lave-linge, un lave-vaisselle, un sèche-linge, un four d'une des intégrations d'électroménager — Home Connect, Miele,
 * SmartThings, LG ThinQ, Whirlpool, Matter, hOn — est un APPAREIL composé : sa carte et sa popup (un appareil = sa carte + sa
 * popup), reconnus sans réglage, en LECTURE SEULE. Rien ne se commande ici : ni départ, ni pause, ni arrêt — chaque intégration
 * les publie à sa façon, et aucune n'a été vérifiée dans une vraie installation.
 *
 * LA RECONNAISSANCE, jamais au nom ni à l'identifiant : la PLATEFORME de l'appareil, ET un capteur qui dit où en est le programme —
 * une liste de valeurs qui contient un mot de « en marche » et un mot de « terminé » ou de « pause » (`etat`). Le type de l'appareil
 * n'est pas deviné : un lave-linge et un four se disent « Électroménager », leur nom de l'appareil et leurs icônes restent ceux
 * que la maison leur donne. Les autres rôles se trient par classe (une porte, une heure, une durée, une puissance) ou par clé de
 * traduction (une phase, un programme, un avancement) ; un rôle absent ne dessine rien (règle 46 : ce que l'appareil publie).
 *
 * L'ÉTAT COMMUN : chaque intégration écrit « en marche » à sa façon (`run`, `in_use`, `running`) ; neuf états communs les replient —
 * prêt, départ différé, en marche, pause, action requise, terminé, erreur, interrompu, éteint. Une valeur inconnue est écrite telle
 * que l'appareil la publie, lisiblement ; rien ne la devine.
 *
 * Pur : ni React ni Home Assistant. Les tests le rejouent à sec. */
import { tr, locale } from './i18n.js';
import { dureeMinutes, heureCourte } from './format.js';
import { PLATEFORMES_ELECTRO } from './composesboot.js';
import { typeDePrise, TYPES_PRISE } from './prises.js';

const MUETS = ['unavailable', 'unknown'];
const domaine = (id) => String(id).split('.')[0];
const attrs = (S, id) => (S && S[id] && S[id].attributes) || {};
const lisible = (S, id) => !!id && !!S && !!S[id] && S[id].state != null && MUETS.indexOf(String(S[id].state)) < 0;
const etatDe = (S, id) => (lisible(S, id) ? String(S[id].state) : null);
/** Une valeur d'état sans casse, accents ni séparateurs : « In use », « in_use » et « inuse » sont le même mot. */
const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

/* Les neuf états communs, par les mots que les intégrations publient (leurs listes de valeurs, en anglais). */
const GROUPES = {
  marche: ['run', 'running', 'inuse', 'autocleaning', 'operation'],
  pause: ['pause', 'paused'],
  differe: ['delayedstart', 'waitingtostart', 'reserved'],
  action: ['actionrequired', 'rinsehold', 'service'],
  termine: ['finished', 'programended', 'end', 'ended', 'completed', 'complete', 'done'],
  erreur: ['error', 'failure', 'fault'],
  abandon: ['aborting', 'aborted', 'programinterrupted', 'interrupted', 'canceled', 'cancelled'],
  eteint: ['off', 'poweroff'],
  pret: ['inactive', 'ready', 'idle', 'on', 'initial', 'programmed', 'stopped', 'standby'],
};
const dans = (groupe, valeur) => GROUPES[groupe].indexOf(norm(valeur)) >= 0;

/** Une liste de valeurs est-elle celle d'un état de programme ? Un mot de « en marche », et un de « terminé » ou de « pause ». */
export function estListeEtat(options) {
  if (!Array.isArray(options)) return false;
  return options.some(o => dans('marche', o)) && options.some(o => dans('termine', o) || dans('pause', o));
}

/** L'état commun d'une valeur publiée, ou null quand aucun mot ne la reconnaît. */
export function etatCommun(valeur) {
  if (valeur == null) return null;
  return Object.keys(GROUPES).find(g => dans(g, valeur)) || null;
}

/** Une valeur de liste, lisiblement : la traduction de Home Assistant quand l'écran la donne, sinon « In use » pour `in_use`. */
export function lisibleEnum(S, id, hass = null) {
  const st = S && S[id];
  if (!st || st.state == null) return null;
  if (hass && typeof hass.formatEntityState === 'function') {
    try { const t = hass.formatEntityState(st); if (t && t !== st.state) return t; } catch { /* repli */ }
  }
  const brut = String(st.state).replace(/[_-]+/g, ' ').trim();
  return brut ? brut.charAt(0).toLocaleUpperCase(locale()) + brut.slice(1) : null;
}

/* Les domaines qu'un appareil d'électroménager ne porte pas : un robot, un climatiseur, un ballon d'eau chaude, une caméra, un lecteur. */
const PAS_UN_ELECTRO = ['vacuum', 'lawn_mower', 'climate', 'water_heater', 'camera', 'media_player', 'cover'];
const RE_ALERTE = /(empty|full|low|poor|descal)/;

/** Les rôles d'un appareil d'électroménager sur les entités `ids`, ou null si ce n'en est pas un. */
export function electromenagerDe(ids, S, m) {
  const plateforme = PLATEFORMES_ELECTRO.find(p => ids.some(id => m(id).platform === p));
  if (!plateforme || ids.some(id => PAS_UN_ELECTRO.indexOf(domaine(id)) >= 0)) return null;
  const tk = (id) => String(m(id).translationKey || '');
  const cls = (id) => attrs(S, id).device_class || m(id).deviceClass || '';
  const capteurs = ids.filter(id => domaine(id) === 'sensor');
  // L'état : de préférence celui qui n'est pas de diagnostic.
  const etat = capteurs.filter(id => estListeEtat(attrs(S, id).options)).sort((x, y) => (m(x).category ? 1 : 0) - (m(y).category ? 1 : 0))[0] || null;
  if (!etat) return null;
  const listes = capteurs.filter(id => id !== etat && Array.isArray(attrs(S, id).options));
  const phase = listes.find(id => /phase|step|stage/.test(tk(id))) || null;
  const programmes = listes.filter(id => id !== phase && /program/.test(tk(id)));
  const pourcents = capteurs.filter(id => attrs(S, id).unit_of_measurement === '%' && cls(id) !== 'battery' && !m(id).category);
  const horodatages = capteurs.filter(id => cls(id) === 'timestamp');
  return {
    genre: 'electromenager', plateforme, etat,
    porte: ids.find(id => domaine(id) === 'binary_sensor' && cls(id) === 'door') || null,
    // L'heure de la fin : un horodatage que sa clé dit « fin », « terminé », « restant » — jamais celui d'un départ.
    fin: horodatages.find(id => /finish|end|complet|remain|estimat/.test(tk(id))) || null,
    restant: capteurs.find(id => cls(id) === 'duration' && /remain|left/.test(tk(id))) || null,
    avancement: pourcents.find(id => /progress/.test(tk(id))) || (pourcents.length === 1 ? pourcents[0] : null),
    programme: programmes.find(id => /active|current/.test(tk(id))) || programmes[0] || null,
    phase,
    puissance: capteurs.find(id => cls(id) === 'power' && !m(id).category) || null,
    alertes: ids.filter(id => domaine(id) === 'binary_sensor' && cls(id) !== 'door' && (cls(id) === 'problem' || RE_ALERTE.test(tk(id)))),
  };
}

/** L'état commun de l'appareil maintenant : null quand il ne répond plus ou quand la valeur n'est pas connue. */
export const etatDeElectro = (c, S) => etatCommun(etatDe(S, c && c.etat));
/** Un état brut de l'historique dit-il « en marche » ? */
export const enMarche = (brut) => etatCommun(brut) === 'marche';

/* « washer » se cache dans « dishwasher » : le mot entier, bordé d'un `_` ou d'un point. */
const RE_LINGE = /(^|[^a-z])(washer|dryer|laundry)([^a-z]|$)/;

/** Ce qu'un appareil publie de lui-même : ses entités d'état et de programme, et les valeurs qu'elles peuvent prendre. */
const motsPublies = (c, S) => [c && c.etat, c && c.programme].filter(Boolean).flatMap(id => [id, ...(attrs(S, id).options || [])]).join(' ').toLowerCase();

/** Un lave-linge ou un sèche-linge, celui que son objet dessine (ADR 0421) : ce que disent les programmes de l'appareil, sinon son
 *  nom, dans les sept langues (`typeDePrise`). Un lave-vaisselle, un four : non. */
export function estLinge(c, S, nom) {
  return RE_LINGE.test(motsPublies(c, S)) || ['ll', 'sl'].indexOf(typeDePrise(nom || '', null, c && c.etat)) >= 0;
}

/* Ce que `typeDePrise` ne nomme pas : la cuisson. Les mots des programmes (« cooking_oven_program… ») et ceux d'un nom, à plat. */
const CUISSON = [
  ['microwave', /\b(microwave|micro ?ondes?|mikrowelle|magnetron|microonde|microondas|mikrofalowka|mikrofala)\b/],
  ['oven', /\b(oven|four|backofen|ofen|forno|horno|piekarnik)\b/],
  ['hood', /\b(hood|hotte|dunstabzug|dunstabzugshaube|afzuigkap|cappa|campana|okap)\b/],
  ['cooktop', /\b(hob|cooktop|plaques?|kochfeld|kookplaat|piano cottura|placa|plyta)\b/],
];
const APPAREILS = ['lv', 'sl', 'll', 'frigo', 'cafe'];
/** Le dessin d'un appareil (ADR 0424) : son nom d'abord — c'est le foyer qui l'a écrit —, puis ce que disent ses programmes ; `soap`,
 *  l'icône de la famille, quand rien ne le nomme. Le lave-linge et le sèche-linge portaient le même flacon. */
export function iconeElectro(c, S, nom) {
  for (const texte of [nom, motsPublies(c, S)]) {
    const type = typeDePrise(texte);
    if (APPAREILS.indexOf(type) >= 0) return TYPES_PRISE[type].ico;
    const plat = String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
    const cuisson = CUISSON.find(([, mots]) => mots.test(plat));
    if (cuisson) return cuisson[0];
  }
  return 'soap';
}

/** L'appareil fait-il quelque chose — un programme en cours ? */
export const electroActif = (c, S) => etatDeElectro(c, S) === 'marche';

/** Les alertes d'appareil levées : un binaire allumé (le sel, le rinçage, un réservoir vide). */
const alertesLevees = (c, S) => (c && c.alertes ? c.alertes.filter(id => etatDe(S, id) === 'on') : []);

/** Le nom d'une alerte sans celui de son appareil devant (« Lave-vaisselle Sel presque vide » → « Sel presque vide »). */
export function nomSansAppareil(S, id, appareil) {
  const n = String(attrs(S, id).friendly_name || String(id).split('.').slice(1).join('.'));
  return appareil && n.indexOf(appareil + ' ') === 0 ? n.slice(appareil.length + 1) : n;
}

/**
 * Les points d'attention d'un appareil d'électroménager, rares et actionnables : une alerte levée (« Sel presque vide »), ou
 * l'erreur de l'appareil. Rien pour un programme qui tourne, qui finit ou qui attend.
 */
export function alertesElectro(c, S, nom) {
  const dire = (cle, niveau, titre, haid) => ({ cle: 'electromenager:' + cle + ':' + c.appareil, niveau, titre, sous: nom, vue: 'objets', haid });
  if (etatDeElectro(c, S) === 'erreur') return [dire('erreur', 'alerte', tr('{nom} en erreur', { nom }), c.etat)];
  const levees = alertesLevees(c, S);
  return levees.length ? [dire('alerte', 'info', nomSansAppareil(S, levees[0], nom), levees[0])] : [];
}

/* ─── Ce que la carte et la popup disent ─── */
const GRIS = ['var(--o-s1)', 'var(--o-text1)'];
const ETEINT = ['var(--o-s1)', 'var(--o-text3)'];
const VIOLET = ['rgba(var(--o-purple-rgb),.16)', 'var(--o-purple)'];
const AMBRE = ['rgba(var(--o-warn-rgb),.18)', 'var(--o-warn)'];
const VERT = ['rgba(var(--o-ok-rgb),.16)', 'var(--o-ok)'];
const ROUGE = ['rgba(var(--o-bad-rgb),.14)', 'var(--o-bad)'];
const NEUTRE = 'var(--o-text2)';
const TONS = {
  marche: [VIOLET, 'var(--o-purple)'], pause: [AMBRE, 'var(--o-warn)'], differe: [AMBRE, 'var(--o-warn)'], action: [AMBRE, 'var(--o-warn)'],
  termine: [VERT, 'var(--o-ok)'], erreur: [ROUGE, 'var(--o-bad)'], abandon: [ROUGE, 'var(--o-bad)'],
};

/** Le temps qui reste, en millisecondes : l'heure de la fin d'abord, sinon la durée restante publiée (secondes, minutes ou heures). */
export function resteMs(c, S, maintenant = Date.now()) {
  const fin = c.fin ? Date.parse(etatDe(S, c.fin) || '') : NaN;
  if (Number.isFinite(fin)) return Math.max(0, fin - maintenant);
  const n = Number(etatDe(S, c.restant));
  if (!c.restant || !Number.isFinite(n) || etatDe(S, c.restant) == null) return null;
  const unite = attrs(S, c.restant).unit_of_measurement;
  return Math.max(0, n * (unite === 'h' ? 3600000 : unite === 'min' ? 60000 : 1000));
}

const enMinutes = (ms) => Math.max(1, Math.round(ms / 60000));

/**
 * « Terminé il y a 25 min, porte pas rouverte » : lu dans l'HISTORIQUE (jamais `last_changed` seul, qui repart de zéro à chaque
 * redémarrage de Home Assistant). `pointsEtat`, `pointsPorte` : `[{ t, s }]` triés, `debut` le début de la fenêtre lue. L'appareil
 * a fini il y a `maintenant − depuis` ; la porte n'a pas bougé depuis sa fin (une minute de grâce) et elle est fermée. Sans lecture
 * de l'un ou de l'autre : rien, jamais de rappel au hasard.
 */
export function rappelPorte(pointsEtat, pointsPorte, debut) {
  if (!Array.isArray(pointsEtat) || !pointsEtat.length || !Array.isArray(pointsPorte) || !pointsPorte.length) return null;
  const dernier = pointsEtat[pointsEtat.length - 1];
  if (etatCommun(dernier.s) !== 'termine') return null;
  // Le début de la dernière période « terminé ».
  let i = pointsEtat.length - 1;
  while (i > 0 && etatCommun(pointsEtat[i - 1].s) === 'termine') i -= 1;
  const fin = pointsEtat[i].t;
  const porte = pointsPorte[pointsPorte.length - 1];
  if (porte.s !== 'off') return null;
  let j = pointsPorte.length - 1;
  while (j > 0 && pointsPorte[j - 1].s === 'off') j -= 1;
  if (pointsPorte[j].t > fin + 60000) return null;
  return { depuis: fin, avant: fin <= debut };
}

/**
 * Ce que disent la carte et la popup. `rappel` : le résultat de `rappelPorte` (ou null) ; `hass` sert à traduire les valeurs de
 * listes comme Home Assistant les écrit.
 */
export function vueElectro({ c, S, nom = null, hass = null, rappel = null, maintenant = Date.now() }) {
  const brut = etatDe(S, c.etat);
  const mort = brut == null;
  const etat = etatCommun(brut);
  const appareil = nom || c.nom || tr('Électroménager');
  const ton = etat && TONS[etat] ? TONS[etat] : null;
  const phase = c.phase ? lisibleEnum(S, c.phase, hass) : null;
  const actif = etat === 'marche' || etat === 'pause' || etat === 'differe';
  const reste = actif ? resteMs(c, S, maintenant) : null;
  const finMs = actif && c.fin ? Date.parse(etatDe(S, c.fin) || '') : NaN;
  let texte;
  if (mort) texte = tr('Indisponible');
  else if (etat === 'marche') texte = phase || tr('En marche');
  else if (etat === 'pause') texte = tr('En pause');
  else if (etat === 'differe') texte = tr('Départ différé');
  else if (etat === 'action') texte = tr('Action requise');
  else if (etat === 'termine') texte = tr('Terminé');
  else if (etat === 'erreur') texte = tr('Erreur');
  else if (etat === 'abandon') texte = tr('Interrompu');
  else if (etat === 'eteint') texte = tr('Éteint');
  else if (etat === 'pret') texte = tr('Prêt');
  else texte = lisibleEnum(S, c.etat, hass) || '—';
  const encre = mort ? 'var(--o-bad)' : ton ? ton[1] : NEUTRE;
  const avancementBrut = Number(etatDe(S, c.avancement));
  const avancement = c.avancement && etatDe(S, c.avancement) != null && Number.isFinite(avancementBrut) && actif ? Math.max(0, Math.min(100, avancementBrut)) : null;
  const watts = Number(etatDe(S, c.puissance));
  const puissance = etat === 'marche' && c.puissance && etatDe(S, c.puissance) != null && Number.isFinite(watts) && watts > 0
    ? { v: watts, u: attrs(S, c.puissance).unit_of_measurement || 'W' } : null;
  const porteEtat = etatDe(S, c.porte);
  return {
    genre: 'electromenager', nom: appareil, icone: iconeElectro(c, S, appareil), mort, etat, brut,
    plaque: mort ? ETEINT : ton ? ton[0] : etat === 'eteint' ? ETEINT : GRIS,
    phrase: { texte, encre },
    // La ligne de la fin : « Fin à 16:40 · reste 1 h 12 ».
    fin: Number.isFinite(finMs) ? tr('Fin à {h}', { h: heureCourte(finMs) }) : null,
    reste: reste != null ? dureeMinutes(enMinutes(reste)) : null,
    // Le chiffre de la carte : ce qui reste, tant que le programme n'est pas fini.
    chiffre: reste != null && etat !== 'differe' ? { v: dureeMinutes(enMinutes(reste)), u: '', nom: tr('Reste'), couleur: ton ? ton[1] : 'var(--o-text)' } : null,
    avancement, puissance,
    programme: c.programme && lisible(S, c.programme) ? lisibleEnum(S, c.programme, hass) : null,
    phase: c.phase && lisible(S, c.phase) ? lisibleEnum(S, c.phase, hass) : null,
    porte: porteEtat == null ? null : porteEtat === 'on' ? { ouverte: true, texte: tr('Porte ouverte') } : { ouverte: false, texte: tr('Porte fermée') },
    rappel: rappel && etat === 'termine' && porteEtat === 'off'
      ? { ton: 'warn', texte: rappel.avant
        ? tr('Terminé depuis plus de {d}, porte pas rouverte', { d: dureeMinutes(enMinutes(Math.max(0, maintenant - rappel.depuis))) })
        : tr('Terminé il y a {d}, porte pas rouverte', { d: dureeMinutes(enMinutes(Math.max(0, maintenant - rappel.depuis))) }) }
      : null,
    alertes: alertesLevees(c, S).map(id => ({ id, nom: nomSansAppareil(S, id, appareil) })),
    ancre: c.etat,
  };
}
