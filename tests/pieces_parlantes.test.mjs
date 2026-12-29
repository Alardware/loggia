// Les cartes pieces disent leur etat (16/09, ADR 0029, etape 2 de la refonte)
// — et les deux retours du meme jour : « A surveiller » dans le rail, plus de
// point « appareils hors ligne ».

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE, DASHBOARD, importsDe } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282) ; DASHBOARD : l'Accueil en entier, ses hooks compris (ADR 0283)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = MONOLITHE;
const attention = readFileSync(join(RACINE, 'src', 'attention.js'), 'utf8');
const en = readFileSync(join(RACINE, 'src', 'langues', 'en.js'), 'utf8');
const demo = readFileSync(join(RACINE, 'src', 'demo.js'), 'utf8');
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('la carte piece : une ligne d’etat a priorite, dans ses deux variantes, sans toucher au gabarit', () => {
  // ASSERTION MODIFIÉE (ADR 0283) : la ligne d'import se répartit entre App.jsx et ses modules ; on lit ses noms.
  assert.ok(['ambiancePiece', 'ambiancesParPiece'].every(n => importsDe(src, './ambiance.js').has(n)), 'le module pur');
  const c = bloc('function PieceCard(', NL + '}');
  assert.ok(c.includes('idx = 0, ambiance = null })'), 'la carte recoit l’ambiance de sa piece');
  // ASSERTION MODIFIÉE (13/11, audit du 12/11, lot 2b, B12) : la ligne reçoit aussi le seuil de CO₂ de la pièce, sinon de la maison.
  const calcul = "const amb = lights ? ambiancePiece({ lumieres: n, lampes: lights.length, ...(ambiance || {}), co2: p.live && p.live.co2, seuil: seuilPiece }) : null;";
  assert.equal(c.split(calcul).length - 1, 2, 'compacte et standard calculent la meme ligne (lumieres de la carte + ambiance + CO2 de la piece)');
  assert.ok(c.includes("const etat = amb ? amb.texte : '—';") && c.includes("color: amb ? amb.couleur : 'var(--o-text2)'"), 'compacte : le texte et sa couleur — le gris SECONDAIRE, lisible sur le lavis de la pièce');
  assert.ok(c.includes("{amb && amb.icone ? <Fi i={amb.icone} size={11} style={{ marginRight: 4 }} /> : null}{etat}"), 'compacte : le triangle devant un probleme');
  assert.ok(c.includes("{phrase ? <span style={{ color: phrase.couleur }}><FlipText text={phrase.texte} /></span> : <Skel w={92} h={12} />}"), 'standard : la phrase en toutes lettres, animee, coloree (sa maquette du 08/11)');
  assert.ok(c.includes('{p.co2Zone && <span') && c.includes('{p.badge}') && DASHBOARD.includes('out.co2Zone = z ? { mot: z.t, c: z.c } : null;'), 'standard : le CO₂, sa valeur, son point et le mot de sa zone (sa capture du 08/11)');
  assert.ok(c.includes("flexDirection: 'column', borderRadius: 'var(--o-radius,18px)', padding: '14px 15px 12px'") && !c.includes("flexDirection: 'column', borderRadius: 14"), 'standard : le réglage Arrondi vaut pour elle aussi (08/11)');
  assert.ok(!c.includes("tr('{n} lampes allumées'"), 'le compteur seul n’existe plus : il vit dans la ligne d’activite');
  assert.ok(c.includes('minHeight: 49') && c.includes('aria-checked={on}'), 'en-tete reserve et interrupteur inchanges');
});

test('l’Accueil range ce que chaque piece a de vivant, par zone puis par nom', () => {
  const d = DASHBOARD;
  assert.ok(d.includes("const ambiances = ambiancesParPiece(etatsAcc, (a && a.index && a.index.areaNameOf) || null, rmNorm);"), 'une passe sur les etats, normalisee comme les lumieres');
  assert.ok(d.includes("return (zone && zone.name && ambiances[rmNorm(zone.name)]) || ambiances[rmNorm(nom)] || null;"), 'la zone de la piece d’abord, son nom sinon');
  assert.ok(d.includes("clim={roomClimInfo(p.name)} ambiance={ambianceDe(p.name)} onOpen="), 'chaque carte recoit la sienne');
});

test('« A surveiller » vit dans le rail, et plus de point « appareils hors ligne »', () => {
  assert.ok(src.includes("const ACC_RAIL = ['attention', 'heure', 'meteo', 'co2', 'moment', 'rappels', 'agenda'];") && src.includes("const ACC_MAIN = ['favoris', 'scenes', 'pieces', 'cameras'];"), 'dans le rail, en tete');
  const r = bloc('          const secsRail = {', NL + '          };');
  assert.ok(r.includes('attention: points.length ? <CarteAttention points={points} onNav={onNav} onOuvrir={dc.ouvrir} /> : null,'), 'rien quand tout va bien');
  assert.ok(src.includes("const tete = (zone === 'main' ? [] : ['attention', 'meteo']).filter(s => manquants.indexOf(s) >= 0);"), 'en tete des rails deja ranges');
  assert.ok(!attention.includes("'appareils'") && !attention.includes("'simultane'") && !attention.includes('resumeDomaines'), 'le diagnostic ne remonte plus les appareils tombes ni les chutes groupees');
  assert.ok(attention.includes("i.kind === 'integration'") && attention.includes("i.kind === 'passerelle'"), 'integration muette et passerelle hors service restent');
  assert.ok(!en.includes("'{n} appareils hors ligne'") && !en.includes("'{n} entités tombées ensemble'"), 'leurs mots ont quitte en.js');
});

test('la demo montre une piece a probleme et une piece active ; les mots ont leur traduction', () => {
  assert.ok(demo.includes("'binary_sensor.fenetre_chambre': s('on', { friendly_name: 'Fenêtre chambre', device_class: 'window' })"), 'la fenetre de la chambre est ouverte');
  assert.ok(demo.includes("salon: ['light.salon', 'media_player.salon',"), 'l’enceinte du salon est dans sa zone');
});
