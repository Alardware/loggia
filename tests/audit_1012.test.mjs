/* TEST AJOUTÉ (11/12) — audit du 10/12 : les points validés le 11/12.
 *
 * Un bloc `describe` par lot : V (interface), puis les autres lots ajoutent le leur
 * à la fin du fichier, sans toucher aux blocs voisins. */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en est sorti (ADR 0282)

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');

/* Les fichiers du lot V : tout `src/` (hors catalogues), moins ce que les lots A, M et S tiennent. Chaque lot épingle les
 * siens dans son bloc. */
const AUTRES_LOTS = new Set(`src/App.jsx src/app/hooks.jsx src/chrome/bandeauannuler.jsx src/nouvelleversion.jsx src/fichecommune.jsx
  src/views/systeme.jsx src/views/appareils.jsx src/views/versions.jsx src/aidepanne.jsx src/views/parametres.jsx src/views/assistant.jsx
  src/Onboarding.jsx src/fichescenario.jsx src/pinmodal.jsx src/ficheenfant.jsx src/accueil/dashboard.jsx src/app/derive.jsx src/ambiance.js
  src/groupes.js src/format.js src/meteo.js src/systemecalc.js src/vues/piece.jsx src/bilan.js src/app/decouverte.jsx src/main.jsx
  src/demo.js src/feuilleagenda.jsx src/fichepiece.jsx src/accueil/briques.jsx src/cartescustom/cartes.jsx`.split(/\s+/));
