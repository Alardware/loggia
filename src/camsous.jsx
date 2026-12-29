/* ── Sous l'image d'une caméra : sa dernière heure et ses positions mémorisées (lot G, ADR 0409 ; M18 et M17) ──────────────
 *
 * Chargé à la demande par la popup de la caméra (`camdiffere.jsx`) : une caméra sans détecteur ni position ne montre rien, et le
 * démarrage n'en porte que l'adresse. Ce qui se lit est dans `camsous.js`, pur et testé ; ici, l'historique et le dessin.
 *
 *  - LA DERNIÈRE HEURE : une phrase (« Dernier pleur · il y a 12 min », « Mouvement · il y a 3 min »), douze barres de cinq
 *    minutes — calme (basse, verte), mouvement ou bruit (ambre), pleurs ou personne (rouge, haute) —, et « −60 min … maintenant ».
 *    La barre ne se lit pas à voix haute : la phrase la dit. Relue au changement d'un détecteur, et au plus toutes les minutes.
 *  - LES POSITIONS : une pastille par position que la caméra a retenue. Un appui la déplace — seulement sur ce geste. Le choix
 *    se voit six secondes (`useOptimiste`) : la caméra, elle, ne dit jamais où elle est. */
import { useState, useEffect, useRef } from 'react';
import { tr } from './i18n.js';
import { LOGGIA_INDEX, LOGGIA_RESOLVED } from './state.js';
import { useHass } from './app/noyau.jsx';
import { commanderService } from './actions.js';
import { useOptimiste } from './optimiste.js';
import { ListeChoix } from './ui.jsx';
import { lireHistoriques } from './historiquegroupe.js';
import { positionsDe, detecteursHeure, pointsDe, tranchesHeure, phraseHeure, FENETRE_HEURE } from './camsous.js';
import { vif } from './ambrevif.js';

/* Au-delà de huit positions, une liste à choix (la règle des fiches : des pastilles qui passeraient sur quatre lignes ne se lisent plus). */
const MAX_PASTILLES = 8;
const CAPS = { fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' };
// Le calme au vert, le mouvement à l'ambre, ce qui parle le plus au rouge ; la hauteur dit le niveau aussi (30, 60, 100 %).
const BARRE = { 1: { h: '30%', fond: 'var(--o-ok)' }, 2: { h: '60%', fond: vif('var(--o-warn)') }, 3: { h: '100%', fond: 'var(--o-bad)' } };

/** La caméra telle que la résolution l'a gardée (le choix de l'utilisateur prime sur la découverte), ou null. */
function cameraResolue(haid) {
  const liste = (LOGGIA_RESOLVED && LOGGIA_RESOLVED.cameras && LOGGIA_RESOLVED.cameras.list) || [];
  return liste.find(c => c && (c.haid || c.id) === haid) || null;
}

/** L'historique de la dernière heure de `ids` : null tant qu'il n'est pas lu, sinon `{ id: points | null }`. Relu quand `signature`
 *  change (un détecteur a bougé) et toutes les minutes. */
function useHistoriqueHeure(hass, ids, signature) {
  const [lu, setLu] = useState(null);
  const [tic, setTic] = useState(0);
  const h = useRef(hass);
  h.current = hass;
  const cle = ids.join(',');
  const connecte = !!(hass && typeof hass.callApi === 'function');
  useEffect(() => {
    const iv = setInterval(() => setTic(x => x + 1), 60000);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    if (!connecte || !cle) { setLu(null); return undefined; }
    let vivant = true;
    lireHistoriques(h.current, new Date(Date.now() - FENETRE_HEURE).toISOString(), cle.split(',')).then((r) => {
      if (!vivant) return;
      const out = {};
      cle.split(',').forEach((id) => { out[id] = pointsDe(r ? r[id] : null); });
      setLu(out);
    }, () => { if (vivant) setLu(null); });
    return () => { vivant = false; };
  }, [connecte, cle, signature, tic]);
  return lu;
}

/** La dernière heure : la phrase, les douze barres, la légende. Rien sans détecteur, ni sans historique lu. */
export function CamHeure({ hass, haid }) {
  const S = (hass && hass.states) || {};
  const dets = detecteursHeure(LOGGIA_INDEX, S, haid, cameraResolue(haid));
  const ids = dets.map(d => d.id);
  const vivant = useHass(ids);
  const H = vivant && vivant.states ? vivant : hass;
  const E = (H && H.states) || {};
  // Un détecteur qui change relit l'heure : sa signature suit son état.
  const signature = ids.map(id => (E[id] ? E[id].state : '-')).join('|');
  const lu = useHistoriqueHeure(H, ids, signature);
  const maintenant = Date.now();
  const phrase = lu ? phraseHeure(lu, dets, maintenant) : null;
  if (!phrase) return null;
  const niveaux = tranchesHeure(lu, dets, maintenant);
  return (
    <div data-heure="" style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--o-text1)' }}>{phrase}</span>
      <div aria-hidden="true" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 30 }}>
        {niveaux.map((n, i) => <span key={i} data-niveau={n} style={{ flex: 1, minWidth: 0, height: BARRE[n].h, borderRadius: 3, background: BARRE[n].fond, opacity: n === 1 ? 0.55 : 1 }} />)}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 500, color: 'var(--o-text3)' }}>
        <span>{tr('−{n} min', { n: 60 })}</span><span>{tr('maintenant')}</span>
      </div>
    </div>
  );
}

/** Les positions mémorisées : une pastille chacune, seulement si la caméra en publie. Un appui déplace la caméra. */
export function CamPositions({ hass, haid, nom = '' }) {
  const p = positionsDe(LOGGIA_INDEX, hass && hass.states, haid);
  const vivant = useHass(p ? [p.id] : []);
  const H = p && vivant && vivant.states && vivant.states[p.id] ? vivant : hass;
  const q = positionsDe(LOGGIA_INDEX, H && H.states, haid);
  // Le choix se voit un instant — il expire : la caméra ne dit jamais où elle est (`useOptimiste`).
  const [choix, poser] = useOptimiste(q ? q.actuelle : null);
  if (!q) return null;
  const x = nom || tr('Caméra');
  const aller = (option) => {
    poser(option);
    commanderService(H, q.id, 'select', 'select_option', { entity_id: q.id, option });
  };
  const courante = choix != null ? choix : q.actuelle;
  return (
    <div data-positions="" style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={CAPS}>{tr('Positions')}</span>
      {q.options.length > MAX_PASTILLES
        ? <ListeChoix value={courante || ''} options={q.options.map(o => ({ id: o, label: o }))} onChange={aller} label={tr('Positions de {x}', { x })} vide={tr('Positions')} />
        : (
          <div role="group" aria-label={tr('Positions de {x}', { x })} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {q.options.map((o) => {
              const on = courante === o;
              return (
                <button key={o} type="button" aria-pressed={on} title={tr('Orienter {x} vers {p}', { x, p: o })} onClick={() => aller(o)}
                  style={{ minHeight: 44, padding: '0 14px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, maxWidth: '100%',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', border: 'var(--o-bw,1px) solid ' + (on ? 'transparent' : 'var(--o-bd2)'),
                    background: on ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: on ? '#fff' : 'var(--o-text1)' }}>
                  {o}
                </button>
              );
            })}
          </div>
        )}
    </div>
  );
}

/** Ce que la popup d'une caméra pose sous son image. */
export default function CamSousImage({ hass, haid, nom = '' }) {
  return (<><CamHeure hass={hass} haid={haid} /><CamPositions hass={hass} haid={haid} nom={nom} /></>);
}
