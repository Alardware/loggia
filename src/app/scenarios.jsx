/* Les scénarios : leur état, leur lancement, leur carte.
 * Sorti d’App.jsx tel quel (lot 5 de l’audit du 28/10, ADR 0283) : seuls les imports sont neufs. */
import { useState, useEffect, useRef } from 'react';
import { formatEcran, ordonnerSelon, ordreDuFormat } from '../disposition.js';
import { cfgVal, cfgSet } from '../state.js';
import { commander } from '../actions.js';
import { useEtatServeur, alerter } from '../ui.jsx';
import { LISERE } from '../styles.js';
import { Ico } from '../icones.jsx';
import { scenariosVisibles, rangerScenarios, teinteScenario, nomScenario, nombreCibles, nombreActions, libelleDernier, resumeScenario, motScenario, peutArreter } from '../scenarios.js';
import { tr, locale, trN } from '../i18n.js';
import { lavisCarte, SURF_CARTE } from './noyau.jsx';
import { useCoarse, useWide } from './ecran.jsx';
import { fxTap } from '../chrome/entete.jsx';
import { resteQuelqueChose } from '../depart.js';
import { restesMaintenant, AVANT_DE_LANCER } from './depart.jsx';
import { annulable } from '../annuler.js';

/* ════════════ SCÉNARIOS — composés par Loggia, lancés par le serveur (ADR 0027) ════════════ */
/* L'état des scénarios tel que le serveur l'a dit en dernier. La veille, la
 * recherche et l'Accueil le lisent sans attendre : un seul sondage, celui de
 * `useScenarios`. Avant la première réponse, rien. */
let SCN_ETAT = null;
const scenarios = () => scenariosVisibles(SCN_ETAT && SCN_ETAT.scenarios);
const nomsLiens = () => { const o = {}; ((SCN_ETAT && SCN_ETAT.liens) || []).forEach(l => { o[l.haid] = l.nom; }); return o; };
/* Lancer : le serveur résout et commande avec la main de l'utilisateur. Sans
 * serveur — composant trop ancien —, une scène liée part quand même par le
 * service standard ; un scénario composé, lui, ne peut rien sans lui. */
/* Tout lancement passe ici — les cartes, la feuille « Avant de partir », les actions du moment, la recherche — et se
 * rattrape cinq secondes (06/11, étape 7 ; annuler.js) : les lumières, les volets, les thermostats reviennent comme
 * avant ; jamais l'alarme, les serrures ni les médias, et le bandeau le dit (`true` : ADR 0441). */
function lancerScenario(h, id) {
  if (!h) return Promise.resolve(null);
  const s = scenarios().find(x => x.id === id);
  return annulable(tr('{nom} lancé', { nom: nomScenario(s || { id }) }), () => lancerDirect(h, id), null, true);
}
function lancerDirect(h, id) {
  if (!h) return Promise.resolve(null);
  if (typeof h.callWS === 'function') {
    // Le composant dit ce qu'il a refusé ou raté ; le geste ne doit pas
    // avoir l'air d'avoir marché. Le rejet remonte à l'écoute globale
    // (toast) — aucun appelant ne l'attrape (audit 18/09).
    // `scenario`, et non `id` : `id` est le numéro du message, que la
    // bibliothèque de Home Assistant écrase avec le sien (audit du 03/10).
    return h.callWS({ type: 'loggia/scenarios/lancer', scenario: id }).then(r => {
      if (r && (r.erreurs > 0 || (r.refusees > 0 && !r.n))) {
        const e = new Error(r.n ? tr('Scénario en partie exécuté : {n} commande(s) refusée(s)', { n: (r.erreurs || 0) + (r.refusees || 0) }) : tr('Scénario refusé : aucune cible autorisée ou joignable'));
        e.code = 'scenario_incomplet'; e.resultat = r;
        throw e;
      }
      return r;
    });
  }
  const s = scenarios().find(x => x.id === id);
  if (s && s.lien && h.callService) commander(h, s.lien, 'turn_on');
  return Promise.resolve(null);
}
/* Arrêter le script qu'un scénario lié lance (lot F, ADR 0408, C29) : le serveur le fait avec la main et les droits du compte,
 * et seulement s'il tourne. Un refus, ou un arrêt qui n'a pas pris, remonte à l'écoute globale comme celui d'un lancement. */
