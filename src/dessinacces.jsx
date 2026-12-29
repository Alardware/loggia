/* ── Les accès en 3D : la porte, la fenêtre, le garage, le portail, la serrure (26/12, ADR 0425) ──
 *
 * La famille des objets du bas des cartes (ADR 0421) : même angle, même lumière, argent sur un thème sombre, graphite sur un clair.
 *  - Ouvert, un accès laisse passer une lumière chaude ; fermé, il est sobre. On le voit avant de le lire.
 *  - La SERRURE, de près : le bord de la porte. Verrouillée, le pêne sort et l'anneau est vert ; déverrouillée, il est rentré, l'anneau
 *    orange ; en course ou bloquée, à mi-chemin.
 *  - Le GARAGE et le PORTAIL ont neuf positions, sur une bande : une manœuvre se voit avancer (acces.js dit où elle en est). Home
 *    Assistant ne dit pas qu'un portail coulisse : il a deux battants.
 * Un décor, caché au lecteur d'écran, chargé avec la première carte qui en a besoin.
 */
import { useEffect, useRef, useState } from 'react';
import { REDUCE_MOTION } from './ui.jsx';
import { lireCalme } from './calme.js';
import { COURSE_ACCES_MS, POSITIONS_ACCES, accesOuvert, avanceAcces, cheminAcces, couchesAcces, peneDe, trajetAcces } from './acces.js';
import serrureSortiSombre from './assets/acces/serrure-sorti-argent.webp';
import serrureSortiClair from './assets/acces/serrure-sorti-graphite.webp';
import serrureMiSombre from './assets/acces/serrure-mi-argent.webp';
import serrureMiClair from './assets/acces/serrure-mi-graphite.webp';
import serrureRentreSombre from './assets/acces/serrure-rentre-argent.webp';
import serrureRentreClair from './assets/acces/serrure-rentre-graphite.webp';
import porteFermeeSombre from './assets/acces/porte-fermee-argent.webp';
import porteFermeeClair from './assets/acces/porte-fermee-graphite.webp';
import porteOuverteSombre from './assets/acces/porte-ouverte-argent.webp';
import porteOuverteClair from './assets/acces/porte-ouverte-graphite.webp';
import fenetreFermeeSombre from './assets/acces/fenetre-fermee-argent.webp';
import fenetreFermeeClair from './assets/acces/fenetre-fermee-graphite.webp';
import fenetreBasculeeSombre from './assets/acces/fenetre-basculee-argent.webp';
import fenetreBasculeeClair from './assets/acces/fenetre-basculee-graphite.webp';
import fenetreOuverteSombre from './assets/acces/fenetre-ouverte-argent.webp';
import fenetreOuverteClair from './assets/acces/fenetre-ouverte-graphite.webp';
import garageSombre from './assets/acces/garage-argent.webp';
import garageClair from './assets/acces/garage-graphite.webp';
import portailSombre from './assets/acces/portail-argent.webp';
import portailClair from './assets/acces/portail-graphite.webp';

const IMAGES = {
  'serrure-sorti': [serrureSortiSombre, serrureSortiClair],
  'serrure-mi': [serrureMiSombre, serrureMiClair],
  'serrure-rentre': [serrureRentreSombre, serrureRentreClair],
  'porte-fermee': [porteFermeeSombre, porteFermeeClair],
  'porte-ouverte': [porteOuverteSombre, porteOuverteClair],
  'fenetre-fermee': [fenetreFermeeSombre, fenetreFermeeClair],
  'fenetre-basculee': [fenetreBasculeeSombre, fenetreBasculeeClair],
  'fenetre-ouverte': [fenetreOuverteSombre, fenetreOuverteClair],
  'garage': [garageSombre, garageClair],
  'portail': [portailSombre, portailClair],
};
/* La largeur d'une vue pour un pixel de haut : la place est faite avant que l'image arrive. */
const LARGEUR = { serrure: 0.885, porte: 0.72, fenetre: 1.065, garage: 1.064, portail: 1.352 };

/** La largeur d'un dessin de cette hauteur. */
export const largeurAcces = (objet, hauteur) => hauteur * LARGEUR[objet];

/* Les deux images, une par thème : la feuille n'en montre qu'une (`o-acces3d`, index.css), et une image cachée ne se télécharge pas —
 * `loading` se pose avant `src`. */
function Deux({ nom, style, couche }) {
  return (<>
    <img className="o-acces3d-sombre" data-couche={couche} loading="lazy" decoding="async" src={IMAGES[nom][0]} alt="" draggable="false" style={style} />
    <img className="o-acces3d-clair" data-couche={couche} loading="lazy" decoding="async" src={IMAGES[nom][1]} alt="" draggable="false" style={style} />
  </>);
}

