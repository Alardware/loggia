/* La galerie des cartes et leurs feuilles, chargées à la demande : ajouter ou changer une carte (`CarteAjoutSheet`), composer une rangée de pastilles (`ChipsEditSheet`), la fiche d'une carte posée (`FicheCarte`).
 * Sorties de cartescustom/galerie.jsx (24/12, audit des utilisateurs, U14 ; ADR 0418) : elles ne servent qu'une fois l'édition
 * ouverte, le démarrage n'a pas à les porter. */
import { useState, useMemo } from 'react';
import { enHaids, LOGGIA_INDEX } from '../state.js';
import { idsDe } from '../energieparts.js';
import { cvName, Fi, BottomSheet, TitreFeuille, cvEstTpl, Surface, NomFeuille, CroixFeuille, EntPicker, TplForm, cvId, cvKey } from '../ui.jsx';
import { LISERE } from '../styles.js';
import { Ico } from '../icones.jsx';
import { tr } from '../i18n.js';
import { Segment, masqueDe } from '../app/noyau.jsx';
import { RmBascule } from '../cartes/briques.jsx';
import { useDomainCards, FicheRangee } from '../appareils/fiches.jsx';
import { cvIcoEntite, ouvrantsDe } from '../cartescustom/cartes.jsx';
import {
  CV_TYPE_NOMS, CvTyped, CvPresence, CvEnergie, CvCarte, biblioStates, peopleList, cvW, cvRowsDe, cvTypeDe, EDIT_BTN,
} from '../cartescustom/galerie.jsx';
import { vraiAppareil, vraiesPastilles, chercherCartes, maisonExemple } from './apercus.js';
import { CardEditSheet } from './feuilles.jsx';
import { cvAvecNom } from './nompartout.js';

/** Les cartes qui vont à une entité, la première étant proposée en premier.
 * Partout : COMPACTE (une ligne, contrôle primaire, rien dessous) et STANDARD
 * (les contrôles du domaine en dessous) — puis les spécialisées du domaine. */
function cvTypesPour(id) {
  const d = String(id).split('.')[0];
  // La CHIP ferme chaque liste : c'est la plus petite carte du catalogue, une
  // pastille pour une entité (retour 01/09).
  // Le « gros interrupteur » a quitté le catalogue le 31/08/2026 (retour
  // d'essai) — les cartes déjà posées continuent de se rendre (CvTyped).
  if (d === 'light' || d === 'switch' || d === 'fan') return ['compacte', 'riche', 'journal', 'chip'];
  if (d === 'cover' || d === 'climate' || d === 'media_player' || d === 'vacuum' || d === 'lawn_mower' || d === 'valve' || d === 'humidifier' || d === 'lock' || d === 'siren' || d === 'water_heater') return ['compacte', 'riche', 'journal', 'chip'];
  if (d === 'scene' || d === 'script' || d === 'button' || d === 'input_button' || d === 'automation') return ['compacte', 'riche', 'chip'];
  // La jauge a quitté le catalogue le 31/08/2026 (« il est moche ») — les
  // cartes déjà posées continuent de se rendre (CvTyped).
  if (d === 'sensor') return ['compacte', 'chiffre', 'graph', 'journal', 'chip'];
  if (d === 'binary_sensor') return ['compacte', 'chiffre', 'journal', 'chip'];
  if (d === 'person') return ['compacte', 'personne', 'journal', 'chip'];
  if (d === 'weather') return ['compacte', 'meteo', 'chip'];
  if (d === 'calendar') return ['agenda', 'calendrier', 'compacte', 'chip'];
  if (d === 'alarm_control_panel') return ['compacte', 'alarme', 'alarmeseule', 'riche', 'chip'];
  if (d === 'camera') return ['camera', 'compacte'];
  return ['compacte', 'riche', 'chip'];
}
/* Même entité, autre dessin : la largeur choisie survit au changement, et le nom d'un favori (24/12, U13 ; ADR 0418). */
const cvRetype = (x, t) => {
  const id = typeof x === 'string' ? x : x.id;
  const large = cvW(x) === 2;
  return cvAvecNom({ t, id, ...(large ? { w: 2 } : {}) }, x.nom);
};
/* Les domaines qu'une carte accepte — l'inverse de `cvTypesPour`, pour la
 * galerie : une carte choisie d'abord ne doit proposer que les entités
 * qu'elle sait dessiner. `null` = toutes. */
