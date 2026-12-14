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
// dell'export resta sempre scrivibile (nomeExportSicuro); (3) /claude-to-excel con un nome enorme
// risponde, archivia il JSON e dice alla pagina il nome usato; (4) un nome con i punti dentro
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
  it('toglie l’estensione vera e i caratteri vietati da Windows', () => {
    expect(nomeExportSicuro('DDT 001.pdf')).toBe('DDT 001');
    expect(nomeExportSicuro('DDT 001.PDF')).toBe('DDT 001');
    expect(nomeExportSicuro('riepilogo.xlsx')).toBe('riepilogo');
    expect(nomeExportSicuro('bolla|n*3?.pdf')).toBe('bolla_n_3_');
    expect(nomeExportSicuro('../../etc/passwd.json')).toBe('passwd');
  });

  it('non scambia per estensione un pezzo del nome dopo un punto', () => {
    // prima diventava «2026»: tutti i riepiloghi del mese si sovrascrivevano in 2026.json
    expect(nomeExportSicuro('2026.11_SICILIANA_PREFABBRICATI_CEMENTO_DDT3460-3862 (19 file)')).toBe(
      '2026.11_SICILIANA_PREFABBRICATI_CEMENTO_DDT3460-3862 (19 file)'
    );
    // codice di cantiere in fondo, senza «.pdf»: prima perdeva il «.13»
    expect(nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13')).toBe(
      '2026.11.03_Vinci_F_T_Aggregato__CS_03.13'
    );
    expect(nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf')).toBe(
      '2026.11.03_Vinci_F_T_Aggregato__CS_03.13'
    );
  });

  it('nome vuoto o non testo → undefined (il chiamante usa il nome con la data)', () => {
    expect(nomeExportSicuro('')).toBeUndefined();
    expect(nomeExportSicuro('   ')).toBeUndefined();
    expect(nomeExportSicuro('.pdf')).toBeUndefined();
    expect(nomeExportSicuro(undefined)).toBeUndefined();
    expect(nomeExportSicuro(42)).toBeUndefined();
  });

  it('un nome troppo lungo si accorcia, con un’impronta che distingue due lotti diversi', () => {
    const pdf = (n: number) =>
      `2026.11.${String(n).padStart(2, '0')}_Vinci_F_T_Aggregato__CS_03.13.pdf`;
    const lottoA = Array.from({ length: 19 }, (_, i) => pdf(i + 1)).join(' + ');
    const lottoB = Array.from({ length: 19 }, (_, i) => pdf(i + 2)).join(' + ');
    const a = nomeExportSicuro(lottoA)!;
    const b = nomeExportSicuro(lottoB)!;
    expect(a.length).toBeLessThanOrEqual(LUNGHEZZA_MAX_NOME_EXPORT);
    expect(a.startsWith('2026.11.01_Vinci_F_T_Aggregato__CS_03.13.pdf + 2026.11.02')).toBe(true);
    expect(a).toMatch(/_[0-9a-f]{8}$/);
    // stesso lotto → stesso nome (riesportarlo sovrascrive il suo export); lotto diverso → nome diverso
    expect(nomeExportSicuro(lottoA)).toBe(a);
    expect(b).not.toBe(a);
    // Windows rifiuta i nomi che finiscono con un punto o uno spazio
    expect(
      nomeExportSicuro(`${'a'.repeat(LUNGHEZZA_MAX_NOME_EXPORT - 10)}. ${'b'.repeat(40)}`)
    ).not.toMatch(/[. ]_[0-9a-f]{8}$/);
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

  it('un riepilogo «2026.11_… (19 file)» si archivia col suo nome, non come 2026.json', async () => {
    const nome = '2026.11_SICILIANA_PREFABBRICATI_CEMENTO_DDT3460-3862 (19 file)';
    const res = await agent
      .post('/claude-to-excel')
      .send({ response: JSON.stringify(dati(nome, '3862')) });
    expect(res.status).toBe(200);
    expect(decodeURIComponent(res.headers['x-export-name'])).toBe(`${nome}.xlsx`);
    expect(await aspettaFile(`${nome}.json`)).toBe(true);
    expect(fs.existsSync(path.join(commessaJsonFolder(COMMESSA), '2026.json'))).toBe(false);
  });
});
