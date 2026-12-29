/* ── La consommation de la maison, et non son achat (24/12, audit des utilisateurs, U16 ; ADR 0418) ──
 *
 * Un matin : « 13,1 kWh consommés », 13,1 achetés au réseau, et 0,2 produits par les panneaux. Le chiffre du jour était
 * celui du compteur d'ACHAT. Le bilan juste est celui du tableau Énergie de Home Assistant :
 *
 *     consommation = achat + production − revente, + décharge − charge de la batterie
 *
 * Il ne se dit que si CHAQUE pièce connue de la maison se lit : une pièce muette, ou connue par sa seule puissance, et
 * c'est l'achat qu'on affiche, sous le nom d'achat (`achatSeul`). Jamais une « consommation » qui oublierait une pièce.
 *
 * Et seulement sur un compteur qui est SÛREMENT un achat : une connexion du tableau Énergie, les heures creuses et
 * pleines, le total du réseau. Un compteur désigné à la main que le tableau ne connaît pas mesure peut-être déjà toute
 * la maison : on n'y ajoute rien, sauf s'il vaut, à 2 % près, ce que l'UN des jeux de compteurs d'achat a compté. L'un
 * d'eux suffit : le compteur du tableau et les heures creuses et pleines de la fiche peuvent s'écarter de quelques pour
 * cent dans la journée (10 et 10,4 kWh, par exemple), et c'est aux siens que le capteur désigné ressemble.
 *
 * Le COÛT n'est pas concerné : il reste celui de l'achat. Pur : ni React ni Home Assistant. `null` = « rien de lisible ».
 */
import { idsDe, fini } from './energieparts.js';

/**
 * Les compteurs du tableau Énergie, pièce par pièce : `{ achat, vente, prod, decharge, charge }`, sans doublon. Le réseau
 * (ancien format `flow_from` / `flow_to`, et récent, une source par connexion), les panneaux, la batterie — énergies
 * seulement. Le bilan et `sourcesMaison` (energieclasse.js) lisent les mêmes.
 */
export function fluxMaison(prefs) {
  const flux = { achat: new Set(), vente: new Set(), prod: new Set(), decharge: new Set(), charge: new Set() };
  const liste = (x) => (Array.isArray(x) ? x : []);
  const poser = (cle, id) => { if (typeof id === 'string' && id.trim()) flux[cle].add(id); };
  for (const s of liste(prefs && prefs.energy_sources)) {
    if (!s || typeof s !== 'object') continue;
    if (s.type === 'grid') {
      for (const f of [s, ...liste(s.flow_from)]) poser('achat', f && f.stat_energy_from);
      for (const f of [s, ...liste(s.flow_to)]) poser('vente', f && f.stat_energy_to);
    } else if (s.type === 'solar') {
      poser('prod', s.stat_energy_from);
    } else if (s.type === 'battery') {
      poser('decharge', s.stat_energy_from);
      poser('charge', s.stat_energy_to);
    }
  }
  return Object.fromEntries(Object.entries(flux).map(([cle, ids]) => [cle, [...ids]]));
}

/* Les compteurs de consommation du réseau, dans l'ordre de préférence.
 *
 * `consoJourParts` : les compteurs d'un contrat à plusieurs tarifs, quand le
 * tableau de bord Énergie en déclare plus d'un (resolve.js). Aucun ne vaut pour
 * le tout — on les additionne, sinon on ne lirait que la moitié de la facture.
 */
export function compteursConso(EN) {
  /* DEUX COMPTEURS NOMMES D'ABORD. Depuis que la fiche et le tableau de bord
   * se marient (07/10), les deux arrivent ensemble : `consoJourParts` porte
   * les connexions du tableau, qui n'ont pas de nom, et `consoJourHc` /
   * `consoJourHp` les compteurs que la fiche designe. En prenant les parts
   * d'abord, l'historique perdait ses libelles et reunissait tout sous
   * « Reseau » — alors que la maison sait dire lequel est lequel. */
  if (EN.consoJourHc && EN.consoJourHp) return [EN.consoJourHc, EN.consoJourHp];
  if (Array.isArray(EN.consoJourParts) && EN.consoJourParts.length) return EN.consoJourParts.filter(Boolean);
  return [EN.consoJour || EN.consoReseauToday].filter(Boolean);
}

