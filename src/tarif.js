/* ── Le tarif de l'électricité ──────────────────────────────────────────────
 *
 * Home Assistant ne publie nulle part « les heures creuses sont de 2 h à 7 h
 * et de 13 h à 16 h » : les intégrations de compteur donnent un capteur
 * BINAIRE, vrai quand on y est. Les créneaux se retrouvent donc dans son
 * HISTORIQUE — c'est la seule source honnête, et elle a l'avantage de dire ce
 * qui s'est vraiment passé plutôt que ce qu'un contrat promettait.
 *
 * Tout est pur ici : la vue apporte les états, ce module en fait des plages et
 * choisit le prix du moment.
 */

/** Vrai quand un état de Home Assistant veut dire « en cours ». */
const actif = (s) => s === 'on' || s === 'true' || s === true;

/** Lisible ? Un `unknown`/`unavailable` ne dit ni oui ni non. */
const lisible = (s) => s != null && s !== 'unknown' && s !== 'unavailable';

/**
 * Les plages où un capteur binaire était vrai, entre deux instants.
 *
 * `etats` est ce que rend `history/period` : une suite de changements, le
 * premier portant l'état au début de la fenêtre. Une plage ouverte à la fin de
 * la fenêtre se ferme SUR la fenêtre, pas sur l'instant du dernier changement —
 * sinon la dernière barre s'arrêterait net au milieu de la journée.
 *
 * Les trous (`unavailable`) coupent la plage : on ne comble pas un silence.
 */
export function plagesVraies(etats, debut, fin) {
  const liste = (Array.isArray(etats) ? etats : [])
    .map(e => ({
      t: new Date((e && (e.last_changed || e.last_updated)) || 0).getTime(),
      s: e && e.state,
    }))
    .filter(e => isFinite(e.t) && e.t > 0)
    .sort((a, b) => a.t - b.t);
  const plages = [];
  let ouvert = null;
  for (const e of liste) {
    if (e.t >= fin) break;
    const t = Math.max(debut, e.t);
    if (lisible(e.s) && actif(e.s)) {
      if (ouvert == null) ouvert = t;
    } else if (ouvert != null) {
      if (t > ouvert) plages.push({ debut: ouvert, fin: t });
      ouvert = null;
    }
  }
  if (ouvert != null && fin > ouvert) plages.push({ debut: ouvert, fin });
  return plages;
}

/**
 * Les plages ramenées en pourcentages de la fenêtre : ce que la barre dessine.
 *
 * Une plage très courte garde quand même un filet visible — sinon un créneau
 * de quelques minutes disparaîtrait de la barre alors qu'il a bien eu lieu.
 */
export function barreTarif(plages, debut, fin) {
  const duree = fin - debut;
  if (!(duree > 0)) return [];
  return (plages || [])
    .map(p => ({
      gauche: Math.max(0, Math.min(100, ((p.debut - debut) / duree) * 100)),
      largeur: Math.max(0.4, Math.min(100, ((p.fin - p.debut) / duree) * 100)),
    }))
    .filter(p => p.gauche < 100);
}

/**
 * La barre de la journée, bout à bout (24/12, audit des utilisateurs, U18 ; ADR 0418) : `[{ hc, avenir, debut, fin, gauche,
 * largeur }]`. Le texte annonçait « Heures creuses à partir de 13:00 » et la barre ne montrait rien à 13 h : elle ne
 * connaissait que le passé.
 *
 * `vues` : les plages que le capteur a VUES, jusqu'à maintenant. `prevues` : celles que le tarif annonce ou que Loggia a
 * apprises (`plagesAutour`) — null quand rien ne les dit, ou que le capteur les contredit : la barre s'arrête alors à
 * maintenant, l'avenir ne s'invente pas. Aucune heure creuse de la journée : pas de barre.
 */
