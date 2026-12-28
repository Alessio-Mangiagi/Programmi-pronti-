// "><(((º> sabusabu <º)))><"
// Scheda "Ruoli e permessi" della commessa: per ogni ruolo (di sistema o di progetto) i permessi e le persone.
// Richiesta dell'utente del 28/12/2026: i ruoli della commessa (anche quelli copiati da Viewpoint dal Ponte Trimble,
// SIC_* e DIST_*, che arrivano senza permessi né persone) si impostano da qui, senza passare dalla scheda Membri.
// API: GET /projects/{id}/permission-matrix (ruoli × azioni, con descrizione), GET /projects/{id}/members (persone
// col loro ruolo), GET /projects/{id}/candidates (chi si può aggiungere), POST/DELETE /projects/{id}/members,
// POST/PATCH/DELETE /projects/{id}/roles. Chi non è Project Admin vede e basta.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, InputAdornment,
  MenuItem, Paper, Select, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import PersonAddIcon from "@mui/icons-material/PersonAdd";
import SearchIcon from "@mui/icons-material/Search";
import { Action, api, ApiError, Matrix, Member, Project, Scope } from "../../api";

const SYMBOL: Record<Scope, string> = { PROJECT: "◆", OWN_ORGANIZATION: "●" };
const SCOPE_LABEL: Record<Scope, string> = { PROJECT: "Intero progetto", OWN_ORGANIZATION: "Propria organizzazione" };

type RoleRow = Matrix["roles"][number];
interface Candidate { id: string; email: string; first_name: string; last_name: string; organization_code: string }

const nomeDi = (p: { first_name: string; last_name: string; email: string }) =>
  `${p.first_name} ${p.last_name}`.trim() || p.email;

