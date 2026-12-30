# "><(((º> sabusabu <º)))><"
"""
Ricevitore di posta dei documenti delle commesse (CONTRATTI §14 della suite, scelte dell'utente del 07/12/2026).

Ogni commessa del registro della suite ha un indirizzo dell'azienda, es. 101-003@documenti.cosedilspa.com: il
sottodominio ha il record MX verso il server della suite e la posta arriva qui, senza caselle presso un fornitore.
Chi scrive all'indirizzo (fornitori, enti, colleghi) fa finire gli allegati nella cartella dei documenti della
commessa (shared/suite: cartella_commessa), condivisa in rete per lo scambio interno.

Due parti, nello stesso processo di VFP Transfer (thread avviati da vfp_gui.main con POSTA_DOCUMENTI_ATTIVA=true):
  1. Ricevitore SMTP (aiosmtpd) sulla porta POSTA_DOCUMENTI_PORTA (25): solo ricezione, niente inoltro, niente login.
     Accetta un destinatario solo se e' l'indirizzo di una commessa non chiusa del registro (gli altri: 550 subito,
     cosi' non si accumula posta per indirizzi inventati); limiti di dimensione (MAIL_MAX_MB), di destinatari e di
     messaggi per IP all'ora. Calcola lui SPF, DKIM e DMARC (qui non c'e' un provider che lo faccia), li scrive in
     testa al messaggio in Authentication-Results, lo mette nella coda su disco e risponde 250.
  2. Smistatore: prende i messaggi dalla coda e li controlla come la posta di VFP (vfp_mail: allegati pericolosi,
     mittente falsificato secondo SPF/DMARC con MAIL_REQUIRE_AUTH, antivirus con MAIL_ANTIVIRUS); poi salva allegati
     e messaggio originale in <cartella della commessa>/Posta/<data ora> - <mittente>/. Quello che non passa va in
     quarantena con un avviso al portale. Ogni messaggio finisce in una riga di registro.csv.

Coda e quarantena (POSTA_DOCUMENTI_CODA, predefinita posta_documenti/ nella cartella del programma) NON stanno nella
cartella condivisa: un allegato non ancora controllato non deve mai essere visibile ai colleghi dalla rete.
Scelta dell'utente (4a): puo' scrivere chiunque; i controlli sul mittente servono a fermare le falsificazioni.

Dipendenze (requirements.txt, puro Python): aiosmtpd (protocollo SMTP), dnspython, pyspf, dkimpy. La libreria
standard non ha piu' un server SMTP (smtpd tolto in Python 3.12) ne' DNS e RSA per SPF/DKIM.
"""
import asyncio
import csv
import email
import json
import logging
import os
import re
import secrets
import shutil
import ssl
import threading
import time
from collections import defaultdict, deque
from datetime import datetime
from email import policy
from email.utils import formatdate, getaddresses, parseaddr
from pathlib import Path

import env_config
import vfp_mail

log = logging.getLogger("ricevitore_posta")

MAX_DESTINATARI = 20            # destinatari per messaggio: oltre, 452 (il mittente li rimanda a gruppi)
INTERVALLO_SMISTAMENTO = 15     # secondi fra un giro dello smistatore e il successivo
TIMEOUT_DNS = 5                 # secondi per ogni interrogazione DNS di SPF/DKIM/DMARC
# suffissi pubblici a due livelli piu' comuni: senza la Public Suffix List l'allineamento DMARC usa gli ultimi due
# livelli del dominio, tre per questi (fornitore.co.uk, non co.uk)
_SUFFISSI_DOPPI = {"co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "co.jp", "com.br", "co.nz", "com.cn",
                   "co.za", "com.tr", "com.mx", "co.in"}
