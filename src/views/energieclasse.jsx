/* ── « Qui consomme le plus » (lot D, ADR 0406, C15) ───────────────────────────
 *
 * Une carte de la vue Énergie, sous l'historique : les appareils que le tableau
 * Énergie de Home Assistant suit, et les prises qui comptent leur énergie, du
 * plus gourmand au plus sobre — sur la journée, la semaine, le mois ou l'année.
 * Chaque ligne dit ses kWh, ce qu'ils ont coûté heure par heure au prix de la
 * maison, sa part du total, et si elle monte ou baisse par rapport à la période
 * d'avant AU MÊME POINT. Ce qu'aucun appareil ne mesure se dit « Autres, non
 * mesuré » ; un appareil suivi sous un autre se range sous lui.
 *
 * Toucher une ligne ouvre la fiche existante : celle de la prise, sinon celle
 * du capteur et son historique. Sans appareil suivi, la carte n'existe pas
 * (ADR 0030). Les statistiques ne se lisent qu'en approchant de l'écran (la vue
 * la pose dans `QuandVisible`), et se gardent comme les autres (ADR 0378).
 */
import { useState, useEffect, useRef } from 'react';
import { Fi } from '../ui.jsx';
import { tr } from '../i18n.js';
import { nombre, INSECABLE } from '../format.js';
import { facteurKwh } from '../unites.js';
import { statsGardees, garderStats } from '../stats.js';
import { prixParHeure } from '../tarif.js';
import { tarifsMaison, connexionsHeures, enDevise } from '../prisesfiche.js';
import { priseDe } from '../app/noyau.jsx';
import { entitesAppareilDe, nomAppareilDe } from '../state.js';
import { useLoggia } from '../runtime.js';
import { appareilsTableau, ajouterPrises, sourcesMaison, parTranche, sommeTranches, totalParTranche, bornesMemePoint, classement } from '../energieclasse.js';
import { CARTE, CL_ONGLETS, ONGLETS, onglet, TITRE, SURTITRE, compteursConso } from './energiehisto.jsx';
import { idsDe } from '../energieparts.js';

/** Les lignes montrées avant « Tout voir » : la rangée ne s'allonge pas sans qu'on le demande. */
const PREMIERES = 5;

/* La question à Home Assistant : le `change` de chaque compteur, et la moyenne d'un prix qui varie. */
const requete = (ids, debut, fin, pas) => ({
  type: 'recorder/statistics_during_period', start_time: new Date(debut).toISOString(), end_time: new Date(fin).toISOString(),
  statistic_ids: ids, period: pas, types: ['change', 'mean'],
});

/** Les prises que la découverte reconnaît et qui comptent leur énergie : `[{ prise, energie, nom, puissance }]`. */
function prisesMesurees(S) {
  const out = [];
  for (const id of Object.keys(S || {})) {
    if (id.indexOf('switch.') !== 0) continue;
    const p = priseDe(S, id);
    if (p && p.prise && p.energie) out.push({ prise: id, energie: p.energie, puissance: p.puissance, nom: (S[id].attributes || {}).friendly_name || null });
  }
  return out;
}

/** La statistique de la période et celle d'avant, gardées quatre minutes (ADR 0378) : `{ cur, prev, pret }`. */
function useDeuxPeriodes(hass, ids, periode, tour) {
  const [lu, setLu] = useState({ cur: null, prev: null, pret: false });
  const vivantHass = useRef(hass);
  vivantHass.current = hass;
  const cle = ids.join('|');
  const parle = hass && typeof hass.callWS === 'function' ? 1 : 0;
  useEffect(() => {
    let vivant = true;
    const h = vivantHass.current;
    if (!parle || !cle) { setLu({ cur: null, prev: null, pret: true }); return undefined; }
    const b = bornesMemePoint(periode);
    const k = 'classe#' + periode + '#' + cle;
    const garde = statsGardees(k);
    if (garde) { setLu({ ...garde.res, pret: true }); if (garde.fraiche) return () => { vivant = false; }; } else setLu({ cur: null, prev: null, pret: false });
    const liste = cle.split('|');
    Promise.all([h.callWS(requete(liste, b.debut, b.fin, b.pas)), h.callWS(requete(liste, b.debutAvant, b.finAvant, b.pas))])
      .then(([cur, prev]) => { if (!vivant) return; const res = { cur: cur || {}, prev: prev || {} }; garderStats(k, res); setLu({ ...res, pret: true }); })
      // Pas de statistiques, ou pas le droit de les lire : la carte se tait ; une relecture ratée garde ce qui était là.
      .catch(() => { if (vivant && !garde) setLu({ cur: null, prev: null, pret: true }); });
    return () => { vivant = false; };
  }, [parle, cle, periode, tour]);
  return lu;
}