export function RolesTab({ project, canManage }: { project: Project; canManage: boolean }) {
  const [editing, setEditing] = useState<RoleRow | "new" | null>(null);
  const [cerca, setCerca] = useState("");
  const { data: matrix } = useQuery({
    queryKey: ["matrix", project.id],
    queryFn: () => api<Matrix>(`/projects/${project.id}/permission-matrix`),
  });
  const { data: members = [] } = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => api<Member[]>(`/projects/${project.id}/members`),
  });
  // persone per ruolo, per la colonna "Persone" e per la finestra del ruolo
  const perRuolo = useMemo(() => {
    const m = new Map<string, Member[]>();
    for (const x of members) m.set(x.role_id, [...(m.get(x.role_id) ?? []), x]);
    return m;
  }, [members]);
  if (!matrix) return null;

  const filtro = cerca.trim().toLowerCase();
  const ruoli = matrix.roles.filter((r) => !filtro
    || [r.name, r.code, r.description ?? "", ...(perRuolo.get(r.role_id) ?? []).map(nomeDi)].some((t) => t.toLowerCase().includes(filtro)));
  // dopo un salvataggio la matrice si rilegge: la finestra aperta mostra la riga aggiornata
  const aperto = editing && editing !== "new" ? matrix.roles.find((r) => r.role_id === editing.role_id) ?? editing : editing;

  return (
    <Paper variant="outlined" sx={{ p: 2, overflowX: "auto" }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1} gap={2} flexWrap="wrap">
        <Typography variant="subtitle1" fontWeight={600}>Matrice dei permessi ({matrix.roles.length} ruoli)</Typography>
        <Stack direction="row" gap={1} alignItems="center">
          <TextField size="small" placeholder="Cerca ruolo o persona" value={cerca} onChange={(e) => setCerca(e.target.value)}
                     InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
          {canManage && <Button startIcon={<AddIcon />} onClick={() => setEditing("new")}>Ruolo di progetto</Button>}
        </Stack>
      </Stack>
      <Typography variant="body2" color="text.secondary" mb={2}>
        ◆ intero progetto · ● perimetro della propria organizzazione · le condivisioni esplicite estendono la visibilità ma non le azioni. ADMIN implica tutte le azioni nello stesso ambito.
        {canManage && " Clic su un ruolo per impostarne permessi e persone."}
      </Typography>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Ruolo</TableCell>
            <TableCell>Persone</TableCell>
            {matrix.actions.map((a) => <TableCell key={a} align="center">{a}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody>
          {ruoli.map((r) => {
            const persone = perRuolo.get(r.role_id) ?? [];
            return (
              <TableRow key={r.role_id} hover sx={{ cursor: canManage ? "pointer" : "default" }}
                        onClick={() => canManage && setEditing(r)}>
                <TableCell>
                  <Typography variant="body2" fontWeight={600}>{r.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{r.code}{r.is_system ? " · sistema" : " · progetto"}</Typography>
                  {r.description && <Typography variant="caption" color="text.secondary" display="block">{r.description}</Typography>}
                </TableCell>
                <TableCell sx={{ maxWidth: 260 }}>
                  {persone.length
                    ? <Stack direction="row" gap={0.5} flexWrap="wrap">{persone.slice(0, 3).map((p) => <Chip key={p.user_id} size="small" label={nomeDi(p)} />)}
                        {persone.length > 3 && <Chip size="small" variant="outlined" label={`+${persone.length - 3}`} />}</Stack>
                    : !r.in_attesa?.length && <Typography variant="caption" color="text.secondary">nessuna</Typography>}
                  {!!r.in_attesa?.length && (
                    <Tooltip title={r.in_attesa.map((a) => a.nome || a.email).join(", ")}>
                      <Chip size="small" variant="outlined" color="warning" sx={{ mt: persone.length ? 0.5 : 0 }}
                            label={`${r.in_attesa.length} in attesa dell'account`} />
                    </Tooltip>
                  )}
                </TableCell>
                {matrix.actions.map((a) => (
                  <TableCell key={a} align="center">
                    {r.cells[a] ? <Tooltip title={SCOPE_LABEL[r.cells[a]!]}><Box component="span" color="primary.main" fontSize={18}>{SYMBOL[r.cells[a]!]}</Box></Tooltip> : "—"}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {aperto && <RoleDialog project={project} actions={matrix.actions} role={aperto === "new" ? null : aperto}
                             people={aperto === "new" ? [] : perRuolo.get(aperto.role_id) ?? []} onClose={() => setEditing(null)} />}
    </Paper>
  );
}

/** Finestra di un ruolo: permessi (solo ruoli di progetto: quelli di sistema sono fissi) e persone (tutti i ruoli). */
function RoleDialog({ project, actions, role, people, onClose }: {
  project: Project; actions: Action[]; role: RoleRow | null; people: Member[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [code, setCode] = useState(role?.code ?? "");
  const [name, setName] = useState(role?.name ?? "");
  const [cells, setCells] = useState<Record<string, Scope | "">>(
    Object.fromEntries(actions.map((a) => [a, role?.cells[a] ?? ""])),
  );
  const [scelta, setScelta] = useState<Candidate | null>(null);
  const aggiorna = () => {
    qc.invalidateQueries({ queryKey: ["matrix", project.id] });
    qc.invalidateQueries({ queryKey: ["roles", project.id] });
    qc.invalidateQueries({ queryKey: ["members", project.id] });
  };
  const { data: candidates = [] } = useQuery({
    queryKey: ["candidates", project.id],
    queryFn: () => api<Candidate[]>(`/projects/${project.id}/candidates`),
    enabled: !!role,
  });
  const save = useMutation({
    mutationFn: () => {
      const permissions = Object.entries(cells).filter(([, s]) => s).map(([action, scope]) => ({ action, scope }));
      return role
        ? api(`/projects/${project.id}/roles/${role.role_id}`, { method: "PATCH", json: { name, permissions } })
        : api(`/projects/${project.id}/roles`, { method: "POST", json: { code, name, permissions } });
    },
    onSuccess: () => { aggiorna(); onClose(); },
  });
  const aggiungi = useMutation({
    mutationFn: (userId: string) => api(`/projects/${project.id}/members`, { method: "POST", json: { user_id: userId, role_id: role!.role_id } }),
    onSuccess: () => { setScelta(null); aggiorna(); },
  });
  const togli = useMutation({
    mutationFn: (userId: string) => api(`/projects/${project.id}/members/${userId}/${role!.role_id}`, { method: "DELETE" }),
    onSuccess: aggiorna,
  });
  // Persone senza ancora un account nella commessa (migrazione 0049): si destinano al ruolo per email ed entrano da
  // sole quando l'account nasce. Nessuna email parte da SkyTower.
  const [email, setEmail] = useState("");
  const attesa = role?.in_attesa ?? [];
  const aspetta = useMutation({
    mutationFn: () => api<{ esito: string }>(`/projects/${project.id}/roles/${role!.role_id}/in-attesa`, { method: "POST", json: { email } }),
    onSuccess: () => { setEmail(""); aggiorna(); },
  });
  const nonAspetta = useMutation({
    mutationFn: (e: string) => api(`/projects/${project.id}/roles/${role!.role_id}/in-attesa/${encodeURIComponent(e)}`, { method: "DELETE" }),
    onSuccess: aggiorna,
  });
  // un ruolo con persone non si elimina (l'API risponde 409 role_in_use): il pulsante resta spento
  const elimina = useMutation({
    mutationFn: () => api(`/projects/${project.id}/roles/${role!.role_id}`, { method: "DELETE" }),
    onSuccess: () => { aggiorna(); onClose(); },
  });
  const giaDentro = new Set(people.map((p) => p.user_id));
  const errore = (save.error || aggiungi.error || togli.error || elimina.error || aspetta.error || nonAspetta.error) as ApiError | null;
  const modificabile = !role?.is_system;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{role ? `${role.name} · ${role.code}` : "Nuovo ruolo di progetto"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {errore && <Alert severity="error">{errore.message}</Alert>}
          {role?.description && <Typography variant="body2" color="text.secondary">{role.description}</Typography>}
          {!role && <TextField label="Codice" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
                               helperText="Es. BIM_COORDINATOR" />}
          {modificabile && <TextField label="Nome" value={name} onChange={(e) => setName(e.target.value)} />}

          <Typography variant="subtitle2">Permessi</Typography>
          {!modificabile && <Typography variant="caption" color="text.secondary">Ruolo di sistema: i permessi sono fissi, le persone si scelgono qui sotto.</Typography>}
          {actions.map((a) => (
            <Stack key={a} direction="row" alignItems="center" spacing={2}>
              <Typography width={110} fontWeight={600}>{a}</Typography>
              <Select size="small" fullWidth value={cells[a]} displayEmpty disabled={!modificabile}
                      onChange={(e) => setCells({ ...cells, [a]: e.target.value as Scope | "" })}>
                <MenuItem value="">Nessuno</MenuItem>
                <MenuItem value="OWN_ORGANIZATION">● Propria organizzazione</MenuItem>
                <MenuItem value="PROJECT">◆ Intero progetto</MenuItem>
              </Select>
            </Stack>
          ))}

          {role && (
            <>
              <Divider />
              <Typography variant="subtitle2">Persone con questo ruolo ({people.length})</Typography>
              {people.length === 0 && <Typography variant="caption" color="text.secondary">Nessuna persona ancora.</Typography>}
              {people.map((p) => (
                <Stack key={p.user_id} direction="row" alignItems="center" justifyContent="space-between">
                  <Typography variant="body2">{nomeDi(p)} <Typography component="span" variant="caption" color="text.secondary">· {p.organization_code} · {p.email}</Typography></Typography>
                  <IconButton size="small" aria-label={`togli ${nomeDi(p)}`} disabled={togli.isPending} onClick={() => togli.mutate(p.user_id)}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Stack>
              ))}
              <Stack direction="row" gap={1} alignItems="center">
                <Autocomplete size="small" fullWidth value={scelta} onChange={(_, v) => setScelta(v)}
                              options={candidates.filter((c) => !giaDentro.has(c.id))}
                              getOptionLabel={(c) => `${nomeDi(c)} · ${c.organization_code} · ${c.email}`}
                              renderInput={(params) => <TextField {...params} label="Aggiungi una persona" />} />
                <Button startIcon={<PersonAddIcon />} disabled={!scelta || aggiungi.isPending} onClick={() => scelta && aggiungi.mutate(scelta.id)}>
                  Aggiungi
                </Button>
              </Stack>

              <Divider />
              <Typography variant="subtitle2">In attesa dell'account ({attesa.length})</Typography>
              <Typography variant="caption" color="text.secondary">
                Persone che non hanno ancora un account SkyTower in questa commessa: entrano nel ruolo da sole appena l'account
                esiste (primo ingresso dal portale o invito). Quelle copiate dai gruppi di Viewpoint arrivano dal Ponte.
              </Typography>
              {attesa.map((a) => (
                <Stack key={a.email} direction="row" alignItems="center" justifyContent="space-between">
                  <Typography variant="body2">{a.nome || a.email} <Typography component="span" variant="caption" color="text.secondary">
                    · {a.email}{a.origine === "viewpoint" ? " · da Viewpoint" : ""}</Typography></Typography>
                  <IconButton size="small" aria-label={`togli ${a.email} dall'attesa`} disabled={nonAspetta.isPending}
                              onClick={() => nonAspetta.mutate(a.email)}><DeleteIcon fontSize="small" /></IconButton>
                </Stack>
              ))}
              <Stack direction="row" gap={1} alignItems="center">
                <TextField size="small" fullWidth label="Email di una persona senza account" value={email}
                           onChange={(e) => setEmail(e.target.value.trim())} />
                <Button disabled={!/^[^@\s]+@[^@\s]+$/.test(email) || aspetta.isPending} onClick={() => aspetta.mutate()}>Destina</Button>
              </Stack>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {role && modificabile && (
          <Tooltip title={people.length ? "Prima togliere le persone" : ""}>
            <span><Button color="error" disabled={people.length > 0 || elimina.isPending} onClick={() => elimina.mutate()}>Elimina ruolo</Button></span>
          </Tooltip>
        )}
        <Box flexGrow={1} />
        <Button onClick={onClose}>Chiudi</Button>
        {modificabile && (
          <Button variant="contained" disabled={name.length < 2 || (!role && !/^[A-Z][A-Z0-9_]{1,40}$/.test(code)) || save.isPending}
                  onClick={() => save.mutate()}>Salva permessi</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
