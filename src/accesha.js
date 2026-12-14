/* L'accès à Home Assistant, pour l'administrateur (lot I, ADR 0411, S7 et S8) : ce qui se CALCULE, testé à sec.
 *
 * Le serveur (`acces_ha.py`) lit le gestionnaire d'authentification de Home Assistant et rend `{ admin, maintenant, inutilise_jours,
 * comptes, jetons, refus }` ; la page (`accesha.jsx`) dessine. Ici : les deux lignes ambre de la page (S8), les mots d'un rôle,
 * le mot d'un refus de révocation, et la date depuis laquelle on compte les refus de connexion.
 *
 * Rien de ce qui sort du serveur n'est un secret : ni jeton, ni identifiant de jeton — seulement une référence opaque que
 * lui seul sait relire. Un champ que Home Assistant ne donne pas arrive `null` : jamais deviné ici non plus. */
import { tr, trN } from './i18n.js';

/** Les rôles que le serveur nomme, dans les mots de l'écran. Un rôle inconnu se lit « Utilisateur » : rien n'est inventé. */
export function libelleRole(role) {
  if (role === 'owner') return tr('Propriétaire');
  if (role === 'admin') return tr('Administrateur');
  if (role === 'lecture') return tr('Lecture seule');
  return tr('Utilisateur');
}

const estAdministrateur = (role) => role === 'owner' || role === 'admin';

/**
 * Les deux comptes de la ligne ambre : `{ sans2fa, inutilises }`.
 *  - `sans2fa` : les administrateurs ACTIFS dont la double authentification est connue pour absente (`mfa === false` ; `null`, c'est
 *    « Home Assistant ne l'a pas dit », donc rien).
 *  - `inutilises` : les jetons longue durée des administrateurs que le serveur dit inutilisés depuis 90 jours.
 * Les comptes qui ne sont pas administrateurs sont exclus des deux : un compte d'enfant n'a pas à recevoir cette pression.
 */
export function resumeAcces(etat) {
  const e = etat && typeof etat === 'object' ? etat : {};
  const comptes = Array.isArray(e.comptes) ? e.comptes : [];
  const jetons = Array.isArray(e.jetons) ? e.jetons : [];
  return {
    sans2fa: comptes.filter(c => c && estAdministrateur(c.role) && c.actif !== false && c.mfa === false).length,
    inutilises: jetons.filter(j => j && estAdministrateur(j.role) && j.inutilise === true).length,
    jours: Number.isFinite(e.inutilise_jours) && e.inutilise_jours > 0 ? e.inutilise_jours : 90,
  };
}

/** Les lignes ambre de la page : `[{ cle, texte }]`, vide quand tout va bien. Pas de geste : la double authentification se règle
 *  dans le profil de chaque compte, sous Home Assistant. */
export function lignesAcces(etat) {
  const r = resumeAcces(etat);
  const out = [];
  if (r.sans2fa > 0) out.push({ cle: 'sans2fa', texte: trN(r.sans2fa, '{n} administrateur sans double authentification', '{n} administrateurs sans double authentification') });
  if (r.inutilises > 0) out.push({ cle: 'inutilises', texte: trN(r.inutilises, '{n} jeton inutilisé depuis {j} jours', '{n} jetons inutilisés depuis {j} jours', { j: r.jours }) });
  return out;
}

/** Ce que dit l'écran quand la révocation n'a pas eu lieu. Le serveur ne nomme jamais le jeton dans son refus : l'écran, lui, le sait. */
export function messageRevocation(code) {
  switch (code) {
    case 'jeton_en_cours': return tr('C’est le jeton de cette connexion : il ne se révoque pas d’ici.');
    case 'connexion_inconnue': return tr('Cette connexion ne dit pas quel jeton elle utilise : rien n’a été révoqué.');
    case 'not_found': return tr('Ce jeton n’existe plus. La liste est relue.');
    case 'unauthorized': return tr('Réservé aux administrateurs.');
    default: return tr('Home Assistant n’a pas révoqué le jeton.');
  }
}

/**
 * La date (en secondes) depuis laquelle les refus sont comptés, à dire seulement quand elle est plus récente que la fenêtre :
 * avant, « aucun refus » ne serait pas vrai, il serait seulement « pas encore regardé ». `null` quand rien à préciser.
 */
export function suiviDepuis(refus, maintenant) {
  if (!refus || !Number.isFinite(refus.depuis) || !Number.isFinite(maintenant)) return null;
  const jours = Number.isFinite(refus.jours) && refus.jours > 0 ? refus.jours : 7;
  return refus.depuis > maintenant - jours * 86400 ? refus.depuis : null;
}
