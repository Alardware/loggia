/* Une caméra en grand (01/01, ADR 0449) : elle, et rien d'autre.
 *
 * Sur un ordinateur ou une tablette, l'image prend toute la place de la fenêtre. Sur un téléphone, tout l'écran, bord à bord : tenu
 * debout, une image large s'y couche d'un quart de tour, comme une vidéo en plein écran, et on tourne le téléphone pour la regarder.
 * Jamais rognée : le cadre prend la forme de l'image que la caméra envoie.
 *
 * La croix, Échap, le bouton Retour et un appui à côté de l'image la referment. Un bouton mène à la fiche de la caméra, seulement
 * quand elle a quelque chose à y montrer. Les tailles et le quart de tour vivent dans index.css (`.o-camgrand`). Chargée à la demande. */
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Fi, CROIX, FERMER_TOUT, REDUCE_MOTION, inerterAutour, useCoucheRetour } from './ui.jsx';
import { LOGGIA_INDEX, LOGGIA_RESOLVED } from './state.js';
import { cameraModes } from './discovery.js';
import { positionsDe, detecteursHeure } from './camsous.js';
import { rendreFocus } from './focus.js';
import { poserFlux } from './camflux.jsx';
import { tr } from './i18n.js';

const FORME = 16 / 9;

/** La forme de l'image (largeur sur hauteur) d'après ce que le lecteur montre, ou null tant qu'il ne montre rien. */
export function formeImage(medias) {
  for (const m of medias || []) {
    const l = m.videoWidth || m.naturalWidth || 0, h = m.videoHeight || m.naturalHeight || 0;
    if (l > 0 && h > 0 && !(m.style && m.style.display === 'none')) return Math.min(4, Math.max(0.25, l / h));
  }
  return null;
}

/** La fiche de cette caméra a-t-elle plus à dire que l'image ? Ses modes, ses positions, sa dernière heure. */
export function ficheUtile(index, resolu, S, haid) {
  const liste = (resolu && resolu.cameras && resolu.cameras.list) || [];
  const cam = liste.find(c => c && (c.haid || c.id) === haid) || null;
  return cameraModes(index, S, haid).length > 0 || !!positionsDe(index, S, haid) || detecteursHeure(index, S, haid, cam).length > 0;
}

