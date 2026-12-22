/* ── Le refus de faire sonner le téléphone d'un autre (lot C2, ADR 0414) ──
 *
 * Un compte ordinaire ne fait sonner que le téléphone de SA personne ; un administrateur, tous. Le serveur tient la règle
 * (`telephone.py`) et la dit par un code (`telephone_pas_le_sien`). L'écran ne propose le bouton « Faire sonner » que pour les
 * personnes que la liste du serveur lui donne : ce refus n'arrive donc qu'à un appel qui contourne l'écran. Sa phrase vit ici,
 * avec la feuille de la maisonnée qui l'enregistre en se chargeant (`enregistrerRefus`, refus.js) — le démarrage n'en porte rien.
 * L'identifiant de la personne, que le serveur nomme, ne s'affiche jamais.
 */
import { tr } from './i18n.js';

/** Les refus de la sonnerie, par leur code. */
export const REFUS_TELEPHONE = {
  telephone_pas_le_sien: () => tr('Vous ne pouvez faire sonner que votre propre téléphone.'),
};
