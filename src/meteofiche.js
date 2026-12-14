/* ── Ce que la fiche météo seule calcule (sa maquette « Cartes météo », cadre 1b, 20/10) ──
 *
 * La semaine en barres, les six tuiles, les risques, et les mots du vent, des
 * nuages et de l'UV. Chargé avec la fiche, jamais au démarrage : le widget du
 * rail n'en a pas besoin (meteo.js porte sa part). Pur, testé à sec
 * (tests/meteo_fiche.test.mjs). Rien ne s'invente : sans prévision, pas de
 * semaine ; sans attribut, pas de tuile. */
import { tr, trSens } from './i18n.js';
import { nombre } from './format.js';
import { versKmh } from './unites.js';
import { degres, modeMeteo, soleilMeteo, memeJourQue, lectureDate, nombreOuNull, heureRonde, jourCourt, mmArrondi, aVenir, pleut, PERIME_PLUIE } from './meteo.js';

const neige = (p) => /snow/.test(String(p.condition || ''));

/* La semaine : sept jours au plus, à partir d'aujourd'hui, chacun une barre
 * entre son minimum et son maximum sur l'ÉCHELLE DE LA SEMAINE (le plus froid
 * des minimums, le plus chaud des maximums). Aujourd'hui porte le repère de la
 * température du moment. La probabilité de pluie s'écrit dès 20 %. */
export function semaineMeteo(jours, temperature, maintenant, soleil = null) {
  const J = (jours || []).map(p => ({ p, t: lectureDate(p) })).filter(x => !isNaN(x.t) && (memeJourQue(x.t, maintenant) || x.t > maintenant)).sort((a, b) => a.t - b.t).slice(0, 7);
  if (J.length < 2) return [];
  const maxs = J.map(x => nombreOuNull(x.p.temperature)).filter(v => v != null);
  const mins = J.map(x => nombreOuNull(x.p.templow)).filter(v => v != null);
  const bas = Math.min(...mins, ...maxs), haut = Math.max(...maxs, ...mins);
  const etendue = haut - bas || 1;
  const pc = (v) => Math.max(0, Math.min(1, (v - bas) / etendue));
  const temp = nombreOuNull(temperature);
  return J.map((x, i) => {
    const mx = nombreOuNull(x.p.temperature), mn = nombreOuNull(x.p.templow);
    const proba = nombreOuNull(x.p.precipitation_probability);
    const auj = i === 0 && memeJourQue(x.t, maintenant);
    return {
      cle: x.p.datetime, libelle: auj ? tr('Auj.') : jourCourt(x.t), mode: modeMeteo(x.p.condition, false),
      min: degres(mn), max: degres(mx), pluie: proba != null && proba >= 20 ? Math.round(proba) + ' %' : null,
      gauche: mn != null && mx != null ? pc(mn) : null, largeur: mn != null && mx != null ? pc(mx) - pc(mn) : null,
      maintenant: auj && temp != null ? pc(temp) : null,
    };
  });
}

export const motVent = (k) => (k < 6 ? tr('très léger') : k < 20 ? tr('léger') : k < 39 ? tr('modéré') : k < 50 ? tr('assez fort') : k < 62 ? tr('fort') : tr('très fort'));
export const motNuages = (c) => (c <= 10 ? tr('Ciel clair') : c < 40 ? tr('Peu nuageux') : c < 70 ? tr('Nuageux') : tr('Couvert'));
/* L'échelle UV de l'OMS : faible 0-2, modéré 3-5, élevé 6-7, très élevé 8-10, extrême 11+. */
export const zoneUV = (uv) => (uv <= 2 ? 0 : uv <= 5 ? 1 : uv <= 7 ? 2 : uv <= 10 ? 3 : 4);
const MOTS_UV = () => [tr('Faible'), tr('Modéré'), tr('Élevé'), tr('Très élevé'), tr('Extrême')];
const DIRECTIONS = () => [tr('Du nord'), tr('Du nord-est'), tr('De l’est'), tr('Du sud-est'), tr('Du sud'), tr('Du sud-ouest'), tr('De l’ouest'), tr('Du nord-ouest')];

