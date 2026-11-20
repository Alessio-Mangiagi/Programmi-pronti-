/**
 * Scadenze e manutenzioni dei mezzi (20/11/2026): revisione, tagliando, assicurazione, bollo, verifiche
 * periodiche. Ogni scadenza ha una data, un limite di ore motore o tutti e due; segnata "fatta", se è
 * ricorrente (ogni N mesi, ogni N ore) si crea da sola la successiva.
 *
 *   GET    /api/scadenze                       aperte di tutti i mezzi + noli in scadenza (plancia)
 *   POST   /api/mezzi/:id/scadenze             { tipo, descrizione, data_scadenza, ore_scadenza, ogni_mesi, ogni_ore }
 *   PUT    /api/scadenze/:id                   stessi campi
 *   POST   /api/scadenze/:id/fatta             { data?, ore?, nota? } → chiusa (e la successiva, se ricorrente)
 *   DELETE /api/scadenze/:id                   solo amministratori (come ogni DELETE del magazzino)
 *   PUT    /api/mezzi/:id/ore                  { ore } contaore del mezzo
 *
 * Stato: "scaduta" se la data è passata o le ore sono raggiunte; "in_scadenza" entro 30 giorni o 50 ore.
 */
import express, { Request, Response } from 'express';
import { db, type Db } from '../db/index';
import { registra } from '../attivita';
import { ApiError, corpo, dataIso, intero, numero, oggiRoma, scelta, testo } from './aiuti';
import { controllaMezzo, visibili } from './limitati';
import { interventoDaScadenza } from './manutenzioni';

const router = express.Router();

export const TIPI = ['revisione', 'tagliando', 'assicurazione', 'bollo', 'verifica', 'altro'] as const;
export const GIORNI_AVVISO = 30;
export const ORE_AVVISO = 50;
const GIORNI_NOLO = 7;

export interface Scadenza {
  id: number;
  mezzo_id: number;
  tipo: string;
  descrizione: string | null;
  data_scadenza: string | null;
  ore_scadenza: number | null;
  ogni_mesi: number | null;
  ogni_ore: number | null;
  fatta_il: Date | null;
  fatta_da: string | null;
  nota_fatta: string | null;
  ore_motore?: number | null;
}

const giorniTra = (da: string, a: string) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(da + 'T00:00:00Z')) / 86_400_000);

/** Data + n mesi (fine mese: 31/01 + 1 mese = 28 o 29/02). */
export function piuMesi(data: string, mesi: number): string {
  const [a, m, g] = data.split('-').map(Number);
  const fine = new Date(Date.UTC(a, m - 1 + mesi + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + mesi, Math.min(g, fine))).toISOString().slice(0, 10);
}

/** Stato, giorni e ore che mancano: il più urgente fra data e ore decide. */
export function statoScadenza(s: Scadenza, oggi = oggiRoma()) {
  const giorni = s.data_scadenza ? giorniTra(oggi, s.data_scadenza) : null;
  const ore = s.ore_scadenza != null && s.ore_motore != null ? Math.round((s.ore_scadenza - s.ore_motore) * 10) / 10 : null;
  let stato: 'scaduta' | 'in_scadenza' | 'ok' = 'ok';
  if ((giorni != null && giorni < 0) || (ore != null && ore <= 0)) stato = 'scaduta';
  else if ((giorni != null && giorni <= GIORNI_AVVISO) || (ore != null && ore <= ORE_AVVISO)) stato = 'in_scadenza';
  return { stato, giorni_mancanti: giorni, ore_mancanti: ore };
}

const ORDINE = { scaduta: 0, in_scadenza: 1, ok: 2 };
const urgenza = (x: { stato: string; giorni_mancanti: number | null; ore_mancanti: number | null }) =>
  ORDINE[x.stato as keyof typeof ORDINE] * 1e6 + Math.min(x.giorni_mancanti ?? 1e5, (x.ore_mancanti ?? 1e5) / 5);

