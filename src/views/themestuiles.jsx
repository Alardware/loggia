/* Les tuiles des thèmes, dans Paramètres › Apparence (29/12, ADR 0440).
 *
 * Chaque tuile porte les VRAIES couleurs de son thème — son fond, son filet, son écriture, et ses pastilles, jamais deux pareilles —, lues dans les
 * palettes, dans la moitié claire ou foncée qu'on a sous les yeux : une couleur recopiée finirait par mentir. La tuile
 * choisie prend un anneau et une coche ronde, à l'accent du thème appliqué. Les petits boutons, eux, restent en bleu plein. */
import { LOGGIA_PRESETS } from '../theme.js';
import { LOGGIA_BASE, THEMES_BLEUS } from '../themes-bleus.js';
import { contraste, composer, lireCouleur } from '../contraste.js';
import { MOMENTS, IconeMoment, momentDe } from '../moments.jsx';
import { Fi } from '../ui.jsx';
import { tr, trSens } from '../i18n.js';

/** La moitié claire ou foncée d'un thème ; `''` est Loggia, dont les couleurs sont celles d'index.css. */
export const varianteDe = (id, clair) => (LOGGIA_PRESETS[id] || THEMES_BLEUS[id] || LOGGIA_BASE)[clair ? 'light' : 'dark'];

/** Le nom s'écrit dans le gris du thème quand il se lit sur son fond, sinon dans son texte. */
function encreDuNom(v) {
  const fond = lireCouleur(v.bg), gris = lireCouleur(v.muted);
  return fond && gris && contraste(composer(fond.slice(0, 3), gris), fond.slice(0, 3)) >= 4.5 ? v.muted : v.text;
}

function TuileTheme({ v, nom, icone, choisi, onClick }) {
  return (
    <button type="button" className="o-theme" aria-pressed={choisi} onClick={onClick}
      style={{ '--t-fond': v.bg, '--t-filet': v.border, '--t-encre': encreDuNom(v) }}>
      <span className="o-theme-nom"><IconeMoment n={icone} size={15} /><span>{nom}</span></span>
      <span className="o-theme-pts" aria-hidden="true">
        {[...new Set([v.bg, v.border, v.surface, v.text, v.muted, v.accent])].map(c => <span key={c} className="o-theme-pt" style={{ background: c }} />)}
      </span>
      <span className="o-theme-ok" aria-hidden="true"><Fi i="check" size={11} color="var(--o-sur-accent, #fff)" /></span>
    </button>
  );
}

/** Nuit, Soir, Aube, Jour : une tuile choisit le thème et son clair ou foncé. En mode Auto, c'est le moment affiché qui est coché. */
export function TuilesMoments({ theme, clair, suivi, onPick }) {
  // « Soir » a deux sens : l'espagnol dit « Noche » pour la partie de la journée, comme pour la nuit.
  const noms = [tr('Nuit'), trSens('Soir · thème'), tr('Aube'), tr('Jour')];
  const rang = suivi ? -1 : momentDe(theme, clair);
  return MOMENTS.map(([id, mode], n) => <TuileTheme key={n} v={varianteDe(id, mode === 'light')} nom={noms[n]} icone={n} choisi={rang === n} onClick={() => onPick(id, mode)} />);
}

/** Les autres thèmes, dans la moitié claire ou foncée affichée. */
export function TuilesThemes({ themes, theme, clair, suivi, onPick }) {
  return themes.map(p => <TuileTheme key={p.id || 'loggia'} v={varianteDe(p.id, clair)} nom={p.name} icone={clair ? 3 : 0} choisi={!suivi && theme === p.id} onClick={() => onPick(p.id)} />);
}
