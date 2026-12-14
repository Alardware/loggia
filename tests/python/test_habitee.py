"""Lot B3 (ADR 0404) : la simulation de presence — les ordres et leurs gardes.

Rien ici ne parle a un vrai Home Assistant : une maison de doublures (des etats, un faux service qui retient ce
qu'on lui demande, un historique que le test ecrit), le vrai socle des regles (`regles.py`) et une horloge que le
test avance. Chaque garde a son test ; chaque test se lit comme ce que la maison doit faire, et ce qu'elle ne
doit JAMAIS faire.

  1. rien sans la case cochee, ni sans les vacances, ni si quelqu'un est rentre ;
  2. seulement les lampes « de vie » ;
  3. elle n'eteint que ce qu'elle a allume, et lache ce qu'une main a repris ;
  4. elle s'arrete a l'instant d'un retour ;
  5. le plan du jour sort de l'historique, avec un decalage stable, et s'ecrit au journal ;
  6. elle passe par `agir`, entre la surete et le confort ;
  7. « observer sans agir » : aucun service, le journal dit ;
  8. (les doublures) ;
  9. l'ecran lit son etat sous les droits du compte ;
 10. les rendez-vous sont reposes au demarrage, et un creneau passe est saute.
"""
from __future__ import annotations

import asyncio
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from conftest import COMPOSANT, FauxStore, charger


def lancer(coro):
    return asyncio.run(coro)


TZ = timezone(timedelta(hours=1))


def a(h, m=0, jour=13, s=0):
    return datetime(2026, 12, jour, h, m, s, tzinfo=TZ)


class Horloge:
    """Le temps de la maison : le test l'avance, le module le lit."""

    def __init__(self, maintenant):
        self.maintenant = maintenant


class FauxEtat:
    def __init__(self, entity_id, state, attributes=None):
        self.entity_id = entity_id
        self.state = state
        self.attributes = attributes or {}


class FauxEtats:
    def __init__(self, table):
        self.table = dict(table)

    def get(self, haid):
        return self.table.get(haid)

    def async_entity_ids(self, domaine):
        return [e for e in self.table if e.startswith(domaine + ".")]


class FauxServices:
    """Retient chaque appel, et applique ce qu'un vrai service ferait aux etats."""

    def __init__(self, hass):
        self.hass = hass
        self.appels = []
        self.panne = False
        self.au_appel = None

    def has_service(self, domaine, service):
        return True

    async def async_call(self, domaine, service, data, blocking=False, context=None):
        if self.au_appel is not None:
            self.au_appel()
        if self.panne:
            raise RuntimeError("service refuse")
        self.appels.append((domaine, service, dict(data)))
        for haid in data.get("entity_id", []):
            etat = self.hass.states.table.get(haid)
            if etat is not None and service in ("turn_on", "turn_off"):
                etat.state = "on" if service == "turn_on" else "off"


class FauxConfig:
    language = "fr"


class FauxBus:
    def async_listen(self, *_a, **_k):
        return lambda: None


