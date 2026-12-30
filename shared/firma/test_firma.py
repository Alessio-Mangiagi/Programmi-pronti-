# "><(((º> sabusabu <º)))><"
"""Test del motore della firma digitale (shared/firma), con un ente certificatore di prova creato al volo.

    shared\\firma\\.venv\\Scripts\\python.exe shared\\firma\\test_firma.py           # tutti i test
    shared\\firma\\.venv\\Scripts\\python.exe shared\\firma\\test_firma.py fixture DIR
        crea in DIR ente.pem, firmato.pdf.p7m, alterato.pdf.p7m, documento.pdf (per i test Node di firma.js)

Niente rete: gli elenchi ufficiali sono sostituiti dal certificato dell'ente di prova (ancore_extra) o da una
Trusted List finta (test degli elenchi). Casi: firma valida (firma digitale), documento alterato, busta annidata,
base64, ente sconosciuto, certificato non qualificato, revocato (CRL), scaduto senza e con marca temporale, marca
che non riguarda la firma, file non firmato, .p7m rotto, client busta.py e riga di comando, limite agli
indirizzi pubblici con FIRMA_SOLO_INTERNET (qui con un servizio di prova su 127.0.0.1).
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
import zlib
from datetime import UTC, datetime, timedelta
from pathlib import Path

CARTELLA = Path(__file__).resolve().parent
sys.path.insert(0, str(CARTELLA))

from asn1crypto import cms, tsp                                       # noqa: E402
from asn1crypto import x509 as ax509                                  # noqa: E402
from cryptography import x509                                         # noqa: E402
from cryptography.hazmat.primitives import hashes, serialization      # noqa: E402
from cryptography.hazmat.primitives.asymmetric import padding, rsa    # noqa: E402
from cryptography.hazmat.primitives.serialization import pkcs7        # noqa: E402
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID        # noqa: E402

import busta                                                          # noqa: E402
import elenchi_fiduciari                                              # noqa: E402
import firma_digitale                                                 # noqa: E402

PDF = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n"
# QcStatements: QcCompliance (certificato qualificato) + QcSSCD (dispositivo sicuro)
QC_STATEMENTS = bytes.fromhex("3014" "3008" "060604008e460101" "3008" "060604008e460104")
ADESSO = datetime.now(UTC)


def _chiave():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _nome(cn, **altro):
    attrs = [x509.NameAttribute(NameOID.COUNTRY_NAME, "IT"), x509.NameAttribute(NameOID.COMMON_NAME, cn)]
    for oid, v in altro.items():
        attrs.append(x509.NameAttribute(getattr(NameOID, oid), v))
    return x509.Name(attrs)


def ente(dal=ADESSO - timedelta(days=3650), al=ADESSO + timedelta(days=3650)):
    """Ente certificatore di prova (radice)."""
    k = _chiave()
    nome = _nome("Ente di Prova CA", ORGANIZATION_NAME="Ente di Prova S.p.A.")
    c = (x509.CertificateBuilder().subject_name(nome).issuer_name(nome).public_key(k.public_key())
         .serial_number(x509.random_serial_number()).not_valid_before(dal).not_valid_after(al)
         .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
         .add_extension(x509.KeyUsage(digital_signature=False, content_commitment=False, key_encipherment=False,
                                      data_encipherment=False, key_agreement=False, key_cert_sign=True,
                                      crl_sign=True, encipher_only=False, decipher_only=False), critical=True)
         .sign(k, hashes.SHA256()))
    return c, k


def titolare(ca, ca_key, *, qualificato=True, dal=ADESSO - timedelta(days=30), al=ADESSO + timedelta(days=700),
             cn="Mario Rossi", tsa=False, crl_url=None):
    """Certificato di firma (o di marcatura temporale, tsa=True) emesso dall'ente di prova."""
    k = _chiave()
    b = (x509.CertificateBuilder()
         .subject_name(_nome(cn, SERIAL_NUMBER="TINIT-RSSMRA80A01H501U", ORGANIZATION_NAME="Prova Costruzioni"))
         .issuer_name(ca.subject).public_key(k.public_key()).serial_number(x509.random_serial_number())
         .not_valid_before(dal).not_valid_after(al)
         .add_extension(x509.KeyUsage(digital_signature=tsa, content_commitment=not tsa, key_encipherment=False,
                                      data_encipherment=False, key_agreement=False, key_cert_sign=False,
                                      crl_sign=False, encipher_only=False, decipher_only=False), critical=True))
    if tsa:
        b = b.add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.TIME_STAMPING]), critical=True)
    if crl_url:                                                         # come i certificati veri: dove sta la CRL
        b = b.add_extension(x509.CRLDistributionPoints([x509.DistributionPoint(
            [x509.UniformResourceIdentifier(crl_url)], None, None, None)]), critical=False)
    if qualificato:
        b = b.add_extension(x509.UnrecognizedExtension(x509.ObjectIdentifier("1.3.6.1.5.5.7.1.3"), QC_STATEMENTS),
                            critical=False)
    return b.sign(ca_key, hashes.SHA256()), k


def p7m(dati, cert, key, extra_certs=()):
    b = pkcs7.PKCS7SignatureBuilder().set_data(dati).add_signer(cert, key, hashes.SHA256())
    for c in extra_certs:
        b = b.add_certificate(c)
    return b.sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary])


def con_marca(busta_der, tsa_cert, tsa_key, quando, imprint=None):
    """Aggiunge alla prima firma una marca temporale (CAdES-T) firmata dall'ente di marcatura di prova."""
    ci = cms.ContentInfo.load(busta_der)
    si = ci["content"]["signer_infos"][0]
    impronta = imprint or hashlib.sha256(si["signature"].native).digest()
    token = token_marca(impronta, tsa_cert, tsa_key, quando)
    si["unsigned_attrs"] = cms.CMSAttributes([cms.CMSAttribute({"type": "signature_time_stamp_token", "values": [token]})])
    return ci.dump(force=True)


def token_marca(impronta, tsa_cert, tsa_key, quando):
    """Token di marca temporale RFC 3161 (SignedData con TSTInfo) sull'impronta SHA-256 data."""
    tst = tsp.TSTInfo({"version": "v1", "policy": "1.2.3.4.5",
                       "message_imprint": {"hash_algorithm": {"algorithm": "sha256"}, "hashed_message": impronta},
                       "serial_number": 7, "gen_time": quando})
    attrs = cms.CMSAttributes([
        cms.CMSAttribute({"type": "content_type", "values": ["tst_info"]}),
        cms.CMSAttribute({"type": "message_digest", "values": [hashlib.sha256(tst.dump()).digest()]})])
    firma = tsa_key.sign(attrs.dump(), padding.PKCS1v15(), hashes.SHA256())
    tcert = ax509.Certificate.load(tsa_cert.public_bytes(serialization.Encoding.DER))
    tsi = cms.SignerInfo({
        "version": "v1", "sid": cms.SignerIdentifier({"issuer_and_serial_number": cms.IssuerAndSerialNumber(
            {"issuer": tcert.issuer, "serial_number": tcert.serial_number})}),
        "digest_algorithm": {"algorithm": "sha256"}, "signed_attrs": attrs,
        "signature_algorithm": {"algorithm": "sha256_rsa"}, "signature": firma})
    tsd = cms.SignedData({"version": "v3", "digest_algorithms": [{"algorithm": "sha256"}],
                          "encap_content_info": {"content_type": "tst_info", "content": tst},
                          "certificates": [tcert], "signer_infos": [tsi]})
    return cms.ContentInfo({"content_type": "signed_data", "content": tsd})


def p7s(dati, cert, key):
    """Firma staccata (.p7s): solo le firme, il documento resta fuori."""
    return (pkcs7.PKCS7SignatureBuilder().set_data(dati).add_signer(cert, key, hashes.SHA256())
            .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary]))


def busta_tsd(contenuto, token, nome="contratto.pdf.p7m"):
    """Busta .tsd (RFC 5544): il documento e la sua marca temporale."""
    tsd = tsp.TimeStampedData({
        "version": "v1", "meta_data": {"hash_protected": False, "file_name": nome}, "content": contenuto,
        "temporal_evidence": tsp.Evidence({"tst_evidence": [
            {"time_stamp": cms.EncapsulatedContentInfo.load(token.dump())}]})})
    return cms.ContentInfo({"content_type": "timestamped_data", "content": tsd}).dump()


