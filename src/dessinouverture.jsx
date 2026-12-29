/* ── Le DESSIN d'une ouverture : la porte, la fenêtre, la porte de garage (ADR 0388, refait en 3D par l'ADR 0425) ──
 *
 * Il aime « l'illustration en arrière-plan qui m'indique visuellement si c'est ouvert ou fermé » (15/09) : en bas à droite de la tuile, et en
 * grand dans le haut de la popup. Les images sont celles des accès (dessinacces.jsx) :
 *  - ouverte, le battant vient vers nous et la lumière passe ; fermée, elle est sobre ;
 *  - basculée (lot G, ADR 0409 ; la poignée le dit) : une fenêtre seulement, le vantail s'incline par le haut. Une porte « basculée » se
 *    dessine ouverte ;
 *  - muette : le dessin fermé, éteint (0,55).
 * Chargé à la demande avec la tuile et la popup (carteouverture.jsx, ficheouverture.jsx) : le démarrage n'en porte rien.
 */
import { Acces3D, Position3D, largeurAcces } from './dessinacces.jsx';

/** `type` : 'porte', 'garage' ou 'fenetre' ; `etat` : 'ouverte', 'basculee', 'fermee' ou 'muette' ; `hauteur` et `large` : la place, en px ; sans elles,
 * celle de la carte. */
export default function DessinOuverture({ type, etat, hauteur, large }) {
  const h = hauteur && Math.min(hauteur, large / largeurAcces(type, 1)), opacity = etat === 'muette' ? 0.55 : undefined;
  const ouverte = etat === 'ouverte' || etat === 'basculee';
  if (type === 'garage') return <Position3D objet="garage" pos={ouverte ? 100 : 0} hauteur={h} opacity={opacity} />;
  return <Acces3D objet={type} etat={type === 'fenetre' && etat === 'basculee' ? 'basculee' : ouverte ? 'ouverte' : 'fermee'} hauteur={h} opacity={opacity} />;
}
