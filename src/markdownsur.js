/* ── Un markdown léger et SÛR, pour les réponses de l'assistant ─────────────
 *
 * Le texte d'une réponse n'est jamais une source de HTML : l'agent peut citer
 * une page, un courriel, un nom d'appareil, et aucun de ces textes n'a le droit
 * de poser une balise ni une adresse dans l'écran. Ce module ne produit donc
 * qu'un ARBRE (des blocs, des lignes en ligne) ; `rendumarkdown.jsx` le rend en
 * nœuds React, qui échappent tout. Rien d'autre que ce qui est listé ici n'est
 * reconnu — le reste reste du texte, tel quel :
 *
 *   blocs     code entre triples accents graves · titres (#…######) · listes à
 *             puces et numérotées · paragraphes ;
 *   en ligne  code · lien http(s) · gras · italique · retour à la ligne.
 *
 * Pas de tableau, d'image, de citation, de règle, de lien nu, de case à cocher,
 * de HTML, de liste dans une liste.
 *
 * L'ARBRE
 *   blocs     [{ type: 'paragraphe', enfants }
 *              { type: 'titre', niveau, enfants }
 *              { type: 'liste', ordonnee, debut, elements: [enfants, …] }
 *              { type: 'code', texte }]
 *   en ligne  { type: 'texte', texte } · { type: 'gras', enfants } ·
 *             { type: 'italique', enfants } · { type: 'code', texte } ·
 *             { type: 'lien', texte, href } · { type: 'saut' }
 *
 * Deux contraintes dictent la façon d'écrire :
 *
 *   • LA RÉPONSE EN COURS EST RE-LUE À CHAQUE FRAGMENT. L'analyse est pure,
 *     sans état, et doit digérer n'importe quel préfixe : une clôture ouverte,
 *     un `[tex`, un `**` sans fin. Ce qui n'est pas fermé reste du texte.
 *   • UNE ENTRÉE HOSTILE NE DOIT PAS COÛTER CHER. Aucune expression régulière
 *     n'est appliquée à du texte libre (le retour arrière catastrophique y
 *     guette) : tout se fait par balayage, et chaque marque cherche son
 *     partenaire dans une table calculée UNE fois (accents graves, parenthèses,
 *     caractères interdits d'une adresse) au lieu de relire la suite du texte à
 *     chaque marque. Un million d'accents graves ou d'étoiles se lit en
 *     quelques millisecondes.
 *
 * Module pur — ni React ni navigateur.
 */

/* ── Caractères ─────────────────────────────────────────────────────────── */

const ESPACE = /\s/;
const PONCTUATION = /[\p{P}\p{S}]/u;
const ALPHANUM = /[\p{L}\p{N}]/u;

const estBlanc = (c) => c === 32 || (c >= 9 && c <= 13) || c === 160 || c === 0x1680
  || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f
  || c === 0x205f || c === 0x3000 || c === 0xfeff;

/* Ce qu'une adresse ne peut pas contenir : une espace (même insécable), un
 * caractère de contrôle, un caractère invisible (largeur nulle, sens d'écriture
 * forcé) et l'accent grave, qui appartient au code en ligne. Une adresse qui en
 * porte un n'est pas un lien : le texte `[x](…)` reste affiché tel quel. */
const interditDansAdresse = (c) => estBlanc(c) || c < 32 || (c >= 0x7f && c <= 0x9f) || c === 96
  || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x2069);

const carAvant = (s, i) => {
  if (i <= 0) return ' ';
  const c = s.charCodeAt(i - 1);
  return (c >= 0xdc00 && c <= 0xdfff && i >= 2) ? s.slice(i - 2, i) : s[i - 1];
};
const carApres = (s, i) => (i >= s.length ? ' ' : String.fromCodePoint(s.codePointAt(i)));

/* Retire les espaces et les tabulations d'un bout à l'autre, par balayage —
 * `trim` retirerait aussi les espaces insécables, que la typographie française
 * pose exprès avant « : » ou « ! ». */
const couper = (l) => {
  let a = 0;
  let b = l.length;
  while (a < b && (l.charCodeAt(a) === 32 || l.charCodeAt(a) === 9)) a++;
  while (b > a && (l.charCodeAt(b - 1) === 32 || l.charCodeAt(b - 1) === 9)) b--;
  return a === 0 && b === l.length ? l : l.slice(a, b);
};

/* ── Le texte en ligne ──────────────────────────────────────────────────── */

const GRAS = 1;
const ITAL = 2;