/** Deux totaux qui disent la même chose : à 2 % près, et 0,05 kWh pour un début de journée. */
const proches = (a, b) => a != null && b != null && Math.abs(a - b) <= Math.max(0.05, 0.02 * Math.max(a, b));

/** La somme de ce que `lire` rend, ou `null` dès qu'UN compteur se tait (ou qu'il n'y en a aucun). */
function sommeStricte(ids, lire) {
  let s = null;
  for (const id of ids) {
    const v = fini(lire(id));
    if (v == null) return null;
    s = (s || 0) + v;
  }
  return s;
}

/**
 * Les pièces du bilan d'une maison, d'après sa fiche (`EN`, `enHaids`) et les préférences du tableau Énergie :
 * `achat` (les compteurs lus), `surs` (ceux qui sont sûrement un achat), `temoins` (les jeux de compteurs, chacun un achat
 * entier, qui permettent de reconnaître un compteur désigné à la main), `prod`, `vente`, `decharge`, `charge`, et `sansCompteur` : une pièce est connue (des
 * panneaux, une batterie, une revente) sans compteur d'énergie. `ids` : tout ce qu'il faut demander.
 */
export function piecesMaison(EN, prefs) {
  const E = EN || {};
  const flux = fluxMaison(prefs);
  const achat = compteursConso(E);
  const nommes = [E.consoJourHc, E.consoJourHp, E.consoHcToday, E.consoHpToday, E.consoReseauToday].filter(Boolean);
  const prod = idsDe(E, 'prodJour'), vente = idsDe(E, 'injectionJour');
  const a = (...cles) => cles.some(c => idsDe(E, c).length > 0);
  const batterie = a('batNow', 'batRate', 'batSoc', 'batChargeNow', 'batDechargeNow');
  const temoins = [[E.consoJourHc, E.consoJourHp], [E.consoHcToday, E.consoHpToday], [E.consoReseauToday], flux.achat]
    .filter(jeu => jeu.length > 0 && jeu.every(Boolean));
  return {
    achat, surs: [...flux.achat, ...nommes], temoins, prod, vente, decharge: flux.decharge, charge: flux.charge,
    sansCompteur: (!prod.length && a('solarNow', 'solarOutput')) || (!vente.length && a('surplusNow', 'injectionNow'))
      || (batterie && !(flux.decharge.length && flux.charge.length)),
    ids: [...new Set([...achat, ...temoins.flat(), ...prod, ...vente, ...flux.decharge, ...flux.charge])],
  };
}

/** `achat` (kWh) est-il sûrement un achat ? Ses compteurs le disent, ou il vaut ce qu'un jeu de témoins a compté. */
const estAchat = (achat, ids, pieces, lire) => ids.every(id => pieces.surs.includes(id)) || pieces.temoins.some(jeu => proches(achat, sommeStricte(jeu, lire)));

/**
 * Le total de la maison : `{ kwh, achatSeul, complet }`. `achat` : les kWh du compteur, déjà choisis (`consoJourKwh`, bilan.js) ;
 * `lire(id)` : les kWh d'un compteur, ou null ; `source` : le compteur désigné qui a donné `achat`, null quand il vient des
 * heures creuses et pleines, du total du réseau ou des connexions du tableau. `achatSeul` : une pièce manque, `kwh` n'est
 * que l'achat et l'étiquette doit le dire. `complet` : `kwh` est le bilan. Ni l'un ni l'autre : un compteur qu'on ne
 * connaît pas, rendu tel quel.
 */
export function bilanMaison(achat, pieces, lire, source = null) {
  if (fini(achat) == null) return { kwh: null, achatSeul: false, complet: false };
  if (!estAchat(achat, source ? [source] : [], pieces, lire)) return { kwh: achat, achatSeul: false, complet: false };
  const [prod, vente, decharge, charge] = [pieces.prod, pieces.vente, pieces.decharge, pieces.charge].map(l => (l.length ? sommeStricte(l, lire) : 0));
  if (pieces.sansCompteur || [prod, vente, decharge, charge].includes(null)) return { kwh: achat, achatSeul: true, complet: false };
  return { kwh: Math.max(0, achat + prod - vente + decharge - charge), achatSeul: false, complet: true };
}

