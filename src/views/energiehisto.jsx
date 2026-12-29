/* ── L'Énergie au-delà de l'instant ─────────────────────────────────────────
 *
 * Le tarif, l'historique sur quatre périodes et le calendrier des douze
 * derniers mois. Tout ce qui, dans la vue Énergie, ne regarde PAS le moment
 * présent — l'aperçu, le schéma de la maison et les chiffres en direct restent
 * dans `App.jsx`, c'est ce qu'on voit en arrivant.
 *
 * CHARGÉ À LA DEMANDE (ADR 0104, 0145). Ces trois sections pèsent une
 * trentaine de kilo-octets : les statistiques longue durée, deux graphes et la
 * lecture des créneaux d'heures creuses. L'Accueil n'en affiche rien, et le
 * budget du boot (`tests/lot14_chargement.test.mjs`) refuse qu'elles y entrent.
 *
 * Rien n'est importé d'`App.jsx` : les briques communes viennent de `ui.jsx`,
 * `format.js` et `i18n.js`, et les identifiants d'entités arrivent en prop.
 */
import { useState, useRef, useEffect, Suspense } from 'react';
import { lazyRecharge } from '../recharge.js';
import { Fi, BottomSheet, RondBascule } from '../ui.jsx';
import { tr, locale } from '../i18n.js';
import { nombre, symboleMonnaie } from '../format.js';
import { facteurKwh, kwhDe } from '../unites.js';
import { useStats, bornesStat, damier, sommeStat, libellePeriode, RECUL_MAX } from '../stats.js';
import { ligneTempo } from '../tempoligne.js';
import { plagesVraies, plagesAutour, journeeTarif, creusesDuJour, prixDuMoment, prixEnCours, prochainTarif, lirePrevision, prixVarie, fenetreMoinsChere } from '../tarif.js';
import { useEtatsHist } from '../historique.jsx';
import { EnHistoBarres, EnCalendrier, CalendrierMois } from '../engraphes.jsx';
// La production de TOUS les onduleurs (chantier G3, D3) : la clé seule, sinon ses parts.
import { idsDe } from '../energieparts.js';
// Le total de la maison, et non son achat (24/12, audit des utilisateurs, U16 ; ADR 0418).
import { compteursConso, piecesMaison, seriesMaison, capteurOuBilan } from '../energiemaison.js';
// Les conseils et le moment le moins cher (07/11, usage étape 11).
import { ConseilsEnergie, useMomentEco } from '../conseilsui.jsx';
// La facture à ce rythme et l'amortissement des panneaux (lot D, ADR 0406, C16 et M7).
import { projectionMois, amortissement } from '../energiecomptes.js';
import { cfgVal, enPrix, enVente } from '../state.js';
import { tarifsMaison, enDevise } from '../prisesfiche.js';
import { vif } from '../ambrevif.js';

/* « Et avec un autre contrat ? » (lot D, ADR 0406, C18) : une feuille, et une lecture d'un an, seulement sur demande. */
const FeuilleContrat = lazyRecharge(() => import('./energiereglages.jsx').then(m => ({ default: m.FeuilleContrat })));

/* Les styles des cartes de la vue, partagés avec « Qui consomme le plus » (lot D, ADR 0406, C15) : un seul dessin. */
export const CARTE = {
  background: 'linear-gradient(180deg,var(--o-surfA),var(--o-surfB))',
  border: 'var(--o-bw,1px) solid var(--o-bd2)',
  borderRadius: 'var(--o-radius,18px)',
  boxShadow: 'var(--o-shadow,0 14px 36px rgba(0,0,0,.4))',
  minWidth: 0,
};
export const CL_ONGLETS = 'o-en-onglets';
export const ONGLETS = { display: 'inline-flex', gap: 2, padding: 3, borderRadius: 12, background: 'var(--o-well)', border: 'var(--o-bw,1px) solid var(--o-bd2)', flexShrink: 0 };
export const onglet = (actif) => ({
  height: 30, padding: '0 13px', borderRadius: 10, border: 'none', cursor: 'pointer',
  fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap',
  background: actif ? 'var(--o-accent-fond)' : 'transparent', color: actif ? '#fff' : 'var(--o-text2)',
});
export const TITRE = { fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 19, fontWeight: 500, marginTop: 2 };
export const SURTITRE = { fontSize: 13.5, fontWeight: 700, color: 'var(--o-text2)' };
/* LA COULEUR DES HEURES CREUSES, une seule partout (24/12, audit des utilisateurs, U18 ; ADR 0418) : le vert de
 * l'historique et de la feuille du jour. La barre du tarif les peignait en bleu clair, à côté du bleu des heures pleines. */
const HC = 'var(--o-ok)';
/* « Consommation », ou l'achat quand une pièce du bilan ne se lit pas (energiemaison.js) : l'étiquette suit le chiffre. */
const motConso = (achatSeul) => (achatSeul ? tr('Achat réseau') : tr('Consommation'));
/* Le titre du calendrier dit CE QU'IL MONTRE : « Consommation par jour ». Les
 * trois mots viennent du catalogue, pas d'une concatenation. */
const MESURE_NOM = (achatSeul = false) => ({ conso: motConso(achatSeul), prod: tr('Production'), cout: tr('Coût') });
/* Un repère horaire de l'axe : « 06h ». Hors du JSX, où le filet de traduction
 * prendrait le suffixe pour un mot resté en français (`rien_en_francais`) —
 * c'est une graduation, pas une phrase, et `casesStat` l'écrit déjà ainsi. */
const repereHeure = (h) => String(h).padStart(2, '0') + 'h';

/* Les lecteurs d'état, refaits ici plutôt que reçus en prop : quatre lignes,
 * et le module reste indépendant de `App.jsx`. */
function lecteurs(hass) {
  const S = (hass && hass.states) || null;
  const brut = (id) => (S && id && S[id]) || null;
  const avail = (id) => { const e = brut(id); return !!(e && e.state != null && e.state !== 'unknown' && e.state !== 'unavailable' && !isNaN(parseFloat(e.state))); };
  const num = (id, def = null) => { const e = brut(id); if (!avail(id)) return def; const n = parseFloat(e.state); return isNaN(n) ? def : n; };
  const unite = (id) => { const e = brut(id); return (e && e.attributes && e.attributes.unit_of_measurement) || ''; };
  const kwh = (id, def = null) => { const k = avail(id) ? kwhDe(brut(id)) : null; return k == null ? def : k; };
  return { brut, avail, num, unite, kwh };
}

// La liste des compteurs du réseau a suivi le bilan (energiemaison.js) ; « Qui consomme le plus » la lit d'ici.
export { compteursConso };

/**
 * LA CARTE DU TARIF : ce que coûte le kilowattheure, et quand.
 *
 * Elle tient à droite de l'aperçu. Home Assistant ne publie pas les CRÉNEAUX
 * d'un contrat : il publie un capteur binaire, vrai quand on est en heures
 * creuses. La barre des vingt-quatre heures se reconstitue donc depuis son
 * historique (tarif.js) — ce qui montre ce qui s'est vraiment passé
 * aujourd'hui, et marche avec n'importe quel contrat.
 *
 * Rien ne s'affiche si rien ne se lit : ni prix, ni créneau, ni ligne de coût,
 * et la carte n'existe pas (ADR 0030).
 */
