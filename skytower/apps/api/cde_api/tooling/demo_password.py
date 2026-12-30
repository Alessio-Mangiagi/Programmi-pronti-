# "><(((º> sabusabu <º)))><"
"""Password degli account demo (`*.example`) fuori dai test: mai più una password pubblica.

Perché esiste (prove di sicurezza del 30/12/2026). `cde dev` è l'avvio normale di SkyTower (`avvia.bat`) e, a
database vuoto, carica gli account demo di ``demo_seed.seed``. Fino a quel giorno la loro password era una sola,
fissa e scritta nel README, e fra quegli account c'è `platform@com.example`, amministratore della piattaforma:
chiunque arrivasse alla pagina di login entrava come platform admin. Qui sta tutto quello che lo impedisce:

  - ``scegli``: la password di un'installazione nuova è quella della variabile d'ambiente SKYTOWER_DEMO_PASSWORD
    (rifiutata se è la vecchia password pubblica o se è troppo debole) oppure una casuale di 144 bit, diversa per
    ogni installazione, che `cde dev` mostra UNA volta in console e non salva da nessuna parte;
  - ``sostituisci_vecchia_password``: a ogni avvio `cde dev` cerca gli account demo che accettano ancora la vecchia
    password pubblica (installazioni nate prima della correzione), gliene dà una nuova e chiude le loro sessioni;
  - ``reimposta``: il comando `cde demo-password` per chi ha perso la password mostrata all'avvio (il lanciatore
    può girare in una finestra nascosta). Serve il PC, perché lavora sul database: dalla rete non si può fare;
  - ``per_gli_strumenti``: gli strumenti che entrano dall'API come utenti demo (`cde demo-contenuti`,
    `cde workflow-rda`, `tooling/demo_commesse.py`) non hanno più la password pubblica come predefinito.

"Account demo" vuol dire: email che finisce per `.example` e con una password. È la stessa regola con cui
``personal_accounts.py`` distingue gli account personali (email vera), che qui non si toccano mai.
"""
from __future__ import annotations

import os
import secrets
import sys
from dataclasses import dataclass, field

import psycopg
from psycopg.rows import dict_row

from .demo_seed import VECCHIA_PASSWORD_PUBBLICA

VARIABILE = "SKYTOWER_DEMO_PASSWORD"
# stessa soglia di Settings.password_min_length (config.py): sotto, la password si indovina per tentativi
LUNGHEZZA_MINIMA = 12
SUFFISSO_DEMO = "%.example"          # per LIKE: gli account del seed sono <nome>@<organizzazione>.example

_ACCOUNT_DEMO = """SELECT id, organization_id, email, password_hash FROM cde.users
                   WHERE email LIKE %s AND password_hash IS NOT NULL ORDER BY email FOR UPDATE"""


@dataclass
class Scelta:
    """La password decisa per gli account demo e da dove viene."""
    password: str
    da_variabile: bool               # True: è quella di SKYTOWER_DEMO_PASSWORD, chi avvia la conosce già


@dataclass
class Esito:
    """Che cosa è stato cambiato nel database: lo usa ``avviso`` per dirlo in console."""
    scelta: Scelta
    email: list[str] = field(default_factory=list)                 # account a cui è stata messa la password
    sessioni_chiuse: int = 0                                       # refresh token revocati
    con_secondo_fattore: list[str] = field(default_factory=list)   # account con passkey o app TOTP registrata


def nuova_password() -> str:
    """Password casuale per gli account demo: 18 byte dal generatore del sistema operativo = 144 bit, 24 caratteri
    fra lettere, cifre, `-` e `_` (si copia e si incolla senza sorprese)."""
    while True:
        password = secrets.token_urlsafe(18)
        if motivo_rifiuto(password) is None:       # in pratica sempre: il giro serve solo a non fidarsi del caso
            return password


def motivo_rifiuto(password: str) -> str | None:
    """Perché questa password non può essere quella degli account demo; None se va bene.

    Rifiuta la vecchia password pubblica (anche con maiuscole diverse o spazi attorno: è la prima che un intruso
    prova) e applica la regola che l'app usa quando un utente cambia la propria (``modules.auth.validate_password``:
    lunghezza minima, non troppo ripetitiva)."""
    from ..errors import ApiError
    from ..modules.auth import validate_password

    if password.strip().casefold() == VECCHIA_PASSWORD_PUBBLICA.casefold():
        return ("è la vecchia password pubblica degli account demo, che era scritta nel README "
                "(prove di sicurezza del 30/12/2026): sceglierne un'altra")
    try:
        validate_password(password, None, LUNGHEZZA_MINIMA)
    except ApiError as exc:
        return exc.message
    return None


