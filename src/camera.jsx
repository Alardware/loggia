/* ── Le flux d'une camera ───────────────────────────────────────────────────
 *
 * `HaImage` rafraichit une image, `CamLive` choisit entre flux video, MJPEG et
 * instantanes selon ce que l'entite sait faire. La Securite s'en sert, la fiche
 * d'un appareil aussi, et l'Aspirateur pour voir ou il est.
 *
 * Ce dernier ne pouvait pas quitter `App.jsx` tant que la camera y restait. */
import { useState, useEffect, useRef } from 'react';
import { tr } from './i18n.js';
import { pageRegardee, suivreRegard, GRACE_DIRECT } from './regard.js';
import { LOGGIA_INDEX } from './state.js';
import { camPrivee } from './camcmd.js';
import { BoutonSon, CamOrientation, PanneauPrive } from './camdiffere.jsx';

// Ce qu'une vignette attend sa réponse avant de l'abandonner et d'en redemander une (audit du 12/11, B9).
const ATTENTE_MAX = 20000;

/* Regardée ou non, à `grace` ms près (lot 14 de l'audit du 03/10) : faux
 * quand l'onglet est caché ou que la veille recouvre la page depuis `grace`
 * ms, vrai dès le retour. La logique vit dans `regard.js`, pure et testée ;
 * ici, seulement l'état React qui la suit. */
function useRegard(grace) {
  const [regardee, setRegardee] = useState(() => pageRegardee());
  useEffect(() => suivreRegard(setRegardee, { grace }), [grace]);
  return regardee;
}

/* À l'écran ou non, à `grace` ms près (rapidité sur appareils lents, 10/12, ADR 0398, P11b). Au téléphone, une caméra plus bas
 * dans la page gardait son direct ouvert — ou relisait une vignette toutes les deux secondes — sans que personne la voie. Comme
 * sous la veille : sortie de l'écran, elle s'arrête ; le direct tient `grace`, pour qu'un défilement rapide ne coupe rien ; de
 * retour, la vignette part aussitôt, puis le direct. Une caméra jamais encore venue à l'écran ne négocie rien. `el` : l'élément
 * qui tient sa place. Sans `IntersectionObserver`, toujours à l'écran, comme avant. */
export function useALEcran(el, grace = 0) {
  const [vue, setVue] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let t = null;
    let dejaVue = false;
    const o = new IntersectionObserver((es) => {
      const dedans = es[es.length - 1].isIntersecting;
      clearTimeout(t);
      if (dedans) { dejaVue = true; setVue(true); } else if (dejaVue && grace > 0) t = setTimeout(() => setVue(false), grace); else setVue(false);
    }, { rootMargin: '100px 0px' });
    o.observe(el);
    return () => { clearTimeout(t); o.disconnect(); };
  }, [el, grace]);
  return vue;
}

