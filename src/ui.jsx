/**
 * Primitives d'interface partagees.
 *
 * Extraites de App.jsx pour que les vues chargees a la demande puissent les
 * importer sans reimporter le monolithe — ce qui creerait un cycle et
 * ramenerait tout dans chaque morceau.
 *
 * Le contenu est repris a l'identique : ce module deplace du code, il n'en
 * change pas le comportement.
 */
import { Component, memo, useState, useEffect, useRef, useMemo, useId, Fragment, createContext, useContext, cloneElement, Children } from 'react';
import { memesProps } from './memes.js';
import { createPortal } from 'react-dom';
import { getHass, cfgVal, cfgSet } from './state.js';
import { rendreFocus } from './focus.js';
import { RETOUR } from './retour.js';
import { filtrerChoix, blocsChoix, placerMenu, SEUIL_RECHERCHE } from './choix.js';
import { tr, comparerTextes } from './i18n.js';
import { nombre } from './format.js';
import { CARTE_MAISON, ICONE_CARTE, NOM_CARTE, SOUS_CARTE, etiquette } from './styles.js';
import { vif } from './ambrevif.js';

// Suit un min-width en live (layout PC : rail Accueil ≥ 1180 px)
// ── Animations lot 1 : count-up, stagger d'entrée, jauges qui se remplissent ──
export const REDUCE_MOTION = (() => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();

// Icône Flaticon UICons (police web chargée dans index.html). i = nom sans préfixe (ex 'home' → fi-rr-home).
// `memo` (ADR 0397, memes.js) : le glyphe ne se redessine que si ses props changent.
export const Fi = memo(function Fi({ i, size = 18, color, style }) {
  // aria-hidden : les glyphes UICons sont en zone privée Unicode → les lecteurs d'écran liraient des caractères aléatoires
  return <i aria-hidden="true" className={'fi fi-rr-' + i} style={{ fontSize: size, color, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', ...style }} />;
}, memesProps);
Fi.displayName = 'Fi'; // esbuild renomme la fonction gardée (« Fi2 ») : le nom reste lisible.

// Tilt : inclinaison ±4° vers le curseur + reflet qui suit. Peinture DOM directe (pas de re-render), commit via
// transition au leave. Désactivé sur tactile et en reduced-motion.
export function useTilt(max = 4) {
  const ref = useRef(null);
  const on = false; // inclinaison 3D au survol retiree le 21/08 (demande user)
  const onMove = (e) => {
    const el = ref.current; if (!el || !on) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transition = 'transform var(--o-dur-vif) var(--o-courbe)';
    el.style.transform = `perspective(900px) rotateX(${(-py * max * 2).toFixed(2)}deg) rotateY(${(px * max * 2).toFixed(2)}deg) translateZ(0)`;
    el.classList.add('o-tilting');
  };
  const onLeave = () => {
    const el = ref.current; if (!el) return;
    el.style.transition = 'transform var(--o-dur-lente) var(--o-courbe)';
    el.style.transform = '';
    el.classList.remove('o-tilting');
  };
  return on ? { ref, onPointerMove: onMove, onPointerLeave: onLeave, onPointerCancel: onLeave, className: 'o-tilt' } : { ref };
}

// <Anim i base>…</Anim> : enveloppe tilt (pointeur fin) + entrée en cascade, sans toucher au JSX de la carte.
// Conteneur de carte. L'apparition en cascade a été retirée (21/08) : les cartes
// s'affichent immédiatement. i/base sont conservés pour ne pas toucher les ~200 appels.
export function Anim({ i = 0, base = 0, children, style, className = '', id = null }) {
  const tilt = useTilt(4);
  return (
    /* `id` : la clé de la carte, pour la ranger hors édition (`data-id`, 05/11, étape 5). */
    <div ref={tilt.ref} data-id={id || undefined} onPointerMove={tilt.onPointerMove} onPointerLeave={tilt.onPointerLeave} onPointerCancel={tilt.onPointerCancel}
      className={(tilt.className || '') + (className ? ' ' + className : '')} style={{ position: 'relative', borderRadius: 'var(--o-radius,18px)', minWidth: 0, ...style }}>
      {children}
    </div>
  );
}

export const HX_TOKENS = { 'var(--o-orange)': '--o-orange-rgb', 'var(--o-rose)': '--o-rose-rgb', 'var(--o-lampe)': '--o-lampe-rgb', 'var(--o-accent)': '--o-accent-rgb', 'var(--o-accent-soft)': '--o-accent-soft-rgb', 'var(--o-ok)': '--o-ok-rgb', 'var(--o-warn)': '--o-warn-rgb', 'var(--o-warn2)': '--o-warn2-rgb', 'var(--o-bad)': '--o-bad-rgb', 'var(--o-cold)': '--o-cold-rgb', 'var(--o-gold)': '--o-gold-rgb', 'var(--o-purple)': '--o-purple-rgb', 'var(--o-cyan)': '--o-cyan-rgb' };

export const cl_hexRgb = (c) => HX_TOKENS[c] ? `var(${HX_TOKENS[c]})` : (typeof c !== 'string' || c[0] !== '#') ? '140,152,180' : `${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)}`;

/* Une FONCTION, pas une table.
 *
 * Evaluee a l'import, cette liste figeait ses libelles dans la langue du
 * demarrage. C'est ce qui obligeait a recharger la page apres un changement de
 * langue. Appelee au rendu, elle se dit dans la langue du moment. */
export const HIDDEN_VIEWS = () => [
  { label: tr('Lumières'), vid: 'lumieres', icon: 'bulb', c: 'var(--o-lampe)' },
  { label: tr('Climat'), vid: 'climat', icon: 'thermometer-half', c: 'var(--o-orange)' },
  /* Volets avait quitté la liste le 30/08/2026, au motif que « l'Ouverture vit
   * dans la vue Climatisation ». Ce motif n'a plus cours depuis longtemps :
   * `ClimatView` n'existe plus, « Climat » ouvre Objets filtré sur le
   * chauffage, et les volets ont de nouveau leur vue à eux (`VoletsView`).
   *
   * Elle y revient le 24/09 (plan S2). La situation était à l'envers :
   * Lumières, Climat et Médias figurent ici alors qu'elles ne font qu'ouvrir
   * Objets avec un filtre, tandis que Volets — qui porte une VRAIE vue, sa
   * barre de modes et son planning (ADR 0023) — n'y était pas, donc ne
   * pouvait même pas être activée. On n'y arrivait que par la recherche.
   *
   * Y figurer n'allume rien : `shown` est vide par défaut, et la vue ne
   * s'offre qu'aux installations qui ont des volets (`isViewAvailable`). */
  { label: tr('Volets'), vid: 'volets', icon: 'blinds', c: 'var(--o-purple)' },
  /* Aspirateur et Croquettes ont quitté la liste le 30/08/2026 : la FICHE
   * APPAREIL UNIVERSELLE (tap sur la carte, vue Objets) montre tout ce que
   * l'appareil expose — la vue dédiée ne racontait rien de plus. La route
   * Croquettes est partie le 04/10 (une vue mémorisée retombe sur l'Accueil) ;
   * ses repas s'activent dans la fiche du distributeur.
   * Les robots REVIENNENT le 17/09/2026 (ADR 0042) : leur vue raconte
   * désormais ce que la fiche ne dit pas — la semaine, l'historique,
   * l'entretien. Activables dans le menu ; la carte d'un robot y mène. */
  { label: tr('Médias'), vid: 'medias', icon: 'tv-music', c: 'var(--o-purple)' },
  // Bibliothèque de cartes (31/08/2026) : catalogue sur données fictives —
  // activable dans le menu comme les autres vues secondaires, sinon
  // accessible par la recherche et Paramètres → Vues.
  { label: tr('Bibliothèque'), vid: 'biblio', icon: 'apps-add', c: 'var(--o-accent-soft)' },
];

// Vues retirées de la sidebar mais toujours routables (Pièces/Objets les couvrent) — exposées dans la recherche ⌘K.
// Visibilité des vues de la sidebar, pilotée depuis Paramètres → Vues (design Claude Design 21/08).
// hidden = vids masquées parmi les vues principales ; shown = vids réactivées parmi les vues retirées.
/* Le menu suit le COMPTE, pas l'appareil (10/10).
 *
 * Ces trois clés parlaient au `localStorage` en direct : masquer « Scénarios »
 * sur l'ordinateur ne changeait rien sur le téléphone, et chaque écran gardait
 * son propre menu. Signalé deux fois le même jour — « j'ai activé désactivé des
 * vues […] sur mobile, rien, aucun changement » et l'issue #30 de Gunther1643.
 *
 * `cfgVal` / `cfgSet` sont le chemin normal : le serveur fait foi dès qu'il
 * répond, et ces clés ne sont pas déclarées personnelles (store.py :
 * `PERSONAL_KEYS` ne garde que les marges d'écran et le dernier passage). Elles
 * deviennent donc communes sans rien ajouter côté composant.
 *
 * Ce qui reste propre à l'appareil est ailleurs et le reste : la disposition
 * des cartes par format (`disposition.js`), les panneaux repliés (« …panel »)
 * et les marges d'écran.
 *
 * Et ce qui est propre au PROFIL le reste aussi : le menu de Luna n'est pas
 * celui de Guillaume. La configuration est commune à la maison — on y range
 * donc une part par profil, comme `disposition.js` range une part par format
 * d'écran. Le même profil retrouve son menu sur tous ses écrans ; un autre
 * profil garde le sien. */
/* Ces trois clés suivent le PROFIL, et c'est `state.js` qui s'en charge : elles
 * figurent dans `PAR_PROFIL`, donc `cfgVal` rend déjà la part de qui regarde,
 * et `cfgSet` n'écrit que la sienne.
 *
 * Elles avaient leur propre découpage ici, écrit à la main le 10/10. Il
 * marchait — pour elles seules : les onze autres clés d'agencement, la grille
 * de l'Accueil en tête, continuaient de synchroniser tous les profils.
 * Remonter le tri au passage central l'a rendu inutile, et deux découpages
 * superposés auraient indexé deux fois la même valeur. */
export function readViewsCfg() {
  const rd = (k) => { const v = cfgVal(k, []); return Array.isArray(v) ? v : []; };
  // `order` : l'ordre choisi des vues intégrées dans le menu (vide = ordre d'origine).
  return { hidden: new Set(rd('loggia-hiddenviews')), shown: new Set(rd('loggia-shownviews')), order: rd('loggia-vueordre') };
}

export function writeViewsCfg(cfg) {
  // On pose la valeur telle qu'on veut la voir ; la part est l'affaire de `cfgSet`.
  cfgSet({
    'loggia-hiddenviews': [...cfg.hidden],
    'loggia-shownviews': [...cfg.shown],
    'loggia-vueordre': cfg.order || [],
  });
  try { window.dispatchEvent(new Event('loggia-views-changed')); } catch {}
}

// Profils du sélecteur (menu avatar). Administrateur = profil générique par défaut.
// Avatars connus (référencés par clé pour rester sérialisables en localStorage ; les nouveaux users => initiale + couleur).

// `entity_picture` est un chemin absolu servi par Home Assistant. Le dashboard
// tourne sur la même origine : l'image s'affiche telle quelle.
export function personPicture(S, haid) {
  const a = (S && S[haid] && S[haid].attributes) || null;
  return (a && a.entity_picture) || null;
}

export const userImg = (u) => {
  if (!u) return null;
  const S = (getHass() || {}).states || null;
  if (!S) return null;
  const gens = Object.keys(S).filter(k => k.indexOf('person.') === 0);
  const parCompte = u.haId ? gens.find(k => (S[k].attributes || {}).user_id === u.haId) : null;
  if (parCompte) return personPicture(S, parCompte);
  const n = String(u.name || '').trim().toLowerCase();
  if (!n) return null;
  const parNom = gens.find(k => String((S[k].attributes || {}).friendly_name || '').trim().toLowerCase() === n);
  return parNom ? personPicture(S, parNom) : null;
};

export const userBg = (u) => { const im = userImg(u); if (im) return `url(${im}) center/cover`; if (u && u.grad) return u.grad; const c = (u && u.c) || 'var(--o-ok)'; return `linear-gradient(135deg,${c},rgba(${cl_hexRgb(c)},.6))`; };

/**
 * Le bouton des barres d'edition. La barre elle-meme est `BandeauEdition`
 * (App.jsx), la meme dans toutes les vues et toujours en tete du contenu :
 * `ViewEditBar`, qui la doublait dans les Volets et la Securite, est partie
 * le 17/09.
 *
 * Plein, son texte est BLANC (lot 15 de l’audit du 03/10) : le fond
 * d'accent est calculé pour lui (4,7:1 au moins) ; le quasi-noir d'avant
 * n'y tenait que 4,00:1.
 */
export const editBtn = (accent) => ({ padding: '7px 12px', borderRadius: 10, fontWeight: 700, fontSize: 12, cursor: 'pointer', flexShrink: 0,
  background: accent ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: accent ? '#fff' : 'var(--o-text1)',
  border: accent ? 'none' : 'var(--o-bw,1px) solid var(--o-bd2)' });

// opts = { mode:'dark'|'light', loggiaTheme:'' | 'neumorphix' | 'google' | 'ios', haTheme:'' | 'FOLLOW' } → retourne isDark
// Reglages fins de l'utilisateur, appliques PAR-DESSUS le preset (et par-dessus
// « Suivre HA »). Chaque cle ne surcharge que si elle s'ecarte du defaut, pour laisser
// le preset decider du reste : Atrium n'a pas d'ombre, iOS est tres arrondi, etc.
// `plan` (20/10) : le bouton « Plan » de la section Pieces de l'Accueil. Faux, les pieces restent en cartes.
export const LOOK_DEF = { glass: false, radius: 'doux', shadow: true, hairline: true, contrast: false, accent: '', tint: 'douce', fond: 'aucun', plan: true };

export const USER_COLORS = ['#4f8cff', 'var(--o-ok)', 'var(--o-purple)', '#ff8a4c', '#ec4899', '#22d3ee', '#ffb347', '#f87171'];
// Un seul profil au départ, sans nom propre ni liaison à une personne : c'est à
// l'utilisateur d'ajouter les siens dans Paramètres → Utilisateurs.

export const cvName = (st, id) => (st && st.attributes && st.attributes.friendly_name) || id.slice(id.indexOf('.') + 1).replace(/_/g, ' ');

/* ── Fond photo ──────────────────────────────────────────────────────────────
 * L'image de l'utilisateur, compressee a l'import, rangee sur Home Assistant
 * sous son compte (ADR 0289, fondphoto.js) et gardee en COPIE dataURL dans le
 * localStorage de l'appareil, pour le demarrage. Cache module : la
 * chaine pese des centaines de kilo-octets, on ne la relit pas a chaque rendu.
 * L'evenement `loggia-fond-photo` invalide le cache quand on ecrit. */
export const FOND_PHOTO_CLE = 'loggia-fond-photo';
let _fondPhoto;
export function lireFondPhoto() {
  if (_fondPhoto === undefined) {
    try { _fondPhoto = window.localStorage.getItem(FOND_PHOTO_CLE) || null; } catch { _fondPhoto = null; }
  }
  return _fondPhoto;
}
try { window.addEventListener('loggia-fond-photo', () => { _fondPhoto = undefined; }); } catch {}

/**
 * Compresse une image choisie par l'utilisateur : 1920 px de grand cote au
 * plus, JPEG qualite .8. Rend la dataURL, ou lance si le resultat depasse
 * encore ~3,5 Mo — le localStorage n'est pas extensible.
 */
export function compresserImage(fichier) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1920;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      const out = cv.toDataURL('image/jpeg', .8);
      if (out.length > 3.5 * 1024 * 1024) { reject(new Error('image trop lourde')); return; }
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image illisible')); };
    img.src = url;
  });
}

