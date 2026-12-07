// "><(((º> sabusabu <º)))><"
// Pagina del link di una cartella condivisa (ADR-60): si apre SENZA account. Elenco dei file con "Scarica" e
// "Scarica tutto". I download sono link normali verso l'API pubblica (/api/public/share/...): il browser li apre
// da solo, niente token né sessione. Pensata anche per il telefono di chi riceve il link.
import { lazy, Suspense, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  Alert, AppBar, Box, Button, Chip, CircularProgress, Container, Dialog, Divider, IconButton, List, ListItem, ListItemText,
  Paper, Stack, TextField, Toolbar, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import LockIcon from "@mui/icons-material/Lock";
import VisibilityIcon from "@mui/icons-material/Visibility";
import ZoomInIcon from "@mui/icons-material/ZoomIn";
import ZoomOutIcon from "@mui/icons-material/ZoomOut";
import DownloadIcon from "@mui/icons-material/Download";
import FolderZipIcon from "@mui/icons-material/FolderZip";
import InsertDriveFileOutlinedIcon from "@mui/icons-material/InsertDriveFileOutlined";
import { formatBytes } from "./project/Documents";

// Visualizzatore PDF.js dell'app (si carica solo quando si apre un PDF)
const PdfView = lazy(() => import("../components/markup/PdfView"));

interface PublicFile {
  id: string; title: string; identifier: string; revision: string; state: "SHARED" | "PUBLISHED";
  date: string; filename: string; size_bytes: number; viewable: boolean;
}
interface PublicFolder {
  name: string; note: string; expires_at: string | null;
  project: { code: string; name: string };
  shared_by: { name: string; organization: string };
  files: PublicFile[]; total_bytes: number;
}

const STATE: Record<PublicFile["state"], string> = { SHARED: "Condiviso", PUBLISHED: "Pubblicato" };
const day = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { dateStyle: "medium" });

export function CondivisoPage() {
  const { token = "" } = useParams();
  const [data, setData] = useState<PublicFolder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<PublicFile | null>(null);
  const [locked, setLocked] = useState(false);          // il link chiede la password
  const [reload, setReload] = useState(0);
  const base = `/api/public/share/${encodeURIComponent(token)}`;

  useEffect(() => {
    document.title = "File condivisi";
    // same-origin: col cookie del permesso, se il link ha la password (vale solo sul percorso di questo link)
    fetch(base, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (res.status === 401 && body?.error?.code === "password_required") { setLocked(true); return; }
        if (!res.ok) throw new Error(body?.error?.message ?? "Link non disponibile");
        setLocked(false);
        setData(body);
        document.title = `${body.name} — file condivisi`;
      })
      .catch((e: Error) => setError(e.message));
  }, [base, reload]);

  return (
    <Box minHeight="100vh" bgcolor="background.default" py={{ xs: 2, sm: 5 }}>
      <Container maxWidth="md">
        <Stack spacing={2}>
          <Typography variant="overline" color="text.secondary" fontWeight={700} letterSpacing={1.5}>SkyTower · file condivisi</Typography>
          {error && <Alert severity="warning" variant="outlined">{error}</Alert>}
          {locked && <PasswordForm base={base} onUnlocked={() => setReload((n) => n + 1)} />}
          {!data && !error && !locked && <Stack alignItems="center" py={8}><CircularProgress /></Stack>}
          {data && (
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="h4" fontWeight={600} sx={{ overflowWrap: "anywhere" }}>{data.name}</Typography>
                  <Typography color="text.secondary" mt={0.5}>
                    Condiviso da <b>{data.shared_by.name}</b> ({data.shared_by.organization}) · commessa {data.project.code} — {data.project.name}
                  </Typography>
                  {data.expires_at && (
                    <Typography variant="body2" color="text.secondary">Il link vale fino al {day(data.expires_at)}.</Typography>
                  )}
                </Box>
                {data.note && <Alert severity="info" icon={false} sx={{ whiteSpace: "pre-wrap" }}>{data.note}</Alert>}
                {data.files.length === 0 ? (
                  <Typography color="text.secondary" py={3} textAlign="center">Al momento non ci sono file da scaricare.</Typography>
                ) : (
                  <>
                    <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} spacing={1}>
                      <Typography flexGrow={1} color="text.secondary">
                        {data.files.length === 1 ? "1 file" : `${data.files.length} file`} · {formatBytes(data.total_bytes)}
                      </Typography>
                      {data.files.length > 1 && (
                        <Button variant="contained" size="large" startIcon={<FolderZipIcon />} href={`${base}/zip`}>
                          Scarica tutto (ZIP)
                        </Button>
                      )}
                    </Stack>
                    <Divider />
                    <List disablePadding>
                      {data.files.map((f) => (
                        <ListItem key={f.id} divider disableGutters
                                  sx={{ gap: 1.5, flexWrap: { xs: "wrap", sm: "nowrap" }, alignItems: "center" }}>
                          <InsertDriveFileOutlinedIcon color="action" sx={{ display: { xs: "none", sm: "block" } }} />
                          <ListItemText
                            sx={{ minWidth: 0 }}
                            primary={<Typography fontWeight={500} sx={{ overflowWrap: "anywhere" }}>{f.title}</Typography>}
                            secondary={(
                              <Stack component="span" direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                <Typography component="span" variant="caption" fontFamily="monospace" sx={{ overflowWrap: "anywhere" }}>
                                  {f.identifier}
                                </Typography>
                                <Chip component="span" size="small" variant="outlined" label={`Rev. ${f.revision} · ${STATE[f.state]}`} />
                                <Typography component="span" variant="caption">{day(f.date)} · {formatBytes(f.size_bytes)}</Typography>
                              </Stack>
                            )}
                            secondaryTypographyProps={{ component: "span" }} />
                          <Stack direction="row" spacing={1} sx={{ width: { xs: "100%", sm: "auto" } }}>
                            {f.viewable && (
                              <Button variant="text" startIcon={<VisibilityIcon />} onClick={() => setOpen(f)}
                                      aria-label={`Guarda ${f.title}`} sx={{ flex: { xs: 1, sm: "none" } }}>
                                Guarda
                              </Button>
                            )}
                            <Button variant="outlined" startIcon={<DownloadIcon />} href={`${base}/files/${f.id}`}
                                    aria-label={`Scarica ${f.title}`} sx={{ flex: { xs: 1, sm: "none" } }}>
                              Scarica
                            </Button>
                          </Stack>
                        </ListItem>
                      ))}
                    </List>
                  </>
                )}
              </Stack>
            </Paper>
          )}
          {open && <Viewer file={open} url={`${base}/files/${open.id}?view=true`} download={`${base}/files/${open.id}`}
                           onClose={() => setOpen(null)} />}
          <Typography variant="caption" color="text.secondary" textAlign="center">
            I file arrivano dall'archivio documentale della commessa: sono sempre l'ultima versione condivisa o pubblicata.
          </Typography>
        </Stack>
      </Container>
    </Box>
  );
}