export function CarteTarif({ hass, EN = {}, tour = 0, devise = '€', etroit = false, prixHa = [], venteHa = [], prevision = null, coutJour = null, revenuJour = null }) {
  const { brut, num, unite } = lecteurs(hass);
  const [contrat, setContrat] = useState(false);
  const dec = (v, d) => nombre(v, d);
  const jour = bornesStat('jour', 0);
  const t0 = jour.debut.getTime(), t1 = jour.fin.getTime();
  const etatsHc = useEtatsHist(hass, EN.hcActive || null, t0, t1, tour);
  const plages = etatsHc ? plagesVraies(etatsHc, t0, Math.min(Date.now(), t1)) : [];
  /* `avail` exige un NOMBRE : il ne dira jamais oui d'un capteur binaire. Un
   * « on »/« off » se lit directement, et tout le reste (`unknown`,
   * `unavailable`, entité absente) vaut « on ne sait pas » — pas « heures
   * pleines », qui afficherait un prix faux. */
  const eHc = brut(EN.hcActive);
  const enHc = eHc && (eHc.state === 'on' || eHc.state === 'off') ? eHc.state === 'on' : null;
  /* Les deux prix viennent de la fiche quand elle les nomme, sinon de ce que le
   * TABLEAU DE BORD ENERGIE declare (`enPrix`, state.js) — un nombre fixe ou
   * une entite qui le publie. Sans cela, la carte ne s'affichait que chez qui
   * avait fabrique ses propres capteurs de prix (07/10).
   *
   * Deux connexions : la MOINS CHERE est l'heure creuse. Ce n'est pas une
   * devinette sur les noms — c'est la definition meme du tarif reduit. */
  const duTableau = (prixHa || [])
    .map(p => (p.valeur != null ? p.valeur : num(p.entite)))
    .filter(v => typeof v === 'number' && isFinite(v))
    .sort((x, y) => x - y);
  const hcLu = num(EN.hcPrice) != null ? num(EN.hcPrice) : (duTableau.length > 1 ? duTableau[0] : null);
  const hpLu = num(EN.hpPrice) != null ? num(EN.hpPrice)
    : (duTableau.length > 1 ? duTableau[duTableau.length - 1] : (duTableau.length === 1 ? duTableau[0] : null));
  /* PLUS DE DEUX TARIFS : TEMPO ET ASSIMILÉS (09/10).
   *
   * À deux prix, « le moins cher est l'heure creuse » est la définition même
   * du tarif réduit. À six — bleu, blanc, rouge, chacun creuses et pleines —
   * c'est faux : on annonçait le bleu creuses ou le rouge pleines, jamais les
   * quatre autres.
   *
   * On n'invente pas la couleur du jour et on ne lit aucun nom d'entité : un
   * seul compteur TOURNE, celui du tarif en cours. `resolve.js` attache déjà à
   * chaque prix le compteur de sa connexion. La fiche garde la main : si elle
   * nomme les deux prix, c'est elle qui décide. */
  const connexions = (prixHa || []).map(p => {
    const e = brut(p.compteur);
    return {
      prix: p.valeur != null ? p.valeur : num(p.entite),
      instant: e ? Date.parse(e.last_changed || e.last_updated || '') : NaN,
      lisible: !!(e && e.state != null && e.state !== 'unknown' && e.state !== 'unavailable'),
    };
  });
  const multi = num(EN.hcPrice) == null && num(EN.hpPrice) == null && duTableau.length > 2;
  const prixMulti = multi ? prixEnCours(connexions) : null;
  const prix = prixMulti != null
    ? { valeur: prixMulti, enHc, unique: false, multi: true }
    : prixDuMoment({ hc: hcLu, hp: hpLu, enHc });
  /* LE PRIX QUI VARIE (chantier G3, D4 et E5 ; ADR 0302). Une seule connexion
   * dont le prix vient d'une ENTITÉ qui bouge — un prix spot, un tarif horaire —
   * n'a pas de « tarif unique » : c'est le prix du moment. Il varie quand sa
   * prévision ou sa journée en a connu plusieurs ; un prix fixe publié par une
   * entité reste un tarif unique. Sa prévision, quand l'entité la porte en
   * attribut, dit où est le creux. */
  const dynamique = num(EN.hcPrice) == null && num(EN.hpPrice) == null && (prixHa || []).length === 1
    && prixHa[0].valeur == null && prixHa[0].entite ? prixHa[0].entite : null;
  const histPrix = useEtatsHist(hass, dynamique, t0, t1, tour);
  const eDyn = brut(dynamique);
  const previsionPrix = eDyn ? lirePrevision(eDyn.attributes) : [];
  const varie = !!dynamique && prixVarie(previsionPrix, histPrix);
  const creux = varie ? fenetreMoinsChere(previsionPrix, Date.now()) : null;
  /* LE PRIX DE REVENTE. Le tableau de bord le declare en face de celui
   * d'achat ; personne n'a de capteur « tarif de rachat » par defaut, et on ne
   * le devine pas. Plusieurs connexions peuvent en porter un : on prend le
   * plus eleve, celui qu'on touche. */
  const vendu = (venteHa || [])
    .map(p => (p.valeur != null ? p.valeur : num(p.entite)))
    .filter(v => typeof v === 'number' && isFinite(v));
  const prixVente = vendu.length ? Math.max(...vendu) : null;
  /* LA PROCHAINE BASCULE (07/11, usage étape 11). `prochainTarif` la cherchait
   * dans l'historique du jour, qui s'arrête à maintenant : « Heures creuses à
   * partir de… » ne s'affichait jamais. Les plages annoncées ou apprises
   * (tarif.js, `useMomentEco`) disent l'avenir ; sans elles, la règle d'avant. */
  const eco = useMomentEco(hass, EN, prixHa, tour);
  const mo = eco.moment && eco.moment.sorte === 'hc' ? eco.moment : null;
  const bascule = mo ? { versHc: !mo.enCours, instant: mo.enCours ? mo.fin : mo.debut } : prochainTarif(plages, Date.now(), enHc);
  const heure = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  /* La barre dessine aussi ce qui VIENT (24/12, U18), des mêmes plages que la phrase « à partir de » ; quand le capteur les
   * contredit (`mo` vide), elle s'arrête à maintenant. Rien tant que l'historique du capteur n'est pas lu. */
  const barre = etatsHc ? journeeTarif({ vues: plages, prevues: mo ? plagesAutour(eco.plagesJour, Date.now()) : null, debut: t0, fin: t1, maintenant: Date.now() }) : [];
  const creuses = creusesDuJour(barre).map(p => heure(p.debut) + '–' + heure(p.fin)).join(', ');
  const maintenant = Math.max(0, Math.min(100, (Date.now() - t0) / (t1 - t0) * 100));
  // En symbole : « € », pas le « EUR » brut du capteur (audit du 12/11).
  const parKwh = symboleMonnaie(unite(EN.hcPrice) || unite(EN.hpPrice) || (devise + '/kWh'));
  const uniteDe = (id) => symboleMonnaie(unite(id) || devise);
  /* À CE RYTHME (lot D, ADR 0406, C16) : le coût du mois ramené au mois entier, et l'écart au mois dernier — abonnement
   * compris des deux côtés. Le coût du mois vient du capteur de la fiche, sinon des statistiques du coût. */
  const idCout = EN.coutJour || EN.coutMois || null;
  const moisCourant = useStats(hass, idCout ? [idCout] : [], 'mois', 0, tour);
  const moisAvant = useStats(hass, idCout ? [idCout] : [], 'mois', 1, tour);
  const coutMoisLu = num(EN.coutMois) != null ? num(EN.coutMois) : (idCout ? sommeStat(moisCourant.series[idCout]) : null);
  const rythme = projectionMois({ cout: coutMoisLu, abonnement: num(EN.abonnement), coutAvant: idCout ? sommeStat(moisAvant.series[idCout]) : null });
  const lignes = [
    /* Le COUT DU JOUR vient de l'apercu, qui sait distinguer un compteur
     * journalier d'un index (`jourstat.js`) : les deux cartes disent le meme
     * chiffre, et aucune ne prend un total depuis toujours pour une journee. */
    coutJour != null && { l: tr('Coût du jour'), v: dec(coutJour, 2) + ' ' + uniteDe(EN.coutJour), c: 'var(--o-text)' },
    num(EN.coutMois) != null && { l: tr('Coût du mois'), v: dec(num(EN.coutMois), 2) + ' ' + uniteDe(EN.coutMois), c: 'var(--o-text)' },
    rythme && { l: tr('À ce rythme, fin du mois'), v: dec(rythme.total, 2) + ' ' + uniteDe(idCout), c: 'var(--o-text)', cle: 'rythme',
      s: [rythme.ecart != null ? (rythme.ecart > 0 ? tr('+{n} % sur le mois dernier', { n: rythme.ecart }) : rythme.ecart < 0 ? tr('−{n} % sur le mois dernier', { n: -rythme.ecart }) : tr('comme le mois dernier')) : null,
        rythme.horsAbonnement ? tr('hors abonnement') : null].filter(Boolean).join(' · ') || null,
      sc: rythme.ecart > 0 ? 'var(--o-bad)' : rythme.ecart < 0 ? 'var(--o-ok)' : 'var(--o-text3)' },
    /* Ce que l'injection a RAPPORTE aujourd'hui, juste sous ce qu'elle a
     * coute : les deux chiffres se lisent ensemble. */
    revenuJour != null && { l: tr('Revente du jour'), v: '+' + dec(revenuJour, 2) + ' ' + (uniteDe(EN.revenuJour) || devise), c: 'var(--o-ok)' },
    num(EN.ecoMois) != null && { l: tr('Économie du mois'), v: '+' + dec(num(EN.ecoMois), 2) + ' ' + uniteDe(EN.ecoMois), c: 'var(--o-ok)' },
    num(EN.abonnement) != null && { l: tr('Abonnement'), v: dec(num(EN.abonnement), 2) + ' ' + uniteDe(EN.abonnement), c: 'var(--o-text2)' },
    num(EN.bill) != null && { l: tr('Facture en cours'), v: dec(num(EN.bill), 2) + ' ' + uniteDe(EN.bill), c: 'var(--o-text)' },
  ].filter(Boolean);
  /* TEMPO EN CLAIR (chantier du 20/11, A3 ; ADR 0385) : « Aujourd'hui bleu · demain blanc · encore 14 rouges », sous le
   * prix — c'est ce qui l'explique. Les trois viennent de la découverte (`tempo.js`) ; un morceau qui ne se lit pas se tait. */
  const etatTempo = (id) => { const e = id ? brut(id) : null; return e ? e.state : null; };
  const tempo = ligneTempo({ aujourdhui: etatTempo(EN.tempoJour), demain: etatTempo(EN.tempoDemain), rouges: etatTempo(EN.tempoRestantsRouge) });
  if (prix.valeur == null && prixVente == null && !barre.length && !lignes.length) return null;

  return (
    <section style={{ ...CARTE, flex: 1, padding: etroit ? 14 : '22px 24px', display: 'flex', flexDirection: 'column' }}>
      {/* Au telephone, le prix tient sur la MEME ligne que le titre : en
        * dessous, il poussait la barre des vingt-quatre heures hors de l'ecran. */}
      <div style={etroit ? { display: 'flex', alignItems: 'flex-end', gap: 10 } : undefined}>
        <div style={etroit ? { flex: 1, minWidth: 0 } : undefined}>
          <div style={SURTITRE}>{tr('Le tarif')}</div>
          <div style={TITRE}>
            {/* À plus de deux tarifs sans capteur de créneau, on sait CE QUE
              * coûte le kWh maintenant, pas dans quel créneau on se trouve :
              * « Tarif en cours » le dit sans rien promettre de plus. */}
            {prix.unique ? (varie ? tr('Prix du moment') : tr('Tarif unique')) : prix.enHc === true ? tr('Heures creuses') : prix.enHc === false ? tr('Heures pleines') : prix.multi ? tr('Tarif en cours') : tr('Heures creuses et pleines')}
          </div>
        </div>
        {(prix.valeur != null || prixVente != null) && (
          <div style={{ marginTop: etroit ? 0 : 18, textAlign: etroit ? 'right' : undefined }}>
            {prix.valeur != null && (
              <div style={{ fontSize: etroit ? 22 : 34, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {dec(prix.valeur, 4)}<span style={{ fontSize: etroit ? 11 : 13, fontWeight: 700, color: 'var(--o-text2)', marginLeft: etroit ? 3 : 5 }}>{parKwh}</span>
              </div>
            )}
            {/* CE QU'ON TOUCHE en revendant, sous ce qu'on paie en achetant :
              * les deux ne se comparent que cote a cote. Absent tant que le
              * tableau de bord Energie ne declare pas de tarif de rachat. */}
            {prixVente != null && (
              <div style={{ marginTop: 3, fontSize: etroit ? 11 : 12, fontWeight: 700, color: 'var(--o-ok)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {tr('Revendu {p}', { p: dec(prixVente, 4) + ' ' + parKwh })}
              </div>
            )}
          </div>
        )}
      </div>
      {tempo && (
        <div data-tempo="" style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', columnGap: 6, fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' }}>
          {tempo.map((p, i) => (
            <span key={i} style={p.rouge ? { color: 'var(--o-bad)' } : undefined}>{p.texte}{i < tempo.length - 1 ? ' ·' : ''}</span>
          ))}
        </div>
      )}
      {/* Le creux de la prévision : la fenêtre continue la moins chère, deux heures. Demain, il le dit. */}
      {creux && (
        <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: 'var(--o-ok)' }}>
          {(new Date(creux.debut).toDateString() === new Date().toDateString() ? tr('Le moins cher : {de}–{a}', { de: heure(creux.debut), a: heure(creux.fin) })
            : tr('Le moins cher : demain {de}–{a}', { de: heure(creux.debut), a: heure(creux.fin) }))}
        </div>
      )}
      {bascule && (
        <div style={{ marginTop: 6, fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>
          {bascule.versHc ? tr('Heures creuses à partir de {h}', { h: heure(bascule.instant) }) : tr('Heures pleines à partir de {h}', { h: heure(bascule.instant) })}
        </div>
      )}
      {barre.length > 0 && (
        <>
          {/* Le repère « maintenant » DÉBORDE de la barre, en haut comme en bas :
            * il se voit mieux, et c'est ce que fait la maquette. Il est donc
            * FRÈRE de la barre, pas dedans — l'`overflow: hidden` qui arrondit
            * les créneaux le couperait net. */}
          <div style={{ position: 'relative', marginTop: 20 }}>
            <div role="img" aria-label={tr('Heures creuses : {plages}', { plages: creuses })} style={{ position: 'relative', height: 10, borderRadius: 6, overflow: 'hidden', background: 'var(--o-well)' }}>
              {barre.map((p, i) => (
                <span key={i} aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: p.gauche + '%', width: p.largeur + '%', background: p.hc ? HC : 'var(--o-accent-fond)', opacity: p.avenir ? 0.4 : 1 }} />
              ))}
            </div>
            <span aria-hidden="true" style={{ position: 'absolute', top: -5, left: maintenant + '%', width: 3, height: 20, borderRadius: 2, background: 'var(--o-text)', boxShadow: '0 0 0 2px var(--o-surfB)', transform: 'translateX(-50%)' }} />
          </div>
          {/* Minuit à minuit. Le dernier repère s'aligne à DROITE : centré sur
            * 100 %, la moitié de « 24h » sortirait de la carte. */}
          <div aria-hidden="true" style={{ position: 'relative', height: 14, marginTop: 7, fontSize: 11, fontWeight: 700, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>
            {[0, 6, 12, 18, 24].map(h => (
              <span key={h} style={h === 24 ? { position: 'absolute', right: 0 } : { position: 'absolute', left: (h / 24 * 100) + '%', transform: h ? 'translateX(-50%)' : 'none' }}>
                {repereHeure(h)}
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' }}>
            {/* LES CHIFFRES DE LA LÉGENDE SE TAISENT À PLUS DE DEUX TARIFS.
              * `hcLu` et `hpLu` valent alors le moins cher et le plus cher de
              * tous les créneaux — en Tempo, le bleu creuses et le rouge
              * pleines, qui n'ont jamais cours le même jour. Les deux puces
              * restent : elles servent à lire la barre. */}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: HC }} />{tr('Heures creuses')}{!multi && hcLu != null && <span style={{ color: 'var(--o-text)', fontVariantNumeric: 'tabular-nums' }}>{dec(hcLu, 4)}</span>}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: 'var(--o-accent-fond)' }} />{tr('Heures pleines')}{!multi && hpLu != null && <span style={{ color: 'var(--o-text)', fontVariantNumeric: 'tabular-nums' }}>{dec(hpLu, 4)}</span>}</span>
            {/* Le clair se dit en mots : la barre ne se lit pas qu'à la couleur. */}
            {barre.some(p => p.avenir) && <span style={{ fontWeight: 500, color: 'var(--o-text3)' }}>{tr('Plus clair : à venir')}</span>}
          </div>
        </>
      )}
      {/* Ce qu'on peut en faire, sous la barre (usage étape 11) : le jour rouge, l'électroménager à lancer, « Me prévenir ». */}
      <ConseilsEnergie hass={hass} EN={EN} eco={eco} devise={devise} prevision={prevision} />
      {lignes.length > 0 && (
        <div style={{ marginTop: 18 }}>
          {lignes.map(r => (
            <div key={r.l} data-ligne={r.cle || undefined} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 500, color: 'var(--o-text2)' }}>{r.l}{r.s && <span style={{ display: 'block', marginTop: 2, fontSize: 11.5, fontWeight: 500, color: r.sc || 'var(--o-text3)' }}>{r.s}</span>}</span>
              <span style={{ fontSize: 15, fontWeight: 800, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: r.c }}>{r.v}</span>
            </div>
          ))}
        </div>
      )}
      {/* « ET AVEC UN AUTRE CONTRAT ? » (lot D, ADR 0406, C18) : un ou deux prix connus ; pas à plus de deux tarifs (Tempo et
        * assimilés), que la comparaison ne sait pas rejouer, ni sur un prix qui varie. */}
      {!multi && !varie && prix.valeur != null && compteursConso(EN).length > 0 && (
        <button type="button" data-contrat="" onClick={() => setContrat(true)}
          style={{ alignSelf: 'flex-start', marginTop: 14, minHeight: 36, padding: '0 14px', borderRadius: 10, border: 'var(--o-bw,1px) solid var(--o-bd2)', background: 'var(--o-s1)', color: 'var(--o-text1)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          {tr('Et avec un autre contrat ?')}
        </button>
      )}
      {contrat && (
        <Suspense fallback={null}>
          <FeuilleContrat hass={hass} actuel={prix.unique ? 'base' : 'hchp'} prix={prix.unique ? { base: prix.valeur } : { hc: hcLu, hp: hpLu }}
            abonnement={num(EN.abonnement)} plages={eco.plagesJour || []} compteurs={compteursConso(EN)} onClose={() => setContrat(false)} />
        </Suspense>
      )}
    </section>
  );
}

/* Le petit rail de « Comparer », dessiné UNE fois (audit du 12/11, lot 5b) : l'ordinateur et le téléphone l'écrivaient
 * chacun, trait pour trait. Seul le bouton qui le porte change d'un format à l'autre. */
function RailComparer({ allume }) {
  return (
    <span style={{ position: 'relative', width: 34, height: 20, borderRadius: 999, background: allume ? 'var(--o-accent-fond)' : 'var(--o-well0)', transition: 'background var(--o-dur) var(--o-courbe)', flexShrink: 0 }}>
      <RondBascule on={allume} taille="s" />
    </span>
  );
}

/**
 * L'HISTORIQUE feuilletable : jour, semaine, mois, année.
 *
 * Les compteurs sont ceux que la vue lit déjà pour « aujourd'hui » : rien de
 * neuf à régler, Home Assistant tient les statistiques de tout capteur qui
 * déclare un `state_class`. Sans statistiques — pas de `recorder`, ou des
 * compteurs trop jeunes — la section n'existe pas.
 */
export function SectionHistorique({ hass, EN = {}, prefs = null, tour = 0, devise = '€', etroit = false }) {
  const { unite } = lecteurs(hass);
  const [periode, setPeriode] = useState('jour');
  const [recul, setRecul] = useState(0);
  const [comparer, setComparer] = useState(false);
  const dec = (v, d) => nombre(v, d);

  const aHcHp = !!(EN.consoJourHc && EN.consoJourHp);
  const consoIds = compteursConso(EN);
  const prodIds = idsDe(EN, 'prodJour');
  // Les pièces du bilan (achat, panneaux, revente, batterie) et le coût voyagent ensemble : une seule requête pour la période.
  const pieces = piecesMaison(EN, prefs);
  const ids = [...pieces.ids, EN.coutJour].filter(Boolean);
  const facteurs = {};
  ids.forEach(id => { facteurs[id] = id === EN.coutJour ? 1 : facteurKwh(unite(id)); });
  const hist = useStats(hass, ids, periode, recul, tour, facteurs);
  /* La période PRÉCÉDENTE, pour la comparaison : une deuxième lecture, et
   * seulement quand la bascule est mise — sinon on paierait une requête de plus
   * à chaque changement de page pour une ligne que personne ne regarde. */
  const avant = useStats(hass, comparer ? consoIds : [], periode, recul + 1, tour, facteurs);

  /* Plusieurs compteurs sous un seul nom : leurs valeurs s'additionnent case
   * par case. Une case reste vide tant qu'AUCUN n'a parlé. */
  const sommeDe = (sources, liste, nom, couleur) => {
    const dispo = liste.filter(id => Array.isArray(sources[id]));
    if (!dispo.length) return null;
    if (dispo.length === 1) return { nom, couleur, valeurs: sources[dispo[0]] };
    const n = hist.cases.length;
    const v = Array.from({ length: n }, () => null);
    dispo.forEach(id => sources[id].forEach((x, i) => {
      if (x != null && isFinite(x) && i < n) v[i] = (v[i] || 0) + x;
    }));
    return { nom, couleur, valeurs: v };
  };
  const une = (id, nom, couleur) => (id && Array.isArray(hist.series[id])) ? { nom, couleur, valeurs: hist.series[id] } : null;
  /* Deux compteurs NOMMÉS heures creuses et pleines se dessinent chacun dans sa
   * couleur ; deux compteurs anonymes n'ont pas de nom à afficher — ils se
   * réunissent sous « Réseau », plutôt que d'inventer lequel est lequel. */
  const nommes = aHcHp && consoIds.length === 2 && consoIds[0] === EN.consoJourHc;
  const series = [
    ...(nommes
      ? [une(EN.consoJourHc, tr('Heures creuses'), HC), une(EN.consoJourHp, tr('Heures pleines'), 'var(--o-accent)')]
      : [sommeDe(hist.series, consoIds, tr('Réseau'), 'var(--o-accent)')]),
    // Deux onduleurs, une seule courbe : le solaire de la maison.
    sommeDe(hist.series, prodIds, tr('Solaire'), 'var(--o-gold)'),
  ].filter(Boolean);
  const cmp = comparer ? sommeDe(avant.series, consoIds, '', '') : null;
  const veille = cmp ? cmp.valeurs : null;
  /* LA SECTION NE DISPARAIT PAS LE TEMPS D'UNE REQUETE. Changer de periode
   * relance la lecture : les series repartaient vides, le composant rendait
   * `null`, la carte s'effaçait et la page remontait d'un coup sous le doigt.
   * On garde le dernier graphe lisible jusqu'à l'arrivée du suivant. */
  const dernier = useRef(null);
  if (series.length) dernier.current = { series, cases: hist.cases };
  const vu = series.length ? { series, cases: hist.cases } : dernier.current;
  if (!vu) return null;

  const totalDe = (liste) => {
    let s = null;
    liste.filter(Boolean).forEach(id => { const v = sommeStat(hist.series[id]); if (v != null) s = (s || 0) + v; });
    return s;
  };
  // Le total de la MAISON (24/12, U16) : les barres gardent leurs sources, le total dit ce qu'elles nourrissent.
  const bilan = seriesMaison(hist.series, pieces);
  const tConso = bilan ? bilan.total : null;
  const nomConso = motConso(bilan && bilan.achatSeul);
  const tProd = totalDe(prodIds);
  const tCout = EN.coutJour ? sommeStat(hist.series[EN.coutJour]) : null;
  const PERIODES = [['jour', tr('Jour')], ['semaine', tr('Semaine')], ['mois', tr('Mois')], ['annee', tr('Année')]];
  /* « Aujourd'hui » et « Hier » sont des MOTS : `libellePeriode` ne rend que des
   * dates (stats.js), la traduction reste ici. */
  const titre = periode === 'jour' && recul === 0 ? tr('Aujourd’hui')
    : periode === 'jour' && recul === 1 ? tr('Hier')
      : periode === 'semaine' && recul === 0 ? tr('Cette semaine')
        : periode === 'mois' && recul === 0 ? tr('Ce mois-ci')
          : periode === 'annee' && recul === 0 ? tr('Cette année')
            : libellePeriode(periode, recul);

  return (
    <section style={{ ...CARTE, padding: etroit ? 14 : '22px 24px 20px' }}>
      {(() => {
        const totaux = [
          tConso != null && { l: nomConso, v: dec(tConso, 1), u: 'kWh' },
          tProd != null && { l: tr('Production'), v: dec(tProd, 1), u: 'kWh' },
          tCout != null && { l: tr('Coût'), v: dec(tCout, 2), u: devise },
        ].filter(Boolean);
        /* Au telephone les totaux passent SOUS les reglages, encadres et sur
          * trois colonnes : alignes a droite du titre, ils le compressaient
          * jusqu'a l'ellipse. */
        if (etroit) {
          return (
            <>
              <div style={SURTITRE}>{tr('Historique')}</div>
              <div style={TITRE}>{titre}</div>
            </>
          );
        }
        return (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div style={SURTITRE}>{tr('Historique')}</div>
              <div style={TITRE}>{titre}</div>
            </div>
            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
              {totaux.map(x => (
                <div key={x.l} style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)' }}>{x.l}</div>
                  <div style={{ marginTop: 3, fontSize: 17, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{x.v}<span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text2)', marginLeft: 4 }}>{x.u}</span></div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
      {/* Pas de `o-bar` ici : cette barre porte QUATRE réglages distincts, dont
        * une bascule. `.o-bar` les met sur une seule ligne qui glisse
        * (index.css, sous 760 px) et « Comparer » devenait inatteignable au
        * téléphone — elle passe à la ligne, comme celle des ambiances. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 16 }}>
        <div className={CL_ONGLETS} style={ONGLETS}>
          {PERIODES.map(([id, lb]) => (
            <button key={id} onClick={() => { setPeriode(id); setRecul(0); }} aria-pressed={periode === id} style={onglet(periode === id)}>{lb}</button>
          ))}
        </div>
        {/* AU TELEPHONE la navigation prend sa propre ligne, avec des boutons
          * assez grands pour le pouce. Serree contre les periodes, elle
          * n'offrait que des cibles de trente pixels. */}
        <div style={etroit
          ? { display: 'flex', alignItems: 'center', gap: 6, width: '100%' }
          : { display: 'inline-flex', alignItems: 'center', gap: 2, height: 38, padding: '0 3px', borderRadius: 12, background: 'var(--o-well)', border: 'var(--o-bw,1px) solid var(--o-bd2)', flexShrink: 0 }}>
          <button className="o-doigt" onClick={() => setRecul(r => Math.min(RECUL_MAX[periode], r + 1))} disabled={recul >= RECUL_MAX[periode]} aria-label={tr('Période précédente')}
            style={etroit
              ? { width: 44, height: 38, flexShrink: 0, border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 11, background: 'var(--o-well)', color: 'var(--o-text1)', cursor: recul >= RECUL_MAX[periode] ? 'default' : 'pointer', opacity: recul >= RECUL_MAX[periode] ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }
              : { width: 32, height: 30, border: 'none', borderRadius: 9, background: 'none', color: 'var(--o-text1)', cursor: recul >= RECUL_MAX[periode] ? 'default' : 'pointer', opacity: recul >= RECUL_MAX[periode] ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Fi i="angle-small-left" size={15} /></button>
          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, flex: etroit ? 1 : undefined, minWidth: 0, padding: '0 6px', fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', fontVariantNumeric: 'tabular-nums' }}><Fi i="calendar" size={12} color="var(--o-text3)" />{libellePeriode(periode, recul)}</span>
          <button className="o-doigt" onClick={() => setRecul(r => Math.max(0, r - 1))} disabled={recul === 0} aria-label={tr('Période suivante')}
            style={etroit
              ? { width: 44, height: 38, flexShrink: 0, border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 11, background: 'var(--o-well)', color: 'var(--o-text1)', cursor: recul === 0 ? 'default' : 'pointer', opacity: recul === 0 ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }
              : { width: 32, height: 30, border: 'none', borderRadius: 9, background: 'none', color: 'var(--o-text1)', cursor: recul === 0 ? 'default' : 'pointer', opacity: recul === 0 ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Fi i="angle-small-right" size={15} /></button>
        </div>
        {/* Les totaux, encadres sur trois colonnes : leur place au telephone,
          * sous les reglages et au-dessus du trace. */}
        {etroit && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 6, width: '100%' }}>
            {[
              tConso != null && { l: nomConso, v: dec(tConso, 1), u: 'kWh' },
              tProd != null && { l: tr('Production'), v: dec(tProd, 1), u: 'kWh' },
              tCout != null && { l: tr('Coût'), v: dec(tCout, 2), u: devise },
            ].filter(Boolean).map(x => (
              <div key={x.l} style={{ minWidth: 0, padding: '8px 10px', background: 'var(--o-well)', border: 'var(--o-bw,1px) solid var(--o-bd3)', borderRadius: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.l}</div>
                <div style={{ marginTop: 3, fontSize: 14, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{x.v}<span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text2)', marginLeft: 2 }}>{x.u}</span></div>
              </div>
            ))}
          </div>
        )}
        {!etroit && <button className="o-doigt" onClick={() => setComparer(v => !v)} aria-pressed={comparer}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 9, height: 38, padding: '0 6px', border: 'none', background: 'none', color: 'var(--o-text2)', font: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          <RailComparer allume={comparer} />
          {tr('Comparer')}
        </button>}
        {!etroit && <span style={{ flex: 1 }} />}
        {!etroit && (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' }}>
            {vu.series.map(s => (
              <span key={s.nom} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: vif(s.couleur) }} />{s.nom}</span>
            ))}
            {comparer && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><span style={{ width: 12, borderTop: '2px dashed var(--o-text3)' }} />{tr('Période précédente')}</span>}
          </div>
        )}
      </div>
      {/* UNE JOURNÉE se lit en courbe, le reste en barres : vingt-quatre points
        * dessinent un relief, trente-et-un jours comparent des totaux. */}
      <EnHistoBarres cases={vu.cases} series={vu.series} veille={veille} veilleNom={tr('Période précédente')}
        /* EN BARRES, LA JOURNEE AUSSI (08/10). Elle se tracait en aires
         * lissees : la courbe s'arretait net a l'heure courante, « coupee »,
         * alors qu'une barre absente dit simplement que l'heure n'est pas
         * passee. Les quatre periodes se lisent desormais pareil. */
        unite="kWh" decimales={periode === 'annee' ? 0 : 1} hauteur={etroit ? 190 : 290} mode="barres" />
      {etroit && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 10, fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' }}>
          {vu.series.map(s => (
            <span key={s.nom} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: vif(s.couleur) }} />{s.nom}</span>
          ))}
          <span style={{ flex: 1 }} />
          <button className="o-doigt" onClick={() => setComparer(v => !v)} aria-pressed={comparer}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 36, padding: 0, border: 'none', background: 'none', color: 'var(--o-text2)', font: 'inherit', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            <RailComparer allume={comparer} />
            {/* Le même mot qu'à l'ordinateur (audit du 12/11) : « Veille » nommait la même bascule au téléphone. */}
            {tr('Comparer')}
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * LE DETAIL D'UNE JOURNEE, ouvert en cliquant une case du calendrier.
 *
 * Le calendrier dit « ce jour-la, 14 kWh » et s'arrete la. La feuille repond
 * aux deux questions suivantes : a quelle heure, et combien ca a coute. On y
 * retrouve les trois chiffres du jour, son heure la plus chargee, et le profil
 * heure par heure — le meme trace que l'historique, en plus petit.
 *
 * `jour` est l'instant de MINUIT du jour choisi. Le recul se compte en JOURS
 * de calendrier, pas en tranches de 24 h : celle du changement d'heure en fait
 * 23 ou 25, et la feuille se serait ouverte sur la veille.
 */
function FeuilleJour({ hass, EN = {}, prefs = null, jour, devise = '\u20ac', onClose }) {
  const { unite } = lecteurs(hass);
  const dec = (v, d) => nombre(v, d);
  const d = new Date(jour);
  const minuit = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const recul = Math.max(0, Math.round((minuit(new Date()) - minuit(d)) / 864e5));

  const consoIds = compteursConso(EN);
  const prodIds = idsDe(EN, 'prodJour');
  const pieces = piecesMaison(EN, prefs);
  const ids = [...pieces.ids, EN.coutJour].filter(Boolean);
  const facteurs = {};
  ids.forEach(id => { facteurs[id] = id === EN.coutJour ? 1 : facteurKwh(unite(id)); });
  const h = useStats(hass, ids, 'jour', recul, 0, facteurs);

  const sommeDe = (liste) => {
    let s = null;
    liste.filter(Boolean).forEach(id => { const v = sommeStat(h.series[id]); if (v != null) s = (s || 0) + v; });
    return s;
  };
  const une = (id, nom, couleur) => (id && Array.isArray(h.series[id])) ? { nom, couleur, valeurs: h.series[id] } : null;
  /* Plusieurs compteurs de reseau SANS nom connu se somment en une seule
   * courbe : « Reseau ». Deux compteurs nommes — heures creuses et heures
   * pleines — gardent chacun le sien, c'est tout l'interet de les separer. */
  const reunies = () => {
    const dispo = consoIds.filter(id => Array.isArray(h.series[id]));
    if (!dispo.length) return null;
    if (dispo.length === 1) return { nom: tr('Réseau'), couleur: 'var(--o-accent)', valeurs: h.series[dispo[0]] };
    const n = h.cases.length;
    const v = Array.from({ length: n }, () => null);
    dispo.forEach(id => h.series[id].forEach((x, i) => { if (x != null && isFinite(x) && i < n) v[i] = (v[i] || 0) + x; }));
    return { nom: tr('Réseau'), couleur: 'var(--o-accent)', valeurs: v };
  };
  // Le solaire, tous onduleurs réunis en une courbe (chantier G3, D3).
  const solaire = () => {
    const dispo = prodIds.filter(id => Array.isArray(h.series[id]));
    if (!dispo.length) return null;
    if (dispo.length === 1) return une(dispo[0], tr('Solaire'), 'var(--o-gold)');
    const n = h.cases.length;
    const v = Array.from({ length: n }, () => null);
    dispo.forEach(id => h.series[id].forEach((x, i) => { if (x != null && isFinite(x) && i < n) v[i] = (v[i] || 0) + x; }));
    return { nom: tr('Solaire'), couleur: 'var(--o-gold)', valeurs: v };
  };
  const nommes = consoIds.length === 2 && consoIds[0] === EN.consoJourHc && consoIds[1] === EN.consoJourHp;
  const parts = [
    ...(nommes
      ? [une(EN.consoJourHc, tr('Heures creuses'), HC), une(EN.consoJourHp, tr('Heures pleines'), 'var(--o-accent)')]
      : [reunies()]),
    solaire(),
  ].filter(Boolean);

  // Le total de la maison, comme la case du calendrier qu'on vient de toucher (24/12, U16).
  const bilan = seriesMaison(h.series, pieces);
  const chiffres = [
    { l: motConso(bilan && bilan.achatSeul), v: bilan ? bilan.total : null, u: 'kWh', d: 1 },
    { l: tr('Production'), v: sommeDe(prodIds), u: 'kWh', d: 1 },
    { l: tr('Coût'), v: EN.coutJour ? sommeStat(h.series[EN.coutJour]) : null, u: devise, d: 2 },
  ].filter(x => x.v != null);

  /* L'HEURE LA PLUS CHARGEE : le genre de detail qu'on vient chercher en
   * ouvrant une journee, et qu'un total ne dit pas. La pointe cherchee est
   * celle de la consommation : les cases du meme bilan que le total. */
  const pointe = (() => {
    if (!bilan || !h.cases.length) return null;
    let meilleur = null;
    h.cases.forEach((c, i) => {
      const s = bilan.valeurs[i];
      if (s != null && s > 0 && (!meilleur || s > meilleur.v)) meilleur = { v: s, label: c.label };
    });
    return meilleur;
  })();

  const CHIFFRE = { minWidth: 0, padding: '10px 12px', background: 'var(--o-well)', border: 'var(--o-bw,1px) solid var(--o-bd3)', borderRadius: 14 };
  return (
    <BottomSheet onClose={onClose} title={d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>
      <div style={{ padding: '0 2px 6px' }}>
        {chiffres.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(104px,1fr))', gap: 10 }}>
            {chiffres.map(x => (
              <div key={x.l} style={CHIFFRE}>
                <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--o-text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.l}</div>
                <div style={{ marginTop: 4, fontSize: 20, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                  {dec(x.v, x.d)}<span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text2)', marginLeft: 3 }}>{x.u}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text3)' }}>{h.pret ? tr('pas encore de données') : tr('Chargement…')}</div>
        )}

        {pointe && (
          <div style={{ marginTop: 12, fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', fontVariantNumeric: 'tabular-nums' }}>
            {tr('Heure la plus chargée')} · {pointe.label} · {dec(pointe.v, 2)} kWh
          </div>
        )}

        {parts.length > 0 && (
          <>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 16, fontSize: 12, fontWeight: 700, color: 'var(--o-text2)' }}>
              {parts.map(p => (
                <span key={p.nom} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 3, background: vif(p.couleur), flexShrink: 0 }} />{p.nom}
                </span>
              ))}
            </div>
            {/* En barres comme l'historique : ce sont les memes heures. */}
            <EnHistoBarres cases={h.cases} series={parts} unite="kWh" decimales={2} hauteur={190} mode="barres" />
          </>
        )}
      </div>
    </BottomSheet>
  );
}

const JOUR_MS = 24 * 3600 * 1000;
const moyenne = (vals) => (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);

/**
 * Ce qui resume un mois : son total, sa moyenne par jour, son jour le plus
 * haut, et l'ecart de la moyenne avec le mois d'avant.
 *
 * La moyenne ne compte que les journees FINIES : aujourd'hui, a dix heures,
 * n'a encore presque rien consomme et tirerait le mois vers le bas. Le mois
 * d'avant est fini, lui, en entier. On compare des moyennes, pas des totaux :
 * le 10 du mois, un total ne se mesure pas a trente jours.
 */
export function resumeMois(cases = [], serie = null, serieVeille = null, maintenant = Date.now()) {
  if (!Array.isArray(serie)) return null;
  const finis = [];
  let haut = null;
  cases.forEach((c, i) => {
    const v = serie[i];
    if (v == null || !isFinite(v)) return;
    if (c.debut + JOUR_MS <= maintenant) finis.push(v);
    if (!haut || v > haut.v) haut = { v, debut: c.debut };
  });
  const moy = moyenne(finis);
  const moyVeille = moyenne((serieVeille || []).filter(v => v != null && isFinite(v)));
  return {
    total: sommeStat(serie),
    moyenne: moy,
    haut,
    ecart: moy != null && moyVeille ? (moy - moyVeille) / moyVeille : null,
  };
}

/* Les chiffres du mois, en une rangee : des chiffres separes par un filet,
 * pas des cartes dans la carte. L'ecart se colore selon ce qu'il annonce —
 * plus de production est une bonne nouvelle, plus de consommation non. */
function ChiffresMois({ resume, fmt, etroit, hausseBonne }) {
  const { total, moyenne: moy, haut, ecart } = resume;
  const ecartTexte = ecart == null || !isFinite(ecart) ? null
    : ({ 1: '+', [-1]: '−' }[Math.sign(ecart)] || '') + nombre(Math.abs(ecart * 100), 0) + ' %';
  const bon = ecart != null && Math.sign(ecart) === (hausseBonne ? 1 : -1);
  const items = [
    { lb: tr('Total du mois'), v: total != null ? fmt(total) : '—' },
    { lb: tr('Moyenne par jour'), v: moy != null ? fmt(moy) : '—',
      sous: ecartTexte && (etroit ? ecartTexte : tr('{p} sur le mois précédent', { p: ecartTexte })),
      couleur: ecart === 0 ? 'var(--o-text3)' : bon ? 'var(--o-ok)' : 'var(--o-bad)' },
    { lb: tr('Jour le plus haut'), v: haut ? fmt(haut.v) : '—',
      sous: haut && new Date(haut.debut).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) },
  ];
  return (
    <div style={{ display: 'flex', marginTop: etroit ? 12 : 18 }}>
      {items.map((it, k) => (
        <div key={k} style={{ flex: '1 1 0', minWidth: 0, padding: k ? (etroit ? '0 0 0 10px' : '0 0 0 20px') : 0, marginLeft: k ? (etroit ? 10 : 20) : 0, borderLeft: k ? 'var(--o-bw,1px) solid var(--o-bd2)' : 'none' }}>
          <div style={{ fontSize: etroit ? 11 : 11.5, fontWeight: 700, color: 'var(--o-text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.lb}</div>
          <div style={{ marginTop: 3, fontSize: etroit ? 15 : 22, fontWeight: 800, letterSpacing: '-.01em', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.v}</div>
          {it.sous && <div style={{ marginTop: 2, fontSize: etroit ? 11 : 12, fontWeight: 700, color: it.couleur || 'var(--o-text3)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.sous}</div>}
        </div>
      ))}
    </div>
  );
}

/**
 * Le calendrier des douze derniers mois.
 *
 * Il vient APRÈS les postes de consommation, d'où un composant à part : les
 * trois voyagent dans le même module, donc dans le même chargement.
 */
export function EnergieCalendrier({ hass, EN = {}, prefs = null, tour = 0, devise = '€', etroit = false }) {
  const { unite } = lecteurs(hass);
  const [mesure, setMesure] = useState('conso');
  /* AU TELEPHONE, un MOIS a la fois : trente-et-une colonnes sur douze lignes
   * sont illisibles sur 390 px. On feuillette donc les mois, comme un vrai
   * calendrier — c'est ce que montre la maquette mobile. */
  const [moisRecul, setMoisRecul] = useState(0);
  /* SUR UN GRAND ECRAN, le mois en grand d'abord (31/10, planche « Trade
   * Echo ») : chaque jour avec sa valeur, le total de chaque semaine, et les
   * chiffres qui resument le mois. Le damier des douze mois reste a un clic. */
  const [vue, setVue] = useState('mois');
  const enMois = etroit || vue === 'mois';
  /* Le jour dont on lit le detail, ou `null`. Une case du calendrier l'ouvre —
   * l'infobulle du systeme ne disait qu'une valeur, en noir sur blanc, hors du
   * theme (demande du 07/10). */
  const [jourOuvert, setJourOuvert] = useState(null);
  /* LE MEME REMEDE QUE POUR LE DAMIER ET L'HISTORIQUE. Changer de mois relance
   * la lecture : la serie repartait vide, le composant rendait `null`, la carte
   * s'effacait et la page remontait d'un coup sous le doigt. On garde le
   * dernier mois lisible jusqu'a l'arrivee du suivant — les cases voyagent avec
   * lui, elles changent de mois en meme temps que les valeurs. */
  const dernierMois = useRef(null);
  const dec = (v, d) => nombre(v, d);

  const pieces = piecesMaison(EN, prefs);
  const PAR_MESURE = {
    conso: pieces.achat.length ? pieces.ids : [],
    prod: idsDe(EN, 'prodJour'),
    cout: [EN.coutJour].filter(Boolean),
  };
  const choix = PAR_MESURE[mesure] && PAR_MESURE[mesure].length ? mesure : (PAR_MESURE.conso.length ? 'conso' : null);
  const liste = choix ? PAR_MESURE[choix] : [];
  const facteurs = {};
  liste.forEach(id => { facteurs[id] = choix === 'cout' ? 1 : facteurKwh(unite(id)); });
  const cal = useStats(hass, liste, enMois ? 'mois' : 'calendrier', enMois ? moisRecul : 0, tour, facteurs);
  /* Le mois d'avant, pour dire si la moyenne monte ou baisse. Rien a lire
   * quand on regarde les douze mois. */
  const veille = useStats(hass, enMois ? liste : [], 'mois', moisRecul + 1, tour, facteurs);
  const cumul = (st) => {
    const dispo = liste.filter(id => Array.isArray(st.series[id]));
    if (!dispo.length) return null;
    const n = st.cases.length;
    const out = Array.from({ length: n }, () => null);
    dispo.forEach(id => st.series[id].forEach((v, i) => {
      if (v != null && isFinite(v) && i < n) out[i] = (out[i] || 0) + v;
    }));
    return out;
  };
  /* La consommation est un BILAN, pas une somme (24/12, U16) : la revente et la charge s'en retirent. Le mois d'avant se
   * compare à la même chose : à l'achat si ce mois-ci n'est qu'un achat, à rien si c'est lui qui a une pièce muette. */
  const bilan = choix === 'conso' ? seriesMaison(cal.series, pieces) : null;
  const bilanAvant = choix === 'conso' && enMois ? seriesMaison(veille.series, pieces) : null;
  const serie = choix === 'conso' ? (bilan ? bilan.valeurs : null) : cumul(cal);
  const serieVeille = !enMois ? null : choix !== 'conso' ? cumul(veille)
    : !bilan || !bilanAvant ? null : bilan.achatSeul ? bilanAvant.achats : bilanAvant.achatSeul ? null : bilanAvant.valeurs;
  // L'étiquette voyage avec la série affichée : le temps d'une lecture, l'ancienne garde son nom.
  const nomme = useRef(false);
  if (bilan) nomme.current = bilan.achatSeul;
  const noms = MESURE_NOM(nomme.current);
  const frais = (serie && !enMois) ? damier(cal.cases, serie) : [];
  /* Comme l'historique : passer de « Consommation » à « Production » relance la
   * lecture, et un damier vide ferait disparaître la carte sous le doigt. */
  const dernier = useRef(null);
  if (frais.length) dernier.current = frais;
  const mois = frais.length ? frais : dernier.current;
  if (!enMois && (!mois || !mois.length)) return null;
  if (enMois && serie) dernierMois.current = { cases: cal.cases, serie };
  const vuMois = enMois ? (serie ? { cases: cal.cases, serie } : dernierMois.current) : null;
  if (enMois && !vuMois) return null;
  const TEINTE = { conso: 'var(--o-accent-rgb)', prod: 'var(--o-gold-rgb)', cout: 'var(--o-purple-rgb)' };
  const estCout = choix === 'cout';
  const fmt = (v) => (estCout ? dec(v, 2) + ' ' + devise : dec(v, 1) + ' kWh');
  const resume = enMois && vuMois ? resumeMois(vuMois.cases, vuMois.serie, serieVeille) : null;

  return (
    <section style={{ ...CARTE, padding: etroit ? 14 : '22px 24px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          <div style={SURTITRE}>{tr('Le calendrier')}</div>
          <div style={TITRE}>{enMois ? tr('{m} par jour', { m: noms[choix] || noms.conso }) : tr('Les douze derniers mois')}</div>
        </div>
        {!etroit && (
          <div className={CL_ONGLETS} style={ONGLETS}>
            {[['mois', tr('Mois')], ['annee', tr('Année')]].map(([id, lb]) => (
              <button key={id} onClick={() => setVue(id)} aria-pressed={vue === id} style={onglet(vue === id)}>{lb}</button>
            ))}
          </div>
        )}
        <div className={CL_ONGLETS} style={ONGLETS}>
          {[['conso', noms.conso], ['prod', noms.prod], ['cout', noms.cout]]
            .filter(([id]) => PAR_MESURE[id] && PAR_MESURE[id].length).map(([id, lb]) => (
              <button key={id} onClick={() => setMesure(id)} aria-pressed={choix === id} style={onglet(choix === id)}>{lb}</button>
            ))}
        </div>
      </div>
      {enMois ? (
        <>
          {/* Un mois a la fois : la fleche de gauche remonte, celle de droite
            * s'arrete au mois en cours — on ne feuillette pas l'avenir. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 12, maxWidth: etroit ? 'none' : 340 }}>
            <button className="o-doigt" onClick={() => setMoisRecul(r => Math.min(RECUL_MAX.mois, r + 1))} disabled={moisRecul >= RECUL_MAX.mois} aria-label={tr('Période précédente')}
              style={{ width: 44, height: 38, flexShrink: 0, border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 11, background: 'var(--o-well)', color: 'var(--o-text1)', cursor: moisRecul >= RECUL_MAX.mois ? 'default' : 'pointer', opacity: moisRecul >= RECUL_MAX.mois ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Fi i="angle-small-left" size={15} /></button>
            <span style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden' }}>{libellePeriode('mois', moisRecul)}</span>
            <button className="o-doigt" onClick={() => setMoisRecul(r => Math.max(0, r - 1))} disabled={moisRecul === 0} aria-label={tr('Période suivante')}
              style={{ width: 44, height: 38, flexShrink: 0, border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 11, background: 'var(--o-well)', color: 'var(--o-text1)', cursor: moisRecul === 0 ? 'default' : 'pointer', opacity: moisRecul === 0 ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Fi i="angle-small-right" size={15} /></button>
          </div>
          {resume && <ChiffresMois resume={resume} fmt={fmt} etroit={etroit} hausseBonne={choix === 'prod'} />}
          <div style={{ marginTop: etroit ? 12 : 18 }}>
            <CalendrierMois cases={vuMois.cases} serie={vuMois.serie} rgb={TEINTE[choix] || TEINTE.conso} formater={(v) => dec(v, estCout ? 2 : (v < 10 ? 1 : 0))} onJour={setJourOuvert}
              semaines={!etroit} hauteur={etroit ? null : 64} formaterSemaine={(v) => dec(v, estCout ? 2 : 1)} />
          </div>
        </>
      ) : (
        <div style={{ marginTop: 16 }}>
          <EnCalendrier mois={mois} rgb={TEINTE[choix] || TEINTE.conso} formater={fmt} onJour={setJourOuvert} />
        </div>
      )}
      {jourOuvert != null && (
        <FeuilleJour hass={hass} EN={EN} prefs={prefs} jour={jourOuvert} devise={devise} onClose={() => setJourOuvert(null)} />
      )}
    </section>
  );
}

/**
 * LES BILANS du mois et de l'année, sous l'aperçu.
 *
 * Ils exigeaient des capteurs `consoMois`, `consoAnnee`, `prodAnnee` — que
 * Home Assistant ne publie nulle part. Seule une maison qui les avait fabriqués
 * à la main voyait ces trois tuiles (07/10).
 *
 * Ils se calculent maintenant depuis les STATISTIQUES, qui existent chez tout
 * le monde : UNE requête sur l'année au pas du mois donne douze lignes — la
 * dernière est le mois en cours, leur somme est l'année. Les capteurs de la
 * fiche gardent la priorité quand ils existent : une maison qui tient ses
 * propres compteurs sait mieux que nous ce qu'elle veut montrer.
 */
/* L'AMORTISSEMENT DES PANNEAUX (lot D, ADR 0406, M7) : la production et la revente de chaque mois depuis le début,
 * lues une fois (vingt ans au plus, au mois) — seulement quand le coût des panneaux est saisi. `{ mois, jours }`, ou null. */
function useMoisSolaires(hass, prodIds, exportIds, actif) {
  const [lu, setLu] = useState(null);
  const vivantHass = useRef(hass);
  vivantHass.current = hass;
  const cle = actif && prodIds.length ? prodIds.join('|') + '>' + exportIds.join('|') : '';
  useEffect(() => {
    let vivant = true;
    const h = vivantHass.current;
    if (!cle || !h || typeof h.callWS !== 'function') { setLu(null); return undefined; }
    const [prod, exp] = cle.split('>').map(x => x.split('|').filter(Boolean));
    const fin = new Date(), debut = new Date(fin.getFullYear() - 20, 0, 1);
    const ids = [...prod, ...exp];
    h.callWS({ type: 'recorder/statistics_during_period', start_time: debut.toISOString(), end_time: fin.toISOString(), statistic_ids: ids, period: 'month', types: ['change'] })
      .then((res) => {
        if (!vivant) return;
        const S = (vivantHass.current && vivantHass.current.states) || {};
        const parMois = new Map();
        const ajouter = (id, cleM) => {
          const f = facteurKwh((S[id] && S[id].attributes && S[id].attributes.unit_of_measurement) || 'kWh');
          for (const x of (res && res[id]) || []) {
            const t = typeof x.start === 'number' ? x.start : Date.parse(x.start);
            if (!Number.isFinite(t) || typeof x.change !== 'number') continue;
            const m = parMois.get(t) || { prod: null, export: 0 };
            m[cleM] = (m[cleM] || 0) + x.change * f;
            parMois.set(t, m);
          }
        };
        prod.forEach(id => ajouter(id, 'prod'));
        exp.forEach(id => ajouter(id, 'export'));
        const tri = [...parMois].sort((a, b) => a[0] - b[0]);
        const premier = tri.find(([, m]) => m.prod > 0);
        setLu(premier ? { mois: tri.filter(([t]) => t >= premier[0]).map(([, m]) => m), jours: (Date.now() - premier[0]) / 864e5 } : null);
      })
      .catch(() => { if (vivant) setLu(null); });
    return () => { vivant = false; };
  }, [cle]);
  return lu;
}

export function BilansEnergie({ hass, EN = {}, prefs = null, tour = 0, devise = '€', etroit = false }) {
  const { avail, num, unite, kwh } = lecteurs(hass);
  const dec = (v, d) => nombre(v, d);
  const prodIds = idsDe(EN, 'prodJour');
  const pieces = piecesMaison(EN, prefs);
  const ids = [...pieces.ids, EN.coutJour].filter(Boolean);
  const facteurs = {};
  ids.forEach(id => { facteurs[id] = id === EN.coutJour ? 1 : facteurKwh(unite(id)); });
  const an = useStats(hass, ids, 'annee', 0, tour, facteurs);

  /* Le mois en cours est la DERNIÈRE case lue, pas la douzième : en janvier,
   * les onze suivantes n'existent pas encore. */
  const dernierMois = (liste) => {
    let s = null;
    liste.filter(Boolean).forEach(id => {
      const serie = an.series[id];
      if (!Array.isArray(serie)) return;
      for (let i = serie.length - 1; i >= 0; i--) {
        if (serie[i] != null && isFinite(serie[i])) { s = (s || 0) + serie[i]; return; }
      }
    });
    return s;
  };
  const total = (liste) => {
    let s = null;
    liste.filter(Boolean).forEach(id => { const v = sommeStat(an.series[id]); if (v != null) s = (s || 0) + v; });
    return s;
  };
  // Le capteur de la fiche d'abord, la statistique ensuite.
  const ou = (id, calcule) => (avail(id) ? kwh(id) : calcule);
  /* La consommation : le bilan de la maison (24/12, U16). Le mois en cours est sa dernière case lue ; une pièce sans une
   * ligne CE mois-là, et ce n'est que l'achat. Un capteur de la fiche qui ne compte que l'achat cède au bilan. */
  const bilanAn = seriesMaison(an.series, pieces);
  const k = bilanAn ? bilanAn.achats.reduce((m, v, i) => (v != null ? i : m), -1) : -1;
  const plein = k >= 0 && bilanAn.sur && !bilanAn.achatSeul && bilanAn.complete(k);
  const bilanMois = k >= 0 ? { total: plein || !bilanAn.sur ? bilanAn.valeurs[k] : bilanAn.achats[k], achat: bilanAn.achats[k], achatSeul: bilanAn.sur && !plein, sur: bilanAn.sur } : null;
  const consoMois = capteurOuBilan(avail(EN.consoMois) ? kwh(EN.consoMois) : null, bilanMois);
  const consoAn = capteurOuBilan(avail(EN.consoAnnee) ? kwh(EN.consoAnnee) : null, bilanAn);
  const prodAn = ou(EN.prodAnnee, prodIds.length ? total(prodIds) : null);
  const coutMois = avail(EN.coutMois) ? num(EN.coutMois) : (EN.coutJour ? dernierMois([EN.coutJour]) : null);
  const uniteDe = (id) => symboleMonnaie(unite(id) || devise);
  /* L'amortissement (M7) : le coût saisi dans les réglages de l'énergie ; le prix d'achat, le moyen des tarifs de la maison ;
   * le prix de rachat, le plus haut que le tableau Énergie déclare. Rien sans coût, avant 90 jours, ni sans gain. */
  const coutPanneaux = Number((cfgVal('loggia_energie', null) || {}).installation) || 0;
  const solaires = useMoisSolaires(hass, prodIds, idsDe(EN, 'injectionJour'), coutPanneaux > 0);
  const tarifs = tarifsMaison(EN, enPrix(), (id) => num(id));
  const ventes = enVente().map(p => (p.valeur != null ? p.valeur : num(p.entite))).filter(v => typeof v === 'number' && isFinite(v));
  const amorti = solaires && tarifs.length ? amortissement({ ...solaires, cout: coutPanneaux, prixAchat: tarifs.reduce((x, t) => x + t.prix, 0) / tarifs.length, prixVente: ventes.length ? Math.max(...ventes) : null }) : null;
  const codeDevise = (hass && hass.config && hass.config.currency) || 'EUR';

  const tuiles = [
    consoMois.kwh != null && { l: consoMois.achatSeul ? tr('Achat du mois') : tr('Consommation du mois'), v: dec(consoMois.kwh, 1), u: 'kWh', s: coutMois != null ? dec(coutMois, 2) + ' ' + uniteDe(EN.coutMois || EN.coutJour) : null },
    consoAn.kwh != null && { l: consoAn.achatSeul ? tr('Achat de l’année') : tr('Consommation de l’année'), v: dec(consoAn.kwh, 0), u: 'kWh', s: null },
    /* Plus rien sous la production de l'année (24/12, audit des utilisateurs, U17 ; ADR 0418) : c'était l'économie du MOIS,
     * déjà dite sous son nom dans la carte du tarif. Le gain d'une année ne se connaît que panneaux chiffrés, plus bas. */
    prodAn != null && { l: tr('Production de l’année'), v: dec(prodAn, 0), u: 'kWh', s: null },
    amorti && { l: tr('Panneaux remboursés'), v: String(Math.round(amorti.part * 100)), u: '%',
      s: [amorti.annee ? tr('vers {a}', { a: amorti.annee }) : null, tr('{e} par an', { e: enDevise(Math.round(amorti.gainAn), codeDevise) })].filter(Boolean).join(' · ') },
  ].filter(Boolean);
  if (!tuiles.length) return null;

  /* AU TELEPHONE les bilans sont des LIGNES, pas des tuiles : trois cartes de
   * plus sous l'ecran, pour trois nombres qu'on lit en passant. Libelle a
   * gauche, valeur a droite, un trait entre chacune. */
  if (etroit) {
    return (
      <div style={{ marginTop: 6 }}>
        {tuiles.map(b => (
          <div key={b.l} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: 'var(--o-bw,1px) solid var(--o-bd3)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.l}</div>
              {b.s && <div style={{ marginTop: 2, fontSize: 11, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.s}</div>}
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{b.v}<span style={{ fontSize: 11, fontWeight: 700, color: 'var(--o-text2)', marginLeft: 3 }}>{b.u}</span></div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, marginTop: 24 }}>
      {tuiles.map(b => (
        <div key={b.l} style={{ padding: '14px 16px', borderRadius: 14, background: 'var(--o-well)', border: 'var(--o-bw,1px) solid var(--o-bd3)', minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--o-text2)' }}>{b.l}</div>
          <div style={{ marginTop: 7, fontSize: 22, fontWeight: 800, letterSpacing: '-.01em', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{b.v}<span style={{ fontSize: 12, fontWeight: 700, color: 'var(--o-text2)', marginLeft: 4 }}>{b.u}</span></div>
          {b.s && <div style={{ marginTop: 5, fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.s}</div>}
        </div>
      ))}
    </div>
  );
}