/* ── Cartes template des vues custom ─────────────────────────────────────────
 * `cv.ents` mele deux formes : l'entity_id nu (une chaine, l'historique) et la
 * carte template `{ t:'tpl', id, name, src }` — `src` est du Jinja, evalue par
 * Home Assistant lui-meme (websocket `render_template`, qui POUSSE chaque
 * nouvelle valeur : rien a rafraichir). Ces deux aides sont le seul endroit
 * qui connaisse la difference ; tout le reste passe par elles. */
export const cvEstTpl = (x) => !!(x && typeof x === 'object' && x.t === 'tpl');
/* Cle unique d'une entree : la chaine elle-meme, l'id genere d'un template, ou
 * `type:id` pour une carte typee — la meme entite peut ainsi vivre deux fois
 * dans une vue sous deux formes (une jauge ET un graphique du meme capteur). */
export const cvKey = (x) => (cvEstTpl(x) ? x.id : (x && typeof x === 'object' && x.t) ? x.t + ':' + x.id : x);
/** L'entity_id d'une entree, quelle que soit sa forme (null pour un template). */
export const cvId = (x) => (typeof x === 'string' ? x : cvEstTpl(x) ? null : x && x.id);

/** Petit formulaire d'ajout d'une carte template (partage entre les deux
 *  editeurs de vues : celui en place et celui des Parametres). */
export function TplForm({ onAdd, hass = null, initial = null }) {
  const [nom, setNom] = useState(initial ? (initial.name || '') : '');
  const [src, setSrc] = useState(initial ? (initial.src || '') : '');
  const ok = src.trim().length > 0;
  /* Aperçu LIVE : le même render_template que la carte, débouncé à la frappe —
   * on voit le résultat (ou l'erreur Jinja) avant d'ajouter, pas après. */
  const [apOut, setApOut] = useState(null);
  const [apErr, setApErr] = useState(null);
  const conn = hass && hass.connection;
  useEffect(() => {
    setApOut(null); setApErr(null);
    const s = src.trim();
    if (!s || !conn) return;
    let unsub = null, mort = false;
    const t = setTimeout(() => {
      conn.subscribeMessage((msg) => {
        if (mort || !msg) return;
        if (msg.error) { setApErr(String(msg.error)); return; }
        setApErr(null); setApOut(msg.result != null ? String(msg.result) : '');
      }, { type: 'render_template', template: s, report_errors: true })
        .then(u => { if (mort) { try { u(); } catch {} } else unsub = u; })
        .catch(e => { if (!mort) setApErr(String((e && e.message) || e)); });
    }, 700);
    return () => { mort = true; clearTimeout(t); if (unsub) { try { unsub(); } catch {} } };
  }, [src, conn]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Saisie v={[nom, src]} />
      <input aria-label={tr('Titre de la carte (optionnel)')} value={nom} onChange={e => setNom(e.target.value)} placeholder={tr('Titre de la carte (optionnel)')} style={cvInp} />
      <textarea aria-label={tr('Modèle Jinja')}
        value={src} onChange={e => setSrc(e.target.value)} rows={4} spellCheck={false}
        placeholder={"{{ now().strftime('%H:%M') }}"}
        style={{ ...cvInp, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 13, resize: 'vertical', minHeight: 88 }} />
      {ok && conn && (
        <div style={{ padding: '9px 13px', borderRadius: 10, background: 'var(--o-s2)', border: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
          <div style={etiquette()}>{tr('Aperçu')}</div>
          {apErr
            ? <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-bad)', marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 72, overflow: 'auto' }}>{apErr}</div>
            : <div style={{ fontSize: 13, fontWeight: 700, marginTop: 3, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 72, overflowY: 'auto', opacity: apOut == null ? .45 : 1 }}>{apOut == null ? '…' : (apOut === '' ? '—' : apOut)}</div>}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontSize: 12, color: 'var(--o-text3)', fontWeight: 500 }}>{tr('Jinja, évalué par Home Assistant. La carte se met à jour en direct.')}</span>
        <button disabled={!ok} onClick={() => { if (!ok) return; onAdd({ t: 'tpl', id: initial ? initial.id : 'tpl_' + Math.random().toString(36).slice(2, 8), name: nom.trim(), src: src.trim() }); if (!initial) { setNom(''); setSrc(''); } }}
          style={{ padding: '10px 18px', borderRadius: 10, background: 'var(--o-accent-fond)', border: 'none', color: '#fff', fontWeight: 700, fontSize: 13, cursor: ok ? 'pointer' : 'default', opacity: ok ? 1 : .5, flexShrink: 0 }}>{initial ? tr('Enregistrer') : tr('Ajouter')}</button>
      </div>
    </div>
  );
}

// Carte générique : affichage + action adaptés au domaine de l'entité.

// Recherche + sélection d'entités (réutilisé par l'éditeur de vue et l'ajout de carte en place).
export const cvInp = { width: '100%', padding: '12px 14px', borderRadius: 14, background: 'var(--o-s2)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-text)', fontSize: 14, fontWeight: 500, boxSizing: 'border-box', fontFamily: 'inherit' };

export const CV_ICONS = ['home', 'bulb', 'sparkles', 'thermometer-half', 'blinds', 'bolt', 'tv-music', 'shield-check', 'leaf', 'sun', 'wind', 'users', 'briefcase', 'paw', 'video-camera', 'settings-sliders'];

// Jauge dont la largeur se remplit depuis 0 au montage (puis suit les valeurs).
// Suit un min-width en live (layout PC : rail Accueil ≥ 1180 px)
// ── Animations lot 1 : count-up, stagger d'entrée, jauges qui se remplissent ──
// Au 1er chargement, l'iframe HA n'est peinte qu'après le 1er poll hass : si le count-up démarre avant, le user
// ne voit que la valeur finale. On attend le 1er frame PEINT après que la page soit visible (+ petit délai de sécurité).
export let PAINT_READY = false;
const PAINT_WAITERS = [];
export const onPaintReady = (fn) => { if (PAINT_READY) fn(); else PAINT_WAITERS.push(fn); };
(() => {
  const arm = () => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { PAINT_READY = true; PAINT_WAITERS.splice(0).forEach(f => { try { f(); } catch {} }); }, 600)));
  try { if (document.visibilityState === 'visible') arm(); else document.addEventListener('visibilitychange', function h() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', h); arm(); } }); } catch { arm(); }
})();

export function Gauge({ pct, color, h = 4, track = 'var(--o-bd1)', style, liquid = false }) {
  const [w, setW] = useState(REDUCE_MOTION ? pct : 0);
  useEffect(() => { let alive = true, id = 0; onPaintReady(() => { if (alive) id = requestAnimationFrame(() => setW(pct)); }); return () => { alive = false; cancelAnimationFrame(id); }; }, [pct]);
  return (
    <div style={{ height: h, borderRadius: h, background: track, overflow: 'hidden', ...style }}>
      {/* Une barre pleine décalée de ce qui manque, dans une piste qui coupe (`overflow: hidden`) : la jauge se remplit par
        * `transform`, plus par une largeur qui recalcule la page à chaque image (audit du 10/12, H8). */}
      <div className={liquid && !REDUCE_MOTION ? 'o-liquid' : undefined} style={{ height: '100%', width: '100%', background: vif(color), borderRadius: h, transform: `translateX(${Math.max(0, Math.min(100, w || 0)) - 100}%)`, transition: REDUCE_MOTION ? 'none' : 'transform var(--o-dur-lente) var(--o-courbe)' }} />
    </div>
  );
}
/**
 * La TUILE DE MESURE : un petit titre, un grand nombre, parfois
 * une barre.
 *
 * Reprise du système de dessin (`MetricTile`), où elle sert les grilles de la
 * Sécurité et du Système. L'Énergie s'en sert pour l'autosuffisance, la part
 * bas-carbone, le gaz et l'eau.
 *
 * Le nombre bascule (`FlipText`) : ces tuiles changent sous les yeux, et un
 * chiffre qui se remplace d'un coup ne se voit pas.
 */
/* `serre` (audit du 12/11) : la tuile d'une rangée de téléphone, où trois se partagent 360 px — 12 px de rembourrage, le libellé
 * sans capitales ni espacement et sans glyphe : « AUTOSUFFISANCE » en capitales espacées ne tenait pas dans un tiers de ligne. */
export function MetricTile({ caption, value, unit, icon, tone = 'var(--o-text)', pct = null, style, serre = false }) {
  return (
    <div style={{ padding: serre ? 12 : 16, borderRadius: 'var(--o-radius,18px)', background: 'linear-gradient(180deg,var(--o-surfA),var(--o-surfB))', border: 'var(--o-bw,1px) solid var(--o-bd2)', boxShadow: 'var(--o-shadow)', display: 'flex', flexDirection: 'column', minWidth: 0, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon && !serre && <Fi i={icon} size={13} color="var(--o-text3)" />}
        {/* Le libellé en casse de phrase, à l'étiquette commune, serrée ou non (audit du 10/12, H1 et H3) : il était en capitales
          * espacées de 10 px, et à 10,5 px serré. */}
        <span style={{ ...etiquette(), minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{caption}</span>
      </div>
      {/* Serrée, une unité longue (« gCO₂eq/kWh ») passe sous le chiffre plutôt que de sortir de la tuile. */}
      <div style={{ marginTop: 8, fontSize: serre ? 18 : 20, fontWeight: 800, color: tone, display: 'flex', flexWrap: serre ? 'wrap' : undefined, alignItems: 'baseline', columnGap: 5, fontVariantNumeric: 'tabular-nums' }}>
        <FlipText live text={String(value)} />
        {unit && <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{unit}</span>}
      </div>
      {pct != null && <Gauge pct={pct} color={tone} h={3} style={{ marginTop: 10 }} />}
    </div>
  );
}

// (Ancienne entree en cascade — neutralisee : stag() ne renvoie plus de delai.)
// ── Animations lot 2 : tilt 3D au survol (pointeur fin) + FlipText (états qui basculent) ──

// FlipText : quand le texte change, l'ancien glisse vers le haut et le nouveau monte du bas (slot machine).
// `memo` (ADR 0397, memes.js) : sans changement de texte ni de style, rien à redessiner.
export const FlipText = memo(function FlipText({ text, style, live = false }) {
  const [cur, setCur] = useState(text);
  const [prev, setPrev] = useState(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (text === cur) return;
    if (REDUCE_MOTION) { setCur(text); return; }
    setPrev(cur); setCur(text); setK(x => x + 1);
    const t = setTimeout(() => setPrev(null), 380);
    return () => clearTimeout(t);
  }, [text]);
  /* Au repos, le texte est du TEXTE : il se coupe en « … » avec ce qui le
   * précède sur sa ligne. Bloc atomique en permanence, il disparaissait en
   * entier derrière l'ellipse du parent dès qu'une icône le précédait — la
   * carte pièce au téléphone affichait « ⚠ … » au lieu de « ⚠ Fenêtre
   * ouverte · CO₂ é… » (audit du 03/10). Le bloc ne sert qu'à la bascule. */
  if (prev == null) return <span aria-live={live ? 'polite' : undefined} style={style}>{cur}</span>;
  return (
    <span aria-live={live ? 'polite' : undefined} style={{ position: 'relative', display: 'inline-block', overflow: 'hidden', verticalAlign: 'bottom', maxWidth: '100%', ...style }}>
      <span key={'c' + k} className={prev != null ? 'o-flip-in' : undefined} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{cur}</span>
      {prev != null && <span key={'p' + k} className="o-flip-out" aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, whiteSpace: 'nowrap' }}>{prev}</span>}
    </span>
  );
}, memesProps);
FlipText.displayName = 'FlipText'; // esbuild renomme la fonction gardée (« FlipText2 ») : le nom reste lisible.
// Props a11y d'un slider custom : role/aria + pilotage clavier (flèches ±step, PageUp/Down ±2·step, Home/End).
// À étaler sur l'élément qui porte le onPointerDown du drag.

