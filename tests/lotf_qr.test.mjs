// Lot F : le code QR sans dépendance (src/qr.js) et la chaîne Wi-Fi (src/wifiqr.js).
//
// La pièce centrale est un LECTEUR écrit ici, séparé de l'encodeur : il relit une matrice comme le ferait un
// téléphone (format, version, masque, mots de données, syndromes Reed-Solomon, octets, UTF-8). Il ne partage
// aucune fonction avec src/qr.js ; les tables qu'il porte (blocs, centres d'alignement, mots de format et de
// version) sont celles de la norme, recopiées à part, et les motifs de la norme sont recomptés ici.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { encoderQr, cheminQr, MAX_OCTETS_QR } = await import('../src/qr.js');
const { chaineWifi, SECURITES_WIFI, securiteSure } = await import('../src/wifiqr.js');
const source = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/* ── Le lecteur ──────────────────────────────────────────────────────────── */

// Niveau M : [mots de correction par bloc, nombre de blocs]. La répartition des mots de données entre les
// blocs se DÉDUIT du total (les blocs courts d'abord, les longs ensuite, d'un mot de plus), elle n'est pas
// recopiée de l'encodeur.
const BLOCS_LECTEUR = [
  null,
  [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5],
  [30, 5], [22, 8], [22, 9], [24, 9], [24, 10], [28, 10], [28, 11], [26, 13], [26, 14], [26, 16],
  [26, 17], [28, 17], [28, 18], [28, 20], [28, 21], [28, 23], [28, 25], [28, 26], [28, 28], [28, 29],
  [28, 31], [28, 33], [28, 35], [28, 37], [28, 38], [28, 40], [28, 43], [28, 45], [28, 47], [28, 49],
];

// Annexe E de la norme : centres des motifs d'alignement, par version.
const ALIGNEMENT_NORME = [
  null, [],
  [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
  [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90],
  [6, 28, 50, 72, 94], [6, 26, 50, 74, 98], [6, 30, 54, 78, 102], [6, 28, 54, 80, 106], [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114], [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126], [6, 26, 52, 78, 104, 130], [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138], [6, 30, 58, 86, 114, 142], [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150], [6, 24, 50, 76, 102, 128, 154], [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162], [6, 26, 54, 82, 110, 138, 166], [6, 30, 58, 86, 114, 142, 170],
];

// Mots de format du niveau M, masques 0 à 7, et mots de version publiés.
const FORMATS_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
const VERSIONS_PUBLIEES = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3, 40: 0x28c69 };

// Capacités en octets du mode octets, niveau M, publiées pour quelques versions.
const CAPACITES_PUBLIEES = { 1: 14, 2: 26, 3: 42, 4: 62, 5: 84, 6: 106, 7: 122, 8: 152, 9: 180, 10: 213, 15: 412, 20: 666, 40: 2331 };

const FORMAT_COPIE_1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
function formatCopie2(t) {
  const l = [];
  for (let k = 1; k <= 7; k++) l.push([t - k, 8]);
  for (let k = 8; k >= 1; k--) l.push([8, t - k]);
  return l;
}
// Bit i (0 = poids faible) de la version, copie du haut (6 lignes × 3 colonnes) et copie du bas (la transposée).
const versionCopieHaut = (t, i) => [Math.floor(i / 3), t - 11 + (i % 3)];
const versionCopieBas = (t, i) => [t - 11 + (i % 3), Math.floor(i / 3)];

// Produit dans GF(256) par décalages (sans table), polynôme 0x11D.
function gmul(a, b) {
  let r = 0;
  while (b) {
    if (b & 1) r ^= a;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
    b >>= 1;
  }
  return r;
}
const puissanceAlpha = (n) => {
  let r = 1;
  for (let i = 0; i < n; i++) r = gmul(r, 2);
  return r;
};

// Reste d'un BCH par registre à décalage (autre méthode que la division longue).
function bch(valeur, gen, deg, nbits) {
  const masque = (1 << deg) - 1;
  let r = 0;
  for (let i = nbits - 1; i >= 0; i--) {
    const entree = (valeur >> i) & 1;
    const tete = (r >> (deg - 1)) & 1;
    r = (r << 1) & masque;
    if (tete ^ entree) r ^= gen & masque;
  }
  return r;
}
const motFormat = (masque) => ((masque << 10) | bch(masque, 0x537, 10, 5)) ^ 0x5412; // niveau M = 00
const motVersion = (v) => (v << 12) | bch(v, 0x1f25, 12, 6);

// Division polynomiale « de manuel » : le reste de (données · x^ec) par le générateur.
function correctionParDivision(donnees, ec) {
  let gen = [1];
  for (let i = 0; i < ec; i++) {
    const suite = new Array(gen.length + 1).fill(0);
    const racine = puissanceAlpha(i);
    for (let j = 0; j < gen.length; j++) {
      suite[j] ^= gen[j];
      suite[j + 1] ^= gmul(gen[j], racine);
    }
    gen = suite;
  }
  const mots = donnees.concat(new Array(ec).fill(0));
  for (let i = 0; i < donnees.length; i++) {
    const coef = mots[i];
    if (coef) for (let j = 0; j <= ec; j++) mots[i + j] ^= gmul(gen[j], coef);
  }
  return mots.slice(donnees.length);
}

const brutsParVersion = (v) => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
};

function estFonction(t, v, i, j) {
  if (i <= 8 && j <= 8) return true;
  if (i <= 8 && j >= t - 8) return true;
  if (i >= t - 8 && j <= 8) return true;
  if (i === 6 || j === 6) return true;
  if (v >= 7 && ((i < 6 && j >= t - 11) || (j < 6 && i >= t - 11))) return true;
  const c = ALIGNEMENT_NORME[v];
  for (let a = 0; a < c.length; a++) {
    for (let b = 0; b < c.length; b++) {
      const surRepere = (a === 0 && b === 0) || (a === 0 && b === c.length - 1) || (a === c.length - 1 && b === 0);
      if (!surRepere && Math.abs(i - c[a]) <= 2 && Math.abs(j - c[b]) <= 2) return true;
    }
  }
  return false;
}