/* L'UV du jour (chantier G4, A2 ; ADR 0303) : le plus fort `uv_index` des heures qui restent aujourd'hui dans la prévision
 * horaire — l'heure en cours comprise —, et les heures où il faut se protéger : dès la zone « Modéré » de la tuile, l'indice 3,
 * le seuil où l'OMS demande une protection (« Global Solar UV Index : A Practical Guide », OMS, 2002). L'indice se juge ARRONDI,
 * comme il s'écrit (relecture G4, point 1) : 2,3 est « Max 2 », sans protection. Seule la PREMIÈRE plage continue s'annonce
 * (point 2) : de sa première heure à la fin de la dernière heure qui la suit sans trou. `{ max, de, a, deja }` — `de` et `a` en
 * millisecondes ; `deja` quand l'heure en cours y est. null sans UV dans la prévision, ou avec un maximum nul (la nuit). */
export function uvDuJour(heures, maintenant = Date.now()) {
  const uv = (heures || []).map(p => ({ t: lectureDate(p), v: nombreOuNull(p && p.uv_index) }))
    .filter(x => !isNaN(x.t) && x.v != null && memeJourQue(x.t, maintenant) && x.t + 3600000 > maintenant).sort((a, b) => a.t - b.t);
  if (!uv.length) return null;
  const max = Math.round(Math.max(...uv.map(x => x.v)));
  if (max < 1) return null;
  const forte = (x) => zoneUV(Math.round(x.v)) >= 1;
  const k = uv.findIndex(forte);
  if (k < 0) return { max, de: null, a: null, deja: false };
  let fin = k;
  while (fin + 1 < uv.length && forte(uv[fin + 1]) && uv[fin + 1].t === uv[fin].t + 3600000) fin++;
  return { max, de: uv[k].t, a: uv[fin].t + 3600000, deja: uv[k].t <= maintenant };
}

/* La ligne de l'UV du jour : « Max 6 · protection de 12 h à 16 h », « Max 6 · protection jusqu'à 16 h », « Max 2 ». */
function ligneUV(j) {
  if (!j) return null;
  const protection = j.de == null ? null : j.deja ? tr('protection jusqu’à {b}', { b: heureRonde(j.a) }) : tr('protection de {a} à {b}', { a: heureRonde(j.de), b: heureRonde(j.a) });
  return [tr('Max {n}', { n: j.max }), protection].filter(Boolean).join(' · ');
}

/* ── Le vent fort et la pression (lot E, ADR 0407, C14) ──────────────────────────────────────────────────────────────────────
 *
 * Le vent est « fort » à 50 km/h, le cran « fort » de `motVent`, quelle que soit l'unité de l'entité (31 mph, 14 m/s, 27 nœuds).
 * La pression se compare en hPa : chaque unité de Home Assistant s'y ramène par son facteur. Sa tendance est l'écart entre la
 * valeur d'il y a trois heures et celle du moment : un hectopascal ou plus, elle monte ou baisse ; moins, elle est stable. Une
 * unité inconnue ne se compare pas : la valeur seule. */
export const VENT_FORT_KMH = 50;
const VERS_HPA = { hpa: 1, mbar: 1, pa: 0.01, kpa: 10, cbar: 10, bar: 1000, inhg: 33.8639, mmhg: 1.33322, psi: 68.9476 };
/** Une pression ramenée en hPa depuis l'unité de l'entité ; null pour une unité inconnue ou une valeur qui n'est pas un nombre. */
export function versHpa(v, unite = 'hPa') {
  const n = nombreOuNull(v), f = VERS_HPA[String(unite || 'hPa').toLowerCase()];
  return n == null || f == null ? null : n * f;
}
/** La tendance de la pression : 'hausse', 'baisse', 'stable' — ou null sans les deux valeurs dans une unité connue. */
export function tendancePression(avant, maintenant, unite = 'hPa') {
  const a = versHpa(avant, unite), b = versHpa(maintenant, unite);
  if (a == null || b == null) return null;
  const d = Math.round((b - a) * 10) / 10;
  return d >= 1 ? 'hausse' : d <= -1 ? 'baisse' : 'stable';
}
const decimalesPression = (u) => (/inhg|psi/i.test(u) ? 2 : /hpa|mbar|mmhg/i.test(u) ? 0 : 1);
const MOTS_PRESSION = () => ({ hausse: tr('En hausse sur 3 h'), baisse: tr('En baisse sur 3 h'), stable: tr('Stable sur 3 h') });
// La flèche de la tuile : vers le haut, vers le bas, à plat.
const FLECHES_PRESSION = { hausse: 0, baisse: 180, stable: 90 };
/** La pression d'il y a trois heures dans la réponse de `history/period` pour l'entité météo (attributs compris) : celle du premier
 *  état qui en publie une — Home Assistant donne en tête l'état au début de la période. null sans historique. */
