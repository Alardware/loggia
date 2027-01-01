/**
 * Mode démonstration : une maison qui n'existe pas, jouable.
 *
 * `index.html?demo` — la page directe, pas le panneau — monte le dashboard sur
 * cette maison : personne à espionner, rien à installer, et l'on peut TOUT
 * essayer, y compris les vues d'administration. C'est aussi le banc d'essai
 * des branches que l'installation réelle n'exerce pas : la 2.8.0 est morte
 * dans une branche que seul un compte administrateur atteignait.
 *
 * Trois principes :
 *
 * 1. AUCUNE trace. `localStorage` est remplacé par un magasin en mémoire,
 *    préchargé avec la configuration de la maison : la vraie configuration du
 *    navigateur n'est ni lue ni écrite, et tout s'évapore à la fermeture.
 * 2. VIVANTE. `callService` mute les états factices ; le poll du dashboard
 *    voit la nouvelle signature et redessine. Une lampe basculée bascule.
 * 3. HONNÊTE. Un badge « Démonstration » reste à l'écran. Ce qui exige un
 *    serveur (websocket, journal, templates) est simplement absent, comme sur
 *    une installation qui n'a pas ces moyens.
 *
 * L'ancien `scripts/demo.js` (injection DevTools pour les captures du README)
 * est remplacé par ce module.
 */

/* Le calcul du planning de chauffe, celui de l'écran : le faux moteur de la
 * démo décide avec lui, comme le serveur avec son jumeau (plus bas). */
import { JOURS, MODES, FROID, changementEnCours, ecrireHeure, lireHeure, modeVoulu, prochainChangement } from './chauffage.js';
/* Le planning des volets, celui du serveur (son jumeau) : la démo en tire les
 * mouvements à venir de chaque volet (chantier Volets, § 9). */
import { aVenir, regleDe } from './voletsplanning.js';
/* Ce qu'est un volet pour l'écran (sa classe, miroir de `est_volet`) : les scénarios de la démo ne visent qu'eux.
 * Recopié, pas importé, comme `phaseRobotDemo` plus bas : un import de voletecran.js depuis la démo — chargée à la
 * demande — tirait du démarrage un morceau partagé de 43 849 octets, chargé avec lui (mesuré le 19/10 : `boot-*.js`
 * 1 060 194 octets, plus ce morceau, au-delà de la borne). tests/demo_volets.test.mjs compare la copie à l'original. */
export const CLASSES_VOLETS_DEMO = ['shutter', 'blind', 'shade', 'curtain', 'awning'];
export const estVoletDemo = (st) => !!(st && st.attributes && CLASSES_VOLETS_DEMO.indexOf(st.attributes.device_class) >= 0);
export const estMuetVoletDemo = (st) => !st || st.state === 'unavailable' || st.state === 'unknown';
const estVolet = estVoletDemo;
const estMuetVolet = estMuetVoletDemo;

const maintenant = () => new Date().toISOString();
/* Le compte de la démo est celui d'Alex : sa fiche montre ses rappels (lot J, ADR 0412) ; celle des autres personnes n'en montre pas. */
const ID_COMPTE_DEMO = 'demo';
/* Un seul endroit traduit les noms : ici. Chaque etat factice passe par `s`,
 * les cent-vingt `friendly_name` sont donc couverts sans les toucher un par
 * un. `toucher()` ne fait que FUSIONNER des attributs deja batis : il ne
 * retraduit rien, et `etiquette` est de toute facon sans effet sur un nom
 * qu'elle ne connait pas. */
const s = (state, attributes = {}) => ({
  state: String(state),
  attributes: attributes.friendly_name
    ? { ...attributes, friendly_name: etiquette(attributes.friendly_name) }
    : attributes,
  last_updated: maintenant(), last_changed: maintenant(),
});
const ilYaMin = (min) => new Date(Date.now() - min * 60000).toISOString();
// 3 h du matin, la dernière passée, décalée de `j` jours : l'heure des sauvegardes automatiques de la démo (ADR 0314).
const troisHeures = (j = 0) => { const d = new Date(); d.setHours(3, 0, 0, 0); if (d > new Date()) d.setDate(d.getDate() - 1); d.setDate(d.getDate() + j); return d.toISOString(); };

/* Les noms des lieux de la maison factice (23/09/2026).
 *
 * Dans une VRAIE installation, un nom de pièce vient de Home Assistant : il est
 * déjà dans la langue de la maison, et Loggia ne le traduit jamais. Ici la
 * maison est inventée, ses noms sont les nôtres — et une démonstration en
 * polonais qui annonçait « Salle de bain » ne montrait pas ce qu'elle promet.
 *
 * Le nom d'une pièce sert aussi de CLÉ : il relie la configuration, l'index des
 * zones, les scénarios, la règle des fenêtres et le journal. Il ne s'écrit donc
 * qu'ICI, en français, et TOUT le reste passe par `lieu()` — un seul endroit à
 * traduire, et les deux côtés d'une comparaison parlent toujours la même langue.
 *
 * Les noms d'APPAREILS, eux, restent tels quels : chacun nomme ses lampes comme
 * il veut, et une démonstration qui les traduirait mentirait sur ce qu'on voit
 * chez soi. */
const LIEUX = {
  'Salon': { en: 'Living room', de: 'Wohnzimmer', nl: 'Woonkamer', it: 'Soggiorno', es: 'Salón', pl: 'Salon' },
  'Cuisine': { en: 'Kitchen', de: 'Küche', nl: 'Keuken', it: 'Cucina', es: 'Cocina', pl: 'Kuchnia' },
  'Chambre': { en: 'Bedroom', de: 'Schlafzimmer', nl: 'Slaapkamer', it: 'Camera', es: 'Dormitorio', pl: 'Sypialnia' },
  'Bureau': { en: 'Office', de: 'Büro', nl: 'Kantoor', it: 'Studio', es: 'Despacho', pl: 'Biuro' },
  'Entrée': { en: 'Entrance', de: 'Eingang', nl: 'Entree', it: 'Ingresso', es: 'Entrada', pl: 'Wejście' },
  'Salle de bain': { en: 'Bathroom', de: 'Badezimmer', nl: 'Badkamer', it: 'Bagno', es: 'Baño', pl: 'Łazienka' },
  'Jardin': { en: 'Garden', de: 'Garten', nl: 'Tuin', it: 'Giardino', es: 'Jardín', pl: 'Ogród' },
  // Les lieux des deux caméras du dehors (audit du 03/10) : sans entrée ici,
  // `CAMERAS()` les nommait « Garage » et « Terrasse » dans toutes les langues.
  'Garage': { en: 'Garage', de: 'Garage', nl: 'Garage', it: 'Garage', es: 'Garaje', pl: 'Garaż' },
  'Terrasse': { en: 'Terrace', de: 'Terrasse', nl: 'Terras', it: 'Terrazza', es: 'Terraza', pl: 'Taras' },
  // La zone des deux capteurs de plante (chantier Capteurs, étapes 2 et 3, § 12 ; C29) : une zone d'appareils, pas une pièce de Loggia. Polonais nouveau, à relire par Seba882.
  // La zone de Home Assistant où est Alex (G1-D8, 30/10) : la carte écrit le NOM de la zone, tel quel. Polonais nouveau.
  'Travail': { en: 'Work', de: 'Arbeit', nl: 'Werk', it: 'Lavoro', es: 'Trabajo', pl: 'Praca' },
  'Technique': { en: 'Utility room', de: 'Technikraum', nl: 'Technische ruimte', it: 'Locale tecnico', es: 'Cuarto técnico', pl: 'Pomieszczenie techniczne' },
};

/* La langue de la maison factice, posée une fois par `installerDemo`. Elle se
 * lit AVANT que le magasin mémoire ne remplace `localStorage` : après, le choix
 * venu de l'URL n'y serait plus. */
let LANGUE_DEMO = 'fr';

/** Le nom d'un lieu dans la langue de la démonstration. */
const lieu = (fr) => (LIEUX[fr] && LIEUX[fr][LANGUE_DEMO]) || fr;

/* Les deux cameras. Une fonction, pas une table : leurs noms sont des lieux,
 * et la langue n'est connue qu'apres l'import. */
/* Quatre cameras, dont une hors ligne : assez pour que la vue Securite
 * ressemble a une vraie maison et que « cameras par ligne » ait un sens, et la
 * hors-ligne garde son role — c'est elle que la carte « A surveiller » signale. */
const CAMERAS = () => [
  { name: lieu('Jardin'), online: false },
  { name: lieu('Entrée'), haid: 'camera.entree', online: true },
  { name: lieu('Garage'), haid: 'camera.garage', online: true },
  { name: lieu('Terrasse'), haid: 'camera.terrasse', online: true },
];

/* Les noms d'APPAREILS de la maison factice (23/09/2026).
 *
 * Meme raison que `LIEUX` : cette maison est inventee, ses appareils portent
 * les noms que NOUS avons ecrits. Une demonstration polonaise qui annonce
 * « Enceinte salon » ne montre pas ce qu'elle promet.
 *
 * Difference avec une VRAIE installation : la, un nom d'appareil est celui que
 * la maison a tape, et Loggia n'y touche jamais. Restent donc en l'etat, ici
 * aussi, les noms qu'une INTEGRATION donne — « System Monitor Memory use »,
 * « Home Assistant Core Update » — parce qu'ils sont anglais meme dans une
 * maison francaise, et les prenoms.
 *
 * Contrairement aux lieux, ces noms ne sont PAS des cles : `etiquette()` est
 * appliquee une fois, quand l'etat factice est bati.
 *
 * Un nom ABSENT d'ici sort en français, sans bruit : `etiquette()` rend tel
 * quel ce qu'elle ne connaît pas. Les rappels (« Arroser les plantes »),
 * leurs listes (« Liste partagée »), l'agenda, treize états (« Porte de
 * garage », « Baie vitrée »…) et les appareils du registre restaient ainsi
 * français dans une démo polonaise (audit du 03/10). Tout nom écrit en clair
 * passe donc par ici, et `tests/demo_noms.test.mjs` refuse celui qui n'a pas
 * ses six langues. Restent tels quels les noms d'intégration et les prénoms. */
const APPAREILS = {
  'humidité': { en: 'humidity', de: 'Luftfeuchte', nl: 'luchtvochtigheid', it: 'umidità', es: 'humedad', pl: 'wilgotność' },
  'température': { en: 'temperature', de: 'Temperatur', nl: 'temperatuur', it: 'temperatura', es: 'temperatura', pl: 'temperatura' },
  'Achat du jour': { en: 'Grid import today', de: 'Netzbezug heute', nl: 'Netafname vandaag', it: 'Prelievo di oggi', es: 'Compra de hoy', pl: 'Pobór z sieci dzisiaj' },
  'Alarme': { en: 'Alarm', de: 'Alarm', nl: 'Alarm', it: 'Allarme', es: 'Alarma', pl: 'Alarm' },
  'Rez-de-chaussée': { en: 'Ground floor', de: 'Erdgeschoss', nl: 'Begane grond', it: 'Piano terra', es: 'Planta baja', pl: 'Parter' },
  'Étage': { en: 'Upstairs', de: 'Obergeschoss', nl: 'Verdieping', it: 'Piano superiore', es: 'Piso superior', pl: 'Piętro' },
  'Coût du jour': { en: 'Cost today', de: 'Kosten heute', nl: 'Kosten vandaag', it: 'Costo di oggi', es: 'Coste de hoy', pl: 'Koszt dzisiaj' },
  'Revente du jour': { en: 'Feed-in today', de: 'Einspeisung heute', nl: 'Teruglevering vandaag', it: 'Rivendita di oggi', es: 'Venta de hoy', pl: 'Odsprzedaż dzisiaj' },
  'Collectes': { en: 'Waste collection', de: 'Abfuhr', nl: 'Inzameling', it: 'Raccolta', es: 'Recogida', pl: 'Odbiór odpadów' },
  'Anniversaires': { en: 'Birthdays', de: 'Geburtstage', nl: 'Verjaardagen', it: 'Compleanni', es: 'Cumpleaños', pl: 'Urodziny' },
  'Recyclables': { en: 'Recycling', de: 'Wertstoffe', nl: 'Recyclebaar', it: 'Riciclabili', es: 'Reciclables', pl: 'Surowce wtórne' },
  'Verre': { en: 'Glass', de: 'Glas', nl: 'Glas', it: 'Vetro', es: 'Vidrio', pl: 'Szkło' },
  // Lot E (ADR 0407) : les jours fériés et le jour ouvré (C8), l'orage (M19), les tomates du jardin (M10).
  'Jours fériés': { en: 'Public holidays', de: 'Feiertage', nl: 'Feestdagen', it: 'Festività', es: 'Días festivos', pl: 'Dni wolne od pracy' },
  'Jour ouvré': { en: 'Workday', de: 'Arbeitstag', nl: 'Werkdag', it: 'Giorno lavorativo', es: 'Día laborable', pl: 'Dzień roboczy' },
  'Jour de l’an': { en: 'New Year’s Day', de: 'Neujahr', nl: 'Nieuwjaarsdag', it: 'Capodanno', es: 'Año Nuevo', pl: 'Nowy Rok' },
  'Fête du Travail': { en: 'Labour Day', de: 'Tag der Arbeit', nl: 'Dag van de Arbeid', it: 'Festa dei lavoratori', es: 'Día del Trabajo', pl: 'Święto Pracy' },
  'Fête nationale': { en: 'National Day', de: 'Nationalfeiertag', nl: 'Nationale feestdag', it: 'Festa nazionale', es: 'Fiesta nacional', pl: 'Święto narodowe' },
  'Assomption': { en: 'Assumption Day', de: 'Mariä Himmelfahrt', nl: 'Maria-Tenhemelopneming', it: 'Assunzione', es: 'Asunción', pl: 'Wniebowzięcie' },
  'Toussaint': { en: 'All Saints’ Day', de: 'Allerheiligen', nl: 'Allerheiligen', it: 'Ognissanti', es: 'Todos los Santos', pl: 'Wszystkich Świętych' },
  'Noël': { en: 'Christmas Day', de: 'Weihnachten', nl: 'Kerstmis', it: 'Natale', es: 'Navidad', pl: 'Boże Narodzenie' },
  'Fête locale': { en: 'Local holiday', de: 'Lokaler Feiertag', nl: 'Lokale feestdag', it: 'Festa patronale', es: 'Fiesta local', pl: 'Święto lokalne' },
  'Vacances scolaires': { en: 'School holidays', de: 'Schulferien', nl: 'Schoolvakantie', it: 'Vacanze scolastiche', es: 'Vacaciones escolares', pl: 'Ferie szkolne' },
  'Compteur de foudre': { en: 'Lightning counter', de: 'Blitzzähler', nl: 'Bliksemteller', it: 'Contatore fulmini', es: 'Contador de rayos', pl: 'Licznik wyładowań' },
  'Distance de la foudre': { en: 'Lightning distance', de: 'Blitzentfernung', nl: 'Bliksemafstand', it: 'Distanza fulmini', es: 'Distancia de rayos', pl: 'Odległość wyładowań' },
  'Tomates': { en: 'Tomatoes', de: 'Tomaten', nl: 'Tomaten', it: 'Pomodori', es: 'Tomates', pl: 'Pomidory' },
  'Ordures ménagères': { en: 'Household waste', de: 'Restmüll', nl: 'Restafval', it: 'Rifiuti indifferenziati', es: 'Basura doméstica', pl: 'Odpady zmieszane' },
  'Repas du matin': { en: 'Morning meal', de: 'Morgenmahlzeit', nl: 'Ochtendmaaltijd', it: 'Pasto del mattino', es: 'Comida de la mañana', pl: 'Poranny posiłek' },
  'Repas du soir': { en: 'Evening meal', de: 'Abendmahlzeit', nl: 'Avondmaaltijd', it: 'Pasto della sera', es: 'Comida de la noche', pl: 'Wieczorny posiłek' },
  'Activer le programme': { en: 'Enable feeding plan', de: 'Fütterungsplan aktivieren', nl: 'Voerschema inschakelen', it: 'Attiva il programma', es: 'Activar el programa', pl: 'Włącz harmonogram karmienia' },
  'Alerte bac presque vide': { en: 'Low hopper alert', de: 'Warnung Futterbehälter fast leer', nl: 'Melding voerbak bijna leeg', it: 'Avviso serbatoio quasi vuoto', es: 'Aviso de depósito casi vacío', pl: 'Alert: zbiornik prawie pusty' },
  'Alarme : armement en partant': { en: 'Alarm: arm on leaving', de: 'Alarm: beim Verlassen scharf', nl: 'Alarm: inschakelen bij vertrek', it: 'Allarme: attiva quando esci', es: 'Alarma: armar al salir', pl: 'Alarm: uzbrojenie przy wyjściu' },
  'Ampoules': { en: 'Light bulbs', de: 'Glühbirnen', nl: 'Lampen', it: 'Lampadine', es: 'Bombillas', pl: 'Żarówki' },
  'Apéro': { en: 'Drinks', de: 'Aperitif', nl: 'Borrel', it: 'Aperitivo', es: 'Aperitivo', pl: 'Aperitif' },
  'Arrivée d’eau': { en: 'Water inlet', de: 'Wasserzulauf', nl: 'Wateraanvoer', it: 'Ingresso acqua', es: 'Entrada de agua', pl: 'Dopływ wody' },
  'Arrosage du potager': { en: 'Vegetable patch watering', de: 'Bewässerung Gemüsebeet', nl: 'Bewatering moestuin', it: 'Irrigazione dell’orto', es: 'Riego del huerto', pl: 'Podlewanie warzywnika' },
  'Arroser les plantes': { en: 'Water the plants', de: 'Pflanzen gießen', nl: 'Planten water geven', it: 'Annaffiare le piante', es: 'Regar las plantas', pl: 'Podlać rośliny' },
  'Aspirateur': { en: 'Vacuum', de: 'Staubsauger', nl: 'Stofzuiger', it: 'Aspirapolvere', es: 'Aspiradora', pl: 'Odkurzacz' },
  'Aspirateur Brosse latérale': { en: 'Vacuum Side brush', de: 'Staubsauger Seitenbürste', nl: 'Stofzuiger Zijborstel', it: 'Aspirapolvere Spazzola laterale', es: 'Aspiradora Cepillo lateral', pl: 'Odkurzacz Szczotka boczna' },
  'Aspirateur Brosse principale': { en: 'Vacuum Main brush', de: 'Staubsauger Hauptbürste', nl: 'Stofzuiger Hoofdborstel', it: 'Aspirapolvere Spazzola principale', es: 'Aspiradora Cepillo principal', pl: 'Odkurzacz Szczotka główna' },
  'Aspirateur Durée totale de nettoyage': { en: 'Vacuum Total cleaning time', de: 'Staubsauger Gesamtreinigungszeit', nl: 'Stofzuiger Totale schoonmaaktijd', it: 'Aspirapolvere Tempo totale di pulizia', es: 'Aspiradora Tiempo total de limpieza', pl: 'Odkurzacz Łączny czas sprzątania' },
  "Aspirateur Débit d'eau": { en: 'Vacuum Water flow', de: 'Staubsauger Wasserdurchfluss', nl: 'Stofzuiger Waterstroom', it: 'Aspirapolvere Flusso d’acqua', es: 'Aspiradora Caudal de agua', pl: 'Odkurzacz Przepływ wody' },
  'Aspirateur Détection tapis': { en: 'Vacuum Carpet detection', de: 'Staubsauger Teppicherkennung', nl: 'Stofzuiger Tapijtdetectie', it: 'Aspirapolvere Rilevamento tappeti', es: 'Aspiradora Detección de alfombras', pl: 'Odkurzacz Wykrywanie dywanów' },
  'Aspirateur Filtre': { en: 'Vacuum Filter', de: 'Staubsauger Filter', nl: 'Stofzuiger Filter', it: 'Aspirapolvere Filtro', es: 'Aspiradora Filtro', pl: 'Odkurzacz Filtr' },
  // Tranche robots 2 : la carte active, le compteur de passages, et le script et les interrupteurs de la variante `scripts`.
  'Aspirateur Carte active': { en: 'Vacuum Active map', de: 'Staubsauger Aktive Karte', nl: 'Stofzuiger Actieve kaart', it: 'Aspirapolvere Mappa attiva', es: 'Aspiradora Mapa activo', pl: 'Odkurzacz Aktywna mapa' },
  'Aspirateur Compteur de nettoyage': { en: 'Vacuum Clean count', de: 'Staubsauger Reinigungsdurchgänge', nl: 'Stofzuiger Aantal beurten', it: 'Aspirapolvere Numero di passaggi', es: 'Aspiradora Número de pasadas', pl: 'Odkurzacz Liczba przejazdów' },
  'Nettoyer les pièces choisies': { en: 'Clean the chosen rooms', de: 'Gewählte Räume reinigen', nl: 'Gekozen kamers schoonmaken', it: 'Pulire le stanze scelte', es: 'Limpiar las habitaciones elegidas', pl: 'Sprzątanie wybranych pokoi' },
  'Nettoyer le salon': { en: 'Clean the living room', de: 'Wohnzimmer reinigen', nl: 'Woonkamer schoonmaken', it: 'Pulire il soggiorno', es: 'Limpiar el salón', pl: 'Sprzątanie salonu' },
  'Nettoyer la cuisine': { en: 'Clean the kitchen', de: 'Küche reinigen', nl: 'Keuken schoonmaken', it: 'Pulire la cucina', es: 'Limpiar la cocina', pl: 'Sprzątanie kuchni' },
  // Ses scripts par rôle (passe bis de la tranche robots 2, 20/10 : `scripts-sans-pieces`, `scripts-avec-pieces`).
  'Nettoyer tout le logement': { en: 'Clean the whole home', de: 'Ganze Wohnung reinigen', nl: 'Hele woning schoonmaken', it: 'Pulire tutta la casa', es: 'Limpiar toda la casa', pl: 'Sprzątanie całego mieszkania' },
  'Pause de l’aspirateur': { en: 'Pause the vacuum', de: 'Staubsauger pausieren', nl: 'Stofzuiger pauzeren', it: 'Pausa dell’aspirapolvere', es: 'Pausa de la aspiradora', pl: 'Pauza odkurzacza' },
  'Reprendre l’aspirateur': { en: 'Resume the vacuum', de: 'Staubsauger fortsetzen', nl: 'Stofzuiger hervatten', it: 'Riprendere l’aspirapolvere', es: 'Reanudar la aspiradora', pl: 'Wznowienie odkurzacza' },
  'Retour à la base': { en: 'Return to base', de: 'Zurück zur Station', nl: 'Terug naar het station', it: 'Ritorno alla base', es: 'Volver a la base', pl: 'Powrót do stacji' },
  'Localiser l’aspirateur': { en: 'Locate the vacuum', de: 'Staubsauger finden', nl: 'Stofzuiger zoeken', it: 'Localizzare l’aspirapolvere', es: 'Localizar la aspiradora', pl: 'Lokalizacja odkurzacza' },
  'Arroser le jardin': { en: 'Water the garden', de: 'Garten gießen', nl: 'Tuin sproeien', it: 'Irrigare il giardino', es: 'Regar el jardín', pl: 'Podlewanie ogrodu' },
  'Aspirateur Mode avancé': { en: 'Vacuum Advanced mode', de: 'Staubsauger Erweiterter Modus', nl: 'Stofzuiger Geavanceerde modus', it: 'Aspirapolvere Modalità avanzata', es: 'Aspiradora Modo avanzado', pl: 'Odkurzacz Tryb zaawansowany' },
  'Aspirateur Mode de travail': { en: 'Vacuum Work mode', de: 'Staubsauger Arbeitsmodus', nl: 'Stofzuiger Werkmodus', it: 'Aspirapolvere Modalità di lavoro', es: 'Aspiradora Modo de trabajo', pl: 'Odkurzacz Tryb pracy' },
  'Aspirateur Nombre total de nettoyages': { en: 'Vacuum Total cleanings', de: 'Staubsauger Reinigungen gesamt', nl: 'Stofzuiger Aantal schoonmaakbeurten', it: 'Aspirapolvere Numero totale di pulizie', es: 'Aspiradora Número total de limpiezas', pl: 'Odkurzacz Łączna liczba sprzątań' },
  'Aspirateur Réinitialiser le filtre': { en: 'Vacuum Reset filter', de: 'Staubsauger Filter zurücksetzen', nl: 'Stofzuiger Filter resetten', it: 'Aspirapolvere Reimposta filtro', es: 'Aspiradora Reiniciar filtro', pl: 'Odkurzacz Zresetuj filtr' },
  'Aspirateur Serpillière': { en: 'Vacuum Mop', de: 'Staubsauger Wischmopp', nl: 'Stofzuiger Dweil', it: 'Aspirapolvere Panno', es: 'Aspiradora Mopa', pl: 'Odkurzacz Mop' },
  'Aspirateur Surface nettoyée': { en: 'Vacuum Cleaned area', de: 'Staubsauger Gereinigte Fläche', nl: 'Stofzuiger Schoongemaakt oppervlak', it: 'Aspirapolvere Superficie pulita', es: 'Aspiradora Superficie limpiada', pl: 'Odkurzacz Posprzątana powierzchnia' },
  'Aspirateur Surface totale nettoyée': { en: 'Vacuum Total cleaned area', de: 'Staubsauger Gesamte gereinigte Fläche', nl: 'Stofzuiger Totaal schoongemaakt oppervlak', it: 'Aspirapolvere Superficie totale pulita', es: 'Aspiradora Superficie total limpiada', pl: 'Odkurzacz Łączna posprzątana powierzchnia' },
  'Avant mise à jour': { en: 'Before update', de: 'Vor dem Update', nl: 'Voor de update', it: 'Prima dell’aggiornamento', es: 'Antes de actualizar', pl: 'Przed aktualizacją' },
  // Les sauvegardes automatiques (ADR 0314) : l'appareil « Backup », puis le nom que Home Assistant traduit.
  'Batterie rendu du jour': { en: 'Battery discharged today', de: 'Batterie heute entladen', nl: 'Batterij vandaag ontladen', it: 'Batteria scaricata oggi', es: 'Batería descargada hoy', pl: 'Bateria rozładowana dzisiaj' },
  'Batterie stocké du jour': { en: 'Battery charged today', de: 'Batterie heute geladen', nl: 'Batterij vandaag geladen', it: 'Batteria caricata oggi', es: 'Batería cargada hoy', pl: 'Bateria naładowana dzisiaj' },
  'Backup Dernière sauvegarde automatique réussie': { en: 'Backup Last successful automatic backup', de: 'Backup Letzte erfolgreiche automatische Sicherung', nl: 'Backup Laatste geslaagde automatische back-up', it: 'Backup Ultimo backup automatico riuscito', es: 'Backup Última copia automática correcta', pl: 'Backup Ostatnia udana automatyczna kopia' },
  'Backup Dernière tentative de sauvegarde automatique': { en: 'Backup Last attempted automatic backup', de: 'Backup Letzter Versuch einer automatischen Sicherung', nl: 'Backup Laatste poging tot automatische back-up', it: 'Backup Ultimo tentativo di backup automatico', es: 'Backup Último intento de copia automática', pl: 'Backup Ostatnia próba automatycznej kopii' },
  'Backup Prochaine sauvegarde automatique programmée': { en: 'Backup Next scheduled automatic backup', de: 'Backup Nächste geplante automatische Sicherung', nl: 'Backup Volgende geplande automatische back-up', it: 'Backup Prossimo backup automatico programmato', es: 'Backup Próxima copia automática programada', pl: 'Backup Następna zaplanowana automatyczna kopia' },
  'Backup État du gestionnaire de sauvegarde': { en: 'Backup Backup manager state', de: 'Backup Zustand der Sicherungsverwaltung', nl: 'Backup Status van back-upbeheer', it: 'Backup Stato del gestore dei backup', es: 'Backup Estado del gestor de copias', pl: 'Backup Stan menedżera kopii zapasowych' },
  'Baie vitrée': { en: 'Patio door', de: 'Terrassentür', nl: 'Schuifpui', it: 'Portafinestra', es: 'Ventanal', pl: 'Drzwi tarasowe' },
  'Basilic': { en: 'Basil', de: 'Basilikum', nl: 'Basilicum', it: 'Basilico', es: 'Albahaca', pl: 'Bazylia' },
  'Basilic conductivité': { en: 'Basil conductivity', de: 'Basilikum Leitfähigkeit', nl: 'Basilicum geleidbaarheid', it: 'Basilico conducibilità', es: 'Albahaca conductividad', pl: 'Bazylia przewodność' },
  'Basilic humidité du sol': { en: 'Basil soil moisture', de: 'Basilikum Bodenfeuchte', nl: 'Basilicum bodemvochtigheid', it: 'Basilico umidità del terreno', es: 'Albahaca humedad del suelo', pl: 'Bazylia wilgotność gleby' },
  'Basilic lumière': { en: 'Basil light', de: 'Basilikum Licht', nl: 'Basilicum licht', it: 'Basilico luce', es: 'Albahaca luz', pl: 'Bazylia światło' },
  'Basilic pile': { en: 'Basil battery', de: 'Basilikum Batterie', nl: 'Basilicum batterij', it: 'Basilico batteria', es: 'Albahaca batería', pl: 'Bazylia bateria' },
  'Basilic température': { en: 'Basil temperature', de: 'Basilikum Temperatur', nl: 'Basilicum temperatuur', it: 'Basilico temperatura', es: 'Albahaca temperatura', pl: 'Bazylia temperatura' },
  'Batterie maison': { en: 'Home battery', de: 'Hausbatterie', nl: 'Thuisbatterij', it: 'Batteria di casa', es: 'Batería de casa', pl: 'Bateria domowa' },
  'Batterie niveau': { en: 'Battery level', de: 'Batteriestand', nl: 'Batterijniveau', it: 'Livello batteria', es: 'Nivel de batería', pl: 'Poziom baterii' },
  // Le motif d'un passage interrompu (chantier IoT, § 10).
  'Bloqué sous le canapé': { en: 'Stuck under the sofa', de: 'Unter dem Sofa festgefahren', nl: 'Vast onder de bank', it: 'Bloccato sotto il divano', es: 'Atascado bajo el sofá', pl: 'Utknął pod kanapą' },
  'Borne de recharge': { en: 'Charging station', de: 'Ladestation', nl: 'Laadpaal', it: 'Stazione di ricarica', es: 'Punto de recarga', pl: 'Stacja ładowania' },
  // Chantier G3 (ADR 0302) : la borne, ses entités, les deux onduleurs, le chauffe-eau, Tempo, le prix spot.
  'Borne de recharge branchée': { en: 'Charging station plugged in', de: 'Ladestation eingesteckt', nl: 'Laadpaal aangesloten', it: 'Stazione di ricarica collegata', es: 'Punto de recarga conectado', pl: 'Stacja ładowania podłączona' },
  'Borne de recharge charge': { en: 'Charging station charging', de: 'Ladestation Laden', nl: 'Laadpaal laden', it: 'Stazione di ricarica carica', es: 'Punto de recarga carga', pl: 'Stacja ładowania ładowanie' },
  'Borne de recharge courant maximum': { en: 'Charging station maximum current', de: 'Ladestation Maximalstrom', nl: 'Laadpaal maximale stroom', it: 'Stazione di ricarica corrente massima', es: 'Punto de recarga corriente máxima', pl: 'Stacja ładowania prąd maksymalny' },
  'Borne de recharge énergie': { en: 'Charging station energy', de: 'Ladestation Energie', nl: 'Laadpaal energie', it: 'Stazione di ricarica energia', es: 'Punto de recarga energía', pl: 'Stacja ładowania energia' },
  'Borne de recharge état': { en: 'Charging station status', de: 'Ladestation Status', nl: 'Laadpaal status', it: 'Stazione di ricarica stato', es: 'Punto de recarga estado', pl: 'Stacja ładowania stan' },
  'Couleur Tempo du jour': { en: 'Today’s Tempo colour', de: 'Tempo-Farbe heute', nl: 'Tempo-kleur vandaag', it: 'Colore Tempo di oggi', es: 'Color Tempo de hoy', pl: 'Kolor Tempo dzisiaj' },
  'Couleur Tempo de demain': { en: 'Tomorrow’s Tempo colour', de: 'Tempo-Farbe morgen', nl: 'Tempo-kleur morgen', it: 'Colore Tempo di domani', es: 'Color Tempo de mañana', pl: 'Kolor Tempo jutro' },
  'Onduleur est': { en: 'East inverter', de: 'Wechselrichter Ost', nl: 'Omvormer oost', it: 'Inverter est', es: 'Inversor este', pl: 'Falownik wschód' },
  'Onduleur est du jour': { en: 'East inverter today', de: 'Wechselrichter Ost heute', nl: 'Omvormer oost vandaag', it: 'Inverter est oggi', es: 'Inversor este hoy', pl: 'Falownik wschód dzisiaj' },
  'Onduleur ouest': { en: 'West inverter', de: 'Wechselrichter West', nl: 'Omvormer west', it: 'Inverter ovest', es: 'Inversor oeste', pl: 'Falownik zachód' },
  'Onduleur ouest du jour': { en: 'West inverter today', de: 'Wechselrichter West heute', nl: 'Omvormer west vandaag', it: 'Inverter ovest oggi', es: 'Inversor oeste hoy', pl: 'Falownik zachód dzisiaj' },
  'Prix spot': { en: 'Spot price', de: 'Spotpreis', nl: 'Spotprijs', it: 'Prezzo spot', es: 'Precio spot', pl: 'Cena spot' },
  'Bouton Cuisine': { en: 'Kitchen button', de: 'Taster Küche', nl: 'Knop keuken', it: 'Pulsante cucina', es: 'Botón cocina', pl: 'Przycisk kuchnia' },
  'Boîtier TV': { en: 'TV box', de: 'TV-Box', nl: 'Tv-box', it: 'Box TV', es: 'Reproductor de TV', pl: 'Przystawka TV' },
  'Café avec Sam': { en: 'Coffee with Sam', de: 'Kaffee mit Sam', nl: 'Koffie met Sam', it: 'Caffè con Sam', es: 'Café con Sam', pl: 'Kawa z Samem' },
  'Calendrier maison': { en: 'Home calendar', de: 'Kalender Zuhause', nl: 'Agenda thuis', it: 'Calendario di casa', es: 'Calendario de casa', pl: 'Kalendarz domowy' },
  'Caméra': { en: 'Camera', de: 'Kamera', nl: 'Camera', it: 'Telecamera', es: 'Cámara', pl: 'Kamera' },
  'Caméra entrée': { en: 'Entrance camera', de: 'Kamera Eingang', nl: 'Camera entree', it: 'Telecamera ingresso', es: 'Cámara entrada', pl: 'Kamera wejście' },
  'Caméra entrée Détection de mouvement': { en: 'Entrance camera Motion detection', de: 'Kamera Eingang Bewegungserkennung', nl: 'Camera entree Bewegingsdetectie', it: 'Telecamera ingresso Rilevamento movimento', es: 'Cámara entrada Detección de movimiento', pl: 'Kamera wejście Wykrywanie ruchu' },
  'Caméra entrée Détection des pleurs': { en: 'Entrance camera Crying detection', de: 'Kamera Eingang Weinerkennung', nl: 'Camera entree Huildetectie', it: 'Telecamera ingresso Rilevamento pianto', es: 'Cámara entrada Detección de llanto', pl: 'Kamera wejście Wykrywanie płaczu' },
  'Caméra entrée Mode privé': { en: 'Entrance camera Privacy mode', de: 'Kamera Eingang Privatmodus', nl: 'Camera entree Privémodus', it: 'Telecamera ingresso Modalità privata', es: 'Cámara entrada Modo privado', pl: 'Kamera wejście Tryb prywatny' },
  'Caméra entrée Mouvement': { en: 'Entrance camera Motion', de: 'Kamera Eingang Bewegung', nl: 'Camera entree Beweging', it: 'Telecamera ingresso Movimento', es: 'Cámara entrada Movimiento', pl: 'Kamera wejście Ruch' },
  'Fenêtre chambre Poignée': { en: 'Bedroom window Handle', de: 'Fenster Schlafzimmer Griff', nl: 'Raam slaapkamer Handgreep', it: 'Finestra camera Maniglia', es: 'Ventana dormitorio Manilla', pl: 'Okno sypialnia Klamka' },
  'Caméra entrée Pleurs': { en: 'Entrance camera Crying', de: 'Kamera Eingang Weinen', nl: 'Camera entree Huilen', it: 'Telecamera ingresso Pianto', es: 'Cámara entrada Llanto', pl: 'Kamera wejście Płacz' },
  'Caméra entrée Position': { en: 'Entrance camera Position', de: 'Kamera Eingang Position', nl: 'Camera entree Positie', it: 'Telecamera ingresso Posizione', es: 'Cámara entrada Posición', pl: 'Kamera wejście Pozycja' },
  'Caméra entrée Personne': { en: 'Entrance camera Person', de: 'Kamera Eingang Person', nl: 'Camera entree Persoon', it: 'Telecamera ingresso Persona', es: 'Cámara entrada Persona', pl: 'Kamera wejście Osoba' },
  'Caméra entrée Sonnette': { en: 'Entrance camera Doorbell', de: 'Kamera Eingang Klingel', nl: 'Camera entree Deurbel', it: 'Telecamera ingresso Campanello', es: 'Cámara entrada Timbre', pl: 'Kamera wejście Dzwonek' },
  'Caméra entrée Colis': { en: 'Entrance camera Package', de: 'Kamera Eingang Paket', nl: 'Camera entree Pakket', it: 'Telecamera ingresso Pacco', es: 'Cámara entrada Paquete', pl: 'Kamera wejście Paczka' },
  'Caméra entrée Suivi de mouvement': { en: 'Entrance camera Motion tracking', de: 'Kamera Eingang Bewegungsverfolgung', nl: 'Camera entree Bewegingsvolging', it: 'Telecamera ingresso Inseguimento movimento', es: 'Cámara entrada Seguimiento de movimiento', pl: 'Kamera wejście Śledzenie ruchu' },
  'Caméra entrée Voyant': { en: 'Entrance camera Indicator light', de: 'Kamera Eingang Kontrollleuchte', nl: 'Camera entree Indicatielampje', it: 'Telecamera ingresso Spia', es: 'Cámara entrada Piloto', pl: 'Kamera wejście Kontrolka' },
  'Carte météo animée': { en: 'Animated weather map', de: 'Animierte Wetterkarte', nl: 'Geanimeerde weerkaart', it: 'Mappa meteo animata', es: 'Mapa del tiempo animado', pl: 'Animowana mapa pogody' },
  'Chauffage : consigne de nuit': { en: 'Heating: night setpoint', de: 'Heizung: Nachttemperatur', nl: 'Verwarming: nachtinstelling', it: 'Riscaldamento: temperatura notturna', es: 'Calefacción: consigna nocturna', pl: 'Ogrzewanie: temperatura nocna' },
  'Cinéma': { en: 'Cinema', de: 'Kino', nl: 'Bioscoop', it: 'Cinema', es: 'Cine', pl: 'Kino' },
  'Climatisation': { en: 'Air conditioner', de: 'Klimaanlage', nl: 'Airconditioner', it: 'Climatizzatore', es: 'Aire acondicionado', pl: 'Klimatyzator' },
  'Consommation heures creuses': { en: 'Off-peak consumption', de: 'Verbrauch Nebenzeit', nl: 'Verbruik daltarief', it: 'Consumo fuori punta', es: 'Consumo en horas valle', pl: 'Zużycie poza szczytem' },
  'Consommation heures pleines': { en: 'Peak consumption', de: 'Verbrauch Hauptzeit', nl: 'Verbruik piektarief', it: 'Consumo di punta', es: 'Consumo en horas punta', pl: 'Zużycie w szczycie' },
  'Contrôle chaudière': { en: 'Boiler service', de: 'Heizungswartung', nl: 'Onderhoud cv-ketel', it: 'Controllo caldaia', es: 'Revisión de la caldera', pl: 'Przegląd kotła' },
  'Courses': { en: 'Shopping', de: 'Einkäufe', nl: 'Boodschappen', it: 'Spesa', es: 'Compras', pl: 'Zakupy' },
  'Croquettes distribuées aujourd’hui': { en: 'Kibble served today', de: 'Heute ausgegebenes Futter', nl: 'Vandaag gegeven brokken', it: 'Crocchette erogate oggi', es: 'Pienso servido hoy', pl: 'Karma wydana dzisiaj' },
  'Croquettes du chat': { en: 'Cat food', de: 'Katzenfutter', nl: 'Kattenbrokjes', it: 'Crocchette del gatto', es: 'Pienso del gato', pl: 'Karma dla kota' },
  'Croquettes du midi': { en: 'Midday kibble', de: 'Mittagsfutter', nl: 'Middagbrokjes', it: 'Crocchette di mezzogiorno', es: 'Pienso del mediodía', pl: 'Karma w południe' },
  'Croquettes matin et soir': { en: 'Kibble morning and evening', de: 'Futter morgens und abends', nl: 'Brokjes ’s ochtends en ’s avonds', it: 'Crocchette mattina e sera', es: 'Pienso mañana y noche', pl: 'Karma rano i wieczorem' },
  'Croquettes presque épuisées': { en: 'Food low', de: 'Futter fast leer', nl: 'Voer bijna op', it: 'Crocchette quasi finite', es: 'Pienso casi agotado', pl: 'Mało karmy' },
  'Dernier repas': { en: 'Last feed', de: 'Letzte Fütterung', nl: 'Laatste voerbeurt', it: 'Ultimo pasto', es: 'Última comida', pl: 'Ostatni posiłek' },
  'Distribuer': { en: 'Serve', de: 'Ausgeben', nl: 'Geven', it: 'Eroga', es: 'Servir', pl: 'Wydaj' },
  'Distributeur de croquettes': { en: 'Pet feeder', de: 'Futterautomat', nl: 'Voerautomaat', it: 'Distributore di crocchette', es: 'Comedero automático', pl: 'Podajnik karmy' },
  'Distribution manuelle': { en: 'Manual feed', de: 'Manuelle Fütterung', nl: 'Handmatig voeren', it: 'Erogazione manuale', es: 'Dispensación manual', pl: 'Karmienie ręczne' },
  'Déshydratant': { en: 'Desiccant', de: 'Trockenmittel', nl: 'Droogmiddel', it: 'Essiccante', es: 'Desecante', pl: 'Pochłaniacz wilgoci' },
  'Délestage du chauffe-eau': { en: 'Water heater load shedding', de: 'Lastabwurf Warmwasserspeicher', nl: 'Afschakeling boiler', it: 'Distacco dello scaldacqua', es: 'Deslastre del calentador', pl: 'Odłączanie bojlera' },
  'Détecteur de fumée cuisine': { en: 'Kitchen smoke detector', de: 'Rauchmelder Küche', nl: 'Rookmelder keuken', it: 'Rilevatore di fumo cucina', es: 'Detector de humo cocina', pl: 'Czujnik dymu kuchnia' },
  'Détecteur de fumée entrée': { en: 'Entrance smoke detector', de: 'Rauchmelder Eingang', nl: 'Rookmelder entree', it: 'Rilevatore di fumo ingresso', es: 'Detector de humo entrada', pl: 'Czujnik dymu wejście' },
  'Détecteur de monoxyde salon': { en: 'Living room CO detector', de: 'CO-Melder Wohnzimmer', nl: 'CO-melder woonkamer', it: 'Rilevatore di CO soggiorno', es: 'Detector de CO salón', pl: 'Czujnik czadu salon' },
  'Echo de la cuisine': { en: 'Kitchen Echo', de: 'Echo Küche', nl: 'Echo keuken', it: 'Echo cucina', es: 'Echo cocina', pl: 'Echo kuchnia' },
  // Les lecteurs de sa maquette « Cartes médias » (chantier Médias, § 8). L'officielle et sa jumelle HACS portent les mêmes mots, dans chaque langue :
  // c'est ainsi que l'appariement les retrouve. Les noms de produit (« Echo Dot », « Apple TV 4K ») se lisent pareil partout. Polonais nouveau, à relire par Seba882.
  'Apple TV Chambre': { en: 'Bedroom Apple TV', de: 'Apple TV Schlafzimmer', nl: 'Apple TV slaapkamer', it: 'Apple TV camera', es: 'Apple TV dormitorio', pl: 'Apple TV sypialnia' },
  'Echo Dot - Chambre': { en: 'Echo Dot - Bedroom', de: 'Echo Dot - Schlafzimmer', nl: 'Echo Dot - Slaapkamer', it: 'Echo Dot - Camera', es: 'Echo Dot - Dormitorio', pl: 'Echo Dot - Sypialnia' },
  'Echo Dot Chambre': { en: 'Echo Dot Bedroom', de: 'Echo Dot Schlafzimmer', nl: 'Echo Dot Slaapkamer', it: 'Echo Dot Camera', es: 'Echo Dot Dormitorio', pl: 'Echo Dot Sypialnia' },
  'Echo Show Salon': { en: 'Living room Echo Show', de: 'Echo Show Wohnzimmer', nl: 'Echo Show woonkamer', it: 'Echo Show soggiorno', es: 'Echo Show salón', pl: 'Echo Show salon' },
  'Echo Dot - Bureau': { en: 'Echo Dot - Office', de: 'Echo Dot - Büro', nl: 'Echo Dot - Kantoor', it: 'Echo Dot - Studio', es: 'Echo Dot - Despacho', pl: 'Echo Dot - Biuro' },
  'Partout': { en: 'Everywhere', de: 'Überall', nl: 'Overal', it: 'Ovunque', es: 'En todas partes', pl: 'Wszędzie' },
  // La console du salon (lot G, M22) : un nom de produit se lit pareil partout.
  'Console Salon': { en: 'Living room console', de: 'Konsole Wohnzimmer', nl: 'Console woonkamer', it: 'Console soggiorno', es: 'Consola salón', pl: 'Konsola salon' },
  'Xbox Series X': { en: 'Xbox Series X', de: 'Xbox Series X', nl: 'Xbox Series X', it: 'Xbox Series X', es: 'Xbox Series X', pl: 'Xbox Series X' },
  'Apple TV 4K': { en: 'Apple TV 4K', de: 'Apple TV 4K', nl: 'Apple TV 4K', it: 'Apple TV 4K', es: 'Apple TV 4K', pl: 'Apple TV 4K' },
  'Echo Dot (3e génération)': { en: 'Echo Dot (3rd Gen)', de: 'Echo Dot (3. Generation)', nl: 'Echo Dot (3e generatie)', it: 'Echo Dot (3ª generazione)', es: 'Echo Dot (3.ª generación)', pl: 'Echo Dot (3. generacji)' },
  'Echo Dot': { en: 'Echo Dot', de: 'Echo Dot', nl: 'Echo Dot', it: 'Echo Dot', es: 'Echo Dot', pl: 'Echo Dot' },
  'Echo': { en: 'Echo', de: 'Echo', nl: 'Echo', it: 'Echo', es: 'Echo', pl: 'Echo' },
  'Echo Show': { en: 'Echo Show', de: 'Echo Show', nl: 'Echo Show', it: 'Echo Show', es: 'Echo Show', pl: 'Echo Show' },
  'Annoncer': { en: 'Announce', de: 'Durchsage', nl: 'Aankondigen', it: 'Annuncia', es: 'Anunciar', pl: 'Ogłoś' },
  'Parler': { en: 'Speak', de: 'Sprechen', nl: 'Spreken', it: 'Parla', es: 'Hablar', pl: 'Mów' },
  'Annonces': { en: 'Announcements', de: 'Durchsagen', nl: 'Aankondigingen', it: 'Annunci', es: 'Anuncios', pl: 'Ogłoszenia' },
  'Prochaine alarme': { en: 'Next alarm', de: 'Nächster Wecker', nl: 'Volgende wekker', it: 'Prossima sveglia', es: 'Próxima alarma', pl: 'Następny alarm' },
  'Enceinte': { en: 'Speaker', de: 'Lautsprecher', nl: 'Speaker', it: 'Diffusore', es: 'Altavoz', pl: 'Głośnik' },
  'Enceinte salon': { en: 'Living room speaker', de: 'Lautsprecher Wohnzimmer', nl: 'Speaker woonkamer', it: 'Diffusore soggiorno', es: 'Altavoz salón', pl: 'Głośnik salon' },
  'En ligne': { en: 'Online', de: 'Online', nl: 'Online', it: 'Online', es: 'En línea', pl: 'Online' },
  'Erreur du distributeur': { en: 'Feeder error', de: 'Fehler des Futterautomaten', nl: 'Fout voerautomaat', it: 'Errore del distributore', es: 'Error del comedero', pl: 'Błąd podajnika' },
  // La mangeoire et la seconde erreur de l'Aqara (passe bis de l'étape 2 IoT, 19/10). Polonais nouveau, à relire par Seba882 : les quatre noms qui suivent.
  'Erreur moteur': { en: 'Motor error', de: 'Motorfehler', nl: 'Motorfout', it: 'Errore motore', es: 'Error del motor', pl: 'Błąd silnika' },
  'Taille de ration': { en: 'Serving size', de: 'Portionsgröße', nl: 'Portiegrootte', it: 'Dimensione della razione', es: 'Tamaño de la ración', pl: 'Wielkość porcji' },
  'Poids d’une portion': { en: 'Portion weight', de: 'Gewicht einer Portion', nl: 'Gewicht van een portie', it: 'Peso di una porzione', es: 'Peso de una porción', pl: 'Waga porcji' },
  'Portions distribuées aujourd’hui': { en: 'Portions served today', de: 'Heute ausgegebene Portionen', nl: 'Vandaag gegeven porties', it: 'Porzioni erogate oggi', es: 'Porciones servidas hoy', pl: 'Porcje wydane dzisiaj' },
  'État de la distribution': { en: 'Dispenser state', de: 'Ausgabestatus', nl: 'Status van de uitgifte', it: 'Stato dell’erogazione', es: 'Estado de la dispensación', pl: 'Stan wydawania' },
  'Fenêtre chambre': { en: 'Bedroom window', de: 'Fenster Schlafzimmer', nl: 'Raam slaapkamer', it: 'Finestra camera', es: 'Ventana dormitorio', pl: 'Okno sypialnia' },
  'Fenêtre salon': { en: 'Living room window', de: 'Fenster Wohnzimmer', nl: 'Raam woonkamer', it: 'Finestra soggiorno', es: 'Ventana salón', pl: 'Okno salon' },
  'Fermer les volets du bureau': { en: 'Close the office blinds', de: 'Rollläden im Büro schließen', nl: 'Rolluiken in het kantoor sluiten', it: 'Chiudere le tapparelle dello studio', es: 'Cerrar las persianas del despacho', pl: 'Zamknąć rolety w biurze' },
  'Fréquence du déshydratant': { en: 'Desiccant frequency', de: 'Wechselintervall Trockenmittel', nl: 'Vervangfrequentie droogmiddel', it: 'Frequenza dell’essiccante', es: 'Frecuencia del desecante', pl: 'Częstotliwość wymiany pochłaniacza' },
  'Fuite sous l’évier': { en: 'Leak under the sink', de: 'Leck unter der Spüle', nl: 'Lekkage onder de gootsteen', it: 'Perdita sotto il lavello', es: 'Fuga bajo el fregadero', pl: 'Wyciek pod zlewem' },
  'Injection du jour': { en: 'Today’s export', de: 'Einspeisung heute', nl: 'Teruglevering vandaag', it: 'Immissione di oggi', es: 'Inyección de hoy', pl: 'Oddanie dzisiaj' },
  'Interrupteur Chambre': { en: 'Bedroom switch', de: 'Schalter Schlafzimmer', nl: 'Schakelaar slaapkamer', it: 'Interruttore camera', es: 'Interruptor dormitorio', pl: 'Włącznik sypialnia' },
  'Interrupteur Couloir': { en: 'Hallway switch', de: 'Schalter Flur', nl: 'Schakelaar gang', it: 'Interruttore corridoio', es: 'Interruptor pasillo', pl: 'Włącznik korytarz' },
  'Invité': { en: 'Guest', de: 'Gast', nl: 'Gast', it: 'Ospite', es: 'Invitado', pl: 'Gość' },
  'Je rentre': { en: 'Coming home', de: 'Ich komme heim', nl: 'Ik kom thuis', it: 'Torno a casa', es: 'Vuelvo a casa', pl: 'Wracam' },
  'Lave-linge terminé': { en: 'Washing machine finished', de: 'Waschmaschine fertig', nl: 'Wasmachine klaar', it: 'Lavatrice finita', es: 'Lavadora terminada', pl: 'Pralka skończyła' },
  'Liste partagée': { en: 'Shared list', de: 'Geteilte Liste', nl: 'Gedeelde lijst', it: 'Lista condivisa', es: 'Lista compartida', pl: 'Lista wspólna' },
  'Livrable client': { en: 'Client deliverable', de: 'Abgabe beim Kunden', nl: 'Oplevering klant', it: 'Consegna al cliente', es: 'Entrega al cliente', pl: 'Oddanie projektu klientowi' },
  'Poste de nuit': { en: 'Night shift', de: 'Nachtschicht', nl: 'Nachtdienst', it: 'Turno di notte', es: 'Turno de noche', pl: 'Nocna zmiana' },
  'Livraison colis': { en: 'Parcel delivery', de: 'Paketzustellung', nl: 'Pakketbezorging', it: 'Consegna pacco', es: 'Entrega de paquete', pl: 'Dostawa paczki' },
  'Lumière couloir la nuit': { en: 'Hallway light at night', de: 'Flurlicht bei Nacht', nl: 'Ganglicht ’s nachts', it: 'Luce corridoio di notte', es: 'Luz del pasillo de noche', pl: 'Światło korytarza w nocy' },
  'Maison': { en: 'Home', de: 'Zu Hause', nl: 'Huis', it: 'Casa', es: 'Casa', pl: 'Dom' },
  'Mode de distribution': { en: 'Feeding mode', de: 'Fütterungsmodus', nl: 'Voermodus', it: 'Modalità di erogazione', es: 'Modo de dispensación', pl: 'Tryb karmienia' },
  'Module fil pilote': { en: 'Pilot wire module', de: 'Fil-Pilote-Modul', nl: 'Fil-pilote-module', it: 'Modulo filo pilota', es: 'Módulo de hilo piloto', pl: 'Moduł fil pilote' },
  'Mouvement entrée': { en: 'Entrance motion', de: 'Bewegung Eingang', nl: 'Beweging entree', it: 'Movimento ingresso', es: 'Movimiento entrada', pl: 'Ruch wejście' },
  'Météo': { en: 'Weather', de: 'Wetter', nl: 'Weer', it: 'Meteo', es: 'Tiempo', pl: 'Pogoda' },
  'Nuit': { en: 'Night', de: 'Nacht', nl: 'Nacht', it: 'Notte', es: 'Noche', pl: 'Noc' },
  'Part fossile du réseau': { en: 'Fossil share of the grid', de: 'Fossiler Anteil im Netz', nl: 'Fossiel aandeel van het net', it: 'Quota fossile della rete', es: 'Parte fósil de la red', pl: 'Udział paliw kopalnych w sieci' },
  'Intensité carbone du réseau': { en: 'Grid carbon intensity', de: 'CO₂-Intensität des Netzes', nl: 'Koolstofintensiteit van het net', it: 'Intensità di carbonio della rete', es: 'Intensidad de carbono de la red', pl: 'Intensywność emisji CO₂ w sieci' },
  // Les aires de la tondeuse au carnet des robots (chantier IoT, § 10) : le nom de leur interrupteur, sans « Tondeuse Zone ».
  'Côté garage': { en: 'Garage side', de: 'Garagenseite', nl: 'Garagekant', it: 'Lato garage', es: 'Lado garaje', pl: 'Przy garażu' },
  'Pelouse arrière': { en: 'Back lawn', de: 'Rasen hinten', nl: 'Achtergazon', it: 'Prato dietro', es: 'Césped trasero', pl: 'Trawnik z tyłu' },
  'Pelouse avant': { en: 'Front lawn', de: 'Rasen vorne', nl: 'Voorgazon', it: 'Prato davanti', es: 'Césped delantero', pl: 'Trawnik z przodu' },
  'Pile porte entrée': { en: 'Entrance door battery', de: 'Batterie Eingangstür', nl: 'Batterij voordeur', it: 'Batteria porta ingresso', es: 'Batería puerta entrada', pl: 'Bateria drzwi wejściowych' },
  'Plafonnier': { en: 'Ceiling light', de: 'Deckenleuchte', nl: 'Plafondlamp', it: 'Plafoniera', es: 'Plafón', pl: 'Lampa sufitowa' },
  'Planning radiateur bureau': { en: 'Office radiator schedule', de: 'Zeitplan Heizkörper Büro', nl: 'Schema radiator kantoor', it: 'Programma radiatore studio', es: 'Programa radiador despacho', pl: 'Harmonogram grzejnika biuro' },
  // Le motif d'un passage interrompu, tel qu'un appareil le publie dans la langue de la maison (chantier IoT, § 10).
  'Pluie détectée': { en: 'Rain detected', de: 'Regen erkannt', nl: 'Regen gedetecteerd', it: 'Pioggia rilevata', es: 'Lluvia detectada', pl: 'Wykryto deszcz' },
  'Point d’équipe': { en: 'Team meeting', de: 'Teambesprechung', nl: 'Teamoverleg', it: 'Riunione di team', es: 'Reunión de equipo', pl: 'Spotkanie zespołu' },
  'Poêle': { en: 'Stove', de: 'Ofen', nl: 'Kachel', it: 'Stufa', es: 'Estufa', pl: 'Piec' },
  'Poêle Timer': { en: 'Stove Timer', de: 'Ofen Timer', nl: 'Kachel Timer', it: 'Stufa Timer', es: 'Estufa Timer', pl: 'Piec Timer' },
  'Poêle Puissance': { en: 'Stove Power', de: 'Ofen Leistung', nl: 'Kachel Vermogen', it: 'Stufa Potenza', es: 'Estufa Potencia', pl: 'Piec Moc' },
  'Poêle Ventilateur ambiance': { en: 'Stove Room fan', de: 'Ofen Raumlüfter', nl: 'Kachel Ruimteventilator', it: 'Stufa Ventilatore ambiente', es: 'Estufa Ventilador ambiente', pl: 'Piec Wentylator pomieszczenia' },
  'Poêle Eco Stop': { en: 'Stove Eco Stop', de: 'Ofen Eco Stop', nl: 'Kachel Eco Stop', it: 'Stufa Eco Stop', es: 'Estufa Eco Stop', pl: 'Piec Eco Stop' },
  'Poêle Silence': { en: 'Stove Silent', de: 'Ofen Leise', nl: 'Kachel Stil', it: 'Stufa Silenzio', es: 'Estufa Silencio', pl: 'Piec Cisza' },
  'Poêle Température des fumées': { en: 'Stove Flue gas temperature', de: 'Ofen Abgastemperatur', nl: 'Kachel Rookgastemperatuur', it: 'Stufa Temperatura fumi', es: 'Estufa Temperatura de humos', pl: 'Piec Temperatura spalin' },
  'Poêle Heures avant entretien': { en: 'Stove Hours to service', de: 'Ofen Stunden bis Wartung', nl: 'Kachel Uren tot onderhoud', it: 'Stufa Ore alla manutenzione', es: 'Estufa Horas hasta mantenimiento', pl: 'Piec Godziny do serwisu' },
  'Poêle à granulés': { en: 'Pellet stove', de: 'Pelletofen', nl: 'Pelletkachel', it: 'Stufa a pellet', es: 'Estufa de pellets', pl: 'Piec na pellet' },
  // L'apostrophe droite du capteur de la porte, la courbe de sa serrure : deux clés.
  "Porte d'entrée": { en: 'Front door', de: 'Eingangstür', nl: 'Voordeur', it: 'Porta d’ingresso', es: 'Puerta de entrada', pl: 'Drzwi wejściowe' },
  'Porte de garage': { en: 'Garage door', de: 'Garagentor', nl: 'Garagedeur', it: 'Porta del garage', es: 'Puerta del garaje', pl: 'Brama garażowa' },
  'Porte de service': { en: 'Back door', de: 'Hintertür', nl: 'Achterdeur', it: 'Porta di servizio', es: 'Puerta de servicio', pl: 'Tylne drzwi' },
  'Porte d’entrée': { en: 'Front door', de: 'Eingangstür', nl: 'Voordeur', it: 'Porta d’ingresso', es: 'Puerta de entrada', pl: 'Drzwi wejściowe' },
  'Portion du distributeur': { en: 'Feeder portion', de: 'Portion des Futterautomaten', nl: 'Portie voederautomaat', it: 'Porzione del distributore', es: 'Ración del dispensador', pl: 'Porcja podajnika' },
  'Prendre les médicaments': { en: 'Take the medication', de: 'Medikamente nehmen', nl: 'Medicijnen innemen', it: 'Prendere le medicine', es: 'Tomar los medicamentos', pl: 'Wziąć leki' },
  'Prochain repas': { en: 'Next feed', de: 'Nächste Fütterung', nl: 'Volgende voerbeurt', it: 'Prossimo pasto', es: 'Próxima comida', pl: 'Następny posiłek' },
  'Production du jour': { en: 'Today’s production', de: 'Erzeugung heute', nl: 'Productie vandaag', it: 'Produzione di oggi', es: 'Producción de hoy', pl: 'Produkcja dzisiaj' },
  'Production solaire': { en: 'Solar production', de: 'Solarerzeugung', nl: 'Zonneproductie', it: 'Produzione solare', es: 'Producción solar', pl: 'Produkcja słoneczna' },
  'Programme des repas': { en: 'Feeding schedule', de: 'Fütterungsplan', nl: 'Voerschema', it: 'Programma dei pasti', es: 'Programa de comidas', pl: 'Harmonogram posiłków' },
  'Quantité de la distribution manuelle': { en: 'Manual feed quantity', de: 'Menge der manuellen Fütterung', nl: 'Hoeveelheid handmatig voeren', it: 'Quantità dell’erogazione manuale', es: 'Cantidad de la dispensación manual', pl: 'Ilość karmienia ręcznego' },
  'Quantité distribuée aujourd’hui': { en: 'Amount fed today', de: 'Heute ausgegebene Menge', nl: 'Vandaag gegeven hoeveelheid', it: 'Quantità erogata oggi', es: 'Cantidad servida hoy', pl: 'Ilość wydana dzisiaj' },
  "Qualité de l'air": { en: 'Air quality', de: 'Luftqualität', nl: 'Luchtkwaliteit', it: 'Qualità dell’aria', es: 'Calidad del aire', pl: 'Jakość powietrza' },
  'Radiateur bureau': { en: 'Office radiator', de: 'Heizkörper Büro', nl: 'Radiator kantoor', it: 'Radiatore studio', es: 'Radiador despacho', pl: 'Grzejnik biuro' },
  'Radiateur bureau hors gel': { en: 'Office radiator frost protection', de: 'Heizkörper Büro Frostschutz', nl: 'Radiator kantoor vorstbeveiliging', it: 'Radiatore studio antigelo', es: 'Radiador despacho antihielo', pl: 'Grzejnik biuro ochrona przed mrozem' },
  'Radiateur chambre': { en: 'Bedroom radiator', de: 'Heizkörper Schlafzimmer', nl: 'Radiator slaapkamer', it: 'Radiatore camera', es: 'Radiador dormitorio', pl: 'Grzejnik sypialnia' },
  'Radiateur salon': { en: 'Living room radiator', de: 'Heizkörper Wohnzimmer', nl: 'Radiator woonkamer', it: 'Radiatore soggiorno', es: 'Radiador salón', pl: 'Grzejnik salon' },
  'Ramassage des poubelles': { en: 'Bin collection', de: 'Müllabfuhr', nl: 'Afvalophaling', it: 'Ritiro dei rifiuti', es: 'Recogida de basura', pl: 'Wywóz śmieci' },
  'Réinitialiser le déshydratant': { en: 'Reset desiccant', de: 'Trockenmittel zurücksetzen', nl: 'Droogmiddel resetten', it: 'Reimposta l’essiccante', es: 'Reiniciar el desecante', pl: 'Zresetuj pochłaniacz wilgoci' },
  'Réseau': { en: 'Grid', de: 'Netz', nl: 'Net', it: 'Rete', es: 'Red', pl: 'Sieć' },
  'Réservoir de croquettes': { en: 'Kibble tank', de: 'Futterbehälter', nl: 'Brokkenreservoir', it: 'Serbatoio crocchette', es: 'Depósito de pienso', pl: 'Zbiornik karmy' },
  'Réveil': { en: 'Wake up', de: 'Aufwachen', nl: 'Opstaan', it: 'Sveglia', es: 'Despertar', pl: 'Pobudka' },
  'Salon Bruit': { en: 'Living room Noise', de: 'Wohnzimmer Lärm', nl: 'Woonkamer Geluid', it: 'Soggiorno Rumore', es: 'Salón Ruido', pl: 'Salon Hałas' },
  'Sauvegarde automatique': { en: 'Automatic backup', de: 'Automatische Sicherung', nl: 'Automatische back-up', it: 'Backup automatico', es: 'Copia automática', pl: 'Kopia automatyczna' },
  'Sirène intérieure': { en: 'Indoor siren', de: 'Innensirene', nl: 'Binnensirene', it: 'Sirena interna', es: 'Sirena interior', pl: 'Syrena wewnętrzna' },
  'Source du dernier repas': { en: 'Last meal source', de: 'Quelle der letzten Mahlzeit', nl: 'Bron laatste maaltijd', it: 'Origine dell’ultimo pasto', es: 'Origen de la última comida', pl: 'Źródło ostatniego posiłku' },
  'Soleil': { en: 'Sun', de: 'Sonne', nl: 'Zon', it: 'Sole', es: 'Sol', pl: 'Słońce' },
  'Sonnette vers le téléphone': { en: 'Doorbell to phone', de: 'Türklingel aufs Handy', nl: 'Deurbel naar telefoon', it: 'Campanello al telefono', es: 'Timbre al teléfono', pl: 'Dzwonek na telefon' },
  'Rappeler le garage': { en: 'Call the garage back', de: 'Die Werkstatt zurückrufen', nl: 'De garage terugbellen', it: 'Richiamare l’officina', es: 'Llamar al taller', pl: 'Oddzwonić do warsztatu' },
  'Sortir le linge': { en: 'Take out the laundry', de: 'Wäsche herausnehmen', nl: 'Was uit de machine halen', it: 'Tirare fuori il bucato', es: 'Sacar la ropa', pl: 'Wyjąć pranie' },
  'Surplus': { en: 'Surplus', de: 'Überschuss', nl: 'Overschot', it: 'Surplus', es: 'Excedente', pl: 'Nadwyżka' },
  'TV du salon': { en: 'Living room TV', de: 'Fernseher Wohnzimmer', nl: 'Tv woonkamer', it: 'TV soggiorno', es: 'TV salón', pl: 'Telewizor salon' },
  'Température extérieure': { en: 'Outdoor temperature', de: 'Außentemperatur', nl: 'Buitentemperatuur', it: 'Temperatura esterna', es: 'Temperatura exterior', pl: 'Temperatura zewnętrzna' },
  'Thermostat chambre': { en: 'Bedroom thermostat', de: 'Thermostat Schlafzimmer', nl: 'Thermostaat slaapkamer', it: 'Termostato camera', es: 'Termostato dormitorio', pl: 'Termostat sypialnia' },
  'Thermostat salon': { en: 'Living room thermostat', de: 'Thermostat Wohnzimmer', nl: 'Thermostaat woonkamer', it: 'Termostato soggiorno', es: 'Termostato salón', pl: 'Termostat salon' },
  'Tondeuse': { en: 'Mower', de: 'Mähroboter', nl: 'Grasmaaier', it: 'Tosaerba', es: 'Cortacésped', pl: 'Kosiarka' },
  'Tondeuse Cycles de batterie': { en: 'Mower Battery cycles', de: 'Mähroboter Akkuzyklen', nl: 'Grasmaaier Accucycli', it: 'Tosaerba Cicli batteria', es: 'Cortacésped Ciclos de batería', pl: 'Kosiarka Cykle baterii' },
  "Tondeuse Durée d'utilisation des lames": { en: 'Mower Blade usage time', de: 'Mähroboter Nutzungsdauer der Klingen', nl: 'Grasmaaier Gebruiksduur messen', it: 'Tosaerba Tempo di utilizzo lame', es: 'Cortacésped Tiempo de uso de cuchillas', pl: 'Kosiarka Czas użytkowania ostrzy' },
  'Tondeuse Détection de pluie': { en: 'Mower Rain detection', de: 'Mähroboter Regenerkennung', nl: 'Grasmaaier Regendetectie', it: 'Tosaerba Rilevamento pioggia', es: 'Cortacésped Detección de lluvia', pl: 'Kosiarka Wykrywanie deszczu' },
  'Tondeuse En charge': { en: 'Mower Charging', de: 'Mähroboter Lädt', nl: 'Grasmaaier Opladen', it: 'Tosaerba In carica', es: 'Cortacésped Cargando', pl: 'Kosiarka Ładowanie' },
  'Tondeuse Heures de repos': { en: 'Mower Resting hours', de: 'Mähroboter Ruhezeiten', nl: 'Grasmaaier Rusturen', it: 'Tosaerba Ore di riposo', es: 'Cortacésped Horas de descanso', pl: 'Kosiarka Godziny odpoczynku' },
  'Tondeuse Hauteur des lames': { en: 'Mower Blade height', de: 'Mähroboter Schnitthöhe', nl: 'Grasmaaier Maaihoogte', it: 'Tosaerba Altezza lame', es: 'Cortacésped Altura de cuchillas', pl: 'Kosiarka Wysokość ostrzy' },
  'Tondeuse Kilométrage total': { en: 'Mower Total distance', de: 'Mähroboter Gesamtstrecke', nl: 'Grasmaaier Totale afstand', it: 'Tosaerba Distanza totale', es: 'Cortacésped Distancia total', pl: 'Kosiarka Łączny dystans' },
  'Tondeuse Micrologiciel': { en: 'Mower Firmware', de: 'Mähroboter Firmware', nl: 'Grasmaaier Firmware', it: 'Tosaerba Firmware', es: 'Cortacésped Firmware', pl: 'Kosiarka Oprogramowanie' },
  "Tondeuse Seuil d'usure des lames": { en: 'Mower Blade wear threshold', de: 'Mähroboter Verschleißgrenze der Klingen', nl: 'Grasmaaier Slijtagedrempel messen', it: 'Tosaerba Soglia di usura lame', es: 'Cortacésped Umbral de desgaste de cuchillas', pl: 'Kosiarka Próg zużycia ostrzy' },
  'Tondeuse Signal Wi-Fi': { en: 'Mower Wi-Fi signal', de: 'Mähroboter WLAN-Signal', nl: 'Grasmaaier Wifi-signaal', it: 'Tosaerba Segnale Wi-Fi', es: 'Cortacésped Señal Wi-Fi', pl: 'Kosiarka Sygnał Wi-Fi' },
  'Tondeuse Surface': { en: 'Mower Area', de: 'Mähroboter Fläche', nl: 'Grasmaaier Oppervlak', it: 'Tosaerba Superficie', es: 'Cortacésped Superficie', pl: 'Kosiarka Powierzchnia' },
  'Tondeuse Progression': { en: 'Mower Progress', de: 'Mähroboter Fortschritt', nl: 'Grasmaaier Voortgang', it: 'Tosaerba Avanzamento', es: 'Cortacésped Progreso', pl: 'Kosiarka Postęp' },
  'Tondeuse Temps restant': { en: 'Mower Time left', de: 'Mähroboter Restzeit', nl: 'Grasmaaier Resterende tijd', it: 'Tosaerba Tempo rimanente', es: 'Cortacésped Tiempo restante', pl: 'Kosiarka Pozostały czas' },
  'Tondeuse Sécurité faune': { en: 'Mower Wildlife safety', de: 'Mähroboter Tierschutz', nl: 'Grasmaaier Dierbeveiliging', it: 'Tosaerba Sicurezza fauna', es: 'Cortacésped Seguridad fauna', pl: 'Kosiarka Ochrona zwierząt' },
  'Tondeuse Temps de travail total': { en: 'Mower Total working time', de: 'Mähroboter Gesamtarbeitszeit', nl: 'Grasmaaier Totale werktijd', it: 'Tosaerba Tempo di lavoro totale', es: 'Cortacésped Tiempo total de trabajo', pl: 'Kosiarka Łączny czas pracy' },
  'Tondeuse Voix': { en: 'Mower Voice', de: 'Mähroboter Stimme', nl: 'Grasmaaier Stem', it: 'Tosaerba Voce', es: 'Cortacésped Voz', pl: 'Kosiarka Głos' },
  'Tondeuse Zone Côté garage': { en: 'Mower Zone Garage side', de: 'Mähroboter Zone Garagenseite', nl: 'Grasmaaier Zone Garagekant', it: 'Tosaerba Zona Lato garage', es: 'Cortacésped Zona Lado garaje', pl: 'Kosiarka Strefa Przy garażu' },
  'Tondeuse Zone Pelouse arrière': { en: 'Mower Zone Back lawn', de: 'Mähroboter Zone Rasen hinten', nl: 'Grasmaaier Zone Achtergazon', it: 'Tosaerba Zona Prato dietro', es: 'Cortacésped Zona Césped trasero', pl: 'Kosiarka Strefa Trawnik z tyłu' },
  'Tondeuse Zone Pelouse avant': { en: 'Mower Zone Front lawn', de: 'Mähroboter Zone Rasen vorne', nl: 'Grasmaaier Zone Voorgazon', it: 'Tosaerba Zona Prato davanti', es: 'Cortacésped Zona Césped delantero', pl: 'Kosiarka Strefa Trawnik z przodu' },
  'Travail': { en: 'Work', de: 'Arbeit', nl: 'Werk', it: 'Lavoro', es: 'Trabajo', pl: 'Praca' },
  'Téléphone de Camille': { en: 'Camille’s phone', de: 'Camilles Telefon', nl: 'Telefoon van Camille', it: 'Telefono di Camille', es: 'Teléfono de Camille', pl: 'Telefon Camille' },
  'Variateur Salon': { en: 'Living room dimmer', de: 'Dimmer Wohnzimmer', nl: 'Dimmer woonkamer', it: 'Dimmer soggiorno', es: 'Regulador salón', pl: 'Ściemniacz salon' },
  'Veilleuse chambre au coucher': { en: 'Bedroom night light at bedtime', de: 'Nachtlicht Schlafzimmer zur Schlafenszeit', nl: 'Nachtlampje slaapkamer bij bedtijd', it: 'Luce notturna camera all’ora di dormire', es: 'Luz nocturna dormitorio al acostarse', pl: 'Lampka nocna sypialnia przed snem' },
  'Verrouillage enfant': { en: 'Child lock', de: 'Kindersicherung', nl: 'Kinderslot', it: 'Blocco bambini', es: 'Bloqueo infantil', pl: 'Blokada rodzicielska' },
  'Vigilance météo': { en: 'Weather warning', de: 'Wetterwarnung', nl: 'Weerwaarschuwing', it: 'Allerta meteo', es: 'Aviso meteorológico', pl: 'Ostrzeżenie pogodowe' },
  'Visite du ramoneur': { en: 'Chimney sweep visit', de: 'Besuch des Schornsteinfegers', nl: 'Bezoek van de schoorsteenveger', it: 'Visita dello spazzacamino', es: 'Visita del deshollinador', pl: 'Wizyta kominiarza' },
  'Volet bureau': { en: 'Office blind', de: 'Rollladen Büro', nl: 'Rolluik kantoor', it: 'Tapparella studio', es: 'Persiana despacho', pl: 'Roleta biuro' },
  'Volet chambre': { en: 'Bedroom blind', de: 'Rollladen Schlafzimmer', nl: 'Rolluik slaapkamer', it: 'Tapparella camera', es: 'Persiana dormitorio', pl: 'Roleta sypialnia' },
  'Volet cuisine': { en: 'Kitchen blind', de: 'Rollladen Küche', nl: 'Rolluik keuken', it: 'Tapparella cucina', es: 'Persiana cocina', pl: 'Roleta kuchnia' },
  'Volet salon': { en: 'Living room blind', de: 'Rollladen Wohnzimmer', nl: 'Rolluik woonkamer', it: 'Tapparella soggiorno', es: 'Persiana salón', pl: 'Roleta salon' },
  // Les ouvrants que la carte sait dire et que la démo n'avait pas (audit du 19/10) : un store banne, un rideau sans position, un volet muet, un volet à la Netatmo, un garage, un portail.
  'Store banne': { en: 'Awning', de: 'Markise', nl: 'Zonnescherm', it: 'Tenda da sole', es: 'Toldo', pl: 'Markiza' },
  'Rideau chambre': { en: 'Bedroom curtain', de: 'Vorhang Schlafzimmer', nl: 'Gordijn slaapkamer', it: 'Tenda camera', es: 'Cortina dormitorio', pl: 'Zasłona sypialnia' },
  'Volet entrée': { en: 'Entrance blind', de: 'Rollladen Eingang', nl: 'Rolluik entree', it: 'Tapparella ingresso', es: 'Persiana entrada', pl: 'Roleta wejście' },
  'Volet salle de bain': { en: 'Bathroom blind', de: 'Rollladen Badezimmer', nl: 'Rolluik badkamer', it: 'Tapparella bagno', es: 'Persiana baño', pl: 'Roleta łazienka' },
  'Porte de garage motorisée': { en: 'Motorised garage door', de: 'Elektrisches Garagentor', nl: 'Elektrische garagedeur', it: 'Porta del garage motorizzata', es: 'Puerta de garaje motorizada', pl: 'Brama garażowa z napędem' },
  'Portail': { en: 'Gate', de: 'Hoftor', nl: 'Poort', it: 'Cancello', es: 'Portón', pl: 'Brama wjazdowa' },
  'Volets : fermeture au coucher du soleil': { en: 'Blinds: close at sunset', de: 'Rollläden: schließen bei Sonnenuntergang', nl: 'Rolluiken: sluiten bij zonsondergang', it: 'Tapparelle: chiusura al tramonto', es: 'Persianas: cerrar al atardecer', pl: 'Rolety: zamknięcie o zachodzie' },
  'Volets : ouverture du matin': { en: 'Blinds: open in the morning', de: 'Rollläden: Öffnen am Morgen', nl: 'Rolluiken: openen ’s ochtends', it: 'Tapparelle: apertura al mattino', es: 'Persianas: apertura por la mañana', pl: 'Rolety: otwarcie rano' },
  'Éclairage terrasse au crépuscule': { en: 'Terrace lighting at dusk', de: 'Terrassenbeleuchtung bei Dämmerung', nl: 'Terrasverlichting bij schemering', it: 'Illuminazione terrazza al crepuscolo', es: 'Iluminación de la terraza al anochecer', pl: 'Oświetlenie tarasu o zmierzchu' },
  'PC bureau': { en: 'Desktop PC', de: 'Büro-PC', nl: 'Bureau-pc', it: 'PC ufficio', es: 'PC de oficina', pl: 'Komputer biurowy' },
  'PC bureau du jour': { en: 'Desktop PC today', de: 'Büro-PC heute', nl: 'Bureau-pc vandaag', it: 'PC ufficio oggi', es: 'PC de oficina hoy', pl: 'Komputer biurowy dzisiaj' },
  'Serveur de fichiers': { en: 'File server', de: 'Dateiserver', nl: 'Bestandsserver', it: 'Server di file', es: 'Servidor de archivos', pl: 'Serwer plików' },
  'Serveur de fichiers du jour': { en: 'File server today', de: 'Dateiserver heute', nl: 'Bestandsserver vandaag', it: 'Server di file oggi', es: 'Servidor de archivos hoy', pl: 'Serwer plików dzisiaj' },
  'Lave-vaisselle': { en: 'Dishwasher', de: 'Geschirrspüler', nl: 'Vaatwasser', it: 'Lavastoviglie', es: 'Lavavajillas', pl: 'Zmywarka' },
  'Lave-vaisselle du jour': { en: 'Dishwasher today', de: 'Geschirrspüler heute', nl: 'Vaatwasser vandaag', it: 'Lavastoviglie oggi', es: 'Lavavajillas hoy', pl: 'Zmywarka dzisiaj' },
  // Les prises de la démo (chantier Prises, § 10) : leurs noms, ceux de leurs capteurs et de leurs appareils.
  'Prise NAS (Zephyr)': { en: 'NAS plug (Zephyr)', de: 'NAS-Steckdose (Zephyr)', nl: 'NAS-stopcontact (Zephyr)', it: 'Presa NAS (Zephyr)', es: 'Enchufe NAS (Zephyr)', pl: 'Gniazdko NAS (Zephyr)' },
  'Prise PC Bureau (Atlas)': { en: 'Office PC plug (Atlas)', de: 'PC-Steckdose Büro (Atlas)', nl: 'Pc-stopcontact kantoor (Atlas)', it: 'Presa PC studio (Atlas)', es: 'Enchufe PC despacho (Atlas)', pl: 'Gniazdko PC biuro (Atlas)' },
  'Prise lave-vaisselle': { en: 'Dishwasher plug', de: 'Steckdose Geschirrspüler', nl: 'Stopcontact vaatwasser', it: 'Presa lavastoviglie', es: 'Enchufe lavavajillas', pl: 'Gniazdko zmywarki' },
  'Puissance': { en: 'Power', de: 'Leistung', nl: 'Vermogen', it: 'Potenza', es: 'Potencia', pl: 'Moc' },
  'Énergie': { en: 'Energy', de: 'Energie', nl: 'Energie', it: 'Energia', es: 'Energía', pl: 'Energia' },
  'Prise connectée': { en: 'Smart plug', de: 'Smarte Steckdose', nl: 'Slim stopcontact', it: 'Presa smart', es: 'Enchufe inteligente', pl: 'Inteligentne gniazdko' },
  'Alarme sirène Siren on': { en: 'Alarm siren Siren on', de: 'Alarmsirene Siren on', nl: 'Alarmsirene Siren on', it: 'Sirena allarme Siren on', es: 'Sirena de alarma Siren on', pl: 'Syrena alarmu Siren on' },
  'Alarme sirène': { en: 'Alarm siren', de: 'Alarmsirene', nl: 'Alarmsirene', it: 'Sirena allarme', es: 'Sirena de alarma', pl: 'Syrena alarmu' },
  'Sirène': { en: 'Siren', de: 'Sirene', nl: 'Sirene', it: 'Sirena', es: 'Sirena', pl: 'Syrena' },
  'Matin': { en: 'Morning', de: 'Morgen', nl: 'Ochtend', it: 'Mattina', es: 'Mañana', pl: 'Poranek' },
  'Radiateur chambre du jour': { en: 'Bedroom heater today', de: 'Heizung Schlafzimmer heute', nl: 'Radiator slaapkamer vandaag', it: 'Radiatore camera oggi', es: 'Radiador dormitorio hoy', pl: 'Grzejnik w sypialni dzisiaj' },
  'Box internet': { en: 'Internet router', de: 'Internet-Router', nl: 'Internetrouter', it: 'Router internet', es: 'Rúuter de internet', pl: 'Router internetowy' },
  'Box internet du jour': { en: 'Internet router today', de: 'Internet-Router heute', nl: 'Internetrouter vandaag', it: 'Router internet oggi', es: 'Rúuter de internet hoy', pl: 'Router internetowy dzisiaj' },
  'Heures creuses actives': { en: 'Off-peak hours active', de: 'Niedertarif aktiv', nl: 'Daluren actief', it: 'Fascia economica attiva', es: 'Horas valle activas', pl: 'Taryfa nocna aktywna' },
  'Prix heures creuses': { en: 'Off-peak price', de: 'Niedertarif-Preis', nl: 'Dalurenprijs', it: 'Prezzo fascia economica', es: 'Precio horas valle', pl: 'Cena taryfy nocnej' },
  'Prix heures pleines': { en: 'Peak price', de: 'Hochtarif-Preis', nl: 'Piekurenprijs', it: 'Prezzo fascia piena', es: 'Precio horas punta', pl: 'Cena taryfy dziennej' },
  'Abonnement': { en: 'Standing charge', de: 'Grundpreis', nl: 'Vastrecht', it: 'Quota fissa', es: 'Cuota fija', pl: 'Opłata abonamentowa' },
  'Coût du mois': { en: 'Cost this month', de: 'Kosten diesen Monat', nl: 'Kosten deze maand', it: 'Costo del mese', es: 'Coste del mes', pl: 'Koszt w tym miesiącu' },
  'Économie du mois': { en: 'Savings this month', de: 'Ersparnis diesen Monat', nl: 'Besparing deze maand', it: 'Risparmio del mese', es: 'Ahorro del mes', pl: 'Oszczędność w tym miesiącu' },
  'Consommation du mois': { en: 'Consumption this month', de: 'Verbrauch diesen Monat', nl: 'Verbruik deze maand', it: 'Consumo del mese', es: 'Consumo del mes', pl: 'Zużycie w tym miesiącu' },
  'Production du mois': { en: 'Production this month', de: 'Erzeugung diesen Monat', nl: 'Opbrengst deze maand', it: 'Produzione del mese', es: 'Producción del mes', pl: 'Produkcja w tym miesiącu' },
  'Consommation de l’année': { en: 'Consumption this year', de: 'Verbrauch dieses Jahr', nl: 'Verbruik dit jaar', it: 'Consumo dell’anno', es: 'Consumo del año', pl: 'Zużycie w tym roku' },
  'Production de l’année': { en: 'Production this year', de: 'Erzeugung dieses Jahr', nl: 'Opbrengst dit jaar', it: 'Produzione dell’anno', es: 'Producción del año', pl: 'Produkcja w tym roku' },
  // Les lampes de sa maquette « Cartes lumières » et les automatisations qui les allument (chantier Lumières, § 9).
  'Ampoule': { en: 'Bulb', de: 'Glühbirne', nl: 'Lamp', it: 'Lampadina', es: 'Bombilla', pl: 'Żarówka' },
  'Veilleuse': { en: 'Night light', de: 'Nachtlicht', nl: 'Nachtlampje', it: 'Luce notturna', es: 'Luz nocturna', pl: 'Lampka nocna' },
  'Applique Extérieur': { en: 'Outdoor wall light', de: 'Außenwandleuchte', nl: 'Buitenwandlamp', it: 'Applique esterna', es: 'Aplique exterior', pl: 'Kinkiet zewnętrzny' },
  'Ruban LED': { en: 'LED strip', de: 'LED-Streifen', nl: 'LED-strip', it: 'Striscia LED', es: 'Tira LED', pl: 'Taśma LED' },
  'Coucher de Lino': { en: 'Lino’s bedtime', de: 'Linos Schlafenszeit', nl: 'Bedtijd van Lino', it: 'Nanna di Lino', es: 'Hora de dormir de Lino', pl: 'Usypianie Lina' },
  'Coucher du soleil': { en: 'Sunset', de: 'Sonnenuntergang', nl: 'Zonsondergang', it: 'Tramonto', es: 'Puesta de sol', pl: 'Zachód słońca' },
  // Les mesures de sa maquette « Cartes capteurs » et le thermomètre du salon (chantier Capteurs, § 9).
  // Polonais nouveau, à relire par Seba882 — les huit noms de ce bloc et du suivant : jasność, pyły, LZO, les trois « Termometr »,
  // wiatr, Stacja pogodowa (liste : docs/chantier-capteurs-plan-1-mesures.md, tâche 8).
  'luminosité': { en: 'brightness', de: 'Helligkeit', nl: 'lichtsterkte', it: 'luminosità', es: 'luminosidad', pl: 'jasność' },
  'particules': { en: 'particles', de: 'Feinstaub', nl: 'fijnstof', it: 'particolato', es: 'partículas', pl: 'pyły' },
  'purificateur': { en: 'air purifier', de: 'Luftreiniger', nl: 'luchtreiniger', it: 'purificatore', es: 'purificador', pl: 'oczyszczacz' },
  // Le purificateur et ses sœurs (ADR 0387).
  'Purificateur d’air': { en: 'Air purifier', de: 'Luftreiniger', nl: 'Luchtreiniger', it: 'Purificatore d’aria', es: 'Purificador de aire', pl: 'Oczyszczacz powietrza' },
  'qualité de l’air': { en: 'air quality', de: 'Luftqualität', nl: 'luchtkwaliteit', it: 'qualità dell’aria', es: 'calidad del aire', pl: 'jakość powietrza' },
  'durée de vie du filtre': { en: 'filter life', de: 'Filterlebensdauer', nl: 'levensduur filter', it: 'durata del filtro', es: 'vida útil del filtro', pl: 'żywotność filtra' },
  'affichage': { en: 'display', de: 'Anzeige', nl: 'display', it: 'display', es: 'pantalla', pl: 'wyświetlacz' },
  'verrouillage enfant': { en: 'child lock', de: 'Kindersicherung', nl: 'kinderslot', it: 'blocco bambini', es: 'bloqueo infantil', pl: 'blokada rodzicielska' },
  'COV': { en: 'VOC', de: 'VOC', nl: 'VOS', it: 'COV', es: 'COV', pl: 'LZO' },
  'Thermomètre salon': { en: 'Living room thermometer', de: 'Thermometer Wohnzimmer', nl: 'Thermometer woonkamer', it: 'Termometro soggiorno', es: 'Termómetro salón', pl: 'Termometr salon' },
  'Thermomètre salon pile': { en: 'Living room thermometer battery', de: 'Thermometer Wohnzimmer Batterie', nl: 'Thermometer woonkamer batterij', it: 'Termometro soggiorno batteria', es: 'Termómetro salón pila', pl: 'Termometr salon bateria' },
  'Thermomètre': { en: 'Thermometer', de: 'Thermometer', nl: 'Thermometer', it: 'Termometro', es: 'Termómetro', pl: 'Termometr' },
  // La station du jardin (chantier Capteurs, C14, C15) : une mesure du dehors.
  'vent': { en: 'wind', de: 'Wind', nl: 'wind', it: 'vento', es: 'viento', pl: 'wiatr' },
  'Station météo': { en: 'Weather station', de: 'Wetterstation', nl: 'Weerstation', it: 'Stazione meteo', es: 'Estación meteorológica', pl: 'Stacja pogodowa' },
  // Les capteurs des pièces (chantier Capteurs, passe 1 ter, 16/10 ; C16). Polonais nouveau, à relire par Seba882 : les onze noms de ce bloc.
  'Capteur': { en: 'Sensor', de: 'Sensor', nl: 'Sensor', it: 'Sensore', es: 'Sensor', pl: 'Czujnik' },
  'Capteur salon': { en: 'Living room sensor', de: 'Sensor Wohnzimmer', nl: 'Sensor woonkamer', it: 'Sensore soggiorno', es: 'Sensor salón', pl: 'Czujnik salon' },
  'Luxmètre salon': { en: 'Living room light meter', de: 'Luxmeter Wohnzimmer', nl: 'Luxmeter woonkamer', it: 'Luxmetro soggiorno', es: 'Luxómetro salón', pl: 'Luksomierz salon' },
  'Purificateur salon': { en: 'Living room air purifier', de: 'Luftreiniger Wohnzimmer', nl: 'Luchtreiniger woonkamer', it: 'Purificatore soggiorno', es: 'Purificador salón', pl: 'Oczyszczacz salon' },
  'Purificateur chambre': { en: 'Bedroom air purifier', de: 'Luftreiniger Schlafzimmer', nl: 'Luchtreiniger slaapkamer', it: 'Purificatore camera', es: 'Purificador dormitorio', pl: 'Oczyszczacz sypialnia' },
  'Capteur COV salon': { en: 'Living room VOC sensor', de: 'VOC-Sensor Wohnzimmer', nl: 'VOS-sensor woonkamer', it: 'Sensore COV soggiorno', es: 'Sensor COV salón', pl: 'Czujnik LZO salon' },
  'Capteur cuisine': { en: 'Kitchen sensor', de: 'Sensor Küche', nl: 'Sensor keuken', it: 'Sensore cucina', es: 'Sensor cocina', pl: 'Czujnik kuchnia' },
  'Capteur chambre': { en: 'Bedroom sensor', de: 'Sensor Schlafzimmer', nl: 'Sensor slaapkamer', it: 'Sensore camera', es: 'Sensor dormitorio', pl: 'Czujnik sypialnia' },
  'Capteur chambre Lino': { en: 'Lino’s bedroom sensor', de: 'Sensor Linos Zimmer', nl: 'Sensor kamer Lino', it: 'Sensore camera di Lino', es: 'Sensor dormitorio de Lino', pl: 'Czujnik pokój Lina' },
  'Capteur bureau': { en: 'Office sensor', de: 'Sensor Büro', nl: 'Sensor kantoor', it: 'Sensore studio', es: 'Sensor despacho', pl: 'Czujnik biuro' },
  'Capteur entrée': { en: 'Entrance sensor', de: 'Sensor Eingang', nl: 'Sensor entree', it: 'Sensore ingresso', es: 'Sensor entrada', pl: 'Czujnik wejście' },
  'Capteur salle de bain': { en: 'Bathroom sensor', de: 'Sensor Badezimmer', nl: 'Sensor badkamer', it: 'Sensore bagno', es: 'Sensor baño', pl: 'Czujnik łazienka' },
  // Les cas de l'audit du 19/10 (point 15) : un monoxyde en ppm, une mesure muette, un binaire à part, une vigilance active.
  'Capteur CO cuisine': { en: 'Kitchen CO sensor', de: 'CO-Sensor Küche', nl: 'CO-sensor keuken', it: 'Sensore CO cucina', es: 'Sensor CO cocina', pl: 'Czujnik CO kuchnia' },
  'Capteur de monoxyde': { en: 'Carbon monoxide sensor', de: 'Kohlenmonoxidsensor', nl: 'Koolmonoxidesensor', it: 'Sensore di monossido', es: 'Sensor de monóxido', pl: 'Czujnik tlenku węgla' },
  'monoxyde': { en: 'carbon monoxide', de: 'Kohlenmonoxid', nl: 'koolmonoxide', it: 'monossido', es: 'monóxido', pl: 'tlenek węgla' },
  'Capteur NO₂ cuisine': { en: 'Kitchen NO₂ sensor', de: 'NO₂-Sensor Küche', nl: 'NO₂-sensor keuken', it: 'Sensore NO₂ cucina', es: 'Sensor NO₂ cocina', pl: 'Czujnik NO₂ kuchnia' },
  'Capteur de dioxyde d’azote': { en: 'Nitrogen dioxide sensor', de: 'Stickstoffdioxidsensor', nl: 'Stikstofdioxidesensor', it: 'Sensore di biossido di azoto', es: 'Sensor de dióxido de nitrógeno', pl: 'Czujnik dwutlenku azotu' },
  'dioxyde d’azote': { en: 'nitrogen dioxide', de: 'Stickstoffdioxid', nl: 'stikstofdioxide', it: 'biossido di azoto', es: 'dióxido de nitrógeno', pl: 'dwutlenek azotu' },
  // G1 (30/10) : un monoxyde en µg/m³ (D6) et un chauffe-eau (D7). Polonais nouveau.
  'Capteur CO bureau': { en: 'Office CO sensor', de: 'CO-Sensor Büro', nl: 'CO-sensor kantoor', it: 'Sensore CO studio', es: 'Sensor CO despacho', pl: 'Czujnik CO biuro' },
  'Chauffe-eau': { en: 'Water heater', de: 'Warmwasserspeicher', nl: 'Boiler', it: 'Scaldabagno', es: 'Calentador', pl: 'Bojler' },
  'Capteur d’air bureau': { en: 'Office air sensor', de: 'Luftsensor Büro', nl: 'Luchtsensor kantoor', it: 'Sensore aria studio', es: 'Sensor de aire despacho', pl: 'Czujnik powietrza biuro' },
  'Capteur de vibration': { en: 'Vibration sensor', de: 'Vibrationssensor', nl: 'Trillingssensor', it: 'Sensore di vibrazione', es: 'Sensor de vibración', pl: 'Czujnik wibracji' },
  'Lave-linge vibration': { en: 'Washing machine vibration', de: 'Waschmaschine Vibration', nl: 'Wasmachine trilling', it: 'Lavatrice vibrazione', es: 'Lavadora vibración', pl: 'Pralka wibracje' },
  'Vigilance Météo-France': { en: 'Météo-France warning', de: 'Météo-France-Warnung', nl: 'Météo-France-waarschuwing', it: 'Allerta Météo-France', es: 'Aviso de Météo-France', pl: 'Ostrzeżenie Météo-France' },
  // Le frigo (chantier Capteurs, passe 1 quater, 16/10 ; C17) : un capteur SANS zone, sa carte neutre. Polonais nouveau, à relire par Seba882.
  'Capteur Frigo': { en: 'Fridge sensor', de: 'Kühlschranksensor', nl: 'Koelkastsensor', it: 'Sensore frigo', es: 'Sensor nevera', pl: 'Czujnik lodówki' },
  /* Les capteurs binaires, les plantes et les piles de sa maquette « Cartes capteurs » (chantier Capteurs, étapes 2 et 3, § 12) : les appareils
   * des ouvrants, des détecteurs et des détecteurs de présence, leurs piles, les deux plantes découvertes et un bouton. Les deux noms latins se
   * lisent pareil partout. Polonais nouveau, à relire par Seba882. */
  'Contact porte entrée': { en: 'Entrance door contact', de: 'Kontakt Eingangstür', nl: 'Contact voordeur', it: 'Contatto porta ingresso', es: 'Contacto puerta entrada', pl: 'Czujnik drzwi wejściowych' },
  'Contact baie vitrée': { en: 'Patio door contact', de: 'Kontakt Terrassentür', nl: 'Contact schuifpui', it: 'Contatto portafinestra', es: 'Contacto puerta acristalada', pl: 'Czujnik drzwi tarasowych' },
  'Contact fenêtre salon': { en: 'Living room window contact', de: 'Kontakt Fenster Wohnzimmer', nl: 'Contact raam woonkamer', it: 'Contatto finestra soggiorno', es: 'Contacto ventana salón', pl: 'Czujnik okna w salonie' },
  'Contact fenêtre chambre': { en: 'Bedroom window contact', de: 'Kontakt Fenster Schlafzimmer', nl: 'Contact raam slaapkamer', it: 'Contatto finestra camera', es: 'Contacto ventana dormitorio', pl: 'Czujnik okna w sypialni' },
  'Contact porte de garage': { en: 'Garage door contact', de: 'Kontakt Garagentor', nl: 'Contact garagedeur', it: 'Contatto porta garage', es: 'Contacto puerta garaje', pl: 'Czujnik bramy garażowej' },
  'Contact porte de service': { en: 'Side door contact', de: 'Kontakt Nebeneingang', nl: 'Contact zijdeur', it: 'Contatto porta di servizio', es: 'Contacto puerta de servicio', pl: 'Czujnik drzwi bocznych' },
  'Contact de porte': { en: 'Door contact', de: 'Türkontakt', nl: 'Deurcontact', it: 'Contatto porta', es: 'Contacto de puerta', pl: 'Czujnik drzwi' },
  'Contact de fenêtre': { en: 'Window contact', de: 'Fensterkontakt', nl: 'Raamcontact', it: 'Contatto finestra', es: 'Contacto de ventana', pl: 'Czujnik okna' },
  'Détecteur de fumée': { en: 'Smoke detector', de: 'Rauchmelder', nl: 'Rookmelder', it: 'Rilevatore di fumo', es: 'Detector de humo', pl: 'Czujnik dymu' },
  'Détecteur de monoxyde': { en: 'Carbon monoxide detector', de: 'Kohlenmonoxidmelder', nl: 'Koolmonoxidemelder', it: 'Rilevatore di monossido', es: 'Detector de monóxido', pl: 'Czujnik czadu' },
  'Détecteur de fuite': { en: 'Leak detector', de: 'Leckmelder', nl: 'Lekkagemelder', it: 'Rilevatore di perdite', es: 'Detector de fugas', pl: 'Czujnik zalania' },
  'Détecteur de fuite évier': { en: 'Sink leak detector', de: 'Leckmelder Spüle', nl: 'Lekkagemelder gootsteen', it: 'Rilevatore di perdite lavello', es: 'Detector de fugas fregadero', pl: 'Czujnik zalania przy zlewie' },
  // L'arrivée d'eau (chantier IoT, étape 3 ; § 10) : ses détecteurs, leurs piles, et les vannes des variantes.
  'Détecteur de fuite lave-linge': { en: 'Washing machine leak detector', de: 'Leckmelder Waschmaschine', nl: 'Lekkagemelder wasmachine', it: 'Rilevatore di perdite lavatrice', es: 'Detector de fugas lavadora', pl: 'Czujnik zalania przy pralce' },
  'Détecteur de fuite chauffe-eau': { en: 'Water heater leak detector', de: 'Leckmelder Warmwasserspeicher', nl: 'Lekkagemelder boiler', it: 'Rilevatore di perdite scaldabagno', es: 'Detector de fugas calentador', pl: 'Czujnik zalania przy bojlerze' },
  'Fuite lave-linge': { en: 'Washing machine leak', de: 'Leck Waschmaschine', nl: 'Lek wasmachine', it: 'Perdita lavatrice', es: 'Fuga lavadora', pl: 'Wyciek przy pralce' },
  'Fuite chauffe-eau': { en: 'Water heater leak', de: 'Leck Warmwasserspeicher', nl: 'Lek boiler', it: 'Perdita scaldabagno', es: 'Fuga calentador', pl: 'Wyciek przy bojlerze' },
  'Pile évier': { en: 'Sink battery', de: 'Batterie Spüle', nl: 'Batterij gootsteen', it: 'Batteria lavello', es: 'Pila fregadero', pl: 'Bateria zlew' },
  'Pile lave-linge': { en: 'Washing machine battery', de: 'Batterie Waschmaschine', nl: 'Batterij wasmachine', it: 'Batteria lavatrice', es: 'Pila lavadora', pl: 'Bateria pralka' },
  'Pile chauffe-eau': { en: 'Water heater battery', de: 'Batterie Warmwasserspeicher', nl: 'Batterij boiler', it: 'Batteria scaldabagno', es: 'Pila calentador', pl: 'Bateria bojler' },
  'Arrosage du jardin': { en: 'Garden watering', de: 'Gartenbewässerung', nl: 'Tuinbesproeiing', it: 'Irrigazione giardino', es: 'Riego del jardín', pl: 'Podlewanie ogrodu' },
  'Vanne de gaz': { en: 'Gas valve', de: 'Gasventil', nl: 'Gaskraan', it: 'Valvola del gas', es: 'Válvula de gas', pl: 'Zawór gazu' },
  'Prise de l’arrivée d’eau': { en: 'Water supply plug', de: 'Steckdose Wasserzulauf', nl: 'Stekker watertoevoer', it: 'Presa dell’acqua', es: 'Enchufe de la entrada de agua', pl: 'Gniazdko dopływu wody' },
  'Radar bureau': { en: 'Office radar', de: 'Radar Büro', nl: 'Radar kantoor', it: 'Radar studio', es: 'Radar despacho', pl: 'Radar biuro' },
  'Radar de présence': { en: 'Presence radar', de: 'Präsenzradar', nl: 'Aanwezigheidsradar', it: 'Radar di presenza', es: 'Radar de presencia', pl: 'Radar obecności' },
  'Détecteur de mouvement salon': { en: 'Living room motion detector', de: 'Bewegungsmelder Wohnzimmer', nl: 'Bewegingsmelder woonkamer', it: 'Rilevatore di movimento soggiorno', es: 'Detector de movimiento salón', pl: 'Czujnik ruchu salon' },
  'Détecteur de mouvement entrée': { en: 'Entrance motion detector', de: 'Bewegungsmelder Eingang', nl: 'Bewegingsmelder entree', it: 'Rilevatore di movimento ingresso', es: 'Detector de movimiento entrada', pl: 'Czujnik ruchu wejście' },
  'Détecteur de mouvement': { en: 'Motion detector', de: 'Bewegungsmelder', nl: 'Bewegingsmelder', it: 'Rilevatore di movimento', es: 'Detector de movimiento', pl: 'Czujnik ruchu' },
  'Bouton salon': { en: 'Living room button', de: 'Taster Wohnzimmer', nl: 'Knop woonkamer', it: 'Pulsante soggiorno', es: 'Botón salón', pl: 'Przycisk salon' },
  'Bouton sans fil': { en: 'Wireless button', de: 'Funktaster', nl: 'Draadloze knop', it: 'Pulsante senza fili', es: 'Botón inalámbrico', pl: 'Przycisk bezprzewodowy' },
  'Dracaena Marginata': { en: 'Dracaena Marginata', de: 'Dracaena Marginata', nl: 'Dracaena Marginata', it: 'Dracaena Marginata', es: 'Dracaena Marginata', pl: 'Dracaena Marginata' },
  'Schefflera': { en: 'Schefflera', de: 'Schefflera', nl: 'Schefflera', it: 'Schefflera', es: 'Schefflera', pl: 'Schefflera' },
  // Le traceur d'objet de la démo (ADR 0318) : un vélo, son dernier signal.
  'Vélo': { en: 'Bike', de: 'Fahrrad', nl: 'Fiets', it: 'Bicicletta', es: 'Bicicleta', pl: 'Rower' },
  'Vélo Précision de la position': { en: 'Bike Location accuracy', de: 'Fahrrad Positionsgenauigkeit', nl: 'Fiets Locatienauwkeurigheid', it: 'Bicicletta Precisione della posizione', es: 'Bicicleta Precisión de la posición', pl: 'Rower Dokładność lokalizacji' },
  'Vélo Dernier signal': { en: 'Bike Last seen', de: 'Fahrrad Zuletzt gesehen', nl: 'Fiets Laatst gezien', it: 'Bicicletta Ultimo segnale', es: 'Bicicleta Última señal', pl: 'Rower Ostatni sygnał' },
  'Vélo État du traceur': { en: 'Bike Tracker status', de: 'Fahrrad Status des Trackers', nl: 'Fiets Status van de tracker', it: 'Bicicletta Stato del localizzatore', es: 'Bicicleta Estado del localizador', pl: 'Rower Stan lokalizatora' },
  'Traceur GPS': { en: 'GPS tracker', de: 'GPS-Tracker', nl: 'GPS-tracker', it: 'Localizzatore GPS', es: 'Localizador GPS', pl: 'Lokalizator GPS' },
  'Capteur de plante': { en: 'Plant sensor', de: 'Pflanzensensor', nl: 'Plantsensor', it: 'Sensore per piante', es: 'Sensor de planta', pl: 'Czujnik rośliny' },
  'MeteoAlarm': { en: 'MeteoAlarm', de: 'MeteoAlarm', nl: 'MeteoAlarm', it: 'MeteoAlarm', es: 'MeteoAlarm', pl: 'MeteoAlarm' },
  'Basilic besoin eau': { en: 'Basil needs water', de: 'Basilikum braucht Wasser', nl: 'Basilicum heeft water nodig', it: 'Basilico ha bisogno d’acqua', es: 'Albahaca necesita agua', pl: 'Bazylia potrzebuje wody' },
  'pile': { en: 'battery', de: 'Batterie', nl: 'batterij', it: 'batteria', es: 'pila', pl: 'bateria' },
  'sabotage': { en: 'tamper', de: 'Sabotage', nl: 'sabotage', it: 'manomissione', es: 'sabotaje', pl: 'sabotaż' },
  'humidité du sol': { en: 'soil moisture', de: 'Bodenfeuchte', nl: 'bodemvochtigheid', it: 'umidità del terreno', es: 'humedad del suelo', pl: 'wilgotność gleby' },
  'conductivité': { en: 'conductivity', de: 'Leitfähigkeit', nl: 'geleidbaarheid', it: 'conducibilità', es: 'conductividad', pl: 'przewodność' },
  'lumière': { en: 'light', de: 'Licht', nl: 'licht', it: 'luce', es: 'luz', pl: 'światło' },
  // Le lot 6 du chantier du 20/11 (A4, A11, A12 ; ADR 0386) : le portillon à code, la voiture, la litière et la fontaine.
  'Portillon': { en: 'Garden gate', de: 'Gartentor', nl: 'Tuinpoort', it: 'Cancelletto', es: 'Portillo', pl: 'Furtka' },
  'Voiture': { en: 'Car', de: 'Auto', nl: 'Auto', it: 'Auto', es: 'Coche', pl: 'Samochód' },
  'Voiture électrique': { en: 'Electric car', de: 'Elektroauto', nl: 'Elektrische auto', it: 'Auto elettrica', es: 'Coche eléctrico', pl: 'Samochód elektryczny' },
  'Voiture batterie': { en: 'Car battery', de: 'Auto Batterie', nl: 'Auto batterij', it: 'Auto batteria', es: 'Coche batería', pl: 'Samochód bateria' },
  'Voiture autonomie': { en: 'Car range', de: 'Auto Reichweite', nl: 'Auto actieradius', it: 'Auto autonomia', es: 'Coche autonomía', pl: 'Samochód zasięg' },
  'Voiture compteur kilométrique': { en: 'Car odometer', de: 'Auto Kilometerzähler', nl: 'Auto kilometerteller', it: 'Auto contachilometri', es: 'Coche cuentakilómetros', pl: 'Samochód licznik przebiegu' },
  'Voiture état de charge': { en: 'Car charging state', de: 'Auto Ladezustand', nl: 'Auto laadstatus', it: 'Auto stato di ricarica', es: 'Coche estado de carga', pl: 'Samochód stan ładowania' },
  'Voiture câble de charge': { en: 'Car charge cable', de: 'Auto Ladekabel', nl: 'Auto laadkabel', it: 'Auto cavo di ricarica', es: 'Coche cable de carga', pl: 'Samochód kabel ładowania' },
  'Voiture verrou': { en: 'Car lock', de: 'Auto Verriegelung', nl: 'Auto vergrendeling', it: 'Auto serratura', es: 'Coche cierre', pl: 'Samochód zamek' },
  'Voiture trappe de charge': { en: 'Car charge port', de: 'Auto Ladeklappe', nl: 'Auto laadklep', it: 'Auto sportello di ricarica', es: 'Coche tapa de carga', pl: 'Samochód klapka ładowania' },
  'Voiture portière conducteur': { en: 'Car driver door', de: 'Auto Fahrertür', nl: 'Auto bestuurdersportier', it: 'Auto portiera conducente', es: 'Coche puerta del conductor', pl: 'Samochód drzwi kierowcy' },
  'Voiture portière passager': { en: 'Car passenger door', de: 'Auto Beifahrertür', nl: 'Auto passagiersportier', it: 'Auto portiera passeggero', es: 'Coche puerta del pasajero', pl: 'Samochód drzwi pasażera' },
  'Voiture alerte pneu avant gauche': { en: 'Car front left tyre warning', de: 'Auto Reifenwarnung vorne links', nl: 'Auto bandenwaarschuwing linksvoor', it: 'Auto avviso pneumatico anteriore sinistro', es: 'Coche alerta neumático delantero izquierdo', pl: 'Samochód ostrzeżenie opony przedniej lewej' },
  'Voiture pression avant gauche': { en: 'Car front left pressure', de: 'Auto Reifendruck vorne links', nl: 'Auto bandenspanning linksvoor', it: 'Auto pressione anteriore sinistra', es: 'Coche presión delantera izquierda', pl: 'Samochód ciśnienie przednie lewe' },
  'Voiture pression avant droite': { en: 'Car front right pressure', de: 'Auto Reifendruck vorne rechts', nl: 'Auto bandenspanning rechtsvoor', it: 'Auto pressione anteriore destra', es: 'Coche presión delantera derecha', pl: 'Samochód ciśnienie przednie prawe' },
  'Voiture pression arrière gauche': { en: 'Car rear left pressure', de: 'Auto Reifendruck hinten links', nl: 'Auto bandenspanning linksachter', it: 'Auto pressione posteriore sinistra', es: 'Coche presión trasera izquierda', pl: 'Samochód ciśnienie tylne lewe' },
  'Voiture pression arrière droite': { en: 'Car rear right pressure', de: 'Auto Reifendruck hinten rechts', nl: 'Auto bandenspanning rechtsachter', it: 'Auto pressione posteriore destra', es: 'Coche presión trasera derecha', pl: 'Samochód ciśnienie tylne prawe' },
  'Voiture position': { en: 'Car location', de: 'Auto Standort', nl: 'Auto locatie', it: 'Auto posizione', es: 'Coche ubicación', pl: 'Samochód lokalizacja' },
  // ADR 0392 : la charge en détail, le climat, la trappe, les températures.
  'Voiture puissance de charge': { en: 'Car charger power', de: 'Auto Ladeleistung', nl: 'Auto laadvermogen', it: 'Auto potenza di ricarica', es: 'Coche potencia de carga', pl: 'Samochód moc ładowania' },
  'Voiture fin de charge': { en: 'Car time to full charge', de: 'Auto Ladeende', nl: 'Auto einde laden', it: 'Auto fine ricarica', es: 'Coche fin de carga', pl: 'Samochód koniec ładowania' },
  'Voiture énergie ajoutée': { en: 'Car charge energy added', de: 'Auto geladene Energie', nl: 'Auto toegevoegde energie', it: 'Auto energia aggiunta', es: 'Coche energía añadida', pl: 'Samochód dodana energia' },
  'Voiture limite de charge': { en: 'Car charge limit', de: 'Auto Ladelimit', nl: 'Auto laadlimiet', it: 'Auto limite di ricarica', es: 'Coche límite de carga', pl: 'Samochód limit ładowania' },
  'Voiture courant de charge': { en: 'Car charge current', de: 'Auto Ladestrom', nl: 'Auto laadstroom', it: 'Auto corrente di ricarica', es: 'Coche corriente de carga', pl: 'Samochód prąd ładowania' },
  'Voiture charge': { en: 'Car charge', de: 'Auto Laden', nl: 'Auto laden', it: 'Auto ricarica', es: 'Coche carga', pl: 'Samochód ładowanie' },
  'Voiture trappe': { en: 'Car charge port door', de: 'Auto Ladeklappe', nl: 'Auto laadklepje', it: 'Auto sportello', es: 'Coche tapa', pl: 'Samochód klapka' },
  'Voiture climatisation': { en: 'Car climate', de: 'Auto Klimaanlage', nl: 'Auto airco', it: 'Auto climatizzazione', es: 'Coche climatización', pl: 'Samochód klimatyzacja' },
  'Voiture dégivrage': { en: 'Car defrost', de: 'Auto Enteisung', nl: 'Auto ontdooien', it: 'Auto sbrinamento', es: 'Coche desempañado', pl: 'Samochód odmrażanie' },
  'Voiture volant chauffant': { en: 'Car heated steering wheel', de: 'Auto Lenkradheizung', nl: 'Auto stuurverwarming', it: 'Auto volante riscaldato', es: 'Coche volante calefactado', pl: 'Samochód podgrzewana kierownica' },
  'Voiture température intérieure': { en: 'Car inside temperature', de: 'Auto Innentemperatur', nl: 'Auto binnentemperatuur', it: 'Auto temperatura interna', es: 'Coche temperatura interior', pl: 'Samochód temperatura wewnątrz' },
  'Voiture température extérieure': { en: 'Car outside temperature', de: 'Auto Außentemperatur', nl: 'Auto buitentemperatuur', it: 'Auto temperatura esterna', es: 'Coche temperatura exterior', pl: 'Samochód temperatura zewnętrzna' },
  'Litière': { en: 'Litter box', de: 'Katzenklo', nl: 'Kattenbak', it: 'Lettiera', es: 'Arenero', pl: 'Kuweta' },
  'Litière autonettoyante': { en: 'Self-cleaning litter box', de: 'Selbstreinigendes Katzenklo', nl: 'Zelfreinigende kattenbak', it: 'Lettiera autopulente', es: 'Arenero autolimpiable', pl: 'Kuweta samoczyszcząca' },
  'Litière bac plein': { en: 'Litter box bin full', de: 'Katzenklo Behälter voll', nl: 'Kattenbak afvalbak vol', it: 'Lettiera contenitore pieno', es: 'Arenero depósito lleno', pl: 'Kuweta pojemnik pełny' },
  'Litière manque de litière': { en: 'Litter box low litter', de: 'Katzenklo Streu fehlt', nl: 'Kattenbak te weinig grit', it: 'Lettiera sabbia scarsa', es: 'Arenero falta arena', pl: 'Kuweta brak żwirku' },
  'Litière niveau de litière': { en: 'Litter box litter level', de: 'Katzenklo Streustand', nl: 'Kattenbak gritniveau', it: 'Lettiera livello sabbia', es: 'Arenero nivel de arena', pl: 'Kuweta poziom żwirku' },
  'Litière état': { en: 'Litter box status', de: 'Katzenklo Status', nl: 'Kattenbak status', it: 'Lettiera stato', es: 'Arenero estado', pl: 'Kuweta stan' },
  'Litière passages': { en: 'Litter box times used', de: 'Katzenklo Nutzungen', nl: 'Kattenbak bezoeken', it: 'Lettiera utilizzi', es: 'Arenero usos', pl: 'Kuweta użycia' },
  'Fontaine': { en: 'Water fountain', de: 'Trinkbrunnen', nl: 'Drinkfontein', it: 'Fontanella', es: 'Fuente', pl: 'Poidło' },
  'Fontaine à eau': { en: 'Pet water fountain', de: 'Haustier-Trinkbrunnen', nl: 'Drinkfontein voor huisdieren', it: 'Fontanella per animali', es: 'Fuente para mascotas', pl: 'Poidło dla zwierząt' },
  'Fontaine manque d’eau': { en: 'Water fountain low water', de: 'Trinkbrunnen Wassermangel', nl: 'Drinkfontein watertekort', it: 'Fontanella acqua scarsa', es: 'Fuente falta de agua', pl: 'Poidło brak wody' },
  'Fontaine filtre': { en: 'Water fountain filter', de: 'Trinkbrunnen Filter', nl: 'Drinkfontein filter', it: 'Fontanella filtro', es: 'Fuente filtro', pl: 'Poidło filtr' },
  'Fontaine jours de filtre': { en: 'Water fountain filter days', de: 'Trinkbrunnen Filtertage', nl: 'Drinkfontein filterdagen', it: 'Fontanella giorni filtro', es: 'Fuente días de filtro', pl: 'Poidło dni filtra' },
  'Fontaine pompe': { en: 'Water fountain pump', de: 'Trinkbrunnen Pumpe', nl: 'Drinkfontein pomp', it: 'Fontanella pompa', es: 'Fuente bomba', pl: 'Poidło pompa' },
  'Fontaine filtre remplacé': { en: 'Water fountain filter replaced', de: 'Trinkbrunnen Filter gewechselt', nl: 'Drinkfontein filter vervangen', it: 'Fontanella filtro sostituito', es: 'Fuente filtro cambiado', pl: 'Poidło filtr wymieniony' },
  // Lot A (ADR 0401) — début
  'Cours de piano': { en: 'Piano lesson', de: 'Klavierstunde', nl: 'Pianples', it: 'Lezione di pianoforte', es: 'Clase de piano', pl: 'Lekcja fortepianu' },
  'Salle de musique': { en: 'Music room', de: 'Musikzimmer', nl: 'Muziekkamer', it: 'Sala di musica', es: 'Sala de música', pl: 'Sala muzyczna' },
  'Apporter les partitions.': { en: 'Bring the sheet music.', de: 'Die Noten mitbringen.', nl: 'De bladmuziek meenemen.', it: 'Portare gli spartiti.', es: 'Llevar las partituras.', pl: 'Zabrać nuty.' },
  // Lot J (ADR 0412) : deux rappels en retard de plusieurs jours (K2), le téléphone d'une personne absente (K3).
  'Rapporter les livres': { en: 'Return the library books', de: 'Die Bücher zurückbringen', nl: 'De bibliotheekboeken terugbrengen', it: 'Restituire i libri alla biblioteca', es: 'Devolver los libros de la biblioteca', pl: 'Oddać książki do biblioteki' },
  'Payer la cantine': { en: 'Pay the school canteen', de: 'Die Schulkantine bezahlen', nl: 'De schoolkantine betalen', it: 'Pagare la mensa', es: 'Pagar el comedor', pl: 'Zapłacić za stołówkę' },
  'Téléphone d’Alex batterie': { en: 'Alex’s phone battery', de: 'Alex’ Telefon Batterie', nl: 'Telefoon van Alex batterij', it: 'Telefono di Alex batteria', es: 'Teléfono de Alex batería', pl: 'Telefon Alexa bateria' },
  'Téléphone d’Alex': { en: 'Alex’s phone', de: 'Alex’ Telefon', nl: 'Telefoon van Alex', it: 'Telefono di Alex', es: 'Teléfono de Alex', pl: 'Telefon Alexa' },
  'Détartrer la cafetière': { en: 'Descale the coffee machine', de: 'Kaffeemaschine entkalken', nl: 'Koffiemachine ontkalken', it: 'Decalcificare la macchina del caffè', es: 'Descalcificar la cafetera', pl: 'Odkamienić ekspres do kawy' },
  'Tester les détecteurs de fumée': { en: 'Test the smoke detectors', de: 'Rauchmelder testen', nl: 'Rookmelders testen', it: 'Provare i rilevatori di fumo', es: 'Probar los detectores de humo', pl: 'Sprawdzić czujniki dymu' },
  'Lait': { en: 'Milk', de: 'Milch', nl: 'Melk', it: 'Latte', es: 'Leche', pl: 'Mleko' },
  'Blanc chaud, culot E27': { en: 'Warm white, E27 base', de: 'Warmweiß, Sockel E27', nl: 'Warm wit, fitting E27', it: 'Bianco caldo, attacco E27', es: 'Blanco cálido, casquillo E27', pl: 'Ciepła biel, trzonek E27' },
  'Pâtes': { en: 'Pasta', de: 'Nudeln', nl: 'Pasta', it: 'Pasta', es: 'Pasta', pl: 'Makaron' },
  'Gâteau': { en: 'Cake', de: 'Kuchen', nl: 'Taart', it: 'Torta', es: 'Tarta', pl: 'Ciasto' },
  'Vacances à la mer': { en: 'Seaside holiday', de: 'Urlaub am Meer', nl: 'Vakantie aan zee', it: 'Vacanza al mare', es: 'Vacaciones en la playa', pl: 'Wakacje nad morzem' },
  // Lot A (ADR 0401) — fin
  // Lot B (ADR 0402) — début
  'Onduleur de secours': { en: 'Backup UPS', de: 'Notstrom-USV', nl: 'Noodstroom-UPS', it: 'Gruppo di continuità', es: 'SAI de respaldo', pl: 'Awaryjny zasilacz UPS' },
  'Onduleur de secours Statut': { en: 'Backup UPS Status', de: 'Notstrom-USV Status', nl: 'Noodstroom-UPS Status', it: 'Gruppo di continuità Stato', es: 'SAI de respaldo Estado', pl: 'Awaryjny zasilacz UPS Stan' },
  'Onduleur de secours Charge': { en: 'Backup UPS Charge', de: 'Notstrom-USV Ladung', nl: 'Noodstroom-UPS Lading', it: 'Gruppo di continuità Carica', es: 'SAI de respaldo Carga', pl: 'Awaryjny zasilacz UPS Naładowanie' },
  'Onduleur de secours Autonomie': { en: 'Backup UPS Runtime', de: 'Notstrom-USV Laufzeit', nl: 'Noodstroom-UPS Autonomie', it: 'Gruppo di continuità Autonomia', es: 'SAI de respaldo Autonomía', pl: 'Awaryjny zasilacz UPS Czas pracy' },
  'Mode invité': { en: 'Guest mode', de: 'Gastmodus', nl: 'Gastmodus', it: 'Modalità ospiti', es: 'Modo invitados', pl: 'Tryb gościa' },
  // Lot B (ADR 0402) — fin
  // Lot C (ADR 0405) — début
  'Cuve de fioul': { en: 'Heating oil tank', de: 'Heizöltank', nl: 'Stookolietank', it: 'Serbatoio del gasolio', es: 'Depósito de gasóleo', pl: 'Zbiornik oleju opałowego' },
  'Cuve de fioul volume': { en: 'Heating oil tank volume', de: 'Heizöltank Volumen', nl: 'Stookolietank volume', it: 'Serbatoio del gasolio volume', es: 'Depósito de gasóleo volumen', pl: 'Zbiornik oleju opałowego objętość' },
  'Cuve de fioul niveau': { en: 'Heating oil tank level', de: 'Heizöltank Füllstand', nl: 'Stookolietank niveau', it: 'Serbatoio del gasolio livello', es: 'Depósito de gasóleo nivel', pl: 'Zbiornik oleju opałowego poziom' },
  'Jauge de cuve': { en: 'Tank gauge', de: 'Tankanzeige', nl: 'Tankmeter', it: 'Indicatore di livello', es: 'Medidor de depósito', pl: 'Wskaźnik poziomu' },
  // Lot C2 (ADR 0414) : une cuve que Loggia ne reconnaît pas seule — un capteur à ultrasons sous la cuve, qui mesure la hauteur du liquide en mm.
  'Cuve d’eau de pluie': { en: 'Rainwater tank', de: 'Regenwassertank', nl: 'Regenwatertank', it: 'Serbatoio dell’acqua piovana', es: 'Depósito de agua de lluvia', pl: 'Zbiornik na deszczówkę' },
  'Cuve d’eau de pluie hauteur': { en: 'Rainwater tank height', de: 'Regenwassertank Höhe', nl: 'Regenwatertank hoogte', it: 'Serbatoio dell’acqua piovana altezza', es: 'Depósito de agua de lluvia altura', pl: 'Zbiornik na deszczówkę wysokość' },
  'Capteur à ultrasons': { en: 'Ultrasonic sensor', de: 'Ultraschallsensor', nl: 'Ultrasone sensor', it: 'Sensore a ultrasuoni', es: 'Sensor ultrasónico', pl: 'Czujnik ultradźwiękowy' },
  // L'électroménager connecté (lot G, M1 ; ADR 0409) : un lave-linge qui tourne et un sèche-linge fini, aux mots de deux intégrations.
  'Lave-linge': { en: 'Washing machine', de: 'Waschmaschine', nl: 'Wasmachine', it: 'Lavatrice', es: 'Lavadora', pl: 'Pralka' },
  'Sèche-linge': { en: 'Tumble dryer', de: 'Trockner', nl: 'Droger', it: 'Asciugatrice', es: 'Secadora', pl: 'Suszarka' },
  'Électroménager connecté': { en: 'Connected appliance', de: 'Vernetztes Haushaltsgerät', nl: 'Aangesloten huishoudapparaat', it: 'Elettrodomestico connesso', es: 'Electrodoméstico conectado', pl: 'Urządzenie AGD z łącznością' },
  'Lave-linge état': { en: 'Washing machine status', de: 'Waschmaschine Status', nl: 'Wasmachine status', it: 'Lavatrice stato', es: 'Lavadora estado', pl: 'Pralka stan' },
  'Lave-linge porte': { en: 'Washing machine door', de: 'Waschmaschine Tür', nl: 'Wasmachine deur', it: 'Lavatrice sportello', es: 'Lavadora puerta', pl: 'Pralka drzwi' },
  'Lave-linge fin du programme': { en: 'Washing machine program end', de: 'Waschmaschine Programmende', nl: 'Wasmachine einde programma', it: 'Lavatrice fine programma', es: 'Lavadora fin del programa', pl: 'Pralka koniec programu' },
  'Lave-linge programme': { en: 'Washing machine program', de: 'Waschmaschine Programm', nl: 'Wasmachine programma', it: 'Lavatrice programma', es: 'Lavadora programa', pl: 'Pralka program' },
  'Lave-linge avancement': { en: 'Washing machine progress', de: 'Waschmaschine Fortschritt', nl: 'Wasmachine voortgang', it: 'Lavatrice avanzamento', es: 'Lavadora progreso', pl: 'Pralka postęp' },
  'Lave-linge puissance': { en: 'Washing machine power', de: 'Waschmaschine Leistung', nl: 'Wasmachine vermogen', it: 'Lavatrice potenza', es: 'Lavadora potencia', pl: 'Pralka moc' },
  'Sèche-linge état': { en: 'Tumble dryer status', de: 'Trockner Status', nl: 'Droger status', it: 'Asciugatrice stato', es: 'Secadora estado', pl: 'Suszarka stan' },
  'Sèche-linge porte': { en: 'Tumble dryer door', de: 'Trockner Tür', nl: 'Droger deur', it: 'Asciugatrice sportello', es: 'Secadora puerta', pl: 'Suszarka drzwi' },
  'Sèche-linge réservoir plein': { en: 'Tumble dryer tank full', de: 'Trockner Behälter voll', nl: 'Droger reservoir vol', it: 'Asciugatrice serbatoio pieno', es: 'Secadora depósito lleno', pl: 'Suszarka zbiornik pełny' },
  'Imprimante': { en: 'Printer', de: 'Drucker', nl: 'Printer', it: 'Stampante', es: 'Impresora', pl: 'Drukarka' },
  'Imprimante laser couleur': { en: 'Colour laser printer', de: 'Farblaserdrucker', nl: 'Kleurenlaserprinter', it: 'Stampante laser a colori', es: 'Impresora láser a color', pl: 'Kolorowa drukarka laserowa' },
  'Imprimante état': { en: 'Printer status', de: 'Drucker Status', nl: 'Printer status', it: 'Stampante stato', es: 'Impresora estado', pl: 'Drukarka stan' },
  'prête': { en: 'ready', de: 'bereit', nl: 'gereed', it: 'pronta', es: 'lista', pl: 'gotowa' },
  'Imprimante toner noir': { en: 'Printer black toner', de: 'Drucker Toner Schwarz', nl: 'Printer toner zwart', it: 'Stampante toner nero', es: 'Impresora tóner negro', pl: 'Drukarka toner czarny' },
  'Imprimante toner cyan': { en: 'Printer cyan toner', de: 'Drucker Toner Cyan', nl: 'Printer toner cyaan', it: 'Stampante toner ciano', es: 'Impresora tóner cian', pl: 'Drukarka toner cyjan' },
  'Imprimante toner magenta': { en: 'Printer magenta toner', de: 'Drucker Toner Magenta', nl: 'Printer toner magenta', it: 'Stampante toner magenta', es: 'Impresora tóner magenta', pl: 'Drukarka toner magenta' },
  'Imprimante toner jaune': { en: 'Printer yellow toner', de: 'Drucker Toner Gelb', nl: 'Printer toner geel', it: 'Stampante toner giallo', es: 'Impresora tóner amarillo', pl: 'Drukarka toner żółty' },
  'Imprimante tambour': { en: 'Printer drum', de: 'Drucker Trommel', nl: 'Printer drum', it: 'Stampante tamburo', es: 'Impresora tambor', pl: 'Drukarka bęben' },
  'Tablette murale': { en: 'Wall tablet', de: 'Wandtablet', nl: 'Wandtablet', it: 'Tablet a parete', es: 'Tableta de pared', pl: 'Tablet ścienny' },
  'Tablette murale batterie': { en: 'Wall tablet battery', de: 'Wandtablet Akku', nl: 'Wandtablet batterij', it: 'Tablet a parete batteria', es: 'Tableta de pared batería', pl: 'Tablet ścienny bateria' },
  'Tablette murale état de la batterie': { en: 'Wall tablet battery state', de: 'Wandtablet Akkuzustand', nl: 'Wandtablet batterijstatus', it: 'Tablet a parete stato batteria', es: 'Tableta de pared estado de la batería', pl: 'Tablet ścienny stan baterii' },
  'Téléphone': { en: 'Phone', de: 'Telefon', nl: 'Telefoon', it: 'Telefono', es: 'Teléfono', pl: 'Telefon' },
  'Tablette': { en: 'Tablet', de: 'Tablet', nl: 'Tablet', it: 'Tablet', es: 'Tableta', pl: 'Tablet' },
  // Les jetons longue durée de la page « Accès à Home Assistant » (lot I, ADR 0411) : des noms de clients, comme ceux qu'on donne à un jeton.
  'Tablette du couloir': { en: 'Hallway tablet', de: 'Flur-Tablet', nl: 'Tablet in de gang', it: 'Tablet del corridoio', es: 'Tableta del pasillo', pl: 'Tablet w korytarzu' },
  'Script d’export': { en: 'Export script', de: 'Export-Skript', nl: 'Exportscript', it: 'Script di esportazione', es: 'Script de exportación', pl: 'Skrypt eksportu' },
  'Ardoise du salon': { en: 'Living room slate', de: 'Wohnzimmer-Tafel', nl: 'Schrijfbord in de woonkamer', it: 'Lavagna del salotto', es: 'Pizarra del salón', pl: 'Tablica w salonie' },
  'Essai de sauvegarde': { en: 'Backup test', de: 'Sicherungstest', nl: 'Back-uptest', it: 'Prova di backup', es: 'Prueba de copia de seguridad', pl: 'Test kopii zapasowej' },
  'test': { en: 'test', de: 'Test', nl: 'test', it: 'test', es: 'prueba', pl: 'test' },
  'silence': { en: 'silence', de: 'Stummschaltung', nl: 'stilte', it: 'silenzio', es: 'silencio', pl: 'wyciszenie' },
  'qualité du lien': { en: 'link quality', de: 'Verbindungsqualität', nl: 'verbindingskwaliteit', it: 'qualità del collegamento', es: 'calidad del enlace', pl: 'jakość łącza' },
  // Lot C (ADR 0405) — fin
  // Lot D (ADR 0406) — début : le sous-compteur du bureau (C15), la puissance souscrite (C17), la puissance d'une ampoule (C19).
  'Tableau du bureau': { en: 'Office sub-panel', de: 'Unterverteilung Büro', nl: 'Groepenkast kantoor', it: 'Quadro dello studio', es: 'Cuadro del despacho', pl: 'Rozdzielnica biura' },
  'Compteur puissance souscrite': { en: 'Meter subscribed power', de: 'Zähler vertragliche Leistung', nl: 'Meter gecontracteerd vermogen', it: 'Contatore potenza impegnata', es: 'Contador potencia contratada', pl: 'Licznik moc umowna' },
  'Ampoule Chambre puissance': { en: 'Bedroom bulb power', de: 'Glühbirne Schlafzimmer Leistung', nl: 'Lamp slaapkamer vermogen', it: 'Lampadina camera potenza', es: 'Bombilla dormitorio potencia', pl: 'Żarówka sypialnia moc' },
  // Lot D (ADR 0406) — fin
};

/** Le nom d'un appareil, sinon d'un lieu, dans la langue de la demonstration. */
const etiquette = (fr) => (APPAREILS[fr] && APPAREILS[fr][LANGUE_DEMO]) || lieu(fr);

/* Quelle piece a quel etage (05/10). Le garage n'y figure pas : une zone sans
 * etage reste visible quel que soit le filtre. */
const ETAGE_DE = { salon: 'rdc', cuisine: 'rdc', entree: 'rdc', chambre: 'etage', bureau: 'etage', salle_de_bain: 'etage' };

const PIECES = [
  ['salon', 'Salon', 21.4, 47, 612],
  ['cuisine', 'Cuisine', 22.8, 51, null],
  ['chambre', 'Chambre', 19.6, 49, 1659],  // « Confiné » (rouge), la chambre de sa maquette « Cartes capteurs » : la carte « A surveiller » a de quoi montrer
  ['bureau', 'Bureau', 20.9, 45, 538],
  ['entree', 'Entrée', 20.1, 46, null],
  ['salle_de_bain', 'Salle de bain', 23.2, 68, null],  // « Humide » : la salle de bain de sa maquette, après la douche
];

/* Les instants de la porte de la démo (ADR 0312), relus à l'ouverture : un appui il y a 4 min, un colis il y a 25. */
const PORTE_DEMO = {
  sonnette: () => new Date(Date.now() - 4 * 60000).toISOString(),
  colis: () => new Date(Date.now() - 25 * 60000).toISOString(),
};
// Le colis d'UniFi Protect porte la clé de traduction `package` : c'est par elle qu'il se reconnaît.
const CLES_CAMERA_DEMO = { 'event.camera_entree_colis': 'package', 'binary_sensor.camera_entree_pleurs': 'baby_cry', 'select.camera_entree_position': 'preset' };
const metaPorteDemo = (id) => (CLES_CAMERA_DEMO[id] ? { key: CLES_CAMERA_DEMO[id] } : {});

function etatsInitiaux() {
  const states = {
    // Le soleil des volets (§ 9) : levé à 07:47, couché à 20:24, sa position à l'heure de la démo.
    'sun.sun': etatSoleilDemo(horlogeVolets()),
    'weather.maison': s('partlycloudy', { friendly_name: 'Météo', temperature: 24.3, humidity: 52, temperature_unit: '°C', supported_features: 3,
      apparent_temperature: 26, wind_speed: 9, wind_gust_speed: 20, wind_bearing: 281, wind_speed_unit: 'km/h',
      pressure: 1014, pressure_unit: 'hPa', uv_index: 3, visibility: 12 }),
    // Ses capteurs de Météo-France (lot 5 du 31/10, ADR 0309) : les probabilités, et une averse dans 20 minutes.
    ...capteursMeteoFranceDemo(),
    /* 39 = maison (1) + absent (2) + nuit (4) + vacances (32), les quatre modes
     * que `callService` modelise plus bas. Un vrai panneau publie ce masque, et
     * c'est lui qui dit au moteur d'actions quels armements l'entite accepte :
     * sans lui, aucun mode n'etait declare, et chaque armement se faisait
     * refuser des qu'il passait par la verification. Desarmer, lui, n'a pas de
     * bit — on en sort toujours. */
    'alarm_control_panel.maison': s('disarmed', { friendly_name: 'Alarme', supported_features: 39 }),
    'lock.porte_entree': s('locked', { friendly_name: 'Porte d’entrée' }),
    // La sirene de la vue Securite (ADR 0034) : deux sonneries, pas de duree
    // geree — le test sonore l'eteint lui-meme apres trois secondes.
    'siren.interieure': s('off', { friendly_name: 'Sirène intérieure', supported_features: 7, available_tones: ['alarme', 'carillon'] }),
    // La camera de l'entree et ses reglages : cinq interrupteurs du meme appareil.
    'camera.entree': s('idle', { friendly_name: 'Caméra entrée' }),
    'switch.camera_entree_detection_mouvement': s('on', { friendly_name: 'Caméra entrée Détection de mouvement' }),
    'switch.camera_entree_suivi': s('off', { friendly_name: 'Caméra entrée Suivi de mouvement' }),
    'switch.camera_entree_pleurs': s('on', { friendly_name: 'Caméra entrée Détection des pleurs' }),
    'switch.camera_entree_prive': s('off', { friendly_name: 'Caméra entrée Mode privé' }),
    'switch.camera_entree_voyant': s('on', { friendly_name: 'Caméra entrée Voyant' }),
    // Ses deux detecteurs : ce que la tuile raconte en dernier evenement (ADR 0031).
    'binary_sensor.camera_entree_mouvement': s('off', { friendly_name: 'Caméra entrée Mouvement', device_class: 'motion' }),
    'binary_sensor.camera_entree_personne': s('off', { friendly_name: 'Caméra entrée Personne' }),
    /* Ses pleurs (clé `baby_cry`, classe `sound`) et ses positions mémorisées (clé `preset`) : lot G, ADR 0409. Le `select` des positions
     * reste « inconnu » en permanence, comme chez les caméras qui en publient : elle ne dit jamais où elle est. */
    'binary_sensor.camera_entree_pleurs': s('off', { friendly_name: 'Caméra entrée Pleurs', device_class: 'sound' }),
    'select.camera_entree_position': s('unknown', { friendly_name: 'Caméra entrée Position', options: [lieu('Entrée'), lieu('Garage'), lieu('Terrasse'), lieu('Jardin')] }),
    /* La sonnette et le colis de la caméra (lot 8 du 31/10, ADR 0312) : des entités `event`, dont l'état est l'instant — un appui
     * il y a 4 minutes, un colis déposé il y a 25. Le journal de l'écran et « En ce moment » les disent. */
    'event.camera_entree_sonnette': s(PORTE_DEMO.sonnette(), { friendly_name: 'Caméra entrée Sonnette', device_class: 'doorbell', event_types: ['ring'], event_type: 'ring' }),
    'event.camera_entree_colis': s(PORTE_DEMO.colis(), { friendly_name: 'Caméra entrée Colis', event_types: ['detected'], event_type: 'detected' }),
    // Le sonometre du salon : la pastille « Bruit » de la barre de confort (ADR 0039).
    'sensor.salon_bruit': s(34, { friendly_name: 'Salon Bruit', unit_of_measurement: 'dB', device_class: 'sound_pressure' }),
    /* La machine de la vue Systeme (ADR 0037) : un System Monitor tel que la
     * decouverte le reconnait — la charge processeur, et ses freres sur le meme
     * appareil — puis les trois mises a jour que publie le Superviseur. */
    'sensor.system_monitor_processor_use': s(18, { friendly_name: 'System Monitor Processor use', unit_of_measurement: '%' }),
    'sensor.system_monitor_memory_use_percent': s(31, { friendly_name: 'System Monitor Memory usage', unit_of_measurement: '%' }),
    'sensor.system_monitor_memory_use': s(2540, { friendly_name: 'System Monitor Memory use', unit_of_measurement: 'MiB', device_class: 'data_size' }),
    'sensor.system_monitor_memory_free': s(5652, { friendly_name: 'System Monitor Memory free', unit_of_measurement: 'MiB', device_class: 'data_size' }),
    'sensor.system_monitor_disk_use_percent': s(46, { friendly_name: 'System Monitor Disk usage', unit_of_measurement: '%' }),
    'sensor.system_monitor_processor_temperature': s(52, { friendly_name: 'System Monitor Processor temperature', unit_of_measurement: '°C', device_class: 'temperature' }),
    'sensor.system_monitor_last_boot': s(new Date(Date.now() - (12 * 24 + 6) * 3600000).toISOString(), { friendly_name: 'System Monitor Last boot', device_class: 'timestamp' }),
    'sensor.system_monitor_swap_use_percent': s(4, { friendly_name: 'System Monitor Swap usage', unit_of_measurement: '%' }),
    'sensor.system_monitor_swap_use': s(82, { friendly_name: 'System Monitor Swap use', unit_of_measurement: 'MiB', device_class: 'data_size' }),
    'sensor.system_monitor_swap_free': s(1966, { friendly_name: 'System Monitor Swap free', unit_of_measurement: 'MiB', device_class: 'data_size' }),
    'sensor.system_monitor_network_throughput_in_eth0': s(4.2, { friendly_name: 'System Monitor Network throughput in eth0', unit_of_measurement: 'Mbit/s', device_class: 'data_rate' }),
    'sensor.system_monitor_network_throughput_out_eth0': s(1.1, { friendly_name: 'System Monitor Network throughput out eth0', unit_of_measurement: 'Mbit/s', device_class: 'data_rate' }),
    'update.home_assistant_core_update': s('on', { friendly_name: 'Home Assistant Core Update', title: 'Home Assistant Core', installed_version: '2026.3.4', latest_version: '2026.4.0' }),
    'update.home_assistant_supervisor_update': s('off', { friendly_name: 'Home Assistant Supervisor Update', title: 'Home Assistant Supervisor', installed_version: '2026.03.2', latest_version: '2026.03.2' }),
    'update.home_assistant_operating_system_update': s('off', { friendly_name: 'Home Assistant Operating System Update', title: 'Home Assistant Operating System', installed_version: '16.2', latest_version: '16.2' }),
    /* Les sauvegardes automatiques (lot 10 du 31/10, ADR 0314) : celle de cette nuit, à 3 h, a échoué ; la dernière réussie est
     * celle de la veille. L'administrateur le lit au rail de l'Accueil, et la pastille de la vue Système passe à l'ambre. */
    'sensor.backup_last_successful_automatic_backup': s(troisHeures(-1), { friendly_name: 'Backup Dernière sauvegarde automatique réussie', device_class: 'timestamp' }),
    'sensor.backup_last_attempted_automatic_backup': s(troisHeures(0), { friendly_name: 'Backup Dernière tentative de sauvegarde automatique', device_class: 'timestamp' }),
    'sensor.backup_next_scheduled_automatic_backup': s(troisHeures(1), { friendly_name: 'Backup Prochaine sauvegarde automatique programmée', device_class: 'timestamp' }),
    'sensor.backup_backup_manager_state': s('idle', { friendly_name: 'Backup État du gestionnaire de sauvegarde', device_class: 'enum', options: ['idle', 'create_backup', 'blocked', 'receive_backup', 'restore_backup'] }),
    // Des firmwares Zigbee et un module HACS en attente : la section des mises
    // a jour les range par integration (maquettes du 18/09).
    'update.interrupteur_couloir_firmware': s('on', { friendly_name: 'Interrupteur Couloir', installed_version: '1124102917', latest_version: '1124103169' }),
    'update.interrupteur_chambre_firmware': s('on', { friendly_name: 'Interrupteur Chambre', installed_version: '1107324829', latest_version: '1124103169' }),
    'update.carte_meteo_animee_update': s('on', { friendly_name: 'Carte météo animée', installed_version: 'v2.0.1', latest_version: 'v2.0.2' }),
    // Un module complémentaire (lot H, ADR 0410, S3) : « Tout installer » le passe avant les firmwares, et le cœur en dernier.
    'update.esphome_update': s('on', { friendly_name: 'ESPHome Update', title: 'ESPHome', installed_version: '2026.3.1', latest_version: '2026.3.2', supported_features: 25 }),
    // Des automatisations Home Assistant : Loggia les liste, les allume, les
    // lance — il ne les ecrit pas. Sans elles, leur section serait vide ici.
    'automation.lumiere_couloir_la_nuit': s('on', { friendly_name: 'Lumière couloir la nuit', last_triggered: ilYaMin(420) }),
    'automation.veilleuse_chambre_au_coucher': s('on', { friendly_name: 'Veilleuse chambre au coucher', last_triggered: ilYaMin(900) }),
    'automation.eclairage_terrasse_au_crepuscule': s('off', { friendly_name: 'Éclairage terrasse au crépuscule', last_triggered: ilYaMin(8600) }),
    'automation.volets_ouverture_du_matin': s('on', { friendly_name: 'Volets : ouverture du matin', last_triggered: ilYaMin(560) }),
    'automation.volets_fermeture_au_coucher_du_soleil': s('on', { friendly_name: 'Volets : fermeture au coucher du soleil', last_triggered: ilYaMin(80) }),
    'automation.chauffage_consigne_de_nuit': s('on', { friendly_name: 'Chauffage : consigne de nuit', last_triggered: ilYaMin(1000) }),
    'automation.radiateur_bureau_hors_gel': s('off', { friendly_name: 'Radiateur bureau hors gel' }),
    'automation.alarme_armement_en_partant': s('on', { friendly_name: 'Alarme : armement en partant', last_triggered: ilYaMin(2900) }),
    'automation.sonnette_vers_le_telephone': s('on', { friendly_name: 'Sonnette vers le téléphone', last_triggered: ilYaMin(190) }),
    'automation.delestage_du_chauffe_eau': s('on', { friendly_name: 'Délestage du chauffe-eau', last_triggered: ilYaMin(1300) }),
    'automation.arrosage_du_potager': s('on', { friendly_name: 'Arrosage du potager', last_triggered: ilYaMin(700) }),
    'automation.lave_linge_termine': s('on', { friendly_name: 'Lave-linge terminé', last_triggered: ilYaMin(1500) }),
    // Le réservoir du distributeur et une plante : ce que la vue Objets et
    // leurs fiches ont a montrer. Le réservoir est un helper SANS appareil,
    // comme chez l'utilisateur ; le distributeur lui-même et ses
    // automatisations viennent de `etatsDistributeur()`, selon la variante.
    'input_number.croquettes_reservoir': s(760, { friendly_name: 'Réservoir de croquettes', min: 0, max: 2000, step: 10, unit_of_measurement: 'g' }),
    // Un repas de l'ANCIENNE liste qui ne distribuait rien : l'encart de
    // migration le compte « non relié » (ADR 0155).
    'input_boolean.repas_matin': s('on', { friendly_name: 'Repas du matin' }),
    'sensor.basilic_moisture': s(62, { friendly_name: 'Basilic humidité du sol', device_class: 'moisture', unit_of_measurement: '%' }),
    'sensor.basilic_temperature': s(21.4, { friendly_name: 'Basilic température', device_class: 'temperature', unit_of_measurement: '°C' }),
    'sensor.basilic_illuminance': s(1800, { friendly_name: 'Basilic lumière', device_class: 'illuminance', unit_of_measurement: 'lx' }),
    'sensor.basilic_conductivity': s(640, { friendly_name: 'Basilic conductivité', unit_of_measurement: 'µS/cm' }),
    'sensor.basilic_battery': s(81, { friendly_name: 'Basilic pile', device_class: 'battery', unit_of_measurement: '%' }),
    'sensor.production_solaire': s(1840, { friendly_name: 'Production solaire', unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.reseau': s(-460, { friendly_name: 'Réseau', unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.surplus': s(460, { friendly_name: 'Surplus', unit_of_measurement: 'W', device_class: 'power' }),
    /* Les kWh du jour : sans eux, pas de bilan ni de cadran d'autosuffisance.
     *
     * Chacun porte `last_reset`, comme un `utility_meter` remis a zero cette
     * nuit. C'est a cet attribut que l'apercu reconnait un compteur dont
     * l'etat EST le total de la journee, au lieu d'aller chercher la variation
     * du jour dans les statistiques (jourstat.js, ADR 0162). Une maison de
     * demonstration doit se comporter comme une vraie.
     *
     * LEURS VALEURS NE S'ÉCRIVENT PLUS ICI (24/12, audit des utilisateurs, U20 ; ADR 0418) : 184,6 kWh du mois en haut, 74,8 au
     * calendrier. Un seul modèle les compte tous, du jour à l'année (`etatsEnergieDemo`, plus bas). */
    'sensor.conso_jour': s(0, { friendly_name: 'Achat du jour', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.production_jour': s(0, { friendly_name: 'Production du jour', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.injection_jour': s(0, { friendly_name: 'Injection du jour', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.conso_jour_hc': s(0, { friendly_name: 'Consommation heures creuses', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.conso_jour_hp': s(0, { friendly_name: 'Consommation heures pleines', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    /* Le cout du jour : Home Assistant le calcule lui-meme a partir du tarif
     * declare dans son tableau de bord Energie (`stat_cost`). La devise se lit
     * sur l'entite, jamais supposee en euros. */
    'sensor.cout_du_jour': s(0, { friendly_name: etiquette('Coût du jour'), unit_of_measurement: '€', device_class: 'monetary', last_reset: MINUIT }),
    /* Ce que le surplus RAPPORTE. Home Assistant le tient lui-meme des qu'un
     * tarif de rachat est declare (`stat_compensation`), comme il tient le
     * cout : 0,1269 EUR le kWh injecte. */
    'sensor.revente_du_jour': s(0, { friendly_name: etiquette('Revente du jour'), unit_of_measurement: '€', device_class: 'monetary', last_reset: MINUIT }),
    'sensor.part_fossile_reseau': s(38, { friendly_name: 'Part fossile du réseau', unit_of_measurement: '%' }),
    // Electricity Maps (ADR 0319) : son intensité carbone, à côté de sa part fossile ; l'une et l'autre reconnues à leur clé.
    'sensor.intensite_carbone_reseau': s(56, { friendly_name: 'Intensité carbone du réseau', unit_of_measurement: 'gCO2eq/kWh' }),
    /* Les POSTES de consommation (06/10) : la section existait, la demo n'avait
     * jamais de quoi la remplir. Chacun sa puissance et ses kWh du jour, comme
     * ce qu'un tableau de bord Energie declare. */
    'sensor.pc_bureau_puissance': s(153, { friendly_name: etiquette('PC bureau'), unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.pc_bureau_jour': s(0, { friendly_name: etiquette('PC bureau du jour'), unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.nas_puissance': s(34, { friendly_name: etiquette('Serveur de fichiers'), unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.nas_jour': s(0, { friendly_name: etiquette('Serveur de fichiers du jour'), unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.lave_vaisselle_puissance': s(0, { friendly_name: etiquette('Lave-vaisselle'), unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.lave_vaisselle_jour': s(0, { friendly_name: etiquette('Lave-vaisselle du jour'), unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.radiateur_chambre_puissance': s(0, { friendly_name: etiquette('Radiateur chambre'), unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.radiateur_chambre_jour': s(0, { friendly_name: etiquette('Radiateur chambre du jour'), unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    // La puissance du module du bureau (planning de chauffe) : le moteur de la démo la fait suivre le mode.
    'sensor.radiateur_bureau_puissance': s(0, { friendly_name: etiquette('Radiateur bureau'), unit_of_measurement: 'W', device_class: 'power' }),
    /* Un onduleur de secours (lot B, ADR 0402, M5) : l'intégration NUT, passé sur batterie — la ligne « Coupure de courant » du rail
     * de l'Accueil (administrateur) et la carte « Onduleur » des veilles. Aucune commande : il se lit, il ne se pilote pas. */
    'sensor.onduleur_secours_etat': s('OB DISCHRG', { friendly_name: etiquette('Onduleur de secours Statut') }),
    'sensor.onduleur_secours_charge': s(64, { friendly_name: etiquette('Onduleur de secours Charge'), unit_of_measurement: '%', device_class: 'battery' }),
    'sensor.onduleur_secours_autonomie': s(38, { friendly_name: etiquette('Onduleur de secours Autonomie'), unit_of_measurement: 'min', device_class: 'duration' }),
    // Le mode invité (ADR 0016) : allumé, avec son heure de fin dans la configuration de la présence (lot B, C25).
    'input_boolean.invite_demo': s('on', { friendly_name: etiquette('Mode invité') }),
    'sensor.box_internet_puissance': s(11, { friendly_name: etiquette('Box internet'), unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.box_internet_jour': s(0, { friendly_name: etiquette('Box internet du jour'), unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    /* Le TARIF (06/10) : deux prix, et le capteur binaire qui dit lequel court.
     * Home Assistant ne publie jamais les CRENEAUX d'un contrat — la barre des
     * vingt-quatre heures se reconstitue depuis l'historique de ce binaire
     * (tarif.js), ce que la demo doit donc savoir rendre. */
    // Il suit l'heure (usage étape 11) : figé à « off », il contredisait ses propres créneaux de 2 h à 7 h et de 13 h à 16 h.
    'binary_sensor.heures_creuses': s(enCreuse(new Date().getHours() + new Date().getMinutes() / 60) ? 'on' : 'off', { friendly_name: etiquette('Heures creuses actives') }),
    'sensor.prix_hc': s(PRIX_DEMO.hc, { friendly_name: etiquette('Prix heures creuses'), unit_of_measurement: '€/kWh', device_class: 'monetary' }),
    'sensor.prix_hp': s(PRIX_DEMO.hp, { friendly_name: etiquette('Prix heures pleines'), unit_of_measurement: '€/kWh', device_class: 'monetary' }),
    'sensor.abonnement_mois': s(16.73, { friendly_name: etiquette('Abonnement'), unit_of_measurement: '€/mois', device_class: 'monetary' }),
    // Les bilans du mois et de l'annee : les tuiles a cote du tarif.
    'sensor.cout_du_mois': s(0, { friendly_name: etiquette('Coût du mois'), unit_of_measurement: '€', device_class: 'monetary' }),
    'sensor.eco_du_mois': s(0, { friendly_name: etiquette('Économie du mois'), unit_of_measurement: '€', device_class: 'monetary' }),
    'sensor.conso_mois': s(0, { friendly_name: etiquette('Consommation du mois'), unit_of_measurement: 'kWh', device_class: 'energy' }),
    'sensor.production_mois': s(0, { friendly_name: etiquette('Production du mois'), unit_of_measurement: 'kWh', device_class: 'energy' }),
    'sensor.conso_annee': s(0, { friendly_name: etiquette('Consommation de l’année'), unit_of_measurement: 'kWh', device_class: 'energy' }),
    'sensor.production_annee': s(0, { friendly_name: etiquette('Production de l’année'), unit_of_measurement: 'kWh', device_class: 'energy' }),
    // De quoi remplir les cartes de la vue Meteo : indice d'air et vigilance.
    'sensor.qualite_air_exterieur': s(62, { friendly_name: "Qualité de l'air", device_class: 'aqi' }),
    /* Atmo France (chantier G4, A1 et A6 ; ADR 0303), comme l'intégration HACS se déclare : l'indice ATMO du jour SANS classe,
     * celui du lendemain (son option J+1), l'indice des pollens et deux niveaux de pollen — des `aqi` de 1 à 6, qui ne sont pas
     * l'air. La fiche météo dit « Moyen », « Demain : Dégradé », et les pollens. L'indice de la station du jardin, lui, ne dit pas
     * son échelle : il ne fait pas de tuile. */
    'sensor.qualite_globale_paris': s(2, { friendly_name: 'Qualité globale-Paris', 'Libellé': 'Moyen', 'Type de zone': 'commune', 'Nom de la zone': 'Paris' }),
    'sensor.qualite_globale_paris_j_1': s(3, { friendly_name: 'Qualité globale-Paris-J+1', 'Libellé': 'Dégradé', 'Type de zone': 'commune', 'Nom de la zone': 'Paris' }),
    'sensor.qualite_globale_pollen_paris': s(3, { friendly_name: 'Qualité globale Pollen-Paris', 'Libellé': 'Modéré' }),
    'sensor.niveau_gramine_paris': s(3, { friendly_name: 'Niveau Graminé-Paris', device_class: 'aqi', 'Libellé': 'Modéré' }),
    'sensor.niveau_ambroisie_paris': s(2, { friendly_name: 'Niveau Ambroisie-Paris', device_class: 'aqi', 'Libellé': 'Faible' }),
    'sensor.vigilance_meteo': s('Jaune', { friendly_name: 'Vigilance météo', vent_violent: 'Jaune', orages: 'Jaune' }),
    /* La carte des personnes et des traceurs (lot 16 du 31/10, ADR 0321) : des positions INVENTÉES autour du point de la démo
     * (`config`, Paris). Camille est à la maison, Alex au « Travail », une zone fictive ; Léa n'en donne pas : elle n'est pas
     * posée sur la carte, la liste le dit. Les deux zones, la maison d'abord, comme Home Assistant les publie. */
    'zone.home': s('2', { friendly_name: lieu('Maison'), latitude: 48.8566, longitude: 2.3522, radius: 100, passive: false, icon: 'mdi:home' }),
    'zone.travail': s('1', { friendly_name: lieu('Travail'), latitude: 48.8790, longitude: 2.3290, radius: 150, passive: false, icon: 'mdi:briefcase' }),
    'person.camille': s('home', { friendly_name: 'Camille', latitude: 48.8567, longitude: 2.3519, gps_accuracy: 12, source: 'device_tracker.telephone_de_camille' }),
    // Alex est dans une ZONE de Home Assistant (G1-D8) : sa carte dit « Travail », plus « Absent ».
    'person.alex': s(lieu('Travail'), { friendly_name: 'Alex', latitude: 48.8792, longitude: 2.3287, gps_accuracy: 20, device_trackers: ['device_tracker.telephone_d_alex'], user_id: ID_COMPTE_DEMO }),
    /* Le chauffe-eau (G1-D7) : son mode traduit, la température relevée et la consigne — « Pompe à chaleur · 52,5° → 55° » —,
     * jamais « heat_pump » ; il ne compte pas « actif » : rien ne dit qu'il chauffe. */
    'water_heater.ballon': s('heat_pump', { friendly_name: 'Chauffe-eau', current_temperature: 52.5, temperature: 55, min_temp: 40, max_temp: 65,
      operation_mode: 'heat_pump', operation_list: ['eco', 'heat_pump', 'performance', 'off'], supported_features: 3 }),
    'person.lea': s('home', { friendly_name: 'Léa' }),
    /* Un appareil de streaming, pour que la grille d'applications ait de
     * quoi se montrer. Les valeurs sont celles d'une vraie Apple TV :
     * 450487 = les bits de lecture, plus SELECT_SOURCE et BROWSE_MEDIA. */
    // Sa telecommande : une entite a part, sur le MEME appareil. C'est par
    // la que passent les touches, et c'est l'unique chemin d'un Android TV.
    'remote.tv_salon': s('on', { friendly_name: 'TV du salon', supported_features: 0 }),
    // `device_class: tv` : le glyphe de l'écran sur sa carte (passe bis Médias, 17/10).
    'media_player.tv_salon': s('playing', { friendly_name: 'TV du salon', supported_features: 450487, device_class: 'tv',
      source_list: ['Netflix', 'Disney+', 'YouTube', 'Prime Video', 'Free TV', 'Plex', 'Musique', 'Photos', 'Arcade', 'App Store', 'Crunchyroll'],
      app_name: 'Netflix', app_id: 'com.netflix.Netflix',
      media_title: 'Stranger Things', media_artist: 'S4 - E1', media_duration: 4672, media_position: 1591,
      media_position_updated_at: new Date().toISOString(), volume_level: .4 }),
    // Une durée et une position : la progression de sa carte existe (passe bis Médias, 17/10).
    'media_player.salon': s('playing', { friendly_name: 'Enceinte salon', media_title: 'Clair de Lune', media_artist: 'Debussy', volume_level: .35, supported_features: 20925,
      media_duration: 318, media_position: 74, media_position_updated_at: new Date().toISOString(), entity_picture: 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2096%2096%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%221%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%234c1d95%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%230ea5e9%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20width%3D%2296%22%20height%3D%2296%22%20fill%3D%22url(%23g)%22%2F%3E%3Ccircle%20cx%3D%2248%22%20cy%3D%2248%22%20r%3D%2226%22%20fill%3D%22%23111827%22%2F%3E%3Ccircle%20cx%3D%2248%22%20cy%3D%2248%22%20r%3D%225%22%20fill%3D%22%23f4f4f5%22%2F%3E%3C%2Fsvg%3E' }),
    // Un vrai robot annonce ce qu'il sait faire : sans supported_features ni
    // liste de vitesses, la fiche n'avait ni boutons ni selecteur a montrer.
    // 8828 + 16384 : le bit CLEAN_AREA (tranche robots 2, R1) — il sait viser des pièces, et Home Assistant lui offre l'association.
    'vacuum.aspirateur': s('docked', { friendly_name: 'Aspirateur', battery_level: 92,
      supported_features: 25212, fan_speed: 'max_plus',
      fan_speed_list: ['quiet', 'normal', 'max', 'max_plus'],
      // Les pieces que le robot annonce, avec leurs segments (vue du robot, ADR 0042).
      // En minuscules comme un robot les annonce, dans la langue de la démo :
      // la fiche les met en forme (`vacNom`), et « salon » restait « Salon »
      // dans une démo anglaise (relecture du 03/10).
      rooms: Object.fromEntries([['Salon', 1], ['Cuisine', 2], ['Bureau', 3], ['Chambre', 4], ['Entrée', 5]]
        .map(([nom, segment]) => [lieu(nom).toLowerCase(), segment])) }),
    // Ses soeurs : pieces d'usure en %, surface de la session, compteurs, reglages.
    'sensor.aspirateur_filtre': s(32, { friendly_name: 'Aspirateur Filtre', unit_of_measurement: '%' }),
    'sensor.aspirateur_brosse_principale': s(58, { friendly_name: 'Aspirateur Brosse principale', unit_of_measurement: '%' }),
    'sensor.aspirateur_brosse_laterale': s(81, { friendly_name: 'Aspirateur Brosse latérale', unit_of_measurement: '%' }),
    'sensor.aspirateur_serpilliere': s(47, { friendly_name: 'Aspirateur Serpillière', unit_of_measurement: '%' }),
    'sensor.aspirateur_surface_nettoyee': s(42, { friendly_name: 'Aspirateur Surface nettoyée', device_class: 'area', unit_of_measurement: 'm²' }),
    'sensor.aspirateur_surface_totale': s(1843, { friendly_name: 'Aspirateur Surface totale nettoyée', device_class: 'area', unit_of_measurement: 'm²' }),
    'sensor.aspirateur_duree_totale': s(164, { friendly_name: 'Aspirateur Durée totale de nettoyage', device_class: 'duration', unit_of_measurement: 'h' }),
    'sensor.aspirateur_nombre_total': s(212, { friendly_name: 'Aspirateur Nombre total de nettoyages' }),
    'button.aspirateur_reinitialiser_filtre': s('unknown', { friendly_name: 'Aspirateur Réinitialiser le filtre' }),
    'select.aspirateur_mode_de_travail': s('vacuum', { friendly_name: 'Aspirateur Mode de travail', options: ['vacuum', 'mop', 'vacuum_and_mop'] }),
    'select.aspirateur_debit_d_eau': s('medium', { friendly_name: "Aspirateur Débit d'eau", options: ['low', 'medium', 'high'] }),
    // Sa carte active (tranche robots 2, R11) : une seule carte ; `?demo&robots=etages` en donne deux.
    'select.aspirateur_carte_active': s(etiquette('Maison'), { friendly_name: 'Aspirateur Carte active', options: [etiquette('Maison')] }),
    'switch.aspirateur_detection_tapis': s('on', { friendly_name: 'Aspirateur Détection tapis' }),
    'switch.aspirateur_mode_avance': s('off', { friendly_name: 'Aspirateur Mode avancé' }),
    // La tondeuse en pleine tonte : une fiche au repos ne montrerait ni la
    // couleur active du cadran ni le bouton pause.
    'lawn_mower.tondeuse': s('mowing', { friendly_name: 'Tondeuse', battery_level: 64,
      supported_features: 7 }),
    // Ses soeurs : les zones sont des interrupteurs, les lames se comptent en heures.
    'binary_sensor.tondeuse_en_charge': s('off', { friendly_name: 'Tondeuse En charge', device_class: 'battery_charging' }),
    'sensor.tondeuse_heures_de_repos': s('09:00pm - 10:00am', { friendly_name: 'Tondeuse Heures de repos' }),
    'switch.tondeuse_zone_pelouse_avant': s('off', { friendly_name: 'Tondeuse Zone Pelouse avant' }),
    'switch.tondeuse_zone_pelouse_arriere': s('on', { friendly_name: 'Tondeuse Zone Pelouse arrière' }),
    'switch.tondeuse_zone_cote_garage': s('off', { friendly_name: 'Tondeuse Zone Côté garage' }),
    // 52 h sur 60 : les lames à 13 %, sous 15 % — le rouge, que la maquette ne montre pas (chantier IoT, § 10).
    'sensor.tondeuse_usage_des_lames': s(52, { friendly_name: "Tondeuse Durée d'utilisation des lames", device_class: 'duration', unit_of_measurement: 'h' }),
    'sensor.tondeuse_seuil_des_lames': s(60, { friendly_name: "Tondeuse Seuil d'usure des lames", device_class: 'duration', unit_of_measurement: 'h' }),
    'sensor.tondeuse_surface': s(210, { friendly_name: 'Tondeuse Surface', unit_of_measurement: 'm²' }),
    // L'avance de la tonte (lot 9 du 31/10, ADR 0313), à leur clé : « Tond · 45 % · 20 min restantes ».
    'sensor.tondeuse_progression': s(45, { friendly_name: 'Tondeuse Progression', unit_of_measurement: '%' }),
    'sensor.tondeuse_temps_restant': s(20, { friendly_name: 'Tondeuse Temps restant', device_class: 'duration', unit_of_measurement: 'min' }),
    'sensor.tondeuse_cycles_de_batterie': s(86, { friendly_name: 'Tondeuse Cycles de batterie', unit_of_measurement: 'cycles' }),
    'sensor.tondeuse_temps_de_travail_total': s(212, { friendly_name: 'Tondeuse Temps de travail total', device_class: 'duration', unit_of_measurement: 'h' }),
    'sensor.tondeuse_kilometrage_total': s(148, { friendly_name: 'Tondeuse Kilométrage total', device_class: 'distance', unit_of_measurement: 'km' }),
    'sensor.tondeuse_signal_wi_fi': s(-58, { friendly_name: 'Tondeuse Signal Wi-Fi', device_class: 'signal_strength', unit_of_measurement: 'dBm' }),
    'number.tondeuse_hauteur_des_lames': s(40, { friendly_name: 'Tondeuse Hauteur des lames', min: 20, max: 70, step: 5, unit_of_measurement: 'mm' }),
    'switch.tondeuse_detection_de_pluie': s('on', { friendly_name: 'Tondeuse Détection de pluie' }),
    'select.tondeuse_securite_faune': s('high', { friendly_name: 'Tondeuse Sécurité faune', options: ['off', 'low', 'high'] }),
    'switch.tondeuse_voix': s('on', { friendly_name: 'Tondeuse Voix' }),
    'update.tondeuse_micrologiciel': s('off', { friendly_name: 'Tondeuse Micrologiciel', installed_version: '1.14.0', latest_version: '1.14.0' }),
    /* Borne de recharge et batterie : sans elles, la maison du schema n'avait
     * ni pastille voiture ni pastille batterie, et il manquait la moitie de ce
     * que la vue Energie sait montrer (02/10). */
    'sensor.borne_recharge': s(0, { friendly_name: 'Borne de recharge', device_class: 'power', unit_of_measurement: 'W' }),
    /* La batterie AU SENS DE HOME ASSISTANT (chantier G3, E1) : son `stat_rate` est positif en DÉCHARGE — elle rend 310 W à la
     * maison. Le tableau Énergie de la démo la déclare (`energy/get_prefs`, `prefsEnergieDemo`) ; Loggia l'inverse à la lecture. */
    'sensor.batterie_maison': s(310, { friendly_name: 'Batterie maison', device_class: 'power', unit_of_measurement: 'W' }),
    // Ce qu'elle a rendu et stocké depuis minuit : le tableau Énergie de la démo les nomme, et ils n'existaient pas (24/12, U20).
    'sensor.batterie_rendu': s(0, { friendly_name: 'Batterie rendu du jour', device_class: 'energy', unit_of_measurement: 'kWh', last_reset: MINUIT }),
    'sensor.batterie_stocke': s(0, { friendly_name: 'Batterie stocké du jour', device_class: 'energy', unit_of_measurement: 'kWh', last_reset: MINUIT }),
    'sensor.batterie_niveau': s(78, { friendly_name: 'Batterie niveau', device_class: 'battery', unit_of_measurement: '%' }),
    /* DEUX ONDULEURS (chantier G3, D3) : le tableau Énergie les déclare tous deux — 1 100 + 740 W, et chacun
     * ses kWh du jour. La vue Énergie les additionne : 1 840 W, ce que disait le capteur unique d'avant. */
    'sensor.solaire_est_puissance': s(1100, { friendly_name: 'Onduleur est', unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.solaire_ouest_puissance': s(740, { friendly_name: 'Onduleur ouest', unit_of_measurement: 'W', device_class: 'power' }),
    'sensor.solaire_est_jour': s(0, { friendly_name: 'Onduleur est du jour', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    'sensor.solaire_ouest_jour': s(0, { friendly_name: 'Onduleur ouest du jour', unit_of_measurement: 'kWh', device_class: 'energy', last_reset: MINUIT }),
    /* LA BORNE, trouvée SANS réglage (chantier G3, E3) : sa puissance (`sensor.borne_recharge`), un courant réglable, la prise
     * branchée, un état `enum` — et une ligne des appareils mesurés du tableau Énergie. La voiture est branchée depuis 18 h 05,
     * la charge en attente des heures creuses. */
    'sensor.borne_energie': s(1520.4, { friendly_name: 'Borne de recharge énergie', device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'kWh' }),
    /* Lot D (ADR 0406) : un sous-compteur du tableau Énergie, le bureau, sous lequel le tableau range le PC (C15, « Reste de ») ;
     * la puissance souscrite que publie le compteur, sans `state_class` — un réglage, pas une mesure (C17) ; la puissance de
     * l'ampoule de la chambre, sur son appareil (C19). */
    'sensor.tableau_bureau_energie': s(842.6, { friendly_name: 'Tableau du bureau', device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'kWh' }),
    'sensor.compteur_puissance_souscrite': s(9, { friendly_name: 'Compteur puissance souscrite', unit_of_measurement: 'kVA' }),
    'sensor.ampoule_chambre_puissance': s(8.4, { friendly_name: 'Ampoule Chambre puissance', device_class: 'power', state_class: 'measurement', unit_of_measurement: 'W' }),
    'number.borne_courant_max': s(16, { friendly_name: 'Borne de recharge courant maximum', device_class: 'current', unit_of_measurement: 'A', min: 6, max: 32, step: 1, mode: 'slider' }),
    // Branchée il y a deux heures et vingt minutes : la popup compte les kWh depuis (son index, `historiqueDemo`).
    'binary_sensor.borne_branchee': { ...s('on', { friendly_name: 'Borne de recharge branchée', device_class: 'plug' }), last_changed: ilYaMin(140), last_updated: ilYaMin(140) },
    'sensor.borne_statut': s('connected', { friendly_name: 'Borne de recharge état', device_class: 'enum', options: ['disconnected', 'connected', 'charging', 'error'] }),
    'switch.borne_charge': s('on', { friendly_name: 'Borne de recharge charge' }),
    /* LE PORTILLON (chantier du 20/11, A4 ; ADR 0386) : une serrure À CODE qui sait tirer son pêne (`supported_features`
     * 1). Déverrouillée : « Je pars » ne la verrouillerait pas sans son code — « Avant de partir » la dit, avec le pavé de l'alarme.
     * Elle accroche une fois sur deux en se verrouillant (`callService`) : « Serrure bloquée » se montre ainsi. */
    'lock.portillon': s('unlocked', { friendly_name: 'Portillon', code_format: '^\\d{4}$', supported_features: 1 }),
    /* LA VOITURE (A11, ADR 0386), aux clés de traduction de Tesla Fleet : branchée sur la borne, elle attend les heures creuses ;
     * verrouillée, portières fermées, aucun pneu en alerte — l'arrière gauche un peu bas, sans que rien ne le dise. */
    // `?demo&voiture=basse` (lot C, M8 ; ADR 0405) : 14 %, débranchée — le soir, « Voiture à 14 %, pas branchée » dans le rail.
    'sensor.voiture_batterie': s(VARIANTE_VOITURE === 'basse' ? 14 : 64, { friendly_name: 'Voiture batterie', device_class: 'battery', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.voiture_autonomie': s(287, { friendly_name: 'Voiture autonomie', device_class: 'distance', unit_of_measurement: 'km', state_class: 'measurement' }),
    'sensor.voiture_compteur': s(24512, { friendly_name: 'Voiture compteur kilométrique', device_class: 'distance', unit_of_measurement: 'km', state_class: 'total_increasing' }),
    'sensor.voiture_etat_de_charge': s(VARIANTE_VOITURE === 'basse' ? 'disconnected' : 'stopped', { friendly_name: 'Voiture état de charge', device_class: 'enum', options: ['starting', 'charging', 'stopped', 'complete', 'disconnected', 'no_power'] }),
    'binary_sensor.voiture_cable': s(VARIANTE_VOITURE === 'basse' ? 'off' : 'on', { friendly_name: 'Voiture câble de charge', device_class: 'connectivity' }),
    /* LOT C (ADR 0405). La cuve de fioul (M4) : un volume stocké (sa classe le dit) et son pourcentage — la consommation se lit dans son
     * historique, qui porte une recharge. L'imprimante (M13), aux clés de l'intégration Brother : le jaune presque vide, le magenta
     * bas. La tablette murale (C20), une application compagnon qu'aucune personne ne porte : 14 %, elle se décharge. */
    'sensor.cuve_fioul_volume': s(1110, { friendly_name: 'Cuve de fioul volume', device_class: 'volume_storage', unit_of_measurement: 'L', state_class: 'measurement' }),
    'sensor.cuve_fioul_niveau': s(37, { friendly_name: 'Cuve de fioul niveau', unit_of_measurement: '%', state_class: 'measurement' }),
    // Lot C2 (ADR 0414) : une distance en mm, sans volume ni classe de cuve — Loggia n'y voit PAS de cuve avant que l'administrateur le dise.
    'sensor.cuve_pluie_hauteur': s(540, { friendly_name: 'Cuve d’eau de pluie hauteur', device_class: 'distance', unit_of_measurement: 'mm', state_class: 'measurement' }),
    'sensor.imprimante_etat': s(etiquette('prête'), { friendly_name: 'Imprimante état' }),
    'sensor.imprimante_toner_noir': s(62, { friendly_name: 'Imprimante toner noir', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.imprimante_toner_cyan': s(35, { friendly_name: 'Imprimante toner cyan', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.imprimante_toner_magenta': s(12, { friendly_name: 'Imprimante toner magenta', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.imprimante_toner_jaune': s(4, { friendly_name: 'Imprimante toner jaune', unit_of_measurement: '%', state_class: 'measurement' }),
    /* LOT G (ADR 0409 ; M1). Un lave-linge qui tourne (aux mots de Home Connect : `run`) depuis 30 minutes, il en reste 72 ; un sèche-linge
     * fini il y a 25 minutes (aux mots de Miele : `program_ended`), sa porte pas rouverte depuis — le rappel de la popup. */
    'sensor.lave_linge_etat': { ...s('run', { friendly_name: 'Lave-linge état', device_class: 'enum', options: ['inactive', 'ready', 'delayedstart', 'run', 'pause', 'actionrequired', 'finished', 'error', 'aborting'] }), last_changed: ilYaMin(30) },
    'binary_sensor.lave_linge_porte': { ...s('off', { friendly_name: 'Lave-linge porte', device_class: 'door' }), last_changed: ilYaMin(35) },
    'sensor.lave_linge_fin': s(new Date(Date.now() + 72 * 60000).toISOString(), { friendly_name: 'Lave-linge fin du programme', device_class: 'timestamp' }),
    'sensor.lave_linge_programme': s('cotton', { friendly_name: 'Lave-linge programme', device_class: 'enum', options: ['cotton', 'eco_40_60', 'quick_20'] }),
    'sensor.lave_linge_avancement': s(38, { friendly_name: 'Lave-linge avancement', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.lave_linge_puissance': s(410, { friendly_name: 'Lave-linge puissance', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }),
    'sensor.seche_linge_etat': { ...s('program_ended', { friendly_name: 'Sèche-linge état', device_class: 'enum', options: ['off', 'on', 'programmed', 'waiting_to_start', 'in_use', 'pause', 'program_ended', 'failure', 'program_interrupted', 'idle'] }), last_changed: ilYaMin(25) },
    'binary_sensor.seche_linge_porte': { ...s('off', { friendly_name: 'Sèche-linge porte', device_class: 'door' }), last_changed: ilYaMin(95) },
    'binary_sensor.seche_linge_reservoir_plein': s('off', { friendly_name: 'Sèche-linge réservoir plein' }),
    'sensor.imprimante_tambour': s(71, { friendly_name: 'Imprimante tambour', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.tablette_murale_batterie': s(14, { friendly_name: 'Tablette murale batterie', device_class: 'battery', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.tablette_murale_etat_de_la_batterie': s('discharging', { friendly_name: 'Tablette murale état de la batterie' }),
    'lock.voiture': s('locked', { friendly_name: 'Voiture verrou' }),
    'lock.voiture_trappe': s('locked', { friendly_name: 'Voiture trappe de charge' }),
    'binary_sensor.voiture_portiere_conducteur': s('off', { friendly_name: 'Voiture portière conducteur', device_class: 'door' }),
    'binary_sensor.voiture_portiere_passager': s('off', { friendly_name: 'Voiture portière passager', device_class: 'door' }),
    'binary_sensor.voiture_alerte_pneu_avant_gauche': s('off', { friendly_name: 'Voiture alerte pneu avant gauche', device_class: 'problem' }),
    'sensor.voiture_pression_avant_gauche': s(2.9, { friendly_name: 'Voiture pression avant gauche', device_class: 'pressure', unit_of_measurement: 'bar', state_class: 'measurement' }),
    'sensor.voiture_pression_avant_droite': s(2.9, { friendly_name: 'Voiture pression avant droite', device_class: 'pressure', unit_of_measurement: 'bar', state_class: 'measurement' }),
    'sensor.voiture_pression_arriere_gauche': s(2.6, { friendly_name: 'Voiture pression arrière gauche', device_class: 'pressure', unit_of_measurement: 'bar', state_class: 'measurement' }),
    'sensor.voiture_pression_arriere_droite': s(2.9, { friendly_name: 'Voiture pression arrière droite', device_class: 'pressure', unit_of_measurement: 'bar', state_class: 'measurement' }),
    'device_tracker.voiture': s('home', { friendly_name: 'Voiture position', source_type: 'gps', latitude: 48.8562, longitude: 2.3526, gps_accuracy: 12 }),
    /* Ce que sa fiche montre de plus (ADR 0392), toujours aux clés de Tesla Fleet : la puissance (nulle tant qu'elle attend), l'heure
     * de fin (inconnue hors charge, comme chez Tesla), l'énergie prise, la limite à 80 %, le courant demandé, l'interrupteur de la
     * charge, la trappe ouverte (le câble est branché), le climat éteint, le dégivrage, le volant chauffant, les deux températures. */
    'sensor.voiture_puissance_de_charge': s(0, { friendly_name: 'Voiture puissance de charge', device_class: 'power', unit_of_measurement: 'kW', state_class: 'measurement' }),
    'sensor.voiture_fin_de_charge': s('unknown', { friendly_name: 'Voiture fin de charge', device_class: 'timestamp' }),
    'sensor.voiture_energie_ajoutee': s(0, { friendly_name: 'Voiture énergie ajoutée', device_class: 'energy', unit_of_measurement: 'kWh', state_class: 'total_increasing' }),
    'number.voiture_limite_de_charge': s(80, { friendly_name: 'Voiture limite de charge', unit_of_measurement: '%', min: 50, max: 100, step: 1, mode: 'slider' }),
    'number.voiture_courant_de_charge': s(16, { friendly_name: 'Voiture courant de charge', device_class: 'current', unit_of_measurement: 'A', min: 5, max: 32, step: 1, mode: 'slider' }),
    'switch.voiture_charge': s('off', { friendly_name: 'Voiture charge' }),
    'cover.voiture_trappe': s('open', { friendly_name: 'Voiture trappe', device_class: 'door', supported_features: 3 }),
    'climate.voiture_climatisation': s('off', { friendly_name: 'Voiture climatisation', hvac_modes: ['off', 'heat_cool'], current_temperature: 11.5, temperature: 20, min_temp: 15, max_temp: 28, target_temp_step: 0.5, supported_features: 385 }),
    'switch.voiture_degivrage': s('off', { friendly_name: 'Voiture dégivrage' }),
    'switch.voiture_volant_chauffant': s('off', { friendly_name: 'Voiture volant chauffant' }),
    'sensor.voiture_temperature_interieure': s(11.5, { friendly_name: 'Voiture température intérieure', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
    'sensor.voiture_temperature_exterieure': s(7.6, { friendly_name: 'Voiture température extérieure', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
    /* LA LITIÈRE ET LA FONTAINE (A12, ADR 0386), aux clés de traduction de PetKit : la litière dit son bac, son sable, son état et
     * ses passages du jour ; la fontaine, son eau, son filtre et sa pompe. Rien à signaler : le filtre a encore onze jours. */
    'binary_sensor.litiere_bac_plein': s('off', { friendly_name: 'Litière bac plein', device_class: 'problem' }),
    'binary_sensor.litiere_manque_de_litiere': s('off', { friendly_name: 'Litière manque de litière', device_class: 'problem' }),
    'sensor.litiere_niveau_de_litiere': s(64, { friendly_name: 'Litière niveau de litière', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.litiere_etat': s('idle', { friendly_name: 'Litière état' }),
    'sensor.litiere_passages': s(5, { friendly_name: 'Litière passages', state_class: 'total' }),
    'binary_sensor.fontaine_manque_d_eau': s('off', { friendly_name: 'Fontaine manque d’eau', device_class: 'problem' }),
    'sensor.fontaine_filtre': s(38, { friendly_name: 'Fontaine filtre', unit_of_measurement: '%', state_class: 'measurement' }),
    'sensor.fontaine_jours_de_filtre': s(11, { friendly_name: 'Fontaine jours de filtre', unit_of_measurement: 'd', state_class: 'measurement' }),
    'switch.fontaine_pompe': s('on', { friendly_name: 'Fontaine pompe' }),
    'button.fontaine_filtre_remplace': s('unknown', { friendly_name: 'Fontaine filtre remplacé' }),
    /* TEMPO (chantier G3, E4) : la couleur du jour et celle du lendemain, comme `rtetempo` les publie — un `enum` bleu, blanc,
     * rouge. Demain est ROUGE : « Demain : jour rouge » dans le rail de l'Accueil. */
    'sensor.rte_tempo_couleur_actuelle': s('Blanc', { friendly_name: 'Couleur Tempo du jour', device_class: 'enum', options: ['Bleu', 'Blanc', 'Rouge'] }),
    'sensor.rte_tempo_prochaine_couleur': s('Rouge', { friendly_name: 'Couleur Tempo de demain', device_class: 'enum', options: ['Bleu', 'Blanc', 'Rouge'] }),
    'binary_sensor.porte_entree': s('off', { friendly_name: "Porte d'entrée", device_class: 'door' }),
    // Trois portes de plus (02/10) : a une seule, la vue Securite annoncait
    // « 1/1 fermee » et sa rangee d'ouvrants tenait sur un quart de ligne.
    'binary_sensor.porte_garage': s('off', { friendly_name: 'Porte de garage', device_class: 'garage_door' }),
    'binary_sensor.porte_service': s('off', { friendly_name: 'Porte de service', device_class: 'door' }),
    // Ouverte devant le volet du salon (chantier Volets, § 9) : sa fermeture du soir l'attend.
    'binary_sensor.baie_vitree': s('on', { friendly_name: 'Baie vitrée', device_class: 'door' }),
    // Le thermomètre du dehors, celui de la protection solaire des volets.
    'sensor.temperature_exterieure': s(26.4, { friendly_name: 'Température extérieure', unit_of_measurement: '°C', device_class: 'temperature' }),
    'binary_sensor.mouvement_entree': s('off', { friendly_name: 'Mouvement entrée', device_class: 'motion' }),
    'sensor.pile_porte_entree': s(9, { friendly_name: 'Pile porte entrée', device_class: 'battery', unit_of_measurement: '%' }),
    'person.demo': s('home', { friendly_name: 'Démo' }),
    // Le téléphone de Sam se tait (G1-D8) : « Inconnu », pas « Absent » — un téléphone muet n'est pas une maison vide.
    'person.sam': s('unknown', { friendly_name: 'Sam' }),
    'binary_sensor.fenetre_chambre': s('on', { friendly_name: 'Fenêtre chambre', device_class: 'window' }),  // ouverte : la carte Chambre le dit
    'binary_sensor.fenetre_salon': s('off', { friendly_name: 'Fenêtre salon', device_class: 'window' }),
    'switch.radiateur_chambre': s('on', { friendly_name: 'Radiateur chambre' }),
    'switch.radiateur_salon': s('on', { friendly_name: 'Radiateur salon' }),
    /* Le planning de chauffe (chantier Chauffage, plan 2) : deux modules fil
     * pilote, chacun son `select` — les ordres tels que Zigbee2MQTT les publie
     * pour un module NodOn —, son interrupteur et son capteur de puissance, sur
     * le MÊME appareil (`indexDemo`). Celui de la chambre reprend l'interrupteur
     * qui précède : la règle des fenêtres de la démo le coche encore, c'est le
     * cas de la tâche 14. Le radiateur du salon reste sur une simple prise. Les
     * options partent d'un mode quelconque : le moteur de la démo les règle
     * avant le premier rendu (`demarrerChauffageDemo`). */
    'select.radiateur_chambre_fil_pilote': s('eco', { friendly_name: 'Radiateur chambre', options: OPTIONS_FIL_PILOTE.slice() }),
    'switch.radiateur_bureau': s('on', { friendly_name: 'Radiateur bureau' }),
    'select.radiateur_bureau_fil_pilote': s('eco', { friendly_name: 'Radiateur bureau', options: OPTIONS_FIL_PILOTE.slice() }),
    'binary_sensor.detecteur_fumee': s('off', { friendly_name: 'Détecteur de fumée cuisine', device_class: 'smoke' }),
    // Les autres familles que la section Alertes compte, et la vanne qu'elle
    // coupe sur une fuite : une maison equipee, pas une liste vide.
    'binary_sensor.detecteur_fumee_entree': s('off', { friendly_name: 'Détecteur de fumée entrée', device_class: 'smoke' }),
    'binary_sensor.detecteur_co_salon': s('off', { friendly_name: 'Détecteur de monoxyde salon', device_class: 'carbon_monoxide' }),
    'binary_sensor.fuite_evier': s('off', { friendly_name: 'Fuite sous l’évier', device_class: 'moisture' }),
    'valve.arrivee_eau': s('open', { friendly_name: 'Arrivée d’eau', device_class: 'water' }),
    // L'arrivée d'eau de sa maquette (chantier IoT, étape 3 ; § 10) : trois détecteurs, leurs piles (76, 91, 54 %).
    'sensor.fuite_evier_pile': s(76, { friendly_name: 'Pile évier', device_class: 'battery', unit_of_measurement: '%' }),
    'binary_sensor.fuite_lave_linge': s('off', { friendly_name: 'Fuite lave-linge', device_class: 'moisture' }),
    'sensor.fuite_lave_linge_pile': s(91, { friendly_name: 'Pile lave-linge', device_class: 'battery', unit_of_measurement: '%' }),
    'binary_sensor.fuite_chauffe_eau': s('off', { friendly_name: 'Fuite chauffe-eau', device_class: 'moisture' }),
    'sensor.fuite_chauffe_eau_pile': s(54, { friendly_name: 'Pile chauffe-eau', device_class: 'battery', unit_of_measurement: '%' }),
    // Le telephone de l'app compagnon : son traceur donne son nom au service notify.
    'device_tracker.telephone_de_camille': s('home', { friendly_name: 'Téléphone de Camille', source_type: 'gps' }),
    /* Le téléphone d'Alex (lot J, K3) : Alex est au « Travail », son téléphone à 18 % — la fiche de la personne le dit, sans en faire
     * un point « à regarder » ni vider la maison. Distance et direction : rien, aucune intégration de proximité dans la démo. */
    'device_tracker.telephone_d_alex': s(lieu('Travail'), { friendly_name: 'Téléphone d’Alex', source_type: 'gps' }),
    'sensor.telephone_d_alex_batterie': s(18, { friendly_name: 'Téléphone d’Alex batterie', device_class: 'battery', unit_of_measurement: '%', state_class: 'measurement' }),
    /* Un traceur d'objet (ADR 0318) : le vélo, garé à la maison, sa batterie sur le traceur, son dernier signal sur un capteur de son
     * appareil (clé `last_seen`) — comme l'intégration Invoxia les publie. Ce n'est pas une personne : la présence ne le lit pas. */
    'device_tracker.velo': { ...s('home', { friendly_name: 'Vélo', source_type: 'gps', battery_level: 64, latitude: 48.8563, longitude: 2.3527, gps_accuracy: 30 }), last_changed: ilYaMin(26 * 60) },
    'sensor.velo_dernier_signal': s(ilYaMin(35), { friendly_name: 'Vélo Dernier signal', device_class: 'timestamp' }),
    // La précision de sa position, une distance en mètres : elle le faisait passer pour une voiture (ADR 0422).
    'sensor.velo_precision_position': s(30, { friendly_name: 'Vélo Précision de la position', device_class: 'distance', unit_of_measurement: 'm' }),
    // Son état, un mot anglais de son service : la fiche le dit dans la langue de l'écran (ADR 0423).
    'sensor.velo_etat_du_traceur': s('online', { friendly_name: 'Vélo État du traceur' }),
    'climate.salon': s('heat', { friendly_name: 'Thermostat salon', current_temperature: 21.4, temperature: 22, hvac_action: 'heating', hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: .5, supported_features: 385 }),
    'climate.chambre': s('off', { friendly_name: 'Thermostat chambre', current_temperature: 19.6, temperature: 19, hvac_action: 'off', hvac_modes: ['off', 'heat'], min_temp: 7, max_temp: 30, target_temp_step: .5, supported_features: 385 }),
    /* Le poêle du salon (planning de chauffe) : un thermostat pour le serveur —
     * il reçoit une consigne, le bit 1 de `supported_features` (1 + 16 + 128 +
     * 256 : consigne, préréglages, arrêt, marche) —, dont le planning n'a
     * jamais été allumé. Ses préréglages sont ceux d'un poêle à granulés. */
    'climate.poele': s('heat', { friendly_name: 'Poêle', current_temperature: 21, temperature: 20, hvac_action: 'idle', hvac_modes: ['off', 'heat'], min_temp: 5, max_temp: 35, target_temp_step: .5,
      supported_features: 401, preset_modes: ['turbo', 'manual', 'comfort', 'auto', 'overnight'], preset_mode: 'manual' }),
    /* Le programme du poêle, le « Timer » d'un MCZ (D5, audit du 19/10) : un `switch` de SON appareil, allumé — il change
     * les réglages lui-même, et la fiche le dit (`programme_appareil`, 26/10). */
    'switch.poele_timer': s('on', { friendly_name: 'Poêle Timer', icon: 'mdi:timer-outline' }),
    /* Deux minuteurs (ADR 0401, C6) : l'un tourne, l'autre est en pause — les deux lignes de « En ce moment ». */
    'timer.pates': s('active', { friendly_name: 'Pâtes', duration: '0:40:00', finishes_at: new Date(Date.now() + 40 * 60000).toISOString(), editable: false }),
    'timer.gateau': s('paused', { friendly_name: 'Gâteau', duration: '0:20:00', remaining: '0:06:00', editable: false }),
    /* Ce que son appareil a de plus (17/11) : une puissance, un ventilateur, deux interrupteurs, deux capteurs — ce que la
     * fiche d'un thermostat montre sous sa jauge, pour tout appareil (`commandesDeLAppareil`). */
    'select.poele_puissance': s('3', { friendly_name: 'Poêle Puissance', options: ['1', '2', '3', '4', '5'] }),
    // Vitesse (1), préréglages (8), marche et arrêt (16, 32) : ce qu'il déclare savoir faire.
    'fan.poele_ventilateur': s('on', { friendly_name: 'Poêle Ventilateur ambiance', preset_modes: ['auto'], preset_mode: 'auto', percentage: 60, percentage_step: 20,
      supported_features: 57 }),
    'switch.poele_eco_stop': s('off', { friendly_name: 'Poêle Eco Stop' }),
    'switch.poele_silence': s('off', { friendly_name: 'Poêle Silence' }),
    'sensor.poele_fumees': s('62', { friendly_name: 'Poêle Température des fumées', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
    'sensor.poele_entretien': s('658', { friendly_name: 'Poêle Heures avant entretien', device_class: 'duration', unit_of_measurement: 'h' }),
    /* Un planning de scheduler-component (nielsfaber), allumé, qui commande AUSSI le radiateur du bureau, au planning
     * de Loggia : deux chefs, que sa fiche dit (`programme_concurrent`, 26/10). Ses attributs, tels que la plateforme
     * les publie : `entities` dit ce que ses créneaux commandent. */
    'switch.schedule_radiateur_bureau': s('on', { friendly_name: 'Planning radiateur bureau', icon: 'mdi:calendar-clock',
      entities: ['select.radiateur_bureau_fil_pilote'], weekdays: ['workday'], timeslots: ['06:30:00 - 08:30:00', '18:00:00 - 22:30:00'], tags: [] }),
    /* Une climatisation réversible dans le bureau (relecture de la tâche 10,
     * prise à la tâche 10 bis B) : la démo n'avait aucun appareil qui
     * refroidit, et l'Accueil de sa fiche — ses modes, ses préréglages,
     * « Refroidit », sa plage — ne s'y voyait pas. Un thermostat pour le
     * serveur (il reçoit une consigne : 1 + 2 + 16 + 128 + 256, consigne,
     * plage, préréglages, arrêt, marche), jamais configuré ; elle refroidit. */
    'climate.climatisation': s('cool', { friendly_name: 'Climatisation', current_temperature: 23.5, temperature: 22, hvac_action: 'cooling',
      hvac_modes: ['off', 'heat', 'cool', 'heat_cool', 'dry', 'fan_only'], min_temp: 16, max_temp: 30, target_temp_step: .5,
      supported_features: 403, preset_modes: ['eco', 'comfort', 'boost'], preset_mode: 'comfort' }),
    'cover.volet_salon': s('open', { friendly_name: 'Volet salon', current_position: 100, supported_features: 15, device_class: 'shutter' }),
    'cover.volet_cuisine': s('open', { friendly_name: 'Volet cuisine', current_position: 60, supported_features: 15, device_class: 'shutter' }),
    'cover.volet_chambre': s('closed', { friendly_name: 'Volet chambre', current_position: 0, supported_features: 15, device_class: 'shutter' }),
    'cover.volet_bureau': s('open', { friendly_name: 'Volet bureau', current_position: 30, supported_features: 15, device_class: 'shutter' }),
    /* Les cas que l'écran sait afficher et que la démo ne portait pas (audit du
     * 19/10) — des entités FICTIVES, des noms génériques :
     *  - un store banne, rentré (`awning`, avec position) ;
     *  - un rideau sans position (`supported_features` 3 : ouvrir, fermer) ;
     *  - un volet muet (`unavailable`) : la carte dit « Indisponible » ;
     *  - un volet « façon Netatmo » (`VOLETS_NETATMO_DEMO`) : jamais `opening`
     *    ni `closing`, l'état bascule d'abord, la position arrive après — et
     *    une fermeture finit `open` à 1 %, comme sa chambre ;
     *  - une porte de garage et un portail (`garage`, `gate`, features 3) : des
     *    ouvrants, pas des volets — aucun ordre groupé ne les touche. */
    'cover.store_banne': s('closed', { friendly_name: 'Store banne', current_position: 0, supported_features: 15, device_class: 'awning' }),
    'cover.rideau_chambre': s('closed', { friendly_name: 'Rideau chambre', supported_features: 3, device_class: 'curtain' }),
    'cover.volet_entree': s('unavailable', { friendly_name: 'Volet entrée', supported_features: 15, device_class: 'shutter', restored: true }),
    'cover.volet_sdb': s('open', { friendly_name: 'Volet salle de bain', current_position: 100, supported_features: 15, device_class: 'shutter' }),
    'cover.porte_garage': s('closed', { friendly_name: 'Porte de garage motorisée', supported_features: 3, device_class: 'garage' }),
    'cover.portail': s('closed', { friendly_name: 'Portail', supported_features: 3, device_class: 'gate' }),
    'scene.reveil': s('unknown', { friendly_name: 'Réveil' }),
    'scene.je_rentre': s('unknown', { friendly_name: 'Je rentre' }),
    'scene.cinema': s('unknown', { friendly_name: 'Cinéma' }),
    'scene.nuit': s('unknown', { friendly_name: 'Nuit' }),
    // Un script qui tourne (lot F, ADR 0408, C29) : le scénario « Arrosage du jardin » le lie, l'appui sur sa carte l'arrête.
    'script.arrosage_jardin': s('on', { friendly_name: 'Arrosage du jardin', current: 1, last_triggered: new Date(Date.now() - 12 * 60000).toISOString() }),
  };
  PIECES.forEach(([cle, nom, t, h, co2]) => {
    states['sensor.' + cle + '_temperature'] = s(t, { friendly_name: lieu(nom) + ' ' + etiquette('température'), unit_of_measurement: '°C', device_class: 'temperature' });
    /* La sonde de l'entrée s'est tue il y a un peu plus de 3 h (plan de la maison, 15/12) : le plan hachure son sol et dit
     * « il y a 3 h » — la démo porte le cas d'une mesure ancienne. */
    if (cle === 'entree') Object.assign(states['sensor.' + cle + '_temperature'], { last_updated: ilYaMin(185), last_changed: ilYaMin(185) });
    states['sensor.' + cle + '_humidite'] = s(h, { friendly_name: lieu(nom) + ' ' + etiquette('humidité'), unit_of_measurement: '%', device_class: 'humidity' });
    if (co2 != null) states['sensor.' + cle + '_co2'] = s(co2, { friendly_name: lieu(nom) + ' CO2', unit_of_measurement: 'ppm', device_class: 'carbon_dioxide' });
    /* Le salon a une lampe de COULEUR, les autres non : c'est ce qui permet
     * de voir que Loggia ne propose une teinte que la ou elle existe. Elle publie aussi des EFFETS (retouches du 19/10, R4 :
     * la démo porte chaque cas) — la liste d'une Hue sous Zigbee2MQTT, `effect` à « None », et la fonction annoncée dans
     * `supported_features` (44 = effet + flash + transition), sans quoi le moteur refuserait l'ordre. */
    states['light.' + cle] = s(cle === 'salon' || cle === 'cuisine' ? 'on' : 'off', cle === 'salon'
      ? { friendly_name: etiquette('Plafonnier') + ' ' + lieu(nom), brightness: 180, color_mode: 'rgb', rgb_color: [255, 176, 92], hs_color: [31, 64], color_temp_kelvin: 2900,
          min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6535, supported_color_modes: ['color_temp', 'rgb'],
          supported_features: 44, effect_list: ['None', 'candle', 'fireplace', 'colorloop'], effect: 'None' }
      : { friendly_name: etiquette('Plafonnier') + ' ' + lieu(nom), brightness: 180, supported_color_modes: ['brightness'] });
  });
  // Les lampes de sa maquette « Cartes lumières » (chantier Lumières, § 9) : le bureau, la chambre et la cuisine prennent les leurs.
  Object.assign(states, etatsDistributeur(), etatsPrisesDemo(), etatsLumieresDemo());
  // Les kWh et les euros, tous d'un même modèle (24/12, U20) — APRÈS les prises, dont il compte l'histoire du jour.
  etatsEnergieDemo(states);
  // Les mesures de sa maquette « Cartes capteurs » (chantier Capteurs, § 9).
  // Les capteurs binaires, les plantes et les piles de sa maquette « Cartes capteurs » (chantier Capteurs, étapes 2 et 3, § 12).
  // Les lecteurs de sa maquette « Cartes médias » (chantier Médias, § 8) : chaque état de la maquette, et la paire jumelle d'une Echo.
  return Object.assign(states, etatsMesuresDemo(states), etatsCapteursDemo(states), etatsMediasDemo(states));
}

/* La configuration de la maison, servie par le magasin mémoire : le dashboard
 * la lit comme s'il lisait le localStorage. */
/* La fiche Énergie de la démo (chantier G3) : le réseau, les compteurs, le tarif et les bilans. Le solaire, la batterie et la voiture
 * viennent du tableau Énergie (`prefsEnergieDemo`). Le prix dynamique (`?demo&tarif=dynamique`) n'a ni heures creuses ni deux prix :
 * une seule connexion, dont le prix vient d'une entité qui VARIE. */
export function ficheEnergieDemo() {
  const tarif = VARIANTE_TARIF === 'dynamique' ? {} : { consoJourHc: 'sensor.conso_jour_hc', consoJourHp: 'sensor.conso_jour_hp',
    hcActive: 'binary_sensor.heures_creuses', hcPrice: 'sensor.prix_hc', hpPrice: 'sensor.prix_hp' };
  return { consoNow: 'sensor.reseau', surplusNow: 'sensor.surplus', consoJour: 'sensor.conso_jour', injectionJour: 'sensor.injection_jour', revenuJour: 'sensor.revente_du_jour', coutJour: 'sensor.cout_du_jour',
    ...tarif, abonnement: 'sensor.abonnement_mois', coutMois: 'sensor.cout_du_mois', ecoMois: 'sensor.eco_du_mois',
    consoMois: 'sensor.conso_mois', prodMois: 'sensor.production_mois', consoAnnee: 'sensor.conso_annee', prodAnnee: 'sensor.production_annee' };
}

/* LE TABLEAU ÉNERGIE DE LA DÉMO (`energy/get_prefs`, chantier G3, ADR 0302) : ce que Home Assistant déclare et que Loggia lit sans
 * réglage — deux onduleurs (leur `stat_rate`, leur prévision rattachée), la batterie (positive en DÉCHARGE, son niveau, 10 kWh) et
 * la borne, confirmée par une ligne des appareils mesurés. Le prix dynamique ajoute sa connexion. */
export function prefsEnergieDemo() {
  const sources = [
    { type: 'solar', stat_energy_from: 'sensor.solaire_est_jour', stat_rate: 'sensor.solaire_est_puissance', config_entry_solar_forecast: ['demo_prevision'] },
    { type: 'solar', stat_energy_from: 'sensor.solaire_ouest_jour', stat_rate: 'sensor.solaire_ouest_puissance', config_entry_solar_forecast: ['demo_prevision'] },
    { type: 'battery', stat_energy_from: 'sensor.batterie_rendu', stat_energy_to: 'sensor.batterie_stocke', stat_rate: 'sensor.batterie_maison', stat_soc: 'sensor.batterie_niveau', capacity: 10 },
  ];
  if (VARIANTE_TARIF === 'dynamique') sources.push({ type: 'grid', stat_energy_from: 'sensor.conso_jour', entity_energy_price: 'sensor.prix_spot' });
  // Le bureau a son sous-compteur, et le PC (la prise qui mesure) se range sous lui (lot D, ADR 0406, C15).
  return { energy_sources: sources, device_consumption: [{ stat_consumption: 'sensor.borne_energie', name: etiquette('Borne de recharge') },
    { stat_consumption: 'sensor.tableau_bureau_energie', name: etiquette('Tableau du bureau') },
    { stat_consumption: 'sensor.prise_pc_bureau_atlas_energy', included_in_stat: 'sensor.tableau_bureau_energie' }] };
}

/* Les prix du contrat, la journée du soleil (12 heures dès 7 h, la part de chacune) et celle du prix spot : la prévision, le tarif et le
 * modèle de l'énergie (`heuresEnergieDemo`) lisent les mêmes. */
const PRIX_DEMO = { hc: 0.1605, hp: 0.2092, rachat: 0.1269 };
const CLOCHE_SOLAIRE_DEMO = [0.02, 0.05, 0.08, 0.11, 0.13, 0.14, 0.13, 0.11, 0.09, 0.07, 0.04, 0.03];
const PREVU_AUJOURDHUI_DEMO = 12.4;
const CLOCHE_SPOT_DEMO = [0.21, 0.2, 0.19, 0.19, 0.19, 0.2, 0.24, 0.29, 0.31, 0.27, 0.22, 0.17, 0.14, 0.09, 0.1, 0.15, 0.2, 0.27, 0.33, 0.35, 0.31, 0.26, 0.24, 0.22];

/* La production prévue (`energy/solar_forecast`) : une cloche, aujourd'hui 12,4 kWh, demain 9,8 kWh, en Wh par heure. */
export function previsionSolaireDemo(t = Date.now()) {
  const wh = {};
  const jour = (decalage, total) => {
    const d = new Date(t); d.setDate(d.getDate() + decalage);
    CLOCHE_SOLAIRE_DEMO.forEach((part, i) => { const h = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 7 + i); wh[h.toISOString()] = Math.round(total * 1000 * part); });
  };
  jour(0, PREVU_AUJOURDHUI_DEMO); jour(1, 9.8);
  return { demo_prevision: { wh_hours: wh } };
}

/* Le prix spot de `?demo&tarif=dynamique` : 48 heures, un creux de 13 h à 15 h, et la prévision en attribut (`prices`) —
 * la forme d'une liste d'objets « début + prix ». */
function prixSpotDemo(t = Date.now()) {
  const base = new Date(t); base.setHours(0, 0, 0, 0);
  const prices = [];
  for (let h = 0; h < 48; h++) prices.push({ time: new Date(base.getTime() + h * 3600000).toISOString(), price: Math.round((CLOCHE_SPOT_DEMO[h % 24] + (h >= 24 ? 0.02 : 0)) * 1000) / 1000 });
  const ici = prices[Math.min(47, Math.max(0, Math.floor((t - base.getTime()) / 3600000)))];
  return s(ici.price, { friendly_name: 'Prix spot', unit_of_measurement: '€/kWh', device_class: 'monetary', prices });
}

function configDemo() {
  return {
    /* La demo se donne un assistant, pour que le bouton du bas existe et que
     * la popup ait quelque chose a raconter. Le nom vaut ce qu'il dit : c'est
     * un reglage, chacun met le sien. */
    loggia_assistant: 'demo',
    /* Le rappel des ouvertures (ADR 0388) : la porte d'entrée et la baie vitrée préviennent après 10 min, et la nuit — la popup de
     * la baie, ouverte depuis 47 min, montre l'alerte de sa maquette. La démo n'envoie rien : il n'y a pas de composant. */
    loggia_ouvertures: { 'binary_sensor.porte_entree': { delai: 10, nuit: true }, 'binary_sensor.baie_vitree': { delai: 10, nuit: true } },
    /* Le mode enfant de sa maquette (chantier Mode enfant, § 10) : le profil « Lino » sur la chambre, l'Apple TV ajoutée. Le faux
     * serveur le relit à chaque réglage (`enfantPatch`) et le réécrit ici, comme `loggia/config/suivre` le ferait chez lui. */
    loggia_enfant: ENFANT_CFG,
    /* L'applique extérieure est une prise que la maison déclare lumière, comme chez lui (chantier Lumières, § 9). */
    loggia_switchlights: ['switch.applique_exterieur'],
    /* Une playlist de Spotify lui-même, ajoutée par son lien (ADR 0344) : son nom écrit à la main. */
    loggia_spotify: { ajoutees: [{ t: 'Top Hits Kids', i: 'spotify:playlist:37i9dQZF1DX2jdUWwSgTho' }] },
    /* Les quatre phrases de sa maquette, gardées pour l'Echo de la cuisine (chantier Médias, § 8 ; M19) : des boutons de « Dire à
     * Alexa », rangés comme le navigateur de l'utilisateur les range — par lecteur, la phrase entière pour identifiant (favlecture.js). */
    loggia_favlecture: { 'media_player.echo_cuisine': PHRASES_MEDIAS_DEMO.map(([phrase]) => ({ t: phrase, i: phrase, c: 'custom', v: null })) },
    /* La démo a toujours sa rangée de scénarios sur l'Accueil : elle le sait
     * d'avance, comme un navigateur qui y est déjà passé (lot 14 de l'audit
     * du 03/10, `rangeeVue` dans App.jsx). Son magasin mémoire repart vide à
     * chaque chargement : sans cette ligne, la rangée poussait les pièces de
     * 94 px à chaque visite. */
    'loggia-scnrangee': 1,
    // Les alertes de surete : un telephone choisi, les familles de danger
    // allumees. La demo n'envoie rien — il n'y a pas de composant.
    // Le délai de livraison de la cuve de fioul (lot C, M4) : 7 jours — la fiche dit « Commandez avant le … ».
    loggia_cuves: { cuve_fioul: 7 },
    loggia_alertes: { actif: true, service: 'mobile_app_telephone_de_camille', cooldown_min: 5,
      categories: { fumee: true, gaz: true, co: true, fuite: true, alarme: true, portes: true },
      calme: { actif: false, debut: '22:00', fin: '07:00' },
      // `?demo&eau=prise` (chantier IoT, étape 3) : la prise commandée sur l'arrivée, désignée dans « Quelle vanne ».
      actions: { actif: true, lumieres: true, volets: true, vanne: { actif: true, entite: VARIANTE_EAU === 'prise' ? PRISE_EAU_DEMO : '' } } },
    /* Le jardin est une pièce du DEHORS (chantier Capteurs, C17, 16/10), comme son « Extérieur » : une mesure n'est jugée que dans
     * une pièce de Loggia, et sa station perdait sinon ses jauges du dehors. Une pièce de la configuration seulement, pas de
     * `PIECES` : ni plafonnier, ni thermomètre de plus — la pièce lit ceux de la station. */
    loggia_rooms: [...PIECES.map(([cle, nom, , , co2]) => ({
      room: lieu(nom),
      haid: { temp: 'sensor.' + cle + '_temperature', humidity: 'sensor.' + cle + '_humidite', co2: co2 != null ? 'sensor.' + cle + '_co2' : null },
    })), { room: lieu('Jardin'), haid: { temp: 'sensor.jardin_temperature', humidity: 'sensor.jardin_humidite', co2: null } }],
    // `loggia_energyHaids` est la cle que lisent `enHaids()` ET la disponibilite
    // des vues : sans elle, la vue Energie restait masquee en demonstration.
    // `loggia_cameras` est la cle que lit l'agregat — `loggia_entities.cameras`
    // sert ailleurs. Sans `haid`, la tuile prend son rendu de repli : degrade,
    // halo et badge « Direct », au lieu d'attendre un flux qui n'existe pas ici.
    loggia_cameras: CAMERAS(),
    /* Les postes suivis : `enDevices` les lit ici en priorite. L'habillage
     * (icone, couleur, illustration) suit la palette de la vue. */
    loggia_energyDevices: [
      { name: etiquette('PC bureau'), power: 'sensor.pc_bureau_puissance', kwh: 'sensor.pc_bureau_jour', art: 'pc', icon: 'briefcase', c: 'var(--o-cyan)' },
      { name: etiquette('Serveur de fichiers'), power: 'sensor.nas_puissance', kwh: 'sensor.nas_jour', art: 'nas', icon: 'microchip', c: 'var(--o-purple)' },
      { name: etiquette('Lave-vaisselle'), power: 'sensor.lave_vaisselle_puissance', kwh: 'sensor.lave_vaisselle_jour', art: 'dishwasher', icon: 'utensils', c: 'var(--o-accent-soft)' },
      { name: etiquette('Radiateur chambre'), power: 'sensor.radiateur_chambre_puissance', kwh: 'sensor.radiateur_chambre_jour', art: 'radiator', icon: 'thermometer-half', c: 'var(--o-orange)' },
      { name: etiquette('Box internet'), power: 'sensor.box_internet_puissance', kwh: 'sensor.box_internet_jour', art: null, icon: 'bolt', c: 'var(--o-rose)' },
    ],
    /* Le solaire, sa production du jour, la batterie et la voiture n'y sont PLUS (chantier G3, ADR 0302) : le tableau Énergie de la
     * démo les déclare (`prefsEnergieDemo`) — deux onduleurs, une batterie au sens de Home Assistant, une borne trouvée sans
     * réglage. La fiche ne corrige que ce qu'elle nomme. `?demo&tarif=dynamique` : un prix spot, sans heures creuses. */
    loggia_energyHaids: ficheEnergieDemo(),
    loggia_entities: {
      weather: ['weather.maison', 'sun.sun'],
      alarm: 'alarm_control_panel.maison',
      cameras: CAMERAS(),
      people: [{ name: 'Camille', haid: 'person.camille' }, { name: 'Alex', haid: 'person.alex' },
        { name: 'Léa', haid: 'person.lea' }],
      energy: ficheEnergieDemo(),
      /* `?demo&robots=scripts` (tranche robots 2, Q1 A) : ses interrupteurs de pièces et son script, qui gardent la main sur les
       * pièces devant les zones de Home Assistant — la maison de la démo les gagne pour cette variante seulement.
       * `scripts-sans-pieces` et `scripts-avec-pieces` (passe bis du 20/10, sa décision « Mon script garde la main ») : SON cas —
       * ses interrupteurs, ses cinq scripts par rôle sans celui des pièces, puis avec lui, une fois désigné dans la roue. */
      ...(VARIANTE_ROBOTS === 'scripts' || VARIANTE_ROBOTS === 'scripts-sans-pieces' || VARIANTE_ROBOTS === 'scripts-avec-pieces' ? {
        vacuumRooms: [{ id: 'salon', name: lieu('Salon'), segments: [1], toggle: 'input_boolean.nettoyer_salon_demo' },
          { id: 'cuisine', name: lieu('Cuisine'), segments: [2], toggle: 'input_boolean.nettoyer_cuisine_demo' }],
        vacuumScripts: VARIANTE_ROBOTS === 'scripts' ? { pieces_selectionnees: 'script.nettoyer_pieces_demo' }
          : { nettoyer_tout: 'script.aspirateur_nettoyer_tout', pause: 'script.aspirateur_pause', reprendre: 'script.aspirateur_reprendre',
            retour_base: 'script.aspirateur_retour_base', localiser: 'script.aspirateur_localiser',
            ...(VARIANTE_ROBOTS === 'scripts-avec-pieces' ? { pieces_selectionnees: 'script.nettoyer_pieces_demo' } : {}) },
      } : {}),
    },
    // Deux profils : la demo doit exercer les DEUX branches, admin comprise.
    loggia_users: [{ name: 'Démo', role: 'Admin', c: 'var(--o-accent)' }, { name: etiquette('Invité'), role: 'Famille', c: 'var(--o-purple)' }],
    loggia_plants: [{ base: 'sensor.basilic', name: etiquette('Basilic'), room: lieu('Cuisine') },
      /* Le Dracaena a son espèce (ADR 0390, 0391) : la ligne qu'écrit « Choisir l'espèce » pour une plante découverte — ses plages, et
       * sur sa carte la photo et le dessin de son espèce. La démo n'appelle pas Open Plantbook : son dessin tient lieu de photo. Le
       * Schefflera reste sans espèce, pour essayer le choix. */
      { base: 'sensor.dracaena_marginata', decouverte: true, espece: { pid: 'dracaena marginata', nom: 'Dracaena marginata', image: './plantes/dracaena.svg',
        dessin: 'dracaena', plages: { hum: [15, 60], temp: [12, 32], lux: [1500, 30000], cond: [350, 1500] } } },
      // Les tomates du jardin (`?demo&meteo=orage`, lot E, ADR 0407, M10) : une plante du dehors, au sol sec, que la pluie dispense d'arroser.
      ...(VARIANTE_METEO === 'orage' ? [{ base: 'sensor.tomates', name: etiquette('Tomates'), room: lieu('Jardin') }] : []),
    ],
    // Le calendrier des vacances (`?demo&demain=vacances`, lot E, ADR 0407, C8) : choisi dans la feuille de l'agenda ; aucun par défaut.
    ...(VARIANTE_DEMAIN === 'vacances' ? { loggia_cal_vacances: 'calendar.vacances_scolaires' } : {}),
    // Le distributeur a sa cle (alias `feeder` → `loggia_feeder`) : `loggia_entities`
    // ne se lit qu'avec un serveur, que la demo n'a pas. Sa forme suit la variante.
    loggia_feeder: feederDemo(),
    /* La mosaique des pieces sur TABLETTE et TELEPHONE (02/10).
     *
     * « Dispose les cartes pieces comme ceci, je trouve plus joli » : des
     * tuiles de deux hauteurs qui s'emboitent, et non une grille reguliere.
     * `s` = standard (deux rangees), `c` = compacte (une seule).
     *
     * La cle est rangee par FORMAT : l'ordinateur garde sa grille a lui, et
     * personne ne range pour les autres ecrans — c'est la regle de
     * `disposition.js`. */
    loggia_accueil: {
      formats: {
        tablette: { tailles: {
          [lieu('Salon')]: 's', [lieu('Cuisine')]: 'c', [lieu('Chambre')]: 's',
          [lieu('Bureau')]: 's', [lieu('Entrée')]: 'c', [lieu('Salle de bain')]: 'c',
        } },
        mobile: { tailles: {
          [lieu('Salon')]: 's', [lieu('Cuisine')]: 'c', [lieu('Chambre')]: 's',
          [lieu('Bureau')]: 'c', [lieu('Entrée')]: 'c', [lieu('Salle de bain')]: 'c',
        } },
      },
    },
    /* La carte Alarme sur DEUX colonnes (02/10) : « la carte alarme en double,
     * s'il te plait ». Elle porte un etat, un message, et trois gestes a la
     * suite — a une seule colonne les boutons se serrent au point de ne plus
     * se lire. Loggia sait deja elargir une tuile : c'est son propre reglage
     * (`larges`), pas une exception ecrite pour la demonstration. */
    // L'agencement se range PAR VUE : `layoutOf` lit `cle[scope]`, pas la
    // racine. Sans ce niveau, le reglage etait ecrit et simplement ignore.
    loggia_seclayout: { securite: { larges: ['alarm_control_panel.maison'] } },
    // Trois cameras par ligne sur grand ecran : a quatre cameras, « auto » en
    // mettait deux et la rangee prenait la moitie de la page.
    loggia_camdispo: { pc: '3' },
    loggia_onboarded: 1,
    // La maison de démonstration s'ouvre comme une maison neuve : Nuit et Jour (ADR 0440).
    loggia_theme_maison: 'nuitjour',
  };
}

/* ── Les scénarios (ADR 0027) ─────────────────────────────────────────────────
 * Le faux serveur : les huit de Loggia, résolus contre la maison de
 * démonstration comme le vrai le ferait — on compte ce qui a quelque chose à
 * faire —, deux déjà liés à une scène (ce que la reprise des anciennes scènes
 * rapides donne), un scénario personnel. Le magasin est en mémoire : ce qu'on
 * enregistre tient le temps de l'onglet. */
const SCN_A = (famille, geste, portee = 'maison', reste = {}) => ({ famille, geste, portee, ...reste });
const SCN_INTEGRES = [
  // Trois fondus, comme au serveur (ADR 0304) : le Réveil monte en 3 min, Bonne nuit s'éteint en 10 s, Cinéma se règle en 3 s.
  { id: 'reveil', icone: 'sunrise', teinte: 'ambre', actions: [SCN_A('volets', 'ouvrir'), SCN_A('lumieres', 'allumer', 'maison', { valeur: 30, si: 'nuit', fondu: 180 }), SCN_A('chauffage', 'confort')] },
  { id: 'depart', icone: 'running', teinte: 'bain', actions: [SCN_A('lumieres', 'eteindre'), SCN_A('medias', 'eteindre'), SCN_A('chauffage', 'eco'), SCN_A('alarme', 'absent'), SCN_A('serrures', 'verrouiller')] },
  { id: 'retour', icone: 'home', teinte: 'accent', actions: [SCN_A('lumieres', 'allumer', 'vie', { valeur: 60, si: 'nuit' }), SCN_A('chauffage', 'confort')] },
  { id: 'nuit', icone: 'moon', teinte: 'chambre', actions: [SCN_A('lumieres', 'eteindre', 'maison', { fondu: 10 }), SCN_A('volets', 'fermer'), SCN_A('medias', 'eteindre'), SCN_A('alarme', 'nuit'), SCN_A('serrures', 'verrouiller')] },
  { id: 'cinema', icone: 'film', teinte: 'vert', actions: [SCN_A('medias', 'pause'), SCN_A('lumieres', 'allumer', 'piece', { valeur: 10, fondu: 3 }), SCN_A('volets', 'fermer', 'piece'), SCN_A('medias', 'allumer_tv', 'piece')] },
  { id: 'musique', icone: 'music', teinte: 'tendre', actions: [SCN_A('medias', 'lecture', 'piece'), SCN_A('lumieres', 'allumer', 'piece', { valeur: 50 })] },
  { id: 'invites', icone: 'users', teinte: 'ambre', actions: [SCN_A('lumieres', 'allumer', 'vie', { valeur: 100 }), SCN_A('chauffage', 'confort')] },
  { id: 'tout_eteindre', icone: 'power', teinte: 'gris', actions: [SCN_A('lumieres', 'eteindre'), SCN_A('medias', 'eteindre')] },
];
const SCN_PIECE = {
  'light.salon': 'Salon', 'cover.volet_salon': 'Salon', 'cover.store_banne': 'Salon', 'media_player.salon': 'Salon', 'media_player.tv_salon': 'Salon', 'media_player.enceinte_salon': 'Salon', 'media_player.echo_cuisine': 'Cuisine', 'climate.salon': 'Salon', 'climate.poele': 'Salon',
  'light.cuisine': 'Cuisine', 'cover.volet_cuisine': 'Cuisine',
  'light.chambre': 'Chambre', 'light.ampoule_chambre': 'Chambre', 'light.ruban_chambre': 'Chambre', 'cover.volet_chambre': 'Chambre', 'cover.rideau_chambre': 'Chambre', 'climate.chambre': 'Chambre',
  'light.bureau': 'Bureau', 'cover.volet_bureau': 'Bureau', 'light.entree': 'Entrée', 'lock.porte_entree': 'Entrée', 'light.sdb': 'Salle de bain',
  'cover.volet_entree': 'Entrée', 'cover.porte_garage': 'Entrée', 'cover.portail': 'Entrée', 'cover.volet_sdb': 'Salle de bain',
};
const SCN_INTIME = /chambre|bain/i;
/* Bati au PREMIER ACCES, jamais a l'import : il porte un nom de piece, et la
 * langue de la maison n'est connue qu'a `installerDemo`. Une table evaluee a
 * l'import figerait ses libelles dans la langue de demarrage — la meme
 * meprise que `HUE_CATS()` le 23/09. C'est aussi un MAGASIN : les scenarios
 * qu'on enregistre y restent le temps de l'onglet. */
let SCN_CFG_ = null;
const SCN_CFG = () => (SCN_CFG_ || (SCN_CFG_ = {
  integres: { reveil: { lien: 'scene.reveil' }, cinema: { lien: 'scene.cinema' } },
  persos: [{ id: 'perso_apero', nom: etiquette('Apéro'), icone: 'glass-cheers', teinte: 'tendre', accueil: true, masque: false, lien: null, piece: null,
    actions: [SCN_A('medias', 'lecture', 'piece', { piece: lieu('Salon') }), SCN_A('lumieres', 'allumer', 'piece', { piece: lieu('Salon'), valeur: 40 })] },
  { id: 'perso_arrosage', nom: etiquette('Arrosage du jardin'), icone: 'umbrella-beach', teinte: 'vert', accueil: true, masque: false, lien: 'script.arrosage_jardin', piece: null, actions: [] }],
  ordre: [],
}));
const SCN_DERNIERS = { nuit: Date.now() / 1000 - 9 * 3600, depart: Date.now() / 1000 - 86400 - 1800 };
function scnEffectifs() {
  const out = SCN_INTEGRES.map(b => {
    const o = SCN_CFG().integres[b.id] || {};
    return { id: b.id, integre: true, nom: o.nom || null, icone: o.icone || b.icone, teinte: o.teinte || b.teinte, masque: !!o.masque, accueil: o.accueil !== false,
      lien: o.lien || null, piece: o.piece || null, actions: (Array.isArray(o.actions) ? o.actions : b.actions).map(a => ({ ...a })), etats: o.etats || null, modifie: Object.keys(o).length > 0 };
  }).concat(SCN_CFG().persos.map(p => ({ ...p, integre: false, modifie: true, actions: (p.actions || []).map(a => ({ ...a })) })));
  if (SCN_CFG().ordre.length) { const rang = {}; SCN_CFG().ordre.forEach((id, i) => { rang[id] = i; }); out.sort((a, b) => (rang[a.id] == null ? 99 : rang[a.id]) - (rang[b.id] == null ? 99 : rang[b.id])); }
  return out;
}
/* Une veilleuse de la règle Nuit, ou un groupe (`attributes.entity_id`) qui en contient une, de proche en proche sans boucler. */
function scnEpargnee(id, states, vus = new Set()) {
  if (NUI_CFG().veilleuse.lampes.indexOf(id) >= 0) return true;
  if (vus.has(id)) return false;
  vus.add(id);
  const membres = states[id] && states[id].attributes ? states[id].attributes.entity_id : null;
  return Array.isArray(membres) && membres.some(m => typeof m === 'string' && scnEpargnee(m, states, vus));
}
function scnCibles(a, states, piece) {
  const dom = { lumieres: 'light.', volets: 'cover.', medias: 'media_player.', chauffage: 'climate.', alarme: 'alarm_control_panel.', serrures: 'lock.' }[a.famille];
  const nuit = !!(states['sun.sun'] && states['sun.sun'].state === 'below_horizon');
  if ((a.si === 'nuit' && !nuit) || (a.si === 'jour' && nuit) || !dom) return [];
  const ou = a.piece || piece;
  return Object.keys(states).filter(id => {
    if (id.indexOf(dom) !== 0) return false;
    const st = states[id].state, p = SCN_PIECE[id] ? lieu(SCN_PIECE[id]) : null;
    if (a.portee === 'piece' && (!ou || !p || p.toLowerCase() !== ou.toLowerCase())) return false;
    if (a.portee === 'vie' && (!p || SCN_INTIME.test(p))) return false;
    /* Les veilleuses sont épargnées PARTOUT (sa décision, retouches du 19/10, R6) : une EXTINCTION de la famille lumières épargne
     * la veilleuse de la règle Nuit — et un groupe qui en contient une —, que l'option « sauf les veilleuses » soit cochée ou
     * non, comme au serveur (scenarios.py) ; un allumage n'est pas concerné. */
    if (a.famille === 'lumieres' && a.geste === 'eteindre' && scnEpargnee(id, states)) return false;
    if (a.famille === 'lumieres') return a.geste === 'eteindre' ? st === 'on' : true;
    /* Des volets par leur CLASSE, comme le serveur (`est_volet`, scenarios.py) : le garage et le portail de la démo
     * gardent leur carte, mais « fermer les volets » ne les touche pas ; un volet muet ne reçoit rien. */
    if (a.famille === 'volets') return estVolet(states[id]) && !estMuetVolet(states[id]) && (a.geste === 'fermer' ? st !== 'closed' : st !== 'open');
    if (a.famille === 'medias') { const tv = ecranDemo(states, id); return a.geste === 'eteindre' ? st !== 'off' : a.geste === 'pause' ? st === 'playing' : a.geste === 'lecture' ? (!tv && st !== 'playing') : tv; }
    if (a.famille === 'serrures') return st !== 'locked';
    return true;
  }).sort();
}
/* Ce que les lampes savent faire d'un fondu et d'un blanc, par portée (`lampes` de `loggia/scenarios/etat`, ADR 0304) : la fiche
 * n'offre ces puces qu'où une lampe visée le sait — le bit TRANSITION (32), un blanc réglable ou une couleur. */
function scnCapacites(states) {
  const lampes = Object.keys(states).filter(id => id.indexOf('light.') === 0);
  const sait = (ids) => ({
    fondu: ids.some(id => ((Number((states[id].attributes || {}).supported_features) || 0) & 32) !== 0),
    blanc: ids.some(id => ((states[id].attributes || {}).supported_color_modes || []).some(m => ['color_temp', 'hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m))),
  });
  const pieceDe = (id) => (SCN_PIECE[id] ? lieu(SCN_PIECE[id]) : null);
  const pieces = [...new Set(Object.values(SCN_PIECE))].map(lieu);
  return { maison: sait(lampes), vie: sait(lampes.filter(id => pieceDe(id) && !SCN_INTIME.test(pieceDe(id)))),
    pieces: Object.fromEntries(pieces.map(p => [p, sait(lampes.filter(id => pieceDe(id) === p))])) };
}
const scnPieceDe = (s) => s.piece || ((s.id === 'cinema' || s.id === 'musique') ? lieu('Salon') : null);
function scenariosDemo(states) {
  const liens = Object.keys(states).filter(id => /^(scene|script)\./.test(id)).sort().map(id => ({ haid: id, nom: (states[id].attributes || {}).friendly_name || id }));
  const scenarios = scnEffectifs().map(s => {
    const piece = scnPieceDe(s);
    const resume = s.lien ? [] : s.actions.map(a => ({ famille: a.famille, geste: a.geste, portee: a.portee || 'maison', piece: a.piece || (a.portee === 'piece' ? piece : null), valeur: a.valeur, si: a.si, n: scnCibles(a, states, piece).length }))
      .concat(s.etats ? [{ famille: 'etat', geste: 'appliquer', portee: s.piece ? 'piece' : 'maison', piece: s.piece || null, valeur: null, si: null, n: Object.keys(s.etats).filter(id => scnDiffere(id, s.etats[id], states)).length }] : []);
    // La suggestion suit la même règle de mots-clés que le serveur : « je_rentre » va à Je rentre, « nuit » à Bonne nuit.
    const suggestion = s.integre && !s.lien ? ({ retour: 'scene.je_rentre', nuit: 'scene.nuit' }[s.id] || null) : null;
    // Ce que le serveur dit en plus (lot F, ADR 0408) : le script lié qui tourne (C29) ; la maison encore comme le DERNIER scénario composé l'a laissée (C30).
    const lien = s.lien ? states[s.lien] : null;
    const enCours = lien && s.lien.indexOf('script.') === 0 && lien.state === 'on' ? Math.max(1, Number((lien.attributes || {}).current) || 1) : 0;
    const dernierScript = lien && s.lien.indexOf('script.') === 0 ? Date.parse((lien.attributes || {}).last_triggered) / 1000 : null;
    return { ...s, piece_effective: piece, resume, dernier: SCN_DERNIERS[s.id] || (Number.isFinite(dernierScript) ? dernierScript : null), suggestion: suggestion && states[suggestion] ? suggestion : null, lien_absent: !!s.lien && !states[s.lien],
      en_cours: enCours, arretable: enCours > 0, lien_indispo: !!lien && lien.state === 'unavailable', en_place: !s.lien && !!SCN_DERNIERS[s.id] && s.id === scnDernierCompose() };
  });
  return { scenarios, liens, pieces: ['Bureau', 'Chambre', 'Cuisine', 'Entrée', 'Salle de bain', 'Salon'].map(lieu).sort(), alarme: 'alarm_control_panel.maison', journal: [],
    lampes: scnCapacites(states), instantane: true };
}
/* Le Wi-Fi des invités (ADR 0408, C24), comme le serveur le tient : un réseau réglé, dont l'écran apprend l'existence, et dont
 * l'administrateur lit le mot de passe — ici un mot de passe de démonstration, qui n'ouvre rien. Il vit le temps de l'onglet. */
let WIFI_DEMO = { ssid: 'Invites-Maison', securite: 'WPA', motdepasse: 'demo-invites-2026' };
const wifiVue = () => (WIFI_DEMO ? { regle: true, ssid: WIFI_DEMO.ssid, securite: WIFI_DEMO.securite, protege: !!WIFI_DEMO.motdepasse } : { regle: false, ssid: '', securite: '', protege: false });
function wifiRegler(r) {
  if (r && r.effacer) { WIFI_DEMO = null; return wifiVue(); }
  const mdp = r && typeof r.motdepasse === 'string' ? r.motdepasse : (WIFI_DEMO ? WIFI_DEMO.motdepasse : '');
  WIFI_DEMO = { ssid: String(r.ssid || ''), securite: r.securite || 'WPA', motdepasse: r.securite === 'nopass' ? '' : mdp };
  return wifiVue();
}
/** La réponse du faux serveur aux trois commandes `loggia/wifi/*` : l'état pour tous, le mot de passe et l'écriture pour un administrateur. */
export function wifiDemoRepondre(msg, admin = true) {
  if (msg.type === 'loggia/wifi/etat') return Promise.resolve(wifiVue());
  if (!admin) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
  if (msg.type === 'loggia/wifi/lire') return WIFI_DEMO ? Promise.resolve({ ...WIFI_DEMO }) : Promise.reject({ code: 'not_found', message: 'aucun reseau' });
  if (msg.type === 'loggia/wifi/regler') return Promise.resolve(wifiRegler(msg.reseau));
  return Promise.reject({ code: 'unknown_command', message: msg.type });
}
/* L'accès à Home Assistant (lot I, ADR 0411), comme le serveur le rend à un administrateur : des comptes et des jetons fictifs, et des
 * refus venus d'adresses de documentation (RFC 5737) qui n'existent sur aucun réseau. Un jeton révoqué le reste le temps de l'onglet ;
 * celui de la connexion en cours se refuse, comme chez le serveur. */
const ACCES_REVOQUES = new Set();
const ACCES_JETONS = [
  { ref: 'a1b2c3d4e5f6071829304a5b', client: 'Script d’export', compte: 'Alex', role: 'owner', cree: -400 * 86400, dernier: -200 * 86400, adresse: '192.0.2.40', inutilise: true, en_cours: false },
  { ref: 'b2c3d4e5f60718293a4b5c6d', client: 'Essai de sauvegarde', compte: 'Camille', role: 'admin', cree: -120 * 86400, dernier: null, adresse: null, inutilise: true, en_cours: false },
  { ref: 'c3d4e5f60718293a4b5c6d7e', client: 'Ardoise du salon', compte: 'Léa', role: 'user', cree: -60 * 86400, dernier: -2 * 3600, adresse: '192.0.2.77', inutilise: false, en_cours: false },
  { ref: 'd4e5f60718293a4b5c6d7e8f', client: 'Tablette du couloir', compte: 'Alex', role: 'owner', cree: -30 * 86400, dernier: -60, adresse: '192.0.2.20', inutilise: false, en_cours: true },
];
function accesDemo() {
  const t = Date.now() / 1000;
  const dans = (d) => (d == null ? null : t + d);
  return {
    admin: true, maintenant: t, inutilise_jours: 90,
    comptes: [
      { nom: 'Alex', role: 'owner', actif: true, local: false, mfa: true, sessions: 2, derniere: t - 300, moi: true },
      { nom: 'Camille', role: 'admin', actif: true, local: false, mfa: false, sessions: 1, derniere: t - 3 * 86400, moi: false },
      { nom: 'Léa', role: 'user', actif: true, local: true, mfa: false, sessions: 1, derniere: t - 2 * 3600, moi: false },
      { nom: 'Sam', role: 'lecture', actif: false, local: false, mfa: null, sessions: 0, derniere: null, moi: false },
    ],
    jetons: ACCES_JETONS.filter(j => !ACCES_REVOQUES.has(j.ref)).map(j => ({ ...j, client: etiquette(j.client), cree: dans(j.cree), dernier: dans(j.dernier) })),
    refus: {
      jours: 7, depuis: t - 3 * 86400, total: 19, internet: 17,
      adresses: [
        { adresse: '203.0.113.42', n: 14, dernier: t - 2 * 3600, internet: true, banni: true },
        { adresse: '198.51.100.7', n: 3, dernier: t - 86400, internet: true, banni: false },
        { adresse: '192.0.2.88', n: 2, dernier: t - 3 * 86400, internet: false, banni: false },
      ],
    },
  };
}
export function accesDemoRepondre(msg, admin = true) {
  if (!admin) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
  if (msg.type === 'loggia/acces/etat') return Promise.resolve(accesDemo());
  if (msg.type === 'loggia/acces/revoquer') {
    const j = ACCES_JETONS.find(x => x.ref === msg.jeton && !ACCES_REVOQUES.has(x.ref));
    if (!j) return Promise.reject({ code: 'not_found', message: 'jeton inconnu' });
    if (j.en_cours) return Promise.reject({ code: 'jeton_en_cours', message: 'jeton de la connexion en cours' });
    ACCES_REVOQUES.add(j.ref);
    return Promise.resolve({ revoque: true });
  }
  return Promise.reject({ code: 'unknown_command', message: msg.type });
}
/* Le scénario composé lancé en dernier : lui seul est « toujours en place » dans la démo — un autre l'a repris depuis. */
function scnDernierCompose() {
  let id = null;
  scnEffectifs().forEach(s => { if (!s.lien && SCN_DERNIERS[s.id] && (id === null || SCN_DERNIERS[s.id] > SCN_DERNIERS[id])) id = s.id; });
  return id;
}
/* Arrêter le script d'un scénario lié, comme `loggia/scenarios/arreter` : seulement s'il tourne. */
/* `publier` (ici et au lancement) : l'écran reçoit une COPIE des états depuis le 26/12 ; ce qu'un scénario change lui est donc redonné,
 * sans quoi « Je pars » n'éteignait rien à l'écran avant le geste suivant (29/12, ADR 0438). */
function scenariosArreter(id, states, publier = () => {}) {
  const s = scnEffectifs().find(x => x.id === id);
  if (!s || !s.lien || s.lien.indexOf('script.') !== 0) return null;
  const st = states[s.lien];
  if (!st || st.state !== 'on') return { id, arrete: false, refusees: 0 };
  states[s.lien] = { ...st, state: 'off', attributes: { ...st.attributes, current: 0 }, last_changed: new Date().toISOString() };
  publier();
  return { id, arrete: true, refusees: 0 };
}
function scenariosPatch(patch) {
  const p = patch || {};
  if (p.enregistrer) {
    const s = { ...p.enregistrer };
    if (SCN_INTEGRES.some(b => b.id === s.id)) {
      const o = { ...(SCN_CFG().integres[s.id] || {}), ...s }; delete o.id; if (o.actions == null) delete o.actions;
      SCN_CFG().integres[s.id] = o;
    } else {
      const ex = s.id ? SCN_CFG().persos.find(x => x.id === s.id) : null;
      if (ex) Object.assign(ex, s, { actions: s.actions || [] });
      else {
        const base = 'perso_' + String(s.nom || 'scenario').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        let id = base, n = 2;
        while (SCN_CFG().persos.some(x => x.id === id)) { id = base + '_' + n; n += 1; }
        SCN_CFG().persos.push({ id, nom: s.nom || id, icone: s.icone || 'sparkles', teinte: s.teinte || 'accent', lien: s.lien || null, piece: s.piece || null, actions: s.actions || [], etats: s.etats || null, accueil: s.accueil !== false, masque: !!s.masque });
      }
    }
  }
  if (p.supprimer) SCN_CFG().persos = SCN_CFG().persos.filter(x => x.id !== p.supprimer);
  if (p.reinitialiser) delete SCN_CFG().integres[p.reinitialiser];
  if (Array.isArray(p.ordre)) SCN_CFG().ordre = p.ordre.slice();
  return SCN_CFG();
}
/* « Enregistrer la maison telle qu'elle est » (06/11, étape 8) : comme au serveur (`capturer`, scenarios.py) — les
 * lampes joignables sauf la veilleuse de la règle Nuit, leur niveau et leur blanc ou leur couleur ; les volets par leur
 * classe, leur position ; toute la maison, ou une pièce. */
/* Ce qu'un état retenu ferait bouger maintenant, comme `ordres_etats` au serveur (étape 8) : juste enregistré, rien. Une
 * lampe à éteindre qui l'est déjà, non ; allumée, son niveau à un point et demi près, son blanc à 50 K, sa couleur à un
 * degré ; un volet à un point près, et pas en course. */
function scnDiffere(id, v, states) {
  const st = states[id];
  if (!st || !v || st.state === 'unavailable' || st.state === 'unknown') return false;
  const a = st.attributes || {};
  if (id.indexOf('cover.') === 0) {
    if (v.position != null) return typeof a.current_position !== 'number' || Math.abs(a.current_position - v.position) > 1 || /ing$/.test(st.state);
    return (st.state === 'open' || st.state === 'opening') !== !!v.ouvert;
  }
  if (!v.on) return st.state !== 'off';
  if (st.state !== 'on') return true;
  if (v.niveau && (a.brightness == null || Math.abs(a.brightness * 100 / 255 - v.niveau) > 1.5)) return true;
  if (v.blanc) return a.color_mode !== 'color_temp' || Math.abs((Number(a.color_temp_kelvin) || 0) - v.blanc) > 50;
  if (v.couleur) return a.color_mode === 'color_temp' || !Array.isArray(a.hs_color) || Math.abs(((a.hs_color[0] - v.couleur[0] + 540) % 360) - 180) > 1 || Math.abs(a.hs_color[1] - v.couleur[1]) > 1;
  return false;
}
function scenariosCapturer(msg, states) {
  const familles = (msg && Array.isArray(msg.familles)) ? msg.familles : ['lumieres', 'volets'];
  const portee = (msg && msg.portee) || 'maison', ou = msg && msg.piece;
  if (portee === 'piece' && !ou) return { etats: {} };
  const dedans = (id) => portee !== 'piece' || (!!SCN_PIECE[id] && lieu(SCN_PIECE[id]).toLowerCase() === String(ou).toLowerCase());
  const etats = {};
  Object.keys(states).sort().forEach(id => {
    const st = states[id], a = (st && st.attributes) || {};
    if (!st || !dedans(id)) return;
    if (id.indexOf('light.') === 0 && familles.includes('lumieres')) {
      if ((st.state !== 'on' && st.state !== 'off') || scnEpargnee(id, states)) return;
      const v = { on: st.state === 'on' };
      if (v.on) {
        if (Number(a.brightness) > 0) v.niveau = Math.max(1, Math.min(100, Math.round(a.brightness * 100 / 255)));
        if (a.color_mode === 'color_temp' && Number(a.color_temp_kelvin) > 0) v.blanc = Math.round(a.color_temp_kelvin);
        else if (['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(a.color_mode) && Array.isArray(a.hs_color)) v.couleur = a.hs_color.map(x => Math.round(Number(x) * 10) / 10);
      }
      etats[id] = v;
    } else if (id.indexOf('cover.') === 0 && familles.includes('volets')) {
      if (!estVolet(st) || estMuetVolet(st)) return;
      etats[id] = typeof a.current_position === 'number' ? { position: a.current_position } : { ouvert: st.state === 'open' || st.state === 'opening' };
    }
  });
  return { etats };
}
function scenariosLancer(id, states, publier = () => {}) {
  const s = scnEffectifs().find(x => x.id === id);
  if (!s) return null;
  const fait = []; let n = 0;
  if (s.lien) {
    fait.push({ famille: 'lien', geste: s.lien.split('.')[0], n: 1 }); n = 1;
    // Un script lancé tourne un moment (vingt secondes), puis s'arrête de lui-même ; `Arrêter` le coupe avant.
    const st = states[s.lien];
    if (st && s.lien.indexOf('script.') === 0 && st.state !== 'unavailable') {
      states[s.lien] = { ...st, state: 'on', attributes: { ...st.attributes, current: 1, last_triggered: new Date().toISOString() }, last_changed: new Date().toISOString() };
      setTimeout(() => { const x = states[s.lien]; if (x && x.state === 'on') { states[s.lien] = { ...x, state: 'off', attributes: { ...x.attributes, current: 0 } }; publier(); } }, 20000);
    }
  }
  else if (s.etats) {
    // La maison telle qu'elle était (étape 8) : chaque lampe par le même chemin qu'un appui (`appliquerLumiereDemo`), chaque volet à sa place.
    Object.keys(s.etats).forEach(hid => {
      const st = states[hid], v = s.etats[hid];
      if (!st || !v || st.state === 'unavailable') return;
      if (hid.indexOf('cover.') === 0) {
        const pos = v.position != null ? v.position : (v.ouvert ? 100 : 0);
        const avecPos = typeof (st.attributes || {}).current_position === 'number';
        states[hid] = { ...st, state: pos > 0 ? 'open' : 'closed', attributes: avecPos ? { ...st.attributes, current_position: pos } : st.attributes, last_changed: new Date().toISOString() };
      } else {
        const data = {};
        if (v.niveau) data.brightness_pct = v.niveau;
        if (v.blanc) data.color_temp_kelvin = v.blanc; else if (v.couleur) data.hs_color = v.couleur;
        const r = appliquerLumiereDemo(st, hid, v.on ? 'turn_on' : 'turn_off', data);
        if (!r) return;
        states[hid] = { ...st, ...r, last_changed: new Date().toISOString() };
        minuteurSiEteint(hid, r.state);
      }
      n += 1;
    });
    fait.push({ famille: 'etat', geste: 'appliquer', n });
  }
  else {
    const piece = scnPieceDe(s);
    s.actions.forEach(a => {
      const ids = scnCibles(a, states, piece);
      ids.forEach(hid => {
        const st = states[hid]; if (!st) return;
        const etat = { lumieres: a.geste === 'eteindre' ? 'off' : 'on', volets: a.geste === 'fermer' ? 'closed' : 'open',
          medias: a.geste === 'eteindre' ? 'off' : a.geste === 'pause' ? 'paused' : a.geste === 'lecture' ? 'playing' : 'on',
          serrures: 'locked', alarme: { absent: 'armed_away', nuit: 'armed_night', maison: 'armed_home' }[a.geste] }[a.famille];
        if (etat) { states[hid] = { ...st, state: etat, last_changed: new Date().toISOString() }; minuteurSiEteint(hid, etat); }
      });
      fait.push({ famille: a.famille, geste: a.geste, n: ids.length }); n += ids.length;
    });
  }
  SCN_DERNIERS[id] = Date.now() / 1000;
  publier();
  return { id, fait, n };
}

/* Un agenda pour la carte de l'accueil : demain, et les jours d'après. */
/* Historique factice, au format de l'API REST de Home Assistant.
 *
 * Sans lui, toutes les courbes de la démo affichaient « historique
 * indisponible » : la démo montrait un dashboard sans mémoire. On fabrique
 * donc 24 h de points autour de la valeur ACTUELLE du capteur — une marche
 * lente, plus une bosse de journée pour ce qui suit le soleil, et rien
 * d'inventé pour un capteur qui n'existe pas.
 */
/* L'historique d'un robot (ADR 0042) : son etat, session par session, et la
 * surface que son capteur atteignait. La tondeuse de la demo est en pleine
 * tonte : sa derniere session est en cours. */
function historiqueRobotDemo(ids, states) {
  const jour = (n, h, m) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0); return d.getTime(); };
  const iso = (t) => new Date(t).toISOString();
  const robot = ids.find(id => /^(vacuum|lawn_mower)\./.test(id));
  const tond = robot.indexOf('lawn_mower.') === 0;
  const travail = tond ? 'mowing' : 'cleaning';
  // [il y a n jours, heure, minute, duree en minutes, issue, surface]
  const passes = tond
    ? [[5, 6, 0, 161, 'docked', 365], [3, 19, 30, 28, 'docked', 35], [2, 6, 0, 130, 'docked', 330]]
    : [[5, 14, 2, 94, 'docked', 68], [3, 8, 30, 22, 'idle', 19], [1, 8, 30, 51, 'docked', 42], [0, 8, 31, 48, 'docked', 42]];
  const etats = [{ entity_id: robot, state: 'docked', last_changed: iso(jour(8, 12, 0)) }];
  const surfaces = [];
  const capteur = ids.find(id => id !== robot) || null;
  passes.forEach(([n, h, m, duree, issue, surface]) => {
    const debut = jour(n, h, m);
    if (debut > Date.now()) return;
    etats.push({ state: travail, last_changed: iso(debut) });
    if (issue === 'docked') { etats.push({ state: 'returning', last_changed: iso(debut + duree * 60000) }); etats.push({ state: 'docked', last_changed: iso(debut + (duree + 3) * 60000) }); }
    else etats.push({ state: issue, last_changed: iso(debut + duree * 60000) });
    if (capteur) { surfaces.push({ state: '0', last_changed: iso(debut) }); surfaces.push({ state: String(surface), last_changed: iso(debut + duree * 60000) }); }
  });
  const actuel = states[robot] && states[robot].state;
  if (actuel === travail) { const t = Date.now() - 37 * 60000; etats.push({ state: travail, last_changed: iso(t) }); if (capteur) surfaces.push({ state: String(states[capteur] ? states[capteur].state : 0), last_changed: iso(t + 60000) }); }
  const listes = [etats];
  if (capteur && surfaces.length) { surfaces[0].entity_id = capteur; listes.push(surfaces); }
  return listes;
}

/* --- Les creneaux d'heures creuses de la demo ------------------------------
 *
 * Deux plages, comme un contrat courant : 2 h - 7 h et 13 h - 16 h. La vue les
 * retrouve dans l'HISTORIQUE du capteur binaire (tarif.js), jamais dans une
 * liste ecrite quelque part -- c'est tout l'interet, et la demo joue donc le
 * jeu jusqu'au bout. */
const CRENEAUX_HC = [[2, 7], [13, 16]];

/** Vrai si cette heure (decimale) tombe en heures creuses. */
function enCreuse(heure) {
  return CRENEAUX_HC.some(([a, b]) => heure >= a && heure < b);
}

/* L'historique d'un capteur BINAIRE : une bascule a chaque bord de creneau,
 * plus l'etat qui courait au debut de la fenetre. */
function historiqueBinaireDemo(t0, t1) {
  const etatA = (ms) => (enCreuse(new Date(ms).getHours() + new Date(ms).getMinutes() / 60) ? 'on' : 'off');
  const pts = [{ state: etatA(t0), last_changed: new Date(t0).toISOString() }];
  // Un passage heure par heure suffit : les creneaux tombent sur des heures rondes.
  for (let ms = t0 + 3600e3; ms <= t1; ms += 3600e3) {
    const e = etatA(ms);
    if (e !== pts[pts.length - 1].state) pts.push({ state: e, last_changed: new Date(ms).toISOString() });
  }
  return [pts];
}

/* --- Les STATISTIQUES longue duree (06/10) ---------------------------------
 *
 * `recorder/statistics_during_period` : ce que lit l'historique de la vue
 * Energie au-dela des dernieres vingt-quatre heures. La demo n'a pas de base,
 * elle fabrique donc une annee plausible.
 *
 * DETERMINISTE, et c'est le point : une meme journee doit rendre la meme
 * valeur a chaque lecture. Le calendrier des douze mois relit les memes jours
 * a chaque changement d'onglet, et des valeurs tirees au hasard le feraient
 * scintiller sous les yeux.
 *
 * Rien apres MAINTENANT : une case vide dit « pas encore », un zero dirait
 * « rien consomme » (ADR 0030).
 */
function hasardStable(graine) {
  let x = (graine + 0x6D2B79F5) >>> 0;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

const MINUIT = (() => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
})();

/* Ce que tirent les radiateurs de la démo (30/10, l'énergie de l'Historique de leur fiche) : leur puissance
 * moyenne, tranche par tranche — le Confort du matin et du soir, une veille le reste du temps. Seulement des
 * tranches FINIES, comme Home Assistant, et la même valeur à chaque lecture. */
const WATTS_RADIATEURS_DEMO = { 'sensor.radiateur_chambre_puissance': 1500, 'sensor.radiateur_bureau_puissance': 1000 };
/* La saison d'un instant : 1 à la mi-janvier, −1 à la mi-juillet — l'hiver chauffe. */
const jourAnnee = (d) => Math.round((d - new Date(d.getFullYear(), 0, 1)) / 864e5);
const saisonDemo = (d) => Math.cos(2 * Math.PI * (jourAnnee(d) - 15) / 365);
const chauffeDemo = (d) => Math.max(0.08, Math.min(1, 0.55 + 0.6 * saisonDemo(d)));
/** La puissance moyenne d'un radiateur de la démo autour de l'instant `t` (W) : la fiche et la maison lisent la même (24/12, U20). */
function wattsRadiateurDemo(id, t, chauffe = chauffeDemo(new Date(t))) {
  const d = new Date(t);
  const h = d.getHours() + d.getMinutes() / 60;
  const confort = (h >= 6.5 && h < 8.5) || (h >= 18 && h < 22.5);
  return WATTS_RADIATEURS_DEMO[id] * chauffe * (confort ? 0.55 : 0.08) * (0.7 + 0.6 * hasardStable(Math.floor(t / 3600e3) * 31 + id.length));
}
function statsRadiateurDemo(id, msg) {
  const pas = msg.period === '5minute' ? 300e3 : 3600e3;
  const t1 = Math.min(Date.parse(msg.end_time || new Date().toISOString()), Date.now());
  const lignes = [];
  for (let t = Math.floor(Date.parse(msg.start_time) / pas) * pas; t + pas <= t1; t += pas) {
    // Une heure peut commencer en veille et finir en confort (6 h 30) : la moyenne de ses deux moitiés.
    lignes.push({ start: t, end: t + pas, mean: Math.round((wattsRadiateurDemo(id, t + pas / 4) + wattsRadiateurDemo(id, t + pas * 3 / 4)) / 2) });
  }
  return lignes;
}

/* --- L'ÉNERGIE DE LA DÉMO : UNE SEULE MAISON (24/12, audit des utilisateurs, U20 ; ADR 0418) ----------------------------------------
 *
 * Les tuiles disaient 184,6 kWh pour le mois et le calendrier 74,8 : les unes étaient écrites à la main, l'autre calculé, et la
 * saison du calcul était à l'envers (l'été chauffait, l'hiver produisait). Tout part maintenant d'une ligne PAR HEURE, et le jour, le
 * mois, l'année, les coûts, la revente et les parts en sont les sommes. Chaque heure s'équilibre :
 *
 *     achat + soleil + batterie rendue  =  maison + revente + batterie stockée
 *
 * La maison est la somme de ce qu'on voit ailleurs : les radiateurs (la courbe de leur fiche), le chauffe-eau la nuit, la borne (les
 * 6,4 kWh de sa popup), les prises du jour, et le reste. L'heure du modèle est celle où la démo s'ouvre : les tuiles sont écrites à
 * ce moment-là, une statistique qui avancerait seule les contredirait. Le lendemain, il se refait. */
const HISTOIRE_ENERGIE_ANS = 2;
const milli = (x) => Math.round(x * 1000) / 1000;
const RESERVE_BATTERIE_DEMO = 1, PLEIN_BATTERIE_DEMO = 9.5;                  // kWh, sur les 10 du tableau Énergie
// La charge du branchement (`historiqueDemo`) : 6,4 kWh en 1 h 45, puis plus rien — la borne attend les heures creuses, à 0 W.
const CHARGE_BORNE_DEMO = { kwh: 6.4, debut: 140 * 60000, fin: 35 * 60000 };
let ENERGIE_DEMO = null;                                                     // { ici, jour, hier, annees: Map(année → lignes) }

function modeleEnergieDemo(neuf = false) {
  const t = horlogePrises();
  const jour = aJour(t, 0, 0, 0);
  if (neuf || !ENERGIE_DEMO || ENERGIE_DEMO.jour !== jour) ENERGIE_DEMO = { ici: t, jour, hier: aJour(t, -1, 0, 0), annees: new Map() };
  return ENERGIE_DEMO;
}

/** Ce qu'une journée a de propre : son soleil (aujourd'hui, celui de la prévision), son chauffage, la nuit où la borne charge. */
function journeeEnergieDemo(minuit, m) {
  const d = new Date(minuit), n = Math.round((minuit - d.getTimezoneOffset() * 60000) / 864e5);
  return { minuit, n, chauffe: chauffeDemo(d), borne: minuit < m.jour && n % 3 === 0,
    soleil: minuit === m.jour ? PREVU_AUJOURDHUI_DEMO : (13.2 - 5.7 * Math.cos(2 * Math.PI * (jourAnnee(d) + 10) / 365)) * (0.3 + 1.35 * hasardStable(n * 7919)) };
}

/** Un radiateur sur l'heure de `t` (kWh) : les deux moitiés de sa courbe, au prorata de l'heure. */
const kwhRadiateurDemo = (id, t, part, chauffe) => (wattsRadiateurDemo(id, t + 900e3, chauffe) + wattsRadiateurDemo(id, t + 2700e3, chauffe)) / 2000 * part;

/** La borne sur [t, fin] : la charge d'avant l'ouverture de la démo, et deux heures creuses une nuit sur trois. */
function borneDemo(t, fin, h, J, m) {
  const { kwh, debut, fin: pause } = CHARGE_BORNE_DEMO;
  const commun = Math.max(0, Math.min(fin, m.ici - pause) - Math.max(t, m.ici - debut));
  return kwh * commun / (debut - pause) + (J.borne && (h === 2 || h === 3) ? 3.6 * (fin - t) / HEURE_MS : 0);
}

/** La maison sur [t, fin], au plus une heure (`h`) du jour `J`, la batterie à `stock` : une ligne du modèle, équilibrée au watt-heure. */
function ligneEnergieDemo(t, fin, h, stock, J, m) {
  const part = (fin - t) / HEURE_MS;
  const soleil = J.soleil * (CLOCHE_SOLAIRE_DEMO[h - 7] || 0) * (0.94 + 0.12 * hasardStable(J.n * 131 + h)) * part;
  const versEst = Math.max(0, 0.86 - (h - 7) * 0.05);
  const est = milli(soleil * versEst), ouest = milli(soleil * (1 - versEst));
  const pointe = Math.exp(-(((h - 7.5) / 1.6) ** 2)) + Math.exp(-(((h - 20) / 2.2) ** 2));
  const borne = milli(borneDemo(t, fin, h, J, m));
  // L'ordinaire de la maison, le chauffe-eau la nuit, les radiateurs, la borne.
  let maison = (0.32 + 0.28 * pointe + (h >= 2 && h <= 4 ? 0.55 : 0)) * (0.92 + 0.3 * hasardStable(Math.floor(t / HEURE_MS) * 17)) * part + borne;
  for (const id of Object.keys(WATTS_RADIATEURS_DEMO)) maison += kwhRadiateurDemo(id, t, part, J.chauffe);
  // Les cycles d'hier et d'aujourd'hui, tels que les prises les racontent ; ceux d'avant tiennent dans l'ordinaire.
  if (t >= m.hier) maison += kwhPriseDemo('switch.prise_lave_vaisselle', t, fin) + kwhPriseDemo('switch.poele', t, fin);
  maison = milli(maison);
  // Un vrai compteur avance toujours un peu, même quand le soleil et la batterie suffisent : c'est lui qui dit le tarif de l'heure.
  const filet = milli(0.012 * part);
  const net = milli(maison - est - ouest - filet);
  const rendu = net > 0 ? milli(Math.max(0, Math.min(net, stock - RESERVE_BATTERIE_DEMO, 1.5 * part))) : 0;
  const stocke = net < 0 ? milli(Math.max(0, Math.min(-net, PLEIN_BATTERIE_DEMO - stock, 0.8 * part))) : 0;
  const achat = milli(filet + (net > 0 ? net - rendu : 0)), vente = net < 0 ? milli(-net - stocke) : 0;
  const creuse = enCreuse(h);
  const prix = VARIANTE_TARIF === 'dynamique' ? CLOCHE_SPOT_DEMO[h] : creuse ? PRIX_DEMO.hc : PRIX_DEMO.hp;
  return { est, ouest, maison, borne, rendu, stocke, achat, vente, hc: creuse ? achat : 0, hp: creuse ? 0 : achat,
    cout: achat * prix, revente: vente * PRIX_DEMO.rachat, eco: Math.max(0, maison - achat) * prix };
}

/** Les lignes d'une année, heure par heure, jusqu'à l'ouverture de la démo ; l'heure en cours s'arrête à cet instant. Aujourd'hui se
 * calcule de dix en dix minutes : la charge finie au milieu d'une heure rend le surplus au réseau tout de suite. */
function heuresEnergieDemo(annee) {
  const m = modeleEnergieDemo();
  if (m.annees.has(annee)) return m.annees.get(annee);
  const lignes = [];
  const bout = Math.min(new Date(annee + 1, 0, 1).getTime(), m.ici);
  let stock = 3, J = null, demain = 0;
  for (let t = new Date(annee, 0, 1).getTime(); t < bout; t += HEURE_MS) {
    if (t >= demain) { J = journeeEnergieDemo(t, m); demain = aJour(t, 1, 0, 0); }
    const fin = Math.min(t + HEURE_MS, m.ici), pas = t >= m.jour ? HEURE_MS / 6 : HEURE_MS, h = new Date(t).getHours();
    const ligne = { t, fin };
    for (let x = t; x < fin; x += pas) {
      const l = ligneEnergieDemo(x, Math.min(x + pas, fin), h, stock, J, m);
      stock += l.stocke - l.rendu;
      for (const c of Object.keys(l)) ligne[c] = (ligne[c] || 0) + l[c];
    }
    lignes.push(ligne);
  }
  m.annees.set(annee, lignes);
  return lignes;
}

/** Un poste sur [t, fin] : ce que sa prise raconte sur les dernières semaines, sa moyenne au-delà. */
function posteDemo(prise, { t, fin }) {
  if (t >= ENERGIE_DEMO.ici - 70 * 864e5) return kwhPriseDemo(prise, t, fin);
  const h = new Date(t).getHours();
  if (prise === 'switch.prise_pc_bureau_atlas') return h >= 9 ? 0.13 * (fin - t) / HEURE_MS : 0;
  return h === 14 && Math.round(aJour(t, 0, 12, 0) / 864e5) % 3 === 0 ? 1.08 : 0;
}

/* Ce que chaque capteur compte dans une heure du modèle. */
const COMPTES_ENERGIE_DEMO = {
  'sensor.conso_jour': r => r.achat, 'sensor.conso_jour_hc': r => r.hc, 'sensor.conso_jour_hp': r => r.hp,
  'sensor.cout_du_jour': r => r.cout, 'sensor.cout_du_mois': r => r.cout, 'sensor.eco_du_mois': r => r.eco,
  'sensor.injection_jour': r => r.vente, 'sensor.revente_du_jour': r => r.revente,
  'sensor.solaire_est_jour': r => r.est, 'sensor.solaire_ouest_jour': r => r.ouest,
  'sensor.production_jour': r => r.est + r.ouest, 'sensor.production_mois': r => r.est + r.ouest, 'sensor.production_annee': r => r.est + r.ouest,
  'sensor.batterie_rendu': r => r.rendu, 'sensor.batterie_stocke': r => r.stocke,
  'sensor.conso_mois': r => r.maison, 'sensor.conso_annee': r => r.maison,
  'sensor.borne_energie': r => r.borne,
  // Le bureau : son PC, qui se range sous lui, et le reste de la pièce.
  'sensor.tableau_bureau_energie': r => posteDemo('switch.prise_pc_bureau_atlas', r) + 0.045 * (r.fin - r.t) / HEURE_MS,
  'sensor.pc_bureau_jour': r => posteDemo('switch.prise_pc_bureau_atlas', r), 'sensor.lave_vaisselle_jour': r => posteDemo('switch.prise_lave_vaisselle', r),
  'sensor.nas_jour': r => 0.034 * (r.fin - r.t) / HEURE_MS, 'sensor.box_internet_jour': r => 0.011 * (r.fin - r.t) / HEURE_MS,
  'sensor.radiateur_chambre_jour': r => kwhRadiateurDemo('sensor.radiateur_chambre_puissance', r.t, (r.fin - r.t) / HEURE_MS),
};

/** Les heures du modèle entre deux instants : elles commencent il y a deux ans, au 1er janvier. */
function entreEnergieDemo(t0, t1) {
  const m = modeleEnergieDemo();
  const bout = Math.min(t1, m.ici), an = new Date(m.ici).getFullYear();
  const lignes = [];
  for (let a = Math.max(an - HISTOIRE_ENERGIE_ANS, new Date(t0).getFullYear()); a <= new Date(bout).getFullYear(); a++) for (const r of heuresEnergieDemo(a)) if (r.t >= t0 && r.t < bout) lignes.push(r);
  return lignes;
}

/** Les tuiles : le jour, le mois et l'année, sommes des mêmes heures. */
function etatsEnergieDemo(states) {
  const m = modeleEnergieDemo(true);
  const d = new Date(m.ici);
  const debuts = { jour: m.jour, mois: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), annee: new Date(d.getFullYear(), 0, 1).getTime() };
  const annee = entreEnergieDemo(debuts.annee, m.ici), mois = annee.filter(r => r.t >= debuts.mois);
  const lignes = { annee, mois, jour: mois.filter(r => r.t >= debuts.jour) };
  for (const id of Object.keys(COMPTES_ENERGIE_DEMO)) {
    // La borne et le tableau du bureau sont des INDEX : ils gardent le leur.
    if (!states[id] || /_energie$/.test(id)) continue;
    const total = lignes[/_mois$/.test(id) ? 'mois' : /_annee$/.test(id) ? 'annee' : 'jour'].reduce((n, r) => n + COMPTES_ENERGIE_DEMO[id](r), 0);
    states[id] = { ...states[id], state: String(Math.round(total * 100) / 100) };
  }
}

/** Les statistiques d'un compteur du modèle, par heure, par jour ou par mois. */
function statsEnergieDemo(id, t0, t1, pas) {
  const compte = COMPTES_ENERGIE_DEMO[id];
  const lignes = [];
  for (const r of entreEnergieDemo(t0, t1)) {
    const d = new Date(r.t);
    const debut = pas === 'hour' ? r.t : new Date(d.getFullYear(), d.getMonth(), pas === 'month' ? 1 : d.getDate()).getTime();
    let l = lignes[lignes.length - 1];
    if (!l || l.start !== debut) {
      l = { start: debut, end: pas === 'hour' ? debut + HEURE_MS : new Date(d.getFullYear(), d.getMonth() + (pas === 'month' ? 1 : 0), pas === 'month' ? 1 : d.getDate() + 1).getTime(), change: 0 };
      lignes.push(l);
    }
    l.change += compte(r);
  }
  return lignes.map(l => ({ ...l, change: Math.round(l.change * 10000) / 10000 }));
}

function statistiquesDemo(msg) {
  const ids = Array.isArray(msg.statistic_ids) ? msg.statistic_ids : [];
  const t0 = Date.parse(msg.start_time);
  const t1 = Date.parse(msg.end_time || new Date().toISOString());
  const pas = msg.period === 'month' ? 'month' : msg.period === 'day' ? 'day' : 'hour';
  if (!ids.length || isNaN(t0)) return {};
  const maintenant = Date.now();
  const out = {};
  for (const id of ids) {
    // Le disque suivi (lot H, S5) : sa pente sur trente jours.
    if (id === 'sensor.system_monitor_disk_use_percent' && msg.period === 'day') { out[id] = statsDisqueDemo(msg, 46); continue; }
    // Le capteur d'une prise : sa journée, tranche par tranche (chantier Prises, § 10).
    if (priseDuCapteurDemo(id)) { out[id] = statsPriseDemo(id, msg); continue; }
    // La plante MUETTE de sa maquette (chantier Capteurs, § 7.3, § 12) : ses relevés à l'heure, jusqu'à ce qu'elle se taise.
    if (STATS_PLANTES_DEMO[id]) { out[id] = statsPlanteDemo(id, msg); continue; }
    /* Une mesure de sa maquette « Cartes capteurs » (chantier Capteurs, § 9) : ses 24 heures sur 5 minutes. Une autre
     * n'en a pas, comme un capteur sans `state_class` chez Home Assistant : la fiche lit alors son histoire. */
    // La puissance d'un radiateur de la démo (30/10) : l'énergie de l'Historique de sa fiche.
    if (WATTS_RADIATEURS_DEMO[id]) { out[id] = statsRadiateurDemo(id, msg); continue; }
    if (msg.period === '5minute') { const l = statsMesureDemo(id, msg); if (l) out[id] = l; continue; }
    // L'énergie de la maison : le modèle, et lui seul (24/12, U20).
    if (COMPTES_ENERGIE_DEMO[id]) { out[id] = statsEnergieDemo(id, t0, isNaN(t1) ? maintenant : t1, pas); continue; }
    /* Un autre compteur (l'eau, le gaz) : une journee a deux pointes, et la
     * meme valeur a chaque lecture. */
    const lignes = [];
    let curseur = new Date(t0);
    while (curseur.getTime() < t1 && curseur.getTime() < maintenant) {
      const suivant = pas === 'month' ? new Date(curseur.getFullYear(), curseur.getMonth() + 1, 1)
        : pas === 'day' ? new Date(curseur.getFullYear(), curseur.getMonth(), curseur.getDate() + 1)
          : new Date(curseur.getTime() + 3600e3);
      const jours = Math.max(1, Math.round((suivant - curseur) / 864e5));
      const h = curseur.getHours();
      // L'hiver consomme un peu plus ; deux pointes, matin et soir.
      const alea = hasardStable(jourAnnee(curseur) * 7919 + h * 31 + id.length * 104729);
      const saison = Math.max(0, saisonDemo(curseur));
      const pointe = Math.exp(-(((h - 7.5) / 1.6) ** 2)) + Math.exp(-(((h - 20) / 2.2) ** 2));
      const v = pas === 'hour' ? 0.14 + 0.1 * saison + 0.3 * pointe : jours * (3.1 + 2.6 * saison) * (0.85 + 0.3 * alea);
      // Le prix spot se MESURE : sa moyenne de l'heure, celle du coût (`?demo&tarif=dynamique`).
      if (id === 'sensor.prix_spot') { lignes.push({ start: curseur.getTime(), end: suivant.getTime(), mean: pas === 'hour' ? CLOCHE_SPOT_DEMO[h] : CLOCHE_SPOT_DEMO.reduce((n, x) => n + x, 0) / 24 }); curseur = suivant; continue; }
      lignes.push({ start: curseur.getTime(), end: suivant.getTime(), change: Math.round(Math.max(0, v) * 1000) / 1000 });
      curseur = suivant;
    }
    out[id] = lignes;
  }
  return out;
}

/* La température d'une pièce, sur la fenêtre demandée (tâche 10 bis D du
 * chantier Chauffage) : une sinusoïde douce autour de sa valeur, ± 1,6 °C — la
 * journée a son creux à 6 h et son haut à 18 h —, qui rejoint sur les quatre
 * dernières heures la valeur du moment, celle de la carte ; un point par
 * quart d'heure, le pas de la courbe de la fiche. Le générateur des
 * puissances multipliait la valeur par une courbe de journée : −0,8° au
 * milieu d'une journée à 21°. Le CO₂, les puissances et les autres capteurs
 * gardent le leur. */
const PAS_TEMPERATURE_DEMO = 15 * 60000;
const AMPLITUDE_TEMPERATURE_DEMO = 1.6;           // °C, de part et d'autre de la valeur
const RACCORD_TEMPERATURE_DEMO = 4 * 3600000;     // les dernières heures, qui rejoignent la valeur du moment
// La journée, de −1 (6 h) à 1 (18 h), à l'heure de la maison — avec UN décalage, celui de
// `fin` : un changement d'heure dans la fenêtre faisait sauter la courbe d'une heure, jusqu'à
// 0,4 °C d'un quart d'heure au suivant (le 25/10/2026, test « doucement »).
const JOUR_DEMO = 86400000;
const journeeDemo = (t, fin) => {
  const decalage = new Date(fin).getTimezoneOffset() * 60000;
  const heure = (((t - decalage) % JOUR_DEMO) + JOUR_DEMO) % JOUR_DEMO / 3600000;
  return Math.sin((heure - 12) / 24 * 2 * Math.PI);
};
/** La pièce à l'instant `t` quand elle vaut `cur` à `fin` : au plus 1,6 °C d'elle, au dixième de degré. */
function temperatureDemo(cur, t, fin) {
  const raccord = Math.max(0, 1 - (fin - t) / RACCORD_TEMPERATURE_DEMO);
  const ecart = Math.round(AMPLITUDE_TEMPERATURE_DEMO * (journeeDemo(t, fin) - journeeDemo(fin, fin) * raccord) * 10) / 10;
  return Math.round((cur + ecart) * 100) / 100;
}
/* Les instants de la fenêtre : un par quart d'heure depuis `t0`, puis `t1`, maintenant. */
function instantsDemo(t0, t1) {
  const sortie = [];
  for (let t = t0; t < t1; t += PAS_TEMPERATURE_DEMO) sortie.push(t);
  sortie.push(t1);
  return sortie;
}
function historiqueTemperatureDemo(id, cur, t0, t1) {
  const pts = instantsDemo(t0, t1).map(t => ({ state: String(t === t1 ? cur : temperatureDemo(cur, t, t1)), last_changed: new Date(t).toISOString() }));
  pts[0].entity_id = id;
  return [pts];
}

/* « Pendant votre absence » (05/11, étape 3 du rapport sur l'usage) : la maison se vide il y a sept heures, Camille et
 * Démo rentrent il y a quarante minutes, Léa juste après. Entre-temps : deux coups de sonnette, la porte de service
 * ouverte une fois, la caméra de l'entrée qui voit passer trois fois quelqu'un. Alex reste au travail et Sam est muet :
 * ni l'un ni l'autre ne retient la maison. Le reste de la maison ne bouge pas. */
const HEURE_MS = 3600000;
function histoireAbsenceDemo(t) {
  const iso = (ms) => new Date(ms).toISOString();
  return {
    'person.camille': [[t - 7 * HEURE_MS, 'not_home'], [t - 40 * MINUTE_MS, 'home']],
    'person.demo': [[t - 6.9 * HEURE_MS, 'not_home'], [t - 40 * MINUTE_MS, 'home']],
    'person.lea': [[t - 7.2 * HEURE_MS, 'not_home'], [t - 36 * MINUTE_MS, 'home']],
    'event.camera_entree_sonnette': [[t - 5.2 * HEURE_MS, iso(t - 5.2 * HEURE_MS)], [t - 2.4 * HEURE_MS, iso(t - 2.4 * HEURE_MS)]],
    'binary_sensor.porte_service': [[t - 4.1 * HEURE_MS, 'on'], [t - 4.08 * HEURE_MS, 'off']],
    'binary_sensor.camera_entree_mouvement': [[t - 5.21 * HEURE_MS, 'on'], [t - 5.19 * HEURE_MS, 'off'], [t - 3.3 * HEURE_MS, 'on'],
      [t - 3.28 * HEURE_MS, 'off'], [t - 2.41 * HEURE_MS, 'on'], [t - 2.39 * HEURE_MS, 'off']],
  };
}
function historiqueAbsenceDemo(ids, t0, t1, states) {
  const scripts = histoireAbsenceDemo(Date.now());
  const avant = (id) => (id.indexOf('person.') === 0 ? 'home' : id.indexOf('event.') === 0 ? new Date(t0 - 86400000).toISOString() : 'off');
  return ids.filter(id => states[id]).map(id => {
    const s = scripts[id];
    const debut = s ? (s.filter(([ms]) => t0 >= ms).pop() || [0, avant(id)])[1] : String(states[id].state);
    const changements = (s || []).filter(([ms]) => ms > t0 && ms <= t1);
    return [{ entity_id: id, state: debut, last_changed: new Date(t0).toISOString() }, ...changements.map(([ms, etat]) => ({ state: etat, last_changed: new Date(ms).toISOString() }))];
  });
}

/* La bande du jour des cartes (25/12, ADR 0421) : des heures INVENTÉES, `[heure, minute, état, recul]` — le recul, en minutes avant
 * maintenant, quand la démo s'ouvre plus tôt que cette heure. Le planning du bureau est allumé toute la journée, exprès : sa carte
 * reste sans bande. La dernière bascule, si l'état du moment en suppose une de plus, est à son `last_changed`. */
const JOURNEES_DEMO = {
  'switch.radiateur_salon': [[6, 0, 'on', 480], [8, 15, 'off', 345], [15, 50, 'on', 110]],
  'switch.schedule_radiateur_bureau': [],
  'switch.applique_exterieur': [[6, 40, 'on', 420], [8, 5, 'off', 335]],
  'binary_sensor.lave_linge_vibration': [[10, 5, 'on', 200], [10, 21, 'off', 184], [10, 58, 'on', 147], [11, 10, 'off', 135]],
  'sensor.litiere_passages': [[1, 20, '1', 330], [5, 50, '2', 250], [8, 45, '3', 170], [13, 15, '4', 90], [16, 10, '5', 20]],
};
function historiqueJourneeDemo(id, t0, t1, states) {
  const t = Date.now(), point = (etat, ms) => ({ state: etat, last_changed: new Date(ms).toISOString() });
  const st = states[id], fin = st ? String(st.state) : null, suite = JOURNEES_DEMO[id].map(([h, m, etat, recul]) => [Math.min(aJour(t, 0, h, m), t - recul * MINUTE_MS), etat]);
  if (st && suite.length && suite[suite.length - 1][1] !== fin) suite.push([Date.parse(st.last_changed), fin]);
  const debut = !suite.length ? fin : /^\d+$/.test(suite[0][1]) ? '0' : suite[0][1] === 'on' ? 'off' : 'on';
  const avant = suite.filter(([ms]) => t0 >= ms).pop();
  return [[{ entity_id: id, ...point(avant ? avant[1] : debut, t0) }, ...suite.filter(([ms]) => ms > t0 && ms <= t1).map(([ms, etat]) => point(etat, ms))]];
}

/* L'historique de la démo, au format de `history/period` : exportée pour
 * tests/demo_chauffage.test.mjs, qui tient la température plausible. */
export function historiqueDemo(chemin, states) {
  const m = String(chemin).match(/filter_entity_id=([^&]+)/);
  const plusieurs = m ? decodeURIComponent(m[1]).split(',') : [];
  // La bande du jour des cartes (ADR 0421) : toutes demandées d'un coup, chacune a son histoire.
  if (plusieurs.length > 1 && plusieurs.some(x => JOURNEES_DEMO[x])) {
    return plusieurs.flatMap(un => historiqueDemo(String(chemin).replace(/filter_entity_id=[^&]+/, 'filter_entity_id=' + encodeURIComponent(un)), states)
      .slice(0, 1).filter(l => Array.isArray(l) && l.length).map(l => [{ ...l[0], entity_id: un }, ...l.slice(1)]));
  }
  if (plusieurs.some(x => /^(vacuum|lawn_mower)\./.test(x))) return historiqueRobotDemo(plusieurs, states);
  if (plusieurs.some(x => SERIES_DIST.has(x))) return historiqueDistributeurDemo(plusieurs, String(chemin), states);
  // Le purificateur (ADR 0387) : sa qualité d'air et ses modes de la journée.
  if (plusieurs.some(x => PURIFICATEUR_CLES_DEMO[x])) return historiquePurificateurDemo(plusieurs, states);
  // La pression de la météo (C14) et le compteur de foudre (M19) : lot E, ADR 0407.
  if (plusieurs.length === 1 && (plusieurs[0] === 'weather.maison' || plusieurs[0] === FOUDRE_DEMO.compteur)) return historiqueMeteoDemo(plusieurs[0], states);
  const id = m ? decodeURIComponent(m[1]) : null;
  const d = String(chemin).match(/history\/period\/([^?]+)/);
  const t0 = d ? Date.parse(decodeURIComponent(d[1])) : Date.now() - 86400000;
  const finVoulue = String(chemin).match(/end_time=([^&]+)/);
  const t1 = Math.min(Date.now(), finVoulue ? Date.parse(decodeURIComponent(finVoulue[1])) : Date.now());
  if (plusieurs.length === 1 && JOURNEES_DEMO[id]) return historiqueJourneeDemo(id, t0, t1, states);
  // Des niveaux qui baissent (lot C, ADR 0405) : les estimations de C21, la cuve, l'imprimante ; la qualité du lien muette (C23).
  if (plusieurs.some(x => DECLINS_DEMO[x] || x === LIEN_DEMO)) return historiqueDeclinDemo(plusieurs, t0, t1, states);
  // « Pendant votre absence » (05/11, étape 3) : la présence de la maison, puis ce qui s'est passé pendant l'absence.
  if (plusieurs.some(x => /^(person|event)\./.test(x))) return historiqueAbsenceDemo(plusieurs, t0, t1, states);
  // La voiture (ADR 0392) : sa batterie, son compteur et ses charges de la semaine.
  if (plusieurs.some(x => VOITURE_HISTO_DEMO.indexOf(x) >= 0)) return historiqueVoitureDemo(plusieurs, t0, t1, states);
  // Les capteurs binaires de sa maquette « Cartes capteurs » (chantier Capteurs, § 9, § 12) : l'histoire du jour, plusieurs d'un coup, à l'horloge des capteurs.
  if (plusieurs.length && plusieurs.every(x => CAPTEURS_DEMO.has(x))) return historiqueCapteursDemo(plusieurs, t0, Math.min(horlogeCapteurs(), t1), states);
  /* Plusieurs entités d'un coup (rapidité sur appareils lents, 10/12, ADR 0398, P6a : la fiche Confort, l'historique de
   * Système) : une liste par entité qui en a, sa première ligne porte son `entity_id`, comme chez Home Assistant. */
  if (plusieurs.length > 1) {
    return plusieurs.flatMap(un => historiqueDemo(String(chemin).replace(/filter_entity_id=[^&]+/, 'filter_entity_id=' + encodeURIComponent(un)), states)
      .slice(0, 1).filter(l => Array.isArray(l) && l.length).map(l => [{ ...l[0], entity_id: un }, ...l.slice(1)]));
  }
  // Un chauffage : ses modes et sa consigne n'ont rien d'une courbe à multiplier (tâche 10 du plan 2).
  if (id && (estModuleChauffageDemo(id) || id.indexOf('climate.') === 0)) return historiqueChauffageDemo(id, t0, t1, states);
  // La poignée de la fenêtre de la chambre (lot G, M9) : ouverte en grand à -130 min, basculée à -52 min — un enum, pas un binaire.
  if (id === POIGNEE_DEMO) return historiquePoigneeDemo(id, t0, Math.min(horlogeCapteurs(), t1));
  // Les deux appareils d'électroménager (lot G, M1) : leur état et leur porte, pour le rappel « porte pas rouverte ».
  if (id && HISTOIRE_ELECTRO_DEMO[id]) return historiqueElectroDemo(id, t0, t1);
  // La console du salon (lot G, M22) : ses séances de la journée, avec le type de contenu.
  if (id === CONSOLE_DEMO) return historiqueConsoleDemo(id, t0, t1);
  // Un volet : son histoire de la semaine (chantier Volets, § 9), à l'horloge des volets.
  if (id && VOLETS_DEMO.includes(id)) return historiqueVoletDemo(id, t0, Math.min(horlogeVolets(), finVoulue ? Date.parse(decodeURIComponent(finVoulue[1])) : Infinity), states);
  /* Un capteur BINAIRE n'a pas de valeur a multiplier : `parseFloat('off')`
   * rendait NaN et la fonction repartait les mains vides. C'est pourtant d'un
   * binaire que la vue Energie tire les creneaux d'heures creuses. */
  const brut = id && states[id] ? String(states[id].state) : '';
  if (id && (brut === 'on' || brut === 'off')) return historiqueBinaireDemo(t0, t1);
  const cur = id && states[id] ? parseFloat(states[id].state) : NaN;
  if (!id || isNaN(cur)) return [];
  if (((states[id] && states[id].attributes) || {}).device_class === 'temperature' && t1 > t0) return historiqueTemperatureDemo(id, cur, t0, t1);
  const solaire = /solaire|solar|production/i.test(id);
  /* Le RESEAU n'est pas une courbe comme les autres : il change de SIGNE.
   *
   * Le generateur multipliait simplement la valeur du moment par une courbe de
   * journee. Le reseau valant -460 W (on exporte), les vingt-quatre heures
   * sortaient negatives — la maison aurait exporte toute la nuit, ce qui ne se
   * peut pas, et le graphe affichait un bloc bleu d'un bout a l'autre.
   *
   * On lui donne donc une vraie journee : on IMPORTE la nuit et le soir, on
   * EXPORTE quand le soleil donne. Et on recale la fin sur la valeur du moment,
   * sinon la courbe et le chiffre affiche se contrediraient a l'instant meme. */
  const reseau = !solaire && /reseau|grid/i.test(id);
  // Un compteur d'ÉNERGIE ne redescend pas : il monte jusqu'à sa valeur du
  // moment. Une puissance, elle, va et vient. Les deux courbes n'ont donc pas
  // la même forme, et le graphe de consommation lit bien des différences.
  const attrs = (states[id] && states[id].attributes) || {};
  const cumul = attrs.device_class === 'energy' || /kwh/i.test(attrs.unit_of_measurement || '');
  // Le CO2 ne descend jamais sous l'air du dehors : une journee plausible, la nuit qui charge.
  const co2 = attrs.device_class === 'carbon_dioxide';
  const pas = (t1 - t0) / 48;
  const pts = [];
  let acc = 0;
  const parts = [];
  for (let i = 0; i <= 48; i++) {
    const heure = new Date(t0 + pas * i).getHours() + new Date(t0 + pas * i).getMinutes() / 60;
    const jour = Math.max(0, Math.sin((heure - 6) / 12 * Math.PI));
    parts.push(solaire ? jour * (0.6 + 0.5 * Math.abs(Math.sin(i))) : (0.5 + 0.5 * Math.abs(Math.sin(i / 3.7))));
  }
  const somme = parts.reduce((a, v) => a + v, 0) || 1;
  for (let i = 0; i <= 48; i++) {
    const t = t0 + pas * i;
    let v;
    // L'index de la borne (chantier G3, E3) : 6,4 kWh pris depuis le branchement, pas 1 520 kWh depuis minuit.
    // La charge s'est arrêtée aux trois quarts (24/12, U20) : la borne est à 0 W, son index ne monte plus.
    if (cumul && id === 'sensor.borne_energie') v = cur - 6.4 * Math.max(0, 1 - i / 36);
    else if (cumul) { acc += cur * parts[i] / somme; v = acc; }
    else {
      const heure = new Date(t).getHours() + new Date(t).getMinutes() / 60;
      const jour = Math.max(0, Math.sin((heure - 6) / 12 * Math.PI));
      v = co2 ? 430 + (cur - 430) * (0.45 + 0.55 * Math.max(0, Math.sin((heure - 18) / 14 * Math.PI))) * (0.9 + 0.1 * Math.sin(i))
        : reseau ? (880 + 430 * Math.max(0, Math.sin((heure - 17.5) / 8 * Math.PI)) + 95 * Math.sin(i / 3.1)) - 2300 * jour
          : solaire ? cur * jour * (0.8 + 0.4 * Math.sin(i)) : cur * (0.7 + 0.6 * Math.sin(i / 3.7) + 0.15 * Math.sin(i));
      // Une mesure positive ne passe pas sous zéro (audit du 19/10, point 15) : l'indice de qualité de l'air descendait à −2,5.
      if (!reseau && cur >= 0 && attrs.device_class !== 'temperature') v = Math.max(0, v);
    }
    pts.push({ state: String(Math.round(v * 100) / 100), last_changed: new Date(t).toISOString() });
  }
  if (reseau && pts.length) {
    // La fin rejoint la valeur affichee : une courbe qui finit ailleurs que le
    // chiffre d'a cote se contredit sous les yeux du lecteur.
    const ecart = cur - parseFloat(pts[pts.length - 1].state);
    for (const p of pts) p.state = String(Math.round((parseFloat(p.state) + ecart) * 100) / 100);
  }
  return [pts];
}

/* La semaine de la voiture (ADR 0392), au format de `history/period` : deux trajets les jours de semaine (8 h 05 et 17 h 40), deux
 * plus longs le week-end ; branchée en rentrant, elle charge à 7,1 kW dès 23 h 30 (les heures creuses) jusqu'à sa limite de 80 %.
 * La série est calée à la fin sur l'état du moment : la courbe finit sur le chiffre affiché. */
/* Lot C (ADR 0405) : des niveaux qui baissent, un point par jour — [baisse par jour, jours depuis la dernière recharge (ou null),
 * ce que la recharge a ajouté]. La pile d'une porte et le filtre de l'aspirateur (« environ 5 semaines », C21), la cuve de fioul
 * (M4), les toners de l'imprimante (M13). Et la qualité du lien du détecteur de l'entrée : 38 sur 255 juste avant qu'il se taise (C23). */
const DECLINS_DEMO = {
  'sensor.porte_service_pile': [0.9, null, 0], 'sensor.aspirateur_filtre': [1.1, null, 0],
  'sensor.cuve_fioul_niveau': [1.4, 20, 30], 'sensor.cuve_fioul_volume': [42, 20, 900], 'sensor.cuve_pluie_hauteur': [6, null, 0],
  'sensor.imprimante_toner_noir': [0.2, null, 0], 'sensor.imprimante_toner_cyan': [0.3, null, 0],
  'sensor.imprimante_toner_magenta': [0.25, null, 0], 'sensor.imprimante_toner_jaune': [0.3, null, 0],
};
const LIEN_DEMO = 'sensor.detecteur_fumee_entree_lien';
function historiqueDeclinDemo(plusieurs, t0, t1, states) {
  const iso = (t) => new Date(t).toISOString();
  return plusieurs.map((id) => {
    if (id === LIEN_DEMO) {
      const tue = Date.parse((states[id] || {}).last_changed || '') || t1;
      return [{ entity_id: id, state: '38', last_changed: iso(Math.max(t0, tue - 3600000)) }, { state: 'unavailable', last_changed: iso(tue) }];
    }
    const d = DECLINS_DEMO[id];
    const cur = parseFloat((states[id] || {}).state);
    if (!d || !Number.isFinite(cur)) return [];
    const [pente, recharge, ajout] = d;
    const out = [];
    for (let t = t0; t <= t1; t += 86400000) {
      const jours = (t1 - t) / 86400000;
      const v = cur + pente * jours - (recharge != null && jours > recharge ? ajout : 0);
      out.push({ state: String(Math.max(0, Math.round(v * 10) / 10)), last_changed: iso(t) });
    }
    out.push({ state: String(cur), last_changed: iso(t1) });
    if (out.length) out[0] = { entity_id: id, ...out[0] };
    return out;
  }).filter(l => l.length);
}
const VOITURE_HISTO_DEMO = ['sensor.voiture_batterie', 'sensor.voiture_compteur', 'sensor.voiture_etat_de_charge', 'binary_sensor.voiture_cable'];
function historiqueVoitureDemo(ids, t0, t1, states) {
  const MIN = 60000;
  const evts = [];
  // Les journées de t0 à t1, de minuit en minuit : les trajets (début, durée en minutes, % consommés), la charge de la nuit.
  const j0 = new Date(t0); j0.setHours(0, 0, 0, 0);
  for (let j = j0.getTime() - 86400000; j < t1; j += 86400000) {
    const d = new Date(j);
    const we = d.getDay() === 0 || d.getDay() === 6;
    const a = hasardStable(d.getDate() * 7919 + d.getMonth() * 104729 + 17), b = hasardStable(d.getDate() * 3571 + d.getMonth() * 9973 + 5);
    const trajets = we ? [[10 * 60 + 30, 70, 12 + Math.round(a * 12)], [16 * 60, 65, 8 + Math.round(b * 12)]]
      : [[8 * 60 + 5, 35, 5 + Math.round(a * 6)], [17 * 60 + 40, 25, 4 + Math.round(b * 6)]];
    trajets.forEach(([m, duree, pct]) => evts.push({ t: j + m * MIN, type: 'trajet', duree, pct }));
    evts.push({ t: j + (23 * 60 + 30) * MIN, type: 'charge' });
  }
  evts.sort((x, y) => x.t - y.t);
  const curBat = parseFloat((states['sensor.voiture_batterie'] || {}).state);
  /* Les trajets après la dernière charge passée consomment ce qu'il faut pour finir sur la batterie du moment : la charge
   * remonte à 80 %, la journée redescend au chiffre affiché — sans décaler toute la semaine. */
  const derniere = evts.filter(e => e.type === 'charge' && e.t <= t1).pop();
  const apres = evts.filter(e => e.type === 'trajet' && e.t <= t1 && (!derniere || e.t > derniere.t));
  const somme = apres.reduce((x, e) => x + e.pct, 0);
  if (Number.isFinite(curBat) && somme > 0 && curBat <= 80) apres.forEach(e => { e.pct = e.pct * (80 - curBat) / somme; });
  // La simulation : niveau, compteur, état de charge et câble, aux seuls instants qui comptent.
  let pct = 72, km = 0, branche = true;
  const bat = [], odo = [], etat = [], cable = [];
  const poser = (t) => { bat.push([t, pct]); odo.push([t, km]); };
  const debut = evts.length ? evts[0].t - 3600000 : t0;
  poser(debut); etat.push([debut, 'stopped']); cable.push([debut, 'on']);
  evts.forEach(e => {
    if (e.type === 'trajet') {
      if (branche) { branche = false; cable.push([e.t - 5 * MIN, 'off']); etat.push([e.t - 5 * MIN, 'disconnected']); }
      const pas = 5, n = Math.max(1, Math.round(e.duree / pas)), dpct = e.pct / n;
      for (let i = 1; i <= n; i++) { pct = Math.max(5, pct - dpct); km += dpct * 4.4; poser(e.t + i * pas * MIN); }
      // Rentrée : le câble au retour du soir (après 17 h), pas au retour du matin.
      const retour = e.t + e.duree * MIN + 10 * MIN;
      if (new Date(retour).getHours() >= 17) { branche = true; cable.push([retour, 'on']); etat.push([retour, 'stopped']); }
    } else if (branche && pct < 80) {
      etat.push([e.t, 'charging']);
      let t = e.t;
      while (pct < 80) { t += 10 * MIN; pct = Math.min(80, pct + 9.5 / 6); poser(t); }
      etat.push([t, 'complete']);
    }
  });
  // Branchée depuis 140 minutes, comme la borne (`binary_sensor.borne_branchee`) : la fin de l'histoire rejoint l'état du moment.
  const finCable = String((states['binary_sensor.voiture_cable'] || {}).state || '');
  if (finCable === 'on' && (cable.filter(([t]) => t1 >= t).pop() || [0, 'on'])[1] !== 'on') {
    const t = t1 - 140 * MIN;
    cable.push([t, 'on']); etat.push([t, String((states['sensor.voiture_etat_de_charge'] || {}).state || 'stopped')]);
    cable.sort((x, y) => x[0] - y[0]); etat.sort((x, y) => x[0] - y[0]);
  }
  const finir = (serie, cur) => { const dernier = serie.filter(([t]) => t1 >= t).pop(); const ecart = dernier ? cur - dernier[1] : 0; return serie.map(([t, v]) => [t, v + ecart]); };
  const curKm = parseFloat((states['sensor.voiture_compteur'] || {}).state);
  const series = {
    'sensor.voiture_batterie': (Number.isFinite(curBat) ? finir(bat, curBat) : bat).map(([t, v]) => [t, String(Math.round(Math.min(100, Math.max(1, v))))]),
    'sensor.voiture_compteur': (Number.isFinite(curKm) ? finir(odo, curKm) : odo).map(([t, v]) => [t, String(Math.round(v * 10) / 10)]),
    'sensor.voiture_etat_de_charge': etat,
    'binary_sensor.voiture_cable': cable,
  };
  return ids.filter(id => series[id]).map(id => {
    const s = series[id];
    const avant = s.filter(([t]) => t0 >= t).pop() || s[0];
    const dans = s.filter(([t]) => t > t0 && t <= t1);
    return [{ entity_id: id, state: String(avant[1]), last_changed: new Date(t0).toISOString() }, ...dans.map(([t, v]) => ({ state: String(v), last_changed: new Date(t).toISOString() }))];
  });
}

/* La journée du purificateur (ADR 0387), au format de `history/period` : la qualité de l'air par demi-heure (sa maquette : bon la
 * nuit, moyen vers le soir, mauvais une heure, puis le niveau du moment), et le ventilateur — la nuit en Nuit, l'auto le matin,
 * l'arrêt la journée, l'auto le soir. Chaque liste porte son `entity_id` en tête, comme Home Assistant. */
const NIVEAUX_AIR_DEMO = ['excellent', 'good', 'moderate', 'poor', 'polluted'];
function historiquePurificateurDemo(ids, states) {
  const fin = Date.now(), debut = fin - 86400000;
  const listes = [];
  ids.forEach((id) => {
    if (id === 'sensor.salon_purificateur_qualite_air') {
      const motif = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 2, 2, 1, 1, 1, 0, 0, 0, 0, 0, 0];
      const actuel = Math.max(0, NIVEAUX_AIR_DEMO.indexOf(states[id] ? states[id].state : 'good'));
      for (let k = 0; k < 8; k++) { const i = motif.length - 8 + k; motif[i] = Math.round(motif[i] + (actuel - motif[i]) * (k + 1) / 8); }
      const l = motif.map((n, i) => ({ state: NIVEAUX_AIR_DEMO[n], last_changed: new Date(debut + i * 1800000).toISOString() }))
        .filter((p, i, a) => i === 0 || p.state !== a[i - 1].state);
      l[0].entity_id = id;
      listes.push(l);
    } else if (id.indexOf('fan.') === 0) {
      // Le salon passe par ses modes ; la chambre, qui n'en a pas, s'allume et s'éteint seulement.
      const modes = id === 'fan.salon_purificateur';
      const minuit = new Date(fin); minuit.setHours(0, 0, 0, 0);
      const pas = [[-90, 'on', 'sleep'], [420, 'on', 'auto'], [510, 'off', null], [1050, 'on', 'auto'], [1350, 'on', 'sleep']];
      const l = [];
      [-1, 0].forEach((j) => pas.forEach(([m, etat, mode]) => {
        const t = minuit.getTime() + j * 86400000 + m * 60000;
        if (t <= fin) l.push({ t, etat, mode });
      }));
      const vus = l.filter(x => x.t >= debut);
      const avant = l.filter(x => x.t < debut).pop();
      const points = (avant ? [{ ...avant, t: debut }] : []).concat(vus).map(x => ({ entity_id: id, state: x.etat, last_changed: new Date(x.t).toISOString(),
        attributes: { preset_mode: modes ? x.mode : null, percentage: null } }));
      listes.push(points);
    }
  });
  return listes;
}

/* Le planning des purificateurs (ADR 0387), comme le composant le tiendrait (`purificateurs.py`) : le salon suit sa semaine. */
const PURIF_PLANNING_DEMO = {};
function etatPurificateursDemo() {
  if (!PURIF_PLANNING_DEMO['fan.salon_purificateur']) {
    const semaine = [{ debut: 0, mode: 'nuit' }, { debut: 420, mode: 'auto' }, { debut: 510, mode: 'arret' }, { debut: 1050, mode: 'auto' }, { debut: 1350, mode: 'nuit' }];
    const weekend = [{ debut: 0, mode: 'nuit' }, { debut: 570, mode: 'auto' }, { debut: 1380, mode: 'nuit' }];
    PURIF_PLANNING_DEMO['fan.salon_purificateur'] = { actif: true, semaine: [0, 1, 2, 3, 4, 5, 6].map(j => (j < 5 ? semaine : weekend).map(x => ({ ...x }))) };
  }
  return { maintenant: Date.now() / 1000, purificateurs: JSON.parse(JSON.stringify(PURIF_PLANNING_DEMO)) };
}
function reglerPurificateurDemo(msg, states) {
  const id = msg && msg.entity_id;
  if (!id || !states[id]) return Promise.reject(refusDemo('purificateur_introuvable', 'purificateur introuvable'));
  const actuel = etatPurificateursDemo().purificateurs[id] || { actif: false, semaine: null };
  const semaine = Array.isArray(msg.semaine) && msg.semaine.length === 7 ? msg.semaine.map(j => j.map(x => ({ debut: x.debut, mode: x.mode }))) : actuel.semaine;
  if (!semaine) return Promise.reject(refusDemo('purificateur_semaine_vide', 'semaine vide'));
  PURIF_PLANNING_DEMO[id] = { actif: typeof msg.actif === 'boolean' ? msg.actif : actuel.actif, semaine };
  return Promise.resolve(etatPurificateursDemo());
}

/* Prévisions factices, au format du service `weather.get_forecasts` : une
 * journée qui se réchauffe puis retombe, et une semaine qui alterne. Chaque
 * heure porte son indice UV (chantier G4, A2) : 6 vers midi, 3 dès 9 h et
 * jusqu'à 17 h, 0 la nuit. `maintenant` : l'horloge, pour les tests. */
/* L'historique de la météo et de la foudre (lot E, ADR 0407) :
 *  - la pression de `weather.maison` sur trois heures, dans ses attributs comme Home Assistant la garde : elle monte de 3 hPa en
 *    trois heures (« En hausse sur 3 h », C14) ; sous l'orage, elle baisse de 6 hPa ;
 *  - le compteur de foudre de l'orage : 0, puis 2 il y a 30 minutes, puis 5 il y a 4 minutes (« il y a 4 min », M19). */
export function historiqueMeteoDemo(id, states, maintenant = Date.now()) {
  const st = states[id];
  if (!st) return [];
  const iso = (min) => new Date(maintenant - min * 60000).toISOString();
  if (id === FOUDRE_DEMO.compteur) return [[{ entity_id: id, state: '0', last_changed: iso(118) }, { state: '2', last_changed: iso(30) }, { state: '5', last_changed: iso(4) }]];
  const p = Number((st.attributes || {}).pressure);
  if (!Number.isFinite(p)) return [];
  const pas = st.state === 'lightning-rainy' ? 2 : -1;
  return [[200, 120, 60, 0].map((min, k) => ({ ...(k === 0 ? { entity_id: id } : {}), state: k === 3 ? st.state : 'partlycloudy',
    attributes: { ...st.attributes, pressure: Math.round((p + pas * (3 - k)) * 10) / 10 }, last_changed: iso(min), last_updated: iso(min) }))];
}

export function previsionsDemo(type, maintenant = Date.now(), orage = VARIANTE_METEO === 'orage') {
  const CONDS = ['partlycloudy', 'sunny', 'cloudy', 'rainy', 'partlycloudy', 'sunny', 'cloudy'];
  const out = [];
  if (type === 'daily') {
    for (let i = 0; i < 7; i++) {
      const d = new Date(maintenant); d.setDate(d.getDate() + i); d.setHours(12, 0, 0, 0);
      out.push({ datetime: d.toISOString(), condition: CONDS[i % CONDS.length],
        temperature: 26 - Math.round(Math.abs(Math.sin(i)) * 7), templow: 13 + Math.round(Math.cos(i) * 3),
        precipitation: i === 3 ? 4.2 : 0, precipitation_probability: i === 3 ? 70 : 10 });
    }
    return out;
  }
  for (let i = 1; i <= 12; i++) {
    const d = new Date(maintenant + i * 3600000);
    const h = d.getHours();
    // L'orage (lot E, ADR 0407, M10) : 7 mm dans les trois heures qui viennent.
    const pluie = orage && i <= 3;
    out.push({ datetime: d.toISOString(), condition: pluie ? (i === 1 ? 'lightning-rainy' : 'rainy') : h >= 20 || h <= 6 ? 'clear-night' : CONDS[i % CONDS.length],
      temperature: Math.round(19.5 + 6.5 * Math.sin((h - 10) / 24 * 2 * Math.PI)),
      precipitation: pluie ? [0, 3.4, 2.2, 1.4][i] : 0, precipitation_probability: pluie ? 90 : 5 * (i % 4),
      uv_index: h >= 8 && h <= 18 ? Math.round(6 * Math.sin((h - 7) / 12 * Math.PI)) : 0 });
  }
  return out;
}

/* La météo de la démo est celle de Météo-France (lot 5 du 31/10, D14, W1, W2 ; ADR 0309), avec ses capteurs, tels que l'intégration
 * les publie : les probabilités de pluie, de neige et de gel des prochaines heures, et la pluie de l'heure qui vient — l'état est
 * l'heure de la première tranche pluvieuse, `1_hour_forecast` la description de chaque tranche après `forecast_time_ref`. Une
 * averse faible dans 20 minutes, pour 25 minutes : la phrase du widget le dit. Le composant reconnaît ces capteurs à leur
 * identifiant stable ; l'index de la démo pose leur rôle (`METEO_FRANCE_DEMO`). */
export const METEO_FRANCE_DEMO = { 'sensor.meteo_maison_rain_chance': 'pluie', 'sensor.meteo_maison_snow_chance': 'neige',
  'sensor.meteo_maison_freeze_chance': 'gel', 'sensor.meteo_maison_next_rain': 'pluie_heure' };
export function capteursMeteoFranceDemo(maintenant = Date.now(), orage = VARIANTE_METEO === 'orage') {
  const ref = Math.floor(maintenant / 300000) * 300000;
  const TRANCHES = [0, 5, 10, 15, 20, 25, 35, 45, 55];
  // L'orage (`?demo&meteo=orage`, lot E, ADR 0407, C13) : une pluie forte maintenant, qui faiblit dans l'heure.
  const pluie = orage ? (m) => (m < 20 ? 'Pluie forte' : m < 45 ? 'Pluie modérée' : 'Pluie faible')
    : (m) => (m >= 20 && m < 45 ? (m === 25 ? 'Pluie modérée' : 'Pluie faible') : 'Temps sec');
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
  const chance = (nom, n, icone) => s(n, { friendly_name: 'Météo-France ' + nom, unit_of_measurement: '%', icon: icone });
  return {
    'sensor.meteo_maison_rain_chance': chance('Rain chance', 40, 'mdi:weather-rainy'),
    'sensor.meteo_maison_snow_chance': chance('Snow chance', 0, 'mdi:weather-snowy'),
    'sensor.meteo_maison_freeze_chance': chance('Freeze chance', 0, 'mdi:snowflake'),
    'sensor.meteo_maison_next_rain': s(iso(ref + (orage ? 0 : 20) * 60000), { friendly_name: 'Météo-France Next rain', device_class: 'timestamp', forecast_time_ref: iso(ref),
      '1_hour_forecast': Object.fromEntries(TRANCHES.map(m => [m + ' min', pluie(m)])) }),
  };
}

/* Interrupteurs sans fil : deux telecommandes, l'une deja reglee, l'autre a
 * decouvrir. Les noms de boutons sont ceux que zigbee2mqtt donne vraiment a un
 * variateur Hue et a un bouton IKEA — la demonstration ne doit pas apprendre
 * un vocabulaire qui n'existe pas. */
const INTER_AFF = {
  'z2m/Variateur Salon': {
    nom: etiquette('Variateur Salon'),
    source: 'z2m',
    actions: {
      on_press_release: [{ service: 'homeassistant.turn_on', data: { entity_id: 'light.salon' } }],
      off_press_release: [{ service: 'homeassistant.turn_off', data: { entity_id: 'light.salon' } }],
      up_press_release: [{ service: 'light.turn_on', data: { brightness_step_pct: 10, entity_id: 'light.salon' } }],
    },
  },
};
const INTER_DEPART = Date.now() / 1000;
// L'ecoute d'apprentissage de la demo : coupee au depart, comme le serveur.
const INTER_ECOUTE = { fin: 0 };
const interEcoute = () => {
  const reste = Math.max(0, Math.round((INTER_ECOUTE.fin - Date.now()) / 1000));
  return { active: reste > 0, reste };
};

function interDemo() {
  return {
    appareils: [
      {
        cle: 'z2m/Variateur Salon', source: 'z2m', nom: etiquette('Variateur Salon'),
        affectees: ['off_press_release', 'on_press_release', 'up_press_release'],
        vues: ['down_press_release', 'off_press_release', 'on_press_release', 'up_press_release'],
      },
      {
        cle: 'z2m/Bouton Cuisine', source: 'z2m', nom: etiquette('Bouton Cuisine'),
        affectees: [], vues: ['on', 'off', 'brightness_move_up'],
      },
    ],
    sources: { mqtt_present: true, z2m: true, zha: false, deconz: false },
    ecoute: interEcoute(),
    affectations: INTER_AFF,
    journal: [
      { cle: 'z2m/Bouton Cuisine', source: 'z2m', nom: etiquette('Bouton Cuisine'), action: 'on', ts: INTER_DEPART - 4 },
      { cle: 'z2m/Variateur Salon', source: 'z2m', nom: etiquette('Variateur Salon'), action: 'up_press_release', ts: INTER_DEPART - 26 },
      { cle: 'z2m/Variateur Salon', source: 'z2m', nom: etiquette('Variateur Salon'), action: 'on_press_release', ts: INTER_DEPART - 71 },
    ],
  };
}

function interAffecter(msg) {
  const enr = INTER_AFF[msg.cle] || { nom: msg.nom || msg.cle, source: 'z2m', actions: {} };
  if (msg.gestes && msg.gestes.length) enr.actions[msg.action] = msg.gestes;
  else delete enr.actions[msg.action];
  if (Object.keys(enr.actions).length) INTER_AFF[msg.cle] = enr;
  else delete INTER_AFF[msg.cle];
  return INTER_AFF;
}

/* Une ligne de journal telle que `regles.noter` l'écrit (ADR 0070) : un champ
 * composé se donne par ses PARTIES — `[[gabarit, args], …]` — et la ligne
 * garde, à côté du français rendu, le `g` que l'écran traduit. Écrits en
 * clair, « soleil à 225° », « mouvement : Entrée » ou « 3 min sans
 * mouvement » n'étaient la clé de rien : `tr` les rendait tels quels, en
 * français dans les sept langues, nom de pièce compris (relecture du 03/10).
 * Le français rendu compte aussi : la vue Veilles y lit le nom du capteur. */
function ligneJournal(champs) {
  const ligne = { ...champs };
  const g = {};
  ['quoi', 'motif', 'detail'].forEach((champ) => {
    if (!Array.isArray(champs[champ])) return;
    g[champ] = champs[champ];
    ligne[champ] = champs[champ].map(([gabarit, args]) => Object.keys(args)
      .reduce((texte, k) => texte.split('{' + k + '}').join(String(args[k])), gabarit)).join(' · ');
  });
  if (Object.keys(g).length) ligne.g = g;
  return ligne;
}

/* ── Les volets de la démo (chantier Volets, § 9) ─────────────────────────────
 *
 * Les quatre volets de sa maquette, à toute heure :
 *  - la cuisine à 60 %, déplacée à la main plusieurs fois cette semaine ;
 *  - le salon ouvert, façade sud-ouest, sa baie vitrée OUVERTE devant lui ;
 *    avant-hier, sa fermeture a attendu la baie (« Après fermeture : Baie
 *    vitrée ») ; ce soir, passé l'heure, elle attend encore ;
 *  - le bureau, nouveau, façade ouest, tenu à 30 % par la protection
 *    solaire — jusque vers 18:30, puis « quand le soleil quitte la façade »
 *    (`jusqu_a` à null : un cas du § 6.1) ; le soleil couché, plus rien ne
 *    le tient, un geste à la main l'a laissé à 30 % ; ses manœuvres de
 *    protection chaque après-midi ;
 *  - la chambre fermée, à ses heures à elle : +30 min, du lundi au vendredi.
 * Le soleil se lève à 07:47 et se couche à 20:24 AUJOURD'HUI ; les autres
 * jours glissent comme dans la maquette (+1,4 min et −1,8 min par jour).
 *
 * Les mouvements à venir se calculent avec le jumeau du serveur
 * (voletsplanning.js), sur ces heures du soleil ; l'histoire de la semaine —
 * historique et journal, qui se répondent — se bâtit une fois, à l'heure où
 * la démo s'installe, et finit sur la position de chaque volet. Un faux
 * moteur fait le reste (`installerDemo`). `maisonVoletsDemo` l'expose à
 * tests/demo_volets.test.mjs, son horloge réglée.
 */
const VOLETS_DEMO = ['cover.volet_cuisine', 'cover.volet_salon', 'cover.volet_bureau', 'cover.volet_chambre'];
/* Les autres volets — par leur classe, comme `_tous_les_covers()` au serveur
 * (audit du 19/10) : le store banne, le rideau sans position, le volet muet,
 * celui « façon Netatmo ». Ils ont leur état du § 6.1, sans histoire de la
 * semaine. Le garage et le portail n'en sont pas. */
const VOLETS_AUTRES_DEMO = ['cover.store_banne', 'cover.rideau_chambre', 'cover.volet_entree', 'cover.volet_sdb'];
/* Le volet « façon Netatmo » (§ 0 et § 5 de la conception) : son faux moteur ne
 * publie jamais `opening` ni `closing` (`moteurVolet`). */
const VOLETS_NETATMO_DEMO = new Set(['cover.volet_sdb']);
// Où en est chaque volet quand la démo s'installe (§ 9) ; l'histoire de la semaine y aboutit.
const POSITIONS_DEMO = { 'cover.volet_cuisine': 60, 'cover.volet_salon': 100, 'cover.volet_bureau': 30, 'cover.volet_chambre': 0 };
const MINUTE_MS = 60000;
const BAIE_DEMO = 'binary_sensor.baie_vitree';
const FACADE_BUREAU = 270;

/* L'horloge des volets : celle du navigateur ; `maisonVoletsDemo` la règle.
 * `DEPART_VOLETS` est l'heure où l'histoire s'arrête — l'installation. */
let horlogeVolets = () => Date.now();
let DEPART_VOLETS = null;
let HISTOIRE_VOLETS = null;
const departVolets = () => (DEPART_VOLETS == null ? (DEPART_VOLETS = horlogeVolets()) : DEPART_VOLETS);

/* Le jour `d` (0 : aujourd'hui) à l'horloge de la maison, à `h`:`m`. */
const aJour = (ref, d, h, m) => { const x = new Date(ref); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + d, h, m, 0, 0).getTime(); };

/** Le lever et le coucher du jour `d` : 07:47 et 20:24 aujourd'hui, +84 s et −108 s par jour. */
function soleilDuJour(ref, d) {
  return { lever: aJour(ref, d, 7, 47) + d * 84000, coucher: aJour(ref, d, 20, 24) - d * 108000 };
}

/** Le soleil à l'instant `t` : azimut et hauteur, cohérents avec ses heures. */
function soleilA(t) {
  const { lever, coucher } = soleilDuJour(t, 0);
  if (t >= lever && t <= coucher) {
    const f = (t - lever) / (coucher - lever);
    return { azimut: Math.round(105 + 150 * f), elevation: Math.round(32 * Math.sin(Math.PI * f) * 10) / 10, leve: true };
  }
  const veille = t < lever ? soleilDuJour(t, -1).coucher : coucher;
  const matin = t < lever ? lever : soleilDuJour(t, 1).lever;
  const f = (t - veille) / (matin - veille);
  return { azimut: Math.round(255 + 210 * f) % 360, elevation: Math.round(-12 * Math.sin(Math.PI * f) * 10) / 10, leve: false };
}

/** L'état `sun.sun` de la démo à l'instant `t`. */
function etatSoleilDemo(t) {
  const { lever, coucher } = soleilDuJour(t, 0);
  const p = soleilA(t);
  return s(p.leve ? 'above_horizon' : 'below_horizon', { friendly_name: 'Soleil', elevation: p.elevation, azimuth: p.azimut, rising: t < aJour(t, 0, 14, 5),
    next_rising: new Date(t < lever ? lever : soleilDuJour(t, 1).lever).toISOString(),
    next_setting: new Date(t < coucher ? coucher : soleilDuJour(t, 1).coucher).toISOString() });
}

/** `soleil_jours` (§ 6.1) : du lundi de la semaine à aujourd'hui + 7, à l'heure de la maison. */
function soleilJoursDemo(t) {
  const lundi = -((new Date(t).getDay() + 6) % 7);
  const jours = [];
  for (let d = lundi; d <= 7; d++) {
    const { lever, coucher } = soleilDuJour(t, d);
    jours.push({ date: isoCha(new Date(aJour(t, d, 12, 0))).slice(0, 10), lever: isoCha(new Date(lever)), coucher: isoCha(new Date(coucher)) });
  }
  return jours;
}

/* La configuration des volets : des entités qui existent. Paresseuse, et
 * remise à neuf par `maisonVoletsDemo` : une écriture d'un test ne déborde pas sur l'autre. */
let VOL_CFG_ = null;
const VOL_CFG = () => (VOL_CFG_ || (VOL_CFG_ = {
  planning: { actif: true, mode: 'auto', ouverture: { decalage: 30 }, fermeture: { decalage: 30 }, jours: [0, 1, 2, 3, 4, 5, 6],
    volets: { 'cover.volet_chambre': { perso: true, ouverture: 30, fermeture: null, jours_ouverture: [0, 1, 2, 3, 4] } } },
  velux: { actif: false },
  soleil: {
    actif: true, position: 30, elevation_min: 15, temp_min: 25,
    temp_entite: 'sensor.temperature_exterieure',
    volets: { 'cover.volet_salon': { orientation: 225, ouverture: 90 }, 'cover.volet_bureau': { orientation: FACADE_BUREAU, ouverture: 90 } },
  },
  vent: { actif: false, entite: '', seuil: 50 },
  baies: { actif: true, volets: { 'cover.volet_salon': BAIE_DEMO } },
}));

/**
 * L'histoire de la semaine, bâtie une fois : `{ mouvements, journal }`.
 * `mouvements` : `[{ id, t, pos }]`, dans l'ordre ; `journal` : les lignes
 * que le moteur aurait écrites, `cible` comprise, et `orientation` et
 * `dehors` sur celles de la protection (§ 6.4). Ce que la main a fait n'a pas
 * de ligne. Elle s'arrête à `depart` et finit, pour chaque volet, sur sa
 * position de la démo : au besoin, un dernier geste à la main.
 */
function histoireVolets(depart) {
  const mouvements = [];
  const journal = [];
  const bouger = (id, t, pos) => { if (t <= depart) mouvements.push({ id, t, pos }); };
  const noter = (t, champs) => { if (t <= depart) journal.push(ligneJournal({ detail: '', simule: false, ts: t / 1000, ...champs })); };
  const planifier = (t, quoi, ids, motif, cible) => {
    ids.forEach(id => bouger(id, t, cible));
    noter(t, { module: 'volets', regle: 'planning', quoi, cibles: ids, n: ids.length, motif: [[motif, { d: '+30' }]], cible });
  };
  const proteger = (t, dehors) => {
    bouger('cover.volet_bureau', t, 30);
    noter(t, { module: 'volets', regle: 'soleil', quoi: 'proteger', cibles: ['cover.volet_bureau'], n: 1, motif: [['soleil a {a}°', { a: soleilA(t).azimut }]],
      cible: 30, orientation: FACADE_BUREAU, dehors });
  };
  VOLETS_DEMO.forEach(id => mouvements.push({ id, t: aJour(depart, -8, 21, 0), pos: 0 }));
  for (let d = -7; d <= 0; d++) {
    const { lever, coucher } = soleilDuJour(depart, d);
    const ouvre = lever + 30 * MINUTE_MS, ferme = coucher + 30 * MINUTE_MS;
    const ouvree = (new Date(aJour(depart, d, 12, 0)).getDay() + 6) % 7 <= 4;
    /* Aujourd'hui, le soleil levé, la protection tient le bureau depuis 13:05 — ou depuis 40 min le matin, jamais
     * avant le lever : rien ne la relâche avant l'installation. Le soleil couché, la journée se raconte comme les
     * autres et finit par un geste à la main : la nuit, la protection ne monte aucun volet (relecture du 13/10, point 7). */
    const tient = d === 0 && soleilA(depart).leve;
    const tp = tient ? Math.max(lever, Math.min(aJour(depart, 0, 13, 5), depart - 40 * MINUTE_MS)) : aJour(depart, d, 13, 5);
    const bureau = !tient || ouvre < tp ? ['cover.volet_bureau'] : [];
    planifier(ouvre, 'ouvrir', ['cover.volet_cuisine', 'cover.volet_salon', ...bureau, ...(ouvree ? ['cover.volet_chambre'] : [])], 'lever du soleil {d} min', 100);
    proteger(tp, 26.4 - (d % 3) * 0.7);
    if (!tient) {
      bouger('cover.volet_bureau', aJour(depart, d, 18, 30), 100);
      noter(aJour(depart, d, 18, 30), { module: 'volets', regle: 'soleil', quoi: 'rouvrir', cibles: ['cover.volet_bureau'], n: 1, motif: 'soleil parti',
        cible: 100, orientation: FACADE_BUREAU, dehors: 23.8 });
    }
    // La cuisine, à la main : deux gestes à deux minutes (une manœuvre), puis un aller-retour.
    if (d === -4) { bouger('cover.volet_cuisine', aJour(depart, d, 14, 10), 40); bouger('cover.volet_cuisine', aJour(depart, d, 14, 12), 60); }
    if (d === -1) { bouger('cover.volet_cuisine', aJour(depart, d, 16, 45), 50); bouger('cover.volet_cuisine', aJour(depart, d, 17, 20), 100); }
    // Le salon : sa baie était ouverte à l'heure — avant-hier, et ce soir.
    const salon = d === -2 || d === 0 ? [] : ['cover.volet_salon'];
    planifier(ferme, 'fermer', ['cover.volet_cuisine', ...salon, ...(!tient ? ['cover.volet_bureau'] : []), 'cover.volet_chambre'], 'coucher du soleil {d} min', 0);
    if (d === -2) {
      const t = aJour(depart, d, 22, 40);
      bouger('cover.volet_salon', t, 0);
      noter(t, { module: 'volets', regle: 'rattrapage', quoi: 'fermer', cibles: ['cover.volet_salon'], n: 1, motif: 'baie refermee', cible: 0 });
    }
  }
  mouvements.sort((a, b) => a.t - b.t);
  // La fin de l'histoire : chaque volet sur sa position de la démo, au besoin d'un geste à la main.
  const avance = { 'cover.volet_cuisine': 25, 'cover.volet_salon': 15, 'cover.volet_bureau': 10, 'cover.volet_chambre': 50 };
  VOLETS_DEMO.forEach(id => {
    const dernier = mouvements.filter(m => m.id === id).pop();
    if (dernier.pos !== POSITIONS_DEMO[id]) mouvements.push({ id, t: Math.max(dernier.t + MINUTE_MS, depart - avance[id] * MINUTE_MS), pos: POSITIONS_DEMO[id] });
  });
  mouvements.sort((a, b) => a.t - b.t);
  journal.sort((a, b) => b.ts - a.ts);
  return { mouvements, journal };
}
const histoire = () => HISTOIRE_VOLETS || (HISTOIRE_VOLETS = histoireVolets(departVolets()));

/** L'historique d'un volet, au format de `history/period` : son état au début, puis chaque mouvement. */
function historiqueVoletDemo(id, t0, t1, states) {
  const st = states[id];
  if (!st) return [];
  const siens = histoire().mouvements.filter(m => m.id === id);
  const point = (t, pos) => ({ state: pos > 0 ? 'open' : 'closed', attributes: { ...st.attributes, current_position: pos },
    last_changed: new Date(t).toISOString(), last_updated: new Date(t).toISOString() });
  const avant = siens.filter(m => m.t <= t0).pop();
  const liste = [...(avant ? [point(t0, avant.pos)] : []), ...siens.filter(m => m.t > t0 && m.t <= t1).map(m => point(m.t, m.pos))];
  if (!liste.length) return [];
  liste[0].entity_id = id;
  return [liste];
}

/** `loggia/volets/manoeuvres` (§ 6.5) : les lignes du journal qui nomment ce volet, les plus récentes d'abord. */
function manoeuvresVoletsDemo(msg, states) {
  const id = msg && msg.entity_id;
  const depuis = Number(msg && msg.depuis);
  if (typeof id !== 'string' || !id || !Number.isFinite(depuis) || depuis < 0) return Promise.reject({ code: 'invalid_format', message: 'entity_id, depuis' });
  const tout = reglesDemo(states).journal;
  const lignes = tout.filter(l => l.ts >= depuis && ((Array.isArray(l.cibles) && l.cibles.includes(id)) || (typeof l.detail === 'string' && l.detail.split(/[^a-z0-9_.]/).includes(id))))
    .sort((a, b) => b.ts - a.ts).slice(0, 200);
  return Promise.resolve({ lignes, couvre_depuis: tout.length ? Math.min(...tout.map(l => l.ts)) : null });
}

/** `loggia/volets/etat`, les champs d'avant et ceux du § 6.1. */
function voletsDemo(states) {
  const t = horlogeVolets();
  const cfg = VOL_CFG();
  const plan = cfg.planning;
  const maintenant = isoCha(new Date(t));
  const jours = soleilJoursDemo(t);
  const p = soleilA(t);
  // Passé l'heure de la fermeture d'aujourd'hui, une baie ouverte la retient jusqu'au matin.
  const fermeAujourdhui = soleilDuJour(t, 0).coucher + 30 * MINUTE_MS;
  const finProtection = aJour(t, 0, 18, 30);
  // Le soleil couché, la protection ne tient rien (relecture du 13/10, point 7).
  const protege = p.leve && !!(cfg.soleil.actif && cfg.soleil.volets && cfg.soleil.volets['cover.volet_bureau']);
  const etatDe = (capteur) => {
    const b = states[capteur];
    return !b || b.state === 'unavailable' || b.state === 'unknown' ? 'muette' : b.state === 'on' ? 'ouverte' : 'fermee';
  };
  const capteurs = (cfg.baies && cfg.baies.volets) || {};
  const facades = (cfg.soleil && cfg.soleil.volets) || {};
  const volets = {};
  [...VOLETS_DEMO, ...VOLETS_AUTRES_DEMO].filter(id => states[id]).forEach(id => {
    volets[id] = {
      regle: regleDe(plan, id),
      a_venir: aVenir(plan, id, jours, maintenant),
      protection: id === 'cover.volet_bureau' && protege ? { jusqu_a: t < finProtection ? isoCha(new Date(finProtection)) : null, position: 100, orientation: FACADE_BUREAU } : null,
      abri: false,
      attente: capteurs[id] && cfg.baies.actif && etatDe(capteurs[id]) === 'ouverte' && t >= fermeAujourdhui && plan.actif
        ? { sens: 'fermer', motif: 'baie ouverte', expire: isoCha(new Date(soleilDuJour(t, 1).lever + 30 * MINUTE_MS)) } : null,
      porte: capteurs[id] ? { entite: capteurs[id], etat: etatDe(capteurs[id]) } : null,
      orientation: facades[id] && Number.isFinite(Number(facades[id].orientation)) ? ((Number(facades[id].orientation) % 360) + 360) % 360 : null,
      manoeuvre: null,
    };
  });
  // Plus de `prochains` (audit du 19/10) : le serveur ne le publie plus, l'écran lit `a_venir`.
  return {
    config: cfg,
    soleil: { azimut: p.azimut, elevation: p.elevation },
    abaisses: protege ? ['cover.volet_bureau'] : [],
    a_l_abri: false,
    journal: histoire().journal,
    maintenant,
    soleil_jours: jours,
    volets,
  };
}

function voletsPatch(patch) {
  Object.keys(patch || {}).forEach(section => {
    if (VOL_CFG()[section]) Object.assign(VOL_CFG()[section], patch[section]);
  });
  return VOL_CFG();
}

/**
 * La maison de la démo, son horloge réglée, pour tests/demo_volets.test.mjs :
 * l'état des volets, leur historique, leurs manœuvres, le journal des règles
 * et l'écriture de la configuration — une histoire et une configuration
 * neuves à chaque appel.
 */
export function maisonVoletsDemo({ quand = null } = {}) {
  const t = quand == null ? Date.now() : Number(quand);
  horlogeVolets = () => t;
  DEPART_VOLETS = t;
  HISTOIRE_VOLETS = null;
  VOL_CFG_ = null;
  const states = etatsInitiaux();
  return {
    states,
    etat: () => voletsDemo(states),
    historique: (id, jours) => historiqueDemo('history/period/' + new Date(t - jours * 86400000).toISOString() + '?filter_entity_id=' + encodeURIComponent(id)
      + '&end_time=' + encodeURIComponent(new Date(t).toISOString()) + '&significant_changes_only=0', states),
    manoeuvres: (msg) => manoeuvresVoletsDemo(msg, states),
    regles: () => reglesDemo(states),
    ecrire: (patch) => voletsPatch(patch),
  };
}

/* ── Les prises de la démo (chantier Prises, § 10) ────────────────────────────
 *
 * Les quatre prises de sa maquette « Cartes prises », à toute heure :
 *  - le NAS (Zephyr), PROTÉGÉ, vers 4 W ; sa sauvegarde de 02:00 à 02:45 vers
 *    23 W ; allumé depuis 41 jours (« le 2 sept. » un 13 octobre) ;
 *  - le PC du bureau (Atlas), de 95 à 165 W, allumé à 08:50 par le bouton de
 *    la prise — trente minutes avant l'heure de la démo si elle est plus
 *    matinale —, sa pause de midi vers 35 W ;
 *  - le lave-vaisselle, son cycle de 13:40 à 16:14 et ses deux pics à 1 950 W
 *    — fini vingt minutes avant la démo si elle est plus matinale, et alors il
 *    passe minuit si la démo s'ouvre dans la nuit ; trois jours plus tôt, le
 *    précédent ; « Prévenir à la fin du cycle » allumé ; 1,08 kWh, comme sa
 *    maquette, à quelque heure qu'on l'ouvre ;
 *  - le poêle, allumé à 06:30 par l'automatisation « Matin », muet depuis
 *    14:20 — une heure avant la démo si elle est plus matinale. Son nom ne dit
 *    pas ce qu'il est : son type est IMPOSÉ, « Radiateur » (P2).
 * Chacune a son appareil Zigbee (derrière le pont), son capteur de puissance
 * et son compteur d'énergie, leurs statistiques sur 5 min et à l'heure, et un
 * logbook avec ses contextes ; le minuteur de la démo note sa pose et coupe à
 * l'échéance. Le pont de Zigbee2MQTT et la sirène de l'alarme sont là : ni
 * l'un ni l'autre n'est une prise. `maisonPrisesDemo` l'expose à
 * tests/demo_prises.test.mjs, son horloge réglée. */
const PRISES_DEMO = ['switch.prise_nas_zephyr', 'switch.prise_pc_bureau_atlas', 'switch.prise_lave_vaisselle', 'switch.poele'];
const NOMS_PRISES_DEMO = { 'switch.prise_nas_zephyr': 'Prise NAS (Zephyr)', 'switch.prise_pc_bureau_atlas': 'Prise PC Bureau (Atlas)',
  'switch.prise_lave_vaisselle': 'Prise lave-vaisselle', 'switch.poele': 'Poêle' };
const PIECES_PRISES_DEMO = { 'switch.prise_nas_zephyr': 'bureau', 'switch.prise_pc_bureau_atlas': 'bureau', 'switch.prise_lave_vaisselle': 'cuisine', 'switch.poele': 'salon' };
/* Le type que le serveur devine de leur nom (son jumeau de `typeDePrise`, § 6.2) : écrit ici, pas
 * importé — prises.js est au démarrage, et un import de la démo le ferait sortir du boot dans un
 * morceau partagé, que le démarrage chargerait quand même (tests/demo_prises.test.mjs les compare). */
const DEVINES_DEMO = { 'switch.prise_nas_zephyr': 'nas', 'switch.prise_pc_bureau_atlas': 'pc', 'switch.prise_lave_vaisselle': 'lv', 'switch.poele': 'prise' };
// Ce que chaque compteur affiche (sa maquette, `total`).
const TOTAUX_PRISES_DEMO = { 'switch.prise_nas_zephyr': 212.6, 'switch.prise_pc_bureau_atlas': 846.1, 'switch.prise_lave_vaisselle': 507.3, 'switch.poele': 391.4 };
const PONT_DEMO = 'switch.zigbee2mqtt_bridge_permit_join';
const SIRENE_SWITCH_DEMO = 'switch.alarme_sirene_siren_on';
/** Les capteurs d'une prise de la démo : `sensor.<nom>_power` et `_energy`, comme Zigbee2MQTT les nomme. */
const capteursPriseDemo = (id) => ({ power: 'sensor.' + id.slice(7) + '_power', energy: 'sensor.' + id.slice(7) + '_energy' });
/** La prise d'un de ses capteurs, ou null. */
const priseDuCapteurDemo = (id) => PRISES_DEMO.find(p => id === capteursPriseDemo(p).power || id === capteursPriseDemo(p).energy) || null;
/** L'appareil d'une prise de la démo (son interrupteur et ses deux capteurs), ou de la sirène de l'alarme ; null sinon. */
const appareilPriseDemo = (id) => (id === SIRENE_SWITCH_DEMO ? 'alarme_sirene'
  : (PRISES_DEMO.includes(id) ? 'prise_' + id.slice(7) : priseDuCapteurDemo(id) ? 'prise_' + priseDuCapteurDemo(id).slice(7) : null));
/* Le modèle que Zigbee2MQTT donne à son pont : un nom d'intégration, qui ne se traduit pas — c'est à lui que Loggia le reconnaît. */
const MODELE_PONT_DEMO = 'Bridge';
const CINQ_MIN_MS = 5 * MINUTE_MS;

/* L'horloge des prises : celle du navigateur ; `maisonPrisesDemo` la règle. */
let horlogePrises = () => Date.now();
/* L'histoire d'AUJOURD'HUI, fixée UNE fois (relecture des tâches 1 à 6, point 2 ; tâche 12 bis — B8) : à la
 * première lecture du jour, et gardée telle quelle. Recalculée à chaque lecture, elle suivait l'horloge — les
 * heures de la maquette ramenées avant « maintenant » —, et une démo ouverte avant 16:34 faisait avancer
 * « Terminé à » d'une minute à chaque relecture. `jour` (minuit) → son histoire : une démo laissée ouverte passé
 * minuit fixe celle du jour qui commence, et garde celle de la veille. */
const HISTOIRES_PRISES = new Map();
/* La configuration (§ 6.1) : le NAS protégé, le poêle IMPOSÉ en radiateur, le lave-vaisselle qui prévient. */
let PRI_CFG_ = null;
const PRI_CFG = () => (PRI_CFG_ || (PRI_CFG_ = { protegees: ['switch.prise_nas_zephyr'], types: { 'switch.poele': 'radia' }, prevenir: { 'switch.prise_lave_vaisselle': true } }));
/* Ce que la session ajoute à l'histoire : les gestes sur une prise (le logbook, `context_user_id`
 * du compte de la démo), et les lignes du minuteur (le journal de Loggia). */
const PRISES_GESTES = [];
const PRISES_JOURNAL = [];

/* Le cycle du lave-vaisselle : 154 minutes, de son début à sa fin — le prélavage, le premier pic à 1 950 W, le
 * lavage, le second pic, le séchage. Le lavage tient à 66 W : le cycle fait 1,079 kWh, « 1,08 » comme sa
 * maquette (à 62 W il en faisait 1,074 — « 1,07 »). La puissance se lit à `m` minutes DU DÉBUT du cycle, jamais
 * à l'heure du jour : un cycle qui passe minuit garde sa forme entière. */
const DUREE_CYCLE_LV = 154;
const puissanceCycleLv = (m) => (m < 0 || m >= DUREE_CYCLE_LV ? 0 : m < 15 ? 38 : m < 35 ? 1950 : m < 115 ? 66 : m < 125 ? 1950 : 14);

/**
 * L'histoire d'une journée : les heures de sa maquette, ramenées avant `t`
 * quand la démo s'ouvre plus tôt. `t` est l'heure de la démo pour aujourd'hui,
 * la fin de la journée pour un jour passé (`passe`) : un jour passé suit les
 * heures de la maquette, et le lave-vaisselle n'y tourne qu'un jour sur trois.
 */
function histoirePrises(t, passe = false) {
  const avant = (h, m, recul) => (passe ? aJour(t, 0, h, m) : Math.min(aJour(t, 0, h, m), t - recul * MINUTE_MS));
  // `prises=soir` (usage étape 11) : le lave-vaisselle d'aujourd'hui tourne le soir, en heures pleines — le conseil qui le dit.
  const finLv = !passe && VARIANTE_PRISES === 'soir' ? avant(20, 40, 20) : avant(16, 14, 20);
  const muet = passe ? Infinity : avant(14, 20, 60);
  const jour = Math.round(aJour(t, 0, 12, 0) / 86400000);
  return {
    nas: aJour(t, -41, 9, 0), sauvegarde: [aJour(t, 0, 2, 0), aJour(t, 0, 2, 45)],
    pc: avant(8, 50, 30),
    lv: !passe || jour % 3 === 0 ? [finLv - DUREE_CYCLE_LV * MINUTE_MS, finLv] : null,
    poele: [Math.min(aJour(t, 0, 6, 30), muet - 120 * MINUTE_MS), muet],
  };
}
/** L'histoire d'aujourd'hui, fixée à la première lecture du jour (voir `HISTOIRES_PRISES`). */
function histoireAujourdhui() {
  const t = horlogePrises();
  const jour = aJour(t, 0, 0, 0);
  if (!HISTOIRES_PRISES.has(jour)) HISTOIRES_PRISES.set(jour, histoirePrises(t));
  return HISTOIRES_PRISES.get(jour);
}
/** L'histoire du jour de l'instant `x`, à l'horloge des prises : celle qu'on a fixée, sinon celle des jours passés. */
function histoireDuJour(x) {
  const jour = aJour(x, 0, 0, 0);
  if (jour === aJour(horlogePrises(), 0, 0, 0)) return histoireAujourdhui();
  return HISTOIRES_PRISES.get(jour) || histoirePrises(aJour(x, 0, 23, 59), true);
}
/* Un aléa stable par tranche de 5 minutes : la courbe ne scintille pas d'une lecture à l'autre. */
const aleaPrise = (x, graine) => hasardStable(Math.floor(x / CINQ_MIN_MS) * 31 + graine);

/** Le cycle du lave-vaisselle qui couvre l'instant `x`, ou null : celui de son jour, ou — avant minuit — celui du
 * jour qui vient, commencé la veille au soir (une démo ouverte à 00:30 : de 21:36 à 00:10). Chaque jour a l'histoire
 * du sien, et un instant d'avant minuit ne se lit pas dans l'histoire d'hier : elle ne connaît pas ce cycle-là. */
function cycleLvA(x) {
  for (const d of [0, 1]) {
    const lv = histoireDuJour(aJour(x, d, 12, 0)).lv;
    if (lv && x >= lv[0] && x < lv[1]) return lv;
  }
  return null;
}

/** La puissance d'une prise à l'instant `x` (W), ou null quand elle est muette. */
function wattsPriseDemo(id, x, H = histoireDuJour(x)) {
  if (id === 'switch.prise_nas_zephyr') return x >= H.sauvegarde[0] && x < H.sauvegarde[1] ? 21 + 4 * aleaPrise(x, 1) : 3.4 + 1.4 * aleaPrise(x, 1);
  if (id === 'switch.prise_pc_bureau_atlas') {
    if (x < H.pc) return 0;
    const h = new Date(x).getHours() + new Date(x).getMinutes() / 60;
    return h >= 12.5 && h < 13.5 ? 32 + 6 * aleaPrise(x, 2) : 95 + 70 * aleaPrise(x, 2);
  }
  // Le cycle qui couvre `x`, même commencé la veille au soir : sa puissance se lit à ses minutes à lui, pas dans l'histoire du jour de `x`.
  if (id === 'switch.prise_lave_vaisselle') {
    const lv = cycleLvA(x);
    return lv ? puissanceCycleLv((x - lv[0]) / MINUTE_MS) : 0;
  }
  if (id === 'switch.poele') {
    if (x >= H.poele[1]) return null;
    if (x < H.poele[0]) return 0;
    return x < H.poele[0] + 45 * MINUTE_MS ? 310 : 38 + 10 * aleaPrise(x, 4);
  }
  return null;
}

/** L'énergie d'une prise entre deux instants (kWh), par tranches de 5 minutes — ce que son compteur compte. */
function kwhPriseDemo(id, t0, t1) {
  let wh = 0;
  for (let x = t0; x < t1; x += CINQ_MIN_MS) {
    const w = wattsPriseDemo(id, x + CINQ_MIN_MS / 2);
    if (w != null) wh += w * Math.min(CINQ_MIN_MS, t1 - x) / 3600000;
  }
  return Math.round(wh) / 1000;
}

/** Les états des prises de la démo, de leurs capteurs, du pont et de la sirène, à l'horloge des prises. */
function etatsPrisesDemo() {
  const t = horlogePrises();
  const H = histoireAujourdhui();
  const depuis = (x) => new Date(x).toISOString();
  const etat = (state, attributs, x) => ({ ...s(state, attributs), last_changed: depuis(x), last_updated: depuis(x) });
  const allumee = { 'switch.prise_nas_zephyr': H.nas, 'switch.prise_pc_bureau_atlas': H.pc, 'switch.prise_lave_vaisselle': aJour(t, -15, 19, 5), 'switch.poele': H.poele[1] };
  const out = {};
  PRISES_DEMO.forEach(id => {
    const muet = id === 'switch.poele';
    const nom = NOMS_PRISES_DEMO[id];
    const w = wattsPriseDemo(id, t, H);
    out[id] = etat(muet ? 'unavailable' : 'on', { friendly_name: nom }, allumee[id]);
    out[capteursPriseDemo(id).power] = etat(muet ? 'unavailable' : String(Math.round(w * 10) / 10), { friendly_name: etiquette(nom) + ' ' + etiquette('Puissance'),
      device_class: 'power', state_class: 'measurement', unit_of_measurement: 'W' }, muet ? H.poele[1] : t);
    out[capteursPriseDemo(id).energy] = etat(muet ? 'unavailable' : String(TOTAUX_PRISES_DEMO[id]), { friendly_name: etiquette(nom) + ' ' + etiquette('Énergie'),
      device_class: 'energy', state_class: 'total_increasing', unit_of_measurement: 'kWh' }, muet ? H.poele[1] : t);
  });
  out[PONT_DEMO] = s('off', { friendly_name: 'Zigbee2MQTT Bridge Permit join', icon: 'mdi:human-greeting-proximity' });
  out[SIRENE_SWITCH_DEMO] = s('off', { friendly_name: 'Alarme sirène Siren on' });
  return out;
}

/** Les cycles du lave-vaisselle des sept derniers jours (§ 6.1), du plus ancien au plus récent (le contrat du plan 1).
 * Les kWh sont ceux du cycle ENTIER, minuit franchi ou non : `kwhPriseDemo` lit sa puissance dans le cycle, pas dans le jour. */
function cyclesLvDemo(t) {
  const out = [];
  for (let d = -7; d <= 0; d++) {
    const H = histoireDuJour(aJour(t, d, 12, 0));
    if (!H.lv || H.lv[1] > t) continue;
    out.push({ debut: isoCha(new Date(H.lv[0])), fin: isoCha(new Date(H.lv[1])), kwh: kwhPriseDemo('switch.prise_lave_vaisselle', H.lv[0], H.lv[1]) });
  }
  return out;
}

/* Les lignes du journal des cycles du lave-vaisselle (le contrat du plan 1) :
 * « cycle démarré » une minute après le début, « cycle terminé » dix minutes
 * après la baisse — l'instant RÉEL dans leurs parties (`ts`, en secondes), et
 * les kWh à part, trois décimales au plus. */
function journalCyclesDemo() {
  const t = horlogePrises();
  const id = 'switch.prise_lave_vaisselle';
  const hm = (ms) => new Date(ms).toTimeString().slice(0, 5);
  return cyclesLvDemo(t).flatMap(c => {
    const a = Date.parse(c.debut), b = Date.parse(c.fin);
    const lignes = [ligneJournal({ module: 'prises', regle: 'cycle', quoi: 'cycle démarré', cibles: [id], n: 1, motif: [['à {h}', { h: hm(a), ts: Math.round(a / 1000) }]], detail: '', simule: false, ts: a / 1000 + 60 })];
    if (b + 600000 <= t) {
      lignes.push(ligneJournal({ module: 'prises', regle: 'cycle', quoi: 'cycle terminé', cibles: [id], n: 1, detail: '', simule: false, ts: b / 1000 + 600,
        motif: [['à {h}', { h: hm(b), ts: Math.round(b / 1000) }], ['{kwh} kWh', { kwh: Math.round(c.kwh * 1000) / 1000 }]] }));
    }
    return lignes;
  });
}

/** `loggia/prises/etat` (§ 6.1) : la configuration, et pour chaque prise son type, sa protection, son alerte, ses cycles. */
function prisesDemo() {
  const t = horlogePrises();
  const cfg = PRI_CFG();
  const prises = {};
  PRISES_DEMO.forEach(id => {
    const impose = (cfg.types && cfg.types[id]) || null;
    const type = impose || DEVINES_DEMO[id];
    // `suivi` (audit du 19/10) : le serveur suit le cycle de l'électroménager qui mesure — toutes les prises de la démo mesurent.
    prises[id] = { type, impose: !!impose, protegee: (cfg.protegees || []).includes(id), prevenir: !!(cfg.prevenir && cfg.prevenir[id]),
      suivi: ['lv', 'll', 'sl'].includes(type), cycle: null, cycles: id === 'switch.prise_lave_vaisselle' ? cyclesLvDemo(t) : [] };
  });
  return { maintenant: isoCha(new Date(t)), config: JSON.parse(JSON.stringify(cfg)), prises, notifier: true };
}

/** `loggia/prises/config` (le contrat du plan 1) : `protegees` arrive ENTIÈRE et remplace la liste ;
 * `types` et `prevenir` se posent prise par prise — un type `null` rend la prise à son nom, `false` coupe. */
function prisesPatch(patch) {
  const cfg = PRI_CFG();
  if (patch && Array.isArray(patch.protegees)) cfg.protegees = [...new Set(patch.protegees)].sort();
  for (const [id, t] of Object.entries((patch && patch.types) || {})) { if (t) cfg.types[id] = t; else delete cfg.types[id]; }
  for (const [id, v] of Object.entries((patch && patch.prevenir) || {})) { if (v) cfg.prevenir[id] = true; else delete cfg.prevenir[id]; }
  return JSON.parse(JSON.stringify(cfg));
}

/**
 * Les statistiques d'un capteur de prise, au format de
 * `recorder/statistics_during_period` : des tranches de 5 min ou d'une heure,
 * jamais celle en cours ; `mean` pour une puissance (W), `change` pour un
 * compteur (kWh). Une tranche où la prise était muette n'existe pas.
 */
function statsPriseDemo(id, msg) {
  const prise = priseDuCapteurDemo(id);
  const pas = msg.period === '5minute' ? CINQ_MIN_MS : msg.period === 'hour' ? 3600000 : 0;
  const t0 = Date.parse(msg.start_time);
  if (!prise || !pas || isNaN(t0)) return [];
  const t1 = Math.min(horlogePrises(), msg.end_time ? Date.parse(msg.end_time) : Infinity);
  const energie = id === capteursPriseDemo(prise).energy;
  const lignes = [];
  for (let debut = Math.ceil(t0 / pas) * pas; debut + pas <= t1; debut += pas) {
    let wh = 0, duree = 0;
    for (let x = debut; x < debut + pas; x += CINQ_MIN_MS) {
      const w = wattsPriseDemo(prise, x + CINQ_MIN_MS / 2);
      if (w == null) continue;
      wh += w * CINQ_MIN_MS / 3600000;
      duree += CINQ_MIN_MS;
    }
    if (!duree) continue;
    // Le compteur compte au dixième de Wh : arrondi au Wh, chaque tranche de 5 minutes à 66 W (5,5 Wh) montait à 6 et le jour
    // dépassait de 8 Wh le cycle qui l'a consommé (« 1,09 » contre « 1,08 »).
    lignes.push(energie ? { start: debut, end: debut + pas, change: Math.round(wh * 10) / 10000 } : { start: debut, end: debut + pas, mean: Math.round(wh * 3600000 / duree * 10) / 10 });
  }
  return lignes;
}

/* Le journal de toute la maison (lot E, ADR 0407, C7) : `logbook/get_events` sans `entity_ids`, la feuille « Journal de la journée ».
 * Ce que la maison a vécu depuis le matin — l'alarme désarmée, la porte, Léa rentrée, la porte du garage, la sonnette deux fois —,
 * plus le journal des prises ; une mise à jour y passe aussi, comme chez Home Assistant, et l'écran l'écarte. */
export function journalMaisonDemo(msg, states) {
  const t = Date.now();
  const debut = Date.parse(msg && msg.start_time) || 0;
  const nom = (id) => (states[id] && states[id].attributes ? states[id].attributes.friendly_name : id);
  const ev = (min, id, state) => ({ when: (t - min * 60000) / 1000, entity_id: id, state: state == null ? new Date(t - min * 60000).toISOString() : state, name: nom(id) });
  const alex = states['person.alex'] ? states['person.alex'].state : 'not_home';
  const evts = [
    ev(4, 'event.camera_entree_sonnette'), ev(6, 'event.camera_entree_sonnette'),
    ev(95, 'cover.porte_garage', 'closed'), ev(98, 'cover.porte_garage', 'open'),
    ev(128, 'lock.porte_entree', 'locked'), ev(130, 'person.lea', 'home'), ev(131, 'binary_sensor.porte_entree', 'off'),
    ev(131.5, 'binary_sensor.porte_entree', 'on'), ev(132, 'lock.porte_entree', 'unlocked'), ev(133, 'alarm_control_panel.maison', 'disarmed'),
    ev(400, 'person.alex', alex), ev(410, 'update.esphome_update', 'on'),
  ].filter(e => states[e.entity_id] && e.when * 1000 >= debut && e.when * 1000 <= t);
  return [...logbookPrisesDemo({ start_time: msg && msg.start_time }, states), ...evts].sort((a, b) => a.when - b.when);
}

/** `logbook/get_events` : ce que le logbook dit des prises depuis `start_time`, contextes compris, dans l'ordre du temps. */
function logbookPrisesDemo(msg, states) {
  const t = horlogePrises();
  const H = histoireAujourdhui();
  const nom = (id) => (states[id] && states[id].attributes ? states[id].attributes.friendly_name : id);
  const debut = Date.parse(msg && msg.start_time) || 0;
  const ids = Array.isArray(msg && msg.entity_ids) ? msg.entity_ids : null;
  const evts = [
    // Le PC : allumé au bouton de la prise — aucun contexte.
    { when: H.pc / 1000, entity_id: 'switch.prise_pc_bureau_atlas', state: 'on', name: nom('switch.prise_pc_bureau_atlas') },
    // Le poêle : allumé par l'automatisation « Matin », puis muet.
    { when: H.poele[0] / 1000, entity_id: 'switch.poele', state: 'on', name: nom('switch.poele'), context_id: 'demo-matin', context_event_type: 'automation_triggered',
      context_domain: 'automation', context_name: etiquette('Matin'), context_entity_id: 'automation.matin' },
    { when: H.poele[1] / 1000, entity_id: 'switch.poele', state: 'unavailable', name: nom('switch.poele') },
    ...PRISES_GESTES,
  ];
  return evts.filter(e => e.when * 1000 >= debut && e.when * 1000 <= t && (!ids || ids.includes(e.entity_id))).sort((a, b) => a.when - b.when);
}

/**
 * La maison de la démo, son horloge des prises réglée, pour
 * tests/demo_prises.test.mjs : les états, l'index, l'état du § 6.1, les
 * statistiques, le logbook, l'écriture de la configuration — une
 * configuration et une histoire neuves à chaque appel. L'histoire d'aujourd'hui
 * est fixée à la première lecture (ici, aussitôt) ; `avancer(ms)` fait passer le
 * temps SANS la refaire, comme une démo restée ouverte : le test relit, et vérifie
 * que « Terminé à » n'a pas bougé.
 */
export function maisonPrisesDemo({ quand = null } = {}) {
  let t = quand == null ? Date.now() : Number(quand);
  horlogePrises = () => t;
  PRI_CFG_ = null;
  HISTOIRES_PRISES.clear();
  PRISES_GESTES.length = 0;
  PRISES_JOURNAL.length = 0;
  const states = etatsInitiaux();
  return {
    states,
    avancer: (ms) => { t += Number(ms) || 0; },
    index: () => indexDemo(states),
    etat: () => prisesDemo(),
    statistiques: (msg) => statistiquesDemo(msg),
    logbook: (msg) => logbookPrisesDemo(msg, states),
    ecrire: (patch) => ({ config: prisesPatch(patch), etat: prisesDemo() }),
  };
}

/* ── Les lumières de la démo (chantier Lumières, § 9) ─────────────────────────
 *
 * Les six lampes de sa maquette « Cartes lumières », à toute heure :
 *  - le Plafonnier Bureau, un variateur, allumé à 18:05 à l'interrupteur, à 100 % ;
 *  - l'Ampoule Chambre, en blanc réglable : 45 %, 2 700 K, allumée à 20:10 depuis
 *    Loggia, un minuteur jusqu'à 21:10 ;
 *  - le Plafonnier Chambre, éteint à 07:50 — son dernier niveau, 80 % ;
 *  - la Veilleuse Chambre Lino, en couleur : violet (275°), 15 %, allumée à 20:30
 *    par l'automatisation « Coucher de Lino » — la veilleuse de la règle Nuit ;
 *  - le Plafonnier Cuisine, éteint ;
 *  - l'Applique Extérieur, tout ou rien — un switch déclaré lumière, comme chez
 *    lui —, allumée à 20:24 par l'automatisation « Coucher du soleil ».
 * Leurs journées sont celles de la maquette, vue à 20:40 ; à toute autre heure, la
 * démo les décale TOUTES d'autant, ses 20:40 à l'heure de la démo : la même
 * scène, le minuteur de l'ampoule compris — la nuit, une lampe allumée « depuis
 * hier ». (Gardées à leurs heures après 20:40, le minuteur aurait éteint
 * l'ampoule à 21:10, et la scène se serait défaite.) L'histoire d'aujourd'hui est fixée à
 * la première lecture du jour (`HISTOIRES_LUMIERES`, la leçon de la démo des
 * prises) : une démo restée ouverte ne la refait pas. Le salon, l'entrée et la
 * salle de bain gardent leurs lampes : la pièce du salon, l'interrupteur sans fil
 * et la règle Nuit s'en servent.
 * Le faux serveur répond au carnet (`loggia/lumieres/etat`,
 * `loggia/lumieres/journal`, § 6.2) d'après cette histoire et les gestes de la
 * session ; il applique la luminosité, le blanc et la couleur
 * (`gesteLumiereDemo`), et son minuteur éteint aussi les lumières.
 * `maisonLumieresDemo` l'expose à tests/demo_lumieres.test.mjs, son horloge réglée. */
const LUMIERES_DEMO = ['light.bureau', 'light.ampoule_chambre', 'light.chambre', 'light.veilleuse_chambre_lino', 'light.cuisine', 'switch.applique_exterieur', 'light.ruban_chambre'];
/* Une lumière de la démo, celles du salon, de l'entrée et de la salle de bain comprises. */
const lampeDemo = (id) => String(id).indexOf('light.') === 0 || LUMIERES_DEMO.includes(id);
/* Leur pièce : les trois plafonniers sont déjà dans la leur ; l'applique, faute de jardin, à l'entrée. */
/* La chambre porte le cas de la bibliothèque des ambiances sans script (ADR 0304) : une lampe à blanc réglable (l'ampoule), un
 * variateur (le plafonnier), une lampe COULEUR (le ruban, en `hs`, qui sait fondre) — et la veilleuse, que l'ambiance épargne. */
const PIECES_LUMIERES_DEMO = { 'light.ampoule_chambre': 'chambre', 'light.veilleuse_chambre_lino': 'chambre', 'switch.applique_exterieur': 'entree', 'light.ruban_chambre': 'chambre' };
/* Ce que chaque lampe sait faire : ses modes, les bornes de son blanc, et la couleur qu'elle a allumée. */
const LAMPES_DEMO = {
  'light.bureau': { modes: ['brightness'], allumee: { color_mode: 'brightness' } },
  'light.ampoule_chambre': { modes: ['color_temp'], min: 2200, max: 6500, allumee: { color_mode: 'color_temp', color_temp_kelvin: 2700 } },
  'light.chambre': { modes: ['brightness'], allumee: { color_mode: 'brightness' } },
  'light.veilleuse_chambre_lino': { modes: ['color_temp', 'xy'], min: 2000, max: 6535, allumee: { color_mode: 'xy', hs_color: [275, 100], rgb_color: [149, 0, 255] } },
  'light.cuisine': { modes: ['brightness'], allumee: { color_mode: 'brightness' } },
  'switch.applique_exterieur': { modes: null, allumee: {} },
  'light.ruban_chambre': { modes: ['hs'], features: 32, allumee: { color_mode: 'hs', hs_color: [330, 70], rgb_color: [255, 77, 166] } },
};
const nomLampeDemo = (id) => ({
  'light.bureau': etiquette('Plafonnier') + ' ' + lieu('Bureau'), 'light.ampoule_chambre': etiquette('Ampoule') + ' ' + lieu('Chambre'),
  'light.chambre': etiquette('Plafonnier') + ' ' + lieu('Chambre'), 'light.veilleuse_chambre_lino': etiquette('Veilleuse') + ' ' + lieu('Chambre') + ' Lino',
  'light.cuisine': etiquette('Plafonnier') + ' ' + lieu('Cuisine'), 'switch.applique_exterieur': etiquette('Applique Extérieur'),
  'light.ruban_chambre': etiquette('Ruban LED') + ' ' + lieu('Chambre'),
})[id];
/* La journée de chaque lampe, celle de sa maquette : [heure, état, luminosité, qui, automatisation]. `qui` :
 * `inter`, l'interrupteur mural (aucun contexte) ; `loggia`, le compte de la démo ; `auto`, une automatisation. */
const JOURNEES_LUMIERES = {
  'light.bureau': [['08:55', 'on', 100, 'inter'], ['12:10', 'off', null, 'inter'], ['18:05', 'on', 100, 'inter']],
  'light.ampoule_chambre': [['07:05', 'on', 30, 'auto', 'Réveil'], ['07:40', 'off', null, 'loggia'], ['20:10', 'on', 45, 'loggia']],
  'light.chambre': [['07:20', 'on', 80, 'inter'], ['07:50', 'off', null, 'inter']],
  /* La veilleuse : allumée à la main au réveil de Lino, éteinte par la règle Nuit une heure plus tard en un fondu de 5 min —
   * ses paliers et son extinction arrivent sans contexte, après la ligne de Loggia (§ 8) —, rallumée au coucher. */
  'light.veilleuse_chambre_lino': [['05:50', 'on', 15, 'inter'], ['06:51', 'on', 9, 'inter'], ['06:53', 'on', 4, 'inter'], ['06:55', 'off', null, 'inter'],
    ['20:30', 'on', 15, 'auto', 'Coucher de Lino']],
  'light.cuisine': [['07:15', 'on', 100, 'inter'], ['08:20', 'off', null, 'inter'], ['19:05', 'on', 100, 'inter'], ['20:20', 'off', null, 'inter']],
  'switch.applique_exterieur': [['20:24', 'on', null, 'auto', 'Coucher du soleil']],
  // Le ruban ne s'est pas allumé aujourd'hui : une ambiance des Scènes le montre en couleur.
  'light.ruban_chambre': [],
};
// Le minuteur de l'ampoule : posé depuis Loggia quelques secondes après l'avoir allumée, pour une heure.
const MINUTEUR_LUMIERE_DEMO = { id: 'light.ampoule_chambre', heure: [20, 10], minutes: 60 };
// La ligne de la règle Nuit qui éteint la veilleuse, une heure après son allumage à la main (§ 8).
const VEILLEUSE_ETEINTE_DEMO = [6, 50];

/* L'horloge des lumières : celle du navigateur ; `maisonLumieresDemo` la règle. */
let horlogeLumieres = () => Date.now();
const HISTOIRES_LUMIERES = new Map();
/* Ce que la session ajoute : les gestes sur une lampe, au carnet (§ 6.2), avec leur réglage. */
const LUMIERES_GESTES = [];
/* `niveau_a` du serveur (lumieres_calcul.py) : l'instant où le niveau d'une lampe a été noté pour la dernière fois, en secondes —
 * son allumage, ou son dernier réglage. Un réglage qui le suit à moins de 30 s se fond dans la note ; une extinction l'efface. */
const NIVEAUX_LUMIERES = new Map();
const FONDRE_S = 30;

/** La journée d'aujourd'hui : celle de sa maquette, décalée tout entière pour que ses 20:40 soient `t`. */
function histoireLumieres(t) {
  const decalage = t - aJour(t, 0, 20, 40);
  const quand = ([h, m]) => (aJour(t, 0, h, m) + decalage) / 1000;
  const evenements = [];
  for (const id of LUMIERES_DEMO) {
    // La note d'avant la fenêtre (le contrat du plan 1) : éteinte l'avant-veille à 23:00 — l'état de la lampe quand la fenêtre s'ouvre.
    evenements.push({ when: aJour(t, -2, 23, 0) / 1000, entity_id: id, state: 'off', bri: null, reglage: false, context_user_id: null });
    let avant = 'off';
    for (const [hm, state, bri, qui, auto] of JOURNEES_LUMIERES[id]) {
      const contexte = qui === 'loggia' ? { context_user_id: 'demo' }
        : qui === 'auto' ? { context_user_id: null, context_event_type: 'automation_triggered', context_name: etiquette(auto) } : { context_user_id: null };
      // Allumée, puis allumée encore : un réglage de niveau seul (les paliers du fondu de la veilleuse).
      evenements.push({ when: quand(hm.split(':').map(Number)), entity_id: id, state, bri, reglage: state === 'on' && avant === 'on', ...contexte });
      avant = state;
    }
  }
  const pose = quand(MINUTEUR_LUMIERE_DEMO.heure) + 5;
  return { evenements: evenements.sort((a, b) => a.when - b.when), minuteur: { id: MINUTEUR_LUMIERE_DEMO.id, pose, fin: pose - 5 + MINUTEUR_LUMIERE_DEMO.minutes * 60 },
    veilleuse: quand(VEILLEUSE_ETEINTE_DEMO) };
}
/** L'histoire d'aujourd'hui, fixée à la première lecture du jour. */
function histoireLumieresAujourdhui() {
  const t = horlogeLumieres();
  const jour = aJour(t, 0, 0, 0);
  if (!HISTOIRES_LUMIERES.has(jour)) HISTOIRES_LUMIERES.set(jour, histoireLumieres(t));
  return HISTOIRES_LUMIERES.get(jour);
}

/* Les attributs d'une lampe allumée à `bri` %, dans le réglage `r` ; éteinte, Home Assistant les efface. */
const ETEINTE_DEMO = { brightness: null, color_mode: null, color_temp_kelvin: null, hs_color: null, rgb_color: null };
/* Un blanc a aussi sa couleur équivalente : Home Assistant la publie, teinte et force (sa formule, `color_temperature_to_hs`). Sans elle,
 * la démo ne montrait pas ce qu'une vraie ampoule fait du curseur de teinte (01/01, ADR 0448). */
const blancDemo = (r) => {
  if (r.color_mode !== 'color_temp' || !r.color_temp_kelvin) return r;
  const t = r.color_temp_kelvin / 100, borne = (x) => Math.max(0, Math.min(255, x));
  const rgb = [t <= 66 ? 255 : borne(329.698727446 * (t - 60) ** -0.1332047592),
    borne(t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492),
    t >= 66 ? 255 : t <= 19 ? 0 : borne(138.5177312231 * Math.log(t - 10) - 305.0447927307)];
  const max = Math.max(...rgb), d = max - Math.min(...rgb), [R, V, B] = rgb;
  const h = !d ? 0 : max === R ? ((V - B) / d + 6) % 6 : max === V ? (B - R) / d + 2 : (R - V) / d + 4;
  return { ...r, hs_color: [Math.round(h * 60000) / 1000, Math.round(d / max * 100000) / 1000], rgb_color: rgb.map(Math.round) };
};
const allumeeDemo = (bri, r) => ({ brightness: bri == null ? null : Math.round(bri * 255 / 100), color_temp_kelvin: null, hs_color: null, rgb_color: null, ...blancDemo(r) });
const capacitesDemo = (id) => {
  const l = LAMPES_DEMO[id];
  return !l || !l.modes ? {} : { supported_color_modes: l.modes, ...(l.min ? { min_color_temp_kelvin: l.min, max_color_temp_kelvin: l.max } : {}),
    ...(l.features ? { supported_features: l.features } : {}) };
};

/** Les états des six lampes, à l'horloge des lumières : la dernière ligne de leur journée, `last_changed` compris. */
function etatsLumieresDemo() {
  const t = horlogeLumieres();
  const H = histoireLumieresAujourdhui();
  const out = {};
  for (const id of LUMIERES_DEMO) {
    const e = H.evenements.filter(x => x.entity_id === id && x.when * 1000 <= t).pop();
    const on = !!e && e.state === 'on';
    const iso = new Date(e ? e.when * 1000 : aJour(t, -1, 23, 0)).toISOString();
    const attributs = id.indexOf('light.') === 0 ? { ...capacitesDemo(id), ...(on ? allumeeDemo(e.bri, LAMPES_DEMO[id].allumee) : ETEINTE_DEMO) } : {};
    out[id] = { ...s(on ? 'on' : 'off', { friendly_name: nomLampeDemo(id), ...attributs }), last_changed: iso, last_updated: iso };
  }
  return out;
}

/* Une couleur `hs` vue par Home Assistant : la teinte et la saturation, à pleine valeur (`color_hs_to_RGB`). */
function rgbDeHsDemo([h, sat]) {
  const c = Math.max(0, Math.min(100, Number(sat) || 0)) / 100, x = c * (1 - Math.abs(((((Number(h) || 0) % 360) + 360) % 360 / 60) % 2 - 1));
  const secteur = Math.floor(((((Number(h) || 0) % 360) + 360) % 360) / 60);
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][secteur];
  return [r, g, b].map(v => Math.round((v + 1 - c) * 255));
}

/* La couleur qu'une lampe reprend en se rallumant : celle que le carnet garde (`memoire`), sinon celle de sa journée. */
function couleurReprise(id, memoire) {
  const m = memoire || {};
  if (m.mode === 'color_temp' && m.kelvin) return { color_mode: 'color_temp', color_temp_kelvin: m.kelvin };
  if (Array.isArray(m.hs) && m.mode) return { color_mode: m.mode, hs_color: m.hs, rgb_color: rgbDeHsDemo(m.hs) };
  if (m.mode) return { color_mode: m.mode };
  return { ...(LAMPES_DEMO[id] ? LAMPES_DEMO[id].allumee : {}) };
}

/**
 * Ce que fait un service sur une lampe de la démo, comme Home Assistant :
 * `turn_on` allume, et pose ce qu'on lui donne — `brightness_pct` (ou un pas,
 * `brightness_step_pct`), `color_temp_kelvin` (borné à l'ampoule), `hs_color`
 * (sa couleur en `rgb_color`) ; sans rien, une lampe éteinte reprend son
 * dernier réglage (`memoire`, `{ bri, mode, kelvin, hs }` : « se rallumera à
 * 80 % »). `turn_off` éteint et efface ces attributs ; `toggle` bascule. Une
 * lampe muette ne répond pas. Rend le nouvel état `{ state, attributes }`, ou
 * null quand le service n'y change rien.
 */
export function appliquerLumiereDemo(cur, id, service, data = {}, memoire = null) {
  if (!cur || cur.state === 'unavailable') return null;
  const a = cur.attributes || {};
  const allumer = service === 'turn_on' || (service === 'toggle' && cur.state !== 'on');
  if (!allumer) return service === 'turn_off' || service === 'toggle' ? { state: 'off', attributes: id.indexOf('light.') === 0 ? { ...a, ...ETEINTE_DEMO, ...effetDemo(a, cur, null, false) } : a } : null;
  if (id.indexOf('light.') !== 0) return { state: 'on', attributes: a };
  const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
  const avant = cur.state === 'on' && a.brightness != null ? a.brightness : memoire && memoire.bri ? Math.round(memoire.bri * 255 / 100) : 255;
  // `brightness` (0 à 255) aussi, comme Home Assistant : « Annuler » rend le niveau exact d'avant (06/11, étape 8).
  let brightness = data.brightness_pct != null ? Math.round(Math.max(1, Math.min(100, Number(data.brightness_pct))) * 255 / 100)
    : data.brightness != null ? Math.round(Math.max(1, Math.min(255, Number(data.brightness))))
    : data.brightness_step_pct != null ? Math.round(Math.max(1, Math.min(100, avant / 2.55 + Number(data.brightness_step_pct))) * 2.55) : avant;
  if (!modes.some(m => m !== 'onoff')) brightness = null;
  let couleur = cur.state === 'on' ? { color_mode: a.color_mode, color_temp_kelvin: a.color_temp_kelvin, hs_color: a.hs_color, rgb_color: a.rgb_color }
    : couleurReprise(id, memoire);
  if (data.color_temp_kelvin != null && modes.includes('color_temp')) {
    const k = Math.round(Math.max(Number(a.min_color_temp_kelvin) || 2000, Math.min(Number(a.max_color_temp_kelvin) || 6535, Number(data.color_temp_kelvin))));
    couleur = { color_mode: 'color_temp', color_temp_kelvin: k };
  } else if (Array.isArray(data.hs_color) && modes.some(m => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m))) {
    const hs = [Number(data.hs_color[0]) || 0, Number(data.hs_color[1]) || 0];
    couleur = { color_mode: modes.includes('hs') ? 'hs' : modes.includes('xy') ? 'xy' : 'rgb', color_temp_kelvin: null, hs_color: hs, rgb_color: rgbDeHsDemo(hs) };
  }
  if (!couleur.color_mode) couleur = { color_mode: modes.includes('brightness') ? 'brightness' : modes[0] || 'onoff' };
  return { state: 'on', attributes: { ...a, ...allumeeDemo(brightness == null ? null : brightness * 100 / 255, couleur), ...effetDemo(a, cur, data, true) } };
}

/* L'effet d'une lampe qui en publie (`effect_list`), comme Home Assistant le tient (retouches du 19/10, R4) : rien pour une lampe
 * sans liste ; éteinte (`data` vide, `turn_off`), effacé ; `turn_on` avec un `effect` de la liste le pose, un nom hors liste est
 * ignoré ; allumée, un réglage garde l'effet en cours ; rallumée sans rien dire, « aucun » (le nom que la liste lui donne). */
function effetDemo(a, cur, data, allume) {
  const liste = Array.isArray(a.effect_list) ? a.effect_list : null;
  if (!liste) return {};
  if (!allume) return { effect: null };
  const d = data || {};
  if (typeof d.effect === 'string' && liste.includes(d.effect)) return { effect: d.effect };
  if (cur.state === 'on' && a.effect) return { effect: a.effect };
  return { effect: liste.find(e => ['off', 'none', 'stop_effect'].includes(String(e).toLowerCase())) || null };
}

/* Le réglage qu'une lampe allumée garde au carnet (§ 6.2) : sa luminosité, son mode, son blanc ou sa couleur. */
const reglageCarnetDemo = (a) => ({ bri: a.brightness == null ? null : Math.max(1, Math.round(a.brightness / 2.55)), mode: a.color_mode || null,
  kelvin: a.color_mode === 'color_temp' ? a.color_temp_kelvin : null, hs: Array.isArray(a.hs_color) && a.color_mode !== 'color_temp' ? a.hs_color : null });

/**
 * Un geste sur une lampe de la démo : le service appliqué (`appliquerLumiereDemo`),
 * l'état écrit — `last_changed` ne bouge que si l'état change, comme dans Home
 * Assistant —, et le carnet qui le note, comme `noter` du serveur : un allumage,
 * une extinction, ou un réglage de niveau seul (`reglage`). Un réglage à moins de
 * 30 s du dernier niveau noté — l'allumage ou le réglage d'avant — se fond dans SA
 * note, à la dernière valeur : « Allumée à 60 % » (et non « Réglée à »), ou « Réglée
 * à 40 % » ; la note garde l'heure du PREMIER changement, et chaque pas prolonge les
 * 30 s. Seulement chez le même auteur, ou sans auteur (l'écho de l'ampoule) ; une
 * couleur seule n'est pas une note. `utilisateur` : le compte de la démo, ou null
 * (le minuteur du serveur). Rend vrai si quelque chose a changé.
 */
export function gesteLumiereDemo(states, id, service, data = {}, { utilisateur = 'demo', maintenant = Date.now() } = {}) {
  const cur = states[id];
  /* Une lampe sans histoire (le salon, l'entrée…), vue allumée et que le carnet n'a jamais notée : son réglage courant s'y
   * inscrit AVANT le premier geste, à l'heure où elle s'est allumée — la ligne que son journal lui prêtait déjà. Sans lui,
   * éteinte elle perdait son repère gris (`dernier: null`), et rallumée elle revenait à 100 % en `color_temp` sans kelvin, en or. */
  if (cur && cur.state === 'on' && !dernierCarnetDemo(id)) {
    const vu = reglageCarnetDemo(cur.attributes || {});
    const depuis = Math.min(Date.parse(cur.last_changed) || maintenant, maintenant) / 1000;
    LUMIERES_GESTES.push({ when: depuis, entity_id: id, state: 'on', bri: vu.bri, reglage: false, context_user_id: null, reglageLampe: vu });
    NIVEAUX_LUMIERES.set(id, depuis);
  }
  const suite = appliquerLumiereDemo(cur, id, service, data, dernierCarnetDemo(id));
  if (!suite) return false;
  const iso = new Date(maintenant).toISOString();
  const t = maintenant / 1000;
  states[id] = { ...cur, state: suite.state, attributes: suite.attributes, last_updated: iso, last_changed: suite.state !== cur.state ? iso : cur.last_changed };
  minuteurSiEteint(id, suite.state);
  const r = suite.state === 'on' ? reglageCarnetDemo(suite.attributes) : null;
  if (suite.state !== cur.state) {
    LUMIERES_GESTES.push({ when: t, entity_id: id, state: suite.state, bri: r ? r.bri : null, reglage: false, context_user_id: utilisateur, reglageLampe: r });
    // Le niveau est noté à l'allumage ; une extinction l'efface (`niveau_a`).
    if (r) NIVEAUX_LUMIERES.set(id, t); else NIVEAUX_LUMIERES.delete(id);
  } else if (r && r.bri !== reglageCarnetDemo(cur.attributes || {}).bri) {
    /* Un réglage se fond dans la DERNIÈRE NOTE de la lampe, qu'elle soit son allumage ou un réglage — « Allumée à 60 % » —, à
     * moins de 30 s du dernier niveau noté, chez le même auteur ou sans auteur : comme chez le serveur. La note garde son heure (celle
     * du premier changement) et son auteur ; le niveau est noté à chaque pas, et prolonge les 30 s. La note silencieuse d'une couleur
     * ou d'un blanc, qui garde le dernier réglage sans faire de ligne, n'est pas une note : elle ne compte pas, et ne reporte pas les
     * 30 s (« Réglée à 70 % » ne paraissait jamais quand elle avalait le réglage). `maj` : l'instant où la note a eu son dernier mot,
     * pour que `dernierCarnetDemo` ne prenne pas, derrière elle, une couleur seule plus récente que son heure. */
    const avant = LUMIERES_GESTES.filter(x => x.entity_id === id && !x.silencieux).pop();
    const niveauA = NIVEAUX_LUMIERES.get(id);
    const memeAuteur = utilisateur == null || (avant && (avant.context_user_id || null) === utilisateur && !avant.context_event_type && !avant.context_name);
    if (avant && avant.state === 'on' && niveauA != null && t - niveauA < FONDRE_S && memeAuteur) Object.assign(avant, { bri: r.bri, reglageLampe: r, maj: t });
    else LUMIERES_GESTES.push({ when: t, entity_id: id, state: 'on', bri: r.bri, reglage: true, context_user_id: utilisateur, reglageLampe: r });
    NIVEAUX_LUMIERES.set(id, t);
  } else if (r) {
    // Le blanc ou la couleur seuls : rien au journal, le dernier réglage le garde.
    LUMIERES_GESTES.push({ when: maintenant / 1000, entity_id: id, state: 'on', bri: r.bri, reglage: true, silencieux: true, context_user_id: utilisateur, reglageLampe: r });
  }
  return true;
}

/**
 * Ce que le carnet sait d'une lampe depuis la veille à 00:00 — son histoire, puis les gestes de la
 * session, dans l'ordre du temps —, précédé de sa dernière note d'AVANT : l'état de la lampe quand
 * la fenêtre s'ouvre (le contrat du plan 1). L'écran ne l'affiche pas, il s'en sert.
 */
function carnetLumiereDemo(id) {
  const t = horlogeLumieres();
  const depuis = aJour(t, -1, 0, 0) / 1000;
  const siens = [...histoireLumieresAujourdhui().evenements, ...LUMIERES_GESTES].filter(e => e.entity_id === id && e.when * 1000 <= t)
    .sort((a, b) => a.when - b.when);
  const avant = siens.filter(e => e.when < depuis).pop();
  return [...(avant ? [avant] : []), ...siens.filter(e => e.when >= depuis)];
}

/**
 * `loggia/lumieres/journal` (§ 6.2) : les allumages, extinctions et réglages d'une lampe, contextes
 * compris. Une lampe sans histoire ni geste (le salon, l'entrée…) : allumée, le carnet l'a vue
 * s'allumer à l'heure de son état — sa fiche ne dit pas « Rien depuis minuit » sous une lampe allumée.
 */
function journalLumiereDemo(msg, states = {}) {
  const id = msg && msg.entity_id;
  if (typeof id !== 'string' || !id) return Promise.reject({ code: 'invalid_format', message: 'entity_id' });
  let evenements = carnetLumiereDemo(id).filter(e => !e.silencieux).map(e => ({ when: e.when, state: e.state, bri: e.bri, reglage: !!e.reglage,
    context_user_id: e.context_user_id || null, context_event_type: e.context_event_type || null, context_name: e.context_name || null }));
  const st = states[id];
  if (!evenements.length && !LUMIERES_DEMO.includes(id) && st && st.state === 'on' && st.last_changed) {
    const b = st.attributes && st.attributes.brightness;
    evenements = [{ when: Date.parse(st.last_changed) / 1000, state: 'on', bri: b == null ? null : Math.max(1, Math.round(b / 2.55)), reglage: false,
      context_user_id: null, context_event_type: null, context_name: null }];
  }
  return Promise.resolve({ evenements });
}

/** Le dernier réglage d'une lampe que le carnet garde — celui de son dernier allumage ou réglage : `{ bri, mode, kelvin, hs }`, ou null. */
function dernierCarnetDemo(id) {
  // La note qui a eu le DERNIER mot : un réglage fondu dans une note plus ancienne (`maj`) passe devant une couleur seule posée entre-temps.
  const e = carnetLumiereDemo(id).filter(x => x.state === 'on').reduce((a, x) => (!a || (x.maj != null ? x.maj : x.when) >= (a.maj != null ? a.maj : a.when) ? x : a), null);
  if (!e) return null;
  if (e.reglageLampe) return e.reglageLampe;
  const lampe = LAMPES_DEMO[id];
  return lampe ? { ...reglageCarnetDemo(allumeeDemo(e.bri, lampe.allumee)), bri: e.bri } : null;
}

/** `loggia/lumieres/etat` (§ 6.2) : le dernier niveau de chaque lampe suivie ; une lampe sans histoire, celui de son état si elle est allumée. */
function lumieresDemo(states) {
  const t = horlogeLumieres();
  const lumieres = {};
  for (const id of Object.keys(states)) {
    if (id.indexOf('light.') !== 0 && !LUMIERES_DEMO.includes(id)) continue;
    // Chaque lampe suivie ; `dernier` reste null tant qu'elle n'a jamais été vue allumée (le contrat du plan 1).
    lumieres[id] = { dernier: dernierCarnetDemo(id) || (states[id].state === 'on' ? reglageCarnetDemo(states[id].attributes || {}) : null) };
  }
  // Des secondes, un nombre : le format du contrat, qui n'est pas celui de `loggia/prises/etat`.
  return { maintenant: t / 1000, lumieres };
}

/* La pose du minuteur de l'ampoule, au journal de Loggia, comme le serveur l'écrit (chantier Prises, § 6.3). */
function journalLumieresDemo() {
  const m = histoireLumieresAujourdhui().minuteur;
  if (m.pose * 1000 > horlogeLumieres()) return [];
  return [ligneJournal({ module: 'minuteurs', regle: 'minuteur', quoi: 'poser', cibles: [m.id], n: 1, motif: [['{n} min', { n: MINUTEUR_LUMIERE_DEMO.minutes }]], detail: '', simule: false, ts: m.pose })];
}

/**
 * La maison de la démo, son horloge des lumières réglée, pour
 * tests/demo_lumieres.test.mjs : les états, l'index, le carnet, la règle Nuit,
 * le journal de Loggia, et un geste (`geste(id, service, data)`) — une histoire
 * neuve à chaque appel, fixée aussitôt ; `avancer(ms)` fait passer le temps SANS
 * la refaire, comme une démo restée ouverte.
 */
export function maisonLumieresDemo({ quand = null } = {}) {
  let t = quand == null ? Date.now() : Number(quand);
  horlogeLumieres = () => t;
  HISTOIRES_LUMIERES.clear();
  LUMIERES_GESTES.length = 0;
  NIVEAUX_LUMIERES.clear();
  for (const k of Object.keys(MIN_DEMO)) delete MIN_DEMO[k];
  const states = etatsInitiaux();
  return {
    states,
    avancer: (ms) => { t += Number(ms) || 0; },
    index: () => indexDemo(states),
    etat: () => lumieresDemo(states),
    journal: (id) => journalLumiereDemo({ entity_id: id }, states),
    minuteur: () => ({ ...histoireLumieresAujourdhui().minuteur }),
    // Les minuteurs d'extinction que lit `loggia/minuteurs/etat` (à l'heure du navigateur, comme la démo) : `{ <id>: { fin, duree } }`, et la pose d'un minuteur.
    minuteurs: () => minuteursDemo().minuteurs,
    poserMinuteur: (id, minutes) => minuteursPoser(id, minutes).minuteurs,
    nuit: () => nuitDemo().config,
    regles: () => reglesDemo(states).journal,
    // Les scénarios de la maison, tels que `loggia/scenarios/etat` les rend : leur résumé compte les cibles (`scnCibles`).
    scenarios: () => scenariosDemo(states).scenarios,
    // L'état entier, `lampes` compris (ce que la fiche des scénarios lit pour ses puces de fondu et de blanc, ADR 0304).
    etatScenarios: () => scenariosDemo(states),
    // Les cibles d'une action de scénario (`scnCibles`), et le lancement d'un scénario, comme `loggia/scenarios/lancer`.
    cibles: (a) => scnCibles(a, states, null),
    lancerScenario: (id, publier) => scenariosLancer(id, states, publier),
    arreterScenario: (id, publier) => scenariosArreter(id, states, publier),
    geste: (id, service, data = {}) => gesteLumiereDemo(states, id, service, data, { maintenant: t }),
  };
}

/* Fenetre ouverte, chauffage coupe : la regle armee sur une piece, pour que la
 * page se montre remplie plutot que vide. */
/* Paresseux pour la meme raison que `SCN_CFG()` : la piece est ici une CLE. */
let FEN_CFG_ = null;
const FEN_CFG = () => (FEN_CFG_ || (FEN_CFG_ = {
  actif: true, delai: 3, reprise: 0,
  pieces: { [lieu('Chambre')]: { actif: true, ouvrants: ['binary_sensor.fenetre_chambre'], chauffages: ['switch.radiateur_chambre'] } },
}));

function fenetresDemo() {
  return {
    config: FEN_CFG(),
    coupes: {},
    en_attente: [],
    journal: [{ module: 'fenetres', regle: 'fenetre', quoi: 'rendre', cibles: ['switch.radiateur_chambre'], n: 1, motif: lieu('Chambre'), detail: '', simule: false, ts: Date.now() / 1000 - 5400 }],
  };
}

function fenetresPatch(patch) {
  Object.keys(patch || {}).forEach(k => {
    if (k === 'pieces') {
      Object.keys(patch.pieces || {}).forEach(nom => {
        if (patch.pieces[nom] === null) delete FEN_CFG().pieces[nom];
        else FEN_CFG().pieces[nom] = { ...(FEN_CFG().pieces[nom] || {}), ...patch.pieces[nom] };
      });
    } else FEN_CFG()[k] = patch[k];
  });
  return FEN_CFG();
}

/* Le Superviseur de la demonstration (vue Systeme, ADR 0037) : une machine, six
 * modules complementaires dont un arrete, une sauvegarde de la nuit. Les
 * modules se demarrent et s'arretent pour de vrai — la bascule doit repondre. */
const MODULES_DEMO = [
  { slug: 'demo_zigbee2mqtt', name: 'Zigbee2MQTT', version: '2.1.3', version_latest: '2.1.3', update_available: false, state: 'started', icon: false },
  { slug: 'demo_mosquitto', name: 'Mosquitto broker', version: '6.5.1', version_latest: '6.5.1', update_available: false, state: 'started', icon: false },
  { slug: 'demo_esphome', name: 'ESPHome', version: '2026.3.1', version_latest: '2026.3.2', update_available: true, state: 'started', icon: false },
  { slug: 'demo_mariadb', name: 'MariaDB', version: '2.7.2', version_latest: '2.7.2', update_available: false, state: 'started', icon: false },
  { slug: 'demo_samba', name: 'Samba share', version: '12.5.0', version_latest: '12.5.0', update_available: false, state: 'started', icon: false },
  { slug: 'demo_vscode', name: 'Studio Code Server', version: '5.19.0', version_latest: '5.19.0', update_available: false, state: 'stopped', icon: false },
];
const MESURES_MODULES_DEMO = {
  demo_zigbee2mqtt: [5.2, 412], demo_mosquitto: [0.4, 38], demo_esphome: [1.8, 264], demo_mariadb: [3.1, 356], demo_samba: [0.2, 24], demo_vscode: [2.4, 310],
};

function superviseurDemo(msg) {
  const chemin = String(msg.endpoint || '');
  const geste = chemin.match(/^\/addons\/([^/]+)\/(start|stop)$/);
  if (geste && msg.method === 'post') {
    const m = MODULES_DEMO.find(x => x.slug === geste[1]);
    if (m) m.state = geste[2] === 'start' ? 'started' : 'stopped';
    return Promise.resolve({});
  }
  const mesures = chemin.match(/^\/addons\/([^/]+)\/stats$/);
  if (mesures) {
    const [cpu, mio] = MESURES_MODULES_DEMO[mesures[1]] || [0, 0];
    const total = 8192 * 1048576;
    return Promise.resolve({ cpu_percent: cpu, memory_usage: mio * 1048576, memory_limit: total, memory_percent: Math.round(mio * 1048576 / total * 1000) / 10 });
  }
  const nuit = new Date(); nuit.setHours(3, 0, 0, 0);
  if (nuit > new Date()) nuit.setDate(nuit.getDate() - 1);
  const reponses = {
    '/host/info': { hostname: 'homeassistant', operating_system: 'Home Assistant OS 16.2', chassis: 'embedded', disk_total: 128.0, disk_used: 58.4, disk_free: 69.6,
      boot_timestamp: (Date.now() - (12 * 24 + 6) * 3600000) * 1000 },
    '/os/info': { version: '16.2', version_latest: '16.2', update_available: false, board: 'rpi5-64' },
    '/core/info': { version: '2026.3.4', version_latest: '2026.4.0', update_available: true },
    '/supervisor/info': { version: '2026.03.2', version_latest: '2026.03.2', update_available: false },
    '/addons': { addons: MODULES_DEMO.map(m => ({ ...m })) },
    '/backups': { backups: [
      // La dernière RÉUSSIE est celle de la veille : celle de cette nuit a échoué (ADR 0314).
      { slug: 'demo1', name: etiquette('Sauvegarde automatique'), date: troisHeures(-1), type: 'full', size: 1945.6 },
      { slug: 'demo0', name: etiquette('Avant mise à jour'), date: new Date(nuit.getTime() - 5 * 86400000).toISOString(), type: 'partial', size: 412.3 },
    ] },
    '/network/info': { interfaces: [{ interface: 'eth0', type: 'ethernet', enabled: true, connected: true, primary: true, ipv4: { method: 'auto', address: ['192.0.2.20/24'], gateway: '192.0.2.1' } }] },
  };
  return reponses[chemin] ? Promise.resolve(reponses[chemin]) : Promise.reject(new Error('démonstration : point du Superviseur inconnu'));
}

/* Le journal d'erreurs de Home Assistant, et le logbook des mises a jour : de
 * quoi montrer les trois niveaux du journal de la vue Systeme.
 * Relecture du 03/10 : messages en ANGLAIS, dans toutes les langues de la démo.
 * Home Assistant écrit ainsi son journal, quelle que soit la langue de l'écran,
 * et la vue Système affiche `message[0]` tel quel : écrits en français, ils
 * passaient sous des titres anglais (mqtt, rest, zha…), même en polonais. Pas
 * d'etiquette() : une vraie installation ne les traduit pas. */
function erreursDemo() {
  const ilYA = (min) => (Date.now() - min * 60000) / 1000;
  return [
    { name: 'homeassistant.components.mqtt.client', message: ['Disconnected from MQTT server core-mosquitto:1883, reconnecting in 10 seconds'], level: 'WARNING', timestamp: ilYA(95), first_occurred: ilYA(95), count: 1, source: ['components/mqtt/client.py', 712], exception: '' },
    { name: 'homeassistant.components.rest.data', message: ['Timeout while fetching data from the remote resource'], level: 'ERROR', timestamp: ilYA(340), first_occurred: ilYA(700), count: 3, source: ['components/rest/data.py', 118], exception: '' },
    // Assez de lignes pour que le journal DEFILE dans sa carte : c'est ce qu'il y a a montrer.
    { name: 'homeassistant.components.zha.core.device', message: ['Device did not respond, retrying'], level: 'WARNING', timestamp: ilYA(180), first_occurred: ilYA(260), count: 4, source: ['components/zha/core/device.py', 301], exception: '' },
    { name: 'homeassistant.components.recorder.util', message: ['Purging the database took 41 seconds'], level: 'WARNING', timestamp: ilYA(505), first_occurred: ilYA(505), count: 1, source: ['components/recorder/util.py', 220], exception: '' },
    { name: 'homeassistant.components.camera', message: ['Stream interrupted, reconnecting'], level: 'WARNING', timestamp: ilYA(640), first_occurred: ilYA(900), count: 6, source: ['components/camera/__init__.py', 512], exception: '' },
    { name: 'homeassistant.helpers.template', message: ["Template returned 'unknown' where a numeric sensor value was expected"], level: 'ERROR', timestamp: ilYA(820), first_occurred: ilYA(820), count: 1, source: ['helpers/template.py', 644], exception: '' },
    { name: 'homeassistant.components.cast.media_player', message: ['Speaker disconnected from the network'], level: 'WARNING', timestamp: ilYA(1010), first_occurred: ilYA(1010), count: 2, source: ['components/cast/media_player.py', 188], exception: '' },
    { name: 'homeassistant.components.websocket_api.http.connection', message: ['Client unable to keep up with pending messages, disconnecting'], level: 'ERROR', timestamp: ilYA(1230), first_occurred: ilYA(1230), count: 1, source: ['components/websocket_api/http.py', 97], exception: '' },
    /* Deux intégrations qui bavardent (lot H, ADR 0410, S6) : le journal les regroupe en tête, avec leur compte, et le reste tient en une
     * ligne grise. Messages en anglais, comme ceux de Home Assistant. */
    { name: 'homeassistant.components.mqtt.client', message: ['Error publishing to homeassistant/status: not connected'], level: 'ERROR', timestamp: ilYA(18), first_occurred: ilYA(960), count: 34, source: ['components/mqtt/client.py', 640], exception: '' },
    { name: 'homeassistant.components.google_assistant.report_state', message: ['Error reporting state to Google: 401 Unauthorized'], level: 'ERROR', timestamp: ilYA(52), first_occurred: ilYA(700), count: 15, source: ['components/google_assistant/report_state.py', 88], exception: '' },
  ];
}

/* Les sauvegardes de la démo (lot H, ADR 0410, S2) : une par nuit, à 3 h, sur la machine et chez Nabu Casa, avec quelques jours sans
 * (un week-end, une absence). Celle de la veille n'est pas partie chez Nabu Casa, et la tentative de cette nuit a échoué : c'est ce que
 * disent déjà les capteurs de la démo. Format de `backup/info` de Home Assistant (lu dans sa source, non vérifié sur une installation). */
const JOURS_SANS_SAUVEGARDE_DEMO = [4, 5, 13, 21];
function sauvegardesDemo() {
  const backups = [];
  for (let k = 1; k <= 30; k++) {
    if (JOURS_SANS_SAUVEGARDE_DEMO.indexOf(k) >= 0) continue;
    const date = troisHeures(-k);
    const sansNuage = k === 1;
    backups.push({ backup_id: 'demo' + String(k).padStart(2, '0'), date, with_automatic_settings: true,
      agents: Object.assign({ 'hassio.local': { size: 612e6 - k * 1.5e6, protected: true } }, sansNuage ? {} : { 'cloud.cloud': { size: 612e6 - k * 1.5e6, protected: true } }),
      failed_agent_ids: sansNuage ? ['cloud.cloud'] : [], failed_addons: [], failed_folders: [], extra_metadata: {}, addons: [], folders: ['share'], homeassistant_included: true, homeassistant_version: '2026.3.4', database_included: true });
  }
  return { agent_errors: {}, backups, last_attempted_automatic_backup: troisHeures(0), last_completed_automatic_backup: troisHeures(-1), next_automatic_backup: troisHeures(1), state: 'idle' };
}
const agentsSauvegardeDemo = () => ({ agents: [{ agent_id: 'hassio.local' }, { agent_id: 'cloud.cloud' }] });

/* Les deux intégrations qui bavardent ont leur entrée de configuration : « Relancer » se montre (`config_entries/get`). */
const entreesConfigDemo = () => ['mqtt', 'google_assistant', 'systemmonitor', 'hacs'].map(d => ({ entry_id: 'entree_' + d, domain: d, title: d, state: 'loaded', disabled_by: null }));

/* Les moyennes quotidiennes du disque suivi (lot H, ADR 0410, S5) : une pente régulière d'environ un point par jour sur trente jours,
 * qui finit à la valeur du capteur — assez pour que la tuile dise « Plein dans environ N jours ». */
function statsDisqueDemo(msg, courant) {
  const t0 = Date.parse(msg.start_time);
  const lignes = [];
  const debut = new Date(t0); debut.setHours(0, 0, 0, 0);
  const aujourdhui = new Date(); aujourdhui.setHours(0, 0, 0, 0);
  for (let t = debut.getTime(); t < aujourdhui.getTime(); t += 864e5) {
    const reste = Math.round((aujourdhui.getTime() - t) / 864e5);
    lignes.push({ start: t, end: t + 864e5, mean: Math.round((courant - reste * 1.0 + (hasardStable(Math.floor(t / 864e5)) - 0.5) * 0.6) * 10) / 10 });
  }
  return lignes;
}

function logbookDemo() {
  const ilYA = (min) => new Date(Date.now() - min * 60000).toISOString();
  return [
    { when: ilYA(610), name: 'ESPHome Update', entity_id: 'update.esphome_update', state: 'on' },
    { when: ilYA(420), name: 'Home Assistant Core Update', entity_id: 'update.home_assistant_core_update', state: 'on' },
  ];
}

/* ── Les mesures de la démo (chantier Capteurs, § 9) ─────────────────────────
 *
 * Celles de sa maquette « Cartes capteurs », à toute heure :
 *  - le CO₂ de la chambre à 1 659 ppm (Confiné), avec un pic à 2 018 la nuit ;
 *  - celui de la chambre de Lino à 1 177 (Moyen) ;
 *  - la température du salon à 21,4 °C, sur un thermomètre qui porte aussi
 *    l'hygromètre et une pile à 81 % ;
 *  - l'humidité de la salle de bain à 68 % (Humide, après la douche) ;
 *  - le bruit du salon à 34 dB ;
 *  - la luminosité du salon à 120 lx, les particules à 8 µg/m³ et l'indice COV à
 *    182 (Moyen) — les familles nouvelles de la table ;
 *  - la station du jardin (C14, C15) : 12,4 °C (Frais) et 81 % d'humidité (Humide),
 *    sur les zones du dehors (C15, révisé le 16/10 : leurs jauges), et un vent de
 *    9 km/h (Calme) — sur un appareil physique (C16), dans le jardin, une pièce du
 *    dehors de la démo depuis le 16/10 (C17 : une mesure n'est jugée que dans une
 *    pièce de Loggia).
 * Chacune a 24 heures de moyennes sur 5 minutes (`statsMesureDemo`), la courbe
 * de sa maquette : des points en heures avant maintenant, reliés en ligne
 * droite, et un aléa stable par tranche — la courbe ne scintille pas d'une
 * lecture à l'autre. Comptée depuis l'heure de la démo, elle finit toujours sur
 * la valeur de la carte. `maisonMesuresDemo` l'expose à
 * tests/demo_mesures.test.mjs, son horloge réglée. */
const COURBES_MESURES_DEMO = {
  'sensor.chambre_co2': [[[-24, 1000], [-22, 420], [-17, 373], [-14, 400], [-11, 900], [-8, 1250], [-5.5, 2018], [-4, 1450], [-1.5, 1420], [0, 1659]], 50, 1],
  'sensor.chambre_lino_co2': [[[-24, 900], [-20, 520], [-14, 480], [-9, 950], [-6, 1300], [-3, 1100], [0, 1177]], 40, 2],
  'sensor.salon_temperature': [[[-24, 22.1], [-18, 20.6], [-14, 20.4], [-9, 21.8], [-5, 23.2], [-2, 22], [0, 21.4]], 0.15, 3],
  'sensor.salle_de_bain_humidite': [[[-24, 55], [-15, 52], [-13.5, 82], [-12, 64], [-3, 58], [-1.2, 85], [0, 68]], 1.5, 4],
  'sensor.salon_bruit': [[[-24, 38], [-22, 32], [-14, 30], [-12, 52], [-8, 58], [-4, 47], [-2, 36], [0, 34]], 3, 5],
  'sensor.salon_luminosite': [[[-24, 140], [-23, 60], [-22.5, 1], [-15, 1], [-14, 180], [-12, 900], [-9, 1400], [-6, 600], [-4, 90], [-3, 40], [-2.5, 150], [0, 120]], 5, 8],
  'sensor.salon_particules': [[[-24, 7], [-20, 5], [-14, 4], [-10, 12], [-9, 30], [-8.5, 34], [-7, 14], [-4, 9], [0, 8]], 1.2, 6],
  'sensor.salon_cov': [[[-24, 110], [-18, 90], [-12, 140], [-10, 260], [-8, 200], [-3, 170], [0, 182]], 8, 7],
  // La station du jardin : la nuit fraîche, l'après-midi doux, le vent qui tombe le soir.
  'sensor.jardin_temperature': [[[-24, 13.1], [-20, 10.2], [-14, 8.1], [-10, 11.5], [-6, 16.8], [-3, 15.2], [0, 12.4]], 0.2, 9],
  'sensor.jardin_humidite': [[[-24, 78], [-18, 88], [-14, 92], [-9, 74], [-5, 58], [-2, 66], [0, 81]], 1.5, 10],
  'sensor.jardin_vent': [[[-24, 6], [-18, 4], [-12, 14], [-8, 22], [-5, 17], [-2, 11], [0, 9]], 2, 11],
  // Le frigo (C17) : 4 °C, la porte ouverte au dîner — « Trop froid » pour toujours, s'il était jugé sur le confort d'une pièce.
  'sensor.capteur_frigo_temperature': [[[-24, 4.1], [-14, 3.8], [-10.5, 6.2], [-9.5, 4.4], [-3.2, 6.8], [-2.5, 4.6], [0, 4.2]], 0.15, 12],
};
// Leur pièce : celles qui n'en avaient pas.
/* Les purificateurs (ADR 0387) : leurs entités, la clé de traduction et la catégorie que l'intégration leur donne, leur pièce.
 * Celui du salon a tout ce que publie un VeSync, verrou en plus ; celui de la chambre ne sait que s'allumer et s'éteindre, et
 * ne publie que son filtre — la fiche n'y montre que cela. */
const PURIFICATEUR_CLES_DEMO = {
  'fan.salon_purificateur': [null, null, 'salon'], 'sensor.salon_purificateur_qualite_air': ['air_quality', null, 'salon'],
  'sensor.salon_purificateur_filtre': ['filter_life', 'diagnostic', 'salon'], 'switch.salon_purificateur_affichage': ['display', 'config', 'salon'],
  'switch.salon_purificateur_verrou': ['child_lock', 'config', 'salon'],
  'fan.chambre_purificateur': [null, null, 'chambre'], 'sensor.chambre_purificateur_filtre': ['filter_life', 'diagnostic', 'chambre'],
};
const PURIFICATEUR_DEMO = Object.keys(PURIFICATEUR_CLES_DEMO);
const purificateursDe = (piece) => PURIFICATEUR_DEMO.filter(id => PURIFICATEUR_CLES_DEMO[id][2] === piece);
const metaPurificateurDemo = (id) => (PURIFICATEUR_CLES_DEMO[id] ? { platform: 'vesync', key: PURIFICATEUR_CLES_DEMO[id][0], category: PURIFICATEUR_CLES_DEMO[id][1] } : {});
const PIECES_MESURES_DEMO = { 'sensor.chambre_lino_co2': 'chambre', 'sensor.salon_luminosite': 'salon', 'sensor.salon_particules': 'salon', 'sensor.salon_cov': 'salon',
  ...Object.fromEntries(PURIFICATEUR_DEMO.map(id => [id, PURIFICATEUR_CLES_DEMO[id][2]])),
  'sensor.salon_thermometre_pile': 'salon', 'sensor.salle_de_bain_temperature': 'sdb', 'sensor.salle_de_bain_humidite': 'sdb',
  // Le jardin : une zone de Home Assistant, et une pièce du dehors de la configuration (C17, 16/10).
  'sensor.jardin_temperature': 'jardin', 'sensor.jardin_humidite': 'jardin', 'sensor.jardin_vent': 'jardin', 'sensor.qualite_air_exterieur': 'jardin',
  // Les cas de l'audit du 19/10 (point 15) : le monoxyde de la cuisine, les particules muettes du bureau.
  'sensor.cuisine_monoxyde': 'cuisine', 'sensor.bureau_particules': 'bureau',
  // Le NO₂ de la cuisine (chantier G4, A5) : 14 µg/m³, « Bon », sur les zones de l'UE 2030 et de l'OMS 2021.
  'sensor.cuisine_no2': 'cuisine',
  // G1-D6 (30/10) : le monoxyde en µg/m³ du bureau.
  'sensor.bureau_monoxyde': 'bureau' };
/* Les appareils des mesures : le thermomètre du salon, la station du jardin, et — passe 1 ter, 16/10 (C16 : une carte de
 * mesure demande un appareil PHYSIQUE) — le capteur de chaque pièce, comme ses capteurs Netatmo et MQTT : la température,
 * l'humidité et le CO₂ ; le CO₂ de Lino a le sien. Sans eux, les mesures des pièces quittaient Objets › Capteurs. Une pièce
 * montre une carte par APPAREIL : au salon, la luminosité, les particules et les COV gardent chacun le leur, et sa vue les
 * mêmes cartes qu'avant. `[pièce, nom de l'appareil, son modèle, ses mesures]`. */
const APPAREILS_MESURES_DEMO = {
  thermo_salon: ['salon', 'Thermomètre salon', 'Thermomètre', ['sensor.salon_temperature', 'sensor.salon_humidite', 'sensor.salon_thermometre_pile']],
  capteur_salon: ['salon', 'Capteur salon', 'Capteur', ['sensor.salon_co2', 'sensor.salon_bruit']],
  luxmetre_salon: ['salon', 'Luxmètre salon', 'Capteur', ['sensor.salon_luminosite']],
  // Le purificateur (ADR 0387) : un appareil VeSync, son ventilateur et ses sœurs, qui ouvre la fiche du purificateur.
  purificateur_salon: ['salon', 'Purificateur salon', 'Purificateur d’air', ['sensor.salon_particules', ...purificateursDe('salon')]],
  purificateur_chambre: ['chambre', 'Purificateur chambre', 'Purificateur d’air', purificateursDe('chambre')],
  capteur_cov_salon: ['salon', 'Capteur COV salon', 'Capteur', ['sensor.salon_cov']],
  capteur_cuisine: ['cuisine', 'Capteur cuisine', 'Capteur', ['sensor.cuisine_temperature', 'sensor.cuisine_humidite']],
  capteur_chambre: ['chambre', 'Capteur chambre', 'Capteur', ['sensor.chambre_temperature', 'sensor.chambre_humidite', 'sensor.chambre_co2']],
  capteur_lino: ['chambre', 'Capteur chambre Lino', 'Capteur', ['sensor.chambre_lino_co2']],
  capteur_bureau: ['bureau', 'Capteur bureau', 'Capteur', ['sensor.bureau_temperature', 'sensor.bureau_humidite', 'sensor.bureau_co2']],
  capteur_entree: ['entree', 'Capteur entrée', 'Capteur', ['sensor.entree_temperature']],
  capteur_sdb: ['sdb', 'Capteur salle de bain', 'Capteur', ['sensor.salle_de_bain_temperature', 'sensor.salle_de_bain_humidite']],
  /* Son indice de qualité de l'air (audit du 19/10, M8 : un capteur sans appareil n'entre plus dans Objets) : sur la station, dehors — neutre,
   * la table ne connaît pas d'échelle d'indice qui vaille pour tous. */
  station_jardin: ['jardin', 'Station météo', 'Station météo', ['sensor.jardin_temperature', 'sensor.jardin_humidite', 'sensor.jardin_vent', 'sensor.qualite_air_exterieur']],
  // Un monoxyde en ppm (H10) : 2 ppm, « Bon » ; et un capteur de particules MUET, au bureau — une mesure indisponible dans Air.
  capteur_co_cuisine: ['cuisine', 'Capteur CO cuisine', 'Capteur de monoxyde', ['sensor.cuisine_monoxyde']],
  // Un NO₂ en µg/m³ (chantier G4, A5) : sa jauge, 20 et 50 ; 14, « Bon ».
  capteur_no2_cuisine: ['cuisine', 'Capteur NO₂ cuisine', 'Capteur de dioxyde d’azote', ['sensor.cuisine_no2']],
  capteur_air_bureau: ['bureau', 'Capteur d’air bureau', 'Capteur', ['sensor.bureau_particules']],
  // Un monoxyde en µg/m³ (G1-D6), sur son appareil : jugé en ppm, écrit dans son unité.
  capteur_co_bureau: ['bureau', 'Capteur CO bureau', 'Capteur de monoxyde', ['sensor.bureau_monoxyde']],
  // Le frigo (C17, 16/10) : un appareil SANS zone, comme son « Capteur Frigo » — sa carte entre dans Capteurs, neutre.
  capteur_frigo: [null, 'Capteur Frigo', 'Capteur', ['sensor.capteur_frigo_temperature']],
};
const appareilMesureDemo = (id) => Object.keys(APPAREILS_MESURES_DEMO).find(d => APPAREILS_MESURES_DEMO[d][3].includes(id)) || null;

/* L'horloge des mesures : celle du navigateur ; `maisonMesuresDemo` la règle. */
let horlogeMesures = () => Date.now();

/** La valeur d'une mesure de la démo à l'instant `x` : sa courbe, et l'aléa stable de sa tranche de 5 minutes. */
function valeurMesureDemo(id, x) {
  const [pts, bruit, graine] = COURBES_MESURES_DEMO[id];
  const h = (x - horlogeMesures()) / 3600000;
  let j = 0;
  while (j < pts.length - 2 && pts[j + 1][0] < h) j++;
  const [a, va] = pts[j], [b, vb] = pts[j + 1];
  const f = Math.max(0, Math.min(1, (h - a) / (b - a)));
  return Math.max(0, va + (vb - va) * f + (hasardStable(Math.floor(x / CINQ_MIN_MS) * 31 + graine) - 0.5) * bruit);
}

/** Les statistiques d'une mesure de la démo, au format de `recorder/statistics_during_period` : des tranches de 5 minutes, jamais celle en cours. */
function statsMesureDemo(id, msg) {
  if (!COURBES_MESURES_DEMO[id]) return null;
  const t0 = Date.parse(msg.start_time);
  const t1 = Math.min(horlogeMesures(), msg.end_time ? Date.parse(msg.end_time) : Infinity);
  if (isNaN(t0)) return [];
  const lignes = [];
  for (let debut = Math.ceil(t0 / CINQ_MIN_MS) * CINQ_MIN_MS; debut + CINQ_MIN_MS <= t1; debut += CINQ_MIN_MS) {
    lignes.push({ start: debut, end: debut + CINQ_MIN_MS, mean: Math.round(valeurMesureDemo(id, debut + CINQ_MIN_MS / 2) * 10) / 10 });
  }
  return lignes;
}

/** Les capteurs nouveaux, et la `state_class` des mesures qui ont des statistiques. */
function etatsMesuresDemo(states) {
  const mesure = (id) => ({ ...states[id], attributes: { ...states[id].attributes, state_class: 'measurement' } });
  return {
    ...Object.fromEntries(['sensor.chambre_co2', 'sensor.salon_temperature', 'sensor.salle_de_bain_humidite', 'sensor.salon_bruit'].map(id => [id, mesure(id)])),
    'sensor.chambre_lino_co2': s(1177, { friendly_name: lieu('Chambre') + ' Lino CO2', unit_of_measurement: 'ppm', device_class: 'carbon_dioxide', state_class: 'measurement' }),
    'sensor.salon_luminosite': s(120, { friendly_name: lieu('Salon') + ' ' + etiquette('luminosité'), unit_of_measurement: 'lx', device_class: 'illuminance', state_class: 'measurement' }),
    'sensor.salon_particules': s(8, { friendly_name: lieu('Salon') + ' ' + etiquette('particules'), unit_of_measurement: 'µg/m³', device_class: 'pm25', state_class: 'measurement' }),
    // Son ventilateur, avec ses modes, comme un Levoit (ticket #43) : la fiche les propose, la carte rallume dans le dernier.
    /* Son ventilateur, comme un LV-PUR131S de VeSync (ADR 0387) : trois vitesses, Auto et Nuit ; en Auto il ne publie pas sa
     * vitesse. La fiche du purificateur lit ses sœurs à leur clé de traduction : la qualité de l'air, le filtre, l'écran, le verrou. */
    'fan.salon_purificateur': s('on', { friendly_name: lieu('Salon') + ' ' + etiquette('purificateur'), percentage: null, percentage_step: 100 / 3,
      preset_modes: ['auto', 'sleep'], preset_mode: 'auto', supported_features: 57 }),
    'sensor.salon_purificateur_qualite_air': s('good', { friendly_name: lieu('Salon') + ' ' + etiquette('qualité de l’air') }),
    'sensor.salon_purificateur_filtre': s(72, { friendly_name: lieu('Salon') + ' ' + etiquette('durée de vie du filtre'), unit_of_measurement: '%', state_class: 'measurement' }),
    'switch.salon_purificateur_affichage': s('on', { friendly_name: lieu('Salon') + ' ' + etiquette('affichage') }),
    'switch.salon_purificateur_verrou': s('off', { friendly_name: lieu('Salon') + ' ' + etiquette('verrouillage enfant') }),
    // Le purificateur minimal de la chambre : marche et arrêt (16 | 32), son filtre, rien d'autre.
    'fan.chambre_purificateur': s('on', { friendly_name: lieu('Chambre') + ' ' + etiquette('purificateur'), supported_features: 48 }),
    'sensor.chambre_purificateur_filtre': s(41, { friendly_name: lieu('Chambre') + ' ' + etiquette('durée de vie du filtre'), unit_of_measurement: '%', state_class: 'measurement' }),
    // Un INDICE, sans unité : celui que la table lit (chantier Capteurs, § 6).
    'sensor.salon_cov': s(182, { friendly_name: lieu('Salon') + ' ' + etiquette('COV'), device_class: 'volatile_organic_compounds', state_class: 'measurement' }),
    'sensor.salon_thermometre_pile': s(81, { friendly_name: etiquette('Thermomètre salon pile'), device_class: 'battery', unit_of_measurement: '%' }),
    /* La station du jardin (C14, C15) : dehors, la température et l'humidité se lisent sur les zones du dehors — 12,4 °C y est
     * « Frais », pas « Trop froid » (C15, révisé le 16/10) —, le vent garde les siennes ; rien n'y est une alerte. */
    'sensor.jardin_temperature': s(12.4, { friendly_name: lieu('Jardin') + ' ' + etiquette('température'), unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' }),
    'sensor.jardin_humidite': s(81, { friendly_name: lieu('Jardin') + ' ' + etiquette('humidité'), unit_of_measurement: '%', device_class: 'humidity', state_class: 'measurement' }),
    'sensor.jardin_vent': s(9, { friendly_name: lieu('Jardin') + ' ' + etiquette('vent'), unit_of_measurement: 'km/h', device_class: 'wind_speed', state_class: 'measurement' }),
    // Le monoxyde de la cuisine (audit du 19/10, H10) : 2 ppm, « Bon » ; et les particules du bureau, muettes — « Indisponible » dans Air.
    'sensor.cuisine_monoxyde': s(2, { friendly_name: lieu('Cuisine') + ' ' + etiquette('monoxyde'), unit_of_measurement: 'ppm', device_class: 'carbon_monoxide', state_class: 'measurement' }),
    // Un monoxyde en µg/m³ (G1-D6) : jugé en ppm (0,28 ppm, « Bon »), écrit dans son unité, les repères de sa barre aussi.
    'sensor.bureau_monoxyde': s(320, { friendly_name: lieu('Bureau') + ' ' + etiquette('monoxyde'), unit_of_measurement: 'µg/m³', device_class: 'carbon_monoxide', state_class: 'measurement' }),
    'sensor.bureau_particules': s('unavailable', { friendly_name: lieu('Bureau') + ' ' + etiquette('particules'), unit_of_measurement: 'µg/m³', device_class: 'pm25' }),
    // Le NO₂ de la cuisine (chantier G4, A5) : 14 µg/m³, « Bon » — sous la valeur limite annuelle de l'UE pour 2030.
    'sensor.cuisine_no2': s(14, { friendly_name: lieu('Cuisine') + ' ' + etiquette('dioxyde d’azote'), unit_of_measurement: 'µg/m³', device_class: 'nitrogen_dioxide', state_class: 'measurement' }),
    // Le frigo (C17, 16/10) : sans zone, sa carte est neutre — le chiffre, la courbe, le dernier signal.
    'sensor.capteur_frigo_temperature': s(4.2, { friendly_name: etiquette('Capteur Frigo'), unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' }),
  };
}

/**
 * La maison de la démo, son horloge des mesures réglée, pour
 * tests/demo_mesures.test.mjs : les états, l'index, les statistiques, et ses
 * pièces de Loggia (C17 : une mesure n'est jugée que dans l'une d'elles).
 */
export function maisonMesuresDemo({ quand = null } = {}) {
  const t = quand == null ? Date.now() : Number(quand);
  horlogeMesures = () => t;
  const states = etatsInitiaux();
  return { states, index: () => indexDemo(states), statistiques: (msg) => statistiquesDemo(msg), pieces: configDemo().loggia_rooms };
}

/* ── Les capteurs binaires, les plantes et les piles de sa maquette « Cartes capteurs » (chantier Capteurs, étapes 2 et 3, § 12) ──
 *
 * Ce que les groupes (Ouvertures, Sécurité, Présence), la carte d'une plante et la carte Piles ont à montrer, à toute heure :
 *  - les six ouvrants, chacun sur son APPAREIL physique (C21) avec sa pile — la porte d'entrée à 9 %, la fenêtre de la chambre à
 *    12 %, les autres au-dessus de 60 % — ; la baie vitrée et la fenêtre de la chambre ouvertes ; la porte d'entrée porte son
 *    sabotage ;
 *  - les deux fumées, le CO et la fuite, sur des appareils ; la fumée de l'entrée est MUETTE depuis 14:05 (C4 se voit) ;
 *  - un radar au bureau, allumé ; le mouvement du salon, vu par le journal il y a 3 minutes ; le mouvement de l'entrée ; le
 *    mouvement de la caméra, sur l'appareil de la caméra (§ 19.3 : les caméras comptent) ;
 *  - MeteoAlarm, éteinte, sans appareil (C28) ; un « Besoin eau » de modèle, sans appareil (C21) : aucune carte ;
 *  - le Dracaena Marginata, découvert (C29) : sol 28 %, 84 lx, 19,5 °C, 784 µS/cm, pile 100 % ; le Schefflera, découvert et muet
 *    depuis samedi 14:05 — ses statistiques portent le dernier relevé, sol 12 %, pile 4 % ; tous deux dans la zone « Technique »,
 *    qui n'est pas une pièce de Loggia ; le Basilic reste configuré (`loggia_plants`), sans appareil ;
 *  - un bouton du salon à 14 % : avec la porte et la fenêtre, « 3 piles à changer » au seuil de la veille des piles, 15 % (C32,
 *    § 19.8) ; la pile du Schefflera est muette ; la batterie de la maison reste celle d'Énergie, la tondeuse en charge est écartée.
 * Les heures suivent l'horloge des capteurs (`maisonCapteursDemo` la règle) : une démo ouverte le matin ramène « 14:05 » une
 * heure avant elle, comme les prises. */
let horlogeCapteurs = () => Date.now();
/** L'heure `h`:`m` d'aujourd'hui, ramenée `recul` minutes avant maintenant quand la démo s'ouvre plus tôt. */
const avantCapteurs = (t, h, m, recul) => Math.min(aJour(t, 0, h, m), t - recul * MINUTE_MS);
/** Samedi dernier à 14:05 — la semaine d'avant si l'on est samedi : toujours dans le passé. */
const samediCapteurs = (t) => aJour(t, -(((new Date(t).getDay() + 1) % 7) || 7), 14, 5);
/* Les appareils : `[zone, nom, modèle, [entités]]`. Les contacts, les détecteurs et le bouton sont Zigbee, derrière le pont ; les plantes en
 * Bluetooth. Les portes du garage et de service n'ont pas de zone : leurs cartes prennent le nom de l'appareil (§ 3). */
const APPAREILS_CAPTEURS_DEMO = {
  contact_porte_entree: ['entree', 'Contact porte entrée', 'Contact de porte', ['binary_sensor.porte_entree', 'sensor.pile_porte_entree', 'binary_sensor.porte_entree_sabotage']],
  contact_baie_vitree: ['salon', 'Contact baie vitrée', 'Contact de porte', ['binary_sensor.baie_vitree', 'sensor.baie_vitree_pile']],
  contact_fenetre_salon: ['salon', 'Contact fenêtre salon', 'Contact de fenêtre', ['binary_sensor.fenetre_salon', 'sensor.fenetre_salon_pile']],
  contact_fenetre_chambre: ['chambre', 'Contact fenêtre chambre', 'Contact de fenêtre', ['binary_sensor.fenetre_chambre', 'sensor.fenetre_chambre_pile', 'sensor.fenetre_chambre_poignee']],
  contact_porte_garage: [null, 'Contact porte de garage', 'Contact de porte', ['binary_sensor.porte_garage', 'sensor.porte_garage_pile']],
  contact_porte_service: [null, 'Contact porte de service', 'Contact de porte', ['binary_sensor.porte_service', 'sensor.porte_service_pile']],
  // Lot C (ADR 0405) : le test et le silence du détecteur de la cuisine (M3), la qualité du lien de celui de l'entrée (C23).
  detecteur_fumee_cuisine: ['cuisine', 'Détecteur de fumée cuisine', 'Détecteur de fumée', ['binary_sensor.detecteur_fumee', 'sensor.detecteur_fumee_pile', 'button.detecteur_fumee_test', 'button.detecteur_fumee_silence']],
  detecteur_fumee_entree: ['entree', 'Détecteur de fumée entrée', 'Détecteur de fumée', ['binary_sensor.detecteur_fumee_entree', 'sensor.detecteur_fumee_entree_pile', 'sensor.detecteur_fumee_entree_lien']],
  detecteur_co_salon: ['salon', 'Détecteur de monoxyde salon', 'Détecteur de monoxyde', ['binary_sensor.detecteur_co_salon', 'sensor.detecteur_co_salon_pile']],
  detecteur_fuite_evier: ['cuisine', 'Détecteur de fuite évier', 'Détecteur de fuite', ['binary_sensor.fuite_evier', 'sensor.fuite_evier_pile']],
  detecteur_fuite_lave_linge: ['sdb', 'Détecteur de fuite lave-linge', 'Détecteur de fuite', ['binary_sensor.fuite_lave_linge', 'sensor.fuite_lave_linge_pile']],
  detecteur_fuite_chauffe_eau: ['technique', 'Détecteur de fuite chauffe-eau', 'Détecteur de fuite', ['binary_sensor.fuite_chauffe_eau', 'sensor.fuite_chauffe_eau_pile']],
  radar_bureau: ['bureau', 'Radar bureau', 'Radar de présence', ['binary_sensor.radar_bureau']],
  mouvement_salon: ['salon', 'Détecteur de mouvement salon', 'Détecteur de mouvement', ['binary_sensor.mouvement_salon', 'sensor.mouvement_salon_pile']],
  mouvement_entree: ['entree', 'Détecteur de mouvement entrée', 'Détecteur de mouvement', ['binary_sensor.mouvement_entree', 'sensor.mouvement_entree_pile']],
  bouton_salon: ['salon', 'Bouton salon', 'Bouton sans fil', ['sensor.bouton_salon_pile']],
  // Un binaire À PART (audit du 19/10, point 15) : la vibration du lave-linge, d'aucun groupe — sa carte, dans Maison.
  vibration_cuisine: ['cuisine', 'Capteur de vibration', 'Capteur de vibration', ['binary_sensor.lave_linge_vibration']],
  plante_dracaena: ['technique', 'Dracaena Marginata', 'Capteur de plante', ['sensor.dracaena_marginata_humidite_du_sol', 'sensor.dracaena_marginata_temperature', 'sensor.dracaena_marginata_lumiere', 'sensor.dracaena_marginata_conductivite', 'sensor.dracaena_marginata_pile']],
  plante_schefflera: ['technique', 'Schefflera', 'Capteur de plante', ['sensor.schefflera_humidite_du_sol', 'sensor.schefflera_temperature', 'sensor.schefflera_lumiere', 'sensor.schefflera_conductivite', 'sensor.schefflera_pile']],
};
const appareilCapteurDemo = (id) => Object.keys(APPAREILS_CAPTEURS_DEMO).find(d => APPAREILS_CAPTEURS_DEMO[d][3].includes(id)) || null;
/** La plateforme et la catégorie d'une entité de ces appareils : Zigbee2MQTT ou Bluetooth, les piles en diagnostic ; sinon celles de la démo. */
const metaCapteurDemo = (id) => { const d = appareilCapteurDemo(id); return d ? { platform: d.indexOf('plante_') === 0 ? 'xiaomi_ble' : 'mqtt', category: /(^sensor\.pile_|_pile$)/.test(id) ? 'diagnostic' : null } : { platform: 'demo', category: null }; };
// Les entités SANS appareil (C21, C28) : un modèle « Besoin eau » et la vigilance MeteoAlarm — l'index dit leur plateforme.
const SANS_APPAREIL_DEMO = { 'binary_sensor.basilic_besoin_eau': 'template', 'binary_sensor.meteoalarm': 'meteoalarm', 'sensor.paris_weather_alert': 'meteo_france',
  // Un planning de scheduler-component (26/10) : sa plateforme, `scheduler`, est ce qui le reconnaît.
  'switch.schedule_radiateur_bureau': 'scheduler',
  // La liste de courses de Home Assistant (ADR 0315) : sa plateforme, `shopping_list`, lui donne sa carte, à part des rappels.
  'todo.courses': 'shopping_list' };
// Atmo France (chantier G4, ADR 0303) : les entités de son SERVICE, sans pièce — sa plateforme, `atmofrance`, dit l'échelle.
const ATMO_DEMO = ['sensor.qualite_globale_paris', 'sensor.qualite_globale_paris_j_1', 'sensor.qualite_globale_pollen_paris', 'sensor.niveau_gramine_paris', 'sensor.niveau_ambroisie_paris'];
// Les binaires dont la démo tient l'histoire du jour : ceux de ces appareils, et le mouvement de la caméra.
const CAPTEURS_DEMO = new Set([...Object.keys(APPAREILS_CAPTEURS_DEMO).flatMap(d => APPAREILS_CAPTEURS_DEMO[d][3]).filter(id => id.indexOf('binary_sensor.') === 0), 'binary_sensor.camera_entree_mouvement', 'binary_sensor.camera_entree_personne', 'binary_sensor.camera_entree_pleurs']);

/** Les états de ces capteurs, et ce qu'ils changent aux états d'avant : « depuis quand » (`last_changed`) et la fumée muette. */
function etatsCapteursDemo(states) {
  const t = horlogeCapteurs();
  const iso = (ms) => new Date(ms).toISOString();
  const depuis = (etat, ms) => ({ ...etat, last_changed: iso(ms), last_updated: iso(ms) });
  const pile = (nom, n) => s(n, { friendly_name: etiquette(nom) + ' ' + etiquette('pile'), device_class: 'battery', unit_of_measurement: '%' });
  const plante = (nom, quoi, v, classe, unite) => s(v, { friendly_name: etiquette(nom) + ' ' + etiquette(quoi), ...(classe ? { device_class: classe } : {}), unit_of_measurement: unite });
  const samedi = samediCapteurs(t);
  const muette = (etat) => depuis({ ...etat, state: 'unavailable' }, samedi);
  return {
    // Les ouvrants ouverts : la baie depuis 47 minutes, la fenêtre de la chambre depuis 2 h 10 (`last_changed`, ce que la carte Ouvertures lit, § 3.1).
    'binary_sensor.baie_vitree': depuis(states['binary_sensor.baie_vitree'], t - 47 * MINUTE_MS),
    'binary_sensor.fenetre_chambre': depuis(states['binary_sensor.fenetre_chambre'], t - 130 * MINUTE_MS),
    /* La poignée de la fenêtre de la chambre (lot G, ADR 0409, M9) : un `sensor` à trois positions, comme en publient les poignées à
     * capteur. Ouverte en grand à 2 h 10, rabattue en position basculée il y a 52 minutes : le contact, lui, dit « ouverte » depuis le début. */
    'sensor.fenetre_chambre_poignee': depuis(s('tilted', { friendly_name: 'Fenêtre chambre Poignée', device_class: 'enum', options: ['closed', 'tilted', 'open'] }), t - 52 * MINUTE_MS),
    'binary_sensor.porte_entree_sabotage': s('off', { friendly_name: etiquette('Contact porte entrée') + ' ' + etiquette('sabotage'), device_class: 'tamper' }),
    // Lot C (ADR 0405) : le bouton de test du détecteur de la cuisine (M3) ; la qualité du lien de celui de l'entrée, muette avec lui (C23).
    'button.detecteur_fumee_test': s('unknown', { friendly_name: etiquette('Détecteur de fumée cuisine') + ' ' + etiquette('test') }),
    'button.detecteur_fumee_silence': s('unknown', { friendly_name: etiquette('Détecteur de fumée cuisine') + ' ' + etiquette('silence') }),
    'sensor.detecteur_fumee_entree_lien': muette(s(38, { friendly_name: etiquette('Détecteur de fumée entrée') + ' ' + etiquette('qualité du lien'), unit_of_measurement: 'lqi', state_class: 'measurement' })),
    'sensor.baie_vitree_pile': pile('Contact baie vitrée', 96), 'sensor.fenetre_salon_pile': pile('Contact fenêtre salon', 88), 'sensor.fenetre_chambre_pile': pile('Contact fenêtre chambre', 12),
    'sensor.porte_garage_pile': pile('Contact porte de garage', 72), 'sensor.porte_service_pile': pile('Contact porte de service', 64),
    // La fumée de l'entrée est MUETTE depuis 14:05 (C4) ; les détecteurs gardent leur pile.
    'binary_sensor.detecteur_fumee_entree': depuis({ ...states['binary_sensor.detecteur_fumee_entree'], state: 'unavailable' }, avantCapteurs(t, 14, 5, 60)),
    'sensor.detecteur_fumee_pile': pile('Détecteur de fumée cuisine', 92), 'sensor.detecteur_fumee_entree_pile': pile('Détecteur de fumée entrée', 88), 'sensor.detecteur_co_salon_pile': pile('Détecteur de monoxyde salon', 76),
    // La présence : le radar du bureau allumé depuis 47 minutes ; le salon retombé il y a deux minutes et demie ; l'entrée il y a deux heures.
    'binary_sensor.radar_bureau': depuis(s('on', { friendly_name: 'Radar bureau', device_class: 'occupancy' }), t - 47 * MINUTE_MS),
    'binary_sensor.mouvement_salon': depuis(s('off', { friendly_name: 'Détecteur de mouvement salon', device_class: 'motion' }), t - 2.5 * MINUTE_MS),
    'binary_sensor.mouvement_entree': depuis(states['binary_sensor.mouvement_entree'], t - 124 * MINUTE_MS),
    'sensor.mouvement_salon_pile': pile('Détecteur de mouvement salon', 91), 'sensor.mouvement_entree_pile': pile('Détecteur de mouvement entrée', 67),
    // Sans appareil : la vigilance, éteinte, et le « Besoin eau » d'un modèle.
    'binary_sensor.meteoalarm': s('off', { friendly_name: 'MeteoAlarm', device_class: 'safety', attribution: 'Information provided by MeteoAlarm' }),
    'binary_sensor.basilic_besoin_eau': s('off', { friendly_name: 'Basilic besoin eau', device_class: 'moisture' }),
    /* Une vigilance ACTIVE, avec son niveau (audit du 19/10, point 15 ; décision D3) : le capteur d'alerte de Météo-France, en jaune pour le
     * vent — Dehors a « 1 à regarder ». Ses phénomènes sont des attributs, tels que l'intégration les nomme. */
    'sensor.paris_weather_alert': s('Jaune', { friendly_name: 'Vigilance Météo-France', 'Vent violent': 'Jaune', 'Orages': 'Vert', 'Pluie-inondation': 'Vert' }),
    'binary_sensor.lave_linge_vibration': s('off', { friendly_name: 'Lave-linge vibration', device_class: 'vibration' }),
    // Les plantes découvertes (C29) : le Dracaena, qui manque de lumière ; le Schefflera, muet depuis samedi 14:05.
    'sensor.dracaena_marginata_humidite_du_sol': plante('Dracaena Marginata', 'humidité du sol', 28, 'moisture', '%'),
    'sensor.dracaena_marginata_temperature': plante('Dracaena Marginata', 'température', 19.5, 'temperature', '°C'),
    'sensor.dracaena_marginata_lumiere': plante('Dracaena Marginata', 'lumière', 84, 'illuminance', 'lx'),
    'sensor.dracaena_marginata_conductivite': plante('Dracaena Marginata', 'conductivité', 784, 'conductivity', 'µS/cm'),
    'sensor.dracaena_marginata_pile': plante('Dracaena Marginata', 'pile', 100, 'battery', '%'),
    'sensor.schefflera_humidite_du_sol': muette(plante('Schefflera', 'humidité du sol', 12, 'moisture', '%')),
    'sensor.schefflera_temperature': muette(plante('Schefflera', 'température', 20.1, 'temperature', '°C')),
    'sensor.schefflera_lumiere': muette(plante('Schefflera', 'lumière', 310, 'illuminance', 'lx')),
    'sensor.schefflera_conductivite': muette(plante('Schefflera', 'conductivité', 520, 'conductivity', 'µS/cm')),
    'sensor.schefflera_pile': muette(plante('Schefflera', 'pile', 4, 'battery', '%')),
    // Le bouton du salon : la troisième pile à changer.
    'sensor.bouton_salon_pile': pile('Bouton salon', 14),
  };
}

/** Ce que le journal de Home Assistant a vu des détecteurs de présence (ADR 0031), à l'instant `t` : le salon il y a 3 minutes, le radar
 *  du bureau depuis 47 minutes, l'entrée il y a deux heures. Les lignes de la caméra restent celles d'avant. */
function journalCapteursDemo(t) {
  const ilYA = (min) => (t - min * MINUTE_MS) / 1000;
  return [
    { when: ilYA(2.9), entity_id: 'binary_sensor.mouvement_salon', state: 'on', name: etiquette('Détecteur de mouvement salon') },
    { when: ilYA(2.5), entity_id: 'binary_sensor.mouvement_salon', state: 'off', name: etiquette('Détecteur de mouvement salon') },
    { when: ilYA(47), entity_id: 'binary_sensor.radar_bureau', state: 'on', name: etiquette('Radar bureau') },
    { when: ilYA(125), entity_id: 'binary_sensor.mouvement_entree', state: 'on', name: etiquette('Mouvement entrée') },
    { when: ilYA(124), entity_id: 'binary_sensor.mouvement_entree', state: 'off', name: etiquette('Mouvement entrée') },
  ];
}

/* L'histoire du JOUR des binaires (§ 9, § 12) : ce que les popups des groupes et la fiche d'un binaire lisent, de minuit à maintenant —
 * les ouvertures de la journée, la fumée de l'entrée qui se tait à 14:05, les passages devant les détecteurs. `[instant, état]`, à
 * l'horloge des capteurs ; un binaire absent d'ici n'a pas changé de la journée. */
const HISTOIRES_CAPTEURS_DEMO = (t) => {
  // Un passage du matin, seulement s'il est fini avant l'épisode en cours : une démo ouverte tôt n'en garde que l'épisode.
  const matin = (h1, m1, h2, m2, avant) => (aJour(t, 0, h2, m2) < avant ? [[aJour(t, 0, h1, m1), 'on'], [aJour(t, 0, h2, m2), 'off']] : []);
  /* Les six jours d'avant (ADR 0388) : la semaine de la popup d'une ouverture — `n` ouvertures par jour, de 07:40 à 21:30, de
   * `duree` à `duree + 2` minutes chacune. Aujourd'hui garde ses passages à lui, plus bas. */
  const semaine = (comptes, duree) => comptes.flatMap((n, k) => Array.from({ length: n }, (_, i) => {
    const min = 460 + Math.round(i * 830 / n) + (k * 7) % 23;
    const a = aJour(t, k - comptes.length, Math.floor(min / 60), min % 60);
    return [[a, 'on'], [a + (duree + (i % 3)) * MINUTE_MS, 'off']];
  }).flat());
  return {
    'binary_sensor.baie_vitree': [...semaine([3, 2, 4, 1, 3, 5], 6), ...matin(8, 12, 8, 19, t - 47 * MINUTE_MS), [t - 47 * MINUTE_MS, 'on']],
    'binary_sensor.fenetre_chambre': [...semaine([1, 1, 2, 1, 1, 1], 20), [t - 130 * MINUTE_MS, 'on']],
    'binary_sensor.porte_entree': [...semaine([6, 4, 9, 5, 7, 12], 2), [aJour(t, 0, 8, 12), 'on'], [aJour(t, 0, 8, 15), 'off'], [aJour(t, 0, 12, 40), 'on'], [aJour(t, 0, 12, 41), 'off']],
    'binary_sensor.fenetre_salon': semaine([2, 0, 1, 2, 1, 3], 12),
    'binary_sensor.porte_garage': semaine([2, 2, 1, 3, 2, 4], 3),
    'binary_sensor.detecteur_fumee_entree': [[avantCapteurs(t, 14, 5, 60), 'unavailable']],
    'binary_sensor.mouvement_salon': [...matin(7, 30, 7, 34, t - 3 * MINUTE_MS), [t - 2.9 * MINUTE_MS, 'on'], [t - 2.5 * MINUTE_MS, 'off']],
    'binary_sensor.radar_bureau': [...matin(9, 2, 11, 48, t - 47 * MINUTE_MS), [t - 47 * MINUTE_MS, 'on']],
    'binary_sensor.mouvement_entree': [[t - 125 * MINUTE_MS, 'on'], [t - 124 * MINUTE_MS, 'off']],
    /* La dernière heure de la caméra de l'entrée (lot G, M18) : du mouvement à -52 et -31 min, une personne à -41, des pleurs de
     * -27 à -24 puis un autre court à -9 ; plus rien depuis le passage d'il y a 3 minutes. */
    'binary_sensor.camera_entree_mouvement': [[t - 52 * MINUTE_MS, 'on'], [t - 51 * MINUTE_MS, 'off'], [t - 31 * MINUTE_MS, 'on'], [t - 29.5 * MINUTE_MS, 'off'],
      [t - 3 * MINUTE_MS, 'on'], [t - 2.5 * MINUTE_MS, 'off']],
    'binary_sensor.camera_entree_personne': [[t - 41 * MINUTE_MS, 'on'], [t - 40 * MINUTE_MS, 'off']],
    'binary_sensor.camera_entree_pleurs': [[t - 27 * MINUTE_MS, 'on'], [t - 24 * MINUTE_MS, 'off'], [t - 9 * MINUTE_MS, 'on'], [t - 8 * MINUTE_MS, 'off']],
  };
};
/** La poignée de la fenêtre de la chambre (M9) : `history/period` d'un capteur à trois positions — son état au début, puis chaque geste. */
const POIGNEE_DEMO = 'sensor.fenetre_chambre_poignee';
function historiquePoigneeDemo(id, t0, t1) {
  const t = horlogeCapteurs();
  const geste = [[t - 130 * MINUTE_MS, 'open'], [t - 52 * MINUTE_MS, 'tilted']];
  const avant = geste.filter(p => p[0] <= t0).pop();
  const debut = avant ? avant[1] : 'closed';
  return [[{ entity_id: id, state: debut, last_changed: new Date(t0).toISOString() },
    ...geste.filter(([ms]) => ms > t0 && ms <= t1).map(([ms, etat]) => ({ state: etat, last_changed: new Date(ms).toISOString() }))]];
}
/**
 * La console du salon (M22) : `history/period` AVEC attributs. Une séance de 20 min (jeu), une application de 10 min (Netflix : ne
 * compte pas), puis le jeu en cours depuis une heure — 20 + 60 = 1 h 20. L'horloge est celle des médias.
 */
const UNE_MINUTE_DEMO = 60000;
/** L'électroménager de la démo (M1) : `[minutes avant maintenant, état]` — le sèche-linge a tourné puis fini il y a 25 min, sa porte fermée depuis 95 min. */
const HISTOIRE_ELECTRO_DEMO = {
  'sensor.seche_linge_etat': [[-300, 'idle'], [-150, 'in_use'], [-25, 'program_ended']],
  'binary_sensor.seche_linge_porte': [[-160, 'on'], [-95, 'off']],
  'sensor.lave_linge_etat': [[-120, 'ready'], [-30, 'run']],
  'binary_sensor.lave_linge_porte': [[-60, 'on'], [-35, 'off']],
};
function historiqueElectroDemo(id, t0, t1) {
  const t = Date.now();
  const suite = HISTOIRE_ELECTRO_DEMO[id].map(([m, etat]) => [t + m * UNE_MINUTE_DEMO, etat]);
  const avant = suite.filter(p => p[0] <= t0).pop();
  return [[{ entity_id: id, state: avant ? avant[1] : suite[0][1], last_changed: new Date(t0).toISOString() },
    ...suite.filter(([ms]) => ms > t0 && ms <= t1).map(([ms, etat]) => ({ state: etat, last_changed: new Date(ms).toISOString() }))]];
}
const CONSOLE_DEMO = 'media_player.console_salon';
function historiqueConsoleDemo(id, t0, t1) {
  const t = horlogeMedias();
  const MIN = 60000;
  const seances = [[t - 190 * MIN, 'off', null], [t - 150 * MIN, 'playing', 'game'], [t - 130 * MIN, 'off', null], [t - 110 * MIN, 'playing', 'app'],
    [t - 100 * MIN, 'off', null], [t - 60 * MIN, 'playing', 'game']];
  const avant = seances.filter(p => p[0] <= t0).pop();
  const point = ([ms, etat, type]) => ({ state: etat, last_changed: new Date(ms).toISOString(), attributes: type ? { media_content_type: type } : {} });
  return [[{ ...point(avant || [t0, 'off', null]), entity_id: id, last_changed: new Date(avant ? Math.max(avant[0], t0) : t0).toISOString() },
    ...seances.filter(([ms]) => ms > t0 && ms <= t1).map(point)]];
}
/** `history/period`, la forme minimale : une liste par binaire, son état à `t0` d'abord (nommé), puis chaque changement jusqu'à `t1`. */
function historiqueCapteursDemo(ids, t0, t1, states) {
  const scripts = HISTOIRES_CAPTEURS_DEMO(horlogeCapteurs());
  const contraire = (etat) => (etat === 'on' ? 'off' : etat === 'off' ? 'on' : 'off');
  return ids.filter(id => states[id]).map(id => {
    const changements = (scripts[id] || []).filter(([ms]) => ms > t0 && ms <= t1).sort((a, b) => a[0] - b[0]).filter((c, i, l) => !i || c[1] !== l[i - 1][1]);
    const debut = changements.length ? contraire(changements[0][1]) : String(states[id].state);
    return [{ entity_id: id, state: debut, last_changed: new Date(t0).toISOString() }, ...changements.map(([ms, etat]) => ({ state: etat, last_changed: new Date(ms).toISOString() }))];
  });
}

/* Open Plantbook, simulé (ADR 0390) : l'intégration `openplantbook` de Home Assistant publie `search` et `get` (l'index de la démo), et
 * la démo répond à leur place — elle n'appelle personne. Dix espèces de plantes d'intérieur, leurs plages INVENTÉES pour la démo
 * (vraisemblables, pas celles d'Open Plantbook) ; le dessin de leur genre (ADR 0391) sert de photo. `search` rend `{ pid: display_pid }`,
 * `get` la fiche de l'espèce, comme l'intégration. */
const ESPECES_DEMO = [
  ['dracaena marginata', 'Dracaena marginata', 'dragonnier', 'dracaena', [15, 60], [12, 32], [1500, 30000], [350, 1500]],
  ['dracaena fragrans', 'Dracaena fragrans', 'dragonnier', 'dracaena', [15, 60], [13, 30], [1500, 25000], [350, 1500]],
  ['dracaena reflexa', 'Dracaena reflexa', 'dragonnier', 'dracaena', [20, 60], [15, 32], [2000, 35000], [350, 1500]],
  ['dracaena sanderiana', 'Dracaena sanderiana', 'bambou', 'dracaena', [20, 70], [15, 32], [1000, 20000], [300, 1200]],
  ['schefflera arboricola', 'Schefflera arboricola', 'arbre ombrelle', 'schefflera', [15, 60], [10, 32], [2000, 35000], [350, 1800]],
  ['schefflera actinophylla', 'Schefflera actinophylla', 'arbre ombrelle', 'schefflera', [15, 60], [12, 32], [2500, 40000], [350, 1800]],
  ['ocimum basilicum', 'Ocimum basilicum', 'basilic', 'aromatique', [25, 60], [15, 32], [3000, 60000], [350, 2000]],
  ['ficus lyrata', 'Ficus lyrata', 'figuier lyre', 'ficus', [20, 60], [12, 32], [2500, 40000], [350, 2000]],
  ['ficus benjamina', 'Ficus benjamina', 'figuier pleureur', 'ficus', [15, 60], [13, 32], [2000, 35000], [350, 2000]],
  ['monstera deliciosa', 'Monstera deliciosa', 'monstera', 'monstera', [15, 60], [12, 32], [1500, 30000], [350, 2000]],
];
/* En minuscules : les noms et les alias de la démo n'ont pas d'accent. Rien d'importé de `outils.js` : la démo, chargée à la demande,
 * le sortirait du démarrage dans un morceau partagé (tests/lot14_chargement). */
const minuscules = (s) => String(s || '').toLowerCase().trim();
export function plantbookDemo(service, data) {
  if (service === 'search') {
    const q = minuscules(data && data.alias);
    return Object.fromEntries(ESPECES_DEMO.filter(e => q && (e[0] + ' ' + e[2]).indexOf(q) >= 0).map(e => [e[0], e[1]]));
  }
  const e = ESPECES_DEMO.find(x => x[0] === minuscules(data && data.species));
  if (!e) return {};
  const [pid, nom, alias, img, hum, temp, lux, cond] = e;
  return { pid, display_pid: nom, alias, category: null, image_url: img ? './plantes/' + img + '.svg' : null,
    min_soil_moist: hum[0], max_soil_moist: hum[1], min_temp: temp[0], max_temp: temp[1], min_light_lux: lux[0], max_light_lux: lux[1],
    min_soil_ec: cond[0], max_soil_ec: cond[1] };
}

/* Les statistiques de la plante MUETTE (§ 7.3, § 12) : ses relevés à l'heure jusqu'à samedi 14:05, plus rien après — le sol descendu de 30 à
 * 12 %, la pile de 6 à 4 %. C'est ce que lit sa fiche : « Dernier relevé samedi 14:05 : sol à 12 % », « Changez la pile. ». */
const STATS_PLANTES_DEMO = { 'sensor.schefflera_humidite_du_sol': [30, 12], 'sensor.schefflera_pile': [6, 4] };
function statsPlanteDemo(id, msg) {
  const [de, a] = STATS_PLANTES_DEMO[id];
  const fin = samediCapteurs(horlogeCapteurs());
  const t0 = Date.parse(msg.start_time);
  const lignes = [];
  for (let debut = Math.ceil(t0 / 3600e3) * 3600e3; debut + 3600e3 <= fin; debut += 3600e3) {
    // De `de` à `a`, au fil des heures ; la dernière tranche dit `a`.
    const f = debut + 2 * 3600e3 > fin ? 0 : (fin - debut - 3600e3) / (fin - t0 || 1);
    lignes.push({ start: debut, end: debut + 3600e3, mean: Math.round((a + (de - a) * f) * 10) / 10 });
  }
  return lignes;
}

/**
 * La maison des capteurs binaires, des plantes et des piles (§ 12), son horloge réglée, pour tests/demo_capteurs.test.mjs : les
 * états, l'index, le journal des détecteurs de présence, l'histoire du jour, les statistiques et les pièces de Loggia.
 */
export function maisonCapteursDemo({ quand = null } = {}) {
  const t = quand == null ? Date.now() : Number(quand);
  horlogeCapteurs = () => t;
  const states = etatsInitiaux();
  return { states, index: () => indexDemo(states), journal: () => journalCapteursDemo(t), historique: (chemin) => historiqueDemo(chemin, states),
    statistiques: (msg) => statistiquesDemo(msg), pieces: configDemo().loggia_rooms };
}

/* ── Les médias de la démo (chantier Médias, § 8 ; M1, M9, M13) ───────────────
 *
 * Les lecteurs de sa maquette « Cartes médias » entrent dans la maison, aux
 * côtés de la TV du salon et de l'Enceinte salon qui restent :
 *  - l'Apple TV de la chambre, éteinte, ses dix-neuf applications et sa
 *    `remote.` : « Allumer » la met en « Rien en lecture », une appli la réveille
 *    et devient sa source ;
 *  - l'Echo Dot de la chambre, en lecture, une file de trois morceaux (les
 *    titres, l'artiste et les durées de la maquette, une pochette par morceau),
 *    volume 30 % — DEUX entités, comme chez lui : l'officielle (« Alexa
 *    Devices », les bits 5644, les `notify` « Annoncer » et « Parler », la
 *    prochaine alarme) et la jumelle HACS (`alexa_media`, 318399), que
 *    l'appariement retrouve par leurs mots (M1 B, M14) — ce que le registre ne
 *    dit pas, l'identifiant de l'appareil, se lit dans leurs noms ;
 *  - l'Echo de la cuisine d'avant devient une jumelle HACS SANS officielle, rien
 *    en lecture : une phrase de la maquette la fait jouer, et son annonce passe
 *    par le service `notify.alexa_media` (M9) ;
 *  - l'Echo Show du salon, en pause sur une radio sans durée (« En direct ») ;
 *  - l'Echo Dot du bureau, indisponible depuis 14:05 — l'état que la maquette
 *    n'avait pas (1h, l'appel, ne se construit pas : M3) ;
 *  - « Partout », le groupe, officiel, rien en lecture, et sa `notify`
 *    « Annoncer » : « Toute la maison ».
 * Le faux serveur répond à chaque service de § 7.2 (`gesteMediaDemo`) : la
 * lecture et la pause, la file (suivant, précédent), le volume et le muet, la
 * marche et l'arrêt, `select_source`, la phrase (`custom` : la file change si la
 * phrase nomme un des quatre titres), `media_seek`, `shuffle_set`, `repeat_set` ;
 * une annonce (`notify`) ne change aucun état — Home Assistant ne raconte pas une
 * annonce. La position avance avec l'heure de la démo (`media_position_updated_at`).
 * Un lecteur mort reste mort. Les heures suivent l'horloge des médias
 * (`maisonMediasDemo` la règle).
 */
let horlogeMedias = () => Date.now();
const avantMedias = (t, h, m, recul) => Math.min(aJour(t, 0, h, m), t - recul * MINUTE_MS);
/* Les morceaux de sa maquette : le titre, l'artiste, la durée (null : une radio, sans durée), la teinte de la pochette. */
const MORCEAUX_DEMO = {
  xib: { titre: 'Bin K’uchul Xibalba', artiste: 'Metal_Chaos', duree: 256, teinte: '150,104,58' },
  temple: { titre: 'Templo de obsidiana', artiste: 'Metal_Chaos', duree: 231, teinte: '128,76,52' },
  ruinas: { titre: 'Ruinas', artiste: 'Metal_Chaos', duree: 298, teinte: '102,90,72' },
  inter: { titre: 'France Inter', artiste: 'Radio', duree: null, teinte: '186,72,98' },
  soir: { titre: 'Playlist du soir', artiste: 'Amazon Music', duree: 214, teinte: '92,100,186' },
  bruit: { titre: 'Bruit blanc', artiste: 'Sons pour dormir', duree: null, teinte: '112,132,152' },
  dodo: { titre: 'Musique pour dormir', artiste: 'Amazon Music', duree: 1800, teinte: '70,96,140' },
};
/* Les quatre phrases de sa maquette, et le morceau que chacune lance (M19) : une phrase pour Alexa qui nomme l'un d'eux. */
const PHRASES_MEDIAS_DEMO = [['Playlist du soir', 'soir'], ['France Inter', 'inter'], ['Bruit blanc', 'bruit'], ['Musique pour dormir', 'dodo']];
/* La pochette d'un morceau : un SVG de la teinte de la maquette, servi en adresse `data:` — de la même origine, donc lisible par le
 * canvas de la teinte (pochette.js) : la carte se teinte comme chez lui. */
const pochetteDemo = (teinte) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="rgb(' + teinte + ')"/><circle cx="48" cy="48" r="26" fill="rgba(0,0,0,.35)"/><circle cx="48" cy="48" r="5" fill="rgba(255,255,255,.9)"/></svg>');
/* Les dix-neuf applications de l'Apple TV, telles qu'une Apple TV les écrit (`source_list`). */
const APPLIS_ATV_DEMO = ['App Store', 'Arcade', 'Crunchyroll', 'Disney+', 'FaceTime', 'Forme', 'Free TV', 'HBO Max', 'Netflix', 'YouTube', 'Prime Video', 'Apple TV', 'Musique', 'Photos', 'Plex', 'Arte', 'France TV', 'Podcasts', 'Infuse'];
/* Les appareils : `[zone, nom, modèle, intégration, [entités], empreintes]`. L'Echo Dot de la chambre est DEUX appareils, comme chez
 * lui, et les deux portent la même EMPREINTE — ce que le serveur fait du numéro de série que les deux intégrations écrivent au registre
 * (discovery.py) : c'est par elle que `resolveMedia` les apparie ; les mots des noms ne sont que le repli. « Partout » n'a pas de zone,
 * et son modèle est celui que les deux intégrations écrivent pour un groupe d'enceintes, « Speaker Group » : c'est à lui que le groupe
 * se reconnaît (ADR 0209). L'empreinte de la démo est une valeur inventée, de la forme de celles du serveur. */
const EMPREINTE_ECHO_DOT_DEMO = '3f9a1c7e5b2d';
// En deux morceaux : un nom de plateforme n'est pas un dessin cité (la garde `dessins_rares` lit les mots entre guillemets).
const PLATEFORME_CONSOLE_DEMO = 'x' + 'box';
const APPAREILS_MEDIAS_DEMO = {
  apple_tv_chambre: ['chambre', 'Apple TV Chambre', 'Apple TV 4K', 'apple_tv', ['media_player.apple_tv_chambre', 'remote.apple_tv_chambre']],
  echo_dot_chambre: ['chambre', 'Echo Dot - Chambre', 'Echo Dot (3e génération)', 'alexa_devices', ['media_player.chambre_echo_dot', 'notify.chambre_echo_dot_annoncer', 'notify.chambre_echo_dot_parler', 'sensor.chambre_echo_dot_prochaine_alarme', 'switch.chambre_echo_dot_annonces'], [EMPREINTE_ECHO_DOT_DEMO]],
  echo_dot_chambre_hacs: ['chambre', 'Echo Dot Chambre', 'Echo Dot', 'alexa_media', ['media_player.echo_dot_chambre'], [EMPREINTE_ECHO_DOT_DEMO]],
  echo_cuisine: ['cuisine', 'Echo de la cuisine', 'Echo', 'alexa_media', ['media_player.echo_cuisine']],
  echo_show_salon: ['salon', 'Echo Show Salon', 'Echo Show', 'alexa_media', ['media_player.echo_show']],
  echo_dot_bureau: ['bureau', 'Echo Dot - Bureau', 'Echo Dot (3e génération)', 'alexa_devices', ['media_player.bureau_echo_dot']],
  console_salon: ['salon', 'Console Salon', 'Xbox Series X', PLATEFORME_CONSOLE_DEMO, ['media_player.console_salon']],
  partout: [null, 'Partout', 'Speaker Group', 'alexa_devices', ['media_player.partout', 'notify.partout_annoncer']],
};
/* La fin d'un minuteur de lecteur (ADR 0341), comme le serveur (`fin_lecteur`, minuteurs.py) : `turn_off` si l'entité le sait et
 * n'est pas une Echo, sinon `media_pause`, sinon `media_stop`. Recopiée de `finServeur` (minuteurmedia.js), que la démo n'importe
 * pas : un module du démarrage tiré par la démo sortirait du boot dans un morceau à part (tests/minuteurmedia.test.mjs les compare). */
export function finMinuteurLecteurDemo(bits, plateforme) {
  const b = Number(bits) || 0;
  const alexa = plateforme === 'alexa_devices' || plateforme === 'alexa_media';
  if ((b & 256) && !alexa) return { quoi: 'eteindre', service: 'turn_off' };
  if (b & 1) return { quoi: 'arreter', service: 'media_pause' };
  if (b & 4096) return { quoi: 'arreter', service: 'media_stop' };
  return { quoi: 'eteindre', service: 'turn_off' };
}
const appareilMediaDemo = (id) => Object.keys(APPAREILS_MEDIAS_DEMO).find(d => APPAREILS_MEDIAS_DEMO[d][4].includes(id)) || null;
/* La jumelle d'un lecteur de la démo : l'autre entité `media_player` qui partage son empreinte. Le faux serveur fait miroiter l'état
 * d'un geste sur les deux (lecture, pause, le volume) : chez lui, les deux intégrations lisent la même enceinte. */
const jumelleMediaDemo = (id) => {
  const d = appareilMediaDemo(id);
  const e = d && APPAREILS_MEDIAS_DEMO[d][5];
  if (!e) return null;
  const autre = Object.keys(APPAREILS_MEDIAS_DEMO).find(x => x !== d && APPAREILS_MEDIAS_DEMO[x][5] && APPAREILS_MEDIAS_DEMO[x][5].some(v => e.indexOf(v) >= 0));
  return autre ? APPAREILS_MEDIAS_DEMO[autre][4].find(x => x.indexOf('media_player.') === 0) || null : null;
};
/* La plateforme d'une entité d'un lecteur, et la clé de traduction de ses `notify` — c'est à elle que l'appariement reconnaît
 * « Annoncer » (`announce`) : rien ne se devine au nom. */
// Le prochain réveil de l'Echo porte sa clé, `next_alarm` (P4, ADR 0382) : la fiche le lit sous le volume.
const metaMediaDemo = (id) => { const d = appareilMediaDemo(id); return d ? { platform: APPAREILS_MEDIAS_DEMO[d][3], key: /_annoncer$/.test(id) ? 'announce' : /_parler$/.test(id) ? 'speak' : /_prochaine_alarme$/.test(id) ? 'next_alarm' : null } : {}; };
/* La file de chaque Echo qui en a une : les morceaux, et celui qui joue. */
const FILES_MEDIAS_DEMO = { 'media_player.echo_dot_chambre': { file: ['xib', 'temple', 'ruinas'], i: 0 } };
/* Ce qu'un morceau pose sur l'entité qui le joue : le titre, l'artiste, le genre, la pochette ; la durée et la position publiée à `t`
 * quand il en a une — une radio n'en a pas. */
function attributsMorceau(cle, pos, t) {
  const m = MORCEAUX_DEMO[cle];
  return { media_title: m.titre, media_artist: m.artiste, media_content_type: m.duree ? 'music' : 'channel', entity_picture: pochetteDemo(m.teinte),
    media_duration: m.duree, media_position: m.duree ? pos : null, media_position_updated_at: m.duree ? new Date(t).toISOString() : null };
}
/* La position du moment d'un lecteur de la démo : celle qu'il a publiée, avancée du temps écoulé en lecture, bornée par la durée. */
function positionDemo(etat, t) {
  const a = (etat && etat.attributes) || {};
  if (a.media_position == null) return null;
  let p = Number(a.media_position) || 0;
  if (etat.state === 'playing' && a.media_position_updated_at) p += Math.max(0, (t - Date.parse(a.media_position_updated_at)) / 1000);
  return a.media_duration ? Math.min(p, Number(a.media_duration)) : p;
}
// Ce que la bibliothèque de la démo (`parcoursDemo`) sait jouer : un titre par identifiant.
const TITRES_PARCOURS_DEMO = { 'demo://radio/fip': ['FIP', true], 'demo://radio/inter': ['France Inter', true], 'demo://radio/classique': ['Radio Classique', true], 'demo://radio/nova': ['Nova', true],
  'demo://musique/gymnopedie': ['Gymnopedie n1', false], 'demo://musique/clair': ['Clair de Lune', false], 'demo://musique/arabesque': ['Arabesque n1', false] };
const RIEN_EN_LECTURE = { media_title: null, media_artist: null, media_content_type: null, entity_picture: null, media_duration: null, media_position: null, media_position_updated_at: null, app_name: null };

/** Les états des lecteurs de sa maquette, à l'horloge des médias. */
function etatsMediasDemo() {
  const t = horlogeMedias();
  const iso = (ms) => new Date(ms).toISOString();
  const depuis = (etat, ms) => ({ ...etat, last_changed: iso(ms), last_updated: iso(ms) });
  const soeur = (nom, quoi, attrs = {}) => s('unknown', { friendly_name: etiquette(nom) + ' ' + etiquette(quoi), ...attrs });
  return {
    // L'Apple TV de la chambre : éteinte, ses applications, sa télécommande sur le même appareil.
    'media_player.apple_tv_chambre': s('off', { friendly_name: 'Apple TV Chambre', supported_features: 450487, source_list: APPLIS_ATV_DEMO }),
    'remote.apple_tv_chambre': s('off', { friendly_name: 'Apple TV Chambre', supported_features: 0 }),
    // L'Echo Dot de la chambre, deux fois : l'officielle (le volume, le muet, les annonces ; ni lecture ni pause) et la jumelle HACS, qui joue.
    // Son volume suit le mode enfant (§ 10) : 30 % dans les heures du profil, déjà ramené au plafond du coucher (20 %) en dehors.
    'media_player.chambre_echo_dot': s('playing', { friendly_name: 'Echo Dot - Chambre', supported_features: 5644, volume_level: journeeEnfantDemo(ENFANT_CFG.profils[ENFANT_ZONE_DEMO], t).dans ? .3 : .2, device_class: 'speaker' }),
    'notify.chambre_echo_dot_annoncer': soeur('Echo Dot - Chambre', 'Annoncer'),
    'notify.chambre_echo_dot_parler': soeur('Echo Dot - Chambre', 'Parler'),
    // Un réveil demain à 06:45 (P4) : la fiche de l'Echo le dit sous le volume.
    'sensor.chambre_echo_dot_prochaine_alarme': { ...soeur('Echo Dot - Chambre', 'Prochaine alarme', { device_class: 'timestamp' }),
      state: (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(6, 45, 0, 0); return d.toISOString(); })() },
    // La sœur « Annonces » de l'officielle (chantier Mode enfant, E23) : un `switch`, allumé — « Recevoir les annonces ».
    'switch.chambre_echo_dot_annonces': { ...soeur('Echo Dot - Chambre', 'Annonces'), state: 'on' },
    'media_player.echo_dot_chambre': s('playing', { friendly_name: 'Echo Dot Chambre', supported_features: 318399, volume_level: journeeEnfantDemo(ENFANT_CFG.profils[ENFANT_ZONE_DEMO], t).dans ? .3 : .2, app_name: 'Amazon Music', shuffle: false, repeat: 'off', ...attributsMorceau('xib', 91, t) }),
    // L'Echo de la cuisine : la jumelle HACS seule, rien en lecture — une phrase de la maquette la fait jouer.
    'media_player.echo_cuisine': s('idle', { friendly_name: 'Echo de la cuisine', supported_features: 318399, volume_level: .35, shuffle: false, repeat: 'off' }),
    // L'Echo Show du salon : en pause sur une radio, sans durée.
    'media_player.echo_show': s('paused', { friendly_name: 'Echo Show Salon', supported_features: 318399, volume_level: .25, app_name: 'TuneIn', shuffle: false, repeat: 'off', ...attributsMorceau('inter', null, t) }),
    // La console du salon (lot G, M22) : un jeu en cours depuis une heure — la fiche dit « 1 h 20 de jeu aujourd'hui » sous le volume.
    'media_player.console_salon': depuis(s('playing', { friendly_name: 'Console Salon', supported_features: 21389, volume_level: .4, media_title: 'Forza Horizon', media_content_type: 'game' }), t - 60 * 60000),
    // L'Echo Dot du bureau : indisponible depuis 14:05, une heure au moins.
    'media_player.bureau_echo_dot': depuis(s('unavailable', { friendly_name: 'Echo Dot - Bureau', supported_features: 5644 }), avantMedias(t, 14, 5, 60)),
    // « Partout », le groupe : officiel, rien en lecture, et sa `notify` « Annoncer » — toute la maison.
    'media_player.partout': s('idle', { friendly_name: 'Partout', supported_features: 5644, volume_level: .4 }),
    'notify.partout_annoncer': soeur('Partout', 'Annoncer'),
    // Le compte Spotify (ADR 0344) : l'entité de l'intégration officielle, rien en lecture ; sa liste, les enceintes que Spotify Connect voit.
    'media_player.spotify_demo': s('idle', { friendly_name: 'Spotify', supported_features: 444983, volume_level: .3, source: null, source_list: ['Echo Show Salon', 'Echo de la cuisine', 'Echo Dot - Chambre', 'Partout'] }),
  };
}

/**
 * Ce que le faux serveur fait d'un service des médias (§ 7.2), à l'instant `t` : les retouches à poser, `[entité, état, attributs]`
 * — `état` nul garde l'état. Une annonce ou une phrase « Parler » (`notify`) ne change rien : Home Assistant ne raconte pas une
 * annonce. Un lecteur mort reste mort. Rien ne bascule à l'aveugle : `media_play` et `media_pause` sont deux services.
 */
export function gesteMediaDemo(states, domaine, service, data = {}, t = Date.now()) {
  const retouches = gesteMediaSeul(states, domaine, service, data, t);
  // La paire jumelle : l'état et le volume d'un geste se lisent sur les deux entités de la même enceinte, jamais le titre
  // (l'officielle n'en porte pas) ; une jumelle morte reste morte.
  const id = data.entity_id;
  const jumelle = typeof id === 'string' ? jumelleMediaDemo(id) : null;
  if (!jumelle || !states[jumelle] || states[jumelle].state === 'unavailable') return retouches;
  const miroir = [];
  retouches.forEach(([ent, etat, attrs]) => {
    if (ent !== id) return;
    const reflet = {};
    ['volume_level', 'is_volume_muted'].forEach(k => { if (attrs && k in attrs) reflet[k] = attrs[k]; });
    if (etat != null || Object.keys(reflet).length) miroir.push([jumelle, etat, reflet]);
  });
  return [...retouches, ...miroir];
}

/* Le geste sur UNE entité : ce que le faux serveur en fait, sans la jumelle. */
function gesteMediaSeul(states, domaine, service, data, t) {
  if (domaine === 'notify') return [];
  const id = data.entity_id;
  const cur = domaine === 'media_player' && typeof id === 'string' ? states[id] : null;
  if (!cur || cur.state === 'unavailable') return [];
  const a = cur.attributes || {};
  const iso = new Date(t).toISOString();
  const file = FILES_MEDIAS_DEMO[id];
  const joue = (cle, pos = 0) => [[id, 'playing', attributsMorceau(cle, pos, t)]];
  switch (service) {
    case 'media_play':
      if (cur.state === 'paused') return [[id, 'playing', { media_position: positionDemo(cur, t), media_position_updated_at: iso }]];
      if (cur.state === 'idle' && file) return joue(file.file[file.i], 0);
      return [];
    case 'media_pause':
      return cur.state === 'playing' ? [[id, 'paused', { media_position: positionDemo(cur, t), media_position_updated_at: iso }]] : [];
    case 'media_play_pause':
      // Le service d'avant : plus aucune carte ne l'envoie (M13) ; la fiche universelle de Home Assistant peut encore.
      return cur.state === 'playing' ? [[id, 'paused', { media_position: positionDemo(cur, t), media_position_updated_at: iso }]] : cur.state === 'paused' ? [[id, 'playing', { media_position_updated_at: iso }]] : [];
    case 'media_stop':
      return [[id, 'idle', RIEN_EN_LECTURE]];
    case 'media_next_track':
    case 'media_previous_track': {
      if (!file) return [];
      const n = file.file.length;
      file.i = (file.i + (service === 'media_next_track' ? 1 : n - 1)) % n;
      return joue(file.file[file.i], 0);
    }
    case 'volume_set':
      return [[id, null, { volume_level: Math.max(0, Math.min(1, Number(data.volume_level) || 0)), is_volume_muted: false }]];
    case 'volume_mute':
      return [[id, null, { is_volume_muted: !!data.is_volume_muted }]];
    case 'turn_on':
      return cur.state === 'off' || cur.state === 'standby' ? [[id, 'idle', RIEN_EN_LECTURE]] : [];
    case 'turn_off':
      return [[id, 'off', RIEN_EN_LECTURE]];
    case 'select_source': {
      // Lancer une appli allume la TV (§ 6.8) : l'appli devient sa source, rien d'autre ne joue encore.
      const liste = Array.isArray(a.source_list) ? a.source_list : [];
      return liste.indexOf(data.source) >= 0 ? [[id, 'playing', { ...RIEN_EN_LECTURE, app_name: data.source, source: data.source }]] : [];
    }
    case 'play_media': {
      if (data.media_content_type === 'custom') {
        // Une phrase pour Alexa : la file change si elle nomme un des quatre titres de la maquette ; sinon l'Echo l'écoute, et rien ne se voit.
        const dite = String(data.media_content_id || '').toLowerCase();
        const hit = PHRASES_MEDIAS_DEMO.find(([phrase]) => dite.indexOf(phrase.toLowerCase()) >= 0);
        return hit ? joue(hit[1], 0) : [];
      }
      const connu = TITRES_PARCOURS_DEMO[data.media_content_id];
      if (connu) return [[id, 'playing', { ...RIEN_EN_LECTURE, media_title: connu[0], media_content_type: connu[1] ? 'channel' : 'music', media_duration: connu[1] ? null : 240, media_position: connu[1] ? null : 0, media_position_updated_at: connu[1] ? null : iso }]];
      return [[id, 'playing', { ...RIEN_EN_LECTURE, media_title: String(data.media_content_id || ''), media_content_type: data.media_content_type || 'music' }]];
    }
    case 'media_seek':
      return a.media_duration ? [[id, null, { media_position: Math.max(0, Math.min(Number(a.media_duration), Number(data.seek_position) || 0)), media_position_updated_at: iso }]] : [];
    case 'shuffle_set':
      return [[id, null, { shuffle: !!data.shuffle }]];
    case 'repeat_set':
      return ['off', 'all', 'one'].indexOf(data.repeat) >= 0 ? [[id, null, { repeat: data.repeat }]] : [];
    default:
      return [];
  }
}

/* ── Le mode enfant (chantier Mode enfant, § 10 ; E24) ───────────────────────
 *
 * Le profil « Lino » sur la chambre de la maquette : l'Echo Dot (ses deux entités, « Parler », la sœur « Annonces ») et l'Apple TV
 * ajoutée (`ajouts`). Le faux serveur répond aux six commandes du composant (`enfant.py`, spec 7.4), avec ses droits : `etat`,
 * `demander` et `dormir` à tout compte ; `config`, `lever` et `repondre` au code de la maison — cinq minutes après `pin/verifier` —
 * ou à un administrateur (E2 B), sinon `code_admin_requis`. Les TROIS situations de la maquette suivent l'heure de la démo : 55 min
 * d'écran utilisées avant 18:15 (« encore 35 min »), le temps écoulé ensuite, le coucher hors des heures du jour — celles du profil,
 * la semaine ou le week-end. Et la maison RAMÈNE (E24, `ramenerEnfantDemo`) : un volume au-dessus du plafond redescend une seconde
 * après le geste, un écran bloqué rallumé s'éteint vingt secondes après ; chaque geste s'écrit au journal de la maison avec les mots
 * du serveur. La notification de la demande (E13) se note au journal : la démo ne sonne pas et ne parle pas. */
const ENFANT_ZONE_DEMO = 'chambre';
/* L'Apple TV de la démo n'a aucune classe, comme les vraies (09/11) : c'est sa télécommande qui en fait un écran. */
function ecranDemo(states, id) { return id === 'media_player.apple_tv_chambre' || ((states[id] || {}).attributes || {}).device_class === 'tv'; }

const ENFANT_OFF_DEMO = 'media_player.chambre_echo_dot', ENFANT_HACS_DEMO = 'media_player.echo_dot_chambre', ENFANT_ECRAN_DEMO = 'media_player.apple_tv_chambre';
const ENFANT_SOEURS_DEMO = { parler: 'notify.chambre_echo_dot_parler', annonces: 'switch.chambre_echo_dot_annonces' };
// Les réglages par défaut de `profil_defaut` (enfant_calcul.py), sur la chambre ; le prénom de la maquette ne se traduit pas.
const ENFANT_CFG_DEFAUT = () => ({ profils: { [ENFANT_ZONE_DEMO]: { nom: 'Lino', zone: ENFANT_ZONE_DEMO, actif: true, ajouts: [ENFANT_ECRAN_DEMO], ecrans: null, volume_max: 40, coucher_max: 20,
  budget: { semaine: 90, weekend: 90 }, heures: { semaine: ['07:30', '20:30'], weekend: ['08:30', '21:00'] }, dormir: true, voix: true, phrases_dormir: ['joue du bruit blanc', 'joue de la musique pour dormir'], personne: 'person.lea' } }, simulation: { actif: false } });
let ENFANT_CFG = ENFANT_CFG_DEFAUT();
// L'état du jour, ce que le serveur garde dans `.storage/loggia_enfant_etat` : la levée, la demande, les minutes accordées, le son pour dormir.
const ENFANT_ETAT_DEFAUT = () => ({ leve_jusqua: null, demande: null, bonus_min: 0, dormir: null });
let ENFANT_ETAT = ENFANT_ETAT_DEFAUT();
const ENFANT_JOURNAL = [];
const minutesDe = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const heureValide = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v));
/* La journée du mode enfant à l'instant `t` : les heures du jour (la semaine ou le week-end), si l'on est dedans, la reprise — le
 * début des heures d'aujourd'hui si l'on est encore avant, sinon celui du jour suivant, qui a les siennes (`reprise`, enfant_calcul.py). */
function journeeEnfantDemo(profil, t) {
  const dt = new Date(t);
  const weekend = (d) => d.getDay() === 0 || d.getDay() === 6;
  const heures = profil.heures[weekend(dt) ? 'weekend' : 'semaine'];
  const minutes = dt.getHours() * 60 + dt.getMinutes();
  const debut = minutesDe(heures[0]), fin = minutesDe(heures[1]);
  const dans = debut === fin ? true : debut < fin ? (minutes >= debut && minutes < fin) : (minutes >= debut || minutes < fin);
  let reprise = heures[0];
  if (minutes >= debut) { const demain = new Date(dt); demain.setDate(demain.getDate() + 1); reprise = profil.heures[weekend(demain) ? 'weekend' : 'semaine'][0]; }
  return { dans, reprise, budget_min: profil.budget[weekend(dt) ? 'weekend' : 'semaine'], minutes };
}
/** `loggia/enfant/etat` (spec 7.4) : les profils, leurs appareils, et ce que le mode enfant fait de chaque lecteur à l'heure de la démo. */
function enfantDemo(states) {
  const t = horlogeMedias();
  const p = ENFANT_CFG.profils[ENFANT_ZONE_DEMO];
  const j = journeeEnfantDemo(p, t);
  const leve = ENFANT_ETAT.leve_jusqua != null && ENFANT_ETAT.leve_jusqua * 1000 > t;
  const agit = !!p.actif && !leve;
  const plafond = j.dans ? p.volume_max : Math.min(p.volume_max, p.coucher_max);
  // Le temps d'écran de la maquette (§ 10) : 55 min utilisées avant 18:15, tout le budget du jour ensuite.
  const total_s = (j.budget_min + ENFANT_ETAT.bonus_min) * 60;
  const brut_s = j.minutes >= 18 * 60 + 15 ? (j.budget_min ? j.budget_min * 60 : 5400) : 3300;
  const utilise_s = j.budget_min ? Math.min(total_s, brut_s) : brut_s;
  const reste_s = j.budget_min ? Math.max(0, total_s - utilise_s) : null;
  const d = ENFANT_ETAT.demande;
  const demande = d && (d.reponse || t / 1000 - d.quand < 1800) ? { appareil: d.appareil, quand: d.quand, reponse: d.reponse } : null;
  const bloqueEcran = !agit ? null : !j.dans ? 'coucher' : (j.budget_min && reste_s === 0 ? 'temps' : null);
  const bloqueEcho = !agit ? null : !j.dans ? 'coucher' : null;
  const vue = (ecran) => ({ profil: ENFANT_ZONE_DEMO, nom: p.nom, actif: !!p.actif, leve_jusqua: leve ? ENFANT_ETAT.leve_jusqua : null, plafond: agit ? plafond : null,
    bloque: ecran ? bloqueEcran : bloqueEcho, reprise: j.reprise, ecran: ecran ? { budget_min: j.budget_min, utilise_s, bonus_min: ENFANT_ETAT.bonus_min, reste_s } : null,
    dormir: ENFANT_ETAT.dormir, demande });
  const appareils = [{ entite: ENFANT_OFF_DEMO, ajoute: false, ecran: false, parler: ENFANT_SOEURS_DEMO.parler, annonces: ENFANT_SOEURS_DEMO.annonces, hacs: ENFANT_HACS_DEMO }];
  const lecteurs = { [ENFANT_OFF_DEMO]: vue(false), [ENFANT_HACS_DEMO]: vue(false) };
  for (const haid of p.ajouts) {
    if (!states[haid] || lecteurs[haid]) continue;
    const ecran = ecranDemo(states, haid);
    appareils.push({ entite: haid, ajoute: true, ecran, parler: null, annonces: null, hacs: null });
    lecteurs[haid] = vue(ecran);
  }
  return { maintenant: t / 1000, demarre: true, simulation: !!ENFANT_CFG.simulation.actif,
    profils: { [ENFANT_ZONE_DEMO]: { nom: p.nom, zone: ENFANT_ZONE_DEMO, actif: !!p.actif, leve_jusqua: leve ? ENFANT_ETAT.leve_jusqua : null, demande, appareils, voix: !!p.voix, dormir: !!p.dormir,
      // La personne que le parent a reliée au profil (lot J, K1) : seulement si le profil en désigne une.
      ...(p.personne ? { personne: p.personne } : null) } },
    lecteurs };
}
/* Un patch de `loggia_enfant`, champ par champ, comme `poser_patch` (enfant_calcul.py) : une valeur que l'écran n'envoie pas fait tout refuser, rien n'est écrit. */
function enfantPatch(patch) {
  if (!patch || typeof patch !== 'object') throw new Error('mode enfant : patch illisible');
  const neuf = { profils: { ...ENFANT_CFG.profils }, simulation: { ...ENFANT_CFG.simulation } };
  const entier = (v, bas, haut) => (Number.isInteger(v) && v >= bas && v <= haut ? v : null);
  if (patch.profils && typeof patch.profils === 'object') {
    for (const [ident, p] of Object.entries(patch.profils)) {
      if (p === null) { delete neuf.profils[ident]; continue; }
      if (!p || typeof p !== 'object') throw new Error('mode enfant : profil illisible');
      const cur = neuf.profils[ident] ? { ...neuf.profils[ident] } : { ...ENFANT_CFG_DEFAUT().profils[ENFANT_ZONE_DEMO], nom: typeof p.nom === 'string' && p.nom.trim() ? p.nom : ident, zone: ident, ajouts: [] };
      if ('nom' in p) { if (typeof p.nom !== 'string' || !p.nom.trim()) throw new Error('mode enfant : nom illisible'); cur.nom = p.nom; }
      for (const k of ['actif', 'dormir', 'voix']) if (k in p) { if (typeof p[k] !== 'boolean') throw new Error('mode enfant : ' + k + ' : vrai ou faux'); cur[k] = p[k]; }
      if ('volume_max' in p) { const v = entier(p.volume_max, 10, 100); if (v == null) throw new Error('mode enfant : volume_max : un entier de 10 a 100'); cur.volume_max = v; }
      if ('coucher_max' in p) { const v = entier(p.coucher_max, 0, 100); if (v == null) throw new Error('mode enfant : coucher_max : un entier de 0 a 100'); cur.coucher_max = v; }
      if ('budget' in p) {
        const b = p.budget;
        if (!b || typeof b !== 'object' || !['semaine', 'weekend'].every(k => entier(b[k], 0, 1440) != null)) throw new Error('mode enfant : budget : des minutes de 0 a 1440');
        cur.budget = { semaine: b.semaine, weekend: b.weekend };
      }
      if ('heures' in p) {
        const h = p.heures;
        if (!h || typeof h !== 'object' || !['semaine', 'weekend'].every(k => Array.isArray(h[k]) && h[k].length === 2 && h[k].every(heureValide))) throw new Error('mode enfant : heures illisibles');
        cur.heures = { semaine: [...h.semaine], weekend: [...h.weekend] };
      }
      // La personne du profil (lot J, K1) : une entité `person`, ou rien (null) ; jamais un prénom.
      if ('personne' in p) {
        if (p.personne === null) delete cur.personne;
        else if (typeof p.personne === 'string' && /^person\.[a-z0-9_]+$/.test(p.personne)) cur.personne = p.personne;
        else throw new Error('mode enfant : personne : une personne de Home Assistant, ou rien');
      }
      if ('ajouts' in p) {
        if (!Array.isArray(p.ajouts) || !p.ajouts.every(x => typeof x === 'string' && x.indexOf('media_player.') === 0)) throw new Error('mode enfant : ajouts : une liste de lecteurs');
        cur.ajouts = [...new Set(p.ajouts)];
      }
      neuf.profils[ident] = cur;
    }
  }
  if ('simulation' in patch) {
    if (!patch.simulation || typeof patch.simulation.actif !== 'boolean') throw new Error('mode enfant : simulation : {actif: vrai ou faux}');
    neuf.simulation = { actif: patch.simulation.actif };
  }
  ENFANT_CFG = neuf;
  return ENFANT_CFG;
}
// Une ligne du journal de la maison, avec les mots du serveur (`enfant.py`) : la règle, ce qui est fait, les cibles, le motif en parties.
const noterEnfantDemo = (regle, quoi, cibles, motif = '', detail = '') => ENFANT_JOURNAL.push(ligneJournal({ module: 'enfant', regle, quoi, cibles, n: cibles.length, motif, detail, simule: false, ts: horlogeMedias() / 1000 }));
/* Le code de la maison (ADR 0045) : vérifié « par le serveur », les essais comptés ; un code juste vaut laissez-passer cinq minutes
 * (ADR 0080) — c'est lui qui ouvre les réglages du mode enfant à un compte ordinaire (E2 B). Jamais défini, AUCUN code n'ouvre
 * rien et le refus se nomme (audit du 28/10, ADR 0279) ; un code redéfini referme les laissez-passer et oublie les ratés.
 * `ecrireCfg(cle, valeur)` : où la configuration commune apprend qu'un code existe, et sa longueur. */
function repondrePinDemo(msg, { ecrireCfg = null } = {}) {
  if (!msg) return null;
  if (msg.type === 'loggia/pin/verifier') {
    if (PIN_DEMO.code == null) return Promise.reject(refusDemo('code_non_defini', "aucun code administrateur n'est defini : un administrateur de Home Assistant doit le creer"));
    if (String(msg.pin) === PIN_DEMO.code) { PIN_DEMO.rates = 0; PIN_DEMO.passe = horlogeMedias() + 300000; return Promise.resolve({ ok: true }); }
    PIN_DEMO.rates += 1;
    return Promise.resolve({ ok: false, bloque: PIN_DEMO.rates >= 5 ? 60 : 0 });
  }
  if (msg.type === 'loggia/pin/definir') {
    PIN_DEMO.code = String(msg.pin); PIN_DEMO.rates = 0; PIN_DEMO.passe = 0;
    if (ecrireCfg) { ecrireCfg('loggia_admin_pin_defini', true); ecrireCfg('loggia_admin_pin_longueur', PIN_DEMO.code.length); }
    return Promise.resolve({ defini: true });
  }
  return null;
}
/* Les six commandes du mode enfant, la forme exacte du serveur et ses refus. `ordinaire` : le compte n'est pas administrateur ;
 * `ecrireCfg` : où la configuration commune se réécrit ; `toucher` : comment un état change (celui d'`installerDemo` redessine l'écran). */
function repondreEnfantDemo(msg, states, { ordinaire = false, ecrireCfg = null, toucher = null } = {}) {
  if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('loggia/enfant/') !== 0) return null;
  const t = horlogeMedias();
  const poser = toucher || ((x, et, attrs) => { const cur = states[x]; if (!cur) return; states[x] = { state: et != null ? String(et) : cur.state, attributes: { ...cur.attributes, ...(attrs || {}) }, last_updated: new Date(t).toISOString(), last_changed: new Date(t).toISOString() }; });
  const refus = (code, message) => Promise.reject({ code, message });
  const parent = () => !ordinaire || PIN_DEMO.passe > t;
  const etat = () => Promise.resolve(enfantDemo(states));
  const p = ENFANT_CFG.profils[ENFANT_ZONE_DEMO];
  switch (msg.type) {
    case 'loggia/enfant/etat': return etat();
    case 'loggia/enfant/config': {
      if (!parent()) return refus('code_admin_requis', 'le code de la maison est requis pour le mode enfant');
      try { enfantPatch(msg.patch); } catch (e) { return refus('invalid_format', e.message); }
      if (ecrireCfg) ecrireCfg(ENFANT_CFG);
      return Promise.resolve({ config: ENFANT_CFG, etat: enfantDemo(states) });
    }
    case 'loggia/enfant/lever': {
      if (!parent()) return refus('code_admin_requis', 'le code de la maison est requis pour le mode enfant');
      if (msg.profil !== ENFANT_ZONE_DEMO) return refus('invalid_format', 'mode enfant : profil inconnu');
      if ([0, 30].indexOf(msg.minutes) < 0) return refus('invalid_format', 'mode enfant : minutes : 0 ou 30');
      ENFANT_ETAT.leve_jusqua = msg.minutes ? t / 1000 + msg.minutes * 60 : null;
      noterEnfantDemo('levee', msg.minutes ? 'limites levées' : 'limites rétablies', [], msg.minutes ? [['{n} min', { n: msg.minutes }]] : '');
      return etat();
    }
    case 'loggia/enfant/repondre': {
      if (!parent()) return refus('code_admin_requis', 'le code de la maison est requis pour le mode enfant');
      const d = ENFANT_ETAT.demande;
      if (msg.profil !== ENFANT_ZONE_DEMO || !d || d.reponse || t / 1000 - d.quand >= 1800) return refus('invalid_format', 'mode enfant : aucune demande en attente');
      d.reponse = msg.accorder ? 'accordee' : 'refusee';
      if (msg.accorder) ENFANT_ETAT.bonus_min += 15;
      noterEnfantDemo('demande', msg.accorder ? '15 min accordées' : 'demande refusée', [d.appareil], 'depuis l’écran');
      return etat();
    }
    case 'loggia/enfant/demander': {
      if (msg.profil !== ENFANT_ZONE_DEMO) return refus('invalid_format', 'mode enfant : profil inconnu');
      const e = enfantDemo(states);
      const ecrans = Object.keys(e.lecteurs).filter(h => e.lecteurs[h].ecran && e.lecteurs[h].bloque === 'temps');
      const d = ENFANT_ETAT.demande;
      if (!ecrans.length) return refus('invalid_format', 'mode enfant : aucun écran n’est bloqué par le temps');
      if (d && ((!d.reponse && t / 1000 - d.quand < 1800) || d.reponse === 'refusee')) return refus('invalid_format', 'mode enfant : une demande a déjà été faite');
      ENFANT_ETAT.demande = { appareil: ecrans[0], quand: t / 1000, reponse: null };
      // La notification à boutons du téléphone (E13) : notée au journal, la démo ne sonne pas.
      noterEnfantDemo('demande', 'demande', [ecrans[0]], [['{n} min', { n: 15 }]]);
      return etat();
    }
    case 'loggia/enfant/dormir': {
      if (msg.profil !== ENFANT_ZONE_DEMO) return refus('invalid_format', 'mode enfant : profil inconnu');
      const phrases = Array.isArray(p.phrases_dormir) ? p.phrases_dormir : [];
      if (!Number.isInteger(msg.son) || msg.son < 0 || msg.son >= phrases.length) return refus('invalid_format', 'mode enfant : son inconnu');
      // La phrase pour Alexa, dite à la jumelle HACS (E10) : elle nomme un titre de la maquette, il joue.
      gesteMediaDemo(states, 'media_player', 'play_media', { entity_id: ENFANT_HACS_DEMO, media_content_type: 'custom', media_content_id: phrases[msg.son] }, t).forEach(([x, et, attrs]) => poser(x, et, attrs));
      ENFANT_ETAT.dormir = { depuis: t / 1000, titres: [] };
      noterEnfantDemo('coucher', 'son pour dormir', [ENFANT_HACS_DEMO]);
      return etat();
    }
    default: return null;
  }
}
/* La maison RAMÈNE (E24) : un `volume_set` au-dessus du plafond d'un lecteur sous profil redescend une seconde après — sur les deux
 * entités de l'Echo, par le miroir de `gesteMediaDemo` —, un écran bloqué rallumé (`turn_on`) s'éteint vingt secondes après ; le
 * journal le dit chaque fois. `plusTard` : le minuteur (celui des tests ne tourne pas). Jamais une montée, jamais un allumage. */
function ramenerEnfantDemo(states, service, data, toucher, plusTard = (f, ms) => setTimeout(f, ms)) {
  const id = data && data.entity_id;
  if (typeof id !== 'string') return;
  const vue = enfantDemo(states).lecteurs[id];
  if (!vue) return;
  if (service === 'volume_set' && vue.plafond != null) {
    const lu = Math.round((Number(data.volume_level) || 0) * 100);
    if (lu <= vue.plafond) return;
    plusTard(() => {
      const actuel = Math.round((Number((states[id] && states[id].attributes || {}).volume_level) || 0) * 100);
      if (actuel <= vue.plafond) return;
      gesteMediaDemo(states, 'media_player', 'volume_set', { entity_id: id, volume_level: vue.plafond / 100 }, horlogeMedias()).forEach(([x, et, attrs]) => toucher(x, et, attrs));
      noterEnfantDemo('plafond', 'volume ramené', [id], [['de {a} à {b} %', { a: lu, b: vue.plafond }], ['à la voix ou sur l’appareil', {}]]);
    }, 1000);
  }
  if (service === 'turn_on' && vue.ecran && vue.bloque) {
    plusTard(() => {
      const cur = states[id];
      if (!cur || cur.state === 'off' || cur.state === 'standby' || cur.state === 'unavailable') return;
      const e = enfantDemo(states).lecteurs[id];
      if (!e || !e.bloque) return;
      gesteMediaDemo(states, 'media_player', 'turn_off', { entity_id: id }, horlogeMedias()).forEach(([x, et, attrs]) => toucher(x, et, attrs));
      noterEnfantDemo('coupure', 'écran éteint', [id], 'rallumé');
    }, 20000);
  }
}
/* Tout remettre à sa base : la maison des tests repart neuve, la démo installée aussi. */
function remettreEnfantDemo() {
  ENFANT_CFG = ENFANT_CFG_DEFAUT();
  ENFANT_ETAT = ENFANT_ETAT_DEFAUT();
  ENFANT_JOURNAL.length = 0;
  PIN_DEMO.code = null;
  PIN_DEMO.rates = 0;
  PIN_DEMO.passe = 0;
}

/**
 * La maison des médias (§ 8), son horloge réglée, pour tests/demo_medias.test.mjs : les états, l'index, et le faux serveur appliqué
 * aux états (`geste`), comme `installerDemo` l'applique. Et le mode enfant (chantier Mode enfant, § 10), pour tests/demo_enfant : son
 * état (`enfant`), ses commandes et le code de la maison (`ws`), le journal de la maison (`regles`), la maison qui ramène (`ramener`).
 */
export function maisonMediasDemo({ quand = null } = {}) {
  const t = quand == null ? Date.now() : Number(quand);
  horlogeMedias = () => t;
  Object.values(FILES_MEDIAS_DEMO).forEach(f => { f.i = 0; });
  remettreEnfantDemo();
  const states = etatsInitiaux();
  const toucher = (id, etat, attrs, a = t) => { const cur = states[id]; if (!cur) return; states[id] = { state: etat != null ? String(etat) : cur.state, attributes: { ...cur.attributes, ...(attrs || {}) }, last_updated: new Date(a).toISOString(), last_changed: new Date(a).toISOString() }; };
  const geste = (domaine, service, data, a = t) => {
    const retouches = gesteMediaDemo(states, domaine, service, data, a);
    retouches.forEach(([id, etat, attrs]) => toucher(id, etat, attrs, a));
    return retouches;
  };
  return {
    states, index: () => indexDemo(states), geste, config: () => configDemo(), position: (id, a = t) => positionDemo(states[id], a),
    enfant: () => enfantDemo(states),
    ws: (msg, { admin = true } = {}) => repondreEnfantDemo(msg, states, { ordinaire: !admin }) || repondrePinDemo(msg) || Promise.reject(new Error('démonstration : pas de composant serveur')),
    regles: () => reglesDemo(states),
    ramener: (service, data, plusTard) => ramenerEnfantDemo(states, service, data, (x, et, attrs) => toucher(x, et, attrs), plusTard),
  };
}

/* Les registres, tels que le composant les enverrait : des zones, et les
 * entites qui y sont rangees. Le dashboard croise ensuite avec les etats. */
function indexDemo(states) {
  const ZONES = [
    ['salon', lieu('Salon')], ['cuisine', lieu('Cuisine')], ['chambre', lieu('Chambre')],
    ['bureau', lieu('Bureau')], ['entree', lieu('Entrée')], ['sdb', lieu('Salle de bain')],
    // Le jardin (chantier Capteurs, C14, C17) : une zone de Home Assistant, du nom de sa pièce du dehors — sa station y vit.
    ['jardin', lieu('Jardin')],
    // La zone des capteurs de plante (chantier Capteurs, étapes 2 et 3, § 12 ; C29) : une zone d'appareils, qui n'est pas une pièce de Loggia.
    ['technique', lieu('Technique')],
  ];
  const ZONE_DE = {
    salon: ['light.salon', 'media_player.salon', 'sensor.salon_temperature', 'sensor.salon_humidite', 'sensor.salon_co2', 'sensor.salon_bruit', 'cover.volet_salon', 'cover.store_banne',
            'binary_sensor.fenetre_salon', 'binary_sensor.baie_vitree', 'switch.radiateur_salon', 'media_player.enceinte_salon', 'media_player.tv_salon', 'remote.tv_salon', 'binary_sensor.detecteur_co_salon',
            'climate.poele', 'switch.poele_timer', ...COMMANDES_POELE_CHA],
    cuisine: ['light.cuisine', 'sensor.cuisine_temperature', 'sensor.cuisine_humidite', 'cover.volet_cuisine', 'binary_sensor.detecteur_fumee', 'binary_sensor.fuite_evier', 'valve.arrivee_eau'],
    chambre: ['light.chambre', 'sensor.ampoule_chambre_puissance', 'sensor.chambre_temperature', 'sensor.chambre_humidite', 'sensor.chambre_co2', 'cover.volet_chambre', 'cover.rideau_chambre',
              'binary_sensor.fenetre_chambre', 'switch.radiateur_chambre', 'select.radiateur_chambre_fil_pilote', 'sensor.radiateur_chambre_puissance'],
    bureau: ['light.bureau', 'cover.volet_bureau', 'sensor.bureau_temperature', 'sensor.bureau_humidite', 'sensor.bureau_co2',
             'select.radiateur_bureau_fil_pilote', 'switch.radiateur_bureau', 'sensor.radiateur_bureau_puissance', 'climate.climatisation'],
    entree: ['light.entree', 'sensor.entree_temperature', 'binary_sensor.porte_entree', 'binary_sensor.detecteur_fumee_entree', 'binary_sensor.mouvement_entree', 'lock.porte_entree', 'siren.interieure',
             'camera.entree', 'switch.camera_entree_detection_mouvement', 'switch.camera_entree_suivi', 'switch.camera_entree_pleurs',
             'switch.camera_entree_prive', 'switch.camera_entree_voyant', 'binary_sensor.camera_entree_mouvement', 'binary_sensor.camera_entree_personne',
             'binary_sensor.camera_entree_pleurs', 'select.camera_entree_position', SILENCES_DEMO.flux, SILENCES_DEMO.detection,
             'event.camera_entree_sonnette', 'event.camera_entree_colis',
             'cover.volet_entree', 'cover.porte_garage', 'cover.portail',
             // La borne de recharge (chantier G3, E3) : un appareil devant le garage.
             'sensor.borne_recharge', 'sensor.borne_energie', 'number.borne_courant_max', 'binary_sensor.borne_branchee', 'sensor.borne_statut', 'switch.borne_charge'],
    sdb: ['light.sdb', 'sensor.sdb_temperature', 'cover.volet_sdb', 'water_heater.ballon'],
    // Le portillon à code (A4, ADR 0386).
    jardin: ['lock.portillon'],
    technique: [],
  };
  // La camera de l'entree et ses reglages forment UN appareil : c'est par lui
  // que la fiche retrouve les interrupteurs d'une camera. Un module fil pilote
  // aussi : son `select`, son interrupteur et sa puissance (planning de chauffe).
  const APPAREIL_DE = (id) => appareilChauffageDemo(id) || appareilPriseDemo(id) || appareilMesureDemo(id) || appareilCapteurDemo(id) || appareilMediaDemo(id) || (
    /^(sensor\.borne_|number\.borne_|binary_sensor\.borne_|switch\.borne_)/.test(id) ? 'borne'
    // L'ampoule de la chambre et sa puissance : un appareil (lot D, ADR 0406, C19).
    : /^(light\.ampoule_chambre|sensor\.ampoule_chambre_puissance)$/.test(id) ? 'ampoule_chambre'
    : /^(media_player|remote)\.tv_salon$/.test(id) ? 'tv_salon'
    : /^(camera\.entree$|switch\.camera_entree_|binary_sensor\.camera_entree_|select\.camera_entree_|camera\.camera_entree_|event\.camera_entree_)/.test(id) ? 'cam_entree' : null);
  // Les prises de la démo, leurs capteurs et la sirène de l'alarme : chacune dans sa pièce (chantier Prises, § 10).
  PRISES_DEMO.forEach(id => ZONE_DE[PIECES_PRISES_DEMO[id]].push(id, capteursPriseDemo(id).power, capteursPriseDemo(id).energy));
  // Les lampes de sa maquette qui n'avaient pas de pièce (chantier Lumières, § 9).
  Object.keys(PIECES_LUMIERES_DEMO).forEach(id => ZONE_DE[PIECES_LUMIERES_DEMO[id]].push(id));
  // Les mesures de sa maquette « Cartes capteurs », et la salle de bain, qui n'avait pas les siennes (chantier Capteurs, § 9).
  Object.keys(PIECES_MESURES_DEMO).forEach(id => ZONE_DE[PIECES_MESURES_DEMO[id]].push(id));
  // Les capteurs binaires, les plantes et les piles de sa maquette (chantier Capteurs, étapes 2 et 3, § 12) : chaque entité dans la zone de son appareil.
  Object.keys(APPAREILS_CAPTEURS_DEMO).forEach(d => { const z = APPAREILS_CAPTEURS_DEMO[d][0]; if (z) APPAREILS_CAPTEURS_DEMO[d][3].forEach(id => { if (ZONE_DE[z].indexOf(id) < 0) ZONE_DE[z].push(id); }); });
  // Les lecteurs de sa maquette « Cartes médias » (chantier Médias, § 8) : chaque entité dans la zone de son appareil ; « Partout » n'en a pas.
  Object.keys(APPAREILS_MEDIAS_DEMO).forEach(d => { const z = APPAREILS_MEDIAS_DEMO[d][0]; if (z) APPAREILS_MEDIAS_DEMO[d][4].forEach(id => { if (ZONE_DE[z].indexOf(id) < 0) ZONE_DE[z].push(id); }); });
  ZONE_DE.entree.push(SIRENE_SWITCH_DEMO);
  const entities = [];
  // Le pont de Zigbee2MQTT : un appareil sans pièce, son interrupteur d'appairage sans catégorie.
  if (states[PONT_DEMO]) entities.push({ id: PONT_DEMO, name: 'Zigbee2MQTT Bridge Permit join', device: 'pont_z2m', area: null, platform: 'mqtt', category: null, device_class: null, unit: null, hidden: false });
  // Le frigo (chantier Capteurs, C17, 16/10) : son appareil n'a pas de zone, son entité non plus — sa carte est neutre.
  const frigo = states['sensor.capteur_frigo_temperature'];
  if (frigo) entities.push({ id: 'sensor.capteur_frigo_temperature', name: frigo.attributes.friendly_name, device: 'capteur_frigo', area: null, platform: 'mqtt', category: null,
    device_class: 'temperature', unit: '°C', hidden: false });
  /* Les contacts des portes du garage et de service (chantier Capteurs, § 12) : des appareils SANS zone — leurs cartes prennent le nom de
   * l'appareil (§ 3) ; et les entités sans appareil (C21, C28), dont l'index dit la plateforme. */
  Object.keys(APPAREILS_CAPTEURS_DEMO).filter(d => !APPAREILS_CAPTEURS_DEMO[d][0]).forEach(d => APPAREILS_CAPTEURS_DEMO[d][3].forEach(id => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: d, area: null, ...metaCapteurDemo(id), device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
  }));
  // Le groupe « Partout » (chantier Médias, § 8) : un appareil sans zone, sa `notify` « Annoncer » reconnue à sa clé de traduction.
  Object.keys(APPAREILS_MEDIAS_DEMO).filter(d => !APPAREILS_MEDIAS_DEMO[d][0]).forEach(d => APPAREILS_MEDIAS_DEMO[d][4].forEach(id => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: d, area: null, ...metaCapteurDemo(id), ...metaMediaDemo(id), device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
  }));
  // Le compte Spotify (ADR 0344) : un appareil de SERVICE, sans pièce, comme l'intégration officielle le pose.
  if (states['media_player.spotify_demo']) entities.push({ id: 'media_player.spotify_demo', name: 'Spotify', device: 'spotify_demo', area: null, platform: 'spotify', device_class: null, unit: null, hidden: false });
  /* Tempo (chantier G3, E4) : sans appareil, comme `rtetempo` ; le rôle que le composant pose dans l'index (`tarifs.py`) — la couleur
   * du lendemain se reconnaît à sa forme et à son identifiant stable, que l'écran ne voit jamais. */
  [['sensor.rte_tempo_couleur_actuelle', 'couleur'], ['sensor.rte_tempo_prochaine_couleur', 'couleur_demain']].forEach(([id, tarif]) => {
    if (!states[id]) return;
    entities.push({ id, name: states[id].attributes.friendly_name, device: null, area: null, platform: 'rtetempo', category: null, device_class: 'enum', unit: null, hidden: false, tarif });
  });
  Object.keys(SANS_APPAREIL_DEMO).forEach(id => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: null, area: null, platform: SANS_APPAREIL_DEMO[id], category: null, device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
  });
  /* Météo-France (ADR 0309) : la météo et ses capteurs sur l'appareil de la ville, comme l'intégration les range ; le rôle que le
   * composant pose, d'après leur identifiant stable. */
  ['weather.maison', ...Object.keys(METEO_FRANCE_DEMO)].forEach(id => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: 'meteo_maison', area: null, platform: 'meteo_france', category: null, device_class: at.device_class || null,
      unit: at.unit_of_measurement || null, hidden: false, ...(METEO_FRANCE_DEMO[id] ? { meteo: METEO_FRANCE_DEMO[id] } : {}) });
  });
  ATMO_DEMO.forEach(id => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: 'atmo_paris', area: null, platform: 'atmofrance', category: null, device_class: at.device_class || null, unit: null, hidden: false });
  });
  Object.keys(ZONE_DE).forEach(zone => {
    ZONE_DE[zone].forEach(id => {
      if (!states[id]) return;
      const at = states[id].attributes || {};
      // La famille d'un chauffage, que le composant pose dans l'index (plan 2,
      // choix 1) — et seulement quand il en reconnaît une : pas de champ vide en plus.
      const famille = familleChauffageDemo(id);
      // La plateforme et la catégorie : celles de la démo, sauf pour les capteurs de sa maquette « Cartes capteurs » (Zigbee, Bluetooth, les piles en diagnostic).
      entities.push({ id, name: at.friendly_name || id, device: APPAREIL_DE(id), area: zone,
        ...metaCapteurDemo(id), ...metaMediaDemo(id), ...metaChauffageDemo(id), ...metaPorteDemo(id), ...metaPurificateurDemo(id), ...(DETECTEURS_DEMO[id] ? { detecteur: DETECTEURS_DEMO[id] } : {}), device_class: at.device_class || null,
        unit: at.unit_of_measurement || null, hidden: false, ...(famille ? { famille } : {}) });
    });
  });
  // Les robots (ADR 0042) : un appareil chacun. C'est par lui que leur vue
  // retrouve pieces d'usure, zones et reglages — reconnus a la cle de traduction.
  const ROBOTS = {
    robot_aspirateur: ['ecovacs', {
      'vacuum.aspirateur': [null, null], 'sensor.aspirateur_filtre': ['lifespan_filter', 'diagnostic'],
      'sensor.aspirateur_brosse_principale': ['lifespan_brush', 'diagnostic'], 'sensor.aspirateur_brosse_laterale': ['lifespan_side_brush', 'diagnostic'],
      'sensor.aspirateur_serpilliere': ['lifespan_round_mop', 'diagnostic'], 'sensor.aspirateur_surface_nettoyee': ['stats_area', null],
      'sensor.aspirateur_surface_totale': ['total_stats_area', null], 'sensor.aspirateur_duree_totale': ['total_stats_time', null],
      'sensor.aspirateur_nombre_total': ['total_stats_cleanings', null], 'button.aspirateur_reinitialiser_filtre': ['reset_lifespan_filter', 'config'],
      'select.aspirateur_mode_de_travail': ['work_mode', 'config'], 'select.aspirateur_debit_d_eau': ['water_amount', 'config'],
      'switch.aspirateur_detection_tapis': ['carpet_auto_fan_boost', 'config'], 'switch.aspirateur_mode_avance': ['advanced_mode', 'config'],
      // La carte active et le compteur de passages (tranche robots 2, R11, Q2 A) : les clés de traduction de l'intégration Ecovacs.
      'select.aspirateur_carte_active': ['active_map', 'config'], 'number.aspirateur_compteur_de_nettoyage': ['clean_count', 'config'],
    }],
    robot_tondeuse: ['mammotion', {
      'lawn_mower.tondeuse': [null, null], 'binary_sensor.tondeuse_en_charge': [null, 'diagnostic'],
      'switch.tondeuse_zone_pelouse_avant': ['area', 'config'], 'switch.tondeuse_zone_pelouse_arriere': ['area', 'config'], 'switch.tondeuse_zone_cote_garage': ['area', 'config'],
      'sensor.tondeuse_usage_des_lames': ['blade_used_time', 'diagnostic'], 'sensor.tondeuse_seuil_des_lames': ['blade_used_warn_time', 'diagnostic'],
      'sensor.tondeuse_surface': ['area', 'diagnostic'], 'sensor.tondeuse_cycles_de_batterie': ['maintenance_bat_cycles', 'diagnostic'],
      'sensor.tondeuse_progression': ['progress', null], 'sensor.tondeuse_temps_restant': ['left_time', null],
      // Ses heures de repos (P7, ADR 0383) : la fiche dit « Heures de repos jusqu'à 10:00 » quand elle est garée dedans.
      'sensor.tondeuse_heures_de_repos': ['non_work_hours', null],
      'sensor.tondeuse_temps_de_travail_total': ['maintenance_work_time', 'diagnostic'], 'sensor.tondeuse_kilometrage_total': ['maintenance_distance', 'diagnostic'],
      'sensor.tondeuse_signal_wi_fi': ['wifi_rssi', 'diagnostic'], 'number.tondeuse_hauteur_des_lames': ['blade_height', 'config'],
      'switch.tondeuse_detection_de_pluie': ['rain_detection', 'config'], 'select.tondeuse_securite_faune': ['wildlife_safety', 'config'],
      'switch.tondeuse_voix': ['voice_on_off', 'config'], 'update.tondeuse_micrologiciel': ['update', 'config'],
    }],
  };
  Object.keys(ROBOTS).forEach(appareil => {
    const [plateforme, liste] = ROBOTS[appareil];
    Object.keys(liste).forEach(id => {
      if (!states[id]) return;
      const at = states[id].attributes || {};
      entities.push({ id, name: at.friendly_name || id, device: appareil, area: null, platform: plateforme, key: liste[id][0], category: liste[id][1],
        device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
    });
  });
  // La voiture, la litière et la fontaine (A11, A12 ; ADR 0386) : sur le patron des robots — la cuve, l'imprimante et la tablette aussi (lot C).
  const COMPOSES_ET_LOT_C = { ...COMPOSES_DEMO, ...TABLETTE_DEMO };
  Object.keys(COMPOSES_ET_LOT_C).forEach(appareil => {
    const [plateforme, liste] = COMPOSES_ET_LOT_C[appareil];
    Object.keys(liste).forEach(id => {
      if (!states[id]) return;
      const at = states[id].attributes || {};
      entities.push({ id, name: at.friendly_name || id, device: appareil, area: null, platform: plateforme, key: liste[id][0], category: liste[id][1],
        device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
    });
  });
  /* Le distributeur (ADR 0155) : un appareil aussi, sur le même patron. Sous
   * Zigbee2MQTT (`mqtt`), aucune clé de traduction : Loggia le lit aux
   * suffixes anglais, comme chez l'utilisateur. La pièce est celle de
   * l'APPAREIL ; l'entité n'en porte pas. */
  Object.keys(DISTRIBUTEURS_DEMO).forEach(appareil => {
    const [plateforme, liste] = DISTRIBUTEURS_DEMO[appareil];
    Object.keys(liste).forEach(id => {
      if (!states[id]) return;
      const at = states[id].attributes || {};
      entities.push({ id, name: at.friendly_name || id, device: appareil, area: null, platform: plateforme, key: liste[id][0], category: liste[id][1],
        device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
    });
  });
  const distribs = Object.keys(DISTRIBUTEURS_DEMO).filter(d => Object.keys(DISTRIBUTEURS_DEMO[d][1]).some(id => states[id]));
  // La machine : un appareil sans piece. C'est par lui que la vue Systeme
  // retrouve, autour de la charge processeur, la memoire, le swap et les debits.
  Object.keys(states).filter(id => id.indexOf('sensor.system_monitor_') === 0).forEach(id => {
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: 'sysmon', area: null,
      platform: 'systemmonitor', category: 'diagnostic', device_class: at.device_class || null, key: id === 'sensor.system_monitor_disk_use_percent' ? 'disk_use_percent' : null,
      unit: at.unit_of_measurement || null, hidden: false });
  });
  // Les mises a jour : chacune publiee par son integration — c'est elle qui
  // fait le groupe dans la section des mises a jour.
  [['update.interrupteur_couloir_firmware', 'mqtt'], ['update.interrupteur_chambre_firmware', 'mqtt'], ['update.carte_meteo_animee_update', 'hacs'],
    ['update.home_assistant_core_update', 'hassio'], ['update.home_assistant_supervisor_update', 'hassio'], ['update.home_assistant_operating_system_update', 'hassio'], ['update.esphome_update', 'hassio']].forEach(([id, plateforme]) => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: null, area: null, platform: plateforme, category: 'config',
      device_class: null, unit: null, hidden: false });
  });
  // Le traceur d'objet (ADR 0318) : un appareil Invoxia, le traceur et son dernier signal, reconnus à leur plateforme et à leur clé.
  [['device_tracker.velo', null, null], ['sensor.velo_dernier_signal', 'last_seen', 'diagnostic'], ['sensor.velo_precision_position', 'location_accuracy', 'diagnostic'],
    ['sensor.velo_etat_du_traceur', 'tracker_state', 'diagnostic']].forEach(([id, key, category]) => {
    if (!states[id]) return;
    entities.push({ id, name: states[id].attributes.friendly_name, device: 'traceur_velo', area: null, platform: 'invoxia_biotracker', key, category,
      device_class: states[id].attributes.device_class || null, unit: states[id].attributes.unit_of_measurement || null, hidden: false });
  });
  // Electricity Maps (ADR 0319) : la plateforme `co2signal`, ses deux capteurs reconnus à leur clé, jamais à leur nom.
  [['sensor.part_fossile_reseau', 'fossil_fuel_percentage'], ['sensor.intensite_carbone_reseau', 'carbon_intensity']].forEach(([id, key]) => {
    if (!states[id]) return;
    entities.push({ id, name: states[id].attributes.friendly_name, device: null, area: null, platform: 'co2signal', key, category: null,
      device_class: null, unit: states[id].attributes.unit_of_measurement, hidden: false });
  });
  // Les sauvegardes automatiques (ADR 0314) : l'intégration `backup`, reconnue à sa plateforme et à ses clés.
  ['last_successful_automatic_backup', 'last_attempted_automatic_backup', 'next_scheduled_automatic_backup', 'backup_manager_state'].forEach(key => {
    const id = 'sensor.backup_' + key;
    if (!states[id]) return;
    entities.push({ id, name: states[id].attributes.friendly_name, device: null, area: null, platform: 'backup', key, category: null,
      device_class: states[id].attributes.device_class, unit: null, hidden: false });
  });
  /* Lot E (ADR 0407) : le calendrier des jours fériés (Holiday) et le jour ouvré (Workday), reconnus à leur plateforme (C8) ; le
   * détecteur de foudre de l'orage (M19), un appareil, ses deux capteurs reconnus à leur plateforme et à leur clé. */
  [['calendar.jours_feries', 'holiday', null, null], ['binary_sensor.jour_ouvre', 'workday', null, null],
    [FOUDRE_DEMO.compteur, 'blitzortung', 'lightning_counter', 'foudre'], [FOUDRE_DEMO.distance, 'blitzortung', 'lightning_distance', 'foudre']].forEach(([id, plateforme, key, appareil]) => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name || id, device: appareil, area: null, platform: plateforme, key, category: null,
      device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
  });
  // Un onduleur de secours (lot B, ADR 0402, M5) : NUT, reconnu à sa plateforme et à la classe de ses capteurs, jamais à son nom.
  [['sensor.onduleur_secours_etat', 'ups_status'], ['sensor.onduleur_secours_charge', 'battery_charge'], ['sensor.onduleur_secours_autonomie', 'battery_runtime']].forEach(([id, key]) => {
    if (!states[id]) return;
    const at = states[id].attributes || {};
    entities.push({ id, name: at.friendly_name, device: 'onduleur_secours', area: null, platform: 'nut', key, category: null,
      device_class: at.device_class || null, unit: at.unit_of_measurement || null, hidden: false });
  });
  return {
    version: 1,
    /* Deux etages, pour que le filtre des pieces ait de quoi se montrer : sans
     * DEUX niveaux habites, l'en-tete n'affiche aucune puce — « Tous » et
     * l'unique etage diraient la meme chose. Le garage n'en a aucun : il reste
     * visible quel que soit le filtre. */
    areas: ZONES.map(([id, name]) => ({ id, name, floor: ETAGE_DE[id] || null, icon: null })),
    /* Le nom d'un APPAREIL passe par la même table que ceux de ses entités
     * (audit du 03/10) : `cameraModes` et `decrireSoeurs` le retirent en tête
     * du nom de chaque entité. Resté « Tondeuse » devant « Mower Zone Front
     * lawn », il ne se retirait plus : la puce de zone portait le nom entier,
     * et la fiche titrait en français. Le modèle aussi, qu'elle affiche. */
    devices: [{ id: 'tv_salon', name: etiquette('TV du salon'), area: 'salon', manufacturer: 'Démo', model: etiquette('Boîtier TV'), firmware: null, via: null, entry_type: null, integration: 'apple_tv' },
      /* Les lecteurs de sa maquette « Cartes médias » (chantier Médias, § 8 ; M1) : l'Echo Dot de la chambre est DEUX appareils, l'un par
       * intégration — comme chez lui — ; « Partout » n'a pas de zone. Le fabricant est celui du registre, le modèle dit le genre (§ 6.5). */
      // Les lecteurs de sa maquette ; les empreintes des identifiants, comme le composant les pose pour un appareil qui porte un lecteur.
      ...Object.keys(APPAREILS_MEDIAS_DEMO).map(id => ({ id, name: etiquette(APPAREILS_MEDIAS_DEMO[id][1]), area: APPAREILS_MEDIAS_DEMO[id][0], manufacturer: APPAREILS_MEDIAS_DEMO[id][3] === 'apple_tv' ? 'Apple' : APPAREILS_MEDIAS_DEMO[id][3] === PLATEFORME_CONSOLE_DEMO ? 'Microsoft' : 'Amazon',
        model: etiquette(APPAREILS_MEDIAS_DEMO[id][2]), firmware: null, via: null, entry_type: null, integration: APPAREILS_MEDIAS_DEMO[id][3],
        ...(APPAREILS_MEDIAS_DEMO[id][5] ? { empreintes: APPAREILS_MEDIAS_DEMO[id][5] } : {}) })),
      { id: 'cam_entree', name: etiquette('Caméra entrée'), area: 'entree', manufacturer: 'Démo', model: etiquette('Caméra'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      { id: 'onduleur_secours', name: etiquette('Onduleur de secours'), area: null, manufacturer: 'Démo', model: etiquette('Onduleur de secours'), firmware: null, via: null, entry_type: null, integration: 'nut' },
      { id: 'sysmon', name: 'System Monitor', area: null, manufacturer: 'Démo', model: 'System Monitor', firmware: null, via: null, entry_type: 'service', integration: 'systemmonitor' },
      { id: 'spotify_demo', name: 'Spotify', area: null, manufacturer: 'Spotify AB', model: 'Spotify Premium', firmware: null, via: null, entry_type: 'service', integration: 'spotify' },
      { id: 'atmo_paris', name: 'Atmo France', area: null, manufacturer: 'Atmo France', model: 'Atmo France API', firmware: null, via: null, entry_type: 'service', integration: 'atmofrance' },
      { id: 'meteo_maison', name: etiquette('Météo'), area: null, manufacturer: 'Météo-France', model: 'Météo-France API', firmware: null, via: null, entry_type: 'service', integration: 'meteo_france' },
      { id: 'robot_aspirateur', name: etiquette('Aspirateur'), area: null, manufacturer: 'Démo', model: 'Orbit V3', firmware: null, via: null, entry_type: null, integration: 'ecovacs' },
      { id: 'traceur_velo', name: etiquette('Vélo'), area: null, manufacturer: 'Invoxia', model: etiquette('Traceur GPS'), firmware: null, via: null, entry_type: null, integration: 'invoxia_biotracker' },
      { id: 'robot_tondeuse', name: etiquette('Tondeuse'), area: null, manufacturer: 'Démo', model: 'Meadow M2', firmware: null, via: null, entry_type: null, integration: 'mammotion' },
      // Les appareils du planning de chauffe : deux modules fil pilote, le poêle du salon.
      { id: 'radiateur_chambre', name: etiquette('Radiateur chambre'), area: 'chambre', manufacturer: 'Démo', model: etiquette('Module fil pilote'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      { id: 'radiateur_bureau', name: etiquette('Radiateur bureau'), area: 'bureau', manufacturer: 'Démo', model: etiquette('Module fil pilote'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      { id: 'poele', name: etiquette('Poêle'), area: 'salon', manufacturer: 'Démo', model: etiquette('Poêle à granulés'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      // Les prises (chantier Prises, § 10) : des prises Zigbee, derrière le pont de Zigbee2MQTT ; la sirène de l'alarme aussi.
      { id: 'pont_z2m', name: 'Zigbee2MQTT Bridge', area: null, manufacturer: 'Zigbee2MQTT', model: MODELE_PONT_DEMO, firmware: null, via: null, entry_type: 'service', integration: 'mqtt' },
      ...PRISES_DEMO.map(id => ({ id: appareilPriseDemo(id), name: etiquette(NOMS_PRISES_DEMO[id]), area: PIECES_PRISES_DEMO[id], manufacturer: 'Démo', model: etiquette('Prise connectée'),
        firmware: null, via: 'pont_z2m', entry_type: null, integration: 'mqtt' })),
      { id: 'alarme_sirene', name: etiquette('Alarme sirène'), area: 'entree', manufacturer: 'Démo', model: etiquette('Sirène'), firmware: null, via: 'pont_z2m', entry_type: null, integration: 'mqtt' },
      // La borne de recharge (chantier G3, E3).
      { id: 'borne', name: etiquette('Borne de recharge'), area: 'entree', manufacturer: 'Démo', model: etiquette('Borne de recharge'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      // L'ampoule de la chambre et sa puissance (lot D, ADR 0406, C19) : la fiche de la lampe dit « · 8,4 W ».
      { id: 'ampoule_chambre', name: etiquette('Ampoule') + ' ' + lieu('Chambre'), area: 'chambre', manufacturer: 'Démo', model: etiquette('Ampoule'), firmware: null, via: null, entry_type: null, integration: 'demo' },
      // La voiture, la litière et la fontaine (A11, A12 ; ADR 0386).
      { id: 'voiture', name: etiquette('Voiture'), area: null, manufacturer: 'Démo', model: etiquette('Voiture électrique'), firmware: null, via: null, entry_type: null, integration: 'tesla_fleet' },
      { id: 'litiere', name: etiquette('Litière'), area: 'sdb', manufacturer: 'Démo', model: etiquette('Litière autonettoyante'), firmware: null, via: null, entry_type: null, integration: 'petkit' },
      { id: 'fontaine', name: etiquette('Fontaine'), area: 'cuisine', manufacturer: 'Démo', model: etiquette('Fontaine à eau'), firmware: null, via: null, entry_type: null, integration: 'petkit' },
      // La cuve, l'imprimante, la tablette murale (lot C, ADR 0405).
      { id: 'cuve_fioul', name: etiquette('Cuve de fioul'), area: 'technique', manufacturer: 'Démo', model: etiquette('Jauge de cuve'), firmware: null, via: null, entry_type: null, integration: 'esphome' },
      { id: 'cuve_pluie', name: etiquette('Cuve d’eau de pluie'), area: 'technique', manufacturer: 'Démo', model: etiquette('Capteur à ultrasons'), firmware: null, via: null, entry_type: null, integration: 'esphome' },
      // L'électroménager connecté (lot G, M1 ; ADR 0409).
      { id: 'lave_linge', name: etiquette('Lave-linge'), area: 'sdb', manufacturer: 'Démo', model: etiquette('Électroménager connecté'), firmware: null, via: null, entry_type: null, integration: 'home_connect' },
      { id: 'seche_linge', name: etiquette('Sèche-linge'), area: 'sdb', manufacturer: 'Démo', model: etiquette('Électroménager connecté'), firmware: null, via: null, entry_type: null, integration: 'miele' },
      { id: 'imprimante', name: etiquette('Imprimante'), area: 'bureau', manufacturer: 'Démo', model: etiquette('Imprimante laser couleur'), firmware: null, via: null, entry_type: null, integration: 'brother' },
      { id: 'telephone_alex', name: etiquette('Téléphone d’Alex'), area: null, manufacturer: 'Démo', model: etiquette('Téléphone'), firmware: null, via: null, entry_type: null, integration: 'mobile_app' },
      { id: 'tablette_murale', name: etiquette('Tablette murale'), area: 'entree', manufacturer: 'Démo', model: etiquette('Tablette'), firmware: null, via: null, entry_type: null, integration: 'mobile_app' },
      /* Les appareils des mesures (chantier Capteurs, § 9 ; C14, C16) : chacun PHYSIQUE, dans sa pièce — le thermomètre du salon, sa
       * température, son hygromètre et sa pile ; le capteur de chaque pièce ; la station du jardin, dans sa pièce du dehors (C17). */
      ...Object.keys(APPAREILS_MESURES_DEMO).map(id => ({ id, name: etiquette(APPAREILS_MESURES_DEMO[id][1]), area: APPAREILS_MESURES_DEMO[id][0], manufacturer: 'Démo',
        model: etiquette(APPAREILS_MESURES_DEMO[id][2]), firmware: null, via: null, entry_type: null, integration: id === 'station_jardin' ? 'netatmo' : 'demo' })),
      /* Les capteurs de sa maquette « Cartes capteurs » (chantier Capteurs, étapes 2 et 3, § 12 ; C21, C29) : des appareils PHYSIQUES — les contacts, les
       * détecteurs et le bouton derrière le pont de Zigbee2MQTT, les deux plantes en Bluetooth. Deux contacts n'ont pas de zone. */
      ...Object.keys(APPAREILS_CAPTEURS_DEMO).map(id => ({ id, name: etiquette(APPAREILS_CAPTEURS_DEMO[id][1]), area: APPAREILS_CAPTEURS_DEMO[id][0], manufacturer: 'Démo',
        model: etiquette(APPAREILS_CAPTEURS_DEMO[id][2]), firmware: null, via: id.indexOf('plante_') === 0 ? null : 'pont_z2m', entry_type: null, integration: id.indexOf('plante_') === 0 ? 'xiaomi_ble' : 'mqtt' })),
      ...distribs.map(id => ({ id, name: etiquette('Distributeur de croquettes'), area: 'cuisine', manufacturer: APPAREIL_DIST[id].fabricant,
        model: APPAREIL_DIST[id].modele, firmware: null, via: null, entry_type: null, integration: DISTRIBUTEURS_DEMO[id][0] }))],
    entities,
    floors: [
      { id: 'rdc', name: etiquette('Rez-de-chaussée'), level: 0 },
      { id: 'etage', name: etiquette('Étage'), level: 1 },
    ],
    // L'intégration Open Plantbook et ses deux actions (ADR 0390) : « Choisir l'espèce » se montre, la démo répond (`plantbookDemo`).
    // Les services du minuteur (ADR 0401, C6) : Loggia ne montre pause, + 1 min et annuler que si Home Assistant les publie.
    services: { openplantbook: { search: { fields: ['alias'] }, get: { fields: ['cache', 'include', 'species'] } },
      timer: { start: { fields: ['duration'] }, pause: { fields: [] }, cancel: { fields: [] }, change: { fields: ['duration'] }, finish: { fields: [] } },
      // La santé du système (lot H, ADR 0410) : sauvegarder maintenant, relancer une intégration, recharger la configuration.
      backup: { create_automatic: { fields: [] } },
      homeassistant: { reload_config_entry: { fields: ['entry_id'] }, reload_all: { fields: [] } } },
    component_version: null,
  };
}

/* Depart et retour : la regle armee, alarme comprise, mais le desarmement au
 * retour laisse ferme — c'est le defaut, et la demonstration doit le montrer. */
const PRE_CFG = {
  actif: true, delai_depart: 5, personnes: ['person.demo', 'person.sam'],
  depart: { lumieres: true, chauffage: { actif: true, consigne: 17, confort: 20 },
    alarme: { actif: true, entite: 'alarm_control_panel.maison', mode: 'away' } },
  retour: { lumieres: true, seulement_la_nuit: true, chauffage: true, desarmer: false },
  indices: { actif: true, mains: true },
  // Le mode invité et son heure de fin (lot B, ADR 0402, C25) : coupé à 01:00.
  invite: { entite: 'input_boolean.invite_demo', fin: '01:00' },
};

function presenceDemo() {
  return {
    config: PRE_CFG,
    dehors: false,
    en_attente: false,
    eteintes: [],
    // Le mode invité : allumé, coupé à l'heure choisie — « Invité jusqu'à 01:00 », « Plus que 25 min » (lot B, C25).
    invite: { entite: PRE_CFG.invite.entite, present: false, coupure_prevue: true, fin: PRE_CFG.invite.fin, fin_a: Math.round(Date.now() / 1000) + 25 * 60 },
    indices: { capteurs: ['binary_sensor.fenetre_chambre', 'binary_sensor.fenetre_salon', 'binary_sensor.porte_entree'],
      // Le nom que le serveur lirait sur l'état, donc traduit comme lui (audit du 03/10).
      dernier: { entite: 'binary_sensor.porte_entree', nom: etiquette("Porte d'entrée"), genre: 'ouverture', ts: Date.now() / 1000 - 600 } },
    journal: [
      // Le gabarit de presence.py, et le nom que porte l'état du capteur.
      ligneJournal({ module: 'presence', regle: 'depart', quoi: 'reporter', cibles: [], n: 0, motif: [['ouverture : {nom}', { nom: etiquette("Porte d'entrée") }]], detail: '', simule: false, ts: Date.now() / 1000 - 600 }),
      { module: 'presence', regle: 'retour', quoi: 'rallumer', cibles: ['light.salon', 'light.cuisine'], n: 2, motif: 'retour', detail: '', simule: false, ts: Date.now() / 1000 - 7200 },
      { module: 'presence', regle: 'depart', quoi: 'eteindre', cibles: ['light.salon', 'light.cuisine', 'light.bureau'], n: 3, motif: 'maison vide', detail: '', simule: false, ts: Date.now() / 1000 - 34000 },
    ],
  };
}

function presencePatch(patch) {
  const objet = (x) => x && typeof x === 'object' && !Array.isArray(x);
  Object.keys(patch || {}).forEach(k => {
    if (objet(PRE_CFG[k]) && objet(patch[k])) {
      Object.keys(patch[k]).forEach(kk => {
        if (objet(PRE_CFG[k][kk]) && objet(patch[k][kk])) Object.assign(PRE_CFG[k][kk], patch[k][kk]);
        else PRE_CFG[k][kk] = patch[k][kk];
      });
    } else PRE_CFG[k] = patch[k];
  });
  return PRE_CFG;
}

/* La simulation de présence (lot B3, ADR 0404) : cochée, en Planning — « prête, elle démarre avec les vacances » ; la maison en
 * Vacances, elle joue son plan du jour. Ses lampes sont celles de la démo ; rien ne s'allume ici, le plan se lit seulement. */
const HAB_CFG = { actif: true, plage: { debut: '17:00', fin: '23:30' }, lampes: [], jours_avant: 7, simulation: { actif: false } };
const HAB_POSSIBLES = ['light.bureau', 'light.chambre', 'light.cuisine', 'light.entree', 'light.salon'];
const NOMS_HAB = { 'light.bureau': 'Bureau', 'light.chambre': 'Chambre', 'light.cuisine': 'Cuisine', 'light.entree': 'Entrée', 'light.salon': 'Salon' };
const hhmm = (ts) => { const d = new Date(ts * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

function habiteeDemo() {
  const maison = CHA_ && CHA_.cfg && CHA_.cfg.maison ? CHA_.cfg.maison : {};
  const code = !HAB_CFG.actif ? 'desactivee' : maison.mode !== 'vacances' ? 'pas_en_vacances' : 'active';
  const lampes = HAB_CFG.lampes.length ? HAB_CFG.lampes.filter(h => HAB_POSSIBLES.includes(h)) : HAB_POSSIBLES;
  const maintenant = Date.now() / 1000;
  const aujourdhui = new Date();
  const a = (h, m) => new Date(aujourdhui.getFullYear(), aujourdhui.getMonth(), aujourdhui.getDate(), h, m).getTime() / 1000;
  // Chaque créneau dit où il en est, à l'heure où on regarde : à venir, en cours, fini.
  const creneau = (lampe, debut, fin, source) => ({ lampe, debut: a(...debut), fin: a(...fin), source,
    etat: maintenant >= a(...fin) ? 'fini' : maintenant >= a(...debut) ? 'en_cours' : 'attente', raison: '' });
  const plan = code === 'active' ? { jour: aujourdhui.toISOString().slice(0, 10), creneaux: [
    creneau('light.cuisine', [18, 5], [19, 0], 'historique'), creneau('light.salon', [18, 50], [21, 10], 'historique'),
    creneau('light.bureau', [19, 30], [20, 15], 'historique'), creneau('light.entree', [20, 40], [21, 5], 'hasard'),
    creneau('light.chambre', [21, 20], [22, 30], 'hasard'),
  ].filter(c => lampes.includes(c.lampe)) } : null;
  return {
    config: HAB_CFG, code, simule: !!HAB_CFG.simulation.actif, lampes, possibles: HAB_POSSIBLES, personnes: 2, plan,
    en_cours: plan ? plan.creneaux.filter(c => c.etat === 'en_cours').map(c => c.lampe) : [],
    journal: plan ? [
      ligneJournal({ module: 'habitee', regle: 'plan', quoi: 'plan du jour', cibles: lampes, n: 0,
        motif: [['d’après il y a {n} jours', { n: HAB_CFG.jours_avant }], ['au hasard dans la plage', {}]],
        detail: plan.creneaux.map(c => ['{lampe} : {creneaux}', { lampe: etiquette(NOMS_HAB[c.lampe]), creneaux: hhmm(c.debut) + '–' + hhmm(c.fin) }]),
        simule: false, ts: a(0, 5) }),
    ] : [],
  };
}

function habiteePatch(patch) {
  const objet = (x) => x && typeof x === 'object' && !Array.isArray(x);
  Object.keys(patch || {}).forEach(k => {
    if (objet(HAB_CFG[k]) && objet(patch[k])) Object.assign(HAB_CFG[k], patch[k]);
    else HAB_CFG[k] = patch[k];
  });
  return HAB_CFG;
}

/* La nuit : la veilleuse d'une chambre reglee, l'extinction du soir armee et
 * la veilleuse mise de cote — c'est l'usage le plus courant, autant le
 * montrer plutot qu'un formulaire vide. */
/* Paresseux, comme `FEN_CFG()` (audit du 03/10) : la pièce de l'éclairage
 * nocturne est une CLÉ, comparée au nom de la zone. Bâtie à l'import, elle
 * restait « Entrée » quand la zone s'appelait « Wejście » : la puce de la
 * pièce se montrait éteinte, et la toucher en rangeait une seconde. */
let NUI_CFG_ = null;
const NUI_CFG = () => (NUI_CFG_ || (NUI_CFG_ = {
  // La veilleuse de Lino (chantier Lumières, § 9) : celle de sa maquette, réglée comme chez lui — éteinte une heure après son allumage.
  veilleuse: { actif: true, lampes: ['light.veilleuse_chambre_lino'], duree: 60, fondu: 5, depuis: '19:00' },
  coucher: { actif: true, heure: '23:30', sauf: ['light.veilleuse_chambre_lino'], jours: [0, 1, 2, 3, 4, 5, 6] },
  eclairage: { actif: true, luminosite: 10, duree: 3, pieces: { [lieu('Entrée')]: { actif: true, capteurs: ['binary_sensor.mouvement_entree'], lampes: ['light.entree'] } } },
}));

function nuitDemo() {
  return {
    config: NUI_CFG(),
    en_cours: [],
    eclairees: {},
    journal: [
      // Les gabarits de nuit.py et du socle (« sous la main »), parties comprises.
      ligneJournal({ module: 'nuit', regle: 'eclairage', quoi: 'allumer', cibles: ['light.entree'], n: 1, motif: [['mouvement : {piece}', { piece: lieu('Entrée') }]], detail: '', simule: false, ts: Date.now() / 1000 - 30000 }),
      ligneJournal({ module: 'nuit', regle: 'eclairage', quoi: 'eteindre', cibles: ['light.entree'], n: 1, motif: [['{n} min sans mouvement', { n: 3 }]], detail: '', simule: false, ts: Date.now() / 1000 - 29700 }),
      // La veilleuse de Lino, éteinte dans sa journée (chantier Lumières, § 8 et 9) : le fondu qui suit est à cette ligne.
      ligneJournal({ module: 'nuit', regle: 'veilleuse', quoi: 'eteindre', cibles: ['light.veilleuse_chambre_lino'], n: 1, motif: [['{n} min', { n: 60 }]], detail: '', simule: false, ts: histoireLumieresAujourdhui().veilleuse }),
      ligneJournal({ module: 'nuit', regle: 'coucher', quoi: 'eteindre', cibles: ['light.salon', 'light.cuisine'], n: 2, motif: '23:30', detail: [['{n} sous la main de quelqu’un', { n: 1 }]], simule: false, ts: Date.now() / 1000 - 54000 }),
    ],
  };
}

function nuitPatch(patch) {
  Object.keys(patch || {}).forEach(k => {
    if (!NUI_CFG()[k]) return;
    // Les pièces de l'éclairage nocturne arrivent une à la fois, comme sur le serveur.
    if (k === 'eclairage' && patch[k] && patch[k].pieces) {
      const pieces = { ...(NUI_CFG().eclairage.pieces || {}) };
      Object.keys(patch[k].pieces).forEach(nom => {
        if (patch[k].pieces[nom] === null) delete pieces[nom];
        else pieces[nom] = { ...(pieces[nom] || {}), ...patch[k].pieces[nom] };
      });
      Object.assign(NUI_CFG()[k], patch[k], { pieces });
    } else Object.assign(NUI_CFG()[k], patch[k]);
  });
  return NUI_CFG();
}

/* Les trois veilles : l'air arme, les piles armees, le tarif au repos faute
 * de capteur de tarif dans la maison de demonstration. */
const VEI_CFG = {
  co2: { actif: true, seuil: 1400, capteurs: [], ventilation: [] },
  batterie: { actif: true, seuil: 15 },
  creuses: { actif: false, entite: '', valeur: '', prises: [] },
  // Le rappel de collecte (chantier G2 ; ADR 0301) : allumé dans la démo, pour qu'on voie la carte et son heure.
  collecte: { actif: true, heure: '19:00', source: '' },
  // « Observer sans agir » (audit du 19/10, H3) : le drapeau du vrai composant, que l'interrupteur des Règles pose avec les autres.
  simulation: { actif: false },
  // Une pièce trop chaude (lot B, ADR 0402, C4) : allumée d'emblée, 27 °C, quinze minutes.
  chaleur: { actif: true, seuil: 27, duree_min: 15, exclues: [], seuils: { chambre: 25, bureau: 28 } },
  // Le froid d'un frigo (M2) : le capteur du frigo de la démo, DÉSIGNÉ — un frigo ne se devine pas à son nom.
  froid: { actif: true, mesures: { 'sensor.capteur_frigo_temperature': { genre: 'frigo', seuil: 8, duree_min: 15, porte: '', critique: false } } },
  // L'onduleur (M5) : allumé d'emblée, ordinaire ; la case « Critique » est décochée.
  onduleur: { actif: true, critique: false, seuil: 20, delai_s: 30 },
  // Les pompes (M11) : aucune désignée tant qu'on n'en a pas choisi une dans la fiche d'une prise qui mesure sa puissance.
  pompes: { actif: true, pompes: {} },
  // La charge du disjoncteur (lot D, ADR 0406, C17) : allumée d'emblée, comme au serveur.
  disjoncteur: { actif: true, seuil: 90, duree_min: 3 },
};

/* Le journal de la maison : les lignes de chaque module, melees dans l'ordre
 * du temps, plus ce que le socle retient en ce moment. La demo montre une
 * main posee sur une lampe (le gel), un volet tenu par la protection
 * solaire, et une ligne simulee — de quoi voir chaque filtre agir. */
const GELS_DEMO = { 'light.salon': 1260 };
/* La ligne simulée de la chambre, une fermeture du soir : une heure après le
 * dernier coucher du soleil passé, à l'horloge des volets — « il y a une
 * heure » la montrait dans ses manœuvres à toute heure (relecture du 13/10,
 * point 8). */
function simuleeChambre() {
  const t = horlogeVolets();
  const ce = soleilDuJour(t, 0).coucher + 60 * MINUTE_MS;
  return ce <= t ? ce : soleilDuJour(t, -1).coucher + 60 * MINUTE_MS;
}
/* Exporté pour `tests/demo_noms.test.mjs`, qui lit ce journal tel que l'écran
 * le reçoit (relecture du 03/10). */
export function reglesDemo(states) {
  const { volets } = voletsDemo(states);
  const lignes = [
    // La règle d'un interrupteur porte son NOM : traduit comme sa fiche (audit du 03/10).
    { module: 'interrupteurs', regle: etiquette('Variateur Salon'), quoi: 'bouton', cibles: ['light.salon'], n: 1, motif: 'on_press_release → light.turn_on', detail: '', simule: false, ts: Date.now() / 1000 - 540 },
    ligneJournal({ module: 'volets', regle: 'planning', quoi: 'fermer', cibles: ['cover.volet_chambre'], n: 1, motif: [['coucher du soleil {d} min', { d: '+30' }]], detail: '', simule: true, ts: simuleeChambre() / 1000 }),
    ...voletsDemo(states).journal, ...fenetresDemo().journal, ...presenceDemo().journal,
    ...nuitDemo().journal, ...veillesDemo(states).journal,
    // Le planning de chauffe écrit au même journal (§ 5.5) : ses lignes, une fois la maison montée.
    ...journalChauffageDemo(),
    // Le minuteur des prises : sa pose et son extinction (chantier Prises, § 6.3).
    ...PRISES_JOURNAL,
    // Les cycles du lave-vaisselle, comme le serveur les écrit (le contrat du plan 1).
    ...journalCyclesDemo(),
    // Le minuteur de l'ampoule de la chambre, posé dans sa journée (chantier Lumières, § 9).
    ...journalLumieresDemo(),
    // Le mode enfant (chantier Mode enfant, § 10) : ce que la maison a ramené, éteint, accordé — les mots du serveur.
    ...ENFANT_JOURNAL,
  ];
  lignes.sort((a, b) => b.ts - a.ts);
  return {
    journal: lignes,
    gels: { ...GELS_DEMO },
    // Ce que la protection solaire tient, et ce qui attend une baie : ce que dit l'état des volets.
    tenues: Object.fromEntries(Object.entries(volets).filter(([, v]) => v.protection).map(([id]) => [id, { module: 'volets', regle: 'soleil' }])),
    attentes: Object.fromEntries(Object.entries(volets).filter(([, v]) => v.attente)
      .map(([id, v]) => [id, { sens: v.attente.sens, motif: v.attente.motif, expire: Date.parse(v.attente.expire) / 1000 }])),
    calme: false,
  };
}

// La dernière sonnerie demandée par personne (lot C, ADR 0405, C22) : en mémoire, comme le composant.
const SONNERIES_DEMO = {};

/* « Où est mon téléphone ? » (lot C, ADR 0405, C22 ; chacun le sien, lot C2, ADR 0414) : Camille et Alex ont un téléphone découvert, comme dans les
 * destinataires. Comme le serveur (`telephone.py`) : un compte ordinaire ne fait sonner que SA personne — celle dont `user_id` est le compte, Alex — et
 * ne la voit qu'elle dans la liste ; un administrateur les voit toutes. La démo ne fait rien sonner : elle répond comme le composant. */
export function telephonesDemo(states, ordinaire) {
  return destinatairesDemo(states, {}).personnes
    .filter(p => p.appareils.length && (!ordinaire || ((states[p.person] || {}).attributes || {}).user_id === ID_COMPTE_DEMO)).map(p => p.person);
}
/** La réponse de `loggia/telephone/sonner` : le refus nommé d'une autre personne que la sienne, une sonnerie toutes les 30 s par personne. */
export function sonnerDemo(person, states, ordinaire, maintenant = Date.now()) {
  if (ordinaire && ((states[person] || {}).attributes || {}).user_id !== ID_COMPTE_DEMO) {
    return Promise.reject({ code: 'telephone_pas_le_sien', message: 'ce telephone n\'est pas le votre : ' + person });
  }
  if (telephonesDemo(states, false).indexOf(person) < 0) return Promise.reject({ code: 'invalid_format', message: 'aucun telephone a faire sonner pour cette personne' });
  const avant = SONNERIES_DEMO[person] || 0;
  if (maintenant - avant < 30000) return Promise.resolve({ envoye: false, attendre: Math.max(1, Math.round((30000 - (maintenant - avant)) / 1000)) });
  SONNERIES_DEMO[person] = maintenant;
  return Promise.resolve({ envoye: true, attendre: 0 });
}
/* Qui reçoit quoi (chantier G2 ; ADR 0301) : la forme de `loggia/notifications/destinataires`. Camille a
 * l'application compagnon — son traceur porte le nom du téléphone — et administre la maison, comme le compte
 * « Démo » ; les autres personnes n'ont pas de téléphone relié. Les corrections sont celles de `loggia_alertes`. */
function destinatairesDemo(states, alertes) {
  const corr = (alertes && alertes.personnes) || {};
  const tel = (states['device_tracker.telephone_de_camille'] || {}).attributes || {};
  const personnes = Object.keys(states).filter(id => id.indexOf('person.') === 0).sort().map((id) => {
    const st = states[id];
    // Camille et Alex ont chacun l'application compagnon (lot C2, ADR 0414 : « chacun le sien » se voit avec deux téléphones).
    const appareils = id === 'person.camille' ? [{ service: 'mobile_app_telephone_de_camille', nom: tel.friendly_name || 'Camille' }]
      : id === 'person.alex' ? [{ service: 'mobile_app_telephone_d_alex', nom: ((states['device_tracker.telephone_d_alex'] || {}).attributes || {}).friendly_name || 'Alex' }] : [];
    const c = corr[id] || {};
    // Les exclusions par public (relecture du 30/10) : la sûreté n'en a jamais.
    const brut = c.exclus;
    const liste = (l) => (Array.isArray(l) ? l.filter(x => typeof x === 'string') : []);
    const exclus = Array.isArray(brut) ? { admins: liste(brut), presents: liste(brut) }
      : { admins: liste((brut || {}).admins), presents: liste((brut || {}).presents) };
    const service = typeof c.service === 'string' ? c.service : '';
    const base = service ? [service] : appareils.map(a => a.service);
    return { person: id, nom: (st.attributes || {}).friendly_name || id, present: st.state === 'home',
      admin: id === 'person.camille' || id === 'person.demo', appareils, service, service_absent: false, exclus,
      recoit: { tous: base, admins: base.filter(s => exclus.admins.indexOf(s) < 0), presents: base.filter(s => exclus.presents.indexOf(s) < 0) } };
  });
  const recoivent = (l, pub) => [...new Set(l.flatMap(p => p.recoit[pub]))];
  const presents = personnes.filter(p => p.present && p.recoit.presents.length);
  return { personnes, repli: (alertes && alertes.service) || '',
    routes: { tous: recoivent(personnes, 'tous'), admins: recoivent(personnes.filter(p => p.admin), 'admins'), presents: recoivent(presents.length ? presents : personnes, 'presents') } };
}

function veillesDemo(states) {
  const classe = (c) => Object.keys(states)
    .filter(id => (id.startsWith('sensor.') || id.startsWith('binary_sensor.'))
      && ((states[id].attributes || {}).device_class === c)).sort();
  return {
    config: VEI_CFG,
    capteurs_co2: classe('carbon_dioxide'),
    capteurs_batterie: classe('battery'),
    notification: true,
    // Deux piles à changer : la santé du système les compte (lot H, ADR 0410, S1), l'Accueil les nomme et les ouvre (24/12, U11).
    // `ancien_traceur` : un appareil désactivé, sans état ; il ne fait ni point ni pile à changer (ADR 0423).
    signales: ['coupure:onduleur_secours', 'bat:sensor.pile_porte_entree', 'bat:sensor.tablette_murale_batterie', 'bat:sensor.ancien_traceur_batterie'],
    // Les pièces qui portent un thermomètre, avec la température du moment (lot B, C4) : la chaleur les surveille.
    pieces: [{ id: 'salon', nom: lieu('Salon'), t: 22.6, dehors: false }, { id: 'chambre', nom: lieu('Chambre'), t: 19.8, dehors: false },
      { id: 'bureau', nom: lieu('Bureau'), t: 23.1, dehors: false }, { id: 'zone_terrasse', nom: lieu('Terrasse'), t: 29.4, dehors: true }],
    // L'onduleur de la maison (M5) : la carte des veilles ne se montre que s'il y en a un.
    onduleurs: [{ id: 'onduleur_secours', nom: etiquette('Onduleur de secours Statut') }],
    // La charge du disjoncteur (C17) : la souscription que publie le compteur de la démo, et la mesure du réseau — sa carte se montre.
    disjoncteur: { kva: 9, mesure: true },
    // Ce que chaque pompe désignée a fait aujourd'hui (M11) : la démo en invente de quoi remplir les puces.
    pompes: Object.fromEntries(Object.keys((VEI_CFG.pompes || {}).pompes || {}).map(id => [id, { passages_jour: 6, plus_long_s: 48, limite_s: 600, apprentissage: true, depuis: null }])),
    // Le compresseur de chaque frigo lié à une prise (lot B2, M2) : la démo ne lie rien d'emblée — aucune prise de la démo n'est un frigo —,
    // et chiffre une part de marche de 37 % dès qu'on en lie une depuis la fiche d'une prise qui mesure.
    compresseurs: Object.fromEntries(Object.entries((VEI_CFG.froid || {}).mesures || {}).filter(([, m]) => m.prise).map(([id, m]) => [id,
      { prise: m.prise, etat: 'repos', depuis: Date.now() / 1000 - 25 * 60, part_24h: 0.37, observe_s: 86400, repos_h: m.repos_h || 3, marche_h: m.marche_h || 2 }])),
    /* Un capteur FIGÉ (ADR 0311) : la température de l'entrée n'a rien relevé depuis 7 h 10 — sa carte et sa fiche écrivent
     * « Dernier relevé il y a 7 h », sans zone. Le serveur en juge sur `last_reported`, que la démo n'a pas : elle le pose. */
    figees: { 'sensor.entree_temperature': Math.round(Date.now() / 1000) - 7 * 3600 - 600 },
    collecte: { sorti: '', rappele: '' },
    // Le gabarit de veilles.py ; le capteur porte le nom de son état, traduit comme lui.
    journal: [ligneJournal({ module: 'veilles', regle: 'co2', quoi: 'prevenir', cibles: [], n: 1, motif: [['{v} ppm', { v: 1310 }]], detail: [['{nom} : {v} ppm, il faut aerer', { nom: lieu('Chambre') + ' CO2', v: 1310 }]], simule: false, ts: Date.now() / 1000 - 9000 })],
  };
}

function veillesPatch(patch) {
  Object.keys(patch || {}).forEach(k => {
    if (VEI_CFG[k]) Object.assign(VEI_CFG[k], patch[k]);
  });
  return VEI_CFG;
}

/* Le confort par épisodes (lot K, ADR 0413) : le froid et l'humidité sont allumés, le reste éteint d'office ; la chambre est humide
 * depuis quarante minutes — la carte « En ce moment » a de quoi se montrer. Les réglages se nettoient comme au serveur : un vrai
 * booléen allume, un seuil hors plage ou un délai illisible reprend le défaut. */
const CONF_CFG = {
  froid: { actif: true, seuil: null, delai: null, critique: false }, humidite: { actif: true, seuil: null, delai: null },
  co2: { actif: false, seuil: null, delai: null }, particules: { actif: false, seuil: null, delai: null }, bruit: { actif: false, seuil: null, delai: null },
};

export function confortDemo() {
  const maintenant = Date.now() / 1000;
  return {
    config: { familles: CONF_CFG },
    capteurs: { froid: [lieu('Bureau'), lieu('Chambre'), lieu('Salon')], humidite: [lieu('Chambre'), lieu('Salon')], co2: [lieu('Salon')], particules: [], bruit: [] },
    episodes: CONF_CFG.humidite.actif
      ? [{ id: 'chambre.humidite.humidity', famille: 'humidite', classe: 'humidity', piece: lieu('Chambre'), valeur: 78, texte: '78 %', depuis: maintenant - 40 * 60, gravite: 'info', compris: false, reporte: null }]
      : [],
    annexes: [],
    affiche: CONF_CFG.humidite.actif ? 1 : 0,
  };
}

export function confortPatch(patch) {
  const familles = (patch && patch.familles) || {};
  Object.keys(familles).forEach(nom => {
    const f = CONF_CFG[nom]; const v = familles[nom];
    if (!f || !v || typeof v !== 'object') return;
    if ('actif' in v) f.actif = v.actif === true;
    if ('seuil' in v && 'seuil' in f) f.seuil = Number.isFinite(Number(v.seuil)) && v.seuil !== null ? Number(v.seuil) : null;
    if ('delai' in v) f.delai = Number.isFinite(Number(v.delai)) && v.delai !== null && Number(v.delai) >= 1 && Number(v.delai) <= 240 ? Math.round(Number(v.delai)) : null;
    if ('critique' in v && 'critique' in f) f.critique = v.critique === true;
  });
  return { config: { familles: CONF_CFG }, etat: confortDemo() };
}

/* Le planning des robots (ADR 0043). Lundi vaut 0, comme côté serveur. La
 * tondeuse de la démo a son capteur de pluie : c'est lui que l'onglet montre. */
/* Le code administrateur de la demo : verifie « par le serveur », comme en vrai. */
// `passe` (chantier Mode enfant, E2 B) : jusqu'à quand un code juste vaut laissez-passer — cinq minutes, pour les réglages du parent.
// Jamais défini au départ, comme une maison neuve (ADR 0279) : le profil Admin propose de le créer.
const PIN_DEMO = { code: null, rates: 0, passe: 0 };

/* Paresseux, comme `SCN_CFG()` (audit du 03/10) : la zone de la tondeuse porte
 * le nom de son interrupteur, et la langue de la maison n'est connue qu'à
 * `installerDemo`. Bâti à l'import, le planning annonçait « Pelouse avant »
 * à côté de la puce « Front lawn ». Les zones de l'aspirateur, elles, sont les
 * clés que le ROBOT publie (`rooms`) : françaises sur ses puces, elles le
 * restent ici. */
let ROB_CFG_ = null;
const ROB_CFG = () => (ROB_CFG_ || (ROB_CFG_ = {
  plannings: [
    // Un passage par ZONES de Home Assistant (tranche robots 2, R5) : la zone garde son identifiant, jamais un segment.
    { id: 'p-semaine', robot: 'vacuum.aspirateur', heure: '09:30', jours: [0, 1, 2, 3, 4], actif: true,
      zones: [{ id: 'zone:salon', nom: lieu('Salon'), segments: [], zone: 'salon' }, { id: 'zone:cuisine', nom: lieu('Cuisine'), segments: [], zone: 'cuisine' }] },
    // Un passage d'AVANT, par segments : il part comme avant tant que le robot sait les viser.
    { id: 'p-samedi', robot: 'vacuum.aspirateur', heure: '18:00', jours: [5], actif: true, zones: [{ id: 'seg:3', nom: lieu('Bureau'), segments: [3] }] },
    // 23:00 le dimanche, ALLUMÉ (chantier IoT, § 10) : pris dans « Ne pas déranger » (22:00–07:00), il le dit et ne partira pas.
    { id: 'p-nuit', robot: 'vacuum.aspirateur', heure: '23:00', jours: [6], actif: true, zones: [] },
    { id: 'p-tonte', robot: 'lawn_mower.tondeuse', heure: '10:00', jours: [1, 4], actif: true,
      zones: [{ id: 'switch.tondeuse_zone_pelouse_avant', nom: etiquette('Pelouse avant'), segments: [] }] },
  ],
  robots: { 'vacuum.aspirateur': { calme: { actif: true, debut: '22:00', fin: '07:00' }, pluie: { actif: false } } },
}));

/* Une COPIE à chaque réponse, comme un vrai serveur : l'écran ne doit pas
 * tenir l'objet que la commande suivante modifiera. */
const copieRobots = () => JSON.parse(JSON.stringify(ROB_CFG()));

/* Les minuteurs de la démo : en mémoire, comme la table du vrai composant —
 * une heure de fin en secondes, et le temps S'AJOUTE à ce qui reste. */
const MIN_DEMO = {};
/** Un appareil qui passe à `off` n'a plus de minuteur, comme chez le vrai composant (`minuteurs.py`, `_sur_etat`) : « off »
 *  seulement — une lampe qui décroche (`unavailable`) n'a pas été éteinte, son minuteur tient. Éteinte à la main puis
 *  rallumée, une lampe ou une prise ne retrouve donc pas son « S'éteint à ». */
export function minuteurSiEteint(id, etat) {
  if (String(etat).toLowerCase() === 'off') delete MIN_DEMO[id];
}
/* Les rappels (07/11, usage étape 11), comme le vrai composant (`rappels.py`) : ceux du compte de la démo, à venir, l'heure
 * du serveur, et un téléphone où les recevoir (`peut`). Un rappel reposé pour le même appareil remplace le précédent. Rien
 * ne sonne : la démo n'a pas de téléphone. */
const RAP_DEMO = [];
function rappelsDemo() {
  const t = Date.now() / 1000;
  for (let i = RAP_DEMO.length - 1; i >= 0; i--) if (RAP_DEMO[i].quand <= t) RAP_DEMO.splice(i, 1);
  return { rappels: RAP_DEMO.map(r => ({ ...r })).sort((a, b) => a.quand - b.quand), maintenant: t, peut: true, calme: null };
}
function rappelPoserDemo(msg) {
  const entite = msg.entity_id || null;
  for (let i = RAP_DEMO.length - 1; i >= 0; i--) if ((RAP_DEMO[i].entite || null) === entite) RAP_DEMO.splice(i, 1);
  RAP_DEMO.push({ id: 'demo' + (RAP_DEMO.length + 1) + '-' + Math.round(Number(msg.quand)), quand: Number(msg.quand), entite, sorte: msg.sorte });
  return rappelsDemo();
}
function minuteursDemo() {
  const maintenant = Date.now() / 1000;
  const en_cours = {};
  Object.keys(MIN_DEMO).forEach(id => { if (MIN_DEMO[id].fin > maintenant) en_cours[id] = { ...MIN_DEMO[id] }; else delete MIN_DEMO[id]; });
  return { minuteurs: en_cours, maintenant };
}
function minuteursPoser(id, minutes) {
  const maintenant = Date.now() / 1000;
  const actuel = MIN_DEMO[id] && MIN_DEMO[id].fin > maintenant ? MIN_DEMO[id] : null;
  const n = Math.max(1, Math.min(24 * 60, Number(minutes) || 30));
  MIN_DEMO[id] = { fin: Math.min((actuel ? actuel.fin : maintenant) + n * 60, maintenant + 24 * 3600), duree: (actuel ? actuel.duree : 0) + n };
  return minuteursDemo();
}

/* ── Le carnet des robots (chantier IoT, I3 A ; § 10 de la conception) ────────
 *
 * Ce que tient `robots.py` : les passages de sa maquette — relatifs à l'heure de
 * la démo, en secondes comme le serveur — et la session en cours : la tondeuse en
 * pleine tonte sur « Pelouse arrière » depuis 1 h 40 ; avec `?demo&robots=pause`,
 * l'aspirateur en pause sur Salon et Cuisine, 23 m² faits. Il suit les robots
 * comme le vrai (`suivreRobots`) : un robot qui se met au travail ouvre une
 * session — les pièces d'un départ lancé par Loggia, sinon aucune —, la base,
 * l'arrêt ou une erreur la ferment. Paresseux, comme `ROB_CFG()` : les noms
 * suivent la langue de la maison, connue à `installerDemo`. */
let horlogeRobots = () => Date.now();
let VARIANTE_ROBOTS = null;
let CARNET_ROB_ = null;
const ROBOTS_DEMO = /^(vacuum|lawn_mower)\./;
/* La phase d'un robot, celle de ses cartes (`phaseRobot`, robots.js), pour les états que la démo pose. Recopiée, pas importée :
 * un import de robots.js depuis la démo — chargée à la demande, comme le démarrage — tirait du démarrage un morceau qu'ils
 * partageaient (mesuré le 18/10 : `boot-*.js` −51 216 octets, mais un morceau de 52 576 chargé avec lui ; la borne ne mesurait
 * plus ce que le démarrage charge). tests/demo_robots.test.mjs la compare à `phaseRobot`. */
const PHASES_ROBOT_DEMO = { cleaning: 'travail', mowing: 'travail', paused: 'pause', returning: 'retour', docked: 'base', idle: 'repos', error: 'erreur' };
export const phaseRobotDemo = (etat) => PHASES_ROBOT_DEMO[etat] || 'absent';
// Les aires de la tondeuse, par leur interrupteur : le nom que la fiche leur donne (le sien, sans « Tondeuse Zone »).
const AIRES_DEMO = { 'switch.tondeuse_zone_pelouse_avant': 'Pelouse avant', 'switch.tondeuse_zone_pelouse_arriere': 'Pelouse arrière', 'switch.tondeuse_zone_cote_garage': 'Côté garage' };
const aireDemo = (id) => ({ id, nom: etiquette(AIRES_DEMO[id] || id) });
function carnetRobots() {
  if (CARNET_ROB_) return CARNET_ROB_;
  const t = horlogeRobots();
  const le = (jours, h, m) => { const d = new Date(t); d.setDate(d.getDate() - jours); d.setHours(h, m, 0, 0); return d.getTime() / 1000; };
  // Les zones de Home Assistant, par leur identifiant de zone (tranche robots 2) : les puces de « Où » retrouvent ce qui se nettoie.
  const salonCuisine = [{ id: 'zone:salon', nom: lieu('Salon') }, { id: 'zone:cuisine', nom: lieu('Cuisine') }];
  const avant = [aireDemo('switch.tondeuse_zone_pelouse_avant')];
  const passage = (robot, debut, min, issue, x) => ({ robot, debut, fin: debut + min * 60, travail_s: min * 60, issue, zones: [], tout: false, source: 'loggia', surface: null, motif: null, ...x });
  CARNET_ROB_ = {
    passages: [
      passage('vacuum.aspirateur', le(1, 8, 30), 51, 'termine', { zones: salonCuisine, surface: 42 }),
      passage('vacuum.aspirateur', le(3, 8, 30), 22, 'interrompu', { zones: salonCuisine, surface: 19, motif: etiquette('Bloqué sous le canapé') }),
      passage('vacuum.aspirateur', le(5, 14, 2), 94, 'termine', { tout: true, surface: 68 }),
      passage('lawn_mower.tondeuse', le(2, 10, 0), 72, 'termine', { zones: avant, surface: 210 }),
      passage('lawn_mower.tondeuse', le(4, 10, 0), 40, 'interrompu', { zones: avant, surface: 96, motif: etiquette('Pluie détectée') }),
    ],
    en_cours: {
      'lawn_mower.tondeuse': { debut: t / 1000 - 100 * 60, zones: [aireDemo('switch.tondeuse_zone_pelouse_arriere')], tout: false, source: 'loggia', surface: 140 },
      ...(VARIANTE_ROBOTS === 'pause' ? { 'vacuum.aspirateur': { debut: t / 1000 - 25 * 60, zones: salonCuisine, tout: false, source: 'loggia', surface: 23 } } : {}),
    },
  };
  return CARNET_ROB_;
}

/* Les variantes des robots (`?demo&robots=…`) : `pause` (§ 10 : l'aspirateur s'est arrêté au milieu de Salon et Cuisine), et celles
 * de la tranche robots 2 (§ 9 de sa conception) — `sans-association` (le bit, rien d'associé, et un robot qui ne publie pas ses
 * pièces, comme un Roborock : le chemin exact à un administrateur), `sans-association-rooms` (le bit, rien d'associé, les pièces
 * publiées par `spot_area`), `exception` (un Ecovacs sans le bit qui publie `rooms`, sans aucun script de départ : la commande de ses
 * scripts, avec le compteur de passages de l'appareil), `rooms-vide` (le même, un jour sans carte), `scripts` (ses interrupteurs et
 * son script gardent la main devant une association de Home Assistant), `carte-changee` (la réparation de Home Assistant ouverte),
 * `etages` (deux cartes) ; et, depuis la passe bis du 20/10 (sa décision « Mon script garde la main »), SON cas : `scripts-sans-pieces`
 * (son Ecovacs sans le bit qui publie `rooms`, ses interrupteurs, ses cinq scripts par rôle SANS celui des pièces — aucune puce, la
 * ligne qui dit où le désigner) et `scripts-avec-pieces` (le même, le script des pièces désigné — les puces sont ses interrupteurs). */
const VARIANTES_ROBOTS = ['pause', 'sans-association', 'sans-association-rooms', 'exception', 'rooms-vide', 'scripts', 'carte-changee', 'etages', 'scripts-sans-pieces', 'scripts-avec-pieces'];
const VARIANTES_SCRIPTS = ['scripts', 'scripts-sans-pieces', 'scripts-avec-pieces'];
function varianteRobots(states) {
  const id = 'vacuum.aspirateur';
  if (!states[id]) return;
  const v = VARIANTE_ROBOTS;
  if (v === 'pause') states[id] = { ...states[id], state: 'paused' };
  // Un robot qui ne publie pas ses pièces (Roborock n'a pas d'attribut `rooms`) : rien à offrir tant que l'association n'est pas faite.
  if (v === 'sans-association') states[id] = { ...states[id], attributes: { ...states[id].attributes, rooms: {} } };
  if (v === 'exception' || v === 'rooms-vide' || v === 'scripts-sans-pieces' || v === 'scripts-avec-pieces') {
    // Sans le bit CLEAN_AREA : Home Assistant n'offre ni l'association ni `clean_area`, et refuse `spot_area` (R1).
    states[id] = { ...states[id], attributes: { ...states[id].attributes, supported_features: 8828, ...(v === 'rooms-vide' ? { rooms: {} } : {}) } };
    if (v === 'exception') states['number.aspirateur_compteur_de_nettoyage'] = s(2, { friendly_name: 'Aspirateur Compteur de nettoyage', min: 1, max: 4, step: 1 });
  }
  if (v === 'etages') states['select.aspirateur_carte_active'] = s(etiquette('Rez-de-chaussée'), { friendly_name: 'Aspirateur Carte active', options: [etiquette('Rez-de-chaussée'), etiquette('Étage')] });
  if (VARIANTES_SCRIPTS.indexOf(v) >= 0) {
    states['script.nettoyer_pieces_demo'] = s('off', { friendly_name: etiquette('Nettoyer les pièces choisies') });
    states['input_boolean.nettoyer_salon_demo'] = s('off', { friendly_name: etiquette('Nettoyer le salon') });
    states['input_boolean.nettoyer_cuisine_demo'] = s('off', { friendly_name: etiquette('Nettoyer la cuisine') });
  }
  if (v === 'scripts-sans-pieces' || v === 'scripts-avec-pieces') {
    // Ses cinq scripts par rôle, et un script de la maison qui n'est pas au robot (les suggestions de la roue les rangent à part).
    states['script.aspirateur_nettoyer_tout'] = s('off', { friendly_name: etiquette('Nettoyer tout le logement') });
    states['script.aspirateur_pause'] = s('off', { friendly_name: etiquette('Pause de l’aspirateur') });
    states['script.aspirateur_reprendre'] = s('off', { friendly_name: etiquette('Reprendre l’aspirateur') });
    states['script.aspirateur_retour_base'] = s('off', { friendly_name: etiquette('Retour à la base') });
    states['script.aspirateur_localiser'] = s('off', { friendly_name: etiquette('Localiser l’aspirateur') });
    states['script.arroser_le_jardin_demo'] = s('off', { friendly_name: etiquette('Arroser le jardin') });
  }
}

/* Les scripts de la maison que le faux serveur reconnaît (`vacuumScripts`) : ceux de la description de la maison telle qu'elle est
 * dans le magasin de la démo quand on la lui donne (`entites`, lu par `installerDemo` — un rôle désigné dans la roue compte sur-le-champ),
 * sinon ceux de la variante. */
function scriptsDemo(entites = null) {
  const e = entites && typeof entites === 'object' ? entites : configDemo().loggia_entities;
  return e && e.vacuumScripts && typeof e.vacuumScripts === 'object' ? e.vacuumScripts : {};
}
const ROLES_SCRIPTS_DEMO = ['nettoyer_tout', 'pieces_selectionnees', 'pause', 'reprendre', 'retour_base', 'localiser'];
/* Un script maison qui RÉPOND (petit paquet du 26/10), la règle du vrai (`_etat_script`) : absent de la maison, ou muet (`unavailable`,
 * `unknown`), il n'existe pas — il ne part pas, ne garde pas la main sur les pièces. La démo le croyait là dès qu'il avait un état. */
function scriptRepondDemo(states, id) {
  const st = typeof id === 'string' ? states[id] : null;
  return !!st && ['unavailable', 'unknown'].indexOf(String(st.state || '').toLowerCase()) < 0;
}

/* L'aspirateur principal que le faux serveur retient (petit paquet du 25/10), la règle du vrai (`_aspirateur_principal`) : celui que la
 * description nomme (`vacuum.main`) s'il est dans la maison, sinon le SEUL aspirateur, sinon aucun. Ses scripts ne valent que pour lui. */
function principalDemo(states, entites = null) {
  const e = entites && typeof entites === 'object' ? entites : configDemo().loggia_entities;
  const nomme = e && e.vacuum && typeof e.vacuum === 'object' ? e.vacuum.main : null;
  if (typeof nomme === 'string' && nomme.startsWith('vacuum.') && states[nomme]) return nomme;
  const tous = Object.keys(states).filter(id => id.startsWith('vacuum.'));
  return tous.length === 1 ? tous[0] : null;
}

/* `loggia/robots/scripts` (passe bis 2 du 20/10, relecture de contrôle) : la roue de la popup envoie le RÔLE seul, et le faux serveur
 * le fond dans la description de la maison telle qu'elle est dans le magasin de la démo — `fusion_vacuum_scripts` du vrai : rien d'autre
 * que `vacuumScripts[role]` ne bouge, un rôle vide (`script` null) est retiré et le dernier emporte `vacuumScripts`, une description
 * illisible refuse (`description_illisible`). Pure : rend la description d'après. */
export function designerScriptDemo(entites, role, script) {
  const refus = (message) => Object.assign(new Error(message), { code: 'invalid_format' });
  if (ROLES_SCRIPTS_DEMO.indexOf(role) < 0) throw refus('role de script invalide');
  if (script != null && !(typeof script === 'string' && /^script\.[a-z0-9_]+$/.test(script))) throw refus('script invalide');
  const e = entites == null ? {} : entites;
  // Son code à lui, comme le vrai (petit paquet du 25/10) : la roue le dit en une phrase.
  if (typeof e !== 'object' || Array.isArray(e)) throw Object.assign(new Error('description de la maison illisible : loggia_entities'), { code: 'description_illisible' });
  const scripts = { ...(e.vacuumScripts && typeof e.vacuumScripts === 'object' && !Array.isArray(e.vacuumScripts) ? e.vacuumScripts : {}) };
  if (script == null) delete scripts[role]; else scripts[role] = script;
  const suite = { ...e };
  if (Object.keys(scripts).length) suite.vacuumScripts = scripts; else delete suite.vacuumScripts;
  return suite;
}

/* Les zones de Home Assistant de la maison de la démo, associées à l'aspirateur : zone, nom, étage, numéro de pièce du robot. */
const ZONES_ROBOT_DEMO = [['cuisine', 'Cuisine', 'rdc', 2], ['entree', 'Entrée', 'rdc', 5], ['salon', 'Salon', 'rdc', 1], ['bureau', 'Bureau', 'etage', 3], ['chambre', 'Chambre', 'etage', 4]];

/* `pieces` de `loggia/robots/etat` (tranche robots 2, § 5.2 ; allégé à la passe bis du 20/10 de ce que l'écran ne lit pas) : ce que
 * le vrai serveur lit de Home Assistant, selon la variante — et ses scripts de départ tels que le magasin de la démo les dit
 * (`entites`), comme le vrai serveur lit la description de la maison. */
function piecesRobotDemo(states, entites = null) {
  const st = states['vacuum.aspirateur'];
  if (!st) return null;
  const a = st.attributes || {};
  const v = VARIANTE_ROBOTS;
  const capable = !!(Number(a.supported_features) & 16384);
  const association = capable && v !== 'sans-association' && v !== 'sans-association-rooms';
  const zones = [], autres_zones = [];
  if (association) ZONES_ROBOT_DEMO.forEach(([zone, nom, etage, seg]) => {
    if (v === 'etages' && etage === 'etage') { autres_zones.push(zone); return; }
    zones.push({ id: 'zone:' + zone, nom: lieu(nom), zone, segments: ['m1_' + seg] });
  });
  const rooms = a.rooms && typeof a.rooms === 'object' ? a.rooms : {};
  const segments = Object.keys(rooms).map(slug => ({ id: 'seg:' + rooms[slug], nom: slug.charAt(0).toUpperCase() + slug.slice(1).replace(/_/g, ' '), slug, segments: [Number(rooms[slug])] }))
    .sort((x, y) => x.segments[0] - y.segments[0]);
  // Un script de DÉPART désigné et présent (sa décision du 20/10) : la source `scripts`, et Loggia ne prend pas la main sur les pièces.
  const scripts = principalDemo(states, entites) === 'vacuum.aspirateur' ? scriptsDemo(entites) : {};
  const present = (id) => scriptRepondDemo(states, id);
  const script = present(scripts.pieces_selectionnees) ? 'pieces' : present(scripts.nettoyer_tout) ? 'depart' : null;
  const commande = script ? null : zones.length ? 'clean_area' : segments.length ? (capable ? 'spot_area' : 'clean_V2') : null;
  return {
    source: script ? 'scripts' : commande === 'clean_area' ? 'zones' : commande ? 'segments' : 'aucune',
    capable, association, carte_changee: v === 'carte-changee', script_pieces: script === 'pieces', zones,
    autres_cartes: autres_zones.length ? [{ carte: etiquette('Étage'), n: autres_zones.length }] : [], autres_zones,
    segments,
    // Les rôles désignés (passe bis 2 du 20/10) : la roue lit la vérité du serveur — ici, la description du magasin de la démo.
    scripts: Object.fromEntries(Object.entries(scripts).filter(([r, s]) => ROLES_SCRIPTS_DEMO.indexOf(r) >= 0 && typeof s === 'string')),
  };
}

/* Le carnet suit les robots, comme les écouteurs de `robots.py` : au travail sans session, il en ouvre une — partie sans Loggia,
 * ses pièces ne se savent pas ; sur la base, arrêté ou en erreur, il la ferme — moins d'une minute, c'est un faux départ, qui ne se
 * garde pas. Un robot muet garde la sienne ouverte. */
function suivreRobots(states) {
  const c = carnetRobots();
  const t = horlogeRobots() / 1000;
  Object.keys(states).filter(id => ROBOTS_DEMO.test(id)).forEach(id => {
    const phase = phaseRobotDemo(states[id].state);
    const s = c.en_cours[id];
    if (phase === 'travail' && !s) c.en_cours[id] = { debut: t, zones: [], tout: false, source: 'appareil', surface: null };
    else if (s && (phase === 'base' || phase === 'repos' || phase === 'erreur')) {
      if (t - s.debut >= 60) {
        c.passages.push({ robot: id, debut: s.debut, fin: t, travail_s: t - s.debut, issue: phase === 'base' ? 'termine' : phase === 'erreur' ? 'erreur' : 'interrompu',
          zones: s.zones, tout: s.tout, source: s.source, surface: s.surface, motif: null });
      }
      delete c.en_cours[id];
    }
  });
}

/* `loggia/robots/etat` : la configuration, et le carnet tel que le serveur le rend — le passage le plus récent d'abord, une COPIE.
 * `entites` : la description de la maison du magasin de la démo (ses scripts désignés dans la roue), quand l'appelant la donne. */
function robotsDemo(states, entites = null) {
  suivreRobots(states);
  const c = carnetRobots();
  const t = horlogeRobots() / 1000;
  const zones = (l) => l.map(z => ({ ...z }));
  const en_cours = {};
  Object.keys(c.en_cours).forEach(id => {
    const s = c.en_cours[id];
    en_cours[id] = { debut: s.debut, phase: phaseRobotDemo(states[id] && states[id].state), duree_min: Math.max(0, Math.round((t - s.debut) / 60)),
      zones: zones(s.zones), tout: s.tout, source: s.source, surface: s.surface, libelle: s.libelle || null };
  });
  return {
    // L'aspirateur principal que le faux serveur retient (petit paquet du 25/10) : l'écran le lit pour tout ce qui touche aux scripts.
    principal: principalDemo(states, entites),
    config: copieRobots(), meteo: Object.keys(states).filter(id => id.startsWith('weather.')).sort()[0] || null, journal: [],
    passages: c.passages.slice().sort((a, b) => b.fin - a.fin).map(p => ({ robot: p.robot, debut: p.debut, fin: p.fin, duree_min: Math.round(p.travail_s / 60), issue: p.issue,
      zones: zones(p.zones), tout: p.tout, source: p.source, surface: p.surface, motif: p.motif, libelle: p.libelle || null })),
    // Plus de `maintenant` (passe bis du 18/10, point 10), comme le serveur : l'écran ne le lisait pas.
    /* Une erreur récente, gardée par le carnet (lot 9 du 31/10, ADR 0313) : l'aspirateur s'est coincé il y a deux heures, puis il est
     * rentré ; sa popup la dit encore, avec son heure. */
    en_cours, erreurs: { 'vacuum.aspirateur': { texte: etiquette('Bloqué sous le canapé'), t: t - 2 * 3600, date: t - 2 * 3600 } },
    // Les pièces de chaque aspirateur selon Home Assistant (tranche robots 2, R3) : la variante décide, et ses scripts désignés.
    pieces: states['vacuum.aspirateur'] ? { 'vacuum.aspirateur': piecesRobotDemo(states, entites) } : {},
  };
}

/* `loggia/robots/lancer` (I3 A), et ses refus — ceux du vrai composant, leurs codes avec : un robot muet, déjà en route, des
 * pièces sans segment (l'aspirateur ne saurait pas les viser), une zone qui n'est pas la sienne. Le robot part ; une tondeuse
 * allume ses aires choisies et éteint les autres ; le carnet ouvre le passage avec ses pièces. `entites` : la description de la
 * maison du magasin de la démo (passe bis du 20/10) — ses scripts par rôle, un rôle désigné dans la roue compte sur-le-champ. */
function lancerRobotDemo(states, msg, toucher, entites = null) {
  const rid = msg && msg.robot;
  const st = rid && ROBOTS_DEMO.test(rid) ? states[rid] : null;
  const refus = (code, message) => Promise.reject({ code, message });
  if (!st) return refus('invalid_format', 'robot invalide');
  // Les scripts maison (`vacuumScripts`, passe bis du 18/10, point A) : le serveur ne lance que les siens — celui du RÔLE demandé,
  // désigné pour l'aspirateur PRINCIPAL et présent ; la maison par défaut n'en a pas.
  const scripts = rid === principalDemo(states, entites) ? scriptsDemo(entites) : {};
  /* « Localiser », que le serveur décide (petit paquet du 25/10) : son script `localiser` s'il en désigne un qui répond, sinon `locate` —
   * l'un comme l'autre ne change rien à la démo (il bipe, la carte le dit). Un aspirateur seulement ; muet, il se refuse. Jamais un
   * départ : sans cette branche, le faux serveur ferait partir le robot pour tout le logement. */
  if (msg.localiser) {
    if (!rid.startsWith('vacuum.') || msg.script != null || (Array.isArray(msg.zones) && msg.zones.length)) return refus('invalid_format', 'localiser se demande seul : ' + rid);
    if (phaseRobotDemo(st.state) === 'absent') return refus('robot_injoignable', 'robot injoignable : ' + rid);
    return Promise.resolve(robotsDemo(states, entites));
  }
  const script = msg.script != null;
  if (script && !(scripts[msg.role] === msg.script && scriptRepondDemo(states, msg.script))) {
    return refus('script_inconnu', 'script inconnu de ce robot : ' + rid);
  }
  const domaine = rid.split('.')[0];
  const phase = phaseRobotDemo(st.state);
  let zones = Array.isArray(msg.zones) ? msg.zones.filter(z => z && z.id) : [];
  let tout = !zones.length;
  suivreRobots(states); // le passage qui finissait se range d'abord
  // Muet, il se refuse pour TOUT rôle, geste par script compris, comme chez le vrai (trois défauts du 25/10, ADR 0218).
  if (phase === 'absent') return refus('robot_injoignable', 'robot injoignable : ' + rid);
  if (script && (msg.role === 'pause' || msg.role === 'reprendre' || msg.role === 'retour_base' || msg.role === 'localiser')) {
    // Un GESTE par script (`script.turn_on` chez le vrai) : la démo joue ce que le script ferait ; localiser ne change rien.
    const cible = { pause: 'paused', reprendre: 'cleaning', retour_base: 'returning' }[msg.role];
    if (cible) toucher(rid, cible);
    return Promise.resolve(robotsDemo(states, entites));
  }
  if (phase === 'travail' || phase === 'pause' || phase === 'retour') return refus('deja_en_route', 'deja en route : ' + rid);
  if (script) {
    // Un script de DÉPART part : le passage dit son nom — les pièces choisies par leurs interrupteurs, ou tout le logement.
    const nom = (states[msg.script].attributes || {}).friendly_name || msg.script;
    toucher(rid, 'cleaning');
    carnetRobots().en_cours[rid] = { debut: horlogeRobots() / 1000, zones: zones.map(z => ({ id: String(z.id), nom: String(z.nom || z.id) })),
      tout: msg.role === 'nettoyer_tout', source: 'loggia', surface: null, libelle: nom };
    return Promise.resolve(robotsDemo(states, entites));
  }
  // Un passage ne mêle pas les zones de Home Assistant et les segments (`lire_zones` du vrai) : `invalid_format`, comme lui.
  if (zones.length && zones.some(z => z.zone) && !zones.every(z => z.zone)) return refus('invalid_format', 'un passage vise des zones de Home Assistant ou des segments, pas les deux');
  // Sa décision du 20/10 : un script de départ désigné et présent garde la main sur les pièces — ni zones, ni segments d'ici.
  const scriptDepart = scriptRepondDemo(states, scripts.pieces_selectionnees) || scriptRepondDemo(states, scripts.nettoyer_tout);
  if (zones.length && domaine === 'vacuum' && scriptDepart) return refus('scripts_gardent_la_main', 'vos scripts gardent la main pour les pieces : ' + rid);
  if (domaine === 'lawn_mower') {
    const aires = Object.keys(states).filter(id => AIRES_DEMO[id]);
    if (zones.some(z => aires.indexOf(z.id) < 0)) return refus('zone_inconnue', 'zone inconnue : ' + rid);
    const visees = zones.map(z => z.id);
    if (visees.length) { toucher(visees, 'on'); toucher(aires.filter(a => visees.indexOf(a) < 0), 'off'); }
    // Sans aire choisie, elle tond ses aires DÉJÀ allumées, sans rien basculer, que le carnet nomme — comme le serveur (passe bis du
    // 18/10, point 2) ; toutes ses aires visées : « tout le jardin ». Aucune allumée : elle ne part pas (passe bis 2, point D).
    if (!zones.length) zones = aires.filter(a => states[a].state === 'on').map(aireDemo);
    if (aires.length && !zones.length) return refus('aucune_aire', 'aucune zone allumee : ' + rid);
    tout = !aires.length || aires.every(a => zones.some(z => z.id === a));
    toucher(rid, 'mowing');
  } else if (zones.length && zones.every(z => z.zone)) {
    /* Des ZONES de Home Assistant (tranche robots 2, R4) : ce que le vrai serveur vérifie AVANT d'appeler `vacuum.clean_area` — le
     * bit, l'association, une zone sans pièce, une zone d'une autre carte. */
    const pieces = piecesRobotDemo(states, entites);
    if (!pieces.capable) return refus('pieces_inconnues', 'pieces inconnues : ' + rid);
    if (!pieces.association) return refus('association_absente', 'association absente : ' + rid);
    const connues = new Set(pieces.zones.map(z => z.zone));
    const hors = zones.find(z => !connues.has(z.zone));
    if (hors) return refus(pieces.autres_zones.indexOf(hors.zone) >= 0 ? 'autre_carte' : 'zone_sans_piece', 'zone sans piece : ' + hors.zone);
    toucher(rid, 'cleaning');
  } else if (zones.length) {
    // Chez Ecovacs, la liste que le robot publie fait foi (Q2) : un segment qu'il ne publie plus — ou plus rien publié — ne part pas ;
    // la liste périmée se dit AVANT des pièces inconnues (passe bis du 20/10, point 3), comme chez le vrai.
    const publies = new Set(Object.values((st.attributes || {}).rooms || {}).flat().map(Number));
    if (zones.some(z => !Array.isArray(z.segments) || z.segments.some(seg => !publies.has(Number(seg))))) return refus('pieces_perimees', 'liste des pieces perimee : ' + rid);
    if (zones.some(z => !z.segments.length)) return refus('pieces_inconnues', 'pieces inconnues : ' + rid);
    toucher(rid, 'cleaning');
  } else {
    toucher(rid, 'cleaning');
  }
  carnetRobots().en_cours[rid] = { debut: horlogeRobots() / 1000, zones: zones.map(z => ({ id: String(z.id), nom: String(z.nom || z.id) })), tout, source: 'loggia', surface: null };
  return Promise.resolve(robotsDemo(states, entites));
}

/* Les services d'un robot : des services explicites, jamais `toggle`. `send_command` est le départ par pièces des intégrations
 * connues (`spot_area`, `app_segment_clean`) ; `locate` ne change rien — il bipe, la carte le dit. Un appareil mort reste mort.
 * `plusTard` : le retour à la base prend quatre secondes (un test les fait passer d'un coup). */
function serviceRobotDemo(states, domaine, service, data, toucher, plusTard = (f, ms) => setTimeout(f, ms)) {
  [].concat((data && data.entity_id) || []).forEach(x => {
    const st = states[x];
    if (!st || st.state === 'unavailable') return;
    // `clean_V2` : la commande de ses scripts, que l'écran envoie en direct à un Ecovacs sans le bit (tranche robots 2, Q2 A) ;
    // `clean_area` : le contrat commun de Home Assistant ≥ 2026.3 (R4).
    const piece = service === 'send_command' && /spot_area|segment_clean|clean_V2/.test(String(data.command));
    const cible = piece ? 'cleaning' : { start_mowing: 'mowing', start: 'cleaning', clean_area: 'cleaning', pause: 'paused', dock: 'returning', return_to_base: 'returning', stop: 'idle' }[service];
    if (cible) {
      toucher(x, cible);
      // Un robot qui rentre met du temps : sans ce délai la démonstration sauterait l'étape que la fiche sert justement à montrer.
      if (cible === 'returning') plusTard(() => { if (states[x] && states[x].state === 'returning') toucher(x, 'docked'); }, 4000);
    } else if (service === 'set_fan_speed') toucher(x, null, { fan_speed: data.fan_speed });
  });
}

/**
 * La maison des robots, son horloge réglée, pour tests/demo_robots.test.mjs : les états (et la variante `pause`), l'index,
 * `loggia/robots/etat`, le départ et les services — le carnet et le planning neufs à chaque appel ; `avancer(ms)` fait passer le
 * temps ; le retour à la base n'y attend pas ses quatre secondes.
 */
export function maisonRobotsDemo({ quand = null, variante = null } = {}) {
  let t = quand == null ? Date.now() : Number(quand);
  horlogeRobots = () => t;
  VARIANTE_ROBOTS = VARIANTES_ROBOTS.indexOf(variante) >= 0 ? variante : null;
  CARNET_ROB_ = null;
  ROB_CFG_ = null;
  const states = etatsInitiaux();
  varianteRobots(states);
  const toucher = (id, etat, attrs) => {
    if (Array.isArray(id)) { id.forEach(x => toucher(x, etat, attrs)); return; }
    const cur = states[id]; if (!cur) return;
    const quandIso = new Date(t).toISOString();
    states[id] = { ...cur, state: etat != null ? String(etat) : cur.state, attributes: { ...cur.attributes, ...(attrs || {}) }, last_updated: quandIso, last_changed: quandIso };
  };
  return {
    states,
    avancer: (ms) => { t += Number(ms) || 0; },
    index: () => indexDemo(states),
    // `entites` : la description de la maison telle qu'un test la pose (un rôle désigné dans la roue), sinon celle de la variante.
    etat: (entites = null) => robotsDemo(states, entites),
    lancer: (msg, entites = null) => lancerRobotDemo(states, msg, toucher, entites),
    // La roue (passe bis 2 du 20/10) : le rôle seul, fondu dans la description — celle qu'on donne, sinon celle de la variante.
    designer: (role, script, entites = null) => designerScriptDemo(entites || configDemo().loggia_entities, role, script),
    service: (domaine, service, data) => serviceRobotDemo(states, domaine, service, data, toucher, (f) => f()),
    // La configuration de la maison, selon la variante (ses scripts et interrupteurs dans `scripts`).
    config: () => configDemo(),
  };
}

function robotsPatch(patch) {
  const p = patch || {};
  if (Array.isArray(p.plannings)) ROB_CFG().plannings = p.plannings;
  Object.keys(p.robots || {}).forEach(id => {
    const actuel = ROB_CFG().robots[id] || { calme: { actif: false, debut: '22:00', fin: '07:00' }, pluie: { actif: false } };
    ROB_CFG().robots[id] = { calme: { ...actuel.calme, ...(p.robots[id].calme || {}) }, pluie: { ...actuel.pluie, ...(p.robots[id].pluie || {}) } };
  });
  return copieRobots();
}

/* ── Le distributeur de croquettes (ADR 0155, 05/10) ─────────────────────────
 *
 * La fiche devient une feuille à onglets que remplit le SERVEUR
 * (`loggia/distributeurs/etat`) : sans réponse ici, la démo ne montrerait que
 * « Planning indisponible pour l'instant ». Ce faux serveur rend la forme du
 * contrat (fixture partagée, `contrat.etat_exemple`), calculée sur les états
 * de la maison factice : couper une automatisation dans la fiche change la
 * source, passer l'appareil en mode programmé change son programme.
 *
 * VARIANTES, par l'URL (`?demo&distributeur=…`), lue par `installerDemo` :
 * - aucune : un Aqara sous Zigbee2MQTT en mode manuel, commandé par deux
 *   automatisations — l'installation de l'utilisateur. « Poids d'une portion »
 *   de Paramètres désigne son number en grammes : c'est le POIDS (D1), et sa
 *   taille de ration est une sœur en « portion » (1, de 1 à 10), comme
 *   Zigbee2MQTT la publie — le pas à pas de « Servir maintenant » se voit depuis
 *   le lien public, et la carte dit le vrai total (passe bis 2, 19/10) ;
 * - `loggia` : aucune automatisation de repas, le planning de Loggia (deux
 *   repas, modifiables en mémoire) ;
 * - `petlibro` : un Petlibro au programme lisible ET une automatisation
 *   active — l'avertissement « deux sources », l'onglet Entretien rempli ;
 * - `rien` : le réservoir seul, aucune commande — « Loggia ne sait pas
 *   commander ce distributeur » ;
 * - `horsligne` : l'Aqara tombé (un Zigbee2MQTT hors ligne fait tomber toutes
 *   ses entités) — le liseré, et plus de « Distribuer » ;
 * - `bas` (étape 2 du chantier IoT, 19/10) : la maison par défaut, le bac sous
 *   15 % (240 g sur 2 000) — la phrase de la carte et la réserve en ambre ;
 * - `probleme` : la maison par défaut, et l'Aqara qui signale une erreur — la
 *   carte le dit, la popup a sa rangée « État du distributeur » ; l'erreur a
 *   les deux formes (passe bis, 19/10) : avec `device_class`, et sans, comme
 *   Zigbee2MQTT la publie (« Erreur moteur ») ;
 * - `reservoir` (passe bis) : la maison par défaut, l'aide du bac muette — la
 *   carte dit « Réservoir indisponible », la vis répond, « Distribuer » reste ;
 * - `programme` (passe bis) : l'Aqara en mode programmé, sans automatisation
 *   qui le commande — un programme présent mais illisible : « Programme de
 *   l'appareil » sur la carte et dans la tuile ;
 * - `z2m` (passe bis, D1) : un Aqara tel que Zigbee2MQTT le publie — la taille
 *   de ration en « portion » (2), le poids d'une portion en g (6), le select
 *   aux options « » et START, l'erreur sans classe —, et « Poids d'une
 *   portion » de Paramètres désigne l'entité de POIDS : « Distribuer 12 g ».
 * Chaque variante est une maison cohérente, pas un état bricolé : la fiche y
 * montre ce qu'elle montrerait chez quelqu'un. L'horloge est `horlogeDist`, que
 * les tests règlent (`maisonDistributeurDemo(v, { quand })`). */
const VARIANTES_DIST = ['loggia', 'petlibro', 'rien', 'horsligne', 'bas', 'probleme', 'reservoir', 'programme', 'z2m'];
let VARIANTE_DIST = 'aqara';
let horlogeDist = () => Date.now();
// `bas`, `probleme` et `reservoir` sont la maison par défaut, à un détail près : mêmes repas, mêmes automatisations.
const familleDist = () => (VARIANTE_DIST === 'bas' || VARIANTE_DIST === 'probleme' || VARIANTE_DIST === 'reservoir' ? 'aqara' : VARIANTE_DIST);
// L'Aqara de la cuisine (`dist_cuisine`), sous toutes ses variantes ; `z2m` est un autre appareil, le Petlibro aussi.
const estAqara = () => familleDist() === 'aqara' || VARIANTE_DIST === 'loggia' || VARIANTE_DIST === 'horsligne' || VARIANTE_DIST === 'programme';

/* Les appareils et leurs entités : [plateforme, { entity_id: [clé, catégorie] }],
 * le patron des ROBOTS d'`indexDemo`. Les références de modèle se lisent
 * pareil partout : ce ne sont pas des mots.
 *
 * Le compteur du jour porte le suffixe que Zigbee2MQTT publie pour un Aqara
 * (`weight_per_day`) : sous l'ancien nom (`sensor.croquettes_du_jour`), la
 * table partagée (`MOTIF_COMPTEUR_Z2M`, fixture T0) ne le reconnaissait pas,
 * et la fiche par défaut n'aurait eu ni « Aujourd'hui : … g » ni hausses dans
 * son Historique (contradicteur, 05/10). */
const DISTRIBUTEURS_DEMO = {
  dist_cuisine: ['mqtt', {
    'select.distributeur_feed': [null, null], 'number.distributeur_portion': [null, 'config'], 'number.distributeur_serving_size': [null, 'config'],
    'sensor.distributeur_weight_per_day': [null, null], 'select.distributeur_mode': [null, 'config'],
    'sensor.distributeur_feeding_source': [null, 'diagnostic'], 'binary_sensor.distributeur_error': [null, 'diagnostic'],
    'binary_sensor.distributeur_motor_error': [null, 'diagnostic'], 'switch.distributeur_child_lock': [null, 'config'],
  }],
  /* La mangeoire (`z2m`, passe bis de l'étape 2) : un Aqara tel que Zigbee2MQTT le publie — la taille de ration ET le poids d'une
   * portion, le compteur en portions à côté de celui en grammes, l'erreur sans classe. Noms inventés. */
  dist_mangeoire: ['mqtt', {
    'select.mangeoire_feed': [null, null], 'number.mangeoire_serving_size': [null, 'config'], 'number.mangeoire_portion_weight': [null, 'config'],
    'sensor.mangeoire_weight_per_day': [null, null], 'sensor.mangeoire_portions_per_day': [null, null], 'select.mangeoire_mode': [null, 'config'],
    'sensor.mangeoire_feeding_source': [null, 'diagnostic'], 'binary_sensor.mangeoire_error': [null, 'diagnostic'],
    'switch.mangeoire_child_lock': [null, 'config'],
  }],
  dist_petlibro: ['petlibro', {
    'button.granary_manual_feed': ['manual_feed', null], 'button.granary_enable_feeding_plan': ['enable_feeding_plan', null],
    'button.granary_desiccant_reset': ['desiccant_reset', 'config'], 'number.granary_manual_feed_quantity': ['manual_feed_quantity', null],
    'number.granary_desiccant_frequency': ['desiccant_frequency', 'config'], 'binary_sensor.granary_feeding_schedule': ['feeding_schedule', null],
    'binary_sensor.granary_food_low': ['food_low', null], 'binary_sensor.granary_food_dispenser_state': ['food_dispenser_state', null],
    'binary_sensor.granary_online': ['online', 'diagnostic'], 'sensor.granary_remaining_desiccant': ['remaining_desiccant', null],
    'sensor.granary_last_feed_time': ['last_feed_time', null], 'sensor.granary_next_feed_time': ['next_feed_time', null],
    'sensor.granary_today_feeding_quantity_weight': ['today_feeding_quantity_weight', null],
  }],
};
/* La voiture, la litière et la fontaine (chantier du 20/11, A11 et A12 ; ADR 0386) : un appareil chacun, aux
 * plateformes et aux clés de traduction lues dans le code des intégrations — Tesla Fleet pour la voiture, PetKit pour la litière et
 * la fontaine. Loggia les reconnaît comme chez quelqu'un qui les a : par leur famille et leurs clés, jamais par leur nom. */
const COMPOSES_DEMO = {
  voiture: ['tesla_fleet', {
    'sensor.voiture_batterie': ['charge_state_battery_level', null], 'sensor.voiture_autonomie': ['charge_state_battery_range', null],
    'sensor.voiture_compteur': ['vehicle_state_odometer', 'diagnostic'], 'sensor.voiture_etat_de_charge': ['charge_state_charging_state', null],
    'binary_sensor.voiture_cable': ['charge_state_conn_charge_cable', null], 'lock.voiture': ['vehicle_state_locked', null],
    'lock.voiture_trappe': ['charge_state_charge_port_latch', null],
    'binary_sensor.voiture_portiere_conducteur': ['vehicle_state_df', null], 'binary_sensor.voiture_portiere_passager': ['vehicle_state_pf', null],
    'binary_sensor.voiture_alerte_pneu_avant_gauche': ['vehicle_state_tpms_soft_warning_fl', 'diagnostic'],
    'sensor.voiture_pression_avant_gauche': ['vehicle_state_tpms_pressure_fl', 'diagnostic'], 'sensor.voiture_pression_avant_droite': ['vehicle_state_tpms_pressure_fr', 'diagnostic'],
    'sensor.voiture_pression_arriere_gauche': ['vehicle_state_tpms_pressure_rl', 'diagnostic'], 'sensor.voiture_pression_arriere_droite': ['vehicle_state_tpms_pressure_rr', 'diagnostic'],
    'device_tracker.voiture': ['location', null],
    // ADR 0392 : la charge en détail, le climat, la trappe, les températures.
    'sensor.voiture_puissance_de_charge': ['charge_state_charger_power', null], 'sensor.voiture_fin_de_charge': ['charge_state_minutes_to_full_charge', null],
    'sensor.voiture_energie_ajoutee': ['charge_state_charge_energy_added', null], 'number.voiture_limite_de_charge': ['charge_state_charge_limit_soc', null],
    'number.voiture_courant_de_charge': ['charge_state_charge_current_request', null], 'switch.voiture_charge': ['charge_state_user_charge_enable_request', null],
    'cover.voiture_trappe': ['charge_state_charge_port_door_open', null], 'climate.voiture_climatisation': ['driver_temp', null],
    'switch.voiture_degivrage': ['climate_state_defrost_mode', null], 'switch.voiture_volant_chauffant': ['climate_state_steering_wheel_heater', null],
    'sensor.voiture_temperature_interieure': ['climate_state_inside_temp', null], 'sensor.voiture_temperature_exterieure': ['climate_state_outside_temp', null],
  }],
  litiere: ['petkit', {
    'binary_sensor.litiere_bac_plein': ['waste_bin', null], 'binary_sensor.litiere_manque_de_litiere': ['sand_lack', null],
    'sensor.litiere_niveau_de_litiere': ['litter_level', null], 'sensor.litiere_etat': ['litter_state', null], 'sensor.litiere_passages': ['times_used', null],
  }],
  fontaine: ['petkit', {
    'binary_sensor.fontaine_manque_d_eau': ['lack_warning', null], 'sensor.fontaine_filtre': ['filter_percent', null],
    'sensor.fontaine_jours_de_filtre': ['filter_left_days', null], 'switch.fontaine_pompe': ['power', null], 'button.fontaine_filtre_remplace': ['reset_filter', 'config'],
  }],
  // L'électroménager connecté (lot G, M1) : deux appareils aux clés de leur intégration — Home Connect, Miele.
  lave_linge: ['home_connect', {
    'sensor.lave_linge_etat': ['operation_state', null], 'binary_sensor.lave_linge_porte': ['door', null], 'sensor.lave_linge_fin': ['program_finish_time', null],
    'sensor.lave_linge_programme': ['active_program', null], 'sensor.lave_linge_avancement': ['program_progress', null], 'sensor.lave_linge_puissance': [null, null],
  }],
  seche_linge: ['miele', {
    'sensor.seche_linge_etat': ['status', null], 'binary_sensor.seche_linge_porte': ['door', null], 'binary_sensor.seche_linge_reservoir_plein': ['water_tank_full', null],
  }],
  // La cuve de fioul (lot C, M4) : une jauge ESPHome, sans clé de traduction — sa classe `volume_storage` la fait reconnaître.
  cuve_fioul: ['esphome', { 'sensor.cuve_fioul_volume': [null, null], 'sensor.cuve_fioul_niveau': [null, null] }],
  // La cuve d'eau de pluie (lot C2, ADR 0414) : un capteur de distance seul — ni volume, ni pourcentage : un administrateur la désigne.
  cuve_pluie: ['esphome', { 'sensor.cuve_pluie_hauteur': [null, null] }],
  // L'imprimante (lot C, M13), aux clés de l'intégration Brother.
  imprimante: ['brother', {
    'sensor.imprimante_etat': ['status', null], 'sensor.imprimante_toner_noir': ['black_toner_remaining', null],
    'sensor.imprimante_toner_cyan': ['cyan_toner_remaining', null], 'sensor.imprimante_toner_magenta': ['magenta_toner_remaining', null],
    'sensor.imprimante_toner_jaune': ['yellow_toner_remaining', null], 'sensor.imprimante_tambour': ['drum_remaining_life', 'diagnostic'],
  }],
};
/* La tablette murale (lot C, C20) : une application compagnon, que la ligne « Tablettes » du rail d'administration reconnaît. */
const TABLETTE_DEMO = {
  tablette_murale: ['mobile_app', { 'sensor.tablette_murale_batterie': [null, null], 'sensor.tablette_murale_etat_de_la_batterie': [null, null] }],
  // Le téléphone d'une personne (lot J, K3) : son traceur et sa pile, sur le même appareil — la fiche de la personne les relie.
  telephone_alex: ['mobile_app', { 'device_tracker.telephone_d_alex': [null, null], 'sensor.telephone_d_alex_batterie': [null, null] }],
};
/* Les boutons de test et de silence d'un détecteur (lot C, M3) : le drapeau que le composant pose à leur clé stable. */
const DETECTEURS_DEMO = { 'button.detecteur_fumee_test': 'test', 'button.detecteur_fumee_silence': 'silence' };
/* Le portillon de la démo (A4, ADR 0386) : combien de fois on l'a verrouillé — il accroche une fois sur deux. */
const PORTILLON_DEMO = { verrouillages: 0 };
const APPAREIL_DIST = {
  dist_cuisine: { fabricant: 'Aqara', modele: 'ZNCWWSQ01LM' },
  dist_mangeoire: { fabricant: 'Aqara', modele: 'ZNCWWSQ01LM' },
  dist_petlibro: { fabricant: 'PETLIBRO', modele: 'PLAF103' },
};
const appareilDist = () => (VARIANTE_DIST === 'rien' ? null : VARIANTE_DIST === 'petlibro' ? 'dist_petlibro' : VARIANTE_DIST === 'z2m' ? 'dist_mangeoire' : 'dist_cuisine');

/* Les automatisations de la maison qui touchent au distributeur, telles que
 * `automatisations.py` les résumerait. `commande` dit si une ACTION commande
 * l'appareil : l'alerte du bac ne fait que LIRE le réservoir, elle reste dans
 * la maison et n'entre jamais dans la réponse. Ni `raw_config` ni lien vers
 * Home Assistant : la démo n'en a pas (`modifiable` faux, pas d'`id_config`). */
const AUTOS_DIST = {
  'automation.croquettes_matin_et_soir': { commande: true, heures: ['07:30', '19:00'], jours: null },
  'automation.croquettes_du_midi': { commande: true, heures: ['12:30'], jours: [0, 1, 2, 3, 4] },
  'automation.alerte_bac_presque_vide': { commande: false, heures: [], jours: null },
};

/* Ce qui est parti, variante par variante : [heure, portions, source]. La
 * source est celle que l'appareil publie (`feeding_source` d'un Aqara :
 * schedule, manual, remote) ; une automatisation qui commande passe par le
 * réseau, donc « remote ». Le Petlibro distribue DEUX fois par repas — son
 * programme et l'automatisation : c'est ce que l'avertissement dit. */
const PASSAGES_DIST = {
  aqara: [['07:30', 1, 'remote'], ['19:00', 1, 'remote']],
  horsligne: [['07:30', 1, 'remote'], ['19:00', 1, 'remote']],
  loggia: [['08:00', 1, 'remote'], ['18:30', 1, 'remote']],
  petlibro: [['07:00', 2, 'schedule'], ['07:30', 1, 'remote'], ['19:00', 1, 'remote'], ['19:30', 2, 'schedule']],
  // Le programme de l'appareil, illisible pour Loggia : un seul repas, le soir — à 18:20, rien n'est encore parti aujourd'hui.
  programme: [['19:00', 1, 'schedule']],
  // La mangeoire sert 2 portions par appui (sa taille de ration), de 6 g chacune.
  z2m: [['07:30', 2, 'remote'], ['19:00', 2, 'remote']],
  rien: [],
};
// Les grammes d'une portion : la portion de l'Aqara (45 g), un pas de Petlibro, le poids d'une portion de la mangeoire (6 g).
const G_PORTION_DIST = { aqara: 45, horsligne: 45, loggia: 45, programme: 45, petlibro: 12, z2m: 6, rien: 0 };
const JOUR_MS = 86400000;
// Le Zigbee2MQTT de la variante `horsligne` est tombé il y a trois heures — à l'ouverture de la maison, puis il n'en bouge plus.
let TOMBE_DIST_ = null;
const tombeDist = () => (TOMBE_DIST_ == null ? (TOMBE_DIST_ = horlogeDist() - 3 * 3600000) : TOMBE_DIST_);
// Ce que la démo a distribué depuis son ouverture (« Distribuer », planning).
const DIST_LIVE = [];

/** `HH:MM` il y a `n` jours (0 = aujourd'hui), en millisecondes, heure locale. */
const aHeureDist = (hhmm, n = 0) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  const d = new Date(horlogeDist()); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0);
  return d.getTime();
};
const minuitDist = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const isoDist = (t) => new Date(t).toISOString();

/** Les repas partis entre `t0` et `t1`, du plus ancien au plus récent : `{ t, portions, g, source }`. */
function passagesDistributeur(t0, t1) {
  const v = VARIANTE_DIST, g = G_PORTION_DIST[familleDist()] || 0, out = [];
  const fin = v === 'horsligne' ? Math.min(t1, tombeDist()) : t1;
  const pousser = (t, portions, source) => { if (t >= t0 && t <= fin) out.push({ t, portions, g: portions * g, source }); };
  for (let n = Math.ceil((horlogeDist() - t0) / JOUR_MS) + 1; n >= 0; n--) {
    (PASSAGES_DIST[familleDist()] || []).forEach(([h, portions, source]) => {
      // Le repas de 18:30 d'avant-hier tombait pendant un redémarrage : RIEN,
      // noté « manqué » au journal (décision 4 de l'ADR 0155).
      if (v === 'loggia' && n === 2 && h === '18:30') return;
      pousser(aHeureDist(h, n), portions, source);
    });
    // Une ration donnée au bouton de l'appareil : « Manuel » dans l'historique.
    if ((familleDist() === 'aqara' || v === 'horsligne' || v === 'z2m') && n === 2) pousser(aHeureDist('16:10', 2), 1, 'manual');
  }
  DIST_LIVE.forEach(e => { if (e.t >= t0 && e.t <= t1) out.push(e); });
  return out.sort((a, b) => a.t - b.t);
}

/** Le dernier déclenchement d'une automatisation à heures fixes, en ISO. */
const dernierDeclenchement = (heures) => {
  const t = Math.max(...heures.map(h => (aHeureDist(h, 0) <= horlogeDist() ? aHeureDist(h, 0) : aHeureDist(h, 1))));
  return isoDist(t);
};

/* Les états du distributeur, selon la variante. Bâtis à l'installation : la
 * langue est connue (`s()` traduit), le compteur du jour est la somme des
 * repas déjà partis aujourd'hui, et la source du dernier repas la sienne. */
function etatsDistributeur() {
  const v = VARIANTE_DIST, out = {};
  const maintenant = horlogeDist();
  const jour = passagesDistributeur(minuitDist(maintenant), maintenant);
  const gJour = jour.reduce((a, e) => a + e.g, 0);
  const tous = passagesDistributeur(maintenant - 3 * JOUR_MS, maintenant);
  const dernier = tous.length ? tous[tous.length - 1] : null;
  if (estAqara()) {
    // Un Zigbee2MQTT hors ligne fait tomber TOUTES les entités de l'appareil ;
    // Home Assistant garde leurs attributs de capacité (les options du select).
    const e = (etat) => (v === 'horsligne' ? 'unavailable' : etat);
    Object.assign(out, {
      'select.distributeur_feed': s(e('STOP'), { friendly_name: 'Distribuer', options: ['STOP', 'START'] }),
      'number.distributeur_portion': s(e(45), { friendly_name: 'Portion du distributeur', min: 5, max: 100, step: 5, unit_of_measurement: 'g' }),
      // La taille de ration, comme Zigbee2MQTT la publie (passe bis 2) : 1 portion par appui — le pas à pas de « Servir maintenant ».
      'number.distributeur_serving_size': s(e(1), { friendly_name: 'Taille de ration', min: 1, max: 10, step: 1, unit_of_measurement: 'portion' }),
      'sensor.distributeur_weight_per_day': s(e(gJour), { friendly_name: 'Croquettes distribuées aujourd’hui', unit_of_measurement: 'g', state_class: 'total_increasing' }),
      // Mode manuel : les créneaux de l'appareil ne partent pas, ce sont ses automatisations qui distribuent ; `programme` : le mode
      // programmé, dont Loggia ne lit pas la liste — présent, illisible.
      'select.distributeur_mode': s(e(v === 'programme' ? 'schedule' : 'manual'), { friendly_name: 'Mode de distribution', options: ['schedule', 'manual'] }),
      'sensor.distributeur_feeding_source': s(e(dernier ? dernier.source : 'remote'), { friendly_name: 'Source du dernier repas' }),
      // `probleme` : l'Aqara signale une erreur — « Problème signalé » sur la carte, la rangée « État du distributeur » dans la popup —,
      // sous ses deux formes : avec `device_class`, et sans, comme Zigbee2MQTT la publie (passe bis, point B).
      'binary_sensor.distributeur_error': s(e(v === 'probleme' ? 'on' : 'off'), { friendly_name: 'Erreur du distributeur', device_class: 'problem' }),
      'binary_sensor.distributeur_motor_error': s(e(v === 'probleme' ? 'on' : 'off'), { friendly_name: 'Erreur moteur' }),
      'switch.distributeur_child_lock': s(e('off'), { friendly_name: 'Verrouillage enfant' }),
    });
  }
  // `z2m` : la mangeoire telle que Zigbee2MQTT la publie (passe bis, D1) — 2 portions de 6 g par appui, 24 g et 4 portions par jour.
  if (v === 'z2m') {
    Object.assign(out, {
      'select.mangeoire_feed': s('unknown', { friendly_name: 'Distribuer', options: ['', 'START'] }),
      'number.mangeoire_serving_size': s(2, { friendly_name: 'Taille de ration', min: 1, max: 10, step: 1, unit_of_measurement: 'portion' }),
      'number.mangeoire_portion_weight': s(6, { friendly_name: 'Poids d’une portion', min: 1, max: 20, step: 1, unit_of_measurement: 'g' }),
      'sensor.mangeoire_weight_per_day': s(gJour, { friendly_name: 'Croquettes distribuées aujourd’hui', unit_of_measurement: 'g', state_class: 'total_increasing' }),
      'sensor.mangeoire_portions_per_day': s(jour.reduce((a, x) => a + x.portions, 0), { friendly_name: 'Portions distribuées aujourd’hui', state_class: 'total_increasing' }),
      'select.mangeoire_mode': s('manual', { friendly_name: 'Mode de distribution', options: ['schedule', 'manual'] }),
      'sensor.mangeoire_feeding_source': s(dernier ? dernier.source : 'remote', { friendly_name: 'Source du dernier repas' }),
      'binary_sensor.mangeoire_error': s('off', { friendly_name: 'Erreur du distributeur' }),
      'switch.mangeoire_child_lock': s('off', { friendly_name: 'Verrouillage enfant' }),
    });
  }
  // `bas` : le bac sous 15 % — 240 g sur 2 000, le même helper que la maison par défaut.
  if (v === 'bas') out['input_number.croquettes_reservoir'] = s(240, { friendly_name: 'Réservoir de croquettes', min: 0, max: 2000, step: 10, unit_of_measurement: 'g' });
  // `reservoir` : l'aide du bac seule muette — la vis répond, « Distribuer » reste (passe bis, point G).
  if (v === 'reservoir') out['input_number.croquettes_reservoir'] = s('unavailable', { friendly_name: 'Réservoir de croquettes', min: 0, max: 2000, step: 10, unit_of_measurement: 'g' });
  if (v === 'petlibro') {
    const prochain = ['07:00', '19:30'].map(h => aHeureDist(h, 0)).find(t => t > maintenant) || aHeureDist('07:00', -1);
    // L'état du jour de chaque créneau : servi s'il est passé, en attente sinon.
    const etatJour = (h) => (aHeureDist(h, 0) <= maintenant ? 'dispensed' : 'pending');
    Object.assign(out, {
      'button.granary_manual_feed': s('unknown', { friendly_name: 'Distribution manuelle' }),
      'button.granary_enable_feeding_plan': s('unknown', { friendly_name: 'Activer le programme' }),
      'button.granary_desiccant_reset': s('unknown', { friendly_name: 'Réinitialiser le déshydratant' }),
      'number.granary_manual_feed_quantity': s(1, { friendly_name: 'Quantité de la distribution manuelle', min: 1, max: 24, step: 1 }),
      'number.granary_desiccant_frequency': s(30, { friendly_name: 'Fréquence du déshydratant', min: 1, max: 60, step: 1, unit_of_measurement: 'd' }),
      'binary_sensor.granary_feeding_schedule': s('on', { friendly_name: 'Programme des repas', schedule: [
        { id: 101, time: '07:00', amount_raw: 2, enabled: true, recurring: true, repeat_days: [1, 2, 3, 4, 5, 6, 7], state: etatJour('07:00') },
        { id: 102, time: '12:00', amount_raw: 1, enabled: false, recurring: true, repeat_days: [1, 2, 3, 4, 5], state: 'pending' },
        { id: 103, time: '19:30', amount_raw: 2, enabled: true, recurring: true, repeat_days: [1, 2, 3, 4, 5, 6, 7], state: etatJour('19:30') },
      ] }),
      // Le bac presque vide : une anomalie à montrer, sur l'Accueil et dans Entretien.
      'binary_sensor.granary_food_low': s('on', { friendly_name: 'Croquettes presque épuisées', device_class: 'problem' }),
      'binary_sensor.granary_food_dispenser_state': s('off', { friendly_name: 'État de la distribution', device_class: 'problem' }),
      'binary_sensor.granary_online': s('on', { friendly_name: 'En ligne', device_class: 'connectivity' }),
      'sensor.granary_remaining_desiccant': s(12, { friendly_name: 'Déshydratant', device_class: 'duration', unit_of_measurement: 'd' }),
      'sensor.granary_last_feed_time': s(dernier ? isoDist(dernier.t) : 'unknown', { friendly_name: 'Dernier repas', device_class: 'timestamp' }),
      'sensor.granary_next_feed_time': s(isoDist(prochain), { friendly_name: 'Prochain repas', device_class: 'timestamp' }),
      'sensor.granary_today_feeding_quantity_weight': s(gJour, { friendly_name: 'Quantité distribuée aujourd’hui', unit_of_measurement: 'g', state_class: 'total_increasing' }),
    });
  }
  /* Les automatisations, avec leur `id` de configuration et leur dernier
   * déclenchement, comme Home Assistant les publie. Le planning de Loggia
   * (variante `loggia`) n'existe que faute d'automatisation de repas ; sans
   * commande (variante `rien`), une automatisation n'aurait rien à commander. */
  if (v !== 'loggia' && v !== 'rien' && v !== 'programme') {
    out['automation.croquettes_matin_et_soir'] = s('on', { friendly_name: 'Croquettes matin et soir', id: '1728000000001', last_triggered: dernierDeclenchement(['07:30', '19:00']) });
  }
  if (familleDist() === 'aqara' || v === 'horsligne' || v === 'z2m') {
    out['automation.croquettes_du_midi'] = s('off', { friendly_name: 'Croquettes du midi', id: '1728000000002', last_triggered: null });
  }
  out['automation.alerte_bac_presque_vide'] = s('on', { friendly_name: 'Alerte bac presque vide', id: '1728000000003', last_triggered: isoDist(maintenant - (2 * 1440 + 300) * 60000) });
  /* Les dates, comme Home Assistant les tient (contradicteur, 05/10). `s()`
   * date tout de l'ouverture de la page : la fiche, qui lit le dernier repas
   * sur la dernière hausse du compteur (`dernierRepas`), aurait annoncé un
   * repas « à l'instant » à chaque ouverture. Le compteur change au dernier
   * repas du jour (à minuit s'il n'y en a pas eu), la source quand elle
   * CHANGE, et un appareil tombé l'est depuis sa chute. */
  const dater = (id, t) => { if (out[id] && t != null) out[id] = { ...out[id], last_changed: isoDist(t), last_updated: isoDist(t) }; };
  const finJour = jour.length ? jour[jour.length - 1].t : minuitDist(maintenant);
  let depuis = null;
  for (let i = tous.length - 1; i >= 0 && tous[i].source === (dernier && dernier.source); i--) depuis = tous[i].t;
  if (v === 'horsligne') Object.keys(DISTRIBUTEURS_DEMO.dist_cuisine[1]).forEach(id => dater(id, tombeDist()));
  else {
    // L'erreur de `probleme` est levée depuis vingt-cinq minutes.
    if (v === 'probleme') ['binary_sensor.distributeur_error', 'binary_sensor.distributeur_motor_error'].forEach(id => dater(id, maintenant - 25 * 60000));
    ['sensor.distributeur_weight_per_day', 'sensor.granary_today_feeding_quantity_weight', 'sensor.mangeoire_weight_per_day', 'sensor.mangeoire_portions_per_day'].forEach(id => dater(id, finJour));
    dater('sensor.distributeur_feeding_source', depuis);
    dater('sensor.mangeoire_feeding_source', depuis);
    dater('sensor.granary_last_feed_time', dernier ? dernier.t : null);
  }
  return out;
}

/* `loggia_feeder`, la configuration de la maison. L'ANCIENNE liste de repas
 * garde un repas relié à une automatisation et un repas qui ne l'est pas :
 * l'encart de migration de Paramètres a de quoi compter (ADR 0155). Le libellé
 * fait partie d'un repas (`{ id, time, label, g, auto }`). */
function feederDemo() {
  const v = VARIANTE_DIST;
  const matin = { id: 'matin', time: '07:30', label: etiquette('Repas du matin'), g: 45, auto: 'input_boolean.repas_matin' };
  const soir = { id: 'soir', time: '19:00', label: etiquette('Repas du soir'), g: 45, auto: 'automation.croquettes_matin_et_soir' };
  const haids = { reservoir: 'input_number.croquettes_reservoir', portionWeight: 'number.distributeur_portion', distribuees: 'sensor.distributeur_weight_per_day' };
  // Rien à commander : le réservoir seul.
  if (v === 'rien') return { haids: { reservoir: 'input_number.croquettes_reservoir' }, meals: [] };
  // Un Petlibro n'a pas de réservoir en grammes : on le désigne par son appareil.
  if (v === 'petlibro') return { appareil: 'dist_petlibro', haid: 'button.granary_manual_feed', haids: {}, meals: [] };
  // La mangeoire (`z2m`) : « Poids d'une portion » désigne l'entité de POIDS, comme son libellé y invite (passe bis, D1).
  if (v === 'z2m') return { haids: { reservoir: 'input_number.croquettes_reservoir', portionWeight: 'number.mangeoire_portion_weight', distribuees: 'sensor.mangeoire_weight_per_day' }, haid: 'select.mangeoire_feed', meals: [] };
  // Le programme de l'appareil seul (`programme`) : ni automatisation, ni ancienne liste.
  if (v === 'programme') return { haids, haid: 'select.distributeur_feed', meals: [] };
  // Sans automatisation de repas, il ne reste de l'ancienne liste que ce qui ne distribuait rien.
  if (v === 'loggia') return { haids, haid: 'select.distributeur_feed', meals: [matin] };
  return { haids, haid: 'select.distributeur_feed', meals: [matin, soir] };
}

/* Le planning de Loggia, en mémoire : `{ appareil, repas: [{ id, heure,
 * jours, portions, actif }] }`, lundi = 0 — le format de `robots.py`.
 * Paresseux : il dépend de la variante, connue à `installerDemo`. */
let DIS_CFG_ = null;
const DIS_CFG = () => (DIS_CFG_ || (DIS_CFG_ = VARIANTE_DIST === 'loggia'
  ? { appareil: 'dist_cuisine', repas: [
    { id: 'r1', heure: '08:00', jours: [0, 1, 2, 3, 4, 5, 6], portions: 1, actif: true },
    { id: 'r2', heure: '18:30', jours: [0, 1, 2, 3, 4, 5, 6], portions: 1, actif: true },
  ] }
  : { appareil: null, repas: [] }));
const DIS_MAX_REPAS = 12;
const copieDistributeurs = () => JSON.parse(JSON.stringify(DIS_CFG()));

/** Le programme de l'appareil, lu comme `distributeur_appareil.py` le lirait. */
function programmeDemo(states) {
  const rien = { source: null, connu: false, presente: false, active: false, lisible: false, mode: null, note: null, repas: [] };
  if (VARIANTE_DIST === 'petlibro') {
    const st = states['binary_sensor.granary_feeding_schedule'];
    const liste = (st && Array.isArray(st.attributes.schedule)) ? st.attributes.schedule : [];
    const repas = liste.map(r => ({ heure: r.time, jours: (r.repeat_days || []).map(j => j - 1), portions: r.amount_raw, actif: !!r.enabled, etat_jour: r.state || null }))
      .sort((a, b) => (a.heure < b.heure ? -1 : a.heure > b.heure ? 1 : a.jours[0] - b.jours[0]));
    return { source: 'petlibro', connu: true, presente: repas.length > 0, active: !!st && st.state === 'on' && repas.some(r => r.actif),
      lisible: true, mode: null, note: null, repas };
  }
  if (!estAqara() && VARIANTE_DIST !== 'z2m') return rien;
  // Aqara sous Zigbee2MQTT : le MODE dit tout, la liste de créneaux n'est pas publiée ici.
  const mode = ((states[VARIANTE_DIST === 'z2m' ? 'select.mangeoire_mode' : 'select.distributeur_mode'] || {}).state || '').toLowerCase();
  if (mode === 'manual') return { ...rien, source: 'aqara', connu: true, mode: 'manuel', note: 'mode_manuel' };
  if (mode === 'schedule') return { ...rien, source: 'aqara', connu: true, presente: true, mode: 'programme', note: 'tenu_par_appareil' };
  // Mode illisible (hors ligne) : on ne sait pas, on ne dit ni « manuel » ni « tenu par l'appareil ».
  return { ...rien, source: 'aqara' };
}

/** Un élément d'automatisation, la forme du contrat (jamais de `raw_config`). */
function resumeAutoDemo(states, id, indice) {
  const st = states[id], a = AUTOS_DIST[id] || { heures: [], jours: null };
  const at = st.attributes || {};
  return {
    entity_id: id, nom: at.friendly_name || id, etat: st.state, dernier: at.last_triggered || null,
    declencheurs: a.heures.length ? a.heures.map(heure => ({ type: 'heure', heure })) : [{ type: 'autre' }],
    heures: a.heures.slice(), jours: a.jours ? a.jours.slice() : null, conditionnel: false, portions: null,
    pilotable: true, modifiable: false, indice,
  };
}

/* Le journal du module, tel que `regles.noter` / `regles.agir` l'écrivent :
 * le motif par ses PARTIES (« repas {heure} »), les détails par leurs clés. */
function journalDistributeurDemo() {
  const v = VARIANTE_DIST;
  const ligne = (n, heure, quoi, detail, decale = 0) => ligneJournal({
    module: 'distributeurs', regle: 'repas', quoi, cibles: quoi === 'distribuer' ? [v === 'z2m' ? 'select.mangeoire_feed' : 'select.distributeur_feed'] : [], n: quoi === 'distribuer' ? 1 : 0,
    motif: [['repas {heure}', { heure }]], detail, simule: false, ts: (aHeureDist(heure, n) + decale) / 1000 });
  let lignes = [];
  if (v === 'loggia') {
    for (let n = 0; n <= 3; n++) {
      ['08:00', '18:30'].forEach(h => {
        if (aHeureDist(h, n) > horlogeDist()) return;
        // Le redémarrage d'avant-hier : noté au démarrage du module, rien n'est parti.
        lignes.push(n === 2 && h === '18:30' ? ligne(n, h, 'retenu', 'manque au redemarrage', 12 * 60000) : ligne(n, h, 'distribuer', ''));
      });
    }
  } else if (familleDist() === 'aqara' || v === 'horsligne' || v === 'z2m') {
    // L'histoire de l'installation : le planning de Loggia distribuait, puis
    // les automatisations sont arrivées — et le serveur a retenu son repas.
    lignes = [ligne(5, '07:30', 'distribuer', ''), ligne(5, '19:00', 'distribuer', ''), ligne(4, '07:30', 'retenu', 'autre source')];
  }
  return lignes.sort((a, b) => b.ts - a.ts).slice(0, 20);
}

/**
 * La réponse de `loggia/distributeurs/etat`, la forme du contrat (ADR 0155).
 * `feeder` est la configuration du moment (le magasin mémoire) : « Oublier
 * l'ancienne liste » et « Associer une automatisation » s'y voient aussitôt.
 * `detail` ne change rien ici : seule la Tuya officielle s'y lit.
 * Interne : les tests la lisent par `maisonDistributeurDemo` (05/10).
 */
function distributeursDemo(states, feeder) {
  const f = feeder || {};
  const appareil = appareilDist();
  const programme = programmeDemo(states);
  const commande = appareil == null ? null
    : { domaine: VARIANTE_DIST === 'petlibro' ? 'button' : 'select', quantite: false, min: null, max: null, pas: null };
  // Reconnues par ce qu'elles FONT ; puis les indices, montrés même non reconnus.
  const automatisations = Object.keys(AUTOS_DIST).filter(id => AUTOS_DIST[id].commande && states[id]).map(id => resumeAutoDemo(states, id, null));
  const meals = Array.isArray(f.meals) ? f.meals.filter(m => m && typeof m === 'object') : [];
  const indices = [
    ...meals.map(m => [m.auto, 'ancienne_liste']),
    ...(Array.isArray(f.associees) ? f.associees : []).map(id => [id, 'associee']),
  ];
  indices.forEach(([id, indice]) => {
    if (typeof id !== 'string' || id.indexOf('automation.') !== 0 || !states[id]) return;
    if (!automatisations.some(a => a.entity_id === id)) automatisations.push(resumeAutoDemo(states, id, indice));
  });
  const repas = DIS_CFG().repas;
  const sources = {
    programme: { presente: programme.presente, active: programme.active },
    automatisations: { presente: automatisations.length > 0, active: automatisations.some(a => a.etat === 'on') },
    loggia: { presente: repas.length > 0, active: repas.some(r => r.actif) },
  };
  const relies = meals.filter(m => typeof m.auto === 'string' && m.auto.indexOf('automation.') === 0);
  return {
    source: sources.programme.active ? 'appareil' : sources.automatisations.active ? 'automatisations' : sources.loggia.active ? 'loggia' : null,
    sources,
    appareil: appareil ? { device_id: appareil, nom: etiquette('Distributeur de croquettes'), fabricant: APPAREIL_DIST[appareil].fabricant, modele: APPAREIL_DIST[appareil].modele } : null,
    programme,
    automatisations,
    planning: copieDistributeurs(),
    // « Ajouter un repas » : ni programme ni automatisation PRÉSENTS, et une commande.
    peutPlanifier: !programme.presente && !sources.automatisations.presente && commande != null,
    commande,
    ancienne_liste: { n: meals.length, relies: relies.length,
      non_relies: meals.filter(m => relies.indexOf(m) < 0).map(m => ({ heure: m.time || null, label: m.label || null })) },
    notes: [],
    journal: journalDistributeurDemo(),
  };
}

/* `loggia/distributeurs/config` : `repas` REMPLACE la liste. Ce qui est
 * illisible est REFUSÉ, comme côté serveur, avec le code que l'écran traduit. */
const refusDemo = (code, message) => Object.assign(new Error(message), { code });
function distributeursPatch(patch) {
  const p = patch || {};
  if (Array.isArray(p.repas)) {
    if (p.repas.length > DIS_MAX_REPAS) throw refusDemo('trop_de_repas', 'trop de repas : ' + DIS_MAX_REPAS);
    const repas = p.repas.map((r, i) => {
      const heure = String((r && r.heure) || '');
      const hm = heure.match(/^(\d{2}):(\d{2})$/);
      const portions = Number(r && r.portions != null ? r.portions : 1);
      /* Des jours illisibles sont REFUSÉS, pas filtrés en silence : c'est ce
       * que fait `robots.py`, dont le planning reprend le format (contradicteur,
       * 05/10) — sinon la démo acceptait ce que le serveur refuse. */
      const joursLisibles = Array.isArray(r && r.jours) && r.jours.every(j => Number.isInteger(j) && j >= 0 && j <= 6);
      if (!hm || Number(hm[1]) > 23 || Number(hm[2]) > 59 || !Number.isInteger(portions) || portions < 1 || portions > 20 || !joursLisibles) {
        throw refusDemo('invalid_format', 'repas illisible');
      }
      const jours = [...new Set(r.jours)].sort((a, b) => a - b);
      return { id: String(r.id || 'r' + Date.now().toString(36) + i), heure, jours, portions, actif: r.actif !== false };
    });
    DIS_CFG().repas = repas;
    DIS_CFG().appareil = appareilDist();
  }
  return copieDistributeurs();
}

/* La maison d'une variante, bâtie comme `installerDemo` la bâtit — sans
 * document ni magasin. Exporté pour `tests/distributeur_finition.test.mjs`,
 * qui rejoue la carte sur la variante `horsligne` (05/10). */
export function maisonDistributeurDemo(variante, { quand = null } = {}) {
  VARIANTE_DIST = VARIANTES_DIST.indexOf(variante) >= 0 ? variante : 'aqara';
  const t = quand == null ? Date.now() : Number(quand);
  horlogeDist = quand == null ? () => Date.now() : () => t;
  TOMBE_DIST_ = null;
  DIS_CFG_ = null;
  DIST_LIVE.length = 0;
  const states = etatsInitiaux();
  const toucher = (id, etat) => {
    const cur = states[id]; if (!cur) return;
    const iso = isoDist(horlogeDist());
    states[id] = { ...cur, state: etat != null ? String(etat) : cur.state, last_updated: iso, last_changed: iso };
  };
  return {
    states, feeder: feederDemo(), index: indexDemo(states),
    etat: (feeder) => distributeursDemo(states, feeder === undefined ? feederDemo() : feeder),
    historique: (chemin) => historiqueDemo(chemin, states),
    patch: distributeursPatch,
    // « Distribuer » : `plusTard(f, ms)` tient la minuterie de la page — un test la déroule quand il veut.
    distribuer: (portions, plusTard) => servirDistributeurDemo(states, portions, toucher, plusTard),
  };
}

/* Une ration partie de l'écran (« Distribuer », le planning) : l'appareil met un instant à la servir (étape 2 du chantier IoT,
 * § 10) — la fiche dit d'abord « Demande envoyée à 18:20 », puis le compteur du jour monte et elle dit « Servi à 18:20 · 45 g ».
 * L'historique la garde (`DIST_LIVE`), et l'appareil dit d'où elle vient. `plusTard(f, ms)` : la minuterie de la page. */
const DELAI_SERVI_DIST = 2500;
function servirDistributeurDemo(states, portions, toucher, plusTard = (f, ms) => setTimeout(f, ms)) {
  const petlibro = VARIANTE_DIST === 'petlibro', z2m = VARIANTE_DIST === 'z2m';
  // Un appui sert la taille de ration de l'appareil : la mangeoire 2 portions de 6 g (ce que ses deux compteurs comptent), l'Aqara de
  // la cuisine 1 portion de 45 g — réglée par le pas à pas, la ration servie suit (passe bis 2).
  const taille = z2m ? 'number.mangeoire_serving_size' : 'number.distributeur_serving_size';
  const parAppui = petlibro ? 1 : (Number((states[taille] || {}).state) || (z2m ? 2 : 1));
  const g1 = petlibro ? G_PORTION_DIST.petlibro : z2m ? (Number((states['number.mangeoire_portion_weight'] || {}).state) || G_PORTION_DIST.z2m)
    : (Number((states['number.distributeur_portion'] || {}).state) || G_PORTION_DIST.aqara);
  plusTard(() => {
    const e = { t: horlogeDist(), portions: portions * parAppui, g: portions * parAppui * g1, source: 'remote' };
    DIST_LIVE.push(e);
    const compteur = petlibro ? 'sensor.granary_today_feeding_quantity_weight' : z2m ? 'sensor.mangeoire_weight_per_day' : 'sensor.distributeur_weight_per_day';
    if (states[compteur]) toucher(compteur, (Number(states[compteur].state) || 0) + e.g);
    if (z2m && states['sensor.mangeoire_portions_per_day']) toucher('sensor.mangeoire_portions_per_day', (Number(states['sensor.mangeoire_portions_per_day'].state) || 0) + e.portions);
    if (petlibro) toucher('sensor.granary_last_feed_time', isoDist(e.t));
    else toucher(z2m ? 'sensor.mangeoire_feeding_source' : 'sensor.distributeur_feeding_source', 'remote');
  }, DELAI_SERVI_DIST);
}

/* L'historique du distributeur (onglet Historique), au format de l'API REST :
 * une liste par entité, l'`entity_id` sur le premier point. Le compteur du
 * jour monte d'une portion à chaque repas et retombe à zéro à minuit ; la
 * source du dernier repas ne s'écrit que quand elle CHANGE (Home Assistant
 * n'enregistre pas un état identique) ; un horodatage de dernier repas change
 * à chaque repas ; une automatisation porte son `last_triggered` quand on
 * demande les attributs. Dix jours au plus : la purge par défaut de HA. */
const SERIES_DIST = new Map([
  ['sensor.distributeur_weight_per_day', 'compteur'], ['sensor.granary_today_feeding_quantity_weight', 'compteur'],
  ['sensor.mangeoire_weight_per_day', 'compteur'], ['sensor.mangeoire_portions_per_day', 'portions'], ['sensor.mangeoire_feeding_source', 'source'],
  ['sensor.distributeur_feeding_source', 'source'], ['sensor.granary_last_feed_time', 'dernier'],
  ['automation.croquettes_matin_et_soir', 'auto'], ['automation.croquettes_du_midi', 'auto'],
  ['input_number.croquettes_reservoir', 'reservoir'],
]);
// Le bac a été rempli il y a six jours, à 10 h ; il était presque vide.
const REMPLI_DIST = () => aHeureDist('10:00', 6);
function historiqueDistributeurDemo(ids, chemin, states) {
  const d = chemin.match(/history\/period\/([^?]+)/);
  const f = chemin.match(/end_time=([^&]+)/);
  const t1 = Math.min(horlogeDist(), f ? Date.parse(decodeURIComponent(f[1])) || horlogeDist() : horlogeDist());
  const t0 = Math.max(d ? Date.parse(decodeURIComponent(d[1])) || 0 : 0, horlogeDist() - 10 * JOUR_MS);
  const attributs = chemin.indexOf('no_attributes') < 0;
  const avant = passagesDistributeur(minuitDist(t0) - 3 * JOUR_MS, t0 - 1);
  const dedans = passagesDistributeur(t0, t1);
  const tombe = VARIANTE_DIST === 'horsligne' && tombeDist() >= t0 && tombeDist() <= t1 ? tombeDist() : null;
  const listes = [];
  ids.forEach(id => {
    const genre = SERIES_DIST.get(id);
    if (!states[id]) return;
    // Une entité qui n'est pas du distributeur : la courbe générique, une par une.
    if (!genre) { const [l] = historiqueDemo('history/period/' + isoDist(t0) + '?filter_entity_id=' + encodeURIComponent(id), states); if (l && l.length) { l[0].entity_id = id; listes.push(l); } return; }
    const pts = [];
    const point = (state, t, extra) => pts.push({ state: String(state), last_changed: isoDist(t), ...(extra || {}) });
    if (genre === 'compteur' || genre === 'portions') {
      // Le compteur du jour en grammes, ou en portions (la mangeoire compte les deux).
      const qte = (e) => (genre === 'portions' ? e.portions : e.g);
      let v = avant.filter(e => e.t >= minuitDist(t0)).reduce((a, e) => a + qte(e), 0);
      point(v, t0);
      let jour = minuitDist(t0);
      dedans.forEach(e => {
        // La remise à zéro de minuit, avant le premier repas du jour.
        if (minuitDist(e.t) !== jour) { jour = minuitDist(e.t); if (v !== 0) { v = 0; point(0, jour); } }
        v += qte(e); point(v, e.t);
      });
      // Minuit d'aujourd'hui, avant le premier repas — sauf sur un appareil déjà tombé.
      if (!tombe && minuitDist(t1) !== jour && v !== 0 && minuitDist(t1) >= t0) point(0, minuitDist(t1));
    } else if (genre === 'source') {
      let src = avant.length ? avant[avant.length - 1].source : 'remote';
      point(src, t0);
      dedans.forEach(e => { if (e.source !== src) { src = e.source; point(src, e.t); } });
    } else if (genre === 'reservoir') {
      /* Le réservoir est un helper que les automatisations de la maison
       * font baisser à chaque repas : il finit sur sa valeur du moment, et
       * remonte d'un coup le jour où on l'a rempli. */
      const rempli = REMPLI_DIST(), dansFenetre = rempli >= t0 && rempli <= t1;
      const somme = (l) => l.reduce((a, e) => a + e.g, 0);
      const plein = (Number(states[id].state) || 0) + somme(dedans.filter(e => e.t >= rempli));
      let v = dansFenetre ? 150 + somme(dedans.filter(e => e.t < rempli)) : plein;
      const marches = dedans.map(e => [e.t, -e.g]);
      if (dansFenetre) marches.push([rempli, null]);
      marches.sort((a, b) => a[0] - b[0]);
      point(v, t0);
      marches.forEach(([t, d]) => { v = d == null ? plein : v + d; point(v, t); });
    } else if (genre === 'dernier') {
      point(avant.length ? isoDist(avant[avant.length - 1].t) : 'unknown', t0);
      dedans.forEach(e => point(isoDist(e.t), e.t));
    } else {
      // Une automatisation coupée ne s'est pas déclenchée dans la fenêtre.
      const a = AUTOS_DIST[id], st = states[id];
      const fois = [];
      if (st.state === 'on') for (let n = Math.ceil((horlogeDist() - t0) / JOUR_MS) + 2; n >= 0; n--) a.heures.forEach(h => { const t = aHeureDist(h, n); if (t <= t1) fois.push(t); });
      fois.sort((x, y) => x - y);
      const avantT0 = fois.filter(t => t0 > t).pop();
      const lt = (t) => (attributs ? { attributes: { last_triggered: t != null ? isoDist(t) : null } } : null);
      point(st.state, t0, lt(avantT0 != null ? avantT0 : null));
      if (attributs) fois.filter(t => t >= t0).forEach(t => point(st.state, t, lt(t)));
    }
    // L'appareil tombé ; ni une automatisation ni le helper du réservoir ne tombent avec lui.
    if (tombe && genre !== 'auto' && genre !== 'reservoir') point('unavailable', tombe);
    pts.sort((x, y) => Date.parse(x.last_changed) - Date.parse(y.last_changed));
    pts[0].entity_id = id;
    listes.push(pts);
  });
  return listes;
}

/* ── Le planning de chauffe (chantier Chauffage, plan 2, tâche 6) ─────────────
 *
 * Le faux moteur de `custom_components/loggia/chauffage.py` : ses quatre
 * commandes — `loggia/chauffage/etat`, `/main`, `/maison`, `/config` —, en
 * mémoire, avec la forme EXACTE de leurs réponses (`async_etat`, `_etat_un`,
 * `_journee`). Il décide avec le calcul de l'écran
 * (`src/chauffage.js`), le jumeau de `chauffage_calcul.py` : la démo décide
 * comme le serveur. Ce que le serveur sait des appareils
 * (`chauffage_familles.py`) et de la configuration (`chauffage_config.py`) est
 * porté ici, au plus court.
 *
 * La maison : deux modules fil pilote, la Chambre (la semaine type) et le
 * Bureau (une semaine à lui), et un poêle dans le salon dont le planning n'a
 * jamais été allumé. Les deux thermostats de la démo y figurent aussi, jamais
 * configurés : pour le serveur, un `climate` hors registre qui reçoit une
 * consigne est un chauffage. La clé d'un chauffage est son `entity_id` — la
 * démo n'a pas d'identifiant de registre, comme un `climate` en YAML.
 *
 * L'heure est celle du navigateur : la maison de la démo n'a pas d'autre
 * fuseau. Les instants s'écrivent en ISO, à cette heure-là, AVEC leur décalage.
 *
 * Il ne dort pas : sans minuteur, la démo RATTRAPE à chaque lecture de l'état
 * — le sondage de l'écran — ce que le serveur aurait fait à l'heure : un
 * changement du planning, la fin d'une reprise en main ou des vacances.
 * L'ordre décidé passe dans l'état de l'appareil (l'option du module, la
 * consigne du poêle), sauf en « Observer sans agir » : on voit la carte
 * bouger. Un changement d'état qui ne vient pas de lui est un geste fait
 * ailleurs — une reprise en main jusqu'au prochain changement, comme sur le
 * serveur. La fenêtre de la chambre est ouverte (`etatsInitiaux`) et la règle
 * des fenêtres la surveille : son radiateur est coupé, le fait passe par
 * l'interrupteur que la règle coche, ramené au `select` de son module.
 *
 * Il refuse comme le serveur ce qu'un geste ordinaire peut faire refuser —
 * semaine vide, heure en double, douze changements par jour, températures
 * dans le désordre, date de retour passée —, avec le même code et le même
 * message : la clé après les deux-points, que l'écran lit (`src/refus.js`).
 * Un compte ordinaire (`?compte=ordinaire`) n'écrit pas la configuration
 * (`unauthorized`, comme `require_admin`) et ne touche pas à l'Été
 * (`not_admin`) ; la reprise en main et la maison, si. */

/* Les ordres d'un module NodOn, tels que Zigbee2MQTT les publie. */
const OPTIONS_FIL_PILOTE = ['comfort', 'eco', 'frost_protection', 'off', 'comfort_-1', 'comfort_-2'];
/* Les deux modules : leur appareil, leurs trois entités, la puissance du
 * radiateur qu'ils commandent, et un décalage pour que les deux ne chauffent
 * pas aux mêmes minutes. */
const MODULES_CHA = [
  { appareil: 'radiateur_chambre', select: 'select.radiateur_chambre_fil_pilote', interrupteur: 'switch.radiateur_chambre',
    puissance: 'sensor.radiateur_chambre_puissance', watts: 1500, decalage: 3 },
  { appareil: 'radiateur_bureau', select: 'select.radiateur_bureau_fil_pilote', interrupteur: 'switch.radiateur_bureau',
    puissance: 'sensor.radiateur_bureau_puissance', watts: 1000, decalage: 7 },
];
const POELE_CHA = 'climate.poele';
// La climatisation réversible du bureau : un thermostat pour le serveur, rangée dans sa pièce par le registre.
const CLIM_CHA = 'climate.climatisation';
/* Les deux chefs qu'un vrai utilisateur peut avoir (26/10) : le programme du poêle, sur SON appareil, et un planning
 * de scheduler-component qui commande aussi le radiateur du bureau. Le moteur les lit comme le serveur
 * (`programmeAllumeCha`, `concurrentsCha`) ; la fiche les nomme. */
const PROGRAMME_POELE_CHA = 'switch.poele_timer';
// Ses autres entités (17/11) : la fiche d'un thermostat montre les commandes et les capteurs de son appareil.
const COMMANDES_POELE_CHA = ['select.poele_puissance', 'fan.poele_ventilateur', 'switch.poele_eco_stop', 'switch.poele_silence', 'sensor.poele_fumees', 'sensor.poele_entretien'];
/** Ce que l'index pose d'un programme d'appareil : sa clé de traduction, qui le reconnaît (jamais le nom affiché). */
const metaChauffageDemo = (id) => (id === PROGRAMME_POELE_CHA ? { key: 'timer' } : {});

/** L'appareil d'une entité du chauffage, pour l'index ; null pour les autres. */
function appareilChauffageDemo(id) {
  if (id === POELE_CHA || id === PROGRAMME_POELE_CHA || COMMANDES_POELE_CHA.includes(id)) return 'poele';
  const m = MODULES_CHA.find(x => x.select === id || x.interrupteur === id || x.puissance === id);
  return m ? m.appareil : null;
}
/** La famille que le composant reconnaît et pose dans l'index (`chauffage_familles.famille`). */
const familleChauffageDemo = (id) => (id === POELE_CHA || id === CLIM_CHA ? 'thermostat' : MODULES_CHA.some(x => x.select === id) ? 'fil_pilote' : null);
const estModuleChauffageDemo = (id) => MODULES_CHA.some(x => x.select === id);
/** Un service sur un chauffage ou sur l'interrupteur d'un module : le moteur doit le lire. */
const toucheChauffageDemo = (id) => [].concat(id || []).some(x => typeof x === 'string'
  && (x.indexOf('climate.') === 0 || MODULES_CHA.some(m => m.interrupteur === x)));

/* Ce que `chauffage_familles.py` sait des appareils : les graphies d'un ordre
 * fil pilote, le repli d'un mode qu'un chauffage ne comprend pas, les
 * consignes par défaut, les états muets. Et les mots du journal, ceux que
 * `chauffage.py` écrit (MOTS, MOTS_MAISON) : l'écran les traduit par leur clé. */
const GRAPHIES_CHA = {
  confort: ['comfort', 'confort', 'komfort'], confort_1: ['comfort_1', 'confort_1', 'komfort_1', 'comfort_minus_1'],
  confort_2: ['comfort_2', 'confort_2', 'komfort_2', 'comfort_minus_2'], eco: ['eco', 'economy'],
  hors_gel: ['frost_protection', 'frost', 'hors_gel', 'horsgel', 'antigel', 'anti_freeze', 'antifreeze'], arret: ['off', 'arret', 'stop'],
};
const REPLIS_CHA = { confort: [], confort_1: ['confort'], confort_2: ['confort_1', 'confort'], eco: ['hors_gel'], hors_gel: ['eco'], arret: ['hors_gel', 'eco'] };
const TEMPERATURES_CHA = { confort: 20, eco: 17, hors_gel: 7 };
const MUETS_CHA = ['unavailable', 'unknown', 'none', ''];
const MOTS_CHA = { confort: 'Confort', confort_1: 'Confort −1', confort_2: 'Confort −2', eco: 'Éco', hors_gel: 'Hors-gel', arret: 'Arrêt' };
const MOTS_MAISON_CHA = { planning: 'Planning', absence: 'Absence', vacances: 'Vacances', ete: 'Été' };
const MAX_CHANGEMENTS_CHA = 12;
const MAX_CHAUFFAGES_CHA = 32;
// La part de chaque heure où un radiateur chauffe, en dixièmes, selon son mode.
const PART_CHAUFFE_CHA = { confort: 6, confort_1: 5, confort_2: 4, eco: 2, hors_gel: 0, arret: 0 };

const muetCha = (etat) => MUETS_CHA.includes(String(etat == null ? '' : etat).toLowerCase());
const estObjetCha = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
// Une COPIE à chaque réponse, comme un vrai serveur ; et ce qui part par le fil est du JSON.
const copieCha = (x) => JSON.parse(JSON.stringify(x));
// Une clé venue de l'écran ne lit jamais le prototype d'un objet.
const possedeCha = (objet, cle) => Object.prototype.hasOwnProperty.call(objet, cle);

/** Le mode d'une option de `select`, quelle que soit sa graphie (`mode_option`). */
function modeOptionCha(option) {
  // Les noms collés de ZHA se découpent (« FrostProtection », « ComfortMinus1 »), comme `canonique`.
  const c = String(option == null ? '' : option).normalize('NFKD').replace(/[^\x00-\x7f]/g, '')
    .replace(/([a-z])(?=[A-Z])|([A-Za-z])(?=\d)/g, '$1$2_').trim().toLowerCase()
    .replace(/[\s_-]+/g, '_').replace(/^_+|_+$/g, '');
  return Object.keys(GRAPHIES_CHA).find(m => GRAPHIES_CHA[m].includes(c)) || null;
}
/** {mode: option}, avec l'option telle que le module l'écrit (`options_du_module`). */
function optionsDuModuleCha(options) {
  const sortie = {};
  (Array.isArray(options) ? options : []).forEach(o => {
    const m = modeOptionCha(o);
    if (m && !possedeCha(sortie, m)) sortie[m] = String(o);
  });
  return sortie;
}
/** Les modes qu'un chauffage comprend, dans l'ordre de MODES (`modes_permis`). */
function modesPermisCha(famille, attributs) {
  const a = attributs || {};
  if (famille === 'fil_pilote') {
    const connus = optionsDuModuleCha(a.options);
    return MODES.filter(m => possedeCha(connus, m));
  }
  if (famille === 'thermostat') {
    const arret = Array.isArray(a.hvac_modes) && a.hvac_modes.includes('off');
    return MODES.filter(m => m !== 'arret' || arret);
  }
  return [];
}
const modeApplicableCha = (mode, permis) => (permis.includes(mode) ? mode
  : ((possedeCha(REPLIS_CHA, mode) ? REPLIS_CHA[mode] : []).find(r => permis.includes(r)) || null));
/** La consigne d'un mode en °C ; Confort −1 et −2 jamais sous l'Éco (`temperature_du_mode`). */
function temperatureDuModeCha(mode, temperatures) {
  const t = { ...TEMPERATURES_CHA };
  if (estObjetCha(temperatures)) Object.keys(t).forEach(k => { if (typeof temperatures[k] === 'number') t[k] = temperatures[k]; });
  if (possedeCha(t, mode)) return t[mode];
  if (mode === 'confort_1') return Math.max(t.confort - 1, t.eco);
  if (mode === 'confort_2') return Math.max(t.confort - 2, t.eco);
  return null;
}
const pasCha = (a) => (typeof a.target_temp_step === 'number' && a.target_temp_step > 0 ? a.target_temp_step : 0.5);
/** La consigne telle qu'elle part : au pas de l'appareil, dans ses bornes (la démo est en °C). */
function consigneCha(celsius, attributs) {
  const a = attributs || {};
  const pas = pasCha(a);
  let v = Math.floor(celsius / pas + 0.5) * pas;
  if (typeof a.min_temp === 'number') v = Math.max(v, a.min_temp);
  if (typeof a.max_temp === 'number') v = Math.min(v, a.max_temp);
  return Math.round(v * 1e4) / 1e4;
}
const modeChauffeCha = (a) => ['heat', 'heat_cool', 'auto'].find(m => Array.isArray((a || {}).hvac_modes) && a.hvac_modes.includes(m)) || null;
/** Ce que l'appareil dit faire (`lire_appareil`) : sa signature change quand le MODE change. */
/* Une pompe à chaleur qui refroidit (chauffage_familles.refroidit) : le planning n'y touche pas. */
const FROID_CHA = ['cool', 'dry', 'fan_only'];
function refroiditCha(famille, etat) {
  return (famille === 'thermostat' || famille === 'vtherm') && FROID_CHA.includes(String(etat));
}
/* Le décalage du capteur d'un thermostat (`_decalage`, 30/10) : ce que le moteur ajoute à la consigne de la pièce. */
const decalageCha = (c) => (c && c.famille === 'thermostat' && typeof c.decalage === 'number' ? c.decalage : 0);
function lireAppareilCha(famille, etat, attributs, decalage = 0) {
  const s = String(etat == null ? '' : etat);
  if (muetCha(s)) return { mode: null, temperature: null, signature: null };
  if (famille === 'fil_pilote') return { mode: modeOptionCha(s), temperature: null, signature: [s] };
  const t = typeof (attributs || {}).temperature === 'number' ? attributs.temperature : null;
  // La température de la PIÈCE : celle de l'appareil, moins son décalage ; la signature garde ce qu'il publie.
  return { mode: s === 'off' ? 'arret' : null, temperature: s === 'off' || t === null ? null : Math.round((t - decalage) * 10) / 10, signature: [s, t] };
}
/** L'appareil est-il DÉJÀ dans `cible` ? On ne commande que s'il diffère (`deja`). */
function dejaCha(famille, cible, etat, attributs, temperatures, decalage = 0) {
  const s = String(etat == null ? '' : etat);
  const a = attributs || {};
  if (muetCha(s)) return false;
  if (famille === 'fil_pilote') return cible.mode != null && modeOptionCha(s) === cible.mode;
  if (cible.mode === 'arret') return s === 'off';
  if (s === 'off') return false;
  const chauffe = modeChauffeCha(a);
  if (chauffe && s !== chauffe) return false;
  const t = typeof cible.temperature === 'number' ? cible.temperature : temperatureDuModeCha(cible.mode, temperatures);
  if (t === null || typeof a.temperature !== 'number') return false;
  return Math.abs(a.temperature - consigneCha(t + decalage, a)) <= Math.max(pasCha(a), 0.1) / 2;
}

/* L'heure de la maison : [jour (0 = lundi), minute]. */
const muraleCha = (d) => [(d.getDay() + 6) % 7, d.getHours() * 60 + d.getMinutes()];
const deuxCha = (x) => String(x).padStart(2, '0');
const heureCha = (d) => deuxCha(d.getHours()) + ':' + deuxCha(d.getMinutes());
/** Un instant en ISO, à l'heure de la maison et AVEC son décalage : « 2026-10-12T13:30:00+02:00 ». */
function isoCha(d) {
  const decalage = -d.getTimezoneOffset();
  const abs = Math.abs(decalage);
  const signe = '+-'.charAt(decalage < 0 ? 1 : 0);
  return d.getFullYear() + '-' + deuxCha(d.getMonth() + 1) + '-' + deuxCha(d.getDate()) + 'T' + heureCha(d) + ':' + deuxCha(d.getSeconds())
    + signe + deuxCha(Math.floor(abs / 60)) + ':' + deuxCha(abs % 60);
}
/* Un instant ISO AVEC son décalage, ou null (`lire_instant`) : une heure sans
 * fuseau ne dit pas quand elle tombe. */
const INSTANT_CHA = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
function lireInstantCha(texte) {
  if (typeof texte !== 'string' || !INSTANT_CHA.test(texte.trim())) return null;
  const t = Date.parse(texte.trim().replace(' ', 'T'));
  return Number.isFinite(t) ? new Date(t) : null;
}
/** Le premier instant APRÈS `apres` où l'horloge de la maison marque (jour, minute) (`instant_de`). */
function instantCha(jour, minute, apres) {
  const [j, m] = muraleCha(apres);
  let ecart = (jour - j + 7) % 7;
  if (ecart === 0 && minute <= m) ecart = 7;
  const t = new Date(apres.getFullYear(), apres.getMonth(), apres.getDate() + ecart, Math.floor(minute / 60), minute % 60, 0, 0);
  return t > apres ? t : new Date(t.getFullYear(), t.getMonth(), t.getDate() + 7, Math.floor(minute / 60), minute % 60, 0, 0);
}

/* La semaine type du premier allumage (`SEMAINE_OUVREE`, `SEMAINE_REPOS`). Le
 * bureau a la sienne : occupé l'après-midi en semaine, hors gel la nuit et
 * tout le week-end — deux jours sans changement, qui reprennent la veille —,
 * et Confort −1 en fin de journée, pour que les six ordres du module aient de
 * quoi se montrer. */
const SEMAINE_OUVREE_CHA = [['06:30', 'confort'], ['08:30', 'eco'], ['18:00', 'confort'], ['22:30', 'eco']];
const SEMAINE_REPOS_CHA = [['08:00', 'confort'], ['22:30', 'eco']];
const SEMAINE_BUREAU_CHA = [['07:30', 'eco'], ['13:30', 'confort'], ['17:30', 'confort_1'], ['19:00', 'eco'], ['22:00', 'hors_gel']];
const semaineCha = (ouvree, repos) => Object.fromEntries(JOURS.map(j => [j, (j === 'sam' || j === 'dim' ? repos : ouvree).map(([h, mode]) => ({ h, mode }))]));
/* Une semaine dans les modes d'un chauffage (`adapter_aux_modes`,
 * `semaine_adaptee` — chauffage_config.py) : un mode qu'il ne comprend pas
 * devient le plus proche qu'il comprend SANS être plus chaud, à défaut le plus
 * froid qu'il comprend ; les heures ne bougent pas. Sans aucun mode compris,
 * telle quelle. L'écran en a le jumeau (`semaineAdaptee`, chauffageplanning.js),
 * que tests/demo_chauffage.test.mjs tient égal à celui-ci. Un jumeau porté
 * ici, au plus court, comme les autres : importer celui de la fiche ferait
 * partager à la démo, chargée à côté du boot, le module de la fiche et ce
 * qu'il tire — l'écran, i18n, l'état —, et la construction en sortait 33 Ko
 * du boot dans un morceau à part (mesuré le 12/10, tâche 10 bis B). */
function semaineAdapteeCha(semaine, permis) {
  const compris = FROID.filter(m => Array.isArray(permis) && permis.includes(m));
  const adapte = (mode) => {
    if (!compris.length || compris.includes(mode)) return mode;
    const rang = FROID.indexOf(mode);
    const plusFroids = rang < 0 ? [] : compris.filter(m => FROID.indexOf(m) < rang);
    return plusFroids.length ? plusFroids[plusFroids.length - 1] : compris[0];
  };
  return Object.fromEntries(JOURS.map(j => [j, (Array.isArray(semaine[j]) ? semaine[j] : []).map(c => ({ h: c.h, mode: adapte(c.mode) }))]));
}
/** Un chauffage qu'on vient de reconnaître (`chauffage_defaut`) : planning éteint, la semaine type dans SES
 * modes (`permis`, ceux que le moteur lui reconnaît : l'Éco d'un module qui n'en a pas devient son Hors-gel,
 * jamais plus chaud), les températures par défaut, la fenêtre qui coupe. Sans `permis`, la semaine type telle quelle. */
const chauffageDefautCha = (entite, famille, permis = null) => ({ entite, famille, planning: false,
  semaine: semaineAdapteeCha(semaineCha(SEMAINE_OUVREE_CHA, SEMAINE_REPOS_CHA), permis), temperatures: { ...TEMPERATURES_CHA }, fenetre: 'arret' });
/* Un radiateur que Home Assistant ne connaît plus — renommé ou retiré — et
 * dont la configuration reste : « En ce moment » le dit à un administrateur,
 * sa fiche s'ouvre sur son Planning, où « Supprimer son planning » le retire
 * (relecture des tâches 11 et 12 du plan 2). Aucune entité de la démo ne porte
 * ce nom. */
const GRENIER_CHA = 'select.radiateur_grenier_fil_pilote';
/* La configuration de départ : les deux modules au planning, la maison en
 * Planning, l'observation coupée. Le poêle n'y est pas : jamais configuré. Le
 * radiateur du grenier, introuvable, garde la sienne, planning éteint. */
function configDepartCha() {
  const chambre = { ...chauffageDefautCha(MODULES_CHA[0].select, 'fil_pilote'), planning: true };
  const bureau = { ...chauffageDefautCha(MODULES_CHA[1].select, 'fil_pilote'), planning: true, semaine: semaineCha(SEMAINE_BUREAU_CHA, []) };
  const grenier = chauffageDefautCha(GRENIER_CHA, 'fil_pilote');
  return { version: 1, chauffages: { [chambre.entite]: chambre, [bureau.entite]: bureau, [grenier.entite]: grenier },
    maison: { mode: 'planning', vacances_fin: null, absence: 'eco', vacances: 'hors_gel' }, simulation: { actif: false },
    // Le mode absence des chauffe-eau pendant les Vacances (chantier G3, E2 ; `eau_chaude.py`) : décoché par défaut.
    eau_chaude: { absence: false } };
}

/* La mémoire du moteur : sa configuration, les reprises en main, son journal,
 * et ce qu'il a vu de chaque appareil (`vus`, pour reconnaître un geste fait
 * ailleurs) ou déjà noté en observation (`notes`, une ligne par décision). Une
 * maison par onglet ; `demarrerChauffageDemo` la rebâtit. */
let CHA_ = null;
const chauffageCha = (cle) => (possedeCha(CHA_.cfg.chauffages, cle) ? CHA_.cfg.chauffages[cle] : null);
const repriseCha = (cle) => (possedeCha(CHA_.reprises, cle) ? CHA_.reprises[cle] : null);

/* Ce que Home Assistant n'ENREGISTRE pas d'un `climate`
 * (`_entity_component_unrecorded_attributes`) : ses listes, ses bornes, son
 * pas. L'historique de la démo ne les a pas plus que le vrai — la fiche les
 * reprend de l'état vivant (relecture de la tâche 10, prise à la tâche 10 bis
 * D). */
const NON_ENREGISTRES_CLIMAT_CHA = ['hvac_modes', 'fan_modes', 'swing_modes', 'swing_horizontal_modes', 'min_temp', 'max_temp', 'min_humidity', 'max_humidity',
  'target_temp_step', 'preset_modes'];
const enregistresCha = (a) => Object.fromEntries(Object.entries(a || {}).filter(([k]) => !NON_ENREGISTRES_CLIMAT_CHA.includes(k)));

/* L'historique d'un chauffage, sur la fenêtre demandée (`historiqueDemo`) :
 * ce que sa fiche dessine (tâches 10 et 10 bis D) — les modes qu'un module a
 * appliqués, et pour un thermostat sa pièce (`current_temperature`, la
 * sinusoïde des pièces de la démo, `temperatureDemo`), sa consigne et ce
 * qu'il fait (`hvac_action`, lu sur la pièce comme après un service,
 * `actionClimatDemo`). Un module suit son planning (la semaine du moteur,
 * sinon la semaine type) ; un thermostat, une journée réglée à la main :
 * trois degrés de moins la nuit, un matin plus chaud que la pièce — il
 * chauffe chaque jour, le poêle d'un salon déjà chaud aussi (relecture de la
 * partie D) —, coupé à 13 h, une soirée plus chaude — que sa fiche dit « à la
 * main ». Une entrée par quart d'heure, aux quarts de
 * l'horloge ; la dernière est l'état du moment, celui que montre la carte —
 * sans ce que Home Assistant n'enregistre pas. */
function historiqueChauffageDemo(id, t0, t1, states) {
  const st = states[id];
  if (!st || !(t1 > t0)) return [];
  const module = estModuleChauffageDemo(id);
  const options = optionsDuModuleCha(OPTIONS_FIL_PILOTE);
  const c = module && CHA_ ? chauffageCha(id) : null;
  const semaine = c ? c.semaine : semaineCha(SEMAINE_OUVREE_CHA, SEMAINE_REPOS_CHA);
  const a = st.attributes || {};
  const enregistres = enregistresCha(a);
  const consigne = typeof a.temperature === 'number' ? a.temperature : TEMPERATURES_CHA.confort;
  const piece = typeof a.current_temperature === 'number' ? a.current_temperature : null;
  const pts = [];
  for (const t of instantsDemo(Math.floor(t0 / PAS_TEMPERATURE_DEMO) * PAS_TEMPERATURE_DEMO, t1)) {
    const quand = new Date(Math.max(t, t0)).toISOString();
    const dernier = t === t1;   // maintenant : l'état du moment
    if (module) {
      const [jour, minute] = muraleCha(new Date(t));
      const enCours = changementEnCours(semaine, jour, minute);
      const option = dernier ? String(st.state) : enCours ? options[enCours[2]] : null;
      if (option && (!pts.length || pts[pts.length - 1].state !== option)) pts.push({ state: option, last_changed: quand });
    } else if (dernier) {
      pts.push({ state: String(st.state), attributes: enregistres, last_changed: quand, last_updated: quand });
    } else {
      const h = new Date(t).getHours();
      const etat = h === 13 ? 'off' : st.state === 'off' ? 'heat' : String(st.state);
      // Le matin (6 h – 9 h), ce qui chauffe vise deux degrés au-dessus de la pièce : il chauffe chaque jour.
      const matin = etat === 'heat' && h >= 6 && h < 9 && piece !== null;
      const temperature = matin ? piece + 2 : h < 6 ? consigne - 3 : h >= 18 && h < 20 ? consigne + 1.5 : consigne;
      const mesure = piece === null ? null : temperatureDemo(piece, t, t1);
      pts.push({ state: etat, attributes: { ...enregistres, temperature, current_temperature: mesure, hvac_action: actionClimatDemo(etat, { current_temperature: mesure, temperature }) },
        last_changed: quand, last_updated: quand });
    }
  }
  if (pts.length) pts[0].entity_id = id;
  return [pts];
}

/** Une ligne au journal du module, comme `regles.noter` l'écrit (`ligneJournal`). */
function noterCha(ctx, champs) {
  if (ctx.silencieux) return;
  CHA_.journal.unshift(ligneJournal({ ts: ctx.horloge().getTime() / 1000, module: 'chauffage', regle: '', quoi: '', cibles: [], n: 0,
    motif: '', detail: '', simule: false, ...champs }));
  CHA_.journal.length = Math.min(CHA_.journal.length, 100);
}
/** Les lignes du module pour le journal de la maison (`reglesDemo`), une fois la maison montée. */
const journalChauffageDemo = () => (CHA_ ? copieCha(CHA_.journal) : []);
/** « jusqu’à 21:00 », ou « jusqu’à relance » (`_motif_fin`). */
const motifFinCha = (fin) => (fin ? [['jusqu’à {heure}', { heure: heureCha(fin) }]] : 'jusqu’à relance');
// « %g » de Python : 21.5, 20, 19.25.
const nombreCha = (t) => String(Math.round(t * 1e4) / 1e4);

/* Les chauffages que la maison a (`candidats`) : ceux que l'index range avec
 * une famille, puis chaque `climate` hors registre qui reçoit une consigne. */
function candidatsCha(states) {
  const index = indexDemo(states);
  const connus = new Map();
  const auRegistre = new Set();
  index.entities.forEach(e => {
    if (!/^(climate|select)\./.test(e.id)) return;
    auRegistre.add(e.id);
    if (e.famille) connus.set(e.id, { entite: e.id, famille: e.famille, permis: modesPermisCha(e.famille, (states[e.id] || {}).attributes), appareil: e.device || null });
  });
  Object.keys(states).filter(id => id.indexOf('climate.') === 0 && !auRegistre.has(id)).sort().forEach(id => {
    const f = (states[id].attributes || {}).supported_features;
    if (typeof f === 'number' && !(f & 1)) return;
    // Une clim qui ne fait que du froid n'est pas un chauffage (chauffage_familles.famille, audit du 19/10).
    const modes = (states[id].attributes || {}).hvac_modes;
    if (Array.isArray(modes) && modes.length && !['heat', 'heat_cool', 'auto'].some(m => modes.includes(m))) return;
    connus.set(id, { entite: id, famille: 'thermostat', permis: modesPermisCha('thermostat', states[id].attributes), appareil: null });
  });
  return { connus, index };
}
/** Les interrupteurs d'un module : jamais commandés, lus pour dire « module coupé ». */
const interrupteursCha = (index, appareil) => (appareil
  ? index.entities.filter(e => e.device === appareil && e.id.indexOf('switch.') === 0 && !e.category).map(e => e.id).sort() : []);
/* Le `switch` allumé du programme de l'APPAREIL (`programmes_de_l_appareil`, `_programme_allume`) : le chrono d'un
 * poêle, reconnu à sa clé de traduction — jamais au nom affiché. Allumé, il change les réglages lui-même ; jamais
 * coupé par le moteur, il le DIT. Un VTherm n'en a pas. */
const PROGRAMME_CHA = /crono|chrono|timer|schedul|program|zeitplan/;
function programmeAllumeCha(ctx, index, info) {
  if (!info || info.famille === 'vtherm' || !info.appareil) return null;
  return index.entities.filter(e => e.device === info.appareil && e.id.indexOf('switch.') === 0 && PROGRAMME_CHA.test(String(e.key || '').toLowerCase()))
    .map(e => e.id).sort().find(id => ctx.states[id] && String(ctx.states[id].state).toLowerCase() === 'on') || null;
}
/* Les programmes d'AILLEURS qui commandent ce chauffage (`_concurrents`, `concurrents_scheduler`) : un `switch` de
 * la plateforme Scheduler, allumé, dont un créneau le commande (son attribut `entities`). [{type, entite, nom}].
 * La démo n'a ni Velair ni automatisation qui commande un chauffage. */
function concurrentsCha(ctx, index, entite) {
  if (!entite) return [];
  return index.entities.filter(e => e.platform === 'scheduler' && e.id.indexOf('switch.') === 0).map(e => e.id).sort()
    .filter((id) => {
      const st = ctx.states[id];
      if (!st || muetCha(st.state) || String(st.state).toLowerCase() === 'off') return false;
      const cibles = (st.attributes || {}).entities;
      return Array.isArray(cibles) && cibles.includes(entite);
    })
    .map(id => ({ type: 'scheduler', entite: id, nom: String((ctx.states[id].attributes || {}).friendly_name || id) }));
}
/** Le `select` du module dont `haid` est l'interrupteur (`select_du_module`), sinon null. */
function selectDuModuleCha(haid, connus, index) {
  if (typeof haid !== 'string' || haid.indexOf('switch.') !== 0) return null;
  const e = index.entities.find(x => x.id === haid);
  const info = e && e.device ? [...connus.values()].find(i => i.famille === 'fil_pilote' && i.appareil === e.device) : null;
  return info ? info.entite : null;
}
/** Un ouvrant ouvert, comme pour couper (`ouvrants_ouverts`, fenetres.py) : `on`, `open`, `opening` ; un capteur muet ne l'est pas. */
const ouvertCha = (st) => !!st && ['on', 'open', 'opening'].includes(String(st.state).toLowerCase());
/* Les FAITS de la règle des fenêtres (`async_fenetre`) : {chauffage: pièces
 * dont un ouvrant est ouvert}, lus sur la configuration de la règle de la démo.
 * L'interrupteur d'un module y est ramené à son `select`, comme sur le serveur. */
function fenetresCha(states, connus, index) {
  const faits = new Map();
  const cfg = FEN_CFG();
  if (!cfg.actif) return faits;
  Object.keys(cfg.pieces || {}).forEach(nom => {
    const piece = cfg.pieces[nom];
    if (!estObjetCha(piece) || !piece.actif) return;
    const ouverte = (piece.ouvrants || []).some(id => ouvertCha(states[id]));
    if (!ouverte) return;
    (piece.chauffages || []).forEach(haid => {
      const vrai = selectDuModuleCha(haid, connus, index) || haid;
      const pieces = faits.get(vrai) || [];
      if (!pieces.includes(nom)) pieces.push(nom);
      faits.set(vrai, pieces);
    });
  });
  return faits;
}
/* Les chauffages que la règle des fenêtres de la démo SURVEILLE, et ce qu'elle
 * voit MAINTENANT (`veille`, fenetres.py) : {chauffage: un ouvrant de l'une de
 * ses pièces suivies est-il ouvert ?}, en un seul passage sur les pièces —
 * celles qui sont actives et ont des ouvrants, l'interrupteur d'un module
 * ramené à son `select`. Ailleurs, l'écran ne dit rien de la fenêtre
 * (relecture de la partie B). */
function surveillesCha(states, connus, index) {
  const suivis = new Map();
  const cfg = FEN_CFG();
  if (!cfg.actif) return suivis;
  Object.keys(cfg.pieces || {}).forEach(nom => {
    const piece = cfg.pieces[nom];
    if (!estObjetCha(piece) || !piece.actif || !(piece.ouvrants || []).length) return;
    const ouverte = (piece.ouvrants || []).some(id => ouvertCha(states[id]));
    (piece.chauffages || []).forEach(haid => {
      const vrai = selectDuModuleCha(haid, connus, index) || haid;
      suivis.set(vrai, suivis.get(vrai) === true || ouverte);
    });
  });
  return suivis;
}
const entiteCha = (cle, c, states) => (c && states[c.entite] ? c.entite : states[cle] ? cle : null);

/** `mode_voulu`, nourri de vrais instants : la reprise et sa fin ramenées à l'heure murale (`_voulu`). */
function vouluCha(cle, c, entite, quand, faits) {
  const [jour, minute] = muraleCha(quand);
  const r = repriseCha(cle);
  let reprise = null;
  if (r) {
    const fin = lireInstantCha(r.fin);
    reprise = { mode: r.mode, reste: fin ? (fin - quand) / 60000 : null, fin: fin ? muraleCha(fin) : null };
  }
  return modeVoulu(c.semaine, CHA_.cfg.maison, reprise, (faits.get(entite) || []).length > 0, jour, minute, c.fenetre);
}
/** Le prochain changement du planning ; sans changement, 24 h (`_fin_par_defaut`). */
function finParDefautCha(c, quand) {
  const [jour, minute] = muraleCha(quand);
  const suivant = prochainChangement(c.semaine, jour, minute);
  return suivant ? instantCha(suivant[0], suivant[1], quand) : new Date(quand.getTime() + 24 * 3600000);
}
/** Une reprise en main, telle qu'elle se garde (`nouvelle_reprise`). */
const nouvelleRepriseCha = (mode, temperature, fin, quand, par) => ({ mode: MODES.includes(mode) ? mode : null,
  temperature: typeof temperature === 'number' ? temperature : null, fin: fin ? isoCha(fin) : null, depuis: isoCha(quand),
  par: typeof par === 'string' ? par : null });
/** Pourquoi : « planning 06:30 », la maison, les pièces dont la fenêtre est ouverte (`_motif`). */
function motifCha(c, entite, voulu, quand, faits) {
  if (voulu.source === 'planning') {
    const [jour, minute] = muraleCha(quand);
    const enCours = changementEnCours(c.semaine, jour, minute);
    return enCours ? [['planning {heure}', { heure: ecrireHeure(enCours[1]) }]] : 'planning';
  }
  if (voulu.source === 'maison') return MOTS_MAISON_CHA[CHA_.cfg.maison.mode] || '';
  if (voulu.source === 'fenetre') return (faits.get(entite) || []).slice().sort().join(', ') || 'fenêtre ouverte';
  return '';
}

/* La question, pour chaque chauffage au planning allumé (`async_evaluer`) : la
 * fin des vacances, puis chacun ; et la puissance des modules, qui suit leur
 * mode. `raison` : « redemarrage » au montage de la maison, sans un mot au
 * journal (`ctx.silencieux`) — les appareils y sont déjà. */
function evaluerCha(ctx, raison) {
  const quand = ctx.horloge();
  finDesVacancesCha(ctx, quand);
  eauChaudeCha(ctx, quand);
  const { connus, index } = candidatsCha(ctx.states);
  const faits = fenetresCha(ctx.states, connus, index);
  Object.keys(CHA_.cfg.chauffages).forEach(cle => {
    const c = CHA_.cfg.chauffages[cle];
    if (c.planning) evaluerUnCha(ctx, cle, c, quand, faits, raison);
    else delete CHA_.vus[cle];
  });
  puissancesCha(ctx, quand);
}
/* L'eau chaude des Vacances (`_eau_chaude`, eau_chaude.py) : l'option cochée et la maison en Vacances, chaque chauffe-eau qui sait le
 * faire passe en mode absence, et le quitte douze heures avant la fin. La démo ne lève que ce qu'elle a posé ; en observation, rien. */
function eauChaudeCha(ctx, quand) {
  const maison = CHA_.cfg.maison;
  const fin = lireInstantCha(maison.vacances_fin);
  const voulu = !!(CHA_.cfg.eau_chaude && CHA_.cfg.eau_chaude.absence) && maison.mode === 'vacances' && (!fin || quand.getTime() < fin.getTime() - 12 * 3600000);
  if (CHA_.cfg.simulation.actif) return;
  CHA_.eauPoses = CHA_.eauPoses || [];
  // Remis à la main pendant les Vacances (relecture du 30/10, point 5) : laissé tranquille jusqu'à leur fin.
  CHA_.eauLaisses = voulu ? (CHA_.eauLaisses || []) : [];
  // Un « off » n'est un geste qu'après avoir été VU en absence (contre-relecture du 30/10, `vus` d'eau_chaude.py).
  CHA_.eauVus = voulu ? (CHA_.eauVus || []) : [];
  Object.keys(ctx.states).filter(id => id.indexOf('water_heater.') === 0).sort().forEach((id) => {
    const st = ctx.states[id];
    const a = (st && st.attributes) || {};
    if (!st || st.state === 'unavailable' || st.state === 'unknown' || !((Number(a.supported_features) || 0) & 4)) return;
    if (voulu && CHA_.eauPoses.indexOf(id) >= 0 && a.away_mode === 'on' && CHA_.eauVus.indexOf(id) < 0) CHA_.eauVus.push(id);
    if (voulu && a.away_mode === 'off' && CHA_.eauLaisses.indexOf(id) < 0) {
      if (CHA_.eauPoses.indexOf(id) < 0) { ctx.ecrire(id, null, { away_mode: 'on' }); CHA_.eauPoses.push(id); }
      else if (CHA_.eauVus.indexOf(id) >= 0) { CHA_.eauPoses = CHA_.eauPoses.filter(x => x !== id); CHA_.eauVus = CHA_.eauVus.filter(x => x !== id); CHA_.eauLaisses.push(id); }
    } else if (!voulu && CHA_.eauPoses.indexOf(id) >= 0) { if (a.away_mode === 'on') ctx.ecrire(id, null, { away_mode: 'off' }); CHA_.eauPoses = CHA_.eauPoses.filter(x => x !== id); }
  });
}
function finDesVacancesCha(ctx, quand) {
  const maison = CHA_.cfg.maison;
  const fin = lireInstantCha(maison.vacances_fin);
  if (maison.mode !== 'vacances' || !fin || fin > quand) return;
  Object.assign(maison, { mode: 'planning', vacances_fin: null });
  noterCha(ctx, { regle: 'maison', quoi: MOTS_MAISON_CHA.planning, n: 0, motif: 'fin des vacances' });
}
/* Un chauffage (`_evaluer_un`) : la reprise échue tombe ; un appareil qui
 * n'est plus tel que le moteur l'a laissé a subi un geste — une reprise en
 * main ; puis la décision, et l'ordre s'il diffère de ce que fait l'appareil. */
function evaluerUnCha(ctx, cle, c, quand, faits, raison) {
  const entite = entiteCha(cle, c, ctx.states);
  if (!entite) return;
  const r0 = repriseCha(cle);
  if (r0 && r0.fin != null) {
    const fin = lireInstantCha(r0.fin);
    if (!fin || fin <= quand) {
      delete CHA_.reprises[cle];
      noterCha(ctx, { regle: 'main', quoi: 'reprendre le planning', cibles: [entite], n: 0, motif: 'fin de la reprise en main' });
    }
  }
  let st = ctx.states[entite];
  if (!st || muetCha(st.state)) { delete CHA_.vus[cle]; return; }   // injoignable : son retour n'est pas un geste
  if (refroiditCha(c.famille, st.state)) {
    // Elle refroidit : ni geste, ni ordre, comme sur le serveur (audit du 19/10). En repartir, si.
    CHA_.vus[cle] = JSON.stringify(lireAppareilCha(c.famille, st.state, st.attributes).signature);
    return;
  }
  const lu = lireAppareilCha(c.famille, st.state, st.attributes, decalageCha(c));
  const vu = JSON.stringify(lu.signature);
  // Son propre programme allumé (le Timer du poêle, 30/10) : ce qu'il change n'est pas un geste, et rien ne part, sauf l'Arrêt.
  const { connus, index } = candidatsCha(ctx.states);
  const programme = programmeAllumeCha(ctx, index, connus.get(cle) || null);
  if (CHA_.vus[cle] != null && CHA_.vus[cle] !== vu && !programme) {
    const fin = finParDefautCha(c, quand);
    CHA_.reprises[cle] = nouvelleRepriseCha(lu.mode, lu.temperature, fin, quand, (ctx.utilisateur || {}).id);
    noterCha(ctx, { regle: 'main', quoi: 'reprise en main', cibles: [entite], n: 0, motif: motifFinCha(fin), detail: 'geste fait ailleurs' });
  }
  CHA_.vus[cle] = vu;
  const voulu = vouluCha(cle, c, entite, quand, faits);
  const r = repriseCha(cle);
  let cible;
  if (voulu.source === 'main' && r) cible = { mode: r.mode, temperature: r.temperature };
  else {
    cible = { mode: modeApplicableCha(voulu.mode, modesPermisCha(c.famille, st.attributes)), temperature: null };
    // La fenêtre ne fait que baisser, une consigne posée à la main comprise.
    if (voulu.source === 'fenetre' && c.famille === 'thermostat' && r && r.mode == null && typeof r.temperature === 'number') {
      const froid = temperatureDuModeCha(voulu.mode, c.temperatures);
      if (froid !== null) cible.temperature = Math.min(froid, r.temperature);
    }
  }
  if (cible.mode == null && cible.temperature == null) return;
  if (programme && cible.mode !== 'arret') {
    const note = JSON.stringify(['programme', programme]);
    if (CHA_.notes[cle] !== note) {
      CHA_.notes[cle] = note;
      noterCha(ctx, { regle: voulu.source, quoi: 'retenu', cibles: [entite], n: 0, motif: motifCha(c, entite, voulu, quand, faits), detail: 'son programme commande' });
    }
    return;
  }
  if (dejaCha(c.famille, cible, st.state, st.attributes, c.temperatures, decalageCha(c))) { delete CHA_.notes[cle]; return; }
  const quoi = possedeCha(MOTS_CHA, cible.mode) ? MOTS_CHA[cible.mode] : [['{t} °C', { t: nombreCha(cible.temperature) }]];
  const motif = voulu.source === 'main' ? motifFinCha(lireInstantCha((r || {}).fin)) : motifCha(c, entite, voulu, quand, faits);
  const detail = raison === 'redemarrage' ? 'rattrapage au redémarrage' : '';
  if (CHA_.cfg.simulation.actif) {
    // « Observer sans agir » (ADR 0004) : le calcul et le journal, aucun ordre — une ligne par décision.
    const note = JSON.stringify(['simule', voulu.source, cible.mode, cible.temperature]);
    if (CHA_.notes[cle] !== note) {
      CHA_.notes[cle] = note;
      noterCha(ctx, { regle: voulu.source, quoi, cibles: [entite], n: 1, motif, detail, simule: true });
    }
    return;
  }
  appliquerCha(ctx, c.famille, entite, cible, st, c.temperatures, decalageCha(c));
  st = ctx.states[entite];
  CHA_.vus[cle] = JSON.stringify(lireAppareilCha(c.famille, st.state, st.attributes).signature);
  delete CHA_.notes[cle];
  noterCha(ctx, { regle: voulu.source, quoi, cibles: [entite], n: 1, motif, detail });
}
/* L'ordre, dans l'état de l'appareil (`commande`) : l'option du module, telle
 * qu'il l'écrit ; pour un thermostat, le mode qui chauffe et la consigne du
 * mode — ou l'arrêt. */
function appliquerCha(ctx, famille, entite, cible, st, temperatures, decalage = 0) {
  const a = st.attributes || {};
  if (famille === 'fil_pilote') {
    const options = optionsDuModuleCha(a.options);
    if (possedeCha(options, cible.mode)) ctx.ecrire(entite, options[cible.mode]);
    return;
  }
  if (cible.mode === 'arret') { ctx.ecrire(entite, 'off', { hvac_action: 'off' }); return; }
  const t = typeof cible.temperature === 'number' ? cible.temperature : temperatureDuModeCha(cible.mode, temperatures);
  if (t === null) return;
  const consigne = consigneCha(t + decalage, a);
  const piece = typeof a.current_temperature === 'number' ? a.current_temperature : null;
  ctx.ecrire(entite, modeChauffeCha(a) || st.state, { temperature: consigne, hvac_action: piece !== null && piece >= consigne ? 'idle' : 'heating' });
}
/* La puissance d'un module suit son mode : il chauffe une partie de chaque
 * heure (`PART_CHAUFFE_CHA`, par tranches de six minutes), jamais en Arrêt ni
 * en Hors-gel, jamais module coupé. La carte y lit « Chauffe » (plus de 10 W). */
function puissancesCha(ctx, quand) {
  const tranche = Math.floor((quand.getHours() * 60 + quand.getMinutes()) / 6);
  MODULES_CHA.forEach(m => {
    const select = ctx.states[m.select];
    const capteur = ctx.states[m.puissance];
    if (!select || !capteur) return;
    const coupe = ctx.states[m.interrupteur] && ctx.states[m.interrupteur].state === 'off';
    const part = coupe ? 0 : (PART_CHAUFFE_CHA[modeOptionCha(select.state)] || 0);
    const watts = (tranche * 3 + m.decalage) % 10 < part ? m.watts : 0;
    if (Number(capteur.state) !== watts) ctx.ecrire(m.puissance, watts);
  });
}

/* ── Ce que l'écran lit : `loggia/chauffage/etat` (`async_etat`) ── */
function etatCha(ctx) {
  evaluerCha(ctx, 'heure');
  const quand = ctx.horloge();
  const { connus, index } = candidatsCha(ctx.states);
  const faits = fenetresCha(ctx.states, connus, index);
  const suivis = surveillesCha(ctx.states, connus, index);
  // Les chauffages configurés d'abord, puis ceux que la maison a.
  const cles = [...new Set([...Object.keys(CHA_.cfg.chauffages), ...connus.keys()])];
  return copieCha({
    chauffages: cles.map(cle => etatUnCha(ctx, cle, chauffageCha(cle), connus.get(cle) || null, quand, faits, index, suivis)),
    maison: CHA_.cfg.maison, simulation: !!CHA_.cfg.simulation.actif,
    // L'option de l'eau chaude des Vacances (chantier G3, E2) : la popup du chauffe-eau la lit.
    eau_chaude: { absence: !!(CHA_.cfg.eau_chaude && CHA_.cfg.eau_chaude.absence) },
    // La règle des fenêtres de la démo en « Observer sans agir » : son drapeau, que l'interrupteur des Règles pose.
    fenetres_observe: !!FEN_CFG().simulation,
    maintenant: isoCha(quand), minute: muraleCha(quand),
    // Un planning tourne-t-il ? Sur toute la configuration, comme le serveur (avant ses droits).
    plannings_allumes: Object.values(CHA_.cfg.chauffages).some(c => !!c.planning),
    demarrage: true, journal: CHA_.journal.slice(0, 40),
  });
}
/** Le nom d'un appareil au registre (`_nom_appareil`), ou null : pas d'appareil, ou inconnu. */
function nomAppareilCha(index, appareil) {
  const d = appareil ? (index.devices || []).find(x => x.id === appareil) : null;
  return d && typeof d.name === 'string' && d.name ? d.name : null;
}
/* Un chauffage, pour l'écran (`_etat_un`) : sa famille, ses modes, ce qu'il
 * doit faire et pourquoi, jusqu'à quand, ce qui l'en empêche ; au planning
 * allumé, sa journée (la fiche y lit ce que « Reprendre le planning »
 * remettra) ; un fil pilote, les options de son module. Relecture de la partie B, comme le serveur : `mode`
 * reste le mode VOULU, `applique` celui que le moteur envoie
 * (`mode_applicable`), `fenetre_mode` celui qu'une ouverture appliquerait
 * (null pour « ne rien faire ») ; `fenetre_ouverte` vrai sur un fait
 * d'ouverture, faux là où la règle veille (`suivis`), null ailleurs ;
 * `ouvrant_ouvert` l'ouvrant MAINTENANT, là où elle veille (relecture du
 * 12/10). Sans état — introuvable —, ni mode appliqué ni mode d'ouverture :
 * ce ne serait qu'une supposition, et le moteur ne lui envoie rien. */
function etatUnCha(ctx, cle, c, info, quand, faits, index, suivis = null) {
  const entite = info ? info.entite : entiteCha(cle, c, ctx.states);
  const st = entite ? ctx.states[entite] : null;
  const sansEtat = !st;
  const attrs = (st && st.attributes) || {};
  const famille = (info && info.famille) || (c && c.famille) || null;
  const avertissements = [];
  if (!entite) avertissements.push('introuvable');
  else if (!st || muetCha(st.state)) avertissements.push('injoignable');
  if (info && info.famille === 'fil_pilote'
    && interrupteursCha(index, info.appareil).some(id => ctx.states[id] && String(ctx.states[id].state).toLowerCase() === 'off')) {
    avertissements.push('module_coupe');
  }
  const programme = programmeAllumeCha(ctx, index, info);
  if (programme) avertissements.push('programme_appareil');
  const concurrents = concurrentsCha(ctx, index, entite);
  if (concurrents.length) avertissements.push('programme_concurrent');
  if (st && refroiditCha(famille, st.state)) avertissements.push('refroidit');
  /* Un module fil pilote se nomme comme son APPAREIL, dans la langue de la démo
   * (sous Zigbee2MQTT, son `select` porte en plus le nom de l'exposition) ; un
   * thermostat garde son nom affiché. */
  const nomAppareil = famille === 'fil_pilote' && info ? nomAppareilCha(index, info.appareil) : null;
  const reglageFenetre = c ? c.fenetre : 'arret';
  // Les modes tels que le moteur les compte quand il commande : ceux de la famille configurée, sinon reconnue.
  const permis = c && c.famille ? modesPermisCha(c.famille, attrs) : famille ? modesPermisCha(famille, attrs) : [];
  const ouverte = !entite ? null : (faits.get(entite) || []).length > 0 ? true : suivis && suivis.has(entite) ? false : null;
  const sortie = {
    // Introuvable, son nom est l'entité que retient sa configuration, comme sur le serveur.
    cle, entite, nom: nomAppareil || attrs.friendly_name || entite || (c && c.entite) || null, famille, planning: !!(c && c.planning),
    modes: famille ? modesPermisCha(famille, attrs) : [], mode: null, applique: null, source: null, fin: null, puis: null, reprise: null,
    fenetre: reglageFenetre, fenetre_ouverte: ouverte,
    ouvrant_ouvert: entite && suivis && suivis.has(entite) ? suivis.get(entite) : null,
    fenetre_mode: sansEtat || reglageFenetre === 'rien' ? null : modeApplicableCha(reglageFenetre, permis),
    semaine: c ? c.semaine : null, temperatures: c ? c.temperatures : null, avertissements,
    // Le `switch` du programme de l'appareil, allumé, et les programmes d'ailleurs qui le commandent : la fiche les nomme.
    programme, concurrents,
    // Le décalage de son capteur (°C, 30/10) : l'écran montre et règle la consigne de la pièce.
    decalage: decalageCha(c),
    // Un poêle à granulés (ADR 0308) : le serveur le reconnaît à la plateforme de son intégration ; la démo, à son appareil.
    poele: !!entite && appareilChauffageDemo(entite) === 'poele',
    options: famille === 'fil_pilote' && entite ? optionsDuModuleCha(attrs.options) : null, jour: null,
  };
  if (!c) return sortie;
  const voulu = vouluCha(cle, c, entite, quand, faits);
  const r = repriseCha(cle);
  let fin = null;
  if (voulu.source === 'main') fin = (r && r.fin) || null;
  else if (voulu.fin) fin = isoCha(instantCha(voulu.fin[0], voulu.fin[1], quand));
  Object.assign(sortie, { mode: voulu.mode, applique: sansEtat ? null : modeApplicableCha(voulu.mode, permis), source: voulu.source, fin, puis: voulu.puis,
    reprise: r ? { ...r } : null });
  if (c.planning) sortie.jour = journeeCha(c.semaine, muraleCha(quand)[0]);
  return sortie;
}
/* Les bandes d'aujourd'hui, contiguës de 0 à 1440 en minutes murales
 * (`_journee`) : bornes à minuit et à chaque changement du jour, le mode de la
 * maison appliqué, sans reprise ni fenêtre ; deux voisines du même mode n'en
 * font qu'une ; une semaine sans aucun changement : []. */
function journeeCha(semaine, jour) {
  if (!changementEnCours(semaine, 0, 0)) return [];
  const liste = Array.isArray(semaine[JOURS[jour]]) ? semaine[JOURS[jour]] : [];
  const bornes = new Set([0]);
  liste.forEach(ch => { const mi = estObjetCha(ch) ? lireHeure(ch.h) : null; if (mi !== null) bornes.add(mi); });
  const debuts = [...bornes].sort((x, y) => x - y);
  const bandes = [];
  debuts.forEach((de, i) => {
    const a = i + 1 < debuts.length ? debuts[i + 1] : 1440;
    const mode = modeVoulu(semaine, CHA_.cfg.maison, null, false, jour, de).mode;
    if (bandes.length && bandes[bandes.length - 1].mode === mode) bandes[bandes.length - 1].a = a;
    else bandes.push({ de, a, mode });
  });
  return bandes;
}

/* ── Les commandes : `main`, `maison`, `config` (websocket_api.py) ── */
const invalideCha = (texte) => refusDemo('invalid_format', texte);
function mainCha(msg, ctx) {
  // Le schéma de la commande, comme voluptuous : `mode` parmi les six, `fin` parmi cinq.
  if (typeof msg.chauffage !== 'string' || !msg.chauffage || msg.chauffage.length > 128) throw invalideCha("expected str for dictionary value @ data['chauffage']");
  if ('mode' in msg && !MODES.includes(msg.mode)) throw invalideCha("value must be one of " + JSON.stringify(MODES) + " for dictionary value @ data['mode']");
  const temperature = 'temperature' in msg ? Number(msg.temperature) : null;
  if ('temperature' in msg && (msg.temperature === null || msg.temperature === '' || !Number.isFinite(temperature))) {
    throw invalideCha("expected float for dictionary value @ data['temperature']");
  }
  const fin = 'fin' in msg ? msg.fin : 'prochain';
  if (!['prochain', 'relance', 60, 120, 240].includes(fin)) throw invalideCha("no valid value for dictionary value @ data['fin']");
  const reprendre = 'reprendre' in msg ? msg.reprendre : false;
  if (typeof reprendre !== 'boolean') throw invalideCha("expected bool for dictionary value @ data['reprendre']");
  if (reprendre) rendreAuPlanningCha(msg.chauffage, ctx);
  else reprendreLaMainCha(msg.chauffage, 'mode' in msg ? msg.mode : null, temperature, fin, ctx);
}
/* Une reprise en main demandée à Loggia (`async_reprendre_la_main`) : un mode,
 * ou une consigne en °C pour un thermostat, jusqu'au prochain changement — ou
 * 1 h, 2 h, 4 h, ou jusqu'à relance. */
function reprendreLaMainCha(cle, mode, temperature, fin, ctx) {
  const c = chauffageCha(cle);
  if (!c) throw refusDemo('chauffage_inconnu', 'chauffage inconnu : ' + cle);
  if (!c.planning) throw refusDemo('chauffage_sans_planning', 'planning eteint pour ce chauffage : ' + cle);
  const entite = entiteCha(cle, c, ctx.states);
  if (!entite) throw refusDemo('chauffage_inconnu', 'chauffage introuvable : ' + cle);
  if (mode == null && temperature == null) throw invalideCha('un mode ou une temperature');
  if (mode != null && !modesPermisCha(c.famille, ctx.states[entite].attributes).includes(mode)) {
    throw refusDemo('chauffage_mode_inconnu', 'mode ' + mode + ' inconnu de ce chauffage : mode');
  }
  if (temperature != null) {
    if (c.famille !== 'thermostat') throw invalideCha('temperature : pour un thermostat seulement');
    if (temperature < 5 || temperature > 30) throw refusDemo('chauffage_temperature_hors_bornes', 'temperature hors bornes (5 a 30 °C) : temperature');
  }
  const quand = ctx.horloge();
  const instant = fin === 'prochain' ? finParDefautCha(c, quand) : fin === 'relance' ? null : new Date(quand.getTime() + fin * 60000);
  CHA_.reprises[cle] = nouvelleRepriseCha(mode, temperature, instant, quand, (ctx.utilisateur || {}).id);
  noterCha(ctx, { regle: 'main', quoi: 'reprise en main', cibles: [entite], n: 0, motif: motifFinCha(instant), detail: (ctx.utilisateur || {}).name || '' });
  evaluerCha(ctx, 'main');
}
/** « Reprendre le planning » (`async_rendre_au_planning`) : la reprise tombe, le planning s'applique. */
function rendreAuPlanningCha(cle, ctx) {
  const c = chauffageCha(cle);
  if (!c) throw refusDemo('chauffage_inconnu', 'chauffage inconnu : ' + cle);
  const entite = entiteCha(cle, c, ctx.states);
  if (repriseCha(cle)) {
    delete CHA_.reprises[cle];
    noterCha(ctx, { regle: 'main', quoi: 'reprendre le planning', cibles: entite ? [entite] : [], n: 0 });
  }
  evaluerCha(ctx, 'main');
}
/* Un jour seul (« 2026-10-20 », le champ date de l'écran) : minuit de ce jour
 * à l'heure de la maison — celle du navigateur, la démo n'a pas d'autre
 * fuseau (`_minuit_de_la_maison`). null pour un jour qui n'existe pas. */
const DATE_SEULE_CHA = /^\d{4}-\d{2}-\d{2}$/;
function minuitCha(jour) {
  const [an, mois, j] = jour.split('-').map(Number);
  const d = new Date(an, mois - 1, j);
  return d.getFullYear() === an && d.getMonth() === mois - 1 && d.getDate() === j ? d : null;
}
/* Le mode de la maison (`async_maison`, `poser_maison`) : Planning, Absence,
 * Vacances pour tous ; l'Été, y entrer comme en sortir, aux administrateurs.
 * Seules les Vacances ont une fin, à venir : le jour du retour, seul — minuit
 * de la maison —, ou un instant avec son décalage. */
function maisonCha(msg, ctx) {
  if (!possedeCha(MOTS_MAISON_CHA, msg.mode)) throw invalideCha("value must be one of ['absence', 'ete', 'planning', 'vacances'] for dictionary value @ data['mode']");
  if ('fin' in msg && msg.fin !== null && typeof msg.fin !== 'string') throw invalideCha("expected str for dictionary value @ data['fin']");
  const maison = CHA_.cfg.maison;
  if (!(ctx.utilisateur && ctx.utilisateur.is_admin) && (msg.mode === 'ete' || maison.mode === 'ete')) {
    throw refusDemo('not_admin', 'reglages reserves aux administrateurs Home Assistant : maison.ete');
  }
  const quand = ctx.horloge();
  const fin = 'fin' in msg ? msg.fin : null;
  let instant = null;
  if (fin !== null) {
    instant = DATE_SEULE_CHA.test(fin.trim()) ? minuitCha(fin.trim()) : lireInstantCha(fin);
    if (msg.mode !== 'vacances' || !instant || instant <= quand) throw refusDemo('chauffage_date_illisible', 'date illisible ou passee : maison.vacances_fin');
  }
  Object.assign(maison, { mode: msg.mode, vacances_fin: instant ? isoCha(instant) : null });
  noterCha(ctx, { regle: 'maison', quoi: MOTS_MAISON_CHA[msg.mode], n: 0, detail: (ctx.utilisateur || {}).name || '' });
  evaluerCha(ctx, 'maison');
}
/* `loggia/chauffage/config` (`async_enregistrer`) : administrateurs seulement,
 * d'un seul tenant — un refus n'écrit rien. Du simulé au réel, ou l'inverse,
 * on repart de ce que la maison EST ; un planning coupé emporte sa reprise. */
function configCha(msg, ctx) {
  if (!estObjetCha(msg.patch)) throw invalideCha("expected dict for dictionary value @ data['patch']");
  if (!(ctx.utilisateur && ctx.utilisateur.is_admin)) throw refusDemo('unauthorized', 'Unauthorized');
  const simulait = !!CHA_.cfg.simulation.actif;
  const { connus, index } = candidatsCha(ctx.states);
  /* Allumer le planning d'un appareil dont le programme tourne : deux chefs. Refusé en nommant ce programme, avec
   * le message du serveur ; un planning déjà allumé reste allumé (il le dit). */
  const demandes = estObjetCha(msg.patch.chauffages) ? msg.patch.chauffages : {};
  Object.keys(demandes).forEach((cle) => {
    if (!estObjetCha(demandes[cle]) || demandes[cle].planning !== true || (chauffageCha(cle) || {}).planning) return;
    const programme = programmeAllumeCha(ctx, index, connus.get(cle) || null);
    // Le message du serveur (`RefusNomme`) : le motif, puis ce qu'il nomme après les deux-points.
    if (programme) throw refusDemo('chauffage_programme_appareil', ["le programme de l'appareil est allume", programme, programme].join(' : '));
    const [premier] = concurrentsCha(ctx, index, (connus.get(cle) || {}).entite);
    if (premier) throw refusDemo('chauffage_programme_concurrent', ['un autre programme le commande', premier.nom, premier.entite || premier.type].join(' : '));
  });
  const cfg = copieCha(CHA_.cfg);
  poserPatchCha(cfg, msg.patch, connus);
  CHA_.cfg = cfg;
  if (!!cfg.simulation.actif !== simulait) Object.assign(CHA_, { reprises: {}, notes: {}, vus: {} });
  Object.keys(CHA_.reprises).forEach(cle => { const c = chauffageCha(cle); if (!c || !c.planning) delete CHA_.reprises[cle]; });
  evaluerCha(ctx, 'reglage');
  return copieCha(CHA_.cfg);
}
/** Le patch, posé sur `cfg` — ou un refus qui NOMME la clé (`poser_patch`). */
function poserPatchCha(cfg, patch, connus) {
  const inconnues = Object.keys(patch).filter(k => !['chauffages', 'maison', 'simulation', 'eau_chaude'].includes(k)).sort();
  if (inconnues.length) throw invalideCha('cle inconnue : ' + inconnues.join(', '));
  const chauffages = 'chauffages' in patch ? patch.chauffages : {};
  if (!estObjetCha(chauffages)) throw invalideCha('chauffages : un objet par chauffage');
  Object.keys(chauffages).forEach(cle => {
    if (chauffages[cle] === null) { delete cfg.chauffages[cle]; return; }
    const connu = connus.get(cle) || null;
    let actuel = possedeCha(cfg.chauffages, cle) ? cfg.chauffages[cle] : null;
    if (!actuel && !connu) throw refusDemo('chauffage_inconnu', 'chauffage inconnu : ' + cle);
    if (!actuel) actuel = chauffageDefautCha(connu.entite, connu.famille, connu.permis);
    else if (connu) actuel = { ...actuel, entite: connu.entite, famille: connu.famille };
    cfg.chauffages[cle] = validerChauffageCha(chauffages[cle], actuel, connu ? connu.permis : null);
  });
  if (Object.keys(cfg.chauffages).length > MAX_CHAUFFAGES_CHA) throw refusDemo('chauffage_trop_de_chauffages', 'trop de chauffages, au plus : ' + MAX_CHAUFFAGES_CHA);
  const maison = 'maison' in patch ? patch.maison : {};
  if (!estObjetCha(maison)) throw invalideCha('maison : un objet');
  Object.keys(maison).forEach(cle => {
    if (cle !== 'absence' && cle !== 'vacances') throw invalideCha('maison.' + cle + ' : le mode de la maison passe par loggia/chauffage/maison');
    if (!MODES.includes(maison[cle])) throw refusDemo('chauffage_mode_inconnu', 'mode ' + maison[cle] + ' inconnu : maison.' + cle);
    cfg.maison[cle] = maison[cle];
  });
  if ('simulation' in patch) {
    if (!estObjetCha(patch.simulation) || typeof patch.simulation.actif !== 'boolean') throw invalideCha('simulation : {actif: vrai ou faux}');
    cfg.simulation = { actif: patch.simulation.actif };
  }
  if ('eau_chaude' in patch) {
    const e = patch.eau_chaude;
    if (!estObjetCha(e) || Object.keys(e).join(',') !== 'absence' || typeof e.absence !== 'boolean') throw invalideCha('eau_chaude : {absence: vrai ou faux}');
    cfg.eau_chaude = { absence: e.absence };
  }
}
/** Un chauffage modifié : `planning`, `semaine`, `temperatures`, `fenetre`, `decalage` (`valider_chauffage`). */
function validerChauffageCha(brut, actuel, permis) {
  if (!estObjetCha(brut)) throw invalideCha('chauffage : un objet');
  const inconnues = Object.keys(brut).filter(k => !['planning', 'semaine', 'temperatures', 'fenetre', 'decalage'].includes(k)).sort();
  if (inconnues.length) throw invalideCha('champ inconnu : ' + inconnues.join(', '));
  const neuf = copieCha(actuel);
  if ('planning' in brut) {
    if (typeof brut.planning !== 'boolean') throw invalideCha('planning : vrai ou faux');
    neuf.planning = brut.planning;
  }
  if ('semaine' in brut) neuf.semaine = validerSemaineCha(brut.semaine, permis);
  if ('temperatures' in brut) neuf.temperatures = validerTemperaturesCha(brut.temperatures, neuf.temperatures);
  if ('fenetre' in brut) {
    if (!['arret', 'eco', 'rien'].includes(brut.fenetre)) throw invalideCha('fenetre : arret, eco ou rien');
    if (brut.fenetre === 'eco' && permis && !permis.includes('eco')) throw refusDemo('chauffage_mode_inconnu', 'mode eco inconnu de ce chauffage : fenetre');
    neuf.fenetre = brut.fenetre;
  }
  if ('decalage' in brut) {
    // Un thermostat seulement, de −5 à +5 °C au demi-degré ; 0 le retire (30/10).
    const v = brut.decalage;
    if (neuf.famille !== 'thermostat') throw invalideCha('decalage : un thermostat seulement');
    if (typeof v !== 'number' || !Number.isFinite(v) || v < -5 || v > 5) throw refusDemo('chauffage_decalage_hors_bornes', ['decalage hors bornes (-5 a +5 °C)', 'decalage'].join(' : '));
    const r = Math.round(v * 2) / 2 || 0;
    if (r) neuf.decalage = r;
    else delete neuf.decalage;
  }
  return neuf;
}
/* La semaine que l'écran envoie (`valider_semaine`) : chaque jour trié, au
 * premier défaut un refus qui nomme sa clé — « jeu[2].h », « jeu » —, et
 * jamais une semaine sans aucun changement. */
function validerSemaineCha(brut, permis) {
  if (!estObjetCha(brut)) throw invalideCha('semaine : un objet par jour');
  const inconnus = Object.keys(brut).filter(k => !JOURS.includes(k)).sort();
  if (inconnus.length) throw invalideCha('jour inconnu : ' + inconnus.join(', '));
  const semaine = {};
  JOURS.forEach(jour => {
    const liste = possedeCha(brut, jour) ? brut[jour] : [];
    if (!Array.isArray(liste)) throw invalideCha(jour + ' : une liste de changements');
    if (liste.length > MAX_CHANGEMENTS_CHA) throw refusDemo('chauffage_trop_de_changements', 'plus de ' + MAX_CHANGEMENTS_CHA + ' changements ce jour : ' + jour);
    const vus = new Map();
    liste.forEach((c, i) => {
      if (!estObjetCha(c)) throw invalideCha(jour + '[' + i + '] : un changement {h, mode}');
      const minute = lireHeure(c.h);
      if (minute === null) throw refusDemo('chauffage_heure_illisible', 'heure illisible : ' + jour + '[' + i + '].h');
      if (!MODES.includes(c.mode) || (permis && !permis.includes(c.mode))) {
        throw refusDemo('chauffage_mode_inconnu', 'mode ' + c.mode + ' inconnu de ce chauffage : ' + jour + '[' + i + '].mode');
      }
      if (vus.has(minute)) throw refusDemo('chauffage_heure_en_double', 'deux changements a la meme heure : ' + jour + '[' + i + '].h');
      vus.set(minute, c.mode);
    });
    semaine[jour] = [...vus.keys()].sort((x, y) => x - y).map(mi => ({ h: ecrireHeure(mi), mode: vus.get(mi) }));
  });
  if (!JOURS.some(j => semaine[j].length)) throw refusDemo('chauffage_semaine_vide', 'planning sans aucun changement : semaine');
  return semaine;
}
// `round` de Python arrondit au pair : 20,25 °C donne 20, pas 20,5.
const auDemiCha = (v) => {
  const x = v * 2, f = Math.floor(x), d = x - f;
  return (d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1)) / 2;
};
/* Les consignes d'un thermostat (`valider_temperatures`), en °C, de 5 à 30, au
 * demi-degré, dans l'ordre du froid au chaud : hors_gel < eco <= confort. Le
 * refus nomme celle qu'on vient de changer ; les deux, ou aucune : Éco. */
function validerTemperaturesCha(brut, actuelles) {
  if (!estObjetCha(brut)) throw invalideCha('temperatures : un objet {confort, eco, hors_gel}');
  const t = { ...actuelles };
  Object.keys(brut).forEach(cle => {
    if (!possedeCha(TEMPERATURES_CHA, cle)) throw invalideCha('temperature inconnue : ' + cle);
    const v = brut[cle];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 5 || v > 30) {
      throw refusDemo('chauffage_temperature_hors_bornes', 'temperature hors bornes (5 a 30 °C) : temperatures.' + cle);
    }
    t[cle] = auDemiCha(v);
  });
  const fautive = cleEnDesordreCha(t, Object.keys(brut));
  if (fautive) throw refusDemo('chauffage_temperatures_desordre', 'temperatures en desordre (hors_gel < eco <= confort) : temperatures.' + fautive);
  return t;
}
function cleEnDesordreCha(t, touchees) {
  let enCause = null;
  if (t.hors_gel >= t.eco) enCause = ['hors_gel', 'eco'];
  else if (t.eco > t.confort) enCause = ['eco', 'confort'];
  if (!enCause) return null;
  const changees = enCause.filter(k => touchees.includes(k));
  return changees.length === 1 ? changees[0] : 'eco';
}

/* ── Les montées en température (`async_montees`) : inventées pour les deux
 * radiateurs au planning, posées sur l'heure de la démo. Un thermostat se
 * mesure lui-même et n'a encore rien de mesuré ; le reste n'a pas de sonde. ── */
const MONTEES_DEMO_CHA = [[0, 6, 0, 17.1, 1.0, 59], [1, 20, 30, 17.8, 1.4, 120], [1, 7, 30, 16.6, 1.3, 90], [2, 20, 30, 17.9, 0.7, 120], [2, 7, 0, 17.2, 1.2, 90]];
function monteesCha(msg, ctx) {
  const quand = ctx.horloge();
  const module = MODULES_CHA.find(x => x.select === msg.chauffage);
  const sonde = module ? 'sensor.' + module.appareil.replace('radiateur_', '') + '_temperature' : null;
  const lue = sonde ? ctx.states[sonde] : null;
  const propre = String(msg.chauffage).indexOf('climate.') === 0 && ctx.states[msg.chauffage] ? msg.chauffage : null;
  const choisie = lue ? sonde : propre;
  const etat = choisie ? ctx.states[choisie] : null;
  const montees = !lue ? [] : MONTEES_DEMO_CHA.map(([n, h, mi, t0, gain, duree]) => ({
    debut: isoCha(new Date(quand.getFullYear(), quand.getMonth(), quand.getDate() - n, h, mi)), de: 'eco', a: 'confort_1', t0, gain, duree,
    pour_un_degre: gain >= 1 ? Math.round(duree / gain) : null, ext: 7.2,
  }));
  return copieCha({ chauffage: msg.chauffage, sonde: choisie, nom_sonde: etat ? (etat.attributes || {}).friendly_name || choisie : null,
    montees, rythme: montees.length ? 0.9 : null, nombre: montees.length, aujourdhui: isoCha(quand).slice(0, 10) });
}

/* ── Le bouchon : ce que `callWS` passe au moteur ── */
/* Les champs que chaque commande accepte, `id` compris : le schéma de Home
 * Assistant refuse tout autre champ (« extra keys not allowed »). */
const CHAMPS_CHA = {
  'loggia/chauffage/etat': ['type', 'id'],
  'loggia/chauffage/main': ['type', 'id', 'chauffage', 'mode', 'temperature', 'fin', 'reprendre'],
  'loggia/chauffage/maison': ['type', 'id', 'mode', 'fin'],
  'loggia/chauffage/config': ['type', 'id', 'patch'],
  'loggia/chauffage/montees': ['type', 'id', 'chauffage'],
};
/**
 * La réponse du faux moteur à une commande du chauffage — une promesse, qui
 * rejette comme Home Assistant (`code`, `message`) —, ou null si `envoye`
 * n'en est pas une. `ctx` : `{ states, horloge, ecrire, utilisateur }`.
 */
function repondreChauffageDemo(envoye, ctx) {
  if (!estObjetCha(envoye) || !possedeCha(CHAMPS_CHA, envoye.type)) return null;
  try {
    const msg = copieCha(envoye);   // ce qui part par le fil : un champ `undefined` n'arrive pas
    if (!CHA_) demarrerChauffageDemo(ctx.states, ctx.horloge, ctx.ecrire);
    const etranger = Object.keys(msg).find(k => !CHAMPS_CHA[msg.type].includes(k));
    if (etranger) throw invalideCha("extra keys not allowed @ data['" + etranger + "']");
    if (msg.type === 'loggia/chauffage/montees') return Promise.resolve(monteesCha(msg, ctx));
    if (msg.type === 'loggia/chauffage/config') {
      const config = configCha(msg, ctx);
      return Promise.resolve({ config, etat: etatCha(ctx) });
    }
    if (msg.type === 'loggia/chauffage/main') mainCha(msg, ctx);
    else if (msg.type === 'loggia/chauffage/maison') maisonCha(msg, ctx);
    return Promise.resolve(etatCha(ctx));
  } catch (e) {
    return Promise.reject(e);
  }
}
/* `select.select_option` sur un module : l'état prend l'option si le module la
 * propose — Home Assistant refuse toute autre graphie —, puis le moteur y lit
 * un éventuel geste fait ailleurs. */
function choisirOptionChauffageDemo(ctx, id, option) {
  const st = ctx.states[id];
  const options = (st && st.attributes && st.attributes.options) || [];
  if (!st || options.indexOf(option) < 0) {
    return Promise.reject(Object.assign(new Error('Option ' + option + ' is not valid for entity ' + id), { code: 'service_validation_error' }));
  }
  ctx.ecrire(id, option);
  evaluerChauffageDemo(ctx);
  return Promise.resolve();
}
const evaluerChauffageDemo = (ctx) => { if (CHA_) evaluerCha(ctx, 'geste'); };
/** Écrire dans les états sans passer par l'écran (la maison n'est pas encore montée, ou un test). */
const ecrireDansEtatsCha = (states) => (id, etat, attributs) => {
  const cur = states[id];
  if (!cur) return;
  states[id] = { ...cur, state: etat != null ? String(etat) : cur.state, attributes: { ...cur.attributes, ...(attributs || {}) },
    last_changed: maintenant(), last_updated: maintenant() };
};
/* La maison montée (`_async_demarrer`, puis le rattrapage) : la configuration
 * de départ, les appareils réglés sur ce qui est en vigueur — sans un mot au
 * journal, ils y sont déjà —, et le journal des dernières vingt-quatre heures. */
function demarrerChauffageDemo(states, horloge, ecrire = ecrireDansEtatsCha(states)) {
  CHA_ = { cfg: configDepartCha(), reprises: {}, journal: [], vus: {}, notes: {} };
  evaluerCha({ states, horloge, ecrire, utilisateur: null, silencieux: true }, 'redemarrage');
  CHA_.journal = journalDepartCha(states, horloge());
}
/* Ce que le moteur a écrit ces dernières vingt-quatre heures : chaque
 * changement EFFECTIF du planning des modules, et la fenêtre de la chambre,
 * ouverte depuis vingt-cinq minutes — depuis, c'est elle qui tient le
 * radiateur. Les mots sont ceux du serveur, rien n'est traduit ici. */
function journalDepartCha(states, quand) {
  const { connus, index } = candidatsCha(states);
  const faits = fenetresCha(states, connus, index);
  const veille = quand.getTime() - 24 * 3600000;
  const ligne = (t, regle, quoi, entite, motif) => ligneJournal({ ts: t / 1000, module: 'chauffage', regle, quoi, cibles: [entite], n: 1,
    motif, detail: '', simule: false });
  const lignes = [];
  Object.keys(CHA_.cfg.chauffages).forEach(cle => {
    const c = CHA_.cfg.chauffages[cle];
    if (!c.planning) return;
    const ouverte = new Date(quand.getTime() - 25 * 60000);
    const coupe = (faits.get(c.entite) || []).length > 0
      ? modeVoulu(c.semaine, CHA_.cfg.maison, null, true, ...muraleCha(ouverte), c.fenetre) : null;
    const limite = coupe && coupe.source === 'fenetre' ? ouverte.getTime() : quand.getTime();
    [-1, 0].forEach(decale => {
      const jourJ = new Date(quand.getFullYear(), quand.getMonth(), quand.getDate() + decale);
      const j = (jourJ.getDay() + 6) % 7;
      (c.semaine[JOURS[j]] || []).forEach(ch => {
        const mi = lireHeure(ch.h);
        const t = mi === null ? NaN : new Date(jourJ.getFullYear(), jourJ.getMonth(), jourJ.getDate(), Math.floor(mi / 60), mi % 60).getTime();
        if (!(t > veille && t <= limite)) return;
        // Un changement qui remet le mode déjà en cours n'est pas un ordre.
        const avant = changementEnCours(c.semaine, mi === 0 ? (j + 6) % 7 : j, mi === 0 ? 1439 : mi - 1);
        if (avant && avant[2] !== ch.mode) lignes.push(ligne(t, 'planning', MOTS_CHA[ch.mode], c.entite, [['planning {heure}', { heure: ecrireHeure(mi) }]]));
      });
    });
    if (limite !== quand.getTime()) lignes.push(ligne(limite, 'fenetre', MOTS_CHA[coupe.mode], c.entite, faits.get(c.entite).slice().sort().join(', ')));
  });
  return lignes.sort((x, y) => y.ts - x.ts);
}

/* La maison du chauffage, bâtie comme `installerDemo` la bâtit — sans document
 * ni magasin, l'heure figée si on le demande. Exporté pour
 * `tests/demo_chauffage.test.mjs` : `ws` passe par le même bouchon que
 * `callWS`, `option` par le même chemin que `select.select_option`. */
export function maisonChauffageDemo({ admin = true, quand = null } = {}) {
  let heure = quand ? new Date(quand) : new Date();
  const horloge = () => new Date(heure.getTime());
  const states = etatsInitiaux();
  const ecrire = ecrireDansEtatsCha(states);
  demarrerChauffageDemo(states, horloge, ecrire);
  const contexte = (estAdmin) => ({ states, horloge, ecrire, utilisateur: { id: 'demo', name: 'Démo', is_admin: estAdmin } });
  return {
    states,
    index: indexDemo(states),
    regler: (t) => { heure = new Date(t); },
    ws: (msg, { admin: estAdmin = admin } = {}) => repondreChauffageDemo({ ...msg, id: ++numeroMessageDemo }, contexte(estAdmin))
      || Promise.reject(new Error('démonstration : pas de composant serveur')),
    option: (id, option) => choisirOptionChauffageDemo(contexte(admin), id, option),
    regles: () => reglesDemo(states),
    /* La règle des fenêtres de la démo, par le même chemin que `loggia/fenetres/config`
     * (`fenetresPatch`) : ce que le moteur en lit (`fenetres_observe`, `ouvrant_ouvert`).
     * Une seule par onglet, comme `callWS` la tient : un test qui la change la remet. */
    fenetres: (patch) => fenetresPatch(patch),
  };
}

/* Un `climate` de la démo après un service (relecture de la partie B) — la
 * climatisation du bureau surtout, qui sait chauffer, refroidir, sécher et
 * ventiler :
 *  - en `heat_cool`, plus de consigne unique (`temperature` à null) mais une
 *    plage, 20 / 24 ; la consigne d'avant (`gardees`, par entité) revient à
 *    la sortie — à défaut, le milieu de la plage, au demi-degré ;
 *  - `hvac_action` se LIT sur la pièce, comme un vrai appareil : `heating`
 *    sous la consigne (ou la borne basse) de plus de 0,3° dans un mode qui
 *    chauffe, `cooling` au-dessus (ou de la borne haute) de plus de 0,3° dans
 *    un mode qui refroidit, `idle` sinon ; `drying`, `fan`, `off` pour leurs
 *    modes. Une climatisation en Auto à 23,5° pour 22° refroidit : plus de
 *    « Chauffe » orange.
 * Rend `{ etat, attributs }` pour `toucher` (`etat` null : il ne change pas),
 * ou null — un service qu'elle ne connaît pas, une entité absente. Exportée
 * pour tests/demo_chauffage.test.mjs. */
const PLAGE_DEMO = [20, 24];
const ECART_ACTION_DEMO = 0.3;
function actionClimatDemo(mode, a) {
  if (mode === 'off') return 'off';
  if (mode === 'dry') return 'drying';
  if (mode === 'fan_only') return 'fan';
  const piece = typeof a.current_temperature === 'number' ? a.current_temperature : null;
  if (piece === null) return 'idle';
  const plage = mode === 'heat_cool';
  const bas = plage ? a.target_temp_low : a.temperature;
  const haut = plage ? a.target_temp_high : a.temperature;
  if (['heat', 'heat_cool', 'auto'].includes(mode) && typeof bas === 'number' && piece < bas - ECART_ACTION_DEMO) return 'heating';
  if (['cool', 'heat_cool', 'auto'].includes(mode) && typeof haut === 'number' && piece > haut + ECART_ACTION_DEMO) return 'cooling';
  return 'idle';
}
export function climatApresServiceDemo(id, courant, service, data, gardees) {
  if (!courant) return null;
  const a = courant.attributes || {};
  const d = data || {};
  let etat = null;
  let attributs;
  if (service === 'set_hvac_mode') {
    etat = String(d.hvac_mode);
    attributs = {};
    if (etat === 'heat_cool' && courant.state !== 'heat_cool') {
      gardees.set(id, a.temperature);
      attributs = { temperature: null, target_temp_low: PLAGE_DEMO[0], target_temp_high: PLAGE_DEMO[1] };
    } else if (etat !== 'heat_cool' && courant.state === 'heat_cool') {
      const milieu = typeof a.target_temp_low === 'number' && typeof a.target_temp_high === 'number' ? Math.round(a.target_temp_low + a.target_temp_high) / 2 : null;
      attributs = { temperature: typeof gardees.get(id) === 'number' ? gardees.get(id) : milieu, target_temp_low: null, target_temp_high: null };
      gardees.delete(id);
    }
  } else if (service === 'set_temperature') {
    attributs = d.target_temp_low != null ? { target_temp_low: d.target_temp_low, target_temp_high: d.target_temp_high } : { temperature: d.temperature };
  } else if (service === 'set_preset_mode') {
    attributs = { preset_mode: d.preset_mode };
  } else return null;
  attributs.hvac_action = actionClimatDemo(etat != null ? etat : courant.state, { ...a, ...attributs });
  return { etat, attributs };
}

/* Deux agendas, pas un : le choix des agendas et la mention du calendrier
 * sous chaque evenement n apparaissent qu a partir de deux. */
/* L'arbre que la demonstration fait parcourir. Les radios viennent en
 * premier : c'est ce qu'une maison lance le plus souvent, et c'est ce que
 * `radio_browser` expose sur une vraie installation. */
/* Le compte Spotify de la démo (ADR 0344) : la racine, puis « Playlists » — les identifiants ont la forme de l'intégration
 * officielle (`spotify://<entrée>/…`), et chaque playlist porte son URI. Pas de pochette : la démo ne va rien chercher dehors. */
const PLAYLISTS_SPOTIFY_DEMO = [['Ma playlist', '1dXkQc3mOvD0nJpSk2Lb4M'], ['Dîner au calme', '4aQqG0r9Xg2wS7LpT1nVbE'], ['Footing', '6mHqR2Zt8KcYw3fNvJ0pLd'], ['Voiture', '2tVb9LxQe7RkPz4HwM1sGa'], ['Sieste', '0pLs5YdW3vQx8NcTr6KjHb']];
function parcoursSpotifyDemo(cid) {
  if (!cid) {
    return { title: 'Spotify', children: [
      { title: 'Playlists', media_content_id: 'spotify://demo/current_user_playlists', media_content_type: 'spotify://current_user_playlists', media_class: 'directory', can_expand: true, can_play: false },
      { title: 'Artists', media_content_id: 'spotify://demo/current_user_followed_artists', media_content_type: 'spotify://current_user_followed_artists', media_class: 'directory', can_expand: true, can_play: false },
    ] };
  }
  if (/current_user_playlists$/.test(cid)) {
    return { title: 'Playlists', children: PLAYLISTS_SPOTIFY_DEMO.map(([title, id]) => ({ title, media_content_id: 'spotify://demo/spotify:playlist:' + id, media_content_type: 'spotify://playlist', media_class: 'playlist', can_expand: true, can_play: true, thumbnail: null })) };
  }
  return { title: 'Spotify', children: [] };
}
function parcoursDemo(cid) {
  const dossier = (title, id) => ({ title, media_content_id: id, media_content_type: 'directory', media_class: 'directory', can_expand: true, can_play: false });
  const piste = (title, id, cls) => ({ title, media_content_id: id, media_content_type: 'music', media_class: cls || 'music', can_expand: false, can_play: true });
  if (!cid) {
    return { title: 'Sources', children: [
      dossier('Radios', 'demo://radios'),
      dossier('Musique locale', 'demo://musique'),
      dossier('Podcasts', 'demo://podcasts'),
    ] };
  }
  if (cid === 'demo://radios') {
    return { title: 'Radios', children: [
      piste('FIP', 'demo://radio/fip', 'channel'),
      piste('France Inter', 'demo://radio/inter', 'channel'),
      piste('Radio Classique', 'demo://radio/classique', 'channel'),
      piste('Nova', 'demo://radio/nova', 'channel'),
    ] };
  }
  if (cid === 'demo://musique') {
    return { title: 'Musique locale', children: [
      dossier('Debussy', 'demo://musique/debussy'),
      piste('Gymnopedie n1', 'demo://musique/gymnopedie', 'music'),
    ] };
  }
  if (cid === 'demo://musique/debussy') {
    return { title: 'Debussy', children: [
      piste('Clair de Lune', 'demo://musique/clair', 'music'),
      piste('Arabesque n1', 'demo://musique/arabesque', 'music'),
    ] };
  }
  // Un dossier qui existe mais ne contient rien : l'ecran vide se distingue
  // d'une erreur, et le navigateur doit le dire.
  return { title: 'Podcasts', children: [] };
}

/* Ce que la demo retient des gestes faits sur l'agenda.
 *
 * Sans cette memoire, supprimer un rendez-vous ne se voyait pas : la liste
 * se reconstruit a chaque lecture, l'evenement revenait aussitot, et la
 * demonstration montrait un geste sans effet — exactement le defaut que le
 * reste du dashboard s'emploie a eviter. */
const calSupprimes = new Set();
const calModifies = new Map();
// Les rendez-vous crees par WebSocket (qui se repetent) : l'agenda les relit avec les autres.
const calCrees = [];

/* Les taches cochees dans la demo : `todo.update_item` les y range, et
 * `todo.get_items` ne les rend plus — sans quoi cocher ne ferait rien a
 * l'ecran, ce qui est justement le geste a montrer. */
/* Le carnet des remplacements (lot J, ADR 0412, K18), comme `remplacements.py` : trois cents lignes au plus, la plus récente d'abord,
 * jamais de bouton pressé. Deux lignes d'avant, pour que l'historique se montre : une brosse notée SANS bouton de remise à zéro (le
 * compteur reste à remettre dans l'application de l'appareil), un déshydratant remis à zéro depuis Loggia. */
const remplacementsDemo = [
  { t: Date.now() / 1000 - 40 * 86400, piece: 'sensor.aspirateur_brosse_principale', nom: 'Aspirateur Brosse principale', remise: false },
  { t: Date.now() / 1000 - 20 * 86400, piece: 'sensor.granary_remaining_desiccant', nom: 'Déshydratant', remise: true },
];
const remplacementsVue = (pieces) => ({ lignes: remplacementsDemo.filter(l => !Array.isArray(pieces) || pieces.indexOf(l.piece) >= 0).slice().reverse().map(l => ({ ...l })) });
const todoFaits = new Set(['d8']);
const todoAjoutes = [];
// Ce que les gestes de la feuille d'un article changent (ADR 0401) : un nouveau nom, des détails, une échéance, une suppression.
const todoModifs = new Map();
const todoSupprimes = new Set();
/* Les tâches qui reviennent (ADR 0401, M15) : la fréquence tenue au serveur, `{ liste: { uid: { n, unite } } }`. Une
 * cafetière à détartrer (loin), des détecteurs de fumée à tester (dans neuf jours : « bientôt »). */
const recDemo = { 'todo.maison': { r1: { n: 2, unite: 'mois' }, r2: { n: 6, unite: 'mois' } } };
// Le jour + la fréquence, la fin de mois ramenée au dernier jour — comme `recurrences.py`.
function recSuivante(n, unite) {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  if (unite === 'semaines') d.setDate(d.getDate() + 7 * n);
  else {
    const m = unite === 'ans' ? 12 * n : n, jour = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + m);
    d.setDate(Math.min(jour, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// Les abonnements `todo/item/subscribe` : chaque geste les relance, comme Home Assistant pousse le contenu d'une liste.
const todoAbonnes = new Map();

function todosDemo(id) {
  /* `due` est une heure LOCALE sans fuseau : `toISOString()` rendrait de
   * l'UTC, et une tache de 9 h s'afficherait a 7 h en France. */
  const p2 = (x) => String(x).padStart(2, '0');
  const local = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const h = (n, hh, mm) => { const d = new Date(Date.now() + n * 864e5); d.setHours(hh, mm || 0, 0, 0); return local(d) + 'T' + p2(hh) + ':' + p2(mm || 0) + ':00'; };
  const j = (n) => local(new Date(Date.now() + n * 864e5));
  const T = {
    'todo.maison': [
      /* Une tache dont l'heure est PASSEE : « En retard », en rouge. C'est
       * l'etat que la maquette montre, et il ne se verrait jamais avec des
       * heures toutes a venir. */
      { uid: 'd1', summary: etiquette('Fermer les volets du bureau'), status: 'needs_action', due: h(-1, 21) },
      // En retard de plusieurs jours (lot J, K2) : « depuis 3 jours ». La veille au soir (d1) dit « depuis hier ».
      { uid: 'd9', summary: etiquette('Rapporter les livres'), status: 'needs_action', due: j(-3) },
      { uid: 'd2', summary: etiquette('Arroser les plantes'), status: 'needs_action', due: h(0, 18) },
      { uid: 'd3', summary: etiquette('Sortir le linge'), status: 'needs_action', due: j(2) },
      // Demain : l'onglet garde de quoi se montrer depuis que les croquettes sont des courses (ADR 0315).
      { uid: 'd7', summary: etiquette('Rappeler le garage'), status: 'needs_action', due: h(1, 10) },
      // Deux tâches qui reviennent (ADR 0401, M15) : la seconde est « bientôt » (dans 14 jours ou moins).
      { uid: 'r1', summary: etiquette('Détartrer la cafetière'), status: 'needs_action', due: j(45) },
      { uid: 'r2', summary: etiquette('Tester les détecteurs de fumée'), status: 'needs_action', due: j(9) },
    ],
    /* Une liste de courses (`shopping_list`, ADR 0315) : ses articles n'ont pas de date. */
    'todo.courses': [
      // Une quantité courte (une pastille à droite), une note plus longue (sous le nom) et un article déjà acheté (ADR 0401).
      { uid: 'd4', summary: etiquette('Croquettes du chat'), status: 'needs_action', due: null, description: '2 kg' },
      { uid: 'd5', summary: etiquette('Ampoules'), status: 'needs_action', due: null, description: etiquette('Blanc chaud, culot E27') },
      { uid: 'd8', summary: etiquette('Lait'), status: 'completed' },
    ],
    'todo.partagee': [
      { uid: 'd6', summary: etiquette('Prendre les médicaments'), status: 'needs_action', due: h(0, 20) },
      // Une liste en lecture seule, en retard de deux jours : la ligne le dit, sans case à cocher.
      { uid: 'd10', summary: etiquette('Payer la cantine'), status: 'needs_action', due: j(-2) },
    ],
  };
  const base = (T[id] || []).concat(todoAjoutes.filter(t => t.liste === id).map(t => t.item));
  return base.filter(t => !todoSupprimes.has(t.uid))
    .map(t => ({ ...t, ...(todoModifs.get(t.uid) || null), status: todoFaits.has(t.uid) ? 'completed' : 'needs_action' }));
}
// Ce qu'il reste à faire : le compte de l'entité, et ce que `todo.get_items` rend sans autre précision.
const todosAFaire = (id) => todosDemo(id).filter(t => t.status === 'needs_action');
const diffuserTodos = (id) => (todoAbonnes.get(id) || new Set()).forEach(cb => cb({ items: todosDemo(id) }));

function calendrierDemo(id) {
  /* Une journee entiere se dit en date LOCALE : `toISOString()` rend de l'UTC,
   * et apres 22 h en France « demain » redevenait aujourd'hui — la collecte du
   * lendemain s'affichait « a sortir ce matin ». Les rendez-vous a l'heure,
   * eux, partent bien en ISO : c'est un INSTANT, pas un jour. */
  const p2 = (x) => String(x).padStart(2, '0');
  const j = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const h = (n, hh) => { const d = new Date(Date.now() + n * 864e5); d.setHours(hh, 0, 0, 0); return d.toISOString(); };
  // Avec les MINUTES : un poste de nuit ne commence pas a l'heure pile.
  const hm = (n, hh, mm) => { const d = new Date(Date.now() + n * 864e5); d.setHours(hh, mm, 0, 0); return d.toISOString(); };
  const vivants = (l) => l.concat(calCrees.filter(c => c.cal === id).map(c => c.ev))
    .filter(e => !calSupprimes.has(e.uid))
    .map(e => (calModifies.has(e.uid) ? { ...e, ...calModifies.get(e.uid) } : e));
  /* Une collecte DEMAIN : c'est la veille au soir que le bandeau se montre,
   * et c'est donc le seul etat ou on le voit. */
  if (id === 'calendar.collectes') return vivants([
    { uid: 'demo-recy', summary: etiquette('Recyclables'), start: { date: j(1) }, end: { date: j(2) } },
    { uid: 'demo-verre', summary: etiquette('Verre'), start: { date: j(4) }, end: { date: j(5) } },
    { uid: 'demo-ordures', summary: etiquette('Ordures ménagères'), start: { date: j(5) }, end: { date: j(6) } },
  ]);
  /* Les rendez-vous passent par la table des noms (audit du 03/10), comme les
   * collectes juste au-dessus : l'agenda d'une démo polonaise annonçait
   * « Café avec Sam » et « Contrôle chaudière ». */
  if (id === 'calendar.travail') return vivants([
    { uid: 'demo-equipe', summary: etiquette('Point d’équipe'), start: { dateTime: h(1, 9) }, end: { dateTime: h(1, 10) } },
    { uid: 'demo-livrable', summary: etiquette('Livrable client'), start: { dateTime: h(3, 17) }, end: { dateTime: h(3, 18) } },
    /* UN POSTE DE NUIT (08/10), qui franchit minuit. La demonstration n'en
     * avait aucun : elle ne pouvait donc pas montrer qu'un tel rendez-vous se
     * reduisait a un rectangle de 30 px le soir et n'existait pas le
     * lendemain matin. Il doit courir de son debut jusqu'au bas de la
     * journee, et reprendre en haut de la suivante. */
    { uid: 'demo-nuit', summary: etiquette('Poste de nuit'), start: { dateTime: hm(0, 21, 30) }, end: { dateTime: hm(1, 5, 39) } },
  ]);
  /* L'AGENDA VIDE (08/10) : il doit l'etre vraiment, sinon la demonstration
   * ne montre pas le cas qu'elle est la pour montrer — un agenda sans aucun
   * rendez-vous, qui doit quand meme figurer dans « Mes agendas ». */
  if (id === 'calendar.anniversaires') return [];
  // Les jours fériés (lot E, ADR 0407, C8), et les vacances de la variante `demain=vacances` : retour dans 7 jours.
  if (id === 'calendar.jours_feries') return feriesDemo();
  if (id === 'calendar.vacances_scolaires') return [{ uid: 'demo-vacances', summary: etiquette('Vacances scolaires'), start: { date: j(-2) }, end: { date: j(7) } }];
  return vivants([
    { uid: 'demo-poubelles', summary: etiquette('Ramassage des poubelles'), start: { date: j(1) }, end: { date: j(2) } },
    { uid: 'demo-cafe', summary: etiquette('Café avec Sam'), start: { dateTime: h(2, 10) }, end: { dateTime: h(2, 11) } },
    { uid: 'demo-chaudiere', summary: etiquette('Contrôle chaudière'), start: { dateTime: h(4, 14) }, end: { dateTime: h(4, 15) } },
    // Un rendez-vous AUJOURD'HUI et une journee a deux : sans eux, deux etats
    // du calendrier ne se voyaient nulle part — le halo du jour courant et
    // l'anneau epaissi d'une journee chargee.
    // Une journée entière APRÈS la semaine : la ligne « Dans 12 jours : … » sous la bande des jours (ADR 0401).
    { uid: 'demo-mer', summary: etiquette('Vacances à la mer'), start: { date: j(12) }, end: { date: j(19) } },
    { uid: 'demo-colis', summary: etiquette('Livraison colis'), start: { dateTime: h(0, 16) }, end: { dateTime: h(0, 17) } },
    { uid: 'demo-ramoneur', summary: etiquette('Visite du ramoneur'), start: { dateTime: h(2, 15) }, end: { dateTime: h(2, 16) } },
    /* Un rendez-vous qui SE REPETE, avec son lieu et sa note (ADR 0401) : la fiche les montre, et le formulaire demande « cette
     * fois » ou « celle-ci et les suivantes ». */
    { uid: 'demo-piano', summary: etiquette('Cours de piano'), start: { dateTime: h(3, 18) }, end: { dateTime: h(3, 19) },
      location: etiquette('Salle de musique'), description: etiquette('Apporter les partitions.'),
      rrule: 'FREQ=WEEKLY', recurrence_id: h(3, 18).replace(/[-:]/g, '').slice(0, 15) },
  ]);
}

/* Ce que dit l'assistant de la démonstration (relecture du 03/10). La réponse « autre » porte de la mise en forme (du gras,
 * deux puces : lot F, ADR 0408, C26) : c'est ce que l'écran en fait qui se montre.
 *
 * Ses phrases étaient écrites en dur, en français sans accents : une démo
 * anglaise ou polonaise montrait un historique français, et la suggestion
 * « Briefing », partie traduite (« Give me the briefing. »), recevait « Je
 * suis la demonstration… ». Même raison que `LIEUX` et `APPAREILS` : la
 * maison est inventée, ses mots sont les nôtres. Une table à part pourtant —
 * ce sont des phrases, pas des noms, et `etiquette()` n'a pas à les
 * connaître. Les pièces qu'elles citent portent les noms de `LIEUX`.
 *
 * `tests/demo_assistant.test.mjs` exige les sept langues, et que chaque
 * réponse garde dans chacune la teinte d'orbe de son sujet (`teinteDe`). */
const PAROLES_DEMO = {
  // L'historique : une question d'avant, et sa réponse.
  question: {
    fr: 'Il fait quel temps dehors ?',
    en: 'What’s the weather like outside?',
    de: 'Wie ist das Wetter draußen?',
    nl: 'Wat voor weer is het buiten?',
    it: 'Che tempo fa fuori?',
    es: '¿Qué tiempo hace fuera?',
    pl: 'Jaka jest pogoda na zewnątrz?',
  },
  meteo: {
    fr: 'Onze degrés et couvert. Il devrait pleuvoir vers vingt-trois heures.',
    en: 'Eleven degrees and overcast. Rain is expected around eleven tonight.',
    de: 'Elf Grad und bewölkt. Gegen dreiundzwanzig Uhr soll es regnen.',
    nl: 'Elf graden en bewolkt. Rond elf uur vanavond gaat het waarschijnlijk regenen.',
    it: 'Undici gradi e cielo coperto. Dovrebbe piovere verso le ventitré.',
    es: 'Once grados y nublado. Debería llover hacia las once de la noche.',
    pl: 'Jedenaście stopni i pochmurno. Około dwudziestej trzeciej powinno padać.',
  },
  // L'agent intégré de Home Assistant, par l'API commune (`conversation/process`).
  agent: {
    fr: 'Ici l’agent intégré de Home Assistant, dans la démo : une réponse d’un bloc, sans historique ni flux. Change d’entité dans l’en-tête pour comparer.',
    en: 'This is Home Assistant’s built-in agent, in the demo: one answer in a single block, with no history and no streaming. Switch entities in the header to compare.',
    de: 'Hier spricht der integrierte Agent von Home Assistant, in der Demo: eine Antwort am Stück, ohne Verlauf und ohne Stream. Wechsle oben die Entität, um zu vergleichen.',
    nl: 'Hier de ingebouwde agent van Home Assistant, in de demo: één antwoord in één keer, zonder geschiedenis of stream. Kies bovenaan een andere entiteit om te vergelijken.',
    it: 'Qui l’agente integrato di Home Assistant, nella demo: una risposta tutta d’un pezzo, senza cronologia né flusso. Cambia entità nell’intestazione per confrontare.',
    es: 'Aquí el agente integrado de Home Assistant, en la demo: una respuesta de un solo bloque, sin historial ni flujo. Cambia de entidad en la cabecera para comparar.',
    pl: 'Tu wbudowany agent Home Assistant, w wersji demonstracyjnej: odpowiedź w jednym kawałku, bez historii i bez strumieniowania. Zmień encję w nagłówku, aby porównać.',
  },
  // Les réponses de `demo/chat` : une par sujet de `SUJETS_DEMO`, et `autre`.
  fumee: {
    fr: 'Alerte : de la fumée est détectée dans la cuisine. Aère, et vérifie la plaque de cuisson.',
    en: 'Alert: smoke detected in the kitchen. Open a window, and check the hob.',
    de: 'Alarm: In der Küche wurde Rauch erkannt. Lüfte und prüfe das Kochfeld.',
    nl: 'Alarm: er is rook gedetecteerd in de keuken. Zet een raam open en controleer de kookplaat.',
    it: 'Allarme: è stato rilevato fumo in cucina. Arieggia e controlla il piano cottura.',
    es: 'Alerta: se ha detectado humo en la cocina. Ventila y revisa la placa de cocción.',
    pl: 'Alarm: w kuchni wykryto dym. Przewietrz i sprawdź płytę kuchenną.',
  },
  chauffage: {
    fr: 'Le chauffage tient dix-neuf degrés dans le salon, et la chambre remonte doucement.',
    en: 'The heating is holding nineteen degrees in the living room, and the bedroom is slowly warming up.',
    de: 'Die Heizung hält neunzehn Grad im Wohnzimmer, und das Schlafzimmer wird langsam wärmer.',
    nl: 'De verwarming houdt negentien graden in de woonkamer, en de slaapkamer warmt langzaam op.',
    it: 'Il riscaldamento mantiene diciannove gradi in soggiorno, e la camera si scalda piano piano.',
    es: 'La calefacción mantiene diecinueve grados en el salón, y el dormitorio se va templando poco a poco.',
    pl: 'Ogrzewanie utrzymuje dziewiętnaście stopni w salonie, a sypialnia powoli się nagrzewa.',
  },
  ferme: {
    fr: 'Tout est fermé : les volets sont baissés et les lumières du salon sont éteintes.',
    en: 'Everything is closed: the blinds are down and the living room lights are off.',
    de: 'Alles ist geschlossen: Die Rollläden sind unten und die Lichter im Wohnzimmer sind aus.',
    nl: 'Alles is dicht: de rolluiken zijn omlaag en de lampen in de woonkamer zijn uit.',
    it: 'È tutto chiuso: le tapparelle sono abbassate e le luci del soggiorno sono spente.',
    es: 'Todo está cerrado: las persianas están bajadas y las luces del salón están apagadas.',
    pl: 'Wszystko jest zamknięte: rolety są opuszczone, a światła w salonie zgaszone.',
  },
  autre: {
    fr: '**Je suis la démonstration.** Je ne sais rien de ta maison, mais je sais montrer le chemin :\n- pose la même question à ton assistant, et il répondra pour de vrai ;\n- ouvre la conversation pour relire ce fil.',
    en: '**I’m the demo.** I know nothing about your home, but I can show you the way:\n- ask your own assistant the same question, and it will answer for real;\n- open the conversation to read this thread again.',
    de: '**Ich bin die Demo.** Ich weiß nichts über dein Zuhause, aber ich kann dir den Weg zeigen:\n- stell deinem Assistenten dieselbe Frage, und er antwortet wirklich;\n- öffne die Unterhaltung, um diesen Verlauf noch einmal zu lesen.',
    nl: '**Ik ben de demo.** Ik weet niets van jouw huis, maar ik kan je de weg wijzen:\n- stel dezelfde vraag aan je eigen assistent, en die antwoordt echt;\n- open het gesprek om deze draad terug te lezen.',
    it: '**Sono la demo.** Non so nulla della tua casa, ma so mostrarti la strada:\n- fai la stessa domanda al tuo assistente, e risponderà davvero;\n- apri la conversazione per rileggere questo filo.',
    es: '**Soy la demostración.** No sé nada de tu casa, pero sé enseñarte el camino:\n- haz la misma pregunta a tu asistente, y te responderá de verdad;\n- abre la conversación para releer este hilo.',
    pl: '**Jestem demonstracją.** Nic nie wiem o twoim domu, ale umiem pokazać drogę:\n- zadaj to samo pytanie swojemu asystentowi, a odpowie naprawdę;\n- otwórz rozmowę, aby przeczytać ten wątek jeszcze raz.',
  },
};

/** Une phrase de l'assistant de démonstration, dans la langue de la démo. */
const parole = (cle) => PAROLES_DEMO[cle][LANGUE_DEMO] || PAROLES_DEMO[cle].fr;

/* Trois sujets reconnus, pour que la démo montre aussi la teinte de l'orbe :
 * l'alerte en rouge, le chauffage en orangé, ce qui est fermé en vert. La
 * question arrive dans la langue de l'écran — « Tout est fermé ? » part en
 * « Ist wirklich alles geschlossen? » —, et seuls le français et l'anglais
 * étaient reconnus (relecture du 03/10) : d'où les mots des sept langues. Un
 * début de mot suffit, sauf là où un mot courant le contient : « Verbrauch »
 * n'est pas « Rauch », ni « humor » du « humo ». */
const SUJETS_DEMO = [
  [/fum|alarm|allarm|fuite|intrus|smoke|leak|\brauch|\blecks?\b|\brook|\blek\b|\bhumo\b|\bfugas?\b|\bdym|wyciek|włam|einbr|inbra/i, 'fumee'],
  [/chauff|radiat|radiador|thermosta|termosta|heat|heiz|verwarm|riscald|calefac|ogrzew|grzej|kaloryfer/i, 'chauffage'],
  [/ferm|verrou|closed|lock|geschlossen|verriegel|dicht|gesloten|op slot|chius|cerrad|cerrar|zamkni/i, 'ferme'],
];

/** La réponse écrite d'avance à `question` ; hors sujet, celle qui dit ce qu'est la démo. */
function reponseDemo(question) {
  const q = String(question || '');
  const sujet = SUJETS_DEMO.find(([motif]) => motif.test(q));
  return parole(sujet ? sujet[1] : 'autre');
}

/* Le numéro des messages envoyés au faux composant (voir `callWS`). */
let numeroMessageDemo = 0;

/* ── L'arrivée d'eau (chantier IoT, étape 3 ; sa maquette « Cartes IoT », 1f ; I36, § 10) ──────────────────────────────────────
 *
 * La démo porte chaque cas : par défaut la vanne ouverte et ses trois détecteurs secs ; `?demo&eau=` —
 *  - `fuite` : fermée par la maison il y a 4 h 18 (14:02 à l'heure de sa maquette), le détecteur de l'évier sec depuis, le journal du jour ;
 *  - `mouillee` : la même fuite, et le lave-linge voit ENCORE de l'eau — « Rouvrir quand même ? » ;
 *  - `fermee` : fermée à la main, par Camille ;
 *  - `plusieurs` : deux vannes d'eau, aucune choisie — la maison les a fermées TOUTES (I30), et la popup le dit ;
 *  - `prise` : une prise désignée dans « Quelle vanne » est la vanne d'eau (`switch.turn_off` / `turn_on`) ;
 *  - `gaz` : une vanne de gaz fermée — « Ouvrir le gaz ? » ;
 *  - `muet` : un détecteur indisponible, et une pile faible (9 %).
 * Le carnet du serveur (`loggia/eau/etat`) est fabriqué ici ; un geste sur une vanne s'y note au relevé suivant, au compte de la démo. Un
 * compte ordinaire (`?compte=ordinaire`) lit la règle, et `loggia/eau/regle` le refuse comme `require_admin`. Une vanne motorisée met
 * trois secondes : « Ouverture… », puis l'état ; un appareil muet reste muet. */
const VARIANTES_EAU = ['fuite', 'mouillee', 'fermee', 'plusieurs', 'prise', 'gaz', 'muet'];
// `voiture=basse` (lot C, M8 ; ADR 0405) : la voiture à 14 %, débranchée.
let VARIANTE_VOITURE = null;
let VARIANTE_EAU = null;
/* `tarif=dynamique` (chantier G3, D4 et E5) : une seule connexion, un prix spot qui varie et sa prévision — « Prix du moment » et
 * « Le moins cher : 13:00–15:00 ». */
const VARIANTES_TARIF = ['dynamique'];
let VARIANTE_TARIF = null;
/* `prises=soir` (usage étape 11) : le cycle du lave-vaisselle d'aujourd'hui finit le soir — au plus tard vingt minutes avant
 * l'ouverture —, en heures pleines : « Dernier cycle en heures pleines » dans les conseils de la vue Énergie. */
const VARIANTES_PRISES = ['soir'];
let VARIANTE_PRISES = null;
/* `vigilance=orange|rouge` (lot 6 du 31/10, ADR 0310) : la vigilance de Météo-France passe à l'orange — une ligne en tête
 * d'« En ce moment » — ou au rouge — un point d'attention —, aux orages. Sans elle, la vigilance jaune reste dans la popup. */
const VARIANTES_VIGILANCE = { orange: 'Orange', rouge: 'Rouge' };
let VARIANTE_VIGILANCE = null;
/** Pose la vigilance de la variante sur le capteur de Météo-France de la démo : son niveau, et les orages à ce niveau. */
export function varianteVigilance(states, variante) {
  const id = 'sensor.paris_weather_alert', st = states[id], niveau = VARIANTES_VIGILANCE[variante];
  if (!st || !niveau) return;
  states[id] = { ...st, state: niveau, attributes: { ...st.attributes, 'Orages': niveau } };
}
/* `meteo=orage` (lot E, ADR 0407) : un orage sur la maison — la foudre à 12 km il y a 4 minutes (M19), des rafales à 72 km/h et la
 * pression qui baisse (C14), une pluie forte dans l'heure (C13), et les tomates du jardin au sol sec, que la pluie dispense d'arroser
 * (M10). Sans elle, la démo garde son ciel du jour et n'a pas de détecteur de foudre. */
const VARIANTES_METEO = ['orage'];
let VARIANTE_METEO = null;
/* `silences=faux` (30/12, ADR 0442) : trois entités muettes qui ne sont pas des pannes — un flux que la caméra de l'entrée ne publie plus
 * (Home Assistant le garde, `restored`), sa détection de fumée coupée dans son application, et la pile du thermomètre du salon, sans niveau
 * alors qu'il donne sa température. Objets ne compte aucune d'elles parmi les absentes. */
let VARIANTE_SILENCES = null;
export const SILENCES_DEMO = { flux: 'camera.camera_entree_haute', detection: 'binary_sensor.camera_entree_fumee', pile: 'sensor.salon_thermometre_pile' };
/** Pose les trois silences de la variante. */
export function varianteSilences(states, variante) {
  if (variante !== 'faux') return;
  states[SILENCES_DEMO.flux] = s('unavailable', { friendly_name: etiquette('Caméra entrée'), restored: true });
  states[SILENCES_DEMO.detection] = s('unavailable', { friendly_name: etiquette('Détecteur de fumée entrée'), device_class: 'smoke' });
  states[SILENCES_DEMO.pile] = { ...states[SILENCES_DEMO.pile], state: 'unknown' };
}
/* `demain=ferie|vacances` (lot E, ADR 0407, C8) : un jour férié demain, ou des vacances en cours (leur calendrier choisi). */
const VARIANTES_DEMAIN = ['ferie', 'vacances'];
let VARIANTE_DEMAIN = null;
// Le détecteur de foudre de l'orage : son compteur et sa distance, d'un même appareil, reconnus à leur plateforme et à leur clé.
export const FOUDRE_DEMO = { compteur: 'sensor.foudre_compteur', distance: 'sensor.foudre_distance' };
/** Pose l'orage de la variante sur la maison : le ciel et le vent de la météo, le détecteur de foudre, les tomates du jardin. */
export function varianteMeteo(states, variante) {
  if (variante !== 'orage') return;
  const w = states['weather.maison'];
  if (w) states['weather.maison'] = { ...w, state: 'lightning-rainy', attributes: { ...w.attributes, temperature: 19.6, apparent_temperature: 19, humidity: 88, wind_speed: 34, wind_gust_speed: 72, pressure: 1006 } };
  states[FOUDRE_DEMO.compteur] = s(5, { friendly_name: 'Compteur de foudre', unit_of_measurement: '↯', state_class: 'total_increasing' });
  states[FOUDRE_DEMO.distance] = s(12, { friendly_name: 'Distance de la foudre', unit_of_measurement: 'km', device_class: 'distance', state_class: 'measurement' });
  const nom = (mot) => etiquette('Tomates') + ' ' + etiquette(mot);
  states['sensor.tomates_moisture'] = s(9, { friendly_name: nom('humidité du sol'), device_class: 'moisture', unit_of_measurement: '%' });
  states['sensor.tomates_temperature'] = s(19.2, { friendly_name: nom('température'), device_class: 'temperature', unit_of_measurement: '°C' });
  states['sensor.tomates_illuminance'] = s(5200, { friendly_name: nom('lumière'), device_class: 'illuminance', unit_of_measurement: 'lx' });
  states['sensor.tomates_battery'] = s(74, { friendly_name: nom('pile'), device_class: 'battery', unit_of_measurement: '%' });
}
/* Les jours fériés de la démo, cette année et la suivante, au format d'un calendrier de l'intégration Holiday ; la variante
 * `demain=ferie` en ajoute un demain. */
function feriesDemo(maintenant = Date.now()) {
  const p2 = (x) => String(x).padStart(2, '0');
  const cle = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const an = new Date(maintenant).getFullYear();
  const out = [];
  [an, an + 1].forEach(y => [[1, 1, etiquette('Jour de l’an')], [5, 1, etiquette('Fête du Travail')], [7, 14, etiquette('Fête nationale')],
    [8, 15, etiquette('Assomption')], [11, 1, etiquette('Toussaint')], [12, 25, etiquette('Noël')]].forEach(([m, j, nom]) => {
    out.push({ uid: 'demo-ferie-' + y + p2(m) + p2(j), summary: nom, start: { date: cle(new Date(y, m - 1, j)) }, end: { date: cle(new Date(y, m - 1, j + 1)) } });
  }));
  if (VARIANTE_DEMAIN === 'ferie') {
    const d = new Date(maintenant); d.setDate(d.getDate() + 1);
    const f = new Date(d); f.setDate(f.getDate() + 1);
    out.push({ uid: 'demo-ferie-local', summary: etiquette('Fête locale'), start: { date: cle(d) }, end: { date: cle(f) } });
  }
  return out;
}
/** Un jour ouvré pour le capteur Workday de la démo : du lundi au vendredi, hors jours fériés. */
export function ouvreDemo(jour, maintenant = Date.now()) {
  const d = new Date(jour);
  const p2 = (x) => String(x).padStart(2, '0');
  const cle = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  return d.getDay() >= 1 && d.getDay() <= 5 && !feriesDemo(maintenant).some(e => e.start.date === cle);
}
const PRISE_EAU_DEMO = 'switch.prise_arrivee_eau';
let CARNET_EAU = { vannes: {}, detecteurs: {}, journal: [] };
const sensEauDemo = (id, etat) => (id.indexOf('switch.') === 0 ? (etat === 'off' ? 'fermee' : etat === 'on' ? 'ouverte' : null)
  : etat === 'closed' || etat === 'closing' ? 'fermee' : etat === 'open' || etat === 'opening' ? 'ouverte' : null);
const vannesEauDemo = (states, designee) => (designee ? [designee] : Object.keys(states).filter(id => id.indexOf('valve.') === 0 && (states[id].attributes || {}).device_class === 'water').sort());

/** La maison de l'eau de la variante, à l'instant `t` : les états et le carnet du serveur. Pure, hors du carnet qu'elle remplace. */
function maisonEauDemo(states, variante = VARIANTE_EAU, t = Date.now()) {
  const il = (min) => new Date(t - min * 60000).toISOString();
  const s0 = (id, etat, depuis) => { states[id] = { ...states[id], state: etat, last_changed: depuis, last_updated: depuis }; };
  const carnet = { vannes: {}, detecteurs: {}, journal: [] };
  const fuite = (vannes, evier = 'binary_sensor.fuite_evier') => {
    const quand = (t - 258 * 60000) / 1000;
    vannes.forEach(v => s0(v, 'closed', il(258)));
    s0(evier, 'off', il(220));
    const par = { cause: 'fuite', detecteur: evier, nom: states[evier].attributes.friendly_name, user_id: null };
    vannes.forEach(v => { carnet.vannes[v] = { vu: 'fermee', cause: par, depuis: quand }; });
    carnet.detecteurs[evier] = { vu: 'off', mouille_depuis: quand, sec_depuis: (t - 220 * 60000) / 1000 };
    carnet.journal.push({ when: quand, quoi: 'fuite', entity_id: evier, cause: null, detecteur: null, nom: null, user_id: null },
      ...vannes.map(v => ({ when: quand + 4, quoi: 'fermee', entity_id: v, ...par })),
      { when: (t - 220 * 60000) / 1000, quoi: 'sec', entity_id: evier, cause: null, detecteur: null, nom: null, user_id: null });
  };
  if (variante === 'plusieurs') states['valve.arrosage_jardin'] = s('open', { friendly_name: 'Arrosage du jardin', device_class: 'water' });
  if (variante === 'gaz') states['valve.gaz_cuisine'] = s('closed', { friendly_name: 'Vanne de gaz', device_class: 'gas' });
  if (variante === 'prise') { delete states['valve.arrivee_eau']; states[PRISE_EAU_DEMO] = s('on', { friendly_name: 'Prise de l’arrivée d’eau' }); }
  if (variante === 'fuite' || variante === 'mouillee') fuite(['valve.arrivee_eau']);
  if (variante === 'plusieurs') fuite(['valve.arrivee_eau', 'valve.arrosage_jardin']);
  if (variante === 'mouillee') { s0('binary_sensor.fuite_lave_linge', 'on', il(20)); carnet.detecteurs['binary_sensor.fuite_lave_linge'] = { vu: 'on', mouille_depuis: (t - 20 * 60000) / 1000, sec_depuis: null };
    carnet.journal.push({ when: (t - 20 * 60000) / 1000, quoi: 'fuite', entity_id: 'binary_sensor.fuite_lave_linge', cause: null, detecteur: null, nom: null, user_id: null }); }
  if (variante === 'fermee') {
    states['person.camille'] = { ...states['person.camille'], attributes: { ...states['person.camille'].attributes, user_id: 'u-camille' } };
    s0('valve.arrivee_eau', 'closed', il(545));
    const par = { cause: 'personne', detecteur: null, nom: null, user_id: 'u-camille' };
    carnet.vannes['valve.arrivee_eau'] = { vu: 'fermee', cause: par, depuis: (t - 545 * 60000) / 1000 };
    carnet.journal.push({ when: (t - 545 * 60000) / 1000, quoi: 'fermee', entity_id: 'valve.arrivee_eau', ...par });
  }
  if (variante === 'muet') { s0('binary_sensor.fuite_lave_linge', 'unavailable', il(95)); s0('sensor.fuite_chauffe_eau_pile', '9', il(600)); }
  // Ce que le carnet a vu de chaque vanne suivie : le premier relevé ne prend pas l'état de départ pour un geste.
  [...vannesEauDemo(states, variante === 'prise' ? PRISE_EAU_DEMO : ''), ...Object.keys(states).filter(id => id.indexOf('valve.') === 0 && (states[id].attributes || {}).device_class === 'water')]
    .forEach(id => { if (!carnet.vannes[id] && states[id]) carnet.vannes[id] = { vu: sensEauDemo(id, states[id].state), cause: null, depuis: null }; });
  carnet.journal.sort((x, y) => x.when - y.when);
  return carnet;
}

/** `loggia/eau/etat` de la démo : le carnet, et ce qui a changé depuis le dernier relevé — un geste de la démo, au compte de la démo. */
function eauEtatDemo(states, cfg, t = Date.now()) {
  const actions = (cfg && cfg.actions) || {}, vanne = actions.vanne || {}, cats = (cfg && cfg.categories) || {};
  const designee = typeof vanne.entite === 'string' ? vanne.entite : '';
  const suivies = [...new Set([...vannesEauDemo(states, designee), ...vannesEauDemo(states, '')])];
  suivies.forEach(id => {
    const sens = states[id] ? sensEauDemo(id, states[id].state) : null;
    const f = CARNET_EAU.vannes[id];
    if (!sens || (f && f.vu === sens)) return;
    if (!f || f.vu == null) { CARNET_EAU.vannes[id] = { vu: sens, cause: null, depuis: null }; return; }
    const par = { cause: 'personne', detecteur: null, nom: null, user_id: 'demo' };
    CARNET_EAU.vannes[id] = { vu: sens, cause: sens === 'fermee' ? par : null, depuis: t / 1000 };
    CARNET_EAU.journal.push({ when: t / 1000, quoi: sens === 'fermee' ? 'fermee' : 'rouverte', entity_id: id, ...par });
  });
  const vannes = {};
  Object.keys(CARNET_EAU.vannes).forEach(id => {
    const f = CARNET_EAU.vannes[id], c = f.cause || {};
    vannes[id] = { ferme: f.vu === 'fermee', cause: c.cause || null, detecteur: c.detecteur || null, nom: c.nom || null, user_id: c.user_id || null, depuis: f.depuis };
  });
  const detecteurs = {};
  Object.keys(CARNET_EAU.detecteurs).forEach(id => { detecteurs[id] = { mouille_depuis: CARNET_EAU.detecteurs[id].mouille_depuis, sec_depuis: CARNET_EAU.detecteurs[id].sec_depuis }; });
  return { maintenant: t / 1000, vannes, detecteurs, journal: CARNET_EAU.journal.slice(),
    regle: { actif: vanne.actif !== false, reagit: actions.actif !== false && cats.fuite !== false, entite: designee, toutes: !designee, vannes: vannesEauDemo(states, designee) } };
}

/** La maison de l'eau pour les tests (`tests/demo_eau.test.mjs`) : ses états à `quand`, la variante, l'index, la configuration des
 *  alertes et l'état du serveur que la démo rend. */
export function maisonDeLEauDemo({ variante = null, quand = null } = {}) {
  const t = quand == null ? Date.now() : Number(quand);
  VARIANTE_EAU = VARIANTES_EAU.indexOf(variante) >= 0 ? variante : null;
  const states = etatsInitiaux();
  CARNET_EAU = maisonEauDemo(states, VARIANTE_EAU, t);
  return { states, index: () => indexDemo(states), cfg: () => configDemo().loggia_alertes, etat: (cfg = configDemo().loggia_alertes, a = t) => eauEtatDemo(states, cfg, a) };
}

/* Les versions précédentes de la configuration (ADR 0285) : trois copies
 * inventées, comme `loggia/versions/liste` les rend — la date en UTC, le compte,
 * la taille, jamais le contenu. La plus récente il y a deux heures, une avant
 * un retour en arrière la veille, une sans compte (un module du serveur) il y
 * a trois jours. */
export function versionsDemo(maintenant = Date.now()) {
  const ilYA = (h) => new Date(maintenant - h * 3600000).toISOString().replace(/\.\d{3}Z$/, '+00:00');
  return { versions: [
    { id: 'demo-v3', date: ilYA(2), compte: 'Démo', taille: 71240, motif: 'ecriture' },
    { id: 'demo-v2', date: ilYA(26), compte: 'Démo', taille: 70815, motif: 'retour' },
    { id: 'demo-v1', date: ilYA(74), compte: null, taille: 69902, motif: 'ecriture' },
  ] };
}

export function installerDemo(langue) {
  /* La langue de la maison factice. Elle est lue par l'appelant AVANT que le
   * magasin memoire ne remplace `localStorage` : le `?lang=` de l'URL n'y est
   * ecrit qu'ensuite, et serait donc invisible d'ici. Sans elle, la maison
   * garde ses noms francais. */
  if (langue && LIEUX.Salon[langue]) LANGUE_DEMO = langue;
  /* Deux réglages d'aperçu lus dans l'URL, comme `?lang=` (05/10) :
   * `distributeur=loggia|petlibro|rien|horsligne|bas|probleme|reservoir|programme|z2m`, la variante du distributeur
   * (ADR 0155), et `compte=ordinaire`, un compte Home Assistant sans droits
   * d'administration — ce qu'il ne peut pas faire doit disparaître de l'écran
   * (ADR 0144), et le faux serveur le refuse comme `require_admin`. Lus AVANT
   * la maison : ses états et sa configuration en dépendent. */
  let ordinaire = false;
  try {
    const q = new URLSearchParams(window.location.search);
    if (VARIANTES_DIST.indexOf(q.get('distributeur')) >= 0) VARIANTE_DIST = q.get('distributeur');
    // `robots=pause` (chantier IoT, § 10) : l'aspirateur en pause au milieu de Salon et Cuisine ; et les variantes de la tranche
    // robots 2 (`sans-association`, `sans-association-rooms`, `exception`, `rooms-vide`, `scripts`, `carte-changee`, `etages`,
    // et son cas de la passe bis du 20/10 : `scripts-sans-pieces`, `scripts-avec-pieces`).
    if (VARIANTES_ROBOTS.indexOf(q.get('robots')) >= 0) VARIANTE_ROBOTS = q.get('robots');
    // `eau=fuite|mouillee|fermee|plusieurs|prise|gaz|muet` (chantier IoT, étape 3 ; § 10) : l'arrivée d'eau, cas par cas.
    if (VARIANTES_EAU.indexOf(q.get('eau')) >= 0) VARIANTE_EAU = q.get('eau');
    if (q.get('voiture') === 'basse') VARIANTE_VOITURE = 'basse';
    if (VARIANTES_TARIF.indexOf(q.get('tarif')) >= 0) VARIANTE_TARIF = q.get('tarif');
    if (VARIANTES_PRISES.indexOf(q.get('prises')) >= 0) VARIANTE_PRISES = q.get('prises');
    if (Object.prototype.hasOwnProperty.call(VARIANTES_VIGILANCE, q.get('vigilance'))) VARIANTE_VIGILANCE = q.get('vigilance');
    // `meteo=orage`, `demain=ferie|vacances` (lot E, ADR 0407).
    if (VARIANTES_METEO.indexOf(q.get('meteo')) >= 0) VARIANTE_METEO = q.get('meteo');
    if (VARIANTES_DEMAIN.indexOf(q.get('demain')) >= 0) VARIANTE_DEMAIN = q.get('demain');
    // `silences=faux` (30/12, ADR 0442).
    if (q.get('silences') === 'faux') VARIANTE_SILENCES = 'faux';
    ordinaire = q.get('compte') === 'ordinaire';
    /* `heure=HH:MM` (chantier Mode enfant, § 10) : l'horloge des médias figée à cette heure du jour — les trois situations du mode
     * enfant se regardent l'une après l'autre (`?demo&heure=18:20`, `?demo&heure=21:30`) sans attendre l'heure. */
    const heure = q.get('heure');
    if (heure && /^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) { const [h, mn] = heure.split(':').map(Number); horlogeMedias = () => { const d = new Date(); d.setHours(h, mn, 0, 0); return d.getTime(); }; }
  } catch { /* rien : la maison par défaut */ }

  // ── 1. Magasin mémoire à la place du localStorage ─────────────────────────
  const mem = new Map();
  const cfg = configDemo();
  Object.keys(cfg).forEach(k => mem.set(k, JSON.stringify(cfg[k])));
  // Dès le premier dessin, sans attendre le faux serveur ; `?theme=` passe après (main.jsx).
  mem.set('loggia-theme', cfg.loggia_theme_maison);
  const faux = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(String(k), String(v)); },
    removeItem: (k) => { mem.delete(k); },
    clear: () => { mem.clear(); },
    key: (i) => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
  };
  try { Object.defineProperty(window, 'localStorage', { value: faux, configurable: true }); } catch { /* repli : la demo ecrira le vrai stockage */ }
  // Une clé de la maison telle que l'écran l'a écrite (`cfgSet` : du JSON).
  const lireCfgDemo = (k) => { try { return JSON.parse(faux.getItem(k)); } catch { return null; } };

  // ── 2. La maison ──────────────────────────────────────────────────────────
  const states = etatsInitiaux();
  varianteRobots(states);
  CARNET_EAU = maisonEauDemo(states, VARIANTE_EAU);
  if (VARIANTE_TARIF === 'dynamique') states['sensor.prix_spot'] = prixSpotDemo();
  varianteVigilance(states, VARIANTE_VIGILANCE);
  varianteMeteo(states, VARIANTE_METEO);
  varianteSilences(states, VARIANTE_SILENCES);
  /* Le chauffe-eau de G1 sait aussi le mode absence et l'arrêt (chantier G3, E2) : l'option du mode absence pendant les Vacances
   * se montre dans sa popup. */
  if (states['water_heater.ballon']) states['water_heater.ballon'] = { ...states['water_heater.ballon'], attributes: { ...states['water_heater.ballon'].attributes, supported_features: 7, away_mode: 'off' } };
  /* Le planning de chauffe : le faux moteur règle les radiateurs sur ce qui est
   * en vigueur AVANT le premier rendu — la carte ne passe pas d'un mode à
   * l'autre sous les yeux à l'ouverture. */
  demarrerChauffageDemo(states, () => new Date());
  /* Une liste NEUVE à chaque relevé, comme Home Assistant (26/12) : modifiée sur place, l'avant et l'après étaient le même objet, et une
   * carte qui les compare restait sur « Ouverture… », le portail ouvert. */
  const publier = () => { el.hass = { ...el.hass, states: { ...states } }; };
  const toucher = (id, patch, attrs) => {
    // entity_id à la manière de HA : une chaîne ou un tableau d'ids.
    if (Array.isArray(id)) { id.forEach(x => toucher(x, patch, attrs)); return; }
    const cur = states[id]; if (!cur) return;
    states[id] = { state: patch != null ? String(patch) : cur.state, attributes: { ...cur.attributes, ...(attrs || {}) }, last_updated: maintenant(), last_changed: maintenant() };
    minuteurSiEteint(id, states[id].state);
    publier();
  };
  /* Le faux moteur des volets (chantier Volets, § 9) : 6 % par seconde — une
   * course complète en 17 s —, `opening` ou `closing` pendant qu'il tourne, une
   * position toutes les 500 ms ; Stop l'arrête là où il est. L'écran voit ainsi
   * une course PUBLIÉE ; la bascule de Netatmo se teste par le modèle (§ 5). */
  const moteurs = new Map();
  const moteurVolet = (x, service, data) => {
    const cur = states[x];
    if (!cur) return;
    // Un volet muet ne répond pas (audit du 19/10) : rien ne bouge, la carte reste « Indisponible ».
    if (cur.state === 'unavailable' || cur.state === 'unknown') return;
    const lue = Number((cur.attributes || {}).current_position);
    const depart = Number.isFinite(lue) ? lue : cur.state === 'closed' ? 0 : 100;
    clearInterval(moteurs.get(x));
    moteurs.delete(x);
    /* Sans position (`supported_features` 3 : le rideau, le garage, le
     * portail) : `opening` / `closing` le temps d'une course complète, puis
     * `open` / `closed` — jamais de `current_position`. Stop : `open`, comme
     * Home Assistant pour un ouvrant arrêté en chemin. */
    if (!Object.prototype.hasOwnProperty.call(cur.attributes || {}, 'current_position')) {
      if (service === 'stop_cover') { if (cur.state === 'opening' || cur.state === 'closing') toucher(x, 'open'); return; }
      const vers = service === 'open_cover' ? 'open' : service === 'close_cover' ? 'closed' : null;
      if (!vers || cur.state === vers) return;
      toucher(x, vers === 'open' ? 'opening' : 'closing');
      moteurs.set(x, setTimeout(() => { moteurs.delete(x); toucher(x, vers); }, 17000));
      return;
    }
    if (service === 'stop_cover') { toucher(x, depart > 0 ? 'open' : 'closed', { current_position: depart }); return; }
    const voulue = service === 'open_cover' ? 100 : service === 'close_cover' ? 0
      : service === 'set_cover_position' ? Math.max(0, Math.min(100, Math.round(Number((data || {}).position) || 0))) : null;
    if (voulue == null) return;
    /* « Façon Netatmo » (§ 0) : l'état BASCULE tout de suite, la position
     * d'avant ; la vraie position n'arrive qu'au bout de la course — et une
     * fermeture finit `open` à 1 %, la chambre du 09/10. Ni `opening` ni
     * `closing` : l'écran joue la course lui-même (voletcourse.js, source 4). */
    if (VOLETS_NETATMO_DEMO.has(x)) {
      if (voulue === depart || (voulue === 0 && depart <= 1)) {
        /* Déjà en butée : rien ne bascule — sauf une course reprise avant son terme (« Annuler », 06/11, étape 7) : la
         * position n'a pas encore bougé, le moteur repart vers elle et l'état revient. */
        if (voulue === depart && voulue > 0 && cur.state !== 'open') toucher(x, 'open', { current_position: depart });
        return;
      }
      toucher(x, voulue > 0 ? 'open' : 'closed', { current_position: depart });
      const arrivee = voulue === 0 ? 1 : voulue;
      moteurs.set(x, setTimeout(() => { moteurs.delete(x); toucher(x, 'open', { current_position: arrivee }); }, Math.abs(voulue - depart) / 6 * 1000));
      return;
    }
    // Déjà à la position voulue : en pleine course, le moteur s'arrête là, et l'état le dit — jamais `opening` à l'arrêt (relecture du 13/10, point 9).
    if (voulue === depart) { if (cur.state === 'opening' || cur.state === 'closing') toucher(x, depart > 0 ? 'open' : 'closed', { current_position: depart }); return; }
    const sens = voulue > depart ? 'opening' : 'closing';
    let pos = depart;
    toucher(x, sens, { current_position: pos });
    moteurs.set(x, setInterval(() => {
      pos = voulue > pos ? Math.min(voulue, pos + 3) : Math.max(voulue, pos - 3);
      if (pos !== voulue) { toucher(x, sens, { current_position: pos }); return; }
      clearInterval(moteurs.get(x));
      moteurs.delete(x);
      toucher(x, pos > 0 ? 'open' : 'closed', { current_position: pos });
    }, 500));
  };
  // La consigne d'un `climate` passé en `heat_cool`, rendue à sa sortie (`climatApresServiceDemo`).
  const consignesAvantPlage = new Map();
  /* Ce que le faux moteur du chauffage reçoit à chaque commande : la maison,
   * l'heure du navigateur, l'écriture qui redessine, et le compte du moment
   * (`?compte=ordinaire` n'est pas administrateur). */
  const contexteChauffage = () => ({ states, horloge: () => new Date(), ecrire: toucher, utilisateur: el.hass.user });
  /* `target` compte autant que `data`.
   *
   * Home Assistant accepte l'entite des deux facons : dans les donnees du
   * service, ou dans une cible a part — `callService(domaine, service, data,
   * target)`. Le moteur d'actions de Loggia emploie la seconde, parce que c'est
   * celle que Home Assistant recommande.
   *
   * La demo n'en prenait que trois arguments : la cible tombait, l'entite valait
   * `undefined`, et la commande ne touchait rien. Rien ne le signalait — la
   * carte peignait l'etat demande, puis revenait quatre secondes plus tard. Tout
   * le chemin verifie du dashboard etait donc inerte ici, la ou on l'essaye. */
  const callService = (domaine, service, data, target) => {
    const id = (data && data.entity_id) || (target && target.entity_id);
    // La sirene aussi (ADR 0034) : sa bascule et son test sonore passent par turn_on / turn_off.
    /* Cocher une tache, et en ajouter une : sans ca le geste de la carte
     * Rappels partirait dans le vide, et c'est justement lui qu'on montre.
     * Le compte de l'entite suit, car c'est lui qui declenche la relecture. */
    /* Creer un rendez-vous simple : le service prend `summary` et l'une des deux paires de dates (ADR 0401). */
    if (domaine === 'calendar' && service === 'create_event' && data && data.summary) {
      const jour = !!data.start_date;
      calCrees.push({ cal: id, ev: { uid: 'cree-' + calCrees.length, summary: String(data.summary),
        start: jour ? { date: data.start_date } : { dateTime: new Date(String(data.start_date_time).replace(' ', 'T')).toISOString() },
        end: jour ? { date: data.end_date } : { dateTime: new Date(String(data.end_date_time).replace(' ', 'T')).toISOString() },
        location: data.location || undefined, description: data.description || undefined } });
      return Promise.resolve();
    }
    if (domaine === 'todo') {
      const liste = id;
      const cle = data && data.item != null ? String(data.item) : '';
      // Un article se désigne par son identifiant ou par son nom, comme chez Home Assistant.
      const uid = (todosDemo(liste).find(t => t.uid === cle || t.summary === cle) || {}).uid || cle;
      if (service === 'update_item' && data) {
        const rec = (recDemo[liste] || {})[uid];
        // Une tâche qui revient, cochée : la MÊME tâche reste à faire, avec son échéance suivante (le serveur, `recurrences.py`).
        if (data.status === 'completed' && rec) { todoFaits.delete(uid); todoModifs.set(uid, { ...(todoModifs.get(uid) || null), due: recSuivante(rec.n, rec.unite) }); toucher(liste, String(todosAFaire(liste).length), {}); diffuserTodos(liste); return Promise.resolve(); }
        if (data.status === 'completed') todoFaits.add(uid);
        if (data.status === 'needs_action') todoFaits.delete(uid);
        const m = { ...(todoModifs.get(uid) || null) };
        if (data.rename) m.summary = String(data.rename);
        if ('description' in data) m.description = data.description || '';
        if ('due_date' in data || 'due_datetime' in data) m.due = data.due_datetime ? String(data.due_datetime).replace(' ', 'T') : (data.due_date || null);
        todoModifs.set(uid, m);
      }
      if (service === 'remove_item' && data) todoSupprimes.add(uid);
      if (service === 'remove_completed_items') todosDemo(liste).filter(t => t.status === 'completed').forEach(t => todoSupprimes.add(t.uid));
      if (service === 'add_item' && data && data.item) {
        todoAjoutes.push({ liste, item: { uid: 'ajout-' + todoAjoutes.length, summary: String(data.item),
          status: 'needs_action', due: data.due_datetime || data.due_date || null } });
      }
      toucher(liste, String(todosAFaire(liste).length), {});
      diffuserTodos(liste);
      return Promise.resolve();
    }
    if (domaine === 'automation' && service === 'trigger') {
      toucher(id, null, { last_triggered: maintenant() });
    } else if (domaine === 'backup' && service === 'create_automatic') {
      // Sauvegarder maintenant (lot H, S2) : le gestionnaire travaille quelques secondes, puis la dernière réussie avance.
      toucher('sensor.backup_backup_manager_state', 'create_backup', {});
      return new Promise((ok) => setTimeout(() => {
        const t = new Date().toISOString();
        toucher('sensor.backup_backup_manager_state', 'idle', {});
        toucher('sensor.backup_last_attempted_automatic_backup', t, {});
        toucher('sensor.backup_last_successful_automatic_backup', t, {});
        ok();
      }, 3500));
    } else if (domaine === 'update') {
      // Une installation prend du temps : la section montre sa progression.
      const at = (states[id] && states[id].attributes) || {};
      if (service === 'install') {
        toucher(id, null, { in_progress: true });
        setTimeout(() => toucher(id, 'off', { in_progress: false, installed_version: at.latest_version }), 3500);
      } else if (service === 'skip') toucher(id, 'off', { skipped_version: at.latest_version });
    } else if (domaine === 'homeassistant' || domaine === 'light' || domaine === 'switch' || domaine === 'fan' || domaine === 'siren' || domaine === 'automation' || domaine === 'input_boolean') {
      // `input_boolean` (04/10) : le moteur d'actions prefere le service du
      // domaine a `homeassistant.turn_on/off`, et les repas du distributeur de
      // la demo en sont — leur interrupteur de la fiche revenait au bout de 6 s.
      // Une prise muette ne répond pas : la démo ne la rallume pas (chantier Prises, § 10).
      if ([].concat(id || []).some(x => states[x] && states[x].state === 'unavailable')) return Promise.resolve();
      /* Une lumière (chantier Lumières, § 9) : sa luminosité, son blanc, sa couleur, et son carnet
       * (`gesteLumiereDemo`) ; le reste bascule, comme avant. */
      const lampes = [].concat(id || []).filter(lampeDemo);
      const autres = [].concat(id || []).filter(x => !lampeDemo(x));
      if (lampes.filter(x => gesteLumiereDemo(states, x, service, data || {})).length) el.hass = { ...el.hass, states: { ...states } };
      // Un ventilateur rallumé dans un mode le garde (ticket #43) ; un préréglage ou une vitesse le rallume (17/11).
      if (domaine === 'fan' && service === 'set_preset_mode') toucher(autres, 'on', { preset_mode: (data || {}).preset_mode });
      else if (domaine === 'fan' && service === 'set_percentage') {
        const p = Number((data || {}).percentage) || 0;
        toucher(autres, p > 0 ? 'on' : 'off', { percentage: p, preset_mode: null });
      } else if (service === 'turn_on' && data && data.preset_mode) toucher(autres, 'on', { preset_mode: data.preset_mode });
      // Allumé à une vitesse (la fiche du purificateur, ADR 0387) : en manuel, à ce cran.
      else if (domaine === 'fan' && service === 'turn_on' && data && data.percentage != null) toucher(autres, 'on', { percentage: Number(data.percentage), preset_mode: null });
      else if (service === 'turn_on') toucher(autres, 'on');
      else if (service === 'turn_off') toucher(autres, 'off');
      else if (service === 'toggle') toucher(autres, states[id] && states[id].state === 'on' ? 'off' : 'on');
      [].concat(id || []).forEach(x => gestePriseDemo(x));
    } else if (domaine === 'number' || domaine === 'input_number') {
      if (service === 'set_value') toucher(id, data.value);
    } else if (domaine === 'water_heater') {
      // Le chauffe-eau (chantier G3, E2) : la consigne, le mode, l'absence, marche et arrêt. Un appareil muet ne répond pas.
      [].concat(id || []).forEach((x) => {
        const cur = states[x];
        if (!cur || cur.state === 'unavailable' || cur.state === 'unknown') return;
        const d = data || {};
        if (service === 'set_temperature' && Number.isFinite(Number(d.temperature))) toucher(x, null, { temperature: Number(d.temperature) });
        else if (service === 'set_operation_mode' && d.operation_mode) toucher(x, d.operation_mode, { operation_mode: d.operation_mode });
        else if (service === 'set_away_mode') toucher(x, null, { away_mode: d.away_mode ? 'on' : 'off' });
        else if (service === 'turn_off') toucher(x, 'off', { operation_mode: 'off' });
        else if (service === 'turn_on') toucher(x, 'heat_pump', { operation_mode: 'heat_pump' });
      });
    } else if (domaine === 'cover') {
      [].concat(id || []).forEach(x => moteurVolet(x, service, data));
    } else if (domaine === 'climate') {
      /* Une plage (`heat_cool`) part en deux bornes, la consigne revient à la
       * sortie ; ce que fait l'appareil se lit sur la pièce — la
       * climatisation du bureau (tâche 10 bis B) ne « chauffe » ni en mode
       * froid, ni en Auto au-dessus de sa consigne (`climatApresServiceDemo`). */
      [].concat(id || []).forEach((x) => {
        const apres = climatApresServiceDemo(x, states[x], service, data, consignesAvantPlage);
        if (apres) toucher(x, apres.etat, apres.attributs);
      });
    } else if (domaine === 'alarm_control_panel') {
      // Un vrai panneau laisse le temps de sortir : la démo passe par `arming`
      // avec le délai et le mode visé (les attributs d'Alarmo), puis arme.
      const cible = { alarm_disarm: 'disarmed', alarm_arm_home: 'armed_home', alarm_arm_night: 'armed_night', alarm_arm_vacation: 'armed_vacation' }[service] || 'armed_away';
      const cid = id || 'alarm_control_panel.maison';
      if (cible === 'disarmed') { toucher(cid, 'disarmed'); return Promise.resolve(); }
      const delay = 20;
      toucher(cid, 'arming', { delay, arm_mode: cible });
      setTimeout(() => { const s = states[cid]; if (s && s.state === 'arming' && s.attributes.arm_mode === cible) toucher(cid, cible); }, delay * 1000);
    } else if (domaine === 'lawn_mower' || domaine === 'vacuum') {
      serviceRobotDemo(states, domaine, service, { ...(data || {}), entity_id: id }, toucher);
    } else if (domaine === 'valve') {
      /* Une vanne motorisée (chantier IoT, étape 3 ; § 10) : « Ouverture… » ou « Fermeture… » trois secondes, puis l'état. Un appareil
       * muet reste muet ; `stop_valve` l'arrête où il en est. */
      [].concat(id || []).forEach((x) => {
        const cur = states[x];
        if (!cur || cur.state === 'unavailable' || cur.state === 'unknown') return;
        const vers = service === 'open_valve' ? 'open' : service === 'close_valve' ? 'closed' : null;
        if (!vers || cur.state === vers) return;
        toucher(x, vers === 'open' ? 'opening' : 'closing');
        setTimeout(() => { if (states[x] && states[x].state === (vers === 'open' ? 'opening' : 'closing')) toucher(x, vers); }, 3000);
      });
    } else if (domaine === 'timer') {
      // Le minuteur de la démo : pause garde le reste, reprendre repart de lui, + 1 min le rallonge, annuler le range.
      const cur = states[id];
      if (cur) {
        const a = cur.attributes || {};
        const reste = cur.state === 'active' ? Math.max(0, Math.round((Date.parse(a.finishes_at) - Date.now()) / 1000)) : null;
        const hms = (n) => Math.floor(n / 3600) + ':' + String(Math.floor((n % 3600) / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
        const dur = (v) => { const m = String(v || '').match(/^(\d+):(\d{2}):(\d{2})$/); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0; };
        if (service === 'pause' && reste != null) toucher(id, 'paused', { remaining: hms(reste), finishes_at: undefined });
        else if (service === 'start' && cur.state === 'paused') toucher(id, 'active', { finishes_at: new Date(Date.now() + dur(a.remaining) * 1000).toISOString(), remaining: undefined });
        else if (service === 'change' && reste != null) toucher(id, 'active', { finishes_at: new Date(Date.now() + (reste + dur(data && data.duration)) * 1000).toISOString() });
        else if (service === 'cancel' || service === 'finish') toucher(id, 'idle', { finishes_at: undefined, remaining: undefined });
      }
      return Promise.resolve();
    } else if (domaine === 'lock') {
      // Une serrure motorisee met deux bonnes secondes : sans ce passage par
      // `locking`, la demo montrerait un mouvement instantane qui n'existe pas.
      const lid = id || 'lock.porte_entree';
      /* Une serrure À CODE (A4, ADR 0386) : sans code au bon format, Home Assistant refuse (`add_default_code` lève une erreur de
       * validation) et la serrure ne bouge pas. Le portillon de la démo prend n'importe quel code à quatre chiffres. */
      const format = ((states[lid] || {}).attributes || {}).code_format;
      if (format && !new RegExp(format).test(String((data || {}).code || ''))) {
        return Promise.reject(Object.assign(new Error('Code for ' + lid + ' does not match ' + format), { code: 'service_validation_error' }));
      }
      if (service === 'open') {
        // Tirer le pêne : la porte s'ouvre, puis la serrure revient « déverrouillée », comme une serrure qui tient la porte entrebâillée.
        toucher(lid, 'opening');
        setTimeout(() => toucher(lid, 'open'), 1500);
        setTimeout(() => { if (states[lid] && states[lid].state === 'open') toucher(lid, 'unlocked'); }, 8000);
      } else {
        const vise = service === 'lock' ? 'locked' : 'unlocked';
        // Le portillon accroche une fois sur deux en se verrouillant (la gâche frotte) : « Serrure bloquée » se montre ainsi.
        const accroche = lid === 'lock.portillon' && vise === 'locked' && PORTILLON_DEMO.verrouillages++ % 2 === 0;
        toucher(lid, vise === 'locked' ? 'locking' : 'unlocking');
        setTimeout(() => toucher(lid, accroche ? 'jammed' : vise), 2000);
      }
    } else if (domaine === 'media_player' || domaine === 'notify') {
      // Les lecteurs (chantier Médias, § 8) : chaque service de § 7.2 ; une annonce ne change aucun état.
      gesteMediaDemo(states, domaine, service, { ...(data || {}), entity_id: id }, Date.now()).forEach(([x, etat, attrs]) => toucher(x, etat, attrs));
      // Le mode enfant (chantier Mode enfant, E24) : la maison ramène — le volume au-dessus du plafond, l'écran bloqué rallumé.
      ramenerEnfantDemo(states, service, { ...(data || {}), entity_id: id }, toucher);
    } else if (domaine === 'select' && service === 'select_option' && estModuleChauffageDemo(id)) {
      /* Un module fil pilote (planning de chauffe) : l'état prend l'option si
       * le module la propose, et le moteur de la démo y lit un geste. */
      return choisirOptionChauffageDemo(contexteChauffage(), id, (data || {}).option);
    } else if (domaine === 'select' && service === 'select_option' && COMMANDES_POELE_CHA.includes(id)) {
      // La puissance du poêle (17/11) : elle prend l'option qu'elle propose.
      const opt = (data || {}).option;
      if (states[id] && (states[id].attributes.options || []).includes(opt)) toucher(id, opt);
    } else if (domaine === 'select' && service === 'select_option' && /^select\.(distributeur|mangeoire)_/.test(String(id))) {
      /* Le distributeur (ADR 0155), et la mangeoire de la variante `z2m` (passe bis de l'étape 2). START sur le select feed d'un
       * Aqara distribue sans que le select change d'état — Zigbee2MQTT le laisse vide ; le mode, lui, change, et le programme de
       * la fiche avec. Un appareil tombé ne répond pas. */
      const opt = (data || {}).option;
      if (!states[id] || states[id].state === 'unavailable') return Promise.resolve();
      if (id === 'select.distributeur_feed' || id === 'select.mangeoire_feed') { if (opt === 'START') distribuerDemo(1); }
      else if (opt != null) toucher(id, opt);
    } else if (domaine === 'button' && service === 'press' && /^button\.granary_/.test(String(id))) {
      // L'état d'un bouton est l'heure du dernier appui, comme dans Home Assistant.
      toucher(id, maintenant());
      if (id === 'button.granary_manual_feed') distribuerDemo(Number((states['number.granary_manual_feed_quantity'] || {}).state) || 1);
      if (id === 'button.granary_desiccant_reset') toucher('sensor.granary_remaining_desiccant', 30);
    } else if (domaine === 'button' && service === 'press' && id === 'button.fontaine_filtre_remplace') {
      // Le filtre de la fontaine remplacé (A12, ADR 0386) : il repart à neuf, trente jours devant lui.
      toucher(id, maintenant());
      toucher('sensor.fontaine_filtre', 100);
      toucher('sensor.fontaine_jours_de_filtre', 30);
    }
    /* Un chauffage touché d'ailleurs — une consigne, l'interrupteur d'un
     * module — : le moteur du chauffage le lit, comme le serveur suit l'état
     * de ce qu'il pilote. */
    if (toucheChauffageDemo(id)) evaluerChauffageDemo(contexteChauffage());
    return Promise.resolve();
  };
  /* Une prise basculée (chantier Prises, § 10) : sa puissance suit — rien
   * coupée, celle de son appareil allumée —, et le logbook garde le geste, au
   * nom du compte de la démo. Le pont de Zigbee2MQTT referme l'appairage de
   * lui-même, comme le vrai, au bout de 254 s. */
  const gestePriseDemo = (x) => {
    if (x === PONT_DEMO && states[x] && states[x].state === 'on') {
      setTimeout(() => { if (states[x] && states[x].state === 'on') toucher(x, 'off'); }, 254000);
      return;
    }
    if (!PRISES_DEMO.includes(x) || !states[x]) return;
    const on = states[x].state === 'on';
    toucher(capteursPriseDemo(x).power, on ? String(Math.round(wattsPriseDemo(x, Date.now()) * 10) / 10 || 0.6) : '0');
    PRISES_GESTES.push({ when: Date.now() / 1000, entity_id: x, state: on ? 'on' : 'off', name: states[x].attributes.friendly_name, context_id: 'demo-' + Date.now(), context_user_id: 'demo' });
  };
  /* Le minuteur d'une prise ou d'une lumière (chantiers Prises, § 6.3 et 10 ; Lumières, § 9) : sa pose se
   * note au journal de Loggia ; à l'échéance, l'appareil s'éteint et le journal le dit. Une lumière, éteinte
   * par le serveur, n'a aucun compte au carnet : c'est la ligne du minuteur qui dit « Loggia ». */
  const lecteurDemo = (x) => x.indexOf('media_player.') === 0;
  // Allumé : `on` pour une lampe ou une prise ; un lecteur, tout sauf éteint, en veille ou muet.
  const allumeDemo = (x) => !!states[x] && (lecteurDemo(x) ? ['off', 'standby', 'unavailable', 'unknown'].indexOf(states[x].state) < 0 : states[x].state === 'on');
  const armerMinuteurDemo = (x) => {
    const fin = MIN_DEMO[x] ? MIN_DEMO[x].fin : 0;
    setTimeout(() => {
      if (!MIN_DEMO[x] || MIN_DEMO[x].fin !== fin || !allumeDemo(x)) return;
      delete MIN_DEMO[x];
      if (lecteurDemo(x)) {
        // Un lecteur (ADR 0341) : la règle du serveur — la TV s'éteint, une Echo s'arrête de jouer, et seulement si elle joue encore.
        const f = finMinuteurLecteurDemo(states[x].attributes.supported_features, metaMediaDemo(x).platform);
        if (f.quoi === 'arreter' && ['playing', 'buffering'].indexOf(states[x].state) < 0) return;
        gesteMediaDemo(states, 'media_player', f.service, { entity_id: x }, Date.now()).forEach(([y, etat, attrs]) => toucher(y, etat, attrs));
        PRISES_JOURNAL.push(ligneJournal({ module: 'minuteurs', regle: 'minuteur', quoi: f.quoi, cibles: [x], n: 1, motif: 'minuteur', detail: '', simule: false, ts: Date.now() / 1000 }));
        return;
      }
      if (lampeDemo(x)) { if (gesteLumiereDemo(states, x, 'turn_off', {}, { utilisateur: null })) el.hass = { ...el.hass, states: { ...states } }; }
      else toucher(x, 'off');
      gestePriseDemo(x);
      PRISES_JOURNAL.push(ligneJournal({ module: 'minuteurs', regle: 'minuteur', quoi: 'eteindre', cibles: [x], n: 1, motif: 'minuteur', detail: '', simule: false, ts: Date.now() / 1000 }));
    }, Math.max(0, fin * 1000 - Date.now()));
  };
  const minuteurDemo = (x, minutes) => {
    if (!PRISES_DEMO.includes(x) && !lampeDemo(x) && !lecteurDemo(x)) return;
    const n = Math.max(1, Math.min(24 * 60, Number(minutes) || 30));
    PRISES_JOURNAL.push(ligneJournal({ module: 'minuteurs', regle: 'minuteur', quoi: 'poser', cibles: [x], n: 1, motif: [['{n} min', { n }]], detail: '', simule: false, ts: Date.now() / 1000 }));
    armerMinuteurDemo(x);
  };
  // Le minuteur de l'ampoule de la chambre, posé dans sa journée (§ 9) : s'il tourne encore, il l'éteindra.
  const minuteurAmpoule = histoireLumieresAujourdhui().minuteur;
  if (minuteurAmpoule.fin * 1000 > Date.now() && states[minuteurAmpoule.id] && states[minuteurAmpoule.id].state === 'on') {
    MIN_DEMO[minuteurAmpoule.id] = { fin: minuteurAmpoule.fin, duree: MINUTEUR_LUMIERE_DEMO.minutes };
    armerMinuteurDemo(minuteurAmpoule.id);
  }
  /* Une ration partie de l'écran : l'appareil met un instant à la servir, puis le compteur du jour monte
   * (`servirDistributeurDemo`). */
  const distribuerDemo = (portions) => servirDistributeurDemo(states, portions, toucher);

  const el = document.createElement('home-assistant');
  el.hass = {
    states: { ...states },
    connected: true,
    /* La langue de la maison est celle de la démonstration (23/12). Écrite « fr » en dur, elle l'emportait sur celle du
     * navigateur : sans `?lang=`, un visiteur anglais ou allemand avait le titre et les pièces dans sa langue, et tous les
     * menus en français. */
    language: LANGUE_DEMO,
    /* La course du soleil se calcule sur la POSITION declaree par Home
     * Assistant, et `SunArc` refuse de dessiner un arc faux sans elle : la
     * demonstration montrait donc une maison sans arc ni pastilles — « il
     * manque les valeurs sur la maison » (02/10).
     *
     * Paris, parce qu'il faut bien un point et que celui-la n'appartient a
     * personne. La maison de demonstration est inventee ; sa position aussi. */
    // La version d'un Home Assistant récent (tranche robots 2, R4) : `spot_area` attend une liste depuis 2026.3.
    config: { latitude: 48.8566, longitude: 2.3522, time_zone: 'Europe/Paris', version: '2026.10.1' },
    user: { id: ID_COMPTE_DEMO, name: 'Démo', is_admin: !ordinaire },
    /* Le websocket n'existe pas ici — sauf pour les PRÉVISIONS météo, que la
     * vue Météo demande par service. Sans elles, sa bannière n'aurait ni
     * heures ni semaine, et la démonstration montrerait une vue à moitié
     * vide qui ne ressemble à rien de réel. */
    callWS: (envoye) => {
      /* Comme la vraie bibliothèque (home-assistant-js-websocket), le numéro
       * du message ÉCRASE tout champ `id`. Une commande qui y rangeait autre
       * chose — le lancement d'un scénario — marchait ici et échouait chez
       * tout le monde (audit du 03/10). */
      const msg = (envoye && typeof envoye === 'object') ? { ...envoye, id: ++numeroMessageDemo } : envoye;
      if (msg && msg.type === 'call_service' && msg.domain === 'weather' && msg.service === 'get_forecasts') {
        const type = (msg.service_data && msg.service_data.type) || 'hourly';
        return Promise.resolve({ response: { 'weather.maison': { forecast: previsionsDemo(type) } } });
      }
      /* Meme raison que les previsions : sans reponse ici, la section
       * Interrupteurs ne montrerait qu'un message d'erreur, alors qu'elle est
       * justement ce qu'il y a a voir. Un variateur Hue et un bouton IKEA,
       * l'un regle et l'autre pas. */
      /* Le navigateur de medias : sans reponse ici, il n'aurait qu'un message
       * d'erreur a montrer, alors que c'est l'arbre qu'il faut voir. Deux
       * niveaux suffisent a rendre la navigation credible. */
      /* `todo.get_items` : le contenu d'une liste ne se pousse pas, il se
       * demande. Sans reponse ici, la carte Rappels resterait vide. */
      // Open Plantbook (ADR 0390) : la recherche et la fiche d'une espèce, un instant plus tard, comme un service qui part sur Internet.
      if (msg && msg.type === 'call_service' && msg.domain === 'openplantbook' && (msg.service === 'search' || msg.service === 'get')) {
        const rep = plantbookDemo(msg.service, msg.service_data);
        return new Promise((ok) => { setTimeout(() => ok({ context: { id: 'demo' }, response: rep }), msg.service === 'search' ? 450 : 300); });
      }
      // Le capteur Workday (lot E, ADR 0407, C8) : « tel jour est-il ouvré ? », d'après la semaine et les jours fériés de la démo.
      if (msg && msg.type === 'call_service' && msg.domain === 'workday' && msg.service === 'check_date') {
        const cible = (msg.target && msg.target.entity_id) || 'binary_sensor.jour_ouvre';
        const [a, mo, jr] = String((msg.service_data || {}).check_date || '').split('-').map(Number);
        return Promise.resolve({ context: { id: 'demo' }, response: { [cible]: { workday: ouvreDemo(new Date(a, mo - 1, jr)) } } });
      }
      if (msg && msg.type === 'call_service' && msg.domain === 'todo' && msg.service === 'get_items') {
        const cible = (msg.target && msg.target.entity_id) || '';
        const statuts = ((msg.service_data || {}).status) || ['needs_action'];
        return Promise.resolve({ response: { [cible]: { items: todosDemo(cible).filter(t => statuts.indexOf(t.status) >= 0) } } });
      }
      if (msg && msg.type === 'media_player/browse_media') {
        if (msg.entity_id === 'media_player.spotify_demo') {
          /* Comme l'intégration officielle (ADR 0346) : à l'arrêt, le lecteur ne déclare plus que le choix de l'enceinte, et
           * Home Assistant refuse de le parcourir. Les playlists passent par le composant (`loggia/spotify/playlists`). */
          const lu = states[msg.entity_id];
          if (!lu || (lu.state !== 'playing' && lu.state !== 'paused')) return Promise.reject({ code: 'not_supported', message: 'Player does not support browsing media' });
          return Promise.resolve(parcoursSpotifyDemo(msg.media_content_id));
        }
        return Promise.resolve(parcoursDemo(msg.media_content_id));
      }
      if (msg && msg.type === 'loggia/scenarios/etat') return Promise.resolve(scenariosDemo(states));
      if (msg && msg.type === 'loggia/scenarios/config') return Promise.resolve({ config: scenariosPatch(msg.patch), etat: scenariosDemo(states) });
      // Ranger (audit du 03/10) : la commande ouverte a tout compte ne touche qu'a l'ordre.
      if (msg && msg.type === 'loggia/scenarios/ordre') return Promise.resolve({ ordre: scenariosPatch({ ordre: msg.ordre }).ordre, etat: scenariosDemo(states) });
      if (msg && msg.type === 'loggia/scenarios/lancer') return Promise.resolve(scenariosLancer(msg.scenario, states, publier));
      if (msg && typeof msg.type === 'string' && msg.type.indexOf('loggia/wifi/') === 0) return wifiDemoRepondre(msg, !ordinaire);
      if (msg && typeof msg.type === 'string' && msg.type.indexOf('loggia/acces/') === 0) return accesDemoRepondre(msg, !ordinaire);
      if (msg && msg.type === 'loggia/scenarios/arreter') return Promise.resolve(scenariosArreter(msg.scenario, states, publier));
      if (msg && msg.type === 'loggia/scenarios/capturer') return Promise.resolve(scenariosCapturer(msg, states));
      if (msg && msg.type === 'loggia/interrupteurs/etat') return Promise.resolve(interDemo());
      if (msg && msg.type === 'loggia/interrupteurs/ecouter') {
        const duree = Math.max(0, Math.min(900, Number(msg.duree) || 0));
        INTER_ECOUTE.fin = duree ? Date.now() + duree * 1000 : 0;
        return Promise.resolve({ ecoute: interEcoute() });
      }
      if (msg && msg.type === 'loggia/interrupteurs/affecter') {
        return Promise.resolve({ affectations: interAffecter(msg) });
      }
      if (msg && msg.type === 'loggia/volets/etat') return Promise.resolve(voletsDemo(states));
      if (msg && msg.type === 'loggia/volets/config') {
        // Un compte ordinaire est refusé comme `require_admin` (chantier Volets, V10).
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        return Promise.resolve({ config: voletsPatch(msg.patch) });
      }
      if (msg && msg.type === 'loggia/volets/manoeuvres') return manoeuvresVoletsDemo(msg, states);
      /* Les prises (chantier Prises, § 6.1 et 10) : l'état, ouvert à tout compte ; la configuration,
       * refusée au compte ordinaire comme `require_admin` ; le logbook d'une prise, contextes compris. */
      if (msg && msg.type === 'loggia/prises/etat') return Promise.resolve(prisesDemo());
      if (msg && msg.type === 'loggia/prises/config') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        return Promise.resolve({ config: prisesPatch(msg.patch), etat: prisesDemo() });
      }
      // Le journal de la journée (lot E, ADR 0407, C7) : toute la maison, sans `entity_ids`.
      if (msg && msg.type === 'logbook/get_events' && !Array.isArray(msg.entity_ids)) return Promise.resolve(journalMaisonDemo(msg, states));
      if (msg && msg.type === 'logbook/get_events') return Promise.resolve(logbookPrisesDemo(msg, states));
      // Le carnet des lumières (chantier Lumières, § 6.2) : ouvert à tout compte, d'après leur histoire et les gestes de la session.
      if (msg && msg.type === 'loggia/lumieres/etat') return Promise.resolve(lumieresDemo(states));
      if (msg && msg.type === 'loggia/lumieres/journal') return journalLumiereDemo(msg, states);
      /* Le carnet de l'eau (chantier IoT, étape 3) : ouvert à tout compte ; « Fermer en cas de fuite », refusé au compte ordinaire comme
       * `require_admin`, ne réécrit que sa valeur dans la configuration du magasin. */
      if (msg && msg.type === 'loggia/eau/etat') return Promise.resolve(eauEtatDemo(states, lireCfgDemo('loggia_alertes')));
      if (msg && msg.type === 'loggia/eau/regle') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        const avant = lireCfgDemo('loggia_alertes') || {};
        const actions = avant.actions || {};
        faux.setItem('loggia_alertes', JSON.stringify({ ...avant, actions: { ...actions, vanne: { ...(actions.vanne || {}), actif: !!msg.actif } } }));
        return Promise.resolve(eauEtatDemo(states, lireCfgDemo('loggia_alertes')));
      }
      /* Qui reçoit quoi (chantier G2 ; ADR 0301) : aux administrateurs, comme le vrai composant. */
      if (msg && msg.type === 'loggia/notifications/destinataires') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        return Promise.resolve(destinatairesDemo(states, lireCfgDemo('loggia_alertes')));
      }
      /* « C'est sorti » (chantier G2 ; ADR 0301) : rangé dans la configuration de la démo, comme le composant le
       * range dans la partie commune ; ouvert à tout compte. */
      if (msg && msg.type === 'loggia/collecte/sorti') {
        const avant = lireCfgDemo('loggia_collecte') || {};
        const etat = { sorti: msg.sorti ? msg.date : (avant.sorti === msg.date ? '' : (avant.sorti || '')), rappele: avant.rappele || '' };
        faux.setItem('loggia_collecte', JSON.stringify(etat));
        return Promise.resolve(etat);
      }
      /* « Où est mon téléphone ? » (lot C, ADR 0405, C22 ; chacun le sien, lot C2, ADR 0414) : Camille et Alex ont un téléphone
       * découvert, comme dans les destinataires. Comme le serveur : un compte ordinaire ne fait sonner que SA personne (celle dont
       * `user_id` est le compte, Alex) et ne voit qu'elle dans la liste ; un administrateur les voit toutes. La démo ne fait rien
       * sonner : elle répond comme le composant, une sonnerie toutes les 30 s par personne. */
      if (msg && msg.type === 'loggia/telephones') return Promise.resolve({ personnes: telephonesDemo(states, ordinaire) });
      if (msg && msg.type === 'loggia/telephone/sonner') return sonnerDemo(msg.person, states, ordinaire);
      // Les services notify : ceux que la section Alertes propose comme cible.
      if (msg && msg.type === 'get_services') return Promise.resolve({ notify: { mobile_app_telephone_de_camille: {}, mobile_app_telephone_d_alex: {}, notify: {}, persistent_notification: {} } });
      if (msg && msg.type === 'loggia/fenetres/etat') return Promise.resolve(fenetresDemo());
      if (msg && msg.type === 'loggia/fenetres/config') {
        return Promise.resolve({ config: fenetresPatch(msg.patch) });
      }
      /* Sans zones, aucune regle par piece n'est proposable : c'est la zone
       * qui dit quel radiateur est dans la meme piece que quelle fenetre. */
      if (msg && msg.type === 'loggia/presence/etat') return Promise.resolve(presenceDemo());
      if (msg && msg.type === 'loggia/presence/config') {
        return Promise.resolve({ config: presencePatch(msg.patch) });
      }
      if (msg && msg.type === 'loggia/habitee/etat') return Promise.resolve(habiteeDemo());
      if (msg && msg.type === 'loggia/habitee/config') {
        const config = habiteePatch(msg.patch);
        return Promise.resolve({ config, etat: habiteeDemo() });
      }
      if (msg && msg.type === 'loggia/nuit/etat') return Promise.resolve(nuitDemo());
      if (msg && msg.type === 'loggia/nuit/config') {
        return Promise.resolve({ config: nuitPatch(msg.patch) });
      }
      /* Le mode enfant (chantier Mode enfant, § 10) : ses six commandes, avec les droits du vrai composant ; un réglage réécrit la
       * configuration commune dans le magasin, comme `loggia/config/suivre` le ferait chez lui. */
      const enfant = repondreEnfantDemo(msg, states, { ordinaire, ecrireCfg: (c) => faux.setItem('loggia_enfant', JSON.stringify(c)), toucher });
      if (enfant) return enfant;
      // Le code de la maison : vérifié ici, les essais comptés ; un code juste vaut laissez-passer cinq minutes (E2 B).
      const pin = repondrePinDemo(msg, { ecrireCfg: (k, v) => faux.setItem(k, JSON.stringify(v)) });
      if (pin) return pin;
      /* Les minuteurs d'extinction, comme le vrai composant (`minuteurs.py`) :
       * une heure de fin par appareil, et l'heure du serveur pour le décompte. */
      if (msg && msg.type === 'loggia/minuteurs/etat') return Promise.resolve(minuteursDemo());
      // Le planning des purificateurs (ADR 0387), comme `purificateurs.py`, en mémoire.
      if (msg && msg.type === 'loggia/purificateurs/etat') return Promise.resolve(etatPurificateursDemo());
      if (msg && msg.type === 'loggia/purificateurs/regler') return reglerPurificateurDemo(msg, states);
      if (msg && msg.type === 'loggia/minuteurs/poser') {
        const r = minuteursPoser(msg.entity_id, msg.minutes);
        minuteurDemo(msg.entity_id, msg.minutes);
        return Promise.resolve(r);
      }
      if (msg && msg.type === 'loggia/minuteurs/annuler') { delete MIN_DEMO[msg.entity_id]; return Promise.resolve(minuteursDemo()); }
      // Les playlists du compte Spotify (ADR 0346), comme le vrai composant : que Spotify joue ou non.
      if (msg && msg.type === 'loggia/spotify/playlists') {
        if (!states[msg.entity_id]) return Promise.reject(refusDemo('spotify_compte_absent', 'compte Spotify introuvable'));
        return Promise.resolve(parcoursSpotifyDemo('spotify://demo/current_user_playlists'));
      }
      /* Spotify (ADR 0344), comme le vrai composant (`spotify.py`) : l'enceinte choisie, puis la playlist ; une enceinte que
       * Spotify ne voit pas est refusée par son code, sans rien jouer. */
      if (msg && msg.type === 'loggia/spotify/jouer') {
        const cur = states[msg.entity_id];
        if (!cur) return Promise.reject(refusDemo('spotify_compte_absent', 'compte Spotify introuvable'));
        // L'écran envoie une URI déjà lue (spotify.js) : la démo n'importe rien de plus, elle est dans le boot.
        const uri = (String(msg.uri || '').match(/spotify:(?:playlist|album):[A-Za-z0-9]{10,40}/) || [])[0] || null;
        if (!uri) return Promise.reject(refusDemo('spotify_lien', 'lien Spotify illisible'));
        if (msg.sortie && (cur.attributes.source_list || []).indexOf(msg.sortie) < 0) return Promise.reject(refusDemo('spotify_enceinte_absente', 'enceinte absente de Spotify Connect : ' + msg.sortie));
        const titre = (PLAYLISTS_SPOTIFY_DEMO.find(([, id]) => uri === 'spotify:playlist:' + id) || [])[0] || 'Top Hits Kids';
        toucher(msg.entity_id, 'playing', { source: msg.sortie || cur.attributes.source, media_title: titre, media_playlist: titre, media_content_id: uri, media_content_type: 'playlist' });
        return Promise.resolve({ uri, sortie: msg.sortie || null });
      }
      // Les rappels d'un conseil d'énergie (usage étape 11), comme le vrai composant (`rappels.py`).
      // Les tâches qui reviennent (ADR 0401, M15), comme le vrai composant (`recurrences.py`).
      if (msg && msg.type === 'loggia/recurrences/etat') return Promise.resolve({ regles: JSON.parse(JSON.stringify(recDemo)) });
      if (msg && msg.type === 'loggia/recurrences/creer') {
        const uid = 'ajout-' + todoAjoutes.length;
        todoAjoutes.push({ liste: msg.entity_id, item: { uid, summary: String(msg.titre), status: 'needs_action', due: msg.premiere || recSuivante(msg.n, msg.unite) } });
        (recDemo[msg.entity_id] = recDemo[msg.entity_id] || {})[uid] = { n: msg.n, unite: msg.unite };
        toucher(msg.entity_id, String(todosAFaire(msg.entity_id).length), {}); diffuserTodos(msg.entity_id);
        return Promise.resolve({ regles: JSON.parse(JSON.stringify(recDemo)) });
      }
      if (msg && msg.type === 'loggia/recurrences/retirer') {
        if (recDemo[msg.entity_id]) delete recDemo[msg.entity_id][msg.uid];
        return Promise.resolve({ regles: JSON.parse(JSON.stringify(recDemo)) });
      }
      // Le carnet des remplacements (lot J, K18) : lire, noter — la démo ne presse aucun bouton, elle note.
      if (msg && msg.type === 'loggia/remplacements/etat') return Promise.resolve(remplacementsVue(msg.pieces));
      if (msg && msg.type === 'loggia/remplacements/noter') {
        if (!states[msg.piece] || !/^(sensor|number)\./.test(msg.piece)) return Promise.reject({ code: 'invalid_format', message: 'piece inconnue' });
        remplacementsDemo.push({ t: Date.now() / 1000, piece: msg.piece, nom: String(msg.nom).slice(0, 60), remise: msg.remise === true });
        if (remplacementsDemo.length > 300) remplacementsDemo.shift();
        return Promise.resolve(remplacementsVue(msg.pieces || [msg.piece]));
      }
      if (msg && msg.type === 'loggia/rappels/etat') return Promise.resolve(rappelsDemo());
      if (msg && msg.type === 'loggia/rappels/poser') return Promise.resolve(rappelPoserDemo(msg));
      if (msg && msg.type === 'loggia/rappels/annuler') {
        const i = RAP_DEMO.findIndex(r => r.id === msg.id_rappel);
        if (i >= 0) RAP_DEMO.splice(i, 1);
        return Promise.resolve(rappelsDemo());
      }
      /* Le test d'une sirene, comme le vrai composant (`sirene.py`) : le
       * serveur l'allume et l'eteint trois secondes plus tard, ecran ouvert
       * ou non. La sirene de la demo ne gere pas la duree : c'est le cas tenu. */
      if (msg && msg.type === 'loggia/sirene/tester') {
        const sid = msg.entity_id;
        if (!states[sid]) return Promise.reject({ code: 'invalid_format', message: 'entite inconnue' });
        toucher(sid, 'on');
        setTimeout(() => toucher(sid, 'off'), 3000);
        const maintenant = Date.now() / 1000;
        return Promise.resolve({ entity_id: sid, duree: 3, fin: maintenant + 3, maintenant });
      }
      if (msg && msg.type === 'loggia/robots/etat') return Promise.resolve(robotsDemo(states, lireCfgDemo('loggia_entities')));
      if (msg && msg.type === 'loggia/robots/config') return Promise.resolve({ config: robotsPatch(msg.patch) });
      /* Un départ (chantier IoT, I3 A) : le robot part, le carnet ouvre le passage avec ses pièces ; les refus du vrai composant,
       * leurs codes avec. L'état rendu est celui de `loggia/robots/etat`. */
      if (msg && msg.type === 'loggia/robots/lancer') return lancerRobotDemo(states, msg, toucher, lireCfgDemo('loggia_entities'));
      /* La roue de la popup (passe bis 2 du 20/10) : le rôle seul, fondu dans la description du magasin de la démo — administrateurs,
       * comme chez le vrai (`require_admin`) ; l'état rendu porte les rôles désignés, et la fiche le pose. */
      if (msg && msg.type === 'loggia/robots/scripts') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        let suite;
        try { suite = designerScriptDemo(lireCfgDemo('loggia_entities'), msg.role, msg.script); } catch (e) { return Promise.reject({ code: e.code || 'invalid_format', message: e.message }); }
        faux.setItem('loggia_entities', JSON.stringify(suite));
        return Promise.resolve(robotsDemo(states, suite));
      }
      /* Le distributeur (ADR 0155) : l'état, ouvert à tout compte, et le
       * planning de Loggia, réservé aux administrateurs (`require_admin`). La
       * configuration est relue au magasin mémoire à chaque appel. */
      if (msg && msg.type === 'loggia/distributeurs/etat') return Promise.resolve(distributeursDemo(states, lireCfgDemo('loggia_feeder')));
      if (msg && msg.type === 'loggia/distributeurs/config') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        try { return Promise.resolve({ config: distributeursPatch(msg.patch), etat: distributeursDemo(states, lireCfgDemo('loggia_feeder')) }); }
        catch (e) { return Promise.reject(e); }
      }
      /* Le planning de chauffe (chantier Chauffage, plan 2) : ses quatre
       * commandes au faux moteur — la forme exacte du serveur, ses refus, et
       * `?compte=ordinaire` refusé comme `require_admin`. */
      const chauffage = repondreChauffageDemo(msg, contexteChauffage());
      if (chauffage) return chauffage;
      if (msg && msg.type === 'loggia/veilles/etat') return Promise.resolve(veillesDemo(states));
      if (msg && msg.type === 'loggia/confort/etat') return Promise.resolve(confortDemo());
      if (msg && msg.type === 'loggia/confort/config') {
        if (ordinaire) return Promise.reject({ code: 'unauthorized', message: 'Unauthorized' });
        return Promise.resolve(confortPatch(msg.patch));
      }
      if (msg && msg.type === 'loggia/regles/etat') return Promise.resolve(reglesDemo(states));
      if (msg && msg.type === 'loggia/regles/degeler') {
        const etait = msg.entity_id in GELS_DEMO;
        delete GELS_DEMO[msg.entity_id];
        return Promise.resolve({ entity_id: msg.entity_id, etait_gele: etait, gels: { ...GELS_DEMO } });
      }
      if (msg && msg.type === 'loggia/veilles/config') {
        return Promise.resolve({ config: veillesPatch(msg.patch) });
      }
      /* Modifier et supprimer un rendez-vous : les seules commandes du
       * dashboard qui ne passent pas par un service. Sans elles ici, le geste
       * echouerait sur « pas de composant serveur » et la demo montrerait un
       * bouton qui ne fait rien. */
      if (msg && msg.type === 'calendar/event/delete') {
        calSupprimes.add(msg.uid);
        return Promise.resolve({});
      }
      /* Modifier et creer par WebSocket : la demo n'accepte que la forme de Home Assistant — `dtstart`/`dtend` (une date, ou une
       * date-heure avec son decalage), jamais les cles du service. Une cle de service ici ferait croire a la demo ce que le
       * vrai serveur refuse (ADR 0401). */
      if (msg && (msg.type === 'calendar/event/update' || msg.type === 'calendar/event/create')) {
        const ev = msg.event || {};
        if (!ev.dtstart || !ev.dtend || !ev.summary) return Promise.reject({ code: 'invalid_format', message: 'required key not provided' });
        const jour = !String(ev.dtstart).includes('T');
        const patch = {
          summary: ev.summary,
          start: jour ? { date: ev.dtstart } : { dateTime: ev.dtstart },
          end: jour ? { date: ev.dtend } : { dateTime: ev.dtend },
          location: ev.location || undefined, description: ev.description || undefined, rrule: ev.rrule || undefined,
        };
        if (msg.type === 'calendar/event/update') calModifies.set(msg.uid, patch);
        else calCrees.push({ cal: msg.entity_id, ev: { uid: 'cree-' + calCrees.length, ...patch } });
        return Promise.resolve({});
      }
      /* L'assistant de demonstration. Il ne pense rien : il rend un historique
       * court, puis recopie mot a mot une reponse ecrite d'avance. Ce qui se
       * montre ici n'est pas son intelligence, c'est le chemin — l'orbe qui
       * change d'etat, la bulle qui se remplit, l'arret qui arrete. */
      if (msg && msg.type === 'demo/info') return Promise.resolve({ addon: { version: 'demo' }, identity: null, phases: [], profile: null });
      if (msg && msg.type === 'demo/history') {
        return Promise.resolve({ conversation_id: 'demo-1', messages: [
          { role: 'user', text: parole('question'), ts: Date.now() - 7 * 60000 },
          { role: 'assistant', text: parole('meteo'), ts: Date.now() - 7 * 60000 + 4000 },
        ] });
      }
      if (msg && msg.type === 'demo/cancel') return Promise.resolve({});
      /* L'API commune de Home Assistant, celle des entites de conversation
       * qui n'ont pas de protocole a elles : une reponse d'un bloc, sans
       * historique ni flux. */
      if (msg && msg.type === 'conversation/process') {
        return new Promise((ok) => setTimeout(() => ok({
          conversation_id: msg.conversation_id || 'demo-assist',
          response: { response_type: 'action_done', language: LANGUE_DEMO, data: {}, speech: { plain: {
            speech: parole('agent'),
          } } },
        }), 600));
      }
      if (msg && msg.type === 'loggia/discovery') return Promise.resolve({ index: indexDemo(states) });
      // Le tableau Énergie de Home Assistant, et sa prévision solaire (chantier G3, ADR 0302).
      if (msg && msg.type === 'energy/get_prefs') return Promise.resolve(prefsEnergieDemo());
      if (msg && msg.type === 'energy/solar_forecast') return Promise.resolve(previsionSolaireDemo());
      /* Les versions précédentes (ADR 0285) : la liste, pour voir la ligne de
       * Paramètres › À propos. Rendre en est une ÉCRITURE de la configuration,
       * et la démo n'en a pas de composant : elle répond ce qu'elle répond à
       * `loggia/config/set`, le refus final ci-dessous. */
      if (msg && msg.type === 'loggia/versions/liste') return Promise.resolve(versionsDemo());
      if (msg && msg.type === 'loggia/versions/rendre') return Promise.reject(new Error('démonstration : pas de composant serveur'));
      /* La vue Systeme (ADR 0037) : sans ces reponses elle ne montrerait que
       * ses tuiles, alors que les versions, les modules et le journal sont
       * justement ce qu'il y a a voir. */
      if (msg && msg.type === 'supervisor/api') return superviseurDemo(msg);
      if (msg && msg.type === 'system_log/list') return Promise.resolve(erreursDemo());
      if (msg && msg.type === 'cloud/status') return Promise.resolve({ logged_in: true, cloud: 'connected' });
      // La santé du système (lot H, ADR 0410) : les sauvegardes et leurs emplacements, les entrées de configuration (administrateur).
      if (msg && msg.type === 'backup/info') return Promise.resolve(sauvegardesDemo());
      if (msg && msg.type === 'backup/agents/info') return Promise.resolve(agentsSauvegardeDemo());
      if (msg && msg.type === 'config_entries/get') return Promise.resolve(entreesConfigDemo());
      /* L'historique au-dela de vingt-quatre heures (06/10) : la vue Energie
       * lit les statistiques longue duree, et la demo en fabrique une annee
       * plausible -- meme journee, meme valeur, sinon le calendrier scintille. */
      if (msg && msg.type === 'recorder/statistics_during_period') return Promise.resolve(statistiquesDemo(msg));
      return Promise.reject(new Error('démonstration : pas de composant serveur'));
    },
    /* `connection.subscribeMessage` : le seul endroit ou la demo doit imiter
     * un FLUX et non une reponse. L'assistant repond mot a mot ; rendre la
     * phrase d'un bloc montrerait autre chose que ce qui se passe vraiment. */
    connection: {
      subscribeMessage: (rappel, msg) => {
        if (msg && msg.type === 'logbook/event_stream') {
          /* Le journal de la demo : ce que les detecteurs de la camera de
           * l'entree ont vu — un mouvement il y a trois minutes, quelqu'un il
           * y a quarante et une. De quoi faire parler la tuile (ADR 0031). */
          const ids = Array.isArray(msg.entity_ids) ? msg.entity_ids : null;
          const ilYA = (min) => (Date.now() - min * 60000) / 1000;
          // Le nom de l'événement, traduit comme celui de l'état (audit du 03/10) :
          // la carte d'activité le lit en premier, et il restait français.
          const vus = [
            { when: ilYA(3), entity_id: 'binary_sensor.camera_entree_mouvement', state: 'on', name: etiquette('Caméra entrée Mouvement') },
            { when: ilYA(2.5), entity_id: 'binary_sensor.camera_entree_mouvement', state: 'off', name: etiquette('Caméra entrée Mouvement') },
            { when: ilYA(41), entity_id: 'binary_sensor.camera_entree_personne', state: 'on', name: etiquette('Caméra entrée Personne') },
            { when: ilYA(40), entity_id: 'binary_sensor.camera_entree_personne', state: 'off', name: etiquette('Caméra entrée Personne') },
            // La sonnette et le colis (ADR 0312) : l'état d'un `event` est l'instant de l'événement.
            { when: ilYA(4), entity_id: 'event.camera_entree_sonnette', state: new Date(ilYA(4) * 1000).toISOString(), name: etiquette('Caméra entrée Sonnette') },
            { when: ilYA(25), entity_id: 'event.camera_entree_colis', state: new Date(ilYA(25) * 1000).toISOString(), name: etiquette('Caméra entrée Colis') },
            // La caméra elle-même et l'alarme (31/12, ADR 0447) : le journal de la sécurité écrivait « idle » et « disarmed ».
            { when: ilYA(52), entity_id: 'camera.entree', state: 'recording', name: etiquette('Caméra entrée') },
            { when: ilYA(50), entity_id: 'camera.entree', state: 'idle', name: etiquette('Caméra entrée') },
            { when: ilYA(190), entity_id: 'alarm_control_panel.maison', state: 'armed_away', name: etiquette('Alarme') },
            { when: ilYA(133), entity_id: 'alarm_control_panel.maison', state: 'disarmed', name: etiquette('Alarme') },
            // Les détecteurs de présence de sa maquette « Cartes capteurs » (chantier Capteurs, étapes 2 et 3, § 12) : ce que la carte Présence lit.
            ...journalCapteursDemo(Date.now()),
          ].filter(e => !ids || ids.indexOf(e.entity_id) >= 0);
          let mort = false;
          setTimeout(() => { if (!mort && vus.length) rappel({ events: vus }); }, 120);
          return Promise.resolve(() => { mort = true; });
        }
        /* Le contenu d'une liste, poussé : une livraison tout de suite, puis une à chaque geste (ADR 0401). */
        if (msg && msg.type === 'todo/item/subscribe') {
          const abonnes = todoAbonnes.get(msg.entity_id) || new Set();
          todoAbonnes.set(msg.entity_id, abonnes);
          abonnes.add(rappel);
          setTimeout(() => { if (abonnes.has(rappel)) rappel({ items: todosDemo(msg.entity_id) }); }, 60);
          return Promise.resolve(() => { abonnes.delete(rappel); });
        }
        /* Les previsions de la carte meteo du rail (ADR 0038) : un abonnement,
         * comme sur une vraie installation — une livraison, puis le silence. */
        if (msg && msg.type === 'weather/subscribe_forecast') {
          let mort = false;
          setTimeout(() => { if (!mort) rappel({ type: msg.forecast_type, forecast: previsionsDemo(msg.forecast_type) }); }, 120);
          return Promise.resolve(() => { mort = true; });
        }
        /* Ce que l'enregistreur dit de sa base (vue Systeme) : le flux rend ce
         * qu'il sait, puis se termine. */
        if (msg && msg.type === 'system_health/info') {
          let mort = false;
          setTimeout(() => {
            if (mort) return;
            rappel({ type: 'initial', data: { recorder: { info: { estimated_db_size: '1433.60 MiB', database_engine: 'mysql', database_version: '11.4.2-MariaDB' } } } });
            rappel({ type: 'finish' });
          }, 150);
          return Promise.resolve(() => { mort = true; });
        }
        /* Le suivi de la configuration (ADR 0067) : un seul ecran en demo,
         * et rien n'y change d'ailleurs — l'abonnement tient, muet. */
        if (msg && msg.type === 'loggia/config/suivre') return Promise.resolve(() => {});
        if (!msg || msg.type !== 'demo/chat') return Promise.reject(new Error('démonstration : pas de composant serveur'));
        /* Trois sujets reconnus (`SUJETS_DEMO`), dans les sept langues ; le
         * reste reçoit la phrase qui dit ce qu'est la démo. Toutes dans la
         * langue de la démo (`PAROLES_DEMO`, relecture du 03/10). */
        const phrase = reponseDemo(msg.text);
        const mots = phrase.split(' ');
        let i = 0, mort = false;
        rappel({ event: 'accepted', message_id: 'demo-' + Date.now(), conversation_id: 'demo-1' });
        const suite = () => {
          if (mort) return;
          if (i >= mots.length) { rappel({ event: 'done' }); return; }
          rappel({ event: 'delta', text: (i ? ' ' : '') + mots[i++] });
          setTimeout(suite, 55);
        };
        setTimeout(suite, 700);
        return Promise.resolve(() => { mort = true; });
      },
    },
    callService,
    callApi: (methode, chemin) => {
      if (methode === 'GET' && String(chemin).indexOf('calendars/') === 0) {
        const cid = String(chemin).slice(10).split('?')[0];
        return Promise.resolve(calendrierDemo(cid));
      }
      if (methode === 'GET' && String(chemin).indexOf('history/period/') === 0) return Promise.resolve(historiqueDemo(String(chemin), states));
      if (methode === 'GET' && String(chemin).indexOf('logbook/') === 0) return Promise.resolve(logbookDemo());
      // La configuration est valide : « Redémarrer HA » reste possible (lot H, ADR 0410, S15).
      if (methode === 'POST' && chemin === 'config/core/check_config') return Promise.resolve({ result: 'valid', errors: null, warnings: null });
      return Promise.resolve({});
    },
    auth: { data: { access_token: null } },
  };
  document.documentElement.appendChild(el);

  // Un calendrier dans les états, pour que la carte Agenda se montre.
  /* Deux agendas, et un seul qui accepte qu'on y ecrive : `supported_features`
   * a 7 vaut creer + supprimer + modifier ; a 0, rien. Sans cet ecart, la demo
   * ne montrerait pas ce qui compte — les boutons n'apparaissent que la ou le
   * geste aboutira, et « Travail » reste en lecture seule comme l'est un
   * abonnement iCal. */
  states['calendar.maison'] = s('off', { friendly_name: 'Calendrier maison', supported_features: 7 });
  states['calendar.travail'] = s('off', { friendly_name: 'Travail', supported_features: 0 });
  /* Un calendrier de COLLECTE : beaucoup de communes publient un .ics, et la
   * carte Collecte sait le lire quand aucun capteur n'est designe. */
  states['calendar.collectes'] = s('off', { friendly_name: etiquette('Collectes'), supported_features: 0 });
  /* UN AGENDA VIDE (08/10). « Pourquoi dans le calendrier j'en ai qu'un seul
   * alors que sur HAOS j'en ai 4 ? » — il en avait quatre, dont trois sans
   * aucun rendez-vous sur la semaine affichee, et la liste « Mes agendas » se
   * construisait a partir des EVENEMENTS trouves : les trois etaient
   * invisibles, donc impossibles a cocher. La demonstration n'avait aucun
   * agenda vide, elle ne pouvait donc pas montrer le defaut. Celui-ci n'a
   * jamais d'evenement : il doit paraitre dans la liste, avec un zero. */
  states['calendar.anniversaires'] = s('off', { friendly_name: etiquette('Anniversaires'), supported_features: 0 });
  /* Les jours fériés et le jour ouvré (lot E, ADR 0407, C8) : un calendrier de l'intégration Holiday et un capteur Workday, reconnus à
   * leur plateforme (l'index la pose). La carte Agenda dit « Demain : week-end » le vendredi soir et le samedi ; la feuille de
   * l'agenda teinte les jours fériés. `?demo&demain=ferie` met un jour férié demain ; `?demo&demain=vacances`, des vacances en cours. */
  states['calendar.jours_feries'] = s('off', { friendly_name: 'Jours fériés', supported_features: 0 });
  states['binary_sensor.jour_ouvre'] = s(ouvreDemo(new Date()) ? 'on' : 'off', { friendly_name: 'Jour ouvré', workdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
    excludes: ['sat', 'sun', 'holiday'], days_offset: 0 });
  if (VARIANTE_DEMAIN === 'vacances') states['calendar.vacances_scolaires'] = s('on', { friendly_name: 'Vacances scolaires', supported_features: 0 });
  /* La pluie de l'heure se relit toutes les cinq minutes, comme chez Météo-France (lot E, ADR 0407, C13) : une démo restée ouverte
   * ne dit pas « prévision périmée » au bout de vingt minutes. */
  setInterval(() => { Object.assign(states, capteursMeteoFranceDemo()); el.hass = { ...el.hass, states: { ...states } }; }, 300000);

  /* Deux LISTES DE TACHES (`todo.*`) : les rappels de l'Accueil. Les categories
   * sont les listes elles-memes — chez chacun les siennes. « Partagee » est en
   * LECTURE SEULE (`supported_features` a 0) : ni « + », ni case a cocher. A 15,
   * tout est permis (creer 1 + supprimer 2 + modifier 4 + dater 8... voir
   * TodoListEntityFeature). */
  states['todo.maison'] = s('4', { friendly_name: etiquette('Maison'), supported_features: 1 | 2 | 4 | 16 | 32 });
  states['todo.courses'] = s('2', { friendly_name: etiquette('Courses'), supported_features: 1 | 2 | 4 | 8 | 64 });
  states['todo.partagee'] = s('1', { friendly_name: etiquette('Liste partagée'), supported_features: 0 });

  /* Deux entites de conversation, pour que le choix de l'assistant se montre :
   * celle de la demo, qui parle son propre protocole, et l'agent integre de
   * Home Assistant, qui passe par l'API commune. */
  states['conversation.demo'] = s('unknown', { friendly_name: 'Démo' });
  states['conversation.home_assistant'] = s('unknown', { friendly_name: 'Home Assistant' });
  /* La maison entière part ICI (27/12, ADR 0432) : la connexion naît avec une copie des états (26/12), et ce qui se déclare depuis,
   * agendas, listes de tâches, assistants, n'y était pas. L'Accueil de la démo n'avait plus ni Rappels, ni Courses, ni Agenda. */
  el.hass = { ...el.hass, states: { ...states } };

  // ── 3. Le badge ───────────────────────────────────────────────────────────
  /* Au-dessus de la barre du bas quand elle est là (`--o-navh`, sa hauteur
   * mesurée), plus la marge du bouton de l'assistant qui en dépasse au
   * milieu : posé à 10 px du bas, le badge le couvrait sur téléphone. Sans
   * barre, `--o-navh` vaut 0 et le badge reste à 10 px du bas. */
  /* Ses couleurs viennent du thème (20/09/2026) : le bleu clair écrit en dur
   * donnait 1,4:1 en mode clair, et son fond translucide prenait la teinte de
   * ce qui passait dessous. Le fond est désormais opaque — l'accent à 16 % sur
   * le fond de page — et le texte est celui du thème ; les deux premières
   * déclarations restent pour les navigateurs sans `color-mix`. */
  /* Dans la langue de la démonstration (03/10), comme ses pièces et ses
   * appareils : le badge restait en français au milieu d'une maison anglaise
   * ou polonaise. Les pages légales, elles, n'existent qu'en français
   * (`hreflang` le dit au lien). */
  const BADGE = {
    fr: ['Démo — données factices', 'Mentions légales', 'Présentation'],
    en: ['Demo — sample data', 'Legal notice', 'About Loggia'],
    de: ['Demo — Beispieldaten', 'Impressum', 'Über Loggia'],
    nl: ['Demo — fictieve gegevens', 'Juridische informatie', 'Over Loggia'],
    it: ['Demo — dati fittizi', 'Note legali', 'Presentazione'],
    es: ['Demo — datos ficticios', 'Aviso legal', 'Presentación'],
    pl: ['Demo — fikcyjne dane', 'Nota prawna', 'O Loggii'],
  };
  const [texteBadge, texteLien, textePage] = BADGE[LANGUE_DEMO] || BADGE.fr;
  const badge = document.createElement('div');
  badge.textContent = texteBadge;
  badge.style.cssText = 'position:fixed;left:50%;bottom:calc(10px + var(--o-navh, 0px) + min(var(--o-navh, 0px), 18px));transform:translateX(-50%);z-index:99999;padding:6px 14px;border-radius:999px;background:#13233d;background:color-mix(in srgb, var(--o-accent, #4f8cff) 16%, var(--o-bg, #0b101b));border:1px solid rgba(77,163,255,.4);color:#eaf0fb;color:var(--o-text, #eaf0fb);font:700 12px/1.4 system-ui,sans-serif;white-space:nowrap;pointer-events:none;';
  /* Il s'efface pendant qu'une fenêtre est ouverte (audit du 03/10) : peint
   * au-dessus de tout, il couvrait le bas de chaque feuille, et son lien
   * « Mentions légales » prenait les clics destinés aux boutons du pied. */
  badge.setAttribute('data-demo-badge', '');
  const effacement = document.createElement('style');
  // Et pendant les cinq secondes de « Annuler » (06/11, étape 7) : posé au même endroit, il en couvrait le bas et le bouton.
  // Et tant que le bandeau d'échec est là (audit du 10/12, H7) : il reste jusqu'à un appui, au même endroit.
  effacement.textContent = 'html:has([role="dialog"]) [data-demo-badge],html:has(.o-annuler) [data-demo-badge],html:has(.o-refus) [data-demo-badge]{display:none!important}';
  document.head.appendChild(effacement);
  /* Sur le site en ligne seulement, le badge mène aux pages légales
   * (`site/legal/`, ADR 0062) : la loi veut que l'éditeur et l'hébergeur d'un
   * site se trouvent depuis ce site. Sur une installation, `?demo` n'a pas ces
   * pages — le lien ne mènerait nulle part. Le badge laisse passer les clics ;
   * le lien, lui, les reprend. Trop large pour un petit téléphone, l'ensemble
   * passe sur deux lignes, chaque moitié restant entière. */
  if (import.meta.env.MODE === 'demo') {
    const texte = document.createElement('span');
    texte.textContent = badge.textContent;
    texte.style.whiteSpace = 'nowrap';
    const lien = document.createElement('a');
    lien.href = './legal/mentions-legales.html';
    lien.textContent = texteLien;
    lien.hreflang = 'fr';
    // Le rembourrage rendu par la marge : une cible de 28 px sans grossir le badge.
    lien.style.cssText = 'pointer-events:auto;color:inherit;text-decoration:underline;text-underline-offset:2px;white-space:nowrap;padding:6px 4px;margin:-6px -4px;';
    /* La page qui dit ce qu'est Loggia (`site/fr/`, `site/en/`, ADR 0415) : la démonstration montre une maison, elle
     * n'explique rien. En français pour la démo française, en anglais pour les autres langues. */
    const page = document.createElement('a');
    page.hreflang = LANGUE_DEMO === 'fr' ? 'fr' : 'en';
    page.href = './' + page.hreflang + '/';
    page.textContent = textePage;
    page.style.cssText = lien.style.cssText;
    badge.textContent = '';
    badge.append(texte, page, lien);
    // Pas de point entre les deux : à la ligne, il resterait seul en tête.
    badge.style.display = 'flex';
    badge.style.flexWrap = 'wrap';
    badge.style.justifyContent = 'center';
    badge.style.columnGap = '12px';
    // `left:50%` ne laisse que la moitié de l'écran à un bloc fixe : sans
    // largeur dite, il passait sur deux lignes même quand une seule tenait.
    badge.style.width = 'max-content';
    badge.style.maxWidth = 'calc(100vw - 20px)';
    badge.style.boxSizing = 'border-box';
    /* Dans le CORPS de la page, et nommé comme pied de page : accroché à
     * `<html>`, le lien restait hors de l'arbre que lisent les lecteurs d'écran
     * et les agents (mesuré : introuvable). */
    badge.setAttribute('role', 'contentinfo');
    document.body.appendChild(badge);
  } else {
    document.documentElement.appendChild(badge);
  }
}
