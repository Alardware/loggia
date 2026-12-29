/* Interrupteurs sans fil : voir les appuis, leur affecter un geste.
 *
 * Le principe tient en une phrase : on n'affiche pas un catalogue de modèles,
 * on montre ce que l'installation vient de dire. Appuyer sur un bouton le fait
 * apparaître dans le journal ci-dessous, avec le nom que lui donne
 * zigbee2mqtt (`on_press_release`, `up_hold`…). On affecte ce qu'on veut au
 * nom qu'on vient de voir. Une télécommande qu'aucun catalogue ne connaît se
 * règle donc comme les autres.
 *
 * Le serveur fait le reste : c'est `interrupteurs.py` qui écoute et qui
 * déclenche, pas cette page. Un bouton continue de marcher quand le dashboard
 * est fermé — c'est bien le moins pour un interrupteur.
 */
import {
  useState, useMemo, useEffect
} from 'react';
import { BottomSheet, EntPicker, cvName, useEtatServeur, Fi, Bascule, Saisie } from '../ui.jsx';
import { tr, trN } from '../i18n.js';
import { raisonEchec } from '../refus.js';
import { LOGGIA_INDEX } from '../state.js';
import { estPontZigbee } from '../prises.js';
import { commanderService } from '../actions.js';
import { useOptimiste } from '../optimiste.js';
import { BoutonConfirme } from '../fichecommune.jsx';
import { puceHaute } from '../styles.js';
import { entityCaps } from '../capabilities.js';
import { versHex } from '../contraste.js';
import { libelleGeste } from '../gestes.js';
import { Panneau, Pastille, Intertitre, MONO, FILET, btnDiscret, btnPrimaire, btnSecondaire } from './parcommun.jsx';

/* L'ecoute d'apprentissage s'ouvre pour ce temps, comme l'appairage de
 * zigbee2mqtt, puis se referme d'elle-meme. La duree vit ICI ; le serveur ne
 * fait que la borner (interrupteurs.py, ECOUTE_MAX_S — lot 15 de l'audit du 03/10). */
const ECOUTE_S = 300;

/* Les telecommandes que la page montre : toutes pendant l'ecoute, seulement
 * celles qui sont reglees sinon — coupee, l'ecoute ne doit pas laisser la page
 * se remplir de chaque telecommande de la maison. */
export function appareilsVisibles(appareils, ecoute) {
  return (appareils || []).filter(a => ecoute || ((a && a.affectees) || []).length > 0);
}

/* Les gestes proposés. `homeassistant.turn_on` et ses voisins marchent sur
 * TOUS les domaines — une lampe, une prise, un volet — là où `light.turn_on`
 * aurait limité le choix à l'éclairage. */
const GESTES = () => [
  { id: 'toggle', nom: tr('Basculer'), service: 'homeassistant.toggle',
    aide: tr('Allume si c’est éteint, éteint si c’est allumé') },
  { id: 'on', nom: tr('Allumer'), service: 'homeassistant.turn_on' },
  { id: 'off', nom: tr('Éteindre'), service: 'homeassistant.turn_off' },
  { id: 'plus', nom: tr('Monter la luminosité'), service: 'light.turn_on',
    extra: { brightness_step_pct: 10 }, domaines: ['light'],
    aide: tr('Par pas de 10 % (pour la molette d’un variateur)') },
  { id: 'moins', nom: tr('Baisser la luminosité'), service: 'light.turn_on',
    extra: { brightness_step_pct: -10 }, domaines: ['light'],
    aide: tr('Par pas de 10 % (pour la molette d’un variateur)') },
  { id: 'scene', nom: tr('Lancer une scène'), service: 'scene.turn_on', domaines: ['scene'] },
  { id: 'script', nom: tr('Lancer un script'), service: 'script.turn_on', domaines: ['script'] },
  { id: 'libre', nom: tr('Service libre'), service: '', libre: true,
    aide: tr('Pour tout le reste : écrivez le service et sa cible') },
];

/* Retrouve le geste d'une affectation déjà posée, pour rouvrir le formulaire
 * là où on l'avait laissé.
 *
 * Un même geste s'écrit de deux façons : « Allumer » vaut
 * `homeassistant.turn_on` en général, et `light.turn_on` dès qu'on lui a donné
 * une luminosité ou une couleur — que seul le domaine `light` sait recevoir.
 * Le pas de luminosité, lui, distingue « monter » de « allumer » sur le même
 * service. */
