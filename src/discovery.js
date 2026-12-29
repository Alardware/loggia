// ─────────────────────────────────────────────────────────────────────────────
// Découverte de l'installation Home Assistant — socle de la version générique.
//
// Ce module ne connaît AUCUNE entité, zone ni appareil en particulier. Tout ce
// qu'il expose est déduit à l'exécution de deux sources :
//   1. les registres HA (zones, appareils, entités), lus en WebSocket ;
//   2. hass.states, pour les entités qui ne figurent dans aucun registre
//      (entités YAML, template, groupes…).
//
// Lecture seule. Aucune écriture, aucun token : les appels passent par la session
// de l'utilisateur connecté, donc les permissions Home Assistant s'appliquent
// telles quelles. Un utilisateur qui n'a pas le droit de lister un registre
// obtient simplement une découverte dégradée, jamais une erreur bloquante.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useRef, useCallback } from 'react';
import { buildDevices } from './devices.js';
import { capsSummary, deviceCaps } from './capabilities.js';
import { profilesSummary } from './profiles.js';
import { healthReport } from './health.js';
import { comparerTextes } from './i18n.js';
import { domaineDe, enPanne, sansAccents } from './outils.js';

export const DISCOVERY_VERSION = 1;

// Domaines pris en compte pour les capacités. Cette liste dit « ce qu'on sait
// afficher », jamais « ce que l'utilisateur possède ».
const CAP_DOMAINS = [
  'light', 'switch', 'sensor', 'binary_sensor', 'climate', 'cover', 'fan',
  'media_player', 'vacuum', 'lawn_mower', 'lock', 'camera', 'alarm_control_panel',
  'water_heater', 'humidifier', 'weather', 'person', 'device_tracker',
  'scene', 'script', 'automation', 'update', 'button', 'number', 'select',
  'input_boolean', 'input_number', 'input_select', 'input_datetime', 'image',
  'todo', 'calendar', 'siren', 'valve', 'text',
];

// Domaines qui justifient une vue spécialisée. La vue n'est proposée que si au
// moins une entité du domaine existe (cf. capabilities().views).
const VIEW_CAPS = {
  lumieres: ['light'],
  climat: ['climate', 'water_heater'],
  volets: ['cover'],
  aspirateur: ['vacuum'],
  tondeuse: ['lawn_mower'],
  medias: ['media_player'],
  securite: ['camera', 'alarm_control_panel'],
  energie: ['sensor'], // affiné plus bas : il faut un capteur de puissance/énergie
  meteo: ['weather'],
};

const REG = {
  areas: 'config/area_registry/list',
  devices: 'config/device_registry/list',
  entities: 'config/entity_registry/list',
  floors: 'config/floor_registry/list',
};

/** Appel WebSocket qui ne jette jamais : renvoie [] et note l'erreur. */
async function safeWS(hass, type, errors) {
  try {
    if (!hass || typeof hass.callWS !== 'function') throw new Error('callWS indisponible');
    const r = await hass.callWS({ type });
    return Array.isArray(r) ? r : [];
  } catch (e) {
    errors.push({ type, message: (e && e.message) || String(e) });
    return [];
  }
}

/** Même chose pour une réponse qui est un objet et non une liste. */
async function safeWSObj(hass, type, errors) {
  try {
    if (!hass || typeof hass.callWS !== 'function') throw new Error('callWS indisponible');
    const r = await hass.callWS({ type });
    return (r && typeof r === 'object') ? r : null;
  } catch (e) {
    errors.push({ type, message: (e && e.message) || String(e) });
    return null;
  }
}

/**
 * Lit les registres. Chaque registre est indépendant : l'échec de l'un
 * (permission insuffisante, version de HA plus ancienne) n'empêche pas les autres.
 *
 * On lit aussi les préférences du tableau de bord Énergie natif : c'est la
 * seule description standard de l'installation électrique — quel compteur, quelle
 * production solaire, quels appareils suivis. Toute installation qui a configuré
 * l'Énergie de Home Assistant nous la donne sans rien avoir à saisir.
 */
