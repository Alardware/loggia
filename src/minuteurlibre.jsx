/* « Autre durée » du minuteur d'une lampe, d'une prise ou d'un interrupteur (24/12, audit des utilisateurs, U15 ; ADR 0418).
 *
 * La télé avait déjà une durée libre (`PanneauMinuteur`, fichemedia.jsx) ; la lampe n'offrait que quatre durées fixes. Le
 * réglage est le même — de 5 min à 4 h, de 5 en 5, les mêmes mots —, et le serveur prend toute durée d'une minute à un jour
 * (`prolonger`, minuteurs.py). Il se pose dans la grille des durées, sur toute sa largeur ; il se ferme de lui-même quand le
 * minuteur part : la fiche ne montre plus que lui. */
import { useState } from 'react';
import { tr } from './i18n.js';
import { Fi } from './ui.jsx';
import { dureePrise } from './prises.js';
import { AUTRE_DUREE } from './minuteurmedia.js';

/** La durée d'un appui de plus (`sens` 1) ou de moins (-1), entre les bornes. */
export const dureeSuivante = (minutes, sens) => Math.min(AUTRE_DUREE.max, Math.max(AUTRE_DUREE.min, minutes + sens * AUTRE_DUREE.pas));

const LIGNE = { gridColumn: '1 / -1' };
// 44 px sous le doigt ; le gris doux des autres puces, et le bleu plein de ce qui est choisi.
const BOUTON = (peut, choisi = false) => ({ height: 44, padding: '0 12px', borderRadius: 10, border: 'none', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
  display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: peut ? 1 : 0.4, cursor: peut ? 'pointer' : 'default',
  background: choisi ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: choisi ? '#fff' : 'var(--o-text1)' });

/** `peut` : l'appareil est allumé ; `libre` : aucun appel en vol ; `onDemarrer(minutes)`. */
export function AutreDuree({ peut, libre, onDemarrer }) {
  const [ouvert, setOuvert] = useState(false);
  const [minutes, setMinutes] = useState(AUTRE_DUREE.depart);
  const montre = ouvert && peut;
  const inerte = (ok) => (ok ? undefined : true);
  const pas = (sens, icone, mot) => {
    const suivante = dureeSuivante(minutes, sens);
    const bouge = suivante !== minutes;
    return <button type="button" aria-label={mot} aria-disabled={inerte(bouge)} onClick={() => setMinutes(suivante)}
      style={{ ...BOUTON(bouge), width: 44, padding: 0, flexShrink: 0 }}><Fi i={icone} size={16} /></button>;
  };
  return (<>
    <button type="button" aria-expanded={montre} aria-disabled={inerte(peut && libre)} onClick={() => { if (peut && libre) setOuvert(!ouvert); }}
      style={{ ...BOUTON(peut && libre, montre), ...LIGNE }}>{tr('Autre durée')}</button>
    {/* −, la durée, +, « Démarrer ». Sur un écran étroit, « Démarrer » passe à la ligne plutôt que de déborder. */}
    {montre && (
      <div data-autre-duree="" style={{ ...LIGNE, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        {pas(-1, 'minus-small', tr('{n} min de moins', { n: AUTRE_DUREE.pas }))}
        <span aria-live="polite" style={{ minWidth: 64, textAlign: 'center', fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{dureePrise(minutes)}</span>
        {pas(1, 'plus-small', tr('{n} min de plus', { n: AUTRE_DUREE.pas }))}
        <button type="button" aria-disabled={inerte(libre)} onClick={() => { if (libre) onDemarrer(minutes); }}
          style={{ ...BOUTON(libre, true), marginLeft: 'auto', padding: '0 18px' }}>{tr('Démarrer')}</button>
      </div>
    )}
  </>);
}
