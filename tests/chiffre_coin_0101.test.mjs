// ───────────────────────────────────────────────────────────
// Le chiffre dans le coin (01/01, ADR 0450) : sur une carte large aussi, le chiffre est en haut à droite quand ce coin est libre. Une
// lampe, un volet, un chauffage et une prise y ont leur bascule ou leur dessin : leur chiffre reste à droite du nom.
// ───────────────────────────────────────────────────────────
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr-FR', languages: ['fr-FR'] }, configurable: true });
if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}
register('./jsx-hooks.mjs', import.meta.url);

const { RoomMesureCard, ChiffreMesure } = await import('../src/cartes/mesure.jsx');
const { RoomGenericCard } = await import('../src/cartes/generique.jsx');
const { RoomRobotCard, ChiffreNomme } = await import('../src/cartes/robot.jsx');
const { RoomFeederCard, biblioDistributeur } = await import('../src/cartes/distributeur.jsx');
const { CarteGroupe } = await import('../src/cartes/groupe.jsx');
const { RoomPlantCard } = await import('../src/cartes/plante.jsx');
const { RoomLightCard } = await import('../src/cartes/lumiere.jsx');
const { RoomVoletCard } = await import('../src/cartes/volet.jsx');
const { CarteAnimal } = await import('../src/animaux.jsx');
const { CarteElectro } = await import('../src/electromenager.jsx');
const { default: CarteEau } = await import('../src/carteeau.jsx');
const { default: CarteTraceur } = await import('../src/cartetraceur.jsx');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8').replace(/\r\n/g, '\n');
const TU = new Date().toISOString();
const st = (state, attributes = {}) => ({ state: String(state), attributes, last_changed: TU, last_updated: TU });
const S = {
  'sensor.co2': st(1177, { friendly_name: 'Chambre d’amis', device_class: 'carbon_dioxide', unit_of_measurement: 'ppm' }),
  'sensor.muet': st('unavailable', { friendly_name: 'Bureau', device_class: 'pm25', unit_of_measurement: 'µg/m³' }),
  'sensor.pile': st(64, { friendly_name: 'Télécommande', device_class: 'battery', unit_of_measurement: '%' }),
  'vacuum.robot': st('docked', { friendly_name: 'Aspirateur', battery_level: 92, supported_features: 12316 }),
  'water_heater.ballon': st('eco', { friendly_name: 'Ballon', current_temperature: 54, temperature: 55 }),
  'device_tracker.sac': st('home', { friendly_name: 'Sac', source_type: 'gps', battery_level: 48 }),
  'sensor.font': st('ok', { options: ['ok'] }), 'sensor.font_f': st(70, { unit_of_measurement: '%' }),
  'sensor.m_etat': st('run', { options: ['ready', 'run'] }), 'sensor.m_reste': st(25, { device_class: 'duration', unit_of_measurement: 'min' }),
  'light.lampe': st('on', { friendly_name: 'Lampe', brightness: 115, supported_color_modes: ['brightness'], color_mode: 'brightness' }),
  'cover.volet': st('open', { friendly_name: 'Volet', current_position: 30, supported_features: 15 }),
};
const hass = { states: S, config: { unit_system: { temperature: '°C' } } };
const rendre = (C, props) => renderToStaticMarkup(createElement(C, { hass, ...props }));
const plante = { nom: 'Monstera', ids: {}, hum: 28, img: null };
/* Chaque carte au coin libre, une seule fois son chiffre de carte large : dans la ligne du haut, avant le nom. */
const assertAuCoin = (h, quoi) => {
  assert.equal((h.match(/data-coin=""/g) || []).length, 1, quoi + ' : un seul chiffre dans le coin');
  assert.ok(h.indexOf('data-coin') < h.indexOf('o-gab-nom'), quoi + ' : le chiffre précède le nom, dans la ligne du haut');
  assert.match(h.slice(h.lastIndexOf('<span', h.indexOf('data-coin'))).slice(0, 200), /o-seul-large/, quoi + ' : la carte étroite garde sa propre écriture');
  assert.match(h, /o-seul-etroit/, quoi);
};

test('une mesure, une pile, un robot, un distributeur, un groupe, une plante : le chiffre est en haut à droite', () => {
  assertAuCoin(rendre(RoomMesureCard, { id: 'sensor.co2' }), 'mesure');
  assertAuCoin(rendre(RoomGenericCard, { id: 'sensor.pile' }), 'pile');
  assertAuCoin(rendre(RoomRobotCard, { id: 'vacuum.robot' }), 'robot');
  assertAuCoin(rendre(RoomFeederCard, { v: biblioDistributeur() }), 'distributeur');
  assertAuCoin(rendre(CarteGroupe, { nom: 'Piles', groupe: 'piles', v: { glyphe: 'battery-quarter', phrase: '4 piles à changer', ton: 'warn', puces: [], chiffre: '4', legende: '≤ 15 %' } }), 'groupe');
  assertAuCoin(rendre(RoomPlantCard, { pl: plante, nom: 'Monstera', onOpen: () => {} }), 'plante');
});

