// ─────────────────────────────────────────────────────────────────────────────
// Ce qui échouait en silence se dit (audit du 18/09, v3.48.0).
//
// L'audit du front a trouvé des gestes qui avaient l'air de marcher quand ils
// avaient raté : un scénario refusé rendait `null`, un historique illisible
// se montrait vide, une sauvegarde impossible n'empêchait pas la remise à
// zéro, les réglages de sûreté se chargeaient « par défaut » quand la lecture
// ratait — et un réglage touché ensuite aurait écrasé la vraie configuration.
//
// Ces tests relisent les sources : chaque garde-fou est un motif précis que
// le prochain nettoyage « inutile » ne doit pas retirer sans le savoir.
// ─────────────────────────────────────────────────────────────────────────────

// ASSERTIONS MODIFIÉES (19/10, vouvoiement de l'interface générale) : les textes cités ici passent au « vous » ; seule la clé française change (tests/vouvoiement_interface_1910.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MONOLITHE } from './monolithe.mjs'; // App.jsx et ce qui en sort (ADR 0282)
const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (...p) => readFileSync(join(RACINE, ...p), 'utf8');
const compter = (s, motif) => s.split(motif).length - 1;

  /* + l'ecran de veille et la modale du code : sortis d'App.jsx le 23/09
   * (plan M1). Ce que ce fichier verifie n'a pas bouge, seulement son
   * adresse — on relit donc le monolithe ET ce qui en est sorti. */
const app = [MONOLITHE, ...['ecranveille.jsx', 'pinmodal.jsx'].map(f => lire('src', f))].join(String.fromCharCode(10));
const ui = lire('src', 'ui.jsx');
const parametres = lire('src', 'views', 'parametres.jsx');
const state = lire('src', 'state.js');
const en = lire('src', 'langues', 'en.js');

test('la feuille ne ferme qu’une fois : le filet est annulé quand l’animation finit', () => {
  assert.ok(ui.includes('filet.current = setTimeout(onClose, 420);'));
  assert.ok(ui.includes('clearTimeout(filet.current); onClose();'));
  assert.equal(compter(ui, 'setTimeout(onClose, 420)'), 1);
});

test('le sélecteur d’entités ne retrie pas à chaque battement de Home Assistant', () => {
  const debut = ui.indexOf('function EntPicker');
  const corps = ui.slice(debut, ui.indexOf('\n}', debut));
  assert.ok(corps.includes('}, [ids]);'), 'la liste dépend des identifiants');
  assert.ok(!corps.includes('}, [hass]);'), 'plus de tri à chaque `hass`');
});

test('les réglages de sûreté : une lecture ratée ne charge PAS les valeurs par défaut', () => {
  assert.ok(!parametres.includes('.catch(() => setCfg(ALERTES_DEF()))'));
  const debut = parametres.indexOf('function AlertesTele');
  const corps = parametres.slice(debut, parametres.indexOf('\n}', debut));
  assert.ok(corps.includes('setCfg(null);'), 'rien de chargé');
  assert.ok(corps.includes("tr('Réglages de sûreté indisponibles pour le moment"), 'et on le dit');
  assert.ok(corps.includes('if (!cfg) return;'), 'un réglage sans configuration lue ne part pas');
});

test('la remise à zéro s’annule quand la sauvegarde préalable est impossible', () => {
  const debut = parametres.indexOf('const doReset = async () => {');
  const corps = parametres.slice(debut, parametres.indexOf('\n  };', debut));
  const alerte = corps.indexOf("texte: tr('Sauvegarde impossible");
  assert.ok(alerte > 0);
  assert.ok(corps.indexOf('return;', alerte) < corps.indexOf('resetLoggiaComplet()'), 'on sort AVANT de remettre à zéro');
  // Et si le serveur refuse la remise à zéro elle-même, on ne recharge pas
  // comme si de rien n'était : la maison se serait resynchronisée intacte.
  assert.ok(corps.includes("texte: tr('Remise à zéro incomplète"));
  assert.ok(!state.includes("catch { /* on vide au moins l'appareil */ }"));
  assert.ok(!state.includes("h.callWS({ type: 'loggia/config/delete' }).catch"));
});

