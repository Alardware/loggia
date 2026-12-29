/* ── Le formulaire d'un événement : il crée, et il modifie ─────────────────
 *
 * Il vivait au milieu d'`App.jsx`, utilisable par la seule feuille qui le
 * contenait. L'agenda du rail en a eu besoin le 02/10 pour son bouton
 * « + Événement » : plutôt qu'un second formulaire — et donc une seconde
 * validation, c'est-à-dire un endroit où une divergence ne se verrait pas —,
 * il sort ici et les deux feuilles l'appellent.
 */
import { useState } from 'react';
import { tr } from './i18n.js';
import { Fi, ListeChoix, DESSIN_CROIX, CROIX, useSaisie } from './ui.jsx';
import {
  champsDepuisEvenement, datesEvenement, finApresDebut, runPlan, actionCtx,
  planAction as actionsPlan,
} from './actions.js';
import { corpsEvenementWs, regleRepetition, lireRepetition, finRepetitionValide } from './evenementws.js';

/* Les répétitions que le formulaire sait écrire, dans l'ordre. `perso` n'y est
 * qu'à la modification d'une règle qu'il ne sait pas montrer : il la garde. */
const repetitions = () => [
  { id: 'aucune', label: tr('Ne se répète pas') }, { id: 'quotidien', label: tr('Chaque jour') },
  { id: 'hebdo', label: tr('Chaque semaine') }, { id: 'mensuel', label: tr('Chaque mois') }, { id: 'annuel', label: tr('Chaque année') },
];

