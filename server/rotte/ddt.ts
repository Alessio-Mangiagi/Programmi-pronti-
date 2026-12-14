// "><(((º> sabusabu <º)))><"
/**
 * Lettore DDT in versione cloud: le rotte che la pagina del Lettore DDT chiama, con il database al posto
 * delle cartelle data/<commessa>/.
 *
 * Il flusso è quello di sempre: si sceglie il tipo di documento (prompt), il prompt si copia e si apre
 * Claude.ai, lì si allega il PDF; la risposta JSON si incolla nella pagina, si controlla, e
 * POST /claude-to-excel la salva nella commessa, carica le righe nel Magazzino (stessa transazione) e
 * restituisce l'Excel. Il PDF non passa mai dal server.
 *
 *   GET    /prompts                      preset + prompt personalizzati
 *   GET    /prompts/custom               POST /prompts/custom   DELETE /prompts/custom/:id
 *   POST   /claude-to-excel              { response, pdfFileName, nomeArchivio? } → .xlsx (+ intestazioni
 *                                        X-Magazzino e X-Export-Name: il nome corto dell'Excel)
 *   GET    /json-exports                 archivio della commessa (admin)
 *   GET    /json-exports/:name           un export (admin)
 *   POST   /ddt-check-duplicates         { ddtNumbers, excludeName, archiveName? }
 *   POST   /log-excel-validation         { fileName, validated }
 *   GET    /paniere   POST /paniere   POST /paniere/da-archivio   DELETE /paniere/:id   DELETE /paniere
 *   POST   /paniere/unisci               → .xlsx unito
 *   GET    /fornitori   /fornitori/dettaglio?chiave=   /fornitori/excel   (admin)
 *   GET    /project/autosave   POST   DELETE
 */
import crypto from 'crypto';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { db, GIORNO, OGGI, type Db } from '../db/index';
import { registra } from '../attivita';
import { eAdmin, richiedeAccesso, richiedeAdmin, richiedeCommessa } from '../sicurezza/accesso';
import { caricaRighe, type EsitoCarico } from '../magazzino/importaDdt';
import { estraiConsegne, dettaglioFornitore, riepilogoFornitori, type Consegna } from '../servizi/consegne';
import { extractDdtNumbers, extractM3ByDate } from '../servizi/ddtArchive';
import { ExcelService } from '../servizi/excelService';
import { mergeSheets, safeFileBase, writeMergedXlsx, writeXlsxForData, type MergeEntry } from '../servizi/mergeSheets';
import { CARATTERI_VIETATI, nomiPerExport } from '../servizi/nomiExport';
import { tuttiIPrompt } from '../servizi/prompts';
import { controllaPdf, ErroreLettura, leggiDdt, letturaAttiva, limiteTotale, limiteUtente, MAX_PDF_BYTE } from '../servizi/letturaDdt';
import { eliminaPromptCustom, getPromptCustom, listaPromptCustom, MAX_PROMPT_CUSTOM, salvaPromptCustom } from '../servizi/promptCustom';

const router = express.Router();
const MAX_PANIERE = 500;
const MAX_VOCE_BYTE = 3 * 1024 * 1024;

