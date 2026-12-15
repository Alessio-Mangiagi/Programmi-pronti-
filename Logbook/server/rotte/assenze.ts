// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/assenze: richieste di ferie, permessi e malattia e decisioni di HR.
 *
 * Flusso: il dipendente crea una richiesta (stato RICHIESTA) → HR la approva, la
 * modifica o la rifiuta (con motivo). Solo le APPROVATE contano come assenza (calendario,
 * blocco delle ore, report); le RIFIUTATE restano nello storico ma non compaiono.
 *
 * Permessi:
 * - dipendente: vede le proprie; crea per sé; modifica o ritira solo finché è RICHIESTA;
 * - HR: vede tutte; può creare per chiunque (anche già APPROVATA, es. malattia comunicata
 *   per telefono), modificare, decidere e cancellare.
 *
 * Allegato (Giorno 22, risposta 3b): facoltativo, caricato prima con POST /api/file e
 * collegato qui per id; sostituirlo o eliminare l'assenza cancella il file vecchio. Il
 * dipendente lo cambia solo finché la richiesta è in attesa (come il resto).
 *
 * Dal 12/12/2026 sera c'è anche l'INFORTUNIO, che vale come la malattia (giornate intere, protocollo, niente note).
 * Controlli: ferie/malattia non si sovrappongono ad altre ferie/malattia non rifiutate;
 * un permesso non cade in un giorno di ferie/malattia; per approvare ferie/malattia non
 * devono esserci ore registrate in quei giorni (prima vanno tolte o spostate).
 * Dal 12/12/2026 sera («blocca anche nella pagina Assenze», regola del timesheet con la risposta 2b,
 * comune/timesheet.ts#incongruenzaOreFerie) il controllo delle ore vale già alla richiesta per ferie e permessi: un
 * giorno di ferie non prende ore lavorate, un permesso con le ore del giorno non passa le ore da contratto.
 *
 * Dal 14/12/2026 (controllo di sicurezza, risposta 1b «password anche lì») malattia e infortunio APPROVATI passano
 * dalla convalida di HR anche qui, come già dal timesheet e alla chiusura del mese (server/auth/convalida.ts): chi è
 * collegato riscrive la SUA password nel campo `password` del corpo. Serve per registrarli già approvati (POST),
 * approvarli o toglierne l'approvazione (POST /:id/decisione), modificarli (PUT) ed eliminarli (DELETE) quando sono
 * approvati. Senza password 428 `{serveConvalida:true}`: l'interfaccia apre la finestra (src/componenti/PasswordHr.tsx)
 * e rimanda la stessa richiesta. Le richieste in attesa e il rifiuto di una richiesta non la chiedono: non creano
 * né cambiano un'assenza sanitaria approvata. La convalida è sempre l'ultimo controllo: gli altri errori (mese
 * chiuso, sovrapposizioni, ore nel periodo) arrivano prima, senza far scrivere la password per niente.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Assenza, PrismaClient } from '../../generated/prisma/client';
import { assenzaSanitaria, periodiSovrapposti, schemaAssenza, schemaDecisione, type DatiAssenza } from '../../comune/assenze';
import { formattaData } from '../../comune/date';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { minutiMassimiGiorno } from '../../comune/registrazioni';
import { ESTENSIONI_ALLEGATO_ASSENZA } from '../../comune/documenti';
import { contaGiorniLavorativi } from '../../comune/riepiloghi';
import type { Convalidatore } from '../auth/convalida';
import { ErroreHttp, nonTrovato, richiestaNonValida, vietato } from '../errori';
import { dipendenteAmmesso, idDaParametro, isAdmin, richiediAdmin } from '../middleware';
import { eliminaFile, fileCollegabile, vistaFile } from '../servizi/archivio-file';
import { dataDaQuery } from './registrazioni';
import type { Avvisi } from '../servizi/avvisi';
import { tieniVivo } from '../vercel';
import { controllaPeriodoAperto } from '../servizi/mesi-chiusi';

const include = {
  dipendente: { select: { nome: true, cognome: true, matricola: true } },
  decisoDa: { select: { username: true } },
  file: true,
} as const;

/** Richieste di assenza in attesa che un dipendente può avere insieme. */
export const MAX_RICHIESTE_IN_ATTESA = 30;

/** Password di HR nel corpo delle richieste che toccano malattia o infortunio approvati (facoltativa: senza, 428). */
const schemaPassword = z.object({ password: z.string().max(200).optional() });

