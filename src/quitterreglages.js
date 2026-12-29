/* Sorti de reglagesindex.js (27/12, ADR 0433) : App.jsx l'appelle à chaque changement de vue, et tirait pour elle l'index entier des
 * réglages au démarrage. L'index ne sert qu'à la recherche et aux Paramètres, chargés à la demande. */
/**
 * Quitter les Paramètres les referme : on y revient par la vue d'ensemble, pas
 * sur la dernière section ouverte (08/11). Seul le passage à une AUTRE vue
 * l'efface : ce qui mène à une section (Ctrl+K, le pont Zigbee) la pose avant de
 * naviguer, et un rechargement (changer de langue) doit la retrouver.
 */
export function oublierSectionSiQuittee(avant, vue) {
  if (avant !== 'parametres' || vue === 'parametres') return;
  try { sessionStorage.removeItem('loggia-par-section'); } catch { /* stockage indisponible */ }
}