function inviaXlsx(res: Response, buf: Buffer, nome: string): void {
  const sicuro = nome.replace(CARATTERI_VIETATI, '_');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${sicuro.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(sicuro)}`);
  res.setHeader('Content-Length', String(buf.length));
  res.end(buf);
}

// ----------------------------------------------------------------------------- prompt
router.get('/prompts', richiedeAccesso, async (_req: Request, res: Response) => {
  res.json({
    prompts: (await tuttiIPrompt(await db())).map((p) => ({ id: p.id, label: p.label, description: p.description, text: p.text, custom: p.id.startsWith('custom-') })),
    // lettura diretta del DDT con Claude: c'è solo con la chiave dell'API sul server
    letturaDiretta: { attiva: letturaAttiva(), maxMb: MAX_PDF_BYTE / 1048576 },
  });
});

// ----------------------------------------------------------------------------- lettura diretta con Claude
/**
 * POST /ddt/leggi { pdf (base64), promptId, nomeFile } -> { json }. Il JSON torna alla pagina e passa
 * dall'anteprima di sempre: niente si salva né entra in magazzino senza il controllo di chi legge.
 * Tetti al giorno per persona e per tutti (la lettura ha un costo); ogni lettura va nel registro con i
 * token e il costo stimato.
 */
router.post('/ddt/leggi', richiedeCommessa, async (req: Request, res: Response) => {
  if (!letturaAttiva()) return res.status(503).json({ error: 'Lettura diretta non configurata: usa il flusso con Claude.ai' });
  const d = await db();
  try {
    const pdf = controllaPdf(req.body?.pdf);
    const nomeFile = String(req.body?.nomeFile || 'documento.pdf').slice(0, 200);
    const promptId = String(req.body?.promptId || '');
    const prompt = (await tuttiIPrompt(d)).find((p) => p.id === promptId);
    if (!prompt) return res.status(400).json({ error: 'Tipo di documento non trovato: ricarica la pagina' });
    const oggi = `SELECT COUNT(*) FROM attivita WHERE azione = 'ddt_letto_claude' AND ${GIORNO('ts')} = ${OGGI}`;
    const mie = Number(await d.valore(`${oggi} AND utente = $1`, [req.utente!.username]));
    if (mie >= limiteUtente()) {
      return res.status(429).json({ error: `Hai già fatto ${mie} letture oggi (massimo ${limiteUtente()}): continua con il flusso Claude.ai o riprova domani` });
    }
    const tutte = Number(await d.valore(oggi));
    if (tutte >= limiteTotale()) {
      return res.status(429).json({ error: `Raggiunto il tetto di ${limiteTotale()} letture di oggi per l’azienda: continua con il flusso Claude.ai o riprova domani` });
    }
    const esito = await leggiDdt(pdf, prompt.text, nomeFile);
    const tin = esito.token.input + esito.token.cacheLettura + esito.token.cacheScrittura;
    await registra(d, req, {
      azione: 'ddt_letto_claude',
      descrizione: `${nomeFile} · ${prompt.label} · ${esito.modello} · ${tin} token in, ${esito.token.output} out · ~$${esito.costoStimato.toFixed(3)}`,
    });
    res.json({ json: esito.json, modello: esito.modello, costoStimato: esito.costoStimato });
  } catch (e) {
    if (e instanceof ErroreLettura) {
      await registra(d, req, { azione: 'ddt_lettura_fallita', descrizione: e.message.slice(0, 200) });
      return res.status(e.status).json({ error: e.message });
    }
    throw e;
  }
});

router.get('/prompts/custom', richiedeAccesso, async (_req: Request, res: Response) => {
  res.json({ prompts: await listaPromptCustom(await db()), max: MAX_PROMPT_CUSTOM });
});

router.post('/prompts/custom', richiedeAccesso, async (req: Request, res: Response) => {
  const b = req.body || {};
  const d = await db();
  // modificare un prompt esistente: solo chi l'ha creato o un amministratore (come per eliminarlo).
  // I prompt li copiano tutti in Claude.ai: un altro utente non deve poterne cambiare il testo.
  if (typeof b.id === 'string' && b.id && !eAdmin(req)) {
    const esistente = await getPromptCustom(d, b.id);
    if (esistente && esistente.creatoDa !== req.utente!.username) {
      return res.status(403).json({ error: `Questo prompt l'ha creato ${esistente.creatoDa}: può modificarlo solo lui o un amministratore` });
    }
  }
  const esito = await salvaPromptCustom(d, {
    id: typeof b.id === 'string' && b.id ? b.id : undefined,
    label: typeof b.label === 'string' ? b.label : '',
    description: typeof b.description === 'string' ? b.description : '',
    text: typeof b.text === 'string' ? b.text : '',
    parametri: b.parametri && typeof b.parametri === 'object' && !Array.isArray(b.parametri) ? b.parametri : undefined,
    utente: req.utente!.username,
  });
  if ('error' in esito) return res.status(400).json({ error: esito.error });
  await registra(d, req, { azione: 'prompt_salvato', descrizione: esito.prompt.label });
  res.json({ prompt: esito.prompt });
});