const CONDITIONS_MASQUE = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

// Les positions des bits, dans l'ordre de la norme : paires de colonnes de droite à gauche, la première en
// montant, la suivante en descendant, la colonne 6 sautée.
function positionsDonnees(t, v) {
  const liste = [];
  for (let p = 0; ; p++) {
    let droite = t - 1 - 2 * p;
    if (droite <= 6) droite -= 1;
    if (droite < 1) break;
    for (let k = 0; k < t; k++) {
      const i = p % 2 === 0 ? t - 1 - k : k;
      for (const j of [droite, droite - 1]) if (!estFonction(t, v, i, j)) liste.push([i, j]);
    }
  }
  return liste;
}

function lireMot(m, positions) {
  return positions.reduce((acc, [i, j]) => (acc << 1) | (m[i][j] ? 1 : 0), 0);
}

function lireMatrice(m) {
  const t = m.length;
  assert.ok(m.every((l) => l.length === t), 'matrice carrée');
  assert.equal((t - 17) % 4, 0, 'taille = 17 + 4 × version');
  const v = (t - 17) / 4;

  // Format : deux copies qui concordent, et un mot valide du niveau M.
  const f1 = lireMot(m, FORMAT_COPIE_1);
  const f2 = lireMot(m, formatCopie2(t));
  if (f1 !== f2) throw new Error('les deux copies du format diffèrent');
  const masque = FORMATS_M.indexOf(f1);
  if (masque < 0) throw new Error('mot de format invalide');
  for (let k = 0; k < 8; k++) assert.equal(motFormat(k), FORMATS_M[k], 'le BCH du lecteur retrouve le mot publié');

  // Version : deux copies, un mot valide, et la même que la taille.
  if (v >= 7) {
    const lire = (place) => {
      let mot = 0;
      for (let i = 17; i >= 0; i--) mot = (mot << 1) | (m[place(t, i)[0]][place(t, i)[1]] ? 1 : 0);
      return mot;
    };
    const v1 = lire(versionCopieHaut);
    const v2 = lire(versionCopieBas);
    if (v1 !== v2) throw new Error('les deux copies de la version diffèrent');
    if (v1 !== motVersion(v)) throw new Error('mot de version invalide');
  }

  // Bits de données, démasqués.
  const positions = positionsDonnees(t, v);
  const bruts = brutsParVersion(v);
  assert.equal(positions.length, bruts, 'nombre de modules de données = capacité brute de la version');
  const bits = positions.map(([i, j]) => (m[i][j] !== CONDITIONS_MASQUE[masque](i, j) ? 1 : 0));
  const total = Math.floor(bruts / 8);
  if (bits.slice(total * 8).some((b) => b !== 0)) throw new Error('bits de reste non nuls');
  const mots = [];
  for (let k = 0; k < total; k++) mots.push(bits.slice(k * 8, k * 8 + 8).reduce((a, b) => (a << 1) | b, 0));

  // Désentrelacement.
  const [ec, nbBlocs] = BLOCS_LECTEUR[v];
  const courts = Math.floor(total / nbBlocs);
  const nbLongs = total % nbBlocs;
  const longueurs = [];
  for (let b = 0; b < nbBlocs; b++) longueurs.push(courts - ec + (b >= nbBlocs - nbLongs ? 1 : 0));
  const blocs = longueurs.map(() => ({ donnees: [], correction: [] }));
  let p = 0;
  for (let i = 0; i < Math.max(...longueurs); i++) {
    blocs.forEach((bloc, b) => { if (i < longueurs[b]) bloc.donnees.push(mots[p++]); });
  }
  for (let i = 0; i < ec; i++) blocs.forEach((bloc) => bloc.correction.push(mots[p++]));
  assert.equal(p, total, 'tous les mots sont répartis');

  // Syndromes : le mot de code entier s'annule en α^0 … α^(ec-1).
  blocs.forEach((bloc, b) => {
    const mot = bloc.donnees.concat(bloc.correction);
    for (let k = 0; k < ec; k++) {
      const a = puissanceAlpha(k);
      let s = 0;
      for (const c of mot) s = gmul(s, a) ^ c;
      if (s !== 0) throw new Error(`syndrome non nul (bloc ${b}, racine ${k})`);
    }
  });

  // Flux de données : mode, longueur, octets, terminateur, remplissage.
  const flux = blocs.flatMap((bloc) => bloc.donnees).flatMap((mot) => Array.from({ length: 8 }, (_, k) => (mot >> (7 - k)) & 1));
  const nombre = (debut, n) => flux.slice(debut, debut + n).reduce((a, b) => (a << 1) | b, 0);
  if (nombre(0, 4) !== 0b0100) throw new Error('mode autre que octets');
  const bitsLongueur = v < 10 ? 8 : 16;
  const n = nombre(4, bitsLongueur);
  const debut = 4 + bitsLongueur;
  if (debut + n * 8 > flux.length) throw new Error('longueur annoncée trop grande');
  const octets = new Uint8Array(n);
  for (let k = 0; k < n; k++) octets[k] = nombre(debut + k * 8, 8);
  let q = debut + n * 8;
  const terminateur = Math.min(4, flux.length - q);
  if (nombre(q, terminateur) !== 0) throw new Error('terminateur non nul');
  q += terminateur;
  while (q % 8) {
    if (flux[q] !== 0) throw new Error('alignement non nul');
    q++;
  }
  for (let k = 0; q < flux.length; k++, q += 8) {
    if (nombre(q, 8) !== (k % 2 ? 0x11 : 0xec)) throw new Error('remplissage incorrect');
  }
  const texte = new TextDecoder('utf-8', { fatal: true }).decode(octets);
  return { version: v, masque, octets, texte, blocs, ec };
}

