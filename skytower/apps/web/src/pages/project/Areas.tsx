// "><(((º> sabusabu <º)))><"
// Viste per area del CDE (ISO 19650): WIP, Condivisi, Pubblicati, Archiviati — su tutto il progetto.
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Alert, Box, Button, Checkbox, Chip, FormControlLabel, InputAdornment, Paper, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow,
  Tabs, TextField, Typography,
} from "@mui/material";
import LinkIcon from "@mui/icons-material/Link";
import SearchIcon from "@mui/icons-material/Search";
import { api, apiDownload, ApiError, Project } from "../../api";
import { DocumentDrawer, DocumentRow, formatBytes } from "./Documents";
import { ShareDialog } from "./LinkCondivisi";
import { ACTION_LABEL, CdeState, STATE_COLOR, STATE_LABEL, TransitionDialog, useTransitionRules } from "./Transitions";

const AREAS: CdeState[] = ["WIP", "SHARED", "PUBLISHED", "ARCHIVED"];
const AREA_HELP: Record<CdeState, string> = {
  WIP: "Visibile solo alla tua organizzazione.",
  SHARED: "Visibile al team di coordinamento (chi ha accesso al container).",
  PUBLISHED: "Visibile a tutti i membri del progetto.",
  ARCHIVED: "Sola lettura.",
};

export function AreasTab({ project }: { project: Project }) {
  const [area, setArea] = useState<CdeState>("WIP");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [inText, setInText] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [params, setParams] = useSearchParams();
  const [openDoc, setOpenDocState] = useState<string | null>(params.get("doc"));   // link delle notifiche
  const setOpenDoc = (id: string | null) => {
    setOpenDocState(id);
    if (!id && params.has("doc")) setParams((p) => { p.delete("doc"); return p; }, { replace: true });
  };
  const [action, setAction] = useState<CdeState | null>(null);
  const [sharing, setSharing] = useState(false);
  const { data: rules = [] } = useTransitionRules(project.id);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setSelected(new Set()), [area, search]);

  const { data } = useQuery({
    queryKey: ["area", project.id, area, search, inText],
    queryFn: () => api<{ items: (DocumentRow & { match_snippet?: string | null })[] }>(
      `/projects/${project.id}/documents?area=${area}&limit=200${search ? `&q=${encodeURIComponent(search)}${inText ? "&content=true" : ""}` : ""}`),
  });
  const items = data?.items ?? [];
  const targets = area === "ARCHIVED" ? [] : rules.filter((r) => r.from_state === area).map((r) => r.to_state);
  const chosen = items.filter((d) => selected.has(d.id));
  const zipIds = chosen.filter((d) => d.current_revision_id && d.current_scan_status === "CLEAN").map((d) => d.current_revision_id!);
  const zip = useMutation({
    mutationFn: () => apiDownload(`/projects/${project.id}/zip`, "documenti.zip", { method: "POST", json: { revision_ids: zipIds } }),
  });

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <Paper variant="outlined" sx={{ p: 2, overflowX: "auto" }}>
      <Tabs value={area} onChange={(_, v) => setArea(v)} variant="scrollable" sx={{ mb: 1 }}>
        {AREAS.map((a) => <Tab key={a} value={a} label={STATE_LABEL[a]} />)}
      </Tabs>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} mb={1}>
        <Typography variant="body2" color="text.secondary" flexGrow={1}>{AREA_HELP[area]}</Typography>
        <FormControlLabel sx={{ mr: 0 }} label="anche nel testo dei file"
                          control={<Checkbox size="small" checked={inText} onChange={(e) => setInText(e.target.checked)} />} />
        <TextField size="small" placeholder="Cerca" value={q} onChange={(e) => setQ(e.target.value)}
                   InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
        <Button variant="outlined" size="small" disabled={zipIds.length === 0 || zip.isPending} onClick={() => zip.mutate()}>
          Scarica ZIP {zipIds.length > 0 ? `(${zipIds.length})` : ""}
        </Button>
        {/* link per clienti e fornitori senza account (ADR-60): dal link escono solo condivisi e pubblicati */}
        {area !== "ARCHIVED" && !project.is_model && (
          <Button variant="outlined" size="small" startIcon={<LinkIcon />} disabled={chosen.length === 0} onClick={() => setSharing(true)}>
            Condividi con un link {chosen.length > 0 ? `(${chosen.length})` : ""}
          </Button>
        )}
        {targets.map((t) => (
          <Button key={t} variant="contained" size="small" disabled={chosen.length === 0} onClick={() => setAction(t)}>
            {ACTION_LABEL[t]} {chosen.length > 0 ? `(${chosen.length})` : ""}
          </Button>
        ))}
      </Stack>
      {zip.error && <Alert severity="error" sx={{ mb: 1 }}>{(zip.error as ApiError).message}</Alert>}
      {items.length === 0 ? (
        <Box py={3}><Typography color="text.secondary" textAlign="center">Nessun documento in quest'area.</Typography></Box>
      ) : (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox checked={chosen.length === items.length} indeterminate={chosen.length > 0 && chosen.length < items.length}
                          inputProps={{ "aria-label": "Seleziona tutti" }}
                          onChange={(e) => setSelected(e.target.checked ? new Set(items.map((d) => d.id)) : new Set())} />
              </TableCell>
              <TableCell>Identificativo</TableCell><TableCell>Titolo</TableCell><TableCell>Originatore</TableCell>
              <TableCell>Rev.</TableCell><TableCell>Idoneità</TableCell><TableCell>Stato</TableCell><TableCell>File</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((d) => (
              <TableRow key={d.id} hover selected={selected.has(d.id)} sx={{ cursor: "pointer" }} onClick={() => setOpenDoc(d.id)}>
                <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={selected.has(d.id)} onChange={() => toggle(d.id)} inputProps={{ "aria-label": `Seleziona ${d.identifier}` }} />
                </TableCell>
                <TableCell sx={{ fontFamily: "monospace", whiteSpace: "nowrap" }}>{d.identifier}</TableCell>
                <TableCell>
                  {d.title}
                  {d.match_snippet && <Snippet text={d.match_snippet} />}
                </TableCell>
                <TableCell>{d.originator_code}</TableCell>
                <TableCell><b>{d.current_revision}</b></TableCell>
                <TableCell>{d.current_suitability}</TableCell>
                <TableCell>
                  <Chip size="small" color={STATE_COLOR[d.archived_at ? "ARCHIVED" : (d.current_state ?? "WIP")]}
                        label={STATE_LABEL[d.archived_at ? "ARCHIVED" : (d.current_state ?? "WIP")]} />
                </TableCell>
                <TableCell>{formatBytes(d.current_size)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {action && (
        <TransitionDialog projectId={project.id} from={area} to={action}
                          revisions={chosen.map((d) => ({ id: d.current_revision_id!, label: `${d.identifier} ${d.current_revision}` }))}
                          onClose={() => { setAction(null); setSelected(new Set()); }} />
      )}
      {sharing && (
        <ShareDialog project={project} documents={chosen} onClose={() => { setSharing(false); setSelected(new Set()); }} />
      )}
      <DocumentDrawer projectId={project.id} documentId={openDoc} onClose={() => setOpenDoc(null)} />
    </Paper>
  );
}

/** Estratto del testo con le parole trovate: i marcatori ⟦ ⟧ vengono da ts_headline, il resto è testo (niente HTML). */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(⟦[^⟧]*⟧)/);
  return (
    <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
      {parts.map((p, i) => p.startsWith("⟦") ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>)}
    </Typography>
  );
}