// Bottom sheet réutilisable : monte du bas (courbe drawer iOS), scrim fondu, poignée, fermeture animée.
// children peut être une fonction (close) => JSX pour brancher la croix sur la fermeture ANIMÉE.
/* La croix des feuilles : la même partout, au même endroit (retour du 19/09 :
 * « toutes les popups n'ont pas le même bouton pour fermer ni au même
 * endroit »), puis SUR la ligne d'en-tête, en dernier, à la taille de ses
 * voisins (« pourquoi ils ne sont pas alignés ? et horizontalement ») : 34 px,
 * rayon 10, le fond de l'épingle. Elle ferme la feuille qui la contient. */
export const CROIX = <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
/* Rendre INERTE tout ce qui n'est pas la feuille (audit du 27/09).
 *
 * Le piège à focus ne retenait que la touche Tab. Le curseur virtuel d'un
 * lecteur d'écran — flèches de NVDA, balayage de VoiceOver — ne passe pas par
 * le clavier : il lit le document. On pouvait donc sortir de la feuille par en
 * dessous, atteindre une carte derrière le voile, et l'activer.
 *
 * On ne DÉPLACE pas la feuille dans une couche à part : elle est rendue là où
 * elle s'ouvre, et le thème dépoli en dépend (une carte dans une carte ne
 * refloute pas). On marque donc inertes tous ses FRÈRES, de proche en proche
 * jusqu'au corps du document — la feuille et ses ancêtres restent seuls
 * joignables.
 *
 * `inert` suffit : la spécification retire l'élément du parcours clavier ET de
 * l'arbre d'accessibilité. Pas besoin d'y ajouter `aria-hidden`, qu'on
 * risquerait d'effacer là où il était posé pour une autre raison.
 *
 * Un frère DÉJÀ inerte n'est pas touché : une feuille ouverte par-dessus une
 * autre ne doit pas, en se fermant, réveiller ce que la première avait éteint.
 */
export function inerterAutour(noeud) {
  if (!noeud || typeof document === 'undefined') return () => {};
  const marques = [];
  let el = noeud;
  while (el.parentElement) {
    const parent = el.parentElement;
    for (const frere of Array.from(parent.children)) {
      /* Une région d'annonce reste ÉVEILLÉE (audit du 03/10). `inert` retire
       * l'élément de l'arbre d'accessibilité, et ce qu'il annonce avec lui :
       * or bien des commandes partent d'une fiche, et la région du toast
       * d'échec (App.jsx), montée en permanence, se serait tue au moment
       * précis où elle avait à parler. Elle ne porte aucun contrôle : rien ne
       * s'y active hors de la feuille. Seul un FRÈRE d'un ancêtre de la
       * feuille est regardé ici — une région à épargner se pose donc au
       * premier niveau du tableau de bord. */
      if (frere === el || frere.hasAttribute('inert') || frere.hasAttribute('data-annonce')) continue;
      frere.setAttribute('inert', '');
      marques.push(frere);
    }
    if (parent === document.body) break;
    el = parent;
  }
  return () => { marques.forEach(n => n.removeAttribute('inert')); marques.length = 0; };
}

const FermerCtx = createContext(null);
/** L'entité de la fiche ouverte : `{ id, hass, prise }`, ou null — l'aide d'une panne la lit sous l'en-tête commun (aidepanne.jsx,
 * chargée à la demande ; le contexte reste ici, au démarrage, avec ceux qui le posent : appareils/fiches.jsx, chrome/entete.jsx). */
export const FicheEntite = createContext(null);
/* Le nom de la feuille vient de sa ligne de titre (audit du 27/09).
 *
 * `role="dialog"` sans nom fait annoncer « dialogue », et rien d'autre, à
 * l'ouverture de n'importe quelle fiche. La feuille tend donc un id, et la
 * PREMIÈRE ligne de titre qui le demande le porte — `TitreFeuille` ici,
 * `FicheEntete` dans App.jsx, `NomFeuille` autour d'un titre fait main.
 *
 * Le jeton évite deux écueils : deux lignes de titre dans la même feuille ne
 * peuvent pas porter le même id, et le double montage du mode strict de React
 * ne fait pas passer la ligne pour une seconde. */
const TitreCtx = createContext(null);
export function useIdTitreFeuille() {
  const ctx = useContext(TitreCtx);
  const jeton = useRef({});
  const [id, setId] = useState(null);
  /* L'id se REND au démontage (audit du 03/10) : une ligne de titre qui s'en
   * va le laisse à celle qui la remplace. L'assistant passe d'un nom simple à
   * un nom dans un menu quand ses entités arrivent, la fiche d'un robot de
   * « ne répond plus » à son nom ; sans cela, la première gardait l'id pour
   * toujours, et la feuille redevenait muette. Le double montage du mode
   * strict rend puis reprend le même jeton — rien ne change pour lui. Le
   * jeton est lu UNE fois : le nettoyage rend celui qu'il a pris. */
  useEffect(() => {
    const moi = jeton.current;
    if (ctx && ctx.prendre(moi)) setId(ctx.id);
    return () => { if (ctx) ctx.rendre(moi); };
  }, [ctx]);
  return id;
}
/* Le DESSIN de la croix commune (audit du 12/11, lot 5c ; ADR 0374). Trois croix ne ferment pas la feuille mais un panneau posé
 * DEDANS — la fiche d'un rendez-vous, le formulaire d'un événement, celui d'un rappel — : `CroixFeuille` fermerait la feuille
 * entière, elles gardent donc leur bouton et leur geste. Elles avaient aussi gardé leur dessin (28 px carrée, 30 px rondes) ;
 * elles prennent celui-ci, et son glyphe (`CROIX`). */
export const DESSIN_CROIX = { width: 34, height: 34, borderRadius: 10, flexShrink: 0, border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)', color: 'var(--o-text1)' };
export function CroixFeuille({ style = null }) {
  const fermer = useContext(FermerCtx);
  return (
    /* « Fermer la fiche » (lot 7 de l'audit du 28/10, V7) : dans la fiche d'un volet, un lecteur d'écran annonçait deux
     * « Fermer » — la croix, et « Fermer Volet salon » qui ferme le volet. */
    <button type="button" data-croix="" onClick={() => { if (fermer) fermer(); }} aria-label={tr('Fermer la fiche')} title={tr('Fermer la fiche')}
      style={{ ...DESSIN_CROIX, ...style }}>{CROIX}</button>
  );
}
/* Une ligne de titre simple : le titre à gauche, la croix à droite. */
export function TitreFeuille({ children, style = null, marge = 0 }) {
  const idTitre = useIdTitreFeuille();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: marge }}>
      <div id={idTitre || undefined} style={{ flex: 1, minWidth: 0, ...style }}>{children}</div>
      <CroixFeuille />
    </div>
  );
}

/* Le nom d'une feuille dont l'en-tête est fait main (audit du 03/10).
 *
 * Dix-huit feuilles bâtissent leur ligne d'en-tête elles-mêmes — un nom, une
 * épingle, des flèches, puis la croix — sans `TitreFeuille` ni `FicheEntete` :
 * l'id tendu par la feuille ne trouvait personne, et un lecteur d'écran
 * annonçait « dialogue », sans plus. Passer à `TitreFeuille` aurait posé une
 * seconde croix sur leur ligne.
 *
 * `NomFeuille` ne dessine rien : il pose l'id sur son unique enfant, le titre
 * EXISTANT. Il se rend DANS la feuille — le crochet lit le contexte de la
 * feuille qui le contient ; appelé dans le composant qui rend `BottomSheet`,
 * il lirait celui d'au-dessus et ne nommerait rien. Une feuille sans titre à
 * l'écran (la recherche) lui confie un `<span hidden>` : un élément caché que
 * `aria-labelledby` désigne compte quand même dans le nom. */
export function NomFeuille({ children }) {
  const idTitre = useIdTitreFeuille();
  return cloneElement(Children.only(children), { id: idTitre || undefined });
}

/* ── Une barrière par vue, une par feuille (audit du 03/10) ─────────────────
 *
 * La seule barrière d'erreur vivait à la racine (`boot.jsx`) : une exception
 * levée au rendu par N'IMPORTE QUELLE carte remplaçait tout l'écran par la
 * page de secours — le menu, la barre du bas et les autres cartes partaient
 * avec elle. L'ADR 0111 en raconte une vraie : la `RangeError` du graphique
 * d'énergie, un `Math.min(...)` étalé sur des milliers de relevés, sous Safari.
 *
 * La panne reste maintenant où elle est née. Une vue garde son en-tête
 * (`entete`, pour naviguer encore) et montre à sa place une carte au gabarit
 * de la maison, avec le liseré de ce qui ne répond plus (`o-panne`, ADR 0048).
 * Une feuille garde sa poignée, son nom et sa croix ; la panne y est posée à
 * même la feuille, SANS carte — la feuille est déjà le panneau, une carte
 * dedans serait une boîte dans une boîte. `titree` dit si sa ligne de titre
 * est déjà posée au-dessus.
 *
 * « Réessayer » réarme la barrière sans recharger : un état de Home Assistant
 * arrivé à moitié a souvent changé entre-temps. « Recharger » reste à côté.
 * Une vue chargée à la demande dont le fichier manque — une mise à jour HACS
 * pendant que la page était ouverte (ADR 0072), un réseau coupé — ne se relit
 * jamais d'elle-même : `lazy` garde son échec. Là, « Recharger » est seul (24/12,
 * U6 ; `fichierManquant`, recharge.js). L'erreur part dans la console avec la
 * phrase de la racine : c'est là qu'on la cherche pour la corriger.
 *
 * Une classe : React ne confie la capture qu'à elles (`getDerivedStateFromError`). */
export class Barriere extends Component {
  constructor(props) {
    super(props);
    this.state = { err: null };
    this.reessayer = () => this.setState({ err: null });
  }

  static getDerivedStateFromError(err) {
    return { err };
  }

  componentDidCatch(err, info) {
    console.error('Loggia : erreur de rendu', err, info);
  }

