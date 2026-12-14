"""Tests du depart et du retour.

Trois choses valent d'etre verrouillees : une maison sans suivi de presence ne
doit JAMAIS se croire vide, on ne rend que ce qu'on a pris, et on ne rallume
pas en plein jour.
"""
from __future__ import annotations

import asyncio

import pytest

from conftest import FauxStore, charger


def lancer(coro):
    return asyncio.run(coro)


class FauxEtat:
    def __init__(self, state, attributes=None):
        self.state = state
        self.attributes = attributes or {}


class FauxEtats:
    def __init__(self, table):
        self.table = dict(table)

    def get(self, haid):
        return self.table.get(haid)

    def async_entity_ids(self, domaine):
        return [e for e in self.table if e.startswith(domaine + '.')]


class FauxServices:
    def __init__(self):
        self.appels = []

    async def async_call(self, domaine, service, data, blocking=False, context=None):
        self.appels.append((domaine, service, dict(data)))


class FauxUnites:
    def __init__(self, temperature_unit="°C"):
        self.temperature_unit = temperature_unit


class FauxConfig:
    def __init__(self, temperature_unit="°C"):
        self.units = FauxUnites(temperature_unit)


class FauxHass:
    def __init__(self, etats, temperature_unit="°C"):
        self.states = FauxEtats(etats)
        self.services = FauxServices()
        self.taches = []
        self.config = FauxConfig(temperature_unit)

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro

    def abandonner(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            coro.close()


@pytest.fixture
def module():
    return charger("presence")


@pytest.fixture
def regles_module():
    return charger("regles")


@pytest.fixture
def creer(module, store_module, regles_module):
    faits = []

    def fabrique(config=None, etats=None, temperature_unit="°C", partage=None):
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": {"loggia_presence": config or {}, **(partage or {})},
                                    "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()

        p = module.LoggiaPresence.__new__(module.LoggiaPresence)
        p.hass = FauxHass(etats or {}, temperature_unit)
        p.store = magasin
        p.cfg = lancer(p.async_config())
        p.eteintes = {}
        p.consignes = {}
        p.dehors = False
        p._minuteur = None
        # Les indices (§10) : le vrai constructeur les pose, la fabrique aussi.
        p.dernier_indice = None
        p._indice_note = False
        # Le mode invite (ADR 0016) : la coupure programmee, et l'etat d'avant.
        p._minuteur_invite = None
        p._absents_avant = None
        p.regles = regles_module.Regles(p.hass, magasin)
        p.regles._depot = FauxStore(None)
        p._defait = []
        faits.append(p)
        return p

    yield fabrique
    for p in faits:
        p.hass.abandonner()


# ── La maison est-elle vide ? ───────────────────────────────────────────────

def test_tout_le_monde_dehors(module):
    etats = {"person.a": FauxEtat("not_home"), "person.b": FauxEtat("not_home")}
    assert module.tous_absents(etats, ["person.a", "person.b"])


def test_une_seule_personne_a_la_maison_suffit(module):
    etats = {"person.a": FauxEtat("not_home"), "person.b": FauxEtat("home")}
    assert not module.tous_absents(etats, ["person.a", "person.b"])


def test_sans_personne_suivie_la_maison_n_est_pas_vide(module):
    """LE garde-fou. Sans lui, une installation sans suivi de presence se
    croirait vide en permanence et s'eteindrait toute seule."""
    assert not module.tous_absents({}, [])
    assert not module.tous_absents({}, ["person.a"])          # entite absente
    assert not module.tous_absents({"person.a": None}, ["person.a"])


def test_un_telephone_muet_ne_prouve_pas_une_absence(module):
    """Un telephone eteint n'est pas une maison vide."""
    etats = {"person.a": FauxEtat("unavailable"), "person.b": FauxEtat("unknown")}
    assert not module.tous_absents(etats, ["person.a", "person.b"])
    # Mais si une AUTRE personne repond et est dehors, la maison l'est.
    etats["person.c"] = FauxEtat("not_home")
    assert module.tous_absents(etats, ["person.a", "person.b", "person.c"])


def test_le_jour_est_le_repli(module):
    """Se tromper vers le jour omet un rallumage ; se tromper vers la nuit
    rallumerait la maison en plein apres-midi."""
    assert module.fait_nuit(FauxEtat("below_horizon"))
    assert not module.fait_nuit(FauxEtat("above_horizon"))
    assert not module.fait_nuit(None)


# ── Le depart ───────────────────────────────────────────────────────────────

DEHORS = {"person.a": FauxEtat("not_home")}
MAISON = {"light.salon": FauxEtat("on"), "light.cuisine": FauxEtat("off")}


def cfg(**extra):
    c = {"actif": True, "delai_depart": 0, "personnes": ["person.a"]}
    c.update(extra)
    return c


def test_le_depart_eteint_les_lumieres_allumees(creer):
    p = creer(cfg(), {**DEHORS, **MAISON})
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.salon"]})]
    # Seule celle qui etait allumee est notee : l'autre ne se rallumera pas.
    assert p.eteintes == {"light.salon": "on"}
    assert p.dehors is True


def test_quelqu_un_rentre_pendant_le_decompte(creer):
    p = creer(cfg(), {"person.a": FauxEtat("home"), **MAISON})
    lancer(p._async_depart())
    assert p.hass.services.appels == []


def test_le_depart_baisse_le_chauffage(creer):
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16}})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat")})
    lancer(p._async_depart())
    assert p.hass.services.appels == [
        ("climate", "set_temperature", {"entity_id": ["climate.salon"], "temperature": 16.0})
    ]


