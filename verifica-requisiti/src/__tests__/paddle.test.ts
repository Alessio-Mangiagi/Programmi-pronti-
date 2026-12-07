// "><(((º> sabusabu <º)))><"
/**
 * Voce 21 (01/12/2026): PaddleOCR attraverso OCR Documenti (rotta di suite POST /api/suite/ocr, CONTRATTI §13)
 * come motore predefinito, con ripiego su Tesseract. Qui niente OCR Documenti né Tesseract veri:
 *   - suite_link finto (impostaSuiteOcr) al posto di accendi/chiama;
 *   - Tesseract finto (spy sull'adattatore) per vedere quando si ripiega e cosa si salva.
 * Si prova: la mappatura delle pagine (native senza confidenza, scansionate con la loro), la richiesta mandata,
 * i casi che fanno ripiegare (spento, 503, formato, troppe pagine, pagine mancanti) e il motore effettivo scritto
 * nel record del documento dall'estrazione.
 */
import fs from 'fs';
import { aggiornaDocumento, creaDocumento, percorsoArchivio, trovaDocumento } from '../models/archivio';
import { elaboraDocumento } from '../services/estrazione';
import { descrizioneOcr, leggiConOcr, statoMotori } from '../services/ocr';
import { impostaSuiteOcr, paddle, pagineDaRisposta, RispostaSuiteOcr, SuiteLinkOcr } from '../services/ocr/paddle';
import { tesseract } from '../services/ocr/tesseract';

// Archivio in una cartella temporanea (come in firma.test.ts) e motore scelto = paddle, qualunque cosa dica il
// config.json della cartella.
jest.mock('../config', () => {
  const vero = jest.requireActual('../config');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os'), path = require('path'), fsm = require('fs');
  return {
    ...vero,
    APP_DIR: fsm.mkdtempSync(path.join(os.tmpdir(), 'verifica-requisiti-paddle-')),
    config: { ...vero.config, motoreOcr: 'paddle' },
  };
});

// L'errore vero di suite_link (con `stato`), per provare il 503 com'è davvero.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SuiteError } = require('../../../shared/suite/suite_link.js') as {
  SuiteError: new (app: string, stato: number, messaggio: string) => Error & { stato: number };
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Risposta della rotta: pagina 1 nativa (conf 1 come la manda la rotta), 2 scansionata, 3 bianca. */
const RISPOSTA: RispostaSuiteOcr = {
  motore: 'paddle',
  nome: 'durc.pdf',
  pagine: [
    { numero: 1, nativa: true, testo: 'Documento Unico di Regolarità Contributiva', conf: 1 },
    { numero: 2, nativa: false, testo: 'Scadenza validità 31/03/2027', conf: 0.912 },
    { numero: 3, nativa: false, testo: '', conf: null },
  ],
};

/** suite_link finto: accendi e chiama registrano le chiamate e fanno quello che il test chiede. */
function suiteFinta(opz: { accesa?: boolean; risposta?: unknown; errore?: Error } = {}) {
  const finta = {
    accendi: jest.fn(async () => opz.accesa ?? true),
    chiama: jest.fn(async () => {
      if (opz.errore) throw opz.errore;
      return opz.risposta ?? RISPOSTA;
    }),
  };
  impostaSuiteOcr(finta as unknown as SuiteLinkOcr);
  return finta;
}

const PAGINE_TESSERACT = [{ numero: 1, testo: 'letto da Tesseract', confidenza: 0.8 }];
let file: string;

beforeAll(() => {
  // una riga di log per ogni lettura e ripiego coprirebbe l'esito dei test
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../utils/logger').default.silent = true;
});
afterAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  fs.rmSync(require('../config').APP_DIR, { recursive: true, force: true });
});
beforeEach(() => {
  file = percorsoArchivio('prova', 'durc.pdf');
  fs.writeFileSync(file, '%PDF-1.4\n%prova\n');
  // Tesseract finto e sempre installato, salvo i test che dicono il contrario
  jest.spyOn(tesseract, 'disponibile').mockResolvedValue(true);
  jest.spyOn(tesseract, 'leggi').mockResolvedValue(PAGINE_TESSERACT);
});
afterEach(() => jest.restoreAllMocks());

describe('modulo della suite', () => {
  it('suite_link vero si carica dal percorso relativo di src/services/ocr: PaddleOCR disponibile', async () => {
    let vero: typeof paddle | undefined;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      vero = require('../services/ocr/paddle').paddle;
    });
    expect(await vero!.disponibile()).toBe(true);
  });

  it('senza il modulo (app copiata fuori dalla suite) PaddleOCR non è disponibile e leggi lo dice', async () => {
    impostaSuiteOcr(null);
    expect(await paddle.disponibile()).toBe(false);
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/suite_link/);
  });
});