/**
 * Registres vus par le composant Loggia.
 *
 * Les quatre commandes de Home Assistant utilisées plus bas sont RÉSERVÉES AUX
 * ADMINISTRATEURS. Sur un compte ordinaire, la découverte ne rendait rien : ni
 * pièces, ni zones, ni appareils — le dashboard retombait sur ce qu'il pouvait
 * deviner des seuls états. Le composant, lui, tourne dans Home Assistant et lit
 * ces registres pour tout le monde.
 *
 * Il nomme ses champs `id` là où Home Assistant dit `area_id`, `device_id` ou
 * `entity_id` : la conversion se fait ici, pour que le reste du fichier ne
 * connaisse qu'une seule forme.
 *
 * Exportée pour `tests/discovery.test.mjs` : la recopie de chaque champ du
 * composant se vérifie sur sa réponse, pas sur le texte de la source.
 */
export async function registresDuComposant(hass) {
  if (!hass || typeof hass.callWS !== 'function') return null;
  let r;
  try {
    r = await hass.callWS({ type: 'loggia/discovery' });
  } catch {
    return null;   // composant absent ou trop ancien : on se rabat plus bas
  }
  const index = r && r.index;
  if (!index || index.version !== 1) return null;
  return {
    // `icon` traverse jusqu'a `areaList`, qui la conservait deja : c'est ici
    // qu'elle etait perdue, et le dashboard devait deviner l'icone d'une piece
    // a partir des mots de son nom.
    areas: (index.areas || []).map(a => ({
      area_id: a.id, name: a.name, floor_id: a.floor, icon: a.icon || null,
    })),
    devices: (index.devices || []).map(d => ({
      id: d.id, name: d.name, name_by_user: null,
      manufacturer: d.manufacturer, model: d.model, sw_version: d.firmware,
      area_id: d.area, via_device_id: d.via, entry_type: d.entry_type,
      // Le domaine de l'intégration, que les registres n'exposent qu'au travers
      // de `identifiers` : le composant l'a déjà extrait.
      integration: d.integration,
      // Les empreintes des identifiants d'un appareil qui porte un lecteur
      // (chantier Médias, M1 B ; ADR 0208) : un hachage court de chaque valeur,
      // posé par le composant — jamais la valeur. Absentes ailleurs.
      empreintes: Array.isArray(d.empreintes) ? d.empreintes.filter(e => typeof e === 'string') : null,
    })),
    entities: (index.entities || []).map(e => ({
      entity_id: e.id, name: e.name, device_id: e.device, area_id: e.area,
      platform: e.platform, entity_category: e.category, translation_key: e.key || null,
      // La famille d'un chauffage, que le serveur a reconnue (fil_pilote,
      // thermostat, vtherm) : l'écran n'a pas l'identifiant stable pour le faire.
      famille: e.famille || null,
      // Le rôle dans le contrat à couleurs (`tarifs.py`, chantier G3, E4) : le créneau, la couleur du lendemain.
      tarif: e.tarif || null,
      // Le bouton qui réarme un appareil en défaut (`voisins.est_rearmement`, ADR 0307) : reconnu par le composant à sa clé stable.
      rearmer: e.rearmer === true,
      // Le code à scanner du Wi-Fi invité que la box publie (`voisins.qr_wifi`, ADR 0408, C24), reconnu par le composant : le drapeau seul.
      qr_wifi: e.qr_wifi === true,
      // Le capteur qui dit ce que fait un poêle (ADR 0308), reconnu par le composant à sa clé stable : l'écran traduit sa valeur.
      etat_poele: e.etat_poele === true,
      // Les probabilités et la pluie de l'heure de Météo-France (ADR 0309) : 'pluie', 'neige', 'gel', 'pluie_heure', posés par le composant.
      meteo: e.meteo || null,
      // L'entrée de configuration de l'Apple TV, sur son binaire du clavier seul (ADR 0316) : `apple_tv.set_keyboard_text` la demande.
      clavier: e.clavier || null,
      // Le test ou le silence d'un détecteur (lot C, ADR 0405, M3) : 'test', 'silence', posé par le composant à la clé stable du bouton.
      detecteur: e.detecteur || null,
      device_class: e.device_class, original_device_class: e.device_class,
      unit_of_measurement: e.unit, hidden_by: e.hidden ? 'user' : null,
    })),
    floors: (index.floors || []).map(f => ({ floor_id: f.id, name: f.name, level: f.level })),
    // Ce que l'installation sait réellement faire. Une capacité déduite du seul
    // domaine reste une supposition ; cette liste, non.
    services: index.services || {},
    // La version du composant qui tourne. Le dashboard affichait un numero
    // ecrit en dur dans son propre code, sans rapport avec l'installe.
    componentVersion: index.component_version || null,
  };
}

