// "><(((º> sabusabu <º)))><"
// Ricevere file con un link (ADR-61): clienti e fornitori caricano documenti senza account. I file arrivano in una
// casella «Ricevuti» fuori dal CDE, già passati dall'antivirus; da qui si accettano (documento WIP della cartella,
// con il naming della commessa) o si scartano. Seconda metà della scheda «Condivisi con link».
import { useMemo, useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Box, Breadcrumbs, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  InputAdornment, Link, MenuItem, Paper, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField,
  Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AutorenewIcon from "@mui/icons-material/Autorenew";
import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DownloadIcon from "@mui/icons-material/Download";
import LinkIcon from "@mui/icons-material/Link";
import MoveToInboxIcon from "@mui/icons-material/MoveToInbox";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { api, apiDownload, ApiError, Container, Project } from "../../api";
import { useContainers } from "../../components/ProjectTree";
import { formatBytes } from "./Documents";
import { CopyLink, OnlyInOffice } from "./LinkCondivisi";

export interface ReceivedFile {
  id: string; uploader_name: string; uploader_email: string | null; uploader_note: string; original_filename: string;
  size_bytes: number; received_at: string; status: "RECEIVED" | "ACCEPTED" | "REJECTED"; decided_at: string | null;
  document_id: string | null; document_identifier: string | null; decided_by_name: string | null;
}
export interface FileRequest {
  id: string; project_id: string; container_id: string; container_name: string | null; name: string; note: string;
  created_by: string; created_by_name: string; created_at: string; link_enabled: boolean; expires_at: string | null;
  notify_on_upload: boolean; received_count: number; last_received_at: string | null; to_review: number;
  mine: boolean; link_status: "ACTIVE" | "DISABLED" | "EXPIRED"; token: string | null; public_base: string | null;
  uploads?: ReceivedFile[];
}

const requestUrl = (r: { token: string | null; public_base?: string | null }) =>
  `${r.public_base ?? window.location.origin}/ricevi/${r.token}`;
const when = (iso: string) => new Date(iso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });
const day = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { dateStyle: "medium" });
const STATUS = {
  ACTIVE: { label: "Link attivo", color: "success" as const },
  DISABLED: { label: "Link spento", color: "default" as const },
  EXPIRED: { label: "Link scaduto", color: "warning" as const },
};
const EXPIRY = [
  { value: "7", label: "Fra 7 giorni" }, { value: "30", label: "Fra 30 giorni" }, { value: "90", label: "Fra 3 mesi" },
  { value: "365", label: "Fra un anno" }, { value: "none", label: "Nessuna scadenza" },
];
function expiryDate(choice: string): string | null {
  if (choice === "none") return null;
  const d = new Date();
  d.setDate(d.getDate() + Number(choice));
  d.setHours(23, 59, 0, 0);
  return d.toISOString();
}
// tipo informativo ISO 19650 proposto all'accettazione (vuoto = dal formato del file)
const TYPES = [
  { value: "", label: "Dal formato del file" }, { value: "RP", label: "RP — Relazione" }, { value: "DR", label: "DR — Disegno" },
  { value: "M3", label: "M3 — Modello 3D" }, { value: "SH", label: "SH — Tabella" }, { value: "CO", label: "CO — Corrispondenza" },
  { value: "SP", label: "SP — Specifica" }, { value: "CA", label: "CA — Calcolo" },
];

