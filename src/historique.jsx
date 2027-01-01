/* ── Ce que la maison vient de faire ────────────────────────────────────────
 *
 * Le journal d'activite et les courbes d'historique vivaient dans `App.jsx`.
 * Trois vues s'en servent — une piece, la Securite, le Systeme — et deux autres
 * les courbes. Les laisser la-bas obligeait la vue Systeme a y rester avec
 * elles : on ne charge pas une vue a la demande si le tronc la retient.
 *
 * Rien ici ne connait le reste du dashboard : ce module n'importe que la
 * traduction, trois crochets React et les instants du journal
 * (`evenement.js`, sans React — la fenêtre de 24 h et l'heure d'une ligne s'y
 * testent à sec, audit du 03/10) — et, pour dire un volet, le seuil de
 * « fermé » de l'écran (`voletecran.js`, sans React lui non plus) ; pour dire une
 * alarme, les mots de sa tuile (`attention.js`, sans React). */
import { useState, useEffect, useMemo, useRef } from 'react';
import { tr, trHA } from './i18n.js';
import { dansLaFenetre, heureJournal } from './evenement.js';
import { coverFerme, positionDe } from './voletecran.js';
import { seriesRelues, GARDE_SERIE } from './releve.js';
import { motPresence } from './presence.js';
import { lireHistoriques } from './historiquegroupe.js';
import { vif } from './ambrevif.js';
import { tuileAlarme } from './attention.js';

/* L'heure qui avance, à la minute ronde (audit du 03/10). Un rafraîchissement
 * d'AFFICHAGE, rien d'autre : aucune commande ne part d'ici. Sans lui, un
 * journal que rien de neuf ne vient secouer ne vieillirait jamais. */
function useMinute() {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    let iv = null;
    const to = setTimeout(() => { setT(Date.now()); iv = setInterval(() => setT(Date.now()), 60000); }, 60000 - (Date.now() % 60000));
    return () => { clearTimeout(to); if (iv) clearInterval(iv); };
  }, []);
  return t;
}

export function useRoomLogbook(hass, ids) {
  // `ids = null` : le journal de TOUTE la maison — le logbook écarte déjà de
  // lui-même les capteurs continus, ce qui arrive mérite d'être raconté.
  const [events, setEvents] = useState([]);
  const maintenant = useMinute();
  const conn = hass && hass.connection;
  const sig = ids ? ids.join('|') : '*';
  useEffect(() => {
    setEvents([]);
    if (!conn || (ids && !ids.length)) return;
    let unsub = null, mort = false;
    const debut = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    conn.subscribeMessage((msg) => {
      if (mort || !msg || !Array.isArray(msg.events) || !msg.events.length) return;
      setEvents(prev => {
        /* Dédoublonné (audit du 03/10) : à la reconnexion, l'abonnement est
         * rejoué avec le même `start_time`, et Home Assistant renvoie tout
         * l'historique depuis ce point — chaque ligne s'affichait deux fois. */
        const cle = (e) => e.entity_id + '|' + e.when + '|' + (e.state != null ? e.state : e.message);
        const vus = new Set(prev.map(cle));
        const neufs = msg.events.filter(e => e && e.entity_id && e.state !== 'unknown' && e.state !== 'unavailable' && !vus.has(cle(e)));
        const tous = [...prev, ...neufs];
        tous.sort((a, b) => (b.when || 0) - (a.when || 0));
        return tous.slice(0, 30);
      });
    }, { type: 'logbook/event_stream', start_time: debut, ...(ids ? { entity_ids: ids } : {}) })
      .then(u => { if (mort) { try { u(); } catch {} } else unsub = u; })
      .catch(() => {}); // logbook absent ou refuse : la carte ne s'affiche pas, c'est tout
    return () => { mort = true; if (unsub) { try { unsub(); } catch {} } };
  }, [conn, sig]);
  /* Filtré AU RENDU (audit du 03/10) : l'abonnement remonte 24 h en arrière
   * de son OUVERTURE, puis ajoute sans jamais rien retirer. Sur une tablette
   * allumée plusieurs jours, la carte « 24 h, en direct » montrait encore
   * lundi le jeudi. Ce qui sort de la fenêtre sort de l'écran à la minute
   * près — ce qu'un rechargement aurait montré. */
  return useMemo(() => dansLaFenetre(events, maintenant), [events, maintenant]);
}

