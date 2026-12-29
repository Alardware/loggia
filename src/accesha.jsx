/* ── L'accès à Home Assistant, pour l'administrateur (lot I, ADR 0411, S7 et S8) ────────────────────────────────────
 *
 * Le contenu de la page « Accès à Home Assistant » de la vue Système : les comptes, les jetons longue durée, les connexions refusées
 * des sept derniers jours. Chargé À LA DEMANDE — `views/systeme.jsx` ne le monte qu'au clic sur « Afficher », et il n'interroge le
 * serveur qu'à son montage : fermée, la page ne coûte ni octet de démarrage ni requête.
 *
 * LECTURE D'ABORD. Tout vient de `loggia/acces/etat`, réservée à l'administrateur. Un compte ordinaire n'a pas cette page, et si
 * elle lui était montée par erreur le serveur répondrait vide : elle ne dessine alors rien.
 *
 * LA SEULE ÉCRITURE : révoquer un jeton longue durée, en deux temps qui nomment le jeton ET son compte. L'écran ne détient jamais
 * le jeton ni son identifiant dans Home Assistant — une référence opaque, que le serveur revérifie. Le jeton de la connexion en cours
 * n'a pas de bouton : le serveur le refuserait de toute façon, et l'écran ne promet pas ce qu'il sait ne pas pouvoir tenir.
 *
 * AUCUNE COULEUR EN DUR : les variables du thème, comme le reste de la vue Système. */
import { useState, useEffect, useRef, useCallback } from 'react';
import { Fi } from './ui.jsx';
import { tr, trN } from './i18n.js';
import { momentLisible } from './systemecalc.js';
import { libelleRole, lignesAcces, messageRevocation, suiviDepuis } from './accesha.js';
import { vif } from './ambrevif.js';

