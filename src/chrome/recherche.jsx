/* La recherche globale (⌘K / Ctrl+K, le champ de l’en-tête, la loupe d’Objets) : la feuille, et les appareils qu’elle propose.
 *
 * Sortie d’`entete.jsx` et chargée à la demande (24/12, audit des utilisateurs, U10 ; ADR 0418) : elle ne sert qu’à qui
 * cherche, et le démarrage ne la porte plus. Elle comprend aussi les mots courants (`motscourants.js`). */
import { useState, useRef, useEffect, useId, useMemo, useDeferredValue } from 'react';
import { getHass, nomZoneDe } from '../state.js';
import { sansAccents, enPanne } from '../outils.js';
import { commander, commanderService } from '../actions.js';
import { chargeAllumage } from '../ventilo.js';
import { coupeePar } from '../alimentation.js';
import { useLoggia } from '../runtime.js';
import { isViewAvailable } from '../views.js';
import { Fi, HIDDEN_VIEWS, BottomSheet, NomFeuille, CroixFeuille } from '../ui.jsx';
import { abonnesPrises, lireEtatPrises, gardeDeSwitch } from '../prisesetat.js';
import { LISERE, ICONE_VUE_PERSO } from '../styles.js';
import { Ico } from '../icones.jsx';
import { nomScenario, resumeScenario, teinteScenario } from '../scenarios.js';
import { tr } from '../i18n.js';
import { ecartDe, cvEstLumiere, priseDe, indexLu } from '../app/noyau.jsx';
import { PIECES } from '../app/pieces.jsx';
import { scenarios, nomsLiens, lancerScenario } from '../app/scenarios.jsx';
// Les réglages eux-mêmes, dans la recherche (07/11, usage étape 12 ; son choix : « les deux »).
import { optionsReglages, sectionOuverte, demanderReglage, SECTIONS_REGLAGES } from '../reglagesindex.js';
import { versObjets } from '../versobjets.js';
import { motsDe, famillesDe, reglagesDe, repondeur } from '../motscourants.js';
import { NAV, LABEL_VIEW, BUILT } from './entete.jsx';

/* Les appareils que la recherche (Ctrl+K) propose pour `nq` — le texte tapé,
 * sans accents, dès deux caractères : par nom, huit au plus. Une lampe, un
 * ventilateur, une prise libre se basculent sur place ; les autres mènent à
 * leur vue.
 *
 * Mais Entrée est UN appui : il ne coupe pas ce qui en demande deux
 * (relecture finale, point A1). Une PRISE allumée dont la protection est vraie
 * — ou pas encore lue : dans le doute, on demande, comme sa carte — mène à
 * Objets, sur le filtre Prises, où sa carte demande. Le switch du pont de
 * Zigbee2MQTT (« Permit join ») ne se bascule JAMAIS d'ici : l'appairage ouvert
 * laisse n'importe quel appareil rejoindre le réseau, l'ouvrir demande deux
 * appuis (§ 9) — il mène à Paramètres › Interrupteurs, sans le droit de
 * l'ouvrir il ne se propose pas, comme toute section interdite. Les deux
 * arrivent par une mémoire de session lue à l'arrivée, comme les résultats
 * « Réglages ». Une SIRÈNE (un switch qu'`estSirene` reconnaît) ne vit que dans
 * Sécurité (P1) : Entrée ne la fait pas sonner, elle mène à cette vue (relecture
 * finale, B10). L'état des prises se lit dans le cache, sans s'y abonner :
 * rien ne part au serveur pour une recherche. Mais personne ne relit ce cache
 * quand aucune carte de prise n'est montée : sans abonné (`abonnesPrises`), il
 * vaut une protection INCONNUE — et la prise allumée mène à Objets, où sa carte
 * s'abonne et demande (F5). Et jamais de `toggle` : l'ordre est explicite
 * (`turn_on`, `turn_off`), d'après l'état que la recherche affiche — un
 * `toggle` inverse l'état RÉEL, et coupait une prise rallumée entre-temps.
 * Un switch que l'index ne classe pas encore suit la même règle que partout
 * (`gardeDeSwitch`, F2). `h` : le `hass` ; `onNav` : la navigation. */