test('le compteur de règles ignore les réponses d’un effet dépassé', () => {
  const debut = parametres.indexOf('const compter = () => { if (vivant) setNbVolRegles(n); };');
  assert.ok(debut > 0);
  assert.ok(parametres.indexOf('return () => { vivant = false; };', debut) > debut);
});

test('deux appuis rapprochés sur Distribuer ne font qu’une ration', () => {
  /* ASSERTION MODIFIÉE (étape 2 IoT, 19/10 ; la leçon du point 1 de l'étape 1) : le verrou de 2,5 s n'est plus à la carte — c'est le geste
   * PARTAGÉ de distributeuretat.js (`poserDistribution`, la variante partagée d'optimiste.js), que la carte large, l'étroite, la compacte
   * et la popup lisent ensemble ; la vue de la carte n'envoie rien sans lui. Joué dans tests/carte_distributeur.test.mjs. */
  const debut = app.indexOf('function RoomFeederCard');
  const corps = app.slice(debut, app.indexOf('\n}', debut));
  assert.equal(compter(corps, 'v.distribuer()'), 1, 'la puce de la carte et le mini de la compacte passent par la vue');
  /* ASSERTION MODIFIÉE (passe bis de l'étape 2, 19/10 ; point C) : le geste est `lancerDistribution` (distributeuretat.js) — le verrou,
   * puis la commande, et le verrou tenu jusqu'à la réponse de Home Assistant ; la vue ne pose rien elle-même. */
  const d = app.indexOf('function useVueDistributeur(');
  assert.ok(app.slice(d, app.indexOf('\n}', d)).includes('distribuer: () => { lancerDistribution(hass, c.envoi); }'), 'la vue passe par le verrou partagé');
  assert.ok(!app.includes('poserDistribution('), 'la vue pose le verrou elle-même, hors du geste commun');
});

test('l’écoute des rejets reste dans la fenêtre du panneau, et parle la langue choisie', () => {
  assert.ok(!app.includes('topW'), 'plus d’écoute sur window.top');
  /* Le serveur NOMME les reglages refuses ; le message les jetait, et l'on
   * subissait un avertissement sans pouvoir agir (01/10). La forme sans nom
   * reste, pour un refus qui n'en donnerait aucun. */
  assert.ok(app.includes("« {k} » non enregistré"), 'le refus ne nomme plus le reglage');
  // ASSERTION MODIFIÉE (audit du 09/12, W9 : plus de tiret long).
  assert.ok(app.includes("tr('Réglage non enregistré. Il appartient à la maison"), 'le repli sans nom a disparu');
  // Et le MEME refus ne se redit pas : plusieurs cles refusees, un seul bandeau.
  assert.ok(app.includes('if (texte === dernierToast.current) return;'), 'le meme refus se repete de nouveau');
  // ASSERTION MODIFIÉE (audit du 09/12, W9 : plus de tiret long).
  assert.ok(app.includes("tr('Commande non exécutée. Home Assistant a refusé ou n’a pas répondu.')"));
  assert.ok(app.includes("r.code === 'scenario_incomplet' ? String(r.message)"));
});

test('les libellés de l’alarme passent tous par la traduction', () => {
  /* Qu'ils AIENT une traduction est vérifié ailleurs, pour tout le projet
   * (`tout_tr_traduit`). Ici on vérifie autre chose : qu'ils passent bien par
   * `tr()`. Un libellé écrit en clair resterait français partout. */
  // ASSERTION MODIFIÉE (audit du 08/12, A6) : « Alarme déclenchée » en casse de phrase.
  for (const l of ['Alarme · état inconnu', 'Alarme déclenchée', 'Alarme · activation…', 'Alarme armée · Absent', 'Alarme armée · Présent']) { // « Alarme armée » était une puce de la veille, retirée avec la maquette du 01/11
    assert.ok(app.includes("tr('" + l + "')"), l);
  }
  assert.ok(!app.includes(": 'Alarme armée'}"), 'plus de libellé brut dans la puce d’ambiance');
});

