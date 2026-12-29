/* ── La fiche météo, chargée à la demande (sa maquette « Cartes météo », cadre 1b, 20/10) ──
 *
 * Le widget du rail ouvrait la fiche universelle : neuf lignes sous
 * « Commandes », qui ne contenait aucune commande. La maquette range la popup
 * par QUESTION : maintenant, les heures, la semaine, la vigilance. Les entités
 * restent sous « L'appareil », qui ouvre la fiche universelle par-dessus.
 *
 * Une feuille SANS onglets, sa hauteur suit son contenu :
 *  - l'en-tête commun (`EnteteFiche`) : la plaque de 40 px avec l'icône du
 *    ciel, le nom de la ville, « Météo-France · mis à jour à 14:35 », l'épingle,
 *    la croix ;
 *  - le panneau du haut, teinté au ton de la phrase (froid pour la pluie,
 *    l'orange ou le rouge d'une vigilance) : la bande de vigilance s'il y en a
 *    une, l'icône de 84, le chiffre en 50 / 800, le ciel, « Ressenti 21° ·
 *    Max 24° · Min 11° », la phrase et son conseil ;
 *  - « Prochaines heures » : huit cases, la pluie sous chacune dès 20 % ;
 *  - « 7 jours » : une barre par jour entre son minimum et son maximum sur
 *    l'échelle de la semaine, froid → chaud, le repère d'aujourd'hui ;
 *  - six tuiles, deux par rangée : vent (flèche), humidité, UV (barre des
 *    zones, et son maximum du jour), nuages, pluie du jour, soleil — chacune
 *    seulement si l'entité la donne ; puis la qualité de l'air du dehors et les
 *    pollens (chantier G4, ADR 0303), au même dessin, seulement quand leur
 *    échelle est connue : le chiffre, le mot du rang, le lendemain, une barre
 *    des rangs — une information, sans lavis ;
 *  - « Risques » : pluie, neige, gel sur les prochaines heures — lus dans les capteurs de Météo-France de la même ville quand
 *    il y en a (lot 5 du 31/10, ADR 0309) ; une case sans valeur connue ne s'affiche pas ;
 *  - « Vigilance » : chaque phénomène du capteur et son niveau, en vert au
 *    calme ; la foudre qui approche (lot E, ADR 0407, M19 : « Foudre à 12 km,
 *    il y a 4 min ») ; sans capteur ni foudre, rien ;
 *  - « L'appareil ».
 * Tout ce qui se calcule vit dans meteo.js, testé à sec. Ce module n'exporte
 * qu'un CONTENU : sa coquille (`FicheMeteo`, App.jsx) garde la feuille et pose
 * la frontière Suspense dedans — un morceau introuvable se dit dans la feuille,
 * jamais à la place de l'Accueil.
 */
import { useMemo, useState, useEffect, useRef } from 'react';
import { tr, locale } from './i18n.js';
import { Fi } from './ui.jsx';
import { WeatherIco, haWeatherLabel } from './wxutil.jsx';
import { typesPrevision, degres, estNuit, modeMeteo, heuresMeteo, colonnesHeures, extremesDuJour, nomVille, lieuMaison, phraseMeteo, vigilanceWidget, capteursMeteo, pluieDansLheure } from './meteo.js';
import { semaineMeteo, tuilesMeteo, risquesMeteo, pluieDeLheure, motIntensite, premierePression, tendancePression } from './meteofiche.js';
import { capteursFoudre, useDernierImpact, foudreProche, texteFoudre } from './foudre.js';
import { airDuDehors, pollensDuDehors } from './airdehors.js';
import { LOGGIA_INDEX } from './state.js';
import { usePrevisions, fondTeinte, RGB_TON, ENCRE_TON } from './cartemeteo.jsx';
import { capteurVigilance, niveauDe } from './vigilance.js';
import { EnteteFiche, PETITES_CAPITALES, filet } from './fichecommune.jsx';
import { PANNEAU, RANGEE_SERREE, EN_BOUTON, TITRE, SOUS } from './fichekit.js';
import { vif } from './ambrevif.js';

