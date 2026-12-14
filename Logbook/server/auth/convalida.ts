// "><(((º> sabusabu <º)))><"
/**
 * Convalida di HR con la propria password (12/12/2026 sera, richiesta «nei dipendenti malattie e infortuni devono
 * poter essere inseriti dal timesheet ma alla chiusura chiedi la convalida con la password del hr che sta lavorando in
 * quel momento», risposte 1c 2a 3a 4b).
 *
 * Chi è collegato conferma un'operazione delicata riscrivendo la SUA password (non quella di un altro HR): chi passa
 * davanti a un PC lasciato aperto non salva malattie o infortuni e non chiude il mese. La usano:
 * - PUT  /api/timesheet/:id/ore quando cambiano malattia o infortunio (campo `convalida` del corpo, risposta 1c);
 * - POST /api/timesheet/:id/importa/conferma quando il file cambia malattia o infortunio (intestazione
 *   X-Convalida-Hr, risposta 3a);
 * - POST /api/mesi-chiusi, la chiusura del mese (sempre, risposta 1c), e DELETE /api/mesi-chiusi/:mese, la riapertura;
 * - dal 14/12/2026 (controllo di sicurezza, risposta 1b) anche la pagina Assenze e l'import massivo: POST, PUT,
 *   DELETE e POST /:id/decisione di /api/assenze quando toccano malattia o infortunio approvati (campo `password`
 *   del corpo, rotte/assenze.ts) e le conferme di /api/import-massivo con righe di malattia o infortunio (campo
 *   `password` del JSON, rotte/import-massivo.ts).
 * Ogni verifica costa (scrypt) e si può tirare a indovinare: stesso blocco progressivo del cambio password, per
 * utente (chiave «convalida|<id>», servizi/limitatore.ts). L'esito va nel registro attività (OK / NEGATO) con cosa si
 * stava convalidando, mai la password.
 *
 * Errori: 428 senza password (l'interfaccia apre la finestra della password), 400 con `campi.passwordHr` se è
 * sbagliata, 429 dopo troppi tentativi.
 */
import type { Request } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { ErroreHttp, richiestaNonValida } from '../errori';
import type { Limitatore } from '../servizi/limitatore';
import { registra } from '../servizi/registro';
import { verificaPassword } from './password';

/** Messaggio del 428: l'interfaccia lo mostra in testa alla finestra della password. */
export const MESSAGGIO_SERVE_CONVALIDA = 'Per convalidare serve la tua password di HR';

/**
 * 428 Precondition Required con un corpo in più (`dati`): per esempio i periodi di malattia e infortunio da convalidare,
 * che l'interfaccia mostra nella finestra della password. Il gestore degli errori (server/errori.ts) li aggiunge alla
 * risposta accanto a `errore`.
 */
export class ErroreServeConvalida extends ErroreHttp {
  constructor(messaggio: string, dati: Record<string, unknown> = {}) {
    super(428, messaggio, undefined, { ...dati, serveConvalida: true });
  }
}

export type Convalidatore = (req: Request, password: string | undefined, cosa: string, dati?: Record<string, unknown>) => Promise<void>;

/**
 * Crea la funzione che controlla la password di chi è collegato. `cosa` è il testo del registro (es. «Timesheet:
 * malattia e infortunio di Rossi Mario»); `dati` va nel corpo del 428 quando la password manca.
 */
export function creaConvalida(prisma: PrismaClient, limitatore: Limitatore): Convalidatore {
  return async (req, password, cosa, dati = {}) => {
    const utente = req.utente!;
    if (!password) throw new ErroreServeConvalida(MESSAGGIO_SERVE_CONVALIDA, dati);
    const chiave = `convalida|${utente.id}`;
    await limitatore.tentativo(chiave);
    const salvato = await prisma.utente.findUnique({ where: { id: utente.id }, select: { passwordHash: true } });
    if (!salvato || !(await verificaPassword(password, salvato.passwordHash))) {
      void registra(prisma, { utenteId: utente.id, username: utente.username, azione: 'Convalida HR con password', dettaglio: `${cosa}: password sbagliata`, esito: 'NEGATO', ip: req.ip });
      throw richiestaNonValida('La password non è corretta: scrivi la tua password, quella con cui sei entrato in Copilota', { passwordHr: 'Password non corretta' });
    }
    await limitatore.riuscito(chiave);
    void registra(prisma, { utenteId: utente.id, username: utente.username, azione: 'Convalida HR con password', dettaglio: cosa, esito: 'OK', ip: req.ip });
  };
}
