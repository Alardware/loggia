/* Le confort par épisodes (lot K, ADR 0413) : cinq familles d'alerte, éteintes d'office, dans Paramètres › Veilles.
 *
 * Une alerte naît d'une DURÉE au-delà du seuil, ne se répète pas, et finit quand la mesure est bien revenue ; toutes tiennent
 * dans UNE seule notification (le serveur, `confort.py`). Les seuils de départ sont ceux des jauges de Loggia
 * (`confort.js`) ; ici on les règle, famille par famille. Ce panneau ne commande rien.
 *
 * Chargé avec les veilles, jamais au démarrage. */
import { tr } from '../i18n.js';
import { RegleEntete, usePli, useEtatServeur } from '../ui.jsx';
import { puce } from '../styles.js';
import { raisonEchec } from '../refus.js';
import { uniteTemp, deCelsius, versCelsius, signeTemp } from '../unites.js';
import { ZONE_REGLAGES, CAPITALES } from './parcommun.jsx';
import { ChampNombre } from './presence.jsx';

/* Les familles, dans l'ordre du serveur (`CONFIGURABLES`, confort_episodes.py). `seuil` : le défaut de Loggia, dans l'unité de
 * la mesure (°C pour la température) ; absent, la famille a deux seuils et n'en propose pas. */
const familles = () => [
  { id: 'froid', ico: 'snowflake', nom: tr('Pièce trop froide'), unite: 'temp', sens: 'bas', seuil: 16, min: 0, max: 30, delai: 15,
    desc: tr('Une pièce sous le seuil depuis un moment. La consigne de son chauffage, si elle est plus basse, passe avant.') },
  { id: 'humidite', ico: 'water', nom: tr('Air humide'), unite: '%', sens: 'haut', seuil: 70, min: 40, max: 100, delai: 15,
    desc: tr('Une pièce trop humide depuis un moment.') },
  { id: 'co2', ico: 'wind', nom: tr('Air confiné'), unite: 'ppm', sens: 'haut', seuil: 1400, min: 600, max: 5000, delai: 10,
    desc: tr('Le CO₂ d’une pièce reste élevé : il faut aérer. Aucune ventilation n’est commandée.') },
  { id: 'particules', ico: 'wind', nom: tr('Particules fines'), unite: null, sens: 'haut', seuil: null, delai: 10,
    desc: tr('Les particules d’une pièce (PM2,5 ou PM10) restent au-dessus de la limite de l’écran.') },
  { id: 'bruit', ico: 'bell', nom: tr('Bruit'), unite: 'dB', sens: 'haut', seuil: 70, min: 40, max: 120, delai: 10,
    desc: tr('Une pièce reste bruyante depuis un moment.') },
];

const label = { fontSize: 12, fontWeight: 700 };
const ligne = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12 };
const champ = { padding: '8px 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text1)', fontSize: 13, fontWeight: 500 };
const note = { fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 8 };

/* Une famille : son interrupteur, et — allumée — son seuil, son délai, les pièces qui la portent. Un composant à part : le pli de
 * chaque famille est un hook, qui ne vit pas dans une boucle. */
function Famille({ f, cfg, etat, hass, poser }) {
  const [plie, plier] = usePli('confort:' + f.id);
  const uT = uniteTemp(null, hass);
  const c = cfg || {};
  const temperature = f.unite === 'temp';
  const defaut = f.seuil;
  const seuil = c.seuil != null ? c.seuil : defaut;
  const pieces = (etat && etat.capteurs && etat.capteurs[f.id]) || [];
  const unite = temperature ? signeTemp(uT) : f.unite;
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
      <RegleEntete ico={f.ico} nom={f.nom} desc={f.desc} on={!!c.actif} cb={() => poser(f.id, { actif: !c.actif })}
        plie={plie} onPlier={plier} zone={'confort-' + f.id} />
      {c.actif && !plie && (
        <div id={'confort-' + f.id} style={ZONE_REGLAGES}>
          {f.unite && (
            <div style={ligne}>
              <span style={{ ...label, minWidth: 68 }}>{f.sens === 'bas' ? tr('En dessous de') : tr('Au-delà de')}</span>
              <ChampNombre nom={tr('Seuil de {famille}', { famille: f.nom })}
                valeur={temperature ? Math.round(deCelsius(seuil, uT)) : seuil}
                min={temperature ? Math.round(deCelsius(f.min, uT)) : f.min} max={temperature ? Math.round(deCelsius(f.max, uT)) : f.max}
                onValide={(n) => poser(f.id, { seuil: temperature ? Math.round(versCelsius(n, uT) * 10) / 10 : n })} style={{ ...champ, width: 84 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{unite}</span>
              <span style={label}>{tr('pendant')}</span>
              <ChampNombre nom={tr('Minutes avant de prévenir')} valeur={c.delai != null ? c.delai : f.delai} min={1} max={240}
                onValide={(n) => poser(f.id, { delai: n })} style={{ ...champ, width: 72 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('min')}</span>
            </div>
          )}
          {!f.unite && (
            <div style={ligne}>
              <span style={label}>{tr('pendant')}</span>
              <ChampNombre nom={tr('Minutes avant de prévenir')} valeur={c.delai != null ? c.delai : f.delai} min={1} max={240}
                onValide={(n) => poser(f.id, { delai: n })} style={{ ...champ, width: 72 }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('min')}</span>
            </div>
          )}
          {f.id === 'froid' && (
            <div style={ligne}>
              <button type="button" aria-pressed={!!c.critique} style={puce(!!c.critique)} onClick={() => poser(f.id, { critique: !c.critique })}>
                {tr('Gel : alerte critique')}
              </button>
              <span style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500 }}>
                {tr('Sous {t}, une alerte critique part seule et tout de suite, même aux heures calmes.', { t: Math.round(deCelsius(3, uT)) + ' ' + signeTemp(uT) })}
              </span>
            </div>
          )}
          <div style={note}>
            {pieces.length === 0
              ? tr('Aucune pièce ne porte ce capteur : rangez-en un dans une pièce de Home Assistant.')
              : tr('Suivi dans : {pieces}', { pieces: pieces.join(', ') })}
          </div>
        </div>
      )}
    </div>
  );
}