_CONTROLLO = re.compile(r"[\x00-\x1f\x7f]")
# Caratteri che un indirizzo o un dominio possono avere quando vengono scritti dentro Authentication-Results: tutto il
# resto (spazi, ';', parentesi, virgolette, due punti...) e' sintassi dell'intestazione e non deve arrivarci.
_FUORI_INDIRIZZO = re.compile(r"[^A-Za-z0-9.!#$%&'*+/=?^_`{|}~@-]")
CAMPI_REGISTRO = ["data", "id", "ip", "mittente", "destinatari", "commesse", "oggetto", "allegati", "scartati",
                  "esito", "motivo"]


def _suite():
    """shared/suite/suite_link tramite l'adattatore di VFP Transfer (registro delle commesse, cartelle, indirizzi)."""
    import suite_cosedil
    return suite_cosedil.suite_link


def cartella_coda(s):
    """Coda, quarantena e registro del ricevitore (POSTA_DOCUMENTI_CODA): fuori dalla cartella condivisa."""
    return env_config.resolve_path(s.get("POSTA_DOCUMENTI_CODA") or "posta_documenti")


def _intero(s, chiave, predefinito):
    try:
        return max(1, int(s.get(chiave) or predefinito))
    except ValueError:
        return predefinito


def _pulito(testo, n=200):
    """Testo che finisce in un'intestazione o nel registro: niente a capo (intestazioni inventate) ne' lunghezze folli."""
    return _CONTROLLO.sub(" ", str(testo or ""))[:n]


def _per_intestazione(testo, n=254):
    """Indirizzo della busta o dominio del From da scrivere dentro Authentication-Results.

    Sono parti che sceglie il mittente: una busta come MAIL FROM:<"x; dmarc=pass "@dominio.falso> aggiungerebbe
    all'intestazione una clausola che sembra un esito. Qui ogni carattere che non puo' stare in un indirizzo semplice
    diventa '_', cosi' il valore resta una parola sola attaccata a "smtp.mailfrom=" o "header.from="."""
    return _FUORI_INDIRIZZO.sub("_", _pulito(testo, n))


def autenticazione_fallita(esiti):
    """"dmarc=fail" o "spf=fail" se gli esiti calcolati da autentica() dicono che il mittente e' falsificato, '' se no.

    E' la stessa regola di vfp_mail.auth_failed (DMARC fallito blocca; SPF fallito blocca se DMARC non e' passato; il
    resto, DNS che non risponde compreso, non blocca), ma applicata ai valori che il ricevitore ha messo da parte nel
    .json della coda (meta["autenticazione"]) e non al testo dell'intestazione, dove compaiono anche parole scelte
    dal mittente."""
    dmarc = str(esiti.get("dmarc") or "").lower()
    if dmarc == "fail":
        return "dmarc=fail"
    if dmarc != "pass" and str(esiti.get("spf") or "").lower() == "fail":
        return "spf=fail"
    return ""


# --------------------------------------------------------------------------- SPF, DKIM, DMARC

def dominio_organizzativo(dominio):
    """Dominio 'organizzativo' per l'allineamento DMARC rilassato (RFC 7489 §3.2): ultimi due livelli, tre per
    co.uk e simili. Approssimazione senza la Public Suffix List, sufficiente per i domini italiani ed europei."""
    parti = [p for p in str(dominio or "").lower().strip(".").split(".") if p]
    n = 3 if len(parti) >= 3 and ".".join(parti[-2:]) in _SUFFISSI_DOPPI else 2
    return ".".join(parti[-n:])


def dominio_di(indirizzo):
    """Dominio di un indirizzo email ('' se manca la @)."""
    a = str(indirizzo or "").strip().strip("<>")
    return a.rsplit("@", 1)[1].lower().strip(".") if "@" in a else ""


def _txt(nome):
    """Record TXT di un nome DNS (stringhe gia' unite). Solleva le eccezioni di dnspython."""
    import dns.resolver
    risposta = dns.resolver.resolve(nome, "TXT", lifetime=TIMEOUT_DNS)
    return [b"".join(r.strings).decode("utf-8", "replace") for r in risposta]


