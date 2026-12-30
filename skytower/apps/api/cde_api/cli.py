# "><(((º> sabusabu <º)))><"
"""Comandi di sviluppo e operativi.

  cde dev            Postgres embedded + S3 emulato (salvato su disco) + migrazioni + dati demo + worker + API :8100
  cde worker         worker Procrastinate (verifica file) — CDE_DATABASE_URL_WORKER
  cde migrate        applica le migrazioni (CDE_DATABASE_URL_OWNER)
  cde bootstrap-db   RDS: crea database e ruoli, DSN in Secrets Manager (CDE_DB_MASTER_USER/_PASSWORD)
  cde seed-demo      carica il dataset dimostrativo (CDE_DATABASE_URL_OWNER)
  cde demo-password  nuova password agli account demo *.example, stampata una volta (per chi ha perso quella dell'avvio)
  cde utente-dev     account personale nell'ambiente dev (password da CDE_NUOVA_PWD, mai su file)
  cde utente-tecnico utente tecnico delle altre app della suite (CDE_SUITE_USER_EMAIL), su un solo progetto
  cde genera-ifc     modello IFC4 complesso (padiglione di sei livelli) per provare il viewer BIM
  cde genera-dxf     pianta DXF di prova (layer, blocchi, quote) per il viewer DWG
  cde workflow-rda   processo RdA → gara → affidamento in un progetto (--progetto GALFOR)
  cde genera-glb     modello glTF binario (come da Blender) per provare il viewer 3D
  cde genera-galleria  modello IFC4 di una galleria stradale (conci, impianti, imbocchi)

Password degli account demo (prove di sicurezza del 30/12/2026): non è più una costante pubblica. `cde dev` e
`cde seed-demo` usano SKYTOWER_DEMO_PASSWORD oppure una casuale mostrata una volta (tooling/demo_password.py).
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import threading
from pathlib import Path
from urllib.parse import quote

from .tooling import dbadmin, demo_password, demo_seed, dev_s3, personal_accounts

DEV_DIR = dbadmin.REPO_ROOT / ".devdata"
DEV_PASSWORDS = {"cde_owner": "dev-owner", "cde_app": "dev-app", "cde_auth": "dev-auth", "cde_worker": "dev-worker"}
DEV_S3_PORT = 9100


def _owner_url() -> str:
    url = os.environ.get("CDE_DATABASE_URL_OWNER")
    if not url:
        sys.exit("Impostare CDE_DATABASE_URL_OWNER")
    return url


def cmd_dev(args) -> None:
    import psycopg
    import uvicorn

    # SKYTOWER_DEMO_PASSWORD sbagliata (la vecchia password pubblica, o troppo debole): ci si ferma subito, prima di
    # accendere Postgres, invece di scoprirlo dopo minuti di avvio (demo_password.da_ambiente esce con il motivo).
    demo_password.da_ambiente()
    data_dir = args.data_dir
    s3_state = data_dir / "s3-state.pkl"          # file dell'S3 emulato: vanno e vengono con il database
    if args.reset:
        s3_state.unlink(missing_ok=True)
        shutil.rmtree(data_dir / "s3-oggetti", ignore_errors=True)     # i contenuti (dev_s3.cartella_oggetti)
    personal = data_dir / personal_accounts.FILENAME
    superuser = dbadmin.start_embedded(data_dir / "pg", cleanup_mode=None)
    urls = dbadmin.bootstrap(superuser, "cde", DEV_PASSWORDS, recreate=False)
    personal_accounts.export(urls.owner, personal)           # anche la password cambiata dall'app
    if args.reset:
        urls = dbadmin.bootstrap(superuser, "cde", DEV_PASSWORDS, recreate=True)
    applied = dbadmin.migrate(urls.owner)
    print(f"Migrazioni applicate: {applied or 'nessuna (schema aggiornato)'}")
    with psycopg.connect(urls.owner) as conn:
        empty = conn.execute("SELECT count(*) FROM cde.organizations").fetchone()[0] == 0
        orphans = not s3_state.exists() and conn.execute("SELECT EXISTS (SELECT 1 FROM cde.file_objects)").fetchone()[0]
    if orphans:
        print("ATTENZIONE: documenti nel database ma file dell'S3 emulato non salvati (versione precedente): "
              "non si apriranno. Ripartire con 'cde dev --reset'.")
    # la password si stampa solo su una console vera: rediretta su un file di log (o letta da un altro programma)
    # resterebbe scritta lì, e allora si recupera con `cde demo-password`
    _account_demo(urls.owner, empty, mostra=sys.stdout.isatty())
    restored = personal_accounts.restore(urls.owner, personal)
    if restored:
        print("Account personali pronti (stessa password di sempre):", ", ".join(restored))

    s3 = dev_s3.start(args.s3_port, s3_state)
    os.environ.update({
        "CDE_ENV": "dev",
        "CDE_DATABASE_URL_APP": urls.app,
        "CDE_DATABASE_URL_AUTH": urls.auth,
        "CDE_DATABASE_URL_WORKER": urls.worker,
        "CDE_LOCAL_SECRETS_DIR": str(data_dir / "secrets"),
        "CDE_COOKIE_SECURE": "false",
        "CDE_REFRESH_COOKIE_PATH": "/api/auth",
        "CDE_S3_ENDPOINT_URL": s3,
    })
    # in sviluppo il derivato .glb si vede già con il modello demo da 4 padiglioni (2,4 MB)
    os.environ.setdefault("CDE_IFC_DERIVATIVE_MIN_BYTES", str(2 * 1024 ** 2))
    from .config import get_settings
    from .storage import Storage

    get_settings.cache_clear()
    Storage(get_settings()).ensure_bucket()
    print(f"S3 emulato su {s3} (bucket {get_settings().s3_bucket})")

    if not args.no_worker:
        from .worker import run_worker

        threading.Thread(target=run_worker, name="cde-worker", daemon=True).start()
    uvicorn.run("cde_api.main:create_app", factory=True, host=args.host, port=args.port, reload=False)


def _account_demo(owner_url: str, vuoto: bool, *, mostra: bool) -> None:
    """Il passo di `cde dev` sugli account demo (`*.example`), prima di accendere l'API.

    Prove di sicurezza del 30/12/2026: qui si caricava il seed con la password pubblica del README e la si
    ristampava a ogni installazione, quindi chiunque arrivasse alla pagina di login entrava come
    platform@com.example, amministratore della piattaforma. Ora:
      - ``vuoto`` (database appena creato): seed con SKYTOWER_DEMO_PASSWORD oppure con una password casuale, mostrata
        una volta nel riquadro di ``demo_password.avviso`` e non salvata;
      - database già popolato (installazione nata prima della correzione): gli account demo che accettano ancora la
        vecchia password ne ricevono una nuova e le loro sessioni vengono chiuse. Succede una volta sola: agli avvii
        successivi ``demo_password.sostituisci_vecchia_password`` non trova più nessuno e non scrive né stampa nulla.
    ``mostra`` falso: la password casuale non si scrive nell'output (vedi ``cmd_dev``)."""
    if vuoto:
        scelta = demo_password.scegli()
        world = demo_seed.seed(owner_url, password=scelta.password)
        print(demo_password.avviso(demo_password.Esito(scelta, sorted(world.emails.values())),
                                   "Dati demo caricati in un database nuovo.", mostra=mostra), flush=True)
        for key, email in world.emails.items():
            print(f"  {key:<14} {email}")
        return
    sostituiti = demo_password.sostituisci_vecchia_password(owner_url)
    if sostituiti:
        print(demo_password.avviso(sostituiti, "Questi account demo accettavano ancora la vecchia password pubblica "
                                               "(era scritta nel README): sostituita.", mostra=mostra), flush=True)


