/* ── Sous l'image d'une caméra : ses positions mémorisées et sa dernière heure (lot G, ADR 0409 ; M17 et M18) ──────────────
 *
 * Deux lectures que la popup d'une caméra pose sous son image, sans rien régler :
 *
 *  - LES POSITIONS MÉMORISÉES (M17). Une caméra motorisée qui sait en retenir publie un `select` dont les options sont leurs
 *    NOMS. Reconnu à sa clé de traduction (`preset` pour l'intégration locale des Tapo, `ptz_preset` pour Reolink), sur l'appareil
 *    de la caméra — jamais à un nom. Son état reste « inconnu » en permanence : la caméra n'a pas de « position courante », et
 *    seul « indisponible » l'écarte. Sans option, rien. Un appui = `select.select_option`, le service de Home Assistant : aucun
 *    appel propre à une intégration.
 *  - LA DERNIÈRE HEURE (M18). Douze tranches de cinq minutes, une barre à trois niveaux : calme, mouvement ou bruit, pleurs ou
 *    personne — le plus parlant gagne, comme `GENRES_DETECTION` (evenement.js). Elle se lit dans l'historique de la dernière heure
 *    des détecteurs de la caméra ; le journal, lui, ne donne que le dernier déclenchement. Sans détecteur, ou sans historique
 *    (l'enregistreur les exclut), rien.
 *
 * Pur : ni React ni Home Assistant. Le dessin et la lecture de l'historique sont dans `camsous.jsx`, chargé à la demande. */
import { tr } from './i18n.js';
import { domaineDe } from './outils.js';
import { siblingsOf, pickSibling } from './discovery.js';
import { camDetections } from './resolve.js';
import { ACTIFS_DETECTION, GENRES_DETECTION, libelleDetection, depuis } from './evenement.js';

/* ── Les positions mémorisées ── */

/** Les clés de traduction du `select` des positions : une par intégration qui les publie. */
const CLES_POSITIONS = ['preset', 'ptz_preset'];

/** Les positions mémorisées de la caméra `camId` : `{ id, options, actuelle }`, ou null — sans `select` de positions, indisponible,
 *  ou sans option. `actuelle` : l'option que l'état nomme, null quand il reste « inconnu » (le cas ordinaire). */
export function positionsDe(index, S, camId) {
  if (!S || !camId || !index || !index.entityMeta) return null;
  const id = siblingsOf(index, camId).find((e) => {
    const m = index.entityMeta.get(e);
    return domaineDe(e) === 'select' && !!m && !m.disabled && CLES_POSITIONS.indexOf(m.translationKey) >= 0;
  });
  const st = id ? S[id] : null;
  if (!st || st.state === 'unavailable') return null;
  const a = st.attributes || {};
  const options = Array.isArray(a.options) ? a.options.filter(o => typeof o === 'string' && o !== '') : [];
  return options.length ? { id, options, actuelle: options.indexOf(st.state) >= 0 ? st.state : null } : null;
}

/* ── La dernière heure ── */

/** Les clés de traduction d'un détecteur de pleurs (la classe `sound` est celle de tous les bruits : aboiement, vitre brisée). */
const CLES_PLEURS = ['baby_cry'];
/** Le niveau d'un genre : 3 = le plus parlant (pleurs, personne, sonnette), 2 = mouvement ou bruit, 1 = calme. */
const NIVEAU_HEURE = { pleurs: 3, person: 3, sonnette: 3, vehicle: 2, animal: 2, colis: 2, motion: 2, son: 2 };
/** Les genres lus, du plus parlant au plus commun (ceux de la caméra de l'écran, plus les pleurs et le bruit). */
const GENRES_HEURE = ['pleurs'].concat(GENRES_DETECTION.filter(g => g !== 'motion'), ['son', 'motion']);
export const TRANCHES = 12;
const PAS_MS = 5 * 60000;
export const FENETRE_HEURE = TRANCHES * PAS_MS;

/** Les détecteurs d'une caméra : `[{ genre, id }]`, dans l'ordre des genres. `resolu` : la caméra telle que la résolution l'a
 *  gardée (le choix de l'utilisateur prime) ; `S` : les états — un détecteur qui n'existe pas n'en est pas un. */
export function detecteursHeure(index, S, camId, resolu = null) {
  if (!camId || !index || !index.entityMeta) return [];
  const etats = S || {};
  const vus = camDetections(index, etats, camId);
  vus.pleurs = pickSibling(index, etats, camId, { domain: 'binary_sensor', cles: CLES_PLEURS });
  // Un bruit, jamais les pleurs : ils ont leur genre, et la classe `sound` est aussi celle de l'aboiement ou d'une vitre brisée.
  vus.son = pickSibling(index, etats, camId, { domain: 'binary_sensor', deviceClass: 'sound', sauf: CLES_PLEURS });
  const out = [];
  GENRES_HEURE.forEach((genre) => {
    const id = (resolu && typeof resolu[genre] === 'string' && resolu[genre]) || vus[genre];
    if (id && etats[id] && !out.some(d => d.id === id)) out.push({ genre, id });
  });
  return out;
}

