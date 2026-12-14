/* Les styles que plusieurs modules partageaient en copie (v3.49.0).
 *
 * Une carte du rail, l'étiquette d'un repère, la puce d'un filtre :
 * trois formes qui étaient recopiées d'un fichier à l'autre, et qui dérivaient
 * (9,5 contre 10,5 px, `minWidth` ou pas). Ici, une seule fois — les jetons du
 * thème, jamais une couleur en dur. */

/** Une carte du rail de l'Accueil (météo, CO₂, en ce moment…). */
export const CARTE_RAIL = { background: 'var(--o-surfA)', border: 'var(--o-bw,1px) solid var(--o-bd2)', borderRadius: 'var(--o-radius,18px)', boxShadow: 'var(--o-shadow)', color: 'var(--o-text)', minWidth: 0 };

/* Le liseré d'une carte ou d'un panneau (04/10). Un seul trait pour toutes :
 * « Liserés » (Apparence) pose `--o-bw` à 0 quand il est coupé, un thème qui
 * n'en dessine pas (Neumorphix, iOS, Material) le pose à 0 lui-même. Les
 * cartes de la maison l'ignoraient (`border: 'none'` en dur) : le réglage ne
 * bordait que le rail et les panneaux de Paramètres. `* { box-sizing:
 * border-box }` (index.css) : le trait se prend DANS la carte, 88 et 184
 * restent exacts. Même valeur que la bordure de CARTE_RAIL. */
export const LISERE = 'var(--o-bw,1px) solid var(--o-bd2)';

/** Le repère au-dessus d'une valeur (« Batterie », « Pièce ») ; sa taille suit celle du texte (tailletexte.js).
 *
 * En casse de phrase depuis l'audit du 08/12 (A6, T8) : c'étaient des petites capitales de 10 px à 800 et .08em,
 * illisibles à deux mètres d'une tablette, et la « micro-étiquette » réflexe des maquettes passe-partout. Le texte s'écrit comme
 * il se lit ; il prend le premier cran de l'échelle (12 px) et la graisse d'un nom (700). Un appelant qui passait moins de
 * 12 reçoit 12 : la casse de phrase est plus étroite que les capitales espacées, la ligne ne s'allonge pas. `lineHeight`
 * tenu à 1,2 : la ligne ne gagne qu'un pixel et demi dans une carte compacte. */
export const etiquette = (taille = 12) => ({ fontSize: `calc(${Math.max(12, taille)}px * var(--o-texte, 1))`, fontWeight: 700, lineHeight: 1.2, color: 'var(--o-text3)' });
/** L'ancien nom, gardé pour les appelants des cartes et des fiches : il ne dit plus des capitales. À remplacer par
 * `etiquette` au balayage. */
export const petitesCapitales = etiquette;

/* Le gabarit d'une carte de la maison — l'icône en haut à gauche, le titre
 * SOUS l'icône, le contenu ensuite ; hauteur standard, le liseré du réglage
 * « Liserés » (04/10 : il était `border: 'none'`, sourd à l'interrupteur).
 *
 * `App.jsx` et la vue Système en tenaient chacun une copie (`RM_CARD` et
 * `SYS_CARTE`), et un test les comparait morceau par morceau pour qu'elles ne
 * dérivent pas. C'est le même dessin : il vit ici (plan M1, première étape).
 * Les deux différences restent chez l'appelant, à découvert — la vue Système
 * borne sa boîte, l'Accueil anime la sienne. */
export const CARTE_MAISON = { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: 172, padding: 16, borderRadius: 'var(--o-radius,18px)', background: 'linear-gradient(180deg,var(--o-surfA),var(--o-surfB))', border: LISERE, boxShadow: 'var(--o-shadow,0 6px 16px rgba(0,0,0,.26))' };

/** La boîte d'icône d'une carte de la maison : la géométrie seule, l'appelant
 * pose le fond et la couleur (l'un donne un dégradé, l'autre un `rgba`). */
export const ICONE_CARTE = { width: 38, height: 38, borderRadius: 14, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' };

/** Le nom d'une carte de la maison, et sa ligne de détail. */
export const NOM_CARTE = { fontSize: 14, fontWeight: 700, color: 'var(--o-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
export const SOUS_CARTE = { fontSize: 12, fontWeight: 500, color: 'var(--o-text3)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

/** L'icône d'une vue perso qui n'en a pas choisi (audit du 08/12, C13) : une mise en page, neutre. C'étaient
 * les « étincelles », qui ne disaient rien de la vue. */
export const ICONE_VUE_PERSO = 'layout-fluid';

/** La puce d'un filtre : pleine quand elle est choisie. */
export const puce = (on) => ({ padding: '6px 12px', borderRadius: 10, cursor: 'pointer', fontSize: 12, fontWeight: 700, border: 'none', background: on ? 'var(--o-accent-fond)' : 'var(--o-s1)', color: on ? '#fff' : 'var(--o-text2)' });
/* La même, un cran plus haute, au gris non choisi plus clair : les
 * réglages des Volets et des Interrupteurs la tenaient en trois copies
 * (lot 15 de l’audit du 03/10). L'écart reste à découvert ; le choix — bleu
 * plein, texte blanc — ne se recopie plus. */
export const puceHaute = (on) => ({ ...puce(on), padding: '7px 12px', ...(on ? null : { color: 'var(--o-text1)' }) });

/* Un VRAI titre (`<h2>`) depuis le 20/09 : un lecteur d'écran saute de section
 * en section par les titres, et un bloc stylé n'en est pas un. `margin` et
 * `fontWeight` annulent ce que le navigateur donne à un h2 — rien ne bouge à l'œil.
 *
 * Il vivait dans App.jsx ; la section des ambiances Hue, chargée à la
 * demande depuis le 11/10 (scenes.jsx), le partage. */
export const sectionTitle = { margin: 0, fontWeight: 400, fontFamily: 'var(--o-serif, Newsreader, serif)', fontStyle: 'italic', fontSize: 19, color: 'var(--o-text2)' };
