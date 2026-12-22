/* « C'est une cuve » : la jauge d'une cuve que Loggia ne reconnaît pas seule, dans la fiche du capteur (lot C2, ADR 0414 ; M4).
 *
 * Une cuve se reconnaît à son volume stocké (classe `volume_storage`). Deux jauges ne le disent pas : un capteur de DISTANCE en mm ou en
 * cm — il mesure la hauteur du liquide — et un capteur en POURCENTAGE sans classe. Un administrateur le dit ici, une fois ; pour une
 * distance il écrit aussi la hauteur de la cuve pleine, et le pourcentage vaut le niveau ÷ cette hauteur. La cuve a ensuite la même carte,
 * la même popup et le même rail qu'une cuve reconnue, et le serveur la surveille comme elle (alerte « presque vide » sur le téléphone).
 *
 * Le choix vit dans la clé commune `loggia_cuves`, avec le délai de livraison (cuves.js : les deux formes se lisent). Réservé aux
 * administrateurs, comme le serveur ; la proposition n'apparaît que pour un capteur qui peut en être une — jamais une batterie, une
 * humidité, ni rien dont la classe dit autre chose — et qui a un appareil. Chargée avec la fiche du capteur, jamais au démarrage. */
import { useState } from 'react';
import { tr } from './i18n.js';
import { RondBascule } from './ui.jsx';
import { ChampNombre } from './views/presence.jsx';
import { cfgVal, cfgSet, compteOrdinaire, LOGGIA_INDEX } from './state.js';
import { CLE_CUVES, reglageCuve, formeDeCuve, avecCuve, avecHauteur, sansCuve } from './cuves.js';
import { railBascule } from './cartes/briques.jsx';
import { RANGEE_SERREE, EN_BOUTON, TITRE, SOUS } from './fichekit.js';
import { filet } from './fichecommune.jsx';

/** Les entités de l'appareil de `id` (hors elle-même) : de quoi voir qu'il porte déjà un volume stocké ou une autre jauge désignée. */
function voisines(deviceId, id) {
  const sortie = [];
  const t = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
  if (t && typeof t.forEach === 'function') t.forEach((m, x) => { if (m && m.deviceId === deviceId && x !== id) sortie.push([x, m]); });
  return sortie;
}

export default function ReglageCuve({ hass, id }) {
  const [table, setTable] = useState(() => cfgVal(CLE_CUVES, null));
  const st = hass && hass.states ? hass.states[id] : null;
  const meta = (LOGGIA_INDEX && LOGGIA_INDEX.entityMeta && LOGGIA_INDEX.entityMeta.get(id)) || null;
  if (compteOrdinaire(hass) || !meta || !meta.deviceId) return null;
  const appareil = meta.deviceId;
  const moi = reglageCuve(table, appareil);
  const designee = moi.mesure === id;
  const forme = formeDeCuve(id, st, meta);
  // Une autre jauge déjà désignée sur cet appareil, ou un volume stocké qui fait déjà de lui une cuve : rien à proposer ici.
  const autres = voisines(appareil, id);
  const classeDe = (x, m) => (((hass && hass.states && hass.states[x]) || {}).attributes || {}).device_class || m.deviceClass;
  const dejaCuve = autres.some(([x, m]) => (classeDe(x, m) === 'volume_storage' && String(x).indexOf('sensor.') === 0));
  if (!designee && (!forme || dejaCuve || moi.mesure)) return null;

  const ecrire = (fonction, suivante) => {
    const avant = table;
    setTable(suivante);
    cfgSet({ [CLE_CUVES]: fonction }).then((issue) => { if (issue === false) setTable(avant); });
  };
  const unite = (st && st.attributes && st.attributes.unit_of_measurement) || moi.unite || 'mm';
  const distance = designee ? !!moi.unite : forme === 'distance';
  const basculer = () => (designee
    ? ecrire((brut) => sansCuve(brut, appareil), sansCuve(table, appareil))
    : ecrire((brut) => avecCuve(brut, appareil, id, distance ? unite : null), avecCuve(table, appareil, id, distance ? unite : null)));
  const ligne = { ...RANGEE_SERREE, borderTop: filet(1) };

  return (
    <>
      <button type="button" role="switch" aria-checked={designee} aria-label={tr('C’est une cuve')} onClick={basculer} style={{ ...ligne, ...EN_BOUTON }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={TITRE}>{tr('C’est une cuve')}</span>
          <span style={SOUS}>{distance
            ? tr('Cette distance est la hauteur du liquide : Loggia en fait une cuve, avec sa carte, le temps qu’il reste et l’alerte « presque vide ».')
            : tr('Ce pourcentage est le niveau de la cuve : Loggia en fait une cuve, avec sa carte, le temps qu’il reste et l’alerte « presque vide ».')}</span>
        </span>
        <span aria-hidden="true" style={railBascule(designee)}><RondBascule on={designee} /></span>
      </button>
      {designee && distance && (
        <div style={{ ...ligne, flexWrap: 'wrap' }}>
          <span style={{ ...TITRE, flex: 1, minWidth: 0 }}>{tr('Hauteur de la cuve pleine')}</span>
          <ChampNombre nom={tr('Hauteur de la cuve pleine, en {u}', { u: moi.unite })} valeur={moi.hauteur > 0 ? moi.hauteur : ''} min={0} max={100000}
            onValide={(n) => ecrire((brut) => avecHauteur(brut, appareil, n), avecHauteur(table, appareil, n))} style={{ width: 84 }} />
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{moi.unite}</span>
          {!(moi.hauteur > 0) && <span style={{ ...SOUS, flexBasis: '100%', marginTop: 0 }}>{tr('Sans cette hauteur, Loggia ne peut pas calculer le niveau.')}</span>}
        </div>
      )}
    </>
  );
}
