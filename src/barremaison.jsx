/* ── La barre « Maison » d'Objets › Chauffage (chantier Chauffage, plan 2, tâche 11) ──
 *
 * Le mode de la maison pour le planning de chauffe (spec § 9.1, choix 14) :
 * Planning · Absence · Vacances · Été, sous le titre du filtre Chauffage
 * d'Objets, au-dessus de ses cartes. Elle suit la norme des barres de tête de
 * vue, celle des Scènes (ADR 0051 : `.o-bar`, un groupe `.o-qb` et son
 * libellé `.o-qb-lbl` ; 10 px de marge, un groupe de 37 px, 59 px en tout).
 *
 * Son propre module, chargé à la demande (`lazyRecharge`, App.jsx) : ni
 * l'Accueil ni une carte ne l'affichent, et le démarrage n'a plus de place
 * (tests/lot14_chargement.test.mjs, tests/poids.test.mjs). Un module à part
 * se rend aussi en test (tests/barremaison.test.mjs).
 *
 *  - Le mode choisi en bleu plein (`--o-accent-fond`, texte blanc), les
 *    autres au gris doux, comme les puces des Scènes : aucune teinte de mode.
 *  - Planning, Absence et Été partent aussitôt (`loggia/chauffage/maison`,
 *    `fin: null`), montrés d'avance (`useOptimiste`) ; un refus retire
 *    l'avance et se dit sous la barre (`raisonEchec`, `role="alert"`).
 *  - Vacances ouvre une petite feuille : « Jusqu’au » — un champ date natif,
 *    facultatif, comme le formulaire d'un événement (formevenement.jsx ; seul
 *    le `<select>` natif est interdit) — et « Partir en vacances ». Le JOUR
 *    part seul (« 2026-10-20 ») : le serveur en fait minuit à l'heure de la
 *    MAISON (`_minuit_de_la_maison`, chauffage.py) — réglées depuis
 *    l'étranger, les Vacances ne reculent plus d'un jour à chaque validation
 *    (relecture des tâches 11 et 12). Le jour du retour, la maison repasse au
 *    Planning dès minuit ; le plus tôt qu'on puisse choisir est le lendemain
 *    de la MAISON (`lendemainDe`). Sans date, elle reste en Vacances jusqu'à
 *    ce qu'on la remette au Planning. Choisies, les Vacances disent leur fin,
 *    comme « En ce moment » : « Vacances jusqu’au 20 oct. » (`regimeMaison`,
 *    chauffageecran.js).
 *  - Les refus de la date — et ceux de la configuration, que reçoit la fiche
 *    d'un chauffage — ne sont pas dans le démarrage : la barre les enregistre
 *    en se chargeant (refuschauffage.js).
 *  - Les droits (D8, spec § 8.3) : Planning, Absence et Vacances pour tous ;
 *    l'Été aux administrateurs, pour y entrer comme pour en sortir — le
 *    serveur refuse le reste (`not_admin`). Un compte ordinaire voit l'Été
 *    grisé : la seule exception voulue par la spec à « ce qu'il ne peut pas
 *    enregistrer se masque » (ADR 0144). La maison en Été, toute la barre
 *    se ferme pour lui, et une phrase dit pourquoi.
 *  - La maison hors Planning sans aucun planning allumé : la phrase
 *    d'« En ce moment » sous la barre (« Absence — aucun planning allumé ») ;
 *    le serveur compte les plannings avant ses droits (`plannings_allumes`).
 *  - Au téléphone (index.css, `.o-bar-maison`), la barre ne glisse pas : le
 *    libellé s'efface, les puces se partagent la largeur et vont par paires
 *    — sur une rangée si les quatre tiennent, sinon deux et deux, jamais
 *    trois et une. Et elle ne finit pas par un bouton : la règle commune des
 *    `.o-bar` rendrait le dernier collant ; son seul enfant est le groupe.
 */
import { useState, useEffect, useRef, useId } from 'react';
import { tr, trN, locale } from './i18n.js';
import { BottomSheet, cvName, useEtatServeur, Saisie } from './ui.jsx';
import { compteOrdinaire } from './state.js';
import { useOptimiste } from './optimiste.js';
import { raisonEchec, enregistrerRefus } from './refus.js';
import { REFUS_CHAUFFAGE } from './refuschauffage.js';
import { commanderChauffage } from './chauffageetat.js';
import { regimeMaison, motMode } from './chauffageecran.js';
import { petitesCapitales } from './styles.js';
import { annulable } from './annuler.js';

