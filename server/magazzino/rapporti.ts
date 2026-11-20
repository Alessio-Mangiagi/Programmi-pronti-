/**
 * Rapporti del magazzino (20/11/2026): giacenze per ubicazione, movimenti del periodo, inventari e
 * rettifiche con le differenze, scadenze dei mezzi. Ognuno in Excel o in una pagina da stampare (il
 * browser la salva anche in PDF): stessi dati, due uscite.
 *
 *   GET /api/rapporti/:tipo?formato=xlsx|stampa&ubicazione_id=&dal=&al=&tipo_movimento=
 *       tipo: giacenze | movimenti | inventario | scadenze | manutenzioni
 */
import ExcelJS from 'exceljs';
import express, { Request, Response } from 'express';
import { db, GIORNO, type Db } from '../db/index';
import { ApiError, dataIso, oggiRoma } from './aiuti';
import { noliInScadenza, scadenzeAperte } from './scadenze';
import { controllaUbicazione, visibili } from './limitati';

const router = express.Router();
const MAX_RIGHE = 20000;

type Tipo = 'testo' | 'num' | 'data';
interface Colonna {
  chiave: string;
  titolo: string;
  tipo?: Tipo;
  larghezza?: number;
}
export interface Rapporto {
  titolo: string;
  filtri: string[];
  colonne: Colonna[];
  righe: Array<Record<string, unknown>>;
  /** Righe raggruppate nella stampa (es. per ubicazione). */
  gruppo?: string;
  nota?: string;
}

const ETICHETTA_TIPO: Record<string, string> = { deposito: 'Deposito', cantiere: 'Cantiere', officina: 'Officina', fornitore: 'Fornitore', altro: 'Altro' };
const fmtIt = (iso: string) => iso.split('-').reverse().join('/');

/** Ubicazioni visibili all'account (null = tutte): i rapporti di un account limitato restano nei suoi cantieri. */
type Vis = number[] | null;

