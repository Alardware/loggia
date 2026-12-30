/* Nuit, Soir, Aube, Jour : quatre moments de la journée, deux thèmes (29/12, ADR 0440).
 *
 * « Nuit et Jour » (`nuitjour`) et « Soir et Aube » (`soiraube`) sont deux thèmes comme les autres : leurs palettes sont dans
 * theme.js, et le mode d'affichage choisit la moitié foncée ou la claire. Ce fichier dit l'ORDRE — du plus sombre au plus
 * clair — et dessine l'icône de chacun. L'en-tête et les réglages le lisent tous les deux. */

/** [thème, mode], du plus sombre au plus clair. */
export const MOMENTS = [['nuitjour', 'dark'], ['soiraube', 'dark'], ['soiraube', 'light'], ['nuitjour', 'light']];

/** Le rang du moment affiché ; -1 sous un autre thème. */
export const momentDe = (theme, clair) => MOMENTS.findIndex(([t, m]) => t === theme && m === (clair ? 'light' : 'dark'));

const RAYONS = 'M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.35 5.35l1.55 1.55M17.1 17.1l1.55 1.55M5.35 18.65l1.55-1.55M17.1 6.9l1.55-1.55';
/* La lune ; le soleil dont il reste la moitié gauche ; celui dont la moitié droite se lève ; le soleil plein. */
const CORPS = [null, 'M12 7.6a4.4 4.4 0 0 0 0 8.8Z', 'M12 7.6a4.4 4.4 0 0 1 0 8.8Z', 'M12 7.6a4.4 4.4 0 0 1 0 8.8a4.4 4.4 0 0 1 0-8.8Z'];

export function IconeMoment({ n, size = 18 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
      {n === 0 ? <path d="M20 14.2A8.4 8.4 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" fill="currentColor" />
        : <><path d={RAYONS} /><circle cx="12" cy="12" r="4.4" /><path d={CORPS[n]} fill="currentColor" stroke="none" /></>}
    </svg>
  );
}

/** L'icône de l'en-tête : les moments en colonne, qui glissent jusqu'à celui qu'on voit. Sous un autre thème, la lune et le
 *  soleil seulement. La clé refait la colonne quand on change de famille : elle ne glisse pas d'une liste à l'autre. */
export function RouleauMoments({ moment, clair }) {
  const liste = moment < 0 ? [0, 3] : [0, 1, 2, 3];
  const rang = moment < 0 ? (clair ? 1 : 0) : moment;
  return (
    <span className="o-rouleau" aria-hidden="true" key={liste.length}>
      <span style={{ transform: 'translateY(' + rang * -22 + 'px)' }}>{liste.map(n => <span key={n}><IconeMoment n={n} /></span>)}</span>
    </span>
  );
}