def busta_m7m(p7m_der, token, nome="contratto.pdf.p7m"):
    """Busta .m7m come la scrive Dike: messaggio MIME col .p7m e la risposta del servizio di marcatura (.tsr)."""
    risposta = tsp.TimeStampResp({"status": {"status": "granted"}, "time_stamp_token": token}).dump()
    b = "----=_Parte_0_prova"
    righe = ["MIME-Version: 1.0", f'Content-Type: multipart/mixed; boundary="{b}"', "", f"--{b}",
             f'Content-Type: application/pkcs7-mime; name="{nome}"', "Content-Transfer-Encoding: base64", "",
             base64.encodebytes(p7m_der).decode().strip(), f"--{b}",
             'Content-Type: application/timestamp-reply; name="contratto.tsr"', "Content-Transfer-Encoding: base64", "",
             base64.encodebytes(risposta).decode().strip(), f"--{b}--", ""]
    return "\r\n".join(righe).encode()


PDF_BASE = (b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >> >>\nendobj\n"
            b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [4 0 R] >>\nendobj\n"
            b"4 0 obj\n<< /FT /Sig /T (Firma1) /Type /Annot /Subtype /Widget /Rect [0 0 0 0] /P 3 0 R >>\nendobj\n")


def aggiungi_firma_pdf(pdf, numero, firmatore, sub_filter=b"/ETSI.CAdES.detached", spazio=12000):
    """Aggiunge a `pdf` (in fondo, come una revisione) un dizionario di firma con /ByteRange sull'intero file
    risultante e /Contents = firmatore(byte firmati), come fanno i programmi di firma. firmatore = funzione
    bytes -> DER (firma CMS staccata o token di marca del documento)."""
    tipo = b"/DocTimeStamp" if sub_filter == b"/ETSI.RFC3161" else b"/Sig"
    testa = (b"\n%d 0 obj\n<< /Type %s /Filter /Adobe.PPKLite /SubFilter %s /ByteRange [0 ********** ********** **********] "
             b"/Contents <" % (numero, tipo, sub_filter))
    coda = b"> /M (D:20261201100000+01'00') >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"
    file = pdf + testa + b"0" * spazio + coda
    b = len(pdf) + len(testa) - 1                                      # posizione di "<"
    c = b + 1 + spazio + 1                                             # subito dopo ">"
    intervallo = b"%-10d %-10d %-10d" % (b, c, len(file) - c)
    file = file.replace(b"********** ********** **********", intervallo, 1)
    firma = firmatore(file[:b] + file[c:]).hex().upper().encode()
    assert len(firma) <= spazio, "spazio per /Contents troppo piccolo"
    return file[:b + 1] + firma + b"0" * (spazio - len(firma)) + file[c - 1:]


def firmatore_cades(cert, key):
    return lambda dati: p7s(dati, cert, key)


def firmatore_marca(tsa, tsa_key, quando):
    return lambda dati: token_marca(hashlib.sha256(dati).digest(), tsa, tsa_key, quando).dump()


# --- PDF con tabelle xref vere ---------------------------------------------------------------------------------
# PDF_BASE e aggiungi_firma_pdf qui sopra non hanno tabelle xref: bastano per provare le firme, non per il
# controllo delle aggiunte dopo l'ultima firma, che legge la struttura (revisione firmata e coda) come un lettore.
CATALOGO_VERO = b"/Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >>"


def libero(pdf):
    """Il primo numero di oggetto non ancora usato: il /Size più alto scritto nei trailer."""
    return max(int(x) for x in re.findall(rb"/Size (\d+)", pdf))


def revisione_pdf(pdf, oggetti, *, flusso_xref=False, predittore=False, compressi=None, radice=b"1 0 R",
                  prec="auto", voci_in_piu=b"", trailer_in_piu=b""):
    """Accoda a `pdf` (b"" = file nuovo) una revisione come la scrivono i programmi: oggetti, tabella xref,
    trailer con /Prev, startxref, %%EOF. oggetti = {numero: corpo} oppure {numero: (voci del dizionario, byte del
    flusso)}. Con flusso_xref la tabella è un oggetto /Type /XRef (PDF 1.5+, `predittore` = righe con il
    predittore PNG come fa Acrobat) e `compressi` = {numero: corpo} finisce in un flusso di oggetti /ObjStm.
    `trailer_in_piu` = altre voci del trailer (b" /Info 6 0 R"). Per gli attacchi: `radice` e `prec` cambiano
    /Root e /Prev, `voci_in_piu` aggiunge righe alla tabella classica."""
    precedenti = [int(x) for x in re.findall(rb"startxref\s+(\d+)", pdf)]
    out = bytearray(pdf or b"%PDF-1.7\n")
    posizioni = {}
    for num, corpo in oggetti.items():
        posizioni[num] = len(out)
        if isinstance(corpo, tuple):
            corpo = b"<< %s /Length %d >>\nstream\n%s\nendstream" % (corpo[0], len(corpo[1]), corpo[1])
        out += b"%d 0 obj\n%s\nendobj\n" % (num, corpo)
    misura = max([libero(pdf) if pdf else 1] + [n + 1 for n in list(oggetti) + list(compressi or {})])
    prev = (precedenti[-1] if precedenti else None) if prec == "auto" else prec
    testo_prev = (b" /Prev %d" % prev if prev is not None else b"") + trailer_in_piu
    if not flusso_xref:
        inizio = len(out)
        out += b"xref\n" + (b"" if pdf else b"0 1\n0000000000 65535 f \n")
        for num, pos in posizioni.items():
            out += b"%d 1\n%010d 00000 n \n" % (num, pos)
        out += voci_in_piu + b"trailer\n<< /Size %d /Root %s%s >>\n" % (misura, radice, testo_prev)
    else:
        voci = {num: (1, pos, 0) for num, pos in posizioni.items()}
        if compressi:
            contenitore, misura = misura, misura + 1
            testa = dati = b""
            for k, (num, corpo) in enumerate(compressi.items()):
                testa += b"%d %d " % (num, len(dati))
                dati += corpo + b"\n"
                voci[num] = (2, contenitore, k)
            flusso = zlib.compress(testa + dati)
            voci[contenitore] = (1, len(out), 0)
            out += (b"%d 0 obj\n<< /Type /ObjStm /N %d /First %d /Filter /FlateDecode /Length %d >>\nstream\n%s\n"
                    b"endstream\nendobj\n" % (contenitore, len(compressi), len(testa), len(flusso), flusso))
        tabella, misura = misura, misura + 1
        inizio = len(out)
        voci[tabella] = (1, inizio, 0)
        if not pdf:
            voci[0] = (0, 0, 65535)
        righe = [bytes([tipo]) + a.to_bytes(4, "big") + b.to_bytes(2, "big") for _, (tipo, a, b) in sorted(voci.items())]
        parametri = b""
        if predittore:                                                 # tipo 2: ogni riga come differenza dalla precedente
            prima, differenze = bytes(7), []
            for riga in righe:
                differenze.append(b"\x02" + bytes((x - y) & 0xFF for x, y in zip(riga, prima)))
                prima = riga
            righe, parametri = differenze, b" /DecodeParms << /Predictor 12 /Columns 7 >>"
        flusso = zlib.compress(b"".join(righe))
        out += (b"%d 0 obj\n<< /Type /XRef /Size %d /Root %s%s /W [1 4 2] /Index [%s] /Filter /FlateDecode%s "
                b"/Length %d >>\nstream\n%s\nendstream\nendobj\n"
                % (tabella, misura, radice, testo_prev, b" ".join(b"%d 1" % n for n in sorted(voci)), parametri,
                   len(flusso), flusso))
    return bytes(out) + b"startxref\n%d\n%%%%EOF\n" % inizio


def pdf_vero(**opzioni):
    """Un PDF di una pagina con un importo scritto dentro (oggetto 5) e un campo di firma."""
    corpi = {1: b"<< %s >>" % CATALOGO_VERO, 2: b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
             3: b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Annots [4 0 R] >>",
             4: b"<< /FT /Sig /T (Firma1) /Type /Annot /Subtype /Widget /Rect [0 0 0 0] /P 3 0 R >>"}
    pagina = {5: (b"", b"BT /F1 12 Tf (Importo: 1.000 euro) Tj ET")}
    if opzioni.get("flusso_xref"):
        return revisione_pdf(b"", pagina, compressi=corpi, **opzioni)
    return revisione_pdf(b"", {**corpi, **pagina}, **opzioni)


