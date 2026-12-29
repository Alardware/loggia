/* ── Le journal de la journée : son bouton et sa feuille (lot E, ADR 0407, C7) ──────────────────────────────────────────────
 *
 * Le bouton vit dans l'en-tête d'« En ce moment » (un lien d'en-tête, pas une carte) ; la feuille s'ouvre dessus, à la hauteur de
 * son contenu : ce qui s'est passé depuis minuit, par partie de la journée, le plus récent en tête (journaljour.js). Des puces par
 * genre quand il y en a plusieurs ; douze lignes, puis « Tout afficher » ; une ligne ouvre la fiche de l'appareil. La pastille dit
 * les alertes encore actives, sinon le nombre d'événements. Le journal se lit à l'ouverture, puis chaque minute tant que la
 * feuille reste ouverte ; illisible, la feuille le dit. Chargé à la demande : le rail n'en porte que l'appel.
 */
import { useState, useEffect, useRef, useMemo } from 'react';
import { tr, trN, locale, trHA } from './i18n.js';
import { BottomSheet, CroixFeuille, NomFeuille, Fi } from './ui.jsx';
import { Ico } from './icones.jsx';
import { puceHaute } from './styles.js';
import { LOGGIA_INDEX } from './state.js';
import { lignesJournal, parParties, alertesActives, PARTIES_DU_JOUR, GENRES_JOURNAL } from './journaljour.js';
import { encreDe } from './ambrevif.js';

const MONTREES = 12;
const AUCUN_ETAT = Object.freeze({});
const NOMS_GENRES = () => ({ personnes: tr('Personnes'), ouvertures: tr('Ouvertures'), alertes: tr('Alertes'), appareils: tr('Appareils') });
// La teinte de la tuile d'icône, par genre : des jetons du thème.
const TEINTES = { personnes: 'var(--o-accent-rgb)', ouvertures: 'var(--o-purple-rgb)', alertes: 'var(--o-bad-rgb)', appareils: 'var(--o-ok-rgb)' };
const heure = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/* Le journal depuis minuit : `{ etat: 'attente' | 'lu' | 'erreur', entrees }`, lu à l'ouverture puis chaque minute. */
function useJournal(hass, ouvert) {
  const h = useRef(hass);
  useEffect(() => { h.current = hass; });
  const pret = !!(hass && (typeof hass.callWS === 'function' || typeof hass.callApi === 'function'));
  const [lu, setLu] = useState({ etat: 'attente', entrees: [] });
  useEffect(() => {
    if (!ouvert || !pret) return undefined;
    let mort = false;
    const lire = () => {
      const x = h.current;
      const debut = new Date();
      debut.setHours(0, 0, 0, 0);
      const fin = new Date().toISOString();
      const p = typeof x.callWS === 'function'
        ? x.callWS({ type: 'logbook/get_events', start_time: debut.toISOString(), end_time: fin })
        : x.callApi('GET', 'logbook/' + debut.toISOString() + '?end_time=' + encodeURIComponent(fin));
      Promise.resolve(p).then(r => { if (!mort) setLu({ etat: 'lu', entrees: Array.isArray(r) ? r : [] }); },
        () => { if (!mort) setLu(l => ({ etat: 'erreur', entrees: l.entrees })); });
    };
    lire();
    const iv = setInterval(lire, 60000);
    return () => { mort = true; clearInterval(iv); };
  }, [ouvert, pret]);
  return lu;
}