/* `onFiche(id)` (audit du 19/10, point 12) : une prise gardée ouvre SA fiche, qui demande, par-dessus la vue — sans lui,
 * Objets › Prises, où sa carte demande. */
/** Un texte sans accents ni majuscules, gardé dans `noms` (une `Map`) quand il y en a une. */
function normaliser(noms, texte) {
  if (!noms) return sansAccents(texte);
  let n = noms.get(texte);
  if (n === undefined) { n = sansAccents(texte); noms.set(texte, n); }
  return n;
}

/* `noms` (rapidité sur appareils lents, 10/12, ADR 0397, P4a) : le cache des noms sans accents de la feuille ouverte.
 * Chaque lettre retapée repassait toute la maison par `sansAccents` ; un nom déjà vu ne se refait plus. */
export function appareilsRecherche(nq, h, { onNav, droits = [], onFiche = null, noms = null }) {
  const S = (h && h.states) || {};
  const lecture = abonnesPrises() > 0 ? lireEtatPrises() : { etat: null, erreur: false };
  const DOMS = { light: 'bulb', switch: 'bolt', climate: 'thermometer-half', cover: 'blinds', media_player: 'tv-music', vacuum: 'broom', lawn_mower: 'tractor', fan: 'wind', camera: 'camera', lock: 'lock' };
  // Un robot n'a pas de vue : sa carte, dans Objets, ouvre sa fiche.
  const VUE_DOM = { climate: 'climat', cover: 'volets', media_player: 'medias', vacuum: 'objets', lawn_mower: 'objets', camera: 'securite', lock: 'securite' };
  const mene = (cle, valeur, vue) => (close) => { try { sessionStorage.setItem(cle, valeur); } catch { /* stockage indisponible */ } onNav(vue); close(); };
  /* Deux rangs (24/12, U10 ; ADR 0418) : d'abord le texte tapé, trouvé tel quel dans un nom, comme avant ; puis, s'il reste de la
   * place, ce que les mots désignent — la famille (« lampe »), la pièce (« lampe salon ») : `repondeur`, motscourants.js. */
  const repond = repondeur(motsDe(nq));
  const out = [], proches = [];
  for (const id in S) {
    if (out.length >= 8) break;
    const dom = id.split('.')[0];
    if (!DOMS[dom]) continue;
    const st = S[id];
    // Muet — absent, `unavailable` ou `unknown` (`enPanne`, la règle des cartes ; audit du 19/10, point 3) : rien à basculer d'ici.
    if (enPanne(id, st)) continue;
    const nom = (st.attributes && st.attributes.friendly_name) || id;
    const nomPlat = normaliser(noms, nom), piece = nomZoneDe(id);
    const exact = nomPlat.indexOf(nq) >= 0;
    if (!exact && (proches.length >= 8 || !repond({ nom: nomPlat, piece: piece ? normaliser(noms, piece) : '', domaine: dom === 'switch' && cvEstLumiere(id) ? 'light' : dom, prise: () => priseDe(S, id).prise }))) continue;
    const ecart = dom === 'switch' ? ecartDe(S, id) : null;
    const pont = ecart === 'pont';
    // Une sirène (P1) ne vit que dans Sécurité : Entrée ne la fait pas sonner d'un appui, elle mène à sa vue.
    const sirene = ecart === 'sirene';
    if (pont && droits.indexOf('inter') < 0) continue;
    const allumee = st.state === 'on';
    const garde = dom === 'switch' && !pont && !sirene && allumee && !cvEstLumiere(id) && gardeDeSwitch(lecture, id, { reconnue: priseDe(S, id).prise, indexLu: indexLu() });
    // Une ampoule sans courant (audit du 12/11, X4 ; ADR 0369) n'offre pas « Basculer » : rien ne lui parviendrait. Entrée mène à sa vue.
    const togglable = !pont && !sirene && !garde && !coupeePar(st) && (dom === 'light' || dom === 'switch' || dom === 'fan');
    (exact ? out : proches).push({
      cle: 'ent:' + id, group: tr('Appareils'), label: nom, sub: id, run: togglable, runLabel: tr('Basculer'),
      icon: <Fi i={DOMS[dom]} color="var(--o-text2)" />,
      act: pont ? mene('loggia-par-section', 'inter', 'parametres') : sirene ? (close) => { onNav('securite'); close(); } : garde ? (onFiche ? (close) => { onFiche(id); close(); } : (close) => { versObjets(onNav, 'prises'); close(); })
        : (close) => {
          // Un ventilateur se rallume dans son dernier mode, comme depuis sa carte (ticket #43, ventilo.js).
          const charge = togglable && dom === 'fan' && !allumee ? chargeAllumage(id) : null;
          if (charge) commanderService(h, id, 'fan', 'turn_on', { entity_id: id, ...charge });
          else if (togglable) { commander(h, id, allumee ? 'turn_off' : 'turn_on'); }
          else if (VUE_DOM[dom]) onNav(VUE_DOM[dom]);
          close();
        },
    });
  }
  return out.concat(proches).slice(0, 8);
}

