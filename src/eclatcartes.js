/* L'éclair passe sur les cartes (ADR 0429).
 *
 * Quand la foudre tombe dans le ciel de l'Accueil, le haut des cartes s'éclaire un instant, plus fort près d'elle. Une seule
 * lueur, posée AU-DESSUS des cartes et taillée à leur forme, que la carte graphique allume et éteint seule (`opacity`) ; elle
 * part avec l'éclair. Les cartes elles-mêmes ne changent pas : rien à recalculer, rien à repeindre dessous.
 *
 * Rien sous « Animations réduites », celui du système comme celui de l'appareil. */

/** Ce que l'éclair touche : les scénarios, les favoris, les pièces, les widgets de la colonne. */
const CARTES_ECLAT = '.grid-qscenes > button, .o-favrow > *, .o-piece, .o-rail-col > *';
/** Un double éclat en moins d'une demi-seconde : la forme de l'éclair du ciel (ciel.js, `flashT`). */
export const DUREE_ECLAT = 500;
const FORME = [{ opacity: 0 }, { opacity: 1, offset: .16 }, { opacity: .2, offset: .32 }, { opacity: .8, offset: .48 }, { opacity: 0, offset: .94 }, { opacity: 0 }];

/** La force de l'éclat sur une carte : pleine sous la foudre, un quart au loin. */
export const forceEclat = (dx, dy, portee) => .25 + .75 * Math.exp(-((dx * dx + dy * dy) / (portee * portee)));

/** Les formes à éclairer, dans le repère de `boite` : la carte, coupée par la rangée ou la colonne qui la fait défiler. */
export function formesEclat(cartes, boite, hauteur, foudre, style = globalThis.getComputedStyle) {
  const portee = Math.max(420, boite.width * .45), formes = [];
  for (const el of cartes) {
    const r = el.getBoundingClientRect(), p = el.parentElement && el.parentElement.getBoundingClientRect();
    const g = p ? Math.max(r.left, p.left) : r.left, d = p ? Math.min(r.right, p.right) : r.right, bas = p ? Math.min(r.bottom, p.bottom) : r.bottom;
    // Une carte dont le haut est caché n'a rien à montrer : c'est lui que l'éclair touche.
    if (d - g < 40 || bas - r.top < 24 || r.top < (p ? p.top - 2 : 0) || r.top < 0 || r.top > hauteur) continue;
    const forme = [el, el.firstElementChild].map((e) => (e ? style(e).borderRadius : '')).find((v) => v && v !== '0px');
    formes.push({ x: g - boite.left, y: r.top - boite.top, l: d - g, h: Math.min(bas, hauteur + 40) - r.top, rayon: forme || 'var(--o-radius, 18px)', force: forceEclat((g + d) / 2 - foudre.x, r.top - foudre.y, portee) });
  }
  return formes;
}

/** Allume les cartes. `foudre` : où l'éclair est tombé, en px à l'écran. Rend la lueur posée, ou null. */
export function eclairerCartes(foudre, doc = globalThis.document) {
  const page = doc.querySelector('.loggia-content');
  if (!page || !page.animate || doc.documentElement.classList.contains('loggia-calme')) return null;
  const b = page.getBoundingClientRect(), formes = formesEclat(doc.querySelectorAll(CARTES_ECLAT), b, globalThis.innerHeight, foudre);
  if (!formes.length) return null;
  const haut = Math.min(...formes.map((f) => f.y)), bas = Math.max(...formes.map((f) => f.y + f.h));
  const lueur = doc.createElement('div'); lueur.className = 'o-eclat'; lueur.setAttribute('aria-hidden', 'true');
  lueur.style.top = haut + 'px'; lueur.style.height = bas - haut + 'px';
  for (const f of formes) {
    const s = doc.createElement('span');
    s.style.cssText = 'left:' + f.x + 'px;top:' + (f.y - haut) + 'px;width:' + f.l + 'px;height:' + f.h + 'px;border-radius:' + f.rayon + ';opacity:' + f.force.toFixed(2);
    lueur.append(s);
  }
  page.append(lueur);
  const a = lueur.animate(FORME, { duration: DUREE_ECLAT, easing: 'linear' });
  a.onfinish = a.oncancel = () => lueur.remove();
  return lueur;
}
