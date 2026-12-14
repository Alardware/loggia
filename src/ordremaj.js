/* ── « Tout installer », un élément après l'autre, dans l'ordre (lot H, ADR 0410, S3) ──
 *
 * Pur, chargé avec les Paramètres. Jusqu'ici « Tout installer » envoyait toutes les installations d'un coup : un module
 * complémentaire, un firmware et Home Assistant lui-même partaient ensemble, sans attendre la fin de chacun. Le cas qui casse
 * est celui d'un cœur qui redémarre pendant qu'un module s'installe.
 *
 * Désormais :
 *  - l'ordre est celui d'une maison qui se met à jour avec prudence : les dépôts de modules personnalisés, les modules
 *    complémentaires, les appareils et services (leurs firmwares), le Superviseur, et Home Assistant Core EN DERNIER ;
 *  - le cœur redémarre : le système d'exploitation, lui, ne passe jamais à sa suite — deux redémarrages d'affilée —, il est
 *    laissé pour une prochaine fois (sauf s'il est seul à attendre : alors c'est lui qui ferme la marche) ;
 *  - chaque installation est ATTENDUE avant la suivante : l'appel doit rendre la main, et l'entité ne doit plus être en cours ;
 *  - la première erreur arrête tout : ce qui reste n'est pas lancé, et l'écran dit où l'on s'est arrêté ;
 *  - la sauvegarde d'avant est celle de chaque mise à jour qui la propose (bit 8, `miseajour.js`) : une sauvegarde qui échoue fait
 *    échouer son installation, donc arrête la suite.
 *
 * Une mise à jour se reconnaît à sa PLATEFORME et, pour les trois du cœur, au `title` que l'intégration pose en dur
 * (`TITRES_MAJ`, systemecalc.js) — jamais à son identifiant ni à son nom.
 */
import { tr, trN, comparerTextes } from './i18n.js';
import { TITRES_MAJ } from './systemecalc.js';

/** Le genre d'une mise à jour : `{ plateforme, titre }` → depots | modules | appareils | superviseur | core | os. */
export function genreMaj(u) {
  const p = u && u.plateforme;
  const titre = u && u.titre;
  if (p === 'hassio') {
    if (titre === TITRES_MAJ.core) return 'core';
    if (titre === TITRES_MAJ.supervisor) return 'superviseur';
    if (titre === TITRES_MAJ.os) return 'os';
    return 'modules';
  }
  if (p === 'hacs') return 'depots';
  return 'appareils';
}

const AVANT_LE_CUR = ['depots', 'modules', 'appareils', 'superviseur'];
const trier = (l) => l.slice().sort((a, b) => comparerTextes(String(a.name || a.id), String(b.name || b.id)));

/** Le plan : `{ etapes, reportees, redemarre }`. `mises` : `[{ id, name, plateforme, titre, avail, prog }]` ; seules celles à installer
 *  et pas déjà en cours comptent. `redemarre` : 'ha' (le cœur ferme la marche), 'machine' (le système seul), ou null. */
export function planInstallation(mises) {
  const pretes = (Array.isArray(mises) ? mises : []).filter(u => u && u.avail && u.prog === false);
  const parGenre = {};
  pretes.forEach(u => { const g = genreMaj(u); (parGenre[g] = parGenre[g] || []).push(u); });
  const core = trier(parGenre.core || []);
  const os = trier(parGenre.os || []);
  const etapes = [...AVANT_LE_CUR.flatMap(g => trier(parGenre[g] || [])), ...core, ...(core.length ? [] : os)];
  return { etapes, reportees: core.length ? os : [], redemarre: core.length ? 'ha' : os.length ? 'machine' : null };
}

/** La phrase qui dit l'ordre AVANT de confirmer, et ce qui redémarrera. Vide quand il n'y a rien à ordonner. */
export function phraseOrdre(plan) {
  if (!plan || plan.etapes.length < 2) return '';
  const dits = [tr('Un à la fois : les modules et les appareils, puis le Superviseur, puis Home Assistant. On s’arrête à la première erreur.')];
  if (plan.redemarre === 'ha') dits.push(tr('Home Assistant redémarrera à la fin.'));
  else if (plan.redemarre === 'machine') dits.push(tr('La machine redémarrera à la fin.'));
  if (plan.reportees.length) dits.push(tr('Le système d’exploitation est laissé pour une prochaine fois : un seul redémarrage à la fois.'));
  return dits.join(' ');
}

// La réponse de l'appel d'un cœur qui redémarre n'arrive pas : on attend peu, puis on dit « lancée ».
const DELAI_ENVOI_MS = 5000;
// Après l'appel, une entité encore « à installer » et à l'arrêt depuis ce temps n'a rien installé.
export const GRACE_MS = 45000;
// Un firmware radio est long : on ne renonce pas avant trois quarts d'heure.
const DELAI_MAX_MS = 45 * 60000;
export const PAS_MS = 3000;

