/**
 * Statistiche per i grafici del Magazzino (porting di statistiche.py): movimenti per giorno, totali del
 * periodo, flussi da→a, ubicazioni più movimentate, andamento della giacenza di un articolo.
 * Il giorno di un movimento è la data del documento se c'è, altrimenti quello della registrazione
 * (all'ora italiana).
 */
import { GIORNO, type Db } from '../db/index';
import { ultimiGiorni } from './aiuti';

const DATA_SQL = `COALESCE(m.data, ${GIORNO('m.ts')}::text)`;
const TIPI = ['carico', 'scarico', 'trasferimento', 'rettifica', 'inventario'];

function filtroUbicazione(ubi: number | null, p: unknown[]): string {
  if (!ubi) return '';
  p.push(ubi);
  return ` AND (m.da_ubicazione_id = $${p.length} OR m.a_ubicazione_id = $${p.length})`;
}

export async function movimentiPerGiorno(d: Db, giorni = 30, ubi: number | null = null) {
  const date = ultimiGiorni(giorni);
  const p: unknown[] = [date[0]];
  const righe = await d.q<{ giorno: string; tipo: string; n: number }>(
    `SELECT ${DATA_SQL} AS giorno, m.tipo, COUNT(*) AS n FROM movimenti m
     WHERE ${DATA_SQL} >= $1${filtroUbicazione(ubi, p)} GROUP BY 1, 2`,
    p
  );
  const per = new Map(date.map((g) => [g, { data: g, carico: 0, scarico: 0, trasferimento: 0, rettifica: 0 }]));
  for (const r of righe) {
    const v = per.get(r.giorno);
    if (!v) continue;
    const k = (r.tipo === 'inventario' ? 'rettifica' : r.tipo) as 'carico' | 'scarico' | 'trasferimento' | 'rettifica';
    v[k] += r.n;
  }
  return [...per.values()];
}

export async function totaliPeriodo(d: Db, giorni = 30, ubi: number | null = null) {
  const dal = ultimiGiorni(giorni)[0];
  const p: unknown[] = [dal];
  const f = filtroUbicazione(ubi, p);
  const tot: Record<string, number> = Object.fromEntries(TIPI.map((t) => [t, 0]));
  for (const r of await d.q<{ tipo: string; n: number }>(
    `SELECT m.tipo, COUNT(*) AS n FROM movimenti m WHERE ${DATA_SQL} >= $1${f} GROUP BY m.tipo`,
    p
  )) {
    tot[r.tipo] = r.n;
  }
  tot.totale = TIPI.reduce((s, t) => s + tot[t], 0);
  tot.articoli_mossi = Number(await d.valore(`SELECT COUNT(DISTINCT m.articolo_id) FROM movimenti m WHERE ${DATA_SQL} >= $1${f}`, p));
  return tot;
}

export async function flussi(d: Db, giorni = 30, ubi: number | null = null) {
  const p: unknown[] = [ultimiGiorni(giorni)[0]];
  const righe = await d.q<{ tipo: string; fornitore: string | null; quantita: number; um: string; descrizione: string; da_nome: string | null; a_nome: string | null }>(
    `SELECT m.tipo, m.fornitore, m.quantita, a.um, a.descrizione, ud.nome AS da_nome, ua.nome AS a_nome
     FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
     LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = m.a_ubicazione_id
     WHERE ${DATA_SQL} >= $1 AND m.tipo IN ('carico','scarico','trasferimento')${filtroUbicazione(ubi, p)}`,
    p
  );
  type Nodo = { tipo: string; nome: string };
  const archi = new Map<string, { da: Nodo; a: Nodo; tipo: string; n: number; articoli: Map<string, number> }>();
  for (const r of righe) {
    let da: Nodo;
    let a: Nodo;
    if (r.tipo === 'carico') {
      da = { tipo: 'fornitore', nome: r.fornitore || 'Fornitore non indicato' };
      a = { tipo: 'ubicazione', nome: r.a_nome || '?' };
    } else if (r.tipo === 'scarico') {
      da = { tipo: 'ubicazione', nome: r.da_nome || '?' };
      a = { tipo: 'consumo', nome: 'Consumato in cantiere' };
    } else {
      da = { tipo: 'ubicazione', nome: r.da_nome || '?' };
      a = { tipo: 'ubicazione', nome: r.a_nome || '?' };
    }
    const k = JSON.stringify([da, a]);
    const arco = archi.get(k) || { da, a, tipo: r.tipo, n: 0, articoli: new Map<string, number>() };
    arco.n += 1;
    const nome = `${r.descrizione} (${r.um})`;
    arco.articoli.set(nome, (arco.articoli.get(nome) || 0) + (r.quantita || 0));
    archi.set(k, arco);
  }
  return [...archi.values()]
    .map((x) => ({
      ...x,
      articoli: [...x.articoli.entries()].sort((p1, p2) => p2[1] - p1[1]).map(([nome, q]) => ({ nome, quantita: Math.round(q * 1000) / 1000 })),
    }))
    .sort((x, y) => y.n - x.n);
}

