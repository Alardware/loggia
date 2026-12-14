/* ── Les comptes de l'énergie (lot D, ADR 0406) ────────────────────────────────
 *
 *   C16. La facture À CE RYTHME : le coût du mois ramené au mois entier.
 *   C17. LA CHARGE DU DISJONCTEUR : la puissance tirée du réseau, rapportée à la
 *        puissance souscrite — découverte, ou saisie ; jamais supposée.
 *   C18. « ET AVEC UN AUTRE CONTRAT ? » : l'année passée, payée en Base et en
 *        heures creuses / pleines. Une comparaison : rien ne change chez soi.
 *   M6.  LE SOLEIL : ce qui reste à produire aujourd'hui, et la meilleure fenêtre
 *        pour lancer une machine sur les panneaux.
 *   M7.  L'AMORTISSEMENT des panneaux, quand leur coût est saisi.
 *
 * Pur : des nombres et des tranches entrent, des nombres sortent. Aucune grille
 * de prix n'est embarquée : les prix sont ceux de la maison, ou ceux qu'on saisit.
 */
import { plagesAnnoncees } from './tarif.js';

const fini = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const JOUR_MS = 864e5;
const HEURE_MS = 3600e3;

/* ── C16 ─────────────────────────────────────────────────────────────────── */

/** Le nombre de jours entiers du mois écoulés avant que l'estimation se montre (le rapport validé : cinq). */
const JOURS_AVANT_ESTIMATION = 5;

/**
 * « À ce rythme, X € à la fin du mois » : `{ total, horsAbonnement, ecart }`, ou null.
 *
 * Le coût du mois, divisé par les jours écoulés (la fraction du jour comprise), fois les jours du mois, plus
 * l'abonnement s'il est publié ; sans lui, l'estimation est « hors abonnement » et le dit. `ecart` : en %, contre le mois
 * dernier, abonnement compris des deux côtés ; null sans mois dernier. Rien avant `JOURS_AVANT_ESTIMATION` jours, rien
 * sans coût du mois.
 */
export function projectionMois({ cout = null, abonnement = null, coutAvant = null, maintenant = Date.now() } = {}) {
  if (fini(cout) == null || cout < 0) return null;
  const m = new Date(maintenant);
  const debut = new Date(m.getFullYear(), m.getMonth(), 1).getTime();
  const fin = new Date(m.getFullYear(), m.getMonth() + 1, 1).getTime();
  const ecoules = (maintenant - debut) / JOUR_MS;
  if (ecoules < JOURS_AVANT_ESTIMATION) return null;
  const jours = Math.round((fin - debut) / JOUR_MS);
  const abo = fini(abonnement) != null && abonnement >= 0 ? abonnement : null;
  const total = cout / ecoules * jours + (abo || 0);
  const avant = fini(coutAvant) != null ? coutAvant + (abo || 0) : null;
  return { total, horsAbonnement: abo == null, ecart: avant != null && avant > 0 ? Math.round((total / avant - 1) * 100) : null };
}

/* ── C17 ─────────────────────────────────────────────────────────────────── */

/** Les seuils de couleur de la charge, en % : orange, puis rouge. */
const CHARGE_ORANGE = 50;
const CHARGE_ROUGE = 80;

/**
 * La puissance souscrite DÉCOUVERTE, en kVA, ou null. Un capteur en kVA, ou en VA, qui ne MESURE pas (rangé en
 * diagnostic ou en configuration, ou sans `state_class`) : une souscription est un réglage du compteur, pas une mesure.
 * Plusieurs valeurs différentes : aucune n'est choisie. `ids` : les capteurs vivants ; `meta(id)` : l'index.
 */
