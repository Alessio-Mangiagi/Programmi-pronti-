// "><(((º> sabusabu <º)))><"
/**
 * Riepiloghi personalizzabili (solo HR, 03/12/2026): calendario, riepilogo per dipendente, per progetto
 * e incrocio dipendenti × progetti, su un periodo da data a data.
 *
 * Si sceglie cosa vedere (viste, colonne di tempo, colonne di anagrafica, assenze e costi, dettaglio,
 * raggruppa e ordina); le scelte si salvano come modelli con un nome, comuni a tutti gli amministratori.
 * Le stesse viste escono in stampa/PDF (una per pagina) e in Excel: nell'Excel il foglio «Dati» si
 * modifica e si ricarica da Importa (ore nuove, corrette, cancellate con X in «Elimina»).
 *
 * API: POST /api/riepiloghi/dati | /excel, GET/PUT/DELETE /api/riepiloghi/modelli (server/rotte/riepiloghi.ts).
 * Righe, gruppi e ordine vengono da comune/riepiloghi-output.ts, gli stessi dell'Excel.
 *
 * 11/12/2026 (richiesta «nelle stampe aggiungi i dati del progetto»): con la spunta "Dati del
 * progetto", di serie accesa, la vista per progetto mostra anche cliente, inizio, fine, stato e
 * commessa SkyTower, a schermo, in stampa/PDF e nell'Excel. La scheda completa di un progetto
 * (dati, costi, note spese) si stampa dalla pagina del progetto: pagine/StampaProgetto.tsx.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DATA_MINIMA, formattaData } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { nomiSenzaOmonimie } from '../../comune/omonimi';
import { formattaOre } from '../../comune/orari';
import {
  CONFIG_PREDEFINITA, dipendentiDelProgetto, ETICHETTE_STATO_PROGETTO_OUTPUT, ETICHETTE_VISTE, gruppiDipendenti, gruppiProgetti, progettiDelDipendente, SIGLE_ASSENZA, VISTE,
  type ConfigOutput, type DatiRiepilogo, type Gruppo, type RigaDipendente, type RigaProgetto, type Vista,
} from '../../comune/riepiloghi-output';
import { api, scaricaFile } from '../api';
import { Icona } from '../componenti/icone';
import { periodiRapidi, Selezione } from '../componenti/Selezione';
import { Avviso, Caricamento, Campo, classiInput, IntestazionePagina, Pulsante } from '../componenti/ui';
import type { Dipendente, Progetto } from '../tipi';
import { usaDati } from '../usaDati';

/** Righe al massimo di un file ricaricato in Importa (MAX_RIGHE in server/servizi/import-ore.ts). */
const LIMITE_RICARICA = 20000;

type ModelloSalvato = { id: number; nome: string; config: ConfigOutput; dipendenteIds: number[]; progettoIds: number[]; salvatoDa: string };

const ore = (minuti: number) => (minuti ? formattaOre(minuti) : '');
const euro = (e: number) => (e ? formattaEuro(Math.round(e * 100)) : '');
const NOMI_GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const giornoSettimana = (g: string) => NOMI_GIORNI[new Date(`${g}T12:00:00Z`).getUTCDay()];
const CLASSI_ASSENZA = { FERIE: 'bg-[#dbeafe] text-[#1e3a8a]', MALATTIA: 'bg-[#fde2e1] text-[#8e2a1f]', INFORTUNIO: 'bg-[#efe6f7] text-[#5b2d82]', PERMESSO: 'bg-[#fef3c7]' } as const;

// ── Scelte ─────────────────────────────────────────────────────────────────────────────────

function Scelta<T extends string>({ etichetta, valore, opzioni, onCambia }: { etichetta: string; valore: T; opzioni: [T, string][]; onCambia: (v: T) => void }) {
  return (
    <Campo etichetta={etichetta}>
      <select className={classiInput()} value={valore} onChange={(e) => onCambia(e.target.value as T)}>
        {opzioni.map(([v, t]) => (
          <option key={v} value={v}>{t}</option>
        ))}
      </select>
    </Campo>
  );
}

function Spunta({ etichetta, valore, onCambia, disabilitata }: { etichetta: string; valore: boolean; onCambia: (v: boolean) => void; disabilitata?: boolean }) {
  return (
    <label className={`flex items-center gap-1.5 text-sm ${disabilitata ? 'text-gray-400' : ''}`}>
      <input type="checkbox" checked={valore} disabled={disabilitata} onChange={(e) => onCambia(e.target.checked)} />
      {etichetta}
    </label>
  );
}

