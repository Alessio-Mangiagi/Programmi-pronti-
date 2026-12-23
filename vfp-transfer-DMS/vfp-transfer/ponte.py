# "><(((º> sabusabu <º)))><"
"""
Dati delle ditte (per partita IVA) e delle commesse (per codice) presi da Alyante attraverso il Ponte Trimble, per
compilare la maschera Mezzi senza riscriverli a mano.

Dal 23/12/2026 VFP Transfer non si collega piu' da solo ai database dei gestionali (prima: impostazioni CPM_* e
ALYANTE_* con viste preparate dall'IT). Il Ponte Trimble e' l'unica app della suite che parla con SQL Server, in sola
lettura, e passa i dati alle altre con ``suite_link.gestionali`` (shared/suite/CONTRATTI.md § 16):
  anagrafiche?piva=<11 cifre>   ragione sociale, partita IVA, indirizzo, PEC... (CG16 di Alyante)
  commesse/<codice>             descrizione e cliente della commessa, una riga per ditta (PD68 di Alyante)
  commesse                      elenco delle commesse per i suggerimenti del campo
Cosi' una sola connessione, un solo utente di sola lettura e un solo posto dove cambiare server o credenziali.

Interruttore: GESTIONALI_PONTE (predefinito true). Il Ponte viene acceso se e' spento (avvia.vbs, come fa la suite);
se non risponde l'errore finisce in "errori" e la maschera funziona lo stesso.

Uso:  python ponte.py prova                          stato del Ponte e dei database (DMS, Alyante)
      python ponte.py ditta --piva 01234567890       dati della ditta in Alyante
      python ponte.py commessa --codice 150-110      dati della commessa
"""

import argparse
import logging
import re
import sys
from urllib.parse import quote

import env_config

log = logging.getLogger("ponte")

FONTE = "Alyante"  # dove nascono i dati; il Ponte e' solo la strada (nei messaggi "Ponte Trimble")
MAX_COMMESSE = 2000

_PIVA_RE = re.compile(r"^\d{11}$")
# stesso formato accettato dal Ponte (codiceGestionale in ponte-trimble/src/gestionali.js): controllato anche qui
# per rispondere subito "non valido" senza fare una chiamata
_CODICE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,39}$")
_DATA_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})(?:[ T]00:00:00(?:\.0+)?Z?)?$")


class PonteError(Exception):
    pass


def attivo(s):
    """Il programma chiede i dati dei gestionali al Ponte Trimble? (GESTIONALI_PONTE, predefinito si')."""
    return env_config.as_bool(s.get("GESTIONALI_PONTE", "true"))


def collegati(s):
    """{elenco: [gestionali che lo forniscono]}, senza fare chiamate: la pagina Mezzi lo chiede a ogni apertura."""
    fonti = [FONTE] if attivo(s) else []
    return {"fornitori": list(fonti), "commesse": list(fonti)}


def chiedi(percorso, parametri=None):
    """Una richiesta al Ponte Trimble (GET /api/suite/gestionali/<percorso>). Sostituita nei test."""
    import suite_cosedil  # qui: aggancia shared/suite solo quando serve

    return suite_cosedil.suite_link.gestionali(percorso, parametri=parametri)


def _errore(e):
    """(stato HTTP, messaggio) da un errore della chiamata; stato 0 se il Ponte non e' raggiungibile."""
    return getattr(e, "stato", 0) or 0, str(e) or e.__class__.__name__


def _valore(v):
    """Testo pulito; le date ISO del Ponte (2026-10-30T00:00:00.000Z) diventano 2026-10-30."""
    if v is None:
        return ""
    v = str(v).strip()
    m = _DATA_RE.match(v)
    return m.group(1) if m else v


def _risultato():
    return {"trovato": False, "valori": {}, "fonti": {}, "errori": []}


def _riempi(out, valori):
    """Copia i valori non vuoti nel risultato, con la fonte accanto."""
    for k, v in valori.items():
        v = _valore(v)
        if v and not out["valori"].get(k):
            out["valori"][k] = v
            out["fonti"][k] = FONTE
    out["trovato"] = True


def _sede(a):
    """Indirizzo, CAP, citta' e provincia di Alyante in una riga, come si scrive nella maschera."""
    luogo = " ".join(x for x in (_valore(a.get("cap")), _valore(a.get("citta"))) if x)
    if _valore(a.get("provincia")):
        luogo += f" ({_valore(a.get('provincia'))})"
    return ", ".join(x for x in (_valore(a.get("indirizzo")), luogo.strip()) if x)


