/* ── La carte et la popup d'un appareil d'électroménager (lot G, ADR 0409 ; M1, première étape : la LECTURE) ──
 *
 * Chargées à la demande par la coquille des appareils composés (`cartes/compose.jsx`) : une maison sans électroménager connecté
 * n'en télécharge rien. Ce qu'elles disent vient de `electromenager.js` ; ici on lit l'historique (une fois) et on affiche.
 *
 * LA CARTE, le gabarit commun : large (184) — la plaque, le temps qui reste à droite, le nom et l'état dessous, au pied la barre
 * du programme quand l'appareil la publie ; compacte (88) : la plaque, le nom, l'état, ce qui reste. Une plaque violette en
 * marche, ambre en pause ou à un départ différé, verte à la fin, rouge en erreur ; grise sinon.
 *
 * LA POPUP, sans onglets, à la hauteur de son contenu, UNE croix (`EnteteFiche`) : l'état en tête (« En marche », « Terminé »),
 * « Fin à 16:40 · reste 1 h 12 », le rappel « Terminé il y a 25 min, porte pas rouverte », puis les rangées que l'appareil publie —
 * programme, phase, avancement, porte, puissance, alertes. En pied, « L'appareil » ouvre la fiche universelle. RIEN ne se commande :
 * on lit, on prévient.
 */
import { useState, useEffect, useRef } from 'react';
import { Fi, Surface, nomCarte } from './ui.jsx';
import { Ico } from './icones.jsx';
import { tr } from './i18n.js';
import { LISERE } from './styles.js';
import { EnteteFiche, PETITES_CAPITALES, filet } from './fichecommune.jsx';
import { RM_CARD_HAUT, RM_GAUCHE, RM_ICO, RM_MILIEU, RM_NAME, RM_SUB } from './cartes/briques.jsx';
import { ChiffreNomme, ChiffreNommeHaut } from './cartes/robot.jsx';
import { SURF_CARTE, lavisCarte } from './app/noyau.jsx';
import { nomZoneDe } from './state.js';
import { nomGenre } from './composes.js';
import { lireHistoriques } from './historiquegroupe.js';
import { useHorloge } from './prisesetat.js';
import { vueElectro, rappelPorte, etatDeElectro, estLinge, enMarche } from './electromenager.js';
import { vif } from './ambrevif.js';
import { PiedCarte } from './cartes/pied.jsx';

const Sans = ({ children }) => children;
const MINUTE = 60000;
const FENETRE_MS = 48 * 3600000;

/** Le rappel de la porte, lu dans l'historique de 48 h — seulement quand l'appareil a fini et que sa porte est fermée. Relu quand
 *  l'état ou la porte change. Sans lecture : null, jamais de rappel au hasard. */
function useRappelPorte(hass, c, S) {
  const [rappel, setRappel] = useState(null);
  const hRef = useRef(hass);
  hRef.current = hass;
  const termine = etatDeElectro(c, S) === 'termine' && !!c.porte;
  const cle = termine ? [c.etat, S[c.etat] && S[c.etat].state, c.porte, S[c.porte] && S[c.porte].state].join('|') : '';
  useEffect(() => {
    const h = hRef.current;
    if (!cle || !h || typeof h.callApi !== 'function') { setRappel(null); return undefined; }
    let vivant = true;
    const debut = Date.now() - FENETRE_MS;
    lireHistoriques(h, new Date(debut).toISOString(), [c.etat, c.porte]).then((r) => {
      if (!vivant) return;
      const pts = (liste) => (Array.isArray(liste) ? liste.map(p => ({ t: Date.parse(p.last_changed || p.last_updated), s: String(p.state) })).filter(p => Number.isFinite(p.t)).sort((a, b) => a.t - b.t) : null);
      setRappel(rappelPorte(pts(r && r[c.etat]), pts(r && r[c.porte]), debut));
    }, () => { if (vivant) setRappel(null); });
    return () => { vivant = false; };
  }, [cle, c.etat, c.porte]);
  return termine ? rappel : null;
}

function useVueElectro(c, hass, nom) {
  const S = (hass && hass.states) || {};
  const rappel = useRappelPorte(hass, c, S);
  // Le temps qui reste avance : un battement par minute, tant que quelque chose tourne.
  const etat = etatDeElectro(c, S);
  useHorloge(etat === 'marche' || etat === 'pause' || etat === 'termine', MINUTE);
  return vueElectro({ c, S, nom, hass, rappel });
}