class FauxHass:
    def __init__(self, etats):
        self.states = FauxEtats(etats)
        self.services = FauxServices(self)
        self.config = FauxConfig()
        self.bus = FauxBus()
        self.data = {}
        self.taches = []

    def async_create_task(self, coro):
        self.taches.append(coro)
        return coro

    async def vider(self):
        """Joue les taches que le module a posees (un abonnement, une sauvegarde) : ce que HA fait tout seul."""
        while self.taches:
            coro = self.taches.pop(0)
            await coro

    def abandonner(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            coro.close()


class Contexte:
    def __init__(self, user_id):
        self.user_id = user_id
        self.id = "ctx-main-" + str(user_id)


class Evenement:
    """Un changement d'etat, tel que le socle le lit : l'entite, et qui l'a fait."""

    def __init__(self, haid, user_id="u1", ancien=None, nouveau=None):
        self.data = {"entity_id": haid, "old_state": ancien, "new_state": nouveau}
        self.context = Contexte(user_id)


class Minuteries:
    """`async_track_point_in_time` et consorts : ce que le module arme, et ce qu'il annule."""

    def __init__(self):
        self.points = []
        self.annules = []
        self.intervalles = []
        self.suivis = []
        self.signaux = []

    def point(self, hass, action, quand):
        self.points.append((action, quand))
        return lambda: self.annules.append(quand)

    def intervalle(self, hass, action, delta):
        self.intervalles.append((action, delta))
        return lambda: self.annules.append(delta)

    def suivi(self, hass, ids, rappel):
        entree = (list(ids), rappel)
        self.suivis.append(entree)
        return lambda: self.suivis.remove(entree) if entree in self.suivis else None

    def signal(self, hass, nom, rappel):
        self.signaux.append((nom, rappel))
        return lambda: None


@pytest.fixture
def minuteries(monkeypatch):
    m = Minuteries()
    ev = sys.modules["homeassistant.helpers.event"]
    monkeypatch.setattr(ev, "async_track_point_in_time", m.point, raising=False)
    monkeypatch.setattr(ev, "async_track_time_interval", m.intervalle, raising=False)
    monkeypatch.setattr(ev, "async_track_state_change_event", m.suivi, raising=False)
    monkeypatch.setattr(sys.modules["homeassistant.helpers.dispatcher"], "async_dispatcher_connect", m.signal, raising=False)
    return m


class RegistreNeutre:
    entities: dict = {}


@pytest.fixture
def module(monkeypatch):
    mod = charger("habitee")
    # `demarrer` lancerait le demarrage en tache : ici, c'est le test qui le joue, quand il le veut.
    monkeypatch.setattr(mod, "demarrer", lambda hass, objet, coro, nom: coro.close())
    return mod


def maison():
    """La maison de doublures : trois lampes de vie, une veilleuse, une lampe protegee, une ampoule sans courant."""
    lampes = {
        "light.salon": ("off", "Salon"), "light.cuisine": ("off", "Cuisine"), "light.chambre": ("off", "Chambre"),
        "light.veilleuse": ("off", "Veilleuse"), "switch.lampe_protegee": ("off", "Lampe protégée"),
        "light.sans_courant": ("off", "Ampoule sans courant"),
    }
    etats = {h: FauxEtat(h, e, {"friendly_name": n}) for h, (e, n) in lampes.items()}
    etats["person.a"] = FauxEtat("person.a", "not_home")
    etats["input_boolean.invite"] = FauxEtat("input_boolean.invite", "off")
    etats["switch.alim"] = FauxEtat("switch.alim", "off")
    return etats


PARTAGE = {
    "loggia_chauffage": {"maison": {"mode": "vacances", "vacances_fin": None}},
    "loggia_presence": {"personnes": ["person.a"], "invite": {"entite": "input_boolean.invite"}},
    "loggia_nuit": {"veilleuse": {"lampes": ["light.veilleuse"]}},
    "loggia_switchlights": ["switch.lampe_protegee"],
    "loggia_prises": {"protegees": ["switch.lampe_protegee"]},
    "loggia_alimentation": {"light.sans_courant": "switch.alim"},
}


def copie(x):
    import json
    return json.loads(json.dumps(x))


@pytest.fixture
def creer(module, store_module, minuteries, monkeypatch):
    """`fabrique(actif=..., ...)` -> un module `habitee` branche sur une maison de doublures, a 12 h le 13/12."""
    monkeypatch.setattr(sys.modules["homeassistant.helpers.entity_registry"], "async_get", lambda _h: RegistreNeutre())
    regles_module = charger("regles")
    faits = []

    def fabrique(*, actif=True, simulation=False, etats=None, partage=None, historique=None, maintenant=None, **cfg):
        habitee = {"actif": actif, "simulation": {"actif": simulation}, **cfg}
        commun = {**copie(PARTAGE), "loggia_habitee": habitee, **(partage or {})}
        magasin = store_module.LoggiaStore.__new__(store_module.LoggiaStore)
        magasin._store = FauxStore({"users": {}, "shared": commun, "migrated": True})
        magasin._ancien = FauxStore(None)
        magasin._data = None
        magasin._lock = asyncio.Lock()
        hass = FauxHass(etats if etats is not None else maison())
        regles = regles_module.Regles(hass, magasin)
        regles._depot = FauxStore(None)
        m = module.LoggiaHabitee(hass, magasin, regles)
        m._depot = FauxStore(None)
        m.cfg = lancer(m.async_config())
        m.horloge = Horloge(maintenant or a(12))
        m._maintenant = lambda: m.horloge.maintenant
        m.releves_demandes = []
        histoire = historique or {}

        async def releves(haid, debut, fin):
            m.releves_demandes.append((haid, debut, fin))
            return histoire.get(haid)

        m._async_releves = releves
        faits.append(m)
        return m

    yield fabrique
    for m in faits:
        m.hass.abandonner()


def evaluer(m, quand=None, **kw):
    if quand is not None:
        m.horloge.maintenant = quand
    lancer(_evaluer(m, **kw))


async def _evaluer(m, **kw):
    await m._async_evaluer("test", **kw)
    await m.hass.vider()


def appels(m, service=None):
    return [(d, s, tuple(c["entity_id"])) for d, s, c in m.hass.services.appels if service is None or s == service]


def allumees(m):
    return sorted(h for _d, s, ids in appels(m, "turn_on") for h in ids)


def eteintes(m):
    return sorted(h for _d, s, ids in appels(m, "turn_off") for h in ids)


def etat_de(m, haid):
    return m.hass.states.table[haid].state


def journal(m, **kw):
    return lancer(m.regles.journal(limite=200, module="habitee"))


def creneaux(m, lampe=None):
    return [c for c in (m.plan or {}).get("creneaux", []) if lampe is None or c["lampe"] == lampe]


def ts(h, m=0, jour=13, s=0):
    return a(h, m, jour, s).timestamp()


def poser_plan(m, *specs, jour="2026-12-13"):
    """Un plan ecrit a la main : `("light.salon", (19, 0), (20, 30))`."""
    m.plan = {"jour": jour, "creneaux": [
        {"lampe": h, "debut": ts(*d), "fin": ts(*f), "source": "hasard", "etat": "attente", "raison": ""}
        for h, d, f in specs]}
    lancer(m._async_garder())


# ═══ Garde 1 : rien sans la case, sans les vacances, ou si quelqu'un est la ═══

def test_la_simulation_est_decochee_par_defaut(creer):
    m = creer(actif=False)
    assert m.cfg["actif"] is False
    evaluer(m, a(19))
    assert m.hass.services.appels == []
    assert m.plan is None, "pas de plan quand la case est decochee"
    assert journal(m) == []


def test_une_configuration_absente_ne_coche_rien(creer):
    m = creer(partage={"loggia_habitee": None})
    assert m.cfg["actif"] is False
    evaluer(m, a(19))
    assert m.hass.services.appels == [] and m.plan is None


def test_case_decochee_aucun_abonnement_aucun_battement(creer, minuteries):
    """Decochee et rien d'allume : la simulation ne coute ni abonnement, ni battement, ni rendez-vous."""
    m = creer(actif=False)
    evaluer(m, a(19))
    assert minuteries.suivis == [] and minuteries.intervalles == [] and minuteries.points == []
    assert m._defait == []


def test_cochee_elle_ecoute_et_bat_chaque_minute(creer, minuteries):
    m = creer()
    evaluer(m, a(12))
    assert minuteries.intervalles and minuteries.intervalles[0][1] == timedelta(seconds=60)
    assert any(ids == ["person.a", "input_boolean.invite"] for ids, _r in minuteries.suivis)
    assert minuteries.signaux and minuteries.signaux[0][0] == "loggia_maison_changee"


def test_la_case_cochee_ne_suffit_pas_sans_les_vacances(creer):
    m = creer(partage={"loggia_chauffage": {"maison": {"mode": "planning"}}})
    evaluer(m, a(19))
    assert m._code == "pas_en_vacances"
    assert m.hass.services.appels == [] and m.plan is None


def test_des_vacances_finies_n_allument_rien(creer):
    m = creer(partage={"loggia_chauffage": {"maison": {"mode": "vacances", "vacances_fin": "2026-12-13T18:00:00+01:00"}}})
    evaluer(m, a(19))
    assert m._code == "pas_en_vacances" and m.hass.services.appels == []


def test_sans_personne_suivie_elle_ne_s_allume_pas(creer):
    """Un retour ne se verrait pas : elle resterait allumee devant quelqu'un."""
    m = creer(partage={"loggia_presence": {"personnes": []}})
    evaluer(m, a(19))
    assert m._code == "personne_suivie" and m.hass.services.appels == [] and m.plan is None


def test_quelqu_un_est_rentre_elle_ne_commence_pas(creer):
    etats = maison()
    etats["person.a"].state = "home"
    m = creer(etats=etats)
    evaluer(m, a(19))
    assert m._code == "quelqu_un_est_la" and m.hass.services.appels == [] and m.plan is None


def test_un_invite_garde_la_maison(creer):
    etats = maison()
    etats["input_boolean.invite"].state = "on"
    m = creer(etats=etats)
    evaluer(m, a(19))
    assert m._code == "invite" and m.hass.services.appels == []


def test_un_telephone_muet_ne_dit_pas_que_quelqu_un_est_la(creer):
    """Comme le depart : « unavailable » n'est ni un retour ni une preuve d'absence — les vacances restent les vacances."""
    etats = maison()
    etats["person.a"].state = "unavailable"
    m = creer(etats=etats)
    evaluer(m, a(12))
    assert m._code == "active"


def test_la_case_se_coche_par_la_configuration_pas_par_un_defaut(creer):
    m = creer()
    assert lancer(m.async_config())["actif"] is True
    m2 = creer(actif=False)
    assert lancer(m2.async_config())["actif"] is False


# ═══ Garde 2 : seulement les lampes de vie ═══════════════════════════════════

def test_seules_les_lampes_de_vie_ont_un_creneau(creer):
    m = creer()
    evaluer(m, a(12))
    assert {c["lampe"] for c in creneaux(m)} == {"light.salon", "light.cuisine", "light.chambre"}
    # Ecartees : la veilleuse, la lampe protegee, l'ampoule dont l'alimentation est coupee.
    for ecartee in ("light.veilleuse", "switch.lampe_protegee", "light.sans_courant"):
        assert creneaux(m, ecartee) == [], ecartee


def test_un_groupe_qui_contient_une_veilleuse_est_ecarte(creer):
    etats = maison()
    etats["light.groupe"] = FauxEtat("light.groupe", "off", {"entity_id": ["light.veilleuse", "light.salon"]})
    m = creer(etats=etats)
    evaluer(m, a(12))
    assert creneaux(m, "light.groupe") == []


def test_l_ecran_propose_les_lampes_de_vie_avant_la_liste(creer):
    """La liste de l'ecran offre toutes les lampes de vie, meme quand une liste en retient deux : on peut en ajouter."""
    m = creer(lampes=["light.salon"])
    etat = lancer(m.async_etat())
    assert etat["lampes"] == ["light.salon"]
    assert etat["possibles"] == ["light.chambre", "light.cuisine", "light.salon"]
    assert "light.veilleuse" not in etat["possibles"] and "switch.lampe_protegee" not in etat["possibles"]
    restreint = lancer(m.async_etat(Compte(interdit=["light.chambre"])))
    assert "light.chambre" not in restreint["possibles"]


def test_l_utilisateur_restreint_la_simulation_a_sa_liste(creer):
    m = creer(lampes=["light.salon", "light.cuisine"])
    evaluer(m, a(12))
    assert {c["lampe"] for c in creneaux(m)} == {"light.salon", "light.cuisine"}
    assert creneaux(m, "light.chambre") == []


def test_une_liste_ne_rend_pas_a_une_veilleuse_le_droit_d_etre_allumee(creer):
    """La liste RESTREINT, elle n'elargit pas : designer la veilleuse ou la lampe protegee ne les rend pas eligibles."""
    m = creer(lampes=["light.salon", "light.veilleuse", "switch.lampe_protegee"])
    evaluer(m, a(12))
    assert {c["lampe"] for c in creneaux(m)} == {"light.salon"}


def test_une_lampe_ecartee_apres_le_plan_n_est_pas_allumee(creer):
    """Le plan est du matin ; a l'heure dite, la lampe est devenue une veilleuse : la simulation la saute."""
    m = creer(lampes=["light.salon"])
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    m.hass  # le plan est pose a la main ; la veilleuse est designee ensuite
    lancer(m.store.async_set_shared("loggia_nuit", {"veilleuse": {"lampes": ["light.salon"]}}))
    evaluer(m, a(19))
    assert m.hass.services.appels == []
    c = creneaux(m)[0]
    assert c["etat"] == "saute" and c["raison"] == "lampe écartée"


def test_aucun_identifiant_en_dur_dans_le_module(module):
    """Une lampe se reconnait par le registre, une designation ou un reglage — jamais par un identifiant ecrit dans le code."""
    for nom in ("habitee.py", "habitee_calcul.py"):
        texte = (COMPOSANT / nom).read_text(encoding="utf-8")
        trouves = re.findall(r"""['"](?:light|switch|person|input_boolean|sensor|binary_sensor)\.[a-z0-9_]+['"]""", texte)
        assert trouves == [], (nom, trouves)


# ═══ Garde 5 : le plan du jour ════════════════════════════════════════════════

def test_le_plan_vient_de_l_historique_d_il_y_a_sept_jours(creer):
    histo = {"light.salon": [(a(18, 50, 6), "on"), (a(21, 0, 6), "off")],
             "light.cuisine": [(a(17, 30, 6), "on"), (a(18, 30, 6), "off")],
             "light.chambre": [(a(19, 0, 6), "off")]}
    m = creer(historique=histo)
    evaluer(m, a(12))
    calcul = charger("habitee_calcul")
    ecart = calcul.decalage(calcul.graine("simulation", "light.salon", date(2026, 12, 13)))
    salon = creneaux(m, "light.salon")
    assert len(salon) == 1 and salon[0]["source"] == "historique"
    assert salon[0]["debut"] == ts(18, 50) + ecart * 60 and salon[0]["fin"] == ts(21, 0) + ecart * 60
    assert creneaux(m, "light.chambre") == [], "elle restait eteinte ce jour-la : pas de creneau"


def test_l_historique_est_celui_de_la_plage_il_y_a_sept_jours(creer):
    m = creer()
    evaluer(m, a(12))
    vus = {h: (d, f) for h, d, f in m.releves_demandes}
    assert vus["light.salon"] == (a(17, 0, 6), a(23, 30, 6))
    m2 = creer(jours_avant=3, plage={"debut": "18:00", "fin": "22:00"})
    evaluer(m2, a(12))
    assert {h: (d, f) for h, d, f in m2.releves_demandes}["light.salon"] == (a(18, 0, 10), a(22, 0, 10))


def test_le_decalage_est_le_meme_toute_la_journee_et_apres_un_redemarrage(creer):
    histo = {"light.salon": [(a(19, 0, 6), "on"), (a(20, 0, 6), "off")]}
    m = creer(historique=histo)
    evaluer(m, a(12))
    avant = [dict(c) for c in creneaux(m)]
    evaluer(m, a(13))
    assert creneaux(m) == avant, "le plan du jour ne se refait pas a chaque battement"
    # Un redemarrage, avec un historique qui a change depuis : le plan relu est celui du matin.
    m2 = creer(historique={"light.salon": [(a(20, 0, 6), "on"), (a(22, 0, 6), "off")]})
    m2._depot = m._depot
    lancer(m2._async_lire_etat())
    evaluer(m2, a(14))
    assert [c["debut"] for c in creneaux(m2)] == [c["debut"] for c in avant]
    assert m2.releves_demandes == [], "il ne relit pas l'historique : le plan du jour existe"


def test_le_plan_est_ecrit_au_journal(creer):
    m = creer(historique={"light.salon": [(a(19, 0, 6), "on"), (a(20, 0, 6), "off")]})
    evaluer(m, a(12))
    lignes = [e for e in journal(m) if e["regle"] == "plan"]
    assert len(lignes) == 1
    ligne = lignes[0]
    assert ligne["quoi"] == "plan du jour" and ligne["module"] == "habitee"
    assert "light.salon" in ligne["cibles"]
    assert "Salon" in ligne["detail"] and ":" in ligne["detail"]
    assert "7 jours" in ligne["motif"], "d'ou vient le plan"
    assert "au hasard" in ligne["motif"], "les lampes sans historique, au hasard"
    assert ligne["simule"] is False


def test_la_veille_se_dit_hier(creer):
    m = creer(jours_avant=1, historique={"light.salon": [(a(19, 0, 12), "on"), (a(20, 0, 12), "off")]})
    evaluer(m, a(12))
    ligne = [e for e in journal(m) if e["regle"] == "plan"][0]
    assert "d’après hier" in ligne["motif"] and "jours" not in ligne["motif"]


def test_un_plan_vide_se_dit(creer):
    m = creer(historique={h: [(a(18, 0, 6), "off")] for h in ("light.salon", "light.cuisine", "light.chambre")})
    evaluer(m, a(12))
    ligne = [e for e in journal(m) if e["regle"] == "plan"][0]
    assert ligne["detail"] == "Aucun créneau à venir aujourd’hui"


def test_sans_historique_chaque_lampe_a_un_creneau_au_hasard_dans_la_plage(creer):
    m = creer()
    evaluer(m, a(12))
    assert len(creneaux(m)) == 3
    for c in creneaux(m):
        assert c["source"] == "hasard"
        assert ts(17) <= c["debut"] <= ts(17) + (6.5 * 3600) / 2
        assert c["fin"] <= ts(23, 30)
        assert 20 * 60 <= c["fin"] - c["debut"] <= 120 * 60


def test_sans_enregistreur_le_plan_se_fait_quand_meme(creer):
    """Pas d'enregistreur (la lecture leve, ou rend rien) : chaque lampe tire son creneau, rien n'echoue."""
    m = creer()

    async def muette(haid, debut, fin):
        raise_ = None
        return raise_

    m._async_releves = muette
    evaluer(m, a(12))
    assert len(creneaux(m)) == 3


def test_le_plan_change_d_un_jour_a_l_autre(creer):
    histo = {h: [(a(19, 0, 6), "on"), (a(21, 0, 6), "off")] for h in ("light.salon", "light.cuisine", "light.chambre")}
    m = creer(historique=histo)
    evaluer(m, a(12))
    jour1 = [(c["lampe"], c["debut"] - ts(0)) for c in creneaux(m)]
    evaluer(m, a(0, 10, 14))
    assert m.plan["jour"] == "2026-12-14", "un autre jour, un autre plan"
    jour2 = [(c["lampe"], c["debut"] - ts(0, 0, 14)) for c in creneaux(m)]
    assert jour1 != jour2


def test_un_creneau_commence_est_saute_au_plan(creer):
    """Le plan se fait a 19 h 30 : le creneau de 19 h est deja commence — saute, jamais rattrape."""
    m = creer(historique={"light.salon": [(a(18, 0, 6), "on"), (a(20, 0, 6), "off")]})
    evaluer(m, a(19, 30))
    c = creneaux(m, "light.salon")[0]
    assert c["etat"] == "saute" and c["raison"] == "heure passée"
    assert m.hass.services.appels == []


# ═══ Garde 6 : par `agir`, entre la surete et le confort ══════════════════════

def test_le_palier_est_entre_la_surete_et_le_confort(module):
    regles = charger("regles")
    assert regles.niveau("surete") > module.PRIORITE > regles.niveau("presence")
    assert module.PRIORITE > regles.niveau("nuit", 19) > regles.niveau("confort", 19)
    assert module.PRIORITE < regles.niveau("surete") and module.PRIORITE == regles.niveau("presence", 5)


def test_elle_allume_a_l_heure_et_tient_la_lampe(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 30)))
    evaluer(m, a(19))
    assert allumees(m) == ["light.salon"]
    assert etat_de(m, "light.salon") == "on"
    t = m.regles._tenues["light.salon"]
    assert (t["module"], t["regle"], t["priorite"], t["fin"]) == ("habitee", "simulation", m_priorite(m), None)
    assert m.regles.tient("habitee", "simulation", "light.salon")
    assert creneaux(m)[0]["etat"] == "en_cours"