export function HaImage({ hass, haid, refreshMs = 2000, kind = 'camera', fit = 'cover', alt = '', actif = true }) {
  const [src, setSrc] = useState(null);
  const token = hass && hass.auth && hass.auth.data ? hass.auth.data.access_token : null;
  /* Le jeton se LIT au moment de l'appel, il n'est plus une dependance.
   *
   * Home Assistant renouvelle son jeton d'acces periodiquement — de l'ordre
   * d'une demi-heure. Tant qu'il figurait dans les dependances, chaque
   * renouvellement coupait la boucle et la relancait. Ici cela ne coutait
   * qu'un tour perdu ; sur le direct plus bas, cela rendait l'ecran noir. */
  const jeton = useRef(token);
  jeton.current = token;
  const authentifie = !!token;
  /* Personne ne regarde, plus de vignette (lot 14 de l'audit du 03/10) : sous
   * la veille ou dans un onglet caché, l'image se retéléchargeait toutes les
   * deux secondes, toute la nuit. Sans grâce : une vignette n'a rien à
   * renégocier, le retour en relit une aussitôt — la dernière reste affichée
   * en attendant. */
  // `actif` : la caméra est à l'écran (P11b) ; hors de l'écran, la dernière image reste et plus rien ne se télécharge.
  const regardee = useRegard(0) && actif;
  useEffect(() => {
    if (!haid || !authentifie) { setSrc(null); return; }
    if (!regardee) return;
    let alive = true, enVol = null, depart = 0;
    const endpoint = kind === 'image' ? 'image_proxy' : 'camera_proxy';
    const fetchSnap = async () => {
      /* UNE REQUÊTE À LA FOIS, ET ON L'ATTEND (audit du 12/11, B9). Chaque tour abandonnait la requête d'avant
       * pour ne plus les empiler (audit de consolidation du 28/10, B7) : sur une caméra qui met plus de
       * `refreshMs` à répondre, aucune image n'arrivait donc jamais — la tuile restait sur son fond. Le tour
       * qui tombe pendant une requête passe son tour, comme la carte d'un robot (vacplan.jsx) : rien ne
       * s'empile, et l'image qui arrive est toujours la dernière demandée — elle ne peut plus reculer dans le
       * temps. Une requête qui ne revient pas au bout de `ATTENTE_MAX` est abandonnée, pour que la suivante
       * parte. */
      if (enVol) { if (Date.now() - depart < ATTENTE_MAX) return; enVol.abort(); }
      const ctrl = enVol = new AbortController();
      depart = Date.now();
      try {
        const res = await fetch(`/api/${endpoint}/${haid}`, { headers: { Authorization: `Bearer ${jeton.current}` }, signal: ctrl.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const blob = await res.blob();
        if (!alive || enVol !== ctrl) return;
        setSrc(URL.createObjectURL(blob));
      } catch { /* garde le fond en repli */ }
      finally { if (enVol === ctrl) enVol = null; }
    };
    fetchSnap();
    const id = setInterval(fetchSnap, refreshMs);
    return () => { alive = false; clearInterval(id); if (enVol) enVol.abort(); };
  }, [haid, authentifie, refreshMs, kind, regardee]);
  /* Une image se libère quand la suivante l'a remplacée, ou au démontage —
   * plus au nettoyage de la boucle : la pause l'aurait révoquée sous l'image
   * encore affichée (lot 14 de l'audit du 03/10). */
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  if (!src) return null;
  return <img src={src} alt={alt} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit }} />;
}

/**
 * Les serveurs ICE, demandes a Home Assistant.
 *
 * Un `stun:stun.l.google.com` etait ecrit ici en dur. Sur le reseau local cela
 * ne se voyait pas : les deux extremites sont sur le meme reseau, les candidats
 * « host » suffisent et aucun serveur n'est consulte. Depuis l'exterieur, en
 * revanche, il faut traverser deux NAT — et un STUN ne sert qu'a decouvrir sa
 * propre adresse publique, il ne relaie rien. Sans TURN la negociation
 * echouait, la camera restait noire, et l'interface de Home Assistant affichait
 * pourtant le flux : elle, elle demande sa configuration.
 *
 * `camera/webrtc/get_client_config` repond ce que l'installation a de mieux —
 * chez l'auteur, les STUN de Home Assistant et de Cloudflare, et surtout deux
 * TURN avec identifiants, dont un joignable en TLS sur le port 443.
 *
 * Le tableau vide est un repli volontaire : une version de Home Assistant qui
 * ignore cette commande n'a pas de WebRTC non plus, et sur un reseau local on
 * se connecte tres bien sans aucun serveur. Coder un service public en dur
 * serait doublement fautif — le projet s'interdit toute ressource externe, et
 * cela reviendrait a annoncer l'adresse publique de l'utilisateur a un tiers
 * qu'il n'a pas choisi.
 */
async function iceServers(conn, haid) {
  if (!conn) return [];
  try {
    const r = await conn.sendMessagePromise({ type: 'camera/webrtc/get_client_config', entity_id: haid });
    const s = r && r.configuration && r.configuration.iceServers;
    return Array.isArray(s) ? s : [];
  } catch {
    return [];
  }
}