async function fetchRegistries(hass) {
  const errors = [];
  // En même temps que les registres (28/12, ADR 0434) : elles n'en dépendent pas, et l'écran attend les deux.
  const preferences = safeWSObj(hass, 'energy/get_prefs', errors);
  const duComposant = await registresDuComposant(hass);
  if (duComposant) return { ...duComposant, energyPrefs: await preferences, errors, source: 'composant' };
  const [areas, devices, entities, floors, energyPrefs] = await Promise.all([
    safeWS(hass, REG.areas, errors),
    safeWS(hass, REG.devices, errors),
    safeWS(hass, REG.entities, errors),
    safeWS(hass, REG.floors, errors),
    preferences,
  ]);
  return { areas, devices, entities, floors, energyPrefs, errors, services: {}, source: 'home-assistant' };
}

/**
 * Croise registres et états.
 *
 * Rattachement d'une entité à une zone, dans l'ordre de priorité de Home
 * Assistant : la zone posée sur l'entité l'emporte sur celle de son appareil.
 */
export function buildIndex({ areas = [], devices = [], entities = [], floors = [], states = {}, services = null, componentVersion = null }) {
  const deviceArea = new Map();
  const deviceMeta = new Map();   // device_id -> fabricant, modele, integration
  const deviceName = new Map();
  devices.forEach(d => {
    if (!d || !d.id) return;
    deviceArea.set(d.id, d.area_id || null);
    deviceName.set(d.id, d.name_by_user || d.name || null);
    // Fabricant, modele, integration : jetes jusqu'ici, alors que ce sont eux
    // qui distinguent deux appareils du meme domaine. Deux robots sont tous
    // deux des `vacuum` ; seul le modele dit lequel accepte quelle commande.
    deviceMeta.set(d.id, {
      id: d.id,
      name: d.name_by_user || d.name || null,
      manufacturer: d.manufacturer || null,
      model: d.model || null,
      firmware: d.sw_version || null,
      integration: d.integration || null,
      area: d.area_id || null,
      via: d.via_device_id || null,
      entryType: d.entry_type || null,
      // Les empreintes de ses identifiants (le composant les pose pour un
      // lecteur) : deux appareils qui en partagent une sont le MÊME appareil
      // physique, exposé par deux intégrations (resolveMedia). Vides sans le
      // composant, ou pour tout ce qui n'est pas un lecteur.
      empreintes: Array.isArray(d.empreintes) ? d.empreintes.filter(e => typeof e === 'string') : [],
    });
  });

  const areaById = new Map();
  areas.forEach(a => { if (a && a.area_id) areaById.set(a.area_id, a); });

  const entityArea = new Map();   // entity_id → area_id
  const entityMeta = new Map();   // entity_id → { deviceId, device, category, hidden, disabled, name }
  entities.forEach(e => {
    if (!e || !e.entity_id) return;
    const area = e.area_id || (e.device_id ? deviceArea.get(e.device_id) : null) || null;
    entityArea.set(e.entity_id, area);
    entityMeta.set(e.entity_id, {
      deviceId: e.device_id || null,
      device: e.device_id ? (deviceName.get(e.device_id) || null) : null,
      category: e.entity_category || null,     // 'config' | 'diagnostic' | null
      hidden: !!e.hidden_by,
      disabled: !!e.disabled_by,
      name: e.name || e.original_name || null,
      // La plateforme est le domaine de l'integration qui a cree l'entite. Elle
      // etait jetee, alors que c'est la seule cle sure pour reconnaitre a quoi
      // on a affaire : 21 appareils de l'installation d'essai n'ont aucune
      // integration dans le registre, mais leurs entites, elles, en ont une.
      platform: e.platform || null,
      deviceClass: e.device_class || e.original_device_class || null,
      // La cle de traduction : le nom que l'integration donne a l'entite, le
      // meme dans toutes les langues (voir robots.js).
      translationKey: e.translation_key || null,
      // La famille d'un chauffage ('fil_pilote', 'thermostat', 'vtherm'), posee
      // par le composant. Sans lui (registres de Home Assistant), null.
      famille: e.famille || null,
      // Le rôle dans le contrat à couleurs ('creneau', 'couleur', 'couleur_demain'), posé par le composant (tarifs.py).
      tarif: e.tarif || null,
      // Le bouton qui réarme un appareil en défaut (ADR 0307), posé par le composant. Sans lui, false.
      rearmer: e.rearmer === true,
      // Le code à scanner du Wi-Fi invité que la box publie (`voisins.qr_wifi`, ADR 0408, C24), reconnu par le composant : le drapeau seul.
      qrWifi: e.qr_wifi === true,
      // Ce que fait un poêle (ADR 0308), posé par le composant. Sans lui, false.
      etatPoele: e.etat_poele === true,
      // Le rôle d'un capteur de Météo-France pour la fiche météo (ADR 0309), posé par le composant. Sans lui, null.
      meteo: e.meteo || null,
      // L'entrée de configuration du clavier d'une Apple TV (ADR 0316), posée par le composant. Sans lui, null.
      clavier: e.clavier || null,
      // Le rôle d'un bouton de détecteur, 'test' ou 'silence' (lot C, ADR 0405, M3), posé par le composant. Sans lui, null.
      detecteur: e.detecteur || null,
    });
  });

  // Entités vivantes : présentes dans states, ni masquées ni désactivées. Celles
  // qui ne figurent dans aucun registre (YAML, template) sont gardées, sans zone.
  const live = [];
  Object.keys(states).forEach(id => {
    const m = entityMeta.get(id);
    if (m && (m.hidden || m.disabled)) return;
    live.push(id);
  });

  const byArea = new Map();       // area_id → [entity_id]
  const orphans = [];             // entités sans zone
  live.forEach(id => {
    const a = entityArea.get(id) || null;
    if (!a) { orphans.push(id); return; }
    if (!byArea.has(a)) byArea.set(a, []);
    byArea.get(a).push(id);
  });

  const areaList = areas
    .filter(a => a && a.area_id)
    .map(a => ({
      id: a.area_id,
      name: a.name || a.area_id,
      icon: a.icon || null,
      floor: a.floor_id || null,
      entities: byArea.get(a.area_id) || [],
    }))
    .sort((x, y) => comparerTextes(x.name, y.name));

  return {
    areaList,
    areaById,
    entityArea,
    entityMeta,
    deviceMeta,
    // Les services appartiennent au DOMAINE, pas a l'entite : `cover` publie
    // `set_cover_tilt_position` meme quand aucun volet n'a d'inclinaison. Ils
    // servent donc a savoir si un domaine est charge, pas ce qu'il accepte.
    services,
    componentVersion,
    byArea,
    orphans,
    live,
    floors: floors.filter(f => f && f.floor_id).map(f => ({ id: f.floor_id, name: f.name || f.floor_id, level: f.level })),
    areaOf: (id) => entityArea.get(id) || null,
    /** Nom lisible de la zone d'une entite, ou null si elle n'en a pas. */
    areaNameOf: (id) => {
      const a = entityArea.get(id);
      const o = a ? areaById.get(a) : null;
      return (o && (o.name || o.area_id)) || null;
    },
    nameOf: (id) => {
      const st = states[id];
      const m = entityMeta.get(id);
      return (st && st.attributes && st.attributes.friendly_name) || (m && m.name) || id;
    },
  };
}

