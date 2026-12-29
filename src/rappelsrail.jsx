/* ── Les rappels et la collecte : deux cartes du rail (maquettes du 03/10) ──
 *
 * La carte « Rappels » portait deux lignes qui n'avaient rien à voir : le
 * prochain repas du chat et le prochain ramassage. La maquette fournie en fait
 * une VRAIE liste de choses à faire — « Rappels · 4 à faire aujourd'hui », un
 * bouton « + », trois onglets (Aujourd'hui · Demain · Plus tard), et des
 * lignes avec leur pastille de couleur, leur catégorie et leur heure, « En
 * retard » en rouge.
 *
 * La collecte, elle, prend la carte qui lui manquait — « j'aime beaucoup la
 * carte collecte ».
 *
 * ADAPTÉ À TOUS. Les catégories sont les listes `todo.*` de chacun ; sans
 * liste, pas de carte. La collecte se lit d'un capteur OU d'un calendrier, et
 * sans source elle ne s'affiche pas non plus.
 *
 * Tout ce qui se calcule vit dans `todos.js` et `collecte.js`, testés à sec :
 * ici on ne fait que poser des pixels et appeler Home Assistant.
 */
import { useState, useMemo, useEffect, useRef, useCallback, Suspense } from 'react';
import { tr, trN, locale } from './i18n.js';
import { Fi, useLaisser } from './ui.jsx';
import { listesTodo, rangerTodos, joursDeRetard, deLaListe, ONGLETS_RAPPELS, peutCreer, peutCocher, peutSupprimer } from './todos.js';
import { cfgVal, cfgSet } from './state.js';
import { useOptimiste } from './optimiste.js';
import { CARTE_RAIL } from './styles.js';
import { lazyRecharge } from './recharge.js';
import { encreDe } from './ambrevif.js';

/* Chargés à la demande (ADR 0145, 0315) : le formulaire s'ouvre sur le « + »,
 * la carte des courses n'existe que s'il y a une liste d'achats. */
const NouveauRappel = lazyRecharge(() => import('./nouveaurappel.jsx'));
const CartesCourses = lazyRecharge(() => import('./courses.jsx'));
// La feuille d'un article : renommer, détailler, dater, supprimer (ADR 0401).
const ArticleTodo = lazyRecharge(() => import('./articletodo.jsx'));
const PucesListes = lazyRecharge(() => import('./pucesliste.jsx'));

const hhmm = (d) => d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });

/* ════════════ LA LECTURE DES LISTES ════════════ */

/**
 * Les tâches de toutes les listes, suivies en direct (ADR 0401).
 *
 * Home Assistant pousse le CONTENU d'une liste à qui s'y abonne : un ajout, une
 * coche, un renommage venus de l'application de la liste se voient aussitôt.
 * La lecture vit dans `lecturetodo.js`, chargé à la demande, avec son repli —
 * le service `todo.get_items`, chaque minute — pour une liste qui refuse
 * l'abonnement.
 *
 * `tick` force une relecture des listes en repli : après avoir coché une
 * tâche, attendre le sondage suivant donnerait l'impression que le geste a
 * échoué.
 */
export function useTodos(hass, tick = 0) {
  const [taches, setTaches] = useState([]);
  const S = hass && hass.states;
  const listes = useMemo(() => listesTodo(S), [S]);
  // Les identifiants seuls : un compte qui bouge ne réabonne rien, le contenu arrive par l'abonnement.
  const ids = useMemo(() => listes.map(l => l.id).join('|'), [listes]);
  const pret = hass && hass.callWS ? 1 : 0;
  const listesRef = useRef(listes);
  const hassRef = useRef(hass);
  const suivi = useRef(null);
  useEffect(() => { listesRef.current = listes; hassRef.current = hass; });

  useEffect(() => {
    if (!pret || !ids) { setTaches([]); return undefined; }
    let mort = false;
    import('./lecturetodo.js').then((m) => {
      if (!mort) suivi.current = m.suivreListes(hassRef.current, () => listesRef.current, (t) => { if (!mort) setTaches(t); });
    });
    return () => { mort = true; if (suivi.current) { suivi.current.stop(); suivi.current = null; } };
  }, [pret, ids]);
  useEffect(() => { if (suivi.current) suivi.current.relire(); }, [tick]);

  return taches;
}

