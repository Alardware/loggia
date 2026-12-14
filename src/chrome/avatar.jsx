/* L'avatar d'un PROFIL (le compte qui tient l'écran), dans l'en-tête, son menu et la barre latérale.
 *
 * Audit du 08/12, A14 : sans photo, c'était un dégradé de la couleur du profil vers sa propre transparence
 * (`userBg`, ui.jsx), et le bouton de l'en-tête restait un rond vide, quand la barre latérale montrait l'initiale. Ici, un
 * aplat : la couleur choisie dans Paramètres › Profils, mêlée au fond du thème comme les avatars de la bannière (audit du
 * 12/11), pour que l'initiale, à l'encre du thème, se lise en clair comme en sombre. La photo, s'il y en a une, passe
 * avant tout. */
import { userImg } from '../ui.jsx';
import { nomProfil } from '../i18n.js';

/** Le fond : la photo, sinon l'aplat de la couleur du profil (l'accent s'il n'en a pas). */
export const fondProfil = (u) => {
  const im = userImg(u);
  if (im) return `url(${im}) center/cover`;
  const c = (u && u.c) || 'var(--o-accent)';
  return `color-mix(in srgb, ${c} 42%, var(--o-bg2))`;
};

/** L'initiale, ou rien quand une photo la remplace. */
export const initialeProfil = (u) => (userImg(u) ? '' : (nomProfil(u && u.name) || '?').charAt(0).toUpperCase());

/** Le rond, décoratif : le nom du profil est dit à côté, ou par le bouton qui le porte. */
export function AvatarProfil({ u, taille = 32 }) {
  return (
    <span aria-hidden="true" style={{ width: taille, height: taille, borderRadius: '50%', background: fondProfil(u), flexShrink: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: taille >= 38 ? 17 : taille >= 30 ? 14 : 12,
      fontWeight: 700, lineHeight: 1, color: 'var(--o-text1)' }}>{initialeProfil(u)}</span>
  );
}
