# "><(((º> sabusabu <º)))><"
"""Apertura dei documenti firmati digitalmente (.p7m, .tsd, .m7m) nella versione autonoma di Confronto Documenti.

La versione autonoma (autonomo.py, build-autonomo.bat) si manda a PC che non hanno né la suite né Python: il
motore comune della firma (shared/firma, con le librerie di verifica in un suo .venv) lì non può esserci. Questo
modulo ne prende il posto con la sola parte che al confronto serve davvero: TIRA FUORI il documento dalla busta e
dice chi l'ha firmato, SENZA verificare la firma (niente catena del certificato, revoca, marca temporale: scelta
del 27/11/2026, "estrazione senza verifica"). Chi vuole la verifica usa il programma dentro la suite.

Buste gestite (voce 122 del 01/12/2026, le stesse del motore):
  - .p7m (CAdES): il documento con le firme, anche annidate (.p7m.p7m), in DER, base64 o PEM;
  - .tsd (RFC 5544, TimeStampedData): il documento (di solito un .p7m, a volte il PDF solo marcato) con la marca
    temporale accanto; della marca si legge solo la data, senza verificarla;
  - .m7m (messaggio MIME di Dike/ArubaSign): il .p7m e la marca (.tsr) come allegati; si prende la parte che è
    una busta col documento.
I PDF firmati DENTRO (PAdES) qui restano PDF qualunque: `e_pdf_firmato` risponde sempre False (vedi lì perché).
Le firme staccate (.p7s) il server le rifiuta prima di arrivare qui (serve il documento a parte).

Ha la stessa interfaccia del client shared/firma/busta.py (`e_busta_firmata`, `e_pdf_firmato`, `e_firma_staccata`,
`apri`, `FirmaNonInstallata`, `BustaIllegibile`), così server.apri_busta lo usa senza sapere quale dei due ha
davanti: autonomo.py lo mette in `server.firma_busta` solo se il motore vero non c'è. L'unica libreria è asn1crypto
(Python puro, sta dentro l'exe; il MIME del .m7m lo legge il modulo email della libreria standard). La lettura
della busta ricalca shared/firma/firma_digitale.py (`_der_da`, `_sembra_m7m`, `_apri_tsd`, `_apri_m7m`,
`_token_marca`, `_descrivi_certificato`, `apri` con verifica=False): se là cambia il formato del rapporto, va
allineato qui.
"""
from __future__ import annotations

import base64
import binascii
import email
import re
from datetime import datetime
from pathlib import PurePath

# tsp serve due volte: dà TSTInfo e TimeStampResp (le marche) e, appena importato, insegna ad asn1crypto il tipo
# TimeStampedData, senza il quale ContentInfo non saprebbe leggere il contenuto di una busta .tsd
from asn1crypto import cms, tsp, x509

OID_SIGNED_DATA = b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x02"     # 1.2.840.113549.1.7.2 in DER
OID_TIMESTAMPED_DATA = b"\x06\x0b\x2a\x86\x48\x86\xf7\x0d\x01\x09\x10\x01\x1f"  # 1.2.840.113549.1.9.16.1.31 (.tsd)
OID_QC_COMPLIANCE = b"\x06\x06\x04\x00\x8e\x46\x01\x01"                # 0.4.0.1862.1.1: certificato qualificato
OID_QC_SSCD = b"\x06\x06\x04\x00\x8e\x46\x01\x04"                      # 0.4.0.1862.1.4: chiave su dispositivo sicuro
ESTENSIONI_BUSTA = (".p7m", ".tsd", ".m7m")                              # buste che contengono il documento
ESTENSIONE_STACCATA = ".p7s"                                             # solo firme: il documento è a parte
MAX_LIVELLI = 10                                                         # buste annidate: oltre è un file anomalo
NON_VERIFICATA = ("Firma non verificata: questa versione del programma apre il documento firmato ma non "
                  "controlla la validità della firma")
MARCA_NON_VERIFICATA = "Marca temporale non verificata"


class FirmaNonInstallata(RuntimeError):
    """Mai sollevata qui (non c'è niente da installare): esiste perché server.apri_busta la intercetta."""


