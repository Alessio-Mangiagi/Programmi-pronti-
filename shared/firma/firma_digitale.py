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
from datetime import UTC, datetime, timedelta
from pathlib import PurePath

from asn1crypto import cms, tsp, x509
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


def nome_contenuto(nome: str | None, contenuto: bytes) -> str:
    """"contratto.pdf.p7m" → "contratto.pdf" (anche .tsd, .m7m, .p7s, una dentro l'altra); senza estensione utile
    la si deduce dal contenuto."""
    base = PurePath(nome or "documento").name
    while base.lower().endswith(ESTENSIONI_BUSTA + (ESTENSIONE_STACCATA,)):
        base = base[:-4]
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
    Con FIRMA_SOLO_INTERNET=1 (Confronto Documenti online, vedi firma.py _solo_internet) si impone requests: il
    limite agli indirizzi pubblici sta in socket.getaddrinfo, e requests ci passa per ogni collegamento, anche
    quando nel certificato c'è un indirizzo IP scritto in chiaro. aiohttp in quel caso si collega senza chiedere
    niente a getaddrinfo: con lui http://127.0.0.1/... scritto in un certificato passerebbe."""
    if os.environ.get("FIRMA_SOLO_INTERNET", "").strip().lower() not in ("1", "si", "true", "on"):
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
    le firme delle revisioni precedenti. Se dopo l'ultima firma il file ha aggiunte non firmate: con /DSS sono le
    informazioni di verifica nel tempo (PAdES-LT, normali), altrimenti il PDF è stato modificato dopo la firma e
    l'esito non può essere "valida" (vale la versione firmata)."""
    firme_pdf = _firme_pdf(dati)
    if not firme_pdf:
        return None
    ultima = max(fp["fine"] for fp in firme_pdf)
    coda = dati[ultima:]
    coda_con_dss = bool(coda.strip()) and b"/DSS" in coda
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
    return {"firmato": True, "formato": tipo, "contenuto": contenuto, "nome_contenuto": nome_contenuto(nome, contenuto),
            "livelli": livello, "firme": firme, "marche": marche, "esito": esito,
            "riepilogo": riepilogo(firme, esito, marche), "elenchi": elenchi.descrizione() if elenchi is not None else None}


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
