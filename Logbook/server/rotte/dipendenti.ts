// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/dipendenti: anagrafica dei dipendenti e loro account di accesso.
 *
 * Lettura: l'admin vede tutti (con costi orari e account), il dipendente solo la
 * propria scheda e senza costi (dati riservati a HR).
 * Scrittura: solo admin. Non esiste la cancellazione: un dipendente che lascia
 * l'azienda si "disattiva" (stato CESSATO + data), così le sue ore restano nei report.
 *
 * Validazione: comune/schemi.ts (schemaDipendente, schemaAccount), la stessa usata dai
 * moduli dell'interfaccia. Matricola e codice fiscale unici → 409 con l'errore sul campo.
 *
 * Giorno 26 (24/11/2026, risposte 1a 2a 3a 4a):
 * - la matricola è SIGLA-NUMERO del contratto (comune/matricola.ts) e il NUMERO è unico fra
 *   tutti, qualunque sia la sigla (IND-0004 e DET-0004 non possono convivere);
 * - GET /prossima-matricola?tipoContratto=… propone il prossimo numero libero (HR può
 *   correggerlo);
 * - GET /mansioni è l'elenco delle mansioni proposte; una mansione nuova scritta in una
 *   scheda viene aggiunta all'elenco al salvataggio, e una già presente con altre maiuscole
 *   prende la grafia dell'elenco (niente doppioni "Operaio" / "operaio").
 *
 * Paghe orarie per periodo (30/11/2026, comune/paghe.ts): la scheda le manda in `paghe` e il server
 * le sostituisce tutte insieme alla scheda, nella stessa transazione. I campi costoOrario*Cent
 * diventano la copia della paga del mese in corso (servizi/paghe.ts, copiaPagaInCorso). Come i costi,
 * le paghe le vede solo HR.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Dipendente, PrismaClient } from '../../generated/prisma/client';
import { isDataAmmessa, isDataValida, MESSAGGIO_DATA_MINIMA, oggiIso } from '../../comune/date';
import { componiMatricola, numeroMatricola, prossimoNumero } from '../../comune/matricola';
import { schemaAccount, schemaDipendente, TIPI_CONTRATTO, type DatiDipendente } from '../../comune/schemi';
import { CREDENZIALI_DEMO } from '../../prisma/seed';
import { controllaPasswordNuova, creaImpronta, verificaPassword } from '../auth/password';
import { ErroreHttp, nonTrovato, richiestaNonValida } from '../errori';
import { dipendenteAmmesso, idDaParametro, isAdmin, richiediAdmin } from '../middleware';
import { copiaPagaInCorso } from '../servizi/paghe';

type DipendenteConAccount = Dipendente & {
  utente?: { id: number; username: string; attivo: boolean; ruolo: 'ADMIN' | 'DIPENDENTE' } | null;
  paghe?: unknown[];
};

/** Toglie i campi riservati a HR quando chi legge non è admin. */
function vistaDipendente(d: DipendenteConAccount, admin: boolean) {
  if (admin) return d;
  const { costoOrarioNettoCent: _n, costoOrarioLordoCent: _l, utente: _u, paghe: _p, ...resto } = d;
  return resto;
}

// passwordDaCambiare: HR vede se il dipendente ha ancora la password provvisoria (Giorno 24).
const selezioneAccount = { select: { id: true, username: true, attivo: true, ruolo: true, passwordDaCambiare: true } } as const;
// Periodi di paga in ordine di inizio, senza i campi tecnici (30/11/2026).
const selezionePaghe = { orderBy: { dalMese: 'asc' }, select: { dalMese: true, alMese: true, lordoCent: true, nettoCent: true } } as const;

/**
 * true se l'impronta è quella di una password pubblicata con i dati di esempio (README e
 * prisma/seed.ts: dipendenti e "admin" di prova). Due verifiche scrypt: si chiama solo quando
 * un account spento viene riacceso senza una password nuova.
 */