def test_le_depart_arme_l_alarme(creer):
    c = cfg(depart={"lumieres": False,
                    "alarme": {"actif": True, "entite": "alarm_control_panel.maison", "mode": "away"}})
    p = creer(c, DEHORS)
    lancer(p._async_depart())
    assert p.hass.services.appels == [
        ("alarm_control_panel", "alarm_arm_away", {"entity_id": ["alarm_control_panel.maison"]})
    ]


def test_le_mode_d_armement_est_respecte(creer):
    c = cfg(depart={"lumieres": False,
                    "alarme": {"actif": True, "entite": "alarm_control_panel.maison", "mode": "night"}})
    p = creer(c, DEHORS)
    lancer(p._async_depart())
    assert p.hass.services.appels[0][1] == "alarm_arm_night"


# ── Le retour ───────────────────────────────────────────────────────────────

def test_le_retour_rallume_ce_qu_on_a_eteint(creer):
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": True, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on"), "sun.sun": FauxEtat("below_horizon")})
    lancer(p._async_depart())
    p.hass.states.table["light.salon"] = FauxEtat("off")
    lancer(p._async_retour())
    assert p.hass.services.appels[-1] == ("light", "turn_on", {"entity_id": ["light.salon"]})
    assert p.eteintes == {}


def test_on_ne_rallume_pas_en_plein_jour(creer):
    """Rentrer a quinze heures ne doit pas rallumer le salon."""
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": True, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on"), "sun.sun": FauxEtat("above_horizon")})
    lancer(p._async_depart())
    avant = len(p.hass.services.appels)
    p.hass.states.table["light.salon"] = FauxEtat("off")
    lancer(p._async_retour())
    assert len(p.hass.services.appels) == avant
    assert p.eteintes == {}


def test_le_garde_fou_du_jour_se_desactive(creer):
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": False, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on"), "sun.sun": FauxEtat("above_horizon")})
    lancer(p._async_depart())
    p.hass.states.table["light.salon"] = FauxEtat("off")
    lancer(p._async_retour())
    assert p.hass.services.appels[-1][1] == "turn_on"


def test_une_lampe_rallumee_entre_temps_n_est_pas_notre_affaire(creer):
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": False, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on")})
    lancer(p._async_depart())
    avant = len(p.hass.services.appels)
    # Quelqu'un l'a rallumee avant qu'on rentre : on ne repasse pas dessus.
    lancer(p._async_retour())
    assert len(p.hass.services.appels) == avant


def test_le_desarmement_est_ferme_par_defaut(creer):
    """Armer parce que la maison se vide est sans risque ; desarmer parce
    qu'un telephone approche en est un."""
    p = creer(cfg())
    assert p.cfg["retour"]["desarmer"] is False
    p2 = creer(cfg(depart={"lumieres": False,
                           "alarme": {"actif": True, "entite": "alarm_control_panel.maison"}}))
    lancer(p2._async_retour())
    assert p2.hass.services.appels == []


def test_le_desarmement_ouvert_fonctionne(creer):
    c = cfg(depart={"lumieres": False,
                    "alarme": {"actif": True, "entite": "alarm_control_panel.maison"}},
            retour={"lumieres": False, "chauffage": False, "desarmer": True})
    p = creer(c, DEHORS)
    lancer(p._async_retour())
    assert p.hass.services.appels == [
        ("alarm_control_panel", "alarm_disarm", {"entity_id": ["alarm_control_panel.maison"]})
    ]


# ── La configuration ────────────────────────────────────────────────────────

def test_les_defauts(creer):
    p = creer()
    assert p.cfg["actif"] is False
    assert p.cfg["delai_depart"] == 5
    assert p.cfg["depart"]["lumieres"] is True
    assert p.cfg["retour"]["seulement_la_nuit"] is True


def test_les_defauts_de_chauffage_suivent_l_unite_de_l_installation(creer):
    """17 et 20 sont penses en Celsius. Une installation jamais configuree et
    reglee en Fahrenheit doit se voir proposer 63 et 68, pas un ordre de
    chauffer trois fois plus fort que prevu (Task #20, 02/10)."""
    p = creer(temperature_unit="°C")
    assert p.cfg["depart"]["chauffage"]["consigne"] == 17
    assert p.cfg["depart"]["chauffage"]["confort"] == 20

    pf = creer(temperature_unit="°F")
    assert pf.cfg["depart"]["chauffage"]["consigne"] == 63
    assert pf.cfg["depart"]["chauffage"]["confort"] == 68


def test_une_consigne_deja_enregistree_n_est_jamais_reconvertie(creer):
    """Une valeur que l'utilisateur a enregistree vient du magasin dans
    l'unite reelle (le frontend l'a deja ecrite ainsi) : elle ne doit plus
    bouger, meme sur une installation Fahrenheit."""
    p = creer({"depart": {"chauffage": {"consigne": 70}}}, temperature_unit="°F")
    assert p.cfg["depart"]["chauffage"]["consigne"] == 70


def test_un_patch_imbrique_garde_le_reste(creer):
    p = creer(cfg())
    lancer(p.async_enregistrer({"depart": {"chauffage": {"consigne": 15}}}))
    assert p.cfg["depart"]["chauffage"]["consigne"] == 15
    # Le voisin de la meme sous-section survit.
    assert p.cfg["depart"]["chauffage"]["actif"] is False
    assert p.cfg["depart"]["lumieres"] is True


def test_la_liste_des_personnes_se_remplace(creer):
    p = creer(cfg())
    lancer(p.async_enregistrer({"personnes": ["person.a", "person.b"]}))
    assert p.cfg["personnes"] == ["person.a", "person.b"]

# ── Sur le socle ────────────────────────────────────────────────────────────

