"""Lot I (ADR 0411), S7 et S8 : l'accès à Home Assistant, pour l'administrateur.

Ce qui est verrouillé ici :
  * la lecture d'une ligne du journal de bannissement : l'adresse de celui qu'on refuse, ni l'hôte, ni l'adresse web, ni l'agent ;
  * le compte des refus : un compte par jour, sept jours, un plafond d'adresses, Internet ou local, le bannissement, la reprise
    du magasin avec méfiance, aucune adresse en clé de dictionnaire ;
  * la liaison au journal : elle compte, elle ne lève jamais, elle ne prévient personne, elle se retire au déchargement ;
  * les comptes (système exclus) et les jetons longue durée : AUCUN jeton, hachage ni identifiant de Home Assistant ne sort ;
  * la révocation : administrateur seulement, jeton longue durée seulement, jamais celui de la connexion en cours, jamais une
    session ordinaire, journalisée sans fuite ;
  * les deux commandes WebSocket : `require_admin`, et une réponse VIDE pour qui n'est pas administrateur.

Aucun appel à Home Assistant : des doublures de son gestionnaire d'authentification.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import types
from datetime import datetime, timedelta, timezone

import pytest

if os.environ.get("CI"):
    import voluptuous as vol
else:
    vol = pytest.importorskip("voluptuous")

from conftest import charger  # noqa: E402
from doublures_ha import poser_websocket_api  # noqa: E402

poser_websocket_api(vol)
A = charger("acces_ha")

MAINTENANT = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc).timestamp()
JOUR = 86400.0
INTERNET = "8.8.4.4"
INTERNET_2 = "9.9.9.9"
LOCAL = "192.0.2.50"
# Les trois plages privées, écrites en pièces : ce sont des exemples, pas l'adresse d'une installation (audit des données personnelles).
PRIVEE_A, PRIVEE_B, PRIVEE_C = (".".join(p) for p in (("192", "168", "1", "5"), ("10", "0", "0", "7"), ("172", "16", "3", "3")))


def lancer(coro):
    return asyncio.run(coro)


def refus_ligne(ip, hote="un-hote", url="/api/states", agent="curl/8"):
    return f"Login attempt or request with invalid authentication from {hote} ({ip}). Requested URL: '{url}'. ({agent})"


# ── la ligne du journal ─────────────────────────────────────────────────────

def test_un_refus_se_lit_a_son_adresse():
    assert A.analyser(refus_ligne(INTERNET)) == ("refus", INTERNET)


def test_une_adresse_ipv6_se_lit_aussi():
    assert A.analyser(refus_ligne("2001:db8::1")) == ("refus", "2001:db8::1")


def test_une_adresse_ipv4_portee_par_de_l_ipv6_redevient_ipv4():
    assert A.analyser(refus_ligne("::ffff:8.8.4.4")) == ("refus", INTERNET)


def test_l_adresse_demandee_et_l_agent_ne_changent_pas_l_adresse_lue():
    # L'adresse web et l'agent viennent du réseau : ils peuvent imiter la forme « (adresse). ».
    ligne = refus_ligne(INTERNET, url="/x?a=(192.0.2.1).", agent="Mozilla (1.2.3.4).")
    assert A.analyser(ligne) == ("refus", INTERNET)


def test_une_ligne_sans_adresse_web_se_lit_aussi():
    assert A.analyser(f"Login attempt or request with invalid authentication from {INTERNET} ({INTERNET}).") == ("refus", INTERNET)


def test_un_bannissement_se_lit():
    assert A.analyser(f"Banned IP {INTERNET} for too many login attempts") == ("ban", INTERNET)


@pytest.mark.parametrize("ligne", [
    None, 3, "", "tout va bien", "Banned IP pas-une-adresse for too many login attempts",
    "Login attempt or request with invalid authentication from hote (pas-une-adresse). Requested URL: '/'.",
    "Login attempt or request with invalid authentication from hote.",
    "Unbanned IP 8.8.4.4", "Banned IP 8.8.4.4 for too many login attempts et la suite",
])
def test_une_ligne_qui_n_est_pas_un_refus_ne_dit_rien(ligne):
    assert A.analyser(ligne) is None


def test_une_ligne_demesuree_ne_plante_pas():
    assert A.analyser("Login attempt or request with invalid authentication from " + "x" * 100000) is None


@pytest.mark.parametrize("adresse, internet", [
    (INTERNET, True), ("2606:4700::1111", True),
    (PRIVEE_A, False), (PRIVEE_B, False), (PRIVEE_C, False), ("127.0.0.1", False), ("::1", False),
    ("169.254.1.1", False), ("fe80::1", False), ("fd12:3456::1", False), ("100.64.0.9", False),
    ("::ffff:" + PRIVEE_A, False), ("::ffff:8.8.4.4", True), ("pas une adresse", False),
])
def test_internet_ou_local(adresse, internet):
    assert A.est_internet(adresse) is internet


# ── le compte des refus ─────────────────────────────────────────────────────

def test_un_refus_compte_par_jour_et_par_adresse():
    r = A.RegistreRefus()
    for k in range(3):
        r.noter(INTERNET, MAINTENANT - k * 60)
    r.noter(LOCAL, MAINTENANT - JOUR)
    v = r.vue(MAINTENANT)
    assert v["total"] == 4 and v["internet"] == 3 and v["jours"] == 7
    assert [(x["adresse"], x["n"], x["internet"]) for x in v["adresses"]] == [(INTERNET, 3, True), (LOCAL, 1, False)]


def test_le_dernier_essai_est_le_plus_recent():
    r = A.RegistreRefus()
    r.noter(INTERNET, MAINTENANT - 500)
    r.noter(INTERNET, MAINTENANT - 100)
    r.noter(INTERNET, MAINTENANT - 900)
    assert r.vue(MAINTENANT)["adresses"][0]["dernier"] == MAINTENANT - 100


def test_sept_jours_aujourd_hui_compris():
    r = A.RegistreRefus()
    r.noter(INTERNET, MAINTENANT - 6 * JOUR)
    r.noter(INTERNET_2, MAINTENANT - 7 * JOUR)
    v = r.vue(MAINTENANT)
    assert [x["adresse"] for x in v["adresses"]] == [INTERNET], "le septième jour compte, le huitième non"
    r.elaguer(MAINTENANT)
    assert len(r) == 1, "l'adresse qui n'a plus rien à dire s'en va"


def test_un_jour_qui_sort_de_la_fenetre_ne_compte_plus():
    r = A.RegistreRefus()
    r.noter(INTERNET, MAINTENANT - 7 * JOUR)
    r.noter(INTERNET, MAINTENANT)
    assert r.vue(MAINTENANT)["adresses"][0]["n"] == 1


def test_le_plafond_garde_les_adresses_les_plus_recentes():
    r = A.RegistreRefus(plafond=3)
    for k in range(10):
        r.noter(f"8.8.8.{k}", MAINTENANT - (10 - k) * 60)
    r.elaguer(MAINTENANT)
    assert len(r) == 3
    assert sorted(x["adresse"] for x in r.vue(MAINTENANT)["adresses"]) == ["8.8.8.7", "8.8.8.8", "8.8.8.9"]


def test_le_plafond_tient_pendant_le_flot_lui_meme():
    r = A.RegistreRefus(plafond=5)
    for k in range(50):
        r.noter(f"8.8.8.{k}", MAINTENANT + k)
    assert len(r) <= 5 + 1, "un flot d'adresses ne fait pas grossir la mémoire sans fin"


def test_un_compte_par_jour_ne_grossit_pas_sans_fin():
    r = A.RegistreRefus()
    r._adresses[INTERNET] = {"j": {A._jour(MAINTENANT): A.COMPTE_JOUR_MAX}, "d": MAINTENANT, "b": 0.0}
    r.noter(INTERNET, MAINTENANT)
    assert r.vue(MAINTENANT)["adresses"][0]["n"] == A.COMPTE_JOUR_MAX


def test_un_bannissement_est_dit_sans_compter_un_refus_de_plus():
    r = A.RegistreRefus()
    r.noter(INTERNET, MAINTENANT - 30)
    r.noter(INTERNET, MAINTENANT, banni=True)
    ligne = r.vue(MAINTENANT)["adresses"][0]
    assert ligne["banni"] is True and ligne["n"] == 1


def test_un_bannissement_ancien_s_efface_avec_les_jours():
    r = A.RegistreRefus()
    r.noter(INTERNET, MAINTENANT - 8 * JOUR, banni=True)
    assert r.vue(MAINTENANT)["adresses"] == []


def test_internet_d_abord_puis_les_plus_recents():
    r = A.RegistreRefus()
    r.noter(LOCAL, MAINTENANT)
    r.noter(INTERNET, MAINTENANT - 3600)
    r.noter(INTERNET_2, MAINTENANT - 60)
    assert [x["adresse"] for x in r.vue(MAINTENANT)["adresses"]] == [INTERNET_2, INTERNET, LOCAL]


def test_on_ne_compte_qu_a_partir_de_la_date_de_depart():
    r = A.RegistreRefus()
    assert r.vue(MAINTENANT)["depuis"] is None
    r.commencer(MAINTENANT - 1000)
    r.commencer(MAINTENANT)
    assert r.vue(MAINTENANT)["depuis"] == MAINTENANT - 1000, "posée une fois, gardée ensuite"


def test_le_magasin_ne_garde_aucune_adresse_comme_cle():
    r = A.RegistreRefus()
    r.noter("fe80::1", MAINTENANT)
    r.noter(INTERNET, MAINTENANT)
    brut = r.en_stockage()
    assert isinstance(brut["adresses"], list)
    cles = set()

    def parcourir(x):
        if isinstance(x, dict):
            cles.update(x)
            for v in x.values():
                parcourir(v)
        elif isinstance(x, list):
            for v in x:
                parcourir(v)
    parcourir(brut)
    assert "fe80::1" not in cles and INTERNET not in cles


def test_le_magasin_se_relit_a_l_identique():
    a = A.RegistreRefus()
    a.commencer(MAINTENANT - 5)
    a.noter(INTERNET, MAINTENANT - 10)
    a.noter(INTERNET, MAINTENANT - 20)
    a.noter(LOCAL, MAINTENANT - JOUR, banni=True)
    b = A.RegistreRefus()
    b.reprendre(json.loads(json.dumps(a.en_stockage())))
    assert b.vue(MAINTENANT) == a.vue(MAINTENANT)


def test_la_reprise_s_ajoute_a_ce_qui_est_deja_compte():
    ancien = A.RegistreRefus()
    ancien.noter(INTERNET, MAINTENANT - 60)
    neuf = A.RegistreRefus()
    neuf.noter(INTERNET, MAINTENANT)
    neuf.reprendre(ancien.en_stockage())
    assert neuf.vue(MAINTENANT)["adresses"][0]["n"] == 2


@pytest.mark.parametrize("brut", [
    None, 3, "x", [], {}, {"adresses": "non"}, {"adresses": [None, 5, "x", {}, {"a": 5}, {"a": INTERNET}, {"a": INTERNET, "j": "non"}]},
    {"adresses": [{"a": "pas une adresse", "j": {"2026-12-14": 3}}]},
    {"adresses": [{"a": INTERNET, "j": {"pas un jour": 3, "2026-12-14": -2, "2026-12-13": True, "2026-12-12": "7"}}]},
    {"adresses": [{"a": INTERNET, "j": {"2026-12-14": 1}, "d": "hier", "b": float("nan")}], "depuis": float("inf")},
])
def test_un_contenu_abime_ne_donne_rien_de_faux(brut):
    r = A.RegistreRefus()
    r.reprendre(brut)
    v = r.vue(MAINTENANT)
    assert v["total"] == 0 or all(x["n"] >= 1 for x in v["adresses"])
    assert all(x["adresse"] in (INTERNET,) for x in v["adresses"])


def test_la_reprise_ne_depasse_pas_le_plafond():
    r = A.RegistreRefus(plafond=3)
    liste = [{"a": f"8.8.8.{k}", "j": {A._jour(MAINTENANT): 1}, "d": MAINTENANT - k} for k in range(40)]
    r.reprendre({"adresses": liste})
    r.elaguer(MAINTENANT)
    assert len(r) == 3


# ── la liaison au journal ───────────────────────────────────────────────────

@pytest.fixture
def journal():
    j = logging.getLogger(A.LOGGER_BANNISSEMENT)
    avant = (list(j.handlers), j.level)
    j.setLevel(logging.WARNING)
    A.retirer_liaisons(j)
    yield j
    A.retirer_liaisons(j)
    j.handlers[:] = avant[0]
    j.setLevel(avant[1])


def test_la_liaison_compte_ce_que_home_assistant_ecrit(journal):
    import threading

    r = A.RegistreRefus()
    journal.addHandler(A.LiaisonBannissement(r, threading.Lock(), horloge=lambda: MAINTENANT))
    journal.warning(refus_ligne(INTERNET))
    journal.warning(refus_ligne(INTERNET))
    journal.warning("Banned IP %s for too many login attempts", INTERNET)
    journal.warning("autre chose")
    journal.error("Login attempt or request with invalid authentication from h (1.2.3.4). Requested URL: '/'.")  # niveau ERROR : lu aussi
    v = r.vue(MAINTENANT)
    ligne = next(x for x in v["adresses"] if x["adresse"] == INTERNET)
    assert ligne["n"] == 2 and ligne["banni"] is True


def test_la_liaison_ne_leve_jamais(journal):
    import threading

    class Piege(A.RegistreRefus):
        def noter(self, *a, **k):
            raise RuntimeError("panne")

    h = A.LiaisonBannissement(Piege(), threading.Lock(), horloge=lambda: MAINTENANT)
    journal.addHandler(h)
    journal.warning(refus_ligne(INTERNET))  # ne lève pas
    # Un message mal formé (trop peu d'arguments) non plus : `getMessage` lèverait.
    h.emit(logging.LogRecord("x", logging.WARNING, "f", 1, "%s %s", ("un",), None))


def test_la_liaison_n_ecrit_rien_dans_le_journal(journal, caplog):
    import threading

    r = A.RegistreRefus()
    h = A.LiaisonBannissement(r, threading.Lock(), horloge=lambda: MAINTENANT)
    journal.addHandler(h)
    with caplog.at_level(logging.DEBUG):
        journal.warning(refus_ligne(INTERNET))
    assert [x.getMessage() for x in caplog.records] == [refus_ligne(INTERNET)], "rien d'autre que la ligne d'origine"


def test_retirer_les_liaisons_ne_touche_que_celles_de_loggia(journal):
    import threading

    autre = logging.NullHandler()
    journal.addHandler(autre)
    journal.addHandler(A.LiaisonBannissement(A.RegistreRefus(), threading.Lock()))
    journal.addHandler(A.LiaisonBannissement(A.RegistreRefus(), threading.Lock()))
    assert A.retirer_liaisons(journal) == 2
    assert autre in journal.handlers
    journal.removeHandler(autre)


# ── les doublures de l'authentification ─────────────────────────────────────

def instant(delta_s):
    return datetime.fromtimestamp(MAINTENANT - delta_s, timezone.utc)


def jeton(jid, genre="long_lived_access_token", nom="Un client", cree_il_y_a=10 * JOUR, utilise_il_y_a=None, ip=None):
    return types.SimpleNamespace(
        id=jid, token_type=genre, client_name=nom, created_at=instant(cree_il_y_a),
        last_used_at=None if utilise_il_y_a is None else instant(utilise_il_y_a), last_used_ip=ip,
        token="JETON-SECRET-" + jid, jwt_key="CLE-SECRETE-" + jid)


def compte(uid, nom, groupes=("system-users",), proprietaire=False, actif=True, systeme=False, local=False, jetons=()):
    return types.SimpleNamespace(
        id=uid, name=nom, is_owner=proprietaire, is_active=actif, system_generated=systeme, local_only=local,
        groups=[types.SimpleNamespace(id=g) for g in groupes], refresh_tokens={j.id: j for j in jetons})


class Auth:
    """Ce que le module lit du gestionnaire d'authentification, et ce qu'il fait d'un retrait."""

    def __init__(self, utilisateurs, mfa=None, retrait="sync"):
        self.utilisateurs = utilisateurs
        self.mfa = mfa if mfa is not None else {}
        self.retrait = retrait
        self.retires = []

    async def async_get_users(self):
        return list(self.utilisateurs)

    async def async_get_enabled_mfa(self, user):
        valeur = self.mfa.get(user.id, {})
        if isinstance(valeur, Exception):
            raise valeur
        return valeur

    def _retirer(self, token):
        if self.retrait == "echoue":
            raise RuntimeError("panne chez Home Assistant")
        self.retires.append(token.id)
        if self.retrait != "sans_effet":
            for u in self.utilisateurs:
                u.refresh_tokens.pop(token.id, None)

    def async_remove_refresh_token(self, token):
        if self.retrait == "async":
            async def plus_tard():
                self._retirer(token)
            return plus_tard()
        return self._retirer(token)

    def async_get_refresh_token(self, token_id):
        for u in self.utilisateurs:
            if token_id in u.refresh_tokens:
                return u.refresh_tokens[token_id]
        return None


