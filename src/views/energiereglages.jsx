/* ── Les feuilles de l'énergie (lot D, ADR 0406) ───────────────────────────────
 *
 * Deux feuilles, chargées à la demande :
 *
 *   — LES RÉGLAGES DE L'ÉNERGIE (en édition) : la puissance souscrite, quand
 *     aucun compteur ne la publie (C17), et le coût des panneaux, qui seul
 *     permet de dire leur amortissement (M7). Rien n'y est exigé : la découverte
 *     d'abord, un réglage complète.
 *   — « ET AVEC UN AUTRE CONTRAT ? » (C18) : l'année passée de la maison, heure
 *     par heure, payée en Base et en heures creuses / pleines. Une comparaison :
 *     rien ne change chez soi. Aucune grille de prix n'est embarquée ; l'autre
 *     offre se saisit ici, et sans elle, la feuille dit déjà la part des kWh qui
 *     tombent en heures creuses.
 *
 * Les réglages vivent dans `loggia_energie`, commun à la maison : le serveur y
 * relit la puissance souscrite pour la veille du disjoncteur.
 */
import { useState, useEffect, useRef } from 'react';
import { BottomSheet, TitreFeuille } from '../ui.jsx';
import { tr } from '../i18n.js';
import { nombre } from '../format.js';
import { facteurKwh } from '../unites.js';
import { cfgVal, cfgSet } from '../state.js';
import { enDevise } from '../prisesfiche.js';
import { ChampNombre } from './presence.jsx';
import { parTranche } from '../energieclasse.js';
import { comparerContrats, plagesSaisies } from '../energiecomptes.js';

