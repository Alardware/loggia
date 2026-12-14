/* ── Les tâches qui reviennent (ADR 0401, M15) ────────────────────────────
 *
 * « Détartrer la cafetière, tous les 2 mois » : une tâche de la liste de Home
 * Assistant, qui revient d'elle-même. Rien n'est gardé à part de la liste — le
 * serveur de Loggia (`recurrences.py`) ne retient que la FRÉQUENCE, sous
 * l'identifiant de l'article. Au « Fait », il remet la MÊME tâche à faire, avec
 * pour échéance le jour du « Fait » plus la fréquence.
 *
 * Ce fichier ne sert qu'à la demande (le formulaire d'un rappel, la lecture des
 * listes) : le démarrage ne le porte pas.
 */
import { tr, trN } from './i18n.js';

/** Combien de jours avant l'échéance une tâche qui revient devient « bientôt ». */
const JOURS_BIENTOT = 14;

/** Les fréquences que le formulaire propose, de la plus courte à la plus longue. */
export const FREQUENCES = [
  { n: 1, unite: 'semaines' }, { n: 1, unite: 'mois' }, { n: 2, unite: 'mois' },
  { n: 3, unite: 'mois' }, { n: 6, unite: 'mois' }, { n: 1, unite: 'ans' },
];

export const cleFrequence = (f) => f.n + ':' + f.unite;
export const depuisCle = (cle) => {
  const [n, unite] = String(cle || '').split(':');
  return n && unite ? { n: Number(n), unite } : null;
};

/** « Chaque mois », « Tous les 2 mois » : la fréquence en toutes lettres. */
export function libelleFrequence(f) {
  if (!f) return '';
  const { n, unite } = f;
  if (unite === 'jours') return trN(n, 'Chaque jour', 'Tous les {n} jours');
  if (unite === 'semaines') return trN(n, 'Chaque semaine', 'Toutes les {n} semaines');
  if (unite === 'mois') return trN(n, 'Chaque mois', 'Tous les {n} mois');
  return trN(n, 'Chaque année', 'Tous les {n} ans');
}

/** Les idées proposées à la création d'une tâche : jamais créées d'elles-mêmes, on choisit. */
export function idees() {
  return [
    { titre: tr('Détartrer la cafetière'), n: 2, unite: 'mois' },
    { titre: tr('Tester les détecteurs de fumée'), n: 6, unite: 'mois' },
    { titre: tr('Nettoyer le filtre du lave-vaisselle'), n: 1, unite: 'mois' },
    { titre: tr('Purger les radiateurs'), n: 1, unite: 'ans' },
    { titre: tr('Faire réviser la chaudière'), n: 1, unite: 'ans' },
    { titre: tr('Vérifier la pression des pneus'), n: 1, unite: 'mois' },
  ];
}

/** L'échéance est-elle dans les `JOURS_BIENTOT` prochains jours (et pas déjà passée) ? */
export function estBientot(echeance, maintenant) {
  if (!echeance) return false;
  const j = (d) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
  const reste = j(echeance) - j(maintenant);
  return reste > 0 && reste <= JOURS_BIENTOT;
}

/**
 * Les tâches avec leur fréquence : `repete` (la fréquence), `bientot`, et la
 * ligne de la catégorie qui le dit (« Maison · Chaque mois · Bientôt »).
 * `regles` est la table du serveur : `{ liste: { uid: { n, unite } } }`.
 */
export function marquerRecurrentes(taches, regles, maintenant) {
  if (!regles || !Object.keys(regles).length) return taches;
  return taches.map((t) => {
    const f = t.uid && regles[t.listeId] && regles[t.listeId][t.uid];
    if (!f) return t;
    const bientot = !t.fait && estBientot(t.echeance, maintenant);
    const dit = [t.categorie, libelleFrequence(f)].concat(bientot ? [tr('Bientôt')] : []).filter(Boolean).join(' · ');
    return { ...t, repete: f, bientot, categorie: dit };
  });
}

/** La table des fréquences, lue au serveur ; `{}` quand le serveur ne la connaît pas (composant plus ancien). */
export async function lireFrequences(hass) {
  try {
    const r = await hass.callWS({ type: 'loggia/recurrences/etat' });
    return (r && r.regles) || {};
  } catch { return {}; }
}

/** Crée la tâche et sa fréquence, côté serveur : `true` / `false`, jamais de rejet. */
export function creerRecurrente(hass, { liste, titre, frequence, jour }) {
  if (!hass || !hass.callWS) return Promise.resolve(false);
  const msg = { type: 'loggia/recurrences/creer', entity_id: liste, titre, n: frequence.n, unite: frequence.unite };
  if (jour) msg.premiere = jour;
  return Promise.resolve(hass.callWS(msg)).then(() => true, () => false);
}

/** « Ne plus répéter » : le serveur oublie la fréquence, la tâche reste dans la liste. */
export function retirerFrequence(hass, t) {
  if (!hass || !hass.callWS) return Promise.resolve(false);
  return Promise.resolve(hass.callWS({ type: 'loggia/recurrences/retirer', entity_id: t.listeId, uid: t.uid })).then(() => true, () => false);
}
