/* ── La feuille Présence : toute la maisonnée (sortie de galerie.jsx au lot 16 de la revue du 31/10 ; ADR 0321) ──
 *
 * Chargée à la demande, au premier toucher de la carte Présence (`CvPresence`,
 * galerie.jsx) : elle n'a rien à faire au démarrage. Son texte est celui de
 * galerie.jsx, tel quel, plus « Voir sur la carte » — la carte des personnes et
 * des traceurs (feuillecarte.jsx), chargée à son tour à la demande, Leaflet
 * compris. */
import { useState, useEffect, useRef, Suspense } from 'react';
import { lazyRecharge } from '../recharge.js';
import { BottomSheet, TitreFeuille, editBtn } from '../ui.jsx';
import { BoutonConfirme } from '../fichecommune.jsx';
import { relTime } from '../format.js';
import { tr, locale } from '../i18n.js';
import { enregistrerRefus } from '../refus.js';
import { REFUS_TELEPHONE } from '../refustelephone.js';
import { getHass, LOGGIA_INDEX, plateformeDe } from '../state.js';
import { pickSibling } from '../discovery.js';
import { lireHistorique } from '../absence.js';
import { mouvementsDuJour, texteJournee, pileDuTelephone } from '../journeepresence.js';

enregistrerRefus(REFUS_TELEPHONE);
const FeuilleCarte = lazyRecharge(() => import('../feuillecarte.jsx'));
const FichePersonne = lazyRecharge(() => import('../fichepersonne.jsx'));

const heure = (t) => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
const minuitDe = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

/* La journée de chacun (P3, ADR 0383) : l'historique des `person` depuis minuit, lu UNE fois à l'ouverture de la feuille. */
function useJournees(ids) {
  const [series, setSeries] = useState({});
  const cle = ids.join(',');
  useEffect(() => {
    const h = getHass();
    if (!h || typeof h.callApi !== 'function' || !cle) return undefined;
    let vivant = true;
    const q = 'history/period/' + new Date(minuitDe()).toISOString() + '?filter_entity_id=' + cle.split(',').map(encodeURIComponent).join(',')
      + '&minimal_response&no_attributes';
    Promise.resolve(h.callApi('GET', q)).then((r) => { if (vivant) setSeries(lireHistorique(r)); }, () => {});
    return () => { vivant = false; };
  }, [cle]);
  return series;
}

/* Ce qu'on ajoute sous « zone · depuis » : la journée, puis la pile de son téléphone (P3) ; '' s'il n'y a rien à dire. */
function ligneJournee(p, series, S) {
  const journee = texteJournee(mouvementsDuJour(series[p.haid], minuitDe()), heure);
  const n = pileDuTelephone(S, p.haid, plateformeDe, (tel) => pickSibling(LOGGIA_INDEX, S, tel, { domain: 'sensor', deviceClass: 'battery' }));
  return [journee, n != null ? tr('téléphone {n} %', { n }) : ''].filter(Boolean).join(' · ');
}

/* « Où est mon téléphone ? » (lot C, ADR 0405, C22 ; chacun le sien, lot C2, ADR 0414) : les personnes dont un téléphone de l'application
 * est découvert ET que CE compte a le droit de faire sonner — la sienne, ou toutes pour un administrateur —, lues UNE fois à
 * l'ouverture (`loggia/telephones`). Le bouton n'existe que pour elles, et seulement avec le composant : l'écran ne propose rien
 * que le serveur refuserait. */
function useTelephones() {
  const [personnes, setPersonnes] = useState([]);
  useEffect(() => {
    const h = getHass();
    if (!h || typeof h.callWS !== 'function') return undefined;
    let vivant = true;
    Promise.resolve(h.callWS({ type: 'loggia/telephones' })).then((r) => { if (vivant && r && Array.isArray(r.personnes)) setPersonnes(r.personnes); }, () => {});
    return () => { vivant = false; };
  }, []);
  return personnes;
}

/* « Faire sonner », en deux touchers (`BoutonConfirme`, fichecommune.jsx : armé, il dit « Faire sonner ? »). La réponse se dit 5 s
 * sous la ligne, avec le rappel des alertes critiques : sans elles, un iPhone reste muet. Le serveur ne sonne qu'une fois toutes
 * les 30 s par personne ; il le dit, l'écran le répète. Rien ne sonne tout seul. */
