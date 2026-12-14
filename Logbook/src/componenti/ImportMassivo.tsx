// "><(((º> sabusabu <º)))><"
/**
 * Import massivo (04/12/2026), scheda della pagina Importa visibile solo agli account autorizzati
 * (utente.importMassivo, dal server: LOGBOOK_IMPORT_MASSIVO o proprietari + LOGBOOK_ADMIN_USERNAME).
 *
 * Una griglia per tipo di dato, nell'ordine in cui vanno caricati: Dipendenti → Progetti → Assegnazioni →
 * Assenze → Ore. Le righe si incollano da Excel (Ctrl+V su una cella: riempie da lì in giù e a destra), si
 * scrivono a mano (matricole, codici, contratti… con i suggerimenti) o arrivano dal modello .xlsx (Carica
 * Excel riempie tutte le schede trovate). «Controlla» mostra gli errori riga per riga; «Salva» salva tutto
 * insieme solo se non ci sono errori. Le righe si disegnano solo quando sono visibili: regge 20.000 righe.
 *
 * Dal 04/12/2026 anche «Controlla tutto il documento» e «Salva tutto il documento»: tutte le schede
 * insieme, ognuna controllata con i dati delle precedenti anche se non ancora salvati; si salva tutto o niente.
 *
 * Dal 14/12/2026 malattie e infortuni, che entrano già approvati, chiedono la convalida di HR: se il controllo ne
 * trova (`sanitarie` dell'esito) «Salva» e «Salva tutto il documento» aprono la finestra della password
 * (PasswordHr.tsx) e la mandano nel JSON (`password`); se il server la chiede comunque (428) la finestra si apre lo
 * stesso.
 *
 * API: /api/import-massivo/modello, /leggi, /anteprima, /conferma, /documento/anteprima, /documento/conferma
 * (server/rotte/import-massivo.ts).
 */
import { useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  COLONNE_MASSIVO, ETICHETTE_MASSIVO, MAX_RIGHE_MASSIVO, TIPI_MASSIVO, type EsitoMassivo, type EsitoRigaMassiva, type Suggerimenti, type TipoMassivo,
} from '../../comune/import-massivo';
import { ETICHETTE_CONTRATTO, TIPI_CONTRATTO } from '../../comune/schemi';
import { api, ErroreApi, scaricaFile } from '../api';
import type { Dipendente, Progetto } from '../tipi';
import { usaDati } from '../usaDati';
import { Icona } from './icone';
import { PasswordHr } from './PasswordHr';
import { Avviso, Etichetta, Pulsante } from './ui';

type Esito = EsitoMassivo & { righeNonMostrate?: number };
type EsitoDocumento = { esiti: Partial<Record<TipoMassivo, Esito>>; salvate: Partial<Record<TipoMassivo, number>>; avvisi: string[]; importabile: boolean; salvato: boolean; sanitarie?: number };
type Griglie = Record<TipoMassivo, string[][]>;

const ALTEZZA_RIGA = 30;
const RIGHE_VISIBILI = 18;
const vuote = (tipo: TipoMassivo, n: number) => Array.from({ length: n }, () => COLONNE_MASSIVO[tipo].map(() => ''));
const iniziali = (): Griglie => Object.fromEntries(TIPI_MASSIVO.map((t) => [t, vuote(t, 10)])) as Griglie;
const comeBlob = (dati: unknown) => new Blob([JSON.stringify(dati)], { type: 'application/octet-stream' });

/** Testo incollato da Excel: righe separate da a capo, celle da tabulazioni (le virgolette di Excel tolte). */
function righeIncollate(testo: string): string[][] {
  const righe = testo.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return righe.map((r) => r.split('\t').map((c) => c.replace(/^"(.*)"$/s, '$1').replace(/""/g, '"')));
}

