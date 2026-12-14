/* ── Une fenêtre BASCULÉE : la poignée qui le dit (lot G, ADR 0409 ; M9) ─────────────────────────────────────────────────────
 *
 * Le contact d'une fenêtre à poignée ne connaît que deux états : fermée, ou pas. Une fenêtre en position oscillo-battante (le vantail
 * incliné par le haut, l'air passe, la pièce se refroidit sans qu'elle soit « grande ouverte ») y est « ouverte » — et rien ne la
 * distingue d'un vantail ouvert en grand. Certains capteurs de poignée, eux, publient la position : un `sensor` à valeurs fermées,
 * basculée, ouverte.
 *
 * On ne le reconnaît ni à son nom ni à son identifiant. Il se reconnaît à ce qu'il PUBLIE : un `sensor` du même appareil que le
 * contact, dont la liste de valeurs (`options`) contient à la fois un mot de la bascule, un mot de l'ouvert et un mot du fermé —
 * dans l'une des sept langues. Les trois à la fois : une liste qui ne dirait que « ouvert / fermé » est un contact de plus, et une
 * qui ne parlerait que de bascule n'a pas de fermé à comparer. Sans cette poignée, rien ne change : le contact seul décide, comme avant.
 *
 * Le contact reste maître de « ouverte ou fermée » : une poignée qui dit « basculée » pendant que le contact dit « fermée »
 * (un contact en retard, une fenêtre qui vient de se rabattre) ne rouvre rien. « Basculée » ne vient QUE préciser une ouverture.
 * Les listes de mots sont écrites ici et recopiées dans `custom_components/loggia/basculee.py` (le serveur prévient aussi) :
 * `tests/lotg_ouvertures.test.mjs` lit les deux et refuse qu'elles divergent. Sans JSX, sans React : la tuile et la popup, chargées
 * à la demande, le lisent toutes deux. */

/** Les débuts de mots qui disent « incliné par le haut » : oscillo-battant, tilt, Kipp, inclinée, basculée, kantelen, uchylone. */
export const RACINES_BASCULE = ['tilt', 'kipp', 'gekipp', 'inclin', 'bascul', 'basculat', 'kantel', 'gekanteld', 'uchyl', 'ribalt', 'oscillo'];
/** Les mots entiers qui disent « ouvert ». */
export const MOTS_OUVERT = ['open', 'opened', 'opening', 'ouvert', 'ouverte', 'offen', 'geoffnet', 'abierto', 'abierta', 'aperto', 'aperta', 'otwarte', 'otwarty', 'geopend'];
/** Les mots entiers qui disent « fermé ». */
export const MOTS_FERME = ['closed', 'close', 'closing', 'ferme', 'fermee', 'geschlossen', 'zu', 'cerrado', 'cerrada', 'chiuso', 'chiusa', 'zamkniete', 'zamkniety', 'gesloten', 'dicht'];

/** Les mots d'une valeur, sans accents ni casse ni ponctuation : « Kippstellung » → ['kippstellung'], « fermée » → ['fermee']. */
export function motsDe(valeur) {
  return String(valeur == null ? '' : valeur).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
const dit = (valeur, racines, entiers) => motsDe(valeur).some(m => (racines || []).some(r => m.indexOf(r) === 0) || (entiers || []).indexOf(m) >= 0);
/** Cette valeur dit-elle « basculée » ? */
export const ditBascule = (valeur) => dit(valeur, RACINES_BASCULE, null);
/** Cette valeur dit-elle « ouverte » ? (Une valeur qui dit aussi la bascule n'est pas l'ouvert tout court.) */
export const ditOuvert = (valeur) => !ditBascule(valeur) && dit(valeur, null, MOTS_OUVERT);
/** Cette valeur dit-elle « fermée » ? */
export const ditFerme = (valeur) => !ditBascule(valeur) && dit(valeur, null, MOTS_FERME);

/** Une liste de valeurs est-elle celle d'une poignée à trois positions ? Les trois mots, ni un de moins. */
export function estListePoignee(options) {
  const l = Array.isArray(options) ? options.filter(o => typeof o === 'string') : [];
  return l.some(ditBascule) && l.some(ditOuvert) && l.some(ditFerme);
}

/**
 * La poignée parmi les entités d'un appareil : `{ id, bascule }` — `bascule` vrai quand elle dit « basculée » à cet instant —, ou
 * null. `ids` : les entités du même appareil que le contact (`entitesAppareilDe`) ; `S` : les états. Un `sensor` muet (indisponible,
 * inconnu) n'est pas lu : on ne tire rien d'une poignée qui ne répond pas, le contact décide seul.
 */
export function poigneeDe(ids, S) {
  if (!Array.isArray(ids) || !S) return null;
  for (const id of ids) {
    if (typeof id !== 'string' || id.indexOf('sensor.') !== 0) continue;
    const st = S[id];
    if (!st || !estListePoignee((st.attributes || {}).options)) continue;
    if (st.state === 'unavailable' || st.state === 'unknown') return null;
    return { id, bascule: ditBascule(st.state) };
  }
  return null;
}
