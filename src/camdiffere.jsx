/* Ce que la caméra charge à la demande : le son, la croix d'orientation et le cadre « Privé » (chantier du 20/11, A8 ; ADR 0385) — et,
 * sous l'image de sa popup, sa dernière heure et ses positions mémorisées (lot G, ADR 0409).
 *
 * Ils n'ont rien à faire au démarrage. Le son ne se monte qu'en direct vidéo ; la croix, que si la caméra a de quoi bouger (`ptzDe`,
 * pur et petit) ; le cadre, que pour une caméra privée — une caméra fixe et publique ne charge rien. Le MOT « Privé » d'une tuile
 * (tag et sous-ligne), lui, part avec la page : il est petit.
 *
 * À part de `camera.jsx` : ses tests le lisent avec une doublure de React qui ne donne que trois crochets, et `Suspense` n'en est pas. */
import { Suspense, createContext } from 'react';
import { LOGGIA_INDEX } from './state.js';
import { ptzDe } from './camcmd.js';
import { lazyRecharge } from './recharge.js';

/** Vrai pour le lecteur d'une caméra montrée en grand (`camflux.jsx`) : elle s'oriente aussi de là. */
export const CamEnGrand = createContext(false);

const PanneauPriveDiffere = lazyRecharge(() => import('./camprive.jsx').then(m => ({ default: m.PanneauPrive })));
const BoutonSonDiffere = lazyRecharge(() => import('./camcommandes.jsx').then(m => ({ default: m.BoutonSon })));
const CamOrientationDiffere = lazyRecharge(() => import('./camcommandes.jsx').then(m => ({ default: m.CamOrientation })));
const CamSousImageDiffere = lazyRecharge(() => import('./camsous.jsx'));

export const PanneauPrive = (props) => <Suspense fallback={null}><PanneauPriveDiffere {...props} /></Suspense>;
export const BoutonSon = (props) => <Suspense fallback={null}><BoutonSonDiffere {...props} /></Suspense>;
export const CamOrientation = (props) => (ptzDe(LOGGIA_INDEX, props.hass && props.hass.states, props.haid)
  ? <Suspense fallback={null}><CamOrientationDiffere {...props} /></Suspense> : null);
/** Sous l'image de la popup d'une caméra : la dernière heure et les positions, quand la caméra en a. Rien sinon. */
export const CamSousImage = (props) => <Suspense fallback={null}><CamSousImageDiffere {...props} /></Suspense>;
