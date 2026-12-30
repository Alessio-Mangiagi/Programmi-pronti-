# "><(((º> sabusabu <º)))><"
"""Firma digitale per tutta la suite Cosedil: apre la busta (o il PDF firmato) e verifica le firme.

Formati (voce 122 dell'elenco da-implementare.md, 01/12/2026, per i quattro ultimi):
  - `.p7m` (CAdES): busta PKCS#7/CMS (SignedData) che contiene il documento e una o più firme; una busta può
    contenerne un'altra (`.p7m.p7m`, firme "a matrioska");
  - `.p7s` (CAdES staccata): solo le firme, il documento sta in un file a parte e si passa con `documento=`;
  - `.tsd` (RFC 5544, TimeStampedData): un documento (di solito un `.p7m`) con una marca temporale accanto;
  - `.m7m` (formato italiano, Dike/ArubaSign): messaggio MIME con il `.p7m` e la marca temporale (`.tsr`);
  - PAdES: PDF con la firma dentro (dizionario /Sig con /ByteRange e /Contents), comprese le marche temporali
    del documento (ETSI.RFC3161). Il PDF resta com'è: il documento "contenuto" è il PDF stesso.
La marca di una `.tsd`/`.m7m`, o la marca del documento in un PDF, copre anche le firme che stanno dentro: se una
firma non ha una marca sua valida, la sua data di riferimento diventa quella della marca esterna (come Dike).

Per i `.p7m` questo modulo:

  1. tira fuori il documento (anche da buste annidate, in DER, BER o base64), così i programmi lo leggono come
     un PDF qualunque;
  2. verifica ogni firma come fanno i programmi di verifica (Dike, ArubaSign), richiesta del 06/11/2026
     "verifica completa con i certificati degli enti riconosciuti":
       - integrità: impronta del documento nell'attributo firmato messageDigest e firma crittografica;
       - legame col certificato (attributo ESS signing-certificate, se c'è);
       - catena del certificato fino a un ente certificatore qualificato degli elenchi ufficiali (Trusted List
         europea con quella italiana di AgID, vedi `elenchi_fiduciari`), nello stato "granted" alla data di
         riferimento;
       - revoca (OCSP o CRL scaricati dagli indirizzi del certificato) e scadenza;
       - marca temporale dentro la firma (CAdES-T): se c'è ed è valida, la data di riferimento è la sua;
         altrimenti è adesso (regola italiana: senza marca la firma vale se il certificato è valido oggi);
       - certificato qualificato (QcCompliance) e su dispositivo sicuro (QcSSCD) = firma digitale.

Esito per firma e per busta: "valida", "non valida" (documento alterato, certificato revocato o scaduto senza
marca, catena falsa) oppure "da verificare" (revoca non controllabile senza rete, ente non presente negli elenchi,
certificato non qualificato). L'esito della busta è il peggiore fra le sue firme.

Lo usano i programmi attraverso la riga di comando `firma.py` (stesso ambiente Python per tutti:
`shared/firma/.venv`, vedi README). Non solleva eccezioni per firme sbagliate: le descrive nell'esito; solleva
`FirmaErrore` solo se il file non è una busta leggibile.
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import email
import hashlib
import os
import re
import zlib
from datetime import UTC, datetime, timedelta
from pathlib import PurePath

from asn1crypto import cms, crl, ocsp, tsp, x509
from asn1crypto.algos import DigestAlgorithm
from asn1crypto.core import Any, OctetString, Sequence, SequenceOf
from pyhanko_certvalidator import CertificateValidator, ValidationContext
from pyhanko_certvalidator import errors as verr
from pyhanko_certvalidator.sig_validate import DefaultSignatureValidator, SignatureValidationContext

import elenchi_fiduciari

OID_SIGNED_DATA = b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x02"     # 1.2.840.113549.1.7.2 in DER
OID_TIMESTAMPED_DATA = b"\x06\x0b\x2a\x86\x48\x86\xf7\x0d\x01\x09\x10\x01\x1f"  # 1.2.840.113549.1.9.16.1.31 (.tsd)
ESTENSIONI_BUSTA = (".p7m", ".tsd", ".m7m")                              # buste che contengono il documento
ESTENSIONE_STACCATA = ".p7s"                                             # solo firme: il documento è a parte
# /ByteRange [0 b c d] di un dizionario di firma PDF: i byte firmati sono [0, b) e [c, c+d)
RX_BYTERANGE = re.compile(rb"/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]")
OID_QC_COMPLIANCE = b"\x06\x06\x04\x00\x8e\x46\x01\x01"                # 0.4.0.1862.1.1: certificato qualificato
OID_QC_SSCD = b"\x06\x06\x04\x00\x8e\x46\x01\x04"                      # 0.4.0.1862.1.4: chiave su dispositivo sicuro
OID_SIGNING_CERT_V2 = "1.2.840.113549.1.9.16.2.47"
OID_SIGNING_CERT = "1.2.840.113549.1.9.16.2.12"
MAX_LIVELLI = 10                                                         # buste annidate: oltre è un file anomalo
GRAVITA = {"valida": 0, "da verificare": 1, "non valida": 2}


class FirmaErrore(Exception):
    """Il file sembra una busta firmata ma non si riesce a leggere (rotto, troncato, firma staccata)."""


# ---------------------------------------------------------------------------------------------------------------
# Riconoscere e aprire la busta
# ---------------------------------------------------------------------------------------------------------------
def _decodifica(dati: bytes) -> bytes | None:
    """I byte DER di una struttura ASN.1: il file così com'è se inizia con una SEQUENCE, oppure decodificato da
    base64 / PEM (molte PEC e alcuni programmi di firma salvano il .p7m in base64). None se non è nessuno dei due."""
    if dati[:1] == b"\x30":
        return dati
    if dati.lstrip()[:2] not in (b"MI", b"MC", b"--"):                 # né base64 né PEM: inutile decodificare
        return None
    testo = dati.strip()
    if testo.startswith(b"-----BEGIN"):
        testo = b"".join(r for r in testo.splitlines() if r and not r.startswith(b"-----"))
    if testo[:2] in (b"MI", b"MC"):                                     # "0\x82…" / "0\x80…" in base64
        try:
            der = base64.b64decode(re.sub(rb"\s+", b"", testo), validate=True)
        except (binascii.Error, ValueError):
            return None
        return der if der[:1] == b"\x30" else None
    return None


def _oid_esterno(der: bytes, oid: bytes) -> bool:
    """Vero se il ContentInfo esterno è di quel tipo: l'OID sta subito dopo l'intestazione della SEQUENCE.
    Non basta cercarlo nei primi byte: una .tsd con metadati corti o assenti ha il SignedData del .p7m contenuto
    entro i primi 64 byte e verrebbe scambiata per un .p7m (difetto trovato il 01/12/2026)."""
    if len(der) < 2 or der[0] != 0x30:
        return False
    n = der[1]
    inizio = 2 if n < 0x80 or n == 0x80 else 2 + (n & 0x7F)            # lunghezza corta, indefinita (BER) o lunga
    return der[inizio:inizio + len(oid)] == oid


def _der_da(dati: bytes, oid: bytes = OID_SIGNED_DATA) -> bytes | None:
    """I byte DER della busta di quel tipo (SignedData, o TimeStampedData con oid=OID_TIMESTAMPED_DATA), anche da
    base64 / PEM. None se il file non è una busta di quel tipo."""
    der = _decodifica(dati)
    return der if der is not None and _oid_esterno(der, oid) else None


def _sembra_m7m(dati: bytes) -> bool:
    """Un .m7m è un messaggio MIME multipart con una parte di marca temporale. Si chiede anche la marca perché un
    .eml qualunque con un .p7m allegato non è un .m7m (lo scambieremmo per una busta marcata)."""
    testa = dati[:4096].lstrip().lower()
    return (testa.startswith((b"mime-version:", b"content-type:")) and b"multipart" in testa
            and re.search(rb"timestamp|\.tsr\b|\.tst\b", dati, re.I) is not None)


def _tipo_busta(dati: bytes) -> str | None:
    """"p7m", "tsd", "m7m" dal contenuto (non dal nome), None se il file non è una di queste buste."""
    if _der_da(dati) is not None:
        return "p7m"
    if _der_da(dati, OID_TIMESTAMPED_DATA) is not None:
        return "tsd"
    if _sembra_m7m(dati):
        return "m7m"
    return None


def e_busta_firmata(dati: bytes, nome: str | None = None) -> bool:
    """Vero se il file è una busta che contiene il documento (.p7m, .tsd, .m7m): per nome o per contenuto
    (anche senza estensione). I PDF firmati dentro (PAdES) e le firme staccate (.p7s) hanno funzioni loro."""
    if nome and nome.lower().rstrip().endswith(ESTENSIONI_BUSTA):
        return True
    return _tipo_busta(dati) is not None


def e_firma_staccata(nome: str | None) -> bool:
    """Vero per un file di sole firme (.p7s): da aprire insieme al documento firmato (`apri(..., documento=)`)."""
    return bool(nome) and str(nome).lower().rstrip().endswith(ESTENSIONE_STACCATA)


def e_pdf_firmato(dati: bytes) -> bool:
    """Vero se il file è un PDF con almeno una firma dentro (PAdES) o una marca del documento: basta cercare
    /ByteRange, che c'è solo nei dizionari di firma già firmati (un campo firma vuoto non ce l'ha)."""
    return b"%PDF-" in dati[:1024] and RX_BYTERANGE.search(dati) is not None


NOMI_RISERVATI_WINDOWS = frozenset(["CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)),
                                    *(f"LPT{i}" for i in range(1, 10))])


def nome_contenuto(nome: str | None, contenuto: bytes) -> str:
    """"contratto.pdf.p7m" → "contratto.pdf" (anche .tsd, .m7m, .p7s, una dentro l'altra); senza estensione utile
    la si deduce dal contenuto."""
    base = PurePath(nome or "documento").name
    while base.lower().endswith(ESTENSIONI_BUSTA + (ESTENSIONE_STACCATA,)):
        base = base[:-4]
    # Un nome fatto solo di punti e spazi ("...p7m" diventava "..") o un nome riservato di Windows (CON, NUL,
    # COM1...) non è un nome di file: chi lo usa per salvare il contenuto scriverebbe nella cartella sopra o su
    # un dispositivo. Si riparte da "documento" / si mette un trattino basso davanti (30/12/2026).
    if not base.strip(". "):
        base = "documento"
    if base.split(".", 1)[0].strip().upper() in NOMI_RISERVATI_WINDOWS:
        base = "_" + base
    if "." not in base.strip("."):
        if contenuto[:5] == b"%PDF-":
            base += ".pdf"
        elif contenuto[:4] == b"PK\x03\x04":
            base += ".zip"
    return base or "documento.pdf"


def _contenuto(signed: cms.SignedData) -> bytes:
    econtent = signed["encap_content_info"]["content"]
    if econtent.native is None:
        raise FirmaErrore("Firma staccata (.p7s): per verificarla serve anche il documento firmato")
    valore = econtent.native
    return valore if isinstance(valore, bytes) else econtent.contents


# ---------------------------------------------------------------------------------------------------------------
# Una firma (SignerInfo)
# ---------------------------------------------------------------------------------------------------------------
def _attributo(attrs, nome_o_oid: str):
    if not attrs:
        return None
    for a in attrs:
        if a["type"].native == nome_o_oid or a["type"].dotted == nome_o_oid:
            return a["values"][0]
    return None


def _certificato_firmatario(signed: cms.SignedData, si: cms.SignerInfo) -> x509.Certificate | None:
    sid = si["sid"]
    for c in signed["certificates"] or []:
        if c.name != "certificate":
            continue
        cert = c.chosen
        if sid.name == "issuer_and_serial_number":
            if (cert.issuer == sid.chosen["issuer"] and cert.serial_number == sid.chosen["serial_number"].native):
                return cert
        elif cert.key_identifier == sid.chosen.native:
            return cert
    return None


def _altri_certificati(signed: cms.SignedData) -> list[x509.Certificate]:
    return [c.chosen for c in signed["certificates"] or [] if c.name == "certificate"]


def _integrita(si: cms.SignerInfo, cert: x509.Certificate, contenuto: bytes) -> tuple[bool, str | None]:
    """Impronta del documento e firma crittografica. (ok, motivo se non ok)."""
    algo = si["digest_algorithm"]["algorithm"].native
    try:
        impronta = hashlib.new(algo, contenuto).digest()
    except ValueError:
        return False, f"Algoritmo di impronta non supportato: {algo}"
    attrs = si["signed_attrs"]
    if attrs:
        md = _attributo(attrs, "message_digest")
        if md is None or md.native != impronta:
            return False, "Il documento è stato modificato dopo la firma (impronta diversa)"
        firmati = b"\x31" + attrs.dump()[1:]                       # gli attributi si firmano come SET, non [0]
    else:
        firmati = contenuto
    try:
        DefaultSignatureValidator().validate_signature(
            si["signature"].native, firmati, cert.public_key, si["signature_algorithm"],
            SignatureValidationContext(contextual_md_algorithm=algo))
    except verr.InvalidSignature:
        return False, "Firma crittografica non valida"
    except (verr.AlgorithmNotSupported, verr.PSSParameterMismatch, verr.DSAParametersUnavailable) as e:
        return False, f"Algoritmo di firma non supportato: {e}"
    # attributo ESS (RFC 5035): lega la firma proprio a questo certificato, così non lo si può scambiare con un
    # altro dello stesso titolare. asn1crypto non conosce gli OID: si rilegge il valore con le strutture qui sotto.
    for oid, struttura in ((OID_SIGNING_CERT_V2, _SigningCertificateV2), (OID_SIGNING_CERT, _SigningCertificate)):
        v = _attributo(attrs, oid)
        if v is None:
            continue
        try:
            primo = struttura.load(v.dump())["certs"][0]
            alg = primo["hash_algorithm"]["algorithm"].native if isinstance(primo, _ESSCertIDv2) else "sha1"
            if hashlib.new(alg, cert.dump()).digest() != primo["cert_hash"].native:
                return False, "La firma non corrisponde al certificato allegato (attributo signing-certificate)"
        except Exception:                                              # noqa: BLE001 - attributo malformato
            return False, "Attributo signing-certificate illeggibile"
        break
    return True, None


class _ESSCertIDv2(Sequence):
    _fields = [("hash_algorithm", DigestAlgorithm, {"default": {"algorithm": "sha256"}}),
               ("cert_hash", OctetString), ("issuer_serial", Any, {"optional": True})]


class _ESSCertID(Sequence):
    _fields = [("cert_hash", OctetString), ("issuer_serial", Any, {"optional": True})]


class _CertIDsV2(SequenceOf):
    _child_spec = _ESSCertIDv2


class _CertIDs(SequenceOf):
    _child_spec = _ESSCertID


class _SigningCertificateV2(Sequence):
    _fields = [("certs", _CertIDsV2), ("policies", Any, {"optional": True})]


class _SigningCertificate(Sequence):
    _fields = [("certs", _CertIDs), ("policies", Any, {"optional": True})]


def _descrivi_certificato(cert: x509.Certificate) -> dict:
    s = cert.subject.native
    nome = s.get("common_name") or " ".join(x for x in (s.get("given_name"), s.get("surname")) if x)
    seriale = s.get("serial_number") or ""
    cf = seriale.split("-", 1)[1] if seriale[:6].upper() in ("TINIT-", "IDCIT-") else seriale or None
    estensioni = b"".join(e["extn_value"].contents for e in cert["tbs_certificate"]["extensions"] or []
                          if e["extn_id"].dotted == "1.3.6.1.5.5.7.1.3")
    uso = cert.key_usage_value.native if cert.key_usage_value else set()
    emittente = cert.issuer.native
    return {
        "firmatario": nome or "(nome assente)", "codice_fiscale": cf,
        "organizzazione": s.get("organization_name"),
        "ente_certificatore": emittente.get("organization_name") or emittente.get("common_name"),
        "certificato_valido_dal": cert.not_valid_before.isoformat(), "certificato_valido_al": cert.not_valid_after.isoformat(),
        "qualificato": OID_QC_COMPLIANCE in estensioni, "dispositivo_sicuro": OID_QC_SSCD in estensioni,
        "non_ripudio": "non_repudiation" in uso,
    }


# Esiti di _catena già calcolati nell'apertura in corso (lo azzera apri()): nei PDF firmati la stessa persona
# firma spesso più campi (3 firme uguali nei contratti veri) e ogni controllo di revoca in rete costa secondi.
_memo_catena: dict = {}


def _catena(cert, altri, ancore, momento: datetime, rete: bool, crls, uso_esteso=None) -> tuple[str, str | None]:
    """Catena e revoca con pyhanko-certvalidator. ("ok" | "non valida" | "da verificare", motivo). Lo stesso
    certificato alla stessa data dà lo stesso esito: dentro un'apertura si calcola una volta sola."""
    chiave = (cert.sha256, momento.isoformat(), rete, tuple(sorted(uso_esteso or ())), len(ancore))
    if chiave not in _memo_catena:
        _memo_catena[chiave] = _catena_calcolata(cert, altri, ancore, momento, rete, crls, uso_esteso)
    return _memo_catena[chiave]


def _canale_di_rete():
    """Con quale libreria pyhanko scarica revoche e certificati. None = la sua scelta (aiohttp se c'è, se no
    requests), come sempre nella suite.
    Con FIRMA_SOLO_INTERNET acceso (il default dal 30/12/2026: si spegne solo con 0 / no / false / off, vedi
    firma.py _solo_internet_acceso, stessa regola) si impone requests: il
    limite agli indirizzi pubblici sta in socket.getaddrinfo, e requests ci passa per ogni collegamento, anche
    quando nel certificato c'è un indirizzo IP scritto in chiaro. aiohttp in quel caso si collega senza chiedere
    niente a getaddrinfo: con lui http://127.0.0.1/... scritto in un certificato passerebbe."""
    if os.environ.get("FIRMA_SOLO_INTERNET", "").strip().lower() in ("0", "no", "false", "off"):
        return None
    from pyhanko_certvalidator.fetchers.requests_fetchers import RequestsFetcherBackend
    return RequestsFetcherBackend()


def _catena_calcolata(cert, altri, ancore, momento: datetime, rete: bool, crls, uso_esteso=None) -> tuple[str, str | None]:
    if not ancore:
        return "da verificare", "Elenchi degli enti certificatori non disponibili (rete assente al primo avvio?)"
    # data nel passato (marca temporale, data dichiarata): le risposte OCSP/CRL di oggi valgono anche per allora
    passato = momento < datetime.now(UTC) - timedelta(minutes=5)
    ctx = ValidationContext(trust_roots=ancore, other_certs=altri, moment=momento, allow_fetching=rete,
                            crls=list(crls), revocation_mode="hard-fail", retroactive_revinfo=passato,
                            fetcher_backend=_canale_di_rete() if rete else None)
    validatore = CertificateValidator(cert, altri, validation_context=ctx)
    try:
        asyncio.run(validatore.async_validate_usage(set(), extended_key_usage=uso_esteso))
        return "ok", None
    except verr.RevokedError as e:
        return "non valida", f"Certificato revocato ({e})"
    except verr.ExpiredError:
        return "scaduto", "Certificato scaduto alla data di riferimento"
    except verr.NotYetValidError:
        return "non valida", "Certificato non ancora valido alla data di riferimento"
    except verr.PathBuildingError:
        return "da verificare", "L'ente che ha emesso il certificato non è fra gli enti certificatori qualificati degli elenchi ufficiali"
    except (verr.InsufficientRevinfoError, verr.StaleRevinfoError) as e:
        return "da verificare", f"Stato di revoca non controllabile ({e.__class__.__name__}): manca la rete o l'ente non risponde"
    except verr.PathValidationError as e:
        return "non valida", f"Catena del certificato non valida: {e}"
    except Exception as e:                                             # noqa: BLE001 - rete, formati strani
        return "da verificare", f"Verifica della catena non completata: {e}"


def _info_marca(token: cms.ContentInfo) -> tsp.TSTInfo:
    """Il TSTInfo (data, impronta marcata) dentro un token di marca temporale."""
    tsigned = token["content"]
    info = tsigned["encap_content_info"]["content"].parsed
    return info if isinstance(info, tsp.TSTInfo) else tsp.TSTInfo.load(_contenuto(tsigned))


def _verifica_marca(token: cms.ContentInfo, marcati: list[bytes], rete: bool, crls, elenchi,
                    motivo_impronta: str = "La marca temporale non si riferisce a questa firma") -> dict:
    """Verifica una marca temporale (RFC 3161) come una firma: integrità, impronta marcata uguale all'hash di uno
    dei `marcati` (i dati che la marca deve coprire, a volte calcolabili in più modi), ente di marcatura negli
    elenchi alla data della marca. Rende {"data", "valida", "esito", "motivo", "ente"}; con elenchi=None (apertura
    senza verifica) descrive soltanto: valida ed esito None."""
    try:
        info = _info_marca(token)
        data = info["gen_time"].native
        imprint = info["message_imprint"]
        algo = imprint["hash_algorithm"]["algorithm"].native
        esito = {"data": data.isoformat(), "valida": False, "esito": "non valida", "motivo": None, "ente": None}
        tsigned = token["content"]
        tsi = tsigned["signer_infos"][0]
        tcert = _certificato_firmatario(tsigned, tsi)
        if tcert is not None:
            esito["ente"] = (tcert.subject.native.get("organization_name") or tcert.subject.native.get("common_name"))
        if elenchi is None:
            return {**esito, "valida": None, "esito": None, "motivo": "Marca temporale non verificata"}
        if not any(hashlib.new(algo, m).digest() == imprint["hashed_message"].native for m in marcati):
            esito["motivo"] = motivo_impronta
            return esito
        if tcert is None:
            esito["motivo"] = "Certificato dell'ente di marcatura assente"
            return esito
        ok, motivo = _integrita(tsi, tcert, _contenuto(tsigned))
        if not ok:
            esito["motivo"] = f"Marca temporale alterata: {motivo}"
            return esito
        stato, motivo = _catena(tcert, _altri_certificati(tsigned), elenchi.ancore(data, marca=True), data, rete,
                                crls, uso_esteso={"time_stamping"})
        esito["valida"] = stato == "ok"
        # l'ente di marcatura scaduto o revocato alla data della marca la rende falsa; enti fuori dagli elenchi o
        # revoca non controllabile la lasciano da verificare, come per le firme
        esito["esito"] = "valida" if stato == "ok" else "non valida" if stato in ("non valida", "scaduto") else "da verificare"
        esito["motivo"] = motivo
        return esito
    except FirmaErrore:
        raise
    except Exception as e:                                             # noqa: BLE001 - token malformato
        return {"data": None, "valida": False, "esito": "non valida", "motivo": f"Marca temporale illeggibile: {e}",
                "ente": None}


def _marca_temporale(si: cms.SignerInfo, rete: bool, crls, elenchi) -> dict | None:
    """Marca temporale CAdES-T (attributo non firmato signature-time-stamp-token): l'impronta marcata è l'hash del
    valore della firma."""
    token = _attributo(si["unsigned_attrs"], "signature_time_stamp_token")
    if token is None:
        return None
    return _verifica_marca(token, [si["signature"].native], rete, crls, elenchi)


def _token_marca(dati: bytes) -> cms.ContentInfo | None:
    """Il token di marca temporale da un file .tsr/.tst: risposta completa del servizio (TimeStampResp) oppure il
    solo token (SignedData con dentro un TSTInfo), in DER o base64. None se non è una marca. La risposta
    completa comincia con lo stato, non con un OID: per questo si decodifica soltanto, senza _der_da."""
    der = _decodifica(dati)
    if der is None:
        return None
    try:
        ci = cms.ContentInfo.load(der)
        if ci["content_type"].native == "signed_data" and ci["content"]["encap_content_info"]["content_type"].native == "tst_info":
            return ci
    except Exception:                                                  # noqa: BLE001 - non è un token: si prova la risposta
        pass
    try:
        token = tsp.TimeStampResp.load(der)["time_stamp_token"]
        if token["content"]["encap_content_info"]["content_type"].native == "tst_info":
            return token
    except Exception:                                                  # noqa: BLE001 - né token né risposta
        pass
    return None


def _verifica_firma(signed, si, contenuto, *, rete, crls, elenchi, adesso, marca_esterna=None) -> dict:
    """Verifica una firma (SignerInfo) sul `contenuto` firmato. marca_esterna: marca valida che copre anche questa
    firma (busta .tsd/.m7m, marca del documento in un PDF): vale come data di riferimento se la firma non ne ha
    una sua valida, e nel rapporto compare come marca_temporale con "esterna": True."""
    cert = _certificato_firmatario(signed, si)
    if cert is None:
        return {"esito": "non valida", "motivi": ["Certificato del firmatario assente nella busta"], "firmatario": "?"}
    f = _descrivi_certificato(cert)
    data_firma = _attributo(si["signed_attrs"], "signing_time")
    f["data_firma_dichiarata"] = data_firma.native.isoformat() if data_firma is not None else None
    motivi, esito = [], "valida"

    integra, motivo = _integrita(si, cert, contenuto)
    f["integra"] = integra
    if not integra:
        f.update(esito="non valida", motivi=[motivo], marca_temporale=None, catena=None, data_riferimento=None)
        return f

    marca = _marca_temporale(si, rete, crls, elenchi) if elenchi is not None else None
    usata = marca
    if not (marca and marca["valida"]) and marca_esterna and marca_esterna.get("valida"):
        usata = {**marca_esterna, "esterna": True}
    f["marca_temporale"] = usata
    riferimento = datetime.fromisoformat(usata["data"]) if usata and usata["valida"] else adesso
    f["data_riferimento"] = riferimento.isoformat()
    if marca and not marca["valida"]:
        motivi.append(f"Marca temporale non valida: {marca['motivo']}")

    altri = _altri_certificati(signed)
    stato, motivo = _catena(cert, altri, elenchi.ancore(riferimento) if elenchi else [], riferimento, rete, crls)
    f["catena"] = stato
    if stato == "scaduto":
        esito = "non valida"
        motivi.append(f"Certificato scaduto il {cert.not_valid_after:%d/%m/%Y} e firma senza marca temporale valida")
        if data_firma is not None and elenchi is not None:
            # come i programmi di verifica: alla data dichiarata dal firmatario il certificato era valido?
            prima, _ = _catena(cert, altri, elenchi.ancore(data_firma.native), data_firma.native, rete, crls)
            if prima == "ok":
                motivi.append(f"Alla data dichiarata di firma ({data_firma.native:%d/%m/%Y}) il certificato era "
                              "valido, ma la data non è provata da una marca temporale")
    elif stato != "ok":
        esito = "non valida" if stato == "non valida" else "da verificare"
        motivi.append(motivo)
    if esito == "valida" and not f["qualificato"]:
        esito = "da verificare"
        motivi.append("Certificato non qualificato: firma elettronica avanzata, non firma digitale")
    elif esito == "valida" and not f["dispositivo_sicuro"]:
        motivi.append("Firma elettronica qualificata (il certificato non dichiara il dispositivo sicuro)")
    if marca and not marca["valida"] and esito == "valida":
        esito = "da verificare"
    f["tipo"] = ("firma digitale" if f["qualificato"] and f["dispositivo_sicuro"]
                 else "firma elettronica qualificata" if f["qualificato"] else "firma elettronica")
    f["esito"] = esito
    f["motivi"] = [m for m in motivi if m]
    return f


# ---------------------------------------------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------------------------------------------
def _descrivi_senza_verifica(signed, si) -> dict:
    """Firmatario e data dichiarata di una firma, senza controlli (apertura con verifica=False)."""
    cert = _certificato_firmatario(signed, si)
    f = _descrivi_certificato(cert) if cert else {"firmatario": "?"}
    f.update(esito=None, motivi=["Firma non verificata"])
    data_firma = _attributo(si["signed_attrs"], "signing_time")
    f["data_firma_dichiarata"] = data_firma.native.isoformat() if data_firma is not None else None
    return f


def _esito_peggiore(firme: list[dict], marche: list[dict]) -> str | None:
    """L'esito del file: il peggiore fra firme e marche esterne (None se nulla è stato verificato)."""
    esiti = [x["esito"] for x in firme + marche if x.get("esito")]
    return max(esiti, key=GRAVITA.get, default=None)


def _apri_tsd(dati: bytes, rete, crls, elenchi) -> tuple[bytes, dict]:
    """Busta .tsd (RFC 5544): (documento contenuto, marca verificata). L'impronta della prima marca copre il
    contenuto, oppure i metadati DER + il contenuto se la busta dichiara hashProtected; le marche successive
    (rinnovi) non servono a stabilire la data."""
    der = _der_da(dati, OID_TIMESTAMPED_DATA)
    try:
        ci = cms.ContentInfo.load(der)
        tsd = ci["content"]
        contenuto = tsd["content"].native
        if contenuto is None:
            raise FirmaErrore("La busta .tsd non contiene il documento (riferimento a un file esterno non gestito)")
        prove = tsd["temporal_evidence"]
        if prove.name != "tst_evidence" or len(prove.chosen) == 0:
            raise FirmaErrore("La busta .tsd non contiene una marca temporale leggibile")
        # TimeStampAndCRL.time_stamp è un ContentInfo (SignedData con TSTInfo): lo si rilegge come tale
        token = cms.ContentInfo.load(prove.chosen[0]["time_stamp"].dump())
        meta = tsd["meta_data"]
        marcati = [contenuto]
        if meta.native is not None and meta["hash_protected"].native:
            marcati.insert(0, meta.dump() + contenuto)
    except FirmaErrore:
        raise
    except Exception as e:                                             # noqa: BLE001 - DER rotto, troncato
        raise FirmaErrore(f"Busta .tsd illeggibile: {e}") from e
    marca = _verifica_marca(token, marcati, rete, crls, elenchi, "La marca temporale non si riferisce a questo documento")
    return contenuto, {**marca, "formato": "tsd"}


def _apri_m7m(dati: bytes, rete, crls, elenchi) -> tuple[bytes, dict]:
    """Busta .m7m (messaggio MIME): (busta .p7m, marca verificata). Le parti si riconoscono dal contenuto, non dal
    tipo MIME dichiarato (i programmi di firma non usano tutti gli stessi): la marca è un token RFC 3161 o una
    risposta del servizio, il .p7m è l'altro SignedData. L'impronta della marca copre i byte del .p7m."""
    busta = token = None
    try:
        for parte in email.message_from_bytes(dati).walk():
            if parte.is_multipart():
                continue
            corpo = parte.get_payload(decode=True) or b""
            if token is None and (t := _token_marca(corpo)) is not None:
                token = t
            elif busta is None and _der_da(corpo) is not None:
                busta = corpo
    except Exception as e:                                             # noqa: BLE001 - MIME rotto
        raise FirmaErrore(f"Busta .m7m illeggibile: {e}") from e
    if busta is None:
        raise FirmaErrore("La busta .m7m non contiene un documento firmato (.p7m)")
    if token is None:
        raise FirmaErrore("La busta .m7m non contiene una marca temporale leggibile")
    marca = _verifica_marca(token, [busta, _der_da(busta) or busta], rete, crls, elenchi,
                            "La marca temporale non si riferisce a questo documento")
    return busta, {**marca, "formato": "m7m"}


def _apri_staccata(dati: bytes, documento: bytes, nome, *, verifica, rete, crls, elenchi, adesso) -> dict:
    """Firma staccata .p7s: le firme stanno in `dati`, il documento firmato è `documento` (file a parte)."""
    der = _der_da(dati)
    if der is None:
        raise FirmaErrore("Il file .p7s non contiene firme leggibili")
    try:
        ci = cms.ContentInfo.load(der)
        if ci["content_type"].native != "signed_data":
            raise FirmaErrore("Il file .p7s non è di tipo SignedData")
        signed = ci["content"]
        interno = signed["encap_content_info"]["content"].native
        signer_infos = list(signed["signer_infos"])
    except FirmaErrore:
        raise
    except Exception as e:                                             # noqa: BLE001
        raise FirmaErrore(f"File .p7s illeggibile: {e}") from e
    if interno is not None and interno != documento:
        # alcuni programmi chiamano .p7s anche una busta con dentro il documento: deve essere lo stesso file
        raise FirmaErrore("Il file .p7s contiene già un documento, diverso da quello indicato")
    firme = []
    for si in signer_infos:
        f = (_verifica_firma(signed, si, documento, rete=rete, crls=crls, elenchi=elenchi, adesso=adesso)
             if verifica else _descrivi_senza_verifica(signed, si))
        f["livello"] = 1
        firme.append(f)
    esito = _esito_peggiore(firme, [])
    return {"firmato": True, "formato": "p7s", "contenuto": documento, "nome_contenuto": nome_contenuto(nome, documento),
            "livelli": 1, "firme": firme, "marche": [], "esito": esito, "riepilogo": riepilogo(firme, esito),
            "elenchi": elenchi.descrizione() if elenchi is not None else None}


# ---------------------------------------------------------------------------------------------------------------
# PDF firmati: le aggiunte dopo l'ultima firma sono solo informazioni di verifica (DSS)?
# ---------------------------------------------------------------------------------------------------------------
# Un PDF si modifica accodando una "revisione": oggetti nuovi o riscritti, una tabella xref che dice dove stanno e
# un trailer che indica il catalogo. Dopo l'ultima firma è normale trovare UNA sola cosa: le informazioni per la
# verifica nel tempo (PAdES-LT), cioè un dizionario /DSS agganciato al catalogo con certificati, CRL e risposte
# OCSP. Qualunque altra aggiunta può cambiare ciò che si vede (pagine, importi, note) senza toccare i byte firmati.
#
# Fino al 30/12/2026 bastava che nei byte aggiunti comparisse il testo "/DSS": un PDF firmato a cui si accodava
# una pagina diversa e il commento "% /DSS" risultava ancora "Firma valida" (falla trovata nelle prove di
# sicurezza). Adesso la coda si legge davvero, e vale come "solo DSS" soltanto se TUTTO quello che contiene è
# riconosciuto e innocuo; al primo dubbio (sintassi non prevista, PDF cifrato, oggetto in più) la risposta è no e
# l'esito torna "da verificare". Si sbaglia solo dalla parte prudente.
#
# Qui sotto c'è quel tanto di sintassi PDF che serve: valori, oggetti, tabelle xref (classiche e a flusso) e
# flussi di oggetti compressi. Non è un lettore di PDF e non deve diventarlo (pyHanko completo avrebbe chiesto di
# reinstallare l'ambiente su ogni PC, vedi README).
class _PdfNonChiaro(Exception):
    """La struttura del PDF non è quella prevista: chi chiama tratta l'aggiunta come una modifica."""


_PDF_SPAZI = b"\x00\t\n\x0c\r "
_PDF_DELIMITATORI = b"()<>[]{}/%"
_S = rb"[\x00\t\n\x0c\r ]"                                              # uno spazio della sintassi PDF
_FINE_PAROLA = rb"(?![^\x00\t\n\x0c\r ()<>\[\]{}/%])"                   # dopo non c'è un altro carattere "normale"
_RX_PDF_RIF = re.compile(rb"(\d{1,10})" + _S + rb"+(\d{1,5})" + _S + rb"+R" + _FINE_PAROLA)
_RX_PDF_NUMERO = re.compile(rb"[+-]?(?:\d+\.\d*|\.\d+|\d+)" + _FINE_PAROLA)
_RX_PDF_PAROLA = re.compile(rb"(true|false|null)" + _FINE_PAROLA)
_RX_PDF_OBJ = re.compile(rb"(\d{1,10})" + _S + rb"+(\d{1,5})" + _S + rb"+obj" + _FINE_PAROLA)
_RX_PDF_SOTTOSEZIONE = re.compile(rb"(\d{1,10}) +(\d{1,10})[ \r\n]+")
_RX_PDF_VOCE = re.compile(rb"(\d{10}) (\d{5}) ([nf])[ \r\n]{0,2}")
_RX_PDF_STARTXREF = re.compile(rb"startxref" + _S + rb"+(\d{1,12})" + _S + rb"+%%EOF")
_RX_PDF_FINE_REVISIONE = re.compile(rb"startxref" + _S + rb"+(\d{1,12})" + _S + rb"+%%EOF" + _S + rb"*\Z")
_RX_PDF_CANCELLETTO_ROTTO = re.compile(rb"#(?![0-9A-Fa-f]{2})")
_PDF_MAX_FLUSSO = 256 * 1024 * 1024                                     # tetto ai flussi decompressi (bombe zlib)
_PDF_MAX_ANNIDAMENTO = 40
# Chiavi ammesse negli oggetti di una revisione "solo DSS": una chiave in più = aggiunta non riconosciuta
_CHIAVI_TRAILER = {"Size", "Root", "Prev", "Info", "ID"}
_CHIAVI_XREF = _CHIAVI_TRAILER | {"Type", "W", "Index", "Length", "Filter", "DecodeParms"}
_CHIAVI_OBJSTM = {"Type", "N", "First", "Length", "Filter"}
_CHIAVI_FLUSSO_DSS = {"Length", "Filter", "DL"}
_CHIAVI_DSS = {"Type", "VRI", "Certs", "OCSPs", "CRLs"}
_CHIAVI_VRI = {"Type", "Cert", "CRL", "OCSP", "TU", "TS"}
_CATALOGO_LIBERE = ("DSS", "Extensions", "Version")                     # le sole voci del catalogo che possono cambiare


def _e_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _e_rif(v) -> bool:
    return isinstance(v, tuple) and len(v) == 3 and v[0] == "R"


def _ha_riferimenti(v) -> bool:
    """Vero se dentro il valore c'è un riferimento a un altro oggetto ("12 0 R")."""
    if _e_rif(v):
        return True
    if isinstance(v, dict):
        return any(_ha_riferimenti(x) for x in v.values())
    return isinstance(v, list) and any(_ha_riferimenti(x) for x in v)


def _pdf_salta(d: bytes, i: int, commenti: bool) -> int:
    """Salta spazi e, se ammessi, commenti (% fino a fine riga). Nella coda da giudicare i commenti non sono
    ammessi: è lì che si nascondeva la scritta "/DSS"."""
    n = len(d)
    while i < n:
        c = d[i]
        if c in _PDF_SPAZI:
            i += 1
        elif c == 0x25 and commenti:
            while i < n and d[i] not in b"\r\n":
                i += 1
        else:
            break
    return i


def _pdf_nome(d: bytes, i: int) -> tuple[str, int]:
    """Un nome PDF (/Pages) come str senza la barra; "#41" vale "A", così /P#61ges e /Pages sono la stessa chiave."""
    j, n = i + 1, len(d)
    while j < n and d[j] not in _PDF_SPAZI and d[j] not in _PDF_DELIMITATORI:
        j += 1
    grezzo = d[i + 1:j]
    if b"#" in grezzo:
        if _RX_PDF_CANCELLETTO_ROTTO.search(grezzo):
            raise _PdfNonChiaro("nome con # non valido")
        grezzo = re.sub(rb"#([0-9A-Fa-f]{2})", lambda m: bytes([int(m.group(1), 16)]), grezzo)
    return grezzo.decode("latin-1"), j


def _pdf_stringa(d: bytes, i: int) -> tuple[tuple, int]:
    """Una stringa fra parentesi, con le sequenze \\n, \\ddd e le parentesi annidate: ("s", byte)."""
    out, livello, j, n = bytearray(), 1, i + 1, len(d)
    while j < n:
        c = d[j]
        if c == 0x5C:                                                   # barra rovesciata
            j += 1
            if j >= n:
                break
            e = d[j]
            if e in b"nrtbf":
                out.append({0x6E: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12}[e])
                j += 1
            elif 0x30 <= e <= 0x37:                                     # fino a tre cifre ottali
                k = j
                while k < n and k < j + 3 and 0x30 <= d[k] <= 0x37:
                    k += 1
                out.append(int(d[j:k], 8) & 0xFF)
                j = k
            elif e == 13:                                               # barra a fine riga: la riga continua
                j += 2 if d[j + 1:j + 2] == b"\n" else 1
            elif e == 10:
                j += 1
            else:
                out.append(e)
                j += 1
        elif c == 0x28:
            livello += 1
            out.append(c)
            j += 1
        elif c == 0x29:
            livello -= 1
            if livello == 0:
                return ("s", bytes(out)), j + 1
            out.append(c)
            j += 1
        else:
            out.append(c)
            j += 1
    raise _PdfNonChiaro("stringa non chiusa")


def _pdf_valore(d: bytes, i: int, commenti: bool = False, livello: int = 0):
    """Legge un valore PDF da `i`: (valore, posizione dopo). Dizionario -> dict con chiavi str; lista -> list;
    nome -> str; stringa -> ("s", byte); riferimento "12 0 R" -> ("R", 12, 0); numeri, True/False, None.
    Una chiave ripetuta nello stesso dizionario è un errore: i lettori non sono d'accordo su quale valga."""
    if livello > _PDF_MAX_ANNIDAMENTO:
        raise _PdfNonChiaro("valori troppo annidati")
    i = _pdf_salta(d, i, commenti)
    if d.startswith(b"<<", i):
        i += 2
        diz = {}
        while True:
            i = _pdf_salta(d, i, commenti)
            if d.startswith(b">>", i):
                return diz, i + 2
            if d[i:i + 1] != b"/":
                raise _PdfNonChiaro("dizionario non chiuso")
            chiave, i = _pdf_nome(d, i)
            if chiave in diz:
                raise _PdfNonChiaro("chiave ripetuta")
            diz[chiave], i = _pdf_valore(d, i, commenti, livello + 1)
    c = d[i:i + 1]
    if c == b"[":
        i += 1
        lista = []
        while True:
            i = _pdf_salta(d, i, commenti)
            if d[i:i + 1] == b"]":
                return lista, i + 1
            v, i = _pdf_valore(d, i, commenti, livello + 1)
            lista.append(v)
    if c == b"/":
        return _pdf_nome(d, i)
    if c == b"(":
        return _pdf_stringa(d, i)
    if c == b"<":
        fine = d.find(b">", i)
        if fine < 0:
            raise _PdfNonChiaro("stringa esadecimale non chiusa")
        cifre = bytes(x for x in d[i + 1:fine] if x not in _PDF_SPAZI)
        return ("s", bytes.fromhex((cifre + b"0" * (len(cifre) % 2)).decode("ascii"))), fine + 1
    if m := _RX_PDF_RIF.match(d, i):
        return ("R", int(m.group(1)), int(m.group(2))), m.end()
    if m := _RX_PDF_NUMERO.match(d, i):
        testo = m.group(0)
        return (float(testo) if b"." in testo else int(testo)), m.end()
    if m := _RX_PDF_PAROLA.match(d, i):
        return {b"true": True, b"false": False, b"null": None}[m.group(1)], m.end()
    raise _PdfNonChiaro("valore non riconosciuto")


def _pdf_oggetto(d: bytes, i: int, stretto: bool):
    """Un oggetto "N G obj … endobj" che inizia a `i`: (numero, generazione, valore, byte del flusso o None, fine).
    stretto=True (coda da giudicare): niente commenti, /Length scritto come numero e giusto. stretto=False
    (revisione firmata, scritta da chi ha firmato): se /Length è un riferimento si cerca "endstream"."""
    m = _RX_PDF_OBJ.match(d, i)
    if not m:
        raise _PdfNonChiaro("oggetto atteso")
    v, j = _pdf_valore(d, m.end(), not stretto)
    j = _pdf_salta(d, j, not stretto)
    flusso = None
    if d.startswith(b"stream", j):
        if not isinstance(v, dict):
            raise _PdfNonChiaro("flusso senza dizionario")
        j += 6
        if d.startswith(b"\r\n", j):
            j += 2
        elif d.startswith(b"\n", j):
            j += 1
        else:
            raise _PdfNonChiaro("flusso senza a capo")
        lunghezza, fine, k = v.get("Length"), None, None
        if _e_int(lunghezza) and 0 <= lunghezza <= len(d) - j:
            fine = j + lunghezza
            k = _pdf_salta(d, fine, False)
            if not d.startswith(b"endstream", k):
                k = None
        if k is None:
            if stretto:
                raise _PdfNonChiaro("lunghezza del flusso non chiara")
            k = d.find(b"endstream", j)
            if k < 0:
                raise _PdfNonChiaro("flusso non chiuso")
            fine = k - 2 if d[k - 2:k] == b"\r\n" else k - 1 if d[k - 1:k] in (b"\n", b"\r") else k
        flusso = d[j:fine]
        j = _pdf_salta(d, k + 9, not stretto)
    if not d.startswith(b"endobj", j):
        raise _PdfNonChiaro("oggetto non chiuso")
    return int(m.group(1)), int(m.group(2)), v, flusso, j + 6


def _pdf_dati_flusso(diz: dict, grezzo: bytes) -> bytes:
    """I byte veri di un flusso: così com'è, oppure decompresso (/FlateDecode, con il predittore PNG che usano
    le tabelle xref a flusso). Altri filtri non servono qui: non riconosciuti."""
    filtro, parametri = diz.get("Filter"), diz.get("DecodeParms")
    if isinstance(filtro, list) and len(filtro) == 1:
        filtro = filtro[0]
    if isinstance(parametri, list) and len(parametri) == 1:
        parametri = parametri[0]
    if filtro is None:
        if parametri is not None:
            raise _PdfNonChiaro("parametri senza filtro")
        return grezzo
    if filtro != "FlateDecode":
        raise _PdfNonChiaro("filtro non gestito")
    z = zlib.decompressobj()
    dati = z.decompress(grezzo, _PDF_MAX_FLUSSO)
    if z.unconsumed_tail or not z.eof:
        raise _PdfNonChiaro("flusso compresso troppo grande o troncato")
    if parametri is None:
        return dati
    if not isinstance(parametri, dict):
        raise _PdfNonChiaro("parametri del filtro non validi")
    predittore = parametri.get("Predictor", 1)
    if predittore == 1:
        return dati
    colonne = parametri.get("Columns", 1)
    if (not _e_int(predittore) or predittore < 10 or not _e_int(colonne) or colonne < 1
            or parametri.get("Colors", 1) != 1 or parametri.get("BitsPerComponent", 8) != 8
            or len(dati) % (colonne + 1)):
        raise _PdfNonChiaro("predittore non gestito")
    # Predittore PNG, un byte per colonna: ogni riga inizia con il tipo di filtro (0 nessuno, 1 sinistra, 2 sopra,
    # 3 media, 4 Paeth) e si ricostruisce dalla riga precedente
    prima, out = bytearray(colonne), bytearray()
    for r in range(0, len(dati), colonne + 1):
        tipo, riga = dati[r], bytearray(dati[r + 1:r + 1 + colonne])
        if tipo == 1:
            for x in range(1, colonne):
                riga[x] = (riga[x] + riga[x - 1]) & 0xFF
        elif tipo == 2:
            for x in range(colonne):
                riga[x] = (riga[x] + prima[x]) & 0xFF
        elif tipo == 3:
            for x in range(colonne):
                riga[x] = (riga[x] + (((riga[x - 1] if x else 0) + prima[x]) >> 1)) & 0xFF
        elif tipo == 4:
            for x in range(colonne):
                a, b, c = (riga[x - 1] if x else 0), prima[x], (prima[x - 1] if x else 0)
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                riga[x] = (riga[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 0xFF
        elif tipo != 0:
            raise _PdfNonChiaro("riga del predittore non valida")
        out += riga
        prima = riga
    return bytes(out)


def _pdf_voci_flusso(tr: dict, flusso: bytes) -> dict:
    """Le voci di una tabella xref a flusso (PDF 1.5+): numero -> ("f",) libero, ("n", posizione, generazione)
    oggetto nel file, ("c", numero del contenitore, indice) oggetto dentro un flusso di oggetti compressi."""
    dati = _pdf_dati_flusso(tr, flusso)
    w, misura = tr.get("W"), tr.get("Size")
    indice = tr.get("Index", [0, misura])
    if (not isinstance(w, list) or len(w) != 3 or not all(_e_int(x) and 0 <= x <= 8 for x in w) or not sum(w)
            or not isinstance(indice, list) or len(indice) % 2 or not all(_e_int(x) and x >= 0 for x in indice)):
        raise _PdfNonChiaro("tabella xref a flusso non valida")
    riga = sum(w)
    if len(dati) != riga * sum(indice[1::2]):
        raise _PdfNonChiaro("tabella xref a flusso di lunghezza sbagliata")
    voci, p = {}, 0
    for primo, quanti in zip(indice[0::2], indice[1::2]):
        for k in range(quanti):
            tipo = int.from_bytes(dati[p:p + w[0]], "big") if w[0] else 1
            c1 = int.from_bytes(dati[p + w[0]:p + w[0] + w[1]], "big")
            c2 = int.from_bytes(dati[p + w[0] + w[1]:p + riga], "big")
            p += riga
            if primo + k in voci or tipo > 2:
                raise _PdfNonChiaro("voce xref non valida")
            voci[primo + k] = ("f",) if tipo == 0 else ("n", c1, c2) if tipo == 1 else ("c", c1, c2)
    return voci


def _pdf_sezione(d: bytes, pos: int, stretto: bool):
    """La tabella xref che inizia a `pos`, classica ("xref … trailer << >>") o a flusso (oggetto /Type /XRef):
    (trailer, voci come in _pdf_voci_flusso, posizione dopo)."""
    if not d.startswith(b"xref", pos):
        _, _, tr, flusso, fine = _pdf_oggetto(d, pos, stretto)
        if flusso is None or tr.get("Type") != "XRef":
            raise _PdfNonChiaro("tabella xref attesa")
        return tr, _pdf_voci_flusso(tr, flusso), fine
    i, voci = pos + 4, {}
    while True:
        i = _pdf_salta(d, i, not stretto)
        if d.startswith(b"trailer", i):
            break
        m = _RX_PDF_SOTTOSEZIONE.match(d, i)
        if not m or int(m.group(2)) > 10_000_000:
            raise _PdfNonChiaro("tabella xref non valida")
        primo, i = int(m.group(1)), m.end()
        for k in range(int(m.group(2))):
            mv = _RX_PDF_VOCE.match(d, i)
            if not mv or primo + k in voci:
                raise _PdfNonChiaro("voce xref non valida")
            voci[primo + k] = ("n", int(mv.group(1)), int(mv.group(2))) if mv.group(3) == b"n" else ("f",)
            i = mv.end()
    tr, i = _pdf_valore(d, i + 7, not stretto)
    if not isinstance(tr, dict):
        raise _PdfNonChiaro("trailer non valido")
    return tr, voci, i


def _pdf_membri(diz: dict, flusso: bytes, stretto: bool) -> list:
    """Gli oggetti dentro un flusso di oggetti compressi (/Type /ObjStm): [(numero, valore), …] nell'ordine
    dell'intestazione, che è l'indice usato dalle voci "c" della tabella xref."""
    quanti, primo = diz.get("N"), diz.get("First")
    if diz.get("Type") != "ObjStm" or not _e_int(quanti) or not _e_int(primo) or not 0 <= quanti <= 1_000_000:
        raise _PdfNonChiaro("flusso di oggetti non valido")
    dati = _pdf_dati_flusso(diz, flusso)
    testa = dati[:primo].split()
    if len(testa) < 2 * quanti or (stretto and len(testa) != 2 * quanti):
        raise _PdfNonChiaro("intestazione del flusso di oggetti non valida")
    membri = []
    for k in range(quanti):
        v, _ = _pdf_valore(dati, primo + int(testa[2 * k + 1]), not stretto)
        membri.append((int(testa[2 * k]), v))
    return membri


class _RevisionePdf:
    """La revisione firmata di un PDF (i byte fino alla fine dell'ultima firma) letta attraverso le sue tabelle
    xref, come fa un lettore: serve a sapere com'erano il trailer, il catalogo e il vecchio /DSS prima
    dell'aggiunta. Cercare "1 0 obj" nel testo non basta: lo stesso testo può stare dentro un flusso."""

    def __init__(self, d: bytes):
        self.d = d
        m = _RX_PDF_FINE_REVISIONE.search(d, max(0, len(d) - 96))
        if not m:                                                       # la firma non arriva alla fine della sua revisione
            raise _PdfNonChiaro("la revisione firmata non finisce con startxref")
        self.inizio_xref = int(m.group(1))
        self._sezioni = {}
        self.trailer = self._sezione(self.inizio_xref)[0]

    def _sezione(self, pos):
        if pos not in self._sezioni:
            if not _e_int(pos) or not 0 <= pos < len(self.d):
                raise _PdfNonChiaro("posizione della tabella xref fuori dal file")
            tr, voci, _ = _pdf_sezione(self.d, pos, stretto=False)
            self._sezioni[pos] = (tr, voci)
        return self._sezioni[pos]

    def _voce(self, num):
        """La voce xref più recente dell'oggetto: tabella dell'ultima revisione, poi le precedenti (/Prev)."""
        pos, viste = self.inizio_xref, set()
        while pos is not None:
            if pos in viste or len(viste) > 500:
                raise _PdfNonChiaro("catena delle tabelle xref non valida")
            viste.add(pos)
            tr, voci = self._sezione(pos)
            voce = voci.get(num)
            if "XRefStm" in tr and (voce is None or voce[0] == "f"):  # file ibrido: gli oggetti compressi stanno lì
                voce = self._sezione(tr["XRefStm"])[1].get(num) or voce
            if voce is not None:
                return voce
            pos = tr.get("Prev")
        return None

    def _leggi(self, num):
        voce = self._voce(num)
        if voce is None or voce[0] == "f":
            return None, None
        if voce[0] == "n":
            n, _, v, flusso, _ = _pdf_oggetto(self.d, voce[1], stretto=False)
            if n != num:
                raise _PdfNonChiaro("la tabella xref indica un altro oggetto")
            return v, flusso
        diz, flusso = self._leggi_contenitore(voce[1])
        membri = _pdf_membri(diz, flusso, stretto=False)
        if voce[2] >= len(membri) or membri[voce[2]][0] != num:
            raise _PdfNonChiaro("oggetto compresso non trovato")
        return membri[voce[2]][1], None

    def _leggi_contenitore(self, num):
        voce = self._voce(num)
        if voce is None or voce[0] != "n":                             # un contenitore non sta dentro un contenitore
            raise _PdfNonChiaro("flusso di oggetti non trovato")
        n, _, diz, flusso, _ = _pdf_oggetto(self.d, voce[1], stretto=False)
        if n != num or flusso is None:
            raise _PdfNonChiaro("flusso di oggetti non valido")
        return diz, flusso

    def oggetto(self, num):
        """Il valore dell'oggetto `num` (non un flusso) com'era nella revisione firmata; None se non c'era."""
        v, flusso = self._leggi(num)
        if flusso is not None:
            raise _PdfNonChiaro("atteso un oggetto senza flusso")
        return v


def _dss_gia_firmato(vecchia: _RevisionePdf, catalogo: dict) -> set:
    """I numeri degli oggetti che formavano il /DSS già presente nella revisione firmata (dizionario, liste,
    voci VRI): un secondo giro di informazioni di verifica può riscriverli, tutti gli altri oggetti firmati no."""
    numeri = set()

    def apri(v):
        if not _e_rif(v):
            return v
        numeri.add(v[1])
        return vecchia.oggetto(v[1])

    dss = apri(catalogo.get("DSS"))
    if isinstance(dss, dict):
        for chiave in ("Certs", "OCSPs", "CRLs"):
            apri(dss.get(chiave))
        vri = apri(dss.get("VRI"))
        if isinstance(vri, dict):
            for voce in vri.values():
                voce = apri(voce)
                if isinstance(voce, dict):
                    for chiave in ("Cert", "CRL", "OCSP"):
                        apri(voce.get(chiave))
    return numeri


def _controlla_der(tipo: str, dati: bytes) -> None:
    """Un flusso elencato nel /DSS deve essere davvero un certificato, una CRL, una risposta OCSP o una marca in
    DER, senza byte in più: non un flusso qualunque (per esempio il contenuto di una pagina) messo in lista."""
    if tipo == "cert":
        c = x509.Certificate.load(dati, strict=True)
        _ = c["tbs_certificate"]["subject"], c["signature_value"]
    elif tipo == "crl":
        c = crl.CertificateList.load(dati, strict=True)
        _ = c["tbs_cert_list"]["issuer"], c["signature"]
    elif tipo == "ocsp":
        _ = ocsp.OCSPResponse.load(dati, strict=True)["response_status"].native
    else:
        _ = cms.ContentInfo.load(dati, strict=True)["content_type"].native


def _controlla_coda_dss(dati: bytes, ultima: int) -> None:
    """Solleva un'eccezione se i byte dopo `ultima` (fine dell'ultima firma) non sono, per intero, una o più
    revisioni che aggiungono soltanto il /DSS. Le regole, tutte necessarie:
      1. la coda è fatta solo di oggetti, tabelle xref, trailer, startxref e %%EOF (niente commenti né altro);
      2. ogni tabella prosegue la precedente (/Prev), tiene lo stesso catalogo (/Root), non libera oggetti e ogni
         sua voce porta a un oggetto letto nella coda, a quella posizione e con quel numero (una voce non può
         "spostare" un oggetto firmato né puntare dentro un flusso);
      3. gli oggetti della coda hanno numeri nuovi, tranne il catalogo, le informazioni del documento (/Info) e
         i pezzi del /DSS che c'era già;
      4. il catalogo riscritto è uguale a quello firmato salvo /DSS (e /Extensions, /Version senza riferimenti);
      5. tutti gli oggetti nuovi sono raggiunti dal /DSS e hanno la sua forma: dizionari con le sole chiavi
         previste, liste di riferimenti, flussi che sono davvero DER di certificati, CRL, OCSP, marche;
      6. in più è ammesso solo il dizionario /Info riscritto (data di modifica, programma: lo fa pyHanko, visto
         sui file veri del 30/12/2026), purché senza riferimenti: sono proprietà del file, non ciò che si legge."""
    vecchia = _RevisionePdf(dati[:ultima])
    trailer0 = vecchia.trailer
    radice, misura0 = trailer0.get("Root"), trailer0.get("Size")
    if "Encrypt" in trailer0 or not _e_rif(radice) or not _e_int(misura0):
        raise _PdfNonChiaro("trailer della revisione firmata non gestito")   # PDF cifrato: flussi non leggibili
    catalogo0 = vecchia.oggetto(radice[1])
    if not isinstance(catalogo0, dict) or catalogo0.get("Type") != "Catalog":
        raise _PdfNonChiaro("catalogo della revisione firmata non trovato")
    ridefinibili = _dss_gia_firmato(vecchia, catalogo0)

    # 1. leggere la coda, un pezzo dopo l'altro
    definiti, membri_di, sezioni = {}, {}, []      # posizione -> oggetto; posizione del contenitore -> membri; tabelle
    i, n, in_sospeso = ultima, len(dati), 0        # in_sospeso: tabelle lette e non ancora chiuse da startxref
    while True:
        i = _pdf_salta(dati, i, False)
        if i >= n:
            break
        if dati.startswith(b"xref", i):
            tr, voci, fine = _pdf_sezione(dati, i, stretto=True)
            if set(tr) - _CHIAVI_TRAILER:
                raise _PdfNonChiaro("trailer con voci non previste")
            sezioni.append((i, tr, voci))
            in_sospeso += 1
            i = fine
        elif dati.startswith(b"startxref", i):
            m = _RX_PDF_STARTXREF.match(dati, i)
            if not m or in_sospeso != 1 or int(m.group(1)) != sezioni[-1][0]:
                raise _PdfNonChiaro("startxref non coerente")
            in_sospeso, i = 0, m.end()
        else:
            num, gen, v, flusso, fine = _pdf_oggetto(dati, i, stretto=True)
            if in_sospeso:
                raise _PdfNonChiaro("oggetto dopo la tabella xref")
            definiti[i] = (num, gen, v, flusso)
            if flusso is not None and v.get("Type") == "XRef":
                if set(v) - _CHIAVI_XREF:
                    raise _PdfNonChiaro("tabella xref con voci non previste")
                sezioni.append((i, v, _pdf_voci_flusso(v, flusso)))
                in_sospeso += 1
            elif flusso is not None and v.get("Type") == "ObjStm":
                if set(v) - _CHIAVI_OBJSTM:
                    raise _PdfNonChiaro("flusso di oggetti con voci non previste")
                membri_di[i] = _pdf_membri(v, flusso, stretto=True)
            i = fine
    if in_sospeso or not sezioni:
        raise _PdfNonChiaro("revisione non chiusa")

    # 2. le tabelle: cosa vede alla fine un lettore, e nient'altro in giro
    finali, posizione = {}, {}                     # numero -> (valore, flusso, generazione); numero -> posizione
    usati = {pos for pos, _, _ in sezioni}         # le tabelle a flusso si trovano da startxref
    precedente, misura = vecchia.inizio_xref, misura0
    for pos, tr, voci in sezioni:
        info = tr.get("Info")                                          # le stesse di prima, o un oggetto nuovo
        if (tr.get("Prev") != precedente or tr.get("Root") != radice or not _e_int(tr.get("Size")) or tr["Size"] < misura
                or not (info == trailer0.get("Info") or (_e_rif(info) and info[1] >= misura0))):
            raise _PdfNonChiaro("trailer che non prosegue la revisione firmata")
        precedente, misura = pos, tr["Size"]
        for num, voce in voci.items():
            if voce[0] == "f":
                if num != 0:                                           # liberare un oggetto = cancellarlo
                    raise _PdfNonChiaro("la revisione cancella un oggetto")
            elif num == 0 or num >= misura:
                raise _PdfNonChiaro("numero di oggetto fuori misura")
            elif voce[0] == "n":
                ogg = definiti.get(voce[1])
                if ogg is None or ogg[0] != num or ogg[1] != voce[2]:
                    raise _PdfNonChiaro("voce xref che non porta a un oggetto della revisione")
                finali[num], posizione[num] = (ogg[2], ogg[3], ogg[1]), voce[1]
                usati.add(voce[1])
        for num, voce in voci.items():                                 # dopo: i contenitori sono già in `posizione`
            if voce[0] == "c":
                membri = membri_di.get(posizione.get(voce[1]))
                if membri is None or voce[2] >= len(membri) or membri[voce[2]][0] != num:
                    raise _PdfNonChiaro("voce xref che non porta a un oggetto compresso della revisione")
                finali[num] = (membri[voce[2]][1], None, 0)
                usati.add((posizione[voce[1]], voce[2]))
    if (any(pos not in usati for pos in definiti)
            or any((pos, k) not in usati for pos, membri in membri_di.items() for k in range(len(membri)))):
        raise _PdfNonChiaro("oggetto fuori dalle tabelle xref")

    # 3. il catalogo: lo stesso di prima, a parte il /DSS
    catalogo = catalogo0
    if radice[1] in finali:
        catalogo, flusso, gen = finali[radice[1]]
        senza = lambda c: {k: v for k, v in c.items() if k not in _CATALOGO_LIBERE}   # noqa: E731
        if flusso is not None or gen != radice[2] or not isinstance(catalogo, dict) or senza(catalogo) != senza(catalogo0):
            raise _PdfNonChiaro("catalogo cambiato")
        estensioni, versione = catalogo.get("Extensions"), catalogo.get("Version")
        if estensioni != catalogo0.get("Extensions") and (not isinstance(estensioni, dict) or _ha_riferimenti(estensioni)):
            raise _PdfNonChiaro("estensioni del catalogo non previste")
        if versione != catalogo0.get("Version") and not isinstance(versione, str):
            raise _PdfNonChiaro("versione del catalogo non prevista")

    # 4. dal /DSS in giù: forma degli oggetti e contenuto dei flussi
    visti = set()

    def apri(v):
        """Segue un riferimento dentro il /DSS: (valore, flusso, da_controllare). Un oggetto della revisione
        firmata rimasto com'è non si controlla (lo copre la firma); uno della coda deve avere un numero nuovo
        oppure essere un pezzo del /DSS che c'era già."""
        if not _e_rif(v):
            return v, None, True
        num = v[1]
        if num not in finali:
            return None, None, False
        valore, flusso, gen = finali[num]
        if num == radice[1] or gen != v[2] or (num < misura0 and num not in ridefinibili):
            raise _PdfNonChiaro("il DSS riscrive un oggetto firmato")
        visti.add(num)
        return valore, flusso, True

    def un_flusso(rif, tipo):
        if not _e_rif(rif):
            raise _PdfNonChiaro("atteso un riferimento a un flusso")
        valore, flusso, nuovo = apri(rif)
        if nuovo:
            if flusso is None or set(valore) - _CHIAVI_FLUSSO_DSS:
                raise _PdfNonChiaro("flusso del DSS non previsto")
            _controlla_der(tipo, _pdf_dati_flusso(valore, flusso))

    def lista_di_flussi(v, tipo):
        if v is None:
            return
        valore, flusso, nuovo = apri(v)
        if nuovo:
            if flusso is not None or not isinstance(valore, list):
                raise _PdfNonChiaro("lista del DSS non valida")
            for elemento in valore:
                un_flusso(elemento, tipo)

    dss, flusso, nuovo = apri(catalogo.get("DSS"))
    if dss is None and nuovo:
        raise _PdfNonChiaro("nessun DSS")
    if nuovo:
        if flusso is not None or not isinstance(dss, dict) or set(dss) - _CHIAVI_DSS or dss.get("Type", "DSS") != "DSS":
            raise _PdfNonChiaro("dizionario DSS non valido")
        for chiave, tipo in (("Certs", "cert"), ("CRLs", "crl"), ("OCSPs", "ocsp")):
            lista_di_flussi(dss.get(chiave), tipo)
        vri, flusso, nuovo = apri(dss.get("VRI"))
        if nuovo and vri is not None:
            if flusso is not None or not isinstance(vri, dict):
                raise _PdfNonChiaro("VRI non valido")
            for chiave, voce in vri.items():                           # una voce per firma (impronta della firma)
                if chiave == "Type" and voce == "VRI":
                    continue
                voce, flusso, nuovo = apri(voce)
                if not nuovo:
                    continue
                if (flusso is not None or not isinstance(voce, dict) or set(voce) - _CHIAVI_VRI
                        or voce.get("Type", "VRI") != "VRI" or _ha_riferimenti(voce.get("TU"))):
                    raise _PdfNonChiaro("voce VRI non valida")
                for nome, tipo in (("Cert", "cert"), ("CRL", "crl"), ("OCSP", "ocsp")):
                    lista_di_flussi(voce.get(nome), tipo)
                if "TS" in voce:
                    un_flusso(voce["TS"], "marca")

    # 5. le informazioni del documento (quelle indicate dall'ultimo trailer), se riscritte: un dizionario semplice
    info = sezioni[-1][1].get("Info")
    if _e_rif(info) and info[1] in finali and info[1] != radice[1] and info[1] not in visti:
        valore, flusso, gen = finali[info[1]]
        if flusso is not None or gen != info[2] or not isinstance(valore, dict) or _ha_riferimenti(valore):
            raise _PdfNonChiaro("informazioni del documento non previste")
        visti.add(info[1])

    # 6. niente oggetti in più: catalogo, pezzi del DSS, informazioni, e i contenitori della revisione stessa
    for num, (valore, flusso, _) in finali.items():
        if num == radice[1] or num in visti:
            continue
        if not (num >= misura0 and flusso is not None and valore.get("Type") in ("XRef", "ObjStm")):
            raise _PdfNonChiaro("oggetto che non fa parte del DSS")


def _coda_solo_dss(dati: bytes, ultima: int) -> bool:
    """Vero se dopo l'ultima firma il PDF contiene soltanto le informazioni di verifica nel tempo (PAdES-LT).
    Qualunque errore di lettura vale "no": nel dubbio l'aggiunta è una modifica e l'esito non resta "valida"."""
    try:
        _controlla_coda_dss(dati, ultima)
        return True
    except Exception:                                                   # noqa: BLE001 - sintassi non prevista, DER rotto, zlib…
        return False


def _firme_pdf(dati: bytes) -> list[dict]:
    """I dizionari di firma di un PDF, in ordine di revisione: per ognuno i byte firmati e la busta CMS staccata
    scritta in /Contents. /ByteRange [0 b c d] copre tutto il file della sua revisione tranne la stringa
    esadecimale <…> di /Contents, che sta fra b e c: per questo il dizionario di firma non può stare in uno stream
    compresso e si trova cercando nel file così com'è. Le corrispondenze che non hanno questa forma (testo
    "/ByteRange" dentro un contenuto) si scartano."""
    viste, firme = set(), []
    for m in RX_BYTERANGE.finditer(dati):
        a, b, c, d = map(int, m.groups())
        if (a, b, c, d) in viste or a != 0 or not 0 < b < c or c + d > len(dati):
            continue
        viste.add((a, b, c, d))
        buco = dati[b:c].strip()
        if buco[:1] != b"<" or buco[-1:] != b">":
            continue
        try:
            der = bytes.fromhex(buco[1:-1].decode("ascii"))
        except ValueError:
            continue
        firme.append({"firmati": dati[:b] + dati[c:c + d], "der": der, "fine": c + d})
    return sorted(firme, key=lambda f: f["fine"])


def _apri_pdf(dati: bytes, nome, *, verifica, rete, crls, elenchi, adesso) -> dict | None:
    """PDF con firme dentro (PAdES / PDF firmato con firma CAdES staccata in /Contents). None se nessun dizionario
    di firma è leggibile (allora è un PDF qualunque).

    Ogni firma copre la revisione del file fino alla sua fine; le aggiunte successive (altre firme, campi
    compilati) sono revisioni nuove. Le marche del documento (TSTInfo in /Contents) valgono come data certa per
    le firme delle revisioni precedenti. Se dopo l'ultima firma il file ha aggiunte non firmate: quando sono
    soltanto il /DSS (informazioni di verifica nel tempo, PAdES-LT: lo stabilisce _coda_solo_dss leggendo la
    struttura dell'aggiunta) sono normali, altrimenti il PDF è stato modificato dopo la firma e l'esito non può
    essere "valida" (vale la versione firmata)."""
    firme_pdf = _firme_pdf(dati)
    if not firme_pdf:
        return None
    ultima = max(fp["fine"] for fp in firme_pdf)
    coda = dati[ultima:]
    # Solo DSS = aggiunta innocua. Si controlla la struttura della coda, non la presenza della scritta "/DSS"
    # (che chiunque può aggiungere in un commento): vedi _controlla_coda_dss
    coda_con_dss = bool(coda.strip()) and _coda_solo_dss(dati, ultima)
    coda_modificata = bool(coda.strip()) and not coda_con_dss
    marche, firme = [], []
    for fp in firme_pdf:
        try:
            ci = cms.ContentInfo.load(fp["der"])                      # strict=False: gli zeri di riempimento restano fuori
            fp["signed"] = ci["content"]
            fp["tipo"] = fp["signed"]["encap_content_info"]["content_type"].native
        except Exception as e:                                         # noqa: BLE001
            # /Contents che non è un CMS: vecchio adbe.x509.rsa_sha1 (firma PKCS#1 nuda) o valore rovinato. Il PDF
            # resta leggibile: quella firma risulta "da verificare" invece di rendere illeggibile tutto il file
            fp["errore"] = f"Firma del PDF in un formato non gestito o illeggibile ({e.__class__.__name__})"
            continue
        if fp["tipo"] == "tst_info":                                   # marca del documento (ETSI.RFC3161)
            fp["marca"] = {**_verifica_marca(ci, [fp["firmati"]], rete, crls, elenchi,
                                             "La marca temporale non si riferisce a questo PDF"), "formato": "pades"}
            marche.append(fp["marca"])
    for ordine, fp in enumerate(firme_pdf, start=1):
        if "marca" in fp:
            continue
        if "errore" in fp:
            firme.append({"firmatario": "?", "esito": "da verificare" if verifica else None, "motivi": [fp["errore"]],
                          "note": [], "livello": 1, "ordine": ordine, "copre_tutto": fp["fine"] == ultima})
            continue
        signed = fp["signed"]
        esterna = next((x["marca"] for x in firme_pdf if "marca" in x and x["fine"] > fp["fine"] and x["marca"]["valida"]), None)
        contenuto = fp["firmati"]
        interno = signed["encap_content_info"]["content"].native
        alterato = False
        if interno is not None:
            # adbe.pkcs7.sha1 (vecchio Acrobat): dentro la busta c'è l'impronta SHA-1 dei byte firmati, ed è lei a
            # essere firmata
            alterato = interno != hashlib.sha1(fp["firmati"]).digest()
            contenuto = interno
        for si in signed["signer_infos"]:
            if not verifica:
                f = _descrivi_senza_verifica(signed, si)
            elif alterato:
                cert = _certificato_firmatario(signed, si)
                f = _descrivi_certificato(cert) if cert else {"firmatario": "?"}
                f.update(integra=False, esito="non valida", marca_temporale=None, catena=None, data_riferimento=None,
                         motivi=["Il documento è stato modificato dopo la firma (impronta diversa)"])
            else:
                f = _verifica_firma(signed, si, contenuto, rete=rete, crls=crls, elenchi=elenchi, adesso=adesso,
                                    marca_esterna=esterna)
            f["livello"] = 1
            f["ordine"] = ordine
            f["copre_tutto"] = fp["fine"] == ultima and not coda_modificata
            # "note" = informazioni che non cambiano l'esito; "motivi" = perché l'esito non è "valida"
            note = f.setdefault("note", [])
            if fp["fine"] < ultima:
                note.append("Dopo questa firma il PDF è stato aggiornato e firmato di nuovo (revisione successiva)")
            if coda_modificata and verifica:
                f.setdefault("motivi", []).insert(
                    0, "Il PDF è stato modificato dopo l'ultima firma (aggiunte non firmate): vale la versione firmata")
                if f.get("esito") == "valida":
                    f["esito"] = "da verificare"
            elif coda_con_dss and fp["fine"] == ultima:
                note.append("Dopo la firma sono state aggiunte le informazioni per la verifica nel tempo (PAdES-LT)")
            firme.append(f)
    esito = _esito_peggiore(firme, marche)
    return {"firmato": True, "formato": "pades", "contenuto": dati, "nome_contenuto": PurePath(nome or "documento.pdf").name,
            "livelli": 1, "firme": firme, "marche": marche, "esito": esito, "riepilogo": riepilogo(firme, esito, marche),
            "elenchi": elenchi.descrizione() if elenchi is not None else None}


def apri(dati: bytes, nome: str | None = None, *, documento: bytes | None = None, verifica: bool = True,
         rete: bool = True, adesso: datetime | None = None, ancore_extra=(), crls=(), elenchi=None) -> dict:
    """Apre un file firmato: {"firmato", "formato" ("p7m" | "p7s" | "tsd" | "m7m" | "pades"), "contenuto" (bytes),
    "nome_contenuto", "livelli", "firme", "marche" (marche esterne: .tsd, .m7m, marche del documento PDF), "esito",
    "riepilogo", "elenchi"}. Un file non firmato torna com'è con firmato=False.

    - documento: il file firmato, per una firma staccata .p7s (dati = il .p7s);
    - verifica=False: estrae e descrive i firmatari senza controllare catena e revoca (più veloce, senza rete);
    - rete=False: niente download (elenchi dalla cache, revoca non controllabile → "da verificare");
    - ancore_extra / crls: certificati di fiducia ed elenchi di revoca aggiuntivi (test, enti privati);
    - elenchi: oggetto `elenchi_fiduciari.Elenchi` già caricato (riuso fra chiamate)."""
    adesso = adesso or datetime.now(UTC)
    _memo_catena.clear()                                               # crls e ancore possono cambiare fra aperture
    tipo = _tipo_busta(dati) if documento is None else "p7s"
    pdf = tipo is None and e_pdf_firmato(dati)
    if tipo is None and not pdf:
        nome_l = (nome or "").lower().rstrip()
        if nome_l.endswith(ESTENSIONE_STACCATA):
            raise FirmaErrore("Firma staccata (.p7s): per verificarla serve anche il documento firmato")
        if nome_l.endswith(ESTENSIONI_BUSTA):
            raise FirmaErrore(f"Il file {nome_l[-4:]} non contiene una busta firmata leggibile")
        return {"firmato": False, "formato": None, "contenuto": dati, "nome_contenuto": PurePath(nome or "documento").name,
                "livelli": 0, "firme": [], "marche": [], "esito": None, "riepilogo": "Documento senza firma digitale"}
    if verifica and elenchi is None:
        elenchi = elenchi_fiduciari.carica(rete=rete, extra=ancore_extra)
    elif elenchi is not None and ancore_extra:
        elenchi.aggiungi(ancore_extra)
    if not verifica:
        elenchi = None
    if tipo == "p7s":
        return _apri_staccata(dati, documento, nome, verifica=verifica, rete=rete, crls=crls, elenchi=elenchi, adesso=adesso)
    if pdf:
        esito_pdf = _apri_pdf(dati, nome, verifica=verifica, rete=rete, crls=crls, elenchi=elenchi, adesso=adesso)
        if esito_pdf is not None:
            return esito_pdf
        return {"firmato": False, "formato": None, "contenuto": dati, "nome_contenuto": PurePath(nome or "documento").name,
                "livelli": 0, "firme": [], "marche": [], "esito": None, "riepilogo": "Documento senza firma digitale"}
    marche = []
    if tipo == "tsd":
        dati, marca = _apri_tsd(dati, rete, crls, elenchi)
        marche.append(marca)
    elif tipo == "m7m":
        dati, marca = _apri_m7m(dati, rete, crls, elenchi)
        marche.append(marca)
    # la marca della busta copre tutto quello che c'è dentro, quindi anche le firme dei .p7m annidati
    esterna = next((m for m in marche if m.get("valida")), None)
    der = _der_da(dati)
    firme, contenuto, livello = [], der if der is not None else dati, 0
    while (corrente := _der_da(contenuto)) is not None:
        livello += 1
        if livello > MAX_LIVELLI:
            raise FirmaErrore(f"Più di {MAX_LIVELLI} buste annidate: file anomalo")
        try:
            ci = cms.ContentInfo.load(corrente)
            if ci["content_type"].native != "signed_data":
                raise FirmaErrore("La busta non è di tipo SignedData")
            signed = ci["content"]
            interno = _contenuto(signed)
            signer_infos = list(signed["signer_infos"])
        except FirmaErrore:
            raise
        except Exception as e:                                         # noqa: BLE001 - DER rotto, troncato
            raise FirmaErrore(f"Busta firmata illeggibile: {e}") from e
        for si in signer_infos:
            if verifica:
                f = _verifica_firma(signed, si, interno, rete=rete, crls=crls, elenchi=elenchi, adesso=adesso,
                                    marca_esterna=esterna)
            else:
                f = _descrivi_senza_verifica(signed, si)
            f["livello"] = livello
            firme.append(f)
        contenuto = interno
    esito = _esito_peggiore(firme, marche)
    testo = riepilogo(firme, esito, marche)
    if verifica and not firme and not marche:
        # Una busta SignedData senza nessun firmatario tornava "firmato" con esito None, lo stesso valore di
        # «non verificata»: un programma che guarda solo se l'esito è diverso da "non valida" la prendeva per
        # buona. Senza firme non c'è niente di valido: lo si dice (30/12/2026).
        esito, testo = "non valida", "Nessuna firma: la busta non contiene firmatari"
    return {"firmato": True, "formato": tipo, "contenuto": contenuto, "nome_contenuto": nome_contenuto(nome, contenuto),
            "livelli": livello, "firme": firme, "marche": marche, "esito": esito,
            "riepilogo": testo, "elenchi": elenchi.descrizione() if elenchi is not None else None}


def _riepilogo_marche(marche: list[dict], esito: str | None) -> str:
    """Riga per un documento solo marcato (una .tsd/.m7m senza firme, un PDF con la sola marca del documento)."""
    m = marche[0]
    quando = f" del {datetime.fromisoformat(m['data']):%d/%m/%Y}" if m.get("data") else ""
    ente = f" ({m['ente']})" if m.get("ente") else ""
    if esito is None:
        return f"Documento con marca temporale{quando}{ente} (non verificata)"
    testa = {"valida": "Marca temporale valida", "non valida": "Marca temporale NON valida",
             "da verificare": "Marca temporale da verificare"}[esito]
    motivo = f" — {m['motivo']}" if m.get("motivo") and esito != "valida" else ""
    return f"{testa}{quando}{ente}, documento senza firme{motivo}"


def riepilogo(firme: list[dict], esito: str | None, marche: list[dict] = ()) -> str:
    """Una riga in italiano per le interfacce: "Firma digitale valida: Mario Rossi (InfoCert), 12/03/2024".
    La data è quella della marca temporale (anche esterna) se valida, altrimenti quella dichiarata."""
    if not firme:
        return _riepilogo_marche(list(marche), esito) if marche else "Nessuna firma"
    marca_ko = next((m for m in marche if m.get("esito") and m["esito"] != "valida"), None)
    if marca_ko is not None and esito == marca_ko["esito"] and all(f.get("esito") != esito for f in firme):
        # le firme vanno bene, è la marca della busta a non tornare: lo si dice invece di un motivo vuoto
        return f"Marca temporale della busta {marca_ko['esito']}: {marca_ko.get('motivo') or ''}".rstrip(": ")

    def chi(f):
        data = f.get("marca_temporale", {}) or {}
        quando = (data.get("data") if data.get("valida") else None) or f.get("data_firma_dichiarata")
        q = f", {datetime.fromisoformat(quando):%d/%m/%Y}" if quando else ""
        ente = f" ({f['ente_certificatore']})" if f.get("ente_certificatore") else ""
        return f"{f.get('firmatario', '?')}{ente}{q}"
    nomi = "; ".join(dict.fromkeys(chi(f) for f in firme))           # stessa persona su più campi: una volta
    if esito is None:
        return f"Documento firmato (non verificato): {nomi}"
    plurale = len(firme) > 1
    testa = {"valida": "Firme valide" if plurale else "Firma valida",
             "non valida": "Firma NON valida" if not plurale else "Firme NON valide",
             "da verificare": "Firma da verificare" if not plurale else "Firme da verificare"}[esito]
    motivo = next((m for f in firme if f.get("esito") == esito for m in f.get("motivi", [])), None)
    return f"{testa}: {nomi}" + (f" — {motivo}" if motivo and esito != "valida" else "")