/* Ce qui dure en ce moment : une ligne par épisode, sa mesure, et s'il est compris ou reporté. */
function EnCours({ episodes }) {
  if (!episodes.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ ...CAPITALES, padding: '0 0 4px' }}>{tr('En ce moment')}</div>
      {episodes.map(e => (
        <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)', fontSize: 12.5, fontWeight: 500 }}>
          <span style={{ fontWeight: 800, minWidth: 64, color: e.gravite === 'critique' ? 'var(--o-bad)' : e.gravite === 'avertissement' ? 'var(--o-warn2)' : 'var(--o-text2)' }}>{e.texte}</span>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.piece}</span>
          {(e.compris || e.reporte) && (
            <span style={{ marginLeft: 'auto', fontSize: 11.5, color: 'var(--o-text3)', flexShrink: 0 }}>{e.compris ? tr('Compris') : tr('Reporté')}</span>
          )}
        </div>
      ))}
    </div>
  );
}

export function ConfortReglages({ hass, cardSt }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const { etat, setEtat, err, setErr, vivant } = useEtatServeur(hass, 'loggia/confort/etat', 10000, tr('Réglages indisponibles.'));
  const cfg = (etat && etat.config && etat.config.familles) || null;
  const poser = async (id, valeurs) => {
    if (!h || !cfg) return;
    setEtat(e => (e ? { ...e, config: { ...e.config, familles: { ...e.config.familles, [id]: { ...e.config.familles[id], ...valeurs } } } } : e));
    try {
      const r = await h.callWS({ type: 'loggia/confort/config', patch: { familles: { [id]: valeurs } } });
      if (vivant.current && r && r.config) setEtat(e => (e ? { ...e, ...(r.etat || {}), config: r.config } : e));
    } catch (e) {
      setErr(raisonEchec(e, 'loggia_confort'));
    }
  };
  if (!cfg) {
    return (
      <div style={cardSt}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>{tr('Confort par épisodes')}</div>
        <div style={{ fontSize: 12, fontWeight: 700, color: err ? 'var(--o-bad)' : 'var(--o-text3)' }}>{err || tr('Chargement…')}</div>
      </div>
    );
  }
  return (
    <div style={cardSt}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{tr('Confort par épisodes')}</div>
      <div style={{ fontSize: 12, color: 'var(--o-text2)', fontWeight: 500, marginTop: 3 }}>
        {tr('Une alerte naît d’une durée, ne se répète pas, et finit quand la mesure est bien revenue. Tout ce qui dure tient dans une seule notification.')}
      </div>
      <EnCours episodes={etat.episodes || []} />
      {familles().map(f => <Famille key={f.id} f={f} cfg={cfg[f.id]} etat={etat} hass={hass} poser={poser} />)}
      <div style={note}>{tr('La notification part cinq minutes après le premier problème. Rien pendant les dix premières minutes de Home Assistant, aux heures calmes, ni maison vide — sauf le gel.')}</div>
      <div style={note}>{tr('Sur le téléphone, « Reporter 4 h » cache la liste quatre heures ; « Compris » n’en parle plus tant que le problème dure.')}</div>
      <div style={note}>{tr('Une cave, un garage ou un cellier se range en « Annexe » dans la fiche de la pièce : des seuils plus larges, ni CO₂ ni bruit.')}</div>
      {err && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)', marginTop: 8 }}>{err}</div>}
    </div>
  );
}
