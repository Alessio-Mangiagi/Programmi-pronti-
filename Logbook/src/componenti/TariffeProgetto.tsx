// "><(((º> sabusabu <º)))><"
/**
 * Tariffe orarie a periodi di un dipendente sui progetti (timesheet del 12/12/2026, risposta 1b: «tariffa per
 * progetto, per periodi da mese a mese come la paga oraria»). Due modi d'uso dello stesso modulo, solo HR:
 * - TariffeProgetto: nella sezione «Timesheet e pagamenti» della scheda dipendente (TimesheetDipendente.tsx), una
 *   riga per periodo con il PROGETTO da scegliere (PUT /api/timesheet/:id/tariffe);
 * - TariffeDipendentiProgetto (12/12/2026 sera, timesheet del progetto, «le medesime operazioni ma sui progetti»):
 *   nella scheda progetto (TimesheetProgetto.tsx), una riga per periodo con il DIPENDENTE da scegliere
 *   (PUT /api/timesheet-progetti/:id/tariffe). Sono le stesse tariffe della tabella TariffaProgetto: cambiate da una
 *   parte si vedono dall'altra.
 *
 * Una riga per periodo: chi (progetto o dipendente), dal mese, al mese (vuoto = in corso), tariffa €/h. Lo stesso
 * progetto (o dipendente) può avere più periodi, che non si sovrappongono (regole in comune/timesheet.ts, uguali al
 * server). Senza tariffa nel mese vale il costo lordo del mese del dipendente (Paga oraria per periodo).
 * Salvataggio a parte dal resto della scheda: manda sempre tutti i periodi (il server li sostituisce).
 */
import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { centesimiDaEuro, euroDaCentesimi } from '../../comune/importi';
import { meseLeggibile } from '../../comune/paghe';
import { schemaTariffe, tariffaDelMese, type TariffaPeriodo } from '../../comune/timesheet';
import { schemaTariffeProgetto } from '../../comune/timesheet-progetto';
import { erroriPerCampo } from '../../comune/schemi';
import { api, ErroreApi } from '../api';
import { CampoMese } from './PagheDipendente';
import { Avviso, Campo, classiInput, Pulsante } from './ui';

export type ProgettoScelta = { id: number; codice: string; nome: string; assegnato: boolean };
export type DipendenteScelta = { id: number; matricola: string; nome: string; cognome: string; stato: string; assegnato: boolean };
/** Tariffa di un dipendente sul progetto (timesheet del progetto). */
export type TariffaDipendente = { dipendenteId: number; dalMese: string; alMese: string | null; tariffaCent: number };

/** Riga del modulo: testi come nei campi; `chi` è l'id del progetto o del dipendente. `chiave` solo per React. */
type RigaTariffa = { chiave: number; chi: string; dalMese: string; alMese: string; tariffa: string };
/** Una voce da scegliere nella tendina: assegnate prima. */
type Scelta = { id: number; testo: string; sigla: string; assegnato: boolean };

let prossimaChiave = 1;
const nuovaRiga = (r: Partial<Omit<RigaTariffa, 'chiave'>> = {}): RigaTariffa => ({ chiave: prossimaChiave++, chi: '', dalMese: '', alMese: '', tariffa: '', ...r });
type PeriodoGenerico = { chi: number; dalMese: string; alMese: string | null; tariffaCent: number };
const righeDa = (tariffe: PeriodoGenerico[]) => tariffe.map((t) => nuovaRiga({ chi: String(t.chi), dalMese: t.dalMese, alMese: t.alMese ?? '', tariffa: euroDaCentesimi(t.tariffaCent) }));

/** Tariffe di un dipendente, una riga per progetto e periodo (scheda dipendente). */
export function TariffeProgetto({ dipendenteId, tariffe, progetti, oggi, onSalvate }: { dipendenteId: number; tariffe: TariffaPeriodo[]; progetti: ProgettoScelta[]; oggi: string; onSalvate: () => void }) {
  return (
    <ModuloTariffe
      chi="Progetto"
      campo="progettoId"
      url={`/api/timesheet/${dipendenteId}/tariffe`}
      schema={schemaTariffe}
      tariffe={tariffe.map((t) => ({ chi: t.progettoId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent }))}
      scelte={progetti.map((p) => ({ id: p.id, testo: `${p.codice} · ${p.nome}`, sigla: p.codice, assegnato: p.assegnato }))}
      oggi={oggi}
      onSalvate={onSalvate}
      spiegazione="Una riga per periodo, da un mese a un mese compresi; l'ultimo periodo di un progetto può restare in corso. Il timesheet usa la tariffa del mese; dove un progetto non ne ha, il costo orario lordo del mese (sezione Anagrafica e contratto)."
      vuoto="Nessuna tariffa per progetto: tutte le ore valgono il costo orario lordo del mese."
    />
  );
}

