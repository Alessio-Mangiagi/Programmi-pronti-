// "><(((º> sabusabu <º)))><"
// firma.test.ts — DDT firmati digitalmente in busta .p7m (06/11/2026) e, dal 01/12/2026, buste .tsd/.m7m
// (marca temporale accanto), PDF firmati dentro (PAdES) e firme staccate .p7s (rifiutate), con il client
// della firma FINTO (jest.mock di shared/firma/firma.js): niente Python, niente rete. Il motore vero lo
// prova firmaReale.test.ts. Casi:
//   - services/firmaDigitale: busta aperta, esito ridotto, errori con messaggio per l'utente; PDF firmato
//     dentro verificato senza mai bloccare;
//   - conversione singola: /prepare-claude accetta .p7m/.tsd/.m7m, dà esito e PDF estratto da allegare a
//     Claude, /claude-to-excel archivia l'esito e manda a SkyTower la busta col PDF di riserva; un PDF
//     firmato dentro ha l'esito (o l'avviso) ma nessun PDF estratto; un .p7s si rifiuta col suo messaggio;
//   - conversione automatica: le buste si aprono in jobDir/sbustati prima del motore (qui Ollama finto),
//     l'esito resta nel job, una busta rotta fa fallire solo quel file; i PDF firmati dentro si verificano
//     e basta; i .p7s della cartella si segnalano nel diario.
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { randomUUID as uuidv4 } from 'crypto';

// ── Client della firma finto ────────────────────────────────────────────────
// Una "busta" finta è un file che inizia con "P7M:" seguito dal PDF; "P7M-ROTTA" è illeggibile.
// Un PDF "firmato dentro" finto è un PDF con un /ByteRange (come lo riconosce il motore vero).
const PDF_DENTRO = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'
);
const PDF_FIRMATO = Buffer.from(
  '%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n2 0 obj << /Type /Sig /ByteRange [0 10 20 30] ' +
    '/Contents <00> >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'
);
const rapporto = {
  firmato: true,
  esito: 'valida',
  riepilogo: 'Firma valida: Mario Rossi (Ente di Prova S.p.A.), 06/11/2026',
  livelli: 1,
  nome_contenuto: 'x.pdf',
  firme: [
    {
      firmatario: 'Mario Rossi',
      codice_fiscale: 'RSSMRA80A01H501U',
      ente_certificatore: 'Ente di Prova S.p.A.',
      tipo: 'firma digitale',
      esito: 'valida',
      data_firma_dichiarata: '2026-11-06T10:00:00+00:00',
      marca_temporale: null,
      motivi: [],
    },
  ],
};
let installato = true;
const apri = jest.fn(async (buffer: Buffer, nome: string) => {
  if (!installato)
    throw Object.assign(new Error('non installato'), { code: 'FIRMA_NON_INSTALLATA' });
  if (buffer.subarray(0, 9).toString() === 'P7M-ROTTA') {
    throw Object.assign(new Error('Busta firmata illeggibile: troncata'), {
      code: 'BUSTA_ILLEGGIBILE',
    });
  }
  // PDF firmato dentro: il motore lo restituisce com'è, col rapporto (formato pades, note)
  if (buffer.subarray(0, 5).toString() === '%PDF-') {
    return {
      contenuto: buffer,
      nomeContenuto: String(nome),
      rapporto: {
        ...rapporto,
        formato: 'pades',
        nome_contenuto: String(nome),
        firme: [{ ...rapporto.firme[0], note: ['Il PDF è stato aggiornato e firmato di nuovo'] }],
      },
    };
  }
  const contenuto = buffer.subarray(4);
  const nomeContenuto = String(nome).replace(/(\.(p7m|tsd|m7m))+$/i, '');
  const formato = (/\.(tsd|m7m)$/i.exec(String(nome))?.[1] || 'p7m').toLowerCase();
  return {
    contenuto,
    nomeContenuto,
    rapporto: { ...rapporto, formato, nome_contenuto: nomeContenuto },
  };
});
jest.mock('../../../shared/firma/firma.js', () => ({
  eBustaFirmata: (b: Buffer, nome?: string) =>
    /\.(p7m|tsd|m7m)$/i.test(String(nome || '')) || b.subarray(0, 3).toString() === 'P7M',
  ePdfFirmato: (b: Buffer) =>
    b.subarray(0, 5).toString() === '%PDF-' && b.toString('latin1').includes('/ByteRange'),
  eFirmaStaccata: (n?: string) => /\.p7s$/i.test(String(n || '')),
  nomeSenzaP7m: (n: string) => String(n).replace(/(\.(p7m|tsd|m7m|p7s))+$/i, ''),
  apri: (b: Buffer, n: string) => apri(b, n),
}));