def politica_dmarc(dominio):
    """Politica DMARC pubblicata dal dominio del mittente: 'none' | 'quarantine' | 'reject', None se non ne ha,
    'errore' se il DNS non risponde. Si cerca sul dominio e poi sul dominio organizzativo (RFC 7489 §6.6.3); per un
    sottodominio vale il tag sp= se c'e'."""
    import dns.exception
    import dns.resolver
    for d in dict.fromkeys([dominio, dominio_organizzativo(dominio)]):
        if not d:
            continue
        try:
            record = [t for t in _txt(f"_dmarc.{d}") if t.replace(" ", "").lower().startswith("v=dmarc1")]
        except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
            continue
        except dns.exception.DNSException:
            return "errore"
        if record:
            tag = {}
            for pezzo in record[0].split(";"):
                k, _, v = pezzo.partition("=")
                tag[k.strip().lower()] = v.strip().lower()
            p = tag.get("sp") if d != dominio and tag.get("sp") else tag.get("p")
            return p if p in ("none", "quarantine", "reject") else "none"
    return None


def domini_dkim_validi(raw):
    """Domini (d=) delle firme DKIM valide del messaggio; [] se non ce ne sono o non si possono verificare."""
    import dkim
    testa = re.split(rb"\r?\n\r?\n", raw, maxsplit=1)[0]
    firme = len(re.findall(rb"(?im)^dkim-signature\s*:", testa))
    validi = []
    for i in range(min(firme, 5)):              # al massimo 5 firme: ognuna costa un'interrogazione DNS
        try:
            d = dkim.DKIM(raw, timeout=TIMEOUT_DNS)
            if d.verify(idx=i) and d.domain:
                validi.append(d.domain.decode("ascii", "replace").lower())
        except Exception as e:                  # firma rotta, chiave assente, DNS giu': quella firma non vale
            log.debug("DKIM %s non verificata: %s", i, e)
    return validi


def autentica(ip, helo, mail_from, raw, ricevente):
    """(intestazione Authentication-Results, esiti) calcolati dal ricevitore sul messaggio cosi' come arriva.

    SPF sull'IP di chi si collega e sul dominio del MAIL FROM (o dell'HELO); DKIM sulle firme del messaggio; DMARC =
    pass se SPF o DKIM passano con un dominio allineato a quello del From. Senza allineamento: 'fail' solo se il
    dominio del From pubblica p=quarantine o p=reject, altrimenti 'none' e decide SPF da solo (spf=fail = il dominio
    dichiara che quel server non e' suo). Un DNS che non risponde da' temperror e non blocca il messaggio.
    L'intestazione serve a chi apre il messaggio (e usa le parole di vfp_mail.auth_failed: dmarc=pass, dmarc=fail,
    spf=fail); lo smistatore decide sugli esiti, con autenticazione_fallita(). L'indirizzo della busta e il dominio
    del From, scelti dal mittente, ci entrano solo passati da _per_intestazione()."""
    import spf
    try:
        testa = email.message_from_bytes(re.split(rb"\r?\n\r?\n", raw, maxsplit=1)[0] + b"\r\n\r\n",
                                         policy=policy.compat32)
        dominio_from = dominio_di(parseaddr(str(testa.get("From") or ""))[1])
    except Exception:
        dominio_from = ""
    helo = _pulito(helo, 255) or "sconosciuto"
    dominio_mf = dominio_di(mail_from) or helo.lower()
    try:
        esito_spf, _ = spf.check2(i=ip, s=mail_from or f"postmaster@{helo}", h=helo, timeout=TIMEOUT_DNS * 2)
    except Exception as e:                       # indirizzo strano, DNS giu': non verificabile, non falsificato
        log.debug("SPF non calcolato: %s", e)
        esito_spf = "temperror"
    dkim_ok = domini_dkim_validi(raw)
    org_from = dominio_organizzativo(dominio_from)
    allineato = bool(dominio_from) and (
        (esito_spf == "pass" and dominio_organizzativo(dominio_mf) == org_from)
        or any(dominio_organizzativo(d) == org_from for d in dkim_ok))
    politica = politica_dmarc(dominio_from) if dominio_from else None
    if allineato:
        esito_dmarc = "pass"
    elif politica == "errore":
        esito_dmarc = "temperror"
    elif politica in ("quarantine", "reject"):
        esito_dmarc = "fail"
    else:
        esito_dmarc = "none"
    firme = re.search(rb"(?im)^dkim-signature\s*:", raw[:65536]) is not None
    esito_dkim = f"pass header.d={dkim_ok[0]}" if dkim_ok else ("fail" if firme else "none")
    nota = f" (p={politica})" if politica not in (None, "errore") else ""
    intestazione = (f"{ricevente}; spf={esito_spf} smtp.mailfrom={_per_intestazione(mail_from) or '<>'}; "
                    f"dkim={esito_dkim}; dmarc={esito_dmarc}{nota} "
                    f"header.from={_per_intestazione(dominio_from, 255) or 'sconosciuto'}")
    return intestazione, {"spf": esito_spf, "dkim": dkim_ok, "dmarc": esito_dmarc, "politica": politica,
                          "dominio_from": dominio_from}


