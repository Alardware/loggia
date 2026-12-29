/* ── La fiche d'un scénario, chargée à la demande (contre-relecture du lot 3 des capteurs, 19/10) ──────────────────────────
 *
 * Elle a quitté App.jsx, et le démarrage avec elle (le lot 3 y ajoutait ce que l'audit des capteurs demandait). Elle n'importe
 * jamais App.jsx : la vue Scénarios lui passe les briques des fiches de là-bas (`briques` : `ChoixIcone`, `FicheRangee`,
 * `RmBascule`, `boutonEdition`, `BOUTON_PETIT`).
 *
 * La fiche d'un scénario : nom, nature — composé par Loggia, ou lié à une
 * scène ou un script de Home Assistant —, les actions (famille, geste, portée,
 * pièce, valeur, moment), puis l'icône et sa teinte (27/12, U26), sur l'Accueil ou non, masqué ou non ; « Remettre d'origine » pour un
 * scénario de Loggia qu'on a touché, « Supprimer » pour un des siens.
 */
import { useState, useEffect } from 'react';
import { tr, trSens } from './i18n.js';
import { BottomSheet, TitreFeuille, ListeChoix, Fi, Saisie } from './ui.jsx';
import { NOMS_ICONES_SCENARIO } from './nomsicones.js';
import { estRefus, raisonEchec } from './refus.js';
import { vif } from './ambrevif.js';
import { GESTES_SCENARIO as GESTES_SCN, FAMILLES as FAMILLES_SCN, PORTEES as PORTEES_SCN, NOMS_INTEGRES, NOMS_FAMILLES, NOMS_GESTES, NOMS_PORTEES, NOMS_CONDITIONS,
  ICONES_FAMILLES, TEINTES_SCENARIO, ICONES_SCENARIO, teinteScenario, actionVide, scenarioVide, versEnregistrement, compterEtats, libelleEtats } from './scenarios.js';

/* Le fondu et le blanc d'une action lumières (ADR 0304), facultatifs : la lampe fait le fondu elle-même (`transition`), le blanc
 * va aux lampes qui le prennent, borné par chacune — au serveur. Des secondes ; des kelvins, ceux des blancs nommés de la fiche
 * d'une lumière (lumieresfiche.js, `BLANCS_NOMMES()`), pour que la puce et la fiche disent le même mot du même blanc. */
const FONDUS = [0, 3, 10, 60, 180];
const BLANCS = () => [[0, tr('Aucun')], [2200, tr('Chaude')], [4000, tr('Neutre')], [6500, tr('Froide')]];
const dureeFondu = (s) => (!s ? tr('Aucun') : s < 60 ? tr('{n} s', { n: s }) : tr('{n} min', { n: Math.round(s / 60) }));
/* Ce que les lampes VISÉES par l'action savent faire : `lampes` de `loggia/scenarios/etat` — toute la maison, les pièces de vie,
 * chaque pièce (la sienne, sinon celle du scénario). Un serveur d'avant ne le dit pas : ni fondu ni blanc, il ne les garderait pas. */
function capacitesVisees(a, lampes, pieceScenario) {
  const p = a.portee || 'maison';
  const c = lampes ? (p === 'piece' ? (lampes.pieces || {})[a.piece || pieceScenario || ''] : lampes[p]) : null;
  return { fondu: !!(c && c.fondu), blanc: !!(c && c.blanc) };
}
/* LA puce de la fiche — teinte, nature, gestes, portées, moments, fondu, blanc : choisie, bleu plein et texte blanc (sa règle des
 * puces, sans exception, 31/10). La teinte du scénario n'en est jamais le fond : elle reste le point de chaque puce de teinte. */
// « Supprimer » armé : le rouge plein de la feuille d'un profil (parametres.jsx), par-dessus son dessin au repos.
const SUPPR_ARME = { background: 'var(--o-bad)', color: '#fff' };
const puce = (on) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 9, cursor: 'pointer', fontSize: 12.5, fontWeight: 700,
  border: 'var(--o-bw,1px) solid ' + (on ? 'transparent' : 'var(--o-bd2)'), background: on ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: on ? '#fff' : 'var(--o-text1)' });

/* Les scénarios de Loggia dont le serveur trouve la pièce tout seul : celle de la télévision, celle de l'enceinte (scenarios.py, `piece_de`).
 * Pour tout autre, « Une pièce » sans pièce choisie ne vise rien au lancement. */
const PIECE_D_OFFICE = ['cinema', 'musique'];