// SkyTower: si controlla cosa riceverebbe, senza chiamarla
const inviaDdtASkyTower = jest.fn(async (..._a: unknown[]) => true);
jest.mock('../services/skytower', () => ({
  ...jest.requireActual('../services/skytower'),
  inviaDdtASkyTower: (...a: unknown[]) => inviaDdtASkyTower(...a),
}));

// Motore Ollama finto: "converte" ogni PDF che trova nella cartella che gli si passa
const runOllama = jest.fn();
jest.mock('../batch/ollama', () => ({
  ...jest.requireActual('../batch/ollama'),
  runOllama: (...a: unknown[]) => runOllama(...a),
}));

import app from '../app';
import { createUser } from '../models/users';
import { getRecentActivity } from '../models/activityLog';
import { createJob, readJob, type BatchJob } from '../batch/jobs';
import { safeOutputBase, listPdfFiles } from '../batch/scritture';
import { DATA_ROOT, commessaJsonFolder, fileAmmesso, motivoRifiuto } from '../routes/helpers';
import {
  apriDdtFirmato,
  eBustaFirmata,
  eNomeFirmato,
  ErroreFirma,
  MESSAGGIO_P7S,
  nomeSenzaP7m,
  verificaPdfFirmato,
} from '../services/firmaDigitale';

const busta = Buffer.concat([Buffer.from('P7M:'), PDF_DENTRO]);
const COMMESSA = '__test_firma__';

beforeEach(() => {
  installato = true;
  apri.mockClear();
  inviaDdtASkyTower.mockClear();
});

