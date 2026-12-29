/* ── Un article de liste : le corriger, le supprimer (ADR 0401) ─────────────
 *
 * Les rappels et les courses se cochaient, rien de plus : une faute dans un nom,
 * une quantité à changer ou un article en trop obligeaient à ouvrir
 * l'application de la liste. Un appui sur le texte d'une ligne ouvre ce panneau,
 * de la même famille que celui d'un nouveau rappel.
 *
 * CHAQUE CHAMP SUIT LA LISTE. Le nom et la date se modifient si la liste le
 * permet (`supported_features`, `todos.js`) ; les détails — une quantité, une
 * note —, seulement si elle les garde ; la date et l'heure selon ses deux bits.
 * « Supprimer » n'existe que si la liste sait supprimer, et se confirme : un
 * article effacé ne revient pas.
 *
 * Chargé à la demande, avec la carte des courses. Les commandes sont celles de
 * Home Assistant : `todo.update_item` (ne part que ce qui a changé),
 * `todo.remove_item`, `todo.remove_completed_items`. */
import { useState, useEffect } from 'react';
import { tr } from './i18n.js';
import { Fi, DESSIN_CROIX, CROIX, useSaisie } from './ui.jsx';
import { peutCocher, peutSupprimer, peutDater, peutHeurer, peutDecrire } from './todos.js';
import { libelleFrequence, retirerFrequence } from './recurrentes.js';

const p2 = (n) => String(n).padStart(2, '0');
const jourIso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());

/**
 * Ce que `todo.update_item` doit recevoir pour passer de la tâche `t` aux
 * valeurs `v` (`{ titre, description, jour, heure }`) — seulement ce qui change,
 * seulement ce que la liste accepte. `null` quand il n'y a rien à envoyer.
 *
 * Une date se retire en la donnant à `null`, sous la clé qu'elle avait. Home
 * Assistant refuse une clé que la liste ne déclare pas, même vide : on n'en
 * envoie donc aucune qu'elle ne sache écrire.
 */
export function donneesMiseAJour(t, etat, v) {
  const d = { entity_id: t.listeId, item: t.uid || t.titre };
  let change = false;
  if (peutCocher(etat)) {
    const titre = (v.titre || '').trim();
    if (titre && titre !== t.titre) { d.rename = titre; change = true; }
    if (peutDecrire(etat)) {
      const note = (v.description || '').trim();
      if (note !== t.description) { d.description = note || null; change = true; }
    }
    if (peutDater(etat) || peutHeurer(etat)) {
      const avant = t.echeance ? jourIso(t.echeance) + (t.avecHeure ? ' ' + p2(t.echeance.getHours()) + ':' + p2(t.echeance.getMinutes()) : '') : '';
      const jour = v.jour || '';
      const heure = jour && v.heure && peutHeurer(etat) ? v.heure : '';
      const apres = jour + (heure ? ' ' + heure : '');
      if (apres !== avant) {
        const avecHeure = jour ? (heure || !peutDater(etat)) : (t.avecHeure && peutHeurer(etat)) || !peutDater(etat);
        const cle = avecHeure ? 'due_datetime' : 'due_date';
        d[cle] = !jour ? null : avecHeure ? jour + ' ' + (heure || '00:00') + ':00' : jour;
        change = true;
      }
    }
  }
  return change ? d : null;
}

/** Ce qui s'envoie à Home Assistant : chaque geste rend une promesse `true` / `false`, qui ne rejette jamais. */
const appeler = (hass, service, data) => (hass && hass.callService
  ? hass.callService('todo', service, data).then(() => true, () => false) : Promise.resolve(false));
const modifierArticle = (hass, data) => appeler(hass, 'update_item', data);
export const supprimerArticle = (hass, t) => appeler(hass, 'remove_item', { entity_id: t.listeId, item: t.uid || t.titre });
export const viderTermines = (hass, listeId) => appeler(hass, 'remove_completed_items', { entity_id: listeId });
/** Remet à faire un article terminé. */
export const rouvrirArticle = (hass, t) => appeler(hass, 'update_item', { entity_id: t.listeId, item: t.uid || t.titre, status: 'needs_action' });