def cmd_worker(_args) -> None:
    from .worker import run_worker

    run_worker()


def cmd_migrate(_args) -> None:
    print(dbadmin.migrate(_owner_url()))


def cmd_bootstrap_db(args) -> None:
    import boto3

    user, password = os.environ.get("CDE_DB_MASTER_USER"), os.environ.get("CDE_DB_MASTER_PASSWORD")
    if not (user and password):
        sys.exit("Impostare CDE_DB_MASTER_USER e CDE_DB_MASTER_PASSWORD")
    superuser = (f"postgresql://{quote(user)}:{quote(password)}@{args.host}:{args.port}/postgres"
                 f"?sslmode={args.sslmode}")
    sm = boto3.client("secretsmanager", region_name=os.environ.get("CDE_AWS_REGION", "eu-south-1"))
    for name in dbadmin.bootstrap_to_secrets(superuser, args.dbname, args.secret_prefix, sm):
        print("segreto aggiornato:", name)
    print("Migrazioni:", dbadmin.migrate(_dsn_from(sm, f"{args.secret_prefix}/cde_owner")) or "nessuna")


def _dsn_from(sm, secret_id: str) -> str:
    return sm.get_secret_value(SecretId=secret_id)["SecretString"]


def cmd_seed(_args) -> None:
    """Dataset demo su un database indicato a mano (collaudo, staging). Come `cde dev`: la password degli account è
    SKYTOWER_DEMO_PASSWORD oppure una casuale stampata qui una volta, mai più quella pubblica del README (prove di
    sicurezza del 30/12/2026). Qui si stampa sempre: il comando lo lancia una persona, che deve poterla leggere."""
    scelta = demo_password.scegli()
    world = demo_seed.seed(_owner_url(), password=scelta.password)
    print(f"Progetto demo {world.project_id}")
    print(demo_password.avviso(demo_password.Esito(scelta, sorted(world.emails.values())),
                               "Dati demo caricati.", mostra=True), flush=True)


