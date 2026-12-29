/* Le plan dans la section Pieces de l'Accueil (chantier Plan 3D).
 *
 * Charge PARESSEUSEMENT par App.jsx : qui reste sur « Cartes » ne paie ni
 * three.js ni le modele. Ce fichier fait le lien entre l'Accueil et le plan :
 *   — quel plan : celui de l'etage choisi (sa puce), sinon « maison » ;
 *   — d'ou : la route authentifiee du composant, ou la maison de la demo ;
 *   — la teinte des sols : un degrade de 18 a 24 °C (planmaison.js, 15/12) ;
 *   — l'import (administrateur) et la liaison au toucher en mode edition.
 *
 * Le plan de la maison (15/12, sur la maquette retenue) ajoute : une etiquette
 * par piece (temperature, humidite, mesure ancienne, mode enfant), une legende,
 * les vues 3D / Dessus et « Recadrer », la rangee des pieces sous le plan, et
 * le panneau d'une piece — a droite sur grand ecran, feuille par le bas au
 * telephone. Toucher une piece l'OUVRE dans ce panneau : jamais de commande au
 * toucher ; la piece entiere s'ouvre par « Ouvrir la pièce ».
 *
 * Tout l'etat partage vit dans la cle commune `loggia_plan3d` :
 *   { plans: { <etage>: { version, nom, taille, date } },   (ecrit par le serveur)
 *     liens: { <etage>: { <nom d'objet>: lien } } }          (ecrit ici)
 */
import { useState } from 'react';
import Plan3D, { chargeurServeur } from './plan3d.jsx';
import { FeuilleImportPlan, FeuilleLienPlan, changerLien } from './plan3dimport.jsx';
import { btnPrimaire, btnSecondaire } from './views/parcommun.jsx';
import { cfgVal, cfgSet } from './state.js';
import { verdictMesure } from './confort.js';
import { tr } from './i18n.js';
import { Fi, Bascule, BottomSheet, CROIX, DESSIN_CROIX } from './ui.jsx';
import { fmtDegres, fmtPourcent, nombre, dureeMinutes, INSECABLE } from './format.js';
import { commanderService } from './actions.js';
import { avancerLumieres } from './lumieresetat.js';
import { teinteDegrade, rgbDe, etatMesure, ageMesure, pieceProtegee, DEGRADE_DE, DEGRADE_MILIEU, DEGRADE_A } from './planmaison.js';
import { vif } from './ambrevif.js';

const CLE = 'loggia_plan3d';
const enDemo = () => typeof window !== 'undefined' && !!window.__loggiaDemo;
const URL_DEMO = () => (import.meta.env && import.meta.env.BASE_URL ? import.meta.env.BASE_URL : '/') + 'demo/maison-demo.glb';
const HACHURES = 'repeating-linear-gradient(45deg, var(--o-text3) 0 2px, transparent 2px 5px)';
/* Le panneau d'une piece sur grand ecran : 320 px, jamais plus de 48 % du plan. */
const LARGEUR_PANNEAU = 'calc(min(320px, 48%)';
const VERRE = { background: 'var(--o-fond-fenetre)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', border: '1px solid var(--o-bd1)' };

/** Une temperature en °C, quelle que soit l'unite du capteur. */
function celsius(hass, piece) {
  const live = piece && piece.live;
  if (!live || live.temp == null || !Number.isFinite(Number(live.temp))) return null;
  const st = hass && hass.states && live.tempId ? hass.states[live.tempId] : null;
  const unite = st && st.attributes && st.attributes.unit_of_measurement;
  const v = Number(live.temp);
  return unite === '°F' ? (v - 32) * 5 / 9 : v;
}

/** Les trois couleurs du degrade, lues sur le theme applique a chaque rendu :
 * un changement de theme redessine l'Accueil, et le plan avec lui. */
function couleursDegrade() {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return null;
  const cs = getComputedStyle(document.documentElement);
  const lire = (n) => rgbDe(cs.getPropertyValue(n));
  return { froid: lire('--o-cold'), milieu: lire('--o-text1'), chaud: lire('--o-warn2') };
}

/**
 * @param pieces  les pieces de l'Accueil (celles de l'etage choisi)
 * @param etage   l'etage choisi (sa puce), ou null pour « Tous »
 * @param etages  [{ id, nom }] — les etages habites
 * @param zones   [{ id, name }] — les zones de HA, pour relier un objet
 * @param lampesDe (nom) => [{ id, name, on, bri }] — les lumieres d'une piece, celles de sa carte
 * @param onPiece (nom) => ouvrir la piece entiere
 */
