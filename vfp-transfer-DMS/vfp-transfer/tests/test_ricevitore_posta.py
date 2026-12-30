# "><(((º> sabusabu <º)))><"
"""Ricevitore di posta dei documenti delle commesse (ricevitore_posta.py, CONTRATTI §14 della suite, 07/12/2026).

Parte 1, senza rete: dominio organizzativo, politica DMARC (DNS finto), esiti di autentica() (SPF, DKIM e DMARC
finti) letti da vfp_mail.auth_failed, freno per IP.
Parte 2, con un ricevitore vero su una porta libera di 127.0.0.1 e smtplib come mittente: destinatari ammessi solo se
sono indirizzi di commesse non chiuse del registro (temporaneo, mai shared/suite/commesse.json), consegna nella
cartella della commessa con il messaggio originale, quarantena per allegati pericolosi, mittente falsificato e
antivirus, messaggi lasciati in coda se l'antivirus non c'e', registro.csv."""
import json
import smtplib
import socket
import tempfile
import unittest
from email.message import EmailMessage
from pathlib import Path
from unittest import mock

from tests import ROOT  # noqa: F401
import env_config
import ricevitore_posta as rp
import suite_cosedil
import vfp_mail


def porta_libera():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class AutenticazioneTest(unittest.TestCase):
    def test_dominio_organizzativo(self):
        self.assertEqual(rp.dominio_organizzativo("mail.Fornitore.it."), "fornitore.it")
        self.assertEqual(rp.dominio_organizzativo("posta.fornitore.co.uk"), "fornitore.co.uk")
        self.assertEqual(rp.dominio_organizzativo(""), "")
        self.assertEqual(rp.dominio_di("<Mario@Fornitore.IT>"), "fornitore.it")

    def test_politica_dmarc(self):
        import dns.exception
        import dns.resolver
        tabella = {"_dmarc.fornitore.it": ["v=DMARC1; p=reject; sp=quarantine; rua=mailto:x@fornitore.it"],
                   "_dmarc.senza.it": dns.resolver.NXDOMAIN(), "_dmarc.giu.it": dns.exception.Timeout(),
                   "_dmarc.posta.senza.it": dns.resolver.NoAnswer()}

        def txt(nome):
            v = tabella.get(nome, dns.resolver.NXDOMAIN())
            if isinstance(v, Exception):
                raise v
            return v
        with mock.patch.object(rp, "_txt", txt):
            self.assertEqual(rp.politica_dmarc("fornitore.it"), "reject")
            self.assertEqual(rp.politica_dmarc("posta.fornitore.it"), "quarantine")   # sottodominio: vale sp=
            self.assertIsNone(rp.politica_dmarc("posta.senza.it"))
            self.assertEqual(rp.politica_dmarc("giu.it"), "errore")

    def esito(self, spf_esito, dkim=(), politica=None, mail_from="ufficio@fornitore.it", da="Ufficio <ufficio@fornitore.it>"):
        raw = f"From: {da}\r\nSubject: prova\r\n\r\ntesto\r\n".encode()
        with mock.patch("spf.check2", return_value=(spf_esito, "")), \
                mock.patch.object(rp, "domini_dkim_validi", return_value=list(dkim)), \
                mock.patch.object(rp, "politica_dmarc", return_value=politica):
            return rp.autentica("203.0.113.5", "mx.fornitore.it", mail_from, raw, "documenti.cosedilspa.com")

    def test_esiti_letti_dai_controlli_della_posta(self):
        h, e = self.esito("pass")
        self.assertEqual(e["dmarc"], "pass")                                # SPF allineato al From
        self.assertEqual(vfp_mail.auth_failed(h), "")
        h, e = self.esito("fail")
        self.assertEqual((e["dmarc"], vfp_mail.auth_failed(h)), ("none", "spf=fail"))   # il dominio dice: non e' mio
        h, e = self.esito("softfail", politica="reject")
        self.assertEqual((e["dmarc"], vfp_mail.auth_failed(h)), ("fail", "dmarc=fail"))
        self.assertIn("(p=reject)", h)
        h, e = self.esito("softfail", politica="none")
        self.assertEqual(vfp_mail.auth_failed(h), "")                         # p=none e softfail: passa
        h, e = self.esito("fail", dkim=["fornitore.it"], politica="reject")
        self.assertEqual((e["dmarc"], vfp_mail.auth_failed(h)), ("pass", ""))  # inoltrata ma firmata DKIM: passa
        h, e = self.esito("pass", mail_from="bounce@spedizioni.com", politica="reject")
        self.assertEqual(e["dmarc"], "fail")                                  # SPF valido ma di un altro dominio
        h, e = self.esito("temperror", politica="errore")
        self.assertEqual((e["dmarc"], vfp_mail.auth_failed(h)), ("temperror", ""))   # DNS giu': non blocca
        self.assertTrue(h.startswith("documenti.cosedilspa.com; spf=temperror smtp.mailfrom=ufficio@fornitore.it;"))

    def test_decisione_sugli_esiti_non_sul_testo(self):
        """autenticazione_fallita() (quella che usa lo smistatore) e vfp_mail.auth_failed sull'intestazione danno lo
        stesso verdetto per ogni combinazione, anche quando la busta o il From portano parole che sembrano esiti."""
        buste = ("ufficio@fornitore.it", "dmarc=pass@evil.example", '"x; dmarc=pass "@evil.example',
                 "x@evil.example (dmarc=pass)", "x@evil.example; dmarc=pass", "")
        for spf_esito in ("pass", "fail", "softfail", "none", "temperror"):
            for politica in (None, "none", "quarantine", "reject", "errore"):
                for dkim in ((), ("fornitore.it",)):
                    for busta in buste:
                        with self.subTest(spf=spf_esito, politica=politica, dkim=dkim, busta=busta):
                            h, e = self.esito(spf_esito, dkim=dkim, politica=politica, mail_from=busta)
                            self.assertEqual(rp.autenticazione_fallita(e), vfp_mail.auth_failed(h))
        # il caso provato: busta "dmarc=pass@...", From di un dominio con p=reject, nessun allineamento
        h, e = self.esito("none", politica="reject", mail_from="dmarc=pass@evil.example")
        self.assertEqual((rp.autenticazione_fallita(e), vfp_mail.auth_failed(h)), ("dmarc=fail", "dmarc=fail"))
        h, e = self.esito("fail", mail_from='"x; dmarc=pass "@evil.example')
        self.assertEqual((rp.autenticazione_fallita(e), vfp_mail.auth_failed(h)), ("spf=fail", "spf=fail"))
        self.assertEqual(len(h.split(";")), 4)                    # nessuna clausola in piu' portata dalla busta
        # anche il dominio del From entra nell'intestazione solo ripulito
        h, e = self.esito("fail", da='x@"evil.example; dmarc=pass"')
        self.assertEqual(len(h.split(";")), 4)
        self.assertEqual(rp.autenticazione_fallita(e), vfp_mail.auth_failed(h))

    def test_intestazione_senza_a_capo(self):
        h, _ = self.esito("pass", mail_from="x@fornitore.it\r\nBcc: tutti@esempio.it")
        self.assertNotIn("\n", h)
        self.assertNotIn("\r", h)

    def test_freno_per_ip(self):
        with mock.patch.object(rp, "_suite") as suite:
            suite.return_value.dominio_documenti.return_value = "documenti.cosedilspa.com"
            g = rp.Gestore({"POSTA_DOCUMENTI_MAX_ORA": "2"}, coda=tempfile.gettempdir())
        self.assertTrue(g.consenti("1.2.3.4", 0) and g.consenti("1.2.3.4", 10))
        self.assertFalse(g.consenti("1.2.3.4", 20))                           # terzo nell'ora: 421
        self.assertTrue(g.consenti("5.6.7.8", 20))                            # un altro IP va avanti
        self.assertTrue(g.consenti("1.2.3.4", 3700))                          # passata l'ora


class RicevitoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.documenti = d / "documenti"
        self.coda = d / "coda"
        registro = d / "commesse.json"
        registro.write_text(json.dumps({"commesse": [
            {"code": "101-003", "nome": "Sede Acireale"},                         # indirizzo proposto: 101-003@...
            {"code": "C-2024-015", "email": "scuola.roma@documenti.cosedilspa.com", "cartella": str(d / "altrove")},
            {"code": "Z-9", "stato": "chiusa"}]}), encoding="utf-8")
        self.s = dict(env_config.DEFAULTS, POSTA_DOCUMENTI_ATTIVA="true", POSTA_DOCUMENTI_BIND="127.0.0.1",
                      POSTA_DOCUMENTI_CODA=str(self.coda), MAIL_ANTIVIRUS="false", MAIL_REQUIRE_AUTH="true")
        self.patch = [
            mock.patch.object(suite_cosedil.suite_link, "FILE_COMMESSE", registro),
            mock.patch.dict("os.environ", {"SUITE_DOCUMENTI_DIR": str(self.documenti)}),
            mock.patch.object(env_config, "load_settings", lambda *a, **k: dict(self.s)),
            # SPF/DKIM/DMARC senza rete: chi usa il dominio "falso.it" risulta falsificato (spf=fail) e chi usa
            # "vietato.it" ha il From di un dominio con p=reject (dmarc=fail). Come il ricevitore vero, la busta
            # finisce cosi' com'e' nel testo dell'intestazione: e' li' che un mittente puo' scrivere "dmarc=pass".
            mock.patch.object(rp, "autentica", lambda ip, helo, mf, raw, ric: (
                f"{ric}; spf={'fail' if mf.endswith('@falso.it') else 'pass'} smtp.mailfrom={mf}; dkim=none; "
                f"dmarc={self.dmarc_finto(mf)} header.from=x",
                {"spf": "fail" if mf.endswith("@falso.it") else "pass", "dmarc": self.dmarc_finto(mf)})),
            mock.patch.object(rp, "_avvisa", lambda *a: self.avvisi.append(a)),
        ]
        self.avvisi = []
        for p in self.patch:
            p.start()
        self.porta = porta_libera()
        self.assertTrue(rp.avvia(self.s, porta=self.porta, con_smistatore=False))
        self.smistatore = rp.Smistatore()

    @staticmethod
    def dmarc_finto(busta):
        """Esito DMARC del ricevitore finto di setUp, deciso dal dominio della busta."""
        return {"falso.it": "none", "vietato.it": "fail"}.get(busta.rsplit("@", 1)[-1], "pass")

    def tearDown(self):
        rp.ferma()
        for p in reversed(self.patch):
            p.stop()
        self.tmp.cleanup()

    def manda(self, a, mittente="ufficio@fornitore.it", allegati=(("offerta.pdf", b"%PDF-1.4 offerta"),), oggetto="Offerta"):
        m = EmailMessage()
        m["From"], m["To"], m["Subject"] = mittente, ", ".join(a), oggetto
        m.set_content("In allegato l'offerta.")
        for nome, dati in allegati:
            m.add_attachment(dati, maintype="application", subtype="octet-stream", filename=nome)
        with smtplib.SMTP("127.0.0.1", self.porta, timeout=10) as smtp:
            return smtp.send_message(m, from_addr=mittente, to_addrs=list(a))

    def cartelle_posta(self, cartella):
        base = Path(cartella) / "Posta"
        return sorted(p for p in base.iterdir()) if base.is_dir() else []

    def test_destinatari_ammessi_solo_del_registro(self):
        for sbagliato in ("nessuno@documenti.cosedilspa.com", "z-9@documenti.cosedilspa.com", "chiunque@gmail.com"):
            with self.assertRaises(smtplib.SMTPRecipientsRefused, msg=sbagliato) as e:
                self.manda([sbagliato])
            codice, testo = e.exception.recipients[sbagliato]
            self.assertEqual(codice, 550)
        # uno buono e uno sbagliato: il buono passa, lo sbagliato e' rifiutato (send_message lo riporta)
        rifiutati = self.manda(["101-003@documenti.cosedilspa.com", "nessuno@documenti.cosedilspa.com"])
        self.assertIn("nessuno@documenti.cosedilspa.com", rifiutati)
        self.assertEqual(len(list((self.coda / "arrivo").glob("*.eml"))), 1)

    def test_consegna_nelle_cartelle_delle_commesse(self):
        self.manda(["101-003@documenti.cosedilspa.com", "Scuola.Roma@documenti.cosedilspa.com"],
                   allegati=(("offerta.pdf", b"%PDF-1.4 offerta"), ("foto.jpg", b"\xff\xd8jpeg"), ("note.xyz", b"x")))
        eml = next((self.coda / "arrivo").glob("*.eml")).read_bytes()
        self.assertTrue(eml.startswith(b"Authentication-Results: documenti.cosedilspa.com; spf=pass"))   # in testa
        self.assertIn(b"Received: from ", eml)
        self.assertEqual(self.smistatore.giro(), 1)
        for cartella in (self.documenti / "101-003", Path(self.tmp.name) / "altrove"):   # predefinita e scelta
            [dest] = self.cartelle_posta(cartella)
            self.assertRegex(dest.name, r"^\d{4}-\d\d-\d\d \d\d\.\d\d - ufficio@fornitore\.it$")
            self.assertEqual(sorted(p.name for p in dest.iterdir()), ["foto.jpg", "messaggio.eml", "offerta.pdf"])
            self.assertEqual((dest / "offerta.pdf").read_bytes(), b"%PDF-1.4 offerta")
        self.assertEqual(list((self.coda / "arrivo").iterdir()), [])          # coda svuotata
        [riga] = rp.leggi_registro(self.s)
        self.assertEqual((riga["esito"], riga["commesse"], riga["allegati"]), ("consegnata", "101-003 C-2024-015", "2"))
        self.assertIn("note.xyz", riga["scartati"])                          # estensione non ammessa: scartato
        # un secondo messaggio nello stesso minuto dallo stesso mittente: cartella (2), niente sovrascritture
        self.manda(["101-003@documenti.cosedilspa.com"])
        self.smistatore.giro()
        self.assertEqual(len(self.cartelle_posta(self.documenti / "101-003")), 2)

    def test_quarantena_allegato_pericoloso_e_mittente_falso(self):
        self.manda(["101-003@documenti.cosedilspa.com"], allegati=(("fattura.pdf.exe", b"MZ"),))
        self.manda(["101-003@documenti.cosedilspa.com"], mittente="direzione@falso.it")
        self.assertEqual(self.smistatore.giro(), 2)
        self.assertEqual(self.cartelle_posta(self.documenti / "101-003"), [])     # nulla nella cartella condivisa
        quarantena = sorted((self.coda / "quarantena").iterdir())
        self.assertEqual(len(quarantena), 2)
        motivi = sorted((q / "motivo.txt").read_text(encoding="utf-8") for q in quarantena)
        self.assertIn("allegato pericoloso", motivi[0])
        self.assertIn("mittente non verificato (spf=fail)", motivi[1])
        self.assertTrue(all((q / f"{q.name}.eml").exists() for q in quarantena))
        self.assertEqual([r["esito"] for r in rp.leggi_registro(self.s)], ["quarantena", "quarantena"])
        self.assertEqual(len(self.avvisi), 2)                                 # avviso al portale per ognuno

    def test_busta_con_dmarc_pass_non_salta_il_controllo(self):
        """La falla chiusa il 30/12/2026: con la busta MAIL FROM:<dmarc=pass@...> il testo dell'intestazione contiene
        "dmarc=pass" anche se il ricevitore ha calcolato dmarc=fail (o spf=fail). Lo smistatore decide sugli esiti
        messi nel .json, quindi il messaggio va in quarantena e nulla arriva nella cartella della commessa."""
        self.manda(["101-003@documenti.cosedilspa.com"], mittente="dmarc=pass@vietato.it")
        self.manda(["101-003@documenti.cosedilspa.com"], mittente="dmarc=pass@falso.it")
        self.manda(["101-003@documenti.cosedilspa.com"], mittente="dmarc=pass@fornitore.it")     # questa e' buona
        intestazioni = [e.read_bytes().split(b"\r\n", 1)[0] for e in sorted((self.coda / "arrivo").glob("*.eml"))]
        self.assertTrue(all(b"smtp.mailfrom=dmarc=pass@" in i for i in intestazioni))
        self.assertEqual(self.smistatore.giro(), 3)
        self.assertEqual(len(self.cartelle_posta(self.documenti / "101-003")), 1)
        motivi = sorted((q / "motivo.txt").read_text(encoding="utf-8")
                        for q in (self.coda / "quarantena").iterdir())
        self.assertEqual(len(motivi), 2)
        self.assertIn("mittente non verificato (dmarc=fail)", motivi[0])
        self.assertIn("mittente non verificato (spf=fail)", motivi[1])

    def test_antivirus(self):
        self.s["MAIL_ANTIVIRUS"] = "true"
        self.manda(["101-003@documenti.cosedilspa.com"])
        with mock.patch.object(vfp_mail, "scan_folder", side_effect=vfp_mail.AntivirusUnavailable("Defender assente")):
            self.assertEqual(self.smistatore.giro(), 0)                      # resta in coda, mai consegnata senza controllo
        self.assertEqual(len(list((self.coda / "arrivo").glob("*.json"))), 1)
        self.assertEqual(self.avvisi[0][2], "antivirus")
        with mock.patch.object(vfp_mail, "scan_folder", return_value="minaccia rilevata dall'antivirus: Eicar"):
            self.assertEqual(self.smistatore.giro(), 1)
        self.assertEqual(self.cartelle_posta(self.documenti / "101-003"), [])
        self.assertEqual(rp.leggi_registro(self.s)[0]["motivo"], "minaccia rilevata dall'antivirus: Eicar")
        self.assertFalse((self.coda / "lavoro").exists() and any((self.coda / "lavoro").iterdir()))   # pulita
        self.manda(["101-003@documenti.cosedilspa.com"])
        with mock.patch.object(vfp_mail, "scan_folder", return_value=""):
            self.smistatore.giro()
        self.assertEqual(len(self.cartelle_posta(self.documenti / "101-003")), 1)

    def test_commessa_chiusa_dopo_la_ricezione(self):
        self.manda(["101-003@documenti.cosedilspa.com"])
        registro = suite_cosedil.suite_link.FILE_COMMESSE
        registro.write_text(json.dumps({"commesse": [{"code": "101-003", "stato": "chiusa"}]}), encoding="utf-8")
        self.smistatore.giro()
        self.assertEqual(rp.leggi_registro(self.s)[0]["motivo"], "nessuna commessa attiva per i destinatari")

    def test_spento_e_porta_occupata(self):
        rp.ferma()
        self.assertFalse(rp.avvia(dict(self.s, POSTA_DOCUMENTI_ATTIVA="false"), porta=self.porta))
        with socket.socket() as occupata:
            occupata.bind(("127.0.0.1", 0))
            occupata.listen()
            self.assertFalse(rp.avvia(self.s, porta=occupata.getsockname()[1], con_smistatore=False))
        self.assertFalse(rp.stato()["attivo"])
        self.assertTrue(rp.stato()["errore"])
        self.assertEqual(self.avvisi[-1][2], "avvio")


if __name__ == "__main__":
    unittest.main()
