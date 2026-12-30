// "><(((º> sabusabu <º)))><"
// firmaReale.test.ts — DDT firmati con il motore della firma VERO (shared/firma, Python in .venv o, se la
// cartella è condivisa fra due PC, in .venv-<NOMEPC>: lo sceglie pythonFirma del client comune):
// le buste le crea shared/firma/test_firma.py con un ente certificatore di prova, che si passa come
// certificato di fiducia (FIRMA_ANCORE_EXTRA). Niente rete (DDT_FIRMA_RETE=0) e cache degli elenchi in
// una cartella temporanea. Se il motore non è installato (shared\firma\installa.bat) il test si salta.
// Dal 01/12/2026 anche le buste con la marca accanto (.tsd, .m7m), il PDF firmato dentro (pades.pdf) e il
// riconoscimento della firma staccata .p7s, che il Lettore DDT rifiuta.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  apriDdtFirmato,
  eBustaFirmata,
  eFirmaStaccata,
  ePdfFirmato,
  nomeSenzaP7m,
  verificaPdfFirmato,
} from '../services/firmaDigitale';

const CARTELLA_FIRMA = path.resolve(__dirname, '..', '..', '..', 'shared', 'firma');
// Lo stesso python che userà il client durante la prova (FIRMA_PYTHON, .venv-<NOMEPC>, .venv): un
// percorso fisso su .venv, quando quello è di un altro PC, farebbe partire la prova per poi fallire
// con "No Python at ...".
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pythonFirma } = require('../../../shared/firma/firma.js') as { pythonFirma: () => string };
const PYTHON = pythonFirma();
const conMotore = fs.existsSync(PYTHON) ? describe : describe.skip;

conMotore('motore della firma vero', () => {
  let tmp: string;
  const vecchie: Record<string, string | undefined> = {};

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ddt-firma-vera-'));
    execFileSync(PYTHON, [path.join(CARTELLA_FIRMA, 'test_firma.py'), 'fixture', tmp]);
    const ancore = path.join(tmp, 'ancore');
    fs.mkdirSync(ancore);
    fs.copyFileSync(path.join(tmp, 'ente.pem'), path.join(ancore, 'ente.pem'));
    const nuove = {
      FIRMA_ANCORE_EXTRA: ancore,
      FIRMA_CACHE_DIR: path.join(tmp, 'cache'),
      DDT_FIRMA_RETE: '0',
    };
    for (const [k, v] of Object.entries(nuove)) {
      vecchie[k] = process.env[k];
      process.env[k] = v;
    }
  });
  afterAll(() => {
    for (const [k, v] of Object.entries(vecchie)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('apre la busta vera: PDF dentro, firma digitale valida di Mario Rossi', async () => {
    const busta = fs.readFileSync(path.join(tmp, 'firmato.pdf.p7m'));
    expect(eBustaFirmata(busta, 'senza-estensione')).toBe(true);
    const { pdf, nomePdf, firma } = await apriDdtFirmato(busta, 'DDT 3.pdf.p7m');
    expect(pdf.equals(fs.readFileSync(path.join(tmp, 'documento.pdf')))).toBe(true);
    expect(nomePdf).toBe('DDT 3.pdf');
    expect(firma.esito).toBe('valida');
    expect(firma.firmatari[0]).toMatchObject({
      nome: 'Mario Rossi',
      tipo: 'firma digitale',
      codiceFiscale: 'RSSMRA80A01H501U',
    });
  }, 60_000);

  it('documento alterato dopo la firma: si legge lo stesso, ma la firma è NON valida', async () => {
    const { pdf, firma } = await apriDdtFirmato(
      fs.readFileSync(path.join(tmp, 'alterato.pdf.p7m')),
      'x.pdf.p7m'
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(firma.esito).toBe('non valida');
    expect(firma.riepilogo).toMatch(/modificato dopo la firma/);
  }, 60_000);

  it.each([
    ['firmato.pdf.p7m.tsd', 'DDT 4.pdf.p7m.tsd', 'tsd'],
    ['firmato.pdf.m7m', 'DDT 4.pdf.m7m', 'm7m'],
  ])(
    'busta con la marca accanto (%s): PDF dentro e firma valida',
    async (file, nome, formato) => {
      const busta = fs.readFileSync(path.join(tmp, file));
      // riconosciuta anche dal contenuto, senza l'estensione
      expect(eBustaFirmata(busta, 'senza-estensione')).toBe(true);
      const { pdf, nomePdf, firma } = await apriDdtFirmato(busta, nome);
      expect(pdf.equals(fs.readFileSync(path.join(tmp, 'documento.pdf')))).toBe(true);
      expect(nomePdf).toBe('DDT 4.pdf');
      expect(firma.formato).toBe(formato);
      expect(firma.esito).toBe('valida');
      expect(firma.firmatari[0].nome).toBe('Mario Rossi');
    },
    60_000
  );

  it('PDF firmato dentro: riconosciuto, verificato, e il PDF da leggere resta lui', async () => {
    const pades = fs.readFileSync(path.join(tmp, 'pades.pdf'));
    expect(ePdfFirmato(pades)).toBe(true);
    expect(eBustaFirmata(pades, 'pades.pdf')).toBe(false);
    expect(ePdfFirmato(fs.readFileSync(path.join(tmp, 'documento.pdf')))).toBe(false);
    const { firma, avviso } = await verificaPdfFirmato(pades, 'DDT 5.pdf');
    expect(avviso).toBeNull();
    expect(firma?.formato).toBe('pades');
    expect(firma?.esito).toBe('valida');
    expect(firma?.firmatari[0]).toMatchObject({ nome: 'Mario Rossi', tipo: 'firma digitale' });
  }, 60_000);

  it('firma staccata .p7s: riconosciuta dal nome, e il nome del documento si ricava', () => {
    expect(eFirmaStaccata('documento.pdf.p7s')).toBe(true);
    expect(eFirmaStaccata('documento.pdf.p7m')).toBe(false);
    expect(nomeSenzaP7m('documento.pdf.p7s')).toBe('documento.pdf');
    expect(nomeSenzaP7m('firmato.pdf.p7m.tsd')).toBe('firmato.pdf');
  });
});