export default function ArticleTodo({ hass = null, t, onClose = null, onChange = null }) {
  const etat = ((hass && hass.states) || {})[t.listeId];
  const modifiable = peutCocher(etat);
  const supprimable = peutSupprimer(etat);
  const [titre, setTitre] = useState(t.titre);
  const [description, setDescription] = useState(t.description || '');
  const [jour, setJour] = useState(t.echeance ? jourIso(t.echeance) : '');
  const [heure, setHeure] = useState(t.echeance && t.avecHeure ? p2(t.echeance.getHours()) + ':' + p2(t.echeance.getMinutes()) : '');
  const quitter = useSaisie([titre, description, jour, heure]);
  const [arme, setArme] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  /* Armé, « Supprimer » se désarme seul au bout de 4 s sans second appui — le geste de la fiche d'un rendez-vous. */
  useEffect(() => { if (!arme || envoi) return undefined; const id = setTimeout(() => setArme(false), 4000); return () => clearTimeout(id); }, [arme, envoi]);

  const champ = {
    appearance: 'none', WebkitAppearance: 'none', background: 'var(--o-s2)', color: 'var(--o-text)',
    border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 12, padding: '10px 12px', fontSize: 13, font: 'inherit',
    boxSizing: 'border-box', minHeight: 44, width: '100%',
  };
  const legende = { fontSize: 12, fontWeight: 700, color: 'var(--o-text1)', opacity: .78, marginBottom: 5 };
  const fait = (ok) => {
    setEnvoi(false);
    if (!ok) { setArme(false); setErreur(tr('Home Assistant a refusé.')); return; }
    if (onChange) onChange();
    if (onClose) onClose();
  };
  const enregistrer = () => {
    if (!titre.trim()) { setErreur(tr('Il faut un titre.')); return; }
    const d = donneesMiseAJour(t, etat, { titre, description, jour, heure });
    if (!d) { if (onClose) onClose(); return; }
    setErreur(''); setEnvoi(true);
    modifierArticle(hass, d).then(fait);
  };
  const cesserDeRepeter = () => {
    if (envoi) return;
    setErreur(''); setEnvoi(true);
    retirerFrequence(hass, t).then(fait);
  };
  const supprimer = () => {
    if (envoi) return;
    if (!arme) { setArme(true); return; }
    setErreur(''); setEnvoi(true);
    supprimerArticle(hass, t).then(fait);
  };

  return (
    <div style={{ marginBottom: 12, padding: 13, borderRadius: 16, background: 'var(--o-s1)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tr('Modifier')} · {t.titre}</span>
        <button type="button" onClick={() => quitter(onClose)} aria-label={tr('Fermer')} className="o-doigt" style={{ ...DESSIN_CROIX, background: 'var(--o-s2)' }}>{CROIX}</button>
      </div>

      {modifiable && (
        <div>
          <div style={legende}>{tr('Titre')}</div>
          <input value={titre} onChange={e => setTitre(e.target.value)} aria-label={tr('Titre')} style={champ} />
        </div>
      )}
      {modifiable && peutDecrire(etat) && (
        <div>
          <div style={legende}>{tr('Détails')}</div>
          <input value={description} onChange={e => setDescription(e.target.value)} aria-label={tr('Détails')} style={champ} />
        </div>
      )}
      {modifiable && (peutDater(etat) || peutHeurer(etat)) && (
        <div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={legende}>{tr('Jour')}</div>
              <input type="date" value={jour} onChange={e => setJour(e.target.value)} aria-label={tr('Jour')} style={champ} />
            </div>
            {peutHeurer(etat) && (
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={legende}>{tr('Heure (facultative)')}</div>
                <input type="time" value={heure} onChange={e => setHeure(e.target.value)} aria-label={tr('Heure (facultative)')} style={champ} />
              </div>
            )}
          </div>
          {jour && (
            <button type="button" onClick={() => { setJour(''); setHeure(''); }}
              style={{ marginTop: 8, minHeight: 36, padding: '0 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'transparent', color: 'var(--o-text1)', font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              {tr('Sans date')}
            </button>
          )}
        </div>
      )}

      {/* Une tâche qui revient : sa fréquence, et le moyen de l'arrêter sans toucher à la tâche (ADR 0401, M15). */}
      {modifiable && t.repete && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: 'var(--o-text2)' }}>{libelleFrequence(t.repete)}</span>
          <button type="button" onClick={cesserDeRepeter} aria-disabled={envoi || undefined}
            style={{ minHeight: 36, padding: '0 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'transparent', color: 'var(--o-text1)', font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            {tr('Ne plus répéter')}
          </button>
        </div>
      )}

      {erreur && <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}

      <div style={{ display: 'flex', gap: 8 }}>
        {supprimable && (
          <button type="button" onClick={supprimer} aria-disabled={envoi || undefined}
            style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 13, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: envoi ? .6 : 1,
              background: arme ? 'var(--o-bad)' : 'rgba(var(--o-bad-rgb),.12)', color: arme ? '#fff' : 'var(--o-bad)' }}>
            <Fi i="trash" size={13} />{arme ? tr('{action} ?', { action: tr('Supprimer') }) : tr('Supprimer')}
          </button>
        )}
        {modifiable && (
          <button type="button" onClick={enregistrer} disabled={envoi}
            style={{ flex: 1, minHeight: 44, borderRadius: 12, border: 'none', background: 'var(--o-accent-fond)', color: '#fff', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: envoi ? 'default' : 'pointer', opacity: envoi ? .6 : 1 }}>
            {tr('Enregistrer')}
          </button>
        )}
      </div>
    </div>
  );
}
