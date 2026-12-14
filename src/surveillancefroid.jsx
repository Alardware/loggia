/* « Surveiller comme un frigo » : le réglage du froid d'une mesure de température, dans la fiche du capteur (lot B, ADR 0402, M2).
 *
 * Un frigo ne se devine pas à son nom : l'utilisateur DÉSIGNE la mesure, une fois, et dit si c'est un frigo ou un congélateur. Le
 * serveur (`veilles.py`, `_async_froid`) tient la surveillance — elle marche écran fermé : au-dessus du seuil depuis la durée
 * choisie, UNE notification ordinaire, retirée quand la mesure est redescendue d'un degré. « Critique » est une case à cocher,
 * jamais un défaut : une alerte qui passe le mode silencieux se mérite.
 *
 * Les seuils vivent en °C au serveur ; ici ils se lisent et se tapent dans l'unité de l'installation. Réservé aux administrateurs :
 * la configuration des veilles l'est, et un refus se dit en une ligne — jamais un écran muet. */
import { useEffect, useState } from 'react';
import { tr } from './i18n.js';
import { RondBascule, ListeChoix } from './ui.jsx';
import { ChampNombre } from './views/presence.jsx';
import { uniteTemp, deCelsius, versCelsius, signeTemp } from './unites.js';
import { puce } from './styles.js';
import { CLASSES_OUVRANT } from './attention.js';
import { raisonEchec } from './refus.js';
import { railBascule } from './cartes/briques.jsx';
import { RANGEE_SERREE, EN_BOUTON, TITRE, SOUS } from './fichekit.js';
import { filet } from './fichecommune.jsx';

/* Les seuils par défaut selon ce que l'utilisateur désigne : la même table que le serveur (`SEUILS_FROID`, surveillance.py). */
const SEUILS_FROID = { frigo: 8, congelo: -15 };

export default function ReglageFroid({ hass, id }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const [mesures, setMesures] = useState(null);   // null : pas encore lu ; false : illisible
  const [compresseurs, setCompresseurs] = useState({});
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let vivant = true;
    if (!h) { setMesures(false); return undefined; }
    h.callWS({ type: 'loggia/veilles/etat' })
      .then(r => { if (vivant) { setMesures(((r && r.config && r.config.froid) || {}).mesures || {}); setCompresseurs((r && r.compresseurs) || {}); } })
      .catch(() => { if (vivant) setMesures(false); });
    return () => { vivant = false; };
  }, [h, id]);
  if (!h || mesures === null || mesures === false) return null;

  const u = uniteTemp(null, hass);
  const moi = mesures[id] || null;
  const ecrire = (suivantes) => {
    const avant = mesures;
    setMesures(suivantes); setErreur('');
    h.callWS({ type: 'loggia/veilles/config', patch: { froid: { mesures: suivantes } } })
      .then(r => { const m = r && r.config && r.config.froid && r.config.froid.mesures; if (m) setMesures(m); })
      .catch(e => { setMesures(avant); setErreur(raisonEchec(e, 'loggia_veilles')); });
  };
  const changer = (champs) => ecrire({ ...mesures, [id]: { ...moi, ...champs } });
  const designer = () => {
    if (moi) { const { [id]: _retire, ...reste } = mesures; ecrire(reste); return; }
    ecrire({ ...mesures, [id]: { genre: 'frigo', seuil: SEUILS_FROID.frigo, duree_min: 15, porte: '', critique: false } });
  };
  const portes = Object.keys((hass && hass.states) || {}).filter(x => x.indexOf('binary_sensor.') === 0
    && CLASSES_OUVRANT.indexOf(String((hass.states[x].attributes || {}).device_class || '').toLowerCase()) >= 0);
  const ligne = { ...RANGEE_SERREE, borderTop: filet(1) };
  /* La part de marche du compresseur (lot B2, ADR 0403) : lue d'une prise liée à cette mesure, depuis la fiche de la prise. */
  const comp = moi && moi.prise ? compresseurs[id] : null;
  const part = !comp ? null
    : comp.part_24h == null ? tr('Part de marche : en cours de mesure')
      : comp.observe_s < 24 * 3600 - 60 ? tr('Part de marche : {p} % sur {n} h', { p: Math.round(comp.part_24h * 100), n: Math.max(1, Math.round(comp.observe_s / 3600)) })
        : tr('Part de marche : {p} %', { p: Math.round(comp.part_24h * 100) });

  return (
    <>
      <button type="button" role="switch" aria-checked={!!moi} aria-label={tr('Surveiller comme un frigo')} onClick={designer} style={{ ...ligne, ...EN_BOUTON }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={TITRE}>{tr('Surveiller comme un frigo')}</span>
          <span style={SOUS}>{tr('Frigo ou congélateur : une notification s’il reste trop chaud, après le délai choisi.')}</span>
        </span>
        <span aria-hidden="true" style={railBascule(!!moi)}><RondBascule on={!!moi} /></span>
      </button>
      {moi && (
        <div style={{ padding: '12px 16px 14px', borderTop: filet(1) }}>
          {part && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
              <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: 'var(--o-s1)', color: 'var(--o-text2)', whiteSpace: 'nowrap' }}>{part}</span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[['frigo', tr('Frigo')], ['congelo', tr('Congélateur')]].map(([genre, nom]) => (
              <button key={genre} type="button" aria-pressed={moi.genre === genre} style={puce(moi.genre === genre)}
                onClick={() => changer({ genre, seuil: SEUILS_FROID[genre] })}>{nom}</button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>{tr('Au-delà de')}</span>
            <ChampNombre nom={tr('Seuil du frigo')} valeur={Math.round(deCelsius(moi.seuil, u))} min={Math.round(deCelsius(-40, u))} max={Math.round(deCelsius(30, u))}
              onValide={n => changer({ seuil: Math.round(versCelsius(n, u) * 10) / 10 })} style={{ width: 64 }} />
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{signeTemp(u)}</span>
            <span style={{ fontSize: 12, fontWeight: 700 }}>{tr('pendant')}</span>
            <ChampNombre nom={tr('Minutes avant de prévenir')} valeur={moi.duree_min} min={1} max={240}
              onValide={n => changer({ duree_min: n })} style={{ width: 64 }} />
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text3)' }}>{tr('min')}</span>
          </div>
          <div style={{ marginTop: 12 }}>
            <ListeChoix value={moi.porte || ''} onChange={v => changer({ porte: v })} label={tr('Porte du frigo (facultatif)')}
              options={[{ id: '', label: tr('Aucune porte') }, ...portes.map(x => ({ id: x, label: ((hass.states[x].attributes || {}).friendly_name) || x }))]} />
            <span style={{ ...SOUS, marginTop: 6 }}>{tr('Porte ouverte, le décompte s’arrête : un frigo qu’on range se réchauffe.')}</span>
          </div>
          <button type="button" role="switch" aria-checked={!!moi.critique} aria-label={tr('Alerte critique')} onClick={() => changer({ critique: !moi.critique })}
            style={{ ...RANGEE_SERREE, ...EN_BOUTON, padding: '12px 0 0' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={TITRE}>{tr('Alerte critique')}</span>
              <span style={SOUS}>{tr('Passe les heures calmes et le mode silencieux du téléphone. À cocher pour un congélateur plein, pas pour un frigo du quotidien.')}</span>
            </span>
            <span aria-hidden="true" style={railBascule(!!moi.critique)}><RondBascule on={!!moi.critique} /></span>
          </button>
        </div>
      )}
      {erreur && <div role="alert" style={{ ...ligne, fontSize: 12.5, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}
    </>
  );
}
