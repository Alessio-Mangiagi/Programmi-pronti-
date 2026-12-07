-- "><(((º> sabusabu <º)))><"
-- depends: 0047_discussioni_task
-- =====================================================================
-- CDE ISO 19650 — Migrazione 0048: cartelle condivise con un link (ADR-60)
--
-- Richiesta dell'utente del 07/12/2026: "il sistema deve essere semplice da usare. Bisogna creare delle cartelle
-- dove i file vengono solo linkati per essere condivisi tramite link e scaricabili senza dover entrare nel
-- programma".
--   * una CARTELLA CONDIVISA appartiene a una commessa e a chi la crea; contiene solo COLLEGAMENTI a documenti
--     del CDE (nessuna copia del file): togliere un documento dalla cartella non tocca il documento;
--   * il collegamento è al DOCUMENTO, non a una revisione: il link dà sempre l'ultima revisione CONDIVISA o
--     PUBBLICATA (ISO 19650: il WIP non esce dal gruppo di lavoro). Quando una revisione nuova passa a SHARED o
--     PUBLISHED, chi ha il link la trova senza che nessuno rifaccia nulla;
--   * il LINK (un segreto casuale di 256 bit) apre una pagina pubblica: elenco dei file e "Scarica"/"Scarica tutto",
--     senza account. Nel database c'è l'impronta SHA-256 del segreto (per trovarlo) e il segreto cifrato con la
--     KMS (perché chi l'ha creato possa ricopiarlo quando vuole). Scadenza facoltativa, si spegne e si riaccende,
--     si rigenera (il vecchio smette subito di funzionare);
--   * il link agisce A NOME DI CHI HA CREATO LA CARTELLA: ogni file si ricontrolla con i suoi permessi di oggi
--     (utente attivo, membro della commessa, permesso di scaricare). Se esce dalla commessa o perde il permesso,
--     il link smette di dare quei file. Le aree riservate non si condividono mai con un link;
--   * la cartella la vede e la cambia chi l'ha creata; il Project Admin le vede tutte e può spegnere un link o
--     eliminare una cartella (controllo sulla commessa), ma non aggiungere file a nome di un altro.
-- =====================================================================

CREATE TABLE cde.share_folders (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid        NOT NULL REFERENCES cde.projects (id) ON DELETE CASCADE,
  name              text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  -- messaggio facoltativo mostrato in cima alla pagina pubblica ("Tavole per la gara, rev. di ottobre")
  note              text        NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  created_by        uuid        NOT NULL REFERENCES cde.users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  token_hash        bytea       NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  token_encrypted   bytea       NOT NULL,
  link_enabled      boolean     NOT NULL DEFAULT true,
  expires_at        timestamptz,                       -- NULL = nessuna scadenza
  disabled_by       uuid        REFERENCES cde.users (id),
  disabled_at       timestamptz,
  download_count    integer     NOT NULL DEFAULT 0,    -- file scaricati dal link (uno ZIP conta i suoi file)
  last_download_at  timestamptz
);
CREATE INDEX ix_share_folders_project ON cde.share_folders (project_id, created_at DESC);
CREATE INDEX ix_share_folders_owner ON cde.share_folders (created_by);

CREATE TABLE cde.share_folder_items (
  folder_id    uuid        NOT NULL REFERENCES cde.share_folders (id) ON DELETE CASCADE,
  document_id  uuid        NOT NULL REFERENCES cde.documents (id) ON DELETE CASCADE,
  added_by     uuid        NOT NULL REFERENCES cde.users (id),
  added_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (folder_id, document_id)
);
CREATE INDEX ix_share_folder_items_document ON cde.share_folder_items (document_id);

-- =====================================================================
-- Funzioni
-- =====================================================================
-- Chi ha creato la cartella (ancora membro della commessa) o il Project Admin
CREATE FUNCTION cde.share_folder_visible(p_project uuid, p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  SELECT (p_owner = current_app_user() AND is_project_member(current_app_user(), p_project))
      OR has_project_permission(current_app_user(), p_project, 'ADMIN', 'PROJECT')
$$;

-- La cartella è mia (solo chi l'ha creata aggiunge e toglie file: il link scarica con i suoi permessi)
CREATE FUNCTION cde.share_folder_mine(p_folder uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM share_folders f WHERE f.id = p_folder AND f.created_by = current_app_user()
                   AND is_project_member(current_app_user(), f.project_id))
$$;

-- Pagina pubblica: chi apre il link non ha un utente, quindi la RLS non gli mostrerebbe nulla. Questa funzione
-- trova la cartella dall'impronta del segreto e restituisce solo ciò che serve per proseguire a nome di chi
-- l'ha creata (l'API apre poi una transazione con il suo utente e la RLS di sempre).
CREATE FUNCTION cde.share_link_resolve(p_hash bytea)
RETURNS TABLE (id uuid, project_id uuid, created_by uuid, name text, note text, link_enabled boolean,
               expires_at timestamptz, owner_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  SELECT f.id, f.project_id, f.created_by, f.name, f.note, f.link_enabled, f.expires_at,
         (u.status = 'ACTIVE') AS owner_active
  FROM share_folders f JOIN users u ON u.id = f.created_by
  WHERE f.token_hash = p_hash
$$;

-- Conta i file scaricati dal link (per chi l'ha creato: "scaricato 12 volte, l'ultima ieri")
CREATE FUNCTION cde.share_link_count(p_folder uuid, p_files integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  UPDATE share_folders SET download_count = download_count + greatest(p_files, 0), last_download_at = now()
  WHERE id = p_folder
$$;

-- =====================================================================
-- RLS e privilegi
-- =====================================================================
ALTER TABLE cde.share_folders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE cde.share_folder_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY share_folders_select ON cde.share_folders FOR SELECT TO cde_app
  USING (cde.share_folder_visible(project_id, created_by));
CREATE POLICY share_folders_insert ON cde.share_folders FOR INSERT TO cde_app
  WITH CHECK (created_by = cde.current_app_user()
              AND cde.has_project_permission(cde.current_app_user(), project_id, 'DOWNLOAD', NULL));
-- Chi l'ha creata cambia tutto; il Project Admin la vede e può spegnere il link (colonne limitate dai GRANT)
CREATE POLICY share_folders_update ON cde.share_folders FOR UPDATE TO cde_app
  USING (cde.share_folder_visible(project_id, created_by))
  WITH CHECK (cde.share_folder_visible(project_id, created_by));
CREATE POLICY share_folders_delete ON cde.share_folders FOR DELETE TO cde_app
  USING (cde.share_folder_visible(project_id, created_by));

CREATE POLICY share_folder_items_select ON cde.share_folder_items FOR SELECT TO cde_app
  USING (EXISTS (SELECT 1 FROM cde.share_folders f WHERE f.id = folder_id));      -- RLS della cartella
-- Si collega solo un documento che chi crea la cartella vede (sotto la sua RLS) e della stessa commessa
CREATE POLICY share_folder_items_insert ON cde.share_folder_items FOR INSERT TO cde_app
  WITH CHECK (added_by = cde.current_app_user() AND cde.share_folder_mine(folder_id)
              AND EXISTS (SELECT 1 FROM cde.documents d JOIN cde.share_folders f ON f.id = folder_id
                          WHERE d.id = document_id AND d.project_id = f.project_id));
CREATE POLICY share_folder_items_delete ON cde.share_folder_items FOR DELETE TO cde_app
  USING (cde.share_folder_mine(folder_id));

REVOKE ALL ON cde.share_folders, cde.share_folder_items FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON cde.share_folders, cde.share_folder_items TO cde_app;
GRANT UPDATE (name, note, link_enabled, expires_at, disabled_by, disabled_at, token_hash, token_encrypted, updated_at)
  ON cde.share_folders TO cde_app;

REVOKE ALL ON FUNCTION cde.share_folder_visible(uuid, uuid), cde.share_folder_mine(uuid),
                       cde.share_link_resolve(bytea), cde.share_link_count(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cde.share_folder_visible(uuid, uuid), cde.share_folder_mine(uuid),
                          cde.share_link_resolve(bytea), cde.share_link_count(uuid, integer) TO cde_app;