/* Où mène une famille (24/12, U10) : sa puce d'Objets, ou sa vue. Les noms sont ceux de ces puces et de ces vues. */
const NOMS_FAMILLE = () => ({ lumieres: tr('Lumières'), volets: tr('Volets'), chauffage: tr('Chauffage'), prises: tr('Prises'), multimedia: tr('Multimédia'), iot: tr('IoT'), capteurs: tr('Capteurs'),
  cameras: tr('Caméras'), securite: tr('Sécurité'), energie: tr('Énergie') });
const ICONES_FAMILLE = { lumieres: 'bulb', volets: 'blinds', chauffage: 'flame', prises: 'bolt', multimedia: 'tv-music', iot: 'microchip', capteurs: 'sensor', cameras: 'camera', securite: 'shield-check', energie: 'bolt' };

/** Les familles que le texte tapé désigne, en lignes de résultat ; `dejaLa` : les vues déjà trouvées par leur nom. */
export function famillesRecherche(nq, { onNav, avail = null, dejaLa = [] }) {
  const noms = NOMS_FAMILLE();
  const vues = new Set();
  return motsDe(nq).flatMap(m => famillesDe(m)).filter(f => {
    if (vues.has(f.cle) || dejaLa.indexOf(noms[f.cle]) >= 0 || !isViewAvailable(avail, f.vue || 'objets')) return false;
    vues.add(f.cle);
    return true;
  }).map(f => ({
    cle: 'fam:' + f.cle, group: tr('Vues'), label: noms[f.cle], sub: f.filtre ? tr('Objets') : f.cle === 'cameras' ? tr('Sécurité') : undefined,
    icon: <Fi i={ICONES_FAMILLE[f.cle]} color="var(--o-text2)" />,
    act: (close) => { if (f.filtre) versObjets(onNav, f.filtre); else onNav(f.vue); close(); },
  }));
}

