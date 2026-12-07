// "><(((º> sabusabu <º)))><"
// Cartelle condivise con un link (ADR-60): raccolte di COLLEGAMENTI a documenti della commessa (nessuna copia)
// con un link che chiunque apre senza account per scaricare i file. Il link dà sempre l'ultima revisione
// condivisa o pubblicata di ogni documento. Qui: elenco, dettaglio (link, scadenza, file) e il dialogo
// "Condividi con un link" usato anche dalla vista Cartelle.
import { useEffect, useState } from "react";
import { Link as RouterLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Autocomplete, Box, Breadcrumbs, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, InputAdornment, Link, MenuItem, Paper, Radio, RadioGroup, Stack, Switch, Table, TableBody, TableCell,
  TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutorenewIcon from "@mui/icons-material/Autorenew";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import LinkIcon from "@mui/icons-material/Link";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import LockIcon from "@mui/icons-material/Lock";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { api, ApiError, Project } from "../../api";
import { formatBytes, type DocumentRow } from "./Documents";
import { RequestDetail, RequestList } from "./RicevereFile";

export interface ShareFile {
  document_id: string;
  title: string | null;
  identifier: string | null;
  revision: string | null;
  state: "SHARED" | "PUBLISHED" | null;
  revision_at: string | null;
  filename: string | null;
  size_bytes: number | null;
  available: boolean;
  reason: string | null;
  newer_wip: boolean;
}
export interface ShareFolder {
  id: string;
  project_id: string;
  name: string;
  note: string;
  created_by: string;
  created_by_name: string;
  created_at: string;
  link_enabled: boolean;
  expires_at: string | null;
  link_status: "ACTIVE" | "DISABLED" | "EXPIRED";
  download_count: number;
  last_download_at: string | null;
  items: number;
  mine: boolean;
  token: string | null;
  /** indirizzo da cui si apre il link da fuori ufficio (tunnel); null = quello interno */
  public_base: string | null;
  has_password: boolean;
  notify_on_access: boolean;
  files?: ShareFile[];
  sends?: { sent_at: string; recipients: string[]; message: string; sent_by_name: string }[];
}

type PatchBody = {
  name?: string; note?: string; link_enabled?: boolean; expires_at?: string; clear_expiry?: boolean;
  password?: string; clear_password?: boolean; notify_on_access?: boolean;
};
export const shareUrl = (f: { token: string | null; public_base?: string | null }) =>
  `${f.public_base ?? window.location.origin}/condiviso/${f.token}`;

/** Senza indirizzo pubblico il link vale solo dove si raggiunge SkyTower (di solito la rete dell'ufficio). */
export function OnlyInOffice({ f }: { f: { public_base?: string | null } }) {
  if (f.public_base) return null;
  return (
    <Alert severity="warning">
      Questo link si apre solo dalla rete dell'ufficio. Per clienti e fornitori serve l'indirizzo pubblico dei link:
      chiedilo all'amministratore di sistema (guida, capitolo 16.5).
    </Alert>
  );
}
const day = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { dateStyle: "medium" });
const STATUS: Record<ShareFolder["link_status"], { label: string; color: "success" | "default" | "warning" }> = {
  ACTIVE: { label: "Link attivo", color: "success" },
  DISABLED: { label: "Link spento", color: "default" },
  EXPIRED: { label: "Link scaduto", color: "warning" },
};

// Scadenze proposte: semplice da scegliere, ricalcolata da oggi a ogni cambio
const EXPIRY = [
  { value: "7", label: "Fra 7 giorni" },
  { value: "30", label: "Fra 30 giorni" },
  { value: "90", label: "Fra 3 mesi" },
  { value: "365", label: "Fra un anno" },
  { value: "none", label: "Nessuna scadenza" },
];
function expiryBody(choice: string) {
  if (choice === "none") return { clear_expiry: true };
  const d = new Date();
  d.setDate(d.getDate() + Number(choice));
  d.setHours(23, 59, 0, 0);
  return { expires_at: d.toISOString() };
}

