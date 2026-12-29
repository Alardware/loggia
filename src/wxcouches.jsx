/* L'icône météo, en calques (26/12, ADR 0427).
 *
 * Les Meteocons s'animent en SMIL : posées en <img>, elles obligent la page à redessiner TOUTE l'image à chaque pas, sur
 * le fil principal. Mesuré processeur ralenti six fois, le ciel hors de l'écran : 31 à 51 % du temps pour un nuage
 * de 64 px, 5 à 9 % en calques. Ciel à l'écran, le gain est faible : c'est lui qui redessine (ADR 0427).
 *
 * Ici le même fichier est relu et séparé : ce qui ne bouge pas d'un côté, chaque goutte, rayon ou flocon de l'autre, un
 * calque chacun. Le mouvement — les mêmes valeurs, les mêmes durées — ne porte plus que sur `transform` et `opacity`,
 * que la carte graphique joue seule. Aucun dessin recopié : les fichiers de `assets/wx` restent la seule source.
 *
 * Un mouvement qui ne tient pas dans ces deux propriétés (le trait du vent, qui se trace) n'est pas séparé : l'icône
 * reste l'<img> d'avant. Pareil tant que le fichier n'est pas relu, ou s'il ne l'est jamais.
 *
 * Les mouvements s'appellent `o-ic-wx-…` : ce préfixe les met déjà en pause hors de l'écran et sous la veille
 * (horsecran.js, index.css).
 */
import { useEffect, useState } from 'react';

/* ══ Lire le fichier ══ Nos SVG sont simples et bien formés : pas de texte, pas d'entité, des guillemets doubles. */
const BALISE = /<!--[\s\S]*?-->|<(\/?)([\w:]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
const ATTRIBUT = /([\w:-]+)\s*=\s*"([^"]*)"/g;

function lireArbre(texte) {
  const racine = { nom: '', attrs: {}, enfants: [] };
  const pile = [racine];
  for (const [, ferme, nom, attrs, vide] of texte.matchAll(BALISE)) {
    if (!nom) continue;
    if (ferme) { pile.pop(); continue; }
    const n = { nom, attrs: Object.fromEntries([...(attrs || '').matchAll(ATTRIBUT)].map(a => [a[1], a[2]])), enfants: [] };
    pile[pile.length - 1].enfants.push(n);
    if (!vide) pile.push(n);
  }
  return racine.enfants.find(n => n.nom === 'svg') || null;
}

const estAnime = (n) => n.nom.startsWith('animate');
const DESSINS = new Set(['path', 'circle', 'line', 'polygon', 'polyline', 'rect', 'ellipse']);
const nombres = (t) => (String(t).match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
const secondes = (t) => { const [n] = nombres(t || '0'); return n || 0; };
const listes = (t) => String(t).split(';').map(x => x.trim()).filter(Boolean);
class Inseparable extends Error {}
const refuser = (pourquoi) => { throw new Inseparable(pourquoi); };

/* ══ Un mouvement ══ `begin="0s; x1.end+.33s"` : un départ, puis une attente entre deux passages. En CSS, un cycle de
 * `durée + attente` dont la fin tient la dernière valeur. */
const pc = (v, cote) => +(v / cote * 100).toFixed(4);

function mouvement(a, decalage, cote) {
  const { attributeName: quoi, type, dur, begin, keyTimes, calcMode, keySplines, repeatCount } = a.attrs;
  const valeurs = listes(a.attrs.values).map(nombres);
  const temps = keyTimes ? listes(keyTimes).map(Number) : valeurs.map((_, i) => i / (valeurs.length - 1));
  if (valeurs.length < 2 || temps.length !== valeurs.length) refuser('valeurs');
  const [depart, reprise] = listes(begin || '0s');
  const duree = secondes(dur), attente = repeatCount === 'indefinite' ? 0 : reprise ? secondes(reprise.split('+')[1]) : refuser('un seul passage');
  const cycle = +(duree + attente).toFixed(3);
  let image, origine = null;
  if (quoi === 'opacity') image = ([o]) => `opacity:${o}`;
  else if (quoi !== 'transform') refuser(quoi);
  else if (type === 'translate') image = ([x, y = 0]) => `transform:translate(${pc(x, cote)}%,${pc(y, cote)}%)`;
  else if (type === 'rotate') {
    const [, cx = 0, cy = 0] = valeurs[0];
    if (valeurs.some(v => v[1] !== cx || v[2] !== cy)) refuser('un centre qui bouge');
    origine = `${pc(cx + decalage[0], cote)}% ${pc(cy + decalage[1], cote)}%`;
    image = ([angle]) => `transform:rotate(${angle}deg)`;
  } else refuser(type);
  const courbes = calcMode === 'spline' ? listes(keySplines).map(s => `;animation-timing-function:cubic-bezier(${nombres(s).join(',')})`) : [];
  const pas = valeurs.map((v, i) => `${+(temps[i] * duree / cycle * 100).toFixed(3)}%{${image(v)}${courbes[i] || ''}}`);
  if (attente) pas.push(`to{${image(valeurs[valeurs.length - 1])}}`);
  return { quoi, images: pas.join(''), duree: cycle, retard: secondes(depart), origine };
}

/* ══ Séparer ══ On suit l'ordre de peinture, à travers les `<use>`. Chaque dessin retient les mouvements qui le portent,
 * du plus lointain au plus proche ; deux dessins voisins portés par les mêmes vont dans le même calque.
 *
 * Une découpe (`clip-path`) posée au-dessus d'un mouvement reste en place pendant que le dessin tourne — l'horizon, devant
 * les rayons du soleil levant : elle devient le masque du calque, et l'image, elle, n'est plus coupée. */
const translation = (t) => {
  if (!t) return [0, 0];
  const m = /^translate\(([^)]*)\)$/.exec(t.trim());
  if (!m) refuser(t);
  const [x, y = 0] = nombres(m[1]);
  return [x, y];
};

