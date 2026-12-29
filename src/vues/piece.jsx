/* La vue d’une pièce, sa navigation, sa fiche de confort. La tuile Extérieur ouvre sa pièce, comme les autres (13/12) ;
 * la fiche du dehors, ses conseils tout faits et son « RECOMMANDATIONS » sont partis (audit du 08/12, C2).
 * Sorti d’App.jsx tel quel (lot 5 de l’audit du 28/10, ADR 0283) : seuls les imports sont neufs. */
import { Suspense, useState, useEffect, useLayoutEffect, useRef, cloneElement, useMemo } from 'react';
import { SqueletteFiche } from '../squelettes.jsx';
import { bordsDefilement } from '../scenarios.js';
import { useRangerLibre } from '../glisser.js';
import { lazyRecharge } from '../recharge.js';
import { LOGGIA_INDEX, normRooms, cfgVal, ctxLumieres } from '../state.js';
import { uniteTemp, versCelsius, signeTemp } from '../unites.js';
import { BottomSheet, Fi, REDUCE_MOTION, Anim, editBtn } from '../ui.jsx';
import { BarreConfort } from '../barreconfort.jsx';
import { lumieresDe } from '../lumieres.js';
import { indiceConfort } from '../confort.js';
import { tr, trN } from '../i18n.js';
import { hx, rmNorm, dec, nomDeCle, climateZones } from '../app/noyau.jsx';
import { useDomainCards } from '../appareils/fiches.jsx';
import { roomEntitiesBrutes } from '../app/decouverte.jsx';
import { useLayoutEditor, ROOM_LAYOUT_KEY, roomLabelOf } from '../edition/disposition.jsx';
import { habillagePiece, capteurBruitPiece } from '../app/pieces.jsx';
import { Header } from '../chrome/entete.jsx';
import { BandeauEdition, EditableCard, CarteAjout } from '../edition/briques.jsx';
import { ComposeurCartes, CardEditSheet } from '../edition/coquilles.jsx';
import { vif } from '../ambrevif.js';

// La fiche de confort d'une PIÈCE (ADR 0039 ; chantier Capteurs, tâche 1) : chargée à la demande par `RoomComfortModal`.
const FicheConfortContent = lazyRecharge(() => import('../ficheconfort.jsx'));
// « 2 prises allumées · 1,2 kW » (lot D, ADR 0406, C19) : à la demande, seulement dans une pièce qui a des prises.
const PuissancePiece = lazyRecharge(() => import('../puissancepiece.jsx'));

// ════════════ POPUP CONFORT PIÈCE (temp / humidité / CO2 + barres dégradées + courbe 24h) ════════════
// La fiche vit dans ficheconfort.jsx, chargée à la demande (chantier Capteurs, plan 1, tâche 1) ; la courbe du
// jour reste ici, la coquille la lui passe.

/* L'échelle d'une mini-courbe (audit du 08/12, C3) : une amplitude MINIMALE, centrée sur la mesure. Sans elle, 0,3 °C
 * d'écart remplissait toute la hauteur et dessinait une montagne ; avec, une journée calme reste plate. */
function echelleCourbe(points, amplitude = 0) {
  const lo = Math.min(...points), hi = Math.max(...points);
  const span = Math.max(hi - lo, amplitude) || 1;
  const bas = (lo + hi) / 2 - span / 2;
  return { lo, hi, bas, span };
}

/* La courbe des 24 heures (SVG, trait + aire fixe). `points` : un tableau de nombres. Elle écrit son maximum et son
 * minimum à ses deux bouts (`fmt`, l'unité de la mesure) : sans repère, on ne savait pas si la montagne faisait 0,3 ou
 * 8 degrés. Elle ne se redessine plus à chaque ouverture : le tracé arrive posé (C3). */
