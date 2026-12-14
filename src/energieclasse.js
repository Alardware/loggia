/* ── Qui consomme le plus (lot D, ADR 0406, C15) et ses fondations ─────────────
 *
 * Trois fondations, pures, que la carte « Qui consomme le plus » et la ligne
 * d'une pièce partagent :
 *
 *   F1. LES APPAREILS DU TABLEAU ÉNERGIE, avec leur appareil AMONT
 *       (`included_in_stat`) : un sous-compteur qui mesure déjà le lave-linge ne
 *       le compte pas deux fois. Un amont inconnu, ou une boucle (A dans B dans
 *       A), rend l'appareil à la racine : on coupe, on ne devine pas.
 *   F2. LE TOTAL DE LA MAISON, à la façon du tableau Énergie de Home Assistant :
 *       ce qui entre (réseau, panneaux, batterie qui se vide) moins ce qui sort
 *       (revente, batterie qui se charge), heure par heure, jamais sous zéro.
 *   F3. LA PÉRIODE D'AVANT « AU MÊME POINT » : aujourd'hui contre hier jusqu'à la
 *       même heure, la semaine contre la semaine d'avant au même jour, le mois
 *       contre le mois d'avant coupé à sa fin, l'année contre l'an passé.
 *
 * Rien n'est lu ici : des identifiants, des préférences et des statistiques
 * entrent, des nombres sortent. `null` veut dire « rien de lisible », jamais 0.
 * Aucun nom d'entité ne se reconnaît : seules les préférences du tableau Énergie
 * et les prises que la découverte reconnaît déjà comptent.
 */

/** Seuil sous lequel « Autres, non mesuré » se tait : un reste d'arrondi n'est pas une consommation. */
const RESTE_MIN_KWH = 0.005;
/** Écart, en part, au-delà duquel une consommation « monte » ou « baisse » ; en deçà, elle est stable. */
const SEUIL_TENDANCE = 0.05;

const texte = (v) => (typeof v === 'string' && v.trim() ? v : null);
const fini = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** F1. Les appareils du tableau Énergie : `[{ id, nom, puissance, parent }]`, sans doublon, boucles coupées. */
export function appareilsTableau(prefs) {
  const brut = prefs && Array.isArray(prefs.device_consumption) ? prefs.device_consumption : [];
  const vus = new Map();
  for (const d of brut) {
    const id = d && texte(d.stat_consumption);
    if (!id || vus.has(id)) continue;
    vus.set(id, { id, nom: texte(d.name) ? d.name.trim() : null, puissance: texte(d.stat_rate), parent: texte(d.included_in_stat), prise: null });
  }
  for (const a of vus.values()) if (a.parent && (a.parent === a.id || !vus.has(a.parent))) a.parent = null;
  // Une boucle se coupe sur le premier appareil qui la referme : il repasse à la racine.
  for (const a of vus.values()) {
    const chemin = new Set([a.id]);
    for (let p = a.parent; p; p = vus.get(p).parent) {
      if (chemin.has(p)) { a.parent = null; break; }
      chemin.add(p);
    }
  }
  return [...vus.values()];
}

/**
 * Les prises qui comptent leur énergie, ajoutées aux appareils du tableau (C15, point 2). `prises` :
 * `[{ prise, energie, nom, puissance }]`. Une prise dont le compteur est déjà au tableau n'est pas ajoutée une seconde
 * fois : l'appareil du tableau apprend seulement quelle prise ouvrir.
 */
export function ajouterPrises(appareils, prises) {
  const out = (appareils || []).map(a => ({ ...a }));
  const parId = new Map(out.map(a => [a.id, a]));
  for (const p of prises || []) {
    const id = p && texte(p.energie);
    if (!id) continue;
    const deja = parId.get(id);
    if (deja) { if (!deja.prise) deja.prise = texte(p.prise); if (!deja.nom) deja.nom = texte(p.nom); continue; }
    const neuf = { id, nom: texte(p.nom), puissance: texte(p.puissance), parent: null, prise: texte(p.prise) };
    out.push(neuf);
    parId.set(id, neuf);
  }
  return out;
}