// Sans `hauteur`, celle de la carte (`--o-acces-h`, index.css) : elle rapetisse avec elle.
const place = (objet, hauteur, opacity) => ({ height: hauteur, aspectRatio: String(LARGEUR[objet]), opacity });

/** Un accès dans un état fixe. `objet` : 'serrure', 'porte' ou 'fenetre' ; `etat` : celui de l'image. */
export function Acces3D({ objet, etat, hauteur, opacity }) {
  return <span aria-hidden="true" className="o-acces3d" data-dessin={objet + '-' + etat} style={place(objet, hauteur, opacity)}><Deux nom={objet + '-' + etat} style={{ width: '100%' }} /></span>;
}

const vue = ({ rang, poids }) => ({ transform: 'translateX(' + -rang * 100 / POSITIONS_ACCES + '%)', opacity: poids });

/** Le garage ou le portail à une position, de 0 (fermé) à 100 (ouvert) : deux images voisines, chacune à son poids (acces.js). */
export function Position3D({ objet, pos = 0, hauteur, opacity, bande = null }) {
  return (
    <span aria-hidden="true" ref={bande} className="o-acces3d" data-dessin={objet + (accesOuvert(pos) ? '-ouvert' : '-ferme')} style={place(objet, hauteur, opacity)}>
      {couchesAcces(pos).map((c, i) => <Deux key={i} nom={objet} couche={i} style={{ width: POSITIONS_ACCES * 100 + '%', ...vue(c) }} />)}
    </span>
  );
}

const POSER_MS = 450;

/* La position DESSINÉE : elle glisse vers celle du trajet — à l'allure du moteur pendant une manœuvre, vite à l'arrivée. Une position
 * publiée en route recale le dessin. « Animations réduites » : aucun glissement, la dernière position connue.
 * Le NAVIGATEUR joue le glissement (`animate`), pas React : une image toutes les 60 ms, posée d'ici, recalculait les styles de la page à
 * chaque fois et prenait presque tout le processeur d'une tablette lente (mesuré le 26/12). La carte se dessine une fois, à l'arrivée ; le
 * glissement la couvre jusque-là. */
function usePosition({ etat, publiee, ordre, depuis }) {
  const { ici, vers, lent } = trajetAcces({ etat, publiee, ordre });
  const fixe = REDUCE_MOTION || lireCalme();
  const manoeuvre = etat === 'opening' || etat === 'closing';
  const [pos, setPos] = useState(() => (lent && manoeuvre && !fixe ? avanceAcces({ ici, vers }, publiee == null ? Date.now() - Date.parse(depuis) : 0) : ici));
  const bande = useRef(null), course = useRef({ de: pos, vers: pos, jeux: [] });
  useEffect(() => {
    const c = course.current, joue = c.jeux[0] && c.jeux[0].effect.getComputedTiming().progress;
    const dessinee = joue == null ? c.vers : c.de + (c.vers - c.de) * joue;
    const de = lent && publiee != null ? ici : dessinee, but = fixe ? ici : lent ? vers : ici;
    c.jeux.forEach((j) => j.cancel());
    course.current = { de, vers: but, jeux: [] };
    setPos(but);
    // Celles du thème affiché seulement : une image cachée ne va pas à la carte graphique, et son animation réveillerait la page à chaque image.
    const images = bande.current && bande.current.querySelectorAll ? [...bande.current.querySelectorAll('img')].filter((im) => im.getClientRects().length) : [];
    if (fixe || de === but || !images.length || !images[0].animate) return;
    const chemins = cheminAcces(de, but).map((l) => l.map((p) => ({ offset: p.part, ...vue(p) })));
    const allure = lent ? { duration: Math.abs(but - de) / 100 * COURSE_ACCES_MS, easing: 'linear' } : { duration: POSER_MS, easing: 'ease-out' };
    course.current.jeux = images.map((im) => im.animate(chemins[+im.dataset.couche], allure));
  }, [ici, vers, lent, publiee, fixe]);
  return [pos, bande];
}

function AccesMotorise({ quoi, etat, publiee = null, ordre = null, depuis = null, hauteur }) {
  const [pos, bande] = usePosition({ etat, publiee, ordre, depuis });
  return <Position3D objet={quoi} pos={pos} hauteur={hauteur} bande={bande} />;
}

/** `quoi` : 'serrure', 'garage' ou 'portail' ; `etat` : celui de Home Assistant. */
export default function DessinAcces({ quoi, etat, hauteur, ...reste }) {
  return quoi === 'serrure' ? <Acces3D objet="serrure" etat={peneDe(etat)} hauteur={hauteur} /> : <AccesMotorise quoi={quoi} etat={etat} hauteur={hauteur} {...reste} />;
}