function arreterDirect(h, id) {
  if (!h || typeof h.callWS !== 'function') return Promise.resolve(null);
  return h.callWS({ type: 'loggia/scenarios/arreter', scenario: id }).then(r => {
    if (r && r.refusees > 0) {
      const e = new Error(tr('Arrêt refusé : ce compte ne peut pas piloter ce script.'));
      e.code = 'scenario_incomplet'; e.resultat = r;
      throw e;
    }
    if (r && r.erreurs > 0) {
      const e = new Error(tr('Le script n’a pas pu être arrêté.'));
      e.code = 'scenario_incomplet'; e.resultat = r;
      throw e;
    }
    return r;
  });
}
function useScenarios(hass) {
  const { etat, setEtat, err } = useEtatServeur(hass, 'loggia/scenarios/etat', 5000, tr('Scénarios indisponibles.'));
  /* L'ordre suit le TYPE d'écran (ADR 0052) : celui du composant sur
   * l'ordinateur ; sur la tablette et le téléphone, le leur — tant qu'on n'y
   * a rien rangé, celui de l'ordinateur. `tous` est la liste dans cet ordre ;
   * la veille et la recherche la lisent par SCN_ETAT. */
  const format = formatEcran(useCoarse(), useWide(1180));
  const [ordres, setOrdres] = useState(() => { const v = cfgVal('loggia_scnordre', null); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; });
  const tous = ordonnerSelon((etat && etat.scenarios) || [], ordreDuFormat(ordres, format));
  useEffect(() => { if (etat) SCN_ETAT = { ...etat, scenarios: tous }; }, [etat, ordres, format]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [enCours, setEnCours] = useState(null); // retour visuel immédiat, le temps que le serveur réponde
  const fRef = useRef(null);
  useEffect(() => () => clearTimeout(fRef.current), []);
  /* « Je pars » regarde d'abord ce qui restera ouvert (04/11, étape 2 du
   * rapport sur l'usage) : une fenêtre, une porte, un garage ou un portail
   * ouverts, et la feuille « Avant de partir » le dit — c'est elle qui lance
   * (`partir`). Rien d'ouvert : « Je pars » part aussitôt, comme avant.
   * « Bonne nuit » fait de même depuis le 05/11 (étape 4). */
  const [avant, setAvant] = useState(null);
  const lancer = (id) => {
    if (AVANT_DE_LANCER.includes(id) && resteQuelqueChose(restesMaintenant(hass, scenarios().find(x => x.id === id)))) { setAvant(id); return; }
    partir(id);
  };
  const partir = (id) => {
    setAvant(null);
    setEnCours(id); clearTimeout(fRef.current); fRef.current = setTimeout(() => setEnCours(null), 2500);
    // Le refus remonte à l'écoute globale : pas de `catch` ici non plus.
    lancerScenario(hass, id).then(r => { if (r) setEtat(e => e ? { ...e, scenarios: e.scenarios.map(s => s.id === id ? { ...s, dernier: Date.now() / 1000 } : s) } : e); });
  };
  /* « Arrêter » se CONFIRME : un script arrêté en route s'arrête là où il en est, et ce qu'il a déjà fait reste fait. La feuille
   * d'alerte de la maison porte le seul bouton ; la fermer, c'est renoncer. */
  const arreter = (id) => {
    const s = scenarios().find(x => x.id === id);
    if (!peutArreter(s)) return;
    alerter({
      titre: tr('Arrêter {x} ?', { x: nomScenario(s) }),
      texte: tr('Le script s’arrête là où il en est. Ce qu’il a déjà fait reste fait.'),
      action: { libelle: tr('Arrêter'), faire: () => { arreterDirect(hass, id).then(r => { if (r && r.arrete) setEtat(e => e ? { ...e, scenarios: e.scenarios.map(x => x.id === id ? { ...x, en_cours: 0, arretable: false } : x) } : e); }); } },
    });
  };
  const enregistrer = async (patch) => {
    const h = hass && typeof hass.callWS === 'function' ? hass : null;
    if (!h) throw new Error(tr('Home Assistant n’est pas joignable.'));
    const r = await h.callWS({ type: 'loggia/scenarios/config', patch });
    if (r && r.etat) { SCN_ETAT = r.etat; setEtat(r.etat); }
    return r;
  };
  /* Ranger les scénarios : l'ordinateur écrit l'ordre du composant, les
   * autres formats le leur.
   *
   * L'ordinateur passait par `enregistrer`, donc par `loggia/scenarios/config`,
   * réservée aux administrateurs : sur un compte ordinaire la flèche était
   * refusée, la vue avalait le refus, et la carte revenait à sa place au
   * sondage suivant (audit du 03/10). Ranger est de l'agencement (ADR 0125) :
   * `rangerScenarios` passe par `loggia/scenarios/ordre`, ouverte à tout
   * compte, et un refus remonte, nommé, au toast global (ADR 0046). */
  const ordonner = async (ids) => {
    if (format === 'pc') {
      const h = hass && typeof hass.callWS === 'function' ? hass : null;
      if (!h) throw new Error(tr('Home Assistant n’est pas joignable.'));
      const r = await rangerScenarios(h, ids);
      if (r && r.etat) { SCN_ETAT = r.etat; setEtat(r.etat); }
      return r;
    }
    const n = { ...ordres, [format]: ids };
    setOrdres(n);
    cfgSet({ loggia_scnordre: n });
    return null;
  };
  /* « Enregistrer la maison telle qu'elle est » (06/11, étape 8) : l'état des lumières et des volets maintenant, lu au
   * serveur, que la fiche montre puis envoie avec le scénario. Rien n'est écrit ici. */
  const capturer = async (familles, portee = 'maison', piece = null) => {
    const h = hass && typeof hass.callWS === 'function' ? hass : null;
    if (!h) throw new Error(tr('Home Assistant n’est pas joignable.'));
    const msg = { type: 'loggia/scenarios/capturer', familles, portee };
    if (portee === 'piece' && piece) msg.piece = piece;
    const r = await h.callWS(msg);
    return (r && r.etats) || {};
  };
  const noms = {};
  ((etat && etat.liens) || []).forEach(l => { noms[l.haid] = l.nom; });
  return { etat, err, lancer, arreter, enCours, enregistrer, ordonner, capturer, noms, tous, liste: scenariosVisibles(tous), avant, partir, renoncer: () => setAvant(null) };
}

/* `lineHeight` est ÉCRIT, parce que la rangée compte dessus : 15 de ligne plus
 * 4 et 4 de rembourrage font 23 px, la hauteur d'UNE pastille — et la rangée
 * s'y borne pour ne montrer qu'une seule ligne (voir `CarteScenario`). Laissé
 * au défaut de la police, ce nombre changerait avec la langue. La ligne suit la
 * taille du texte (07/11, étape 10) : la rangée aussi, ou la pastille est rognée. */
const H_PUCE_SCN = 'calc(8px + 15px * var(--o-texte, 1))';
const PUCE_SCN = { fontSize: 12, fontWeight: 700, padding: '4px 9px', borderRadius: 9, lineHeight: '15px', background: 'var(--o-s1)', color: 'var(--o-text1)', whiteSpace: 'nowrap' };
/* La carte d'un scénario, au gabarit maison : l'icône en haut à gauche dans
 * un disque teinté, le dernier lancement en haut à droite, le titre sous
 * l'icône ; compacte (88) sur l'Accueil, standard (184) dans la vue, où elle
 * dit aussi ce qu'elle fait. La teinte s'applique en entier — lavis, icône,
 * repère —, sans bordure. En cours : le lavis se renforce.
 *
 * `edition` (27/12, U24, ADR 0430) : la vue range et règle, rien ne part. L'appui ouvre la fiche (`onModifier`) ; sans elle — un
 * compte ordinaire range seulement —, il ne fait rien. Un scénario dont le script est injoignable s'ouvre quand même : c'est là
 * qu'on le répare. `onDeplacer(±1)` : les flèches du clavier, celles que le bandeau d'édition annonce. */
function CarteScenario({ s, noms = {}, compacte = false, enCours: enCoursLocal = false, onLancer, onArreter = null, style = null, className = null, sansDernier = false, dataId = null, edition = false, onModifier = null, onDeplacer = null }) {
  const t = teinteScenario(s);
  const nom = nomScenario(s);
  const cibles = nombreCibles(s);
  /* Le mot que le serveur dit (C29, C30) : un script lié qui tourne reçoit sa teinte comme un lancement qui vient de partir, et son
   * appui ARRÊTE au lieu de relancer ; indisponible, la carte se grise. */
  const mot = motScenario(s);
  const arretable = !edition && peutArreter(s) && !!onArreter;
  const enCours = enCoursLocal || (!!mot && mot.id === 'cours');
  /* La maquette donne un dégradé à la carte, là où Loggia posait un aplat, et
   * ne colore QUE le scénario qui tourne : sur ses captures, seul « Musique ·
   * En cours » est rose, les cinq autres sont gris. La teinte redevient le
   * signal « ça tourne » au lieu d'être la décoration de tout le monde. */
  const fond = enCours ? lavisCarte(t.rgb, .26) : SURF_CARTE;
  const nActions = nombreActions(s);
  const toucher = edition ? () => { if (onModifier) onModifier(s); } : arretable ? () => onArreter(s.id) : () => { if (onLancer) onLancer(s.id); };
  // En édition, une carte inerte se dit (`aria-disabled`), sauf si elle se range encore aux flèches.
  const inerte = edition ? !onModifier : !!s.lien_indispo;
  const flechee = edition && !!onDeplacer;
  const fleches = (e) => {
    const pas = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (pas) { e.preventDefault(); onDeplacer(pas); }
  };
  const nomEdition = onModifier ? tr('Modifier') + ' ' + nom : flechee ? tr('Déplacer') + ' ' + nom : nom;
  // Sa hauteur est fixe : son texte grandit d'au plus 15 % (`--o-texte-carte`, tailletexte.js).
  return (
    <button type="button" onClick={(e) => { if (inerte) return; fxTap(e); toucher(); }} disabled={!edition && inerte} aria-disabled={edition && inerte && !flechee ? true : undefined} onKeyDown={flechee ? fleches : undefined} title={!flechee ? undefined : onModifier ? tr('Attrapez pour déplacer · cliquez pour modifier (flèches ← →)') : tr('Déplacer avec les flèches')} aria-label={edition ? nomEdition : arretable ? tr('Arrêter {x}', { x: nom }) : tr('Lancer {x}', { x: nom })} className={className} data-id={dataId || undefined}
      style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%', height: compacte ? 88 : 184, padding: compacte ? '12px 13px' : '14px 15px', boxSizing: 'border-box', borderRadius: 'var(--o-radius,18px)', border: LISERE, cursor: flechee ? 'grab' : inerte ? 'default' : 'pointer', opacity: s.lien_indispo ? .5 : 1, textAlign: 'left', overflow: 'hidden', transition: 'background var(--o-dur) var(--o-courbe), box-shadow var(--o-dur) var(--o-courbe)', color: 'var(--o-text)',
        background: fond,
        boxShadow: enCours ? `0 10px 26px rgba(${t.rgb},.35)` : 'var(--o-shadow,0 6px 16px rgba(0,0,0,.26))', '--o-texte': 'var(--o-texte-carte, 1)', ...(style || {}) }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%' }}>
        <span aria-hidden="true" style={{ width: compacte ? 34 : 38, height: compacte ? 34 : 38, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `rgba(${t.rgb},.22)`, color: t.col, flexShrink: 0 }}><Ico name={s.icone || 'sparkles'} size={compacte ? 18 : 20} color={t.col} /></span>
        {/* En édition, la place du repère revient aux outils de la carte (voir ScenariosView). */}
        {!sansDernier && <span title={mot && mot.id === 'place' ? tr('Les appareils sont encore comme ce scénario les a laissés. Un scénario lancé hors de Loggia n’est pas suivi.') : undefined}
          style={{ fontSize: 12, fontWeight: 700, color: enCours ? t.col : 'var(--o-text2)', whiteSpace: 'nowrap', marginLeft: 6, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{enCoursLocal ? tr('En cours') : mot ? mot.texte : libelleDernier(s.dernier, Date.now(), locale())}</span>}
      </div>
      <div style={{ marginTop: compacte ? 8 : 12, fontSize: compacte ? 13 : 15, fontWeight: 700, width: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nom}</div>
      {!compacte && <div style={{ marginTop: 4, fontSize: 12, fontWeight: 500, lineHeight: 1.45, color: 'var(--o-text2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{s.lien_absent ? tr('Scène introuvable') : resumeScenario(s, noms)}</div>}
      {!compacte && (
        /* La rangée s'arrête à la marge de DROITE, et ne montre qu'une ligne.
         *
         * Elle n'était bornée qu'à gauche, chaque pastille en `nowrap` : sur
         * un téléphone la rangée mesurait 192 px pour une carte de 141, et la
         * carte la coupait en plein mot — « scène H », « Loggi » (audit du
         * 27/09, mesuré à 320, 360 et 390 px).
         *
         * Pas de seuil en pixels : ce qui ne tient pas passe à la ligne
         * suivante, hors de la hauteur visible, et disparaît donc ENTIER. La
         * dernière pastille cède la première — l'origine du scénario pèse
         * moins que ce qu'il fait. Et la règle vaut dans les sept langues
         * sans rien régler : une rangée mesure 220 px en français, 249 en
         * espagnol, un nombre écrit d'avance aurait trahi l'une ou l'autre.
         *
         * Mesuré : 1 pastille sur une carte de 141 px, 2 sur 176, 3 sur 236. */
        <div style={{ position: 'absolute', left: 15, right: 15, bottom: 14, display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', gap: 6, height: H_PUCE_SCN, overflow: 'hidden' }}>
          {/* Le seul geste d'une carte dont le script tourne, dit en toutes lettres : l'appui sur la carte arrête, après confirmation. */}
          {arretable && <span style={{ ...PUCE_SCN, background: 'var(--o-s2)', color: t.col }}>{tr('Arrêter')}</span>}
          <span style={PUCE_SCN}>{s.etats ? trN(Object.keys(s.etats).length, '{n} appareil', '{n} appareils') : trN(nActions, '{n} action', '{n} actions')}</span>
          {cibles != null && <span style={PUCE_SCN}>{trN(cibles, '{n} cible', '{n} cibles')}</span>}
          <span style={PUCE_SCN}>{s.lien ? tr('scène HA') : 'Loggia'}</span>
        </div>
      )}
    </button>
  );
}

/* La pastille d'un scénario, sur l'Accueil (ADR 0343) : la capture du 11/11, à la lettre — l'icône et le nom sur
 * UNE ligne, l'icône dans la couleur du texte, 44 px de haut pour le doigt. Un scénario est un geste, pas un
 * appareil : la pastille le dit en deux fois moins de hauteur que la carte de 88. Le dernier lancement reste à la
 * carte de la vue Scénarios. Ce qui tourne prend sa teinte — lavis, icône — et le dit au survol.
 *
 * Son fond (19/11, sa capture : « la photo 2 c'est le thème Prisme, les cartes sont plus foncées, moins transparentes, tu
 * peux l'appliquer à tous les thèmes ») : le remplissage du thème posé sur SA couleur de fond à 85 %. La puce ne laisse plus
 * passer le ciel gris d'un jour de pluie ; elle a la couleur que Prisme lui donnait sur un fond sombre, dans chaque thème. */
const FOND_PUCE = 'linear-gradient(var(--o-s1), var(--o-s1)), color-mix(in srgb, var(--o-bg) 85%, transparent)';
function PastilleScenario({ s, enCours: enCoursLocal = false, onLancer, onArreter = null, dataId = null }) {
  const t = teinteScenario(s);
  const nom = nomScenario(s);
  /* Un mot après le nom, sur la même ligne (lot F, ADR 0408) : « En cours » pour un script qui tourne — dont l'appui arrête, après
   * confirmation —, « Toujours en place » quand la maison est encore comme le scénario l'a laissée. La forme ne change pas. */
  const mot = motScenario(s);
  const arretable = peutArreter(s) && !!onArreter;
  const enCours = enCoursLocal || (!!mot && mot.id === 'cours');
  return (
    <button type="button" onClick={(e) => { fxTap(e); if (arretable) onArreter(s.id); else if (onLancer) onLancer(s.id); }} disabled={!!s.lien_indispo} aria-label={arretable ? tr('Arrêter {x}', { x: nom }) : tr('Lancer {x}', { x: nom })} title={enCours ? tr('En cours') : undefined} data-id={dataId || undefined}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 9, height: 44, padding: '0 16px 0 14px', boxSizing: 'border-box', borderRadius: 999, border: LISERE, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'background var(--o-dur) var(--o-courbe)', color: 'var(--o-text)',
        background: enCours ? lavisCarte(t.rgb, .26) : FOND_PUCE, fontSize: 'calc(13px * var(--o-texte, 1))', fontWeight: 700, '--o-texte': 'var(--o-texte-carte, 1)' }}>
      <Ico name={s.icone || 'sparkles'} size={16} color={enCours ? t.col : 'var(--o-text)'} />
      {nom}
      {mot && <span title={mot.id === 'place' ? tr('Les appareils sont encore comme ce scénario les a laissés. Un scénario lancé hors de Loggia n’est pas suivi.') : undefined}
        style={{ fontSize: 'calc(11.5px * var(--o-texte, 1))', fontWeight: 700, color: enCours ? t.col : 'var(--o-text2)' }}>{mot.texte}</span>}
    </button>
  );
}

export { scenarios, nomsLiens, lancerScenario, useScenarios, CarteScenario, PastilleScenario };