const CV_DOMAINES = {
  graph: ['sensor'], chiffre: ['sensor', 'binary_sensor'], personne: ['person'], meteo: ['weather'],
  agenda: ['calendar'], calendrier: ['calendar'], alarme: ['alarm_control_panel'], alarmeseule: ['alarm_control_panel'], camera: ['camera'],
};
/* La galerie : toutes les cartes de la maison, dans l'ordre où on les cherche, sous six rubriques (24/12, audit des
 * utilisateurs, U14 ; ADR 0418) — vingt et une cartes à la file ne se parcouraient pas.
 * `ex` est l'entité FICTIVE qui sert d'aperçu quand la maison n'a pas l'appareil (états de la bibliothèque). */
const RUBRIQUES = () => ({ appareils: tr('Appareils'), mesures: tr('Capteurs et chiffres'), histoire: tr('Historique'), securite: tr('Sécurité'), personnes: tr('Personnes'), jour: tr('Heure, agenda et météo') });
const CV_GALERIE = () => [
  { t: 'compacte', r: 'appareils', lbl: tr('Compacte'), ex: 'light.biblio_rgb' },
  { t: 'riche', r: 'appareils', lbl: tr('Standard'), ex: 'light.biblio_rgb' },
  { t: 'chip', r: 'appareils', lbl: tr('Chip'), ex: 'light.biblio_rgb' },
  /* CHIPS (groupe) revient dans la galerie le 20/09 : la carte se rendait
   * toujours, ses outils d'édition étaient branchés (crayon → « Composer les
   * pastilles »), mais plus rien ne permettait de la POSER — on ne pouvait
   * l'obtenir que par un agencement hérité. */
  { t: 'chips', r: 'appareils', lbl: tr('Chips (groupe)'), ex: null, seule: true },
  { t: 'chiffre', r: 'mesures', lbl: tr('Grand chiffre'), ex: 'sensor.biblio_co2' },
  { t: 'air', r: 'mesures', lbl: tr('Qualité air'), ex: null, seule: true },
  { t: 'energiemaison', r: 'mesures', lbl: tr('Énergie maison'), ex: null, seule: true },
  { t: 'graph', r: 'histoire', lbl: tr('Graphique 24 h'), ex: 'sensor.biblio_temp' },
  { t: 'journal', r: 'histoire', lbl: tr('Journal'), ex: 'light.biblio_rgb' },
  { t: 'activite', r: 'histoire', lbl: tr('Activité récente'), ex: null, seule: true },
  { t: 'alarme', r: 'securite', lbl: tr('Alarme'), ex: 'alarm_control_panel.biblio' },
  { t: 'alarmeseule', r: 'securite', lbl: tr('Alarme (seule)'), ex: 'alarm_control_panel.biblio' },
  { t: 'camera', r: 'securite', lbl: tr('Caméra'), ex: 'camera.biblio_entree' },
  { t: 'ouvrants', r: 'securite', lbl: tr('Ouvrants'), ex: null, seule: true },
  { t: 'personne', r: 'personnes', lbl: tr('Présence'), ex: 'person.biblio' },
  { t: 'presence', r: 'personnes', lbl: tr('Présence maison'), ex: null, seule: true },
  { t: 'localisation', r: 'personnes', lbl: tr('Localisation'), ex: null, seule: true },
  { t: 'horloge', r: 'jour', lbl: tr('Horloge'), ex: null, seule: true },
  { t: 'calendrier', r: 'jour', lbl: tr('Calendrier'), ex: 'calendar.biblio' },
  { t: 'agenda', r: 'jour', lbl: tr('Agenda'), ex: 'calendar.biblio' },
  // Sans exemple jusqu'au 24/12, la météo ne paraissait pas dans la galerie : la Bibliothèque a la sienne depuis le 20/09.
  { t: 'meteo', r: 'jour', lbl: tr('Météo'), ex: 'weather.biblio' },
];