def ditta(s, piva, chiedi_=None):
    """
    Dati della ditta con quella partita IVA. Restituisce {"trovato", "valori", "fonti": {campo: "Alyante"},
    "errori"}; un Ponte che non risponde finisce in "errori". PonteError se la partita IVA non e' di 11 cifre.
    Campi: ragione_sociale, piva, sede, pec, email, telefono, codice_fiscale (la maschera tiene i suoi).
    Banca e IBAN dedicato non sono ancora fra i dati del Ponte: restano da scrivere a mano.
    """
    piva = re.sub(r"\s", "", piva or "").upper().removeprefix("IT")
    if not _PIVA_RE.match(piva):
        raise PonteError("partita IVA non valida: servono 11 cifre")
    out = _risultato()
    if not attivo(s):
        return out
    try:
        righe = (chiedi_ or chiedi)("anagrafiche", {"piva": piva}).get("anagrafiche") or []
    except Exception as e:  # noqa: BLE001 - qualunque guasto del Ponte non deve fermare la maschera
        out["errori"].append(f"Ponte Trimble: {_errore(e)[1]}")
        return out
    if not righe:
        return out
    if len(righe) > 1:
        log.info("Partita IVA %s: %d anagrafiche in Alyante, usata prima quella del fornitore", piva, len(righe))
    # piu' anagrafiche con la stessa partita IVA: prima quella usata come fornitore (la ditta del nolo)
    a = sorted(righe, key=lambda r: not r.get("fornitore"))[0]
    _riempi(out, {"ragione_sociale": a.get("ragione_sociale"), "piva": piva, "sede": _sede(a), "pec": a.get("pec"),
                  "email": a.get("email"), "telefono": a.get("telefono"), "codice_fiscale": a.get("codice_fiscale")})
    return out


def commessa(s, codice, chiedi_=None):
    """
    Dati della commessa: oggetto_appalto (descrizione in Alyante) e committente (cliente). Se la commessa e' in
    piu' ditte vale la prima con i campi pieni. Commessa sconosciuta = trovato False, senza errori.
    """
    codice = (codice or "").strip()
    if not _CODICE_RE.match(codice):
        raise PonteError("codice della commessa non valido")
    out = _risultato()
    if not attivo(s):
        return out
    try:
        r = (chiedi_ or chiedi)("commesse/" + quote(codice, safe=""))
    except Exception as e:  # noqa: BLE001
        stato, msg = _errore(e)
        if stato != 404:  # 404 = Alyante non conosce la commessa: non e' un guasto
            out["errori"].append(f"Ponte Trimble: {msg}")
        return out
    for d in r.get("ditte") or []:
        _riempi(out, {"oggetto_appalto": d.get("descrizione"), "committente": d.get("cliente")})
    return out


def commesse(s, chiedi_=None):
    """Elenco delle commesse di Alyante (codice nella forma della suite, es. 195-137-4, e descrizione), senza doppioni."""
    if not attivo(s):
        return {"commesse": [], "errori": []}
    try:
        righe = (chiedi_ or chiedi)("commesse", {"max": MAX_COMMESSE}).get("commesse") or []
    except Exception as e:  # noqa: BLE001
        return {"commesse": [], "errori": [f"Ponte Trimble: {_errore(e)[1]}"]}
    visti, out = set(), []
    for c in righe:
        cod = _valore(c.get("codice_suite") or c.get("codice"))
        if cod and cod not in visti:  # la stessa commessa compare una volta per ditta
            visti.add(cod)
            out.append({"codice": cod, "descrizione": _valore(c.get("descrizione")), "fonte": FONTE})
    return {"commesse": out, "errori": []}


def solo_campi(risultato, campi):
    """Tiene solo i valori dei campi indicati (quelli della maschera che il gestionale puo' compilare)."""
    tieni = set(campi)
    return {**risultato, "valori": {k: v for k, v in risultato["valori"].items() if k in tieni},
            "fonti": {k: v for k, v in risultato["fonti"].items() if k in tieni}}


# --------------------------------------------------------------------------- main

def cmd_prova(s):
    if not attivo(s):
        print("GESTIONALI_PONTE=false: i dati dei gestionali non vengono chiesti al Ponte Trimble.")
        return
    try:
        st = chiedi("stato")
    except Exception as e:  # noqa: BLE001
        print(f"Ponte Trimble: {_errore(e)[1]}")
        return
    for nome in ("alyante", "dms"):
        v = st.get(nome) or {}
        esito = "raggiungibile" if v.get("raggiungibile") else (v.get("motivo") or "non raggiungibile")
        print(f"{nome}: {v.get('database') or '-'} {esito}")


def main():
    parser = argparse.ArgumentParser(description="Dati di ditte e commesse da Alyante, attraverso il Ponte Trimble.")
    parser.add_argument("--env", default=None, help="file .env (predefinito: .env accanto al programma)")
    sub = parser.add_subparsers(dest="comando", required=True)
    sub.add_parser("prova", help="stato del Ponte e dei database")
    sub.add_parser("ditta", help="dati di una ditta").add_argument("--piva", required=True)
    sub.add_parser("commessa", help="dati di una commessa").add_argument("--codice", required=True)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    s = env_config.load_settings(args.env or env_config.ENV_PATH)
    try:
        if args.comando == "prova":
            cmd_prova(s)
            return
        r = ditta(s, args.piva) if args.comando == "ditta" else commessa(s, args.codice)
    except PonteError as e:
        sys.exit(f"Errore: {e}")
    for err in r["errori"]:
        print(f"Errore {err}")
    if not r["trovato"]:
        print("Non trovata in Alyante.")
    for k, v in r["valori"].items():
        print(f"{k:24} {v}   ({r['fonti'][k]})")


if __name__ == "__main__":
    main()
