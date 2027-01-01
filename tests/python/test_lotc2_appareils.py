"""Lot C2 (ADR 0414) : chacun son telephone, quatre alertes d'appareils sur le telephone, la cuve que l'on designe.

Les regles tenues ici, une par defaut qu'on veut empecher :
  * « Faire sonner » : un compte ordinaire ne sonne que le telephone de SA personne (celle dont `user_id` est le sien), un
    administrateur tous ; le refus porte son code, AVANT toute autre lecture ; la liste ne dit que ce que le compte peut sonner ;
  * la tablette, la cuve, la voiture, l'encre : la MEME reconnaissance que l'ecran (`tests/fixtures/appareils_alertes_parite.json`,
    jouee aussi par `tests/lotc2_appareils.test.mjs`), jamais un nom ni un identifiant ecrit en dur ;
  * une notification par episode, a une etiquette stable, retiree quand la cause est reglee ; un interrupteur coupe retire la sienne ;
    une lecture muette ne ferme rien ; la cuve ne se tait qu'une fois remontee ; « commandez maintenant » demande un delai saisi ;
  * `loggia_cuves` : l'ancienne forme (un nombre) et la nouvelle se lisent toutes les deux, sans rien perdre.
"""
from __future__ import annotations

import asyncio
import json
import types
from datetime import datetime
from pathlib import Path

import pytest

from conftest import FauxStore, charger
from test_lotb_socle import FauxHass as HassSocle, FauxMagasin

RACINE = Path(__file__).resolve().parents[2]
PARITE = json.loads((RACINE / "tests" / "fixtures" / "appareils_alertes_parite.json").read_text(encoding="utf-8"))


def lancer(coro):
    return asyncio.run(coro)


@pytest.fixture
def aa():
    return charger("appareils_alertes")


@pytest.fixture
def regles_module():
    return charger("regles")


@pytest.fixture
def telephone():
    return charger("telephone")


def etat(valeur, **attributs):
    return types.SimpleNamespace(state=str(valeur), attributes=attributs)


# ── C22 : chacun le sien ────────────────────────────────────────────────────────
GENS = [
    {"person": "person.alex", "nom": "Alex", "present": True, "admin": True,
     "appareils": [{"service": "mobile_app_pixel", "nom": "Pixel"}]},
    {"person": "person.sam", "nom": "Sam", "present": False, "admin": False,
     "appareils": [{"service": "mobile_app_iphone", "nom": "iPhone"}]},
    {"person": "person.lou", "nom": "Lou", "present": True, "admin": False, "appareils": []},
]


class Etats:
    def __init__(self, table):
        self.table = table

    def async_entity_ids(self, domaine):
        return [i for i in self.table if i.startswith(domaine + ".")]

    def get(self, haid):
        return self.table.get(haid)


@pytest.fixture
def regles(regles_module, monkeypatch):
    async def decouvrir(_hass):
        return GENS

    monkeypatch.setattr(regles_module.destinataires, "decouvrir", decouvrir)
    hass = HassSocle()
    hass.states = Etats({"person.alex": etat("home", user_id="u-alex"), "person.sam": etat("away", user_id="u-sam"),
                         "person.lou": etat("home", user_id="u-lou"), "person.sans_compte": etat("home")})
    r = regles_module.Regles(hass, FauxMagasin({"service": "mobile_app_pixel"}))
    r._depot = FauxStore(None)
    r._maintenant = lambda: datetime(2026, 12, 15, 14, 0)
    return r


def test_un_compte_ordinaire_ne_voit_que_son_telephone(telephone, regles):
    assert lancer(telephone.permises(regles, "u-sam", False)) == ["person.sam"]
    assert lancer(telephone.permises(regles, "u-alex", False)) == ["person.alex"]


def test_un_compte_qui_n_a_pas_de_personne_ou_de_telephone_ne_voit_rien(telephone, regles):
    assert lancer(telephone.permises(regles, "u-lou", False)) == [], "Lou n'a pas de telephone de l'application"
    assert lancer(telephone.permises(regles, "u-inconnu", False)) == []
    assert lancer(telephone.permises(regles, None, False)) == []


def test_un_administrateur_voit_tous_les_telephones(telephone, regles):
    assert lancer(telephone.permises(regles, "u-alex", True)) == ["person.alex", "person.sam"]