/* CE QUE MONTRE CHAQUE APERÇU (24/12, U14) : un vrai appareil de la maison, choisi à l'ouverture ; à défaut, l'exemple de la
 * Bibliothèque, et le libellé le dit. Une vraie caméra ne montre que son nom : ouvrir son direct pour une vignette réveillerait
 * une caméra sur batterie. */
const PERSONNES_EX = [{ name: 'Camille', haid: 'person.biblio', img: null }, { name: 'Marie', haid: 'person.biblio_3', img: null }];
const PASTILLES_EX = ['light.biblio_rgb', 'cover.biblio', 'climate.biblio'];
const accepte = (id, t) => cvTypesPour(id).includes(t);
// Masquée, désactivée, de réglage, ou d'un téléphone : elle existe, on ne la donne pas en exemple.
const cachee = (id) => { const m = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta && LOGGIA_INDEX.entityMeta.get(id); return masqueDe(id) || !!(m && (m.category || m.platform === 'mobile_app')); };
// Une carte qui résume la maison : a-t-elle de quoi, chez cette personne ?
const maisonSait = (t, S) => {
  const vivant = (id) => !!S[id] && Number.isFinite(parseFloat(S[id].state));
  if (t === 'presence') return peopleList().length > 0;
  if (t === 'localisation') return peopleList().length > 0 && !!S['zone.home'];
  if (t === 'ouvrants') return ouvrantsDe(S).length > 0;
  if (t === 'energiemaison') { const EN = enHaids(); return [...idsDe(EN, 'consoNow'), ...idsDe(EN, 'gridNow')].some(vivant); }
  if (t === 'air') return Object.keys(S).some(id => id.startsWith('sensor.') && (S[id].attributes || {}).device_class === 'carbon_dioxide' && vivant(id));
  if (t === 'activite') return Object.keys(S).some(id => /^(cover|vacuum|lawn_mower|lock|alarm_control_panel)\./.test(id)) || ouvrantsDe(S).length > 0;
  return t === 'horloge';
};
/** `{ x, vrai }` : l'entrée à dessiner, et si elle vient de la maison. */
function apercuDe(c, S) {
  const id = c.t + ':apercu';
  if (c.t === 'chips') { const ids = vraiesPastilles(S, { accepte, cachee }); return { x: { t: 'chips', id, ids: ids.length ? ids : PASTILLES_EX }, vrai: ids.length > 0 }; }
  if (c.seule) return { x: { t: c.t, id }, vrai: maisonSait(c.t, S) };
  const e = vraiAppareil(c.t, S, { accepte, cachee });
  return { x: c.t === 'compacte' ? e || c.ex : { t: c.t, id: e || c.ex }, vrai: !!e };
}
// Trois cartes lisent les personnes et les compteurs que la maison a réglés : l'exemple leur donne les siens.
const exempleDe = (t, hb) => (t === 'presence' ? <CvPresence hass={hb} gens={PERSONNES_EX} />
  : t === 'localisation' ? <CvCarte hass={hb} gensDemo={PERSONNES_EX} />
    : t === 'energiemaison' ? <CvEnergie hass={hb} roles={{ solarNow: 'sensor.biblio_solaire', gridNow: 'sensor.biblio_reseau', consoJour: 'sensor.biblio_conso_jour' }} />
      : null);

/* Un APERÇU de carte, au vrai gabarit (88 ou 184) et inerte : on regarde,
 * on ne pilote pas. Les vignettes de la galerie montrent un vrai appareil
 * de la maison quand il y en a un (`apercuDe`), celles d'une entité choisie
 * ses vraies données — ce qu'on voit est ce qu'on posera.
 *
 * Choisi, l'aperçu n'est PAS une puce (lot 15 de l’audit du 03/10) : le
 * bleu plein recouvrirait la carte qu'il montre. Il garde un cadre teinté,
 * un filet d'accent et `aria-pressed`. */
