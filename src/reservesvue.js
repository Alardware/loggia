/* ── Ce que montrent la carte et la popup de la cuve et de l'imprimante (lot C, M4 et M13 ; ADR 0405) ──
 *
 * Chargé avec elles seulement (reserves.jsx) : le démarrage n'en porte rien. La découverte, les seuils des points d'attention
 * et leurs lecteurs (`bourrage`, `CUVE_BASSE`, `ENCRE_VIDE`) sont dans `composes.js`. Pur : ni React ni Home Assistant.
 *
 * LA CUVE : « Environ 18 jours à ce rythme » — la pente de son historique (C21, `restant.js` : une hausse est une recharge) —,
 * sa quantité et son pourcentage s'il le publie. « Commandez avant le 4 janvier » seulement quand un délai de livraison est
 * saisi : sans lui, aucune date inventée.
 *
 * L'IMPRIMANTE : une jauge par cartouche, à sa couleur quand l'appareil la dit (Brother) ; ambre à 15 %, rouge à 5 %. ÉTEINTE OU
 * ENDORMIE N'EST PAS EN PANNE : « Hors ligne depuis 14:20 » en gris, avec les derniers niveaux connus (lus dans l'historique),
 * neutres, et aucune alerte — la règle 55 du guide. Arrêtée, papier coincé : en rouge, c'est là qu'il faut agir.
 */
import { tr, locale } from './i18n.js';
import { nombre } from './format.js';
import { quandLumiere } from './lumieres.js';
import { CUVE_BASSE, ENCRE_VIDE, bourrage, nomGenre, niveauCuve } from './composes.js';
import { dureeRestante } from './restant.js';

const MUETS = ['unavailable', 'unknown'];
const lisible = (S, id) => !!id && !!S[id] && S[id].state != null && MUETS.indexOf(String(S[id].state)) < 0;
const etatDe = (S, id) => (lisible(S, id) ? String(S[id].state) : null);
const chiffreDe = (S, id) => { const n = Number(etatDe(S, id)); return etatDe(S, id) != null && Number.isFinite(n) ? n : null; };
const attrs = (S, id) => (S[id] && S[id].attributes) || {};
const capitale = (s) => (s ? s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1) : s);
const JOUR_MS = 86400000;

const GRIS = ['var(--o-s1)', 'var(--o-text1)'];
const ETEINT = ['var(--o-s1)', 'var(--o-text3)'];
const ROUGE = ['rgba(var(--o-bad-rgb),.14)', 'var(--o-bad)'];
const AMBRE = ['rgba(var(--o-warn-rgb),.18)', 'var(--o-warn)'];
const CYAN = ['rgba(var(--o-cyan-rgb),.18)', 'var(--o-cyan)'];
/** L'encre d'un ton : ambre, rouge. */
export const ENCRES = { warn: 'var(--o-warn)', bad: 'var(--o-bad)' };
const NEUTRE = 'var(--o-text2)';

/* ─── L'imprimante ─── */
export const ENCRE_BASSE = 15;
/** Le ton d'un niveau d'encre LU MAINTENANT : 'bad' à 5 % et moins, 'warn' à 15 % et moins, sinon null. */
export const tonEncre = (n) => (n == null ? null : n <= ENCRE_VIDE ? 'bad' : n <= ENCRE_BASSE ? 'warn' : null);
const TEINTES = { black: 'var(--o-text)', cyan: 'var(--o-cyan)', magenta: 'var(--o-rose)', yellow: 'var(--o-gold)' };
const NOMS = { black: () => tr('Noir'), cyan: () => tr('Cyan'), magenta: () => tr('Magenta'), yellow: () => tr('Jaune') };

/** Le nom d'un capteur sans celui de son appareil devant (« Imprimante Black ink » → « Black ink »). */
function sansAppareil(S, id, appareil) {
  const n = String(attrs(S, id).friendly_name || String(id).split('.').slice(1).join('.'));
  return appareil && n.indexOf(appareil + ' ') === 0 ? n.slice(appareil.length + 1) : n;
}

/** Hors ligne : son état ne répond plus — ou, sans capteur d'état, plus aucune de ses encres. */
export function horsLigne(c, S) {
  if (c.etat) return !lisible(S, c.etat);
  return c.encres.length > 0 && c.encres.every(id => !lisible(S, id));
}

/**
 * Les cartouches : `[{ id, nom, teinte, niveau, ton, ancien, restant }]`. `derniers` : `{ id: niveau }`, les derniers niveaux
 * connus quand elle est hors ligne (`ancien` : ils ne se colorent pas) ; `jours` : `{ id: jours }`, l'estimation de C21.
 */
export function cartouches(c, S, { appareil = null, derniers = {}, jours = {} } = {}) {
  return c.encres.map((id) => {
    const vivant = chiffreDe(S, id);
    const niveau = vivant != null ? vivant : derniers[id] != null ? derniers[id] : null;
    const couleur = c.couleurs && c.couleurs[id];
    return {
      id, nom: couleur ? NOMS[couleur]() : sansAppareil(S, id, appareil), teinte: TEINTES[couleur] || 'var(--o-text3)', niveau,
      ton: tonEncre(vivant), ancien: vivant == null && niveau != null, restant: vivant != null && jours[id] ? dureeRestante(jours[id]) : null,
    };
  });
}