/** La réponse de `history/period` d'un détecteur en points `{ t, s }` triés ; une liste illisible vaut null (pas d'historique). */
export function pointsDe(liste) {
  if (!Array.isArray(liste)) return null;
  const pts = liste.map(p => ({ t: Date.parse(p && (p.last_changed || p.last_updated)), s: String(p && p.state) })).filter(p => Number.isFinite(p.t));
  return pts.sort((a, b) => a.t - b.t);
}

/** Les plages où un détecteur est actif entre `debut` et `fin` : `[{ a, b, enCours }]`, bornées à la fenêtre. Le premier point est
 *  l'état au DÉBUT de la lecture : actif, la plage commence au début de la fenêtre. */
function plagesActives(points, debut, fin) {
  const out = [];
  const pts = points || [];
  pts.forEach((p, i) => {
    if (ACTIFS_DETECTION.indexOf(p.s) < 0) return;
    const suivant = i + 1 < pts.length ? pts[i + 1].t : null;
    const a = Math.max(debut, p.t), b = Math.min(fin, suivant == null ? fin : suivant);
    if (b > a || (b === a && suivant == null)) out.push({ a, b, enCours: suivant == null });
  });
  return out;
}

/** Les douze tranches de la dernière heure, de la plus ancienne à maintenant : `[1 | 2 | 3]`. `historiques` : `{ id: points }`. */
export function tranchesHeure(historiques, detecteurs, maintenant) {
  const debut = maintenant - FENETRE_HEURE;
  const niveaux = new Array(TRANCHES).fill(1);
  (detecteurs || []).forEach(({ genre, id }) => {
    const n = NIVEAU_HEURE[genre] || 2;
    plagesActives(historiques ? historiques[id] : null, debut, maintenant).forEach((pl) => {
      for (let k = 0; k < TRANCHES; k += 1) {
        const s = debut + k * PAS_MS, e = s + PAS_MS;
        if (pl.a < e && pl.b > s && n > niveaux[k]) niveaux[k] = n;
      }
    });
  });
  return niveaux;
}

/** Y a-t-il de quoi dire quelque chose ? Au moins un détecteur dont l'historique a pu se lire (même vide de changement). */
const historiqueLu = (historiques, detecteurs) => (detecteurs || []).some(d => historiques && Array.isArray(historiques[d.id]) && historiques[d.id].length > 0);

/** La dernière fois qu'un détecteur était actif dans l'heure : `{ quand, enCours, genre }`, ou null. Le plus récent, tous genres
 *  confondus ; à égalité, le plus parlant. */
function derniere(historiques, detecteurs, maintenant, genres = null) {
  const debut = maintenant - FENETRE_HEURE;
  let meilleur = null;
  (detecteurs || []).filter(d => !genres || genres.indexOf(d.genre) >= 0).forEach(({ genre, id }) => {
    const l = plagesActives(historiques ? historiques[id] : null, debut, maintenant);
    const pl = l.length ? l[l.length - 1] : null;
    if (!pl) return;
    const quand = pl.enCours ? maintenant : pl.b;
    if (!meilleur || quand > meilleur.quand || (quand === meilleur.quand && (NIVEAU_HEURE[genre] || 0) > (NIVEAU_HEURE[meilleur.genre] || 0))) meilleur = { quand, enCours: pl.enCours, genre };
  });
  return meilleur;
}

/**
 * La phrase sous la barre. Avec un détecteur de PLEURS : « Pleurs en cours », « Dernier pleur · il y a 12 min », ou « Aucun pleur dans
 * l’heure » ; sans, le dernier événement de la caméra — « Mouvement · il y a 3 min » — ou « Rien dans l’heure ». La date d'un pleur
 * est celle de sa FIN (la dernière fois qu'on l'a entendu), pas de son début : un pleur de dix minutes qui vient de cesser n'est pas
 * « d'il y a douze minutes ». Null sans détecteur, ou sans historique lu.
 */
export function phraseHeure(historiques, detecteurs, maintenant = Date.now()) {
  if (!detecteurs || !detecteurs.length || !historiqueLu(historiques, detecteurs)) return null;
  // Les pleurs ne se disent que si leur détecteur a un historique : sans lui, on ne sait pas qu'il n'y en a pas eu.
  if (detecteurs.some(d => d.genre === 'pleurs' && historiques[d.id] && historiques[d.id].length)) {
    const p = derniere(historiques, detecteurs, maintenant, ['pleurs']);
    if (!p) return tr('Aucun pleur dans l’heure');
    return p.enCours ? tr('Pleurs en cours') : tr('Dernier pleur · {d}', { d: depuis(p.quand, maintenant) });
  }
  const d = derniere(historiques, detecteurs, maintenant);
  if (!d) return tr('Rien dans l’heure');
  const mot = d.genre === 'son' ? tr('Bruit') : libelleDetection(d.genre, d.enCours);
  return d.enCours ? mot : mot + ' · ' + depuis(d.quand, maintenant);
}