# --------------------------------------------------------------------------- ricevitore SMTP

class Gestore:
    """Gestore aiosmtpd: decide i destinatari ammessi, frena chi manda troppo, calcola l'autenticazione e mette il
    messaggio nella coda su disco. Le chiamate a DNS e disco girano fuori dal ciclo asyncio (run_in_executor)."""

    def __init__(self, s, coda=None):
        self.s = s
        self.coda = Path(coda) if coda else cartella_coda(s)
        self.dominio = _suite().dominio_documenti()
        self.max_ora = _intero(s, "POSTA_DOCUMENTI_MAX_ORA", 200)
        self._per_ip = defaultdict(deque)        # IP -> istanti dei MAIL FROM dell'ultima ora
        self._lock = threading.Lock()

    def consenti(self, ip, adesso=None):
        """False se l'IP ha gia' mandato max_ora messaggi nell'ultima ora (risposta 421: il mittente riprova)."""
        adesso = time.monotonic() if adesso is None else adesso
        with self._lock:
            q = self._per_ip[ip]
            while q and adesso - q[0] > 3600:
                q.popleft()
            if len(q) >= self.max_ora:
                return False
            q.append(adesso)
            if len(self._per_ip) > 10000:        # tabella mai infinita: si tengono solo gli IP ancora attivi
                for k in [k for k, v in self._per_ip.items() if not v]:
                    del self._per_ip[k]
            return True

    async def handle_MAIL(self, server, session, envelope, address, mail_options):
        ip = session.peer[0] if session.peer else "?"
        if not self.consenti(ip):
            log.warning("Ricevitore: troppi messaggi da %s nell'ultima ora", ip)
            return "421 4.7.0 Troppi messaggi da questo indirizzo: riprovare piu' tardi"
        envelope.mail_from = address
        envelope.mail_options.extend(mail_options)
        return "250 OK"

    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):
        a = str(address or "").strip().lower()
        if not a.endswith("@" + self.dominio):
            return "550 5.7.1 Inoltro non ammesso"
        if len(envelope.rcpt_tos) >= MAX_DESTINATARI:
            return "452 4.5.3 Troppi destinatari"
        commessa = await asyncio.get_running_loop().run_in_executor(None, _suite().commessa_per_email, a)
        if commessa is None:
            return "550 5.1.1 Indirizzo sconosciuto"
        envelope.rcpt_tos.append(a)
        return "250 OK"

    async def handle_DATA(self, server, session, envelope):
        raw = envelope.original_content if envelope.original_content is not None else envelope.content
        if isinstance(raw, str):
            raw = raw.encode("utf-8", "surrogateescape")
        try:
            ident = await asyncio.get_running_loop().run_in_executor(
                None, self.accoda, session.peer[0] if session.peer else "?", session.host_name or "",
                envelope.mail_from or "", list(envelope.rcpt_tos), raw, bool(session.ssl))
        except Exception:
            log.exception("Ricevitore: messaggio non messo in coda")
            return "451 4.3.0 Errore temporaneo: riprovare"
        return f"250 2.0.0 Ricevuto {ident}"

    def accoda(self, ip, helo, mail_from, destinatari, raw, tls=False):
        """Mette il messaggio in coda (arrivo/<id>.eml + <id>.json, il .json per ultimo: lo smistatore prende solo i
        messaggi completi) con Authentication-Results e Received in testa. Ritorna l'id."""
        intestazione, esiti = autentica(ip, helo, mail_from, raw, self.dominio)
        ident = f"{datetime.now():%Y%m%d-%H%M%S}-{secrets.token_hex(4)}"
        ricevuto = (f"Received: from {_pulito(helo, 255) or 'sconosciuto'} ([{_pulito(ip, 64)}]) by {self.dominio} "
                    f"with {'ESMTPS' if tls else 'ESMTP'} id {ident}; {formatdate(localtime=True)}")
        dati = f"Authentication-Results: {intestazione}\r\n{ricevuto}\r\n".encode("utf-8") + raw
        arrivo = self.coda / "arrivo"
        arrivo.mkdir(parents=True, exist_ok=True)
        _scrivi(arrivo / f"{ident}.eml", dati)
        meta = {"id": ident, "ricevuto": datetime.now().isoformat(timespec="seconds"), "ip": ip,
                "helo": _pulito(helo, 255), "mail_from": _pulito(mail_from, 254), "destinatari": destinatari,
                "tls": tls, "byte": len(raw), "autenticazione": esiti}
        _scrivi(arrivo / f"{ident}.json", json.dumps(meta, ensure_ascii=False, indent=1).encode("utf-8"))
        log.info("Ricevitore: %s da %s (%s) per %s, spf=%s dmarc=%s", ident, mail_from or "<>", ip,
                 ", ".join(destinatari), esiti["spf"], esiti["dmarc"])
        return ident