def test_le_retour_remet_les_consignes_d_avant_le_depart(creer):
    """Un faux depart baisse a 16 ; le retour remet 21,5 — la consigne
    d'AVANT, telle quelle, pas un « confort » fixe qui ecraserait un reglage."""
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16, "confort": 20}},
            retour={"lumieres": False, "chauffage": True})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat", {"temperature": 21.5})})
    lancer(p._async_depart())
    assert p.consignes == {"climate.salon": 21.5}
    lancer(p._async_retour())
    assert p.hass.services.appels[-1] == (
        "climate", "set_temperature", {"entity_id": ["climate.salon"], "temperature": 21.5})
    assert p.consignes == {}


def test_sans_consigne_retenue_le_retour_n_invente_rien(creer):
    """Apres un redemarrage, Loggia ne sait plus ce qu'il a baisse : il ne
    remet rien plutot que de poser un chiffre sorti d'un reglage."""
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16, "confort": 20}},
            retour={"lumieres": False, "chauffage": True})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat")})
    lancer(p._async_depart())
    avant = len(p.hass.services.appels)
    lancer(p._async_retour())
    assert len(p.hass.services.appels) == avant


def test_le_depart_tient_les_lumieres_contre_la_nuit(creer):
    """Maison vide, la veilleuse — palier nuit, plus faible — ne rallume pas."""
    p = creer(cfg(), {**DEHORS, **MAISON})
    lancer(p._async_depart())
    regles = charger("regles")
    partis = lancer(p.regles.agir("nuit", "veilleuse", "light", "turn_on", ["light.salon"],
                                  priorite=regles.niveau("nuit", 5)))
    assert partis == []


def test_le_retour_rend_tout_ce_que_le_depart_tenait(creer):
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": False, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on")})
    lancer(p._async_depart())
    assert p.regles.tenues("presence") == {"light.salon": "depart"}
    p.hass.states.table["light.salon"] = FauxEtat("off")
    lancer(p._async_retour())
    assert p.regles.tenues("presence") == {}


def test_une_lampe_sous_la_main_n_est_ni_eteinte_ni_notee(creer):
    from homeassistant.core import Context

    p = creer(cfg(), {**DEHORS, **MAISON})
    lancer(p._async_reabonner())

    class Ev:
        data = {"entity_id": "light.salon"}
        context = Context(user_id="u1")

    p.regles._sur_changement(Ev())
    lancer(p._async_depart())
    assert p.hass.services.appels == []
    assert p.eteintes == {}, "une lampe qu'on n'a pas eteinte serait rallumee au retour"


def test_les_lumieres_et_les_chauffages_sont_declares_au_socle(creer):
    p = creer(cfg(), {**DEHORS, **MAISON, "climate.salon": FauxEtat("heat")})
    lancer(p._async_reabonner())
    declares = p.regles._pilotees.get("presence", set())
    assert {"light.salon", "light.cuisine", "climate.salon"} <= declares


def test_en_simulation_le_depart_n_eteint_rien(creer):
    p = creer(cfg(simulation={"actif": True}), {**DEHORS, **MAISON})
    lancer(p._async_depart())
    assert p.hass.services.appels == []
    assert lancer(p.regles.journal())[0]["simule"] is True


def test_l_etat_montre_le_journal_commun(creer):
    p = creer(cfg(), {**DEHORS, **MAISON})
    lancer(p._async_depart())
    etat = lancer(p.async_etat())
    assert etat["journal"][0]["module"] == "presence"
    assert etat["journal"][0]["motif"] == "maison vide"

def test_le_retour_rend_aussi_ce_qu_il_ne_rallume_pas(creer):
    """« Rallumer les lumieres » est coupe : le retour ne les touche pas. Il
    doit quand meme les RENDRE — sinon la maison rentree, la veilleuse et
    l'eclairage doux resteraient tenus a l'ecart pendant douze heures."""
    c = cfg(retour={"lumieres": False, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on")})
    lancer(p._async_depart())
    assert p.regles.tenues("presence") == {"light.salon": "depart"}
    lancer(p._async_retour())
    assert p.regles.tenues("presence") == {}, "le retour n'a pas rendu ce qu'il ne rallumait pas"


# ─────────────────────────────────────────────────────────────────────────────
# Un seul indice suffit (§10, ADR 0021).
#
# Le telephone dit qui est parti, pas qui est reste. Pendant le decompte, un
# mouvement, une porte ou une main disent que quelqu'un est la : le decompte
# repart de zero, et le journal le dit UNE fois. Hors decompte, rien.
# ─────────────────────────────────────────────────────────────────────────────

INDICES = {"binary_sensor.couloir": FauxEtat("off", {"device_class": "motion", "friendly_name": "Couloir"}),
           "binary_sensor.fumee": FauxEtat("off", {"device_class": "smoke"})}


class Ev:
    def __init__(self, haid, etat, avant="off"):
        self.data = {"entity_id": haid, "new_state": FauxEtat(etat), "old_state": FauxEtat(avant)}
        self.context = None


def armer(monkeypatch):
    """Compte les decomptes armes ; chaque minuteur rendu sait s'annuler."""
    import sys as _sys
    armes = []

    def faux(hass, delai, rappel):
        # Le socle programme l'ecriture du journal par le meme helper (20 s) :
        # on ne compte que les decomptes de depart, jamais moins d'une minute.
        if delai >= 60:
            armes.append(delai)
        return lambda: None
    monkeypatch.setattr(_sys.modules["homeassistant.helpers.event"], "async_call_later", faux)
    return armes


def test_les_capteurs_d_indice_se_trouvent_par_device_class(creer):
    p = creer(cfg(), {**DEHORS, **MAISON, **INDICES})
    assert p._capteurs_indices() == ["binary_sensor.couloir"]


def test_le_genre_d_un_indice(module):
    assert module.genre_indice(FauxEtat("on", {"device_class": "motion"})) == "mouvement"
    assert module.genre_indice(FauxEtat("on", {"device_class": "door"})) == "ouverture"
    assert module.genre_indice(FauxEtat("on", {"device_class": "smoke"})) is None
    assert module.genre_indice(FauxEtat("on", {})) is None
    assert module.genre_indice(None) is None
    assert module.indice_dit_oui(FauxEtat("on")) is True
    assert module.indice_dit_oui(FauxEtat("off")) is False
    assert module.indice_dit_oui(FauxEtat("unavailable")) is False
    assert module.indice_dit_oui(None) is False


def test_un_mouvement_pendant_le_decompte_le_fait_repartir(creer, monkeypatch):
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_evaluer())
    assert armes == [300]
    p._sur_indice(Ev("binary_sensor.couloir", "on"))
    lancer(p.hass.taches.pop())
    assert armes == [300, 300], "le decompte doit repartir de zero"
    assert p.hass.services.appels == []
    ligne = lancer(p.regles.journal())[0]
    assert ligne["quoi"] == "reporter"
    assert ligne["regle"] == "depart"
    assert ligne["motif"] == "mouvement : Couloir"
    assert p.dernier_indice["nom"] == "Couloir"
    assert p.dernier_indice["genre"] == "mouvement"


def test_un_second_indice_ne_fait_pas_une_seconde_ligne(creer, monkeypatch):
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_evaluer())
    for _ in range(3):
        p._sur_indice(Ev("binary_sensor.couloir", "on"))
        lancer(p.hass.taches.pop())
    assert len(armes) == 4, "chaque indice relance le decompte"
    assert [l["quoi"] for l in lancer(p.regles.journal())] == ["reporter"]


