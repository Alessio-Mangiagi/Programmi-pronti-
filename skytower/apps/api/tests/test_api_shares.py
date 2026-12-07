# "><(((º> sabusabu <º)))><"
"""Cartelle condivise con un link (ADR-60): collegamenti senza copie, pagina e download senza account, solo
revisioni condivise o pubblicate, filigrana, link che agisce con i permessi di chi l'ha creato."""
from __future__ import annotations

import csv
import io
import zipfile
from datetime import UTC, datetime, timedelta

import psycopg
from pypdf import PdfReader
from test_api_access import area  # noqa: F401 - fixture riusata
from test_api_documents import PDF, des_name, upload, worker  # noqa: F401 - fixture riusata
from test_api_naming_auto import as_user  # noqa: F401 - fixture riusata
from test_api_states import transition
from test_api_watermark import real_pdf, watermark  # noqa: F401 - fixture riusata


def _shared_doc(client, w, as_user, worker, data=PDF, title="Pianta piano terra", state="SHARED"):  # noqa: F811
    """Documento DES caricato, verificato e portato a SHARED (o PUBLISHED); restituisce la revisione."""
    lead = as_user("des_lead")
    rev = upload(client, lead, w.containers["des_arch"], des_name(), data, title=title).json()
    worker()
    rev = transition(client, lead, rev["id"], "SHARED", "S2").json()
    if state == "PUBLISHED":
        rev = transition(client, lead, rev["id"], "PUBLISHED", "A1", "Approvato").json()
    return rev