def firma_pdf_vero(pdf, firmatore, spazio=12000, **opzioni):
    """Firma `pdf` con una revisione vera: dizionario di firma, tabella xref, e /ByteRange su tutto il file."""
    corpo = (b"<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached "
             b"/ByteRange [0 ********** ********** **********] /Contents <" + b"0" * spazio + b"> >>")
    file = revisione_pdf(pdf, {libero(pdf): corpo}, **opzioni)
    b = file.index(b"/Contents <", len(pdf)) + len(b"/Contents <") - 1
    c = b + spazio + 2
    file = file.replace(b"********** ********** **********", b"%-10d %-10d %-10d" % (b, c, len(file) - c), 1)
    firma = firmatore(file[:b] + file[c:]).hex().upper().encode()
    return file[:b + 1] + firma + b"0" * (spazio - len(firma)) + file[c - 1:]


def dss_pdf(pdf, cert_der, *, in_piu=None, catalogo=None, **opzioni):
    """Accoda le informazioni di verifica nel tempo (PAdES-LT) come fanno i programmi: un flusso con il
    certificato, il dizionario /DSS e il catalogo riscritto con /DSS in più. `in_piu` e `catalogo` servono agli
    attacchi (altri oggetti nella stessa revisione, catalogo diverso)."""
    n = libero(pdf)
    dss = b"<< /Type /DSS /Certs [%d 0 R] /VRI << /A1B2C3 << /Cert [%d 0 R] /TU (D:20261201100000Z) >> >> >>" % (n, n)
    riscritti = {n + 1: dss, 1: catalogo or b"<< %s /DSS %d 0 R >>" % (CATALOGO_VERO, n + 1)}
    flussi = {n: (b"", cert_der), **(in_piu or {})}
    if opzioni.get("flusso_xref"):
        return revisione_pdf(pdf, flussi, compressi=riscritti, **opzioni)
    return revisione_pdf(pdf, {**flussi, **riscritti}, **opzioni)


def asn1(cert):
    return ax509.Certificate.load(cert.public_bytes(serialization.Encoding.DER))


def apri(dati, nome="contratto.pdf.p7m", ancore=(), **kw):
    elenchi = elenchi_fiduciari.Elenchi([], aggiornato="prova", fonte="prova", extra=ancore)
    return firma_digitale.apri(dati, nome, rete=False, elenchi=elenchi, **kw)


