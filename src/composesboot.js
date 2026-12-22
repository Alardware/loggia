/* ── La voiture, la litière, la fontaine : ce que le DÉMARRAGE en garde (chantier du 20/11, A11 et A12 ; ADR 0386) ──
 *
 * La découverte (`composes.js`) pèse plus de 7 Ko : elle se charge à la demande, et seulement dans une maison qui a de quoi la
 * nourrir — une distance (une voiture) ou une plateforme d'animaux dans l'index. Ailleurs, rien ne se télécharge. Tant qu'elle
 * n'est pas arrivée, il n'y a ni voiture ni litière : l'écran les montre au relevé suivant, et les portes de la maison se
 * comptent comme avant. Pur : ni React ni Home Assistant.
 */
import { cfgVal } from './state.js';

/** Les plateformes des litières et des fontaines (lues dans le code des intégrations) : la découverte les reprend. */
export const PLATEFORMES_ANIMAUX = ['litterrobot', 'petkit', 'petlibro'];
/** Les plateformes d'électroménager lues (lot G, ADR 0409 ; M1) : les domaines des intégrations de Home Assistant et de HACS. */
export const PLATEFORMES_ELECTRO = ['home_connect', 'homeconnect_ws', 'miele', 'smartthings', 'lg_thinq', 'whirlpool', 'liebherr', 'matter', 'hon'];
const PLATEFORMES_COMPOSES = PLATEFORMES_ANIMAUX.concat('ipp', 'brother', PLATEFORMES_ELECTRO);
/** Le préfixe des clés de carte d'un appareil composé : `obj:app:<appareil>`. */
export const CLE_COMPOSE = 'obj:app:';

let M = null, enRoute = null, VU = { index: null, oui: false };
const ABONNES = new Set();
/** Le module de la découverte, ou null tant qu'il n'est pas là. Son chargement part au premier appel, s'il y a de quoi. */
/* La maison a-t-elle de quoi nourrir la découverte ? Une distance, un volume stocké, une plateforme d'appareil composé dans l'index ;
 * ou une cuve désignée par un administrateur (lot C2, ADR 0414) : un pourcentage sans classe ne se reconnaît pas à l'index — la clé
 * commune le dit. */
function aNourrir(index) {
  if (VU.index !== index) {
    let oui = false;
    const t = index && index.entityMeta;
    // La cuve (un volume stocké) et l'imprimante (IPP, Brother) aussi (lot C, ADR 0405).
    if (t && typeof t.forEach === 'function') t.forEach(m => { if (m && (m.deviceClass === 'distance' || m.deviceClass === 'volume_storage' || PLATEFORMES_COMPOSES.indexOf(m.platform) >= 0)) oui = true; });
    VU = { index, oui };
  }
  const cuves = cfgVal('loggia_cuves', null);
  return VU.oui || (!!cuves && typeof cuves === 'object' && Object.keys(cuves).some(k => cuves[k] && typeof cuves[k] === 'object' && !!cuves[k].mesure));
}
/** La découverte est-elle attendue (elle doit venir et n'est pas encore là) ? Objets ne propose pas de cuve possible pendant ce temps :
 *  les jauges d'une imprimante, d'une litière ou d'une fontaine passeraient pour des cuves avant que leur appareil soit reconnu. */
export const composesAttendus = (index) => !M && aNourrir(index);
export function composes(index) {
  if (M) return M;
  // `m` vide : un import retenu par `vite:preloadError` (recharge.js) — la page repart.
  if (aNourrir(index) && !enRoute) enRoute = import('./composes.js').then(m => { if (m) { M = m; ABONNES.forEach(f => f()); ABONNES.clear(); } }, () => { enRoute = null; });
  return null;
}
/** Prévient `f` à l'arrivée de la découverte — une vue mémorisée se refait alors, sans attendre que la maison change. Rend de
 *  quoi se désabonner. Déjà là : rien à attendre. */
export function quandComposes(f) {
  if (!M) ABONNES.add(f);
  return () => { ABONNES.delete(f); };
}

/** Les entités que l'écran suit pour la carte d'une clé `obj:app:<appareil>` (App.jsx) — aucune tant que la découverte manque. */
export function clesDuCompose(cle, index, S) {
  const K = composes(index);
  const c = K ? K.composesDe(index, S).find(x => CLE_COMPOSE + x.appareil === cle) : null;
  return c ? K.entitesCompose(c) : [];
}
