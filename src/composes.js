/* ── Les appareils composés : la voiture, la litière, la fontaine (chantier du 20/11, A11 et A12 ; ADR 0386) ──
 *
 * Trois APPAREILS que Loggia reconnaît sans réglage, chacun avec SA carte et SA popup (un appareil = sa carte + sa popup) :
 *
 *  — LA VOITURE, par FAMILLE, comme la borne (borne.js) : un appareil qui porte une DISTANCE (une autonomie ou un compteur
 *    kilométrique : un `sensor` de classe `distance`, en kilomètres ou en miles) ET ce qu'une voiture est seule à avoir — un
 *    verrou, une prise, des portières, des pneus, une batterie de traction ou un carburant nommés par leur clé. Une position et une
 *    pile ne prouvent rien : un collier GPS les a, et la PRÉCISION de sa position est une distance, en mètres (ADR 0422). Pas un
 *    robot : une tondeuse a un compteur et une position, mais son appareil porte un `lawn_mower`. Pas un appareil qu'un administrateur a
 *    sorti des voitures — un vélo électrique publie parfois tout cela (`loggia_pas_voitures`, ADR 0443). Aucun nom de marque : les clés de traduction, lues dans le code des intégrations (Tesla Fleet, Teslemetry, Tessie, Renault, Volvo,
 *    Škoda, Subaru, Kia et Hyundai, Mercedes), ne servent qu'à TRIER les rôles quand la classe ne suffit pas — la batterie de
 *    traction contre celle de 12 V, le compteur contre l'autonomie, le verrou des portes contre celui de la trappe de charge.
 *  — LA LITIÈRE et LA FONTAINE, par leurs clés de traduction (Litter-Robot, du cœur de Home Assistant ; les deux intégrations
 *    PetKit, qui partagent le domaine `petkit` ; Petlibro) : rien dans leurs classes ne les distingue d'un autre appareil.
 *    Une litière a un bac, un niveau de sable ou un état ; une fontaine, une alerte d'eau ou un filtre.
 *
 * Ce module porte la découverte (l'index, gardée tant que l'index ne change pas), ce que « actif » veut dire dans Objets et
 * les points d'attention. Il se charge à la demande, et seulement dans une maison qui a de quoi le nourrir (`composesboot.js`) ;
 * la carte et la popup aussi (`cartes/compose.jsx`). Pur : ni React ni Home Assistant ; les tests le rejouent à sec.
 */
import { tr } from './i18n.js';
import { PLATEFORMES_ANIMAUX } from './composesboot.js';
import { electromenagerDe, electroActif, alertesElectro } from './electromenager.js';
import { cfgVal, TRACEURS_OBJETS, CLE_PAS_VOITURES, pasUneVoiture } from './state.js';
import { CLE_CUVES, reglageCuve, pourcentDeDistance } from './cuves.js';

const MUETS = ['unavailable', 'unknown'];
const vivant = (st) => !!st && st.state != null && MUETS.indexOf(String(st.state)) < 0;
const mots = (s) => s.split(' ');
const domaine = (id) => String(id).split('.')[0];

