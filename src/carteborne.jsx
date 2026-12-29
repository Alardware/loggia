/* ── La carte de la borne de recharge (chantier G3, E3 ; ADR 0302) ──────────
 *
 * Chargée à la demande (`CarteBorne`, cartes/eauborne.jsx) : une maison sans
 * borne n'en télécharge rien. Le gabarit des cartes IoT (`o-gabarit`) :
 *  - LARGE (184) : la plaque en haut, la PUISSANCE nommée dans le coin pendant
 *    la charge ; le nom et la phrase (« En charge », « Branchée », « En pause »,
 *    « Débranchée ») dessous, et la borne dessinée en bas à droite, son câble
 *    parti vers la voiture dès qu'elle est branchée (ADR 0421). Pas de
 *    commande : la pause, la reprise et le courant se règlent dans la popup,
 *    qui demande avant d'agir ;
 *  - ÉTROITE (1c) : la plaque et la puissance en haut, le nom, la phrase ;
 *  - COMPACTE (88) : la plaque, le nom, la phrase, la puissance à droite.
 * Le vert de la charge, le gris au repos ; quand elle se tait, la plaque grise et la phrase rouge
 * (« Indisponible depuis 14:20 », la règle de la lumière ; audit du 12/11, lot 4, E24).
 */
import { Fi, Surface, nomCarte } from './ui.jsx';
import { tr, locale } from './i18n.js';
import { quandLumiere } from './lumieres.js';
import { fmtWatts } from './format.js';
import { LISERE } from './styles.js';
import { RM_CARD_HAUT, RM_GAUCHE, RM_ICO, RM_MILIEU, RM_NAME, RM_SUB } from './cartes/briques.jsx';
import { ChiffreNomme, ChiffreNommeHaut } from './cartes/robot.jsx';
import { SURF_CARTE, lavisCarte } from './app/noyau.jsx';
import { vueBorne } from './bornevue.js';
import { PiedCarte } from './cartes/pied.jsx';

const Sans = ({ children }) => children;
/** « 7,2 » kW, ou des watts sous le kilowatt : le chiffre et son unité, séparés pour la carte. */
const chiffreDe = (w) => (w >= 1000 ? [(Math.round(w / 100) / 10).toLocaleString(locale(), { maximumFractionDigits: 1 }), 'kW'] : [String(Math.round(w)), 'W']);

export default function CarteBorneContenu({ borne, hass, nom = null, chip = false, onOpen = null, Glyphe = Sans }) {
  const S = (hass && hass.states) || {};
  const vue = vueBorne({ borne, S, nom });
  if (!vue) return null;
  /* Muette, la règle de la lumière (`phraseLumiere`, lumieres.js ; audit du 12/11, lot 4, E24) : « Indisponible depuis 14:20 »,
   * en rouge — depuis que la DERNIÈRE de ses entités s'est tue ; sans heure lisible, « Indisponible ». La carte seule : la popup
   * garde ce que `vueBorne` lui dit. */
  const tues = vue.mort ? [borne.puissance, borne.prise, borne.statut].map(x => (x && S[x] ? Date.parse(S[x].last_changed || '') : NaN)).filter(Number.isFinite) : [];
  const depuis = tues.length ? quandLumiere(Math.max(...tues)) : null;
  const v = vue.mort ? { ...vue, phrase: { texte: depuis ? tr('Indisponible depuis {h}', { h: depuis }) : tr('Indisponible'), encre: 'var(--o-bad)' } } : vue;
  const id = borne.puissance;
  const [fond, encre] = v.plaque;
  const charge = v.etat === 'charge' && v.watts != null;
  const [c, u] = charge ? chiffreDe(v.watts) : [null, null];
  const label = nomCarte(v.nom, v.phrase.texte, charge ? fmtWatts(v.watts) : null);
  const fondCarte = charge ? lavisCarte('var(--o-ok-rgb)', .12, .03) : SURF_CARTE;
  const plaque = (style, taille) => <span className={chip ? 'o-cvico' : undefined} style={style}><Glyphe id={id} size={taille}><Fi i="charging-station" size={taille} /></Glyphe></span>;
  if (chip) {
    return (
      <div className={'o-piece o-cvdense' + (v.mort ? ' o-panne' : '')}
        style={{ position: 'relative', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '12px 14px', borderRadius: 'var(--o-radius,18px)', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE, boxShadow: 'var(--o-shadow,0 10px 26px rgba(0,0,0,.3))' }}>
        {onOpen && <Surface onClick={onOpen} label={label} />}
        <div className="o-cvrow" style={{ display: 'flex', alignItems: 'center' }}>
          {plaque({ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: fond, color: encre }, 15)}
          <div className="o-cvtxt">
            <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.nom}</div>
            <div style={{ fontSize: 12, fontWeight: 500, color: v.phrase.encre, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.phrase.texte}</div>
          </div>
          {charge && <span className="o-cvmesure" style={{ fontSize: 13, fontWeight: 800, flexShrink: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--o-text)' }}>{fmtWatts(v.watts)}</span>}
        </div>
      </div>
    );
  }
  return (
    <div className={'o-rmcard o-gabarit' + (v.mort ? ' o-panne' : '')} data-borne="" data-objet={v.mort ? undefined : 'borne'}
      style={{ ...RM_CARD_HAUT, position: 'relative', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE }}>
      {onOpen && <Surface onClick={onOpen} label={label} />}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        {plaque(RM_ICO(fond, encre), 17)}
        {charge && <ChiffreNommeHaut v={c} u={u} nom={tr('Puissance')} />}
        {/* Le chiffre d'une carte large est ici dans le COIN, comme sur la voiture (ADR 0420) : le bas est à la borne. */}
        {charge && <span data-coin="" className="o-seul-large" style={{ display: 'flex', alignItems: 'flex-start', height: 38, flexShrink: 0 }}><ChiffreNomme v={c} u={u} nom={tr('Puissance')} /></span>}
      </div>
      {/* Le nom 14 px sous la plaque, comme sur toutes les cartes (audit du 12/11, `RM_MILIEU`) : 10 partout le posait 4 px plus haut
        * que celui d'une lumière ; la carte étroite garde ses 10 (`--o-milieu-haut`). Sa colonne reste en haut (`RM_GAUCHE`). */}
      <div style={RM_MILIEU}>
        <div style={RM_GAUCHE}>
          <div className="o-gab-nom" style={{ ...RM_NAME, fontSize: 15 }}>{v.nom}</div>
          <div className="o-gab-phrase" style={{ ...RM_SUB, color: v.phrase.encre, '--o-n': Math.max(1, v.phrase.texte.length) }}>{v.phrase.texte}</div>
        </div>
      </div>
      {!v.mort && <PiedCarte objet={['charge', 'pause', 'branchee'].indexOf(v.etat) >= 0 ? 'borne-branchee' : 'borne-libre'} />}
    </div>
  );
}
