<!-- "><(((º> sabusabu <º)))><" -->

# Segnalazione a Trimble / Viewpoint — file vuoti caricati con l'API pubblica

Testo pronto da mandare al supporto di Viewpoint For Projects (support@4projects.com, oppure
dal portale di assistenza Trimble). È in inglese perché il supporto è internazionale.

**Prima di mandarla:**

- completare le righe tra parentesi quadre (mittente, nome dell'azienda/tenant se lo chiedono);
- **non allegare il file HAR**: contiene la sessione di Viewpoint dell'utente (cookie e token);
- se chiedono un file di prova, allegare `Protocollo DMS 195-137-4.xlsx` (988.725 byte), che non
  contiene dati riservati da proteggere più di quanto già presente su Viewpoint.

Dati verificati in sola lettura con l'API il 23/12/2026 e ricontrollati il **28/12/2026**: i file
caricati via API sono ancora a 0 byte dopo 5 giorni. Il **29/12/2026** aggiunta una prova nuova (zip, stesso
esito) e le prove del POC Python del 23/12. Quadro in italiano: [RICHIESTE-TRIMBLE.md](RICHIESTE-TRIMBLE.md);
cosa dicono documentazione e link: [VERIFICA-FILE-VUOTI-VIEWPOINT.md](VERIFICA-FILE-VUOTI-VIEWPOINT.md).

---

**Subject:** Public API uploads (POST /documents/{id}/files + S3 PUT) always end up as 0-byte files — EU tenant

Hello,

we are integrating our document management system with Viewpoint For Projects (EU region) through
the public REST API (`https://eu-apiv2.vfp.trimble.com`, authentication via STS
`https://eu-api.vfp.trimble.com/STS`). Downloads, browsing and document creation work correctly,
but **every file uploaded through the API is stored with Size 0**, while the very same file
uploaded from the web application is stored correctly.

**Steps we follow (exactly as documented in the Swagger)**

1. `POST /vfp/api/v3/documents` → new document with its first revision (OK).
2. `GET /vfp/api/v2/documents/{id}` → ETag.
3. `POST /vfp/api/v1/documents/{id}/files` with body `{"FileName": "<name>.xlsx"}` and
   `If-Match: <ETag>` → we receive the pre-signed S3 URL (OK).
4. `PUT <pre-signed URL>` with the file bytes and `Content-Length` → **S3 answers 200**.

We also tried: setting `Content-Type` to the xlsx MIME type, and the multipart flow
(`/files/multipart` with one part + `/files/completemultipartupload`, which returned **524**).

**What happens**

- The file record is created with `Status: ACTV` and `Size: "0"` **at the same moment as the
  `POST /files` call**, and it never changes. According to the Swagger the file should stay
  *Pending* while the upload is processed and then show its real size: it never goes through
  *Pending*. Checked again on 2026-12-28: five days later the files are still 0 bytes.
- Downloading it gives an empty file, or `GET .../files/{fileId}/bloburl` returns **500**.

**Comparison with the web application (same file, same project)**

| | Uploaded from the web app | Uploaded through the public API |
|---|---|---|
| File | Protocollo DMS 195-137-4.xlsx, 988,725 bytes | same file, 988,725 bytes sent to S3 |
| Document id | `3a77de36-4165-49b9-be69-400700560062` | `cce11fe4-d6b2-420f-938e-400694811031` |
| Date (UTC) | 2026-12-23 09:06 | 2026-12-22 17:08 |
| Size shown by `GET` | `"988725"` | `"0"` |
| Download through the API | identical to the original (same SHA-256) | empty / error |

So downloading through the API works, and the tenant accepts the file from the web app; only
the processing of API uploads fails.

**Latest reproduction: 2026-12-29 (times in UTC)**

| Item | Value |
|---|---|
| File | `.zip`, 147,460 bytes, single-part upload |
| Document id | `04a3325b-c63f-4969-a55f-400752620254` |
| Revision id | `859be54f-e040-47eb-9115-400752620265` |
| File id | `020eaa01-2eeb-405c-b187-400752620368` |
| Document created | 09:43:22.750 |
| File record created and last updated | 09:43:23.700 (both, never updated afterwards) |
| S3 `PUT` completed successfully | by 09:43:25.4 |
| Checked at 09:52 and 10:08 | `Size: "0"`, `Status: ACTV`; `bloburl` → 500, `ApiCode 5000` |

**The S3 `PUT` seems to have no effect at all**

On 2026-12-23 we ran the same steps with two other clients, a Python script and Bruno (your API
calls only, no code of ours), with the same result. We then requested an upload URL and
deliberately did **not** send any file: the resulting file record looks exactly the same
(`ACTV`, 0 bytes, created = last updated, `bloburl` 500). So the state we see after a real upload
is the one created by `POST /files`; the arrival of the bytes on S3 is apparently never picked up.

| Test (2026-12-23) | Document id |
|---|---|
| Python client | `dfa15572-6104-4aa4-9afc-400701509767` |
| Bruno | `de2a455a-f62c-416b-bd34-400701519316` |
| Upload URL requested, no `PUT` sent | `1fd4cab3-2a07-4390-a35d-400701599575` |

Other documents affected (all `Size: "0"`, `Status: ACTV`):

- `14c43210-16a9-4459-9500-400694754306` — Commesse Alyante.xlsx (2026-12-22)
- `1848d3a1-5bda-4631-96d1-400700614983` — 100,128 bytes sent (2026-12-23 09:15 UTC), later
  removed during our clean-up

Request ids of `bloburl` calls that returned 500:

- `9850e6f5-58ea-4a6e-ac99-3ecbed1c5fd4`
- `45ba6e41-226f-4ddd-936c-30fb45c8f6fd`
- `7d37a061-4193-4a65-ae4f-046328906055`
- `08471f30-8a1b-4383-bdad-ca5159be9d0e`
- `23a78323-c4aa-4d49-b827-243dc8939f5b`
- `5b46b5c4-e417-423e-8661-0ea996869f80`
- `3f31830e-3251-4926-b845-5e815b4ede18`
- `17f754f9-836d-4bc5-955c-ad975d4e0a1b` (test without `PUT`)
- `b6b53c1b-f9e0-4bec-8742-b5f0a8e7489c` (2026-12-29, about 09:52 UTC)
- `221ff277-5357-44ca-9c56-1e78f848991e` (2026-12-29, about 10:08 UTC)

**Our questions**

1. Is there a step missing after the S3 `PUT` (a "complete" or "confirm" call for single-part
   uploads) that the Swagger does not show? Or is the upload processing disabled / failing for
   our tenant?
2. Why does `POST /files/completemultipartupload` time out with **524**?
3. Is STS authentication (username/password, application id) allowed for uploads, or are
   uploads supported only with OAuth tokens? The Swagger only declares OAuth2 (authorization code)
   and does not mention STS.
4. Could you register an **OAuth client for our integration** (Authorization Code + PKCE, scopes
   `openid offline_access vfp.fullaccess`) with redirect URI
   `http://localhost:3011/api/vfp/ritorno`? We tried the web client `vfpweb-eu`, but it
   correctly rejects any redirect URI other than its own. Please also confirm the token endpoint
   (we assume `https://identity-eu.team.viewpoint.com/connect/token`, but the EU Swagger says
   `https://api-eu.vfp.viewpoint.com/token`, and we could not reach that host on 2026-12-29).
5. Is this a known issue in the EU region? We found no mention of it in the Swagger.

We can repeat the upload at any time and send you the exact timestamps.

Thank you,
[Name Surname]
[Company] — [phone / email]

---

## Dopo la risposta

- Se manca un passo dopo il PUT: aggiungerlo in `mandaFile` / `putDiretto` di `src/trimble/vfp.js`
  e riprovare nella commessa di test.
- Se arriva il client OAuth: nel `.env` `VFP_ACCESSO=trimble`, `VFP_CLIENT_ID=…`
  (eventuale `VFP_CLIENT_SECRET`), `VFP_TOKEN_URL` come indicato da loro; poi «Accedi» dal Ponte
  e caricamento di prova.
- Solo dopo un caricamento di prova pieno: `PROTOCOLLO_AUTOMATICO=1`.