const BOUTON = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', flexShrink: 0, font: 'inherit', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', background: 'var(--o-s2)', color: 'var(--o-text)' };
const BOUTON_ARME = { ...BOUTON, background: 'rgba(var(--o-warn2-rgb),.22)', color: 'var(--o-warn2)' };
const PUCE = (rgb, col) => ({ flexShrink: 0, padding: '3px 8px', borderRadius: 8, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', background: 'rgba(' + rgb + ',.14)', color: col });
const PUCE_NEUTRE = { ...PUCE('var(--o-ok-rgb)', 'var(--o-text2)'), background: 'var(--o-s2)' };
const LIGNE = { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 0', borderTop: '1px solid var(--o-bd1)', flexWrap: 'wrap' };
const NOM = { fontSize: 13, fontWeight: 700, overflowWrap: 'anywhere' };
const SOUS = { fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2, overflowWrap: 'anywhere' };

function Rubrique({ titre, sous = null, droite = null, children }) {
  return (
    <section style={{ marginTop: 18 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{titre}</div>
          {sous && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2 }}>{sous}</div>}
        </div>
        {droite}
      </div>
      {children}
    </section>
  );
}

function LigneCompte({ c, maintenant }) {
  const admin = c.role === 'owner' || c.role === 'admin';
  const dernier = c.derniere != null ? tr('Dernière activité : {quand}', { quand: momentLisible(c.derniere * 1000, maintenant * 1000) }) : tr('Jamais connecté');
  return (
    <div data-acces-compte={c.nom} style={LIGNE}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={NOM}>{c.nom}</span>
          {c.moi && <span style={PUCE('var(--o-accent-rgb)', 'var(--o-accent-soft)')}>{tr('Vous')}</span>}
          <span style={PUCE_NEUTRE}>{libelleRole(c.role)}</span>
          {c.actif === false && <span style={PUCE('var(--o-bad-rgb)', 'var(--o-bad)')}>{tr('Désactivé')}</span>}
          {c.local === true && <span style={PUCE_NEUTRE}>{tr('Connexion locale seulement')}</span>}
          {c.mfa === true && <span style={PUCE('var(--o-ok-rgb)', 'var(--o-ok)')}>{tr('Double authentification')}</span>}
          {c.mfa === false && (admin && c.actif !== false
            ? <span style={PUCE('var(--o-warn2-rgb)', 'var(--o-warn2)')}>{tr('Sans double authentification')}</span>
            : <span style={PUCE_NEUTRE}>{tr('Sans double authentification')}</span>)}
        </div>
        <div style={SOUS}>{trN(c.sessions || 0, '{n} session ouverte', '{n} sessions ouvertes') + ' · ' + dernier}</div>
      </div>
    </div>
  );
}

function LigneJeton({ j, maintenant, arme, occupe, onTaper, onAnnuler }) {
  const dernier = j.dernier != null ? tr('Utilisé : {quand}', { quand: momentLisible(j.dernier * 1000, maintenant * 1000) }) : tr('Jamais utilisé');
  const cree = j.cree != null ? tr('Créé : {quand}', { quand: momentLisible(j.cree * 1000, maintenant * 1000) }) : null;
  return (
    <div data-acces-jeton={j.ref} style={LIGNE}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={NOM}>{j.client || tr('Client sans nom')}</span>
          {j.en_cours && <span style={PUCE('var(--o-accent-rgb)', 'var(--o-accent-soft)')}>{tr('Connexion en cours')}</span>}
          {j.inutilise && <span style={PUCE('var(--o-warn2-rgb)', 'var(--o-warn2)')}>{tr('Inutilisé')}</span>}
        </div>
        <div style={SOUS}>{[j.compte, cree, dernier, j.adresse].filter(Boolean).join(' · ')}</div>
        {arme && (
          <div role="alert" data-acces-confirmation="" style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: 'var(--o-warn2)' }}>
            {tr('Le jeton « {client} » du compte « {compte} » perdra son accès à Home Assistant. Tout ce qui l’utilise sera déconnecté.', { client: j.client || tr('Client sans nom'), compte: j.compte })}
          </div>
        )}
      </div>
      {!j.en_cours && (
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          {arme && <button type="button" onClick={onAnnuler} style={BOUTON}>{tr('Annuler')}</button>}
          <button type="button" data-acces-revoquer={j.ref} disabled={occupe} onClick={onTaper}
            aria-label={tr('Révoquer le jeton {client}', { client: j.client || tr('Client sans nom') })}
            style={{ ...(arme ? BOUTON_ARME : BOUTON), opacity: occupe ? .5 : 1, cursor: occupe ? 'default' : 'pointer' }}>
            {arme ? tr('{action} ?', { action: tr('Révoquer') }) : tr('Révoquer')}
          </button>
        </div>
      )}
    </div>
  );
}

function LigneRefus({ a, maintenant }) {
  return (
    <div data-acces-refus={a.adresse} style={LIGNE}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ ...NOM, fontVariantNumeric: 'tabular-nums' }}>{a.adresse}</span>
          {a.internet ? <span style={PUCE('var(--o-warn2-rgb)', 'var(--o-warn2)')}>{tr('Internet')}</span> : <span style={PUCE_NEUTRE}>{tr('Réseau local')}</span>}
          {a.banni && <span style={PUCE('var(--o-bad-rgb)', 'var(--o-bad)')}>{tr('Adresse bloquée')}</span>}
        </div>
        <div style={SOUS}>{trN(a.n, '{n} essai', '{n} essais') + ' · ' + tr('Dernier essai : {quand}', { quand: momentLisible(a.dernier * 1000, maintenant * 1000) })}</div>
      </div>
    </div>
  );
}

