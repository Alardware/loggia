/* ── Le compresseur d'un frigo, lié à sa prise : ce que l'écran lit et écrit (lot B2, ADR 0403, M2) ──────────────────────────
 *
 * Le serveur (`compresseur.py`, `veilles.py`) compte les marches du compresseur à la puissance de la prise qui l'alimente, dit la
 * part de marche sur 24 h, et prévient quand il ne démarre plus depuis des heures ou ne s'arrête plus. La prise se LIE à une mesure
 * de froid désignée (jamais devinée à un nom) : quatre clés de plus sur la mesure — `prise`, `puissance`, `repos_h`, `marche_h` —,
 * écrites seulement pour une mesure liée.
 *
 * Ici, la carte des mesures une fois la prise liée, déliée ou ses heures réglées : ENTIÈRE (un patch partiel effacerait les
 * autres mesures), et une prise ne sert qu'une mesure. Pur, sans état ni texte ; chargé avec la fiche d'une prise. */

// Les mêmes chiffres que `REPOS_H_DEFAUT`, `MARCHE_H_DEFAUT` et `HEURES_BORNES` (compresseur.py) — tests/lotb2_compresseur.test.mjs.
export const REPOS_H = 3;
export const MARCHE_H = 2;
const HEURES = [1, 2, 3, 4, 6, 8, 12, 24];

const CLES_LIEN = ['prise', 'puissance', 'repos_h', 'marche_h'];
const nombre = (x) => typeof x === 'number' && Number.isFinite(x);

/** La mesure de froid que cette prise alimente, ou '' si aucune. */
export function mesureLiee(mesures, prise) {
  return Object.keys(mesures || {}).find(k => (mesures[k] || {}).prise === prise) || '';
}

const delier = (m) => Object.fromEntries(Object.entries(m || {}).filter(([k]) => CLES_LIEN.indexOf(k) < 0));

/** La carte des mesures quand `prise` (dont `puissance` est le capteur de puissance) alimente `cible` — '' pour aucune. La prise
 *  quitte toute autre mesure ; les heures déjà réglées de `cible` pour cette prise restent. */
export function lierPrise(mesures, cible, prise, puissance) {
  const sortie = {};
  for (const [k, m] of Object.entries(mesures || {})) {
    if (k === cible) {
      const avait = m && m.prise === prise;
      sortie[k] = { ...delier(m), prise, puissance,
        repos_h: avait && nombre(m.repos_h) ? m.repos_h : REPOS_H, marche_h: avait && nombre(m.marche_h) ? m.marche_h : MARCHE_H };
    } else sortie[k] = m && m.prise === prise ? delier(m) : m;
  }
  return sortie;
}

/** La carte des mesures une fois `champs` (les heures) posés sur `cible` : un champ qui n'est pas un nombre ne se pose pas. */
export function reglerHeures(mesures, cible, champs) {
  const sain = {};
  for (const k of ['repos_h', 'marche_h']) if (champs && nombre(champs[k])) sain[k] = champs[k];
  return { ...(mesures || {}), [cible]: { ...((mesures || {})[cible] || {}), ...sain } };
}

/** Les heures qu'on propose, la valeur déjà réglée comprise : [{ id, n }] triées. */
export function heuresProposees(valeur) {
  const liste = HEURES.slice();
  if (nombre(valeur) && liste.indexOf(valeur) < 0) liste.push(valeur);
  return liste.sort((a, b) => a - b);
}