def m_priorite(m):
    return sys.modules[type(m).__module__].PRIORITE


def test_la_surete_gagne_toujours_l_allumage(creer):
    """Une lampe tenue au palier de la surete (un danger l'a allumee ou la veut eteinte) n'est pas touchee."""
    regles = charger("regles")
    m = creer()
    m.regles.tenir("alertes", "fumee", ["light.salon"], regles.niveau("surete"))
    poser_plan(m, ("light.salon", (19, 0), (20, 30)))
    evaluer(m, a(19))
    assert m.hass.services.appels == []
    c = creneaux(m)[0]
    assert c["etat"] == "saute" and c["raison"] == "lampe retenue"
    assert m.regles.tient("alertes", "fumee", "light.salon"), "la surete garde la lampe"
    assert "light.salon" not in m.miennes
    assert "tenu par fumee" in " ".join(e["detail"] for e in journal(m))


def test_la_surete_reprend_la_lampe_en_route_et_la_simulation_ne_l_eteint_pas(creer):
    regles = charger("regles")
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert allumees(m) == ["light.salon"]
    # Le danger prend la lampe : elle est a lui, plus a nous.
    m.regles.tenir("alertes", "fumee", ["light.salon"], regles.niveau("surete"))
    evaluer(m, a(20, 1))
    assert eteintes(m) == [], "la simulation ne coupe pas ce que la surete tient"
    assert "light.salon" not in m.miennes
    assert m.regles.tient("alertes", "fumee", "light.salon")