router.delete('/prompts/custom/:id', richiedeAccesso, async (req: Request, res: Response) => {
  const d = await db();
  const id = String(req.params.id);
  const prompt = await getPromptCustom(d, id);
  if (!prompt) return res.status(404).json({ error: 'Prompt non trovato' });
  if (!eAdmin(req) && prompt.creatoDa !== req.utente!.username) {
    return res.status(403).json({ error: `Questo prompt l'ha creato ${prompt.creatoDa}: può cancellarlo solo lui o un amministratore` });
  }
  res.json({ eliminato: await eliminaPromptCustom(d, id) });
});

// ----------------------------------------------------------------------------- salvataggio DDT → Excel
// Il nome dell'Excel e la chiave d'archivio li decide servizi/nomiExport (mai oltre 10 caratteri, vedi lì):
// la pagina non li calcola più, li legge dall'intestazione X-Export-Name.
router.post('/claude-to-excel', richiedeCommessa, async (req: Request, res: Response) => {
  const grezzo = req.body?.response;
  if (typeof grezzo !== 'string' || !grezzo.trim()) return res.status(400).json({ error: 'Risposta di Claude mancante' });
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(grezzo.replace(/```json|```/g, '').trim());
  } catch (e) {
    return res.status(400).json({ error: `JSON non valido: ${(e as Error).message}. Copia solo il blocco JSON dalla risposta di Claude.` });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return res.status(400).json({ error: 'La risposta non è un oggetto JSON con i fogli ("sheets")' });
  const commessa = req.commessa!;
  // l'Excel prima del salvataggio: se il JSON non si trasforma, non resta niente di mezzo nel database
  const xlsx = await writeXlsxForData(parsed);
  const d = await db();
  let nomeFile = '';
  const esito: EsitoCarico | null = await d.tx(async (t) => {
    // dentro la transazione: la chiave si sceglie guardando le righe già in archivio (un export salvato
    // con il nome lungo di prima si aggiorna sotto quel nome, così i suoi carichi non raddoppiano)
    const nomi = await nomiPerExport(t, commessa, parsed, req.body?.pdfFileName, req.body?.nomeArchivio);
    nomeFile = nomi.nomeExcel;
    const nomeExport = nomi.chiave;
    await t.esegui(
      `INSERT INTO ddt_export (commessa, nome, dati, utente) VALUES ($1, $2, $3, $4)
       ON CONFLICT (commessa, nome) DO UPDATE SET dati = EXCLUDED.dati, salvato_il = now(), utente = EXCLUDED.utente`,
      [commessa, nomeExport, JSON.stringify(parsed), req.utente!.username]
    );
    // dal DDT al magazzino, nella stessa transazione: o entrambi o nessuno
    const righe = estraiConsegne(parsed, commessa, nomeExport);
    const carico = righe.length ? await caricaRighe(t, righe, commessa, nomeExport, req.utente!.username) : null;
    await registra(t, req, { azione: 'ddt_salvato', descrizione: `${nomeExport}${carico ? ` · ${carico.righe - carico.scartate} righe in magazzino` : ''}` });
    return carico;
  });
  if (esito?.messaggio) res.setHeader('X-Magazzino', encodeURIComponent(JSON.stringify(esito)));
  // il nome corto deciso qui: la pagina lo usa per il file scaricato, i «File recenti» e la convalida
  res.setHeader('X-Export-Name', encodeURIComponent(nomeFile));
  res.setHeader('Access-Control-Expose-Headers', 'X-Magazzino, X-Export-Name');
  inviaXlsx(res, xlsx, nomeFile);
});