/** Scadenze aperte (dei mezzi attivi, non restituiti), con lo stato; solo quelle da guardare se `soloAvvisi`. */
export async function scadenzeAperte(d: Db, soloAvvisi = false) {
  const righe = await d.q<Scadenza & { codice: string; tipo_mezzo: string; marca: string | null; modello: string | null; targa: string | null; ubicazione_id: number | null }>(
    `SELECT s.*, m.ore_motore, m.codice, m.tipo_mezzo, m.marca, m.modello, m.targa, m.ubicazione_id
     FROM scadenze_mezzi s JOIN mezzi m ON m.id = s.mezzo_id
     WHERE s.fatta_il IS NULL AND m.attivo = 1 AND m.stato <> 'restituito'`
  );
  const oggi = oggiRoma();
  const tutte = righe.map((r) => ({ ...r, ...statoScadenza(r, oggi) })).sort((a, b) => urgenza(a) - urgenza(b));
  return soloAvvisi ? tutte.filter((x) => x.stato !== 'ok') : tutte;
}

/** Noli che finiscono entro 7 giorni (o già finiti e non restituiti): da rinnovare o restituire. */
export async function noliInScadenza(d: Db) {
  const oggi = oggiRoma();
  const righe = await d.q<{ id: number; codice: string; tipo_mezzo: string; marca: string | null; ditta: string | null; nolo_al: string; ubicazione_id: number | null }>(
    `SELECT id, codice, tipo_mezzo, marca, modello, ditta, nolo_al, ubicazione_id FROM mezzi
     WHERE attivo = 1 AND proprieta = 'nolo' AND stato <> 'restituito' AND nolo_al IS NOT NULL AND nolo_al <> ''
     ORDER BY nolo_al`
  );
  return righe
    .map((r) => ({ ...r, giorni_mancanti: giorniTra(oggi, String(r.nolo_al).slice(0, 10)) }))
    .filter((r) => !Number.isNaN(r.giorni_mancanti) && r.giorni_mancanti <= GIORNI_NOLO);
}

export async function scadenzeMezzo(d: Db, mezzoId: number) {
  const aperte = await d.q<Scadenza>(
    `SELECT s.*, m.ore_motore FROM scadenze_mezzi s JOIN mezzi m ON m.id = s.mezzo_id WHERE s.mezzo_id = $1 AND s.fatta_il IS NULL`,
    [mezzoId]
  );
  const fatte = await d.q(`SELECT * FROM scadenze_mezzi WHERE mezzo_id = $1 AND fatta_il IS NOT NULL ORDER BY fatta_il DESC LIMIT 10`, [mezzoId]);
  const oggi = oggiRoma();
  return { aperte: aperte.map((s) => ({ ...s, ...statoScadenza(s, oggi) })).sort((a, b) => urgenza(a) - urgenza(b)), fatte };
}

function dati(b: unknown) {
  const c = corpo(b);
  const data = c.data_scadenza ? dataIso(c.data_scadenza) : '';
  if (c.data_scadenza && !data) throw new ApiError('Data di scadenza non valida');
  const ore = numero(c, 'ore_scadenza');
  if (!data && ore == null) throw new ApiError('Serve una data di scadenza o un limite di ore motore');
  const ogniMesi = intero(c, 'ogni_mesi');
  const ogniOre = numero(c, 'ogni_ore');
  if (ogniMesi != null && (ogniMesi < 1 || ogniMesi > 120)) throw new ApiError('Ripetizione in mesi: da 1 a 120');
  if (ogniOre != null && ogniOre <= 0) throw new ApiError('Ripetizione in ore: maggiore di zero');
  return {
    tipo: scelta(c, 'tipo', TIPI, 'altro'),
    descrizione: testo(c, 'descrizione', false, 200),
    data_scadenza: data || null,
    ore_scadenza: ore,
    ogni_mesi: ogniMesi,
    ogni_ore: ogniOre,
  };
}

