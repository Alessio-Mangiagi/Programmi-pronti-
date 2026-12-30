# "><(((º> sabusabu <º)))><"
"""Password degli account demo: mai più quella pubblica fuori dai test (prove di sicurezza del 30/12/2026).

La falla: `cde dev` (l'avvio normale, `avvia.bat`) caricava gli account demo con la password scritta nel README,
compreso `platform@com.example` che è amministratore della piattaforma: chi arrivava al login entrava come lui.

Qui si prova, entrando davvero dall'API (`POST /auth/login`), che:
  - un'installazione nuova, caricata come la carica `cde dev` (``cli._account_demo``), non accetta la vecchia
    password per nessun account demo e accetta quella nuova, mostrata una volta sola;
  - un'installazione nata con la vecchia password viene corretta al primo avvio: prima si entra, dopo no; le sessioni
    aperte si chiudono; al secondo avvio non cambia nulla; gli account con email vera e gli account demo a cui
    qualcuno aveva già cambiato la password restano com'erano;
  - SKYTOWER_DEMO_PASSWORD viene rispettata, e rifiutata se è la vecchia password pubblica o troppo debole;
  - `cde demo-password` dà una password nuova a chi ha perso quella dell'avvio.

Ogni scenario ha un database suo, creato e buttato qui (stesso Postgres di prova degli altri test, mai `.devdata`):
gli altri test usano ``api_world`` con la password storica e non devono accorgersi di questi.
"""
from __future__ import annotations

import os
import re
import tempfile
from contextlib import contextmanager
from pathlib import Path

import psycopg
import pytest
from argon2 import PasswordHasher
from conftest import PASSWORDS
from fastapi.testclient import TestClient

from cde_api import cli
from cde_api.tooling import dbadmin, demo_content, demo_password, demo_seed
from cde_api.tooling.demo_password import VARIABILE
from cde_api.tooling.demo_seed import VECCHIA_PASSWORD_PUBBLICA

PLATFORM = "platform@com.example"                 # l'amministratore della piattaforma del seed demo
PERSONALE = "persona.vera@azienda-prova.it"       # account con email vera: non è un account demo
GIA_CAMBIATO = "des.viewer@des.example"           # account demo a cui qualcuno ha già cambiato la password
CON_FATTORE = "sub2.user@sub2.example"            # account demo con un'app di autenticazione registrata
SUA_PASSWORD = "Scelta-Da-Chi-Usa-La-Demo-41"     # noqa: S105 - password di prova del test
DA_VARIABILE = "Decisa-Con-La-Variabile-58"       # noqa: S105 - password di prova del test


# ---------------------------------------------------------------------
# Database e API usa-e-getta, uno per scenario
# ---------------------------------------------------------------------
@pytest.fixture(scope="module")
def crea_ambiente(api_settings, tmp_path_factory):
    """Crea un database migrato e vuoto e un'API che lo usa (stesse impostazioni di ``api_app``, altro database)."""
    from cde_api.main import create_app

    def crea(nome: str):
        superuser = os.environ.get("CDE_TEST_SUPERUSER_URI") or dbadmin.start_embedded(
            Path(tempfile.gettempdir()) / "cde_pg_tests")
        urls = dbadmin.bootstrap(superuser, nome, PASSWORDS, recreate=True)
        dbadmin.migrate(urls.owner)
        app = create_app(api_settings.model_copy(update={
            "database_url_app": urls.app, "database_url_auth": urls.auth, "database_url_worker": urls.worker,
            "local_secrets_dir": tmp_path_factory.mktemp(f"segreti-{nome}")}))
        return urls, app
    return crea


@pytest.fixture(scope="module")
def nuovo(crea_ambiente):
    """Installazione nuova: database vuoto, come lo trova `cde dev` al primo avvio."""
    return crea_ambiente("cde_demo_pwd_nuovo")


@pytest.fixture(scope="module")
def con_variabile(crea_ambiente):
    """Installazione nuova caricata con `cde seed-demo` e SKYTOWER_DEMO_PASSWORD."""
    return crea_ambiente("cde_demo_pwd_variabile")


