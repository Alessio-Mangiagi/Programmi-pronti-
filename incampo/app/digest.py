# "><(((º> sabusabu <º)))><"
"""
Riepilogo giornaliero via email (voce 33; scelte dell'utente del 30/11/2026: 1a 2a 3a).

Una email al giorno a chi ha scelto "riepilogo" (User.email_mode, il default), dalle DIGEST_HOUR (7) ora
italiana (DIGEST_TZ, Europe/Rome), dal lunedì al venerdì, e solo se c'è qualcosa da dire:
- le notifiche della campanella non ancora lette, arrivate dopo il riepilogo precedente (il lunedì quindi
  anche quelle del fine settimana; la prima volta le ultime 24 ore);
- i task aperti assegnati a lui, prima quelli scaduti (scadenza prima di oggi, come il filtro «Scaduti»
  della vista task).

Il worker (app/worker.py) la chiama a ogni giro e send_digests decide da sola se è l'ora. Finestra di
DIGEST_ENTRO ore (5) dopo le 7: se il server era spento alle 7 il riepilogo parte appena riparte, ma un
account creato nel pomeriggio non riceve un «riepilogo del mattino» alle 15. Uno al giorno anche con più
worker o dopo un riavvio: l'utente si prenota con un UPDATE condizionato su users.digest_sent_at prima di
spedire. Se la casella non risponde l'errore va nel log e il riepilogo di quel giorno salta (la campanella
ha comunque tutto): niente tentativi a raffica sul server di posta.
"""
import logging
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import or_
from sqlalchemy.orm import Session

from . import models, notify
from .models import TaskStatus, utcnow

log = logging.getLogger("fieldview.digest")

DIGEST_HOUR = int(os.getenv("DIGEST_HOUR", "7"))
DIGEST_ENTRO = int(os.getenv("DIGEST_ENTRO", "5"))
DIGEST_TZ = os.getenv("DIGEST_TZ", "Europe/Rome")
# righe per sezione: oltre, «e altre N» con il link alla campanella o alla vista task
MAX_RIGHE = 20
GIORNI = ("lun", "mar", "mer", "gio", "ven", "sab", "dom")


def _zona() -> ZoneInfo:
    return ZoneInfo(DIGEST_TZ)


def ora_locale(utc_naive: datetime) -> datetime:
    """Le date del DB sono UTC senza fuso (models.utcnow): ora italiana con l'ora legale giusta."""
    return utc_naive.replace(tzinfo=timezone.utc).astimezone(_zona())


def inizio_giorno_utc(utc_naive: datetime) -> datetime:
    """Mezzanotte italiana del giorno di `utc_naive`, riportata in UTC senza fuso (per i confronti nel DB)."""
    loc = ora_locale(utc_naive)
    mezzanotte = datetime(loc.year, loc.month, loc.day, tzinfo=_zona())
    return mezzanotte.astimezone(timezone.utc).replace(tzinfo=None)


def e_ora(utc_naive: datetime) -> bool:
    """Lunedì-venerdì, fra le DIGEST_HOUR e DIGEST_HOUR + DIGEST_ENTRO ora italiana."""
    loc = ora_locale(utc_naive)
    return loc.weekday() < 5 and DIGEST_HOUR <= loc.hour < DIGEST_HOUR + DIGEST_ENTRO


@dataclass
class Riepilogo:
    notifiche: list = field(default_factory=list)   # models.Notification inapp non lette
    scaduti: list = field(default_factory=list)     # models.Task
    aperti: list = field(default_factory=list)      # models.Task non scaduti

    def vuoto(self) -> bool:
        return not (self.notifiche or self.scaduti or self.aperti)


def raccogli(db: Session, user: models.User, dal: Optional[datetime], now: datetime) -> Riepilogo:
    """Il contenuto del riepilogo di `user`: notifiche non lette arrivate dopo `dal` (ultimo riepilogo; None =
    ultime 24 ore) e i suoi task aperti (open o assigned: resolved è già fatto da lui, verified è chiuso)."""
    dal = dal or (now - timedelta(hours=24))
    notifiche = (db.query(models.Notification)
                 .filter(models.Notification.user_id == user.id, models.Notification.channel == "inapp",
                         models.Notification.read_at.is_(None), models.Notification.created_at > dal)
                 .order_by(models.Notification.created_at).all())
    tasks = (db.query(models.Task)
             .filter(models.Task.assigned_to == user.id, models.Task.deleted_at.is_(None),
                     models.Task.status.in_([TaskStatus.open, TaskStatus.assigned]))
             .order_by(models.Task.due_date.is_(None), models.Task.due_date, models.Task.created_at).all())
    oggi = ora_locale(now).date()
    scaduti = [t for t in tasks if t.due_date is not None and t.due_date.date() < oggi]
    aperti = [t for t in tasks if t not in scaduti]
    return Riepilogo(notifiche, scaduti, aperti)