export function journeeTarif({ vues = [], prevues = null, debut, fin, maintenant } = {}) {
  if (!(fin > debut)) return [];
  const ici = Math.max(debut, Math.min(fin, maintenant));
  const coupees = (liste, de, a) => (liste || []).map(p => ({ debut: Math.max(de, p.debut), fin: Math.min(a, p.fin) })).filter(p => p.fin > p.debut);
  const segments = [];
  const poser = (creuses, de, a, avenir) => {
    let t = de;
    for (const p of [...creuses, { debut: a, fin: a }]) {
      if (p.debut > t) segments.push({ hc: false, avenir, debut: t, fin: p.debut });
      if (p.fin > p.debut) segments.push({ hc: true, avenir, debut: p.debut, fin: p.fin });
      t = Math.max(t, p.fin);
    }
  };
  const passees = coupees(vues, debut, ici), futures = coupees(prevues, ici, fin);
  if (!passees.length && !futures.length) return [];
  poser(passees, debut, ici, false);
  if (prevues) poser(futures, ici, fin, true);
  return segments.map(s => ({ ...s, ...barreTarif([s], debut, fin)[0] }));
}

/** Les heures creuses d'une journée dessinée, plage par plage : une plage coupée par « maintenant » n'en fait qu'une. */
export function creusesDuJour(segments) {
  const out = [];
  for (const s of segments || []) {
    if (!s.hc) continue;
    const der = out[out.length - 1];
    if (der && der.fin === s.debut) der.fin = s.fin; else out.push({ debut: s.debut, fin: s.fin });
  }
  return out;
}

/**
 * Le prix du moment, et lequel des deux il est.
 *
 * `hc` et `hp` sont des nombres ou `null`. `enHc` vient du capteur binaire ;
 * `null` quand l'installation n'en a pas — on ne devine pas l'heure creuse à
 * partir de l'horloge, les contrats n'ont pas tous les mêmes créneaux.
 *
 * Sans capteur binaire mais avec UN seul prix, ce prix est le prix : un contrat
 * à tarif unique n'a pas de créneau à connaître.
 */
export function prixDuMoment({ hc = null, hp = null, enHc = null } = {}) {
  const n = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const a = n(hc), b = n(hp);
  if (a == null && b == null) return { valeur: null, enHc: null, unique: false };
  if (a == null || b == null) return { valeur: a != null ? a : b, enHc: null, unique: true };
  if (enHc == null) return { valeur: null, enHc: null, unique: false };
  return { valeur: enHc ? a : b, enHc: !!enHc, unique: false };
}

/**
 * LE PRIX EN COURS QUAND LE CONTRAT EN A PLUS DE DEUX — Tempo et assimilés.
 *
 * Tempo a six tarifs : bleu, blanc, rouge, chacun en heures creuses et en
 * heures pleines. Le code prenait le moins cher pour « creuses » et le plus
 * cher pour « pleines » — juste à deux tarifs, où c'est la définition même du
 * tarif réduit, FAUX à six : il annonçait le bleu creuses ou le rouge pleines,
 * jamais les quatre autres.
 *
 * On ne devine pas la couleur du jour, et on ne lit pas les noms des entités.
 * On observe : parmi les compteurs déclarés, UN SEUL TOURNE — celui du tarif
 * en cours. Les autres sont figés depuis des heures ou des jours. Le plus
 * récemment bougé donne donc le prix du moment, et cela vaut pour n'importe
 * quel contrat à N tarifs, nommé ou non, connu de Loggia ou pas.
 *
 * `connexions` : `[{ prix, instant, lisible }]`, une par connexion déclarée —
 * le prix du kWh, l'instant du dernier mouvement de son compteur (en
 * millisecondes), et si ce compteur se lit. Un compteur muet ne vote pas : son
 * `last_changed` dirait l'instant où il est devenu muet, pas une consommation.
 */
export function prixEnCours(connexions) {
  const vivantes = (connexions || []).filter(c => c && c.lisible
    && typeof c.prix === 'number' && isFinite(c.prix)
    && typeof c.instant === 'number' && isFinite(c.instant));
  if (!vivantes.length) return null;
  let tete = vivantes[0];
  for (const c of vivantes) if (c.instant > tete.instant) tete = c;
  return tete.prix;
}

