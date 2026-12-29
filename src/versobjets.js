/* Mener à Objets, sur une famille (24/12, audit des utilisateurs, U10 et U11 ; ADR 0418).
 *
 * La vue garde son dernier filtre en mémoire de session : qui y mène sans le dire arrivait sur le chauffage en cherchant une
 * pile. L'annonce sert à qui EST déjà dans Objets : la vue reste montée et ne relirait pas la mémoire. */
const CLE_FILTRE = 'loggia-objets-filtre';
export const FILTRE_DEMANDE = 'loggia-objets-filtre-demande';

export function versObjets(onNav, filtre = 'tous') {
  try { sessionStorage.setItem(CLE_FILTRE, filtre); } catch { /* stockage indisponible : l'annonce suffit si la vue est montée */ }
  if (onNav) onNav('objets');
  try { window.dispatchEvent(new CustomEvent(FILTRE_DEMANDE, { detail: filtre })); } catch { /* sans fenêtre (tests) */ }
}