def test_une_lecture_des_personnes_qui_echoue_ne_donne_jamais_toutes(telephone, regles):
    regles.hass.states = types.SimpleNamespace()  # ni `async_entity_ids` ni `get`
    assert telephone.siennes(regles.hass, "u-alex") == frozenset()
    assert lancer(telephone.permises(regles, "u-alex", False)) == []


def test_sonner_l_appareil_d_un_autre_est_refuse_sans_envoi(telephone, regles):
    refus = charger("refus")
    with pytest.raises(refus.RefusNomme) as e:
        lancer(telephone.sonner(regles, "person.sam", user_id="u-alex", admin=False))
    assert e.value.code == "telephone_pas_le_sien" and e.value.nomme == "person.sam"
    assert regles.hass.services.appels == [], "rien n'est parti"


def test_le_refus_vient_avant_toute_autre_lecture(telephone, regles):
    """Une personne sans telephone, ou qui n'existe pas, est aussi « pas la sienne » pour un compte ordinaire : il n'apprend pas qui
    a un telephone."""
    refus = charger("refus")
    for qui in ("person.lou", "person.inconnu", "person.sans_compte"):
        with pytest.raises(refus.RefusNomme) as e:
            lancer(telephone.sonner(regles, qui, user_id="u-sam", admin=False))
        assert e.value.code == "telephone_pas_le_sien"


def test_un_compte_sonne_son_propre_telephone_en_critique(telephone, regles, regles_module):
    r = lancer(telephone.sonner(regles, "person.sam", user_id="u-sam", admin=False))
    assert r == {"envoye": True, "attendre": 0}
    assert [(d, s) for d, s, _ in regles.hass.services.appels] == [("notify", "mobile_app_iphone")]
    assert regles.hass.services.appels[0][2]["data"]["push"] == regles_module.CRITIQUE["push"]


def test_un_administrateur_sonne_n_importe_quel_telephone(telephone, regles):
    assert lancer(telephone.sonner(regles, "person.sam", user_id="u-alex", admin=True))["envoye"] is True
    assert lancer(telephone.sonner(regles, "person.alex", user_id="u-alex", admin=True))["envoye"] is True
    with pytest.raises(ValueError):
        lancer(telephone.sonner(regles, "person.lou", user_id="u-alex", admin=True))


def test_son_propre_compte_sans_telephone_reste_une_erreur_de_format(telephone, regles):
    """Sa personne, mais pas de telephone decouvert : ce n'est pas un refus de droit, c'est qu'il n'y a rien a sonner."""
    refus = charger("refus")
    with pytest.raises(ValueError) as e:
        lancer(telephone.sonner(regles, "person.lou", user_id="u-lou", admin=False))
    assert not isinstance(e.value, refus.RefusNomme)


def _ws(telephone_module=None):
    voluptuous = pytest.importorskip("voluptuous")
    from doublures_ha import poser_websocket_api
    poser_websocket_api(voluptuous)
    return charger("websocket_api")


class Cx:
    def __init__(self, uid, admin):
        self.user = types.SimpleNamespace(id=uid, is_admin=admin)
        self.resultats, self.erreurs = [], []

    def send_result(self, mid, r=None):
        self.resultats.append((mid, r))

    def send_error(self, mid, code, message):
        self.erreurs.append((mid, code))


def test_la_liste_du_serveur_est_celle_du_compte(regles):
    ws = _ws()
    for uid, admin, attendu in (("u-sam", False, ["person.sam"]), ("u-alex", True, ["person.alex", "person.sam"]), ("u-lou", False, [])):
        cx = Cx(uid, admin)
        lancer(ws.handle_tel_liste(None, cx, {"id": 1}, regles))
        assert cx.resultats == [(1, {"personnes": attendu})], (uid, admin)


def test_la_commande_refuse_avec_son_code_et_n_envoie_rien(regles):
    ws = _ws()
    cx = Cx("u-sam", False)
    lancer(ws.handle_tel_sonner(None, cx, {"id": 7, "person": "person.alex"}, regles))
    assert cx.erreurs == [(7, "telephone_pas_le_sien")] and cx.resultats == []
    assert regles.hass.services.appels == []
    cx = Cx("u-sam", False)
    lancer(ws.handle_tel_sonner(None, cx, {"id": 8, "person": "person.sam"}, regles))
    assert cx.resultats == [(8, {"envoye": True, "attendre": 0})]
    cx = Cx("u-alex", True)
    lancer(ws.handle_tel_sonner(None, cx, {"id": 9, "person": "person.sam"}, regles))
    assert cx.erreurs == [] and cx.resultats[0][0] == 9