export default function SearchSheet({ onClose, onNav, customViews = [], rooms = [], droits = [], onFiche = null }) {
  const { views: avail } = useLoggia();
  const [q, setQ] = useState('');
  /* Le champ d'abord, la liste ensuite (rapidité sur appareils lents, 10/12, ADR 0397, P4a). Chaque lettre refaisait
   * toute la liste avant de s'afficher : sur un téléphone lent, la frappe traînait derrière les doigts. La liste suit
   * maintenant la valeur DIFFÉRÉE : React affiche la lettre tout de suite, puis refait la liste dès qu'il est libre —
   * et l'abandonne si une autre lettre arrive entre-temps. Sur un appareil rapide, rien ne change : pas de délai fixe,
   * on n'attend que si l'appareil est occupé. Entrée agit sur la ligne choisie, celle qu'on voit. */
  const qVue = useDeferredValue(q);
  const [sel, setSel] = useState(0);
  const listRef = useRef(null);
  /* LA SÉLECTION SE DIT (audit du 12/11, lot 4, I6). Les flèches déplaçaient
   * un fond d'accent que le lecteur d'écran ne voyait pas : le focus reste dans
   * le champ, rien ne bougeait pour lui. Le motif de la liste à suggestions
   * (WAI-ARIA) : le champ est une `combobox` qui désigne, par
   * `aria-activedescendant`, l'`option` choisie de la `listbox` — le lecteur la
   * lit à chaque flèche. Chaque option porte, en description, son groupe. */
  const idListe = useId();
  const idOption = (i) => idListe + '-o' + i;
  const nq = sansAccents(qVue.trim());
  /* La liste ne se refait que si quelque chose qu'elle montre a changé : une flèche ou un survol (`sel`) ne la
   * reconstruit plus. `hassVu` en fait partie : une lampe rallumée ailleurs pendant qu'on cherche doit recevoir le bon ordre (éteindre). */
  const noms = useRef(null);
  if (!noms.current) noms.current = new Map();
  const hassVu = getHass();
  const results = useMemo(() => {
    const match = (label) => !nq || normaliser(noms.current, label).indexOf(nq) >= 0;
    const results = [];
    /* Chaque résultat porte sa clé (`cle`, audit du 12/11, B15) : la clé de rendu était `groupe:libellé`, et deux lampes
     * « Plafonnier » (salon, chambre) la partageaient — au rendu suivant, une ligne fantôme gardait l'ancien geste, ou une
     * ligne manquait. L'identifiant de ce que la ligne ouvre est unique, lui. */
    rooms.forEach(r => { if (!match(r)) return; const p = PIECES.find(x => x.name === r); results.push({ cle: 'piece:' + r, group: tr('Pièces'), label: r, icon: p ? p.icon : <Fi i="home" color="var(--o-accent)" size={20} />, act: (close) => { onNav('room:' + r); close(); } }); });
    NAV.forEach(g => g.items.forEach(it => { const vid = LABEL_VIEW[it.label]; if (BUILT.has(vid) && isViewAvailable(avail, vid) && match(it.label)) results.push({ cle: 'vue:' + vid, group: tr('Vues'), label: tr(it.label), icon: it.svg, act: (close) => { onNav(vid); close(); } }); }));
    // Les icônes des vues, neutres comme dans la barre latérale (A8) : la ligne choisie porte l'accent, pas chaque icône.
    HIDDEN_VIEWS().forEach(h => { if (isViewAvailable(avail, h.vid) && match(h.label)) results.push({ cle: 'vue:' + h.vid, group: tr('Vues'), label: tr(h.label), icon: <Fi i={h.icon} color="var(--o-text2)" />, act: (close) => { onNav(h.vid); close(); } }); });
    customViews.forEach(cv => { if (match(cv.name)) results.push({ cle: 'cv:' + cv.id, group: tr('Vues'), label: cv.name, icon: <Fi i={cv.icon || ICONE_VUE_PERSO} color="var(--o-text2)" />, act: (close) => { onNav('cv:' + cv.id); close(); } }); });
    scenarios().forEach(s => { const nom = nomScenario(s); if (!match(nom)) return; results.push({ cle: 'sc:' + s.id, group: tr('Scénarios'), label: nom, sub: resumeScenario(s, nomsLiens()), icon: <Ico name={s.icone || 'sparkles'} color={teinteScenario(s).col} />, run: true, act: (close) => { lancerScenario(getHass(), s.id); close(); } }); });
    /* Appareils : par nom, puis par famille et par pièce (`appareilsRecherche`), dès deux caractères tapés — le déluge n'aide personne.
     * Avant eux, la famille entière : « lampe » mène aussi à Objets › Lumières. Rangée avec les vues, elle suit la dernière d'entre elles.
     * Plusieurs mots (« lampe salon ») visent un appareil précis : il passe devant, Entrée le prend. */
    const precis = motsDe(nq).length > 1;
    if (nq.length >= 2 && !precis) {
      const dejaLa = results.filter(r => r.group === tr('Vues')).map(r => r.label);
      const rang = results.reduce((n, r, i) => (r.group === tr('Vues') || r.group === tr('Pièces') ? i + 1 : n), 0);
      results.splice(rang, 0, ...famillesRecherche(nq, { onNav, avail, dejaLa }));
    }
    if (nq.length >= 2) results.push(...appareilsRecherche(nq, hassVu, { onNav, droits, onFiche, noms: noms.current }));
    if (precis) results.push(...famillesRecherche(nq, { onNav, avail, dejaLa: results.filter(r => r.group === tr('Vues')).map(r => r.label) }));
    // Réglages : chaque section des Paramètres se trouve par son nom — la
    // mémoire de session `loggia-par-section` fait atterrir au bon endroit.
    /* Une section qu'on n'a pas le droit d'ouvrir ne se propose pas : la
     * trouver pour tomber sur une page vide serait pire que ne pas la trouver.
     * Les quatre sections sans droit associé — profils, apparence, connexion,
     * à propos — s'ouvrent à tout le monde depuis les Paramètres. Elles ne se
     * cherchaient pourtant que sous un profil administrateur : la recherche
     * cachait ce que la page montrait. */
    {
      [['users', tr('Utilisateurs'), null], ['apparence', tr('Apparence'), null], ['vues', tr('Vues'), 'vues'], ['auto', tr('Automatisations'), 'auto'], ['alertes', tr('Alertes'), 'alertes'], ['maj', tr('Mises à jour'), 'maj'], ['connexion', tr('Connexion HA'), null], ['about', tr('À propos'), null]].forEach(([id, label, droit]) => {
        if (droit && droits.indexOf(droit) < 0) return;
        if (!match(label)) return;
        results.push({ cle: 'sec:' + id, group: tr('Réglages'), label, icon: <Fi i="settings" color="var(--o-text2)" />, act: (close) => { try { sessionStorage.setItem('loggia-par-section', id); } catch {} onNav('parametres'); close(); } });
      });
      /* Et chaque réglage (07/11, usage étape 12) : « veille » trouve « Écran de veille », sa section en dessous ; le
       * choisir ouvre les Paramètres sur sa rangée, allumée (`demanderReglage`). Dès deux lettres, comme les appareils ;
       * jamais d'une section que ce profil n'ouvre pas. */
      if (nq.length >= 2) {
        const dispo = Object.keys(SECTIONS_REGLAGES).filter(s => sectionOuverte(s, droits));
        // Et ceux qu'on cherche par un autre mot que leur nom (U10) : « sauvegarde » trouve « Exporter la configuration ».
        const autres = motsDe(nq).flatMap(m => reglagesDe(m));
        optionsReglages(dispo, { sections: false }).forEach(o => {
          if (!match(o.label) && autres.indexOf(o.id) < 0) return;
          results.push({ cle: 'reg:' + o.id, group: tr('Réglages'), label: o.label, sub: o.groupe, icon: <Fi i="settings-sliders" color="var(--o-text2)" />, act: (close) => { demanderReglage(o.id); onNav('parametres'); close(); } });
        });
      }
    }
    return results;
  }, [nq, hassVu, rooms, avail, customViews, droits, onNav, onFiche]);
  const selIdx = results.length ? Math.min(sel, results.length - 1) : -1;
  useEffect(() => { setSel(0); }, [nq]);
  useEffect(() => { try { const el = listRef.current && listRef.current.querySelector('[data-sel="1"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); } catch {} }, [selIdx]);
  let lastGroup = null, idGroupe;
  return (
    <BottomSheet onClose={onClose}>
      {(close) => (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          {/* La recherche n'a pas de titre à l'écran : son champ porte le mot, mais
            * une feuille nommée par un champ annoncerait ce qu'on y tape. Le nom
            * vit dans un élément CACHÉ, que `aria-labelledby` lit quand même
            * (audit du 03/10). */}
          <NomFeuille><span hidden>{tr('Rechercher')}</span></NomFeuille>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--o-s1)', border: LISERE, borderRadius: 14, padding: '11px 14px' }}>
            <Ico name="search" size={16} color="var(--o-text2)" />
            <input
              autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Pièce, vue, scène…')} aria-label={tr('Rechercher')}
              role="combobox" aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls={idListe}
              aria-activedescendant={selIdx >= 0 ? idOption(selIdx) : undefined}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setSel(i => Math.min(i + 1, results.length - 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(i => Math.max(i - 1, 0)); }
                else if (e.key === 'Enter') { e.preventDefault(); if (selIdx >= 0) results[selIdx].act(close); }
                else if (e.key === 'Escape') { e.preventDefault(); close(); }
              }}
              style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', color: 'var(--o-text)', fontSize: 17, fontWeight: 500, fontFamily: 'var(--o-font)' }} />
            {q && <span role="button" tabIndex={0} aria-label={tr('Effacer')} onClick={() => setQ('')} onKeyDown={(e) => { if (e.key === 'Enter') setQ(''); }} style={{ cursor: 'pointer', display: 'inline-flex', padding: 12, margin: -12 }}><Fi i="cross-circle" size={16} color="var(--o-text3)" /></span>}
          </div>
          <CroixFeuille />
          </div>
          <div ref={listRef} id={idListe} role={results.length ? 'listbox' : undefined} aria-label={results.length ? tr('Rechercher') : undefined} style={{ maxHeight: '52vh', overflowY: 'auto', margin: '0 -8px', padding: '0 8px' }}>
            {!results.length && <div style={{ padding: '26px 8px', textAlign: 'center', fontSize: 14, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('Aucun résultat pour « {q} »', { q: qVue })}</div>}
            {results.map((r, i) => {
              const head = r.group !== lastGroup; lastGroup = r.group;
              if (head) idGroupe = idListe + '-g' + i;
              return (
                <div key={r.cle}>
                  {/* L'intitulé du groupe n'est pas une option : caché au lecteur, il revient en description de chacune. */}
                  {head && <div id={idGroupe} aria-hidden="true" style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', padding: '10px 8px 5px' }}>{r.group}</div>}
                  <div data-sel={i === selIdx ? '1' : undefined} id={idOption(i)} role="option" aria-selected={i === selIdx} aria-describedby={idGroupe} tabIndex={-1}
                    onClick={() => r.act(close)} onMouseEnter={() => setSel(i)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.act(close); } }}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 10px', borderRadius: 14, cursor: 'pointer', background: i === selIdx ? 'rgba(var(--o-accent-rgb),.14)' : 'transparent' }}>
                    <span style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--o-s1)', color: 'var(--o-text2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{r.icon}</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.label}</div>
                      {r.sub && <div style={{ fontSize: 12, color: 'var(--o-text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.sub}</div>}
                    </div>
                    {r.run
                      ? <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-accent-soft)', background: 'rgba(var(--o-accent-rgb),.14)', borderRadius: 999, padding: '3px 10px', flexShrink: 0 }}>{r.runLabel || tr('Exécuter')}</span>
                      : <Fi i="angle-right" size={13} color="var(--o-text3)" />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