export function premierePression(reponse) {
  const liste = Array.isArray(reponse) && Array.isArray(reponse[0]) ? reponse[0] : [];
  const p = liste.find(x => x && x.attributes && nombreOuNull(x.attributes.pressure) != null);
  return p ? nombreOuNull(p.attributes.pressure) : null;
}

/* ── La pluie de l'heure en détail (lot E, ADR 0407, C13) ────────────────────────────────────────────────────────────────────
 *
 * `pluieDansLheure` (meteo.js) dit quand la pluie commence et combien de temps elle dure ; la fiche dit en plus SA FORCE et SA
 * FORME. Chaque tranche du capteur de Météo-France garde son libellé, lu en un niveau : 0 sec, 1 faible, 2 modérée, 3 forte, et
 * null quand la tranche ne dit rien (« données indisponibles ») — un trou n'est jamais du sec. Les douze segments de 5 minutes
 * partent de `forecast_time_ref` : une tranche de 5 minutes en couvre un ; une tranche de 10 minutes (35, 45, 55 : le milieu de
 * sa tranche ; 30, 40, 50 : son début) en couvre deux. Le mot d'intensité est le niveau le plus fort de l'averse qui commence ou
 * qui court — un segment sans donnée ne la termine pas. Une prévision de plus de 20 minutes est périmée (Météo-France la refait
 * toutes les 5 minutes) : la fiche le dit, sans segments. */
const NIVEAUX_PLUIE = [
  [/indisponible|unavailable|inconnu|unknown|no data|keine daten|sin datos|non disponibil|geen gegevens|brak danych/, null],
  [/\bsec\b|temps sec|\bdry\b|trocken|\bseco\b|secco|droog|bez opad|sucho/, 0],
  [/fort|heavy|intense|violent|strong|stark|heftig|fuerte|zware|silny|ulewa/, 3],
  [/mod[eé]r|moderate|m[aä]ss?ig|m[aä]ßig|matig|umiark/, 2],
  [/faible|light|bruine|drizzle|leicht|d[eé]bil|ligera|debole|lieve|lichte|s[lł]ab|m[zż]awk|niesel|llovizna|pioviggin|motregen/, 1],
  [/pluie|rain|averse|shower|regen|lluvia|pioggia|deszcz|opad|bui/, 1],
];
/** Le niveau d'une tranche : 0 sec, 1 faible, 2 modérée, 3 forte ; null quand elle ne dit rien. Les codes 1 à 4 de Météo-France
 *  valent sec à forte, 0 ne dit rien. */
export function niveauPluie(desc) {
  const t = String(desc == null ? '' : desc).trim().toLowerCase();
  if (!t) return null;
  if (/^\d+$/.test(t)) { const c = Number(t); return c >= 1 && c <= 4 ? c - 1 : null; }
  const x = NIVEAUX_PLUIE.find(([re]) => re.test(t));
  return x ? x[1] : null;
}
// Les minutes que couvre une tranche, de sa clé : 5 minutes avant la demi-heure, 10 au-delà (centrée sur 35, 45, 55).
const etendue = (m) => (m < 30 ? [m, m + 5] : m % 10 === 5 ? [m - 5, m + 5] : [m, m + 10]);
/**
 * La pluie de l'heure, segment par segment : `{ perimee, ref, segments, ici, intensite }` — les douze niveaux (null : sans
 * donnée), le segment de l'instant, le niveau le plus fort de l'averse à venir ou en cours (null sans averse) ; `{ perimee: true,
 * ref }` pour une prévision trop vieille ; null sans capteur lisible.
 */