def test_un_indice_sans_decompte_ne_fait_rien(creer, monkeypatch):
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5), {"person.a": FauxEtat("home"), **MAISON, **INDICES})
    p._sur_indice(Ev("binary_sensor.couloir", "on"))
    assert p.hass.taches == []
    assert armes == []
    # Mais on retient quand meme le dernier, pour l'ecran.
    assert p.dernier_indice["entite"] == "binary_sensor.couloir"


def test_un_indice_maison_en_veille_ne_la_reveille_pas(creer, monkeypatch):
    """Un chat devant le capteur ne rallume pas le salon : seul un retour le fait."""
    armer(monkeypatch)
    p = creer(cfg(), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_depart())
    assert p.dehors is True
    p._sur_indice(Ev("binary_sensor.couloir", "on"))
    assert p.hass.taches == []
    assert p.dehors is True


def test_un_capteur_qui_retombe_ou_se_tait_n_est_pas_un_indice(creer, monkeypatch):
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_evaluer())
    p._sur_indice(Ev("binary_sensor.couloir", "off", avant="on"))
    p._sur_indice(Ev("binary_sensor.couloir", "unavailable"))
    # `on` qui reste `on` : un attribut qui bouge, pas un passage.
    p._sur_indice(Ev("binary_sensor.couloir", "on", avant="on"))
    assert p.hass.taches == []
    assert armes == [300]


def test_une_main_pendant_le_decompte_compte_aussi(creer, monkeypatch):
    from homeassistant.core import Context
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_reabonner())
    lancer(p._async_evaluer())

    class E:
        data = {"entity_id": "light.salon"}
        context = Context(user_id="u1")

    p.regles._sur_changement(E())
    lancer(p.hass.taches.pop())
    assert armes == [300, 300]
    assert lancer(p.regles.journal())[0]["motif"] == "main : light.salon"


def test_les_mains_peuvent_ne_pas_compter(creer, monkeypatch):
    from homeassistant.core import Context
    armes = armer(monkeypatch)
    p = creer(cfg(delai_depart=5, indices={"actif": True, "mains": False}), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_reabonner())
    lancer(p._async_evaluer())

    class E:
        data = {"entity_id": "light.salon"}
        context = Context(user_id="u1")

    p.regles._sur_changement(E())
    assert p.hass.taches == []
    assert armes == [300]