const PAR_ID = (id) => GESTES().find(g => g.id === id) || null;

function gesteDe(geste) {
  if (!geste || !geste.service) return null;
  const pas = (geste.data || {}).brightness_step_pct;
  if (pas === 10) return PAR_ID('plus');
  if (pas === -10) return PAR_ID('moins');
  const s = geste.service;
  if (s === 'homeassistant.toggle' || s === 'light.toggle') return PAR_ID('toggle');
  if (s === 'homeassistant.turn_on' || s === 'light.turn_on') return PAR_ID('on');
  if (s === 'homeassistant.turn_off' || s === 'light.turn_off') return PAR_ID('off');
  if (s === 'scene.turn_on') return PAR_ID('scene');
  if (s === 'script.turn_on') return PAR_ID('script');
  return null;   // service libre
}

/* Ce qu'un bouton déclenche, en français plutôt qu'en nom de service. */
function resume(gestes, hass) {
  return gestes.map(g => {
    const nom = (gesteDe(g) || {}).nom || g.service;
    const d = g.data || {};
    const bouts = [];
    if (d.entity_id) {
      const st = hass && hass.states && hass.states[d.entity_id];
      bouts.push(st ? cvName(st, d.entity_id) : d.entity_id);
    }
    if (d.brightness_pct != null) bouts.push(d.brightness_pct + ' %');
    if (Array.isArray(d.rgb_color)) bouts.push(tr('couleur'));
    if (d.color_temp_kelvin != null) bouts.push(d.color_temp_kelvin + ' K');
    return nom + (bouts.length ? ' → ' + bouts.join(' · ') : '');
  }).join(' · ');
}

/* versHex (contraste.js, lot 15 de l'audit du 03/10) ; `| 0` garde ce que
 * faisait la copie d'avant : tronquer, et 0 pour une valeur illisible. */
const enHex = (rgb) => versHex(rgb.map(v => v | 0));
const enRgb = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function depuis(ts) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - (ts || 0)));
  if (s < 60) return tr('il y a {n} s', { n: s });
  if (s < 3600) return tr('il y a {n} min', { n: Math.round(s / 60) });
  return tr('il y a {n} h', { n: Math.round(s / 3600) });
}

const SOURCES = { z2m: 'Zigbee2MQTT', zha: 'ZHA', deconz: 'deCONZ' };

/* Combien de gestes sont regles : un bouton compte des qu'il declenche
 * quelque chose. Le meme chiffre en tete de page et dans le sommaire. */
export function gestesRegles(affectations) {
  return Object.values(affectations || {}).reduce((n, a) => n
    + Object.values((a && a.actions) || {}).filter(g => Array.isArray(g) && g.length > 0).length, 0);
}

/** Le switch du pont de Zigbee2MQTT — son « Permit join » — : celui d'un
 * appareil Zigbee2MQTT / Bridge (la règle des prises, P1), sans catégorie ;
 * celui dont l'identifiant dit `permit_join` d'abord. `null` sans pont. */
export function switchDuPont(index) {
  const e = index && index.entityMeta, d = index && index.deviceMeta;
  if (!e || !d) return null;
  const ids = [...e.keys()].filter((id) => {
    const m = e.get(id) || {};
    const dev = m.deviceId ? d.get(m.deviceId) : null;
    return id.indexOf('switch.') === 0 && !m.category && !!dev && estPontZigbee({ fabricant: dev.manufacturer, modele: dev.model });
  }).sort();
  return ids.find(id => id.indexOf('permit_join') >= 0) || ids[0] || null;
}

/* L'appairage Zigbee (chantier Prises, § 9) : la bascule du pont de
 * Zigbee2MQTT, sortie d'Objets › Prises, en tête de la section. L'ouvrir
 * laisse n'importe quel appareil rejoindre le réseau : deux appuis
 * (`BoutonConfirme`) ; la fermer, un seul. Un compte ordinaire voit l'état,
 * sans geste, comme l'écoute. Pas de pont : pas de rangée. */