export function pluieDeLheure(st, maintenant = Date.now()) {
  const a = (st && st.attributes) || {};
  const ref = Date.parse(a.forecast_time_ref || '');
  const f = a['1_hour_forecast'];
  if (isNaN(ref) || !f || typeof f !== 'object') return null;
  if (maintenant > ref + PERIME_PLUIE) return { perimee: true, ref };
  const tranches = Object.keys(f).map(k => ({ m: parseInt(k, 10), n: niveauPluie(f[k]) })).filter(x => Number.isFinite(x.m) && x.m >= 0 && x.m < 60);
  const segments = Array.from({ length: 12 }, (_, j) => {
    const milieu = 5 * j + 2.5;
    const x = tranches.find(t => { const [de, a2] = etendue(t.m); return milieu >= de && milieu < a2; });
    return x ? x.n : null;
  });
  const ici = Math.max(0, Math.min(11, Math.floor((maintenant - ref) / 300000)));
  let i = ici, intensite = null;
  while (i < 12 && !(segments[i] >= 1)) i++;
  for (; i < 12 && segments[i] !== 0; i++) if (segments[i] != null) intensite = Math.max(intensite || 0, segments[i]);
  return { perimee: false, ref, segments, ici, intensite };
}
/** Le mot d'une intensité : « faible », « modérée », « forte » ; null sinon. */
export const motIntensite = (n) => ({ 1: trSens('faible · pluie'), 2: trSens('modérée · pluie'), 3: trSens('forte · pluie') }[n] || null);

/* Les six tuiles de la popup — vent, humidité, UV, nuages, pluie du jour,
 * soleil — chacune seulement si l'entité la donne. La flèche du vent pointe
 * là où il va (bearing + 180). La pluie du jour dit ses heures quand la
 * prévision horaire les connaît ; l'UV, son maximum du jour (A2).
 * À leur suite (chantier G4, A1 et A6), la qualité de l'air du dehors et les
 * pollens, lus à part (`airDuDehors`, `pollensDuDehors`, airdehors.js) :
 * seulement quand leur échelle est connue. Des informations — le chiffre, le
 * mot de son rang, le lendemain, une barre des rangs aux jetons du thème —,
 * jamais une alerte : ni ton, ni lavis. */
export function tuilesMeteo({ attributs = {}, jours = null, heures = null, maintenant = Date.now(), soleil = null, air = null, pollens = null, pression = null } = {}) {
  const a = attributs || {};
  const out = [];
  const vent = nombreOuNull(a.wind_speed);
  if (vent != null) {
    const dir = nombreOuNull(a.wind_bearing);
    const k = Math.round(vent);
    const mots = dir != null ? DIRECTIONS()[Math.round(dir / 45) % 8] + ' · ' + motVent(k) : motVent(k);
    /* Les rafales (lot E, ADR 0407, C14) : seulement si l'entité les publie (`wind_gust_speed`), dans son unité. Le vent est
     * « fort » à 50 km/h, jugé sur la rafale quand elle existe, sinon sur le vent moyen — l'unité ramenée au km/h. */
    const u = a.wind_speed_unit || 'km/h';
    const rafale = nombreOuNull(a.wind_gust_speed);
    const fort = versKmh(rafale != null ? rafale : vent, u) >= VENT_FORT_KMH;
    out.push({ cle: 'vent', titre: tr('Vent'), valeur: k + ' ' + u, sous: mots, fleche: dir != null ? (dir + 180) % 360 : null,
      ...(rafale != null ? { ligne: tr('Rafales {n}', { n: Math.round(rafale) + ' ' + u }) } : {}), ...(fort ? { fort: true } : {}) });
  }
  const hum = nombreOuNull(a.humidity);
  if (hum != null) out.push({ cle: 'humidite', titre: tr('Humidité'), valeur: Math.round(hum) + ' %', sous: null });
  /* La pression (C14) : seulement si l'entité la publie (`pressure`), dans son unité (`pressure_unit`) ; sa tendance sur trois
   * heures (`pression` : 'hausse', 'baisse', 'stable'), lue par la fiche dans l'historique — sans elle, la valeur seule. */
  const pres = nombreOuNull(a.pressure);
  if (pres != null) {
    const up = a.pressure_unit || 'hPa';
    out.push({ cle: 'pression', titre: tr('Pression'), valeur: nombre(pres, decimalesPression(up)) + ' ' + up,
      sous: pression ? MOTS_PRESSION()[pression] : null, fleche: pression ? FLECHES_PRESSION[pression] : null });
  }
  const uv = nombreOuNull(a.uv_index);
  if (uv != null) {
    const z = zoneUV(uv);
    const ligne = ligneUV(uvDuJour(heures, maintenant));
    out.push({ cle: 'uv', titre: tr('UV'), valeur: String(Math.round(uv * 10) / 10), sous: MOTS_UV()[z], ...(ligne ? { ligne } : {}), uv: { zone: z, position: Math.min(1, (uv + 0.5) / 13) } });
  }
  const nuages = nombreOuNull(a.cloud_coverage);
  if (nuages != null) out.push({ cle: 'nuages', titre: tr('Nuages'), valeur: Math.round(nuages) + ' %', sous: motNuages(nuages) });
  const auj = (jours || []).find(p => { const t = lectureDate(p); return !isNaN(t) && memeJourQue(t, maintenant); });
  const cumul = auj ? nombreOuNull(auj.precipitation) : null;
  if (cumul != null) {
    const hp = aVenir(heures, maintenant).filter(x => memeJourQue(x.t, maintenant) && pleut(x.p));
    const sous = !hp.length ? (cumul > 0 ? tr('Dans la journée') : tr('Aucune prévue')) : tr('Surtout de {a} à {b}', { a: heureRonde(hp[0].t), b: heureRonde(hp[hp.length - 1].t + 3600000) });
    out.push({ cle: 'pluie', titre: tr('Pluie aujourd’hui'), valeur: mmArrondi(cumul) + ' ' + (a.precipitation_unit || 'mm'), sous });
  }
  const s = soleilMeteo(maintenant, soleil);
  if (s) out.push({ cle: 'soleil', titre: tr('Soleil'), valeur: s.heure, sous: s.jour ? tr('Coucher · lever à {h}', { h: s.autre }) : tr('Lever · coucher à {h}', { h: s.autre }) });
  if (air && air.rang) {
    out.push({ cle: 'air', titre: tr("Qualité de l'air"), valeur: air.valeur, sous: air.valeur === air.rang.t ? null : air.rang.t,
      ligne: air.demain ? tr('Demain : {mot}', { mot: air.demain.t }) : null, rangs: { i: air.rang.i, couleurs: air.rang.couleurs } });
  }
  if (pollens && pollens.rang) {
    out.push({ cle: 'pollens', titre: tr('Pollens'), valeur: pollens.rang.t, sous: (pollens.plantes || []).join(', ') || null, ligne: null, rangs: { i: pollens.rang.i, couleurs: pollens.rang.couleurs } });
  }
  return out;
}

