/* Lire l'historique sans travail en double (rapidité sur appareils lents, 10/12, ADR 0398 ; P6a, P3b).
 *
 * P6a — PLUSIEURS ENTITÉS, UNE REQUÊTE. La fiche Confort d'une pièce lisait chaque mesure à part (température,
 * humidité, CO₂, bruit : quatre `history/period`), l'historique de Système chacune de ses courbes. Un navigateur ne
 * mène que six requêtes à la fois vers un même serveur : sur un réseau lent, elles s'attendaient. `filter_entity_id`
 * accepte une liste séparée par des virgules ; Home Assistant rend une liste par entité qui a un historique, la
 * première ligne portant son `entity_id` — l'ordre n'est pas garanti, on range donc par nom. Si la lecture groupée
 * échoue, chaque entité se relit seule, comme avant : une entité au nom refusé ne prive pas les autres de leur courbe.
 *
 * P3b — UNE MÊME LECTURE NE PART QU'UNE FOIS. Deux écrans qui demandent la même courbe au même moment (la carte d'un
 * chauffage et la fiche du thermostat, ouverte pendant que la carte lit) partagent la même réponse, gardée cinq
 * secondes. Une lecture restée sans réponse trente secondes ne retient plus les suivantes : on relit.
 * La réponse est PARTAGÉE : qui la lit ne la modifie pas.
 */

/** Combien de temps une réponse se partage encore (ms). */
export const GARDE_LECTURE_MS = 5000;
/** Au-delà, une lecture sans réponse ne se partage plus : la suivante repart. */
export const EN_VOL_MAX_MS = 30000;
const LECTURES = new Map(); // cle → { p, debut, fin } ; fin = 0 tant que la réponse n'est pas venue

/**
 * `lire()` une fois pour tous ceux qui demandent `cle` en même temps : la promesse en vol, ou répondue depuis moins
 * de `garde` ms, se partage. Un échec ne se garde pas : la demande suivante relit.
 */
export function lireUneFois(cle, lire, { garde = GARDE_LECTURE_MS, maintenant = Date.now() } = {}) {
  for (const [k, e] of LECTURES) {
    if (e.fin ? maintenant - e.fin >= garde : maintenant - e.debut >= EN_VOL_MAX_MS) LECTURES.delete(k);
  }
  const deja = LECTURES.get(cle);
  if (deja) return deja.p;
  let p;
  try { p = Promise.resolve(lire()); } catch (err) { p = Promise.reject(err); }
  const e = { p, debut: maintenant, fin: 0 };
  LECTURES.set(cle, e);
  p.then(() => { e.fin = Date.now(); }, () => { if (LECTURES.get(cle) === e) LECTURES.delete(cle); });
  return p;
}

/** Pour les tests : plus rien en vol ni gardé. */
export function oublierLectures() { LECTURES.clear(); }

/**
 * La réponse de `history/period` rangée par entité : `{ id: liste }`, une liste vide pour une entité sans historique
 * dans la fenêtre (Home Assistant ne la rend pas). Une seule entité demandée : la première liste est la sienne.
 */
export function rangerParEntite(res, ids) {
  const out = {};
  ids.forEach(id => { out[id] = []; });
  if (!Array.isArray(res)) return out;
  if (ids.length === 1) { out[ids[0]] = Array.isArray(res[0]) ? res[0] : []; return out; }
  const parNom = new Map(ids.map(id => [String(id).toLowerCase(), id]));
  res.forEach(l => {
    const nom = Array.isArray(l) && l.length && l[0] ? l[0].entity_id : null;
    const id = nom ? parNom.get(String(nom).toLowerCase()) : null;
    if (id) out[id] = l;
  });
  return out;
}

/**
 * L'historique de `ids` depuis `debut` (ISO) en UNE lecture : `{ id: liste | null }` — null pour une entité dont la
 * lecture a échoué. `suite` : la fin du chemin (`&minimal_response&no_attributes` par défaut).
 */
export function lireHistoriques(h, debut, ids, suite = '&minimal_response&no_attributes') {
  const uniques = [...new Set((ids || []).filter(Boolean))];
  const chemin = (liste) => 'history/period/' + debut + '?filter_entity_id=' + liste.map(encodeURIComponent).join(',') + suite;
  const une = (id) => new Promise((ok) => ok(h.callApi('GET', chemin([id])))).then(r => rangerParEntite(r, [id])[id], () => null);
  if (!uniques.length) return Promise.resolve({});
  return new Promise((ok) => ok(h.callApi('GET', chemin(uniques))))
    .then(r => rangerParEntite(r, uniques), () => (uniques.length === 1
      ? { [uniques[0]]: null }
      : Promise.all(uniques.map(une)).then(listes => Object.fromEntries(uniques.map((id, i) => [id, listes[i]])))));
}