function Sparkline({ points, color, amplitude = 0, fmt = null }) {
  if (!points || points.length < 2) return null;
  const W = 300, H = 46, pad = 3;
  const { lo, hi, bas, span } = echelleCourbe(points, amplitude);
  const xs = points.map((_, i) => pad + i / (points.length - 1) * (W - 2 * pad));
  const ys = points.map(v => pad + (1 - (v - bas) / span) * (H - 2 * pad));
  const line = xs.map((x, i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + ys[i].toFixed(1)).join(' ');
  const area = line + ' L' + xs[xs.length - 1].toFixed(1) + ' ' + H + ' L' + xs[0].toFixed(1) + ' ' + H + ' Z';
  const repere = { fontSize: 11, fontWeight: 500, color: 'var(--o-text3)', lineHeight: 1, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
  /* Sans texte qui la dise, la courbe se tait : le chiffre et « 24 dernières heures » sont écrits à côté (audit du 19/10, lot 4) ;
   * ses deux repères aussi, la fiche dit déjà la valeur. */
  const courbe = (
    <svg aria-hidden="true" focusable="false" viewBox={'0 0 ' + W + ' ' + H} preserveAspectRatio="none" style={{ width: '100%', height: 46, display: 'block' }}>
      <path d={area} fill={vif(color)} opacity=".13" />
      <path d={line} fill="none" stroke={vif(color)} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
  if (!fmt) return courbe;
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>{courbe}</div>
      <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end', ...repere }}>
        <span>{fmt(hi)}</span><span>{fmt(lo)}</span>
      </div>
    </div>
  );
}

/* La fiche de confort d’une PIÈCE (ADR 0039) : chargée à la demande (`ficheconfort.jsx`, chantier Capteurs, plan 1,
 * tâche 1 : la borne du démarrage). Elle n’importe jamais App.jsx : la coquille lui passe la courbe du jour et la
 * teinte de ses pastilles. Comme `FicheMedia`, la coquille GARDE la feuille et pose la frontière Suspense DEDANS
 * (correction bis, point 3) : un morceau qui ne se charge pas se dit dans la feuille, par sa barrière — et non à la
 * place de la vue de la pièce. Le repli tient la hauteur d’une fiche (260 px). */
function RoomComfortModal({ piece, hass, onClose, bruitId = null }) {
  return (
    <BottomSheet onClose={onClose}>
      {() => (
        <Suspense fallback={<SqueletteFiche hauteur={260} />}>
          <FicheConfortContent piece={piece} hass={hass} bruitId={bruitId} briques={{ Sparkline, hx }} />
        </Suspense>
      )}
    </BottomSheet>
  );
}

// Barre de navigation entre pièces (maquette Claude Design 21/08) : icône, nom et
// température de chaque pièce ; la pièce courante est encadrée en accent.
function RoomNav({ room, onNav, hass }) {
  const wrapRef = useRef(null);
  const S = (hass && hass.states) || {};
  // Meme habillage que les cartes de l'accueil. Cette barre exigeait une
  // egalite EXACTE avec la table des pieces : « Chambre Lino » n'y figurant
  // pas, elle retombait sur une maison, la ou la carte montrait un lit. La
  // meme piece portait deux icones selon l'endroit.
  const zones = (LOGGIA_INDEX && LOGGIA_INDEX.areaList) || [];
  const list = normRooms(cfgVal('loggia_rooms', null)).map(r => {
    const st = r.haid && r.haid.temp ? S[r.haid.temp] : null;
    const v = st ? parseFloat(st.state) : NaN;
    // L'icone de la zone Home Assistant, retrouvee par le nom ou par le
    // capteur que la piece utilise deja — comme pour les cartes.
    const ix = LOGGIA_INDEX;
    const zone = zones.find(z => rmNorm(z.name) === rmNorm(r.room))
      || (ix && ix.areaOf && r.haid ? zones.find(z => z.id === [r.haid.temp, r.haid.humidity]
          .filter(Boolean).map(ix.areaOf).find(Boolean)) : null);
    const p = habillagePiece(r.room, zone && zone.icon);
    return { name: r.room, temp: isNaN(v) ? null : v, icon: p.icon, col: p.col };
  });
  useEffect(() => {
    const w = wrapRef.current; if (!w) return;
    const el = w.querySelector('[data-room-active="1"]');
    if (!el) return;
    /* Defiler la BARRE, jamais la page.
     *
     * `scrollIntoView` fait defiler TOUS les ancetres scrollables, y compris
     * le document — et `block: 'nearest'` n'y change rien des que l'element
     * sort du champ. Cette barre etant en haut de la vue, tout redeclenchement
     * de l'effet ramenait l'utilisateur en haut de page. Or il se redeclenche
     * a chaque changement de configuration, `rooms` etant reconstruit.
     *
     * On pose donc `scrollLeft` a la main : la barre bouge, la page reste.
     *
     * La position se mesure DANS la barre (audit du 03/10) : `offsetLeft`
     * partait du corps de la page, barre laterale comprise — sur ordinateur, la
     * puce choisie finissait coupee de 27 px a gauche, hors du cadre. */
    const dansBarre = w.scrollLeft + el.getBoundingClientRect().left - w.getBoundingClientRect().left;
    const cible = dansBarre - (w.clientWidth - el.offsetWidth) / 2;
    try { w.scrollTo({ left: Math.max(0, cible), behavior: REDUCE_MOTION ? 'auto' : 'smooth' }); }
    catch { w.scrollLeft = Math.max(0, cible); }
  }, [room]);
  /* LES FLÈCHES DE LA RANGÉE, celles des scénarios de l'Accueil (audit du
   * 12/11, lot 4, R5). À la souris, la barre défilait sans que rien ne le
   * dise : la dernière puce était coupée net au bord. Elles ne viennent que
   * quand la barre déborde, actives du côté où il reste des pièces, et se
   * cachent au doigt (`o-qscenes-fleche`), qui glisse. Mesuré avant la
   * peinture, comme là-bas : elles naissent avec la barre, rien ne saute. La
   * largeur se relit au défilement, au redimensionnement de la fenêtre ET par
   * `ResizeObserver` — qui seul ne suffit pas (taille émulée de l'aperçu). */
  const [bords, setBords] = useState({ avant: false, apres: false });
  const mesure = useRef(null);
  useLayoutEffect(() => {
    const w = wrapRef.current;
    if (!w) return undefined;
    const mesurer = () => setBords(b => { const n = bordsDefilement(w.scrollLeft, w.scrollWidth, w.clientWidth); return n.avant === b.avant && n.apres === b.apres ? b : n; });
    mesure.current = mesurer;
    mesurer();
    w.addEventListener('scroll', mesurer, { passive: true });
    window.addEventListener('resize', mesurer);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(mesurer) : null;
    if (ro) ro.observe(w);
    return () => { mesure.current = null; w.removeEventListener('scroll', mesurer); window.removeEventListener('resize', mesurer); if (ro) ro.disconnect(); };
  }, [list.length]);
  const glisser = (sens) => {
    const w = wrapRef.current;
    if (!w) return;
    const depart = w.scrollLeft, pas = sens * w.clientWidth * 0.85;
    w.scrollBy({ left: pas, behavior: REDUCE_MOTION ? 'auto' : 'smooth' });
    // Le même filet que la rangée de l'Accueil : un moteur qui n'anime pas y va d'un coup, et les bords se relisent.
    setTimeout(() => {
      if (wrapRef.current !== w) return;
      if (Math.abs(w.scrollLeft - depart) < 2) w.scrollBy({ left: pas, behavior: 'auto' });
      if (mesure.current) mesure.current();
    }, 350);
  };
  const fleche = (active) => ({ width: 26, height: 26, flexShrink: 0, borderRadius: 9, border: 'none', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)', color: 'var(--o-text1)', cursor: active ? 'pointer' : 'default', opacity: active ? 1 : .35 });
  /* La piece choisie n'etait qu'un fond d'accent (audit du 03/10) : un
   * lecteur d'ecran lisait une suite de boutons sans nom commun ni
   * position. Le groupe porte le nom tr('Pièces') (cle existante, aucune
   * traduction neuve, le polonais reste tel que relu) et la puce ouverte
   * `aria-current="page"` : chaque piece est une vue, `room:` + son nom. */
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
    <div ref={wrapRef} className="o-room-scroll" role="group" aria-label={tr('Pièces')} style={{ flex: 1, display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2, minWidth: 0 }}>
      {list.map(r => {
        const on = r.name === room;
        return (
          <button key={r.name} data-room-active={on ? '1' : undefined} aria-current={on ? 'page' : undefined} onClick={() => onNav('room:' + r.name)} style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, padding: '7px 12px', borderRadius: 10, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'background var(--o-dur) var(--o-courbe), border-color var(--o-dur) var(--o-courbe)', border: 'var(--o-bw,1px) solid ' + (on ? 'transparent' : 'var(--o-bd2)'), background: on ? 'var(--o-accent-fond)' : 'var(--o-s2)', color: on ? '#fff' : 'var(--o-text1)' }}>
            {r.icon ? <span style={{ display: 'flex', width: 15, height: 15, alignItems: 'center', justifyContent: 'center' }}>{cloneElement(r.icon, { size: 15, color: on ? '#fff' : 'var(--o-text3)' })}</span> : <Fi i="home" size={14} color={on ? '#fff' : 'var(--o-text3)'} />}
            <span style={{ fontSize: 12, fontWeight: 700 }}>{r.name}</span>
            {r.temp != null && <span style={{ fontSize: 12, fontWeight: 500, color: on ? '#fff' : 'var(--o-text3)' }}>{dec(r.temp, 1)}°</span>}
          </button>
        );
      })}
    </div>
    {(bords.avant || bords.apres) && (<>
      <button type="button" className="o-qscenes-fleche" onClick={() => glisser(-1)} disabled={!bords.avant} aria-label={tr('Pièces précédentes')} title={tr('Pièces précédentes')} style={fleche(bords.avant)}><Fi i="angle-small-left" size={13} /></button>
      <button type="button" className="o-qscenes-fleche" onClick={() => glisser(1)} disabled={!bords.apres} aria-label={tr('Pièces suivantes')} title={tr('Pièces suivantes')} style={fleche(bords.apres)}><Fi i="angle-small-right" size={13} /></button>
    </>)}
    </div>
  );
}

