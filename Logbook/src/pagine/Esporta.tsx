// "><(((º> sabusabu <º)))><"
/**
 * Estrazioni Excel (solo HR): scegli periodo, dipendenti e progetti, controlla il
 * riepilogo (stessi totali del calendario) e scarica uno dei due report:
 * - Calendario lavorato: un foglio per dipendente, giorno per giorno;
 * - Ore per progetto: progetti lavorati da ogni dipendente, con costo lordo e riepilogo.
 *
 * API: POST /api/esporta/riepilogo | /calendario | /progetti (server/rotte/esporta.ts).
 *
 * Stampa riassuntiva (12/12/2026): un pulsante scarica in un colpo solo tutto il periodo, diviso per progetto e per
 * dipendente, in PDF (pronto da stampare) o in Excel con le formule: POST /api/esporta/stampa-riassuntiva/pdf|excel,
 * stessi filtri di questa pagina, mesi interi, al massimo 12 (server/servizi/stampa-riassuntiva.ts).
 *
 * Metriche dei dipendenti (14/12/2026, risposta 4c): sotto la stampa riassuntiva, PDF ed Excel con, per ogni
 * dipendente, una tabella per pagina (totale per anno dal 2020, progetti anno per anno, mese per mese del periodo,
 * presenze e assenze): POST /api/esporta/metriche/pdf|excel, stessi filtri e stessi dipendenti della stampa
 * riassuntiva, al massimo 12 mesi (server/servizi/metriche-dipendenti.ts).
 *
 * Layout in flexbox (24/11/2026): le caselle di dipendenti e progetti e i due report
 * partono da 20rem e si affiancano quando c'è spazio, uno sotto l'altro sul telefono.
 */
import { useEffect, useMemo, useState } from 'react';
import { DATA_MINIMA, formattaData } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { api, scaricaFile } from '../api';
import { EstrattiMensili } from '../componenti/EstrattiMensili';
import { Avviso, Campo, classiInput, IntestazionePagina, Pulsante } from '../componenti/ui';
import type { Dipendente, Progetto } from '../tipi';
import { usaDati } from '../usaDati';
import { Icona } from '../componenti/icone';
import { periodiRapidi, Selezione } from '../componenti/Selezione';
import { nomiSenzaOmonimie } from '../../comune/omonimi';

type Riepilogo = { dipendenti: number; fasce: number; minuti: number; perDipendente: { id: number; nome: string; minuti: number }[] };
type Scaricamento = 'calendario' | 'progetti' | 'consulente' | 'consulente-csv' | 'stampa-riassuntiva/pdf' | 'stampa-riassuntiva/excel' | 'metriche/pdf' | 'metriche/excel';

/** Mesi interi toccati dal periodo (la stampa riassuntiva lavora a mesi, come i timesheet): 0 se le date mancano. */
function mesiToccati(da: string, a: string) {
  if (!/^\d{4}-\d{2}/.test(da) || !/^\d{4}-\d{2}/.test(a) || a < da) return 0;
  return (Number(a.slice(0, 4)) - Number(da.slice(0, 4))) * 12 + Number(a.slice(5, 7)) - Number(da.slice(5, 7)) + 1;
}
/** Come server/servizi/stampa-riassuntiva.ts#MAX_MESI_STAMPA. */
const MAX_MESI_STAMPA = 12;

