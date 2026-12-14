/* « Compresseur d'un frigo » : la rangée de la fiche d'une prise qui mesure sa puissance (lot B2, ADR 0403, M2).
 *
 * Un frigo ne se devine pas à son nom : on LIE la prise à la mesure de froid que l'utilisateur a désignée (fiche de son capteur de
 * température). Le serveur (`veilles.py`, `_async_compresseurs`) compte les marches du compresseur à la puissance de la prise, dit la
 * part de marche sur 24 h, et prévient — une notification ordinaire, critique si la mesure de froid l'est — quand il ne démarre plus
 * depuis des heures ou ne s'arrête plus. Il marche écran fermé. Une prise éteinte à la main ne dit rien. Aucune commande n'est jamais
 * envoyée : cette rangée lit et lie, rien d'autre.
 *
 * Réservé aux administrateurs, comme toute la configuration des veilles : un refus se dit en une ligne. */
import { useEffect, useState } from 'react';
import { tr } from './i18n.js';
import { ListeChoix } from './ui.jsx';
import { raisonEchec } from './refus.js';
import { RANGEE, TITRE, SOUS, ALERTE } from './fichekit.js';
import { filet } from './fichecommune.jsx';
import { dureeCourte } from './pompefiche.jsx';
import { mesureLiee, lierPrise, reglerHeures, heuresProposees } from './compresseur.js';

const HEURE = 'h';
const JOUR_S = 24 * 3600;

export default function RangeeCompresseur({ hass, id, puissance }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const [etat, setEtat] = useState(null);   // null : pas encore lu ; false : illisible
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let vivant = true;
    if (!h) { setEtat(false); return undefined; }
    const lire = () => h.callWS({ type: 'loggia/veilles/etat' })
      .then(r => { if (vivant && r) setEtat({ mesures: (r.config && r.config.froid && r.config.froid.mesures) || {},
        pompe: !!(r.config && r.config.pompes && r.config.pompes.pompes && r.config.pompes.pompes[id]), stats: r.compresseurs || {} }); })
      .catch(() => { if (vivant) setEtat(false); });
    lire();
    const iv = setInterval(lire, 30000);
    return () => { vivant = false; clearInterval(iv); };
  }, [h, id]);
  // Une prise qui est déjà une pompe désignée n'alimente pas un frigo : une seule surveillance par prise.
  if (!h || !etat || !puissance || etat.pompe) return null;

  const S = (hass && hass.states) || {};
  const nomDe = (x) => ((S[x] || {}).attributes || {}).friendly_name || x;
  const liee = mesureLiee(etat.mesures, id);
  const moi = liee ? etat.mesures[liee] : null;
  const stats = liee ? etat.stats[liee] : null;
  const ecrire = (suivantes) => {
    const avant = etat;
    setEtat({ ...etat, mesures: suivantes }); setErreur('');
    h.callWS({ type: 'loggia/veilles/config', patch: { froid: { mesures: suivantes } } })
      .then(r => { const m = r && r.config && r.config.froid && r.config.froid.mesures; if (m) setEtat(e => (e ? { ...e, mesures: m } : e)); })
      .catch(e => { setEtat(avant); setErreur(raisonEchec(e, 'loggia_veilles')); });
  };
  const choix = Object.keys(etat.mesures).map(x => ({ id: x, label: nomDe(x) }));
  const chip = { fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: 'var(--o-s1)', color: 'var(--o-text2)', whiteSpace: 'nowrap' };
  const heures = (valeur) => heuresProposees(valeur).map(n => ({ id: String(n), label: n + ' ' + HEURE }));

  // La part de marche : « en cours de mesure » sous dix minutes d'observation, « sur N h » tant que les 24 h ne sont pas pleines.
  let part = null;
  if (stats) {
    if (stats.part_24h == null) part = tr('Part de marche : en cours de mesure');
    else if (stats.observe_s < JOUR_S - 60) part = tr('Part de marche : {p} % sur {n} h', { p: Math.round(stats.part_24h * 100), n: Math.max(1, Math.round(stats.observe_s / 3600)) });
    else part = tr('Part de marche : {p} %', { p: Math.round(stats.part_24h * 100) });
  }
  const depuis = stats && stats.depuis != null ? dureeCourte(Math.max(0, Date.now() / 1000 - stats.depuis)) : null;
  const phraseEtat = !stats ? null
    : stats.etat === 'marche' && depuis ? tr('En marche depuis {t}', { t: depuis })
      : stats.etat === 'repos' && depuis ? tr('Au repos depuis {t}', { t: depuis })
        : stats.etat === 'coupee' ? tr('Prise éteinte')
          : stats.etat === 'muette' ? tr('Mesure muette') : null;

  return (
    <>
      <div style={{ ...RANGEE, borderTop: filet(1), flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
        <span style={{ minWidth: 0 }}>
          <span style={TITRE}>{tr('Compresseur d’un frigo')}</span>
          <span style={SOUS}>{tr('Part de marche sur 24 h, et une notification si le compresseur ne démarre plus ou ne s’arrête plus. Une prise éteinte à la main ne dit rien. Rien n’est commandé.')}</span>
        </span>
        <div>
          <ListeChoix value={liee} onChange={v => ecrire(lierPrise(etat.mesures, v, id, puissance))} label={tr('Frigo ou congélateur suivi')}
            options={[{ id: '', label: tr('Aucun') }, ...choix]} />
          {choix.length === 0 && <span style={{ ...SOUS, marginTop: 6 }}>{tr('Désignez d’abord le frigo dans la fiche de son capteur de température.')}</span>}
        </div>
        {moi && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {part && <span style={chip}>{part}</span>}
              {phraseEtat && <span style={chip}>{phraseEtat}</span>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <ListeChoix value={String(moi.repos_h)} label={tr('Aucun cycle depuis')} options={heures(moi.repos_h)}
                onChange={v => ecrire(reglerHeures(etat.mesures, liee, { repos_h: Number(v) }))} />
              <ListeChoix value={String(moi.marche_h)} label={tr('Marche sans pause depuis')} options={heures(moi.marche_h)}
                onChange={v => ecrire(reglerHeures(etat.mesures, liee, { marche_h: Number(v) }))} />
              <span style={{ ...SOUS, marginTop: 6 }}>{tr('L’alerte suit la case « Alerte critique » du frigo.')}</span>
            </div>
          </>
        )}
      </div>
      {erreur && <div role="alert" style={{ ...RANGEE, borderTop: filet(1), ...ALERTE }}>{erreur}</div>}
    </>
  );
}