// ----------------------------------------------------------------------------- archivio della commessa
router.get('/json-exports', richiedeAdmin, richiedeCommessa, async (req: Request, res: Response) => {
  const righe = await (await db()).q<{ nome: string; salvato_il: Date; dati: Record<string, unknown> }>(
    'SELECT nome, salvato_il, dati FROM ddt_export WHERE commessa = $1 ORDER BY salvato_il DESC',
    [req.commessa]
  );
  res.json({
    exports: righe.map((r) => ({
      name: r.nome,
      savedAt: new Date(r.salvato_il).toISOString(),
      summary: typeof r.dati.summary === 'string' ? r.dati.summary : '',
      fileName: typeof r.dati.fileName === 'string' ? r.dati.fileName : '',
      ddtNumbers: extractDdtNumbers(r.dati),
      days: extractM3ByDate(r.dati),
    })),
  });
});

router.get('/json-exports/:name', richiedeAdmin, richiedeCommessa, async (req: Request, res: Response) => {
  const r = await (await db()).uno<{ dati: unknown }>('SELECT dati FROM ddt_export WHERE commessa = $1 AND nome = $2', [req.commessa, String(req.params.name)]);
  if (!r) return res.status(404).json({ error: 'Export non trovato' });
  res.json(r.dati);
});

router.post('/ddt-check-duplicates', richiedeCommessa, async (req: Request, res: Response) => {
  const { ddtNumbers, excludeName, archiveName } = req.body || {};
  if (!Array.isArray(ddtNumbers) || !ddtNumbers.length) return res.json({ duplicates: [] });
  const cercati = new Set(ddtNumbers.slice(0, 2000).map((n: unknown) => String(n).trim()).filter(Boolean));
  const d = await db();
  // L'export che si sta rifacendo non è un doppione di se stesso. `excludeName` è il "fileName" del
  // JSON così com'è (la pagina non sa più il nome corto), `archiveName` la riga dell'Archivio riaperta:
  // si esclude la chiave che /claude-to-excel userebbe, più il nome grezzo (pagine aperte da prima
  // dell'aggiornamento mandano già "<nome>.json").
  const dichiarato = typeof excludeName === 'string' && excludeName.trim() ? excludeName.trim() : undefined;
  const esclusi = [String(excludeName || '')];
  if (dichiarato || archiveName) esclusi.push((await nomiPerExport(d, req.commessa!, { fileName: dichiarato }, dichiarato, archiveName)).chiave);
  const righe = await d.q<{ nome: string; salvato_il: Date; dati: unknown }>(
    'SELECT nome, salvato_il, dati FROM ddt_export WHERE commessa = $1 AND nome <> ALL($2::text[])',
    [req.commessa, esclusi]
  );
  const duplicates: Array<{ ddt: string; file: string; savedAt: string }> = [];
  for (const r of righe) {
    for (const n of extractDdtNumbers(r.dati)) if (cercati.has(n)) duplicates.push({ ddt: n, file: r.nome, savedAt: new Date(r.salvato_il).toISOString() });
  }
  res.json({ duplicates });
});

router.post('/log-excel-validation', richiedeCommessa, async (req: Request, res: Response) => {
  const { fileName, validated } = req.body || {};
  if (!fileName) return res.status(400).json({ error: 'Nome file mancante' });
  const d = await db();
  const file = String(fileName).slice(0, 200);
  const convalidato = validated === true;
  // al download una riga "da controllare"; il pulsante "Dati convalidati" aggiorna la stessa
  const n = convalidato
    ? await d.esegui(
        `UPDATE ddt_convalide SET convalidato = true, ts = now() WHERE id = (
           SELECT id FROM ddt_convalide WHERE commessa = $1 AND file = $2 AND username = $3 ORDER BY id DESC LIMIT 1)`,
        [req.commessa, file, req.utente!.username]
      )
    : 0;
  if (!n) {
    await d.esegui('INSERT INTO ddt_convalide (utente_id, username, commessa, file, convalidato) VALUES ($1, $2, $3, $4, $5)', [
      req.utente!.id,
      req.utente!.username,
      req.commessa,
      file,
      convalidato,
    ]);
  }
  if (convalidato) await registra(d, req, { azione: 'ddt_convalidato', descrizione: file });
  res.json({ success: true, message: 'Convalida registrata' });
});

