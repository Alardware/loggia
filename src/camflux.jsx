/* Le flux d'une caméra, et sa vue en grand : UN SEUL lecteur, qu'on déplace (01/01, ADR 0449).
 *
 * Agrandir ouvrait une fiche avec une seconde tuile, de la même taille, et un second lecteur : une nouvelle négociation, quelques
 * secondes de noir, deux flux pour une caméra. Ici le lecteur (`CamLive`) est dessiné dans un élément à lui, `hote`, posé dans la
 * tuile. La vue en grand prend cet élément, puis le rend : l'image ne s'arrête pas, le son choisi non plus.
 *
 * La vue en grand (`camgrand.jsx`) se charge au premier appui. */
import { useState, useRef, useLayoutEffect, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { CamLive } from './camera.jsx';
import { CamEnGrand } from './camdiffere.jsx';
import { lazyRecharge } from './recharge.js';

const CamGrand = lazyRecharge(() => import('./camgrand.jsx'));
const PLEIN = { position: 'absolute', inset: 0 };

const creerHote = () => {
  if (typeof document === 'undefined') return null; // rendu sans page (les tests) : le lecteur reste à sa place
  const d = document.createElement('div');
  Object.assign(d.style, { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0' });
  return d;
};

/** Poser le lecteur dans `place`. Certains navigateurs mettent en pause une vidéo qui change de parent : on la relance. */
export function poserFlux(hote, place) {
  if (!hote || !place || hote.parentNode === place) return;
  const jouaient = [...hote.querySelectorAll('video')].filter(v => !v.paused);
  place.appendChild(hote);
  jouaient.forEach((v) => { const p = v.paused && v.play(); if (p && p.catch) p.catch(() => {}); });
}

/** Ce que fait un appui sur une caméra : `grand` quand elle montre une image, `fiche` sinon — hors ligne ou privée, il n'y a rien à
 *  agrandir, et c'est la fiche qui dit pourquoi et rouvre l'objectif. Dans sa fiche, une caméra sans image ne s'ouvre pas. */
export const gesteCamera = ({ online, prive = false, enFiche = false }) => (online !== false && !prive ? 'grand' : enFiche ? null : 'fiche');

/** `grand` : la vue en grand est ouverte. `vue` : ce qu'elle écrit sur l'image (camgrand.jsx). */
export function CamFlux({ hass, haid, online = true, nom = '', grand = false, onFermer = null, onFiche = null, vue = null }) {
  const [hote] = useState(creerHote);
  const place = useRef(null);
  useLayoutEffect(() => { if (hote && !hote.parentNode) poserFlux(hote, place.current); }, [hote]);
  const flux = <CamLive hass={hass} haid={haid} online={online} nom={nom} />;
  if (!hote) return flux;
  return (
    <>
      <div ref={place} style={PLEIN} />
      {createPortal(<CamEnGrand.Provider value={grand}>{flux}</CamEnGrand.Provider>, hote)}
      {grand && <Suspense fallback={null}><CamGrand hote={hote} place={place} hass={hass} haid={haid} nom={nom} onFermer={onFermer} onFiche={onFiche} {...vue} /></Suspense>}
    </>
  );
}
