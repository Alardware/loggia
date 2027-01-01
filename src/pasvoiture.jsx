/* « Ce n'est pas une voiture » : l'appareil que Loggia a pris pour une voiture à tort (30/12, ADR 0443 ; suite de l'ADR 0422).
 *
 * Loggia reconnaît une voiture à ce qu'elle publie : une distance, et ce qu'une voiture est seule à avoir. Un vélo ou une trottinette
 * électrique publie parfois la même chose — un compteur, une autonomie, un antivol — et prenait la carte d'une voiture, avec l'alerte
 * « Voiture à brancher ». Rien dans ses entités ne le trahit : c'est donc un administrateur qui le dit, une fois, au bas de la popup de
 * la voiture. L'appareil redevient ordinaire : la carte d'un traceur s'il donne sa position, sinon celle de sa première commande ou de
 * ses mesures, sa pile parmi les autres, et plus d'alerte (le serveur lit la même clé, `appareils_alertes.py`).
 *
 * On revient en arrière de trois façons : « Annuler », cinq secondes ; la même rangée dans la popup du traceur ; et, pour un appareil
 * qui n'a plus de carte, Paramètres › Alertes. Le choix vit dans la clé commune `loggia_pas_voitures`, `{ appareil: true }`, réservée
 * aux administrateurs, comme le serveur. Chargé avec ces fiches, jamais au démarrage. */
import { tr } from './i18n.js';
import { RondBascule } from './ui.jsx';
import { cfgSet, compteOrdinaire, pasUneVoiture, CLE_PAS_VOITURES } from './state.js';
import { annulable } from './annuler.js';
import { railBascule } from './cartes/briques.jsx';
import { RANGEE_SERREE, EN_BOUTON, TITRE, SOUS } from './fichekit.js';
import { filet } from './fichecommune.jsx';

/** Retient, ou oublie, que cet appareil n'est pas une voiture ; les autres ne bougent pas. */
export const marquerPasVoiture = (appareil, oui) => cfgSet({ [CLE_PAS_VOITURES]: (avant) => {
  const table = { ...(avant && typeof avant === 'object' && !Array.isArray(avant) ? avant : {}) };
  if (oui) table[appareil] = true; else delete table[appareil];
  return table;
} });

/** La rangée d'une popup : dans celle d'une voiture, et dans celle d'un traceur qu'on a sorti des voitures. */
export default function ReglagePasVoiture({ hass, appareil, nom, rangee = RANGEE_SERREE }) {
  if (!appareil || compteOrdinaire(hass)) return null;
  const on = pasUneVoiture(appareil);
  // Le bandeau part une fois l'écriture faite : un refus du serveur se dit déjà, et n'a rien à annuler.
  const basculer = () => marquerPasVoiture(appareil, !on).then((issue) => {
    if (issue !== false) annulable(on ? tr('{nom} est de nouveau une voiture', { nom }) : tr('{nom} n’est plus une voiture', { nom }), () => {}, () => marquerPasVoiture(appareil, on));
  });
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={tr('Ce n’est pas une voiture')} onClick={basculer} style={{ ...rangee, ...EN_BOUTON, borderTop: filet(1) }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={TITRE}>{tr('Ce n’est pas une voiture')}</span>
        <span style={SOUS}>{tr('Un vélo, une trottinette : Loggia en fait un appareil ordinaire, et ne rappelle plus de le brancher.')}</span>
      </span>
      <span aria-hidden="true" style={railBascule(on)}><RondBascule on={on} /></span>
    </button>
  );
}
