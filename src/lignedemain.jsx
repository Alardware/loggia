/* ── La ligne « demain » de la carte Agenda (lot E, ADR 0407, C8) ──────────────────────────────────────────────────────────
 *
 * Ce que dit demain.js, lu chez Home Assistant : les jours fériés et les vacances de demain dans leurs calendriers (une lecture
 * légère de deux jours, à minuit et toutes les trente minutes), et « demain est-il ouvré ? » chez le capteur Workday. Rien n'est
 * commandé : `workday.check_date` ne fait que répondre. Chargée avec la ligne du prochain grand événement (grandevenement.jsx),
 * à la demande : la carte du rail n'en porte que l'appel. Un appui ouvre la feuille de l'agenda sur demain.
 */
import { useMemo, useState, useEffect, useRef } from 'react';
import { cfgVal, LOGGIA_INDEX } from './state.js';
import { cleJour, jourPlus, lireCalendriers } from './agenda.js';
import { sourcesDemain, ligneDemain, momentDeDemain, dateIso, lireOuvre, CLE_VACANCES } from './demain.js';

const AUCUN = Object.freeze([]);
// « Demain est-il ouvré ? » : gardé six heures par capteur et par date (une réponse pour toute la page).
const OUVRES = new Map();
const SIX_HEURES = 6 * 3600000;
// La teinte du point, par genre : des jetons du thème.
const TEINTES = { ferie: 'var(--o-purple)', vacances: 'var(--o-orange)', weekend: 'var(--o-ok)', conge: 'var(--o-cyan)' };

function useDemain(hass, jourAuj) {
  const S = hass && hass.states;
  // `hass` change d'objet à chaque relevé : il se lit par une référence vivante, les lectures suivent leurs sources.
  const h = useRef(hass);
  useEffect(() => { h.current = hass; });
  const apiPret = !!(hass && hass.callApi);
  const wsPret = !!(hass && typeof hass.callWS === 'function');
  const em = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
  const src = useMemo(() => sourcesDemain(S || {}, (x) => (em ? em.get(x) || null : null)), [S, em]);
  const vac = cfgVal(CLE_VACANCES, null);
  const idVac = typeof vac === 'string' && S && S[vac] ? vac : null;
  const sig = [src.feries.join(','), idVac || ''].join('|');
  const [lu, setLu] = useState({ feries: AUCUN, vacances: AUCUN });
  useEffect(() => {
    if (!apiPret || sig === '|') { setLu({ feries: AUCUN, vacances: AUCUN }); return undefined; }
    let mort = false;
    const api = (...a) => h.current.callApi(...a);
    const [f, v] = sig.split('|');
    const lire = async () => {
      const debut = jourPlus(new Date(jourAuj), 0);
      const fin = jourPlus(debut, 2);
      const [feries, vacances] = await Promise.all([f ? lireCalendriers(api, f.split(','), debut, fin) : AUCUN, v ? lireCalendriers(api, [v], debut, fin) : AUCUN]);
      if (!mort) setLu({ feries: feries || AUCUN, vacances: vacances || AUCUN });
    };
    lire();
    const iv = setInterval(lire, 30 * 60000);
    return () => { mort = true; clearInterval(iv); };
  }, [sig, jourAuj, apiPret]);
  // Le capteur Workday : son état quand il regarde déjà demain (`days_offset` 1), sinon sa réponse pour la date de demain.
  const capteur = src.ouvre && S ? S[src.ouvre] : null;
  const attrs = (capteur && capteur.attributes) || {};
  const decale = Number(attrs.days_offset) === 1;
  const etat = capteur ? capteur.state : null;
  const demainIso = dateIso(jourPlus(new Date(jourAuj), 1));
  const cle = src.ouvre ? src.ouvre + '|' + demainIso : null;
  const [ouvreLu, setOuvreLu] = useState(null);
  useEffect(() => {
    if (!cle || decale || !wsPret) { setOuvreLu(null); return undefined; }
    const g = OUVRES.get(cle);
    if (g && Date.now() - g.t < SIX_HEURES) { setOuvreLu(g.v); return undefined; }
    let mort = false;
    const id = cle.split('|')[0];
    h.current.callWS({ type: 'call_service', domain: 'workday', service: 'check_date', service_data: { check_date: demainIso }, target: { entity_id: id }, return_response: true })
      .then(r => { const v = lireOuvre(r, id); OUVRES.set(cle, { v, t: Date.now() }); if (!mort) setOuvreLu(v); }, () => { if (!mort) setOuvreLu(null); });
    return () => { mort = true; };
  }, [cle, decale, wsPret, demainIso]);
  const ouvre = decale ? (etat === 'on' ? true : etat === 'off' ? false : null) : ouvreLu;
  return { ...lu, workdays: Array.isArray(attrs.workdays) ? attrs.workdays : null, ouvre };
}

/** La ligne : seulement le soir, ou un jour non travaillé ; rien un jour ordinaire. */
export function LigneDemain({ hass, jourAuj, onOuvrir }) {
  const d = useDemain(hass, jourAuj);
  const maintenant = Date.now();
  const ligne = ligneDemain({ maintenant, feries: d.feries, vacances: d.vacances, workdays: d.workdays, ouvre: d.ouvre });
  if (!ligne || !momentDeDemain(maintenant, d.workdays)) return null;
  const demain = cleJour(jourPlus(new Date(jourAuj), 1));
  return (
    <button type="button" data-demain={ligne.genre} onClick={onOuvrir ? () => onOuvrir(demain) : undefined}
      style={{ minHeight: 36, padding: '6px 12px', borderRadius: 12, border: 'none', background: 'var(--o-s2)', color: 'var(--o-text1)', font: 'inherit', fontSize: 12.5, fontWeight: 700, textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: TEINTES[ligne.genre] }} />
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ligne.texte}</span>
    </button>
  );
}