def _create(client, w, headers, **body):
    body = {"name": "Per l'impresa", **body}
    body["document_ids"] = [str(x) for x in body.get("document_ids", [])]
    r = client.post(f"/projects/{w.project_id}/share-folders", headers=headers, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _get(client, url):
    """Richiesta ANONIMA: niente header Authorization, niente cookie."""
    client.cookies.clear()
    return client.get(url, follow_redirects=False)


def test_link_pubblico_elenco_e_download(client, api_world, as_user, worker):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    shared = _shared_doc(client, w, as_user, worker)
    pdf2 = real_pdf(1, "Prospetto")
    published = _shared_doc(client, w, as_user, worker, data=pdf2, title="Prospetto nord", state="PUBLISHED")
    only_wip = upload(client, lead, w.containers["des_arch"], des_name(), PDF, title="Bozza").json()
    worker()

    f = _create(client, w, lead, note="Tavole per la gara",
                document_ids=[shared["document_id"], published["document_id"], only_wip["document_id"]])
    assert f["mine"] and f["link_status"] == "ACTIVE" and len(f["token"]) == 43 and f["items"] == 3
    status = {x["document_id"]: x for x in f["files"]}
    assert status[shared["document_id"]]["available"] and status[published["document_id"]]["available"]
    assert not status[only_wip["document_id"]]["available"]
    assert "WIP" in status[only_wip["document_id"]]["reason"]

    # pagina pubblica, senza account: solo i file scaricabili, con chi condivide e la commessa
    page = _get(client, f"/public/share/{f['token']}")
    assert page.status_code == 200, page.text
    body = page.json()
    assert body["name"] == "Per l'impresa" and body["note"] == "Tavole per la gara"
    assert body["project"]["code"] == "PRJ01" and body["shared_by"]["name"]
    assert {x["id"] for x in body["files"]} == {shared["document_id"], published["document_id"]}
    assert "token" not in str(body) and "storage_key" not in str(body)

    # un file: passa dall'API (da fuori si raggiunge solo l'indirizzo del link, non l'archivio), identico all'originale
    r = _get(client, f"/public/share/{f['token']}/files/{published['document_id']}")
    assert r.status_code == 200 and r.content == pdf2
    assert r.headers["content-disposition"].startswith("attachment;")
    # da guardare nel browser: PDF inline col suo tipo
    v = _get(client, f"/public/share/{f['token']}/files/{published['document_id']}?view=true")
    assert v.status_code == 200 and v.content == pdf2 and v.headers["content-type"] == "application/pdf"
    assert v.headers["content-disposition"].startswith("inline;")
    assert all(x["viewable"] for x in body["files"])
    # il WIP non esce dal link, nemmeno chiedendolo per id
    assert _get(client, f"/public/share/{f['token']}/files/{only_wip['document_id']}").status_code == 404

    # tutto in uno ZIP con elenco.csv
    z = _get(client, f"/public/share/{f['token']}/zip")
    assert z.status_code == 200 and z.headers["content-type"] == "application/zip"
    zf = zipfile.ZipFile(io.BytesIO(z.content))
    rows = list(csv.DictReader(io.StringIO(zf.read("elenco.csv").decode("utf-8-sig")), delimiter=";"))
    assert {r["stato"] for r in rows} == {"SHARED", "PUBLISHED"} and len(zf.namelist()) == 3

    # contatore per chi ha creato la cartella, eventi nel registro
    again = client.get(f"/share-folders/{f['id']}", headers=lead).json()
    assert again["download_count"] == 4 and again["last_download_at"]
    with psycopg.connect(urls.owner) as conn:
        kinds = [r[0] for r in conn.execute(
            "SELECT event_type FROM cde.security_events WHERE details->>'folder' = %s ORDER BY id", [f["id"]])]
    assert kinds[:2] == ["SHARE_FOLDER_CREATED", "SHARE_LINK_OPENED"]
    assert "SHARE_LINK_DOWNLOAD" in kinds and "SHARE_LINK_VIEW" in kinds and "SHARE_LINK_ZIP" in kinds


def test_collegamento_segue_la_revisione_nuova(client, api_world, as_user, worker):  # noqa: F811
    _, w = api_world
    lead = as_user("des_lead")
    first = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, document_ids=[first["document_id"]])
    assert _get(client, f"/public/share/{f['token']}").json()["files"][0]["revision"] == "P01"
    # nuova revisione WIP: il link continua a dare quella condivisa e chi gestisce lo vede
    r = upload(client, lead, w.containers["des_arch"], first["original_filename"], PDF + b"v2", expected="P01")
    assert r.status_code == 200, r.text
    rev2 = r.json()
    worker()
    item = client.get(f"/share-folders/{f['id']}", headers=lead).json()["files"][0]
    assert item["revision"] == "P01" and item["newer_wip"]
    # condivisa anche quella: il link la dà da solo, senza toccare la cartella
    transition(client, lead, rev2["id"], "SHARED", "S2")
    assert _get(client, f"/public/share/{f['token']}").json()["files"][0]["revision"] == "P02"


def test_filigrana_sul_download_dal_link(client, api_world, as_user, worker, watermark):  # noqa: F811
    _, w = api_world
    pdf = real_pdf(2, "Sezione")
    rev = _shared_doc(client, w, as_user, worker, data=pdf)
    f = _create(client, w, as_user("des_lead"), name="Sezioni", document_ids=[rev["document_id"]])
    watermark({"states": ["SHARED"], "text": "Solo per la gara"})
    r = _get(client, f"/public/share/{f['token']}/files/{rev['document_id']}")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    text = "".join(p.extract_text() for p in PdfReader(io.BytesIO(r.content)).pages)
    assert 'Scaricato dal link "Sezioni"' in text and "Solo per la gara" in text
    zf = zipfile.ZipFile(io.BytesIO(_get(client, f"/public/share/{f['token']}/zip").content))
    stamped = zf.read(zf.namelist()[0])
    assert stamped != pdf and "Sezioni" in PdfReader(io.BytesIO(stamped)).pages[0].extract_text()