function PannelloScelte({ config, setConfig }: { config: ConfigOutput; setConfig: (c: ConfigOutput) => void }) {
  const cambia = <K extends keyof ConfigOutput>(k: K, v: ConfigOutput[K]) => setConfig({ ...config, [k]: v });
  const colonna = (k: keyof ConfigOutput['colonne'], v: boolean) => setConfig({ ...config, colonne: { ...config.colonne, [k]: v } });
  const vista = (v: Vista, si: boolean) => {
    const viste = VISTE.filter((x) => (x === v ? si : config.viste.includes(x)));
    if (viste.length) cambia('viste', viste);
  };
  return (
    <div className="mb-3 flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_16rem]">
      <div className="scheda p-3">
        <div className="mb-2 text-xs font-semibold uppercase text-gray-500">Viste</div>
        <div className="space-y-1">
          {VISTE.map((v) => (
            <Spunta key={v} etichetta={ETICHETTE_VISTE[v]} valore={config.viste.includes(v)} onCambia={(si) => vista(v, si)} />
          ))}
        </div>
        <div className="mt-3">
          <Scelta etichetta="Righe del calendario" valore={config.righeCalendario} onCambia={(v) => cambia('righeCalendario', v)} opzioni={[['dipendente', 'Una per dipendente'], ['dipendenteProgetto', 'Dipendente e i suoi progetti']]} />
        </div>
      </div>
      <div className="scheda p-3">
        <div className="mb-2 text-xs font-semibold uppercase text-gray-500">Colonne</div>
        <div className="space-y-1">
          <Spunta etichetta="Assenze e ore attese" valore={config.colonne.assenze} onCambia={(v) => colonna('assenze', v)} />
          <Spunta etichetta="Reparto, mansione, cliente" valore={config.colonne.anagrafica} onCambia={(v) => colonna('anagrafica', v)} />
          <Spunta etichetta="Dati del progetto (cliente, date, stato, commessa)" valore={config.colonne.datiProgetto} onCambia={(v) => colonna('datiProgetto', v)} />
          <Spunta etichetta="Costo lordo e preventivo" valore={config.colonne.costi} onCambia={(v) => colonna('costi', v)} />
          <Spunta etichetta="Costo netto" valore={config.colonne.costiNetti} onCambia={(v) => colonna('costiNetti', v)} />
          <Spunta etichetta="Note delle fasce (Excel)" valore={config.colonne.note} onCambia={(v) => colonna('note', v)} />
        </div>
        <div className="mt-3">
          <Scelta etichetta="Colonne di tempo" valore={config.colonneTempo} onCambia={(v) => cambia('colonneTempo', v)} opzioni={[['nessuna', 'Solo il totale'], ['settimana', 'Per settimana'], ['mese', 'Per mese']]} />
        </div>
      </div>
      <div className="scheda p-3">
        <div className="mb-2 text-xs font-semibold uppercase text-gray-500">Raggruppa e ordina</div>
        <div className="space-y-2">
          <Scelta etichetta="Dipendenti per" valore={config.raggruppaDipendenti} onCambia={(v) => cambia('raggruppaDipendenti', v)} opzioni={[['nessuno', 'Nessun gruppo'], ['reparto', 'Reparto'], ['mansione', 'Mansione']]} />
          <Scelta etichetta="Progetti per" valore={config.raggruppaProgetti} onCambia={(v) => cambia('raggruppaProgetti', v)} opzioni={[['nessuno', 'Nessun gruppo'], ['cliente', 'Cliente'], ['stato', 'Stato']]} />
          <Scelta etichetta="Ordina per" valore={config.ordina} onCambia={(v) => cambia('ordina', v)} opzioni={[['nome', 'Nome / codice'], ['ore', 'Ore (dalla più alta)']]} />
          <Spunta etichetta="Dettaglio: progetti di ogni dipendente, dipendenti di ogni progetto" valore={config.dettaglio} onCambia={(v) => cambia('dettaglio', v)} />
        </div>
      </div>
    </div>
  );
}

