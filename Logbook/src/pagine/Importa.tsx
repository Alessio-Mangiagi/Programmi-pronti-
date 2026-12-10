// "><(((º> sabusabu <º)))><"
/**
 * Import delle ore da Excel (solo HR), in tre passi:
 * 1. scarica il modello (colonne predefinite, riga di esempio, istruzioni, elenchi validi);
 * 2. scegli il file compilato: il server lo controlla e mostra l'anteprima riga per riga
 *    con gli errori (nulla viene ancora salvato);
 * 3. se non ci sono errori, conferma: il file viene ricontrollato e importato tutto
 *    insieme. Con anche un solo errore non si importa nulla.
 *
 * API: /api/importa/modello, /anteprima, /conferma (server/rotte/importa.ts).
 *
 * Dal 03/12/2026 si ricarica anche l'Excel della pagina Riepiloghi, modificato a mano: nel foglio «Dati»
 * ogni riga ha l'ID della fascia, quindi l'anteprima dice cosa succede a ognuna (nuova, modificata con
 * il valore di prima, da cancellare per la X in «Elimina», invariata) e la conferma applica tutto insieme.
 */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formattaData } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { api, ErroreApi, scaricaFile } from '../api';
import { Avviso, Caricamento, Etichetta, IntestazionePagina, Pulsante } from '../componenti/ui';
import { Icona } from '../componenti/icone';
import { ImportMassivo } from '../componenti/ImportMassivo';
import { useAuth } from '../auth';
import { soloTocco } from '../tocco';

type RigaImport = {
  riga: number; matricola: string; data: string | null; oraInizio: string | null; oraFine: string | null;
  codiceProgetto: string; note: string | null; dipendente: string | null; progetto: string | null; minuti: number | null;
  errori: string[]; ignorata?: string;
  idFascia?: number | null; azione?: 'nuova' | 'modificata' | 'eliminata' | 'invariata'; prima?: string;
};
type Esito = {
  righe: RigaImport[];
  riepilogo: {
    totali: number; valide: number; conErrori: number; ignorate: number; minuti: number;
    nuove: number; modificate: number; eliminate: number; invariate: number;
  };
  importabile: boolean;
  erroreFile?: string;
  /** Righe oltre le 2.000 mostrate (04/12/2026): contano nei numeri ma non sono in tabella. */
  righeNonMostrate?: number;
};

const ETICHETTE_AZIONE = { nuova: 'nuova', modificata: 'modificata', eliminata: 'da cancellare', invariata: 'invariata' } as const;
const COLORI_AZIONE = { nuova: 'blu', modificata: 'giallo', eliminata: 'rosso', invariata: 'grigio' } as const;

/**
 * Pagina Importa: l'import delle ore da Excel per tutti gli HR e, dal 04/12/2026, la scheda «Import
 * massivo» per gli account autorizzati (utente.importMassivo).
 */
