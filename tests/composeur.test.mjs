// Un seul composeur de cartes (15/09) : la fabrique rend toute cle partout,
// « Ajouter une carte » remplace « Ajouter une entite », et les cartes que
// Loggia compose se posent dans n'importe quelle vue.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE, VUES_SORTIES } from './monolithe.mjs'; // App.jsx + les vues sorties du boot (ADR 0274)

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (MONOLITHE + readFileSync(join(RACINE, 'src', 'views', 'voletsplan.jsx'), 'utf8') + VUES_SORTIES); // App.jsx + la vue « modes et planning », chargée à la demande depuis le 19/10 (borne du boot).
const en = readFileSync(join(RACINE, 'src', 'langues', 'en.js'), 'utf8');
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('la fabrique rend toute cle : entite, zone, distributeur, plante — et porte leurs fiches', () => {
  const dc = bloc('function useDomainCards(', NL + '}');
  assert.ok(dc.includes("if (zone || k.indexOf('zone:') === 0) {") && dc.includes("if (k === 'obj:feeder') return <CarteDistributeur ") && dc.includes("if (k.indexOf('plant:') === 0) {"), 'les trois cles composees');
  // Le distributeur passe par sa carte abonnée (ADR 0155, 05/10), qui rend RoomFeederCard telle quelle.
  // ASSERTION MODIFIÉE (étape 2 IoT, 19/10 ; I5, I12) : la carte lit sa vue (`useVueDistributeur`) sur le `hass` de la fabrique — la carte large et la compacte.
  assert.ok(dc.includes("<CarteDistributeur chip={chip} hass={hass} nom={label || tr('Distributeur')}") && dc.includes('<RoomPlantCard chip={chip} pl={pl} nom={label || pl.name}'), 'les cartes du distributeur et de la plante, compactes ou non');
  assert.ok(bloc('function CarteDistributeur(', NL + '}').includes('<RoomFeederCard v={useVueDistributeur(hass, nom)} chip={chip} onOpen={onOpen} />'), 'la carte du distributeur, compacte ou non');
  assert.ok(dc.includes('{feederPop && <FicheDistributeur hass={hass} onClose={() => setFeederPop(false)} />}') && dc.includes('{plantPop && <FichePlante pl={plantPop}'), 'leurs fiches voyagent avec la fabrique');
  // ASSERTION MODIFIÉE (30/10, G3-E2/E3) : les popups du chauffe-eau et de la borne se ferment avec les autres.
  // ASSERTION MODIFIÉE (01/11, ADR 0318) : la popup d'un traceur d'objet se ferme avec les autres.
  // ASSERTION MODIFIÉE (21/11, ADR 0386) : la popup d'une voiture, d'une litière ou d'une fontaine se ferme aussi.
  assert.ok(dc.includes('setFeederPop(false); setPlantPop(null); setEauPop(null); setBornePop(false); setTraceurPop(null); setComposePop(null); };'), 'fermer les ferme aussi');
  assert.ok(dc.includes('const nom = (k) => nomDeCle(S, k);'), 'et elle sait nommer une cle');
  const n = bloc('function nomDeCle(', NL + '}');
  assert.ok(n.includes("if (s === 'obj:feeder') return tr('Distributeur');") && n.includes("if (s.indexOf('plant:') === 0)") && n.includes("if (s.indexOf('zone:') === 0)") && n.includes('return cvName(S && S[s], s);'), 'distributeur, plante, zone, sinon l’entite');
});

test('Objets ne compose plus rien : il demande ses cartes a la fabrique', () => {
  const v = bloc('function ObjetsView(', NL + '}');
  assert.ok(!v.includes('croqHaids()') && !v.includes('plantsCfg()') && !v.includes('setSheet(') && !v.includes('<FicheDistributeur') && !v.includes('<FichePlante'), 'plus de distributeur ni de plante calcules ici');
  // ASSERTION MODIFIÉE (chantier Capteurs, tâche 7) : la carte standard d'une mesure porte le nom de sa pièce, que l'objet lui donne (C13).
  // ASSERTION MODIFIÉE (chantier Capteurs, étapes 2 et 3, tâche 9 ; C20) : une carte de groupe se nomme par sa clé, comme le distributeur et la plante.
  // ASSERTION MODIFIÉE (30/10, G3-E3) : la borne de recharge aussi se nomme par sa clé (`obj:borne`).
  // ASSERTION MODIFIÉE (21/11, ADR 0386) : la voiture, la litière et la fontaine (`app`) se nomment aussi par leur clé.
  assert.ok(v.includes("const cle = (o.type === 'feeder' || o.type === 'plant' || o.type === 'groupe' || o.type === 'borne' || o.type === 'app') ? o.cle : o.id;") && v.includes('return compacte ? dc.compact(cle, ed.labelOf(o.cle) || null) : dc.card(cle, ed.labelOf(o.cle) || o.nomCarte || null);'), 'la fabrique, pour tout');
});