// ── Lecteur caméra LIVE (porté de V1) : WebRTC → HLS natif → MJPEG signé → snapshot ──
export function CamLive({ hass, haid, online: enLigne = true, nom = '' }) {
  const vidRef = useRef(null);
  const imgRef = useRef(null);
  const [mode, setMode] = useState('loading'); // loading | video | mjpeg | snap | off
  // Coupé par le regard : une vignette tient la place pendant la renégociation
  // du réveil (relecture du lot 14), sinon la tuile restait vide des secondes.
  const [reprise, setReprise] = useState(false);
  const token = hass && hass.auth && hass.auth.data ? hass.auth.data.access_token : null;
  /* LE DIRECT NE REPART PAS PARCE QUE LE JETON A CHANGE (audit du 29/09).
   *
   * La camera murale devenait noire toutes les demi-heures environ. Ce n'etait
   * ni le reseau ni la camera : Home Assistant renouvelle son jeton d'acces,
   * `token` changeait, l'effet se rejouait, et TOUTE la negociation WebRTC
   * recommencait — session fermee, piste perdue, ecran noir le temps d'en
   * rouvrir une.
   *
   * Or cet effet ne se sert jamais de la VALEUR du jeton : il verifie
   * seulement qu'on est authentifie, et tout ce qui a besoin d'etre signe
   * passe par `conn`, qui, lui, ne change pas a chaque renouvellement. Une
   * dependance sur un booleen suffit donc, et elle ne bascule qu'a la
   * connexion ou a la deconnexion. */
  const authentifie = !!token;
  const conn = hass && hass.connection ? hass.connection : null;
  /* Le mode privé (chantier du 20/11, A8) : l'objectif est occulté, il n'y a rien à montrer — et rien à
   * négocier. Une caméra privée ne demande donc PLUS de flux, comme une caméra hors ligne ; mais elle le DIT
   * (`PanneauPrive`) au lieu de rester noire. Chez Reolink, privée, elle passe aussi « indisponible » : c'est le
   * mode, pas une panne. */
  const prive = camPrivee(LOGGIA_INDEX, hass && hass.states, haid);
  const online = enLigne && !prive;
  /* Personne ne regarde, plus de direct (lot 14 de l'audit du 03/10). Sous la
   * veille — posée par-dessus l'Accueil sans le démonter — ou dans un onglet
   * caché, chaque caméra gardait sa session toute la nuit. Elle se ferme
   * maintenant après `GRACE_DIRECT` (30 s, le pourquoi dans regard.js) : un
   * retour rapide ne coupe rien, un retour tardif renégocie (quelques
   * secondes, 12 au plus). */
  // La place de la caméra, et si elle est à l'écran : tout de suite pour la vignette, après la grâce pour le direct (P11b).
  const [cadre, setCadre] = useState(null);
  const vueVignette = useALEcran(cadre, 0);
  const vueDirect = useALEcran(cadre, GRACE_DIRECT);
  const regardee = useRegard(GRACE_DIRECT) && vueDirect;
  useEffect(() => {
    let cancelled = false, cleanupRtc = null;
    setMode('loading');
    if (!online || !authentifie || !conn) { setMode('off'); return; }
    // Coupé, mais `<video>` et `<img>` restent montés (« loading » ne montre
    // rien) : au retour, l'effet retrouve ses références pour les refermer.
    if (!regardee) { setReprise(true); return; }
    /* Un flux qui a réussi à se connecter peut mourir en route — la 5G
     * capricieuse gèle la vidéo sans la fermer, et l'image figée a l'air d'un
     * direct. Sans nouvelle frame décodée pendant trois relevés (9 s), on
     * abandonne le direct pour le repli : mieux vaut un instantané de 2 s
     * qu'un faux direct. */
    let gelIv = null;
    const armerGel = () => {
      clearInterval(gelIv);
      let vues = -1, immobiles = 0;
      gelIv = setInterval(() => {
        const v = vidRef.current;
        if (cancelled || !v) return;
        // Pendant la grâce, un onglet caché peut cesser de décoder : un compteur
        // immobile quand personne ne regarde ne prouve aucun gel, et un retour
        // rapide aurait trouvé le direct remplacé par le MJPEG (lot 14 de
        // l'audit du 03/10).
        if (!pageRegardee()) { immobiles = 0; return; }
        const n = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames
          : (v.webkitDecodedFrameCount != null ? v.webkitDecodedFrameCount : null);
        if (n == null) { clearInterval(gelIv); return; } // pas de compteur : impossible de juger
        if (n === vues) {
          immobiles += 1;
          if (immobiles >= 3) {
            clearInterval(gelIv);
            if (cleanupRtc) { try { cleanupRtc(); } catch {} cleanupRtc = null; }
            startMjpeg();
          }
        } else { vues = n; immobiles = 0; }
      }, 3000);
    };
    const startMjpeg = async () => {
      if (cancelled) return;
      clearInterval(gelIv); // le direct est abandonné : plus rien à surveiller
      try {
        const r = await conn.sendMessagePromise({ type: 'auth/sign_path', path: `/api/camera_proxy_stream/${haid}`, expires: 3600 });
        if (cancelled) return;
        if (r && r.path && imgRef.current) { imgRef.current.onerror = () => { if (!cancelled) setMode('snap'); }; imgRef.current.src = r.path; setMode('mjpeg'); }
        else setMode('snap');
      } catch { setMode('snap'); }
    };
    const startHls = async () => {
      if (cancelled) return;
      const v = vidRef.current;
      const nativeHls = v && v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl');
      if (nativeHls) {
        try {
          const res = await conn.sendMessagePromise({ type: 'camera/stream', entity_id: haid, format: 'hls' });
          if (cancelled) return;
          if (res && res.url && vidRef.current) { vidRef.current.srcObject = null; vidRef.current.onerror = () => { if (!cancelled) startMjpeg(); }; vidRef.current.src = res.url; setMode('video'); armerGel(); vidRef.current.play && vidRef.current.play().catch(() => {}); return; }
        } catch { /* HLS indispo → MJPEG */ }
      }
      startMjpeg();
    };
    const startRtc = async () => {
      if (typeof RTCPeerConnection === 'undefined') return false;
      let sessionId = null, gotTrack = false, unsub = null;
      /* La configuration ICE arrive du serveur : entre la demande et la reponse,
       * le composant peut avoir ete demonte. Sans cette garde, le nettoyage
       * passait alors que `cleanupRtc` valait encore `null`, puis l'execution
       * reprenait ici et ouvrait une connexion que plus personne ne fermait.
       * Changer de vue rapidement accumulait sessions et sockets. */
      const glacons = await iceServers(conn, haid);
      if (cancelled) return false;
      const pc = new RTCPeerConnection({ iceServers: glacons });
      cleanupRtc = () => { try { unsub && unsub(); } catch {} try { pc.close(); } catch {} };
      if (cancelled) { cleanupRtc(); cleanupRtc = null; return false; }
      try { pc.addTransceiver('video', { direction: 'recvonly' }); pc.addTransceiver('audio', { direction: 'recvonly' }); } catch {}
      pc.addEventListener('track', (e) => { if (cancelled) return; gotTrack = true; if (vidRef.current && e.streams && e.streams[0]) { vidRef.current.srcObject = e.streams[0]; setMode('video'); armerGel(); vidRef.current.play && vidRef.current.play().catch(() => {}); } });
      pc.addEventListener('icecandidate', (e) => { if (cancelled || !sessionId || !e.candidate) return; conn.sendMessagePromise({ type: 'camera/webrtc/candidate', entity_id: haid, session_id: sessionId, candidate: { candidate: e.candidate.candidate, sdpMLineIndex: e.candidate.sdpMLineIndex, sdpMid: e.candidate.sdpMid } }).catch(() => {}); });
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        unsub = await conn.subscribeMessage((msg) => {
          if (cancelled || !msg) return;
          if (msg.type === 'session') sessionId = msg.session_id;
          else if (msg.type === 'answer') pc.setRemoteDescription({ type: 'answer', sdp: msg.answer }).catch(() => {});
          else if (msg.type === 'candidate' && msg.candidate) { try { pc.addIceCandidate(new RTCIceCandidate(typeof msg.candidate === 'string' ? { candidate: msg.candidate, sdpMLineIndex: 0 } : msg.candidate)); } catch {} }
        }, { type: 'camera/webrtc/offer', entity_id: haid, offer: pc.localDescription.sdp },
        // Une offre vaut pour UNE connexion : rejouée après une coupure, elle
        // négocierait un flux que plus personne n'écoute (audit du 03/10).
        { resubscribe: false });
        /* Le meme piege que pour la configuration ICE, quinze lignes plus haut
         * — et il restait ouvert (audit du 27/09). `createOffer`,
         * `setLocalDescription` et cet abonnement s'attendent : on peut avoir
         * change de camera entre-temps. Le nettoyage de l'effet a alors deja
         * appele `cleanupRtc` avec `unsub` encore a `null` : il n'a ferme que
         * `pc`, et l'abonnement arrive ici pour ne plus jamais etre ferme.
         * Changer vite de camera pendant la negociation laissait donc un
         * abonnement `camera/webrtc/offer` par passage.
         *
         * On ferme les deux a la main : `cleanupRtc` a pu etre remis a `null`
         * entre-temps, et refermer ce qui l'est deja ne coute rien. */
        if (cancelled) {
          try { unsub(); } catch { /* deja ferme */ }
          try { pc.close(); } catch { /* deja fermee */ }
          cleanupRtc = null;
          return false;
        }
      } catch { cleanupRtc(); cleanupRtc = null; return false; }
      /* Quatre secondes suffisent en direct, sur le reseau local. Passer par un
       * relais TURN en demande davantage : allocation aupres du relais, puis
       * chaque paquet fait un detour. On accorde donc jusqu'a douze secondes,
       * mais seulement tant qu'ICE progresse — un etat `failed` ou `closed`
       * rend la main tout de suite, sans faire attendre le repli. */
      return await new Promise((resolve) => {
        const debut = Date.now();
        const fini = (v) => { clearInterval(iv); resolve(v); };
        const iv = setInterval(() => {
          if (gotTrack) return fini(true);
          if (cancelled) return fini(false);
          const et = pc.iceConnectionState;
          if (et === 'failed' || et === 'closed') return fini(false);
          const ecoule = Date.now() - debut;
          const encours = et === 'new' || et === 'checking';
          if (ecoule > (encours ? 12000 : 4000)) return fini(false);
        }, 150);
      });
    };
    (async () => { const ok = await startRtc(); if (cancelled) return; if (!ok) { if (cleanupRtc) { try { cleanupRtc(); } catch {} cleanupRtc = null; } await startHls(); } })();
    // Captures : dans le nettoyage, `ref.current` peut avoir change.
    const vidCapture = vidRef.current;
    const imgCapture = imgRef.current;
    return () => { cancelled = true; clearInterval(gelIv); if (cleanupRtc) { try { cleanupRtc(); } catch {} } const v = vidCapture; if (v) { try { v.pause(); } catch {} try { v.srcObject = null; } catch {} v.removeAttribute('src'); try { v.load(); } catch {} } const im = imgCapture; if (im) { im.onerror = null; im.removeAttribute('src'); } };
  }, [haid, online, authentifie, conn, regardee]);
  const cover = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
  if (prive) return <PanneauPrive nom={nom} />;
  if (mode === 'off') return null; // repli sur le fond gradient de la tuile
  /* Le flux porte le NOM de la caméra (20/09) : une image sans texte ne dit
   * rien à qui ne la voit pas, et « Flux de la caméra » ne disait pas laquelle. */
  const dit = nom ? tr('Caméra {x}, en direct', { x: nom }) : tr('Flux de la caméra');
  return (
    <>
      <span ref={setCadre} aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      <video ref={vidRef} aria-label={dit} autoPlay muted playsInline style={{ ...cover, display: mode === 'video' ? 'block' : 'none' }} />
      <img ref={imgRef} alt={dit} style={{ ...cover, display: mode === 'mjpeg' ? 'block' : 'none' }} />
      {mode === 'snap' && <HaImage hass={hass} haid={haid} refreshMs={2000} kind="camera" alt={dit} actif={vueVignette} />}
      {/* Au réveil, la dernière vue en attendant la piste : HaImage ne
        * télécharge rien tant que personne ne regarde (son propre regard), et
        * se démonte quand le direct revient. Le premier chargement ne change pas. */}
      {mode === 'loading' && reprise && <HaImage hass={hass} haid={haid} refreshMs={2000} kind="camera" alt={dit} actif={vueVignette} />}
      {/* Les commandes de la caméra, au-dessus du bouton qui agrandit : le son (seulement si le flux en porte, et seulement
        * en direct vidéo — l'instantané n'en a pas) et, dans la fiche, la croix d'une caméra motorisée. */}
      {mode === 'video' && <BoutonSon vidRef={vidRef} nom={nom} />}
      <CamOrientation hass={hass} haid={haid} nom={nom} />
    </>
  );
}