def da_ambiente() -> str | None:
    """La password chiesta con SKYTOWER_DEMO_PASSWORD; None se la variabile manca o è vuota.

    Se c'è ma non è accettabile il comando si ferma (``SystemExit``) invece di ripiegare su una casuale: chi ha
    impostato la variabile si aspetta di entrare con quella, e partire lo stesso lo lascerebbe fuori senza dirglielo."""
    password = os.environ.get(VARIABILE)
    if not password:
        return None
    motivo = motivo_rifiuto(password)
    if motivo:
        sys.exit(f"{VARIABILE} non accettata: {motivo}")
    return password


def scegli() -> Scelta:
    """Variabile SKYTOWER_DEMO_PASSWORD se impostata, altrimenti una password casuale nuova."""
    password = da_ambiente()
    return Scelta(password, True) if password else Scelta(nuova_password(), False)


def per_gli_strumenti(valore: str | None) -> str:
    """La password con cui gli strumenti che passano dall'API entrano come utenti demo: quella di ``--password``,
    altrimenti SKYTOWER_DEMO_PASSWORD. Prima il predefinito era la password pubblica; ora, se manca, il comando si
    ferma e spiega come averla (non viene controllata qui: è l'API a dire se è giusta)."""
    password = valore or os.environ.get(VARIABILE)
    if not password:
        sys.exit(f"Serve la password degli account demo: --password oppure la variabile {VARIABILE}.\n"
                 "È quella mostrata da `cde dev` al primo avvio; se è andata persa, `cde demo-password` ne imposta "
                 "una nuova e la stampa.")
    return password


def _accetta_la_vecchia(password_hash: str, gia_viste: dict[str, bool]) -> bool:
    """L'impronta nel database corrisponde alla vecchia password pubblica? Stessa verifica del login
    (``modules.auth.ph.verify`` in ``_login_tx``), così "entra / non entra" qui e nell'app coincidono.

    ``gia_viste`` evita di rifare il calcolo argon2 (decine di millisecondi) per impronte identiche: il seed dà la
    stessa impronta a tutti gli account, quindi di norma a ogni avvio se ne verifica una sola."""
    from argon2.exceptions import InvalidHashError, VerificationError

    from ..modules.auth import ph

    if password_hash not in gia_viste:
        try:
            ph.verify(password_hash, VECCHIA_PASSWORD_PUBBLICA)
            gia_viste[password_hash] = True
        except (VerificationError, InvalidHashError):
            gia_viste[password_hash] = False
    return gia_viste[password_hash]


def _imposta(conn: psycopg.Connection, righe: list[dict], scelta: Scelta, motivo: str) -> Esito:
    """Mette ``scelta.password`` agli account di ``righe`` e ne chiude le sessioni, nella transazione di ``conn``.

    Come il reset della password dell'app (``modules.auth.reset_password``): nuova impronta, contatore dei tentativi
    azzerato, tutti i refresh token dell'utente revocati (chi era entrato con la vecchia password non rinnova più la
    sessione; l'access token che ha in mano scade da solo entro 15 minuti) e un evento PASSWORD_RESET nel registro
    di sicurezza, con ``motivo`` per capire a distanza di tempo chi ha cambiato la password e perché."""
    from ..events import security_event
    from ..modules.auth import ph

    ids = [r["id"] for r in righe]
    conn.execute("""UPDATE cde.users SET password_hash = %s, password_changed_at = now(), failed_login_count = 0,
                           locked_until = NULL WHERE id = ANY(%s)""", [ph.hash(scelta.password), ids])
    chiuse = conn.execute("""UPDATE cde.refresh_tokens SET revoked_at = now()
                             WHERE user_id = ANY(%s) AND revoked_at IS NULL""", [ids]).rowcount
    for r in righe:
        security_event(conn, "PASSWORD_RESET", user_id=r["id"], organization_id=r["organization_id"],
                       reason=motivo, via="cde")
    # Cambiare la password non toglie una passkey o un'app TOTP: se le ha registrate un intruso entrato con la
    # vecchia password, con la passkey entra ancora. Non si cancellano da qui (possono essere di chi usa la demo):
    # si elencano, e ``avviso`` dice di controllarle.
    fattori = conn.execute("""SELECT DISTINCT u.email FROM cde.user_mfa_factors f JOIN cde.users u ON u.id = f.user_id
                              WHERE f.user_id = ANY(%s) AND f.verified_at IS NOT NULL ORDER BY u.email""",
                           [ids]).fetchall()
    return Esito(scelta, [r["email"] for r in righe], chiuse, [f["email"] for f in fattori])


