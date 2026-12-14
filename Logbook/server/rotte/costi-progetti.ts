// "><(((º> sabusabu <º)))><"
/**
 * Costo della manodopera per commessa (Giorno 41, 26/11/2026), montato su /api/costi-progetti.
 * Solo amministratori: i costi orari sono dati riservati di HR.
 *
 * - GET /               tutti i progetti con ore, costo lordo e netto e confronto col preventivo;
 * - GET /:id            un progetto: dettaglio per dipendente e per mese;
 * - PUT /:id/preventivo preventivo della manodopera (euro lordi) e ore preventivate;
 * - GET /:id/scheda     (11/12/2026) tutto il progetto per la stampa: dati, dipendenti assegnati,
 *                       manodopera per dipendente e per mese, note spese, documentazione e note,
 *                       riepilogo dei costi (manodopera + note spese) e confronto col preventivo.
 *                       La usa la pagina "Stampa progetto" (src/pagine/StampaProgetto.tsx).
 *
 * Come si calcola il costo: minuti registrati sul progetto × paga oraria del dipendente nel mese
 * di quella giornata (paghe per periodo della scheda, lorda e netta: comune/paghe.ts, dal
 * 30/11/2026). Prima si usava il costo orario di oggi anche per le ore passate; ora un aumento da
 * ottobre non cambia più il costo dei mesi prima. Le ore di un mese senza paga contano nelle ore ma
 * non negli euro, e il dipendente viene segnalato (`senzaCosto`): il totale in quel caso è parziale.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client';
import { durataMinuti } from '../../comune/orari';
import { pagaDelGiorno, type PagaPeriodo } from '../../comune/paghe';
import { pagheDiTutti } from '../servizi/paghe';
import { nonTrovato } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';

/** Costo in centesimi di `minuti` di lavoro a `centOra` centesimi l'ora. */
export function costoCent(minuti: number, centOra: number): number {
  return Math.round((minuti * centOra) / 60);
}

/** Percentuale consumata di un preventivo (null se il preventivo manca o è zero). */
export function percentuale(consumato: number, preventivo: number | null | undefined): number | null {
  return preventivo ? Math.round((consumato / preventivo) * 1000) / 10 : null;
}

const facoltativo = (nome: string, massimo: number) =>
  z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number({ error: `${nome}: numero non valido` }).min(0, `${nome}: non può essere negativo`).max(massimo, `${nome}: valore troppo alto`).nullable());

const schemaPreventivo = z.object({
  preventivoManodoperaCent: facoltativo('Preventivo manodopera', 1_000_000_000_00).transform((v) => (v == null ? null : Math.round(v))),
  preventivoOre: facoltativo('Ore preventivate', 10_000_000),
});

type Fascia = { progettoId: number; dipendenteId: number; data: string; oraInizio: string; oraFine: string };
/** Somma ore e costi di un insieme di fasce, ognuna con la paga del suo mese; `senzaCosto` =
 * dipendenti con ore in mesi senza costo lordo. `paghe`: i costi orari lordi usati (per la colonna «costo orario»). */
function totali(fasce: Fascia[], paghe: Map<number, PagaPeriodo[]>) {
  let minuti = 0;
  let lordo = 0;
  let netto = 0;
  const senza = new Set<number>();
  const usate = new Set<number>();
  for (const f of fasce) {
    const m = durataMinuti(f.oraInizio, f.oraFine);
    const p = pagaDelGiorno(paghe.get(f.dipendenteId), f.data);
    minuti += m;
    if (p) {
      lordo += (m * p.lordoCent) / 60;
      usate.add(p.lordoCent);
    } else senza.add(f.dipendenteId);
    if (p?.nettoCent != null) netto += (m * p.nettoCent) / 60;
  }
  return { minuti, costoLordoCent: Math.round(lordo), costoNettoCent: Math.round(netto), senzaCosto: senza.size, pagheUsate: [...usate] };
}