// Les refus du planning de chauffe, que seules la fiche et la barre reçoivent : enregistrés au chargement.
enregistrerRefus(REFUS_CHAUFFAGE);

const TYPE_MAISON = 'loggia/chauffage/maison';

/* Les quatre modes de la maison, dans l'ordre de la barre, par paires. Une
 * fonction : les mots se lisent au rendu, dans la langue du moment. */
const PAIRES = () => [
  [['planning', tr('Planning')], ['absence', tr('Absence')]],
  [['vacances', tr('Vacances')], ['ete', tr('Été')]],
];

/** Le message de `loggia/chauffage/maison` (websocket_api.py) : le mode, et
 * la fin des Vacances — le jour du retour, seul, ou null : jusqu'au retour au
 * Planning. Les autres modes n'ont pas de fin. */
export function messageMaison(mode, fin = null) {
  return { type: TYPE_MAISON, mode, fin: mode === 'vacances' && fin ? fin : null };
}

const deux = (n) => String(n).padStart(2, '0');
/* Une date, écrite comme la valeur d'un champ date (« 2026-10-20 ») : lue en
 * UTC, aucun fuseau ne la déplace. */
const jourUtc = (d) => d.getUTCFullYear() + '-' + deux(d.getUTCMonth() + 1) + '-' + deux(d.getUTCDate());
const JOUR = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * La fin des Vacances telle qu'elle part : le JOUR choisi, seul (la valeur du
 * champ date, « 2026-10-20 »), que le serveur fait minuit à l'heure de la
 * maison. null pour un jour qui ne se lit pas : un 31 février ne glisse pas au
 * 3 mars.
 */
export function finDesVacances(jour) {
  const m = typeof jour === 'string' ? JOUR.exec(jour) : null;
  if (!m || jour.length !== 10) return null;
  return jourUtc(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))) === jour ? jour : null;
}

/**
 * Le lendemain à l'heure de la MAISON : le jour d'après la partie murale de
 * `maintenant` (`etat.maintenant`, « 2026-10-12T23:30:00+02:00 » → le 13) —
 * jamais celui du navigateur, qui peut être déjà le 13 à Athènes. Aujourd'hui,
 * son minuit est passé : le lendemain est le plus tôt qu'on puisse choisir.
 * Sans `maintenant` lisible, celui de l'écran (`t`).
 */
export function lendemainDe(maintenant, t = Date.now()) {
  const m = typeof maintenant === 'string' ? JOUR.exec(maintenant) : null;
  if (m) return jourUtc(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1)));
  const d = new Date(t);
  return jourUtc(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + 1)));
}

/* ── Qui suit les Vacances (24/12, audit des utilisateurs, U19 ; ADR 0418) ──
 *
 * La règle est celle du serveur (`_evaluer_un`, chauffage.py) : le mode de la maison ne part qu'aux chauffages dont le
 * planning est ALLUMÉ — et ni à un appareil injoignable, ni à une climatisation qui refroidit, ni à un poêle que son
 * programme commande (l'Arrêt excepté) ou qui chauffe à puissance fixe. Les autres gardent leur réglage : la feuille le
 * dit AVANT de valider, avec leurs noms. « Suit », pas « baisse » : un planning à l'Arrêt remonte, lui, en Hors-gel. */
// Le mode qu'un appareil prend quand il n'a pas celui qu'on lui demande : `REPLIS`, chauffage_familles.py.
const REPLIS = { confort_1: ['confort'], confort_2: ['confort_1', 'confort'], eco: ['hors_gel'], hors_gel: ['eco'], arret: ['hors_gel', 'eco'] };

/**
 * `{ muet, mode, suivent, inchanges, sansPlanning }` : le mode des Vacances, les noms des chauffages qui le recevront et
 * de ceux qui ne changeront pas (leur raison entre parenthèses quand le planning est allumé), et s'il en est un sans
 * planning. `muet` : la phrase qui remplace le compte quand le moteur n'envoie aucun ordre. null sans chauffage connu.
 */
