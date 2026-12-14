/* ── La barre de confort d'une pièce (ADR 0039) ─────────────────────────────
 *
 * Elle remplace la barre de réglages rapides (luminosité, couleur, volets) :
 * les cartes de la pièce pilotent déjà tout cela, alors que rien ne disait d'un
 * regard si l'on est BIEN dans la pièce. Un tap ouvre la fiche de confort et son
 * historique, qui n'avaient plus que cette barre pour porte.
 *
 * Une PHRASE, plus un score (audit du 08/12, C21) : le mot de l'indice
 * (« Confortable »), puis les mesures en ligne — l'icône teintée par son
 * verdict, la valeur, le mot —, sans cadre autour de chacune. « 100 / 100 » et
 * son anneau faisaient tableau de jeu, et quatre pastilles encadrées dans la
 * barre, une boîte dans la boîte (règle 6). Le chiffre de l'indice reste dans la
 * fiche, qui l'explique.
 *
 * Tout ce qui se calcule vient de `confort.js` ; ici, seulement le dessin. La
 * mise en page vit dans index.css : au téléphone la rangée de mesures reste
 * sur UNE ligne, l'icône au-dessus.
 */
import { useId } from 'react';
import { Fi, nomCarte } from './ui.jsx';
import { tr } from './i18n.js';

export function BarreConfort({ confort, onOpen }) {
  const did = useId(); // avant le `return null` : l'ordre des crochets ne change pas d'un rendu à l'autre
  if (!confort) return null;
  const { verdict, mesures } = confort;
  return (
    /* DEUX mesures ou moins : les tuiles restent EN LIGNE, icone a cote du
     * texte, au lieu de se mettre en colonne au telephone. Avec quatre
     * pastilles sur 375 px la colonne s'impose ; avec deux, la place ne manque
     * pas et l'empilement fabriquait des tuiles hautes et vides (maquette 2a,
     * 01/10). Le compte decide, pas la largeur seule.
     *
     * Son NOM est ce qu'elle affiche (lot 13 de l'audit du 03/10) : « Confort,
     * Confortable » depuis que l'indice ne s'écrit plus (C21). « Historique du confort » n'est écrit nulle
     * part sur la barre et taisait l'indice même (WCAG 2.5.3) : il devient
     * l'infobulle, ce que le geste ouvre. Pas
     * `aria-description` : jsx-a11y ne le connaît pas sur un bouton. Aucune
     * commande dedans : elle reste un bouton, qui dit qu'il ouvre une fiche.
     *
     * Relecture du lot 13 : ce rôle rend aussi sa descendance
     * présentationnelle — chaque mesure, sa valeur et son verdict (« Humidité
     * 58 % Bon ») ne se lisaient nulle part. `aria-describedby` les lit en
     * description, au focus ; il passe avant `title`, qui reste l'infobulle de
     * la souris. */
    <div className={'o-confort' + (mesures.length <= 2 ? ' o-confort-peu' : '')} style={{ '--conf-n': mesures.length }}
      role="button" tabIndex={0} aria-label={nomCarte(tr('Confort'), verdict.t)} aria-describedby={did}
      aria-haspopup="dialog" title={tr('Historique du confort')}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      <div className="o-confort-indice">
        <Fi i="leaf" size={15} color={verdict.c} />
        <div className="o-confort-note"><span className="mot" style={{ color: verdict.c }}>{verdict.t}</span></div>
      </div>
      <span className="o-confort-sep" aria-hidden="true" />
      <div className="o-confort-mesures" id={did}>
        {mesures.map(m => (
          <div key={m.cle} className="o-confort-mesure">
            <span className="o-confort-ico" style={{ color: m.verdict.c }}><Fi i={m.icone} size={15} /></span>
            <div className="o-confort-txt">
              <div className="o-confort-nom o-vh">{m.nom}</div>
              <div className="o-confort-val">
                <span className="v">{m.valeur}</span>
                <span className="mot" style={{ color: m.verdict.c }}>{m.verdict.t}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