def test_le_code_du_refus_est_dit_par_l_ecran():
    texte = (RACINE / "src" / "refustelephone.js").read_text(encoding="utf-8")
    assert "telephone_pas_le_sien" in texte
    assert 'RefusNomme("telephone_pas_le_sien"' in (RACINE / "custom_components" / "loggia" / "telephone.py").read_text(encoding="utf-8")


# ── Les quatre alertes : la meme reconnaissance que l'ecran ──────────────────────
def _monter(cas):
    entrees = {x["id"]: {k: v for k, v in x.items() if k != "id"} for x in cas["entrees"]}
    etats = {i: etat(v["state"], **v["attributes"]) for i, v in cas["etats"].items()}
    personnes = [types.SimpleNamespace(entity_id=p["entity_id"], attributes=p["attributes"]) for p in cas["personnes"]]
    return entrees, etats, personnes


def _forme(aa, cas):
    entrees, etats, personnes = _monter(cas)
    c = aa.causes(entrees, etats, personnes, cuves=cas["cuves"], nuit=cas["nuit"], pas_voitures=cas.get("pas_voitures"))
    return {
        "tablette": sorted([a, x["niveau"]] for a, x in c["tablette"].items()),
        "cuve": sorted([a, x["niveau"], x["basse"]] for a, x in c["cuve"].items()),
        "voiture": sorted([a, x["niveau"]] for a, x in c["voiture"].items()),
        "encre": sorted(c["encre"]),
    }


@pytest.mark.parametrize("cas", PARITE["cas"], ids=[c["nom"] for c in PARITE["cas"]])
def test_le_serveur_dit_ce_que_dit_l_ecran(aa, cas):
    attendu = cas["attendu"] or {"tablette": [], "cuve": [], "voiture": [], "encre": []}
    assert _forme(aa, cas) == {k: sorted(v) for k, v in attendu.items()}


def test_un_interrupteur_coupe_ne_rend_rien(aa):
    cas = next(c for c in PARITE["cas"] if c["nom"] == "trois appareils, trois alertes")
    entrees, etats, personnes = _monter(cas)
    tous = {k: True for k in aa.INTERRUPTEURS}
    base = aa.causes(entrees, etats, personnes, nuit=True, actifs=tous)
    assert [k for k in aa.INTERRUPTEURS if base[k]] == ["tablette", "cuve", "encre"]
    for coupe in aa.INTERRUPTEURS:
        c = aa.causes(entrees, etats, personnes, nuit=True, actifs={**tous, coupe: False})
        assert c[coupe] == {}, coupe
        assert {k: c[k] for k in aa.INTERRUPTEURS if k != coupe} == {k: base[k] for k in aa.INTERRUPTEURS if k != coupe}, "les autres restent"


def test_les_interrupteurs_sont_allumes_tant_qu_on_ne_les_a_pas_coupes(aa):
    assert aa.interrupteurs(None) == {k: True for k in aa.INTERRUPTEURS}
    assert aa.interrupteurs({"appareils": {"cuve": False, "voiture": 0, "encre": None}}) == {"tablette": True, "cuve": False, "voiture": True, "encre": True}
    assert aa.interrupteurs({"appareils": "n'importe quoi"}) == {k: True for k in aa.INTERRUPTEURS}


def test_aucun_identifiant_ni_nom_en_dur_dans_le_module():
    texte = (RACINE / "custom_components" / "loggia" / "appareils_alertes.py").read_text(encoding="utf-8")
    import re
    for domaine in ("sensor", "binary_sensor", "device_tracker", "person", "vacuum"):
        # Seuls des PREFIXES de domaine (`sensor.`), jamais un identifiant complet (`sensor.cuve_fioul`).
        assert not re.search(r'["\']%s\.[a-z0-9_]+["\']' % domaine, texte), domaine
    assert "friendly_name" in texte  # le nom vient de l'etat, jamais d'un test sur le nom


def test_seules_les_personnes_dont_l_appareil_porte_le_traceur_sont_ecartees(aa):
    cas = next(c for c in PARITE["cas"] if c["nom"] == "le telephone d'une personne reste hors champ")
    entrees, etats, personnes = _monter(cas)
    assert aa.tablettes_basses(entrees, etats, personnes) == []
    assert [t["appareil"] for t in aa.tablettes_basses(entrees, etats, [])] == ["tab"]


