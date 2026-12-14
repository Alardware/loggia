/* « Surveiller comme une pompe » : la rangée de la fiche d'une prise qui mesure sa puissance (lot B, ADR 0402, M11).
 *
 * Une pompe — puisard, puits, surpresseur — ne se devine pas à son nom : l'utilisateur DÉSIGNE la prise, une fois. Le serveur
 * (`veilles.py`, `_async_pompes`) compte ses passages, apprend ce qu'elle fait d'ordinaire et prévient quand une marche dure
 * trois fois plus (dix minutes tant qu'il n'a pas dix passages), ou quand un flotteur désigné reste haut pendant qu'elle se tait.
 * Il marche écran fermé. Aucune commande n'est jamais envoyée à la pompe : cette rangée lit et désigne, rien d'autre.
 *
 * Réservé aux administrateurs, comme toute la configuration des veilles : un refus se dit en une ligne. */
import { useEffect, useState } from 'react';
import { tr, comparerTextes } from './i18n.js';
import { RondBascule, ListeChoix } from './ui.jsx';
import { puce } from './styles.js';
import { raisonEchec } from './refus.js';
import { railBascule } from './cartes/briques.jsx';
import { RANGEE, EN_BOUTON, TITRE, SOUS, ALERTE } from './fichekit.js';
import { filet } from './fichecommune.jsx';
import { mesureLiee } from './compresseur.js';

/** Une durée en secondes, dite courte : « 45 s », « 12 min », « 2 h 05 ». */
export function dureeCourte(s) {
  if (s == null || !Number.isFinite(s)) return '—';
  if (s < 90) return Math.max(1, Math.round(s)) + ' ' + tr('s');
  const min = Math.round(s / 60);
  if (min < 120) return min + ' ' + tr('min');
  return Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0');
}

export default function RangeePompe({ hass, id, puissance }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const [etat, setEtat] = useState(null);   // null : pas encore lu ; false : illisible
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let vivant = true;
    if (!h) { setEtat(false); return undefined; }
    const lire = () => h.callWS({ type: 'loggia/veilles/etat' })
      .then(r => { if (vivant && r) setEtat({ pompes: (r.config && r.config.pompes && r.config.pompes.pompes) || {}, stats: r.pompes || {},
        compresseur: mesureLiee((r.config && r.config.froid && r.config.froid.mesures) || {}, id) !== '' }); })
      .catch(() => { if (vivant) setEtat(false); });
    lire();
    const iv = setInterval(lire, 30000);
    return () => { vivant = false; clearInterval(iv); };
  }, [h, id]);
  // Une prise qui alimente le compresseur d'un frigo (lot B2) n'est pas une pompe : une seule surveillance par prise.
  if (!h || !etat || !puissance || etat.compresseur) return null;

  const moi = etat.pompes[id] || null;
  const stats = etat.stats[id] || null;
  const ecrire = (suivantes) => {
    const avant = etat;
    setEtat({ ...etat, pompes: suivantes }); setErreur('');
    h.callWS({ type: 'loggia/veilles/config', patch: { pompes: { pompes: suivantes } } })
      .then(r => { const p = r && r.config && r.config.pompes && r.config.pompes.pompes; if (p) setEtat(e => (e ? { ...e, pompes: p } : e)); })
      .catch(e => { setEtat(avant); setErreur(raisonEchec(e, 'loggia_veilles')); });
  };
  const changer = (champs) => ecrire({ ...etat.pompes, [id]: { ...moi, ...champs } });
  const designer = () => {
    if (moi) { const { [id]: _retire, ...reste } = etat.pompes; ecrire(reste); return; }
    ecrire({ ...etat.pompes, [id]: { puissance, niveau: '', critique: false } });
  };
  const S = (hass && hass.states) || {};
  const flotteurs = Object.keys(S).filter(x => x.indexOf('binary_sensor.') === 0)
    .map(x => ({ id: x, label: (S[x].attributes || {}).friendly_name || x }))
    .sort((a, b) => comparerTextes(a.label, b.label));
  const chip = { fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: 'var(--o-s1)', color: 'var(--o-text2)', whiteSpace: 'nowrap' };

  return (
    <>
      <button type="button" role="switch" aria-checked={!!moi} aria-label={tr('Surveiller comme une pompe')} onClick={designer}
        style={{ ...RANGEE, ...EN_BOUTON, borderTop: filet(1) }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={TITRE}>{tr('Surveiller comme une pompe')}</span>
          <span style={SOUS}>{tr('Une marche plus longue que d’habitude, ou l’eau haute pendant que la pompe se tait : une notification. Rien n’est commandé.')}</span>
        </span>
        <span aria-hidden="true" style={railBascule(!!moi)}><RondBascule on={!!moi} /></span>
      </button>
      {moi && (
        <div style={{ ...RANGEE, borderTop: filet(1), flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
          {stats && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span style={chip}>{tr('Passages aujourd’hui : {n}', { n: stats.passages_jour })}</span>
              {stats.plus_long_s != null && <span style={chip}>{tr('Le plus long : {t}', { t: dureeCourte(stats.plus_long_s) })}</span>}
              <span style={chip}>{tr('Alerte au-delà de {t}', { t: dureeCourte(stats.limite_s) })}</span>
              {stats.apprentissage && <span style={{ ...chip, color: 'var(--o-warn)' }}>{tr('En apprentissage')}</span>}
            </div>
          )}
          <div>
            <ListeChoix value={moi.niveau || ''} onChange={v => changer({ niveau: v })} label={tr('Niveau haut (facultatif)')}
              options={[{ id: '', label: tr('Aucun flotteur') }, ...flotteurs]} />
            <span style={{ ...SOUS, marginTop: 6 }}>{tr('Un flotteur ou un capteur de niveau : s’il reste haut deux minutes alors que la pompe ne tourne pas, une notification.')}</span>
          </div>
          <div>
            <button type="button" aria-pressed={!!moi.critique} style={puce(!!moi.critique)} onClick={() => changer({ critique: !moi.critique })}>{tr('Alerte critique')}</button>
            <span style={{ ...SOUS, marginTop: 6 }}>{tr('Passe les heures calmes et le mode silencieux du téléphone. Décochée par défaut.')}</span>
          </div>
        </div>
      )}
      {erreur && <div role="alert" style={{ ...RANGEE, borderTop: filet(1), ...ALERTE }}>{erreur}</div>}
    </>
  );
}
