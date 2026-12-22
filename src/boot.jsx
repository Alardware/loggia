import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { migrerAnciennesCles } from './state.js';
/* L'ecran de secours parle la langue de l'ecran (23/09) : c'est celui qu'on
 * lit quand plus rien ne marche, et il etait le seul a rester en francais.
 * `i18n.js` ne depend ni d'App ni du rendu — il repond meme ici. */
import { tr } from './i18n.js';
import { alerter, HoteAlertes } from './ui.jsx';
import { ecouterPrechargement } from './recharge.js';
import { lever } from './premierecran.js';
import { ecouterHorsEcran } from './horsecran.js';
import { appliquerTailleTexte, lireTailleTexte } from './tailletexte.js';

// Avant toute lecture, donc avant le rendu : sans cela, une installation qui
// vient d'Orion demarre sur des reglages vides et les reecrit aussitot.
migrerAnciennesCles();

// La taille du texte de cet écran (07/11, étape 10) : posée avant le premier rendu, l'écran ne saute pas.
appliquerTailleTexte(lireTailleTexte());

/* Un import à la demande que Vite n'a pas pu charger — un fichier qu'une
 * mise à jour HACS a retiré pendant que la page restait ouverte — recharge la
 * page une fois au lieu de lever (audit du 03/10, voir `recharge.js`). Les
 * modules de l'écran passent par `lazyRecharge` ; cet écouteur couvre le
 * reste : un catalogue de langue demandé en cours de route, la voix, le
 * préchargement de l'orbe. Le catalogue de l'amorce part avant lui, depuis
 * `main.jsx`, et retombe déjà sur le français. Posé avant le premier rendu,
 * d'où part le premier module à la demande. */
ecouterPrechargement(window);

/* Le liseré « ne répond plus » et le point LIVE se mettent en pause hors de
 * l'écran (lot 14 de l'audit du 03/10, voir `horsecran.js`) : un seul
 * observateur pour toute la page, posé avant le premier rendu pour entendre
 * le premier `animationstart`. */
ecouterHorsEcran(document);

/**
 * Filet de securite au rendu.
 *
 * Une erreur pendant le rendu demonte tout l'arbre React : la page reste noire,
 * sans un mot. Le message se trouve dans la console — encore faut-il l'ouvrir,
 * et savoir que le dashboard tourne dans une iframe.
 *
 * Ici, l'erreur s'affiche. C'est moins beau qu'un dashboard, mais infiniment
 * plus utile qu'un ecran noir.
 *
 * C'est le DERNIER filet depuis l'audit du 03/10 : chaque vue et chaque feuille
 * ont leur barriere (`Barriere`, ui.jsx), et une carte qui casse ne prend plus
 * que sa vue. N'arrive plus ici que ce qui casse au-dessus d'elles — l'App, la
 * barre laterale, l'en-tete que la carte de panne d'une vue remontre.
 */
class LoggiaErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { err: null };
  }

  static getDerivedStateFromError(err) {
    return { err };
  }

  componentDidCatch(err, info) {
    console.error('Loggia : erreur de rendu', err, info);
    // L'écran de secours ne reste pas sous le squelette de la page (premierecran.js) : on doit le voir pour s'en servir.
    lever();
  }

  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    const box = {
      minHeight: '100vh', padding: '40px 24px', boxSizing: 'border-box',
      background: '#0b1017', color: '#e6ecf5',
      font: '400 14px/1.6 ui-sans-serif, system-ui, sans-serif',
    };
    const pre = {
      whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12,
      background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.12)',
      borderRadius: 10, padding: '12px 14px', margin: '14px 0 18px', maxHeight: 260, overflow: 'auto',
    };
    return (
      <div style={box}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <div style={{ fontSize: 19, fontWeight: 700, marginBottom: 6 }}>{tr('Loggia n’a pas pu s’afficher')}</div>
          <div style={{ color: '#93a3ba' }}>
            {tr('Le détail ci-dessous dit où ça a cassé. Copiez-le dans un ticket GitHub : c’est ce qui m’aide à corriger.')}
          </div>
          <pre style={pre}>{String((err && err.stack) || (err && err.message) || err)}</pre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              onClick={() => window.location.reload()}
              style={{ padding: '10px 18px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700, background: '#4f8cff', color: '#06121f' }}
            >
              {tr('Recharger')}
            </button>
            {/* Filet n° 1 : recharger en ignorant les vues custom, seule partie du
                dashboard dont le contenu est arbitraire. Le drapeau ne vaut que
                pour UN chargement et ne touche pas à la configuration. */}
            <button
              onClick={() => { try { sessionStorage.setItem('loggia_safe_nocv', '1'); } catch {} window.location.reload(); }}
              style={{ padding: '10px 18px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.16)', color: '#e6ecf5' }}
            >
              {tr('Repartir sans les vues custom')}
            </button>
            {/* Filet n° 1 bis : recharger avec le thème et le look d'usine — un
                preset ou un accent corrompu casse le rendu aussi sûrement
                qu'une vue. Même règle : UN chargement, configuration intacte. */}
            <button
              onClick={() => { try { sessionStorage.setItem('loggia_safe_nolook', '1'); } catch {} window.location.reload(); }}
              style={{ padding: '10px 18px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'rgba(255,255,255,.07)', border: '1px solid rgba(255,255,255,.16)', color: '#e6ecf5' }}
            >
              {tr('Repartir sans le thème')}
            </button>
            {/* Filet n° 2 : tout effacer. La feuille d'alerte le demande : son
                hôte vit hors de cette barrière (voir le rendu, plus bas). Si
                elle ne peut pas s'afficher non plus, la confirmation native
                d'avant reprend la main (`repli`). */}
            <button
              onClick={() => {
                const question = tr('Effacer tous les réglages Loggia de ce navigateur (vues, utilisateurs, thème, entités) et repartir des réglages d’usine ?');
                const effacer = () => {
                  try {
                    const ls = window.localStorage;
                    for (let i = ls.length - 1; i >= 0; i--) {
                      const k = ls.key(i);
                      if (k && (k.indexOf('loggia') === 0 || k.indexOf('orion') === 0)) ls.removeItem(k);
                    }
                  } catch {}
                  window.location.reload();
                };
                alerter({ titre: tr("Réglages d'usine"), texte: question, action: { libelle: tr('Effacer'), faire: effacer },
                  repli: () => { if (window.confirm(question)) effacer(); } });
              }}
              style={{ padding: '10px 18px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, background: 'rgba(240,100,90,.12)', border: '1px solid rgba(240,100,90,.35)', color: '#f0938c' }}
            >
              {tr("Réglages d'usine")}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/* L'hôte des feuilles d'alerte, à côté de l'App et hors de sa barrière : il
 * sert encore quand l'écran de secours remplace tout (voir `alerter`, ui.jsx). */
createRoot(document.getElementById('root')).render(
  <><LoggiaErrorBoundary><App /></LoggiaErrorBoundary><HoteAlertes /></>
);
