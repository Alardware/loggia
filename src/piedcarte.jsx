/* ── Le bas des cartes larges (25/12, ADR 0421) ──
 *
 * Une carte de 184 px dont le texte tient en haut gardait la moitié basse vide. Trois façons de s'en servir, dans cet ordre, et
 * jamais deux à la fois :
 *  1. un appareil qu'on reconnaît à sa FORME montre son objet : le purificateur, la borne, le lave-linge, le sèche-linge ;
 *  2. une carte qui dit déjà un POURCENTAGE le montre aussi en barre : le filtre d'une fontaine, la batterie d'un vélo ;
 *  3. le reste montre sa JOURNÉE : quand le radiateur a chauffé, quand le chat est passé (journeecarte.js).
 * Quand il n'y a rien à dire, rien : une carte vide vaut mieux qu'un remplissage.
 *
 * Tout ici laisse filer le clic vers la surface de la carte (`pointerEvents: 'none'`). Chargé à la demande (cartes/pied.jsx).
 */
import borneBrancheeSombre from './assets/objets/borne-branchee-argent.webp';
import borneBrancheeClair from './assets/objets/borne-branchee-graphite.webp';
import borneLibreSombre from './assets/objets/borne-libre-argent.webp';
import borneLibreClair from './assets/objets/borne-libre-graphite.webp';
import lingeArretSombre from './assets/objets/linge-arret-argent.webp';
import lingeArretClair from './assets/objets/linge-arret-graphite.webp';
import lingeMarcheSombre from './assets/objets/linge-marche-argent.webp';
import lingeMarcheClair from './assets/objets/linge-marche-graphite.webp';
import purificateurArretSombre from './assets/objets/purificateur-arret-argent.webp';
import purificateurArretClair from './assets/objets/purificateur-arret-graphite.webp';
import purificateurMarcheSombre from './assets/objets/purificateur-marche-argent.webp';
import purificateurMarcheClair from './assets/objets/purificateur-marche-graphite.webp';
import { cvDomain } from './ui.jsx';
import { tr } from './i18n.js';
import { useHass } from './app/noyau.jsx';
import { hassQuiConnait } from './cartes/mesure.jsx';
import { useJourneeCarte, periodes, passages, bandeDuJour } from './journeecarte.js';

/* Argent sur un thème sombre, graphite sur un clair : la règle de la voiture (ADR 0392). La feuille n'en montre qu'une, et une
 * image cachée ne se télécharge pas : `loading` se pose AVANT `src`, sinon le navigateur part la chercher dès l'adresse connue. */
const OBJETS = {
  'borne-branchee': [borneBrancheeSombre, borneBrancheeClair],
  'borne-libre': [borneLibreSombre, borneLibreClair],
  'linge-arret': [lingeArretSombre, lingeArretClair],
  'linge-marche': [lingeMarcheSombre, lingeMarcheClair],
  'purificateur-arret': [purificateurArretSombre, purificateurArretClair],
  'purificateur-marche': [purificateurMarcheSombre, purificateurMarcheClair],
};

function Objet({ objet }) {
  const images = OBJETS[objet];
  if (!images) return null;
  return (
    <span aria-hidden="true" className="o-objet" data-vue={objet}>
      <img className="o-objet-sombre" loading="lazy" decoding="async" src={images[0]} alt="" draggable="false" />
      <img className="o-objet-clair" loading="lazy" decoding="async" src={images[1]} alt="" draggable="false" />
    </span>
  );
}

const PIED = { marginTop: 'auto', position: 'relative', pointerEvents: 'none' };

function Barre({ pct, couleur = 'var(--o-accent)' }) {
  const n = Math.max(0, Math.min(100, pct));
  return (
    <div aria-hidden="true" data-pied="barre" style={{ ...PIED, paddingTop: 10 }}>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--o-well)', overflow: 'hidden' }}>
        <div style={{ width: n + '%', height: '100%', borderRadius: 3, background: couleur }} />
      </div>
    </div>
  );
}

const PLEIN_HAUT = { position: 'absolute', top: 0, bottom: 0 };

