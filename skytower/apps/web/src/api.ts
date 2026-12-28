// "><(((º> sabusabu <º)))><"
// Client HTTP: access token solo in memoria (mai localStorage), refresh token in cookie HttpOnly.

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<(authenticated: boolean) => void>();

export function setAccessToken(token: string | null) {
  accessToken = token;
  listeners.forEach((l) => l(token !== null));
}

export function onAuthChange(listener: (authenticated: boolean) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function parse(res: Response) {
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = body?.error ?? {
      code: "invalid",
      message: Array.isArray(body?.detail) ? body.detail.map((d: { msg: string }) => d.msg).join("; ") : res.statusText,
    };
    throw new ApiError(res.status, detail.code, detail.message);
  }
  return body;
}

let motivoPortale: string | null = null;

/** Perché il portale non ha fatto entrare (es. platform admin: "entra con password e secondo fattore"): la pagina di
 *  accesso lo mostra una volta. Solo i rifiuti (403); "nessuna sessione del portale" (401) non è un messaggio. */
export function motivoIngressoPortale(): string | null {
  const m = motivoPortale;
  motivoPortale = null;
  return m;
}

/**
 * Login automatico dal portale della suite Cosedil: se il browser ha il cookie `sid` del portale (stesso host o
 * stesso dominio), l'API lo verifica col portale, crea l'utente se manca e apre la sessione. false = niente portale
 * (o serve il secondo fattore): si passa al login di sempre; se il portale ha rifiutato, il motivo resta per la pagina
 * di accesso (motivoIngressoPortale).
 */
export async function sessioneDalPortale(): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/portale", { method: "POST", credentials: "same-origin" });
    if (res.status === 403) {
      // pre-collaudo U49 (07/12/2026): prima il rifiuto si perdeva e si vedeva solo il login, senza sapere perché
      motivoPortale = (await res.json().catch(() => null))?.error?.message ?? null;
      return false;
    }
    if (!res.ok) return false;
    const body = await res.json();
    if (!body?.access_token) return false;
    setAccessToken(body.access_token);
    return true;
  } catch {
    return false;
  }
}

