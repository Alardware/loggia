/* Deux jeux de props pareils (rapidité sur appareils lents, 10/12, ADR 0397, P13a).
 *
 * Une bascule de lumière redessinait 520 composants, dont 125 icônes (`Ico`) et 109 glyphes (`Fi`) dont rien n'avait
 * changé : React redessine tout ce qui descend d'un composant redessiné. `memo` les en dispense, à une condition — que
 * leurs props soient les mêmes. Elles le sont presque toujours (un nom, une taille, une couleur), sauf `style`, écrit en
 * ligne et donc NEUF à chaque rendu : la comparaison par défaut de React le jugerait changé et `memo` ne servirait à
 * rien. Ici, `style` se compare clé par clé ; tout le reste à l'identique (`Object.is`). Un enfant (`children`) est un
 * élément neuf à chaque rendu : un composant qui en reçoit se redessine, comme avant.
 *
 * À ne poser que sur un composant dont le dessin ne dépend QUE de ses props et de son propre état : ni la langue (un
 * changement de langue redessine l'application sans la recharger, App.jsx), ni un réglage lu au rendu. `Num` (le
 * séparateur décimal de la langue), `WeatherIco` (le nom du temps, « Ciel animé ») et `GlypheCarte` (l'icône choisie)
 * restent donc sans `memo`. */

function memeStyle(x, y) {
  if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false;
  const kx = Object.keys(x), ky = Object.keys(y);
  if (kx.length !== ky.length) return false;
  for (const k of kx) if (!Object.prototype.hasOwnProperty.call(y, k) || !Object.is(x[k], y[k])) return false;
  return true;
}

/** Vrai quand `memo` peut garder le dessin précédent : mêmes clés, mêmes valeurs, `style` comparé clé par clé. */
export function memesProps(a, b) {
  if (a === b) return true;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (Object.is(a[k], b[k])) continue;
    if (k === 'style' && memeStyle(a[k], b[k])) continue;
    return false;
  }
  return true;
}