export function souscriptionDecouverte(states, ids, meta = () => null) {
  const S = states || {};
  const vues = new Map();
  for (const id of ids || []) {
    if (String(id).indexOf('sensor.') !== 0) continue;
    const st = S[id];
    const a = (st && st.attributes) || {};
    const u = String(a.unit_of_measurement || '');
    if (u !== 'kVA' && u !== 'VA') continue;
    const m = meta(id) || {};
    if (m.hidden || m.disabled) continue;
    if (!(m.category === 'diagnostic' || m.category === 'config' || !a.state_class)) continue;
    const n = parseFloat(st.state);
    if (!Number.isFinite(n) || n <= 0) continue;
    const kva = u === 'VA' ? n / 1000 : n;
    vues.set(Math.round(kva * 100) / 100, id);
  }
  if (vues.size !== 1) return null;
  const [[kva, entite]] = [...vues];
  return { kva, entite };
}

/** La charge du disjoncteur : `{ pct, niveau }` — `niveau` : 'ok', 'orange', 'rouge' —, ou null sans souscription ni mesure. */
export function chargeDisjoncteur(watts, kva) {
  if (fini(watts) == null || fini(kva) == null || kva <= 0) return null;
  const pct = Math.max(0, Math.min(100, Math.round(watts / (kva * 1000) * 100)));
  return { pct, niveau: pct >= CHARGE_ROUGE ? 'rouge' : pct >= CHARGE_ORANGE ? 'orange' : 'ok' };
}

/* ── C18 ─────────────────────────────────────────────────────────────────── */

/** Sous cet écart (en part), les deux contrats coûtent « à peu près pareil ». */
const ECART_PAREIL = 0.02;
const MOIS_JOURS = 30.44;

/** Des plages creuses SAISIES — « 22:00-06:00, 12:00-14:00 » — en `[{ de, a }]` (minutes), triées ; [] si rien ne se lit. */
export function plagesSaisies(t) {
  if (typeof t !== 'string' || !t.trim()) return [];
  return plagesAnnoncees({ x: t.split(/[,;]+/).map(s => s.trim()).filter(Boolean) });
}

/** L'heure qui commence à `debut` est-elle creuse ? Son MILIEU tombe dans une plage, qui peut passer minuit. */
function heureCreuse(debut, plages) {
  const d = new Date(debut + HEURE_MS / 2);
  const min = d.getHours() * 60 + d.getMinutes();
  return (plages || []).some(p => (p.a > p.de ? min >= p.de && min < p.a : min >= p.de || min < p.a));
}

/**
 * La comparaison des deux contrats, sur des kWh comptés heure par heure (`[{ debut, kwh }]`).
 *
 * Rend `{ jours, kwh, creux, part, an, base, hchp, ecart, pareil }` : les jours couverts, les kWh de l'année (ramenés à
 * un an quand l'historique est plus court), ceux qui tombent en heures creuses, leur part, puis le coût de l'année dans
 * chaque contrat — null quand un prix manque. L'abonnement compte `mois` = jours ÷ 30,44 fois ; si l'un des deux manque,
 * aucun n'est compté (`horsAbonnement`) : on ne compare pas une moitié de facture à une facture entière.
 */
export function comparerContrats({ heures = [], plages = [], base = null, hc = null, hp = null, aboBase = null, aboHcHp = null } = {}) {
  const lues = (heures || []).filter(h => h && Number.isFinite(h.debut) && fini(h.kwh) != null && h.kwh >= 0);
  if (!lues.length) return null;
  let kwh = 0, creux = 0, premier = Infinity, dernier = -Infinity;
  for (const h of lues) {
    kwh += h.kwh;
    if (heureCreuse(h.debut, plages)) creux += h.kwh;
    premier = Math.min(premier, h.debut);
    dernier = Math.max(dernier, h.debut);
  }
  const jours = Math.max(1 / 24, (dernier - premier + HEURE_MS) / JOUR_MS);
  const an = jours < 365 ? 365 / jours : 1;
  const kAn = kwh * an, cAn = creux * an;
  const abos = fini(aboBase) != null && fini(aboHcHp) != null;
  const mois = 365 / MOIS_JOURS;
  const coutBase = fini(base) != null ? kAn * base + (abos ? aboBase * mois : 0) : null;
  const coutHcHp = fini(hc) != null && fini(hp) != null ? cAn * hc + (kAn - cAn) * hp + (abos ? aboHcHp * mois : 0) : null;
  const ecart = coutBase != null && coutHcHp != null && coutBase > 0 ? (coutHcHp - coutBase) / coutBase : null;
  return {
    jours: Math.round(jours), kwh: kAn, creux: cAn, part: kwh > 0 ? creux / kwh : null, ramene: an > 1,
    base: coutBase, hchp: coutHcHp, ecart, pareil: ecart != null && Math.abs(ecart) < ECART_PAREIL, horsAbonnement: !abos,
  };
}

