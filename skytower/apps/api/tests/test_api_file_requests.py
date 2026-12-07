# "><(((º> sabusabu <º)))><"
"""Ricevere file con un link (ADR-61): caricamento senza account, antivirus all'arrivo, casella «Ricevuti» fuori dal
CDE, accetta (documento WIP con il naming della commessa) o scarta, link che agisce con i permessi di chi l'ha creato."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from urllib.parse import quote

import httpx
import psycopg
from test_api_access import area  # noqa: F401 - fixture riusata
from test_api_documents import PDF, worker  # noqa: F401 - fixture riusata
from test_api_naming_auto import as_user  # noqa: F401 - fixture riusata

from cde_api.scanner import EICAR


def _create(client, w, headers, **body):
    body = {"name": "Documenti dall'impresa", "container_id": str(w.containers["des_arch"]), **body}
    r = client.post(f"/projects/{w.project_id}/file-requests", headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _send(client, token, data: bytes, filename="Offerta impresa.pdf", name="Impresa Rossi", **params):
    """Caricamento ANONIMO: corpo = il file, nome nell'header."""
    client.cookies.clear()
    return client.post(f"/public/request/{token}/files", content=data,
                       params={"name": name, **params},
                       headers={"X-File-Name": quote(filename), "Content-Type": "application/pdf"})


def test_ricevere_accettare_scartare(client, api_world, as_user, worker):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    req = _create(client, w, lead, note="Mandate il computo firmato")
    assert req["mine"] and len(req["token"]) == 43 and req["container_name"]

    client.cookies.clear()
    page = client.get(f"/public/request/{req['token']}")
    assert page.status_code == 200, page.text
    info = page.json()
    assert info["name"] == "Documenti dall'impresa" and info["note"] == "Mandate il computo firmato"
    assert info["requested_by"]["name"] and info["project"]["code"] == "PRJ01" and "pdf" in info["allowed"]

    r = _send(client, req["token"], PDF, email="Ufficio@Rossi.it", note="Rev. di ottobre")
    assert r.status_code == 201, r.text
    assert r.json() == {"filename": "Offerta impresa.pdf", "size_bytes": len(PDF)}
    r2 = _send(client, req["token"], b"Seconda copia, da scartare\n" * 10, filename="C:\\Users\\x\\nota.txt")
    assert r2.status_code == 201 and r2.json()["filename"] == "nota.txt"          # niente percorso del PC

    detail = client.get(f"/file-requests/{req['id']}", headers=lead).json()
    assert detail["received_count"] == 2 and detail["to_review"] == 2
    up = {u["original_filename"]: u for u in detail["uploads"]}
    pdf = up["Offerta impresa.pdf"]
    assert pdf["uploader_name"] == "Impresa Rossi" and pdf["uploader_email"] == "ufficio@rossi.it"
    assert pdf["uploader_note"] == "Rev. di ottobre" and pdf["status"] == "RECEIVED"
    # fuori dal CDE finché non si accetta: nella cartella non c'è
    docs = client.get(f"/projects/{w.project_id}/documents", headers=lead,
                      params={"container_id": str(w.containers["des_arch"]), "q": "Offerta impresa"}).json()["items"]
    assert docs == []
    # si può guardare prima di decidere
    dl = client.get(f"/file-request-uploads/{pdf['id']}/download", headers=lead)
    assert dl.status_code == 200 and dl.content == PDF

    # avviso a chi ha creato la richiesta: uno solo per due file
    avvisi = [n for n in client.get("/notifications", headers=lead, params={"limit": 200}).json()["items"]
              if n["kind"] == "FILE_REQUEST_RECEIVED" and n["data"].get("file_request_id") == req["id"]]
    assert len(avvisi) == 1 and "Impresa Rossi" in avvisi[0]["body"]
    assert avvisi[0]["link"] == f"/progetti/{w.project_id}/link/ricevi/{req['id']}"

    # accetta: documento WIP nella cartella, con il naming della commessa e chi l'ha mandato nella descrizione
    acc = client.post(f"/file-request-uploads/{pdf['id']}/accept", headers=lead, json={"title": "Offerta Rossi"})
    assert acc.status_code == 200, acc.text
    doc = client.get(f"/documents/{acc.json()['document_id']}", headers=lead).json()
    assert doc["title"] == "Offerta Rossi" and doc["identifier"] == acc.json()["identifier"]
    assert doc["identifier"].startswith("PRJ01-DES-") and doc["current_state"] == "WIP"
    assert "Impresa Rossi" in doc["description"] and doc["container_id"] == str(w.containers["des_arch"])
    worker()
    d = client.get(f"/revisions/{doc['current_revision_id']}/download", headers=lead).json()
    assert httpx.get(d["url"]).content == PDF                                      # stesso file, verificato
    again = client.post(f"/file-request-uploads/{pdf['id']}/accept", headers=lead, json={})
    assert again.status_code == 409
    # scarta l'altro
    txt = up["nota.txt"]
    rej = client.post(f"/file-request-uploads/{txt['id']}/reject", headers=lead).json()
    assert {u["original_filename"]: u["status"] for u in rej["uploads"]} == {"Offerta impresa.pdf": "ACCEPTED",
                                                                             "nota.txt": "REJECTED"}
    assert rej["to_review"] == 0
    with psycopg.connect(urls.owner) as conn:
        kinds = {r[0] for r in conn.execute(
            "SELECT event_type FROM cde.security_events WHERE details->>'request' = %s", [req["id"]])}
    assert {"FILE_REQUEST_CREATED", "FILE_REQUEST_RECEIVED", "FILE_REQUEST_ACCEPTED", "FILE_REQUEST_REJECTED",
            "FILE_REQUEST_FILE_DOWNLOADED"} <= kinds


