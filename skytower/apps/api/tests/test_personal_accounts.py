# "><(((º> sabusabu <º)))><"
"""Account personali di `cde dev`: salvati dal database su file e rimessi dopo che il database è stato
ricreato, con la stessa password; gli utenti demo (*.example) restano fuori."""
from __future__ import annotations

import json

import psycopg
from argon2 import PasswordHasher
from test_api_auth import login

from cde_api.tooling import personal_accounts

EMAIL = "persona.vera@studio-prova.it"
PASSWORD = "Sempre-la-stessa-42"  # noqa: S105 - password di prova del test


def test_account_personale_sopravvive_al_reset(client, api_world, tmp_path):
    urls, w = api_world
    path = tmp_path / personal_accounts.FILENAME
    with psycopg.connect(urls.owner, autocommit=True) as conn:
        assert personal_accounts.upsert(conn, w.orgs["COM"], EMAIL, "Persona", "Vera", PasswordHasher().hash(PASSWORD))
    try:
        assert login(client, EMAIL, PASSWORD).json()["status"] == "ok"
        assert personal_accounts.export(urls.owner, path) >= 1
        saved = json.loads(path.read_text(encoding="utf-8"))
        assert [a["email"] for a in saved] == [EMAIL]                  # niente utenti demo
        assert saved[0]["password_hash"].startswith("$argon2") and PASSWORD not in path.read_text(encoding="utf-8")

        # "reset": l'utente sparisce dal database (qui lo si rende irriconoscibile: gli eventi sono append-only)
        with psycopg.connect(urls.owner, autocommit=True) as conn:
            conn.execute("UPDATE cde.users SET email = 'sparito-' || id || '@x.example', status = 'DISABLED' "
                         "WHERE email = %s", [EMAIL])
        assert login(client, EMAIL, PASSWORD).status_code == 401
        assert personal_accounts.restore(urls.owner, path) == [EMAIL]
        assert login(client, EMAIL, PASSWORD).json()["status"] == "ok"   # stessa password di prima
        with psycopg.connect(urls.owner) as conn:
            assert conn.execute(
                """SELECT count(*) FROM cde.project_memberships m JOIN cde.users u ON u.id = m.user_id
                   JOIN cde.roles r ON r.id = m.role_id WHERE u.email = %s AND r.code = 'PROJECT_ADMIN'""",
                [EMAIL]).fetchone()[0] >= 1
        assert personal_accounts.restore(urls.owner, path) == [EMAIL]     # idempotente
    finally:
        with psycopg.connect(urls.owner, autocommit=True) as conn:
            conn.execute("UPDATE cde.users SET status = 'DISABLED' WHERE email = %s", [EMAIL])


def test_file_assente_o_rovinato(api_world, tmp_path):
    urls, _ = api_world
    assert personal_accounts.restore(urls.owner, tmp_path / "manca.json") == []
    broken = tmp_path / "rotto.json"
    broken.write_text("{non json", encoding="utf-8")
    assert personal_accounts.restore(urls.owner, broken) == []


def test_account_collegato_al_portale_non_e_personale(api_world, tmp_path):
    """Scelta 1a del 09/12/2026 (pre-collaudo U59): un account collegato al portale con una password non diventa
    «account personale». Se era già nel file (versione precedente) ne esce al primo export, e restore non lo riattiva
    né lo rende Project Admin anche se il file lo contiene ancora."""
    urls, w = api_world
    path = tmp_path / personal_accounts.FILENAME
    collegato, personale = "m.prova.portale@cosedilspa.com", "solo.skytower@studio-prova.it"
    hash_ = PasswordHasher().hash(PASSWORD)
    with psycopg.connect(urls.owner, autocommit=True) as conn:
        personal_accounts.upsert(conn, w.orgs["COM"], collegato, "M", "Prova", hash_, org_admin=False, platform_admin=False)
        personal_accounts.upsert(conn, w.orgs["COM"], personale, "Solo", "SkyTower", hash_, org_admin=False,
                                 platform_admin=False)
        conn.execute("UPDATE cde.users SET portale_username = 'm.prova.portale' WHERE email = %s", [collegato])
    try:
        # file scritto dalla versione di prima: c'è anche l'account del portale
        path.write_text(json.dumps([{"email": collegato, "first_name": "M", "last_name": "Prova", "org": "COM",
                                     "password_hash": hash_, "is_org_admin": True, "is_platform_admin": False}]),
                        encoding="utf-8")
        assert personal_accounts.export(urls.owner, path) >= 1
        salvati = [a["email"] for a in json.loads(path.read_text(encoding="utf-8"))]
        assert personale in salvati and collegato not in salvati      # ripulito il file già salvato

        # il portale lo disattiva; anche con il vecchio file, il riavvio di `cde dev` non lo riattiva
        with psycopg.connect(urls.owner, autocommit=True) as conn:
            conn.execute("UPDATE cde.users SET status = 'DISABLED' WHERE email = %s", [collegato])
            conn.execute("""DELETE FROM cde.project_memberships WHERE user_id = (SELECT id FROM cde.users WHERE email = %s)""",
                         [collegato])
        path.write_text(json.dumps([{"email": collegato, "first_name": "M", "last_name": "Prova", "org": "COM",
                                     "password_hash": hash_, "is_org_admin": True, "is_platform_admin": False}]),
                        encoding="utf-8")
        assert personal_accounts.restore(urls.owner, path) == []
        with psycopg.connect(urls.owner) as conn:
            stato, admin, ruoli = conn.execute(
                """SELECT u.status, u.is_org_admin, (SELECT count(*) FROM cde.project_memberships m WHERE m.user_id = u.id)
                   FROM cde.users u WHERE u.email = %s""", [collegato]).fetchone()
        assert (stato, admin, ruoli) == ("DISABLED", False, 0)
    finally:
        with psycopg.connect(urls.owner, autocommit=True) as conn:
            conn.execute("""DELETE FROM cde.project_memberships WHERE user_id IN
                            (SELECT id FROM cde.users WHERE email = ANY(%s))""", [[collegato, personale]])
            conn.execute("UPDATE cde.users SET status = 'DISABLED', portale_username = NULL WHERE email = ANY(%s)",
                         [[collegato, personale]])