def sostituisci_vecchia_password(owner_url: str) -> Esito | None:
    """Installazioni nate prima della correzione: gli account demo che accettano ancora la vecchia password pubblica
    ne ricevono una nuova (una sola, uguale per tutti: ``scegli``) e le loro sessioni vengono chiuse.

    La chiama `cde dev` a ogni avvio, prima di accendere l'API. Non tocca gli account con email vera né gli account
    demo a cui qualcuno ha già cambiato la password (la verifica dell'impronta fallisce: restano com'erano). Al
    secondo avvio nessuno accetta più la vecchia password e la funzione non scrive nulla: ritorna None."""
    with psycopg.connect(owner_url, row_factory=dict_row) as conn, conn.transaction():
        gia_viste: dict[str, bool] = {}
        righe = [r for r in conn.execute(_ACCOUNT_DEMO, [SUFFISSO_DEMO]).fetchall()
                 if _accetta_la_vecchia(r["password_hash"], gia_viste)]
        if not righe:
            return None
        return _imposta(conn, righe, scegli(), "vecchia_password_pubblica")


def reimposta(owner_url: str) -> Esito | None:
    """`cde demo-password`: nuova password (``scegli``) a TUTTI gli account demo, qualunque fosse la loro, e sessioni
    chiuse. Per chi ha perso quella mostrata all'avvio. None se nel database non ci sono account demo."""
    with psycopg.connect(owner_url, row_factory=dict_row) as conn, conn.transaction():
        righe = conn.execute(_ACCOUNT_DEMO, [SUFFISSO_DEMO]).fetchall()
        if not righe:
            return None
        return _imposta(conn, righe, scegli(), "cde_demo_password")


def avviso(esito: Esito, premessa: str, *, mostra: bool) -> str:
    """Il riquadro da stampare in console dopo aver messo una password agli account demo.

    ``mostra`` falso = la console non è un terminale (output rediretto su un file di log, avvio da un altro
    programma): la password casuale non si scrive, per non lasciarla in un file che poi gira; chi la vuole usa
    `cde demo-password`. Solo caratteri ASCII nella cornice: la console di Windows con codifica vecchia non si rompe."""
    righe = [premessa, f"Account: {len(esito.email)}, per esempio {_esempi(esito.email)}.", ""]
    if esito.scelta.da_variabile:
        righe += [f"Password: quella della variabile {VARIABILE} (non viene ristampata)."]
    elif mostra:
        righe += ["Password, uguale per tutti questi account:", "", f"    {esito.scelta.password}", "",
                  "NON e' salvata da nessuna parte e non verra' mostrata di nuovo: annotarla adesso."]
    else:
        righe += ["Password: casuale, NON scritta qui perche' questa non e' una console (l'output finisce in un file",
                  "o in un altro programma). Per averne una: cde demo-password"]
    righe += ["", "Persa? Da questo PC: cde demo-password (ne imposta una nuova e la stampa).",
              f"Sempre la stessa? Impostare {VARIABILE} prima dell'avvio (o prima di cde demo-password)."]
    if esito.sessioni_chiuse:
        righe += ["", f"Sessioni aperte di questi account chiuse: {esito.sessioni_chiuse}."]
    if esito.con_secondo_fattore:
        righe += ["", "ATTENZIONE: questi account hanno una passkey o un'app di autenticazione registrata, che il",
                  "cambio di password NON toglie. Se non le avete registrate voi, toglietele (pagina Sicurezza",
                  "dell'account):"]
        righe += [f"    {email}" for email in esito.con_secondo_fattore]
    bordo = "#" * 100
    return "\n".join(["", bordo, "#", "#   SKYTOWER - PASSWORD DEGLI ACCOUNT DEMO", "#",
                      *[f"#   {riga}".rstrip() for riga in righe], "#", bordo, ""])


def _esempi(email: list[str]) -> str:
    """Due o tre email da mostrare nel riquadro: prima quelle che si usano di più per entrare."""
    note = [e for e in ("com.admin@com.example", "platform@com.example") if e in email]
    return ", ".join(note or email[:2])
