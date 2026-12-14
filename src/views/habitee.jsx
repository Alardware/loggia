/* La simulation de présence : ses réglages (lot B3, ADR 0404).
 *
 * Le serveur (`habitee.py`) tient la règle — elle marche dashboard fermé, ce qui est le minimum pour une maison qu'on a quittée.
 * Ici, la case, la plage, les jours à regarder en arrière et, si on veut la restreindre, les lampes ; au-dessus, ce qu'elle fait
 * (`barremaison.jsx`, chargée à la demande). Elle est DÉCOCHÉE d'emblée : une maison qui allume des lampes toute seule ne se découvre pas par
 * hasard. Elle n'agit qu'en Vacances, jamais quand quelqu'un est là.
 *
 * « Observer sans agir » (Paramètres › Règles) vaut pour elle aussi : le journal dit ce qui serait fait, rien ne s'allume.
 *
 * Le panneau « Départ et retour » la porte à sa suite : elle lit la même liste de personnes (« Qui compte »). */
import { Suspense } from 'react';
import { cvName, RegleEntete, usePli, useEtatServeur } from '../ui.jsx';
import { ZONE_REGLAGES, CAPITALES } from './parcommun.jsx';
import { PresenceReglages, ChampNombre } from './presence.jsx';
import { tr, comparerTextes } from '../i18n.js';
import { raisonEchec } from '../refus.js';
import { lazyRecharge } from '../recharge.js';
import { puce } from '../styles.js';
import { ChampHeure } from '../fichecommune.jsx';

/* La ligne et le plan sont ceux de la feuille des Vacances (`barremaison.jsx`, chargé à la demande) : un seul dessin pour les deux
 * écrans. Pris par un import dynamique — un lien statique ajouterait au démarrage la ligne de préchargement de ce module. Introuvable,
 * il ne rend rien : c'est un complément, pas un réglage. */
const VueSimulation = lazyRecharge(() => import('../barremaison.jsx').then(m => ({ default: m.VueSimulation })), { decor: true });

/* Les mêmes bornes et défauts que le serveur (`habitee_calcul.py` : JOURS_AVANT_DEFAUT, JOURS_AVANT_MAX). */
const JOURS = { defaut: 7, min: 1, max: 28 };

