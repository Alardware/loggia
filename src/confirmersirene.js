/* ── Déclencher une sirène : un second appui (24/12, U3 de l'audit ; ADR 0417) ──
 *
 * L'interrupteur d'une sirène l'allumait d'un seul appui, juste au-dessus de « Test sonore ». Le premier appui pose maintenant
 * la question, « Déclencher la sirène ? », à la place de sa phrase ; le second l'envoie ; six secondes, Échap, ou une sirène
 * allumée entre-temps la défont. L'éteindre part tout de suite : on ne discute pas avec un bruit. C'est la question d'une prise
 * protégée (`useDemandeCoupure`), dans l'autre sens. Partout où une sirène s'allume à la main : sa carte, la compacte, la carte
 * d'une pièce, la ligne d'une fiche, le gros interrupteur — `siren` ou un switch qui se nomme ainsi (`estSirene`). */
import { useDemandeCoupure } from './cartes/prise.jsx';
import { estSirene } from './attention.js';

/** `{ posee, passe }` : la question est posée ; `passe()` — l'appui — rend vrai s'il doit partir. `sirene` : déjà su par l'appelant. */
export function useQuestionSirene(id, st, on, sirene = estSirene(id, st)) {
  const eteinte = sirene && !on;
  const [demande, setDemande] = useDemandeCoupure(eteinte);
  const posee = eteinte && demande;
  const passe = () => {
    const part = !eteinte || posee;
    setDemande(!part);
    return part;
  };
  return { posee, passe };
}
