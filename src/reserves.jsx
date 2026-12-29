/* ── La carte et la popup de la cuve et de l'imprimante (lot C, M4 et M13 ; ADR 0405) ──
 *
 * Chargées à la demande par la coquille des appareils composés (`cartes/compose.jsx`) : une maison sans cuve ni imprimante n'en
 * télécharge rien. Ce qu'elles disent vient de `reservesvue.js` ; ici on lit l'historique (une fois) et on affiche.
 *
 * LA CARTE, le gabarit commun : large (184) — la plaque, le chiffre nommé à droite (le niveau de la cuve, l'encre la plus basse),
 * le nom et la phrase dessous, et au pied une jauge par cartouche (ou celle de la cuve) ; compacte (88) : la plaque, le nom, la
 * phrase, le chiffre. Une imprimante hors ligne reste grise, jamais rouge : elle dort.
 *
 * LA POPUP, sans onglets, à la hauteur de son contenu, UNE croix (`EnteteFiche`) : la phrase en tête, une rangée par cartouche
 * (sa jauge, son %, « environ 5 semaines » quand l'historique le permet), les pièces d'usure ; pour la cuve, sa quantité, la date
 * de commande et — à un administrateur — le délai de livraison. En pied, « L'appareil » ouvre la fiche universelle. Rien ne se
 * commande : on lit, on prévient.
 */
import { useState, useEffect, useRef } from 'react';
import { Fi, Surface, nomCarte } from './ui.jsx';
import { tr } from './i18n.js';
import { LISERE } from './styles.js';
import { EnteteFiche, PasAPas, PETITES_CAPITALES, filet, useJoursRestants } from './fichecommune.jsx';
import { RM_CARD_HAUT, RM_GAUCHE, RM_ICO, RM_MILIEU, RM_NAME, RM_SUB } from './cartes/briques.jsx';
import { ChiffreNomme, ChiffreNommeHaut } from './cartes/robot.jsx';
import { SURF_CARTE, lavisCarte } from './app/noyau.jsx';
import { nomZoneDe, cfgVal, cfgSet, compteOrdinaire } from './state.js';
import { nomGenre, niveauCuve } from './composes.js';
import { lireHistoriques } from './historiquegroupe.js';
import { pointsDeListe } from './restant.js';
import { vueCuve, vueImprimante, horsLigne, ENCRES } from './reservesvue.js';

const Sans = ({ children }) => children;
const MUETS = ['unavailable', 'unknown'];
const chiffre = (S, id) => { const st = id && S[id]; const n = st && MUETS.indexOf(String(st.state)) < 0 ? Number(st.state) : NaN; return Number.isFinite(n) ? n : null; };
import { CLE_CUVES, DELAI_MAX, UNITES_DISTANCE, avecDelai, reglageCuve } from './cuves.js';
import { vif } from './ambrevif.js';

/* Les derniers niveaux connus d'une imprimante qui dort : son mois d'historique, lu UNE fois, quand elle ne répond plus. */
function useDerniers(hass, ids, actif) {
  const [lu, setLu] = useState({});
  const hRef = useRef(hass);
  hRef.current = hass;
  const cle = actif ? ids.slice().sort().join(',') : '';
  useEffect(() => {
    const h = hRef.current;
    if (!cle || !h || typeof h.callApi !== 'function') return undefined;
    let vivant = true;
    lireHistoriques(h, new Date(Date.now() - 30 * 86400000).toISOString(), cle.split(',')).then((r) => {
      if (!vivant) return;
      const out = {};
      cle.split(',').forEach((id) => { const p = pointsDeListe(r && r[id]); if (p.length) out[id] = p[p.length - 1].v; });
      setLu(out);
    }, () => {});
    return () => { vivant = false; };
  }, [cle]);
  return actif ? lu : {};
}

