# "><(((º> sabusabu <º)))><"
"""Amministrazione database: Postgres embedded per sviluppo/test, bootstrap ruoli, migrazioni.

In AWS (RDS) il database e i ruoli li crea `cde bootstrap-db` con l'utente master, che scrive i DSN
in Secrets Manager (bootstrap_to_secrets): le password non passano mai da terminale o log.
"""
from __future__ import annotations

import os
import secrets
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit, urlunsplit

import psycopg
from psycopg import sql
from yoyo import get_backend, read_migrations

REPO_ROOT = Path(__file__).resolve().parents[4]
MIGRATIONS_DIR = REPO_ROOT / "db" / "migrations"

DB_ROLES = ("cde_owner", "cde_app", "cde_auth", "cde_worker")


@dataclass(frozen=True)
class DbUrls:
    owner: str
    app: str
    auth: str
    worker: str


def _attesa_avvio_sec() -> float:
    """Secondi concessi al Postgres embedded per diventare pronto (`CDE_PG_ATTESA_SEC`, predefinito 180)."""
    try:
        return max(0.0, float(os.environ.get("CDE_PG_ATTESA_SEC", "180")))
    except ValueError:
        return 180.0


def _attendi_postgres_pronto(pgdata: Path, attesa_sec: float, *, leggi=None, dormi=time.sleep,
                             orologio=time.monotonic) -> bool:
    """Aspetta che il Postgres già lanciato su `pgdata` dichiari `ready` in `postmaster.pid`.

    Restituisce True appena è pronto; False se il processo non c'è più (avvio fallito davvero) o se
    `attesa_sec` scade. `leggi`, `dormi` e `orologio` si sostituiscono nei test: di norma `leggi` è
    `pgserver.utils.PostmasterInfo.read_from_pgdata`, che dà None finché il file non è scritto per intero.
    """
    if leggi is None:
        from pgserver.utils import PostmasterInfo
        leggi = PostmasterInfo.read_from_pgdata
    scadenza = orologio() + attesa_sec
    visto = False  # il postmaster si è fatto vedere almeno una volta
    while True:
        try:
            info = leggi(pgdata)
        except (OSError, ValueError, IndexError, KeyError):
            info = None  # postmaster.pid letto a metà scrittura, o tenuto aperto da antivirus/OneDrive
        if info is not None and info.is_running():
            visto = True
            if info.status == "ready":
                return True
        elif visto:
            return False  # era partito e non c'è più: inutile aspettare la scadenza
        if orologio() >= scadenza:
            return False
        dormi(1.0)


def start_embedded(data_dir: Path, cleanup_mode: str | None = "stop") -> str:
    """Avvia (o riaggancia) un Postgres 16 embedded e restituisce l'URI superuser.

    pgserver concede a `pg_ctl start` 10 secondi fissi. Dopo una chiusura forzata (libera-porta.bat e la
    chiusura della finestra uccidono l'albero dei processi) Postgres rifà il recovery e l'fsync di tutta la
    cartella dati; in una cartella sincronizzata da OneDrive o sorvegliata dall'antivirus bastano le
    "sharing violation" sui file per portarlo a 30-40 secondi. In quel caso pgserver alza TimeoutExpired,
    ma Postgres resta acceso e finisce di partire da solo: prima `cde dev` moriva lì, lasciando la SPA
    senza API (500 "Internal Server Error" su ogni chiamata) finché non la si rilanciava una seconda volta.
    Qui si aspetta che diventi pronto (`CDE_PG_ATTESA_SEC`, 180 s) e ci si riaggancia.
    """
    import pgserver  # dipendenza solo di sviluppo

    data_dir.parent.mkdir(parents=True, exist_ok=True)
    try:
        server = pgserver.get_server(str(data_dir), cleanup_mode=cleanup_mode)
    except subprocess.TimeoutExpired:
        pgdata = data_dir.expanduser().resolve()
        # pgserver registra l'istanza prima di avviare Postgres: quella rimasta a metà va tolta, altrimenti
        # get_server la restituirebbe così com'è (senza dati del postmaster) invece di riagganciarsi.
        pgserver.PostgresServer._instances.pop(pgdata, None)
        print(f"Postgres embedded lento a partire (recovery dopo una chiusura forzata?): "
              f"attendo fino a {_attesa_avvio_sec():.0f} s ...", flush=True)
        if not _attendi_postgres_pronto(pgdata, _attesa_avvio_sec()):
            raise
        server = pgserver.get_server(str(data_dir), cleanup_mode=cleanup_mode)
    return server.get_uri()


def with_credentials(uri: str, user: str, password: str, dbname: str) -> str:
    """URI di `uri` con altro utente, password e database.

    Su Linux e macOS il Postgres embedded ascolta su un socket: pgserver restituisce `postgresql://…@/db?host=/cartella`,
    senza nome host. Lì l'host va lasciato vuoto: con `127.0.0.1` libpq seguirebbe comunque `?host=`, ma yoyo (le
    migrazioni) dà la precedenza al nome host e cercherebbe un Postgres sulla porta 5432, che non c'è.
    """
    parts = urlsplit(uri)
    host = parts.hostname or ("" if "host" in parse_qs(parts.query) else "127.0.0.1")
    netloc = f"{quote(user)}:{quote(password)}@{host}" + (f":{parts.port}" if parts.port else "")
    return urlunsplit((parts.scheme, netloc, f"/{dbname}", parts.query, ""))


