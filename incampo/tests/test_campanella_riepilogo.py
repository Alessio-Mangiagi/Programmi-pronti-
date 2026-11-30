# "><(((º> sabusabu <º)))><"
"""Voce 33 (30/11/2026): campanella del sito (notifiche in-app), scelta delle email (subito / riepilogo /
niente, default riepilogo) e riepilogo giornaliero via email alle 7, dal lunedì al venerdì, solo se c'è
qualcosa; SMTP cifrato da subito per la casella Aruba (465)."""
from datetime import datetime, timedelta

from app import models, notify
from app.digest import e_ora, send_digests
from tests.test_notify import FakeEmail

# lunedì 30/11/2026: 06:10 UTC = 07:10 ora italiana (ora solare, +1)
LUNEDI_7 = datetime(2026, 11, 30, 6, 10)


def assegna(client, users, pin, titolo):
    r = client.post("/tasks", headers=users["manager"]["headers"],
                    json={"pin_id": pin, "title": titolo, "assigned_to": users["field"]["id"]})
    assert r.status_code == 201, r.text
    return r.json()


# ---------- Campanella ----------

def test_campanella_elenco_letta_e_tutte_lette(client, project, pin, users, monkeypatch):
    monkeypatch.setattr(notify, "WEB_URL", "https://fv.example")
    anna, manager = users["field"], users["manager"]
    assegna(client, users, pin, "Fix quadro")
    r = client.get("/auth/me/inbox", headers=anna["headers"])
    assert r.status_code == 200
    box = r.json()
    assert box["unread"] == 1 and len(box["items"]) == 1
    item = box["items"][0]
    assert item["type"] == "task.assigned" and item["title"] == "[Cantiere A] Task assegnato: Fix quadro"
    # percorso del sito senza l'indirizzo del server: il pin selezionato sulla planimetria, come nell'email
    assert item["path"] == f"/projects/{project['project']['id']}/plans/{project['plan']['id']}?pin={pin}"
    assert item["read_at"] is None
    # chi ha assegnato non si notifica da sé
    assert client.get("/auth/me/inbox", headers=manager["headers"]).json() == {"unread": 0, "items": []}

    # la notifica di Anna: gli altri non la toccano, lei sì
    assert client.post(f"/auth/me/inbox/{item['id']}/read", headers=manager["headers"]).status_code == 404
    assert client.post(f"/auth/me/inbox/{item['id']}/read", headers=anna["headers"]).status_code == 204
    box = client.get("/auth/me/inbox", headers=anna["headers"]).json()
    assert box["unread"] == 0 and box["items"][0]["read_at"]
    assert client.post("/auth/me/inbox/non-esiste/read", headers=anna["headers"]).status_code == 404

    # due nuove, più recenti prima; «segna tutte come lette»
    assegna(client, users, pin, "Secondo")
    assegna(client, users, pin, "Terzo")
    box = client.get("/auth/me/inbox", headers=anna["headers"]).json()
    assert box["unread"] == 2 and [i["title"].split(": ")[1] for i in box["items"]] == ["Terzo", "Secondo", "Fix quadro"]
    assert len(client.get("/auth/me/inbox?limit=1", headers=anna["headers"]).json()["items"]) == 1
    assert client.post("/auth/me/inbox/read-all", headers=anna["headers"]).status_code == 204
    assert client.get("/auth/me/inbox", headers=anna["headers"]).json()["unread"] == 0


def test_campanella_segnalazione_porta_alle_segnalazioni(client, users):
    client.post("/support/messages", headers=users["field"]["headers"], json={"message": "Aiuto"})
    item = client.get("/auth/me/inbox").json()["items"][0]       # il client agisce da admin
    assert item["type"] == "support.message" and item["path"] == "/admin/segnalazioni"
    assert item["title"] == "Segnalazione da field"


# ---------- Scelta delle email ----------

def test_scelta_email_subito_riepilogo_niente(client, project, pin, users):
    anna = users["field"]
    me = client.get("/auth/me", headers=anna["headers"]).json()
    assert me["email_mode"] == "riepilogo" and me["notify_email"] is True      # default scelto il 30/11

    r = client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": "subito"})
    assert r.status_code == 200 and r.json()["email_mode"] == "subito" and r.json()["notify_email"] is True
    assegna(client, users, pin, "Con email")
    with client.session_factory() as s:
        canali = sorted(n.channel for n in s.query(models.Notification).filter_by(user_id=anna["id"]))
    assert canali == ["email", "inapp", "push"]

    r = client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": "niente"})
    assert r.json()["email_mode"] == "niente" and r.json()["notify_email"] is False
    # riaccese le email, si torna alla scelta di prima (subito), non al default
    r = client.patch("/auth/me/preferences", headers=anna["headers"], json={"notify_email": True})
    assert r.json()["email_mode"] == "subito"
    r = client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": "riepilogo"})
    assert r.json()["email_mode"] == "riepilogo"
    # null non tocca niente; valori sconosciuti rifiutati
    r = client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": None, "notify_push": None})
    assert r.status_code == 200 and r.json()["email_mode"] == "riepilogo" and r.json()["notify_push"] is True
    assert client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": "settimanale"}).status_code == 422