# ── loggia_cuves : deux formes, rien de perdu ──────────────────────────────────────
def test_l_ancienne_forme_d_un_nombre_est_le_delai(aa):
    assert aa.reglage_cuve({"cuve": 7}, "cuve") == {"delai": 7, "mesure": None, "hauteur": 0.0, "unite": None}
    assert aa.reglage_cuve({"cuve": 7}, "autre")["delai"] == 0
    assert aa.reglage_cuve(None, "cuve")["delai"] == 0
    assert aa.reglage_cuve({"cuve": "7"}, "cuve")["delai"] == 7
    assert aa.reglage_cuve({"cuve": -3}, "cuve")["delai"] == 0


def test_la_nouvelle_forme_porte_la_designation(aa):
    r = aa.reglage_cuve({"c": {"delai": 5, "mesure": "sensor.x", "hauteur": 1800, "unite": "mm"}}, "c")
    assert r == {"delai": 5, "mesure": "sensor.x", "hauteur": 1800.0, "unite": "mm"}


def test_une_designation_sans_capteur_ou_sans_unite_connue_ne_designe_rien(aa):
    assert aa.reglage_cuve({"c": {"delai": 5, "mesure": "pas un identifiant"}}, "c")["mesure"] is None
    assert aa.reglage_cuve({"c": {"mesure": "sensor.x", "hauteur": 10, "unite": "km"}}, "c")["unite"] is None
    assert aa.reglage_cuve({"c": {"hauteur": 10, "unite": "mm"}}, "c") == {"delai": 0, "mesure": None, "hauteur": 0.0, "unite": None}
    assert aa.reglage_cuve({"c": ["liste"]}, "c")["delai"] == 0


def test_pourcentage_d_une_distance(aa):
    assert aa.pourcent_de_distance(900, "mm", 1800, "mm") == 50.0
    assert aa.pourcent_de_distance(90, "cm", 1800, "mm") == 50.0
    assert aa.pourcent_de_distance(900, "mm", 180, "cm") == 50.0
    assert aa.pourcent_de_distance(5000, "mm", 1800, "mm") == 100.0
    assert aa.pourcent_de_distance(-5, "mm", 1800, "mm") == 0.0
    assert aa.pourcent_de_distance(900, "mm", 0, "mm") is None
    assert aa.pourcent_de_distance(900, "km", 1800, "mm") is None
    assert aa.pourcent_de_distance(None, "mm", 1800, "mm") is None


# ── La date de commande : la pente de l'historique, a l'identique de l'ecran ──────
def _descente(jours, pente, depart=60.0, recharge=None):
    JOUR = 86400
    pts = []
    for j in range(jours + 1):
        v = depart - pente * j
        if recharge is not None and j >= recharge:
            v += 30
        pts.append((j * JOUR, v))
    return pts


def test_jours_restants_suit_la_pente(aa):
    pts = _descente(20, 1.0)
    assert aa.jours_restants(pts, niveau=40.0) == 40
    assert aa.jours_restants(pts) == 40


def test_jours_restants_se_tait_quand_on_ne_sait_pas(aa):
    assert aa.jours_restants(_descente(1, 1.0)) is None, "trop court"
    assert aa.jours_restants(_descente(20, 0.0)) is None, "plat"
    assert aa.jours_restants([(j * 86400, 10.0 + j) for j in range(10)]) is None, "monte"
    assert aa.jours_restants(_descente(20, 0.01)) is None, "sous 0,05 point par jour"
    assert aa.jours_restants(_descente(20, 0.1, depart=60.0), niveau=60.0) is None, "au-dela d'un an"


def test_une_recharge_efface_ce_qui_precede(aa):
    # Une pente de 1 point par jour, puis une recharge de 30 points au jour 20 : seul ce qui suit la recharge compte.
    pts = _descente(30, 1.0, depart=60.0, recharge=20)
    assert pts[19][1] == 41.0 and pts[20][1] == 70.0
    assert aa.jours_restants(pts, saut=15) == 60, "le dernier point (60) a pente 1 : soixante jours"
    # Sans la regle de la recharge, la pente melangee n'aurait rien dit de juste.
    assert aa.jours_restants(pts, saut=1000) != 60


