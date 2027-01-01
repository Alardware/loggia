/* Les polices que l'écran emploie vraiment (31/12, ADR 0447).
 *
 * Paramètres › À propos écrivait « Manrope · Newsreader » pour tout le monde, alors que chaque thème a les siennes. On lit donc
 * les deux variables que le thème pose, celle du texte (`--o-font`) et celle des titres (`--o-serif`).
 *
 * Certains thèmes prennent la police de l'appareil : elle n'a pas de nom à montrer, et Loggia ne l'héberge pas. */

const DE_L_APPAREIL = /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|ui-rounded|sans-serif|serif)$/i;

/** La première police d'une pile CSS ; null pour celle de l'appareil, undefined quand la pile est vide. */
export function premierePolice(pile) {
  const nom = String(pile || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
  return !nom ? undefined : DE_L_APPAREIL.test(nom) ? null : nom;
}

/** Les polices d'un thème, chacune une fois : `noms` pour celles que Loggia héberge, `appareil` quand l'une est celle de l'appareil. */
export function policesDe(texte, titres) {
  const lues = [premierePolice(texte), premierePolice(titres)].filter((p) => p !== undefined);
  return { noms: [...new Set(lues.filter(Boolean))], appareil: lues.includes(null) };
}

const nu = (famille) => String(famille).replace(/['"]/g, '').trim().toLowerCase();

/** Un de ces noms n'est-il pas dans `faces`, les polices que la page sait charger ? « Suivre le thème de Home Assistant » peut en nommer une
 *  que l'appareil a, ou non, mais que Loggia ne sert pas (01/01, ADR 0448). Sans liste à lire, on ne dit rien de plus. */
export function dAilleurs(noms, faces) {
  const connues = new Set([...(faces || [])].map((f) => nu(f.family)));
  return connues.size > 0 && noms.some((n) => !connues.has(nu(n)));
}

/** Celles de la page affichée ; `ailleurs` quand l'une n'est pas servie par Loggia. */
export function policesAffichees() {
  try {
    const css = getComputedStyle(document.documentElement);
    const lues = policesDe(css.getPropertyValue('--o-font'), css.getPropertyValue('--o-serif'));
    return { ...lues, ailleurs: dAilleurs(lues.noms, document.fonts) };
  } catch { return { noms: [], appareil: false, ailleurs: false }; }
}
