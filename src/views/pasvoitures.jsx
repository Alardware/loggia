/* Paramètres › Alertes : les appareils sortis des voitures (30/12, ADR 0443).
 *
 * « Ce n'est pas une voiture » se dit dans la popup de la voiture (`pasvoiture.jsx`). Un appareil sans position n'a ensuite plus de carte
 * à lui : sans cette liste, rien ne permettrait d'y revenir. Une rangée par appareil, sous « Voiture à brancher », et le geste qui l'y
 * remet ; rien quand il n'y en a pas, ni pour un appareil que Home Assistant n'a plus, ni pour un compte ordinaire : le serveur lui refuserait
 * ce geste, et la popup ne le lui montre pas non plus. `Rang` : la rangée de la mise en page (l'ordinateur
 * ou le téléphone). */
import { useState } from 'react';
import { tr, comparerTextes } from '../i18n.js';
import { cfgVal, compteOrdinaire, CLE_PAS_VOITURES, LOGGIA_INDEX } from '../state.js';
import { marquerPasVoiture } from '../pasvoiture.jsx';
import { btnDiscret } from './parcommun.jsx';

export default function PasVoitures({ Rang }) {
  const [, relire] = useState(0);
  if (compteOrdinaire()) return null;
  const table = cfgVal(CLE_PAS_VOITURES, null) || {};
  const nomDe = (d) => { const x = LOGGIA_INDEX && LOGGIA_INDEX.deviceMeta ? LOGGIA_INDEX.deviceMeta.get(d) : null; return (x && x.name) || null; };
  return Object.keys(table).filter(d => table[d] === true).map(d => ({ d, nom: nomDe(d) })).filter(x => x.nom)
    .sort((a, b) => comparerTextes(a.nom, b.nom)).map(({ d, nom }) => (
      <Rang key={d} ico="car" titre={nom} desc={tr('Vous avez dit que ce n’est pas une voiture.')}>
        <button type="button" onClick={() => marquerPasVoiture(d, false).then(() => relire(n => n + 1))} aria-label={tr('{nom} : c’est une voiture', { nom })} style={btnDiscret}>{tr('C’est une voiture')}</button>
      </Rang>
    ));
}