def _scrivi(percorso, dati):
    tmp = percorso.with_name(percorso.name + ".tmp")
    tmp.write_bytes(dati)
    os.replace(tmp, percorso)


# --------------------------------------------------------------------------- smistatore

class Smistatore:
    """Dalla coda alle cartelle delle commesse, con i controlli della posta di VFP Transfer."""

    def __init__(self, coda=None):
        self._coda = Path(coda) if coda else None
        self._avvisato_antivirus = False

    def coda(self, s):
        return self._coda or cartella_coda(s)

    def giro(self):
        """Elabora i messaggi completi in coda; ritorna quanti. Antivirus non disponibile: i messaggi restano in coda
        (mai consegnati senza controllo) e si riprova al giro dopo."""
        s = env_config.load_settings()
        fatti = 0
        for meta_path in sorted((self.coda(s) / "arrivo").glob("*.json")):
            try:
                self.elabora(s, meta_path)
                fatti += 1
            except vfp_mail.AntivirusUnavailable as e:
                if not self._avvisato_antivirus:
                    log.error("Posta delle commesse ferma in coda: %s", e)
                    _avvisa("Posta delle commesse ferma: antivirus non disponibile", str(e), "antivirus")
                    self._avvisato_antivirus = True
                break
            except Exception as e:
                log.exception("Posta delle commesse: errore su %s", meta_path.name)
                self._quarantena(s, meta_path, {}, f"errore di elaborazione: {e}")
        else:
            self._avvisato_antivirus = False
        return fatti

    def elabora(self, s, meta_path):
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        eml = meta_path.with_suffix(".eml")
        raw = eml.read_bytes()
        msg = email.message_from_bytes(raw, policy=policy.default)
        consentite, salta_inline = vfp_mail._filters(s)
        scartati = []
        allegati = vfp_mail.extract_attachments(msg, False, salta_inline, consentite, scartati)
        info = {"mittente": _mittente(msg, meta), "oggetto": _pulito(msg.get("Subject"), 300),
                "allegati": len(allegati), "scartati": scartati}
        motivo = self._controlla(s, msg, raw, scartati, meta)
        if not motivo and allegati and env_config.as_bool(s.get("MAIL_ANTIVIRUS")):
            motivo = self._antivirus(meta_path, allegati)
        if motivo:
            return self._quarantena(s, meta_path, info, motivo)
        suite = _suite()
        commesse = {}
        for a in meta.get("destinatari") or []:
            c = suite.commessa_per_email(a)
            if c:
                commesse[c["code"]] = c
        if not commesse:     # commessa chiusa o indirizzo cambiato fra la ricezione e lo smistamento
            return self._quarantena(s, meta_path, info, "nessuna commessa attiva per i destinatari")
        quando = datetime.fromisoformat(meta.get("ricevuto") or datetime.now().isoformat())
        for c in commesse.values():
            dest = _cartella_messaggio(suite.cartella_commessa(c), quando, info["mittente"])
            usati = set()
            for a in allegati:
                usati.add(a.name.casefold())
                (dest / a.name).write_bytes(a.data)
            # il messaggio originale accanto agli allegati: testo, mittente e data si leggono aprendolo (Outlook);
            # .eml non e' fra i formati della pagina Moduli, quindi non ne sporca l'elenco
            (dest / vfp_mail._unique("messaggio.eml", usati)).write_bytes(raw)
        _registra(self.coda(s), meta, info, list(commesse), "consegnata", "")
        log.info("Posta delle commesse: %s consegnata a %s (%s allegati)", meta["id"], ", ".join(commesse), len(allegati))
        _togli(meta_path, eml)
        return "consegnata"

    def _controlla(self, s, msg, raw, scartati, meta):
        """Motivo per la quarantena oppure '' (stesse regole di vfp_mail.screen, senza l'elenco dei mittenti
        autorizzati: per gli indirizzi delle commesse puo' scrivere chiunque, scelta 4a). meta e' il .json della coda
        scritto da Gestore.accoda(): porta gli esiti SPF/DMARC calcolati alla ricezione."""
        massimo = vfp_mail._max_mb(s)
        if len(raw) > massimo * 1024 * 1024:
            return f"email di {len(raw) / 1048576:.1f} MB, oltre il limite di {massimo} MB"
        pericolosi = [n for n, perche in scartati if perche == "pericoloso"]
        if pericolosi:
            return "allegato pericoloso: " + ", ".join(pericolosi[:5])
        if env_config.as_bool(s.get("MAIL_REQUIRE_AUTH")):
            # Si decide sugli esiti che il ricevitore ha calcolato e messo nel .json, non rileggendo il testo
            # dell'intestazione: li' dentro c'e' anche l'indirizzo della busta, che e' del mittente. Solo un .json
            # senza esiti (non dovrebbe esistere) ripiega sulla prima Authentication-Results, quella scritta dal
            # ricevitore in testa al messaggio.
            esiti = meta.get("autenticazione")
            if isinstance(esiti, dict) and esiti.get("spf") and esiti.get("dmarc"):
                fallito = autenticazione_fallita(esiti)
            else:
                fallito = vfp_mail.auth_failed(str(msg.get("Authentication-Results") or ""))
            if fallito:
                return f"mittente non verificato ({fallito}): possibile falsificazione"
        return ""

    def _antivirus(self, meta_path, allegati):
        """Allegati scritti in una cartella di lavoro della coda e controllati con Windows Defender come la posta di
        VFP; '' se puliti, altrimenti il motivo. AntivirusUnavailable passa a giro()."""
        lavoro = meta_path.parent.parent / "lavoro" / meta_path.stem
        shutil.rmtree(lavoro, ignore_errors=True)
        lavoro.mkdir(parents=True)
        try:
            for a in allegati:
                (lavoro / a.name).write_bytes(a.data)
            return vfp_mail.scan_folder(lavoro)
        finally:
            shutil.rmtree(lavoro, ignore_errors=True)

    def _quarantena(self, s, meta_path, info, motivo):
        """Messaggio e dati di ricezione in quarantena/<id>/ con motivo.txt; riga di registro e avviso al portale."""
        coda = self.coda(s)
        ident = meta_path.stem
        dest = coda / "quarantena" / ident
        dest.mkdir(parents=True, exist_ok=True)
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            meta = {"id": ident}
        for p in (meta_path.with_suffix(".eml"), meta_path):
            if p.exists():
                os.replace(p, dest / p.name)
        (dest / "motivo.txt").write_text(motivo + "\n", encoding="utf-8")
        _registra(coda, meta, info, [], "quarantena", motivo)
        log.warning("Posta delle commesse: %s in quarantena: %s", ident, motivo)
        _avvisa("Posta delle commesse in quarantena",
                f"{info.get('mittente') or meta.get('mail_from') or 'mittente sconosciuto'} -> "
                f"{', '.join(meta.get('destinatari') or [])}: {motivo}", f"quarantena-{ident}")
        return "quarantena"