describe('pagineDaRisposta', () => {
  it('pagine native senza confidenza, scansionate con la loro, pagina bianca senza', () => {
    expect(pagineDaRisposta(RISPOSTA)).toEqual([
      { numero: 1, testo: 'Documento Unico di Regolarità Contributiva' },
      { numero: 2, testo: 'Scadenza validità 31/03/2027', confidenza: 0.912 },
      { numero: 3, testo: '' },
    ]);
  });
});

describe('adattatore paddle', () => {
  it('accende OCR Documenti, manda il file così com\'è col tetto di pagine e restituisce le pagine', async () => {
    const suite = suiteFinta();
    const pagine = await paddle.leggi(file, 'application/pdf', { pagine: 3 });
    expect(suite.accendi).toHaveBeenCalledWith('ocr');
    expect(suite.chiama).toHaveBeenCalledTimes(1);
    const [app, metodo, percorso, opzioni] = suite.chiama.mock.calls[0] as unknown as [
      string, string, string, { corpoFile: { dati: Buffer; tipo: string; nome: string }; parametri: object; timeout: number },
    ];
    expect([app, metodo, percorso]).toEqual(['ocr', 'POST', '/api/suite/ocr']);
    expect(opzioni.corpoFile.dati.equals(fs.readFileSync(file))).toBe(true);
    expect(opzioni.corpoFile).toMatchObject({ tipo: 'application/pdf', nome: 'prova.pdf' });
    // senza il parametro la rotta si fermerebbe a 30 pagine
    expect(opzioni.parametri).toEqual({ pagine: 200 });
    expect(opzioni.timeout).toBeGreaterThanOrEqual(600000);
    expect(pagine.map((p) => p.confidenza)).toEqual([undefined, 0.912, undefined]);
  });

  it('immagine PNG: una pagina scansionata', async () => {
    fs.writeFileSync(file, PNG);
    suiteFinta({ risposta: { motore: 'paddle', nome: 'foto.png', pagine: [{ numero: 1, nativa: false, testo: 'DURC', conf: 0.55 }] } });
    expect(await paddle.leggi(file, 'image/png')).toEqual([{ numero: 1, testo: 'DURC', confidenza: 0.55 }]);
  });

  it('TIFF e documenti oltre 200 pagine non partono nemmeno (vanno a Tesseract)', async () => {
    const suite = suiteFinta();
    await expect(paddle.leggi(file, 'image/tiff')).rejects.toThrow(/image\/tiff/);
    await expect(paddle.leggi(file, 'application/pdf', { pagine: 250 })).rejects.toThrow(/250 pagine/);
    expect(suite.accendi).not.toHaveBeenCalled();
  });

  it('spento e non accendibile, 503, risposta senza pagine o con pagine mancanti: errore parlante', async () => {
    suiteFinta({ accesa: false });
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/spento/);
    suiteFinta({ errore: new SuiteError('ocr', 503, 'OCR non riuscito: worker assente') });
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/\(503\): OCR non riuscito/);
    suiteFinta({ risposta: { errore: 'boh' } });
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/senza pagine/);
    suiteFinta();
    await expect(paddle.leggi(file, 'application/pdf', { pagine: 5 })).rejects.toThrow(/3 pagine su 5/);
  });

  it('connessione caduta subito (ECONNRESET appena acceso): una seconda prova, una sola', async () => {
    const caduta = () => new SuiteError('ocr', 503, 'OCR Documenti non raggiungibile (ECONNRESET): è spenta? Aprila dal portale.');
    // prima caduta, poi risponde: si legge con PaddleOCR
    const suite = suiteFinta();
    suite.chiama.mockRejectedValueOnce(caduta());
    expect(await paddle.leggi(file, 'application/pdf')).toHaveLength(3);
    expect(suite.chiama).toHaveBeenCalledTimes(2);
    expect(suite.accendi).toHaveBeenCalledTimes(2);
    // cade due volte: errore (e quindi ripiego), niente terza prova
    const sempreGiu = suiteFinta({ errore: caduta() });
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/ECONNRESET/);
    expect(sempreGiu.chiama).toHaveBeenCalledTimes(2);
    // un 503 «OCR non riuscito» non si riprova
    const worker = suiteFinta({ errore: new SuiteError('ocr', 503, 'OCR non riuscito: worker assente') });
    await expect(paddle.leggi(file, 'application/pdf')).rejects.toThrow(/worker assente/);
    expect(worker.chiama).toHaveBeenCalledTimes(1);
  });
});