def test_link_spento_rigenerato_scaduto(client, api_world, as_user, worker):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, document_ids=[rev["document_id"]],
                expires_at=(datetime.now(UTC) + timedelta(days=30)).isoformat())
    url = f"/public/share/{f['token']}"
    assert _get(client, url).status_code == 200

    off = client.patch(f"/share-folders/{f['id']}", headers=lead, json={"link_enabled": False}).json()
    assert off["link_status"] == "DISABLED"
    r = _get(client, url)
    assert r.status_code == 410 and r.json()["error"]["code"] == "link_disabled"
    assert _get(client, f"{url}/files/{rev['document_id']}").status_code == 410
    client.patch(f"/share-folders/{f['id']}", headers=lead, json={"link_enabled": True})

    new = client.post(f"/share-folders/{f['id']}/regenerate", headers=lead).json()
    assert new["token"] != f["token"]
    assert _get(client, url).status_code == 404                                 # il vecchio non vale più
    assert _get(client, f"/public/share/{new['token']}").status_code == 200

    with psycopg.connect(urls.owner) as conn:
        conn.execute("UPDATE cde.share_folders SET expires_at = now() - interval '1 minute' WHERE id = %s", [f["id"]])
    r = _get(client, f"/public/share/{new['token']}")
    assert r.status_code == 410 and r.json()["error"]["code"] == "link_expired"
    assert client.get(f"/share-folders/{f['id']}", headers=lead).json()["link_status"] == "EXPIRED"
    # nessuna scadenza: si riapre
    assert client.patch(f"/share-folders/{f['id']}", headers=lead, json={"clear_expiry": True}).json()["expires_at"] is None
    assert _get(client, f"/public/share/{new['token']}").status_code == 200
    # scadenze fuori misura
    past = client.patch(f"/share-folders/{f['id']}", headers=lead,
                        json={"expires_at": (datetime.now(UTC) - timedelta(days=1)).isoformat()})
    assert past.status_code == 422
    far = client.patch(f"/share-folders/{f['id']}", headers=lead,
                       json={"expires_at": (datetime.now(UTC) + timedelta(days=500)).isoformat()})
    assert far.status_code == 422


def test_link_non_validi_e_limite_di_richieste(client, api_world):
    assert _get(client, "/public/share/corto").status_code == 404
    assert _get(client, "/public/share/" + "A" * 43).status_code == 404
    assert _get(client, "/public/share/" + "A" * 43 + "/zip").status_code == 404
    limiter = client.app.state.services.limiter
    limiter.reset()
    codes = [_get(client, "/public/share/" + "B" * 43).status_code for _ in range(125)]
    assert codes[0] == 404 and codes[-1] == 429
    limiter.reset()


def test_link_con_i_permessi_di_chi_lo_ha_creato(client, api_world, as_user, worker):  # noqa: F811
    urls, w = api_world
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, as_user("des_designer"), document_ids=[rev["document_id"]])
    url = f"/public/share/{f['token']}"
    assert len(_get(client, url).json()["files"]) == 1
    with psycopg.connect(urls.owner) as conn:
        conn.execute("UPDATE cde.users SET status = 'DISABLED' WHERE id = %s", [w.users["des_designer"]])
    try:
        r = _get(client, url)
        assert r.status_code == 410 and r.json()["error"]["code"] == "link_owner_inactive"
    finally:
        with psycopg.connect(urls.owner) as conn:
            conn.execute("UPDATE cde.users SET status = 'ACTIVE' WHERE id = %s", [w.users["des_designer"]])
    assert _get(client, url).status_code == 200


