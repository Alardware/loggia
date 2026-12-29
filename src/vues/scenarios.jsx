/* La vue Scénarios et la fiche d’un scénario.
 * Sorti d’App.jsx tel quel (lot 5 de l’audit du 28/10, ADR 0283) : seuls les imports sont neufs. */
import { useState, Suspense } from 'react';
import { SqueletteGrille } from '../squelettes.jsx';
import { useRangerLibre } from '../glisser.js';
import { lazyRecharge } from '../recharge.js';
import { Fi } from '../ui.jsx';
import { libelleDernier, nomScenario } from '../scenarios.js';
import { tr, trN, locale } from '../i18n.js';
import { RmBascule } from '../cartes/briques.jsx';
import { FicheRangee } from '../appareils/fiches.jsx';
import { useScenarios, CarteScenario } from '../app/scenarios.jsx';
import { FeuilleDepart } from '../app/depart.jsx';
import { Header } from '../chrome/entete.jsx';
import { compteOrdinaire } from '../state.js';
import { boutonEdition, BOUTON_PETIT, BandeauEdition, ChoixIcone } from '../edition/briques.jsx';

/* Les ambiances Hue (11/10, tâche 6 bis du chantier Chauffage) : la
 * bibliothèque et la section qui s'en sert, sous les scénarios. L'Accueil
 * n'en montre rien : elles se chargent à la première ouverture des
 * Scénarios — entières (règle « Garder la bibliothèque Hue »). */
const ScenesContent = lazyRecharge(() => import('../scenes.jsx'));

/* Les deux boutons à droite du titre. */
const BOUTON_TITRE = { display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 14px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, background: 'var(--o-s1)', border: 'var(--o-bw,1px) solid var(--o-bd2)', color: 'var(--o-text1)' };

/* La vue Scénarios (ADR 0027) : les scénarios de Loggia et les siens en
 * cartes standard, « Ajouter » à droite du titre, la fiche pour tout
 * régler — ordre compris, par les flèches de chaque carte ; puis, dessous,
 * les ambiances lumineuses de la bibliothèque Hue, l'ancienne vue Scènes.
 *
 * EN ÉDITION, RIEN NE SE LANCE (27/12, U24, ADR 0430) : toucher une carte ouvre sa fiche, et les ambiances dorment. Une carte
 * qu'on voulait modifier partait pour de vrai. */