function CarteApercu({ x, hass, dc, lbl, actif = false, onClick, exemple = null }) {
  const h = cvRowsDe(x) === 1 ? 88 : 184;
  return (
    <div className="o-apercu" style={{ position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', textAlign: 'left', padding: 8, borderRadius: 14, cursor: 'pointer', background: actif ? 'rgba(var(--o-accent-rgb),.14)' : 'var(--o-s2)', border: '1px solid ' + (actif ? 'var(--o-accent-fond)' : 'var(--o-bd2)') }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 700, color: actif ? 'var(--o-accent-soft)' : 'var(--o-text3)', margin: '0 2px 7px' }}>{lbl}</span>
      {/* L'aperçu est INERTE aussi au clavier et au lecteur d'écran (lot 13 de
        * l'audit du 03/10) : ses interrupteurs, curseurs et cartes-boutons se
        * tabulaient DANS ce bouton, et leurs noms s'ajoutaient au sien. Le
        * nom du choix est son libellé. `inert` en chaîne vide, comme le menu
        * latéral : React 18 ne le connaît pas comme booléen.
        *
        * Et le choix n'ENGLOBE plus l'aperçu (relecture du lot 13, 04/10) :
        * `ouvrir: null` n'y suffisait pas. La carte riche (`dc.card`) ferme
        * sur son propre `ouvrir` et pose sa surface ; la chip, la caméra
        * (« Agrandir »), l'alarme (ses modes), le volet, le thermostat ou le
        * lecteur gardent leurs boutons — autant de <button> dans ce <button>,
        * du HTML invalide que React signalait. Le geste passe par une
        * `Surface` SŒUR, posée AVANT l'aperçu : une feuille donne son premier
        * focus à son premier bouton, et un bouton inerte le refuse. Elle prend
        * aussi le filet de 1 px (`inset: -1`), comme le bouton d'avant ;
        * l'aperçu inerte laisse passer le clic jusqu'à elle. Un aperçu de
        * 88 px qu'un voisin de 184 étire se centre SOUS son titre (24/12, U14) :
        * centrée d'un bloc, la case faisait flotter « Compacte » à mi-hauteur. `ouvrir: null` reste : une carte qui l'honore
        * n'y pose pas une surface de plus. */}
      <Surface popup={false} onClick={onClick} label={lbl} aria-pressed={actif} style={{ inset: -1 }} />
      <span className="o-cvfit" inert="" style={{ display: 'block', margin: 'auto 0', height: h, pointerEvents: 'none', overflow: 'hidden', borderRadius: 'var(--o-radius,18px)' }}>
        {exemple || <CvTyped x={x} hass={hass} dc={{ ...dc, ouvrir: null }} />}
      </span>
    </div>
  );
}

/* L'éditeur d'une carte CHIPS : on compose la rangée, pastille par pastille.
 * Sans aucune entité, la carte résume la maison toute seule — c'est son état
 * de départ, et le vider y revient. */

function ChipsEditSheet({ x, hass, onClose, onSave }) {
  const S = (hass && hass.states) || {};
  const [ids, setIds] = useState(Array.isArray(x.ids) ? x.ids : []);
  const poser = (l) => { setIds(l); onSave({ ...x, ids: l.length ? l : undefined }); };
  const bouger = (i, d) => { const l = ids.slice(); const j = i + d; if (j < 0 || j >= l.length) return; const t = l[i]; l[i] = l[j]; l[j] = t; poser(l); };
  return (
    <BottomSheet onClose={onClose}>
      {() => (<>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <NomFeuille><span style={{ flex: 1, minWidth: 0, fontSize: 19, fontWeight: 700 }}>{tr('Composer les pastilles')}</span></NomFeuille>
          <CroixFeuille />
        </div>
        {ids.length === 0
          ? <div style={{ padding: '12px 14px', borderRadius: 14, background: 'var(--o-s2)', fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginBottom: 14 }}>{tr('Choisissez les pastilles de la rangée : sans elles, la carte reste vide.')}</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
              {ids.map((id, i) => (
                <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, background: 'var(--o-s2)' }}>
                  <Ico name={cvIcoEntite(String(id).split('.')[0], id, S[id], cvName(S[id], id)) || 'bolt'} size={13} color="var(--o-text2)" />
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cvName(S[id], id)}</span>
                  <button onClick={() => bouger(i, -1)} aria-label={tr('Monter')} style={{ ...EDIT_BTN, opacity: i === 0 ? .35 : 1 }}><Fi i="angle-up" size={11} /></button>
                  <button onClick={() => bouger(i, 1)} aria-label={tr('Descendre')} style={{ ...EDIT_BTN, opacity: i === ids.length - 1 ? .35 : 1 }}><Fi i="angle-down" size={11} /></button>
                  <button onClick={() => poser(ids.filter(y => y !== id))} aria-label={tr('Retirer')} style={{ ...EDIT_BTN, background: 'var(--o-bad)', color: '#fff' }}><Fi i="cross-small" size={12} /></button>
                </div>
              ))}
            </div>}
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', marginBottom: 8 }}>{tr('Ajouter une pastille')}</div>
        <EntPicker hass={hass} exclude={ids} onPick={(id) => poser([...ids, id])} autoFocus />
      </>)}
    </BottomSheet>
  );
}