/* LA VOITURE : les clés qui TRIENT, jamais celles qui reconnaissent. */
const V = {
  // La batterie de TRACTION. `car_battery_percentage` est celle de 12 V (Kia, Hyundai), de la même classe `battery`.
  batterie: mots('charge_state_battery_level charge_state_usable_battery_level battery_percentage ev_battery_level ev_battery_percentage soc'),
  douze: mots('car_battery_percentage'),
  carburant: mots('fuel_level tanklevelpercent'),
  compteur: mots('vehicle_state_odometer mileage odometer'),
  // L'autonomie : la totale d'abord, puis l'électrique, puis celle du réservoir.
  autonomie: mots('total_range total_driving_range remaining_range_total charge_state_battery_range battery_autonomy distance_to_empty_battery electric_range ev_range ev_driving_range rangeelectrickm remaining_range_electric fuel_autonomy distance_to_empty_tank range fuel_driving_range rangeliquid remaining_range_fuel'),
  verrou: mots('vehicle_state_locked lock door_lock door_locks'),
  // Le verrou de la trappe de charge (Tesla) n'est pas celui des portes.
  trappe: mots('charge_state_charge_port_latch'),
  // Le câble branché : un binaire `connectivity` chez Tesla, un état `connected` chez Volvo.
  cable: mots('charge_state_conn_charge_cable charger_connection_status'),
  /* La charge en détail (ADR 0392) — chaque rôle n'existe que si la voiture le publie : sa puissance, le temps qui reste ou
   * l'heure de la fin, l'énergie prise, la limite et le courant demandés, de quoi la lancer ou l'arrêter. */
  puissance: mots('charge_state_charger_power charging_power charge_power ev_charging_power charger_power'),
  reste: mots('charging_remaining_time remaining_charging_time estimated_charging_time charge_time_remaining ev_charge_remaining_time time_to_fully_charged ev_charge_duration'),
  fin: mots('charge_state_minutes_to_full_charge charging_end_time charge_end_time estimated_charge_end charging_finished_at'),
  ajoutee: mots('charge_state_charge_energy_added charging_energy_added charge_energy_added energy_added'),
  limite: mots('charge_state_charge_limit_soc charge_limit target_soc ev_charge_limits_ac charging_target target_battery_charge_level charge_limit_soc max_charge_level'),
  courant: mots('charge_state_charge_current_request charging_current charge_current ac_charging_current max_charge_current'),
  lancer: mots('charge_state_user_charge_enable_request charging charge start_stop_charging'),
  demarrer: mots('start_charge start_charging charge_start'),
  arreter: mots('stop_charge stop_charging charge_stop'),
  // La trappe de charge qui s'ouvre (une `cover`) : ni une portière, ni un coffre — branchée, elle est ouverte sans rien d'anormal.
  trappeCover: mots('charge_state_charge_port_door_open charge_port charge_port_door charging_flap'),
  // Le climat : une `climate`, sinon un interrupteur ou un bouton ; le dégivrage et le volant chauffant, des interrupteurs.
  clim: mots('climatisation air_conditioning climate preconditioning hvac climate_control'),
  climBouton: mots('start_air_conditioner activate_air_conditioning start_climate precondition climate_start start_climatisation'),
  degivrage: mots('climate_state_defrost_mode defrost window_heating rear_window_heating front_window_heating windows_heating'),
  volant: mots('climate_state_steering_wheel_heater steering_wheel_heater steering_wheel_heating'),
  interieur: mots('climate_state_inside_temp inside_temperature interior_temperature cabin_temperature'),
  exterieur: mots('climate_state_outside_temp outside_temperature exterior_temperature ambient_temperature outdoor_temperature'),
  consommation: mots('average_consumption consumption energy_consumption average_energy_consumption'),
};
// Une consommation se reconnaît aussi à son unité : « kWh/100km », « Wh/km », « mi/kWh »…
const UNITE_CONSO = /kwh\s*\/\s*100|wh\s*\/\s*(km|mi)|(km|mi)\s*\/\s*kwh/i;
/* La charge en cours, dans les états publiés : Tesla, Volvo, Škoda disent `charging`, Renault `charge_in_progress`. */
const EN_CHARGE = ['charging', 'charge_in_progress'];
const OUVRANTS = ['door', 'window', 'opening', 'garage_door'];
const PNEU = /tire|tyre|tpms/;
/* Une voiture compte sa route en kilomètres ou en miles (Renault, Volvo, Tesla, Subaru : lu dans leurs intégrations). En mètres, c'est
 * la précision d'un GPS (Invoxia), une altitude (Traccar), une hauteur — jamais une autonomie (ADR 0422). */
const UNITES_ROUTE = ['km', 'mi'];

/* LA LITIÈRE ET LA FONTAINE : [rôle, domaine, clés]. Un binaire `on` dit le problème (bac plein, sable ou eau qui manque). */
const A = [
  ['bac', 'binary_sensor', 'wastebin waste_bin rubbish_full_state'],
  ['tiroir', 'sensor', 'waste_drawer'],
  ['etat', 'sensor', 'status_code litter_state max_work_state running_state'],
  ['sable', 'sensor', 'litter_level'],
  ['sableBas', 'binary_sensor', 'litter sand_lack'],
  ['tremie', 'sensor', 'hopper_status'],
  ['passages', 'sensor', 'times_used visits_today'],
  ['eauBasse', 'binary_sensor', 'water_level lack_warning'],
  ['eau', 'sensor', 'weight_percent'],
  ['filtre', 'sensor', 'filter filter_percent'],
  ['filtreJours', 'sensor', 'filter_left_days remaining_filter_days'],
  ['filtreChanger', 'binary_sensor', 'replace_filter'],
  ['pompe', 'switch', 'power'],
  ['remise', 'button', 'reset_filter filter_reset'],
].map(([role, dom, cles]) => ({ role, dom, cles: mots(cles) }));
const DE_LITIERE = ['bac', 'tiroir', 'etat', 'sable', 'sableBas'];
const DE_FONTAINE = ['eauBasse', 'filtre', 'filtreJours', 'filtreChanger'];
/* Les codes de Litter-Robot (`status_code`) : le bac plein ; la trémie qui se vide (`hopper_status`). */
const BAC_PLEIN = ['dfs', 'sdf'];
const TREMIE_VIDE = ['empty', 'litter_low'];

