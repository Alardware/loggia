/* La ligne de puissance d'une pièce (lot D, ADR 0406, C19) : « 2 prises allumées · 1,25 kW », à droite du titre
 * « Appareils de la pièce ». Chargée à la demande : la vue d'une pièce est au démarrage, ce calcul n'y est pas.
 * Rien quand aucune prise allumée ne mesure. La ligne suit ses capteurs de puissance à 10 W près (`useHass`, ses clés
 * « bruyantes ») : la vue de la pièce, elle, ne se redessine que quand ses appareils changent. */
import { trN } from './i18n.js';
import { fmtWatts } from './format.js';
import { priseDe, useHass } from './app/noyau.jsx';
import { puissancePiece } from './puissancepiece.js';

export default function PuissancePiece({ hass, ids }) {
  const S0 = (hass && hass.states) || {};
  const capteurs = [...new Set((ids || []).filter(id => id.indexOf('switch.') === 0).map(id => priseDe(S0, id).puissance).filter(Boolean))].sort();
  const vivant = useHass(capteurs, capteurs);
  const S = (vivant && vivant.states) || S0;
  const p = puissancePiece(ids, S, (id) => priseDe(S, id));
  if (!p) return null;
  return (
    <span data-puissance-piece="" style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
      {trN(p.n, '{n} prise allumée', '{n} prises allumées') + ' · ' + fmtWatts(p.watts)}
    </span>
  );
}
