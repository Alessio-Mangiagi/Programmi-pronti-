-- "><(((º> sabusabu <º)))><"
-- depends: 0048_firma_formati
-- =====================================================================
-- CDE ISO 19650 — Migrazione 0049: persone dei ruoli in attesa dell'account, incarichi a più persone
-- (richiesta dell'utente del 28/12/2026: "popola i ruoli DIST con le persone giuste e inserisci un sistema di
-- incarichi che permette di distribuire i lavori da uno a uno e da uno a più persone").
--
-- 1. cde.role_pending_members: una persona (per email) destinata a un ruolo della commessa che in SkyTower non ha
--    ancora un account, o lo ha in un'organizzazione che non partecipa alla commessa. Il Ponte Trimble ci mette i
--    membri dei gruppi di distribuzione di Viewpoint (POST /suite/commesse/{codice}/struttura). Appena l'account
--    esiste (primo ingresso dal portale, invito, organizzazione aggiunta alla commessa) la persona entra nel ruolo
--    da sola: trigger su cde.users e cde.apply_pending_roles_project. Nessuna email parte da qui.
-- 2. cde.team_tasks.incarico_id: i task nati da un solo incarico dato "a ciascuno" (una copia per persona, ognuna
--    col suo stato) restano legati, così chi li ha dati vede l'avanzamento (3/5 fatti). Lo imposta
--    cde.team_task_set_incarico, solo su task creati da chi chiama.
-- =====================================================================

CREATE TABLE cde.role_pending_members (
  project_id  uuid        NOT NULL REFERENCES cde.projects (id) ON DELETE CASCADE,
  role_id     uuid        NOT NULL REFERENCES cde.roles (id) ON DELETE CASCADE,
  email       text        NOT NULL CHECK (email = lower(btrim(email)) AND email LIKE '%_@_%'),
  nome        text        CHECK (nome IS NULL OR length(nome) <= 200),
  origine     text        NOT NULL DEFAULT 'manuale' CHECK (origine IN ('manuale', 'viewpoint')),
  created_by  uuid        REFERENCES cde.users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, role_id, email)
);
CREATE INDEX ix_role_pending_email ON cde.role_pending_members (email);

ALTER TABLE cde.role_pending_members ENABLE ROW LEVEL SECURITY;
-- li vedono i membri della commessa (la scheda "Ruoli e permessi"), li gestisce il Project Admin
CREATE POLICY role_pending_select ON cde.role_pending_members FOR SELECT TO cde_app
  USING (cde.is_project_member(cde.current_app_user(), project_id));
CREATE POLICY role_pending_insert ON cde.role_pending_members FOR INSERT TO cde_app
  WITH CHECK (cde.has_project_permission(cde.current_app_user(), project_id, 'ADMIN', 'PROJECT')
              -- un ruolo di sistema o un ruolo di questa commessa, mai quello di un'altra
              AND (cde.role_project(role_id) IS NULL OR cde.role_project(role_id) = project_id));
CREATE POLICY role_pending_delete ON cde.role_pending_members FOR DELETE TO cde_app
  USING (cde.has_project_permission(cde.current_app_user(), project_id, 'ADMIN', 'PROJECT'));
REVOKE ALL ON cde.role_pending_members FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON cde.role_pending_members TO cde_app;

-- Le persone in attesa che hanno ormai un account utilizzabile nella commessa (attivo o invitato, di
-- un'organizzazione partecipante) entrano nel ruolo; le righe applicate spariscono. p_user = solo quella persona,
-- p_project = solo quella commessa (NULL = tutte). Restituisce quante appartenenze ha creato.
CREATE FUNCTION cde.apply_pending_roles(p_user uuid, p_project uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
DECLARE
  v_n integer;
BEGIN
  WITH pronti AS (
    SELECT p.project_id, p.role_id, p.email, u.id AS user_id, p.created_by
    FROM role_pending_members p
    JOIN users u ON lower(u.email) = p.email AND u.status IN ('ACTIVE', 'INVITED')
    JOIN project_organizations po ON po.project_id = p.project_id AND po.organization_id = u.organization_id AND po.is_active
    WHERE (p_user IS NULL OR u.id = p_user) AND (p_project IS NULL OR p.project_id = p_project)
  ), messi AS (
    INSERT INTO project_memberships (project_id, user_id, role_id, granted_by)
    SELECT project_id, user_id, role_id, created_by FROM pronti
    ON CONFLICT DO NOTHING
    RETURNING 1
  ), tolti AS (
    DELETE FROM role_pending_members p USING pronti x
    WHERE p.project_id = x.project_id AND p.role_id = x.role_id AND p.email = x.email
    RETURNING 1
  )
  -- "tolti" gira comunque (le CTE che scrivono si eseguono sempre), anche se qui si conta solo "messi"
  SELECT count(*) INTO v_n FROM messi;
  RETURN v_n;
END $$;

-- Dalla rotta /suite/.../struttura e dalla scheda "Ruoli e permessi": applica quelle della commessa, se chi chiama
-- ne è Project Admin.
CREATE FUNCTION cde.apply_pending_roles_project(p_project uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
BEGIN
  IF NOT has_project_permission(current_app_user(), p_project, 'ADMIN', 'PROJECT') THEN
    RAISE EXCEPTION 'Solo il Project Admin' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN apply_pending_roles(NULL, p_project);
END $$;

-- Account nuovo o cambiato (email, stato, organizzazione): entra nei ruoli che lo aspettano.
CREATE FUNCTION cde.trg_users_pending_roles() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
BEGIN
  PERFORM apply_pending_roles(NEW.id, NULL);
  RETURN NULL;
END $$;
CREATE TRIGGER trg_users_pending_roles AFTER INSERT OR UPDATE OF email, status, organization_id ON cde.users
  FOR EACH ROW EXECUTE FUNCTION cde.trg_users_pending_roles();

-- Organizzazione aggiunta (o riattivata) in una commessa: le sue persone in attesa entrano nei ruoli.
CREATE FUNCTION cde.trg_project_orgs_pending_roles() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
BEGIN
  IF NEW.is_active THEN
    PERFORM apply_pending_roles(NULL, NEW.project_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_project_orgs_pending_roles AFTER INSERT OR UPDATE OF is_active ON cde.project_organizations
  FOR EACH ROW EXECUTE FUNCTION cde.trg_project_orgs_pending_roles();

-- ---------------------------------------------------------------------
-- Incarichi "a ciascuno": copie dello stesso lavoro, una per persona
-- ---------------------------------------------------------------------
ALTER TABLE cde.team_tasks ADD COLUMN incarico_id uuid;
CREATE INDEX ix_team_tasks_incarico ON cde.team_tasks (incarico_id) WHERE incarico_id IS NOT NULL;

CREATE FUNCTION cde.team_task_set_incarico(p_tasks uuid[], p_incarico uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = cde, pg_temp AS $$
DECLARE
  v_n integer;
BEGIN
  UPDATE team_tasks SET incarico_id = p_incarico
  WHERE id = ANY (p_tasks) AND created_by = current_app_user() AND incarico_id IS NULL AND deleted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION cde.apply_pending_roles(uuid, uuid), cde.apply_pending_roles_project(uuid),
                       cde.trg_users_pending_roles(), cde.trg_project_orgs_pending_roles(),
                       cde.team_task_set_incarico(uuid[], uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cde.apply_pending_roles_project(uuid), cde.team_task_set_incarico(uuid[], uuid) TO cde_app;
