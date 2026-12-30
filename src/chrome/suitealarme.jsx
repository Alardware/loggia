/* Le bandeau d'après « Annuler », quand le geste annulé a armé l'alarme (24/12, U2 ; ADR 0417) : « Annulé · l'alarme reste
 * armée » et « Désarmer ». La règle vit dans `alarmeannuler.js`. Chargé à la demande : il ne sert qu'à ce moment-là.
 *
 * Il lit les panneaux deux fois par seconde, le temps qu'il est là : l'alarme peut s'armer juste APRÈS « Annuler », et le
 * bandeau s'en va dès qu'elle est désarmée, d'ici ou d'ailleurs. Le code, quand le panneau en veut un, se tape à la place de
 * la phrase, dans la saisie de la carte de l'alarme. Même place, même pile que « Annuler » (bandeauannuler.jsx).
 *
 * Il dit aussi la serrure et la lecture que le geste a changées, et qu'« Annuler » ne remet pas (29/12, ADR 0441 ; `resteannuler.js`) :
 * « Annulé · la serrure reste verrouillée · la lecture ne reprend pas ». Sans bouton : on ne déverrouille pas d'un geste de rattrapage. Huit
 * secondes, puis la phrase s'en va ; il continue à lire, en silence, le temps qu'une alarme s'arme. */
import { Fragment, useEffect, useRef, useState } from 'react';
import { tr } from '../i18n.js';
import { getHass } from '../state.js';
import { SUIVI_MS, OFFRE_MS, PAS_MS, alarmesRestees, desarmer } from '../alarmeannuler.js';
import { restesDe } from '../resteannuler.js';
import { SaisieCodeAlarme } from '../cartescustom/cartes.jsx';
import { usePlaceDansLaPile } from './bandeauannuler.jsx';

/** Le temps laissé à l'alarme pour se désarmer après l'ordre ; ensuite « Désarmer » revient. */
const REPONSE_MS = 6000;
/** Le temps de lire ce qui ne revient pas, quand aucune alarme ne retient le bandeau. */
export const DIRE_MS = 8000;

const PHRASES = {
  verrouillee: (n) => (n > 1 ? tr('les serrures restent verrouillées') : tr('la serrure reste verrouillée')),
  deverrouillee: (n) => (n > 1 ? tr('les serrures restent déverrouillées') : tr('la serrure reste déverrouillée')),
  coupee: () => tr('la lecture ne reprend pas'),
  lancee: () => tr('la lecture continue'),
};
const phraseDe = (reste) => { const [sens, n] = reste.split(':'); return PHRASES[sens](Number(n)); };

export default function SuiteAlarme({ ids, avant = null, onDire, onFin }) {
  const [vue, setVue] = useState(() => { const h = getHass(); return alarmesRestees(ids, h && h.states); });
  const [restes, setRestes] = useState(() => { const h = getHass(); return restesDe(avant, h && h.states); });
  const depart = useRef(restes);
  const [code, setCode] = useState(null); // la saisie, ouverte dès qu'elle n'est plus null
  const [envoye, setEnvoye] = useState(false);
  const boite = useRef(null);
  const saisie = useRef(false);
  saisie.current = code != null;
  useEffect(() => {
    const debut = Date.now();
    let armee = 0;
    // Ce qui est dit, depuis quand, et la dernière lecture : un lecteur qui change de morceau s'arrête un instant, on attend de le lire deux fois.
    let dits = depart.current.join('|'), depuis = debut, lus = dits;
    const lire = () => {
      const h = getHass();
      const v = alarmesRestees(ids, h && h.states);
      if (v && !armee) armee = Date.now();
      setVue(a => (JSON.stringify(a) === JSON.stringify(v) ? a : v));
      if (!v && armee) { onDire(tr('Alarme désarmée')); onFin(); return; }
      const vus = restesDe(avant, h && h.states).join('|');
      if (vus === lus && vus !== dits) { dits = vus; depuis = Date.now(); setRestes(vus ? vus.split('|') : []); }
      lus = vus;
      const luEnEntier = !dits || Date.now() - depuis > DIRE_MS;
      if (!v && luEnEntier) setRestes(r => (r.length ? [] : r));
      if (!v && luEnEntier && Date.now() - debut > SUIVI_MS) { onFin(); return; }
      // Un code qu'on est en train de taper ne s'en va pas sous les doigts.
      if (armee && Date.now() - armee > OFFRE_MS && !saisie.current) onFin();
    };
    const t = setInterval(lire, PAS_MS);
    lire();
    return () => clearInterval(t);
  }, [ids, avant, onDire, onFin]);
  const parties = [
    ...(vue ? [{ mot: vue.enCours ? tr('l’alarme continue de s’armer') : tr('l’alarme reste armée'), alerte: true }] : []),
    ...restes.map(r => ({ mot: phraseDe(r), alerte: r.startsWith('deverrouillee') })),
  ];
  const texte = parties.map(p => p.mot).join(' · ');
  useEffect(() => { if (texte) onDire(tr('Annulé') + ' · ' + texte); }, [texte, onDire]);
  useEffect(() => {
    if (!envoye) return undefined;
    const t = setTimeout(() => setEnvoye(false), REPONSE_MS);
    return () => clearTimeout(t);
  }, [envoye]);
  usePlaceDansLaPile(boite, '--o-pile-annuler', !!texte, texte + (code != null ? '#' : ''));
  if (!texte) return null;
  const partir = (c) => { setCode(null); setEnvoye(true); desarmer(getHass(), vue.ids, c); };
  return (
    <div ref={boite} data-annonce="" className="o-annuler"
      style={{ position: 'fixed', left: '50%', bottom: 'calc(24px + max(var(--o-navh, 0px), var(--o-safe-bottom, 0px)))', marginBottom: 'var(--o-pile-version, 0px)', transform: 'translateX(-50%)', zIndex: 'var(--o-z-annuler, 9500)',
        display: 'flex', alignItems: 'center', gap: 14, boxSizing: 'border-box', width: 'max-content', maxWidth: 'calc(100vw - 32px)', padding: !vue ? '10px 18px' : code != null ? '6px 10px 6px 16px' : '6px 6px 6px 18px', borderRadius: 25,
        background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)', boxShadow: 'var(--o-shadow)', color: 'var(--o-text)', fontSize: 14, fontWeight: 700, lineHeight: 1.35 }}>
      {vue && code != null
        ? <SaisieCodeAlarme code={code} setCode={setCode} onValider={() => { if (code) partir(code); }} onAnnuler={() => setCode(null)} style={{ minHeight: 36, width: 260, maxWidth: '100%' }} />
        : (<>
          <span style={{ minWidth: 0 }}>{tr('Annulé')}{parties.map(p => <Fragment key={p.mot}> · <span style={p.alerte ? { color: 'var(--o-warn)' } : undefined}>{p.mot}</span></Fragment>)}</span>
          {vue && <button type="button" disabled={envoye} onClick={() => { if (vue.code) setCode(''); else partir(null); }}
            style={{ flex: 'none', minHeight: 36, padding: '0 16px', borderRadius: 999, border: 'none', cursor: envoye ? 'default' : 'pointer', opacity: envoye ? .6 : 1, fontFamily: 'inherit', fontSize: 14, fontWeight: 700, background: 'var(--o-accent-fond)', color: '#fff' }}>
            {tr('Désarmer')}
          </button>}
        </>)}
    </div>
  );
}
