/* Une attente a la forme de ce qui arrive (rapidité sur appareils lents, 10/12, ADR 0396).
 *
 * Sur un téléphone lent, une vue ou le contenu d'une fiche chargés à la demande mettent une à plusieurs secondes à
 * arriver. Leur repli était vide : une page blanche sous l'en-tête, un trou dans la fiche. Ces formes grises tiennent la
 * place, sans texte ni chiffre (ADR 0394 : rien d'inventé le temps du chargement), à la hauteur que tenait le repli
 * vide : rien ne saute à l'arrivée du contenu.
 *
 * Le dessin est dans index.css (`.o-squelette`) : elles n'apparaissent qu'après 0,2 s — un morceau déjà en cache arrive
 * avant, sans éclair gris —, puis pulsent en opacité seulement, que le compositeur anime seul, au lieu du balayage de
 * `.o-skel` qui repeint toute la surface à chaque image. Immobiles sous « réduire les animations » et « Animations
 * réduites ». Le squelette de la PAGE, avant que Loggia démarre, est dans index.html : il suit la même règle.
 *
 * Ce module ne tire que React et `premierecran.js` : il entre au démarrage sans rien tirer d'autre avec lui.
 *
 * Au démarrage, une forme grise encore montée TIENT le squelette de la page (`useTenir`, premierecran.js) : il ne part
 * pas sur un écran qui attend encore un morceau. Ensuite, `tenir` ne fait plus rien. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { patienceDessin, tenir } from './premierecran.js';

/** Retenir le squelette de la page tant que `actif` (au démarrage seulement), `auPlus` millisecondes s'il est donné. */
export function useTenir(actif = true, auPlus = 0) {
  useLayoutEffect(() => (actif ? tenir(auPlus) : undefined), [actif, auPlus]);
}

/** L'application peut-elle se dessiner ? (28/12, ADR 0434) Pas tant que `attend` : ce qu'elle dessinerait sous le squelette
 *  serait refait à l'arrivée des réglages. Oui au bout de `patienceDessin()`, quoi qu'il arrive ; et une fois oui, toujours. */
export function useDessin(attend) {
  const [patience] = useState(patienceDessin);
  const [passe, setPasse] = useState(patience <= 0);
  const oui = useRef(false);
  if (passe || !attend) oui.current = true;
  useEffect(() => {
    if (oui.current) return undefined;
    const t = setTimeout(() => setPasse(true), patience);
    return () => clearTimeout(t);
  }, [patience]);
  return oui.current;
}

/** Rien à l'écran : se pose dans un repli (la case vide d'une carte dont le morceau arrive) pour qu'il tienne le squelette. */
export function Attente() {
  useTenir();
  return null;
}

const RAYON = 'var(--o-radius, 18px)';
const forme = (style) => <div className="o-squelette-forme" style={style} />;

/** Un bloc d'une seule pièce : une section de vue qui arrive. `hauteur` en pixels. */
export function SqueletteBloc({ hauteur = 260, style = null }) {
  useTenir();
  return (
    <div className="o-squelette" aria-hidden="true" style={style || undefined}>
      {forme({ height: hauteur, borderRadius: RAYON })}
    </div>
  );
}

/** Le contenu d'une fiche qui arrive, dans sa feuille : une grande surface, puis deux rangées de commandes. Il garde
 *  la hauteur que tenait le repli vide (`hauteur`), pour que la feuille ne bondisse pas à l'arrivée du contenu. */
export function SqueletteFiche({ hauteur = 260 }) {
  useTenir();
  return (
    <div className="o-squelette" aria-hidden="true" style={{ minHeight: hauteur, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {forme({ flex: 1, minHeight: 40, borderRadius: RAYON })}
      {forme({ height: 44, borderRadius: 14 })}
      {forme({ height: 44, borderRadius: 14 })}
    </div>
  );
}

/** Une grille de cartes : `n` cases de `hauteur` pixels, à la largeur des cartes de pièce. */
export function SqueletteGrille({ n = 6, hauteur = 184, style = null }) {
  useTenir();
  return (
    <div className="o-squelette o-squelette-grille" aria-hidden="true" style={style || undefined}>
      {Array.from({ length: n }, (_, i) => <div key={i} className="o-squelette-forme" style={{ height: hauteur, borderRadius: RAYON }} />)}
    </div>
  );
}

/** Le contenu d'une vue qui arrive, dans la marge de `loggia-content` : la place de sa barre de tête, puis ses cartes
 *  (`forme="grille"`) ou ses rangées de réglages (`forme="liste"`, Paramètres). */
export function SqueletteVue({ forme: genre = 'grille' }) {
  useTenir();
  return (
    <div className="loggia-content" aria-busy="true" style={{ padding: '26px 28px 56px' }}>
      <div className="o-squelette" aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {forme({ width: 180, maxWidth: '60%', height: 28, borderRadius: 8 })}
        {genre === 'liste'
          ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 760 }}>
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="o-squelette-forme" style={{ height: 56, borderRadius: 14 }} />)}
            </div>
          : <div className="o-squelette-grille">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="o-squelette-forme" style={{ height: 184, borderRadius: RAYON }} />)}
            </div>}
      </div>
    </div>
  );
}
