/* Le nom lisible d'une intégration (sorti de pannes.js au lot C, ADR 0405).
 *
 * Le rail de l'Accueil le lit au démarrage (« Zigbee2MQTT ne répond plus », `attention.js`) ; l'aide d'une panne, elle, se
 * charge à la demande avec la fiche d'une entité muette (`pannes.js`, `aidepanne.jsx`). Pur : ni React, ni Home Assistant. */
import { estPontZigbee } from './prises.js';

/* Les noms des intégrations courantes, tels que leurs fabricants les écrivent : des noms propres, qui ne se traduisent pas. */
const NOMS_INTEGRATIONS = {
  zha: 'Zigbee (ZHA)', zigbee2mqtt: 'Zigbee2MQTT', deconz: 'deCONZ', hue: 'Philips Hue', zwave_js: 'Z-Wave', matter: 'Matter', thread: 'Thread',
  mqtt: 'MQTT', esphome: 'ESPHome', shelly: 'Shelly', tasmota: 'Tasmota', tplink: 'TP-Link', wiz: 'WiZ', yeelight: 'Yeelight', lifx: 'LIFX',
  wled: 'WLED', xiaomi_miio: 'Xiaomi', broadlink: 'Broadlink', sonos: 'Sonos', cast: 'Google Cast', apple_tv: 'Apple TV',
  androidtv: 'Android TV', androidtv_remote: 'Android TV', samsungtv: 'Samsung TV', webostv: 'LG webOS', tuya: 'Tuya',
  smartthings: 'SmartThings', netatmo: 'Netatmo', alexa_media: 'Alexa Media', alexa_devices: 'Alexa Devices', nest: 'Google Nest', ring: 'Ring', tado: 'tado°',
  somfy: 'Somfy', overkiz: 'Overkiz', ecovacs: 'Ecovacs', roborock: 'Roborock', switchbot: 'SwitchBot', nuki: 'Nuki', reolink: 'Reolink',
  unifiprotect: 'UniFi Protect', xiaomi_ble: 'Xiaomi BLE', bthome: 'BTHome', meross_cloud: 'Meross',
  sonoff: 'Sonoff', tibber: 'Tibber',
};
/** L'intégration qui compte : MQTT derrière un pont Zigbee2MQTT est Zigbee2MQTT (`pont` : `{ fabricant, modele }` de l'appareil par lequel il passe). */
export function integrationDeLaPanne(plateforme, pont = null) {
  const p = String(plateforme || '');
  return p === 'mqtt' && estPontZigbee(pont) ? 'zigbee2mqtt' : p;
}
/** Son nom lisible : le nom courant, sinon l'identifiant, sa première lettre en capitale. */
export function nomIntegration(p) {
  if (!p) return '';
  return NOMS_INTEGRATIONS[p] || (p.charAt(0).toUpperCase() + p.slice(1).replace(/_/g, ' '));
}
