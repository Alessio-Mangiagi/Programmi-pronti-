# "><(((º> sabusabu <º)))><"
"""JWT di accesso RS256 (15'), token parziale MFA, refresh token opachi."""
from __future__ import annotations

import hashlib
import json
import secrets
import time
import uuid
from dataclasses import dataclass

import jwt
from cryptography.hazmat.primitives import serialization

from ..config import Settings

ACCESS = "access"
# amr che valgono come secondo fattore: TOTP, chiave di sicurezza, MFA garantita dall'IdP del single sign-on
MFA_AMR = {"otp", "hwk", "mfa"}
MFA_PENDING = "mfa_pending"


@dataclass(frozen=True)
class Ticket:
    """Ticket da link (SSE, download filigranato) già verificato: chi, cosa, e i dati per contarne gli usi (B6)."""
    user_id: uuid.UUID
    jti: str
    exp: int
    revision_id: uuid.UUID | None = None
    inline: bool = False

    @property
    def ttl_left(self) -> int:
        """Secondi di validità rimasti: tanto devono vivere i contatori d'uso del ticket."""
        return max(self.exp - int(time.time()), 0)


@dataclass(frozen=True)
class AccessClaims:
    user_id: uuid.UUID
    org_id: uuid.UUID
    mfa: bool
    amr: list[str]
    jti: str


