# "><(((º> sabusabu <º)))><"
"""L'identità del Portale vale solo se la prova il Portale (prove di sicurezza del 30/12/2026).

La falla: un manager invitava l'email di un amministratore del Portale che non aveva ancora un account InCampo,
apriva lui il link (POST /invites lo restituisce a chi invita), sceglieva la password e al primo login con quella
password InCampo chiedeva al Portale il profilo DI QUELL'EMAIL, collegava l'account e lo faceva amministratore;
verso SkyTower le chiamate partivano a nome di quell'email. Qui si prova che:
- le persone del Portale non si invitano (creazione, rinvio, accettazione);
- il login con la password di InCampo non collega e non promuove un account non collegato;
- a SkyTower si parla a nome di qualcuno solo per un account collegato al Portale;
- quando la persona vera entra dal Portale, l'account nato da un invito perde la password dell'invito e le
  sessioni aperte prima;
- i percorsi di sempre continuano a funzionare (ingresso dal Portale, login locale, inviti normali, InCampo
  senza Portale, Portale spento).
Il Portale è sempre finto: fixture autouse ``profili_portale`` (conftest) per /api/suite/profilo,
``portale_finto`` e ``password_portale`` (test_suite) per /api/verify e /api/verifica-password.
"""
from datetime import timedelta

import jwt

from app import auth, models
from app.models import utcnow
from app.routers import suite as suite_router
from tests import test_suite
from tests.conftest import PASSWORD, login, make_user

# fixture riusate da test_suite: il portale finto e le altre app finte (suite_link.chiama)
portale_finto = test_suite.portale_finto
password_portale = test_suite.password_portale
commessa = test_suite.commessa
altre_app = test_suite.altre_app

VITTIMA = "capo@cosedilspa.com"            # amministratore del Portale che non ha mai aperto InCampo
PW_DI_CHI_INVITA = "Scelta-dal-manager-1"  # la password che sceglie chi apre il link al posto dell'invitato
ANONIMO = {"Authorization": ""}


def _etichetta(client, nome="Operai", ruolo="field"):
    r = client.post("/invite-labels", json={"name": nome, "role": ruolo, "project_ids": []})
    assert r.status_code == 201, r.text
    return r.json()


def _invita(client, email, etichetta, headers=None):
    return client.post("/invites", json={"email": email, "label_id": etichetta["id"]}, headers=headers)


def _accetta(client, invito, password=PW_DI_CHI_INVITA):
    return client.post("/invites/accept", headers=ANONIMO,
                       json={"token": invito["url"].rsplit("/", 1)[-1], "name": "Chi ha aperto il link",
                             "password": password})


def _account_da_invito(client, email, headers=None, ruolo="field"):
    """Account nato da un invito accettato da chi ha invitato: ritorna la risposta di /invites/accept
    (access_token, user). Va chiamata PRIMA che il portale finto conosca l'email (dopo l'invito è rifiutato):
    è il caso degli account creati prima di questa correzione o mentre il Portale non rispondeva."""
    inv = _invita(client, email, _etichetta(client, f"Etichetta {email}", ruolo), headers)
    assert inv.status_code == 201, inv.text
    acc = _accetta(client, inv.json())
    assert acc.status_code == 201, acc.text
    return acc.json()


def _utente(client, **filtro):
    with client.session_factory() as s:
        u = s.query(models.User).filter_by(**filtro).one()
        s.expunge(u)
        return u


def _registro(client, action):
    with client.session_factory() as s:
        return [(e.actor_email, e.details or {}) for e in s.query(models.AuditLog).filter_by(action=action).all()]


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


# --------------------------------------------------------------------------- niente inviti per le persone del Portale

