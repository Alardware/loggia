/* Le Wi-Fi des invités : un code à scanner, et le mot de passe pour qui préfère le taper (lot F, ADR 0408, C24).
 *
 * Deux sources, dans cet ordre :
 *   A. l'image que la box publie déjà (une entité `image`, reconnue par le composant à sa plateforme et à sa clé stable) :
 *      Home Assistant la sert, Loggia ne fait que l'afficher ;
 *   B. le réseau que l'administrateur a écrit ici — nom, sécurité, mot de passe. Le mot de passe vit dans le magasin du serveur ;
 *      cette feuille ne le lit (`loggia/wifi/lire`) que pour un administrateur, le garde en mémoire le temps qu'elle est
 *      ouverte, et ne l'écrit NULLE PART : ni stockage du navigateur, ni journal, ni adresse, ni message d'erreur.
 *
 * Chargée à la demande (l'encodeur de code QR et ses tables ne sont pas dans le démarrage). Le code est noir sur blanc quel que
 * soit le thème : un lecteur de code ne lit pas un code clair sur fond sombre.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { BottomSheet, TitreFeuille, ListeChoix, Fi, Saisie } from './ui.jsx';
import { tr } from './i18n.js';
import { raisonEchec } from './refus.js';
import { encoderQr, cheminQr } from './qr.js';
import { chaineWifi, securiteSure } from './wifiqr.js';

const REMASQUER_MS = 30000;
const SECURITES = () => [
  { id: 'WPA', label: 'WPA2 / WPA' }, { id: 'SAE', label: 'WPA3' }, { id: 'WEP', label: 'WEP' }, { id: 'nopass', label: tr('Réseau ouvert') },
];
const champ = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 12, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text)', font: 'inherit', fontSize: 14, fontWeight: 500 };
const etiquette = { fontSize: 12, fontWeight: 700, color: 'var(--o-text2)', marginBottom: 6 };
const bouton = { minHeight: 40, padding: '0 14px', borderRadius: 12, border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 13, fontWeight: 700, background: 'var(--o-s1)', color: 'var(--o-text1)' };
const boutonPlein = { ...bouton, background: 'var(--o-accent-fond)', color: '#fff' };

/** Le code, noir sur blanc : un seul tracé, zone calme de quatre modules. */
function CodeQr({ reseau, nom }) {
  const dessin = useMemo(() => {
    try {
      const qr = encoderQr(chaineWifi(reseau));
      return { d: cheminQr(qr.modules), n: qr.taille + 8 };
    } catch { return null; }
  }, [reseau.ssid, reseau.motdepasse, reseau.securite]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!dessin) return <div role="alert" style={{ fontSize: 13, fontWeight: 700, color: 'var(--o-bad)' }}>{tr('Ce réseau ne tient pas dans un code à scanner.')}</div>;
  return (
    <div style={{ background: '#fff', padding: 12, borderRadius: 16, width: 'min(100%, 280px)', boxSizing: 'border-box', margin: '0 auto' }}>
      <svg role="img" aria-label={nom} viewBox={`0 0 ${dessin.n} ${dessin.n}`} shapeRendering="crispEdges" style={{ display: 'block', width: '100%', height: 'auto' }}>
        <path d={dessin.d} fill="#000" />
      </svg>
    </div>
  );
}

