/* Les mots courants de la recherche (24/12, audit des utilisateurs, U10 ; ADR 0418).
 *
 * « lampe » répondait « Aucun résultat » dans une maison pleine de lampes : la recherche ne lisait que des NOMS, et un
 * plafonnier s'appelle « Plafonnier ». Chaque famille porte ici les mots qu'on tape pour elle, dans les sept langues, sans
 * accents ni majuscules (`sansAccents`). Ils ne s'affichent jamais : ce ne sont pas des textes du catalogue.
 *
 *  - `domaines` : les appareils qu'elle désigne ; `prises` : seulement les switch qui mesurent (`priseDe`) ;
 *  - `filtre` : la famille d'Objets à ouvrir ; `vue` : la vue, pour ce qu'Objets ne range pas.
 *
 * Pas de React ni de Home Assistant : la feuille de recherche (chrome/recherche.jsx) lui passe des mots, les tests aussi. */
import { langue } from './i18n.js';

const FAMILLES = [
  { cle: 'lumieres', filtre: 'lumieres', domaines: ['light'], mots: {
    fr: 'lampe lumiere ampoule eclairage luminaire', en: 'lamp light bulb lighting', de: 'lampe licht leuchte beleuchtung', nl: 'lamp licht verlichting',
    it: 'lampada lampadina luce luci', es: 'lampara luz luces bombilla', pl: 'lampa swiatlo swiatla zarowka oswietlenie' } },
  { cle: 'volets', filtre: 'volets', domaines: ['cover'], mots: {
    fr: 'volet store rideau', en: 'blind shutter curtain shade', de: 'rollladen rollo jalousie vorhang', nl: 'rolluik gordijn zonwering',
    it: 'tapparella persiana tenda', es: 'persiana cortina toldo', pl: 'roleta zaluzja zaslona' } },
  { cle: 'chauffage', filtre: 'chauffage', domaines: ['climate', 'water_heater'], mots: {
    fr: 'chauffage radiateur thermostat poele climatisation climatiseur', en: 'heating heater radiator thermostat stove', de: 'heizung heizkorper thermostat ofen klimaanlage',
    nl: 'verwarming radiator thermostaat kachel airco', it: 'riscaldamento radiatore termosifone termostato stufa', es: 'calefaccion radiador termostato estufa',
    pl: 'ogrzewanie grzejnik termostat piec klimatyzacja' } },
  { cle: 'prises', filtre: 'prises', domaines: ['switch'], prises: true, mots: {
    fr: 'prise multiprise', en: 'plug socket outlet', de: 'steckdose stecker', nl: 'stekker stopcontact', it: 'presa prese', es: 'enchufe', pl: 'gniazdko wtyczka' } },
  { cle: 'multimedia', filtre: 'multimedia', domaines: ['media_player'], mots: {
    fr: 'tele television tv musique enceinte radio', en: 'tv television music speaker radio', de: 'tv fernseher musik lautsprecher radio', nl: 'tv televisie muziek speaker radio',
    it: 'tv televisore televisione musica cassa radio', es: 'tv tele television musica altavoz radio', pl: 'tv telewizor muzyka glosnik radio' } },
  { cle: 'iot', filtre: 'iot', domaines: ['vacuum', 'lawn_mower', 'fan'], mots: {
    fr: 'robot aspirateur tondeuse ventilateur', en: 'robot vacuum mower fan', de: 'roboter staubsauger rasenmaher ventilator', nl: 'robot stofzuiger maaier ventilator',
    it: 'robot aspirapolvere tagliaerba ventilatore', es: 'robot aspiradora cortacesped ventilador', pl: 'robot odkurzacz kosiarka wentylator' } },
  { cle: 'capteurs', filtre: 'capteurs', domaines: [], mots: {
    fr: 'capteur pile batterie plante temperature humidite', en: 'sensor battery plant temperature humidity', de: 'sensor batterie pflanze temperatur feuchtigkeit',
    nl: 'sensor batterij plant temperatuur vochtigheid', it: 'sensore batteria pila pianta temperatura umidita', es: 'sensor bateria pila planta temperatura humedad',
    pl: 'czujnik bateria roslina temperatura wilgotnosc' } },
  { cle: 'cameras', vue: 'securite', domaines: ['camera'], mots: {
    fr: 'camera surveillance', en: 'camera cctv', de: 'kamera uberwachung', nl: 'camera bewaking', it: 'telecamera videocamera', es: 'camara vigilancia', pl: 'kamera monitoring' } },
  { cle: 'securite', vue: 'securite', domaines: ['lock'], mots: {
    fr: 'alarme serrure verrou porte fenetre', en: 'alarm lock door window', de: 'alarm schloss tur fenster', nl: 'alarm slot deur raam',
    it: 'allarme serratura porta finestra', es: 'alarma cerradura puerta ventana', pl: 'alarm zamek drzwi okno' } },
  { cle: 'energie', vue: 'energie', domaines: [], mots: {
    fr: 'electricite consommation facture solaire panneau', en: 'electricity consumption bill solar panel', de: 'strom verbrauch rechnung solar', nl: 'stroom verbruik rekening zonnepanelen',
    it: 'elettricita consumo bolletta solare pannelli', es: 'electricidad consumo factura solar paneles', pl: 'prad zuzycie rachunek panele' } },
];

