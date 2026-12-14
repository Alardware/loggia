/* ── Code QR : un encodeur, sans dépendance ──────────────────────────────────
 *
 * Écrit d'après la norme ISO/IEC 18004, et rien d'autre. Un seul chemin, voulu
 * étroit : mode octets (le texte part en UTF-8), niveau de correction M, versions
 * 1 à 40, toujours la PLUS PETITE qui contient la charge. Pas de mode numérique
 * ni alphanumérique, pas d'ECI, pas de Kanji : une chaîne Wi-Fi tient dans les
 * octets, et chaque mode de moins est une table de moins à garder juste.
 *
 * Module pur — ni React ni navigateur — pour que les tests l'exécutent pour de
 * vrai : un lecteur écrit à part, dans les tests, relit la matrice (format,
 * version, masque, syndromes Reed-Solomon, octets) au lieu de relire ce texte.
 *
 * Chargé à la demande par la feuille qui l'affiche, jamais au démarrage : ces
 * tables pèsent, et personne n'ouvre ce code QR à chaque lancement.
 */

/* ── Niveau M, version par version ───────────────────────────────────────────
 *
 * [mots de correction PAR bloc, blocs du groupe 1, mots de données par bloc du
 * groupe 1, blocs du groupe 2, mots de données par bloc du groupe 2]. Le groupe 2
 * a toujours un mot de données de plus que le groupe 1 : la charge ne se divise
 * pas en parts égales, la norme met les blocs longs en dernier.
 *
 * Contrôle de cohérence (refait à chaque encodage, et par les tests) : le total
 * des mots, données plus correction, vaut la capacité brute de la version,
 * calculée plus bas par `modulesBruts`, qui ne dépend d'aucune de ces lignes. */
const BLOCS_M = [
  null,
  [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
  [30, 1, 50, 4, 51], [22, 6, 36, 2, 37], [22, 8, 37, 1, 38], [24, 4, 40, 5, 41], [24, 5, 41, 5, 42],
  [28, 7, 45, 3, 46], [28, 10, 46, 1, 47], [26, 9, 43, 4, 44], [26, 3, 44, 11, 45], [26, 3, 41, 13, 42],
  [26, 17, 42, 0, 0], [28, 17, 46, 0, 0], [28, 4, 47, 14, 48], [28, 6, 45, 14, 46], [28, 8, 47, 13, 48],
  [28, 19, 46, 4, 47], [28, 22, 45, 3, 46], [28, 3, 45, 23, 46], [28, 21, 45, 7, 46], [28, 19, 47, 10, 48],
  [28, 2, 46, 29, 47], [28, 10, 46, 23, 47], [28, 14, 46, 21, 47], [28, 14, 46, 23, 47], [28, 12, 47, 26, 48],
  [28, 6, 47, 34, 48], [28, 29, 46, 14, 47], [28, 13, 46, 32, 47], [28, 40, 47, 7, 48], [28, 18, 47, 31, 48],
];

const motsDonnees = (v) => BLOCS_M[v][1] * BLOCS_M[v][2] + BLOCS_M[v][3] * BLOCS_M[v][4];

/* Combien de bits la charge consomme avant ses octets : l'indicateur de mode
 * (4) et celui de longueur, sur 8 bits jusqu'à la version 9, sur 16 ensuite. */
const bitsEntete = (v) => 4 + (v < 10 ? 8 : 16);

const capaciteOctets = (v) => Math.floor((motsDonnees(v) * 8 - bitsEntete(v)) / 8);

/* Le plus grand texte qu'un code QR de cette maison sait porter : version 40. */
export const MAX_OCTETS_QR = capaciteOctets(40);

/* ── Géométrie d'une version ─────────────────────────────────────────────────
 *
 * Les modules qui portent des bits (données et correction), une fois retirés les
 * motifs de repérage, de synchronisation, d'alignement et les zones de format et
 * de version. Une formule, pas une table : elle sert de témoin aux tables
 * ci-dessus. */
function modulesBruts(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}

/* Centres des motifs d'alignement, sur un seul axe (la grille est le produit de
 * la liste par elle-même). Le premier est à 6, le dernier à 7 modules du bord ;
 * entre les deux, un pas pair, le plus petit qui rattrape l'écart. La version 32
 * est l'exception de la norme : 26 au lieu de 28. */
function centresAlignement(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const dernier = 4 * v + 10;
  const pas = v === 32 ? 26 : Math.ceil((dernier - 6) / (2 * (n - 1))) * 2;
  const centres = [6];
  for (let k = n - 2; k >= 0; k--) centres.push(dernier - k * pas);
  return centres;
}

/* ── Arithmétique de Reed-Solomon, sur GF(256), polynôme primitif 0x11D ────── */
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  // Doublée, pour qu'un produit de logarithmes n'ait pas à se réduire.
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/* (x - α^0)(x - α^1)…(x - α^(deg-1)), coefficient de tête d'abord. En
 * caractéristique 2, moins et plus sont le même signe. */
function generateur(deg) {
  let g = [1];
  for (let i = 0; i < deg; i++) {
    const suite = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      suite[j] ^= g[j];
      suite[j + 1] ^= mul(g[j], EXP[i]);
    }
    g = suite;
  }
  return g;
}

