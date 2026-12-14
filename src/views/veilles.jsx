/* Cinq veilles : l'air, les piles, le tarif, les consommables, la collecte.
 *
 * Elles parlent aux téléphones que le composant trouve seul — ceux des
 * personnes à la maison (ADR 0301) —, et au service choisi dans Paramètres ›
 * Alertes en repli. Sans l'un ni l'autre, la page le signale en tête plutôt
 * que de laisser régler des seuils qui ne préviendront personne.
 */
import {
  useMemo, useState
} from 'react';
import { cvName, RegleEntete, usePli , useEtatServeur, ListeChoix, BottomSheet, EntPicker } from '../ui.jsx';
import { ZONE_REGLAGES, CAPITALES, MONO, quandCourt } from './parcommun.jsx';
import { ChampNombre } from './presence.jsx';
import { niveauPile, couleurNiveau, SEUIL_CO2 } from '../attention.js';
import { tr, comparerTextes } from '../i18n.js';
import { nombre } from '../format.js';
import { raisonEchec } from '../refus.js';
import { puce } from '../styles.js';
import { plateformeDe } from '../state.js';
import { uniteTemp, deCelsius, versCelsius, signeTemp } from '../unites.js';
import { sourcesCollecte } from '../collecte.js';
import { seuilDePiece, seuilDeLaRegle, seuilsApres, SEUIL_CHALEUR_BORNES } from '../chaleurpiece.js';
import { ConfortReglages } from './confortepisodes.jsx';

/* Au niveau du module, et non dans le composant.
 *
 * Une fonction declaree dans un corps de composant est recreee a chaque
 * rendu : React voit un type different au meme endroit et remonte tout le
 * sous-arbre. Ici rien ne prend le focus, donc rien ne se voyait — mais le
 * travail etait refait pour rien a chaque frappe, et toute transition CSS en
 * cours repartait de zero. Voir `tests/composants.test.mjs`. */


/* Le seuil d'un consommable (D21, ADR 0319) : dans l'unité du capteur, comme au serveur (`veilles.py`, `_poser_patch`), qui n'a pas de
 * borne haute — un réservoir compté en millilitres reçoit un seuil de 150. 100 au plus quand TOUS les capteurs désignés sont en
 * pour-cent ; 1 au moins ; 10 pour ce qui n'est pas un nombre. */
export const plafondConso = (designes, S) => (designes.length > 0 && designes.every(id => ((S[id] && S[id].attributes) || {}).unit_of_measurement === '%') ? 100 : null);
export const seuilConso = (v, plafond) => { const n = Number(v); const x = Number.isFinite(n) && n ? Math.max(1, n) : 10; return plafond ? Math.min(plafond, x) : x; };

const Choix = ({ liste, retenues, champNom, section, enregistrer }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
    {liste.map(x => {
      const on = (retenues || []).indexOf(x.id) >= 0;
      return (
        <button key={x.id}
          onClick={() => enregistrer({ [section]: { [champNom]: on ? retenues.filter(y => y !== x.id) : [...(retenues || []), x.id] } })}
          style={puce(on)}>{x.nom}</button>
      );
    })}
  </div>
);


// La charge à partir de laquelle l'onduleur est « presque vide » : les bornes du serveur (`SEUIL_ONDULEUR_BORNES`), qu'il impose de toute façon.
const CHARGE_ONDULEUR = { min: 5, max: 90 };
// La charge du disjoncteur et son maintien : les bornes du serveur (`disjoncteur.SEUIL_BORNES`, `DUREE_BORNES`), qu'il impose de toute façon.
const CHARGE_DISJONCTEUR = { min: 50, max: 100 };
const DUREE_DISJONCTEUR = { min: 1, max: 30 };