export function BoutonSonner({ person, nom }) {
  const [issue, setIssue] = useState(null); // null | 'envoi' | 'ok' | 'refus' | 'pas_le_sien' | { attendre }
  const minuterie = useRef(null);
  useEffect(() => () => clearTimeout(minuterie.current), []);
  const sonner = () => {
    const h = getHass();
    if (!h || typeof h.callWS !== 'function' || issue === 'envoi') return;
    clearTimeout(minuterie.current);
    setIssue('envoi');
    Promise.resolve(h.callWS({ type: 'loggia/telephone/sonner', person }))
      .then((r) => setIssue(r && r.attendre ? { attendre: r.attendre } : r && r.envoye ? 'ok' : 'refus'), (e) => setIssue(e && e.code === 'telephone_pas_le_sien' ? 'pas_le_sien' : 'refus'))
      .then(() => { minuterie.current = setTimeout(() => setIssue(null), 5000); });
  };
  const message = issue === 'ok' ? tr('Le téléphone sonne. S’il reste muet, autorisez les alertes critiques de l’application Home Assistant.')
    : issue === 'refus' ? tr('Le téléphone n’a pas pu être joint.')
      : issue === 'pas_le_sien' ? REFUS_TELEPHONE.telephone_pas_le_sien()
        : issue && issue.attendre ? tr('Il vient de sonner : réessayez dans {n} s.', { n: issue.attendre }) : null;
  return (<>
    <BoutonConfirme libelle={tr('Faire sonner')} nom={tr('Faire sonner le téléphone de {nom}', { nom })} onConfirme={sonner} style={{ flexShrink: 0, minHeight: 36 }} />
    {/* La région est toujours montée (ADR 0107) : remplie à son apparition, elle se tairait. Vide, elle sort du flux. */}
    <span role="status" data-sonnerie="" className={message ? undefined : 'o-vh'}
      style={message ? { flexBasis: '100%', fontSize: 12, fontWeight: 500, lineHeight: 1.4, color: issue === 'ok' ? 'var(--o-text2)' : 'var(--o-warn)', paddingLeft: 46 } : undefined}>{message || ''}</span>
  </>);
}

/* Toute la maisonnée, sans limite : la carte n'en montre que ce que 184 px
 * peuvent porter. Même patron que les autres feuilles (ADR 0055) : hauteur au
 * contenu, une croix en bout de ligne d'en-tête. Chaque ligne dit où est la
 * personne et depuis quand, comme la carte d'une personne seule. */
function FeuillePresence({ liste, onClose }) {
  const maison = liste.filter(p => p.home).length;
  const [carte, setCarte] = useState(false);
  const [fiche, setFiche] = useState(null); // la personne dont on ouvre la fiche (lot J, K1)
  const series = useJournees(liste.map(p => p.haid).filter(Boolean));
  const sonnables = useTelephones();
  const S = (getHass() && getHass().states) || {};
  return (
    <BottomSheet onClose={onClose}>
      <TitreFeuille marge={12}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
          <span style={{ fontSize: 17, fontWeight: 700 }}>{tr('Présence')}</span>
          <span style={{ fontSize: 12, fontWeight: 800, color: maison ? 'var(--o-ok)' : 'var(--o-text3)' }}>{maison + ' / ' + liste.length}</span>
        </span>
      </TitreFeuille>
      <div role="list">
        {liste.map((p) => (
          <div key={p.haid} role="listitem" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, rowGap: 6, padding: '9px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
            <button type="button" onClick={() => setFiche(p.haid)} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: 0, border: 'none', background: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
            <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: p.img ? `url("${p.img}") center/cover` : 'var(--o-s1)', fontSize: 12, fontWeight: 700, color: p.home ? 'var(--o-text2)' : 'var(--o-text3)', opacity: p.home || !p.img ? 1 : .55 }}>{!p.img && p.name.slice(0, 2).toUpperCase()}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
              <span style={{ display: 'block', fontSize: 12, fontWeight: 500, color: p.home ? 'var(--o-ok)' : 'var(--o-text3)' }}>{p.mot + (p.lc ? ' · ' + relTime(p.lc).toLowerCase() : '')}</span>
              {ligneJournee(p, series, S) && <span data-journee="" style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginTop: 2 }}>{ligneJournee(p, series, S)}</span>}
            </span>
            </button>
            <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, background: p.home ? 'var(--o-ok)' : 'var(--o-text3)' }} />
            {sonnables.indexOf(p.haid) >= 0 && <BoutonSonner person={p.haid} nom={p.name} />}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setCarte(true)} style={{ ...editBtn(), marginTop: 12 }}>{tr('Voir sur la carte')}</button>
      {fiche && <Suspense fallback={null}><FichePersonne id={fiche} hass={getHass()} onClose={() => setFiche(null)} /></Suspense>}
      {carte && <Suspense fallback={null}><FeuilleCarte suivies={liste} onClose={() => setCarte(false)} /></Suspense>}
    </BottomSheet>
  );
}

export default FeuillePresence;
