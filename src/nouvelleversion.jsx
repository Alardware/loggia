/* « Une nouvelle version de Loggia est installée » (03/11).
 *
 * Une mise à jour (HACS, ou une installation à la main) remplace les fichiers,
 * mais un écran déjà ouvert garde l'ancienne version en mémoire jusqu'à ce
 * qu'on le recharge — une tablette murale, jamais. Le 03/11, une installation
 * pourtant faite ne se voyait pas : l'écran montrait encore l'ancienne.
 *
 * L'écran connaît le boot qu'il a chargé : `index.html` le nomme
 * (`<link rel="modulepreload" … boot-<empreinte>.js>`), et l'empreinte change
 * à chaque construction. Il relit `index.html` sur le serveur, sans cache, à
 * son retour au premier plan et tous les quarts d'heure : un autre boot, c'est
 * une autre version. Rien côté composant, rien qui sorte de la maison. Sans
 * boot nommé (le serveur de développement), il ne regarde pas. */
import { useState, useEffect, useRef } from 'react';
import { tr } from './i18n.js';
import { usePlaceDansLaPile } from './chrome/bandeauannuler.jsx';

/** Le nom du boot que nomme un `index.html` (ou une adresse), sinon null. */
export function bootDe(texte) {
  const m = /boot-[A-Za-z0-9_-]+\.js/.exec(String(texte || ''));
  return m ? m[0] : null;
}

/** Le boot que CET écran a chargé, lu dans sa page. */
export function bootCharge(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || !doc.querySelector) return null;
  const el = doc.querySelector('link[href*="boot-"], script[src*="boot-"]');
  return el ? bootDe(el.getAttribute('href') || el.getAttribute('src')) : null;
}

/** Le boot que le serveur sert maintenant : `index.html` relu sans cache. null si la lecture échoue. */
export async function bootServi(lire = (u, o) => fetch(u, o)) {
  try {
    const r = await lire('./index.html', { cache: 'no-store' });
    if (!r || !r.ok) return null;
    return bootDe(await r.text());
  } catch { return null; }
}

/** Une autre version est-elle installée ? Seulement quand les deux noms sont connus et diffèrent. */
export const autreVersion = (ici, la) => !!(ici && la && ici !== la);

const QUART_HEURE = 15 * 60000;

function useNouvelleVersion() {
  const [nouvelle, setNouvelle] = useState(false);
  useEffect(() => {
    const ici = bootCharge();
    if (!ici || typeof window === 'undefined') return undefined;
    let fini = false;
    const regarder = async () => {
      if (fini || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      const la = await bootServi();
      if (!fini && autreVersion(ici, la)) setNouvelle(true);
    };
    const auRetour = () => { if (document.visibilityState === 'visible') regarder(); };
    const iv = setInterval(regarder, QUART_HEURE);
    document.addEventListener('visibilitychange', auRetour);
    window.addEventListener('online', regarder);
    return () => { fini = true; clearInterval(iv); document.removeEventListener('visibilitychange', auRetour); window.removeEventListener('online', regarder); };
  }, []);
  return nouvelle;
}

const BOUTON = { border: 'none', borderRadius: 999, padding: '7px 14px', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' };

/** « Recharger » : le bouton de la pastille, repris tel quel par le bandeau d'une découverte interrompue (audit du 10/12, I4) —
 *  une tablette en kiosque ou l'application Home Assistant n'ont souvent aucun moyen visible de recharger la page. */
export function BoutonRecharger({ style = null }) {
  return <button type="button" onClick={() => window.location.reload()} style={{ ...BOUTON, background: 'var(--o-accent-fond)', color: '#fff', ...style }}>{tr('Recharger')}</button>;
}

/* « Nouvelle version » flotte 24 px plus haut que l'ancrage commun de la pile du bas (« Annuler », le refus) : elle passe
 * au-dessus de la pastille de la démo. Ceux de la pile s'en écartent d'autant (audit du 10/12, H7). */
const DECALAGE_PILE = 24;

/** La pastille, en bas au centre, au-dessus de la barre de navigation (et de la pastille de la démo). « Plus tard » la ferme jusqu'au prochain chargement.
 *  Centrée par `left`/`right` et `fit-content` : `left: 50%` limitait sa largeur à la moitié de l'écran, et elle passait sur deux lignes.
 *  Elle est le PIED de la pile du bas : « Annuler » et le refus d'une commande se posent au-dessus d'elle (audit du 10/12, H7). */
export function NouvelleVersion() {
  const nouvelle = useNouvelleVersion();
  const [plusTard, setPlusTard] = useState(false);
  const boite = useRef(null);
  const visible = nouvelle && !plusTard;
  usePlaceDansLaPile(boite, '--o-pile-version', visible, '', DECALAGE_PILE);
  if (!visible) return null;
  return (
    <div ref={boite} role="status" className="o-nouvelle-version"
      style={{ position: 'fixed', left: 16, right: 16, marginInline: 'auto', width: 'fit-content', bottom: 'calc(48px + var(--o-navh, 0px))', zIndex: 'var(--o-z-version, 9000)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center', boxSizing: 'border-box',
        padding: '8px 8px 8px 16px', borderRadius: 999, background: 'color-mix(in srgb, var(--o-accent) 16%, var(--o-bg))', border: '1px solid rgba(var(--o-accent-rgb),.45)', boxShadow: 'var(--o-shadow)', color: 'var(--o-text)' }}>
      <span style={{ fontSize: 12.5, fontWeight: 700 }}>{tr('Une nouvelle version de Loggia est installée.')}</span>
      <button type="button" onClick={() => setPlusTard(true)} style={{ ...BOUTON, background: 'transparent', color: 'var(--o-text2)' }}>{tr('Plus tard')}</button>
      <BoutonRecharger />
    </div>
  );
}
