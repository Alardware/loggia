/* ── Un onduleur qui prend le relais : la ligne « Coupure de courant » du rail (lot B, ADR 0402, M5) ───────────────────────────
 *
 * La même lecture, mot pour mot, que `custom_components/loggia/onduleur.py` (qui juge la notification du téléphone) :
 * `tests/fixtures/onduleur_parite.json` est lu par les deux. Un onduleur ne se reconnaît pas à son nom — la PLATEFORME de
 * ses entités (NUT, apcupsd) le dit —, puis la CLASSE de chacune : la charge est une `battery`, l'autonomie une `duration`,
 * l'état un texte dont le VOCABULAIRE est celui du protocole. Un état qu'aucun de ces mots ne reconnaît ne dit rien.
 *
 * Aucune commande : la ligne dit, elle ne pilote pas. Chargé à la demande avec `systemecalc.js` (administrateur seulement) :
 * ce fichier ne pèse rien au démarrage. */
import { tr } from './i18n.js';

const PLATEFORMES_ONDULEUR = ['nut', 'apcupsd'];

const MOTS_SECTEUR = ['ol', 'online', 'boost', 'trim', 'chrg', 'charging'];
const MOTS_BATTERIE = ['ob', 'onbatt', 'dischrg', 'discharging'];
const MOTS_BAS = ['lb', 'lowbatt'];
// Une classe qui n'est pas un état de texte : une charge, une tension, une durée ne sont jamais « OL ».
const CLASSES_NON_TEXTE = ['battery', 'duration', 'voltage', 'current', 'power', 'energy', 'frequency', 'temperature',
  'apparent_power', 'power_factor', 'timestamp', 'date'];
// Une durée qui n'est pas « combien de temps l'onduleur tient » : le seuil, un minuteur, un délai.
const CLES_PAS_AUTONOMIE = ['low', 'timer', 'delay', 'shutdown', 'start', 'transfer', 'interval', 'period'];
// [multiplicateur, diviseur] : 1 800 s font 30 min EXACTEMENT — un facteur 1/60 en faisait 29,999…, donc 29.
const MINUTES_PAR_UNITE = { s: [1, 60], sec: [1, 60], min: [1, 1], mn: [1, 1], h: [60, 1], d: [1440, 1] };

/** Ce que dit l'état d'un capteur de texte d'onduleur : 'bas', 'batterie' (sur batterie), 'secteur', ou null. */
export function statutOnduleur(etat) {
  if (etat == null || typeof etat === 'boolean') return null;
  const mots = String(etat).toLowerCase().match(/[a-z0-9]+/g) || [];
  if (!mots.length) return null;
  const a = (liste) => liste.some(m => mots.indexOf(m) >= 0);
  if (a(MOTS_BAS) || (mots.indexOf('low') >= 0 && mots.indexOf('battery') >= 0)) return 'bas';
  if (a(MOTS_BATTERIE) || (mots.indexOf('on') >= 0 && mots.indexOf('battery') >= 0)) return 'batterie';
  if (a(MOTS_SECTEUR)) return 'secteur';
  return null;
}

/** Le plus grave de plusieurs lectures du MÊME onduleur : 'bas', puis 'batterie', puis 'secteur' ; null si aucune ne dit rien. */
export function pireStatut(statuts) {
  const vus = (statuts || []).filter(Boolean);
  return ['bas', 'batterie', 'secteur'].find(g => vus.indexOf(g) >= 0) || null;
}

/** L'autonomie annoncée, en minutes entières, dans l'unité de l'entité ; null si l'unité est inconnue (on ne devine pas). */
export function autonomieMinutes(valeur, unite) {
  if (valeur == null || typeof valeur === 'boolean' || String(valeur).trim() === '') return null;
  const v = Number(String(valeur));
  const f = MINUTES_PAR_UNITE[String(unite == null ? '' : unite).trim().toLowerCase()];
  return f == null || !Number.isFinite(v) || v < 0 ? null : Math.trunc(v * f[0] / f[1]);
}

const nombreOuNull = (v) => { const n = Number(String(v)); return String(v).trim() === '' || !Number.isFinite(n) ? null : n; };

/** Les onduleurs de la maison, un par appareil : [{ appareil, statut, charge, autonomie, nom }]. `statut` : la lecture la plus grave,
 * null quand rien ne parle ; `charge` en %, `autonomie` en minutes, null quand l'onduleur ne les publie pas. */
export function onduleursDe(S, index) {
  const meta = index && index.entityMeta;
  if (!meta || typeof meta.forEach !== 'function' || !S) return [];
  const groupes = new Map();
  meta.forEach((m, id) => {
    if (!m || m.disabled || !m.deviceId || PLATEFORMES_ONDULEUR.indexOf(m.platform) < 0 || id.indexOf('sensor.') !== 0) return;
    const e = S[id];
    const attrs = (e && e.attributes) || {};
    const classe = attrs.device_class || m.deviceClass || null;
    const g = groupes.get(m.deviceId) || { appareil: m.deviceId, statuts: [], charges: [], durees: [], nom: null };
    groupes.set(m.deviceId, g);
    if (classe === 'battery') { if (e) g.charges.push(e); return; }
    if (classe === 'duration') {
      const cle = String(m.translationKey || '').toLowerCase();
      if (e && !CLES_PAS_AUTONOMIE.some(mot => cle.indexOf(mot) >= 0)) g.durees.push(e);
      return;
    }
    if (CLASSES_NON_TEXTE.indexOf(classe) >= 0 || (e && nombreOuNull(e.state) != null)) return;
    g.statuts.push({ id, e });
  });
  const sortie = [];
  groupes.forEach(g => {
    if (!g.statuts.length) return;
    const statut = pireStatut(g.statuts.map(x => (x.e ? statutOnduleur(x.e.state) : null)));
    const charge = g.charges.length ? nombreOuNull(g.charges[0].state) : null;
    // Deux durées possibles : on n'en choisit aucune au hasard.
    const d = g.durees.length === 1 ? g.durees[0] : null;
    const autonomie = d ? autonomieMinutes(d.state, (d.attributes || {}).unit_of_measurement) : null;
    const premier = g.statuts[0];
    sortie.push({ appareil: g.appareil, statut, charge, autonomie, nom: (premier.e && (premier.e.attributes || {}).friendly_name) || premier.id });
  });
  return sortie.sort((a, b) => (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0));
}

/** Les lignes du rail de l'Accueil : une par onduleur passé sur batterie, les props de `LigneMoment` — [{ cle, icone, rgb, nom, sous }]. */
export function lignesCoupure(S, index) {
  return onduleursDe(S, index)
    .filter(o => o.statut === 'batterie' || o.statut === 'bas')
    .map(o => ({
      cle: 'admin:coupure:' + o.appareil, icone: 'bolt', rgb: o.statut === 'bas' ? 'var(--o-bad-rgb)' : 'var(--o-warn2-rgb)',
      nom: o.autonomie != null ? tr('Coupure de courant : l’onduleur tient encore {n} min', { n: o.autonomie }) : tr('Coupure de courant : l’onduleur a pris le relais'),
      sous: o.nom,
    }));
}