@pytest.fixture(scope="module")
def vecchio(crea_ambiente):
    """Installazione nata PRIMA della correzione: seed con la vecchia password pubblica, più
      - un account con email vera che ha (per sua scelta) proprio la vecchia password: non è demo, non si tocca;
      - un account demo a cui qualcuno ha già cambiato la password;
      - un account demo con un'app di autenticazione registrata (il cambio di password non la toglie: va segnalata)."""
    urls, app = crea_ambiente("cde_demo_pwd_vecchio")
    world = demo_seed.seed(urls.owner, password=VECCHIA_PASSWORD_PUBBLICA)
    ph = PasswordHasher()
    with psycopg.connect(urls.owner) as conn, conn.transaction():
        conn.execute("""INSERT INTO cde.users (organization_id, email, first_name, last_name, password_hash, status,
                                               password_changed_at)
                        VALUES (%s, %s, 'Persona', 'Vera', %s, 'ACTIVE', now())""",
                     [world.orgs["COM"], PERSONALE, ph.hash(VECCHIA_PASSWORD_PUBBLICA)])
        conn.execute("UPDATE cde.users SET password_hash = %s WHERE email = %s", [ph.hash(SUA_PASSWORD), GIA_CAMBIATO])
        conn.execute("""INSERT INTO cde.user_mfa_factors (user_id, method, totp_secret_encrypted, verified_at)
                        VALUES (%s, 'TOTP', %s, now())""", [world.users["sub2_user"], b"segreto-cifrato-di-prova"])
    return urls, app


@pytest.fixture(scope="module")
def stato() -> dict:
    """Ciò che i test dello stesso scenario si passano (la password messa dal test precedente)."""
    return {}


@pytest.fixture(autouse=True)
def senza_variabili(monkeypatch):
    """Si parte sempre senza SKYTOWER_DEMO_PASSWORD e senza CDE_DATABASE_URL_OWNER, anche se chi lancia i test le
    ha nel proprio ambiente: ogni test imposta quelle che gli servono."""
    monkeypatch.delenv(VARIABILE, raising=False)
    monkeypatch.delenv("CDE_DATABASE_URL_OWNER", raising=False)


@contextmanager
def api(app):
    with TestClient(app, base_url="https://testserver") as client:
        yield client


def entra(client, email: str, password: str):
    client.app.state.services.limiter.reset()         # i test fanno decine di login: il limite è provato altrove
    client.cookies.clear()
    return client.post("/auth/login", json={"email": email, "password": password})


def account_demo(urls) -> list[str]:
    with psycopg.connect(urls.owner) as conn:
        return [r[0] for r in conn.execute("SELECT email FROM cde.users WHERE email LIKE '%.example' ORDER BY email")]


def fotografia(urls) -> list[tuple]:
    """Impronta e data di cambio password di tutti gli utenti: per controllare che un passo non abbia scritto nulla."""
    with psycopg.connect(urls.owner) as conn:
        return conn.execute("SELECT email, password_hash, password_changed_at FROM cde.users ORDER BY email").fetchall()


def password_nel_riquadro(uscita: str) -> str:
    """La password stampata da ``demo_password.avviso`` (la riga rientrata sotto «Password, uguale per tutti»)."""
    trovata = re.search(r"Password, uguale per tutti questi account:\n#\n#\s+(\S+)\n", uscita)
    assert trovata, uscita
    return trovata.group(1)