export function FeuilleWifi({ hass, images = [], admin = false, onClose }) {
  const ws = hass && typeof hass.callWS === 'function' ? hass : null;
  const [etat, setEtat] = useState(null);        // ce que tout compte apprend : le réseau existe, son nom, sa sécurité
  const [secret, setSecret] = useState(null);    // le réseau en entier — en mémoire seulement, jamais écrit
  const [voir, setVoir] = useState(false);
  const [copie, setCopie] = useState(false);
  const [edition, setEdition] = useState(false);
  const [brouillon, setBrouillon] = useState({ ssid: '', securite: 'WPA', motdepasse: '' });
  const [erreur, setErreur] = useState('');
  const [arme, setArme] = useState(false);
  const [image, setImage] = useState(images[0] || '');
  const minuterie = useRef(0);

  const lire = async () => {
    if (!ws) return;
    try {
      const e = await ws.callWS({ type: 'loggia/wifi/etat' });
      setEtat(e);
      if (admin && e && e.regle) setSecret(await ws.callWS({ type: 'loggia/wifi/lire' }));
      else setSecret(null);
    } catch (err) { setErreur(raisonEchec(err)); }
  };
  useEffect(() => { lire(); return () => { clearTimeout(minuterie.current); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // Le mot de passe se recache seul, et à la fermeture il n'existe plus nulle part.
  useEffect(() => {
    if (!voir) return undefined;
    minuterie.current = setTimeout(() => setVoir(false), REMASQUER_MS);
    return () => clearTimeout(minuterie.current);
  }, [voir]);
  useEffect(() => { if (!arme) return undefined; const t = setTimeout(() => setArme(false), 4000); return () => clearTimeout(t); }, [arme]);

  const ecrire = async (reseau) => {
    setErreur('');
    try {
      const e = await ws.callWS({ type: 'loggia/wifi/regler', reseau });
      setEtat(e);
      setEdition(false); setArme(false);
      setBrouillon({ ssid: '', securite: 'WPA', motdepasse: '' });
      if (e && e.regle) setSecret(await ws.callWS({ type: 'loggia/wifi/lire' })); else setSecret(null);
    } catch (err) { setErreur(raisonEchec(err)); }
  };
  const copier = async () => {
    try { await navigator.clipboard.writeText(secret.motdepasse); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* le presse-papiers refuse : rien à dire de plus */ }
  };
  const urlImage = (id) => {
    const st = hass && hass.states && hass.states[id];
    return st && st.attributes && typeof st.attributes.entity_picture === 'string' ? st.attributes.entity_picture : '';
  };
  const nomImage = (id) => {
    const st = hass && hass.states && hass.states[id];
    return (st && st.attributes && st.attributes.friendly_name) || id;
  };

  const sourceA = images.length > 0 && !!urlImage(image || images[0]);
  const montrerB = !!secret;
  return (
    <BottomSheet onClose={onClose}>
      {() => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <TitreFeuille style={{ fontSize: 17, fontWeight: 700 }}>{tr('Wi-Fi des invités')}</TitreFeuille>

          {sourceA && !edition && (
            <>
              <div style={{ background: '#fff', padding: 12, borderRadius: 16, width: 'min(100%, 280px)', boxSizing: 'border-box', margin: '0 auto' }}>
                <img src={urlImage(image || images[0])} alt={tr('Code Wi-Fi des invités')} style={{ display: 'block', width: '100%', height: 'auto' }} />
              </div>
              {images.length > 1 && (
                <ListeChoix label={tr('Réseau')} value={image || images[0]} onChange={setImage}
                  options={images.map(id => ({ id, label: nomImage(id) }))} style={{ ...champ, maxWidth: 280, margin: '0 auto' }} />
              )}
              <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', textAlign: 'center' }}>{tr('Ce code vient de votre box. Scannez-le avec l’appareil photo du téléphone : il propose de rejoindre le réseau.')}</div>
            </>
          )}

          {!sourceA && montrerB && !edition && (
            <>
              <CodeQr reseau={secret} nom={tr('Code Wi-Fi des invités')} />
              <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)', textAlign: 'center' }}>{tr('Scannez-le avec l’appareil photo du téléphone : il propose de rejoindre {ssid}.', { ssid: secret.ssid })}</div>
              {!securiteSure(secret.securite) || !secret.motdepasse ? (
                <div role="note" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--o-warn)' }}>
                  {!secret.motdepasse ? tr('Réseau ouvert : n’importe qui à portée peut s’y connecter.') : tr('Chiffrement faible (WEP) : à éviter, il se casse en quelques minutes.')}
                </div>
              ) : null}
              {secret.motdepasse ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={etiquette}>{tr('Mot de passe')}</div>
                    <div style={{ ...champ, fontFamily: 'var(--o-mono, monospace)', overflowWrap: 'anywhere' }}>{voir ? secret.motdepasse : '••••••••••'}</div>
                  </div>
                  <button type="button" onClick={() => setVoir(v => !v)} aria-pressed={voir} style={{ ...bouton, alignSelf: 'flex-end' }}>
                    <Fi i={voir ? 'eye-crossed' : 'eye'} size={16} /> <span>{voir ? tr('Masquer') : tr('Afficher')}</span>
                  </button>
                  <button type="button" onClick={copier} style={{ ...bouton, alignSelf: 'flex-end' }}>{copie ? tr('Copié') : tr('Copier')}</button>
                </div>
              ) : null}
            </>
          )}

          {!sourceA && !montrerB && !edition && (
            <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--o-text2)' }}>
              {etat && etat.regle && !admin
                ? tr('Seul un administrateur peut afficher le code de ce réseau.')
                : admin ? tr('Aucun code à montrer. Réglez le réseau des invités (nom, sécurité, mot de passe), ou activez dans Home Assistant l’image Wi-Fi invité de votre box (Fritz!Box, UniFi — désactivée par défaut —, devolo).')
                  : tr('Aucun code Wi-Fi n’est disponible.')}
            </div>
          )}

          {admin && edition && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Saisie v={brouillon} />
              <label style={{ display: 'block' }}>
                <div style={etiquette}>{tr('Nom du réseau')}</div>
                <input aria-label={tr('Nom du réseau')} value={brouillon.ssid} maxLength={32} autoComplete="off" onChange={e => setBrouillon({ ...brouillon, ssid: e.target.value })} style={champ} />
              </label>
              <div>
                <div style={etiquette}>{tr('Sécurité')}</div>
                <ListeChoix label={tr('Sécurité')} value={brouillon.securite} onChange={v => setBrouillon({ ...brouillon, securite: v })} options={SECURITES()} style={champ} />
              </div>
              {brouillon.securite !== 'nopass' && (
                <label style={{ display: 'block' }}>
                  <div style={etiquette}>{tr('Mot de passe')}</div>
                  <input aria-label={tr('Mot de passe')} type="password" value={brouillon.motdepasse} maxLength={63} autoComplete="new-password" onChange={e => setBrouillon({ ...brouillon, motdepasse: e.target.value })}
                    placeholder={etat && etat.protege ? tr('Laisser vide pour garder l’actuel') : ''} style={champ} />
                </label>
              )}
              <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('Le mot de passe est gardé dans Home Assistant. Ici, il n’est ni enregistré dans le navigateur ni écrit dans un journal.')}</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" style={boutonPlein} disabled={!brouillon.ssid.trim()}
                  onClick={() => ecrire({ ssid: brouillon.ssid, securite: brouillon.securite, ...(brouillon.motdepasse || brouillon.securite === 'nopass' ? { motdepasse: brouillon.motdepasse } : {}) })}>{tr('Enregistrer')}</button>
                <button type="button" style={bouton} onClick={() => { setEdition(false); setErreur(''); }}>{tr('Annuler')}</button>
                {etat && etat.regle && (
                  <button type="button" style={{ ...bouton, ...(arme ? { background: 'var(--o-bad)', color: '#fff' } : null) }}
                    onClick={() => { if (!arme) { setArme(true); return; } ecrire({ effacer: true }); }}>{arme ? tr('{action} ?', { action: tr('Effacer ce réseau') }) : tr('Effacer ce réseau')}</button>
                )}
              </div>
            </div>
          )}

          {erreur && <div role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}

          {admin && !edition && (
            <button type="button" style={{ ...bouton, alignSelf: 'flex-start' }}
              onClick={() => { setBrouillon({ ssid: (secret && secret.ssid) || (etat && etat.ssid) || '', securite: (secret && secret.securite) || (etat && etat.securite) || 'WPA', motdepasse: '' }); setEdition(true); }}>
              {etat && etat.regle ? tr('Modifier le réseau') : tr('Régler le réseau')}
            </button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
