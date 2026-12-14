/* La fiche d'une personne, sa logique (lot J, ADR 0412, K1) — pur, chargé avec la fiche (`fichepersonne.jsx`).
 *
 * Trois règles, qui valent plus que le dessin :
 *  - une personne n'est reliée à un enfant QUE par son entité `person` (le choix du parent dans le profil), jamais par un prénom ;
 *  - ses rappels ne se montrent que sur SON compte : les listes de Home Assistant ne sont pas rattachées à une personne, et les
 *    rappels de la maison sous le nom d'un autre diraient une chose fausse ;
 *  - une maison d'une seule personne n'a qu'une fiche réduite : sa présence. Rien à relier, rien à départager. */
import { tr } from './i18n.js';
import { heureCourte, dureeMinutes } from './format.js';
import { lecteurEnfant } from './enfantetat.js';

/** Les `person` de la maison, dans l'ordre de `states`. */
export const personnesDe = (S) => Object.keys(S || {}).filter(id => id.indexOf('person.') === 0);

/** La fiche complète : au moins deux personnes dans la maison. */
export const maisonDePlusieurs = (S) => personnesDe(S).length > 1;

/** La personne est le compte connecté : Home Assistant porte l'identifiant du compte sur sa `person` (`user_id`). */
export function estMonCompte(st, hass) {
  const uid = st && st.attributes ? st.attributes.user_id : null;
  return !!uid && !!hass && !!hass.user && hass.user.id === uid;
}

/** Les profils du mode enfant qui désignent cette personne : `[[ident, profil]]`, d'après `loggia/enfant/etat`. */
export function profilsDePersonne(etat, haid) {
  const p = etat && etat.profils && typeof etat.profils === 'object' ? etat.profils : {};
  return Object.keys(p).filter(ident => p[ident] && p[ident].personne === haid).map(ident => [ident, p[ident]]);
}

/** Ce que la fiche dit d'un profil, sans rien commander : `{ nom, sous }`. */
export function resumeEnfant(profil, etat) {
  const nom = profil.nom || '';
  if (!profil.actif) return { nom, sous: tr('Désactivé : aucune limite') };
  if (profil.leve_jusqua) return { nom, sous: tr('Limites levées jusqu’à {h}', { h: heureCourte(Number(profil.leve_jusqua) * 1000) }) };
  const ecrans = (Array.isArray(profil.appareils) ? profil.appareils : []).filter(a => a && a.ecran);
  if (!ecrans.length) return { nom, sous: tr('Limites en place') };
  const utilise = ecrans.reduce((s, a) => { const l = lecteurEnfant(etat, a.entite); return s + (l && l.ecran ? Number(l.ecran.utilise_s) || 0 : 0); }, 0);
  return { nom, sous: tr('{t} utilisées aujourd’hui', { t: dureeMinutes(utilise / 60) }) };
}