test('les heures du journal et des règles suivent la langue choisie, pas celle du navigateur', () => {
  // Ceux qui formatent eux-memes. Les regles passent par `quandCourt`
  // (parcommun.jsx, 18/09) : une seule heure a tenir, pour toutes.
  // `widgetsrail.jsx` a quitte la liste le 02/10 : les heures qu'il formatait
  // etaient celles du widget « calendrier » (decision 0132). L'heure qui reste
  // s'ecrit chiffre par chiffre (`chiffresHeure`), sans passer par Intl.
  /* ASSERTION MODIFIÉE (chantier IoT, tâche 9, 18/10 ; I19) : la fiche d'un robot ne formate plus d'heure elle-même — les rangées de
   * son Historique et son mot d'état les prennent à `heureDe` (robotsfiche.js), qui passe par `locale()` ; elle passe `locale()` à
   * ce qui écrit un jour (« Auj. », « Mer »). */
  const fichiers = ['src/App.jsx', 'src/agendarail.jsx', 'src/views/parcommun.jsx'];
  const fiche = lire('src', 'robotsfiche.js');
  assert.ok(fiche.includes("const heureDe = (t) => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });") && fiche.includes('const heure = heureDe(s.debut);'), 'robotsfiche.js : l’heure d’un passage');
  assert.ok(lire('src', 'ficherobot.jsx').includes('const rangees = rangeesHistorique(sept.sessions, { domaine, maintenant, loc: locale() });'), 'ficherobot.jsx : le jour d’un passage');
  for (const f of fichiers) {
    const s = f === 'src/App.jsx' ? MONOLITHE : lire(...f.split('/'));
    const appels = s.match(/toLocaleTimeString\([^)]*\)/g) || [];
    assert.ok(appels.length > 0, f + ' formate au moins une heure');
    for (const a of appels) assert.ok(a.startsWith('toLocaleTimeString(locale()'), f + ' : ' + a);
  }
  for (const f of ['src/views/journal.jsx', 'src/views/volets.jsx', 'src/views/veilles.jsx']) {
    assert.ok(lire(...f.split('/')).includes('quandCourt('), f + ' : ses heures ne passent plus par quandCourt');
  }
  // Et aucune vue des regles ne formate une heure dans le dos de la langue.
  for (const f of ['journal', 'fenetres', 'nuit', 'presence', 'veilles', 'volets']) {
    for (const a of lire('src', 'views', f + '.jsx').match(/toLocaleTimeString\([^)]*\)/g) || []) {
      assert.ok(a.startsWith('toLocaleTimeString(locale()'), f + ' : ' + a);
    }
  }
});

test('un scénario refusé ou raté ne rend pas `null` : il remonte à l’écoute globale', () => {
  /* ASSERTION MODIFIÉE (06/11, étape 7) : `lancerScenario` enveloppe désormais le lancement dans `annulable` (« Annuler »
   * cinq secondes) ; l'appel au serveur et son refus vivent dans `lancerDirect`. Ni l'un ni l'autre n'avale le refus. */
  const enveloppe = app.slice(app.indexOf('function lancerScenario(h, id) {'), app.indexOf('function lancerDirect(h, id) {'));
  assert.ok(enveloppe.includes('() => lancerDirect(h, id)') && !enveloppe.includes('.catch('));
  const debut = app.indexOf('function lancerDirect(h, id) {');
  const corps = app.slice(debut, app.indexOf('\n}', debut));
  assert.ok(!corps.includes('.catch(() => null)'));
  assert.ok(corps.includes("e.code = 'scenario_incomplet'"));
  assert.ok(corps.includes('r.erreurs > 0 || (r.refusees > 0 && !r.n)'), 'raté, ou tout refusé');
  // ASSERTION MODIFIÉE (audit du 09/12, W9 : plus de tiret long).
  assert.ok(en.includes("'Scénario refusé : aucune cible autorisée ou joignable':"));
  assert.ok(en.includes("'Scénario en partie exécuté : {n} commande(s) refusée(s)':"));
});