function FeuilleJournal({ hass, onEntite, onClose }) {
  const lu = useJournal(hass, true);
  const S = (hass && hass.states) || AUCUN_ETAT;
  const [genre, setGenre] = useState(null);
  const [tout, setTout] = useState(false);
  const lignes = useMemo(() => {
    const em = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
    const meta = (x) => (em ? em.get(x) || null : null);
    // L'état écrit par Home Assistant : son formatage, sinon sa traduction de l'état ; null, et Loggia l'écrit (journaljour.js).
    const ecrire = (id, etat) => {
      const st = S[id];
      if (st && hass && typeof hass.formatEntityState === 'function') { try { return hass.formatEntityState(st, etat) || null; } catch { /* repli */ } }
      const dom = id.split('.')[0];
      const cl = (st && st.attributes && st.attributes.device_class) || '_';
      return trHA('component.' + dom + '.entity_component.' + cl + '.state.' + etat) || trHA('component.' + dom + '.entity_component._.state.' + etat) || null;
    };
    return lignesJournal(lu.entrees, { S, meta, ecrire });
  }, [lu.entrees, S, hass]);
  const genres = GENRES_JOURNAL.filter(g => lignes.some(l => l.genre === g));
  const vues = genre ? lignes.filter(l => l.genre === genre) : lignes;
  const montrees = tout ? vues : vues.slice(0, MONTREES);
  const alertes = alertesActives(lignes, S);
  const noms = NOMS_GENRES();
  const parties = PARTIES_DU_JOUR();
  // Les puces : bleu plein quand elles sont choisies, comme partout (`puceHaute`).
  const puce = (on) => ({ ...puceHaute(on), whiteSpace: 'nowrap', flexShrink: 0 });
  return (
    <BottomSheet onClose={onClose}>
      {() => (<>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <NomFeuille><div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{tr('Journal de la journée')}</div>
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2 }}>{tr('Depuis minuit')}</div>
          </div></NomFeuille>
          {(alertes.length > 0 || lignes.length > 0) && (
            <span style={{ padding: '3px 9px', borderRadius: 999, flexShrink: 0, whiteSpace: 'nowrap', fontSize: 12, fontWeight: 700,
              background: alertes.length ? 'rgba(var(--o-bad-rgb),.14)' : 'rgba(var(--o-accent-soft-rgb),.14)', color: alertes.length ? 'var(--o-bad)' : 'var(--o-accent-soft)' }}>
              {alertes.length ? trN(alertes.length, '{n} alerte active', '{n} alertes actives') : trN(lignes.length, '{n} événement', '{n} événements')}
            </span>
          )}
          <CroixFeuille />
        </div>
        {genres.length > 1 && (
          <div role="group" aria-label={tr('Genres du journal')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            <button type="button" aria-pressed={!genre} onClick={() => { setGenre(null); setTout(false); }} style={puce(!genre)}>{tr('Tout')}</button>
            {genres.map(g => <button key={g} type="button" aria-pressed={genre === g} onClick={() => { setGenre(g); setTout(false); }} style={puce(genre === g)}>{noms[g]}</button>)}
          </div>
        )}
        {lu.etat === 'attente' && <div style={{ padding: 12, fontSize: 12.5, color: 'var(--o-text2)' }}>{tr('Chargement…')}</div>}
        {lu.etat === 'erreur' && <div style={{ padding: 12, borderRadius: 12, background: 'var(--o-s2)', fontSize: 12.5, color: 'var(--o-text2)', marginBottom: 8 }}>{tr('Le journal n’a pas pu être lu.')}</div>}
        {lu.etat === 'lu' && !vues.length && <div style={{ padding: 12, borderRadius: 12, background: 'var(--o-s2)', fontSize: 12.5, color: 'var(--o-text2)' }}>{tr('Rien dans le journal depuis minuit.')}</div>}
        {parParties(montrees).map(p => (
          <div key={p.partie + p.lignes[0].cle} style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', padding: '6px 0 2px' }}>{parties[p.partie]}</div>
            {p.lignes.map(l => (
              <button key={l.cle} type="button" onClick={onEntite ? () => onEntite(l.id) : undefined}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 11, padding: '8px 0', border: 'none', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)', background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: onEntite ? 'pointer' : 'default' }}>
                <span style={{ width: 44, flexShrink: 0, fontSize: 12.5, fontWeight: 700, color: 'var(--o-text2)', fontVariantNumeric: 'tabular-nums' }}>{heure(l.quand)}</span>
                <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(' + TEINTES[l.genre] + ',.16)', color: encreDe(TEINTES[l.genre]) }}><Ico name={l.icone} size={14} /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.nom}</span>
                  <span style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.fois > 1 ? tr('{t} · ×{n}', { t: l.texte, n: l.fois }) : l.texte}</span>
                </span>
              </button>
            ))}
          </div>
        ))}
        {vues.length > MONTREES && (
          <button type="button" onClick={() => setTout(t => !t)}
            style={{ minHeight: 40, width: '100%', border: 'none', background: 'none', color: 'var(--o-accent-soft)', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
            {tout ? tr('Afficher moins') : tr('Tout afficher ({n})', { n: vues.length })}
          </button>
        )}
      </>)}
    </BottomSheet>
  );
}

/** Le bouton d'en-tête d'« En ce moment » et la feuille qu'il ouvre. */
export default function JournalDuJour({ hass, onEntite = null }) {
  const [ouvert, setOuvert] = useState(false);
  return (<>
    {/* Une pastille de 28 px dans une cible de 40 : le doigt l'attrape sans grandir l'en-tête (marges négatives). */}
    <button type="button" onClick={() => setOuvert(true)} aria-label={tr('Journal de la journée')} title={tr('Journal de la journée')}
      style={{ width: 40, height: 40, margin: '-10px -10px -10px -6px', border: 'none', background: 'none', color: 'var(--o-text1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 0 }}>
      <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: 9, background: 'var(--o-s1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Fi i="time-past" size={13} /></span>
    </button>
    {ouvert && <FeuilleJournal hass={hass} onEntite={onEntite} onClose={() => setOuvert(false)} />}
  </>);
}