function SimulationReglages({ hass, cardSt }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const { etat, setEtat, err, setErr, vivant } = useEtatServeur(hass, 'loggia/habitee/etat', 5000, tr('Réglages indisponibles.'));
  const [pli, plier] = usePli('presence:simulation');
  const cfg = (etat && etat.config) || null;

  const enregistrer = async (patch) => {
    if (!h || !cfg) return;
    // Montré d'avance ; le serveur rend l'état entier (le plan se refait si ce qui le fait change).
    setEtat(e => (e ? { ...e, config: { ...e.config, ...patch, plage: patch.plage ? { ...e.config.plage, ...patch.plage } : e.config.plage } } : e));
    try {
      const r = await h.callWS({ type: 'loggia/habitee/config', patch });
      if (vivant.current && r && r.etat) setEtat(r.etat);
    } catch (e) {
      setErr(raisonEchec(e, 'loggia_habitee'));
    }
  };

  /* Les lampes de vie que l'écran propose, plus celles déjà désignées que le serveur ne propose plus (une veilleuse, une lampe
   * partie) : elles restent visibles pour pouvoir être retirées. */
  const choisies = (cfg && cfg.lampes) || [];
  const lampes = [...new Set([...((etat && etat.possibles) || []), ...choisies])]
    .map(id => ({ id, nom: cvName(hass && hass.states ? hass.states[id] : null, id) })).sort((a, b) => comparerTextes(a.nom, b.nom));

  if (!cfg) {
    return (
      <div style={cardSt}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>{tr('Simulation de présence')}</div>
        <div style={{ fontSize: 12, fontWeight: 700, color: err ? 'var(--o-bad)' : 'var(--o-text3)' }}>{err || tr('Chargement…')}</div>
      </div>
    );
  }

  const plage = cfg.plage || {};
  const label = { fontSize: 12, fontWeight: 700 };
  const ligne = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 };
  const note = { fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 6 };
  const champ = { padding: '8px 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text1)', fontSize: 13, fontWeight: 500 };
  const toutes = choisies.length === 0;

  return (
    <div style={cardSt}>
      <RegleEntete ico="bulb" nom={tr('Simulation de présence')}
        desc={tr('Pendant les vacances, quelques lampes s’allument aux heures où elles l’étaient quelques jours plus tôt, puis s’éteignent. Tout s’arrête dès que quelqu’un rentre.')}
        on={!!cfg.actif} cb={() => enregistrer({ actif: !cfg.actif })}
        plie={pli} onPlier={plier} zone="presence-simulation" />
      <Suspense fallback={null}><VueSimulation hass={hass} etat={etat} /></Suspense>
      {etat.code === 'personne_suivie' && (
        <div style={note}>{tr('Les personnes se choisissent dans « Départ et retour », sous « Qui compte ».')}</div>
      )}
      {cfg.actif && !pli && (
        <div id="presence-simulation" style={ZONE_REGLAGES}>
          <div style={ligne}>
            <span style={{ ...label, minWidth: 88 }}>{tr('Plage horaire')}</span>
            <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>{tr('De')}</span>
            <ChampHeure valeur={plage.debut || '17:00'} aLaSortie nom={tr('Début de la plage de simulation')} onValide={v => enregistrer({ plage: { debut: v } })} />
            <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>{tr('à')}</span>
            <ChampHeure valeur={plage.fin || '23:30'} aLaSortie nom={tr('Fin de la plage de simulation')} onValide={v => enregistrer({ plage: { fin: v } })} />
          </div>
          <div style={note}>{tr('Les lampes s’allument dans cette plage : à l’heure de leur historique, ou au hasard quand il n’y en a pas.')}</div>
          <div style={ligne}>
            <span style={{ ...label, minWidth: 88 }}>{tr('Jours en arrière')}</span>
            <ChampNombre nom={tr('Jours en arrière')} valeur={cfg.jours_avant != null ? cfg.jours_avant : JOURS.defaut} min={JOURS.min} max={JOURS.max}
              onValide={n => enregistrer({ jours_avant: n })} style={{ ...champ, width: 74 }} />
          </div>
          <div style={note}>{tr('Le plan reprend ce que les lampes ont fait ce jour-là, à quelques minutes près.')}</div>
          <div style={{ marginTop: 14 }}>
            <div style={{ ...CAPITALES, marginBottom: 7 }}>{tr('Quelles lampes')}</div>
            {lampes.length === 0 && <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500 }}>{tr('Aucune lampe trouvée.')}</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {lampes.length > 0 && (
                <button type="button" aria-pressed={toutes} onClick={() => { if (!toutes) enregistrer({ lampes: [] }); }} style={puce(toutes)}>{tr('Toutes les lampes de vie')}</button>
              )}
              {lampes.map(l => {
                const on = choisies.indexOf(l.id) >= 0;
                return (
                  <button key={l.id} type="button" aria-pressed={on} onClick={() => enregistrer({ lampes: on ? choisies.filter(x => x !== l.id) : [...choisies, l.id] })} style={puce(on)}>{l.nom}</button>
                );
              })}
            </div>
            <div style={note}>{tr('Les veilleuses et les prises protégées ne s’allument jamais.')}</div>
          </div>
        </div>
      )}
      {err && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)', marginTop: 8 }}>{err}</div>}
    </div>
  );
}

/** Le panneau « Départ et retour », suivi de la simulation : un seul onglet pour les deux règles qui lisent « Qui compte ». */
export function PresenceEtSimulation(props) {
  return (
    <>
      <PresenceReglages {...props} />
      <SimulationReglages {...props} />
    </>
  );
}