const enImage = (svg) => 'data:image/svg+xml,' + encodeURIComponent(svg);
const balise = (n, dedans, attrs = n.attrs) => `<${n.nom}${Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>${dedans}</${n.nom}>`;

/** Les calques d'un fichier météo : `[{ image, masque, chaine: [{ mouvements, opacite }] }]`, ou `null` s'il ne se sépare pas. */
export function separer(texte) {
  try {
    const svg = lireArbre(texte);
    const [, , cote, hauteur] = nombres(svg.attrs.viewBox);
    if (cote !== hauteur) refuser('un cadre qui n’est pas carré');
    const symboles = new Map(), decoupes = new Map(), servis = new Set();
    const ranger = (n) => { if (n.nom === 'symbol') symboles.set('#' + n.attrs.id, n); if (n.nom === 'clipPath') decoupes.set(`url(#${n.attrs.id})`, n); n.enfants.forEach(ranger); };
    ranger(svg);

    const calques = [];
    const suivre = (n, [x, y], porteurs, chemin, bord) => {
      if (n.nom === 'defs' || estAnime(n)) return;
      const anims = n.enfants.filter(estAnime);
      const ici = [...chemin, n];
      const [tx, ty] = n.nom === 'symbol' || n === svg ? [0, 0] : translation(n.attrs.transform);
      const la = [x + tx, y + ty];
      const portes = anims.length ? [...porteurs, { n, anims, la }] : porteurs;
      const coupe = n.attrs['clip-path'];
      if (coupe && (bord || portes.length || !decoupes.has(coupe))) refuser('une découpe qui bouge, ou deux');
      const ce = coupe ? { n, formes: decoupes.get(coupe).enfants, la } : bord;
      if (n.nom === 'use') {
        const cible = symboles.get(n.attrs['xlink:href'] || n.attrs.href);
        if (!cible || servis.has(cible)) refuser('un symbole absent, ou posé deux fois');
        servis.add(cible);
        const [, , l, h] = nombres(cible.attrs.viewBox);
        if (Math.abs(l - n.attrs.width) > .02 || Math.abs(h - n.attrs.height) > .02) refuser('une mise à l’échelle');
        cible.enfants.forEach(e => suivre(e, la, portes, [...ici, cible], ce));
      } else if (DESSINS.has(n.nom)) {
        const dernier = calques[calques.length - 1];
        const meme = dernier && dernier.porteurs.length === portes.length && dernier.porteurs.every((p, i) => p.n === portes[i].n);
        const calque = meme ? dernier : { porteurs: portes, gardes: new Set(), bord: portes.length ? ce : null };
        if (!meme) calques.push(calque);
        ici.forEach(e => calque.gardes.add(e));
      } else if (n === svg || n.nom === 'g') n.enfants.forEach(e => suivre(e, la, portes, ici, ce));
      else refuser(n.nom);
    };
    suivre(svg, [0, 0], [], [], null);
    if (!calques.some(c => c.porteurs.length)) return null;

    return calques.map(({ porteurs, gardes, bord }) => {
      const animes = new Set(porteurs.map(p => p.n));
      // Dans `<defs>`, tout ce qui n'est pas un symbole sert (dégradés, découpe) ; un symbole, seulement s'il porte un dessin gardé.
      const ecrire = (n, tout) => {
        if (estAnime(n) || !(tout || gardes.has(n) || n.nom === 'defs')) return '';
        const attrs = Object.fromEntries(Object.entries(n.attrs).filter(([k]) => !(k === 'opacity' && animes.has(n)) && !(k === 'clip-path' && bord && n === bord.n)));
        return balise(n, n.enfants.map(e => ecrire(e, tout || (n.nom === 'defs' && e.nom !== 'symbol'))).join(''), attrs);
      };
      return {
        image: enImage(ecrire(svg)),
        masque: bord && enImage(balise(svg, `<g transform="translate(${bord.la.join(' ')})">${bord.formes.map(f => balise(f, '', { ...f.attrs, fill: 'black' })).join('')}</g>`)),
        chaine: porteurs.map(({ n, anims, la }) => {
          const mouvements = anims.map(a => mouvement(a, la, cote));
          if (new Set(mouvements.map(m => m.quoi)).size !== mouvements.length) refuser('deux mouvements sur la même propriété');
          return { mouvements, opacite: n.attrs.opacity == null ? null : +n.attrs.opacity };
        }),
      };
    });
  } catch (e) {
    if (e instanceof Inseparable) return null;
    throw e;
  }
}

