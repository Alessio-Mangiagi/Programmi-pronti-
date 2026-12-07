// "><(((º> sabusabu <º)))><"
// Pagina del link per MANDARE file (ADR-61): si apre senza account. Chi la riceve scrive il proprio nome, trascina i
// file (o li sceglie) e li manda; ogni file mostra l'avanzamento e l'esito (ricevuto, formato non accettato,
// troppo grande, antivirus). Il file va nel corpo della richiesta (XMLHttpRequest per avere l'avanzamento).
import { DragEvent, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Alert, Box, Button, CircularProgress, Container, LinearProgress, List, ListItem, ListItemText, Paper, Stack, TextField,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import { formatBytes } from "./project/Documents";

interface PublicRequest {
  name: string; note: string; expires_at: string | null;
  project: { code: string; name: string };
  requested_by: { name: string; organization: string };
  max_file_bytes: number; allowed: string[];
}
interface Item { key: string; file: File; progress: number; state: "waiting" | "sending" | "done" | "error"; message?: string }

const day = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { dateStyle: "medium" });
const ext = (name: string) => {
  const n = name.toLowerCase();
  return n.endsWith(".pdf.p7m") ? "p7m" : n.includes(".") ? n.slice(n.lastIndexOf(".") + 1) : "";
};

function send(url: string, file: File, onProgress: (p: number) => void): Promise<{ ok: boolean; message?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status === 201) return resolve({ ok: true });
      let message = "Non ricevuto: riprova";
      try { message = JSON.parse(xhr.responseText)?.error?.message ?? message; } catch { /* risposta non JSON */ }
      resolve({ ok: false, message });
    };
    xhr.onerror = () => resolve({ ok: false, message: "Connessione interrotta: riprova" });
    xhr.send(file);
  });
}