describe('services/firmaDigitale', () => {
  it('apre la busta: PDF, nome e esito ridotto per le pagine', async () => {
    const { pdf, nomePdf, firma } = await apriDdtFirmato(busta, 'DDT 12.pdf.p7m');
    expect(pdf.equals(PDF_DENTRO)).toBe(true);
    expect(nomePdf).toBe('DDT 12.pdf');
    expect(firma.esito).toBe('valida');
    expect(firma.firmatari[0]).toMatchObject({
      nome: 'Mario Rossi',
      ente: 'Ente di Prova S.p.A.',
      tipo: 'firma digitale',
    });
    expect(firma.firmatari[0].data).toBe('2026-11-06T10:00:00+00:00');
  });

  it('busta rotta, contenuto non PDF e motore non installato danno un messaggio leggibile', async () => {
    await expect(apriDdtFirmato(Buffer.from('P7M-ROTTA'), 'x.pdf.p7m')).rejects.toThrow(
      /illeggibile/
    );
    await expect(apriDdtFirmato(Buffer.from('P7M:<xml/>'), 'fattura.xml.p7m')).rejects.toThrow(
      /non contiene un PDF/
    );
    installato = false;
    const e = await apriDdtFirmato(busta, 'x.pdf.p7m').catch((err) => err);
    expect(e).toBeInstanceOf(ErroreFirma);
    expect(e.codice).toBe('FIRMA_NON_INSTALLATA');
    expect(e.message).toMatch(/installa\.bat/);
  });

  it('riconosce la busta per nome e per contenuto; il filtro dei caricamenti ammette .p7m', () => {
    expect(eBustaFirmata(busta, 'senza-estensione')).toBe(true);
    expect(eBustaFirmata(PDF_DENTRO, 'ddt.pdf')).toBe(false);
    expect(fileAmmesso({ originalname: 'ddt.pdf.p7m', mimetype: 'application/octet-stream' })).toBe(
      true
    );
    expect(fileAmmesso({ originalname: 'ddt.p7m', mimetype: 'application/pkcs7-mime' })).toBe(true);
    expect(fileAmmesso({ originalname: 'ddt.p7m', mimetype: 'text/html' })).toBe(false);
    expect(fileAmmesso({ originalname: 'ddt.pdf', mimetype: 'application/pdf' })).toBe(true);
  });

  it('nomi in uscita ed elenco dei file del batch', () => {
    expect(safeOutputBase('DDT 12.pdf.p7m')).toBe('DDT 12');
    expect(safeOutputBase('DDT 12.pdf')).toBe('DDT 12');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddt-firma-elenco-'));
    for (const n of ['a.pdf', 'b.pdf.p7m', 'c.txt']) fs.writeFileSync(path.join(dir, n), 'x');
    expect(listPdfFiles(dir)).toEqual(['a.pdf', 'b.pdf.p7m']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('buste con la marca accanto (.tsd, .m7m): si aprono come i .p7m e i nomi si puliscono', async () => {
    const tsd = await apriDdtFirmato(busta, 'DDT 12.pdf.p7m.tsd');
    expect(tsd.pdf.equals(PDF_DENTRO)).toBe(true);
    expect(tsd.nomePdf).toBe('DDT 12.pdf');
    expect(tsd.firma.formato).toBe('tsd');
    expect((await apriDdtFirmato(busta, 'DDT 12.pdf.m7m')).firma.formato).toBe('m7m');
    expect(eNomeFirmato('DDT 12.pdf.p7m.tsd')).toBe(true);
    expect(eNomeFirmato('DDT 12.pdf.m7m')).toBe(true);
    // il .p7s non è una busta: contiene solo le firme
    expect(eNomeFirmato('DDT 12.pdf.p7s')).toBe(false);
    expect(nomeSenzaP7m('DDT 12.pdf.p7m.tsd')).toBe('DDT 12.pdf');
    expect(safeOutputBase('DDT 12.pdf.p7m.tsd')).toBe('DDT 12');
    expect(safeOutputBase('DDT 12.pdf.m7m')).toBe('DDT 12');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddt-firma-elenco-'));
    for (const n of ['a.pdf', 'b.pdf.p7m.tsd', 'c.pdf.m7m', 'd.pdf.p7s']) {
      fs.writeFileSync(path.join(dir, n), 'x');
    }
    expect(listPdfFiles(dir)).toEqual(['a.pdf', 'b.pdf.p7m.tsd', 'c.pdf.m7m']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('filtro dei caricamenti: .tsd e .m7m con i tipi che danno i sistemi, .p7s col suo messaggio', () => {
    for (const mime of ['application/octet-stream', '', 'application/timestamped-data']) {
      expect(fileAmmesso({ originalname: 'ddt.pdf.p7m.tsd', mimetype: mime })).toBe(true);
    }
    expect(fileAmmesso({ originalname: 'ddt.pdf.m7m', mimetype: 'multipart/mixed' })).toBe(true);
    expect(fileAmmesso({ originalname: 'ddt.pdf.m7m', mimetype: 'text/html' })).toBe(false);
    expect(
      motivoRifiuto({ originalname: 'ddt.pdf.p7s', mimetype: 'application/pkcs7-signature' })
    ).toBe(MESSAGGIO_P7S);
    expect(motivoRifiuto({ originalname: 'ddt.txt', mimetype: 'text/plain' })).toMatch(
      /Solo file PDF/
    );
    expect(motivoRifiuto({ originalname: 'ddt.pdf', mimetype: 'application/pdf' })).toBeNull();
  });

  it('PDF firmato dentro: esito con formato e note; motore assente = avviso, mai un errore', async () => {
    const { firma, avviso } = await verificaPdfFirmato(PDF_FIRMATO, 'DDT 9.pdf');
    expect(avviso).toBeNull();
    expect(firma?.formato).toBe('pades');
    expect(firma?.esito).toBe('valida');
    expect(firma?.firmatari[0].note).toEqual(['Il PDF è stato aggiornato e firmato di nuovo']);
    installato = false;
    const senza = await verificaPdfFirmato(PDF_FIRMATO, 'DDT 9.pdf');
    expect(senza.firma).toBeNull();
    expect(senza.avviso).toMatch(/non verificata/);
    expect(senza.avviso).toMatch(/installa\.bat/);
  });
});

describe('conversione singola con un DDT firmato', () => {
  const agent = request.agent(app);
  const username = `firma-${uuidv4().slice(0, 8)}`;

  beforeAll(async () => {
    createUser(uuidv4(), username, 'password-lunga-1', COMMESSA, 'Firma Test');
    const res = await agent.post('/auth/login').send({ username, password: 'password-lunga-1' });
    expect(res.status).toBe(200);
  });

  it('/prepare-claude apre la busta, dà esito e PDF estratto; /claude-to-excel archivia e manda a SkyTower', async () => {
    const res = await agent.post('/prepare-claude').attach('files', busta, {
      filename: 'DDT 7.pdf.p7m',
      contentType: 'application/octet-stream',
    });
    expect(res.status).toBe(200);
    expect(res.body.firma.esito).toBe('valida');
    expect(res.body.pdf_estratto).toBe(`/prepare-claude/${res.body.temp_id}/pdf`);

    // il PDF da allegare a Claude.ai è quello dentro la busta
    const pdf = await agent
      .get(res.body.pdf_estratto)
      .buffer(true)
      .parse((r, cb) => {
        const parti: Buffer[] = [];
        r.on('data', (c: Buffer) => parti.push(c));
        r.on('end', () => cb(null, Buffer.concat(parti)));
      });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).equals(PDF_DENTRO)).toBe(true);
    expect(pdf.headers['content-disposition']).toContain('DDT 7.pdf');
    // un'altra commessa (o un id inventato) non lo vede
    expect((await agent.get('/prepare-claude/0123456789abcdef0123456789abcdef/pdf')).status).toBe(
      404
    );

    // registro attività: chi ha caricato un DDT firmato e con che esito
    const ev = getRecentActivity(20).find(
      (e) => e.type === 'ddt_firmato' && e.username === username
    );
    expect(ev?.esito).toBe('valida');
    expect(ev?.dettaglio).toContain('DDT 7.pdf.p7m');

    const excel = await agent.post('/claude-to-excel').send({
      response: JSON.stringify({ sheets: [{ name: 'F', headers: ['A'], rows: [['1']] }] }),
      pdfFileName: 'DDT 7.pdf',
      temp_id: res.body.temp_id,
    });
    expect(excel.status).toBe(200);
    // l'archivio e l'invio a SkyTower sono scritti dopo la risposta: si aspetta un attimo
    for (let i = 0; i < 40 && inviaDdtASkyTower.mock.calls.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const invio = inviaDdtASkyTower.mock.calls[0][0] as Record<string, unknown>;
    expect(String(invio.pdfPath)).toMatch(/\.p7m$/);
    expect(fs.readFileSync(String(invio.pdfEstrattoPath)).equals(PDF_DENTRO)).toBe(true);
    const archiviato = JSON.parse(
      fs.readFileSync(path.join(commessaJsonFolder(COMMESSA), 'DDT 7.json'), 'utf8')
    );
    expect(archiviato.firmaDigitale.esito).toBe('valida');
  });

  it('busta rotta → 400 con il motivo; motore non installato → 400 con le istruzioni, mai 500', async () => {
    let res = await agent.post('/prepare-claude').attach('files', Buffer.from('P7M-ROTTA'), {
      filename: 'rotto.pdf.p7m',
      contentType: 'application/pkcs7-mime',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/illeggibile/);
    installato = false;
    res = await agent.post('/prepare-claude').attach('files', busta, {
      filename: 'DDT 8.pdf.p7m',
      contentType: 'application/octet-stream',
    });
    expect(res.status).toBe(400);
    // "non è pronto": vale sia per il motore assente sia per quello in installazione alla prima busta
    expect(res.body.error).toMatch(/non è pronto/);
    expect(res.body.error).toMatch(/installa\.bat/);
  });

  it('busta .tsd: esito e PDF estratto come per un .p7m, nome del PDF senza tutte le estensioni', async () => {
    const res = await agent.post('/prepare-claude').attach('files', busta, {
      filename: 'DDT 11.pdf.p7m.tsd',
      contentType: 'application/octet-stream',
    });
    expect(res.status).toBe(200);
    expect(res.body.firma.formato).toBe('tsd');
    expect(res.body.pdf_estratto).toBe(`/prepare-claude/${res.body.temp_id}/pdf`);
    const pdf = await agent.get(res.body.pdf_estratto);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-disposition']).toContain('DDT 11.pdf');
    expect(pdf.headers['content-disposition']).not.toContain('.tsd');
  });

  it('firma staccata .p7s: 400 con il messaggio che spiega cosa caricare', async () => {
    const res = await agent.post('/prepare-claude').attach('files', Buffer.from('firme'), {
      filename: 'DDT 12.pdf.p7s',
      contentType: 'application/pkcs7-signature',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(MESSAGGIO_P7S);
  });

  it('PDF firmato dentro: esito senza PDF estratto; archiviato con l’esito, a SkyTower va il PDF', async () => {
    inviaDdtASkyTower.mockClear();
    const res = await agent.post('/prepare-claude').attach('files', PDF_FIRMATO, {
      filename: 'DDT 13.pdf',
      contentType: 'application/pdf',
    });
    expect(res.status).toBe(200);
    expect(res.body.firma.formato).toBe('pades');
    expect(res.body.firma.esito).toBe('valida');
    // il PDF da allegare a Claude è quello caricato: niente PDF estratto
    expect(res.body.pdf_estratto).toBeUndefined();
    expect(apri).toHaveBeenCalledTimes(1);
    const pdf = await agent
      .get(`/prepare-claude/${res.body.temp_id}/pdf`)
      .buffer(true)
      .parse((r, cb) => {
        const parti: Buffer[] = [];
        r.on('data', (c: Buffer) => parti.push(c));
        r.on('end', () => cb(null, Buffer.concat(parti)));
      });
    expect((pdf.body as Buffer).equals(PDF_FIRMATO)).toBe(true);
    const ev = getRecentActivity(20).find(
      (e) => e.type === 'ddt_firmato' && e.dettaglio?.includes('DDT 13.pdf')
    );
    expect(ev?.esito).toBe('valida');

    const excel = await agent.post('/claude-to-excel').send({
      response: JSON.stringify({ sheets: [{ name: 'F', headers: ['A'], rows: [['1']] }] }),
      pdfFileName: 'DDT 13.pdf',
      temp_id: res.body.temp_id,
    });
    expect(excel.status).toBe(200);
    for (let i = 0; i < 40 && inviaDdtASkyTower.mock.calls.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const invio = inviaDdtASkyTower.mock.calls[0][0] as Record<string, unknown>;
    expect(fs.readFileSync(String(invio.pdfPath)).equals(PDF_FIRMATO)).toBe(true);
    expect(invio.pdfEstrattoPath).toBeUndefined();
    const archiviato = JSON.parse(
      fs.readFileSync(path.join(commessaJsonFolder(COMMESSA), 'DDT 13.json'), 'utf8')
    );
    expect(archiviato.firmaDigitale.formato).toBe('pades');
  });

  it('PDF firmato dentro col motore non pronto: il DDT si carica lo stesso, con l’avviso', async () => {
    installato = false;
    const res = await agent.post('/prepare-claude').attach('files', PDF_FIRMATO, {
      filename: 'DDT 14.pdf',
      contentType: 'application/pdf',
    });
    expect(res.status).toBe(200);
    expect(res.body.temp_id).toMatch(/^[0-9a-f]{32}$/);
    expect(res.body.firma).toBeUndefined();
    expect(res.body.avviso_firma).toMatch(/non verificata/);
  });

  it('un PDF senza firma non passa dal motore', async () => {
    const res = await agent.post('/prepare-claude').attach('files', PDF_DENTRO, {
      filename: 'DDT 15.pdf',
      contentType: 'application/pdf',
    });
    expect(res.status).toBe(200);
    expect(res.body.firma).toBeUndefined();
    expect(res.body.avviso_firma).toBeUndefined();
    expect(apri).not.toHaveBeenCalled();
  });
});

describe('conversione automatica con DDT firmati', () => {
  let tmpDir: string;
  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddt-firma-batch-'));
  });
  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(path.join(DATA_ROOT, COMMESSA), { recursive: true, force: true });
  });

  async function attendiFine(id: string): Promise<BatchJob> {
    for (let i = 0; i < 200; i++) {
      const job = readJob(COMMESSA, id);
      if (job && job.status !== 'in-attesa' && job.status !== 'in-corso') return job;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('job non concluso');
  }

  it('le buste si aprono prima del motore, l’esito resta nel job e una busta rotta fallisce da sola', async () => {
    const input = path.join(tmpDir, 'input');
    const output = path.join(tmpDir, 'output');
    fs.mkdirSync(input, { recursive: true });
    fs.writeFileSync(path.join(input, 'a.pdf'), PDF_DENTRO);
    fs.writeFileSync(path.join(input, 'b.pdf.p7m'), busta);
    fs.writeFileSync(path.join(input, 'c.pdf.p7m'), 'P7M-ROTTA');

    let visti: { inputDir: string; elaboratiDir?: string; files: string[] } | null = null;
    runOllama.mockImplementation(
      async (
        opts: { inputDir: string; elaboratiDir?: string; jsonDir: string },
        events: { onFile?: (o: unknown) => void }
      ) => {
        const files = fs.readdirSync(opts.inputDir).sort();
        visti = { inputDir: opts.inputDir, elaboratiDir: opts.elaboratiDir, files };
        fs.mkdirSync(opts.jsonDir, { recursive: true });
        const outcomes = files.map((f) => {
          // ciò che il motore legge è sempre un PDF, anche per le buste
          expect(fs.readFileSync(path.join(opts.inputDir, f)).subarray(0, 5).toString()).toBe(
            '%PDF-'
          );
          fs.writeFileSync(
            path.join(opts.jsonDir, `${safeOutputBase(f)}.json`),
            JSON.stringify({ sheets: [] })
          );
          const o = { pdfName: f, status: 'ok', outputName: `${safeOutputBase(f)}.xlsx` };
          events.onFile?.(o);
          return o;
        });
        return { outcomes, costs: [], totalUsd: 0, batchDiscount: false, canceled: false };
      }
    );

    const job = createJob({
      commessaId: COMMESSA,
      createdBy: 'tester',
      mode: 'server',
      promptId: 'ddt',
      model: 'claude-haiku-4-5',
      fallbackModel: 'claude-sonnet-5',
      useFallback: false,
      useBatchApi: false,
      force: false,
      pulisci: false,
      localOcr: false,
      ollama: true,
      mergeOutput: false,
      inputDir: input,
      outputDir: output,
    });
    const fine = await attendiFine(job.id);

    expect(visti!.inputDir).toMatch(/sbustati$/);
    expect(visti!.elaboratiDir).toBe(input);
    expect(visti!.files).toEqual(['a.pdf', 'b.pdf.p7m']);
    const b = fine.files.find((f) => f.pdfName === 'b.pdf.p7m')!;
    expect(b.status).toBe('ok');
    expect(b.firma?.esito).toBe('valida');
    const c = fine.files.find((f) => f.pdfName === 'c.pdf.p7m')!;
    expect(c.status).toBe('fallito');
    expect(c.reason).toMatch(/illeggibile/);
    expect(fine.files.find((f) => f.pdfName === 'a.pdf')!.firma).toBeUndefined();
    expect(fine.status).toBe('completato');
    expect(fine.log.join('\n')).toContain('b.pdf.p7m — Firma valida');

    // archivio: esito della firma nell'export (scritto in coda, dopo la fine del job: si aspetta il file);
    // SkyTower riceve la busta e il PDF di riserva
    const fileB = path.join(commessaJsonFolder(COMMESSA), 'b.json');
    for (let i = 0; i < 80 && !fs.existsSync(fileB); i++)
      await new Promise((r) => setTimeout(r, 25));
    const archiviato = JSON.parse(fs.readFileSync(fileB, 'utf8'));
    expect(archiviato.firmaDigitale.esito).toBe('valida');
    const invioB = inviaDdtASkyTower.mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .find((o) => String(o.pdfPath).endsWith('b.pdf.p7m'))!;
    expect(String(invioB.pdfEstrattoPath)).toMatch(/sbustati[\\/]b\.pdf\.p7m$/);
  });

  it('senza buste nel lotto il motore legge la cartella di sempre', async () => {
    const input = path.join(tmpDir, 'solo-pdf');
    fs.mkdirSync(input, { recursive: true });
    fs.writeFileSync(path.join(input, 'x.pdf'), PDF_DENTRO);
    let letta = '';
    runOllama.mockImplementation(async (opts: { inputDir: string }) => {
      letta = opts.inputDir;
      return { outcomes: [], costs: [], totalUsd: 0, batchDiscount: false, canceled: false };
    });
    const job = createJob({
      commessaId: COMMESSA,
      createdBy: 'tester',
      mode: 'server',
      promptId: 'ddt',
      model: 'claude-haiku-4-5',
      fallbackModel: 'claude-sonnet-5',
      useFallback: false,
      useBatchApi: false,
      force: false,
      pulisci: false,
      localOcr: false,
      ollama: true,
      mergeOutput: false,
      inputDir: input,
      outputDir: path.join(tmpDir, 'out2'),
    });
    await attendiFine(job.id);
    expect(letta).toBe(input);
  });

  // Motore Ollama finto che "converte" tutto ciò che trova (come nel primo caso, senza controlli)
  function motoreCheConverte(visti: string[]) {
    runOllama.mockImplementation(
      async (
        opts: { inputDir: string; jsonDir: string },
        events: { onFile?: (o: unknown) => void }
      ) => {
        const files = fs.readdirSync(opts.inputDir).filter((f) => /\.(pdf|p7m|tsd|m7m)$/i.test(f));
        visti.push(opts.inputDir, ...files);
        fs.mkdirSync(opts.jsonDir, { recursive: true });
        const outcomes = files.sort().map((f) => {
          fs.writeFileSync(
            path.join(opts.jsonDir, `${safeOutputBase(f)}.json`),
            JSON.stringify({ sheets: [] })
          );
          const o = { pdfName: f, status: 'ok', outputName: `${safeOutputBase(f)}.xlsx` };
          events.onFile?.(o);
          return o;
        });
        return { outcomes, costs: [], totalUsd: 0, batchDiscount: false, canceled: false };
      }
    );
  }
  // L'archivio è scritto in coda dopo la fine del job: si aspetta che ci sia, altrimenti la pulizia di
  // afterAll toglie la cartella sotto le scritture ancora in volo
  async function attendiArchivio(nomi: string[]): Promise<void> {
    const cartella = commessaJsonFolder(COMMESSA);
    for (let i = 0; i < 80 && !nomi.every((n) => fs.existsSync(path.join(cartella, n))); i++)
      await new Promise((r) => setTimeout(r, 25));
  }
  const opzioniJob = (input: string, output: string) => ({
    commessaId: COMMESSA,
    createdBy: 'tester',
    mode: 'server' as const,
    promptId: 'ddt',
    model: 'claude-haiku-4-5',
    fallbackModel: 'claude-sonnet-5',
    useFallback: false,
    useBatchApi: false,
    force: false,
    pulisci: false,
    localOcr: false,
    ollama: true,
    mergeOutput: false,
    inputDir: input,
    outputDir: output,
  });

  it('.tsd e .m7m si aprono come i .p7m, il PDF firmato dentro si verifica soltanto, il .p7s si segnala', async () => {
    const input = path.join(tmpDir, 'nuovi-formati');
    fs.mkdirSync(input, { recursive: true });
    fs.writeFileSync(path.join(input, 'd.pdf.p7m.tsd'), busta);
    fs.writeFileSync(path.join(input, 'e.pdf.m7m'), busta);
    fs.writeFileSync(path.join(input, 'f.pdf'), PDF_FIRMATO);
    fs.writeFileSync(path.join(input, 'g.pdf.p7s'), 'firme');
    const visti: string[] = [];
    motoreCheConverte(visti);
    const fine = await attendiFine(createJob(opzioniJob(input, path.join(tmpDir, 'out3'))).id);

    // con buste nel lotto il motore legge sbustati/, dove il PDF firmato dentro è copiato com'è
    expect(visti[0]).toMatch(/sbustati$/);
    expect(visti.slice(1)).toEqual(['d.pdf.p7m.tsd', 'e.pdf.m7m', 'f.pdf']);
    expect(fs.readFileSync(path.join(visti[0], 'd.pdf.p7m.tsd')).equals(PDF_DENTRO)).toBe(true);
    expect(fs.readFileSync(path.join(visti[0], 'f.pdf')).equals(PDF_FIRMATO)).toBe(true);
    const per = (n: string) => fine.files.find((f) => f.pdfName === n)!;
    expect(per('d.pdf.p7m.tsd').firma?.formato).toBe('tsd');
    expect(per('e.pdf.m7m').firma?.formato).toBe('m7m');
    expect(per('f.pdf').firma?.formato).toBe('pades');
    expect(per('f.pdf').status).toBe('ok');
    // il .p7s non è un file del lavoro, ma il diario dice perché
    expect(fine.files.some((f) => f.pdfName === 'g.pdf.p7s')).toBe(false);
    expect(fine.log.join('\n')).toContain('g.pdf.p7s');
    expect(fine.log.join('\n')).toContain(MESSAGGIO_P7S);
    expect(fine.status).toBe('completato');

    // SkyTower: la busta .tsd col PDF di riserva, il PDF firmato dentro da solo
    const invii = () => inviaDdtASkyTower.mock.calls.map((c) => c[0] as Record<string, unknown>);
    for (
      let i = 0;
      i < 80 && invii().filter((o) => /nuovi-formati/.test(String(o.pdfPath))).length < 3;
      i++
    )
      await new Promise((r) => setTimeout(r, 25));
    const invioD = invii().find((o) => String(o.pdfPath).endsWith('d.pdf.p7m.tsd'))!;
    expect(String(invioD.pdfEstrattoPath)).toMatch(/sbustati[\\/]d\.pdf\.p7m\.tsd$/);
    const invioF = invii().find((o) => String(o.pdfPath).endsWith('f.pdf'))!;
    expect(invioF.pdfEstrattoPath).toBeUndefined();
    // l'esito del PDF firmato dentro resta nell'export archiviato, come per le buste
    await attendiArchivio(['d.json', 'e.json', 'f.json']);
    const archiviato = JSON.parse(
      fs.readFileSync(path.join(commessaJsonFolder(COMMESSA), 'f.json'), 'utf8')
    );
    expect(archiviato.firmaDigitale.formato).toBe('pades');
  });

  it('solo PDF firmati dentro: il motore legge la cartella di sempre; motore della firma assente = avviso', async () => {
    const input = path.join(tmpDir, 'solo-pades');
    fs.mkdirSync(input, { recursive: true });
    fs.writeFileSync(path.join(input, 'h.pdf'), PDF_FIRMATO);
    fs.writeFileSync(path.join(input, 'i.pdf'), PDF_FIRMATO);
    installato = false;
    const visti: string[] = [];
    motoreCheConverte(visti);
    const fine = await attendiFine(createJob(opzioniJob(input, path.join(tmpDir, 'out4'))).id);
    expect(visti[0]).toBe(input);
    // il DDT si converte lo stesso, senza esito; l'avviso lungo compare una volta sola
    expect(fine.files.every((f) => f.status === 'ok' && !f.firma)).toBe(true);
    const diario = fine.log.join('\n');
    expect(diario).toMatch(/h\.pdf — Firma dentro il PDF non verificata/);
    expect(diario).toContain('i.pdf — firma dentro il PDF non verificata (come sopra)');
    expect(fine.status).toBe('completato');
    await attendiArchivio(['h.json', 'i.json']);
  });
});