test('l’eau chaude, un traceur, un lave-vaisselle aussi', () => {
  assertAuCoin(rendre(CarteEau, { id: 'water_heater.ballon' }), 'eau chaude');
  assertAuCoin(rendre(CarteTraceur, { id: 'device_tracker.sac' }), 'traceur');
  assertAuCoin(rendre(CarteElectro, { c: { etat: 'sensor.m_etat', restant: 'sensor.m_reste' }, nom: 'Lave-vaisselle' }), 'électroménager');
});

test('le nom a toute la largeur : plus rien à sa droite, sur aucune de ces cartes', () => {
  const h = rendre(RoomMesureCard, { id: 'sensor.co2' });
  const milieu = h.slice(h.indexOf('o-mesure-gauche'), h.indexOf('o-mesure-barre'));
  assert.doesNotMatch(milieu, /o-mesure-chiffre|o-mesure-ligne/, 'le chiffre a quitté la rangée du nom');
  assert.doesNotMatch(lire('src', 'cartes', 'mesure.jsx') + lire('src', 'index.css'), /--o-plancher/, 'le nom ne cède plus de place au chiffre');
  // `ChiffreNomme` se place lui-même dans le coin : personne ne l'enveloppe, et il n'est plus dans la rangée du milieu.
  const fichiers = ['src/animaux.jsx', 'src/carteborne.jsx', 'src/carteeau.jsx', 'src/cartetraceur.jsx', 'src/electromenager.jsx', 'src/reserves.jsx', 'src/voiture.jsx', 'src/cartes/robot.jsx', 'src/cartes/distributeur.jsx'];
  fichiers.forEach(f => {
    const s = lire(...f.split('/')), appel = s.indexOf('<ChiffreNomme ');
    assert.ok(appel > 0 && s.indexOf('<ChiffreNomme ', appel + 1) < 0, f + ' : un appel, un seul');
    assert.ok(appel < s.indexOf('<div style={RM_MILIEU}>'), f + ' : dans la ligne du haut');
  });
  const appelants = readdirSync(join(RACINE, 'src'), { recursive: true }).map(f => String(f).replace(/\\/g, '/')).filter(f => f.endsWith('.jsx') && lire('src', ...f.split('/')).includes('<ChiffreNomme '));
  assert.deepEqual(appelants.map(f => 'src/' + f).sort(), [...fichiers].sort(), 'une nouvelle carte à chiffre nommé s’ajoute à cette liste');
});

test('tous les chiffres du coin partent de la même hauteur : la plaque de 38 px ne grandit pas', () => {
  const style = (h) => h.slice(h.indexOf('style="') + 7, h.indexOf('"', h.indexOf('style="') + 7));
  const nomme = style(rendre(ChiffreNomme, { v: 92, nom: 'Batterie' })), mesure = style(rendre(ChiffreMesure, { chiffre: '1 177', unite: 'ppm', famille: 'CO₂' }));
  [nomme, mesure].forEach(s => { assert.match(s, /height:38px/); assert.match(s, /align-items:flex-end/); assert.match(s, /flex-direction:column/); });
  for (const f of ['groupe.jsx', 'plante.jsx']) assert.match(lire('src', 'cartes', f), /data-coin="" className="o-seul-large" style=\{RM_COIN\}/, f);
});

test('muette, une mesure garde dans le coin ce qu’elle mesure ; sans chiffre inventé', () => {
  const h = rendre(RoomMesureCard, { id: 'sensor.muet' });
  assertAuCoin(h, 'mesure muette');
  assert.match(h.slice(h.indexOf('data-coin')), /^[^>]*>PM2,5</);
  assert.doesNotMatch(h, /o-mesure-ligne|o-gab-chiffre/, 'pas de chiffre');
});

test('une lampe et un volet gardent leur chiffre à droite du nom : leur coin est pris', () => {
  const lampe = rendre(RoomLightCard, { id: 'light.lampe' }), volet = rendre(RoomVoletCard, { id: 'cover.volet' });
  assert.doesNotMatch(lampe + volet, /data-coin/);
  assert.ok(lampe.indexOf('o-lumiere-chiffre') > lampe.indexOf('o-gab-nom'));
  assert.ok(volet.indexOf('o-volet-chiffre') > volet.indexOf('o-gab-nom'));
  for (const f of ['lumiere.jsx', 'volet.jsx', 'chauffage.jsx', 'prise.jsx']) assert.doesNotMatch(lire('src', 'cartes', f), /data-coin/, f);
});
