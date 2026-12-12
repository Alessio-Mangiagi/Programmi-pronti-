// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/timesheet (12/12/2026), solo HR: timesheet e pagamenti di un dipendente, come il foglio Excel
 * dell'utente («timesheet progetti, quadratura e pagamenti»), calcolato dai dati di Copilota
 * (comune/timesheet.ts, dati da servizi/timesheet.ts).
 *
 * - GET    /:id?mese=AAAA-MM         tutto quello che mostra la sezione «Timesheet e pagamenti» della scheda
 *                                    dipendente: il mese, l'andamento del suo anno, il riepilogo per anno, le
 *                                    tariffe per progetto e i progetti da scegliere
 * - PUT    /:id/presenze             {mese, giorni:{data: minuti|null}}: ore di presenza da cartellino, scritte da
 *                                    HR (risposta 2); null o 0 toglie il giorno
 * - PUT    /:id/tariffe              {tariffe:[{progettoId,dalMese,alMese,tariffaCent}]}: sostituisce tutte le
 *                                    tariffe del dipendente (risposta 1b, periodi da mese a mese)
 * - PUT    /:id/storico/:mese        {righe, note}: mese passato inserito a mano (risposta 1, «inserire anche le
 *                                    schermate passate per costruire lo storico»)
 * - DELETE /:id/storico/:mese        toglie il mese inserito a mano: tornano a valere le ore di Copilota
 * - GET    /:id/excel?mese=AAAA-MM   il file Excel con i fogli del foglio dell'utente e le formule vive
 *
 * Un mese chiuso (Esporta → Estratti mensili) non si modifica, come ovunque in Copilota: né presenze né mese a
 * mano. Le tariffe invece, come le paghe orarie, si possono cambiare anche per mesi chiusi.
 */
import { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { RE_MESE } from '../../comune/estratto-mese';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { meseLeggibile } from '../../comune/paghe';
import { costruisciAnni, costruisciAnno, costruisciMese, schemaMeseStorico, schemaPresenze, schemaTariffe } from '../../comune/timesheet';
import { nonTrovato, richiestaNonValida, ErroreHttp } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';
import { inviaExcel } from '../servizi/excel';
import { controllaMesiAperti, estremiMese } from '../servizi/mesi-chiusi';
import { caricaDatiTimesheet } from '../servizi/timesheet';
import { creaExcelTimesheet } from '../servizi/timesheet-excel';

/** Mese dalla query o dal percorso: "AAAA-MM" dal 2020; vuoto = il mese di oggi. */
function meseDa(valore: unknown, oggi: string): string {
  if (valore === undefined || valore === '') return oggi.slice(0, 7);
  if (typeof valore !== 'string' || !RE_MESE.test(valore)) throw richiestaNonValida('Mese non valido (AAAA-MM, dal 2020)');
  return valore;
}

export function rotteTimesheet(prisma: PrismaClient, oggi: () => string) {
  const router = Router();

  /** Dati del dipendente o 404. */
  async function carica(id: number) {
    const caricati = await caricaDatiTimesheet(prisma, id, oggi());
    if (!caricati) throw nonTrovato('Dipendente');
    return caricati;
  }

  router.get('/:id', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.query.mese, oggi());
    const { dipendente, dati } = await carica(id);
    const [chiuso, storico, tariffe] = await Promise.all([
      prisma.meseChiuso.findUnique({ where: { mese } }),
      prisma.meseStorico.findUnique({ where: { dipendenteId_mese: { dipendenteId: id, mese } }, select: { note: true, salvatoDa: true, aggiornatoIl: true } }),
      prisma.tariffaProgetto.findMany({ where: { dipendenteId: id }, orderBy: [{ progettoId: 'asc' }, { dalMese: 'asc' }] }),
    ]);
    const progetti = [...dati.progetti.values()]
      .map((p) => ({ id: p.id, codice: p.codice, nome: p.nome, assegnato: dati.assegnati.includes(p.id) }))
      .sort((a, b) => a.codice.localeCompare(b.codice, 'it'));
    res.json({
      oggi: oggi(),
      dipendente,
      mese: costruisciMese(dati, mese),
      anno: costruisciAnno(dati, Number(mese.slice(0, 4))),
      anni: costruisciAnni(dati),
      meseChiuso: Boolean(chiuso),
      storico,
      tariffe: tariffe.map((t) => ({ progettoId: t.progettoId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent })),
      progetti,
    });
  });

  router.put('/:id/presenze', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const dati = schemaPresenze.parse(req.body);
    if (!(await prisma.dipendente.findUnique({ where: { id }, select: { id: true } }))) throw nonTrovato('Dipendente');
    const date = Object.keys(dati.giorni);
    await controllaMesiAperti(prisma, date);
    const salvatoDa = req.utente!.username;
    let salvate = 0;
    let tolte = 0;
    await prisma.$transaction(async (tx) => {
      for (const [data, minuti] of Object.entries(dati.giorni)) {
        if (!minuti) {
          tolte += (await tx.presenzaCartellino.deleteMany({ where: { dipendenteId: id, data } })).count;
        } else {
          await tx.presenzaCartellino.upsert({
            where: { dipendenteId_data: { dipendenteId: id, data } },
            create: { dipendenteId: id, data, minuti, salvatoDa },
            update: { minuti, salvatoDa },
          });
          salvate++;
        }
      }
    });
    res.json({ salvate, tolte });
  });

  router.put('/:id/tariffe', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const { tariffe } = schemaTariffe.parse(req.body);
    if (!(await prisma.dipendente.findUnique({ where: { id }, select: { id: true } }))) throw nonTrovato('Dipendente');
    const ids = [...new Set(tariffe.map((t) => t.progettoId))];
    const esistenti = await prisma.progetto.count({ where: { id: { in: ids } } });
    if (esistenti !== ids.length) throw richiestaNonValida('Uno dei progetti non esiste più: ricarica la pagina');
    // Sostituzione completa, come le paghe della scheda: il modulo manda sempre tutti i periodi.
    await prisma.$transaction([
      prisma.tariffaProgetto.deleteMany({ where: { dipendenteId: id } }),
      prisma.tariffaProgetto.createMany({ data: tariffe.map((t) => ({ ...t, dipendenteId: id })) }),
    ]);
    res.json({ salvate: tariffe.length });
  });

  /**
   * Mese inserito a mano. Solo mesi passati o quello in corso; non in un mese chiuso; non in un mese che ha
   * già ore registrate in Copilota (lì il timesheet le prende da sole: due fonti per lo stesso mese darebbero
   * due conti diversi). Un mese a mano già salvato si può sempre correggere.
   */
  router.put('/:id/storico/:mese', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.params.mese, oggi());
    if (mese > oggi().slice(0, 7)) throw richiestaNonValida('Si inseriscono a mano solo i mesi passati o quello in corso');
    const dati = schemaMeseStorico(mese).parse(req.body);
    if (!(await prisma.dipendente.findUnique({ where: { id }, select: { id: true } }))) throw nonTrovato('Dipendente');
    await controllaMesiAperti(prisma, [`${mese}-01`]);
    const esistente = await prisma.meseStorico.findUnique({ where: { dipendenteId_mese: { dipendenteId: id, mese } }, select: { id: true } });
    if (!esistente) {
      const { da, a } = estremiMese(mese);
      const fasce = await prisma.registrazioneOraria.findMany({ where: { dipendenteId: id, data: { gte: da, lte: a } }, select: { oraInizio: true, oraFine: true } });
      if (fasce.length) {
        const minuti = fasce.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
        throw new ErroreHttp(409, `A ${meseLeggibile(mese)} ci sono già ${formattaOre(minuti)} ore registrate in Copilota: il timesheet le prende da lì. A mano si inseriscono i mesi passati senza ore in Copilota.`);
      }
    }
    const ids = [...new Set(dati.righe.flatMap((r) => (r.progettoId != null ? [r.progettoId] : [])))];
    if (ids.length && (await prisma.progetto.count({ where: { id: { in: ids } } })) !== ids.length) throw richiestaNonValida('Uno dei progetti non esiste più: ricarica la pagina');
    // Si salvano solo i giorni con ore: lo zero e il vuoto sono la stessa cosa.
    const righe = dati.righe.map((r) => ({ ...r, minuti: Object.fromEntries(Object.entries(r.minuti).filter(([, m]) => m > 0)) }));
    const campi = { righe: JSON.stringify(righe), note: dati.note, salvatoDa: req.utente!.username };
    await prisma.meseStorico.upsert({ where: { dipendenteId_mese: { dipendenteId: id, mese } }, create: { dipendenteId: id, mese, ...campi }, update: campi });
    res.json({ mese, righe: righe.length });
  });

  router.delete('/:id/storico/:mese', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.params.mese, oggi());
    await controllaMesiAperti(prisma, [`${mese}-01`]);
    const { count } = await prisma.meseStorico.deleteMany({ where: { dipendenteId: id, mese } });
    if (!count) throw nonTrovato('Mese inserito a mano');
    res.status(204).end();
  });

  router.get('/:id/excel', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.query.mese, oggi());
    const { dipendente, dati } = await carica(id);
    const libro = creaExcelTimesheet(dipendente, dati, mese);
    await inviaExcel(res, libro, `Copilota - timesheet ${dipendente.cognome} ${dipendente.nome} ${mese}.xlsx`);
  });

  return router;
}