/**
 * `cartella`: dove stanno i file caricati (per cancellare l'allegato sostituito o dell'assenza eliminata).
 * `convalida`: controllo della password di chi è collegato per malattia e infortunio approvati (auth/convalida.ts).
 */
export function rotteAssenze(prisma: PrismaClient, cartella: string, convalida: Convalidatore, avvisi?: Avvisi) {
  const router = Router();

  /**
   * Convalida di HR per un'assenza sanitaria approvata: legge `password` dal corpo e scrive nel registro attività
   * cosa si convalida («Assenze: malattia di Rossi Mario dal … al …: approvata»), mai la password.
   * `azione`: registrata come approvata, approvata, rifiutata, modificata, eliminata.
   */
  async function convalidaSanitaria(req: Request, a: { dipendenteId: number; tipo: string; dataInizio: string; dataFine: string }, azione: string) {
    const { password } = schemaPassword.parse({ password: typeof req.body?.password === 'string' ? req.body.password : undefined });
    const d = await prisma.dipendente.findUnique({ where: { id: a.dipendenteId }, select: { cognome: true, nome: true } });
    const periodo = a.dataInizio === a.dataFine ? `il ${formattaData(a.dataInizio)}` : `dal ${formattaData(a.dataInizio)} al ${formattaData(a.dataFine)}`;
    await convalida(req, password, `Assenze: ${a.tipo === 'INFORTUNIO' ? 'infortunio' : 'malattia'} di ${d ? `${d.cognome} ${d.nome}` : `dipendente ${a.dipendenteId}`} ${periodo}: ${azione}`);
  }

  /** Aggiunge a ogni assenza il numero di giorni lavorativi che copre (festivi e weekend esclusi). */
  async function conGiorni<T extends Assenza & { file?: Parameters<typeof vistaFile>[0] }>(assenze: T[]) {
    if (!assenze.length) return [];
    const da = assenze.reduce((m, a) => (a.dataInizio < m ? a.dataInizio : m), assenze[0].dataInizio);
    const a = assenze.reduce((m, x) => (x.dataFine > m ? x.dataFine : m), assenze[0].dataFine);
    const festivi = new Set((await prisma.festivita.findMany({ where: { data: { gte: da, lte: a } }, select: { data: true } })).map((f) => f.data));
    // Il file si mostra senza dati interni (nome su disco, impronta).
    // Conteggio senza ciclo giorno per giorno: un'assenza lunghissima non blocca il server.
    return assenze.map((x) => ({ ...x, file: vistaFile(x.file), giorniLavorativi: contaGiorniLavorativi(x.dataInizio, x.dataFine, festivi) }));
  }

  /**
   * Allegato di un'assenza: oltre ai controlli comuni (stesso utente, non già usato) solo
   * PDF, .p7m e immagini. Word ed Excel no: i vecchi .doc/.xls possono contenere macro, e il
   * file lo carica il dipendente ma lo apre HR (verifica di sicurezza del Giorno 23).
   */
  async function allegatoAmmesso(fileId: number, utenteId: number) {
    const f = await fileCollegabile(prisma, fileId, utenteId);
    const ext = f.nomeDisco.split('.').pop() ?? '';
    if (!(ESTENSIONI_ALLEGATO_ASSENZA as readonly string[]).includes(ext)) {
      throw new ErroreHttp(415, `Alle assenze si allegano solo PDF, .p7m o immagini (${ESTENSIONI_ALLEGATO_ASSENZA.map((e) => `.${e}`).join(', ')})`, { fileId: 'Formato non ammesso' });
    }
  }

  /** Conflitti con altre assenze non rifiutate dello stesso dipendente. */
  async function controllaSovrapposizioni(dati: DatiAssenza & { dipendenteId: number }, escludiId?: number) {
    const altre = await prisma.assenza.findMany({
      where: {
        dipendenteId: dati.dipendenteId,
        stato: { not: 'RIFIUTATA' },
        dataInizio: { lte: dati.dataFine },
        dataFine: { gte: dati.dataInizio },
        ...(escludiId ? { NOT: { id: escludiId } } : {}),
      },
    });
    const intere = (t: string) => t === 'FERIE' || assenzaSanitaria(t);
    const conflitto = altre.find((x) => periodiSovrapposti(dati, x) && (intere(dati.tipo) || intere(x.tipo)));
    if (conflitto) {
      const periodo = conflitto.dataInizio === conflitto.dataFine ? `il ${formattaData(conflitto.dataInizio)}` : `dal ${formattaData(conflitto.dataInizio)} al ${formattaData(conflitto.dataFine)}`;
      throw new ErroreHttp(409, `Si sovrappone a ${conflitto.tipo.toLowerCase()} già presente ${periodo}`, { dataInizio: 'Periodo già coperto da un\'altra assenza' });
    }
  }

  /**
   * Ore lavorate e assenza (regola del 12/12/2026 sera, risposta 2b):
   * - ferie e malattia: nessuna ora registrata nei giorni coperti (prima vanno tolte o spostate);
   * - permesso: ore registrate nel giorno + permesso non oltre le ore da contratto di quel giorno (ripartizione
   *   lunedì → venerdì della scheda, comune/orario-contratto.ts); senza ore
   *   settimanali in anagrafica il permesso conta come un giorno intero, quindi niente ore.
   * Le rotte lo chiamano per ferie e permessi anche alle richieste, per la malattia solo all'approvazione (può
   * arrivare dopo, col certificato).
   */
  async function controllaOreNelPeriodo(a: { dipendenteId: number; tipo: string; dataInizio: string; dataFine: string; minutiPermesso?: number | null }, escludiId?: number) {
    if (a.tipo === 'PERMESSO') {
      // 15/12/2026: contano anche gli altri permessi non rifiutati dello stesso giorno, e il controllo vale anche
      // senza ore lavorate. Prima due permessi nello stesso giorno (o uno più lungo della giornata da contratto)
      // passavano: 20 ore di permesso approvato su una giornata da 8, con saldi e ore attese sbagliati.
      const [fasce, altri, dip] = await Promise.all([
        prisma.registrazioneOraria.findMany({ where: { dipendenteId: a.dipendenteId, data: a.dataInizio }, select: { oraInizio: true, oraFine: true } }),
        prisma.assenza.findMany({
          where: { dipendenteId: a.dipendenteId, tipo: 'PERMESSO', stato: { not: 'RIFIUTATA' }, dataInizio: a.dataInizio, ...(escludiId ? { NOT: { id: escludiId } } : {}) },
          select: { minutiPermesso: true },
        }),
        prisma.dipendente.findUnique({ where: { id: a.dipendenteId }, select: { oreSettimanali: true, oreGiorni: true } }),
      ]);
      const ore = fasce.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
      const altriPermessi = altri.reduce((s, x) => s + (x.minutiPermesso ?? 0), 0);
      const occupato = ore + altriPermessi;
      // ore da contratto del giorno del permesso (ripartizione lunedì → venerdì, 14/12/2026)
      const massimo = minutiMassimiGiorno(dip, a.dataInizio);
      const permesso = a.minutiPermesso ?? 0;
      if (massimo == null ? occupato > 0 : occupato + permesso > massimo) {
        const resta = massimo == null ? 0 : Math.max(0, massimo - occupato);
        const giaPresente = [ore ? `${formattaOre(ore)} ore lavorate` : '', altriPermessi ? `${formattaOre(altriPermessi)} di altri permessi` : ''].filter(Boolean).join(' e ');
        const perche = massimo == null ? 'senza ore da contratto in anagrafica un permesso vale un giorno intero' : `con il permesso di ${formattaOre(permesso)} si arriva a ${formattaOre(occupato + permesso)}, oltre le ore da contratto (${formattaOre(massimo)})`;
        throw new ErroreHttp(
          409,
          giaPresente
            ? `Il ${formattaData(a.dataInizio)} ci sono già ${giaPresente}: ${perche}. ${resta ? `Il permesso arriva al massimo a ${formattaOre(resta)}: accorcialo${ore ? ' o togli prima delle ore' : ''}` : ore ? 'Togli prima le ore dal calendario o scegli un altro giorno' : 'Scegli un altro giorno'}`
            : `Il permesso di ${formattaOre(permesso)} supera le ore da contratto del ${formattaData(a.dataInizio)} (${formattaOre(massimo ?? 0)}): per tutta la giornata si chiedono le ferie`,
          { minutiPermesso: resta ? `Al massimo ${formattaOre(resta)} quel giorno` : ore ? 'Il giorno ha già le ore da contratto lavorate' : 'Il giorno è già coperto' },
        );
      }
      return;
    }
    const ore = await prisma.registrazioneOraria.findMany({
      where: { dipendenteId: a.dipendenteId, data: { gte: a.dataInizio, lte: a.dataFine } },
      select: { data: true },
      distinct: ['data'],
      orderBy: { data: 'asc' },
    });
    if (ore.length) {
      const giorni = ore.map((o) => formattaData(o.data)).join(', ');
      throw new ErroreHttp(
        409,
        `Ci sono ore lavorate nel periodo (${giorni}): un giorno di ${a.tipo === 'MALATTIA' ? 'malattia' : a.tipo === 'INFORTUNIO' ? 'infortunio' : 'ferie'} non prende ore lavorate. Togli prima le ore dal calendario o cambia le date`,
        { dataInizio: 'Periodo con ore lavorate' },
      );
    }
  }

  /**
   * Controlli del 15/12/2026 sul periodo di un'assenza, uguali a quelli delle ore (servizi/regole-ore.ts):
   * - il dipendente esiste (prima un id inesistente scritto da HR finiva in un errore interno);
   * - il periodo sta dentro il rapporto di lavoro (non prima dell'assunzione, non dopo la cessazione);
   * - copre almeno un giorno lavorativo: un permesso di domenica o ferie solo su sabato, domenica e festivi non
   *   sono assenze, ma consumavano il saldo e abbassavano le ore attese della dashboard.
   */
  async function controllaPeriodoDiLavoro(a: { dipendenteId: number; tipo: string; dataInizio: string; dataFine: string }) {
    const [dip, festivita] = await Promise.all([
      prisma.dipendente.findUnique({ where: { id: a.dipendenteId }, select: { nome: true, cognome: true, dataAssunzione: true, dataCessazione: true } }),
      prisma.festivita.findMany({ where: { data: { gte: a.dataInizio, lte: a.dataFine } }, select: { data: true } }),
    ]);
    if (!dip) throw richiestaNonValida('Dipendente inesistente', { dipendenteId: 'Dipendente inesistente' });
    if (a.dataInizio < dip.dataAssunzione) {
      throw richiestaNonValida(`${dip.nome} ${dip.cognome} è stato assunto il ${formattaData(dip.dataAssunzione)}: l'assenza non può cominciare prima`, { dataInizio: 'Prima dell\'assunzione' });
    }
    if (dip.dataCessazione && a.dataFine > dip.dataCessazione) {
      throw richiestaNonValida(`${dip.nome} ${dip.cognome} è cessato il ${formattaData(dip.dataCessazione)}: l'assenza non può andare oltre`, { dataFine: 'Dopo la cessazione' });
    }
    if (contaGiorniLavorativi(a.dataInizio, a.dataFine, new Set(festivita.map((f) => f.data))) === 0) {
      throw richiestaNonValida(
        a.dataInizio === a.dataFine
          ? `Il ${formattaData(a.dataInizio)} non è un giorno lavorativo (sabato, domenica o festivo): non serve un'assenza`
          : 'Il periodo non contiene giorni lavorativi (solo sabati, domeniche o festivi): non serve un\'assenza',
        { dataInizio: 'Nessun giorno lavorativo nel periodo' },
      );
    }
  }

  /** Assenza esistente, visibile a chi la chiede (403 sulle altrui per i dipendenti). */
  async function caricaVisibile(req: Request) {
    const a = await prisma.assenza.findUnique({ where: { id: idDaParametro(req.params.id)! } });
    if (!a) throw nonTrovato('Assenza');
    dipendenteAmmesso(req, a.dipendenteId);
    return a;
  }

  router.get('/', async (req, res) => {
    const dipendenteId = dipendenteAmmesso(req, idDaParametro(req.query.dipendenteId, 'dipendenteId'));
    const stato = typeof req.query.stato === 'string' && ['RICHIESTA', 'APPROVATA', 'RIFIUTATA'].includes(req.query.stato) ? (req.query.stato as Assenza['stato']) : undefined;
    const da = dataDaQuery(req.query.da, 'da');
    const a = dataDaQuery(req.query.a, 'a');
    const elenco = await prisma.assenza.findMany({
      where: {
        ...(dipendenteId ? { dipendenteId } : {}),
        ...(stato ? { stato } : {}),
        ...(a ? { dataInizio: { lte: a } } : {}),
        ...(da ? { dataFine: { gte: da } } : {}),
      },
      include,
      orderBy: [{ dataInizio: 'desc' }],
    });
    res.json(await conGiorni(elenco));
  });

  /** Una sola assenza, per la sua pagina (Giorno 18): il dipendente solo le proprie (403). */
  router.get('/:id', async (req, res) => {
    const a = await caricaVisibile(req);
    const completa = await prisma.assenza.findUniqueOrThrow({ where: { id: a.id }, include });
    res.json((await conGiorni([completa]))[0]);
  });

  router.post('/', async (req, res) => {
    const dati = schemaAssenza.parse(req.body);
    const admin = isAdmin(req);
    const dipendenteId = dipendenteAmmesso(req, dati.dipendenteId) ?? dati.dipendenteId;
    if (!dipendenteId) throw richiestaNonValida('Scegli il dipendente', { dipendenteId: 'Scegli il dipendente' });
    // HR può registrare direttamente un'assenza già approvata; il dipendente no.
    const { stato: statoRichiesto } = z.object({ stato: z.enum(['RICHIESTA', 'APPROVATA']).optional() }).parse({ stato: req.body?.stato });
    const stato = admin && statoRichiesto === 'APPROVATA' ? 'APPROVATA' : 'RICHIESTA';
    // Tetto alle richieste in attesa di un dipendente (26/11/2026): ogni richiesta manda
    // un'email a HR e può tenere un allegato, quindi senza tetto un account poteva intasare
    // la casella dell'ufficio personale e l'archivio.
    if (!admin && (await prisma.assenza.count({ where: { dipendenteId, stato: 'RICHIESTA' } })) >= MAX_RICHIESTE_IN_ATTESA) {
      throw new ErroreHttp(429, `Hai già ${MAX_RICHIESTE_IN_ATTESA} richieste in attesa: aspetta che HR le decida prima di mandarne altre`);
    }
    const completa = { ...dati, dipendenteId };
    await controllaPeriodoDiLavoro(completa);
    // Giorno 37: un mese chiuso da HR non riceve più assenze, neanche come richiesta.
    await controllaPeriodoAperto(prisma, completa.dataInizio, completa.dataFine);
    await controllaSovrapposizioni(completa);
    // ferie e permessi già alla richiesta (12/12/2026 sera), malattia e infortunio quando sono approvati
    if (stato === 'APPROVATA' || !assenzaSanitaria(completa.tipo)) await controllaOreNelPeriodo(completa);
    if (dati.fileId) await allegatoAmmesso(dati.fileId, req.utente!.id);
    // 14/12/2026: malattia o infortunio registrati già approvati (es. comunicati per telefono) chiedono la password di HR
    if (stato === 'APPROVATA' && assenzaSanitaria(completa.tipo)) await convalidaSanitaria(req, completa, 'registrata come approvata');
    const creata = await prisma.assenza.create({
      data: { ...completa, stato, ...(stato === 'APPROVATA' ? { decisoDaId: req.utente!.id, decisoIl: new Date() } : {}) },
      include,
    });
    // Avviso a HR (26/11/2026) solo per le richieste dei dipendenti: quelle che inserisce HR
    // le conosce già. Parte a risposta inviata: se la posta è lenta il dipendente non aspetta.
    if (!admin && avvisi) tieniVivo(avvisi.nuovaRichiesta(creata));
    res.status(201).json((await conGiorni([creata]))[0]);
  });

  router.put('/:id', async (req, res) => {
    const vecchia = await caricaVisibile(req);
    const admin = isAdmin(req);
    if (!admin && vecchia.stato !== 'RICHIESTA') throw vietato('La richiesta è già stata decisa da HR: per cambiarla rivolgiti a HR');
    const dati = schemaAssenza.parse(req.body);
    const completa = { ...dati, dipendenteId: vecchia.dipendenteId };
    await controllaPeriodoDiLavoro(completa);
    // Giorno 37: né il periodo di prima né quello nuovo possono toccare un mese chiuso.
    await controllaPeriodoAperto(prisma, vecchia.dataInizio, vecchia.dataFine);
    await controllaPeriodoAperto(prisma, completa.dataInizio, completa.dataFine);
    await controllaSovrapposizioni(completa, vecchia.id);
    if (vecchia.stato === 'APPROVATA' || !assenzaSanitaria(completa.tipo)) await controllaOreNelPeriodo(completa, vecchia.id);
    if (dati.fileId && dati.fileId !== vecchia.fileId) await allegatoAmmesso(dati.fileId, req.utente!.id);
    // Nota di HR facoltativa, stesso limite di 500 caratteri della decisione.
    const { noteHr } = z.object({ noteHr: z.string().trim().max(500, 'Nota di HR: massimo 500 caratteri').optional() }).parse({ noteHr: admin && typeof req.body?.noteHr === 'string' ? req.body.noteHr : undefined });
    // 14/12/2026: un'assenza approvata che è, o diventa, malattia o infortunio si modifica solo con la password di HR
    // (date, tipo, protocollo, allegato: tutto ciò che finisce nell'estratto per il consulente paghe).
    if (vecchia.stato === 'APPROVATA' && (assenzaSanitaria(vecchia.tipo) || assenzaSanitaria(completa.tipo))) {
      await convalidaSanitaria(req, assenzaSanitaria(completa.tipo) ? completa : vecchia, 'modificata');
    }
    const aggiornata = await prisma.assenza.update({
      where: { id: vecchia.id },
      data: {
        tipo: completa.tipo, dataInizio: completa.dataInizio, dataFine: completa.dataFine, minutiPermesso: completa.minutiPermesso,
        noteDipendente: completa.noteDipendente, protocolloCertificato: completa.protocolloCertificato, fileId: completa.fileId,
        // HR che modifica una richiesta può lasciare una nota (es. "date spostate d'accordo").
        ...(noteHr !== undefined ? { noteHr: noteHr || null } : {}),
      },
      include,
    });
    // File sostituito o tolto: il vecchio non serve più.
    if (vecchia.fileId && vecchia.fileId !== completa.fileId) await eliminaFile(prisma, cartella, vecchia.fileId);
    res.json((await conGiorni([aggiornata]))[0]);
  });

  /** Decisione di HR: approva o rifiuta (con motivo). Si può anche cambiare idea. */
  router.post('/:id/decisione', richiediAdmin, async (req, res) => {
    const vecchia = await caricaVisibile(req);
    const { stato, noteHr } = schemaDecisione.parse(req.body);
    await controllaPeriodoAperto(prisma, vecchia.dataInizio, vecchia.dataFine);
    if (stato === 'APPROVATA') {
      await controllaPeriodoDiLavoro(vecchia);
      await controllaSovrapposizioni({ ...vecchia, noteDipendente: null }, vecchia.id);
      await controllaOreNelPeriodo(vecchia, vecchia.id);
    }
    // 14/12/2026: approvare malattia o infortunio, o togliere l'approvazione già data, chiede la password di HR.
    // Rifiutare una richiesta ancora in attesa no: non nasce nessuna assenza sanitaria.
    if (assenzaSanitaria(vecchia.tipo) && (stato === 'APPROVATA' || vecchia.stato === 'APPROVATA')) {
      await convalidaSanitaria(req, vecchia, stato === 'APPROVATA' ? 'approvata' : 'rifiutata dopo l\'approvazione');
    }
    const decisa = await prisma.assenza.update({
      where: { id: vecchia.id },
      data: { stato, noteHr: noteHr ?? vecchia.noteHr, decisoDaId: req.utente!.id, decisoIl: new Date() },
      include,
    });
    // Esito al dipendente (26/11/2026), se in anagrafica ha un'email.
    if (avvisi) {
      const destinatario = await prisma.dipendente.findUnique({ where: { id: decisa.dipendenteId }, select: { nome: true, cognome: true, email: true } });
      if (destinatario) tieniVivo(avvisi.esitoRichiesta({ ...decisa, dipendente: destinatario }));
    }
    res.json((await conGiorni([decisa]))[0]);
  });

  router.delete('/:id', async (req, res) => {
    const vecchia = await caricaVisibile(req);
    if (!isAdmin(req) && vecchia.stato !== 'RICHIESTA') throw vietato('Si possono ritirare solo le richieste in attesa');
    await controllaPeriodoAperto(prisma, vecchia.dataInizio, vecchia.dataFine);
    // 14/12/2026: malattia o infortunio approvati si eliminano solo con la password di HR (il corpo del DELETE la porta)
    if (vecchia.stato === 'APPROVATA' && assenzaSanitaria(vecchia.tipo)) await convalidaSanitaria(req, vecchia, 'eliminata');
    await prisma.assenza.delete({ where: { id: vecchia.id } });
    await eliminaFile(prisma, cartella, vecchia.fileId);
    res.json({ ok: true });
  });

  return router;
}