export function NouvelEvenement({ hass, cals, jour, evenement = null, onFait, onClose }) {
  /* Le meme formulaire cree et modifie. Les champs sont les memes, les regles
   * de date aussi ; seuls le titre du panneau, le libelle du bouton et la
   * commande envoyee changent. En faire deux composants aurait duplique la
   * validation, c'est-a-dire l'endroit ou une divergence ne se verrait pas. */
  const edition = !!(evenement && evenement.uid);
  const depart = edition ? champsDepuisEvenement(evenement) : null;
  const dd = (n) => String(n).padStart(2, '0');
  const isoJour = (d) => d.getFullYear() + '-' + dd(d.getMonth() + 1) + '-' + dd(d.getDate());
  /* L'heure proposée est la prochaine demie, pas l'heure courante : personne ne
   * crée un rendez-vous qui commence à 14h37. */
  const prochaineDemie = () => {
    const d = new Date();
    d.setMinutes(d.getMinutes() >= 30 ? 60 : 30, 0, 0);
    return dd(d.getHours()) + ':' + dd(d.getMinutes());
  };
  const [cal, setCal] = useState(edition ? evenement._cal : cals[0]);
  const [titre, setTitre] = useState(edition ? (evenement.summary || '') : '');
  const [journee, setJournee] = useState(edition ? depart.journee : false);
  const [dDebut, setDDebut] = useState(() => (edition ? depart.dDebut : isoJour(jour)));
  const [dFin, setDFin] = useState(() => (edition ? depart.dFin : isoJour(jour)));
  const [hDebut, setHDebut] = useState(() => (edition ? (depart.hDebut || prochaineDemie()) : prochaineDemie()));
  const [hFin, setHFin] = useState(() => {
    if (edition && depart.hFin) return depart.hFin;
    const [h, m] = prochaineDemie().split(':');
    return dd((Number(h) + 1) % 24) + ':' + m;
  });
  /* Lieu et note : lus tels que l'agenda les porte, et renvoyés à la modification — Home Assistant remplace l'événement en
   * entier, ce qu'on n'envoie pas s'efface. */
  const [lieu, setLieu] = useState(edition ? (evenement.location || '') : '');
  const [note, setNote] = useState(edition ? (evenement.description || '') : '');
  /* La répétition. Un rendez-vous d'une série se modifie « cette fois » seulement, ou « celle-ci et les suivantes » : seule la
   * seconde porte la règle. Un rendez-vous qui se répète sans identifiant d'occurrence garde sa règle sur place. */
  const serie = edition && !!evenement.recurrence_id;
  const regle0 = edition ? lireRepetition(evenement.rrule) : null;
  const rep0 = regle0 ? (regle0.perso ? 'perso' : regle0.freq) : 'aucune';
  const [portee, setPortee] = useState('cette');
  const [rep, setRep] = useState(rep0);
  const [jusquau, setJusquau] = useState(regle0 && regle0.jusquau ? regle0.jusquau : '');
  const repAffichee = edition ? (!!regle0 && (!serie || portee === 'suivantes')) : true;
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const quitter = useSaisie([cal, titre, journee, dDebut, dFin, hDebut, hFin, lieu, note, portee, rep, jusquau]);

  const nomCal = (id) => ((((hass && hass.states) || {})[id] || {}).attributes || {}).friendly_name || id.replace('calendar.', '');

  const envoyer = async () => {
    const t = titre.trim();
    if (!t) { setErreur(tr('Il faut un titre.')); return; }
    /* Une fin avant le début est le seul cas que Home Assistant accepte sans
     * broncher tout en ne créant rien de visible. On le refuse ici, où l'on
     * peut encore le dire. */
    if (!finApresDebut(journee, dDebut, hDebut, dFin, hFin)) {
      setErreur(tr('La fin doit venir après le début.'));
      return;
    }
    if (repAffichee && rep !== 'aucune' && rep !== 'perso' && !finRepetitionValide(dDebut, jusquau)) {
      setErreur(tr('La répétition ne peut pas finir avant le premier jour.'));
      return;
    }
    setErreur(null); setEnvoi(true);
    /* `planAction` + `runPlan` plutôt que `commander` : celui-ci ne rend pas de
     * promesse — il signale ses échecs au toast global et rend la valeur
     * envoyée. Un formulaire, lui, doit savoir QUAND c'est fait, pour se fermer
     * et rafraîchir la liste, et POURQUOI ça ne l'est pas, pour le dire sur
     * place plutôt que dans un bandeau qui passe. */
    /* La règle : celle qu'on n'a pas touchée part telle quelle (une règle
     * personnalisée ne se défait pas) ; sinon on l'écrit depuis le choix. */
    const intacte = edition && rep === rep0 && jusquau === ((regle0 && regle0.jusquau) || '');
    const rrule = !repAffichee || rep === 'aucune' ? null
      : (rep === 'perso' || intacte) ? evenement.rrule : regleRepetition(journee, rep, jusquau);
    const champs = { titre: t, journee, dDebut, hDebut, dFin, hFin, lieu: lieu.trim(), note: note.trim(), rrule };
    /* Modifier et créer qui se répète passent par les commandes WebSocket, dont l'objet `event` a les clés iCalendar
     * (`dtstart`, `dtend`…), pas celles du service. `calendar/event/update` recevait celles du service et Home Assistant le
     * refusait : un rendez-vous ne se modifiait pas (ADR 0401). `recurrence_id`, quand il existe, dit QUELLE occurrence d'une
     * série on touche ; `recurrence_range` étend le geste aux suivantes. */
    const p = edition
      ? actionsPlan(evenement._cal, 'modifier_evenement', evenement.uid, actionCtx(hass),
        Object.assign({ event: corpsEvenementWs({ ...champs, toujours: true }) },
          evenement.recurrence_id ? { recurrence_id: evenement.recurrence_id } : null,
          serie && portee === 'suivantes' ? { recurrence_range: 'THISANDFUTURE' } : null))
      : actionsPlan(cal, 'creer_evenement', t, actionCtx(hass),
        { ...datesEvenement(journee, dDebut, hDebut, dFin, hFin), location: champs.lieu, description: champs.note });
    if (!p.ok) { setEnvoi(false); setErreur(p.reason || tr('Home Assistant a refusé.')); return; }
    /* Une création qui se répète : la commande WebSocket `calendar/event/create` (le service ne connaît pas `rrule`). Le même
     * plan a déjà dit si l'agenda accepte la création ; la commande part ensuite d'ici, sans passer par le démarrage. */
    const r = rrule && !edition
      ? await hass.callWS({ type: 'calendar/event/create', entity_id: cal, event: corpsEvenementWs(champs) }).then(() => ({ ok: true }), (e) => ({ ok: false, reason: e && e.message }))
      : await runPlan(hass, p);
    setEnvoi(false);
    if (!r || !r.ok) { setErreur((r && r.reason) ? String(r.reason) : tr('Home Assistant a refusé.')); return; }
    onFait();
  };

  const champ = {
    padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)', color: 'var(--o-text)',
    border: 'var(--o-bw,1px) solid var(--o-bd2)', fontSize: 13, fontWeight: 500,
    boxSizing: 'border-box', minHeight: 44, width: '100%',
  };
  // La légende d'un champ, en casse de phrase au premier cran (audit du 10/12, H1 et H3) : capitales espacées de 10 px.
  const legende = { fontSize: 12, fontWeight: 700, color: 'var(--o-text1)', opacity: .78, marginBottom: 5 };

  return (
    <div style={{ marginBottom: 14, padding: 13, borderRadius: 16, background: 'var(--o-s1)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{edition ? tr('Modifier l’événement') : tr('Nouvel événement')}</span>
        {/* Le dessin de la croix commune (lot 5c, ADR 0374) ; le fond d'un cran plus clair, pour se lire SUR ce panneau. */}
        <button onClick={() => quitter(onClose)} aria-label={tr('Fermer')} className="o-doigt" style={{ ...DESSIN_CROIX, background: 'var(--o-s2)' }}>{CROIX}</button>
      </div>

      <div>
        <div style={legende}>{tr('Titre')}</div>
        {/* `autoFocus` délibéré : ce panneau s'ouvre sur un clic, pour saisir un
          * titre. La règle vise les champs focalisés au CHARGEMENT d'une page. */}
        <input value={titre} autoFocus onChange={e => setTitre(e.target.value)}
          aria-label={tr('Titre de l’événement')} placeholder={tr('Dentiste, dîner, anniversaire…')} style={champ} />
      </div>

      {!edition && cals.length > 1 && (
        <div>
          <div style={legende}>{tr('Agenda')}</div>
          <ListeChoix value={cal} onChange={setCal} label={tr('Agenda')} options={cals.map(k => ({ id: k, label: nomCal(k) }))} style={champ} />
        </div>
      )}

      <button onClick={() => setJournee(v => !v)} aria-pressed={journee}
        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', minHeight: 44, borderRadius: 12, cursor: 'pointer',
          border: 'var(--o-bw,1px) solid var(--o-bd2)', background: journee ? 'rgba(var(--o-accent-rgb),.12)' : 'transparent', color: 'var(--o-text1)', textAlign: 'left' }}>
        <span style={{ width: 20, height: 20, borderRadius: 6, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: journee ? 'var(--o-accent-fond)' : 'transparent', border: journee ? 'none' : 'var(--o-bw,1px) solid var(--o-bd2)' }}>
          {journee && <Fi i="check" size={11} color="#fff" />}
        </span>
        <span style={{ fontSize: 13, fontWeight: 700 }}>{tr('Journée entière')}</span>
      </button>

      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={legende}>{tr('Début')}</div>
          <input type="date" value={dDebut} onChange={e => setDDebut(e.target.value)} aria-label={tr('Date de début')} style={champ} />
          {!journee && <input type="time" value={hDebut} onChange={e => setHDebut(e.target.value)} aria-label={tr('Heure de début')} style={{ ...champ, marginTop: 7 }} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={legende}>{tr('Fin')}</div>
          <input type="date" value={dFin} onChange={e => setDFin(e.target.value)} aria-label={tr('Date de fin')} style={champ} />
          {!journee && <input type="time" value={hFin} onChange={e => setHFin(e.target.value)} aria-label={tr('Heure de fin')} style={{ ...champ, marginTop: 7 }} />}
        </div>
      </div>

      {serie && (
        <div role="group" aria-label={tr('Ce rendez-vous se répète. Que modifier ?')}>
          <div style={legende}>{tr('Ce rendez-vous se répète. Que modifier ?')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[['cette', tr('Cette fois')], ['suivantes', tr('Celle-ci et les suivantes')]].map(([id, nom]) => (
              <button key={id} type="button" onClick={() => setPortee(id)} aria-pressed={portee === id}
                style={{ padding: '8px 14px', minHeight: 44, borderRadius: 999, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
                  border: portee === id ? 'none' : 'var(--o-bw,1px) solid var(--o-bd2)',
                  background: portee === id ? 'var(--o-accent-fond)' : 'transparent', color: portee === id ? '#fff' : 'var(--o-text1)' }}>{nom}</button>
            ))}
          </div>
        </div>
      )}

      {repAffichee && (
        <div>
          <div style={legende}>{tr('Répétition')}</div>
          <ListeChoix value={rep} onChange={setRep} label={tr('Répétition')} style={champ}
            options={repetitions().filter(o => !edition || o.id !== 'aucune')
              .concat(rep0 === 'perso' ? [{ id: 'perso', label: tr('Personnalisée') }] : [])} />
          {rep !== 'aucune' && rep !== 'perso' && (
            <>
              <div style={{ ...legende, marginTop: 9 }}>{tr('Jusqu’au (facultatif)')}</div>
              <input type="date" value={jusquau} onChange={e => setJusquau(e.target.value)} aria-label={tr('Fin de la répétition')} style={champ} />
            </>
          )}
        </div>
      )}

      <div>
        <div style={legende}>{tr('Lieu')}</div>
        <input value={lieu} maxLength={200} onChange={e => setLieu(e.target.value)} aria-label={tr('Lieu de l’événement')} style={champ} />
      </div>
      <div>
        <div style={legende}>{tr('Note')}</div>
        <textarea value={note} maxLength={2000} rows={3} onChange={e => setNote(e.target.value)} aria-label={tr('Note de l’événement')}
          style={{ ...champ, minHeight: 78, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.4 }} />
      </div>

      {erreur && <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}

      <button onClick={envoyer} disabled={envoi}
        style={{ padding: '12px 16px', minHeight: 44, borderRadius: 14, border: 'none', cursor: envoi ? 'default' : 'pointer',
          background: 'var(--o-accent-fond)', color: '#fff', fontSize: 13, fontWeight: 700, opacity: envoi ? .6 : 1 }}>
        {envoi ? tr('Envoi…') : edition ? tr('Enregistrer') : tr('Créer l’événement')}
      </button>
    </div>
  );
}