/**
 * Rinnova l'access token tramite il cookie di refresh (una sola richiesta concorrente). Se il rinnovo non va —
 * anche perché la catena dei rinnovi è arrivata alla scadenza fissata dal login (ADR-58: il login, con il profilo
 * del portale, torna almeno ogni 14 giorni) — prova la sessione del portale: per chi viene dal portale non cambia
 * nulla, gli altri tornano al login.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" })
    .then(async (res) => {
      if (res.ok) {
        setAccessToken((await res.json()).access_token);
        return true;
      }
      if (await sessioneDalPortale()) return true;
      setAccessToken(null);
      return false;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const doFetch = () =>
    fetch(`/api${path}`, {
      ...rest,
      credentials: "same-origin",
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...rest.headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  let res = await doFetch();
  if (res.status === 401 && accessToken && !path.startsWith("/auth/")) {
    if (await refreshSession()) res = await doFetch();
  }
  return parse(res);
}

/** Scarica un file da un endpoint autenticato (il token non può viaggiare in un semplice link). */
export async function apiDownload(path: string, fallbackName: string, init: { method?: string; json?: unknown } = {}): Promise<Response> {
  const doFetch = () => fetch(`/api${path}`, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  let res = await doFetch();
  if (res.status === 401 && accessToken && (await refreshSession())) res = await doFetch();
  if (!res.ok) await parse(res);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.clone().blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return res;
}

/** Un file da un endpoint autenticato come Blob (es. l'immagine di un timbro, ADR-56): un <img> non porta il token. */
export async function apiBlob(path: string): Promise<Blob> {
  const doFetch = () => fetch(`/api${path}`, {
    credentials: "same-origin",
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
  });
  let res = await doFetch();
  if (res.status === 401 && accessToken && (await refreshSession())) res = await doFetch();
  if (!res.ok) await parse(res);
  return res.blob();
}

// ---------------------------------------------------------------------
// Tipi principali
// ---------------------------------------------------------------------
export type Action = "READ" | "WRITE" | "DOWNLOAD" | "APPROVE" | "ADMIN";
export type Scope = "PROJECT" | "OWN_ORGANIZATION";

export interface Me {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  organization_id: string;
  organization_name: string;
  organization_code: string;
  is_org_admin: boolean;
  is_platform_admin: boolean;
  /** account collegato al portale della suite: admin, nome ed email li decide il portale (ADR-58) */
  dal_portale?: boolean;
  mfa: boolean;
  mfa_required: boolean;
  phone: string | null;
  job_title: string | null;
  locale: "it" | "en";
}

export interface MyTask {
  id: string;
  status: "OPEN" | "DONE" | "CANCELLED";
  due_at: string | null;
  created_at: string;
  instance_id: string;
  step_name: string;
  identifier: string;
  title: string;
  revision_code: string;
  template_name: string;
  project_id: string;
  project_code: string;
  overdue: boolean;
  /** Tornare indietro (0042): compito di chiarimento da dare, compito fermo in attesa di chiarimento, modifiche ricevute. */
  kind?: "WORKFLOW" | "CLARIFICATION";
  waiting_for?: { comment: string } | null;
  changes_request?: { comment: string } | null;
}

export interface Rfi {
  id: string;
  project_id: string;
  number: number;
  code: string;
  subject: string;
  question: string;
  status: "OPEN" | "ANSWERED" | "CLOSED";
  due_at: string | null;
  created_at: string;
  author_id: string;
  author_name: string | null;
  author_org_code: string | null;
  overdue: boolean;
  message_count: number;
  i_am_recipient?: boolean;
  project_code?: string;
}

export interface AppNotification {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

export interface Markup {
  id: string;
  revision_id: string;
  task_id: string | null;
  page: number | null;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  element_ref: string | null;
  color: string;
  body: string;
  status: "OPEN" | "RESOLVED";
  created_at: string;
  resolved_at: string | null;
  author_id: string;
  author_name: string | null;
  author_org_code: string | null;
  resolved_by_name: string | null;
  replies: { id: string; author_name: string | null; body: string; created_at: string }[];
  can_resolve: boolean;
}

/** Area disegnata sulla pagina, in coordinate normalizzate 0..1 (w/h assenti = puntina). */
export interface Anchor { page: number; x: number; y: number; w?: number; h?: number }

/** Bozza di annotazione: area su una pagina oppure elemento di un modello (GUID IFC). */
export type Draft = Anchor | { element_ref: string; label: string };

export interface Project {
  id: string;
  code: string;
  name: string;
  status: string;
  description?: string | null;
  owner_organization_id: string;
  owner_name?: string;
  my_roles?: string[];
  my_permissions?: Record<Action, Record<Scope, boolean>>;
  /** Impostazioni libere; `commessa` = codice commessa aziendale, la chiave con cui InCampo e Magazzino trovano il progetto. */
  settings?: Record<string, unknown> & { commessa?: string };
  /** Modello di commessa dell'organizzazione (ADR-52): struttura da cui aprire commesse nuove, senza funzioni operative */
  is_model?: boolean;
  model_source_id?: string | null;
  /** solo nell'elenco GET /me/projects: la commessa contiene modelli BIM o 3D (cubo nell'albero) */
  has_bim?: boolean;
}

/** Modello di commessa nell'elenco "Modelli di commessa" (GET /organizations/{id}/project-models) */
export interface ProjectModel {
  id: string; code: string; name: string; description: string | null; status: string; created_at: string; updated_at: string;
  model_source_id: string | null; source_name: string | null; source_code: string | null; created_by_name: string | null;
  folders: number; naming_profiles: number; workflows: number; roles: number; organizations: number; people: number;
  documents: number;
  /** cose non copiate o adattate (risposta di creazione, import) */
  changes?: string[];
}

export interface Container {
  id: string;
  project_id: string;
  parent_id: string | null;
  owner_organization_id: string;
  owner_organization_code: string;
  name: string;
  inherit_permissions: boolean;
  is_private: boolean;
  /** contiene almeno un modello BIM (IFC, Revit, Navisworks) che chi guarda può leggere: icona dedicata */
  has_bim?: boolean;
  /** altri contenuti della cartella: "TAVOLE", "CAD", "COMPUTI", "RELAZIONI", "FOTO" (FolderContentMarks.tsx) */
  content_kinds?: string[];
  /** schema di naming per cartelle assegnato (null = quello della commessa) */
  naming_profile_id?: string | null;
  my_actions: Action[];
}

export interface PrivateArea {
  id: string;
  name: string;
  owner_organization_code: string;
  has_access: boolean;
  is_admin: boolean;
  request_id: string | null;
  request_status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | null;
  pending_requests: number | null;
}

export interface AccessRequest {
  id: string;
  project_id: string;
  container_id: string;
  container_name: string | null;
  requester_id: string;
  requester_name: string;
  requester_email: string;
  requester_org_code: string;
  actions: Action[];
  reason: string;
  valid_until: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  created_at: string;
  can_decide: boolean;
}

export interface Grant {
  id: string;
  grantee_type: "USER" | "ORGANIZATION";
  grantee_organization_code: string | null;
  grantee_user_name: string | null;
  actions: Action[];
  reason: string;
  valid_until: string | null;
  created_at: string;
}

export interface Member {
  user_id: string;
  role_id: string;
  role_code: string;
  role_name: string;
  email: string;
  first_name: string;
  last_name: string;
  organization_code: string;
  organization_name: string;
  expires_at: string | null;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  permissions: { action: Action; scope: Scope }[];
}

export interface ProjectOrganization {
  organization_id: string;
  legal_name: string;
  code: string;
  party_role: string;
  is_active: boolean;
  is_owner: boolean;
}

export interface Matrix {
  actions: Action[];
  roles: { role_id: string; code: string; name: string; description?: string | null; is_system: boolean;
           cells: Record<Action, Scope | null>;
           /** persone destinate al ruolo senza ancora un account utilizzabile nella commessa (migrazione 0049) */
           in_attesa?: { email: string; nome: string | null; origine: string }[] }[];
}

// ---------------------------------------------------------------------
// Discussioni e task fra le persone della commessa (ADR-59)
// ---------------------------------------------------------------------
/** Riga dell'elenco delle discussioni (GET /projects/{id}/discussions, /me/discussions). */
export interface Discussion {
  id: string;
  project_id: string;
  number: number;
  title: string;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  last_message_at: string;
  closed_at: string | null;
  i_am_creator: boolean;
  message_count: number;
  /** messaggi degli altri arrivati dopo l'ultima lettura di chi guarda */
  unread: number;
  participant_names: string | null;
  participant_count: number;
  last_body: string | null;
  last_author: string | null;
  project_code?: string;
}

export interface DiscussionAttachment { revision_id: string; revision_code: string; identifier: string; title: string; document_id: string }

export interface DiscussionDetail extends Discussion {
  participants: { user_id: string; name: string; organization_code: string | null; added_at: string; is_creator: boolean }[];
  messages: {
    id: string; author_id: string; author_name: string | null; author_org_code: string | null; body: string; created_at: string;
    /** allegati che chi guarda può vedere; attachment_count li conta tutti */
    attachments: DiscussionAttachment[]; attachment_count: number;
    tasks: { id: string; code: string; title: string; status: TeamTaskStatus }[];
  }[];
  tasks: { id: string; code: string; title: string; status: TeamTaskStatus; due_on: string | null; message_id: string | null }[];
}

export type TeamTaskStatus = "TODO" | "IN_PROGRESS" | "DONE";
export type TeamTaskPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

/** Scheda della bacheca dei task (GET /projects/{id}/team-tasks, /me/team-tasks). */
export interface TeamTask {
  id: string;
  project_id: string;
  number: number;
  code: string;
  title: string;
  description: string;
  status: TeamTaskStatus;
  priority: TeamTaskPriority;
  due_on: string | null;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  discussion_id: string | null;
  i_am_creator: boolean;
  i_am_assignee: boolean;
  overdue: boolean;
  assignees: { user_id: string; name: string; organization_code: string | null }[];
  items_done: number;
  items_total: number;
  comment_count: number;
  project_code: string;
  /** incarico "a ciascuno" (migrazione 0049): copie dello stesso lavoro, una per persona; null = task singolo */
  incarico_id: string | null;
  /** copie dell'incarico visibili a chi guarda (chi l'ha dato le vede tutte) e quante sono fatte */
  incarico_totale: number;
  incarico_fatti: number;
}

export interface TeamTaskDetail extends TeamTask {
  items: { id: string; title: string; position: number; done_at: string | null; created_by: string; mine: boolean; done_by_name: string | null }[];
  comments: { id: string; author_id: string; author_name: string | null; author_org_code: string | null; body: string; created_at: string }[];
  events: { id: number; kind: string; data: Record<string, any>; created_at: string; actor_name: string | null }[];
  /** discussione di origine, solo se chi guarda ci partecipa */
  discussion: { id: string; title: string } | null;
}