def _mittente(msg, meta):
    """Indirizzo del From (quello che vede chi legge), altrimenti quello della busta SMTP."""
    try:
        indirizzi = [a for _, a in getaddresses([str(msg.get("From") or "")]) if "@" in a]
    except Exception:
        indirizzi = []
    return _pulito(indirizzi[0] if indirizzi else meta.get("mail_from") or "sconosciuto", 254)


def _cartella_messaggio(cartella, quando, mittente):
    """<cartella della commessa>/Posta/<AAAA-MM-GG HH.MM> - <mittente>/, con (2), (3)... se esiste gia'."""
    base = Path(cartella) / "Posta"
    nome = vfp_mail._safe_name(f"{quando:%Y-%m-%d %H.%M} - {mittente}")[:120]
    dest, n = base / nome, 1
    while dest.exists():
        n += 1
        dest = base / f"{nome} ({n})"
    dest.mkdir(parents=True)
    return dest


def _togli(*percorsi):
    for p in percorsi:
        try:
            p.unlink()
        except FileNotFoundError:
            pass


def _registra(coda, meta, info, commesse, esito, motivo):
    """Una riga in registro.csv della coda (celle passate da csv_cell: niente formule eseguite da Excel)."""
    import vfp_transfer as vt
    percorso = Path(coda) / "registro.csv"
    nuovo = not percorso.exists()
    percorso.parent.mkdir(parents=True, exist_ok=True)
    riga = {
        "data": meta.get("ricevuto") or datetime.now().isoformat(timespec="seconds"), "id": meta.get("id", ""),
        "ip": meta.get("ip", ""), "mittente": info.get("mittente") or meta.get("mail_from", ""),
        "destinatari": " ".join(meta.get("destinatari") or []), "commesse": " ".join(commesse),
        "oggetto": info.get("oggetto", ""), "allegati": info.get("allegati", 0),
        "scartati": "; ".join(f"{n} ({p})" for n, p in info.get("scartati") or []), "esito": esito, "motivo": motivo,
    }
    with open(percorso, "a", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=CAMPI_REGISTRO, delimiter=";")
        if nuovo:
            w.writeheader()
        w.writerow({k: vt.csv_cell(str(v)) for k, v in riga.items()})