/* ── M6 ──────────────────────────────────────────────────────────────────── */

/** Ce qu'il faut avoir attendu avant de juger l'avance ou le retard : en deçà, le matin parle trop tôt. */
const ATTENDU_MIN_KWH = 0.2;
/** L'énergie, en kWh, qu'une fenêtre de soleil doit prévoir pour valoir un conseil. */
const SOLEIL_MIN_KWH = 1;

/** Les heures prévues : `[{ debut, kwh }]`, triées, une par heure — la somme des entrées rattachées. */
export function heuresPrevision(reponse, entrees) {
  const m = new Map();
  if (!reponse || typeof reponse !== 'object' || !Array.isArray(entrees)) return [];
  for (const e of new Set(entrees)) {
    const heures = reponse[e] && reponse[e].wh_hours;
    if (!heures || typeof heures !== 'object') continue;
    for (const [instant, wh] of Object.entries(heures)) {
      const t = Date.parse(instant), v = Number(wh);
      if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
      const h = Math.floor(t / HEURE_MS) * HEURE_MS;
      m.set(h, (m.get(h) || 0) + v / 1000);
    }
  }
  return [...m].sort((a, b) => a[0] - b[0]).map(([debut, kwh]) => ({ debut, kwh }));
}

/**
 * Prévu contre produit, aujourd'hui : `{ reste, statut }`. `reste` : ce que la prévision attend encore d'ici minuit
 * (l'heure en cours au prorata) ; `statut` : 'ligne' (de 85 à 110 %), 'avance' (au-delà), 'retard' (en deçà), ou null
 * tant que la prévision n'attendait pas encore `ATTENDU_MIN_KWH`. Rien la nuit : quand plus rien n'est prévu, null.
 */
export function prevuContreProduit(heures, produit, maintenant = Date.now()) {
  const m = new Date(maintenant);
  const minuit = new Date(m.getFullYear(), m.getMonth(), m.getDate()).getTime();
  const demain = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 1).getTime();
  let attendu = 0, reste = 0;
  for (const h of heures || []) {
    if (h.debut < minuit || h.debut >= demain) continue;
    const fait = Math.max(0, Math.min(1, (maintenant - h.debut) / HEURE_MS));
    attendu += h.kwh * fait;
    reste += h.kwh * (1 - fait);
  }
  if (!(reste > 0.05)) return null;
  let statut = null;
  if (attendu >= ATTENDU_MIN_KWH && fini(produit) != null) {
    const r = produit / attendu;
    statut = r > 1.1 ? 'avance' : r < 0.85 ? 'retard' : 'ligne';
  }
  return { reste, statut };
}

/**
 * La meilleure fenêtre de `n` heures pleines de soleil : `{ debut, fin, kwh, demain }`, ou null.
 *
 * Elle commence à l'heure en cours si moins d'un quart en est passé, sinon à la suivante — et cherche aujourd'hui, puis
 * demain s'il n'y a plus rien. La somme glissante la plus haute l'emporte ; sous `SOLEIL_MIN_KWH`, pas de conseil.
 */