/* Le DERNIER declenchement de chaque entite, d'apres le meme flux du journal :
 * { id → instant (ms) }. La carte d'activite garde trente lignes ; ici on ne
 * garde qu'un instant par entite — une camera bavarde ne fait pas oublier la
 * derniere detection d'une camera calme (ADR 0031). `reduire(prev, events)`
 * vient de l'appelant : ce module ne sait pas ce qu'est une detection. */
export function useDerniersEvenements(hass, ids, reduire) {
  const [derniers, setDerniers] = useState({});
  const conn = hass && hass.connection;
  const sig = (ids || []).filter(Boolean).join('|');
  useEffect(() => {
    setDerniers({});
    if (!conn || !sig) return;
    let unsub = null, mort = false;
    const debut = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    conn.subscribeMessage((msg) => {
      if (mort || !msg || !Array.isArray(msg.events) || !msg.events.length) return;
      setDerniers(prev => reduire(prev, msg.events));
    }, { type: 'logbook/event_stream', start_time: debut, entity_ids: sig.split('|') })
      .then(u => { if (mort) { try { u(); } catch {} } else unsub = u; })
      .catch(() => {}); // journal absent ou refuse : la tuile dit « Direct », c'est tout
    return () => { mort = true; if (unsub) { try { unsub(); } catch {} } };
  }, [conn, sig, reduire]);
  return derniers;
}

/* Un volet publié `open` qui, à sa position d'AUJOURD'HUI, est fermé : la
 * dernière ligne de son journal seulement (`dernier`). */
/* …et seulement si rien n'a été publié DEPUIS ce changement d'état
 * (`last_updated` = `last_changed`) : la position d'aujourd'hui est alors bien
 * celle de l'événement. Ouvert à 100 à 08:00 puis placé à 1 % plus tard, la
 * ligne de 08:00 reste « Ouvert » (relecture du 19/10). */
const voletBute = (id, st, S, dernier) => {
  const ici = S && S[id];
  const intact = !!ici && (!ici.last_updated || !ici.last_changed || ici.last_updated === ici.last_changed);
  return !!(dernier && st === 'open' && id.indexOf('cover.') === 0 && ici && ici.state === 'open' && intact && coverFerme(ici, positionDe(ici)));
};

/* Le mode d'un thermostat, dit avec les mots de sa carte (audit du 12/11, lot 4, E19) : ceux de `motModeClimat`
 * (cartes/chauffage.jsx) — Home Assistant d'abord, dans la langue de l'écran, sinon Loggia. Le journal écrivait
 * « CONFORT » pour `heat` et `cool`, `auto`, `dry` en anglais brut. Recopiés, pas importés : ce module ne connaît
 * pas les cartes. Un mode qu'aucun des deux ne connaît reste tel que l'appareil l'écrit. */
function motModeJournal(mode) {
  const ha = trHA('component.climate.entity_component._.state.' + mode);
  if (ha) return ha;
  const loggia = { heat: tr('Chauffage'), cool: tr('Froid'), auto: tr('Auto'), heat_cool: tr('Auto'), dry: tr('Sec'), fan_only: tr('Ventil') };
  return Object.prototype.hasOwnProperty.call(loggia, mode) ? loggia[mode] : mode;
}

/* Un état que Loggia n'écrit pas elle-même : le mot de Home Assistant, pour le genre de l'appareil puis pour son domaine
 * (31/12, ADR 0447). Sans lui, le journal montrait l'état brut, en anglais. */
const motHA = (dom, classe, st) => (classe ? trHA('component.' + dom + '.entity_component.' + classe + '.state.' + st) : null)
  || trHA('component.' + dom + '.entity_component._.state.' + st) || null;

