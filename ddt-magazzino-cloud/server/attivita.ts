/**
 * Registro attività unico per DDT e Magazzino: chi (account), da dove (IP), cosa, su quale commessa.
 * Lo leggono il pannello amministratore del DDT e la vista Amministrazione del Magazzino.
 */
import type { Request } from 'express';
import type { Db } from './db/index';
import { ipDi } from './sicurezza/accesso';

export interface Voce {
  programma?: 'ddt' | 'magazzino' | 'accesso';
  azione: string;
  oggetto?: string | null;
  oggettoId?: number | null;
  descrizione?: string;
  commessa?: string | null;
  /** Se manca: l'account della richiesta. */
  utente?: string;
}

export async function registra(d: Db, req: Request | null, v: Voce): Promise<void> {
  await d.esegui(
    `INSERT INTO attivita (programma, utente, ip, azione, oggetto, oggetto_id, commessa, descrizione)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      v.programma || 'ddt',
      (v.utente ?? req?.utente?.username ?? '').slice(0, 80) || null,
      req ? ipDi(req) : null,
      v.azione.slice(0, 60),
      v.oggetto ?? null,
      v.oggettoId ?? null,
      v.commessa ?? req?.commessa ?? null,
      (v.descrizione || '').slice(0, 300),
    ]
  );
}
