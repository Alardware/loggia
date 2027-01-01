/* ── Le disque de couleurs d'une lampe (30/12, ADR 0444) ──────────────────────
 *
 * Des pastilles posées sur deux cercles autour d'une troisième, au centre, et un anneau : arc-en-ciel tant qu'aucune couleur n'est
 * choisie, il prend celle qu'on touche, avec un petit rebond. Les voisines s'écartent un peu du doigt ou de la souris.
 *
 *  - Seul un APPUI choisit. Rien ne se glisse ici : un doigt posé sur une pastille pour faire défiler la fiche ne commande rien
 *    (la règle des curseurs, revue du 14/10, R1) — le navigateur garde le geste vertical, et le `click` ne vient pas.
 *  - 44 px par pastille dès 292 px de large ; au-dessous, tout rétrécit ensemble.
 *  - Au clavier : une seule étape de tabulation, les flèches vont d'une pastille à l'autre — gauche et droite sur le cercle, haut et
 *    bas d'un cercle à l'autre — sans rien commander ; Entrée choisit.
 *  - Une passe par image, et seulement des déplacements (`transform`) ; ni écart ni rebond quand les animations sont réduites, par
 *    l'appareil ou par le système.
 *
 * Il ne sait rien d'une lampe : `points` les dessine — `{ cle, rang (0 au centre, 1, 2), angle (0 en haut, en degrés), nom, fond,
 * choisi, choisir }` —, `anneau` est la couleur du moment, ou null pour l'arc-en-ciel (`arc`).
 */
import { useEffect, useRef, useState } from 'react';
import { REDUCE_MOTION } from './ui.jsx';
import { lireCalme } from './calme.js';

const RAYONS = [0, 17.9, 36.4];   // le rayon de chaque cercle, en % du disque
const PORTEE = 0.3;               // jusqu'où un doigt écarte les pastilles, en part du disque
const ECART = 0.034;              // l'écart le plus grand, de même

const immobile = () => REDUCE_MOTION || lireCalme();
const place = (p) => { const a = (p.angle - 90) * Math.PI / 180, r = RAYONS[p.rang]; return [50 + Math.cos(a) * r, 50 + Math.sin(a) * r]; };
const tour = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/** La pastille où mène une flèche depuis `i` : sa voisine sur le même cercle, ou la plus proche du cercle d'à côté ; `i` au bord. */
export function versPastille(points, i, touche) {
  const p = points[i];
  const cercle = (rang) => points.map((q, j) => j).filter((j) => points[j].rang === rang).sort((a, b) => points[a].angle - points[b].angle);
  if (touche === 'ArrowRight' || touche === 'ArrowLeft') {
    const m = cercle(p.rang), j = m.indexOf(i);
    return m[(j + (touche === 'ArrowRight' ? 1 : m.length - 1)) % m.length];
  }
  const m = cercle(p.rang + (touche === 'ArrowUp' ? 1 : -1));
  return m.length ? m.reduce((x, j) => (tour(points[j].angle, p.angle) < tour(points[x].angle, p.angle) ? j : x)) : i;
}

/** De combien une pastille s'écarte d'un doigt : `[x, y]` en pixels. `d` : du doigt à la pastille ; `taille` : la largeur du disque. */
export function ecartDuDoigt([dx, dy], taille) {
  const d = Math.hypot(dx, dy), portee = taille * PORTEE;
  // Sous le doigt même, elle ne bouge pas : on vise une pastille immobile.
  if (d < taille * 0.06 || d >= portee) return [0, 0];
  const f = (1 - d / portee) * taille * ECART;
  return [dx / d * f, dy / d * f];
}

export default function DisqueCouleur({ label, points, anneau = null, arc }) {
  const disque = useRef(null), cercle = useRef(null);
  const [visee, setVisee] = useState(null);
  /* L'écart sous le doigt : un ornement, écouté à part — rien de ce qu'il fait ne choisit. La place d'une pastille se lit dans son style. */
  useEffect(() => {
    const el = disque.current;
    if (!el) return undefined;
    let doigt = null, image = 0;
    const ecarter = () => {
      image = 0;
      const r = el.getBoundingClientRect();
      el.querySelectorAll('[data-pastille]').forEach((b) => {
        const [ex, ey] = doigt ? ecartDuDoigt([r.left + r.width * parseFloat(b.style.left) / 100 - doigt[0], r.top + r.height * parseFloat(b.style.top) / 100 - doigt[1]], r.width) : [0, 0];
        b.style.transform = ex || ey ? 'translate(' + ex.toFixed(1) + 'px,' + ey.toFixed(1) + 'px)' : '';
      });
    };
    const suivre = (o) => {
      if (immobile() || (!o && !doigt)) return;
      doigt = o;
      if (!image) image = requestAnimationFrame(ecarter);
    };
    const bouge = (e) => suivre([e.clientX, e.clientY]), part = () => suivre(null), leve = (e) => { if (e.pointerType !== 'mouse') part(); };
    const ecoutes = [['pointerdown', bouge], ['pointermove', bouge], ['pointerup', leve], ['pointerleave', part], ['pointercancel', part]];
    ecoutes.forEach(([n, f]) => el.addEventListener(n, f, { passive: true }));
    return () => { cancelAnimationFrame(image); ecoutes.forEach(([n, f]) => el.removeEventListener(n, f)); };
  }, []);

  const choisir = (p) => {
    p.choisir();
    const el = cercle.current;
    if (!p.choisi && el && el.animate && !immobile()) {
      el.animate({ transform: ['scale(1)', 'scale(1.055)', 'scale(.99)', 'scale(1.012)', 'scale(1)'] }, { duration: 460, easing: 'ease-out' });
    }
  };
  const choisi = points.findIndex((p) => p.choisi);
  const etape = visee != null ? visee : Math.max(0, choisi);
  const touche = (e, i) => {
    if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const j = versPastille(points, i, e.key), el = disque.current && disque.current.querySelector('[data-pastille="' + j + '"]');
    setVisee(j);
    if (el) el.focus();
  };
  return (
    <div ref={disque} role="group" aria-label={label} className={'o-nuancier' + (anneau ? ' o-nuancier-choisi' : '')}>
      <span ref={cercle} aria-hidden="true" className="o-nuancier-anneau" style={{ background: arc }}><i style={{ background: anneau || 'transparent' }} /></span>
      <span aria-hidden="true" className="o-nuancier-fond" />
      {points.map((p, i) => {
        const [x, y] = place(p);
        return (
          <button key={p.cle} type="button" data-pastille={i} className="o-pastille" aria-label={p.nom} title={p.nom} aria-pressed={p.choisi} tabIndex={i === etape ? 0 : -1}
            onClick={() => choisir(p)} onKeyDown={(e) => touche(e, i)} onBlur={(e) => { if (!disque.current || !disque.current.contains(e.relatedTarget)) setVisee(null); }}
            style={{ left: x.toFixed(2) + '%', top: y.toFixed(2) + '%' }}>
            <i style={{ background: p.fond }} />
          </button>
        );
      })}
    </div>
  );
}