def test_elle_rallume_ce_que_le_depart_a_eteint_et_tient(creer):
    """Le depart tient les lampes qu'il eteint, au palier 80 : la simulation, un cran au-dessus, les reprend."""
    regles = charger("regles")
    m = creer()
    m.regles.tenir("presence", "depart", ["light.salon"], regles.niveau("presence"))
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert allumees(m) == ["light.salon"]
    assert m.regles.tient("habitee", "simulation", "light.salon")


def test_la_nuit_ne_defait_pas_la_simulation(creer):
    """La regle de la nuit (palier 60) ne peut pas eteindre une lampe que la simulation tient."""
    regles = charger("regles")
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (23, 0)))
    evaluer(m, a(19))
    retenues = lancer(m.regles.agir("nuit", "coucher", "light", "turn_off", ["light.salon"],
                                    priorite=regles.niveau("nuit", 10)))
    assert retenues == [] and etat_de(m, "light.salon") == "on"


def test_une_regle_plus_faible_sur_une_lampe_deja_tenue_ne_reprend_rien(creer):
    regles = charger("regles")
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert lancer(m.regles.agir("confort", "x", "light", "turn_off", ["light.salon"], priorite=regles.niveau("confort"))) == []


def test_tout_ordre_part_par_agir_et_se_note_au_journal(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    evaluer(m, a(20, 0, s=5))
    lignes = [(e["quoi"], e["motif"]) for e in journal(m) if e["regle"] == "simulation"]
    assert ("allumer", "simulation de présence") in lignes
    assert ("eteindre", "fin du créneau") in lignes
    assert all(e["simule"] is False for e in journal(m))


# ═══ Garde 3 : elle n'eteint que ce qu'elle a allume ═════════════════════════

def test_elle_eteint_a_la_fin_du_creneau_ce_qu_elle_a_allume(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    evaluer(m, a(19, 30))
    assert eteintes(m) == [] and "light.salon" in m.miennes
    evaluer(m, a(20, 0, s=3))
    assert eteintes(m) == ["light.salon"] and etat_de(m, "light.salon") == "off"
    assert m.miennes == {} and creneaux(m)[0]["etat"] == "fini"
    assert not m.regles.tient("habitee", "simulation", "light.salon"), "la lampe est rendue"


def test_une_lampe_deja_allumee_n_est_jamais_touchee(creer):
    """Allumee avant nous (quelqu'un l'a laissee) : le creneau est saute, elle n'est ni commandee ni eteinte."""
    etats = maison()
    etats["light.salon"].state = "on"
    m = creer(etats=etats)
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert allumees(m) == ["light.cuisine"]
    c = creneaux(m, "light.salon")[0]
    assert c["etat"] == "saute" and c["raison"] == "déjà allumée"
    evaluer(m, a(20, 5))
    assert eteintes(m) == ["light.cuisine"], "jamais la lampe qui n'etait pas a nous"
    assert etat_de(m, "light.salon") == "on"
    assert "light.salon" not in m.miennes


def test_a_l_arret_elle_n_eteint_que_les_siennes(creer):
    etats = maison()
    etats["light.chambre"].state = "on"                        # allumee a la main avant le creneau
    m = creer(etats=etats)
    poser_plan(m, ("light.salon", (19, 0), (22, 0)), ("light.chambre", (19, 0), (22, 0)))
    evaluer(m, a(19))
    assert set(m.miennes) == {"light.salon"}
    m.hass.states.table["person.a"].state = "home"
    evaluer(m, a(20))
    assert eteintes(m) == ["light.salon"]
    assert etat_de(m, "light.chambre") == "on"


def test_une_main_sur_la_lampe_la_libere_et_elle_reste_allumee(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert "light.salon" in m.miennes
    m.regles._sur_changement(Evenement("light.salon"))          # quelqu'un regle la lampe a la main
    lancer(m.hass.vider())
    assert "light.salon" not in m.miennes
    assert m._depot.contenu["miennes"] == {}, "la lampe lachee est aussi oubliee sur le disque"
    assert creneaux(m)[0]["etat"] == "fini" and creneaux(m)[0]["raison"] == "lampe reprise"
    evaluer(m, a(20, 5))
    assert eteintes(m) == [] and etat_de(m, "light.salon") == "on"
    assert m.regles.gele("light.salon")
    lignes = [e for e in journal(m) if e["quoi"] == "lampe reprise"]
    assert lignes and lignes[0]["cibles"] == ["light.salon"] and lignes[0]["motif"] == "main"


def test_une_main_posee_avant_l_heure_empeche_l_allumage(creer):
    """Quelqu'un touche la lampe a 18 h 55 : le gel la retient, la simulation passe son tour."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(12))
    m.regles._sur_changement(Evenement("light.salon"))
    evaluer(m, a(19))
    assert m.hass.services.appels == []
    c = creneaux(m)[0]
    assert c["etat"] == "saute" and c["raison"] == "lampe retenue"
    assert "sous la main" in " ".join(e["detail"] for e in journal(m))


def test_une_main_sur_une_lampe_etrangere_ne_libere_rien(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.regles._sur_changement(Evenement("light.cuisine"))
    assert "light.salon" in m.miennes


def test_une_lampe_eteinte_par_une_automatisation_n_est_plus_a_nous(creer):
    """Sans personne derriere (pas de `user_id`), pas une main : mais la lampe est eteinte, elle ne nous regarde plus."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "off"
    m._sur_etat(Evenement("light.salon", None, None, FauxEtat("light.salon", "off")))
    assert "light.salon" not in m.miennes
    lancer(m.hass.vider())
    evaluer(m, a(20, 5))
    assert eteintes(m) == []


def test_un_changement_d_attribut_ne_fait_rien(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.taches.clear()
    m._sur_etat(Evenement("light.salon", None, None, FauxEtat("light.salon", "on")))
    assert "light.salon" in m.miennes and m.hass.taches == []


def test_une_lampe_dont_la_tenue_a_ete_perdue_n_est_pas_eteinte(creer):
    """Une regle a repris la tenue sans geste de personne (relachee, ecrasee) : la simulation ne l'eteint pas."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.regles._tenues.pop("light.salon")
    evaluer(m, a(20, 5))
    assert eteintes(m) == [] and "light.salon" not in m.miennes
    assert etat_de(m, "light.salon") == "on"
    assert creneaux(m)[0]["raison"] == "lampe reprise"


def test_une_lampe_deja_eteinte_a_la_fin_n_est_pas_commandee(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "off"
    evaluer(m, a(20, 5))
    assert eteintes(m) == [] and m.miennes == {}
    assert not m.regles.tient("habitee", "simulation", "light.salon"), "rendue : une tenue oubliee bloquerait la nuit"


def test_une_lampe_injoignable_a_la_fin_est_attendue_puis_lachee(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "unavailable"
    evaluer(m, a(20, 5))
    assert "light.salon" in m.miennes and eteintes(m) == [], "attendue"
    m.hass.states.table["light.salon"].state = "on"                 # elle revient allumee : elle s'eteint
    evaluer(m, a(20, 10))
    assert eteintes(m) == ["light.salon"] and m.miennes == {}


def test_une_lampe_attendue_qui_revient_s_eteint_sans_attendre_le_battement(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "unavailable"
    evaluer(m, a(20, 5))
    m.hass.taches.clear()
    m._sur_etat(Evenement("light.salon", None, None, FauxEtat("light.salon", "unavailable")))
    assert m.hass.taches == [], "elle disparait encore : rien a faire"
    m.hass.states.table["light.salon"].state = "on"
    m._sur_etat(Evenement("light.salon", None, None, FauxEtat("light.salon", "on")))
    assert len(m.hass.taches) == 1
    lancer(m.hass.vider())
    assert eteintes(m) == ["light.salon"] and m.miennes == {}


def test_une_lampe_muette_trop_longtemps_est_lachee(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "unavailable"
    evaluer(m, a(22, 5))
    assert m.miennes == {} and eteintes(m) == []
    assert not m.regles.tient("habitee", "simulation", "light.salon")


def test_un_ordre_d_extinction_refuse_est_repete_trois_fois_au_plus(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.services.panne = True
    for minute in (5, 6, 7):
        evaluer(m, a(20, minute))
        assert ("light.salon" in m.miennes) == (minute < 7), minute
    m.hass.services.panne = False
    evaluer(m, a(20, 8))
    assert eteintes(m) == [], "lachee apres trois essais : on ne s'acharne pas"


def test_une_regle_plus_forte_prend_la_lampe_pendant_l_ordre_la_simulation_la_lache(creer):
    """Pendant que l'ordre d'extinction part, la surete prend la lampe : elle n'est plus a nous, on ne la retente pas."""
    regles = charger("regles")
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.services.panne = True
    m.hass.services.au_appel = lambda: m.regles.tenir("alertes", "fumee", ["light.salon"], regles.niveau("surete"))
    evaluer(m, a(20, 5))
    assert "light.salon" not in m.miennes, "lachee, pas retentee"
    assert m.regles.tient("alertes", "fumee", "light.salon")


def test_un_creneau_deja_allume_n_est_pas_commande_deux_fois(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    evaluer(m, a(19, 1))
    evaluer(m, a(19, 2))
    assert allumees(m) == ["light.salon"]


def test_une_lampe_a_deux_creneaux_s_allume_deux_fois_et_s_eteint_deux_fois(creer):
    m = creer()
    poser_plan(m, ("light.salon", (18, 0), (18, 30)), ("light.salon", (21, 0), (21, 30)))
    for quand in (a(18), a(18, 31), a(21), a(21, 31)):
        evaluer(m, quand)
    assert allumees(m) == ["light.salon"] * 2 and eteintes(m) == ["light.salon"] * 2


# ═══ L'interrupteur declare lumiere ═══════════════════════════════════════════

def test_un_interrupteur_declare_lumiere_se_commande_par_homeassistant(creer):
    etats = maison()
    etats["switch.lampe_terrasse"] = FauxEtat("switch.lampe_terrasse", "off", {"friendly_name": "Terrasse"})
    m = creer(etats=etats, partage={"loggia_switchlights": ["switch.lampe_protegee", "switch.lampe_terrasse"]})
    poser_plan(m, ("switch.lampe_terrasse", (19, 0), (20, 0)), ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert sorted(appels(m, "turn_on")) == [("homeassistant", "turn_on", ("switch.lampe_terrasse",)),
                                            ("light", "turn_on", ("light.salon",))]
    evaluer(m, a(20, 1))
    assert ("homeassistant", "turn_off", ("switch.lampe_terrasse",)) in appels(m)


# ═══ Garde 4 : elle s'arrete a l'instant d'un retour ═════════════════════════

def en_marche(creer, **kw):
    m = creer(**kw)
    poser_plan(m, ("light.salon", (19, 0), (22, 0)), ("light.cuisine", (19, 0), (22, 0)), ("light.chambre", (21, 0), (22, 0)))
    evaluer(m, a(19))
    assert set(m.miennes) == {"light.salon", "light.cuisine"}
    return m


def test_quelqu_un_rentre_elle_eteint_les_siennes_et_ne_relance_rien(creer):
    m = en_marche(creer)
    m.hass.states.table["person.a"].state = "home"
    evaluer(m, a(19, 40))
    assert eteintes(m) == ["light.cuisine", "light.salon"]
    assert m.miennes == {} and m._depot.contenu["miennes"] == {}
    assert creneaux(m, "light.chambre")[0]["etat"] == "saute" and creneaux(m, "light.chambre")[0]["raison"] == "simulation arrêtée"
    # Il repart : la simulation ne reprend pas la journee en route.
    m.hass.states.table["person.a"].state = "not_home"
    evaluer(m, a(21, 0, s=2))
    assert allumees(m) == ["light.cuisine", "light.salon"], "aucun nouvel allumage"
    assert m.regles.tenues("habitee") == {}


def test_l_arret_note_son_motif_au_journal(creer):
    m = en_marche(creer)
    m.hass.states.table["person.a"].state = "home"
    evaluer(m, a(19, 40))
    motifs = [e["motif"] for e in journal(m) if e["quoi"] == "eteindre"]
    assert motifs and set(motifs) == {"quelqu’un est rentré"}


def test_le_mode_vacances_se_coupe_elle_s_arrete(creer):
    m = en_marche(creer)
    lancer(m.store.async_set_shared("loggia_chauffage", {"maison": {"mode": "planning"}}))
    evaluer(m, a(19, 40))
    assert eteintes(m) == ["light.cuisine", "light.salon"] and m.miennes == {}
    assert {e["motif"] for e in journal(m) if e["quoi"] == "eteindre"} == {"le mode vacances est coupé"}


def test_la_date_de_fin_des_vacances_l_arrete(creer):
    m = en_marche(creer, partage={"loggia_chauffage": {"maison": {"mode": "vacances", "vacances_fin": "2026-12-13T19:30:00+01:00"}}})
    evaluer(m, a(19, 29))
    assert eteintes(m) == []
    evaluer(m, a(19, 31))
    assert eteintes(m) == ["light.cuisine", "light.salon"]


def test_un_invite_allume_elle_s_arrete(creer):
    m = en_marche(creer)
    m.hass.states.table["input_boolean.invite"].state = "on"
    evaluer(m, a(19, 40))
    assert eteintes(m) == ["light.cuisine", "light.salon"]
    assert {e["motif"] for e in journal(m) if e["quoi"] == "eteindre"} == {"mode invité allumé"}


def test_la_case_decochee_pendant_la_simulation_l_arrete(creer):
    m = en_marche(creer)
    lancer(m.async_enregistrer({"actif": False}))
    lancer(m.hass.vider())
    assert eteintes(m) == ["light.cuisine", "light.salon"] and m.miennes == {}
    assert {e["motif"] for e in journal(m) if e["quoi"] == "eteindre"} == {"simulation désactivée"}
    assert m.plan is None
    m.hass.services.appels.clear()
    evaluer(m, a(21, 0, s=2))
    assert m.hass.services.appels == [], "decochee : plus rien ne part"


def test_un_retour_n_attend_pas_le_battement(creer, minuteries):
    """Le changement d'une personne suivie, et le signal du mode de la maison, lancent le point sur-le-champ."""
    m = en_marche(creer)
    m.hass.taches.clear()
    m._sur_etat(Evenement("person.a", None, FauxEtat("person.a", "not_home"), FauxEtat("person.a", "home")))
    assert len(m.hass.taches) == 1
    m.hass.states.table["person.a"].state = "home"
    lancer(m.hass.vider())
    assert eteintes(m) == ["light.cuisine", "light.salon"]
    # Le signal du moteur du chauffage.
    m2 = creer()
    evaluer(m2, a(12))
    nom, rappel = [s for s in minuteries.signaux if s[1].__self__ is m2][0]
    assert nom == "loggia_maison_changee"
    rappel()
    assert len(m2.hass.taches) == 1
    for coro in m2.hass.taches:
        coro.close()
    m2.hass.taches.clear()


def test_rien_a_arreter_rien_au_journal(creer):
    m = creer(partage={"loggia_chauffage": {"maison": {"mode": "planning"}}})
    evaluer(m, a(19))
    evaluer(m, a(19, 1))
    assert journal(m) == []


def test_un_arret_sans_lampe_allumee_se_dit(creer):
    """Rien d'allume, mais un plan en attente : l'arret l'abandonne, et le journal le dit une fois."""
    m = creer()
    poser_plan(m, ("light.salon", (21, 0), (22, 0)))
    evaluer(m, a(19))
    m.hass.states.table["person.a"].state = "home"
    evaluer(m, a(19, 5))
    evaluer(m, a(19, 6))
    lignes = [e for e in journal(m) if e["quoi"] == "simulation arrêtée"]
    assert len(lignes) == 1 and lignes[0]["motif"] == "quelqu’un est rentré"
    assert creneaux(m)[0]["etat"] == "saute"


# ═══ Garde 7 : « observer sans agir » ═════════════════════════════════════════

def test_en_observation_aucun_service_n_est_appele(creer):
    m = creer(simulation=True)
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (19, 0), (20, 0)))
    evaluer(m, a(19))
    evaluer(m, a(20, 1))
    assert m.hass.services.appels == []
    assert etat_de(m, "light.salon") == "off"
    quoi = [(e["quoi"], e["simule"]) for e in journal(m) if e["regle"] == "simulation"]
    assert ("allumer", True) in quoi and ("eteindre", True) in quoi
    assert all(simule for _q, simule in quoi), "toute ligne est marquee « simule »"


def test_en_observation_le_plan_aussi_se_dit_simule(creer):
    m = creer(simulation=True)
    evaluer(m, a(12))
    assert [e["simule"] for e in journal(m) if e["regle"] == "plan"] == [True]
    assert m.hass.services.appels == []


def test_en_observation_rien_n_est_ecrit_comme_lampe_allumee(creer):
    """Une lampe « allumee » pour de faux ne doit pas se retrouver sur le disque : elle n'est pas allumee."""
    m = creer(simulation=True)
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert "light.salon" in m.miennes and m.miennes["light.salon"]["simule"] is True
    assert m._depot.contenu["miennes"] == {}


def test_en_observation_un_retour_n_envoie_rien_non_plus(creer):
    m = creer(simulation=True)
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    m.hass.states.table["person.a"].state = "home"
    evaluer(m, a(19, 30))
    assert m.hass.services.appels == [] and m.miennes == {}


def test_en_observation_une_lampe_allumee_pour_de_vrai_est_quand_meme_sautee(creer):
    etats = maison()
    etats["light.salon"].state = "on"
    m = creer(simulation=True, etats=etats)
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    assert creneaux(m)[0]["raison"] == "déjà allumée"


def test_passer_en_observation_finit_d_abord_ce_qui_tournait(creer):
    """Cocher « observer sans agir » ne laisse pas une lampe allumee par la simulation : elle s'eteint (pour de vrai,
    c'est ce qu'elle avait fait), puis la simulation repart de zero, en observation."""
    m = en_marche(creer)
    lancer(m.async_enregistrer({"simulation": {"actif": True}}))
    lancer(m.hass.vider())
    assert eteintes(m) == ["light.cuisine", "light.salon"] and m.miennes == {}
    assert all(e["simule"] is False for e in journal(m) if e["quoi"] == "eteindre")
    assert m.plan is not None and m.plan["jour"] == "2026-12-13", "un plan neuf, en observation"


def test_sortir_de_l_observation_ne_laisse_rien_de_faux(creer):
    m = creer(simulation=True)
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    assert m.miennes["light.salon"]["simule"]
    lancer(m.async_enregistrer({"simulation": {"actif": False}}))
    lancer(m.hass.vider())
    assert m.miennes == {} and m.hass.services.appels == []
    assert not m.regles.tient("habitee", "simulation", "light.salon")


# ═══ Garde 8 : les doublures ══════════════════════════════════════════════════

def test_ces_tests_ne_parlent_a_aucun_vrai_home_assistant():
    """Les modules `homeassistant.*` sont les doublures de conftest : ni recorder, ni services, ni registre."""
    assert "homeassistant.components.recorder" not in sys.modules
    assert type(sys.modules["homeassistant"]).__name__ == "module" and not hasattr(sys.modules["homeassistant"], "__file__")


# ═══ Garde 10 : les rendez-vous, au demarrage ════════════════════════════════

def test_le_prochain_rendez_vous_est_le_debut_du_prochain_creneau(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (21, 0), (22, 0)))
    evaluer(m, a(12))
    action, quand = minuteries.points[-1]
    assert quand == a(19).astimezone(timezone.utc) and quand.tzinfo is not None
    assert action == m._sur_echeance


def test_une_lampe_allumee_arme_sa_fin(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (21, 0), (22, 0)))
    evaluer(m, a(19))
    assert minuteries.points[-1][1] == a(20).astimezone(timezone.utc)
    evaluer(m, a(20, 0, s=2))
    assert minuteries.points[-1][1] == a(21).astimezone(timezone.utc)


def test_a_la_fin_de_tout_le_rendez_vous_est_minuit(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    evaluer(m, a(20, 0, s=2))
    quand = minuteries.points[-1][1]
    assert quand == datetime(2026, 12, 14, 0, 0, 5, tzinfo=TZ).astimezone(timezone.utc)


def test_un_rendez_vous_n_est_jamais_dans_le_passe(creer, minuteries):
    """Une lampe attendue (injoignable) a une fin deja passee : le rendez-vous ne la vise pas — Home Assistant le
    declencherait aussitot, en boucle. Le battement, lui, la reprend toutes les minutes."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.salon"].state = "unavailable"
    evaluer(m, a(20, 5))
    assert "light.salon" in m.miennes
    assert minuteries.points[-1][1] > a(20, 5).astimezone(timezone.utc)
    assert minuteries.points[-1][1] == datetime(2026, 12, 14, 0, 0, 5, tzinfo=TZ).astimezone(timezone.utc)


def test_un_rendez_vous_ne_s_ajoute_pas_a_l_autre(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)))
    evaluer(m, a(12))
    evaluer(m, a(12, 5))
    assert len(minuteries.points) == 2 and len(minuteries.annules) == 1, "l'ancien est annule avant d'en poser un autre"


def test_le_rendez_vous_sonne_le_point_se_refait(creer):
    m = creer()
    m._rdv = lambda: None
    m._sur_echeance(a(19))
    assert m._rdv is None and len(m.hass.taches) == 1
    m.hass.taches.pop().close()


def remise_en_route(creer, m_avant, quand, **kw):
    """Home Assistant redemarre : un module neuf, le meme disque, les memes lampes."""
    m = creer(etats=m_avant.hass.states.table, **kw)
    m._depot = m_avant._depot
    m.regles._depot = m_avant.regles._depot
    m.horloge.maintenant = quand
    lancer(m._async_lire_etat())
    return m


def test_au_redemarrage_les_lampes_allumees_se_retrouvent_et_se_tiennent(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    assert m._depot.contenu["miennes"]["light.salon"]["jusqua"] == ts(22)
    m2 = remise_en_route(creer, m, a(20))
    assert set(m2.miennes) == {"light.salon"} and not m2.regles.tient("habitee", "simulation", "light.salon")
    lancer(m2._async_rattraper())
    lancer(m2.hass.vider())
    assert m2.regles.tient("habitee", "simulation", "light.salon"), "tenue reprise"
    assert m2.hass.services.appels == [], "rien d'allume ni d'eteint au demarrage"
    evaluer(m2, a(22, 0, s=1))
    assert eteintes(m2) == ["light.salon"], "elle eteint, apres un redemarrage, ce qu'elle avait allume"


def test_au_redemarrage_elle_n_eteint_que_les_siennes(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    m.hass.states.table["light.cuisine"].state = "on"            # quelqu'un d'autre, pendant l'arret
    m2 = remise_en_route(creer, m, a(23))
    lancer(m2._async_rattraper())
    lancer(m2.hass.vider())
    assert eteintes(m2) == ["light.salon"] and etat_de(m2, "light.cuisine") == "on"


def test_un_creneau_passe_pendant_l_arret_est_saute_pas_rattrape(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (21, 0), (22, 0)))
    evaluer(m, a(12))
    m2 = remise_en_route(creer, m, a(19, 0, s=30))
    lancer(m2._async_rattraper())
    lancer(m2.hass.vider())
    assert m2.hass.services.appels == [], "meme a trente secondes de l'heure, rien n'est rattrape au demarrage"
    assert creneaux(m2, "light.salon")[0]["etat"] == "saute" and creneaux(m2, "light.salon")[0]["raison"] == "heure passée"
    assert creneaux(m2, "light.cuisine")[0]["etat"] == "attente", "le suivant reste a faire"
    evaluer(m2, a(21))
    assert allumees(m2) == ["light.cuisine"]


def test_un_creneau_en_cours_sans_lampe_a_nous_est_fini_au_redemarrage(creer):
    """En observation, la lampe n'etait pas vraiment allumee : le disque ne la garde pas, le creneau n'est pas « en cours »."""
    m = creer(simulation=True)
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    assert creneaux(m)[0]["etat"] == "en_cours"
    m2 = remise_en_route(creer, m, a(20), simulation=True)
    assert m2.miennes == {} and creneaux(m2)[0]["etat"] == "fini"


def test_au_redemarrage_les_rendez_vous_sont_reposes(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (21, 0), (22, 0)))
    evaluer(m, a(12))
    minuteries.points.clear()
    m2 = remise_en_route(creer, m, a(19, 30))
    lancer(m2._async_rattraper())
    lancer(m2.hass.vider())
    assert minuteries.points and minuteries.points[-1][1] == a(21).astimezone(timezone.utc)
    assert minuteries.intervalles, "le battement aussi"


def test_un_rendez_vous_en_retard_de_peu_allume_encore(creer):
    """Hors redemarrage : un rendez-vous qui sonne quelques secondes tard allume ; au-dela de deux minutes, c'est passe."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (19, 0), (20, 0)))
    evaluer(m, a(12))
    evaluer(m, a(19, 1, s=30))
    assert allumees(m) == ["light.cuisine", "light.salon"]
    m2 = creer()
    poser_plan(m2, ("light.salon", (19, 0), (20, 0)))
    evaluer(m2, a(12))
    evaluer(m2, a(19, 3))
    assert m2.hass.services.appels == [] and creneaux(m2)[0]["raison"] == "heure passée"


def test_le_plan_d_hier_ne_sert_pas_aujourd_hui(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), jour="2026-12-12")
    evaluer(m, a(12))
    assert m.plan["jour"] == "2026-12-13"
    assert all(c["debut"] >= ts(17) for c in creneaux(m))


def test_une_lampe_d_hier_encore_allumee_s_eteint_au_nouveau_jour(creer):
    m = creer()
    m.miennes["light.salon"] = {"depuis": ts(22, jour=12), "jusqua": ts(23, jour=12), "essais": 0}
    m.regles.tenir("habitee", "simulation", ["light.salon"], m_priorite(m))
    m.hass.states.table["light.salon"].state = "on"
    evaluer(m, a(0, 30, 13))
    assert eteintes(m) == ["light.salon"] and m.miennes == {}


def test_l_arret_du_module_ne_commande_rien_et_garde_les_lampes(creer, minuteries):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (22, 0)))
    evaluer(m, a(19))
    m.async_arreter()
    assert m.hass.services.appels == [("light", "turn_on", {"entity_id": ["light.salon"]})]
    assert a(22).astimezone(timezone.utc) in minuteries.annules, "le rendez-vous de 22 h est annule"
    assert m._defait == [] and m._arrete
    assert "light.salon" in m._depot.contenu["miennes"], "le disque garde la lampe pour le prochain demarrage"
    m.hass.taches.clear()
    evaluer(m, a(22, 5))
    assert len(m.hass.services.appels) == 1, "arrete : plus aucun point"
    m.async_arreter()                                             # deux fois de suite : sans effet, sans lever