/* Le reste de (données · x^deg) par le générateur : les mots de correction. */
function motsCorrection(donnees, gen) {
  const deg = gen.length - 1;
  const reste = new Array(deg).fill(0);
  for (const octet of donnees) {
    const f = octet ^ reste.shift();
    reste.push(0);
    if (f) for (let i = 0; i < deg; i++) reste[i] ^= mul(gen[i + 1], f);
  }
  return reste;
}

/* Reste d'une division polynomiale sur GF(2), pour les codes BCH du format et de
 * la version : `donnee` décalée de `deg` bits, divisée par `gen` (de degré `deg`). */
function resteBch(donnee, gen, deg) {
  let r = donnee << deg;
  for (let i = 31 - Math.clz32(r); i >= deg; i--) {
    if ((r >>> i) & 1) r ^= gen << (i - deg);
  }
  return r;
}

/* ── Du texte aux mots entrelacés ────────────────────────────────────────── */
function fluxDonnees(octets, v) {
  const bits = [];
  const pousser = (valeur, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((valeur >>> i) & 1);
  };
  pousser(0b0100, 4); // mode octets
  pousser(octets.length, v < 10 ? 8 : 16);
  for (const o of octets) pousser(o, 8);
  const capacite = motsDonnees(v) * 8;
  // Terminateur : jusqu'à quatre zéros, moins s'il ne reste pas la place.
  pousser(0, Math.min(4, capacite - bits.length));
  while (bits.length % 8) bits.push(0);
  // Remplissage : 11101100 et 00010001 en alternance, jamais autre chose.
  for (let k = 0; bits.length < capacite; k++) pousser(k % 2 ? 0x11 : 0xec, 8);
  const mots = [];
  for (let i = 0; i < bits.length; i += 8) {
    let m = 0;
    for (let j = 0; j < 8; j++) m = (m << 1) | bits[i + j];
    mots.push(m);
  }
  return mots;
}

/* Coupe en blocs, calcule la correction de chacun, puis entrelace : un mot de
 * données de chaque bloc à tour de rôle (les blocs courts s'arrêtent avant les
 * longs), puis un mot de correction de chaque bloc à tour de rôle. Ainsi une
 * tache sur le code n'abîme qu'un mot de chaque bloc, pas un bloc entier. */
function entrelacer(mots, v) {
  const [ec, g1, d1, g2, d2] = BLOCS_M[v];
  const gen = generateur(ec);
  const blocs = [];
  let pos = 0;
  for (let b = 0; b < g1 + g2; b++) {
    const taille = b < g1 ? d1 : d2;
    const donnees = mots.slice(pos, pos + taille);
    pos += taille;
    blocs.push({ donnees, correction: motsCorrection(donnees, gen) });
  }
  const sortie = [];
  const plusLong = g2 ? d2 : d1;
  for (let i = 0; i < plusLong; i++) for (const b of blocs) if (i < b.donnees.length) sortie.push(b.donnees[i]);
  for (let i = 0; i < ec; i++) for (const b of blocs) sortie.push(b.correction[i]);
  return sortie;
}

/* ── La matrice ──────────────────────────────────────────────────────────── */

/* Les quinze bits d'information de format : niveau M (00) et masque, puis leur
 * BCH (15,5), le tout combiné au masque 0x5412 pour qu'un format ne soit jamais
 * tout à zéro. */
function bitsFormat(masque) {
  return ((masque << 10) | resteBch(masque, 0x537, 10)) ^ 0x5412;
}

/* Les dix-huit bits d'information de version (versions 7 et plus) : la version
 * sur six bits, puis son BCH (18,6). */
