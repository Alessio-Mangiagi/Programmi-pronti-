/**
 * Dal DDT al Magazzino (porting di importa_ddt.importa_righe): appena un DDT è salvato, ogni sua riga
 * diventa un carico nel cantiere della commessa. Nella versione cloud DDT e Magazzino stanno nello stesso
 * database: niente cartelle da rileggere né chiamate fra programmi, il carico avviene nella stessa
 * transazione del salvataggio.
 *
 *  - chiave_import = "<commessa>/<export>": se lo stesso DDT si risalva, le sue righe si sostituiscono;
 *  - chiave_riga   = chiave_import + piva + n. DDT + indice: la stessa riga non entra due volte;
 *  - articoli e cantieri che non esistono si creano (cantiere "Cantiere <commessa>").
 */
import type { Db } from '../db/index';
import { dataIso, numeroIt } from './aiuti';
import { inserisciConCodice, normalizza } from './codici';
import { UBICAZIONE_DEFAULT } from '../db/schema';

/** Una riga del registro consegne (stessa forma di services/consegne.ts del Lettore DDT). */
export interface RigaConsegna {
  fornitore?: string;
  piva?: string;
  ddt?: string;
  data?: string;
  dataIso?: string;
  materiale?: string;
  quantita?: number | string | null;
  um?: string;
  destinazione?: string;
  targa?: string;
}

export async function ubicazionePer(d: Db, commessa: string, destinazione?: string): Promise<number> {
  const dest = String(destinazione || '').trim();
  if (dest) {
    const r = await d.uno<{ id: number }>('SELECT id FROM ubicazioni WHERE lower(nome) = lower($1)', [dest]);
    if (r) return r.id;
  }
  if (commessa) {
    // più cantieri della stessa commessa (uno a mano e uno dall'importazione): il più vecchio
    const r = await d.uno<{ id: number }>('SELECT id FROM ubicazioni WHERE commessa = $1 ORDER BY id LIMIT 1', [commessa]);
    if (r) return r.id;
    const nome = `Cantiere ${commessa}`;
    const omonima = await d.uno<{ id: number }>('SELECT id FROM ubicazioni WHERE lower(nome) = lower($1)', [nome]);
    if (omonima) {
      await d.esegui('UPDATE ubicazioni SET commessa = $1 WHERE id = $2', [commessa, omonima.id]);
      return omonima.id;
    }
    const indirizzo = await d.valore<string>('SELECT indirizzo FROM commesse WHERE codice = $1', [commessa]);
    return inserisciConCodice(d, 'ubicazioni', 'UBI', async (codice) => {
      const r2 = await d.uno<{ id: number }>(
        `INSERT INTO ubicazioni (codice, nome, tipo, commessa, indirizzo, note) VALUES ($1, $2, 'cantiere', $3, $4, 'Creata dal salvataggio di un DDT') RETURNING id`,
        [codice, nome, commessa, indirizzo || null]
      );
      return r2!.id;
    });
  }
  const r = await d.uno<{ id: number }>('SELECT id FROM ubicazioni WHERE nome = $1', [UBICAZIONE_DEFAULT]);
  return r!.id;
}

export async function articoloPer(d: Db, descrizione: string, um?: string, fornitore?: string): Promise<number> {
  const norm = normalizza(descrizione);
  const unita = String(um || 'pz').trim() || 'pz';
  const r = await d.uno<{ id: number }>('SELECT id FROM articoli WHERE descrizione_norm = $1 AND um = $2', [norm, unita]);
  if (r) return r.id;
  return inserisciConCodice(d, 'articoli', 'MAG', async (codice) => {
    const r2 = await d.uno<{ id: number }>(
      `INSERT INTO articoli (codice, descrizione, descrizione_norm, um, fornitore, note)
       VALUES ($1, $2, $3, $4, $5, 'Creato dal salvataggio di un DDT') RETURNING id`,
      [codice, descrizione.trim().slice(0, 200), norm, unita.slice(0, 10), fornitore || null]
    );
    return r2!.id;
  });
}

export interface EsitoCarico {
  righe: number;
  nuove: number;
  scartate: number;
  ubicazione: string | null;
  messaggio: string;
}

/**
 * Sostituisce i carichi dell'export con le righe date (dentro la transazione di chi chiama).
 * `utente` = chi ha salvato il DDT: il carico resta a suo nome.
 */
export async function caricaRighe(d: Db, righe: RigaConsegna[], commessa: string, nomeExport: string, utente: string): Promise<EsitoCarico> {
  const chiaveImport = `${commessa}/${nomeExport}`;
  const presenti = new Set(
    (await d.q<{ chiave_riga: string }>('SELECT chiave_riga FROM movimenti WHERE chiave_import = $1', [chiaveImport])).map((r) => r.chiave_riga)
  );
  await d.esegui('DELETE FROM movimenti WHERE chiave_import = $1', [chiaveImport]);
  let nuove = 0;
  let scartate = 0;
  const ubicazioni = new Set<number>();
  for (const [i, riga] of righe.entries()) {
    const materiale = String(riga.materiale || '').trim();
    const quantita = typeof riga.quantita === 'number' ? riga.quantita : numeroIt(riga.quantita);
    if (!materiale || quantita === null || !(quantita > 0)) {
      scartate++;
      continue;
    }
    const chiaveRiga = `${chiaveImport}#${riga.piva || ''}#${riga.ddt || ''}#${i}`;
    const art = await articoloPer(d, materiale, riga.um, riga.fornitore);
    const ubi = await ubicazionePer(d, commessa, riga.destinazione);
    ubicazioni.add(ubi);
    const data = riga.dataIso || dataIso(riga.data) || null;
    const rif = `DDT ${riga.ddt || '?'}` + (riga.data ? ` del ${riga.data}` : '');
    const note = [riga.targa ? `targa ${riga.targa}` : '', riga.destinazione ? `destinazione ${riga.destinazione}` : ''].filter(Boolean).join(' ') || null;
    await d.esegui(
      `INSERT INTO movimenti (data, tipo, articolo_id, quantita, a_ubicazione_id, riferimento, fornitore, origine, chiave_import, chiave_riga, utente, note)
       VALUES ($1, 'carico', $2, $3, $4, $5, $6, 'ddt', $7, $8, $9, $10)`,
      [data, art, quantita, ubi, rif.slice(0, 120), riga.fornitore || null, chiaveImport, chiaveRiga, utente || null, note]
    );
    if (!presenti.has(chiaveRiga)) nuove++;
  }
  const caricate = righe.length - scartate;
  const nomi = ubicazioni.size
    ? (await d.q<{ nome: string }>('SELECT nome FROM ubicazioni WHERE id = ANY($1)', [[...ubicazioni]])).map((r) => r.nome)
    : [];
  await d.esegui(
    `INSERT INTO importazioni (sorgente, file, chiave, impronta, righe, nuove, esito, dettaglio)
     VALUES ('ddt', $1, $2, $3, $4, $5, 'ok', $6)`,
    [nomeExport, chiaveImport, new Date().toISOString(), righe.length, nuove, scartate ? `${scartate} righe senza materiale o quantità` : null]
  );
  const messaggio = caricate
    ? `Magazzino: ${caricate} ${caricate === 1 ? 'riga caricata' : 'righe caricate'} in ${nomi.join(', ')}` + (scartate ? ` (${scartate} senza materiale o quantità)` : '')
    : righe.length
      ? `Magazzino: nessuna riga caricata (${scartate} senza materiale o quantità leggibile)`
      : '';
  return { righe: righe.length, nuove, scartate, ubicazione: nomi[0] || null, messaggio };
}