/* ══ Poser ══ Une règle par mouvement, partagée par toutes les icônes : une feuille à nous, écrite une fois. */
const REGLES = new Map();
let feuille = null;
function regle(images) {
  let nom = REGLES.get(images);
  if (nom) return nom;
  nom = 'o-ic-wx-' + (REGLES.size + 1);
  REGLES.set(images, nom);
  if (!feuille) { feuille = document.createElement('style'); document.head.append(feuille); }
  feuille.append(`@keyframes ${nom}{${images}}`);
  return nom;
}

const styleDe = ({ mouvements, opacite }) => ({
  animation: mouvements.map(m => `${regle(m.images)} ${m.duree}s linear ${m.retard}s infinite`).join(', '),
  transformOrigin: (mouvements.find(m => m.origine) || {}).origine,
  opacity: opacite == null ? undefined : opacite,
});

/* Les calques déjà séparés, par adresse : la deuxième icône d'un même temps se pose sans attendre. */
const PRETS = new Map();
const preparer = (src) => fetch(src).then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then(t => {
  const calques = separer(t);
  PRETS.set(src, calques && calques.map(c => ({ image: c.image, styles: [...(c.masque ? [{ mask: `url("${c.masque}") center / 100% 100% no-repeat` }] : []), ...c.chaine.map(styleDe)] })));
}, () => { /* sans le fichier, ou une erreur du serveur (29/12, ADR 0438), l'image d'avant reste, et l'icône suivante réessaie */ });

const PLEIN = { position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' };

/** `children` : l'icône d'avant, montrée tant que les calques ne sont pas là, ou s'ils n'existent pas. */
export default function IcoCalques({ src, size, nom, children }) {
  const [, relire] = useState(0);
  useEffect(() => {
    if (PRETS.has(src)) return undefined;
    let vivant = true;
    preparer(src).then(() => { if (vivant) relire(n => n + 1); });
    return () => { vivant = false; };
  }, [src]);
  const calques = PRETS.get(src);
  if (!calques) return children;
  return (
    <span role="img" aria-label={nom} className="o-wx-ico" style={{ position: 'relative', display: 'block', width: size, height: size, overflow: 'hidden', pointerEvents: 'none' }}>
      {calques.map(({ image, styles }, i) => styles.reduceRight(
        (dedans, style, k) => <span key={k === 0 ? i : undefined} style={{ ...PLEIN, ...style }}>{dedans}</span>,
        <img key={i} src={image} alt="" width={size} height={size} style={PLEIN} />,
      ))}
    </span>
  );
}
