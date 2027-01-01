/* « Autre durée » du minuteur d'une lampe, d'une prise, d'un interrupteur ou d'un lecteur (24/12, audit des utilisateurs, U15 ;
 * ADR 0418), et ce qu'on voit de lui pendant qu'il tourne.
 *
 * De 5 min à 4 h, sur un arc (31/12, ADR 0445 ; arcduree.jsx) ; le serveur prend toute durée d'une minute à un jour (`prolonger`,
 * minuteurs.py). Le réglage se pose dans la grille des durées, sur toute sa largeur ; il se ferme de lui-même quand le minuteur
 * part : la fiche ne montre plus que lui, l'arc qui se vide. */
import { useState } from 'react';
import { tr } from './i18n.js';
import { heureCourte } from './format.js';
import { useHorloge } from './prisesetat.js';
import { AUTRE_DUREE } from './minuteurmedia.js';
import { ArcDuree, ArcReste } from './arcduree.jsx';

const LIGNE = { gridColumn: '1 / -1' };
// 44 px sous le doigt ; le gris doux des autres puces, et le bleu plein de ce qui est choisi.
const BOUTON = (choisi, peut) => ({ height: 44, padding: '0 12px', borderRadius: 10, border: 'none', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
  display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: peut ? 1 : 0.4, cursor: peut ? 'pointer' : 'default',
  background: choisi ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: choisi ? '#fff' : 'var(--o-text1)' });

/** Ce que fait la fin, avec les mots de l'appareil : « S’éteint à 22:40 » par défaut. */
const extinction = (fin) => tr('S’éteint à {h}', { h: heureCourte(fin) });

/**
 * `peut` : l'appareil est allumé ; `libre` : aucun appel en vol ; `onDemarrer(minutes)`. `finDe(ms)` : la fin dite avec les mots de
 * l'appareil. `style(choisi, peut)` et `large` : la puce, quand ses voisines en ont un autre (la fiche d'un lecteur). `maintenant` :
 * l'heure des tests.
 */
export function AutreDuree({ peut, libre, onDemarrer, finDe = extinction, style = BOUTON, large = '1 / -1', maintenant = null }) {
  const [ouvert, setOuvert] = useState(false);
  const [minutes, setMinutes] = useState(AUTRE_DUREE.depart);
  const montre = ouvert && peut;
  const inerte = (ok) => (ok ? undefined : true);
  // L'heure de fin avance avec l'heure qu'il est.
  useHorloge(montre && maintenant == null, 5000);
  const fin = (maintenant == null ? Date.now() : maintenant) + minutes * 60000;
  return (<>
    <button type="button" aria-expanded={montre} aria-disabled={inerte(peut && libre)} onClick={() => { if (peut && libre) setOuvert(!ouvert); }}
      style={{ ...style(montre, peut && libre), gridColumn: large }}>{tr('Autre durée')}</button>
    {montre && (
      <div data-autre-duree="" style={LIGNE}>
        <ArcDuree minutes={minutes} fin={finDe(fin)} onChoisir={setMinutes} />
        <button type="button" aria-disabled={inerte(libre)} onClick={() => { if (libre) onDemarrer(minutes); }}
          style={{ ...style(true, libre), width: '100%' }}>{tr('Démarrer')}</button>
      </div>
    )}
  </>);
}

/** Le minuteur qui tourne : l'arc se vide. `fin` et `maintenant` en ms ; `dit` : « S’éteint à 22:40 » ; `phrase` : la même, avec le
 *  temps qui reste, pour un lecteur d'écran. */
export function MinuteurEnMarche({ fin, maintenant, dit = extinction(fin), phrase }) {
  return <ArcReste reste={fin - maintenant} fin={dit} phrase={phrase} />;
}
