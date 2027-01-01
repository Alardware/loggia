/* ── L'arc d'une durée (31/12, ADR 0445, 0446) ────────────────────────────────
 *
 * « Autre durée » se règle d'un geste, et le décompte se lit d'un coup d'œil : un arc de 270°, ouvert en bas, de 5 min à 4 h. La
 * première heure en prend la moitié, de 5 en 5 min ; au-delà il va de 15 en 15, et − / + gardent les 5 min partout. Au centre, la
 * durée et l'heure de fin ; le minuteur parti, l'arc se vide avec le temps qui reste.
 *
 *  - Au doigt, la POIGNÉE se tire, et elle seule ; ailleurs sur l'arc, un appui franc y va. Un doigt posé sur l'arc pour faire
 *    défiler la fiche ne change rien : le navigateur garde le geste vertical, et le `click` ne vient pas (la règle des curseurs,
 *    revue du 14/10, R1). À la souris, on part de partout.
 *  - Rien ne se commande ici : la durée n'est qu'un choix, c'est « Démarrer » qui l'envoie.
 *  - La poignée est sous le doigt dès qu'il est sur l'arc, même s'il a coupé par le milieu. Dans le vide du bas, elle attend au bout
 *    d'où il vient : un geste trop long, passé 4 h, reste à 4 h.
 *  - Au clavier, un seul curseur : les flèches vont d'un cran, Page haut et Page bas d'une demi-heure, Début et Fin aux bornes.
 *
 * Il ne sait rien d'une lampe ni d'une télé : on lui donne les mots (`fin`, « S’éteint à 22:40 »).
 */
import { useRef, useState } from 'react';
import { tr } from './i18n.js';
import { Fi } from './ui.jsx';
import { dureePrise, decompte } from './prises.js';
import { AUTRE_DUREE } from './minuteurmedia.js';

/** La durée d'un appui de plus (`sens` 1) ou de moins (-1), entre les bornes. */
export const dureeSuivante = (minutes, sens) => Math.min(AUTRE_DUREE.max, Math.max(AUTRE_DUREE.min, minutes + sens * AUTRE_DUREE.pas));

/* ── Les calculs : une place sur l'arc va de 0 (le départ) à 1 (quatre heures) ── */

const HEURE = 60, LONG = 15;      // passé une heure, l'arc va de quart d'heure en quart d'heure
const DEMIE = 30;                 // Page haut, Page bas
const borner = (v, a, b) => Math.max(a, Math.min(b, v));

/** La place d'une durée : la première heure sur la moitié gauche, le reste sur la droite. Au-delà de 4 h, le bout. */
export const placeDuree = (minutes) => borner(minutes <= HEURE ? minutes / HEURE / 2 : 0.5 + (minutes - HEURE) / (AUTRE_DUREE.max - HEURE) / 2, 0, 1);

/** La durée la plus proche d'une place, sur un cran. */
export const dureeDePlace = (place) => borner(place <= 0.5
  ? Math.round(place * 2 * HEURE / AUTRE_DUREE.pas) * AUTRE_DUREE.pas
  : HEURE + Math.round((place - 0.5) * 2 * (AUTRE_DUREE.max - HEURE) / LONG) * LONG, AUTRE_DUREE.min, AUTRE_DUREE.max);

/** La durée où mène une touche, ou null si elle ne règle rien. Depuis « 1 h 05 », une flèche rejoint le quart d'heure voisin. */
export function dureeAuClavier(minutes, touche) {
  const va = (v) => borner(v, AUTRE_DUREE.min, AUTRE_DUREE.max);
  if (touche === 'ArrowRight' || touche === 'ArrowUp') return va(minutes < HEURE ? minutes + AUTRE_DUREE.pas : (Math.floor(minutes / LONG) + 1) * LONG);
  if (touche === 'ArrowLeft' || touche === 'ArrowDown') return va(minutes <= HEURE ? minutes - AUTRE_DUREE.pas : (Math.ceil(minutes / LONG) - 1) * LONG);
  if (touche === 'PageUp') return va(minutes + DEMIE);
  if (touche === 'PageDown') return va(minutes - DEMIE);
  if (touche === 'Home') return AUTRE_DUREE.min;
  if (touche === 'End') return AUTRE_DUREE.max;
  return null;
}

/* Le dessin, dans un cadre de 292 × 250. */
const L = 292, H = 250, C = 146, R = 122, BANDE = 12;
const DEBUT = 135, TOUR = 270;
const point = (place, r = R) => { const a = (DEBUT + TOUR * place) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };

const TOUR_ENTIER = 360 / TOUR;   // en places : l'arc en prend une, le vide du bas le reste
const BORD = 0.08;                // une largeur de doigt passé un bout, c'est encore ce bout