/** Il file a tutto schermo: PDF con PDF.js (va bene anche sul telefono), immagini così come sono. */
function Viewer({ file, url, download, onClose }: { file: PublicFile; url: string; download: string; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const pdf = file.filename.toLowerCase().endsWith(".pdf");
  return (
    <Dialog open fullScreen onClose={onClose} PaperProps={{ "aria-label": file.title }}>
      <AppBar position="sticky" color="default" elevation={1}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography fontWeight={600} noWrap flexGrow={1}>{file.title}</Typography>
          {pdf && (
            <>
              <IconButton aria-label="Riduci" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}><ZoomOutIcon /></IconButton>
              <IconButton aria-label="Ingrandisci" onClick={() => setZoom((z) => Math.min(6, z * 1.25))}><ZoomInIcon /></IconButton>
            </>
          )}
          <Button startIcon={<DownloadIcon />} href={download}>Scarica</Button>
          <IconButton aria-label="Chiudi" onClick={onClose}><CloseIcon /></IconButton>
        </Toolbar>
      </AppBar>
      <Box flexGrow={1} overflow="auto" bgcolor="#525659" p={{ xs: 1, sm: 2 }}>
        {failed && <Alert severity="warning">Il file non si apre nel browser: usa «Scarica».</Alert>}
        {pdf ? (
          <Suspense fallback={<Stack alignItems="center" py={8}><CircularProgress /></Stack>}>
            <PdfView url={url} zoom={zoom} focusPage={null} onPages={() => undefined} overlay={() => null}
                     onFit={(z) => setZoom(z)} onLoadError={() => setFailed(true)} />
          </Suspense>
        ) : (
          <Box component="img" src={url} alt={file.title} onError={() => setFailed(true)}
               sx={{ display: "block", maxWidth: "100%", mx: "auto", bgcolor: "#fff" }} />
        )}
      </Box>
    </Dialog>
  );
}

function PasswordForm({ base, onUnlocked }: { base: string; onUnlocked: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`${base}/unlock`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) { onUnlocked(); return; }
    const body = await res?.json().catch(() => null);
    setError(body?.error?.message ?? "Non riesco a verificare la password: riprova");
  };
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, maxWidth: 440 }}>
      <Stack component="form" spacing={2} onSubmit={submit}>
        <Stack direction="row" spacing={1} alignItems="center">
          <LockIcon color="action" />
          <Typography variant="h5" component="h1" fontWeight={600}>Serve una password</Typography>
        </Stack>
        <Typography color="text.secondary">
          Chi ti ha mandato il link ti ha comunicato una password a parte (telefono o messaggio).
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField type="password" label="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus
                   inputProps={{ autoComplete: "current-password" }} />
        <Button type="submit" variant="contained" size="large" disabled={!password || busy}>Apri i documenti</Button>
      </Stack>
    </Paper>
  );
}