/* Les tables de recherche, calculées au premier besoin. */
const apparierParentheses = (s) => {
  const f = new Int32Array(s.length).fill(-1);
  const pile = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 40) pile.push(i);
    else if (c === 41 && pile.length) f[pile.pop()] = i;
  }
  return f;
};

const prochainInterdit = (s) => {
  const t = new Int32Array(s.length + 1);
  t[s.length] = s.length;
  for (let i = s.length - 1; i >= 0; i--) t[i] = interditDansAdresse(s.charCodeAt(i)) ? i : t[i + 1];
  return t;
};

/* Toutes les suites d'accents graves, et pour chacune la suivante de MÊME
 * longueur : c'est elle qui ferme. Sans cette table, chaque ouverture sans
 * fermeture relirait tout le reste du texte. */
const suitesDAccents = (s) => {
  const debuts = [];
  const longueurs = [];
  let p = s.indexOf('`');
  while (p !== -1) {
    let q = p + 1;
    while (s.charCodeAt(q) === 96) q++;
    debuts.push(p);
    longueurs.push(q - p);
    p = s.indexOf('`', q);
  }
  const suivante = new Array(debuts.length);
  const vue = new Map();
  for (let r = debuts.length - 1; r >= 0; r--) {
    const v = vue.get(longueurs[r]);
    suivante[r] = v === undefined ? -1 : v;
    vue.set(longueurs[r], r);
  }
  return { debuts, longueurs, suivante };
};

/* Une suite de `*` ou de `_` peut-elle ouvrir une marque, la fermer ?
 *
 *   • collée à une espace de son côté vide, elle n'ouvre ni ne ferme : `2 * 3 * 4`
 *     reste une multiplication ;
 *   • collée à un caractère alphanumérique DES DEUX CÔTÉS, elle ne fait rien,
 *     pour `*` comme pour `_` : `snake_case_name`, `a_b_c` et `5*6*7` restent
 *     tels quels. C'est le choix le plus sûr : on perd l'italique au milieu d'un
 *     mot (`pré*fixe*`), qu'on n'écrit presque jamais, plutôt que de manger les
 *     signes d'un calcul ou d'un identifiant ;
 *   • sinon, la règle usuelle : on ouvre devant du texte, on ferme derrière, et
 *     une ponctuation du côté voisin ne gêne pas (`(*x*)`, `**Note :**`). */
const peutOuvrirFermer = (s, i, k) => {
  const av = carAvant(s, i);
  const ap = carApres(s, i + k);
  if (ALPHANUM.test(av) && ALPHANUM.test(ap)) return [false, false];
  const espAv = ESPACE.test(av);
  const espAp = ESPACE.test(ap);
  const ponctAv = !espAv && PONCTUATION.test(av);
  const ponctAp = !espAp && PONCTUATION.test(ap);
  return [
    !espAp && (!ponctAp || espAv || ponctAv),
    !espAv && (!ponctAv || espAp || ponctAp),
  ];
};

/* Longueur du `http://` ou `https://` qui commence en `a` (sans tenir compte de
 * la casse), 0 sinon. Seul ce schéma fait un lien. */
const longueurSchema = (s, a) => {
  const t = s.slice(a, a + 8).toLowerCase();
  if (t === 'https://') return 8;
  return t.startsWith('http://') ? 7 : 0;
};

