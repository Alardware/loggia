/* LA JOURNÉE D'UNE CARTE (25/12, ADR 0421) : ce que dessine la bande du bas — quand un radiateur a chauffé, quand le chat est
 * passé —, et UNE lecture de l'historique pour toute la page.
 *
 * LES CRÉNEAUX se calculent à sec : des périodes « en marche » ou des passages, puis leur place en pourcentage de la journée, de
 * minuit à minuit. Rien à montrer rend `null`, et la carte reste vide : pas d'activité, moins d'une minute, ou un appareil allumé
 * toute la journée — une bande pleine n'apprendrait rien.
 *
 * LA LECTURE. Une carte par lecture, c'était trente requêtes à l'ouverture d'Objets : un navigateur en mène six à la fois, et la
 * tablette attendait. Les cartes s'inscrivent donc ici ; quand plus aucune n'arrive, la liste part en une seule demande
 * (`lireHistoriques`). Ce qui change ensuite vient des états déjà reçus — aucune relecture à chaque bascule. On relit à minuit, au
 * retour d'une absence de plus de cinq minutes, et quand un changement a été manqué. Chargé avec le pied des cartes, hors du
 * démarrage. Sans JSX.
 */
import { useEffect, useReducer, useRef } from 'react';
import { minuitDe } from './journeelue.js';
import { lireHistoriques, EN_VOL_MAX_MS } from './historiquegroupe.js';
import { dureeMinutes, heureCourte } from './format.js';
import { tr } from './i18n.js';

const MINUTE = 60000;
/** Au-delà de cette part de la journée écoulée, la bande serait pleine : elle se tait. */
export const PLEINE = .95;
/** Un créneau se voit toujours : cette part de la journée au moins, une vingtaine de minutes. */
export const CRENEAU_MIN = 1.5;

/** Minuit suivant : le calendrier, pas « 24 h » — une journée de changement d'heure en compte 23 ou 25. */
export function finDuJour(debut) {
  const d = new Date(debut);
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** Les périodes où `actif(etat)` est vrai, `[[de, à]]` en ms, bornées au jour. `points` : `[{ t, s }]` dans l'ordre du temps. */
export function periodes(points, { debut, maintenant, actif = (s) => s === 'on' }) {
  const out = [];
  (points || []).forEach((p, i) => {
    if (!actif(p.s)) return;
    const de = Math.max(debut, p.t), a = Math.min(maintenant, i + 1 < points.length ? points[i + 1].t : maintenant);
    if (a < de) return;
    const d = out[out.length - 1];
    if (d && d[1] >= de) d[1] = Math.max(d[1], a); else out.push([de, a]);
  });
  return out;
}

/** Les passages d'un COMPTEUR : chaque hausse en est un, à son heure. Le premier point est l'état de minuit ; une baisse, sa
 *  remise à zéro ; un capteur muet ne compte pas. */
export function passages(points, { debut }) {
  const out = [];
  let avant = null;
  (points || []).forEach(p => {
    const n = parseFloat(p.s);
    if (!Number.isFinite(n)) return;
    if (avant != null && n > avant && p.t > debut) out.push([p.t, p.t]);
    avant = n;
  });
  return out;
}

/**
 * La bande : `{ la, creneaux: [{ x, l }], texte }` en pourcentage de la journée, ou `null` quand elle n'apprendrait rien.
 * `dit` : 'duree' (« 4 h 05 », le total) ou 'heure' (« à 16:10 », la dernière fois).
 */
export function bandeDuJour(liste, { debut, maintenant, dit = 'duree' }) {
  if (!liste || !liste.length) return null;
  const jour = finDuJour(debut) - debut, ecoule = maintenant - debut;
  const total = liste.reduce((s, [de, a]) => s + a - de, 0);
  if (ecoule <= 0 || total >= PLEINE * ecoule || (dit === 'duree' && total < MINUTE)) return null;
  const pc = (ms) => ms / jour * 100;
  const la = pc(ecoule);
  const creneaux = [];
  liste.forEach(([de, a]) => {
    const l = Math.max(CRENEAU_MIN, pc(a - de));
    // Un passage à l'instant tient encore avant « maintenant » : rien ne se dessine dans l'avenir.
    const x = Math.max(0, Math.min(pc(de - debut), la - l));
    const d = creneaux[creneaux.length - 1];
    if (d && x <= d.x + d.l) d.l = Math.max(d.l, x + l - d.x); else creneaux.push({ x, l });
  });
  const [, fin] = liste[liste.length - 1];
  const texte = dit === 'duree' ? dureeMinutes(total / MINUTE)
    : fin >= maintenant && total > 0 ? tr('maintenant') : tr('à {h}', { h: heureCourte(fin) });
  return { la, creneaux, texte };
}

/* ── Une lecture pour toutes les cartes ── */

/** Une page close, un écran endormi : passé ce trou, des changements ont pu manquer. */
export const TROU_MS = 5 * MINUTE;
const CALME_MS = 350;      // plus aucune carte n'arrive depuis…
const CALME_MAX_MS = 2000; // … ou la première attend depuis
const PAR_LECTURE = 60;    // l'adresse d'une demande a une longueur : au-delà, une seconde demande

const SUIVI = new Map();   // id → { jour, points, temoin, vu }
const FILE = new Map();    // la lecture (`callApi`) → { h, ids } : la maison fictive des aperçus a la sienne, elle ne répond pas pour la vraie
const ABONNES = new Set();
let attente = null, depuis = 0, battement = null;

const prevenir = () => ABONNES.forEach(f => f());
const lirePoints = (l) => (l || []).map(p => ({ t: Date.parse(p.last_changed || p.last_updated), s: String(p.state) })).filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);