const id = (req: Request, nome = 'id') => {
  const n = Number(req.params[nome]);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError('Identificativo non valido');
  return n;
};
const chi = (req: Request) => req.utente!.username;
const reg = (d: Db, req: Request, azione: string, oggettoId: number, descrizione: string) =>
  registra(d, req, { programma: 'magazzino', azione, oggetto: 'mezzo', oggettoId, descrizione });
const etichetta = (s: { tipo: string; descrizione: string | null }) => s.descrizione || s.tipo;

async function mezzoEsiste(d: Db, mezzoId: number): Promise<{ codice: string; ore_motore: number | null }> {
  const m = await d.uno<{ codice: string; ore_motore: number | null }>('SELECT codice, ore_motore FROM mezzi WHERE id = $1', [mezzoId]);
  if (!m) throw new ApiError('Mezzo non trovato', 404);
  return m;
}

router.get('/api/scadenze', async (_req: Request, res: Response) => {
  const d = await db();
  // account limitato: solo i mezzi dei suoi cantieri
  const vis = visibili(res);
  const suoi = <T extends { ubicazione_id: number | null }>(l: T[]) => (vis ? l.filter((x) => x.ubicazione_id != null && vis.includes(Number(x.ubicazione_id))) : l);
  res.json({ scadenze: suoi(await scadenzeAperte(d)), noli: suoi(await noliInScadenza(d)), giorni_avviso: GIORNI_AVVISO, ore_avviso: ORE_AVVISO });
});

