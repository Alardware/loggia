/* ── Les cuves que l'on désigne, et leur clé commune `loggia_cuves` (lot C, M4 ; lot C2, ADR 0414) ──
 *
 * Une cuve se reconnaît seule quand elle publie un volume stocké (classe `volume_storage`, en litres, mètres cubes ou gallons :
 * `composes.js`). Deux jauges ne se reconnaissent pas, et c'est un administrateur qui le dit, dans la fiche du capteur :
 *  - un capteur de DISTANCE (en mm ou en cm) : il mesure la hauteur du liquide ; le pourcentage vaut le niveau ÷ la hauteur de la
 *    cuve pleine, dans la même unité (ramenée au besoin au millimètre) ;
 *  - un capteur en POURCENTAGE sans classe : c'est déjà le niveau.
 *
 * La clé commune garde, par appareil, deux formes qui se lisent toutes les deux :
 *  - l'ancienne, un nombre : le délai de livraison, en jours ;
 *  - la nouvelle, un objet `{ delai, mesure, hauteur, unite }` : le délai, le capteur désigné, la hauteur de la cuve pleine et
 *    l'unité dans laquelle elle est écrite. Sans `mesure`, l'objet ne désigne rien — il ne garde que le délai.
 * Rien d'une forme ne se perd dans l'autre : régler le délai d'une cuve désignée garde la désignation, et retirer la désignation
 * garde le délai. Le serveur lit la même clé (`appareils_alertes.py`) ; elle est réservée aux administrateurs.
 * Pur : ni React ni Home Assistant. */

// Ce qui peut être une cuve vit à part (`cuvepossible.js`) : Objets le lit au démarrage, sans charger le reste.
import { UNITES_DISTANCE } from './cuvepossible.js';
export { UNITES_DISTANCE, formeDeCuve, candidatCuve } from './cuvepossible.js';

export const CLE_CUVES = 'loggia_cuves';
/** Le délai de livraison le plus long qu'on saisisse, en jours. */
export const DELAI_MAX = 60;

const nombre = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Ce que la clé dit d'un appareil : `{ delai, mesure, hauteur, unite }`, une désignation absente valant `null` et `0`. */
export function reglageCuve(table, appareil) {
  const brut = objet(table)[appareil];
  if (brut && typeof brut === 'object' && !Array.isArray(brut)) {
    const mesure = typeof brut.mesure === 'string' && brut.mesure.indexOf('.') > 0 ? brut.mesure : null;
    const hauteur = Math.max(0, nombre(brut.hauteur));
    return {
      delai: Math.max(0, Math.round(nombre(brut.delai))), mesure,
      hauteur: mesure ? hauteur : 0, unite: mesure && UNITES_DISTANCE[brut.unite] ? brut.unite : null,
    };
  }
  return { delai: Math.max(0, Math.round(nombre(brut))), mesure: null, hauteur: 0, unite: null };
}

/** La table, une fois `appareil` écrit à `entree` ; un délai seul reste un nombre (la forme d'avant). */
function poser(table, appareil, entree) {
  const designe = !!entree.mesure;
  const valeur = designe
    ? { delai: entree.delai, mesure: entree.mesure, hauteur: entree.hauteur, unite: entree.unite }
    : entree.delai;
  return { ...objet(table), [appareil]: valeur };
}
/** Le nouveau délai (en jours), la désignation gardée. */
export const avecDelai = (table, appareil, delai) => poser(table, appareil, { ...reglageCuve(table, appareil), delai: Math.max(0, Math.min(DELAI_MAX, Math.round(nombre(delai)))) });
/** `mesure` désignée comme la jauge de la cuve de `appareil` ; `unite` : celle du capteur (la hauteur s'écrit dans la même). Le délai est gardé,
 *  la hauteur aussi si c'est le même capteur. */
export function avecCuve(table, appareil, mesure, unite) {
  const avant = reglageCuve(table, appareil);
  const meme = avant.mesure === mesure && avant.unite === unite;
  return poser(table, appareil, { delai: avant.delai, mesure, hauteur: meme ? avant.hauteur : 0, unite: UNITES_DISTANCE[unite] ? unite : null });
}
/** La hauteur de la cuve pleine, dans l'unité du capteur désigné. */
export const avecHauteur = (table, appareil, hauteur) => poser(table, appareil, { ...reglageCuve(table, appareil), hauteur: Math.max(0, nombre(hauteur)) });
/** La désignation retirée ; le délai reste. */
export const sansCuve = (table, appareil) => poser(table, appareil, { delai: reglageCuve(table, appareil).delai, mesure: null, hauteur: 0, unite: null });

/**
 * Le niveau d'une cuve en distance, en % : la mesure ÷ la hauteur de la cuve pleine, toutes deux ramenées au millimètre ; entre 0
 * et 100, au dixième. `null` sans hauteur, sans unité connue, ou sans mesure.
 */
export function pourcentDeDistance(mesure, uniteMesure, hauteur, uniteHauteur) {
  const f = UNITES_DISTANCE[uniteMesure], g = UNITES_DISTANCE[uniteHauteur];
  const v = Number(mesure), h = Number(hauteur);
  if (!f || !g || mesure == null || mesure === '' || !Number.isFinite(v) || !Number.isFinite(h) || h <= 0) return null;
  return Math.round(Math.max(0, Math.min(100, ((v * f) / (h * g)) * 100)) * 10) / 10;
}