class BustaIllegibile(ValueError):
    """Il file sembra una busta firmata ma non si legge (rotta, troncata, firma staccata)."""


def _der_da(dati: bytes, oid: bytes = OID_SIGNED_DATA) -> bytes | None:
    """I byte DER della busta (SignedData, o TimeStampedData con oid=OID_TIMESTAMPED_DATA): il file così com'è,
    oppure decodificato da base64 / PEM (molte PEC e alcuni programmi di firma salvano il .p7m in base64).
    None se non sembra una busta di quel tipo."""
    if dati[:1] == b"\x30" and oid in dati[:64]:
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
        if der[:1] == b"\x30" and oid in der[:64]:
            return der
    return None


def _der_tsd(dati: bytes) -> bytes | None:
    """I byte DER di una busta .tsd, None se non lo è. Si guarda il tipo SUBITO dopo l'intestazione esterna, non
    solo "nei primi 64 byte": in una .tsd col nome del file corto (o senza nome) nei primi 64 byte c'è anche
    l'OID SignedData del .p7m contenuto, e la si scambierebbe per un .p7m. Per questo apri() prova la .tsd PRIMA
    del .p7m."""
    der = _der_da(dati, OID_TIMESTAMPED_DATA)
    if der is None:
        return None
    # intestazione della SEQUENCE esterna: 30 + lunghezza (1 byte se < 128, altrimenti 0x8N + N byte)
    salto = 2 + (der[1] & 0x7F if der[1] & 0x80 else 0)
    return der if der[salto:salto + len(OID_TIMESTAMPED_DATA)] == OID_TIMESTAMPED_DATA else None


def _sembra_m7m(dati: bytes) -> bool:
    """Un .m7m è un messaggio MIME multipart con una parte di marca temporale. Si chiede anche la marca perché un
    .eml qualunque con un .p7m allegato non è un .m7m (lo scambieremmo per una busta marcata)."""
    testa = dati[:4096].lstrip().lower()
    return (testa.startswith((b"mime-version:", b"content-type:")) and b"multipart" in testa
            and re.search(rb"timestamp|\.tsr\b|\.tst\b", dati, re.I) is not None)


def e_busta_firmata(dati: bytes, nome: str | None = None) -> bool:
    """Vero se il file è una busta col documento dentro (.p7m, .tsd, .m7m): per nome o per contenuto (DER,
    base64, PEM, messaggio MIME con la marca).

    `dati` può essere anche solo l'inizio del file (server.apri_busta ne passa la testa): per il DER bastano i
    primi 64 byte; un base64 troncato a metà non si decodifica, ma quei file hanno l'estensione giusta."""
    if nome and str(nome).lower().rstrip().endswith(ESTENSIONI_BUSTA):
        return True
    return (_der_da(dati) is not None or _der_da(dati, OID_TIMESTAMPED_DATA) is not None
            or _sembra_m7m(dati))


def e_firma_staccata(nome: str | None) -> bool:
    """Vero per un file di sole firme (.p7s): il documento firmato è un altro file. Il server lo rifiuta prima."""
    return bool(nome) and str(nome).lower().rstrip().endswith(ESTENSIONE_STACCATA)


def e_pdf_firmato(dati: bytes) -> bool:  # noqa: ARG001 - stessa firma di busta.e_pdf_firmato
    """Sempre False: qui un PDF firmato dentro (PAdES) si confronta come un PDF qualunque.

    Perché non la regex /ByteRange di busta.py: in un PDF la firma non va "aperta" (il PDF si legge già così
    com'è) e l'unica cosa da mostrare sarebbe la verifica, che questa versione non fa; con True server.apri_busta
    rileggerebbe tutto il file e chiamerebbe apri() solo per scrivere "firma non verificata". Se un giorno si
    vorranno i firmatari dei PDF anche qui, va messa la regex e apri() deve saper leggere /Contents."""
    return False