/* ── Journal d'activite d'une piece ──────────────────────────────────────────
 * Le logbook de Home Assistant, restreint aux entites de la piece.
 * `logbook/event_stream` est une SOUSCRIPTION : un premier paquet livre les
 * dernieres 24 h, puis HA pousse chaque evenement nouveau — aucun poll, meme
 * regime que les cartes template. Le logbook ecarte deja de lui-meme les
 * capteurs continus (temperatures…) : ce qui arrive est un CHANGEMENT digne
 * d'etre raconte. */

function RoomView({ room, rooms = [], piece, hass, onNav, edit = false }) {
  const [addSheet, setAddSheet] = useState(false);
  // Carte dont la fiche est ouverte, ou null.
  const [cardEdit, setCardEdit] = useState(null);

  // Ce que la decouverte propose pour cette piece, avant agencement.
  const derived = useMemo(() => roomEntitiesBrutes(hass, room), [hass, room]);
  // Meme editeur que la vue Objets : retrait, ajout, ordre, intertitres.
  const ed = useLayoutEditor(ROOM_LAYOUT_KEY, room, derived);
  // Hors édition, un appui long range les cartes (05/11, étape 5) : le même ordre que les flèches de l'édition.
  const ranger = useRangerLibre({ actif: !edit, onRanger: (cle, cible) => ed.move(cle, ed.ids.indexOf(cible) - ed.ids.indexOf(cle)) });
  const ents = ed.ids;
  const addSection = () => ed.toggle('sect:' + Date.now().toString(36));

  const S0 = (hass && hass.states) || {};
  // Une zone par son préfixe : celle d'un module fil pilote porte l'entity_id
  // de son select, point compris (`zone:select.…`).
  const origineDe = (k) => k.indexOf('sect:') === 0 ? tr('Section')
    : (k.indexOf('zone:') === 0 || (k.indexOf(':') > 0 && k.indexOf('.') < 0)) ? nomDeCle(S0, k)
      : ((S0[k] && S0[k].attributes && S0[k].attributes.friendly_name) || k);
  const nomDe = (k) => ed.labelOf(k) || origineDe(k);

  // Decoupage en sections : un intertitre ouvre un bloc.
  const blocs = [];
  ents.forEach(k => {
    if (k.indexOf('sect:') === 0) blocs.push({ titre: k, cartes: [] });
    else {
      if (!blocs.length) blocs.push({ titre: null, cartes: [] });
      blocs[blocs.length - 1].cartes.push(k);
    }
  });
  const [comfort, setComfort] = useState(false);
  const dc = useDomainCards(hass, { onNav });
  useEffect(() => { setComfort(false); dc.fermer(); }, [room]);
  /* `loggia_roomhidden` ne se lit plus (audit du 19/10, lot 4) : plus rien ne l'écrivait depuis que le retrait passe par l'agencement
   * de la pièce, et il ne vivait que sur un appareil. « Tout réafficher » remet l'agencement, rien d'autre. */
  const live = piece && piece.live;
  const onOpenComfort = () => setComfort(true);
  /* LA BARRE DE CONFORT (ADR 0039) remplace les réglages rapides — luminosité
   * du groupe, couleur, volets : les cartes de la pièce pilotent déjà tout
   * cela. Elle dit si l'on est BIEN dans la pièce : un indice sur 100, puis
   * une pastille par mesure que la pièce possède. Le bruit se trouve dans la
   * zone Home Assistant de la pièce ; sans aucune mesure, pas de barre. */
  const S = (hass && hass.states) || {};
  // Les lumières de la maison parmi celles de la pièce (L11, ADR 0261) : un switch déclaré lumière compte, comme sur la tuile de l'Accueil.
  const lightIds = lumieresDe(S, { ...ctxLumieres(), ids: ents });
  const lightsOn = lightIds.filter(id => S[id] && S[id].state === 'on');
  const bruitId = capteurBruitPiece(S, room);
  // Même règle que la fiche de confort : la pastille de la barre suit l'unité réelle du capteur.
  const uniteTPiece = uniteTemp(live && live.tempId && S[live.tempId] ? S[live.tempId].attributes : null, hass);
  const confortPiece = indiceConfort({ temp: versCelsius(live && live.temp, uniteTPiece), hum: live && live.hum, co2: live && live.co2, bruit: bruitId ? parseFloat(S[bruitId].state) : null }, uniteTPiece);
  return (
    <main className="loggia-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <Header />
      <div className="loggia-content" style={{ padding: '26px 28px 56px', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {edit && <BandeauEdition ed={ed} onAjouter={() => setAddSheet(true)} toutes={() => ed.reset()} />}
        {/* Le titre d'une pièce se pose à la MEME hauteur que la salutation de
          * l'Accueil (01/10). Mesuré sur l'installation : la salutation tombe à
          * +40 px du haut du contenu — 26 px de marge, plus les 14 px que la
          * bannière s'ajoute en dedans. D'où CES 14 px ici, et non un padding
          * plus grand : sous 760 px, `.loggia-content` est repassé à 16 px par
          * un `!important`, et un padding inscrit à la main n'alignerait plus
          * rien. Une marge, elle, suit les deux écrans.
          *
          * Elle ne vaut que si le titre arrive EN PREMIER : en édition, le
          * bandeau passe devant. */}
        {/* titre + navigation entre pièces + pastille de confort, sur une même ligne */}
        {/* Au meme niveau que les autres vues (10/10) : le titre tombait 14 px plus
          * bas que celui d Objets ou de Securite, qui n ont que le rembourrage
          * de la page. La marge ne servait qu a ecarter du bandeau d edition,
          * qui porte deja le sien. */}
        <div className="o-room-head" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0, flexShrink: 0 }}>
            <h1 style={{ margin: 0, fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 36, fontWeight: 500 }}>{room}</h1>
            <div style={{ fontSize: 13, color: 'var(--o-text2)', fontWeight: 500, marginTop: 5 }}>
              {/* Quatre faits : une phrase à virgules, plus une chaîne de points médians ; le nombre et son unité ne se séparent
                * plus en bout de ligne, l'espace qui les lie est insécable (audit du 10/12, H4 et H11). « HR » est l'abréviation
                * FRANÇAISE de l'humidité relative — RH, rF, UR ailleurs : elle se traduit avec son nombre (audit du 03/10). */}
              {[lightsOn.length ? trN(lightsOn.length, '{n} lampe allumée', '{n} lampes allumées') : tr('Tout est éteint'),
                live && live.temp != null ? dec(live.temp, 1) + '\u00A0' + signeTemp(uniteTPiece) : null,
                live && live.hum != null ? tr('{n}\u00A0% HR', { n: Math.round(live.hum) }) : null,
                live && live.co2 != null ? Math.round(live.co2) + '\u00A0ppm' : null].filter(Boolean).join(', ')}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}><RoomNav room={room} onNav={onNav} hass={hass} /></div>
        </div>

        {/* le confort de la pièce : l'indice, puis une pastille par mesure ; un tap ouvre la fiche et son historique */}
        {confortPiece && <BarreConfort confort={confortPiece} onOpen={onOpenComfort} />}

        {ents.length > 0 && <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 19, color: 'var(--o-text2)' }}>{tr('Appareils de la pièce')}</div>
          {ents.some(e => e.indexOf('switch.') === 0) && <Suspense fallback={null}><PuissancePiece hass={hass} ids={ents} /></Suspense>}
        </div>}
        {/* appareils de la pièce — mêmes cartes que les vues dédiées */}
        {ents.length
          ? <div ref={ed.gridRef} {...ranger} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {blocs.map((bloc, bi) => (
              // Hors édition, un intertitre sans carte ne s'affiche pas.
              (!edit && bloc.titre && !bloc.cartes.length) ? null : (
              <div key={bloc.titre || 'b' + bi} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {bloc.titre && (edit
                  ? <EditableCard plat ed={ed} id={bloc.titre} nom={nomDe(bloc.titre)} onEdit={setCardEdit}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 19, color: 'var(--o-text2)' }}>
                        <Fi i="apps" size={16} color="var(--o-ok)" />{nomDe(bloc.titre)}
                      </div>
                    </EditableCard>
                  : <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 19, color: 'var(--o-text2)' }}>
                      <Fi i="apps" size={16} color="var(--o-ok)" />{nomDe(bloc.titre)}
                    </div>)}
                <div className="grid-roomdev grid-dense" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(232px,1fr))', columnGap: 16, rowGap: 8 }}>
              {bloc.cartes.map(id => {
                const zone = id.indexOf('zone:') === 0 ? climateZones(S).find(z => z.id === id.slice(5)) : null;
                const lbl = roomLabelOf(room, id);
                const compacte = !zone && ed.estCompact(id);
                const card = compacte ? dc.compact(id, lbl) : dc.card(id, lbl, zone);
                if (!edit) return <Anim key={id} id={id} i={ents.indexOf(id)} className={(ed.estLarge(id) ? 'o-cvw2 ' : '') + (compacte ? 'o-cvrow1' : '')}>{card}</Anim>;
                return <EditableCard key={id} ed={ed} id={id} nom={nomDe(id)} onEdit={setCardEdit} hass={hass}>{card}</EditableCard>;
              })}
              {edit && bi === blocs.length - 1 && <CarteAjout onClick={() => setAddSheet(true)} />}
                </div>
              </div>)
            ))}
            </div>
          : <div style={{ padding: '40px 0', textAlign: 'center', fontSize: 13, color: 'var(--o-text3)', fontWeight: 500 }}>
            {/* La découverte range par ZONE Home Assistant (decouverte.jsx) : la pièce vide dit quoi faire, plus une règle de nom
              * que Loggia n'applique qu'aux volets et aux médias (audit du 10/12, I3). */}
            {tr('Aucun appareil détecté pour cette pièce.')}<br /><span style={{ fontSize: 12 }}>{tr('Rien n’est rangé dans la zone « {room} » de Home Assistant. Donnez-lui ses appareils, ils apparaîtront ici.', { room })}</span></div>}
        {/* Pas de journal sous les appareils : retire le 14/09 (retour user).
          * Le journal vit dans la vue Securite, avec ses ouvrants et son alarme. */}
        {/* Les fiches des cartes (lumière, volet, climat…) : dc.card pose
          * l'état, dc.sheets MONTE la fiche — sans lui, taper une carte ne
          * faisait rien (« popup inactif », retour du 30/08). */}
        {dc.sheets}
        {addSheet && <ComposeurCartes piece={room} dc={dc} hass={hass} present={ents} onToggle={ed.toggle} onClose={() => setAddSheet(false)}
          pied={<button onClick={addSection} style={editBtn(false)}>{tr('Ajouter un titre')}</button>} />}
        {cardEdit && <CardEditSheet ed={ed} id={cardEdit} nom={nomDe(cardEdit)} origine={origineDe(cardEdit)} hass={hass} piece={room} onClose={() => setCardEdit(null)} />}
        {comfort && piece && <RoomComfortModal piece={piece} hass={hass} bruitId={bruitId} onClose={() => setComfort(false)} />}
      </div>
    </main>
  );
}

export { Sparkline, RoomComfortModal, RoomView };