// ----------------------------------------------------------------------------- paniere
type Fonte = 'archivio' | 'upload' | 'batch' | 'chat';
const FONTI = new Set<Fonte>(['archivio', 'upload', 'batch', 'chat']);

function descriviEstrazione(dati: unknown): { sheetNames: string[]; rows: number } | { error: string } {
  if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return { error: 'non è un oggetto JSON' };
  const sheets = (dati as { sheets?: unknown }).sheets;
  if (!Array.isArray(sheets) || !sheets.length) return { error: 'manca l\'elenco dei fogli (campo "sheets")' };
  const sheetNames: string[] = [];
  let rows = 0;
  for (const s of sheets) {
    const f = s as { name?: unknown; rows?: unknown };
    sheetNames.push(typeof f.name === 'string' && f.name ? f.name : 'Foglio');
    if (Array.isArray(f.rows)) rows += f.rows.length;
  }
  return { sheetNames, rows };
}

const vocePubblica = (r: { id: string; etichetta: string; fonte: string; aggiunto_il: Date; aggiunto_da: string; fogli: string[]; righe: number; ddt: string[] }) => ({
  id: r.id,
  label: r.etichetta,
  source: r.fonte,
  addedAt: new Date(r.aggiunto_il).toISOString(),
  addedBy: r.aggiunto_da,
  sheetNames: r.fogli,
  rows: r.righe,
  ddt: r.ddt,
});

async function vociPaniere(d: Db, commessa: string) {
  return d.q<{ id: string; etichetta: string; fonte: string; aggiunto_il: Date; aggiunto_da: string; fogli: string[]; righe: number; ddt: string[] }>(
    'SELECT id, etichetta, fonte, aggiunto_il, aggiunto_da, fogli, righe, ddt FROM paniere WHERE commessa = $1 ORDER BY aggiunto_il, id',
    [commessa]
  );
}

async function daUnire(d: Db, commessa: string, ids?: string[]): Promise<MergeEntry[]> {
  const righe = await d.q<{ id: string; etichetta: string; dati: Record<string, unknown> }>(
    'SELECT id, etichetta, dati FROM paniere WHERE commessa = $1 ORDER BY aggiunto_il, id',
    [commessa]
  );
  const voluti = ids && ids.length ? new Set(ids) : null;
  return righe.filter((r) => !voluti || voluti.has(r.id)).map((r) => ({ label: r.etichetta, parsed: r.dati }));
}

async function aggiungi(d: Db, commessa: string, voce: { label: string; source: Fonte; addedBy: string; data: unknown }) {
  if (Number(await d.valore('SELECT COUNT(*) FROM paniere WHERE commessa = $1', [commessa])) >= MAX_PANIERE) {
    return { error: `Il paniere è pieno (${MAX_PANIERE} voci): unisci o svuota prima di aggiungere` };
  }
  const descr = descriviEstrazione(voce.data);
  if ('error' in descr) return { error: `Estrazione non valida: ${descr.error}` };
  const testo = JSON.stringify(voce.data);
  if (Buffer.byteLength(testo, 'utf8') > MAX_VOCE_BYTE) return { error: `Estrazione troppo grande (oltre ${MAX_VOCE_BYTE / 1024 / 1024} MB)` };
  const r = await d.uno(
    `INSERT INTO paniere (id, commessa, etichetta, fonte, aggiunto_da, fogli, righe, ddt, dati)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, etichetta, fonte, aggiunto_il, aggiunto_da, fogli, righe, ddt`,
    [crypto.randomUUID(), commessa, String(voce.label || 'estrazione').slice(0, 200), voce.source, voce.addedBy, descr.sheetNames, descr.rows, extractDdtNumbers(voce.data), testo]
  );
  return { item: vocePubblica(r as never) };
}