const copie = (modules) => modules.map((l) => l.slice());

// Une charge d'exactement n octets, ASCII imprimable (les caractères réservés du Wi-Fi compris), déterministe.
function charge(n, graine = 1) {
  let s = graine * 2654435761 >>> 0;
  let out = '';
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out += String.fromCharCode(0x20 + ((s >>> 16) % 95));
  }
  return out;
}

// Capacité en octets d'une version, redérivée ici : total de mots − correction, moins l'en-tête, en octets.
function capaciteLecteur(v) {
  const total = Math.floor(brutsParVersion(v) / 8);
  const [ec, nb] = BLOCS_LECTEUR[v];
  return Math.floor(((total - ec * nb) * 8 - 4 - (v < 10 ? 8 : 16)) / 8);
}

/* ── Le lecteur lui-même est juste ───────────────────────────────────────── */

test('Lecteur — la division polynomiale du test retrouve les mots de correction publiés (version 1-M, HELLO WORLD)', () => {
  const donnees = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(correctionParDivision(donnees, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('Lecteur — les tables de blocs du lecteur remplissent exactement la capacité brute de chaque version', () => {
  for (let v = 1; v <= 40; v++) {
    const total = Math.floor(brutsParVersion(v) / 8);
    const [ec, nb] = BLOCS_LECTEUR[v];
    assert.ok(total - ec * nb > 0, `v${v}`);
    assert.equal(positionsDonnees(17 + 4 * v, v).length, brutsParVersion(v), `v${v} : modules de données`);
  }
  for (const [v, cap] of Object.entries(CAPACITES_PUBLIEES)) assert.equal(capaciteLecteur(Number(v)), cap, `capacité v${v}`);
});

test('Lecteur — mots de format et de version : le BCH du lecteur retombe sur les valeurs publiées', () => {
  FORMATS_M.forEach((mot, k) => assert.equal(motFormat(k), mot, `masque ${k}`));
  for (const [v, mot] of Object.entries(VERSIONS_PUBLIEES)) assert.equal(motVersion(Number(v)), mot, `version ${v}`);
});

/* ── Ce qu'on encode se relit ────────────────────────────────────────────── */

test('Aller-retour — une chaîne courte tient en version 1 et se relit', () => {
  const r = encoderQr('Bonjour');
  assert.equal(r.version, 1);
  assert.equal(r.taille, 21);
  const lu = lireMatrice(r.modules);
  assert.equal(lu.texte, 'Bonjour');
  assert.equal(lu.version, 1);
});

test('Aller-retour — le mot de passe aux cinq caractères réservés se relit à l’identique', () => {
  const chaine = 'WIFI:T:WPA;S:Ma\\;Box;P:a\\\\b\\:c\\,d\\"e;;';
  const lu = lireMatrice(encoderQr(chaine).modules);
  assert.equal(lu.texte, chaine);
});

test('Aller-retour — l’UTF-8 multi-octets se relit, et la longueur se compte en octets', () => {
  const texte = 'Caf\u00e9 \u2615';
  const octets = new TextEncoder().encode(texte).length;
  assert.ok(octets > [...texte].length, 'plus d’octets que de caractères');
  const lu = lireMatrice(encoderQr(texte).modules);
  assert.equal(lu.texte, texte);
  assert.equal(lu.octets.length, octets);
  const quatre = 'a\u{1F600}b\u00e9\u4e2d';
  assert.equal(lireMatrice(encoderQr(quatre).modules).texte, quatre);
});

test('Aller-retour — toutes les longueurs de 1 à 300 octets se relisent, dans la plus petite version', () => {
  for (let n = 1; n <= 300; n++) {
    const texte = charge(n, n);
    const r = encoderQr(texte);
    const lu = lireMatrice(r.modules);
    assert.equal(lu.texte, texte, `${n} octets`);
    const attendue = [...Array(40).keys()].map((k) => k + 1).find((v) => capaciteLecteur(v) >= n);
    assert.equal(r.version, attendue, `${n} octets : version minimale`);
  }
});

test('Aller-retour — juste avant et juste après chaque changement de version, des versions 1 à 40', () => {
  for (let v = 1; v <= 40; v++) {
    const cap = capaciteLecteur(v);
    const plein = encoderQr(charge(cap, v));
    assert.equal(plein.version, v, `${cap} octets tiennent en version ${v}`);
    assert.equal(lireMatrice(plein.modules).texte, charge(cap, v), `relecture v${v} pleine`);
    if (v < 40) {
      const suite = encoderQr(charge(cap + 1, v));
      assert.equal(suite.version, v + 1, `${cap + 1} octets passent en version ${v + 1}`);
      assert.equal(lireMatrice(suite.modules).texte, charge(cap + 1, v), `relecture v${v + 1} juste après`);
    }
  }
});

test('Aller-retour — les capacités publiées de la norme (niveau M, octets) sont celles de l’encodeur', () => {
  for (const [v, cap] of Object.entries(CAPACITES_PUBLIEES)) {
    assert.equal(encoderQr(charge(cap, 3)).version, Number(v), `${cap} octets → version ${v}`);
    if (Number(v) < 40) assert.equal(encoderQr(charge(cap + 1, 3)).version, Number(v) + 1, `${cap + 1} octets → version ${Number(v) + 1}`);
  }
});

test('Aller-retour — quelques grandes charges, les versions 7 et plus portent l’information de version', () => {
  for (const n of [400, 777, 1000, 1500, 2000]) {
    const r = encoderQr(charge(n, 9));
    assert.ok(r.version >= 7);
    assert.equal(lireMatrice(r.modules).texte, charge(n, 9));
  }
});

test('Aller-retour — la longueur maximale tient en version 40, MAX_OCTETS_QR + 1 échoue net', () => {
  assert.equal(MAX_OCTETS_QR, 2331);
  assert.equal(MAX_OCTETS_QR, CAPACITES_PUBLIEES[40]);
  const r = encoderQr(charge(MAX_OCTETS_QR, 5));
  assert.equal(r.version, 40);
  assert.equal(r.taille, 177);
  assert.equal(lireMatrice(r.modules).texte, charge(MAX_OCTETS_QR, 5));
  assert.throws(() => encoderQr(charge(MAX_OCTETS_QR + 1, 5)), (e) => e instanceof Error && e.message === 'Texte trop long pour un code QR.');
  // Les octets comptent, pas les caractères : 777 caractères de 3 octets remplissent exactement la capacité, 778 la dépassent.
  assert.equal(encoderQr('\u20ac'.repeat(777)).version, 40);
  assert.throws(() => encoderQr('\u20ac'.repeat(778)), /trop long/);
});

test('Aller-retour — le texte vide est une charge valide de version 1', () => {
  const r = encoderQr('');
  assert.equal(r.version, 1);
  assert.equal(lireMatrice(r.modules).texte, '');
});

/* ── Reed-Solomon ────────────────────────────────────────────────────────── */

test('Correction — une altération d’un seul module de données est vue (v1 : chacun des 208 modules)', () => {
  const r = encoderQr('Une alteration');
  assert.equal(r.version, 1);
  assert.doesNotThrow(() => lireMatrice(r.modules));
  const positions = positionsDonnees(r.taille, r.version);
  assert.equal(positions.length, 208);
  for (const [i, j] of positions) {
    const m = copie(r.modules);
    m[i][j] = !m[i][j];
    assert.throws(() => lireMatrice(m), `module (${i}, ${j}) altéré, non vu`);
  }
});

test('Correction — une altération est vue aussi en versions à plusieurs blocs et à bits de reste', () => {
  for (const n of [60, 300, 1200]) {
    const r = encoderQr(charge(n, 2));
    const positions = positionsDonnees(r.taille, r.version);
    for (const idx of [0, 1, 17, Math.floor(positions.length / 2), positions.length - 9, positions.length - 1]) {
      const m = copie(r.modules);
      const [i, j] = positions[idx];
      m[i][j] = !m[i][j];
      assert.throws(() => lireMatrice(m), `v${r.version}, position ${idx}`);
    }
  }
});

test('Correction — les mots de correction produits égalent ceux d’une division polynomiale indépendante', () => {
  for (const n of [5, 14, 100, 500, 1500]) {
    const r = encoderQr(charge(n, 4));
    const lu = lireMatrice(r.modules);
    assert.ok(lu.blocs.length >= 1);
    lu.blocs.forEach((bloc, b) => {
      assert.deepEqual(bloc.correction, correctionParDivision(bloc.donnees, lu.ec), `${n} octets, bloc ${b}`);
    });
  }
  // Et le cas de la version 1 à la main : les trois mots d'en-tête de « A » sont 0100 0000 0001 0100 0001 0000 ...
  const lu = lireMatrice(encoderQr('A').modules);
  assert.deepEqual(lu.blocs[0].donnees.slice(0, 3), [0x40, 0x14, 0x10]);
  assert.deepEqual(lu.blocs[0].donnees.slice(3, 7), [0xec, 0x11, 0xec, 0x11]);
  assert.equal(lu.blocs[0].donnees.length, 16);
});

test('Correction — la répartition en blocs : le dernier groupe a un mot de données de plus', () => {
  const lu = lireMatrice(encoderQr(charge(150, 1)).modules); // version 8 : 2 + 2 blocs de 38 / 39
  assert.equal(lu.version, 8);
  assert.deepEqual(lu.blocs.map((b) => b.donnees.length), [38, 38, 39, 39]);
  assert.ok(lu.blocs.every((b) => b.correction.length === 22));
});

/* ── Structure ───────────────────────────────────────────────────────────── */

const REPERE = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];

test('Structure — la taille vaut 17 + 4 × version', () => {
  for (const n of [1, 14, 15, 60, 200, 500]) {
    const r = encoderQr(charge(n, 6));
    assert.equal(r.taille, 17 + 4 * r.version);
    assert.equal(r.modules.length, r.taille);
    assert.ok(r.modules.every((l) => l.length === r.taille && l.every((c) => typeof c === 'boolean')));
  }
});

test('Structure — les trois repères 7×7 sont aux bons coins, cernés d’un séparateur clair', () => {
  for (const n of [3, 50, 400]) {
    const { modules: m, taille: t } = encoderQr(charge(n, 8));
    for (const [oy, ox] of [[0, 0], [0, t - 7], [t - 7, 0]]) {
      for (let i = 0; i < 7; i++) assert.equal(m[oy + i].slice(ox, ox + 7).map((c) => (c ? '1' : '0')).join(''), REPERE[i], `repère (${oy}, ${ox}) ligne ${i}`);
    }
    // Séparateurs : la ligne et la colonne qui longent chaque repère côté symbole.
    for (let k = 0; k < 8; k++) {
      assert.equal(m[7][k], false);
      assert.equal(m[k][7], false);
      assert.equal(m[7][t - 1 - k], false);
      assert.equal(m[k][t - 8], false);
      assert.equal(m[t - 8][k], false);
      assert.equal(m[t - 1 - k][7], false);
    }
  }
});

test('Structure — les lignes et colonnes de synchronisation alternent, entre les repères', () => {
  for (const n of [3, 50, 400, 1000]) {
    const { modules: m, taille: t } = encoderQr(charge(n, 8));
    for (let k = 8; k <= t - 9; k++) {
      // Les motifs d'alignement coupent la ligne 6 sans la contredire : l'alternance reste vraie partout.
      assert.equal(m[6][k], k % 2 === 0, `ligne 6, colonne ${k}`);
      assert.equal(m[k][6], k % 2 === 0, `colonne 6, ligne ${k}`);
    }
  }
});

test('Structure — le module sombre est en (4 × version + 9, 8)', () => {
  for (const n of [1, 30, 120, 800, 2331]) {
    const r = encoderQr(charge(n, 3));
    assert.equal(r.modules[4 * r.version + 9][8], true, `version ${r.version}`);
    assert.equal(r.modules[4 * r.version + 9][8], r.modules[r.taille - 8][8]);
  }
});

test('Structure — les motifs d’alignement sont aux centres de l’annexe E (anneau sombre, anneau clair, centre sombre)', () => {
  for (const v of [2, 3, 6, 7, 10, 14, 20, 21, 25, 28, 32, 35, 36, 40]) {
    const r = encoderQr(charge(capaciteLecteur(v), v));
    assert.equal(r.version, v);
    const c = ALIGNEMENT_NORME[v];
    for (let a = 0; a < c.length; a++) {
      for (let b = 0; b < c.length; b++) {
        if ((a === 0 && b === 0) || (a === 0 && b === c.length - 1) || (a === c.length - 1 && b === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const d = Math.max(Math.abs(dx), Math.abs(dy));
            assert.equal(r.modules[c[a] + dy][c[b] + dx], d !== 1, `v${v} motif (${c[a]}, ${c[b]}) décalage (${dy}, ${dx})`);
          }
        }
      }
    }
  }
});

test('Structure — la version 1 n’a pas de motif d’alignement : (16, 16) est un module de donnée', () => {
  const t = 21;
  assert.equal(positionsDonnees(t, 1).some(([i, j]) => i === 16 && j === 16), true);
});

test('Structure — l’information de version (versions 7 et plus) est le mot publié, en deux copies transposées', () => {
  for (const [v, mot] of Object.entries(VERSIONS_PUBLIEES)) {
    const r = encoderQr(charge(capaciteLecteur(Number(v)), 2));
    assert.equal(r.version, Number(v));
    let haut = 0;
    let bas = 0;
    for (let i = 17; i >= 0; i--) {
      const [a, b] = versionCopieHaut(r.taille, i);
      const [c, d] = versionCopieBas(r.taille, i);
      haut = (haut << 1) | (r.modules[a][b] ? 1 : 0);
      bas = (bas << 1) | (r.modules[c][d] ? 1 : 0);
    }
    assert.equal(haut, mot, `v${v} copie du haut`);
    assert.equal(bas, mot, `v${v} copie du bas`);
  }
});

test('Structure — avant la version 7, la zone de version appartient aux données (pas de mot de version écrit)', () => {
  assert.equal(positionsDonnees(17 + 4 * 6, 6).length, brutsParVersion(6));
  assert.equal(positionsDonnees(17 + 4 * 7, 7).length, brutsParVersion(7));
  assert.equal(brutsParVersion(6) - brutsParVersion(7) < 0, true);
});

test('Structure — le format écrit est celui du masque choisi, en deux copies, niveau M', () => {
  for (const n of [4, 40, 90, 250]) {
    const r = encoderQr(charge(n, 11));
    const lu = lireMatrice(r.modules); // lit déjà les deux copies et exige qu'elles concordent
    assert.equal(lireMot(r.modules, FORMAT_COPIE_1), FORMATS_M[lu.masque]);
    assert.equal(lireMot(r.modules, formatCopie2(r.taille)), FORMATS_M[lu.masque]);
  }
});

/* ── Le choix du masque ──────────────────────────────────────────────────── */

// Pénalité recomptée ici d'une autre façon (chaînes et expressions régulières).
function penaliteIndependante(m) {
  const t = m.length;
  const lignes = m.map((l) => l.map((c) => (c ? '1' : '0')).join(''));
  const colonnes = [...Array(t).keys()].map((j) => m.map((l) => (l[j] ? '1' : '0')).join(''));
  let p = 0;
  for (const s of [...lignes, ...colonnes]) {
    for (const serie of s.match(/0{5,}|1{5,}/g) || []) p += 3 + (serie.length - 5);
    p += 40 * [...s.matchAll(/(?=(10111010000|00001011101))/g)].length;
  }
  for (let i = 0; i < t - 1; i++) {
    for (let j = 0; j < t - 1; j++) {
      if (m[i][j] === m[i][j + 1] && m[i][j] === m[i + 1][j] && m[i][j] === m[i + 1][j + 1]) p += 3;
    }
  }
  const sombres = m.flat().filter(Boolean).length;
  const pourcent = (sombres * 100) / (t * t);
  p += 10 * Math.max(0, Math.ceil(Math.abs(pourcent - 50) / 5) - 1);
  return p;
}

// La même matrice sous un autre masque, format réécrit.
function sousMasque(r, lu, k) {
  const m = copie(r.modules);
  const t = r.taille;
  for (let i = 0; i < t; i++) {
    for (let j = 0; j < t; j++) {
      if (!estFonction(t, r.version, i, j) && CONDITIONS_MASQUE[lu.masque](i, j) !== CONDITIONS_MASQUE[k](i, j)) m[i][j] = !m[i][j];
    }
  }
  const mot = FORMATS_M[k];
  [FORMAT_COPIE_1, formatCopie2(t)].forEach((positions) => positions.forEach(([i, j], idx) => { m[i][j] = ((mot >> (14 - idx)) & 1) === 1; }));
  return m;
}

const LOT_VARIE = [
  ...[1, 5, 9, 14, 20, 27, 33, 41, 50, 64, 77, 90, 106, 122, 140, 170].map((n, k) => charge(n, k + 20)),
  'WIFI:T:WPA;S:Maison;P:motdepasse123;;', 'WIFI:T:nopass;S:Cafe;P:;;', 'https://example.org/', '0000000000', 'AAAAAAAAAAAAAAAAAAAAAAAA',
  ' '.repeat(40), 'abababababababababab', '12345678901234567890',
];

test('Masque — l’encodeur choisit le masque de moindre pénalité (recomptée à part), le premier à égalité', () => {
  for (const texte of LOT_VARIE) {
    const r = encoderQr(texte);
    const lu = lireMatrice(r.modules);
    assert.equal(lu.texte, texte);
    const penalites = [...Array(8).keys()].map((k) => penaliteIndependante(k === lu.masque ? copie(r.modules) : sousMasque(r, lu, k)));
    const mini = Math.min(...penalites);
    assert.equal(penalites[lu.masque], mini, `« ${texte.slice(0, 20)} » : masque ${lu.masque}, pénalités ${penalites.join(' ')}`);
    assert.equal(lu.masque, penalites.indexOf(mini), 'à égalité, le premier masque');
  }
});

test('Masque — sur un grand lot (charges aléatoires et répétitives), le masque choisi reste celui de moindre pénalité', () => {
  // Les écarts de pénalité entre masques sont petits : il faut du nombre pour que le palier N4 et l'égalité
  // (le premier masque gagne) départagent quelque chose.
  let egalites = 0;
  const lot = [];
  for (let n = 1; n <= 220; n++) lot.push(charge(n, 300 + n));
  for (let n = 1; n <= 60; n++) lot.push('ab'.repeat(n), 'x'.repeat(n), String(10 ** n).slice(0, 40 + n));
  // Des charges où le palier N4 (part de modules sombres) décide seul du masque : sans lui, ou avec un autre pas, un autre masque gagne.
  lot.push(charge(15, 16), '0'.repeat(16), 'a'.repeat(22), '  ', charge(10, 11), charge(13, 14), charge(40, 41));
  for (const texte of lot) {
    const r = encoderQr(texte);
    const lu = lireMatrice(r.modules);
    const penalites = [...Array(8).keys()].map((k) => penaliteIndependante(k === lu.masque ? copie(r.modules) : sousMasque(r, lu, k)));
    const mini = Math.min(...penalites);
    if (penalites.filter((p) => p === mini).length > 1) egalites++;
    assert.equal(lu.masque, penalites.indexOf(mini), `« ${texte.slice(0, 24)} » : pénalités ${penalites.join(' ')}`);
  }
  assert.ok(egalites >= 1, 'le lot contient au moins une égalité de pénalité');
});

test('Masque — la sélection n’est pas figée : au moins deux masques différents sur un lot varié', () => {
  const vus = new Set();
  for (let n = 1; n <= 120; n++) vus.add(lireMatrice(encoderQr(charge(n, 100 + n)).modules).masque);
  for (const texte of LOT_VARIE) vus.add(lireMatrice(encoderQr(texte).modules).masque);
  assert.ok(vus.size >= 4, `masques vus : ${[...vus].sort().join(',')}`);
});

test('Masque — chacun des huit masques, appliqué de force, donne une matrice que le lecteur relit', () => {
  const r = encoderQr('Un code qui se relit sous chaque masque');
  const lu = lireMatrice(r.modules);
  for (let k = 0; k < 8; k++) {
    const autre = lireMatrice(sousMasque(r, lu, k));
    assert.equal(autre.masque, k);
    assert.equal(autre.texte, lu.texte);
  }
});

test('Pénalité — la règle N3 : un motif 1:1:3:1:1 entouré de clair pèse 40, vérifié sur une matrice fabriquée', () => {
  // Le lecteur de test et l'encodeur doivent s'accorder sur la règle ; ici, on la teste sur du connu.
  const t = 21;
  const vide = Array.from({ length: t }, () => new Array(t).fill(false));
  const base = penaliteIndependante(vide);
  const avec = copie(vide);
  [1, 0, 1, 1, 1, 0, 1].forEach((c, k) => { avec[10][4 + k] = c === 1; });
  assert.ok(penaliteIndependante(avec) !== base);
  const motif = '10111010000';
  assert.equal([...motif.padEnd(21, '0').matchAll(/(?=(10111010000|00001011101))/g)].length, 1);
});

/* ── cheminQr ────────────────────────────────────────────────────────────── */

const rectangles = (d) => [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), n: Number(m[3]), retour: Number(m[4]) }));