function BarraModelli({
  modelli, ricarica, applica, attuale,
}: {
  modelli: ModelloSalvato[];
  ricarica: () => void;
  applica: (m: ModelloSalvato) => void;
  attuale: { config: ConfigOutput; dipendenteIds: number[]; progettoIds: number[] };
}) {
  const [scelto, setScelto] = useState<number | ''>('');
  const [nome, setNome] = useState('');
  const [conFiltri, setConFiltri] = useState(false);
  const [messaggio, setMessaggio] = useState<{ tipo: 'errore' | 'successo'; testo: string } | null>(null);
  const modello = modelli.find((m) => m.id === scelto);

  const salva = async () => {
    setMessaggio(null);
    try {
      await api.put('/api/riepiloghi/modelli', { nome, config: attuale.config, ...(conFiltri ? { dipendenteIds: attuale.dipendenteIds, progettoIds: attuale.progettoIds } : {}) });
      setMessaggio({ tipo: 'successo', testo: `Modello "${nome.trim()}" salvato` });
      setNome('');
      ricarica();
    } catch (e) {
      setMessaggio({ tipo: 'errore', testo: e instanceof Error ? e.message : String(e) });
    }
  };
  const togli = async () => {
    if (!modello || !window.confirm(`Togliere il modello "${modello.nome}"?`)) return;
    await api.delete(`/api/riepiloghi/modelli/${modello.id}`);
    setScelto('');
    ricarica();
  };

  return (
    <div className="mb-3 scheda p-3">
      <div className="flex flex-wrap items-end gap-3">
        <Campo etichetta="Modello salvato">
          <select
            className={classiInput()}
            value={scelto}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : '';
              setScelto(id);
              const m = modelli.find((x) => x.id === id);
              if (m) applica(m);
            }}
          >
            <option value="">{modelli.length ? '— scegli —' : 'nessun modello salvato'}</option>
            {modelli.map((m) => (
              <option key={m.id} value={m.id}>{m.nome}</option>
            ))}
          </select>
        </Campo>
        {modello && <Pulsante variante="pericolo" onClick={togli}>Togli</Pulsante>}
        <div className="ml-auto flex flex-wrap items-end gap-2">
          <Campo etichetta="Salva le scelte come">
            <input className={classiInput()} value={nome} maxLength={60} placeholder="es. Mensile cantiere" onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <Spunta etichetta="con dipendenti e progetti scelti" valore={conFiltri} onCambia={setConFiltri} />
          <Pulsante disabled={!nome.trim()} onClick={salva}>Salva modello</Pulsante>
        </div>
      </div>
      {messaggio && <Avviso tipo={messaggio.tipo} className="mt-2">{messaggio.testo}</Avviso>}
    </div>
  );
}

// ── Viste ──────────────────────────────────────────────────────────────────────────────────