/** La vue d'une cuve ou d'une imprimante, historique compris. `popup` : l'estimation de chaque cartouche (90 jours lus). */
function useVueReserve(c, hass, nom, popup = false) {
  const S = (hass && hass.states) || {};
  const imprimante = c.genre === 'imprimante';
  const derniers = useDerniers(hass, imprimante ? c.encres : [], imprimante && horsLigne(c, S));
  const suivie = imprimante ? null : c.niveau || c.volume;
  const actuel = imprimante ? null : (c.niveau ? niveauCuve(c, S) : chiffre(S, suivie));
  // Une cuve désignée en distance : l'historique est en millimètres ou en centimètres, le niveau en % de la hauteur (lot C2, ADR 0414).
  const echelle = c.distance ? 100 / (c.distance.hauteur * UNITES_DISTANCE[c.distance.unite]) * (UNITES_DISTANCE[((S[c.niveau] || {}).attributes || {}).unit_of_measurement] || 1) : 1;
  // Une recharge : 3 points de la cuve, ou 3 % de ce qu'elle contient ; une cartouche neuve : 20 points.
  const demandes = imprimante
    ? (popup ? c.encres.filter(id => chiffre(S, id) != null).map(id => ({ id, niveau: chiffre(S, id), saut: 20 })) : [])
    : actuel != null ? [{ id: suivie, niveau: actuel, saut: c.niveau ? 3 : Math.max(20, actuel * 0.03), echelle }] : [];
  const jours = useJoursRestants(hass, demandes, imprimante ? 90 : 30);
  if (imprimante) return vueImprimante({ c, S, nom, derniers, jours });
  const delai = reglageCuve(cfgVal(CLE_CUVES, null), c.appareil).delai;
  return vueCuve({ c, S, nom, jours: jours[suivie] != null ? jours[suivie] : null, delai });
}

/** Une jauge : le fond creux, le niveau à sa teinte. */
const Jauge = ({ niveau, teinte, hauteur = 6 }) => (
  <span aria-hidden="true" style={{ display: 'block', flex: 1, minWidth: 0, height: hauteur, borderRadius: hauteur / 2, background: 'var(--o-well)', overflow: 'hidden' }}>
    <span style={{ display: 'block', height: '100%', width: Math.max(0, Math.min(100, niveau || 0)) + '%', borderRadius: hauteur / 2, background: vif(teinte) }} />
  </span>
);
/** Les jauges d'une carte : une par cartouche, ou celle de la cuve. */
const jaugesDe = (v) => (v.genre === 'imprimante'
  ? v.cartouches.filter(e => e.niveau != null).map(e => ({ cle: e.id, niveau: e.niveau, teinte: e.ton ? ENCRES[e.ton] : e.ancien ? 'var(--o-text3)' : e.teinte }))
  : v.niveau != null ? [{ cle: 'cuve', niveau: v.niveau, teinte: v.ton ? ENCRES[v.ton] : 'var(--o-cyan)' }] : []);

