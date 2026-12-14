// "><(((º> sabusabu <º)))><"
/**
 * Sezione «Totale per anno» in cima alla pagina del progetto (14/12/2026, solo HR). Richiesta: «da inserire nei
 * progetti e non nella scheda dipendente il totale per anno con gli anni in sequenza e dopo gli export con le metriche
 * dei dipendenti per poter creare il pdf da stampare per ognuno di loro con una metrica o tabella per pagina»;
 * risposte 1a (sezione propria in alto: una riga per dipendente, una colonna per anno), 2b (la scheda del dipendente
 * resta com'è), 3a (anni sempre tutti in fila dal 2020 a oggi, senza selettore), 4c (il PDF anche da Esporta).
 *
 * - Tabella: per ogni dipendente con ore sul progetto, in ogni anno il costo (sopra) e le ore (sotto); totale del
 *   progetto, costo medio orario e dipendenti con ore. Gli anni senza ore segnano 0. Numeri da
 *   GET /api/timesheet-progetti/:id/anni (comune/timesheet-progetto.ts#costruisciAnniProgetto), gli stessi del
 *   timesheet del progetto più sotto e dei timesheet dei dipendenti.
 * - «PDF metriche dei dipendenti» e «Excel con formule»: GET /api/timesheet-progetti/:id/metriche/pdf|excel?anno=;
 *   per ogni dipendente una tabella per pagina (servizi/metriche-dipendenti*.ts), con il mese per mese dell'anno scelto
 *   qui accanto.
 * Prende il posto del «Riepilogo per anno» col selettore che stava in fondo al timesheet del progetto. La pagina la
 * rimonta (key) quando cambiano ore o tariffe nel timesheet del progetto, così i numeri restano quelli salvati.
 */
import { useState } from 'react';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import type { ProgettoDelTimesheet, RiepilogoProgetto } from '../../comune/timesheet-progetto';
import { scaricaFile } from '../api';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { Avviso, Caricamento, Pulsante } from './ui';

type RispostaAnni = { oggi: string; progetto: ProgettoDelTimesheet; anni: RiepilogoProgetto };

/** Una cella anno: costo sopra, ore sotto (più piccole). Lo zero si scrive (anni senza ore a 0, risposta 3a). */
function CellaAnno({ cent, minuti, evidenzia = false }: { cent: number; minuti: number; evidenzia?: boolean }) {
  return (
    <td className={`whitespace-nowrap px-2 py-1 text-right ${evidenzia ? 'bg-ghiaccio' : ''}`}>
      <span className="block">{formattaEuro(Math.round(cent))}</span>
      <span className="block text-[0.68rem] text-gray-500">{formattaOre(minuti)} h</span>
    </td>
  );
}

