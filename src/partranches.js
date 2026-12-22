/* Une longue grille s'affiche par tranches (rapidité sur appareils lents, 10/12, ADR 0397, P13b).
 *
 * Ouvrir Objets dessinait d'un bloc toutes les cartes de la maison : 1 915 composants dans la démo, 5,5 s sur un
 * téléphone lent, pendant lesquelles l'écran ne répondait plus. Le premier écran de cartes part tout de suite ; la
 * suite arrive tranche par tranche, une tranche par tour : entre deux, le navigateur peint et traite les appuis. Le
 * travail total ne change pas, il ne bloque plus l'écran d'un seul tenant.
 *
 * PAS de `startTransition` ici, à dessein : une transition s'interrompt à chaque mise à jour ordinaire, et recommence.
 * La barre de lecture d'un média se redessine trois fois par seconde ; sur un téléphone lent, une tranche qui dure plus
 * longtemps que cela recommençait sans fin, jusqu'à l'échéance de React. Mesuré sur la démo au processeur ×6 : avec des
 * transitions, la dernière carte arrivait à 14 s ; en tranches ordinaires, à 8,5 s. Une tranche ordinaire, petite, ne
 * s'interrompt pas et ne se perd pas.
 *
 * Huit cartes par tranche : le premier écran d'un téléphone. Mesuré au processeur ×6 : premières cartes à 1,1 s (6,0 s
 * avant, 1,9 s par seize), tâche la plus longue autour d'une seconde (5 s avant). L'ordinateur, qui en montre une
 * quinzaine, reçoit la suivante dans la foulée.
 *
 * `tout` montre tout d'un coup, comme avant : en édition, on range les cartes — glisser vers une carte pas encore
 * dessinée serait impossible. Une `cle` différente (un autre filtre) repart de la première tranche. Après un
 * rechargement, la position gardée (App.jsx, `loggia-defilement`) attend tant que la page grandit : elle rejoint sa
 * place quand la tranche qui la porte arrive. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { estLeve, tenir } from './premierecran.js';

/** Combien d'éléments montrer parmi `total` : `premier` d'abord, puis `pas` de plus à chaque tour libre. */
export function useParTranches(total, { premier = 8, pas = 8, cle = '', tout = false } = {}) {
  const [n, setN] = useState(premier);
  const [cleVue, setCleVue] = useState(cle);
  let vise = n;
  if (cleVue !== cle) { setCleVue(cle); vise = premier; }
  // Ce que l'édition a montré reste montré en la quittant : la grille ne retombe pas à sa première tranche sous le
  // doigt de celui qui vient de ranger ses cartes.
  if (tout && vise < total) vise = total;
  if (vise !== n) setN(vise);
  const complet = tout || vise >= total;
  useEffect(() => {
    if (complet) return undefined;
    const id = setTimeout(() => setN(x => x + pas), 0);
    return () => clearTimeout(id);
  }, [complet, n, pas]);
  return complet ? total : vise;
}

/** Au démarrage, tenir le squelette de la page tant que la grille `ref` ne remplit pas l'écran et qu'il `reste` des
 *  cartes à dessiner (premierecran.js, 21/12) : les tranches se dessinent dessous, et le premier écran de cartes
 *  apparaît d'un bloc — sur un ordinateur, une quinzaine de cartes, soit deux tranches. Une fois le squelette parti,
 *  rien : aucune mesure à chaque rendu. */
export function useTenirJusquaPlein(ref, reste) {
  const tenue = useRef(null);
  useLayoutEffect(() => {
    if (estLeve()) { if (tenue.current) { tenue.current(); tenue.current = null; } return; }
    const el = ref && ref.current;
    const h = (typeof window !== 'undefined' && window.innerHeight) || 0;
    const plein = !reste || !el || el.getBoundingClientRect().bottom >= h;
    if (!plein && !tenue.current) tenue.current = tenir();
    if (plein && tenue.current) { tenue.current(); tenue.current = null; }
  });
  useEffect(() => () => { if (tenue.current) { tenue.current(); tenue.current = null; } }, []);
}
