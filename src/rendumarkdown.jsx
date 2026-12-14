/* ── Le rendu du markdown léger d'une réponse ────────────────────────────────
 *
 * Il rend l'arbre de `markdownsur.js` en NŒUDS REACT, jamais en chaîne de
 * balises : React échappe chaque texte, et il n'y a aucun endroit par où une
 * réponse pourrait poser du HTML. Ce composant ne pose ni couleur ni police de
 * texte : le style vient de l'appelant (la bulle) et des variables du thème.
 * Il ne dit lui-même aucun texte — il rend celui qu'on lui donne.
 *
 * Les marges sont celles d'une bulle de conversation : serrées, et rien avant
 * le premier bloc ni après le dernier, pour que la bulle garde son propre
 * remplissage. Le texte est analysé UNE fois par texte (`useMemo`) : pendant un
 * flux, la réponse en cours est relue à chaque fragment, et seul ce qui change
 * se recalcule.
 */
import { useMemo } from 'react';
import { analyserMarkdown } from './markdownsur.js';

const ESPACEMENT = '0.5em';
const MONO = 'var(--o-mono, ui-monospace, monospace)';

function EnLigne({ noeuds }) {
  return noeuds.map((n, i) => {
    switch (n.type) {
      case 'gras': return <strong key={i}><EnLigne noeuds={n.enfants} /></strong>;
      case 'italique': return <em key={i}><EnLigne noeuds={n.enfants} /></em>;
      case 'code':
        return (
          <code key={i} style={{ fontFamily: MONO, background: 'var(--o-s2)', borderRadius: 'min(6px, var(--o-radius, 6px))', padding: '0.1em 0.35em', fontSize: '92%' }}>
            {n.texte}
          </code>
        );
      case 'lien':
        return (
          <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
            {n.texte}
          </a>
        );
      case 'saut': return <br key={i} />;
      default: return n.texte;
    }
  });
}

function Bloc({ bloc, premier }) {
  const marge = premier ? 0 : `${ESPACEMENT} 0 0`;
  switch (bloc.type) {
    case 'titre':
      return <p style={{ margin: marge }}><strong><EnLigne noeuds={bloc.enfants} /></strong></p>;
    case 'liste': {
      const Balise = bloc.ordonnee ? 'ol' : 'ul';
      return (
        <Balise start={bloc.ordonnee ? bloc.debut : undefined} style={{ margin: marge, paddingLeft: '1.4em' }}>
          {bloc.elements.map((e, i) => (
            <li key={i} style={{ margin: i === 0 ? 0 : '0.2em 0 0' }}><EnLigne noeuds={e} /></li>
          ))}
        </Balise>
      );
    }
    case 'code':
      return (
        <div style={{ margin: marge }}>
          <pre style={{ margin: 0, padding: '0.6em 0.8em', overflowX: 'auto', background: 'var(--o-s2)', borderRadius: 'min(12px, var(--o-radius, 12px))', fontFamily: MONO, fontSize: '90%' }}>
            <code>{bloc.texte}</code>
          </pre>
        </div>
      );
    default:
      return <p style={{ margin: marge }}><EnLigne noeuds={bloc.enfants} /></p>;
  }
}

export function RenduMarkdown({ texte }) {
  const blocs = useMemo(() => analyserMarkdown(texte), [texte]);
  return (
    <div style={{ wordBreak: 'break-word' }}>
      {blocs.map((b, i) => <Bloc key={i} bloc={b} premier={i === 0} />)}
    </div>
  );
}