def test_commandez_maintenant_demande_un_delai_et_une_estimation(aa):
    assert aa.commande_atteinte(5, 7) is True
    assert aa.commande_atteinte(7, 7) is True, "il reste exactement le delai : on commande"
    assert aa.commande_atteinte(8, 7) is False
    assert aa.commande_atteinte(5, 0) is False, "sans delai saisi, aucune date inventee"
    assert aa.commande_atteinte(None, 7) is False
    assert aa.commande_atteinte(0, 7) is False, "l'ecran ne garde que les estimations positives"


# ── Les episodes : veilles.py ────────────────────────────────────────────────────
class EtatsMaison:
    def __init__(self, table):
        self.table = dict(table)

    def async_all(self):
        return [types.SimpleNamespace(entity_id=i, state=v.state, attributes=v.attributes) for i, v in self.table.items()]

    def get(self, haid):
        return self.table.get(haid)

    def async_entity_ids(self, domaine):
        return [e for e in self.table if e.startswith(domaine + ".")]


class Services:
    def __init__(self):
        self.appels = []

    def has_service(self, domaine, service):
        return service in ("mobile_app_admin", "mobile_app_famille")

    async def async_call(self, domaine, service, data, blocking=False, context=None):
        self.appels.append((domaine, service, dict(data)))


@pytest.fixture
def veille(store_module, regles_module, monkeypatch):
    module = charger("veilles")
    faits = []

    def fabrique(cas_nom=None, alertes=None, cuves=None, nuit=True, historique=None, simulation=False):
        cas = next(c for c in PARITE["cas"] if c["nom"] == cas_nom)
        entrees, etats, _ = _monter(cas)
        partage = {"loggia_veilles": {"simulation": {"actif": True}} if simulation else {}, "loggia_alertes": {"service": "mobile_app_admin", **(alertes or {})}}
        if cuves is not None:
            partage["loggia_cuves"] = cuves
        elif cas["cuves"]:
            partage["loggia_cuves"] = cas["cuves"]
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": partage, "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        v = module.LoggiaVeilles.__new__(module.LoggiaVeilles)
        hass = types.SimpleNamespace(states=EtatsMaison({}), services=Services(), bus=None, taches=[])
        hass.states.table = dict(etats)
        hass.states.table["sun.sun"] = etat("below_horizon" if nuit else "above_horizon")
        hass.async_create_task = lambda coro: hass.taches.append(coro) or coro
        v.hass, v.store = hass, magasin
        v.cfg = lancer(v.async_config())
        v.signales = set()
        v._defait = []
        v._arrete = False
        v.regles = regles_module.Regles(hass, magasin)
        v.regles._depot = FauxStore(None)
        v._depot = FauxStore(None)
        v._entrees_registre = lambda: entrees
        v._maintenant = lambda: datetime(2026, 12, 15, 21 if nuit else 12, 0)
        if historique is not None:
            async def points(haid, debut, fin):
                return historique
            v._points_cuve = points
        faits.append(v)
        return v

    yield fabrique
    for v in faits:
        for coro in v.hass.taches:
            coro.close()


def _envoyes(v):
    return [(s, d["message"], (d.get("data") or {}).get("tag")) for _, s, d in v.hass.services.appels]


def test_la_tablette_previent_une_fois_puis_s_efface_quand_elle_charge(veille):
    v = veille("tablette basse qui ne charge pas", alertes={"service": "mobile_app_admin"})
    lancer(v._async_appareils())
    assert _envoyes(v) == [("mobile_app_admin", "Tablette salon : 14 %, pas sur secteur", "loggia-veilles-tablette-tab")]
    assert "tablette:tab" in v.signales
    lancer(v._async_appareils())
    assert len(v.hass.services.appels) == 1, "une notification par episode : pas de doublon"
    # Branchee : la cause est reglee, la notification est retiree (son etiquette).
    v.hass.states.table["sensor.tab_charge"] = etat("charging")
    lancer(v._async_appareils())
    assert "tablette:tab" not in v.signales
    assert v.hass.services.appels[-1][2]["message"] == "clear_notification"
    assert v.hass.services.appels[-1][2]["data"]["tag"] == "loggia-veilles-tablette-tab"


def test_la_tablette_est_dite_aux_administrateurs(veille, monkeypatch):
    v = veille("tablette basse qui ne charge pas")
    vus = []

    async def prevenir(module, regle, message, **kw):
        vus.append((regle, kw.get("pour"), kw.get("etiquette")))
        return True

    v.regles.prevenir = prevenir
    lancer(v._async_appareils())
    assert vus == [("tablette", "admins", "loggia-veilles-tablette-tab")]