/** La barre du programme : le fond creux, l'avancement à la teinte de l'état. */
const Barre = ({ pct, teinte, hauteur = 5 }) => (
  <span aria-hidden="true" style={{ display: 'block', flex: 1, minWidth: 0, height: hauteur, borderRadius: hauteur / 2, background: 'var(--o-well)', overflow: 'hidden' }}>
    <span style={{ display: 'block', height: '100%', width: '100%', borderRadius: hauteur / 2, background: vif(teinte), transform: 'translateX(' + (Math.max(0, Math.min(100, pct || 0)) - 100) + '%)', transition: 'transform var(--o-dur-lente) var(--o-courbe)' }} />
  </span>
);

export function CarteElectro({ c, hass, nom = null, chip = false, onOpen = null, Glyphe = Sans }) {
  const v = useVueElectro(c, hass, nom);
  const [fond, encre] = v.plaque;
  const ch = v.chiffre;
  const label = nomCarte(v.nom, v.phrase.texte, ch ? ch.nom + ' ' + ch.v : null);
  const teinte = v.etat === 'erreur' || v.etat === 'abandon' ? 'var(--o-bad-rgb)' : v.etat === 'pause' || v.etat === 'action' ? 'var(--o-warn-rgb)' : null;
  const fondCarte = teinte ? lavisCarte(teinte, .12, .03) : SURF_CARTE;
  // Son programme en cours, l'icône bouge, au ralenti (ADR 0425) : le tambour tourne, l'eau tombe. Fini ou en pause, elle s'arrête.
  const anime = v.etat === 'marche' && !v.mort ? 'lent' : false;
  const plaque = (style, taille) => <span className={chip ? 'o-cvico' : undefined} style={style}><Glyphe id={v.ancre} size={taille} anime={anime}><Ico name={v.icone} size={taille} anime={anime} /></Glyphe></span>;
  if (chip) {
    return (
      <div className={'o-piece o-cvdense' + (v.mort ? ' o-panne' : '')} data-electromenager={v.etat || 'inconnu'}
        style={{ position: 'relative', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '12px 14px', borderRadius: 'var(--o-radius,18px)', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE }}>
        {onOpen && <Surface onClick={onOpen} label={label} />}
        <div className="o-cvrow" style={{ display: 'flex', alignItems: 'center' }}>
          {plaque({ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: fond, color: encre }, 15)}
          <div className="o-cvtxt">
            <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.nom}</div>
            <div style={{ fontSize: 12, fontWeight: 500, color: v.phrase.encre, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.phrase.texte}</div>
          </div>
          {ch && <span className="o-cvmesure" style={{ fontSize: 13, fontWeight: 800, flexShrink: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: ch.couleur }}>{ch.v}</span>}
        </div>
      </div>
    );
  }
  /* Le bas (ADR 0421) : la barre du programme tant qu'il avance ; sinon le lave-linge et le sèche-linge montrent leur objet — le
   * chiffre monte alors dans le coin —, les autres leur journée. */
  const linge = !v.mort && v.avancement == null && estLinge(c, (hass && hass.states) || {}, v.nom);
  return (
    <div className={'o-rmcard o-gabarit' + (v.mort ? ' o-panne' : '')} data-electromenager={v.etat || 'inconnu'} data-objet={linge ? 'linge' : undefined}
      style={{ ...RM_CARD_HAUT, position: 'relative', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE }}>
      {onOpen && <Surface onClick={onOpen} label={label} />}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        {plaque(RM_ICO(fond, encre), 17)}
        {ch && <ChiffreNommeHaut v={ch.v} u={ch.u} nom={ch.nom} couleur={ch.couleur} />}
        {ch && linge && <span data-coin="" className="o-seul-large" style={{ display: 'flex', alignItems: 'flex-start', height: 38, flexShrink: 0 }}><ChiffreNomme v={ch.v} u={ch.u} nom={ch.nom} couleur={ch.couleur} /></span>}
      </div>
      <div style={RM_MILIEU}>
        <div style={RM_GAUCHE}>
          <div className="o-gab-nom" style={{ ...RM_NAME, fontSize: 15 }}>{v.nom}</div>
          <div className="o-gab-phrase" style={{ ...RM_SUB, color: v.phrase.encre, '--o-n': Math.max(1, v.phrase.texte.length) }}>{v.phrase.texte}</div>
        </div>
        {ch && !linge && <ChiffreNomme v={ch.v} u={ch.u} nom={ch.nom} couleur={ch.couleur} />}
      </div>
      {v.avancement != null && (
        <div data-barre="" style={{ marginTop: 'auto', paddingTop: 10, display: 'flex' }}>
          <Barre pct={v.avancement} teinte={encre} />
        </div>
      )}
      {v.avancement == null && !v.mort && (linge ? <PiedCarte objet={'linge-' + (v.etat === 'marche' ? 'marche' : 'arret')} />
        : <PiedCarte jour={[c.etat]} hass={hass} actif={enMarche} />)}
    </div>
  );
}