/* Une caméra (31/12, ADR 0447) : le mot de Home Assistant, sinon celui de Loggia. Le journal de la sécurité écrivait « idle ». */
const MOTS_CAMERA = () => ({ idle: tr('En veille'), recording: tr('Enregistrement'), streaming: tr('En direct') });

/** L'etat d'un evenement du journal, dit en un mot.
 *
 * `dernier` : cet evenement est le plus recent de l'entite — l'etat publie
 * maintenant est le sien, et sa position aussi. Un volet qui bute a 1 % se
 * publie `open` une fois ferme (sa chambre, ADR 0105) : la carte dit
 * « Fermé » (`coverFerme`, seuil de 2 %), le journal le dit donc aussi. Le
 * journal de Home Assistant ne porte pas la position d'un evenement plus
 * ancien : celui-la garde le mot de son etat. */
export function etatJournal(id, st, S, dernier = false) {
  const dom = id.slice(0, id.indexOf('.'));
  const a = (S && S[id] && S[id].attributes) || {};
  // Un état que rien ici ne nomme : le mot de Home Assistant, sinon tel que l'appareil l'écrit.
  const autre = () => motHA(dom, a.device_class, st) || st;
  // Une personne, un traceur (G1-D8) : la zone telle quelle ; muet, « Inconnu » — jamais « Absent » pour tout ce qui n'est pas la maison.
  if (dom === 'person' || dom === 'device_tracker') return motPresence({ state: st });
  // Un état muet, dans la langue de l'écran — jamais `unavailable` en anglais (19/10).
  if (st === 'unavailable') return tr('Indisponible');
  if (st === 'unknown') return tr('Inconnu');
  if (['light', 'switch', 'fan', 'input_boolean', 'humidifier'].indexOf(dom) >= 0) return st === 'on' ? tr('Allumé') : tr('Éteint');
  if (dom === 'cover') {
    if (st === 'open') return voletBute(id, st, S, dernier) ? tr('Fermé') : tr('Ouvert');
    return st === 'closed' ? tr('Fermé') : st === 'opening' ? tr('Ouverture…') : st === 'closing' ? tr('Fermeture…') : autre();
  }
  if (dom === 'lock') return st === 'locked' ? tr('Verrouillée') : st === 'unlocked' ? tr('Déverrouillée') : autre();
  if (dom === 'media_player') return st === 'playing' ? tr('Lecture') : st === 'paused' ? tr('En pause') : st === 'off' ? tr('Éteint') : st === 'on' ? tr('Allumé') : tr('Inactif');
  if (dom === 'binary_sensor') {
    const porte = ['door', 'window', 'garage_door', 'opening'].indexOf(a.device_class) >= 0;
    // « RAS » et « Absent » passent par `tr` comme leurs voisins (audit du
    // 03/10) : le journal d'une pièce les disait en français.
    return st === 'on' ? (porte ? tr('Ouvert') : tr('Détecté')) : (porte ? tr('Fermé') : tr('RAS'));
  }
  // Un `event` (la sonnette, le colis ; ADR 0312) : son état est l'instant de l'événement, que l'heure de la ligne dit déjà.
  if (dom === 'event') return tr('Détecté');
  if (dom === 'climate') return st === 'off' ? tr('Éteint') : motModeJournal(st);
  if (dom === 'vacuum') return st === 'cleaning' ? tr('Nettoyage') : st === 'docked' ? tr('À la base') : st === 'returning' ? tr('Retour base') : st === 'paused' ? tr('En pause') : autre();
  if (dom === 'camera') return motHA(dom, null, st) || MOTS_CAMERA()[st] || st;
  // Les mots de sa tuile, sur l'Accueil : « Désarmée », « Armée · Absent ».
  if (dom === 'alarm_control_panel') { const v = tuileAlarme({ state: st }); if (v) return v.texte; }
  return motHA(dom, a.device_class, st) || st + (a.unit_of_measurement ? ' ' + a.unit_of_measurement : '');
}