/** Tariffe dei dipendenti su un progetto, una riga per dipendente e periodo (scheda progetto). */
export function TariffeDipendentiProgetto({ progettoId, tariffe, dipendenti, oggi, onSalvate }: { progettoId: number; tariffe: TariffaDipendente[]; dipendenti: DipendenteScelta[]; oggi: string; onSalvate: () => void }) {
  return (
    <ModuloTariffe
      chi="Dipendente"
      campo="dipendenteId"
      url={`/api/timesheet-progetti/${progettoId}/tariffe`}
      schema={schemaTariffeProgetto}
      tariffe={tariffe.map((t) => ({ chi: t.dipendenteId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent }))}
      scelte={dipendenti
        // i cessati restano da scegliere solo se hanno già una tariffa (per correggerla)
        .filter((d) => d.stato !== 'CESSATO' || tariffe.some((t) => t.dipendenteId === d.id))
        .map((d) => ({ id: d.id, testo: `${d.cognome} ${d.nome} (${d.matricola})`, sigla: `${d.cognome} ${d.nome.slice(0, 1)}.`, assegnato: d.assegnato }))}
      oggi={oggi}
      onSalvate={onSalvate}
      spiegazione="Una riga per periodo, da un mese a un mese compresi; l'ultimo periodo di un dipendente può restare in corso. Sono le stesse tariffe della scheda del dipendente (Timesheet e pagamenti): dove un dipendente non ne ha, le sue ore valgono il suo costo orario lordo del mese."
      vuoto="Nessuna tariffa su questo progetto: le ore di ogni dipendente valgono il suo costo orario lordo del mese."
    />
  );
}