export default function PlanPieces({ hass, pieces = [], etage = null, etages = [], zones = [], edition = false, admin = false, etroit = false, onPiece, onEntite, lampesDe = null }) {
  const [, relire] = useState(0);
  const [importer, setImporter] = useState(false);
  const [objet, setObjet] = useState(null);
  const [choisie, setChoisie] = useState(null);
  const [vue, setVue] = useState('3d');
  const [recadrage, setRecadrage] = useState(0);
  const couleurs = couleursDegrade();
  const demo = enDemo();
  const valeur = cfgVal(CLE, null) || {};
  const ici = etage || 'maison';
  const fiche = (valeur.plans || {})[ici] || null;
  const liens = (valeur.liens || {})[ici] || null;
  const enfant = cfgVal('loggia_enfant', null);
  const S = (hass && hass.states) || {};
  const maintenant = Date.now();

  const infos = pieces.map((p) => {
    const t = celsius(hass, p);
    const st = p.live && p.live.tempId ? S[p.live.tempId] : null;
    /* Sans entite d'etat (l'ecran d'avant la connexion), la valeur de la carte fait foi. */
    const mesure = t == null ? 'absente' : st ? etatMesure(st, maintenant) : 'fraiche';
    return {
      piece: p, t, mesure, age: mesure === 'ancienne' ? ageMesure(st, maintenant) : null,
      protegee: pieceProtegee(p, zones, enfant),
      vue: { name: p.name, area: p.live && p.live.area, teinte: teinteDegrade(t, couleurs), hachure: mesure !== 'fraiche' },
    };
  });
  const vues = infos.map((x) => x.vue);
  const avecEnfant = infos.some((x) => x.protegee);
  const avecHachures = infos.some((x) => x.mesure !== 'fraiche');
  const ouverte = choisie ? infos.find((x) => x.piece.name === choisie) || null : null;

  const charger = demo
    ? () => (ici === 'maison' ? fetch(URL_DEMO()).then((r) => r.arrayBuffer()) : Promise.reject(Object.assign(new Error('plan_absent'), { code: 'plan_absent' })))
    : chargeurServeur(hass, ici);

  const poserLien = (nom, lien) => {
    cfgSet({ [CLE]: changerLien(cfgVal(CLE, null), ici, nom, lien) });
    relire((n) => n + 1);
  };
  /* Toucher la piece deja ouverte la referme (grand ecran) ; au telephone la
   * feuille a sa croix. */
  const choisir = (nom) => setChoisie((c) => (c === nom && !etroit ? null : nom));

  const peutImporter = admin && !demo;
  const boutonImport = peutImporter
    ? <button type="button" style={btnPrimaire} onClick={() => setImporter(true)}>{tr('Importer un plan')}</button>
    : <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)', maxWidth: 360 }}>{tr('Un administrateur peut importer le plan 3D de la maison.')}</span>;

  const etiquettes = edition ? null : infos.map((x) => ({
    cle: x.piece.name,
    /* Compactes au telephone, et quand le panneau prend la moitie du plan. */
    contenu: <EtiquettePiece info={x} choisie={choisie === x.piece.name} etroit={etroit} onChoisir={() => choisir(x.piece.name)} />,
  }));

  const panneau = ouverte && !edition ? (
    <PanneauPiece info={ouverte} hass={hass} lampes={lampesDe ? lampesDe(ouverte.piece.name) || [] : []}
      feuille={etroit} onOuvrir={() => { if (onPiece) onPiece(ouverte.piece.name); }}
      onFiche={onEntite} onFermer={() => setChoisie(null)} />
  ) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Sur grand ecran, le panneau passe DEVANT le plan, a droite : le plan
        * garde tout le cadre, comme sur sa maquette (18/12) — resserre a gauche
        * du panneau, il devenait trop petit. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          <Plan3D hass={hass} charger={charger} cle={ici + ':' + ((fiche && fiche.version) || (demo ? 'demo' : '0'))}
            liens={liens} pieces={vues}
            edition={edition && admin} selection={objet && objet.nom}
            etiquettes={etiquettes} vue={vue} recadrage={recadrage} choisie={edition ? null : choisie}
            hauteur={etroit ? 380 : null}
            onPiece={edition ? onPiece : choisir} onEntite={onEntite} onObjet={setObjet} vide={boutonImport}>
            {!etroit && <Legende enfant={avecEnfant} hachures={avecHachures} />}
            <CommandesVue vue={vue} onVue={setVue} onRecadrer={() => setRecadrage((n) => n + 1)} />
            {panneau && !etroit && panneau}
          </Plan3D>
          {!edition && infos.length > 0 && <RangeePieces infos={infos} choisie={choisie} onChoisir={choisir} />}
          {!edition && etroit && <Legende etroit enfant={avecEnfant} hachures={avecHachures} />}
      </div>
      {panneau && etroit && (
        <BottomSheet onClose={() => setChoisie(null)} title={ouverte.piece.name}>
          {() => panneau}
        </BottomSheet>
      )}
      {edition && admin && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: '1 1 240px', fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)' }}>
            {tr('Touchez un objet du plan pour le relier à un appareil ou à une pièce.')}
          </span>
          {peutImporter && <button type="button" style={btnSecondaire} onClick={() => setImporter(true)}>{fiche ? tr('Remplacer le plan') : tr('Importer un plan')}</button>}
        </div>
      )}
      {importer && (
        <FeuilleImportPlan hass={hass} etage={ici} existe={!!fiche} pieces={vues}
          etages={etages.length ? [{ id: 'maison', name: tr('Toute la maison') }, ...etages.map((e) => ({ id: e.id, name: e.nom }))] : []}
          onClose={() => setImporter(false)} onFait={() => relire((n) => n + 1)} />
      )}
      {objet && (
        <FeuilleLienPlan hass={hass} objet={objet} zones={zones} onLien={poserLien} onClose={() => setObjet(null)} />
      )}
    </div>
  );
}