export function CopyLink({ f, url, size = "medium" }: {
  f: { token: string | null; public_base?: string | null }; url?: string; size?: "small" | "medium";
}) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url ?? shareUrl(f)).catch(() => undefined);
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <Button size={size} variant="contained" startIcon={done ? <CheckIcon /> : <ContentCopyIcon />} onClick={copy}>
      {done ? "Copiato" : "Copia link"}
    </Button>
  );
}

/** Scheda «Condivisi con link»: mandare file (cartelle condivise, ADR-60) o riceverli (richieste di file, ADR-61). */
export function LinkCondivisiTab({ project }: { project: Project }) {
  const { shareId, requestId } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (requestId) return <RequestDetail project={project} id={requestId} />;
  if (shareId) return <ShareDetail project={project} id={shareId} />;
  const receiving = pathname.includes("/link/ricevi");
  return (
    <Stack spacing={2}>
      <ToggleButtonGroup size="small" exclusive value={receiving ? "ricevi" : "manda"} aria-label="Mandare o ricevere file"
                         onChange={(_, v) => v && navigate(`/progetti/${project.id}/link${v === "ricevi" ? "/ricevi" : ""}`)}>
        <ToggleButton value="manda">Mandare file</ToggleButton>
        <ToggleButton value="ricevi">Ricevere file</ToggleButton>
      </ToggleButtonGroup>
      {receiving ? <RequestList project={project} /> : <ShareList project={project} />}
    </Stack>
  );
}