/** L'autosuffisance d'une maison À BATTERIE, en % : la part de sa consommation qui n'est pas achetée. Ce que la batterie
 * garde n'est pas consommé, ce qu'elle rend l'est ; sans batterie, `autosuffisance` (bilan.js) donne le même chiffre. */
export function partNonAchetee(conso, achat) {
  if (fini(conso) == null || fini(achat) == null || !(conso > 0)) return null;
  return Math.round(Math.max(0, Math.min(1, 1 - achat / conso)) * 100);
}

/**
 * La même règle sur une PÉRIODE (l'historique, la feuille d'un jour, le calendrier, les bilans) : `series` =
 * `{ id: [kWh par case, ou null] }` (stats.js). Rend `{ valeurs, achats, total, achat, achatSeul, sur, complete }` — les
 * kWh de chaque case (null où aucun achat ne se lit), ceux du seul achat, leurs totaux, et `complete(i)` : chaque pièce
 * s'est lue dans CETTE case. Une pièce est lue quand elle a au moins une ligne dans la période ; une case muette au milieu
 * compte zéro (un onduleur qui dort la nuit). null quand aucun achat ne se lit.
 */
export function seriesMaison(series, pieces) {
  const S = series || {};
  const lue = (id) => Array.isArray(S[id]) && S[id].some(v => fini(v) != null);
  const totalDe = (id) => (lue(id) ? S[id].reduce((s, v) => s + (fini(v) || 0), 0) : null);
  const ids = pieces.achat.filter(lue);
  if (!ids.length) return null;
  const n = Math.max(...ids.map(id => S[id].length));
  const achats = Array.from({ length: n }, (_, i) => ids.reduce((s, id) => (fini(S[id][i]) != null ? (s || 0) + S[id][i] : s), null));
  const achat = achats.reduce((s, v) => s + (v || 0), 0);
  const sur = estAchat(achat, ids, pieces, totalDe);
  const plus = [...pieces.prod, ...pieces.decharge], moins = [...pieces.vente, ...pieces.charge];
  const autres = [...plus, ...moins];
  const achatSeul = sur && (pieces.sansCompteur || !autres.every(lue));
  const complete = (i) => !pieces.sansCompteur && autres.every(id => lue(id) && fini(S[id][i]) != null);
  if (!sur || achatSeul) return { valeurs: achats, achats, total: achat, achat, achatSeul, sur, complete };
  const de = (liste, i) => liste.reduce((s, id) => s + (fini(S[id][i]) || 0), 0);
  const bruts = achats.map((v, i) => (v == null ? null : v + de(plus, i) - de(moins, i)));
  // Le total s'écrête à la fin : deux compteurs qui se relèvent à une minute d'écart se rattrapent d'une case à l'autre.
  return { valeurs: bruts.map(v => (v == null ? null : Math.max(0, v))), achats, total: Math.max(0, bruts.reduce((s, v) => s + (v || 0), 0)), achat, achatSeul, sur, complete };
}

/**
 * Le total d'un mois ou d'une année quand la fiche a son propre capteur : il garde la priorité (une maison qui tient ses
 * compteurs sait mieux que nous ce qu'elle veut montrer) — sauf s'il ne compte que l'achat, à 2 % près : le bilan, alors.
 */
export function capteurOuBilan(capteur, bilan) {
  if (fini(capteur) == null) return bilan ? { kwh: bilan.total, achatSeul: bilan.achatSeul } : { kwh: null, achatSeul: false };
  if (!bilan || !bilan.sur || !proches(capteur, bilan.achat)) return { kwh: capteur, achatSeul: false };
  return bilan.achatSeul ? { kwh: capteur, achatSeul: true } : { kwh: bilan.total, achatSeul: false };
}
