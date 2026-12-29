/* Le signal « ne répond plus » (ADR 0048), joué par la carte graphique (ADR 0427).
 *
 * Un liseré rouge fait le tour de la carte, un halo rouge s'en échappe. La feuille de style sait les dessiner seule (`o-tour`,
 * `o-souffle`, index.css), mais en animant une ombre et un angle : la page recalcule alors chaque image, soixante fois par seconde.
 * Deux cartes muettes à l'écran occupaient à elles seules une tablette lente.
 *
 * Quand la carte est à l'écran (horsecran.js le sait), on lui ajoute quatre calques qui font le MÊME dessin en ne bougeant que par
 * `transform` et `opacity` :
 *  - le liseré : un cône plein qui tourne, vu à travers un anneau de 1 px ;
 *  - le halo : la forme de la carte, qui grandit de 7 px en s'effaçant, vue à travers un trou de la taille de la carte.
 * Sans ces calques (vieux navigateur, élément sans enfant), l'ancien dessin reste.
 *
 * Le calque est posé hors de React, en dernier enfant : React ne touche qu'aux siens. Il ne prend ni place ni clic.
 */

/** L'attribut d'un élément dont le signal est joué par les calques. */
export const MARQUE_SIGNAL = 'data-o-signal';
/** De combien le halo déborde, en px : la valeur de `o-souffle`. */
export const HALO_SIGNAL = 7;

const calque = (doc, classe, ...dedans) => {
  const s = doc.createElement('span');
  if (classe) s.className = classe;
  s.append(...dedans);
  return s;
};

/** Pose les calques sur un élément muet, ou les remet à sa taille. Rend le calque, ou null si l'ancien dessin reste. */
export function poserSignal(el, style = globalThis.getComputedStyle) {
  if (!el.classList || !el.classList.contains('o-panne') || !el.childElementCount) return null;
  const l = el.offsetWidth, h = el.offsetHeight;
  if (!l || !h) return null;
  let s = [...el.children].find(e => e.className === 'o-signal');
  if (!s) {
    const doc = el.ownerDocument;
    s = calque(doc, 'o-signal', calque(doc, 'o-signal-halo', calque(doc, '')), calque(doc, 'o-signal-tour', calque(doc, '')));
    s.setAttribute('aria-hidden', 'true');
    el.append(s);
    el.setAttribute(MARQUE_SIGNAL, '');
  }
  const cs = style(el), pose = (k, v) => s.style.setProperty(k, v);
  // L'arrondi écrit sur la carte (`var(--o-radius,18px)`) plutôt que sa valeur du moment : il suit un changement de thème.
  pose('--o-sr', el.style.borderRadius || cs.borderRadius || '0px');
  pose('--o-sb', cs.borderTopWidth || '0px');
  pose('--o-sx', String((l + 2 * HALO_SIGNAL) / l));
  pose('--o-sy', String((h + 2 * HALO_SIGNAL) / h));
  return s;
}