describe('leggiConOcr: motore scelto paddle, ripiego su Tesseract', () => {
  it('OCR Documenti risponde: legge PaddleOCR, nessun ripiego', async () => {
    suiteFinta();
    const esito = await leggiConOcr(file, 'application/pdf');
    expect(esito.motore).toBe('paddle');
    expect(esito.ripiego).toBeUndefined();
    expect(tesseract.leggi).not.toHaveBeenCalled();
  });

  it('OCR Documenti non si accende: legge Tesseract e il motivo resta scritto', async () => {
    suiteFinta({ accesa: false });
    const esito = await leggiConOcr(file, 'application/pdf');
    expect(esito).toMatchObject({ motore: 'tesseract', pagine: PAGINE_TESSERACT });
    expect(esito.ripiego).toMatch(/^Letto con Tesseract al posto di PaddleOCR via OCR Documenti: OCR Documenti è spento/);
    expect(esito.ripiego).not.toMatch(/\.\.$/);
  });

  it('OCR Documenti risponde 503: legge Tesseract', async () => {
    suiteFinta({ errore: new SuiteError('ocr', 503, 'OCR non riuscito: worker assente') });
    const esito = await leggiConOcr(file, 'application/pdf');
    expect(esito.motore).toBe('tesseract');
    expect(esito.ripiego).toMatch(/503/);
  });

  it('modulo della suite assente: legge Tesseract', async () => {
    impostaSuiteOcr(null);
    const esito = await leggiConOcr(file, 'application/pdf');
    expect(esito.motore).toBe('tesseract');
    expect(esito.ripiego).toMatch(/non disponibile su questa macchina/);
  });

  it('PaddleOCR non legge e Tesseract non è installato: errore che dice tutti e due i motivi', async () => {
    suiteFinta({ errore: new SuiteError('ocr', 503, 'OCR non riuscito: worker assente') });
    jest.spyOn(tesseract, 'disponibile').mockResolvedValue(false);
    await expect(leggiConOcr(file, 'application/pdf')).rejects.toThrow(/worker assente.*Tesseract non è installato/);
  });

  it('motore tesseract chiesto esplicitamente: niente OCR Documenti', async () => {
    const suite = suiteFinta();
    const esito = await leggiConOcr(file, 'application/pdf', 'tesseract');
    expect(esito.motore).toBe('tesseract');
    expect(suite.accendi).not.toHaveBeenCalled();
  });
});

describe('riga di stato', () => {
  it('dice motore scelto e riserva, e cosa manca', async () => {
    suiteFinta();
    expect(descrizioneOcr(await statoMotori())).toBe('PaddleOCR via OCR Documenti, ripiego Tesseract');
    jest.spyOn(tesseract, 'disponibile').mockResolvedValue(false);
    expect(descrizioneOcr(await statoMotori())).toBe('PaddleOCR via OCR Documenti, ripiego Tesseract (non installato)');
    impostaSuiteOcr(null);
    jest.spyOn(tesseract, 'disponibile').mockResolvedValue(true);
    expect(descrizioneOcr(await statoMotori())).toBe('Tesseract (PaddleOCR via OCR Documenti non disponibile)');
    const attivo = (await statoMotori()).filter((m) => m.attivo).map((m) => m.nome);
    expect(attivo).toEqual(['paddle']);
  });
});

describe('estrazione: il documento ricorda il motore che l\'ha letto davvero', () => {
  /** Una foto (PNG): l'estrazione non passa da pdf.js, che sotto Jest non gira, e va dritta all'OCR. */
  function archiviaFoto(): string {
    const doc = creaDocumento({
      nomeFile: 'durc.png', percorso: '', hash: `h-${Date.now()}-${Math.random()}`, mime: 'image/png',
      byte: PNG.length, caricatoDa: 'test', etichette: [],
    });
    const percorso = percorsoArchivio(doc.id, 'durc.png');
    fs.writeFileSync(percorso, PNG);
    aggiornaDocumento(doc.id, { percorso });
    return doc.id;
  }

  it('ripiego: motoreOcr tesseract e nota; rielaborato con OCR Documenti acceso: paddle e nota tolta', async () => {
    const id = archiviaFoto();
    suiteFinta({ accesa: false });
    const primo = await elaboraDocumento(id);
    expect(primo).toMatchObject({ stato: 'pronto', scansione: true, motoreOcr: 'tesseract' });
    expect(primo!.notaOcr).toMatch(/Tesseract al posto di PaddleOCR/);
    expect(trovaDocumento(id)!.pagine[0].testo).toBe('letto da Tesseract');

    suiteFinta({ risposta: { motore: 'paddle', nome: 'durc.png', pagine: [{ numero: 1, nativa: false, testo: 'DURC regolare', conf: 0.93 }] } });
    await elaboraDocumento(id);
    const secondo = trovaDocumento(id)!;
    expect(secondo).toMatchObject({ stato: 'pronto', motoreOcr: 'paddle' });
    expect(secondo.notaOcr).toBeUndefined();
    expect(secondo.pagine).toEqual([{ numero: 1, testo: 'DURC regolare', confidenza: 0.93 }]);
  });
});