function partir() {
  attente = null;
  const files = [...FILE.values()], jour = minuitDe(Date.now());
  FILE.clear();
  depuis = 0;
  for (const { h, ids } of files) lireFile(h, [...ids], jour);
}

function lireFile(h, ids, jour) {
  for (let i = 0; i < ids.length; i += PAR_LECTURE) {
    const lot = ids.slice(i, i + PAR_LECTURE);
    lireHistoriques(h, new Date(jour).toISOString(), lot).then((r) => {
      // Une lecture refusée ne se redemande pas en boucle : la suivante attend, comme après une absence.
      lot.forEach(id => { const e = SUIVI.get(id); SUIVI.set(id, { jour, points: lirePoints(r[id]), temoin: e ? e.temoin : NaN, vu: Date.now(), enVol: false }); });
      prevenir();
    });
  }
}

/** Ce que la carte sait maintenant de `id` : son changement noté — vrai quand la bande est à redessiner —, ou la lecture demandée. */
export function suivreEntite(h, id, st, maintenant = Date.now()) {
  if (!h || typeof h.callApi !== 'function' || !id || !st) return false;
  const jour = minuitDe(maintenant), change = Date.parse(st.last_changed || ''), etat = String(st.state);
  const e = SUIVI.get(id);
  // Une demande est en route ; restée sans réponse, elle ne retient plus les suivantes.
  if (e && e.enVol && maintenant - e.vu < EN_VOL_MAX_MS) return false;
  let relire = !e || e.enVol || e.jour !== jour || maintenant - e.vu > TROU_MS, note = false;
  if (!relire) {
    e.vu = maintenant;
    const dernier = e.points[e.points.length - 1];
    if (dernier && etat !== dernier.s) { if (change >= dernier.t) { e.points = [...e.points, { t: change, s: etat }]; note = true; } }
    // Le même état, mais il a changé depuis la lecture : un aller-retour nous a échappé.
    else if (dernier && change > e.temoin + 1000) relire = true;
    if (Number.isFinite(change)) e.temoin = change;
  }
  if (!relire) return note;
  SUIVI.set(id, { jour, points: e && e.jour === jour ? e.points : [], temoin: change, vu: maintenant, enVol: true });
  const file = FILE.get(h.callApi) || { ids: new Set() };
  file.h = h;
  file.ids.add(id);
  FILE.set(h.callApi, file);
  if (!depuis) depuis = maintenant;
  if (attente) clearTimeout(attente);
  attente = setTimeout(partir, Math.max(0, Math.min(CALME_MS, depuis + CALME_MAX_MS - maintenant)));
  return false;
}

/** Ce qui est lu de `id` aujourd'hui, ou null. */
export function pointsDuJour(id, jour) {
  const e = SUIVI.get(id);
  return e && e.jour === jour && e.points.length ? e.points : null;
}

/** Pour les tests : tout s'oublie. */
export function oublierJournees() {
  SUIVI.clear(); FILE.clear();
  if (attente) clearTimeout(attente);
  attente = null; depuis = 0;
}

function abonner(f) {
  ABONNES.add(f);
  // Un seul battement pour toutes les cartes : « maintenant » avance, la durée aussi. Une page cachée ne redessine rien.
  if (!battement) battement = setInterval(() => { if (typeof document === 'undefined' || !document.hidden) prevenir(); }, MINUTE);
  return () => {
    ABONNES.delete(f);
    if (!ABONNES.size && battement) { clearInterval(battement); battement = null; }
  };
}

/** La journée des entités d'une carte (`hass` est vivant : la carte redessine quand elles changent) : `{ debut, maintenant, points: { id: [{ t, s }] | null } }`. */
export function useJourneeCarte(hass, ids) {
  const [tic, redessiner] = useReducer(n => n + 1, 0);
  const hRef = useRef(hass);
  hRef.current = hass;
  const S = (hass && hass.states) || {};
  const connecte = !!(hass && typeof hass.callApi === 'function');
  const cle = ids.join(',');
  const change = ids.map(id => (S[id] ? S[id].state + '@' + S[id].last_changed : '')).join('|');
  useEffect(() => abonner(redessiner), []);
  useEffect(() => {
    const h = hRef.current;
    if (!connecte) return;
    const notes = cle.split(',').filter(id => id && suivreEntite(h, id, h.states && h.states[id]));
    if (notes.length) redessiner();
  }, [tic, cle, change, connecte]);
  const maintenant = Date.now(), debut = minuitDe(maintenant);
  return { debut, maintenant, points: Object.fromEntries(ids.map(id => [id, pointsDuJour(id, debut)])) };
}