router.get('/paniere', richiedeCommessa, async (req: Request, res: Response) => {
  const d = await db();
  const voci = await vociPaniere(d, req.commessa!);
  const dove = new Map<string, string[]>();
  for (const v of voci) {
    for (const n of v.ddt || []) {
      const l = dove.get(n) || [];
      if (!l.includes(v.etichetta)) l.push(v.etichetta);
      dove.set(n, l);
    }
  }
  const { sheets, totalRows } = mergeSheets(await daUnire(d, req.commessa!));
  res.json({
    items: voci.map(vocePubblica),
    maxItems: MAX_PANIERE,
    preview: { sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })), totalRows, entries: voci.length },
    doppioni: [...dove.entries()].filter(([, v]) => v.length > 1).map(([ddt, v]) => ({ ddt, voci: v })),
  });
});

router.post('/paniere', richiedeCommessa, async (req: Request, res: Response) => {
  const { label, source, data } = req.body || {};
  if (data === undefined) return res.status(400).json({ error: 'Estrazione mancante' });
  const d = await db();
  const esito = await aggiungi(d, req.commessa!, {
    label: typeof label === 'string' ? label : 'estrazione',
    source: FONTI.has(source) ? source : 'upload',
    addedBy: req.utente!.username,
    data,
  });
  if ('error' in esito) return res.status(400).json({ error: esito.error });
  res.json({ item: esito.item, count: Number(await d.valore('SELECT COUNT(*) FROM paniere WHERE commessa = $1', [req.commessa])) });
});

router.post('/paniere/da-archivio', richiedeAdmin, richiedeCommessa, async (req: Request, res: Response) => {
  const nomi: unknown[] = Array.isArray(req.body?.names) ? req.body.names.slice(0, MAX_PANIERE) : [];
  if (!nomi.length) return res.status(400).json({ error: 'Nessun export indicato' });
  const d = await db();
  let aggiunti = 0;
  const scartati: Array<{ name: string; reason: string }> = [];
  for (const n of nomi) {
    const nome = String(n);
    const r = await d.uno<{ dati: Record<string, unknown> }>('SELECT dati FROM ddt_export WHERE commessa = $1 AND nome = $2', [req.commessa, nome]);
    if (!r) {
      scartati.push({ name: nome, reason: 'export non trovato' });
      continue;
    }
    const etichetta = typeof r.dati.fileName === 'string' && r.dati.fileName ? r.dati.fileName : nome;
    const esito = await aggiungi(d, req.commessa!, { label: etichetta, source: 'archivio', addedBy: req.utente!.username, data: r.dati });
    if ('error' in esito) scartati.push({ name: nome, reason: esito.error! });
    else aggiunti++;
  }
  res.json({ aggiunti, scartati, count: Number(await d.valore('SELECT COUNT(*) FROM paniere WHERE commessa = $1', [req.commessa])) });
});

router.delete('/paniere/:id', richiedeCommessa, async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const d = await db();
  const n = /^[0-9a-f-]{36}$/i.test(id) ? await d.esegui('DELETE FROM paniere WHERE commessa = $1 AND id = $2', [req.commessa, id]) : 0;
  if (!n) return res.status(404).json({ error: 'Voce non trovata nel paniere' });
  res.json({ ok: true, count: Number(await d.valore('SELECT COUNT(*) FROM paniere WHERE commessa = $1', [req.commessa])) });
});

router.delete('/paniere', richiedeCommessa, async (req: Request, res: Response) => {
  res.json({ ok: true, rimosse: await (await db()).esegui('DELETE FROM paniere WHERE commessa = $1', [req.commessa]) });
});