def leggi_registro(s, limite=200):
    """Ultime righe del registro (piu' recenti prima) per la pagina."""
    percorso = cartella_coda(s) / "registro.csv"
    if not percorso.exists():
        return []
    with open(percorso, newline="", encoding="utf-8-sig") as f:
        righe = list(csv.DictReader(f, delimiter=";"))
    return righe[::-1][:limite]


def _avvisa(titolo, testo, chiave):
    try:
        import avvisi_portale
        avvisi_portale.segnala(titolo, testo, livello="attenzione", chiave=f"posta-documenti-{chiave}")
    except Exception:                            # il portale spento non deve fermare la posta
        log.debug("Avviso al portale non inviato", exc_info=True)


# --------------------------------------------------------------------------- avvio e arresto

_STATO = {"controller": None, "smistatore": None, "ferma": None, "errore": ""}


def _contesto_tls(s):
    """Contesto per STARTTLS dai file POSTA_DOCUMENTI_TLS_CERT/KEY, None se non indicati (la posta arriva in chiaro:
    i server dei mittenti usano STARTTLS solo se c'e')."""
    cert, chiave = s.get("POSTA_DOCUMENTI_TLS_CERT"), s.get("POSTA_DOCUMENTI_TLS_KEY")
    if not (cert and chiave):
        return None
    ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(env_config.resolve_path(cert), env_config.resolve_path(chiave))
    return ctx