/** Où mène un angle, compté en places : sur l'arc, sa place ; tout contre un bout, ce bout ; au milieu du vide, null. */
function placeOuBout(angle) {
  const p = angle < 0 ? angle + TOUR_ENTIER : angle < TOUR_ENTIER ? angle : angle - TOUR_ENTIER;
  return p <= 1 ? p : p < 1 + BORD ? 1 : p > TOUR_ENTIER - BORD ? 0 : null;
}
const angleDuPoint = (x, y) => ((Math.atan2(y - C, x - C) * 180 / Math.PI - DEBUT + 720) % 360) / TOUR;

/** La place sous un point du dessin ; null dans le vide du bas, et loin de l'arc — au milieu, sur ses boutons. */
export function placeDuPoint(x, y) {
  const d = Math.hypot(x - C, y - C);
  return d < R - 28 || d > R + 28 ? null : placeOuBout(angleDuPoint(x, y));
}

/** La place d'un geste en cours : sous le doigt ; dans le vide du bas, au bout d'où il vient. Jamais sous la durée la plus courte. */
export function placeTenue(angle, avant) {
  const p = placeOuBout(angle);
  return Math.max(placeDuree(AUTRE_DUREE.min), p != null ? p : avant > 0.5 ? 1 : 0);
}

const f = (n) => n.toFixed(1);
const [X0, Y0] = point(0), [X1, Y1] = point(1);
const TRACE = 'M' + f(X0) + ' ' + f(Y0) + 'A' + R + ' ' + R + ' 0 1 1 ' + f(X1) + ' ' + f(Y1);
const GRADUES = [15, 30, 45, 60, 120, 180, 240];
const CRANS = Array.from({ length: 23 }, (_, i) => (i + 1) / 24);
const GRANDS = GRADUES.map(placeDuree);
/* Où s'écrit un repère : contre le bord intérieur de la bande, à la hauteur de son cran — le texte grandit vers le centre, si bien
 * qu'il ne mord pas sur la bande. Le dernier remonte un peu : − et + occupent le bas. */
const PLACES = GRADUES.map((m) => {
  if (m === HEURE) return { x: C, y: 52, ancre: 'middle' };
  const y = m === AUTRE_DUREE.max ? 194 : point(placeDuree(m), 94)[1];
  const bord = Math.sqrt((R - BANDE) ** 2 - (Math.abs(y - C) + 6) ** 2) - 6;
  return m < HEURE ? { x: C - bord, y, ancre: 'start' } : { x: C + bord, y, ancre: 'end' };
});

/* Le mot d'un repère : « 3 h ». Où l'heure s'écrit en toutes lettres (« 3 godz. »), son symbole : le mot entier toucherait l'heure de
 * fin, et il est déjà au centre. */
const motRepere = (m) => { if (m < HEURE) return String(m); const mot = dureePrise(m); return mot.length > 4 ? m / HEURE + '\u00A0h' : mot; };

/** Le dessin seul : la bande, ce qu'il en reste ou ce qu'on choisit, les crans, les repères. */
function Dessin({ place, choisie = null }) {
  return (
    <svg viewBox={'0 0 ' + L + ' ' + H} aria-hidden="true">
      <path className="o-arcduree-bande" d={TRACE} />
      <path className="o-arcduree-plein" d={TRACE} pathLength="1000" strokeDasharray={f(Math.max(0.1, place * 1000)) + ' 2000'} style={place > 0 ? undefined : { opacity: 0 }} />
      {CRANS.map((c) => {
        const [x, y] = point(c), grand = GRANDS.some((g) => Math.abs(g - c) < 0.001);
        return <circle key={c} cx={f(x)} cy={f(y)} r={grand ? 2.6 : 1.4} className={c <= place + 0.001 ? 'o-arcduree-passe' : undefined} />;
      })}
      {GRADUES.map((m, i) => (
        <text key={m} x={f(PLACES[i].x)} y={f(PLACES[i].y)} textAnchor={PLACES[i].ancre} className={m === choisie ? 'o-arcduree-ici' : undefined}>
          {motRepere(m)}</text>
      ))}
    </svg>
  );
}

const tourner = (place) => ({ transform: 'rotate(' + f(DEBUT + TOUR * place) + 'deg)' });

