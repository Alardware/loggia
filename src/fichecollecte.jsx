/* ── La feuille des prochains passages (ADR 0401, C11) ──────────────────────
 *
 * Ouverte par un appui sur le bandeau de la collecte, chargée à ce moment-là. Une ligne par famille de bac : sa teinte, son nom
 * tel que la commune l'écrit, et le jour — Aujourd'hui, Demain, Après-demain, Dans N jours. */
import { useMemo } from 'react';
import { tr } from './i18n.js';
import { BottomSheet, CroixFeuille, NomFeuille } from './ui.jsx';
import { plateformeDe } from './state.js';
import { passagesParBac, FENETRE_PASSAGES } from './passagescollecte.js';

export default function FicheCollecte({ source, evenements, etats, onClose }) {
  const lignes = useMemo(() => {
    const wcs = new Set((source.capteurs || []).filter(id => plateformeDe(id) === 'waste_collection_schedule'));
    return passagesParBac({ ...source, evenements, etats, wcs });
  }, [source, evenements, etats]);
  const quand = (j) => (j === 0 ? tr('Aujourd’hui') : j === 1 ? tr('Demain') : j === 2 ? tr('Après-demain') : tr('Dans {n} jours', { n: j }));
  return (
    <BottomSheet onClose={onClose}>
      {() => (<>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <NomFeuille><div style={{ flex: 1, minWidth: 0, fontSize: 17, fontWeight: 800 }}>{tr('Prochains passages')}</div></NomFeuille>
          <CroixFeuille />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {lignes.map(l => (
            <div key={l.cle} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)' }}>
              <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: '50%', flexShrink: 0, background: 'rgb(' + l.rgb + ')' }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.nom}</span>
              <span style={{ fontSize: 12.5, color: 'var(--o-text2)', flexShrink: 0 }}>{quand(l.jours)}</span>
            </div>
          ))}
          {!lignes.length && (
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--o-s2)', fontSize: 12.5, color: 'var(--o-text2)' }}>{tr('Aucun passage dans les {n} prochains jours.', { n: FENETRE_PASSAGES })}</div>
          )}
        </div>
      </>)}
    </BottomSheet>
  );
}
