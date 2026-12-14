// "><(((º> sabusabu <º)))><"
// nomiExport.test.ts — Nome degli export del flusso manuale e scrittura che fallisce senza far cadere
// il server.
//
// Caso reale (14/12/2026): 19 PDF dello stesso fornitore allegati insieme a Claude.ai. Claude riporta
// in "fileName" i 19 nomi uniti da " + " (oltre 1.000 caratteri): Windows non scrive un file con un
// nome più lungo di 255, la copia JSON dell'archivio falliva con ENOENT e, peggio, la promessa
// lasciata da writeFileAtomicSerial (il `.finally` di pulizia della coda) restava rifiutata senza
// nessuno ad ascoltarla: `unhandledRejection` → process.exit(1). Il server moriva a metà richiesta e
// la pagina mostrava «NetworkError when attempting to fetch resource».
//
// Qui si prova che: (1) una scrittura fallita non lascia promesse rifiutate in giro; (2) il nome
// dell'export non supera mai i 10 caratteri (regola dell'utente, nomeExportSicuro: sigla + impronta)
// e resta lo stesso per lo stesso documento; (3) /claude-to-excel con un nome enorme risponde,
// archivia il JSON e dice alla pagina il nome usato; (4) un nome con i punti dentro
// («2026.11_FORNITORE (19 file)») non viene più troncato al primo pezzo («2026»).

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { randomUUID as uuidv4 } from 'crypto';
import app from '../app';
import { createUser, deleteUser, listUsers } from '../models/users';
import {
  commessaJsonFolder,
  LUNGHEZZA_MAX_NOME_EXPORT,
  nomeExportSicuro,
  writeFileAtomicSerial,
} from '../routes/helpers';