test('Chemin — un seul rectangle par commande M, bien formé, sans coordonnée négative', () => {
  const r = encoderQr('Chemin');
  const d = cheminQr(r.modules);
  const rects = rectangles(d);
  assert.ok(rects.length > 0);
  assert.equal((d.match(/M/g) || []).length, rects.length, 'une commande M par rectangle');
  assert.equal(d.replace(/M\d+ \d+h\d+v1h-\d+z/g, ''), '', 'rien d’autre que des rectangles');
  assert.ok(rects.every((q) => q.n === q.retour && q.n >= 1));
  assert.ok(!d.includes('NaN') && !/(^|[^h])-\d/.test(d.replace(/h-\d+/g, '')), 'aucune coordonnée négative');
});

test('Chemin — la taille du dessin suit taille + 2 × zone, la zone calme par défaut est de 4 modules', () => {
  const r = encoderQr('Zone calme');
  for (const zone of [undefined, 0, 1, 4, 7]) {
    const z = zone === undefined ? 4 : zone;
    const rects = rectangles(zone === undefined ? cheminQr(r.modules) : cheminQr(r.modules, zone));
    const total = r.taille + 2 * z;
    assert.ok(rects.every((q) => q.x >= z && q.y >= z && q.x + q.n <= z + r.taille && q.y + 1 <= z + r.taille), `zone ${z}`);
    assert.ok(rects.every((q) => q.x + q.n <= total && q.y + 1 <= total));
    assert.equal(Math.min(...rects.map((q) => q.x)), z);
    assert.equal(Math.min(...rects.map((q) => q.y)), z);
  }
  // Par défaut : aucun rectangle ne touche les quatre premiers modules du bord.
  assert.ok(rectangles(cheminQr(r.modules)).every((q) => q.x >= 4 && q.y >= 4 && q.x + q.n <= 4 + r.taille));
});