# ═══ Garde 9 : ce que l'ecran lit ═════════════════════════════════════════════

class Compte:
    def __init__(self, interdit=()):
        self.is_admin = False
        self.permissions = self
        self.interdit = set(interdit)

    def check_entity(self, haid, _acces):
        return haid not in self.interdit


def test_l_etat_dit_si_elle_agit_et_pourquoi(creer):
    m = creer()
    evaluer(m, a(12))
    etat = lancer(m.async_etat())
    assert etat["code"] == "active" and etat["simule"] is False and etat["personnes"] == 1
    assert etat["lampes"] == ["light.chambre", "light.cuisine", "light.salon"] == etat["possibles"]
    assert etat["plan"]["jour"] == "2026-12-13" and len(etat["plan"]["creneaux"]) == 3
    assert etat["en_cours"] == [] and etat["config"]["actif"] is True
    assert isinstance(etat["journal"], list)


def test_l_etat_dit_pourquoi_elle_n_agit_pas(creer):
    for partage, code in (({"loggia_chauffage": {"maison": {"mode": "planning"}}}, "pas_en_vacances"),
                          ({"loggia_presence": {"personnes": []}}, "personne_suivie")):
        m = creer(partage=partage)
        etat = lancer(m.async_etat())
        assert etat["code"] == code and etat["plan"] is None
    assert lancer(creer(actif=False).async_etat())["code"] == "desactivee"