class TokenService:
    def __init__(self, settings: Settings, private_key_pem: bytes):
        self.s = settings
        self._private = serialization.load_pem_private_key(private_key_pem, password=None)
        self._public = self._private.public_key()
        jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self._public))
        self.kid = hashlib.sha256(jwk["n"].encode()).hexdigest()[:16]
        self.jwks = {"keys": [{**jwk, "kid": self.kid, "use": "sig", "alg": "RS256"}]}

    def _encode(self, claims: dict, ttl: int) -> str:
        now = int(time.time())
        payload = {"iss": self.s.jwt_issuer, "aud": self.s.jwt_audience, "iat": now, "exp": now + ttl,
                   "jti": str(uuid.uuid4()), **claims}
        return jwt.encode(payload, self._private, algorithm="RS256", headers={"kid": self.kid})

    def _decode(self, token: str, typ: str) -> dict:
        payload = jwt.decode(token, self._public, algorithms=["RS256"], audience=self.s.jwt_audience,
                             issuer=self.s.jwt_issuer, options={"require": ["exp", "iat", "sub", "typ"]})
        if payload["typ"] != typ:
            raise jwt.InvalidTokenError("tipo di token errato")
        return payload

    def issue_access(self, user_id: uuid.UUID, org_id: uuid.UUID, amr: list[str]) -> str:
        return self._encode({"typ": ACCESS, "sub": str(user_id), "org": str(org_id), "amr": amr,
                             "mfa": bool(MFA_AMR & set(amr))}, self.s.access_token_ttl_s)

    def decode_access(self, token: str) -> AccessClaims:
        p = self._decode(token, ACCESS)
        return AccessClaims(uuid.UUID(p["sub"]), uuid.UUID(p["org"]), bool(p.get("mfa")), p.get("amr", []), p["jti"])

    def issue_mfa_pending(self, user_id: uuid.UUID, *, enroll: bool) -> str:
        """Token parziale dopo la password: abilita solo verifica (o enrollment obbligatorio) MFA."""
        return self._encode({"typ": MFA_PENDING, "sub": str(user_id), "enroll": enroll}, self.s.mfa_pending_ttl_s)

    def decode_mfa_pending(self, token: str) -> tuple[uuid.UUID, bool]:
        p = self._decode(token, MFA_PENDING)
        return uuid.UUID(p["sub"]), bool(p.get("enroll"))


    def issue_sse_ticket(self, user_id: uuid.UUID) -> str:
        """Ticket di 60" per aprire lo stream SSE (EventSource non invia header Authorization)."""
        return self._encode({"typ": SSE, "sub": str(user_id)}, 60)

    def decode_sse_ticket(self, token: str) -> uuid.UUID:
        return self.sse_ticket(token).user_id

    def sse_ticket(self, token: str) -> Ticket:
        """Ticket SSE verificato, con ``jti`` ed ``exp`` per renderlo monouso (B6)."""
        p = self._decode(token, SSE)
        return Ticket(uuid.UUID(p["sub"]), str(p.get("jti") or ""), int(p["exp"]))

    def issue_download_ticket(self, user_id: uuid.UUID, revision_id: uuid.UUID, *, inline: bool) -> str:
        """Ticket di 5' per scaricare un PDF filigranato: il browser apre l'URL senza header Authorization."""
        return self._encode({"typ": DOWNLOAD, "sub": str(user_id), "rev": str(revision_id), "inline": inline}, 300)

    def decode_download_ticket(self, token: str) -> tuple[uuid.UUID, uuid.UUID, bool]:
        t = self.download_ticket(token)
        return t.user_id, t.revision_id, t.inline

    def download_ticket(self, token: str) -> Ticket:
        """Ticket di download verificato, con ``jti`` ed ``exp`` per contarne gli usi (B6)."""
        p = self._decode(token, DOWNLOAD)
        return Ticket(uuid.UUID(p["sub"]), str(p.get("jti") or ""), int(p["exp"]), uuid.UUID(p["rev"]),
                      bool(p.get("inline")))

    def issue_office_ticket(self, user_id: uuid.UUID, revision_id: uuid.UUID) -> str:
        """Ticket di 5' con cui il Document Server di OnlyOffice scarica il file da modificare.

        È un tipo a parte rispetto al ticket di download: quello porta a ``/watermarked`` e, se valesse anche
        su ``/office/files``, darebbe l'originale senza filigrana a chi ha solo il permesso di scaricare (M1)."""
        return self._encode({"typ": OFFICE, "sub": str(user_id), "rev": str(revision_id)}, 300)

    def decode_office_ticket(self, token: str) -> tuple[uuid.UUID, uuid.UUID]:
        p = self._decode(token, OFFICE)
        return uuid.UUID(p["sub"]), uuid.UUID(p["rev"])

    def issue_share_pass(self, folder_id: uuid.UUID, password_version: str, ttl: int) -> str:
        """Permesso di aprire un link con password (ADR-60): vale per quella cartella e per quella password
        (``pv`` = impronta dell'hash: cambiarla o toglierla invalida i permessi già dati)."""
        return self._encode({"typ": SHARE_PASS, "sub": str(folder_id), "pv": password_version}, ttl)

    def share_pass(self, token: str) -> tuple[uuid.UUID, str]:
        p = self._decode(token, SHARE_PASS)
        return uuid.UUID(p["sub"]), str(p.get("pv") or "")

    def decode_export(self, token: str) -> dict:
        """Verifica la firma di un export (G49): RS256 con la chiave del server, ``typ`` export, nessuna
        scadenza né audience. Solleva ``jwt.PyJWTError`` se la firma non regge o non è un export."""
        payload = jwt.decode(token, self._public, algorithms=["RS256"], issuer=self.s.jwt_issuer,
                             options={"verify_aud": False, "require": ["iss", "iat", "typ", "sha256"]})
        if payload.get("typ") != "export":
            raise jwt.InvalidTokenError("non è la firma di un export")
        return payload

    def sign_export(self, claims: dict) -> str:
        """Firma RS256 di un export (es. registro attività), verificabile con la JWKS pubblica.
        Nessuna scadenza: la firma attesta il contenuto al momento dell'emissione."""
        now = int(time.time())
        payload = {"iss": self.s.jwt_issuer, "iat": now, "typ": "export", "jti": str(uuid.uuid4()), **claims}
        return jwt.encode(payload, self._private, algorithm="RS256", headers={"kid": self.kid})


SSE = "sse"
DOWNLOAD = "download"
# Usi ammessi di un ticket di download (B6, revisione di sicurezza del 03/11/2026). Come allegato il browser apre
# il link una volta sola (il pulsante "Scarica" chiede ogni volta un link nuovo): monouso. Nel visualizzatore il
# frontend tiene il link in cache 4' e lo riapre a ogni apertura del documento (e due volte in sviluppo, React
# StrictMode): fino a 10 usi, tutti dallo stesso IP del primo.
DOWNLOAD_MAX_USES_ATTACHMENT = 1
DOWNLOAD_MAX_USES_INLINE = 10
SHARE_PASS = "share_pass"    # permesso di 12 ore su un link con password (ADR-60), in un cookie del solo link
OFFICE = "office"            # ticket per il Document Server di OnlyOffice: vale solo su /office/files (M1)


def new_opaque_token() -> tuple[str, bytes]:
    """Restituisce (token da consegnare al client, hash SHA-256 da salvare)."""
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()
