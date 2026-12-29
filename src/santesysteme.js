/* ── La santé du système en un coup d'œil (lot H, ADR 0410, S1) ──
 *
 * Pur, chargé avec la vue Système. La vue savait déjà dire chaque défaut (`alertesSysteme`) ; ce module les REGROUPE par zone — la
 * machine, le disque, les sauvegardes, les modules, les intégrations, le journal, les mises à jour, les piles — pour que
 * l'administrateur lise « 3 points à regarder » plutôt que sept lignes, et pour que chaque zone ait SON lien.
 *
 * Il n'y a PAS de note sur 100 : un chiffre qui descend sans dire pourquoi fait peur et n'apprend rien. Il y a un nombre de points
 * — ceux qui demandent un regard (niveau « bad » ou « warn ») — et, en dessous, ce qui est seulement bon à savoir (« info » : des
 * mises à jour, des piles), qui ne compte pas. Un point par ZONE, jamais un par incident : trois modules en erreur font une ligne.
 *
 * Rien ici ne sonne : le rail de l'Accueil ne reçoit aucune ligne de plus. */
import { trN } from './i18n.js';

export const ORDRE_ZONES = ['machine', 'disque', 'sauvegarde', 'modules', 'integrations', 'journal', 'maj', 'piles'];
const RANG = { bad: 0, warn: 1, info: 2 };

/** Le service est-il publié ? Les services vivants de Home Assistant font foi ; sans eux, ceux que l'index du composant a lus. */
export function serviceDisponible(hass, index, domaine, service) {
  const a = (s) => !!(s && s[domaine] && s[domaine][service]);
  const vivants = hass && hass.services && typeof hass.services === 'object' && Object.keys(hass.services).length ? hass.services : null;
  return vivants ? a(vivants) : a(index && index.services);
}

/** La zone d'une alerte de `alertesSysteme`, d'après sa clé. */
export function zoneDe(cle) {
  const c = String(cle || '');
  if (c === 'horsligne' || c === 'memoire' || c === 'temperature') return 'machine';
  if (c === 'disque' || c === 'disque-prevision') return 'disque';
  if (c === 'sauvegarde' || c === 'sauvegarde-lieu') return 'sauvegarde';
  if (c.indexOf('module:') === 0) return 'modules';
  return null;
}

/** Où mène le lien d'une zone : une ancre de la page, ou une autre vue (avec, pour Paramètres, la section à ouvrir). */
export function lienDeZone(zone) {
  switch (zone) {
    case 'machine': case 'disque': return { type: 'ancre', cible: 'mesures' };
    case 'sauvegarde': return { type: 'ancre', cible: 'versions' };
    case 'modules': return { type: 'ancre', cible: 'modules' };
    case 'journal': return { type: 'ancre', cible: 'journal' };
    case 'maj': return { type: 'vue', vue: 'parametres', section: 'maj' };
    // Les intégrations muettes et les piles se lisent déjà au rail « À surveiller » de l'Accueil.
    default: return { type: 'vue', vue: 'accueil' };
  }
}

const pire = (l) => l.slice().sort((a, b) => RANG[a.niveau] - RANG[b.niveau])[0];

/**
 * Les points, un par zone, du plus grave au plus léger puis dans l'ordre fixe des zones : `[{ zone, niveau, texte, n }]`.
 * `alertes` : celles d'`alertesSysteme` ; `muettes` : `integrationsTombees(...)` ; `majEnAttente` et `piles` : des comptes ;
 * `bruyantes` : `integrationsBruyantes(...).frequentes`.
 */
export function pointsDeSante({ alertes = [], muettes = [], majEnAttente = 0, piles = 0, bruyantes = [] } = {}) {
  const parZone = {};
  (alertes || []).forEach(a => { const z = zoneDe(a && a.cle); if (z) (parZone[z] = parZone[z] || []).push(a); });
  const points = [];
  ['machine', 'disque', 'sauvegarde'].forEach(z => {
    const l = parZone[z];
    if (l && l.length) { const a = pire(l); points.push({ zone: z, niveau: a.niveau || 'warn', texte: a.texte, n: l.length }); }
  });
  const mods = parZone.modules || [];
  if (mods.length) points.push({ zone: 'modules', niveau: 'bad', n: mods.length, texte: mods.length === 1 ? mods[0].texte : trN(mods.length, '{n} module est en erreur', '{n} modules sont en erreur') });
  const mu = Array.isArray(muettes) ? muettes : [];
  if (mu.length) points.push({ zone: 'integrations', niveau: 'warn', n: mu.length, texte: trN(mu.length, '{n} intégration ne répond plus', '{n} intégrations ne répondent plus') });
  const br = Array.isArray(bruyantes) ? bruyantes : [];
  if (br.length) {
    points.push({ zone: 'journal', niveau: 'warn', n: br.length, texte: br.length === 1
      ? trN(br[0].compte, '{nom} : {n} erreur dans le journal', '{nom} : {n} erreurs dans le journal', { nom: br[0].origine })
      : trN(br.length, '{n} intégration écrit beaucoup d’erreurs', '{n} intégrations écrivent beaucoup d’erreurs') });
  }
  if (majEnAttente > 0) points.push({ zone: 'maj', niveau: 'info', n: majEnAttente, texte: trN(majEnAttente, '{n} mise à jour en attente', '{n} mises à jour en attente') });
  if (piles > 0) points.push({ zone: 'piles', niveau: 'info', n: piles, texte: trN(piles, '{n} pile à changer', '{n} piles à changer') });
  return points.sort((a, b) => RANG[a.niveau] - RANG[b.niveau] || ORDRE_ZONES.indexOf(a.zone) - ORDRE_ZONES.indexOf(b.zone));
}

/** Combien de points demandent un regard : ni « info » ni rien. C'est le nombre de la pastille de l'en-tête. */
export const aRegarder = (points) => (Array.isArray(points) ? points : []).filter(p => p.niveau !== 'info').length;

/** Les clés `bat:` de la veille des piles signalées par le serveur : combien de piles à changer. `S` : les états ; une pile que Home
 *  Assistant ne donne plus (son appareil désactivé) ne compte pas, comme sur l'Accueil (ADR 0423). */
export const pilesASignaler = (signales, S = null) => (Array.isArray(signales) ? signales : [])
  .filter(k => typeof k === 'string' && k.indexOf('bat:') === 0 && (!S || !!S[k.slice(4)])).length;