def cmd_demo_password(args) -> None:
    """Recupero della password degli account demo (`*.example`): ne imposta una nuova a tutti, chiude le loro
    sessioni e la stampa. Serve a chi ha perso quella che `cde dev` mostra una volta sola al primo avvio (il
    lanciatore può girare in una finestra nascosta, vedi avvia.vbs).

    Lavora sul database, non passa dall'API: chi ha il PC la recupera sempre, chi sta in rete no (prove di sicurezza
    del 30/12/2026). Con SKYTOWER_DEMO_PASSWORD impostata mette quella invece di una casuale. Gli account personali
    (email vera) non si toccano. Si può lanciare anche con SkyTower acceso.

    Database: CDE_DATABASE_URL_OWNER se c'è (un server vero), altrimenti quello di `cde dev` (--data-dir)."""
    demo_password.da_ambiente()                 # variabile non accettabile: fuori subito, prima di toccare il database
    owner = os.environ.get("CDE_DATABASE_URL_OWNER")
    if not owner:
        superuser = dbadmin.start_embedded(args.data_dir / "pg", cleanup_mode=None)
        owner = dbadmin.bootstrap(superuser, "cde", DEV_PASSWORDS, recreate=False).owner
    esito = demo_password.reimposta(owner)
    if esito is None:
        sys.exit("Nessun account demo (*.example) con una password in questo database: niente da reimpostare")
    print(demo_password.avviso(esito, "Nuova password impostata agli account demo.", mostra=True), flush=True)


def cmd_dev_user(args) -> None:
    """Crea un account amministratore nell'ambiente `cde dev` o ne cambia la password; resta anche dopo i reset.

    La password arriva solo da CDE_NUOVA_PWD: non compare su file, nella riga di comando né nei log
    (in .devdata/account-personali.json finisce solo la sua impronta argon2, come nel database).

    Con --solo-organizzazione (17/12/2026) l'account è amministratore dell'organizzazione e Project Admin
    dei suoi progetti, ma non della piattaforma: così può entrare dal portale senza password (/auth/portale
    e le rotte /suite rifiutano i platform admin, ADR-47). La scelta resta nel file degli account personali
    e vale anche dopo i reset.
    """
    import psycopg
    from argon2 import PasswordHasher

    from .config import get_settings
    from .errors import ApiError
    from .modules.auth import validate_password

    password, email = os.environ.get("CDE_NUOVA_PWD", ""), args.email.lower()
    if not password:
        sys.exit("Impostare CDE_NUOVA_PWD con la password dell'account")
    try:
        validate_password(password, email, get_settings().password_min_length)
    except ApiError as exc:
        sys.exit(f"Password non accettata: {exc.message}")
    if args.solo_verifica:                       # il lanciatore controlla la password prima di avviare tutto
        print("Password accettata")
        return
    superuser = dbadmin.start_embedded(args.data_dir / "pg", cleanup_mode=None)
    urls = dbadmin.bootstrap(superuser, "cde", DEV_PASSWORDS, recreate=False)
    pwd_hash = PasswordHasher().hash(password)
    with psycopg.connect(urls.owner) as conn, conn.transaction():
        org = conn.execute("SELECT id FROM cde.organizations WHERE code = %s", [args.org]).fetchone()
        if org is None:
            sys.exit(f"Organizzazione {args.org} non trovata")
        created = personal_accounts.upsert(conn, org[0], email, args.nome, args.cognome, pwd_hash,
                                           platform_admin=not args.solo_organizzazione)
    personal_accounts.export(urls.owner, args.data_dir / personal_accounts.FILENAME)
    print(f"Account {email} pronto ({'creato' if created else 'password aggiornata'}), anche dopo i reset")