/** Le premier de `ids` dont la clé vient la plus tôt dans `ordre`, ou null. */
function premier(ids, ordre, tk) {
  return ids.filter(id => ordre.indexOf(tk(id)) >= 0).sort((x, y) => ordre.indexOf(tk(x)) - ordre.indexOf(tk(y)))[0] || null;
}

/**
 * Ce que la carte et la fiche de la voiture montrent de plus (ADR 0392) : la charge en détail, le climat, la trappe, les
 * températures, la consommation. La classe d'abord, la clé de traduction pour TRIER quand il y en a plusieurs ; un rôle sans
 * entité vaut null, et l'écran ne dessine rien à sa place (règle 46 : ce que la voiture publie, pas ce qu'une autre a).
 */
function detailsVoiture(S, tk, de) {
  const unite = (id) => (S[id] && S[id].attributes && S[id].attributes.unit_of_measurement) || '';
  const cle = (id) => tk(id) || String(id).split('.').slice(1).join('.');
  const parCle = (liste, ordre, motif = null) => premier(liste, ordre, tk) || (motif ? liste.find(id => motif.test(cle(id))) || null : null);
  const puissances = de('sensor', ['power']);
  const temperatures = de('sensor', ['temperature']);
  const pourcents = de('number').filter(id => unite(id) === '%');
  const climats = de('climate');
  return {
    puissance: parCle(puissances, V.puissance, /charg/) || (puissances.length === 1 ? puissances[0] : null),
    reste: parCle(de('sensor', ['duration']), V.reste, /charg/),
    fin: parCle(de('sensor', ['timestamp']), V.fin, /charg.*(end|fin|full)|full.*charg/),
    ajoutee: parCle(de('sensor', ['energy']), V.ajoutee, /charg.*added|added/),
    // La limite : réglable (un `number` en %), sinon seulement lue (un capteur que sa clé nomme).
    limite: parCle(pourcents, V.limite, /limit|target|soc/) || parCle(de('sensor'), V.limite),
    courant: parCle(de('number', ['current']), V.courant, /charg/),
    lancer: parCle(de('switch'), V.lancer, /^charg(e|ing)$|charge_enable|charging_enable/),
    demarrer: parCle(de('button'), V.demarrer),
    arreter: parCle(de('button'), V.arreter),
    trappeCover: parCle(de('cover'), V.trappeCover),
    clim: climats[0] || parCle(de('switch'), V.clim),
    climBouton: climats.length ? null : parCle(de('button'), V.climBouton),
    degivrage: parCle(de('switch'), V.degivrage),
    volant: parCle(de('switch'), V.volant),
    interieur: parCle(temperatures, V.interieur, /inside|interior|cabin|interieur/),
    exterieur: parCle(temperatures, V.exterieur, /outside|exterior|ambient|outdoor|exterieur/),
    consommation: parCle(de('sensor'), V.consommation) || de('sensor').find(id => UNITE_CONSO.test(unite(id))) || null,
  };
}