  render() {
    const { err } = this.state;
    const { children, ou = 'vue', titree = false, entete = null, repli = null } = this.props;
    if (!err) return children;
    /* Une barrière LOCALE (correction bis du chantier Capteurs, point 4) : ce qui casse rend la place à son repli — les sections
     * d'Objets › Capteurs, introuvables, à la grille ordinaire —, et la vue garde ses puces et ses cartes. */
    if (repli) return repli;
    // Un fichier de Loggia manque (recharge.js) : « Réessayer » rejouerait le même échec. Un seul bouton, celui qui marche (24/12, U6).
    const manque = !!err.fichierManquant;
    const vue = ou === 'vue';
    const titre = vue ? tr('Cette vue n’a pas pu s’afficher') : tr('Cette fiche n’a pas pu s’afficher');
    const styleTitre = { ...NOM_CARTE, whiteSpace: 'normal', margin: 0 };
    const bouton = { padding: '9px 15px', borderRadius: 10, cursor: 'pointer', fontSize: 12, fontWeight: 700 };
    const premier = { border: 'none', background: 'rgba(var(--o-accent-rgb),.16)', color: 'var(--o-accent-soft)' };
    /* Une vue : une carte de la maison, liseré compris. Une feuille : son propre
     * contenu, en colonne — pas de surface, pas d'ombre, pas de liseré. */
    const cadre = vue
      ? { ...CARTE_MAISON, justifyContent: 'flex-start', gap: 12, boxSizing: 'border-box', maxWidth: 560 }
      : { display: 'flex', flexDirection: 'column', gap: 12 };
    const panne = (
      <div role="alert" className={vue ? 'o-panne' : undefined} style={cadre}>
        <span style={{ ...ICONE_CARTE, background: 'rgba(var(--o-bad-rgb),.16)', color: 'var(--o-bad)' }}><Fi i="triangle-warning" size={17} /></span>
        {/* Le titre SOUS l'icône. Dans une vue, un <h1> : c'est lui que le focus
          * cherche après un changement de vue (`titreDeVue`, focus.js). Dans une
          * feuille sans titre, la ligne de titre le porte déjà, croix comprise. */}
        {vue ? <h1 style={styleTitre}>{titre}</h1> : titree ? <div style={styleTitre}>{titre}</div> : null}
        <div style={{ ...SOUS_CARTE, marginTop: 0, whiteSpace: 'normal', lineHeight: 1.5 }}>{manque ? tr('Un fichier de Loggia n’est pas arrivé. Rechargez la page pour le reprendre.') : tr('Le reste de Loggia fonctionne. Le détail est parti dans la console du navigateur.')}</div>
        {!manque && <code style={{ fontSize: 11, lineHeight: 1.45, color: 'var(--o-text3)', background: 'var(--o-s1)', borderRadius: 8, padding: '6px 9px', overflowWrap: 'anywhere', maxHeight: 96, overflowY: 'auto' }}>{String((err && err.message) || err)}</code>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {!manque && <button type="button" onClick={this.reessayer} style={{ ...bouton, ...premier }}>{tr('Réessayer')}</button>}
          <button type="button" onClick={() => window.location.reload()} style={{ ...bouton, ...(manque ? premier : { border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s1)', color: 'var(--o-text2)' }) }}>{tr('Recharger')}</button>
        </div>
      </div>
    );
    if (!vue) {
      return (
        <>
          {!titree && <TitreFeuille style={{ fontSize: 17, fontWeight: 700 }} marge={12}>{titre}</TitreFeuille>}
          {panne}
        </>
      );
    }
    return (
      <main className="loggia-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {entete}
        <div className="loggia-content" style={{ padding: '26px 28px 56px' }}>{panne}</div>
      </main>
    );
  }
}

/* `onglets` : une feuille à onglets garde la même hauteur d'un onglet à
 * l'autre (retour du 19/09 : « là où il faut que ce soit identique, c'est
 * quand une popup a plusieurs onglets ») — voir `.o-sheet-onglets` dans
 * index.css. Les autres suivent leur contenu : une hauteur unique partout
 * n'allait pas. */
/* `large` : une feuille qui prend la largeur, pour ce qui ne tient pas en
 * 480 px — l'agenda d'ordinateur et ses deux colonnes (02/10). Sur un
 * ecran etroit elle redevient une feuille ordinaire : la largeur est
 * bornee par la fenetre, et le reste du gabarit ne bouge pas. */
/** L'événement qui ferme toutes les feuilles ouvertes, d'où qu'elles viennent.
 *
 * Un nom plutôt qu'un rappel passé de parent en enfant : une feuille montée par
 * `useDomainCards` et une feuille montée par une vue n'ont aucun ancêtre commun
 * qui pourrait les fermer ensemble. */
export const FERMER_TOUT = 'loggia:fermer-feuilles';

/* Ce que le bouton Retour du téléphone referme (audit du 24/12, U9 ; retour.js,
 * ADR 0417) : une couche posée sur la page tant que `ouverte`. Les fiches, les
 * menus, le tiroir de navigation et le pavé du code passent tous par ici. */
export function useCoucheRetour(ouverte, fermer) {
  const dernier = useRef(fermer);
  dernier.current = fermer;
  useEffect(() => (ouverte ? RETOUR.poserCouche(() => dernier.current()) : undefined), [ouverte]);
}

/* ── Une saisie ne se perd pas d'un geste à côté (27/12, ADR 0430, étendue à toutes les fiches par l'ADR 0432) ──
 * Un formulaire dit ce qu'il a de saisi (`Saisie`, `useSaisie`) ; la feuille qui le porte tient le registre (`SaisieCtx`) et pose la
 * question avant de partir (`laisser`), que ce soit par le voile, Échap, la poignée, la croix ou le bouton Retour. Revenu à son point
 * de départ, il n'a plus rien à perdre. Une feuille qui se ferme d'elle-même (enregistrée, retour à l'accueil d'un écran oublié) ne
 * demande rien. Hors d'une feuille (les rappels de l'Accueil), le registre est celui de la page. */
const SaisieCtx = createContext(new Map());

/** Part tout de suite et rend `true` si aucun des `titres` ne dit une saisie ; sinon pose la question, et rend `false`. Sans l'hôte des
 * alertes (l'écran de secours), part quand même : mieux vaut perdre un texte que rester enfermé. */
function laisser(titres, partir) {
  const titre = [...titres].find(Boolean);
  if (!titre) { partir(); return true; }
  alerter({ titre, texte: tr('Ce que vous avez saisi n’est pas enregistré.'), action: { libelle: tr('Abandonner'), faire: partir, rester: tr('Continuer la saisie') }, repli: partir });
  return false;
}

/** `v` : tout ce qui se saisit dans le formulaire, tel qu'il est à son ouverture puis à chaque rendu. Rend de quoi le quitter. */
export function useSaisie(v, titre) {
  const registre = useContext(SaisieCtx), moi = useId(), dit = JSON.stringify(v);
  const [depart] = useState(dit);
  const perdu = dit !== depart && (titre || tr('Abandonner la saisie ?'));
  useEffect(() => { registre.set(moi, perdu); return () => { registre.delete(moi); }; }, [registre, moi, perdu]);
  return (partir) => laisser([perdu], partir);
}
/** La même chose, à poser DANS la feuille quand les champs vivent dans le composant qui l'ouvre. */
export function Saisie({ v, titre }) { useSaisie(v, titre); return null; }
/** Pour ce qui ouvre un formulaire SUR PLACE : le fermer, ou en ouvrir un autre à sa place, passe par la même question. */
export function useLaisser() { const registre = useContext(SaisieCtx); return (partir) => laisser(registre.values(), partir); }

/* Une fiche qui a un champ mais aucun formulaire à perdre (une phrase à dire, un réglage gardé à mesure). Une recherche n'en est pas une. */
const A_REMPLIR = 'input:not([type="search"]), textarea';

export function BottomSheet({ onClose, children, opaque = false, onglets = false, title = null, large = false }) {
  const [saisies] = useState(() => new Map());
  const [closing, setClosing] = useState(false);
  // Le filet (si l'animation ne se declenche pas) est ANNULE quand elle se
  // termine : sinon `onClose` partait deux fois a chaque fermeture (audit 18/09).
  const filet = useRef(null);
  /* L'entrée et la sortie suivent la charte du mouvement (audit du 10/12, H2) : la feuille montait sur une courbe à 1,28,
   * qui la faisait passer au-dessus de sa place avant de revenir, le ressort que T4 avait retiré ailleurs. Elle monte en
   * `--o-dur-lente` sur `--o-courbe`, qui décélère sans dépasser, et redescend en `--o-dur`, plus court ; le voile suit
   * en `--o-dur`. Aucun chiffre de courbe ici. Le filet de 420 ms reste au-dessus de la sortie (250 ms). */
  /* En mouvement réduit, l'animation de sortie est coupée (index.css, `* { animation: none }`) : son `animationend`
   * n'arrive jamais, et la feuille restait figée 0,42 s, le temps du filet, avant de disparaître (audit des thèmes du
   * 13/11, V7). Elle se ferme tout de suite. */
  const close = () => { if (closing) return; setClosing(true); if (REDUCE_MOTION) { onClose(); return; } filet.current = setTimeout(onClose, 420); };
  /* Retenue, la feuille reprend le clavier (27/12, ADR 0431) : un appui sur le voile le laissait à la page endormie, et Échap ne
   * répondait plus après « Continuer la saisie ». */
  const quitter = (partir) => {
    const el = sheetRef.current;
    if (closing) return true;
    if (saisies.size && el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    return laisser(saisies.values(), partir);
  };
  const demander = () => quitter(close);
  /* Le retour à l'accueil ferme les feuilles OUVERTES, et il ne peut pas en
   * tenir la liste : elles naissent dans une dizaine d'endroits, dans des
   * composants qui ne se connaissent pas. Chacune s'auto-ferme donc sur un
   * événement commun — une ligne ici vaut pour toutes, y compris celles qu'on
   * écrira demain. Voir `FERMER_TOUT` et le minuteur d'inactivité d'App.jsx. */
  useEffect(() => {
    const surFermer = () => close();
    window.addEventListener(FERMER_TOUT, surFermer);
    return () => window.removeEventListener(FERMER_TOUT, surFermer);
  });
  useCoucheRetour(true, demander);
  const sheetRef = useRef(null);
  // Un `click` est emis sur l'ANCETRE COMMUN du mousedown et du mouseup. Une
  // selection de texte commencee dans un champ et relachee dehors le fait donc
  // naitre sur le voile — qui fermait la feuille en pleine saisie. Le
  // stopPropagation de la feuille n'y peut rien : l'evenement n'y passe pas.
  const partiDuVoile = useRef(false);
  const voileRef = useRef(null);
  /* Le nom de la feuille : la première ligne de titre prend cet id. */
  const idTitre = useId();
  const prisPar = useRef(null);
  const ctxTitre = useMemo(() => ({
    id: idTitre,
    prendre: (jeton) => { if (!prisPar.current) prisPar.current = jeton; return prisPar.current === jeton; },
    rendre: (jeton) => { if (prisPar.current === jeton) prisPar.current = null; },
  }), [idTitre]);
  // A11y : focus dans la feuille à l'ouverture (Escape marche alors partout), restauré à la fermeture
  useEffect(() => {
    const prev = document.activeElement;
    /* Le reste de la page devient inerte le temps de la feuille : voir
     * `inerterAutour`. Fait ICI, dans le même effet que le focus, parce que
     * l'ORDRE compte : au démontage, on réveille la page AVANT de rendre le
     * focus — sinon on le rendrait à un élément encore inerte, qui le
     * refuserait, et le clavier repartirait du début du document. */
    const reveiller = inerterAutour(voileRef.current);
    /* La feuille qui contient celle-ci, s'il y en a une : le repli du focus
     * quand le bouton d'ouverture n'existe plus (relecture du lot 13).
     *
     * Elle se cherche sur le BOUTON qui vient d'ouvrir, pas sur le voile : le
     * voile est posé dans <body> (voir le portail, plus bas) et ne descend donc
     * d'aucune feuille — `closest` n'y trouvait plus rien. */
    const hote = (prev && prev.closest) ? prev.closest('.o-sheet') : null;
    /* Le premier élément du contenu, pas la croix ; et un champ qui a déjà
     * pris le focus (`autoFocus` de la recherche) le garde. */
    const t = setTimeout(() => { try {
      const el = sheetRef.current; if (!el || el.contains(document.activeElement)) return;
      // Ni un bouton désactivé : il refuse le focus, qui restait hors de la feuille, sur une page inerte (relecture du lot 13).
      const cible = [...el.querySelectorAll('button, [tabindex="0"], input, [role="switch"]')].find(n => !n.disabled && !n.hasAttribute('data-croix'));
      (cible || el).focus({ preventScroll: true });
    } catch {} }, 60);
    /* Rendu au bouton d'ouverture — ou, s'il est parti avec ce qu'il
     * désignait (« Supprimer » dans la feuille d'un profil), à la feuille
     * hôte, sinon au titre de la vue : `focus()` sur un nœud détaché ne
     * faisait rien, le focus tombait sur <body> (relecture du lot 13). */
    return () => { clearTimeout(t); reveiller(); try { rendreFocus(prev, hote); } catch {} };
  }, []);
  // Glisser-fermer iOS : la feuille suit le doigt depuis la poignée ; > 120 px = fermeture, sinon rebond spring.
  /* Un geste VIF la ferme aussi (27/12, U38, ADR 0431) : plus d'un demi-pixel par milliseconde au moment où le doigt part. Une fiche à
   * remplir, elle, se tire toujours franchement, sauf si elle sait demander (`Saisie`). Le voile s'éclaircit à mesure qu'elle descend. */
  const dragClose = (e) => {
    const el = sheetRef.current, voile = voileRef.current.style; if (!el || closing) return;
    e.preventDefault();
    const y0 = e.clientY; let dy = 0, vitesse = 0, t = e.timeStamp;
    const h = e.currentTarget, haut = el.offsetHeight || 1;
    voile.transition = 'none';
    el.style.animation = 'none'; el.style.transition = 'none';
    try { h.setPointerCapture(e.pointerId); } catch {}
    h.onpointermove = (ev) => {
      const d = Math.max(0, ev.clientY - y0), dt = ev.timeStamp - t;
      if (dt > 0) { vitesse = 0.4 * vitesse + 0.6 * (d - dy) / dt; t = ev.timeStamp; }
      dy = d;
      el.style.transform = `translate(-50%, ${dy}px)`;
      voile.backgroundColor = `rgba(0,0,0,${0.32 * (1 - Math.min(1, dy / haut))})`;
    };
    const descendre = () => {
      el.style.transition = 'transform var(--o-dur-rapide) var(--o-courbe)'; el.style.transform = 'translate(-50%, 108%)';
      voile.animation = 'o-fadeOut var(--o-dur) var(--o-courbe) forwards';
      setTimeout(onClose, 250);
    };
    const up = (ev) => {
      h.onpointermove = null; h.onpointerup = null; h.onpointercancel = null;
      const lance = ev.type === 'pointerup' && dy > 24 && vitesse > 0.5 && ev.timeStamp - t < 80 && (saisies.size || !el.querySelector(A_REMPLIR));
      if (!(dy > 120 || lance) || !quitter(descendre)) {
        el.style.transition = REDUCE_MOTION ? 'none' : 'transform var(--o-dur-lente) var(--o-courbe)'; el.style.transform = 'translate(-50%, 0)';
        voile.transition = REDUCE_MOTION ? 'none' : 'background-color var(--o-dur) var(--o-courbe)'; voile.backgroundColor = 'rgba(0,0,0,.32)';
      }
    };
    h.onpointerup = up; h.onpointercancel = up;
  };
  /* LA FEUILLE SE POSE DANS <body>, PAS LÀ OÙ ELLE EST ÉCRITE.
   *
   * Un ancêtre flou, transformé ou animé devient le repère d'un
   * `position: fixed` : son `inset: 0` ne couvre plus l'écran mais cet
   * ancêtre. En thème givré, chaque carte porte un `backdrop-filter` — une
   * feuille ouverte depuis l'intérieur d'une carte se posait donc au bas de
   * LA CARTE, à moitié hors de l'écran (retour du 07/10, « elle est trop
   * haute », vu sur le détail d'un jour du calendrier d'Énergie). Dans
   * <body>, le repère est toujours l'écran. Les menus (`ListeChoix`) ont la
   * même parade, et pour la même raison.
   *
   * Effet de bord heureux : la feuille ne vit plus dans le wrapper de la
   * section qui l'a ouverte, donc le glisser-déposer du mode édition ne peut
   * plus lui prendre le pointeur. Les `stopPropagation` du voile restent —
   * ils ne coûtent rien, et couvrent le rendu sans `document`.
   */
  const feuille = (
    /* Les événements POINTEUR s'arrêtent au voile : une feuille ouverte depuis
     * une section en mode édition vivait dans le wrapper de cette section, dont
     * le glisser-déposer capturait le pointeur — le clic sur une ligne de la
     * feuille partait alors à la section et l'ajout ne se faisait jamais
     * (retour 01/09). Les gestes internes (poignée, boutons) sont plus bas
     * dans l'arbre : ils continuent de fonctionner. */
    <div role="presentation" ref={voileRef} className="o-voile"
      onPointerDown={(e) => { e.stopPropagation(); partiDuVoile.current = e.target === e.currentTarget; }}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => { if (e.target === e.currentTarget && partiDuVoile.current) demander(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,.32)', backdropFilter: 'blur(calc(var(--o-flou-puce) / 3))', WebkitBackdropFilter: 'blur(calc(var(--o-flou-puce) / 3))', animation: closing ? 'o-fadeOut var(--o-dur) var(--o-courbe) forwards' : 'o-fadeIn var(--o-dur) var(--o-courbe)' }}>
      {/* Une boite de dialogue qui ecoute le clavier n'est pas une anomalie :
        * Echap la ferme et Tab y boucle, ce que la regle nomme justement
        * comme le motif attendu ailleurs. Elle voit ici un role passif a qui
        * on aurait rajoute des gestes.
        *
        * Pas d'`aria-modal` (relecture du 03/10) : `inerterAutour` rend deja
        * inerte tout ce qui est hors de la feuille — sauf la region d'annonce
        * du toast d'echec (`data-annonce`). Avec `aria-modal`, WebKit (Safari,
        * l'appli HA sur iOS) et Chromium retiraient cette region de l'arbre
        * d'accessibilite : le refus d'une commande lancee DEPUIS une fiche
        * restait muet, le cas meme qu'elle devait couvrir. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div ref={sheetRef} className={'o-sheet' + (opaque ? ' o-sheet-opaque' : '') + (onglets ? ' o-sheet-onglets' : '')} role="dialog" aria-labelledby={idTitre} tabIndex={-1} onClick={e => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); demander(); return; }
          // Piège de focus : Tab boucle dans la feuille — derrière, la page vit
          // encore, et le clavier s'y perdait sans le voir.
          if (e.key === 'Tab') {
            const el = sheetRef.current; if (!el) return;
            /* Sans les désactivés (relecture du lot 13) : figé pendant l'écoute,
             * le choix de l'assistant restait `premier` — il ne prend jamais le
             * focus, et Maj+Tab sortait du document au lieu de boucler. */
            const focs = [...el.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled);
            if (!focs.length) return;
            const premier = focs[0], dernier = focs[focs.length - 1];
            // La feuille aussi : un clic sur son texte la focalise (tabIndex -1), et Maj+Tab sortait de là (relecture du lot 13).
            if (e.shiftKey && (document.activeElement === premier || document.activeElement === el)) { e.preventDefault(); dernier.focus(); }
            else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
          }
        }}
        onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) { clearTimeout(filet.current); onClose(); } }}
        style={{ position: 'fixed', left: '50%', bottom: 0, transform: 'translate(-50%,0)', width: large ? 'min(1180px,96vw)' : 'min(480px,100%)', maxHeight: '88vh', overflowY: 'auto', background: opaque ? 'linear-gradient(var(--o-surfA), var(--o-surfA)), var(--o-bg)' : 'var(--o-surfA)', borderTop: 'var(--o-bw,1px) solid var(--o-bd1)', borderLeft: 'var(--o-bw,1px) solid var(--o-bd1)', borderRight: 'var(--o-bw,1px) solid var(--o-bd1)', borderRadius: '26px 26px 0 0', padding: '10px 22px calc(16px + var(--o-safe-bottom,0px))', boxShadow: '0 -10px 50px rgba(0,0,0,.35)', animation: closing ? 'o-sheetOut var(--o-dur) var(--o-courbe) forwards' : 'o-sheetIn var(--o-dur-lente) var(--o-courbe)' }}>
        {/* `relative` et un plan au-dessus : une feuille dont l'en-tête monte
          * jusqu'au bord (la fiche d'un lecteur, dont la pochette déborde)
          * passerait sinon par-dessus la poignée, qui disparaîtrait. */}
        <div onPointerDown={dragClose} style={{ position: 'relative', zIndex: 2, touchAction: 'none', cursor: 'grab', padding: '8px 60px 12px', margin: '-10px auto 2px', width: 'fit-content' }}>
          <div style={{ width: 38, height: 5, borderRadius: 4, background: 'var(--o-bd1)', margin: '0 auto' }} />
        </div>
        {/* La croix vit sur la ligne d'en-tête de chaque feuille (`CroixFeuille`,
          * `TitreFeuille`, `FicheEntete`) ; elle ferme par ce contexte. Une
          * feuille qui ne passe qu'un `title` reçoit la ligne toute faite. */}
        <TitreCtx.Provider value={ctxTitre}>
          <SaisieCtx.Provider value={saisies}><FermerCtx.Provider value={demander}>
            {title ? <TitreFeuille style={{ fontSize: 17, fontWeight: 700 }} marge={12}>{title}</TitreFeuille> : null}
            {/* Une barrière par feuille (audit du 03/10) : une fiche qui casse au
              * rendu ne prend plus la vue qui l'a ouverte, ni l'écran. La poignée,
              * Échap et le voile la referment comme avant ; `titree` évite une
              * seconde croix sous la ligne de titre déjà posée. */}
            <Barriere ou="feuille" titree={!!title}>{typeof children === 'function' ? children(close) : children}</Barriere>
          </FermerCtx.Provider></SaisieCtx.Provider>
        </TitreCtx.Provider>
      </div>
    </div>
  );
  return (typeof document !== 'undefined' && document.body) ? createPortal(feuille, document.body) : feuille;
}

/* ── La feuille d'alerte (lot 6 de l'audit du 28/10, M8) ─────────────────────
 *
 * `window.alert` et `window.confirm` dessinaient une boîte du système : hors
 * du thème, hors de la règle des feuilles, avec des boutons que Loggia ne
 * traduit pas (« OK », « Annuler » dans la langue du navigateur). Une
 * feuille à la place : un titre, le message, la croix ; et, quand il y a
 * quelque chose à faire, UN bouton d'action au bleu plein — jamais un
 * « OK » ni un « Annuler » qui ne ferait que fermer. Une exception : une
 * action qui fait PERDRE une saisie (`rester`, 27/12, ADR 0430).
 *
 * `alerter` se lance de n'importe où, d'un rappel asynchrone aussi : un
 * événement que `HoteAlertes` reçoit. L'hôte est monté UNE fois, à côté de
 * l'App (boot.jsx) et hors de sa barrière : il répond encore sur l'écran de
 * secours. Sans hôte vivant, ou si la feuille casse à son tour, `repli`
 * prend le relais — le dialogue natif d'avant : une alerte ne se perd pas.
 */
const EVT_ALERTE = 'loggia:alerte';
let hotesAlertes = 0;
let numeroAlerte = 0;

/** Montre une feuille d'alerte. `action` : `{ libelle, faire }`, le seul bouton — sauf `rester`, le mot du bouton qui ne perd rien.
 * `repli` : ce qui se fait sans feuille ; par défaut, `window.alert(texte)`. */
export function alerter({ titre, texte, action = null, repli = null }) {
  const natif = repli || (() => { try { window.alert(texte); } catch { /* sans fenêtre : rien à dire */ } });
  if (!hotesAlertes || typeof window === 'undefined') { natif(); return; }
  window.dispatchEvent(new CustomEvent(EVT_ALERTE, { detail: { id: ++numeroAlerte, titre, texte, action, repli: natif } }));
}

const BOUTON_ALERTE = { width: '100%', minHeight: 44, marginTop: 16, padding: '0 16px', borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, background: 'var(--o-accent-fond)', color: '#fff' };
export function FeuilleAlerte({ titre, texte, action, onClose }) {
  return (
    <BottomSheet onClose={onClose}>
      {(close) => (
        <div>
          <TitreFeuille style={{ fontSize: 17, fontWeight: 700 }}>{titre}</TitreFeuille>
          <div role="alert" style={{ marginTop: 8, fontSize: 13.5, fontWeight: 500, lineHeight: 1.5, color: 'var(--o-text1)', overflowWrap: 'anywhere' }}>{texte}</div>
          {/* `rester` (27/12, ADR 0430) : quand l'action fait PERDRE quelque chose, le bouton bleu, le premier et celui du clavier, est
            * celui qui ne perd rien ; l'action passe dessous, en rouge. */}
          {action && action.rester && <button type="button" onClick={close} style={BOUTON_ALERTE}>{action.rester}</button>}
          {action && (
            <button type="button" onClick={() => { close(); action.faire(); }}
              style={action.rester ? { ...BOUTON_ALERTE, marginTop: 8, background: 'var(--o-s1)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-bad)' } : BOUTON_ALERTE}>{action.libelle}</button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

/* La barrière de l'hôte : une feuille qui casse ne doit ni noircir l'écran
 * (l'hôte vit hors de toute autre barrière) ni perdre son message. */
class BarriereAlerte extends Component {
  constructor(props) { super(props); this.state = { casse: false }; }
  static getDerivedStateFromError() { return { casse: true }; }
  componentDidCatch(err) { console.error('Loggia : la feuille d’alerte a cassé', err); this.props.onPanne(); }
  render() { return this.state.casse ? null : this.props.children; }
}

/** L'hôte des feuilles d'alerte : une à la fois, les suivantes attendent leur tour. */
export function HoteAlertes() {
  const [file, setFile] = useState([]);
  useEffect(() => {
    const recevoir = (e) => setFile((l) => [...l, e.detail]);
    hotesAlertes++;
    window.addEventListener(EVT_ALERTE, recevoir);
    return () => { hotesAlertes--; window.removeEventListener(EVT_ALERTE, recevoir); };
  }, []);
  const a = file[0];
  if (!a) return null;
  const suivante = () => setFile((l) => l.filter((x) => x.id !== a.id));
  return (
    <BarriereAlerte key={a.id} onPanne={() => { suivante(); a.repli(); }}>
      <FeuilleAlerte titre={a.titre} texte={a.texte} action={a.action} onClose={suivante} />
    </BarriereAlerte>
  );
}


// La largeur utile de l'écran : `innerWidth` compte la barre de défilement,
// et le menu venait s'y coller.
const largeurEcran = () => (document.documentElement && document.documentElement.clientWidth) || window.innerWidth;

/* ── Les listes de Loggia : les choix et les suggestions ──────────────────────
 *
 * Le menu d'un <select> natif, comme celui d'une <datalist>, est dessiné par
 * le système : blanc sous Windows, quel que soit le thème, et rien ne le
 * stylise (retour du 18/09, menus des Alertes). Loggia dessine les siens — le
 * menu « Collection » des Scénarios, devenu commun —, TOUS à la même taille
 * (`LARGEUR_MENU` × `HAUTEUR_MENU` : « même largeur et même hauteur »). La
 * logique pure (filtrer, grouper, placer) : `choix.js`.
 *
 * Le panneau est rendu dans <body>, pas à côté de son ancre : un ancêtre flou
 * (`backdrop-filter` de `.o-bar`), transformé ou animé devient le repère d'un
 * `position: fixed`, et le menu tombait alors en bas de page, loin du bouton
 * (retour du 18/09). Dans <body>, le repère est toujours l'écran. Il s'ouvre
 * sous son ancre, au-dessus quand la place manque en bas. */

/* Le panneau suit son ancre : mesuré à l'ouverture, puis au défilement et au
 * redimensionnement. La liste qui défile ne déplace pas son ancre. */
function usePanneau(ouvert, ancreRef, panneauRef) {
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!ouvert) { setPos(null); return undefined; }
    const place = (e) => {
      if (e && e.type === 'scroll' && panneauRef.current && panneauRef.current.contains(e.target)) return;
      const el = ancreRef.current; if (!el) return;
      setPos(placerMenu(el.getBoundingClientRect(), largeurEcran(), window.innerHeight));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [ouvert, ancreRef, panneauRef]);
  return pos;
}

// Le cadre : partout la même taille, au-dessus des feuilles (z-index 200).
const cadrePanneau = (pos) => ({ position: 'fixed', left: pos.left, top: pos.dessous ? pos.top : undefined, bottom: pos.dessous ? undefined : pos.bottom, zIndex: 9000, width: pos.w, height: pos.h, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', padding: 6, borderRadius: 14, background: 'linear-gradient(180deg,var(--o-surfA),var(--o-surfB))', backdropFilter: 'blur(var(--o-flou-fiche))', WebkitBackdropFilter: 'blur(var(--o-flou-fiche))', border: 'var(--o-bw,1px) solid var(--o-bd1)', boxShadow: '0 18px 44px rgba(0,0,0,.4)' });

// La zone qui défile : toute la hauteur que le filtre laisse.
/* `outline: none` assumé, et le seul qui reste (plan M7) : cette zone ne reçoit
 * le focus que par programme (`tabIndex={-1}`), pour que les flèches y marchent.
 * Ce qui doit se voir, c'est l'OPTION visée — elle porte son liseré, et
 * `aria-activedescendant` l'annonce. Un anneau autour de la liste entière
 * désignerait la mauvaise chose. */
const ZONE_LISTE = { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', outline: 'none' };

/* Les options : groupes en casse de phrase (audit du 10/12, H1), coche du choix, identifiant en petit
 * dessous. `onPointe` suit la souris ; le liseré de l'option visée ne sert
 * qu'au clavier — à la souris, le survol suffit.
 *
 * `ico`, facultatif, glisse un dessin entre la coche et le libellé : une
 * disposition se reconnaît à sa forme avant de se lire (20/09). */
function OptionsPanneau({ base, options, value, actif, auClavier, onPointe, onChoisir, vide = null }) {
  const ligne = ({ o, i }) => {
    const on = o.id === value;
    const survol = i === actif;
    return (
      <button key={'o:' + o.id} id={base + '-o' + i} type="button" role="option" aria-selected={on} tabIndex={-1}
        onMouseMove={() => onPointe(i)} onClick={() => onChoisir(o)} title={o.sub ? o.label + ' — ' + o.sub : undefined}
        style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: o.sub ? '6px 10px' : '8px 10px', borderRadius: 10, border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', fontSize: 12, fontWeight: on ? 700 : 500,
          background: on ? 'var(--o-accent-fond)' : survol ? 'var(--o-s2)' : 'transparent', color: on ? '#fff' : 'var(--o-text1)',
          // L'option visée au clavier porte le contour de tout le reste (24/12, U23) : l'accent, ou le blanc sur le bleu plein.
          boxShadow: survol && auClavier ? 'inset 0 0 0 2px ' + (on ? '#fff' : 'var(--o-accent)') : 'none' }}>
        <span style={{ width: 13, display: 'inline-flex', flexShrink: 0 }}>{on ? <Fi i="check" size={12} color="#fff" /> : null}</span>
        {o.ico ? <span style={{ display: 'inline-flex', flexShrink: 0, color: on ? '#fff' : 'var(--o-text2)' }}>{o.ico}</span> : null}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.label}</span>
          {/* Blanc PLEIN sur le bleu plein de l'option choisie (lot 13 de
            * l'audit du 03/10) : à 78 %, l'identifiant en petit tombait à
            * 3,54:1 — axe l'a relevé quand le menu de l'assistant est passé
            * par cette liste. Blanc : 4,7:1, la règle des puces choisies. */}
          {o.sub ? <span style={{ display: 'block', marginTop: 1, fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace', fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: on ? '#fff' : 'var(--o-text3)' }}>{o.sub}</span> : null}
        </span>
      </button>
    );
  };
  return (
    <>
      {options.length === 0 && vide && <div style={{ padding: '10px 12px', fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{vide}</div>}
      {blocsChoix(options).map((b, k) => (b.groupe
        ? (
          <div key={'g' + k} role="group" aria-labelledby={base + '-g' + k}>
            {/* L'en-tête d'un groupe, en casse de phrase à l'étiquette commune (audit du 10/12, H1) : capitales espacées de 10 px. */}
            <div id={base + '-g' + k} style={{ padding: '8px 10px 4px', ...etiquette() }}>{b.groupe}</div>
            {b.items.map(ligne)}
          </div>
        )
        : <Fragment key={'g' + k}>{b.items.map(ligne)}</Fragment>))}
    </>
  );
}

/* La liste de choix. Sans `style`, son bouton est la pastille bleu plein des
 * barres d'outils ; avec, il prend celui de l'appelant — un champ de
 * formulaire. `children(courant, ouvert)`, s'il est donné, en dessine
 * l'intérieur. `options` : `{ id, label, sub?, groupe? }` — `sub`, un
 * identifiant, se lit en petit sous le nom ; les options qui se suivent sous
 * un même `groupe` passent sous son intitulé. Au-delà de douze, un champ
 * filtre la liste. Clavier : flèches, Début, Fin, Entrée ; Échap et Tab
 * referment et rendent la main au bouton.
 *
 * Trois réglages pour un bouton que l'appelant dessine lui-même (lot 13 de
 * l'audit du 03/10 : le nom de l'assistant, un titre et non une pastille).
 * `disabled` fige la liste : le bouton se désactive, la liste ne s'ouvre pas,
 * et se referme si elle l'était. `nom` remplace le nom composé quand le bouton
 * montre autre chose que l'option choisie — le nom commence par ce qui se lit
 * (WCAG 2.5.3). `title`, la bulle au survol. Sans eux, rien ne change. */
export function ListeChoix({ value, options, onChange, label, style = null, children = null, recherche = null, vide = '—', disabled = false, nom = null, title = null }) {
  /* Ouverte se DÉDUIT : désactivée, la liste est fermée dès ce rendu-ci, sans
   * attendre l'effet qui remet son état à zéro — le panneau ne reste pas une
   * image de trop à l'écran. */
  const [ouverte, setOpen] = useState(false);
  const open = ouverte && !disabled;
  const [filtre, setFiltre] = useState('');
  const [actif, setActif] = useState(-1);
  // Le liseré de l'option visée ne sert qu'au clavier : à la souris, le
  // survol suffit, et le menu reste celui de « Collection ».
  const [auClavier, setAuClavier] = useState(false);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const champRef = useRef(null);
  const listeRef = useRef(null);
  const focalise = useRef(false);
  const base = useId();
  const pos = usePanneau(open, wrapRef, menuRef);
  const liste = Array.isArray(options) ? options : [];
  const cur = liste.find(o => o.id === value) || null;
  /* Le bouton dit son nom ET le choix (audit du 03/10) : « Langue : Deutsch »
   * en français, « Language: Deutsch » ailleurs. Collés en dur, les deux
   * imposaient l'espace française avant les deux-points à toutes les langues ;
   * le gabarit « {a} : {b} » s'écrit à la façon de chaque catalogue. */
  const nomBouton = cur ? tr('{a} : {b}', { a: label, b: cur.label }) : label;
  const avecRecherche = recherche != null ? !!recherche : liste.length > SEUIL_RECHERCHE;
  const visibles = open ? filtrerChoix(liste, filtre) : liste;
  const vise = actif >= 0 && actif < visibles.length ? base + '-o' + actif : undefined;

  const fermer = (rendre) => {
    setOpen(false); setFiltre(''); setActif(-1);
    if (rendre) { try { if (btnRef.current) btnRef.current.focus({ preventScroll: true }); } catch { /* bouton parti */ } }
  };
  const ouvrir = (clavier) => { if (disabled) return; setFiltre(''); setAuClavier(!!clavier); setActif(Math.max(0, liste.findIndex(o => o.id === value))); setOpen(true); };
  const choisir = (o) => { if (o) onChange(o.id); fermer(true); };
  // Désactivée en cours de route, l'état se referme aussi : sinon la liste se
  // rouvrirait d'elle-même au retour. Le focus ne revient pas au bouton — il
  // est désactivé, il ne le prendrait pas.
  useEffect(() => { if (disabled) { setOpen(false); setFiltre(''); setActif(-1); } }, [disabled]);

  // Un appui dehors referme. Échap aussi, et avant la feuille qui contient le
  // choix : écouté en capture sur le document, il ne ferme que le menu.
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && wrapRef.current.contains(e.target)) return;
      // Le menu n'est pas DANS le bouton : un appui dedans n'est pas un appui dehors.
      if (menuRef.current && menuRef.current.contains(e.target)) return;
      setOpen(false); setFiltre(''); setActif(-1);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false); setFiltre(''); setActif(-1);
      try { if (btnRef.current) btnRef.current.focus({ preventScroll: true }); } catch { /* bouton parti */ }
    };
    document.addEventListener('pointerdown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  // Retour ne ferme que le menu, comme Échap : la fiche qui le contient reste.
  useCoucheRetour(open, () => fermer(true));

  // Le focus, une fois par ouverture : le filtre sur un poste à souris ;
  // ailleurs la liste elle-même, sans faire surgir le clavier du téléphone.
  useEffect(() => {
    if (!open) { focalise.current = false; return; }
    if (!pos || focalise.current) return;
    focalise.current = true;
    let tactile = false;
    try { tactile = window.matchMedia('(pointer: coarse)').matches; } catch { /* sans matchMedia : un poste à souris */ }
    const cible = avecRecherche && !tactile ? champRef.current : listeRef.current;
    try { if (cible) cible.focus({ preventScroll: true }); } catch { /* menu parti */ }
  }, [open, pos, avecRecherche]);

  // L'option visée reste en vue — la choisie aussi, dès l'ouverture.
  const pret = !!pos;
  useEffect(() => {
    if (!open || !pret || actif < 0) return;
    const el = document.getElementById(base + '-o' + actif);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [open, pret, actif, base]);

  const surTouche = (e) => {
    const n = visibles.length;
    const surListe = e.currentTarget === listeRef.current;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAuClavier(true); if (n) setActif(i => (i + 1 >= n ? 0 : i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAuClavier(true); if (n) setActif(i => (i <= 0 ? n - 1 : i - 1)); }
    else if (surListe && (e.key === 'Home' || e.key === 'End')) { e.preventDefault(); setAuClavier(true); if (n) setActif(e.key === 'Home' ? 0 : n - 1); }
    else if (e.key === 'Enter' || (surListe && e.key === ' ')) { e.preventDefault(); if (actif >= 0 && actif < n) choisir(visibles[actif]); }
    // Tab referme et rend la main au bouton : la tabulation repart de lui.
    else if (e.key === 'Tab') fermer(true);
  };

  const pastille = { display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 700, border: 'none', background: 'var(--o-accent-fond)', color: '#fff' };
  const plein = !!(style && style.width === '100%');
  return (
    <span ref={wrapRef} style={{ position: 'relative', display: plein ? 'flex' : 'inline-flex', width: plein ? '100%' : undefined, maxWidth: '100%', minWidth: 0 }}>
      <button ref={btnRef} type="button" className="o-doigt" onClick={(e) => (open ? fermer(false) : ouvrir(e.detail === 0))}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); ouvrir(true); } }}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? base + '-l' : undefined}
        aria-label={nom || nomBouton} title={title || undefined} disabled={disabled}
        style={{ ...(style ? { display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', ...style } : pastille), ...(disabled ? { cursor: 'default' } : null) }}>
        {children ? children(cur, open) : (
          <>
            <span style={{ flex: style ? 1 : 'none', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cur ? cur.label : vide}</span>
            <span style={{ display: 'inline-flex', flexShrink: 0, transition: 'transform var(--o-dur) var(--o-courbe)', transform: open ? 'rotate(180deg)' : 'none' }}><Fi i="angle-small-down" size={13} color={style ? 'var(--o-text3)' : '#fff'} /></span>
          </>
        )}
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} style={cadrePanneau(pos)}>
          {avecRecherche && (
            <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, margin: '0 0 6px', padding: '7px 10px', borderRadius: 10, background: 'var(--o-s2)', border: 'var(--o-bw,1px) solid var(--o-bd2)' }}>
              <Fi i="search" size={12} color="var(--o-text3)" />
              <input ref={champRef} type="text" value={filtre} onChange={(e) => { setFiltre(e.target.value); setActif(0); }} onKeyDown={surTouche}
                role="combobox" aria-expanded="true" aria-controls={base + '-l'} aria-autocomplete="list" aria-activedescendant={vise}
                aria-label={tr('Rechercher…')} placeholder={tr('Rechercher…')} autoComplete="off" spellCheck={false}
                style={{ flex: 1, minWidth: 0, padding: 0, border: 'none', background: 'transparent', color: 'var(--o-text)', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 500 }} />
            </span>
          )}
          <div ref={listeRef} id={base + '-l'} role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={vise} onKeyDown={surTouche} style={ZONE_LISTE}>
            <OptionsPanneau base={base} options={visibles} value={value} actif={actif} auClavier={auClavier}
              onPointe={(i) => { if (actif !== i) setActif(i); if (auClavier) setAuClavier(false); }} onChoisir={choisir} vide={tr('Aucun résultat')} />
          </div>
        </div>
      , document.body)}
    </span>
  );
}

/* Un champ libre et ses suggestions — il remplace la <datalist>, dont la
 * liste native s'ouvrait blanche elle aussi (retour du 18/09 : « fais aussi
 * les suggestions sous le champ »). On tape ce qu'on veut ; le panneau des
 * menus, à leur taille, propose ce qui y ressemble. Rien ne ressemble, ou la
 * valeur est déjà la seule suggestion : pas de panneau. */
export function ChampSuggere({ value, onChange, suggestions, label, id = null, placeholder = '', style = null }) {
  const [open, setOpen] = useState(false);
  const [actif, setActif] = useState(-1);
  const [auClavier, setAuClavier] = useState(false);
  const champRef = useRef(null);
  const menuRef = useRef(null);
  const base = useId();
  const liste = Array.isArray(suggestions) ? suggestions : [];
  const texte = value == null ? '' : String(value);
  const visibles = open ? filtrerChoix(liste, texte) : [];
  const montre = visibles.length > 0 && !(visibles.length === 1 && visibles[0].id === texte);
  const pos = usePanneau(montre, champRef, menuRef);
  const vise = montre && actif >= 0 && actif < visibles.length ? base + '-o' + actif : undefined;
  const fermer = () => { setOpen(false); setActif(-1); };
  const choisir = (o) => { if (o) onChange(o.id); fermer(); };

  // Échap referme la liste, pas la feuille qui contient le champ.
  useEffect(() => {
    if (!montre) return undefined;
    const onKey = (e) => { if (e.key !== 'Escape') return; e.stopPropagation(); setOpen(false); setActif(-1); };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [montre]);

  // La suggestion visée reste en vue.
  useEffect(() => {
    if (!vise) return;
    const el = document.getElementById(vise);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [vise]);

  const surTouche = (e) => {
    const n = visibles.length;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAuClavier(true); if (!open) setOpen(true); else if (n) setActif(i => (i + 1 >= n ? 0 : i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAuClavier(true); if (n) setActif(i => (i <= 0 ? n - 1 : i - 1)); }
    else if (e.key === 'Enter' && montre && actif >= 0 && actif < n) { e.preventDefault(); choisir(visibles[actif]); }
    else if (e.key === 'Tab') fermer();
  };
  return (
    <>
      {/* Le champ a TOUJOURS un nom : son `<label htmlFor>` quand on lui donne
        * un `id`, `aria-label` sinon. La règle ne sait pas lire ce « ou ». */}
      {/* eslint-disable-next-line jsx-a11y/control-has-associated-label */}
      <input ref={champRef} id={id || undefined} value={texte} placeholder={placeholder} spellCheck={false} autoComplete="off"
        role="combobox" aria-expanded={montre} aria-controls={base + '-l'} aria-autocomplete="list" aria-activedescendant={vise}
        aria-label={id ? undefined : label}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActif(-1); }}
        onFocus={() => setOpen(true)} onBlur={fermer} onKeyDown={surTouche} style={style || undefined} />
      {montre && pos && createPortal(
        <div ref={menuRef} style={cadrePanneau(pos)}>
          {/* Un appui dans la liste ne retire pas le focus au champ : la suggestion s'inscrit, on continue de taper. */}
          <div id={base + '-l'} role="listbox" tabIndex={-1} aria-label={label} onMouseDown={(e) => e.preventDefault()} style={ZONE_LISTE}>
            <OptionsPanneau base={base} options={visibles} value={texte} actif={actif} auClavier={auClavier}
              onPointe={(i) => { if (actif !== i) setActif(i); if (auClavier) setAuClavier(false); }} onChoisir={choisir} />
          </div>
        </div>
      , document.body)}
    </>
  );
}

export const CV_DOM_ICON = { siren: 'bell-ring', schedule: 'calendar-clock', light: 'bulb', switch: 'bolt', input_boolean: 'bolt', fan: 'wind', sensor: 'chart-line-up', binary_sensor: 'radar', climate: 'thermometer-half', cover: 'blinds', media_player: 'tv-music', scene: 'sparkles', script: 'play', button: 'power', input_button: 'power', lock: 'shield-check', person: 'users', weather: 'cloud-sun', vacuum: 'broom', camera: 'video-camera', automation: 'bolt' };

export const cvDomain = (id) => id.slice(0, id.indexOf('.'));

export function EntPicker({ hass, exclude = [], onPick, autoFocus = false, domaines = null }) {
  const [q, setQ] = useState('');
  // `hass` est remplace a chaque etat de la maison : trier toutes les entites a
  // ce rythme saccadait la frappe. La liste ne se refait que si les
  // identifiants changent ; le reste se lit par une reference vivante.
  const hRef = useRef(hass);
  hRef.current = hass;
  const ids = hass && hass.states ? Object.keys(hass.states).join('|') : '';
  const all = useMemo(() => {
    const st = (hRef.current && hRef.current.states) || null;
    if (!st) return [];
    return ids.split('|').filter(Boolean).map(id => ({ id, name: cvName(st[id], id), dom: cvDomain(id) })).sort((a, b) => comparerTextes(a.name, b.name));
  }, [ids]);
  const ql = q.trim().toLowerCase();
  /* `domaines` : une carte choisie d'abord (galerie) ne va qu'avec certains
   * domaines — inutile de proposer une lampe à une carte de calendrier. Sans
   * filtre, la recherche exige au moins une lettre ; avec filtre, la liste
   * s'ouvre déjà sur ce qui convient. */
  const dom = (e) => !domaines || domaines.indexOf(e.dom) >= 0;
  const results = (ql || domaines)
    ? all.filter(e => dom(e) && (!ql || e.id.toLowerCase().indexOf(ql) >= 0 || e.name.toLowerCase().indexOf(ql) >= 0) && exclude.indexOf(e.id) < 0).slice(0, 30)
    : [];
  return (
    <>
      <input aria-label={tr('Rechercher une entité (nom ou id)…')} value={q} onChange={e => setQ(e.target.value)} placeholder={tr('Rechercher une entité (nom ou id)…')} spellCheck={false} autoFocus={autoFocus} style={cvInp} />
      {results.length > 0 && (
        <div style={{ maxHeight: 240, overflowY: 'auto', marginTop: 8, border: 'var(--o-bw,1px) solid var(--o-bd3)', borderRadius: 14 }}>
          {results.map(e => (
            <button type="button" key={e.id} onClick={() => onPick(e.id)}
              style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', background: 'none', border: 0, borderBottom: 'var(--o-bw,1px) solid var(--o-bd3)', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 11px', cursor: 'pointer' }}>
              <span style={{ width: 30, height: 30, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)', color: 'var(--o-text2)' }}><Fi i={CV_DOM_ICON[e.dom] || 'bolt'} size={13} /></span>
              <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</span><span style={{ display: 'block', fontSize: 11, color: 'var(--o-text3)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.id}</span></span>
              <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--o-accent-soft)' }}>+</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ── Les regles : un en-tete qui sait se replier ────────────────────────────
 *
 * Une regle activee gardait tout son parametrage a l'ecran. Or on la regle
 * une fois, puis on n'y revient plus : sur Parametres > Regles, cinq familles
 * deployees remplissaient plusieurs ecrans de champs qu'on ne relit jamais.
 *
 * « Activee » et « depliee » deviennent donc deux etats distincts. Le pli ne
 * touche pas au fonctionnement : la regle continue de tourner, on cesse
 * seulement de la regarder.
 *
 * L'en-tete etait ecrit trois fois a l'identique — volets, nuit, veilles. Le
 * poser ici evite d'avoir a lui ajouter le pli trois fois, et d'oublier la
 * quatrieme vue le jour ou elle arrivera.
 */

/** Le pli d'une regle, retenu SUR CET APPAREIL.
 *
 * `loggia-reglespanel` se termine par « panel » : `estPersonnelle` la classe
 * donc d'office parmi les cles qui ne suivent pas la maison. C'est voulu —
 * ce qu'on a replie sur son telephone n'a pas a se replier sur la tablette de
 * quelqu'un d'autre.
 *
 * Une seule cle pour toutes les regles, et non une par regle : le stockage
 * local n'est pas extensible a l'infini, et un objet se relit d'un bloc.
 */
export function usePli(cle) {
  const lire = () => {
    try { return JSON.parse(window.localStorage.getItem('loggia-reglespanel') || '{}') || {}; }
    catch { return {}; }
  };
  const [plie, setPlie] = useState(() => !!lire()[cle]);
  /* L'ecriture reste DEHORS de l'updater : React se reserve le droit de
   * rappeler celui-ci, et un updater doit rester pur. */
  const basculer = () => {
    const n = !plie;
    try {
      const o = lire();
      if (n) o[cle] = 1; else delete o[cle];
      window.localStorage.setItem('loggia-reglespanel', JSON.stringify(o));
    } catch { /* stockage indisponible : le pli ne survivra pas, tant pis */ }
    setPlie(n);
  };
  return [plie, basculer];
}

/** L'en-tete d'une regle : son nom, ce qu'elle fait, son interrupteur.
 *
 * `onPlier` absent, ou regle eteinte, l'en-tete redevient ce qu'il etait : un
 * titre inerte. On ne replie pas ce qui n'affiche rien.
 */
/* ── L'état d'une famille de règles, relu périodiquement ──────────────────────
 *
 * Six vues faisaient exactement cela, à la ligne près : un premier appel, un
 * intervalle, un drapeau « vivant » pour ne pas écrire dans un composant
 * démonté, et `[!!h]` en dépendance.
 *
 * `[!!h]` est voulu. Home Assistant REMPLACE son objet `hass` à chaque
 * changement d'état de la maison : en dépendre relancerait le sondage plusieurs
 * fois par seconde, chaque fois qu'une lampe s'allume. Mais la fermeture gardait
 * alors le `hass` du tout premier rendu, et pour toujours.
 *
 * Rien ne cassait — la connexion, elle, survit à ces remplacements. C'est
 * précisément ce qui rendait le défaut invisible : il ne tenait pas au code
 * écrit ici, mais à une propriété de Home Assistant que personne n'avait notée
 * nulle part, et que rien n'oblige à rester vraie.
 *
 * La référence vivante rend la question sans objet : chaque tour lit le `hass`
 * du moment, et la dépendance redevient un booléen que l'outil sait vérifier.
 */
export function useEtatServeur(hass, type, ms, siErreur) {
  const [etat, setEtat] = useState(null);
  const [err, setErr] = useState('');
  /* Le CODE du dernier échec de lecture (`not_available` : le module absent ; `unauthorized`…), '' sinon : l'en-tête des
   * lumières en tire ce qu'il peut faire sans la règle Nuit (ADR 0261). Le message, lui, reste le repli traduit. */
  const [codeErr, setCodeErr] = useState('');
  const vivant = useRef(true);
  const hRef = useRef(null);
  const courant = hass && typeof hass.callWS === 'function' ? hass : null;
  /* Sans tableau : à chaque rendu, avant l'effet de sondage déclaré plus bas. */
  useEffect(() => { hRef.current = courant; });
  const connecte = !!courant;

  useEffect(() => {
    vivant.current = true;
    /* Pas avant un VRAI échec (lot 14 de l'audit du 03/10) : sans `hass` au
     * premier rendu — l'application mobile le pose parfois après —, la vue
     * disait « n'est pas joignable » puis l'effaçait à son arrivée. Le message
     * attend 4 s ; un `hass` venu entre-temps relance l'effet, et le minuteur
     * part avec l'ancien. À l'échéance, le pont est RELU : son intervalle se
     * règle (Paramètres → Connexion, jusqu'à 60 s), et un `hass` déjà là mais
     * pas encore relayé à la vue ne vaut pas une panne (relecture du lot 14). */
    if (!connecte) { const t = setTimeout(() => { if (!getHass()) setErr(tr('Home Assistant n’est pas joignable.')); }, 4000); return () => clearTimeout(t); }
    const lire = () => hRef.current.callWS({ type })
      .then(r => { if (vivant.current) { setEtat(r); setErr(''); setCodeErr(''); } })
      /* Le repli TRADUIT de la vue, jamais le motif du serveur (audit du
       * 03/10) : « regles de volets indisponibles », « Unknown command. »
       * s'affichaient tels quels, en français sans accents ou en anglais,
       * dans les sept langues. Une lecture ratée n'a rien de plus à dire. */
      .catch((e) => { if (vivant.current) { setErr(siErreur || tr('Réglages indisponibles.')); setCodeErr((e && typeof e.code === 'string' && e.code) || ''); } });
    lire();
    const t = setInterval(lire, ms);
    return () => { vivant.current = false; clearInterval(t); };
  }, [connecte, type, ms, siErreur]);

  return { etat, setEtat, err, setErr, vivant, codeErr };
}

export function RegleEntete({ nom, desc, on, cb, plie = false, onPlier = null, zone = null, note = null, ico = null }) {
  /* Une ligne du panneau de son module (maquette v3 des Règles, 03/11) : la
   * puce de l'icône à la teinte du module (`--o-regle-teinte`, posée par le
   * panneau), le nom, ce qu'elle fait, le chevron qui déplie ses réglages,
   * puis son interrupteur. Coupée, la puce grisonne. */
  const teinte = 'var(--o-regle-teinte, var(--o-accent))';
  const pliable = !!(on && onPlier);
  return (
    <div className="o-regle-tete" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      {/* `aria-expanded` dit l'etat, `aria-controls` dit DE QUOI.
        *
        * Le second n'est pose QUE deplie, et c'est voulu : replier ne masque
        * pas la region, cela la demonte. `aria-controls` designerait alors un
        * identifiant absent du document — une reference pendante, que les
        * verificateurs signalent et qui ne mene nulle part.
        *
        * Le motif canonique garderait la region montee et la cacherait par
        * `hidden`, ce qui tiendrait la relation dans les deux etats. Ce n'est
        * pas ce que fait Loggia : ces panneaux embarquent des champs et des
        * effets, et on ne les laisse pas tourner sous un pli. */}
      <button type="button" onClick={pliable ? onPlier : undefined} disabled={!pliable}
        aria-expanded={pliable ? !plie : undefined}
        aria-controls={pliable && zone && !plie ? zone : undefined}
        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', background: 'none', border: 'none', padding: 0,
          color: 'inherit', font: 'inherit', cursor: pliable ? 'pointer' : 'default' }}>
        {ico && (
          <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 11, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: on ? 'color-mix(in srgb, ' + teinte + ' 16%, transparent)' : 'var(--o-s1)' }}>
            <Fi i={ico} size={15} color={on ? teinte : 'var(--o-text3)'} />
          </span>
        )}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700 }}>{nom}</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--o-text2)', fontWeight: 500, marginTop: 2, lineHeight: 1.45 }}>{desc}</span>
          {/* La note, en casse de phrase à l'étiquette commune (audit du 10/12, H1) ; elle garde l'ambre qui la distingue. */}
          {note && <span style={{ display: 'block', ...etiquette(), color: 'var(--o-warn)', marginTop: 7 }}>{note}</span>}
        </span>
        {pliable && (
          <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)' }}>
            <Fi i={plie ? 'angle-small-down' : 'angle-small-up'} size={14} color="var(--o-text2)" />
          </span>
        )}
      </button>
      <Bascule nom={nom} on={!!on} cb={cb} />
    </div>
  );
}

/** L'interrupteur d'une regle.
 *
 * Repris trait pour trait des trois copies locales : memes dimensions, memes
 * variables de couleur. Un composant partage qui change l'apparence en passant
 * n'est pas une extraction, c'est une refonte — et personne ne l'a demandee.
 * `id`, facultatif : le focus peut y revenir (« Suivre le planning » de la
 * fiche d'un chauffage, apres « Creer un planning ») ; sans lui, rien ne change.
 * Sa pastille est celle de tous les interrupteurs, `RondBascule` (audit du 08/12, T4) : mêmes 20 px, même gris
 * quand elle est éteinte ; elle glisse au lieu de sauter d'un bord à l'autre, et porte l'ombre courte des autres pastilles.
 */
export function Bascule({ on, cb, nom = null, id = undefined }) {
  return (
    <button type="button" id={id} onClick={cb} role="switch" aria-checked={!!on} aria-label={nom || undefined}
      style={{ position: 'relative', width: 46, height: 26, borderRadius: 999, border: 'none', cursor: 'pointer', flexShrink: 0, padding: 0,
        background: on ? 'var(--o-accent-fond)' : 'var(--o-s1)' }}>
      <RondBascule on={on} fond={on ? undefined : 'var(--o-text3)'} />
    </button>
  );
}

/** La pastille d'un interrupteur — UNE pour tout Loggia (audit du 08/12, T4). Elle glisse par `transform`, sur la
 *  courbe commune, sans dépasser sa place : c'est la règle `.o-bascule-rond` d'index.css qui la dessine et l'anime. Le rail reste
 *  au composant (ses dimensions, son fond) ; il doit être `position: relative`.
 *  `taille` : rien pour un rail de 46 × 26, `'m'` pour 44 × 25, `'s'` pour 34 × 20.
 *  `fond` : la pastille est blanche (le blanc sur l'accent) ; un interrupteur qui la veut grise quand il est éteint le dit ici. */
export const RondBascule = memo(function RondBascule({ on, taille = undefined, fond = undefined }) {
  return <span aria-hidden="true" className="o-bascule-rond" data-taille={taille} data-on={on ? '' : undefined} style={fond ? { background: fond } : undefined} />;
}, memesProps);
RondBascule.displayName = 'RondBascule'; // esbuild renomme la fonction gardée (« RondBascule2 ») : le nom reste lisible.

/** Le bouton de SURFACE d'une carte (ADR 0074 ; lot 13 de l'audit du 03/10).
 *
 * Une carte qui s'ouvre ET porte des commandes ne peut pas être elle-même un
 * bouton : un rôle bouton rend sa descendance présentationnelle, et ses
 * commandes disparaissaient d'un lecteur d'écran (`nested-interactive` : 23
 * cartes sur Objets, 39 en mode édition). Le geste « ouvrir » passe donc par ce
 * bouton, FRÈRE des commandes. Premier enfant de la carte, qui doit être
 * `position: relative`, il la couvre, transparent, et passe SOUS tout enfant
 * positionné : les commandes, `position: relative` UNE À UNE — jamais leur
 * rangée entière, dont les écarts lui volaient ses appuis (relecture du lot
 * 13) —,
 * reçoivent leurs clics ; le texte, qui ne l'est pas, laisse passer le clic
 * vers lui. Rien ne bouge à l'œil.
 *
 * Son nom est ce que la carte AFFICHE, nom puis état (`nomCarte`) : « Volet
 * salon, Ouvert à 60 % », et non plus « Ouvrir Volet salon », qui taisait
 * l'état et prenait le nom du bouton « Ouvrir » du volet (WCAG 2.5.3). Qu'il
 * ouvre une fiche, `aria-haspopup="dialog"` le dit ; `popup={false}` pour un
 * bouton qui change de vue.
 *
 * Son anneau de focus se trace EN DEDANS (`.o-surface`, index.css) : la carte
 * rogne ce qui dépasse (`overflow: hidden`), et le contour habituel, à 2 px
 * dehors, ne se voyait pas — c'était déjà le cas des cartes de pièce.
 *
 * Le reste des props passe au bouton : `onKeyDown`, `onPointerDown`, `data-*`
 * d'une carte qu'on déplace en mode édition, par exemple. */
export function Surface({ onClick, label, popup = true, style = null, ...reste }) {
  return (
    <button type="button" className="o-surface" onClick={onClick} aria-label={label}
      aria-haspopup={popup ? 'dialog' : undefined} {...reste}
      style={{ position: 'absolute', inset: 0, border: 'none', background: 'transparent', padding: 0, margin: 0,
        borderRadius: 'inherit', cursor: 'pointer', ...style }} />
  );
}

/** Le nom d'une carte tel qu'elle l'affiche : `nomCarte('Volet salon',
 * 'Ouvert à 60 %')` → « Volet salon, Ouvert à 60 % ». Un morceau vide, ou qui
 * n'est pas du texte (un élément React, `null`), tombe. */
export function nomCarte(...morceaux) {
  return morceaux
    .filter(m => typeof m === 'string' || (typeof m === 'number' && isFinite(m)))
    .map(m => String(m).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(', ');
}

/* Un curseur au clavier (`role="slider"`) : les flèches, Page préc. / suiv.,
 * Début et Fin le règlent au pas de `step`, dans [min, max]. Il vivait dans
 * App.jsx ; la luminosité des Scènes, chargée à la demande depuis le 11/10
 * (scenes.jsx), s'en sert aussi. La valeur dite garde ses décimales utiles
 * sans en forcer — « 21 % », pas « 21,0 % » : `nombre(v, 1, 0)`, le `decMax`
 * d'App.jsx.
 *
 * `aria-valuenow` est toujours posé (ARIA 1.2 l'exige d'un curseur) : la
 * valeur, sinon le minimum — une lampe éteinte dont le serveur ne sait pas le
 * niveau, un blanc que la lampe n'a pas réglé. `etat` (facultatif) : ce que la
 * valeur seule ne dit pas, « Éteinte » ; le lecteur d'écran l'annonce avec elle,
 * « Éteinte · 80 % », ou seul quand la valeur est inconnue. Sans `etat`, rien ne
 * change pour les autres curseurs (volets, volume, thermostats, scènes).
 *
 * `differe` (audit du 19/10, B11 — les curseurs des lumières) : une touche TENUE
 * se répète, et chaque répétition envoyait un ordre — des dizaines de `turn_on`
 * pour une flèche gardée enfoncée. Différé, chaque touche vise un pas plus loin
 * que la visée en cours (gardée sur l'élément, `__visee` : deux touches avant le
 * rendu ne comptent pas pour une), `apercu(v, el)` dessine la visée sans rien
 * envoyer, et UN seul ordre part — au relâcher de la touche (`onKeyUp`), ou
 * `RAFALE_CLAVIER_MS` après la dernière sans relâcher. Sans `differe`, rien ne
 * change pour les autres curseurs. */
const RAFALE_CLAVIER_MS = 500;
export function kbSlider(label, value, commit, { min = 0, max = 100, step = 5, unit = '%', etat = null, differe = false, apercu = null } = {}) {
  const connu = value != null;
  const dit = connu ? nombre(value, 1, 0) + (unit ? ' ' + unit : '') : undefined;
  const borner = (v) => Math.max(min, Math.min(max, v));
  // La rafale d'un curseur différé : l'ordre part une fois, avec la dernière visée.
  const poser = (el) => {
    if (!el) return;
    clearTimeout(el.__rafale); el.__rafale = 0;
    if (el.__visee == null) return;
    const v = el.__visee; el.__visee = null;
    commit(v);
  };
  const viser = (el, v) => {
    if (!differe || !el) { commit(v); return; }
    el.__visee = v;
    if (apercu) apercu(v, el);
    clearTimeout(el.__rafale);
    el.__rafale = setTimeout(() => poser(el), RAFALE_CLAVIER_MS);
  };
  return {
    role: 'slider', tabIndex: 0, 'aria-label': label,
    'aria-valuemin': min, 'aria-valuemax': max,
    'aria-valuenow': connu ? Math.round(value * 10) / 10 : min,
    'aria-valuetext': etat ? (connu ? etat + ' · ' + dit : etat) : dit,
    onKeyDown: (e) => {
      const el = e.currentTarget;
      let d;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') d = step;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') d = -step;
      else if (e.key === 'PageUp') d = step * 2;
      else if (e.key === 'PageDown') d = -step * 2;
      else if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); viser(el, min); return; }
      else if (e.key === 'End') { e.preventDefault(); e.stopPropagation(); viser(el, max); return; }
      else return;
      e.preventDefault(); e.stopPropagation();
      // Différé, le pas part de la visée en cours ; sinon de la valeur dessinée.
      const cur = differe && el && el.__visee != null ? el.__visee : value == null ? min : value;
      viser(el, borner(Math.round((cur + d) / step) * step));
    },
    ...(differe ? { onKeyUp: (e) => poser(e.currentTarget) } : {}),
  };
}