export function ImportMassivo() {
  const [tipo, setTipo] = useState<TipoMassivo>('dipendenti');
  const [griglie, setGriglie] = useState<Griglie>(iniziali);
  const [esiti, setEsiti] = useState<Partial<Record<TipoMassivo, Esito>>>({});
  const [lavoro, setLavoro] = useState<'controllo' | 'salvataggio' | 'lettura' | 'documento' | 'salvaDocumento' | null>(null);
  const [documento, setDocumento] = useState<EsitoDocumento | null>(null);
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo' | 'info'; testo: string } | null>(null);
  const [soloErrori, setSoloErrori] = useState(false);
  const [scorrimento, setScorrimento] = useState(0);
  // Convalida di HR aperta: per la scheda Assenze o per tutto il documento, con quante malattie e infortuni
  const [convalida, setConvalida] = useState<{ cosa: 'scheda' | 'documento'; quante: number } | null>(null);
  const inputFile = useRef<HTMLInputElement>(null);
  const contenitore = useRef<HTMLDivElement>(null);
  const { dati: dipendenti, ricarica: ricaricaDipendenti } = usaDati<Dipendente[]>('/api/dipendenti');
  const { dati: progetti, ricarica: ricaricaProgetti } = usaDati<Progetto[]>('/api/progetti');

  const colonne = COLONNE_MASSIVO[tipo];
  const griglia = griglie[tipo];
  const esito = esiti[tipo];
  const perRiga = useMemo(() => new Map((esito?.righe ?? []).map((r) => [r.riga, r])), [esito]);
  const piene = griglia.filter((r) => r.some((c) => c.trim())).length;

  const suggerimenti: Record<Suggerimenti, string[]> = useMemo(() => ({
    matricole: (dipendenti ?? []).map((d) => d.matricola),
    progetti: (progetti ?? []).map((p) => p.codice),
    contratti: TIPI_CONTRATTO.map((t) => ETICHETTE_CONTRATTO[t]),
    statiProgetto: ['Attivo', 'Sospeso', 'Chiuso'],
    tipiAssenza: ['Ferie', 'Permesso', 'Malattia', 'Infortunio'],
    siNo: ['sì', 'no'],
    mansioni: [...new Set((dipendenti ?? []).map((d) => d.mansione).filter((m): m is string => !!m))].sort(),
  }), [dipendenti, progetti]);

  /** Cambiare i dati annulla il controllo fatto: si ricontrolla prima di salvare. */
  const cambia = (t: TipoMassivo, nuove: string[][]) => {
    setGriglie((g) => ({ ...g, [t]: nuove }));
    setEsiti((e) => ({ ...e, [t]: undefined }));
    setDocumento(null);
  };

  const scriviCella = (riga: number, col: number, valore: string) => {
    const nuove = griglia.slice();
    nuove[riga] = nuove[riga].slice();
    nuove[riga][col] = valore;
    cambia(tipo, nuove);
  };

  const incolla = (e: ClipboardEvent<HTMLInputElement>, riga: number, col: number) => {
    const testo = e.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(testo.replace(/\r?\n$/, ''))) return; // una cella sola: incolla normale
    e.preventDefault();
    const blocco = righeIncollate(testo);
    const servono = riga + blocco.length;
    if (servono > MAX_RIGHE_MASSIVO[tipo]) {
      setMessaggio({ tipo: 'errore', testo: `Troppe righe: per ${ETICHETTE_MASSIVO[tipo].toLowerCase()} al massimo ${MAX_RIGHE_MASSIVO[tipo].toLocaleString('it-IT')}` });
      return;
    }
    const nuove = griglia.length < servono ? [...griglia, ...vuote(tipo, servono - griglia.length)] : griglia.slice();
    blocco.forEach((celle, i) => {
      const r = nuove[riga + i].slice();
      celle.forEach((v, k) => {
        if (col + k < colonne.length) r[col + k] = v.trim();
      });
      nuove[riga + i] = r;
    });
    cambia(tipo, nuove);
    setMessaggio({ tipo: 'info', testo: `Incollate ${blocco.length.toLocaleString('it-IT')} righe` });
  };

  const caricaExcel = async (file: File | undefined) => {
    if (!file) return;
    setLavoro('lettura');
    setMessaggio(null);
    try {
      const r = await api.file<{ fogli: Partial<Record<TipoMassivo, string[][]>>; avvisi: string[] }>('/api/import-massivo/leggi', file);
      const trovati = TIPI_MASSIVO.filter((t) => r.fogli[t]);
      setGriglie((g) => ({ ...g, ...Object.fromEntries(trovati.map((t) => [t, r.fogli[t]!.length ? r.fogli[t]! : vuote(t, 10)])) }));
      setEsiti({});
      const primo = trovati.find((t) => r.fogli[t]!.length);
      if (primo) setTipo(primo);
      const conteggi = trovati.map((t) => `${ETICHETTE_MASSIVO[t]} ${r.fogli[t]!.length}`).join(', ');
      setMessaggio({ tipo: r.avvisi.length ? 'errore' : 'successo', testo: [`Letto ${file.name}: ${conteggi || 'nessuna riga'}.`, ...r.avvisi].join(' ') });
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
      if (inputFile.current) inputFile.current.value = '';
    }
  };

  /** Le righe vuote in fondo non si mandano (quelle in mezzo sì: tengono i numeri di riga). */
  const senzaVuoteInFondo = (righe: string[][]) => {
    let fine = righe.length;
    while (fine > 0 && righe[fine - 1].every((c) => !c.trim())) fine--;
    return righe.slice(0, fine);
  };
  // `password`: solo alle conferme con malattia o infortunio (convalida di HR); i controlli non la mandano mai
  const corpo = (password?: string) => comeBlob({ tipo, righe: senzaVuoteInFondo(griglia), ...(password ? { password } : {}) });
  const corpoDocumento = (password?: string) =>
    comeBlob({ fogli: Object.fromEntries(TIPI_MASSIVO.map((t) => [t, senzaVuoteInFondo(griglie[t])]).filter(([, r]) => r.length)), ...(password ? { password } : {}) });
  /** Il server chiede la convalida di HR (428): quante malattie e infortuni sta per salvare. */
  const serveConvalida = (e: unknown) => (e instanceof ErroreApi && e.stato === 428 ? Number((e.dati as { sanitarie?: number } | null)?.sanitarie) || 1 : 0);

  const usaEsitoDocumento = (d: EsitoDocumento) => {
    setDocumento(d);
    setEsiti(d.esiti);
    const conErrori = TIPI_MASSIVO.find((t) => d.esiti[t]?.riepilogo.conErrori);
    if (conErrori) {
      setTipo(conErrori);
      setSoloErrori(true);
    }
  };

  const controllaDocumento = async () => {
    setLavoro('documento');
    setMessaggio(null);
    try {
      usaEsitoDocumento(await api.file<EsitoDocumento>('/api/import-massivo/documento/anteprima', corpoDocumento()));
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  /**
   * «Salva tutto il documento». Con malattie o infortuni nel documento prima si chiede la password di HR: la
   * finestra richiama questa funzione con `password`, e in quel caso gli errori tornano alla finestra (throw).
   */
  const salvaDocumento = async (password?: string) => {
    if (!password && documento?.sanitarie) {
      setConvalida({ cosa: 'documento', quante: documento.sanitarie });
      return;
    }
    setLavoro('salvaDocumento');
    setMessaggio(null);
    try {
      const d = await api.file<EsitoDocumento>('/api/import-massivo/documento/conferma', corpoDocumento(password));
      setConvalida(null);
      const parti = TIPI_MASSIVO.filter((t) => d.salvate[t]).map((t) => `${ETICHETTE_MASSIVO[t].toLowerCase()} ${d.salvate[t]!.toLocaleString('it-IT')}`);
      setMessaggio({ tipo: 'successo', testo: `Documento salvato: ${parti.join(', ')}.` });
      setGriglie(iniziali());
      setEsiti({});
      setDocumento(null);
      ricaricaDipendenti();
      ricaricaProgetti();
    } catch (e) {
      if (!password && serveConvalida(e)) {
        setConvalida({ cosa: 'documento', quante: serveConvalida(e) });
        return;
      }
      // password sbagliata o troppi tentativi: l'errore resta nella finestra della password
      if (password && e instanceof ErroreApi && (e.campi.passwordHr || e.stato === 429)) throw e;
      setConvalida(null);
      if (e instanceof ErroreApi && e.dati && typeof e.dati === 'object' && 'esiti' in e.dati) usaEsitoDocumento(e.dati as EsitoDocumento);
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };
  const righeNelDocumento = TIPI_MASSIVO.reduce((n, t) => n + griglie[t].filter((r) => r.some((c) => c.trim())).length, 0);

  const controlla = async () => {
    setLavoro('controllo');
    setMessaggio(null);
    try {
      const r = await api.file<Esito>('/api/import-massivo/anteprima', corpo());
      setEsiti((e) => ({ ...e, [tipo]: r }));
      setSoloErrori(r.riepilogo.conErrori > 0);
      if (r.erroreGenerale) setMessaggio({ tipo: 'errore', testo: r.erroreGenerale });
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  /** «Salva» della scheda aperta: per le assenze con malattia o infortunio vale quanto detto per salvaDocumento. */
  const salva = async (password?: string) => {
    if (!password && esito?.sanitarie) {
      setConvalida({ cosa: 'scheda', quante: esito.sanitarie });
      return;
    }
    setLavoro('salvataggio');
    setMessaggio(null);
    try {
      const r = await api.file<{ salvate: number; saltate: number }>('/api/import-massivo/conferma', corpo(password));
      setConvalida(null);
      setMessaggio({ tipo: 'successo', testo: `${ETICHETTE_MASSIVO[tipo]}: salvate ${r.salvate.toLocaleString('it-IT')} righe${r.saltate ? `, saltate ${r.saltate} già presenti` : ''}.` });
      cambia(tipo, vuote(tipo, 10));
      if (tipo === 'dipendenti') ricaricaDipendenti();
      if (tipo === 'progetti') ricaricaProgetti();
      const prossimo = TIPI_MASSIVO[TIPI_MASSIVO.indexOf(tipo) + 1];
      if (prossimo && griglie[prossimo].some((r) => r.some((c) => c.trim()))) setTipo(prossimo);
    } catch (e) {
      if (!password && serveConvalida(e)) {
        setConvalida({ cosa: 'scheda', quante: serveConvalida(e) });
        return;
      }
      if (password && e instanceof ErroreApi && (e.campi.passwordHr || e.stato === 429)) throw e;
      setConvalida(null);
      if (e instanceof ErroreApi && e.dati && typeof e.dati === 'object' && 'righe' in e.dati) setEsiti((x) => ({ ...x, [tipo]: e.dati as Esito }));
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    } finally {
      setLavoro(null);
    }
  };

  // Righe da mostrare (tutte, o solo quelle con errori) e finestra visibile.
  const indici = useMemo(() => {
    const tutti = griglia.map((_, i) => i);
    return soloErrori && esito ? tutti.filter((i) => perRiga.get(i + 1)?.errori.length) : tutti;
  }, [griglia, soloErrori, esito, perRiga]);
  const primo = Math.max(0, Math.floor(scorrimento / ALTEZZA_RIGA) - 5);
  const ultimo = Math.min(indici.length, primo + RIGHE_VISIBILI + 10);

  const statoRiga = (r: EsitoRigaMassiva | undefined) => {
    if (!r) return null;
    // Una riga sola (altezza fissa per lo scorrimento): il testo intero al passaggio del mouse.
    if (r.errori.length) return <span className="block max-w-[17rem] truncate text-[#8e2a1f]" title={r.errori.join('\n')}>{r.errori.join(' · ')}</span>;
    if (r.azione === 'presente') return <span className="block max-w-[17rem] truncate text-gray-500" title={r.nota}><Etichetta colore="grigio">già presente</Etichetta> {r.nota}</span>;
    if (r.azione === 'ignorata') return <span className="text-gray-400">{r.nota ?? 'ignorata'}</span>;
    return <span className="flex max-w-[17rem] items-center gap-1 truncate text-verde-testo" title={r.nota}><Icona nome="spunta" dimensione={14} /> {r.nota ?? 'da salvare'}</span>;
  };

  return (
    <div>
      <PasswordHr
        aperta={convalida !== null}
        onAnnulla={() => setConvalida(null)}
        onConferma={(password) => (convalida?.cosa === 'documento' ? salvaDocumento(password) : salva(password))}
      >
        <b>
          Import massivo: {convalida?.quante === 1 ? 'una assenza' : `${convalida?.quante.toLocaleString('it-IT')} assenze`} di malattia o infortunio, che {convalida?.quante === 1 ? 'entra già approvata' : 'entrano già approvate'}.
        </b>
      </PasswordHr>
      <Avviso tipo="info" className="mb-3">
        Carica nell'ordine: <b>Dipendenti → Progetti → Assegnazioni → Assenze → Ore</b>. Ogni scheda usa le matricole e i codici delle precedenti, già salvati.
        Incolla le righe copiate da Excel in una cella (riempie da lì in giù), scrivile a mano o carica il modello. Dipendenti, progetti e assegnazioni già presenti si saltano, non si modificano.
        Con un file che contiene tutto usa <b>Controlla tutto il documento</b>. Cosa significano gli errori: <Link to="/aiuto#import-massivo" className="font-medium underline">Aiuto</Link>.
      </Avviso>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Pulsante onClick={() => scaricaFile('/api/import-massivo/modello').catch((e: Error) => setMessaggio({ tipo: 'errore', testo: e.message }))}>
          <Icona nome="scarica" dimensione={16} /> Scarica il modello .xlsx
        </Pulsante>
        <Pulsante onClick={() => inputFile.current?.click()} disabled={lavoro !== null}>
          <Icona nome="importa" dimensione={16} /> {lavoro === 'lettura' ? 'Lettura…' : 'Carica Excel'}
        </Pulsante>
        <input ref={inputFile} type="file" className="hidden" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => caricaExcel(e.target.files?.[0])} />
        <div className="ml-auto flex flex-wrap gap-2">
          <Pulsante onClick={controllaDocumento} disabled={lavoro !== null || righeNelDocumento === 0} title="Controlla tutte le schede insieme, ognuna con i dati delle precedenti">
            {lavoro === 'documento' ? 'Controllo del documento…' : 'Controlla tutto il documento'}
          </Pulsante>
          <Pulsante variante="primario" onClick={() => void salvaDocumento()} disabled={lavoro !== null || !documento?.importabile} title="Salva tutte le schede insieme: tutto o niente">
            {lavoro === 'salvaDocumento' ? 'Salvataggio…' : 'Salva tutto il documento'}
          </Pulsante>
        </div>
      </div>

      {documento && (
        <div className={`mb-3 rounded border px-3 py-2 text-sm ${documento.importabile ? 'border-[#a7d7b5] bg-[#e7f4ea]' : 'border-[#eba79f] bg-[#fbe4e1]'}`}>
          <div className="mb-1 font-semibold">
            {documento.importabile ? 'Documento controllato: si può salvare tutto insieme' : 'Il documento ha errori: correggi le schede in rosso e ricontrolla'}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {TIPI_MASSIVO.filter((t) => documento.esiti[t]).map((t) => {
              const r = documento.esiti[t]!.riepilogo;
              return (
                <span key={t}>
                  <b>{ETICHETTE_MASSIVO[t]}</b>: {r.conErrori ? <span className="text-errore">{r.conErrori.toLocaleString('it-IT')} righe con errori</span> : `${(documento.salvate[t] ?? 0).toLocaleString('it-IT')} da salvare`}
                  {r.presenti > 0 && `, ${r.presenti} già presenti`}
                </span>
              );
            })}
          </div>
          {documento.avvisi.map((a) => <div key={a} className="mt-1 text-xs">{a}</div>)}
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
        {TIPI_MASSIVO.map((t, i) => {
          const n = griglie[t].filter((r) => r.some((c) => c.trim())).length;
          const e = esiti[t];
          return (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === tipo}
              onClick={() => { setTipo(t); setScorrimento(0); contenitore.current?.scrollTo(0, 0); }}
              className={`-mb-px rounded-t border px-3 py-1.5 text-sm ${t === tipo ? 'border-gray-200 border-b-white bg-white font-semibold text-marchio' : 'border-transparent text-gray-600 hover:text-marchio'}`}
            >
              {i + 1}. {ETICHETTE_MASSIVO[t]}
              {n > 0 && <span className="ml-1.5 text-xs text-gray-500">({n.toLocaleString('it-IT')})</span>}
              {e && <span className={`ml-1 text-xs ${e.riepilogo.conErrori ? 'text-errore' : 'text-verde-testo'}`}>{e.riepilogo.conErrori ? '●' : '✓'}</span>}
            </button>
          );
        })}
      </div>

      {messaggio && <Avviso tipo={messaggio.tipo} className="mb-3">{messaggio.testo}</Avviso>}

      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">{piene.toLocaleString('it-IT')} righe compilate</span>
        <Pulsante variante="leggero" onClick={() => cambia(tipo, [...griglia, ...vuote(tipo, 10)])} disabled={griglia.length + 10 > MAX_RIGHE_MASSIVO[tipo]}>+ 10 righe</Pulsante>
        <Pulsante variante="leggero" onClick={() => { if (piene === 0 || window.confirm(`Svuotare la scheda ${ETICHETTE_MASSIVO[tipo]}?`)) cambia(tipo, vuote(tipo, 10)); }}>Svuota</Pulsante>
        {esito && (
          <>
            <Etichetta colore="verde">{esito.riepilogo.nuove.toLocaleString('it-IT')} da salvare</Etichetta>
            {esito.riepilogo.presenti > 0 && <Etichetta colore="grigio">{esito.riepilogo.presenti} già presenti</Etichetta>}
            {esito.riepilogo.ignorate > 0 && <Etichetta colore="grigio">{esito.riepilogo.ignorate} ignorate</Etichetta>}
            {esito.riepilogo.conErrori > 0 && <Etichetta colore="rosso">{esito.riepilogo.conErrori.toLocaleString('it-IT')} con errori</Etichetta>}
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={soloErrori} onChange={(e) => setSoloErrori(e.target.checked)} /> solo righe con errori
            </label>
          </>
        )}
        <div className="ml-auto flex gap-2">
          <Pulsante onClick={controlla} disabled={lavoro !== null || piene === 0}>{lavoro === 'controllo' ? 'Controllo…' : 'Controlla'}</Pulsante>
          <Pulsante variante="primario" onClick={() => void salva()} disabled={lavoro !== null || !esito?.importabile}>
            {lavoro === 'salvataggio' ? 'Salvataggio…' : esito?.importabile ? `Salva ${esito.riepilogo.nuove.toLocaleString('it-IT')} righe` : 'Salva'}
          </Pulsante>
        </div>
      </div>

      {!!esito?.righeNonMostrate && (
        <p className="mb-2 text-xs text-gray-500">L'esito di {esito.righeNonMostrate.toLocaleString('it-IT')} righe senza errori non è stato mandato per intero (file grande): gli errori ci sono tutti.</p>
      )}

      {/* Elenco completo degli errori: nella griglia l'esito sta su una riga sola. */}
      {!!esito?.riepilogo.conErrori && (
        <div className="mb-2 max-h-40 overflow-y-auto rounded border border-[#eba79f] bg-[#fbe4e1] px-3 py-2 text-xs text-[#8e2a1f]">
          {esito.righe.filter((r) => r.errori.length).slice(0, 200).map((r) => (
            <div key={r.riga}><b>Riga {r.riga}:</b> {r.errori.join(' · ')}</div>
          ))}
          {esito.riepilogo.conErrori > 200 && <div>… e altre {esito.riepilogo.conErrori - 200} righe con errori</div>}
        </div>
      )}

      {/* Suggerimenti delle celle (matricole, codici, contratti…). */}
      {(Object.keys(suggerimenti) as Suggerimenti[]).map((s) => (
        <datalist key={s} id={`suggerimenti-${s}`}>
          {suggerimenti[s].map((v) => <option key={v} value={v} />)}
        </datalist>
      ))}

      <div
        ref={contenitore}
        className="scheda overflow-auto"
        style={{ height: ALTEZZA_RIGA * RIGHE_VISIBILI + 40 }}
        onScroll={(e) => setScorrimento(e.currentTarget.scrollTop)}
      >
        <table className="cifre w-full border-collapse text-sm">
          <thead className="intestazione-tabella sticky top-0 z-10 bg-white">
            <tr>
              <th className="border-b border-gray-200 px-2 py-1.5 text-left font-semibold">#</th>
              {/* Esito subito dopo il numero di riga: con tante colonne resta comunque a vista. */}
              <th className="border-b border-gray-200 px-2 py-1.5 text-left font-semibold">Esito</th>
              {colonne.map((c) => (
                <th key={c.chiave} title={c.aiuto || undefined} className="whitespace-nowrap border-b border-gray-200 px-2 py-1.5 text-left font-semibold">
                  {c.titolo}{c.obbligatoria && <span className="text-errore"> *</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {primo > 0 && <tr style={{ height: primo * ALTEZZA_RIGA }} />}
            {indici.slice(primo, ultimo).map((i) => {
              const r = perRiga.get(i + 1);
              return (
                <tr key={i} className={r?.errori.length ? 'bg-[#fdf3f2]' : ''} style={{ height: ALTEZZA_RIGA }}>
                  <td className="px-2 py-1 text-xs text-gray-400">{i + 1}</td>
                  <td className="w-[18rem] min-w-[18rem] max-w-[18rem] whitespace-nowrap border-b border-gray-100 px-2 py-1 text-xs">{statoRiga(r)}</td>
                  {colonne.map((c, k) => (
                    <td key={c.chiave} className="border-b border-gray-100 p-0.5">
                      <input
                        aria-label={`${c.titolo}, riga ${i + 1}`}
                        className="w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm hover:border-gray-200 focus:border-marchio focus:bg-white focus:outline-none"
                        style={{ width: `${c.larghezza}ch` }}
                        value={griglia[i][k] ?? ''}
                        placeholder={i === 0 ? c.esempio : undefined}
                        list={c.suggerimenti ? `suggerimenti-${c.suggerimenti}` : undefined}
                        onChange={(e) => scriviCella(i, k, e.target.value)}
                        onPaste={(e) => incolla(e, i, k)}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
            {ultimo < indici.length && <tr style={{ height: (indici.length - ultimo) * ALTEZZA_RIGA }} />}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-gray-500">Passa sul titolo di una colonna per vedere cosa scrivere. Le date si scrivono gg/mm/aaaa, gli orari HH:MM, gli importi con la virgola.</p>
    </div>
  );
}