/**
 * Entites soeurs : toutes celles rattachees au meme appareil physique.
 *
 * C'est le mecanisme qui permet de supprimer les entity_id en dur. Les huit
 * capteurs d'un aspirateur (batterie, etat, surface, carte…) portent le meme
 * `device_id` que l'entite `vacuum.*` : on les retrouve par le registre au lieu
 * de les nommer. Renvoie [] si l'entite n'a pas d'appareil (entite YAML,
 * template, groupe) — auquel cas il faudra un rattachement manuel.
 */
export function siblingsOf(index, entityId) {
  if (!index) return [];
  const meta = index.entityMeta.get(entityId);
  if (!meta || !meta.deviceId) return [];
  const out = [];
  index.entityMeta.forEach((m, id) => {
    if (m.deviceId === meta.deviceId && id !== entityId) out.push(id);
  });
  return out;
}

/**
 * Choisit UNE entite soeur selon des criteres, par ordre de fiabilite :
 *   1. `deviceClass` — l'attribut standard de Home Assistant, le plus sur ;
 *   2. `unit` — l'unite de mesure ;
 *   3. `match` — un motif sur l'identifiant, en dernier recours seulement.
 *
 * `cles` : les clés de traduction acceptées (`person_detected`…), le nom que
 * l'intégration donne à l'entité dans toutes les langues. `sansCle` : seulement
 * les entités qui n'en ont pas — une entité qui a une clé est nommée par son
 * intégration, et un motif sur son identifiant la prendrait pour une autre
 * (lot 8 du 31/10, ADR 0312). `sauf` : les clés refusées.
 *
 * `domain` restreint au domaine voulu. Renvoie null si rien ne correspond :
 * l'appelant doit toujours prevoir l'absence.
 */