async function passwordPubblica(impronta: string): Promise<boolean> {
  for (const pubblica of [CREDENZIALI_DEMO.passwordDipendenti, CREDENZIALI_DEMO.admin.password]) {
    if (await verificaPassword(pubblica, impronta)) return true;
  }
  return false;
}

/** `sbloccaAccessi`: toglie i blocchi di accesso di un nome utente quando HR gli dà una password nuova (app.ts). */
export function rotteDipendenti(prisma: PrismaClient, proprietario?: string | string[], oggi: () => string = oggiIso, sbloccaAccessi?: (nomeUtente: string) => Promise<void>) {
  const router = Router();
  // dal 30/11/2026 i proprietari possono essere più d'uno (LOGBOOK_PROPRIETARIO a elenco)
  const proprietari = new Set((Array.isArray(proprietario) ? proprietario : [proprietario]).filter((p): p is string => !!p));

  /**
   * L'account del proprietario di Copilota (LOGBOOK_PROPRIETARIO, vedi rotte/proprietario.ts)
   * lo tocca solo lui (verifica di sicurezza del Giorno 33). Se fosse collegato a una scheda
   * dipendente, un altro amministratore potrebbe reimpostargli la password o disattivarlo
   * da qui, e nessun altro nome utente può diventare quello del proprietario.
   * Con più proprietari: gli account dei proprietari li tocca solo un proprietario.
   */
  function proteggiProprietario(req: Request, username: string | undefined | null, nuovoUsername?: string) {
    if (!proprietari.size || proprietari.has(req.utente?.username ?? '')) return;
    if (proprietari.has(username ?? '') || proprietari.has(nuovoUsername ?? '')) {
      throw new ErroreHttp(403, "L'account del proprietario di Copilota lo può modificare solo il proprietario");
    }
  }

  /**
   * Account degli altri amministratori (revisione di sicurezza del 10/12/2026): password, nome
   * utente, email della scheda (dove arriva il loro codice di accesso, rotte/auth.ts) e
   * cessazione li cambia solo un proprietario. Prima un amministratore qualsiasi poteva
   * reimpostare la password di un collega amministratore e mettere la propria email nella sua
   * scheda: entrava come lui, con i suoi permessi (es. import massivo), e il registro attività
   * scriveva le azioni a nome dell'altro. Ognuno resta libero di modificare il proprio account.
   * Senza proprietari configurati (vecchie installazioni) vale la regola di prima.
   */
  function proteggiAmministratore(req: Request, utente: { id: number; ruolo: string } | null | undefined) {
    if (!proprietari.size || proprietari.has(req.utente?.username ?? '')) return;
    if (utente?.ruolo === 'ADMIN' && utente.id !== req.utente?.id) {
      throw new ErroreHttp(403, "L'account di un altro amministratore lo può modificare solo un proprietario di Copilota");
    }
  }

  /**
   * 409 se il numero di matricola o il codice fiscale sono già di un altro dipendente. Il
   * numero conta da solo (Giorno 26): DET-0004 è "già usata" se esiste IND-0004.
   */
  async function controllaUnicita(dati: DatiDipendente, escludiId?: number) {
    const altri = await prisma.dipendente.findMany({
      where: escludiId ? { NOT: { id: escludiId } } : {},
      select: { matricola: true, codiceFiscale: true, nome: true, cognome: true },
    });
    const numero = numeroMatricola(dati.matricola);
    const campi: Record<string, string> = {};
    for (const a of altri) {
      if (a.matricola === dati.matricola || (numero !== null && numeroMatricola(a.matricola) === numero)) {
        campi.matricola = `Numero di matricola già usato da ${a.cognome} ${a.nome} (${a.matricola})`;
      }
      // due schede senza codice fiscale (null) non sono un doppione
      if (dati.codiceFiscale && a.codiceFiscale === dati.codiceFiscale) campi.codiceFiscale = `Codice fiscale già registrato per ${a.cognome} ${a.nome}`;
    }
    if (Object.keys(campi).length) throw new ErroreHttp(409, 'Dati già presenti in un\'altra scheda', campi);
  }

  /**
   * Mansione della scheda → grafia dell'elenco: se c'è già (anche con altre maiuscole) si usa
   * quella, altrimenti la si aggiunge all'elenco (risposta 4a). Restituisce i dati da salvare.
   */
  async function conMansioneDellElenco(dati: DatiDipendente): Promise<DatiDipendente> {
    if (!dati.mansione) return dati;
    const elenco = await prisma.mansione.findMany();
    const uguale = elenco.find((m) => m.nome.toLocaleLowerCase('it') === dati.mansione!.toLocaleLowerCase('it'));
    if (uguale) return { ...dati, mansione: uguale.nome };
    await prisma.mansione.create({ data: { nome: dati.mansione } });
    return dati;
  }

  /** Prossima matricola libera per il contratto scelto (risposta 2a): la propone il modulo. */
  router.get('/prossima-matricola', richiediAdmin, async (req, res) => {
    const { tipoContratto } = z.object({ tipoContratto: z.enum(TIPI_CONTRATTO) }).parse(req.query);
    const matricole = (await prisma.dipendente.findMany({ select: { matricola: true } })).map((d) => d.matricola);
    res.json({ matricola: componiMatricola(tipoContratto, prossimoNumero(matricole)) });
  });

  /** Elenco delle mansioni proposte nella scheda (risposta 4a), in ordine alfabetico. */
  router.get('/mansioni', richiediAdmin, async (_req, res) => {
    const elenco = await prisma.mansione.findMany({ select: { nome: true } });
    res.json(elenco.map((m) => m.nome).sort((a, b) => a.localeCompare(b, 'it')));
  });

  router.get('/', async (req, res) => {
    const soloId = dipendenteAmmesso(req);
    const elenco = await prisma.dipendente.findMany({
      where: soloId ? { id: soloId } : {},
      include: { utente: selezioneAccount, paghe: selezionePaghe },
      orderBy: [{ cognome: 'asc' }, { nome: 'asc' }],
    });
    res.json(elenco.map((d) => vistaDipendente(d, isAdmin(req))));
  });

  router.get('/:id', async (req, res) => {
    const id = dipendenteAmmesso(req, idDaParametro(req.params.id))!;
    const d = await prisma.dipendente.findUnique({ where: { id }, include: { utente: selezioneAccount, paghe: selezionePaghe } });
    if (!d) throw nonTrovato('Dipendente');
    res.json(vistaDipendente(d, isAdmin(req)));
  });

  /**
   * Dati da scrivere nella tabella Dipendente: senza `paghe` (vanno nella loro tabella) e, se le paghe
   * arrivano, con la copia della paga in corso nei campi costoOrario*Cent.
   */
  function datiScheda(dati: DatiDipendente) {
    const { paghe, ...scheda } = dati;
    return paghe === undefined ? scheda : { ...scheda, ...copiaPagaInCorso(paghe, oggi()) };
  }

  router.post('/', richiediAdmin, async (req, res) => {
    const dati = schemaDipendente.parse(req.body);
    await controllaUnicita(dati);
    const conMansione = await conMansioneDellElenco(dati);
    const creato = await prisma.dipendente.create({
      data: { ...datiScheda(conMansione), ...(dati.paghe?.length ? { paghe: { create: dati.paghe } } : {}) },
      include: { paghe: selezionePaghe },
    });
    res.status(201).json(creato);
  });

  router.put('/:id', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const esistente = await prisma.dipendente.findUnique({ where: { id } });
    if (!esistente) throw nonTrovato('Dipendente');
    const letti = schemaDipendente.parse(req.body);
    const collegato = await prisma.utente.findUnique({ where: { dipendenteId: id } });
    // Cessare la scheda disattiva l'account: se è quello del proprietario lo può fare solo lui
    // (26/11/2026: questa strada non era protetta come /disattiva e /account).
    if (letti.stato === 'CESSATO') proteggiProprietario(req, collegato?.username);
    // Email (riceve il codice di accesso) o cessazione della scheda di un altro amministratore:
    // solo un proprietario (10/12/2026). Il resto dell'anagrafica resta modificabile da HR.
    if (letti.stato === 'CESSATO' || (letti.email ?? null) !== (esistente.email ?? null)) proteggiAmministratore(req, collegato);
    await controllaUnicita(letti, id);
    // Mansione aggiunta all'elenco solo dopo i controlli: una scheda rifiutata non lascia tracce.
    const dati = await conMansioneDellElenco(letti);
    const aggiornato = await prisma.$transaction(async (tx) => {
      // paghe arrivate: sostituiscono tutte quelle salvate (la scheda le manda sempre tutte)
      if (dati.paghe !== undefined) {
        await tx.pagaOraria.deleteMany({ where: { dipendenteId: id } });
        if (dati.paghe.length) await tx.pagaOraria.createMany({ data: dati.paghe.map((p) => ({ ...p, dipendenteId: id })) });
      }
      const d = await tx.dipendente.update({ where: { id }, data: datiScheda(dati), include: { paghe: selezionePaghe } });
      // Un dipendente cessato non deve più poter entrare: si disattiva l'account e si
      // chiudono le sessioni aperte. Riattivarlo non riapre l'account da solo (scelta HR).
      if (dati.stato === 'CESSATO') await disattivaAccount(tx, id);
      return d;
    });
    res.json(aggiornato);
  });

  /** Disattivazione rapida dalla tabella: stato CESSATO alla data indicata (default oggi). */
  router.post('/:id/disattiva', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const { dataCessazione = oggiIso() } = z.object({ dataCessazione: z.string().optional() }).parse(req.body ?? {});
    if (!isDataValida(dataCessazione)) throw richiestaNonValida('Data di cessazione non valida', { dataCessazione: 'Data non valida' });
    if (!isDataAmmessa(dataCessazione)) throw richiestaNonValida(MESSAGGIO_DATA_MINIMA, { dataCessazione: MESSAGGIO_DATA_MINIMA });
    const d = await prisma.dipendente.findUnique({ where: { id } });
    if (!d) throw nonTrovato('Dipendente');
    const collegato = await prisma.utente.findUnique({ where: { dipendenteId: id } });
    proteggiProprietario(req, collegato?.username);
    proteggiAmministratore(req, collegato);
    if (dataCessazione < d.dataAssunzione) {
      throw richiestaNonValida("La cessazione non può precedere l'assunzione", { dataCessazione: "Prima dell'assunzione" });
    }
    const aggiornato = await prisma.$transaction(async (tx) => {
      const r = await tx.dipendente.update({ where: { id }, data: { stato: 'CESSATO', dataCessazione } });
      await disattivaAccount(tx, id);
      return r;
    });
    res.json(aggiornato);
  });

  /** Riattivazione: torna ATTIVO e la data di cessazione si svuota. */
  router.post('/:id/riattiva', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    if (!(await prisma.dipendente.findUnique({ where: { id } }))) throw nonTrovato('Dipendente');
    res.json(await prisma.dipendente.update({ where: { id }, data: { stato: 'ATTIVO', dataCessazione: null } }));
  });

  /**
   * Crea o modifica l'account di accesso del dipendente (ruolo DIPENDENTE).
   * Alla creazione la password è obbligatoria; in modifica, se presente, la reimposta
   * e chiude le sessioni aperte. Disattivare l'account chiude le sessioni.
   */
  router.put('/:id/account', richiediAdmin, async (req: Request, res) => {
    const id = idDaParametro(req.params.id)!;
    const dati = schemaAccount.parse(req.body);
    const dipendente = await prisma.dipendente.findUnique({ where: { id }, include: { utente: true } });
    if (!dipendente) throw nonTrovato('Dipendente');
    proteggiProprietario(req, dipendente.utente?.username, dati.username);
    proteggiAmministratore(req, dipendente.utente);
    const omonimo = await prisma.utente.findUnique({ where: { username: dati.username } });
    if (omonimo && omonimo.id !== dipendente.utente?.id) {
      throw new ErroreHttp(409, 'Nome utente già in uso', { username: 'Nome utente già in uso' });
    }
    const password = dati.password?.trim() ? dati.password : undefined;
    if (password) {
      const debolezza = controllaPasswordNuova(password, dipendente.utente?.ruolo ?? 'DIPENDENTE');
      if (debolezza) throw richiestaNonValida(debolezza, { password: debolezza });
    } else if (!dipendente.utente) {
      throw richiestaNonValida('Indica una password per il nuovo account', { password: 'Obbligatoria per un nuovo account' });
    } else if (!dipendente.utente.attivo && dati.attivo && (await passwordPubblica(dipendente.utente.passwordHash))) {
      // Riaccensione con la password dei dati di esempio (10/12/2026). Su Vercel gli account di
      // esempio nascono spenti perché la loro password è scritta nel README (rotte/proprietario.ts):
      // riaccenderli senza una password nuova li rimetteva in mano a chiunque l'avesse letta.
      const messaggio = 'Questo account ha ancora la password dei dati di esempio, che è pubblica: per riattivarlo scrivi una password nuova';
      throw richiestaNonValida(messaggio, { password: 'Obbligatoria: la password attuale è pubblica' });
    }
    if (dati.attivo && dipendente.stato === 'CESSATO') {
      throw richiestaNonValida('Un dipendente cessato non può avere un account attivo', { attivo: 'Riattiva prima il dipendente' });
    }

    const impronta = password ? await creaImpronta(password) : undefined;
    // La password che HR comunica al dipendente è provvisoria: al primo accesso Copilota
    // chiede di cambiarla (Giorno 24, risposta 1a), così la conosce solo il dipendente.
    const account = dipendente.utente
      ? await prisma.utente.update({
          where: { id: dipendente.utente.id },
          data: { username: dati.username, attivo: dati.attivo, ...(impronta ? { passwordHash: impronta, passwordDaCambiare: true } : {}) },
          select: selezioneAccount.select,
        })
      : await prisma.utente.create({
          data: { username: dati.username, passwordHash: impronta!, passwordDaCambiare: true, ruolo: 'DIPENDENTE', attivo: dati.attivo, dipendenteId: id },
          select: selezioneAccount.select,
        });
    if (impronta || !dati.attivo) await prisma.sessione.deleteMany({ where: { utenteId: account.id } });
    // Password reimpostata: i PC fidati si dimenticano (Giorno 34, codice via email).
    if (impronta) await prisma.dispositivoFidato.deleteMany({ where: { utenteId: account.id } });
    // 15/12/2026: con la password nuova spariscono anche i blocchi per troppi tentativi sbagliati (nome di prima e
    // di adesso), altrimenti il dipendente resta fuori anche con la password giusta e HR non ha modo di sbloccarlo.
    if (impronta && sbloccaAccessi) {
      await sbloccaAccessi(dati.username);
      if (dipendente.utente && dipendente.utente.username !== dati.username) await sbloccaAccessi(dipendente.utente.username);
    }
    res.json(account);
  });

  return router;
}

/** Disattiva l'account collegato al dipendente (se c'è) e ne chiude le sessioni. */
async function disattivaAccount(tx: Pick<PrismaClient, 'utente' | 'sessione'>, dipendenteId: number) {
  const account = await tx.utente.findUnique({ where: { dipendenteId } });
  if (!account) return;
  await tx.utente.update({ where: { id: account.id }, data: { attivo: false } });
  await tx.sessione.deleteMany({ where: { utenteId: account.id } });
}