def _nome_contenuto(nome: str | None, contenuto: bytes) -> str:
    """"contratto.pdf.p7m" → "contratto.pdf" (anche .tsd, .m7m, una dentro l'altra: "contratto.pdf.p7m.tsd");
    senza estensione utile la si deduce dal contenuto."""
    base = PurePath(nome or "documento").name
    while base.lower().endswith(ESTENSIONI_BUSTA + (ESTENSIONE_STACCATA,)):
        base = base[:-4]                                                # tutte le estensioni di busta sono di 4
    if "." not in base.strip("."):
        if contenuto[:5] == b"%PDF-":
            base += ".pdf"
        elif contenuto[:4] == b"PK\x03\x04":
            base += ".zip"
    return base or "documento.pdf"


def _contenuto(signed: cms.SignedData) -> bytes:
    econtent = signed["encap_content_info"]["content"]
    if econtent.native is None:
        raise BustaIllegibile("Firma staccata: la busta non contiene il documento (serve anche il file firmato)")
    valore = econtent.native
    return valore if isinstance(valore, bytes) else econtent.contents


def _certificato_firmatario(signed: cms.SignedData, si: cms.SignerInfo) -> x509.Certificate | None:
    """Il certificato di chi ha messo questa firma, cercato fra quelli allegati alla busta."""
    sid = si["sid"]
    for c in signed["certificates"] or []:
        if c.name != "certificate":
            continue
        cert = c.chosen
        if sid.name == "issuer_and_serial_number":
            if cert.issuer == sid.chosen["issuer"] and cert.serial_number == sid.chosen["serial_number"].native:
                return cert
        elif cert.key_identifier == sid.chosen.native:
            return cert
    return None


def _descrivi(cert: x509.Certificate) -> dict:
    """Chi è il firmatario, letto dal certificato: nome, codice fiscale, ente, tipo di firma dichiarato."""
    s = cert.subject.native
    nome = s.get("common_name") or " ".join(x for x in (s.get("given_name"), s.get("surname")) if x)
    seriale = s.get("serial_number") or ""
    # nei certificati italiani il codice fiscale sta nel serialNumber come "TINIT-RSSMRA80A01H501U"
    cf = seriale.split("-", 1)[1] if seriale[:6].upper() in ("TINIT-", "IDCIT-") else seriale or None
    estensioni = b"".join(e["extn_value"].contents for e in cert["tbs_certificate"]["extensions"] or []
                          if e["extn_id"].dotted == "1.3.6.1.5.5.7.1.3")           # qcStatements
    qualificato, sicuro = OID_QC_COMPLIANCE in estensioni, OID_QC_SSCD in estensioni
    emittente = cert.issuer.native
    return {
        "firmatario": nome or "(nome assente)", "codice_fiscale": cf,
        "organizzazione": s.get("organization_name"),
        "ente_certificatore": emittente.get("organization_name") or emittente.get("common_name"),
        "certificato_valido_dal": cert.not_valid_before.isoformat(),
        "certificato_valido_al": cert.not_valid_after.isoformat(),
        "qualificato": qualificato, "dispositivo_sicuro": sicuro,
        # il tipo è quello che il certificato DICHIARA: qui nessuno controlla che sia vero
        "tipo": ("firma digitale" if qualificato and sicuro
                 else "firma elettronica qualificata" if qualificato else "firma elettronica"),
    }


def _data_firma(si: cms.SignerInfo) -> str | None:
    """La data che il firmatario ha dichiarato (attributo signing_time), se c'è."""
    for a in si["signed_attrs"] or []:
        if a["type"].native == "signing_time":
            return a["values"][0].native.isoformat()
    return None