/* La mesure d'une piece : « 21,4° » ou « — ». */
const degres = (t) => (t == null ? '—' : fmtDegres(t));

/** L'etiquette d'une piece, posee sur son sol. */
function EtiquettePiece({ info, choisie, etroit, onChoisir }) {
  const { piece, t, mesure, age, protegee } = info;
  const hum = piece.live && piece.live.hum != null && Number.isFinite(Number(piece.live.hum)) ? Number(piece.live.hum) : null;
  return (
    <button type="button" onClick={onChoisir} aria-pressed={choisie}
      aria-label={piece.name + ', ' + (t == null ? tr('Pas de mesure') : degres(t))}
      style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
        padding: etroit ? '4px 7px' : '6px 10px', borderRadius: 10, maxWidth: etroit ? 92 : 140, textAlign: 'center',
        ...VERRE, border: '1px solid ' + (choisie ? 'var(--o-accent)' : 'var(--o-bd1)'), boxShadow: '0 2px 10px rgba(0,0,0,.25)' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, maxWidth: '100%', fontSize: etroit ? 11 : 11.5, fontWeight: 700, color: 'var(--o-text2)' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{piece.name}</span>
        {protegee && <Fi i="lock" size={etroit ? 9 : 10} color="var(--o-text2)" />}
      </span>
      <span style={{ fontSize: etroit ? 13 : 15, fontWeight: 800, color: t == null ? 'var(--o-text3)' : 'var(--o-text)', lineHeight: 1.15 }}>{degres(t)}</span>
      {mesure === 'ancienne' && age != null
        ? <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-warn)', whiteSpace: 'nowrap' }}>{tr('il y a {d}', { d: dureeMinutes(age) })}</span>
        : mesure === 'absente'
          ? (!etroit && <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap' }}>{tr('Pas de mesure')}</span>)
          : (!etroit && hum != null && <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--o-text3)' }}>{fmtPourcent(hum)}</span>)}
    </button>
  );
}

/** La legende : en bas a gauche du plan ; au telephone, une ligne sous la
 *  rangee des pieces — posee sur un plan de 390 px, elle en cachait le tiers. */
function Legende({ etroit, enfant, hachures }) {
  const petit = { fontSize: 11, fontWeight: 500, color: 'var(--o-text3)' };
  const barre = (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span aria-hidden="true" style={{ display: 'block', width: etroit ? 110 : 170, height: 6, borderRadius: 3, background: 'linear-gradient(90deg, var(--o-cold), var(--o-text1), ' + vif('var(--o-warn2)') + ')' }} />
      <span aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', width: etroit ? 110 : 170, ...petit }}>
        <span>{DEGRADE_DE}</span><span>{DEGRADE_MILIEU}</span><span>{DEGRADE_A + INSECABLE + '°C'}</span>
      </span>
    </span>
  );
  const reperes = (hachures || enfant) && (
    <span style={{ display: 'flex', flexWrap: 'wrap', columnGap: 12, rowGap: 4, ...petit }}>
      {hachures && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: HACHURES, border: '1px solid var(--o-bd1)', flexShrink: 0 }} />
        {etroit ? tr('Mesure ancienne') : tr('Mesure ancienne ou absente')}
      </span>}
      {enfant && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Fi i="lock" size={11} />{tr('Mode enfant')}</span>}
    </span>
  );
  if (etroit) {
    return (
      <div aria-label={tr('Température par pièce')} role="note" style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: '0 2px' }}>
        {barre}{reperes}
      </div>
    );
  }
  return (
    <div style={{ position: 'absolute', left: 10, bottom: 10, display: 'flex', flexDirection: 'column', gap: 6, padding: '9px 12px', borderRadius: 12,
      ...VERRE, maxWidth: 'calc(100% - 150px)' }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--o-text1)' }}>{tr('Température par pièce')}</span>
      {barre}{reperes}
    </div>
  );
}