export function CarteReserve({ c, hass, nom = null, chip = false, onOpen = null, Glyphe = Sans }) {
  const v = useVueReserve(c, hass, nom);
  const [fond, encre] = v.plaque;
  const ch = v.chiffre;
  const label = nomCarte(v.nom, v.phrase.texte, ch ? ch.nom + ' ' + ch.v + ' ' + ch.u : null);
  const teinte = v.phrase.encre === ENCRES.bad ? 'var(--o-bad-rgb)' : v.phrase.encre === ENCRES.warn ? 'var(--o-warn-rgb)' : null;
  const fondCarte = teinte ? lavisCarte(teinte, .12, .03) : SURF_CARTE;
  const plaque = (style, taille) => <span className={chip ? 'o-cvico' : undefined} style={style}><Glyphe id={v.ancre} size={taille}><Fi i={v.icone} size={taille} /></Glyphe></span>;
  if (chip) {
    return (
      <div className={'o-piece o-cvdense' + (v.mort ? ' o-panne' : '')} data-reserve={v.genre}
        style={{ position: 'relative', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '12px 14px', borderRadius: 'var(--o-radius,18px)', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE, boxShadow: 'var(--o-shadow,0 10px 26px rgba(0,0,0,.3))' }}>
        {onOpen && <Surface onClick={onOpen} label={label} />}
        <div className="o-cvrow" style={{ display: 'flex', alignItems: 'center' }}>
          {plaque({ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: fond, color: encre }, 15)}
          <div className="o-cvtxt">
            <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.nom}</div>
            <div style={{ fontSize: 12, fontWeight: 500, color: v.phrase.encre, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.phrase.texte}</div>
          </div>
          {ch && <span className="o-cvmesure" style={{ fontSize: 13, fontWeight: 800, flexShrink: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: ch.couleur }}>{ch.v}{' ' + ch.u}</span>}
        </div>
      </div>
    );
  }
  const jauges = jaugesDe(v);
  return (
    <div className={'o-rmcard o-gabarit' + (v.mort ? ' o-panne' : '')} data-reserve={v.genre}
      style={{ ...RM_CARD_HAUT, position: 'relative', cursor: onOpen ? 'pointer' : 'default', background: fondCarte, border: LISERE }}>
      {onOpen && <Surface onClick={onOpen} label={label} />}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        {plaque(RM_ICO(fond, encre), 17)}
        {ch && <ChiffreNommeHaut v={ch.v} u={ch.u} nom={ch.nom} couleur={ch.couleur} />}
      </div>
      <div style={RM_MILIEU}>
        <div style={RM_GAUCHE}>
          <div className="o-gab-nom" style={{ ...RM_NAME, fontSize: 15 }}>{v.nom}</div>
          <div className="o-gab-phrase" style={{ ...RM_SUB, color: v.phrase.encre, '--o-n': Math.max(1, v.phrase.texte.length) }}>{v.phrase.texte}</div>
        </div>
        {ch && <ChiffreNomme v={ch.v} u={ch.u} nom={ch.nom} couleur={ch.couleur} />}
      </div>
      {jauges.length > 0 && (
        <div data-jauges="" style={{ marginTop: 'auto', paddingTop: 10, display: 'flex', gap: 6 }}>
          {jauges.map(j => <Jauge key={j.cle} niveau={j.niveau} teinte={j.teinte} />)}
        </div>
      )}
    </div>
  );
}