# ---------------------------------------------------------------------------------------------------------------
# Marche temporali delle buste .tsd e .m7m: solo lette (data ed ente), mai verificate
# ---------------------------------------------------------------------------------------------------------------
def _descrivi_marca(token: cms.ContentInfo | None, formato: str) -> dict:
    """La marca come la descrive il motore aperto senza verifica: data ed ente di marcatura, valida/esito None.
    Una marca che non si legge non impedisce di aprire il documento (qui si estrae soltanto): data None."""
    marca = {"data": None, "valida": None, "esito": None, "motivo": MARCA_NON_VERIFICATA, "ente": None,
             "formato": formato}
    if token is None:
        marca["motivo"] = "Marca temporale illeggibile"
        return marca
    try:
        tsigned = token["content"]
        info = tsigned["encap_content_info"]["content"].parsed
        if not isinstance(info, tsp.TSTInfo):
            info = tsp.TSTInfo.load(_contenuto(tsigned))
        marca["data"] = info["gen_time"].native.isoformat()
    except Exception:                                                  # noqa: BLE001 - token malformato
        marca["motivo"] = "Marca temporale illeggibile"
        return marca
    try:
        # l'ente di marcatura è un di più: se il certificato manca o non si legge, la data resta
        firmatari = tsigned["signer_infos"]
        tcert = _certificato_firmatario(tsigned, firmatari[0]) if len(firmatari) else None
        if tcert is not None:
            s = tcert.subject.native
            marca["ente"] = s.get("organization_name") or s.get("common_name")
    except Exception:                                                  # noqa: BLE001 - certificato malformato
        pass
    return marca


def _token_marca(der: bytes) -> cms.ContentInfo | None:
    """Il token di marca temporale da una parte .tsr/.tst: risposta completa del servizio (TimeStampResp) oppure
    il solo token (SignedData con dentro un TSTInfo). None se non è una marca."""
    try:
        ci = cms.ContentInfo.load(der)
        if (ci["content_type"].native == "signed_data"
                and ci["content"]["encap_content_info"]["content_type"].native == "tst_info"):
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


def _apri_tsd(der: bytes) -> tuple[bytes, dict]:
    """Busta .tsd: (contenuto, marca descritta). Il contenuto è di solito un .p7m (lo apre poi il ciclo delle
    buste in apri) oppure il documento solo marcato, senza firme."""
    try:
        ci = cms.ContentInfo.load(der)
        if ci["content_type"].native != "timestamped_data":
            raise BustaIllegibile("La busta .tsd non è di tipo TimeStampedData")
        tsd = ci["content"]
        contenuto = tsd["content"].native
        if contenuto is None:
            raise BustaIllegibile("La busta .tsd non contiene il documento (riferimento a un file esterno non gestito)")
        prove = tsd["temporal_evidence"]
        token = None
        if prove.name == "tst_evidence" and len(prove.chosen):
            # TimeStampAndCRL.time_stamp è un ContentInfo (SignedData con TSTInfo): lo si rilegge come tale
            token = cms.ContentInfo.load(prove.chosen[0]["time_stamp"].dump())
    except BustaIllegibile:
        raise
    except Exception as e:                                             # noqa: BLE001 - DER rotto, troncato
        raise BustaIllegibile(f"Busta .tsd illeggibile: {e}") from e
    return contenuto, _descrivi_marca(token, "tsd")


def _apri_m7m(dati: bytes) -> tuple[bytes, dict]:
    """Busta .m7m: (busta .p7m, marca descritta). Le parti si riconoscono dal contenuto, non dal tipo MIME
    dichiarato (i programmi di firma non usano tutti gli stessi): la marca è un token o una risposta del servizio
    di marcatura, la busta col documento è l'altro SignedData."""
    busta = token = None
    try:
        for parte in email.message_from_bytes(dati).walk():
            if parte.is_multipart():
                continue
            corpo = parte.get_payload(decode=True) or b""
            der = _der_da(corpo)
            if der is None:                                             # testo, firme grafiche, altro: si salta
                continue
            if token is None and (t := _token_marca(der)) is not None:
                token = t
            elif busta is None:
                busta = der
    except Exception as e:                                             # noqa: BLE001 - MIME rotto
        raise BustaIllegibile(f"Busta .m7m illeggibile: {e}") from e
    if busta is None:
        raise BustaIllegibile("La busta .m7m non contiene un documento firmato (.p7m)")
    return busta, _descrivi_marca(token, "m7m")