const fichiersV = () => {
  const out = [];
  const marcher = (dossier) => {
    for (const nom of readdirSync(join(RACINE, dossier))) {
      const rel = dossier + '/' + nom;
      if (statSync(join(RACINE, rel)).isDirectory()) { if (rel !== 'src/langues') marcher(rel); continue; }
      if (!/\.(jsx?|css)$/.test(nom) || AUTRES_LOTS.has(rel)) continue;
      if (rel.startsWith('src/cartes/') && rel !== 'src/cartes/briques.jsx') continue;
      const texte = lire(rel);
      if (texte.includes("tr('Confirmer ?')") && rel !== 'src/ui.jsx') continue; // le lot M
      out.push([rel, texte]);
    }
  };
  marcher('src');
  return out;
};
// Le code sans ses commentaires (ce qu'ils racontent de l'avant ne compte pas).
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('V', () => {
  test('H1 : plus de capitales espacées dans les fichiers du lot V — seuls « Maison » et « Système » de la barre latérale', () => {
    const fautes = [];
    for (const [f, t] of fichiersV()) {
      const code = sansCommentaires(t);
      const n = (code.match(/textTransform: *'uppercase'|text-transform: *uppercase/g) || []).length;
      if (n && f !== 'src/chrome/barrelaterale.jsx') fautes.push(f + ' : uppercase × ' + n);
      // Une clé écrite en capitales : trois lettres au moins, toutes capitales ; « RAS » et « COV » sont des sigles.
      for (const [, cle] of code.matchAll(/\btrN?\(\s*'((?:\\'|[^'])+)'/g)) {
        const lettres = cle.replace(/\{[^}]*\}/g, '').replace(/[^\p{L}]/gu, '');
        if (lettres.length >= 3 && lettres === lettres.toUpperCase() && !['RAS', 'COV'].includes(cle)) fautes.push(f + ' : ' + cle);
      }
    }
    assert.deepEqual(fautes, []);
    const barre = lire('src', 'chrome', 'barrelaterale.jsx');
    assert.equal((sansCommentaires(barre).match(/textTransform: 'uppercase'/g) || []).length, 1, 'le titre de groupe de la barre latérale, seul');
    assert.ok(lire('src', 'i18n.js').includes("'Aperçu': 'P:home'") && !lire('src', 'i18n.js').includes("'APERÇU'"), 'la table de Home Assistant suit la clé');
    assert.ok(lire('src', 'index.css').includes('.o-entlabel { display: block; font-size: calc(12px * var(--o-texte, 1)); font-weight: 700; line-height: 1.2; color: var(--o-text3); }'));
  });

  test('H2 : la feuille commune s’ouvre sur la durée lente et se ferme sur la durée normale, sans chiffre de courbe', () => {
    const ui = lire('src', 'ui.jsx');
    assert.ok(ui.includes("animation: closing ? 'o-sheetOut var(--o-dur) var(--o-courbe) forwards' : 'o-sheetIn var(--o-dur-lente) var(--o-courbe)'"));
    assert.ok(ui.includes("'o-fadeOut var(--o-dur) var(--o-courbe) forwards' : 'o-fadeIn var(--o-dur) var(--o-courbe)'"), 'le voile');
    assert.ok(!/cubic-bezier\(/.test(ui), 'un chiffre de courbe dans ui.jsx');
    assert.ok(!/\.(25|3)s ease\b/.test(ui), 'un « ease » dans ui.jsx');
  });

  test('H3 : 11 px au moins pour l’utilitaire, 12 pour un libellé — les seules exceptions sont écrites', () => {
    const EXCEPTIONS = [
      ['src/views/reglesjour.jsx', "className={'fi fi-rr-' + m.ico} style={{ fontSize: 10"], // la taille d'une icône, pas d'un texte
      ['src/index.css', '.o-mesure-reperes { font-size: 9.5px !important; }'], // la carte étroite d'une mesure (reperesSerres)
      // ASSERTION MODIFIÉE (26/12, ADR 0424) : les cinq onglets du robot passent à 11 px, resserrés ; restent ceux d'un écran de moins de 360 px.
      ['src/index.css', '.rb-onglets:has(> .rb-onglet:nth-child(5)) > .rb-onglet { font-size: 9.5px; }'], // les cinq onglets du robot, sous 360 px
    ];
    const fautes = [];
    for (const [f, t] of fichiersV()) {
      for (const ligne of sansCommentaires(t).split('\n')) {
        for (const m of ligne.matchAll(/fontSize: *'?([0-9.]+)(?:px)?'?\b|font-size: *([0-9.]+)px/g)) {
          const v = Number(m[1] || m[2]);
          if (v < 11 && !EXCEPTIONS.some(([ef, extrait]) => ef === f && ligne.includes(extrait))) fautes.push(f + ' : ' + v + ' — ' + ligne.trim().slice(0, 90));
        }
      }
    }
    assert.deepEqual(fautes, []);
    // Les libellés relevés à 12 : un échantillon par famille (fiche, vue, CSS).
    assert.ok(lire('src', 'ficheprise.jsx').includes("{l.note && <span style={{ display: 'block', fontSize: 12, fontWeight: 500"), 'la note d’une ligne de journal');
    assert.ok(lire('src', 'views', 'partel.jsx').includes("const DESC = { fontSize: 12, fontWeight: 500"), 'la description d’un téléphone');
    assert.ok(lire('src', 'index.css').includes('.o-cams-serre .o-livebadge { top: 8px !important; left: 8px !important; padding: 3px 7px !important; font-size: 11px !important;'), 'le badge LIVE');
    // La barre d'une vue garde 59 px : le groupe des Volets fixe ses hauteurs de ligne (14 + 13 px dans 27).
    assert.ok(lire('src', 'vues', 'volets.jsx').includes("fontSize: 12, fontWeight: 700, lineHeight: '14px', color: 'var(--o-text2)', whiteSpace: 'nowrap' }}>{label}</div>"));
  });

  test('H6 : le schéma de couleurs est posé une fois, sur html', () => {
    const css = lire('src', 'index.css');
    assert.ok(css.includes('\nhtml { color-scheme: dark; }'), 'le sombre');
    assert.ok(/^html\.loggia-light \{\n {2}color-scheme: light;/m.test(css), 'le clair, en tête de ses jetons');
    assert.equal((sansCommentaires(css).match(/color-scheme:/g) || []).length, 2, 'aucune correction locale');
  });

  test('H7 : les crans d’empilement nommés du lot M existent dans la feuille', () => {
    assert.ok(lire('src', 'index.css').includes('html { --o-z-alerte: 400; --o-z-version: 9000; --o-z-annuler: 9500; --o-z-refus: 9600; }'));
  });

  test('H8 : les remplissages et les repères glissent en transform, plus en largeur', () => {
    const b = lire('src', 'cartes', 'briques.jsx');
    const jauge = b.slice(b.indexOf('function RmJauge('), b.indexOf('\n}\n', b.indexOf('function RmJauge(')));
    assert.ok(jauge.includes("transition: 'transform var(--o-dur-rapide) var(--o-courbe)'"), 'la jauge glisse en transform');
    assert.ok(!/transition: '[^']*\bwidth\b/.test(jauge) && !/transition: '[^']*\bleft\b/.test(jauge), 'la jauge anime encore une largeur ou une position');
    assert.ok(jauge.includes('fill.style.transform') && jauge.includes('kn.style.transform'), 'le geste peint en transform');
    const ui = lire('src', 'ui.jsx');
    const gauge = ui.slice(ui.indexOf('export function Gauge'), ui.indexOf('\n}\n', ui.indexOf('export function Gauge')));
    assert.ok(gauge.includes('translateX(') && !/transition: '[^']*\bwidth\b/.test(gauge), 'la jauge de ui.jsx');
    for (const f of [['src', 'cartescustom', 'galerie.jsx'], ['src', 'edition', 'biblio.jsx'], ['src', 'ficheconfort.jsx'], ['src', 'fichemedia.jsx']]) {
      assert.ok(!/transition: '[^']*\b(width|left)\b[^']*'/.test(sansCommentaires(lire(...f))), f.join('/') + ' anime encore une largeur ou une position');
    }
    // La barre latérale garde sa transition de largeur : elle est dans le flux, le contenu se recompose avec elle.
    assert.ok(lire('src', 'index.css').includes('.loggia-aside { transition: width'), 'la barre latérale');
  });

  test('H9 : plus de halo coloré de décor ; le danger bat trois fois, puis se tient', () => {
    const HALO = /boxShadow: *'0 0 \d+px (var\(--o-|rgba\(var\(--o-|#)/;
    for (const f of [['src', 'views', 'reglesjour.jsx'], ['src', 'cartescustom', 'feuillepresence.jsx'], ['src', 'cartescustom', 'galerie.jsx'], ['src', 'historique.jsx']]) {
      assert.ok(!HALO.test(lire(...f)), f.join('/') + ' : un halo coloré');
    }
    const att = lire('src', 'attention.js');
    assert.ok(att.includes("const PULSATIONS_DANGER = 'pulse 1.2s var(--o-courbe) 3';") && att.includes("return niveau === 'danger' ? PULSATIONS_DANGER : 'none';"));
    assert.ok(!/pulse 1\.2s [^'"]*infinite/.test(att), 'une pulsation sans fin');
    assert.ok(lire('src', 'chrome', 'barrelaterale.jsx').includes("'pulse 1.2s var(--o-courbe) 3'"), 'le point de Home Assistant hors ligne');
    assert.ok(lire('src', 'views', 'securite.jsx').includes("'pulse 1.2s var(--o-courbe) 3'"), 'l’alarme déclenchée');
  });

  test('H11 : « % » ne part pas seul à la ligne dans les valeurs écrites en JSX', () => {
    assert.ok(lire('src', 'appareils', 'fiches.jsx').includes("{pos + '\\u00a0%'}</span>}>{tr('Position')}</FicheLibelle>"));
    assert.ok(lire('src', 'scenes.jsx').includes("{bri + '\\u00a0%'}"));
    assert.ok(lire('src', 'views', 'interrupteurs.jsx').includes("{lum + '\\u00a0%'}"));
  });
});

describe('A', () => {
  const dash = lire('src', 'accueil', 'dashboard.jsx');
  const piece = lire('src', 'vues', 'piece.jsx');
  const cartes = readdirSync(join(RACINE, 'src', 'cartes')).filter(f => /\.jsx?$/.test(f) && f !== 'briques.jsx').map(f => [f, lire('src', 'cartes', f)]);

  test('I3 : une pièce vide dit où ranger ses appareils, pas comment Loggia les cherche', () => {
    assert.ok(piece.includes("tr('Rien n’est rangé dans la zone « {room} » de Home Assistant. Donnez-lui ses appareils, ils apparaîtront ici.', { room })"));
    assert.ok(!piece.includes('Loggia regroupe les entités dont le nom contient'), 'l’ancienne phrase est revenue');
  });

  test('H5 : la ligne sous le prénom ne redit pas les tuiles, et lit le même compte qu’elles', () => {
    const d = dash.indexOf('function ligneFaits(');
    assert.ok(d >= 0, 'ligneFaits introuvable');
    const ligneFaits = new Function('tr', 'return ' + dash.slice(d, dash.indexOf('\n}', d) + 2))((k) => k);
    assert.equal(ligneFaits(null, { txt: [], eteint: true }, '19,5\u00a0°C'), 'Tout est éteint, 19,5\u00a0°C');
    assert.equal(ligneFaits('2 points à surveiller', { txt: [], eteint: true }, null), '2 points à surveiller, tout est éteint');
    assert.equal(ligneFaits(null, { txt: [], eteint: false }, null), '', 'des lumières allumées : la tuile le dit, la ligne se tait');
    assert.ok(dash.includes('const lum = (a && a.lightsOn) || 0;') && dash.includes('return { txt: out, alerte, lum, eteint: lum === 0 };'), 'le compte de la tuile, `a.lightsOn`');
    const faits = dash.slice(dash.indexOf('const faits = useMemo('), dash.indexOf('}, [a]);', dash.indexOf('const faits = useMemo(')));
    assert.ok(!faits.includes('discoverLights') && !faits.includes('out.push('), 'la ligne refait son propre compte, ou redit ce que montrent les tuiles');
  });

  test('I9 : plus d’abréviation à deviner', () => {
    assert.ok(!dash.includes("tr('prés.')") && !dash.includes(" prés."), '« 5 / 10 prés. »');
    assert.ok(dash.includes("a.lightsOn + ' / ' + a.lightsTotal"));
    assert.ok(lire('src', 'meteo.js').includes("libelle: tr('Maintenant')") && !lire('src', 'meteo.js').includes("tr('Maint.')"));
    const sys = lire('src', 'systemecalc.js');
    assert.ok(sys.includes("court: tr('Température')") && !sys.includes("tr('Temp.')"));
    assert.ok(lire('src', 'app', 'derive.jsx').includes("tr('Samedi {date}', { date: at.date_formatee || '' })"));
  });

  test('H4 : un seul point médian, pour « pièce · état » ; des virgules entre les morceaux d’une liste', () => {
    const g = lire('src', 'groupes.js');
    for (const c of ["'{piece} · mouvement en ce moment'", "'{piece} · mouvement il y a {n} min'", "'Quelqu’un à la porte en ce moment'", "'Quelqu’un à la porte il y a {n} min'", "'{n} détecteurs, rien à signaler'"]) {
      assert.ok(g.includes(c), c);
    }
    assert.ok(!g.includes("'Mouvement · {piece} ·") && !g.includes("rien à signaler · "), 'deux points médians dans une phrase');
    const amb = lire('src', 'ambiance.js');
    assert.ok(amb.includes("tr('{a} : {b}', { a: amb.texte, b: tr('pensez à aérer') })") && !amb.includes(".join(' · ')"));
    assert.ok(lire('src', 'bilan.js').includes(".join(', ')") && piece.includes(".filter(Boolean).join(', ')"));
    assert.ok(lire('src', 'cartes', 'lumiere.jsx').includes("tr('Hors tension : coupée par {nom}', { nom: coupee.nom })"));
  });

  test('H11 : fmtWatts, fmtDegres, fmtPourcent ne laissent jamais l’unité partir seule à la ligne', async () => {
    const F = await import(new URL('../src/format.js', import.meta.url).href);
    const produits = [
      ...[0, 4, 146, 999.4, 999.6, 1240, -1500, '640'].map(F.fmtWatts),
      ...[[19.46, 'C'], [66.2, 'F'], [-3, 'C'], [21, '']].map(([v, u]) => F.fmtDegres(v, u)),
      ...[0, 7, 52, 100, 33.33].map(n => F.fmtPourcent(n)),
    ];
    for (const p of produits) {
      assert.ok(!/ (%|W|kW|°[CF]?)$/.test(p), JSON.stringify(p) + ' : une espace ordinaire avant son unité');
      assert.match(p, /\u00a0(%|W|kW|°[CF])$|\d°$/, JSON.stringify(p) + ' : l’unité n’est pas liée à son nombre');
    }
    assert.equal(F.fmtWatts(146), '146\u00a0W');
    assert.equal(F.fmtDegres(19.46, 'C'), '19,5\u00a0°C');
    assert.equal(F.fmtPourcent(52), '52\u00a0%');
    assert.equal(F.fmtWatts(null), '—');
    assert.equal(F.fmtPourcent(null), '—');
    assert.deepEqual(F.partiesUnite(F.fmtWatts(1950)), { v: '1,95', u: 'kW' }, 'le chiffre et l’unité se coupent sur l’insécable');
    assert.deepEqual(F.partiesUnite('146 W'), { v: '146', u: 'W' }, 'et sur une espace ordinaire');
  });

  test('I10 : chaque commande d’une carte se nomme par une clé avec `{nom}`, jamais par un collage', () => {
    for (const [f, s] of cartes) {
      assert.ok(!/(aria-label|label|title)=\{[^}]*\+ ' ' \+ (v\.)?nom\}/.test(s), f + ' : un nom collé, « Fermer » + « Volet »');
      assert.ok(!/tr\('[^']*'\) \+ ' ' \+ (v\.)?nom\b/.test(s), f + ' : un nom collé à une clé');
    }
    const volet = lire('src', 'cartes', 'volet.jsx');
    for (const c of ["tr('Ouvrir {nom}', { nom })", "tr('Stop {nom}', { nom })", "tr('Fermer {nom}', { nom })", "tr('Position {nom}', { nom })"]) assert.ok(volet.includes(c), c);
    assert.ok(lire('src', 'cartes', 'prise.jsx').includes("tr('Couper {nom}', { nom: v.nom })"));
    assert.ok(lire('src', 'cartes', 'chauffage.jsx').includes("tr('Baisser la consigne de {nom}', { nom })"));
  });

  test('H9 : le point d’attention de l’Accueil, sans halo ; en danger, trois pulsations puis fixe', () => {
    const i = dash.indexOf('className="o-greet-facts"');
    const point = dash.slice(i, dash.indexOf('/>', i));
    assert.ok(!point.includes('boxShadow'), 'le halo est revenu');
    // ASSERTION MODIFIÉE (audit du 10/12, H9) : les trois pulsations viennent d'`animationNiveau` lui-même (attention.js) ; le
    // `.replace('infinite', '3')` de l'Accueil, devenu sans effet, est parti (lot W).
    assert.ok(point.includes('animation: animationNiveau(niveauMax(points)) }}'), 'la pulsation ne s’arrête plus');
  });

  test('H3 : le nom d’un robot et les repères d’une mesure à 11 px', () => {
    assert.ok(!lire('src', 'cartes', 'robot.jsx').includes('fontSize: 9.5'));
    assert.ok(!lire('src', 'cartes', 'mesure.jsx').includes('fontSize: 10.5'));
  });
});

describe('M', () => {
  const app = MONOLITHE; // jamais App.jsx seul : tests/monolithe.test.mjs le refuse
  const hooks = lire('src', 'app', 'hooks.jsx');
  const bandeau = lire('src', 'chrome', 'bandeauannuler.jsx');
  const version = lire('src', 'nouvelleversion.jsx');
  const assistant = lire('src', 'views', 'assistant.jsx');
  const par = lire('src', 'views', 'parametres.jsx');
  const onb = lire('src', 'Onboarding.jsx');
  const pin = lire('src', 'pinmodal.jsx');
  const enfant = lire('src', 'ficheenfant.jsx');
  const sys = lire('src', 'views', 'systeme.jsx');

  test('H7 : le refus nomme l’appareil quand l’appel le connaît', () => {
    // La fonction est relue dans la source et jouée seule : hooks.jsx tire React et ui.jsx, inutiles ici.
    const d = hooks.indexOf('function nomDuRefus(r, hass) {');
    assert.ok(d >= 0, 'nomDuRefus introuvable');
    const nomDuRefus = new Function('return ' + hooks.slice(d, hooks.indexOf('\n}', d) + 2))();
    const hass = { states: { 'light.salon': { attributes: { friendly_name: 'Lampe du salon' } } } };
    assert.equal(nomDuRefus({ code: 'service_error', entite: 'light.salon' }, hass), 'Lampe du salon');
    assert.equal(nomDuRefus({ code: 'service_error', entite: ['light.salon'] }, hass), 'Lampe du salon');
    assert.equal(nomDuRefus({ code: 'service_error' }, hass), null, 'sans appareil connu, la phrase générale');
    assert.equal(nomDuRefus({ code: 'service_error', entite: 'light.inconnue' }, hass), null);
    assert.ok(hooks.includes("tr('{nom} : Home Assistant a refusé ou n’a pas répondu.', { nom: pile.noms.join(', ') })"));
    assert.ok(hooks.includes("trN(pile.noms.length, '{n} appareil : Home Assistant a refusé ou n’a pas répondu.', '{n} appareils : Home Assistant a refusé ou n’a pas répondu.')"));
  });

  test('H7 : le refus reste jusqu’à un appui, avec sa croix et « Réessayer » quand il se rejoue', () => {
    assert.ok(!/setTimeout\([^)]*setToast\(null\)/.test(hooks) && !hooks.includes('toastTRef'), 'le refus repart encore seul');
    assert.ok(hooks.includes("typeof r.rejouer === 'function'"), 'un rejet rejouable n’est plus reconnu');
    assert.ok(app.includes('{toast && <BandeauRefus texte={toast} rejouer={rejouer} onFermer={fermerToast} croix={<Fi i="cross" size={12} />} />}'));
    assert.ok(bandeau.includes("{tr('Réessayer')}") && bandeau.includes("aria-label={tr('Fermer')}"));
  });

  test('H7 : 14 px, largeur au contenu bornée à l’écran moins 32 px, et la pile des trois bandeaux du bas', () => {
    const refus = bandeau.slice(bandeau.indexOf('export function BandeauRefus'));
    for (const s of ['fontSize: 14,', "width: 'max-content'", "maxWidth: 'calc(100vw - 32px)'", "zIndex: 'var(--o-z-refus, 9600)'",
      "marginBottom: 'calc(var(--o-pile-version, 0px) + var(--o-pile-annuler, 0px))'"]) assert.ok(refus.includes(s), s);
    const annuler = bandeau.slice(bandeau.indexOf('export function BandeauAnnuler'), bandeau.indexOf('export function BandeauRefus'));
    for (const s of ["zIndex: 'var(--o-z-annuler, 9500)'", "marginBottom: 'var(--o-pile-version, 0px)'", "'--o-pile-annuler'"]) assert.ok(annuler.includes(s), s);
    assert.ok(version.includes("usePlaceDansLaPile(boite, '--o-pile-version', visible, '', DECALAGE_PILE)"));
    assert.ok(version.includes("zIndex: 'var(--o-z-version, 9000)'"));
    assert.ok(app.includes("zIndex: 'var(--o-z-alerte, 400)'"), 'le bandeau d’alerte prend son cran nommé');
  });

  test('I4 : la connexion perdue dit qu’elle revient seule et de quand datent les valeurs ; la découverte a « Recharger »', () => {
    assert.ok(app.includes("tr('Connexion Home Assistant perdue. Loggia se reconnecte seul. Les valeurs affichées datent de {heure}.', { heure: heureCourte(valeursDe || Date.now()) })"));
    assert.ok(hooks.includes('const valeursDe = haLost && fraisRef.current ? fraisRef.current : null;'));
    const i = app.indexOf("tr('La découverte de la maison a été interrompue : rechargez la page')");
    assert.ok(i > 0 && app.slice(i, i + 200).includes('<BoutonRecharger'), 'le bandeau d’échec de découverte n’a pas son bouton');
  });

  test('I6 : la phrase traduite d’abord, le détail brut à la console', () => {
    assert.ok(!assistant.includes('String(e.message)') && !assistant.includes("evt.message || tr("), 'le message brut passe encore avant la phrase');
    assert.ok(assistant.includes("tr('L’assistant n’a pas répondu. Réessayez, ou vérifiez l’assistant choisi dans Home Assistant.')"));
    assert.ok(assistant.includes('console.warn('));
    for (const [nom, s] of [['Onboarding.jsx', onb], ['parametres.jsx', par]]) {
      assert.ok(!s.includes('(e && (e.message || e.code))'), nom + ' : le motif brut s’affiche encore');
      assert.ok(s.includes("if (e && e.code === 'invalid_format') return tr('Le code fait de 4 à 8 chiffres.');"), nom);
    }
  });

  test('I2 : plus de « Confirmer ? » ; le geste armé se dit par son libellé suivi de « ? »', () => {
    const fautifs = [];
    const voir = (d) => {
      for (const f of readdirSync(join(RACINE, d))) {
        const p = join(d, f);
        if (f === 'langues') continue;
        if (statSync(join(RACINE, p)).isDirectory()) voir(p);
        else if (/\.(jsx?|mjs)$/.test(f) && readFileSync(join(RACINE, p), 'utf8').includes("tr('Confirmer ?')")) fautifs.push(p);
      }
    };
    voir('src');
    assert.deepEqual(fautifs, []);
    const commune = lire('src', 'fichecommune.jsx');
    assert.ok(commune.includes("{arme ? tr('{action} ?', { action: libelle }) : libelle}"), 'le bouton commun');
  });

  test('H10 : le pavé du code a ses icônes du jeu et un nom pour « Effacer »', () => {
    assert.ok(pin.includes("aria-label={tr('Effacer')}") && pin.includes('<Fi i="delete" size={18} color="var(--o-text2)" />'));
    assert.ok(pin.includes('<Fi i="check" size={18} />'));
    assert.ok(!pin.includes('>⌫<') && !pin.includes('>✓<'), 'un caractère tient encore lieu d’icône');
  });

  test('I11 : les deux champs du code parent ont un libellé qui reste', () => {
    assert.ok(enfant.includes("<span style={etiquette(12)}>{tr('Nouveau code')}</span>") && enfant.includes("<span style={etiquette(12)}>{tr('Retapez-le')}</span>"));
    assert.ok(!enfant.includes("placeholder={tr('Nouveau code')}") && !enfant.includes("placeholder={tr('Confirmer')}"), 'le libellé n’est encore qu’un texte indicatif');
  });

  test('H12 : l’assistant écrit dans la police du thème, à 12 px, en casse de phrase ; l’orbe ne bouge pas', () => {
    assert.ok(!assistant.includes('const MONO') && !assistant.includes("textTransform: 'lowercase'"));
    assert.ok(assistant.includes("{tr('Même fil que la voix')}"));
    assert.ok(!/fontSize: (9|10|11)(\.5)?,/.test(assistant), 'un texte de l’assistant reste sous 12 px');
  });

  test('I12 : plus de tiret long collé dans le JSX de l’arrivée et de l’import', () => {
    assert.ok(!/\} — \{tr\(/.test(onb) && !/\} — \{tr\(/.test(par));
    assert.ok(!par.includes("' — ' + vanneAuto"));
    assert.ok(onb.includes("tr('{a} ({b})', { a: tr('Masquée pour l’instant : {v}', { v: titreVue(v) }), b: tr(views[v].reason) })"));
  });

  test('H4, I9, H11 : virgules, parenthèses, mots entiers et unités insécables dans la vue Système', () => {
    for (const k of ["tr('Relance le cœur sans toucher à la machine (environ 40 s)')", "tr('Redémarrage complet de la machine (2 à 3 min hors ligne)')",
      "tr('Arrêt complet : il faudra la rallumer à la main')", "tr('Avertissement')", "tr('moyenne {m}, pic {p}', { m: nombre(r.moyenne) + '\\u00a0%', p: nombre(r.pic) + '\\u00a0%' })"]) assert.ok(sys.includes(k), k);
    assert.ok(!sys.includes("tr('Avert.')") && !sys.includes("tr('moy. {n} %')"));
  });
});

describe('S', () => {
  const SITE = 'https://alardware.github.io/loggia/';

  test('S1 : le titre posé au démarrage garde « Home Assistant »', () => {
    const main = lire('src', 'main.jsx');
    assert.ok(main.includes("cat['Loggia — tableau de bord pour Home Assistant (démonstration)']"));
    assert.ok(!main.includes("'Loggia — démonstration'"));
  });

  test('S2 : llms.txt ne dit plus « French by default »', () => {
    const l = lire('site', 'llms.txt');
    assert.ok(l.includes("in the visitor's browser language when it is one of the seven, French otherwise"));
    assert.ok(!l.includes('French by default'));
  });

  test('S3 : une image de partage 1200 × 630 du site, et la carte large', () => {
    const t = lire('site', '_tete.html');
    assert.ok(t.includes('content="' + SITE + 'partage.jpg"') && t.includes('og:image:alt') && t.includes('summary_large_image'));
    assert.ok(readdirSync(join(RACINE, 'site')).includes('partage.jpg'));
    assert.ok(!readdirSync(join(RACINE, 'public')).includes('partage.jpg'));
  });

  test('S5 : le plan du site ne porte plus de date', () => {
    assert.ok(!lire('site', 'sitemap.xml').includes('lastmod'));
  });

  test('S6 : chaque page légale a sa canonique', () => {
    for (const n of readdirSync(join(RACINE, 'site', 'legal')).filter((x) => x.endsWith('.html'))) {
      assert.ok(lire('site', 'legal', n).includes('<link rel="canonical" href="' + SITE + 'legal/' + n + '" />'), n);
    }
  });

  test('S7 : une page 404 sans script, hors du paquet HACS', () => {
    const h = lire('site', '404.html');
    assert.ok(!/<script/i.test(h) && h.includes('<a href="/loggia/">'));
    assert.ok(!readdirSync(join(RACINE, 'public')).includes('404.html'));
  });

  test('S8 : HomeApplication, le dépôt, la capture ; ni note ni avis', () => {
    const t = lire('site', '_tete.html');
    const ld = JSON.parse(t.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1].replace('{{version}}', '1.2.3'));
    assert.equal(ld.applicationCategory, 'HomeApplication');
    assert.deepEqual(ld.sameAs, ['https://github.com/Alardware/loggia']);
    assert.equal(ld.screenshot, SITE + 'partage.jpg');
    assert.ok(!('aggregateRating' in ld) && !('review' in ld));
  });
});

describe('W', () => {
  test('H7 : le moteur d’actions pose l’appareil, et l’appel à refaire, sur chaque rejet', () => {
    const act = lire('src', 'actions.js');
    assert.ok(act.includes("{ code: 'service_error', entite: id, rejouer: () => lancerUn(hass, id, capability, value, champ, options, surEchec) }"), 'le refus de Home Assistant');
    assert.ok(act.includes("{ code: 'service_error', entite: id }"), 'le plan refusé : nommé, rien à rejouer');
    assert.ok(act.includes("{ code: 'service_error', entite: refus.ids }"), 'le reste d’un geste groupé');
    assert.ok(act.includes('reglee(hass.callService(domaine, service, d), reste, () => commanderService(hass, id, domaine, service, data, surEchec))'), 'la route directe');
    const demo = lire('src', 'demo.js');
    assert.ok(demo.includes('html:has(.o-refus) [data-demo-badge]'), 'le badge de la démo cachait le bandeau d’échec');
  });

  test('I10 : les commandes des cartes personnelles et la carte de pièce en édition se nomment par une clé entière', () => {
    const c = lire('src', 'cartescustom', 'cartes.jsx');
    assert.ok(!/aria-label=\{[^}]*\+ ' ' \+ name\}/.test(c) && !/aria-label=\{'[−+] ' \+ name\}/.test(c), 'un mot collé au nom');
    for (const k of ["tr('Couper {nom}', { nom: name })", "tr('Luminosité {nom}', { nom: name })", "tr('Fermer {nom}', { nom: name })", "tr('Baisser la consigne de {nom}', { nom: name })"]) assert.ok(c.includes(k), k);
    assert.ok(!lire('src', 'accueil', 'briques.jsx').includes("tr('Modifier') + ' ' + p.name"));
    assert.ok(lire('src', 'cartes', 'briques.jsx').includes("aria-label={on ? tr('Éteindre {nom}', { nom }) : tr('Allumer {nom}', { nom })}"));
  });

  test('H11 : les dernières clés à « % » collé passent à l’insécable, et le catalogue les porte telles quelles', async () => {
    for (const f of [['src', 'appareils', 'fiches.jsx'], ['src', 'voletecran.js'], ['src', 'ficherobot.jsx'], ['src', 'reglagesair.jsx'], ['src', 'cartescustom', 'cartes.jsx']]) {
      assert.ok(!/tr\('(Ouvert à \{n\}|Humidité \{n\}|batterie \{p\}) %'/.test(lire(...f)), f.join('/'));
    }
    for (const code of ['en', 'de', 'nl', 'it', 'es', 'pl']) {
      const cat = (await import(new URL('../src/langues/' + code + '.js', import.meta.url).href)).default;
      for (const k of ['{n}\u00a0%', 'Ouvert à {n}\u00a0%', 'batterie {p}\u00a0%', 'Vitesse {n}\u00a0%']) assert.ok(typeof cat[k] === 'string', code + ' : ' + k);
      for (const k of ['Ouvert à {n} %', 'Confirmer ?', 'Maint.', 'APERÇU', 'Loggia — démonstration']) assert.ok(!(k in cat), code + ' : ' + k + ' est restée');
    }
  });

  test('H3 : les repères d’une mesure étroite gardent 11 px ; ceux qui se toucheraient se taisent en deux crans', () => {
    const css = lire('src', 'index.css');
    assert.ok(css.includes('  .o-mesure-reperes { font-size: 11px !important; }\n  .o-mesure-reperes > [data-serre-moyen] { display: none; }'));
    assert.ok(!css.includes('.o-mesure-reperes { font-size: 9.5px'));
    const m = lire('src', 'cartes', 'mesure.jsx');
    // ASSERTION MODIFIÉE (01/01/2027, ADR 0452) : les largeurs mesurées en Figtree, 7 px et 2,8 (6,6 et 2,2 avant), et 5,5 px d'air autour d'un nombre à milliers.
    assert.ok(m.includes('const l = [...r.t].reduce((s, c) => s + (/\\d/.test(c) ? 7 : 2.8), 0), demi = r.t.length * DEMI_CHIFFRE, grand = /\\D/.test(r.t);'));
    assert.ok(m.includes('if (x - l / 2 < fin + (grand || milliers ? 5.5 : 2)) return true;'));
    const agenda = sansCommentaires(lire('src', 'feuilleagenda.jsx'));
    assert.ok(!agenda.includes("textTransform: 'uppercase'") && !/fontSize: (9|10)(\.5)?\b/.test(agenda), 'l’agenda en capitales espacées, ou sous 11 px');
    assert.ok(!/fontSize: 10\b/.test(lire('src', 'cartescustom', 'cartes.jsx')));
  });

  test('I9 : « Maintenant » prend la largeur de son mot, les heures se partagent le reste', async () => {
    const { colonnesHeures } = await import(new URL('../src/meteo.js', import.meta.url).href);
    assert.equal(colonnesHeures([{ cle: 'maint' }, { cle: 'a' }, { cle: 'b' }]), 'minmax(max-content, 1fr) repeat(2, minmax(0, 1fr))');
    assert.equal(colonnesHeures([{ cle: 'a' }, { cle: 'b' }]), 'repeat(2, minmax(0, 1fr))');
    assert.equal(colonnesHeures([{ cle: 'maint' }]), 'minmax(max-content, 1fr)');
    for (const f of ['cartemeteo.jsx', 'fichemeteo.jsx']) assert.ok(lire('src', f).includes('gridTemplateColumns: colonnesHeures(heures)'), f);
  });

  test('H8 : le store de la carte volet et le compte à rebours de l’alarme glissent en transform', () => {
    assert.ok(lire('src', 'cartes', 'volet.jsx').includes("transform: 'translateY(' + (-pos) + '%)'"));
    const c = lire('src', 'cartescustom', 'cartes.jsx');
    assert.ok(c.includes("transition: 'transform 1s linear'") && !c.includes("transition: 'width 1s linear'"));
  });
});