export async function ubicazioniAttive(d: Db, giorni = 30) {
  return d.q(
    `SELECT u.id, u.nome, u.tipo,
       SUM(CASE WHEN m.a_ubicazione_id = u.id THEN 1 ELSE 0 END)::int AS entrate,
       SUM(CASE WHEN m.da_ubicazione_id = u.id THEN 1 ELSE 0 END)::int AS uscite
     FROM ubicazioni u JOIN movimenti m ON (m.a_ubicazione_id = u.id OR m.da_ubicazione_id = u.id)
     WHERE ${DATA_SQL} >= $1 GROUP BY u.id, u.nome, u.tipo
     ORDER BY (SUM(CASE WHEN m.a_ubicazione_id = u.id THEN 1 ELSE 0 END) + SUM(CASE WHEN m.da_ubicazione_id = u.id THEN 1 ELSE 0 END)) DESC, u.nome`,
    [ultimiGiorni(giorni)[0]]
  );
}

/** Giacenza giorno per giorno, per ubicazione: lo storico prima del periodo entra nel punto iniziale. */
export async function andamentoArticolo(d: Db, articoloId: number, giorni = 90) {
  const date = ultimiGiorni(giorni);
  const dal = date[0];
  const ubi = new Map<number, { id: number; nome: string; iniziale: number; delta: Map<string, number> }>();
  for (const r of await d.q<{ id: number; nome: string }>(
    `SELECT u.id, u.nome FROM ubicazioni u WHERE u.id IN
       (SELECT a_ubicazione_id FROM movimenti WHERE articolo_id = $1 UNION SELECT da_ubicazione_id FROM movimenti WHERE articolo_id = $1)
     ORDER BY u.nome`,
    [articoloId]
  )) {
    ubi.set(r.id, { id: r.id, nome: r.nome, iniziale: 0, delta: new Map() });
  }
  for (const r of await d.q<{ giorno: string; quantita: number; da: number | null; a: number | null }>(
    `SELECT ${DATA_SQL} AS giorno, m.quantita, m.da_ubicazione_id AS da, m.a_ubicazione_id AS a FROM movimenti m WHERE m.articolo_id = $1`,
    [articoloId]
  )) {
    for (const [id, segno] of [[r.a, 1], [r.da, -1]] as const) {
      if (id === null || !ubi.has(id)) continue;
      const u = ubi.get(id)!;
      const q = (r.quantita || 0) * segno;
      if (r.giorno < dal) u.iniziale += q;
      else u.delta.set(r.giorno, (u.delta.get(r.giorno) || 0) + q);
    }
  }
  const serie = [...ubi.values()].map((u) => {
    let saldo = u.iniziale;
    const valori = date.map((g) => {
      saldo += u.delta.get(g) || 0;
      return Math.round(saldo * 1000) / 1000;
    });
    return { ubicazione_id: u.id, nome: u.nome, valori, finale: valori.length ? valori[valori.length - 1] : 0 };
  });
  serie.sort((x, y) => Math.abs(y.finale) - Math.abs(x.finale));
  return { date, serie };
}

export async function importazioniPerGiorno(d: Db, giorni = 14) {
  const date = ultimiGiorni(giorni);
  const per = new Map(date.map((g) => [g, { data: g, righe: 0, nuove: 0, errori: 0 }]));
  for (const r of await d.q<{ giorno: string; righe: number; nuove: number; errori: number }>(
    `SELECT ${GIORNO('ts')}::text AS giorno, SUM(righe)::int AS righe, SUM(nuove)::int AS nuove,
            SUM(CASE WHEN esito <> 'ok' THEN 1 ELSE 0 END)::int AS errori
     FROM importazioni WHERE ${GIORNO('ts')}::text >= $1 GROUP BY 1`,
    [date[0]]
  )) {
    const v = per.get(r.giorno);
    if (v) Object.assign(v, { righe: r.righe || 0, nuove: r.nuove || 0, errori: r.errori || 0 });
  }
  return [...per.values()];
}
