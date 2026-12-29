/* Le bouton Retour du téléphone (audit des utilisateurs du 24/12, U9 ; ADR 0417).
 *
 * Loggia changeait de page sans le dire au navigateur : Retour quittait donc
 * l'application, quoi qu'il y ait à l'écran. Il ferme maintenant ce qui est
 * ouvert, puis revient à la page précédente, puis seulement sort.
 *
 * Deux piles : les COUCHES (fiches, menus, pavé du code), la dernière ouverte
 * au-dessus, et les PAGES derrière celle qu'on regarde. À chaque chose qu'on
 * peut défaire correspond UNE entrée de l'historique du navigateur : `rang` est
 * celle où l'on est, `profondeur()` celle où l'on devrait être.
 *
 *   — il en manque : on les ajoute tout de suite, dans le geste même ;
 *   — il y en a trop (une fiche fermée par sa croix) : on recule d'autant, un
 *     instant plus tard — une fiche qui en remplace une autre ne bouge rien ;
 *   — `popstate` que nous n'avons pas demandé : c'est le doigt. On défait autant
 *     de choses qu'il a reculé d'entrées.
 *
 * Rien n'est gardé dans un stockage : les pages voyagent dans l'état de
 * l'entrée (`history.state`), qu'un rechargement conserve. Dans Home Assistant,
 * Loggia est dans une iframe ; ses entrées s'ajoutent à l'historique commun de
 * l'onglet, et le Retour de l'application les remonte comme les autres.
 *
 * Tout passe par `fenetre`, donnée : les tests y mettent un faux historique. */
const MARQUE = 'loggia';
/** Au-delà, la page la plus ancienne s'oublie : personne ne remonte vingt pages. */
export const PAGES_MAX = 20;

/** L'état d'une de NOS entrées, ou null. */
const lu = (s) => (s && typeof s === 'object' && Number.isInteger(s[MARQUE]) && s[MARQUE] >= 0 ? s : null);
const pageValide = (p) => !!p && typeof p === 'object' && typeof p.vue === 'string' && p.vue !== '';

/** Les pages derrière `vers`, quand on y va depuis `de` laissée à la hauteur `y`. L'Accueil est la première page : y aller vide
 *  la pile. Une page déjà dans la pile s'y reprend au lieu de s'y ajouter — sans quoi deux pages se renverraient sans fin. */
export function pilerPage(pages, de, y, vers) {
  if (vers === 'accueil') return [];
  const deja = pages.findIndex(p => p.vue === vers);
  if (deja >= 0) return pages.slice(0, deja);
  return [...pages.filter(p => p.vue !== de), { vue: de, y: Math.max(0, Math.round(y) || 0) }].slice(-PAGES_MAX);
}