def test_les_indices_debrayes_ne_sont_pas_ecoutes(creer, monkeypatch):
    import sys as _sys
    ecoutes = []
    monkeypatch.setattr(_sys.modules["homeassistant.helpers.event"], "async_track_state_change_event",
                        lambda hass, ids, cb: ecoutes.append(sorted(ids)) or (lambda: None))
    p = creer(cfg(), {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_reabonner())
    # Le socle pose aussi son ecoute (les lampes) par le meme helper.
    assert ["person.a"] in ecoutes
    assert ["binary_sensor.couloir"] in ecoutes
    ecoutes.clear()
    p.cfg["indices"] = {"actif": False, "mains": True}
    lancer(p._async_reabonner())
    assert ["person.a"] in ecoutes
    assert ["binary_sensor.couloir"] not in ecoutes


def test_un_nouveau_decompte_a_droit_a_sa_ligne(creer, monkeypatch):
    """Depart reporte, depart fait, retour, nouveau depart : le journal parle a nouveau."""
    armer(monkeypatch)
    c = cfg(delai_depart=5, retour={"lumieres": False, "chauffage": False, "desarmer": False})
    p = creer(c, {**DEHORS, **MAISON, **INDICES})
    lancer(p._async_evaluer())
    p._sur_indice(Ev("binary_sensor.couloir", "on"))
    lancer(p.hass.taches.pop())
    lancer(p._async_depart())
    assert p.dehors is True
    p.hass.states.table["person.a"] = FauxEtat("home")
    lancer(p._async_evaluer())
    assert p.dehors is False
    p.hass.states.table["person.a"] = FauxEtat("not_home")
    lancer(p._async_evaluer())
    p._sur_indice(Ev("binary_sensor.couloir", "on"))
    lancer(p.hass.taches.pop())
    assert [l["quoi"] for l in lancer(p.regles.journal()) if l["quoi"] == "reporter"] == ["reporter", "reporter"]


def test_l_etat_montre_les_indices(creer):
    p = creer(cfg(), {**DEHORS, **MAISON, **INDICES})
    etat = lancer(p.async_etat())
    assert etat["indices"] == {"capteurs": ["binary_sensor.couloir"], "dernier": None}
    assert p.cfg["indices"] == {"actif": True, "mains": True}


# ── Le mode invite (ADR 0016) ───────────────────────────────────────────────
# Quelqu'un garde la maison sans telephone suivi. L'interrupteur appartient a
# Home Assistant ; allume, la maison n'est jamais vide, et il se coupe seul
# trente minutes apres le RETOUR d'un habitant — par le socle.

INVITE = {"input_boolean.invite": FauxEtat("on")}
SANS_INVITE = {"input_boolean.invite": FauxEtat("off")}


def cfg_invite(**extra):
    return cfg(invite={"entite": "input_boolean.invite"}, **extra)


class Rdv:
    """Garde chaque rendez-vous (delai, rappel) ; chacun sait s'annuler."""

    def __init__(self):
        self.poses = []

    def __call__(self, hass, delai, rappel):
        e = {"delai": delai, "rappel": rappel, "annule": False}
        self.poses.append(e)

        def annuler():
            e["annule"] = True
        return annuler

    def vivants(self, delai):
        return [p for p in self.poses if p["delai"] == delai and not p["annule"]]


@pytest.fixture
def rdv(monkeypatch):
    import sys as _sys
    r = Rdv()
    monkeypatch.setattr(_sys.modules["homeassistant.helpers.event"], "async_call_later", r)
    return r


def test_l_interrupteur_invite_se_lit_en_pur(module):
    etats = FauxEtats({"input_boolean.i": FauxEtat("on"), "input_boolean.j": FauxEtat("off"),
                       "input_boolean.m": FauxEtat("unavailable")})
    assert module.invite_present(etats, "input_boolean.i")
    for e in ("input_boolean.j", "input_boolean.m", "input_boolean.absent", "", None):
        assert not module.invite_present(etats, e), e


def test_les_defauts_du_mode_invite(creer):
    p = creer({}, {})
    # ASSERTION MODIFIÉE (13/12, ADR 0402) : l'invité a maintenant une heure de fin choisie (C25), vide par défaut.
    assert p.cfg["invite"] == {"entite": "", "fin": ""}


def test_mode_invite_allume_la_maison_n_est_jamais_vide(creer, rdv):
    p = creer(cfg_invite(delai_depart=5), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_evaluer())
    assert rdv.vivants(300) == [] and p.dehors is False, "aucun decompte de depart"
    # Meme le decompte, s'il sonnait, se retient.
    lancer(p._async_depart())
    assert p.hass.services.appels == [] and p.dehors is False


def test_allumer_le_mode_invite_reveille_une_maison_en_veille(creer, rdv):
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **SANS_INVITE})
    lancer(p._async_depart())
    assert p.dehors is True
    p.hass.states.table["input_boolean.invite"] = FauxEtat("on")
    lancer(p._async_evaluer())
    assert p.dehors is False, "l'invite est la : la maison se reveille"


def test_le_retour_d_un_habitant_coupe_le_mode_invite_apres_trente_minutes(creer, rdv):
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_evaluer())          # maison vide, invite present : rien
    assert rdv.vivants(1800) == []
    p.hass.states.table["person.a"] = FauxEtat("home")
    lancer(p._async_evaluer())          # un habitant rentre : la demi-heure part
    (r,) = rdv.vivants(1800)
    assert p.hass.services.appels == []
    assert lancer(p.async_etat())["invite"]["coupure_prevue"] is True
    r["annule"] = True
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == [("input_boolean", "turn_off", {"entity_id": ["input_boolean.invite"]})]
    j = lancer(p.regles.journal(module="presence"))[0]
    assert (j["regle"], j["quoi"], j["motif"]) == ("invite", "couper", "un habitant est rentre depuis 30 min")


def test_reparti_avant_la_demi_heure_le_mode_invite_reste(creer, rdv):
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_evaluer())
    p.hass.states.table["person.a"] = FauxEtat("home")
    lancer(p._async_evaluer())
    (r,) = rdv.vivants(1800)
    p.hass.states.table["person.a"] = FauxEtat("not_home")
    lancer(p._async_evaluer())
    assert r["annule"] and rdv.vivants(1800) == []
    # Et si la demi-heure sonnait quand meme : personne n'est la, on ne coupe pas.
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == []


def test_quelqu_un_deja_la_quand_le_mode_s_allume_ne_le_coupe_pas(creer, rdv):
    p = creer(cfg_invite(), {"person.a": FauxEtat("home"), **MAISON, **INVITE})
    lancer(p._async_evaluer())
    lancer(p._async_evaluer())
    assert rdv.vivants(1800) == [], "c'est le RETOUR qui lance la demi-heure, pas la presence"


def test_une_main_qui_rallume_l_interrupteur_le_garde(creer, rdv):
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_evaluer())
    p.hass.states.table["person.a"] = FauxEtat("home")
    lancer(p._async_evaluer())
    (r,) = rdv.vivants(1800)
    lancer(p.regles.geler("interrupteurs", "bouton", ["input_boolean.invite"]))
    r["rappel"](None)
    lancer(p.hass.taches.pop())
    assert p.hass.services.appels == [], "le socle ecarte ce qu'une main tient"


