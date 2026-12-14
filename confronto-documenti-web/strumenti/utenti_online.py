# "><(((º> sabusabu <º)))><"
"""Gestione degli utenti in più di Confronto Documenti ONLINE (utenti.py), dal PC di chi amministra.

Scrive l'elenco degli utenti nello store Vercel Blob del progetto (utenti/utenti.json), con il token di
.env.local (BLOB_READ_WRITE_TOKEN, scaricato da `npx vercel env pull`). Le modifiche valgono subito online, senza
ripubblicare: il server rilegge l'elenco entro un minuto (utenti.CACHE_S e CACHE_BLOB_S).

La password NON si scrive nella riga di comando (resterebbe nella cronologia della shell): si legge dalla
variabile d'ambiente NUOVA_PASSWORD o, se manca, la chiede a schermo senza mostrarla. Lo script non la stampa mai.

Uso, dalla cartella confronto-documenti-web:
    .venv\\Scripts\\python.exe strumenti\\utenti_online.py elenco
    .venv\\Scripts\\python.exe strumenti\\utenti_online.py crea <username> --nome "Nome Cognome" --email <email>
        [--con-storico] [--senza-cambio]
    .venv\\Scripts\\python.exe strumenti\\utenti_online.py reimposta <username>
    .venv\\Scripts\\python.exe strumenti\\utenti_online.py elimina <username>

  crea         utente normale: vede solo i suoi confronti. Predefiniti: deve cambiare la password al primo
               accesso e i suoi confronti si cancellano alla fine della sessione (niente storico); --con-storico
               glielo lascia per 30 giorni, --senza-cambio tiene la password data.
  reimposta    password dimenticata: password nuova data da chi amministra, da cambiare al primo accesso; le
               sessioni aperte di quell'utente decadono.

Le password passano dalle regole di utenti.controlla_nuova_password (almeno 8 caratteri, non tra le più comuni,
senza il nome della persona). Prima di ogni modifica l'elenco si rilegge dallo store e deve essere la copia di
adesso: se lo store dà ancora quella di prima (subito dopo un'altra modifica) il comando si ferma senza scrivere
niente e dice di riprovare tra un minuto.
  elimina      toglie l'utente; i cookie che ha smettono di valere.
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent          # confronto-documenti-web
sys.path.insert(0, str(WEB))

import ambiente  # noqa: E402,F401  variabili di confronta_pdf (cartella dei dati) prima di utenti
import blob_store  # noqa: E402
import utenti  # noqa: E402


def _password() -> str:
    """La password da NUOVA_PASSWORD o chiesta a schermo (due volte, senza eco)."""
    pw = os.environ.get("NUOVA_PASSWORD")
    if pw:
        return pw
    pw = getpass.getpass("Password: ")
    if getpass.getpass("Ripeti la password: ") != pw:
        raise ValueError("Le due password non coincidono.")
    return pw


def _descrivi(u: dict) -> str:
    stato = []
    if u.get("mustChange"):
        stato.append("deve cambiare la password")
    stato.append("senza storico" if u.get("senza_storico") else "con storico")
    return f"{u['username']:<24} {u.get('nome', ''):<24} {u.get('email', ''):<36} {', '.join(stato)}"


def main(argv: list[str] | None = None) -> int:
    """Esegue il comando; 0 se è andato, 1 con un messaggio d'errore. Non legge .env.local: lo fa solo l'avvio da
    riga di comando (in fondo), così i test non toccano mai lo store vero."""
    parser = argparse.ArgumentParser(description="Utenti di Confronto Documenti online")
    sotto = parser.add_subparsers(dest="comando", required=True)
    sotto.add_parser("elenco")
    crea = sotto.add_parser("crea")
    crea.add_argument("username")
    crea.add_argument("--nome", required=True)
    crea.add_argument("--email", default="")
    crea.add_argument("--con-storico", action="store_true")
    crea.add_argument("--senza-cambio", action="store_true")
    sotto.add_parser("reimposta").add_argument("username")
    sotto.add_parser("elimina").add_argument("username")
    a = parser.parse_args(argv)
    dove = "store Vercel Blob" if os.environ.get("BLOB_READ_WRITE_TOKEN") else f"file locale {utenti.FILE_LOCALE}"
    try:
        if a.comando == "elenco":
            lista = utenti.elenco(fresco=True)
            print(f"{len(lista)} utenti in più ({dove}):")
            for u in lista:
                print("  " + _descrivi(u))
        elif a.comando == "crea":
            u = utenti.crea(a.username, a.nome, a.email, _password(), senza_storico=not a.con_storico,
                            cambio_obbligatorio=not a.senza_cambio)
            print(f"Creato ({dove}): {_descrivi(u)}")
        elif a.comando == "reimposta":
            # controllo delle regole con i dati della persona, poi una scrittura sola (impronta nuova, cambio
            # obbligatorio, versione di sessione +1): niente stato a metà se la seconda scrittura non riuscisse
            esistente = utenti.trova(a.username, utenti.elenco(fresco=True))
            if esistente is None:
                raise KeyError(a.username)
            nuova = _password()
            errore = utenti.controlla_nuova_password(nuova, None, esistente)
            if errore:
                raise ValueError(errore)
            utenti.cambia_password(esistente["username"], nuova, deve_cambiare=True)
            print(f"Password reimpostata ({dove}): {a.username} la dovrà cambiare al primo accesso.")
        elif a.comando == "elimina":
            if not utenti.elimina(a.username):
                raise ValueError(f"{a.username}: utente non trovato.")
            print(f"Eliminato ({dove}): {a.username}")
    except KeyError as exc:
        print(f"Errore: utente non trovato ({exc.args[0]}).", file=sys.stderr)
        return 1
    except (ValueError, blob_store.CopiaVecchia) as exc:
        print(f"Errore: {exc}", file=sys.stderr)
        return 1
    return 0


def _carica_env_local() -> None:
    """BLOB_READ_WRITE_TOKEN da .env.local (npx vercel env pull), se non è già nell'ambiente."""
    f = WEB / ".env.local"
    if os.environ.get("BLOB_READ_WRITE_TOKEN") or not f.is_file():
        return
    for riga in f.read_text(encoding="utf-8").splitlines():
        if riga.startswith("BLOB_READ_WRITE_TOKEN="):
            os.environ["BLOB_READ_WRITE_TOKEN"] = riga.split("=", 1)[1].strip().strip('"')


if __name__ == "__main__":
    _carica_env_local()
    sys.exit(main())