def test_cuve_voiture_encre_vont_aux_personnes_a_la_maison(veille):
    for cas, regle in (("cuve reconnue a son volume, presque vide", "cuve"), ("voiture a 14 %, pas branchee, le soir", "voiture"),
                       ("toner jaune a 4 % : encre presque vide (le tambour use n'en est pas une)", "encre")):
        v = veille(cas)
        vus = []

        async def prevenir(module, regle_, message, _vus=vus, **kw):
            _vus.append((regle_, kw.get("pour"), message))
            return True

        v.regles.prevenir = prevenir
        lancer(v._async_appareils())
        assert [(r, p) for r, p, _ in vus] == [(regle, "presents")], cas


def test_les_messages_disent_le_nom_et_le_niveau(veille):
    v = veille("cuve reconnue a son volume, presque vide")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Cuve fioul : presque vide (8 %)"]
    v = veille("voiture a 14 %, pas branchee, le soir")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Voiture : 14 %, pas branchée"]
    v = veille("toner jaune a 4 % : encre presque vide (le tambour use n'en est pas une)")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Laser : encre presque vide"]


def test_la_voiture_ne_se_dit_que_le_soir_et_s_efface_au_jour(veille):
    v = veille("voiture a 14 %, pas branchee, le soir")
    lancer(v._async_appareils())
    assert "voiture:voiture" in v.signales
    v.hass.states.table["sun.sun"] = etat("above_horizon")
    lancer(v._async_appareils())
    assert "voiture:voiture" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"
    v2 = veille("voiture a 14 %, pas branchee, le soir", nuit=False)
    lancer(v2._async_appareils())
    assert v2.hass.services.appels == []


def test_un_appareil_sorti_des_voitures_ne_se_dit_plus_et_sa_notification_part(veille):
    """ADR 0443 : la cle de l'ecran, relue a chaque passage ; l'enlever remet le rappel."""
    v = veille("voiture a 14 %, pas branchee, le soir")
    lancer(v._async_appareils())
    assert "voiture:voiture" in v.signales
    lancer(v.store.async_set_shared("loggia_pas_voitures", {"voiture": True}))
    lancer(v._async_appareils())
    assert "voiture:voiture" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"
    lancer(v.store.async_set_shared("loggia_pas_voitures", {}))
    lancer(v._async_appareils())
    assert "voiture:voiture" in v.signales


def test_la_notification_part_meme_si_la_batterie_est_muette_a_ce_moment_la(veille):
    """ADR 0448 : quelqu'un l'a voulu - sorti des voitures, ou l'alerte coupee. Une valeur muette ne retient que l'episode que personne n'a ferme."""
    for cle, valeur in (("loggia_pas_voitures", {"voiture": True}), ("loggia_alertes", {"service": "mobile_app_admin", "appareils": {"voiture": False}})):
        v = veille("voiture a 14 %, pas branchee, le soir")
        lancer(v._async_appareils())
        v.hass.states.table["sensor.v_batterie"] = etat("unavailable", device_class="battery")
        lancer(v._async_appareils())
        assert "voiture:voiture" in v.signales, "muette : on ne retire rien de soi-meme"
        lancer(v.store.async_set_shared(cle, valeur))
        lancer(v._async_appareils())
        assert "voiture:voiture" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification", cle


@pytest.mark.parametrize("cle", ["loggia_alertes", "loggia_cuves", "loggia_pas_voitures"])
def test_ces_trois_cles_font_rejuger_tout_de_suite_et_pas_une_autre(veille, cle):
    v = veille("voiture a 14 %, pas branchee, le soir")
    v._appareils_config({"communes": [cle]})
    assert len(v.hass.taches) == 1
    v._appareils_config({"communes": ["loggia_rooms"]})
    v._appareils_config(None)
    assert len(v.hass.taches) == 1


def test_un_interrupteur_coupe_ne_previent_pas_et_retire_la_notification_en_cours(veille):
    v = veille("tablette basse qui ne charge pas", alertes={"appareils": {"tablette": False}})
    lancer(v._async_appareils())
    assert v.hass.services.appels == []
    v = veille("tablette basse qui ne charge pas")
    lancer(v._async_appareils())
    assert "tablette:tab" in v.signales
    lancer(v.store.async_set_shared("loggia_alertes", {"service": "mobile_app_admin", "appareils": {"tablette": False}}))
    lancer(v._async_appareils())
    assert "tablette:tab" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"