export function RiceviPage() {
  const { token = "" } = useParams();
  const base = `/api/public/request/${encodeURIComponent(token)}`;
  const [data, setData] = useState<PublicRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Manda i file";
    fetch(base, { credentials: "omit" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error?.message ?? "Link non disponibile");
        setData(body);
        document.title = `${body.name} — manda i file`;
      })
      .catch((e: Error) => setError(e.message));
  }, [base]);

  const update = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const add = (files: FileList | null) => {
    if (!files || !data) return;
    const next: Item[] = Array.from(files).map((file, i) => {
      const key = `${Date.now()}-${i}-${file.name}`;
      if (!data.allowed.includes(ext(file.name))) return { key, file, progress: 0, state: "error", message: "Formato non accettato" };
      if (file.size > data.max_file_bytes) return { key, file, progress: 0, state: "error", message: `Oltre ${formatBytes(data.max_file_bytes)}` };
      if (file.size === 0) return { key, file, progress: 0, state: "error", message: "File vuoto" };
      return { key, file, progress: 0, state: "waiting" };
    });
    setItems((xs) => [...xs, ...next]);
  };
  const sendAll = async () => {
    setBusy(true);
    const params = new URLSearchParams({ name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) });
    for (const it of items.filter((x) => x.state === "waiting")) {
      update(it.key, { state: "sending" });
      const r = await send(`${base}/files?${params}`, it.file, (p) => update(it.key, { progress: p }));
      update(it.key, r.ok ? { state: "done", progress: 100 } : { state: "error", message: r.message });
    }
    setBusy(false);
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); };
  const waiting = items.filter((x) => x.state === "waiting").length;
  const sent = items.filter((x) => x.state === "done").length;

  return (
    <Box minHeight="100vh" bgcolor="background.default" py={{ xs: 2, sm: 5 }}>
      <Container maxWidth="md">
        <Stack spacing={2}>
          <Typography variant="overline" color="text.secondary" fontWeight={700} letterSpacing={1.5}>SkyTower · manda i file</Typography>
          {error && <Alert severity="warning" variant="outlined">{error}</Alert>}
          {!data && !error && <Stack alignItems="center" py={8}><CircularProgress /></Stack>}
          {data && (
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="h4" fontWeight={600} sx={{ overflowWrap: "anywhere" }}>{data.name}</Typography>
                  <Typography color="text.secondary" mt={0.5}>
                    Richiesta da <b>{data.requested_by.name}</b> ({data.requested_by.organization}) · commessa {data.project.code} — {data.project.name}
                  </Typography>
                  {data.expires_at && <Typography variant="body2" color="text.secondary">Il link vale fino al {day(data.expires_at)}.</Typography>}
                </Box>
                {data.note && <Alert severity="info" icon={false} sx={{ whiteSpace: "pre-wrap" }}>{data.note}</Alert>}
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                  <TextField label="Il tuo nome e l'azienda" value={name} onChange={(e) => setName(e.target.value)} required fullWidth
                             placeholder="Es. Mario Rossi — Rossi Costruzioni" inputProps={{ maxLength: 200, autoComplete: "name" }} />
                  <TextField label="Email (facoltativa)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} fullWidth
                             inputProps={{ maxLength: 254, autoComplete: "email" }} />
                </Stack>
                <TextField label="Nota per chi riceve (facoltativa)" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2}
                           inputProps={{ maxLength: 2000 }} />
                <Box onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
                     onClick={() => input.current?.click()} role="button" tabIndex={0} aria-label="Scegli i file da mandare"
                     onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
                     sx={{ border: 2, borderStyle: "dashed", borderColor: over ? "primary.main" : "divider", borderRadius: 2, p: 4,
                           textAlign: "center", cursor: "pointer", bgcolor: over ? "action.hover" : "transparent" }}>
                  <CloudUploadIcon color="primary" sx={{ fontSize: 40 }} />
                  <Typography fontWeight={600}>Trascina qui i file oppure tocca per sceglierli</Typography>
                  <Typography variant="body2" color="text.secondary">
                    PDF, documenti Office, disegni, modelli, immagini, archivi ZIP · fino a {formatBytes(data.max_file_bytes)} per file
                  </Typography>
                  <input ref={input} type="file" multiple hidden data-testid="file-input"
                         onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
                </Box>
                {items.length > 0 && (
                  <List disablePadding aria-label="File da mandare">
                    {items.map((it) => (
                      <ListItem key={it.key} divider disableGutters sx={{ gap: 1.5 }}>
                        {it.state === "done" ? <CheckCircleIcon color="success" /> : it.state === "error" ? <ErrorOutlineIcon color="error" /> : null}
                        <ListItemText sx={{ minWidth: 0 }}
                                      primary={<Typography sx={{ overflowWrap: "anywhere" }}>{it.file.name}</Typography>}
                                      secondary={it.state === "error" ? it.message : it.state === "done" ? "Ricevuto" : formatBytes(it.file.size)}
                                      secondaryTypographyProps={{ color: it.state === "error" ? "error" : it.state === "done" ? "success.main" : "text.secondary" }} />
                        {it.state === "sending" && <Box width={120}><LinearProgress variant="determinate" value={it.progress} /></Box>}
                      </ListItem>
                    ))}
                  </List>
                )}
                {sent > 0 && waiting === 0 && !busy && (
                  <Alert severity="success">
                    {sent === 1 ? "File ricevuto" : `${sent} file ricevuti`}: {data.requested_by.name} li trova nella sua casella. Puoi chiudere la pagina.
                  </Alert>
                )}
                <Button variant="contained" size="large" startIcon={<CloudUploadIcon />} disabled={!name.trim() || waiting === 0 || busy}
                        onClick={sendAll}>
                  {busy ? "Invio in corso…" : waiting > 0 ? `Manda ${waiting === 1 ? "1 file" : `${waiting} file`}` : "Manda"}
                </Button>
                {!name.trim() && waiting > 0 && <Typography variant="body2" color="text.secondary">Scrivi il tuo nome per mandare i file.</Typography>}
              </Stack>
            </Paper>
          )}
          <Typography variant="caption" color="text.secondary" textAlign="center">
            I file passano dal controllo antivirus e arrivano solo a chi ti ha mandato il link, che li inserisce nell'archivio della commessa.
          </Typography>
        </Stack>
      </Container>
    </Box>
  );
}
