/* Les puces du filtre des rappels (ADR 0401, M16) : une par liste, sur UNE ligne qui défile quand elle est longue ; la choisie
 * en bleu plein, comme toute puce choisie de Loggia. Chargé à la demande : la rangée n'existe qu'avec deux listes ou plus. */
import { tr } from './i18n.js';

export default function PucesListes({ rangs, filtre, onChoisir }) {
  return (
    <div role="group" aria-label={tr('Liste')} style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -2px', padding: '0 2px', scrollbarWidth: 'none' }}>
      {[{ id: '', nom: tr('Toutes'), rgb: '' }, ...rangs].map(l => {
        const on = filtre === l.id;
        return (
          <button key={l.id || 'toutes'} type="button" aria-pressed={on} onClick={() => onChoisir(l.id)}
            style={{ flexShrink: 0, maxWidth: 160, minHeight: 32, padding: '0 12px', borderRadius: 999, cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700,
              display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              border: on ? 'none' : 'var(--o-bw,1px) solid var(--o-bd2)', background: on ? 'var(--o-accent-fond)' : 'transparent', color: on ? '#fff' : 'var(--o-text1)' }}>
            {l.rgb && <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: on ? '#fff' : 'rgb(' + l.rgb + ')' }} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.nom}</span>
          </button>
        );
      })}
    </div>
  );
}
