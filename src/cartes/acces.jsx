/* LE DESSIN D'UN ACCÈS (26/12, ADR 0425) : l'adresse seulement, comme le bas des cartes (pied.jsx). Une maison sans serrure, sans garage
 * ni portail n'en charge rien ; introuvable, il ne rend rien, et la carte reste entière. */
import { Suspense } from 'react';
import { lazyRecharge } from '../recharge.js';

const Dessin = lazyRecharge(() => import('../dessinacces.jsx'), { decor: true });

/** Un décor : il laisse filer l'appui vers la carte (`className` porte sa place, index.css). */
export function DessinAcces({ className, ...reste }) {
  return <span aria-hidden="true" className={className}><Suspense fallback={null}><Dessin {...reste} /></Suspense></span>;
}