router.post('/paniere/unisci', richiedeCommessa, async (req: Request, res: Response) => {
  const ids = Array.isArray(req.body?.ids) && req.body.ids.length ? req.body.ids.slice(0, MAX_PANIERE).map(String) : undefined;
  const voci = await daUnire(await db(), req.commessa!, ids);
  if (!voci.length) return res.status(400).json({ error: 'Il paniere è vuoto: aggiungi almeno una estrazione' });
  const base = safeFileBase(typeof req.body?.nome === 'string' ? req.body.nome : '') || 'Tabella-unita';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const { xlsx } = await writeMergedXlsx(voci, ({ totalRows }) => `Tabella unita dal paniere — ${voci.length} estrazioni, ${totalRows} righe`);
  inviaXlsx(res, xlsx, `${base}_${stamp}.xlsx`);
});

// ----------------------------------------------------------------------------- fornitori (admin)
async function righePer(req: Request): Promise<{ commesse: string[]; righe: Consegna[] } | null> {
  const d = await db();
  const commesse = (await d.q<{ commessa: string }>('SELECT DISTINCT commessa FROM ddt_export ORDER BY commessa')).map((r) => r.commessa);
  const filtro = typeof req.query.commessa === 'string' ? req.query.commessa : '';
  if (filtro && !commesse.includes(filtro)) return null;
  const exp = await d.q<{ commessa: string; nome: string; dati: unknown }>(
    `SELECT commessa, nome, dati FROM ddt_export ${filtro ? 'WHERE commessa = $1' : ''} ORDER BY salvato_il`,
    filtro ? [filtro] : []
  );
  return { commesse, righe: exp.flatMap((e) => estraiConsegne(e.dati, e.commessa, e.nome)) };
}

const chiaveDa = (req: Request) => {
  const c = typeof req.query.chiave === 'string' ? req.query.chiave : '';
  return /^(piva|nome):.{1,200}$/.test(c) ? c : '';
};
const fmtTotali = (t: Array<{ um: string; quantita: number }>) => t.map((x) => `${x.quantita.toLocaleString('it-IT')} ${x.um || ''}`.trim()).join(' · ');

router.get('/fornitori', richiedeAdmin, async (req: Request, res: Response) => {
  const sel = await righePer(req);
  if (!sel) return res.status(404).json({ error: 'Commessa sconosciuta' });
  res.json({ commesse: sel.commesse, fornitori: riepilogoFornitori(sel.righe) });
});

router.get('/fornitori/dettaglio', richiedeAdmin, async (req: Request, res: Response) => {
  const chiave = chiaveDa(req);
  if (!chiave) return res.status(400).json({ error: 'Fornitore non valido' });
  const sel = await righePer(req);
  if (!sel) return res.status(404).json({ error: 'Commessa sconosciuta' });
  const det = dettaglioFornitore(sel.righe, chiave);
  if (!det) return res.status(404).json({ error: 'Fornitore non trovato' });
  res.json(det);
});