/** Les rôles d'une voiture sur les entités `ids` d'un appareil, ou null si ce n'en est pas une. */
function voitureDe(ids, S, m) {
  const tk = (id) => m(id).translationKey || '';
  const cls = (id) => (S[id] && S[id].attributes && S[id].attributes.device_class) || m(id).deviceClass || '';
  const de = (d, c) => ids.filter(id => domaine(id) === d && (!c || c.indexOf(cls(id)) >= 0));
  /* Ni un robot (une tondeuse a un compteur et une position), ni un téléphone (son podomètre est une distance, sa position aussi), ni
   * un traceur d'objet — un collier, un sac, un vélo : il a déjà SA carte (`estTraceur`, ADR 0318). */
  if (de('vacuum').length || de('lawn_mower').length || ids.some(id => m(id).platform === 'mobile_app')
    || de('device_tracker').some(id => TRACEURS_OBJETS.indexOf(m(id).platform) >= 0)) return null;
  const classeEtat = (id) => (S[id] && S[id].attributes && S[id].attributes.state_class) || '';
  const deRoute = (id) => V.autonomie.indexOf(tk(id)) >= 0 || V.compteur.indexOf(tk(id)) >= 0;
  // En kilomètres ou en miles ; sans unité publiée (ses états ne sont pas encore là), seulement une distance que sa clé nomme.
  const distances = de('sensor', ['distance']).filter(id => { const u = S[id] && S[id].attributes && S[id].attributes.unit_of_measurement; return u ? UNITES_ROUTE.indexOf(u) >= 0 : deRoute(id); });
  /* La distance d'une voiture : une AUTONOMIE (une mesure, pas un cumul) ou une clé de voiture. Le cumul d'un podomètre ou
   * d'un traceur de vélo n'en est pas une ; la distance de la foudre d'une station météo l'est, mais l'indice fort lui manque. */
  if (!distances.some(id => deRoute(id) || ['total_increasing', 'total'].indexOf(classeEtat(id)) < 0)) return null;
  const compteur = premier(distances, V.compteur, tk) || distances.find(id => classeEtat(id) === 'total_increasing') || null;
  const autonomies = distances.filter(id => id !== compteur);
  const verrous = de('lock').filter(id => V.trappe.indexOf(tk(id)) < 0);
  const batteries = de('sensor', ['battery']).filter(id => V.douze.indexOf(tk(id)) < 0);
  const v = {
    genre: 'voiture', compteur, autonomies,
    autonomie: premier(autonomies, V.autonomie, tk) || (autonomies.length === 1 ? autonomies[0] : null),
    position: de('device_tracker')[0] || null,
    // Le verrou des portes : le seul de l'appareil, sinon celui que sa clé nomme — jamais un au hasard.
    verrou: verrous.length === 1 ? verrous[0] : premier(verrous, V.verrou, tk),
    // Ou des binaires de classe `lock`, un par porte parfois : `on` veut dire DÉVERROUILLÉ (la règle de Home Assistant).
    verrous: de('binary_sensor', ['lock']),
    prise: de('binary_sensor', ['plug'])[0] || ids.find(id => V.cable.indexOf(tk(id)) >= 0) || null,
    charge: de('binary_sensor', ['battery_charging'])[0]
      || de('sensor').find(id => S[id] && S[id].attributes && Array.isArray(S[id].attributes.options) && S[id].attributes.options.some(o => EN_CHARGE.indexOf(o) >= 0)) || null,
    batterie: premier(batteries, V.batterie, tk) || (batteries.length === 1 ? batteries[0] : null),
    carburant: premier(de('sensor'), V.carburant, tk),
    // La trappe de charge (une `cover` de classe `door` chez Tesla) n'est pas un ouvrant : branchée, elle est ouverte (ADR 0392).
    ouvrants: de('binary_sensor', OUVRANTS).concat(de('cover', ['door']).filter(id => V.trappeCover.indexOf(tk(id)) < 0)),
    pneus: de('binary_sensor', ['problem']).filter(id => PNEU.test(tk(id))),
    pressions: de('sensor', ['pressure', 'atmospheric_pressure']),
    // En route (lot C, ADR 0405, M8) : un binaire de classe `moving`, une vitesse — pour ne pas dire « pas branchée » à qui roule.
    mouvement: de('binary_sensor', ['moving'])[0] || null,
    vitesse: de('sensor', ['speed'])[0] || null,
    ...detailsVoiture(S, tk, de),
  };
  /* Un INDICE FORT, ce qu'une voiture est seule à avoir : un verrou, une prise, ou une batterie de traction et un carburant que leur
   * clé nomme. Une pile seule ne suffit pas — une station météo en a une. Une POSITION ou une CHARGE non plus (ADR 0422) : un collier
   * GPS a les deux. Elles ne comptent qu'avec une distance que sa clé nomme, des portières ou des pneus. */
  if (v.verrou || v.verrous.length || v.prise || premier(batteries, V.batterie, tk) || v.carburant) return v;
  return (v.position || v.charge) && (distances.some(deRoute) || v.ouvrants.length || v.pneus.length || v.pressions.length > 1) ? v : null;
}

/** Les rôles d'une litière ou d'une fontaine sur les entités `ids` d'un appareil, ou null. */
function animalDe(ids, m) {
  const r = {};
  ids.forEach(id => {
    const x = m(id);
    if (PLATEFORMES_ANIMAUX.indexOf(x.platform) < 0) return;
    const a = A.find(y => y.dom === domaine(id) && y.cles.indexOf(x.translationKey) >= 0);
    if (a && !r[a.role]) r[a.role] = id;
  });
  const genre = DE_LITIERE.some(k => r[k]) ? 'litiere' : DE_FONTAINE.some(k => r[k]) ? 'fontaine' : null;
  // Le pourcentage de Petlibro est le sable d'une litière, l'eau d'une fontaine (la même clé).
  if (genre === 'litiere' && r.eau) { if (!r.sable) r.sable = r.eau; delete r.eau; }
  return genre ? { genre, ...r } : null;
}