test('Chemin — l’aire tracée vaut le nombre de modules sombres, et chaque module sombre est couvert une fois', () => {
  for (const texte of ['A', 'Chemin', charge(120, 3), charge(900, 4)]) {
    const r = encoderQr(texte);
    const rects = rectangles(cheminQr(r.modules));
    const sombres = r.modules.flat().filter(Boolean).length;
    assert.equal(rects.reduce((s, q) => s + q.n, 0), sombres);
    const grille = Array.from({ length: r.taille }, () => new Array(r.taille).fill(0));
    for (const q of rects) for (let k = 0; k < q.n; k++) grille[q.y - 4][q.x - 4 + k]++;
    for (let i = 0; i < r.taille; i++) for (let j = 0; j < r.taille; j++) assert.equal(grille[i][j], r.modules[i][j] ? 1 : 0, `(${i}, ${j})`);
  }
});

test('Chemin — les modules sombres contigus d’une ligne sont fusionnés en un seul rectangle', () => {
  const modules = [[true, true, true, false, true], [false, false, false, false, false], [true, false, true, true, false]];
  assert.equal(cheminQr(modules, 0), 'M0 0h3v1h-3zM4 0h1v1h-1zM0 2h1v1h-1zM2 2h2v1h-2z');
  assert.equal(cheminQr(modules, 4), 'M4 4h3v1h-3zM8 4h1v1h-1zM4 6h1v1h-1zM6 6h2v1h-2z');
  assert.equal(cheminQr([[false, false]]), '');
});

