// "><(((º> sabusabu <º)))><"
/**
 * PDF firmati digitalmente, richiesta del 06/11/2026 (.p7m) e voce 122 del 01/12/2026 (.tsd, .m7m, PDF con la
 * firma dentro, .p7s rifiutato): filtro dell'upload, apertura della busta e verifica del PDF firmato col motore
 * comune shared/firma (client finto e, se l'ambiente è installato, quello vero sui file di prova), estrazione di un
 * PDF firmato dentro e la regola di checklist 'firma'.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Documento, Requisito } from '../tipi';
import { fileAmmesso, MESSAGGIO_P7S, rifiutoUpload } from '../routes/helpers';
import { valutaRequisito } from '../services/regole';
import {
  apriBusta,
  ClientFirma,
  ErroreFirma,
  FirmaDocumento,
  impostaClientFirma,
  RapportoMotore,
  sintesiFirma,
  verificaPdfFirmato,
} from '../services/firma';
import { elaboraDocumento } from '../services/estrazione';
import { aggiornaDocumento, creaDocumento, percorsoArchivio, trovaDocumento } from '../models/archivio';

// Archivio in una cartella temporanea (come in rotte.test.ts): l'estrazione scrive data/documenti.json.
jest.mock('../config', () => {
  const vero = jest.requireActual('../config');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const os = require('os'), path = require('path'), fsm = require('fs');
  return { ...vero, APP_DIR: fsm.mkdtempSync(path.join(os.tmpdir(), 'verifica-requisiti-firma-')) };
});
// pdf.js non gira sotto Jest (solo ESM): il testo nativo fallisce e si passa all'OCR, qui finto. Basta per
// provare che un PDF firmato dentro arriva a «pronto» col testo e con la firma.
jest.mock('../services/ocr', () => ({
  leggiConOcr: jest.fn(async () => ({
    pagine: [{ numero: 1, testo: 'Contratto di subappalto firmato digitalmente', confidenza: 0.9 }],
    motore: 'tesseract',
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const clientVero: ClientFirma = require('../../../shared/firma/firma.js');
const PDF = Buffer.from('%PDF-1.4\n%prova\n');
// PDF «firmato dentro» per il client finto: basta il /ByteRange, che è ciò che guarda ePdfFirmato
const PDF_FIRMATO = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Sig /ByteRange [0 100 200 300] >> endobj\n%%EOF\n');

beforeAll(() => {
  // una riga di log per documento elaborato coprirebbe l'esito dei test
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../utils/logger').default.silent = true;
});
afterAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  fs.rmSync(require('../config').APP_DIR, { recursive: true, force: true });
});

function rapporto(
  esito: RapportoMotore['esito'],
  firmatario = 'Mario Rossi',
  formato?: RapportoMotore['formato']
): RapportoMotore {
  return {
    firmato: true,
    formato,
    nome_contenuto: 'offerta.pdf',
    livelli: 1,
    esito,
    riepilogo: `Firma ${esito}: ${firmatario} (Ente di Prova S.p.A.)`,
    firme: [{
      firmatario, codice_fiscale: 'RSSMRA80A01H501U', ente_certificatore: 'Ente di Prova S.p.A.',
      tipo: 'firma digitale', esito, motivi: esito === 'valida' ? [] : ['Certificato revocato'],
      data_firma_dichiarata: '2026-11-06T10:00:00+00:00', marca_temporale: null,
    }],
  };
}

/** Client finto: conta le aperture, così si vede quando il motore non va chiamato. */
function finto(r: RapportoMotore | Error, nomeContenuto = 'offerta.pdf'): ClientFirma & { chiamate: number } {
  const c = {
    chiamate: 0,
    eBustaFirmata: (_b: Buffer, nome?: string | null) => !!nome && /\.(p7m|tsd|m7m)$/i.test(nome),
    ePdfFirmato: (b: Buffer) => b.includes('/ByteRange'),
    apri: async (b: Buffer) => {
      c.chiamate++;
      if (r instanceof Error) throw r;
      // come il motore vero: per un PDF firmato dentro il contenuto è il PDF stesso
      return { contenuto: r.formato === 'pades' ? b : PDF, nomeContenuto, rapporto: r };
    },
  };
  return c;
}