export function pickSibling(index, states, entityId, { domain, deviceClass, unit, match, cles, sansCle, sauf } = {}) {
  const ids = siblingsOf(index, entityId);
  const cleDe = (id) => { const m = index && index.entityMeta && index.entityMeta.get(id); return (m && m.translationKey) || null; };
  const ok = (id) => {
    if (domain && domaineDe(id) !== domain) return false;
    if (cles && cles.indexOf(cleDe(id)) < 0) return false;
    if (sansCle && cleDe(id)) return false;
    // `sauf` : des clés qui disent AUTRE CHOSE (lot G, M17) — un véhicule détecté n'est pas « du mouvement ».
    if (sauf && sauf.indexOf(cleDe(id)) >= 0) return false;
    const a = (states[id] && states[id].attributes) || {};
    if (deviceClass && a.device_class !== deviceClass) return false;
    // `unit` accepte une liste : la meme grandeur se publie sous plusieurs
    // unites selon l'installation — des pieds carres en mesures imperiales, une
    // duree en heures ou en secondes selon l'integration.
    if (unit && (Array.isArray(unit)
      ? unit.indexOf(a.unit_of_measurement) < 0
      : a.unit_of_measurement !== unit)) return false;
    if (match && !match.test(id)) return false;
    return true;
  };
  // Une entite de diagnostic reste acceptable ici (la batterie en est souvent
  // une), mais on prefere une entite principale si les deux existent.
  const matches = ids.filter(ok);
  if (!matches.length) return null;
  const principal = matches.find(id => {
    const m = index.entityMeta.get(id);
    return !m || !m.category;
  });
  return principal || matches[0];
}

/**
 * Les modes d'une camera : les interrupteurs de son appareil — detection de
 * mouvement, suivi, pleurs, mode prive — reconnus a leur identifiant ou a leur
 * nom, accents et casse ignores. Un interrupteur que l'on ne sait pas nommer
 * garde `cle: null` et s'affiche sous son propre nom, le nom de l'appareil en
 * moins. Une cle n'est attribuee qu'une fois : deux interrupteurs qui parlent
 * de mouvement ne feraient pas deux rangees du meme titre.
 *
 * Les entites cachees ou desactivees ne sont pas des reglages. Les capteurs et
 * les autres domaines de l'appareil non plus : une rangee est une bascule.
 * Renvoie [] pour une camera sans appareil : rien a inventer.
 */
