/* Le nom d'une carte, ici ou dans toutes les vues (24/12, audit des utilisateurs, U13 ; ADR 0418).
 *
 * Un nom se range dans l'agencement de la vue où on l'écrit (`labels`), et, pour un favori de l'Accueil, dans son entrée
 * (`nom`). « Toutes les vues » écrit donc le même nom à chacun de ces endroits — ceux où la carte se montre, et du profil
 * actif seulement : `cfgSet` ne touche que sa part. Les vues personnalisées, communes à toute la maison, n'en sont pas.
 *
 * Rien n'est remplacé en silence : `vuesDeLaCarte` rend le nom que chaque vue porte déjà, la feuille le dit avant
 * d'enregistrer, et `poserNoms` rend de quoi tout remettre. */
import { cfgSet } from '../state.js';
import { cvId, cvKey } from '../ui.jsx';
import { lireEpingles } from '../app/noyau.jsx';
import { layoutOf, setLayout } from './disposition.jsx';

export const FAVORIS = 'loggia_epingles';

/** Un favori avec ce nom ; vide, il reprend celui de son appareil. Une compacte sans rien d'autre redevient son identifiant seul. */
export function cvAvecNom(x, nom) {
  const propre = String(nom || '').trim();
  const { nom: _ancien, ...reste } = typeof x === 'string' ? { t: 'compacte', id: x } : x;
  if (propre) return { ...reste, nom: propre };
  return reste.t === 'compacte' && Object.keys(reste).length === 2 ? reste.id : reste;
}

/** La carte est-elle dans cette vue ? `derive` : la découverte l'y propose. */
const montree = (L, id, derive) => !(L.removed || []).includes(id) && (derive || (L.added || []).includes(id));

/** Les endroits où la carte de l'entité `id` se montre : `[{ cle, scope, titre, nom }]`, `nom` vide quand elle n'en porte pas.
 *  `vues` : `[{ cle, scope, titre, derive }]`. Chaque favori de l'entité compte, une jauge et un graphique ont chacun le leur. */
export function vuesDeLaCarte(id, vues, titreFavoris) {
  return [
    ...vues.filter(v => montree(layoutOf(v.cle, v.scope), id, v.derive))
      .map(({ cle, scope, titre }) => ({ cle, scope, titre, nom: (layoutOf(cle, scope).labels || {})[id] || '' })),
    ...lireEpingles().filter(x => cvId(x) === id)
      .map(x => ({ cle: FAVORIS, scope: cvKey(x), titre: titreFavoris, nom: (typeof x === 'object' && x.nom) || '' })),
  ];
}

/** Les vues dont le nom, déjà choisi, ne serait plus le même. */
export const nomsRemplaces = (vues, nom) => vues.filter(v => v.nom && v.nom !== String(nom || '').trim());

/** Pose `v.nom` à chaque endroit. Rend les endroits et leur nom d'avant : rappelée avec eux, elle remet tout. */
export function poserNoms(id, vues) {
  const avant = [];
  for (const v of vues.filter(x => x.cle !== FAVORIS)) {
    const labels = { ...(layoutOf(v.cle, v.scope).labels || {}) };
    avant.push({ ...v, nom: labels[id] || '' });
    if (v.nom) labels[id] = v.nom; else delete labels[id];
    setLayout(v.cle, v.scope, { labels: Object.keys(labels).length ? labels : null });
  }
  const favoris = new Map(vues.filter(x => x.cle === FAVORIS).map(v => [v.scope, v]));
  if (favoris.size) {
    const eps = lireEpingles().map((x) => {
      const v = favoris.get(cvKey(x));
      if (!v) return x;
      const neuf = cvAvecNom(x, v.nom);
      // Nommée, une compacte change de clé (`light.x` → `compacte:light.x`) : c'est la neuve qu'on retrouvera.
      avant.push({ ...v, scope: cvKey(neuf), nom: (typeof x === 'object' && x.nom) || '' });
      return neuf;
    });
    cfgSet({ [FAVORIS]: eps.length ? eps : null });
  }
  return avant;
}