def bootstrap(superuser_uri: str, dbname: str, passwords: dict[str, str], *, recreate: bool = False) -> DbUrls:
    """Crea i ruoli applicativi e il database di proprietà di cde_owner (idempotente)."""
    with psycopg.connect(superuser_uri, autocommit=True) as conn:
        for role in DB_ROLES:
            exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", [role]).fetchone()
            stmt = "ALTER ROLE {} WITH LOGIN PASSWORD {}" if exists else "CREATE ROLE {} WITH LOGIN PASSWORD {}"
            conn.execute(sql.SQL(stmt).format(sql.Identifier(role), sql.Literal(passwords[role])))
        # RDS: il master non è superuser e per creare il database di cde_owner deve poterne assumere il ruolo
        if not conn.execute("SELECT rolsuper FROM pg_roles WHERE rolname = current_user").fetchone()[0]:
            conn.execute("GRANT cde_owner TO CURRENT_USER")
        # cde_owner esegue le migrazioni ma non è superuser: la RLS resta significativa per gli altri
        conn.execute("ALTER ROLE cde_app SET search_path = cde, public")
        conn.execute("ALTER ROLE cde_auth SET search_path = cde, public")
        conn.execute("ALTER ROLE cde_worker SET search_path = jobs, cde, public")

        if recreate:
            conn.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(dbname)))
        if not conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", [dbname]).fetchone():
            conn.execute(sql.SQL("CREATE DATABASE {} OWNER cde_owner").format(sql.Identifier(dbname)))
        conn.execute(sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(sql.Identifier(dbname)))
        conn.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO cde_app, cde_auth, cde_worker").format(sql.Identifier(dbname)))

    return DbUrls(
        owner=with_credentials(superuser_uri, "cde_owner", passwords["cde_owner"], dbname),
        app=with_credentials(superuser_uri, "cde_app", passwords["cde_app"], dbname),
        auth=with_credentials(superuser_uri, "cde_auth", passwords["cde_auth"], dbname),
        worker=with_credentials(superuser_uri, "cde_worker", passwords["cde_worker"], dbname),
    )


def bootstrap_to_secrets(superuser_uri: str, dbname: str, secret_prefix: str, secretsmanager) -> list[str]:
    """Bootstrap con password casuali nuove e DSN salvati nei segreti `<prefix>/<ruolo>`.

    Rieseguirlo ruota le password: i task in esecuzione vanno riavviati per leggere i nuovi DSN.
    Restituisce i nomi dei segreti aggiornati (mai i valori)."""
    passwords = {role: secrets.token_urlsafe(32) for role in DB_ROLES}
    urls = bootstrap(superuser_uri, dbname, passwords)
    updated = []
    for role in DB_ROLES:
        name = f"{secret_prefix}/{role}"
        secretsmanager.put_secret_value(SecretId=name, SecretString=getattr(urls, role.removeprefix("cde_")))
        updated.append(name)
    return updated


def ensure_job_queue_schema(owner_uri: str) -> bool:
    """Crea lo schema della coda Procrastinate in `jobs` (una volta). True se creato ora.

    Gli aggiornamenti di versione di Procrastinate richiedono le sue migrazioni dedicate
    (`procrastinate schema --migrations-path`): da applicare come migrazione yoyo quando si aggiorna.
    """
    from procrastinate.schema import SchemaManager

    with psycopg.connect(owner_uri, autocommit=True) as conn:
        conn.execute("CREATE SCHEMA IF NOT EXISTS jobs")
        created = conn.execute("SELECT to_regclass('jobs.procrastinate_jobs') IS NULL").fetchone()[0]
        if created:
            with conn.transaction():
                conn.execute("SET LOCAL search_path = jobs")
                conn.execute(SchemaManager.get_schema())
        conn.execute("REVOKE ALL ON SCHEMA jobs FROM PUBLIC")
        conn.execute("GRANT USAGE ON SCHEMA jobs TO cde_worker")
        conn.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA jobs TO cde_worker")
        conn.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA jobs TO cde_worker")
        conn.execute("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA jobs TO cde_worker")
    return created


def migrate(owner_uri: str, migrations_dir: Path = MIGRATIONS_DIR) -> list[str]:
    """Applica le migrazioni mancanti come cde_owner. Restituisce gli id applicati."""
    ensure_job_queue_schema(owner_uri)
    backend = get_backend(owner_uri.replace("postgresql://", "postgresql+psycopg://", 1))
    migrations = read_migrations(str(migrations_dir))
    with backend.lock():
        pending = backend.to_apply(migrations)
        backend.apply_migrations(pending)
    return [m.id for m in pending]


def rollback_all(owner_uri: str, migrations_dir: Path = MIGRATIONS_DIR) -> None:
    backend = get_backend(owner_uri.replace("postgresql://", "postgresql+psycopg://", 1))
    migrations = read_migrations(str(migrations_dir))
    with backend.lock():
        backend.rollback_migrations(backend.to_rollback(migrations))