describe('writeFileAtomicSerial', () => {
  it('una scrittura fallita rifiuta la promessa restituita e nessun’altra', async () => {
    const nonGestite: unknown[] = [];
    const ascolta = (e: unknown) => nonGestite.push(e);
    process.on('unhandledRejection', ascolta);
    try {
      // cartella che non esiste: writeFile del file temporaneo dà ENOENT, come col nome troppo lungo
      const destinazione = path.join(os.tmpdir(), `ddt-non-esiste-${uuidv4()}`, 'export.json');
      await expect(writeFileAtomicSerial(destinazione, '{}')).rejects.toThrow(/ENOENT/);
      // unhandledRejection parte dopo lo svuotamento dei microtask: si lascia passare un giro di eventi
      await new Promise((r) => setTimeout(r, 50));
      expect(nonGestite).toEqual([]);
    } finally {
      process.off('unhandledRejection', ascolta);
    }
  });

  it('dopo una scrittura fallita sullo stesso file la successiva riesce', async () => {
    const dir = path.join(os.tmpdir(), `ddt-coda-${uuidv4()}`);
    const file = path.join(dir, 'export.json');
    await expect(writeFileAtomicSerial(file, 'a')).rejects.toThrow();
    fs.mkdirSync(dir, { recursive: true });
    try {
      await writeFileAtomicSerial(file, 'b');
      expect(fs.readFileSync(file, 'utf8')).toBe('b');
      // nessun file temporaneo lasciato accanto
      expect(fs.readdirSync(dir)).toEqual(['export.json']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('nomeExportSicuro', () => {
  // Regola dell'utente (14/12/2026): nomi il più corto possibile, mai oltre i 10 caratteri.
  it('la regola è 10 caratteri, estensione esclusa', () => {
    expect(LUNGHEZZA_MAX_NOME_EXPORT).toBe(10);
  });

  it('un nome già corto resta com’è: via l’estensione vera e i caratteri vietati da Windows', () => {
    expect(nomeExportSicuro('DDT 001.pdf')).toBe('DDT 001');
    expect(nomeExportSicuro('DDT 001.PDF')).toBe('DDT 001');
    expect(nomeExportSicuro('riepilogo.xlsx')).toBe('riepilogo');
    expect(nomeExportSicuro('bolla|n*3?.pdf')).toBe('bolla_n_3_');
    expect(nomeExportSicuro('../../etc/passwd.json')).toBe('passwd');
    expect(nomeExportSicuro('1234567890.pdf')).toBe('1234567890'); // 10 esatti: non si tocca
  });

  it('un nome oltre i 10 caratteri diventa sigla di 4 lettere + 6 caratteri di impronta', () => {
    const vinci = nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf')!;
    expect(vinci).toMatch(/^VINC[0-9a-z]{6}$/);
    // la sigla è la prima parola vera: date, numeri di DDT e codici di una o due lettere si saltano
    expect(nomeExportSicuro('2026.11.03_3460_SICILIANA_PREFABBRICATI_CEMENTO.pdf')).toMatch(
      /^SICI[0-9a-z]{6}$/
    );
    // «DDT» c'è in quasi tutti i nomi e non distingue niente: si prende la parola dopo
    expect(nomeExportSicuro('DDT Calcestruzzi Etnei 31-10-2026.pdf')).toMatch(/^CALC[0-9a-z]{6}$/);
    // accenti tolti (il nome va anche a SkyTower e al Magazzino), sigla di riserva senza parole
    expect(nomeExportSicuro('2026-11 Società Èdile.pdf')).toMatch(/^SOCI[0-9a-z]{6}$/);
    expect(nomeExportSicuro('2026.11.03_3460_0012.pdf')).toMatch(/^DDT[0-9a-z]{6}$/);
  });

  it('i punti dentro al nome non sono un’estensione', () => {
    // prima «2026.11_… (19 file)» diventava «2026» (tutti i riepiloghi del mese in 2026.json) e
    // «…CS_03.13» perdeva il «.13»: con o senza «.pdf» il documento è lo stesso e il nome pure
    expect(
      nomeExportSicuro('2026.11_SICILIANA_PREFABBRICATI_CEMENTO_DDT3460-3862 (19 file)')
    ).toMatch(/^SICI[0-9a-z]{6}$/);
    expect(nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13')).toBe(
      nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf')
    );
    expect(nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13')).not.toBe(
      nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03')
    );
  });

  it('nome vuoto o non testo → undefined (il chiamante usa il nome con la data)', () => {
    expect(nomeExportSicuro('')).toBeUndefined();
    expect(nomeExportSicuro('   ')).toBeUndefined();
    expect(nomeExportSicuro('.pdf')).toBeUndefined();
    expect(nomeExportSicuro(undefined)).toBeUndefined();
    expect(nomeExportSicuro(42)).toBeUndefined();
  });

  it('stesso documento → stesso nome; documenti diversi → nomi diversi, anche se cominciano uguale', () => {
    // Il nome è la chiave del registro consegne, del Magazzino e di SkyTower: riesportare lo stesso
    // lotto deve aggiornare il suo blocco, un lotto diverso non deve cancellare quello di prima.
    const pdf = (n: number) =>
      `2026.11.${String(n).padStart(2, '0')}_Vinci_F_T_Aggregato__CS_03.13.pdf`;
    const lottoA = Array.from({ length: 19 }, (_, i) => pdf(i + 1)).join(' + ');
    const lottoB = Array.from({ length: 19 }, (_, i) => pdf(i + 2)).join(' + ');
    const a = nomeExportSicuro(lottoA)!;
    expect(a).toMatch(/^VINC[0-9a-z]{6}$/);
    expect(nomeExportSicuro(lottoA)).toBe(a);
    expect(nomeExportSicuro(lottoB)).not.toBe(a);
    // tagliare a 10 caratteri non sarebbe bastato: i DDT dello stesso giorno cominciano tutti uguale
    const delGiorno = ['Vinci_CS_03.13', 'Vinci_CS_08.18', 'Ecoin_Misto', 'DESCAT_Misto'].map((n) =>
      nomeExportSicuro(`2026.11.03_${n}.pdf`)!
    );
    expect(new Set(delGiorno).size).toBe(delGiorno.length);
  });

  it('nessun nome supera mai i 10 caratteri, e il nome prodotto non cambia se lo si ripassa', () => {
    const nomi = [
      'DDT 001.pdf',
      '2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf',
      '2026_10_01_31_DESCAT_Misto_Granulometrico_CS_07_17.pdf + 2026_10_01_31_DESCAT_Misto.pdf',
      'Cls Sicilia febbraio.json',
      `${'x'.repeat(400)}. `,
      'àèìòù '.repeat(30),
    ];
    for (const n of nomi) {
      const corto = nomeExportSicuro(n)!;
      expect(corto.length).toBeLessThanOrEqual(10);
      expect(corto).not.toMatch(/[. ]$/); // Windows rifiuta i nomi che finiscono con punto o spazio
      // la pagina, riaprendo un export dall'archivio, rimanda «<nome>.json»: deve restare lo stesso file
      expect(nomeExportSicuro(`${corto}.json`)).toBe(corto);
    }
  });
});

describe('/claude-to-excel con nomi difficili', () => {
  const UTENTE = `test-nomi-${uuidv4()}`;
  const PW = 'test-password-123';
  const COMMESSA = '__test_nomi_export__';
  const agent = request.agent(app);

  /** Aspetta che il file compaia in archivio: la copia JSON si scrive in coda alla risposta. */
  const aspettaFile = async (nome: string): Promise<boolean> => {
    const file = path.join(commessaJsonFolder(COMMESSA), nome);
    for (let i = 0; i < 60; i++) {
      if (fs.existsSync(file)) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };

  const dati = (fileName: string, ddt: string) => ({
    fileName,
    summary: 'prova',
    // intestazione «N°DDT»: è quella che services/ddtArchive legge per il controllo dei duplicati
    sheets: [{ name: 'F1', headers: ['N°DDT', 'm³'], rows: [[ddt, 8]] }],
  });

  beforeAll(async () => {
    createUser(uuidv4(), UTENTE, PW, COMMESSA, 'Utente nomi export');
    expect((await agent.post('/auth/login').send({ username: UTENTE, password: PW })).status).toBe(
      200
    );
  });

  afterAll(() => {
    for (const u of listUsers()) if (u.username === UTENTE) deleteUser(u.id);
    fs.rmSync(path.dirname(commessaJsonFolder(COMMESSA)), { recursive: true, force: true });
  });

  it('19 nomi di PDF uniti (oltre 1.000 caratteri): risponde, archivia e dice il nome usato', async () => {
    const lungo = Array.from(
      { length: 19 },
      (_, i) =>
        `2026.11.${String(i + 1).padStart(2, '0')}_3${460 + i}_SICILIANA_PREFABBRICATI_CEMENTO.pdf`
    ).join(' + ');
    expect(lungo.length).toBeGreaterThan(1000);

    const res = await agent
      .post('/claude-to-excel')
      .send({ response: JSON.stringify(dati(lungo, '3460')) });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);

    const base = nomeExportSicuro(lungo)!;
    expect(base).toMatch(/^SICI[0-9a-z]{6}$/);
    // la pagina usa questo nome per il download, per la convalida e per lo storico
    expect(decodeURIComponent(res.headers['x-export-name'])).toBe(`${base}.xlsx`);
    expect(await aspettaFile(`${base}.json`)).toBe(true);

    // il server è ancora in piedi e il controllo duplicati riconosce l'export come «se stesso»
    const dup = await agent
      .post('/ddt-check-duplicates')
      .send({ ddtNumbers: ['3460'], excludeName: lungo });
    expect(dup.status).toBe(200);
    expect(dup.body.duplicates).toEqual([]);
    // …mentre da un altro export lo stesso DDT risulta già estratto
    const altro = await agent
      .post('/ddt-check-duplicates')
      .send({ ddtNumbers: ['3460'], excludeName: 'altro.pdf' });
    expect(altro.body.duplicates.map((d: { file: string }) => d.file)).toEqual([`${base}.json`]);
  });

  it('un riepilogo «2026.11_… (19 file)» ha un nome corto suo, non 2026.json; quello intero resta dentro', async () => {
    const nome = '2026.11_SICILIANA_PREFABBRICATI_CEMENTO_DDT3460-3862 (19 file)';
    const res = await agent
      .post('/claude-to-excel')
      .send({ response: JSON.stringify(dati(nome, '3862')) });
    expect(res.status).toBe(200);
    const corto = nomeExportSicuro(nome)!;
    expect(corto.length).toBeLessThanOrEqual(10);
    expect(decodeURIComponent(res.headers['x-export-name'])).toBe(`${corto}.xlsx`);
    expect(await aspettaFile(`${corto}.json`)).toBe(true);
    expect(fs.existsSync(path.join(commessaJsonFolder(COMMESSA), '2026.json'))).toBe(false);
    // il nome intero non si perde: l'Archivio DDT lo legge dal campo fileName dell'export
    const archiviato = JSON.parse(
      fs.readFileSync(path.join(commessaJsonFolder(COMMESSA), `${corto}.json`), 'utf8')
    );
    expect(archiviato.fileName).toBe(nome);
  });

  // Export archiviati prima della regola dei 10 caratteri: tengono il nome lungo come chiave, sennò
  // riscaricandoli il registro consegne li conterebbe due volte (services/chiaveExport).
  describe('export già in archivio col nome di prima', () => {
    const cartella = () => commessaJsonFolder(COMMESSA);
    const elenco = () => fs.readdirSync(cartella()).sort();

    it('riscaricato dall’Archivio aggiorna il suo file: nessun doppione, Excel col nome corto', async () => {
      const vecchio = 'Calcestruzzi Sicilia marzo.json';
      const contenuto = { sheets: dati('', '7001').sheets }; // senza fileName, come gli export più vecchi
      fs.writeFileSync(path.join(cartella(), vecchio), JSON.stringify(contenuto));
      const prima = elenco();

      // la scheda Archivio rimanda il contenuto e, come nome, quello del file
      const res = await agent
        .post('/claude-to-excel')
        .send({ response: JSON.stringify(contenuto), pdfFileName: vecchio });
      expect(res.status).toBe(200);
      expect(decodeURIComponent(res.headers['x-export-name'])).toMatch(/^CALC[0-9a-z]{6}\.xlsx$/);
      await new Promise((r) => setTimeout(r, 400));
      expect(elenco()).toEqual(prima);

      // e nel controllo duplicati non risulta doppione di se stesso
      const dup = await agent
        .post('/ddt-check-duplicates')
        .send({ ddtNumbers: ['7001'], excludeName: vecchio });
      expect(dup.body.duplicates).toEqual([]);
    });

    it('«2026.json» della regola vecchia: stesso riepilogo lo riusa, un altro riepilogo no', async () => {
      // la regola di prima tagliava «2026.11_… (19 file)» a «2026»: riepiloghi diversi, stesso file
      const siciliana = dati('2026.11_SICILIANA_BETON_DDT100-119 (19 file)', '7100');
      const altroFornitore = dati('2026.11_VINCI_AGGREGATI_DDT200-219 (19 file)', '7200');
      fs.writeFileSync(path.join(cartella(), '2026.json'), JSON.stringify(siciliana));
      const prima = elenco();

      expect(
        (await agent.post('/claude-to-excel').send({ response: JSON.stringify(siciliana) })).status
      ).toBe(200);
      await new Promise((r) => setTimeout(r, 400));
      expect(elenco()).toEqual(prima); // riusato 2026.json

      expect(
        (await agent.post('/claude-to-excel').send({ response: JSON.stringify(altroFornitore) }))
          .status
      ).toBe(200);
      const suo = `${nomeExportSicuro(altroFornitore.fileName)}.json`;
      expect(await aspettaFile(suo)).toBe(true);
      // il riepilogo dell'altro fornitore non ha toccato 2026.json
      const rimasto = JSON.parse(fs.readFileSync(path.join(cartella(), '2026.json'), 'utf8'));
      expect(rimasto.fileName).toBe(siciliana.fileName);
    });
  });

  it('il nome di un PDF caricato nella pagina (pdfFileName) segue la stessa regola', async () => {
    const res = await agent.post('/claude-to-excel').send({
      response: JSON.stringify({ sheets: dati('', '9001').sheets }),
      pdfFileName: '2026.11.09_Ecoin_Misto_Cementato_CS_03.13.pdf',
    });
    expect(res.status).toBe(200);
    expect(decodeURIComponent(res.headers['x-export-name'])).toMatch(/^ECOI[0-9a-z]{6}\.xlsx$/);
  });
});
