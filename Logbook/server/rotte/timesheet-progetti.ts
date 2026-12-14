// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/timesheet-progetti (12/12/2026 sera, risposta 3 sulla stampa riassuntiva: «trasponi il lavoro che
 * abbiamo fatto per i dipendenti nei progetti per eseguire le medesime operazioni ma sui progetti»), solo HR.
 * Il timesheet del progetto è quello dei dipendenti letto per colonna (comune/timesheet-progetto.ts, dati da
 * servizi/timesheet-progetto.ts): una riga per dipendente, ore e costi giorno per giorno.
 *
 * - GET /:id?mese=AAAA-MM   tutto quello che mostra la sezione «Timesheet del progetto» della scheda progetto: il
 *                           mese, l'andamento del suo anno, il riepilogo per anno, le tariffe dei dipendenti sul
 *                           progetto e i dipendenti da scegliere
 * - PUT /:id/ore            {mese, ore:[{dipendenteId,data,minuti}]}: ore dei dipendenti sul progetto scritte nella
 *                           griglia. Ogni dipendente passa dalla stessa analisi della griglia del suo timesheet
 *                           (servizi/timesheet-import.ts#analizzaOreGriglia: massimo del giorno = riga PRES, regole
 *                           del calendario, fasce dalle 08:00 intorno agli altri progetti); si salva tutto in una
 *                           transazione o niente
 * - PUT /:id/tariffe        {tariffe:[{dipendenteId,dalMese,alMese,tariffaCent}]}: sostituisce tutte le tariffe dei
 *                           dipendenti su questo progetto (le stesse della scheda del dipendente)
 * - GET /:id/excel?mese=    il file Excel con le formule vive (servizi/timesheet-progetto-excel.ts)
 * - GET /:id/anni           totale per anno del progetto (14/12/2026, risposte 1a 3a): una colonna per anno dal 2020
 *                           a oggi, una riga per dipendente con ore; lo mostra la sezione in cima alla pagina del progetto
 * - GET /:id/metriche/pdf|excel?anno=AAAA  metriche dei dipendenti sul progetto (14/12/2026, risposta 4c): per ognuno
 *                           una tabella per pagina, mese per mese dell'anno scelto (vuoto = anno di oggi); vedi
 *                           servizi/metriche-dipendenti.ts
 *
 * Come nel timesheet del dipendente: un mese chiuso non si modifica, i mesi inseriti a mano di un dipendente si
 * cambiano dal suo timesheet, le tariffe si possono cambiare anche per mesi chiusi.
 */
import { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { RE_MESE } from '../../comune/estratto-mese';
import { costruisciAnniProgetto, costruisciAnnoProgetto, costruisciMeseProgetto, schemaOreProgetto, schemaTariffeProgetto } from '../../comune/timesheet-progetto';
import { nonTrovato, richiestaNonValida } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';
import { inviaExcel, inviaPdf } from '../servizi/excel';
import { annoMetriche, caricaMetricheProgetto, type DatiMetriche } from '../servizi/metriche-dipendenti';
import { creaExcelMetriche } from '../servizi/metriche-dipendenti-excel';
import { creaPdfMetriche } from '../servizi/metriche-dipendenti-pdf';
import { caricaDatiTimesheetProgetto } from '../servizi/timesheet-progetto';
import { creaExcelTimesheetProgetto } from '../servizi/timesheet-progetto-excel';
import { analizzaOreGriglia, meseInizioCopilota, salvaPianiTimesheet, type PianoImport } from '../servizi/timesheet-import';

/** Mese dalla query: "AAAA-MM" dal 2020; vuoto = il mese di oggi. */
function meseDa(valore: unknown, oggi: string): string {
  if (valore === undefined || valore === '') return oggi.slice(0, 7);
  if (typeof valore !== 'string' || !RE_MESE.test(valore)) throw richiestaNonValida('Mese non valido (AAAA-MM, dal 2020)');
  return valore;
}

export function rotteTimesheetProgetti(prisma: PrismaClient, oggi: () => string) {
  const router = Router();

  /** Dati del progetto o 404. */
  async function carica(id: number) {
    const d = await caricaDatiTimesheetProgetto(prisma, id, oggi());
    if (!d) throw nonTrovato('Progetto');
    return d;
  }

  router.get('/:id', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.query.mese, oggi());
    const d = await carica(id);
    const [chiuso, tariffe, meseInizio, assegnabili] = await Promise.all([
      prisma.meseChiuso.findUnique({ where: { mese } }),
      prisma.tariffaProgetto.findMany({ where: { progettoId: id }, orderBy: [{ dipendenteId: 'asc' }, { dalMese: 'asc' }] }),
      meseInizioCopilota(prisma, oggi()),
      // Per il modulo delle tariffe: tutti i dipendenti (una tariffa si può dare anche prima di assegnare).
      prisma.dipendente.findMany({ select: { id: true, matricola: true, nome: true, cognome: true, stato: true }, orderBy: [{ cognome: 'asc' }, { nome: 'asc' }] }),
    ]);
    const assegnati = new Set(d.dipendenti.filter((x) => x.assegnato).map((x) => x.id));
    res.json({
      oggi: oggi(),
      progetto: d.progetto,
      mese: costruisciMeseProgetto(d, mese),
      anno: costruisciAnnoProgetto(d, Number(mese.slice(0, 4))),
      anni: costruisciAnniProgetto(d),
      meseChiuso: Boolean(chiuso),
      // Come oreNeiProgetti del timesheet del dipendente: si scrive nei mesi aperti, già cominciati e gestiti da
      // Copilota; le righe dei dipendenti col mese inserito a mano restano in sola lettura (bloccati della riga).
      scrivibile: !chiuso && mese <= oggi().slice(0, 7) && mese >= meseInizio,
      meseInizio,
      tariffe: tariffe.map((t) => ({ dipendenteId: t.dipendenteId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent })),
      dipendenti: assegnabili.map((x) => ({ ...x, assegnato: assegnati.has(x.id) })),
    });
  });

  /**
   * Ore scritte nella griglia del progetto. Per ogni dipendente con celle cambiate: analisi come la griglia del suo
   * timesheet, con le celle «P<progetto>.<data>» rinominate «D<dipendente>.<data>» (le chiavi della griglia del
   * progetto). Con anche un solo errore non si salva nulla: 400 col primo messaggio e `campi` = errore di ogni cella.
   */
  router.put('/:id/ore', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const input = schemaOreProgetto.parse(req.body);
    const progetto = await prisma.progetto.findUnique({ where: { id }, select: { id: true } });
    if (!progetto) throw nonTrovato('Progetto');

    const perDipendente = new Map<number, { progettoId: number; data: string; minuti: number }[]>();
    for (const o of input.ore) perDipendente.set(o.dipendenteId, [...(perDipendente.get(o.dipendenteId) ?? []), { progettoId: id, data: o.data, minuti: o.minuti }]);

    const errori: string[] = [];
    const campi: Record<string, string> = {};
    const piani: { dipendenteId: number; piano: PianoImport }[] = [];
    let celle = 0;
    // Uno alla volta: ogni analisi legge i dati del dipendente (il database online regge meglio poche query insieme).
    for (const [dipendenteId, ore] of perDipendente) {
      const analisi = await analizzaOreGriglia(prisma, dipendenteId, { mese: input.mese, ore, assenze: [] }, oggi());
      if (!analisi) {
        errori.push(`Il dipendente #${dipendenteId} non esiste più: ricarica la pagina`);
        continue;
      }
      const { esito, piano } = analisi;
      const dip = await prisma.dipendente.findUnique({ where: { id: dipendenteId }, select: { cognome: true, nome: true } });
      const nome = dip ? `${dip.cognome} ${dip.nome}` : `#${dipendenteId}`;
      // Gli errori del mese (chiuso, futuro, inserito a mano) valgono per tutti: si dicono una volta sola.
      for (const e of esito.errori) {
        const testo = Object.keys(esito.erroriCelle).length ? `${nome}: ${e}` : e;
        if (!errori.includes(testo)) errori.push(testo);
      }
      for (const [chiave, messaggio] of Object.entries(esito.erroriCelle)) campi[chiave.replace(/^P\d+\./, `D${dipendenteId}.`)] ??= messaggio;
      celle += esito.ore.length;
      piani.push({ dipendenteId, piano });
    }
    if (errori.length) {
      const altri = errori.length - 1;
      throw richiestaNonValida(
        altri ? `${errori[0]} (e ${altri === 1 ? 'un altro errore' : `altri ${altri} errori`}: celle in rosso). Non è stato salvato nulla` : `${errori[0]}. Non è stato salvato nulla`,
        Object.keys(campi).length ? campi : undefined,
      );
    }
    const salvati = await salvaPianiTimesheet(prisma, piani, req.utente!.username, 'INTERFACCIA', req.utente!.id);
    res.json({ celle, dipendenti: piani.length, fasceNuove: salvati.fasceNuove, fasceTolte: salvati.fasceTolte });
  });

  router.put('/:id/tariffe', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const { tariffe } = schemaTariffeProgetto.parse(req.body);
    if (!(await prisma.progetto.findUnique({ where: { id }, select: { id: true } }))) throw nonTrovato('Progetto');
    const ids = [...new Set(tariffe.map((t) => t.dipendenteId))];
    if ((await prisma.dipendente.count({ where: { id: { in: ids } } })) !== ids.length) throw richiestaNonValida('Uno dei dipendenti non esiste più: ricarica la pagina');
    // Sostituzione completa, come le tariffe della scheda del dipendente: il modulo manda sempre tutti i periodi.
    await prisma.$transaction([
      prisma.tariffaProgetto.deleteMany({ where: { progettoId: id } }),
      prisma.tariffaProgetto.createMany({ data: tariffe.map((t) => ({ ...t, progettoId: id })) }),
    ]);
    res.json({ salvate: tariffe.length });
  });

  router.get('/:id/excel', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.query.mese, oggi());
    const d = await carica(id);
    const libro = creaExcelTimesheetProgetto(d, mese);
    await inviaExcel(res, libro, `Copilota - timesheet progetto ${d.progetto.codice} ${mese}.xlsx`);
  });

  // --- 14/12/2026 (risposte 1a 3a 4c): totale per anno in cima alla pagina del progetto e metriche dei dipendenti ---

  /** Totale per anno del progetto: una colonna per anno dal 2020 a oggi, una riga per dipendente con ore. */
  router.get('/:id/anni', richiediAdmin, async (req, res) => {
    const d = await carica(idDaParametro(req.params.id)!);
    res.json({ oggi: oggi(), progetto: d.progetto, anni: costruisciAnniProgetto(d) });
  });

  /** Nome del file delle metriche: codice del progetto e anno del mese per mese. */
  const nomeMetriche = (dati: DatiMetriche, est: string) => `Copilota - metriche dipendenti ${dati.progetto!.p.codice} ${dati.mesi[0].slice(0, 4)}.${est}`;

  router.get('/:id/metriche/pdf', richiediAdmin, async (req, res) => {
    const dati = await caricaMetricheProgetto(prisma, idDaParametro(req.params.id)!, annoMetriche(req.query.anno, oggi()), oggi());
    inviaPdf(res, await creaPdfMetriche(dati, req.utente!.username), nomeMetriche(dati, 'pdf'));
  });

  router.get('/:id/metriche/excel', richiediAdmin, async (req, res) => {
    const dati = await caricaMetricheProgetto(prisma, idDaParametro(req.params.id)!, annoMetriche(req.query.anno, oggi()), oggi());
    await inviaExcel(res, creaExcelMetriche(dati, req.utente!.username), nomeMetriche(dati, 'xlsx'));
  });

  return router;
}