const CAMERA_MODES = [
  // « motion tracking » parle de mouvement, mais c'est un suivi.
  ['mouvement', /^(?!.*(track|suivi))(?=.*(motion|mouvement|movement))/],
  ['suivi', /track|suivi/],
  // « cry » en debut de mot seulement : « encryption » n'est pas un pleur.
  ['pleurs', /baby|[_ .]cry|pleur|bebe/],
  ['prive', /privacy|prive|private|lens_?mask|occult/],
];

export function cameraModes(index, states, cameraId) {
  const etats = states || {};
  const pris = new Set();
  const out = [];
  siblingsOf(index, cameraId).forEach(id => {
    if (domaineDe(id) !== 'switch') return;
    const m = index.entityMeta.get(id) || {};
    if (m.hidden || m.disabled) return;
    const a = (etats[id] && etats[id].attributes) || {};
    let nom = a.friendly_name || m.name || id;
    if (m.device && sansAccents(nom).indexOf(sansAccents(m.device) + ' ') === 0) nom = nom.slice(m.device.length + 1);
    const texte = sansAccents(id + ' ' + nom);
    const trouve = CAMERA_MODES.find(([cle, re]) => !pris.has(cle) && re.test(texte));
    if (trouve) pris.add(trouve[0]);
    out.push({ id, cle: trouve ? trouve[0] : null, nom });
  });
  const rang = (cle) => cle ? CAMERA_MODES.findIndex(([k]) => k === cle) : CAMERA_MODES.length;
  return out.sort((x, y) => rang(x.cle) - rang(y.cle) || comparerTextes(x.nom, y.nom));
}

/** Un capteur compte comme « énergie » d'après sa device_class, jamais son nom. */
const ENERGY_CLASSES = new Set(['power', 'energy', 'current', 'voltage', 'gas', 'water']);

/**
 * Capacités de l'installation : ce que le dashboard peut proposer.
 *
 * Aucun test sur un entity_id. On compte par domaine et par device_class, et on
 * en déduit les vues. Une entité indisponible est comptée à part : elle existe
 * (donc la vue a un sens) mais on sait le signaler.
 */
export function capabilities({ states = {}, index = null }) {
  const counts = {};
  const byDomain = {};
  let unavailable = 0;

  const ids = index ? index.live : Object.keys(states);
  ids.forEach(id => {
    const d = domaineDe(id);
    if (!d) return;
    const st = states[id];
    if (st && enPanne(id, st)) unavailable++; // scène, bouton jamais déclenchés : pas indisponibles (05/10)
    counts[d] = (counts[d] || 0) + 1;
    if (!byDomain[d]) byDomain[d] = [];
    byDomain[d].push(id);
  });

  const has = {};
  CAP_DOMAINS.forEach(d => { has[d] = (counts[d] || 0) > 0; });

  const energySensors = (byDomain.sensor || []).filter(id => {
    const a = states[id] && states[id].attributes;
    return !!(a && ENERGY_CLASSES.has(a.device_class));
  });

  // Appareils présentables d'un domaine : les entités de configuration et de
  // diagnostic n'ont rien à faire sur une carte.
  const listOf = (domain) => (byDomain[domain] || [])
    .filter(id => {
      const m = index && index.entityMeta.get(id);
      return !(m && (m.category === 'config' || m.category === 'diagnostic'));
    })
    .map(id => ({
      id,
      name: index ? index.nameOf(id) : id,
      // `area` est un area_id ; `areaName` le libelle. Les deux servent :
      // l'identifiant pour regrouper, le nom pour afficher et pour se
      // rapprocher des pieces, qui sont designees par leur nom.
      area: index ? index.areaOf(id) : null,
      areaName: index ? index.areaNameOf(id) : null,
      device: (index && index.entityMeta.get(id) && index.entityMeta.get(id).device) || null,
      available: !!(states[id] && states[id].state !== 'unavailable' && states[id].state !== 'unknown'),
    }));

  const devices = {};
  ['vacuum', 'lawn_mower', 'climate', 'water_heater', 'camera', 'media_player',
    'cover', 'alarm_control_panel', 'lock', 'fan', 'humidifier', 'weather', 'person'].forEach(d => {
      if (has[d]) devices[d] = listOf(d);
    });

  const views = {};
  Object.keys(VIEW_CAPS).forEach(v => { views[v] = VIEW_CAPS[v].some(d => has[d]); });
  views.energie = energySensors.length > 0; // un capteur quelconque ne suffit pas

  return {
    counts, has, devices, views, energySensors,
    totals: {
      entities: ids.length,
      unavailable,
      areas: index ? index.areaList.length : 0,
      areasUsed: index ? index.areaList.filter(a => a.entities.length).length : 0,
      orphans: index ? index.orphans.length : 0,
      domains: Object.keys(counts).length,
    },
  };
}