test('exclure un volet du planning ne cache plus un refus', () => {
  /* La bascule d'exclusion vivait dans la fiche d'un ouvrant qui n'est pas un
   * volet : elle est partie avec la rangée « Auto lever / coucher » (audit du
   * 19/10). Ce qui reste vrai : aucune écriture de la config ne tait son refus. */
  assert.ok(!app.includes("hass.callWS({ type: 'loggia/volets/config', patch }).catch(() => {});"));
});

test('un historique illisible se dit « indisponible », il ne se montre pas vide', () => {
  /* … sauf quand une courbe de moins d'une demi-heure est déjà montrée : un
   * GET raté la garde (audit du 03/10, tests/agenda_echec.test.mjs). Sans
   * courbe récente, l'erreur se dit. */
  assert.ok(app.includes("if (!mort) setPoints(montree && Date.now() - montree.t < 30 * 60000 ? montree.serie : 'erreur');"));
  assert.equal(compter(app, "points === 'erreur' ? tr('Historique indisponible pour le moment')"), 2, 'la courbe de fiche et la carte graphique');
  assert.equal(compter(app, 'Array.isArray(points) && points.length > 1'), 2, 'aucun `.length` sur la chaîne d’erreur');
  const robot = lire('src', 'ficherobot.jsx');
  assert.ok(robot.includes("if (vivant) setReponse('erreur');"));
  assert.ok(robot.includes('erreur={histoErreur}'));
  assert.ok(robot.includes("if (erreur) return <div role=\"alert\""));
  const rail = lire('src', 'widgetsrail.jsx');
  assert.ok(rail.includes("if (vivant) setPoints('erreur');"));
  assert.ok(rail.includes("histoErreur ? tr('indisponible')"));
  assert.ok(en.includes("'Historique indisponible pour le moment':"));
});

test('sans serveur joignable : pas d’export, pas d’import', () => {
  const exp = state.slice(state.indexOf('export async function exportConfigComplete'), state.indexOf('export async function importConfigComplete'));
  assert.ok(!exp.includes('catch { serveur = {}; }'), 'un fichier presque vide aurait l’air d’une sauvegarde');
  const imp = state.slice(state.indexOf('export async function importConfigComplete'));
  assert.ok(imp.includes("const actuelle = await h.callWS({ type: 'loggia/config/get' });"));
  assert.ok(!imp.includes(".catch(() => null)"), 'sans lecture, pas de miroir');
});

test('une découverte interrompue se dit, en console et à l’écran', () => {
  const disc = lire('src', 'discovery.js');
  assert.ok(disc.includes("console.error('Loggia : découverte interrompue', e);"));
  assert.ok(disc.includes("echec: true, errors: [{ type: 'decouverte', message:"), 'la forme des erreurs de registre est gardée');
  // ASSERTION MODIFIÉE (planche du 11/12) : le bandeau passe par `BandeauAlerte` (role="alert" posé par lui), qui pousse la page.
  assert.ok(app.includes('discovery.echec && <BandeauAlerte>') && app.includes('<div ref={ref} role="alert" style={BANDEAU_ALERTE}>'));
  // ASSERTION MODIFIÉE (audit du 09/12, W9 : plus de tiret long).
  assert.ok(en.includes("'La découverte de la maison a été interrompue : rechargez la page':"));
});