export function fenetreSoleil(heures, n = 2, maintenant = Date.now()) {
  const pas = Math.max(1, Math.min(6, Math.round(n) || 2));
  const parHeure = new Map((heures || []).map(h => [h.debut, h.kwh]));
  const ici = Math.floor(maintenant / HEURE_MS) * HEURE_MS;
  const depart = maintenant - ici < HEURE_MS / 4 ? ici : ici + HEURE_MS;
  const m = new Date(maintenant);
  const demain = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 1).getTime();
  const apres = new Date(m.getFullYear(), m.getMonth(), m.getDate() + 2).getTime();
  const chercher = (de, a) => {
    let mieux = null;
    for (let t = de; t + pas * HEURE_MS <= a; t += HEURE_MS) {
      let s = 0;
      for (let i = 0; i < pas; i++) s += parHeure.get(t + i * HEURE_MS) || 0;
      if (!mieux || s > mieux.kwh + 1e-9) mieux = { debut: t, fin: t + pas * HEURE_MS, kwh: s };
    }
    return mieux && mieux.kwh >= SOLEIL_MIN_KWH ? mieux : null;
  };
  const auj = chercher(depart, demain);
  if (auj) return { ...auj, demain: false };
  const lendemain = chercher(Math.max(depart, demain), apres);
  return lendemain ? { ...lendemain, demain: true } : null;
}

/** Le nombre d'heures d'un cycle : la médiane des durées connues, arrondie, de 1 à 4 ; deux sans cycle connu. */
export function heuresDeCycle(cycles) {
  const d = (cycles || []).map(c => (Date.parse(c && c.fin) - Date.parse(c && c.debut)) / HEURE_MS).filter(x => x > 0).sort((a, b) => a - b);
  if (!d.length) return 2;
  return Math.max(1, Math.min(4, Math.ceil(d[Math.floor(d.length / 2)])));
}

/* ── M7 ──────────────────────────────────────────────────────────────────── */

/** Jours de production avant que l'amortissement se dise. */
const JOURS_AMORTISSEMENT = 90;

/**
 * L'amortissement des panneaux : `{ part, annee, gainAn, autoconso }`, ou null.
 *
 * `mois` : `[{ prod, export }]` en kWh, du plus ancien au plus récent (le mois en cours en dernier) ; `jours` : depuis la
 * première production lue. Le gain d'un mois : l'autoconsommé (production moins revente) au prix d'achat, plus la revente
 * au prix de rachat. Le gain annuel vient des douze derniers mois, ramenés à un an s'il y en a moins. Rien sans coût,
 * avant `JOURS_AMORTISSEMENT` jours, ni quand l'année ne rapporte rien.
 */
export function amortissement({ mois = [], jours = 0, cout = null, prixAchat = null, prixVente = null, maintenant = Date.now() } = {}) {
  if (fini(cout) == null || cout <= 0 || fini(prixAchat) == null || !(jours >= JOURS_AMORTISSEMENT)) return null;
  const vente = fini(prixVente) != null ? prixVente : 0;
  const gainDe = (x) => {
    const p = fini(x && x.prod), e = fini(x && x.export) != null ? Math.max(0, x.export) : 0;
    if (p == null) return null;
    return Math.max(0, p - e) * prixAchat + e * vente;
  };
  const gains = (mois || []).map(gainDe);
  const total = gains.reduce((s, g) => s + (g || 0), 0);
  const derniers = gains.slice(-12).filter(g => g != null);
  const joursAn = Math.min(365, jours);
  const gainAn = derniers.reduce((s, g) => s + g, 0) * (joursAn < 365 ? 365 / joursAn : 1);
  if (!(gainAn > 0)) return null;
  const prodAn = (mois || []).slice(-12).reduce((s, x) => s + (fini(x && x.prod) || 0), 0);
  const exportAn = (mois || []).slice(-12).reduce((s, x) => s + Math.max(0, fini(x && x.export) || 0), 0);
  const reste = Math.max(0, cout - total);
  return {
    part: Math.min(1, total / cout),
    annee: reste > 0 ? new Date(maintenant + reste / gainAn * 365.25 * JOUR_MS).getFullYear() : null,
    gainAn,
    autoconso: prodAn > 0 ? Math.max(0, Math.min(1, (prodAn - exportAn) / prodAn)) : null,
  };
}