function Riquadro({ titolo, dati, children }: { titolo: string; dati: DatiRiepilogo; children: ReactNode }) {
  return (
    <section className="pagina-stampa stampa-riepilogo mb-4 scheda p-3">
      <div className="mb-2 flex flex-wrap items-baseline gap-3">
        <h2 className="font-display text-lg font-medium text-marchio">{titolo}</h2>
        <span className="text-sm text-gray-500">dal {formattaData(dati.da)} al {formattaData(dati.a)}</span>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

const th = 'border-b border-gray-200 px-2 py-1.5 text-left font-semibold whitespace-nowrap';
const td = 'px-2 py-1 whitespace-nowrap';
const num = `${td} text-right`;

function RigaTitoloGruppo({ titolo, colonne }: { titolo: string; colonne: number }) {
  return (
    <tr className="bg-ghiaccio">
      <td colSpan={colonne} className="px-2 py-1 font-semibold text-marchio">{titolo}</td>
    </tr>
  );
}

function VistaCalendario({ dati, config, gruppi }: { dati: DatiRiepilogo; config: ConfigOutput; gruppi: Gruppo<RigaDipendente>[] }) {
  const perProgetto = config.righeCalendario === 'dipendenteProgetto';
  const colonne = 2 + dati.giorni.length + (perProgetto ? 1 : 0);
  const cella = (d: RigaDipendente, g: string, p: RigaProgetto | null) => {
    const minuti = p ? (d.perProgettoGiorno[`${p.id}|${g}`] ?? 0) : (d.perGiorno[g] ?? 0);
    const assenza = p ? undefined : d.assenzePerGiorno[g];
    const festa = dati.festivita[g];
    const classe = festa ? 'bg-gray-100' : assenza ? CLASSI_ASSENZA[assenza.tipo] : '';
    const testo = minuti ? formattaOre(minuti) : assenza && assenza.tipo !== 'PERMESSO' ? SIGLE_ASSENZA[assenza.tipo] : '';
    const titolo = [festa, assenza?.tipo === 'PERMESSO' ? `Permesso ${formattaOre(assenza.minuti ?? 0)}` : assenza ? (assenza.tipo === 'FERIE' ? 'Ferie' : assenza.tipo === 'INFORTUNIO' ? 'Infortunio' : 'Malattia') : ''].filter(Boolean).join(' · ');
    return (
      <td key={g} title={titolo || undefined} className={`px-1 py-1 text-center ${classe}`}>{testo}</td>
    );
  };
  return (
    <>
      <p className="sticky left-0 mb-2 w-fit max-w-[calc(100vw-3rem)] text-xs text-gray-500">Ore da lunedì a venerdì · <span className={`rounded px-1 ${CLASSI_ASSENZA.FERIE}`}>FE ferie</span> <span className={`rounded px-1 ${CLASSI_ASSENZA.MALATTIA}`}>MA malattia</span> <span className={`rounded px-1 ${CLASSI_ASSENZA.INFORTUNIO}`}>IN infortunio</span> <span className={`rounded px-1 ${CLASSI_ASSENZA.PERMESSO}`}>permesso</span> <span className="rounded bg-gray-100 px-1">festivo</span></p>
      <table className="cifre w-full text-xs">
        <thead className="intestazione-tabella">
          <tr>
            <th className={th}>Dipendente</th>
            {perProgetto && <th className={th}>Progetto</th>}
            {dati.giorni.map((g) => (
              <th key={g} className={`border-b border-gray-200 px-1 py-1 text-center font-semibold ${dati.festivita[g] ? 'bg-gray-100' : ''}`} title={dati.festivita[g]}>
                <div className="text-[0.65rem] font-normal">{giornoSettimana(g)}</div>
                {g.slice(8)}
              </th>
            ))}
            <th className={`${th} text-right`}>Totale</th>
          </tr>
        </thead>
        <tbody>
          {gruppi.map((gr) => (
            <FrammentoGruppo key={gr.titolo ?? '-'} titolo={gr.titolo} colonne={colonne}>
              {gr.righe.map((d) => (
                <FrammentoGruppo key={d.id} titolo={null} colonne={colonne}>
                  <tr className={`border-b border-gray-100 ${perProgetto ? 'font-semibold' : ''}`}>
                    <td className={td}>{d.nome}</td>
                    {perProgetto && <td className={td} />}
                    {dati.giorni.map((g) => cella(d, g, null))}
                    <td className={`${num} font-semibold`}>{ore(d.minuti)}</td>
                  </tr>
                  {perProgetto &&
                    progettiDelDipendente(d, dati.progetti, config).map((p) => (
                      <tr key={p.id} className="border-b border-gray-100 text-gray-500">
                        <td className={`${td} pl-5`}>{p.nome}</td>
                        <td className={td}>{p.codice}</td>
                        {dati.giorni.map((g) => cella(d, g, p))}
                        <td className={num}>{ore(d.perProgetto[p.id] ?? 0)}</td>
                      </tr>
                    ))}
                </FrammentoGruppo>
              ))}
            </FrammentoGruppo>
          ))}
          <tr className="border-t-2 border-gray-300 font-semibold">
            <td className={td}>Totale giorno</td>
            {perProgetto && <td />}
            {dati.giorni.map((g) => (
              <td key={g} className="px-1 py-1 text-center">{ore(dati.dipendenti.reduce((s, d) => s + (d.perGiorno[g] ?? 0), 0))}</td>
            ))}
            <td className={num}>{ore(dati.totale.minuti)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/** Righe di un gruppo con il titolo davanti (se c'è). */
function FrammentoGruppo({ titolo, colonne, children }: { titolo: string | null; colonne: number; children: ReactNode }) {
  return (
    <>
      {titolo && <RigaTitoloGruppo titolo={titolo} colonne={colonne} />}
      {children}
    </>
  );
}

type ColonnaTabella<T, S> = { titolo: string; destra?: boolean; valore: (r: T, s: S | null) => ReactNode; totale?: (righe: T[]) => ReactNode };

/** Tabella con gruppi, dettaglio in grigio, subtotali per gruppo e totale (solo le righe principali). */
function TabellaGruppi<T extends { id: number }, S extends { id: number }>({
  gruppi, colonne, dettaglio,
}: {
  gruppi: Gruppo<T>[];
  colonne: ColonnaTabella<T, S>[];
  dettaglio: (r: T) => S[];
}) {
  const tutte = gruppi.flatMap((g) => g.righe);
  const rigaTotale = (etichetta: string, righe: T[], forte: boolean) => (
    <tr className={`font-semibold ${forte ? 'border-t-2 border-gray-300' : 'border-t border-gray-200'}`}>
      {colonne.map((c, i) => (
        <td key={c.titolo} className={c.destra ? num : td}>{i === 0 ? etichetta : c.totale?.(righe)}</td>
      ))}
    </tr>
  );
  return (
    <table className="cifre w-full text-sm">
      <thead className="intestazione-tabella">
        <tr>
          {colonne.map((c) => (
            <th key={c.titolo} className={`${th} ${c.destra ? 'text-right' : ''}`}>{c.titolo}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {gruppi.map((g) => (
          <FrammentoGruppo key={g.titolo ?? '-'} titolo={g.titolo} colonne={colonne.length}>
            {g.righe.map((r) => (
              <FrammentoGruppo key={r.id} titolo={null} colonne={colonne.length}>
                <tr className="border-b border-gray-100">
                  {colonne.map((c) => (
                    <td key={c.titolo} className={c.destra ? num : td}>{c.valore(r, null)}</td>
                  ))}
                </tr>
                {dettaglio(r).map((s) => (
                  <tr key={s.id} className="border-b border-gray-100 text-gray-500">
                    {colonne.map((c, i) => (
                      <td key={c.titolo} className={`${c.destra ? num : td} ${i === 0 ? 'pl-5' : ''}`}>{c.valore(r, s)}</td>
                    ))}
                  </tr>
                ))}
              </FrammentoGruppo>
            ))}
            {g.titolo && rigaTotale(`Totale ${g.titolo}`, g.righe, false)}
          </FrammentoGruppo>
        ))}
        {rigaTotale('TOTALE', tutte, true)}
      </tbody>
    </table>
  );
}

const sommaDi = <T,>(righe: T[], f: (r: T) => number) => righe.reduce((s, r) => s + f(r), 0);

function VistaPerDipendente({ dati, config, gruppi }: { dati: DatiRiepilogo; config: ConfigOutput; gruppi: Gruppo<RigaDipendente>[] }) {
  const c = config.colonne;
  const colonne: ColonnaTabella<RigaDipendente, RigaProgetto>[] = [
    { titolo: 'Dipendente', valore: (d, p) => (p ? `${p.codice} · ${p.nome}` : d.nome) },
    { titolo: 'Matricola', valore: (d, p) => (p ? '' : d.matricola) },
    ...(c.anagrafica
      ? [
          { titolo: 'Reparto', valore: (d: RigaDipendente, p: RigaProgetto | null) => (p ? '' : (d.reparto ?? '')) },
          { titolo: 'Mansione', valore: (d: RigaDipendente, p: RigaProgetto | null) => (p ? '' : (d.mansione ?? '')) },
        ]
      : []),
    ...dati.colonneTempo.map((t) => ({
      titolo: t.etichetta, destra: true,
      valore: (d: RigaDipendente, p: RigaProgetto | null) => ore(p ? (d.perProgettoTempo[`${p.id}|${t.chiave}`] ?? 0) : (d.perTempo[t.chiave] ?? 0)),
      totale: (r: RigaDipendente[]) => ore(sommaDi(r, (d) => d.perTempo[t.chiave] ?? 0)),
    })),
    { titolo: 'Ore', destra: true, valore: (d, p) => <b className={p ? 'font-normal' : ''}>{ore(p ? (d.perProgetto[p.id] ?? 0) : d.minuti)}</b>, totale: (r) => ore(sommaDi(r, (d) => d.minuti)) },
    ...(c.assenze
      ? [
          { titolo: 'Ore attese', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => (p ? '' : ore(d.minutiAttesi)), totale: (r: RigaDipendente[]) => ore(sommaDi(r, (d) => d.minutiAttesi)) },
          { titolo: 'Ferie gg', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => (p || !d.ferieGiorni ? '' : d.ferieGiorni), totale: (r: RigaDipendente[]) => sommaDi(r, (d) => d.ferieGiorni) || '' },
          { titolo: 'Malattia gg', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => (p || !d.malattiaGiorni ? '' : d.malattiaGiorni), totale: (r: RigaDipendente[]) => sommaDi(r, (d) => d.malattiaGiorni) || '' },
          { titolo: 'Infortunio gg', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => (p || !d.infortunioGiorni ? '' : d.infortunioGiorni), totale: (r: RigaDipendente[]) => sommaDi(r, (d) => d.infortunioGiorni) || '' },
          { titolo: 'Permessi', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => (p ? '' : ore(d.permessiMinuti)), totale: (r: RigaDipendente[]) => ore(sommaDi(r, (d) => d.permessiMinuti)) },
        ]
      : []),
    ...(c.costi
      ? [{ titolo: 'Costo lordo', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => euro(p ? (d.costoLordoPerProgetto[p.id] ?? 0) : d.costoLordo), totale: (r: RigaDipendente[]) => euro(sommaDi(r, (d) => d.costoLordo)) }]
      : []),
    ...(c.costiNetti
      ? [{ titolo: 'Costo netto', destra: true, valore: (d: RigaDipendente, p: RigaProgetto | null) => euro(p ? (d.costoNettoPerProgetto[p.id] ?? 0) : d.costoNetto), totale: (r: RigaDipendente[]) => euro(sommaDi(r, (d) => d.costoNetto)) }]
      : []),
  ];
  return <TabellaGruppi gruppi={gruppi} colonne={colonne} dettaglio={(d) => (config.dettaglio ? progettiDelDipendente(d, dati.progetti, config) : [])} />;
}

function VistaPerProgetto({ dati, config, gruppi }: { dati: DatiRiepilogo; config: ConfigOutput; gruppi: Gruppo<RigaProgetto>[] }) {
  const c = config.colonne;
  const perId = new Map(dati.dipendenti.map((d) => [d.id, d]));
  const colonne: ColonnaTabella<RigaProgetto, RigaDipendente>[] = [
    { titolo: 'Progetto', valore: (p, d) => (d ? d.nome : `${p.codice} · ${p.nome}`) },
    ...(c.anagrafica || c.datiProgetto ? [{ titolo: 'Cliente', valore: (p: RigaProgetto, d: RigaDipendente | null) => (d ? '' : (p.cliente ?? '')) }] : []),
    // 11/12/2026: dati del progetto (spunta "Dati del progetto"); vuoti sulle righe di dettaglio dei dipendenti.
    ...(c.datiProgetto
      ? [
          { titolo: 'Inizio', valore: (p: RigaProgetto, d: RigaDipendente | null) => (d ? '' : formattaData(p.dataInizio)) },
          { titolo: 'Fine', valore: (p: RigaProgetto, d: RigaDipendente | null) => (d ? '' : p.dataFine ? formattaData(p.dataFine) : '—') },
          { titolo: 'Stato', valore: (p: RigaProgetto, d: RigaDipendente | null) => (d ? '' : (ETICHETTE_STATO_PROGETTO_OUTPUT[p.stato] ?? p.stato)) },
          { titolo: 'Commessa', valore: (p: RigaProgetto, d: RigaDipendente | null) => (d ? '' : (p.commessaSkytower ?? '')) },
        ]
      : []),
    ...dati.colonneTempo.map((t) => ({
      titolo: t.etichetta, destra: true,
      valore: (p: RigaProgetto, d: RigaDipendente | null) => ore(d ? (perId.get(d.id)!.perProgettoTempo[`${p.id}|${t.chiave}`] ?? 0) : (p.perTempo[t.chiave] ?? 0)),
      totale: (r: RigaProgetto[]) => ore(sommaDi(r, (p) => p.perTempo[t.chiave] ?? 0)),
    })),
    { titolo: 'Ore', destra: true, valore: (p, d) => <b className={d ? 'font-normal' : ''}>{ore(d ? (p.perDipendente[d.id] ?? 0) : p.minuti)}</b>, totale: (r) => ore(sommaDi(r, (p) => p.minuti)) },
    ...(c.costi
      ? [
          { titolo: 'Costo lordo', destra: true, valore: (p: RigaProgetto, d: RigaDipendente | null) => euro(d ? (d.costoLordoPerProgetto[p.id] ?? 0) : p.costoLordo), totale: (r: RigaProgetto[]) => euro(sommaDi(r, (p) => p.costoLordo)) },
          { titolo: 'Preventivo ore', destra: true, valore: (p: RigaProgetto, d: RigaDipendente | null) => (d || p.preventivoOre == null ? '' : p.preventivoOre.toLocaleString('it-IT')) },
          { titolo: 'Preventivo €', destra: true, valore: (p: RigaProgetto, d: RigaDipendente | null) => (d || p.preventivoEuro == null ? '' : euro(p.preventivoEuro)) },
          {
            titolo: 'Ore usate', destra: true,
            valore: (p: RigaProgetto, d: RigaDipendente | null) => (d || !p.preventivoOre ? '' : <span className={p.minuti / 60 > p.preventivoOre ? 'font-semibold text-errore' : ''}>{Math.round((p.minuti / 60 / p.preventivoOre) * 100)}%</span>),
          },
        ]
      : []),
    ...(c.costiNetti
      ? [{ titolo: 'Costo netto', destra: true, valore: (p: RigaProgetto, d: RigaDipendente | null) => euro(d ? (d.costoNettoPerProgetto[p.id] ?? 0) : p.costoNetto), totale: (r: RigaProgetto[]) => euro(sommaDi(r, (p) => p.costoNetto)) }]
      : []),
  ];
  return <TabellaGruppi gruppi={gruppi} colonne={colonne} dettaglio={(p) => (config.dettaglio ? dipendentiDelProgetto(p, dati.dipendenti, config) : [])} />;
}

function VistaIncrocio({ dati, gruppiD, progetti }: { dati: DatiRiepilogo; gruppiD: Gruppo<RigaDipendente>[]; progetti: RigaProgetto[] }) {
  const colonne = progetti.length + 2;
  return (
    <table className="cifre w-full text-sm">
      <thead className="intestazione-tabella">
        <tr>
          <th className={th}>Dipendente</th>
          {progetti.map((p) => (
            <th key={p.id} className={`${th} text-right`} title={p.nome}>{p.codice}</th>
          ))}
          <th className={`${th} text-right`}>Totale</th>
        </tr>
      </thead>
      <tbody>
        {gruppiD.map((g) => (
          <FrammentoGruppo key={g.titolo ?? '-'} titolo={g.titolo} colonne={colonne}>
            {g.righe.map((d) => (
              <tr key={d.id} className="border-b border-gray-100">
                <td className={td}>{d.nome}</td>
                {progetti.map((p) => (
                  <td key={p.id} className={num}>{ore(d.perProgetto[p.id] ?? 0)}</td>
                ))}
                <td className={`${num} font-semibold`}>{ore(d.minuti)}</td>
              </tr>
            ))}
          </FrammentoGruppo>
        ))}
        <tr className="border-t-2 border-gray-300 font-semibold">
          <td className={td}>TOTALE</td>
          {progetti.map((p) => (
            <td key={p.id} className={num}>{ore(p.minuti)}</td>
          ))}
          <td className={num}>{ore(dati.totale.minuti)}</td>
        </tr>
      </tbody>
    </table>
  );
}

// ── Pagina ─────────────────────────────────────────────────────────────────────────────────

export function Riepiloghi() {
  const rapidi = periodiRapidi();
  const [da, setDa] = useState(rapidi[0].da);
  const [a, setA] = useState(rapidi[0].a);
  const [dipendenteIds, setDipendenteIds] = useState<number[]>([]);
  const [progettoIds, setProgettoIds] = useState<number[]>([]);
  const [config, setConfig] = useState<ConfigOutput>(CONFIG_PREDEFINITA);
  const [dati, setDati] = useState<DatiRiepilogo | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [carica, setCarica] = useState(false);
  const [scarica, setScarica] = useState(false);
  // 04/12/2026: sul telefono le scelte partono chiuse (erano 1.600 pixel da scorrere prima dei risultati).
  const [scelteAperte, setScelteAperte] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 640px)').matches);
  const { dati: dipendenti } = usaDati<Dipendente[]>('/api/dipendenti');
  const { dati: progetti } = usaDati<Progetto[]>('/api/progetti');
  const { dati: modelli, ricarica: ricaricaModelli } = usaDati<ModelloSalvato[]>('/api/riepiloghi/modelli');
  const nomi = useMemo(() => nomiSenzaOmonimie(dipendenti ?? []), [dipendenti]);

  const richiesta = { da, a, dipendenteIds, progettoIds, config };
  const chiave = JSON.stringify(richiesta);
  useEffect(() => {
    setErrore(null);
    setCarica(true);
    const timer = setTimeout(() => {
      api.post<DatiRiepilogo>('/api/riepiloghi/dati', JSON.parse(chiave)).then(
        (d) => {
          setDati(d);
          setCarica(false);
        },
        (e: Error) => {
          setDati(null);
          setErrore(e.message);
          setCarica(false);
        },
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [chiave]);

  const gruppiD = useMemo(() => (dati ? gruppiDipendenti(dati, config) : []), [dati, config]);
  const gruppiP = useMemo(() => (dati ? gruppiProgetti(dati, config) : []), [dati, config]);

  const scaricaExcel = async () => {
    setScarica(true);
    setErrore(null);
    try {
      await scaricaFile('/api/riepiloghi/excel', richiesta);
    } catch (e) {
      setErrore(e instanceof Error ? e.message : String(e));
    } finally {
      setScarica(false);
    }
  };

  return (
    <>
      <div className="no-print">
        <IntestazionePagina
          titolo="Riepiloghi"
          sottotitolo="Calendario, per dipendente, per progetto e incrocio: a schermo, in stampa/PDF e in Excel da modificare e ricaricare"
          azioni={
            <div className="flex flex-wrap gap-2">
              <Pulsante onClick={() => window.print()} disabled={!dati}>
                <Icona nome="stampa" dimensione={16} /> Stampa / PDF
              </Pulsante>
              <Pulsante variante="primario" onClick={scaricaExcel} disabled={!dati || scarica}>
                {scarica ? 'Preparazione…' : <><Icona nome="scarica" dimensione={16} /> Scarica Excel</>}
              </Pulsante>
            </div>
          }
        />

        <Avviso tipo="info" className="mb-3">
          Nell'Excel si lavora sul foglio <b>Dati</b> (una riga per fascia): correggi orari e progetti, aggiungi righe in fondo senza ID, scrivi X in <b>Elimina</b> per cancellare. Le altre viste del file si aggiornano da sole. Poi ricarica il file da{' '}
          <Link to="/importa" className="font-medium underline">Importa</Link>: vedrai le differenze prima di salvarle.
        </Avviso>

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
            <div className="ml-auto flex flex-wrap items-center justify-end gap-x-2">
              {!scelteAperte && (
                <span className="text-xs text-gray-500">
                  {config.viste.length} {config.viste.length === 1 ? 'vista' : 'viste'} · {dipendenteIds.length ? `${dipendenteIds.length} dipendenti` : 'tutti i dipendenti'} · {progettoIds.length ? `${progettoIds.length} progetti` : 'tutti i progetti'}
                </span>
              )}
              <Pulsante variante="leggero" onClick={() => setScelteAperte(!scelteAperte)} aria-expanded={scelteAperte}>
                {scelteAperte ? 'Nascondi le scelte' : 'Mostra le scelte'}
              </Pulsante>
            </div>
          </div>
        </div>

        {scelteAperte && (
          <>
            <BarraModelli
              modelli={modelli ?? []}
              ricarica={ricaricaModelli}
              attuale={{ config, dipendenteIds, progettoIds }}
              applica={(m) => {
                setConfig(m.config);
                setDipendenteIds(m.dipendenteIds);
                setProgettoIds(m.progettoIds);
              }}
            />
            <PannelloScelte config={config} setConfig={setConfig} />
            <div className="mb-3 flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:flex-[1_1_20rem]">
              <Selezione
                titolo="Dipendenti"
                elementi={dipendenti ?? []}
                scelti={dipendenteIds}
                setScelti={setDipendenteIds}
                etichetta={(d) => `${nomi.get(d.id) ?? `${d.cognome} ${d.nome}`}${d.stato === 'CESSATO' ? ' (cessato)' : ''}`}
                testo={(d) => `${d.cognome} ${d.nome} ${d.matricola} ${d.codiceFiscale ?? ''} ${d.mansione ?? ''} ${d.reparto ?? ''}`}
              />
              <Selezione titolo="Progetti" elementi={progetti ?? []} scelti={progettoIds} setScelti={setProgettoIds} etichetta={(p) => `${p.codice} · ${p.nome}`} testo={(p) => `${p.codice} ${p.nome} ${p.cliente ?? ''}`} />
            </div>
          </>
        )}

        {errore && <Avviso tipo="errore" className="mb-3">{errore}</Avviso>}
        {dati && (
          <div className="mb-3 flex flex-wrap items-baseline gap-4 scheda p-3 text-sm">
            <span className="text-xs font-semibold uppercase text-gray-500">Periodo {formattaData(dati.da)} – {formattaData(dati.a)}</span>
            <span>{dati.dipendenti.length} dipendenti</span>
            <span>{dati.progetti.length} progetti</span>
            <span>{dati.totale.fasce} fasce orarie</span>
            <span className="cifre text-lg font-semibold text-marchio">{formattaOre(dati.totale.minuti)} ore</span>
            {config.colonne.costi && <span className="cifre">costo lordo <b>{euro(dati.totale.costoLordo) || '—'}</b></span>}
            {carica && <span className="text-gray-400">aggiornamento…</span>}
          </div>
        )}
        {dati && dati.totale.fasce > LIMITE_RICARICA && (
          <Avviso tipo="attenzione" className="mb-3">
            Il periodo ha {dati.totale.fasce.toLocaleString('it-IT')} fasce: l'Excel si scarica, ma per <b>ricaricarlo</b> in Importa ne servono al massimo {LIMITE_RICARICA.toLocaleString('it-IT')}. Per correggere le ore scarica un periodo più corto (es. un mese) o meno dipendenti.
          </Avviso>
        )}
      </div>

      {!dati && carica && <Caricamento />}
      {dati &&
        config.viste.map((v) => (
          <Riquadro key={v} titolo={ETICHETTE_VISTE[v]} dati={dati}>
            {v === 'calendario' && <VistaCalendario dati={dati} config={config} gruppi={gruppiD} />}
            {v === 'perDipendente' && <VistaPerDipendente dati={dati} config={config} gruppi={gruppiD} />}
            {v === 'perProgetto' && <VistaPerProgetto dati={dati} config={config} gruppi={gruppiP} />}
            {v === 'incrocio' && <VistaIncrocio dati={dati} gruppiD={gruppiD} progetti={gruppiP.flatMap((g) => g.righe)} />}
          </Riquadro>
        ))}
    </>
  );
}
