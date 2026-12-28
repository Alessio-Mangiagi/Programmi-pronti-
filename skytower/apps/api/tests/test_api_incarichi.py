# "><(((º> sabusabu <º)))><"
"""Incarichi e persone dei ruoli in attesa (migrazione 0049, richiesta dell'utente del 28/12/2026).

- Incarichi: un task si assegna a persone e/o ruoli; con più persone ``INSIEME`` (un task, uno stato) o
  ``A_CIASCUNO`` (una copia per persona, legate da ``incarico_id``, avanzamento per chi l'ha dato).
- Persone in attesa: una persona destinata a un ruolo per email entra nel ruolo appena il suo account esiste
  (invito qui), senza che nessuno debba ripassare; dalla rotta /suite/.../struttura arrivano i membri dei gruppi.
"""
from __future__ import annotations

import uuid

from test_api_naming_auto import as_user  # noqa: F401 - fixture riusata
from test_api_suite import come


def _ruolo(client, h, project_id, persone=()):
    codice = f"DIST_PROVA_{uuid.uuid4().hex[:6].upper()}"
    r = client.post(f"/projects/{project_id}/roles", headers=h, json={"code": codice, "name": f"Gruppo {codice}", "permissions": []})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    for u in persone:
        assert client.post(f"/projects/{project_id}/members", headers=h,
                           json={"user_id": str(u), "role_id": rid}).status_code == 201
    return rid