def test_l_etat_ne_montre_pas_la_veille_en_cours_de_la_maison(creer):
    """Le plan d'hier n'est pas « le plan du jour »."""
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), jour="2026-12-12")
    assert lancer(m.async_etat())["plan"] is None


def test_un_compte_restreint_ne_lit_que_ses_lampes(creer):
    m = creer()
    poser_plan(m, ("light.salon", (19, 0), (20, 0)), ("light.cuisine", (19, 0), (20, 0)))
    evaluer(m, a(19))
    etat = lancer(m.async_etat(Compte(interdit=["light.cuisine"])))
    assert "light.cuisine" not in etat["lampes"] and "light.salon" in etat["lampes"]
    assert [c["lampe"] for c in etat["plan"]["creneaux"]] == ["light.salon"]
    assert etat["en_cours"] == ["light.salon"]
    complet = lancer(m.async_etat())
    assert "light.cuisine" in complet["lampes"] and len(complet["plan"]["creneaux"]) == 2


def test_les_reglages_se_gardent_et_la_case_ne_se_coche_pas_toute_seule(creer):
    m = creer(actif=False)
    cfg = lancer(m.async_enregistrer({"plage": {"fin": "22:00"}, "jours_avant": 5, "lampes": ["light.salon"]}))
    assert cfg["actif"] is False and cfg["plage"] == {"debut": "17:00", "fin": "22:00"}
    assert cfg["jours_avant"] == 5 and cfg["lampes"] == ["light.salon"]
    assert lancer(m.async_config()) == cfg, "ecrit dans la partie commune du magasin"
    lancer(m.async_enregistrer({}))
    assert lancer(m.async_config())["actif"] is False