def test_l_interrupteur_est_ecoute_et_declare_au_socle(creer, monkeypatch):
    import sys as _sys
    suivis = []
    monkeypatch.setattr(_sys.modules["homeassistant.helpers.event"], "async_track_state_change_event",
                        lambda hass, ids, cb: suivis.append(sorted(ids)) or (lambda: None))
    p = creer(cfg_invite(), {**DEHORS, **MAISON, **INVITE})
    lancer(p._async_reabonner())
    assert ["input_boolean.invite", "person.a"] in suivis
    assert "input_boolean.invite" in p.regles._pilotees.get("presence", set())
    # ASSERTION MODIFIÉE (13/12, ADR 0402) : l'état dit aussi l'heure de fin choisie et son échéance (C25).
    assert lancer(p.async_etat())["invite"] == {"entite": "input_boolean.invite", "present": True, "coupure_prevue": False,
                                                "fin": "", "fin_a": None}


def test_des_telephones_muets_ne_valent_pas_un_retour(module):
    """L'alarme ne se desarme pas parce qu'on ne sait plus ou sont les gens.

    Le trou vient de ce que `tous_absents` rend `False` pour deux raisons tres
    differentes : quelqu'un est la, ou aucun telephone ne repond. Le retour,
    qui DESARME l'alarme, lisait ce `False` comme un retour — une maison armee
    et vide se desarmait donc seule des que la box tombait (audit du 29/09).

    `quelquun_est_la` repond a la question INVERSE et demande un `home` franc :
    les deux fonctions disent « non » quand on ne sait pas, et on ne fait rien.
    """
    personnes = ["person.a", "person.b"]

    # Personne : la maison est vide, et personne n'est rentre.
    dehors = {"person.a": FauxEtat("not_home"),
              "person.b": FauxEtat("not_home")}
    assert module.tous_absents(dehors, personnes) is True
    assert module.quelquun_est_la(dehors, personnes) is False

    # Quelqu'un rentre : la maison n'est plus vide, et le retour est FRANC.
    rentre = dict(dehors)
    rentre["person.a"] = FauxEtat("home")
    assert module.tous_absents(rentre, personnes) is False
    assert module.quelquun_est_la(rentre, personnes) is True

    # Les telephones se taisent : ni vide, NI rentre. C'est tout le correctif.
    muets = {"person.a": FauxEtat("unavailable"),
             "person.b": FauxEtat("unknown")}
    assert module.tous_absents(muets, personnes) is False
    assert module.quelquun_est_la(muets, personnes) is False

    # Disparus de Home Assistant : pareil.
    assert module.quelquun_est_la({}, personnes) is False
    assert module.quelquun_est_la(dehors, []) is False


def test_le_retour_exige_un_signe_franc_dans_l_evaluation():
    """Et la regle est bien CABLEE dans l'evaluation, pas seulement disponible.

    On lit le code : un test de bout en bout demanderait une boucle
    d'evenements, alors que ce qui doit etre garanti tient en une ligne — le
    retour est sous `rentre`, et `rentre` demande un `home` ou le mode invite.
    """
    import pathlib
    racine = pathlib.Path(__file__).resolve().parents[2]
    src = (racine / "custom_components" / "loggia" / "presence.py").read_text(encoding="utf-8")
    assert 'rentre = quelquun_est_la(etats, self.cfg.get("personnes")) or invite' in src
    assert "if self.dehors and rentre:" in src, "le retour ne demande plus de signe franc"


# ── Audit du 03/10 : un depart de plus de 12 h ──────────────────────────────

def test_un_depart_de_plus_de_12_h_rend_le_chauffage_au_retour(creer, monkeypatch, regles_module):
    """Depart a 7 h 30, retour a 20 h : la tenue du depart tombait a 19 h 30,
    et le retour ne remettait aucune consigne — la maison restait a 16 °C."""
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16}},
            retour={"lumieres": False, "chauffage": True})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat", {"temperature": 21})})
    lancer(p._async_depart())
    vrai = regles_module.time.time
    monkeypatch.setattr(regles_module.time, "time", lambda: vrai() + 13 * 3600)
    assert p.regles.tient("presence", "depart", "climate.salon"), "la tenue du depart est tombee au bout de 12 h"
    lancer(p._async_retour())
    assert p.hass.services.appels[-1] == ("climate", "set_temperature",
                                          {"entity_id": ["climate.salon"], "temperature": 21.0})


def test_couper_la_regle_rend_ce_que_le_depart_tenait(creer):
    """Sans echeance, une tenue que plus aucun retour ne rendra doit tomber
    quand on coupe la regle — sinon elle tiendrait jusqu'au redemarrage."""
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16}})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat", {"temperature": 21})})
    lancer(p._async_depart())
    assert p.regles.tient("presence", "depart", "climate.salon")
    lancer(p.async_enregistrer({"actif": False}))
    assert not p.regles.tient("presence", "depart", "climate.salon")
    p.hass.abandonner()


# ── Un seul chef par chauffage (chantier Chauffage, § 6) ────────────────────

class FauxChef:
    """Le moteur du chauffage, vu de la presence."""

    def __init__(self, pilotes=(), par_presence=False):
        self.pilotes = set(pilotes)
        self.faits = []
        self.par_presence = par_presence

    def absence_par_presence(self):
        return self.par_presence

    def pilote(self, haid):
        return haid in self.pilotes

    async def async_presence(self, vide, simuler=False):
        self.faits.append((vide, simuler))
        return True


