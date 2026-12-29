/* ── La liste de courses, à part des rappels (lot 11 du 31/10, ADR 0315) ──────
 *
 * Une liste d'achats n'a pas de dates : rangée avec les rappels, tout tombait
 * dans « Plus tard », mêlé à ce qui attend son jour. Elle a donc sa carte, sous
 * celle des rappels : son nom (celui que Home Assistant lui donne), ce qui
 * reste à acheter, un champ pour ajouter un article et la pastille qui le
 * coche. Pas d'onglets de dates.
 *
 * QUELLE LISTE. Celle de la plateforme `shopping_list` — la liste de courses
 * de Home Assistant —, reconnue à sa plateforme (`estCourses`), jamais à son
 * nom. Une liste `todo` ordinaire reste un rappel, même sans dates.
 *
 * AUCUNE COMMANDE PAR ELLE-MÊME. Ajouter (`todo.add_item`) et cocher
 * (`todo.update_item`) ne partent que d'un geste, par les mêmes fonctions que
 * les rappels (`ajouterTache`, `marquerFait`). Le champ et la pastille
 * n'existent que si la liste l'accepte (`supported_features`).
 *
 * Chargé à la demande par la carte des rappels, et seulement s'il y a une
 * liste d'achats.
 */
import { useState, useEffect } from 'react';
import { tr, trN } from './i18n.js';
import { Fi, useLaisser } from './ui.jsx';
import { listesTodo, peutCreer, peutCocher, peutSupprimer } from './todos.js';
import { CARTE_RAIL } from './styles.js';
import { LigneRappel } from './rappelsrail.jsx';
import ArticleTodo, { rouvrirArticle, viderTermines } from './articletodo.jsx';

/** Les articles qui restent à acheter dans une liste, dans l'ordre que Home Assistant leur donne. */
export function articlesDe(taches, listeId) {
  return (taches || []).filter(t => t && !t.fait && t.titre && t.listeId === listeId)
    /* La catégorie d'une ligne est le nom de sa liste : déjà le titre de la carte. */
    .map(t => ({ ...t, categorie: '' }));
}

/** Les articles déjà achetés (terminés) d'une liste, pour les remettre à faire ou les vider (ADR 0401). */
export function achetesDe(taches, listeId) {
  return (taches || []).filter(t => t && t.fait && t.titre && t.listeId === listeId).map(t => ({ ...t, categorie: '' }));
}

/**
 * Une carte par liste d'achats (il n'y en a d'ordinaire qu'une), posée sous
 * celle des rappels avec l'écart du rail. `onFait` et `onAjouter` sont ceux
 * des rappels : l'Accueil y relit les listes après le geste.
 */
export default function CartesCourses({ hass = null, taches = null, onFait = null, onAjouter = null, onChange = null }) {
  const listes = listesTodo((hass && hass.states) || {});
  const apres = listes.some(l => !l.courses);
  return listes.filter(l => l.courses).map((l, i) => (
    <CarteCourses key={l.id} hass={hass} liste={l} taches={taches} onFait={onFait} onAjouter={onAjouter} onChange={onChange} ecart={apres || i > 0} />
  ));
}

