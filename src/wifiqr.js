/* ── La chaîne qu'un téléphone lit pour rejoindre un réseau Wi-Fi ────────────
 *
 *   WIFI:T:<sécurité>;S:<ssid>;P:<mot de passe>;;
 *
 * Module pur, qui ne fait que fabriquer cette chaîne. Elle contient le mot de
 * passe du réseau : elle ne sort d'ici que par la valeur de retour — rien n'est
 * écrit dans une console, rien n'est stocké, et le message de l'erreur ne
 * reprend aucune des valeurs reçues.
 */

/* WPA couvre WPA et WPA2, SAE est WPA3, WEP existe encore sur de vieux
 * routeurs, nopass est le réseau ouvert. */
export const SECURITES_WIFI = ['WPA', 'SAE', 'WEP', 'nopass'];

/* Une valeur qu'on ne reconnaît pas ne doit pas fabriquer un code qui ne
 * marche pas : on retombe sur WPA, le cas courant. La casse ne compte pas
 * (« wep » est bien WEP, pas WPA). */
function securiteConnue(securite) {
  const voulue = String(securite ?? '').trim().toLowerCase();
  return SECURITES_WIFI.find((s) => s.toLowerCase() === voulue) || 'WPA';
}

/* Faux pour un réseau ouvert ou à chiffrement faible : l'écran qui montre le
 * code doit alors le dire. */
export function securiteSure(securite) {
  const s = securiteConnue(securite);
  return s === 'WPA' || s === 'SAE';
}

/* Les cinq caractères que le format réserve, et eux seuls : une barre oblique
 * inverse devant chacun. Le reste (accents, espaces, symboles) passe tel quel. */
const echapper = (valeur) => valeur.replace(/[\\;,:"]/g, '\\$&');

export function chaineWifi({ ssid, motdepasse, securite, masque } = {}) {
  const nom = String(ssid ?? '');
  if (!nom) throw new Error('Nom de réseau manquant.');
  const secret = String(motdepasse ?? '');
  // Un réseau sans mot de passe est un réseau ouvert, quoi qu'on ait demandé :
  // un T:WPA avec P: vide ne se connecterait nulle part.
  const type = secret === '' ? 'nopass' : securiteConnue(securite);
  const champs = [`T:${type}`, `S:${echapper(nom)}`, `P:${type === 'nopass' ? '' : echapper(secret)}`];
  if (masque) champs.push('H:true');
  return `WIFI:${champs.join(';')};;`;
}