def test_invito_all_email_di_un_admin_del_portale_rifiutato(client, project, users, profili_portale):
    """Primo passo della catena: il manager invita l'email di un amministratore del Portale → 409, nessun invito."""
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin", nome="Il Capo")
    lab = _etichetta(client)
    r = _invita(client, VITTIMA, lab, users["manager"]["headers"])
    assert r.status_code == 409 and "entra dal Portale" in r.json()["detail"] and "url" not in r.json()
    # vale per chiunque inviti, anche per l'admin di InCampo, e con maiuscole o spazi nell'email
    assert _invita(client, "  Capo@CosedilSpa.com ", lab).status_code == 409
    with client.session_factory() as s:
        assert s.query(models.Invite).count() == 0
    # resta scritto chi ha provato a invitare chi
    del_manager = [d for chi, d in _registro(client, "invite.refused") if chi == users["manager"]["email"]]
    assert len(del_manager) == 1 and del_manager[0]["email"] == VITTIMA
    assert del_manager[0]["passo"] == "creazione" and del_manager[0]["utente_portale"] == "capo"


def test_invito_rifiutato_anche_per_persone_disattivate_o_senza_incampo(client, profili_portale):
    """Disattivata o senza InCampo fra i programmi resta una persona del Portale: il suo account non nasce da un
    invito (altrimenti l'invito aggirerebbe proprio la scelta fatta nel Portale)."""
    profili_portale.aggiungi("ex", "ex@cosedilspa.com", disattivato=True)
    profili_portale.aggiungi("senza", "senza@cosedilspa.com", abilitato=False)
    lab = _etichetta(client)
    assert _invita(client, "ex@cosedilspa.com", lab).status_code == 409
    assert _invita(client, "senza@cosedilspa.com", lab).status_code == 409


def test_invito_rifiutato_per_username_del_dominio_della_suite(client, profili_portale):
    """Nel Portale "capo" ha un'email esterna: capo@<dominio della suite> non è la sua email, ma al suo primo
    ingresso l'account con quell'indirizzo verrebbe agganciato per username (_utente_esistente_dal_portale)."""
    profili_portale.aggiungi("capo", "boss@esterno.example", ruolo="admin")
    lab = _etichetta(client)
    assert _invita(client, "capo@cosedilspa.com", lab).status_code == 409
    assert _invita(client, "boss@esterno.example", lab).status_code == 409
    # stesso nome ma dominio di un'altra azienda: non è lui
    assert _invita(client, "capo@altra-azienda.example", lab).status_code == 201
    # un collega del dominio che il Portale non conosce si invita come sempre
    assert _invita(client, "nuovo.collega@cosedilspa.com", lab).status_code == 201


def test_accettazione_rifiutata_se_nel_frattempo_e_diventata_persona_del_portale(client, users, profili_portale):
    """Invito fatto quando il Portale non conosceva l'email (o prima di questa correzione): all'accettazione il
    Portale si richiede. 409, nessun account, invito revocato."""
    inv = _invita(client, VITTIMA, _etichetta(client), users["manager"]["headers"])
    assert inv.status_code == 201, inv.text
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin")
    r = _accetta(client, inv.json())
    assert r.status_code == 409 and "entra dal Portale" in r.json()["detail"] and "access_token" not in r.json()
    with client.session_factory() as s:
        assert s.query(models.User).filter_by(email=VITTIMA).count() == 0
        assert s.get(models.Invite, inv.json()["id"]).revoked_at is not None
    assert client.get("/invites/token/" + inv.json()["url"].rsplit("/", 1)[-1]).status_code == 404
    assert any(d["passo"] == "accettazione" for _, d in _registro(client, "invite.refused"))
    assert any(d.get("origine") == "persona-del-portale" for _, d in _registro(client, "invite.revoked"))


def test_rinvio_rifiutato_se_nel_frattempo_e_diventata_persona_del_portale(client, users, profili_portale):
    inv = _invita(client, VITTIMA, _etichetta(client), users["manager"]["headers"])
    assert inv.status_code == 201, inv.text
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin")
    r = client.post(f"/invites/{inv.json()['id']}/resend", headers=users["manager"]["headers"])
    assert r.status_code == 409 and "entra dal Portale" in r.json()["detail"] and "url" not in r.json()