/** Cartelle dove chi crea la richiesta può scrivere (mai le aree riservate), con il percorso per riconoscerle. */
function useWritableFolders(projectId: string) {
  const { data: containers = [] } = useContainers(projectId);
  return useMemo(() => {
    const byId = new Map(containers.map((c) => [c.id, c]));
    const path = (c: Container) => {
      const parts: string[] = [];
      for (let x: Container | undefined = c; x; x = x.parent_id ? byId.get(x.parent_id) : undefined) parts.unshift(x.name);
      return parts.join(" / ");
    };
    return containers.filter((c) => c.my_actions.includes("WRITE") && !c.is_private)
      .map((c) => ({ id: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label, "it"));
  }, [containers]);
}

export function RequestList({ project }: { project: Project }) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ["file-requests", project.id],
    queryFn: () => api<{ items: FileRequest[]; public_base: string | null }>(`/projects/${project.id}/file-requests`),
  });
  const rows = data?.items ?? [];
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
        <Typography color="text.secondary" flexGrow={1}>
          Manda un link a clienti e fornitori: caricano i loro documenti senza account. I file arrivano qui, già controllati
          dall'antivirus, e li accetti in una cartella o li scarti.
        </Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>Nuova richiesta di file</Button>
      </Stack>
      {data && <OnlyInOffice f={data} />}
      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        {!isLoading && rows.length === 0 ? (
          <Stack alignItems="center" spacing={1} py={5} px={2} textAlign="center">
            <MoveToInboxIcon color="disabled" fontSize="large" />
            <Typography color="text.secondary">Nessuna richiesta di file. Creane una e manda il link a chi deve mandarti i documenti.</Typography>
          </Stack>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow sx={{ "& th": { color: "text.secondary", fontWeight: 600, bgcolor: "background.default" } }}>
                <TableCell>Richiesta</TableCell><TableCell>Cartella</TableCell><TableCell>Link</TableCell>
                <TableCell align="right">Ricevuti</TableCell><TableCell align="right">Da vedere</TableCell><TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} hover sx={{ cursor: "pointer" }} onClick={() => navigate(`/progetti/${project.id}/link/ricevi/${r.id}`)}>
                  <TableCell>
                    <Link component={RouterLink} to={`/progetti/${project.id}/link/ricevi/${r.id}`} fontWeight={600} underline="hover"
                          color="inherit" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                    {!r.mine && <Typography variant="caption" display="block" color="text.secondary">di {r.created_by_name}</Typography>}
                  </TableCell>
                  <TableCell>{r.container_name}</TableCell>
                  <TableCell><Chip size="small" color={STATUS[r.link_status].color} label={STATUS[r.link_status].label} /></TableCell>
                  <TableCell align="right">{r.received_count}</TableCell>
                  <TableCell align="right">{r.to_review > 0 ? <Chip size="small" color="secondary" label={r.to_review} /> : "—"}</TableCell>
                  <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                    {r.token && r.link_status === "ACTIVE" && <CopyLink f={r} url={requestUrl(r)} size="small" />}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
      {creating && <NewRequestDialog project={project} onClose={() => setCreating(false)} />}
    </Stack>
  );
}

function NewRequestDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const folders = useWritableFolders(project.id);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [folder, setFolder] = useState("");
  const [expiry, setExpiry] = useState("30");
  const create = useMutation({
    mutationFn: () => api<FileRequest>(`/projects/${project.id}/file-requests`, {
      method: "POST", json: { name: name.trim(), note, container_id: folder, expires_at: expiryDate(expiry) },
    }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["file-requests", project.id] });
      onClose();
      navigate(`/progetti/${project.id}/link/ricevi/${r.id}`);
    },
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Nuova richiesta di file</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {create.error && <Alert severity="error">{(create.error as ApiError).message}</Alert>}
          <TextField label="Nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus
                     placeholder="Es. Documenti di sicurezza dell'impresa Rossi" />
          <TextField label="Istruzioni per chi carica (facoltative)" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2}
                     placeholder="Es. Mandate POS, DURC e attestati dei lavoratori in PDF." />
          <TextField select label="Cartella dove finiranno i file accettati" value={folder} onChange={(e) => setFolder(e.target.value)}
                     helperText={folders.length === 0 ? "Non puoi scrivere in nessuna cartella di questa commessa" : "Puoi sceglierne un'altra quando accetti un file"}>
            {folders.map((f) => <MenuItem key={f.id} value={f.id}>{f.label}</MenuItem>)}
          </TextField>
          <TextField select label="Il link scade" value={expiry} onChange={(e) => setExpiry(e.target.value)} sx={{ maxWidth: 240 }}>
            {EXPIRY.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Annulla</Button>
        <Button variant="contained" disabled={!name.trim() || !folder || create.isPending} onClick={() => create.mutate()}>Crea il link</Button>
      </DialogActions>
    </Dialog>
  );
}