/* Ce que fait la ligne depuis la période d'avant : la flèche et l'écart, ou « stable », « nouveau ». */
function Tendance({ l }) {
  if (!l.tendance) return null;
  const e = l.avant > 0 ? Math.round((l.kwh / l.avant - 1) * 100) : null;
  const [texte, couleur, ic] = l.tendance === 'hausse' ? ['+' + e + INSECABLE + '%', 'var(--o-bad)', 'arrow-trend-up']
    : l.tendance === 'baisse' ? ['−' + Math.abs(e) + INSECABLE + '%', 'var(--o-ok)', 'arrow-trend-down']
      : l.tendance === 'nouveau' ? [tr('nouveau'), 'var(--o-accent-soft)', null] : [tr('stable'), 'var(--o-text3)', null];
  return (
    <span data-tendance={l.tendance} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11.5, fontWeight: 700, color: couleur, whiteSpace: 'nowrap' }}>
      {ic && <Fi i={ic} size={11} />}{texte}
    </span>
  );
}

const kwhTexte = (v) => nombre(v, v < 10 ? 2 : 1) + INSECABLE + 'kWh';
const partTexte = (p) => (p == null ? null : Math.round(p * 100) + INSECABLE + '%');
const FILET = 'var(--o-bw,1px) solid var(--o-bd3)';

/* Une ligne : le rang, le nom et sa part, les kWh, le coût, la tendance. Un bouton entier — 44 px au doigt —, qui ouvre la
 * fiche de l'appareil. `sous` : un appareil mesuré sous un autre, en retrait. */
function Ligne({ l, rang, sous = false, ctx }) {
  const { devise, etroit, ouvrir, nomDe, cible } = ctx;
  return (
    <button type="button" data-classe={l.id} onClick={ouvrir ? () => ouvrir(cible(l)) : undefined} disabled={!ouvrir}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 44, padding: sous ? '6px 0 6px 34px' : '9px 0', border: 'none', borderTop: FILET, background: 'transparent', color: 'var(--o-text)', cursor: ouvrir ? 'pointer' : 'default', textAlign: 'left', font: 'inherit' }}>
      {!sous && <span aria-hidden="true" style={{ width: 22, flexShrink: 0, fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>{rang}</span>}
      <span style={{ width: sous ? 24 : 30, height: sous ? 24 : 30, flexShrink: 0, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)', color: 'var(--o-text2)' }}>
        <Fi i="bolt" size={sous ? 11 : 13} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: sous ? 12.5 : 13.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomDe(l)}</span>
        {l.part != null && !sous && (
          <span aria-hidden="true" style={{ display: 'block', marginTop: 5, height: 4, borderRadius: 3, background: 'var(--o-well)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: Math.max(2, Math.round(l.part * 100)) + '%', background: 'var(--o-accent-fond)', borderRadius: 3 }} />
          </span>
        )}
      </span>
      <span style={{ textAlign: 'right', flexShrink: 0, lineHeight: 1.25 }}>
        <span style={{ display: 'block', fontSize: sous ? 12.5 : 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{kwhTexte(l.kwh)}</span>
        <span style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, fontSize: 11.5, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          {l.cout != null && <span>{enDevise(l.cout, devise)}</span>}
          {!sous && !etroit && partTexte(l.part) && <span>{partTexte(l.part)}</span>}
          <Tendance l={l} />
        </span>
      </span>
    </button>
  );
}

/* « Reste de… » : ce que le parent mesure et que ses enfants ne mesurent pas. */
function Reste({ nom, r, devise }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 36, padding: '4px 0 4px 34px', borderTop: FILET, fontSize: 12.5, color: 'var(--o-text3)' }}>
      <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tr('Reste de {nom}', { nom })}</span>
      <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{kwhTexte(r.kwh)}{r.cout != null ? ' · ' + enDevise(r.cout, devise) : ''}</span>
    </div>
  );
}