def test_invito_normale_per_chi_il_portale_non_conosce(client, project, users, profili_portale):
    """Il lavoro di tutti i giorni: una ditta esterna, che il Portale non conosce, si invita ed entra."""
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin")          # nel Portale c'è altra gente: non c'entra
    lab = _etichetta(client)
    inv = _invita(client, "geom.bianchi@ditta-esterna.example", lab, users["manager"]["headers"])
    assert inv.status_code == 201 and inv.json()["url"]
    acc = _accetta(client, inv.json(), password="Scelta-da-bianchi-1")
    assert acc.status_code == 201 and acc.json()["user"]["role"] == "field"
    r = client.post("/auth/login", headers=ANONIMO,
                    json={"email": "geom.bianchi@ditta-esterna.example", "password": "Scelta-da-bianchi-1"})
    assert r.status_code == 200 and r.json()["user"]["dal_portale"] is False
    assert _registro(client, "invite.refused") == []


def test_senza_portale_configurato_gli_inviti_restano_come_prima(client, users, profili_portale, monkeypatch):
    """InCampo usato da solo (COSEDIL_SSO=off): nessuno da interrogare, si invita chiunque e si entra."""
    monkeypatch.setattr(suite_router, "SSO_ATTIVO", False)
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin")          # non deve nemmeno essere chiesto
    prima = len(profili_portale.chiamate)
    inv = _invita(client, VITTIMA, _etichetta(client), users["manager"]["headers"])
    assert inv.status_code == 201, inv.text
    assert _accetta(client, inv.json()).status_code == 201
    r = client.post("/auth/login", json={"email": VITTIMA, "password": PW_DI_CHI_INVITA}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["role"] == "field"
    assert len(profili_portale.chiamate) == prima


def test_portale_che_non_risponde(client, users, profili_portale):
    """Portale configurato ma giù: le ditte esterne si invitano lo stesso (il cantiere non si ferma) e il
    registro dice che non si è potuto verificare; le email del dominio della suite, che sono quasi sempre di
    persone del Portale, aspettano che il Portale torni (503)."""
    profili_portale.giu = True
    lab = _etichetta(client)
    M = users["manager"]["headers"]
    r = _invita(client, "qualcuno@cosedilspa.com", lab, M)
    assert r.status_code == 503 and "non risponde" in r.json()["detail"]
    inv = _invita(client, "subappalto@ditta-esterna.example", lab, M)
    assert inv.status_code == 201, inv.text
    assert any(d.get("portale", "").startswith("non verificato") for _, d in _registro(client, "invite.created"))
    # anche l'accettazione passa col Portale ancora giù, e lo dice
    assert _accetta(client, inv.json()).status_code == 201
    assert any(d.get("portale", "").startswith("non verificato") for _, d in _registro(client, "invite.accepted"))
    # tornato il Portale, un invito in sospeso per il dominio della suite si accetta di nuovo
    profili_portale.giu = False
    inv2 = _invita(client, "qualcuno@cosedilspa.com", lab, M)
    assert inv2.status_code == 201
    profili_portale.giu = True
    assert _accetta(client, inv2.json()).status_code == 503
    with client.session_factory() as s:
        assert s.get(models.Invite, inv2.json()["id"]).revoked_at is None        # non è un no: si riprova
    profili_portale.giu = False
    assert _accetta(client, inv2.json()).status_code == 201


# --------------------------------------------------------------------------- il login locale non collega e non promuove

def test_account_nato_da_invito_login_locale_non_collega_e_non_promuove(client, project, users, profili_portale):
    """La catena con l'account già esistente (creato prima della correzione o a Portale spento): il login con
    la password scelta da chi ha invitato NON collega l'account al Portale e NON lo fa amministratore."""
    acc = _account_da_invito(client, VITTIMA, users["manager"]["headers"])
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin", nome="Il Capo")
    r = client.post("/auth/login", json={"email": VITTIMA, "password": PW_DI_CHI_INVITA}, headers=ANONIMO)
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "field" and r.json()["user"]["dal_portale"] is False
    assert r.json()["user"]["name"] == "Chi ha aperto il link"                    # nemmeno il nome dal Portale
    u = _utente(client, id=acc["user"]["id"])
    assert u.portale_username is None and u.role == models.UserRole.field and u.ruolo_prima_admin is None
    H = _bearer(r.json()["access_token"])
    assert client.get("/users?include_inactive=true", headers=H).status_code == 403
    assert client.get("/audit", headers=H).status_code == 403
    # il registro dell'accesso dice che l'email è di una persona del Portale ma l'account non è collegato
    accessi = [d for email, d in _registro(client, "auth.login") if email == VITTIMA]
    assert accessi[-1]["portale"] == "non collegato" and accessi[-1]["stessa_email_di"] == "capo"
    assert not any(d.get("origine") == "admin-del-portale" for _, d in _registro(client, "user.updated"))


def test_account_creato_dall_admin_login_locale_non_collega(client, profili_portale):
    """Stessa regola per ogni account non collegato, comunque sia nato: la password di InCampo non prova di
    essere la persona del Portale. Il controllo che TOGLIE resta: disattivata nel Portale → 403."""
    with client.session_factory() as s:
        make_user(s, "d.due@cosedilspa.com", "manager")
    profili_portale.aggiungi("d.due", "d.due@cosedilspa.com", ruolo="admin", nome="Dina Due")
    r = client.post("/auth/login", json={"email": "d.due@cosedilspa.com", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["role"] == "manager" and r.json()["user"]["dal_portale"] is False
    profili_portale.aggiungi("d.due", "d.due@cosedilspa.com", ruolo="admin", disattivato=True)
    r = client.post("/auth/login", json={"email": "d.due@cosedilspa.com", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 403 and "disattivato" in r.json()["detail"]


def test_account_gia_collegato_segue_il_portale_anche_col_login_locale(client, profili_portale):
    """Il collegamento è per username del Portale (users.portale_username), provato quando è nato: per un
    account collegato il login con la password di InCampo continua a dare e togliere l'amministratore."""
    with client.session_factory() as s:
        u = make_user(s, "e.capo@cosedilspa.com", "field", name="Elsa")
        u.portale_username = "e.capo"
        s.commit()
    profili_portale.aggiungi("e.capo", "e.capo@cosedilspa.com", ruolo="admin", nome="Elsa Capo")
    r = client.post("/auth/login", json={"email": "e.capo@cosedilspa.com", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin" and r.json()["user"]["name"] == "Elsa Capo"
    assert profili_portale.chiamate[-1] == "e.capo"            # chiesto per username collegato, non per email
    profili_portale.aggiungi("e.capo", "e.capo@cosedilspa.com", ruolo="utente", nome="Elsa Capo")
    r = client.post("/auth/login", json={"email": "e.capo@cosedilspa.com", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["role"] == "field"


def test_account_solo_locale_entra_come_sempre(client, profili_portale):
    r = client.post("/auth/login", json={"email": "admin@test.local", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin" and r.json()["user"]["dal_portale"] is False


def test_allinea_profilo_non_collega_senza_identita_provata(client, profili_portale):
    """La regola sta nella funzione, non solo in chi la chiama: senza ``identita_provata`` un account non
    collegato resta com'è, anche se qualcuno in futuro la richiamasse da un altro punto."""
    with client.session_factory() as s:
        u = make_user(s, "f.tre@cosedilspa.com", "field")
        dati = profili_portale.aggiungi("f.tre", "f.tre@cosedilspa.com", ruolo="admin")
        assert suite_router.allinea_profilo_dal_portale(s, u, dati, None, identita_provata=False) is False
        assert u.portale_username is None and u.role == models.UserRole.field
        assert suite_router.allinea_profilo_dal_portale(s, u, dati, None, identita_provata=True) is True
        assert u.portale_username == "f.tre" and u.role == models.UserRole.admin


# --------------------------------------------------------------------------- l'ingresso provato dal Portale collega

def test_ingresso_dal_portale_col_cookie_collega_e_promuove(client, portale_finto):
    with client.session_factory() as s:
        uid = make_user(s, "a.capo@cosedilspa.com", "field", name="Anna").id
    portale_finto["risposta"] = {"ok": True, "username": "a.capo", "nome": "Anna Capo", "ruolo": "admin",
                                 "admin": True, "email": "a.capo@cosedilspa.com"}
    r = client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=a"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == uid and r.json()["user"]["role"] == "admin" and r.json()["user"]["dal_portale"]
    assert _utente(client, id=uid).portale_username == "a.capo"
    assert client.get("/users?include_inactive=true", headers=_bearer(r.json()["access_token"])).status_code == 200


def test_account_creato_dall_admin_tiene_password_e_sessione_al_primo_collegamento(client, portale_finto,
                                                                                   profili_portale):
    """Per gli account NON nati da un invito il primo collegamento non spegne niente: la password di InCampo
    resta la riserva di sempre (scelta 3b dell'11/11/2026), anche per l'app per telefono, e il token già
    salvato continua a valere."""
    with client.session_factory() as s:
        uid = make_user(s, "l.verdi@cosedilspa.com", "field", name="Luca").id
    vecchio = login(client, "l.verdi@cosedilspa.com")
    portale_finto["risposta"] = {"ok": True, "username": "l.verdi", "nome": "Luca Verdi", "ruolo": "utente",
                                 "email": "l.verdi@cosedilspa.com"}
    assert client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=l"}).status_code == 200
    assert _utente(client, id=uid).portale_username == "l.verdi"
    assert client.get("/auth/me", headers=vecchio).status_code == 200
    profili_portale.aggiungi("l.verdi", "l.verdi@cosedilspa.com", nome="Luca Verdi")
    r = client.post("/auth/login", json={"email": "l.verdi@cosedilspa.com", "password": PASSWORD}, headers=ANONIMO)
    assert r.status_code == 200 and r.json()["user"]["dal_portale"] is True
    assert _registro(client, "user.password_reset") == []


# --------------------------------------------------------------------------- account già creati con un invito (punto 4)

def test_persona_vera_entra_dal_portale_chi_aveva_aperto_il_link_resta_fuori(client, project, users,
                                                                               profili_portale, portale_finto):
    """Un terzo ha creato con un invito l'account con l'email di un amministratore del Portale e ne conosce la
    password. Quando l'amministratore vero entra dal Portale l'account si collega e diventa admin: in quel
    momento la password dell'invito si spegne e i token emessi prima smettono di valere."""
    acc = _account_da_invito(client, VITTIMA, users["manager"]["headers"])
    del_terzo = _bearer(acc["access_token"])
    assert client.get("/auth/me", headers=del_terzo).status_code == 200
    profili_portale.aggiungi("capo", VITTIMA, ruolo="admin", nome="Il Capo")
    portale_finto["risposta"] = {"ok": True, "username": "capo", "nome": "Il Capo", "ruolo": "admin", "admin": True,
                                 "email": VITTIMA}
    r = client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=capo"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == acc["user"]["id"] and r.json()["user"]["role"] == "admin"
    # la persona vera lavora col token nuovo
    del_capo = _bearer(r.json()["access_token"])
    assert client.get("/users?include_inactive=true", headers=del_capo).status_code == 200
    # il terzo: token di prima chiuso, password dell'invito spenta (e il portale finto non la riconosce)
    assert client.get("/auth/me", headers=del_terzo).status_code == 401
    assert client.get("/users?include_inactive=true", headers=del_terzo).status_code == 401
    r = client.post("/auth/login", json={"email": VITTIMA, "password": PW_DI_CHI_INVITA}, headers=ANONIMO)
    assert r.status_code == 401
    spente = [d for _, d in _registro(client, "user.password_reset")]
    assert spente and spente[0]["origine"] == "primo-collegamento-al-portale" and spente[0]["utente_portale"] == "capo"
    # un secondo ingresso dal Portale non spegne più niente (succede solo al PRIMO collegamento)
    assert client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=capo"}).status_code == 200
    assert len(_registro(client, "user.password_reset")) == 1
    assert client.get("/auth/me", headers=del_capo).status_code == 200


def test_persona_vera_entra_con_la_password_del_portale(client, users, password_portale):
    """Stessa difesa quando il primo ingresso provato è il login con la password del Portale (anche dall'app
    per telefono): l'account nato da un invito si collega, la password dell'invito e i token di prima no."""
    acc = _account_da_invito(client, "mario.rossi@cosedilspa.com", users["manager"]["headers"], ruolo="manager")
    del_terzo = _bearer(acc["access_token"])
    r = client.post("/auth/login", headers=ANONIMO,
                    json={"email": "mario.rossi@cosedilspa.com", "password": "Portale-2026!"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == acc["user"]["id"] and r.json()["user"]["dal_portale"] is True
    assert r.json()["user"]["role"] == "manager"                       # sotto admin il ruolo resta di InCampo (4a)
    assert client.get("/auth/me", headers=_bearer(r.json()["access_token"])).status_code == 200
    assert client.get("/auth/me", headers=del_terzo).status_code == 401
    r = client.post("/auth/login", headers=ANONIMO,
                    json={"email": "mario.rossi@cosedilspa.com", "password": PW_DI_CHI_INVITA})
    assert r.status_code == 401
    # la persona continua a entrare con la password del Portale, la stessa che usa sul telefono
    assert client.post("/auth/login", headers=ANONIMO,
                       json={"email": "mario.rossi@cosedilspa.com", "password": "Portale-2026!"}).status_code == 200


def test_collegamento_da_auth_me_chiude_il_token_di_prima(client, users, portale_finto):
    """GET /auth/me col cookie del Portale collega l'account della stessa persona: se è nato da un invito il
    token usato fino a lì (emesso prima del collegamento) si chiude, e il web rientra dal Portale."""
    acc = _account_da_invito(client, VITTIMA, users["manager"]["headers"])
    di_prima = _bearer(acc["access_token"])
    portale_finto["risposta"] = {"ok": True, "username": "capo", "nome": "Il Capo", "ruolo": "admin", "admin": True,
                                 "email": VITTIMA}
    assert client.get("/auth/me", headers={**di_prima, "Cookie": "sid=capo"}).json()["role"] == "admin"
    assert client.get("/auth/me", headers=di_prima).status_code == 401
    r = client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=capo"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "admin"
    assert client.get("/auth/me", headers=_bearer(r.json()["access_token"])).status_code == 200


def test_token_emessi_prima_della_correzione_valgono_fino_a_scadenza(client):
    """I token senza ``pu`` (emessi prima del 30/12/2026) non si rifiutano: chiuderebbero di colpo la sessione
    di tutti, anche dei telefoni in cantiere. Scadono da soli (ACCESS_TOKEN_HOURS)."""
    admin = _utente(client, email="admin@test.local")
    vecchio = jwt.encode({"sub": admin.id, "role": "admin", "exp": utcnow() + timedelta(hours=1)},
                         auth.SECRET_KEY, algorithm=auth.ALGORITHM)
    assert client.get("/auth/me", headers=_bearer(vecchio)).status_code == 200
    assert "pu" in jwt.decode(auth.create_access_token(admin), auth.SECRET_KEY, algorithms=[auth.ALGORITHM])


# --------------------------------------------------------------------------- SkyTower: a nome di chi

def test_skytower_senza_identita_per_un_account_non_collegato(client, commessa, users, altre_app, profili_portale):
    """La catena verso SkyTower: l'account nato da un invito con l'email di un'altra persona NON parla a
    SkyTower a nome di quell'email (SkyTower eseguirebbe la chiamata coi permessi di quella persona)."""
    acc = _account_da_invito(client, "direttore.tecnico@cosedilspa.com", users["manager"]["headers"])
    profili_portale.aggiungi("direttore.tecnico", "direttore.tecnico@cosedilspa.com", ruolo="admin")
    pid = commessa["project_id"]
    assert client.post(f"/projects/{pid}/members", json={"user_id": acc["user"]["id"]}).status_code == 201
    H = login(client, "direttore.tecnico@cosedilspa.com", PW_DI_CHI_INVITA)
    r = client.get(f"/projects/{pid}/skytower/documenti?area=WIP", headers=H)
    assert r.status_code == 200, r.text
    app, metodo, percorso, kw = altre_app[-1]
    assert (app, percorso) == ("skytower", "/suite/commesse/101-003/documenti")
    assert kw["utente"] is None and kw["nome"] is None
    # anche il caricamento di un modulo: parte, ma senza dichiararsi nessuno (SkyTower usa l'utente tecnico)
    r = client.post(f"/submissions/{commessa['nc']['id']}/skytower", json={}, headers=H)
    assert r.status_code == 201, r.text
    assert altre_app[-1][1] == "POST" and altre_app[-1][3]["utente"] is None
    # e la planimetria scaricata da un manager solo di InCampo
    r = client.post("/plans/da-skytower", json={"project_id": pid, "revision_id": "r1", "name": "Pianta"},
                    headers=users["manager"]["headers"])
    assert r.status_code == 201, r.text
    assert altre_app[-1][2] == "/suite/revisioni/r1/file" and altre_app[-1][3]["utente"] is None
    assert all(kw["utente"] != "direttore.tecnico@cosedilspa.com" for _, _, _, kw in altre_app)


def test_skytower_a_nome_dell_utente_per_un_account_collegato(client, commessa, altre_app, portale_finto):
    """Per chi è entrato dal Portale tutto come prima: SkyTower riceve la sua email e il suo nome."""
    portale_finto["risposta"] = {"ok": True, "username": "g.verdi", "nome": "Giulia Verdi", "ruolo": "admin",
                                 "admin": True, "email": "g.verdi@cosedilspa.com"}
    r = client.post("/auth/portale", headers={**ANONIMO, "Cookie": "sid=g"})
    H = _bearer(r.json()["access_token"])
    pid = commessa["project_id"]
    assert client.get(f"/projects/{pid}/skytower/documenti", headers=H).status_code == 200
    assert altre_app[-1][3]["utente"] == "g.verdi@cosedilspa.com" and altre_app[-1][3]["nome"] == "Giulia Verdi"
    r = client.post("/plans/da-skytower", json={"project_id": pid, "revision_id": "r1", "name": "Pianta"}, headers=H)
    assert r.status_code == 201 and altre_app[-1][3]["utente"] == "g.verdi@cosedilspa.com"
    assert client.post(f"/submissions/{commessa['nc']['id']}/skytower", json={}, headers=H).status_code == 201
    assert altre_app[-1][3]["utente"] == "g.verdi@cosedilspa.com"


def test_skytower_senza_portale_configurato_resta_come_prima(client, commessa, altre_app, monkeypatch):
    """COSEDIL_SSO=off: non esistono account collegati, vale la regola di prima (l'email dell'account)."""
    monkeypatch.setattr(suite_router, "SSO_ATTIVO", False)
    assert client.get(f"/projects/{commessa['project_id']}/skytower/documenti").status_code == 200
    assert altre_app[-1][3]["utente"] == "admin@test.local"


def test_magazzino_resta_com_era(client, commessa, altre_app):
    """La rotta del Magazzino non decide niente in base a chi chiama: l'intestazione resta quella di prima."""
    assert client.get(f"/projects/{commessa['project_id']}/magazzino").status_code == 200
    assert altre_app[-1][0] == "magazzino" and altre_app[-1][3]["utente"] == "admin@test.local"
