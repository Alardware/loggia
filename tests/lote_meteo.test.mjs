// Lot E (ADR 0407) : la pluie de l'heure en détail (C13), les rafales et la pression (C14), la foudre (M19) — des règles pures,
// chacune avec son cas, et la démo qui les porte.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { pluieDansLheure, PERIME_PLUIE } = await import('../src/meteo.js');
const { niveauPluie, pluieDeLheure, motIntensite, versHpa, tendancePression, premierePression, tuilesMeteo, VENT_FORT_KMH } = await import('../src/meteofiche.js');
const { capteursFoudre, dernierImpact, foudreProche, texteFoudre, foudreRecente, FOUDRE_RECENTE } = await import('../src/foudre.js');
const { capteursMeteoFranceDemo, historiqueMeteoDemo, varianteMeteo, FOUDRE_DEMO } = await import('../src/demo.js');

const REF = Date.parse('2026-12-14T13:00:00Z');
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
const capteur = (tranches, ref = REF, debut = ref) => ({ state: iso(debut), attributes: { forecast_time_ref: iso(ref), '1_hour_forecast': tranches } });
const TRANCHES = (f) => Object.fromEntries([0, 5, 10, 15, 20, 25, 35, 45, 55].map(m => [m + ' min', f(m)]));

test('C13 — chaque tranche se lit en un niveau ; « données indisponibles » n’est jamais du sec', () => {
  assert.equal(niveauPluie('Temps sec'), 0);
  assert.equal(niveauPluie('Pluie faible'), 1);
  assert.equal(niveauPluie('Bruine'), 1);
  assert.equal(niveauPluie('Pluie modérée'), 2);
  assert.equal(niveauPluie('Pluie forte'), 3);
  assert.equal(niveauPluie('Pluie'), 1);
  assert.equal(niveauPluie('Heavy rain'), 3);
  assert.equal(niveauPluie('Données indisponibles'), null);
  assert.equal(niveauPluie(''), null);
  assert.equal(niveauPluie(null), null);
  // Les codes de Météo-France : 1 sec … 4 forte ; 0 ne dit rien.
  assert.deepEqual(['1', '2', '3', '4', '0'].map(niveauPluie), [0, 1, 2, 3, null]);
});

test('C13 — douze segments de 5 min : une tranche de 10 min en couvre deux, un trou reste un trou', () => {
  const p = pluieDeLheure(capteur(TRANCHES(m => (m === 20 ? 'Pluie faible' : m === 25 ? 'Pluie forte' : m === 35 ? 'Pluie modérée' : m === 45 ? 'Données indisponibles' : 'Temps sec'))), REF + 60000);
  assert.equal(p.perimee, false);
  assert.deepEqual(p.segments, [0, 0, 0, 0, 1, 3, 2, 2, null, null, 0, 0]);
  assert.equal(p.ici, 0);
  // L'averse qui vient : sa tranche la plus forte.
  assert.equal(p.intensite, 3);
  assert.equal(motIntensite(p.intensite), 'forte');
});

test('C13 — l’intensité est celle de l’averse en cours ou à venir, jamais d’une averse passée', () => {
  const c = capteur(TRANCHES(m => (m < 10 ? 'Pluie forte' : m >= 35 && m < 50 ? 'Pluie faible' : 'Temps sec')));
  assert.equal(pluieDeLheure(c, REF + 60000).intensite, 3, 'en cours : forte');
  const apres = pluieDeLheure(c, REF + 16 * 60000);
  assert.equal(apres.ici, 3);
  assert.equal(apres.intensite, 1, 'la forte est passée : la faible qui vient');
  assert.equal(pluieDeLheure(capteur(TRANCHES(() => 'Temps sec')), REF).intensite, null, 'sans averse : aucun mot');
  assert.deepEqual([1, 2, 3, 0, null].map(motIntensite), ['faible', 'modérée', 'forte', null, null]);
});

test('C13 — une prévision de plus de 20 minutes est périmée : la fiche le dit, la phrase se tait', () => {
  assert.equal(PERIME_PLUIE, 20 * 60000);
  const c = capteur(TRANCHES(m => (m >= 30 ? 'Pluie faible' : 'Temps sec')), REF, REF + 30 * 60000);
  assert.equal(pluieDeLheure(c, REF + PERIME_PLUIE).perimee, false, '20 min pile : encore lue');
  assert.deepEqual(pluieDeLheure(c, REF + PERIME_PLUIE + 1000), { perimee: true, ref: REF });
  assert.ok(pluieDansLheure(c, REF + 19 * 60000));
  assert.equal(pluieDansLheure(c, REF + 21 * 60000), null);
  assert.equal(pluieDeLheure({ state: 'x', attributes: {} }, REF), null, 'sans tranches : rien');
});