def test_planning_allume_le_depart_donne_le_fait_et_ne_baisse_que_les_autres(creer):
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16}},
            retour={"lumieres": False, "chauffage": True})
    p = creer(c, {**DEHORS, "climate.poele": FauxEtat("heat", {"temperature": 20}),
                  "climate.salon": FauxEtat("heat", {"temperature": 21})})
    chef = FauxChef(pilotes=["climate.poele"])
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_depart())
    assert chef.faits == [(True, False)]
    assert p.hass.services.appels == [
        ("climate", "set_temperature", {"entity_id": ["climate.salon"], "temperature": 16.0})]
    lancer(p._async_retour())
    assert chef.faits[-1] == (False, False)
    assert [a[2]["entity_id"] for a in p.hass.services.appels] == [["climate.salon"], ["climate.salon"]], \
        "le poele n'est jamais commande par la presence"


def test_le_depart_sans_chauffage_ne_touche_pas_au_mode_de_la_maison(creer):
    p = creer(cfg(depart={"lumieres": False, "chauffage": {"actif": False}}), DEHORS)
    chef = FauxChef(pilotes=["climate.poele"])
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_depart())
    assert chef.faits == []


def test_en_simulation_la_presence_le_dit_au_moteur(creer):
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True}}, simulation={"actif": True})
    p = creer(c, DEHORS)
    chef = FauxChef()
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_depart())
    assert chef.faits == [(True, True)]


# ── Le rattrapage au demarrage (audit du 19/10) ─────────────────────────────
# `dehors` n'est qu'en memoire ; l'Absence du chauffage, elle, est ecrite. Apres
# un redemarrage pendant l'absence, le premier evenement etait le RETOUR, lu avec
# `dehors` faux : la maison restait en Absence jusqu'a un geste a la main.

RATTRAPAGE = cfg(depart={"lumieres": False, "chauffage": {"actif": True}},
                 retour={"lumieres": False, "chauffage": True})


def test_maison_vide_au_demarrage_le_depart_se_rearme_et_le_retour_se_voit(creer):
    p = creer(RATTRAPAGE, DEHORS)
    chef = FauxChef(par_presence=True)
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_rattraper())
    assert p.dehors is True, "la maison est vide : le depart est refait"
    p.hass.states.table["person.a"] = FauxEtat("home")
    lancer(p._async_evaluer())
    assert chef.faits[-1] == (False, False), "le retour remet le chauffage au planning"


def test_rentre_pendant_le_redemarrage_l_absence_de_la_presence_est_levee(creer):
    p = creer(RATTRAPAGE, {"person.a": FauxEtat("home")})
    chef = FauxChef(par_presence=True)
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_rattraper())
    assert chef.faits == [(False, False)]
    assert p.hass.services.appels == [], "ni lumieres ni alarme : on ne sait pas ce que le depart avait fait"


@pytest.mark.parametrize("cas", ["absence_a_la_main", "retour_sans_chauffage", "presence_eteinte", "personne_muette"])
def test_le_rattrapage_ne_touche_pas_a_ce_qui_n_est_pas_a_lui(creer, cas):
    c = cfg(**{**RATTRAPAGE, "actif": cas != "presence_eteinte",
               "retour": {"lumieres": False, "chauffage": cas != "retour_sans_chauffage"}})
    etats = {"person.a": FauxEtat("unavailable" if cas == "personne_muette" else "home")}
    p = creer(c, etats)
    chef = FauxChef(par_presence=cas != "absence_a_la_main")
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_rattraper())
    assert chef.faits == [] and p.dehors is False


class ChefEnPanne(FauxChef):
    """Un moteur du chauffage qui leve quand la presence lui donne le fait."""

    async def async_presence(self, vide, simuler=False):
        self.faits.append((vide, simuler))
        raise RuntimeError("moteur du chauffage en panne")


def test_un_moteur_du_chauffage_en_panne_n_empeche_ni_l_alarme_ni_le_reste(creer, caplog):
    """Relecture finale du 12/10, point 2 : la presence attendait le moteur sans filet. S'il
    levait, le depart n'armait pas l'alarme et le retour ne la desarmait pas. L'erreur va au
    journal de Home Assistant ; l'alarme, et le reste, se font."""
    alarme = "alarm_control_panel.maison"
    c = cfg(depart={"lumieres": False, "chauffage": {"actif": True, "consigne": 16},
                    "alarme": {"actif": True, "entite": alarme, "mode": "away"}},
            retour={"lumieres": False, "chauffage": True, "desarmer": True})
    p = creer(c, {**DEHORS, "climate.salon": FauxEtat("heat", {"temperature": 21})})
    chef = ChefEnPanne()
    p.hass.data = {"loggia": {"chauffage": chef}}
    lancer(p._async_depart())
    assert chef.faits == [(True, False)]
    assert p.hass.services.appels == [
        ("climate", "set_temperature", {"entity_id": ["climate.salon"], "temperature": 16.0}),
        ("alarm_control_panel", "alarm_arm_away", {"entity_id": [alarme]})], "le reste du depart, et l'alarme"
    lancer(p._async_retour())
    assert chef.faits[-1] == (False, False)
    assert p.hass.services.appels[2:] == [
        ("climate", "set_temperature", {"entity_id": ["climate.salon"], "temperature": 21.0}),
        ("alarm_control_panel", "alarm_disarm", {"entity_id": [alarme]})], "le reste du retour, et l'alarme"
    pannes = [r for r in caplog.records if r.exc_info and "en panne" in str(r.exc_info[1])]
    assert len(pannes) == 2, "l'erreur est ecrite au journal de Home Assistant, au depart comme au retour"


# ─────────────────────────────────────────────────────────────────────────────
# Une seule idee de la lumiere de la maison (audit du 19/10, ADR 0260) : le
# depart eteint les lumieres de la maison - l'interrupteur declare par SON
# service -, ni la LED d'une borne ni une lampe cachee ; les veilleuses sont
# epargnees PARTOUT ; le retour rend chacun par son service.
# ─────────────────────────────────────────────────────────────────────────────