# ---------- Riepilogo giornaliero ----------

def test_orario_del_riepilogo():
    assert e_ora(LUNEDI_7)
    assert not e_ora(LUNEDI_7 - timedelta(hours=1))                 # 06:10 ora italiana
    assert not e_ora(datetime(2026, 11, 30, 11, 0))                  # 12:00: finestra chiusa
    assert e_ora(datetime(2026, 11, 30, 10, 59))                     # 11:59: il server era spento alle 7
    assert e_ora(datetime(2026, 12, 4, 6, 0))                        # venerdì 07:00
    assert not e_ora(datetime(2026, 12, 5, 6, 30))                   # sabato
    assert not e_ora(datetime(2026, 12, 6, 6, 30))                   # domenica
    assert e_ora(datetime(2026, 7, 1, 5, 30))                        # ora legale: 05:30 UTC = 07:30
    assert not e_ora(datetime(2026, 7, 1, 4, 30))


def _prepara(client, users, pin):
    """Ad Anna: un task scaduto (scadenza 27/11) e uno senza scadenza, notifiche arrivate domenica sera."""
    t1 = assegna(client, users, pin, "Quadro elettrico")
    t2 = assegna(client, users, pin, "Pulizia area")
    with client.session_factory() as s:
        s.get(models.Task, t1["id"]).due_date = datetime(2026, 11, 27)
        for n in s.query(models.Notification).filter_by(user_id=users["field"]["id"], channel="inapp"):
            n.created_at = LUNEDI_7 - timedelta(hours=10)
        s.commit()
    return t1, t2


def test_riepilogo_contenuto_una_volta_al_giorno(client, project, pin, users, monkeypatch):
    monkeypatch.setattr(notify, "WEB_URL", "https://fv.example")
    _prepara(client, users, pin)
    email = FakeEmail()
    with client.session_factory() as s:
        # prima delle 7 niente
        assert send_digests(s, email, LUNEDI_7 - timedelta(hours=1)) == {"sent": 0, "failed": 0, "empty": 0}
        out = send_digests(s, email, LUNEDI_7)
    # Anna ha di che leggere; admin, manager e outsider (riepilogo anche loro) no: nessuna email vuota
    assert out == {"sent": 1, "failed": 0, "empty": 3}
    to, oggetto, corpo = email.sent[0]
    assert to == "field@test.local"
    assert oggetto == "InCampo, riepilogo di lun 30/11: 2 notifiche, 1 task scaduto, 1 task aperto"
    assert "Buongiorno field," in corpo
    assert "NOTIFICHE NON LETTE (2)" in corpo and "[Cantiere A] Task assegnato: Quadro elettrico (29/11 21:10)" in corpo
    assert "TASK SCADUTI (1)\n- Quadro elettrico · Cantiere A · scadenza 27/11/2026" in corpo
    assert "TASK APERTI ASSEGNATI A TE (1)\n- Pulizia area · Cantiere A\n" in corpo
    assert f"https://fv.example/projects/{project['project']['id']}/plans/{project['plan']['id']}?pin={pin}" in corpo
    assert "«Preferenze email»" in corpo

    # stesso giorno, più tardi: già fatto (anche dopo un riavvio: conta digest_sent_at nel DB)
    with client.session_factory() as s:
        assert send_digests(s, email, LUNEDI_7 + timedelta(hours=2)) == {"sent": 0, "failed": 0, "empty": 0}
    assert len(email.sent) == 1

    # martedì: le notifiche già passate nel riepilogo non tornano; i task aperti sì
    with client.session_factory() as s:
        send_digests(s, email, LUNEDI_7 + timedelta(days=1))
    _, oggetto, corpo = email.sent[1]
    assert oggetto == "InCampo, riepilogo di mar 01/12: 1 task scaduto, 1 task aperto"
    assert "NOTIFICHE" not in corpo


def test_riepilogo_solo_per_chi_lo_ha_scelto_e_solo_non_lette(client, project, pin, users):
    _prepara(client, users, pin)
    anna = users["field"]
    # notifiche lette e task chiusi: niente da dire, nessuna email
    client.post("/auth/me/inbox/read-all", headers=anna["headers"])
    with client.session_factory() as s:
        for t in s.query(models.Task).filter_by(assigned_to=anna["id"]):
            t.status = models.TaskStatus.resolved
        s.commit()
        email = FakeEmail()
        assert send_digests(s, email, LUNEDI_7)["sent"] == 0 and email.sent == []

    # chi ha scelto «subito» o «niente» non riceve il riepilogo
    _prepara(client, users, pin)
    for scelta in ("subito", "niente"):
        client.patch("/auth/me/preferences", headers=anna["headers"], json={"email_mode": scelta})
        with client.session_factory() as s:
            s.query(models.User).update({models.User.digest_sent_at: None})
            s.commit()
            email = FakeEmail()
            send_digests(s, email, LUNEDI_7)
            assert [e[0] for e in email.sent] == []