/**
 * Le prochain changement de tarif, d'après les plages du jour.
 *
 * Rend `{ versHc, instant }`, ou `null` quand rien ne permet de le dire : la
 * dernière plage de la journée ne renseigne pas sur demain, et promettre une
 * heure de bascule qu'on ne connaît pas serait pire que se taire.
 */
export function prochainTarif(plages, maintenant, enHc = null) {
  if (!Array.isArray(plages) || !plages.length || enHc == null) return null;
  if (enHc) {
    const ici = plages.find(p => maintenant >= p.debut && maintenant < p.fin);
    return ici ? { versHc: false, instant: ici.fin } : null;
  }
  const suivante = plages.find(p => p.debut > maintenant);
  return suivante ? { versHc: true, instant: suivante.debut } : null;
}

/** Où chercher un autre jour, jusqu'à un mois avant ou après : le même jour de la semaine d'abord (bien des contrats changent le week-end), puis le plus proche. */
const JOURS_SEMBLABLES = [7, 14, 21, 28, ...Array.from({ length: 31 }, (_, i) => i + 1).filter(n => n % 7)].flatMap(n => [-n, n]);
/** Le même instant `n` jours plus tard, à l'heure de la maison (un changement d'heure compris). */
const jourPlus = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
/**
 * Le prix d'une heure sans compteur qui bouge, lu un autre jour (29/12, ADR 0441) : de 10 h à 17 h au soleil, les creuses de 13 h
 * à 16 h se payaient au prix plein de 9 h. `repere` : l'heure connue la plus proche avant elle. Un jour ressemble à celui-ci quand
 * cette heure-là y avait le MÊME tarif : un samedi tout en creuses ne se lit pas sur un vendredi, ni un jour Tempo sur un autre d'une
 * autre couleur. Aucun jour ne le dit : `null`. Des tranches d'un jour entier n'ont pas d'heure à comparer : `null` aussi.
 */
function commeUnAutreJour(heures, debut, repere) {
  if (new Date(debut).getHours() === new Date(repere).getHours()) return null;
  const tarif = heures.get(repere).tarif;
  for (const n of JOURS_SEMBLABLES) {
    const la = heures.get(jourPlus(debut, n)), avant = heures.get(jourPlus(repere, n));
    if (la && avant && avant.tarif === tarif) return la.prix;
  }
  return null;
}

/* ── Le prix de chaque heure (chantier Prises, P7) ────────────────────────────
 *
 * « Les euros se comptent heure par heure » (son choix du 13/10) : les kWh
 * d'une heure se paient au prix du tarif qui TOURNAIT cette heure-là — celui
 * dont le compteur a avancé : la règle de l'ADR 0173, heure par heure.
 *
 * `connexions` : `[{ prix, heures }]` — le prix du kWh d'un tarif, et ce que
 * son compteur a compté à chaque heure (`{ [début de l'heure, en ms]: kWh }`,
 * les statistiques horaires de Home Assistant).
 *  - aucun prix : `null` — on n'affiche pas d'euros ;
 *  - un seul prix (ou des prix égaux) : ce prix, à toute heure ;
 *  - plusieurs : à chaque heure, celui des compteurs qui ont avancé, au
 *    prorata de ce qu'ils ont compté ; une heure où aucun n'a bougé — le
 *    soleil ou la batterie a tout couvert — prend le prix de la même heure un
 *    autre jour qui ressemble à celui-ci (`commeUnAutreJour`), sinon celui de
 *    l'heure d'avant (avant la première, de la suivante). Aucun compteur n'a
 *    bougé de toute la période : `null`, on ne devine pas.
 * Rend `prix(debutDeLHeure)`, ou `null`. */