test('le composeur : cartes de Loggia d’abord, appareils par piece, puces, recherche qui cherche tout', () => {
  assert.ok(!src.includes('function RoomAddSheet(') && !src.includes('<RoomAddSheet'), 'plus de feuille « Ajouter une entite »');
  const c = bloc('function ComposeurCartes(', NL + '}');
  assert.ok(c.includes("if (distributeurConfigure()) out.push({ cle: 'obj:feeder',") && c.includes("out.push({ cle: 'plant:' + p.base,") && c.includes("out.push({ cle: 'zone:' + z.id,") && c.includes('if (!composites) return [];'), 'distributeur, plantes, zones fil pilote — quand la vue les accepte');
  assert.ok(c.includes('climateZones(S).filter(z => !estClimate(z))'), 'un thermostat reste un appareil');
  // Les prises rangées comme Objets les range (A5) : `filtresEntite` donne `estPrise` à `filtresObjet` — tests/prises_gestes.test.mjs le joue.
  assert.ok(c.includes('filtres: filtresEntite(S, id)') && c.includes('const puces = OBJ_FILTRES().filter('), 'les puces d’Objets, avec les memes regles');
  assert.ok(bloc('function filtresEntite(', NL + '}').includes("estPrise: dom === 'switch' && !cvEstLumiere(id) && priseDe(S, id).prise"), 'la regle des prises, comme dans Objets');
  // Aucun appel a `filtresObjet` ne range un switch sans connaitre la regle des prises : le composeur l'avait oubliee.
  let depuis = 0;
  for (let i = src.indexOf('filtresObjet({', depuis); i >= 0; i = src.indexOf('filtresObjet({', depuis)) {
    let niveau = 0, fin = i + 'filtresObjet'.length;
    do { if (src[fin] === '(') niveau++; if (src[fin] === ')') niveau--; fin++; } while (niveau > 0);
    assert.ok(src.slice(i, fin).includes('estPrise'), 'un appel a filtresObjet sans estPrise : ' + src.slice(i, fin).slice(0, 90));
    depuis = fin;
  }
  assert.ok(c.includes('const cherche = (...champs) =>') && c.includes('cherche(c.nom, c.sous, c.cle, c.piece)') && c.includes('cherche(a.id, a.nom, a.piece)'), 'nom, sous-titre, cle, piece, identifiant');
  assert.ok(c.includes("const cle = (g) => (piece && rmNorm(g) === rmNorm(piece)) ? '0' : g ? '1' + g.toLowerCase() : '2';"), 'la piece courante en tete, les sans-piece en dernier');
  assert.ok(c.includes('useState(() => (piece ? { [rmNorm(piece)]: true } : {}))') && c.includes('aria-expanded={ouvert}'), 'la piece courante ouverte, les autres repliees');
  // ASSERTION MODIFIÉE (audit du 10/12, H1) : les intertitres en casse de phrase.
  assert.ok(c.includes("tr('Cartes de Loggia')") && c.includes("tr('Appareils')") && c.includes("tr('Sans pièce')") && c.includes("tr('Aucun résultat')"), 'les intertitres');
  const l = bloc('function LigneComposeur(', NL + '}');
  assert.ok(l.includes("<Fi i={on ? 'check' : 'plus'} size={11} />") && l.includes('role="checkbox" aria-checked={on}'), '« + » ou la coche, a droite');
});

