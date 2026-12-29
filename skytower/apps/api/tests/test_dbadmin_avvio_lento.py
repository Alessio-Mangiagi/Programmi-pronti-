# "><(((º> sabusabu <º)))><"
"""Postgres embedded lento a partire: `dbadmin.start_embedded` aspetta invece di far morire `cde dev`.

pgserver dà a `pg_ctl start` 10 secondi; dopo una chiusura forzata, in una cartella OneDrive, Postgres ne
impiega 30-40 e pgserver alza TimeoutExpired pur lasciandolo acceso. Qui non si avvia nessun database:
pgserver e la lettura di `postmaster.pid` sono finti, si prova solo la logica dell'attesa e del riaggancio.
"""
from __future__ import annotations

import subprocess
import sys
import types
from pathlib import Path

import pytest

from cde_api.tooling import dbadmin


class _Info:
    """Sosia di pgserver.utils.PostmasterInfo: stato dichiarato e processo vivo o no."""

    def __init__(self, status: str, vivo: bool = True):
        self.status = status
        self._vivo = vivo

    def is_running(self) -> bool:
        return self._vivo


class _Orologio:
    """Tempo finto: ogni `dormi` lo manda avanti, così i test non aspettano davvero."""

    def __init__(self):
        self.ora = 0.0

    def __call__(self) -> float:
        return self.ora

    def dormi(self, sec: float) -> None:
        self.ora += sec


def _attendi(letture, attesa_sec=60.0):
    """Chiama l'attesa servendo `letture` una alla volta (l'ultima si ripete)."""
    orologio = _Orologio()
    coda = list(letture)

    def leggi(_pgdata):
        valore = coda.pop(0) if len(coda) > 1 else coda[0]
        if isinstance(valore, Exception):
            raise valore
        return valore

    esito = dbadmin._attendi_postgres_pronto(
        "pgdata", attesa_sec, leggi=leggi, dormi=orologio.dormi, orologio=orologio)
    return esito, orologio.ora


def test_pronto_dopo_il_recovery():
    # file non ancora scritto, poi letto a metà, poi "starting", infine "ready"
    esito, passati = _attendi([None, OSError("sharing violation"), _Info("starting"), _Info("ready")])
    assert esito is True
    assert passati == 3.0


def test_processo_sparito_non_aspetta_la_scadenza():
    esito, passati = _attendi([_Info("starting"), _Info("starting", vivo=False)], attesa_sec=600.0)
    assert esito is False
    assert passati < 5.0


def test_scadenza():
    esito, passati = _attendi([_Info("starting")], attesa_sec=5.0)
    assert esito is False
    assert passati == 5.0


@pytest.fixture
def pgserver_finto(monkeypatch):
    """Modulo pgserver che va in timeout alla prima `get_server`, come con il recovery lento."""
    chiamate = []

    class Server:
        def get_uri(self):
            return "postgresql://postgres:@127.0.0.1:5555/postgres"

    # di pgserver.PostgresServer serve solo il registro delle istanze, che start_embedded ripulisce
    PostgresServer = types.SimpleNamespace(_instances={})

    def get_server(pgdata, cleanup_mode="stop"):
        chiamate.append(pgdata)
        if len(chiamate) == 1:
            # pgserver registra l'istanza prima di lanciare pg_ctl: resta lì anche se l'avvio fallisce
            PostgresServer._instances[Path(pgdata).expanduser().resolve()] = object()
            raise subprocess.TimeoutExpired(cmd="pg_ctl start", timeout=10)
        return Server()

    modulo = types.ModuleType("pgserver")
    modulo.get_server = get_server
    modulo.PostgresServer = PostgresServer
    monkeypatch.setitem(sys.modules, "pgserver", modulo)
    return modulo, chiamate


def test_start_embedded_si_riaggancia_dopo_il_timeout(pgserver_finto, monkeypatch, tmp_path, capsys):
    modulo, chiamate = pgserver_finto
    monkeypatch.setattr(dbadmin, "_attendi_postgres_pronto", lambda pgdata, attesa: True)

    uri = dbadmin.start_embedded(tmp_path / "pg")

    assert uri.endswith(":5555/postgres")
    assert len(chiamate) == 2
    assert modulo.PostgresServer._instances == {}, "l'istanza rimasta a metà va tolta prima di riprovare"
    assert "lento a partire" in capsys.readouterr().out


def test_start_embedded_rilancia_l_errore_se_postgres_non_parte(pgserver_finto, monkeypatch, tmp_path):
    _, chiamate = pgserver_finto
    monkeypatch.setattr(dbadmin, "_attendi_postgres_pronto", lambda pgdata, attesa: False)

    with pytest.raises(subprocess.TimeoutExpired):
        dbadmin.start_embedded(tmp_path / "pg")
    assert len(chiamate) == 1


def test_attesa_da_variabile_d_ambiente(monkeypatch):
    monkeypatch.setenv("CDE_PG_ATTESA_SEC", "45")
    assert dbadmin._attesa_avvio_sec() == 45.0
    monkeypatch.setenv("CDE_PG_ATTESA_SEC", "non-un-numero")
    assert dbadmin._attesa_avvio_sec() == 180.0


def test_uri_su_socket_senza_nome_host():
    """Linux/macOS: il Postgres embedded sta su un socket; driver e migrazioni (yoyo) devono usarlo entrambi."""
    from psycopg.conninfo import conninfo_to_dict
    from yoyo.connections import parse_uri

    uri = dbadmin.with_credentials("postgresql://postgres:@/postgres?host=/srv/cde/pg", "cde_owner", "p@ss", "cde")
    info = conninfo_to_dict(uri)
    assert (info["host"], info["user"], info["password"], info["dbname"]) == ("/srv/cde/pg", "cde_owner", "p@ss", "cde")
    # yoyo preferisce il nome host dell'URI a `?host=`: se c'è, le migrazioni vanno sulla 5432 invece che sul socket
    y = parse_uri(uri)
    assert not y.hostname
    assert (y.args["host"], y.username, y.password, y.database) == ("/srv/cde/pg", "cde_owner", "p@ss", "cde")


def test_uri_tcp_conserva_host_e_porta():
    """Windows e RDS: con un nome host nell'URI non cambia nulla."""
    uri = dbadmin.with_credentials("postgresql://postgres:@127.0.0.1:5544/postgres", "cde_app", "x", "cde")
    assert uri == "postgresql://cde_app:x@127.0.0.1:5544/cde"