def test_riepilogo_casella_giu_non_riprova_a_raffica(client, project, pin, users):
    _prepara(client, users, pin)
    with client.session_factory() as s:
        assert send_digests(s, FakeEmail(fail_for={"field@test.local"}), LUNEDI_7)["failed"] == 1
        email = FakeEmail()
        assert send_digests(s, email, LUNEDI_7 + timedelta(minutes=10))["sent"] == 0
    # la campanella ha comunque tutto
    assert client.get("/auth/me/inbox", headers=users["field"]["headers"]).json()["unread"] == 2


def test_riepilogo_task_senza_pin_porta_alla_vista_task(client, project, users, monkeypatch):
    monkeypatch.setattr(notify, "WEB_URL", "https://fv.example")
    pid = project["project"]["id"]
    r = client.post("/tasks", headers=users["manager"]["headers"],
                    json={"project_id": pid, "title": "Sul cantiere", "assigned_to": users["field"]["id"]})
    assert r.status_code == 201, r.text
    with client.session_factory() as s:
        email = FakeEmail()
        send_digests(s, email, LUNEDI_7)
    assert len(email.sent) == 1
    corpo = email.sent[0][2]
    assert f"- Sul cantiere · Cantiere A\n  https://fv.example/projects/{pid}/tasks" in corpo


# ---------- SMTP Aruba (465, cifrato da subito) ----------

class FintoSmtp:
    aperti: list = []

    def __init__(self, host, port, timeout=None, context=None):
        self.host, self.port, self.cifrato = host, port, context is not None
        self.starttls_chiamato = False
        self.inviati = []
        FintoSmtp.aperti.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def starttls(self):
        self.starttls_chiamato = True

    def login(self, user, password):
        self.login_fatto = (user, password)

    def send_message(self, msg):
        self.inviati.append(msg)


def test_smtp_465_cifrato_da_subito(monkeypatch):
    monkeypatch.setattr(notify.smtplib, "SMTP_SSL", FintoSmtp)
    monkeypatch.setattr(notify.smtplib, "SMTP", FintoSmtp)
    FintoSmtp.aperti = []
    monkeypatch.setenv("SMTP_HOST", "smtps.aruba.it")
    monkeypatch.setenv("SMTP_PORT", "465")
    monkeypatch.setenv("SMTP_USER", "incampo@esempio.invalid")
    monkeypatch.setenv("SMTP_PASSWORD", "x")
    monkeypatch.delenv("SMTP_SSL", raising=False)
    email, _ = notify.senders_from_env()
    assert email.ssl_diretto is True
    email.send("anna@esempio.invalid", "Oggetto", "Testo")
    c = FintoSmtp.aperti[-1]
    assert c.cifrato and not c.starttls_chiamato and c.port == 465 and len(c.inviati) == 1

    # 587: STARTTLS come prima; SMTP_SSL vuoto nel .env non spegne il cifrato sulla 465
    monkeypatch.setenv("SMTP_PORT", "587")
    email, _ = notify.senders_from_env()
    assert email.ssl_diretto is False
    email.send("anna@esempio.invalid", "Oggetto", "Testo")
    assert FintoSmtp.aperti[-1].starttls_chiamato and not FintoSmtp.aperti[-1].cifrato
    monkeypatch.setenv("SMTP_PORT", "465")
    monkeypatch.setenv("SMTP_SSL", "")
    assert notify.senders_from_env()[0].ssl_diretto is True
    monkeypatch.setenv("SMTP_SSL", "0")
    assert notify.senders_from_env()[0].ssl_diretto is False


def test_stato_del_task_in_italiano(client, project, pin, users):
    """«Task risolto», non «Task resolved»: lo stato col nome del sito, nell'email e nella campanella."""
    t = client.post("/tasks", headers=users["manager"]["headers"],
                    json={"pin_id": pin, "title": "Parapetto", "assigned_to": users["field"]["id"]}).json()
    client.patch(f"/tasks/{t['id']}", headers=users["field"]["headers"], json={"status": "resolved"})
    item = client.get("/auth/me/inbox", headers=users["manager"]["headers"]).json()["items"][0]
    assert item["title"] == "[Cantiere A] Task risolto: Parapetto"
    with client.session_factory() as s:
        n = s.query(models.Notification).filter_by(user_id=users["manager"]["id"], channel="inapp").one()
        assert 'ha portato il task "Parapetto" da assegnato a risolto.' in notify.render(s, n).body
