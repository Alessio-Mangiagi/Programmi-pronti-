// "><(((º> sabusabu <º)))><"
/**
 * Maschera e import da Excel del timesheet (12/12/2026), nella sezione «Timesheet e pagamenti» della scheda
 * dipendente. Richiesta: «devo poter scaricare la maschera da usare come import per i medesimi dati».
 *
 * - «Scarica maschera»: si sceglie da che mese a che mese (al massimo 36, fino al mese in corso) e si scarica un file
 *   con un foglio per mese già compilato, più «Tariffe», «Progetti» e «Istruzioni» (GET /api/timesheet/:id/maschera);
 * - «Importa da Excel»: si sceglie il file (la maschera o l'Excel di «Scarica Excel»), il server lo controlla e qui si
 *   vede l'anteprima mese per mese: presenze, ore dei progetti che diventano fasce in calendario (mesi di Copilota),
 *   righe dei mesi inseriti a mano, tariffe; errori e avvisi. «Conferma import» rimanda lo stesso file, che il server
 *   ricontrolla e salva tutto insieme (POST /importa/anteprima e /importa/conferma, servizi/timesheet-import.ts).
 *
 * I pulsanti stanno nella barra della sezione; i riquadri (scelta dei mesi, anteprima) vanno a capo sotto la barra
 * a tutta larghezza (basis-full dentro il flex-wrap del genitore).
 */
import { useRef, useState } from 'react';
import { formattaData } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { meseLeggibile } from '../../comune/paghe';
import { api, ErroreApi, scaricaFile } from '../api';
import { Icona } from './icone';
import { CampoMese } from './PagheDipendente';
import { Avviso, Etichetta, Pulsante } from './ui';

/** Risposta di /importa/anteprima (EsitoImportTimesheet in servizi/timesheet-import.ts). */
type MeseAnalizzato = {
  mese: string;
  foglio: string;
  modo: 'calendario' | 'storico';
  nuovoStorico: boolean;
  chiuso: boolean;
  presenze: { data: string; prima: number | null; dopo: number | null }[];
  ore: { codice: string; progetto: string; data: string; prima: number; dopo: number; fasce: string }[];
  righe: { codice: string; descrizione: string; nuova: boolean; prima: number; dopo: number; giorni: number; tariffaPrima: number | null; tariffaDopo: number | null }[];
  errori: string[];
  avvisi: string[];
};
type Esito = {
  dipendente: string;
  mesi: MeseAnalizzato[];
  tariffe: { codice: string; nome: string; prima: string[]; dopo: string[] }[];
  errori: string[];
  avvisi: string[];
  riepilogo: { mesi: number; mesiCambiati: number; presenze: number; oreCalendario: number; righeStorico: number; tariffe: number; errori: number };
  importabile: boolean;
  erroreFile?: string;
};
type Salvato = { presenze: number; fasceNuove: number; fasceTolte: number; mesiAMano: number; tariffe: number };

const RE_MESE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ore = (m: number | null) => (m ? formattaOre(m) : '—');
const giorno = (d: string) => formattaData(d).slice(0, 5);
const plurale = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;

