/* Le catalogue des textes que le SERVEUR envoie au telephone (ADR 0070).
 *
 * Les notifications partent du composant Python, dans la langue de Home
 * Assistant : il lui faut ses propres traductions. Plutot qu'un second
 * catalogue ecrit a la main — et qui divergerait —, ce script recopie depuis
 * `src/langues/<code>.js` les seules cles du telephone dans
 * `custom_components/loggia/textes_catalogue.py`. Un test verifie que le
 * fichier genere est a jour.
 *
 *   node scripts/textes_serveur.mjs          # ecrit le fichier
 *   node scripts/textes_serveur.mjs --check  # sort en erreur s'il differe
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const CIBLE = join(RACINE, 'custom_components', 'loggia', 'textes_catalogue.py');

/* Ce qui part au telephone : les alertes de surete, les veilles, et le titre. */
export const CLES_TELEPHONE = [
  'Loggia — sûreté',
  'Fumée détectée : {nom}',
  'Gaz détecté : {nom}',
  'Monoxyde de carbone détecté : {nom}',
  'Fuite d’eau détectée : {nom}',
  /* « Alerte de sûreté » est partie le 06/10 avec la classe `safety` : elle ne
   * nomme pas le danger, et Meteoalarm s'en sert pour une alerte météo. */
  'Alarme déclenchée : {nom}',
  'Ouverture pendant que l’alarme est armée : {nom}',
  '{nom} : {v} ppm, il faut aerer',
  /* Le monoxyde chiffré au palier Danger (ADR 0251, « Téléphone, sans réaction »). */
  '{nom} : monoxyde de carbone à {v} ppm, aérez et sortez',
  '{nom} : pile a {v} %',
  /* La pile binaire (`on` = faible) et le détecteur de sûreté muet (audit du 19/10, M3 et M5). */
  '{nom} : pile faible',
  'Détecteur muet, à vérifier : {nom}',
  /* Plusieurs détecteurs muets ensemble, une seule notification (relecture du lot 2, point 8). */
  'Détecteurs muets, à vérifier : {nom}',
  /* Une alarme qu'une caméra entend : le téléphone, jamais la maison (ADR 0305). */
  'Alarme entendue par une caméra : {nom}',
  /* Un sabotage pendant que l'alarme est armée (ADR 0307). */
  'Sabotage pendant que l’alarme est armée : {nom}',
  '{nom} : {reste} restant, a remplacer',
  'Heures creuses : c’est le moment de lancer les machines',
  /* La fin d'un cycle d'electromenager (chantier Prises, P6). */
  '{nom} : cycle terminé à {h} ({kwh} kWh)',
  /* Le mode enfant (chantier Mode enfant, E13, E22) : le titre, la demande de
   * l'enfant, l'insistance au volume et au rallumage. */
  'Loggia — mode enfant',
  '{nom} demande 15 min de plus ({appareil})',
  'Volume ramené trois fois en dix minutes sur {appareil}',
  '{appareil} se rallume après l’heure',
  /* Le rappel de collecte, la veille au soir (chantier G2, S2 ; ADR 0301). */
  'Demain : {types}',
  /* La sauvegarde automatique ratée, aux administrateurs : les deux phrases de la vue Système (ADR 0384). */
  'La sauvegarde de cette nuit a échoué',
  'La dernière sauvegarde a échoué',
  /* Une copie qui n'est pas partie vers un emplacement, ou un emplacement muet, aux administrateurs (lot H, ADR 0410 ; veilles.py). */
  'La sauvegarde n’est pas partie vers {lieu}',
  /* La fuite lente de nuit : le compteur d'eau a avancé quatre heures de suite (ADR 0384). */
  '{nom} : de l’eau a coulé toute la nuit, une fuite ?',
  /* « Me prévenir » d'un conseil d'énergie (07/11, usage étape 11 ; rappels.py). */
  '{nom} : les heures creuses commencent',
  'Les heures creuses commencent',
  '{nom} : le moment le moins cher commence',
  'Le moment le moins cher commence',
  /* La fenêtre de soleil d'un conseil d'énergie (lot D, ADR 0406, M6 ; rappels.py). */
  '{nom} : le soleil arrive sur vos panneaux',
  'Le soleil arrive sur vos panneaux',
  /* Une ouverture restée ouverte, ou ouverte la nuit (ADR 0388 ; ouvertures.py). */
  '{nom} est ouverte depuis {n} min',
  '{nom} est ouvert depuis {n} min',
  '{nom} vient de s’ouvrir',
  /* Une fenêtre basculée (lot G, ADR 0409 ; ouvertures.py, basculee.py). */
  '{nom} est basculée depuis {n} min',
  '{nom} est basculé depuis {n} min',
  /* Le bilan du départ : ce qui est resté ouvert, ce qui est resté allumé (lot B, ADR 0402 ; presence.py). */
  'Restés ouverts : {ouverts}',
  'Encore allumé : {allumes}',
  'Restés ouverts : {ouverts}. Encore allumé : {allumes}',
  /* Une pièce trop chaude, un frigo ou un congélateur trop chaud (lot B, ADR 0402 ; veilles.py). */
  '{piece} : {t} °{u}. Il fait chaud.',
  '{piece} : {t} °{u}. Fermez les volets côté soleil.',
  '{nom} : {t} °{u}, trop chaud. Vérifiez la porte et l’alimentation.',
  /* Un onduleur qui prend le relais : la coupure de courant, la batterie presque vide (lot B, ADR 0402, M5 ; veilles.py). */
  'Coupure de courant : l’onduleur tient encore {n} min.',
  'Coupure de courant : l’onduleur a pris le relais.',
  'L’onduleur est presque vide ({n} %).',
  'L’onduleur est presque vide.',
  /* Une pompe designee : une marche trop longue, l'eau haute pendant que la pompe se tait (lot B, ADR 0402, M11 ; veilles.py). */
  '{nom} tourne depuis {n} min.',
  '{nom} : niveau haut, la pompe ne tourne pas.',
  /* Le compresseur d'un frigo, lu a sa prise : aucun cycle depuis des heures, une marche sans pause (lot B2, ADR 0403, M2 ; veilles.py). */
  '{nom} : aucun cycle du compresseur depuis {n} h. Vérifiez l’alimentation.',
  '{nom} : le compresseur marche sans pause depuis {n} h.',
  /* « Où est mon téléphone ? » : il sonne par-dessus le mode silencieux (lot C, ADR 0405, C22 ; regles.py). */
  'Loggia — téléphone',
  'Vous cherchiez ce téléphone : il sonne depuis Loggia.',
  /* Le disjoncteur presque au maximum, quelques minutes de suite (lot D, ADR 0406, C17 ; veilles.py). */
  'La maison tire {p} % de la puissance souscrite : le disjoncteur est presque au maximum.',
  /* Le confort par épisodes (lot K, ADR 0413 ; confort.py) : son titre, la liste de ce qui dure, et le gel, seul et critique. */
  'Loggia — confort',
  'À surveiller : {liste}',
  '{piece} : risque de gel, {v}',
  /* Les appareils sur le téléphone (lot C2, ADR 0414 ; veilles_appareils.py) : la tablette murale qui se décharge, la cuve presque vide et
   * sa date de commande, la voiture à brancher le soir, l'encre presque vide. */
  '{nom} : {n} %, pas sur secteur',
  '{nom} : presque vide ({n} %)',
  '{nom} : commandez maintenant',
  '{nom} : {n} %, pas branchée',
  '{nom} : encre presque vide',
];