afterEach(() => impostaClientFirma(clientVero));

describe('upload', () => {
  it('ammette le buste .p7m con i mime dei programmi di firma, non gli altri formati', () => {
    expect(fileAmmesso('offerta.pdf.p7m', 'application/octet-stream')).toBe(true);
    expect(fileAmmesso('offerta.pdf.p7m', 'application/pkcs7-mime')).toBe(true);
    expect(fileAmmesso('offerta.pdf', 'application/pdf')).toBe(true);
    expect(fileAmmesso('offerta.pdf', 'application/octet-stream')).toBe(false);
    expect(fileAmmesso('offerta.docx', 'application/octet-stream')).toBe(false);
  });

  it('ammette .tsd e .m7m anche coi mime della marca temporale e del messaggio MIME', () => {
    const mimes = ['application/octet-stream', 'application/timestamped-data', 'multipart/mixed', 'application/pkcs7-mime'];
    for (const nome of ['offerta.pdf.p7m.tsd', 'offerta.pdf.m7m', 'OFFERTA.PDF.TSD']) {
      for (const mime of mimes) expect([nome, mime, fileAmmesso(nome, mime)]).toEqual([nome, mime, true]);
      expect(fileAmmesso(nome, 'text/plain')).toBe(false);
    }
    // i mime nuovi valgono solo per le buste con marca, non per un PDF o per il .p7m
    expect(fileAmmesso('offerta.pdf', 'multipart/mixed')).toBe(false);
    expect(fileAmmesso('offerta.pdf.p7m', 'multipart/mixed')).toBe(false);
    expect(rifiutoUpload('offerta.pdf.m7m', 'multipart/mixed')).toBeNull();
  });

  it('rifiuta il .p7s da solo con un messaggio che dice cosa caricare', () => {
    expect(rifiutoUpload('offerta.pdf.p7s', 'application/pkcs7-signature')).toBe(MESSAGGIO_P7S);
    expect(rifiutoUpload('OFFERTA.P7S', 'application/octet-stream')).toBe(MESSAGGIO_P7S);
    expect(MESSAGGIO_P7S).toMatch(/serve anche il documento firmato.*busta \.p7m oppure il PDF/);
    expect(rifiutoUpload('note.txt', 'text/plain')).toMatch(/^Ammessi solo PDF/);
  });
});

describe('apriBusta', () => {
  it('restituisce il PDF e la sintesi della firma', async () => {
    impostaClientFirma(finto(rapporto('valida')));
    const a = await apriBusta(Buffer.from('busta'), 'offerta.pdf.p7m');
    expect(a.mime).toBe('application/pdf');
    expect(a.contenuto).toEqual(PDF);
    expect(a.firma.esito).toBe('valida');
    expect(a.firma.firme[0]).toMatchObject({ firmatario: 'Mario Rossi', codiceFiscale: 'RSSMRA80A01H501U', marcaTemporale: false });
  });

  it('errori in parole semplici: motore assente, busta rotta, contenuto non leggibile', async () => {
    impostaClientFirma(finto(Object.assign(new Error('x'), { code: 'FIRMA_NON_INSTALLATA' })));
    await expect(apriBusta(Buffer.from('b'), 'a.pdf.p7m')).rejects.toThrow(/installa\.bat/);
    impostaClientFirma(finto(Object.assign(new Error('Firma staccata'), { code: 'BUSTA_ILLEGGIBILE' })));
    await expect(apriBusta(Buffer.from('b'), 'a.pdf.p7m')).rejects.toThrow(ErroreFirma);
    impostaClientFirma(finto(rapporto('valida'), 'relazione.docx'));
    await expect(apriBusta(Buffer.from('b'), 'relazione.docx.p7m')).rejects.toThrow(/solo PDF e immagini/);
  });
});

