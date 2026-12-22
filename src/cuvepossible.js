/* ── Ce qui peut être une cuve (lot C2, ADR 0414) ──
 *
 * Séparé de `cuves.js` pour qu'Objets, chargé au démarrage, n'emporte que ces quelques lignes : quel capteur un administrateur peut
 * désigner comme cuve, et lequel a sa carte dans Objets › Capteurs pour y arriver. Pur : ni React ni Home Assistant. */

/** Une distance se lit en millimètres ou en centimètres ; ce qu'il faut pour la ramener au millimètre. */
export const UNITES_DISTANCE = { mm: 1, cm: 10 };

/**
 * Le capteur `id` peut-il être désigné comme cuve ? 'distance' (mm ou cm, classe `distance`), 'pourcentage' (% sans classe, hors
 * catégorie de diagnostic ou de configuration), sinon null. Jamais une batterie, une humidité, ni rien qui a déjà une classe qui dit
 * autre chose ; il lui faut un appareil, la cuve étant celle d'un appareil. `meta` : `entityMeta.get(id)` de la découverte.
 */
export function formeDeCuve(id, st, meta) {
  if (String(id).indexOf('sensor.') !== 0 || !meta || !meta.deviceId || meta.category || !st) return null;
  const a = st.attributes || {};
  const classe = a.device_class || meta.deviceClass || '';
  if (classe === 'distance') return UNITES_DISTANCE[a.unit_of_measurement] ? 'distance' : null;
  return !classe && a.unit_of_measurement === '%' ? 'pourcentage' : null;
}

/* Le voisinage qui dit « ce n'est pas une cuve » : un radar de présence (ses distances de cible sont en cm), un appareil qui mesure du
 * courant (un onduleur publie sa charge en %, une prise sa puissance), un appareil de réseau ou de stockage (un NAS publie l'occupation
 * de ses volumes en %, un routeur ses débits), et un appareil qui publie déjà un volume stocké (sa cuve est reconnue seule). */
const CLASSES_PRESENCE = ['motion', 'occupancy', 'presence'];
const CLASSES_COURANT = ['power', 'apparent_power', 'current', 'voltage', 'energy', 'data_size', 'data_rate'];

/**
 * Le capteur `id` entre-t-il dans Objets › Capteurs comme cuve possible (lot C2, ADR 0414) ? Il faut qu'un administrateur puisse le
 * désigner (`formeDeCuve`), et que rien de son appareil ne dise autre chose : ni présence, ni courant, ni réseau, ni volume stocké. `soeurs` :
 * les entités de son appareil (lui compris), `S` : les états. Le reste — un appareil physique, une carte par appareil — est la règle
 * commune d'Objets ; une pièce de Loggia ne lui est pas demandée (une cuve vit au garage, à la cave ou dehors).
 */
export function candidatCuve(id, S, meta, soeurs) {
  const etats = S || {};
  if (!formeDeCuve(id, etats[id], meta)) return false;
  return !(soeurs || []).some(e => {
    const dc = ((etats[e] || {}).attributes || {}).device_class;
    if (String(e).indexOf('binary_sensor.') === 0) return CLASSES_PRESENCE.indexOf(dc) >= 0;
    return CLASSES_COURANT.indexOf(dc) >= 0 || dc === 'volume_storage';
  });
}