/* L'onglet « Par carte » : la bibliothèque, chaque carte se voit avant d'être posée. Des titres de rubrique, et un champ qui
 * cherche dans les noms des cartes et des rubriques (24/12, audit des utilisateurs, U14 ; ADR 0418). */
const TITRE_RUBRIQUE = { fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', margin: '18px 0 8px' };
function Galerie({ hass, dc, grille, onChoisir, template }) {
  const [q, setQ] = useState('');
  // Choisis une fois, à l'ouverture : la maison bouge, les aperçus ne changent pas d'appareil sous les yeux.
  const [cartes] = useState(() => CV_GALERIE().map(c => ({ ...c, ...apercuDe(c, (hass && hass.states) || {}) })));
  const [Sb] = useState(biblioStates);
  const hb = useMemo(() => maisonExemple(Sb, [tr('Dentiste'), tr('Dîner en famille')]), [Sb]);
  const dcb = useDomainCards(hb.sans);
  // Le nom et la photo d'une vraie caméra, sans la connexion qui ouvrirait son direct.
  const sansDirect = useMemo(() => ({ ...hass, connection: null }), [hass]);
  const titres = RUBRIQUES(), titreDe = (c) => titres[c.r];
  const trouvees = chercherCartes(cartes, q, titreDe);
  const montreTemplate = chercherCartes([{ lbl: tr('Ou une carte template') }], q, () => '').length > 0;
  const apercu = (c) => {
    const maison = c.t === 'camera' ? sansDirect : hass;
    return <CarteApercu key={c.t} lbl={c.vrai ? c.lbl : c.lbl + ' · ' + tr('Exemple')} x={c.x} dc={c.vrai ? dc : dcb}
      hass={c.vrai ? maison : c.t === 'journal' || c.t === 'activite' ? hb.avecJournal : hb.sans}
      exemple={c.vrai ? null : exempleDe(c.t, hb.sans)} onClick={() => onChoisir(c)} />;
  };
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 44, padding: '0 12px', borderRadius: 12, background: 'var(--o-s1)', border: LISERE }}>
        <Fi i="search" size={13} color="var(--o-text3)" />
        <input aria-label={tr('Rechercher une carte')} placeholder={tr('Rechercher une carte')} value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} autoComplete="off"
          style={{ flex: 1, minWidth: 0, alignSelf: 'stretch', padding: 0, border: 'none', background: 'transparent', color: 'var(--o-text)', fontFamily: 'inherit', fontSize: 13, fontWeight: 500 }} />
        {q && <button type="button" className="o-doigt" aria-label={tr('Effacer la recherche')} onClick={() => setQ('')}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 24, height: 24, padding: 0, borderRadius: 8, border: 'none', cursor: 'pointer', background: 'var(--o-s2)', color: 'var(--o-text2)' }}><Fi i="cross-small" size={12} /></button>}
      </div>
      {Object.keys(titres).map((r) => {
        const l = trouvees.filter(c => c.r === r);
        return l.length > 0 && (
          <section key={r} aria-label={titres[r]}>
            <h3 style={TITRE_RUBRIQUE}>{titres[r]}</h3>
            <div style={grille}>{l.map(apercu)}</div>
          </section>
        );
      })}
      <div role="status" style={!trouvees.length && !montreTemplate ? { ...TITRE_RUBRIQUE, textAlign: 'center' } : undefined}>{!trouvees.length && !montreTemplate ? tr('Aucun résultat') : ''}</div>
      {montreTemplate && (<>
        <h3 style={TITRE_RUBRIQUE}>{tr('Ou une carte template')}</h3>
        {template}
      </>)}
    </>
  );
}

