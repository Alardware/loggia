/* ── Où en est un accès dessiné : la serrure, le garage, le portail (26/12, ADR 0425) ──
 *
 * Le dessin se croit plus vite qu'il ne se lit : il ne dit donc que ce que l'appareil PUBLIE.
 *  - Une serrure : le pêne sorti veut dire « verrouillée », et rien d'autre. En course ou bloquée, il s'arrête à mi-chemin ; l'ordre
 *    qui vient de partir ne le bouge pas.
 *  - Un garage, un portail : la position publiée. Sans position, `open` et `closed`. Pendant la manœuvre, le dessin avance à l'allure
 *    d'un moteur, mais s'arrête à 10 % du bout tant que l'appareil n'a pas dit qu'il y est : jamais « fermé » avant lui.
 * Pur, sans JSX : dessinacces.jsx le dessine.
 */

/** Une manœuvre complète, à l'écran. Un moteur de garage met douze à vingt secondes. */
export const COURSE_ACCES_MS = 18000;
/** Ce qui reste à faire tant que l'arrivée n'est pas confirmée, en %. */
const MARGE = 10;
const borne = (x) => Math.max(0, Math.min(100, x));

/** Le pêne d'une serrure : 'sorti', 'rentre', ou 'mi' (en course, bloquée). */
export const peneDe = (etat) => (etat === 'locked' ? 'sorti' : ['locking', 'unlocking', 'jammed'].includes(etat) ? 'mi' : 'rentre');

/**
 * `{ ici, vers, lent }` : la position connue, celle où va le dessin, et si c'est une manœuvre.
 * `publiee` : la position que l'appareil publie, ou null. `ordre` : celle qu'on vient de lui demander, tant qu'il n'a pas répondu.
 */
export function trajetAcces({ etat, publiee = null, ordre = null }) {
  const ici = publiee != null ? borne(publiee) : etat === 'open' || etat === 'closing' ? 100 : 0;
  const but = etat === 'opening' ? 100 : etat === 'closing' ? 0 : ordre != null ? borne(ordre) : ici;
  if (but === ici && etat !== 'opening' && etat !== 'closing') return { ici, vers: ici, lent: false };
  // La marge ne fait jamais reculer un accès déjà plus près du bout.
  const vers = but > ici ? Math.max(ici, Math.min(but, 100 - MARGE)) : Math.min(ici, Math.max(but, MARGE));
  return { ici, vers, lent: true };
}

/** La position dessinée quand la manœuvre court depuis `ecoule` ms : une carte qui s'affiche en route n'en rejoue pas le début. */
export function avanceAcces({ ici, vers }, ecoule) {
  const pas = Math.max(0, Number.isFinite(ecoule) ? ecoule : 0) / COURSE_ACCES_MS * 100;
  return vers > ici ? Math.min(vers, ici + pas) : Math.max(vers, ici - pas);
}

/** Les positions dessinées, sur la bande d'un garage ou d'un portail. */
export const POSITIONS_ACCES = 9;
// Sous 2 %, fermé : le seuil des volets (voletecran.js), un moteur bute rarement à zéro.
export const accesOuvert = (pos) => pos > 2;
const rangDe = (pos) => Math.max(0, Math.min(100, pos)) / 100 * (POSITIONS_ACCES - 1);
// Une position tombe entre deux images voisines : l'une de rang pair, l'autre de rang impair. Chacune pèse ce qu'elle en est près.
const couche = (x, k, impair) => { const rang = k % 2 === impair ? k : k + 1; return { rang, poids: Math.max(0, 1 - Math.abs(x - rang)) }; };
const entre = (x) => Math.max(0, Math.min(POSITIONS_ACCES - 2, Math.floor(x + 1e-6)));

/** Les deux images d'une position : `[{ rang, poids }]`, la paire puis l'impaire. */
export function couchesAcces(pos) {
  const x = accesOuvert(pos) ? rangDe(pos) : 0, k = entre(x);
  return [couche(x, k, 0), couche(x, k, 1)];
}

/** Le chemin d'une position à une autre, pour chacune des deux images : `[{ part, rang, poids }]`, `part` de 0 à 1. Une image ne change de
 * rang que quand elle ne pèse rien : le navigateur n'a que des glissements et des transparences à faire, sans redessiner la page. */
export function cheminAcces(de, vers) {
  const x0 = rangDe(de), x1 = rangDe(vers), sens = x1 < x0 ? -1 : 1, bornes = [x0];
  for (let r = sens > 0 ? Math.floor(x0 + 1e-6) + 1 : Math.ceil(x0 - 1e-6) - 1; sens * (x1 - r) > 1e-6; r += sens) bornes.push(r);
  bornes.push(x1);
  const part = (x) => (x === x0 ? 0 : (x - x0) / (x1 - x0));
  return [0, 1].map((impair) => bornes.slice(1).flatMap((b, i) => {
    const a = bornes[i], k = entre((a + b) / 2);
    return [a, b].map((x) => ({ part: part(x), ...couche(x, k, impair) }));
  }));
}