const PANNEAU = { marginTop: 12, borderRadius: 18, background: 'var(--o-s3)', border: LISERE, overflow: 'hidden' };
const RANGEE = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px' };
const VALEUR = { fontSize: 15, fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right', flexShrink: 0 };

/* Le délai de livraison d'une cuve : un administrateur le règle, jour par jour ; à 0, « Aucun » — et pas de date de commande. */
function DelaiLivraison({ appareil }) {
  const actuel = reglageCuve(cfgVal(CLE_CUVES, null), appareil).delai;
  // Le délai se règle SANS perdre la désignation de la cuve (lot C2, ADR 0414) : `avecDelai` garde le capteur et la hauteur.
  const poser = (n) => cfgSet({ [CLE_CUVES]: (avant) => avecDelai(avant, appareil, n) });
  return (
    <div data-rangee="delai" style={{ ...RANGEE, flexWrap: 'wrap', borderTop: filet(1) }}>
      <span style={{ ...PETITES_CAPITALES, flexShrink: 0 }}>{tr('Délai de livraison')}</span>
      <PasAPas valeur={actuel ? tr('{n} j', { n: actuel }) : tr('Aucun')} nom={tr('Délai de livraison')}
        moins={() => poser(Math.max(0, actuel - 1))} plus={() => poser(Math.min(DELAI_MAX, actuel + 1))} peutMoins={actuel > 0} peutPlus={actuel < DELAI_MAX} />
    </div>
  );
}

export function FicheReserve({ c, hass, nom = null, onFiche = null, Glyphe = null }) {
  const v = useVueReserve(c, hass, nom, true);
  const zone = nomZoneDe(v.ancre);
  const genre = nomGenre(v.genre);
  const admin = !compteOrdinaire(hass);
  const fond = v.phrase.encre === ENCRES.bad ? 'rgba(var(--o-bad-rgb),.08)' : v.phrase.encre === ENCRES.warn ? 'rgba(var(--o-warn-rgb),.08)' : 'var(--o-s3)';
  const sous = v.genre === 'cuve'
    ? [v.quantite, v.niveau != null ? v.chiffre.v + ' %' : null].filter(Boolean).join(' · ')
    : v.message;
  return (
    <div>
      <EnteteFiche nom={v.nom}
        plaque={{ fond: v.plaque[0], encre: v.plaque[1], icone: v.icone, glyphe: Glyphe ? <Glyphe id={v.ancre} size={18}><Fi i={v.icone} size={18} /></Glyphe> : null }}
        sousNom={zone ? zone + ' · ' + genre : genre} />
      <div data-tete="" style={{ marginTop: 18, padding: 18, borderRadius: 18, background: fond, border: LISERE }}>
        <div style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.1, overflowWrap: 'anywhere', color: v.phrase.encre === 'var(--o-text2)' ? 'var(--o-text)' : v.phrase.encre }}>{v.phrase.texte}</div>
        {sous && <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', marginTop: 6 }}>{sous}</div>}
        {v.genre === 'cuve' && v.niveau != null && <div style={{ display: 'flex', marginTop: 14 }}><Jauge niveau={v.niveau} teinte={v.ton ? ENCRES[v.ton] : 'var(--o-cyan)'} hauteur={8} /></div>}
      </div>
      {v.genre === 'cuve' && (v.commande || admin) && (
        <div data-lignes="" style={PANNEAU}>
          {v.commande && (
            <div data-rangee="commande" style={RANGEE}>
              <span style={{ ...PETITES_CAPITALES, flexShrink: 0 }}>{tr('Commande')}</span>
              <span style={{ ...VALEUR, flexShrink: 1, color: v.commande.ton ? ENCRES[v.commande.ton] : 'var(--o-text)' }}>{v.commande.texte}</span>
            </div>
          )}
          {admin && <DelaiLivraison appareil={c.appareil} />}
        </div>
      )}
      {v.genre === 'imprimante' && v.cartouches.length > 0 && (
        <div data-lignes="" style={PANNEAU}>
          {v.cartouches.map((e, i) => (
            <div key={e.id} data-cartouche="" style={{ ...RANGEE, flexDirection: 'column', alignItems: 'stretch', gap: 8, borderTop: filet(i) }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, flexShrink: 0, background: vif(e.teinte), border: 'var(--o-bw,1px) solid var(--o-bd2)' }} />
                <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.nom}</span>
                <span style={{ ...VALEUR, color: e.ton ? ENCRES[e.ton] : e.ancien ? 'var(--o-text3)' : 'var(--o-text)' }}>{e.niveau != null ? Math.round(e.niveau) + ' %' : '—'}</span>
              </div>
              <div style={{ display: 'flex' }}><Jauge niveau={e.niveau} teinte={e.ton ? ENCRES[e.ton] : e.ancien ? 'var(--o-text3)' : e.teinte} /></div>
              {(e.restant || e.ancien) && <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)' }}>{e.ancien ? tr('Dernier niveau connu') : tr('Vide dans {quand}', { quand: e.restant })}</span>}
            </div>
          ))}
        </div>
      )}
      {v.genre === 'imprimante' && v.usures.length > 0 && (
        <div data-lignes="usures" style={PANNEAU}>
          {v.usures.map((u, i) => (
            <div key={u.id} style={{ ...RANGEE, borderTop: filet(i) }}>
              <span style={{ fontSize: 14, fontWeight: 500, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.nom}</span>
              <span style={VALEUR}>{Math.round(u.niveau) + ' %'}</span>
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