export function VeillesReglages({ hass, cardSt }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const { etat, setEtat, err, setErr, vivant } =
    useEtatServeur(hass, 'loggia/veilles/etat', 5000, tr('Réglages indisponibles.'));
  /* Un pli par regle — avec les autres etats : un hook ne vit pas apres
   * un retour conditionnel. */
  const [pliCo2, plierCo2] = usePli('veilles:co2');
  const [pliBat, plierBat] = usePli('veilles:piles');
  const [pliCr, plierCr] = usePli('veilles:creuses');
  const [pliConso, plierConso] = usePli('veilles:conso');
  const [pliCol, plierCol] = usePli('veilles:collecte');
  const [pliChal, plierChal] = usePli('veilles:chaleur');
  const [pliFroid, plierFroid] = usePli('veilles:froid');
  const [pliOnd, plierOnd] = usePli('veilles:onduleur');
  const [pliPom, plierPom] = usePli('veilles:pompes');
  const [pliDisj, plierDisj] = usePli('veilles:disjoncteur');
  // Le sélecteur d'entités des consommables, en feuille (ADR 0006).
  const [picker, setPicker] = useState(false);


  const cfg = (etat && etat.config) || null;

  const enregistrer = async (patch) => {
    if (!h || !cfg) return;
    setEtat(e => {
      if (!e) return e;
      const n = { ...e.config };
      for (const k of Object.keys(patch)) n[k] = { ...(n[k] || {}), ...patch[k] };
      return { ...e, config: n };
    });
    try {
      const r = await h.callWS({ type: 'loggia/veilles/config', patch });
      if (vivant.current && r && r.config) setEtat(e => (e ? { ...e, config: r.config } : e));
    } catch (e) {
      // Un refus se dit comme tel et nomme sa clé ; une panne reste une panne
      // (audit du 03/10, refus.js). Il s'affichait en « Unauthorized ».
      setErr(raisonEchec(e, 'loggia_veilles'));
    }
  };

  const nomDe = (id) => {
    const st = hass && hass.states && hass.states[id];
    return st ? cvName(st, id) : id;
  };

  const commandables = useMemo(() => {
    if (!hass || !hass.states) return [];
    return Object.keys(hass.states)
      .filter(id => id.indexOf('switch.') === 0 || id.indexOf('fan.') === 0)
      .map(id => ({ id, nom: cvName(hass.states[id], id) }))
      .sort((a, b) => comparerTextes(a.nom, b.nom));
  }, [hass]);

  /* Le rappel de collecte (ADR 0301) : la source que le composant trouverait
   * seul — la même règle (collecte.js) —, et ce qu'on peut choisir à la place :
   * tout calendrier, et les capteurs de ramassage trouvés. */
  const collecteSources = useMemo(() => {
    const S = (hass && hass.states) || {};
    const trouve = sourcesCollecte(S, plateformeDe);
    const auto = trouve.calendriers.length ? [trouve.calendriers[0]] : trouve.capteurs;
    const calendriers = Object.keys(S).filter(id => id.indexOf('calendar.') === 0);
    const choix = [...new Set([...calendriers, ...trouve.capteurs])]
      .map(id => ({ id, nom: cvName(S[id], id) }))
      .sort((a, b) => comparerTextes(a.nom, b.nom));
    return { auto, choix };
  }, [hass]);

  const tarifs = useMemo(() => {
    if (!hass || !hass.states) return [];
    return Object.keys(hass.states)
      .filter(id => id.indexOf('sensor.') === 0 || id.indexOf('binary_sensor.') === 0
        || id.indexOf('select.') === 0)
      .map(id => ({ id, nom: cvName(hass.states[id], id) }))
      .sort((a, b) => comparerTextes(a.nom, b.nom));
  }, [hass]);

  if (!cfg) {
    return (
      <div style={cardSt}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>{tr('Veilles')}</div>
        <div style={{ fontSize: 12, fontWeight: 700, color: err ? 'var(--o-bad)' : 'var(--o-text3)' }}>
          {err || tr('Chargement…')}
        </div>
      </div>
    );
  }

  const co2 = cfg.co2 || {};
  const bat = cfg.batterie || {};
  const cr = cfg.creuses || {};
  const conso = cfg.consommables || {};
  const col = cfg.collecte || {};
  const chal = cfg.chaleur || {};
  const froid = cfg.froid || {};
  const ond = cfg.onduleur || {};
  const pomp = cfg.pompes || {};
  const disj = cfg.disjoncteur || {};
  const pompesDesignees = Object.keys(pomp.pompes || {}).sort((a, b) => comparerTextes(nomDe(a), nomDe(b)));
  const uT = uniteTemp(null, hass);
  /* Le seuil d'une pièce (lot B2, ADR 0403) : le sien, sinon celui de la règle ; la carte part ENTIÈRE. */
  const poserSeuil = (id, n) => enregistrer({ chaleur: { seuils: seuilsApres(chal, id, Math.round(versCelsius(n, uT) * 10) / 10) } });
  const piecesSuivies = (etat.pieces || []).filter(p => !p.dehors && (chal.exclues || []).indexOf(p.id) < 0);
  const mesuresFroid = Object.keys(froid.mesures || {}).sort((a, b) => comparerTextes(nomDe(a), nomDe(b)));
  const autoCollecte = collecteSources.auto.map(nomDe).join(', ');
  const designes = (conso.capteurs || []).filter(x => typeof x === 'string');
  const plafond = plafondConso(designes, (hass && hass.states) || {});

  /* Les derniers signalements d'une regle, dans sa carte (maquette du 18/09) :
   * le message du journal dit « <capteur> : <ce qui se passe> ». La pile se
   * colore selon son niveau (ADR 0047) : rouge a 5 %, ambre a 20 %. */
  const nomSignal = (j) => { const d = String(j.detail || '').split(' · ').pop(); return d.split(' : ')[0] || d; };
  const signaux = (regle, valeur) => {
    const l = (etat.journal || []).filter(j => j.regle === regle && (j.quoi === 'prevenir' || j.quoi === 'alerter')).slice(0, 3);
    if (!l.length) return null;
    return (
      <div style={{ margin: '14px -22px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
        <div style={{ ...CAPITALES, padding: '12px 22px 4px' }}>{tr('Derniers signalements')}</div>
        {l.map((j, i) => (
          <div key={j.ts + '' + i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 22px', borderTop: i ? 'var(--o-bw,1px) solid var(--o-bd3)' : 'none', fontSize: 12.5, fontWeight: 500 }}>
            {valeur(j)}
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomSignal(j)}</span>
            <span style={{ marginLeft: 'auto', ...MONO, fontSize: 11.5, color: 'var(--o-text3)', flexShrink: 0 }}>{quandCourt(j.ts)}</span>
          </div>
        ))}
      </div>
    );
  };
  const valeurPile = (j) => {
    const pct = parseInt(j.motif, 10);
    const niv = niveauPile(pct);
    return <span style={{ ...MONO, fontWeight: 800, minWidth: 40, color: niv ? couleurNiveau(niv).col : 'var(--o-text2)' }}>{Number.isFinite(pct) ? pct + ' %' : '—'}</span>;
  };
  const valeurBrute = (j) => <span style={{ ...MONO, fontWeight: 700, color: 'var(--o-text2)', flexShrink: 0 }}>{j.motif || '—'}</span>;

  const label = { fontSize: 12, fontWeight: 700 };
  const ligne = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 };
  const champ = { padding: '8px 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text1)', fontSize: 13, fontWeight: 500 };



  return (
    // Des lignes dans le panneau de leur module (maquette v3 des Règles, 03/11) : plus d'écart entre elles.
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Sans service de notification, ces trois veilles n'ont personne à qui
        * parler : autant le dire avant de faire régler des seuils. */}
      {etat.notification === false && (
        <div style={{ ...cardSt, background: 'rgba(var(--o-warn2-rgb),.10)', border: 'var(--o-bw,1px) solid rgba(var(--o-warn2-rgb),.30)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--o-warn2)' }}>{tr('Personne n’écoute')}</div>
          <div style={{ fontSize: 12, color: 'var(--o-text2)', fontWeight: 500, marginTop: 3 }}>
            {tr('Aucun téléphone trouvé, et aucun repli choisi dans Paramètres › Alertes : ces veilles ne diront rien à personne.')}
          </div>
        </div>
      )}

      {/* ── L'air ── */}
      <div style={cardSt}>
        <RegleEntete ico="wind" nom={tr('Air vicié')}
          desc={tr('Au-delà de 1000 à 1200 ppm on dort mal et on pense moins bien. Personne ne consulte un capteur de CO2 : il faut qu’il vienne le dire.')}
          on={co2.actif} cb={() => enregistrer({ co2: { actif: !co2.actif } })} plie={pliCo2} onPlier={plierCo2} zone="veilles-co2" />
        {co2.actif && !pliCo2 && (
          <div id="veilles-co2" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('Au-delà de')}</span>
              {/* Le seuil se TAPE (audit du 12/11, B3). Borné à chaque frappe, « 1200 » devenait 400 dès le « 1 », puis 4002, puis
                * 3000 : seules les flèches du champ marchaient. Il part en quittant le champ, ou par Entrée (`ChampNombre`). */}
              <ChampNombre nom={tr('Seuil de CO₂, en ppm')} valeur={co2.seuil != null ? co2.seuil : SEUIL_CO2} min={400} max={3000} pas={50}
                onValide={(n) => enregistrer({ co2: { seuil: n } })} style={{ ...champ, width: 88 }} />
              <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>ppm</span>
            </div>
            <div style={{ marginTop: 14 }}>
              <div style={{ ...label, marginBottom: 4 }}>{tr('Quels capteurs')}</div>
              <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginBottom: 8 }}>
                {(etat.capteurs_co2 || []).length === 0
                  ? tr('Aucun capteur de CO2 trouvé.')
                  : tr('Sans choix, tous les capteurs de CO2 sont surveillés.')}
              </div>
              <Choix enregistrer={enregistrer} liste={(etat.capteurs_co2 || []).map(id => ({ id, nom: nomDe(id) }))}
                retenues={co2.capteurs} champNom="capteurs" section="co2" />
            </div>
            {commandables.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ ...label, marginBottom: 8 }}>{tr('Et lancer, si vous le souhaitez')}</div>
                <Choix enregistrer={enregistrer} liste={commandables} retenues={co2.ventilation} champNom="ventilation" section="co2" />
              </div>
            )}
            {signaux('co2', valeurBrute)}
          </div>
        )}
      </div>

      {/* ── Une pièce trop chaude (lot B, ADR 0402, C4) : une notification ordinaire, après la durée choisie. ── */}
      <div style={cardSt}>
        <RegleEntete ico="temperature-high" nom={tr('Pièce trop chaude')}
          desc={tr('Une pièce au-dessus du seuil depuis un moment : une notification, retirée quand elle est redescendue. Rien si un climatiseur la refroidit déjà.')}
          on={chal.actif} cb={() => enregistrer({ chaleur: { actif: !chal.actif } })} plie={pliChal} onPlier={plierChal} zone="veilles-chaleur" />
        {chal.actif && !pliChal && (
          <div id="veilles-chaleur" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('Au-delà de')}</span>
              <ChampNombre nom={tr('Seuil de chaleur d’une pièce')} valeur={Math.round(deCelsius(seuilDeLaRegle(chal), uT))}
                min={Math.round(deCelsius(20, uT))} max={Math.round(deCelsius(40, uT))}
                onValide={(n) => enregistrer({ chaleur: { seuil: Math.round(versCelsius(n, uT) * 10) / 10 } })} style={{ ...champ, width: 72 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{signeTemp(uT)}</span>
              <span style={label}>{tr('pendant')}</span>
              <ChampNombre nom={tr('Minutes avant de prévenir')} valeur={chal.duree_min != null ? chal.duree_min : 15} min={1} max={240}
                onValide={(n) => enregistrer({ chaleur: { duree_min: n } })} style={{ ...champ, width: 72 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('min')}</span>
            </div>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68, alignSelf: 'flex-start', paddingTop: 8 }}>{tr('Pièces')}</span>
              {(etat.pieces || []).length === 0
                ? <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500 }}>{tr('Aucune pièce avec un thermomètre : rangez un capteur de température dans une pièce de Home Assistant.')}</span>
                : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {(etat.pieces || []).map(p => {
                      const exclues = chal.exclues || [];
                      /* Une pièce rangée « du dehors » dans ses réglages ne se suit pas : la puce l'indique, et ne se
                       * coche pas ici — le réglage vit dans la fiche de la pièce. */
                      const suivie = exclues.indexOf(p.id) < 0 && !p.dehors;
                      return (
                        <button key={p.id} type="button" aria-pressed={suivie} disabled={!!p.dehors} style={puce(suivie)}
                          onClick={() => enregistrer({ chaleur: { exclues: suivie ? [...exclues, p.id] : exclues.filter(x => x !== p.id) } })}>
                          {p.t == null ? p.nom : p.nom + ' · ' + Math.round(deCelsius(p.t, uT)) + ' ' + signeTemp(uT)}
                        </button>
                      );
                    })}
                  </div>
                )}
            </div>
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 8 }}>{tr('Une pièce décochée ne dit rien : un garage, un cellier.')}</div>
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 4 }}>{tr('Une pièce rangée « du dehors » dans ses réglages ne dit rien non plus.')}</div>
            {piecesSuivies.length > 0 && (
              <div style={ligne}>
                <span style={{ ...label, minWidth: 68, alignSelf: 'flex-start', paddingTop: 8 }}>{tr('Seuil par pièce')}</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
                  {piecesSuivies.map(p => (
                    <span key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 500 }}>
                      <span>{p.nom}</span>
                      <ChampNombre nom={tr('Seuil de chaleur de {piece}', { piece: p.nom })} valeur={Math.round(deCelsius(seuilDePiece(chal, p.id), uT))}
                        min={Math.round(deCelsius(SEUIL_CHALEUR_BORNES.min, uT))} max={Math.round(deCelsius(SEUIL_CHALEUR_BORNES.max, uT))}
                        onValide={(n) => poserSeuil(p.id, n)} style={{ ...champ, width: 64 }} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{signeTemp(uT)}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {piecesSuivies.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 8 }}>{tr('Sans seuil à elle, une pièce prend celui du dessus : une chambre peut se régler plus bas, un bureau plus haut.')}</div>
            )}
            {signaux('surchauffe', valeurBrute)}
          </div>
        )}
      </div>

      {/* ── Le confort par épisodes (lot K, ADR 0413) : cinq familles éteintes d'office, une seule notification. ── */}
      <ConfortReglages hass={hass} cardSt={cardSt} />

      {/* ── Le froid d'un frigo (lot B, ADR 0402, M2) : les mesures se désignent dans la fiche d'un capteur de température. ── */}
      <div style={cardSt}>
        <RegleEntete ico="snowflake" nom={tr('Frigo et congélateur')}
          desc={tr('Une mesure désignée qui reste trop chaude : une notification. Ordinaire par défaut ; critique si vous le cochez.')}
          on={froid.actif} cb={() => enregistrer({ froid: { actif: !froid.actif } })} plie={pliFroid} onPlier={plierFroid} zone="veilles-froid" />
        {froid.actif && !pliFroid && (
          <div id="veilles-froid" style={ZONE_REGLAGES}>
            {mesuresFroid.length === 0
              ? <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 12 }}>{tr('Aucune mesure désignée. Ouvrez la fiche d’un capteur de température et choisissez « Surveiller comme un frigo ».')}</div>
              : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                  {mesuresFroid.map(id => (
                    <button key={id} type="button" aria-label={tr('Ne plus surveiller {nom}', { nom: nomDe(id) })} style={puce(true)}
                      onClick={() => { const { [id]: _retire, ...reste } = froid.mesures; enregistrer({ froid: { mesures: reste } }); }}>
                      {nomDe(id)} ×
                    </button>
                  ))}
                </div>
              )}
            {signaux('froid', valeurBrute)}
          </div>
        )}
      </div>

      {/* ── Un onduleur (lot B, ADR 0402, M5) : la carte n'existe que si la maison en a un. Aucune commande ne lui est envoyée. ── */}
      {(etat.onduleurs || []).length > 0 && (
        <div style={cardSt}>
          <RegleEntete ico="bolt" nom={tr('Onduleur')}
            desc={tr('Coupure de courant et batterie presque vide : une notification aux administrateurs, retirée quand le courant revient. Aucune commande n’est envoyée à l’onduleur.')}
            on={ond.actif} cb={() => enregistrer({ onduleur: { actif: !ond.actif } })} plie={pliOnd} onPlier={plierOnd} zone="veilles-onduleur" />
          {ond.actif && !pliOnd && (
            <div id="veilles-onduleur" style={ZONE_REGLAGES}>
              <div style={ligne}>
                <span style={{ ...label, minWidth: 68 }}>{tr('Dire la coupure après')}</span>
                <ChampNombre nom={tr('Secondes avant de dire la coupure')} valeur={ond.delai_s != null ? ond.delai_s : 30} min={0} max={600} pas={10}
                  onValide={(n) => enregistrer({ onduleur: { delai_s: n } })} style={{ ...champ, width: 72 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('s')}</span>
              </div>
              <div style={ligne}>
                <span style={{ ...label, minWidth: 68 }}>{tr('Presque vide en dessous de')}</span>
                <ChampNombre nom={tr('Charge de l’onduleur à partir de laquelle il est presque vide, en %')} valeur={ond.seuil != null ? ond.seuil : 20} min={CHARGE_ONDULEUR.min} max={CHARGE_ONDULEUR.max} pas={5}
                  onValide={(n) => enregistrer({ onduleur: { seuil: n } })} style={{ ...champ, width: 72 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>%</span>
              </div>
              <div style={ligne}>
                <button type="button" aria-pressed={!!ond.critique} style={puce(!!ond.critique)}
                  onClick={() => enregistrer({ onduleur: { critique: !ond.critique } })}>{tr('Batterie presque vide : alerte critique')}</button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 8 }}>{tr('Passe les heures calmes et le mode silencieux du téléphone. Décochée par défaut.')}</div>
              {signaux('onduleur', valeurBrute)}
            </div>
          )}
        </div>
      )}

      {/* ── La charge du disjoncteur (lot D, ADR 0406, C17) : la carte n'existe que si la puissance souscrite et la mesure du
        * réseau sont connues — sans elles, la veille se tait. Aucune commande : qui est là décide quoi éteindre. ── */}
      {etat.disjoncteur && etat.disjoncteur.kva > 0 && etat.disjoncteur.mesure && (
        <div style={cardSt}>
          <RegleEntete ico="bolt" nom={tr('Disjoncteur')}
            desc={tr('La maison tire presque toute la puissance souscrite ({k} kVA) pendant quelques minutes : une notification aux personnes à la maison, retirée quand la charge redescend. Loggia ne coupe rien.', { k: nombre(etat.disjoncteur.kva, 1, 0) })}
            on={disj.actif} cb={() => enregistrer({ disjoncteur: { actif: !disj.actif } })} plie={pliDisj} onPlier={plierDisj} zone="veilles-disjoncteur" />
          {disj.actif && !pliDisj && (
            <div id="veilles-disjoncteur" style={ZONE_REGLAGES}>
              <div style={ligne}>
                <span style={{ ...label, minWidth: 68 }}>{tr('Au-delà de')}</span>
                <ChampNombre nom={tr('Charge du disjoncteur à partir de laquelle prévenir, en %')} valeur={disj.seuil != null ? disj.seuil : 90} min={CHARGE_DISJONCTEUR.min} max={CHARGE_DISJONCTEUR.max} pas={5}
                  onValide={(n) => enregistrer({ disjoncteur: { seuil: n } })} style={{ ...champ, width: 72 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>%</span>
              </div>
              <div style={ligne}>
                <span style={{ ...label, minWidth: 68 }}>{tr('Après')}</span>
                <ChampNombre nom={tr('Minutes au-delà du seuil avant de prévenir')} valeur={disj.duree_min != null ? disj.duree_min : 3} min={DUREE_DISJONCTEUR.min} max={DUREE_DISJONCTEUR.max} pas={1}
                  onValide={(n) => enregistrer({ disjoncteur: { duree_min: n } })} style={{ ...champ, width: 72 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('min')}</span>
              </div>
              {signaux('disjoncteur', valeurBrute)}
            </div>
          )}
        </div>
      )}

      {/* ── Les pompes désignées (lot B, ADR 0402, M11) : elles se désignent dans la fiche d'une prise. Aucune commande. ── */}
      <div style={cardSt}>
        <RegleEntete ico="water" nom={tr('Pompes')}
          desc={tr('Une pompe désignée qui tourne plus longtemps que d’habitude, ou dont le niveau reste haut : une notification. Ordinaire par défaut ; critique si vous le cochez. Aucune commande n’est envoyée à la pompe.')}
          on={pomp.actif} cb={() => enregistrer({ pompes: { actif: !pomp.actif } })} plie={pliPom} onPlier={plierPom} zone="veilles-pompes" />
        {pomp.actif && !pliPom && (
          <div id="veilles-pompes" style={ZONE_REGLAGES}>
            {pompesDesignees.length === 0
              ? <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 12 }}>{tr('Aucune pompe désignée. Ouvrez la fiche d’une prise qui mesure sa puissance et choisissez « Surveiller comme une pompe ».')}</div>
              : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                  {pompesDesignees.map(id => (
                    <button key={id} type="button" aria-label={tr('Ne plus surveiller {nom}', { nom: nomDe(id) })} style={puce(true)}
                      onClick={() => { const { [id]: _retire, ...reste } = pomp.pompes; enregistrer({ pompes: { pompes: reste } }); }}>
                      {nomDe(id)} ×
                    </button>
                  ))}
                </div>
              )}
            {signaux('pompe', valeurBrute)}
          </div>
        )}
      </div>

      {/* ── Les piles ── */}
      <div style={cardSt}>
        <RegleEntete ico="battery-quarter" nom={tr('Piles faibles')}
          desc={tr('Un détecteur à plat ne prévient pas qu’il est à plat : il se tait, et on croit la porte fermée.')}
          on={bat.actif} cb={() => enregistrer({ batterie: { actif: !bat.actif } })} plie={pliBat} onPlier={plierBat} zone="veilles-bat" />
        {bat.actif && !pliBat && (
          <div id="veilles-bat" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('En dessous de')}</span>
              <input aria-label={tr('Seuil de batterie, en pourcentage')} type="number" value={bat.seuil != null ? bat.seuil : 15} min={1} max={50}
                onChange={e => enregistrer({ batterie: { seuil: Math.max(1, Math.min(50, Number(e.target.value) || 15)) } })}
                style={{ ...champ, width: 74 }} />
              <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>%</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 10 }}>
              {(etat.capteurs_batterie || []).length > 1
                ? tr('{n} capteurs de batterie surveillés, vérifiés une fois par heure.', { n: etat.capteurs_batterie.length })
                : tr('{n} capteur de batterie surveillé, vérifié une fois par heure.', { n: (etat.capteurs_batterie || []).length })}
            </div>
            {signaux('batterie', valeurPile)}
          </div>
        )}
      </div>

      {/* ── Les consommables (ADR 0006) ── */}
      {/* Home Assistant n'a pas de classe pour un filtre ou une brosse, et un
        * nom ne prouve rien : les capteurs se DESIGNENT, la veille ne lit
        * qu'eux. Vérifiés une fois par heure, comme les piles. */}
      <div style={cardSt}>
        <RegleEntete ico="broom" nom={tr('Consommables')}
          desc={tr('Le filtre d’un aspirateur, la brosse d’un robot, le réservoir d’un distributeur : rien ne les nomme dans Home Assistant. Désignez leurs capteurs, la veille prévient quand il faut remplacer.')}
          on={conso.actif} cb={() => enregistrer({ consommables: { actif: !conso.actif } })} plie={pliConso} onPlier={plierConso} zone="veilles-conso" />
        {conso.actif && !pliConso && (
          <div id="veilles-conso" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('En dessous de')}</span>
              <input aria-label={tr('Seuil des consommables, dans l’unité du capteur')} type="number" value={conso.seuil != null ? conso.seuil : 10} min={1} max={plafond || undefined}
                onChange={e => enregistrer({ consommables: { seuil: seuilConso(e.target.value, plafond) } })}
                style={{ ...champ, width: 74 }} />
              <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>{tr('dans l’unité du capteur')}</span>
            </div>
            <div style={{ marginTop: 14 }}>
              <div style={{ ...label, marginBottom: 8 }}>{tr('Capteurs désignés')}</div>
              {/* Au vouvoiement (audit du 12/11) : le français de Loggia vouvoie, « pointe » était la seule phrase de l'onglet à tutoyer. */}
              {designes.length === 0 && (
                <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginBottom: 8 }}>
                  {tr('Aucun capteur désigné : pointez le capteur d’usure d’un filtre, d’une brosse, ou le niveau d’un réservoir (le plus souvent un pourcentage restant).')}
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                {designes.map(id => (
                  <button key={id} type="button" title={tr('Retirer')} aria-label={tr('Retirer') + ' ' + nomDe(id)}
                    onClick={() => enregistrer({ consommables: { capteurs: designes.filter(x => x !== id) } })} style={puce(true)}>{nomDe(id)} ×</button>
                ))}
                <button type="button" onClick={() => setPicker(true)} style={{ ...champ, cursor: 'pointer', color: 'var(--o-text3)' }}>{tr('Désigner un capteur…')}</button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 10 }}>{tr('Vérifiés une fois par heure.')}</div>
            </div>
            {signaux('consommables', valeurBrute)}
          </div>
        )}
      </div>

      {/* ── Le tarif ── */}
      <div style={cardSt}>
        <RegleEntete ico="bolt" nom={tr('Heures creuses')}
          desc={tr('Le lave-vaisselle attend souvent qu’on y pense.')}
          on={cr.actif} cb={() => enregistrer({ creuses: { actif: !cr.actif } })} plie={pliCr} onPlier={plierCr} zone="veilles-cr" />
        {cr.actif && !pliCr && (
          <div id="veilles-cr" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('L’entité')}</span>
              <ListeChoix value={cr.entite || ''} onChange={v => enregistrer({ creuses: { entite: v } })} label={tr('Entité du tarif heures creuses')}
                options={[{ id: '', label: tr('Choisir…') }, ...tarifs.map(t => ({ id: t.id, label: t.nom }))]}
                style={{ ...champ, minWidth: 200, maxWidth: 300 }} />
            </div>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{tr('Vaut')}</span>
              <input aria-label={tr('Valeur du tarif heures creuses')} type="text" value={cr.valeur || ''} placeholder="HC"
                onChange={e => enregistrer({ creuses: { valeur: e.target.value } })}
                style={{ ...champ, width: 120 }} spellCheck={false} />
              <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 700 }}>
                {cr.entite && hass && hass.states && hass.states[cr.entite]
                  ? tr('en ce moment : {v}', { v: hass.states[cr.entite].state })
                  : tr('l’état qui signifie « heures creuses »')}
              </span>
            </div>
            {commandables.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ ...label, marginBottom: 4 }}>{tr('Et allumer, si vous le souhaitez')}</div>
                <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginBottom: 8 }}>
                  {tr('Une prise n’est pas une machine chargée : la notification reste le plus sûr.')}
                </div>
                <Choix enregistrer={enregistrer} liste={commandables} retenues={cr.prises} champNom="prises" section="creuses" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Le rappel de collecte (chantier G2 ; ADR 0301) ── */}
      {/* Le SERVEUR l'envoie, écran fermé : la veille au soir, aux personnes à
        * la maison, avec le bouton « C'est sorti » que le bandeau de l'Accueil
        * partage. La source se trouve seule ; la choisir ne fait que corriger. */}
      <div style={cardSt}>
        <RegleEntete ico="trash" nom={tr('Rappel de collecte')}
          desc={tr('La veille au soir, un message aux personnes à la maison : ce qui passe demain, et un bouton « C’est sorti » qui fait taire le bandeau sur tous les écrans.')}
          on={col.actif} cb={() => enregistrer({ collecte: { actif: !col.actif } })} plie={pliCol} onPlier={plierCol} zone="veilles-collecte" />
        {col.actif && !pliCol && (
          <div id="veilles-collecte" style={ZONE_REGLAGES}>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 140 }}>{tr('Heure du rappel')}</span>
              <input aria-label={tr('Heure du rappel')} type="time" value={col.heure || '19:00'}
                onChange={e => { if (e.target.value) enregistrer({ collecte: { heure: e.target.value } }); }}
                style={{ ...champ, width: 'auto' }} />
            </div>
            <div style={ligne}>
              <span style={{ ...label, minWidth: 140 }}>{tr('Calendrier ou capteurs')}</span>
              <ListeChoix value={col.source || ''} onChange={v => enregistrer({ collecte: { source: v } })} label={tr('Calendrier ou capteurs')}
                options={[{ id: '', label: autoCollecte ? tr('Automatique ({nom})', { nom: autoCollecte }) : tr('Automatique') },
                  ...collecteSources.choix.map(x => ({ id: x.id, label: x.nom, sub: x.id }))]}
                style={{ ...champ, minWidth: 200, maxWidth: 300 }} />
            </div>
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 10 }}>
              {!autoCollecte && !col.source
                ? tr('Aucun calendrier de collecte trouvé : choisissez-en un.')
                : tr('Sauté si le serveur redémarre plus de trois heures après l’heure ; jamais deux fois pour la même collecte.')}
            </div>
          </div>
        )}
      </div>

      {err && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{err}</div>}

      {picker && (
        <BottomSheet onClose={() => setPicker(false)} title={tr('Choisir un capteur')}>
          {/* `autoFocus` délibéré : la feuille s'ouvre en réponse à un clic,
            * pour saisir tout de suite (même règle que dans Volets). */}
          <EntPicker hass={hass} domaines={['sensor']} exclude={designes} autoFocus
            onPick={(id) => { setPicker(false); if (id && designes.indexOf(id) < 0) enregistrer({ consommables: { capteurs: [...designes, id] } }); }} />
        </BottomSheet>
      )}
    </div>
  );
}