export function rotteCostiProgetti(prisma: PrismaClient) {
  const router = Router();
  router.use(richiediAdmin);

  const mappaNomi = async () =>
    new Map((await prisma.dipendente.findMany({ select: { id: true, nome: true, cognome: true } })).map((d) => [d.id, d] as const));
  const SELEZIONE = { progettoId: true, dipendenteId: true, data: true, oraInizio: true, oraFine: true } as const;

  router.get('/', async (_req, res) => {
    const [progetti, fasce, paghe] = await Promise.all([
      prisma.progetto.findMany({ orderBy: { codice: 'asc' } }),
      prisma.registrazioneOraria.findMany({ select: SELEZIONE }),
      pagheDiTutti(prisma),
    ]);
    res.json(
      progetti.map((p) => {
        const { pagheUsate: _u, ...t } = totali(fasce.filter((f) => f.progettoId === p.id), paghe);
        return {
          id: p.id, codice: p.codice, nome: p.nome, stato: p.stato, colore: p.colore,
          ...t,
          preventivoManodoperaCent: p.preventivoManodoperaCent,
          preventivoOre: p.preventivoOre,
          percentualeCosto: percentuale(t.costoLordoCent, p.preventivoManodoperaCent),
          percentualeOre: percentuale(t.minuti / 60, p.preventivoOre),
        };
      }),
    );
  });

  router.get('/:id', async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const p = await prisma.progetto.findUnique({ where: { id } });
    if (!p) throw nonTrovato('Progetto');
    const [fasce, nomi, paghe] = await Promise.all([prisma.registrazioneOraria.findMany({ where: { progettoId: id }, select: SELEZIONE }), mappaNomi(), pagheDiTutti(prisma)]);
    const { pagheUsate: _u, ...t } = totali(fasce, paghe);
    const perDipendente = [...new Set(fasce.map((f) => f.dipendenteId))]
      .map((dipendenteId) => {
        const d = nomi.get(dipendenteId);
        const sue = totali(fasce.filter((f) => f.dipendenteId === dipendenteId), paghe);
        return {
          dipendenteId,
          nome: d ? `${d.cognome} ${d.nome}` : `Dipendente ${dipendenteId}`,
          minuti: sue.minuti,
          // un solo costo lordo in tutte le sue ore: si mostra; più paghe (periodi diversi): «varia»
          costoOrarioLordoCent: sue.pagheUsate.length === 1 ? sue.pagheUsate[0] : null,
          costoOrarioVaria: sue.pagheUsate.length > 1,
          costoLordoCent: sue.pagheUsate.length ? sue.costoLordoCent : null,
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    const perMese = [...new Set(fasce.map((f) => f.data.slice(0, 7)))].sort().map((mese) => {
      const sue = totali(fasce.filter((f) => f.data.startsWith(mese)), paghe);
      return { mese, minuti: sue.minuti, costoLordoCent: sue.costoLordoCent };
    });
    res.json({
      id: p.id, codice: p.codice, nome: p.nome,
      ...t,
      preventivoManodoperaCent: p.preventivoManodoperaCent,
      preventivoOre: p.preventivoOre,
      percentualeCosto: percentuale(t.costoLordoCent, p.preventivoManodoperaCent),
      percentualeOre: percentuale(t.minuti / 60, p.preventivoOre),
      perDipendente,
      perMese,
    });
  });

  /**
   * Scheda completa del progetto per la stampa (11/12/2026, richiesta: «la possibilità di stampare il
   * progetto con tutti i dati e i costi»). Stessi conti di GET /:id per la manodopera; in più:
   * - note spese collegate al progetto: tutte, con lo stato; nel costo entrano solo approvate e
   *   rimborsate (le richieste in attesa si mostrano a parte, le rifiutate non contano);
   * - documentazione (senza i file) e note del progetto, dalla più recente;
   * - avanzamento: l'ultima percentuale dichiarata nella documentazione.
   * Costo totale = manodopera lorda + note spese approvate o rimborsate. Importi in centesimi.
   */
  router.get('/:id/scheda', async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const p = await prisma.progetto.findUnique({
      where: { id },
      include: {
        assegnazioni: { include: { dipendente: { select: { id: true, nome: true, cognome: true, matricola: true, mansione: true, stato: true } } } },
      },
    });
    if (!p) throw nonTrovato('Progetto');
    const nomeAutore = (a: { username: string; dipendente: { nome: string; cognome: string } | null }) => (a.dipendente ? `${a.dipendente.cognome} ${a.dipendente.nome}` : a.username);
    const autore = { select: { username: true, dipendente: { select: { nome: true, cognome: true } } } } as const;
    const [fasce, nomi, paghe, spese, documenti, note] = await Promise.all([
      prisma.registrazioneOraria.findMany({ where: { progettoId: id }, select: SELEZIONE }),
      mappaNomi(),
      pagheDiTutti(prisma),
      prisma.notaSpesa.findMany({ where: { progettoId: id }, include: { dipendente: { select: { nome: true, cognome: true } } }, orderBy: [{ data: 'asc' }, { id: 'asc' }] }),
      prisma.documentoProgetto.findMany({ where: { progettoId: id }, include: { autore }, orderBy: [{ data: 'desc' }, { id: 'desc' }] }),
      prisma.notaProgetto.findMany({ where: { progettoId: id }, include: { autore }, orderBy: { creatoIl: 'desc' } }),
    ]);
    const { pagheUsate: _u, ...manodopera } = totali(fasce, paghe);
    const perDipendente = [...new Set(fasce.map((f) => f.dipendenteId))]
      .map((dipendenteId) => {
        const d = nomi.get(dipendenteId);
        const sue = totali(fasce.filter((f) => f.dipendenteId === dipendenteId), paghe);
        return {
          dipendenteId,
          nome: d ? `${d.cognome} ${d.nome}` : `Dipendente ${dipendenteId}`,
          minuti: sue.minuti,
          costoOrarioLordoCent: sue.pagheUsate.length === 1 ? sue.pagheUsate[0] : null,
          costoOrarioVaria: sue.pagheUsate.length > 1,
          costoLordoCent: sue.pagheUsate.length ? sue.costoLordoCent : null,
          costoNettoCent: sue.pagheUsate.length ? sue.costoNettoCent : null,
        };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    const perMese = [...new Set(fasce.map((f) => f.data.slice(0, 7)))].sort().map((mese) => {
      const sue = totali(fasce.filter((f) => f.data.startsWith(mese)), paghe);
      return { mese, minuti: sue.minuti, costoLordoCent: sue.costoLordoCent, costoNettoCent: sue.costoNettoCent };
    });
    const somma = (stati: string[]) => spese.filter((s) => stati.includes(s.stato)).reduce((t, s) => t + s.importoCent, 0);
    const speseContate = somma(['APPROVATA', 'RIMBORSATA']);
    const ultimaPercentuale = documenti.find((d) => d.percentuale != null);
    res.json({
      progetto: {
        id: p.id, codice: p.codice, nome: p.nome, cliente: p.cliente, stato: p.stato,
        dataInizio: p.dataInizio, dataFine: p.dataFine, maxMinutiGiorno: p.maxMinutiGiorno,
        descrizione: p.descrizione, commessaSkytower: p.commessaSkytower, colore: p.colore,
      },
      assegnati: p.assegnazioni
        .map((a) => ({ ...a.dipendente, caposquadra: a.caposquadra }))
        .sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`, 'it')),
      manodopera: {
        ...manodopera,
        primoGiorno: fasce.reduce<string | null>((m, f) => (m === null || f.data < m ? f.data : m), null),
        ultimoGiorno: fasce.reduce<string | null>((m, f) => (m === null || f.data > m ? f.data : m), null),
        perDipendente,
        perMese,
      },
      preventivo: {
        manodoperaCent: p.preventivoManodoperaCent,
        ore: p.preventivoOre,
        percentualeCosto: percentuale(manodopera.costoLordoCent, p.preventivoManodoperaCent),
        percentualeOre: percentuale(manodopera.minuti / 60, p.preventivoOre),
      },
      noteSpese: {
        elenco: spese.map((s) => ({
          id: s.id, data: s.data, categoria: s.categoria, descrizione: s.descrizione, importoCent: s.importoCent, stato: s.stato,
          dipendente: `${s.dipendente.cognome} ${s.dipendente.nome}`,
        })),
        approvateCent: somma(['APPROVATA']),
        rimborsateCent: somma(['RIMBORSATA']),
        inAttesaCent: somma(['RICHIESTA']),
        rifiutateCent: somma(['RIFIUTATA']),
      },
      costi: {
        manodoperaLordoCent: manodopera.costoLordoCent,
        manodoperaNettoCent: manodopera.costoNettoCent,
        noteSpeseCent: speseContate,
        totaleCent: manodopera.costoLordoCent + speseContate,
      },
      avanzamento: ultimaPercentuale ? { percentuale: ultimaPercentuale.percentuale, data: ultimaPercentuale.data } : null,
      documentazione: documenti.map((d) => ({ id: d.id, data: d.data, titolo: d.titolo, nota: d.nota, percentuale: d.percentuale, conFile: d.fileId != null, autore: nomeAutore(d.autore) })),
      note: note.map((n) => ({ id: n.id, testo: n.testo, creatoIl: n.creatoIl, autore: nomeAutore(n.autore) })),
    });
  });

  router.put('/:id/preventivo', async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    if (!(await prisma.progetto.findUnique({ where: { id } }))) throw nonTrovato('Progetto');
    const dati = schemaPreventivo.parse(req.body);
    const p = await prisma.progetto.update({ where: { id }, data: dati });
    res.json({ preventivoManodoperaCent: p.preventivoManodoperaCent, preventivoOre: p.preventivoOre });
  });

  return router;
}
