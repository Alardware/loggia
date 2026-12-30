/* Le bandeau « … · Annuler » (06/11, étape 7 du rapport sur l'usage ; la règle vit dans `annuler.js`).
 *
 * Monté UNE fois, à la racine : il écoute les gestes groupés (`EVENEMENT_ANNULABLE`), dit ce qui vient de se faire et
 * propose « Annuler » cinq secondes ; un nouveau geste le remplace et relance les cinq secondes. En bas, au-dessus de la
 * barre du téléphone ; au-dessus aussi des feuilles — une scène se lance depuis sa fiche — et hors de leur inertie
 * (`data-annonce`).
 *
 * LA PILE DU BAS (audit du 10/12, H7). Trois bandeaux vivent en bas de l'écran : « Nouvelle version », « Annuler » et le
 * refus d'une commande. Ils se posaient au même endroit, et le refus d'un geste groupé passait SOUS « Annuler ». Ils
 * s'empilent maintenant : « Nouvelle version » en bas, « Annuler » au-dessus, le refus au-dessus des deux. Chacun publie
 * sa hauteur (`--o-pile-version`, `--o-pile-annuler`) tant qu'il est là ; celui du dessus s'en écarte par sa marge du
 * bas — le point d'ancrage, lui, reste celui de la barre du bas (A9). Les crans d'empilement sont nommés
 * (`--o-z-version`, `--o-z-annuler`, `--o-z-refus`) ; la valeur écrite après la virgule tient lieu de cran tant
 * que la feuille de style ne les déclare pas. */
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { tr } from '../i18n.js';
import { lazyRecharge } from '../recharge.js';
import { DUREE_ANNULER_MS, EVENEMENT_ANNULABLE, defaireAnnulable } from '../annuler.js';

/* « Annulé · l'alarme reste armée » (24/12, U2), « … la serrure reste verrouillée » (29/12, ADR 0441) : il ne sert qu'après un geste qui a
 * pu toucher ce qu'« Annuler » ne remet pas. */
const SuiteAlarme = lazyRecharge(() => import('./suitealarme.jsx'));

/* L'écart entre deux bandeaux de la pile. */
const ECART_PILE = 8;

/**
 * Publie la place qu'un bandeau prend dans la pile du bas, sur la racine du document : sa hauteur, plus l'écart et
 * `decalage` (ce dont il flotte déjà au-dessus de l'ancrage commun). Retirée quand il part. Relue à chaque changement
 * de `cle` (son texte) et quand la fenêtre change de taille : un texte qui passe sur deux lignes pousse le voisin.
 */
export function usePlaceDansLaPile(ref, variable, actif, cle = '', decalage = 0) {
  useLayoutEffect(() => {
    const racine = typeof document !== 'undefined' && document && document.documentElement;
    if (!actif || !racine || !racine.style || typeof racine.style.setProperty !== 'function') return undefined;
    const poser = () => {
      const el = ref.current;
      const h = el && typeof el.getBoundingClientRect === 'function' ? Math.ceil(el.getBoundingClientRect().height) : 0;
      racine.style.setProperty(variable, (h ? h + ECART_PILE + decalage : 0) + 'px');
    };
    poser();
    const fen = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    if (fen) fen.addEventListener('resize', poser);
    return () => {
      if (fen && typeof fen.removeEventListener === 'function') fen.removeEventListener('resize', poser);
      racine.style.removeProperty(variable);
    };
  }, [ref, variable, actif, cle, decalage]);
}

