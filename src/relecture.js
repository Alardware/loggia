/* Relire l'état aussitôt après une commande (rapidité sur appareils lents, 10/12, ADR 0398, P10a).
 *
 * Le pont relève l'état de Home Assistant toutes les deux secondes (`tournerPont`, app/noyau.jsx). Une commande
 * confirmée par Home Assistant attendait donc jusqu'à deux secondes avant de se voir à l'écran : l'état d'avance
 * (`useOptimiste`) tenait le geste, mais tout ce qui n'en a pas — la tuile d'une pièce, un compteur, la fiche
 * ouverte à côté — restait en retard. `actions.js` dit ici qu'une commande vient d'aboutir ; le pont, qui s'y est
 * abonné, relit tout de suite, puis une fois encore un peu plus tard pour les appareils qui confirment en différé.
 *
 * Sans React ni Home Assistant : une liste d'écoutes, rien d'autre.
 */
const ECOUTES = new Set();

/** `f()` à chaque commande aboutie ; rend de quoi se désabonner. */
export function surCommande(f) {
  ECOUTES.add(f);
  return () => { ECOUTES.delete(f); };
}

/** Une commande vient d'aboutir : chaque écoute est prévenue. Une écoute qui lève ne prive pas les autres. */
export function commandeEnvoyee() {
  ECOUTES.forEach((f) => { try { f(); } catch { /* une écoute cassée n'arrête ni les autres ni la commande */ } });
}
