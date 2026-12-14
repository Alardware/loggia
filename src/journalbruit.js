/* ── Le journal, regroupé par intégration (lot H, ADR 0410, S6) ──
 *
 * Pur, chargé avec la vue Système. Le journal d'erreurs de Home Assistant (`system_log/list`) est une liste de messages
 * DÉDOUBLONNÉS : chacun porte son `count`. Une intégration qui bavarde — trente fois la même erreur — y tient une ligne parmi
 * dix autres, et son vrai poids ne se lit nulle part.
 *
 * Ici on regroupe les erreurs des dernières vingt-quatre heures par intégration, on les additionne, et l'on sépare :
 *  - les FRÉQUENTES (dix fois ou plus) : une ligne chacune, avec leur message le plus courant ;
 *  - les occasionnelles : une seule ligne grise, « n erreurs occasionnelles ».
 * Une alerte d'avertissement (WARNING) n'entre pas : le journal les montre déjà, ce n'est pas du bruit à regarder.
 *
 * Ce que Home Assistant garde en mémoire, et rien de plus : `count` court depuis la première occurrence, pas depuis hier ; le total
 * est donc un MAJORANT de la journée. Le seuil (dix) n'est pas réglable : il est assez bas pour voir une intégration qui boucle,
 * assez haut pour ne pas montrer une erreur qui passe. */
import { comparerTextes } from './i18n.js';
import { origineJournal } from './systemecalc.js';

export const SEUIL_FREQUENT = 10;
const JOUR_MS = 24 * 3600 * 1000;
const NIVEAUX_ERREUR = { ERROR: 1, CRITICAL: 1, FATAL: 1 };

const premiereLigne = (e) => {
  const m = Array.isArray(e.message) ? e.message[0] : e.message;
  return String(m == null ? '' : m).split('\n')[0].slice(0, 140);
};

/** L'identité d'un message : son enregistreur et le début de sa première ligne (l'heure et les nombres changent, pas le début). */
const cleMessage = (e) => String(e && e.name || '') + '|' + premiereLigne(e).slice(0, 80);

/**
 * `{ frequentes: [{ cle, origine, compte, message, cles }], occasionnelles: n, total }`.
 * `erreurs` : la réponse de `system_log/list` ; `ignores` : les clés `origine` que l'administrateur a écartées.
 * L'`origine` est la clé de l'intégration (`mqtt`, `google_assistant`), jamais un nom d'appareil.
 */
export function integrationsBruyantes({ erreurs, maintenant, ignores = [] } = {}) {
  const sortie = { frequentes: [], occasionnelles: 0, total: 0 };
  if (!Array.isArray(erreurs)) return sortie;
  const seuil = maintenant - JOUR_MS;
  const ecartees = new Set(Array.isArray(ignores) ? ignores : []);
  const groupes = new Map();
  erreurs.forEach(e => {
    if (!e || !NIVEAUX_ERREUR[String(e.level || '').toUpperCase()]) return;
    const t = Number(e.timestamp) * 1000;
    if (isNaN(t) || t < seuil) return;
    const origine = origineJournal(e.name);
    if (!origine || ecartees.has(origine)) return;
    const n = Number(e.count) > 0 ? Number(e.count) : 1;
    const g = groupes.get(origine) || { cle: origine, origine, compte: 0, message: '', pic: 0, cles: new Set() };
    g.compte += n;
    g.cles.add(cleMessage(e));
    if (n > g.pic) { g.pic = n; g.message = premiereLigne(e); }
    groupes.set(origine, g);
  });
  const tous = [...groupes.values()];
  sortie.total = tous.reduce((a, g) => a + g.compte, 0);
  sortie.frequentes = tous.filter(g => g.compte >= SEUIL_FREQUENT)
    .sort((a, b) => b.compte - a.compte || comparerTextes(a.origine, b.origine))
    .map(g => ({ cle: g.cle, origine: g.origine, compte: g.compte, message: g.message, cles: [...g.cles] }));
  sortie.occasionnelles = tous.filter(g => g.compte < SEUIL_FREQUENT).reduce((a, g) => a + g.compte, 0);
  return sortie;
}

/** Les entrées de configuration d'une intégration : `config_entries/get` → `{ domaine: [entry_id] }` (désactivées et en échec de chargement comprises : on veut pouvoir les relancer). */
export function entreesParDomaine(liste) {
  const out = {};
  (Array.isArray(liste) ? liste : []).forEach(e => {
    if (!e || typeof e.domain !== 'string' || typeof e.entry_id !== 'string') return;
    if (e.disabled_by) return;
    (out[e.domain] = out[e.domain] || []).push(e.entry_id);
  });
  return out;
}

/** Une clé ajoutée à la liste des intégrations écartées, sans doublon. */
export const ecarter = (ignores, origine) => {
  const l = Array.isArray(ignores) ? ignores.filter(x => typeof x === 'string') : [];
  return l.indexOf(origine) >= 0 ? l : [...l, origine];
};