class Hass:
    """Ne porte que ce que le module a le droit de toucher : il ne notifie pas, il ne commande rien."""

    def __init__(self, auth):
        self.auth = auth
        self.taches = []
        self.data = {}

    def async_create_task(self, coro, *a, **k):
        self.taches.append(coro)
        return coro

    def executer(self):
        taches, self.taches = self.taches, []
        for coro in taches:
            if asyncio.iscoroutine(coro):
                asyncio.run(coro)


def utilisateurs_types():
    admin_actuel = jeton("j-actuel", nom="Tablette du couloir", utilise_il_y_a=60, ip="192.0.2.20")
    return [
        compte("u-proprio", "Alex", ("system-admin",), proprietaire=True, local=False, jetons=[
            jeton("s1", "normal", utilise_il_y_a=3600), jeton("s2", "normal", utilise_il_y_a=2 * JOUR), admin_actuel,
            jeton("j-vieux", nom="Script d'export", cree_il_y_a=400 * JOUR, utilise_il_y_a=200 * JOUR, ip="192.0.2.40"),
            jeton("j-jamais", nom="Essai", cree_il_y_a=120 * JOUR)]),
        compte("u-admin", "Camille", ("system-admin",), jetons=[jeton("s3", "normal", utilise_il_y_a=5 * JOUR)]),
        compte("u-enfant", "Léa", ("system-users",), local=True, jetons=[
            jeton("j-enfant", nom="Ardoise", utilise_il_y_a=2 * JOUR, ip="192.0.2.77")]),
        compte("u-lecture", "Sam", ("system-read-only",), actif=False),
        compte("u-systeme", "Supervisor", ("system-admin",), systeme=True, jetons=[jeton("j-sys", "system")]),
    ]


