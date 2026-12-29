/* ── La santé du système, côté écran (lot H, ADR 0410) ──
 *
 * Les morceaux d'écran des points S1, S2, S5, S6 et S15, chargés avec la vue Système (jamais au démarrage). Tout ce qui se CALCULE vit
 * dans `santesysteme.js`, `sauvegardelieux.js`, `disquepente.js` et `journalbruit.js`, testés à sec ; ici, les lectures et le dessin.
 *
 * Les gestes qui agissent — sauvegarder maintenant, relancer une intégration, recharger la configuration — sont ceux d'un
 * administrateur, en DEUX temps (le premier arme quatre secondes, le second confirme), et n'apparaissent que si Home Assistant publie
 * le service. Rien ne se lance seul. */
import { useState, useEffect, useRef } from 'react';
import { Fi } from './ui.jsx';
import { tr, trN, locale } from './i18n.js';
import { serviceDisponible } from './santesysteme.js';
import { premierPlein, FENETRE_JOURS } from './disquepente.js';
import { entreesParDomaine } from './journalbruit.js';
import { vif } from './ambrevif.js';

const estAdmin = (hass) => !!(hass && hass.user && hass.user.is_admin === true);
const peutAppeler = (hass) => !!(hass && typeof hass.callService === 'function');

const BOUTON = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', flexShrink: 0, font: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', background: 'var(--o-s2)', color: 'var(--o-text)' };
const BOUTON_ARME = { ...BOUTON, background: 'rgba(var(--o-warn2-rgb),.22)', color: 'var(--o-warn2)' };

/** Un geste en deux temps : `[arme, taper]`. Le premier appel arme quatre secondes ; le second, dans ce délai, exécute. */
function useDeuxTemps() {
  const [arme, setArme] = useState(null);
  const minuterie = useRef(null);
  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current); }, []);
  const taper = (id, agir) => {
    if (minuterie.current) clearTimeout(minuterie.current);
    if (arme === id) { setArme(null); agir(); return; }
    setArme(id);
    minuterie.current = setTimeout(() => setArme(null), 4000);
  };
  return [arme, taper];
}

/* ── S2 · la frise des trente derniers jours ─────────────────────────────── */

const MOTS_JOUR = () => ({ ok: tr('sauvegarde réussie'), echec: tr('échec'), rien: tr('aucune sauvegarde') });
const COULEUR_CASE = { ok: 'var(--o-ok)', echec: 'var(--o-bad)', rien: 'var(--o-bd1)' };

/** Une case par jour, du plus ancien à aujourd'hui. La couleur ne dit pas tout : chaque case porte son titre, la frise un résumé
 *  lu à voix haute, et une ligne écrite en dessous ; une case sans sauvegarde est aussi plus basse. */
export function FriseSauvegardes({ frise }) {
  if (!frise) return null;
  const mots = MOTS_JOUR();
  const resume = [trN(frise.reussies, '{n} réussie', '{n} réussies'), trN(frise.echecs, '{n} en échec', '{n} en échec'), trN(frise.sans, '{n} jour sans sauvegarde', '{n} jours sans sauvegarde')].join(', ');
  const titre = tr('Sauvegardes des {n} derniers jours', { n: frise.cases.length });
  return (
    <div data-frise-sauvegardes="" style={{ marginTop: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{titre}</div>
      <div role="img" aria-label={tr('{a} : {b}', { a: titre, b: resume })} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 22, marginTop: 6 }}>
        {frise.cases.map(c => (
          <span key={c.t} title={tr('{a} : {b}', { a: new Date(c.t).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }), b: mots[c.etat] })}
            style={{ flex: 1, minWidth: 0, borderRadius: 3, height: c.etat === 'rien' ? 6 : '100%', background: COULEUR_CASE[c.etat] }} />
        ))}
      </div>
      <div style={{ fontSize: 12, fontWeight: 500, color: frise.echecs ? 'var(--o-bad)' : 'var(--o-text2)', marginTop: 6 }}>{resume}</div>
    </div>
  );
}

/* ── S2 · « Sauvegarder maintenant » ─────────────────────────────────────── */

/** Le bouton n'existe que pour un administrateur, si Home Assistant publie `backup.create_automatic`, et quand le gestionnaire est au
 *  repos. Deux gestes ; ensuite « en cours », puis ce que Home Assistant a répondu. `etat` : l'état du gestionnaire de sauvegarde, ou null. */