/* ════════════ LA CARTE RAPPELS ════════════ */

/**
 * Les rappels, et sous eux la liste de courses (ADR 0315) : une liste
 * `shopping_list` n'a pas de dates, elle a sa carte et ne se mêle plus aux
 * onglets. Une maison sans autre liste n'a que celle des courses.
 */
export function CarteRappels(p) {
  const l = listesTodo((p.hass && p.hass.states) || {});
  return <>
    {l.some(x => !x.courses) && <Rappels {...p} />}
    {l.some(x => x.courses) && <Suspense fallback={null}><CartesCourses {...p} /></Suspense>}
  </>;
}

/* Les replis de la carte, un seul chacun (audit du 12/11, lot 5b) : un `[]` ou un `{}` écrit dans le composant naissait neuf
 * à chaque rendu, et les mémos qui en dépendent se recalculaient pour rien. Gelés : on ne fait que les lire. */
const AUCUNE_TACHE = Object.freeze([]);
const AUCUN_ETAT = Object.freeze({});

function Rappels({ hass = null, taches = null, onFait = null, onAjouter = null, onChange = null }) {
  const liste = Array.isArray(taches) ? taches : AUCUNE_TACHE;
  const [ouvert, setOuvert] = useState(null);
  const [onglet, setOnglet] = useState('aujourdhui');
  const [nouveau, setNouveau] = useState(false);
  const quitter = useLaisser();
  // Une tâche à la fois : passer de l'une à l'autre quitte la première (27/12, ADR 0432). La clé, plus bas : chacune ses champs.
  const ouvrir = (t) => (ouvert && ouvert.cle !== t.cle ? quitter(() => setOuvert(t)) : setOuvert(t));
  /* L'heure qui tourne fait passer une tâche en retard sans qu'on touche à
   * rien : on se relit toutes les minutes. */
  const [minute, setMinute] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setMinute(Date.now()), 60000); return () => clearInterval(iv); }, []);
  const S = (hass && hass.states) || AUCUN_ETAT;
  /* Le filtre par liste (ADR 0401) : seulement quand il y en a deux ou plus, et il se retient par profil. Une liste qui a
   * disparu ne laisse pas une carte vide : « Toutes ». */
  const rangs = useMemo(() => listesTodo(S).filter(l => !l.courses), [S]);
  const stocke = cfgVal('loggia_rappelfiltre', '');
  // Le choix qu'on vient de faire ICI, avant que la configuration revienne : une avance qui expire (`useOptimiste`).
  const [local, setLocal] = useOptimiste(stocke);
  const choix = local !== null ? local : stocke;
  const filtre = rangs.some(l => l.id === choix) ? choix : '';
  const choisies = useMemo(() => deLaListe(liste, filtre), [liste, filtre]);
  const ranges = useMemo(() => rangerTodos(choisies, new Date(minute)), [choisies, minute]);
  const montrees = ranges[onglet] || [];
  const NOMS = { aujourdhui: tr('Aujourd’hui'), demain: tr('Demain'), plustard: tr('Plus tard') };
  /* Une liste d'achats a son champ d'ajout, dans sa carte (ADR 0315). */
  const creables = useMemo(() => listesTodo(S).filter(l => !l.courses && peutCreer(S[l.id])), [S]);

  return (
    <div style={{ ...CARTE_RAIL, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{tr('Rappels')}</div>
          <div style={{ fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 14, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2 }}>
            {ranges.aujourdhui.length
              ? trN(ranges.aujourdhui.length, '1 à faire aujourd’hui', '{n} à faire aujourd’hui')
              : tr('Rien à faire aujourd’hui')}
          </div>
        </div>
        {/* Le « + » n'existe que s'il y a une liste OÙ écrire : une liste en
          * lecture seule renverrait le geste refusé, sans un mot. */}
        {onAjouter && creables.length > 0 && (
          <button type="button" onClick={() => (nouveau ? quitter(() => setNouveau(false)) : setNouveau(true))} aria-label={tr('Nouveau rappel')} aria-expanded={nouveau}
            style={{ width: 34, height: 34, borderRadius: 10, border: 'none', background: 'var(--o-s1)', color: 'var(--o-text1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Fi i="plus" size={13} />
          </button>
        )}
      </div>

      {nouveau && (
        <Suspense fallback={null}><NouveauRappel hass={hass} listes={creables} onAjouter={onAjouter} onChange={onChange} onClose={() => setNouveau(false)} /></Suspense>
      )}
      {ouvert && (
        <Suspense fallback={null}><ArticleTodo key={ouvert.cle} hass={hass} t={ouvert} onClose={() => setOuvert(null)} onChange={onChange} /></Suspense>
      )}

      {/* Une puce par liste (`pucesliste.jsx`, chargé à la demande), sur UNE ligne ; la choisie, en bleu plein. */}
      {rangs.length > 1 && (
        <Suspense fallback={null}><PucesListes rangs={rangs} filtre={filtre} onChoisir={(id) => { setLocal(id); cfgSet({ loggia_rappelfiltre: id || null }); }} /></Suspense>
      )}

      {/* Les trois onglets, avec leur compte — une puce choisie se remplit
        * d'accent, comme partout dans Loggia. */}
      {/* Marges resserrées (audit du 12/11) : dans le rail d'une tablette en paysage (≈ 276 px), « Aujourd’hui »,
        * « Demain » et « Plus tard » perdaient 4 à 7 px sous l'ellipse. 4 px de chaque côté et 4 px avant le compte
        * rendent ~30 px ; hauteur et taille du texte inchangées. */}
      <div style={{ display: 'flex', gap: 2, padding: 3, borderRadius: 12, background: 'var(--o-well)' }}>
        {ONGLETS_RAPPELS.map(id => {
          const on = onglet === id;
          const n = (ranges[id] || []).length;
          return (
            <button key={id} type="button" onClick={() => setOnglet(id)} aria-pressed={on}
              style={{ flex: '1 1 auto', minWidth: 0, height: 32, padding: '0 4px', borderRadius: 10, border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, whiteSpace: 'nowrap', overflow: 'hidden',
                background: on ? 'var(--o-accent-fond)' : 'transparent', color: on ? '#fff' : 'var(--o-text1)' }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{NOMS[id]}</span>
              {n > 0 && <span style={{ fontSize: 11, fontWeight: 800, opacity: on ? .85 : .6, fontVariantNumeric: 'tabular-nums' }}>{n}</span>}
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {montrees.map(t => <LigneRappel key={t.cle} t={t} onFait={onFait} cochable={peutCocher(S[t.listeId])} maintenant={new Date(minute)} onOuvrir={onChange && (peutCocher(S[t.listeId]) || peutSupprimer(S[t.listeId])) ? ouvrir : null} />)}
        {!montrees.length && (
          <div style={{ padding: 12, borderRadius: 12, background: 'var(--o-s2)', fontSize: 12.5, color: 'var(--o-text2)' }}>
            {onglet === 'aujourdhui' ? tr('Rien à faire aujourd’hui') : tr('Rien de prévu.')}
          </div>
        )}
      </div>
    </div>
  );
}

/* Une ligne : la pastille de la catégorie, le titre, la catégorie, et l'heure
 * — ou « En retard » en rouge. La carte des courses la reprend (ADR 0315). La pastille COCHE la tâche quand la liste le
 * permet ; sinon elle n'est qu'un repère de couleur, et ne se clique pas. */
const COUPE = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const PETIT = { fontSize: 12, color: 'var(--o-text2)', marginTop: 2 };
/* La zone de texte d'une ligne : un bouton quand un geste l'ouvre (`onClick`), sinon un simple bloc. */
function ZoneTexte({ onClick, label, children }) {
  return onClick
    ? <button type="button" onClick={onClick} aria-label={label} style={{ flex: 1, minWidth: 0, padding: 0, border: 'none', background: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>{children}</button>
    : <div style={{ flex: 1, minWidth: 0 }}>{children}</div>;
}

export function LigneRappel({ t, onFait, cochable, onOuvrir = null, maintenant = new Date() }) {
  const retard = t.quand === 'retard';
  const jours = joursDeRetard(t, maintenant);
  const droite = retard ? (jours ? trN(jours, 'depuis hier', 'depuis {n} jours') : tr('En retard')) : (t.avecHeure && t.echeance ? hhmm(t.echeance) : '');
  const pastille = (
    <span aria-hidden={cochable ? undefined : 'true'} style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box', border: '2px solid rgb(' + t.rgb + ')', background: 'transparent', display: 'block' }} />
  );
  const texte = (
    <>
      <div style={{ fontSize: 13, fontWeight: 700, ...COUPE }}>{t.titre}</div>
      {t.categorie && <div style={{ ...PETIT, ...COUPE }}>{t.categorie}</div>}
      {t.description && t.description.length > 14 && <div style={{ ...PETIT, ...COUPE }}>{t.description}</div>}
    </>
  );
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)' }}>
      {cochable && onFait
        ? (
          /* La case se vise à 24 × 24, la pastille reste dessinée à 18 (audit
            * du 03/10). Le bouton MESURAIT sa pastille, 18 × 18 — sous les 24
            * de WCAG 2.5.8, et c'est le seul geste de la ligne. Même procédé
            * que l'ADR 0101 : la zone grandit, pas le dessin, et la marge
            * négative de 3 px rend ce qui est emprunté — à gauche au retrait
            * de la ligne (12), à droite à l'écart (11), en haut et en bas au
            * retrait (10). La ligne ne bouge pas d'un pixel, et une pastille
            * en lecture seule reste alignée sur celles qu'on coche. */
          <button type="button" onClick={() => onFait(t)} aria-label={tr('Marquer fait : {t}', { t: t.titre })}
            style={{ width: 24, height: 24, margin: -3, padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {pastille}
          </button>
        )
        : pastille}
      {/* Le texte ouvre la feuille de l'article (renommer, détailler, dater, supprimer) quand l'écran la propose. */}
      <ZoneTexte onClick={onOuvrir && (() => onOuvrir(t))} label={tr('Modifier : {t}', { t: t.titre })}>{texte}</ZoneTexte>
      {t.description && t.description.length <= 14 && (
        <span style={{ fontSize: 11.5, fontWeight: 700, flexShrink: 0, padding: '2px 9px', borderRadius: 999, background: 'var(--o-s1)', color: 'var(--o-text1)' }}>{t.description}</span>
      )}
      {droite && (
        <span style={{ fontSize: 11.5, fontWeight: 800, flexShrink: 0, fontVariantNumeric: 'tabular-nums', color: retard ? 'var(--o-bad)' : 'var(--o-text1)' }}>{droite}</span>
      )}
    </div>
  );
}

/* ════════════ LE BANDEAU DE COLLECTE (03/10) ════════════ */

/**
 * Le jour où il faut sortir les bacs, et la veille au soir — rien le reste du
 * temps.
 *
 * Une carte « Collectes » complète avait d'abord été faite, avec sa bande de
 * sept jours : « ça fait dupliquer le calendrier ». La carte Agenda porte déjà
 * cette bande, et les collectes y sont puisqu'elles viennent d'un calendrier.
 * Il ne restait donc que le BANDEAU, et sa place est juste au-dessus d'elle :
 * un point d'attention doit être actionnable et rare.
 *
 * `onSorti` le fait taire jusqu'à la collecte suivante — sur TOUS les écrans :
 * l'Accueil le range au serveur, avec le bouton de la notification (ADR 0301).
 * Les couleurs viennent
 * de `familleCollecte` : les familles répandues sont reconnues à leur nom,
 * dans les sept langues, et un nom inconnu prend la couleur suivante.
 */
export function BandeauCollecte({ prochain = null, heureSortie = null, sorti = false, onSorti = null, onOuvrir = null }) {
  if (!prochain || !prochain.types.length) return null;
  const auj = prochain.jour === 0;
  const veille = prochain.jour === 1;
  if (!auj && !veille) return null;          // après-demain, ce n'est pas encore une affaire

  const teinte = prochain.types[0].rgb;
  const noms = prochain.types.map(t => t.nom).join(' · ');
  /* L'échéance reste écrite même une fois le bac sorti : c'est le BOUTON qui
   * porte l'état, plein et coché. Le sous-titre la répétait, et « C'est sorti »
   * s'affichait alors deux fois sur la même ligne. */
  /* « avant 20:00 » etait une heure inventee (chantier G2, D2) : sans heure
   * reglee, « ce soir », et c'est tout. */
  const quand = auj ? tr('À sortir ce matin')
    : heureSortie ? tr('À sortir ce soir avant {h}', { h: heureSortie }) : tr('À sortir ce soir');

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, marginBottom: 12,
      background: sorti ? 'var(--o-s2)' : 'rgba(' + teinte + ',.10)',
      border: '1px solid ' + (sorti ? 'transparent' : 'rgba(' + teinte + ',.38)') }}>
      <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: 11, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: sorti ? 'rgba(var(--o-ok-rgb),.16)' : 'rgba(' + teinte + ',.18)', color: sorti ? 'var(--o-ok)' : encreDe(teinte) }}>
        <Fi i={sorti ? 'check' : 'trash'} size={16} />
      </span>
      {/* Un appui sur le texte ouvre les prochains passages de chaque bac (ADR 0401, C11). */}
      <ZoneTexte onClick={onOuvrir} label={tr('Prochains passages')}>
        <div style={{ fontSize: 13.5, fontWeight: 700, ...COUPE }}>{noms}</div>
        <div style={{ fontSize: 11.5, color: 'var(--o-text2)', marginTop: 2, ...COUPE }}>{quand}</div>
      </ZoneTexte>
      {onSorti && (
        <button type="button" onClick={() => onSorti(!sorti)} aria-pressed={sorti}
          /* Une fois cliqué, le bouton passe au VERT : c'est fait. La teinte du
           * bac dit CE QU'ON SORT, elle ne peut pas dire en plus que c'est
           * fait — un bac jaune coché resterait jaune, comme avant le clic. */
          style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, minHeight: 34, padding: '0 12px', borderRadius: 10, cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700,
            border: '1px solid ' + (sorti ? 'transparent' : 'rgba(' + teinte + ',.45)'),
            background: sorti ? 'rgba(var(--o-ok-rgb),.22)' : 'transparent', color: sorti ? 'var(--o-ok)' : 'var(--o-text1)' }}>
          <Fi i={sorti ? 'check' : 'angle-right'} size={11} />{tr('C’est sorti')}
        </button>
      )}
    </div>
  );
}

/* ════════════ COCHER, AJOUTER ════════════ */

/** Marque une tâche faite. Rend une promesse : l'appelant relit ensuite. */
export function marquerFait(hass, t) {
  if (!hass || !hass.callService || !t || !t.listeId) return Promise.resolve(false);
  return hass.callService('todo', 'update_item', {
    entity_id: t.listeId, item: t.uid || t.titre, status: 'completed',
  }).then(() => true, () => false);
}

/** Ajoute une tâche à une liste. */
export function ajouterTache(hass, listeId, titre, due) {
  if (!hass || !hass.callService || !listeId || !titre) return Promise.resolve(false);
  const data = { entity_id: listeId, item: titre };
  /* `due_datetime` quand l'heure compte, `due_date` sinon : Home Assistant
   * refuse les deux ensemble. */
  if (due instanceof Date) {
    const p = (n) => String(n).padStart(2, '0');
    data.due_datetime = due.getFullYear() + '-' + p(due.getMonth() + 1) + '-' + p(due.getDate()) + ' ' + p(due.getHours()) + ':' + p(due.getMinutes()) + ':00';
  } else if (typeof due === 'string' && due) {
    data.due_date = due;
  }
  return hass.callService('todo', 'add_item', data).then(() => true, () => false);
}

/** Un compteur à incrémenter après chaque écriture, pour forcer la relecture. */
export function useRelecture() {
  const [tick, setTick] = useState(0);
  return [tick, useCallback(() => setTick(n => n + 1), [])];
}
