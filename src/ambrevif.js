/* L'ambre qui REMPLIT et l'ambre qui ÉCRIT (25/12, ADR 0419).
 *
 * En thème clair, une seule teinte servait aux deux : foncée pour que « Moyen » ou « Fenêtre ouverte » se lisent, elle
 * rendait bruns une jauge, une barre du solaire, un point. Les six ambres de la maison — l'attention, la chauffe, la lampe,
 * le soleil, l'orange, celui des pièces — ont donc deux couleurs en clair :
 *  - l'ENCRE, `--o-warn` : les textes et les icônes. Elle ne change pas ;
 *  - le REMPLISSAGE, `--o-warn-vif` et son compagnon `--o-warn-rgb` (les lavis) : il lui suffit de SE VOIR, 3:1 comme
 *    l'accent. La garde de contraste le cale sur les cartes de chaque thème (contraste.js).
 * En sombre, `--o-warn-vif` n'existe pas : le repli rend l'encre, et rien ne change.
 *
 * Sans JSX ni import : il est du démarrage. */

/** Les six ambres, sans leur `--o-`. */
export const AMBRES = ['warn', 'warn2', 'lampe', 'gold', 'orange', 'piece-ambre'];
const ENCRE = new RegExp('var\\(--o-(' + AMBRES.join('|') + ')\\)', 'g');
const COMPAGNON = new RegExp('^var\\(--o-(' + AMBRES.join('|') + ')-rgb\\)$');

/** La couleur d'un REMPLISSAGE — une jauge, une barre, un point, un trait de graphique — d'après la couleur qui écrit :
 *  « var(--o-gold) » devient « var(--o-gold-vif, var(--o-gold)) », dans un dégradé aussi. Le reste passe tel quel. */
export const vif = (couleur) => (typeof couleur === 'string' ? couleur.replace(ENCRE, 'var(--o-$1-vif, var(--o-$1))') : couleur);

/** L'ENCRE qui va avec un lavis « r,g,b » : un texte, une icône posés sur ce lavis. Un ambre prend sa couleur d'encre — en
 *  clair, son compagnon ne se lirait pas ; les autres teintes gardent leur compagnon, que la garde tient lisible. */
export const encreDe = (rgb) => {
  const m = COMPAGNON.exec(rgb || '');
  return m ? 'var(--o-' + m[1] + ')' : 'rgb(' + rgb + ')';
};