export function Importa() {
  const { utente } = useAuth();
  const [scheda, setScheda] = useState<'ore' | 'massivo'>('ore');
  if (!utente?.importMassivo) return <ImportaOre />;
  return (
    <>
      <div className="mb-4 flex gap-1 border-b border-gray-200" role="tablist">
        {([['ore', 'Ore da Excel'], ['massivo', 'Import massivo']] as const).map(([k, t]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={scheda === k}
            onClick={() => setScheda(k)}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${scheda === k ? 'border-gray-200 border-b-white bg-white font-semibold text-marchio' : 'border-transparent text-gray-600 hover:text-marchio'}`}
          >
            {t}
          </button>
        ))}
      </div>
      {scheda === 'ore' ? (
        <ImportaOre />
      ) : (
        <>
          <IntestazionePagina titolo="Import massivo" sottotitolo="Dipendenti, progetti, assegnazioni, assenze e ore in blocco: si controlla tutto prima di salvare, con un solo errore non si salva nulla" />
          <ImportMassivo />
        </>
      )}
    </>
  );
}

function ImportaOre() {
  const [file, setFile] = useState<File | null>(null);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [soloErrori, setSoloErrori] = useState(false);
  const [nascondiInvariate, setNascondiInvariate] = useState(true);
  const [lavoro, setLavoro] = useState<'controllo' | 'import' | null>(null);
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [trascina, setTrascina] = useState(false);

  const scegli = async (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setEsito(null);
    setMessaggio(null);
    setLavoro('controllo');
    try {
      const r = await api.file<Esito>('/api/importa/anteprima', f);
      setEsito(r);
      setSoloErrori(r.riepilogo.conErrori > 0);
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  const conferma = async () => {
    if (!file) return;
    setLavoro('import');
    setMessaggio(null);
    try {
      const r = await api.file<{ importate: number; modificate: number; eliminate: number; minuti: number; periodo: string }>('/api/importa/conferma', file);
      const parti = [`${r.importate} ${r.importate === 1 ? 'fascia nuova' : 'fasce nuove'}`];
      if (r.modificate) parti.push(`${r.modificate} ${r.modificate === 1 ? 'modificata' : 'modificate'}`);
      if (r.eliminate) parti.push(`${r.eliminate} ${r.eliminate === 1 ? 'cancellata' : 'cancellate'}`);
      setMessaggio({ tipo: 'successo', testo: `Salvato: ${parti.join(', ')} (${formattaOre(r.minuti)} ore) ${r.periodo}.` });
      setEsito(null);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (e) {
      // 400 con l'anteprima aggiornata: qualcosa è cambiato fra anteprima e conferma.
      if (e instanceof ErroreApi) setMessaggio({ tipo: 'errore', testo: e.message });
      await scegli(file);
    } finally {
      setLavoro(null);
    }
  };

  const righe = (esito?.righe ?? []).filter((r) => (!soloErrori || r.errori.length) && !(nascondiInvariate && r.azione === 'invariata' && !r.errori.length));
  const conId = !!esito && esito.riepilogo.modificate + esito.riepilogo.eliminate + esito.riepilogo.invariate > 0;
  const testoConferma = (e: Esito) => {
    const { nuove, modificate, eliminate } = e.riepilogo;
    if (!modificate && !eliminate) return `Conferma e importa ${e.riepilogo.valide} righe (${formattaOre(e.riepilogo.minuti)} ore)`;
    return `Conferma: ${nuove} nuove, ${modificate} modificate, ${eliminate} da cancellare`;
  };

  return (
    <>
      <IntestazionePagina titolo="Importa ore da Excel" sottotitolo="Le righe vengono controllate tutte prima di importare: con un solo errore non si importa nulla" />

      {/* Passi 1 e 2 affiancati quando c'è spazio (flexbox, base 22rem), uno sotto l'altro sul telefono. */}
      <div className="mb-4 flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_22rem]">
        <div className="scheda p-4">
          <div className="mb-1 text-xs font-semibold uppercase text-gray-500">1 · Modello</div>
          <p className="mb-3 text-sm text-gray-600">Colonne: matricola, data, ora inizio, ora fine, codice progetto, note. Contiene istruzioni ed elenchi di dipendenti e progetti validi. Per correggere o cancellare ore già registrate scarica invece l'Excel da <Link to="/riepiloghi" className="underline">Riepiloghi</Link>, modificalo e ricaricalo qui.</p>
          <Pulsante onClick={() => scaricaFile('/api/importa/modello').catch((e: Error) => setMessaggio({ tipo: 'errore', testo: e.message }))}>
            <Icona nome="scarica" dimensione={16} /> Scarica il modello .xlsx
          </Pulsante>
        </div>
        <div className="scheda p-4">
          <div className="mb-1 text-xs font-semibold uppercase text-gray-500">2 · File compilato</div>
          <p className="mb-3 text-sm text-gray-600">Scegli il file: vedrai l'anteprima con gli eventuali errori riga per riga.</p>
          {/* 04/12/2026: riquadro in cui trascinare il file, al posto del campo del browser («Choose File» in
              inglese su alcuni PC); il clic apre la scelta del file come prima. */}
          <label
            className={`flex cursor-pointer flex-wrap items-center gap-3 rounded-lg border-2 border-dashed px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-marchio-chiaro ${trascina ? 'border-marchio bg-ghiaccio' : 'border-gray-300 hover:border-marchio hover:bg-ghiaccio'}`}
            onDragOver={(e) => {
              e.preventDefault();
              setTrascina(true);
            }}
            onDragLeave={() => setTrascina(false)}
            onDrop={(e) => {
              e.preventDefault();
              setTrascina(false);
              scegli(e.dataTransfer.files?.[0]);
            }}
          >
            <input
              ref={input}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => scegli(e.target.files?.[0])}
              className="sr-only"
            />
            <Icona nome="importa" dimensione={22} className="shrink-0 text-marchio" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-sm">
              {file ? (
                <>
                  <b className="block truncate font-semibold text-testo-forte">{file.name}</b>
                  <span className="text-xs text-gray-500">{soloTocco() ? 'Tocca per cambiarlo' : 'Clic o trascina un altro file per cambiarlo'}</span>
                </>
              ) : (
                <>
                  {/* Sul telefono non si trascina: solo il tocco. */}
                  <b className="block font-semibold text-testo-forte">{soloTocco() ? 'Tocca per scegliere il file .xlsx' : 'Trascina qui il file .xlsx'}</b>
                  {!soloTocco() && <span className="text-xs text-gray-500">oppure clic per sceglierlo</span>}
                </>
              )}
            </span>
            <span className="rounded border border-marchio px-3 py-1.5 font-display text-xs font-medium uppercase tracking-[0.05em] text-marchio">Scegli file</span>
          </label>
        </div>
      </div>

      {messaggio && (
        <Avviso tipo={messaggio.tipo} className="mb-3">
          {messaggio.testo} {messaggio.tipo === 'successo' && <Link to="/calendario" className="font-medium underline">Vai al calendario</Link>}
        </Avviso>
      )}
      {lavoro === 'controllo' && <Caricamento testo="Controllo del file in corso…" />}

      {esito && (
        <div className="space-y-3">
          {esito.erroreFile && <Avviso tipo="errore">{esito.erroreFile}</Avviso>}
          {esito.righe.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-3 scheda p-3 text-sm">
                <span className="text-xs font-semibold uppercase text-gray-500">3 · Anteprima</span>
                <span>{esito.riepilogo.totali} righe</span>
                <Etichetta colore="verde">{esito.riepilogo.valide} corrette</Etichetta>
                {esito.riepilogo.conErrori > 0 && <Etichetta colore="rosso">{esito.riepilogo.conErrori} con errori</Etichetta>}
                {esito.riepilogo.ignorate > 0 && <Etichetta colore="grigio">{esito.riepilogo.ignorate} ignorate</Etichetta>}
                {conId && (
                  <>
                    <Etichetta colore="blu">{esito.riepilogo.nuove} nuove</Etichetta>
                    <Etichetta colore="giallo">{esito.riepilogo.modificate} modificate</Etichetta>
                    <Etichetta colore="rosso">{esito.riepilogo.eliminate} da cancellare</Etichetta>
                    <Etichetta colore="grigio">{esito.riepilogo.invariate} invariate</Etichetta>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={nascondiInvariate} onChange={(e) => setNascondiInvariate(e.target.checked)} />
                      nascondi invariate
                    </label>
                  </>
                )}
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={soloErrori} onChange={(e) => setSoloErrori(e.target.checked)} />
                  solo righe con errori
                </label>
                <div className="ml-auto">
                  {esito.importabile ? (
                    <Pulsante variante="primario" onClick={conferma} disabled={lavoro !== null}>
                      {lavoro === 'import' ? 'Import in corso…' : testoConferma(esito)}
                    </Pulsante>
                  ) : (
                    <span className="font-medium text-errore">File rifiutato: correggi le righe in rosso e ricaricalo · <Link to="/aiuto#import" className="underline">cosa significano gli errori</Link></span>
                  )}
                </div>
              </div>

              {!!esito.righeNonMostrate && (
                <Avviso tipo="info">
                  File grande: in tabella ci sono {esito.righe.length.toLocaleString('it-IT')} righe (prima quelle con errori e quelle che cambiano), le altre {esito.righeNonMostrate.toLocaleString('it-IT')} sono controllate e contate ma non elencate.
                </Avviso>
              )}
              <div className="overflow-x-auto scheda">
                <table className="cifre w-full text-sm">
                  <thead className="intestazione-tabella">
                    <tr>
                      {['Riga', ...(conId ? ['Azione'] : []), 'Matricola', 'Dipendente', 'Data', 'Dalle', 'Alle', 'Ore', 'Progetto', 'Esito'].map((t) => (
                        <th key={t} className="border-b border-gray-200 px-3 py-2 text-left font-semibold">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {righe.map((r) => (
                      <tr key={r.riga} className={`border-b border-gray-100 align-top ${r.errori.length ? 'bg-[#fdf3f2]' : r.ignorata ? 'text-gray-400' : ''}`}>
                        <td className="px-3 py-1.5 font-medium">{r.riga}</td>
                        {conId && (
                          <td className="px-3 py-1.5">
                            {!r.ignorata && r.azione && <Etichetta colore={COLORI_AZIONE[r.azione]}>{ETICHETTE_AZIONE[r.azione]}</Etichetta>}
                          </td>
                        )}
                        <td className="px-3 py-1.5">{r.matricola}</td>
                        <td className="px-3 py-1.5">{r.dipendente ?? '—'}</td>
                        <td className="px-3 py-1.5">{r.data ? formattaData(r.data) : '—'}</td>
                        <td className="px-3 py-1.5">{r.oraInizio ?? '—'}</td>
                        <td className="px-3 py-1.5">{r.oraFine ?? '—'}</td>
                        <td className="px-3 py-1.5 text-right">{r.minuti ? formattaOre(r.minuti) : '—'}</td>
                        <td className="px-3 py-1.5">{r.codiceProgetto}</td>
                        <td className="px-3 py-1.5">
                          {r.ignorata ? (
                            r.ignorata
                          ) : r.errori.length ? (
                            <ul className="list-disc pl-4 text-[#8e2a1f]">
                              {r.errori.map((e) => (
                                <li key={e}>{e}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-verde-testo"><Icona nome="spunta" dimensione={14} /> corretta</span>
                          )}
                          {r.azione === 'modificata' && r.prima && <div className="text-xs text-gray-500">prima: {r.prima}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