def test_chi_vede_e_chi_cambia(client, api_world, as_user, worker):  # noqa: F811
    _, w = api_world
    lead, designer, admin = as_user("des_lead"), as_user("des_designer"), as_user("com_admin")
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, name="Del capo", document_ids=[rev["document_id"]])

    # un collega non la vede; il Project Admin la vede ma senza il link
    assert client.get(f"/share-folders/{f['id']}", headers=designer).status_code == 404
    assert f["id"] not in {x["id"] for x in client.get(f"/projects/{w.project_id}/share-folders", headers=designer).json()["items"]}
    seen = client.get(f"/share-folders/{f['id']}", headers=admin).json()
    assert not seen["mine"] and seen["token"] is None
    # il Project Admin spegne il link, ma non lo riaccende, non cambia i file e non rigenera
    assert client.patch(f"/share-folders/{f['id']}", headers=admin, json={"link_enabled": False}).status_code == 200
    assert client.patch(f"/share-folders/{f['id']}", headers=admin, json={"link_enabled": True}).status_code == 403
    assert client.patch(f"/share-folders/{f['id']}", headers=admin, json={"name": "Mia"}).status_code == 403
    assert client.post(f"/share-folders/{f['id']}/regenerate", headers=admin).status_code == 403
    assert client.post(f"/share-folders/{f['id']}/documents", headers=admin,
                       json={"document_ids": [rev["document_id"]]}).status_code == 403

    # togliere il collegamento non tocca il documento
    assert client.delete(f"/share-folders/{f['id']}/documents/{rev['document_id']}", headers=lead).status_code == 204
    assert client.get(f"/documents/{rev['document_id']}", headers=lead).status_code == 200
    again = client.post(f"/share-folders/{f['id']}/documents", headers=lead, json={"document_ids": [rev["document_id"]]})
    assert again.json()["added"] == 1
    assert client.get(f"/documents/{rev['document_id']}/share-folders", headers=lead).json()["folder_ids"] == [f["id"]]
    # eliminare la cartella: link finito, documento intatto
    assert client.delete(f"/share-folders/{f['id']}", headers=admin).status_code == 204
    assert _get(client, f"/public/share/{f['token']}").status_code == 404
    assert client.get(f"/documents/{rev['document_id']}", headers=lead).status_code == 200


def test_documenti_non_visibili_o_riservati(client, api_world, as_user, worker, area):  # noqa: F811
    _, w = api_world
    # un WIP di un'altra organizzazione non si collega: per sub1_user non esiste
    wip = upload(client, as_user("des_lead"), w.containers["des_arch"], des_name(), PDF).json()
    r = client.post(f"/projects/{w.project_id}/share-folders", headers=as_user("sub1_user"),
                    json={"name": "Prova", "document_ids": [wip["document_id"]]})
    assert r.status_code in (403, 404)
    # area riservata: anche pubblicato, dal link non esce
    root, _ = area
    admin = as_user("des_admin")
    rev = upload(client, admin, root["id"], des_name(), PDF, title="Offerta riservata").json()
    worker()
    rev = transition(client, admin, rev["id"], "SHARED", "S2").json()
    f = _create(client, w, admin, document_ids=[rev["document_id"]])
    assert not f["files"][0]["available"] and "riservata" in f["files"][0]["reason"]
    assert _get(client, f"/public/share/{f['token']}").json()["files"] == []
    assert _get(client, f"/public/share/{f['token']}/zip").status_code == 404


def test_link_da_fuori_ufficio(client, api_world, api_settings, as_user, worker):  # noqa: F811
    """Dietro un tunnel: "Copia link" usa l'indirizzo pubblico, e IP vero di chi apre il link dall'header del tunnel
    (limite di richieste e registro per persona, non uno solo per tutti)."""
    urls, w = api_world
    lead = as_user("des_lead")
    rev = _shared_doc(client, w, as_user, worker)
    api_settings.share_public_url, api_settings.share_client_ip_header = "https://file.esempio.it/", "cf-connecting-ip"
    try:
        f = _create(client, w, lead, document_ids=[rev["document_id"]])
        assert f["public_base"] == "https://file.esempio.it"
        assert client.get(f"/projects/{w.project_id}/share-folders", headers=lead).json()["public_base"] == "https://file.esempio.it"
        client.cookies.clear()
        r = client.get(f"/public/share/{f['token']}", headers={"CF-Connecting-IP": "203.0.113.7"})
        assert r.status_code == 200
        bad = client.get(f"/public/share/{f['token']}", headers={"CF-Connecting-IP": "non-un-ip"})
        assert bad.status_code == 200                                  # header falso: si usa l'IP di sempre
        with psycopg.connect(urls.owner) as conn:
            ips = [str(x[0]) for x in conn.execute(
                "SELECT ip FROM cde.security_events WHERE event_type = 'SHARE_LINK_OPENED' AND details->>'folder' = %s "
                "ORDER BY id", [f["id"]])]
        assert ips[0] == "203.0.113.7" and ips[1] != "203.0.113.7"
        # limite per IP vero: chi supera il limite si ferma, un altro indirizzo no
        limiter = client.app.state.services.limiter
        limiter.reset()
        codes = [client.get("/public/share/" + "C" * 43, headers={"CF-Connecting-IP": "203.0.113.8"}).status_code
                 for _ in range(121)]
        assert codes[-1] == 429
        assert client.get("/public/share/" + "C" * 43, headers={"CF-Connecting-IP": "203.0.113.9"}).status_code == 404
        limiter.reset()
    finally:
        api_settings.share_public_url, api_settings.share_client_ip_header = None, None