/** Le réglage. `minutes` : la durée choisie ; `fin` : ce qu'elle donne, « S’éteint à 22:40 » ; `onChoisir(minutes)`. */
export function ArcDuree({ minutes, fin, onChoisir }) {
  const geste = useRef(null);
  // Pendant le geste, la poignée suit le doigt entre deux crans ; lâchée, elle rejoint le sien.
  const [tiree, setTiree] = useState(null);
  const place = tiree != null ? tiree : placeDuree(minutes);
  const duree = dureePrise(minutes);

  const dansLeDessin = (e) => { const r = e.currentTarget.getBoundingClientRect(), k = L / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  const aller = (p) => { const m = dureeDePlace(p); setTiree(p); if (m !== minutes) onChoisir(m); };
  const prendre = (e) => {
    // Un second doigt posé pendant qu'on tire ne prend rien : il figeait la poignée, tirée par personne (01/01, ADR 0448).
    if (geste.current && !geste.current.fini) { if (e.isPrimary === false) return; setTiree(null); }
    geste.current = null;
    const poignee = !!(e.target.closest && e.target.closest('[data-poignee]')), souris = e.pointerType === 'mouse';
    if (e.button || (!poignee && !souris)) return;
    const p = dansLeDessin(e), touchee = placeDuPoint(...p);
    if (!poignee && touchee == null) return;
    if (e.currentTarget.setPointerCapture) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* le doigt est déjà reparti */ } }
    // Prise par son bord, la poignée ne saute pas sous le doigt : l'écart du début se garde.
    geste.current = { doigt: e.pointerId, x: e.clientX, y: e.clientY, ecart: poignee ? angleDuPoint(...p) - place : 0, parti: !poignee, place: poignee ? place : placeTenue(touchee, touchee) };
    if (!poignee) aller(geste.current.place);
  };
  const suivre = (e) => {
    const g = geste.current;
    if (!g || g.fini || e.pointerId !== g.doigt) return;
    // Un doigt qui tremble sans se déplacer ne change pas « 1 h 05 » en « 1 h ».
    if (!g.parti && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return;
    g.parti = true;
    g.place = placeTenue(angleDuPoint(...dansLeDessin(e)) - g.ecart, g.place);
    aller(g.place);
  };
  const lacher = (e) => { const g = geste.current; if (g && e.pointerId === g.doigt) { g.fini = true; setTiree(null); } };
  // Un appui franc sur l'arc, au doigt. Celui qui suit un geste tenu ne compte pas deux fois.
  const toucher = (e) => {
    if (geste.current) { if (geste.current.fini) geste.current = null; return; }
    const p = placeDuPoint(...dansLeDessin(e));
    if (p != null) onChoisir(dureeDePlace(p));
  };
  const touche = (e) => {
    const m = dureeAuClavier(minutes, e.key);
    if (m == null) return;
    e.preventDefault(); e.stopPropagation();
    if (m !== minutes) onChoisir(m);
  };
  const pas = (sens, icone, mot) => {
    const suivante = dureeSuivante(minutes, sens), bouge = suivante !== minutes;
    return <button type="button" aria-label={mot} aria-disabled={bouge ? undefined : true} onClick={() => { if (bouge) onChoisir(suivante); }}
      className="o-arcduree-pas" style={{ left: sens < 0 ? '40%' : '60%' }}><Fi i={icone} size={18} /></button>;
  };
  return (
    <div data-arc-duree="" className={'o-arcduree' + (tiree != null ? ' o-arcduree-tenu' : '')}>
      <div className="o-arcduree-curseur" role="slider" tabIndex={0} aria-label={tr('Autre durée')} aria-valuemin={AUTRE_DUREE.min} aria-valuemax={AUTRE_DUREE.max}
        aria-valuenow={minutes} aria-valuetext={duree + ' · ' + fin}
        onPointerDown={prendre} onPointerMove={suivre} onPointerUp={lacher} onPointerCancel={lacher} onClick={toucher} onKeyDown={touche}>
        <Dessin place={place} choisie={minutes} />
        <span className="o-arcduree-tige" style={tourner(place)}><span data-poignee="" className="o-arcduree-poignee" /></span>
        <span className="o-arcduree-centre"><b className={duree.length > 7 ? 'o-arcduree-long' : undefined}>{duree}</b><span>{fin}</span></span>
      </div>
      {pas(-1, 'minus-small', tr('{n} min de moins', { n: AUTRE_DUREE.pas }))}
      {pas(1, 'plus-small', tr('{n} min de plus', { n: AUTRE_DUREE.pas }))}
    </div>
  );
}

/** Le décompte. `reste` : le temps qui reste, en ms ; `fin` : « S’éteint à 22:40 » ; `phrase` : les deux d'une traite, pour qui écoute l'écran. */
export function ArcReste({ reste, fin, phrase }) {
  return (
    <div data-arc-reste="" className="o-arcduree o-arcduree-marche" role="img" aria-label={phrase}>
      <Dessin place={placeDuree(Math.max(0, reste) / 60000)} />
      <span className="o-arcduree-centre"><b>{decompte(reste, 0)}</b><span>{fin}</span></span>
    </div>
  );
}