def _riepilogo(firme: list[dict], marche: list[dict]) -> str:
    """Una riga per pagina e report: "Documento firmato (firma non verificata): Mario Rossi (InfoCert), 12/03/2026",
    con la marca della busta .tsd/.m7m in coda; per un documento solo marcato, la sola marca."""
    def quando(iso):
        return f"{datetime.fromisoformat(iso):%d/%m/%Y}" if iso else ""

    def chi(f):
        q = f", {quando(f['data_firma_dichiarata'])}" if f.get("data_firma_dichiarata") else ""
        ente = f" ({f['ente_certificatore']})" if f.get("ente_certificatore") else ""
        return f"{f.get('firmatario', '?')}{ente}{q}"
    marca = next(iter(marche), None)
    descr_marca = ""
    if marca is not None:
        descr_marca = ("marca temporale" + (f" del {quando(marca['data'])}" if marca.get("data") else "")
                       + (f" ({marca['ente']})" if marca.get("ente") else "") + " (non verificata)")
    if not firme and marca is not None:
        return f"Documento con {descr_marca}"
    testo = "Documento firmato (firma non verificata): " + ("; ".join(chi(f) for f in firme) or "nessun firmatario")
    return testo + (f"; {descr_marca}" if descr_marca else "")


def apri(dati: bytes, nome: str | None = None, *, documento: bytes | None = None, rete: bool = True,
         verifica: bool = True, timeout: float = 180) -> tuple[bytes, str, dict]:
    """(documento contenuto, suo nome, rapporto). Apre .p7m (anche annidati), .tsd e .m7m.

    `rete`, `verifica` e `timeout` ci sono solo per avere la stessa firma di busta.apri: qui la verifica non si
    fa mai, quindi nel rapporto `esito` è None (la pagina scrive "Firma non verificata"), ogni firmatario porta
    il motivo NON_VERIFICATA e le marche sono solo descritte. `documento` (firma staccata .p7s) non è gestito:
    il server rifiuta i .p7s prima. Solleva BustaIllegibile se il file non è una busta leggibile."""
    if documento is not None or e_firma_staccata(nome):
        raise BustaIllegibile("Firma staccata .p7s: serve anche il documento firmato. Caricare la busta .p7m "
                              "oppure il PDF")
    marche, formato = [], "p7m"
    # prima la .tsd (vedi _der_tsd: potrebbe contenere l'OID SignedData nei primi 64 byte), poi il .m7m, poi il .p7m
    if (tsd := _der_tsd(dati)) is not None:
        dati, marca = _apri_tsd(tsd)
        marche.append(marca)
        formato = "tsd"
    elif _sembra_m7m(dati):
        dati, marca = _apri_m7m(dati)
        marche.append(marca)
        formato = "m7m"
    der = _der_da(dati)
    if der is None and not marche:
        estensione = next((e for e in ESTENSIONI_BUSTA if (nome or "").lower().rstrip().endswith(e)), ".p7m")
        raise BustaIllegibile(f"Il file {estensione} non contiene una busta firmata leggibile")
    # .tsd con dentro il documento soltanto marcato (nessun .p7m): il contenuto è già il documento
    firme, contenuto, livello = [], der if der is not None else dati, 0
    while (corrente := _der_da(contenuto)) is not None:
        livello += 1
        if livello > MAX_LIVELLI:
            raise BustaIllegibile(f"Più di {MAX_LIVELLI} buste annidate: file anomalo")
        try:
            ci = cms.ContentInfo.load(corrente)
            if ci["content_type"].native != "signed_data":
                raise BustaIllegibile("La busta non è di tipo SignedData")
            signed = ci["content"]
            interno = _contenuto(signed)
            for si in signed["signer_infos"]:
                cert = _certificato_firmatario(signed, si)
                f = _descrivi(cert) if cert is not None else {"firmatario": "?"}
                f.update(esito=None, motivi=[NON_VERIFICATA], note=[], marca_temporale=None, livello=livello,
                         data_firma_dichiarata=_data_firma(si))
                firme.append(f)
        except BustaIllegibile:
            raise
        except Exception as e:                                         # noqa: BLE001 - DER rotto, troncato
            raise BustaIllegibile(f"Busta firmata illeggibile: {e}") from e
        contenuto = interno
    nome_doc = _nome_contenuto(nome, contenuto)
    return contenuto, nome_doc, {"firmato": True, "formato": formato, "nome_contenuto": nome_doc, "livelli": livello,
                                 "firme": firme, "marche": marche, "esito": None,
                                 "riepilogo": _riepilogo(firme, marche), "elenchi": None}