/* L'image part de sa tuile et y revient. Rien ici sur les courbes : les jetons de la charte (`--o-dur-lente`, `--o-courbe`). */
function voyager(cadre, tuile, retour) {
  const r = tuile && tuile.getBoundingClientRect();
  if (REDUCE_MOTION || !cadre || !cadre.animate || !r || !r.width) return null;
  const css = getComputedStyle(cadre), m = /matrix\(([^,]+),([^,]+)/.exec(css.transform);
  const tour = m ? Math.round(Math.atan2(parseFloat(m[2]), parseFloat(m[1])) * 180 / Math.PI) : 0;
  const pas = (dx, dy, t, e) => ({ transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${t}deg) scale(${e})` });
  const chemin = [pas(r.left + r.width / 2 - window.innerWidth / 2, r.top + r.height / 2 - window.innerHeight / 2, 0, r.width / cadre.offsetWidth), pas(0, 0, tour, 1)];
  const jeton = (n) => css.getPropertyValue(n).trim();
  return cadre.animate(retour ? chemin.reverse() : chemin, {
    duration: (parseFloat(jeton(retour ? '--o-dur' : '--o-dur-lente')) || 0) * 1000, easing: jeton('--o-courbe') || 'ease-out', fill: retour ? 'forwards' : 'none',
  });
}

/** `hote` : le lecteur, pris à la tuile `place` et rendu en partant. `tag`, `direct`, `sous`, `fond` : les mêmes mots que la tuile. */
export default function CamGrand({ hote, place, hass, haid, nom = '', tag = null, sous = null, fond = null, onFermer, onFiche = null }) {
  const voile = useRef(null), cadre = useRef(null), scene = useRef(null), croix = useRef(null);
  const [forme, setForme] = useState(FORME);
  const [part, setPart] = useState(false);
  const fini = useRef(onFermer);
  fini.current = onFermer;
  const fermer = () => { if (!part) setPart(true); };

  useLayoutEffect(() => {
    const tuile = place.current, medias = () => hote.querySelectorAll('video, img');
    setForme(formeImage(medias()) || FORME);
    poserFlux(hote, scene.current);
    // La caméra peut changer d'image en route (le direct après la vignette, une autre définition) : le cadre suit.
    const suivre = () => { const f = formeImage(medias()); if (f) setForme(f); };
    const quand = ['loadedmetadata', 'resize', 'load'];
    quand.forEach(e => hote.addEventListener(e, suivre, true));
    return () => { quand.forEach(e => hote.removeEventListener(e, suivre, true)); poserFlux(hote, tuile); };
  }, [hote, place]);
  useLayoutEffect(() => { voyager(cadre.current, place.current, false); }, [place]);
  useEffect(() => {
    if (!part) return undefined;
    const a = voyager(cadre.current, place.current, true);
    // Un onglet caché ne joue pas l'animation : la minuterie ferme quand même.
    const t = setTimeout(() => fini.current(), a ? a.effect.getTiming().duration : 0);
    return () => clearTimeout(t);
  }, [part, place]);
  useEffect(() => {
    const avant = document.activeElement, feuille = avant && avant.closest ? avant.closest('.o-sheet') : null;
    const reveiller = inerterAutour(voile.current);
    croix.current.focus({ preventScroll: true });
    const surFermer = () => fini.current();
    window.addEventListener(FERMER_TOUT, surFermer);
    return () => { window.removeEventListener(FERMER_TOUT, surFermer); reveiller(); rendreFocus(avant, feuille); };
  }, []);
  useCoucheRetour(true, fermer);

  const S = (hass && hass.states) || {};
  const fiche = onFiche && ficheUtile(LOGGIA_INDEX, LOGGIA_RESOLVED, S, haid);
  const clavier = (e) => {
    e.stopPropagation(); // ouverte depuis la fiche : Échap ne ferme que l'image
    if (e.key === 'Escape') { fermer(); return; }
    if (e.key !== 'Tab') return;
    const b = [...cadre.current.querySelectorAll('button')].filter(n => !n.disabled), i = b.indexOf(document.activeElement);
    e.preventDefault();
    b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus();
  };
  const taire = (e) => e.stopPropagation();
  return createPortal(
    <div ref={voile} role="presentation" className={'o-camgrand' + (part ? ' part' : '')} onPointerDown={taire} onPointerMove={taire} onPointerUp={taire}
      onClick={(e) => { e.stopPropagation(); if (!cadre.current.contains(e.target)) fermer(); }}>
      <div className="o-camgrand-fond" />
      {/* Une boîte de dialogue qui écoute le clavier, comme les feuilles (ui.jsx). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div ref={cadre} role="dialog" aria-label={nom || tr('Caméra')} tabIndex={-1} onKeyDown={clavier}
        className={'o-camgrand-cadre o-sombre' + (forme > 1.15 ? ' large' : '')} style={{ '--forme': forme, ...(fond ? { backgroundImage: fond } : null) }}>
        <div ref={scene} className="o-camgrand-scene" />
        <div className="o-camgrand-haut">
          {tag && <span className="o-camgrand-mot">{tag}</span>}
          {fiche && <button type="button" onClick={onFiche} aria-label={tr('Fiche de la caméra')} title={tr('Fiche de la caméra')}><Fi i="settings-sliders" size={16} /></button>}
          <button ref={croix} type="button" data-croix="" onClick={fermer} aria-label={tr('Fermer')} title={tr('Fermer')}>{CROIX}</button>
        </div>
        <div className="o-camgrand-pied"><b>{nom}</b>{sous && <span>{sous}</span>}</div>
      </div>
    </div>, document.body);
}
