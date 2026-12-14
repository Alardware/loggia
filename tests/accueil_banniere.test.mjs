// La banniere de l'Accueil (retour user du 15/09) : plus de vignette meteo,
// plus de vue Meteo, et les avatars sur la ligne du nom — jamais en dessous.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE, DASHBOARD } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282) ; DASHBOARD : l'Accueil en entier, ses hooks compris (ADR 0283)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
  /* + l'ecran de veille et la modale du code : sortis d'App.jsx le 23/09
   * (plan M1). Ce que ce fichier verifie n'a pas bouge, seulement son
   * adresse — on relit donc le monolithe ET ce qui en est sorti. */
const src = [MONOLITHE, ...['ecranveille.jsx', 'pinmodal.jsx'].map(f => readFileSync(join(RACINE, 'src', f), 'utf8'))].join(String.fromCharCode(10));
const ui = readFileSync(join(RACINE, 'src', 'ui.jsx'), 'utf8');
const views = readFileSync(join(RACINE, 'src', 'views.js'), 'utf8');
const css = readFileSync(join(RACINE, 'src', 'index.css'), 'utf8');
// ASSERTION MODIFIÉE (04/11) : les deux README, l'anglais et le français.
const readme = readFileSync(join(RACINE, 'README.md'), 'utf8') + readFileSync(join(RACINE, 'README.fr.md'), 'utf8');
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('la vue Meteo a disparu : composant, chunk, route, navigation, disponibilite', () => {
  assert.ok(!src.includes('function MeteoView(') && !src.includes('MeteoContent') && !src.includes("views/meteo.jsx"), 'ni composant ni import paresseux');
  assert.ok(!existsSync(join(RACINE, 'src', 'views', 'meteo.jsx')), 'le fichier est supprime');
  assert.ok(!src.includes("view === 'meteo'") && !src.includes("'meteo', 'objets'") && !src.includes('onOpenMeteo'), 'ni route, ni BUILT, ni prop');
  assert.ok(!ui.includes("vid: 'meteo'"), 'plus dans la navigation');
  assert.ok(!views.includes("'meteo'") && !views.includes('out.meteo'), 'plus de disponibilite a calculer');
  assert.ok(!readme.includes('-meteo.webp') && !readme.includes('**La météo**'), 'le README ne la montre plus');
  ['pc', 'tablette', 'mobile'].forEach(f => assert.ok(!existsSync(join(RACINE, 'docs', 'captures', f + '-meteo.webp')), f + ' : capture retiree'));
});

test('l’entite meteo sert encore : fond de la banniere, veille, carte', () => {
  // ASSERTION MODIFIÉE (audit du 08/12, C8) : la carte météo d'une vue perso ouvre sa fiche. ASSERTION MODIFIÉE (13/12) :
  // la tuile Extérieur ouvre de nouveau sa pièce, comme les autres — plus la fiche météo (C2 retiré, à sa demande).
  assert.ok(src.includes('<WeatherIco wx={wx} size={34} anime={!!wxFx} />') && !src.includes("p.status.kind === 'ext' ? weatherEntity(dashHass) : null;") && src.includes("if (t === 'meteo') return <CvWeather id={id} hass={hass} onOpen={dc ? dc.ouvrir : null} compacte={compacte} />;"), 'la meteo vit ailleurs');
  assert.ok(src.includes("weatherEntity") && src.includes('haWeatherLabel(wEnt.state)'), 'l’entite est toujours lue');
});

test('la banniere : pas de vignette meteo, les avatars sur la ligne du nom', () => {
  const home = DASHBOARD;
  assert.ok(!home.includes('o-banner-wx') && !home.includes('extPiece') && !home.includes('<WxMini wx={wx} on={wxFx} />' + NL + '                <WeatherIco'), 'plus de vignette');
  assert.ok(home.includes('<div className="o-banner-row" style={{ position: \'relative\', display: \'flex\', flexDirection: \'column\', gap: 0, minWidth: 0 }}>'), 'la banniere est une colonne');
  const ligne = bloc('              <div className="o-greet-ligne"', '              {/* Le resume est un ITEM');
  // ASSERTION MODIFIÉE (audit du 08/12, A3) : la hauteur est réservée aussi sans données (`!a`).
  assert.ok(ligne.includes('<span className="o-greet-name"') && ligne.includes('<div className="o-avatars" style={{ display: \'flex\', gap: 8, flexShrink: 0, minHeight: !a || !a.index ? 34 : undefined }}>') && ligne.includes('{avatars.map((u, i) => {'), 'le nom et les avatars sur la meme ligne');
  assert.ok(ligne.includes("alignItems: 'center', justifyContent: 'space-between'"), 'alignes au centre, le nom a gauche, les avatars a droite');
  assert.ok(ligne.includes("whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nomProfil(userName)}</span>"), 'un nom long se coupe, il ne pousse pas les avatars');
  assert.ok(!css.includes('.o-banner-wx') && !css.includes('.o-banner-row { flex-wrap: wrap !important; }'), 'plus de media qui renvoie les avatars sous le texte');
});