def cmd_utente_tecnico(args) -> None:
    """L'utente a nome del quale girano le chiamate delle altre app della suite quando l'utente del portale
    non è un utente SkyTower (CDE_SUITE_USER_EMAIL, vedi modules/suite.py). Serve per esempio al Ponte Trimble
    per trasferire archivi di documenti.

    Volutamente stretto, perché il token della suite è condiviso fra le app:
      - NON amministratore di organizzazione né della piattaforma (la suite rifiuta comunque i platform admin);
      - un solo ruolo (predefinito DESIGNER: legge, scrive, scarica) su UN solo progetto;
      - password casuale, non salvata né mostrata: non entra dal sito, lavora solo tramite le rotte /suite.
    Con --commessa imposta anche il codice commessa del progetto (scheda Suite), che le app usano per trovarlo.

    Database: CDE_DATABASE_URL_OWNER se c'è (un server vero), altrimenti quello di `cde dev` (--data-dir).
    Si può rilanciare: aggiorna ruolo e progetto senza creare doppioni.
    """
    import secrets

    import psycopg
    from argon2 import PasswordHasher
    from psycopg.rows import dict_row

    owner = os.environ.get("CDE_DATABASE_URL_OWNER")
    if not owner:
        superuser = dbadmin.start_embedded(args.data_dir / "pg", cleanup_mode=None)
        owner = dbadmin.bootstrap(superuser, "cde", DEV_PASSWORDS, recreate=False).owner
    email = args.email.strip().lower()
    with psycopg.connect(owner, row_factory=dict_row) as conn, conn.transaction():
        org = conn.execute("SELECT id FROM cde.organizations WHERE code = %s", [args.org]).fetchone()
        if org is None:
            sys.exit(f"Organizzazione {args.org} non trovata")
        progetto = conn.execute("SELECT id, code, name FROM cde.projects WHERE code = %s OR id::text = %s",
                                [args.progetto, args.progetto]).fetchone()
        if progetto is None:
            sys.exit(f"Progetto {args.progetto} non trovato (codice o id)")
        ruolo = conn.execute("SELECT id FROM cde.roles WHERE project_id IS NULL AND code = %s", [args.ruolo]).fetchone()
        if ruolo is None:
            sys.exit(f"Ruolo {args.ruolo} non trovato")
        utente = conn.execute("SELECT id, organization_id, is_platform_admin FROM cde.users WHERE lower(email) = %s",
                              [email]).fetchone()
        if utente and (utente["organization_id"] != org["id"] or utente["is_platform_admin"]):
            sys.exit(f"{email} esiste già in un'altra organizzazione o è amministratore della piattaforma: "
                     "scegliere un'altra email per l'utente tecnico")
        if utente is None:
            utente = conn.execute(
                """INSERT INTO cde.users (organization_id, email, first_name, last_name, password_hash, status,
                                          is_org_admin, is_platform_admin, password_changed_at)
                   VALUES (%s, %s, %s, %s, %s, 'ACTIVE', false, false, now()) RETURNING id""",
                [org["id"], email, args.nome, args.cognome, PasswordHasher().hash(secrets.token_urlsafe(48))]).fetchone()
            creato = True
        else:
            conn.execute("UPDATE cde.users SET status = 'ACTIVE', is_org_admin = false WHERE id = %s", [utente["id"]])
            creato = False
        gia = conn.execute("SELECT 1 FROM cde.project_memberships WHERE project_id = %s AND user_id = %s",
                           [progetto["id"], utente["id"]]).fetchone()
        if gia:
            conn.execute("UPDATE cde.project_memberships SET role_id = %s WHERE project_id = %s AND user_id = %s",
                         [ruolo["id"], progetto["id"], utente["id"]])
        else:
            conn.execute("INSERT INTO cde.project_memberships (project_id, user_id, role_id) VALUES (%s, %s, %s)",
                         [progetto["id"], utente["id"], ruolo["id"]])
        if args.commessa:
            conn.execute("""UPDATE cde.projects SET settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('commessa', %s::text)
                            WHERE id = %s""", [args.commessa.strip(), progetto["id"]])
    print(f"Utente tecnico {email} {'creato' if creato else 'aggiornato'}: {args.ruolo} su {progetto['code']} ({progetto['name']})"
          + (f", commessa {args.commessa.strip()}" if args.commessa else ""))
    print(f"Avviare SkyTower con CDE_SUITE_USER_EMAIL={email}")