def test_cocher_la_case_lance_le_plan_tout_de_suite(creer):
    m = creer(actif=False)
    lancer(m.async_enregistrer({"actif": True}))
    lancer(m.hass.vider())
    assert m.plan is not None and m._code == "active"


def test_changer_la_plage_refait_le_plan(creer):
    m = creer()
    evaluer(m, a(12))
    ancien = [dict(c) for c in creneaux(m)]
    lancer(m.async_enregistrer({"plage": {"debut": "20:00", "fin": "23:00"}}))
    lancer(m.hass.vider())
    assert all(ts(20) <= c["debut"] and c["fin"] <= ts(23) for c in creneaux(m))
    assert creneaux(m) != ancien


def test_un_reglage_qui_ne_change_pas_le_plan_le_laisse(creer):
    m = creer()
    evaluer(m, a(12))
    ancien = [dict(c) for c in creneaux(m)]
    lancer(m.async_enregistrer({}))
    lancer(m.hass.vider())
    assert creneaux(m) == ancien
    assert len([e for e in journal(m) if e["regle"] == "plan"]) == 1


# ═══ Un jour complet, de bout en bout ═════════════════════════════════════════

def test_une_soiree_de_vacances(creer):
    histo = {"light.salon": [(a(18, 50, 6), "on"), (a(21, 0, 6), "off")],
             "light.cuisine": [(a(18, 0, 6), "on"), (a(19, 15, 6), "off")],
             "light.chambre": [(a(22, 0, 6), "on"), (a(23, 0, 6), "off")]}
    m = creer(historique=histo)
    etats = {}
    quand = a(12)
    fin = a(23, 59)
    while quand < fin:
        evaluer(m, quand)
        for h in ("light.salon", "light.cuisine", "light.chambre", "light.veilleuse", "switch.lampe_protegee",
                  "light.sans_courant"):
            etats.setdefault(h, set()).add(etat_de(m, h))
        quand += timedelta(minutes=1)
    assert etats["light.salon"] == {"off", "on"} and etats["light.cuisine"] == {"off", "on"} and etats["light.chambre"] == {"off", "on"}
    for jamais in ("light.veilleuse", "switch.lampe_protegee", "light.sans_courant"):
        assert etats[jamais] == {"off"}, jamais
    for h in ("light.salon", "light.cuisine", "light.chambre"):
        assert etat_de(m, h) == "off", "tout est eteint a la fin de la plage"
    assert allumees(m) == eteintes(m) == ["light.chambre", "light.cuisine", "light.salon"]
    assert m.miennes == {} and m.regles.tenues("habitee") == {}