async function ubicazione(d: Db, v: unknown): Promise<{ id: number; nome: string } | null> {
  if (v === undefined || v === null || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError('Ubicazione non valida');
  const u = await d.uno<{ id: number; nome: string }>('SELECT id, nome FROM ubicazioni WHERE id = $1', [id]);
  if (!u) throw new ApiError('Ubicazione non trovata', 404);
  return u;
}

function periodo(q: Request['query']): { dal: string; al: string } {
  const oggi = oggiRoma();
  const al = q.al ? dataIso(q.al) : oggi;
  const dal = q.dal ? dataIso(q.dal) : new Date(Date.parse(al + 'T12:00:00Z') - 30 * 86_400_000).toISOString().slice(0, 10);
  if (!al || !dal) throw new ApiError('Date del periodo non valide');
  if (dal > al) throw new ApiError('La data iniziale è dopo quella finale');
  return { dal, al };
}

// ----------------------------------------------------------------------------- i dati
export async function giacenze(d: Db, q: Request['query'], vis: Vis = null): Promise<Rapporto> {
  const u = await ubicazione(d, q.ubicazione_id);
  const righe = await d.q(
    `SELECT u.nome AS ubicazione, u.tipo AS tipo_ubicazione, u.commessa, a.codice, a.descrizione, a.categoria, a.um,
            g.quantita, a.scorta_minima, ${GIORNO('g.ultimo_movimento')}::text AS ultimo_movimento
     FROM giacenze g JOIN articoli a ON a.id = g.articolo_id JOIN ubicazioni u ON u.id = g.ubicazione_id
     WHERE g.quantita > 0.000001 ${u ? 'AND u.id = $1' : ''} ${vis ? `AND u.id = ANY($${u ? 2 : 1})` : ''}
     ORDER BY (u.tipo = 'deposito') DESC, u.nome, a.descrizione LIMIT ${MAX_RIGHE}`,
    [...(u ? [u.id] : []), ...(vis ? [vis] : [])]
  );
  return {
    titolo: 'Giacenze per ubicazione',
    filtri: [u ? `Ubicazione: ${u.nome}` : 'Tutte le ubicazioni', `Situazione al ${fmtIt(oggiRoma())}`],
    gruppo: 'ubicazione',
    colonne: [
      { chiave: 'ubicazione', titolo: 'Ubicazione', larghezza: 28 },
      { chiave: 'commessa', titolo: 'Commessa', larghezza: 12 },
      { chiave: 'codice', titolo: 'Codice', larghezza: 12 },
      { chiave: 'descrizione', titolo: 'Articolo', larghezza: 44 },
      { chiave: 'categoria', titolo: 'Categoria', larghezza: 20 },
      { chiave: 'quantita', titolo: 'Quantità', tipo: 'num', larghezza: 12 },
      { chiave: 'um', titolo: 'UM', larghezza: 8 },
      { chiave: 'ultimo_movimento', titolo: 'Ultimo movimento', tipo: 'data', larghezza: 15 },
    ],
    righe: righe.map((r) => ({ ...r, ubicazione: `${r.ubicazione}${r.tipo_ubicazione ? ` (${ETICHETTA_TIPO[r.tipo_ubicazione] || r.tipo_ubicazione})` : ''}` })),
  };
}

export async function movimenti(d: Db, q: Request['query'], vis: Vis = null): Promise<Rapporto> {
  const u = await ubicazione(d, q.ubicazione_id);
  const { dal, al } = periodo(q);
  const tipi = ['carico', 'scarico', 'trasferimento', 'rettifica', 'inventario'];
  const tipo = String(q.tipo_movimento || '');
  if (tipo && !tipi.includes(tipo)) throw new ApiError('Tipo di movimento non valido');
  const p: unknown[] = [dal, al];
  let filtro = '';
  if (u) {
    p.push(u.id);
    filtro += ` AND (m.da_ubicazione_id = $${p.length} OR m.a_ubicazione_id = $${p.length})`;
  }
  if (tipo) {
    p.push(tipo);
    filtro += ` AND m.tipo = $${p.length}`;
  }
  if (vis) {
    p.push(vis);
    filtro += ` AND (m.da_ubicazione_id = ANY($${p.length}) OR m.a_ubicazione_id = ANY($${p.length}))`;
  }
  const righe = await d.q(
    `SELECT ${GIORNO('m.ts')}::text AS giorno, m.tipo, a.codice, a.descrizione, m.quantita, a.um, ud.nome AS da, ua.nome AS a,
            m.utente, m.riferimento, m.fornitore, m.origine, m.note
     FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
     LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = m.a_ubicazione_id
     WHERE ${GIORNO('m.ts')} BETWEEN $1::date AND $2::date ${filtro}
     ORDER BY m.ts, m.id LIMIT ${MAX_RIGHE}`,
    p
  );
  return {
    titolo: 'Movimenti di magazzino',
    filtri: [`Dal ${fmtIt(dal)} al ${fmtIt(al)}`, u ? `Ubicazione: ${u.nome}` : 'Tutte le ubicazioni', tipo ? `Solo ${tipo}` : 'Tutti i tipi'],
    colonne: [
      { chiave: 'giorno', titolo: 'Data', tipo: 'data', larghezza: 11 },
      { chiave: 'tipo', titolo: 'Tipo', larghezza: 13 },
      { chiave: 'codice', titolo: 'Codice', larghezza: 11 },
      { chiave: 'descrizione', titolo: 'Articolo', larghezza: 40 },
      { chiave: 'quantita', titolo: 'Quantità', tipo: 'num', larghezza: 11 },
      { chiave: 'um', titolo: 'UM', larghezza: 7 },
      { chiave: 'da', titolo: 'Da', larghezza: 24 },
      { chiave: 'a', titolo: 'A', larghezza: 24 },
      { chiave: 'utente', titolo: 'Chi', larghezza: 16 },
      { chiave: 'riferimento', titolo: 'Riferimento', larghezza: 26 },
      { chiave: 'fornitore', titolo: 'Fornitore', larghezza: 20 },
      { chiave: 'note', titolo: 'Note', larghezza: 30 },
    ],
    righe,
  };
}

export async function inventario(d: Db, q: Request['query'], vis: Vis = null): Promise<Rapporto> {
  const u = await ubicazione(d, q.ubicazione_id);
  const { dal, al } = periodo(q);
  const p: unknown[] = [dal, al];
  if (u) p.push(u.id);
  if (vis) p.push(vis);
  // la differenza ha il segno: in più se entra nell'ubicazione, in meno se esce
  const righe = await d.q<Record<string, unknown> & { differenza: number }>(
    `SELECT ${GIORNO('m.ts')}::text AS giorno, m.tipo, COALESCE(ua.nome, ud.nome) AS ubicazione, a.codice, a.descrizione, a.um,
            CASE WHEN m.a_ubicazione_id IS NOT NULL THEN m.quantita ELSE -m.quantita END AS differenza, m.utente, m.note
     FROM movimenti m JOIN articoli a ON a.id = m.articolo_id
     LEFT JOIN ubicazioni ud ON ud.id = m.da_ubicazione_id LEFT JOIN ubicazioni ua ON ua.id = m.a_ubicazione_id
     WHERE m.tipo IN ('inventario', 'rettifica') AND ${GIORNO('m.ts')} BETWEEN $1::date AND $2::date
       ${u ? 'AND COALESCE(m.a_ubicazione_id, m.da_ubicazione_id) = $3' : ''}
       ${vis ? `AND COALESCE(m.a_ubicazione_id, m.da_ubicazione_id) = ANY($${u ? 4 : 3})` : ''}
     ORDER BY m.ts, m.id LIMIT ${MAX_RIGHE}`,
    p
  );
  const piu = righe.filter((r) => r.differenza > 0).length;
  return {
    titolo: 'Inventari e rettifiche',
    filtri: [`Dal ${fmtIt(dal)} al ${fmtIt(al)}`, u ? `Ubicazione: ${u.nome}` : 'Tutte le ubicazioni'],
    nota: righe.length ? `${righe.length} differenze: ${piu} in più, ${righe.length - piu} in meno rispetto a quanto risultava.` : undefined,
    colonne: [
      { chiave: 'giorno', titolo: 'Data', tipo: 'data', larghezza: 11 },
      { chiave: 'tipo', titolo: 'Tipo', larghezza: 12 },
      { chiave: 'ubicazione', titolo: 'Ubicazione', larghezza: 26 },
      { chiave: 'codice', titolo: 'Codice', larghezza: 11 },
      { chiave: 'descrizione', titolo: 'Articolo', larghezza: 40 },
      { chiave: 'differenza', titolo: 'Differenza', tipo: 'num', larghezza: 12 },
      { chiave: 'um', titolo: 'UM', larghezza: 7 },
      { chiave: 'utente', titolo: 'Chi', larghezza: 16 },
      { chiave: 'note', titolo: 'Note', larghezza: 40 },
    ],
    righe,
  };
}

export async function scadenze(d: Db, _q?: Request['query'], vis: Vis = null): Promise<Rapporto> {
  const suoi = <T extends { ubicazione_id: number | null }>(l: T[]) => (vis ? l.filter((x) => x.ubicazione_id != null && vis.includes(Number(x.ubicazione_id))) : l);
  const voci = suoi(await scadenzeAperte(d));
  const noli = suoi(await noliInScadenza(d));
  const stato = { scaduta: 'Scaduta', in_scadenza: 'In scadenza', ok: 'In regola' } as const;
  const righe = [
    ...voci.map((s) => ({
      mezzo: [s.tipo_mezzo, s.marca, s.modello].filter(Boolean).join(' '),
      codice: s.codice,
      targa: s.targa,
      cosa: s.descrizione || s.tipo,
      data: s.data_scadenza,
      ore: s.ore_scadenza,
      ore_motore: s.ore_motore,
      stato: stato[s.stato],
    })),
    ...noli.map((n) => ({
      mezzo: [n.tipo_mezzo, n.marca].filter(Boolean).join(' '),
      codice: n.codice,
      targa: null,
      cosa: `Fine nolo${n.ditta ? ' · ' + n.ditta : ''}`,
      data: String(n.nolo_al).slice(0, 10),
      ore: null,
      ore_motore: null,
      stato: n.giorni_mancanti < 0 ? 'Nolo finito' : 'Nolo in scadenza',
    })),
  ];
  return {
    titolo: 'Scadenze dei mezzi',
    filtri: [`Situazione al ${fmtIt(oggiRoma())}`, 'Scadenze aperte di tutti i mezzi e noli che finiscono entro 7 giorni'],
    colonne: [
      { chiave: 'mezzo', titolo: 'Mezzo', larghezza: 34 },
      { chiave: 'codice', titolo: 'Codice', larghezza: 11 },
      { chiave: 'targa', titolo: 'Targa', larghezza: 10 },
      { chiave: 'cosa', titolo: 'Cosa', larghezza: 28 },
      { chiave: 'data', titolo: 'Scade il', tipo: 'data', larghezza: 11 },
      { chiave: 'ore', titolo: 'A ore', tipo: 'num', larghezza: 9 },
      { chiave: 'ore_motore', titolo: 'Contaore', tipo: 'num', larghezza: 10 },
      { chiave: 'stato', titolo: 'Stato', larghezza: 15 },
    ],
    righe,
  };
}

export async function manutenzioni(d: Db, q: Request['query'], vis: Vis = null): Promise<Rapporto> {
  const { dal, al } = periodo(q);
  const p: unknown[] = [dal, al];
  if (vis) p.push(vis);
  const righe = await d.q<{ costo: number | null }>(
    `SELECT to_char(i.data, 'YYYY-MM-DD') AS data, concat_ws(' ', m.tipo_mezzo, m.marca, m.modello) AS mezzo, m.codice, m.targa,
            i.tipo, i.descrizione, i.ore, i.km, i.officina, i.eseguita_da, i.costo, i.utente
     FROM interventi_mezzi i JOIN mezzi m ON m.id = i.mezzo_id
     WHERE i.data BETWEEN $1::date AND $2::date ${vis ? 'AND m.ubicazione_id = ANY($3)' : ''}
     ORDER BY i.data, m.codice, i.id LIMIT ${MAX_RIGHE}`,
    p
  );
  const tipi: Record<string, string> = { ordinaria: 'Tagliando', straordinaria: 'Riparazione', revisione: 'Revisione', verifica: 'Verifica', gomme: 'Gomme/cingoli', altro: 'Altro' };
  for (const r of righe as Array<Record<string, unknown>>) r.tipo = tipi[String(r.tipo)] || r.tipo;
  const costo = righe.reduce((s, r) => s + (Number(r.costo) || 0), 0);
  return {
    titolo: 'Registro manutenzioni dei mezzi',
    filtri: [`Dal ${fmtIt(dal)} al ${fmtIt(al)}`],
    nota: righe.length ? `${righe.length} interventi · costo totale ${costo.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}` : undefined,
    colonne: [
      { chiave: 'data', titolo: 'Data', tipo: 'data', larghezza: 11 },
      { chiave: 'mezzo', titolo: 'Mezzo', larghezza: 30 },
      { chiave: 'codice', titolo: 'Codice', larghezza: 11 },
      { chiave: 'targa', titolo: 'Targa', larghezza: 10 },
      { chiave: 'tipo', titolo: 'Tipo', larghezza: 13 },
      { chiave: 'descrizione', titolo: 'Lavori', larghezza: 44 },
      { chiave: 'ore', titolo: 'Ore', tipo: 'num', larghezza: 9 },
      { chiave: 'km', titolo: 'Km', tipo: 'num', larghezza: 9 },
      { chiave: 'officina', titolo: 'Officina', larghezza: 20 },
      { chiave: 'costo', titolo: 'Costo €', tipo: 'num', larghezza: 11 },
    ],
    righe,
  };
}

// ----------------------------------------------------------------------------- le uscite
export async function inExcel(r: Rapporto): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DDT e Magazzino Cosedil';
  const ws = wb.addWorksheet(r.titolo.slice(0, 31), { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.getCell('A1').value = r.titolo;
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF0C4577' } };
  ws.getCell('A2').value = r.filtri.join(' · ');
  ws.getCell('A2').font = { italic: true, color: { argb: 'FF434549' } };
  if (r.nota) ws.getCell('A3').value = r.nota;
  ws.columns = r.colonne.map((c) => ({ key: c.chiave, width: c.larghezza || 14 }));
  const intestazione = ws.getRow(4);
  r.colonne.forEach((c, i) => {
    const cella = intestazione.getCell(i + 1);
    cella.value = c.titolo;
    cella.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cella.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0C4577' } };
    cella.alignment = { vertical: 'middle' };
  });
  for (const riga of r.righe) {
    const valori = r.colonne.map((c) => {
      const v = riga[c.chiave];
      if (v === null || v === undefined || v === '') return null;
      if (c.tipo === 'num') return Number(v);
      if (c.tipo === 'data') {
        const [a, m, g] = String(v).slice(0, 10).split('-').map(Number);
        return a && m && g ? new Date(Date.UTC(a, m - 1, g)) : String(v);
      }
      return String(v);
    });
    const nuova = ws.addRow(valori);
    r.colonne.forEach((c, i) => {
      if (c.tipo === 'num') nuova.getCell(i + 1).numFmt = '#,##0.###';
      if (c.tipo === 'data') nuova.getCell(i + 1).numFmt = 'dd/mm/yyyy';
    });
  }
  if (r.righe.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + r.righe.length, column: r.colonne.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtNum = (v: unknown) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('it-IT', { maximumFractionDigits: 3 }));

export function inStampa(r: Rapporto): string {
  const cella = (c: Colonna, v: unknown) =>
    `<td class="${c.tipo === 'num' ? 'num' : ''}">${c.tipo === 'num' ? fmtNum(v) : c.tipo === 'data' && v ? esc(fmtIt(String(v).slice(0, 10))) : esc(v)}</td>`;
  let corpo = '';
  if (!r.righe.length) corpo = '<p class="vuoto">Niente da mostrare con questi filtri.</p>';
  else {
    const colonne = r.gruppo ? r.colonne.filter((c) => c.chiave !== r.gruppo) : r.colonne;
    const testa = `<thead><tr>${colonne.map((c) => `<th class="${c.tipo === 'num' ? 'num' : ''}">${esc(c.titolo)}</th>`).join('')}</tr></thead>`;
    if (r.gruppo) {
      const gruppi = new Map<string, Array<Record<string, unknown>>>();
      for (const riga of r.righe) {
        const k = String(riga[r.gruppo] ?? '');
        if (!gruppi.has(k)) gruppi.set(k, []);
        gruppi.get(k)!.push(riga);
      }
      corpo = [...gruppi.entries()]
        .map(([k, righe]) => `<h2>${esc(k)} <small>${righe.length} ${righe.length === 1 ? 'articolo' : 'articoli'}</small></h2><table>${testa}<tbody>${righe.map((x) => `<tr>${colonne.map((c) => cella(c, x[c.chiave])).join('')}</tr>`).join('')}</tbody></table>`)
        .join('');
    } else {
      corpo = `<table>${testa}<tbody>${r.righe.map((x) => `<tr>${colonne.map((c) => cella(c, x[c.chiave])).join('')}</tr>`).join('')}</tbody></table>`;
    }
  }
  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(r.titolo)} — Magazzino Cosedil</title>
<style>
  :root { --blu: #0c4577; --testo: #212326; --grigio: #5b5f66; --bordo: #d9dde3; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: var(--testo); background: #f2f3f5; }
  .barra { display: flex; gap: .75rem; align-items: center; padding: .75rem 1rem; background: #fff; border-bottom: 1px solid #e5e7eb; font-size: .9rem; }
  .barra button { text-transform: uppercase; letter-spacing: .05em; font-size: .8rem; background: var(--blu); color: #fff; border: 0; border-radius: 4px; padding: .55rem 1.2rem; cursor: pointer; }
  .foglio { max-width: 297mm; margin: 1rem auto; background: #fff; padding: 12mm; }
  .marchio { font-weight: 700; letter-spacing: .12em; color: var(--blu); font-size: 9pt; }
  h1 { font-size: 16pt; font-weight: 500; margin: 2mm 0 1mm; }
  .filtri { color: var(--grigio); font-size: 9pt; margin-bottom: 4mm; }
  .nota { font-size: 9.5pt; margin: 0 0 4mm; }
  h2 { font-size: 11pt; color: var(--blu); margin: 6mm 0 2mm; } h2 small { color: var(--grigio); font-weight: 400; }
  table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
  th { text-align: left; background: #eef3f8; color: var(--blu); font-weight: 600; padding: 1.6mm 2mm; border-bottom: 1px solid var(--bordo); }
  td { padding: 1.4mm 2mm; border-bottom: 1px solid #eceef1; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  .piede { margin-top: 6mm; font-size: 8pt; color: var(--grigio); }
  .vuoto { color: var(--grigio); padding: 8mm 0; }
  @page { size: A4 landscape; margin: 10mm; }
  @media print { body { background: #fff; } .barra { display: none; } .foglio { margin: 0; padding: 0; max-width: none; } }
</style></head>
<body>
  <div class="barra"><button type="button" id="stampa">Stampa o salva in PDF</button><span>Nella finestra di stampa scegli «Salva come PDF» per avere il file.</span></div>
  <div class="foglio">
    <div class="marchio">COSEDIL · MAGAZZINO</div>
    <h1>${esc(r.titolo)}</h1>
    <div class="filtri">${r.filtri.map(esc).join(' · ')}</div>
    ${r.nota ? `<p class="nota">${esc(r.nota)}</p>` : ''}
    ${corpo}
    <div class="piede">${r.righe.length} righe · stampato il ${esc(new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' }).format(new Date()))}</div>
  </div>
  <script src="/magazzino/static/js/stampa.js"></script>
</body></html>`;
}

// ----------------------------------------------------------------------------- la rotta
const RAPPORTI = { giacenze, movimenti, inventario, scadenze, manutenzioni } as const;

router.get('/api/rapporti/:tipo', async (req: Request, res: Response) => {
  const tipo = String(req.params.tipo) as keyof typeof RAPPORTI;
  if (!(tipo in RAPPORTI)) throw new ApiError('Rapporto non trovato', 404);
  const d = await db();
  // account limitato: l'ubicazione scelta deve essere sua, e i dati restano nei suoi cantieri
  const vis = visibili(res);
  if (req.query.ubicazione_id) controllaUbicazione(res, Number(req.query.ubicazione_id));
  const r = await RAPPORTI[tipo](d, req.query, vis);
  if (req.query.formato === 'xlsx') {
    const nome = `${tipo}_${oggiRoma()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    return res.send(await inExcel(r));
  }
  res.type('html').send(inStampa(r));
});

export default router;
