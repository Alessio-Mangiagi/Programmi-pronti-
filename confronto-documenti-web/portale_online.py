# "><(((º> sabusabu <º)))><"
"""Buste firmate dal Portale della suite: il biglietto d'ingresso e la copia degli utenti (18/12/2026).

Decisione dell'utente: "tutto deve partire dal portale e le credenziali devono funzionare ovunque". Il Portale
gira nella rete dell'ufficio e da Vercel non si raggiunge, quindi questo programma non gli può chiedere se una
password è giusta. È il Portale che viene qui, e qui ci si fida di quello che ha FIRMATO con la sua chiave
(Ed25519). Di quella chiave questo programma ha solo la metà pubblica, nella variabile PORTALE_CHIAVE_PUBBLICA:
serve a verificare, non a firmare. Senza la variabile tutto questo è spento e l'accesso è quello di prima.

Arrivano firmate due cose (chi le firma e come: portale/online.js nel repository della suite; il contratto è in
shared/suite/CONTRATTI.md, "Programmi online"):
  - il BIGLIETTO d'ingresso (tipo "biglietto"): chi è entrato nel Portale apre questo programma già entrato,
    GET /accesso/portale?b=<busta>. Vale 60 secondi;
  - la COPIA DEGLI UTENTI (tipo "utenti"): chi nel Portale può usare questo programma, con l'impronta scrypt della
    sua password, POST /api/portale/utenti. La applica utenti.applica_elenco_portale.
Le rotte sono in server.py; qui c'è solo l'apertura delle buste, che non dipende da Flask e si prova da sola.
"""
from __future__ import annotations

import base64
import json
import os
import time

ID_APP = "confronta"          # id di Confronto Documenti nel registro APPS del Portale
VERSIONE = "v1"


def _da_base64url(testo: str) -> bytes:
    """Decodifica base64 "per indirizzi" (- e _ al posto di + e /), con o senza i segni = in coda."""
    return base64.urlsafe_b64decode(testo + "=" * (-len(testo) % 4))


def chiave_pubblica():
    """La chiave pubblica del Portale (i suoi 32 byte in base64url nella variabile), None se manca o non è valida.
    Si legge a ogni chiamata: è una variabile del progetto, e i test la cambiano."""
    grezza = (os.environ.get("PORTALE_CHIAVE_PUBBLICA") or "").strip()
    if not grezza:
        return None
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        byte = _da_base64url(grezza)
        return Ed25519PublicKey.from_public_bytes(byte) if len(byte) == 32 else None
    except Exception:  # noqa: BLE001 - variabile scritta male o libreria assente: come se non ci fosse
        return None


def attivo() -> bool:
    """True se questo programma accetta biglietti ed elenchi del Portale."""
    return chiave_pubblica() is not None


def apri_busta(busta, tipo: str, ora: float | None = None) -> dict | None:
    """Apre una busta "v1.<contenuto base64url>.<firma base64url>" (la firma copre "v1.<contenuto>").

    Ritorna il contenuto (dict) solo se: la firma è del Portale, il tipo è quello atteso, è indirizzata a questo
    programma ("aud"), non è scaduta ("exp") e non è datata nel futuro di oltre un minuto ("iat", orologi sfasati).
    In tutti gli altri casi None, senza dire perché: a chi tenta non si danno indizi."""
    chiave = chiave_pubblica()
    parti = str(busta or "").split(".")
    if chiave is None or len(parti) != 3 or parti[0] != VERSIONE or len(str(busta)) > 2_000_000:
        return None
    try:
        chiave.verify(_da_base64url(parti[2]), f"{parti[0]}.{parti[1]}".encode("ascii"))
        contenuto = json.loads(_da_base64url(parti[1]))
    except Exception:  # noqa: BLE001 - firma non valida (InvalidSignature) o contenuto che non si legge
        return None
    adesso = int(ora if ora is not None else time.time())
    if not isinstance(contenuto, dict) or contenuto.get("tipo") != tipo or contenuto.get("aud") != ID_APP:
        return None
    try:
        if not (int(contenuto["exp"]) > adesso and int(contenuto["iat"]) <= adesso + 60):
            return None
    except (KeyError, TypeError, ValueError):
        return None
    return contenuto