/* L'échec d'un enregistrement qui n'est pas un refus du serveur (audit du 10/12, I6) : la phrase traduite que lance
 * app/scenarios.jsx quand Home Assistant manque, sinon « Enregistrement impossible. » — le détail brut va à la console. */
function echecLocal(e) {
  const injoignable = tr('Home Assistant n’est pas joignable.');
  if (e && e.message === injoignable) return injoignable;
  if (e) console.warn('Loggia : scénario non enregistré', e);
  return tr('Enregistrement impossible.');
}

export default function FicheScenario({ scenario = null, pieces = [], liens = [], lampes = null, onEnregistrer, onClose, briques, natureInitiale = null, capturer = null }) {
  const { ChoixIcone, FicheRangee, RmBascule, boutonEdition, BOUTON_PETIT } = briques;
  const existant = !!scenario;
  const [s, setS] = useState(() => scenario ? { ...scenario, nom: scenario.nom || '', actions: (scenario.actions || []).map(a => ({ ...a })) } : scenarioVide());
  const maj = (patch) => setS(v => ({ ...v, ...patch }));
  const [nature, setNature] = useState(natureInitiale || (scenario && scenario.lien ? 'lie' : scenario && scenario.etats ? 'maison' : 'compose'));
  const [natureDepart] = useState(nature);
  const [err, setErr] = useState('');
  const [attente, setAttente] = useState(false);
  /* Supprimer un scénario partait d'un seul toucher (audit du 12/11, lot 4, I2). Deux appuis, comme la feuille d'un profil :
   * le premier arme le bouton, rouge plein et « Supprimer ? » (audit du 10/12, I2) ; sans second appui, il se désarme seul au bout de 4 s.
   * « Remettre d'origine » fait de même (27/12, U30) : il effaçait d'un appui tout ce qu'on avait changé. `arme` : lequel des deux. */
  const [arme, setArme] = useState('');
  useEffect(() => { if (!arme) return undefined; const t = setTimeout(() => setArme(''), 4000); return () => clearTimeout(t); }, [arme]);
  /* « La maison telle qu'elle est » (06/11, étape 8 du rapport sur l'usage) : on règle lumières et volets à la main, on
   * ouvre la fiche, on donne un nom. L'état est lu au serveur (`capturer`, les règles d'un scénario composé : jamais une
   * veilleuse), montré ici, envoyé avec le scénario ; chaque choix — l'étendue, les familles — relit la maison. */
  const etatsInit = (scenario && scenario.etats) || null;
  const [familles, setFamilles] = useState(() => {
    const ids = Object.keys(etatsInit || {});
    const f = ['lumieres', 'volets'].filter(x => !ids.length || ids.some(id => (id.indexOf('cover.') === 0) === (x === 'volets')));
    return f.length ? f : ['lumieres', 'volets'];
  });
  const [etendue, setEtendue] = useState(etatsInit && scenario.piece ? 'piece' : 'maison');
  const [pieceCap, setPieceCap] = useState((etatsInit && scenario.piece) || '');
  const [lecture, setLecture] = useState('');   // '' : lue ; 'attente' ; sinon le refus, dit
  const reprendre = async (f = familles, e = etendue, p = pieceCap) => {
    if (!capturer) return;
    if (!f.length || (e === 'piece' && !p)) { maj({ etats: {} }); setLecture(''); return; }
    setLecture('attente');
    try { maj({ etats: await capturer(f, e, e === 'piece' ? p : null) }); setLecture(''); }
    catch (x) { setLecture(estRefus(x) ? raisonEchec(x) : ((x && x.message) || tr('Lecture impossible.'))); }
  };
  useEffect(() => { if (nature === 'maison' && !etatsInit) reprendre(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const choisirNature = (n) => { setNature(n); if (n === 'maison' && !(s.etats && Object.keys(s.etats).length)) reprendre(); };
  const basculerFamille = (f) => { const v = familles.includes(f) ? familles.filter(x => x !== f) : [...familles, f]; setFamilles(v); reprendre(v); };
  const choisirEtendue = (e) => { setEtendue(e); reprendre(familles, e); };
  const choisirPiece = (p) => { setPieceCap(p); reprendre(familles, 'piece', p); };
  const t = teinteScenario(s);
  const nomIntegre = existant && scenario.integre ? NOMS_INTEGRES()[scenario.id] : '';
  /* Ce qui manque pour enregistrer, dit sous le bouton grisé (27/12, U29) : un nom, une action, la pièce d'une action. Un scénario
   * déjà là ne se voit réclamer que ce qu'on vient d'y toucher : le masquer ou le renommer passe toujours. */
  const composeTouche = !existant || nature !== natureDepart || JSON.stringify(s.actions) !== JSON.stringify(scenario.actions || []);
  const pieceDOffice = existant && (!!scenario.piece_effective || PIECE_D_OFFICE.includes(scenario.id));
  const sansPiece = (a) => a.famille !== 'alarme' && a.portee === 'piece' && !a.piece && !pieceDOffice;
  const manque = !existant && !(s.nom || '').trim() ? tr('Donnez un nom au scénario.')
    : nature === 'lie' ? (s.lien ? '' : tr('Choisissez une scène ou un script.'))
      : nature === 'maison' || !composeTouche ? ''
        : !s.actions.length ? tr('Ajoutez au moins une action.')
          : s.actions.some(sansPiece) ? tr('Choisissez une pièce.') : '';
  const pret = !manque && !attente;
  // Sans `outline: none` (23/09, plan M7) : posé en style en ligne, il battait
  // la règle `:focus-visible` de la feuille et le champ focalisé ne se voyait
  // plus au clavier. L'anneau d'accent revient, ici comme ailleurs.
  const champ = { width: '100%', boxSizing: 'border-box', padding: '10px 13px', borderRadius: 10, background: 'var(--o-s1)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-text)', fontSize: 13, fontWeight: 500 };
  const etiquette = { fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', margin: '14px 2px 7px' }; // casse de phrase (audit du 08/12, A6)
  const note = { fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', margin: '6px 2px 0' };
  const secondaire = { padding: '11px 14px', borderRadius: 14, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'var(--o-s1)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-text1)' };
  const majAction = (i, patch) => setS(v => ({ ...v, actions: v.actions.map((a, k) => k === i ? { ...a, ...patch } : a) }));
  const retirerAction = (i) => setS(v => ({ ...v, actions: v.actions.filter((_, k) => k !== i) }));
  const ajouterAction = (famille) => setS(v => ({ ...v, actions: [...v.actions, actionVide(famille)] }));
  const envoyer = async (close, patch) => {
    setAttente(true); setErr('');
    try { await onEnregistrer(patch); close(); }
    /* Un refus du composant se dit par son code, dans la langue de l'écran :
     * « trop de scenarios (24 au plus) » s'affichait tel quel, en français
     * sans accents, dans les sept langues (audit du 03/10). Ce qui n'est pas
     * un refus garde son texte, déjà traduit — « Home Assistant n'est pas
     * joignable ». */
    // Un refus du serveur se dit par sa phrase ; sinon la seule phrase traduite qu'App lance (« pas joignable »), et tout autre
    // message brut part à la console (audit du 10/12, I6).
    catch (e) { setErr(estRefus(e) ? raisonEchec(e) : echecLocal(e)); setAttente(false); }
  };
  const valider = (close) => {
    if (!pret || lecture === 'attente') return;
    const maison = nature === 'maison';
    if (maison && !(s.etats && Object.keys(s.etats).length)) { setErr(tr('Rien à retenir : aucune lumière ni aucun volet joignable.')); return; }
    const doc = versEnregistrement({ ...s, lien: nature === 'lie' ? s.lien : null, etats: maison ? s.etats : null,
      piece: maison ? (etendue === 'piece' ? pieceCap || null : null) : s.piece });
    if (nature === 'lie' && !doc.lien) { setErr(tr('Choisissez une scène ou un script.')); return; }
    envoyer(close, { enregistrer: doc });
  };
  const optionsLiens = [{ id: '', label: tr('Choisir…') }, ...liens.map(l => ({ id: l.haid, label: l.nom, sub: l.haid }))];
  const optionsPieces = [{ id: '', label: pieceDOffice ? tr('Pièce de la TV ou de l’enceinte') : tr('Choisir…') }, ...pieces.map(p => ({ id: p, label: p }))];
  const [nomsIcones] = useState(() => NOMS_ICONES_SCENARIO());
  const famillesNoms = NOMS_FAMILLES(), gestesNoms = NOMS_GESTES(), porteesNoms = NOMS_PORTEES(), conditionsNoms = NOMS_CONDITIONS();
  const nEtats = compterEtats(s.etats);
  const texteLecture = lecture === 'attente' ? tr('Lecture de la maison…') : lecture
    || (nEtats.lampes || nEtats.volets ? libelleEtats(s.etats) : etendue === 'piece' && !pieceCap ? tr('Choisissez une pièce.') : tr('Rien à retenir : aucune lumière ni aucun volet joignable.'));
  const blocMaison = (
    <>
      <div style={etiquette}>{tr('Étendue')}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {['maison', 'piece'].map(e => <button key={e} aria-pressed={etendue === e} onClick={() => choisirEtendue(e)} style={puce(etendue === e)}>{porteesNoms[e]}</button>)}
        {etendue === 'piece' && <ListeChoix value={pieceCap} options={[{ id: '', label: tr('Choisir…') }, ...pieces.map(p => ({ id: p, label: p }))]} onChange={(v) => choisirPiece(v || '')} label={tr('Pièce')} />}
      </div>
      <div style={etiquette}>{tr('Retenir')}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {['lumieres', 'volets'].map(f => { const on = familles.includes(f); return <button key={f} aria-pressed={on} onClick={() => basculerFamille(f)} style={puce(on)}><Fi i={ICONES_FAMILLES[f]} size={12} />{famillesNoms[f]}</button>; })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12, padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)', border: 'var(--o-bw,1px) solid var(--o-bd2)' }}>
        <span role="status" style={{ flex: 1, minWidth: 160, fontSize: 13, fontWeight: 700, color: lecture && lecture !== 'attente' ? 'var(--o-bad)' : 'var(--o-text1)' }}>{texteLecture}</span>
        {capturer && <button onClick={() => reprendre()} disabled={lecture === 'attente'} style={{ ...secondaire, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', fontSize: 12.5 }}><Fi i="refresh" size={12} />{tr('Reprendre l’état actuel')}</button>}
      </div>
      <div style={note}>{tr('Réglez lumières et volets comme vous les aimez, puis enregistrez : au lancement, chacun reprend cet état. Les veilleuses ne sont jamais touchées.')}</div>
    </>
  );
  return (
    <BottomSheet onClose={onClose}>
      {close => (
        <div style={{ padding: '0 0 8px' }}>
          {/* Ce qui se perdrait d'un geste à côté (27/12, U25, ADR 0432). L'état lu tout seul à l'ouverture n'est pas une saisie ; celui d'un
            * scénario déjà gardé ne change que si on le demande, et se perdait sans un mot (29/12, ADR 0438). */}
          <Saisie v={[{ ...s, etats: etatsInit ? s.etats : null }, nature, familles, etendue, pieceCap]} titre={existant ? tr('Abandonner les changements ?') : tr('Abandonner ce scénario ?')} />
          <TitreFeuille style={{ fontSize: 15, fontWeight: 700 }}>{existant ? tr('Modifier le scénario') : natureInitiale === 'maison' ? tr('Enregistrer la maison') : tr('Ajouter un scénario')}</TitreFeuille>
          <div style={{ ...note, marginTop: 4 }}>{existant && scenario.integre ? tr('Un scénario de Loggia : modifiez-le, ou remettez-le d’origine.')
            : nature === 'maison' ? tr('Retient les lumières et les volets comme ils sont en ce moment.') : tr('Composez-le à partir de ce que la maison possède, ou liez une scène ou un script.')}</div>

          <label htmlFor="o-scn-nom" style={{ ...etiquette, display: 'block' }}>{tr('Nom')}</label>
          {/* eslint-disable-next-line jsx-a11y/control-has-associated-label */}
          <input id="o-scn-nom" value={s.nom} onChange={(e) => maj({ nom: e.target.value })} placeholder={nomIntegre || tr('Apéro, Sieste, Devoirs…')}
            onKeyDown={(e) => { if (e.key === 'Enter') valider(close); }} style={champ} autoFocus={!existant} />

          <div style={etiquette}>{tr('Nature')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button aria-pressed={nature === 'compose'} onClick={() => setNature('compose')} style={puce(nature === 'compose')}>{tr('Composé par Loggia')}</button>
            <button aria-pressed={nature === 'lie'} onClick={() => setNature('lie')} style={puce(nature === 'lie')}>{tr('Lié à Home Assistant')}</button>
            {(capturer || nature === 'maison') && <button aria-pressed={nature === 'maison'} onClick={() => choisirNature('maison')} style={puce(nature === 'maison')}>{tr('La maison telle qu’elle est')}</button>}
          </div>
          {nature === 'maison' ? blocMaison : nature === 'lie' ? (
            <div style={{ marginTop: 10 }}>
              <ListeChoix value={s.lien || ''} options={optionsLiens} onChange={(v) => maj({ lien: v || null })} label={tr('Scène ou script')} />
              {existant && scenario.suggestion && !s.lien && <div style={{ marginTop: 8 }}><button onClick={() => maj({ lien: scenario.suggestion })} style={puce(false)}><Fi i="bulb" size={12} />{tr('Suggestion : {x}', { x: scenario.suggestion })}</button></div>}
              <div style={note}>{tr('Loggia lance cette scène ou ce script, et rien d’autre.')}</div>
            </div>
          ) : (
            <>
              <div style={etiquette}>{tr('Actions')}</div>
              {s.actions.length === 0 && <div style={{ ...note, margin: '0 2px 8px' }}>{tr('Aucune action : ajoutez une famille ci-dessous.')}</div>}
              {s.actions.map((a, i) => (
                <div key={i} style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)', border: 'var(--o-bw,1px) solid var(--o-bd2)', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Fi i={ICONES_FAMILLES[a.famille] || 'bulb'} size={14} color={t.col} />
                    <span style={{ flex: 1, fontSize: 13, fontWeight: 700 }}>{famillesNoms[a.famille] || a.famille}</span>
                    <button onClick={() => retirerAction(i)} title={tr('Retirer')} aria-label={tr('Retirer {x}', { x: famillesNoms[a.famille] || a.famille })} style={{ ...boutonEdition(true), ...BOUTON_PETIT, width: 28, height: 28 }}><Fi i="cross-small" size={12} /></button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {(GESTES_SCN[a.famille] || []).map(g => <button key={g} aria-pressed={a.geste === g} onClick={() => majAction(i, { geste: g })} style={puce(a.geste === g)}>{(gestesNoms[a.famille] || {})[g] || g}</button>)}
                  </div>
                  {a.famille !== 'alarme' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
                      {PORTEES_SCN.map(p => <button key={p} aria-pressed={(a.portee || 'maison') === p} onClick={() => majAction(i, { portee: p })} style={puce((a.portee || 'maison') === p)}>{porteesNoms[p]}</button>)}
                      {a.portee === 'piece' && <ListeChoix value={a.piece || ''} options={optionsPieces} onChange={(v) => majAction(i, { piece: v || null })} label={tr('Pièce')} />}
                    </div>
                  )}
                  {((a.famille === 'lumieres' && a.geste === 'allumer') || a.famille === 'chauffage') && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{a.famille === 'lumieres' ? tr('Luminosité') : tr('Consigne')}</span>
                      <input type="number" aria-label={a.famille === 'lumieres' ? tr('Luminosité') : tr('Consigne')} min={a.famille === 'lumieres' ? 1 : 5} max={a.famille === 'lumieres' ? 100 : 30} step={a.famille === 'lumieres' ? 5 : 0.5}
                        value={a.valeur != null ? a.valeur : (a.famille === 'lumieres' ? 100 : (a.geste === 'eco' ? 17 : 20))}
                        onChange={(e) => majAction(i, { valeur: e.target.value === '' ? null : Number(e.target.value) })} style={{ ...champ, width: 90 }} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{a.famille === 'lumieres' ? '%' : '°C'}</span>
                    </div>
                  )}
                  {a.famille === 'lumieres' && (() => {
                    // Les puces ne se montrent que si une lampe visée sait le faire — ou si un réglage est déjà là, pour le retirer.
                    const c = capacitesVisees(a, lampes, scenario && scenario.piece_effective);
                    const fondu = Number(a.fondu) || 0, blanc = Number(a.blanc) || 0;
                    const rangee = { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' };
                    const titre = { fontSize: 12, fontWeight: 700, color: 'var(--o-text3)', marginRight: 2 };
                    return (
                      <>
                        {(c.fondu || fondu > 0) && (
                          <div role="group" aria-label={tr('Fondu')} style={rangee}>
                            <span style={titre}>{tr('Fondu')}</span>
                            {FONDUS.map(n => <button key={n} aria-pressed={fondu === n} onClick={() => majAction(i, { fondu: n || null })} style={puce(fondu === n)}>{dureeFondu(n)}</button>)}
                          </div>
                        )}
                        {a.geste === 'allumer' && (c.blanc || blanc > 0) && (
                          <div role="group" aria-label={tr('Blanc')} style={rangee}>
                            <span style={titre}>{tr('Blanc')}</span>
                            {BLANCS().map(([k, mot]) => <button key={k} aria-pressed={blanc === k} onClick={() => majAction(i, { blanc: k || null })} style={puce(blanc === k)}>{mot}</button>)}
                          </div>
                        )}
                      </>
                    );
                  })()}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {['toujours', 'nuit', 'jour'].map(c => { const on = (a.si || 'toujours') === c; return <button key={c} aria-pressed={on} onClick={() => majAction(i, { si: c === 'toujours' ? null : c })} style={puce(on)}>{conditionsNoms[c]}</button>; })}
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {FAMILLES_SCN.map(f => <button key={f} onClick={() => ajouterAction(f)} style={puce(false)}><Fi i="plus" size={11} />{famillesNoms[f]}</button>)}
              </div>
              <div style={note}>{tr('Résolu au lancement : une lampe ajoutée demain sera prise. Jamais de désarmement ni de déverrouillage.')}</div>
            </>
          )}

          {/* L'icône et la teinte APRÈS les actions (27/12, U26) : au téléphone, elles prenaient plus de la moitié du premier écran, et ce
            * que fait le scénario commençait sous le bas. */}
          {/* Un scenario garde son icone cote serveur : pas de trait/plein ici,
            * mais la bibliotheque entiere au lieu des quarante d'avant. */}
          <ChoixIcone valeur={s.icone} onChoisir={(ic) => maj({ icone: ic })} suggerees={ICONES_SCENARIO} noms={nomsIcones} />

          <div style={etiquette}>{trSens('Teinte · carte')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {TEINTES_SCENARIO.map(x => { const on = x.id === s.teinte; return (
              <button key={x.id} aria-pressed={on} onClick={() => maj({ teinte: x.id })} style={puce(on)}>
                <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 5, background: vif(x.col), display: 'inline-block' }} />{tr(x.label)}
              </button>
            ); })}
          </div>

          <div style={{ marginTop: 8 }}>
            <FicheRangee premiere titre={tr('Sur l’Accueil')} desc={tr('Dans la rangée des scénarios de l’accueil et de la veille.')}
              droite={<RmBascule on={s.accueil !== false} nom={tr('Sur l’Accueil')} onToggle={() => maj({ accueil: s.accueil === false })} couleur={t.col} />} />
            {existant && <FicheRangee titre={tr('Masqué')} desc={tr('Gardé, mais plus montré nulle part.')}
              droite={<RmBascule on={!!s.masque} nom={tr('Masqué')} onToggle={() => maj({ masque: !s.masque })} couleur={t.col} />} />}
          </div>
          {err && <div style={{ ...note, color: 'var(--o-bad)' }}>{err}</div>}

          <div style={{ display: 'flex', gap: 8, marginTop: 20, alignItems: 'center', flexWrap: 'wrap' }}>
            {existant && scenario.integre && scenario.modifie && <button onClick={() => { if (arme === 'origine') envoyer(close, { reinitialiser: scenario.id }); else setArme('origine'); }} style={{ ...secondaire, transition: 'background var(--o-dur) var(--o-courbe), color var(--o-dur) var(--o-courbe)', ...(arme === 'origine' ? SUPPR_ARME : null) }}>{arme === 'origine' ? tr('{action} ?', { action: tr('Remettre d’origine') }) : tr('Remettre d’origine')}</button>}
            {existant && !scenario.integre && <button onClick={() => { if (arme === 'suppr') envoyer(close, { supprimer: scenario.id }); else setArme('suppr'); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '11px 14px', borderRadius: 14, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'rgba(var(--o-bad-rgb),.12)', border: '1px solid rgba(var(--o-bad-rgb),.45)', color: 'var(--o-bad)', transition: 'background var(--o-dur) var(--o-courbe), color var(--o-dur) var(--o-courbe)', ...(arme === 'suppr' ? SUPPR_ARME : null) }}><Fi i="cross-small" size={12} />{arme === 'suppr' ? tr('{action} ?', { action: tr('Supprimer') }) : tr('Supprimer')}</button>}
            <span style={{ flex: 1 }} />
            <button onClick={() => valider(close)} disabled={!pret} aria-describedby={manque ? 'o-scn-manque' : undefined} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '11px 16px', borderRadius: 14, border: 'none', cursor: pret ? 'pointer' : 'default', fontSize: 13, fontWeight: 700, background: 'var(--o-accent-fond)', color: '#fff', opacity: pret ? 1 : .45 }}><Fi i="plus" size={12} />{tr('Enregistrer')}</button>
          </div>
          {manque && <div id="o-scn-manque" style={{ ...note, textAlign: 'right' }}>{manque}</div>}
        </div>
      )}
    </BottomSheet>
  );
}
