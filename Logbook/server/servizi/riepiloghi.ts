// "><(((º> sabusabu <º)))><"
/**
 * Riepiloghi personalizzabili (03/12/2026): i numeri delle viste calendario, per dipendente, per
 * progetto e incrocio, calcolati una volta qui e usati dallo schermo, dalla stampa e dall'Excel
 * (servizi/riepiloghi-excel.ts). La configurazione e le regole di raggruppamento stanno in
 * comune/riepiloghi-output.ts.
 *
 * I dati vengono da `caricaDatiReport` (servizi/report.ts), la stessa base degli altri report: stessi
 * dipendenti, stesse fasce, solo assenze approvate. I costi usano la paga del mese di ogni giornata.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { isFineSettimana, intervalloDate } from '../../comune/date';
import { minutiContrattoGiorni, orarioSettimana } from '../../comune/orario-contratto';
import { pagaDelGiorno } from '../../comune/paghe';
import { giorniLavorativi } from '../../comune/riepiloghi';
import {
  chiaveTempo, colonneDiTempo, type ConfigOutput, type DatiRiepilogo, type RigaDipendente, type RigaProgetto, type TipoAssenzaGiorno,
} from '../../comune/riepiloghi-output';
import { caricaDatiReport, type FiltriReport } from './report';

const somma = <K extends string | number>(mappa: Record<K, number>, chiave: K, valore: number) => {
  mappa[chiave] = (mappa[chiave] ?? 0) + valore;
};
const centesimi = (euro: number) => Math.round(euro * 100) / 100;

export type DatiRiepilogoCompleti = DatiRiepilogo & {
  /** Le fasce del periodo, per il foglio «Dati» dell'Excel. */
  fasce: Awaited<ReturnType<typeof caricaDatiReport>>['fasce'];
  base: Awaited<ReturnType<typeof caricaDatiReport>>;
};