class Busta(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ca, cls.ca_key = ente()
        cls.cert, cls.key = titolare(cls.ca, cls.ca_key)
        cls.der = p7m(PDF, cls.cert, cls.key)

    def test_firma_valida_e_documento_estratto(self):
        r = apri(self.der, ancore=[asn1(self.ca)])
        self.assertTrue(r["firmato"])
        self.assertEqual(r["contenuto"], PDF)
        self.assertEqual(r["nome_contenuto"], "contratto.pdf")
        self.assertEqual(r["esito"], "valida", r["firme"])
        f = r["firme"][0]
        self.assertEqual(f["firmatario"], "Mario Rossi")
        self.assertEqual(f["codice_fiscale"], "RSSMRA80A01H501U")
        self.assertEqual(f["ente_certificatore"], "Ente di Prova S.p.A.")
        self.assertEqual(f["tipo"], "firma digitale")
        self.assertTrue(f["integra"] and f["qualificato"] and f["dispositivo_sicuro"] and f["non_ripudio"])
        self.assertIn("Firma valida: Mario Rossi (Ente di Prova S.p.A.)", r["riepilogo"])

    def test_documento_alterato(self):
        alterato = self.der.replace(b"/Catalog", b"/Catalgo")
        r = apri(alterato, ancore=[asn1(self.ca)])
        self.assertEqual(r["esito"], "non valida")
        self.assertFalse(r["firme"][0]["integra"])
        self.assertIn("modificato dopo la firma", r["riepilogo"])

    def test_busta_annidata_e_base64(self):
        secondo, k2 = titolare(self.ca, self.ca_key, cn="Anna Bianchi")
        doppia = p7m(self.der, secondo, k2)
        r = apri(base64.b64encode(doppia), "contratto.pdf.p7m.p7m", ancore=[asn1(self.ca)])
        self.assertEqual(r["livelli"], 2)
        self.assertEqual([f["firmatario"] for f in r["firme"]], ["Anna Bianchi", "Mario Rossi"])
        self.assertEqual(r["contenuto"], PDF)
        self.assertEqual(r["nome_contenuto"], "contratto.pdf")
        self.assertEqual(r["esito"], "valida")

    def test_ente_sconosciuto_e_non_qualificato(self):
        r = apri(self.der)                                              # nessun ente di fiducia
        self.assertEqual(r["esito"], "da verificare")
        self.assertTrue(any("non è fra gli enti" in m or "non disponibili" in m for m in r["firme"][0]["motivi"]))
        semplice, k = titolare(self.ca, self.ca_key, qualificato=False)
        r = apri(p7m(PDF, semplice, k), ancore=[asn1(self.ca)])
        self.assertEqual(r["esito"], "da verificare")
        self.assertEqual(r["firme"][0]["tipo"], "firma elettronica")

    def test_revocato(self):
        cert, key = titolare(self.ca, self.ca_key, crl_url="http://crl.prova.invalid/ente.crl")
        der = p7m(PDF, cert, key)
        # senza rete e senza CRL la revoca non si controlla: "da verificare", mai "valida"
        r = apri(der, ancore=[asn1(self.ca)])
        self.assertEqual(r["esito"], "da verificare", r["firme"][0]["motivi"])
        self.assertIn("revoca", " ".join(r["firme"][0]["motivi"]))
        crl = (x509.CertificateRevocationListBuilder().issuer_name(self.ca.subject)
               .last_update(ADESSO - timedelta(hours=1)).next_update(ADESSO + timedelta(days=7))
               .add_revoked_certificate(x509.RevokedCertificateBuilder().serial_number(cert.serial_number)
                                        .revocation_date(ADESSO - timedelta(days=1)).build())
               .sign(self.ca_key, hashes.SHA256()))
        r = apri(der, ancore=[asn1(self.ca)], crls=[crl.public_bytes(serialization.Encoding.DER)])
        self.assertEqual(r["esito"], "non valida", r["firme"][0]["motivi"])
        self.assertIn("revocato", " ".join(r["firme"][0]["motivi"]))

    def test_scaduto_senza_e_con_marca_temporale(self):
        ca, ca_key = ente(dal=datetime(2019, 1, 1, tzinfo=UTC), al=datetime(2040, 1, 1, tzinfo=UTC))
        vecchio, k = titolare(ca, ca_key, dal=datetime(2020, 1, 1, tzinfo=UTC), al=datetime(2021, 12, 31, tzinfo=UTC))
        der = p7m(PDF, vecchio, k)
        r = apri(der, ancore=[asn1(ca)])
        self.assertEqual(r["esito"], "non valida")
        self.assertIn("scaduto", " ".join(r["firme"][0]["motivi"]))
        tsa, tsa_key = titolare(ca, ca_key, tsa=True, cn="Marca di Prova", dal=datetime(2020, 1, 1, tzinfo=UTC),
                                al=datetime(2035, 1, 1, tzinfo=UTC))
        marcato = con_marca(der, tsa, tsa_key, datetime(2021, 6, 1, 10, 0, tzinfo=UTC))
        r = apri(marcato, ancore=[asn1(ca)])
        f = r["firme"][0]
        self.assertTrue(f["marca_temporale"]["valida"], f["marca_temporale"])
        self.assertEqual(f["data_riferimento"][:10], "2021-06-01")
        self.assertEqual(r["esito"], "valida", f["motivi"])
        self.assertIn("01/06/2021", r["riepilogo"])
        # marca che non riguarda questa firma: non vale, si torna a oggi → scaduto
        falsa = con_marca(der, tsa, tsa_key, datetime(2021, 6, 1, tzinfo=UTC), imprint=b"\x00" * 32)
        r = apri(falsa, ancore=[asn1(ca)])
        self.assertFalse(r["firme"][0]["marca_temporale"]["valida"])
        self.assertEqual(r["esito"], "non valida")

    def test_non_firmato_e_rotto(self):
        r = apri(PDF, "relazione.pdf")
        self.assertFalse(r["firmato"])
        self.assertEqual(r["contenuto"], PDF)
        with self.assertRaises(firma_digitale.FirmaErrore):
            apri(self.der[:200], "rotto.pdf.p7m")
        self.assertTrue(busta.e_busta_firmata(self.der))
        self.assertTrue(busta.e_busta_firmata(base64.b64encode(self.der)))
        self.assertTrue(busta.e_busta_firmata(b"qualsiasi", "x.PDF.P7M"))
        self.assertFalse(busta.e_busta_firmata(PDF, "x.pdf"))

    def test_senza_verifica(self):
        r = apri(self.der, verifica=False)
        self.assertEqual(r["contenuto"], PDF)
        self.assertIsNone(r["esito"])
        self.assertEqual(r["firme"][0]["firmatario"], "Mario Rossi")


class ElenchiFiduciari(unittest.TestCase):
    def test_storia_degli_stati(self):
        ca, _ = ente()
        b64 = base64.b64encode(ca.public_bytes(serialization.Encoding.DER)).decode()
        xml = f"""<TrustServiceStatusList xmlns="http://uri.etsi.org/02231/v2#"><SchemeInformation>
          <SchemeTerritory>IT</SchemeTerritory></SchemeInformation><TrustServiceProviderList><TrustServiceProvider>
          <TSPServices><TSPService><ServiceInformation>
            <ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/CA/QC</ServiceTypeIdentifier>
            <ServiceName><Name xml:lang="it">CA di prova</Name></ServiceName>
            <ServiceDigitalIdentity><DigitalId><X509Certificate>{b64}</X509Certificate></DigitalId></ServiceDigitalIdentity>
            <ServiceStatus>http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/withdrawn</ServiceStatus>
            <StatusStartingTime>2024-01-01T00:00:00Z</StatusStartingTime></ServiceInformation>
            <ServiceHistory><ServiceHistoryInstance>
              <ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/CA/QC</ServiceTypeIdentifier>
              <ServiceStatus>http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted</ServiceStatus>
              <StatusStartingTime>2016-07-01T00:00:00Z</StatusStartingTime></ServiceHistoryInstance></ServiceHistory>
          </TSPService>
          <TSPService><ServiceInformation>
            <ServiceTypeIdentifier>http://uri.etsi.org/TrstSvc/Svctype/IdV</ServiceTypeIdentifier>
            <ServiceStatus>http://uri.etsi.org/TrstSvc/TrustedList/Svcstatus/granted</ServiceStatus>
            <StatusStartingTime>2016-07-01T00:00:00Z</StatusStartingTime></ServiceInformation></TSPService>
          </TSPServices></TrustServiceProvider></TrustServiceProviderList></TrustServiceStatusList>""".encode()
        servizi = elenchi_fiduciari.leggi_tsl(xml)
        self.assertEqual(len(servizi), 1)                               # il servizio IdV non interessa
        e = elenchi_fiduciari.Elenchi(servizi)
        self.assertEqual(len(e.ancore(datetime(2020, 5, 1, tzinfo=UTC))), 1)   # concesso allora
        self.assertEqual(e.ancore(datetime(2025, 5, 1, tzinfo=UTC)), [])      # ritirato dal 2024
        self.assertEqual(e.ancore(datetime(2020, 5, 1, tzinfo=UTC), marca=True), [])

    def test_lotl(self):
        xml = b"""<TrustServiceStatusList xmlns="http://uri.etsi.org/02231/v2#"><SchemeInformation><PointersToOtherTSL>
          <OtherTSLPointer><TSLLocation>https://esempio.it/TSL-IT.xml</TSLLocation><AdditionalInformation>
          <OtherInformation><MimeType xmlns="http://uri.etsi.org/02231/v2/additionaltypes#">application/vnd.etsi.tsl+xml</MimeType>
          </OtherInformation></AdditionalInformation></OtherTSLPointer>
          <OtherTSLPointer><TSLLocation>https://esempio.it/TSL-IT.pdf</TSLLocation><AdditionalInformation><OtherInformation>
          <MimeType xmlns="http://uri.etsi.org/02231/v2/additionaltypes#">application/pdf</MimeType></OtherInformation>
          </AdditionalInformation></OtherTSLPointer></PointersToOtherTSL></SchemeInformation></TrustServiceStatusList>"""
        self.assertEqual(elenchi_fiduciari.indirizzi_lotl(xml), ["https://esempio.it/TSL-IT.xml"])


class FormatiNuovi(unittest.TestCase):
    """Voce 122: firme staccate .p7s, buste con marca separata .tsd/.m7m, PDF con la firma dentro (PAdES)."""

    @classmethod
    def setUpClass(cls):
        cls.ca, cls.ca_key = ente(dal=datetime(2019, 1, 1, tzinfo=UTC), al=ADESSO + timedelta(days=3650))
        cls.ancore = [asn1(cls.ca)]
        cls.cert, cls.key = titolare(cls.ca, cls.ca_key)
        # certificato scaduto: valido solo con una marca temporale del suo periodo
        cls.vecchio, cls.vk = titolare(cls.ca, cls.ca_key, dal=datetime(2020, 1, 1, tzinfo=UTC),
                                       al=datetime(2021, 12, 31, tzinfo=UTC), cn="Luigi Verdi")
        cls.tsa, cls.tsa_key = titolare(cls.ca, cls.ca_key, tsa=True, cn="Marca di Prova",
                                        dal=datetime(2020, 1, 1, tzinfo=UTC), al=ADESSO + timedelta(days=3650))
        cls.quando = datetime(2021, 6, 1, 10, 0, tzinfo=UTC)

    def marca_su(self, dati):
        return token_marca(hashlib.sha256(dati).digest(), self.tsa, self.tsa_key, self.quando)

    def test_p7s_staccata(self):
        firme = p7s(PDF, self.cert, self.key)
        r = apri(firme, "contratto.pdf.p7s", ancore=self.ancore, documento=PDF)
        self.assertEqual((r["formato"], r["esito"], r["contenuto"], r["nome_contenuto"]),
                         ("p7s", "valida", PDF, "contratto.pdf"), r["firme"])
        r = apri(firme, "contratto.pdf.p7s", ancore=self.ancore, documento=PDF.replace(b"Catalog", b"Catalgo"))
        self.assertEqual(r["esito"], "non valida")
        self.assertIn("modificato dopo la firma", r["riepilogo"])
        with self.assertRaises(firma_digitale.FirmaErrore) as e:
            apri(firme, "contratto.pdf.p7s", ancore=self.ancore)        # senza documento
        self.assertIn("serve anche il documento", str(e.exception))
        self.assertTrue(busta.e_firma_staccata("x.PDF.P7S"))
        self.assertFalse(busta.e_busta_firmata(b"qualsiasi", "x.pdf.p7s"))

    def test_tsd_marca_della_busta_vale_per_la_firma(self):
        der = p7m(PDF, self.vecchio, self.vk)                         # scaduto, senza marca sua
        self.assertEqual(apri(der, ancore=self.ancore)["esito"], "non valida")
        tsd = busta_tsd(der, self.marca_su(der))
        self.assertTrue(busta.e_busta_firmata(tsd) and firma_digitale.e_busta_firmata(tsd))
        r = apri(tsd, "contratto.pdf.p7m.tsd", ancore=self.ancore)
        self.assertEqual((r["formato"], r["contenuto"], r["nome_contenuto"]), ("tsd", PDF, "contratto.pdf"))
        self.assertTrue(r["marche"][0]["valida"], r["marche"])
        f = r["firme"][0]
        self.assertTrue(f["marca_temporale"]["esterna"])
        self.assertEqual(f["data_riferimento"][:10], "2021-06-01")
        self.assertEqual(r["esito"], "valida", f["motivi"])
        self.assertIn("Luigi Verdi", r["riepilogo"])
        self.assertIn("01/06/2021", r["riepilogo"])
        # marca che riguarda un altro documento: la marca non vale e la firma torna scaduta
        falsa = busta_tsd(der, self.marca_su(b"altro"))
        r = apri(falsa, "x.p7m.tsd", ancore=self.ancore)
        self.assertFalse(r["marche"][0]["valida"])
        self.assertEqual(r["esito"], "non valida")
        # metadati con un nome corto: il SignedData del .p7m contenuto cade nei primi 64 byte, ma la busta resta
        # una .tsd (prima veniva scambiata per un .p7m e rifiutata, segnalato il 01/12/2026)
        corta = busta_tsd(der, self.marca_su(der), nome="a.p7m")
        self.assertEqual(firma_digitale._tipo_busta(corta), "tsd")
        self.assertEqual(apri(corta, "senza-estensione", ancore=self.ancore)["formato"], "tsd")
        # documento solo marcato, senza firme
        r = apri(busta_tsd(PDF, self.marca_su(PDF), nome="relazione.pdf"), "relazione.pdf.tsd", ancore=self.ancore)
        self.assertEqual((r["firme"], r["esito"], r["contenuto"]), ([], "valida", PDF))
        self.assertIn("Marca temporale valida del 01/06/2021", r["riepilogo"])

    def test_m7m(self):
        der = p7m(PDF, self.vecchio, self.vk)
        m7m = busta_m7m(der, self.marca_su(der))
        self.assertTrue(busta.e_busta_firmata(m7m) and firma_digitale.e_busta_firmata(m7m))
        r = apri(m7m, "contratto.pdf.m7m", ancore=self.ancore)
        self.assertEqual((r["formato"], r["esito"], r["contenuto"], r["nome_contenuto"]),
                         ("m7m", "valida", PDF, "contratto.pdf"), r)
        self.assertEqual(r["firme"][0]["data_riferimento"][:10], "2021-06-01")
        # un messaggio di posta qualunque con un .p7m allegato non è un .m7m
        eml = m7m.split(b"--" + b"----=_Parte_0_prova" + b"\r\nContent-Type: application/timestamp")[0]
        self.assertFalse(busta.e_busta_firmata(eml, "messaggio.eml"))
        self.assertFalse(firma_digitale.e_busta_firmata(eml, "messaggio.eml"))
        with self.assertRaises(firma_digitale.FirmaErrore):
            apri(eml, "rotto.m7m", ancore=self.ancore)

    def test_pdf_firmato_dentro(self):
        pdf = aggiungi_firma_pdf(PDF_BASE, 5, firmatore_cades(self.cert, self.key))
        self.assertTrue(busta.e_pdf_firmato(pdf) and firma_digitale.e_pdf_firmato(pdf))
        self.assertFalse(busta.e_busta_firmata(pdf, "tavola.pdf"))
        r = apri(pdf, "tavola.pdf", ancore=self.ancore)
        self.assertEqual((r["formato"], r["esito"], r["contenuto"], r["nome_contenuto"]),
                         ("pades", "valida", pdf, "tavola.pdf"), r["firme"])
        self.assertTrue(r["firme"][0]["copre_tutto"])
        # un byte cambiato dentro l'intervallo firmato
        alterato = pdf.replace(b"/MediaBox [0 0 595 842]", b"/MediaBox [0 0 842 595]")
        self.assertEqual(apri(alterato, "tavola.pdf", ancore=self.ancore)["esito"], "non valida")
        # aggiunta non firmata dopo la firma (una nota): non può più essere "valida"
        nota = pdf + b"\n6 0 obj\n<< /Type /Annot /Subtype /Text /Contents (aggiunta) >>\nendobj\n%%EOF\n"
        r = apri(nota, "tavola.pdf", ancore=self.ancore)
        self.assertEqual(r["esito"], "da verificare")
        self.assertIn("modificato dopo l'ultima firma", r["riepilogo"])
        # la scritta "/DSS" nell'aggiunta non basta più a renderla innocua (prima sì: bastava un commento "% /DSS"
        # dopo una modifica per restare "valida"). Le aggiunte PAdES-LT vere: test_pdf_solo_dss_dopo_la_firma
        for finto in (nota + b"% /DSS\n",
                      pdf + b"\n6 0 obj\n<< /Type /Catalog /DSS 7 0 R >>\nendobj\n7 0 obj\n<< /Certs [] >>\nendobj\n%%EOF\n"):
            r = apri(finto, "tavola.pdf", ancore=self.ancore)
            self.assertEqual(r["esito"], "da verificare")
            self.assertFalse(r["firme"][0]["copre_tutto"])
        # seconda firma in una revisione successiva: due firme, la prima con la nota della revisione
        doppio = aggiungi_firma_pdf(pdf, 6, firmatore_cades(*titolare(self.ca, self.ca_key, cn="Anna Bianchi")))
        r = apri(doppio, "tavola.pdf", ancore=self.ancore)
        self.assertEqual([f["firmatario"] for f in r["firme"]], ["Mario Rossi", "Anna Bianchi"])
        self.assertEqual(r["esito"], "valida")
        self.assertIn("revisione successiva", " ".join(r["firme"][0]["note"]))
        # un PDF qualunque non è firmato
        self.assertFalse(apri(PDF_BASE, "x.pdf")["firmato"])
        # /Contents che non è un CMS (vecchio adbe.x509.rsa_sha1): firma da verificare, il PDF resta leggibile
        rsa = aggiungi_firma_pdf(PDF_BASE, 5, lambda dati: self.key.sign(dati, padding.PKCS1v15(), hashes.SHA1()),
                                 b"/adbe.x509.rsa_sha1")
        r = apri(rsa, "vecchio.pdf", ancore=self.ancore)
        self.assertEqual((r["esito"], r["contenuto"]), ("da verificare", rsa))
        self.assertIn("formato non gestito", r["riepilogo"])

    def test_pdf_solo_dss_dopo_la_firma(self):
        """Dopo l'ultima firma un PDF può avere solo le informazioni di verifica nel tempo (/DSS, PAdES-LT):
        l'esito resta "valida". Tabella xref classica, a flusso con oggetti compressi, a flusso col predittore."""
        der = self.cert.public_bytes(serialization.Encoding.DER)
        for opzioni in ({}, {"flusso_xref": True}, {"flusso_xref": True, "predittore": True}):
            with self.subTest(opzioni):
                firmato = firma_pdf_vero(pdf_vero(**opzioni), firmatore_cades(self.cert, self.key), **opzioni)
                r = apri(firmato, "x.pdf", ancore=self.ancore)
                self.assertEqual((r["esito"], r["firme"][0]["copre_tutto"]), ("valida", True), r["firme"])
                r = apri(dss_pdf(firmato, der, **opzioni), "x.pdf", ancore=self.ancore)
                self.assertEqual((r["esito"], r["firme"][0]["copre_tutto"]), ("valida", True), r["riepilogo"])
                self.assertIn("PAdES-LT", " ".join(r["firme"][0]["note"]))
        # secondo giro: firma, DSS, seconda firma (che copre il primo DSS), di nuovo DSS che riscrive il
        # dizionario /DSS di prima e aggiunge un certificato. Restano valide tutte e due
        primo = dss_pdf(firma_pdf_vero(pdf_vero(), firmatore_cades(self.cert, self.key)), der)
        n_dss = libero(primo) - 1
        anna, anna_k = titolare(self.ca, self.ca_key, cn="Anna Bianchi")
        doppio = firma_pdf_vero(primo, firmatore_cades(anna, anna_k))
        n = libero(doppio)
        secondo = revisione_pdf(doppio, {n: (b"", anna.public_bytes(serialization.Encoding.DER)),
                                         n_dss: b"<< /Type /DSS /Certs [%d 0 R %d 0 R] >>" % (n_dss - 1, n)})
        r = apri(secondo, "x.pdf", ancore=self.ancore)
        self.assertEqual(([f["firmatario"] for f in r["firme"]], r["esito"]), (["Mario Rossi", "Anna Bianchi"], "valida"))
        self.assertTrue(r["firme"][1]["copre_tutto"])
        # …ma il flusso del certificato già firmato non si riscrive: non è un pezzo "aggiornabile" del DSS
        r = apri(revisione_pdf(doppio, {n_dss - 1: (b"", der)}), "x.pdf", ancore=self.ancore)
        self.assertEqual(r["esito"], "da verificare")
        # insieme al DSS i programmi riscrivono le informazioni del documento (/Info: data di modifica, programma;
        # lo fa pyHanko): ammesso se è un dizionario semplice, non se porta riferimenti o se /Info diventa un
        # oggetto firmato che prima era altro (qui la pagina, oggetto 3)
        info = {"trailer_in_piu": b" /Info 6 0 R"}
        con_info = revisione_pdf(pdf_vero(), {6: b"<< /Producer (Programma di prova) >>"}, **info)
        firmato = firma_pdf_vero(con_info, firmatore_cades(self.cert, self.key), **info)
        for corpo, opzioni, atteso in (
                (b"<< /Producer (Altro programma) /ModDate (D:20261230120000Z) >>", info, "valida"),
                (b"<< /Producer 5 0 R >>", info, "da verificare"),
                (None, {"trailer_in_piu": b" /Info 3 0 R"}, "da verificare"),
                (None, {}, "da verificare")):                           # /Info sparito dal trailer
            with self.subTest(corpo=corpo, opzioni=opzioni):
                lt = dss_pdf(firmato, der, in_piu={6: corpo} if corpo else None, **opzioni)
                self.assertEqual(apri(lt, "x.pdf", ancore=self.ancore)["esito"], atteso)

    def test_pdf_modificato_dopo_la_firma_non_passa_per_dss(self):
        """Falla trovata nelle prove di sicurezza del 30/12/2026: bastava la scritta "/DSS" nei byte aggiunti dopo
        la firma perché un PDF modificato restasse "Firma valida". Ogni aggiunta che non sia soltanto il DSS,
        anche se un DSS vero lo contiene, deve dare "da verificare" (vale la versione firmata)."""
        der = self.cert.public_bytes(serialization.Encoding.DER)
        base = pdf_vero()
        firmato = firma_pdf_vero(base, firmatore_cades(self.cert, self.key))
        n = libero(firmato)
        importo_falso = (b"", b"BT /F1 12 Tf (Importo: 9.000.000 euro) Tj ET")
        prima_xref = int(re.search(rb"startxref\s+(\d+)", firmato).group(1))      # tabella della prima revisione
        pagina_vecchia = firmato.index(b"5 0 obj")
        attacchi = {
            # proprio il caso segnalato: pagina riscritta e un commento con la scritta magica
            "commento /DSS": revisione_pdf(firmato, {5: importo_falso}) + b"% /DSS\n",
            "commento dentro la revisione": firmato + revisione_pdf(firmato, {5: importo_falso})[len(firmato):].replace(
                b"\nxref\n", b"\n% /DSS\nxref\n"),
            "nome /DSS in un oggetto": revisione_pdf(firmato, {5: importo_falso, n: b"<< /DSS /DSS >>"}),
            # DSS vero, più qualcos'altro nella stessa revisione
            "DSS + pagina riscritta": dss_pdf(firmato, der, in_piu={5: importo_falso}),
            "DSS + oggetto in più": dss_pdf(firmato, der, in_piu={n + 2: b"<< /Type /Annot /Subtype /Text /Contents (x) >>"}),
            "DSS + altre pagine nel catalogo": dss_pdf(
                firmato, der, in_piu={n + 2: b"<< /Type /Pages /Kids [] /Count 0 >>"},
                catalogo=b"<< /Type /Catalog /Pages %d 0 R /AcroForm << /Fields [4 0 R] /SigFlags 3 >> /DSS %d 0 R >>" % (n + 2, n + 1)),
            "DSS + azione all'apertura": dss_pdf(
                firmato, der, catalogo=b"<< %s /DSS %d 0 R /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>" % (CATALOGO_VERO, n + 1)),
            # un flusso qualunque messo fra i "certificati" (pronto a fare da contenuto di una pagina)
            "DSS con un flusso che non è un certificato": dss_pdf(firmato, importo_falso[1]),
            "DSS con byte dopo il certificato": dss_pdf(firmato, der + b"\nBT (x) Tj ET"),
            # la tabella xref che sposta, cancella o nasconde oggetti firmati
            "xref che sposta la pagina": dss_pdf(firmato, der, voci_in_piu=b"5 1\n%010d 00000 n \n" % pagina_vecchia),
            "xref che cancella il campo": dss_pdf(firmato, der, voci_in_piu=b"4 1\n0000000000 00001 f \n"),
            "trailer che salta la revisione firmata": dss_pdf(firmato, der, prec=prima_xref),
            "trailer con un altro catalogo": dss_pdf(firmato, der, radice=b"%d 0 R" % (n + 1)),
            # resti dopo una revisione buona
            "oggetto dopo la fine": dss_pdf(firmato, der) + b"%d 0 obj\n<< /Type /Annot >>\nendobj\n" % (n + 2),
            "testo dopo la fine": dss_pdf(firmato, der) + b"aggiunta\n",
        }
        for nome, pdf in attacchi.items():
            with self.subTest(nome):
                r = apri(pdf, "x.pdf", ancore=self.ancore)
                self.assertEqual(r["esito"], "da verificare", nome)
                self.assertIn("modificato dopo l'ultima firma", r["riepilogo"])
                self.assertFalse(r["firme"][0]["copre_tutto"])
        # la firma non arriva alla fine della sua revisione (PDF finto senza xref): nessun DSS può dirsi innocuo
        self.assertFalse(firma_digitale._coda_solo_dss(b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n/DSS", 20))

    def test_pdf_sintassi_dei_valori(self):
        """I valori PDF letti per confrontare il catalogo: nomi con #, stringhe con parentesi, riferimenti."""
        testo = b"<< /P#61ges 2 0 R /T (a\\(b\\051 (c)) /H <4142 4> /L [1 -2.5 true null /N] >> x"
        v, fine = firma_digitale._pdf_valore(testo, 0)
        self.assertEqual(v, {"Pages": ("R", 2, 0), "T": ("s", b"a(b) (c)"), "H": ("s", b"AB@"), "L": [1, -2.5, True, None, "N"]})
        self.assertEqual(testo[fine:], b" x")
        for rotto in (b"<< /A 1 /A 2 >>", b"<< /A 1", b"[1 0 Rx]", b"(aperta", b"<< /A % commento\n 1 >>"):
            with self.assertRaises(Exception):
                firma_digitale._pdf_valore(rotto, 0)
        self.assertEqual(firma_digitale._pdf_valore(b"<< /A % commento\n 1 >>", 0, True)[0], {"A": 1})

    def test_pdf_marca_del_documento(self):
        pdf = aggiungi_firma_pdf(PDF_BASE, 5, firmatore_cades(self.vecchio, self.vk))
        self.assertEqual(apri(pdf, "x.pdf", ancore=self.ancore)["esito"], "non valida")      # scaduto
        marcato = aggiungi_firma_pdf(pdf, 6, firmatore_marca(self.tsa, self.tsa_key, self.quando), b"/ETSI.RFC3161")
        r = apri(marcato, "x.pdf", ancore=self.ancore)
        self.assertEqual(len(r["firme"]), 1)
        self.assertTrue(r["marche"][0]["valida"], r["marche"])
        self.assertTrue(r["firme"][0]["marca_temporale"]["esterna"])
        self.assertEqual(r["esito"], "valida", r["firme"][0]["motivi"])

    def test_senza_verifica_e_riga_di_comando(self):
        r = apri(aggiungi_firma_pdf(PDF_BASE, 5, firmatore_cades(self.cert, self.key)), "x.pdf", verifica=False)
        self.assertEqual((r["esito"], r["firme"][0]["firmatario"]), (None, "Mario Rossi"))
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / "doc.pdf").write_bytes(PDF)
            (tmp / "doc.pdf.p7s").write_bytes(p7s(PDF, self.cert, self.key))
            r = subprocess.run([sys.executable, str(CARTELLA / "firma.py"), "apri", str(tmp / "doc.pdf.p7s"),
                                "--documento", str(tmp / "doc.pdf"), "--senza-rete", "--senza-verifica"],
                               capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(r.returncode, 0, r.stderr)
            rapporto = json.loads(r.stdout.strip().splitlines()[-1])
            self.assertEqual((rapporto["formato"], rapporto["nome_contenuto"]), ("p7s", "doc.pdf"))
            r = subprocess.run([sys.executable, str(CARTELLA / "firma.py"), "apri", str(tmp / "doc.pdf.p7s"),
                                "--senza-rete"], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(r.returncode, 2)                          # .p7s senza documento: illeggibile


def crea_fixture(cartella: Path) -> None:
    """File per i test Node e per le prove dal vivo dei programmi (ente di prova fuori dagli elenchi ufficiali)."""
    cartella.mkdir(parents=True, exist_ok=True)
    ca, ca_key = ente()
    cert, key = titolare(ca, ca_key)
    der = p7m(PDF, cert, key)
    (cartella / "ente.pem").write_bytes(ca.public_bytes(serialization.Encoding.PEM))
    (cartella / "firmato.pdf.p7m").write_bytes(der)
    (cartella / "alterato.pdf.p7m").write_bytes(der.replace(b"/Catalog", b"/Catalgo"))
    (cartella / "documento.pdf").write_bytes(PDF)
    # formati della voce 122: firma staccata, buste con marca separata, PDF firmato dentro (marca di adesso)
    tsa, tsa_key = titolare(ca, ca_key, tsa=True, cn="Marca di Prova")
    token = token_marca(hashlib.sha256(der).digest(), tsa, tsa_key, ADESSO - timedelta(minutes=1))
    (cartella / "documento.pdf.p7s").write_bytes(p7s(PDF, cert, key))
    (cartella / "firmato.pdf.p7m.tsd").write_bytes(busta_tsd(der, token))
    (cartella / "firmato.pdf.m7m").write_bytes(busta_m7m(der, token))
    (cartella / "pades.pdf").write_bytes(aggiungi_firma_pdf(PDF_BASE, 5, firmatore_cades(cert, key)))


class RigaDiComandoEClient(unittest.TestCase):
    def test_busta_py_e_firma_py(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            crea_fixture(tmp / "fx")
            ancore = tmp / "ancore"
            ancore.mkdir()
            (ancore / "ente.pem").write_bytes((tmp / "fx" / "ente.pem").read_bytes())
            vecchio = {k: os.environ.get(k) for k in ("FIRMA_ANCORE_EXTRA", "FIRMA_CACHE_DIR", "FIRMA_PYTHON")}
            os.environ.update(FIRMA_ANCORE_EXTRA=str(ancore), FIRMA_CACHE_DIR=str(tmp / "cache"),
                              FIRMA_PYTHON=sys.executable)
            try:
                contenuto, nome, rapporto = busta.apri((tmp / "fx" / "firmato.pdf.p7m").read_bytes(),
                                                       "offerta.pdf.p7m", rete=False)
                self.assertEqual(contenuto, PDF)
                self.assertEqual(nome, "offerta.pdf")
                self.assertEqual(rapporto["esito"], "valida", rapporto)
                with self.assertRaises(busta.BustaIllegibile):
                    busta.apri(b"\x30\x82\x00\x10" + b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x02" + b"\x00" * 8,
                               "rotto.p7m", rete=False)
                r = subprocess.run([sys.executable, str(CARTELLA / "firma.py"), "controlla", str(tmp / "fx" / "documento.pdf")])
                self.assertEqual(r.returncode, 1)
            finally:
                for k, v in vecchio.items():
                    if v is None:
                        os.environ.pop(k, None)
                    else:
                        os.environ[k] = v

    def test_dove_si_cerca_il_motore(self):
        """FIRMA_DIR → <cartella dell'eseguibile>/shared/firma → cartella di busta.py; motore senza .venv né
        installa.bat = messaggio con cosa fare (nessuna installazione lanciata davvero)."""
        vecchio = {k: os.environ.get(k) for k in ("FIRMA_DIR", "FIRMA_PYTHON")}
        os.environ.pop("FIRMA_PYTHON", None)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                altrove = Path(tmp) / "motore"
                altrove.mkdir()
                os.environ["FIRMA_DIR"] = str(altrove)
                # cartella indicata ma senza firma.py: si passa alla successiva (qui quella di busta.py)
                self.assertEqual(busta.candidati_motore()[0], altrove.resolve())
                self.assertEqual(busta.cartella_motore(), CARTELLA)
                # con firma.py vince lei, anche per l'interprete; senza .venv e senza installa.bat niente
                # installazione automatica: il messaggio dice quale installa.bat lanciare
                (altrove / "firma.py").write_text("# finto")
                self.assertEqual(busta.cartella_motore(), altrove.resolve())
                self.assertTrue(str(busta.python_firma()).startswith(str(altrove.resolve())))
                with self.assertRaises(busta.FirmaNonInstallata) as e:
                    busta.apri(b"x", "a.pdf.p7m")
                self.assertIn(str(altrove.resolve() / "installa.bat"), str(e.exception))
                # da un eseguibile impacchettato si guarda accanto all'exe
                self.assertIn(Path(sys.executable).resolve().parent / "shared" / "firma", busta.candidati_motore())
        finally:
            for k, v in vecchio.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_ambiente_del_pc(self):
        """.venv-<NOMEPC> vince su .venv: con la cartella della suite condivisa fra due PC (OneDrive) il .venv
        dell'uno non parte sull'altro, e ognuno usa il suo senza toccare quello dell'altro."""
        vecchio = {k: os.environ.get(k) for k in ("FIRMA_DIR", "FIRMA_PYTHON", "COMPUTERNAME")}
        os.environ.pop("FIRMA_PYTHON", None)
        eseguibile = "Scripts/python.exe" if os.name == "nt" else "bin/python"
        try:
            with tempfile.TemporaryDirectory() as tmp:
                motore = Path(tmp).resolve()
                (motore / "firma.py").write_text("# finto")
                os.environ["FIRMA_DIR"] = str(motore)
                os.environ["COMPUTERNAME"] = "pc-prova"            # si confronta in maiuscolo, come %COMPUTERNAME%
                self.assertEqual(busta.nome_pc(), "PC-PROVA")
                # solo .venv (magari dell'altro PC): resta quello, come prima
                (motore / ".venv" / eseguibile).parent.mkdir(parents=True)
                (motore / ".venv" / eseguibile).write_text("")
                self.assertEqual(busta.python_firma(), motore / ".venv" / eseguibile)
                # l'ambiente di un altro PC non conta
                (motore / ".venv-ALTRO-PC" / eseguibile).parent.mkdir(parents=True)
                (motore / ".venv-ALTRO-PC" / eseguibile).write_text("")
                self.assertEqual(busta.python_firma(), motore / ".venv" / eseguibile)
                # quello di questo PC vince
                (motore / ".venv-PC-PROVA" / eseguibile).parent.mkdir(parents=True)
                (motore / ".venv-PC-PROVA" / eseguibile).write_text("")
                self.assertEqual(busta.python_firma(), motore / ".venv-PC-PROVA" / eseguibile)
                # FIRMA_PYTHON resta sopra tutto
                os.environ["FIRMA_PYTHON"] = "/altro/python"
                self.assertEqual(busta.python_firma(), Path("/altro/python"))
        finally:
            for k, v in vecchio.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


# Programmi di prova per SoloInternet, lanciati in un processo a parte (il limite sostituisce una funzione di
# socket per tutto il processo: nel processo dei test resterebbe attivo per gli altri).
# 1) un servizio HTTP su 127.0.0.1 (cioè un "servizio interno") chiamato con requests e con urllib;
_PROVA_SOLO_INTERNET = """
import http.server, json, socket, sys, threading, urllib.request
sys.path.insert(0, sys.argv[1])
import firma, requests
class Risponde(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"interno")
    def log_message(self, *a): pass
servizio = http.server.HTTPServer(("127.0.0.1", 0), Risponde)
threading.Thread(target=servizio.serve_forever, daemon=True).start()
firma._solo_internet()
esito = {}
for nome, chiama in (("requests", lambda u: requests.get(u, timeout=5).text),
                     ("urllib", lambda u: urllib.request.urlopen(u, timeout=5).read().decode())):
    for host in ("127.0.0.1", "localhost"):
        try:
            esito[nome + " " + host] = chiama("http://%s:%d/" % (host, servizio.server_port))
        except Exception as e:
            esito[nome + " " + host] = "rifiutato: " + type(e).__name__
# un indirizzo pubblico scritto in chiaro si risolve senza rete e deve restare
esito["pubblico"] = [r[4][0] for r in socket.getaddrinfo("93.184.216.34", 80, type=socket.SOCK_STREAM)]
print(json.dumps(esito))
"""
# 2) la verifica vera di una busta il cui certificato dice di scaricare la revoca da un indirizzo interno.
_PROVA_VERIFICA_CON_RETE = """
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import firma
firma._solo_internet()
import elenchi_fiduciari, firma_digitale
ente = elenchi_fiduciari.carica_certificato(Path(sys.argv[2]))
elenchi = elenchi_fiduciari.Elenchi([], aggiornato="prova", fonte="prova", extra=[ente])
r = firma_digitale.apri(Path(sys.argv[3]).read_bytes(), "contratto.pdf.p7m", rete=True, elenchi=elenchi)
print(json.dumps({"esito": r["esito"], "motivi": r["firme"][0]["motivi"]}))
"""


class NomeEBusteVuote(unittest.TestCase):
    """Revisione del 30/12/2026: nomi del contenuto che non sono nomi di file, busta senza firmatari."""

    def test_nome_del_contenuto_mai_punti_o_dispositivi(self):
        for nome, atteso in (("...p7m", "documento.pdf"), ("..p7m", "documento.pdf"), (". .p7m", "documento.pdf"),
                             ("CON.p7m", "_CON.pdf"), ("nul.pdf.p7m", "_nul.pdf"), ("LPT1.p7m", "_LPT1.pdf"),
                             ("contratto.pdf.p7m", "contratto.pdf"), ("console.pdf.p7m", "console.pdf")):
            self.assertEqual(firma_digitale.nome_contenuto(nome, PDF), atteso, nome)

    def test_busta_senza_firmatari_non_e_valida(self):
        vuota = cms.ContentInfo({"content_type": "signed_data", "content": cms.SignedData({
            "version": "v1", "digest_algorithms": [],
            "encap_content_info": {"content_type": "data", "content": PDF}, "signer_infos": []})}).dump()
        r = apri(vuota)
        self.assertEqual((r["firme"], r["esito"]), ([], "non valida"))
        self.assertIn("non contiene firmatari", r["riepilogo"])


class SoloInternet(unittest.TestCase):
    """FIRMA_SOLO_INTERNET (acceso anche se manca, dal 30/12/2026): il motore non si collega a indirizzi interni,
    anche se stanno scritti nei certificati del documento caricato. Si spegne solo con 0."""

    def test_quali_indirizzi_restano(self):
        import firma

        def risultati(*indirizzi):
            return [(2, 1, 6, "", (ip, 80)) for ip in indirizzi]

        interni = ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0",
                   "::1", "fe80::1%eth0", "fc00::1", "::ffff:127.0.0.1", "::ffff:192.168.1.10", "64:ff9b::a00:1",
                   "224.0.0.1", "non-un-indirizzo"]
        for ip in interni:
            self.assertEqual(firma._indirizzi_pubblici(risultati(ip)), [], ip)
        pubblici = ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "::ffff:8.8.8.8"]
        for ip in pubblici:
            self.assertEqual(len(firma._indirizzi_pubblici(risultati(ip))), 1, ip)
        # un nome che risponde con un indirizzo pubblico e uno interno: resta solo il pubblico
        misti = firma._indirizzi_pubblici(risultati("10.0.0.1", "8.8.8.8"))
        self.assertEqual([r[4][0] for r in misti], ["8.8.8.8"])

    def _lancia(self, programma: str, argomenti: list, valore: str | None) -> dict:
        ambiente = {k: v for k, v in os.environ.items() if k != "FIRMA_SOLO_INTERNET"}
        # niente proxy: la prova deve arrivare da sola al servizio su 127.0.0.1
        ambiente.update(NO_PROXY="*", no_proxy="*")
        if valore is not None:
            ambiente["FIRMA_SOLO_INTERNET"] = valore
        r = subprocess.run([sys.executable, "-c", programma, str(CARTELLA), *map(str, argomenti)],
                           capture_output=True, text=True, encoding="utf-8", env=ambiente, timeout=180)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout.strip().splitlines()[-1])

    def test_acceso_rifiuta_gli_indirizzi_interni(self):
        esito = self._lancia(_PROVA_SOLO_INTERNET, [], "1")
        for chiave in ("requests 127.0.0.1", "requests localhost", "urllib 127.0.0.1", "urllib localhost"):
            self.assertTrue(esito[chiave].startswith("rifiutato"), (chiave, esito[chiave]))
        self.assertEqual(esito["pubblico"], ["93.184.216.34"])

    def test_senza_variabile_e_acceso(self):
        # la suite in rete locale non imposta la variabile: prima restava spento e un .p7m caricato faceva
        # chiamare al server un indirizzo interno scritto nel certificato
        esito = self._lancia(_PROVA_SOLO_INTERNET, [], None)
        for chiave in ("requests 127.0.0.1", "requests localhost", "urllib 127.0.0.1", "urllib localhost"):
            self.assertTrue(esito[chiave].startswith("rifiutato"), (chiave, esito[chiave]))

    def test_spento_solo_se_lo_si_chiede(self):
        for valore in ("0", "off", "no"):
            esito = self._lancia(_PROVA_SOLO_INTERNET, [], valore)
            self.assertEqual(esito["requests 127.0.0.1"], "interno", valore)
            self.assertEqual(esito["urllib 127.0.0.1"], "interno", valore)

    def test_il_proxy_configurato_resta_raggiungibile(self):
        import firma
        import socket
        import urllib.request
        from unittest import mock
        originale = socket.getaddrinfo
        with mock.patch.dict(os.environ, {"FIRMA_SOLO_INTERNET": "1"}), \
                mock.patch.object(urllib.request, "getproxies",
                                  return_value={"http": "http://localhost:3128", "no": "*.interno"}):
            self.assertEqual(firma._host_dei_proxy(), {"localhost"})
            try:
                firma._solo_internet()
                # il nome del proxy si risolve anche se interno; un altro nome interno no
                self.assertTrue(socket.getaddrinfo("localhost", 3128, type=socket.SOCK_STREAM))
                with self.assertRaises(socket.gaierror):
                    socket.getaddrinfo("127.0.0.1", 80, type=socket.SOCK_STREAM)
            finally:
                socket.getaddrinfo = originale

    def test_revoca_su_un_indirizzo_interno_non_viene_chiamata(self):
        """La prova che conta: una busta vera, con nel certificato «la revoca si scarica da http://127.0.0.1:...».
        Spento, il motore la scarica (la firma risulta valida); acceso, quell'indirizzo non riceve NESSUNA
        chiamata e la revoca risulta non controllabile. Fallisce se un domani pyhanko scaricasse per un'altra via."""
        import http.server
        import threading

        ca, ca_key = ente()
        crl = (x509.CertificateRevocationListBuilder().issuer_name(ca.subject)
               .last_update(ADESSO - timedelta(hours=1)).next_update(ADESSO + timedelta(days=7))
               .sign(ca_key, hashes.SHA256())).public_bytes(serialization.Encoding.DER)
        chiamate = []

        class Revoche(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                chiamate.append(self.path)
                self.send_response(200)
                self.send_header("Content-Type", "application/pkix-crl")
                self.send_header("Content-Length", str(len(crl)))
                self.end_headers()
                self.wfile.write(crl)

            def log_message(self, *a):
                pass

        servizio = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Revoche)
        threading.Thread(target=servizio.serve_forever, daemon=True).start()
        try:
            cert, key = titolare(ca, ca_key, crl_url=f"http://127.0.0.1:{servizio.server_port}/ente.crl")
            with tempfile.TemporaryDirectory() as tmp:
                tmp = Path(tmp)
                (tmp / "ente.pem").write_bytes(ca.public_bytes(serialization.Encoding.PEM))
                (tmp / "contratto.pdf.p7m").write_bytes(p7m(PDF, cert, key))
                argomenti = [tmp / "ente.pem", tmp / "contratto.pdf.p7m"]
                spento = self._lancia(_PROVA_VERIFICA_CON_RETE, argomenti, "0")
                self.assertEqual(spento["esito"], "valida", spento)
                self.assertTrue(chiamate, "spento, la revoca andava scaricata dal servizio di prova")
                chiamate.clear()
                for valore in ("1", None):                     # None = variabile assente: acceso lo stesso
                    acceso = self._lancia(_PROVA_VERIFICA_CON_RETE, argomenti, valore)
                    self.assertEqual(chiamate, [], f"acceso ({valore}), l'indirizzo interno non doveva ricevere chiamate")
                    self.assertEqual(acceso["esito"], "da verificare", acceso)
                    self.assertIn("revoca", " ".join(acceso["motivi"]).lower())
        finally:
            servizio.shutdown()
            servizio.server_close()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "fixture":
        crea_fixture(Path(sys.argv[2]))
        print(json.dumps({"cartella": sys.argv[2]}))
        sys.exit(0)
    unittest.main(verbosity=1)