def test_incarico_a_ciascuno_e_insieme(client, api_world, as_user):  # noqa: F811
    _, w = api_world
    admin, im, lead, sub = as_user("com_admin"), as_user("com_im"), as_user("des_lead"), as_user("sub1_user")
    rid = _ruolo(client, admin, w.project_id, [w.users["des_lead"], w.users["sub1_user"]])

    # a ciascuno, al ruolo: una copia per persona, legate dallo stesso incarico
    r = client.post(f"/projects/{w.project_id}/team-tasks", headers=im,
                    json={"title": "Verifica tavole di cantiere", "role_ids": [rid], "modo": "A_CIASCUNO", "items": ["Pianta"]})
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["incarico"]["totale"] == 2 and t["incarico_totale"] == 2 and t["incarico_fatti"] == 0
    copie = client.get(f"/projects/{w.project_id}/team-tasks?incarico={t['incarico']['id']}", headers=im).json()
    assert len(copie) == 2 and sorted(len(c["assignees"]) for c in copie) == [1, 1]
    assert {c["assignees"][0]["name"] for c in copie} == {"Des Lead", "Sub1 User"}
    assert all(c["items_total"] == 1 for c in copie)

    # chi lo riceve vede solo la sua copia; quando la chiude, chi l'ha dato vede 1/2
    mia = client.get(f"/projects/{w.project_id}/team-tasks?vista=assegnati_a_me", headers=lead).json()
    mia = [x for x in mia if x["incarico_id"] == t["incarico"]["id"]]
    assert len(mia) == 1 and mia[0]["incarico_totale"] == 1
    assert client.patch(f"/team-tasks/{mia[0]['id']}", headers=lead, json={"status": "DONE"}).status_code == 200
    vista = client.get(f"/team-tasks/{copie[0]['id']}", headers=im).json()
    assert vista["incarico_fatti"] == 1 and vista["incarico_totale"] == 2
    # l'altra persona non vede la copia di Des Lead
    assert client.get(f"/team-tasks/{mia[0]['id']}", headers=sub).status_code == 404

    # insieme, ruolo + una persona in piu' (senza doppioni): un task solo con tre persone, nessun incarico
    r = client.post(f"/projects/{w.project_id}/team-tasks", headers=im,
                    json={"title": "Riunione di coordinamento", "role_ids": [rid],
                          "assignee_ids": [str(w.users["des_lead"]), str(w.users["com_dl"])]})
    assert r.status_code == 201, r.text
    assert len(r.json()["assignees"]) == 3 and r.json()["incarico"] is None and r.json()["incarico_id"] is None

    # da uno a uno: a ciascuno con una sola persona e' un task normale
    r = client.post(f"/projects/{w.project_id}/team-tasks", headers=im,
                    json={"title": "Solo per Des", "assignee_ids": [str(w.users["des_lead"])], "modo": "A_CIASCUNO"})
    assert r.status_code == 201 and r.json()["incarico"] is None

    # un ruolo senza persone non basta
    vuoto = _ruolo(client, admin, w.project_id)
    r = client.post(f"/projects/{w.project_id}/team-tasks", headers=im, json={"title": "Nessuno", "role_ids": [vuoto]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "no_assignees"


def test_persona_in_attesa_entra_nel_ruolo_quando_ha_l_account(client, api_world, as_user):  # noqa: F811
    _, w = api_world
    admin = as_user("com_admin")
    rid = _ruolo(client, admin, w.project_id)
    email = f"nuova.{uuid.uuid4().hex[:6]}@com.example"

    # nessun account: resta in attesa, la matrice la mostra
    r = client.post(f"/projects/{w.project_id}/roles/{rid}/in-attesa", headers=admin, json={"email": email.upper(), "nome": "Nuova Persona"})
    assert r.status_code == 201 and r.json() == {"email": email, "esito": "in attesa"}
    riga = next(x for x in client.get(f"/projects/{w.project_id}/permission-matrix", headers=admin).json()["roles"] if x["role_id"] == rid)
    assert riga["in_attesa"] == [{"email": email, "nome": "Nuova Persona", "origine": "manuale"}]
    # solo il Project Admin
    assert client.post(f"/projects/{w.project_id}/roles/{rid}/in-attesa", headers=as_user("com_im"),
                       json={"email": "x@com.example"}).status_code in (403, 404)

    # l'account nasce (invito dell'organizzazione partecipante): entra nel ruolo da solo, l'attesa sparisce
    r = client.post(f"/organizations/{w.orgs['COM']}/users", headers=admin,
                    json={"email": email, "first_name": "Nuova", "last_name": "Persona"})
    assert r.status_code == 202, r.text
    membri = client.get(f"/projects/{w.project_id}/members", headers=admin).json()
    assert any(m["email"] == email and m["role_id"] == rid for m in membri)
    riga = next(x for x in client.get(f"/projects/{w.project_id}/permission-matrix", headers=admin).json()["roles"] if x["role_id"] == rid)
    assert riga["in_attesa"] == []

    # chi ha gia' l'account entra subito; togliere un'attesa che non c'e' e' 404
    r = client.post(f"/projects/{w.project_id}/roles/{rid}/in-attesa", headers=admin, json={"email": w.emails["com_dl"]})
    assert r.json()["esito"] == "creato"
    assert client.delete(f"/projects/{w.project_id}/roles/{rid}/in-attesa/{email}", headers=admin).status_code == 404


def test_struttura_porta_le_persone_dei_gruppi(client, api_world, tmp_path, monkeypatch):
    from cde_api.modules import suite
    _, w = api_world
    monkeypatch.setattr(suite.suite_link, "FILE_COMMESSE", tmp_path / "commesse.json")
    commessa = f"7{uuid.uuid4().int % 100:02d}-{uuid.uuid4().int % 1000:03d}"
    assert client.post("/suite/commesse", headers=come(w), json={"codice": commessa, "nome": "Gruppi di prova"}).status_code == 201
    esterna = f"esterna.{uuid.uuid4().hex[:6]}@altra.example"
    corpo = {"gruppi": [{"nome": "PM", "tipo": "distribuzione",
                         "persone": [{"email": w.emails["com_dl"], "nome": "Com DL"}, {"email": esterna, "nome": "Esterna"}]}]}
    url = f"/suite/commesse/{commessa}/struttura"

    r = client.post(url, headers=come(w), json={**corpo, "prova": True})
    assert sorted(p["esito"] for p in r.json()["persone"]) == ["da creare", "da creare"]
    r = client.post(url, headers=come(w), json=corpo)
    assert r.status_code == 200, r.text
    esiti = {p["email"]: p["esito"] for p in r.json()["persone"]}
    assert esiti == {w.emails["com_dl"]: "creato", esterna: "in attesa"}
    # di nuovo: chi e' nel ruolo resta, l'esterna resta in attesa (nessun doppione)
    r = client.post(url, headers=come(w), json=corpo)
    esiti = {p["email"]: p["esito"] for p in r.json()["persone"]}
    assert esiti == {w.emails["com_dl"]: "esistente", esterna: "in attesa"}