export function QuiConsomme({ hass, EN = {}, prixHa = [], tour = 0, etroit = false, ouvrir = null }) {
  const { energyPrefs } = useLoggia();
  const [periode, setPeriode] = useState('jour');
  const [tout, setTout] = useState(false);
  const S = (hass && hass.states) || {};
  const num = (id) => { const e = id && S[id]; const n = e ? parseFloat(e.state) : NaN; return Number.isFinite(n) ? n : null; };
  const appareils = ajouterPrises(appareilsTableau(energyPrefs), prisesMesurees(S));
  /* Le total de la maison (F2) : le tableau Énergie ; sans connexion au réseau déclarée, les compteurs d'achat et de revente
   * de la fiche la remplacent. Ni l'un ni l'autre : pas de total — ni part, ni « Autres ». */
  const src = sourcesMaison(energyPrefs);
  const achat = src.reseau ? [] : compteursConso(EN);
  const sources = { plus: [...src.plus, ...achat], moins: [...src.moins, ...(src.reseau ? [] : idsDe(EN, 'injectionJour'))], reseau: src.reseau || achat.length > 0 };
  const tarifs = tarifsMaison(EN, prixHa, num);
  // Un prix qui VARIE (une seule connexion, dont le prix vient d'une entité) : sa moyenne heure par heure fait le coût.
  const dynamique = (prixHa || []).length === 1 && prixHa[0].valeur == null && prixHa[0].entite ? prixHa[0].entite : null;
  const ids = [...new Set([...appareils.map(a => a.id), ...sources.plus, ...sources.moins, ...tarifs.map(t => t.compteur).filter(Boolean), dynamique].filter(Boolean))].sort();
  const lu = useDeuxPeriodes(hass, appareils.length ? ids : [], periode, tour);
  if (!appareils.length) return null;

  const facteur = (id) => facteurKwh((S[id] && S[id].attributes && S[id].attributes.unit_of_measurement) || 'kWh');
  const devise = (hass && hass.config && hass.config.currency) || 'EUR';
  let classe = null;
  if (lu.cur) {
    /* Les compteurs de la période d'AVANT aussi (29/12, ADR 0441) : sur un seul jour, une heure entièrement au soleil n'a que la veille pour
     * dire son tarif (`prixParHeure`). Ils sont déjà lus. */
    const compteurs = { ...lu.cur };
    for (const { compteur: c } of tarifs) if (c && lu.prev && lu.prev[c]) compteurs[c] = [...lu.prev[c], ...(lu.cur[c] || [])];
    const prixFixe = prixParHeure(connexionsHeures(tarifs, compteurs));
    const moyennes = dynamique ? new Map((lu.cur[dynamique] || []).filter(x => typeof x.mean === 'number').map(x => [typeof x.start === 'number' ? x.start : Date.parse(x.start), x.mean])) : null;
    const prixDe = moyennes && moyennes.size ? (t) => (moyennes.has(t) ? moyennes.get(t) : num(dynamique)) : prixFixe;
    const coutDe = (m) => { if (!prixDe || !m || !m.size) return null; let c = 0; for (const [t, v] of m) c += Math.max(0, v) * prixDe(t); return c; };
    const kwh = {}, avant = {}, cout = {};
    appareils.forEach((a) => {
      const m = parTranche(lu.cur[a.id], facteur(a.id));
      kwh[a.id] = sommeTranches(m);
      avant[a.id] = lu.prev ? sommeTranches(parTranche(lu.prev[a.id], facteur(a.id))) : null;
      cout[a.id] = coutDe(m);
    });
    const tranches = (liste) => liste.map(id => parTranche(lu.cur[id], facteur(id))).filter(m => m.size);
    const plus = tranches(sources.plus);
    const total = sources.reseau && plus.length ? totalParTranche(plus, tranches(sources.moins)) : null;
    classe = classement({ appareils, kwh, avant, cout, total: total ? sommeTranches(total) : null, coutTotal: total ? coutDe(total) : null });
  }
  if (lu.pret && (!classe || !classe.lignes.length)) return null;

  const nomDe = (l) => l.nom || (S[l.id] && S[l.id].attributes && S[l.id].attributes.friendly_name) || nomAppareilDe(l.id) || l.id;
  // La fiche à ouvrir : la prise de la ligne, sinon une prise sur le même appareil, sinon le capteur et son historique.
  const cible = (l) => l.prise || entitesAppareilDe(l.id).find(e => e.indexOf('switch.') === 0 && priseDe(S, e).prise) || l.id;
  const PERIODES = [['jour', tr('Jour')], ['semaine', tr('Semaine')], ['mois', tr('Mois')], ['annee', tr('Année')]];
  const titre = periode === 'jour' ? tr('Aujourd’hui') : periode === 'semaine' ? tr('Cette semaine') : periode === 'mois' ? tr('Ce mois-ci') : tr('Cette année');
  const avantTexte = periode === 'jour' ? tr('Comparé à hier à la même heure') : periode === 'semaine' ? tr('Comparé à la semaine dernière au même moment')
    : periode === 'mois' ? tr('Comparé au mois dernier au même moment') : tr('Comparé à l’an passé au même moment');
  const lignes = classe ? classe.lignes : [];
  const vues = tout ? lignes : lignes.slice(0, PREMIERES);

  const ctx = { devise, etroit, ouvrir, nomDe, cible };

  return (
    <section data-qui-consomme="" style={{ ...CARTE, padding: etroit ? 14 : '22px 24px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={SURTITRE}>{tr('Qui consomme le plus')}</div>
          <div style={TITRE}>{titre}</div>
        </div>
        {/* « Tout voir » est un lien d'en-tête : pas de fausse ligne au bas de la liste. */}
        {lignes.length > PREMIERES && (
          <button type="button" onClick={() => setTout(!tout)} aria-expanded={tout}
            style={{ alignSelf: 'center', minHeight: 32, padding: '0 4px', border: 'none', background: 'transparent', color: 'var(--o-accent-soft)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
            {tout ? tr('Les {n} premiers', { n: PREMIERES }) : tr('Tout voir ({n})', { n: lignes.length })}
          </button>
        )}
      </div>
      <div style={{ marginTop: 14, marginBottom: 6 }}>
        <div className={CL_ONGLETS} style={ONGLETS}>
          {PERIODES.map(([id, lb]) => (
            <button key={id} type="button" onClick={() => setPeriode(id)} aria-pressed={periode === id} style={onglet(periode === id)}>{lb}</button>
          ))}
        </div>
      </div>
      {!lu.pret && !classe && <div aria-hidden="true" style={{ minHeight: 5 * 52 }} />}
      {vues.map((l, i) => (
        <div key={l.id}>
          <Ligne l={l} rang={i + 1} ctx={ctx} />
          {l.enfants.map(e => <Ligne key={e.id} l={e} sous ctx={ctx} />)}
          {l.reste && <Reste nom={nomDe(l)} r={l.reste} devise={devise} />}
        </div>
      ))}
      {classe && classe.autres && (tout || lignes.length <= PREMIERES) && (
        <div data-classe="autres" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
          <span aria-hidden="true" style={{ width: 22, flexShrink: 0 }} />
          <span style={{ width: 30, height: 30, flexShrink: 0, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)', color: 'var(--o-text3)' }}><Fi i="interrogation" size={13} /></span>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, color: 'var(--o-text2)' }}>{tr('Autres, non mesuré')}</span>
          <span style={{ textAlign: 'right', lineHeight: 1.25 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{kwhTexte(classe.autres.kwh)}</span>
            <span style={{ display: 'block', fontSize: 11.5, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {[classe.autres.cout != null ? enDevise(classe.autres.cout, devise) : null, !etroit ? partTexte(classe.autres.part) : null].filter(Boolean).join(' · ')}
            </span>
          </span>
        </div>
      )}
      {/* La tendance se lit contre la période d'avant AU MÊME POINT : le dire, une fois, sous la liste. */}
      {classe && <div style={{ marginTop: 10, fontSize: 11.5, fontWeight: 500, color: 'var(--o-text3)' }}>{avantTexte}</div>}
    </section>
  );
}