/** « Aujourd'hui · 4 h 05 », et la bande de minuit à minuit : ce qui est passé, ce qui a tourné, et maintenant. */
function Jour({ hass, ids, dit = 'duree', compteur = false, actif, couleur = 'var(--o-accent)', className }) {
  // Elle s'abonne elle-même à ses entités : une vue ne redessine pas ses cartes pour un état qu'elle ne surveille pas.
  const { debut, maintenant, points } = useJourneeCarte(hassQuiConnait(useHass(ids), hass, ids[0]), ids);
  const liste = ids.flatMap(id => (points[id] ? (compteur ? passages(points[id], { debut }) : periodes(points[id], { debut, maintenant, actif })) : []))
    .sort((a, b) => a[0] - b[0]);
  const b = bandeDuJour(liste, { debut, maintenant, dit });
  if (!b) return null;
  return (
    <div data-pied="jour" className={className} style={{ ...PIED, paddingTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 11, fontWeight: 700, lineHeight: '13px', color: 'var(--o-text3)' }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tr('Aujourd’hui')}</span>
        <span style={{ marginLeft: 'auto', flexShrink: 0, color: 'var(--o-text2)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{b.texte}</span>
      </div>
      <div aria-hidden="true" style={{ position: 'relative', height: 14, marginTop: 7, borderRadius: 5, overflow: 'hidden', background: 'color-mix(in srgb, var(--o-s1) 45%, transparent)' }}>
        <i style={{ ...PLEIN_HAUT, left: 0, width: b.la + '%', background: 'var(--o-s1)' }} />
        {b.creneaux.map(c => <i key={c.x} data-creneau="" style={{ ...PLEIN_HAUT, left: c.x + '%', width: c.l + '%', borderRadius: 3, background: couleur }} />)}
        <i style={{ ...PLEIN_HAUT, left: 'calc(' + b.la + '% - 1px)', width: 2, background: 'var(--o-text)' }} />
      </div>
    </div>
  );
}

/* La carte ordinaire (`RoomGenericCard`) : ce qui TOURNE compte sa durée ; ce qui se PRODUIT — un mouvement, une vibration — dit
 * sa dernière heure. Une serrure, une sirène, une caméra, une date, un capteur de danger ou de connexion n'ont pas de bande : ce
 * qu'ils ont à dire est déjà sur la carte. */
const TOURNE = ['switch', 'input_boolean', 'fan', 'humidifier'];
const BINAIRES = {
  running: 'duree', heat: 'duree', light: 'duree', battery_charging: 'duree',
  motion: 'heure', occupancy: 'heure', presence: 'heure', moving: 'heure', vibration: 'heure', sound: 'heure',
};

/** Ce que montre le bas d'une carte ordinaire : `{ pct }`, `{ dit }` ou null. */
export function piedOrdinaire(id, st) {
  const dom = cvDomain(id), a = (st && st.attributes) || {};
  if (dom === 'sensor') {
    const n = a.unit_of_measurement === '%' ? parseFloat(st.state) : NaN;
    return n >= 0 && n <= 100 ? { pct: n } : null;
  }
  if (TOURNE.indexOf(dom) >= 0) return { dit: 'duree' };
  if (dom === 'binary_sensor') return a.device_class ? (BINAIRES[a.device_class] ? { dit: BINAIRES[a.device_class] } : null) : { dit: 'heure' };
  return null;
}

export default function Pied({ objet = null, pct = null, couleur, jour = null, entite = null, hass, dit, compteur, actif, className }) {
  if (objet) return <Objet objet={objet} />;
  if (pct != null) return <Barre pct={pct} couleur={couleur} />;
  if (jour) return jour.length ? <Jour hass={hass} ids={jour} dit={dit} compteur={compteur} actif={actif} couleur={couleur} className={className} /> : null;
  const st = entite && hass && hass.states ? hass.states[entite] : null;
  const p = st ? piedOrdinaire(entite, st) : null;
  if (!p) return null;
  return p.pct != null ? <Barre pct={p.pct} /> : <Jour hass={hass} ids={[entite]} dit={p.dit} />;
}
