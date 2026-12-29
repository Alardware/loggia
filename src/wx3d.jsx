// Fond météo de l'Accueil : l'hôte React du ciel <loggia-ciel> (src/ciel.js).
// Le ciel lui-même — shader, particules, qualité auto — vient du handoff
// « Loggia themes redesign » (17/10/2026) et vit dans ciel.js ; ici, seulement
// ce que Loggia lui passe : la condition de Home Assistant, l'heure, le vrai
// lever et le vrai coucher, la qualité choisie sur CET appareil, la hauteur de
// l'en-tête (le soleil et la lune restent dessous) et les cartes sur lesquelles
// la pluie rebondit et que la foudre éclaire.
import { useEffect, useRef, useState } from 'react';
import { lireQualiteCiel, lireVitreCiel, EVT_QUALITE_CIEL } from './wxpresets.js';
import './ciel.js';

/* Les cartes dont le haut reçoit les gouttes (« plocs » de la maquette, posés
 * sur ses `.o-hov`) : scénarios, pièces, widgets du rail. Les tuiles de la
 * bannière n'en sont pas, comme dans la maquette. */
const PLOC = '.grid-qscenes > button, .o-piece, .o-rail-col > *';

export default function WeatherGL({ condition = 'partlycloudy', heure = null, lever = null, coucher = null, sombre = false, onVu = null }) {
  const hote = useRef(null);
  const [qualite, setQualite] = useState(lireQualiteCiel);
  const [vitre, setVitre] = useState(lireVitreCiel);
  const [marge, setMarge] = useState(0);
  useEffect(() => {
    const relis = () => { setQualite(lireQualiteCiel()); setVitre(lireVitreCiel()); };
    window.addEventListener(EVT_QUALITE_CIEL, relis);
    return () => window.removeEventListener(EVT_QUALITE_CIEL, relis);
  }, []);
  /* La première image du ciel : l'Accueil ne le montre qu'à ce moment. Sur une qualité fixe ou sans WebGL, elle est
   * dessinée avant cet effet. */
  useEffect(() => {
    const el = hote.current;
    if (!el || !onVu) return undefined;
    if (el.vu) { onVu(); return undefined; }
    el.surVu = onVu;
    return () => { el.surVu = null; };
  }, [onVu]);
  useEffect(() => {
    const hdr = document.querySelector('.loggia-hdr');
    if (!hdr) return undefined;
    const lis = () => setMarge(Math.round(hdr.getBoundingClientRect().height));
    lis();
    const ro = new ResizeObserver(lis);
    ro.observe(hdr);
    return () => ro.disconnect();
  }, []);
  /* Ciel sombre (la nuit, l'orage) : en thème clair, la maquette passe en
   * blanc les titres de section posés SUR le ciel, et eux seuls — « Pièces »,
   * plus bas, reste sur le fond clair. L'ordre des sections se règle : on
   * mesure donc lesquelles sont dans le haut du ciel, et on le refait quand
   * l'Accueil change de taille. Le CSS n'en tient compte qu'en thème clair. */
  /* PAR TOUT CIEL (audit du 12/11) : de jour aussi, un titre posé sur la photo — « Favoris », « Scénarios », et ce qui les
   * accompagne à droite — se perdait, gris sur un ciel clair, surtout sur tablette, où le ciel descend plus bas. Toute ligne de
   * titre posée sur le ciel reçoit donc `o-ciel-titre`, par ciel clair comme sombre : l'encre du texte posé sur le ciel et une
   * ombre douce, tirées du thème (index.css). `o-sur-ciel` garde son sens : sur un ciel SOMBRE seulement. */
  useEffect(() => {
    const contenu = document.querySelector('.loggia-content');
    const ciel = document.querySelector('.o-wx3d'), gl = hote.current;
    const lignes = () => [...document.querySelectorAll('.loggia-content h2')].map((h) => h.parentElement);
    const effacer = () => lignes().forEach((l) => { l.classList.remove('o-sur-ciel'); l.classList.remove('o-ciel-titre'); });
    if (!contenu || !ciel) { effacer(); return undefined; }
    if (!sombre) lignes().forEach((l) => l.classList.remove('o-sur-ciel'));
    const marque = () => {
      // Le ciel clair de nuit reste aux trois quarts sombre jusqu'à 85 % de sa hauteur (mesuré dans la démo) ; plus bas, il se fond dans la page.
      const c = ciel.getBoundingClientRect(), lim = c.top + c.height * 0.85;
      /* Sous un fond DÉGRADÉ ou une photo (Saphir, Acier, Brume…), le masque d'index.css efface le ciel dès 58 % de sa hauteur :
       * à 85 %, la nuit en thème clair, la ligne « Favoris » tombait sur le fondu déjà clair et s'écrivait en blanc dessus (≈ 1,2:1,
       * 14/12). Le blanc s'arrête donc là où le ciel masqué est encore sombre (72 %, mesuré dans la démo) ; plus bas, la ligne
       * garde l'encre du thème et son halo clair (`o-ciel-titre` seul). Sans masque, rien ne change.
       * Le ciel EN VOLUME dit lui-même où il s'éclaircit (`data-bas`, ciel.js) : plus haut que le ciel « Léger », et pas à la même
       * hauteur sous l'orage, au crépuscule et la nuit. */
      const cs = getComputedStyle(ciel), masque = (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none';
      const part = Math.min(masque ? 0.72 : 0.85, Number(gl && gl.dataset.bas) || 1), limSombre = c.top + c.height * part;
      lignes().forEach((l) => { const r = l.getBoundingClientRect(); l.classList.toggle('o-ciel-titre', (r.top + r.bottom) / 2 < lim); });
      if (sombre) lignes().forEach((l) => { const r = l.getBoundingClientRect(); l.classList.toggle('o-sur-ciel', (r.top + r.bottom) / 2 < limSombre); });
    };
    marque();
    const ro = new ResizeObserver(marque);
    ro.observe(contenu);
    // Le ciel a changé de dessin ou de moment (il arrive, la nuit tombe, l'appareil peine et passe au « Léger ») : la limite n'est plus la même.
    const mo = new MutationObserver(marque);
    if (gl) mo.observe(gl, { attributes: true, attributeFilter: ['data-bas'] });
    return () => { ro.disconnect(); mo.disconnect(); effacer(); };
  }, [sombre]);
  return (
    <loggia-ciel ref={hote} aria-hidden="true" meteo={condition} heure={heure == null ? 'auto' : String(heure)}
      lever={lever == null ? undefined : String(lever)} coucher={coucher == null ? undefined : String(coucher)}
      qualite={qualite} vitre={vitre ? 'oui' : undefined} data-ploc={PLOC} data-eclat="" data-marge-haut={String(marge)} />
  );
}