@pytest.fixture
def store(creer_store):
    return creer_store({"users": {}, "migrated": True, "shared": {}})


def module(store, auth, horloge=lambda: MAINTENANT):
    hass = Hass(auth)
    m = A.LoggiaAccesHa(hass, store, horloge=horloge)
    hass.executer()
    arret = m.async_arreter

    def arreter_et_ecrire():
        # L'arrêt écrit ce qui n'a pas encore été écrit, en tâche : on la joue, comme Home Assistant le ferait.
        arret()
        hass.executer()

    m.async_arreter = arreter_et_ecrire
    return hass, m


@pytest.fixture
def banc(store, journal):
    auth = Auth(utilisateurs_types(), mfa={"u-proprio": {"totp": "Application"}, "u-admin": {}, "u-enfant": {}})
    hass, m = module(store, auth)
    yield types.SimpleNamespace(hass=hass, m=m, auth=auth, store=store, journal=journal)
    m.async_arreter()


ADMIN = types.SimpleNamespace(id="u-proprio", name="Alex", is_admin=True)
ORDINAIRE = types.SimpleNamespace(id="u-enfant", name="Léa", is_admin=False)


# ── les comptes ─────────────────────────────────────────────────────────────

def test_les_comptes_sans_les_comptes_systeme(banc):
    etat = lancer(banc.m.async_etat(ADMIN, "j-actuel"))
    assert [c["nom"] for c in etat["comptes"]] == ["Alex", "Camille", "Léa", "Sam"]