function analyserEnLigne(s) {
  if (s === '') return [];
  if (!/[`[*_\n]/.test(s)) return [{ type: 'texte', texte: s }];

  const n = s.length;
  // `sortie` : des chaînes (texte brut), des nœuds, et des marques encore
  // ouvertes `{ delim, car, n, idx }`. `masques` dit, pour chaque élément, quels
  // genres (gras, italique) il contient : ce qui permet de refuser un gras DANS
  // un gras sans relire le contenu. `marques[0]` / `marques[1]` : les positions
  // des éléments qui portent du gras / de l'italique — une pile, comme `sortie`.
  const sortie = [];
  const masques = [];
  const marques = [[], []];
  const piles = { '*': [], '_': [] };

  let fermantes = null;   // parenthèse ouvrante -> sa fermante
  let interdits = null;   // premier caractère interdit à partir de i
  let suites = null;      // suites d'accents graves
  let r = 0;              // la suite d'accents graves en cours

  const tronquer = (longueur) => {
    sortie.length = longueur;
    masques.length = longueur;
    for (const pile of marques) while (pile.length && pile[pile.length - 1] >= longueur) pile.pop();
  };
  const pousser = (element, masque) => {
    const idx = sortie.length;
    sortie.push(element);
    masques.push(masque);
    if (masque & GRAS) marques[0].push(idx);
    if (masque & ITAL) marques[1].push(idx);
  };
  const ajouterTexte = (t) => {
    if (t === '') return;
    const dernier = sortie.length - 1;
    if (dernier >= 0 && typeof sortie[dernier] === 'string') sortie[dernier] += t;
    else pousser(t, 0);
  };
  // Une marque jamais refermée n'est que du texte.
  const aplatir = (elements) => {
    const res = [];
    const poser = (t) => {
      const dernier = res[res.length - 1];
      if (dernier && dernier.type === 'texte') dernier.texte += t;
      else res.push({ type: 'texte', texte: t });
    };
    for (const e of elements) {
      if (typeof e === 'string') { if (e !== '') poser(e); }
      else if (e.delim) poser(e.car.repeat(e.n));
      else res.push(e);
    }
    return res;
  };

  /* Un lien `[texte](http…)`, ou null. Le texte du lien est du texte : pas de
   * marque à l'intérieur. L'adresse peut porter des parenthèses, pourvu
   * qu'elles s'équilibrent ; elle ne porte ni espace ni contrôle. */
  const essaiLien = (i) => {
    let j = i + 1;
    while (j < n) {
      const c = s.charCodeAt(j);
      if (c === 93) break;
      if (c === 91) return null;
      j++;
    }
    if (j >= n || s.charCodeAt(j + 1) !== 40) return null;
    const o = j + 1;
    let a = o + 1;
    while (a < n && estBlanc(s.charCodeAt(a))) a++;
    const schema = longueurSchema(s, a);
    if (!schema) return null;
    if (!fermantes) fermantes = apparierParentheses(s);
    const f = fermantes[o];
    if (f === -1) return null;
    let b = f;
    while (b > a && estBlanc(s.charCodeAt(b - 1))) b--;
    if (b - a <= schema) return null;
    if (!interdits) interdits = prochainInterdit(s);
    if (interdits[a] < b) return null;
    const brutLibelle = s.slice(i + 1, j);
    const libelle = couper(brutLibelle.indexOf('\n') === -1 ? brutLibelle : brutLibelle.split('\n').map(couper).join(' '));
    if (libelle === '') return null;
    return { texte: libelle, href: s.slice(a, b), fin: f + 1 };
  };

  /* Une suite de `*` / `_` qui ferme : elle cherche son ouvrante sur la pile de
   * son signe. Rend ce qui lui reste (à poser en texte, ou à ouvrir). */
  const fermer = (car, k) => {
    const pile = piles[car];
    const autre = piles[car === '*' ? '_' : '*'];
    let reste = k;
    while (reste > 0 && pile.length) {
      const o = pile[pile.length - 1];
      const utilise = (reste >= 2 && o.n >= 2) ? 2 : 1;
      const bit = utilise === 2 ? GRAS : ITAL;
      const dedans = marques[bit === GRAS ? 0 : 1];
      // Un gras ne s'emboîte pas dans un gras, ni un italique dans un italique :
      // un seul niveau, le reste reste du texte.
      if (dedans.length && dedans[dedans.length - 1] > o.idx) break;
      const hautGras = marques[0].length && marques[0][marques[0].length - 1] > o.idx ? GRAS : 0;
      const hautItal = marques[1].length && marques[1][marques[1].length - 1] > o.idx ? ITAL : 0;
      const enfants = aplatir(sortie.slice(o.idx + 1));
      tronquer(o.idx + 1);
      o.n -= utilise;
      reste -= utilise;
      if (o.n === 0) { tronquer(o.idx); pile.pop(); }
      // Les ouvrantes de l'autre signe prises entre les deux se croiseraient.
      while (autre.length && autre[autre.length - 1].idx > o.idx) autre.pop();
      pousser({ type: bit === GRAS ? 'gras' : 'italique', enfants }, bit | hautGras | hautItal);
    }
    return reste;
  };

  let debut = 0;   // début du texte brut pas encore posé
  let i = 0;
  while (i < n) {
    const c = s.charCodeAt(i);

    if (c === 10) {                                        // retour à la ligne
      ajouterTexte(s.slice(debut, i));
      pousser({ type: 'saut' }, 0);
      i++;
      debut = i;
    } else if (c === 96) {                                 // `code`
      if (!suites) suites = suitesDAccents(s);
      while (r < suites.debuts.length && suites.debuts[r] < i) r++;
      if (suites.debuts[r] !== i) { i++; continue; }
      const k = suites.longueurs[r];
      const m = suites.suivante[r];
      if (m === -1) { i += k; continue; }                  // sans fermeture : du texte
      ajouterTexte(s.slice(debut, i));
      let contenu = s.slice(i + k, suites.debuts[m]).replace(/\n/g, ' ');
      if (contenu.length > 2 && contenu[0] === ' ' && contenu[contenu.length - 1] === ' ' && couper(contenu) !== '') {
        contenu = contenu.slice(1, -1);
      }
      pousser({ type: 'code', texte: contenu }, 0);
      i = suites.debuts[m] + suites.longueurs[m];
      debut = i;
    } else if (c === 91) {                                 // [texte](adresse)
      const lien = i > 0 && s.charCodeAt(i - 1) === 33 ? null : essaiLien(i);   // `![x](y)` : une image, donc du texte
      if (!lien) { i++; continue; }
      ajouterTexte(s.slice(debut, i));
      pousser({ type: 'lien', texte: lien.texte, href: lien.href }, 0);
      i = lien.fin;
      debut = i;
    } else if (c === 42 || c === 95) {                     // * ou _
      let k = 1;
      while (s.charCodeAt(i + k) === c) k++;
      const car = c === 42 ? '*' : '_';
      const [ouvre, ferme] = peutOuvrirFermer(s, i, k);
      if (!ouvre && !ferme) { i += k; continue; }
      ajouterTexte(s.slice(debut, i));
      const reste = ferme ? fermer(car, k) : k;
      if (reste > 0) {
        if (ouvre) {
          const marque = { delim: true, car, n: reste, idx: sortie.length };
          pousser(marque, 0);
          piles[car].push(marque);
        } else {
          ajouterTexte(car.repeat(reste));
        }
      }
      i += k;
      debut = i;
    } else {
      i++;
    }
  }
  ajouterTexte(s.slice(debut));
  return aplatir(sortie);
}

/* ── Les blocs ──────────────────────────────────────────────────────────── */

/* `# Titre` : de un à six dièses, une espace, un texte. Sans texte ou sans
 * espace (`#hashtag`, `#` seul), ce n'est pas un titre. */
const lireTitre = (reste) => {
  let h = 0;
  while (h < 7 && reste.charCodeAt(h) === 35) h++;
  if (h < 1 || h > 6) return null;
  const c = reste.charCodeAt(h);
  if (c !== 32 && c !== 9) return null;
  let contenu = couper(reste.slice(h));
  let e = contenu.length;
  while (e > 0 && contenu.charCodeAt(e - 1) === 35) e--;
  if (e < contenu.length && (e === 0 || contenu.charCodeAt(e - 1) === 32 || contenu.charCodeAt(e - 1) === 9)) {
    contenu = couper(contenu.slice(0, e));
  }
  return contenu === '' ? null : { niveau: h, texte: contenu };
};

/* `- `, `* `, `• `, `+ ` ou `1. `, `1) ` : le signe, puis une espace. */
const lireElement = (reste) => {
  const c = reste.charCodeAt(0);
  if (c === 45 || c === 42 || c === 43 || c === 0x2022) {
    const suite = reste.charCodeAt(1);
    if (suite !== 32 && suite !== 9) return null;
    return { ordonnee: false, debut: 1, texte: couper(reste.slice(2)) };
  }
  let d = 0;
  while (d < 10 && reste.charCodeAt(d) >= 48 && reste.charCodeAt(d) <= 57) d++;
  if (d < 1 || d > 9) return null;
  const signe = reste.charCodeAt(d);
  const suite = reste.charCodeAt(d + 1);
  if ((signe !== 46 && signe !== 41) || (suite !== 32 && suite !== 9)) return null;
  return { ordonnee: true, debut: Number(reste.slice(0, d)), texte: couper(reste.slice(d + 2)) };
};

/* Une clôture de code : au moins `k` accents graves, et rien d'autre. */
const estCloture = (ligne, k) => {
  const t = ligne.trim();
  if (t.length < k) return false;
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) !== 96) return false;
  return true;
};

/* Une ouverture de code : trois accents graves ou plus ; ce qui suit est la
 * ligne de langue, qu'on ignore — sauf s'il y a un accent grave dedans : c'est
 * alors du code en ligne (« ```x``` »), pas un bloc. */
const longueurOuverture = (reste) => {
  let k = 0;
  while (reste.charCodeAt(k) === 96) k++;
  if (k < 3 || reste.indexOf('`', k) !== -1) return 0;
  return k;
};

export function analyserMarkdown(texte) {
  const brut = typeof texte === 'string' ? texte : (texte == null ? '' : String(texte));
  const lignes = brut.indexOf('\r') === -1 ? brut.split('\n') : brut.replace(/\r\n?/g, '\n').split('\n');
  const blocs = [];
  let para = [];
  let liste = null;

  const finirParagraphe = () => {
    if (!para.length) return;
    blocs.push({ type: 'paragraphe', enfants: analyserEnLigne(para.join('\n')) });
    para = [];
  };
  const finirListe = () => {
    if (!liste) return;
    blocs.push({
      type: 'liste',
      ordonnee: liste.ordonnee,
      debut: liste.debut,
      elements: liste.elements.map((l) => analyserEnLigne(l.join('\n'))),
    });
    liste = null;
  };

  let i = 0;
  while (i < lignes.length) {
    const ligne = lignes[i];
    let retrait = 0;
    let p = 0;
    while (p < ligne.length && (ligne.charCodeAt(p) === 32 || ligne.charCodeAt(p) === 9)) {
      retrait += ligne.charCodeAt(p) === 9 ? 4 : 1;
      p++;
    }
    const reste = ligne.slice(p);
    i++;

    // Un bloc de code, à n'importe quel retrait : un code posé sous une étape
    // numérotée en est un aussi, et la liste reprend après (avec son numéro).
    const ouverture = longueurOuverture(reste);
    if (ouverture) {
      finirParagraphe();
      finirListe();
      const interieur = [];
      while (i < lignes.length && !estCloture(lignes[i], ouverture)) {
        const l = lignes[i];
        let q = 0;
        while (q < retrait && l.charCodeAt(q) === 32) q++;
        interieur.push(q ? l.slice(q) : l);
        i++;
      }
      i++;                       // la clôture ; absente, on est déjà à la fin
      while (interieur.length && interieur[interieur.length - 1].trim() === '') interieur.pop();
      if (interieur.length) blocs.push({ type: 'code', texte: interieur.join('\n') });
      continue;
    }

    if (reste.trim() === '') {   // une ligne vide ferme le paragraphe, pas la liste
      finirParagraphe();
      continue;
    }

    // Une ligne retirée de deux espaces ou plus prolonge l'élément précédent.
    if (liste && retrait >= 2) {
      liste.elements[liste.elements.length - 1].push(couper(reste));
      continue;
    }

    const element = retrait <= 3 ? lireElement(reste) : null;
    if (element) {
      finirParagraphe();
      if (liste && liste.ordonnee !== element.ordonnee) finirListe();
      if (!liste) liste = { ordonnee: element.ordonnee, debut: element.debut, elements: [] };
      liste.elements.push([element.texte]);
      continue;
    }

    finirListe();
    const titre = retrait <= 3 ? lireTitre(reste) : null;
    if (titre) {
      finirParagraphe();
      blocs.push({ type: 'titre', niveau: titre.niveau, enfants: analyserEnLigne(titre.texte) });
      continue;
    }
    para.push(couper(reste));
  }
  finirParagraphe();
  finirListe();
  return blocs;
}

/* ── Le texte DIT ───────────────────────────────────────────────────────── */

const texteEnLigne = (enfants) => {
  let t = '';
  for (const e of enfants) {
    if (e.type === 'gras' || e.type === 'italique') t += texteEnLigne(e.enfants);
    else if (e.type === 'saut') t += '\n';
    else t += e.texte;
  }
  return t;
};

/* Le même texte sans ses marques, pour être DIT (synthèse vocale) et compté
 * (mot allumé, sous-titres) : il reconnaît exactement ce que reconnaît le rendu,
 * puisqu'il lit le même arbre. Un lien ne garde que son texte — l'adresse ne se
 * lit jamais à voix haute — et un bloc de code disparaît : on ne dicte pas du
 * code. Chaque paragraphe, chaque élément de liste tient sur sa ligne ; les
 * espaces sont ramenées à une seule, sans espace en bout de ligne.
 *
 * Un texte ordinaire revient tel quel. L'exception : un élément de liste qui
 * commence lui-même par un signe de liste (`- - x`) en garde un, qu'une
 * seconde lecture retirerait — le rendu l'affiche aussi, la parole reste donc
 * fidèle à l'écran. */
export function texteParle(texte) {
  const lignes = [];
  for (const b of analyserMarkdown(texte)) {
    if (b.type === 'code') continue;
    if (b.type === 'liste') for (const e of b.elements) lignes.push(texteEnLigne(e));
    else lignes.push(texteEnLigne(b.enfants));
  }
  const dites = [];
  for (const bloc of lignes) {
    for (const l of bloc.split('\n')) {
      const propre = couper(l.replace(/[ \t]{2,}/g, ' '));
      if (propre !== '') dites.push(propre);
    }
  }
  return dites.join('\n');
}