import sys as _sys  # noqa: E402
import types as _types  # noqa: E402

EXTERIEUR = "switch.lumiere_exterieur"
LED = "light.u6_lr_led"


def _entree(haid, categorie=None, cache=None):
    return _types.SimpleNamespace(entity_id=haid, entity_category=categorie, hidden_by=cache, disabled_by=None)


def registre(monkeypatch, *entrees):
    reg = _types.SimpleNamespace(entities={e.entity_id: e for e in entrees})
    monkeypatch.setattr(_sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda _h: reg)


QUARTIER = {"light.salon": FauxEtat("on"), "light.cuisine": FauxEtat("off"), "light.veilleuse": FauxEtat("on"),
            "light.chambre_tout": FauxEtat("on", {"entity_id": ["light.chambre", "light.veilleuse"]}),
            "light.chambre": FauxEtat("on"), LED: FauxEtat("on"), "light.cachee": FauxEtat("on"),
            EXTERIEUR: FauxEtat("on"), "switch.prise_nas": FauxEtat("on")}


def test_le_depart_eteint_les_lumieres_de_la_maison_et_epargne_les_veilleuses(creer, monkeypatch):
    registre(monkeypatch, _entree(LED, categorie="config"), _entree("light.cachee", cache="user"),
             _entree("light.salon"), _entree(EXTERIEUR), _entree("switch.prise_nas"))
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": False, "chauffage": False})
    p = creer(c, {**DEHORS, **QUARTIER},
              partage={"loggia_switchlights": [EXTERIEUR],
                       "loggia_nuit": {"veilleuse": {"actif": False, "lampes": ["light.veilleuse"]}}})
    lancer(p._async_depart())
    assert p.hass.services.appels == [
        ("light", "turn_off", {"entity_id": ["light.chambre", "light.salon"]}),
        ("homeassistant", "turn_off", {"entity_id": [EXTERIEUR]}),
    ]
    assert p.eteintes == {"light.chambre": "on", "light.salon": "on", EXTERIEUR: "on"}
    lignes = lancer(p.regles.journal(module="presence"))
    assert [(l["quoi"], l["n"]) for l in lignes] == [("eteindre", 1), ("eteindre", 2)], "les vraies lampes"
    # Le socle suit les lumieres de la maison, l'interrupteur compris - ni la LED, ni la cachee, ni le groupe.
    p._declarer()
    assert p.regles._pilotees["presence"] == {"light.salon", "light.cuisine", "light.veilleuse", "light.chambre",
                                              EXTERIEUR}
    # Le retour rend chacun par son service - ce qui est encore eteint et tenu.
    for h in ("light.chambre", "light.salon", EXTERIEUR):
        p.hass.states.table[h] = FauxEtat("off")
    lancer(p._async_retour())
    assert p.hass.services.appels[2:] == [
        ("light", "turn_on", {"entity_id": ["light.chambre", "light.salon"]}),
        ("homeassistant", "turn_on", {"entity_id": [EXTERIEUR]}),
    ]
    assert p.eteintes == {} and p.regles.tenues("presence") == {}


def test_sans_registre_le_depart_garde_tout_sauf_les_veilleuses(creer):
    """Le registre illisible : on ne filtre rien - la LED y passe, plutot que
    de ne rien eteindre. Les veilleuses restent epargnees ; une veilleuse
    absente ou une liste vide ne genent pas."""
    p = creer(cfg(), {**DEHORS, **QUARTIER}, partage={"loggia_nuit": {"veilleuse": {"lampes": ["light.veilleuse"]}}})
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.cachee", "light.chambre",
                                                                           "light.salon", LED]})]
    p = creer(cfg(), {**DEHORS, "light.salon": FauxEtat("on")},
              partage={"loggia_nuit": {"veilleuse": {"lampes": ["light.partie"]}}})
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.salon"]})]
    p = creer(cfg(), {**DEHORS, "light.salon": FauxEtat("on")}, partage={"loggia_nuit": {"veilleuse": {"lampes": []}}})
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.salon"]})]


def test_le_depart_et_le_retour_n_envoient_rien_a_une_ampoule_sans_courant(creer):
    """Audit du 12/11, X4 (ADR 0369) : l'ampoule du salon est derriere un
    interrupteur mural eteint. Home Assistant la dit encore allumee ; elle n'est
    pas « restee allumee », et le depart ne lui envoie rien. Une lampe prise au
    depart dont l'interrupteur est coupe ENSUITE n'est pas rallumee au retour."""
    relation = {"loggia_alimentation": {"light.salon": "light.interrupteur"}}
    c = cfg(retour={"lumieres": True, "seulement_la_nuit": False, "chauffage": False})
    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on"), "light.chambre": FauxEtat("on"),
                  "light.interrupteur": FauxEtat("off")}, partage=relation)
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.chambre"]})]
    assert p.eteintes == {"light.chambre": "on"}

    p = creer(c, {**DEHORS, "light.salon": FauxEtat("on"), "light.interrupteur": FauxEtat("on")}, partage=relation)
    lancer(p._async_depart())
    assert p.hass.services.appels == [("light", "turn_off", {"entity_id": ["light.interrupteur", "light.salon"]})]
    # Tout est eteint ; puis quelqu'un coupe l'interrupteur mural : au retour, l'ampoule n'a plus de courant.
    for h in ("light.salon", "light.interrupteur"):
        p.hass.states.table[h] = FauxEtat("off")
    lancer(p._async_retour())
    assert p.hass.services.appels[1:] == [("light", "turn_on", {"entity_id": ["light.interrupteur"]})]