/* LA CUVE (lot C, M4 ; ADR 0405) : un appareil qui publie un VOLUME STOCKÉ — un capteur de classe `volume_storage`, en litres,
 * mètres cubes ou gallons (jamais les millilitres d'un lave-linge). Son pourcentage, s'il le publie aussi : un capteur en % sans
 * classe, hors diagnostic. Ni le ballon d'un chauffe-eau, ni un thermostat, ni un robot : leurs réservoirs ne se commandent pas. */
const UNITES_CUVE = ['L', 'l', 'm³', 'gal', 'ft³'];
const PAS_UNE_CUVE = ['water_heater', 'climate', 'vacuum', 'lawn_mower', 'humidifier', 'fan'];
function cuveDe(ids, S, m, declaree = null) {
  const attrs = (id) => (S[id] && S[id].attributes) || {};
  const cls = (id) => attrs(id).device_class || m(id).deviceClass || '';
  if (ids.some(id => PAS_UNE_CUVE.indexOf(domaine(id)) >= 0)) return null;
  const capteurs = ids.filter(id => domaine(id) === 'sensor');
  const volume = capteurs.find(id => cls(id) === 'volume_storage' && UNITES_CUVE.indexOf(attrs(id).unit_of_measurement) >= 0);
  if (!volume) return cuveDesignee(capteurs, declaree);
  return { genre: 'cuve', volume, niveau: capteurs.find(id => !cls(id) && attrs(id).unit_of_measurement === '%' && !m(id).category) || null };
}
/* La cuve que l'on a DÉSIGNÉE (lot C2, ADR 0414) : un capteur de distance (mm, cm), ou un pourcentage sans classe, qu'un administrateur a dit
 * être la jauge de cette cuve (`cuves.js`). Sans volume : la carte dit le pourcentage. Pour une distance, `distance` porte la hauteur de la
 * cuve pleine et son unité ; le pourcentage se calcule alors à la lecture (`niveauCuve`). Un capteur qui n'est plus de l'appareil, ou une
 * distance sans hauteur, ne désigne rien : la cuve ne se montre pas à moitié. */
function cuveDesignee(capteurs, declaree) {
  if (!declaree || !declaree.mesure || capteurs.indexOf(declaree.mesure) < 0) return null;
  if (!declaree.unite) return { genre: 'cuve', volume: null, niveau: declaree.mesure, distance: null, declaree: true };
  return declaree.hauteur > 0 ? { genre: 'cuve', volume: null, niveau: declaree.mesure, distance: { hauteur: declaree.hauteur, unite: declaree.unite }, declaree: true } : null;
}

/* L'IMPRIMANTE (lot C, M13 ; ADR 0405) : un appareil des intégrations IPP ou Brother, reconnu à SES capteurs — jamais au nom.
 *  - IPP : l'état (clé `printer`, ou l'attribut `uri_supported`), les marqueurs (clé `marker`, ou l'attribut `marker_type`) ; un
 *    marqueur de toner USAGÉ (`waste…`) se remplit au lieu de se vider : ce n'est pas une encre. Leur couleur n'est pas publiée.
 *  - Brother : l'état (clé `status` ou `printer_status`), le toner ou l'encre de chaque couleur (`<couleur>_toner_remaining`,
 *    `<couleur>_ink_remaining`), les pièces d'usure (`…_remaining_life` : tambour, courroie, four…). */
const ENCRE_BROTHER = /^(black|cyan|magenta|yellow)_(toner|ink)_remaining$/;
function imprimanteDe(ids, S, m) {
  const plateforme = ['ipp', 'brother'].find(p => ids.some(id => m(id).platform === p));
  if (!plateforme) return null;
  const tk = (id) => m(id).translationKey || '';
  const attrs = (id) => (S[id] && S[id].attributes) || {};
  const capteurs = ids.filter(id => domaine(id) === 'sensor' && m(id).platform === plateforme);
  const ipp = plateforme === 'ipp';
  const etat = capteurs.find(id => (ipp ? tk(id) === 'printer' || attrs(id).uri_supported != null : tk(id) === 'status' || tk(id) === 'printer_status')) || null;
  const encres = ipp
    ? capteurs.filter(id => (tk(id) === 'marker' || attrs(id).marker_type != null) && !/waste/.test(String(attrs(id).marker_type || '')))
    : capteurs.filter(id => ENCRE_BROTHER.test(tk(id))).sort((x, y) => COULEURS_ENCRE.indexOf(tk(x).split('_')[0]) - COULEURS_ENCRE.indexOf(tk(y).split('_')[0]));
  if (!etat && !encres.length) return null;
  const couleurs = {};
  encres.forEach(id => { const r = ENCRE_BROTHER.exec(tk(id)); if (r) couleurs[id] = r[1]; });
  return { genre: 'imprimante', plateforme, etat, encres, couleurs, usures: ipp ? [] : capteurs.filter(id => /_remaining_life$/.test(tk(id))) };
}
/** L'ordre des couleurs d'encre, et le nom de chacune. */
const COULEURS_ENCRE = ['black', 'cyan', 'magenta', 'yellow'];

