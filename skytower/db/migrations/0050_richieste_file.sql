-- "><(((º> sabusabu <º)))><"
-- depends: 0049_link_password_avvisi_email
-- =====================================================================
-- CDE ISO 19650 — Migrazione 0050: ricevere file da clienti e fornitori con un link (ADR-61)
--
-- Richiesta dell'utente del 07/12/2026 (scelta «Ricevere file»): il contrario delle cartelle condivise. Un link
-- con cui clienti e fornitori CARICANO documenti senza account:
--   * una RICHIESTA DI FILE appartiene a una commessa e a chi la crea, e indica la cartella del CDE dove i file
--     finiranno una volta accettati (serve il permesso di scrivere lì);
--   * chi apre il link scrive il proprio nome (e se vuole email e una nota) e carica i file. Ogni file passa
--     dall'ANTIVIRUS appena arriva: se è infetto non viene salvato. I file puliti stanno in una casella
--     «Ricevuti», FUORI dal CDE (prefisso inbox/ dell'archivio): nessuno li vede nelle cartelle finché chi ha
--     creato la richiesta non li ACCETTA (diventano documenti WIP della cartella, con il naming della commessa,
--     a nome di chi accetta) o li SCARTA;
--   * il link agisce a nome di chi ha creato la richiesta, come quello delle cartelle condivise: se non può più
--     scrivere nella cartella, il link non accetta più file;
--   * scadenza, spegnimento, link nuovo, avviso a chi l'ha creata quando arrivano file, registro di tutto.
-- =====================================================================

CREATE TABLE cde.file_requests (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid        NOT NULL REFERENCES cde.projects (id) ON DELETE CASCADE,
  container_id      uuid        NOT NULL REFERENCES cde.containers (id),
  name              text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  note              text        NOT NULL DEFAULT '' CHECK (length(note) <= 2000),   -- istruzioni per chi carica
  created_by        uuid        NOT NULL REFERENCES cde.users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  token_hash        bytea       NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  token_encrypted   bytea       NOT NULL,
  link_enabled      boolean     NOT NULL DEFAULT true,
  expires_at        timestamptz,
  disabled_by       uuid        REFERENCES cde.users (id),
  disabled_at       timestamptz,
  notify_on_upload  boolean     NOT NULL DEFAULT true,
  received_count    integer     NOT NULL DEFAULT 0,
  last_received_at  timestamptz
);
CREATE INDEX ix_file_requests_project ON cde.file_requests (project_id, created_at DESC);

CREATE TABLE cde.file_request_uploads (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id          uuid        NOT NULL REFERENCES cde.file_requests (id) ON DELETE CASCADE,
  uploader_name       text        NOT NULL CHECK (length(btrim(uploader_name)) BETWEEN 1 AND 200),
  uploader_email      text        CHECK (uploader_email IS NULL OR length(uploader_email) <= 254),
  uploader_note       text        NOT NULL DEFAULT '' CHECK (length(uploader_note) <= 2000),
  original_filename   text        NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 255),
  size_bytes          bigint      NOT NULL CHECK (size_bytes > 0),
  content_type        text        NOT NULL,
  sha256              bytea       NOT NULL CHECK (length(sha256) = 32),
  storage_key         text        NOT NULL,
  storage_version_id  text,
  scan_detail         text        NOT NULL DEFAULT 'OK',
  received_at         timestamptz NOT NULL DEFAULT now(),
  ip                  inet,
  status              text        NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'ACCEPTED', 'REJECTED')),
  decided_by          uuid        REFERENCES cde.users (id),
  decided_at          timestamptz,
  document_id         uuid        REFERENCES cde.documents (id) ON DELETE SET NULL,
  CONSTRAINT file_request_uploads_decided CHECK ((status = 'RECEIVED') = (decided_at IS NULL))
);
CREATE INDEX ix_file_request_uploads ON cde.file_request_uploads (request_id, received_at DESC);