/** 3D / Dessus et « Recadrer », en bas a droite du plan. */
function CommandesVue({ vue, onVue, onRecadrer }) {
  const bouton = (on) => ({ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', minHeight: 34, minWidth: 34, padding: '0 11px', borderRadius: 9,
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: 12, fontWeight: 700,
    background: on ? 'var(--o-accent-fond)' : 'transparent', color: on ? '#fff' : 'var(--o-text1)' });
  return (
    <div style={{ position: 'absolute', right: 10, bottom: 10, display: 'flex', gap: 6 }}>
      <div role="group" aria-label={tr('Vue du plan')} style={{ display: 'flex', gap: 2, padding: 3, borderRadius: 12, ...VERRE }}>
        <button type="button" aria-pressed={vue === '3d'} onClick={() => onVue('3d')} style={bouton(vue === '3d')}><Fi i="cube" size={13} />{tr('3D')}</button>
        <button type="button" aria-pressed={vue === 'dessus'} onClick={() => onVue('dessus')} style={bouton(vue === 'dessus')}><Fi i="border-all" size={13} />{tr('Dessus')}</button>
      </div>
      <button type="button" onClick={onRecadrer} aria-label={tr('Recadrer')} title={tr('Recadrer')}
        style={{ ...bouton(false), padding: 0, width: 40, borderRadius: 12, ...VERRE }}>
        <Fi i="expand" size={14} />
      </button>
    </div>
  );
}

