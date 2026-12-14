/* ── Les prochains passages, un par bac (ADR 0401, C11) ─────────────────────
 *
 * Le bandeau de la collecte ne parle que de la veille et du jour même, et reste muet le reste du temps : il décide, pas
 * nous. Quand il parle, un appui ouvre la liste des PROCHAINS passages de chaque famille de bac, sur quatorze jours — « Verre :
 * dans 12 jours » —, ce que le bandeau, qui ne dit que la tournée suivante, ne montre pas.
 *
 * Chargé avec cette liste, pas au démarrage. Pur, sans React.
 *
 * Trois formes de « Waste Collection Schedule » se lisent, et seulement pour cette plateforme (les autres capteurs passent par
 * `lireCollecte`, la lecture de toujours) : un attribut PAR TYPE (« Papier : in 3 days »), une liste `upcoming`
 * (`[{ date, types }]`), et l'état lui-même (« Papier, Verre in 3 days »). Un type et un jour qui reviennent par deux voies
 * ne comptent qu'une fois. Aucune reconnaissance par le nom ici : la source est déjà choisie. */
import { dateDe, lireCollecte, familleCollecte } from './collecte.js';

export const FENETRE_PASSAGES = 14;

const minuit = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ecart = (a, b) => Math.round((minuit(a).getTime() - minuit(b).getTime()) / 864e5);

/* Les attributs qui ne sont pas un type de bac. */
const PAS_UN_TYPE = new Set(['friendly_name', 'icon', 'attribution', 'device_class', 'unit_of_measurement', 'state_class',
  'supported_features', 'entity_picture', 'last_update', 'next_date', 'days', 'daysTo', 'days_to', 'date', 'upcoming', 'types', 'type',
  'waste_type', 'jours_restants', 'est_aujourd_hui', 'est_demain', 'date_formatee', 'decale_samedi', 'restore']);

/** Un nombre de jours lu dans un mot : « in 3 days », « tomorrow », « 2026-12-30 », ou `null`. */
function joursDuMot(v, now) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (!s) return null;
  const d = dateDe(s);
  if (d) return ecart(d, now);
  if (/^(today|aujourd|heute|vandaag|oggi|hoy|dzisiaj|dzi[sś])/.test(s)) return 0;
  if (/^(tomorrow|demain|morgen|domani|ma[nñ]ana|jutro)/.test(s)) return 1;
  const m = s.match(/^(?:in|dans|en|over|tra|za)?\s*(\d{1,3})\s*(?:day|jour|tag|dag|giorn|d[ií]a|dni|dzie[nń])/);
  return m ? Number(m[1]) : null;
}

const noms = (v) => (Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,;]/) : []))
  .map(x => String(x).trim()).filter(Boolean);

/** Ce qu'un capteur « Waste Collection Schedule » dit : `[{ nom, jours }]`. */
export function lireWcs(etat, now = new Date()) {
  const at = (etat && etat.attributes) || {};
  const sortie = [];
  // 1. Un attribut par type.
  for (const k of Object.keys(at)) {
    if (PAS_UN_TYPE.has(k)) continue;
    const j = joursDuMot(at[k], now);
    if (j !== null) sortie.push({ nom: k, jours: j });
  }
  // 2. Une liste `upcoming`.
  if (Array.isArray(at.upcoming)) {
    for (const it of at.upcoming) {
      if (!it || typeof it !== 'object') continue;
      const d = dateDe(it.date);
      const j = d ? ecart(d, now) : joursDuMot(it.days, now);
      if (j === null) continue;
      const liste = noms(it.types !== undefined ? it.types : (it.type !== undefined ? it.type : (it.waste_type !== undefined ? it.waste_type : (it.name !== undefined ? it.name : it.summary))));
      liste.forEach(nom => sortie.push({ nom, jours: j }));
    }
  }
  // 3. L'état : « Papier, Verre in 3 days ».
  const m = String((etat && etat.state) || '').match(/^(.+?)\s+(?:in|dans|en|over|tra|za)\s+(\d{1,3})\s/i);
  if (m) noms(m[1]).forEach(nom => sortie.push({ nom, jours: Number(m[2]) }));
  return sortie;
}

/**
 * Le prochain passage de chaque famille de bac : `[{ cle, rgb, nom, jours, date }]`, du plus proche au plus lointain.
 * `source` : `{ calendrier, capteurs }` (`sourceCollecte`) ; `wcs` : les identifiants de capteurs de la plateforme Waste
 * Collection Schedule.
 */
export function passagesParBac({ calendrier = null, capteurs = [], evenements = [], etats = {}, wcs = null } = {}, maintenant = new Date(), fenetre = FENETRE_PASSAGES) {
  const now = maintenant instanceof Date ? maintenant : new Date(maintenant);
  const brut = [];   // { nom, jours }
  if (calendrier) {
    for (const e of evenements || []) {
      if (!e || e._cal !== calendrier) continue;
      const s = e.start;
      const d = dateDe(s && (s.date || s.dateTime)) || dateDe(s);
      const nom = String(e.summary || '').trim();
      if (d && nom) brut.push({ nom, jours: ecart(d, now) });
    }
  } else {
    for (const id of capteurs || []) {
      const st = (etats || {})[id];
      if (!st) continue;
      const lus = wcs && wcs.has(id) ? lireWcs(st, now) : [];
      if (lus.length) { brut.push(...lus); continue; }
      const lu = lireCollecte(st, now);
      if (!lu) continue;
      const nom = lu.types.length ? lu.types : [String((st.attributes || {}).friendly_name || '').trim()].filter(Boolean);
      nom.forEach(n => brut.push({ nom: n, jours: lu.jours }));
    }
  }
  const vus = [];
  brut.forEach(x => { if (vus.indexOf(x.nom) < 0) vus.push(x.nom); });
  const parFamille = new Map();
  for (const x of brut.filter(y => y.jours >= 0 && y.jours < fenetre).sort((a, b) => a.jours - b.jours)) {
    const f = familleCollecte(x.nom, vus.indexOf(x.nom));
    if (parFamille.has(f.cle)) continue;
    const date = minuit(now); date.setDate(date.getDate() + x.jours);
    parFamille.set(f.cle, { cle: f.cle, rgb: f.rgb, nom: x.nom, jours: x.jours, date });
  }
  return [...parFamille.values()];
}