export function Esporta() {
  const rapidi = periodiRapidi();
  const [da, setDa] = useState(rapidi[1].da);
  const [a, setA] = useState(rapidi[1].a);
  const [dipendenteIds, setDipendenteIds] = useState<number[]>([]);
  const [progettoIds, setProgettoIds] = useState<number[]>([]);
  const [riepilogo, setRiepilogo] = useState<Riepilogo | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [scaricamento, setScaricamento] = useState<Scaricamento | null>(null);
  const { dati: dipendenti } = usaDati<Dipendente[]>('/api/dipendenti');
  const { dati: progetti } = usaDati<Progetto[]>('/api/progetti');
  // Omonimi distinti dal codice fiscale (src/omonimi.ts).
  const nomi = useMemo(() => nomiSenzaOmonimie(dipendenti ?? []), [dipendenti]);

  const filtri = { da, a, dipendenteIds, progettoIds };
  const chiave = JSON.stringify(filtri);
  const mesiStampa = mesiToccati(da, a);
  const stampaPossibile = mesiStampa > 0 && mesiStampa <= MAX_MESI_STAMPA;

  // Riepilogo aggiornato a ogni cambio dei filtri (piccola attesa per non chiamare a ogni tasto).
  useEffect(() => {
    setErrore(null);
    const timer = setTimeout(() => {
      api.post<Riepilogo>('/api/esporta/riepilogo', JSON.parse(chiave)).then(setRiepilogo, (e: Error) => {
        setRiepilogo(null);
        setErrore(e.message);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [chiave]);

  const scarica = async (tipo: Scaricamento) => {
    setScaricamento(tipo);
    setErrore(null);
    try {
      await scaricaFile(`/api/esporta/${tipo}`, filtri);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setScaricamento(null);
    }
  };

  return (
    <>
      {/* "no-print": in stampa resta solo l'anteprima degli estratti mensili (EstrattiMensili). */}
      <div className="no-print">
      <IntestazionePagina titolo="Esporta" sottotitolo="Report del periodo in Excel ed estratti mensili per dipendente (Excel, stampa, PDF)" />

      <div className="mb-3 scheda p-3">
        <div className="flex flex-wrap items-end gap-3">
          <Campo etichetta="Dal">
            <input type="date" min={DATA_MINIMA} className={classiInput()} value={da} onChange={(e) => setDa(e.target.value)} />
          </Campo>
          <Campo etichetta="Al">
            <input type="date" className={classiInput()} value={a} min={da} onChange={(e) => setA(e.target.value)} />
          </Campo>
          <div className="flex flex-wrap gap-1">
            {rapidi.map((p) => (
              <Pulsante key={p.etichetta} variante={p.da === da && p.a === a ? 'primario' : 'secondario'} onClick={() => { setDa(p.da); setA(p.a); }}>
                {p.etichetta}
              </Pulsante>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_20rem]">
        <Selezione
          titolo="Dipendenti"
          elementi={dipendenti ?? []}
          scelti={dipendenteIds}
          setScelti={setDipendenteIds}
          etichetta={(d) => `${nomi.get(d.id) ?? `${d.cognome} ${d.nome}`}${d.stato === 'CESSATO' ? ' (cessato)' : ''}`}
          testo={(d) => `${d.cognome} ${d.nome} ${d.matricola} ${d.codiceFiscale ?? ''} ${d.mansione ?? ''}`}
        />
        <Selezione titolo="Progetti" elementi={progetti ?? []} scelti={progettoIds} setScelti={setProgettoIds} etichetta={(p) => `${p.codice} · ${p.nome}`} testo={(p) => `${p.codice} ${p.nome} ${p.cliente ?? ''}`} />
      </div>

      {errore && <Avviso tipo="errore" className="mb-3">{errore}</Avviso>}

      {riepilogo && (
        <div className="mb-3 scheda p-3 text-sm">
          <div className="mb-2 flex flex-wrap items-baseline gap-4">
            <span className="text-xs font-semibold uppercase text-gray-500">Riepilogo {formattaData(da)} – {formattaData(a)}</span>
            <span>{riepilogo.dipendenti} dipendenti</span>
            <span>{riepilogo.fasce} fasce orarie</span>
            <span className="cifre text-lg font-semibold text-marchio">{formattaOre(riepilogo.minuti)} ore</span>
          </div>
          {/* 04/12/2026: le ore di ciascuno solo per i dipendenti scelti; con tutti (nessuna scelta) erano
              settanta etichette accostate e il riepilogo diventava illeggibile. */}
          {dipendenteIds.length === 0 ? (
            <p className="text-xs text-gray-500">Scegli uno o più dipendenti qui sopra per vedere le ore di ciascuno.</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-6 border-t border-gray-100 pt-1">
              {riepilogo.perDipendente.map((d) => (
                <li key={d.id} className="flex items-baseline justify-between gap-3 border-b border-gray-100 py-1">
                  <span className="min-w-0 truncate">{d.nome}</span>
                  <b className="cifre shrink-0 text-testo-forte">{formattaOre(d.minuti)}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Stampa riassuntiva (12/12/2026): tutto il periodo in un file, prima i progetti poi i dipendenti. */}
      <div className="mb-3 scheda border-l-4 border-l-marchio p-4" id="stampa-riassuntiva">
        <h2 className="flex items-center gap-2 font-semibold text-marchio"><Icona nome="stampa" dimensione={18} /> Stampa riassuntiva</h2>
        <p className="mb-1 text-sm text-gray-600">
          Tutto il periodo in un file solo, diviso per progetto e per dipendente. Prima i <b>progetti</b>: costo e ore per dipendente mese per mese, poi il timesheet del progetto di ogni mese.
          Poi i <b>dipendenti</b>: ore e costo per progetto del periodo, e per ogni mese timesheet e pagamenti ed estratto giorno per giorno con le fasce orarie.
        </p>
        <p className="mb-3 text-xs text-gray-500">
          Mesi interi{mesiStampa > 0 ? ` (${mesiStampa} ${mesiStampa === 1 ? 'mese' : 'mesi'})` : ''}, al massimo {MAX_MESI_STAMPA}.{' '}
          {progettoIds.length ? `${progettoIds.length} ${progettoIds.length === 1 ? 'progetto scelto' : 'progetti scelti'}` : 'Tutti i progetti con ore'} e{' '}
          {dipendenteIds.length ? `${dipendenteIds.length} ${dipendenteIds.length === 1 ? 'dipendente scelto' : 'dipendenti scelti'}` : progettoIds.length ? 'chi ci ha lavorato' : 'tutti i dipendenti con ore o assenze'}.
          Il PDF ha un indice con le pagine; l'Excel un foglio per progetto e uno per dipendente, con le formule.
        </p>
        {!stampaPossibile && mesiStampa > MAX_MESI_STAMPA && (
          <Avviso tipo="attenzione" className="mb-3">Il periodo tocca {mesiStampa} mesi: per la stampa riassuntiva accorcialo a {MAX_MESI_STAMPA} mesi al massimo.</Avviso>
        )}
        <div className="flex flex-wrap gap-2">
          <Pulsante variante="primario" disabled={!!scaricamento || !stampaPossibile} onClick={() => scarica('stampa-riassuntiva/pdf')}>
            {scaricamento === 'stampa-riassuntiva/pdf' ? 'Preparazione del PDF…' : <><Icona nome="stampa" dimensione={16} /> Scarica PDF da stampare</>}
          </Pulsante>
          <Pulsante disabled={!!scaricamento || !stampaPossibile} onClick={() => scarica('stampa-riassuntiva/excel')}>
            {scaricamento === 'stampa-riassuntiva/excel' ? 'Preparazione dell’Excel…' : <><Icona nome="scarica" dimensione={16} /> Scarica Excel con formule</>}
          </Pulsante>
        </div>
      </div>

      {/* 14/12/2026 (risposta 4c): metriche dei dipendenti, una tabella per pagina, gli stessi dipendenti della stampa
          riassuntiva con gli stessi filtri (POST /api/esporta/metriche/pdf|excel, server/servizi/metriche-dipendenti.ts).
          Dalla pagina di un progetto lo stesso PDF ha le metriche sul solo progetto. */}
      <div className="mb-3 scheda border-l-4 border-l-marchio p-4" id="metriche-dipendenti">
        <h2 className="flex items-center gap-2 font-semibold text-marchio"><Icona nome="dipendenti" dimensione={18} /> Metriche dei dipendenti</h2>
        <p className="mb-1 text-sm text-gray-600">
          Un PDF da stampare con, per ogni dipendente, una tabella per pagina: <b>totale per anno</b> (anni in fila dal 2020, quelli senza dati a 0), <b>ore e costo per progetto</b> anno per anno,
          {' '}<b>mese per mese</b> del periodo scelto qui sopra, <b>presenze e assenze</b> (ore da contratto, quadratura, ferie, malattia, infortunio). Tutti i progetti di ognuno.
        </p>
        <p className="mb-3 text-xs text-gray-500">
          {dipendenteIds.length ? `${dipendenteIds.length} ${dipendenteIds.length === 1 ? 'dipendente scelto' : 'dipendenti scelti'}` : progettoIds.length ? 'Chi ha lavorato sui progetti scelti' : 'Tutti i dipendenti con ore o assenze'} nel periodo
          {mesiStampa > 0 ? ` (${mesiStampa} ${mesiStampa === 1 ? 'mese' : 'mesi'}, al massimo ${MAX_MESI_STAMPA})` : ''}. L&apos;Excel ha un foglio per dipendente con le quattro tabelle e le formule.
        </p>
        {!stampaPossibile && mesiStampa > MAX_MESI_STAMPA && (
          <Avviso tipo="attenzione" className="mb-3">Il periodo tocca {mesiStampa} mesi: per le metriche accorcialo a {MAX_MESI_STAMPA} mesi al massimo.</Avviso>
        )}
        <div className="flex flex-wrap gap-2">
          <Pulsante variante="primario" disabled={!!scaricamento || !stampaPossibile} onClick={() => scarica('metriche/pdf')}>
            {scaricamento === 'metriche/pdf' ? 'Preparazione del PDF…' : <><Icona nome="stampa" dimensione={16} /> Scarica PDF delle metriche</>}
          </Pulsante>
          <Pulsante disabled={!!scaricamento || !stampaPossibile} onClick={() => scarica('metriche/excel')}>
            {scaricamento === 'metriche/excel' ? 'Preparazione dell’Excel…' : <><Icona nome="scarica" dimensione={16} /> Scarica Excel con formule</>}
          </Pulsante>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_20rem]">
        <div className="scheda p-4">
          <h2 className="font-semibold text-marchio">Calendario lavorato</h2>
          <p className="mb-3 text-sm text-gray-600">Un foglio per dipendente: anagrafica, ogni giorno con fasce, progetto, ore, assenze e festività, totali del periodo e ore contrattuali attese.</p>
          <Pulsante variante="primario" disabled={!!scaricamento || !riepilogo} onClick={() => scarica('calendario')}>
            {scaricamento === 'calendario' ? 'Preparazione…' : <><Icona nome="scarica" dimensione={16} /> Scarica calendario lavorato</>}
          </Pulsante>
        </div>
        <div className="scheda p-4">
          <h2 className="font-semibold text-marchio">Ore per progetto</h2>
          <p className="mb-3 text-sm text-gray-600">Per ogni dipendente i progetti lavorati con ore e costo lordo, totale complessivo e riepilogo dipendenti × progetti.</p>
          <Pulsante variante="primario" disabled={!!scaricamento || !riepilogo} onClick={() => scarica('progetti')}>
            {scaricamento === 'progetti' ? 'Preparazione…' : <><Icona nome="scarica" dimensione={16} /> Scarica ore per progetto</>}
          </Pulsante>
        </div>
        {/* Giorno 44: file per il consulente paghe, una riga per dipendente e giorno. */}
        <div className="scheda p-4">
          <h2 className="font-semibold text-marchio">Presenze per il consulente paghe</h2>
          <p className="mb-3 text-sm text-gray-600">Una riga per dipendente e giorno: ore lavorate, ferie, malattia, permessi, festività e ore contrattuali. In Excel o in CSV per i programmi paghe.</p>
          <div className="flex flex-wrap gap-2">
            <Pulsante variante="primario" disabled={!!scaricamento || !riepilogo} onClick={() => scarica('consulente')}>
              {scaricamento === 'consulente' ? 'Preparazione…' : <><Icona nome="scarica" dimensione={16} /> Scarica Excel</>}
            </Pulsante>
            <Pulsante disabled={!!scaricamento || !riepilogo} onClick={() => scarica('consulente-csv')}>
              {scaricamento === 'consulente-csv' ? 'Preparazione…' : <><Icona nome="scarica" dimensione={16} /> Scarica CSV</>}
            </Pulsante>
          </div>
        </div>
      </div>
      </div>

      <EstrattiMensili dipendenteIds={dipendenteIds} progettoIds={progettoIds} />
    </>
  );
}