export function prixParHeure(connexions) {
  const tarifs = (Array.isArray(connexions) ? connexions : []).filter(c => c && typeof c.prix === 'number' && isFinite(c.prix));
  if (!tarifs.length) return null;
  if (new Set(tarifs.map(c => c.prix)).size === 1) return () => tarifs[0].prix;
  const parHeure = new Map();
  for (const c of tarifs) {
    for (const [h, k] of Object.entries(c.heures || {})) {
      const kwh = Number(k);
      if (!(kwh > 0)) continue;
      const e = parHeure.get(Number(h)) || { kwh: 0, euros: 0, plus: 0, tarif: null };
      e.kwh += kwh;
      e.euros += kwh * c.prix;
      e.prix = e.euros / e.kwh;
      // Le tarif de l'heure : celui qui a le plus compté — une heure de bascule en a deux.
      if (kwh > e.plus) { e.plus = kwh; e.tarif = c.prix; }
      parHeure.set(Number(h), e);
    }
  }
  const connues = [...parHeure.keys()].sort((a, b) => a - b);
  if (!connues.length) return null;
  const trouves = new Map();
  return (debut) => {
    if (parHeure.has(debut)) return parHeure.get(debut).prix;
    if (!trouves.has(debut)) {
      let repere = connues[0];
      for (const h of connues) { if (h > debut) break; repere = h; }
      const ailleurs = commeUnAutreJour(parHeure, debut, repere);
      trouves.set(debut, ailleurs != null ? ailleurs : parHeure.get(repere).prix);
    }
    return trouves.get(debut);
  };
}

/** Ce que coûtent des kWh comptés heure par heure (`[{ debut, kwh }]`), au prix de chaque heure ; `null` sans prix. */
export function coutHoraire(kwhParHeure, connexions) {
  const prix = prixParHeure(connexions);
  if (!prix) return null;
  return (Array.isArray(kwhParHeure) ? kwhParHeure : []).reduce((s, x) => (x && Number(x.kwh) > 0 ? s + Number(x.kwh) * prix(Number(x.debut)) : s), 0);
}

/* ── Le prix qui VARIE, et sa prévision (chantier G3, D4 et E5 ; ADR 0302) ────
 *
 * Un prix spot ou horaire (une bourse de l'électricité, un fournisseur à tarif
 * dynamique) n'est pas un « tarif unique » : c'est le prix du moment. Quand
 * l'entité qui le publie porte aussi sa PRÉVISION en attribut, la carte dit où
 * se trouve le creux.
 *
 * La prévision se reconnaît à sa FORME, jamais au nom de l'intégration : une
 * liste d'objets qui portent chacun un INSTANT (une date avec l'heure) et un
 * NOMBRE. Le début est le plus tôt des instants de l'objet, la fin le plus tard
 * — sinon le début du suivant. Le prix est le nombre dont le nom dit un prix
 * (`per_kwh`, `price`, `value`, `total`…) — ou le seul nombre de l'objet. Les
 * listes de plusieurs attributs (aujourd'hui, demain) se fondent en une.
 *
 * Ce que ces règles ne lisent pas : les intégrations qui ne publient leur
 * prévision que par une ACTION à elles (Nord Pool officielle, Tibber). Leur
 * prix reste « du moment », sans fenêtre.
 */
const INSTANT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const CLES_PRIX = ['per_kwh', 'price', 'value', 'total'];
const NOM_PRIX = /price|prix|preis|prezzo|precio|cena|prijs|per_kwh|tarif|cost/i;