describe('verificaPdfFirmato (PDF con la firma dentro)', () => {
  it('restituisce la sintesi della firma col formato pades', async () => {
    impostaClientFirma(finto(rapporto('valida', 'Mario Rossi', 'pades')));
    const f = await verificaPdfFirmato(PDF_FIRMATO, 'contratto.pdf');
    expect(f).toMatchObject({ esito: 'valida', formato: 'pades' });
    expect(f!.firme[0]).toMatchObject({ firmatario: 'Mario Rossi', note: [] });
  });

  it('un errore del motore non lancia: firma senza esito, con la nota del perché', async () => {
    impostaClientFirma(finto(Object.assign(new Error('x'), { code: 'FIRMA_NON_INSTALLATA' })));
    const f = await verificaPdfFirmato(PDF_FIRMATO, 'contratto.pdf');
    expect(f).toMatchObject({ esito: null, formato: 'pades', firme: [] });
    expect(f!.note![0]).toMatch(/installa\.bat/);
    expect(f!.riepilogo).toMatch(/^PDF firmato, firma non verificata/);
    impostaClientFirma(finto(Object.assign(new Error('firma rotta'), { code: 'BUSTA_ILLEGGIBILE' })));
    expect((await verificaPdfFirmato(PDF_FIRMATO, 'contratto.pdf'))!.note![0]).toMatch(/illeggibile: firma rotta/);
  });

  it('un /ByteRange che il motore non riconosce come firma = nessuna firma', async () => {
    impostaClientFirma(finto({ ...rapporto(null), firmato: false, firme: [] }));
    expect(await verificaPdfFirmato(PDF_FIRMATO, 'modulo.pdf')).toBeNull();
  });
});

describe('estrazione di un PDF firmato dentro', () => {
  /** Un documento in archivio come lo lascia l'upload: PDF (non busta), in coda. */
  function archivia(nomeFile: string, contenuto: Buffer): string {
    const doc = creaDocumento({
      nomeFile, percorso: '', hash: `h-${nomeFile}`, mime: 'application/pdf',
      byte: contenuto.length, caricatoDa: 'test', etichette: [],
    });
    const percorso = percorsoArchivio(doc.id, nomeFile);
    fs.writeFileSync(percorso, contenuto);
    aggiornaDocumento(doc.id, { percorso });
    return doc.id;
  }

  it("salva la firma in doc.firma e legge il PDF così com'è (nessun contenuto estratto, nessuna busta)", async () => {
    impostaClientFirma(finto(rapporto('valida', 'Mario Rossi', 'pades')));
    const id = archivia('contratto-firmato.pdf', PDF_FIRMATO);
    const d = await elaboraDocumento(id);
    expect(d).toMatchObject({ stato: 'pronto', firma: { esito: 'valida', formato: 'pades' } });
    expect(d!.busta).toBeUndefined();
    expect(path.basename(d!.percorso)).toBe(`${id}.pdf`);
    expect(fs.readFileSync(d!.percorso)).toEqual(PDF_FIRMATO);
    expect(d!.pagine[0].testo).toMatch(/subappalto/);
  });

  it('motore in errore: documento pronto col testo, firma non verificata (mai stato errore)', async () => {
    impostaClientFirma(finto(Object.assign(new Error('x'), { code: 'FIRMA_NON_INSTALLATA' })));
    const id = archivia('contratto-senza-motore.pdf', PDF_FIRMATO);
    const d = await elaboraDocumento(id);
    expect(d).toMatchObject({ stato: 'pronto', firma: { esito: null, formato: 'pades' } });
    expect(d!.errore).toBeUndefined();
    expect(d!.pagine.length).toBe(1);
  });

  it('PDF senza firma: il motore non si chiama e non resta una firma vecchia', async () => {
    const c = finto(rapporto('valida', 'Mario Rossi', 'pades'));
    impostaClientFirma(c);
    const id = archivia('preventivo.pdf', PDF);
    aggiornaDocumento(id, { firma: sintesiFirma(rapporto('valida')) });
    const d = await elaboraDocumento(id);
    expect(c.chiamate).toBe(0);
    expect(d!.stato).toBe('pronto');
    expect(trovaDocumento(id)!.firma).toBeUndefined();
  });
});