let CACHE = { index: null, plein: false, cuves: null, liste: [] };
/**
 * Les appareils composés de la maison : `[{ appareil, nom, genre, …rôles }]`, rangés par appareil — vide sans index. Les rôles
 * sont des `entity_id` (ou des listes d'`entity_id`). Gardée tant que l'index ne change pas — une fois les états arrivés : la
 * classe d'état d'une distance et les options d'une charge ne se lisent que là, et elles ne changent pas.
 */
export function composesDe(index, S = {}) {
  let plein = false;
  for (const k in S || {}) { if (k) { plein = true; break; } }
  // Les cuves désignées (lot C2), les appareils sortis des voitures (ADR 0443) : leur clé change, la liste se refait.
  // Comparées par leur contenu (27/12, U37) : sans serveur, dans la démo, chaque lecture rend un objet neuf, et rien n'était gardé.
  const cuves = cfgVal(CLE_CUVES, null), marque = JSON.stringify([cuves, cfgVal(CLE_PAS_VOITURES, null)]);
  if (CACHE.index === index && CACHE.plein === plein && CACHE.cuves === marque) return CACHE.liste;
  const table = index && index.entityMeta;
  const par = new Map();
  if (table && typeof table.forEach === 'function') {
    table.forEach((x, id) => {
      if (!x || !x.deviceId || x.hidden || x.disabled) return;
      if (!par.has(x.deviceId)) par.set(x.deviceId, []);
      par.get(x.deviceId).push(id);
    });
  }
  const m = (id) => (table && table.get(id)) || {};
  const liste = [];
  // Les passages du jour de Litter-Robot vivent sur l'appareil de CHAQUE animal : ils vont à la litière quand il n'y en a qu'une.
  const visites = [];
  par.forEach((ids, appareil) => {
    ids.sort();
    const c = (pasUneVoiture(appareil) ? null : voitureDe(ids, S || {}, m)) || animalDe(ids, m) || electromenagerDe(ids, S || {}, m) || imprimanteDe(ids, S || {}, m) || cuveDe(ids, S || {}, m, cuves ? reglageCuve(cuves, appareil) : null);
    if (c) {
      const d = index.deviceMeta && index.deviceMeta.get ? index.deviceMeta.get(appareil) : null;
      liste.push({ appareil, nom: (d && d.name) || null, ...c });
    } else ids.forEach(id => { if (m(id).platform === 'litterrobot' && m(id).translationKey === 'visits_today') visites.push(id); });
  });
  liste.sort((x, y) => (x.appareil < y.appareil ? -1 : x.appareil > y.appareil ? 1 : 0));
  const robots = liste.filter(c => c.genre === 'litiere' && m(c.etat || c.tiroir || '').platform === 'litterrobot');
  if (robots.length === 1 && visites.length) robots[0].visites = visites.sort();
  CACHE = { index, plein, cuves: marque, liste };
  return liste;
}

let APPAREILS = { liste: null, ids: new Set() };
/** L'appareil `d` est-il une voiture, une litière ou une fontaine ? Ses entités ne sont pas « la maison » : ni ses portières
 *  parmi les portes, ni ses alertes en « Défaut signalé » — il a sa carte et ses points à lui (`alertesComposes`). */
export function appareilCompose(index, S, d) {
  const liste = composesDe(index, S);
  if (APPAREILS.liste !== liste) APPAREILS = { liste, ids: new Set(liste.map(c => c.appareil)) };
  return !!d && APPAREILS.ids.has(d);
}

/** Le nom d'un genre, quand l'appareil n'en a pas. */
export const nomGenre = (genre) => (genre === 'voiture' ? tr('Voiture') : genre === 'litiere' ? tr('Litière') : genre === 'cuve' ? tr('Cuve')
  : genre === 'imprimante' ? tr('Imprimante') : genre === 'electromenager' ? tr('Électroménager') : tr('Fontaine'));