/** Ce que disent la carte et la popup d'une imprimante. */
export function vueImprimante({ c, S, nom = null, derniers = {}, jours = {} }) {
  const appareil = nom || c.nom || null;
  const hors = horsLigne(c, S);
  const encres = cartouches(c, S, { appareil, derniers, jours });
  const vides = encres.filter(e => e.ton === 'bad');
  const basses = encres.filter(e => e.ton === 'warn');
  const etat = etatDe(S, c.etat);
  const arretee = c.plateforme === 'ipp' && etat === 'stopped';
  let phrase, plaque = GRIS;
  if (hors) {
    const t = c.etat && S[c.etat] ? Date.parse(S[c.etat].last_changed || '') : NaN;
    phrase = { texte: Number.isFinite(t) ? tr('Hors ligne depuis {h}', { h: quandLumiere(t) }) : tr('Hors ligne'), encre: NEUTRE };
    plaque = ETEINT;
  } else if (bourrage(c, S)) {
    phrase = { texte: tr('Bourrage papier'), encre: ENCRES.bad }; plaque = ROUGE;
  } else if (arretee) {
    phrase = { texte: tr('Arrêtée'), encre: ENCRES.bad }; plaque = ROUGE;
  } else if (vides.length) {
    phrase = { texte: tr('{nom} presque vide', { nom: vides[0].nom }), encre: ENCRES.bad }; plaque = ROUGE;
  } else if (basses.length) {
    phrase = { texte: tr('{nom} bientôt vide', { nom: basses[0].nom }), encre: ENCRES.warn }; plaque = AMBRE;
  } else if (c.plateforme === 'ipp') {
    phrase = { texte: etat === 'printing' ? tr('Impression en cours') : etat === 'idle' ? tr('Prête') : '—', encre: NEUTRE };
    if (etat === 'printing') plaque = CYAN;
  } else {
    // Brother : l'état tel que l'imprimante l'écrit (sa langue, ses mots) — rien n'y est deviné.
    phrase = { texte: capitale(etat || '') || '—', encre: NEUTRE };
  }
  const plusBas = encres.filter(e => e.niveau != null).sort((x, y) => x.niveau - y.niveau)[0] || null;
  return {
    genre: 'imprimante', nom: appareil || nomGenre('imprimante'), icone: 'print', plaque, phrase, cartouches: encres, horsLigne: hors,
    // Le message de l'imprimante arrêtée, s'il y en a un : la popup le montre tel quel.
    message: arretee ? String(attrs(S, c.etat).state_message || '').trim() || null : null,
    usures: (c.usures || []).map(id => ({ id, nom: sansAppareil(S, id, appareil), niveau: chiffreDe(S, id) })).filter(u => u.niveau != null),
    chiffre: plusBas ? { v: nombre(plusBas.niveau), u: '%', nom: plusBas.nom, couleur: plusBas.ton ? ENCRES[plusBas.ton] : 'var(--o-text)' } : null,
    ancre: c.etat || c.encres[0] || null, mort: false,
  };
}

/* ─── La cuve ─── */
/** Ce que disent la carte et la popup d'une cuve. `jours` : l'estimation de C21 (ou null) ; `delai` : le délai de livraison
 *  saisi, en jours (0 : aucun — et donc aucune date de commande). */
export function vueCuve({ c, S, nom = null, jours = null, delai = 0, maintenant = Date.now() }) {
  // Une cuve désignée en distance : le pourcentage se calcule de sa hauteur (lot C2, ADR 0414).
  const niveau = niveauCuve(c, S);
  const volume = chiffreDe(S, c.volume);
  const unite = attrs(S, c.volume).unit_of_measurement || 'L';
  const mort = !lisible(S, c.volume) && !lisible(S, c.niveau);
  const quantite = volume != null ? nombre(volume) + ' ' + unite : null;
  let commande = null;
  if (!mort && jours != null && delai > 0) {
    const reste = jours - delai;
    commande = reste <= 0
      ? { texte: tr('Commandez maintenant'), ton: 'bad' }
      : { texte: tr('Commandez avant le {date}', { date: new Date(maintenant + reste * JOUR_MS).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) }), ton: reste <= 14 ? 'warn' : null };
  }
  const basse = niveau != null && niveau <= CUVE_BASSE;
  const phrase = mort ? { texte: tr('Indisponible'), encre: ENCRES.bad }
    : basse ? { texte: tr('Presque vide'), encre: ENCRES.bad }
      : jours != null ? { texte: capitale(tr('{duree} à ce rythme', { duree: dureeRestante(jours) })), encre: NEUTRE }
        : { texte: quantite || '—', encre: NEUTRE };
  const ton = basse || (commande && commande.ton === 'bad') ? 'bad' : commande && commande.ton === 'warn' ? 'warn' : null;
  return {
    genre: 'cuve', nom: nom || c.nom || nomGenre('cuve'), icone: 'fill', mort, phrase, quantite, niveau, commande, ton,
    plaque: mort ? ETEINT : ton === 'bad' ? ROUGE : ton === 'warn' ? AMBRE : GRIS,
    // Le chiffre de la carte : le pourcentage s'il est publié, sinon la quantité.
    chiffre: niveau != null ? { v: nombre(niveau), u: '%', nom: tr('Niveau'), couleur: basse ? ENCRES.bad : 'var(--o-text)' }
      : volume != null ? { v: nombre(volume), u: unite, nom: tr('Reste'), couleur: 'var(--o-text)' } : null,
    ancre: c.volume || c.niveau, jours,
  };
}
