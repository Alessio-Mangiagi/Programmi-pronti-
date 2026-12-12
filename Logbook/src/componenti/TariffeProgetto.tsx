// "><(((º> sabusabu <º)))><"
/**
 * Tariffe orarie per progetto di un dipendente, a periodi (timesheet del 12/12/2026, risposta 1b: «tariffa per
 * progetto, per periodi da mese a mese come la paga oraria»). Sta nella sezione «Timesheet e pagamenti» della
 * scheda dipendente (TimesheetDipendente.tsx), solo HR.
 *
 * Una riga per periodo: progetto, dal mese, al mese (vuoto = in corso), tariffa €/h. Lo stesso progetto può
 * avere più periodi, che non si sovrappongono (regole in comune/timesheet.ts, schemaTariffe, uguali al server).
 * Un progetto senza tariffa nel mese usa la paga lorda del mese della scheda (Paga oraria per periodo).
 * Salvataggio a parte dal resto della scheda: manda sempre tutti i periodi (il server li sostituisce).
 */
import { useEffect, useState } from 'react';
import { centesimiDaEuro, euroDaCentesimi } from '../../comune/importi';
import { meseLeggibile } from '../../comune/paghe';
import { schemaTariffe, tariffaDelMese, type TariffaPeriodo } from '../../comune/timesheet';
import { erroriPerCampo } from '../../comune/schemi';
import { api, ErroreApi } from '../api';
import { CampoMese } from './PagheDipendente';
import { Avviso, Campo, classiInput, Pulsante } from './ui';

export type ProgettoScelta = { id: number; codice: string; nome: string; assegnato: boolean };

/** Riga del modulo: testi come nei campi. `chiave` solo per React. */
type RigaTariffa = { chiave: number; progettoId: string; dalMese: string; alMese: string; tariffa: string };

let prossimaChiave = 1;
const nuovaRiga = (r: Partial<Omit<RigaTariffa, 'chiave'>> = {}): RigaTariffa => ({ chiave: prossimaChiave++, progettoId: '', dalMese: '', alMese: '', tariffa: '', ...r });
const righeDa = (tariffe: TariffaPeriodo[]) =>
  tariffe.map((t) => nuovaRiga({ progettoId: String(t.progettoId), dalMese: t.dalMese, alMese: t.alMese ?? '', tariffa: euroDaCentesimi(t.tariffaCent) }));

export function TariffeProgetto({
  dipendenteId,
  tariffe,
  progetti,
  oggi,
  onSalvate,
}: {
  dipendenteId: number;
  tariffe: TariffaPeriodo[];
  progetti: ProgettoScelta[];
  oggi: string;
  onSalvate: () => void;
}) {
  const [righe, setRighe] = useState<RigaTariffa[]>(() => righeDa(tariffe));
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const [invio, setInvio] = useState(false);
  // Dopo un salvataggio il genitore ricarica: le righe ripartono da quello che dice il server.
  useEffect(() => setRighe(righeDa(tariffe)), [tariffe]);

  const meseOggi = oggi.slice(0, 7);
  const cambia = (chiave: number, campo: keyof Omit<RigaTariffa, 'chiave'>, valore: string) => setRighe((rr) => rr.map((r) => (r.chiave === chiave ? { ...r, [campo]: valore } : r)));
  const err = (i: number, campo: string) => errori[`tariffe.${i}.${campo}`];
  // Assegnati prima, poi gli altri (si può dare una tariffa anche a un progetto su cui la persona ha lavorato in passato).
  const ordinati = [...progetti].sort((a, b) => Number(b.assegnato) - Number(a.assegnato) || a.codice.localeCompare(b.codice, 'it'));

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
        return { progettoId: r.progettoId ? Number(r.progettoId) : null, dalMese: r.dalMese, alMese: r.alMese || null, tariffaCent };
      }),
    };
    const controllo = schemaTariffe.safeParse(corpo);
    const locali = { ...(controllo.success ? {} : erroriPerCampo(controllo.error)), ...erroriImporti };
    if (Object.keys(locali).length) {
      setErrori(locali);
      setMessaggio({ tipo: 'errore', testo: 'Controlla i campi evidenziati' });
      return;
    }
    setErrori({});
    setInvio(true);
    try {
      await api.put(`/api/timesheet/${dipendenteId}/tariffe`, corpo);
      setMessaggio({ tipo: 'successo', testo: 'Tariffe salvate: il timesheet è ricalcolato' });
      onSalvate();
    } catch (e) {
      if (e instanceof ErroreApi) {
        setErrori(e.campi);
        setMessaggio({ tipo: 'errore', testo: e.message });
      }
    } finally {
      setInvio(false);
    }
  };

  // Tariffa in corso per progetto, per la riga di riepilogo sotto il modulo (solo righe complete).
  const complete: TariffaPeriodo[] = righe.flatMap((r) => {
    if (!r.progettoId || !/^\d{4}-\d{2}$/.test(r.dalMese)) return [];
    let cent: number | null = null;
    try {
      cent = centesimiDaEuro(r.tariffa);
    } catch {
      /* importo a metà: non entra nel riepilogo */
    }
    return cent ? [{ progettoId: Number(r.progettoId), dalMese: r.dalMese, alMese: /^\d{4}-\d{2}$/.test(r.alMese) ? r.alMese : null, tariffaCent: cent }] : [];
  });
  const inCorso = [...new Set(complete.map((t) => t.progettoId))].flatMap((id) => {
    const t = tariffaDelMese(complete, id, meseOggi);
    const p = progetti.find((x) => x.id === id);
    return t && p ? [`${p.codice} ${euroDaCentesimi(t.tariffaCent)} €/h`] : [];
  });

  return (
    <div>
      <p className="mb-3 text-xs text-gray-500">
        Una riga per periodo, da un mese a un mese compresi; l'ultimo periodo di un progetto può restare <em>in corso</em>. Il timesheet usa
        la tariffa del mese; dove un progetto non ne ha, la paga oraria lorda del mese (sezione Anagrafica e contratto).
      </p>
      {messaggio && <Avviso tipo={messaggio.tipo} className="mb-3">{messaggio.testo}</Avviso>}
      {righe.length === 0 && <p className="mb-3 text-sm italic text-gray-500">Nessuna tariffa per progetto: tutte le ore valgono la paga oraria lorda del mese.</p>}
      <div className="space-y-2">
        {righe.map((r, i) => (
          <div key={r.chiave} className="flex flex-wrap items-start gap-3 rounded border border-gray-200 p-2.5 [&>*]:min-w-0">
            <Campo etichetta="Progetto" obbligatorio errore={err(i, 'progettoId')} className="min-w-[14rem] flex-1">
              <select aria-label="Progetto" className={classiInput(err(i, 'progettoId'))} value={r.progettoId} onChange={(e) => cambia(r.chiave, 'progettoId', e.target.value)}>
                <option value="">— scegli —</option>
                {ordinati.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codice} · {p.nome}
                    {p.assegnato ? '' : ' (non assegnato)'}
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
