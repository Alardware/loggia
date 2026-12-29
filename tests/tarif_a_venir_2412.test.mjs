/* La barre du tarif montre les heures creuses à venir (24/12, audit des utilisateurs, U18 ; ADR 0418).
 *
 * Le texte disait « Heures creuses à partir de 13:00 », la barre rien à 13 h. Elle dessine maintenant ce qui vient, en
 * plus clair — et seulement ce que le tarif annonce ou que Loggia a appris : sans cela, l'avenir reste vide.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { journeeTarif } from '../src/tarif.js';

const lire = (chemin) => readFileSync(new URL('../' + chemin, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const T0 = new Date(2026, 11, 24).getTime(), H = 3600e3, T1 = T0 + 24 * H;
const h = (x) => T0 + x * H;
const bref = (l) => l.map(s => [s.hc ? 'hc' : 'hp', s.avenir ? 'à venir' : 'passé', Math.round(s.gauche / 100 * 24 * 100) / 100, Math.round((s.gauche + s.largeur) / 100 * 24 * 100) / 100]);

test('le passé vu au capteur, l’avenir connu : la journée entière, sans recouvrement', () => {
  const j = journeeTarif({ vues: [{ debut: h(2), fin: h(7) }], prevues: [{ debut: h(-22), fin: h(-17) }, { debut: h(2), fin: h(7) }, { debut: h(13), fin: h(16) }, { debut: h(26), fin: h(31) }], debut: T0, fin: T1, maintenant: h(10) });
  assert.deepEqual(bref(j), [
    ['hp', 'passé', 0, 2], ['hc', 'passé', 2, 7], ['hp', 'passé', 7, 10],
    ['hp', 'à venir', 10, 13], ['hc', 'à venir', 13, 16], ['hp', 'à venir', 16, 24],
  ]);
  for (let i = 1; i < j.length; i++) assert.ok(Math.abs(j[i].gauche - (j[i - 1].gauche + j[i - 1].largeur)) < 1e-9, 'bout à bout');
});

test('en pleine heure creuse, la plage se coupe sur l’instant : vécue, puis à venir', () => {
  const j = journeeTarif({ vues: [{ debut: h(13), fin: h(14) }], prevues: [{ debut: h(13), fin: h(16) }], debut: T0, fin: T1, maintenant: h(14) });
  assert.deepEqual(bref(j), [['hp', 'passé', 0, 13], ['hc', 'passé', 13, 14], ['hc', 'à venir', 14, 16], ['hp', 'à venir', 16, 24]]);
});

test('une plage qui passe minuit s’arrête au bord de la journée', () => {
  const j = journeeTarif({ vues: [{ debut: h(0), fin: h(6.5) }], prevues: [{ debut: h(22.5), fin: h(30.5) }], debut: T0, fin: T1, maintenant: h(12) });
  assert.deepEqual(bref(j).slice(-2), [['hp', 'à venir', 12, 22.5], ['hc', 'à venir', 22.5, 24]]);
});

test('l’avenir inconnu ne s’invente pas : la barre s’arrête à maintenant', () => {
  const vues = [{ debut: h(2), fin: h(7) }];
  assert.deepEqual(bref(journeeTarif({ vues, prevues: null, debut: T0, fin: T1, maintenant: h(10) })), [['hp', 'passé', 0, 2], ['hc', 'passé', 2, 7], ['hp', 'passé', 7, 10]]);
  // Ni l'un ni l'autre n'a d'heure creuse aujourd'hui : pas de barre, comme avant.
  assert.deepEqual(journeeTarif({ vues: [], prevues: null, debut: T0, fin: T1, maintenant: h(10) }), []);
  assert.deepEqual(journeeTarif({ vues: [], prevues: [{ debut: h(26), fin: h(30) }], debut: T0, fin: T1, maintenant: h(10) }), []);
  assert.deepEqual(journeeTarif({ debut: T0, fin: T0, maintenant: T0 }), []);
});

test('une plage de quelques minutes garde un filet visible', () => {
  const j = journeeTarif({ vues: [{ debut: h(2), fin: h(2) + 60e3 }], prevues: null, debut: T0, fin: T1, maintenant: h(10) });
  assert.ok(j.find(s => s.hc).largeur >= 0.4);
});

test('la carte : une seule couleur pour les heures creuses, celle de l’historique ; l’avenir se dit aussi en mots', () => {
  const s = lire('src/views/energiehisto.jsx');
  assert.ok(!s.includes('--o-cold-rgb'), 'le bleu clair des heures creuses est parti');
  assert.ok(s.includes("une(EN.consoJourHc, tr('Heures creuses'), HC)") && !/tr\('Heures creuses'\), 'var/.test(s));
  assert.ok(s.includes("const HC = 'var(--o-ok)';"));
  assert.ok(s.includes("opacity: p.avenir ? 0.4 : 1"));
  assert.ok(s.includes("tr('Plus clair : à venir')"), 'la légende dit ce que veut dire le clair');
  assert.ok(s.includes('role="img"') && s.includes("aria-label={tr('Heures creuses : {plages}'"), 'la barre se lit sans les couleurs');
  // L'avenir vient des plages que la phrase « à partir de » emploie déjà, et seulement quand elle les croit.
  assert.ok(s.includes('prevues: mo ? plagesAutour(eco.plagesJour, Date.now()) : null'));
});