/** Un instant lu dans une valeur d'attribut (millisecondes), ou null : une date SANS heure n'en est pas un. */
function instantDe(v) {
  if (typeof v !== 'string' || !INSTANT.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** Le nom du champ prix d'un objet de prévision, ou null. */
function champPrix(o) {
  const nombres = Object.keys(o).filter(k => typeof o[k] === 'number' && Number.isFinite(o[k]));
  for (const k of CLES_PRIX) if (nombres.indexOf(k) >= 0) return k;
  const nommes = nombres.filter(k => NOM_PRIX.test(k) && !/spot/i.test(k)).sort();
  if (nommes.length) return nommes[0];
  return nombres.length === 1 ? nombres[0] : null;
}

/** Un point de prévision `{ debut, fin, prix }` (fin `null` si l'objet ne la dit pas), ou null. */
function pointDe(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const instants = Object.keys(o).map(k => instantDe(o[k])).filter(t => t != null);
  const cle = champPrix(o);
  if (!instants.length || !cle) return null;
  const debut = Math.min(...instants), fin = Math.max(...instants);
  return { debut, fin: fin > debut ? fin : null, prix: o[cle] };
}

/**
 * La prévision d'un prix, lue dans les attributs de son entité :
 * `[{ debut, fin, prix }]`, triée, sans doublon. Vide quand rien n'a la forme
 * d'une prévision.
 */
export function lirePrevision(attributs) {
  if (!attributs || typeof attributs !== 'object') return [];
  const parDebut = new Map();
  for (const v of Object.values(attributs)) {
    if (!Array.isArray(v) || v.length < 2) continue;
    const pts = v.map(pointDe);
    if (pts.some(p => p == null)) continue;           // une liste où un objet n'a pas la forme n'en est pas une
    for (const p of pts) if (!parDebut.has(p.debut)) parDebut.set(p.debut, p);
  }
  const liste = [...parDebut.values()].sort((a, b) => a.debut - b.debut);
  // La fin manquante : le début du suivant ; pour le dernier, la durée de son voisin.
  return liste.map((p, i) => {
    if (p.fin != null) return p;
    const suivant = liste[i + 1];
    const precedent = liste[i - 1];
    const pas = suivant ? suivant.debut - p.debut : (precedent ? p.debut - (precedent.debut) : null);
    return pas > 0 ? { ...p, fin: p.debut + pas } : null;
  }).filter(Boolean);
}

/** Le prix varie-t-il ? Sa prévision en a plusieurs, ou sa journée en a connu plusieurs (`[{ state }]`, l'historique). */
export function prixVarie(points, historique) {
  if (new Set((points || []).map(p => p && p.prix).filter(v => typeof v === 'number' && Number.isFinite(v))).size > 1) return true;
  const vus = new Set((Array.isArray(historique) ? historique : [])
    .map(e => parseFloat(e && e.state)).filter(Number.isFinite));
  return vus.size > 1;
}

/**
 * La fenêtre CONTINUE la moins chère à venir, de `dureeMin` minutes (deux
 * heures par défaut) : `{ debut, fin, prix }` — le prix moyen, pondéré par la
 * durée de chaque tranche —, ou null.
 *
 * L'heure ENTAMÉE ne compte que pour ce qu'il en reste (audit du 12/11, B13 ;
 * ADR 0355). Comptée entière, une tranche bon marché presque finie emportait la
 * fenêtre : à 14 h 50, « 14 h – 16 h » passait devant « 16 h – 18 h » pour dix
 * minutes de prix bas suivies d'une heure chère. Une fenêtre part donc de
 * MAINTENANT, ou du début d'une tranche à venir, et dure `dureeMin` au juste :
 * sa dernière tranche est coupée où elle s'arrête. Ce qui est passé ne compte
 * pas. Un trou dans la prévision coupe la continuité ; moins de `dureeMin` de
 * prévision devant soi ne désigne rien. À égalité, la plus tôt. Des prix tous
 * égaux ne désignent rien : il n'y a pas de creux.
 */
export function fenetreMoinsChere(points, maintenant, dureeMin = 120) {
  const pts = (Array.isArray(points) ? points : [])
    .filter(p => p && Number.isFinite(p.debut) && Number.isFinite(p.fin) && p.fin > p.debut && typeof p.prix === 'number' && Number.isFinite(p.prix) && p.fin > maintenant)
    .sort((a, b) => a.debut - b.debut);
  if (pts.length < 2 || new Set(pts.map(p => p.prix)).size < 2) return null;
  const voulu = dureeMin * 60e3;
  const JEU = 60e3;
  let meilleur = null;
  for (let i = 0; i < pts.length; i++) {
    const depart = Math.max(pts[i].debut, maintenant);
    const terme = depart + voulu;
    let duree = 0, somme = 0, fin = depart;
    for (let j = i; j < pts.length && fin < terme; j++) {
      if (j > i && Math.abs(pts[j].debut - fin) > JEU) break;
      const de = Math.max(pts[j].debut, depart), a = Math.min(pts[j].fin, terme);
      duree += a - de; somme += pts[j].prix * (a - de); fin = a;
    }
    if (fin < terme || !(duree > 0)) continue;
    const moyen = somme / duree;
    if (!meilleur || moyen < meilleur.prix - 1e-12) meilleur = { debut: depart, fin: terme, prix: moyen };
  }
  return meilleur;
}

/* ── Les heures creuses À VENIR (07/11, usage étape 11) ───────────────────────
 *
 * `prochainTarif` ne disait jamais « Heures creuses à partir de… » : il
 * cherchait la prochaine plage dans l'historique du JOUR, qui s'arrête à
 * maintenant — l'avenir n'y est pas. Pour l'annoncer, deux sources, dans cet
 * ordre :
 *
 *  1. les plages ANNONCÉES : une intégration qui publie ses créneaux en
 *     attribut de son capteur (« 22:30 - 06:30 ») — lues par leur FORME, sans
 *     liste d'intégrations, comme la prévision d'un prix (`lirePrevision`) ;
 *  2. les plages APPRISES : celles d'hier, quand avant-hier a eu les mêmes à
 *     dix minutes près. Un contrat qui change le week-end ne se devine pas :
 *     sans accord des deux jours, on se tait.
 *
 * Et le capteur a le dernier mot : des plages qui disent « creuses » quand il
 * dit « pleines » (ou l'inverse) sont fausses, rien ne s'annonce.
 *
 * Une plage d'un jour s'écrit en minutes depuis minuit : `{ de, a }`. Celle qui
 * passe minuit s'annonce `a <= de` (22:30 → 06:30) ; apprise, elle est coupée
 * en deux à minuit, et les deux morceaux se refondent une fois posés sur le
 * calendrier (`plagesAutour`).
 */
const JOUR_MS = 86400000;
const HEURE = String.raw`(\d{1,2})\s*[:hH]\s*(\d{2})(?::\d{2})?`;
const PLAGE = new RegExp(String.raw`^\s*${HEURE}\s*[-–—]\s*${HEURE}\s*$`);
const SEULE = new RegExp(String.raw`^\s*${HEURE}\s*$`);
const BORNES = [['start', 'end'], ['debut', 'fin'], ['from', 'to']];

const minutes = (h, m) => { const n = Number(h) * 60 + Number(m); return Number(m) < 60 && n <= 1440 ? n : null; };
const plage = (de, a) => (de != null && a != null && de !== a ? { de, a: a === 0 ? 1440 : a } : null);
/** Minuit (heure locale) du jour de `ms`. */
const minuitDe = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** L'instant à `min` minutes de minuit, à l'heure locale — un jour de changement d'heure compris. */
const aMinute = (minuit, min) => { const d = new Date(minuit); d.setHours(0, min, 0, 0); return d.getTime(); };

function plageDeTexte(v) {
  const m = typeof v === 'string' ? PLAGE.exec(v) : null;
  return m ? plage(minutes(m[1], m[2]), minutes(m[3], m[4])) : null;
}

function plageDObjet(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  for (const [x, y] of BORNES) {
    const a = typeof o[x] === 'string' ? SEULE.exec(o[x]) : null, b = typeof o[y] === 'string' ? SEULE.exec(o[y]) : null;
    if (a && b) return plage(minutes(a[1], a[2]), minutes(b[1], b[2]));
  }
  return null;
}

/** Les plages qu'annoncent les attributs d'un capteur de créneau : `[{ de, a }]`, triées, sans doublon. */
export function plagesAnnoncees(attributs) {
  if (!attributs || typeof attributs !== 'object') return [];
  const vues = new Map();
  const prendre = (p) => { if (p) vues.set(p.de + '-' + p.a, p); };
  for (const v of Object.values(attributs)) {
    if (typeof v === 'string') prendre(plageDeTexte(v));
    else if (Array.isArray(v)) v.forEach(x => prendre(typeof x === 'string' ? plageDeTexte(x) : plageDObjet(x)));
    else prendre(plageDObjet(v));
  }
  return [...vues.values()].sort((x, y) => x.de - y.de);
}

/** Les plages d'un jour, en minutes, coupées à ses deux minuits. */
function plagesDuJour(plages, minuit) {
  const fin = minuitDe(minuit + JOUR_MS + 3 * 3600e3);
  const enMinutes = (ms) => (ms >= fin ? 1440 : new Date(ms).getHours() * 60 + new Date(ms).getMinutes());
  return plages.filter(p => p.fin > minuit && p.debut < fin)
    .map(p => ({ de: enMinutes(Math.max(p.debut, minuit)), a: enMinutes(Math.min(p.fin, fin)) }))
    .filter(p => p.a > p.de);
}

/**
 * Les plages APPRISES : celles d'hier, quand avant-hier a eu les mêmes à dix
 * minutes près. `etats` : l'historique du capteur depuis minuit d'avant-hier.
 */
export function plagesApprises(etats, maintenant) {
  const aujourdhui = minuitDe(maintenant);
  const hier = minuitDe(aujourdhui - 12 * 3600e3), avant = minuitDe(hier - 12 * 3600e3);
  const plages = plagesVraies(etats, avant, aujourdhui);
  const j1 = plagesDuJour(plages, hier), j2 = plagesDuJour(plages, avant);
  if (!j1.length || j1.length !== j2.length) return [];
  return j1.every((p, i) => Math.abs(p.de - j2[i].de) <= 10 && Math.abs(p.a - j2[i].a) <= 10) ? j1 : [];
}

/** Les plages d'un jour posées sur le calendrier, de la veille au lendemain : `[{ debut, fin }]`, celles qui se touchent fondues. */
export function plagesAutour(plages, maintenant) {
  const aujourdhui = minuitDe(maintenant);
  const posees = [];
  for (let d = -1; d <= 1; d++) {
    const minuit = minuitDe(aujourdhui + d * JOUR_MS + 3 * 3600e3);
    for (const p of plages || []) posees.push({ debut: aMinute(minuit, p.de), fin: aMinute(minuit, p.a > p.de ? p.a : 1440 + p.a) });
  }
  posees.sort((x, y) => x.debut - y.debut);
  const fondues = [];
  for (const p of posees) {
    const der = fondues[fondues.length - 1];
    if (der && p.debut <= der.fin + 60e3) der.fin = Math.max(der.fin, p.fin); else fondues.push({ ...p });
  }
  return fondues;
}

/**
 * Les heures creuses en cours ou à venir : `{ enHc, debut, fin }` — en cours,
 * la plage où l'on est ; sinon la prochaine. `null` quand rien ne le dit, ou
 * quand les plages contredisent le capteur (`enHc`).
 */
export function heuresCreusesAVenir({ annoncees = [], apprises = [], enHc = null, maintenant } = {}) {
  const jour = annoncees && annoncees.length ? annoncees : apprises || [];
  if (!jour.length || enHc == null || !Number.isFinite(maintenant)) return null;
  const plages = plagesAutour(jour, maintenant);
  const ici = plages.find(p => maintenant >= p.debut && maintenant < p.fin) || null;
  if (!!ici !== enHc) return null;
  if (ici) return { enHc: true, debut: ici.debut, fin: ici.fin };
  const suivante = plages.find(p => p.debut > maintenant);
  return suivante ? { enHc: false, debut: suivante.debut, fin: suivante.fin } : null;
}

/** La part (0 à 1) de l'intervalle `[debut, fin[` passée dans des plages `[{ debut, fin }]`. */
export function partDans(debut, fin, plages) {
  if (!(fin > debut)) return 0;
  let dans = 0;
  for (const p of plages || []) dans += Math.max(0, Math.min(fin, p.fin) - Math.max(debut, p.debut));
  return Math.min(1, dans / (fin - debut));
}
