/* « Cet écran est dans [pièce] » (lot F, ADR 0408, C27).
 *
 * Une tablette murale sait où elle est accrochée, et nous le lui disons UNE fois, sur SA fiche d'appareil
 * (`loggia_appareils`, Paramètres › Écrans › Avancé) : jamais dans un réglage partagé, car la tablette de la cuisine et celle
 * du bureau n'ont pas la même pièce. La fiche ne retient que le NOM de la pièce ; ce fichier dit ce qu'on en fait, sans
 * rien savoir de l'écran ni du réseau — tout ce qu'il lit lui est passé.
 *
 * Une pièce supprimée depuis n'est pas une erreur : l'écran l'ignore, comme s'il n'en avait pas. Sans réglage, rien ne change.
 */

/** La pièce de cet écran, ou '' : celle de sa fiche, tant que la maison la connaît encore. */
export function pieceDeCetEcran(fiche, nomsPieces) {
  const p = fiche && typeof fiche.piece === 'string' ? fiche.piece.trim() : '';
  if (!p || !Array.isArray(nomsPieces)) return '';
  return nomsPieces.indexOf(p) >= 0 ? p : '';
}

/** La vue où ramener l'écran après son délai d'inactivité : sa pièce quand on l'a demandé (« Revenir dans cette pièce »)
 *  et qu'elle existe, sinon l'Accueil — comme avant. */
export function vueDeRetour(piece, retourDansLaPiece) {
  return piece && retourDansLaPiece ? 'room:' + piece : 'accueil';
}

/* Les agents que Home Assistant fournit lui-même : leur grammaire d'intentions ne comprend pas une phrase précédée d'un lieu,
 * et ils savent déjà de quelle zone vient un satellite. Reconnus par la plateforme de l'entité, jamais par son nom. */
const AGENTS_INTEGRES = ['conversation', 'homeassistant'];

/** Faut-il dire la pièce à cet agent ? Seulement à un agent d'une autre plateforme (un modèle de langage, qui peut s'en servir) ;
 *  une plateforme inconnue n'en reçoit pas — dans le doute, la phrase part telle que la personne l'a écrite. */
export function agentSaitLire(plateforme) {
  return typeof plateforme === 'string' && plateforme !== '' && AGENTS_INTEGRES.indexOf(plateforme) < 0;
}

/** Ce qu'on envoie à l'agent : « Dans {pièce} : … » devant la question, pour un agent qui sait le lire ; la question telle
 *  quelle sinon. `prefixe` : le début, déjà traduit (« Dans la cuisine : »). Ce qui s'affiche dans le fil reste la question. */
export function texteVersAgent(texte, piece, plateforme, prefixe) {
  if (!piece || !prefixe || !agentSaitLire(plateforme)) return texte;
  return prefixe + ' ' + texte;
}

/** La plateforme qui porte une entité, par le registre du frontal ; '' quand on ne l'a pas. */
export function plateformeAgent(hass, id) {
  const r = hass && hass.entities && hass.entities[id];
  return (r && typeof r.platform === 'string') ? r.platform : '';
}
