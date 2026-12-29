/* ── Le formulaire d'un rappel : le panneau qu'ouvre le « + » de la carte ──
 *
 * Sorti de `rappelsrail.jsx` (lot 11 du 31/10, ADR 0315) : il ne s'affiche que
 * sur un geste, et se charge donc à ce moment-là (ADR 0145). Le démarrage
 * n'avait plus la place de porter la carte des courses à côté de lui.
 */
import { useState } from 'react';
import { tr } from './i18n.js';
import { ListeChoix, DESSIN_CROIX, CROIX, useSaisie } from './ui.jsx';
import { peutCreer, peutCocher, peutDater } from './todos.js';
import { FREQUENCES, cleFrequence, depuisCle, libelleFrequence, idees, creerRecurrente } from './recurrentes.js';

/**
 * Le panneau qu'ouvre le « + » de la maquette. Même air que celui d'un
 * événement (`formevenement.jsx`) : la ressemblance n'est pas décorative,
 * c'est le même geste.
 *
 * L'HEURE EST FACULTATIVE. Une tâche datée sans heure n'est en retard que le
 * lendemain ; avec une heure, à la minute près. Home Assistant refuse
 * `due_date` et `due_datetime` ensemble : on envoie l'un OU l'autre.
 */
export default function NouveauRappel({ hass = null, listes = [], onAjouter = null, onChange = null, onClose = null }) {
  const [titre, setTitre] = useState('');
  const [liste, setListe] = useState(() => (listes[0] ? listes[0].id : ''));
  const [jour, setJour] = useState(() => {
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  });
  const [heure, setHeure] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // Une tâche qui revient (ADR 0401, M15) : « non » ou une fréquence (`1:mois`).
  const [repete, setRepete] = useState('non');
  const quitter = useSaisie([titre, liste, jour, heure, repete]);
  // Elle ne se propose que si la liste sait créer, modifier ET dater : sans l'un des trois, la tâche ne reviendrait pas.
  const etatListe = ((hass && hass.states) || {})[liste];
  const peutRepeter = !!(hass && hass.callWS && etatListe && peutCreer(etatListe) && peutCocher(etatListe) && peutDater(etatListe));
  const frequence = peutRepeter && repete !== 'non' ? depuisCle(repete) : null;

  const champ = {
    appearance: 'none', WebkitAppearance: 'none', background: 'var(--o-s2)', color: 'var(--o-text)',
    border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 12, padding: '10px 12px', fontSize: 13, font: 'inherit',
    boxSizing: 'border-box', minHeight: 44, width: '100%',
  };
  // La légende d'un champ, en casse de phrase au premier cran (audit du 10/12, H1 et H3) : capitales espacées de 10 px.
  const legende = { fontSize: 12, fontWeight: 700, color: 'var(--o-text1)', opacity: .78, marginBottom: 5 };

  const valider = () => {
    if (!titre.trim()) { setErreur(tr('Il faut un titre.')); return; }
    if (!liste) { setErreur(tr('Il faut une liste.')); return; }
    setErreur('');
    setEnvoi(true);
    /* Avec une heure, on envoie une DATE COMPLÈTE ; sans, le jour seul. */
    if (frequence) {
      creerRecurrente(hass, { liste, titre: titre.trim(), frequence, jour }).then((ok) => {
        setEnvoi(false);
        if (!ok) { setErreur(tr('Home Assistant a refusé.')); return; }
        if (onChange) onChange();
        if (onClose) onClose();
      });
      return;
    }
    const quand = heure ? new Date(jour + 'T' + heure + ':00') : jour;
    Promise.resolve(onAjouter && onAjouter(liste, titre.trim(), quand)).then((ok) => {
      setEnvoi(false);
      if (ok === false) { setErreur(tr('Home Assistant a refusé.')); return; }
      if (onClose) onClose();
    });
  };

  return (
    <div style={{ marginBottom: 12, padding: 13, borderRadius: 16, background: 'var(--o-s1)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{tr('Nouveau rappel')}</span>
        {/* Le dessin de la croix commune (lot 5c, ADR 0374) ; le fond d'un cran plus clair, pour se lire SUR ce panneau. */}
        <button onClick={() => quitter(onClose)} aria-label={tr('Fermer')} className="o-doigt" style={{ ...DESSIN_CROIX, background: 'var(--o-s2)' }}>{CROIX}</button>
      </div>

      <div>
        <div style={legende}>{tr('Titre')}</div>
        {/* `autoFocus` délibéré : ce panneau s'ouvre sur un clic, pour saisir un
          * titre. La règle vise les champs focalisés au CHARGEMENT d'une page. */}
        <input value={titre} autoFocus onChange={e => setTitre(e.target.value)}
          aria-label={tr('Titre du rappel')} placeholder={tr('Arroser les plantes, rappeler le garage…')} style={champ} />
        {/* Des idées à reprendre : un appui remplit le titre et la fréquence, rien ne se crée tant qu'on n'a pas validé. */}
        {peutRepeter && (
          <div style={{ marginTop: 8 }}>
            <div style={{ ...legende, marginBottom: 6 }}>{tr('Idées à reprendre')}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {idees().map(i => (
                <button key={i.titre} type="button" onClick={() => { setTitre(i.titre); setRepete(cleFrequence(i)); }}
                  style={{ minHeight: 36, padding: '0 12px', borderRadius: 999, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'transparent', color: 'var(--o-text1)', font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {i.titre}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {listes.length > 1 && (
        <div>
          <div style={legende}>{tr('Liste')}</div>
          <ListeChoix value={liste} onChange={setListe} label={tr('Liste')}
            options={listes.map(l => ({ id: l.id, label: l.nom }))} style={champ} />
        </div>
      )}

      {/* Le jour garde son année entière (« 11/12/2026 ») : 150 px au moins, l'heure passe dessous quand la place manque. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
        <div style={{ flex: '1 1 150px', minWidth: 0 }}>
          <div style={legende}>{tr('Jour')}</div>
          <input type="date" value={jour} onChange={e => setJour(e.target.value)} aria-label={tr('Jour')} style={champ} />
        </div>
        {!frequence && (
          <div style={{ flex: '1 1 110px', minWidth: 0 }}>
            <div style={legende}>{tr('Heure (facultative)')}</div>
            <input type="time" value={heure} onChange={e => setHeure(e.target.value)} aria-label={tr('Heure (facultative)')} style={champ} />
          </div>
        )}
      </div>

      {peutRepeter && (
        <div>
          <div style={legende}>{tr('Se répète')}</div>
          <ListeChoix value={repete} onChange={setRepete} label={tr('Se répète')} style={champ}
            options={[{ id: 'non', label: tr('Jamais') }].concat(FREQUENCES.map(f => ({ id: cleFrequence(f), label: libelleFrequence(f) })))} />
        </div>
      )}

      {erreur && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}

      {/* Le blanc sur `--o-accent-fond`, fait pour le porter (audit du 12/11, lot 4, E25) : sur l'accent clair, 2,5 pour 1. */}
      <button onClick={valider} disabled={envoi}
        style={{ minHeight: 44, borderRadius: 12, border: 'none', background: 'var(--o-accent-fond)', color: '#fff', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: envoi ? 'default' : 'pointer', opacity: envoi ? .6 : 1 }}>
        {tr('Ajouter le rappel')}
      </button>
    </div>
  );
}
