/* ── Le temps de jeu d'une console, aujourd'hui (lot G, ADR 0409 ; M22) ────────────────────────────────────────────────────────
 *
 * Une console publie un `media_player` : « en lecture » tant qu'un jeu tourne, « en pause », « veille » ou « éteinte » sinon. La
 * somme des heures passées « en lecture » ou « en pause » depuis minuit se lit dans son historique — le temps que le foyer a passé
 * dessus. Une ligne sous le volume de sa popup le dit : « 1 h 20 de jeu aujourd'hui », ou « Pas de jeu aujourd'hui ».
 *
 * Seules deux intégrations de consoles sont lues, reconnues à leur PLATEFORME (jamais à un nom) : playstation_network et xbox.
 *  - Chez Xbox, le lecteur est aussi « en lecture » sur une application (Netflix, l'accueil) : l'historique est lu AVEC ses
 *    attributs, et un intervalle dont `media_content_type` dit « app » ne compte pas. Sans attribut, il compte.
 *  - Une console « indisponible » ne joue pas : l'intervalle s'arrête, sans compter le silence.
 *  - Sans historique (l'enregistreur exclut l'entité, la lecture échoue), la ligne se TAIT : on ne dit pas « pas de jeu » de ce
 *    qu'on n'a pas vu.
 * Rien ne commande la console : ni allumage, ni accueil, ni bonus. Lue à l'ouverture, relue quand l'état change et toutes les
 * cinq minutes ; le temps de l'intervalle en cours avance avec l'horloge de la popup. */
import { useState, useEffect, useRef } from 'react';
import { tr } from './i18n.js';
import { dureeMinutes } from './format.js';
import { minuitDe } from './journeelue.js';
import { lireHistoriques } from './historiquegroupe.js';

/** Les plateformes dont le lecteur dit qu'un jeu tourne. */
// Écrites en une chaîne : un nom de plateforme n'est pas un dessin cité (la garde `dessins_rares` lit les mots entre guillemets).
export const PLATEFORMES_JEU = 'playstation_network xbox'.split(' ');
const XBOX = PLATEFORMES_JEU[1];
/** Les états d'un lecteur qui comptent comme du jeu : un jeu en cours, ou en pause. */
const ETATS_JEU = ['playing', 'paused'];
/** Chez Xbox, ces types de contenu sont des applications, pas des jeux. */
const TYPES_HORS_JEU = ['app', 'application', 'apps'];

/** Cette plateforme est-elle une console lue ? */
export const estConsole = (plateforme) => PLATEFORMES_JEU.indexOf(plateforme) >= 0;

/** La fin du chemin de l'historique : chez Xbox, les attributs (le type de contenu) et tous les changements ; sinon, le minimal. */
export const suiteHistorique = (plateforme) => (plateforme === XBOX ? '&significant_changes_only=0' : '&minimal_response&no_attributes');

/** La réponse de `history/period` d'un lecteur en points `{ t, s, type }` triés ; illisible ou vide : null (pas d'historique). */
export function pointsJeu(liste) {
  if (!Array.isArray(liste) || !liste.length) return null;
  const pts = liste.map(p => ({ t: Date.parse(p && (p.last_changed || p.last_updated)), s: String(p && p.state),
    type: p && p.attributes && typeof p.attributes.media_content_type === 'string' ? p.attributes.media_content_type.toLowerCase() : null }))
    .filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t);
  return pts.length ? pts : null;
}

/** Les millisecondes de jeu entre `debut` (minuit) et `maintenant` : l'intervalle en cours s'arrête à maintenant. */
export function msDeJeu(points, debut, maintenant) {
  let total = 0;
  (points || []).forEach((p, i) => {
    if (ETATS_JEU.indexOf(p.s) < 0 || (p.type && TYPES_HORS_JEU.indexOf(p.type) >= 0)) return;
    const a = Math.max(debut, p.t);
    const b = Math.min(maintenant, i + 1 < points.length ? points[i + 1].t : maintenant);
    if (b > a) total += b - a;
  });
  return total;
}

/** La phrase : « 1 h 20 de jeu aujourd'hui », « Pas de jeu aujourd'hui ». Un jeu de moins d'une minute compte pour une minute. */
export function phraseJeu(ms) {
  if (!(ms > 0)) return tr('Pas de jeu aujourd’hui');
  return tr('{d} de jeu aujourd’hui', { d: dureeMinutes(Math.max(1, Math.round(ms / 60000))) });
}

/**
 * Le temps de jeu de la console `id` : `{ ms, texte }`, ou null — pas une console, pas (encore) d'historique. `relire` : ce qui,
 * en changeant, relit (l'état du lecteur).
 */
export function useTempsDeJeu(hass, id, plateforme, relire = null) {
  const actif = estConsole(plateforme);
  const [pts, setPts] = useState(null);
  const [tic, setTic] = useState(0);
  const h = useRef(hass);
  h.current = hass;
  const connecte = !!(hass && typeof hass.callApi === 'function');
  const jour = minuitDe(Date.now());
  useEffect(() => {
    if (!actif) return undefined;
    const iv = setInterval(() => setTic(x => x + 1), 5 * 60000);
    return () => clearInterval(iv);
  }, [actif]);
  useEffect(() => {
    if (!actif || !connecte || !id) { setPts(null); return undefined; }
    let vivant = true;
    lireHistoriques(h.current, new Date(jour).toISOString(), [id], suiteHistorique(plateforme))
      .then((r) => { if (vivant) setPts(pointsJeu(r ? r[id] : null)); }, () => { if (vivant) setPts(null); });
    return () => { vivant = false; };
  }, [actif, connecte, id, plateforme, jour, relire, tic]);
  if (!actif || !pts) return null;
  const ms = msDeJeu(pts, jour, Date.now());
  return { ms, texte: phraseJeu(ms) };
}