def test_une_lecture_muette_ne_ferme_pas_l_episode(veille):
    v = veille("tablette basse qui ne charge pas")
    lancer(v._async_appareils())
    v.hass.states.table["sensor.tab_batterie"] = etat("unavailable", device_class="battery")
    lancer(v._async_appareils())
    assert "tablette:tab" in v.signales, "muette : on ne sait pas, on ne retire rien"
    assert len(v.hass.services.appels) == 1


def test_la_cuve_ne_se_tait_qu_une_fois_remontee(veille):
    v = veille("cuve reconnue a son volume, presque vide")
    lancer(v._async_appareils())
    assert "cuve:cuve" in v.signales
    for pct, reste in (("12", True), ("15", True), ("16", False)):
        v.hass.states.table["sensor.c_niveau"] = etat(pct, unit_of_measurement="%")
        lancer(v._async_appareils())
        assert ("cuve:cuve" in v.signales) is reste, pct


def test_les_heures_calmes_ne_sont_pas_touchees(veille):
    v = veille("tablette basse qui ne charge pas", alertes={"calme": {"actif": True, "debut": "20:00", "fin": "07:00"}})
    v.regles._maintenant = lambda: datetime(2026, 12, 15, 22, 0)
    lancer(v._async_appareils())
    charge = v.hass.services.appels[0][2]
    assert charge["data"]["importance"] == "low" and "ttl" not in charge["data"], "arrive sans sonner, comme les autres veilles"


def test_en_observation_le_telephone_se_simule(veille):
    v = veille("tablette basse qui ne charge pas", simulation=True)
    lancer(v._async_appareils())
    assert v.hass.services.appels == []


def test_un_registre_illisible_ne_juge_rien(veille):
    v = veille("tablette basse qui ne charge pas")
    v._entrees_registre = lambda: None
    lancer(v._async_appareils())
    assert v.hass.services.appels == [] and v.signales == set()


# ── « Commandez maintenant » ───────────────────────────────────────────────────────
def _historique_cuve(pente_par_jour, depart, jours=20):
    maintenant = 1_800_000_000.0
    return [(maintenant - (jours - j) * 86400, depart + pente_par_jour * (jours - j)) for j in range(jours + 1)]


