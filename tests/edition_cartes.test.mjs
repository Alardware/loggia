// Le mode edition (maquette du 14/09), le meme partout : le bandeau, la carte
// d'edition, la fiche « Modifier l'entite », et le glisser libre.

// ASSERTIONS MODIFIÉES (19/10, vouvoiement de l'interface générale) : les textes cités ici passent au « vous » ; seule la clé française change (tests/vouvoiement_interface_1910.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONOLITHE, VUES_SORTIES, DASHBOARD } from './monolithe.mjs'; // App.jsx + les vues sorties du boot (ADR 0274) ; DASHBOARD : l'Accueil en entier, ses hooks compris (ADR 0283)

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (MONOLITHE + readFileSync(join(RACINE, 'src', 'views', 'voletsplan.jsx'), 'utf8') + VUES_SORTIES); // App.jsx + la vue « modes et planning », chargée à la demande depuis le 19/10 (borne du boot).
const NL = String.fromCharCode(10);
const bloc = (debut, fin) => { const d = src.indexOf(debut); assert.ok(d >= 0, debut + ' introuvable'); const f = src.indexOf(fin, d + 1); return src.slice(d, f < 0 ? undefined : f); };

test('le bandeau : le mot d’ordre de la maquette et ses trois boutons', () => {
  const b = bloc('function BandeauEdition(', NL + '}');
  assert.ok(b.includes("tr('Mode édition : attrapez une carte pour la déplacer où vous voulez, ou ajoutez, renommez et retirez une carte.')"));
  assert.ok(b.includes("tr('Ajouter une carte')") && b.includes("tr('Toutes les cartes')") && b.includes("tr('Terminer')"));
  assert.ok(b.includes('useContext(HeaderCtx)') && b.includes('ctx.onToggleEdit'), 'Terminer quitte l’edition par le contexte de l’en-tete');
  assert.ok(b.includes('ed.reset()'), 'Toutes les entites ramene la liste automatique');
});

test('la carte d’edition : icone, bouton de taille en coin, « Domaine · identifiant », Modifier et Supprimer — et on la saisit n’importe ou', () => {
  const c = bloc('function EditableCard(', NL + '}');
  assert.ok(c.includes("{tr('Modifier')}") && c.includes("{tr('Supprimer')}"), 'les deux boutons');
  assert.ok(c.includes("info.label + ' · ' + identifiantEdition(brut)"), 'le sous-titre de la maquette');
  assert.ok(c.includes('<Fi i="resize" size={13} />') && c.includes('onClick={() => ed.basculerCompact(id)}'), 'le bouton de taille en haut a droite : compacte ↔ standard (retour user du 15/09)');
  /* Le 04/10, la regle etait « le coin ne touche pas a la largeur » : UN seul
   * bouton, qui basculait les rangees. Le 06/10 l'utilisateur demande le
   * second — « ajoute le bouton simple double ». L'esprit tient : chacun son
   * bouton, et celui de la taille ne change toujours pas la largeur. */
  assert.ok(c.includes('onClick={() => ed.basculerLarge(id)}'), 'la largeur a SON bouton');
  assert.ok(c.includes('<Fi i="arrows-h" size={13} />'), 'et son icone, distincte de celle de la taille');
  const coin = c.slice(c.indexOf('const coin = '), c.indexOf('const peutElargir'));
  assert.ok(coin.length > 40 && !coin.includes('basculerLarge'), 'le bouton de TAILLE ne touche pas a la largeur');
  assert.ok(!c.includes('<Fi i="pencil" size={14} />'), 'plus de crayon en coin : Modifier suffit');
  assert.ok(c.includes('const bouton = boutonEdition, petit = BOUTON_PETIT;') && c.includes('style={BOUTON_COIN}'), 'les boutons sont ceux de toutes les cartes d’edition');
  /* Lot 13 de l'audit du 03/10 : la carte entière reste la PRISE au pointeur,
   * dans ses trois gabarits, mais n'est plus un bouton — le focus, le nom et
   * le clavier sont à sa surface, sœur de ses boutons. */
  assert.equal((c.match(/<div data-id=\{id\} \{\.\.\.prise\}/g) || []).length, 3, 'la carte entiere est la prise');
  assert.ok(!c.includes('role="button"'), 'la carte est redevenue un bouton qui contient des boutons');
  assert.ok(!c.includes("position: 'absolute', inset: 0, zIndex: 2"), 'plus de voile de saisie');
  assert.ok(c.includes('onPointerDown={stop}'), 'les boutons ne saisissent pas');
  assert.ok(c.includes('...RM_CARD'), 'au gabarit des cartes');
});

