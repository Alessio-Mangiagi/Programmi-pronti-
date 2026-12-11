# "><(((º> sabusabu <º)))><"
"""Copia su Vercel l'impronta della password del Portale, così online si entra con la stessa password.

Legge utenti.json del Portale in esecuzione su questo PC. La cartella si trova così:
- variabile PORTALE_DATA_DIR, la stessa che usa portale/avvia.bat;
- altrimenti la stessa variabile nel registro (HKCU\\Environment);
- altrimenti portale/data del repo.

Dal file prende "salt" e "hash" dell'utente indicato: sono scrypt, calcolati da portale/server.js hashPw. Poi
imposta le variabili del progetto Vercel confronto-documenti:
- CONFRONTO_PASSWORD_SCRYPT = "<salt>:<hash>", come valore segreto;
- CONFRONTO_UTENTE = l'utente.

Infine ripubblica con `vercel redeploy`. server.py (_password_giusta) confronta la password scritta nel browser
con quell'impronta. La password in chiaro non passa mai di qui e non finisce su Vercel.

Quando rilanciarlo: ogni volta che cambia la password nel Portale, altrimenti online resta valida quella vecchia.

Uso, dalla cartella confronto-documenti-web:
    .venv\\Scripts\\python.exe strumenti\\sincronizza_password.py [utente] [--senza-redeploy]
L'utente predefinito è CONFRONTO_UTENTE di .env.accesso, altrimenti alessio_mangiagi. Serve il login della CLI
di Vercel, già fatto su questo PC.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent          # confronto-documenti-web
REPO = WEB.parent
SITO = "confronto-documenti.vercel.app"


def cartella_portale() -> Path:
    """Cartella dati del Portale in uso: stessa precedenza di portale/avvia.bat."""
    if os.environ.get("PORTALE_DATA_DIR"):
        return Path(os.environ["PORTALE_DATA_DIR"])
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as k:
            return Path(winreg.QueryValueEx(k, "PORTALE_DATA_DIR")[0])
    except (ImportError, OSError):
        return REPO / "portale" / "data"


def utente_predefinito() -> str:
    env = WEB / ".env.accesso"
    if env.exists():
        for riga in env.read_text(encoding="utf-8").splitlines():
            if riga.startswith("CONFRONTO_UTENTE="):
                return riga.split("=", 1)[1].strip().strip('"')
    return "alessio_mangiagi"


def impronta(utente: str) -> str:
    """'<salt>:<hash>' dell'utente da utenti.json del Portale. Esce con un messaggio se non c'è."""
    file = cartella_portale() / "utenti.json"
    dati = json.loads(file.read_text(encoding="utf-8"))
    lista = dati if isinstance(dati, list) else list(dati.values())
    for u in lista:
        if isinstance(u, dict) and str(u.get("username", "")).casefold() == utente.casefold():
            if not (u.get("salt") and u.get("hash")):
                sys.exit(f"{utente}: in {file} manca salt/hash (password mai impostata?).")
            return f"{u['salt']}:{u['hash']}"
    sys.exit(f"{utente}: utente non trovato in {file}.")


def vercel(*argomenti: str, valore: str | None = None) -> subprocess.CompletedProcess:
    """Esegue la CLI di Vercel da questa cartella. Il valore passa da stdin, così non compare nella riga di
    comando né a schermo."""
    npx = shutil.which("npx") or "npx"
    return subprocess.run([npx, "vercel", *argomenti], cwd=WEB, input=valore, text=True,
                          capture_output=True, timeout=600)


def imposta(nome: str, valore: str) -> None:
    """Aggiorna la variabile di production; se non esiste ancora, la crea. Non ne cancella nessuna."""
    r = vercel("env", "update", nome, "-e", "production", "--sensitive", "--yes", valore=valore)
    if r.returncode != 0:
        r = vercel("env", "add", nome, "production", "--sensitive", valore=valore)
    if r.returncode != 0:
        sys.exit(f"{nome}: Vercel ha rifiutato ({(r.stderr or r.stdout).strip()[-300:]})")
    print(f"{nome}: impostata")


def main() -> None:
    argomenti = [a for a in sys.argv[1:] if not a.startswith("--")]
    utente = argomenti[0] if argomenti else utente_predefinito()
    imposta("CONFRONTO_PASSWORD_SCRYPT", impronta(utente))
    imposta("CONFRONTO_UTENTE", utente)
    if "--senza-redeploy" in sys.argv:
        print("Variabili aggiornate: valgono dalla prossima pubblicazione.")
        return
    r = vercel("redeploy", SITO, "--target", "production")
    if r.returncode != 0:
        sys.exit("Redeploy non riuscito: " + (r.stderr or r.stdout).strip()[-300:])
    print(f"Ripubblicato: su https://{SITO} si entra come {utente} con la password del Portale.")


if __name__ == "__main__":
    main()