const bitsVersion = (v) => (v << 12) | resteBch(v, 0x1f25, 12);

/* Écrit le format, en deux copies : autour du repère en haut à gauche, puis le
 * long du bord bas du repère en bas à gauche et du bord gauche du repère en haut à
 * droite. `poser(x, y, sombre)` ; x est la colonne, y la ligne. */
function ecrireFormat(poser, t, masque) {
  const f = bitsFormat(masque);
  const bit = (i) => ((f >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) poser(8, i, bit(i));
  poser(8, 7, bit(6));
  poser(8, 8, bit(7));
  poser(7, 8, bit(8));
  for (let i = 9; i <= 14; i++) poser(14 - i, 8, bit(i));
  for (let i = 0; i <= 7; i++) poser(t - 1 - i, 8, bit(i));
  for (let i = 8; i <= 14; i++) poser(8, t - 15 + i, bit(i));
}

function ecrireVersion(poser, t, v) {
  const info = bitsVersion(v);
  for (let i = 0; i < 18; i++) {
    const sombre = ((info >>> i) & 1) === 1;
    const a = t - 11 + (i % 3);
    const b = Math.floor(i / 3);
    poser(a, b, sombre);
    poser(b, a, sombre);
  }
}

/* Les huit masques. `i` est la ligne, `j` la colonne ; un module de donnée est
 * inversé quand la condition est vraie. */
const MASQUES = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

/* Pénalité d'une ligne (ou d'une colonne, passée en ligne) : les règles N1 (série
 * de cinq modules ou plus, de la même couleur) et N3 (le motif 1:1:3:1:1 des
 * repères, flanqué de quatre modules clairs d'un côté ou de l'autre : un lecteur
 * le prendrait pour un repère). Les fenêtres se cherchent dans le symbole : la
 * zone calme n'est pas comptée. */
const MOTIF_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const MOTIF_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
function penaliteLigne(ligne, t) {
  let p = 0;
  let serie = 1;
  for (let i = 1; i < t; i++) {
    if (ligne[i] === ligne[i - 1]) {
      serie++;
    } else {
      if (serie >= 5) p += serie - 2; // 3 + (longueur - 5)
      serie = 1;
    }
  }
  if (serie >= 5) p += serie - 2;
  for (let s = 0; s + 11 <= t; s++) {
    let a = true;
    let b = true;
    for (let k = 0; k < 11 && (a || b); k++) {
      if (ligne[s + k] !== MOTIF_A[k]) a = false;
      if (ligne[s + k] !== MOTIF_B[k]) b = false;
    }
    if (a) p += 40;
    if (b) p += 40;
  }
  return p;
}

function penalite(m, t) {
  let p = 0;
  let sombres = 0;
  for (let y = 0; y < t; y++) {
    p += penaliteLigne(m[y], t);
    const colonne = new Uint8Array(t);
    for (let x = 0; x < t; x++) {
      colonne[x] = m[x][y];
      sombres += m[y][x];
    }
    p += penaliteLigne(colonne, t);
  }
  // N2 : chaque bloc de 2×2 modules de la même couleur.
  for (let y = 0; y < t - 1; y++) {
    for (let x = 0; x < t - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
  }
  // N4 : l'écart de la part de modules sombres à 50 %, par paliers de 5 points.
  const total = t * t;
  const ecart = Math.abs(sombres * 20 - total * 10);
  p += 10 * Math.max(0, Math.ceil(ecart / total) - 1);
  return p;
}

function construire(mots, v) {
  const t = 17 + 4 * v;
  const m = Array.from({ length: t }, () => new Uint8Array(t));
  const fonction = Array.from({ length: t }, () => new Uint8Array(t));
  const poser = (x, y, sombre) => {
    m[y][x] = sombre ? 1 : 0;
    fonction[y][x] = 1;
  };

  // Synchronisation d'abord : les repères, posés ensuite, la recouvrent à leurs coins.
  for (let i = 0; i < t; i++) {
    poser(6, i, i % 2 === 0);
    poser(i, 6, i % 2 === 0);
  }
  // Repères 7×7 et leur séparateur clair d'un module (la distance 4 au centre).
  for (const [cx, cy] of [[0, 0], [t - 7, 0], [0, t - 7]]) {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= t || y >= t) continue;
        const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        poser(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Alignement : toutes les paires de centres, sauf celles qui tombent sur un repère.
  const centres = centresAlignement(v);
  const dernier = centres.length - 1;
  for (let a = 0; a <= dernier; a++) {
    for (let b = 0; b <= dernier; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === dernier) || (a === dernier && b === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) poser(centres[b] + dx, centres[a] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Zones réservées : le format, la version, et le module sombre en (4v + 9, 8).
  ecrireFormat(poser, t, 0);
  if (v >= 7) ecrireVersion(poser, t, v);
  poser(8, 4 * v + 9, true);

  // Placement en zigzag : par paires de colonnes, de droite à gauche, en montant
  // puis en descendant ; la colonne 6 (synchronisation) ne compte pas. Les bits de
  // reste de fin de flux restent clairs.
  let i = 0;
  const nbits = mots.length * 8;
  let monte = true;
  for (let x = t - 1; x > 0; x -= 2) {
    if (x === 6) x = 5;
    for (let k = 0; k < t; k++) {
      const y = monte ? t - 1 - k : k;
      for (let dx = 0; dx < 2; dx++) {
        const cx = x - dx;
        if (fonction[y][cx]) continue;
        m[y][cx] = i < nbits ? (mots[i >> 3] >> (7 - (i & 7))) & 1 : 0;
        i++;
      }
    }
    monte = !monte;
  }

  // Le masque qui coûte le moins de pénalité ; à égalité, le premier.
  let meilleur = null;
  let meilleurePenalite = Infinity;
  for (let k = 0; k < 8; k++) {
    const essai = m.map((ligne) => ligne.slice());
    for (let y = 0; y < t; y++) {
      for (let x = 0; x < t; x++) if (!fonction[y][x] && MASQUES[k](y, x)) essai[y][x] ^= 1;
    }
    ecrireFormat((x, y, sombre) => { essai[y][x] = sombre ? 1 : 0; }, t, k);
    const p = penalite(essai, t);
    if (p < meilleurePenalite) {
      meilleurePenalite = p;
      meilleur = essai;
    }
  }
  return meilleur.map((ligne) => Object.freeze(Array.from(ligne, (c) => c === 1)));
}

function fabriquer(texte) {
  const octets = new TextEncoder().encode(texte);
  let version = 1;
  while (version <= 40 && capaciteOctets(version) < octets.length) version++;
  if (version > 40) throw new Error('Texte trop long pour un code QR.');
  const mots = entrelacer(fluxDonnees(octets, version), version);
  // Garde-fou : une ligne fausse dans BLOCS_M ferait un code que personne ne lit.
  // Mieux vaut échouer ici, net, que dessiner un carré qui ne se scanne pas.
  if (mots.length !== Math.floor(modulesBruts(version) / 8)) throw new Error('Code QR : tables incohérentes.');
  const modules = Object.freeze(construire(mots, version));
  return Object.freeze({ version, taille: modules.length, modules });
}

/* L'écran se redessine souvent, et l'encodage d'une grande charge coûte huit
 * passes de pénalité : on garde les quatre dernières charges, la moins récemment
 * UTILISÉE sort la première. Le résultat est gelé : il est partagé. */
const CACHE = new Map();
const TAILLE_CACHE = 4;

export function encoderQr(texte) {
  const cle = String(texte);
  const connu = CACHE.get(cle);
  if (connu) {
    CACHE.delete(cle);
    CACHE.set(cle, connu);
    return connu;
  }
  const resultat = fabriquer(cle);
  CACHE.set(cle, resultat);
  if (CACHE.size > TAILLE_CACHE) CACHE.delete(CACHE.keys().next().value);
  return resultat;
}

/* Le dessin : UN seul tracé de carrés 1×1, les modules sombres contigus d'une
 * ligne fusionnés en un rectangle, décalé de la zone calme (4 modules d'après la
 * norme). Le dessin entier mesure `taille + 2 * zone` ; à poser dans un `viewBox`
 * de cette taille, en `crispEdges` pour que deux rectangles voisins ne laissent
 * pas de fil clair entre eux. */
export function cheminQr(modules, zone = 4) {
  const parties = [];
  for (let y = 0; y < modules.length; y++) {
    const ligne = modules[y];
    let x = 0;
    while (x < ligne.length) {
      if (!ligne[x]) {
        x++;
        continue;
      }
      let fin = x;
      while (fin < ligne.length && ligne[fin]) fin++;
      parties.push(`M${x + zone} ${y + zone}h${fin - x}v1h-${fin - x}z`);
      x = fin;
    }
  }
  return parties.join('');
}