test('C13 — la démo : une averse modérée dans l’heure ; sous l’orage, une pluie forte en cours', () => {
  const p = pluieDeLheure(capteursMeteoFranceDemo(REF, false)['sensor.meteo_maison_next_rain'], REF);
  assert.equal(p.intensite, 2);
  const o = pluieDeLheure(capteursMeteoFranceDemo(REF, true)['sensor.meteo_maison_next_rain'], REF);
  assert.equal(o.segments[0], 3);
  assert.equal(o.intensite, 3);
});

test('C14 — les rafales : seulement publiées, dans l’unité de l’entité ; « fort » à 50 km/h, sur la rafale d’abord', () => {
  const vent = (a) => tuilesMeteo({ attributs: a }).find(t => t.cle === 'vent');
  const v = vent({ wind_speed: 20, wind_gust_speed: 54, wind_speed_unit: 'km/h' });
  assert.equal(v.ligne, 'Rafales 54 km/h');
  assert.equal(v.fort, true);
  const calme = vent({ wind_speed: 20, wind_speed_unit: 'km/h' });
  assert.equal(calme.ligne, undefined, 'sans rafale publiée : pas de ligne');
  assert.equal(calme.fort, undefined);
  assert.equal(vent({ wind_speed: 52 }).fort, true, 'sans rafale : le vent moyen');
  assert.equal(vent({ wind_speed: 10, wind_gust_speed: 30, wind_speed_unit: 'mph' }).fort, undefined, '30 mph = 48 km/h');
  assert.equal(vent({ wind_speed: 10, wind_gust_speed: 32, wind_speed_unit: 'mph' }).fort, true, '32 mph = 51 km/h');
  assert.equal(vent({ wind_speed: 4, wind_gust_speed: 14, wind_speed_unit: 'm/s' }).fort, true, '14 m/s = 50,4 km/h');
  assert.equal(VENT_FORT_KMH, 50);
});

test('C14 — la pression : ramenée en hPa, sa tendance sur trois heures, un hectopascal pour bouger', () => {
  assert.equal(versHpa(1013, 'hPa'), 1013);
  assert.equal(versHpa(101.3, 'kPa'), 1013);
  assert.ok(Math.abs(versHpa(29.92, 'inHg') - 1013.2) < 0.1);
  assert.ok(Math.abs(versHpa(760, 'mmHg') - 1013.2) < 0.1);
  assert.equal(versHpa(1013, 'furlong'), null, 'une unité inconnue ne se compare pas');
  assert.equal(versHpa('x', 'hPa'), null);
  assert.equal(tendancePression(1011, 1014), 'hausse');
  assert.equal(tendancePression(1014, 1013), 'baisse');
  assert.equal(tendancePression(1013.3, 1014.2), 'stable', '0,9 hPa : stable');
  assert.equal(tendancePression(29.80, 29.90, 'inHg'), 'hausse', '0,1 inHg = 3,4 hPa');
  assert.equal(tendancePression(null, 1013), null);
});

test('C14 — la tuile Pression : la valeur dans son unité, la tendance quand l’historique la donne', () => {
  const tuile = (a, pression = null) => tuilesMeteo({ attributs: a, pression }).find(t => t.cle === 'pression');
  assert.equal(tuile({ humidity: 50 }), undefined, 'sans `pressure` : pas de tuile');
  const t = tuile({ pressure: 1014.4, pressure_unit: 'hPa' }, 'hausse');
  assert.equal(t.valeur, '1 014 hPa');
  assert.equal(t.sous, 'En hausse sur 3 h');
  assert.equal(t.fleche, 0);
  assert.equal(tuile({ pressure: 29.92, pressure_unit: 'inHg' }, 'baisse').valeur, '29,92 inHg');
  assert.equal(tuile({ pressure: 29.92, pressure_unit: 'inHg' }, 'baisse').fleche, 180);
  const seule = tuile({ pressure: 1014 });
  assert.equal(seule.sous, null);
  assert.equal(seule.fleche, null);
});

test('C14 — la pression d’il y a trois heures : le premier état de l’historique qui en publie une', () => {
  assert.equal(premierePression([[{ state: 'sunny', attributes: {} }, { state: 'sunny', attributes: { pressure: 1011 } }, { state: 'sunny', attributes: { pressure: 1013 } }]]), 1011);
  assert.equal(premierePression([[{ state: 'sunny', attributes: { pressure: 'unknown' } }]]), null);
  assert.equal(premierePression([]), null);
  assert.equal(premierePression(null), null);
  // La démo : elle monte de 3 hPa en trois heures ; sous l’orage, elle baisse de 6.
  const S = { 'weather.maison': { state: 'partlycloudy', attributes: { pressure: 1014 } } };
  assert.equal(tendancePression(premierePression(historiqueMeteoDemo('weather.maison', S)), 1014), 'hausse');
  const O = { 'weather.maison': { state: 'lightning-rainy', attributes: { pressure: 1006 } } };
  assert.equal(premierePression(historiqueMeteoDemo('weather.maison', O)), 1012);
  assert.equal(tendancePression(1012, 1006), 'baisse');
});

