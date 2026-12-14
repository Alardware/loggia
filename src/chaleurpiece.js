/* ── Le seuil de chaleur d'une pièce (lot B2, ADR 0403, C4) ──────────────────────────────────────────────────────────────────
 *
 * La règle « Pièce trop chaude » a UN seuil (27 °C d'emblée) ; une pièce peut avoir le sien — une chambre à 25 °C, un bureau à
 * 28 °C. Le serveur garde la carte {zone: seuil en °C} (`chaleur.seuils`) et la lit AVANT le seuil de la règle. Ici, la
 * lecture et l'écriture de cette carte : un seuil posé égal à celui de la règle s'efface, pour que la pièce le suive ensuite
 * quand on le change.
 *
 * Toujours en °C, comme le serveur : la conversion vers l'unité de la maison se fait à l'affichage, dans le champ. Pur, sans
 * état ni texte : rien ici ne pèse au démarrage (la vue des veilles se charge à la demande). */

// Les mêmes chiffres que `SEUIL_CHALEUR` (surveillance.py) et `SEUIL_CHALEUR_BORNES` (veilles.py) —
// tests/lotb2_chaleur.test.mjs les compare.
const SEUIL_CHALEUR = 27;
export const SEUIL_CHALEUR_BORNES = { min: 20, max: 40 };

const nombre = (x) => typeof x === 'number' && Number.isFinite(x);

/** Le seuil de la règle, en °C. */
export const seuilDeLaRegle = (chal) => (chal && nombre(chal.seuil) ? chal.seuil : SEUIL_CHALEUR);

/** Le seuil d'une pièce, en °C : le sien s'il en a un, celui de la règle sinon. */
export function seuilDePiece(chal, id) {
  const propre = chal && chal.seuils && typeof chal.seuils === 'object' ? chal.seuils[id] : undefined;
  return nombre(propre) ? propre : seuilDeLaRegle(chal);
}

/** La carte des seuils une fois `celsius` posé pour `id` : ENTIÈRE (un patch partiel effacerait les autres pièces), sans
 *  l'entrée de la pièce quand `celsius` est celui de la règle. Ne modifie pas la configuration reçue. */
export function seuilsApres(chal, id, celsius) {
  const suivants = { ...((chal && chal.seuils && typeof chal.seuils === 'object') ? chal.seuils : {}) };
  if (!nombre(celsius) || celsius === seuilDeLaRegle(chal)) delete suivants[id];
  else suivants[id] = celsius;
  return suivants;
}
