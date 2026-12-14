/* La feuille de la page n'est plus redemandée par les morceaux chargés à la demande (10/12, ADR 0395).
 *
 * Constat, mesuré le 10/12 sur un téléphone lent simulé (Slow 4G, processeur divisé par quatre) : au premier `import()`,
 * le navigateur téléchargeait `index-<hash>.css` — 109 Ko, demandé vers 14,7 s — alors que la page l'avait déjà. Vite
 * cite la feuille de l'entrée dans le `__vite__mapDeps` de chaque morceau qui en dépend, et son chargeur ne la reconnaît
 * déjà présente que par une balise `<link>` de même adresse. Or `pack_frontend.py` l'INTÈGRE à `index.html` (une balise
 * `<style>`, pas de `<link>`) : le chargeur ne la voyait pas, et la retéléchargeait. La démo en ligne, qui garde le
 * `<link>`, n'avait pas ce défaut.
 *
 * L'option prévue pour trier ces listes (`build.modulePreload.resolveDependencies`) ne reçoit jamais les feuilles : Vite
 * les rajoute après elle. Ce greffon passe donc APRÈS Vite (`order: 'post'`) et ôte des listes les seules feuilles que
 * la page porte elle-même — celles de l'entrée et de ce qu'elle importe, exactement celles que Vite lie dans
 * `index.html`. Une feuille propre à un morceau chargé à la demande reste dans sa liste.
 *
 * La liste garde sa longueur : les appels `__vite__mapDeps([0,2,5])` désignent ses cases par leur rang. La case de la
 * feuille devient une chaîne vide, que plus aucun appel ne désigne.
 *
 * Un nom pour un contenu. Vite calcule l'empreinte d'un morceau AVANT d'écrire sa liste : sans rien de plus, les morceaux
 * changés ici garderaient leur nom d'hier sous un contenu nouveau. Or `assets/` est gardé 31 jours par le navigateur
 * (panel.py), qui servirait l'ancien contenu, lequel réclame une feuille que le paquet ne livre plus : un 404, et la vue
 * ne s'ouvrirait pas. `augmentChunkHash` mêle donc une marque à l'empreinte de tout morceau qui charge à la demande (les
 * seuls à porter une liste) : ils changent de nom une fois, et un nom ne désigne plus jamais deux contenus. */

import { basename } from 'node:path';

// La liste telle que Vite l'écrit, en tête du morceau : `(m.f||(m.f=["./a.js","./index-X.css"]))`.
const LISTE = /\bm\.f=(\[[^\]]*\])/;
const APPEL = /__vite__mapDeps\(\[([\d,]*)\]\)/g;

/** Ôte de `code` les renvois de `__vite__mapDeps` vers une feuille de `feuilles` (noms nus). Rend le code, changé ou non. */
export function oterFeuillesDeLaPage(code, feuilles) {
  const m = code.match(LISTE);
  if (!m) return code;
  let liste;
  try { liste = JSON.parse(m[1]); } catch { return code; } // une adresse calculée à l'exécution : on ne touche à rien
  const otees = new Set();
  liste.forEach((d, i) => { if (typeof d === 'string' && feuilles.has(basename(d))) otees.add(i); });
  if (!otees.size) return code;
  const avant = code.slice(0, m.index) + 'm.f=' + JSON.stringify(liste.map((d, i) => (otees.has(i) ? '' : d)));
  const apres = code.slice(m.index + m[0].length);
  return avant + apres.replace(APPEL, (_, rangs) =>
    '__vite__mapDeps([' + rangs.split(',').filter((r) => r !== '' && !otees.has(Number(r))).join(',') + '])');
}

/** Les feuilles que la page porte : celles de chaque entrée et de ce qu'elle importe sans attendre, de proche en proche. */
export function feuillesDeLaPage(bundle) {
  const feuilles = new Set();
  const vus = new Set();
  const voir = (nom) => {
    const morceau = bundle[nom];
    if (vus.has(nom) || !morceau || morceau.type !== 'chunk') return;
    vus.add(nom);
    morceau.viteMetadata?.importedCss?.forEach((f) => feuilles.add(basename(f)));
    morceau.imports.forEach(voir);
  };
  Object.values(bundle).filter((m) => m.type === 'chunk' && m.isEntry).forEach((m) => voir(m.fileName));
  return feuilles;
}

// Changer cette marque renomme tous les morceaux qui chargent à la demande : à ne faire que si la réécriture change.
export const MARQUE = 'loggia-feuille-de-la-page-1';

export function greffonFeuilleDeLaPage() {
  return {
    name: 'loggia-feuille-de-la-page',
    apply: 'build',
    augmentChunkHash(morceau) {
      return morceau.dynamicImports.length ? MARQUE : undefined;
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const feuilles = feuillesDeLaPage(bundle);
        if (!feuilles.size) return;
        for (const morceau of Object.values(bundle)) {
          if (morceau.type === 'chunk') morceau.code = oterFeuillesDeLaPage(morceau.code, feuilles);
        }
      },
    },
  };
}