describe("regola 'firma'", () => {
  const doc = (firma?: FirmaDocumento): Documento => ({
    id: 'doc_f', nomeFile: 'offerta.pdf.p7m', percorso: '', hash: 'h', mime: 'application/pdf', byte: 1,
    caricatoDa: 't', caricatoIl: new Date().toISOString(), stato: 'pronto',
    // OCR molto incerto: per le regole sul testo varrebbe 'dubbio', per la firma no
    scansione: true, pagine: [{ numero: 1, testo: 'x', confidenza: 0.1 }], etichette: [],
    busta: firma ? { percorso: '', nome: 'offerta.pdf.p7m', byte: 1 } : undefined, firma,
  });
  const req = (termini?: string[], obbligatorio = true): Requisito =>
    ({ id: 'f', codice: 'FIRMA-01', titolo: 'Firmato digitalmente', obbligatorio, regola: { tipo: 'firma', termini } });

  it('valida = ok, non valida = ko, da verificare = dubbio, senza firma = ko', () => {
    expect(valutaRequisito(req(), doc(sintesiFirma(rapporto('valida')))).esito).toBe('ok');
    expect(valutaRequisito(req(), doc(sintesiFirma(rapporto('non valida')))).esito).toBe('ko');
    expect(valutaRequisito(req(), doc(sintesiFirma(rapporto('da verificare')))).esito).toBe('dubbio');
    const senza = valutaRequisito(req(), doc());
    expect(senza.esito).toBe('ko');
    expect(senza.motivo).toMatch(/non è firmato digitalmente/);
    expect(valutaRequisito(req(undefined, false), doc()).esito).toBe('dubbio');
  });

  it('PDF firmato dentro (senza busta): la firma vale come quella di una busta', () => {
    const pades: Documento = {
      ...doc(sintesiFirma(rapporto('valida', 'Mario Rossi', 'pades'))), nomeFile: 'offerta.pdf', busta: undefined,
    };
    expect(valutaRequisito(req(), pades).esito).toBe('ok');
    expect(valutaRequisito(req(['RSSMRA80A01H501U']), pades).esito).toBe('ok');
    const nonValida = { ...pades, firma: sintesiFirma(rapporto('non valida', 'Mario Rossi', 'pades')) };
    expect(valutaRequisito(req(), nonValida).esito).toBe('ko');
    // PDF senza firma né busta: il motivo nomina anche i PDF con la firma dentro
    const senza = valutaRequisito(req(), { ...pades, firma: undefined });
    expect(senza.esito).toBe('ko');
    expect(senza.motivo).toMatch(/né busta .*né PDF con la firma dentro/);
  });

  it('PDF firmato dentro non verificato (motore assente): da controllare, anche coi firmatari attesi', async () => {
    impostaClientFirma(finto(Object.assign(new Error('x'), { code: 'FIRMA_NON_INSTALLATA' })));
    const firma = (await verificaPdfFirmato(PDF_FIRMATO, 'offerta.pdf'))!;
    const nonVerificato: Documento = { ...doc(firma), nomeFile: 'offerta.pdf', busta: undefined };
    const r = valutaRequisito(req(), nonVerificato);
    expect(r.esito).toBe('dubbio');
    expect(r.motivo).toMatch(/firma non verificata/);
    expect(valutaRequisito(req(['Mario Rossi']), nonVerificato).esito).toBe('dubbio');
  });

  it('firmatario atteso per nome o codice fiscale', () => {
    const valida = doc(sintesiFirma(rapporto('valida')));
    expect(valutaRequisito(req(['RSSMRA80A01H501U']), valida).esito).toBe('ok');
    expect(valutaRequisito(req(['rossi']), valida).valore).toBe('Mario Rossi');
    const altro = valutaRequisito(req(['Anna Bianchi']), valida);
    expect(altro.esito).toBe('ko');
    expect(altro.motivo).toMatch(/non da Anna Bianchi/);
  });
});

