-- "><(((º> sabusabu <º)))><"
-- depends: 0047_discussioni_task
-- =====================================================================
-- CDE ISO 19650 — Migrazione 0048: altri formati di firma digitale (voce 122, 01/12/2026, segue ADR-55/0044)
--
-- Il motore comune shared/firma ora apre anche:
--   - .tsd e .m7m: buste con la marca temporale accanto al .p7m. Si trattano come i .p7m: la revisione conserva
--     la busta, il documento contenuto va nel derivato P7M con il rapporto;
--   - .p7s: firma staccata. Il documento firmato è un altro file: il worker lo cerca NELLO STESSO CONTENITORE
--     (stesso nome senza ".p7s", ultima revisione verificata) e mette nel derivato P7M una copia del documento
--     col rapporto. Solo lo stesso contenitore: chi vede il .p7s vede quel contenitore, così il derivato non
--     mostra mai il contenuto di un documento che stava in un contenitore riservato ad altri;
--   - PDF firmati dentro (PAdES): il worker li riconosce dai byte (/ByteRange) e chiede il derivato P7M solo per
--     il rapporto della firma, SENZA copia: storage_key/storage_version_id del derivato sono quelli dell'originale
--     (il "documento contenuto" è il PDF stesso; il vincolo di 0027 vuole una chiave sui derivati READY).
--     ATTENZIONE per chi un domani pulisce gli oggetti dei derivati: un derivato P7M può puntare all'originale.
-- =====================================================================

-- Busta da aprire: anche .tsd, .m7m e .p7s (il nome della revisione decide, come in 0044).
CREATE OR REPLACE FUNCTION cde.derivative_request_p7m(p_file uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
      SELECT 1 FROM file_objects f
      WHERE f.id = p_file AND f.scan_status = 'CLEAN'
        AND EXISTS (SELECT 1 FROM document_revisions r WHERE r.file_object_id = f.id
                    AND (r.original_filename ILIKE '%.p7m' OR r.original_filename ILIKE '%.tsd'
                         OR r.original_filename ILIKE '%.m7m' OR r.original_filename ILIKE '%.p7s'))) THEN
    RETURN false;
  END IF;
  INSERT INTO file_derivatives (file_object_id, kind) VALUES (p_file, 'P7M') ON CONFLICT DO NOTHING;
  RETURN true;
END $$;

-- PDF con la firma dentro: il worker ha già visto /ByteRange nei byte; qui si controlla solo che sia un PDF
-- verificato dall'antivirus.
CREATE FUNCTION cde.derivative_request_firma_pdf(p_file uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
      SELECT 1 FROM file_objects f
      WHERE f.id = p_file AND f.scan_status = 'CLEAN'
        AND EXISTS (SELECT 1 FROM document_revisions r WHERE r.file_object_id = f.id
                    AND r.original_filename ILIKE '%.pdf')) THEN
    RETURN false;
  END IF;
  INSERT INTO file_derivatives (file_object_id, kind) VALUES (p_file, 'P7M') ON CONFLICT DO NOTHING;
  RETURN true;
END $$;

-- Il documento firmato da un .p7s: stesso contenitore, nome = quello del .p7s senza ".p7s" (maiuscole a parte),
-- ultima revisione verificata. Nessuna riga se non c'è (il worker lo dice nel motivo; "Verifica di nuovo" riprova).
CREATE FUNCTION cde.firma_documento_staccato(p_file uuid)
RETURNS TABLE (file_id uuid, storage_key text, storage_version_id text, size_bytes bigint, filename text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = cde, pg_temp AS $$
  WITH firma AS (
    SELECT r.original_filename AS nome, d.container_id, f.project_id
    FROM document_revisions r
    JOIN documents d ON d.id = r.document_id
    JOIN file_objects f ON f.id = r.file_object_id
    WHERE r.file_object_id = p_file AND r.original_filename ILIKE '%.p7s'
    ORDER BY r.created_at LIMIT 1
  )
  SELECT f.id, f.storage_key, f.storage_version_id, f.size_bytes, r.original_filename
  FROM firma s
  JOIN documents d ON d.container_id = s.container_id
  JOIN document_revisions r ON r.document_id = d.id
  JOIN file_objects f ON f.id = r.file_object_id
  WHERE f.id <> p_file AND f.project_id = s.project_id AND f.scan_status = 'CLEAN'
    AND lower(r.original_filename) = lower(left(s.nome, length(s.nome) - 4))
  ORDER BY r.created_at DESC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION cde.derivative_request_firma_pdf(uuid), cde.firma_documento_staccato(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cde.derivative_request_p7m(uuid), cde.derivative_request_firma_pdf(uuid),
                          cde.firma_documento_staccato(uuid) TO cde_worker;
-- "Verifica di nuovo" di un .p7s dall'API: stessa ricerca (stesso contenitore della firma, che l'utente vede).
GRANT EXECUTE ON FUNCTION cde.firma_documento_staccato(uuid) TO cde_app;
