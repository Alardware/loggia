// Le haut informe, le milieu controle (16/09, ADR 0030, etape 3 de la
// refonte) : le hero plus bas, les tuiles de la banniere cliquables, une
// seule rangee de scenarios avec « Tous les scenarios ».

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE, DASHBOARD } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282) ; DASHBOARD : l'Accueil en entier, ses hooks compris (ADR 0283)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = MONOLITHE;
const css = readFileSync(join(RACINE, 'src', 'index.css'), 'utf8');
const en = readFileSync(join(RACINE, 'src', 'langues', 'en.js'), 'utf8');
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('le hero est plus bas : marges et corps resserres, le fond meteo, les avatars et les faits gardes', () => {
  const conteneur = "borderRadius: 'var(--o-radius,18px)', padding: '0 8px 14px' }}>" + NL;
  assert.ok(src.includes(conteneur), 'le conteneur');
  // Son decor SVG, quand le ciel n'est pas la (17/10 : le ciel reste, immobile, sous mouvement reduit).
  const apres = src.slice(src.indexOf(conteneur), src.indexOf(conteneur) + 600);
  assert.ok(apres.includes('{REDUCE_MOTION && !wxFx && <WeatherFx weather={wx} />}'), 'le conteneur, et son fond meteo');
  assert.ok(src.includes('<div className="o-banner-row" style={{ position: \'relative\', display: \'flex\', flexDirection: \'column\', gap: 0, minWidth: 0 }}>'), 'sans air entre les lignes');
  assert.ok(src.includes("fontStyle: 'italic', fontSize: 28, fontWeight: 500, lineHeight: 1, minWidth: 0"), 'le nom a 28 px');
  assert.ok(src.includes("style={{ position: 'relative', width: 34, height: 34, flexShrink: 0, display: 'inline-block' }}>"), 'les avatars a 34, toujours sur la ligne du nom');
  assert.ok(src.includes("color: 'var(--o-text2)', marginTop: 4 }}>{attentionLigne && <span style={{ width: 7, height: 7"), 'les faits colles au nom');
  assert.ok(src.includes('<div className="o-banner-metrics" style={{ position: \'relative\', display: \'flex\', gap: 10, marginTop: 10, overflowX: \'auto\', paddingBottom: 2 }}>'), 'la rangee de tuiles rapprochee');
  assert.ok(css.includes('.o-greet-name { font-size: 25px !important; }') && css.includes('.o-banner-row { gap: 8px !important; }'), 'le telephone garde son nom a 25 px, avec moins d’air');
});

test('les tuiles de la banniere sont des boutons qui menent la ou l’on agit', () => {
  const d = DASHBOARD;
  const c = d.slice(d.indexOf('const clics = {'), d.indexOf('const cases = [];'));
  assert.ok(c.includes("ex: () => onNav && onNav('energie'),") && c.includes("ouv: () => onNav && onNav('securite'),") && c.includes("lum: () => onNav && onNav('lumieres'),") && c.includes("med: () => onNav && onNav('medias'),") && c.includes('app: voirMoment,'), 'energie, securite, lumieres, medias, en ce moment');
  assert.ok(c.includes("air: () => { if (pieceCo2Max && onOpenRoom) onOpenRoom(pieceCo2Max); else if (onNav) onNav('objets'); },"), 'l’air ouvre la piece la plus chargee');
  assert.ok(d.includes("return rs.reduce((m, r) => (r.co2 > m.co2 ? r : m), rs[0]).name;"), 'la piece au CO2 le plus haut, d’apres les donnees');
  for (const k of ['ex', 'air', 'ouv', 'lum', 'med', 'app']) {
    // ASSERTION MODIFIÉE (audit du 08/12, A6) : un seul dessin pour toutes les tuiles, porté par `tuile()`.
    assert.ok(d.includes('<button type="button" key="' + k + '" className="o-tuile-hero" onClick={clics.' + k + '} aria-label={libelles.' + k + '} style={tuile('), 'la tuile ' + k + ' est un bouton');
  }
  assert.ok(!d.includes("<div key=\"ex\" style={{ flexShrink: 0"), 'plus de case inerte');
  assert.ok(d.includes("const tuile = (extra) => ({ flexShrink: 0, background: 'none', border: 'none', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer', borderRadius: 10, padding: '4px 14px 4px 0', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 8, ...extra });"), 'meme dessin pour toutes');
  assert.ok(css.includes('.o-tuile-hero:hover, .o-tuile-hero:focus-visible { background: var(--o-s1) !important; }'), 'le survol le dit');
});