/* Les réglages qu'on cherche par un autre mot que leur nom : l'identifiant de `reglagesindex.js`. */
const REGLAGES_MOTS = [
  { id: 'about/configuration', mots: {
    fr: 'sauvegarde sauvegarder export exporter import importer restaurer', en: 'backup export import restore', de: 'sicherung backup export import wiederherstellen',
    nl: 'backup export import herstellen', it: 'backup salvataggio esporta importa ripristina', es: 'copia respaldo exportar importar restaurar', pl: 'kopia eksport import przywroc' } },
];

/** Les mots d'une requête déjà sans accents ni majuscules. */
export const motsDe = (nq) => String(nq || '').split(/\s+/).filter(Boolean);

/* Un mot tapé vaut un mot courant : le même ; son début, dès trois lettres (« lum » → « lumiere ») ; son pluriel, deux lettres
 * de plus au bout d'un mot d'au moins quatre (« lampes », « volets »). Au-delà, non : « telephone » n'est pas « tele ». */
const vaut = (mot, courant) => mot === courant || (mot.length >= 3 && courant.startsWith(mot))
  || (courant.length >= 4 && mot.startsWith(courant) && mot.length - courant.length <= 2);
const connait = (entree, mot, l) => (entree.mots[l] || entree.mots.fr).split(' ').some(c => vaut(mot, c));

/** Les familles que désigne un mot, dans la langue de l'écran. */
export const famillesDe = (mot, l = langue()) => FAMILLES.filter(f => connait(f, mot, l));

/** Les réglages qu'un mot désigne sans être dans leur nom. */
export const reglagesDe = (mot, l = langue()) => REGLAGES_MOTS.filter(r => connait(r, mot, l)).map(r => r.id);

/** Ce qui répond à TOUS les mots : chacun est dans le nom, dans la pièce, ou désigne la famille — « lampe salon » trouve
 *  « Plafonnier », dans le salon. Rend une question à poser à chaque appareil (`nom` et `piece` sans accents ni majuscules ;
 *  `prise()` dit si un switch mesure) : les familles se lisent une fois par recherche, pas une fois par appareil. */
export function repondeur(mots, l = langue()) {
  const lus = mots.map(m => ({ m, familles: famillesDe(m, l) }));
  return ({ nom, piece = '', domaine, prise = () => false }) => lus.length > 0 && lus.every(({ m, familles }) => nom.indexOf(m) >= 0
    || (m.length >= 3 && piece.indexOf(m) >= 0)
    || familles.some(f => f.domaines.indexOf(domaine) >= 0 && (!f.prises || prise())));
}