const CLE_ENERGIE = 'loggia_energie';
const lireReglages = () => { const v = cfgVal(CLE_ENERGIE, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
const poser = (patch) => cfgSet({ [CLE_ENERGIE]: (avant) => ({ ...(avant && typeof avant === 'object' && !Array.isArray(avant) ? avant : {}), ...patch }) });

const RANGEE = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' };
const NOM = { display: 'block', fontSize: 13.5, fontWeight: 700 };
const DESC = { display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginTop: 2, textWrap: 'pretty' };
const CHAMP = { width: 92, height: 36, boxSizing: 'border-box', padding: '0 10px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-well)', color: 'var(--o-text)', font: 'inherit', fontSize: 14, fontWeight: 700, textAlign: 'right' };

function Reglage({ nom, desc, children }) {
  return (
    <div style={RANGEE}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={NOM}>{nom}</span>{desc && <span style={DESC}>{desc}</span>}</span>
      {children}
    </div>
  );
}

/** Les réglages de l'énergie. `decouvert` : la puissance souscrite que la découverte a trouvée, en kVA, ou null. */
export function FeuilleReglagesEnergie({ solaire = false, decouvert = null, onClose }) {
  const r = lireReglages();
  const [kva, setKva] = useState(Number(r.kva) || 0);
  const [cout, setCout] = useState(Number(r.installation) || 0);
  return (
    <BottomSheet onClose={onClose}>
      <TitreFeuille style={{ fontSize: 17, fontWeight: 800 }} marge={6}>{tr('Réglages de l’énergie')}</TitreFeuille>
      <Reglage nom={tr('Puissance souscrite (kVA)')}
        desc={decouvert != null ? tr('Votre compteur publie {k} kVA. Laissez 0 pour garder cette valeur.', { k: nombre(decouvert, decouvert % 1 ? 1 : 0) })
          : tr('Aucun capteur ne la publie. Indiquez-la pour voir la charge du disjoncteur ; 0 la retire.')}>
        <ChampNombre nom={tr('Puissance souscrite (kVA)')} valeur={kva} min={0} max={36} pas={0.1} style={CHAMP}
          onValide={(n) => { setKva(n); poser({ kva: n > 0 ? n : null }); }} />
      </Reglage>
      {solaire && (
        <Reglage nom={tr('Coût des panneaux')} desc={tr('Aides déduites. Sert à dire quand l’installation sera remboursée ; 0 le retire.')}>
          <ChampNombre nom={tr('Coût des panneaux')} valeur={cout} min={0} max={200000} pas={1} style={CHAMP}
            onValide={(n) => { setCout(n); poser({ installation: n > 0 ? n : null }); }} />
        </Reglage>
      )}
    </BottomSheet>
  );
}

/* ── C18 ─────────────────────────────────────────────────────────────────── */

/* L'année passée se lit une fois toutes les six heures : 8 760 heures par compteur, une lecture lourde. */
const GARDE_MS = 6 * 3600e3;
const LECTURES = new Map();

/** Les kWh de la maison heure par heure sur un an (les compteurs du réseau, additionnés) : `{ heures, pret }`. */
function useAnneeHoraire(hass, compteurs) {
  const [lu, setLu] = useState({ heures: null, pret: false });
  const vivantHass = useRef(hass);
  vivantHass.current = hass;
  const cle = (compteurs || []).filter(Boolean).sort().join('|');
  useEffect(() => {
    let vivant = true;
    const h = vivantHass.current;
    if (!cle || !h || typeof h.callWS !== 'function') { setLu({ heures: null, pret: true }); return undefined; }
    const garde = LECTURES.get(cle);
    if (garde && Date.now() - garde.quand < GARDE_MS) { setLu({ heures: garde.heures, pret: true }); return undefined; }
    const fin = Date.now();
    const ids = cle.split('|');
    h.callWS({ type: 'recorder/statistics_during_period', start_time: new Date(fin - 365 * 864e5).toISOString(), end_time: new Date(fin).toISOString(), statistic_ids: ids, period: 'hour', types: ['change'] })
      .then((res) => {
        if (!vivant) return;
        const S = (vivantHass.current && vivantHass.current.states) || {};
        const somme = new Map();
        ids.forEach((id) => {
          const f = facteurKwh((S[id] && S[id].attributes && S[id].attributes.unit_of_measurement) || 'kWh');
          for (const [t, v] of parTranche(res && res[id], f)) somme.set(t, (somme.get(t) || 0) + v);
        });
        const heures = [...somme].map(([debut, kwh]) => ({ debut, kwh }));
        LECTURES.set(cle, { quand: Date.now(), heures });
        setLu({ heures, pret: true });
      })
      .catch(() => { if (vivant) setLu({ heures: null, pret: true }); });
    return () => { vivant = false; };
  }, [cle]);
  return lu;
}

/**
 * « Et avec un autre contrat ? ». `actuel` : 'base' (un seul prix) ou 'hchp' (deux) ; `prix` : `{ base }` ou `{ hc, hp }`,
 * ceux de la maison ; `abonnement` : celui que la maison publie, par mois, ou null ; `plages` : les plages creuses
 * découvertes, en minutes ; `compteurs` : les compteurs du réseau.
 */
export function FeuilleContrat({ hass, actuel = 'base', prix = {}, abonnement = null, plages = [], compteurs = [], onClose }) {
  const r = lireReglages();
  const offre = r.offre && typeof r.offre === 'object' ? r.offre : {};
  const [o, setO] = useState(offre);
  const [plagesTexte, setPlagesTexte] = useState(typeof r.plages === 'string' ? r.plages : '');
  const lu = useAnneeHoraire(hass, compteurs);
  const devise = (hass && hass.config && hass.config.currency) || 'EUR';
  const ecrire = (cle, n) => { const neuve = { ...o, [cle]: n > 0 ? n : null }; setO(neuve); poser({ offre: neuve }); };
  const vraies = plages && plages.length ? plages : plagesSaisies(plagesTexte);
  const base = actuel === 'base' ? prix.base : o.base;
  const hc = actuel === 'hchp' ? prix.hc : o.hc, hp = actuel === 'hchp' ? prix.hp : o.hp;
  const aboBase = actuel === 'base' ? abonnement : o.aboBase, aboHcHp = actuel === 'hchp' ? abonnement : o.aboHcHp;
  const c = lu.heures && lu.heures.length ? comparerContrats({ heures: lu.heures, plages: vraies, base, hc, hp, aboBase, aboHcHp }) : null;
  const pct = (v) => Math.round(v * 100) + ' %';
  const euros = (v) => enDevise(Math.round(v), devise);
  const champ = (cle, nom, max = 5) => (
    <Reglage nom={nom}>
      <ChampNombre nom={nom} valeur={Number(o[cle]) || 0} min={0} max={max} pas={max > 5 ? 0.01 : 0.0001} style={CHAMP} onValide={(n) => ecrire(cle, n)} />
    </Reglage>
  );
  let verdict = null;
  if (c && c.base != null && c.hchp != null) {
    const gain = { e: euros(Math.abs(c.hchp - c.base)), p: pct(Math.abs(c.ecart)) };
    verdict = c.pareil ? tr('À peu près pareil : moins de 2 % d’écart.')
      : c.hchp < c.base ? tr('Les heures creuses vous feraient gagner {e} par an ({p}).', gain) : tr('La Base vous ferait gagner {e} par an ({p}).', gain);
  }
  return (
    <BottomSheet onClose={onClose}>
      <TitreFeuille style={{ fontSize: 17, fontWeight: 800 }} marge={6}>{tr('Et avec un autre contrat ?')}</TitreFeuille>
      <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', textWrap: 'pretty' }}>
        {tr('Votre consommation de l’année, heure par heure, payée dans les deux contrats. Rien ne change chez vous.')}
      </div>
      {!lu.pret && <div aria-hidden="true" style={{ minHeight: 120 }} />}
      {lu.pret && !c && <div style={{ marginTop: 14, fontSize: 13, color: 'var(--o-text3)' }}>{tr('Pas encore d’historique horaire à comparer.')}</div>}
      {c && (
        <div data-contrat="" style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)' }}>
            {c.ramene ? tr('Sur {n} jours, ramenés à un an', { n: c.jours }) : tr('Sur les douze derniers mois')}
            {vraies.length > 0 && c.part != null ? ' · ' + tr('{p} de vos kWh en heures creuses', { p: pct(c.part) }) : ''}
          </div>
          {[['base', tr('Tarif Base'), c.base], ['hchp', tr('Heures creuses et pleines'), c.hchp]].map(([id, nom, v]) => (
            <div key={id} style={RANGEE}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={NOM}>{nom}</span>
                {actuel === id && <span style={DESC}>{tr('Votre contrat')}</span>}
              </span>
              <span style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: v == null ? 'var(--o-text3)' : 'var(--o-text)' }}>
                {v == null ? '—' : tr('{e} par an', { e: euros(v) })}
              </span>
            </div>
          ))}
          {verdict && <div data-verdict="" style={{ marginTop: 10, fontSize: 13.5, fontWeight: 700 }}>{verdict}</div>}
          {c.horsAbonnement && (c.base != null || c.hchp != null) && <div style={{ marginTop: 6, fontSize: 12, color: 'var(--o-text3)' }}>{tr('Hors abonnements : il en manque un.')}</div>}
        </div>
      )}
      <div style={{ marginTop: 18, fontSize: 13.5, fontWeight: 700, color: 'var(--o-text2)' }}>{tr('L’autre offre')}</div>
      {actuel === 'base'
        ? <>{champ('hc', tr('Prix des heures creuses'))}{champ('hp', tr('Prix des heures pleines'))}{champ('aboHcHp', tr('Abonnement par mois'), 500)}</>
        : <>{champ('base', tr('Prix Base'))}{champ('aboBase', tr('Abonnement par mois'), 500)}</>}
      {!(plages && plages.length) && (
        <Reglage nom={tr('Heures creuses')} desc={tr('Aucun créneau découvert : par exemple « 22:30-06:30, 12:00-14:00 ».')}>
          <input type="text" aria-label={tr('Heures creuses')} value={plagesTexte} placeholder="22:30-06:30" style={{ ...CHAMP, width: 150, textAlign: 'left' }}
            onChange={(e) => setPlagesTexte(e.target.value)} onBlur={(e) => poser({ plages: e.target.value.trim() || null })} />
        </Reglage>
      )}
    </BottomSheet>
  );
}