def test_antivirus_formati_e_limiti(client, api_world, api_settings, as_user):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    req = _create(client, w, lead)
    bad = _send(client, req["token"], b"X5O!" + EICAR[4:] + b"\n", filename="fattura.pdf")
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "infected"
    assert client.get(f"/file-requests/{req['id']}", headers=lead).json()["uploads"] == []   # non salvato
    with psycopg.connect(urls.owner) as conn:
        assert conn.execute("SELECT count(*) FROM cde.security_events WHERE event_type = 'FILE_REQUEST_INFECTED' "
                            "AND details->>'request' = %s", [req["id"]]).fetchone()[0] == 1
    assert _send(client, req["token"], b"MZ...", filename="setup.exe").status_code == 415
    assert _send(client, req["token"], b"<html>", filename="pagina.html").status_code == 415
    assert _send(client, req["token"], b"", filename="vuoto.pdf").status_code == 422
    assert _send(client, req["token"], PDF, name=" ").status_code == 422
    assert _send(client, req["token"], PDF, email="non-una-email").status_code == 422
    limit = api_settings.file_request_max_bytes
    api_settings.file_request_max_bytes = 100
    try:
        r = _send(client, req["token"], b"x" * 500, filename="grande.pdf")
        assert r.status_code == 413
    finally:
        api_settings.file_request_max_bytes = limit


def test_link_spento_scaduto_e_permessi(client, api_world, as_user, area):  # noqa: F811
    urls, w = api_world
    lead, designer, admin = as_user("des_lead"), as_user("des_designer"), as_user("com_admin")
    req = _create(client, w, lead, expires_at=(datetime.now(UTC) + timedelta(days=7)).isoformat())
    url = f"/public/request/{req['token']}"
    # colleghi non la vedono; il Project Admin sì, senza link, e può solo spegnerla
    assert client.get(f"/file-requests/{req['id']}", headers=designer).status_code == 404
    seen = client.get(f"/file-requests/{req['id']}", headers=admin).json()
    assert seen["token"] is None and not seen["mine"]
    assert client.patch(f"/file-requests/{req['id']}", headers=admin, json={"name": "x"}).status_code == 403
    assert client.patch(f"/file-requests/{req['id']}", headers=admin, json={"link_enabled": False}).status_code == 200
    client.cookies.clear()
    r = client.get(url)
    assert r.status_code == 410 and r.json()["error"]["code"] == "link_disabled"
    assert _send(client, req["token"], PDF).status_code == 410
    client.patch(f"/file-requests/{req['id']}", headers=lead, json={"link_enabled": True})
    # link nuovo: il vecchio non vale più
    new = client.post(f"/file-requests/{req['id']}/regenerate", headers=lead).json()
    client.cookies.clear()
    assert client.get(url).status_code == 404 and client.get(f"/public/request/{new['token']}").status_code == 200
    with psycopg.connect(urls.owner) as conn:
        conn.execute("UPDATE cde.file_requests SET expires_at = now() - interval '1 minute' WHERE id = %s", [req["id"]])
    client.cookies.clear()
    assert client.get(f"/public/request/{new['token']}").json()["error"]["code"] == "link_expired"
    # chi ha creato la richiesta disattivato: il link non riceve più
    client.patch(f"/file-requests/{req['id']}", headers=lead, json={"clear_expiry": True})
    with psycopg.connect(urls.owner) as conn:
        conn.execute("UPDATE cde.users SET status = 'DISABLED' WHERE id = %s", [w.users["des_lead"]])
    try:
        client.cookies.clear()
        assert client.get(f"/public/request/{new['token']}").status_code == 410
    finally:
        with psycopg.connect(urls.owner) as conn:
            conn.execute("UPDATE cde.users SET status = 'ACTIVE' WHERE id = %s", [w.users["des_lead"]])
    # cartelle non ammesse: senza permesso di scrittura, area riservata
    sub = as_user("sub1_user")
    assert client.post(f"/projects/{w.project_id}/file-requests", headers=sub,
                       json={"name": "x", "container_id": str(w.containers["des_arch"])}).status_code in (403, 404)
    root, _ = area
    r = client.post(f"/projects/{w.project_id}/file-requests", headers=as_user("des_admin"),
                    json={"name": "Riservata", "container_id": root["id"]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "private_area"
    # eliminata: link finito
    assert client.delete(f"/file-requests/{req['id']}", headers=lead).status_code == 204
    client.cookies.clear()
    assert client.get(f"/public/request/{new['token']}").status_code == 404


def test_limite_di_caricamenti_per_ip(client, api_world, as_user):  # noqa: F811
    _, w = api_world
    req = _create(client, w, as_user("des_lead"))
    limiter = client.app.state.services.limiter
    limiter.reset()
    codes = [_send(client, req["token"], b"x", filename="tanti.exe").status_code for _ in range(61)]
    assert codes[0] == 415 and codes[-1] == 429                       # contano anche i tentativi respinti
    limiter.reset()