# ---------------------------------------------------------------------
# Password, avvisi a chi condivide, invio per email (0049)
# ---------------------------------------------------------------------
def _pass_cookie(r) -> str:
    """Il cookie del permesso: nel browser vale solo sul percorso /api/public/share/<link>; nei test l'API è senza
    prefisso, quindi lo si rimanda a mano."""
    raw = r.headers["set-cookie"]
    assert "HttpOnly" in raw and "Path=/api/public/share/" in raw and "SameSite=strict" in raw
    return raw.split(";")[0]


def test_link_con_password(client, api_world, as_user, worker):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, document_ids=[rev["document_id"]], password="Gara2027!")
    assert f["has_password"]
    base = f"/public/share/{f['token']}"
    # senza permesso: né elenco, né file, né ZIP
    for path in (base, f"{base}/files/{rev['document_id']}", f"{base}/zip"):
        r = _get(client, path)
        assert r.status_code == 401 and r.json()["error"]["code"] == "password_required", path
    client.cookies.clear()
    wrong = client.post(f"{base}/unlock", json={"password": "sbagliata"})
    assert wrong.status_code == 401 and wrong.json()["error"]["code"] == "password_wrong"
    ok = client.post(f"{base}/unlock", json={"password": "Gara2027!"})
    assert ok.status_code == 200
    cookie = _pass_cookie(ok)
    client.cookies.clear()
    assert client.get(base, headers={"Cookie": cookie}).status_code == 200
    assert client.get(f"{base}/files/{rev['document_id']}", headers={"Cookie": cookie}).status_code == 200
    # il permesso vale solo per quel link
    other = _create(client, w, lead, document_ids=[rev["document_id"]], password="Altra-pass1")
    client.cookies.clear()
    assert client.get(f"/public/share/{other['token']}", headers={"Cookie": cookie}).status_code == 401
    # password cambiata: il permesso di prima non vale più; tolta: link libero
    client.patch(f"/share-folders/{f['id']}", headers=lead, json={"password": "Nuova-pass1"})
    client.cookies.clear()
    assert client.get(base, headers={"Cookie": cookie}).status_code == 401
    assert client.patch(f"/share-folders/{f['id']}", headers=lead, json={"password": "corta"}).status_code == 422
    free = client.patch(f"/share-folders/{f['id']}", headers=lead, json={"clear_password": True}).json()
    assert not free["has_password"]
    assert _get(client, base).status_code == 200
    # il Project Admin non mette né toglie password
    assert client.patch(f"/share-folders/{f['id']}", headers=as_user("com_admin"),
                        json={"password": "Admin-pass1"}).status_code == 403
    with psycopg.connect(urls.owner) as conn:
        kinds = {r[0] for r in conn.execute(
            "SELECT event_type FROM cde.security_events WHERE details->>'folder' = %s", [f["id"]])}
    assert {"SHARE_LINK_PASSWORD_WRONG", "SHARE_LINK_PASSWORD_SET", "SHARE_LINK_PASSWORD_REMOVED"} <= kinds


def test_tentativi_di_password_limitati(client, api_world, as_user, worker):  # noqa: F811
    _, w = api_world
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, as_user("des_lead"), document_ids=[rev["document_id"]], password="Gara2027!")
    client.app.state.services.limiter.reset()
    codes = [client.post(f"/public/share/{f['token']}/unlock", json={"password": f"prova{i}"}).status_code
             for i in range(11)]
    assert codes[:10] == [401] * 10 and codes[10] == 429
    client.app.state.services.limiter.reset()