function ScenariosView({ hass, edit = false }) {
  const sc = useScenarios(hass);
  // En édition, les scénarios masqués se montrent, estompés : c'est là qu'on les remontre.
  const liste = edit ? sc.tous.filter(s => s && s.id) : sc.liste;
  const [fiche, setFiche] = useState(null); // un scénario, 'nouveau', ou 'maison' (étape 8)
  const deplacer = (id, delta) => {
    const ids = liste.map(s => s.id); const i = ids.indexOf(id); const j = i + delta;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    // Sur ce type d'écran seulement : l'ordinateur au composant, les autres chez eux.
    // Sans `catch` (audit du 03/10) : il avalait le refus d'un compte
    // ordinaire, et la carte revenait à sa place sans un mot. Le refus
    // remonte à l'écoute globale, comme celui d'un scénario lancé.
    sc.ordonner(ids);
  };
  /* Hors édition, un appui long range les scénarios (05/11, étape 5) ; en édition, la carte se glisse comme partout ailleurs (27/12,
   * ADR 0430) : le bandeau le disait, et seuls les petits chevrons marchaient. Le même ordre que les flèches. */
  const ranger = useRangerLibre({ edition: edit, onRanger: (cle, cible) => deplacer(cle, liste.findIndex(s => s.id === cible) - liste.findIndex(s => s.id === cle)) });
  const pieces = (sc.etat && sc.etat.pieces) || [];
  const liens = (sc.etat && sc.etat.liens) || [];
  /* « Enregistrer la maison » (06/11, étape 8) : hors édition, à droite du titre — on règle, on touche, on nomme. Un
   * composant qui ne sait pas encore retenir l'état (pas `instantane`, Home Assistant pas redémarré) ne le montre pas ;
   * un compte ordinaire non plus : composer un scénario reste aux administrateurs. */
  const peutCapturer = !!(sc.etat && sc.etat.instantane) && !compteOrdinaire(hass);
  /* Composer ou modifier un scénario : un administrateur seulement, le serveur refuse les autres (`loggia/scenarios/config`). Un compte
   * ordinaire remplissait toute la fiche pour l'apprendre à la fin (27/12, U28) : il ne voit plus ni « Ajouter » ni le crayon. Ranger
   * reste ouvert à tous (ADR 0125). */
  const peutComposer = !compteOrdinaire(hass);
  const dernier = liste.reduce((m, s) => (s.dernier && (!m || s.dernier > m)) ? s.dernier : m, null);
  const outil = (actif) => ({ ...boutonEdition(false), ...BOUTON_PETIT, width: 28, height: 28, opacity: actif ? 1 : .35 });
  return (
    <main className="loggia-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <Header />
      <div className="loggia-content" style={{ padding: '26px 28px 56px', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {edit && <BandeauEdition onAjouter={peutComposer ? () => setFiche('nouveau') : null} ajouterLabel={tr('Ajouter un scénario')}
          texte={peutComposer ? tr('Mode édition : avancez, reculez ou modifiez un scénario, ou ajoutez-en un.') : tr('Mode édition : avancez ou reculez un scénario.')} />}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 36, fontWeight: 500 }}>{tr('Scénarios')}</h1>
            <div style={{ fontSize: 13, color: 'var(--o-text2)', fontWeight: 500, marginTop: 5 }}>{sc.err && !liste.length ? sc.err
              /* Rien encore lancé (audit du 12/11) : le compte seul — « 9 scénarios · dernier lancement — » ne disait rien de plus. */
              : libelleDernier(dernier, Date.now(), locale()) === '—' ? trN(liste.length, '{n} scénario', '{n} scénarios')
                : trN(liste.length, '{n} scénario · dernier lancement {x}', '{n} scénarios · dernier lancement {x}', { x: libelleDernier(dernier, Date.now(), locale()).toLowerCase() }) /* accordé : « 1 scénarios » au singulier (audit du 12/11) */}</div>
          </div>
          {/* « Ajouter » se voit sans passer par le mode édition (27/12, U27) : la page ne montrait qu'« Enregistrer la maison », qui fait
            * autre chose. En édition, le bandeau et la case de fin de grille le portent déjà. */}
          {peutComposer && (!edit || peutCapturer) && (
            <div style={{ marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
              {!edit && (
                <button type="button" onClick={() => setFiche('nouveau')} aria-label={tr('Ajouter un scénario')} title={tr('Ajouter un scénario')} className="o-doigt" style={{ ...BOUTON_TITRE, background: 'var(--o-accent-fond)', border: 'var(--o-bw,1px) solid transparent', color: '#fff' }}>
                  <Fi i="plus" size={13} />{tr('Ajouter')}
                </button>
              )}
              {peutCapturer && (
                <button type="button" onClick={() => setFiche('maison')} className="o-doigt" style={BOUTON_TITRE}>
                  <Fi i="camera" size={13} />{tr('Enregistrer la maison')}
                </button>
              )}
            </div>
          )}
        </div>
        <div {...ranger} className="grid-scenarios" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(205px,1fr))', gap: 12 }}>
          {liste.map((s, i) => (
            <div key={s.id} style={{ position: 'relative', minWidth: 0 }}>
              {/* Le pointillé d'édition passe par la classe `o-pointille` : en
                * style en ligne, il cachait le focus du bouton au clavier
                * (audit du 03/10). */}
              {/* La clé sur la CARTE, un bouton : son appui long la range, son clic la lance (05/11, étape 5). */}
              <CarteScenario s={s} noms={sc.noms} enCours={sc.enCours === s.id} onLancer={sc.lancer} onArreter={sc.arreter} dataId={s.id} edition={edit} onModifier={peutComposer ? setFiche : null} onDeplacer={edit ? (pas) => deplacer(s.id, pas) : null} sansDernier={edit} className={edit ? 'o-pointille' : undefined} style={edit ? { '--o-pointille': '.45', opacity: s.masque ? .45 : 1 } : null} />
              {/* Les outils prennent la place du repere « dernier lancement » : en bas,
                * ils mordaient sur les puces des cartes etroites (vu en demo, 16/09). */}
              {edit && (
                <div style={{ position: 'absolute', right: 12, top: 12, display: 'flex', gap: 4 }}>
                  <button onClick={() => deplacer(s.id, -1)} disabled={i === 0} title={tr('Avancer')} aria-label={tr('Avancer') + ' ' + nomScenario(s)} style={outil(i > 0)}><Fi i="angle-small-left" size={12} /></button>
                  <button onClick={() => deplacer(s.id, 1)} disabled={i === liste.length - 1} title={tr('Reculer')} aria-label={tr('Reculer') + ' ' + nomScenario(s)} style={outil(i < liste.length - 1)}><Fi i="angle-small-right" size={12} /></button>
                  {peutComposer && <button onClick={() => setFiche(s)} title={tr('Modifier')} aria-label={tr('Modifier') + ' ' + nomScenario(s)} style={outil(true)}><Fi i="pencil" size={12} /></button>}
                </div>
              )}
            </div>
          ))}
          {edit && peutComposer && (
            <button onClick={() => setFiche('nouveau')} style={{ height: 184, borderRadius: 'var(--o-radius,18px)', border: '1px dashed var(--o-bd1)', background: 'transparent', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--o-text3)', fontSize: 13, fontWeight: 700 }}>
              <span aria-hidden="true" style={{ width: 38, height: 38, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--o-s1)' }}><Fi i="plus" size={18} /></span>
              {tr('Ajouter un scénario')}
            </button>
          )}
        </div>
        {/* Aucun scénario à montrer, une fois l'état du composant arrivé : la
          * vue le DIT au lieu de laisser la grille blanche (audit du 12/11,
          * lot 4, I1). Une erreur s'écrit déjà sous le titre ; en édition,
          * « Ajouter un scénario » tient la place. */}
        {!edit && sc.etat && !sc.err && !liste.length && (
          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--o-text3)' }}>{tr('Aucun scénario')}</div>
        )}
        {/* La bibliothèque Hue arrive à la première ouverture (scenes.jsx,
          * 11/10) : le repli tient sa place, pour que rien ne saute — 534 px,
          * la section mesurée dans la démo à 1440 px de large, là où elle
          * s'affiche dès l'ouverture. Plus étroite, elle est plus haute (766 à
          * 768 px, 1 149 à 375) mais elle ferme la vue : rien au-dessus ne
          * bouge, seule la page s'allonge. */}
        {/* En édition, elles dorment : une ambiance touchée s'appliquait aux lampes (27/12, U24). `inert` retire aussi le clavier. */}
        <div inert={edit ? '' : undefined} style={edit ? { opacity: .5, pointerEvents: 'none' } : undefined}>
          <Suspense fallback={<div style={{ marginTop: 8, minHeight: 534 }}><SqueletteGrille hauteur={150} style={{ gap: 16 }} /></div>}>
            <ScenesContent hass={hass} />
          </Suspense>
        </div>
      </div>
      {fiche && <Suspense fallback={null}><FicheScenario key={typeof fiche === 'string' ? fiche : fiche.id} scenario={typeof fiche === 'string' ? null : fiche} natureInitiale={fiche === 'maison' ? 'maison' : null} capturer={peutCapturer ? sc.capturer : null} pieces={pieces} liens={liens} lampes={(sc.etat && sc.etat.lampes) || null} onEnregistrer={sc.enregistrer} onClose={() => setFiche(null)} briques={BRIQUES_SCENARIO} /></Suspense>}
      <FeuilleDepart hass={hass} sc={sc} />
    </main>
  );
}

/* La fiche d'un scénario est chargée à la demande (`fichescenario.jsx`, contre-relecture du lot 3 des capteurs) : elle s'ouvre pour
 * composer un scénario, rien au démarrage. Elle n'importe jamais App.jsx : la vue lui passe les briques des fiches d'ici. */
const FicheScenario = lazyRecharge(() => import('../fichescenario.jsx'));
const BRIQUES_SCENARIO = { ChoixIcone, FicheRangee, RmBascule, boutonEdition, BOUTON_PETIT };

export { ScenariosView };