export function RangeeAppairage({ hass, admin }) {
  const id = switchDuPont(LOGGIA_INDEX);
  const st = id && hass && hass.states ? hass.states[id] || null : null;
  const [ov, poser] = useOptimiste(st ? st.state : null);
  if (!st) return null;
  const ouvert = ov != null ? ov : st.state === 'on';
  const commander = (oui) => { poser(oui); commanderService(hass, id, 'switch', oui ? 'turn_on' : 'turn_off', { entity_id: id }); };
  return (
    <Panneau titre={tr('Appairage Zigbee')} desc={ouvert ? tr('Appairage ouvert') : tr('Autorise un nouvel appareil à rejoindre le réseau')}
      droite={!admin ? <Pastille niveau={ouvert ? 'ok' : 'neutre'} point>{ouvert ? tr('Appairage ouvert') : tr('Appairage fermé')}</Pastille>
        : ouvert ? <Bascule on nom={tr('Fermer l’appairage')} cb={() => commander(false)} />
          : <BoutonConfirme libelle={tr('Ouvrir')} nom={tr('Ouvrir l’appairage')} onConfirme={() => commander(true)} />} />
  );
}

export function InterrupteursSection({ hass, onCompte = null }) {
  const h = hass && typeof hass.callWS === 'function' ? hass : null;
  const { etat, setEtat, err, setErr } =
    useEtatServeur(hass, 'loggia/interrupteurs/etat', 1500, tr('Écoute indisponible.'));
  const [cible, setCible] = useState(null);   // { cle, nom, action }

  /* Sondage régulier plutôt qu'un abonnement : le journal ne vit qu'en mémoire
   * du serveur, et une page de réglages ouverte quelques minutes ne justifie
   * pas d'ouvrir un canal à elle. Une seconde et demie suffit pour qu'un appui
   * paraisse instantané. */

  const affecter = async (cle, action, gestes, nom) => {
    if (!h) return;
    try {
      const r = await h.callWS({ type: 'loggia/interrupteurs/affecter', cle, action, gestes, nom: nom || '' });
      setEtat(e => (e ? { ...e, affectations: (r && r.affectations) || {} } : e));
      setCible(null);
    } catch (e) {
      // Un refus se dit comme tel et nomme sa clé ; une panne reste une panne
      // (audit du 03/10, refus.js). Il s'affichait en « Unauthorized ».
      setErr(raisonEchec(e, 'loggia_interrupteurs'));
    }
  };

  const affectations = (etat && etat.affectations) || {};
  const journal = (etat && etat.journal) || [];
  const sources = (etat && etat.sources) || null;
  const admin = !!(hass && hass.user && hass.user.is_admin);

  /* L'ecoute : le serveur dit combien de secondes il reste, la page compte à
   * rebours seconde par seconde entre deux lectures (toutes les 1,5 s). */
  const ecouteServeur = (etat && etat.ecoute) || null;
  const resteServeur = ecouteServeur ? ecouteServeur.reste : 0;
  const ouverteServeur = !!(ecouteServeur && ecouteServeur.active);
  const [finEcoute, setFinEcoute] = useState(0);
  useEffect(() => { setFinEcoute(ouverteServeur ? Date.now() + resteServeur * 1000 : 0); }, [resteServeur, ouverteServeur]);
  const [, setTic] = useState(0);
  useEffect(() => {
    if (!finEcoute) return undefined;
    const t = setInterval(() => setTic(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [finEcoute]);
  const reste = finEcoute ? Math.max(0, Math.round((finEcoute - Date.now()) / 1000)) : 0;
  const ecoute = reste > 0;
  const mmss = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  const ecouter = async (duree) => {
    if (!h) return;
    try {
      const r = await h.callWS({ type: 'loggia/interrupteurs/ecouter', duree });
      const e = (r && r.ecoute) || { active: false, reste: 0 };
      setEtat(x => (x ? { ...x, ecoute: e } : x));
    } catch (e) {
      // Même règle que le journal (audit du 03/10) : « Unauthorized » et le
      // motif du composant s'affichaient tels quels, dans les sept langues.
      setErr(e && e.code === 'unauthorized' ? tr('Réservé aux administrateurs.') : tr('L’écoute ne répond pas.'));
    }
  };
  const appareils = appareilsVisibles((etat && etat.appareils) || [], ecoute);

  // L'en-tete de la page compte les telecommandes et les gestes regles.
  // `onCompte` reste hors des dependances : recree a chaque rendu du parent,
  // il relancerait l'effet — et le parent — sans fin. Seuls les chiffres comptent.
  const nbTele = appareils.length, nbGestes = gestesRegles(affectations), lu = !!etat;
  useEffect(() => { if (onCompte && lu) onCompte({ telecommandes: nbTele, gestes: nbGestes }); }, [nbTele, nbGestes, lu]);

  /* Un même bouton n'apparaît qu'une fois, à son dernier appui : le journal
   * arrive du plus récent au plus ancien, on garde la première ligne de
   * chaque télécommande. Sans cela, trois appuis sur la même touche
   * poussaient les autres hors de la liste. */
  const derniers = [];
  journal.forEach(v => { if (!derniers.some(x => x.cle === v.cle)) derniers.push(v); });

  // Le libellé en français, et le code — toujours : c'est lui qu'on affecte.
  const geste = (code, grand = false) => {
    const lib = libelleGeste(code);
    return grand
      ? <>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--o-text)' }}>{lib || code}</div>
          {lib && <div style={{ ...MONO, fontSize: 11, color: 'var(--o-text3)', marginTop: 1 }}>{code}</div>}
        </>
      : <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          {lib && <span>{lib}</span>}
          <span style={{ ...MONO, fontSize: 11, color: 'var(--o-text3)' }}>{code}</span>
        </span>;
  };
  const puce = (nom, ok, pourquoi) => (
    <span key={nom} title={ok ? '' : pourquoi}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, background: ok ? 'rgba(var(--o-ok-rgb),.12)' : 'var(--o-s1)', color: ok ? 'var(--o-ok)' : 'var(--o-text3)' }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: ok ? 'var(--o-ok)' : 'var(--o-text3)' }} />
      {nom}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <RangeeAppairage hass={hass} admin={admin} />
      {/* Apprentissage : la page ne sait rien tant qu'on n'a pas appuyé. */}
      <Panneau titre={tr('Apprendre un bouton')}
        desc={ecoute ? tr('Appuyez sur un bouton : il apparaît ici, avec son nom. C’est ce nom qu’on affecte.') : tr('L’écoute est coupée : aucun nouvel appui n’apparaît. Les boutons déjà réglés marchent toujours.')}
        droite={err ? <Pastille niveau="danger" point>{tr('hors d’écoute')}</Pastille>
          : !admin ? <Pastille niveau={ecoute ? 'ok' : 'neutre'} point>{ecoute ? tr('à l’écoute') + ' · ' + mmss(reste) : tr('écoute coupée')}</Pastille>
            : ecoute
              ? <button onClick={() => ecouter(0)} style={{ ...btnSecondaire, border: '1px solid rgba(var(--o-accent-rgb),.55)', color: 'var(--o-accent-soft)' }}>
                  <Fi i="signal-stream" size={14} />{tr('Arrêter l’écoute')}<span style={{ ...MONO, fontWeight: 700 }}>{mmss(reste)}</span>
                </button>
              : <button onClick={() => ecouter(ECOUTE_S)} style={btnPrimaire}><Fi i="signal-stream" size={14} />{tr('Écouter 5 min')}</button>}>
        {/* Ce qui est reellement branche. Une page muette ne disait pas si
          * personne n'appuyait ou si personne n'ecoutait (retour 03/09). */}
        {sources && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 22px 16px', marginTop: -4 }}>
            {puce('Zigbee2MQTT', sources.z2m, sources.mqtt_present ? tr('MQTT est là, mais l’abonnement a échoué. Regardez le journal de Home Assistant.') : tr('Pas d’intégration MQTT sur cette installation'))}
            {puce('ZHA', sources.zha, '')}
            {puce('deCONZ', sources.deconz, '')}
          </div>
        )}
        {err && <div style={{ padding: '0 22px 14px', fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{err}</div>}
        {ecoute && <>
        <Intertitre>{tr('Derniers appuis')}</Intertitre>
        {derniers.length === 0 && !err && (
          <div style={{ fontSize: 12.5, color: 'var(--o-text3)', fontWeight: 500, padding: '4px 22px 16px' }}>
            {tr('Rien encore. Appuyez sur un bouton de votre télécommande : il se montrera ici.')}
          </div>
        )}
        {derniers.slice(0, 8).map(v => (
          <div key={v.cle} className="o-optrow" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '9px 22px', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.nom}</div>
              <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2 }}>{geste(v.action)}</div>
            </div>
            <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', marginLeft: 'auto' }}>{depuis(v.ts)}</span>
            <button onClick={() => setCible({ cle: v.cle, nom: v.nom, action: v.action })} style={btnDiscret}>
              {((affectations[v.cle] || {}).actions || {})[v.action] ? tr('Modifier') : tr('Affecter')}
            </button>
          </div>
        ))}
        {derniers.length > 0 && (
          <div style={{ padding: '8px 22px 18px', fontSize: 12, fontWeight: 500, color: 'var(--o-text2)' }}>{tr('Un même bouton n’apparaît qu’une fois, à son dernier appui.')}</div>
        )}
        </>}
      </Panneau>

      {/* Les appareils connus : ceux qu'on a entendus, et ceux qu'on a réglés. */}
      {appareils.map(ap => {
        const posees = (affectations[ap.cle] || {}).actions || {};
        const boutons = Array.from(new Set([...(ap.affectees || []), ...(ap.vues || [])])).sort();
        const regles = boutons.filter(b => (posees[b] || []).length > 0).length;
        const gTxt = regles === 0 ? tr('aucun geste') : trN(regles, '{n} geste', '{n} gestes');
        const bTxt = trN(boutons.length, '{n} bouton', '{n} boutons');
        return (
          <Panneau key={ap.cle} titre={ap.nom} desc={SOURCES[ap.source] || ap.source}
            titreStyle={{ fontFamily: 'var(--o-font)', fontStyle: 'normal', fontSize: 15, fontWeight: 700, letterSpacing: 0 }}
            droite={<span style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text2)', whiteSpace: 'nowrap' }}>{tr('{a} sur {n}', { a: gTxt, n: bTxt })}</span>}>
            {boutons.map(btn => {
              const gestes = posees[btn] || [];
              return (
                <div key={btn} className="o-optrow" style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '10px 22px', borderTop: FILET, flexWrap: 'wrap' }}>
                  <div style={{ width: 160, flexShrink: 0, minWidth: 0 }}>{geste(btn, true)}</div>
                  <div style={{ flex: '1 1 160px', minWidth: 0, fontSize: 12.5, fontWeight: 700, color: gestes.length ? 'var(--o-accent-soft)' : 'var(--o-text3)' }}>
                    {gestes.length ? resume(gestes, hass) : tr('libre')}
                  </div>
                  <span style={{ display: 'flex', gap: 8, flexShrink: 0, marginLeft: 'auto' }}>
                    <button onClick={() => setCible({ cle: ap.cle, nom: ap.nom, action: btn })} style={btnDiscret}>
                      {gestes.length ? tr('Modifier') : tr('Affecter')}
                    </button>
                    {gestes.length > 0 && (
                      <button onClick={() => affecter(ap.cle, btn, [], ap.nom)} style={{ ...btnDiscret, color: 'var(--o-text3)' }}>
                        {tr('Retirer')}
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </Panneau>
        );
      })}

      {cible && (
        <FeuilleAffectation
          hass={hass}
          cible={cible}
          existant={((affectations[cible.cle] || {}).actions || {})[cible.action] || []}
          onFermer={() => setCible(null)}
          onValider={(gestes) => affecter(cible.cle, cible.action, gestes, cible.nom)}
        />
      )}
    </div>
  );
}

/* Le formulaire : un geste, une cible, et ce qu'on veut en plus.
 *
 * Un seul geste par bouton — le format de stockage en accepte plusieurs (c'est
 * une liste), mais rien ne les demande encore, et un formulaire à plusieurs
 * lignes coûterait plus qu'il ne rapporte.
 *
 * La luminosité et la couleur ne s'affichent que si la lampe visée sait les
 * recevoir : `entityCaps` lit ses `supported_color_modes` plutôt que de le
 * déduire du domaine. Une ampoule blanche ne se verra donc pas proposer une
 * couleur qu'elle ne peut pas prendre.
 */
function FeuilleAffectation({ hass, cible, existant, onFermer, onValider }) {
  const dejaLa = existant[0] || null;
  const d0 = (dejaLa && dejaLa.data) || {};
  const [geste, setGeste] = useState(() => (gesteDe(dejaLa) || GESTES()[0]).id);
  const [entite, setEntite] = useState(d0.entity_id || '');
  const [libre, setLibre] = useState(() => (gesteDe(dejaLa) ? '' : ((dejaLa && dejaLa.service) || '')));
  const [choisir, setChoisir] = useState(false);
  const [lum, setLum] = useState(d0.brightness_pct != null ? d0.brightness_pct : null);
  const [coul, setCoul] = useState(() => {
    if (Array.isArray(d0.rgb_color)) return { rgb: d0.rgb_color.slice(0, 3) };
    if (d0.color_temp_kelvin != null) return { k: d0.color_temp_kelvin };
    return null;
  });

  const g = GESTES().find(x => x.id === geste) || GESTES()[0];
  const etat = (hass && hass.states && hass.states[entite]) || null;
  const nomEntite = useMemo(() => (entite ? (etat ? cvName(etat, entite) : entite) : ''), [etat, entite]);

  /* Ce que la lampe sait faire, d'après elle — pas d'après son domaine. */
  const caps = useMemo(() => (etat && entite.indexOf('light.') === 0 ? entityCaps(entite, etat) : null), [etat, entite]);
  const peutLum = !!(caps && caps.can.has('set_brightness'));
  const peutCoul = !!(caps && caps.can.has('set_color'));
  const peutTemp = !!(caps && caps.can.has('set_color_temp'));
  const enPlus = (geste === 'on' || geste === 'toggle') && (peutLum || peutCoul || peutTemp);
  const at = (etat && etat.attributes) || {};
  const kMin = at.min_color_temp_kelvin || 2000;
  const kMax = at.max_color_temp_kelvin || 6500;

  const pret = g.libre
    ? (libre.trim().split('.').length === 2 && libre.trim().split('.').every(Boolean))
    : !!entite;

  const valider = () => {
    let service = g.libre ? libre.trim() : g.service;
    const data = { ...(g.extra || {}) };
    if (entite) data.entity_id = entite;
    if (enPlus) {
      if (peutLum && lum != null) data.brightness_pct = lum;
      if (coul && Array.isArray(coul.rgb) && peutCoul) data.rgb_color = coul.rgb;
      else if (coul && coul.k != null && peutTemp) data.color_temp_kelvin = coul.k;
      /* `homeassistant.turn_on` ne sait rien de la luminosité ni de la
       * couleur : dès qu'on en pose une, le geste passe par le domaine
       * `light`, seul à les comprendre. */
      if (data.brightness_pct != null || data.rgb_color || data.color_temp_kelvin != null) {
        service = geste === 'toggle' ? 'light.toggle' : 'light.turn_on';
      }
    }
    onValider([Object.keys(data).length ? { service, data } : { service }]);
  };

  const champ = { width: '100%', padding: '10px 12px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text1)', fontSize: 13, fontWeight: 500, boxSizing: 'border-box' };
  // La puce partagée (styles.js) ; `puce` nomme déjà, plus haut, la pastille
  // d'une source (lot 15 de l’audit du 03/10).
  const puce = puceHaute;
  const label = { fontSize: 12, fontWeight: 700, marginBottom: 6 };

  return (
    <BottomSheet onClose={onFermer} title={cible.nom}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '2px 0 8px' }}>
        <Saisie v={[geste, entite, libre, lum, coul]} />
        <div>
          <div style={{ fontSize: 12, color: 'var(--o-text2)', fontWeight: 500 }}>{tr('Quand ce bouton est actionné')}</div>
          <code style={{ display: 'inline-block', marginTop: 5, fontSize: 13, fontWeight: 700, padding: '5px 11px', borderRadius: 10, background: 'rgba(var(--o-accent-rgb),.14)', color: 'var(--o-accent-soft)' }}>{cible.action}</code>
        </div>

        <div>
          <div style={label}>{tr('Faire')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {GESTES().map(x => (
              <button key={x.id} onClick={() => setGeste(x.id)} style={puce(x.id === geste)}>{x.nom}</button>
            ))}
          </div>
          {g.aide && <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginTop: 7 }}>{g.aide}</div>}
        </div>

        {g.libre && (
          <div>
            <div style={label}>{tr('Service')}</div>
            <input aria-label={tr('Service à appeler')} value={libre} onChange={e => setLibre(e.target.value)} placeholder="script.turn_on" spellCheck={false} style={champ} />
          </div>
        )}

        <div>
          <div style={label}>{g.libre ? tr('Sur (facultatif)') : tr('Sur')}</div>
          <button onClick={() => setChoisir(true)} style={{ ...champ, textAlign: 'left', cursor: 'pointer', color: entite ? 'var(--o-text1)' : 'var(--o-text3)' }}>
            {entite ? nomEntite : tr('Choisir une entité…')}
          </button>
          {entite && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 5 }}>
              <code style={{ fontSize: 11, color: 'var(--o-text3)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entite}</code>
              <button onClick={() => setEntite('')} style={{ flexShrink: 0, padding: '4px 9px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, background: 'var(--o-s1)', color: 'var(--o-text2)' }}>{tr('Effacer')}</button>
            </div>
          )}
        </div>

        {/* Luminosité et couleur : seulement si la lampe sait les recevoir. */}
        {enPlus && (
          <div style={{ borderTop: 'var(--o-bw,1px) solid var(--o-bd3)', paddingTop: 13 }}>
            <div style={label}>{tr('À l’allumage')}</div>
            <div style={{ fontSize: 12, color: 'var(--o-text3)', fontWeight: 500, marginBottom: 9 }}>
              {tr('Facultatif. Sans rien ici, la lampe reprend son dernier état.')}
            </div>
            {peutLum && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button onClick={() => setLum(v => (v == null ? 70 : null))} style={puce(lum != null)}>{tr('Luminosité')}</button>
                {lum != null && (
                  <>
                    <input aria-label={tr('Luminosité, en pourcentage')} type="range" min={1} max={100} value={lum} onChange={e => setLum(Number(e.target.value))}
                      style={{ flex: 1, minWidth: 120, accentColor: 'var(--o-accent)' }} />
                    <span style={{ width: 46, textAlign: 'right', fontSize: 12, fontWeight: 800 }}>{lum + '\u00a0%'}</span>
                  </>
                )}
              </div>
            )}
            {(peutCoul || peutTemp) && (
              <div style={{ marginTop: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button onClick={() => setCoul(null)} style={puce(!coul)}>{tr('Couleur inchangée')}</button>
                  {peutCoul && (
                    <button onClick={() => setCoul(c => (c && c.rgb ? c : { rgb: [255, 170, 60] }))} style={puce(!!(coul && coul.rgb))}>
                      {tr('Une couleur')}
                    </button>
                  )}
                  {peutTemp && (
                    <button onClick={() => setCoul(c => (c && c.k != null ? c : { k: Math.round((kMin + kMax) / 2) }))} style={puce(!!(coul && coul.k != null))}>
                      {tr('Un blanc')}
                    </button>
                  )}
                </div>
                {coul && coul.rgb && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 9 }}>
                    <input aria-label={tr('Couleur de la lumière')} type="color" value={enHex(coul.rgb)} onChange={e => setCoul({ rgb: enRgb(e.target.value) })}
                      style={{ width: 54, height: 34, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }} />
                    <code style={{ fontSize: 12, color: 'var(--o-text3)' }}>{enHex(coul.rgb)}</code>
                  </div>
                )}
                {coul && coul.k != null && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 9, flexWrap: 'wrap' }}>
                    <input aria-label={tr('Température de couleur, en kelvins')} type="range" min={kMin} max={kMax} step={50} value={coul.k} onChange={e => setCoul({ k: Number(e.target.value) })}
                      style={{ flex: 1, minWidth: 120, accentColor: 'var(--o-accent)' }} />
                    <span style={{ width: 60, textAlign: 'right', fontSize: 12, fontWeight: 800 }}>{coul.k} K</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 2 }}>
          <button onClick={valider} disabled={!pret}
            style={{ padding: '10px 18px', borderRadius: 10, border: 'none', cursor: pret ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700, background: pret ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: pret ? '#fff' : 'var(--o-text3)' }}>
            {tr('Enregistrer')}
          </button>
        </div>
      </div>

      {choisir && (
        <BottomSheet onClose={() => setChoisir(false)} title={tr('Choisir une entité')}>
          {/* `autoFocus` est ici delibere : ce selecteur s'ouvre en reponse a un
            * clic, pour saisir tout de suite. Le retirer obligerait a un second
            * clic — la regle vise les champs focalises au CHARGEMENT d'une page,
            * ce qui n'est pas le cas. */}
            <EntPicker hass={hass} autoFocus domaines={g.domaines || null}
            onPick={(id) => { setEntite(id); setChoisir(false); }} />
        </BottomSheet>
      )}
    </BottomSheet>
  );
}