export function TotalePerAnnoProgetto({ progettoId }: { progettoId: number }) {
  const { dati, errore } = usaDati<RispostaAnni>(`/api/timesheet-progetti/${progettoId}/anni`);
  // Anno della pagina «mese per mese» del PDF: vuoto = anno di oggi.
  const [anno, setAnno] = useState<string | null>(null);
  const [scarico, setScarico] = useState<'pdf' | 'excel' | null>(null);
  const [problema, setProblema] = useState<string | null>(null);

  const titolo = (
    <h2 id="titolo-totale-anno" className="text-sm font-semibold uppercase text-gray-500">
      Totale per anno
    </h2>
  );
  if (!dati) {
    return (
      <section id="totale-per-anno" className="scheda mb-4 scroll-mt-20 p-3 sm:p-4" aria-labelledby="titolo-totale-anno">
        {titolo}
        {errore ? <Avviso tipo="errore">{errore}</Avviso> : <Caricamento />}
      </section>
    );
  }

  const a = dati.anni;
  const anni = a.periodi.map((p) => p.periodo);
  const annoOggi = dati.oggi.slice(0, 4);
  const annoScelto = anno ?? annoOggi;
  const conOre = a.voci.length > 0;
  const scarica = async (tipo: 'pdf' | 'excel') => {
    setScarico(tipo);
    setProblema(null);
    try {
      await scaricaFile(`/api/timesheet-progetti/${progettoId}/metriche/${tipo}?anno=${annoScelto}`);
    } catch (e) {
      setProblema(e instanceof Error ? e.message : String(e));
    } finally {
      setScarico(null);
    }
  };
  const intestazioneAnno = 'border-b border-gray-200 px-2 py-1.5 text-right font-semibold';

  return (
    <section id="totale-per-anno" className="scheda mb-4 scroll-mt-20 p-3 sm:p-4" aria-labelledby="titolo-totale-anno">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {titolo}
          <p className="text-xs text-gray-500">
            Costo (sopra) e ore (sotto) di ogni dipendente sul progetto, anni in fila dal {anni[0]} al {anni[anni.length - 1]}: quelli senza ore segnano 0.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-xs text-gray-600">
            Mese per mese del PDF
            <select aria-label="Anno del mese per mese nel PDF delle metriche" className="rounded border border-gray-300 bg-white px-2 py-1.5 text-sm" value={annoScelto} onChange={(e) => setAnno(e.target.value)}>
              {[...anni].reverse().map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          <Pulsante variante="primario" disabled={!conOre || !!scarico} onClick={() => scarica('pdf')} title={conOre ? 'Per ogni dipendente con ore sul progetto, una tabella per pagina' : 'Nessun dipendente ha ore sul progetto'}>
            {scarico === 'pdf' ? 'Preparazione del PDF…' : <><Icona nome="stampa" dimensione={15} /> PDF metriche dei dipendenti</>}
          </Pulsante>
          <Pulsante disabled={!conOre || !!scarico} onClick={() => scarica('excel')}>
            {scarico === 'excel' ? 'Preparazione dell’Excel…' : <><Icona nome="scarica" dimensione={15} /> Excel con formule</>}
          </Pulsante>
        </div>
      </div>
      {problema && <Avviso tipo="errore" className="mb-2">{problema}</Avviso>}

      <div className="overflow-x-auto rounded border border-gray-200">
        <table className="cifre w-full border-collapse text-[0.76rem]">
          <thead className="intestazione-tabella">
            <tr>
              <th scope="col" className="sticky left-0 z-[1] min-w-[13rem] border-b border-gray-200 bg-white px-3 py-1.5 text-left font-semibold">
                Dipendente
              </th>
              {anni.map((x) => (
                <th key={x} scope="col" className={`${intestazioneAnno} ${x === annoOggi ? 'bg-ghiaccio' : ''}`}>
                  {x}
                </th>
              ))}
              <th scope="col" className={intestazioneAnno}>
                Totale
              </th>
            </tr>
          </thead>
          <tbody>
            {a.voci.map((v) => (
              <tr key={v.dipendenteId} className="border-b border-gray-100">
                <th scope="row" className="sticky left-0 z-[1] bg-white px-3 py-1 text-left font-normal">
                  <span className="font-medium text-testo-forte">{v.descrizione}</span> <span className="text-gray-500">{v.codice}</span>
                </th>
                {v.importi.map((c, i) => (
                  <CellaAnno key={anni[i]} cent={c} minuti={v.minuti[i]} evidenzia={anni[i] === annoOggi} />
                ))}
                <CellaAnno cent={v.totaleImporto} minuti={v.totaleMinuti} />
              </tr>
            ))}
            {!conOre && (
              <tr>
                <td colSpan={anni.length + 2} className="px-3 py-2 text-gray-500">
                  Nessun dipendente ha ancora ore sul progetto.
                </td>
              </tr>
            )}
            <tr className="border-b border-gray-100 bg-ghiaccio/60 font-semibold">
              <th scope="row" className="sticky left-0 z-[1] bg-ghiaccio px-3 py-1 text-left">
                Totale del progetto
              </th>
              {a.periodi.map((p) => (
                <CellaAnno key={p.periodo} cent={p.importo} minuti={p.minuti} />
              ))}
              <CellaAnno cent={a.totale.importo} minuti={a.totale.minuti} />
            </tr>
            <tr className="border-b border-gray-100">
              <th scope="row" className="sticky left-0 z-[1] bg-white px-3 py-1 text-left font-normal">
                Costo medio orario
              </th>
              {a.periodi.map((p) => (
                <td key={p.periodo} className="whitespace-nowrap px-2 py-1 text-right">
                  {formattaEuro(p.costoMedioOrarioCent ?? 0)}/h
                </td>
              ))}
              <td className="whitespace-nowrap px-2 py-1 text-right font-medium">{formattaEuro(a.totale.costoMedioOrarioCent ?? 0)}/h</td>
            </tr>
            <tr>
              <th scope="row" className="sticky left-0 z-[1] bg-white px-3 py-1 text-left font-normal">
                Dipendenti con ore
              </th>
              {a.periodi.map((p) => (
                <td key={p.periodo} className="px-2 py-1 text-right">
                  {p.dipendenti}
                </td>
              ))}
              <td className="px-2 py-1 text-right font-medium">{a.voci.length}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Il PDF ha, per ogni dipendente con ore sul progetto, una tabella per pagina: totale per anno, ore e costo per progetto, mese per mese dell&apos;anno scelto, presenze e assenze. Per più progetti insieme: Esporta, «Metriche dei dipendenti».
      </p>
    </section>
  );
}