router.get('/fornitori/excel', richiedeAdmin, async (req: Request, res: Response) => {
  const sel = await righePer(req);
  if (!sel) return res.status(404).json({ error: 'Commessa sconosciuta' });
  const chiave = chiaveDa(req);
  let dati: { summary: string; sheets: Array<{ name: string; description: string; headers: string[]; rows: (string | number | null)[][] }> };
  let nome: string;
  if (chiave) {
    const det = dettaglioFornitore(sel.righe, chiave);
    if (!det) return res.status(404).json({ error: 'Fornitore non trovato' });
    const f = det.fornitore;
    dati = {
      summary: `${f.nome}${f.piva ? ` — P.IVA ${f.piva}` : ''} — ${f.ddt} DDT — ${fmtTotali(f.totali)}`,
      sheets: [
        {
          name: 'Consegne',
          description: 'una riga per DDT/materiale',
          headers: ['Data', 'N°DDT', 'Commessa', 'Materiale', 'Quantità', 'u.m.', 'Destinazione/WBS', 'Targa', 'Export'],
          rows: det.consegne.map((r) => [r.data, r.ddt, r.commessa, r.materiale, r.quantita, r.um, r.destinazione, r.targa, r.export]),
        },
        { name: 'Per mese', description: 'totali mensili', headers: ['Mese', 'u.m.', 'Quantità', 'DDT'], rows: det.perMese.map((m) => [m.mese, m.um, m.quantita, m.ddt]) },
        { name: 'Anomalie', description: 'da verificare (vuoto se nessuna)', headers: ['Tipo', 'Segnalazione'], rows: f.anomalie.map((a) => [a.tipo, a.testo]) },
      ],
    };
    nome = `Fornitore ${f.nome}`.slice(0, 80);
  } else {
    const elenco = riepilogoFornitori(sel.righe);
    dati = {
      summary: `Fornitori da DDT — ${elenco.length} fornitori`,
      sheets: [
        {
          name: 'Fornitori',
          description: 'riepilogo per fornitore',
          headers: ['Fornitore', 'P.IVA', 'DDT', 'Prima consegna', 'Ultima consegna', 'Totali', 'Commesse', 'Anomalie'],
          rows: elenco.map((f) => [f.nome, f.piva, f.ddt, f.prima, f.ultima, fmtTotali(f.totali), f.commesse.join(', '), f.anomalie.map((a) => a.testo).join(' | ')]),
        },
      ],
    };
    nome = 'Fornitori da DDT';
  }
  inviaXlsx(res, await ExcelService.createXlsxFromData(dati), `${nome}.xlsx`);
});

// ----------------------------------------------------------------------------- progetto WBS/SAL (salvataggio automatico)
// Uno per commessa, condiviso da chi ci lavora (come il file autosave della suite).
router.get('/project/autosave', richiedeCommessa, async (req: Request, res: Response) => {
  const r = await (await db()).uno<{ dati: unknown }>("SELECT dati FROM progetti WHERE commessa = $1 AND utente = ''", [req.commessa]);
  if (!r) return res.status(404).json({ error: 'No autosave' });
  res.json(r.dati);
});

router.post('/project/autosave', richiedeCommessa, async (req: Request, res: Response) => {
  await (await db()).esegui(
    `INSERT INTO progetti (commessa, utente, dati, aggiornato) VALUES ($1, '', $2, now())
     ON CONFLICT (commessa, utente) DO UPDATE SET dati = EXCLUDED.dati, aggiornato = now()`,
    [req.commessa, JSON.stringify(req.body || {})]
  );
  res.json({ ok: true });
});

router.delete('/project/autosave', richiedeCommessa, async (req: Request, res: Response) => {
  await (await db()).esegui("DELETE FROM progetti WHERE commessa = $1 AND utente = ''", [req.commessa]);
  res.json({ ok: true });
});

// ----------------------------------------------------------------------------- varie che la pagina chiama
router.post('/ping', (_req: Request, res: Response) => {
  res.json({ ok: true });
});
router.get('/status', (_req: Request, res: Response) => {
  res.json({ ok: true, versione: 'cloud' });
});

const GUIDE: Record<string, string> = { readme: 'GUIDA.md', manual: 'GUIDA.md', 'admin-guide': 'GUIDA_ADMIN.md' };
router.get('/docs-api/:nome', richiedeAccesso, (req: Request, res: Response) => {
  const file = GUIDE[String(req.params.nome)];
  if (!file) return res.status(404).json({ error: 'Guida non trovata' });
  if (file === 'GUIDA_ADMIN.md' && !eAdmin(req)) return res.status(403).json({ error: 'Riservato agli amministratori' });
  const p = path.resolve(__dirname, '..', '..', 'docs', file);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'Guida non trovata' });
  res.json({ content: fs.readFileSync(p, 'utf8') });
});

export default router;
