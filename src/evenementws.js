/* ── Un événement tel que Home Assistant le reçoit par WebSocket (ADR 0401) ──
 *
 * `calendar/event/create` et `calendar/event/update` n'ont pas les clés du
 * service `calendar.create_event`. Leur objet `event` attend :
 *   dtstart, dtend  une date OU une date-heure, du MÊME type pour les deux ;
 *                   une journée entière a sa fin EXCLUSIVE (le 10 va du 10 au 11) ;
 *   summary         le titre ;
 *   description, location, rrule   facultatifs.
 * La modification envoyait les clés du service (`start_date_time`…) et Home
 * Assistant la refusait : un rendez-vous ne se modifiait pas. Ces fonctions
 * sont l'inverse symétrique de `datesEvenement` / `champsDepuisEvenement`
 * (actions.js), et un test fait l'aller-retour.
 *
 * Aucun React ici, et le module n'est chargé qu'avec le formulaire. */

const dd = (n) => String(n).padStart(2, '0');
const iso = (d) => d.getFullYear() + '-' + dd(d.getMonth() + 1) + '-' + dd(d.getDate());

/** Une date-heure LOCALE écrite avec son décalage explicite : « sans fuseau »
 * serait lu dans celui du serveur, pas dans celui de l'écran qui a saisi. */
function avecDecalage(d) {
  const m = -d.getTimezoneOffset();
  const signe = '+-'.charAt(+(m < 0));
  const a = Math.abs(m);
  return iso(d) + 'T' + dd(d.getHours()) + ':' + dd(d.getMinutes()) + ':' + dd(d.getSeconds())
    + signe + dd(Math.floor(a / 60)) + ':' + dd(a % 60);
}

/** Les deux dates d'un événement : `{ dtstart, dtend }`, deux dates (journée
 * entière, fin exclusive) ou deux date-heures avec décalage. */
export function datesEvenementWs(journee, dDebut, hDebut, dFin, hFin) {
  if (!journee) {
    return {
      dtstart: avecDecalage(new Date(dDebut + 'T' + hDebut + ':00')),
      dtend: avecDecalage(new Date(dFin + 'T' + hFin + ':00')),
    };
  }
  const f = new Date(dFin + 'T00:00:00');
  f.setDate(f.getDate() + 1);
  return { dtstart: dDebut, dtend: iso(f) };
}

const FREQUENCES = { quotidien: 'DAILY', hebdo: 'WEEKLY', mensuel: 'MONTHLY', annuel: 'YEARLY' };
const CLES_FREQUENCE = Object.keys(FREQUENCES);

/** La règle de répétition : une fréquence seule, ou une fréquence et un dernier
 * jour (`jusquau`, « AAAA-MM-JJ »). Une journée entière finit sur une date ;
 * un rendez-vous à l'heure, à la fin de ce jour-là, en UTC. `null` sans
 * fréquence connue. */
export function regleRepetition(journee, freq, jusquau) {
  const f = FREQUENCES[freq];
  if (!f) return null;
  let r = 'FREQ=' + f;
  if (jusquau) {
    r += ';UNTIL=' + (journee
      ? jusquau.replace(/-/g, '')
      : new Date(jusquau + 'T23:59:59').toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z'));
  }
  return r;
}

/** Ce que le formulaire sait montrer d'une règle déjà posée :
 * `{ freq, jusquau }` pour une règle simple, `{ perso: true }` pour toute autre
 * (toutes les deux semaines, certains jours…), `null` sans règle. Une règle
 * personnalisée se garde telle quelle : le formulaire ne la défait pas. */
export function lireRepetition(rrule) {
  if (!rrule || typeof rrule !== 'string') return null;
  const parts = {};
  rrule.replace(/^RRULE:/i, '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) parts[p.slice(0, i).toUpperCase()] = p.slice(i + 1);
  });
  const freq = CLES_FREQUENCE.find(k => FREQUENCES[k] === parts.FREQ);
  const autres = Object.keys(parts).filter(k => k !== 'FREQ' && k !== 'UNTIL' && !(k === 'INTERVAL' && parts[k] === '1'));
  if (!freq || autres.length) return { perso: true };
  let jusquau = '';
  const u = parts.UNTIL;
  if (u) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(u);
    if (!m) return { perso: true };
    jusquau = m[4] == null
      ? m[1] + '-' + m[2] + '-' + m[3]
      : iso(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])));
  }
  return { freq, jusquau };
}

/** Le dernier jour d'une répétition vient-il après (ou le jour même) le
 * premier ? Vide : pas de fin, donc valide. */
export const finRepetitionValide = (dDebut, jusquau) => !jusquau || jusquau >= dDebut;

/** L'objet `event` de `calendar/event/create` et de `calendar/event/update`.
 * `toujours` : à la modification, lieu et note partent même vides — c'est ainsi
 * qu'on les efface ; à la création, ils ne partent que remplis. */
export function corpsEvenementWs({ titre, journee, dDebut, hDebut, dFin, hFin, lieu, note, rrule, toujours = false }) {
  const ev = { summary: titre, ...datesEvenementWs(journee, dDebut, hDebut, dFin, hFin) };
  if (toujours || lieu) ev.location = lieu || '';
  if (toujours || note) ev.description = note || '';
  if (rrule) ev.rrule = rrule;
  return ev;
}