/* Les risques sur les prochaines heures : la plus forte probabilité de pluie
 * et de neige, et le gel — la part des heures à 0° ou moins.
 * Lot 5 du 31/10 (D14, W2 ; ADR 0309) : une case sans valeur connue NE S'AFFICHE PAS. La prévision horaire de Météo-France n'a
 * aucune probabilité : pluie et neige s'y taisaient en « 0 % ». `capteurs` — `{ pluie, neige, gel }`, les états des capteurs
 * de Météo-France de la même ville (`capteursMeteo`, meteo.js) — passe AVANT la déduction ; un capteur muet ne vaut rien, et la
 * déduction reprend. La neige déduite n'existe que là où la pluie l'est : sans probabilité, on ne sait rien de l'une ni de l'autre. */
export function risquesMeteo(heures, maintenant = Date.now(), capteurs = null) {
  const H = aVenir(heures, maintenant).slice(0, 12);
  const probas = H.map(x => nombreOuNull(x.p.precipitation_probability)).filter(v => v != null);
  const temps = H.map(x => nombreOuNull(x.p.temperature)).filter(v => v != null);
  const borne = (v) => Math.max(0, Math.min(100, Math.round(v)));
  const max = (l) => (l.length ? borne(Math.max(...l)) : 0);
  const lu = (k) => { const v = capteurs ? nombreOuNull(capteurs[k]) : null; return v == null ? null : borne(v); };
  const deduite = (garder) => (probas.length ? max(H.filter(x => garder(neige(x.p))).map(x => nombreOuNull(x.p.precipitation_probability)).filter(v => v != null)) : null);
  const valeurs = [
    ['pluie', tr('Pluie'), lu('pluie') != null ? lu('pluie') : deduite(n => !n)],
    ['neige', tr('Neige'), lu('neige') != null ? lu('neige') : deduite(n => n)],
    ['gel', tr('Gel'), lu('gel') != null ? lu('gel') : temps.length ? Math.round(100 * temps.filter(v => 0 >= v).length / temps.length) : null],
  ];
  return valeurs.filter(([, , valeur]) => valeur != null).map(([cle, titre, valeur]) => ({ cle, titre, valeur }));
}