export async function caricaRiepilogo(prisma: PrismaClient, filtri: FiltriReport, config: ConfigOutput): Promise<DatiRiepilogoCompleti> {
  const base = await caricaDatiReport(prisma, filtri);
  const { da, a } = filtri;
  const festivi = new Set(base.festivita.keys());
  const tipoTempo = config.colonneTempo;

  const righeDip = new Map<number, RigaDipendente>();
  for (const d of base.dipendenti) {
    const inizio = d.dataAssunzione > da ? d.dataAssunzione : da;
    const fine = d.dataCessazione && d.dataCessazione < a ? d.dataCessazione : a;
    const giorniInForza = inizio <= fine ? giorniLavorativi(inizio, fine, festivi) : [];
    const lavorativi = giorniInForza.length;
    const riga: RigaDipendente = {
      id: d.id,
      matricola: d.matricola,
      nome: `${d.cognome} ${d.nome}`,
      reparto: d.reparto,
      mansione: d.mansione,
      minuti: 0,
      perGiorno: {},
      perProgettoGiorno: {},
      perProgetto: {},
      perTempo: {},
      perProgettoTempo: {},
      assenzePerGiorno: {},
      ferieGiorni: 0,
      malattiaGiorni: 0,
      infortunioGiorni: 0,
      permessiMinuti: 0,
      // ore da contratto di ogni giorno lavorativo (ripartizione lunedì → venerdì della scheda, 14/12/2026)
      minutiAttesi: minutiContrattoGiorni(orarioSettimana(d), giorniInForza),
      giorniLavorativi: lavorativi,
      oreSettimanali: d.oreSettimanali,
      costoLordo: 0,
      costoNetto: 0,
      costoLordoPerProgetto: {},
      costoNettoPerProgetto: {},
    };
    for (const x of base.assenze.filter((x) => x.dipendenteId === d.id)) {
      const giorni = giorniLavorativi(x.dataInizio < da ? da : x.dataInizio, x.dataFine > a ? a : x.dataFine, festivi);
      for (const g of giorni) {
        // due permessi nello stesso giorno si sommano (15/12/2026: il secondo sostituiva il primo)
        const prima = riga.assenzePerGiorno[g];
        const giaPermesso = x.tipo === 'PERMESSO' && prima?.tipo === 'PERMESSO' ? (prima.minuti ?? 0) : 0;
        riga.assenzePerGiorno[g] = { tipo: x.tipo as TipoAssenzaGiorno, ...(x.tipo === 'PERMESSO' ? { minuti: giaPermesso + (x.minutiPermesso ?? 0) } : {}) };
      }
      if (x.tipo === 'FERIE') riga.ferieGiorni += giorni.length;
      else if (x.tipo === 'MALATTIA') riga.malattiaGiorni += giorni.length;
      else if (x.tipo === 'INFORTUNIO') riga.infortunioGiorni += giorni.length;
      else riga.permessiMinuti += x.minutiPermesso ?? 0;
    }
    righeDip.set(d.id, riga);
  }

  const paghe = new Map(base.dipendenti.map((d) => [d.id, d.paghe]));
  const righeProg = new Map<number, RigaProgetto>();
  const progetto = (id: number) => {
    let r = righeProg.get(id);
    if (!r) {
      const p = base.progetti.get(id)!;
      r = {
        id, codice: p.codice, nome: p.nome, cliente: p.cliente, stato: p.stato, minuti: 0, perDipendente: {}, perTempo: {}, costoLordo: 0, costoNetto: 0,
        preventivoOre: p.preventivoOre ?? null, preventivoEuro: p.preventivoManodoperaCent == null ? null : p.preventivoManodoperaCent / 100,
        // 11/12/2026: dati del progetto per stampe ed Excel (colonne.datiProgetto).
        dataInizio: p.dataInizio, dataFine: p.dataFine, commessaSkytower: p.commessaSkytower,
      };
      righeProg.set(id, r);
    }
    return r;
  };
  for (const id of filtri.progettoIds) if (base.progetti.has(id)) progetto(id);

  let costoLordo = 0;
  let costoNetto = 0;
  for (const f of base.fasce) {
    const d = righeDip.get(f.dipendenteId);
    if (!d) continue;
    const p = progetto(f.progettoId);
    const paga = pagaDelGiorno(paghe.get(f.dipendenteId), f.data);
    const lordo = (f.minuti / 60) * ((paga?.lordoCent ?? 0) / 100);
    const netto = (f.minuti / 60) * ((paga?.nettoCent ?? 0) / 100);
    const tempo = chiaveTempo(f.data, tipoTempo);
    d.minuti += f.minuti;
    somma(d.perGiorno, f.data, f.minuti);
    somma(d.perProgettoGiorno, `${f.progettoId}|${f.data}`, f.minuti);
    somma(d.perProgetto, f.progettoId, f.minuti);
    somma(d.costoLordoPerProgetto, f.progettoId, lordo);
    somma(d.costoNettoPerProgetto, f.progettoId, netto);
    d.costoLordo += lordo;
    d.costoNetto += netto;
    p.minuti += f.minuti;
    somma(p.perDipendente, f.dipendenteId, f.minuti);
    p.costoLordo += lordo;
    p.costoNetto += netto;
    if (tempo) {
      somma(d.perTempo, tempo, f.minuti);
      somma(d.perProgettoTempo, `${f.progettoId}|${tempo}`, f.minuti);
      somma(p.perTempo, tempo, f.minuti);
    }
    costoLordo += lordo;
    costoNetto += netto;
  }
  // Euro arrotondati al centesimo solo alla fine, come negli altri report.
  for (const d of righeDip.values()) {
    d.costoLordo = centesimi(d.costoLordo);
    d.costoNetto = centesimi(d.costoNetto);
    for (const k of Object.keys(d.costoLordoPerProgetto)) d.costoLordoPerProgetto[Number(k)] = centesimi(d.costoLordoPerProgetto[Number(k)]);
    for (const k of Object.keys(d.costoNettoPerProgetto)) d.costoNettoPerProgetto[Number(k)] = centesimi(d.costoNettoPerProgetto[Number(k)]);
  }
  for (const p of righeProg.values()) {
    p.costoLordo = centesimi(p.costoLordo);
    p.costoNetto = centesimi(p.costoNetto);
  }

  return {
    da,
    a,
    giorni: intervalloDate(da, a).filter((g) => !isFineSettimana(g)),
    festivita: Object.fromEntries([...base.festivita.entries()].map(([g, f]) => [g, f.descrizione])),
    colonneTempo: colonneDiTempo(da, a, tipoTempo),
    dipendenti: [...righeDip.values()],
    progetti: [...righeProg.values()],
    totale: { minuti: base.totali.totale, costoLordo: centesimi(costoLordo), costoNetto: centesimi(costoNetto), fasce: base.fasce.length },
    fasce: base.fasce,
    base,
  };
}

/** Toglie dai dati ciò che lo schermo non usa (le fasce una per una e la base del calcolo). */
export function perSchermo(dati: DatiRiepilogoCompleti): DatiRiepilogo {
  const { fasce: _f, base: _b, ...resto } = dati;
  return resto;
}
