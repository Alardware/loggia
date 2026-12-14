/* ── La feuille de l'agenda (maquettes du 02/10) ─────────────────────────────
 *
 * Ouverte par la carte du rail (`agendarail.jsx`) : deux colonnes sur
 * l'ordinateur — le mini-mois et les agendas à gauche, Mois, Semaine, Jour —,
 * une liste au téléphone. Son propre module, chargé à la demande
 * (`lazyRecharge`, App.jsx) depuis le chantier Prises : l'Accueil n'en montre
 * rien, et le démarrage n'avait plus la place de la porter
 * (tests/lot14_chargement.test.mjs). Son code n'a pas changé en passant ici.
 * Le mois teinte les jours fériés (un calendrier de l'intégration Holiday, reconnu à sa plateforme) et les jours de vacances (le
 * « Calendrier des vacances » choisi ici, sous les agendas ; vide par défaut) — lot E, ADR 0407, C8.
 */
import { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import { lazyRecharge } from './recharge.js';
import { tr, trN, locale, comparerTextes } from './i18n.js';
import { BottomSheet, Fi, CroixFeuille, NomFeuille, DESSIN_CROIX, CROIX, ListeChoix } from './ui.jsx';
import { cfgVal, cfgSet, compteOrdinaire, LOGGIA_INDEX } from './state.js';
import { cleJour, jourDeCle, moisPlus, joursAgenda, comptesParJour, evenementsDuJour, traverseJour, bornesDuJour, plageDeLaSemaine } from './agenda.js';
import { peut } from './actions.js';
import { majuscule, calDe, nomDuCalendrier, teinteAgenda, calendriersDeLaMaison, lire, BandeJours, LigneEvenement, AUCUN_EVENEMENT } from './agendarail.jsx';
import { lireCouleur, contraste, composer, ajuster, versHex, SEUILS } from './contraste.js';
// Les libellés de la feuille à l'étiquette commune, en casse de phrase (audit du 10/12, H1, H3).
import { etiquette } from './styles.js';
// Le formulaire d'un rendez-vous, chargé quand on l'ouvre (chantier Volets, la borne du démarrage).
const NouvelEvenement = lazyRecharge(() => import('./formevenement.jsx').then(m => ({ default: m.NouvelEvenement })));

/* Les jours fériés et les vacances du mois (lot E, ADR 0407, C8) : la clé du réglage est celle que lit la ligne « demain »
 * (`CLE_VACANCES`, demain.js — tests/lote_journal_demain.test.mjs les tient égales). Une table : calendrier → genre. */
const CLE_VACANCES = 'loggia_cal_vacances';
const TEINTES_JOUR = { ferie: 'var(--o-purple-rgb)', vacances: 'var(--o-orange-rgb)' };
export function genresDesCalendriers(hass, vacances = cfgVal(CLE_VACANCES, null)) {
  const em = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta;
  const out = new Map();
  for (const id of calendriersDeLaMaison(hass)) {
    const m = em ? em.get(id) : null;
    if (m && m.platform === 'holiday' && !m.hidden && !m.disabled) out.set(id, 'ferie');
  }
  if (typeof vacances === 'string' && vacances && !out.has(vacances)) out.set(vacances, 'vacances');
  return out;
}
/** Le genre d'un jour du mois : 'ferie' avant 'vacances', d'après les calendriers qui en portent un événement ; null sinon. */
export function genreDuJour(evts, jour, genres) {
  let g = null;
  for (const e of evenementsDuJour(evts, jour)) {
    const x = genres.get(calDe(e) || '');
    if (x === 'ferie') return 'ferie';
    if (x) g = x;
  }
  return g;
}

/* Le choix du calendrier des vacances, sous les agendas : un réglage de la maison (un administrateur), jamais deviné d'après un
 * nom. Vide : pas de ligne « Vacances » ni de teinte. */
function ChoixVacances({ hass, cals }) {
  const [choisi, setChoisi] = useState(() => cfgVal(CLE_VACANCES, null) || '');
  if (compteOrdinaire(hass)) return null;
  const options = [{ id: '', label: tr('Aucun') }, ...cals.filter(c => c.id && genresDesCalendriers(hass, null).get(c.id) !== 'ferie').map(c => ({ id: c.id, label: c.nom }))];
  if (options.length < 2) return null;
  const poser = (v) => { setChoisi(v); cfgSet({ [CLE_VACANCES]: v || null }); };
  return <ListeChoix label={tr('Calendrier des vacances')} value={choisi} onChange={poser} options={options} />;
}

/* LA GRILLE COUVRE LES VINGT-QUATRE HEURES (08/10). Elle allait de 6 h à 23 h :
 * un poste de nuit de 21 h 30 à 5 h 39 n'avait donc NULLE PART où se dessiner
 * le matin, et se faisait couper le soir à 23 h. Une maison ne dort pas de
 * 23 h à 6 h, et qui travaille la nuit n'a rien à lire dans un agenda qui
 * s'arrête au soir. La zone défile déjà ; elle s'ouvre sur une heure utile
 * plutôt que sur minuit (`HEURE_OUVERTURE`). */
const H0 = 0;          // la journée montrée commence à minuit
const H1 = 24;         // et finit à minuit le lendemain
const HEURE_OUVERTURE = 7;  // ce qu'on voit en ouvrant, à défaut de l'heure courante
const PAS_H = 48;      // hauteur d'une heure, en pixels

/* L'ENCRE D'UN BLOC D'AGENDA (audit du 12/11, lot 4, E25). Le texte était blanc sur la teinte pleine de l'agenda : 1,9 pour 1
 * sur l'orange, 2 sur le cyan, 2,1 sur le vert — et aucune des six teintes ne tient 4,5 en blanc. L'encre se tire de la teinte
 * elle-même, assombrie du plus petit pas qui tient le seuil WCAG ; le blanc reste là où il le tient. Le bloc est posé à 92 %
 * sur la feuille : on mesure contre la feuille sombre ET la claire (les fonds de `lisibleSurLavis`, contraste.js). Six teintes
 * fixes (`teinteAgenda`) : le calcul se fait une fois chacune. */
const FONDS_FEUILLE = [[18, 24, 36], [242, 244, 247]];
const BLANC = [255, 255, 255];
const ENCRES = new Map();
export function encreSurTeinte(rgb) {
  if (ENCRES.has(rgb)) return ENCRES.get(rgb);
  const c = lireCouleur('rgb(' + rgb + ')');
  let encre = '#fff';
  if (c) {
    const fonds = FONDS_FEUILLE.map(f => composer(f, [c[0], c[1], c[2], 0.92]));
    if (!fonds.every(f => contraste(BLANC, f) >= SEUILS.wcag)) encre = versHex(ajuster(c.slice(0, 3), fonds, SEUILS.wcag, -1));
  }
  ENCRES.set(rgb, encre);
  return encre;
}

/* DEUX RENDEZ-VOUS À LA MÊME HEURE SE PARTAGENT LA COLONNE (audit du 12/11, lot 4, E27). Chacun prenait toute la largeur :
 * le second se posait sur le premier et le cachait. Comme dans un agenda d'ordinateur, les blocs qui se touchent de proche
 * en proche forment un groupe ; chacun y prend la première voie libre, et le groupe se partage en autant de voies qu'il lui
 * en a fallu. `blocs` : `[{ y, h }]`, en pixels — la hauteur DESSINÉE, plancher compris : deux blocs courts qui se
 * recouvrent à l'écran se recouvrent, quoi que disent leurs heures. Rend `[{ voie, voies }]`, dans l'ordre reçu. */
export function voiesDesBlocs(blocs) {
  const out = blocs.map(() => ({ voie: 0, voies: 1 }));
  const ordre = blocs.map((_, i) => i).sort((a, b) => blocs[a].y - blocs[b].y || a - b);
  let groupe = [], fins = [], finGroupe = -Infinity;
  const clore = () => { for (const i of groupe) out[i].voies = fins.length; groupe = []; fins = []; };
  for (const i of ordre) {
    const { y, h } = blocs[i];
    if (y >= finGroupe) clore();
    let v = fins.findIndex(fin => y >= fin);
    if (v < 0) { v = fins.length; fins.push(0); }
    fins[v] = y + h;
    out[i].voie = v;
    groupe.push(i);
    finGroupe = Math.max(finGroupe, y + h);
  }
  clore();
  return out;
}

const lundiDe = (d) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); x.setHours(0, 0, 0, 0); return x; };
const ajoute = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function FeuilleAgenda({ hass = null, evenements = null, jourChoisi = null, onChoisirJour = null, onClose = null, large = false, onPlage = null, onChange = null }) {
  const evts = Array.isArray(evenements) ? evenements : AUCUN_EVENEMENT; // le repli constant de la carte (audit du 12/11, lot 5b)
  // Le jour de base suit la date, comme la carte du rail (audit du 12/11, B14) : la feuille laissée ouverte passé minuit.
  const jourAuj = new Date().toDateString();
  const base = useMemo(() => new Date(jourAuj), [jourAuj]);
  const choisi = jourChoisi || cleJour(base);
  /* La feuille RELIT la clé au lieu de la chercher dans les sept jours du rail.
   * Avec `find`, toute date hors de ces sept jours retombait sur aujourd'hui :
   * les flèches changeaient bien la clé, le rendu suivant la refusait, et plus
   * rien ne défilait — « je ne peux pas faire défiler les jours et mois avec
   * les flèches ». La clé s'écrit `année-mois-jour`, le mois comptant de 0
   * (`cleJour`) ; une clé illisible ramène à aujourd'hui. */
  const jourSel = useMemo(() => jourDeCle(choisi) || base, [base, choisi]);

  /* LES AGENDAS DE LA MAISON, pas ceux qui ont un rendez-vous cette semaine
   * (08/10). La liste se construisait à partir des ÉVÉNEMENTS trouvés : un
   * agenda vide sur la période affichée n'apparaissait pas, et un agenda
   * toujours vide n'existait jamais. « Pourquoi dans le calendrier j'en ai
   * qu'un seul alors que sur HAOS j'en ai 4 » — il en avait bien quatre, et
   * Loggia les lisait tous ; seul celui qui avait cinq rendez-vous cette
   * semaine-là se montrait. Les trois autres étaient vides, donc invisibles,
   * donc impossibles à cocher ou décocher.
   *
   * On part donc des entités `calendar.*`, et le compte de la période s'y
   * ajoute — zéro quand il n'y a rien. Un calendrier qui porte un événement
   * sans plus figurer dans les états (retiré pendant la session) garde quand
   * même sa ligne : sinon ses rendez-vous resteraient à l'écran sans moyen de
   * les éteindre.
   *
   * La case à cocher les éteint à l'écran — elle ne touche à rien chez Home
   * Assistant.
   *
   * `hass` suffit à relire la liste (audit du 12/11, lot 5b) : Home Assistant REMPLACE son objet à chaque changement, un
   * agenda ajouté ou retiré compris. Le nombre d'entités, en plus, ne déclenchait rien que `hass` n'ait déjà déclenché. */
  const cals = useMemo(() => {
    const m = new Map();
    for (const id of calendriersDeLaMaison(hass)) m.set(id, { id, nom: nomDuCalendrier(id, hass), rgb: teinteAgenda(id), n: 0 });
    for (const e of evts) {
      const id = calDe(e) || '';
      if (!m.has(id)) m.set(id, { id, nom: nomDuCalendrier(id, hass), rgb: teinteAgenda(id), n: 0 });
      m.get(id).n += 1;
    }
    return [...m.values()].sort((a, b) => comparerTextes(a.nom, b.nom));
  }, [evts, hass]);
  const [eteints, setEteints] = useState(() => new Set());
  const basculer = (id) => setEteints(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const visibles = useMemo(() => evts.filter(e => !eteints.has(calDe(e) || '')), [evts, eteints]);

  const [vue, setVue] = useState('semaine');
  /* La vue MOIS demande sa propre plage. Le rail n'en charge que sept jours —
   * c'est tout ce que sa carte montre — et le mois ressortait donc presque
   * vide : « ici il n'y a pas le texte ». On demande le mois entier, et on
   * rend la plage courte en repartant. */
  /* La plage se calcule DEHORS : une expression dans un tableau de dépendances
   * se recalcule à chaque rendu sans que React puisse la comparer. */
  const plageMois = useMemo(() => {
    const d = new Date(jourSel.getFullYear(), jourSel.getMonth(), 1);
    const f = new Date(jourSel.getFullYear(), jourSel.getMonth() + 1, 1);
    d.setDate(d.getDate() - 7);
    f.setDate(f.getDate() + 7);
    return { debut: d, fin: f };
  }, [jourSel]);
  /* SEMAINE ET JOUR DEMANDENT AUSSI LEUR PLAGE (18/10). Elles retombaient sur
   * les sept jours du rail, comptés à partir d'AUJOURD'HUI : un dimanche, la
   * semaine montrée n'avait que son dernier jour de lu — « onglet Semaine ne
   * m'affiche pas tout, alors que Mois si ; Jour idem ». Le jour se lit dans
   * sa semaine : passer de Jour à Semaine ne relit rien. */
  const plageVue = useMemo(() => plageDeLaSemaine(jourSel), [jourSel]);
  useEffect(() => {
    if (!onPlage) return undefined;
    onPlage(vue === 'mois' ? plageMois : plageVue);
    return () => onPlage(null);
  }, [vue, plageMois, plageVue, onPlage]);
  const [ouvert, setOuvert] = useState(null);           // l'événement dont la fiche est ouverte
  const [nouveau, setNouveau] = useState(false);
  /* Les agendas qui acceptent qu'on y écrive. Un flux d'anniversaires ou un
   * abonnement iCal n'a pas de quoi : sans ce filtre, le bouton ouvrirait un
   * formulaire condamné d'avance. */
  const ecrivables = useMemo(() => cals.map(c => c.id).filter(id => peut(hass, id, 'creer_evenement')), [cals, hass]);

  const allerA = (k) => { if (onChoisirJour) onChoisirJour(k); setOuvert(null); };
  /* Un mois se franchit en MOIS, pas en trente jours : depuis le 31 janvier,
   * trente jours tombent le 2 mars et février serait sauté. Le jour du mois se
   * ramène au dernier existant — du 31 mars au 28 février, pas au 3 mars. */
  const bouger = (sens) => allerA(cleJour(vue === 'mois' ? moisPlus(jourSel, sens) : ajoute(jourSel, sens * (vue === 'jour' ? 1 : 7))));

  // Les jours fériés et les vacances du mois (C8) : quels calendriers en portent.
  const genres = genresDesCalendriers(hass);
  const commun = { hass, evts: visibles, jourSel, choisi, allerA, vue, setVue, bouger, cals, eteints, basculer,
    ouvert, setOuvert, onClose, ecrivables, nouveau, setNouveau, onChange, genres };
  return large ? <FeuilleLarge {...commun} /> : <FeuilleEtroite {...commun} />;
}

/* ──────────── La feuille d'ORDINATEUR (1b) : deux colonnes ──────────── */

function FeuilleLarge({ hass, evts, jourSel, allerA, vue, setVue, bouger, cals, eteints, basculer, ouvert, setOuvert, onClose, ecrivables, nouveau, setNouveau, onChange, genres }) {
  /* LA GRILLE S'OUVRE SUR UNE HEURE UTILE. Elle court maintenant de minuit à
   * minuit : sans cela on l'ouvrirait sur 3 h du matin, où il ne se passe
   * rien. On vise l'heure courante, une heure plus tôt pour garder du
   * contexte, et jamais plus bas que 7 h. UNE SEULE fois, à l'ouverture :
   * refaire le calcul à chaque rendu annulerait le geste de celui qui lit. */
  const zone = useRef(null);
  const placee = useRef(false);
  useEffect(() => {
    if (placee.current || vue === 'mois' || !zone.current) return;
    placee.current = true;
    const h = Math.min(Math.max(new Date().getHours() - 1, 0), HEURE_OUVERTURE);
    zone.current.scrollTop = h * PAS_H;
  }, [vue]);
  const lundi = lundiDe(jourSel);
  const colonnes = vue === 'jour' ? [jourSel] : Array.from({ length: 7 }, (_, i) => ajoute(lundi, i));
  const titre = vue === 'mois'
    ? majuscule(jourSel.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))
    : vue === 'jour'
      ? majuscule(jourSel.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))
      : ajoute(lundi, 0).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' – ' + ajoute(lundi, 6).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

  return (
    <BottomSheet large opaque onClose={onClose}>
      {() => (
        <div style={{ display: 'grid', gridTemplateColumns: '248px minmax(0,1fr)', gap: 0, margin: '0 -8px' }}>
          {/* Fond OPAQUE, comme la grille : à travers le verre de la feuille,
            * on lisait les cartes de l'Accueil sous le mois et les agendas. */}
          <aside style={{ padding: '4px 16px 10px 8px', borderRight: '1px solid var(--o-bd2)', background: 'transparent', display: 'flex', flexDirection: 'column', gap: 22 }}>
            <MiniMois jourSel={jourSel} evts={evts} onChoisir={allerA} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ ...etiquette(), padding: '0 4px 6px' }}>{tr('Mes agendas')}</div>
              {cals.map(c => {
                const on = !eteints.has(c.id);
                return (
                  <button key={c.id} type="button" onClick={() => basculer(c.id)} aria-pressed={on}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 36, padding: '0 6px', borderRadius: 10, border: 'none', background: 'none', color: 'var(--o-text1)', font: 'inherit', fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left' }}>
                    <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: 5, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid rgba(' + c.rgb + ',1)', background: on ? 'rgba(' + c.rgb + ',1)' : 'transparent', color: encreSurTeinte(c.rgb) }}>
                      {on && <Fi i="check" size={9} />}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: on ? 1 : .5 }}>{c.nom}</span>
                    <span style={{ fontSize: 11, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>{c.n}</span>
                  </button>
                );
              })}
            </div>
            <ChoixVacances hass={hass} cals={cals} />
          </aside>

          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <NomFeuille>
              <EnTete titre={titre} vue={vue} setVue={setVue} bouger={bouger} allerA={allerA} large croix={<CroixFeuille />}
                onNouveau={ecrivables.length ? () => setNouveau(true) : null} />
            </NomFeuille>
            {nouveau && (
              <Suspense fallback={null}><NouvelEvenement hass={hass} cals={ecrivables} jour={jourSel}
                onClose={() => setNouveau(false)} onFait={() => { setNouveau(false); if (onChange) onChange(); }} /></Suspense>
            )}
            {/* Une HAUTEUR FIXE, quelle que soit la vue : « quand je passe en
              * mois ça change la taille, la taille ne doit pas changer ». La
              * semaine défile dans sa zone, le mois tient dans la sienne — et
              * la feuille, elle, ne bouge plus. */}
            {/* `overscrollBehavior: contain` : « quand je suis sur le planning
              * l'arrière-plan suit aussi le mouvement, c'est pénible ». Arrivé
              * en bout de course, le navigateur passait la molette à la page
              * derrière la feuille. Le défilement s'arrête désormais ici. */}
            <div ref={zone} style={{ height: 596, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', background: 'transparent' }}>
              {vue === 'mois'
                ? <GrilleMois jourSel={jourSel} evts={evts} hass={hass} onChoisir={allerA} genres={genres} />
                : <GrilleHeures colonnes={colonnes} evts={evts} hass={hass} ouvert={ouvert} setOuvert={setOuvert} onChoisir={allerA} jourSel={jourSel} onChange={onChange} />}
            </div>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

/* ──────────── La feuille de TÉLÉPHONE (2b) : une colonne ──────────── */

function FeuilleEtroite({ hass, evts, jourSel, choisi, allerA, vue, setVue, bouger, onClose, ecrivables, nouveau, setNouveau, onChange, cals, genres }) {
  /* La bande suit le jour CHOISI, comme les sept colonnes de l'ordinateur.
   * Figée sur les sept jours à partir d'aujourd'hui, elle ne bougeait pas d'un
   * pouce quand on avançait d'une semaine, et le titre non plus — « je ne peux
   * pas faire défiler les jours et mois avec les flèches ». */
  const lundi = useMemo(() => lundiDe(jourSel), [jourSel]);
  const jours = useMemo(() => Array.from({ length: 7 }, (_, i) => ajoute(lundi, i)), [lundi]);
  const compte = useMemo(() => comptesParJour(evts, jours), [evts, jours]);
  /* Le titre dit ce que la vue montre : le mois, ou la semaine affichée */
  const titre = vue === 'mois'
    ? majuscule(jourSel.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))
    : ajoute(lundi, 0).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) + ' – ' + ajoute(lundi, 6).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

  return (
    <BottomSheet onClose={onClose}>
      {() => (<>
        <NomFeuille>
          <EnTete titre={titre} vue={vue} setVue={setVue} bouger={bouger} allerA={allerA} croix={<CroixFeuille />}
            onNouveau={ecrivables.length ? () => setNouveau(true) : null} />
        </NomFeuille>
        {nouveau && (
          <Suspense fallback={null}><NouvelEvenement hass={hass} cals={ecrivables} jour={jourSel}
            onClose={() => setNouveau(false)} onFait={() => { setNouveau(false); if (onChange) onChange(); }} /></Suspense>
        )}
        {/* Même garde qu'au large : le défilement s'arrête dans la feuille. */}
        <div style={{ height: '58vh', overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {/* AU TELEPHONE, UNE LISTE PLUTOT QU'UNE GRILLE (08/10).
          *
          * « En semaines n'affiche pas tout, en mois je n'ai que des points,
          * pas d'infos. » La vue semaine posait une grille d'heures sur le
          * SEUL jour choisi — sept colonnes sur 375 px ne se lisent pas, mais
          * n'en montrer qu'une cachait six jours derriere un onglet qui
          * s'appelle « Semaine ». Et la grille du mois n'avait rien dessous
          * pour dire ce que ses points sont.
          *
          * Les deux montrent desormais la liste de ce qu'elles couvrent : la
          * semaine entiere, ou le jour qu'on vient de toucher dans la grille. */}
        {vue === 'mois'
          ? (<>
            <GrilleMois jourSel={jourSel} evts={evts} hass={hass} onChoisir={allerA} compacte genres={genres} />
            <ListeJours jours={[jourSel]} evts={evts} hass={hass} />
          </>)
          : (<>
            <BandeJours jours={jours} compte={compte} choisi={choisi} onChoisir={allerA} grand />
            <ListeJours jours={jours} evts={evts} hass={hass} onChoisir={allerA} />
          </>)}
        </div>
        {/* Au téléphone, le choix du calendrier des vacances sous la liste, comme sous les agendas à l'ordinateur (C8). */}
        <div style={{ paddingTop: 10 }}><ChoixVacances hass={hass} cals={cals} /></div>
      </>)}
    </BottomSheet>
  );
}

/**
 * LES EVENEMENTS DE PLUSIEURS JOURS, groupes par jour.
 *
 * Ce que le telephone montre a la place d'une grille d'heures : sept colonnes
 * sur 375 px ne se lisent pas, et n'en montrer qu'UNE — ce qu'on faisait —
 * cachait six jours derriere un onglet qui s'appelle « Semaine ».
 *
 * Un jour sans rien ne prend pas de place. Si la periode entiere est vide, on
 * le dit une fois.
 */
function ListeJours({ jours, evts, hass, onChoisir = null }) {
  const l = locale();
  const blocs = (jours || [])
    .map(j => ({ j, items: evenementsDuJour(evts, j).map(e => lire(e, hass)) }))
    .filter(b => b.items.length);
  if (!blocs.length) {
    return <div style={{ padding: '22px 2px', fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('rien')}</div>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '14px 2px 8px' }}>
      {blocs.map(({ j, items }) => (
        <div key={cleJour(j)}>
          <div style={{ ...etiquette(), marginBottom: 8 }}>
            {majuscule(j.toLocaleDateString(l, { weekday: 'long', day: 'numeric', month: 'long' }))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {items.map(e => <LigneEvenement key={e.cle} e={e} onClick={onChoisir ? () => onChoisir(cleJour(j)) : null} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ──────────── Les morceaux communs ──────────── */

/* La croix arrive en PROPRIETE, et non depuis l'interieur : le controle des
 * feuilles la cherche litteralement dans le bloc de chaque `BottomSheet`,
 * et il a raison de ne pas voir a travers un composant. Le NOM suit le meme
 * chemin (audit du 03/10) : `NomFeuille`, pose autour de l'en-tete dans ce
 * bloc, lui passe l'id de la feuille en `id`, et le titre le porte. */
function EnTete({ titre, vue, setVue, bouger, allerA, large = false, croix = null, onNouveau = null, id: idTitre = null }) {
  const rond = (n) => ({ width: 36, height: 36, borderRadius: '50%', border: 'none', background: 'var(--o-s1)', color: 'var(--o-text1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginLeft: n });
  const VUES = large ? [['mois', tr('Mois')], ['semaine', tr('Semaine')], ['jour', tr('Jour')]] : [['semaine', tr('Semaine')], ['mois', tr('Mois')]];

  const titreDOM = (
    <div id={idTitre || undefined} style={{ fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: large ? 30 : 26, fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{titre}</div>
  );
  const aujourdhui = (
    <button type="button" onClick={() => allerA(cleJour(new Date()))}
      style={{ height: 28, padding: '0 11px', borderRadius: 999, border: 'none', background: 'rgba(var(--o-accent-rgb),.18)', color: 'var(--o-accent-soft)', font: 'inherit', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>{tr('Aujourd’hui')}</button>
  );
  const fleches = (
    <>
      <button type="button" onClick={() => bouger(-1)} aria-label={tr('Précédent')} style={rond(0)}><Fi i="angle-left" size={15} /></button>
      <button type="button" onClick={() => bouger(1)} aria-label={tr('Suivant')} style={rond(0)}><Fi i="angle-right" size={15} /></button>
    </>
  );
  /* Au TÉLÉPHONE le groupe prend la place qui reste et ses deux puces la
   * partagent : « Settimana » et « Miesiąc » sont bien plus longs que
   * « Semaine », et une largeur figée déborderait sur un écran de 320 px. */
  const vues = (
    <div style={{ display: 'flex', gap: 2, padding: 3, borderRadius: 12, background: 'var(--o-well)', flexShrink: large ? 0 : 1, flexGrow: large ? 0 : 1, minWidth: 0 }}>
      {VUES.map(([id, nom]) => (
        <button key={id} type="button" onClick={() => setVue(id)} aria-pressed={vue === id}
          style={{ height: 32, padding: large ? '0 14px' : '0 10px', borderRadius: 10, border: 'none', background: vue === id ? 'var(--o-accent-fond)' : 'transparent', color: vue === id ? '#fff' : 'var(--o-text1)', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flex: large ? '0 0 auto' : '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{nom}</button>
      ))}
    </div>
  );
  /* « + Événement » n'apparaît que s'il existe un agenda OÙ ÉCRIRE : un flux
   * d'anniversaires ou un abonnement iCal n'accepte rien, et le bouton
   * ouvrirait un formulaire condamné d'avance. */
  /* Au TÉLÉPHONE, le mot ne tient pas : flèches, vues et bouton demandent 373 px
   * sur les 344 d'une feuille de 390, et cassent plus bas encore. Le bouton s'y
   * réduit donc à son « + » en accent plein, son nom porté par `aria-label`.
   * Le plein est `--o-accent-fond`, fait pour porter le blanc (audit du 12/11, lot 4, E25) : sur l'accent clair, 2,5 pour 1. */
  const nouveau = onNouveau ? (
    <button type="button" onClick={onNouveau} aria-label={tr('Nouvel événement')}
      style={{ height: 36, width: large ? undefined : 36, padding: large ? '0 14px' : 0, borderRadius: large ? 12 : '50%', border: 'none', background: 'var(--o-accent-fond)', color: '#fff', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, whiteSpace: 'nowrap', flexShrink: 0 }}>
      <Fi i="plus" size={large ? 12 : 14} />{large ? tr('Événement') : null}
    </button>
  ) : null;

  /* TÉLÉPHONE : deux rangées, jamais un repli au petit bonheur. Sur 390 px,
   * tout sur une ligne renvoyait la flèche « suivant » en tête de la deuxième
   * et la croix seule sur une troisième — « rien à faire glisser », et la
   * croix reste en dernier sur la ligne d'en-tête (celle du titre). */
  if (!large) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0 0 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {titreDOM}
          {aujourdhui}
          <div style={{ flex: 1 }} />
          {croix}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {fleches}
          <div style={{ flex: 1 }} />
          {vues}
          {nouveau}
        </div>
      </div>
    );
  }
  /* LES FLÈCHES AVANT LE TITRE (18/10). Posées après lui, elles suivaient sa
   * largeur — « Octobre 2026 », « 12 oct. – 18 oct. », « Dimanche 18 octobre »
   * — et sautaient à chaque vue : « les flèches ne sont pas fixes et bougent
   * avec la date, c'est pénible ». En tête, rien ne les pousse plus. */
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 2px 14px 18px', flexWrap: 'nowrap' }}>
      {aujourdhui}
      {fleches}
      {titreDOM}
      <div style={{ flex: 1 }} />
      {vues}
      {nouveau}
      {croix}
    </div>
  );
}

/** Le mini-mois de la colonne de gauche. */
function MiniMois({ jourSel, evts, onChoisir }) {
  // Même défaut, même remède (audit du 12/11, B14) : les jours connus suivent la date, pas le montage.
  const jourAuj = new Date().toDateString();
  const jours = useMemo(() => joursAgenda(new Date(jourAuj)), [jourAuj]);
  const connus = useMemo(() => new Set(jours.map(cleJour)), [jours]);
  const compte = useMemo(() => comptesParJour(evts, jours), [evts, jours]);
  const premier = new Date(jourSel.getFullYear(), jourSel.getMonth(), 1);
  const decalage = (premier.getDay() + 6) % 7;
  const auj = cleJour(new Date());
  const sel = cleJour(jourSel);
  const entetes = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'narrow' }));
  return (
    <div style={{ padding: 12, borderRadius: 16, background: 'var(--o-s2)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '0 2px 10px' }}>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{majuscule(jourSel.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 2, textAlign: 'center' }}>
        {entetes.map((l, i) => <span key={'e' + i} style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', paddingBottom: 4 }}>{l}</span>)}
        {Array.from({ length: 42 }, (_, i) => new Date(premier.getFullYear(), premier.getMonth(), 1 - decalage + i)).map(d => {
          const k = cleJour(d);
          const dehors = d.getMonth() !== jourSel.getMonth();
          const estSel = k === sel;
          return (
            <button key={k} type="button" onClick={() => onChoisir(k)}
              style={{ height: 28, borderRadius: 9, border: (!estSel && k === auj) ? '1px solid var(--o-accent-soft)' : '1px solid transparent',
                background: estSel ? 'var(--o-accent-fond)' : 'transparent', color: estSel ? '#fff' : 'var(--o-text1)',
                font: 'inherit', fontSize: 11.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums', cursor: 'pointer', opacity: dehors ? .38 : 1,
                position: 'relative' }}>
              {d.getDate()}
              {connus.has(k) && (compte[k] || 0) > 0 && !estSel && (
                <span aria-hidden="true" style={{ position: 'absolute', left: '50%', bottom: 2, transform: 'translateX(-50%)', width: 3, height: 3, borderRadius: '50%', background: 'var(--o-accent-soft)' }} />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** La grille des heures : une colonne par jour, les événements à leur place. */
function GrilleHeures({ colonnes, evts, hass, ouvert, setOuvert, onChoisir, jourSel = null, compacte = false, onChange = null }) {
  // Les libellés s'arrêtent à 23 h : « 24:00 » ne se dit pas, et minuit est
  // déjà la ligne du bas.
  const heures = Array.from({ length: H1 - H0 }, (_, i) => H0 + i);
  const haut = (d) => (d ? Math.max(0, (Math.min(H1, Math.max(H0, d.getHours() + d.getMinutes() / 60)) - H0) * PAS_H) : 0);
  const maintenant = new Date();
  const auj = cleJour(maintenant);
  const cols = 'repeat(' + colonnes.length + ',minmax(0,1fr))';

  return (
    <>
      {/* LES JOURS RESTENT EN HAUT (08/10). « Les jours en haut doivent être
        * fixes quand je descends, et non cachés. » Ils défilaient avec la
        * grille : passé huit heures de descente, on ne savait plus quelle
        * colonne était quel jour. Collés en haut de la zone qui défile, comme
        * dans un agenda d'ordinateur. Le fond est OPAQUE, sinon les heures
        * passent au travers. */}
      {!compacte && (
        <div style={{ position: 'sticky', top: 0, zIndex: 5, background: 'linear-gradient(var(--o-surfA), var(--o-surfA)), var(--o-bg)', borderBottom: '1px solid var(--o-bd2)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '56px ' + cols, gap: 0, padding: '0 18px 2px' }}>
          <div />
          {colonnes.map(d => {
            const k = cleJour(d);
            const sel = !!jourSel && k === cleJour(jourSel);
            const cejour = k === auj;
            return (
              /* EN-TÊTE À LA MANIÈRE D'UN AGENDA (08/10, captures de Google
               * Agenda à l'appui). Les jours étaient de grosses tuiles pleines
               * « Lun 5 » sur une ligne : elles mangeaient la hauteur et
               * pesaient plus que la grille qu'elles coiffent. Le jour part
               * au-dessus, en petit ; le chiffre dessous, dans une PASTILLE
               * RONDE qui ne se remplit que pour le jour choisi — aujourd'hui
               * garde son liseré. */
              <button key={k} type="button" onClick={() => onChoisir(k)}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: '6px 0 8px', borderRadius: 12,
                  border: 'none', background: 'none', color: 'var(--o-text1)', font: 'inherit', cursor: 'pointer' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: sel ? 'var(--o-accent)' : 'var(--o-text3)' }}>
                  {majuscule(d.toLocaleDateString(locale(), { weekday: 'short' }).replace('.', ''))}
                </span>
                <span style={{ width: 38, height: 38, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.02em',
                  border: (!sel && cejour) ? '1.5px solid var(--o-accent-soft)' : '1.5px solid transparent',
                  background: sel ? 'var(--o-accent-fond)' : 'transparent', color: sel ? '#fff' : 'var(--o-text1)' }}>{d.getDate()}</span>
              </button>
            );
          })}
        </div>
        {/* LA BANDE DES JOURNÉES ENTIÈRES, au-dessus des heures (08/10).
          * Elles se posaient DANS la grille, à l'heure zéro : « Repos — toute
          * la journée » recouvrait alors le début d'un poste de nuit, et son
          * propre titre se faisait couper. Une journée entière n'a pas
          * d'heure : sa place est en haut, avec les jours, comme dans tout
          * agenda. La bande ne paraît que s'il y en a. */}
        {(() => {
          const parJour = colonnes.map(d => (evts || []).filter(e => traverseJour(e, d) && e.start && e.start.date && !e.start.dateTime).map(e => lire(e, hass)));
          if (!parJour.some(l => l.length)) return null;
          return (
            <div style={{ display: 'grid', gridTemplateColumns: '56px ' + cols, gap: 0, padding: '0 18px 6px', borderTop: '1px solid var(--o-bd3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', paddingRight: 8, fontSize: 11, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('Jour')}</div>
              {parJour.map((liste, i) => (
                <div key={cleJour(colonnes[i])} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '4px 2px 0', borderLeft: '1px solid var(--o-bd3)', minHeight: 26 }}>
                  {liste.map(e => (
                    <button key={e.cle} type="button" onClick={setOuvert ? () => setOuvert(e) : undefined}
                      style={{ padding: '3px 8px', borderRadius: 6, border: 'none', background: 'rgba(' + e.rgb + ',.92)', color: encreSurTeinte(e.rgb), font: 'inherit', fontSize: 11.5, fontWeight: 700, textAlign: 'left', cursor: setOuvert ? 'pointer' : 'default', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {e.titre}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          );
        })()}
        </div>
      )}
      <div>
        {/* COLONNES JOINTIVES, séparées d'un trait (08/10). Elles étaient
          * espacées de 6 px, chacune dans son fond arrondi : la semaine se
          * lisait comme sept cartes plutôt que comme une grille d'heures. */}
        <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: '56px ' + cols, gap: 0, padding: compacte ? '10px 2px 0' : '10px 18px 0', height: (H1 - H0) * PAS_H + 30 }}>
          <div style={{ position: 'relative' }}>
            {heures.map(h => (
              <span key={h} style={{ position: 'absolute', right: 8, top: (h - H0) * PAS_H, transform: 'translateY(-50%)', fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>{String(h).padStart(2, '0')}:00</span>
            ))}
          </div>
          {colonnes.map((d, i) => {
            const k = cleJour(d);
            /* UNE GRILLE MONTRE DU TEMPS, pas des rendez-vous rangés par jour
             * de début : `traverseJour` rend aussi les postes de nuit venus de
             * la veille, et `bornesDuJour` les ramène aux heures qu'ils
             * occupent ICI — 0 pour ce qui a commencé hier, 24 pour ce qui
             * finit demain. Sans cela, « 21 h 30 → 5 h 39 » voyait sa fin
             * ramenée au même jour, donc AVANT son début : un rectangle de
             * 30 px, et rien le lendemain matin. */
            const duJour = (evts || []).filter(e => traverseJour(e, d))
              /* Les journées entières ont leur bande en haut : laissées ici,
               * elles se posaient à l'heure zéro et recouvraient le début
               * d'un poste de nuit. Au téléphone (`compacte`), il n'y a pas
               * de bande — elles restent dans la grille. */
              .filter(e => compacte || !(e.start && e.start.date && !e.start.dateTime))
              .map(e => ({ ...lire(e, hass), bornes: bornesDuJour(e, d) }))
              .sort((a, b) => (a.bornes ? a.bornes.debut : 0) - (b.bornes ? b.bornes.debut : 0));
            /* Passé la moitié de la semaine, la fiche n'a plus la place de
             * s'ouvrir à droite : elle passe à gauche, où il en reste. */
            const ficheAGauche = i > (colonnes.length - 1) / 2;
            /* Les blocs du jour, à leur place et à leur hauteur, puis leur voie : deux rendez-vous à la même heure se
             * partagent la colonne au lieu de se cacher (audit du 12/11, lot 4, E27). */
            const places = duJour.map(e => {
              const y = e.journee ? 0 : (e.bornes ? e.bornes.debut : 0) * PAS_H;
              const brut = e.journee ? 40 : ((e.bornes ? e.bornes.fin - e.bornes.debut : 0) * PAS_H);
              return { y, h: Math.max(24, brut) };
            });
            const voies = voiesDesBlocs(places);
            return (
              <div key={k} style={{ position: 'relative', background: k === auj ? 'rgba(var(--o-accent-rgb),.045)' : 'transparent', borderLeft: '1px solid var(--o-bd3)' }}>
                {heures.map(h => (
                  <div key={h} aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: (h - H0) * PAS_H, borderTop: '1px solid var(--o-bd3)' }} />
                ))}
                {duJour.map((e, j) => {
                  /* LE BLOC TIENT SUR LES BORNES DU JOUR, et jamais moins que
                   * ce que son texte demande. Deux lignes (titre + heures)
                   * réclament 40 px : padding 10, titre 15, écart 1, heures
                   * 13. En dessous, l'heure s'en va — elle se lit déjà dans la
                   * position du bloc — et le titre seul tient dans 24.
                   * Signalé le 08/10 : « c'est coupé », sur une capture où il
                   * ne restait du titre que le bas des lettres. */
                  const { y, h } = places[j];
                  const deuxLignes = h >= 40;
                  const estOuvert = !!(ouvert && ouvert.cle === e.cle);
                  // Seul à son heure : toute la largeur, comme avant ; sinon sa part, côte à côte (E27).
                  const { voie, voies: n } = voies[j];
                  const largeur = n > 1 ? { left: 'calc(' + (voie * 100 / n) + '% + 1px)', width: 'calc(' + (100 / n) + '% - 2px)' } : { left: 2, right: 2 };
                  return (
                    /* UN BLOC PLEIN, de la couleur de son agenda (08/10). Le
                     * fond était à 18 % d'opacité sous un liseré : de loin,
                     * tous les événements se ressemblaient et la couleur de
                     * l'agenda ne se lisait plus. Plein, c'est elle qu'on voit
                     * d'abord — et le texte prend l'encre que la teinte tient
                     * (`encreSurTeinte`, E25), au lieu d'un blanc à 2 pour 1. */
                    <div key={e.cle} style={{ position: 'absolute', ...largeur, top: y, height: h }}>
                      <button type="button" onClick={setOuvert ? () => setOuvert(estOuvert ? null : e) : undefined}
                        style={{ width: '100%', height: '100%', padding: deuxLignes ? '5px 8px' : '3px 8px', borderRadius: 6, border: 'none', background: 'rgba(' + e.rgb + ',.92)', color: encreSurTeinte(e.rgb), font: 'inherit', textAlign: 'left', cursor: setOuvert ? 'pointer' : 'default', overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', gap: 1, boxSizing: 'border-box', boxShadow: estOuvert ? '0 0 0 2px var(--o-bg2), 0 0 0 4px rgba(' + e.rgb + ',1)' : 'none' }}>
                        {/* `flexShrink: 0` : sans lui les deux lignes se
                          * compriment dans un bloc trop court et le texte
                          * sort de sa propre boîte — c'est ce qui coupait les
                          * lettres en deux. */}
                        <span style={{ flexShrink: 0, fontSize: 12, fontWeight: 700, lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.titre}</span>
                        {/* L'heure à pleine encre (E25) : à 85 %, elle retombait à 3,6 pour 1 ; sa taille la dit déjà seconde. */}
                        {deuxLignes && <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 500, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.plage}</span>}
                      </button>
                      {estOuvert && <FicheEvenement e={e} hass={hass} aGauche={ficheAGauche} onFermer={() => setOuvert(null)} onChange={onChange} />}
                    </div>
                  );
                })}
                {k === auj && maintenant.getHours() >= H0 && maintenant.getHours() <= H1 && (
                  <div aria-hidden="true" style={{ position: 'absolute', left: -3, right: 0, top: haut(maintenant), height: 2, background: 'var(--o-bad)', pointerEvents: 'none', zIndex: 4 }}>
                    <span style={{ position: 'absolute', left: -4, top: -4, width: 10, height: 10, borderRadius: '50%', background: 'var(--o-bad)' }} />
                  </div>
                )}
                {!duJour.length && colonnes.length === 1 && (
                  <div style={{ position: 'absolute', left: 3, right: 3, top: 12, padding: 14, borderRadius: 12, background: 'var(--o-s2)', fontSize: 12.5, color: 'var(--o-text2)' }}>{tr('Rien de prévu ce jour-là.')}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

// « Supprimer » armé : le rouge plein de la feuille d'un profil (parametres.jsx), par-dessus son dessin au repos.
const SUPPR_ARME = { background: 'var(--o-bad)', color: '#fff' };

/** La fiche d'un événement, posée à côté de lui. */
function FicheEvenement({ e, hass, onFermer, aGauche = false, onChange = null }) {
  const jourLong = e.debut ? majuscule(e.debut.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })) : '';
  const peutSupprimer = peut(hass, e.calId, 'supprimer_evenement') && e.uid;
  /* Supprimer se CONFIRME, attend la réponse, et dit un refus (audit du 12/11, B4). Il partait d'un seul toucher ; la fiche se
   * fermait avant la réponse, et un refus de Home Assistant n'était jamais dit — le rendez-vous restait là, sans un mot.
   * Supprimé, l'agenda se relit aussitôt (`onChange`) : il attendait le sondage du quart d'heure. */
  const [arme, setArme] = useState(false);
  const [enVol, setEnVol] = useState(false);
  const [erreur, setErreur] = useState(null);
  /* Armé, le bouton passe au rouge plein ; sans second appui, il se désarme seul au bout de 4 s — le geste de la feuille d'un
   * profil (audit du 12/11, lot 4, I2). Pas pendant l'envoi : la réponse le désarme, ou ferme la fiche. */
  useEffect(() => { if (!arme || enVol) return undefined; const t = setTimeout(() => setArme(false), 4000); return () => clearTimeout(t); }, [arme, enVol]);
  const supprimer = () => {
    if (!hass || !hass.callWS || enVol) return;
    if (!arme) { setArme(true); return; }
    setEnVol(true); setErreur(null);
    Promise.resolve(hass.callWS({ type: 'calendar/event/delete', entity_id: e.calId, uid: e.uid }))
      .then(() => { if (onChange) onChange(); onFermer(); },
        () => { setEnVol(false); setArme(false); setErreur(tr('Home Assistant a refusé.')); });
  };
  const ligne = (icone, texte) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}><Fi i={icone} size={13} color="var(--o-text3)" />{texte}</div>
  );
  return (
    /* LA FICHE S'OUVRE DU CÔTÉ OÙ IL Y A DE LA PLACE (08/10). Elle sortait
     * toujours à droite : sur les derniers jours de la semaine elle partait
     * 244 px hors de la feuille, qui se mettait alors à défiler
     * horizontalement — « c'est rogné ». */
    <div style={{ position: 'absolute', zIndex: 6, width: 280, top: 0, ...(aGauche ? { right: '100%', marginRight: 8 } : { left: '100%', marginLeft: 8 }), padding: 16, borderRadius: 18, background: 'var(--o-well0)', border: '1px solid var(--o-bd1)', boxShadow: 'var(--o-shadow-hover)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.25 }}>{e.titre}</div>
        {/* Le dessin de la croix commune (lot 5c, ADR 0374) ; son geste reste le sien : elle ferme cette fiche, pas la feuille. */}
        <button type="button" onClick={onFermer} aria-label={tr('Fermer')} className="o-doigt" style={DESSIN_CROIX}>{CROIX}</button>
      </div>
      <span style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: 'rgba(' + e.rgb + ',.16)', color: 'rgba(' + e.rgb + ',1)', fontSize: 11, fontWeight: 700 }}>
        <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />{e.calendrier}
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5, color: 'var(--o-text1)' }}>
        {ligne('calendar', jourLong)}
        {ligne('clock', e.plage + (e.duree ? ' · ' + e.duree : ''))}
        {e.lieu ? ligne('marker', e.lieu) : null}
      </div>
      {/* La note : au plus 1200 caractères, les retours à la ligne gardés. */}
      {e.note ? <div style={{ fontSize: 12.5, color: 'var(--o-text2)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{e.note.length > 1200 ? e.note.slice(0, 1200) + '…' : e.note}</div> : null}
      {/* Supprimer n'apparaît que si le calendrier le DÉCLARE. Un bouton qui ne
        * peut pas agir vaut moins que pas de bouton. */}
      {peutSupprimer && (
        <div style={{ display: 'flex', gap: 8, paddingTop: 4 }}>
          <button type="button" onClick={supprimer} aria-label={arme ? tr('{action} ?', { action: tr('Supprimer') }) : tr('Supprimer')} aria-disabled={enVol || undefined}
            style={{ minWidth: 36, height: 36, padding: arme ? '0 12px' : 0, borderRadius: 12, border: 'none', background: 'rgba(var(--o-bad-rgb),.12)', color: 'var(--o-bad)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, font: 'inherit', fontSize: 12.5, fontWeight: 700, opacity: enVol ? .5 : 1, transition: 'background var(--o-dur) var(--o-courbe), color var(--o-dur) var(--o-courbe)', ...(arme ? SUPPR_ARME : null) }}><Fi i="trash" size={12} />{arme ? tr('{action} ?', { action: tr('Supprimer') }) : null}</button>
        </div>
      )}
      {erreur && <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}
    </div>
  );
}

/** Le mois en grille, avec ses pastilles d'événements. */
function GrilleMois({ jourSel, evts, hass, onChoisir, compacte = false, genres = null }) {
  const premier = new Date(jourSel.getFullYear(), jourSel.getMonth(), 1);
  const decalage = (premier.getDay() + 6) % 7;
  const auj = cleJour(new Date());
  const sel = cleJour(jourSel);
  const entetes = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: compacte ? 'narrow' : 'short' }));
  const cases = Array.from({ length: 42 }, (_, i) => new Date(premier.getFullYear(), premier.getMonth(), 1 - decalage + i));

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: compacte ? '4px 2px' : 6, padding: compacte ? 0 : '0 18px 18px', textAlign: compacte ? 'center' : 'left' }}>
      {entetes.map((l, i) => (
        <span key={'e' + i} style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', padding: compacte ? 0 : '0 6px 4px' }}>{majuscule(l.replace('.', ''))}</span>
      ))}
      {cases.map(d => {
        const k = cleJour(d);
        const dehors = d.getMonth() !== jourSel.getMonth();
        const estSel = k === sel;
        const duJour = evenementsDuJour(evts, d).map(e => lire(e, hass));
        // Férié ou vacances (C8) : un lavis du jeton du thème sur la case.
        const genre = genres && genres.size ? genreDuJour(evts, d, genres) : null;
        const lavis = genre ? 'rgba(' + TEINTES_JOUR[genre] + ',.14)' : null;
        const MONTRES = compacte ? 0 : 2;
        if (compacte) {
          return (
            <button key={k} type="button" onClick={() => onChoisir(k)}
              data-genre={genre || undefined}
              style={{ height: 48, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, border: 'none', borderRadius: 12, background: lavis || 'none', font: 'inherit', cursor: 'pointer', opacity: dehors ? .38 : 1 }}>
              <span style={{ width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
                border: (!estSel && k === auj) ? '1px solid var(--o-accent-soft)' : '1px solid transparent',
                background: estSel ? 'var(--o-accent-fond)' : 'transparent', color: estSel ? '#fff' : 'var(--o-text1)', fontSize: 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{d.getDate()}</span>
              <span aria-hidden="true" style={{ display: 'flex', gap: 2, height: 4 }}>
                {duJour.slice(0, 3).map(e => <span key={e.cle} style={{ width: 4, height: 4, borderRadius: '50%', background: 'rgba(' + e.rgb + ',1)' }} />)}
              </span>
            </button>
          );
        }
        return (
          <button key={k} type="button" onClick={() => onChoisir(k)} data-genre={genre || undefined}
            style={{ height: 104, padding: 8, borderRadius: 14,
              border: estSel ? '1px solid var(--o-accent-soft)' : '1px solid transparent',
              background: k === auj ? 'rgba(var(--o-accent-rgb),.08)' : lavis ? 'linear-gradient(' + lavis + ',' + lavis + '), var(--o-s2)' : 'var(--o-s2)',
              color: 'var(--o-text)', font: 'inherit', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, overflow: 'hidden', opacity: dehors ? .38 : 1, boxSizing: 'border-box' }}>
            <span style={{ fontSize: 13, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: k === auj ? 'var(--o-accent-soft)' : 'var(--o-text1)' }}>{d.getDate()}</span>
            {duJour.slice(0, MONTRES).map(e => (
              <span key={e.cle} style={{ display: 'block', padding: '3px 6px', borderRadius: 7, background: 'rgba(' + e.rgb + ',.18)', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%', boxSizing: 'border-box' }}>{e.heure} {e.titre}</span>
            ))}
            {duJour.length > MONTRES && (
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', paddingLeft: 4 }}>{trN(duJour.length - MONTRES, '+{n} autre', '+{n} autres')}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