export function SauvegarderMaintenant({ hass, index, etat }) {
  const [arme, taper] = useDeuxTemps();
  const [phase, setPhase] = useState('repos');
  const vivant = useRef(true);
  useEffect(() => { vivant.current = true; return () => { vivant.current = false; }; }, []);
  if (!estAdmin(hass) || !peutAppeler(hass) || !serviceDisponible(hass, index, 'backup', 'create_automatic')) return null;
  const enCours = phase === 'cours' || (etat != null && etat !== 'idle');
  const lancer = () => {
    setPhase('cours');
    new Promise((ok) => ok(hass.callService('backup', 'create_automatic', {})))
      .then(() => { if (vivant.current) setPhase('fait'); }, () => { if (vivant.current) setPhase('echec'); });
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
      <button type="button" data-sauvegarder-maintenant="" disabled={enCours} onClick={() => taper('sauvegarder', lancer)}
        style={{ ...(arme ? BOUTON_ARME : BOUTON), opacity: enCours ? .5 : 1, cursor: enCours ? 'default' : 'pointer' }}>
        <Fi i="cloud-check" size={14} />{enCours ? tr('Sauvegarde en cours…') : arme ? tr('Confirmer : sauvegarder maintenant') : tr('Sauvegarder maintenant')}
      </button>
      <span role="status" style={{ fontSize: 12, fontWeight: 700, color: phase === 'echec' ? 'var(--o-bad)' : 'var(--o-text2)' }}>
        {phase === 'fait' && !enCours ? tr('Sauvegarde terminée.') : phase === 'echec' ? tr('Home Assistant n’a pas pu sauvegarder.') : ''}
      </span>
    </div>
  );
}

/* ── S5 · la prévision du disque ─────────────────────────────────────────── */

const MAX_DISQUES = 6;
const RELIRE_MS = 30 * 60000;

/** `{ id, jours, niveau }` du disque suivi qui sera plein le premier, ou null. Les moyennes quotidiennes de trente jours, relues toutes
 *  les trente minutes. `ids` : les capteurs de disque que la maison suit ; `courants` : leur pourcentage du moment. */
export function usePrevisionDisque(hass, ids, courants) {
  const [lectures, setLectures] = useState({});
  const ref = useRef(hass);
  useEffect(() => { ref.current = hass; });
  const cle = (ids || []).slice(0, MAX_DISQUES).join(',');
  const connecte = !!(hass && typeof hass.callWS === 'function') && estAdmin(hass);
  useEffect(() => {
    if (!connecte || !cle) return undefined;
    let vivant = true;
    const lire = () => {
      const debut = new Date(Date.now() - FENETRE_JOURS * 86400000).toISOString();
      cle.split(',').forEach(id => {
        new Promise((ok) => ok(ref.current.callWS({ type: 'recorder/statistics_during_period', start_time: debut, statistic_ids: [id], period: 'day', types: ['mean'] })))
          .then(r => { if (vivant && r && Array.isArray(r[id])) setLectures(avant => ({ ...avant, [id]: r[id] })); }, () => { /* pas de statistiques : pas de prévision */ });
      });
    };
    lire();
    const t = setInterval(lire, RELIRE_MS);
    return () => { vivant = false; clearInterval(t); };
  }, [connecte, cle]);
  return premierPlein(lectures, courants);
}

/* ── S6 · le bruit du journal ────────────────────────────────────────────── */

/** Les entrées de configuration par intégration, lues UNE fois par un administrateur ; {} sinon. Format de `config_entries/get`
 *  non vérifié sur une installation : un champ illisible ne montre simplement pas « Relancer ». */
export function useEntreesIntegrations(hass, actif) {
  const [entrees, setEntrees] = useState({});
  const ref = useRef(hass);
  useEffect(() => { ref.current = hass; });
  const connecte = !!(hass && typeof hass.callWS === 'function') && estAdmin(hass);
  useEffect(() => {
    if (!connecte || !actif) return undefined;
    let vivant = true;
    new Promise((ok) => ok(ref.current.callWS({ type: 'config_entries/get' })))
      .then(l => { if (vivant) setEntrees(entreesParDomaine(l)); }, () => { /* illisible : pas de bouton */ });
    return () => { vivant = false; };
  }, [connecte, actif]);
  return entrees;
}

