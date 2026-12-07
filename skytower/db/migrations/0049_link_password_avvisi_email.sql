-- "><(((º> sabusabu <º)))><"
-- depends: 0048_cartelle_condivise
-- =====================================================================
-- CDE ISO 19650 — Migrazione 0049: password sul link, avviso a chi condivide, invio del link per email (ADR-60)
--
-- Seguito delle cartelle condivise (07/12/2026), per dare documenti a clienti e fornitori senza inserirli a sistema:
--   * PASSWORD facoltativa sul link (argon2, come le password degli utenti): chi apre il link la scrive una volta e il
--     browser riceve un permesso di 12 ore valido solo per quel link. Cambiarla o toglierla invalida i permessi dati;
--   * AVVISO a chi ha creato la cartella quando qualcuno apre un file o scarica dal link (nel programma e per email,
--     con le preferenze di sempre). Un solo avviso finché non lo legge, come i messaggi delle discussioni: venti
--     download di fila non diventano venti email. Si spegne per cartella;
--   * INVIO DEL LINK PER EMAIL dal programma a clienti e fornitori (indirizzi qualsiasi, non utenti): resta scritto a
--     chi e quando è stato mandato. La password non viaggia mai nell'email.
-- =====================================================================

ALTER TABLE cde.share_folders
  ADD COLUMN password_hash     text,                          -- argon2; NULL = nessuna password
  ADD COLUMN notify_on_access  boolean NOT NULL DEFAULT true;

CREATE TABLE cde.share_folder_sends (
  id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  folder_id   uuid        NOT NULL REFERENCES cde.share_folders (id) ON DELETE CASCADE,
  sent_by     uuid        NOT NULL REFERENCES cde.users (id),
  sent_at     timestamptz NOT NULL DEFAULT now(),
  recipients  text[]      NOT NULL CHECK (cardinality(recipients) BETWEEN 1 AND 20),
  message     text        NOT NULL DEFAULT '' CHECK (length(message) <= 2000)
);
CREATE INDEX ix_share_folder_sends ON cde.share_folder_sends (folder_id, sent_at DESC);

-- La ricerca dal link restituisce anche se c'è una password (e la sua impronta, per verificarla)
DROP FUNCTION cde.share_link_resolve(bytea);
CREATE FUNCTION cde.share_link_resolve(p_hash bytea)
RETURNS TABLE (id uuid, project_id uuid, created_by uuid, name text, note text, link_enabled boolean,
               expires_at timestamptz, owner_active boolean, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  SELECT f.id, f.project_id, f.created_by, f.name, f.note, f.link_enabled, f.expires_at,
         (u.status = 'ACTIVE') AS owner_active, f.password_hash
  FROM share_folders f JOIN users u ON u.id = f.created_by
  WHERE f.token_hash = p_hash
$$;

-- Avviso a chi ha creato la cartella. Si chiama dalla transazione del link, che gira con il suo utente: nessuno
-- può mandare avvisi a nome di altri. Un solo avviso non letto per cartella (cde.notify_once, 0047).
CREATE FUNCTION cde.share_link_notify(p_folder uuid, p_what text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
DECLARE
  f share_folders%ROWTYPE;
BEGIN
  SELECT * INTO f FROM share_folders WHERE id = p_folder;
  IF NOT FOUND OR f.created_by IS DISTINCT FROM current_app_user() OR NOT f.notify_on_access THEN
    RETURN;
  END IF;
  PERFORM notify_once(f.created_by, f.project_id, 'SHARE_LINK_USED', 'share_folder_id', f.id,
                      format('Link «%s» usato', f.name), left(p_what, 400),
                      format('/progetti/%s/link/%s', f.project_id, f.id));
END $$;

ALTER TABLE cde.share_folder_sends ENABLE ROW LEVEL SECURITY;
CREATE POLICY share_folder_sends_select ON cde.share_folder_sends FOR SELECT TO cde_app
  USING (EXISTS (SELECT 1 FROM cde.share_folders f WHERE f.id = folder_id));           -- RLS della cartella
CREATE POLICY share_folder_sends_insert ON cde.share_folder_sends FOR INSERT TO cde_app
  WITH CHECK (sent_by = cde.current_app_user() AND cde.share_folder_mine(folder_id));

REVOKE ALL ON cde.share_folder_sends FROM PUBLIC;
GRANT SELECT, INSERT ON cde.share_folder_sends TO cde_app;
GRANT UPDATE (password_hash, notify_on_access) ON cde.share_folders TO cde_app;

REVOKE ALL ON FUNCTION cde.share_link_resolve(bytea), cde.share_link_notify(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cde.share_link_resolve(bytea), cde.share_link_notify(uuid, text) TO cde_app;