export function suiviVacances(etat) {
  const tous = (etat && Array.isArray(etat.chauffages) ? etat.chauffages : []).filter(c => c && !(c.avertissements || []).includes('introuvable'));
  if (!tous.length) return null;
  const maison = etat.maison || {};
  const mode = regimeMaison({ ...maison, mode: 'vacances' })[1];
  const muet = etat.demarrage === false ? tr('Le planning de chauffe n’a pas démarré : il ne commande rien. Redémarrez Home Assistant.')
    : etat.simulation ? tr('Observer sans agir : aucun appareil ne changera.') : null;
  const bilan = { muet, mode, suivent: [], inchanges: [], sansPlanning: false };
  for (const c of tous) {
    const avis = c.avertissements || [];
    // Piloté par un autre thermostat de la liste : c'est lui qui compte, une seule fois.
    if (avis.includes('commande_par') && tous.some(x => x.entite === c.commande_par)) continue;
    const nom = c.nom || c.entite || tr('Chauffage');
    const pris = [mode, ...(REPLIS[mode] || [])].find(m => (c.modes || []).includes(m));
    const raison = avis.includes('injoignable') ? tr('appareil injoignable')
      : avis.includes('refroidit') ? tr('il refroidit')
        : avis.includes('programme_appareil') && pris !== 'arret' ? tr('son programme')
          : avis.includes('puissance_fixe') && pris !== 'arret' ? tr('manuel')
            // Déjà en Vacances, changer la date n'efface pas ce qui a été repris à la main ; partir, si.
            : maison.mode === 'vacances' && c.source === 'main' ? tr('reprise en main') : null;
    if (c.planning !== true) { bilan.sansPlanning = true; bilan.inchanges.push(nom); }
    else if (raison) bilan.inchanges.push(nom + ' (' + raison + ')');
    else if (!pris || avis.includes('commande_par')) bilan.inchanges.push(nom);
    else bilan.suivent.push(pris === mode ? nom : nom + ' (' + motMode(pris) + ')');
  }
  return bilan;
}

/** Les phrases du suivi, au-dessus de « Partir en vacances ». */
export function LigneSuivi({ etat }) {
  const s = suiviVacances(etat);
  if (!s) return null;
  if (s.muet) return <div className="o-suivi" style={{ ...PHRASE, marginTop: 0 }}>{s.muet}</div>;
  const noms = (l) => l.join(', ');
  return (
    <div className="o-suivi" style={{ ...PHRASE, marginTop: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ color: 'var(--o-text1)' }}>{s.suivent.length === 0 ? tr('Aucun appareil ne suit les Vacances.')
        : trN(s.suivent.length, '{n} appareil suit les Vacances, en {mode} : {noms}', '{n} appareils suivent les Vacances, en {mode} : {noms}', { mode: motMode(s.mode), noms: noms(s.suivent) })}</div>
      {s.inchanges.length > 0 && <div style={{ color: 'var(--o-text1)' }}>{trN(s.inchanges.length, '{n} appareil ne change pas : {noms}', '{n} appareils ne changent pas : {noms}', { noms: noms(s.inchanges) })}</div>}
      {s.sansPlanning && <div>{tr('Sans planning allumé, un chauffage garde son réglage.')}</div>}
    </div>
  );
}

/* Vivant tant que le composant est monté : une réponse revenue après son
 * départ ne touche plus à son état. */
function useVivant() {
  const vivant = useRef(true);
  useEffect(() => { vivant.current = true; return () => { vivant.current = false; }; }, []);
  return vivant;
}

