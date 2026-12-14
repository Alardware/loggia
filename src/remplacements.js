/* Le carnet des remplacements (lot J, ADR 0412, K18) : « filtre remplacé le 14 déc. ».
 *
 * Ce que l'écran en fait : une ligne sous la pièce (« Remplacé le … ») et la liste des derniers remplacements, dans l'onglet
 * Entretien. Le carnet vit au SERVEUR (`loggia/remplacements/*`, trois cents lignes) : toutes les tablettes de la maison lisent le
 * même. Il ne commande rien : le bouton de remise à zéro d'un appareil, quand il en a un, part de l'écran, après un geste.
 *
 * Une ligne : `{ t, piece, nom, remise }` — `t` en secondes, `remise` vrai quand le compteur de l'appareil a été remis à zéro
 * depuis Loggia, faux quand on l'a seulement DIT (l'appareil n'a pas de bouton : le compteur se remet dans son application). */
import { useState, useEffect, useRef, useCallback } from 'react';
import { locale } from './i18n.js';

const WS_ETAT = 'loggia/remplacements/etat';
const WS_NOTER = 'loggia/remplacements/noter';
/* Le serveur refuse un nom de plus de 60 caractères, et plus de 40 pièces par demande. */
const NOM_MAX = 60;
const PIECES_MAX = 40;

/** La ligne la plus récente de chaque pièce : `{ piece: ligne }`. Les lignes arrivent de la plus récente à la plus ancienne. */
export function derniersRemplacements(lignes) {
  const out = {};
  (Array.isArray(lignes) ? lignes : []).forEach((l) => { if (l && !out[l.piece]) out[l.piece] = l; });
  return out;
}

/** « 14 déc. », avec l'année quand ce n'est pas la nôtre. `t` en secondes. */
export function dateRemplacement(t, maintenant = new Date()) {
  const d = new Date(t * 1000);
  if (isNaN(d.getTime())) return '';
  const opt = d.getFullYear() === maintenant.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
  return d.toLocaleDateString(locale(), opt);
}

const lire = (set, r) => { if (r && Array.isArray(r.lignes)) set(r.lignes); };

/** Les remplacements des pièces `ids`, et de quoi en noter un (`noter(piece, nom, remise)`). Rien sans `callWS` (les tests). */
export function useRemplacements(hass, ids) {
  const [lignes, setLignes] = useState([]);
  const hRef = useRef(hass);
  hRef.current = hass;
  const cle = ids.filter(Boolean).sort().slice(0, PIECES_MAX).join(',');
  useEffect(() => {
    const h = hRef.current;
    if (!cle || !h || typeof h.callWS !== 'function') return undefined;
    let vivant = true;
    Promise.resolve(h.callWS({ type: WS_ETAT, pieces: cle.split(',') })).then((r) => { if (vivant) lire(setLignes, r); }, () => {});
    return () => { vivant = false; };
  }, [cle]);
  const noter = useCallback((piece, nom, remise) => {
    const h = hRef.current;
    if (!h || typeof h.callWS !== 'function') return Promise.resolve(false);
    return Promise.resolve(h.callWS({ type: WS_NOTER, piece, nom: String(nom || piece).slice(0, NOM_MAX), remise: !!remise, pieces: cle.split(',') }))
      .then((r) => { lire(setLignes, r); return true; }, () => false);
  }, [cle]);
  return { lignes, noter };
}