/**
 * F2. Les compteurs qui font le total de la maison, lus dans les préférences : `{ plus, moins, reseau }`. Le réseau
 * (ancien format `flow_from` / `flow_to`, et récent, une source par connexion), les panneaux, la batterie — énergies
 * seulement. `reseau` : le tableau déclare un compteur d'achat ; sans lui, le total n'est pas celui de la maison.
 */
export function sourcesMaison(prefs) {
  const plus = new Set(), moins = new Set();
  let reseau = false;
  const liste = (x) => (Array.isArray(x) ? x : []);
  for (const s of liste(prefs && prefs.energy_sources)) {
    if (!s || typeof s !== 'object') continue;
    if (s.type === 'grid') {
      for (const f of [s, ...liste(s.flow_from)]) if (texte(f && f.stat_energy_from)) { plus.add(f.stat_energy_from); reseau = true; }
      for (const f of [s, ...liste(s.flow_to)]) if (texte(f && f.stat_energy_to)) moins.add(f.stat_energy_to);
    } else if (s.type === 'solar') {
      if (texte(s.stat_energy_from)) plus.add(s.stat_energy_from);
    } else if (s.type === 'battery') {
      if (texte(s.stat_energy_from)) plus.add(s.stat_energy_from);
      if (texte(s.stat_energy_to)) moins.add(s.stat_energy_to);
    }
  }
  return { plus: [...plus].sort(), moins: [...moins].sort(), reseau };
}

/** L'instant de début d'une ligne de statistique : un nombre (ms), ou une date ISO. */
function debutLigne(x) {
  if (!x) return NaN;
  return typeof x.start === 'number' ? x.start : Date.parse(x.start);
}

/** Les kWh d'un compteur, heure par heure (ou jour par jour) : `Map(début → kWh)`, d'après le `change` des statistiques. */
export function parTranche(lignes, facteur = 1) {
  const m = new Map();
  for (const x of Array.isArray(lignes) ? lignes : []) {
    const t = debutLigne(x), v = fini(x && x.change);
    if (!Number.isFinite(t) || v == null) continue;
    m.set(t, (m.get(t) || 0) + v * facteur);
  }
  return m;
}

/** La somme d'une `Map(début → kWh)` ; `null` quand elle est vide. */
export function sommeTranches(m) {
  if (!m || !m.size) return null;
  let s = 0;
  for (const v of m.values()) s += v;
  return s;
}

/** F2. Le total de la maison, tranche par tranche : Σ `plus` − Σ `moins`, jamais sous zéro ; une tranche sans entrée lue n'existe pas. */
export function totalParTranche(plus, moins) {
  const out = new Map();
  for (const m of plus || []) for (const [t, v] of m) out.set(t, (out.get(t) || 0) + v);
  for (const m of moins || []) for (const [t, v] of m) if (out.has(t)) out.set(t, out.get(t) - v);
  for (const [t, v] of out) out.set(t, Math.max(0, v));
  return out;
}

/**
 * F3. Les bornes d'une période et de celle d'avant, AU MÊME POINT : `{ debut, fin, debutAvant, finAvant, pas }`, en ms.
 * La fin est maintenant ; celle d'avant tombe au même temps écoulé depuis son début, sans dépasser sa propre fin (un
 * 31 mars se compare au 28 février entier). Le pas : l'heure, sauf l'année, lue au jour.
 */
export function bornesMemePoint(periode, maintenant = Date.now()) {
  const m = new Date(maintenant);
  let debut, debutAvant, finPeriodeAvant, pas = 'hour';
  if (periode === 'semaine') {
    const decal = (m.getDay() + 6) % 7;
    debut = new Date(m.getFullYear(), m.getMonth(), m.getDate() - decal);
    debutAvant = new Date(debut.getFullYear(), debut.getMonth(), debut.getDate() - 7);
    finPeriodeAvant = debut;
  } else if (periode === 'mois') {
    debut = new Date(m.getFullYear(), m.getMonth(), 1);
    debutAvant = new Date(m.getFullYear(), m.getMonth() - 1, 1);
    finPeriodeAvant = debut;
  } else if (periode === 'annee') {
    debut = new Date(m.getFullYear(), 0, 1);
    debutAvant = new Date(m.getFullYear() - 1, 0, 1);
    finPeriodeAvant = debut;
    pas = 'day';
  } else {
    debut = new Date(m.getFullYear(), m.getMonth(), m.getDate());
    debutAvant = new Date(m.getFullYear(), m.getMonth(), m.getDate() - 1);
    finPeriodeAvant = debut;
  }
  const ecoule = maintenant - debut.getTime();
  return {
    debut: debut.getTime(), fin: maintenant, pas,
    debutAvant: debutAvant.getTime(), finAvant: Math.min(finPeriodeAvant.getTime(), debutAvant.getTime() + ecoule),
  };
}

