/* Le nom des icônes proposées à un scénario (27/12, U31, ADR 0430).
 *
 * Un dessin de Loggia a son nom au catalogue (`NOMS_DESSINS`, dessins.js) ; un glyphe de la police n'a que son identifiant, en
 * anglais. La fiche d'un scénario écrivait donc « sparkles » sous l'icône choisie. Les quarante de `ICONES_SCENARIO` ont ici leur
 * nom, dans la langue de l'écran ; la recherche les trouve aussi : « lune », « valise ».
 *
 * Module à part : seule la fiche, chargée à la demande, en a besoin — le démarrage ne le porte pas. */
import { tr } from './i18n.js';

export const NOMS_ICONES_SCENARIO = () => ({
  sunrise: tr('Lever du soleil'), sunset: tr('Coucher du soleil'), moon: tr('Lune'), 'moon-stars': tr('Nuit étoilée'), 'cloud-moon': tr('Lune et nuage'),
  running: tr('Coureur'), exit: tr('Sortie'), 'door-open': tr('Porte ouverte'), home: tr('Maison'), key: tr('Clé'),
  film: tr('Pellicule'), clapperboard: tr('Clap de cinéma'), popcorn: tr('Popcorn'), music: tr('Musique'), headphones: tr('Casque audio'),
  radio: tr('Poste de radio'), guitar: tr('Guitare'), users: tr('Personnes'), 'glass-cheers': tr('Verres qui trinquent'), cocktail: tr('Cocktail'),
  utensils: tr('Couverts'), 'hat-chef': tr('Toque de cuisinier'), 'mug-hot': tr('Boisson chaude'), 'book-open-reader': tr('Livre ouvert'), bed: tr('Lit'),
  baby: tr('Bébé'), paw: tr('Patte d’animal'), gamepad: tr('Manette de jeu'), laptop: tr('Ordinateur portable'), briefcase: tr('Mallette'),
  'plane-departure': tr('Avion qui décolle'), 'suitcase-alt': tr('Valise'), 'umbrella-beach': tr('Parasol'), snowflake: tr('Flocon de neige'), flame: tr('Flamme'),
  power: tr('Bouton d’arrêt'), sparkles: tr('Étincelles'), broom: tr('Balai'), 'shield-check': tr('Bouclier'), palette: tr('Palette de couleurs'),
});