def _progetto_task(db: Session, t: models.Task) -> Optional[models.Project]:
    """Il cantiere del task: diretto (task sul cantiere) o dalla planimetria del pin."""
    pid = t.project_id or (t.pin.plan.project_id if t.pin is not None and t.pin.plan is not None else None)
    return db.get(models.Project, pid) if pid else None


def _percorso_task(t: models.Task, project_id: Optional[str]) -> str:
    """Stesso link delle email singole (notify.entity_path): pin selezionato sulla planimetria, o vista task."""
    if t.pin is not None:
        return f"/projects/{project_id}/plans/{t.pin.plan_id}?pin={t.pin_id}"
    return f"/projects/{project_id}/tasks"


def _riga_task(db: Session, t: models.Task) -> str:
    project = _progetto_task(db, t)
    dove = f" · {project.name}" if project else ""
    scadenza = f" · scadenza {t.due_date:%d/%m/%Y}" if t.due_date else ""
    url = f"{notify.WEB_URL}{_percorso_task(t, project.id if project else None)}"
    return f"- {t.title}{dove}{scadenza}\n  {url}"


def _sezione(titolo: str, righe: list[str], altre_url: str) -> str:
    testo = f"{titolo} ({len(righe)})\n" + "\n".join(righe[:MAX_RIGHE])
    if len(righe) > MAX_RIGHE:
        testo += f"\n... e altre {len(righe) - MAX_RIGHE}: {altre_url}"
    return testo


def testo(db: Session, user: models.User, r: Riepilogo, now: datetime) -> tuple[str, str]:
    """(oggetto, corpo) dell'email. Testo semplice come le altre email di InCampo, con i link diretti."""
    loc = ora_locale(now)
    conti = []
    if r.notifiche:
        conti.append(f"{len(r.notifiche)} notific{'a' if len(r.notifiche) == 1 else 'he'}")
    if r.scaduti:
        conti.append(f"{len(r.scaduti)} task scadut{'o' if len(r.scaduti) == 1 else 'i'}")
    if r.aperti:
        conti.append(f"{len(r.aperti)} task apert{'o' if len(r.aperti) == 1 else 'i'}")
    oggetto = f"InCampo, riepilogo di {GIORNI[loc.weekday()]} {loc:%d/%m}: {', '.join(conti)}"
    sezioni = []
    if r.notifiche:
        righe = []
        for n in r.notifiche:
            msg = notify.render(db, n)
            righe.append(f"- {msg.subject} ({ora_locale(n.created_at):%d/%m %H:%M})\n  {msg.url}")
        sezioni.append(_sezione("NOTIFICHE NON LETTE", righe, notify.WEB_URL))
    if r.scaduti:
        sezioni.append(_sezione("TASK SCADUTI", [_riga_task(db, t) for t in r.scaduti], notify.WEB_URL))
    if r.aperti:
        sezioni.append(_sezione("TASK APERTI ASSEGNATI A TE", [_riga_task(db, t) for t in r.aperti], notify.WEB_URL))
    corpo = (f"Buongiorno {user.name},\necco il riepilogo di InCampo.\n\n" + "\n\n".join(sezioni)
             + f"\n\nApri InCampo: {notify.WEB_URL}\n\n"
             "Questa email arriva dal lunedì al venerdì alle 7, solo quando c'è qualcosa. Per riceverle una alla "
             "volta o non riceverle: in InCampo, campanella in alto, «Preferenze email».")
    return oggetto, corpo


def send_digests(db: Session, email: "notify.EmailSender", now: Optional[datetime] = None) -> dict:
    """Manda i riepiloghi del giorno se è l'ora. Ritorna i conteggi (spediti, falliti, vuoti = niente da dire)."""
    out = {"sent": 0, "failed": 0, "empty": 0}
    now = now or utcnow()
    if not e_ora(now):
        return out
    inizio = inizio_giorno_utc(now)
    da_fare = (db.query(models.User)
               .filter(models.User.is_active.is_(True), models.User.notify_email.is_(True),
                       models.User.email_digest.is_(True),
                       or_(models.User.digest_sent_at.is_(None), models.User.digest_sent_at < inizio))
               .all())
    for user in da_fare:
        dal = user.digest_sent_at
        # prenotazione: un altro worker che ci arriva insieme trova la riga già aggiornata e passa oltre
        preso = (db.query(models.User)
                 .filter(models.User.id == user.id,
                         or_(models.User.digest_sent_at.is_(None), models.User.digest_sent_at < inizio))
                 .update({models.User.digest_sent_at: now}, synchronize_session=False))
        db.commit()
        if not preso:
            continue
        r = raccogli(db, user, dal, now)
        if r.vuoto():
            out["empty"] += 1
            continue
        try:
            oggetto, corpo = testo(db, user, r, now)
            email.send(user.email, oggetto, corpo)
            out["sent"] += 1
        except Exception as e:  # una casella che non risponde non blocca gli altri
            log.warning("riepilogo a %s non spedito: %s", user.email, e)
            out["failed"] += 1
    return out