def cmd_workflow_rda(args) -> None:
    """Modello di processo "RdA → gara → affidamento" (ADR-48) e processo di prova in un progetto, via API."""
    from .tooling import workflow_rda

    password = demo_password.per_gli_strumenti(args.password)      # --password o SKYTOWER_DEMO_PASSWORD
    if args.in_libreria:   # copia nella libreria dell'organizzazione proprietaria (ADR-50)
        workflow_rda.in_libreria(args.api, password, args.progetto)
    else:
        workflow_rda.carica(args.api, password, args.progetto, args.rimuovi)


def cmd_ifc(args) -> None:
    from .tooling import ifc_complex

    data = ifc_complex.build(padiglioni=args.padiglioni)
    args.file.write_bytes(data)
    elements = sum(data.count(f"={e}(".encode()) for e in ("IFCWALL", "IFCSLAB", "IFCCOLUMN", "IFCBEAM", "IFCWINDOW",
                                                          "IFCDOOR", "IFCSTAIR", "IFCRAILING", "IFCROOF",
                                                          "IFCFURNISHINGELEMENT"))
    print(f"{args.file}: {len(data) / 1e6:.1f} MB, {elements} elementi, {args.padiglioni} padiglione/i")


def cmd_dxf(args) -> None:
    """Pianta DXF di prova (G44): con --svg fa anche la conversione del worker, per guardarla nel browser."""
    from . import dxf2svg
    from .tooling import dxf_sample

    args.file.write_bytes(dxf_sample.build(1))
    print(f"{args.file}: {args.file.stat().st_size / 1e3:.0f} kB")
    if args.svg:
        r = dxf2svg.convert(args.file, args.svg)
        print(f"{args.svg}: {r.size_bytes / 1e3:.0f} kB, {r.entities} entità, layer: {', '.join(layer.name for layer in r.layers)}")


def cmd_glb(args) -> None:
    from .tooling import glb_model

    data = glb_model.build()
    args.file.write_bytes(data)
    doc, _ = glb_model.parse(data)
    print(f"{args.file}: {len(data) / 1e3:.0f} kB, {sum('mesh' in n for n in doc['nodes'])} oggetti")


def cmd_tunnel(args) -> None:
    from .tooling import ifc_tunnel

    data = ifc_tunnel.build(lunghezza=args.lunghezza)
    args.file.write_bytes(data)
    print(f"{args.file}: {len(data) / 1e6:.1f} MB, galleria di {args.lunghezza:.0f} m")