// En casse de phrase (audit du 08/12, A6).
const PETIT = { fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' };
/* Les cinq zones UV de l'OMS, leur largeur sur la barre (0-2, 3-5, 6-7, 8-10, 11+) et leur jeton. */
const ZONES_UV = [[3, 'var(--o-ok-rgb)'], [3, 'var(--o-gold-rgb)'], [2, 'var(--o-warn-rgb)'], [3, 'var(--o-bad-rgb)'], [2, 'var(--o-purple-rgb)']];
/* Les barres de la semaine : du froid (--o-cold) au chaud (--o-warn2), mêlés selon la place sur l'échelle. */
const chaud = (q) => `color-mix(in oklab, rgb(var(--o-warn2-rgb)) ${Math.round(q * 100)}%, rgb(var(--o-cold-rgb)))`;
const pc = (q) => (q * 100).toFixed(1) + '%';
const NIVEAUX = { vert: { mot: () => tr('Vert'), encre: 'var(--o-ok)' }, jaune: { mot: () => tr('Jaune'), encre: 'var(--o-warn)' }, orange: { mot: () => tr('Orange'), encre: 'var(--o-warn2)' }, rouge: { mot: () => tr('Rouge'), encre: 'var(--o-bad)' } };
const ORDRE_NIVEAUX = ['rouge', 'orange', 'jaune', 'vert'];
const sansPrefixe = (s) => String(s).replace(/^(data|powered|provided)\s+by\s+/i, '');
/* Les trois crans de la pluie de l'heure (lot E, ADR 0407, C13) : le froid du thème, de plus en plus plein. */
const FORCE_PLUIE = [null, 0.38, 0.68, 1];
const heureDe = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/* La pluie de l'heure en douze segments de 5 minutes (C13), sous la phrase : chaque segment teinté par son intensité, vide et à
 * contour quand la tranche ne dit rien, estompé quand il est passé ; l'heure de la prévision et une heure plus tard aux deux bouts.
 * Le mot d'intensité est dans la phrase : la bande ne parle pas (`aria-hidden`). */
function PluieDeLheure({ p }) {
  return (
    <div aria-hidden="true" style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', gap: 3, height: 10 }}>
        {p.segments.map((n, j) => (
          <span key={j} style={{ flex: 1, borderRadius: 3, opacity: j < p.ici ? 0.4 : 1,
            background: n == null ? 'transparent' : n > 0 ? 'rgba(var(--o-cold-rgb),' + FORCE_PLUIE[n] + ')' : 'var(--o-s1)',
            boxShadow: n == null ? 'inset 0 0 0 1px var(--o-bd2)' : j === p.ici ? '0 0 0 2px var(--o-text)' : 'none' }} />
        ))}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5, fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>
        <span>{heureDe(p.ref)}</span><span>{heureDe(p.ref + 3600000)}</span>
      </div>
    </div>
  );
}

/* La pression d'il y a trois heures (lot E, ADR 0407, C14) : l'attribut `pressure` de l'entité météo dans son historique — tous
 * ses changements, attributs compris (`significant_changes_only=0`) —, lu à l'ouverture de la fiche, puis au plus tous les quarts
 * d'heure tant qu'elle reste ouverte ; jamais au démarrage, et seulement si l'entité publie une pression. null sans historique :
 * la tuile garde la valeur seule. */
const QUART_HEURE = 900000;
function usePressionIlYa3h(hass, id, publie) {
  const [avant, setAvant] = useState(null);
  const h = useRef(hass);
  useEffect(() => { h.current = hass; });
  const quart = Math.floor(Date.now() / QUART_HEURE);
  useEffect(() => {
    const x = h.current;
    if (!publie || !id || !x || typeof x.callApi !== 'function') return undefined;
    let vivant = true;
    const debut = new Date(Date.now() - 3 * 3600000).toISOString();
    Promise.resolve().then(() => x.callApi('GET', 'history/period/' + debut + '?filter_entity_id=' + encodeURIComponent(id) + '&significant_changes_only=0'))
      .then(r => { if (vivant) setAvant(premierePression(r)); }, () => {});
    return () => { vivant = false; };
  }, [id, publie, quart]);
  return avant;
}

/* Une colonne d'heure : l'heure, l'icône figée, la température, la pluie dès 20 %. */
function Heure({ h, pluie }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', whiteSpace: 'nowrap' }}>{h.libelle}</span>
      <span style={{ width: 36, height: 36, margin: '-4px 0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{h.mode && <WeatherIco wx={h.mode} size={36} anime={false} />}</span>
      <span style={{ fontSize: 13.5, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{h.temp}</span>
      {pluie && <span style={{ minHeight: 13, fontSize: 11, fontWeight: 800, lineHeight: '13px', color: h.forte ? 'var(--o-cold)' : 'var(--o-text3)', whiteSpace: 'nowrap' }}>{h.pluie || ''}</span>}
    </div>
  );
}

/* Les replis de la fiche, un seul chacun (audit du 12/11, lot 5b) : un `{}` écrit dans le composant naissait neuf à chaque
 * rendu, et les mémos qui en dépendent se recalculaient pour rien. Gelés : la fiche ne fait que les lire. */
const SANS_ETATS = Object.freeze({});
const SANS_ATTRIBUTS = Object.freeze({});

export default function FicheMeteoContenu({ id, hass, epingle = null, onFiche = null, maintenant = null }) {
  const S = (hass && hass.states) || SANS_ETATS;
  const st = S[id] || null;
  const types = typesPrevision(st);
  const parHeure = usePrevisions(hass, id, types.heure ? 'hourly' : null);
  const parJour = usePrevisions(hass, id, types.jour ? 'daily' : null);
  const a = (st && st.attributes) || SANS_ATTRIBUTS;
  const t = maintenant == null ? Date.now() : maintenant;
  const soleil = S['sun.sun'] || null;
  const muette = !st || st.state === 'unavailable' || st.state === 'unknown';
  const nuit = estNuit(t, soleil);
  const mode = muette ? null : modeMeteo(st.state, nuit);
  const ciel = muette ? null : haWeatherLabel(st.state);
  // « Home », le nom par défaut, ou celui de la zone maison : « Météo », comme le widget (audit du 12/11).
  const nom = nomVille(a.friendly_name, lieuMaison(hass)) || tr('Météo');
  // Muette, l'entité garde ses derniers attributs : on ne les dit pas, ce serait inventer un temps qu'il fait.
  const temperature = muette ? null : degres(a.temperature, 1);
  const ressenti = muette ? null : degres(a.apparent_temperature);
  const extremes = extremesDuJour(parJour, t);
  const capteur = capteurVigilance(S, LOGGIA_INDEX); // le même capteur que le widget et l'Accueil (ADR 0310)
  const vigilance = vigilanceWidget(S, capteur);
  /* Les capteurs de Météo-France de la même ville (ADR 0309) : la pluie dans l'heure pour la phrase, les probabilités pour les risques. */
  const em = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
  const cm = capteursMeteo(S, id, (x) => (em ? em.get(x) || null : null));
  const proche = pluieDansLheure(cm.pluie_heure ? S[cm.pluie_heure] : null, t);
  /* La même prévision, segment par segment (C13) : la bande, le mot d'intensité, ou « prévision périmée ». */
  const pluieHeure = pluieDeLheure(cm.pluie_heure ? S[cm.pluie_heure] : null, t);
  const segments = pluieHeure && !pluieHeure.perimee && pluieHeure.segments.some(n => n > 0) ? pluieHeure : null;
  const etatDe = (x) => (x && S[x] ? S[x].state : null);
  const probaPluie = etatDe(cm.pluie), probaNeige = etatDe(cm.neige), probaGel = etatDe(cm.gel);
  /* La phrase et le conseil ; une vigilance orange ou rouge prend la phrase, comme sur le widget. */
  const phrase = muette ? null : vigilance && vigilance.widget ? { texte: vigilance.texte, conseil: null, ton: vigilance.ton } : phraseMeteo({ heures: parHeure, jours: parJour, maintenant: t, soleil, etat: st, proche });
  /* La phrase de la pluie de l'heure dit sa force à sa suite : « Pluie dans 15 min, pendant 20 min environ · modérée » (C13). */
  const force = phrase && proche && proche.texte && phrase.texte === proche.texte && segments ? motIntensite(segments.intensite) : null;
  const ton = (phrase && phrase.ton) || null;
  /* L'air et les pollens du dehors (chantier G4, A1 et A6) : ce que l'index sait de chaque entité — sa plateforme, son appareil —
   * dit si leur échelle est connue ; sans index, rien. */
  const etats = hass ? hass.states : null;
  const { air, pollens } = useMemo(() => {
    const em = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
    const meta = (x) => (em ? em.get(x) || null : null);
    return { air: airDuDehors(etats || {}, meta), pollens: pollensDuDehors(etats || {}, meta) };
  }, [etats]);
  /* La tendance de la pression sur trois heures (C14), seulement si l'entité publie une pression. */
  const pressionAvant = usePressionIlYa3h(hass, id, !muette && a.pressure != null && a.pressure !== '');
  const pression = tendancePression(pressionAvant, a.pressure, a.pressure_unit || 'hPa');
  /* La foudre (M19) : les capteurs reconnus à leur plateforme, l'instant du dernier impact lu quand leur compteur monte. */
  const foudreIds = useMemo(() => capteursFoudre(etats || {}, (x) => (em ? em.get(x) || null : null)), [etats, em]);
  const impact = useDernierImpact(hass, foudreIds ? foudreIds.compteur : null);
  const foudre = foudreProche(S, foudreIds, impact, t);
  const { heures, semaine, tuiles, risques } = useMemo(() => ({
    heures: heuresMeteo({ etat: st, previsions: parHeure, maintenant: t, soleil, n: 8 }).map(h => {
      const p = (parHeure || []).find(x => String(Date.parse((x && x.datetime) || '')) === h.cle);
      const proba = p ? Number(p.precipitation_probability) : NaN;
      return { ...h, pluie: !isNaN(proba) && proba >= 20 ? Math.round(proba) + ' %' : null, forte: !isNaN(proba) && proba >= 50 };
    }),
    semaine: semaineMeteo(parJour, a.temperature, t, soleil),
    tuiles: muette ? [] : tuilesMeteo({ attributs: a, jours: parJour, heures: parHeure, maintenant: t, soleil, air, pollens, pression }),
    risques: risquesMeteo(parHeure, t, { pluie: probaPluie, neige: probaNeige, gel: probaGel }),
  }), [st, muette, parHeure, parJour, t, soleil, a, air, pollens, pression, probaPluie, probaNeige, probaGel]);
  const avecPluie = heures.some(h => h.pluie);
  /* Le capteur de Météo-France : chaque phénomène et son niveau ; MeteoAlarm : l'événement seul. */
  const phenomenes = useMemo(() => {
    if (!capteur) return [];
    const ca = (S[capteur] && S[capteur].attributes) || {};
    const lignes = Object.keys(ca).filter(k => niveauDe(ca[k])).map(k => ({ nom: k, niveau: niveauDe(ca[k]) }));
    if (lignes.length) return lignes.sort((x, y) => ORDRE_NIVEAUX.indexOf(x.niveau) - ORDRE_NIVEAUX.indexOf(y.niveau));
    return vigilance && vigilance.niveau ? [{ nom: vigilance.texte, niveau: vigilance.niveau }] : [];
  }, [S, capteur, vigilance]);
  const source = a.attribution ? sansPrefixe(a.attribution) : null;
  const misAJour = st && st.last_updated ? new Date(st.last_updated).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : null;
  const sousNom = [source, misAJour && tr('mis à jour à {h}', { h: misAJour })].filter(Boolean).join(' · ') || null;
  const plaque = { icone: 'cloud-sun', glyphe: mode ? <WeatherIco wx={mode} size={34} anime={false} /> : null, fond: ton ? `rgba(${RGB_TON[ton]},.16)` : 'var(--o-s1)', encre: ton ? ENCRE_TON[ton] : 'var(--o-text1)' };
  const attribution = capteur && S[capteur] && S[capteur].attributes && S[capteur].attributes.attribution ? sansPrefixe(S[capteur].attributes.attribution) : null;

  return (
    <div className="rb-fiche" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <EnteteFiche nom={nom} epingle={epingle} plaque={plaque} sousNom={sousNom} panne={muette ? tr('Indisponible') : null} />

      {/* Le panneau du haut : la vigilance en bande, le chiffre, le ciel, la phrase et son conseil. */}
      <div className={muette ? 'o-panne' : undefined} style={{ ...PANNEAU, padding: 18, background: ton ? fondTeinte(RGB_TON[ton]) : 'var(--o-s3)' }}>
        {vigilance && vigilance.widget && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, padding: '8px 12px', borderRadius: 10, background: `rgba(${RGB_TON[vigilance.ton]},.14)`, color: ENCRE_TON[vigilance.ton], fontSize: 12.5, fontWeight: 700 }}>
            <Fi i="triangle-warning" size={13} /><span>{vigilance.texte}</span>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {mode && <span style={{ width: 84, height: 84, margin: '-14px -8px -14px -12px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><WeatherIco wx={mode} size={84} /></span>}
          <div style={{ display: 'flex', alignItems: 'flex-start', fontWeight: 800, lineHeight: 1 }}>
            <span style={{ fontSize: 50, letterSpacing: '-.03em', fontVariantNumeric: 'tabular-nums', color: muette ? 'var(--o-text3)' : 'var(--o-text)' }}>{temperature || '—'}</span>
          </div>
          <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
            {ciel && <div style={{ fontSize: 15, fontWeight: 700 }}>{ciel}</div>}
            {(ressenti || extremes) && (
              <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', marginTop: 3 }}>
                {[ressenti && tr('Ressenti {t}', { t: ressenti }), extremes && tr('Max {n}', { n: extremes.max }), extremes && extremes.min && tr('Min {n}', { n: extremes.min })].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        </div>
        {phrase && <div style={{ fontSize: 14, fontWeight: 700, marginTop: 14, color: ton ? ENCRE_TON[ton] : 'var(--o-text)' }}>{force ? phrase.texte + ' · ' + force : phrase.texte}</div>}
        {phrase && phrase.conseil && <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text1)', marginTop: 4, lineHeight: 1.45 }}>{phrase.conseil}</div>}
        {!muette && segments && <PluieDeLheure p={segments} />}
        {/* Une prévision de plus de 20 minutes ne dit plus l'heure qui vient : la fiche le dit, plutôt que d'affirmer le sec (C13). */}
        {!muette && pluieHeure && pluieHeure.perimee && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginTop: 8 }}>{tr('Pluie de l’heure : prévision périmée ({h})', { h: heureDe(pluieHeure.ref) })}</div>}
      </div>

      {heures.length > 0 && (
        <div style={{ ...PANNEAU, padding: '14px 12px 12px' }}>
          <div style={{ ...PETITES_CAPITALES, padding: '0 4px' }}>{tr('Prochaines heures')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: colonnesHeures(heures), gap: 2, marginTop: 12 }}>
            {heures.map(h => <Heure key={h.cle} h={h} pluie={avecPluie} />)}
          </div>
        </div>
      )}

      {semaine.length > 0 && (
        <div style={{ ...PANNEAU, padding: '12px 16px 4px' }}>
          <div style={{ ...PETITES_CAPITALES, marginBottom: 6 }}>{tr('7 jours')}</div>
          {semaine.map(j => (
            <div key={j.cle} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 44, borderTop: filet(1) }}>
              <span style={{ width: 40, flexShrink: 0, fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{j.libelle}</span>
              <span style={{ width: 36, height: 36, margin: '0 -2px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{j.mode && <WeatherIco wx={j.mode} size={36} anime={false} />}</span>
              <span style={{ width: 36, flexShrink: 0, fontSize: 11.5, fontWeight: 800, color: 'var(--o-cold)' }}>{j.pluie || ''}</span>
              <span style={{ width: 26, flexShrink: 0, textAlign: 'right', fontSize: 13, fontWeight: 700, color: 'var(--o-text2)', fontVariantNumeric: 'tabular-nums' }}>{j.min || ''}</span>
              <div aria-hidden="true" style={{ position: 'relative', flex: 1, height: 6, borderRadius: 3, background: 'var(--o-s1)' }}>
                {j.largeur != null && <span style={{ position: 'absolute', top: 0, bottom: 0, left: pc(j.gauche), width: pc(j.largeur), borderRadius: 3, background: `linear-gradient(90deg, ${chaud(j.gauche)}, ${chaud(j.gauche + j.largeur)})` }} />}
                {j.maintenant != null && <span style={{ position: 'absolute', top: -5, height: 16, left: pc(j.maintenant), width: 4, marginLeft: -2, borderRadius: 2, background: 'var(--o-text)', boxShadow: '0 0 0 2px var(--o-bg2)' }} />}
              </div>
              <span style={{ width: 26, flexShrink: 0, fontSize: 13, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{j.max || ''}</span>
            </div>
          ))}
        </div>
      )}

      {tuiles.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          {tuiles.map(tl => (
            <div key={tl.cle} style={{ ...PANNEAU, padding: '12px 14px', borderRadius: 16 }}>
              <div style={PETIT}>{tl.titre}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-.02em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{tl.valeur}</span>
                {tl.fleche != null && <span aria-hidden="true" style={{ display: 'inline-flex', color: 'var(--o-text2)', transform: 'rotate(' + tl.fleche + 'deg)' }}><Fi i="arrow-small-up" size={16} /></span>}
              </div>
              {tl.sous && <div style={{ fontSize: 12, fontWeight: 500, color: tl.fort && !tl.ligne ? 'var(--o-warn2)' : 'var(--o-text2)', marginTop: 4 }}>{tl.sous}</div>}
              {/* Le vent fort (C14) : la ligne des rafales prend l'orange du thème, à 50 km/h et plus. */}
              {tl.ligne && <div style={{ fontSize: 12, fontWeight: tl.fort ? 700 : 500, color: tl.fort ? 'var(--o-warn2)' : 'var(--o-text2)', marginTop: 2 }}>{tl.ligne}</div>}
              {tl.rangs && (
                <div aria-hidden="true" style={{ display: 'flex', gap: 2, height: 6, marginTop: 10 }}>
                  {tl.rangs.couleurs.map((rgb, i) => <span key={i} style={{ flex: 1, borderRadius: 3, background: `rgba(${rgb},${i === tl.rangs.i ? 1 : 0.28})` }} />)}
                </div>
              )}
              {tl.uv && (
                <div aria-hidden="true" style={{ position: 'relative', marginTop: 10, paddingTop: 4 }}>
                  <div style={{ display: 'flex', gap: 2, height: 6 }}>
                    {ZONES_UV.map(([flex, rgb], i) => <span key={i} style={{ flex, borderRadius: 3, background: `rgba(${rgb},${i === tl.uv.zone ? 1 : 0.28})` }} />)}
                  </div>
                  <span style={{ position: 'absolute', top: 0, height: 14, left: pc(tl.uv.position), width: 4, marginLeft: -2, borderRadius: 2, background: 'var(--o-text)', boxShadow: '0 0 0 2px var(--o-bg2)' }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {risques.length > 0 && (
        <div style={{ ...PANNEAU, ...RANGEE_SERREE, padding: '12px 14px', borderRadius: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}><div style={PETIT}>{tr('Risques')}</div><div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 4 }}>{tr('Sur les prochaines heures')}</div></div>
          {risques.map(r => (
            <div key={r.cle} style={{ minWidth: 52, textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: r.valeur >= 50 ? 'var(--o-cold)' : r.valeur > 0 ? 'var(--o-text1)' : 'var(--o-text3)' }}>{r.valeur + '\u00a0%'}</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', marginTop: 2 }}>{r.titre}</div>
            </div>
          ))}
        </div>
      )}

      {(phenomenes.length > 0 || foudre) && (
        <div style={{ ...PANNEAU, overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, padding: '12px 16px 8px' }}>
            <span style={PETITES_CAPITALES}>{tr('Vigilance')}</span>
            {attribution && <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{attribution}</span>}
          </div>
          {phenomenes.map(p => (
            <div key={p.nom} style={{ ...RANGEE_SERREE, padding: '10px 16px', borderTop: filet(1) }}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: vif(NIVEAUX[p.niveau].encre) }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, overflowWrap: 'break-word' }}>{p.nom}</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: p.niveau === 'vert' ? 'var(--o-text1)' : NIVEAUX[p.niveau].encre }}>{NIVEAUX[p.niveau].mot()}</span>
            </div>
          ))}
          {/* La foudre (M19) : une ligne d'information, violette comme l'orage ; jamais un point d'attention. */}
          {foudre && (
            <div style={{ ...RANGEE_SERREE, padding: '10px 16px', borderTop: filet(1) }}>
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: 'var(--o-purple)' }} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, overflowWrap: 'break-word' }}>{texteFoudre(foudre, t)}</span>
            </div>
          )}
        </div>
      )}

      {onFiche && (
        <div style={{ ...PANNEAU, overflow: 'hidden' }}>
          <button type="button" onClick={() => onFiche(id)} style={{ ...RANGEE_SERREE, ...EN_BOUTON }}>
            <span style={{ flex: 1, minWidth: 0 }}><span style={TITRE}>{tr('L’appareil')}</span><span style={SOUS}>{tr('Toutes ses entités, l’épingle')}</span></span>
            <Fi i="angle-small-right" size={16} color="var(--o-text3)" />
          </button>
        </div>
      )}
    </div>
  );
}