function ModuloTariffe({
  chi,
  campo,
  url,
  schema,
  tariffe,
  scelte,
  oggi,
  onSalvate,
  spiegazione,
  vuoto,
}: {
  chi: 'Progetto' | 'Dipendente';
  campo: 'progettoId' | 'dipendenteId';
  url: string;
  schema: z.ZodType;
  tariffe: PeriodoGenerico[];
  scelte: Scelta[];
  oggi: string;
  onSalvate: () => void;
  spiegazione: string;
  vuoto: string;
}) {
  const [righe, setRighe] = useState<RigaTariffa[]>(() => righeDa(tariffe));
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);
  // Dopo un salvataggio il genitore ricarica: le righe ripartono da quello che dice il server. La chiave è il
  // contenuto e non l'array, che il genitore rifà a ogni disegno con .map.
  const firma = JSON.stringify(tariffe);
  useEffect(() => setRighe(righeDa(JSON.parse(firma) as PeriodoGenerico[])), [firma]);

  const meseOggi = oggi.slice(0, 7);
  const cambia = (chiave: number, c: keyof Omit<RigaTariffa, 'chiave'>, valore: string) => setRighe((rr) => rr.map((r) => (r.chiave === chiave ? { ...r, [c]: valore } : r)));
  const err = (i: number, c: string) => errori[`tariffe.${i}.${c}`];
  // Assegnati prima, poi gli altri (si può dare una tariffa anche a chi ha lavorato sul progetto in passato).
  const ordinate = [...scelte].sort((a, b) => Number(b.assegnato) - Number(a.assegnato) || a.testo.localeCompare(b.testo, 'it'));
  // Gli errori dello schema e del server sono sul campo vero (progettoId o dipendenteId): nel modulo è «chi».
  const rinomina = (e: Record<string, string>) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k.replace(`.${campo}`, '.chi'), v]));

  const salva = async () => {
    setMessaggio(null);
    const erroriImporti: Record<string, string> = {};
    const corpo = {
      tariffe: righe.map((r, i) => {
        let tariffaCent: number | null = null;
        try {
          tariffaCent = centesimiDaEuro(r.tariffa);
        } catch {
          erroriImporti[`tariffe.${i}.tariffaCent`] = 'Importo non valido (es. 45,00)';
        }
        return { [campo]: r.chi ? Number(r.chi) : null, dalMese: r.dalMese, alMese: r.alMese || null, tariffaCent };
      }),
    };
    const controllo = schema.safeParse(corpo);
    const locali = rinomina({ ...(controllo.success ? {} : erroriPerCampo(controllo.error)), ...erroriImporti });
    if (Object.keys(locali).length) {
      setErrori(locali);
      setMessaggio({ tipo: 'errore', testo: 'Controlla i campi evidenziati' });
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      await api.put(url, corpo);
      setMessaggio({ tipo: 'successo', testo: 'Tariffe salvate: il timesheet è ricalcolato' });
      onSalvate();
    } catch (e) {
      if (e instanceof ErroreApi) {
        setErrori(rinomina(e.campi));
        setMessaggio({ tipo: 'errore', testo: e.message });
      }
    } finally {
      setInvio(false);
    }
  };

  // Tariffa in corso per ognuno, per la riga di riepilogo sotto il modulo (solo righe complete). tariffaDelMese
  // cerca per progettoId: qui «chi» fa da progettoId, che sia un progetto o un dipendente.
  const complete: TariffaPeriodo[] = righe.flatMap((r) => {
    if (!r.chi || !/^\d{4}-\d{2}$/.test(r.dalMese)) return [];
    let cent: number | null = null;
    try {
      cent = centesimiDaEuro(r.tariffa);
    } catch {
      /* importo a metà: non entra nel riepilogo */
    }
    return cent ? [{ progettoId: Number(r.chi), dalMese: r.dalMese, alMese: /^\d{4}-\d{2}$/.test(r.alMese) ? r.alMese : null, tariffaCent: cent }] : [];
  });
  const inCorso = [...new Set(complete.map((t) => t.progettoId))].flatMap((id) => {
    const t = tariffaDelMese(complete, id, meseOggi);
    const s = scelte.find((x) => x.id === id);
    return t && s ? [`${s.sigla} ${euroDaCentesimi(t.tariffaCent)} €/h`] : [];
  });

  return (
    <div>
      <p className="mb-3 text-xs text-gray-500">{spiegazione}</p>
      {messaggio && <Avviso tipo={messaggio.tipo} className="mb-3">{messaggio.testo}</Avviso>}
      {righe.length === 0 && <p className="mb-3 text-sm italic text-gray-500">{vuoto}</p>}
      <div className="space-y-2">
        {righe.map((r, i) => (
          <div key={r.chiave} className="flex flex-wrap items-start gap-3 rounded border border-gray-200 p-2.5 [&>*]:min-w-0">
            <Campo etichetta={chi} obbligatorio errore={err(i, 'chi')} className="min-w-[14rem] flex-1">
              <select aria-label={chi} className={classiInput(err(i, 'chi'))} value={r.chi} onChange={(e) => cambia(r.chiave, 'chi', e.target.value)}>
                <option value="">— scegli —</option>
                {ordinate.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.testo}
                    {s.assegnato ? '' : ' (non assegnato)'}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo etichetta="Dal mese" obbligatorio errore={err(i, 'dalMese')}>
              <CampoMese etichetta="Dal mese" valore={r.dalMese} errore={err(i, 'dalMese')} onChange={(v) => cambia(r.chiave, 'dalMese', v)} />
            </Campo>
            <Campo etichetta="Al mese" errore={err(i, 'alMese')} aiuto="Vuoto = in corso">
              <CampoMese etichetta="Al mese" vuoto="in corso" valore={r.alMese} errore={err(i, 'alMese')} onChange={(v) => cambia(r.chiave, 'alMese', v)} />
            </Campo>
            <Campo etichetta="Tariffa (€/ora)" obbligatorio errore={err(i, 'tariffaCent')} className="w-[9rem]">
              <input inputMode="decimal" aria-label="Tariffa (€/ora)" className={`${classiInput(err(i, 'tariffaCent'))} text-right`} value={r.tariffa} onChange={(e) => cambia(r.chiave, 'tariffa', e.target.value)} />
            </Campo>
            <Pulsante className="mt-6" onClick={() => setRighe((rr) => rr.filter((x) => x.chiave !== r.chiave))} aria-label={`Togli la tariffa ${i + 1}`}>
              Togli
            </Pulsante>
          </div>
        ))}
      </div>
      {errori.tariffe && <p className="mt-2 text-sm text-errore">{errori.tariffe}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Pulsante onClick={() => setRighe((rr) => [...rr, nuovaRiga({ dalMese: meseOggi })])}>+ Aggiungi tariffa</Pulsante>
        <Pulsante variante="primario" disabled={invio} onClick={salva}>
          {invio ? 'Salvataggio…' : 'Salva tariffe'}
        </Pulsante>
        <span className="text-xs text-gray-500">{inCorso.length ? `In corso a ${meseLeggibile(meseOggi)}: ${inCorso.join(' · ')}` : `Nessuna tariffa in corso a ${meseLeggibile(meseOggi)}`}</span>
      </div>
    </div>
  );
}