/**
 * Hook de découverte. Les registres ne bougeant quasiment jamais en cours de
 * session, ils sont lus une fois au départ, puis de nouveau quand le NOMBRE
 * d'entités change (un appareil ajouté ou retiré) ; `refresh()` force une
 * relecture.
 */
export function useDiscovery(hass) {
  const [data, setData] = useState({ ready: false, errors: null, index: null,
    caps: null, devices: null, abilities: null, knowledge: null, health: null, raw: null });
  const startedRef = useRef(false);
  const aliveRef = useRef(true);
  /* Audit du 12/11, B17 : lus une seule fois, les registres ignoraient tout appareil ajouté pendant que la tablette
   * restait ouverte — un volet, un thermostat, un lecteur n'apparaissaient nulle part, une ampoule tombait dans « Autres »,
   * jusqu'au rechargement de la page. `vusRef` : le nombre d'états au dernier chargement, réussi OU raté (sinon un échec
   * relancerait sans fin). `armeRef` : le nombre pour lequel le minuteur attend. `loadRef` : le dernier `load` —
   * `hass` change d'identité à chaque relevé (2 s), le minuteur doit appeler celui du moment. */
  const vusRef = useRef(null);
  const armeRef = useRef(null);
  const minuteurRef = useRef(null);
  const loadRef = useRef(null);
  useEffect(() => () => { aliveRef.current = false; }, []);
  useEffect(() => () => { clearTimeout(minuteurRef.current); }, []);

  const load = useCallback(() => {
    if (!hass) return Promise.resolve(null);
    vusRef.current = Object.keys(hass.states || {}).length;
    return fetchRegistries(hass).then(reg => {
      const states = hass.states || {};
      const index = buildIndex({ ...reg, states });
      const caps = capabilities({ states, index });
      // Les appareils sont construits une fois, ici : ils ne changent qu'avec
      // les registres, pas avec les états, qui eux bougent en permanence.
      const devices = buildDevices(index, states);
      // Ce que chaque appareil sait faire, d'après ce qu'il déclare lui-même.
      const abilities = capsSummary(devices, states, index.services, index.entityMeta);
      // Ce que les attributs ne disent pas : caméras à plusieurs flux, lecteurs
      // qui ne savent qu'une moitié de ce qu'il faut afficher, appareils sans
      // matériel derrière.
      const knowledge = profilesSummary(devices, (d) => deviceCaps(d, states, index.services));
      // Des incidents, pas des symptomes : une installation ordinaire a en
      // permanence des centaines d'entites muettes sans que rien n'aille mal.
      const health = healthReport(devices, { states, meta: index.entityMeta });
      const next = { ready: true, errors: reg.errors.length ? reg.errors : null,
        index, caps, devices, abilities, knowledge, health, raw: reg };
      if (aliveRef.current) setData(next);
      return next;
    }).catch((e) => {
      // Une decouverte interrompue laissait l'ecran a « chargement » sans un
      // mot (audit 18/09) : on le dit, et l'ecran sait qu'il n'y a rien a
      // attendre.
      console.error('Loggia : découverte interrompue', e);
      if (aliveRef.current) setData(d => (d && d.ready) ? d : { ...(d || {}), ready: false, echec: true, errors: [{ type: 'decouverte', message: String((e && e.message) || e) }] });
      return null;
    });
  }, [hass]);

  loadRef.current = load;

  useEffect(() => {
    if (!hass || startedRef.current) return;
    startedRef.current = true;
    load();
  }, [hass, load]);

  /* La relance (B17) : une comparaison par relevé, jamais une découverte toutes les 2 s. Le nombre diffère du dernier
   * chargement → une relecture dans 10 s ; un nouveau nombre entre-temps réarme le délai (Home Assistant qui démarre, ou une
   * intégration qu'on ajoute, arrive par vagues) ; revenu au nombre chargé, il n'y a plus rien à relire. Un échec garde la
   * découverte d'avant (le `catch` de `load`). On ne s'abonne pas aux événements des registres : non vérifié pour un compte
   * ordinaire. */
  useEffect(() => {
    if (!hass || vusRef.current == null) return;
    const n = Object.keys(hass.states || {}).length;
    if (n === vusRef.current) {
      if (armeRef.current != null) { clearTimeout(minuteurRef.current); armeRef.current = null; }
      return;
    }
    if (n === armeRef.current) return;
    clearTimeout(minuteurRef.current);
    armeRef.current = n;
    minuteurRef.current = setTimeout(() => {
      armeRef.current = null;
      if (aliveRef.current && loadRef.current) loadRef.current();
    }, 10000);
  }, [hass]);

  return { ...data, refresh: load };
}