-- ---------------------------------------------------------------- funzioni
CREATE FUNCTION cde.file_request_resolve(p_hash bytea)
RETURNS TABLE (id uuid, project_id uuid, container_id uuid, created_by uuid, name text, note text,
               link_enabled boolean, expires_at timestamptz, owner_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  SELECT r.id, r.project_id, r.container_id, r.created_by, r.name, r.note, r.link_enabled, r.expires_at,
         (u.status = 'ACTIVE') AS owner_active
  FROM file_requests r JOIN users u ON u.id = r.created_by
  WHERE r.token_hash = p_hash
$$;

-- File ricevuto: contatore e avviso a chi ha creato la richiesta (uno solo finché non lo legge). Come per le
-- cartelle condivise, avvisa solo se chi chiama è chi l'ha creata, cioè la transazione del link.
CREATE FUNCTION cde.file_request_received(p_request uuid, p_what text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
DECLARE
  r file_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM file_requests WHERE id = p_request;
  IF NOT FOUND OR r.created_by IS DISTINCT FROM current_app_user() THEN
    RETURN;
  END IF;
  UPDATE file_requests SET received_count = received_count + 1, last_received_at = now() WHERE id = p_request;
  IF r.notify_on_upload THEN
    PERFORM notify_once(r.created_by, r.project_id, 'FILE_REQUEST_RECEIVED', 'file_request_id', r.id,
                        format('File ricevuti: «%s»', r.name), left(p_what, 400),
                        format('/progetti/%s/link/ricevi/%s', r.project_id, r.id));
  END IF;
END $$;

-- ---------------------------------------------------------------- RLS e privilegi
-- Visibilità come le cartelle condivise (0048): chi l'ha creata (membro della commessa) o il Project Admin
ALTER TABLE cde.file_requests        ENABLE ROW LEVEL SECURITY;
ALTER TABLE cde.file_request_uploads ENABLE ROW LEVEL SECURITY;

CREATE POLICY file_requests_select ON cde.file_requests FOR SELECT TO cde_app
  USING (cde.share_folder_visible(project_id, created_by));
CREATE POLICY file_requests_insert ON cde.file_requests FOR INSERT TO cde_app
  WITH CHECK (created_by = cde.current_app_user()
              AND cde.has_permission(cde.current_app_user(), container_id, 'WRITE'));
CREATE POLICY file_requests_update ON cde.file_requests FOR UPDATE TO cde_app
  USING (cde.share_folder_visible(project_id, created_by))
  WITH CHECK (cde.share_folder_visible(project_id, created_by));
CREATE POLICY file_requests_delete ON cde.file_requests FOR DELETE TO cde_app
  USING (cde.share_folder_visible(project_id, created_by));

CREATE POLICY file_request_uploads_select ON cde.file_request_uploads FOR SELECT TO cde_app
  USING (EXISTS (SELECT 1 FROM cde.file_requests r WHERE r.id = request_id));
-- Dal link (che gira con l'utente di chi ha creato la richiesta), solo nella sua richiesta
CREATE POLICY file_request_uploads_insert ON cde.file_request_uploads FOR INSERT TO cde_app
  WITH CHECK (status = 'RECEIVED' AND EXISTS (SELECT 1 FROM cde.file_requests r WHERE r.id = request_id
                                               AND r.created_by = cde.current_app_user()));
CREATE POLICY file_request_uploads_update ON cde.file_request_uploads FOR UPDATE TO cde_app
  USING (EXISTS (SELECT 1 FROM cde.file_requests r WHERE r.id = request_id))
  WITH CHECK (EXISTS (SELECT 1 FROM cde.file_requests r WHERE r.id = request_id));

REVOKE ALL ON cde.file_requests, cde.file_request_uploads FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON cde.file_requests TO cde_app;
GRANT UPDATE (name, note, container_id, link_enabled, expires_at, disabled_by, disabled_at, token_hash,
              token_encrypted, notify_on_upload, updated_at) ON cde.file_requests TO cde_app;
GRANT SELECT, INSERT ON cde.file_request_uploads TO cde_app;
GRANT UPDATE (status, decided_by, decided_at, document_id) ON cde.file_request_uploads TO cde_app;

REVOKE ALL ON FUNCTION cde.file_request_resolve(bytea), cde.file_request_received(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cde.file_request_resolve(bytea), cde.file_request_received(uuid, text) TO cde_app;
