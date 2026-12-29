/* Le squelette de la page part quand le premier écran est prêt, d'un bloc (21/12, suite de l'ADR 0396).
 *
 * Le squelette d'index.html s'effaçait dès que Loggia dessinait quoi que ce soit dans `#root` : la barre latérale et
 * l'en-tête. Le contenu, lui, arrivait ensuite par morceaux — chaque section de l'Accueil avec sa réponse de Home
 * Assistant (les scénarios, les interrupteurs, la conso, les présences, le journal), les cartes chargées à part (la
 * voiture, l'eau, l'imprimante) avec leur morceau, les cartes d'Objets tranche par tranche, et, sur une autre vue que
 * l'Accueil, rien du tout tant que la découverte n'avait pas répondu. Le squelette était là, puis l'écran se
 * remplissait sous les yeux en plusieurs vagues : ce qu'il devait justement éviter.
 *
 * Désormais Loggia se dessine sous le squelette, invisible (`#root`, index.html), et il ne part que lorsque :
 *   - plus personne ne le TIENT : la découverte, les réglages du serveur et le profil du compte (App.jsx), la rangée
 *     des Scénarios, un squelette de vue ou de fiche encore monté, la case vide d'une carte
 *     dont le morceau n'est pas arrivé, une grille d'Objets qui ne remplit pas encore l'écran (`tenir`, `useTenir`) ;
 *   - et l'écran est CALME : aucun élément n'a été ajouté dans la partie visible depuis `CALME_MS`. C'est ce qui
 *     attend les sections de l'Accueil sans les nommer une à une : chacune qui arrive relance l'attente. Un texte qui
 *     change en place (« 4 points » devenu « 5 points ») ne déplace rien et ne compte pas.
 * Jamais plus de `PLAFOND_PAGE_MS` après le début du chargement de la page (et toujours `PLAFOND_MIN_MS` après le
 * premier dessin de Loggia, si son code a mis plus longtemps à venir) : une section qui tarde, un Home Assistant qui
 * ne répond pas, et l'écran se montre tel qu'il est, comme avant — on ne revient pas aux 5 s d'écran figé. Le
 * travail, lui, ne change pas et ne bloque pas plus : il se fait sous le squelette, qui pulse sur le compositeur.
 *
 * Un appareil RAPIDE attend comme les autres (23/12). Loggia dessinée avant que le squelette ne se montre (0,3 s,
 * index.html) le faisait partir aussitôt : « personne ne l'a vu, l'écran est déjà prêt ». Il ne l'était pas — au premier
 * dessin, aucune réponse de Home Assistant n'est jamais arrivée. Sur une tablette au code déjà en cache, l'Accueil se
 * montrait donc vide et se remplissait par vagues pendant plus d'une seconde, sans squelette. Le temps mis à dessiner
 * ne dit rien de ce qui manque : seules les tenues et le calme le disent.
 *
 * Rien de tout cela n'existe après : ce module ne sert qu'au démarrage. Une fois levé, `tenir` ne fait plus rien. */

const CALME_MS = 350;
const PLAFOND_PAGE_MS = 4000;
const PLAFOND_MIN_MS = 1500;
// Au plus tant d'éléments ajoutés regardés par vague : de quoi savoir si l'une touche l'écran, sans mesurer une grille.
const REGARDES = 24;

let tenues = 0;
let leve = false;
let monte = false;
let derniere = 0;
let minuteur = null;
let plafond = null;
let observateur = null;

const racine = () => (typeof document !== 'undefined' ? document.documentElement : null);
const maintenant = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Le squelette part, pour de bon. */
export function lever() {
  if (leve) return;
  leve = true;
  clearTimeout(minuteur);
  clearTimeout(plafond);
  if (observateur) observateur.disconnect();
  observateur = null;
  const r = racine();
  if (r) r.classList.add('loggia-pret');
}

export const estLeve = () => leve;

function examiner() {
  clearTimeout(minuteur);
  if (leve || !monte || tenues > 0) return;
  const reste = CALME_MS - (maintenant() - derniere);
  if (reste > 0) { minuteur = setTimeout(examiner, reste); return; }
  lever();
}

// Un ajout compte s'il touche la partie visible : ce qui arrive sous le pli (les tranches suivantes d'Objets) ne retient rien.
function visible(el) {
  if (!el || el.nodeType !== 1 || !el.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  const h = (typeof window !== 'undefined' && window.innerHeight) || 0;
  return r.bottom > 0 && r.top < h && r.width > 0 && r.height > 0;
}

function surMutations(liste) {
  let vus = 0;
  for (const m of liste) {
    for (const n of m.addedNodes) {
      if (vus++ >= REGARDES) break;
      if (visible(n)) { derniere = maintenant(); examiner(); return; }
    }
    if (vus >= REGARDES) break;
  }
}

/** Loggia a dessiné son premier écran sous le squelette : l'attente commence, le plafond court. */
export function appMontee() {
  if (monte || leve) return;
  monte = true;
  derniere = maintenant();
  const r = racine();
  // Sans le script d'index.html (pas de squelette), rien à attendre.
  if (!r || !r.classList.contains('loggia-squelette')) { lever(); return; }
  plafond = setTimeout(lever, Math.max(PLAFOND_PAGE_MS - maintenant(), PLAFOND_MIN_MS));
  const cible = document.getElementById('root');
  if (cible && typeof MutationObserver !== 'undefined') {
    observateur = new MutationObserver(surMutations);
    observateur.observe(cible, { childList: true, subtree: true });
  }
  examiner();
}

/** Retenir le squelette ; la fonction rendue le relâche (une seule fois). Sans effet une fois levé.
 *  `auPlus` : relâché tout seul après ce délai. Pour ce qui embellit l'écran sans le faire (le ciel, « Pendant votre
 *  absence ») : on l'attend un peu, jamais jusqu'au plafond. */
export function tenir(auPlus = 0) {
  if (leve) return () => {};
  tenues++;
  let libre = false, garde = null;
  const relacher = () => {
    if (libre) return;
    libre = true;
    clearTimeout(garde);
    tenues = Math.max(0, tenues - 1);
    derniere = maintenant();
    examiner();
  };
  if (auPlus > 0) garde = setTimeout(relacher, auPlus);
  return relacher;
}

/** Ce que l'application attend au plus, sous le squelette, avant de se dessiner sans ses réglages (28/12, ADR 0434) : la
 *  moitié du temps qui reste au squelette, l'autre servant à dessiner. Zéro sans squelette, ou une fois levé. */
export function patienceDessin() {
  const r = racine();
  if (leve || !r || !r.classList || !r.classList.contains('loggia-squelette')) return 0;
  return Math.max(PLAFOND_PAGE_MS - maintenant(), PLAFOND_MIN_MS) / 2;
}

/** Pour les bancs d'essai : repartir d'un démarrage neuf. */
export function reinitialiser() {
  clearTimeout(minuteur);
  clearTimeout(plafond);
  if (observateur) observateur.disconnect();
  observateur = null;
  tenues = 0; leve = false; monte = false; derniere = 0;
}

/** Ce que le squelette accorde au plus au ciel, à « Pendant votre absence » et à la rangée des Scénarios, depuis
 *  le premier dessin de chacun. */
export const PATIENCE_MS = 1500;

export const DELAIS = { CALME_MS, PLAFOND_PAGE_MS, PLAFOND_MIN_MS, PATIENCE_MS };