export function ImportTimesheet({
  dipendenteId,
  meseVisto,
  oggiMese,
  bloccato,
  onImportato,
}: {
  dipendenteId: number;
  /** Mese che la sezione sta mostrando: è il periodo proposto per la maschera. */
  meseVisto: string;
  oggiMese: string;
  /** Vero mentre nella sezione ci sono modifiche non salvate. */
  bloccato: boolean;
  onImportato: () => void;
}) {
  const [pannello, setPannello] = useState<'maschera' | 'anteprima' | null>(null);
  const [da, setDa] = useState(meseVisto);
  const [a, setA] = useState(meseVisto);
  const [file, setFile] = useState<File | null>(null);
  const [esito, setEsito] = useState<Esito | null>(null);
  const [lavoro, setLavoro] = useState<'scarica' | 'controllo' | 'salvataggio' | null>(null);
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const apriMaschera = () => {
    setMessaggio(null);
    setDa(meseVisto);
    setA(meseVisto);
    setPannello(pannello === 'maschera' ? null : 'maschera');
  };

  const erroreMesi = !RE_MESE.test(da) || !RE_MESE.test(a) ? 'Scegli mese e anno' : a < da ? 'Il mese finale viene prima di quello iniziale' : a > oggiMese ? 'Al massimo fino al mese in corso' : null;

  const scaricaMaschera = async () => {
    if (erroreMesi) return;
    setLavoro('scarica');
    setMessaggio(null);
    try {
      await scaricaFile(`/api/timesheet/${dipendenteId}/maschera?da=${da}&a=${a}`);
      setPannello(null);
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  const controlla = async (f: File) => {
    setFile(f);
    setEsito(null);
    setPannello('anteprima');
    setLavoro('controllo');
    try {
      setEsito(await api.file<Esito>(`/api/timesheet/${dipendenteId}/importa/anteprima`, f));
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  const conferma = async () => {
    if (!file) return;
    setLavoro('salvataggio');
    setMessaggio(null);
    try {
      const r = await api.file<Salvato>(`/api/timesheet/${dipendenteId}/importa/conferma`, file);
      const parti = [
        r.presenze && plurale(r.presenze, 'giorno di presenza', 'giorni di presenza'),
        (r.fasceNuove || r.fasceTolte) && `${plurale(r.fasceNuove, 'fascia nuova', 'fasce nuove')} in calendario${r.fasceTolte ? ` (${r.fasceTolte} tolte)` : ''}`,
        r.mesiAMano && plurale(r.mesiAMano, 'mese inserito a mano', 'mesi inseriti a mano'),
        r.tariffe && plurale(r.tariffe, 'progetto con tariffe nuove', 'progetti con tariffe nuove'),
      ].filter(Boolean);
      setMessaggio({ tipo: 'successo', testo: `Import salvato: ${parti.join(', ')}.` });
      setEsito(null);
      setFile(null);
      setPannello(null);
      onImportato();
    } catch (e) {
      // 400 con l'anteprima aggiornata: qualcosa è cambiato fra anteprima e conferma (come nella pagina Importa)
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
      if (e instanceof ErroreApi && e.stato === 400) await controlla(file);
    } finally {
      setLavoro(null);
    }
  };

  const chiudi = () => {
    setPannello(null);
    setEsito(null);
    setFile(null);
  };

  return (
    <>
      <Pulsante onClick={apriMaschera} disabled={bloccato || lavoro != null} aria-expanded={pannello === 'maschera'}>
        <Icona nome="scarica" dimensione={15} /> Scarica maschera
      </Pulsante>
      <Pulsante onClick={() => input.current?.click()} disabled={bloccato || lavoro != null}>
        <Icona nome="importa" dimensione={15} /> Importa da Excel
      </Pulsante>
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="File Excel da importare"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ''; // così si può scegliere di nuovo lo stesso file dopo averlo corretto
          setMessaggio(null);
          if (f) void controlla(f);
        }}
      />

      {messaggio && (
        <div className="basis-full">
          <Avviso tipo={messaggio.tipo}>{messaggio.testo}</Avviso>
        </div>
      )}

      {pannello === 'maschera' && (
        <div className="scheda basis-full p-3">
          <h3 className="text-sm font-semibold text-testo-forte">Maschera di import</h3>
          <p className="mb-2 text-xs text-gray-500">
            Un foglio per mese, già compilato con i dati di oggi, più i fogli Tariffe, Progetti e Istruzioni. Si compila in Excel e si riporta qui con «Importa
            da Excel»: le celle lasciate vuote non cambiano nulla. Al massimo 36 mesi, fino al mese in corso. Scaricala di nuovo prima di ogni giro di
            modifiche: un file vecchio riporterebbe i valori di quando l'hai scaricato.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="text-xs text-gray-600">
              Dal mese
              <CampoMese etichetta="Maschera dal mese" valore={da} onChange={setDa} />
            </div>
            <div className="text-xs text-gray-600">
              Al mese
              <CampoMese etichetta="Maschera al mese" valore={a} onChange={setA} />
            </div>
            <Pulsante variante="primario" onClick={scaricaMaschera} disabled={!!erroreMesi || lavoro != null}>
              <Icona nome="scarica" dimensione={15} /> {lavoro === 'scarica' ? 'Preparo il file…' : 'Scarica la maschera'}
            </Pulsante>
            <Pulsante variante="leggero" onClick={() => setPannello(null)}>
              Annulla
            </Pulsante>
          </div>
          {erroreMesi && <p className="mt-1 text-xs text-errore">{erroreMesi}</p>}
        </div>
      )}

      {pannello === 'anteprima' && (
        <div className="scheda basis-full p-3">
          <div className="mb-2 flex flex-wrap items-baseline gap-2">
            <h3 className="text-sm font-semibold text-testo-forte">Anteprima import{file ? `: ${file.name}` : ''}</h3>
            {esito && <span className="text-xs text-gray-500">per {esito.dipendente}</span>}
          </div>
          {lavoro === 'controllo' && <p className="text-sm text-gray-600">Controllo il file…</p>}
          {esito && <Anteprima esito={esito} />}
          <div className="mt-3 flex flex-wrap gap-2">
            {esito?.importabile && (
              <Pulsante variante="primario" onClick={conferma} disabled={lavoro != null}>
                {lavoro === 'salvataggio' ? 'Salvo…' : 'Conferma import'}
              </Pulsante>
            )}
            <Pulsante variante="leggero" onClick={chiudi} disabled={lavoro === 'salvataggio'}>
              {esito?.importabile ? 'Annulla' : 'Chiudi'}
            </Pulsante>
          </div>
        </div>
      )}
    </>
  );
}

/** Contenuto dell'anteprima: esito generale, poi un riquadro per ogni mese con differenze, errori o avvisi. */
function Anteprima({ esito }: { esito: Esito }) {
  const r = esito.riepilogo;
  const conQualcosa = esito.mesi.filter((m) => m.presenze.length + m.ore.length + m.righe.length + m.errori.length + m.avvisi.length > 0);
  const senzaNulla = esito.mesi.filter((m) => !conQualcosa.includes(m));
  const numeri = [
    r.presenze && plurale(r.presenze, 'giorno di presenza', 'giorni di presenza'),
    r.oreCalendario && plurale(r.oreCalendario, 'cambio di ore in calendario', 'cambi di ore in calendario'),
    r.righeStorico && plurale(r.righeStorico, 'riga di mese a mano', 'righe di mesi a mano'),
    r.tariffe && plurale(r.tariffe, 'progetto con tariffe nuove', 'progetti con tariffe nuove'),
  ].filter(Boolean);
  return (
    <div className="space-y-3">
      {r.errori > 0 ? (
        <Avviso tipo="errore">
          Il file ha {plurale(r.errori, 'errore', 'errori')}: correggili in Excel e scegli di nuovo il file. Non è stato salvato nulla.
        </Avviso>
      ) : esito.erroreFile ? (
        <Avviso tipo="info">{esito.erroreFile}</Avviso>
      ) : (
        <Avviso tipo="successo">Nessun errore. Con «Conferma import» si salvano: {numeri.join(', ')}.</Avviso>
      )}
      {esito.errori.length > 0 && <Elenco voci={esito.errori} tipo="errore" />}
      {esito.avvisi.length > 0 && <Elenco voci={esito.avvisi} tipo="attenzione" />}

      {conQualcosa.map((m) => (
        <MeseAnteprima key={m.mese} m={m} />
      ))}
      {senzaNulla.length > 0 && <p className="text-xs text-gray-500">Senza differenze: {senzaNulla.map((m) => meseLeggibile(m.mese)).join(', ')}.</p>}

      {esito.tariffe.length > 0 && (
        <div>
          <h4 className="mb-1 text-[0.8rem] font-semibold text-testo-forte">Tariffe per progetto</h4>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="text-left text-gray-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">Progetto</th>
                  <th className="py-1 pr-3 font-medium">Prima</th>
                  <th className="py-1 font-medium">Dopo l'import</th>
                </tr>
              </thead>
              <tbody>
                {esito.tariffe.map((t) => (
                  <tr key={t.codice} className="border-t border-gray-100 align-top">
                    <td className="py-1 pr-3">
                      <strong>{t.codice}</strong> {t.nome}
                    </td>
                    <td className="py-1 pr-3 text-gray-500">{t.prima.length ? t.prima.map((x) => <div key={x}>{x}</div>) : 'nessuna'}</td>
                    <td className="py-1">{t.dopo.map((x) => <div key={x}>{x}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Elenco({ voci, tipo }: { voci: string[]; tipo: 'errore' | 'attenzione' }) {
  return (
    <ul className={`list-disc space-y-0.5 pl-5 text-xs ${tipo === 'errore' ? 'text-[#8e2a1f]' : 'text-[#6b4a00]'}`}>
      {voci.map((v, i) => (
        <li key={i}>{v}</li>
      ))}
    </ul>
  );
}

function MeseAnteprima({ m }: { m: MeseAnalizzato }) {
  const etichetta = m.chiuso ? (
    <Etichetta colore="grigio">Mese chiuso</Etichetta>
  ) : m.modo === 'calendario' ? (
    <Etichetta colore="verde">Ore in calendario</Etichetta>
  ) : m.nuovoStorico ? (
    <Etichetta colore="giallo">Diventa «inserito a mano»</Etichetta>
  ) : (
    <Etichetta colore="blu">Inserito a mano</Etichetta>
  );
  // I mesi molto lunghi partono chiusi: si aprono col clic sul titolo.
  const aperto = m.errori.length > 0 || m.ore.length + m.righe.length + m.presenze.length <= 40;
  return (
    <details open={aperto} className="rounded border border-gray-200 px-3 py-2">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
        <strong className="capitalize text-testo-forte">{meseLeggibile(m.mese)}</strong>
        {etichetta}
        {m.foglio !== m.mese && <span className="text-xs text-gray-500">foglio «{m.foglio}»</span>}
        {m.errori.length > 0 && <Etichetta colore="rosso">{plurale(m.errori.length, 'errore', 'errori')}</Etichetta>}
      </summary>
      <div className="mt-2 space-y-2">
        {m.errori.length > 0 && <Elenco voci={m.errori} tipo="errore" />}
        {m.avvisi.length > 0 && <Elenco voci={m.avvisi} tipo="attenzione" />}
        {m.presenze.length > 0 && (
          <p className="text-xs">
            <span className="font-semibold text-testo-forte">Presenze da cartellino: </span>
            {m.presenze.map((p) => (
              <span key={p.data} className="mr-2 inline-block whitespace-nowrap">
                {giorno(p.data)} <span className="text-gray-500">{ore(p.prima)}</span> → <strong>{ore(p.dopo)}</strong>
              </span>
            ))}
          </p>
        )}
        {m.ore.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="text-left text-gray-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">Giorno</th>
                  <th className="py-1 pr-3 font-medium">Progetto</th>
                  <th className="py-1 pr-3 text-right font-medium">Ore prima</th>
                  <th className="py-1 pr-3 text-right font-medium">Ore dopo</th>
                  <th className="py-1 font-medium">Fasce nuove</th>
                </tr>
              </thead>
              <tbody>
                {m.ore.map((o) => (
                  <tr key={`${o.data}-${o.codice}`} className="border-t border-gray-100">
                    <td className="py-1 pr-3">{giorno(o.data)}</td>
                    <td className="py-1 pr-3">
                      <strong>{o.codice}</strong> <span className="text-gray-500">{o.progetto}</span>
                    </td>
                    <td className="py-1 pr-3 text-right text-gray-500">{ore(o.prima)}</td>
                    <td className="py-1 pr-3 text-right font-semibold">{ore(o.dopo)}</td>
                    <td className="py-1">{o.dopo ? o.fasce : <span className="text-gray-500">tolte</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {m.righe.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs">
              <thead className="text-left text-gray-500">
                <tr>
                  <th className="py-1 pr-3 font-medium">Riga</th>
                  <th className="py-1 pr-3 text-right font-medium">Ore prima</th>
                  <th className="py-1 pr-3 text-right font-medium">Ore dopo</th>
                  <th className="py-1 pr-3 text-right font-medium">Giorni cambiati</th>
                  <th className="py-1 text-right font-medium">Tariffa</th>
                </tr>
              </thead>
              <tbody>
                {m.righe.map((x) => (
                  <tr key={`${x.codice}|${x.descrizione}`} className="border-t border-gray-100">
                    <td className="py-1 pr-3">
                      <strong>{x.codice}</strong> <span className="text-gray-500">{x.descrizione}</span> {x.nuova && <Etichetta colore="blu">nuova</Etichetta>}
                    </td>
                    <td className="py-1 pr-3 text-right text-gray-500">{ore(x.prima)}</td>
                    <td className="py-1 pr-3 text-right font-semibold">{ore(x.dopo)}</td>
                    <td className="py-1 pr-3 text-right">{x.giorni || ''}</td>
                    <td className="py-1 text-right">
                      {x.tariffaPrima !== x.tariffaDopo ? (
                        <>
                          <span className="text-gray-500">{formattaEuro(x.tariffaPrima)}</span> → <strong>{formattaEuro(x.tariffaDopo)}</strong>
                        </>
                      ) : (
                        <span className="text-gray-500">{formattaEuro(x.tariffaDopo)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