/** Ce que fait une consommation par rapport à la période d'avant : 'hausse', 'baisse', 'stable', 'nouveau' — ou null. */
export function tendance(v, avant) {
  if (fini(v) == null) return null;
  if (fini(avant) == null || avant <= 0) return v > 0 ? 'nouveau' : null;
  const e = (v - avant) / avant;
  if (Math.abs(e) <= SEUIL_TENDANCE) return 'stable';
  return e > 0 ? 'hausse' : 'baisse';
}

/**
 * C15. Le classement : `{ lignes, autres, total }`.
 *
 * `appareils` : F1 (avec les prises) ; `kwh`, `avant`, `cout` : `{ id: nombre | null }` ; `total` et `coutTotal` : la
 * maison (F2), ou null. Les RACINES seules se classent, de la plus gourmande à la plus sobre ; un appareil sous un autre
 * se range sous lui, et son parent dit « Reste de… » ce que ses enfants ne mesurent pas. « Autres, non mesuré » est le
 * total moins les racines, jamais négatif, absent sous `RESTE_MIN_KWH`. Un appareil sans statistique ne se montre pas.
 */
export function classement({ appareils = [], kwh = {}, avant = {}, cout = {}, total = null, coutTotal = null } = {}) {
  const lus = (appareils || []).filter(a => a && fini(kwh[a.id]) != null);
  const ids = new Set(lus.map(a => a.id));
  const ligne = (a) => ({ id: a.id, nom: a.nom, prise: a.prise || null, kwh: kwh[a.id], cout: fini(cout[a.id]), avant: fini(avant[a.id]), tendance: tendance(kwh[a.id], avant[a.id]) });
  // Un parent sans statistique ne retient pas ses enfants : ils remontent à la racine.
  const parentDe = (a) => (a.parent && ids.has(a.parent) ? a.parent : null);
  const racines = lus.filter(a => !parentDe(a));
  const sommeRacines = racines.reduce((s, a) => s + Math.max(0, kwh[a.id]), 0);
  const tot = fini(total) != null ? Math.max(total, sommeRacines) : null;
  const base = tot != null ? tot : sommeRacines;
  const part = (v) => (base > 0 ? Math.max(0, v) / base : null);
  const construire = (a) => {
    const l = ligne(a);
    l.part = part(l.kwh);
    const enfants = lus.filter(x => parentDe(x) === a.id).map(construire).sort((x, y) => y.kwh - x.kwh);
    l.enfants = enfants;
    if (enfants.length) {
      const reste = l.kwh - enfants.reduce((s, e) => s + Math.max(0, e.kwh), 0);
      const resteCout = l.cout != null && enfants.every(e => e.cout != null) ? l.cout - enfants.reduce((s, e) => s + e.cout, 0) : null;
      l.reste = reste >= RESTE_MIN_KWH ? { kwh: reste, cout: resteCout != null ? Math.max(0, resteCout) : null } : null;
    } else l.reste = null;
    return l;
  };
  // À égalité, l'identifiant départage : l'ordre ne bouge pas d'une lecture à l'autre.
  const lignes = racines.map(construire).sort((x, y) => y.kwh - x.kwh || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  let autres = null;
  if (tot != null) {
    const k = tot - sommeRacines;
    if (k >= RESTE_MIN_KWH) {
      const cR = racines.every(a => fini(cout[a.id]) != null) ? racines.reduce((s, a) => s + cout[a.id], 0) : null;
      autres = { kwh: k, part: part(k), cout: fini(coutTotal) != null && cR != null ? Math.max(0, coutTotal - cR) : null };
    }
  }
  return { lignes, autres, total: base > 0 ? base : null };
}
