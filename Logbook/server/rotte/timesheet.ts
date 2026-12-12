// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/timesheet (12/12/2026), solo HR: timesheet e pagamenti di un dipendente, come il foglio Excel
 * dell'utente («timesheet progetti, quadratura e pagamenti»), calcolato dai dati di Copilota
 * (comune/timesheet.ts, dati da servizi/timesheet.ts).
 *
 * - GET    /:id?mese=AAAA-MM         tutto quello che mostra la sezione «Timesheet e pagamenti» della scheda
 *                                    dipendente: il mese, l'andamento del suo anno, il riepilogo per anno, le
 *                                    tariffe per progetto e i progetti da scegliere
 * - PUT    /:id/ore                  {mese, ore:[{progettoId,data,minuti}]} (12/12/2026 sera): ore dei progetti
 *                                    scritte nella griglia di un mese gestito da Copilota; diventano fasce in
 *                                    calendario dalle 08:00 con le regole (come l'import), progetti del giorno al
 *                                    massimo fino alla riga PRES (ore da contratto meno assenze); con `assenze`
 *                                    [{data,minuti}] (12/12/2026 sera) la riga Ferie e permessi diventa assenze
 *                                    approvate: ore da contratto = ferie, meno = permesso, 0 = niente; dal
 *                                    12/12/2026 sera ogni cella ha la sua `voce` (FERIE_PERMESSI, MALATTIA,
 *                                    INFORTUNIO): malattia e infortunio a giornata intera, salvati solo con
 *                                    `convalida` {password, protocolli} di chi salva, se no 428 con i periodi
 *
 * La rotta PUT /:id/presenze (presenze da cartellino scritte da HR, risposta 2) non c'è più dal 12/12/2026 sera:
 * la riga PRES sono le ore giornaliere da contratto, calcolate (comune/timesheet.ts#chiudiMese). Le presenze già
 * salvate restano nella tabella PresenzaCartellino ma il timesheet non le usa.
 * - PUT    /:id/tariffe              {tariffe:[{progettoId,dalMese,alMese,tariffaCent}]}: sostituisce tutte le
 *                                    tariffe del dipendente (risposta 1b, periodi da mese a mese)
 * - PUT    /:id/storico/:mese        {righe, note}: mese passato inserito a mano (risposta 1, «inserire anche le
 *                                    schermate passate per costruire lo storico»)
 * - DELETE /:id/storico/:mese        toglie il mese inserito a mano: tornano a valere le ore di Copilota
 * - GET    /:id/excel?mese=AAAA-MM   il file Excel con i fogli del foglio dell'utente e le formule vive
 * - GET    /:id/maschera?da=&a=      maschera di import (servizi/timesheet-import.ts): un foglio per mese da `da` ad
 *                                    `a` (AAAA-MM, al massimo 36, fino al mese in corso), già compilati, più i fogli
 *                                    «Tariffe», «Progetti» e «Istruzioni»
 * - POST   /:id/importa/anteprima    corpo = il file .xlsx (maschera o Excel esportato): cosa cambierebbe, mese per
 *                                    mese, con errori e avvisi; non scrive nulla
 * - POST   /:id/importa/conferma     stesso file: ricontrollato e, se non ha errori, salvato tutto in una transazione;
 *                                    altrimenti 400 con l'anteprima (come /api/importa). Se il file cambia malattia o
 *                                    infortunio serve l'intestazione X-Convalida-Hr (JSON {password, protocolli},
 *                                    codificato con encodeURIComponent), se no 428
 *
 * Un mese chiuso (Esporta → Estratti mensili) non si modifica, come ovunque in Copilota: né ore né mese a mano. Le tariffe invece, come le paghe orarie, si possono cambiare anche per mesi chiusi.
 */
import express, { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { RE_MESE } from '../../comune/estratto-mese';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { meseLeggibile } from '../../comune/paghe';
import { costruisciAnni, costruisciAnno, costruisciMese, erroriGiorniMeseAMano, schemaConvalidaHr, schemaMeseStorico, schemaOreGriglia, schemaTariffe, type ConfermaSanitarie } from '../../comune/timesheet';
import type { Convalidatore } from '../auth/convalida';
import { nonTrovato, richiestaNonValida, ErroreHttp } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';
import { inviaExcel } from '../servizi/excel';
import { eliminaFile } from '../servizi/archivio-file';
import { controllaMesiAperti, estremiMese } from '../servizi/mesi-chiusi';
import { caricaDatiTimesheet } from '../servizi/timesheet';
import { creaExcelTimesheet } from '../servizi/timesheet-excel';
import { applicaProtocolli, confermaSanitarie } from '../servizi/timesheet-assenze';
import { analizzaImportTimesheet, analizzaOreGriglia, creaMaschera, MAX_MESI_MASCHERA, meseInizioCopilota, mesiFra, modoMese, salvaImportTimesheet } from '../servizi/timesheet-import';

/** Mese dalla query o dal percorso: "AAAA-MM" dal 2020; vuoto = il mese di oggi. */
function meseDa(valore: unknown, oggi: string): string {
  if (valore === undefined || valore === '') return oggi.slice(0, 7);
  if (typeof valore !== 'string' || !RE_MESE.test(valore)) throw richiestaNonValida('Mese non valido (AAAA-MM, dal 2020)');
  return valore;
}

/**
 * `cartella`: dove stanno i file caricati, per cancellare l'allegato di un'assenza che sparisce quando HR svuota il
 * suo giorno nella riga Ferie e permessi (come la rotta DELETE /api/assenze/:id). `convalida`: password di HR per
 * malattia e infortunio (server/auth/convalida.ts).
 */
export function rotteTimesheet(prisma: PrismaClient, oggi: () => string, cartella: string, convalida: Convalidatore) {
  const router = Router();

  /** Testo del registro attività per la convalida: chi, che mese, quanti giorni di malattia e infortunio cambiano. */
  async function cosaConvalidi(id: number, conferma: ConfermaSanitarie, dove: string) {
    const d = await prisma.dipendente.findUnique({ where: { id }, select: { cognome: true, nome: true, matricola: true } });
    const giorni = conferma.cambi.length;
    return `${dove}: malattia e infortunio di ${d ? `${d.cognome} ${d.nome} (${d.matricola})` : `#${id}`}, ${giorni} ${giorni === 1 ? 'giorno cambiato' : 'giorni cambiati'}`;
  }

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
    const [chiuso, storico, tariffe, meseInizio] = await Promise.all([
      prisma.meseChiuso.findUnique({ where: { mese } }),
      prisma.meseStorico.findUnique({ where: { dipendenteId_mese: { dipendenteId: id, mese } }, select: { note: true, salvatoDa: true, aggiornatoIl: true } }),
      prisma.tariffaProgetto.findMany({ where: { dipendenteId: id }, orderBy: [{ progettoId: 'asc' }, { dalMese: 'asc' }] }),
      meseInizioCopilota(prisma, oggi()),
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
      // 12/12/2026 sera: le celle dei progetti si scrivono nella griglia solo nei mesi gestiti da Copilota (aperti e
      // già cominciati); nei mesi a mano e in quelli di prima di Copilota si usa il mese inserito a mano.
      oreNeiProgetti: !chiuso && mese <= oggi().slice(0, 7) && modoMese(dati, mese, meseInizio) === 'calendario',
      storico,
      tariffe: tariffe.map((t) => ({ progettoId: t.progettoId, dalMese: t.dalMese, alMese: t.alMese, tariffaCent: t.tariffaCent })),
      progetti,
    });
  });

  /**
   * Ore scritte nella griglia del timesheet (12/12/2026 sera, «le ore devo inserirle nei progetti e si devono
   * scalare dal computo totale»): ore per progetto e giorno di un mese gestito da Copilota, analizzate come
   * l'import (servizi/timesheet-import.ts#analizzaOreGriglia, con il massimo del giorno = riga PRES) e salvate in
   * una transazione, fasce con origine INTERFACCIA. Con anche un solo errore non si salva nulla: 400 col primo
   * messaggio e `campi` = l'errore di ogni cella, con le chiavi delle celle dell'interfaccia («P<progettoId>.<data>»,
   * «F.<data>» per Ferie e permessi). Ferie e permessi diventano assenze approvate da chi salva
   * (servizi/timesheet-assenze.ts); `assenze` nella risposta = giorni cambiati.
   */
  router.put('/:id/ore', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const input = schemaOreGriglia.parse(req.body);
    const analisi = await analizzaOreGriglia(prisma, id, input, oggi());
    if (!analisi) throw nonTrovato('Dipendente');
    const { esito, piano } = analisi;
    if (esito.errori.length) {
      const altri = esito.errori.length - 1;
      const campi = Object.keys(esito.erroriCelle).length ? esito.erroriCelle : undefined;
      throw richiestaNonValida(altri ? `${esito.errori[0]} (e ${altri === 1 ? 'un altro errore' : `altri ${altri} errori`}: celle in rosso). Non è stato salvato nulla` : `${esito.errori[0]}. Non è stato salvato nulla`, campi);
    }
    // Malattia e infortunio (12/12/2026 sera, risposta 1c): solo con la password di chi salva. Senza, 428 con i giorni
    // e i periodi nuovi, che l'interfaccia mostra nella finestra della password (col protocollo facoltativo, 2a).
    const conferma = confermaSanitarie(esito.assenze, piano.assenze);
    if (conferma) {
      await convalida(req, input.convalida?.password, await cosaConvalidi(id, conferma, `Timesheet ${input.mese}`), { conferma });
      applicaProtocolli(piano.assenze, input.convalida?.protocolli ?? {});
    }
    const salvati = await salvaImportTimesheet(prisma, id, piano, req.utente!.username, 'INTERFACCIA', req.utente!.id);
    for (const fileId of salvati.fileDaTogliere) await eliminaFile(prisma, cartella, fileId);
    res.json({ celle: esito.ore.length, assenze: esito.assenze.length, fasceNuove: salvati.fasceNuove, fasceTolte: salvati.fasceTolte });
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
   * Dal 12/12/2026 sera nei giorni che cambiano: niente ore nei festivi e fuori rapporto (sabato e domenica li ferma
   * lo schema) e progetti + assenze del giorno non oltre le ore giornaliere da contratto (erroriGiorniMeseAMano);
   * la griglia già non lo lascia scrivere, qui si ricontrolla. 400 con le celle da segnare («righe.<i>.minuti.<data>»).
   */
  router.put('/:id/storico/:mese', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const mese = meseDa(req.params.mese, oggi());
    if (mese > oggi().slice(0, 7)) throw richiestaNonValida('Si inseriscono a mano solo i mesi passati o quello in corso');
    const dati = schemaMeseStorico(mese).parse(req.body);
    const { dati: datiTs } = await carica(id);
    await controllaMesiAperti(prisma, [`${mese}-01`]);
    const giorniSbagliati = erroriGiorniMeseAMano(datiTs, dati.righe, datiTs.storico.get(mese) ?? null);
    if (giorniSbagliati.length) {
      const campi = Object.fromEntries(giorniSbagliati.flatMap((e) => e.righe.map((i) => [`righe.${i}.minuti.${e.data}`, e.messaggio])));
      const altri = giorniSbagliati.length - 1;
      throw richiestaNonValida(`${giorniSbagliati[0].messaggio}${altri ? ` (e ${altri === 1 ? 'un altro giorno' : `altri ${altri} giorni`}: celle in rosso)` : ''}. Non è stato salvato nulla`, campi);
    }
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

  /** Maschera di import da un mese a un altro (risposta 2a); senza `a` un mese solo, senza `da` il mese di oggi. */
  router.get('/:id/maschera', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const da = meseDa(req.query.da, oggi());
    const a = req.query.a === undefined || req.query.a === '' ? da : meseDa(req.query.a, oggi());
    if (a < da) throw richiestaNonValida('Il mese finale viene prima di quello iniziale');
    if (a > oggi().slice(0, 7)) throw richiestaNonValida('La maschera arriva al massimo al mese in corso: i mesi futuri non hanno ancora dati');
    const mesi = mesiFra(da, a);
    if (mesi.length > MAX_MESI_MASCHERA) throw richiestaNonValida(`Al massimo ${MAX_MESI_MASCHERA} mesi per file: dividi il periodo in più maschere`);
    const { dipendente, dati } = await carica(id);
    const [progetti, chiusi, meseInizio] = await Promise.all([
      prisma.progetto.findMany(),
      prisma.meseChiuso.findMany({ where: { mese: { in: mesi } }, select: { mese: true } }),
      meseInizioCopilota(prisma, oggi()),
    ]);
    const libro = creaMaschera({ dip: dipendente, dati, mesi, meseInizio, chiusi: new Set(chiusi.map((c) => c.mese)), progetti, oggi: oggi() });
    await inviaExcel(res, libro, `Copilota - maschera timesheet ${dipendente.cognome} ${dipendente.nome} ${da === a ? da : `${da} ${a}`}.xlsx`);
  });

  // Import: il file viaggia due volte (anteprima e conferma) come in /api/importa, niente stato sul server.
  const corpoFile = express.raw({ type: 'application/octet-stream', limit: '10mb' });
  const fileDaRichiesta = (corpo: unknown): Buffer => {
    if (!Buffer.isBuffer(corpo) || corpo.length === 0) throw richiestaNonValida('Nessun file ricevuto');
    return corpo;
  };

  router.post('/:id/importa/anteprima', richiediAdmin, corpoFile, async (req, res) => {
    const analisi = await analizzaImportTimesheet(prisma, idDaParametro(req.params.id)!, fileDaRichiesta(req.body), oggi());
    if (!analisi) throw nonTrovato('Dipendente');
    res.json(analisi.esito);
  });

  router.post('/:id/importa/conferma', richiediAdmin, corpoFile, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const analisi = await analizzaImportTimesheet(prisma, id, fileDaRichiesta(req.body), oggi());
    if (!analisi) throw nonTrovato('Dipendente');
    if (!analisi.esito.importabile) {
      // 400 con l'anteprima aggiornata: qualcosa è cambiato fra anteprima e conferma, o il file ha errori
      res.status(400).json({ errore: analisi.esito.erroreFile ?? 'Il file contiene errori: non è stato salvato nulla', ...analisi.esito });
      return;
    }
    // Malattia e infortunio del file (12/12/2026 sera, risposta 3a): password di chi importa e protocolli nell'intestazione
    // X-Convalida-Hr, perché il corpo è il file. Senza, 428 con i periodi da convalidare.
    const conferma = analisi.esito.conferma;
    if (conferma) {
      const intestazione = req.get('x-convalida-hr');
      let letta: unknown = {};
      try {
        letta = intestazione ? JSON.parse(decodeURIComponent(intestazione)) : {};
      } catch {
        throw richiestaNonValida('Convalida non leggibile: riprova');
      }
      const conv = schemaConvalidaHr.parse(letta);
      await convalida(req, conv.password, await cosaConvalidi(id, conferma, 'Import timesheet'), { conferma });
      applicaProtocolli(analisi.piano.assenze, conv.protocolli);
    }
    try {
      // Ferie e permessi del file (mesi gestiti da Copilota, dal 12/12/2026 sera) diventano assenze approvate da chi
      // importa, come dalla griglia; gli allegati delle assenze sparite si cancellano dopo la transazione.
      const salvati = await salvaImportTimesheet(prisma, id, analisi.piano, req.utente!.username, 'IMPORT_EXCEL', req.utente!.id);
      const { fileDaTogliere, ...totali } = salvati;
      for (const fileId of fileDaTogliere) await eliminaFile(prisma, cartella, fileId);
      res.json(totali); // presenze, fasce, mesi a mano, tariffe e giorni di ferie/permesso salvati
    } catch (e) {
      if (e instanceof ErroreHttp) throw e; // mese chiuso nel frattempo (409)
      console.error('[logbook] import timesheet fallito:', e);
      throw new ErroreHttp(500, 'Import non riuscito: non è stato salvato nulla');
    }
  });

  return router;
}