/** Le haut du journal : les intégrations qui écrivent beaucoup d'erreurs, une ligne chacune, puis le reste en une ligne grise. */
export function BlocBruit({ hass, index, bruit, entrees, ignores, onIgnorer, onReafficher }) {
  const [arme, taper] = useDeuxTemps();
  const [issue, setIssue] = useState(null);
  const vivant = useRef(true);
  useEffect(() => { vivant.current = true; return () => { vivant.current = false; }; }, []);
  const nbIgnorees = (ignores || []).length;
  if (!bruit || (!bruit.frequentes.length && !bruit.occasionnelles && !nbIgnorees)) return null;
  const admin = estAdmin(hass);
  const relancable = (o) => admin && peutAppeler(hass) && serviceDisponible(hass, index, 'homeassistant', 'reload_config_entry') && (entrees[o] || []).length > 0;
  const relancer = (o) => {
    const ids = entrees[o] || [];
    Promise.all(ids.map(entry_id => new Promise((ok) => ok(hass.callService('homeassistant', 'reload_config_entry', { entry_id })))))
      .then(() => { if (vivant.current) setIssue({ o, ok: true }); }, () => { if (vivant.current) setIssue({ o, ok: false }); });
  };
  return (
    <div data-bruit-journal="" style={{ paddingBottom: 8, marginBottom: 4, borderBottom: '1px solid var(--o-bd1)' }}>
      {bruit.frequentes.map(g => (
        <div key={g.cle} data-bruit={g.cle} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0' }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--o-bad)', flexShrink: 0, marginTop: 6 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>{trN(g.compte, '{nom} : {n} erreur en 24 h', '{nom} : {n} erreurs en 24 h', { nom: g.origine })}</div>
            {g.message && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 1, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{g.message}</div>}
            {issue && issue.o === g.origine && <div role="status" style={{ fontSize: 12, fontWeight: 700, marginTop: 3, color: issue.ok ? 'var(--o-ok)' : 'var(--o-bad)' }}>{issue.ok ? tr('{nom} relancée.', { nom: g.origine }) : tr('Home Assistant a refusé de relancer {nom}.', { nom: g.origine })}</div>}
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {relancable(g.origine) && (
              <button type="button" data-relancer={g.origine} onClick={() => taper('relancer:' + g.origine, () => relancer(g.origine))} style={arme === 'relancer:' + g.origine ? BOUTON_ARME : BOUTON}>
                {arme === 'relancer:' + g.origine ? tr('Confirmer : relancer') : tr('Relancer')}
              </button>
            )}
            {admin && <button type="button" data-ignorer={g.origine} onClick={() => onIgnorer(g.origine)} style={BOUTON}>{tr('Ignorer ce message')}</button>}
          </div>
        </div>
      ))}
      {bruit.occasionnelles > 0 && <div data-bruit-occasionnel="" style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', padding: '4px 0' }}>{trN(bruit.occasionnelles, '{n} erreur occasionnelle', '{n} erreurs occasionnelles')}</div>}
      {nbIgnorees > 0 && admin && (
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', padding: '4px 0' }}>
          {trN(nbIgnorees, '{n} intégration ignorée', '{n} intégrations ignorées')}{' · '}
          <button type="button" onClick={onReafficher} style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: 'var(--o-accent-soft)', cursor: 'pointer' }}>{tr('Tout réafficher')}</button>
        </div>
      )}
    </div>
  );
}

/* ── S15 · la configuration, avant de redémarrer ─────────────────────────── */

/** Home Assistant valide-t-il sa configuration ? Lu à l'ouverture de la feuille, pour un administrateur : `{ etat: 'verif' | 'conforme' | 'invalide' | 'inconnu', erreurs }`.
 *  Une vérification qui échoue ne bloque rien : Home Assistant refuse de lui-même de redémarrer sur une configuration cassée. */
export function useVerifConfiguration(hass, actif) {
  const [v, setV] = useState({ etat: 'inconnu', erreurs: '' });
  const ref = useRef(hass);
  useEffect(() => { ref.current = hass; });
  const connecte = !!(hass && typeof hass.callApi === 'function') && estAdmin(hass);
  useEffect(() => {
    if (!connecte || !actif) return undefined;
    let vivant = true;
    setV({ etat: 'verif', erreurs: '' });
    new Promise((ok) => ok(ref.current.callApi('POST', 'config/core/check_config')))
      .then(r => {
        if (!vivant) return;
        if (r && r.result === 'invalid') setV({ etat: 'invalide', erreurs: String(r.errors || '').slice(0, 800) });
        else if (r && r.result === 'valid') setV({ etat: 'conforme', erreurs: '' });
        else setV({ etat: 'inconnu', erreurs: '' });
      }, () => { if (vivant) setV({ etat: 'inconnu', erreurs: '' }); });
    return () => { vivant = false; };
  }, [connecte, actif]);
  return v;
}

/* ── S1 · les points à regarder ──────────────────────────────────────────── */

const COULEUR_POINT = { bad: 'var(--o-bad)', warn: vif('var(--o-warn2)'), info: 'var(--o-text3)' };

/** Un point par zone, avec son lien. Les lignes « info » sont plus discrètes et ne comptent pas dans la pastille. */
export function PanneauPoints({ points, onVoir, style }) {
  if (!points.length) return null;
  return (
    <div data-sante-points="" style={{ ...style, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {points.map(p => (
        <div key={p.zone} data-sante-zone={p.zone} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 13, fontWeight: 500, color: p.niveau === 'info' ? 'var(--o-text2)' : 'inherit' }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, marginTop: 6, background: COULEUR_POINT[p.niveau] || COULEUR_POINT.warn }} />
          <span style={{ flex: 1, minWidth: 0 }}>{p.texte}</span>
          <button type="button" onClick={() => onVoir(p.zone)} aria-label={tr('Voir : {texte}', { texte: p.texte })} style={{ background: 'none', border: 'none', padding: '0 0 0 8px', font: 'inherit', fontSize: 12, fontWeight: 700, color: 'var(--o-accent-soft)', cursor: 'pointer', whiteSpace: 'nowrap' }}>{tr('Voir')}</button>
        </div>
      ))}
    </div>
  );
}