/* Ce que le serveur dit ou montre SANS passer par le telephone (chantier Mode
 * enfant) : la voix de l'Echo cinq minutes avant la coupure (E4 B), et les deux
 * boutons de la notification de la demande (E13). Traduits comme les textes
 * du telephone, dans la langue de la maison ; a part, parce que la garde de
 * tests/python/test_lot16_alertes_traduites.py ne compte dans CLES_TELEPHONE
 * que ce qu'un envoi au telephone cite. */
export const CLES_VOIX = [
  '{nom}, l’écran s’éteint dans cinq minutes',
  'Accorder 15 min',
  'Refuser',
  /* Le bouton du rappel de collecte (ADR 0301) : le même mot que le bandeau de l'Accueil. */
  'C’est sorti',
  /* Les boutons du lot B (ADR 0402) : « Je m'en occupe » d'une alerte de danger (alertes.py), « Éteindre » du bilan du départ (presence.py). */
  'Je m’en occupe',
  'Éteindre',
  /* Le confort par épisodes (lot K, ADR 0413) : les lignes de la liste — le module les traduit lui-même avant de les poser dans
   * le message —, et les deux boutons du téléphone. */
  '{piece} : froid, {v}',
  '{piece} : air humide, {v}',
  '{piece} : air confiné, {v}',
  '{piece} : particules, {v}',
  '{piece} : bruyant, {v}',
  'Reporter 4 h',
  'Compris',
];

/* Les cles du telephone d'un catalogue, en chaines. Une valeur qui n'en est
 * pas une (un pluriel {few, many, other}, ADR 0071) aurait ete recopiee
 * telle quelle, et remplir() du serveur aurait envoye son str() au
 * telephone : le generateur s'arrete et le dit (05/10). Une cle absente
 * reste ecartee — textes_serveur et langues_catalogues l'attrapent deja. */
export function clesTelephone(cat, code) {
  const out = [];
  for (const cle of [...CLES_TELEPHONE, ...CLES_VOIX]) {
    const v = cat[cle];
    if (v == null) continue;
    if (typeof v !== 'string') throw new Error(`src/langues/${code}.js : « ${cle} » part au telephone, il doit etre une chaine`);
    if (v) out.push([cle, v]);
  }
  return out;
}

export async function catalogueTelephone() {
  const { CHARGEURS } = await import(pathToFileURL(join(RACINE, 'src', 'langues', 'index.js')).href);
  const textes = {};
  for (const code of Object.keys(CHARGEURS)) {
    let cat;
    try { cat = (await CHARGEURS[code]()).default; } catch { continue; } // catalogue pas encore ecrit
    const t = {};
    for (const [cle, v] of clesTelephone(cat, code)) t[cle] = v;
    if (Object.keys(t).length) textes[code] = t;
  }
  return textes;
}

export function rendrePython(textes) {
  const json = JSON.stringify(textes, null, 2);
  return '"""Genere par `node scripts/textes_serveur.mjs` depuis src/langues/ — ne pas editer a la main."""\n'
    + 'import json\n\n'
    + 'TEXTES: dict[str, dict[str, str]] = json.loads(r"""\n' + json + '\n""")\n';
}

const lance = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1].replace(/\\/g, '/').replace(/^([a-z]):/i, (m, d) => d.toUpperCase() + ':');
if (lance || (process.argv[1] && process.argv[1].endsWith('textes_serveur.mjs'))) {
  const attendu = rendrePython(await catalogueTelephone());
  if (process.argv.includes('--check')) {
    const actuel = readFileSync(CIBLE, 'utf8');
    if (actuel !== attendu) { console.error('textes_catalogue.py est en retard sur src/langues : node scripts/textes_serveur.mjs'); process.exit(1); }
    console.log('textes_catalogue.py a jour');
  } else {
    writeFileSync(CIBLE, attendu, 'utf8');
    console.log('ecrit', CIBLE);
  }
}
