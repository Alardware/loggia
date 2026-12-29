/* Les images des caméras de la maison de démonstration (ADR 0416).
 *
 * La démo n'a aucun flux : ses tuiles montraient un fond dégradé. Ce composant tient la place du flux dans la construction
 * « demo » SEULEMENT — `scripts/cameras_demo.mjs` l'y branche. Son nom commence par `_` : il s'injecte, il ne se copie pas.
 * Les lieux et la personne sont modélisés pour la démo : aucune vraie maison, aucun vrai visage.
 *
 * À l'entrée, quelqu'un arrive avec un colis puis attend à la porte, à chaque fois que la tuile s'affiche ; la vidéo ne boucle
 * pas. Qui a demandé moins d'animations voit directement la dernière image. */
import { useState } from 'react';
import { useALEcran } from '../src/camera.jsx';

const FIXES = { 'camera.entree': 'entree', 'camera.garage': 'garage', 'camera.terrasse': 'terrasse' };
const FILMS = { 'camera.entree': ['entree.mp4', 'entree-debut.webp'] };
const PLACE = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
const calme = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function CameraDemo({ haid, online, dit }) {
  const [cadre, setCadre] = useState(null);
  const vue = useALEcran(cadre);
  const [filmPerdu, setFilmPerdu] = useState(false);
  const fixe = FIXES[haid];
  if (!online || !fixe) return null; // hors ligne ou inconnue : le fond dégradé, comme avant
  const film = !filmPerdu && !calme() && FILMS[haid];
  return (
    <>
      <span ref={setCadre} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      {vue && (film
        ? <video src={'./cameras/' + film[0]} poster={'./cameras/' + film[1]} aria-label={dit} autoPlay muted playsInline onError={() => setFilmPerdu(true)} style={PLACE} />
        : <img src={'./cameras/' + fixe + '.webp'} alt={dit} style={PLACE} />)}
    </>
  );
}
