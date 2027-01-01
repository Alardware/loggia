/* ── La voiture, la litière, la fontaine : leurs coquilles (chantier du 20/11, A11 et A12 ; ADR 0386) ──
 *
 * Chargées à la demande elles aussi (`CarteCompose`, `FicheCompose` ; appareils/fiches.jsx), comme pour la borne
 * (`eauborne.jsx`) : l'adresse des morceaux — la voiture (`voiture.jsx`), la litière et la fontaine (`animaux.jsx`), la carte
 * et la popup de chacun —, le `hass` vivant de leurs entités, et un repli de la même taille le temps qu'ils arrivent. Une
 * maison sans voiture ni animal n'en télécharge rien.
 *
 * Ce ne sont pas des entités : ce sont des APPAREILS que la découverte a reconnus (`composesDe`, composes.js). Leur carte se
 * pose sous la clé `obj:app:<appareil>`, dans Objets comme dans une pièce ou en favori.
 */
import { Suspense, useEffect, useState } from 'react';
import { SqueletteFiche, Attente } from '../squelettes.jsx';
import { lazyRecharge } from '../recharge.js';
import { BottomSheet } from '../ui.jsx';
import { LOGGIA_INDEX, getHass, estTraceur, pasUneVoiture } from '../state.js';
import { useHass } from '../app/noyau.jsx';
import { hassQuiConnait } from './mesure.jsx';
import { RM_CARD, GlypheCarte } from './briques.jsx';
import { FicheAppareil } from '../appareils/fiches.jsx';
import { composesDe, entitesCompose, nomGenre } from '../composes.js';
import { CLE_COMPOSE } from '../composesboot.js';

const morceau = (charger, nom) => lazyRecharge(() => charger().then(m => ({ default: m[nom] })));
const voiture = () => import('../voiture.jsx');
const animaux = () => import('../animaux.jsx');
const CarteAnimal = morceau(animaux, 'CarteAnimal');
const FicheAnimal = morceau(animaux, 'FicheAnimal');
// La cuve et l'imprimante (lot C, M4 et M13 ; ADR 0405) : un seul morceau pour les deux (`reserves.jsx`).
const reserves = () => import('../reserves.jsx');
const CarteReserve = morceau(reserves, 'CarteReserve');
const FicheReserve = morceau(reserves, 'FicheReserve');
// L'électroménager connecté (lot G, M1 ; ADR 0409) : son morceau à lui, lecture seule.
const electro = () => import('../electromenager.jsx');
const CarteElectro = morceau(electro, 'CarteElectro');
const FicheElectro = morceau(electro, 'FicheElectro');
const CARTES = { voiture: morceau(voiture, 'CarteVoiture'), litiere: CarteAnimal, fontaine: CarteAnimal, cuve: CarteReserve, imprimante: CarteReserve, electromenager: CarteElectro };
const FICHES = { voiture: morceau(voiture, 'FicheVoiture'), litiere: FicheAnimal, fontaine: FicheAnimal, cuve: FicheReserve, imprimante: FicheReserve, electromenager: FicheElectro };

/** L'appareil composé que désigne une clé `obj:app:<appareil>`, ou null. */
function composeDeCle(cle, S = null) {
  const appareil = String(cle || '').slice(CLE_COMPOSE.length);
  return composesDe(LOGGIA_INDEX, S || (getHass() || {}).states || {}).find(c => c.appareil === appareil) || null;
}
/* Un collier GPS, un sac, un vélo passait pour une voiture jusqu'au 25/12 (ADR 0422) ; un administrateur en sort encore un d'un geste
 * (« Ce n'est pas une voiture », ADR 0443). La carte qu'on avait posée dans une pièce ou en favori garde sa place et son nom : elle
 * devient celle du traceur, et ouvre sa popup. */
const CarteTraceur = lazyRecharge(() => import('../cartetraceur.jsx'));
const FicheTraceur = lazyRecharge(() => import('../fichetraceur.jsx'));
function traceurDeCle(cle) {
  const appareil = String(cle || '').slice(CLE_COMPOSE.length), table = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
  if (!appareil || !table) return null;
  for (const [id, m] of table) if (m && m.deviceId === appareil && !m.hidden && !m.disabled && estTraceur(id)) return id;
  return null;
}
// La case vide tient le squelette de la page au démarrage (`Attente`) : la carte n'apparaît pas vide sous les yeux.
const repli = (chip) => <div className="o-rmcard" style={chip ? { height: '100%' } : RM_CARD}><Attente /></div>;

/** La carte d'un appareil composé, large ou compacte (`chip`) — rien quand la découverte ne le connaît plus, sauf un traceur. */
export function CarteCompose({ cle, hass, label = null, onOpen = null, chip = false }) {
  const c = composeDeCle(cle, hass && hass.states);
  const cles = entitesCompose(c);
  const H = hassQuiConnait(useHass(cles), hass, cles[0]);
  if (!c) {
    const traceur = traceurDeCle(cle);
    return traceur ? <Suspense fallback={repli(chip)}><CarteTraceur id={traceur} hass={hass} nom={label} chip={chip} onOpen={onOpen} /></Suspense> : null;
  }
  const Carte = CARTES[c.genre];
  return <Suspense fallback={repli(chip)}><Carte c={c} hass={H} nom={label || c.nom || nomGenre(c.genre)} chip={chip} onOpen={onOpen} Glyphe={GlypheCarte} /></Suspense>;
}

/** La popup d'un appareil composé, et la fiche universelle de l'appareil par-dessus (« L'appareil »). */
export function FicheCompose({ cle, hass, onClose }) {
  const c = composeDeCle(cle, hass && hass.states);
  const cles = entitesCompose(c);
  const H = hassQuiConnait(useHass(cles), hass, cles[0]);
  const [fiche, setFiche] = useState(null);
  const traceur = c ? null : traceurDeCle(cle);
  // Sorti des voitures, sans position : plus rien à montrer, la popup se ferme au lieu de rester ouverte et vide.
  const vide = !c && !traceur && pasUneVoiture(String(cle || '').slice(CLE_COMPOSE.length));
  useEffect(() => { if (vide && onClose) onClose(); }, [vide]); // eslint-disable-line react-hooks/exhaustive-deps -- `onClose` est neuf à chaque rendu : seul le passage à « vide » ferme.
  if (!c) {
    return traceur ? <Suspense fallback={null}><FicheTraceur id={traceur} hass={hass} onClose={onClose} /></Suspense> : null;
  }
  const FicheComposeContent = FICHES[c.genre];
  return (
    // La voiture a sa feuille À ONGLETS (ADR 0392) : hauteur fixe, comme le robot — elle ne saute pas d'un onglet à l'autre.
    <BottomSheet onClose={onClose} onglets={c.genre === 'voiture'}>
      {() => (<>
        <Suspense fallback={<SqueletteFiche hauteur={260} />}>
          <FicheComposeContent c={c} hass={H} nom={c.nom || nomGenre(c.genre)} onFiche={setFiche} Glyphe={GlypheCarte} />
        </Suspense>
        {fiche && <FicheAppareil id={fiche} hass={H} onClose={() => setFiche(null)} />}
      </>)}
    </BottomSheet>
  );
}
