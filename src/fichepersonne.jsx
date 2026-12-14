/* ── La fiche d'une personne (lot J, ADR 0412, K1) ────────────────────────────
 *
 * Une feuille ouverte d'un toucher sur une personne — une ligne de la feuille Présence, ou sa carte —, chargée à ce moment-là. Rien
 * dans le menu des vues : une personne n'est pas une page. Elle dit où la personne est et depuis quand, la pile de son téléphone,
 * puis — sur SON compte seulement — ses rappels du jour, et la carte du mode enfant que le parent a reliée à elle. Aucune commande
 * d'appareil : c'est une fiche de lecture ; les rappels se cochent comme partout, selon les droits de leur liste.
 *
 * Elle ne s'ouvre que depuis des endroits où la personne est déjà affichée : la position d'un autre n'apparaît donc que chez qui voit
 * déjà la présence. Une maison d'une seule personne n'a que la présence (`personne.js`). */
import { tr } from './i18n.js';
import { BottomSheet, TitreFeuille } from './ui.jsx';
import { lieuPresence, motPresence, initialesPersonne } from './presence.js';
import { depuisTexte, pileDuTelephone } from './journeepresence.js';
import { LOGGIA_INDEX, plateformeDe } from './state.js';
import { pickSibling } from './discovery.js';
import { useTodos, useRelecture, marquerFait, LigneRappel } from './rappelsrail.jsx';
import { rangerTodos, peutCocher } from './todos.js';
import { useEtatEnfant, maisonAvecEnfant } from './enfantetat.js';
import { maisonDePlusieurs, estMonCompte, profilsDePersonne, resumeEnfant } from './personne.js';

const BLOC = { borderRadius: 14, background: 'var(--o-s2)', padding: '12px 14px' };
const TITRE = { fontSize: 12, fontWeight: 800, color: 'var(--o-text2)', marginBottom: 8 };

/* Ses rappels du jour — ceux en retard en tête —, sur son compte seulement. Une ligne se coche si SA liste le permet. */
function RappelsDeMoi({ hass }) {
  const [tick, relire] = useRelecture();
  const taches = useTodos(hass, tick);
  const S = (hass && hass.states) || {};
  const du_jour = rangerTodos(taches, new Date()).aujourdhui;
  return (
    <div data-rappels="" style={BLOC}>
      <div style={TITRE}>{tr('Rappels')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {du_jour.map(t => <LigneRappel key={t.cle} t={t} cochable={peutCocher(S[t.listeId])} maintenant={new Date()}
          onFait={(x) => marquerFait(hass, x).then(relire)} />)}
        {!du_jour.length && <div style={{ fontSize: 12.5, color: 'var(--o-text2)' }}>{tr('Rien à faire aujourd’hui')}</div>}
      </div>
    </div>
  );
}

/* La carte du mode enfant reliée à cette personne : le nom du profil et son état, en lecture seule. */
function CarteEnfantDePersonne({ haid }) {
  const { etat } = useEtatEnfant(maisonAvecEnfant());
  const profils = profilsDePersonne(etat, haid);
  if (!profils.length) return null;
  return (
    <div data-enfant="" style={BLOC}>
      <div style={TITRE}>{tr('Mode enfant')}</div>
      {profils.map(([ident, p]) => {
        const r = resumeEnfant(p, etat);
        return (
          <div key={ident} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 14, fontWeight: 700 }}>{r.nom}</span>
            <span style={{ fontSize: 12.5, color: 'var(--o-text2)' }}>{r.sous}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function FichePersonne({ id, hass, onClose, onEntite = null }) {
  const S = (hass && hass.states) || {};
  const st = S[id];
  if (!st) return null;
  const a = st.attributes || {};
  const nom = a.friendly_name || id;
  const maison = lieuPresence(st).cle === 'maison';
  const depuis = depuisTexte(st.last_changed);
  const pile = pileDuTelephone(S, id, plateformeDe, (tel) => pickSibling(LOGGIA_INDEX, S, tel, { domain: 'sensor', deviceClass: 'battery' }));
  const complete = maisonDePlusieurs(S);
  const img = a.entity_picture || null;
  return (
    <BottomSheet onClose={onClose}>
      <TitreFeuille marge={12}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: img ? `url("${img}") center/cover` : 'var(--o-s1)', fontSize: 14, fontWeight: 700, color: 'var(--o-text2)', boxShadow: maison ? '0 0 0 2px var(--o-ok)' : '0 0 0 2px var(--o-bd1)' }}>{!img && initialesPersonne(nom)}</span>
          <span style={{ fontSize: 17, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nom}</span>
        </span>
      </TitreFeuille>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div data-presence="" style={BLOC}>
          <div style={{ fontSize: 15, fontWeight: 800, color: maison ? 'var(--o-ok)' : 'var(--o-text1)' }}>{motPresence(st)}</div>
          {depuis && <div style={{ fontSize: 12.5, color: 'var(--o-text2)', marginTop: 2 }}>{depuis}</div>}
          {pile != null && (
            <div data-pile="" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 10, fontSize: 13 }}>
              <span style={{ color: 'var(--o-text2)' }}>{tr('Batterie')}</span>
              <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{pile + ' %'}</span>
            </div>
          )}
        </div>
        {complete && estMonCompte(st, hass) && <RappelsDeMoi hass={hass} />}
        {complete && <CarteEnfantDePersonne haid={id} />}
        {onEntite && <button type="button" onClick={() => onEntite(id)} style={{ ...BLOC, border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 13.5, fontWeight: 700, color: 'inherit', textAlign: 'left' }}>{tr('Toutes les informations')}</button>}
      </div>
    </BottomSheet>
  );
}