test('« appareils actifs » mene a En ce moment : le rail sur PC, la seconde page sur telephone', () => {
  const d = DASHBOARD;
  // ASSERTION MODIFIÉE (24/12, audit des utilisateurs, U12 ; ADR 0418) : le même geste mène aussi à « À surveiller » (`voirSection`).
  assert.ok(d.includes("const el = document.querySelector('[data-sec=\"' + sec + '\"]');") && d.includes("const voirMoment = () => voirSection('moment');") && d.includes("el.scrollIntoView({ behavior: REDUCE_MOTION ? 'auto' : 'smooth', block: 'start' })"), 'sur PC, le panneau du rail');
  assert.ok(d.includes('setPageDemandee(1);') && d.includes('const [pageDemandee, setPageDemandee] = useState(null);'), 'sur telephone, la seconde page');
  const o = bloc('function OngletsAccueil(', NL + '}');
  assert.ok(o.includes('demande = null, onDemande = null })') && o.includes("useEffect(() => { if (demande != null) { va(demande); if (onDemande) onDemande(); } }, [demande, va, onDemande]);"), 'les pages obeissent puis rendent la main');
  assert.ok(d.includes('demande={pageDemandee} onDemande={() => setPageDemandee(null)} />;'), 'la demande voyage jusqu’aux pages');
});

test('les scenarios : UNE rangee qui defile, tous dedans ; le chemin vers la vue est un lien de l’en-tete', () => {
  // Retour du 17/09 : la tuile « Tous les scenarios », en bout de rangee,
  // ressemblait a un scenario sans en etre un.
  const s = bloc('function ScenariosAccueil(', NL + '}');
  assert.ok(!s.includes('liste.slice(') && !s.includes('useWide('), 'plus de coupe a cinq : tous les scenarios de l’Accueil sont dans la rangee');
  // ASSERTION MODIFIÉE (05/11, étape 5) : hors édition, la rangée se range par un appui long (`{...ranger}`), chaque carte porte sa clé (`dataId`).
  // ASSERTION MODIFIÉE (11/11, ADR 0343) : des pastilles, plus des cartes compactes.
  // ASSERTION MODIFIÉE (14/12, ADR 0408) : la pastille reçoit aussi `onArreter` (arrêter le script en cours).
  assert.ok(s.includes(`<div ref={rangee} {...ranger} className="grid-qscenes" inert={edit ? '' : undefined}>`) && s.includes("{liste.map(s => <PastilleScenario key={s.id} s={s} enCours={sc.enCours === s.id} onLancer={sc.lancer} onArreter={sc.arreter} dataId={s.id} />)}"), 'la rangee ne contient QUE des scenarios');
  const rangee = s.slice(s.indexOf(`<div ref={rangee} {...ranger} className="grid-qscenes" inert={edit ? '' : undefined}>`));
  assert.ok(!rangee.includes("onNav('scenes')") && !rangee.includes('dashed'), 'plus de fausse carte dans la rangee');
  assert.ok(s.includes("? <button type=\"button\" onClick={() => onNav('scenes')} aria-label={tr('Tous les scénarios')}") && s.includes("{nScenarios ? compte : tr('Tous les scénarios')}<Fi i=\"angle-right\" size={10} color=\"var(--o-text3)\" />"), 'le lien de l’en-tete : « 9 scenarios → », ou « Tous les scenarios » quand aucun n’est sur l’Accueil');
  // Par `trN` (relecture du 03/10) : la règle française `n > 1` tranchait
  // aussi pour le polonais et l'anglais.
  assert.ok(s.includes("const compte = trN(nScenarios, '{n} scénario', '{n} scénarios');"), 'un scenario ne s’ecrit pas au pluriel');
  assert.ok(s.includes('{(bords.avant || bords.apres) && (<>') && s.includes('disabled={!bords.avant}') && s.includes('disabled={!bords.apres}'), 'les fleches n’existent que si la rangee deborde, actives du cote ou il reste quelque chose');
  assert.ok(s.includes('bordsDefilement(el.scrollLeft, el.scrollWidth, el.clientWidth)') && s.includes("el.addEventListener('scroll', mesurer, { passive: true });") && s.includes('new ResizeObserver(mesurer)'), 'la mesure suit le defilement et la largeur');
  assert.ok(s.includes("behavior: REDUCE_MOTION ? 'auto' : 'smooth'") && s.includes("if (Math.abs(el.scrollLeft - depart) < 2) el.scrollBy({ left: pas, behavior: 'auto' });"), 'un moteur qui n’anime pas ne laisse pas la rangee sur place');
  const large = css.slice(css.indexOf("/* ── Les scenarios de l'Accueil : UNE rangee qui defile"));
  // ASSERTION MODIFIÉE (11/11, ADR 0343) : des pastilles à leur largeur, plus six cartes d'au moins 116 px.
  assert.ok(large.includes('@media (min-width: 821px) {') && large.includes('display: flex; gap: 8px;') && large.includes('.grid-qscenes > button { flex: 0 0 auto; scroll-snap-align: start; }'), 'des pastilles a leur largeur sur PC : un nom ne se tronque pas');
  assert.ok(large.includes('padding: 6px 6px 26px; margin: -6px -6px -26px;'), 'les ombres vivent, la mise en page ne bouge pas');
  assert.ok(large.includes('@media (pointer: coarse) { .o-qscenes-fleche { display: none !important; } }'), 'au doigt on glisse : pas de fleches');
  // ASSERTION MODIFIÉE (11/11, ADR 0343) : au téléphone aussi, chaque pastille à sa largeur.
  assert.ok(css.includes('.grid-qscenes > button { flex: 0 0 auto; scroll-snap-align: start; }'), 'le telephone : chaque pastille a sa largeur');
});
