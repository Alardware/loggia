/* ── La lecture des listes de tâches : vivante (ADR 0401) ─────────────────
 *
 * Les listes se lisaient toutes les cinq minutes, et quand le NOMBRE d'une
 * liste bougeait : un article renommé, une date changée ou une quantité
 * corrigée dans l'application de la liste attendaient le sondage. Home
 * Assistant sait pousser le contenu — `todo/item/subscribe` envoie la liste à
 * l'abonnement, puis à chaque changement, d'où qu'il vienne. On s'y abonne ; si
 * l'abonnement échoue (un Home Assistant plus ancien, une liste qui le refuse),
 * cette liste-là se relit par le service, chaque minute.
 *
 * Chargé à la demande par `useTodos` : le démarrage n'a pas à porter la
 * lecture. Les articles TERMINÉS sont lus aussi — la carte des courses les
 * montre repliés, pour les remettre à faire et vider les achetés —, mais en
 * nombre borné : une liste locale en garde des centaines. */

import { lireTodo } from './todos.js';
import { lireFrequences, marquerRecurrentes } from './recurrentes.js';

/** Combien d'articles terminés on garde par liste. */
export const TERMINES_GARDES = 40;

/** Les articles d'une liste : tous ceux à faire, et les derniers terminés. */
export function garderTermines(items, n = TERMINES_GARDES) {
  const l = Array.isArray(items) ? items : [];
  const faits = l.filter(x => x && x.status === 'completed');
  if (faits.length <= n) return l;
  const sortent = new Set(faits.slice(0, faits.length - n));
  return l.filter(x => !sortent.has(x));
}

/** Une liste lue par le service `todo.get_items` — le repli de l'abonnement. */
async function lireParService(ws, id) {
  const r = await ws({ type: 'call_service', domain: 'todo', service: 'get_items',
    target: { entity_id: id }, service_data: { status: ['needs_action', 'completed'] }, return_response: true });
  /* La réponse arrive sous `response[entity_id].items`, et selon la version sous `response.response`. On accepte les deux
   * plutôt que de parier sur une. */
  const rep = (r && (r.response || r)) || {};
  return ((rep[id] || {}).items) || [];
}

/**
 * Suit les listes et rend `{ stop, relire }`.
 *
 * `lesListes()` rend les listes d'aujourd'hui (nom, teinte) : lues au moment de
 * dire les tâches, pour qu'un nom changé se voie sans réabonner. `surTaches`
 * reçoit toutes les tâches, à chaque changement et toutes les cinq minutes —
 * l'heure qui passe fait glisser une tâche en retard sans qu'on touche à rien.
 */
export function suivreListes(hass, lesListes, surTaches) {
  const brut = new Map();
  const repli = new Set();
  const desabos = [];
  let mort = false;
  const ws = hass.callWS.bind(hass);
  // Les fréquences des tâches qui reviennent (ADR 0401, M15) : lues au serveur, relues à chaque `relire`.
  let regles = {};
  const conn = hass.connection;

  const dire = () => {
    if (mort) return;
    const maintenant = new Date();
    const tous = [];
    for (const l of lesListes()) for (const it of garderTermines(brut.get(l.id))) tous.push(lireTodo(it, l, maintenant));
    surTaches(marquerRecurrentes(tous, regles, maintenant));
  };
  const relireFrequences = () => lireFrequences(hass).then((r) => { regles = r; dire(); });
  const relireRepli = async () => {
    for (const id of [...repli]) {
      try { brut.set(id, await lireParService(ws, id)); } catch { /* une liste qui refuse ne prive pas les autres */ }
    }
    dire();
  };

  const ids = lesListes().map(l => l.id);
  relireFrequences();
  for (const id of ids) {
    const sansAbonnement = () => { repli.add(id); relireRepli(); };
    if (!conn || typeof conn.subscribeMessage !== 'function') { sansAbonnement(); continue; }
    Promise.resolve(conn.subscribeMessage((m) => { brut.set(id, (m && m.items) || []); dire(); }, { type: 'todo/item/subscribe', entity_id: id }))
      .then((desabo) => { if (mort) desabo(); else desabos.push(desabo); }, () => { if (!mort) sansAbonnement(); });
  }
  const minute = setInterval(() => { if (repli.size) relireRepli(); }, 60000);
  const cinqMinutes = setInterval(dire, 5 * 60000);
  return {
    relire: () => { relireFrequences(); if (repli.size) relireRepli(); },
    stop: () => { mort = true; clearInterval(minute); clearInterval(cinqMinutes); desabos.forEach(d => { try { d(); } catch { /* déjà fermé */ } }); },
  };
}