export function RequestDetail({ project, id }: { project: Project; id: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const key = ["file-request", id];
  const [confirm, setConfirm] = useState<"regenerate" | "delete" | null>(null);
  const [accepting, setAccepting] = useState<ReceivedFile | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const { data: r, error } = useQuery({ queryKey: key, queryFn: () => api<FileRequest>(`/file-requests/${id}`) });
  const done = (next: FileRequest | null) => {
    if (next) qc.setQueryData<FileRequest>(key, next);
    qc.invalidateQueries({ queryKey: ["file-requests", project.id] });
  };
  const patch = useMutation({
    mutationFn: (body: object) => api<FileRequest>(`/file-requests/${id}`, { method: "PATCH", json: body }),
    onSuccess: done,
  });
  const regenerate = useMutation({
    mutationFn: () => api<FileRequest>(`/file-requests/${id}/regenerate`, { method: "POST" }),
    onSuccess: (x) => { done(x); setConfirm(null); },
  });
  const remove = useMutation({
    mutationFn: () => api(`/file-requests/${id}`, { method: "DELETE" }),
    onSuccess: () => { done(null); navigate(`/progetti/${project.id}/link/ricevi`); },
  });
  const reject = useMutation({
    mutationFn: (uploadId: string) => api<FileRequest>(`/file-request-uploads/${uploadId}/reject`, { method: "POST" }),
    onSuccess: done,
  });
  const download = useMutation({
    mutationFn: (f: ReceivedFile) => apiDownload(`/file-request-uploads/${f.id}/download`, f.original_filename),
  });

  if (error) return <Alert severity="error">{(error as ApiError).status === 404 ? "Richiesta non trovata" : (error as Error).message}</Alert>;
  if (!r) return null;
  const uploads = r.uploads ?? [];
  const err = (patch.error || regenerate.error || remove.error || reject.error || download.error) as ApiError | null;

  return (
    <Stack spacing={2}>
      <Breadcrumbs>
        <Link component={RouterLink} to={`/progetti/${project.id}/link/ricevi`} underline="hover" color="inherit">Ricevere file</Link>
        <Typography color="text.primary">{r.name}</Typography>
      </Breadcrumbs>
      {err && <Alert severity="error">{err.message}</Alert>}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={2}>
          <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap>
            <Typography variant="h6" flexGrow={1}>Link per mandarti i file</Typography>
            <Chip color={STATUS[r.link_status].color} label={STATUS[r.link_status].label} />
            <Typography variant="body2" color="text.secondary">
              File ricevuti: {r.received_count}{r.last_received_at ? `, l'ultimo il ${day(r.last_received_at)}` : ""} · finiscono in «{r.container_name}»
            </Typography>
          </Stack>
          {r.mine && r.token ? (
            <>
              <OnlyInOffice f={r} />
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                <TextField size="small" fullWidth value={requestUrl(r)} inputProps={{ readOnly: true, "aria-label": "Link" }}
                           onFocus={(e) => e.target.select()}
                           InputProps={{ startAdornment: <InputAdornment position="start"><LinkIcon fontSize="small" /></InputAdornment> }} />
                <CopyLink f={r} url={requestUrl(r)} />
                <Button startIcon={<OpenInNewIcon />} href={requestUrl(r)} target="_blank" rel="noopener">Apri la pagina</Button>
              </Stack>
            </>
          ) : (
            <Alert severity="info">Richiesta di {r.created_by_name}: il link lo vede solo chi l'ha creata. Da Project Admin puoi spegnerlo o eliminarla.</Alert>
          )}
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }} flexWrap="wrap" useFlexGap>
            <FormControlLabel label="Link attivo" disabled={!r.mine && !r.link_enabled}
                              control={<Switch checked={enabled ?? r.link_enabled} onChange={(e) => {
                                const v = e.target.checked;
                                setEnabled(v);
                                patch.mutate({ link_enabled: v }, { onSettled: () => setEnabled(null) });
                              }} />} />
            {r.mine && (
              <TextField select size="small" label="Scadenza" value="" sx={{ minWidth: 220 }}
                         onChange={(e) => patch.mutate(e.target.value === "none" ? { clear_expiry: true } : { expires_at: expiryDate(e.target.value) })}
                         SelectProps={{ displayEmpty: true, renderValue: () => (r.expires_at ? `Fino al ${day(r.expires_at)}` : "Nessuna scadenza") }}>
                {EXPIRY.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
              </TextField>
            )}
            {r.mine && (
              <FormControlLabel label="Avvisami quando arrivano file"
                                control={<Switch checked={r.notify_on_upload} onChange={(e) => patch.mutate({ notify_on_upload: e.target.checked })} />} />
            )}
            <Box flexGrow={1} />
            {r.mine && <Button startIcon={<AutorenewIcon />} onClick={() => setConfirm("regenerate")}>Nuovo link</Button>}
            <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={() => setConfirm("delete")}>Elimina richiesta</Button>
          </Stack>
          {r.note && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-wrap" }}>Istruzioni: {r.note}</Typography>}
        </Stack>
      </Paper>

      <Typography variant="h6">
        File ricevuti <Typography component="span" color="text.secondary">({uploads.filter((u) => u.status === "RECEIVED").length} da vedere)</Typography>
      </Typography>
      <Paper variant="outlined" sx={{ overflowX: "auto" }}>
        {uploads.length === 0 ? (
          <Typography color="text.secondary" textAlign="center" py={5}>Ancora nessun file. Manda il link a chi deve caricarli.</Typography>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow sx={{ "& th": { color: "text.secondary", fontWeight: 600, bgcolor: "background.default" } }}>
                <TableCell>File</TableCell><TableCell>Da</TableCell><TableCell>Arrivato</TableCell>
                <TableCell align="right">Dimensione</TableCell><TableCell>Stato</TableCell><TableCell align="right" />
              </TableRow>
            </TableHead>
            <TableBody>
              {uploads.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <Typography variant="body2" fontWeight={500} sx={{ overflowWrap: "anywhere" }}>{u.original_filename}</Typography>
                    {u.uploader_note && <Typography variant="caption" color="text.secondary">«{u.uploader_note}»</Typography>}
                  </TableCell>
                  <TableCell>
                    {u.uploader_name}
                    {u.uploader_email && <Typography variant="caption" display="block" color="text.secondary">{u.uploader_email}</Typography>}
                  </TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{when(u.received_at)}</TableCell>
                  <TableCell align="right" sx={{ color: "text.secondary" }}>{formatBytes(u.size_bytes)}</TableCell>
                  <TableCell>
                    {u.status === "RECEIVED" && <Chip size="small" color="secondary" label="Da vedere" />}
                    {u.status === "ACCEPTED" && (
                      <Tooltip title={`Accettato da ${u.decided_by_name ?? ""}`}>
                        <Chip size="small" color="success" icon={<CheckIcon />} label={u.document_identifier ?? "Accettato"}
                              component={u.document_id ? RouterLink : "div"} to={u.document_id ? `/documenti/${u.document_id}` : undefined}
                              clickable={!!u.document_id} />
                      </Tooltip>
                    )}
                    {u.status === "REJECTED" && <Chip size="small" variant="outlined" label="Scartato" />}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Button size="small" startIcon={<DownloadIcon />} disabled={download.isPending} onClick={() => download.mutate(u)}
                            aria-label={`Scarica ${u.original_filename}`}>Scarica</Button>
                    {u.status === "RECEIVED" && (
                      <>
                        <Button size="small" variant="contained" startIcon={<CheckIcon />} onClick={() => setAccepting(u)}
                                aria-label={`Accetta ${u.original_filename}`}>Accetta</Button>
                        <Button size="small" startIcon={<CloseIcon />} disabled={reject.isPending} onClick={() => reject.mutate(u.id)}
                                aria-label={`Scarta ${u.original_filename}`}>Scarta</Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
      {accepting && <AcceptDialog project={project} request={r} file={accepting} onClose={() => setAccepting(null)} onDone={done} />}
      <Dialog open={confirm !== null} onClose={() => setConfirm(null)}>
        <DialogTitle>{confirm === "delete" ? "Eliminare la richiesta di file?" : "Creare un link nuovo?"}</DialogTitle>
        <DialogContent>
          <Typography>
            {confirm === "delete"
              ? "Il link smette subito di funzionare e i file non ancora accettati spariscono dalla casella. I documenti già accettati restano nel CDE."
              : "Il link di adesso smette subito di funzionare: a chi deve ancora mandarti file va mandato quello nuovo."}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)}>Annulla</Button>
          <Button variant="contained" color={confirm === "delete" ? "error" : "primary"} disabled={regenerate.isPending || remove.isPending}
                  onClick={() => (confirm === "delete" ? remove.mutate() : regenerate.mutate())}>
            {confirm === "delete" ? "Elimina" : "Crea link nuovo"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function AcceptDialog({ project, request, file, onClose, onDone }: {
  project: Project; request: FileRequest; file: ReceivedFile; onClose: () => void; onDone: (r: FileRequest) => void;
}) {
  const folders = useWritableFolders(project.id);
  const [folder, setFolder] = useState(request.container_id);
  const [title, setTitle] = useState(file.original_filename.replace(/\.[^.]+$/, ""));
  const [type, setType] = useState("");
  const accept = useMutation({
    mutationFn: () => api<FileRequest & { identifier: string }>(`/file-request-uploads/${file.id}/accept`, {
      method: "POST", json: { container_id: folder, title, type },
    }),
    onSuccess: (x) => { onDone(x); onClose(); },
  });
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Accetta nel CDE</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {accept.error && <Alert severity="error">{(accept.error as ApiError).message}</Alert>}
          <Typography variant="body2" color="text.secondary">
            «{file.original_filename}» da {file.uploader_name} diventa un documento in lavorazione (WIP) della cartella, con il nome
            secondo la regola della commessa. Chi l'ha mandato resta scritto nella descrizione.
          </Typography>
          <TextField label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} />
          <TextField select label="Cartella" value={folder} onChange={(e) => setFolder(e.target.value)}>
            {folders.map((f) => <MenuItem key={f.id} value={f.id}>{f.label}</MenuItem>)}
          </TextField>
          <TextField select label="Tipo di documento" value={type} onChange={(e) => setType(e.target.value)} sx={{ maxWidth: 300 }}>
            {TYPES.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Annulla</Button>
        <Button variant="contained" startIcon={<CheckIcon />} disabled={!title.trim() || !folder || accept.isPending}
                onClick={() => accept.mutate()}>{accept.isPending ? "Importo…" : "Accetta"}</Button>
      </DialogActions>
    </Dialog>
  );
}
