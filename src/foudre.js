/* ── La foudre qui approche (lot E, ADR 0407, M19) ──────────────────────────────────────────────────────────────────────────
 *
 * « Foudre à 12 km, il y a 4 min », dans le bloc Vigilance de la fiche météo ; et, pour la phrase « faut-il aérer ? » de la fiche
 * d'une pièce (C12), une foudre RÉCENTE — moins de 30 minutes — est une raison de ne pas ouvrir.
 *
 * La source : l'intégration Blitzortung, reconnue à sa PLATEFORME (`blitzortung`) et à la clé de traduction de ses capteurs — le
 * compteur d'impacts (`lightning_counter`) et la distance du dernier (`lightning_distance`) —, deux capteurs visibles du même
 * appareil, le lieu suivi. Jamais par leur nom. Sans eux : rien.
 *
 * L'instant du dernier impact ne se lit PAS dans `last_changed` : après un redémarrage de Home Assistant, il vaut l'heure du
 * redémarrage (ADR 0031), et la fiche inventerait une foudre qui n'a pas eu lieu. Il se lit quand le compteur MONTE : dans son
 * historique des deux dernières heures (une lecture, à l'ouverture de la fiche), puis sous nos yeux, tant que la fiche est
 * ouverte. Un compteur qui n'a pas monté laisse l'heure se taire ; un compteur à zéro, muet, ou une distance illisible : rien.
 *
 * Chargé à la demande, avec les fiches qui le lisent ; les fonctions sont pures, seul `useDernierImpact` touche Home Assistant.
 */
import { useState, useEffect, useRef } from 'react';
import { tr } from './i18n.js';
import { nombre } from './format.js';
import { lireJournee } from './journeelue.js';
import { depuis } from './evenement.js';

const PLATEFORME_FOUDRE = 'blitzortung';
const ROLES_FOUDRE = { lightning_counter: 'compteur', lightning_distance: 'distance' };
// Une foudre plus vieille ne compte plus pour aérer (C12).
export const FOUDRE_RECENTE = 30 * 60000;
// L'historique lu du compteur, à l'ouverture.
const FENETRE_FOUDRE = 2 * 3600000;

/** Les capteurs de la foudre : `{ compteur, distance }`, deux capteurs visibles d'un même appareil, reconnus à leur plateforme et à
 *  leur clé ; le premier appareil qui a les deux. null sinon. `meta(id)` : ce que l'index sait d'une entité. */
export function capteursFoudre(S, meta) {
  if (typeof meta !== 'function') return null;
  const parAppareil = new Map();
  Object.keys(S || {}).filter(id => id.indexOf('sensor.') === 0).sort().forEach(id => {
    const m = meta(id);
    const role = m && m.platform === PLATEFORME_FOUDRE && !m.hidden && !m.disabled ? ROLES_FOUDRE[m.translationKey] : null;
    if (!role) return;
    const k = m.deviceId || '';
    const a = parAppareil.get(k) || {};
    if (!a[role]) a[role] = id;
    parAppareil.set(k, a);
  });
  const k = [...parAppareil.keys()].sort().find(x => parAppareil.get(x).compteur && parAppareil.get(x).distance);
  return k == null ? null : parAppareil.get(k);
}

/** L'instant du dernier impact dans l'historique du compteur (`[{ t, s }]`, dans l'ordre du temps) : la dernière fois qu'il a MONTÉ
 *  depuis une valeur lue. Son premier point, un retour après « indisponible » ou une remise à zéro ne sont pas des impacts. */
export function dernierImpact(points) {
  let avant = null, t = null;
  (points || []).forEach(p => {
    const v = p && p.s !== '' && p.s != null ? Number(p.s) : NaN;
    if (!Number.isFinite(v)) return;
    if (avant != null && v > avant) t = p.t;
    avant = v;
  });
  return t;
}

/** La foudre du moment : `{ distance, unite, impact }` — la distance du dernier impact, arrondie, dans l'unité du capteur (km sans
 *  unité), et l'instant de l'impact quand on le connaît (null sinon) ; null quand le compteur est à zéro, muet, ou la distance
 *  illisible. */
export function foudreProche(S, capteurs, impact = null, maintenant = Date.now()) {
  if (!capteurs) return null;
  const c = S && S[capteurs.compteur], d = S && S[capteurs.distance];
  const n = c ? Number(c.state) : NaN;
  const km = d && String(d.state).trim() !== '' ? Number(d.state) : NaN;
  if (!(n > 0) || !Number.isFinite(km)) return null;
  const unite = (d.attributes && d.attributes.unit_of_measurement) || 'km';
  return { distance: Math.round(km), unite, impact: impact != null && impact <= maintenant + 60000 ? impact : null };
}

/** « Foudre à 12 km, il y a 4 min », ou « Foudre à 12 km » sans instant connu. */
export function texteFoudre(f, maintenant = Date.now()) {
  if (!f) return null;
  const d = nombre(f.distance, 0) + ' ' + f.unite;
  return f.impact != null ? tr('Foudre à {d}, {quand}', { d, quand: depuis(f.impact, maintenant) }) : tr('Foudre à {d}', { d });
}

/** Une foudre de moins de 30 minutes, à l'instant connu (C12). */
export const foudreRecente = (f, maintenant = Date.now()) => !!(f && f.impact != null && maintenant - f.impact <= FOUDRE_RECENTE);

/** L'instant du dernier impact (ms) : lu dans l'historique du compteur des deux dernières heures, à l'ouverture ; puis chaque montée
 *  du compteur vue pendant que la fiche est ouverte. null tant que rien n'a monté. */
export function useDernierImpact(hass, id) {
  const [impact, setImpact] = useState(null);
  const h = useRef(hass);
  useEffect(() => { h.current = hass; });
  const etat = id && hass && hass.states && hass.states[id] ? hass.states[id].state : null;
  const vu = useRef(null);
  useEffect(() => {
    const x = h.current;
    if (!id || !x || typeof x.callApi !== 'function') return undefined;
    let vivant = true;
    const debut = new Date(Date.now() - FENETRE_FOUDRE).toISOString();
    Promise.resolve().then(() => x.callApi('GET', 'history/period/' + debut + '?filter_entity_id=' + encodeURIComponent(id) + '&minimal_response&no_attributes'))
      .then(r => { const t = dernierImpact(lireJournee(r)[id]); if (vivant && t != null) setImpact(p => (p == null || t > p ? t : p)); }, () => {});
    return () => { vivant = false; };
  }, [id]);
  useEffect(() => {
    const v = etat == null || etat === '' ? NaN : Number(etat);
    if (!Number.isFinite(v)) return;
    if (vu.current != null && v > vu.current) {
      const st = h.current && h.current.states ? h.current.states[id] : null;
      const t = Date.parse((st && st.last_changed) || '');
      const quand = Number.isFinite(t) ? t : Date.now();
      setImpact(p => (p == null || quand > p ? quand : p));
    }
    vu.current = v;
  }, [etat, id]);
  return impact;
}