const PANNEAU = { marginTop: 12, borderRadius: 18, background: 'var(--o-s3)', border: LISERE, overflow: 'hidden' };
const RANGEE = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px' };
const VALEUR = { fontSize: 15, fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right', flexShrink: 1, minWidth: 0, overflowWrap: 'anywhere' };

export function FicheElectro({ c, hass, nom = null, onFiche = null, Glyphe = null }) {
  const v = useVueElectro(c, hass, nom);
  const zone = nomZoneDe(v.ancre);
  const genre = nomGenre(v.genre);
  const fond = v.etat === 'erreur' || v.etat === 'abandon' ? 'rgba(var(--o-bad-rgb),.08)' : v.etat === 'pause' || v.etat === 'action' ? 'rgba(var(--o-warn-rgb),.08)' : 'var(--o-s3)';
  const sous = [v.fin, v.reste ? tr('reste {d}', { d: v.reste }) : null].filter(Boolean).join(' · ');
  const rangees = [
    v.programme ? ['programme', tr('Programme'), v.programme] : null,
    v.phase ? ['phase', tr('Phase'), v.phase] : null,
    v.avancement != null ? ['avancement', tr('Avancement'), Math.round(v.avancement) + ' %'] : null,
    v.porte ? ['porte', tr('Porte'), v.porte.ouverte ? tr('Ouverte') : tr('Fermée')] : null,
    v.puissance ? ['puissance', tr('Puissance'), Math.round(v.puissance.v) + ' ' + v.puissance.u] : null,
  ].filter(Boolean);
  return (
    <div>
      <EnteteFiche nom={v.nom}
        plaque={{ fond: v.plaque[0], encre: v.plaque[1], icone: v.icone, glyphe: Glyphe ? <Glyphe id={v.ancre} size={18}><Ico name={v.icone} size={18} /></Glyphe> : <Ico name={v.icone} size={18} /> }}
        sousNom={zone ? zone + ' · ' + genre : genre} />
      <div data-tete="" style={{ marginTop: 18, padding: 18, borderRadius: 18, background: fond, border: LISERE }}>
        <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.1, overflowWrap: 'anywhere', color: v.phrase.encre === 'var(--o-text2)' ? 'var(--o-text)' : v.phrase.encre }}>{v.phrase.texte}</div>
        {sous && <div data-fin="" style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', marginTop: 6 }}>{sous}</div>}
        {v.avancement != null && <div style={{ display: 'flex', marginTop: 14 }}><Barre pct={v.avancement} teinte={v.plaque[1]} hauteur={8} /></div>}
      </div>
      {v.rappel && (
        <div data-rappel="" style={{ ...PANNEAU, ...RANGEE, background: 'rgba(var(--o-warn-rgb),.10)' }}>
          <Fi i="bell-ring" size={14} />
          <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: 'var(--o-warn)' }}>{v.rappel.texte}</span>
        </div>
      )}
      {rangees.length > 0 && (
        <div data-lignes="" style={PANNEAU}>
          {rangees.map(([cle, nomRangee, valeur], i) => (
            <div key={cle} data-rangee={cle} style={{ ...RANGEE, borderTop: filet(i) }}>
              <span style={{ ...PETITES_CAPITALES, flexShrink: 0 }}>{nomRangee}</span>
              <span style={VALEUR}>{valeur}</span>
            </div>
          ))}
        </div>
      )}
      {v.alertes.length > 0 && (
        <div data-lignes="alertes" style={PANNEAU}>
          {v.alertes.map((a, i) => (
            <div key={a.id} data-alerte="" style={{ ...RANGEE, borderTop: filet(i) }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, color: 'var(--o-warn)' }}>
                <Fi i="triangle-warning" size={14} />
                <span style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.nom}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      {onFiche && v.ancre && (
        <button type="button" onClick={() => onFiche(v.ancre)} style={{ ...PANNEAU, ...RANGEE, width: '100%', cursor: 'pointer', color: 'var(--o-text)', fontFamily: 'inherit', textAlign: 'left' }}>
          <span style={{ flex: 1, fontSize: 14, fontWeight: 700 }}>{tr('L’appareil')}</span><Fi i="angle-small-right" size={14} />
        </button>
      )}
    </div>
  );
}
