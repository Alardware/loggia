/* ── Ce qu'« Annuler » ne remet pas, et qu'il dit (29/12, ADR 0441) ──
 *
 * « Bonne nuit » verrouille la porte et coupe la musique. « Annuler » rallumait les lampes et remontait les volets, sans un mot sur le
 * reste : on croyait la porte rouverte, et la musique ne revenait pas. La règle reste (annuler.js) : on ne déverrouille pas et on ne
 * relance pas une lecture d'un geste de rattrapage. Le bandeau le dit (`chrome/suitealarme.jsx`), comme pour l'alarme (ADR 0417).
 *
 * Avant un scénario, une scène ou un script, on retient l'état des serrures et des lecteurs (`avantSansRetour`) ; après « Annuler », on
 * compare. Dans les deux sens : une porte qu'il a DÉVERROUILLÉE le reste aussi, et c'est ce qu'il faut savoir en premier. Pur. */

const FERMEE = ['locked', 'locking'];
const OUVERTE = ['unlocked', 'unlocking', 'open', 'opening'];
const JOUE = ['playing', 'buffering'];
/** Une panne ne dit rien : un lecteur muet n'a pas été coupé par le geste, il a perdu le réseau. */
const ARRETE = ['paused', 'idle', 'off', 'standby', 'on'];

/** Les serrures et les lecteurs lisibles, avant le geste : `{ id: état }`. */
export function avantSansRetour(S) {
  const avant = {};
  for (const [id, st] of Object.entries(S || {})) if (/^(lock|media_player)\./.test(id) && st && (id[0] === 'l' ? [...FERMEE, ...OUVERTE] : [...JOUE, ...ARRETE]).includes(st.state)) avant[id] = st.state;
  return avant;
}

/** Ce qui a changé depuis `avant` (`{ id: état }`) et ne reviendra pas : `['deverrouillee:1', 'verrouillee:2', 'coupee:1', 'lancee:1']`, chacun s'il y en a. */
export function restesDe(avant, S) {
  const n = { deverrouillee: 0, verrouillee: 0, coupee: 0, lancee: 0 };
  for (const [id, etat] of Object.entries(avant || {})) {
    const ici = S && S[id] ? S[id].state : null;
    if (id.startsWith('lock.')) {
      if (FERMEE.includes(etat) && OUVERTE.includes(ici)) n.deverrouillee += 1;
      else if (OUVERTE.includes(etat) && FERMEE.includes(ici)) n.verrouillee += 1;
    } else if (JOUE.includes(etat) && ARRETE.includes(ici)) n.coupee += 1;
    else if (ARRETE.includes(etat) && JOUE.includes(ici)) n.lancee += 1;
  }
  return Object.keys(n).filter(k => n[k]).map(k => k + ':' + n[k]);
}
