/* ── Le prochain grand événement, au-delà de la semaine (ADR 0401, C9) ──────
 *
 * Le rail ne montre que sept jours. Sous la bande, une ligne dit le premier événement de JOURNÉE ENTIÈRE qui vient après —
 * vacances, anniversaire, fête — jusqu'à soixante jours. Une journée entière seulement : un rendez-vous à l'heure se prépare la
 * veille, il n'a pas à occuper cette ligne. L'âge d'un anniversaire n'est dit que si la source l'écrit : une année entre
 * parenthèses dans le titre, « Léa (2015) ». Aucun nom d'agenda n'est deviné ici, sauf pour écarter la collecte des déchets, qui
 * a sa bannière. Chargé à la demande (la carte du rail n'en porte que l'appel). Il porte aussi, au-dessus, la ligne de demain
 * (lot E, ADR 0407, C8 : lignedemain.jsx), chargée avec lui. */
import { useMemo, useState, useEffect } from 'react';
import { tr, trN } from './i18n.js';
import { nomDeCollecte } from './collecte.js';
import { cleJour, debutDe, ecartJours, jourPlus, parDebut, lireCalendriers, JOURS_AGENDA } from './agenda.js';
import { LigneDemain } from './lignedemain.jsx';
const AUCUN_EVENEMENT = Object.freeze([]);
const HORIZON_GRAND = 60;
const ANNEE_TITRE = /\s*\((\d{4})\)\s*$/;

/** `{ titre, jours, date, age }` du premier événement de journée entière dont le jour tombe entre J+7 et J+60, ou `null`.
 */
export function prochainGrandEvenement(events, base = new Date()) {
  const jour0 = jourPlus(base, 0);
  let meilleur = null;
  for (const e of Array.isArray(events) ? events : []) {
    const s = e && e.start;
    if (!s || !s.date || s.dateTime || !e.summary) continue;
    const d = debutDe(e);
    if (!d) continue;
    const jours = ecartJours(jour0, d);
    if (jours < JOURS_AGENDA || jours > HORIZON_GRAND) continue;
    if (meilleur && (jours > meilleur.jours || (jours === meilleur.jours && parDebut(e, meilleur.e) >= 0))) continue;
    meilleur = { e, jours, d };
  }
  if (!meilleur) return null;
  const brut = String(meilleur.e.summary).trim();
  const m = brut.match(ANNEE_TITRE);
  const annee = m ? Number(m[1]) : null;
  const age = annee && annee < meilleur.d.getFullYear() ? meilleur.d.getFullYear() - annee : null;
  return { titre: m ? brut.slice(0, brut.length - m[0].length).trim() : brut, jours: meilleur.jours, date: meilleur.d, age };
}

/* La lecture légère du « prochain grand événement » : les journées entières de J+7 à J+60, relues au démarrage, toutes les
 * trente minutes et à minuit (`jourAuj`). Un affichage seulement, rien n'est commandé chez Home Assistant. La collecte des
 * déchets en est écartée : elle a sa bannière. */
function useProchainGrand(hass, jourAuj) {
  const [events, setEvents] = useState(AUCUN_EVENEMENT);
  const S = hass && hass.states;
  const api = hass && hass.callApi ? hass.callApi.bind(hass) : null;
  const apiPret = api ? 1 : 0;
  const ids = useMemo(() => (S ? Object.keys(S).filter(id => id.indexOf('calendar.') === 0
    && !nomDeCollecte((S[id].attributes || {}).friendly_name, id.slice(9))) : []), [S]);
  const sig = ids.join('|');
  useEffect(() => {
    if (!api || !sig) { setEvents(AUCUN_EVENEMENT); return undefined; }
    let mort = false;
    const lire = async () => {
      const debut = jourPlus(new Date(jourAuj), JOURS_AGENDA);
      const tous = await lireCalendriers(api, sig.split('|'), debut, jourPlus(debut, HORIZON_GRAND - JOURS_AGENDA + 1));
      if (!mort && tous) setEvents(tous);
    };
    lire();
    const iv = setInterval(lire, 30 * 60000);
    return () => { mort = true; clearInterval(iv); };
  }, [apiPret, sig, jourAuj]);
  return events;
}


/** La ligne : « Dans 12 jours : Vacances à la mer ». Un appui rend le jour (`onOuvrir(clé)`), la feuille s'ouvre dessus. */
function LigneGrand({ hass, jourAuj, base, onOuvrir }) {
  const lointains = useProchainGrand(hass, jourAuj);
  const grand = useMemo(() => prochainGrandEvenement(lointains, base), [lointains, base]);
  if (!grand) return null;
  return (
    <button type="button" onClick={onOuvrir ? () => onOuvrir(cleJour(grand.date)) : undefined}
      style={{ minHeight: 36, padding: '6px 12px', borderRadius: 12, border: 'none', background: 'var(--o-s2)', color: 'var(--o-text2)', font: 'inherit', fontSize: 12.5, textAlign: 'left', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
      {tr('Dans {n} jours : {t}', { n: grand.jours, t: grand.titre })}{grand.age ? ' · ' + trN(grand.age, '{n} an', '{n} ans') : ''}
    </button>
  );
}

/** Les lignes de l'agenda chargées à la demande : demain (C8), puis le prochain grand événement (C9). */
export default function LignesAgenda(props) {
  return <><LigneDemain hass={props.hass} jourAuj={props.jourAuj} onOuvrir={props.onOuvrir} /><LigneGrand {...props} /></>;
}