// Prova col motore vero (shared/firma): ente di prova creato da test_firma.py, niente rete.
// Il python è quello che userà il client durante la prova (pythonFirma: FIRMA_PYTHON, .venv-<NOMEPC>,
// .venv): un percorso fisso su .venv, quando quello arriva da un altro PC (cartella condivisa), farebbe
// partire la prova per poi fallire con "No Python at ...".
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pythonFirma } = require('../../../shared/firma/firma.js') as { pythonFirma: () => string };
const PY = pythonFirma();
const conMotore = fs.existsSync(PY) ? describe : describe.skip;
conMotore('motore vero shared/firma', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vr-firma-'));
  beforeAll(() => {
    execFileSync(PY, [path.join(__dirname, '../../../shared/firma/test_firma.py'), 'fixture', tmp]);
    fs.mkdirSync(path.join(tmp, 'ancore'));
    fs.copyFileSync(path.join(tmp, 'ente.pem'), path.join(tmp, 'ancore', 'ente.pem'));
    process.env.FIRMA_ANCORE_EXTRA = path.join(tmp, 'ancore');
    process.env.FIRMA_CACHE_DIR = path.join(tmp, 'cache');
  });
  afterAll(() => {
    delete process.env.FIRMA_ANCORE_EXTRA;
    delete process.env.FIRMA_CACHE_DIR;
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('apre la busta, verifica la firma e riconosce quella alterata', async () => {
    const busta = fs.readFileSync(path.join(tmp, 'firmato.pdf.p7m'));
    expect(clientVero.eBustaFirmata(busta, 'senza-estensione')).toBe(true);
    const a = await apriBusta(busta, 'offerta.pdf.p7m', { rete: false });
    expect(a.contenuto).toEqual(fs.readFileSync(path.join(tmp, 'documento.pdf')));
    expect(a.firma.esito).toBe('valida');
    expect(a.firma.firme[0].firmatario).toBe('Mario Rossi');
    const alterata = await apriBusta(fs.readFileSync(path.join(tmp, 'alterato.pdf.p7m')), 'x.pdf.p7m', { rete: false });
    expect(alterata.firma.esito).toBe('non valida');
  }, 60000);

  it('apre le buste .tsd e .m7m (marca temporale accanto) e le riconosce anche senza estensione', async () => {
    const pdf = fs.readFileSync(path.join(tmp, 'documento.pdf'));
    for (const [file, formato] of [['firmato.pdf.p7m.tsd', 'tsd'], ['firmato.pdf.m7m', 'm7m']]) {
      const busta = fs.readFileSync(path.join(tmp, file));
      expect(clientVero.eBustaFirmata(busta, 'senza-estensione')).toBe(true);
      const a = await apriBusta(busta, file, { rete: false });
      expect([file, a.contenuto.equals(pdf), a.mime, a.firma.esito, a.firma.formato])
        .toEqual([file, true, 'application/pdf', 'valida', formato]);
      // la marca della busta copre la firma: la data che vale è quella della marca
      expect(a.firma.firme[0]).toMatchObject({ firmatario: 'Mario Rossi', marcaTemporale: true });
    }
  }, 60000);

  it('PDF firmato dentro: riconosciuto dai byte, firma valida, regola ok; un PDF qualunque no', async () => {
    const pades = fs.readFileSync(path.join(tmp, 'pades.pdf'));
    expect(clientVero.ePdfFirmato(pades)).toBe(true);
    expect(clientVero.eBustaFirmata(pades, 'pades.pdf')).toBe(false);
    expect(clientVero.ePdfFirmato(fs.readFileSync(path.join(tmp, 'documento.pdf')))).toBe(false);
    const f = (await verificaPdfFirmato(pades, 'pades.pdf', { rete: false }))!;
    expect(f).toMatchObject({ esito: 'valida', formato: 'pades' });
    expect(f.firme[0].firmatario).toBe('Mario Rossi');
    const d: Documento = {
      id: 'doc_p', nomeFile: 'pades.pdf', percorso: '', hash: 'p', mime: 'application/pdf', byte: pades.length,
      caricatoDa: 't', caricatoIl: new Date().toISOString(), stato: 'pronto', scansione: false,
      pagine: [{ numero: 1, testo: 'x' }], etichette: [], firma: f,
    };
    const regola: Requisito = {
      id: 'f', codice: 'FIRMA-01', titolo: 'Firmato', obbligatorio: true,
      regola: { tipo: 'firma', termini: ['RSSMRA80A01H501U'] },
    };
    expect(valutaRequisito(regola, d).esito).toBe('ok');
  }, 60000);
});