# ---------------------------------------------------------------------
# Installazione nuova
# ---------------------------------------------------------------------
def test_installazione_nuova_come_cde_dev_la_vecchia_password_non_entra(nuovo, capsys):
    urls, app = nuovo
    cli._account_demo(urls.owner, True, mostra=True)             # il passo di `cde dev` a database vuoto
    uscita = capsys.readouterr().out
    password = password_nel_riquadro(uscita)
    assert password != VECCHIA_PASSWORD_PUBBLICA and len(password) >= 20
    assert uscita.count(password) == 1 and VECCHIA_PASSWORD_PUBBLICA not in uscita
    demo = account_demo(urls)
    assert len(demo) == len(demo_seed.USERS) and PLATFORM in demo
    with api(app) as client:
        for email in demo:
            assert entra(client, email, VECCHIA_PASSWORD_PUBBLICA).status_code == 401, email
            r = entra(client, email, password)
            assert r.status_code == 200 and r.json()["status"] == "ok", email
        # il caso della falla: l'amministratore della piattaforma non si apre più con la password del README
        r = entra(client, PLATFORM, password)
        me = client.get("/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
        assert me["is_platform_admin"] is True

        # avvii successivi: il database non è più vuoto, nessuno ha la vecchia password → niente da fare né da dire
        prima = fotografia(urls)
        cli._account_demo(urls.owner, False, mostra=True)
        assert capsys.readouterr().out == "" and fotografia(urls) == prima
        assert entra(client, PLATFORM, password).status_code == 200


def test_due_installazioni_nuove_non_hanno_la_stessa_password():
    generate = {demo_password.nuova_password() for _ in range(50)}
    assert len(generate) == 50 and all(demo_password.motivo_rifiuto(p) is None for p in generate)


def test_riquadro_la_password_casuale_non_finisce_in_un_log():
    """``mostra`` falso = output rediretto su file (o letto da un altro programma): la password non si scrive."""
    esito = demo_password.Esito(demo_password.Scelta("Casuale-Di-Prova-0123456789", False), ["com.admin@com.example"])
    assert "Casuale-Di-Prova-0123456789" in demo_password.avviso(esito, "Prova.", mostra=True)
    nascosta = demo_password.avviso(esito, "Prova.", mostra=False)
    assert "Casuale-Di-Prova-0123456789" not in nascosta and "cde demo-password" in nascosta
    # quella della variabile non si ristampa mai: chi avvia la conosce già
    esito.scelta = demo_password.Scelta(DA_VARIABILE, True)
    assert DA_VARIABILE not in demo_password.avviso(esito, "Prova.", mostra=True)
    assert all(ord(c) < 128 for c in nascosta)                   # console Windows con codifica vecchia: solo ASCII


# ---------------------------------------------------------------------
# Variabile d'ambiente
# ---------------------------------------------------------------------
def test_seed_demo_con_la_variabile_e_recupero_su_database_senza_account(con_variabile, monkeypatch, capsys):
    urls, app = con_variabile
    monkeypatch.setenv("CDE_DATABASE_URL_OWNER", urls.owner)
    with pytest.raises(SystemExit, match="Nessun account demo"):   # database appena migrato: niente da reimpostare
        cli.main(["demo-password"])
    monkeypatch.setenv(VARIABILE, DA_VARIABILE)
    cli.main(["seed-demo"])
    uscita = capsys.readouterr().out
    assert DA_VARIABILE not in uscita and VARIABILE in uscita    # non la ristampa, dice da dove viene
    with api(app) as client:
        for email in account_demo(urls):
            assert entra(client, email, VECCHIA_PASSWORD_PUBBLICA).status_code == 401, email
            assert entra(client, email, DA_VARIABILE).status_code == 200, email


@pytest.mark.parametrize("valore", [VECCHIA_PASSWORD_PUBBLICA, f" {VECCHIA_PASSWORD_PUBBLICA} ",
                                    VECCHIA_PASSWORD_PUBBLICA.upper(), "corta", "aaaaaaaaaaaaaaaaaaaa"])
def test_variabile_rifiutata_se_e_la_vecchia_password_o_troppo_debole(valore, monkeypatch, tmp_path):
    monkeypatch.setenv(VARIABILE, valore)
    with pytest.raises(SystemExit, match=VARIABILE):
        demo_password.scegli()

    # `cde dev` e `cde demo-password` si fermano PRIMA di accendere o toccare un database
    def mai(*_a, **_k):
        raise AssertionError("il database non andava nemmeno avviato")

    monkeypatch.setattr(dbadmin, "start_embedded", mai)
    monkeypatch.setattr(demo_password, "reimposta", mai)
    with pytest.raises(SystemExit, match=VARIABILE):
        cli.main(["dev", "--data-dir", str(tmp_path)])
    with pytest.raises(SystemExit, match=VARIABILE):
        cli.main(["demo-password", "--data-dir", str(tmp_path)])


# ---------------------------------------------------------------------
# Installazione esistente, nata con la vecchia password pubblica
# ---------------------------------------------------------------------
def test_installazione_esistente_corretta_al_primo_avvio(vecchio, stato, capsys):
    urls, app = vecchio
    demo = account_demo(urls)
    sostituiti = [e for e in demo if e != GIA_CAMBIATO]
    with api(app) as client:
        # PRIMA: la falla. Con la password del README si entra come amministratore della piattaforma.
        r = entra(client, PLATFORM, VECCHIA_PASSWORD_PUBBLICA)
        assert r.status_code == 200 and r.json()["status"] == "ok"
        me = client.get("/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
        assert me["is_platform_admin"] is True
        sessione_intruso = client.cookies.get("cde_rt")           # sessione aperta con la vecchia password
        assert entra(client, PERSONALE, VECCHIA_PASSWORD_PUBBLICA).status_code == 200
        sessione_personale = client.cookies.get("cde_rt")
        assert sessione_intruso and sessione_personale
        prima = {r[0]: r for r in fotografia(urls)}

        cli._account_demo(urls.owner, False, mostra=True)          # il passo di `cde dev` a database già popolato
        uscita = capsys.readouterr().out
        password = stato["password"] = password_nel_riquadro(uscita)
        assert password != VECCHIA_PASSWORD_PUBBLICA and VECCHIA_PASSWORD_PUBBLICA not in uscita
        assert f"Account: {len(sostituiti)}," in uscita
        # la passkey o l'app di autenticazione di un account sostituito viene segnalata: la password non la toglie
        assert "ATTENZIONE" in uscita and CON_FATTORE in uscita

        # DOPO: la vecchia password non entra più per nessun account demo, la nuova (una sola per tutti) sì
        for email in sostituiti:
            assert entra(client, email, VECCHIA_PASSWORD_PUBBLICA).status_code == 401, email
            assert entra(client, email, password).status_code == 200, email
        # la sessione aperta con la vecchia password è chiusa: non si rinnova
        client.cookies.clear()
        client.cookies.set("cde_rt", sessione_intruso, path="/auth")
        assert client.post("/auth/refresh").status_code == 401

        # l'account demo a cui qualcuno aveva già cambiato la password resta com'era
        dopo = {r[0]: r for r in fotografia(urls)}
        assert dopo[GIA_CAMBIATO] == prima[GIA_CAMBIATO]
        assert entra(client, GIA_CAMBIATO, SUA_PASSWORD).status_code == 200
        assert entra(client, GIA_CAMBIATO, password).status_code == 401
        # l'account con email vera non è demo: stessa impronta, stessa password (anche se è quella vecchia), e la
        # sua sessione resta aperta
        assert dopo[PERSONALE] == prima[PERSONALE]
        assert entra(client, PERSONALE, VECCHIA_PASSWORD_PUBBLICA).status_code == 200
        client.cookies.clear()
        client.cookies.set("cde_rt", sessione_personale, path="/auth")
        assert client.post("/auth/refresh").status_code == 200

        # nel registro di sicurezza resta scritto chi ha perso la password e perché
        with psycopg.connect(urls.owner) as conn:
            eventi = conn.execute("""SELECT count(*) FROM cde.security_events WHERE event_type = 'PASSWORD_RESET'
                                     AND details->>'reason' = 'vecchia_password_pubblica'""").fetchone()[0]
        assert eventi == len(sostituiti)

        # SECONDO AVVIO: idempotente, non scrive e non stampa nulla
        fermo = fotografia(urls)
        cli._account_demo(urls.owner, False, mostra=True)
        assert capsys.readouterr().out == "" and fotografia(urls) == fermo
        assert demo_password.sostituisci_vecchia_password(urls.owner) is None
        assert entra(client, PLATFORM, password).status_code == 200


def test_installazione_esistente_con_la_variabile(vecchio, stato, monkeypatch, capsys):
    """Con SKYTOWER_DEMO_PASSWORD la sostituzione mette quella, solo a chi aveva ancora la vecchia password."""
    urls, app = vecchio
    rimasti_indietro = ["com.admin@com.example", "des.lead@des.example"]
    with psycopg.connect(urls.owner) as conn, conn.transaction():      # come se questi due non fossero stati corretti
        conn.execute("UPDATE cde.users SET password_hash = %s WHERE email = ANY(%s)",
                     [PasswordHasher().hash(VECCHIA_PASSWORD_PUBBLICA), rimasti_indietro])
    monkeypatch.setenv(VARIABILE, DA_VARIABILE)
    cli._account_demo(urls.owner, False, mostra=True)
    uscita = capsys.readouterr().out
    assert DA_VARIABILE not in uscita and "Account: 2," in uscita
    with api(app) as client:
        for email in rimasti_indietro:
            assert entra(client, email, VECCHIA_PASSWORD_PUBBLICA).status_code == 401
            assert entra(client, email, DA_VARIABILE).status_code == 200
        assert entra(client, PLATFORM, stato["password"]).status_code == 200      # gli altri: quella di prima
        assert entra(client, PLATFORM, DA_VARIABILE).status_code == 401


# ---------------------------------------------------------------------
# Recupero: cde demo-password
# ---------------------------------------------------------------------
def test_cde_demo_password_recupero(vecchio, stato, monkeypatch, capsys):
    urls, app = vecchio
    monkeypatch.setenv("CDE_DATABASE_URL_OWNER", urls.owner)       # il database di prova, mai quello di `cde dev`
    demo = account_demo(urls)
    with api(app) as client:
        assert entra(client, PLATFORM, stato["password"]).status_code == 200
        sessione = client.cookies.get("cde_rt")
        personale = [r for r in fotografia(urls) if r[0] == PERSONALE]

        cli.main(["demo-password"])
        nuova = password_nel_riquadro(capsys.readouterr().out)
        assert nuova not in (stato["password"], VECCHIA_PASSWORD_PUBBLICA, DA_VARIABILE, SUA_PASSWORD)
        # tutti gli account demo, anche quello con una password sua: chi ha perso la password deve poter rientrare
        for email in demo:
            assert entra(client, email, nuova).status_code == 200, email
        for vecchia in (stato["password"], VECCHIA_PASSWORD_PUBBLICA, DA_VARIABILE):
            assert entra(client, PLATFORM, vecchia).status_code == 401
        assert entra(client, GIA_CAMBIATO, SUA_PASSWORD).status_code == 401
        client.cookies.clear()
        client.cookies.set("cde_rt", sessione, path="/auth")
        assert client.post("/auth/refresh").status_code == 401         # sessioni di prima chiuse
        # l'account con email vera resta fuori anche dal recupero
        assert [r for r in fotografia(urls) if r[0] == PERSONALE] == personale
        assert entra(client, PERSONALE, VECCHIA_PASSWORD_PUBBLICA).status_code == 200

        # con la variabile il recupero mette quella (e non la ristampa)
        monkeypatch.setenv(VARIABILE, DA_VARIABILE)
        cli.main(["demo-password"])
        assert DA_VARIABILE not in capsys.readouterr().out
        assert entra(client, PLATFORM, DA_VARIABILE).status_code == 200
        assert entra(client, PLATFORM, nuova).status_code == 401


# ---------------------------------------------------------------------
# Nessun predefinito pubblico rimasto
# ---------------------------------------------------------------------
def test_seed_senza_password_non_esiste_piu():
    with pytest.raises(TypeError):
        demo_seed.seed("postgresql://mai-contattato/niente")       # manca password=: errore prima di collegarsi


def test_strumenti_demo_la_password_va_data(monkeypatch):
    """`cde demo-contenuti` (e gli altri strumenti che entrano dall'API) non hanno più la password pubblica come
    predefinito: --password, oppure SKYTOWER_DEMO_PASSWORD, oppure si fermano spiegando come averla."""
    chiamate = []

    def populate_finto(api, password):
        chiamate.append(password)
        return {"project_id": "x", "documents": 0, "errors": []}

    monkeypatch.setattr(demo_content, "populate", populate_finto)
    with pytest.raises(SystemExit, match="cde demo-password"):
        cli.main(["demo-contenuti"])
    assert chiamate == []
    cli.main(["demo-contenuti", "--password", SUA_PASSWORD])
    monkeypatch.setenv(VARIABILE, DA_VARIABILE)
    cli.main(["demo-contenuti"])
    assert chiamate == [SUA_PASSWORD, DA_VARIABILE]


def test_la_vecchia_password_non_e_scritta_in_nessun_altro_file_python():
    """Sentinella: la costante resta solo in ``demo_seed.py`` (per rifiutarla, per trovarla nei database e per i
    test). Se ricompare come predefinito in un comando o in uno strumento, questo test lo dice."""
    radice = Path(demo_seed.__file__).resolve().parents[4]             # skytower/
    cartelle = [radice / "apps" / "api" / "cde_api", radice / "tooling", radice / "infra" / "load",
                radice / "infra" / "docker" / "strumenti"]
    trovata = [str(f.relative_to(radice)) for cartella in cartelle for f in cartella.rglob("*.py")
               if VECCHIA_PASSWORD_PUBBLICA in f.read_text(encoding="utf-8")]
    assert trovata == [str(Path("apps/api/cde_api/tooling/demo_seed.py"))]