/* ─── Ce que l'écran lit des états ─── */
const etatDe = (S, id) => (id && S && vivant(S[id]) ? String(S[id].state) : null);
const allume = (S, id) => etatDe(S, id) === 'on';
/** Un état de charge (d'un binaire ou d'un capteur) qui dit « en charge » — l'historique le relit aussi (ADR 0392). */
export const etatEnCharge = (e) => e === 'on' || EN_CHARGE.indexOf(String(e)) >= 0;
/** La voiture charge-t-elle ? Son binaire, ou un état `charging`. */
export const voitureEnCharge = (c, S) => !!c && (allume(S, c.charge) || EN_CHARGE.indexOf(etatDe(S, c.charge)) >= 0);
/** Est-elle branchée ? Le binaire de la prise, ou l'état `connected`. */
export const voitureBranchee = (c, S) => !!c && (allume(S, c.prise) || etatDe(S, c.prise) === 'connected');
/** Est-elle verrouillée ? `true`, `false`, ou null quand elle ne le dit pas. Un binaire `lock` allumé est DÉVERROUILLÉ. */
export function voitureVerrouillee(c, S) {
  if (!c) return null;
  if (c.verrou && etatDe(S, c.verrou) != null) return etatDe(S, c.verrou) === 'locked';
  const lus = (c.verrous || []).map(id => etatDe(S, id)).filter(e => e != null);
  return lus.length ? lus.every(e => e === 'off') : null;
}
/** Les ouvrants ouverts : un binaire allumé, un coffre (`cover`) ouvert. */
export const ouvrantsOuverts = (c, S) => (c && c.ouvrants ? c.ouvrants.filter(id => allume(S, id) || etatDe(S, id) === 'open') : []);
/** Le bac de la litière est-il plein ? Son binaire, ou le code de Litter-Robot. */
export const bacPlein = (c, S) => !!c && (allume(S, c.bac) || BAC_PLEIN.indexOf(etatDe(S, c.etat)) >= 0);
/** Le sable manque-t-il ? Son binaire, ou la trémie qui se vide. */
export const sableBas = (c, S) => !!c && (allume(S, c.sableBas) || TREMIE_VIDE.indexOf(etatDe(S, c.tremie)) >= 0);
/** Le filtre de la fontaine est-il à changer ? Son binaire, ou à bout (0 %, 0 jour) — jamais un seuil deviné. */
export const filtreUse = (c, S) => !!c && (allume(S, c.filtreChanger) || [c.filtre, c.filtreJours].some(id => { const n = parseFloat(etatDe(S, id)); return Number.isFinite(n) && n <= 0; }));

/** Objets compte « actif » ce qui FAIT quelque chose : la voiture qui charge, la litière qui nettoie. */
export function composeActif(c, S) {
  if (!c) return false;
  if (c.genre === 'voiture') return voitureEnCharge(c, S);
  if (c.genre === 'imprimante') return etatDe(S, c.etat) === 'printing';
  if (c.genre === 'cuve') return false;
  if (c.genre === 'electromenager') return electroActif(c, S);
  const e = etatDe(S, c.etat);
  return c.genre === 'litiere' && !!e && (e === 'ccp' || e === 'ec' || /^clean/.test(e) || e === 'RUNNING');
}

/* La cuve presque vide, l'encre presque vide, le bourrage (lot C, M4 et M13 ; ADR 0405) : les seuls points d'attention de ces
 * deux appareils — rares, et chacun dit quoi faire. L'encre basse (15 %) reste dans la carte ; une imprimante éteinte ou endormie
 * ne dit rien : ses capteurs se taisent, et ce n'est pas une panne. */
export const CUVE_BASSE = 10;
export const ENCRE_VIDE = 5;
const chiffre = (S, id) => { const n = Number(etatDe(S, id)); return etatDe(S, id) != null && Number.isFinite(n) ? n : null; };
/** Le niveau d'une cuve, en % : celui que l'appareil publie, ou — pour une cuve désignée en distance — la mesure ÷ la hauteur de la cuve
 *  pleine (`cuves.js`). null quand elle ne le dit pas. */
export function niveauCuve(c, S) {
  if (!c || !c.niveau) return null;
  const v = chiffre(S, c.niveau);
  if (v == null || !c.distance) return v;
  return pourcentDeDistance(v, ((S[c.niveau] || {}).attributes || {}).unit_of_measurement, c.distance.hauteur, c.distance.unite);
}
/** La cuve est-elle presque vide ? Seulement si elle publie son pourcentage. */
export const cuveBasse = (c, S) => { const n = niveauCuve(c, S); return n != null && n <= CUVE_BASSE; };
/** Le papier coincé : l'état IPP `stopped` et la raison normalisée `media-jam`. */
export function bourrage(c, S) {
  if (!c || etatDe(S, c.etat) !== 'stopped') return false;
  const r = (S[c.etat].attributes || {}).state_reason;
  return (Array.isArray(r) ? r : [r]).some(x => /media-jam/.test(String(x || '')));
}
/** Les cartouches presque vides, lues maintenant. */
export const encresVides = (c, S) => (c && c.encres ? c.encres.filter(id => chiffre(S, id) != null && chiffre(S, id) <= ENCRE_VIDE) : []);