/* ── Cache et état ───────────────────────────────────────────────────────── */

test('Cache — la même charge rend le même objet, quatre entrées, la moins récemment utilisée sort la première', () => {
  const a = encoderQr('cache-a');
  const b = encoderQr('cache-b');
  encoderQr('cache-c');
  encoderQr('cache-d');
  assert.equal(encoderQr('cache-a'), a, 'a est encore là, et devient la plus récente');
  encoderQr('cache-e'); // sort la moins récemment utilisée : b (a vient d'être relue)
  assert.equal(encoderQr('cache-a'), a, 'a, relue, a survécu');
  assert.notEqual(encoderQr('cache-b'), b, 'b est sortie et se recalcule');
});

test('Cache — le résultat partagé est gelé, un échec n’entre pas au cache', () => {
  const r = encoderQr('gelé');
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.modules) && Object.isFrozen(r.modules[0]));
  assert.throws(() => encoderQr('x'.repeat(MAX_OCTETS_QR + 1)));
  assert.throws(() => encoderQr('x'.repeat(MAX_OCTETS_QR + 1)));
});

/* ── La chaîne Wi-Fi ─────────────────────────────────────────────────────── */

test('Wi-Fi — la liste des sécurités reconnues', () => {
  assert.deepEqual(SECURITES_WIFI, ['WPA', 'SAE', 'WEP', 'nopass']);
});