/* ── La simulation de présence (lot B3, ADR 0404) : une ligne qui dit si elle agit, et le plan du jour ──
 *
 * Le serveur (`habitee.py`) fait tout : il choisit les lampes, tire les créneaux, allume, éteint — dashboard fermé. Cet écran LIT
 * son état (`loggia/habitee/etat`) et ne commande rien. La ligne tient dans la feuille des Vacances (ci-dessous) et en tête des
 * réglages de la simulation (views/habitee.jsx, qui reprend `VueSimulation` d'ici : un seul dessin pour les deux écrans, et aucun
 * morceau de plus à charger au démarrage — le module de la barre est déjà chargé à la demande).
 *
 *  - « Simulation : active, N lampes » quand elle agit ; sinon la raison pour laquelle elle n'agit pas — case décochée, maison
 *    pas en Vacances, quelqu'un est là, mode invité, aucune personne suivie : on ne cherche pas pourquoi rien ne bouge.
 *  - Le plan du jour : chaque lampe, ses heures, et ce qu'il en est (allumée en ce moment, sautée et pourquoi).
 *  - En « Observer sans agir », elle le dit : rien ne s'allume, tout est noté. */
const heureDe = (ts) => new Date(ts * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/** La phrase d'une simulation : son état (`etat.code`, `habitee.py` `_async_conditions`) en une ligne. */
function phraseSimulation(etat) {
  const n = Array.isArray(etat.lampes) ? etat.lampes.length : 0;
  switch (etat.code) {
    case 'active': return n > 0 ? trN(n, 'Simulation : active, {n} lampe', 'Simulation : active, {n} lampes') : tr('Simulation : aucune lampe de vie à allumer');
    case 'pas_en_vacances': return tr('Simulation : prête, elle démarre avec les vacances');
    case 'quelqu_un_est_la': return tr('Simulation : en pause, quelqu’un est là');
    case 'invite': return tr('Simulation : en pause, le mode invité est allumé');
    case 'personne_suivie': return tr('Simulation : inactive, aucune personne suivie');
    default: return tr('Simulation : désactivée');
  }
}

/** Ce qu'il en est d'un créneau, en un mot : allumée en ce moment, ou la raison pour laquelle il n'a pas eu lieu. */
function motDuCreneau(c) {
  if (c.etat === 'en_cours') return tr('Allumée');
  return c.raison ? tr(c.raison) : '';
}

/** La ligne et son plan, pour un état déjà lu (`etat` : la réponse de `loggia/habitee/etat`). Rien tant qu'il n'est pas lu. */
export function VueSimulation({ hass, etat }) {
  if (!etat || typeof etat !== 'object') return null;
  const plan = etat.code === 'active' && etat.plan && Array.isArray(etat.plan.creneaux) ? etat.plan.creneaux : null;
  const creneaux = plan ? [...plan].sort((a, b) => a.debut - b.debut) : [];
  const nom = (haid) => cvName(hass && hass.states ? hass.states[haid] : null, haid);
  return (
    <div className="o-simulation" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
      <div role="status" style={{ fontSize: 12.5, fontWeight: 700, color: etat.code === 'active' ? 'var(--o-accent-soft)' : 'var(--o-text2)' }}>{phraseSimulation(etat)}</div>
      {etat.code === 'active' && etat.simule && (
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-warn2)' }}>{tr('Observer sans agir')}</div>
      )}
      {plan && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('Plan du jour')}</div>
          {creneaux.length === 0 && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('Aucun créneau à venir aujourd’hui')}</div>}
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {creneaux.map((c) => {
              const fini = c.etat === 'fini' || c.etat === 'saute';
              return (
                <li key={c.lampe + c.debut} style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 10, fontSize: 12, fontWeight: 500, color: fini ? 'var(--o-text3)' : 'var(--o-text1)' }}>
                  <span style={{ fontWeight: 700 }}>{nom(c.lampe)}</span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{heureDe(c.debut) + ' – ' + heureDe(c.fin)}</span>
                  {motDuCreneau(c) && <span style={{ color: c.etat === 'en_cours' ? 'var(--o-accent-soft)' : 'var(--o-text3)', fontWeight: 700 }}>{motDuCreneau(c)}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** La ligne d'une feuille : elle lit l'état toute seule, et se tait si le serveur ne le rend pas (un Home Assistant pas encore
 *  redémarré après la mise à jour n'a pas la commande : pas de phrase, plutôt qu'une erreur au milieu des Vacances). */
function LigneSimulation({ hass }) {
  const { etat } = useEtatServeur(hass, 'loggia/habitee/etat', 15000, tr('Réglages indisponibles.'));
  return <VueSimulation hass={hass} etat={etat} />;
}

// La barre et son groupe, au dessin de ceux des Scènes (scenes.jsx, `QuickBox`).
const BARRE = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 'var(--o-radius,18px)', background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)' };
const GROUPE = { display: 'flex', alignItems: 'center', gap: 10, padding: '5px 8px 5px 11px', borderRadius: 10, background: 'var(--o-s2)' };
const LIBELLE = { fontSize: 12, fontWeight: 700, color: 'var(--o-text2)', whiteSpace: 'nowrap' };
const RANGEE = { display: 'flex', gap: 4 };
/* Une puce : 27 px de haut, celle du menu des Scènes — le groupe en fait 37,
 * la barre 59. Choisie, le bleu plein et le texte blanc (la règle des puces) ;
 * inerte, à .4 — la choisie reste pleine : elle dit le mode de la maison. */
const PUCE = (on, inerte) => ({ boxSizing: 'border-box', minHeight: 27, padding: '5px 10px', borderRadius: 10, border: 'none', cursor: inerte ? 'default' : 'pointer',
  fontFamily: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', background: on ? 'var(--o-accent-fond)' : 'transparent', color: on ? '#fff' : 'var(--o-text2)',
  opacity: inerte && !on ? 0.4 : 1 });
const PHRASE = { fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', lineHeight: 1.45, marginTop: 8 };
const ALERTE = { fontSize: 12, fontWeight: 700, color: 'var(--o-bad)', lineHeight: 1.45, marginTop: 8 };
// Le champ de la date, celui du formulaire d'un événement (formevenement.jsx).
const CHAMP = { padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)', color: 'var(--o-text)', border: 'var(--o-bw,1px) solid var(--o-bd2)', fontSize: 13,
  fontWeight: 500, fontFamily: 'inherit', boxSizing: 'border-box', minHeight: 44, width: '100%' };
const BOUTON = (envoi) => ({ width: '100%', padding: '12px 16px', minHeight: 44, borderRadius: 14, border: 'none', cursor: envoi ? 'default' : 'pointer', fontFamily: 'inherit',
  background: 'var(--o-accent-fond)', color: '#fff', fontSize: 13, fontWeight: 700, opacity: envoi ? 0.6 : 1 });

/**
 * La feuille des Vacances : « Jusqu’au » (facultatif) et « Partir en
 * vacances ». La date déjà posée revient dans le champ, lue dans la partie
 * murale de sa fin — le jour de la maison ; le lendemain de la maison est le
 * plus tôt qu'on puisse choisir (`maintenant` : `etat.maintenant`). Partie, la
 * demande ferme la feuille ; refusée, la feuille reste ouverte et dit pourquoi
 * — la date se corrige sur place.
 */
function FeuilleVacances({ hass, etat, maison, maintenant, onPartir, fermer }) {
  const idJour = useId();
  const vivant = useVivant();
  const [jour, setJour] = useState(() => {
    const m = maison.mode === 'vacances' && typeof maison.vacances_fin === 'string' ? /^(\d{4}-\d{2}-\d{2})T/.exec(maison.vacances_fin) : null;
    return m ? m[1] : '';
  });
  const [err, setErr] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const demain = lendemainDe(maintenant);
  const partir = () => {
    const fin = jour ? finDesVacances(jour) : null;
    if (jour && !fin) { setErr(tr('Date de retour illisible ou déjà passée.')); return; }
    setErr('');
    setEnvoi(true);
    onPartir(fin).then((r) => {
      if (!vivant.current) return;
      setEnvoi(false);
      if (r) setErr(r); else fermer();
    });
  };
  return (
    <div className="o-vacances" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Saisie v={jour} />
      <div>
        <label id={idJour + 'n'} htmlFor={idJour} style={{ ...petitesCapitales(10.5), display: 'block', marginBottom: 6 }}>{tr('Jusqu’au')}</label>
        <input id={idJour} aria-labelledby={idJour + 'n'} type="date" value={jour} min={demain} onChange={(e) => { setJour(e.target.value); setErr(''); }} style={CHAMP} />
        <div style={{ ...PHRASE, marginTop: 6 }}>{jour ? tr('Le jour du retour, la maison repasse au Planning dès minuit.') : tr('Sans date, la maison reste en Vacances jusqu’à ce qu’on la remette au Planning.')}</div>
      </div>
      <LigneSuivi etat={etat} />
      {/* La simulation de présence (lot B3, ADR 0404) : elle dit si elle jouera, et le plan du jour — rien à régler ici. */}
      <LigneSimulation hass={hass} />
      {err && <div role="alert" style={{ ...ALERTE, marginTop: 0 }}>{err}</div>}
      <button type="button" onClick={partir} disabled={envoi} style={BOUTON(envoi)}>{envoi ? tr('Envoi…') : tr('Partir en vacances')}</button>
    </div>
  );
}

/**
 * `etat` : la réponse de `loggia/chauffage/etat` (sa maison, `plannings_allumes`) —
 * la vue la lit dans le cache partagé ; chaque commande rend l'état, qui
 * remplace le cache (`commanderChauffage`).
 */
export default function BarreMaison({ hass, etat }) {
  const idLibelle = useId();
  const vivant = useVivant();
  const maison = (etat && etat.maison) || {};
  const lu = maison.mode || 'planning';
  const [ov, poserOv] = useOptimiste(lu);
  const mode = ov || lu;
  const [err, setErr] = useState('');
  const [feuille, setFeuille] = useState(false);
  const ordinaire = compteOrdinaire(hass);
  // La maison en Été, un compte ordinaire n'en sort pas : le serveur refuserait (D8).
  const fermee = ordinaire && lu === 'ete';
  const regime = regimeMaison(maison);
  const sansPlanning = !!regime && etat.plannings_allumes === false;
  // La demande : montrée d'avance, retirée au refus ; rend la phrase du refus, ou ''.
  const envoyer = (m, fin) => {
    setErr('');
    poserOv(m);
    /* Rattrapable cinq secondes (06/11, étape 7) : le serveur applique le mode, Annuler lui remet celui d'avant — pas les
     * consignes une à une. */
    const avant = { mode: lu, fin: maison.vacances_fin || null };
    const defaire = () => { poserOv(avant.mode); return commanderChauffage(hass, messageMaison(avant.mode, avant.fin)).catch(() => { poserOv(null); }); };
    return annulable(tr('Mode de la maison changé'), () => commanderChauffage(hass, messageMaison(m, fin)), defaire)
      .then(() => '', (e) => { poserOv(null); return raisonEchec(e); });
  };
  const choisir = (m) => {
    if (m === 'vacances') { setFeuille(true); return; }
    if (m === mode) return;
    envoyer(m, null).then((r) => { if (r && vivant.current) setErr(r); });
  };
  return (
    <div>
      <div className="o-bar o-bar-maison" style={BARRE}>
        <div className="o-qb" role="group" aria-labelledby={idLibelle} style={GROUPE}>
          <span id={idLibelle} className="o-qb-lbl" style={LIBELLE}>{tr('Maison')}</span>
          <div className="o-maison-puces" style={RANGEE}>
            {PAIRES().map(paire => (
              <div key={paire[0][0]} className="o-maison-paire" style={RANGEE}>
                {paire.map(([m, mot]) => {
                  const on = m === mode;
                  const reserve = ordinaire && m === 'ete';
                  const inerte = fermee || reserve;
                  return (
                    <button key={m} type="button" aria-pressed={on} disabled={inerte} title={reserve ? tr('Réservé aux administrateurs.') : undefined}
                      onClick={() => choisir(m)} style={PUCE(on, inerte)}>
                      {m === 'vacances' && on && lu === 'vacances' ? regime[2] : mot}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {fermee && <div style={PHRASE}>{tr('La maison est en Été : seul un administrateur peut en sortir.')}</div>}
      {sansPlanning && <div style={PHRASE}>{tr('{mode} : aucun planning allumé', { mode: regime[2] })}</div>}
      {err && <div role="alert" style={ALERTE}>{err}</div>}
      {feuille && (
        <BottomSheet onClose={() => setFeuille(false)} title={tr('Vacances')}>
          {(fermer) => <FeuilleVacances hass={hass} etat={etat} maison={maison} maintenant={etat && etat.maintenant} onPartir={(fin) => envoyer('vacances', fin)} fermer={fermer} />}
        </BottomSheet>
      )}
    </div>
  );
}