test('les quatre vues passent par le composeur, et le vocabulaire dit « carte »', () => {
  assert.ok(src.includes('<ComposeurCartes piece={room} dc={dc} hass={hass} present={ents} onToggle={ed.toggle}'), 'la piece, avec ses cartes de Loggia');
  assert.ok(src.includes('<ComposeurCartes dc={dc} hass={hass} present={ed.ids} onToggle={ed.toggle}' + NL + "          domaines={[...OBJ_DOMAINES, 'input_boolean', 'number', 'select']}"), 'Objets');
  assert.ok(src.includes("entete={tr('Ajouter un volet')} composites={false}") && src.includes("entete={tr('Ajouter un poste')} domaines={['sensor']} composites={false}"), 'Volets et Energie, sans cartes composees');
  assert.ok(src.includes("{ajouterLabel || tr('Ajouter une carte')}") && src.includes("{label || tr('Ajouter une carte')}") && !src.includes("tr('Ajouter une entité')"), '« Ajouter une carte », partout');
});

test('les cles composees posees dans une piece sont surveillees', () => {
  const k = bloc('  const cvAggKeys = (x) => {', NL + '  };');
  assert.ok(k.includes("if (x === 'obj:feeder') return croqKeys();") && k.includes("x.indexOf('plant:') === 0) return plantKeys();") && k.includes("x.indexOf('zone:') === 0) return climateKeys();"), 'distributeur, plante, zone');
  assert.ok(src.includes('activeRoom ? [...roomKeys, ...(layoutOf(ROOM_LAYOUT_KEY, activeRoom).added || []).flatMap(cvAggKeys)]'), 'les ajouts de la piece courante');
});

/* 05/10 (ADR 0155) : le distributeur peut se désigner par son APPAREIL, sa
 * commande ou son script — un Petlibro n'a pas de réservoir en grammes. Sa
 * carte existait seulement avec un réservoir ou une portion : désigné
 * autrement, il n'apparaissait nulle part. La même règle, une fois, pour
 * Objets et pour le composeur. */
test('le distributeur existe dès qu’un champ le désigne, partout pareil', () => {
  const f = bloc('function distributeurConfigure(', NL + '}');
  /* `trouverDistributeur` est le DERNIER recours (07/10) : rien de désigné,
   * mais un appareil de la maison qui en est un. On l'injecte muet par défaut,
   * pour que les cas ci-dessous ne jugent que la fiche. */
  const configure = (feeder, trouve = null) => new Function('loggiaEnt', 'croqHaids', 'trouverDistributeur', 'LOGGIA_INDEX', f + NL + '}' + NL + 'return distributeurConfigure();')(
    () => feeder, () => Object.fromEntries(Object.entries((feeder && feeder.haids) || {}).filter(([, v]) => typeof v === 'string' && v)),
    () => trouve, {});
  assert.equal(configure(null), false, 'rien de configuré');
  assert.equal(configure({ meals: [{ time: '07:30', auto: 'automation.matin' }] }), false, 'l’ancienne liste seule ne fait pas un distributeur');
  assert.equal(configure({ haids: { reservoir: 'input_number.bac' } }), true, 'le réservoir, comme avant');
  assert.equal(configure({ haids: { portionWeight: 'number.portion' } }), true, 'la portion, comme avant');
  assert.equal(configure({ appareil: '0123456789abcdef0123456789abcdef' }), true, 'l’appareil seul');
  assert.equal(configure({ appareil: '   ' }), false, 'un appareil fait de blancs ne désigne rien');
  assert.equal(configure({ haid: 'button.granary_manual_feed' }), true, 'la commande seule');
  assert.equal(configure({ script: 'script.nourrir' }), true, 'le script seul');
  /* Le distributeur était le DERNIER appareil à n'exister que par sa fiche
   * (07/10, « tout doit être opérationnel ») : une maison dont Home Assistant
   * connaît le distributeur n'en voyait aucune trace tant qu'on n'avait pas
   * nommé une entité à la main. */
  assert.equal(configure(null, '0123456789abcdef0123456789abcdef'), true, 'un appareil trouvé suffit, sans rien désigner');
  assert.equal(configure({ meals: [{ time: '07:30' }] }, 'abcdef0123456789abcdef0123456789'), true, 'une ancienne liste n’empêche pas la découverte');
  const objets = bloc('function objetsDeLaMaison(', NL + '}');
  assert.ok(objets.includes("const feeder = distributeurConfigure() ? lireDistributeur(LOGGIA_INDEX, S, loggiaEnt('feeder', null)) : null;")
    && objets.includes("if (feeder) entree('obj:feeder',"), 'Objets suit la même règle');
  assert.ok(!src.includes('if (croq.reservoir || croq.portionWeight)'), 'une ancienne condition d’existence est restée');
});