export function creerRetour({ delai = 300, filet = 1500, minuter = (f, t) => setTimeout(f, t), oublier = (t) => clearTimeout(t) } = {}) {
  let hist = null;
  let pages = [];
  const couches = [];
  let rang = 0;
  let vise = null;        // le rang que NOTRE recul doit atteindre, tant que `popstate` ne l'a pas confirmé
  let baisse = 0, secours = 0;
  let ouvrirPage = null, occupe = null;
  let geste = false;      // rien ne s'ajoute à l'historique avant un premier geste

  const profondeur = () => pages.length + couches.length;
  const ecrire = (methode) => {
    try { hist[methode]({ [MARQUE]: rang, pages }, ''); return true; } catch { return false; }
  };
  const reculer = () => {
    baisse = 0;
    const d = profondeur();
    if (vise != null || d >= rang) return;
    vise = d;
    // Un navigateur qui ne répond pas ne bloque rien : les entrées en trop restent, Retour défait quand même ce qu'il doit.
    secours = minuter(() => { vise = null; const s = lu(hist.state); rang = s ? s[MARQUE] : 0; }, filet);
    try { hist.go(d - rang); } catch { oublier(secours); vise = null; }
  };
  const accorder = () => {
    if (!hist || vise != null) return;
    oublier(baisse); baisse = 0;
    const d = profondeur();
    if (d > rang) {
      while (geste && rang < d) { rang += 1; if (!ecrire('pushState')) { rang -= 1; return; } }
    } else {
      ecrire('replaceState');
      if (d < rang) baisse = minuter(reculer, delai);
    }
  };
  /** Défaire la dernière chose ouverte. Faux quand il ne reste rien. */
  const defaire = () => {
    if (occupe && occupe()) return true;
    /* Une fiche à moitié remplie refuse de se fermer sans demander (27/12, ADR 0430) : elle rend `false`, et sa couche reste. Remise
     * tout de suite : la question qu'elle pose s'ouvre un instant plus tard, par-dessus. */
    if (couches.length) { const c = couches.pop(); if (c.fermer() === false) couches.push(c); return true; }
    if (pages.length) { const p = pages[pages.length - 1]; pages = pages.slice(0, -1); ouvrirPage(p); return true; }
    return false;
  };
  const surPop = (e) => {
    const s = lu(e.state);
    const n = s ? s[MARQUE] : 0;
    const avant = rang;
    let pas = avant - n;
    rang = n;
    if (vise != null) {
      // Un Retour du doigt est passé devant le nôtre, qui arrive : on l'attend.
      if (n > vise) return;
      pas = vise - n; vise = null; oublier(secours);
    }
    // « Avancer » (pas négatif) ne rouvre rien : la page défaite n'existe plus.
    for (; pas > 0; pas -= 1) if (!defaire()) { try { hist.go(-(rang + 1)); } catch { /* rien derrière */ } return; }
    accorder();
  };

  return {
    /** Brancher l'historique de `fenetre`. `vue` : la page affichée ; `ouvrir(page)` y revient ; `occupe()` : quelque chose d'autre (la
     *  veille) a pris le geste. Rend de quoi débrancher. */
    demarrer(fenetre, { vue, ouvrir, occupe: pris = null }) {
      hist = fenetre.history; ouvrirPage = ouvrir; occupe = pris;
      const s = lu(hist.state);
      rang = s ? s[MARQUE] : 0;
      pages = s && Array.isArray(s.pages) ? s.pages.filter(pageValide) : [];
      // Rechargée sur une page : l'Accueil est derrière elle.
      pages = vue === 'accueil' ? [] : pages.length ? pages.filter(p => p.vue !== vue) : [{ vue: 'accueil', y: 0 }];
      /* Pas d'entrée avant un geste : les navigateurs sautent celles qu'une page s'ajoute seule, et une tablette qui se recharge
       * chaque nuit en empilerait une par nuit. */
      const eveil = () => { if (geste) return; geste = true; if (profondeur() > rang) accorder(); };
      const GESTES_EVEIL = ['pointerdown', 'keydown'];
      fenetre.addEventListener('popstate', surPop);
      GESTES_EVEIL.forEach(g => fenetre.addEventListener(g, eveil, { capture: true, passive: true }));
      return () => {
        fenetre.removeEventListener('popstate', surPop);
        GESTES_EVEIL.forEach(g => fenetre.removeEventListener(g, eveil, { capture: true }));
        oublier(baisse); oublier(secours); vise = null; hist = null;
      };
    },
    /** Quelque chose s'ouvre par-dessus la page ; `fermer` la referme. Rend de quoi la retirer. */
    poserCouche(fermer) {
      const c = { fermer };
      couches.push(c);
      accorder();
      return () => { const i = couches.indexOf(c); if (i >= 0) { couches.splice(i, 1); accorder(); } };
    },
    /** On quitte la page `de`, laissée à la hauteur `y`, pour `vers`. */
    changerPage(de, y, vers) { pages = pilerPage(pages, de, y, vers); accorder(); },
    /** Pour les tests. */
    lire: () => ({ rang, pages, couches: couches.length, vise }),
  };
}

/** Celui de l'application : un seul historique, une seule pile. */
export const RETOUR = creerRetour();

/* ── Où l'on arrive dans une page (U8) ───────────────────────────────────────
 *
 * Reprendre une page à la hauteur où on l'avait laissée : après un
 * rechargement, ou par Retour. La page se remplit par morceaux (vues chargées à
 * la demande, données qui arrivent) : on retente jusqu'à ce qu'elle soit assez
 * haute, puis on s'arrête. Une page qui GRANDIT encore remet le compte à zéro :
 * Objets s'affiche par tranches (ADR 0397), et sur un téléphone lent sa grille
 * met plus d'une seconde et demie à se remplir. Quinze secondes au plus. Et un
 * geste arrête l'attente : on ne reprend pas à quelqu'un la page qu'il a
 * commencé à faire défiler.
 *
 * `setTimeout` et non `requestAnimationFrame` : un onglet en arrière-plan ne
 * peint pas, ses images ne viennent jamais, et la position n'était alors jamais
 * rendue (retour 01/09). */
export function reprendreHauteur(y, fenetre = window) {
  if (!(y > 0)) return () => {};
  const GESTES_LACHER = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  let essais = 0, total = 0, hauteur = 0, tid = 0, fini = false;
  const finir = () => { fini = true; clearTimeout(tid); GESTES_LACHER.forEach(g => fenetre.removeEventListener(g, finir)); };
  const essayer = () => {
    if (fini) return;
    let h = 0;
    try {
      h = fenetre.document.documentElement.scrollHeight;
      if (h - fenetre.innerHeight >= y) { fenetre.scrollTo({ top: y, behavior: 'auto' }); finir(); return; }
    } catch { /* page pas encore posée */ }
    if (h > hauteur) { hauteur = h; essais = 0; } else essais++;
    if (essais > 24 || ++total > 250) { finir(); return; }
    tid = setTimeout(essayer, 60);
  };
  GESTES_LACHER.forEach(g => fenetre.addEventListener(g, finir, { passive: true }));
  tid = setTimeout(essayer, 0);
  return finir;
}