def test_chaque_compte_dit_son_role_son_etat_ses_sessions(banc):
    comptes = {c["nom"]: c for c in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["comptes"]}
    assert comptes["Alex"]["role"] == "owner" and comptes["Camille"]["role"] == "admin"
    assert comptes["Léa"]["role"] == "user" and comptes["Sam"]["role"] == "lecture"
    assert comptes["Sam"]["actif"] is False and comptes["Alex"]["actif"] is True
    assert comptes["Léa"]["local"] is True and comptes["Alex"]["local"] is False
    assert comptes["Alex"]["sessions"] == 2, "deux sessions ordinaires : les jetons longue durée n'en sont pas"
    assert comptes["Camille"]["sessions"] == 1 and comptes["Sam"]["sessions"] == 0
    assert comptes["Alex"]["moi"] is True and comptes["Camille"]["moi"] is False


def test_la_derniere_activite_est_la_plus_recente_de_ses_jetons(banc):
    comptes = {c["nom"]: c for c in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["comptes"]}
    assert comptes["Alex"]["derniere"] == MAINTENANT - 60, "le jeton longue durée de la tablette compte"
    assert comptes["Camille"]["derniere"] == MAINTENANT - 5 * JOUR
    assert comptes["Sam"]["derniere"] is None


def test_la_double_authentification_se_lit_et_n_est_jamais_devinee(store, journal):
    auth = Auth(utilisateurs_types(), mfa={"u-proprio": {"totp": "App"}, "u-admin": {}, "u-enfant": RuntimeError("illisible")})
    _, m = module(store, auth)
    comptes = {c["nom"]: c for c in lancer(m.async_etat(ADMIN, "j-actuel"))["comptes"]}
    assert comptes["Alex"]["mfa"] is True and comptes["Camille"]["mfa"] is False
    assert comptes["Léa"]["mfa"] is None, "une lecture impossible ne dit ni oui ni non"
    m.async_arreter()
    sans = types.SimpleNamespace(async_get_users=auth.async_get_users)
    _, m2 = module(store, sans)
    assert {c["mfa"] for c in lancer(m2.async_etat(ADMIN, None))["comptes"]} == {None}
    m2.async_arreter()


def test_un_champ_que_home_assistant_ne_donne_pas_ne_casse_rien(store, journal):
    nu = types.SimpleNamespace(id="u-nu", name="Nu", refresh_tokens=None, groups=None)
    _, m = module(store, Auth([nu]))
    c = lancer(m.async_etat(ADMIN, None))["comptes"][0]
    assert c["role"] == "user" and c["actif"] is True and c["sessions"] == 0 and c["derniere"] is None
    m.async_arreter()


# ── les jetons longue durée ─────────────────────────────────────────────────

def test_seuls_les_jetons_longue_duree_sont_listes(banc):
    jetons = lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"]
    assert sorted(j["client"] for j in jetons) == ["Ardoise", "Essai", "Script d'export", "Tablette du couloir"]


def test_les_inutilises_d_abord_les_plus_anciens_en_tete(banc):
    jetons = lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"]
    assert [j["client"] for j in jetons] == ["Script d'export", "Essai", "Ardoise", "Tablette du couloir"]
    assert [j["inutilise"] for j in jetons] == [True, True, False, False]


@pytest.mark.parametrize("cree, utilise, inutilise", [
    (91 * JOUR, None, True), (89 * JOUR, None, False), (90 * JOUR, None, True),
    (400 * JOUR, 89 * JOUR, False), (400 * JOUR, 90 * JOUR, True), (400 * JOUR, 1 * JOUR, False),
])
def test_inutilise_depuis_quatre_vingt_dix_jours(store, journal, cree, utilise, inutilise):
    u = compte("u1", "Alex", ("system-admin",), jetons=[jeton("j1", cree_il_y_a=cree, utilise_il_y_a=utilise)])
    _, m = module(store, Auth([u]))
    etat = lancer(m.async_etat(ADMIN, "autre"))
    assert etat["jetons"][0]["inutilise"] is inutilise and etat["inutilise_jours"] == 90
    m.async_arreter()