def cmd_demo_content(args) -> None:
    from .tooling import demo_content

    sys.stdout.reconfigure(errors="replace")         # console Windows: caratteri fuori codepage
    out = demo_content.populate(args.api, demo_password.per_gli_strumenti(args.password))
    print(f"Commessa {out['project_id']}: {out['documents']} documenti caricati")
    for err in out["errors"]:
        print("  attenzione:", err)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="cde")
    sub = parser.add_subparsers(required=True)
    dev = sub.add_parser("dev", help="ambiente locale completo")
    dev.add_argument("--host", default="127.0.0.1")
    dev.add_argument("--port", type=int, default=8100)
    dev.add_argument("--reset", action="store_true", help="ricrea il database da zero")
    dev.add_argument("--no-worker", action="store_true", help="non avviare il worker nel processo")
    dev.add_argument("--data-dir", type=Path, default=DEV_DIR,
                     help="database e segreti (default .devdata; i test e2e ne usano uno proprio)")
    dev.add_argument("--s3-port", type=int, default=DEV_S3_PORT)
    dev.set_defaults(func=cmd_dev)
    sub.add_parser("worker", help="worker asincrono").set_defaults(func=cmd_worker)
    sub.add_parser("migrate").set_defaults(func=cmd_migrate)
    boot = sub.add_parser("bootstrap-db", help="RDS: database, ruoli e DSN in Secrets Manager (ruota le password)")
    boot.add_argument("--host", required=True)
    boot.add_argument("--port", type=int, default=5432)
    boot.add_argument("--dbname", default="cde")
    boot.add_argument("--secret-prefix", required=True, help="es. cde-prod/db")
    boot.add_argument("--sslmode", default="verify-full")
    boot.set_defaults(func=cmd_bootstrap_db)
    sub.add_parser("seed-demo").set_defaults(func=cmd_seed)
    demo_pwd = sub.add_parser("demo-password",
                              help="nuova password agli account demo *.example, stampata una volta (recupero)")
    demo_pwd.add_argument("--data-dir", type=Path, default=DEV_DIR)
    demo_pwd.set_defaults(func=cmd_demo_password)
    user = sub.add_parser("utente-dev", help="account personale nell'ambiente dev (password da CDE_NUOVA_PWD)")
    user.add_argument("--email", required=True)
    user.add_argument("--nome", default="Utente")
    user.add_argument("--cognome", default="Personale")
    user.add_argument("--org", default="COM", help="codice dell'organizzazione")
    user.add_argument("--data-dir", type=Path, default=DEV_DIR)
    user.add_argument("--solo-verifica", action="store_true", help="controlla solo la policy della password")
    user.add_argument("--solo-organizzazione", action="store_true",
                      help="admin dell'organizzazione ma non della piattaforma: entra dal portale (ADR-47)")
    user.set_defaults(func=cmd_dev_user)
    tecnico = sub.add_parser("utente-tecnico", help="utente tecnico delle app della suite (CDE_SUITE_USER_EMAIL), su un progetto")
    tecnico.add_argument("--email", required=True)
    tecnico.add_argument("--progetto", required=True, help="codice o id del progetto su cui può lavorare")
    tecnico.add_argument("--ruolo", default="DESIGNER", help="ruolo di sistema (default DESIGNER: legge, scrive, scarica)")
    tecnico.add_argument("--commessa", help="imposta anche il codice commessa del progetto (scheda Suite)")
    tecnico.add_argument("--nome", default="Utente tecnico")
    tecnico.add_argument("--cognome", default="Suite")
    tecnico.add_argument("--org", default="COM", help="codice dell'organizzazione della suite")
    tecnico.add_argument("--data-dir", type=Path, default=DEV_DIR)
    tecnico.set_defaults(func=cmd_utente_tecnico)
    ifc = sub.add_parser("genera-ifc", help="modello IFC4 complesso per provare il viewer BIM")
    ifc.add_argument("file", type=Path)
    ifc.add_argument("--padiglioni", type=int, default=1, help="edifici affiancati (prove di carico)")
    ifc.set_defaults(func=cmd_ifc)
    glb = sub.add_parser("genera-glb", help="modello glTF binario di prova (oggetti come da Blender)")
    glb.add_argument("file", type=Path)
    glb.set_defaults(func=cmd_glb)
    dxf = sub.add_parser("genera-dxf", help="pianta DXF di prova (layer, blocchi, quote) per il viewer DWG")
    dxf.add_argument("file", type=Path)
    dxf.add_argument("--svg", type=Path, help="scrive anche l'SVG come lo prepara il worker")
    dxf.set_defaults(func=cmd_dxf)
    tunnel = sub.add_parser("genera-galleria", help="modello IFC4 di una galleria stradale per provare il viewer BIM")
    tunnel.add_argument("file", type=Path)
    tunnel.add_argument("--lunghezza", type=float, default=480., help="metri (conci da 12 m)")
    tunnel.set_defaults(func=cmd_tunnel)
    rda = sub.add_parser("workflow-rda", help="processo RdA → gara → affidamento (workflow a grafo) in un progetto")
    rda.add_argument("--progetto", required=True, help="codice (es. GALFOR) o id del progetto")
    rda.add_argument("--api", default="http://127.0.0.1:8100")
    rda.add_argument("--password", help="password dell'utente che carica (com_admin); predefinita: "
                                        "variabile SKYTOWER_DEMO_PASSWORD")
    rda.add_argument("--rimuovi", action="store_true", help="annulla il processo di prova e disattiva il modello")
    rda.add_argument("--in-libreria", action="store_true",
                     help="copia il modello della commessa nella libreria dell'organizzazione proprietaria (ADR-50)")
    rda.set_defaults(func=cmd_workflow_rda)
    demo = sub.add_parser("demo-contenuti", help="cartelle e documenti demo realistici, caricati via API")
    demo.add_argument("--api", default="http://127.0.0.1:8100")
    demo.add_argument("--password", help="password degli utenti demo; predefinita: variabile SKYTOWER_DEMO_PASSWORD")
    demo.set_defaults(func=cmd_demo_content)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