export default function AccesHa({ hass }) {
  const [etat, setEtat] = useState(null);
  const [erreur, setErreur] = useState(false);
  const [arme, setArme] = useState(null);
  const [occupe, setOccupe] = useState(null);
  const [issue, setIssue] = useState(null);
  const hassRef = useRef(hass);
  const vivant = useRef(true);
  const minuterie = useRef(null);
  useEffect(() => { hassRef.current = hass; });
  useEffect(() => {
    vivant.current = true;
    return () => { vivant.current = false; if (minuterie.current) clearTimeout(minuterie.current); };
  }, []);

  const charger = useCallback(() => {
    setErreur(false);
    new Promise((ok) => ok(hassRef.current.callWS({ type: 'loggia/acces/etat' })))
      .then(r => { if (vivant.current) { if (r && typeof r === 'object') setEtat(r); else setErreur(true); } },
        () => { if (vivant.current) setErreur(true); });
  }, []);
  useEffect(() => { charger(); }, [charger]);

  const desarmer = () => { if (minuterie.current) clearTimeout(minuterie.current); setArme(null); };
  const taper = (j) => {
    if (arme === j.ref) { desarmer(); revoquer(j); return; }
    if (minuterie.current) clearTimeout(minuterie.current);
    setIssue(null);
    setArme(j.ref);
    minuterie.current = setTimeout(() => setArme(null), 4000);
  };
  const revoquer = (j) => {
    setOccupe(j.ref);
    new Promise((ok) => ok(hassRef.current.callWS({ type: 'loggia/acces/revoquer', jeton: j.ref })))
      .then(() => { if (vivant.current) { setOccupe(null); setIssue({ ok: true, texte: tr('Jeton révoqué.') }); charger(); } },
        (e) => {
          if (!vivant.current) return;
          setOccupe(null);
          setIssue({ ok: false, texte: messageRevocation(e && e.code) });
          if (e && e.code === 'not_found') charger();
        });
  };

  if (etat && etat.admin !== true) return null;
  if (!etat) {
    return (
      <div data-acces="" style={{ fontSize: 13, fontWeight: 500, color: 'var(--o-text2)' }}>
        {erreur
          ? <>{tr('Lecture impossible pour le moment.')}{' '}<button type="button" onClick={charger} style={BOUTON}>{tr('Réessayer')}</button></>
          : tr('Chargement…')}
      </div>
    );
  }

  const maintenant = Number.isFinite(etat.maintenant) ? etat.maintenant : Date.now() / 1000;
  const ambre = lignesAcces(etat);
  const comptes = Array.isArray(etat.comptes) ? etat.comptes : [];
  const jetons = Array.isArray(etat.jetons) ? etat.jetons : [];
  const refus = etat.refus && typeof etat.refus === 'object' ? etat.refus : null;
  const adresses = refus && Array.isArray(refus.adresses) ? refus.adresses : [];
  const depuis = suiviDepuis(refus, maintenant);
  const jours = refus && refus.jours ? refus.jours : 7;

  return (
    <div data-acces="" style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div data-acces-alertes="" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {ambre.map(l => (
            <div key={l.cle} data-acces-alerte={l.cle} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 13, fontWeight: 700, color: 'var(--o-warn2)' }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, marginTop: 6, background: vif('var(--o-warn2)') }} />
              <span style={{ flex: 1, minWidth: 0 }}>{l.texte}</span>
            </div>
          ))}
          {ambre.length > 0 && <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('La double authentification se règle dans le profil de chaque compte, sous Home Assistant.')}</div>}
        </div>
        <button type="button" onClick={charger} aria-label={tr('Rafraîchir')} title={tr('Rafraîchir')} style={BOUTON}><Fi i="refresh" size={14} /></button>
      </div>
      {erreur && <div role="status" style={{ fontSize: 12, fontWeight: 700, marginTop: 8, color: 'var(--o-bad)' }}>{tr('Lecture impossible pour le moment.')}</div>}

      <Rubrique titre={tr('Comptes')}>
        {comptes.map(c => <LigneCompte key={c.nom + '|' + c.role} c={c} maintenant={maintenant} />)}
      </Rubrique>

      <Rubrique titre={tr('Jetons longue durée')} sous={tr('Un jeton longue durée ouvre Home Assistant sans mot de passe, jusqu’à ce qu’on le révoque.')}>
        {issue && <div role="status" data-acces-issue="" style={{ fontSize: 12, fontWeight: 700, margin: '4px 0', color: issue.ok ? 'var(--o-ok)' : 'var(--o-bad)' }}>{issue.texte}</div>}
        {jetons.length === 0
          ? <div style={{ ...LIGNE, fontSize: 13, fontWeight: 500, color: 'var(--o-text2)' }}>{tr('Aucun jeton longue durée.')}</div>
          : jetons.map(j => <LigneJeton key={j.ref} j={j} maintenant={maintenant} arme={arme === j.ref} occupe={occupe === j.ref} onTaper={() => taper(j)} onAnnuler={desarmer} />)}
      </Rubrique>

      <Rubrique titre={tr('Connexions refusées')}
        sous={refus ? trN(refus.total || 0, '{n} essai refusé en {j} jours', '{n} essais refusés en {j} jours', { j: jours }) + (refus.internet > 0 ? ' · ' + tr('dont {n} venant d’Internet', { n: refus.internet }) : '') : null}>
        {depuis != null && <div data-acces-depuis="" style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', margin: '4px 0' }}>{tr('Comptés depuis {quand} : avant, rien n’était noté.', { quand: momentLisible(depuis * 1000, maintenant * 1000) })}</div>}
        {adresses.length === 0
          ? <div style={{ ...LIGNE, fontSize: 13, fontWeight: 500, color: 'var(--o-text2)' }}>{tr('Aucune connexion refusée.')}</div>
          : adresses.map(a => <LigneRefus key={a.adresse} a={a} maintenant={maintenant} />)}
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginTop: 8 }}>{tr('Les adresses restent sur ce serveur et ne se lisent qu’ici. Rien n’est envoyé.')}</div>
      </Rubrique>
    </div>
  );
}