def _avvisi_link(client, h, folder_id):
    items = client.get("/notifications", headers=h, params={"limit": 200}).json()["items"]
    return [n for n in items if n["kind"] == "SHARE_LINK_USED" and n["data"].get("share_folder_id") == folder_id]


def test_avviso_a_chi_condivide(client, api_world, as_user, worker):  # noqa: F811
    _, w = api_world
    lead = as_user("des_lead")
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, name="Per il fornitore", document_ids=[rev["document_id"]])
    _get(client, f"/public/share/{f['token']}")
    assert _avvisi_link(client, lead, f["id"]) == []                  # aprire la pagina non avvisa
    for _ in range(3):
        _get(client, f"/public/share/{f['token']}/files/{rev['document_id']}")
    avvisi = _avvisi_link(client, lead, f["id"])
    assert len(avvisi) == 1                                            # un solo avviso finché non si legge
    assert "Per il fornitore" in avvisi[0]["title"] and "Scaricato" in avvisi[0]["body"]
    assert avvisi[0]["link"] == f"/progetti/{w.project_id}/link/{f['id']}"
    # spento per questa cartella: nessun avviso in più
    client.post(f"/notifications/{avvisi[0]['id']}/read", headers=lead)
    off = client.patch(f"/share-folders/{f['id']}", headers=lead, json={"notify_on_access": False}).json()
    assert off["notify_on_access"] is False
    _get(client, f"/public/share/{f['token']}/zip")
    assert len(_avvisi_link(client, lead, f["id"])) == 1


def test_link_mandato_per_email(client, api_world, api_settings, as_user, worker):  # noqa: F811
    urls, w = api_world
    lead = as_user("des_lead")
    rev = _shared_doc(client, w, as_user, worker)
    f = _create(client, w, lead, name="Tavole gara", document_ids=[rev["document_id"]], password="Gara2027!",
                expires_at=(datetime.now(UTC) + timedelta(days=30)).isoformat())
    outbox = client.app.state.services.mailer.outbox
    before = len(outbox)
    api_settings.share_public_url = "https://file.esempio.it"
    try:
        r = client.post(f"/share-folders/{f['id']}/send", headers=lead,
                        json={"emails": ["Cliente@Esempio.it", "cliente@esempio.it", "fornitore@esempio.com"],
                              "message": "Ecco le tavole aggiornate."})
    finally:
        api_settings.share_public_url = None
    assert r.status_code == 200, r.text
    assert r.json()["sent"] == 2 and r.json()["sends"][0]["recipients"] == ["cliente@esempio.it", "fornitore@esempio.com"]
    mails = outbox[before:]
    assert sorted(m.to for m in mails) == ["cliente@esempio.it", "fornitore@esempio.com"]
    body = mails[0].body
    assert f"https://file.esempio.it/condiviso/{f['token']}" in body and "Ecco le tavole aggiornate." in body
    assert "Tavole gara" in mails[0].subject and "password" in body and "Gara2027!" not in body
    # solo chi ha creato la cartella, solo con il link attivo, indirizzi validi
    assert client.post(f"/share-folders/{f['id']}/send", headers=as_user("com_admin"),
                       json={"emails": ["x@esempio.it"]}).status_code == 403
    assert client.post(f"/share-folders/{f['id']}/send", headers=lead, json={"emails": ["non-una-email"]}).status_code == 422
    client.patch(f"/share-folders/{f['id']}", headers=lead, json={"link_enabled": False})
    assert client.post(f"/share-folders/{f['id']}/send", headers=lead,
                       json={"emails": ["x@esempio.it"]}).status_code == 409
    with psycopg.connect(urls.owner) as conn:
        ev = conn.execute("SELECT details FROM cde.security_events WHERE event_type = 'SHARE_LINK_SENT' "
                          "AND details->>'folder' = %s", [f["id"]]).fetchone()[0]
    assert ev["recipients"] == 2