const FOUDRE_META = (id) => ({ 'sensor.f_n': { platform: 'blitzortung', translationKey: 'lightning_counter', deviceId: 'd1' },
  'sensor.f_d': { platform: 'blitzortung', translationKey: 'lightning_distance', deviceId: 'd1' },
  'sensor.g_n': { platform: 'blitzortung', translationKey: 'lightning_counter', deviceId: 'd2' },
  'sensor.autre': { platform: 'met', translationKey: 'lightning_counter', deviceId: 'd1' } })[id] || null;

test('M19 — les capteurs de la foudre : reconnus à leur plateforme et à leur clé, compteur et distance d’un même appareil', () => {
  const S = { 'sensor.f_n': {}, 'sensor.f_d': {}, 'sensor.g_n': {}, 'sensor.autre': {} };
  assert.deepEqual(capteursFoudre(S, FOUDRE_META), { compteur: 'sensor.f_n', distance: 'sensor.f_d' });
  assert.equal(capteursFoudre({ 'sensor.g_n': {} }, FOUDRE_META), null, 'un compteur sans sa distance : rien');
  assert.equal(capteursFoudre(S, (id) => ({ ...FOUDRE_META(id), hidden: true })), null, 'masqués : rien');
  assert.equal(capteursFoudre(S, null), null);
});

test('M19 — le dernier impact : la dernière montée du compteur, jamais son premier point ni une remise à zéro', () => {
  assert.equal(dernierImpact([{ t: 1, s: '0' }, { t: 2, s: '2' }, { t: 3, s: '5' }]), 3);
  assert.equal(dernierImpact([{ t: 1, s: '4' }]), null, 'un seul point : rien n’a monté');
  assert.equal(dernierImpact([{ t: 1, s: '4' }, { t: 2, s: 'unavailable' }, { t: 3, s: '4' }]), null, 'un retour après « indisponible »');
  assert.equal(dernierImpact([{ t: 1, s: '9' }, { t: 2, s: '0' }]), null, 'une remise à zéro');
  assert.equal(dernierImpact([{ t: 1, s: '9' }, { t: 2, s: '0' }, { t: 3, s: '1' }]), 3);
});

test('M19 — la foudre du moment : la distance arrondie, dans son unité, et l’instant connu', () => {
  const c = { compteur: 'sensor.f_n', distance: 'sensor.f_d' };
  const S = (n, d, u = 'km') => ({ 'sensor.f_n': { state: String(n) }, 'sensor.f_d': { state: String(d), attributes: { unit_of_measurement: u } } });
  const t = REF;
  assert.deepEqual(foudreProche(S(5, 12.4), c, t - 4 * 60000, t), { distance: 12, unite: 'km', impact: t - 4 * 60000 });
  assert.equal(foudreProche(S(0, 12), c, null, t), null, 'compteur à zéro : rien');
  assert.equal(foudreProche(S('unavailable', 12), c, null, t), null);
  assert.equal(foudreProche(S(3, ''), c, null, t), null, 'distance illisible : rien');
  assert.equal(foudreProche(S(3, 8, 'mi'), c, null, t).unite, 'mi');
  assert.equal(texteFoudre(foudreProche(S(5, 12), c, t - 4 * 60000, t), t), 'Foudre à 12\u00a0km, il y a 4\u00a0min');
  assert.equal(texteFoudre(foudreProche(S(5, 12), c, null, t), t), 'Foudre à 12\u00a0km');
  assert.equal(foudreRecente(foudreProche(S(5, 12), c, t - FOUDRE_RECENTE, t), t), true);
  assert.equal(foudreRecente(foudreProche(S(5, 12), c, t - FOUDRE_RECENTE - 1000, t), t), false);
  assert.equal(foudreRecente(foudreProche(S(5, 12), c, null, t), t), false, 'sans instant : jamais « récente »');
});

test('M19 — la démo de l’orage : un détecteur, son historique, le ciel et le vent', () => {
  const S = { 'weather.maison': { state: 'sunny', attributes: { pressure: 1014, wind_speed: 9 } } };
  varianteMeteo(S, null);
  assert.equal(S[FOUDRE_DEMO.compteur], undefined, 'sans la variante : pas de foudre');
  varianteMeteo(S, 'orage');
  assert.equal(S['weather.maison'].state, 'lightning-rainy');
  assert.equal(S['weather.maison'].attributes.wind_gust_speed, 72);
  assert.equal(S[FOUDRE_DEMO.compteur].state, '5');
  assert.equal(S[FOUDRE_DEMO.distance].state, '12');
  const h = historiqueMeteoDemo(FOUDRE_DEMO.compteur, S, REF);
  assert.equal(dernierImpact(h[0].map(p => ({ t: Date.parse(p.last_changed), s: p.state }))), REF - 4 * 60000);
});