/** Une liaison coupée par le redémarrage du cœur n'est pas un refus. */
const perteDeLien = (e) => !!e && (e.code === 3 || /connection lost/i.test(String(e.message || '')));

async function installerEtAttendre(u, io) {
  try { await io.installer(u); } catch (erreur) { return { ok: false, motif: 'refus', erreur }; }
  const t0 = io.maintenant();
  for (;;) {
    if (io.vivant && !io.vivant()) return { ok: false, motif: 'quitte' };
    const e = io.etat(u);
    const enCours = !!(e && e.enCours);
    if (e && !enCours && e.aJour) return { ok: true };
    const ecoule = io.maintenant() - t0;
    if (!enCours && ecoule >= GRACE_MS) return { ok: false, motif: 'inabouti' };
    if (ecoule >= DELAI_MAX_MS) return { ok: false, motif: 'trop_long' };
    await io.attendre(PAS_MS);
  }
}

async function lancerEtPartir(u, io) {
  const appel = Promise.resolve().then(() => io.installer(u));
  const issue = await Promise.race([
    appel.then(() => ({ ok: true }), (erreur) => ({ ok: false, motif: 'refus', erreur })),
    io.attendre(DELAI_ENVOI_MS).then(() => ({ ok: true, parti: true })),
  ]);
  // Un refus qui arrive plus tard se dit encore ; la perte de la liaison, non : c'est le redémarrage.
  if (issue.parti) appel.catch((erreur) => { if (!perteDeLien(erreur) && io.surRefusTardif) io.surRefusTardif(u, erreur); });
  return issue;
}

/**
 * Installe `plan.etapes` une à une. `io` : { installer(u) → promesse (rejetée si Home Assistant refuse), etat(u) → { enCours, aJour },
 * attendre(ms), maintenant(), surEtape(info), surRefusTardif(u, erreur), vivant() }. `surEtape` reçoit
 * `{ etat: 'cours' | 'fait' | 'arret' | 'termine', i, total, u, motif?, erreur?, faites?, parti? }`. Rend le bilan : `{ faites, total, arret, parti }`.
 */
export async function installerEnOrdre(plan, io) {
  const etapes = plan && Array.isArray(plan.etapes) ? plan.etapes : [];
  const total = etapes.length;
  let faites = 0;
  for (let i = 0; i < total; i++) {
    const u = etapes[i];
    const derniere = i === total - 1;
    const relance = derniere && plan.redemarre != null;
    io.surEtape({ etat: 'cours', i: i + 1, total, u });
    const issue = relance ? await lancerEtPartir(u, io) : await installerEtAttendre(u, io);
    if (!issue.ok) {
      const arret = { i: i + 1, u, motif: issue.motif, erreur: issue.erreur };
      if (issue.motif !== 'quitte') io.surEtape({ etat: 'arret', i: i + 1, total, u, motif: issue.motif, erreur: issue.erreur });
      return { faites, total, arret, parti: false };
    }
    faites += 1;
    io.surEtape({ etat: 'fait', i: i + 1, total, u });
    if (issue.parti) { io.surEtape({ etat: 'termine', total, faites, parti: true, u, redemarre: plan.redemarre }); return { faites, total, arret: null, parti: true }; }
  }
  io.surEtape({ etat: 'termine', total, faites, parti: false });
  return { faites, total, arret: null, parti: false };
}

/** Ce que l'écran dit d'un pas : `{ ton: 'cours' | 'fin' | 'arret', texte }`, ou null. */
export function texteEtape(info) {
  if (!info) return null;
  if (info.etat === 'cours') return { ton: 'cours', texte: tr('Installation {i} sur {n} : {nom}', { i: info.i, n: info.total, nom: info.u.name }) };
  if (info.etat === 'termine') {
    if (!info.parti) return { ton: 'fin', texte: trN(info.faites, '{n} mise à jour installée', '{n} mises à jour installées') };
    return { ton: 'fin', texte: info.redemarre === 'machine'
      ? tr('Installation de {nom} lancée : la machine va redémarrer.', { nom: info.u.name })
      : tr('Installation de {nom} lancée : Home Assistant va redémarrer.', { nom: info.u.name }) };
  }
  if (info.etat === 'arret') {
    const mots = {
      refus: tr('Home Assistant a refusé'),
      inabouti: tr('l’installation n’a pas abouti'),
      trop_long: tr('l’installation dure trop longtemps'),
    };
    return { ton: 'arret', texte: tr('Arrêté à {nom} : {motif}. Les suivantes n’ont pas été lancées.', { nom: info.u.name, motif: mots[info.motif] || mots.refus }) };
  }
  return null;
}