/** La rangee des pieces sous le plan : une ligne, qui defile si elle deborde. */
function RangeePieces({ infos, choisie, onChoisir }) {
  return (
    <div role="group" aria-label={tr('Pièces du plan')} style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', paddingBottom: 2 }}>
      {infos.map(({ piece, t, mesure, protegee }) => {
        const on = choisie === piece.name;
        return (
          <button key={piece.name} type="button" aria-pressed={on} onClick={() => onChoisir(piece.name)}
            style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', flexShrink: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1, minHeight: 44, padding: '6px 12px', borderRadius: 12,
              background: on ? 'var(--o-accent-fond)' : 'var(--o-s1)', border: '1px solid ' + (on ? 'transparent' : 'var(--o-bd1)') }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 700, color: on ? '#fff' : 'var(--o-text1)', whiteSpace: 'nowrap' }}>
              {piece.name}{protegee && <Fi i="lock" size={10} />}
            </span>
            <span style={{ fontSize: 11.5, fontWeight: 500, color: on ? '#fff' : mesure === 'ancienne' ? 'var(--o-warn)' : 'var(--o-text3)', whiteSpace: 'nowrap' }}>
              {t == null ? tr('Pas de mesure') : degres(t)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Le panneau d'une piece : sa mesure, ses lumieres, « Ouvrir la pièce ».
 *  `feuille` : dans la feuille du telephone (sa croix est celle de la feuille). */
function PanneauPiece({ info, hass, lampes, feuille, onOuvrir, onFiche, onFermer }) {
  const { piece, t, mesure, age, protegee } = info;
  const z = t == null ? null : verdictMesure('temp', t);
  const live = piece.live || {};
  const hum = live.hum != null && Number.isFinite(Number(live.hum)) ? Number(live.hum) : null;
  const co2 = live.co2 != null && Number.isFinite(Number(live.co2)) ? Number(live.co2) : null;
  const allumees = lampes.filter((l) => l.on).length;
  /* L'interrupteur d'une lampe : un geste voulu, comme sur sa carte. L'avance
   * (lumieresetat.js) le montre tout de suite ; Home Assistant fait foi. */
  const basculer = (l) => {
    const S = (hass && hass.states) || {};
    const on = !l.on;
    const r = commanderService(hass, l.id, l.domain || l.id.split('.')[0], on ? 'turn_on' : 'turn_off', { entity_id: l.id });
    if (r != null) avancerLumieres([l.id], on, S);
  };
  const titre = <span style={{ fontSize: 19, fontWeight: 800, color: 'var(--o-text)' }}>{piece.name}</span>;
  const sousTitre = <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)' }}>
    {lampes.length ? tr('Lumières allumées : {n} sur {m}', { n: allumees, m: lampes.length }) : tr('Aucune lumière')}
  </span>;
  const hachure = <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: HACHURES, flexShrink: 0 }} />;
  return (
    <div style={feuille ? null : { position: 'absolute', top: 10, right: 10, maxHeight: 'calc(100% - 76px)', width: LARGEUR_PANNEAU + ')', boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', padding: 16, borderRadius: 14, overflowY: 'auto', ...VERRE, background: 'var(--o-fond-fenetre)',
      backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', boxShadow: '0 8px 30px rgba(0,0,0,.3)' }}>
      {feuille ? (
        /* Le nom et la croix viennent de la feuille (son `title`) ; reste la ligne des lumieres. */
        <div style={{ marginTop: -6 }}>{sousTitre}</div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>{titre}{sousTitre}</div>
          <button type="button" onClick={onFermer} aria-label={tr('Fermer le panneau')} title={tr('Fermer le panneau')} style={DESSIN_CROIX}>{CROIX}</button>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 12px', marginTop: 12, fontSize: 13, fontWeight: 700, color: 'var(--o-text1)' }}>
        {z && <span style={{ padding: '3px 9px', borderRadius: 999, border: '1px solid var(--o-bd1)', color: z.c, fontSize: 12 }}>{z.t}</span>}
        <span>{degres(t)}</span>
        {hum != null && <span style={{ color: 'var(--o-text2)' }}>{fmtPourcent(hum)}</span>}
        {co2 != null && <span style={{ color: 'var(--o-text2)' }}>{nombre(co2, 0) + INSECABLE + 'ppm'}</span>}
      </div>
      {(mesure !== 'fraiche' || protegee) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10, fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)' }}>
          {mesure === 'ancienne' && age != null && <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>{hachure}{tr('Dernière mesure il y a {d}', { d: dureeMinutes(age) })}</span>}
          {mesure === 'absente' && <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>{hachure}{tr('Pas de mesure de température')}</span>}
          {protegee && <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}><Fi i="lock" size={12} />{tr('Mode enfant')}</span>}
        </div>
      )}
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--o-text2)', marginTop: 18, marginBottom: 4 }}>{tr('Lumières')}</div>
      {lampes.length === 0 && <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)', padding: '6px 0' }}>{tr('Aucune lumière dans cette pièce.')}</div>}
      {lampes.map((l) => (
        <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, borderTop: '1px solid var(--o-bd1)' }}>
          <button type="button" onClick={() => { if (onFiche) onFiche(l.id); }}
            style={{ all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
            <Fi i="bulb" size={16} color={l.on ? 'var(--o-lampe)' : 'var(--o-text3)'} />
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--o-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
              <span style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--o-text3)' }}>
                {l.on ? (l.dimmable && Number(l.bri) > 0 ? tr('Allumée') + ' · ' + fmtPourcent(l.bri) : tr('Allumée')) : tr('Éteinte')}
              </span>
            </span>
          </button>
          <Bascule on={!!l.on} cb={() => basculer(l)} nom={l.name} />
        </div>
      ))}
      <button type="button" onClick={onOuvrir}
        style={{ ...btnSecondaire, width: '100%', justifyContent: 'center', minHeight: 44, marginTop: 16, boxSizing: 'border-box' }}>
        {tr('Ouvrir la pièce')}<Fi i="angle-small-right" size={14} />
      </button>
    </div>
  );
}
