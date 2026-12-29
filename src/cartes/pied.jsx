/* LE BAS D'UNE CARTE LARGE (25/12, ADR 0421) : l'adresse seulement. Ce qu'il montre — l'objet en 3D, la barre, la bande du
 * jour — se charge à la demande (piedcarte.jsx) : le démarrage n'en porte rien, et une carte s'affiche entière sans lui. Un
 * décor : introuvable, il ne rend rien, jamais un écran d'erreur. */
import { Suspense } from 'react';
import { lazyRecharge } from '../recharge.js';

const Pied = lazyRecharge(() => import('../piedcarte.jsx'), { decor: true });

/**
 * Une seule de ces façons à la fois, dans l'ordre de la règle (docs/guide-ux.md) :
 *  - `objet` : l'image d'un appareil reconnu à sa forme (la carte porte `data-objet`, son nom lui laisse la place) ;
 *  - `pct`, `couleur` : une barre, pour un pourcentage que la carte dit déjà ;
 *  - `jour` : les entités de la bande du jour, avec `hass` et sa façon de compter (`dit`, `compteur`, `actif`) ;
 *  - `entite` : la carte ordinaire, qui choisit elle-même d'après son entité.
 */
export function PiedCarte(props) {
  return <Suspense fallback={null}><Pied {...props} /></Suspense>;
}
