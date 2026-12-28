// "><(((º> sabusabu <º)))><"
// Finestra "Nuovo task" / "Modifica task" (ADR-59). Nuovo: titolo, descrizione, una o più persone della commessa,
// priorità, scadenza e sotto-task (uno per riga); dalla discussione arriva già con il testo del messaggio e il
// collegamento. Modifica (solo chi ha assegnato il task): gli stessi campi tranne i sotto-task, che si gestiscono
// nella scheda del task.
// Incarichi (migrazione 0049, 28/12/2026): un task nuovo si dà anche a uno o più RUOLI della commessa (valgono le
// persone che li hanno ora, per esempio i DIST_* copiati da Viewpoint). Con più persone si sceglie il modo:
// "Insieme" = un task solo, uno stato comune; "A ciascuno" = una copia per persona, ognuna col suo stato, e chi
// l'ha dato vede l'avanzamento (3/5 fatti) sulla scheda e nel dettaglio.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import { api, ApiError, Member, Role, TeamTask, TeamTaskDetail, TeamTaskPriority } from "../../api";
import { useAuth } from "../../auth";
import { PRIORITY, nomeMembro, usePersone } from "./common";

interface Origine { discussionId: string; messageId?: string; testo?: string; titolo?: string }

export function TaskDialog({ projectId, task, origine, onClose, onSaved }: {
  projectId: string;
  /** presente = modifica */
  task?: TeamTaskDetail;
  /** task nato dal messaggio di una discussione */
  origine?: Origine;
  onClose: () => void;
  onSaved?: (t: TeamTaskDetail) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { me } = useAuth();
  const persone = usePersone(projectId);
  const [title, setTitle] = useState(task?.title ?? origine?.titolo ?? "");
  const [description, setDescription] = useState(task?.description ?? origine?.testo ?? "");
  const [assegnati, setAssegnati] = useState<string[]>(task ? task.assignees.map((a) => a.user_id) : []);
  const [priority, setPriority] = useState<TeamTaskPriority>(task?.priority ?? "NORMAL");
  const [due, setDue] = useState(task?.due_on ?? "");
  const [voci, setVoci] = useState("");
  const [ruoliScelti, setRuoliScelti] = useState<string[]>([]);
  const [modo, setModo] = useState<"INSIEME" | "A_CIASCUNO">("INSIEME");
  // ruoli e appartenenze servono solo al task nuovo (in modifica le persone restano quelle del task)
  const { data: ruoli = [] } = useQuery({
    queryKey: ["roles", projectId], queryFn: () => api<Role[]>(`/projects/${projectId}/roles`), enabled: !task,
  });
  const { data: membri = [] } = useQuery({
    queryKey: ["members", projectId], queryFn: () => api<Member[]>(`/projects/${projectId}/members`), enabled: !task,
  });
  const personeDelRuolo = (id: string) => new Set(membri.filter((m) => m.role_id === id).map((m) => m.user_id));
  // le persone che riceveranno il lavoro: scelte + quelle dei ruoli, senza doppioni (come fa il server)
  const tutte = new Set([...assegnati, ...ruoliScelti.flatMap((r) => [...personeDelRuolo(r)])]);
  const conPersone = ruoli.filter((r) => personeDelRuolo(r.id).size > 0);

  const save = useMutation({
    mutationFn: () => {
      const comuni = { title, description, priority, due_on: due || null, assignee_ids: assegnati };
      return task
        ? api<TeamTaskDetail>(`/team-tasks/${task.id}`, { method: "PATCH", json: comuni })
        : api<TeamTaskDetail>(`/projects/${projectId}/team-tasks`, {
            method: "POST",
            json: { ...comuni, role_ids: ruoliScelti, modo, items: voci.split("\n").map((v) => v.trim()).filter(Boolean),
                    discussion_id: origine?.discussionId ?? null, message_id: origine?.messageId ?? null },
          });
    },
    onSuccess: (t) => {
      qc.setQueryData(["team-task", t.id], t);
      qc.invalidateQueries({ queryKey: ["team-tasks", projectId] });
      qc.invalidateQueries({ queryKey: ["my-team-tasks"] });
      if (origine) qc.invalidateQueries({ queryKey: ["discussion", origine.discussionId] });
      onSaved?.(t);
      onClose();
      if (!task && !origine) navigate(`/progetti/${projectId}/task/${t.id}`);
    },
  });

  const scelti = persone.filter((p) => assegnati.includes(p.user_id));
  const valid = title.trim().length >= 3 && (task ? assegnati.length > 0 : tutte.size > 0);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{task ? `Modifica ${task.code}` : "Nuovo task"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} mt={1}>
          {save.error && <Alert severity="error">{(save.error as ApiError).message}</Alert>}
          {origine && !task && (
            <Alert severity="info" variant="outlined">
              Il task resta collegato alla discussione: lo trovi sotto il messaggio. Lo vedono solo chi lo assegna e le persone assegnate.
            </Alert>
          )}
          <TextField label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus
                     inputProps={{ maxLength: 200 }} />
          <TextField label="Descrizione" multiline minRows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          <Autocomplete multiple options={persone} value={scelti}
                        onChange={(_, v) => setAssegnati(v.map((p) => p.user_id))}
                        getOptionLabel={(m) => (m.user_id === me?.id ? `${nomeMembro(m)} — io` : nomeMembro(m))}
                        isOptionEqualToValue={(a, b) => a.user_id === b.user_id}
                        renderInput={(p) => <TextField {...p} label="Assegnato a" helperText="Una o più persone della commessa" />} />
          {!task && (
            <Autocomplete multiple options={conPersone} value={conPersone.filter((r) => ruoliScelti.includes(r.id))}
                          onChange={(_, v) => setRuoliScelti(v.map((r) => r.id))}
                          getOptionLabel={(r) => `${r.name} (${personeDelRuolo(r.id).size})`}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(p) => <TextField {...p} label="Oppure a un ruolo"
                                                         helperText="Tutte le persone che hanno il ruolo, per esempio un gruppo DIST_ copiato da Viewpoint" />} />
          )}
          {!task && tutte.size > 1 && (
            <Stack spacing={0.5}>
              <ToggleButtonGroup size="small" exclusive value={modo} onChange={(_, v) => v && setModo(v)} aria-label="Come distribuire il lavoro">
                <ToggleButton value="INSIEME">Insieme</ToggleButton>
                <ToggleButton value="A_CIASCUNO">A ciascuno</ToggleButton>
              </ToggleButtonGroup>
              <Typography variant="caption" color="text.secondary">
                {modo === "INSIEME"
                  ? `Un solo task per ${tutte.size} persone, con uno stato comune: basta che uno lo chiuda.`
                  : `${tutte.size} task, uno per persona, ognuno col suo stato: vedi chi ha finito e chi no.`}
              </Typography>
            </Stack>
          )}
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField select label="Priorità" value={priority} onChange={(e) => setPriority(e.target.value as TeamTaskPriority)}
                       sx={{ minWidth: 160 }}>
              {(Object.keys(PRIORITY) as TeamTaskPriority[]).map((p) => <MenuItem key={p} value={p}>{PRIORITY[p].label}</MenuItem>)}
            </TextField>
            <TextField type="date" label="Scadenza" value={due} onChange={(e) => setDue(e.target.value)}
                       InputLabelProps={{ shrink: true }} fullWidth />
          </Stack>
          {!task && (
            <TextField label="Sotto-task (facoltativi, uno per riga)" multiline minRows={2} value={voci}
                       onChange={(e) => setVoci(e.target.value)} placeholder={"Pianta piano terra\nSezione A-A"} />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Annulla</Button>
        <Button variant="contained" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          {task ? "Salva" : modo === "A_CIASCUNO" && tutte.size > 1 ? `Crea ${tutte.size} task` : "Crea il task"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Spostare una scheda (bacheca, scheda del task, "Sposta in…"): aggiorna subito la cache e poi chiede al server. */
export function useSpostaTask(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: TeamTask["status"] }) =>
      api<TeamTaskDetail>(`/team-tasks/${id}`, { method: "PATCH", json: { status } }),
    onMutate: ({ id, status }) => {
      qc.setQueriesData<TeamTask[]>({ queryKey: ["team-tasks", projectId] },
                                     (old) => old?.map((t) => (t.id === id ? { ...t, status } : t)));
      qc.setQueryData<TeamTaskDetail>(["team-task", id], (old) => old && { ...old, status });
    },
    // il server non ha accettato: bacheca e scheda tornano allo stato vero
    onError: (_e, { id }) => qc.invalidateQueries({ queryKey: ["team-task", id] }),
    onSuccess: (t) => qc.setQueryData(["team-task", t.id], t),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["team-tasks", projectId] });
      qc.invalidateQueries({ queryKey: ["my-team-tasks"] });
    },
  });
}