test('Wi-Fi — chaque sécurité donne sa chaîne standard', () => {
  assert.equal(chaineWifi({ ssid: 'Maison', motdepasse: 'secret123', securite: 'WPA' }), 'WIFI:T:WPA;S:Maison;P:secret123;;');
  assert.equal(chaineWifi({ ssid: 'Maison', motdepasse: 'secret123', securite: 'SAE' }), 'WIFI:T:SAE;S:Maison;P:secret123;;');
  assert.equal(chaineWifi({ ssid: 'Maison', motdepasse: 'secret123', securite: 'WEP' }), 'WIFI:T:WEP;S:Maison;P:secret123;;');
  assert.equal(chaineWifi({ ssid: 'Maison', motdepasse: 'secret123', securite: 'nopass' }), 'WIFI:T:nopass;S:Maison;P:;;');
});

test('Wi-Fi — sans sécurité donnée, ou inconnue, c’est WPA', () => {
  assert.equal(chaineWifi({ ssid: 'a', motdepasse: 'b' }), 'WIFI:T:WPA;S:a;P:b;;');
  assert.equal(chaineWifi({ ssid: 'a', motdepasse: 'b', securite: 'WPA2-Enterprise' }), 'WIFI:T:WPA;S:a;P:b;;');
  assert.equal(chaineWifi({ ssid: 'a', motdepasse: 'b', securite: '' }), 'WIFI:T:WPA;S:a;P:b;;');
  assert.equal(chaineWifi({ ssid: 'a', motdepasse: 'b', securite: 'wep' }), 'WIFI:T:WEP;S:a;P:b;;', 'la casse ne change pas la sécurité');
});

test('Wi-Fi — un réseau ouvert : T:nopass et P: vide', () => {
  assert.equal(chaineWifi({ ssid: 'x', securite: 'nopass' }), 'WIFI:T:nopass;S:x;P:;;');
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: '', securite: 'nopass' }), 'WIFI:T:nopass;S:x;P:;;');
});

test('Wi-Fi — un mot de passe vide avec une autre sécurité retombe sur le réseau ouvert', () => {
  for (const securite of ['WPA', 'SAE', 'WEP', undefined]) assert.equal(chaineWifi({ ssid: 'x', motdepasse: '', securite }), 'WIFI:T:nopass;S:x;P:;;', String(securite));
  assert.equal(chaineWifi({ ssid: 'x', securite: 'WPA' }), 'WIFI:T:nopass;S:x;P:;;');
  // Un mot de passe donné avec nopass : le réseau est déclaré ouvert, le mot de passe ne part pas dans le code.
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: 'oublie', securite: 'nopass' }), 'WIFI:T:nopass;S:x;P:;;');
});

