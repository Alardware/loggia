/* ── Les minuteurs en cours, avec leur décompte (ADR 0401, C6) ──────────────
 *
 * Une ligne par minuteur qui tourne, dans « En ce moment », triée par fin : « Pâtes · 4:12 », « en pause · 6:00 ». Deux
 * sources, jamais devinées par le nom :
 *  - les minuteurs de Home Assistant (domaine `timer`), que Loggia commande SI le service existe : pause / reprendre,
 *    + 1 min (`timer.change`), annuler (en deux temps) ;
 *  - ceux d'une Echo (`next_timer` d'Alexa Media, `timer` de l'intégration officielle), en LECTURE seule : leur annulation
 *    n'est pas vérifiée chez une vraie installation.
 * Chargé à la demande (l'Accueil n'en porte que l'appel) ; chaque ligne compte à rebours sur sa propre seconde. */
import { useState, useEffect } from 'react';
import { tr } from './i18n.js';
import { Fi } from './ui.jsx';
import { plateformeDe, LOGGIA_INDEX } from './state.js';
import { decompte } from './minuteur.js';

const PLATEFORMES_ECHO = ['alexa_media', 'alexa_devices'];
const CLES_ECHO = ['next_timer', 'timer'];

/* « 0:04:12 » → 252 secondes ; `null` si le texte ne se lit pas. */
function secondesDe(v) {
  const m = typeof v === 'string' ? v.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?$/) : null;
  return m ? (Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3])) : null;
}

const cleTraduction = (id) => {
  const m = LOGGIA_INDEX && LOGGIA_INDEX.entityMeta && typeof LOGGIA_INDEX.entityMeta.get === 'function' ? LOGGIA_INDEX.entityMeta.get(id) : null;
  return m ? m.translationKey : null;
};

const dateDe = (v) => {
  if (typeof v === 'number' && v > 1e11) return v;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : null;
};

/**
 * Les minuteurs en cours : `[{ cle, nom, fin, reste, pause, id, ha }]`, triés par fin (un minuteur en pause après ceux qui
 * tournent, le plus court d'abord). `ha` : un minuteur de Home Assistant, que Loggia peut commander.
 * `plateforme` / `cle` : les lectures du registre (`plateformeDe`, clé de traduction), passées pour pouvoir tester à sec.
 */
export function minuteursEnCours(S, maintenant = Date.now(), plateforme = plateformeDe, cle = cleTraduction) {
  const sortie = [];
  for (const id of Object.keys(S || {})) {
    const st = S[id];
    if (!st) continue;
    if (id.indexOf('timer.') === 0) {
      const a = st.attributes || {};
      const nom = String(a.friendly_name || '').trim() || tr('Minuteur');
      if (st.state === 'active') {
        const fin = dateDe(a.finishes_at);
        if (fin && fin > maintenant) sortie.push({ cle: id, nom, fin, reste: null, pause: false, id, ha: true });
      } else if (st.state === 'paused') {
        const reste = secondesDe(a.remaining);
        if (reste) sortie.push({ cle: id, nom, fin: null, reste, pause: true, id, ha: true });
      }
    } else if (id.indexOf('sensor.') === 0 && PLATEFORMES_ECHO.indexOf(plateforme(id)) >= 0 && CLES_ECHO.indexOf(cle(id)) >= 0) {
      const a = st.attributes || {};
      const liste = Array.isArray(a.sorted_active) ? a.sorted_active : [];
      let lu = 0;
      liste.forEach((it, i) => {
        const o = Array.isArray(it) ? it[1] : it;
        if (!o || typeof o !== 'object') return;
        const nom = String(o.timerLabel || o.label || '').trim() || tr('Minuteur');
        if (String(o.status || '').toUpperCase() === 'PAUSED') {
          const reste = Math.round(Number(o.remainingTime) / 1000);
          if (reste > 0) { sortie.push({ cle: id + ':' + i, nom, fin: null, reste, pause: true, id, ha: false }); lu++; }
          return;
        }
        const fin = dateDe(o.triggerTime);
        if (fin && fin > maintenant) { sortie.push({ cle: id + ':' + i, nom, fin, reste: null, pause: false, id, ha: false }); lu++; }
      });
      // Sans le détail, la fin du plus proche suffit : l'état de ce capteur est un horodatage.
      const prochain = dateDe(st.state);
      if (!lu && prochain && prochain > maintenant) sortie.push({ cle: id, nom: tr('Minuteur'), fin: prochain, reste: null, pause: false, id, ha: false });
    }
  }
  const dans = (m) => (m.pause ? maintenant + m.reste * 1000 : m.fin);
  return sortie.sort((a, b) => (a.pause - b.pause) || (dans(a) - dans(b)) || (a.cle < b.cle ? -1 : 1));
}

const BOUTON = { position: 'relative', width: 30, height: 30, borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s1)', color: 'var(--o-text1)', cursor: 'pointer', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 };

/** La ligne d'un minuteur : compte à rebours à la seconde, et ses commandes quand Home Assistant les publie. */
export function LigneMinuteur({ m, hass }) {
  const [now, setNow] = useState(() => Date.now());
  const [arme, setArme] = useState(false);
  useEffect(() => {
    if (m.pause) return undefined;
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [m.pause]);
  useEffect(() => {
    if (!arme) return undefined;
    const t = setTimeout(() => setArme(false), 4000);
    return () => clearTimeout(t);
  }, [arme]);
  const reste = m.pause ? m.reste : Math.max(0, Math.ceil((m.fin - now) / 1000));
  const svc = (hass && hass.services && hass.services.timer) || {};
  const appelle = (service, data) => { if (hass && hass.callService) hass.callService('timer', service, { entity_id: m.id, ...(data || {}) }).catch(() => {}); };
  const commandes = m.ha && hass && hass.callService;
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
      <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 11, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(var(--o-accent-rgb),.16)', color: 'rgb(var(--o-accent-rgb))' }}>
        <Fi i="stopwatch" size={15} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.nom}</div>
        <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', fontVariantNumeric: 'tabular-nums' }}>{m.pause ? tr('en pause · {t}', { t: decompte(reste) }) : decompte(reste)}</div>
      </div>
      {commandes && (m.pause ? svc.start : svc.pause) && (
        <button type="button" style={BOUTON} title={m.pause ? tr('Reprendre') : tr('Mettre en pause')} aria-label={(m.pause ? tr('Reprendre') : tr('Mettre en pause')) + ' ' + m.nom}
          onClick={() => appelle(m.pause ? 'start' : 'pause')}><Fi i={m.pause ? 'play' : 'pause'} size={13} /></button>
      )}
      {commandes && svc.change && !m.pause && (
        <button type="button" style={BOUTON} title={tr('Ajouter 1 min')} aria-label={tr('Ajouter 1 min') + ' ' + m.nom}
          onClick={() => appelle('change', { duration: '00:01:00' })}><Fi i="plus" size={13} /></button>
      )}
      {commandes && svc.cancel && (
        <button type="button" style={{ ...BOUTON, ...(arme ? { background: 'var(--o-bad)', color: '#fff', border: 'none', width: 'auto', padding: '0 10px', fontSize: 12, fontWeight: 700 } : null) }}
          title={tr('Annuler le minuteur')} aria-label={(arme ? tr('Annuler le minuteur') + ' ?' : tr('Annuler le minuteur')) + ' ' + m.nom}
          onClick={() => { if (arme) { setArme(false); appelle('cancel'); } else setArme(true); }}>
          {arme ? tr('Annuler le minuteur') + ' ?' : <Fi i="cross-small" size={14} />}
        </button>
      )}
    </div>
  );
}
