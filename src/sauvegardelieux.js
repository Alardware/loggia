/* ── La dernière sauvegarde, emplacement par emplacement (chantier du 20/11, P10 ; ADR 0383 ; lot H, ADR 0410, S2) ──
 *
 * Pur, chargé avec la vue Système. Le cas silencieux : la sauvegarde « réussit » sur la machine, mais sa copie chez Nabu Casa n'est
 * pas partie. Home Assistant le garde pour chaque sauvegarde (`backup/info`, réservé aux administrateurs, lu dans sa source) :
 * `agents` les emplacements où elle est, `failed_agent_ids` ceux où la copie a échoué, `failed_addons` / `failed_folders` ce qui
 * manque dedans. Les noms viennent de `backup/agents/info` ; la machine et Nabu Casa ont le leur.
 *
 * Le lot H y ajoute deux lectures de la MÊME réponse, sans autre appel :
 *  - `agent_errors` : un emplacement qui ne répond plus MAINTENANT (le nuage injoignable, le partage réseau absent). Sa forme n'a
 *    pas été vérifiée sur une installation : un objet « emplacement → message » ; une liste d'identifiants est lue aussi ; tout
 *    le reste est ignoré — un champ qui manque ne dit rien ;
 *  - la frise des trente derniers jours : une case par jour, réussie, en échec, ou sans sauvegarde.
 */
import { tr } from './i18n.js';

const NOMS = { 'hassio.local': () => tr('Cette machine'), 'backup.local': () => tr('Cette machine'), 'cloud.cloud': () => 'Nabu Casa' };

function nomLieu(id, agents) {
  if (NOMS[id]) return NOMS[id]();
  const a = (Array.isArray(agents) ? agents : []).find(x => x && x.agent_id === id);
  return (a && a.name) || String(id).split('.').pop();
}

/** Les emplacements que Home Assistant dit injoignables en ce moment : `['cloud.cloud', …]` ; [] quand le champ manque ou est illisible. */
export function emplacementsInjoignables(info) {
  const e = info && info.agent_errors;
  if (Array.isArray(e)) return e.map(x => (x && typeof x === 'object' ? x.agent_id : x)).filter(x => typeof x === 'string' && x);
  if (e && typeof e === 'object') return Object.keys(e).filter(Boolean);
  return [];
}

/** `{ t, lieux: [{ id, nom, ok, injoignable? }], manques, echec }` pour la sauvegarde la plus récente ; null sans rien à dire.
 *  Un emplacement injoignable est dit « ne répond pas », même si la dernière copie y est arrivée : on ne sait plus la relire. */
export function lieuxSauvegarde(info, agents = []) {
  const liste = info && Array.isArray(info.backups) ? info.backups.filter(b => b && Number.isFinite(Date.parse(b.date))) : [];
  const muets = emplacementsInjoignables(info);
  if (!liste.length && !muets.length) return null;
  const b = liste.length ? liste.reduce((x, y) => (Date.parse(y.date) > Date.parse(x.date) ? y : x)) : null;
  const ok = b ? Object.keys(b.agents && typeof b.agents === 'object' ? b.agents : {}) : [];
  const ko = b ? (Array.isArray(b.failed_agent_ids) ? b.failed_agent_ids : []).filter(id => ok.indexOf(id) < 0) : [];
  const lieux = [...ok.map(id => ({ id, ok: true })), ...ko.map(id => ({ id, ok: false }))]
    .map(l => (muets.indexOf(l.id) >= 0 ? { ...l, ok: false, injoignable: true } : l));
  muets.forEach(id => { if (!lieux.some(l => l.id === id)) lieux.push({ id, ok: false, injoignable: true }); });
  const nommes = lieux.map(l => ({ ...l, nom: nomLieu(l.id, agents) }));
  const manques = b ? (Array.isArray(b.failed_addons) ? b.failed_addons.length : 0) + (Array.isArray(b.failed_folders) ? b.failed_folders.length : 0) : 0;
  return { t: b ? Date.parse(b.date) : null, lieux: nommes, manques, echec: ko.length > 0 || manques > 0 || muets.length > 0 };
}

/** Faut-il le dire ? Seulement quand il y a plusieurs emplacements, ou un échec : une seule copie réussie ne dit rien de plus. */
export const aDireLieux = (l) => !!l && (l.echec || l.lieux.length > 1);

const debutDeJour = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const instantDe = (v) => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };

/** Une sauvegarde est-elle complète ? Aucun emplacement, dossier ni module n'y manque. */
const complete = (b) => !(Array.isArray(b.failed_agent_ids) && b.failed_agent_ids.length) && !(Array.isArray(b.failed_addons) && b.failed_addons.length)
  && !(Array.isArray(b.failed_folders) && b.failed_folders.length);

/**
 * La frise des `jours` derniers jours (30), du plus ancien à aujourd'hui : `{ cases: [{ t, etat }], reussies, echecs, sans }` — `etat` :
 * 'ok' (une sauvegarde complète ce jour-là), 'echec' (une sauvegarde incomplète, ou une tentative automatique qui n'a pas abouti et
 * rien de complet ce jour-là), 'rien'. Null quand `backup/info` est illisible (compte ordinaire, composant absent) ou quand tous les
 * jours sont vides : une frise toute grise ne dit rien de plus que « Aucune sauvegarde » déjà dit ailleurs.
 */
export function frise30Jours(info, maintenant, jours = 30) {
  if (!info || !Array.isArray(info.backups)) return null;
  // Les jours se comptent au calendrier, pas en tranches de 24 h : le changement d'heure n'en saute ni n'en double aucun.
  const jourN = (i) => { const d = new Date(maintenant); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (jours - 1 - i)).getTime(); };
  const debut = jourN(0);
  const aujourdhui = jourN(jours - 1);
  const parJour = new Map();
  const note = (t, etat) => {
    const j = debutDeJour(t);
    if (j < debut || j > aujourdhui) return;
    const avant = parJour.get(j);
    if (etat === 'ok' || !avant) parJour.set(j, etat);
  };
  info.backups.forEach(b => {
    const t = b && instantDe(b.date);
    if (t != null) note(t, complete(b) ? 'ok' : 'echec');
  });
  // Une tentative automatique plus récente que la dernière réussie, au repos : elle a échoué (les entités de la vue le disent déjà).
  const tentee = instantDe(info.last_attempted_automatic_backup);
  const reussie = instantDe(info.last_completed_automatic_backup);
  const auRepos = info.state == null || info.state === 'idle';
  if (tentee != null && auRepos && (reussie == null || tentee > reussie)) note(tentee, 'echec');
  const cases = [];
  for (let i = 0; i < jours; i++) { const t = jourN(i); cases.push({ t, etat: parJour.get(t) || 'rien' }); }
  const reussies = cases.filter(c => c.etat === 'ok').length;
  const echecs = cases.filter(c => c.etat === 'echec').length;
  if (!reussies && !echecs) return null;
  return { cases, reussies, echecs, sans: jours - reussies - echecs };
}