/* La feuille d'AJOUT, commune aux vues personnalisées et aux Favoris.
 * Deux entrées comme Home Assistant : « Par entité » (on choisit l'appareil,
 * puis on VOIT les cartes qu'il accepte) et « Par carte » (la bibliothèque :
 * on choisit un dessin, puis l'entité qui ira dedans). Elle sert aussi à
 * CHANGER une carte posée : on lui passe l'entrée à remplacer. */
function CarteAjoutSheet({ hass, onClose, onPose, remplace = null }) {
  const [onglet, setOnglet] = useState('entite');
  const [pick, setPick] = useState(remplace ? (typeof remplace === 'string' ? remplace : remplace.id) : null);
  // Carte choisie AVANT son entité (galerie) : on attend alors l'entité.
  const [carteAttente, setCarteAttente] = useState(null);
  const dc = useDomainCards(hass);
  const tab = (id, lbl) => (
    <button onClick={() => { setOnglet(id); setPick(null); setCarteAttente(null); }} style={{ flex: 1, padding: '10px 8px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700, background: onglet === id ? 'var(--o-accent-fond)' : 'transparent', color: onglet === id ? '#fff' : 'var(--o-text2)' }}>{lbl}</button>
  );
  const grille = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: 10 };
  return (
    <BottomSheet onClose={onClose} onglets>
      {close => (<>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <NomFeuille><span style={{ flex: 1, minWidth: 0, fontSize: 19, fontWeight: 700 }}>{remplace ? tr('Changer la carte') : tr('Ajouter une carte')}</span></NomFeuille>
          <CroixFeuille />
        </div>
        {carteAttente ? (<>
          {/* Carte choisie dans la galerie : reste à dire QUELLE entité. */}
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{tr('Quelle entité pour cette carte ?')}</div>
          <EntPicker hass={hass} exclude={[]} domaines={CV_DOMAINES[carteAttente] || null} autoFocus
            onPick={(id) => { onPose(carteAttente === 'compacte' ? id : { t: carteAttente, id }); close(); }} />
          <button onClick={() => setCarteAttente(null)} style={{ marginTop: 12, padding: '8px 14px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s1)', color: 'var(--o-text2)', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>{tr('Annuler')}</button>
        </>) : pick ? (() => {
          /* Entité choisie : on MONTRE les cartes qu'elle accepte, au vrai
           * gabarit et avec ses vraies valeurs. */
          const st = hass && hass.states ? hass.states[pick] : null;
          const actuel = remplace ? cvTypeDe(remplace) : null;
          return (
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{tr('Quelle carte pour {nom} ?', { nom: cvName(st, pick) })}</div>
              <div style={grille}>
                {cvTypesPour(pick).map(t => (
                  <CarteApercu key={t} lbl={CV_TYPE_NOMS()[t]} hass={hass} dc={dc} actif={actuel ? t === actuel : false}
                    x={remplace ? cvRetype(remplace, t) : t === 'compacte' ? pick : { t, id: pick }}
                    onClick={() => { onPose(remplace ? cvRetype(remplace, t) : (t === 'compacte' ? pick : { t, id: pick })); close(); }} />
                ))}
              </div>
              {!remplace && <button onClick={() => setPick(null)} style={{ marginTop: 12, padding: '8px 14px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s1)', color: 'var(--o-text2)', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>{tr('Annuler')}</button>}
            </div>
          );
        })() : (<>
          {!remplace && <div style={{ display: 'flex', gap: 6, padding: 4, borderRadius: 14, background: 'var(--o-s2)', marginBottom: 14 }}>{tab('entite', tr('Par entité'))}{tab('carte', tr('Par carte'))}</div>}
          {onglet === 'entite' ? (<>
            <EntPicker hass={hass} exclude={[]} onPick={(id) => setPick(id)} autoFocus />
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 10 }}>{tr('Choisissez une entité : les cartes qu’elle accepte s’affichent ensuite.')}</div>
          </>) : (<>
            <Galerie hass={hass} dc={dc} grille={grille} onChoisir={(c) => { if (c.seule) { onPose({ t: c.t, id: c.t + ':' + Date.now() }); close(); } else setCarteAttente(c.t); }}
              template={<TplForm hass={hass} onAdd={(t) => { onPose(t); close(); }} />} />
          </>)}
        </>)}
      </>)}
    </BottomSheet>
  );
}

/* La FICHE d'une carte posée (06/10), partagée par les vues personnalisées et
 * les favoris de l'Accueil. Elle reprend celle des vues de la maison, avec ce
 * qui a du sens ici : le dessin, la taille, la largeur, le retrait.
 *
 * Partagée et non recopiée : deux mécaniques pour un même geste finissent par
 * diverger — c'est exactement ce qu'on vient de corriger en donnant la tuile
 * des vues de la maison aux vues personnalisées. */
function FicheCarte({ x, nom, sous, onTaille, onLargeur, onChanger, onRetirer, onClose, hass = null, onNom = null, onRelire = null, cle = null }) {
  const compacte = cvRowsDe(x) === 1;
  /* « Modifier » offre la même chose qu'ailleurs (24/12, audit des utilisateurs, U13 ; ADR 0418) : la carte d'une entité ouvre la
   * feuille des pièces — le nom, l'icône, la pièce —, plus « Changer la carte ». Une horloge, une rangée de pastilles ou une
   * carte template n'ont pas d'entité à renommer : elles gardent la petite fiche. `onNom(x, f)` : l'appelant range le nom ;
   * `cle` : la clé où vivent ses entrées, quand elles sont à ce profil — le nom peut alors valoir pour toutes les vues. */
  const id = cvId(x);
  if (onNom && !cvEstTpl(x) && String(id).includes('.')) {
    const ed = {
      ou: cle ? { cle, scope: cvKey(x) } : null,
      labelOf: () => x.nom || null, rename: (_, n) => onNom(x, (y) => cvAvecNom(y, n)), rafraichir: onRelire,
      remove: () => onRetirer(x), estCompact: () => compacte, basculerCompact: () => onTaille(x), estLarge: () => cvW(x) === 2, basculerLarge: () => onLargeur(x),
    };
    const origine = cvName(hass && hass.states && hass.states[id], id);
    return <CardEditSheet ed={ed} id={id} nom={x.nom || origine} origine={origine} hass={hass} onClose={onClose} onChanger={(n) => onChanger(cvAvecNom(x, n))} />;
  }
  return (
    <BottomSheet onClose={onClose}>
      {close => (<>
        <TitreFeuille style={{ fontSize: 19, fontWeight: 700 }} marge={4}>{nom}</TitreFeuille>
        {sous && <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', marginBottom: 14 }}>{sous}</div>}

        <FicheRangee premiere titre={tr('Carte compacte')} desc={tr('Une rangée au lieu de deux : icône, nom, état et le contrôle.')}
          droite={<RmBascule on={compacte} nom={tr('Carte compacte')} onToggle={() => onTaille(x)} couleur="var(--o-accent)" />} />

        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text1)', opacity: .78, margin: '18px 0 8px' }}>{tr('Largeur')}</div>
        <Segment grandir value={cvW(x) === 2} onChange={() => onLargeur(x)} label={tr('Largeur')}
          options={[{ id: false, label: tr('Simple') }, { id: true, label: tr('Double') }]} />
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', margin: '6px 2px 0' }}>{tr('Double : la carte prend deux emplacements côte à côte.')}</div>

        <div style={{ display: 'flex', gap: 8, marginTop: 20, flexWrap: 'wrap' }}>
          <button onClick={() => { close(); onChanger(x); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '11px 14px', borderRadius: 14, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'var(--o-s1)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-text1)' }}>
            <Fi i="pencil" size={12} />{cvTypeDe(x) === 'chips' ? tr('Composer les pastilles') : tr('Changer la carte')}</button>
          <button onClick={() => { onRetirer(x); close(); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '11px 14px', borderRadius: 14, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'rgba(var(--o-bad-rgb),.12)', border: '1px solid rgba(var(--o-bad-rgb),.45)', color: 'var(--o-bad)' }}>
            <Fi i="cross-small" size={12} />{tr('Supprimer')}</button>
        </div>
        <CroixFeuille />
      </>)}
    </BottomSheet>
  );
}

export { ChipsEditSheet, CarteAjoutSheet, FicheCarte, CV_GALERIE, RUBRIQUES };