/* Regroupe les répétitions CONSÉCUTIVES d'une même entité : un lecteur qui
 * change de titre toutes les trois minutes noyait le journal — une ligne
 * portée « ×n », datée du dernier événement, raconte la même chose. */
export function grouperJournal(events, cle = (e) => e.entity_id) {
  const out = [];
  for (const e of events) {
    const d = out[out.length - 1];
    if (d && cle(d) != null && cle(d) === cle(e)) { d.n = (d.n || 1) + 1; continue; }
    out.push({ ...e, n: 1 });
  }
  return out;
}

/** Le nom d'une caméra dans le journal : « Caméra Garage ». Un nom qui le dit déjà reste tel quel, dans les sept langues : « Kamera
 *  Einfahrt », « Cámara jardín », « Telecamera » — mais pas « Slaapkamer », une chambre, ni « Camille » (01/01, ADR 0448). */
const DIT_CAMERA = /cam([ea]ra)?s?(?![a-z])|kamer[aky]/i;
export const nomDeCamera = (nom) => (DIT_CAMERA.test(String(nom).normalize('NFD').replace(/[\u0300-\u036f]/g, '')) ? nom : tr('Caméra {n}', { n: nom }));

/** `noms` : { entité → nom } quand la page en a déjà un — « Caméra Garage », comme sa tuile, et non le nom d'un de ses flux. */
export function RoomActivityCard({ hass, ids, titre = null, sous = null, max = 8, noms = null }) {
  const events = grouperJournal(useRoomLogbook(hass, ids));
  if (!events.length) return null;
  const S = (hass && hass.states) || {};
  /* L'heure dit le jour quand ce n'est plus aujourd'hui (audit du 03/10) :
   * « 16:00 » seul datait du jour un événement de lundi. Le rendu suit la
   * minute du crochet — la ligne passe à « hier » au premier coup de minuit. */
  /* La ligne la plus récente de chaque entité : la seule dont l'état publié
   * maintenant — et la position d'un volet — est encore le sien. */
  const vus = new Set();
  const dernieres = new Set(events.filter(e => (vus.has(e.entity_id) ? false : (vus.add(e.entity_id), true))));
  // Un volet « open » à 1 % est fermé (`coverFerme`) : son point ne s'allume pas.
  const actif = (e) => (['on', 'open', 'unlocked', 'playing', 'heat', 'cleaning', 'home'].indexOf(e.state) >= 0 || e.entity_id.indexOf('event.') === 0)
    && !voletBute(e.entity_id, e.state, S, dernieres.has(e));
  return (
    <div style={{ background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 'var(--o-radius,18px)', padding: '20px 22px', boxShadow: 'var(--o-shadow,0 14px 36px rgba(0,0,0,.34))' }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{titre || tr('Activité')}</div>
      <div style={{ fontSize: 12, color: 'var(--o-text2)', fontWeight: 500, margin: '3px 0 10px' }}>{sous || tr('Les dernières 24 heures, en direct')}</div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {events.slice(0, max).map((e, i) => (
          <div key={(e.when || 0) + '|' + e.entity_id + '|' + i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: i ? 'var(--o-bw,1px) solid var(--o-bd3)' : 'none' }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: actif(e) ? vif('var(--o-warn)') : 'var(--o-text3)' }} />
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(noms && noms[e.entity_id]) || e.name || (S[e.entity_id] && S[e.entity_id].attributes && S[e.entity_id].attributes.friendly_name) || e.entity_id}</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: actif(e) ? 'var(--o-warn)' : 'var(--o-text2)', whiteSpace: 'nowrap' }}>{e.state != null ? etatJournal(e.entity_id, e.state, S, dernieres.has(e)) : (e.message || '')}{e.n > 1 ? ' · ×' + e.n : '' /* « RAS · ×2 », plus « RAS ·×2 » (audit du 12/11) */}</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', flexShrink: 0, minWidth: 38, textAlign: 'right', whiteSpace: 'nowrap' }}>{heureJournal(e.when)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * L'historique BRUT d'une entité, entre deux instants.
 *
 * `useSysHist` ne convient pas à un capteur binaire : il passe chaque état au
 * crible de `parseFloat`, et « on »/« off » n'en sortent pas — la série
 * revenait vide. Ici rien n'est converti : les états partent tels quels, à qui
 * sait les lire (les créneaux d'heures creuses, par exemple, cf. tarif.js).
 *
 * `null` tant que rien n'est lu, et après un raté : « pas encore » et « rien »
 * ne se confondent pas.
 */
export function useEtatsHist(hass, id, debut, fin, refreshKey) {
  const [etats, setEtats] = useState(null);
  /* Comme `useSysHist` : ce qui compte, c'est d'ÊTRE connecté, pas l'objet
   * `hass` — il change à chaque état qui bouge dans la maison, et relire
   * l'historique à chaque fois noierait Home Assistant. Les bornes, elles,
   * sont des nombres : elles se comparent telles quelles. */
  const connecte = hass ? 1 : 0;
  /* Et comme `ciel3d` et `useEtatServeur` : la connexion passe par une
   * RÉFÉRENCE vivante. L'effet lit toujours le `hass` du moment sans avoir à
   * se relancer quand l'objet est remplacé — ce qui évite d'ajouter une
   * cinquante-septième omission à l'inventaire de `dependances.test.mjs`. */
  const vivantHass = useRef(hass);
  vivantHass.current = hass;
  useEffect(() => {
    let vivant = true;
    const h = vivantHass.current;
    if (!h || !h.callApi || !id || !debut) { setEtats(null); return undefined; }
    const q = 'history/period/' + new Date(debut).toISOString()
      + '?filter_entity_id=' + encodeURIComponent(id)
      + (fin ? '&end_time=' + encodeURIComponent(new Date(fin).toISOString()) : '')
      + '&minimal_response&no_attributes';
    h.callApi('GET', q)
      .then(res => { if (vivant) setEtats((res && res[0]) || []); })
      .catch(() => { if (vivant) setEtats(null); });
    return () => { vivant = false; };
  }, [connecte, id, debut, fin, refreshKey]);
  return etats;
}

export function useSysHist(hass, ids, hours, refreshKey) {
  const [data, setData] = useState({});
  // L'instant de la dernière lecture RÉUSSIE de chaque série (relecture du 03/10).
  const lus = useRef({});
  const key = ids.filter(Boolean).join('|');
  const connecte = hass ? 1 : 0;
  useEffect(() => {
    let alive = true;
    if (!hass || !hass.callApi || !key) { setData({}); return undefined; }
    const start = new Date(Date.now() - hours * 3600 * 1000).toISOString();
    /* Un raté rend `null`, pas `[]` (audit du 03/10) : les courbes se relisent
     * maintenant au tour, et un historique vide effaçait la courbe d'avant
     * pour un simple raté du réseau. `seriesRelues` la garde (releve.js). */
    // Toutes les courbes en UNE lecture (ADR 0398, P6a) ; une courbe dont la lecture échoue rend `null`, comme avant.
    const ids = key.split('|');
    lireHistoriques(hass, start, ids).then(par => ids.map(id => ({ id, arr: par[id] === undefined ? null : par[id] }))).then(rs => {
      if (!alive) return;
      const maintenant = Date.now();
      rs.forEach(r => { if (r && Array.isArray(r.arr)) lus.current[r.id] = maintenant; });
      /* Une courbe gardée après un raté expire : trente minutes au plus — la
       * borne de l'historique 24 h —, et le quart de sa fenêtre pour une
       * courbe courte (celle d'une heure du Système). */
      const garde = Math.min(GARDE_SERIE, hours * 3600 * 1000 / 4);
      setData(avant => seriesRelues(avant, rs, (id) => maintenant - (lus.current[id] || 0) < garde));
    });
    return () => { alive = false; };
  }, [connecte, key, hours, refreshKey]);
  return data;
}