router.post('/api/mezzi/:id/scadenze', async (req: Request, res: Response) => {
  const d = await db();
  const mezzoId = id(req);
  const m = await mezzoEsiste(d, mezzoId);
  const s = dati(req.body);
  const r = await d.uno<{ id: number }>(
    `INSERT INTO scadenze_mezzi (mezzo_id, tipo, descrizione, data_scadenza, ore_scadenza, ogni_mesi, ogni_ore, creato_da)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [mezzoId, s.tipo, s.descrizione, s.data_scadenza, s.ore_scadenza, s.ogni_mesi, s.ogni_ore, chi(req)]
  );
  await reg(d, req, 'scadenza', mezzoId, `${m.codice}: nuova scadenza ${etichetta(s)}${s.data_scadenza ? ' al ' + s.data_scadenza : ''}${s.ore_scadenza != null ? ' a ' + s.ore_scadenza + ' ore' : ''}`);
  res.status(201).json({ ok: true, id: r!.id });
});

router.put('/api/scadenze/:id', async (req: Request, res: Response) => {
  const d = await db();
  const s = dati(req.body);
  const r = await d.uno<{ mezzo_id: number }>(
    `UPDATE scadenze_mezzi SET tipo = $2, descrizione = $3, data_scadenza = $4, ore_scadenza = $5, ogni_mesi = $6, ogni_ore = $7
     WHERE id = $1 AND fatta_il IS NULL RETURNING mezzo_id`,
    [id(req), s.tipo, s.descrizione, s.data_scadenza, s.ore_scadenza, s.ogni_mesi, s.ogni_ore]
  );
  if (!r) throw new ApiError('Scadenza non trovata o già fatta', 404);
  await reg(d, req, 'scadenza', r.mezzo_id, `modificata: ${etichetta(s)}`);
  res.json({ ok: true });
});

router.post('/api/scadenze/:id/fatta', async (req: Request, res: Response) => {
  const d = await db();
  const c = corpo(req.body);
  const quando = c.data ? dataIso(c.data) : oggiRoma();
  if (!quando) throw new ApiError('Data non valida');
  const oreFatta = numero(c, 'ore');
  const nota = testo(c, 'nota', false, 300);
  const esito = await d.tx(async (t) => {
    const s = await t.uno<Scadenza>('SELECT * FROM scadenze_mezzi WHERE id = $1 FOR UPDATE', [id(req)]);
    if (!s) throw new ApiError('Scadenza non trovata', 404);
    if (s.fatta_il) throw new ApiError('Scadenza già segnata come fatta', 409);
    await controllaMezzo(t, res, s.mezzo_id);
    const m = await mezzoEsiste(t, s.mezzo_id);
    await t.esegui(`UPDATE scadenze_mezzi SET fatta_il = ($2::date + time '12:00') AT TIME ZONE 'Europe/Rome', fatta_da = $3, nota_fatta = $4 WHERE id = $1`, [
      s.id,
      quando,
      chi(req),
      nota,
    ]);
    // il lavoro fatto entra nel registro degli interventi del mezzo
    await interventoDaScadenza(t, s, quando, oreFatta, nota, chi(req));
    // il contaore letto durante il lavoro aggiorna quello del mezzo, se è più avanti
    if (oreFatta != null && (m.ore_motore == null || oreFatta > m.ore_motore)) {
      await t.esegui('UPDATE mezzi SET ore_motore = $2, ore_aggiornate_il = now() WHERE id = $1', [s.mezzo_id, oreFatta]);
    }
    // ricorrente: la prossima parte dalla scadenza (o da oggi, se era senza data) e dalle ore del lavoro
    let prossima: { data_scadenza: string | null; ore_scadenza: number | null } | null = null;
    if (s.ogni_mesi || s.ogni_ore) {
      prossima = {
        data_scadenza: s.ogni_mesi ? piuMesi(s.data_scadenza || quando, s.ogni_mesi) : null,
        ore_scadenza: s.ogni_ore ? Math.round(((oreFatta ?? s.ore_scadenza ?? m.ore_motore ?? 0) + s.ogni_ore) * 10) / 10 : null,
      };
      await t.esegui(
        `INSERT INTO scadenze_mezzi (mezzo_id, tipo, descrizione, data_scadenza, ore_scadenza, ogni_mesi, ogni_ore, creato_da)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [s.mezzo_id, s.tipo, s.descrizione, prossima.data_scadenza, prossima.ore_scadenza, s.ogni_mesi, s.ogni_ore, chi(req)]
      );
    }
    await reg(t, req, 'manutenzione', s.mezzo_id,
      `${m.codice}: ${etichetta(s)} fatta il ${quando}${oreFatta != null ? ' a ' + oreFatta + ' ore' : ''}` +
        (prossima ? ` · prossima ${[prossima.data_scadenza, prossima.ore_scadenza != null ? prossima.ore_scadenza + ' ore' : ''].filter(Boolean).join(' / ')}` : ''));
    return prossima;
  });
  res.json({ ok: true, prossima: esito });
});

router.delete('/api/scadenze/:id', async (req: Request, res: Response) => {
  const d = await db();
  const r = await d.uno<{ mezzo_id: number; tipo: string; descrizione: string | null }>('DELETE FROM scadenze_mezzi WHERE id = $1 RETURNING mezzo_id, tipo, descrizione', [id(req)]);
  if (!r) throw new ApiError('Scadenza non trovata', 404);
  await reg(d, req, 'elimina_scadenza', r.mezzo_id, etichetta(r));
  res.json({ ok: true });
});

router.put('/api/mezzi/:id/ore', async (req: Request, res: Response) => {
  const d = await db();
  const mezzoId = id(req);
  const m = await mezzoEsiste(d, mezzoId);
  await controllaMezzo(d, res, mezzoId);
  const ore = numero(corpo(req.body), 'ore', true);
  if (ore! < 0 || ore! > 1_000_000) throw new ApiError('Ore motore non valide');
  await d.esegui('UPDATE mezzi SET ore_motore = $2, ore_aggiornate_il = now() WHERE id = $1', [mezzoId, ore]);
  await reg(d, req, 'ore_motore', mezzoId, `${m.codice}: contaore ${ore}${m.ore_motore != null ? ` (prima ${m.ore_motore})` : ''}`);
  res.json({ ok: true });
});

export default router;