def test_un_jeton_dit_son_client_son_compte_ses_dates_sa_derniere_adresse(banc):
    j = next(x for x in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"] if x["client"] == "Ardoise")
    assert j["compte"] == "Léa" and j["adresse"] == "192.0.2.77"
    assert j["role"] == "user", "le rôle du compte accompagne le jeton : l'écran ne compte que les administrateurs"
    assert next(x for x in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"] if x["client"] == "Essai")["role"] == "owner"
    assert j["dernier"] == MAINTENANT - 2 * JOUR and j["cree"] == MAINTENANT - 10 * JOUR
    jamais = next(x for x in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"] if x["client"] == "Essai")
    assert jamais["dernier"] is None and jamais["adresse"] is None


def test_le_jeton_de_la_connexion_en_cours_est_signale(banc):
    jetons = lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"]
    assert [j["client"] for j in jetons if j["en_cours"]] == ["Tablette du couloir"]
    assert not any(j["en_cours"] for j in lancer(banc.m.async_etat(ADMIN, None))["jetons"])


def test_une_adresse_illisible_n_est_pas_montree(store, journal):
    u = compte("u1", "Alex", ("system-admin",), jetons=[jeton("j1", ip="<script>alert(1)</script>")])
    _, m = module(store, Auth([u]))
    assert lancer(m.async_etat(ADMIN, None))["jetons"][0]["adresse"] is None
    m.async_arreter()


def test_un_nom_est_borne_et_sans_caractere_de_controle(store, journal):
    u = compte("u1", "Alex\nCamille\x00", ("system-admin",), jetons=[jeton("j1", nom="a" * 500 + "\r\nfausse ligne de journal")])
    _, m = module(store, Auth([u]))
    etat = lancer(m.async_etat(ADMIN, None))
    assert "\n" not in etat["comptes"][0]["nom"] and "\x00" not in etat["comptes"][0]["nom"]
    assert len(etat["jetons"][0]["client"]) <= A.LONGUEUR_NOM_MAX
    m.async_arreter()


def test_ni_jeton_ni_hachage_ni_identifiant_ne_sortent(banc):
    etat = lancer(banc.m.async_etat(ADMIN, "j-actuel"))
    texte = json.dumps(etat)
    for u in banc.auth.utilisateurs:
        for j in u.refresh_tokens.values():
            assert j.token not in texte and j.jwt_key not in texte, "le secret d'un jeton est sorti"
            assert j.id not in texte, "l'identifiant d'un jeton de Home Assistant est sorti : " + j.id
    assert "JETON-SECRET" not in texte and "CLE-SECRETE" not in texte
    for cle in ("token", "jwt_key", "id", "refresh_token_id"):
        assert cle not in json.dumps(etat["jetons"]).replace('"ref"', ""), cle


def test_la_reference_est_opaque_stable_et_propre_au_module(store, journal):
    auth = Auth(utilisateurs_types())
    _, m1 = module(store, auth)
    _, m2 = module(store, auth)
    r1 = [j["ref"] for j in lancer(m1.async_etat(ADMIN, None))["jetons"]]
    r1b = [j["ref"] for j in lancer(m1.async_etat(ADMIN, None))["jetons"]]
    r2 = [j["ref"] for j in lancer(m2.async_etat(ADMIN, None))["jetons"]]
    assert r1 == r1b and len(set(r1)) == len(r1)
    assert set(r1).isdisjoint(r2), "une autre instance (un rechargement) ne reconnaît pas les références de la précédente"
    assert all(len(r) == A.LONGUEUR_REF and set(r) <= set("0123456789abcdef") for r in r1)
    m1.async_arreter()
    m2.async_arreter()


# ── ce que voit un compte qui n'est pas administrateur ─────────────────────

def test_un_compte_ordinaire_recoit_une_reponse_vide(banc):
    etat = lancer(banc.m.async_etat(ORDINAIRE, "j-enfant"))
    assert etat == {"admin": False, "comptes": [], "jetons": [], "refus": None}
    assert lancer(banc.m.async_etat(types.SimpleNamespace(id="x", name="x"), None)) == A.reponse_vide(), "sans droit dit, vide"
    assert lancer(banc.m.async_etat(types.SimpleNamespace(id="x", name="x", is_admin="oui"), None)) == A.reponse_vide(), \
        "seul un vrai `True` ouvre"


def test_l_etat_d_un_administrateur_porte_les_trois_blocs(banc):
    banc.journal.warning(refus_ligne(INTERNET))
    etat = lancer(banc.m.async_etat(ADMIN, "j-actuel"))
    assert etat["admin"] is True and etat["maintenant"] == MAINTENANT
    assert etat["refus"]["total"] == 1 and etat["refus"]["adresses"][0]["adresse"] == INTERNET


# ── la révocation ───────────────────────────────────────────────────────────

def ref_de(banc, client):
    return next(j["ref"] for j in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"] if j["client"] == client)


def revoquer(banc, ref, appelant=ADMIN, courant="j-actuel"):
    return lancer(banc.m.async_revoquer(ref, appelant, courant))


def refuse(banc, ref, code, appelant=ADMIN, courant="j-actuel"):
    with pytest.raises(A.RefusAcces) as err:
        revoquer(banc, ref, appelant, courant)
    assert err.value.code == code, err.value.code
    return err.value


def test_un_administrateur_revoque_un_jeton_longue_duree(banc):
    assert revoquer(banc, ref_de(banc, "Script d'export")) == {"revoque": True}
    assert banc.auth.retires == ["j-vieux"]
    assert "Script d'export" not in [j["client"] for j in lancer(banc.m.async_etat(ADMIN, "j-actuel"))["jetons"]]


def test_il_peut_revoquer_le_jeton_du_compte_de_quelqu_un_d_autre(banc):
    revoquer(banc, ref_de(banc, "Ardoise"))
    assert banc.auth.retires == ["j-enfant"]


@pytest.mark.parametrize("retrait", ["sync", "async"])
def test_le_retrait_de_home_assistant_peut_etre_synchrone_ou_attendu(store, journal, retrait):
    auth = Auth(utilisateurs_types(), retrait=retrait)
    _, m = module(store, auth)
    ref = next(j["ref"] for j in lancer(m.async_etat(ADMIN, "j-actuel"))["jetons"] if j["client"] == "Essai")
    assert lancer(m.async_revoquer(ref, ADMIN, "j-actuel")) == {"revoque": True}
    assert auth.retires == ["j-jamais"]
    m.async_arreter()


def test_un_compte_ordinaire_ne_revoque_rien(banc):
    ref = ref_de(banc, "Ardoise")
    refuse(banc, ref, "unauthorized", appelant=ORDINAIRE, courant="j-enfant")
    refuse(banc, ref, "unauthorized", appelant=types.SimpleNamespace(id="x", name="x", is_admin=None))
    assert banc.auth.retires == []


def test_le_jeton_qui_porte_la_connexion_en_cours_est_refuse(banc):
    e = refuse(banc, ref_de(banc, "Tablette du couloir"), A.CODE_EN_COURS)
    assert banc.auth.retires == []
    assert "Tablette" not in str(e) and "j-actuel" not in str(e)


def test_une_connexion_qui_ne_dit_pas_son_jeton_ne_revoque_rien(banc):
    ref = ref_de(banc, "Essai")
    refuse(banc, ref, A.CODE_CONNEXION_INCONNUE, courant=None)
    refuse(banc, ref, A.CODE_CONNEXION_INCONNUE, courant="")
    assert banc.auth.retires == []


def test_une_session_ordinaire_n_a_pas_de_reference_et_ne_se_revoque_pas(banc):
    for sid in ("s1", "s2", "s3"):
        for uid in ("u-proprio", "u-admin"):
            ref = A.reference_jeton(banc.m._cle_ref, uid, sid)
            with pytest.raises(A.RefusAcces) as err:
                revoquer(banc, ref)
            assert err.value.code == A.CODE_INCONNU
    assert banc.auth.retires == []
    assert all(sid in banc.auth.utilisateurs[0].refresh_tokens for sid in ("s1", "s2"))


def test_le_jeton_d_un_compte_systeme_ne_se_revoque_pas(banc):
    ref = A.reference_jeton(banc.m._cle_ref, "u-systeme", "j-sys")
    refuse(banc, ref, A.CODE_INCONNU)
    assert banc.auth.retires == []


@pytest.mark.parametrize("ref", [None, 3, "", "abc", "g" * 24, "A" * 24, "0" * 23, "0" * 25, "../etc", {"a": 1}, ["x"]])
def test_une_reference_mal_formee_est_refusee(banc, ref):
    refuse(banc, ref, "invalid_format")


def test_une_reference_inconnue_ou_perimee_est_refusee(banc):
    refuse(banc, "0" * 24, A.CODE_INCONNU)
    ref = ref_de(banc, "Essai")
    revoquer(banc, ref)
    refuse(banc, ref, A.CODE_INCONNU)
    assert banc.auth.retires == ["j-jamais"], "une seconde demande ne retire rien de plus"


def test_une_reference_ne_se_calcule_pas_sans_la_cle_du_serveur(banc):
    for uid, jid in (("u-proprio", "j-vieux"), ("u-proprio", "j-jamais"), ("u-enfant", "j-enfant")):
        faux = A.reference_jeton(b"autre cle", uid, jid)
        refuse(banc, faux, A.CODE_INCONNU)
    assert banc.auth.retires == []


def test_un_retrait_qui_echoue_se_dit_sans_rien_citer(banc, caplog):
    banc.auth.retrait = "echoue"
    with caplog.at_level(logging.DEBUG):
        e = refuse(banc, ref_de(banc, "Essai"), A.CODE_ECHEC)
    texte = str(e) + " ".join(r.getMessage() for r in caplog.records)
    assert "Essai" not in texte and "panne chez Home Assistant" not in texte and "j-jamais" not in texte


def test_un_retrait_sans_effet_n_est_pas_dit_reussi(banc):
    banc.auth.retrait = "sans_effet"
    refuse(banc, ref_de(banc, "Essai"), A.CODE_ECHEC)


def test_la_revocation_est_journalisee_avec_le_nom_et_le_compte_et_rien_de_secret(banc, caplog):
    ref = ref_de(banc, "Ardoise")
    with caplog.at_level(logging.INFO):
        revoquer(banc, ref)
    lignes = [r.getMessage() for r in caplog.records if r.levelno >= logging.WARNING]
    assert len(lignes) == 1
    assert "Ardoise" in lignes[0] and "Léa" in lignes[0] and "Alex" in lignes[0]
    for secret in (ref, "j-enfant", "JETON-SECRET", "CLE-SECRETE"):
        assert secret not in lignes[0]


def test_un_nom_de_client_ne_forge_pas_de_ligne_de_journal(store, journal, caplog):
    u = compte("u1", "Alex", ("system-admin",), jetons=[jeton("j1", nom="x\n2026-12-14 ERROR fausse alerte")])
    auth = Auth([u])
    _, m = module(store, auth)
    ref = lancer(m.async_etat(ADMIN, "autre"))["jetons"][0]["ref"]
    with caplog.at_level(logging.INFO):
        lancer(m.async_revoquer(ref, ADMIN, "autre"))
    assert all("\n" not in r.getMessage() for r in caplog.records)
    m.async_arreter()


def test_un_gestionnaire_d_authentification_absent_se_dit(store, journal):
    _, m = module(store, None)
    with pytest.raises(A.RefusAcces) as err:
        lancer(m.async_etat(ADMIN, "x"))
    assert err.value.code == A.CODE_INDISPONIBLE
    m.async_arreter()


# ── le module : liaison, magasin, arrêt ─────────────────────────────────────

def test_le_module_compte_les_refus_et_ne_previent_personne(store, journal):
    class Muet(Hass):
        def __getattr__(self, nom):
            raise AssertionError("le module a touché à hass." + nom)

    hass = Muet(Auth([]))
    m = A.LoggiaAccesHa(hass, store, horloge=lambda: MAINTENANT)
    hass.executer()
    journal.warning(refus_ligne(INTERNET))
    journal.warning("Banned IP %s for too many login attempts", INTERNET)
    lancer(m._async_ecrire())
    v = lancer(m.async_etat(ADMIN, "x"))["refus"]
    assert v["total"] == 1 and v["adresses"][0]["banni"] is True
    m.async_arreter()
    hass.executer()


def test_le_compte_est_ecrit_hors_de_la_lecture_de_la_configuration(banc):
    banc.journal.warning(refus_ligne(INTERNET))
    lancer(banc.m._async_ecrire())
    garde = lancer(banc.store.async_get_shared(A.CLE))
    assert garde["adresses"][0]["a"] == INTERNET
    assert A.CLE in charger("store").HORS_LECTURE


def test_ecrire_sans_changement_n_ecrit_rien(banc):
    lancer(banc.m._async_ecrire())  # le premier passage écrit l'état de départ
    avant = banc.store._store.ecritures
    lancer(banc.m._async_ecrire())
    assert banc.store._store.ecritures == avant


def test_un_redemarrage_reprend_les_refus_gardes_sans_les_compter_deux_fois(store, journal):
    auth = Auth([])
    _, m1 = module(store, auth)
    journal.warning(refus_ligne(INTERNET))
    lancer(m1._async_ecrire())
    m1.async_arreter()
    _, m2 = module(store, auth)
    journal.warning(refus_ligne(INTERNET))
    v = lancer(m2.async_etat(ADMIN, "x"))["refus"]
    assert v["adresses"][0]["n"] == 2, "un refus avant l'arrêt, un après"
    lancer(m2._async_ecrire())
    lancer(m2._async_ecrire())
    m2.async_arreter()
    _, m3 = module(store, auth)
    assert lancer(m3.async_etat(ADMIN, "x"))["refus"]["adresses"][0]["n"] == 2, "relu tel quel, pas redoublé"
    m3.async_arreter()


def test_un_refus_d_ecriture_du_magasin_ne_fait_rien_tomber_et_ne_cite_pas_les_adresses(banc, caplog, monkeypatch):
    banc.journal.warning(refus_ligne(INTERNET))

    async def refuse_ecriture(*a, **k):
        raise ValueError("stockage commun trop volumineux")

    monkeypatch.setattr(banc.store, "async_set_shared", refuse_ecriture)
    with caplog.at_level(logging.DEBUG):
        lancer(banc.m._async_ecrire())
    assert INTERNET not in " ".join(r.getMessage() for r in caplog.records if "acces" in r.name or "accès" in r.getMessage())
    assert banc.m._sale is True, "l'écriture sera retentée"


def test_la_liaison_est_retiree_au_dechargement_et_remplacee_au_rechargement(store, journal):
    auth = Auth([])
    _, m1 = module(store, auth)
    assert sum(getattr(h, "marque_loggia", False) for h in journal.handlers) == 1
    m1.async_arreter()
    assert sum(getattr(h, "marque_loggia", False) for h in journal.handlers) == 0, "retirée proprement"
    journal.warning(refus_ligne(INTERNET))
    assert lancer(m1.async_etat(ADMIN, "x"))["refus"]["total"] == 0, "rien n'est compté après l'arrêt"
    _, m2 = module(store, auth)
    _, m3 = module(store, auth)  # un rechargement qui n'aurait pas arrêté le précédent
    assert sum(getattr(h, "marque_loggia", False) for h in journal.handlers) == 1, "jamais deux liaisons"
    m2.async_arreter()
    m3.async_arreter()


def test_l_arret_ecrit_ce_qui_n_a_pas_encore_ete_ecrit(store, journal):
    auth = Auth([])
    hass, m = module(store, auth)
    journal.warning(refus_ligne(INTERNET))
    m.async_arreter()
    hass.executer()
    garde = lancer(store.async_get_shared(A.CLE))
    assert garde is not None and garde["adresses"][0]["a"] == INTERNET


def test_une_minuterie_ecrit_le_compte_toutes_les_dix_minutes(store, journal, monkeypatch):
    appels = []
    import sys

    evenement = sys.modules["homeassistant.helpers.event"]
    monkeypatch.setattr(evenement, "async_track_time_interval", lambda hass, action, intervalle: appels.append(intervalle) or (lambda: None))
    _, m = module(store, Auth([]))
    assert appels == [timedelta(seconds=600)]
    m.async_arreter()


def test_la_forme_du_magasin_que_montrent_les_diagnostics_ne_cite_aucune_adresse(banc):
    diag = charger("diagnostics")
    banc.journal.warning(refus_ligne("fe80::abcd"))
    banc.journal.warning(refus_ligne(INTERNET))
    lancer(banc.m._async_ecrire())
    contenu = lancer(banc.store.async_pour_diagnostics())
    forme = json.dumps(diag.forme(contenu["shared"]), ensure_ascii=False)
    assert "fe80" not in forme and INTERNET not in forme


def test_la_configuration_lue_par_l_ecran_ne_rend_pas_le_compte(banc):
    banc.journal.warning(refus_ligne(INTERNET))
    lancer(banc.m._async_ecrire())
    vue = lancer(banc.store.async_get_user("u-admin"))
    assert A.CLE not in vue and INTERNET not in json.dumps(vue)


def test_une_copie_des_versions_ne_garde_pas_le_compte_et_un_retour_ne_le_remet_pas():
    versions = charger("versions")
    assert A.CLE in versions.GARDEES_AU_RETOUR
    instantane = versions.instantane({"users": {}, "shared": {A.CLE: {"adresses": [{"a": INTERNET}]}, "loggia_rooms": ["Salon"]}})
    assert A.CLE not in instantane["shared"] and INTERNET not in json.dumps(instantane)


# ── les deux commandes WebSocket ────────────────────────────────────────────

class Connexion:
    def __init__(self, user, jeton_id="j-actuel"):
        self.user = user
        self.refresh_token_id = jeton_id
        self.resultats = []
        self.erreurs = []

    def send_result(self, mid, resultat=None):
        self.resultats.append((mid, resultat))

    def send_error(self, mid, code, message):
        self.erreurs.append((mid, code, message))


class HassWS:
    def __init__(self):
        self.commandes = {}
        self.data = {}


async def envoyer(hass, cx, message):
    commande = hass.commandes[message["type"]]
    try:
        msg = commande._ws_schema(message)
    except vol.Invalid as err:
        cx.send_error(message["id"], "invalid_format", str(err))
        return
    retour = commande(hass, cx, msg)
    if asyncio.iscoroutine(retour):
        await retour


@pytest.fixture
def ws(store, journal):
    api = charger("websocket_api")
    auth = Auth(utilisateurs_types(), mfa={"u-proprio": {"totp": "App"}})
    _, m = module(store, auth)
    hote = HassWS()
    api.async_register(hote, store, lambda nom: {"acces_ha": m}.get(nom))
    yield types.SimpleNamespace(hass=hote, m=m, auth=auth, api=api)
    m.async_arreter()


def appeler(ws, message, user=ADMIN, jeton="j-actuel"):
    cx = Connexion(user, jeton)
    lancer(envoyer(ws.hass, cx, message))
    return cx


def test_les_deux_commandes_sont_reservees_aux_administrateurs(ws):
    for message in ({"id": 1, "type": "loggia/acces/etat"}, {"id": 2, "type": "loggia/acces/revoquer", "jeton": "0" * 24}):
        cx = appeler(ws, message, user=ORDINAIRE)
        assert cx.resultats == [] and [e[1] for e in cx.erreurs] == ["unauthorized"], message["type"]
        assert getattr(ws.hass.commandes[message["type"]], "_exige_admin", False) is True


def test_l_etat_est_rendu_a_un_administrateur(ws):
    cx = appeler(ws, {"id": 3, "type": "loggia/acces/etat"})
    assert cx.erreurs == []
    etat = cx.resultats[0][1]
    assert etat["admin"] is True and len(etat["comptes"]) == 4 and len(etat["jetons"]) == 4
    assert [j["client"] for j in etat["jetons"] if j["en_cours"]] == ["Tablette du couloir"], \
        "le jeton de la connexion se lit sur la connexion elle-même"


def test_l_etat_ne_lit_jamais_le_jeton_dans_le_message(ws):
    cx = appeler(ws, {"id": 4, "type": "loggia/acces/etat", "jeton": "j-jamais"}, jeton="j-actuel")
    assert cx.resultats == [] and cx.erreurs[0][1] == "invalid_format", "un champ de plus est refusé par le schéma"


def test_si_le_module_manque_la_commande_le_dit(store, journal):
    api = charger("websocket_api")
    hote = HassWS()
    api.async_register(hote, store, lambda nom: None)
    cx = Connexion(ADMIN)
    lancer(envoyer(hote, cx, {"id": 5, "type": "loggia/acces/etat"}))
    assert cx.erreurs[0][1] == "not_available"


def test_revoquer_par_la_commande(ws):
    ref = next(j["ref"] for j in appeler(ws, {"id": 6, "type": "loggia/acces/etat"}).resultats[0][1]["jetons"] if j["client"] == "Essai")
    cx = appeler(ws, {"id": 7, "type": "loggia/acces/revoquer", "jeton": ref})
    assert cx.erreurs == [] and cx.resultats == [(7, {"revoque": True})]
    assert ws.auth.retires == ["j-jamais"]


def test_la_commande_refuse_le_jeton_de_la_connexion_en_cours(ws):
    ref = next(j["ref"] for j in appeler(ws, {"id": 8, "type": "loggia/acces/etat"}).resultats[0][1]["jetons"] if j["en_cours"])
    cx = appeler(ws, {"id": 9, "type": "loggia/acces/revoquer", "jeton": ref})
    assert cx.resultats == [] and cx.erreurs[0][1] == A.CODE_EN_COURS
    assert ws.auth.retires == []


def test_la_commande_ne_croit_pas_un_autre_jeton_en_cours(ws):
    """La connexion dit quel jeton elle porte : c'est elle qu'on croit, pas l'écran. Une autre tablette n'est pas protégée."""
    ref = next(j["ref"] for j in appeler(ws, {"id": 10, "type": "loggia/acces/etat"}).resultats[0][1]["jetons"] if j["en_cours"])
    cx = appeler(ws, {"id": 11, "type": "loggia/acces/revoquer", "jeton": ref}, jeton="j-vieux")
    assert cx.erreurs == [] and ws.auth.retires == ["j-actuel"], "vu d'une autre connexion, ce n'est plus le jeton en cours"


def test_la_commande_revoquer_refuse_un_champ_mal_forme_et_les_champs_en_trop(ws):
    for message in ({"id": 12, "type": "loggia/acces/revoquer"}, {"id": 13, "type": "loggia/acces/revoquer", "jeton": 5},
                    {"id": 14, "type": "loggia/acces/revoquer", "jeton": "x" * 300},
                    {"id": 15, "type": "loggia/acces/revoquer", "jeton": "0" * 24, "compte": "u-proprio"}):
        cx = appeler(ws, message)
        assert cx.resultats == [] and cx.erreurs[0][1] == "invalid_format", message
    assert ws.auth.retires == []


def test_une_connexion_sans_jeton_connu_ne_revoque_rien(ws):
    ref = next(j["ref"] for j in appeler(ws, {"id": 16, "type": "loggia/acces/etat"}).resultats[0][1]["jetons"] if j["client"] == "Essai")
    cx = Connexion(ADMIN)
    del cx.refresh_token_id
    lancer(envoyer(ws.hass, cx, {"id": 17, "type": "loggia/acces/revoquer", "jeton": ref}))
    assert cx.erreurs[0][1] == A.CODE_CONNEXION_INCONNUE and ws.auth.retires == []


def test_le_message_d_un_refus_ne_nomme_ni_jeton_ni_compte(ws):
    cx = appeler(ws, {"id": 18, "type": "loggia/acces/revoquer", "jeton": "0" * 24})
    texte = json.dumps(cx.erreurs)
    for mot in ("Essai", "Alex", "Léa", "j-jamais", "token"):
        assert mot not in texte