def test_commandez_maintenant_avec_un_delai_saisi(veille):
    # 40 % qui perdent 4 points par jour : il reste ~10 jours, le delai est de 12.
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12}, historique=_historique_cuve(4, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Cuve fioul : commandez maintenant"]
    assert "commande:cuve" in v.signales and "cuve:cuve" not in v.signales


def test_sans_delai_aucune_date_n_est_inventee(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={}, historique=_historique_cuve(4, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert v.hass.services.appels == []


def test_commandez_maintenant_tient_dans_sa_marge_puis_s_efface(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12}, historique=_historique_cuve(4, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert "commande:cuve" in v.signales
    # 14 jours restent pour un delai de 12 : la date n'est plus atteinte, mais de peu (3 jours de marge) - l'episode reste.
    v._jours_cuves = {}
    pts = _historique_cuve(40 / 14, 40)
    v._points_cuve = lambda *a: _rendre(pts)
    lancer(v._async_appareils())
    assert "commande:cuve" in v.signales and len(v.hass.services.appels) == 1
    # 20 jours restent : la marge est franchie, la notification est retiree.
    v._jours_cuves = {}
    pts = _historique_cuve(2, 40)
    v._points_cuve = lambda *a: _rendre(pts)
    lancer(v._async_appareils())
    assert "commande:cuve" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"


def test_la_commande_est_notee_au_bord_du_delai(veille):
    # 8 jours restent pour un delai de 7 : pas encore.
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 7}, historique=_historique_cuve(5, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert v.hass.services.appels == []
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 8}, historique=_historique_cuve(5, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Cuve fioul : commandez maintenant"], "il reste exactement le delai"


def test_l_interrupteur_de_la_cuve_coupe_aussi_la_commande(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12}, historique=_historique_cuve(4, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert "commande:cuve" in v.signales
    lancer(v.store.async_set_shared("loggia_alertes", {"service": "mobile_app_admin", "appareils": {"cuve": False}}))
    lancer(v._async_appareils())
    assert "commande:cuve" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"


def test_une_cuve_presque_vide_ne_dit_pas_aussi_commandez(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12}, historique=_historique_cuve(1, 8))
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Cuve fioul : presque vide (8 %)"]


def test_la_commande_s_efface_apres_le_plein(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12}, historique=_historique_cuve(4, 40))
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert "commande:cuve" in v.signales
    # Le plein : le niveau remonte d'un coup, l'historique d'avant ne compte plus - plus d'estimation.
    v._jours_cuves = {}
    pts = _historique_cuve(4, 40)
    v._points_cuve = lambda *a: _rendre(pts + [(pts[-1][0] + 60, 95.0)])
    v.hass.states.table["sensor.c_niveau"] = etat(95, unit_of_measurement="%")
    lancer(v._async_appareils())
    assert "commande:cuve" not in v.signales and v.hass.services.appels[-1][2]["message"] == "clear_notification"


async def _rendre(valeur):
    return valeur


def test_l_historique_n_est_relu_qu_au_plus_toutes_les_six_heures(veille):
    v = veille("cuve reconnue a son volume, presque vide", cuves={"cuve": 12})
    lus = []

    async def points(haid, debut, fin):
        lus.append(haid)
        return _historique_cuve(4, 40)

    v._points_cuve = points
    v.hass.states.table["sensor.c_niveau"] = etat(40, unit_of_measurement="%")
    lancer(v._async_appareils())
    lancer(v._async_appareils())
    lancer(v._async_appareils())
    assert lus == ["sensor.c_niveau"]


def test_une_cuve_en_distance_se_lit_en_pourcentage_pour_la_pente(veille):
    # 540 mm sur 1800 mm = 30 % ; la distance perd 60 mm par jour = 3,3 points par jour : environ 9 jours.
    v = veille("distance en mm, hauteur 1800 mm : 8,3 %", cuves={"pluie": {"delai": 12, "mesure": "sensor.p_dist", "hauteur": 1800, "unite": "mm"}},
               historique=_historique_cuve(60, 540))
    v.hass.states.table["sensor.p_dist"] = etat(540, device_class="distance", unit_of_measurement="mm")
    lancer(v._async_appareils())
    assert [m for _, m, _ in _envoyes(v)] == ["Cuve fioul : commandez maintenant".replace("Cuve fioul", "Cuve pluie")]


# ── Branchements ──────────────────────────────────────────────────────────────────
def test_les_prefixes_d_episode_sont_gardes_sur_disque():
    veilles = charger("veilles")
    for prefixe in ("tablette:", "cuve:", "commande:", "voiture:", "encre:"):
        assert prefixe in veilles.PREFIXES_SIGNALES, prefixe
    # Aucun prefixe n'en recouvre un autre : une purge de `co:` ne touche pas `commande:`.
    tous = veilles.PREFIXES_SIGNALES
    assert not any(a != b and b.startswith(a) for a in tous for b in tous)


def test_le_registre_est_lu_comme_l_index_de_l_ecran(store_module, regles_module, monkeypatch):
    module = charger("veilles")
    v = module.LoggiaVeilles.__new__(module.LoggiaVeilles)

    class E:
        def __init__(self, **k):
            self.__dict__.update({"device_id": None, "platform": "x", "device_class": None, "original_device_class": None,
                                  "translation_key": None, "entity_category": None, "hidden_by": None, "disabled_by": None, **k})

    class Cat:
        value = "diagnostic"

    registre = types.SimpleNamespace(entities=types.SimpleNamespace(values=lambda: [
        E(entity_id="sensor.a", device_id="d1", platform="esphome", original_device_class="distance", translation_key="k1", entity_category=Cat()),
        E(entity_id="sensor.b", device_id="d1", device_class="battery", hidden_by="user"),
        E(entity_id="sensor.c", disabled_by="user")]))
    appareils = types.SimpleNamespace(async_get=lambda i: types.SimpleNamespace(name="Nom", name_by_user="Mon nom") if i == "d1" else None)
    import sys
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda hass: registre)
    monkeypatch.setattr(sys.modules["homeassistant.helpers.device_registry"], "async_get", lambda hass: appareils)
    v.hass = object()
    entrees = v._entrees_registre()
    assert entrees["sensor.a"] == {"device": "d1", "platform": "esphome", "classe": "distance", "cle": "k1", "categorie": "diagnostic",
                                   "cachee": False, "desactivee": False, "appareil": "Mon nom"}
    assert entrees["sensor.b"]["classe"] == "battery" and entrees["sensor.b"]["cachee"] is True
    assert entrees["sensor.c"]["device"] is None and entrees["sensor.c"]["desactivee"] is True