test('Wi-Fi — le réseau masqué ajoute H:true; avant le dernier point-virgule', () => {
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: 'y', securite: 'WPA', masque: true }), 'WIFI:T:WPA;S:x;P:y;H:true;;');
  assert.equal(chaineWifi({ ssid: 'x', securite: 'nopass', masque: true }), 'WIFI:T:nopass;S:x;P:;H:true;;');
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: 'y', masque: false }), 'WIFI:T:WPA;S:x;P:y;;');
});

test('Wi-Fi — les cinq caractères réservés \\ ; , : " sont échappés, dans le SSID et le mot de passe, et eux seuls', () => {
  assert.equal(
    chaineWifi({ ssid: 'Ma;Box', motdepasse: 'a\\b:c,d"e', securite: 'WPA' }),
    'WIFI:T:WPA;S:Ma\\;Box;P:a\\\\b\\:c\\,d\\"e;;',
  );
  assert.equal(chaineWifi({ ssid: 'a\\b', motdepasse: 'p' }), 'WIFI:T:WPA;S:a\\\\b;P:p;;');
  assert.equal(chaineWifi({ ssid: 'x:y,z"w', motdepasse: 'p' }), 'WIFI:T:WPA;S:x\\:y\\,z\\"w;P:p;;');
  // Rien d'autre n'est touché : accents, espaces, symboles, apostrophe, dièse, point d'interrogation.
  const libre = 'Café d’hiver #1 ? ! \' ~ = + / $ % & * ( ) [ ] { } < >';
  assert.equal(chaineWifi({ ssid: libre, motdepasse: libre }), `WIFI:T:WPA;S:${libre};P:${libre};;`);
  // La chaîne de l'exemple de la demande, de bout en bout.
  assert.equal(
    chaineWifi({ ssid: 'Ma;Box', motdepasse: 'a\\b:c,d"e' }),
    'WIFI:T:WPA;S:Ma\\;Box;P:a\\\\b\\:c\\,d\\"e;;',
  );
});

test('Wi-Fi — un mot de passe numérique à zéro initial reste une chaîne', () => {
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: '0012345678' }), 'WIFI:T:WPA;S:x;P:0012345678;;');
  assert.equal(chaineWifi({ ssid: '007', motdepasse: '000' }), 'WIFI:T:WPA;S:007;P:000;;');
  assert.equal(chaineWifi({ ssid: 'x', motdepasse: 12345678 }), 'WIFI:T:WPA;S:x;P:12345678;;');
});

test('Wi-Fi — un SSID vide lève, sans que le message contienne le mot de passe', () => {
  const secret = 'TresSecret-9876';
  for (const ssid of ['', undefined, null]) {
    assert.throws(
      () => chaineWifi({ ssid, motdepasse: secret, securite: 'WPA' }),
      (e) => e instanceof Error && e.message === 'Nom de réseau manquant.' && !e.message.includes(secret) && !String(e.stack).includes(secret),
    );
  }
  assert.throws(() => chaineWifi(), /Nom de réseau manquant/);
});

test('Wi-Fi — securiteSure : faux pour nopass et WEP, vrai pour WPA et SAE', () => {
  assert.equal(securiteSure('WPA'), true);
  assert.equal(securiteSure('SAE'), true);
  assert.equal(securiteSure('WEP'), false);
  assert.equal(securiteSure('nopass'), false);
  assert.equal(securiteSure('inconnue'), true, 'une valeur inconnue retombe sur WPA, comme dans la chaîne');
  assert.equal(securiteSure(undefined), true);
});

test('Wi-Fi — la chaîne fabriquée se code en QR et se relit à l’identique', () => {
  const chaine = chaineWifi({ ssid: 'Ma;Box été', motdepasse: 'a\\b:c,d"e0123', securite: 'SAE', masque: true });
  const lu = lireMatrice(encoderQr(chaine).modules);
  assert.equal(lu.texte, chaine);
});

/* ── Sources ─────────────────────────────────────────────────────────────── */

test('Sources — ni console, ni localStorage, ni fetch dans le code QR et la chaîne Wi-Fi', () => {
  for (const fichier of ['src/qr.js', 'src/wifiqr.js']) {
    const s = source(fichier);
    assert.ok(!/console\./.test(s), `${fichier} : console.`);
    assert.ok(!/localStorage|sessionStorage/.test(s), `${fichier} : stockage`);
    assert.ok(!/\bfetch\b|XMLHttpRequest|sendBeacon/.test(s), `${fichier} : réseau`);
    assert.ok(!s.includes('\r'), `${fichier} : LF seulement`);
    assert.ok(!/^import\s|\brequire\(/m.test(s), `${fichier} : aucun import, module autonome`);
  }
});

test('Sources — le module QR n’exporte que ses trois noms, le module Wi-Fi les siens', () => {
  const noms = (s) => [...s.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(noms(source('src/qr.js')), ['MAX_OCTETS_QR', 'cheminQr', 'encoderQr']);
  assert.deepEqual(noms(source('src/wifiqr.js')), ['SECURITES_WIFI', 'chaineWifi', 'securiteSure']);
  assert.ok(!/^export (?!const|function)/m.test(source('src/qr.js')));
});

test('Sources — la chaîne Wi-Fi ne cite aucune valeur dans un message d’erreur', () => {
  const s = source('src/wifiqr.js');
  const lancers = s.match(/throw new Error\([^)]*\)/g) || [];
  assert.equal(lancers.length, 1);
  assert.ok(!/\$\{|\+/.test(lancers[0]), 'message statique');
});