test('le glisser : prise immediate a la souris, 200 ms au doigt, la carte suit partout, les autres se rangent en direct', () => {
  const h = bloc('function useLayoutEditor(', NL + '}');
  assert.ok(h.includes('}, 200);'), 'appui court au doigt');
  assert.ok(!h.includes('380'), 'plus d’appui long');
  assert.ok(h.includes("d.fantome.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.04)'"), 'le fantome suit le pointeur, dans tous les sens');
  assert.ok(h.includes('const [ordreTemp, setOrdreTemp] = useState(null);') && h.includes('setOrdreTemp(l);'), 'l’ordre change pendant le geste');
  assert.ok(h.includes('return { ids: ordreTemp || ids,'), 'et la grille le montre');
  assert.ok(h.includes("if (d.temp.join('|') !== ids.join('|')) write({ order: d.temp });"), 'la configuration n’est ecrite qu’a la depose');
  assert.ok(h.includes("d.grid.querySelectorAll('[data-id]')"), 'les cases sont remesurees a chaque mouvement');
  assert.ok(!h.includes('dragOver'), 'plus de simple surlignage de la cible');
});

test('la fiche « Modifier l’entite » : nom, domaine, piece, identifiant, epingle — et pas d’etat de depart invente', () => {
  const f = bloc('function CardEditSheet(', NL + '}');
  // ASSERTION MODIFIÉE (audit du 10/12, H1) : les étiquettes en casse de phrase.
  ['Nom', 'Domaine', 'Pièce', 'Identifiant'].forEach(k => assert.ok(f.includes("tr('" + k + "')"), k));
  assert.ok(f.includes("tr('Modifier l’entité')") && f.includes("tr('Épinglée sur l’accueil')"));
  assert.ok(f.includes('declarerLumiere(brut, lumiere)'), 'une prise peut se declarer lumiere');
  assert.ok(f.includes('deplacerDansPiece(hass, brut, choixPiece)'), 'changer de piece deplace l’entite');
  // Deux boutons : fermer, c'est la croix de la feuille, la même partout (19/09).
  assert.ok(f.includes("tr('Supprimer')") && f.includes("tr('Enregistrer')") && !f.includes("tr('Annuler')"), 'Supprimer et Enregistrer ; plus d’« Annuler » à côté de la croix');
  assert.ok(!f.includes('État de départ') && !f.includes('Niveau'), 'Loggia n’invente pas ce que Home Assistant n’a pas dit');
  const m = bloc('function deplacerDansPiece(', NL + '}');
  assert.equal((m.match(/cfgSet\(/g) || []).length, 1, 'une seule ecriture pour toutes les pieces');
});

test('partout : pieces, volets et Objets ont le bandeau, la case d’ajout et la fiche', () => {
  const room = bloc('function RoomView(', NL + 'function ');
  assert.ok(room.includes('<BandeauEdition ed={ed} onAjouter={() => setAddSheet(true)}') && room.includes('<CarteAjout onClick={() => setAddSheet(true)} />') && room.includes('piece={room}'));
  assert.ok(!room.includes("tr('Ajouter un appareil')"), 'l’ancien bandeau de la piece a disparu');
  const volets = bloc('function VoletsContent(', NL + 'function ');
  assert.ok(volets.includes("<BandeauEdition ed={ed} onAjouter={() => setAddSheet(true)} ajouterLabel={tr('Ajouter un volet')} onEnt={onEnt} />") && volets.includes('<CarteAjout onClick={() => setAddSheet(true)}'));
  // Cinq depuis le 26/09 : « Ouverture » ouvre Objets filtre sur les volets,
  // comme Lumieres, Climat et Medias (la vue a modes vit sous `voletsplan`).
  assert.ok((src.match(/<ObjetsView hass=\{hass\} onNav=\{setView\}(?: filtre="[a-z]+")? edit=\{editMode && peutEditer\} onEnt=/g) || []).length === 5, 'Objets recoit l’edition sur ses cinq routes');
});

test('un seul type de carte, le standard : plus de CARTE dans la fiche, plus de type dans l’editeur', () => {
  const f = bloc('function CardEditSheet(', NL + '}');
  assert.ok(!f.includes("tr('CARTE')") && !f.includes('CarteApercu'), 'la partie CARTE a disparu');
  // ASSERTION MODIFIÉE (audit du 10/12, H1) : l'étiquette en casse de phrase.
  assert.ok(f.includes("tr('Largeur')"), 'la largeur reste');
  const h = bloc('function useLayoutEditor(', NL + '}');
  assert.ok(!h.includes('typeOf') && !h.includes('setType'), 'plus de type de carte dans l’editeur');
  assert.ok(!src.includes('function BoutonCarteLibre('), 'plus de carte libre');
  const room = bloc('function RoomView(', NL + 'function ');
  assert.ok(room.includes('const card = compacte ? dc.compact(id, lbl) : dc.card(id, lbl, zone);') && !room.includes('CvTyped'), 'la piece ne dessine que la carte standard, en une ou deux rangees');
  const volets = bloc('function VoletsContent(', NL + 'function ');
  assert.ok(volets.includes('const carte = compacte ? dc.compact(k, ed.labelOf(k)) : dc.card(k, ed.labelOf(k));') && !volets.includes('CvTyped'), 'les volets aussi');
});

test('des couleurs dans la fiche : l’icone porte la teinte du domaine, la piece la sienne', () => {
  /* Depuis la maquette du 29/09, le domaine et la piece sont des MENUS et non
   * plus des puces : quinze domaines dont deux se choisissent faisaient treize
   * boutons eteints, et douze pieces quatre rangees. La couleur, elle, n'a pas
   * bouge — chaque ligne porte celle de son domaine ou de sa piece, et la
   * ligne CHOISIE passe en accent plein, texte et icone en blanc. */
  const f = bloc('function CardEditSheet(', NL + '}');
  assert.ok(f.includes('<ListeChoix value={domaineChoisi}') && f.includes('options={optionsDomaine}'), 'le domaine est un menu');
  // ASSERTION MODIFIÉE (ADR 0419) : la teinte d'un ambre écrit prend son encre (`encreDe`), pas celle des remplissages.
  assert.ok(f.includes("const c = choisi ? '#fff' : encreDe(dm.rgb);"), 'l’icone du domaine est coloree, blanche sur la ligne choisie');
  assert.ok(f.includes('<ListeChoix value={choixPiece}') && f.includes('options={optionsPiece}'), 'la piece aussi');
  assert.ok(f.includes('habillagePiece(p, zone && zone.icon)') && f.includes('const couleur = hp.col;')
    && f.includes("color: p === choixPiece ? '#fff' : couleur"), 'la piece prend son icone et sa couleur — celle de l’habillage, teinte choisie comprise');
});

test('Accueil et Energie ont le meme bandeau, et la carte suit le doigt partout', () => {
  const home = DASHBOARD;
  assert.ok(home.includes('<BandeauEdition extra={<>'), 'l’Accueil a le bandeau');
  assert.ok(home.includes('poserFantome(hote,'), 'les sections et les pieces suivent le doigt');
  assert.ok(!src.includes('}, 380);'), 'plus d’appui long de 380 ms nulle part');
  const en = bloc('function EnergieContent(', NL + 'function ');
  assert.ok(en.includes("<BandeauEdition ed={ed} onAjouter={() => setEnAdd(true)} ajouterLabel={tr('Ajouter un poste')}") && en.includes("<CarteAjout onClick={() => setEnAdd(true)} label={tr('Ajouter un poste')} />"), 'l’Energie aussi');
});

test('la taille : compacte (une rangee de 88 px) ou standard (deux), rangee dans l’agencement et rendue partout', () => {
  const h = bloc('function useLayoutEditor(', NL + '}');
  assert.ok(h.includes("const estCompact = (id) => (layout.compacts || []).indexOf(id) >= 0;") && h.includes('write({ compacts: vide('), 'compacts, a cote de larges');
  assert.ok(h.includes('compacts: null') && h.includes('(layout.compacts || []).length'), 'Toutes les entites l’efface, et elle compte comme une retouche');
  assert.ok(h.includes('estLarge, basculerLarge, estCompact, basculerCompact }'), 'l’editeur la rend');
  const dc = bloc('function useDomainCards(', NL + '}');
  /* ASSERTION MODIFIÉE (étape 3 IoT, 25/10 ; I31) : une vanne, large ou compacte, passe aussi par `CvCard`, qui lui donne SA carte (chargée
   * à la demande) — avant la carte d'une prise, pour une prise désignée comme vanne ; la compacte reste `CvCard` dense. */
  assert.ok(dc.includes('const compact = (id, label = null) => card(id, label, null, true);') && dc.includes("if (chip || estVanneCarte(k)) return <M.entite id={id} hass={hass} minute={minute} label={label} onOpen={ouvrir} dense={chip} />;") /* ASSERTION MODIFIÉE (19/11, ADR 0377) : la carte protégée */ && dc.includes('return { card, compact, nom, plante, distributeur, sheets, fermer, ouvrir };'), 'la compacte passe par la fabrique : CvCard dense pour une entite, la chip du distributeur ou de la plante sinon');
  const c = bloc('function EditableCard(', NL + '}');
  assert.ok(c.includes("compact ? 'o-cvrow1' : ''") && c.includes('if (compact) {') && c.includes("minHeight: 0, height: '100%'"), 'la carte d’edition compacte tient sur une rangee');
  assert.ok(c.includes("brut.indexOf('zone:') !== 0") && c.includes('taille && !!ed.basculerCompact'), 'pas de compacte pour une zone fil pilote, ni la ou la vue n’en offre pas');
  const obj = bloc('function ObjetsView(', NL + '}');
  // ASSERTION MODIFIÉE (chantier Capteurs, étapes 2 et 3, tâche 5 ; C20) : une carte de groupe prend sa compacte aussi, dans la fabrique commune.
  // ASSERTION MODIFIÉE (chantier Capteurs, étapes 2 et 3, tâche 8 ; C28) : la vigilance météo aussi.
  // ASSERTION MODIFIÉE (chantier Capteurs, étapes 2 et 3, tâche 11 ; C32) : et la carte Piles.
  // ASSERTION MODIFIÉE (30/10, G3-E3) : la borne de recharge aussi.
  // ASSERTION MODIFIÉE (21/11, ADR 0386) : la voiture, la litière et la fontaine aussi.
  assert.equal((bloc('function useDomainCards(', NL + '}').match(/chip=\{chip\}/g) || []).length, 7, 'distributeur, plantes, piles, groupes, vigilance, borne et appareils composés prennent leur compacte, dans la fabrique commune');
  assert.ok(obj.includes('className="grid-objets grid-dense"') && obj.includes("(ed.estCompact(o.cle) ? 'o-cvrow1' : '')"), 'la grille d’Objets est dense, la compacte y prend une rangee');
  const en = bloc('function EnergieContent(', NL + 'function ');
  assert.ok(en.includes('taille={false}'), 'les postes d’Energie n’ont pas de compacte');
  const f = bloc('function CardEditSheet(', NL + '}');
  assert.ok(f.includes("tr('Carte compacte')") && f.includes('onToggle={() => ed.basculerCompact(id)}'), 'la fiche a la bascule aussi');
  const css = readFileSync(join(RACINE, 'src', 'index.css'), 'utf8');
  assert.ok(css.includes('.grid-dense > .o-cvrow1 { grid-row: span 1; }') && css.includes('.grid-dense { grid-auto-flow: row dense; grid-auto-rows: 88px; }'), 'une rangee = 88 px');
});

test('un segment, pas deux boutons : un rail, deux moities jointes', () => {
  /* Capture du 29/09, deux fois de suite : « pourquoi tu veux pas mettre comme
   * ça ». Deux boutons cote a cote, chacun avec son lisere et un ecart entre
   * eux, se lisent comme deux reglages ; un segment, c'est UN rail, et la
   * moitie choisie posee dedans en accent plein. La largeur d'une carte et les
   * onglets d'un appareil partagent donc le meme composant. */
  const seg = bloc('function Segment(', NL + '}');
  assert.ok(seg.includes("padding: 3, gap: 3, borderRadius: 12, background: 'var(--o-well)'") && seg.includes("border: 'var(--o-bw,1px) solid var(--o-bd2)'"),
    'le rail a perdu son fond ou son bord unique');
  assert.ok(seg.includes("border: 'none'") && seg.includes("background: on ? 'var(--o-accent-fond)' : 'transparent'") && seg.includes("color: on ? '#fff'"),
    'la moitie choisie n’est plus en accent plein, ou les moities ont repris un lisere');
  assert.ok(seg.includes('if (!on) onChange(o.id);'), 'toucher la moitie deja choisie la rejoue');
  /* Le segment Trait / Plein du 29/09 a ete retire le 30/09 — « tu as laisse
   * le bouton, enleve-le ». L'etiquette « ICÔNE » redevient donc seule. */
  const c = bloc('function ChoixIcone(', NL + '}');
  assert.ok(!c.includes('Segment'), 'le style de l’icone est revenu dans le selecteur');
  const f = bloc('function CardEditSheet(', NL + '}');
  assert.ok(f.includes("<Segment grandir value={!!ed.estLarge(id)}"), 'la largeur n’est plus un segment, ou ne prend plus toute la largeur');
});