export function CarteCourses({ hass = null, liste, taches = null, onFait = null, onAjouter = null, onChange = null, ecart = false }) {
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [ouvert, setOuvert] = useState(null);
  const quitter = useLaisser();
  /* Un article à la fois : passer de l'un à l'autre quitte le premier (27/12, ADR 0432). Sans sa clé, plus bas, le formulaire gardait
   * le nom du premier article, et l'enregistrait sur le second. */
  const ouvrir = (t) => (ouvert && ouvert.cle !== t.cle ? quitter(() => setOuvert(t)) : setOuvert(t));
  const [achetes, setAchetes] = useState(false);
  const [videArme, setVideArme] = useState(false);
  const etat = ((hass && hass.states) || {})[liste.id];
  const articles = articlesDe(taches, liste.id);
  const faits = achetesDe(taches, liste.id);
  const cochable = peutCocher(etat);
  const supprimable = peutSupprimer(etat);
  /* Vider se confirme, puis se désarme seul au bout de 4 s : les articles effacés ne reviennent pas. */
  useEffect(() => { if (!videArme) return undefined; const id = setTimeout(() => setVideArme(false), 4000); return () => clearTimeout(id); }, [videArme]);
  const apres = (ok) => { if (ok === false) setErreur(tr('Home Assistant a refusé.')); else if (onChange) onChange(); };
  const vider = () => {
    if (!videArme) { setVideArme(true); return; }
    setVideArme(false); setErreur('');
    viderTermines(hass, liste.id).then(apres);
  };

  const valider = (e) => {
    e.preventDefault();
    const titre = texte.trim();
    if (!titre || envoi) return;
    setEnvoi(true);
    setErreur('');
    /* Sans date : une liste d'achats n'en a pas. */
    Promise.resolve(onAjouter(liste.id, titre)).then((ok) => {
      setEnvoi(false);
      if (ok === false) { setErreur(tr('Home Assistant a refusé.')); return; }
      setTexte('');
    });
  };

  return (
    <div style={{ ...CARTE_RAIL, padding: 16, display: 'flex', flexDirection: 'column', gap: 12, marginTop: ecart ? 12 : 0 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{liste.nom}</div>
        <div style={{ fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 14, fontWeight: 500, color: 'var(--o-text2)', marginTop: 2 }}>
          {articles.length ? trN(articles.length, '1 article à acheter', '{n} articles à acheter') : tr('Rien à acheter')}
        </div>
      </div>

      {/* Le champ n'existe que s'il y a OÙ écrire : une liste en lecture seule
        * renverrait le geste refusé, sans un mot. */}
      {onAjouter && peutCreer(etat) && (
        <form onSubmit={valider} style={{ display: 'flex', gap: 8 }}>
          <input value={texte} onChange={e => setTexte(e.target.value)} aria-label={tr('Ajouter un article')} placeholder={tr('Ajouter un article')}
            style={{ flex: 1, minWidth: 0, minHeight: 44, boxSizing: 'border-box', padding: '10px 12px', borderRadius: 12, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s2)', color: 'var(--o-text)', font: 'inherit', fontSize: 13 }} />
          {/* Le « + » blanc sur `--o-accent-fond` (audit du 12/11, lot 4, E25) : sur l'accent clair, il ne tenait pas 2,5 pour 1. */}
          <button type="submit" disabled={envoi || !texte.trim()} aria-label={tr('Ajouter')}
            style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 12, border: 'none', background: 'var(--o-accent-fond)', color: '#fff', cursor: envoi ? 'default' : 'pointer', opacity: envoi || !texte.trim() ? .6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Fi i="plus" size={13} />
          </button>
        </form>
      )}

      {erreur && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-bad)' }}>{erreur}</div>}

      {ouvert && <ArticleTodo key={ouvert.cle} hass={hass} t={ouvert} onClose={() => setOuvert(null)} onChange={onChange} />}

      {articles.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {articles.map(t => <LigneRappel key={t.cle} t={t} onFait={onFait} cochable={cochable} onOuvrir={onChange && (cochable || supprimable) ? ouvrir : null} />)}
        </div>
      )}

      {/* Les articles achetés, repliés : on les remet à faire d'un appui sur leur pastille, ou on les vide d'un coup. */}
      {faits.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" onClick={() => setAchetes(v => !v)} aria-expanded={achetes}
              style={{ flex: 1, minHeight: 36, display: 'flex', alignItems: 'center', gap: 6, padding: 0, border: 'none', background: 'none', color: 'var(--o-text2)', font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>
              <Fi i={achetes ? 'angle-down' : 'angle-right'} size={11} />{tr('Achetés')} · {faits.length}
            </button>
            {supprimable && (achetes || videArme) && (
              <button type="button" onClick={vider}
                style={{ minHeight: 36, padding: '0 12px', borderRadius: 10, border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 12, fontWeight: 700,
                  background: videArme ? 'var(--o-bad)' : 'rgba(var(--o-bad-rgb),.12)', color: videArme ? '#fff' : 'var(--o-bad)' }}>
                {videArme ? tr('{action} ?', { action: tr('Vider les achetés') }) : tr('Vider les achetés')}
              </button>
            )}
          </div>
          {achetes && faits.map(t => (
            <div key={t.cle} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '10px 12px', borderRadius: 12, background: 'var(--o-s2)', opacity: .72 }}>
              {cochable
                ? (
                  <button type="button" onClick={() => rouvrirArticle(hass, t).then(apres)} aria-label={tr('Remettre à faire : {t}', { t: t.titre })}
                    style={{ width: 24, height: 24, margin: -3, padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', boxSizing: 'border-box', border: '2px solid rgb(' + t.rgb + ')', background: 'rgb(' + t.rgb + ')', display: 'block' }} />
                  </button>
                )
                : <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box', border: '2px solid rgb(' + t.rgb + ')', background: 'rgb(' + t.rgb + ')', display: 'block' }} />}
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, textDecoration: 'line-through', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.titre}</span>
              {t.description && t.description.length <= 14 && <span style={{ fontSize: 11.5, fontWeight: 700, flexShrink: 0 }}>{t.description}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