/**
 * Résumé lisible, pour vérifier la découverte sur une installation réelle sans
 * rien afficher dans l'interface. À appeler depuis la console du navigateur :
 *   loggiaDiscovery.report()
 */
export function report(d) {
  if (!d || !d.ready) return 'Découverte non terminée (Home Assistant absent ?)';
  const c = d.caps, t = c.totals;
  const L = [];
  L.push('Loggia · découverte v' + DISCOVERY_VERSION);
  L.push(`${t.areas} zones (${t.areasUsed} utilisées) · ${t.entities} entités · ${t.domains} domaines`);
  L.push(`${t.unavailable} entités indisponibles · ${t.orphans} sans zone`);
  if (d.errors) L.push('Registres en échec : ' + d.errors.map(e => e.type + ' (' + e.message + ')').join(', '));
  if (d.devices && d.devices.size) {
    const dv = [...d.devices.values()];
    const marques = new Set(dv.map(x => x.manufacturer).filter(Boolean));
    const integrations = new Set(dv.map(x => x.integration).filter(Boolean));
    L.push(`${dv.length} appareils (${dv.filter(x => !x.available).length} hors ligne)`
      + ` · ${marques.size} fabricants · ${integrations.size} intégrations`);
  }
  if (d.abilities && d.abilities.parCapacite.size) {
    L.push('');
    L.push('Ce que les appareils savent faire (nombre d’appareils) :');
    [...d.abilities.parCapacite.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([k, n]) => L.push('  ' + k.padEnd(24) + n));
  }
  L.push('');
  L.push('Entités par domaine :');
  Object.keys(c.counts).sort((a, b) => c.counts[b] - c.counts[a]).forEach(k => {
    L.push('  ' + k.padEnd(22) + c.counts[k]);
  });
  L.push('');
  L.push('Vues que la découverte proposerait :');
  Object.keys(c.views).forEach(v => L.push('  ' + v.padEnd(14) + (c.views[v] ? 'oui' : 'non')));
  L.push('');
  L.push('Zones détectées :');
  d.index.areaList.forEach(a => L.push('  ' + a.name.padEnd(22) + a.entities.length + ' entités'));
  if (!d.index.areaList.length) L.push('  (aucune zone configurée dans Home Assistant)');
  return L.join('\n');
}