function ShareList({ project }: { project: Project }) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["share-folders", project.id],
    queryFn: () => api<{ items: ShareFolder[]; can_share: boolean; public_base: string | null }>(`/projects/${project.id}/share-folders`),
  });
  const rows = data?.items ?? [];
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
        <Typography color="text.secondary" flexGrow={1}>
          Raccogli i documenti in una cartella e manda il link: chi lo riceve scarica i file senza entrare nel programma.
          Nella cartella ci sono solo collegamenti, i documenti restano dove sono.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} disabled={!data?.can_share} onClick={() => setCreating(true)}>
          Nuova cartella condivisa
        </Button>
      </Stack>
      {data && <OnlyInOffice f={data} />}
      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        {!isLoading && rows.length === 0 ? (
          <Stack alignItems="center" spacing={1} py={5} px={2} textAlign="center">
            <LinkIcon color="disabled" fontSize="large" />
            <Typography color="text.secondary">
              Nessuna cartella condivisa. Creane una qui oppure, nelle Cartelle, scegli un documento e premi «Condividi con un link».
            </Typography>
          </Stack>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow sx={{ "& th": { color: "text.secondary", fontWeight: 600, bgcolor: "background.default" } }}>
                <TableCell>Cartella</TableCell><TableCell align="right">File</TableCell><TableCell>Link</TableCell>
                <TableCell>Scade</TableCell><TableCell align="right">Aperti o scaricati</TableCell><TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((f) => (
                <TableRow key={f.id} hover sx={{ cursor: "pointer" }} onClick={() => navigate(`/progetti/${project.id}/link/${f.id}`)}>
                  <TableCell>
                    <Link component={RouterLink} to={`/progetti/${project.id}/link/${f.id}`} fontWeight={600} underline="hover"
                          color="inherit" onClick={(e) => e.stopPropagation()}>{f.name}</Link>
                    {!f.mine && <Typography variant="caption" display="block" color="text.secondary">di {f.created_by_name}</Typography>}
                  </TableCell>
                  <TableCell align="right">{f.items}</TableCell>
                  <TableCell><Chip size="small" color={STATUS[f.link_status].color} label={STATUS[f.link_status].label} /></TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{f.expires_at ? day(f.expires_at) : "Mai"}</TableCell>
                  <TableCell align="right">{f.download_count}</TableCell>
                  <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                    {f.token && f.link_status === "ACTIVE" && <CopyLink f={f} size="small" />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
      {creating && <ShareDialog project={project} documents={[]} onClose={() => setCreating(false)} />}
    </Stack>
  );
}

function ShareDetail({ project, id }: { project: Project; id: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<"regenerate" | "delete" | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  // interruttore del link: si sposta al clic, poi vale quello che dice il server (anche se rifiuta)
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [password, setPassword] = useState<string | null>(null);     // null = campo chiuso
  const [sending, setSending] = useState(false);
  const key = ["share-folder", id];
  const { data: f, error } = useQuery({ queryKey: key, queryFn: () => api<ShareFolder>(`/share-folders/${id}`) });
  useEffect(() => { if (f) { setName(f.name); setNote(f.note); } }, [f?.id, f?.name, f?.note]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = (next: ShareFolder | null) => {
    if (next) qc.setQueryData(key, next);
    qc.invalidateQueries({ queryKey: ["share-folders", project.id] });
  };
  const patch = useMutation({
    mutationFn: (body: PatchBody) => api<ShareFolder>(`/share-folders/${id}`, { method: "PATCH", json: body }),
    // l'interruttore del link si sposta subito; se il server dice di no torna com'era
    onMutate: (body: PatchBody) => {
      const before = qc.getQueryData<ShareFolder>(key);
      if (before && body.link_enabled !== undefined) qc.setQueryData(key, { ...before, link_enabled: body.link_enabled });
      return { before };
    },
    onError: (_e, _b, context) => { if (context?.before) qc.setQueryData(key, context.before); },
    onSuccess: (x) => { done(x); setPassword(null); },
  });
  const regenerate = useMutation({
    mutationFn: () => api<ShareFolder>(`/share-folders/${id}/regenerate`, { method: "POST" }),
    onSuccess: (x) => { done(x); setConfirm(null); },
  });
  const remove = useMutation({
    mutationFn: () => api(`/share-folders/${id}`, { method: "DELETE" }),
    onSuccess: () => { done(null); navigate(`/progetti/${project.id}/link`); },
  });
  const unlink = useMutation({
    mutationFn: (documentId: string) => api(`/share-folders/${id}/documents/${documentId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  if (error) return <Alert severity="error">{(error as ApiError).status === 404 ? "Cartella condivisa non trovata" : (error as Error).message}</Alert>;
  if (!f) return null;
  const files = f.files ?? [];
  const available = files.filter((x) => x.available).length;
  const err = (patch.error || regenerate.error || remove.error || unlink.error) as ApiError | null;

  return (
    <Stack spacing={2}>
      <Breadcrumbs>
        <Link component={RouterLink} to={`/progetti/${project.id}/link`} underline="hover" color="inherit">Condivisi con link</Link>
        <Typography color="text.primary">{f.name}</Typography>
      </Breadcrumbs>
      {err && <Alert severity="error">{err.message}</Alert>}

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap>
            <Typography variant="h6" flexGrow={1}>Link per scaricare</Typography>
            <Chip color={STATUS[f.link_status].color} label={STATUS[f.link_status].label} />
            <Typography variant="body2" color="text.secondary">
              File aperti o scaricati: {f.download_count}{f.last_download_at ? `, l'ultima volta il ${day(f.last_download_at)}` : ""}
            </Typography>
          </Stack>
          {f.mine && f.token && <OnlyInOffice f={f} />}
          {f.mine && f.token ? (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
              <TextField size="small" fullWidth value={shareUrl(f)} inputProps={{ readOnly: true, "aria-label": "Link" }}
                         onFocus={(e) => e.target.select()}
                         InputProps={{ startAdornment: <InputAdornment position="start"><LinkIcon fontSize="small" /></InputAdornment> }} />
              <CopyLink f={f} />
              <Button startIcon={<OpenInNewIcon />} href={shareUrl(f)} target="_blank" rel="noopener">Apri la pagina</Button>
            </Stack>
          ) : (
            <Alert severity="info">Cartella di {f.created_by_name}: il link lo vede e lo manda solo chi ha creato la cartella. Da Project Admin puoi spegnerlo o eliminare la cartella.</Alert>
          )}
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
            <FormControlLabel label="Link attivo" disabled={!f.mine && !f.link_enabled}
                              control={<Switch checked={enabled ?? f.link_enabled} onChange={(e) => {
                                const v = e.target.checked;
                                setEnabled(v);
                                patch.mutate({ link_enabled: v }, { onSettled: () => setEnabled(null) });
                              }} />} />
            {f.mine && (
              <TextField select size="small" label="Scadenza" value="" sx={{ minWidth: 220 }}
                         onChange={(e) => patch.mutate(expiryBody(e.target.value))}
                         SelectProps={{ displayEmpty: true, renderValue: () => (f.expires_at ? `Fino al ${day(f.expires_at)}` : "Nessuna scadenza") }}>
                {EXPIRY.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
              </TextField>
            )}
            <Box flexGrow={1} />
            {f.mine && (
              <Button variant="outlined" startIcon={<MailOutlineIcon />} disabled={f.link_status !== "ACTIVE"}
                      onClick={() => setSending(true)}>Manda per email</Button>
            )}
            {f.mine && <Button startIcon={<AutorenewIcon />} onClick={() => setConfirm("regenerate")}>Nuovo link</Button>}
            <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={() => setConfirm("delete")}>Elimina cartella</Button>
          </Stack>
          {f.mine && (
            <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems={{ md: "center" }}>
              {f.has_password ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip icon={<LockIcon />} label="Protetto da password" />
                  <Button size="small" onClick={() => setPassword("")}>Cambia</Button>
                  <Button size="small" onClick={() => patch.mutate({ clear_password: true })}>Togli</Button>
                </Stack>
              ) : (
                password === null && <Button startIcon={<LockIcon />} onClick={() => setPassword("")}>Aggiungi una password</Button>
              )}
              {password !== null && (
                <Stack direction="row" spacing={1} alignItems="center">
                  <TextField size="small" type="password" label="Password del link" value={password} autoFocus
                             onChange={(e) => setPassword(e.target.value)} helperText="Almeno 6 caratteri: comunicala a parte, non nella stessa email"
                             inputProps={{ autoComplete: "new-password" }} />
                  <Button variant="contained" disabled={password.length < 6 || patch.isPending}
                          onClick={() => patch.mutate({ password })}>Salva</Button>
                  <Button onClick={() => setPassword(null)}>Annulla</Button>
                </Stack>
              )}
              <FormControlLabel label="Avvisami quando qualcuno apre o scarica un file"
                                control={<Switch checked={f.notify_on_access}
                                                 onChange={(e) => patch.mutate({ notify_on_access: e.target.checked })} />} />
            </Stack>
          )}
          {f.mine && (
            <Stack direction={{ xs: "column", md: "row" }} spacing={1}>
              <TextField size="small" label="Nome della cartella" value={name} onChange={(e) => setName(e.target.value)} sx={{ minWidth: 260 }} />
              <TextField size="small" label="Messaggio per chi apre il link (facoltativo)" value={note} fullWidth
                         onChange={(e) => setNote(e.target.value)} />
              <Button disabled={!name.trim() || (name === f.name && note === f.note) || patch.isPending}
                      onClick={() => patch.mutate({ name, note })}>Salva</Button>
            </Stack>
          )}
          {(f.sends ?? []).length > 0 && (
            <Box>
              <Typography variant="subtitle2" color="text.secondary">Mandato per email</Typography>
              {(f.sends ?? []).map((x) => (
                <Typography key={x.sent_at} variant="body2">
                  {new Date(x.sent_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })} · {x.recipients.join(", ")}
                  <Typography component="span" variant="caption" color="text.secondary"> — da {x.sent_by_name}</Typography>
                </Typography>
              ))}
            </Box>
          )}
        </Stack>
      </Paper>

      <Stack direction="row" alignItems="center" spacing={1}>
        <Typography variant="h6" flexGrow={1}>
          File collegati <Typography component="span" color="text.secondary">({available} scaricabili su {files.length})</Typography>
        </Typography>
        {f.mine && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>Aggiungi documenti</Button>}
      </Stack>
      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        {files.length === 0 ? (
          <Typography color="text.secondary" textAlign="center" py={5}>Nessun documento collegato.</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow sx={{ "& th": { color: "text.secondary", fontWeight: 600, bgcolor: "background.default" } }}>
                <TableCell>Documento</TableCell><TableCell>Rev. data dal link</TableCell><TableCell>Dal link</TableCell>
                <TableCell align="right">Dimensione</TableCell><TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {files.map((x) => (
                <TableRow key={x.document_id}>
                  <TableCell>
                    <Typography variant="body2" fontWeight={500}>{x.title ?? "Documento non visibile"}</Typography>
                    {x.identifier && <Typography variant="caption" fontFamily="monospace" color="text.secondary">{x.identifier}</Typography>}
                  </TableCell>
                  <TableCell>
                    {x.revision ? <b>{x.revision}</b> : "—"}
                    {x.newer_wip && <Typography variant="caption" display="block" color="text.secondary">c'è una revisione più nuova in lavorazione</Typography>}
                  </TableCell>
                  <TableCell>
                    {x.available
                      ? <Chip size="small" color="success" variant="outlined" icon={<CheckIcon />} label="Scaricabile" />
                      : <Tooltip title={x.reason ?? ""}><Chip size="small" variant="outlined" icon={<LinkOffIcon />} label={x.reason ?? "Non disponibile"}
                                                            sx={{ maxWidth: 360 }} /></Tooltip>}
                  </TableCell>
                  <TableCell align="right" sx={{ color: "text.secondary" }}>{formatBytes(x.size_bytes)}</TableCell>
                  <TableCell align="right">
                    {f.mine && (
                      <Tooltip title="Togli dalla cartella (il documento non si tocca)">
                        <IconButton size="small" aria-label={`Togli ${x.title ?? "documento"}`} onClick={() => unlink.mutate(x.document_id)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>

      {adding && <ShareDialog project={project} documents={[]} folderId={f.id} onClose={() => setAdding(false)} />}
      {sending && <SendDialog folder={f} onClose={() => setSending(false)} onSent={(x) => { qc.setQueryData<ShareFolder>(key, x); }} />}
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm === "delete" ? "Eliminare la cartella condivisa?" : "Creare un link nuovo?"}</DialogTitle>
        <DialogContent>
          <Typography>
            {confirm === "delete"
              ? "Il link smette subito di funzionare. I documenti restano nelle loro cartelle: qui c'erano solo collegamenti."
              : "Il link di adesso smette subito di funzionare: a chi deve continuare a scaricare va mandato quello nuovo."}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Annulla</Button>
          <Button variant="contained" color={confirm === "delete" ? "error" : "primary"}
                  disabled={regenerate.isPending || remove.isPending}
                  onClick={() => (confirm === "delete" ? remove.mutate() : regenerate.mutate())}>
            {confirm === "delete" ? "Elimina" : "Crea link nuovo"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/**
 * "Condividi con un link": aggiunge documenti a una cartella condivisa (nuova o già esistente) e mostra il link da
 * copiare. Con ``folderId`` aggiunge direttamente a quella cartella; con ``documents`` già scelti (dalla vista
 * Cartelle) parte con quelli.
 */
export function ShareDialog({ project, documents, folderId, defaultName = "", onClose }: {
  project: Pick<Project, "id">; documents: DocumentRow[]; folderId?: string; defaultName?: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [docs, setDocs] = useState<DocumentRow[]>(documents);
  const [target, setTarget] = useState<string>(folderId ?? "new");
  const [name, setName] = useState(defaultName);
  const [expiry, setExpiry] = useState("30");
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [result, setResult] = useState<ShareFolder | null>(null);
  const [password, setPassword] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQ(input), 300); return () => clearTimeout(t); }, [input]);

  const { data: folders } = useQuery({
    queryKey: ["share-folders", project.id],
    queryFn: () => api<{ items: ShareFolder[]; can_share: boolean }>(`/projects/${project.id}/share-folders`),
    enabled: !folderId,
  });
  const mine = (folders?.items ?? []).filter((f) => f.mine);
  const { data: options = [], isFetching } = useQuery({
    queryKey: ["share-picker", project.id, q],
    queryFn: () => api<{ items: DocumentRow[] }>(`/projects/${project.id}/documents?limit=30${q ? `&q=${encodeURIComponent(q)}` : ""}`)
      .then((r) => r.items.filter((d) => !d.archived_at)),
  });

  const save = useMutation({
    mutationFn: async () => {
      const ids = docs.map((d) => d.id);
      if (target === "new") {
        const exp = expiryBody(expiry);
        return api<ShareFolder>(`/projects/${project.id}/share-folders`, {
          method: "POST", json: { name: name.trim(), document_ids: ids, expires_at: "expires_at" in exp ? exp.expires_at : null,
                                  password: password || null },
        });
      }
      return api<ShareFolder>(`/share-folders/${target}/documents`, { method: "POST", json: { document_ids: ids } });
    },
    onSuccess: (f) => {
      qc.invalidateQueries({ queryKey: ["share-folders", project.id] });
      qc.invalidateQueries({ queryKey: ["share-folder", f.id] });
      if (folderId) onClose(); else setResult(f);
    },
  });
  const wip = docs.filter((d) => d.current_state === "WIP" || !d.current_state).length;
  const valid = (target !== "new" || (name.trim().length > 0 && (password === "" || password.length >= 6)))
    && (docs.length > 0 || target === "new");

  if (result) {
    const blocked = (result.files ?? []).filter((x) => !x.available).length;
    return (
      <Dialog open onClose={onClose} fullWidth maxWidth="sm">
        <DialogTitle>Link pronto</DialogTitle>
        <DialogContent>
          <Stack spacing={2} mt={1}>
            <Typography>Manda questo link: chi lo apre vede «{result.name}» e scarica i file, senza account.</Typography>
            {result.token && (
              <Stack direction="row" spacing={1}>
                <TextField size="small" fullWidth value={shareUrl(result)} inputProps={{ readOnly: true, "aria-label": "Link" }}
                           onFocus={(e) => e.target.select()} />
                <CopyLink f={result} />
              </Stack>
            )}
            <OnlyInOffice f={result} />
            {blocked > 0 && (
              <Alert severity="warning">
                {blocked === 1 ? "Un documento non si scarica ancora" : `${blocked} documenti non si scaricano ancora`} dal link:
                il motivo è scritto nella cartella (di solito è ancora in lavorazione e va condiviso o pubblicato).
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button component={RouterLink} to={`/progetti/${project.id}/link/${result.id}`} onClick={onClose}>Apri la cartella</Button>
          <Button startIcon={<MailOutlineIcon />} onClick={() => setSending(true)}>Manda per email</Button>
          <Button variant="contained" onClick={onClose}>Fatto</Button>
        </DialogActions>
        {sending && <SendDialog folder={result} onClose={() => setSending(false)} onSent={(x) => { setResult(x); setSending(false); }} />}
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{folderId ? "Aggiungi documenti" : "Condividi con un link"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {save.error && <Alert severity="error">{(save.error as ApiError).message}</Alert>}
          <Autocomplete multiple options={options} value={docs} onChange={(_, v) => setDocs(v)} loading={isFetching}
                        filterOptions={(x) => x} inputValue={input} onInputChange={(_, v, reason) => reason !== "reset" && setInput(v)}
                        getOptionLabel={(d) => d.title} isOptionEqualToValue={(a, b) => a.id === b.id}
                        renderOption={(props, d) => (
                          <li {...props} key={d.id}>
                            <Box>
                              <Typography fontSize={14}>{d.title}</Typography>
                              <Typography variant="caption" fontFamily="monospace" color="text.secondary">
                                {d.identifier} · {d.current_revision}{d.current_state === "WIP" ? " · in lavorazione" : ""}
                              </Typography>
                            </Box>
                          </li>
                        )}
                        renderInput={(p) => <TextField {...p} label="Documenti" placeholder="Cerca per titolo o codice" autoFocus={!documents.length} />} />
          {wip > 0 && (
            <Alert severity="info">
              {wip === 1 ? "Un documento è" : `${wip} documenti sono`} ancora in lavorazione: si collegano subito, ma dal link si scaricano
              quando una revisione è condivisa o pubblicata.
            </Alert>
          )}
          {!folderId && (
            <RadioGroup value={target} onChange={(e) => setTarget(e.target.value)}>
              <FormControlLabel value="new" control={<Radio />} label="In una cartella condivisa nuova" />
              {target === "new" && (
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1} pl={4} pb={1}>
                  <TextField size="small" label="Nome" value={name} onChange={(e) => setName(e.target.value)} fullWidth
                             placeholder="Es. Tavole per l'impresa" autoFocus={documents.length > 0} />
                  <TextField select size="small" label="Il link scade" value={expiry} onChange={(e) => setExpiry(e.target.value)} sx={{ minWidth: 180 }}>
                    {EXPIRY.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                  </TextField>
                </Stack>
              )}
              {target === "new" && (
                <Box pl={4} pb={1}>
                  <TextField size="small" type="password" label="Password (facoltativa)" value={password} fullWidth
                             onChange={(e) => setPassword(e.target.value)} inputProps={{ autoComplete: "new-password" }}
                             error={password !== "" && password.length < 6}
                             helperText="Se la metti, chi apre il link deve scriverla. Almeno 6 caratteri." />
                </Box>
              )}
              {mine.map((f) => (
                <FormControlLabel key={f.id} value={f.id} control={<Radio />}
                                  label={<span>In «{f.name}» <Typography component="span" variant="caption" color="text.secondary">({f.items} file)</Typography></span>} />
              ))}
            </RadioGroup>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Annulla</Button>
        <Button variant="contained" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          {folderId ? "Aggiungi" : target === "new" ? "Crea il link" : "Aggiungi e mostra il link"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Manda il link per email a clienti e fornitori: indirizzi qualsiasi, niente account. La password non va nell'email. */
export function SendDialog({ folder, onClose, onSent }: { folder: ShareFolder; onClose: () => void; onSent: (f: ShareFolder) => void }) {
  const qc = useQueryClient();
  const [emails, setEmails] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState<number | null>(null);
  // un indirizzo scritto e non ancora confermato con Invio conta lo stesso
  const all = [...emails, ...(EMAIL_RE.test(input.trim()) ? [input.trim()] : [])];
  const bad = emails.filter((e) => !EMAIL_RE.test(e));
  const send = useMutation({
    mutationFn: () => api<ShareFolder & { sent: number }>(`/share-folders/${folder.id}/send`, {
      method: "POST", json: { emails: all, message },
    }),
    onSuccess: (x) => {
      qc.invalidateQueries({ queryKey: ["share-folders", folder.project_id] });
      onSent(x);
      setDone(x.sent);
    },
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Manda il link per email</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {send.error && <Alert severity="error">{(send.error as ApiError).message}</Alert>}
          {done !== null ? (
            <Alert severity="success">Email mandata a {done === 1 ? "1 persona" : `${done} persone`}.</Alert>
          ) : (
            <>
              <OnlyInOffice f={folder} />
              <Autocomplete multiple freeSolo options={[] as string[]} value={emails} inputValue={input}
                            onInputChange={(_, v) => setInput(v)}
                            onChange={(_, v) => { setEmails(v.map((x) => x.trim()).filter(Boolean)); setInput(""); }}
                            renderTags={(value, getTagProps) => value.map((e, i) => (
                              <Chip {...getTagProps({ index: i })} key={e} size="small" label={e} color={EMAIL_RE.test(e) ? "default" : "error"} />
                            ))}
                            renderInput={(p) => <TextField {...p} label="Email dei destinatari" autoFocus
                                                           helperText="Scrivi un indirizzo e premi Invio; fino a 20. Non serve che abbiano un account." />} />
              <TextField label="Messaggio (facoltativo)" multiline minRows={3} value={message} onChange={(e) => setMessage(e.target.value)}
                         placeholder="Es. Buongiorno, ecco le tavole aggiornate per il preventivo." />
              {folder.has_password && (
                <Alert severity="info" icon={<LockIcon fontSize="small" />}>
                  Il link è protetto da password: l'email non la contiene, comunicala a parte (telefono, messaggio).
                </Alert>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {done !== null ? <Button variant="contained" onClick={onClose}>Chiudi</Button> : (
          <>
            <Button onClick={onClose}>Annulla</Button>
            <Button variant="contained" startIcon={<MailOutlineIcon />}
                    disabled={all.length === 0 || all.length > 20 || bad.length > 0 || send.isPending}
                    onClick={() => send.mutate()}>Manda</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