/* Une voiture électrique presque vide et pas branchée (lot C, M8 ; ADR 0405) : le soir seulement — c'est l'heure de la brancher —,
 * sous 20 % de la batterie de TRACTION (jamais la 12 V), et seulement si la voiture dit si elle est branchée (une prise ou un état
 * de charge publiés) : sans cela, on ne sait pas. Branchée (le câble, même sans charge) ou en charge : rien. En route (un binaire
 * `moving` allumé, une vitesse) : rien non plus — on ne branche pas une voiture qui roule. */
export const VOITURE_BASSE = 20;
const enRoute = (c, S) => allume(S, c.mouvement) || (Number(etatDe(S, c.vitesse)) > 0);
/** Le niveau de la batterie de traction, en % entiers, si la voiture est basse et pas branchée ; null sinon. */
export function voitureABrancher(c, S) {
  if (!c || c.genre !== 'voiture' || !c.batterie || (!c.prise && !c.charge)) return null;
  const n = Number(etatDe(S, c.batterie));
  if (etatDe(S, c.batterie) == null || !Number.isFinite(n) || n >= VOITURE_BASSE) return null;
  return voitureBranchee(c, S) || voitureEnCharge(c, S) || enRoute(c, S) ? null : Math.round(n);
}

/**
 * Les points d'attention des appareils composés (`pointsAttention`, `autres`) : `[{ cle, niveau, titre, sous, vue, haid }]`.
 * Rares et actionnables. La voiture ouverte ou déverrouillée ne se dit que LA NUIT (`nuit`) — le jour, on la charge, on la
 * vide ; un pneu bas, toujours ; presque vide et pas branchée, le soir (M8). Le bac plein et l'eau qui manque sont des
 * alertes ; le sable et le filtre, des infos.
 */
export function alertesComposes(liste, S, { nuit = false } = {}) {
  const out = [];
  (Array.isArray(liste) ? liste : []).forEach(c => {
    const nom = c.nom || nomGenre(c.genre);
    const dire = (genre, niveau, titre, haid) => out.push({ cle: genre + ':' + c.appareil, niveau, titre, sous: nom, vue: 'objets', haid: haid || null });
    if (c.genre === 'voiture') {
      const ouverts = ouvrantsOuverts(c, S);
      if (nuit && ouverts.length) dire('voiture', 'alerte', tr('Voiture ouverte la nuit'), ouverts[0]);
      else if (nuit && voitureVerrouillee(c, S) === false) dire('voiture', 'alerte', tr('Voiture déverrouillée la nuit'), c.verrou || c.verrous[0]);
      const pneu = c.pneus.find(id => allume(S, id));
      if (pneu) dire('pneu', 'alerte', tr('Pneu sous-gonflé'), pneu);
      const basse = nuit ? voitureABrancher(c, S) : null;
      if (basse != null) dire('recharge', 'alerte', tr('Voiture à {n}\u00a0%, pas branchée', { n: basse }), c.batterie);
    } else if (c.genre === 'cuve') {
      if (cuveBasse(c, S)) dire('cuve', 'alerte', tr('Cuve presque vide'), c.niveau);
    } else if (c.genre === 'electromenager') {
      // Lot G (ADR 0409 ; M1) : une alerte de l'appareil (sel, rinçage, réservoir), ou son erreur — rien d'autre.
      alertesElectro(c, S, nom).forEach(p => out.push(p));
    } else if (c.genre === 'imprimante') {
      const vides = encresVides(c, S);
      if (bourrage(c, S)) dire('imprimante', 'alerte', tr('Bourrage papier'), c.etat);
      else if (vides.length) dire('imprimante', 'alerte', tr('Encre presque vide'), vides[0]);
    } else if (c.genre === 'litiere') {
      if (bacPlein(c, S)) dire('litiere', 'alerte', tr('Bac de la litière plein'), c.bac || c.etat);
      else if (sableBas(c, S)) dire('litiere', 'info', tr('Litière à remettre'), c.sableBas || c.tremie);
    } else {
      if (allume(S, c.eauBasse)) dire('fontaine', 'alerte', tr('Fontaine à remplir'), c.eauBasse);
      else if (filtreUse(c, S)) dire('fontaine', 'info', tr('Filtre de la fontaine à changer'), c.filtreChanger || c.filtre || c.filtreJours);
    }
  });
  return out;
}

/** Les entités d'un appareil composé que l'écran suit : tous ses rôles. */
export const entitesCompose = (c) => (c ? [].concat(...Object.keys(c).filter(k => k !== 'appareil' && k !== 'nom' && k !== 'genre').map(k => c[k])).filter(x => typeof x === 'string' && x.indexOf('.') > 0) : []);