def avvia(s=None, porta=None, intervallo=INTERVALLO_SMISTAMENTO, con_smistatore=True):
    """Avvia ricevitore e smistatore se POSTA_DOCUMENTI_ATTIVA=true. Ritorna True se il ricevitore e' in ascolto.
    Porta occupata o certificato illeggibile: log, avviso al portale e False, mai un'eccezione (VFP Transfer deve
    partire lo stesso). `porta` e `con_smistatore=False` servono ai test (porta libera al posto della 25, giri dello
    smistatore chiamati a mano)."""
    from aiosmtpd.controller import Controller
    s = s or env_config.load_settings()
    if not env_config.as_bool(s.get("POSTA_DOCUMENTI_ATTIVA")):
        return False
    ferma()
    try:
        bind = (s.get("POSTA_DOCUMENTI_BIND") or "0.0.0.0").strip()
        dominio = _suite().dominio_documenti()
        tls = _contesto_tls(s)
        controller = Controller(
            Gestore(s), hostname="" if bind in ("0.0.0.0", "") else bind,   # "" = tutte le interfacce (aiosmtpd)
            port=porta or _intero(s, "POSTA_DOCUMENTI_PORTA", 25), server_hostname=dominio,
            data_size_limit=vfp_mail._max_mb(s) * 1024 * 1024, enable_SMTPUTF8=True,
            ident="Suite Cosedil - documenti delle commesse", tls_context=tls, require_starttls=False,
            timeout=120, command_call_limit=50)
        controller.start()
    except Exception as e:
        _STATO["errore"] = str(e)
        log.error("Ricevitore di posta delle commesse non avviato: %s", e)
        _avvisa("Ricevitore di posta delle commesse non avviato", str(e), "avvio")
        return False
    if tls is None:
        log.warning("Ricevitore di posta delle commesse senza STARTTLS: indicare POSTA_DOCUMENTI_TLS_CERT e _KEY")
    evento = threading.Event()
    smistatore = Smistatore()

    def ciclo():
        while not evento.is_set():
            try:
                smistatore.giro()
            except Exception:
                log.exception("Smistatore della posta delle commesse")
            evento.wait(intervallo)
    if con_smistatore:
        threading.Thread(target=ciclo, name="smistatore-posta-commesse", daemon=True).start()
    _STATO.update(controller=controller, smistatore=smistatore, ferma=evento, errore="")
    log.info("Ricevitore di posta delle commesse in ascolto su %s:%s per @%s", bind, controller.port, dominio)
    return True


def ferma():
    """Ferma ricevitore e smistatore (riavvio, test)."""
    if _STATO["ferma"]:
        _STATO["ferma"].set()
    if _STATO["controller"]:
        try:
            _STATO["controller"].stop()
        except Exception:
            log.debug("Arresto del ricevitore", exc_info=True)
    _STATO.update(controller=None, smistatore=None, ferma=None)


def stato():
    """Per la salute del programma: attivo, porta, errore dell'ultimo avvio."""
    c = _STATO["controller"]
    return {"attivo": c is not None, "porta": c.port if c else None, "errore": _STATO["errore"]}