export function BandeauAnnuler() {
  const [geste, setGeste] = useState(null);
  const boite = useRef(null);
  /* Ce que dit la région d'annonce (audit du 12/11, lot 4, I6). Un `status`
   * qui NAÎT avec son texte n'est pas lu (WAI-ARIA 1.2 : seul un changement
   * dans une région déjà là se dit) — le bandeau apparaissait sans un mot, et
   * l'annulation ne se disait pas du tout. La région est donc montée en
   * permanence, à côté du bandeau ; le bandeau, lui, reste pour l'œil et le
   * bouton. `data-annonce` : au premier niveau, une feuille ouverte ne la
   * rend pas inerte (`inerterAutour`, ui.jsx). */
  const [annonce, setAnnonce] = useState('');
  /* Ce qu'il y avait avant le geste annulé et qu'« Annuler » ne remet pas : `{ ids }`, les panneaux désarmés, dont l'un est peut-être
   * armé maintenant (alarmeannuler.js) ; `{ avant }`, les serrures et les lecteurs (resteannuler.js). */
  const [suite, setSuite] = useState(null);
  const finSuite = useCallback(() => setSuite(null), []);
  useEffect(() => {
    let t = 0;
    const sur = (e) => {
      clearTimeout(t);
      const g = (e && e.detail) || null;
      setGeste(g); setAnnonce(g && g.texte ? g.texte : '');
      // Un autre geste clôt la suite du précédent : « Annulé · l'alarme reste armée » revenait après lui (29/12, ADR 0438). Une simple réponse, non.
      if (g && !g.info) setSuite(null);
      t = setTimeout(() => { setGeste(null); setAnnonce(''); }, DUREE_ANNULER_MS);
    };
    window.addEventListener(EVENEMENT_ANNULABLE, sur);
    return () => { clearTimeout(t); window.removeEventListener(EVENEMENT_ANNULABLE, sur); };
  }, []);
  usePlaceDansLaPile(boite, '--o-pile-annuler', !!geste, geste && geste.texte);
  const region = <div className="o-vh" role="status" data-annonce="">{annonce}</div>;
  if (!geste) return suite ? <>{region}<Suspense fallback={null}><SuiteAlarme ids={suite.ids} avant={suite.avant} onDire={setAnnonce} onFin={finSuite} /></Suspense></> : region;
  return (<>
    {region}
    <div ref={boite} data-annonce="" className="o-annuler"
      /* La barre du bas compte DÉJÀ la zone de sécurité de l'iPhone : sa
       * hauteur (`--o-navh`, navmobile.jsx) inclut son rembourrage
       * `var(--o-safe-bottom) + 6px`. L'ajouter encore faisait flotter le
       * bandeau une trentaine de pixels trop haut. Le plus grand des deux :
       * la barre quand elle est là, la zone de sécurité seule sinon (audit du
       * 12/11, lot 4, R6).
       *
       * `width: max-content` (audit du 10/12, H7) : posé à `left: 50%`, un bloc sans largeur ne prend que la moitié droite
       * de l'écran, et la phrase se coupait à mi-chemin. Au plus l'écran moins 32 px. */
      style={{ position: 'fixed', left: '50%', bottom: 'calc(24px + max(var(--o-navh, 0px), var(--o-safe-bottom, 0px)))', marginBottom: 'var(--o-pile-version, 0px)', transform: 'translateX(-50%)', zIndex: 'var(--o-z-annuler, 9500)',
        display: 'flex', alignItems: 'center', gap: 14, boxSizing: 'border-box', width: 'max-content', maxWidth: 'calc(100vw - 32px)', padding: geste.info ? '10px 18px' : '6px 6px 6px 18px', borderRadius: 25,
        background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)', boxShadow: 'var(--o-shadow)', color: 'var(--o-text)', fontSize: 14, fontWeight: 700 }}>
      {/* La phrase se lit en entier, sur deux lignes s'il le faut (24/12, U5) : coupée à « sauf 1 veilleu… », elle taisait ce
        * qu'elle devait dire. Une réponse (`dire`) n'a pas de bouton. */}
      <span style={{ minWidth: 0, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{geste.texte}</span>
      {!geste.info && <button type="button" onClick={() => {
        defaireAnnulable(geste); setGeste(null); setAnnonce(tr('Annulé'));
        const ids = geste.alarmes || [], avant = geste.autres || {};
        if (ids.length || Object.keys(avant).length) setSuite({ ids, avant });
      }}
        style={{ flex: 'none', minHeight: 36, padding: '0 16px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, background: 'var(--o-accent-fond)', color: '#fff' }}>
        {tr('Annuler')}
      </button>}
    </div>
  </>);
}

/**
 * Le refus d'une commande, pour l'œil (audit du 10/12, H7). Le texte se DIT ailleurs, par la région d'alerte d'App.jsx,
 * montée en permanence : ici il est caché aux lecteurs d'écran, pour ne pas se lire deux fois — les boutons, eux, ne le
 * sont pas. Il reste jusqu'à un appui : la croix le ferme, « Réessayer » (quand l'appel peut être rejoué) rejoue puis
 * ferme. 14 px, la largeur de son texte, au plus l'écran moins 32 px ; au-dessus d'« Annuler » et de « Nouvelle version ».
 * `data-annonce` : une feuille ouverte ne le rend pas inerte — bien des commandes partent d'une fiche.
 * `croix` : le glyphe de la croix, donné par App.jsx (`<Fi i="cross" />`) — ce module ne charge pas ui.jsx, dont les
 * effets au chargement (attente de la première image peinte) n'ont rien à faire dans un bandeau.
 */
export function BandeauRefus({ texte, rejouer = null, onFermer, croix = null }) {
  const bouton = { flex: 'none', minHeight: 36, borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 700 };
  return (
    <div data-annonce="" className="o-refus"
      style={{ position: 'fixed', left: '50%', bottom: 'calc(24px + max(var(--o-navh, 0px), var(--o-safe-bottom, 0px)))', marginBottom: 'calc(var(--o-pile-version, 0px) + var(--o-pile-annuler, 0px))', transform: 'translateX(-50%)', zIndex: 'var(--o-z-refus, 9600)',
        display: 'flex', alignItems: 'center', gap: 8, boxSizing: 'border-box', width: 'max-content', maxWidth: 'calc(100vw - 32px)', padding: '6px 6px 6px 16px', borderRadius: 14,
        background: 'var(--o-surfA)', color: 'var(--o-bad)', border: '1px solid rgba(var(--o-bad-rgb),.4)', boxShadow: 'var(--o-shadow)', fontSize: 14, fontWeight: 700 }}>
      <span aria-hidden="true" style={{ flex: '1 1 auto', minWidth: 0, padding: '7px 0', lineHeight: 1.35 }}>{texte}</span>
      {typeof rejouer === 'function' && (
        <button type="button" onClick={rejouer} style={{ ...bouton, padding: '0 14px', background: 'var(--o-accent-fond)', color: '#fff' }}>{tr('Réessayer')}</button>
      )}
      <button type="button" onClick={onFermer} aria-label={tr('Fermer')} title={tr('Fermer')}
        style={{ ...bouton, width: 36, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', color: 'var(--o-text2)' }}>
        {croix}
      </button>
    </div>
  );
}
