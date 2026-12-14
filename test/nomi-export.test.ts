// "><(((º> sabusabu <º)))><"
/**
 * Nomi corti degli export DDT (server/servizi/nomiExport.ts): mai oltre 10 caratteri, lo stesso
 * documento sempre lo stesso nome, due documenti diversi mai lo stesso. E il passaggio dai nomi lunghi
 * di prima: un export già in archivio con il nome lungo si aggiorna sotto quel nome, senza una seconda
 * riga e senza carichi di magazzino doppi.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../server/db/index';
import { caricaRighe } from '../server/magazzino/importaDdt';
import { estraiConsegne } from '../server/servizi/consegne';
import { LUNGHEZZA_MAX_NOME_EXPORT, nomeExportSicuro, nomeExportStorico } from '../server/servizi/nomiExport';
import { app, comeAdmin, comeUtente } from './aiuti';

const COMMESSA = '202-001';

/** Un export DDT con un "fileName" e i suoi numeri di DDT (una riga di materiale per DDT). */
const ddt = (fileName: string | undefined, numeri: string[]) => ({
  summary: `DDT di prova — ${numeri.length} consegne`,
  ...(fileName === undefined ? {} : { fileName }),
  sheets: [
    {
      name: 'F1-Dettaglio DDT',
      headers: ['Cedente', 'P.IVA Cedente', 'N°DDT', 'Data', 'Luogo Destinazione', 'Targa', 'Tipo Materiale', 'Quantità Mc', 'Peso Kg'],
      rows: numeri.map((n) => ['Vinci Inerti S.r.l.', '01234560875', n, '03/11/2026', '', 'CT111AA', 'Sabbia lavata', '10', '']),
    },
  ],
});

// 19 PDF allegati insieme a Claude: il "fileName" li unisce con " + " e supera i 1.000 caratteri
const DICIANNOVE = Array.from({ length: 19 }, (_, i) => `2026.11.03_Vinci_F_T_Aggregato__CS_03.13_DDT_${String(4100 + i)}_del_03.11.2026.pdf`).join(' + ');

let a: Awaited<ReturnType<typeof app>>;
let admin: Awaited<ReturnType<typeof comeAdmin>>;
let luca: Awaited<ReturnType<typeof comeUtente>>['agente'];

/** Nome dell'Excel che il server ha deciso (intestazione X-Export-Name). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nomeDi = (r: any) => decodeURIComponent(r.headers['x-export-name']);
const righeArchivio = async () => (await (await db()).q<{ nome: string }>('SELECT nome FROM ddt_export WHERE commessa = $1 ORDER BY nome', [COMMESSA])).map((r) => r.nome);
const carichi = async (chiave: string) => Number(await (await db()).valore('SELECT COUNT(*) FROM movimenti WHERE chiave_import = $1', [`${COMMESSA}/${chiave}`]));
const salva = (corpo: Record<string, unknown>) => luca.post('/claude-to-excel').send(corpo);

/** Mette in archivio un export come faceva il programma prima dei nomi corti: riga e carichi sotto `nome`. */
async function archiviaComePrima(nome: string, dati: ReturnType<typeof ddt>) {
  const d = await db();
  await d.tx(async (t) => {
    await t.esegui('INSERT INTO ddt_export (commessa, nome, dati, utente) VALUES ($1, $2, $3, $4)', [COMMESSA, nome, JSON.stringify(dati), 'luca.bianchi']);
    await caricaRighe(t, estraiConsegne(dati, COMMESSA, nome), COMMESSA, nome, 'luca.bianchi');
  });
}

beforeAll(async () => {
  a = await app();
  admin = await comeAdmin(a);
  luca = (await comeUtente(a, admin, 'luca.bianchi', [COMMESSA])).agente;
});

describe('nomeExportSicuro: la regola dei 10 caratteri', () => {
  it('un nome corto resta com’è, tolta l’estensione vera', () => {
    expect(nomeExportSicuro('DDT 001.pdf')).toBe('DDT 001');
    expect(nomeExportSicuro('C:\\Scansioni\\marzo.PDF')).toBe('marzo');
    expect(nomeExportSicuro('cartella/Etna.xlsx')).toBe('Etna');
    // ".13" non è un'estensione: i DDT di cantiere hanno i punti nel nome
    expect(nomeExportSicuro('CS_03.13')).toBe('CS_03.13');
  });

  it('un nome lungo diventa sigla + impronta, uguale a quello del Lettore DDT della suite', () => {
    // stesso valore che dà lettore-ddt/src/routes/helpers.ts: i due programmi chiamano il file allo stesso modo
    expect(nomeExportSicuro('2026.11.03_Vinci_F_T_Aggregato__CS_03.13.pdf')).toBe('VINCkdjoed');
    expect(nomeExportSicuro('2026.11.03_3460_SICILIANA_PREFABBRICATI.pdf')).toMatch(/^SICI[0-9a-z]{6}$/);
    expect(nomeExportSicuro('Calcestruzzi Città Nuova aprile.pdf')).toMatch(/^CALC[0-9a-z]{6}$/);
    // nessuna parola utile: la sigla di riserva
    expect(nomeExportSicuro('2026.11.03_0001_0002_0003.pdf')).toMatch(/^DDT[0-9a-z]{6}$/);
  });

  it('mai oltre 10 caratteri, nemmeno con 19 PDF uniti; ripassarlo non lo cambia', () => {
    expect(DICIANNOVE.length).toBeGreaterThan(1000);
    const nome = nomeExportSicuro(DICIANNOVE)!;
    expect(nome).toMatch(/^VINC[0-9a-z]{6}$/);
    expect(nome.length).toBeLessThanOrEqual(LUNGHEZZA_MAX_NOME_EXPORT);
    expect(nomeExportSicuro(nome)).toBe(nome);
    expect(nomeExportSicuro(`${nome}.xlsx`)).toBe(nome);
    expect(nomeExportSicuro(`${nome}.json`)).toBe(nome);
  });

  it('documenti diversi, nomi diversi; niente nome se non resta niente', () => {
    // la regola di prima li riduceva tutti e due a "2026"
    expect(nomeExportStorico('2026.11_ALFA (19 file)')).toBe('2026');
    expect(nomeExportStorico('2026.11_BETA (3 file)')).toBe('2026');
    expect(nomeExportSicuro('2026.11_ALFA (19 file)')).not.toBe(nomeExportSicuro('2026.11_BETA (3 file)'));
    expect(nomeExportSicuro('')).toBeUndefined();
    expect(nomeExportSicuro('  .pdf')).toBeUndefined();
    expect(nomeExportSicuro(42)).toBeUndefined();
  });
});

describe('claude-to-excel con i nomi corti', () => {
  it('19 PDF insieme: Excel e archivio con un nome di 10 caratteri, carichi in magazzino', async () => {
    const r = await salva({ response: JSON.stringify(ddt(DICIANNOVE, ['4100', '4101'])) });
    expect(r.status).toBe(200);
    const excel = nomeDi(r);
    expect(excel).toMatch(/^VINC[0-9a-z]{6}\.xlsx$/);
    expect(r.headers['content-disposition']).toContain(`filename="${excel}"`);
    expect(r.headers['access-control-expose-headers']).toContain('X-Export-Name');
    const chiave = excel.replace(/\.xlsx$/, '.json');
    expect(await righeArchivio()).toEqual([chiave]);
    expect(await carichi(chiave)).toBe(2);
    // risalvato: stessa riga, stessi carichi
    expect(nomeDi(await salva({ response: JSON.stringify(ddt(DICIANNOVE, ['4100', '4101'])) }))).toBe(excel);
    expect(await righeArchivio()).toEqual([chiave]);
    expect(await carichi(chiave)).toBe(2);
  });

  it('due gruppi di PDF che cominciano con gli stessi file non si sovrascrivono più', async () => {
    // i primi 150 caratteri sono uguali: prima finivano nella stessa riga e l'ultimo cancellava i carichi dell'altro
    const uno = await salva({ response: JSON.stringify(ddt(`${DICIANNOVE} + coda_uno.pdf`, ['5001'])) });
    const due = await salva({ response: JSON.stringify(ddt(`${DICIANNOVE} + coda_due.pdf`, ['5002'])) });
    expect(nomeDi(uno)).not.toBe(nomeDi(due));
    expect(await carichi(nomeDi(uno).replace(/\.xlsx$/, '.json'))).toBe(1);
    expect(await carichi(nomeDi(due).replace(/\.xlsx$/, '.json'))).toBe(1);
  });

  it('senza "fileName" vale il nome del PDF scelto nella pagina; senza niente un nome di riserva corto', async () => {
    const r = await salva({ response: JSON.stringify(ddt(undefined, ['6001'])), pdfFileName: 'Bolla.pdf' });
    expect(nomeDi(r)).toBe('Bolla.xlsx');
    // il segnaposto del prompt rimasto tale e quale non è un nome
    const s = await salva({ response: JSON.stringify(ddt('[nome esatto del PDF allegato]', ['6002'])), pdfFileName: 'Scontrino.pdf' });
    expect(nomeDi(s)).toBe('Scontrino.xlsx');
    const n = await salva({ response: JSON.stringify(ddt(undefined, ['6003'])) });
    expect(n.status).toBe(200);
    expect(nomeDi(n)).toMatch(/^DDT[0-9a-z]{6}\.xlsx$/);
  });
});

describe('export già in archivio con il nome lungo di prima', () => {
  const LUNGO = '2026.10.07_Vinci_F_T_Sabbia_lavata__CS_02.04.pdf';
  const VECCHIA = '2026.10.07_Vinci_F_T_Sabbia_lavata__CS_02.04.json'; // regola di prima: il nome intero, fino a 150 caratteri

  it('risalvarlo aggiorna la riga vecchia: niente seconda riga, niente carichi doppi', async () => {
    const dati = ddt(LUNGO, ['7001', '7002']);
    expect(`${nomeExportStorico(LUNGO)}.json`).toBe(VECCHIA);
    await archiviaComePrima(VECCHIA, dati);
    const prima = await righeArchivio();
    const r = await salva({ response: JSON.stringify(dati) });
    expect(r.status).toBe(200);
    // l'Excel scaricato ha comunque il nome corto
    expect(nomeDi(r)).toMatch(/^VINC[0-9a-z]{6}\.xlsx$/);
    expect(await righeArchivio()).toEqual(prima);
    expect(await carichi(VECCHIA)).toBe(2);
    expect(await carichi(nomeDi(r).replace(/\.xlsx$/, '.json'))).toBe(0);
  });

  it('una chiave vecchia che è di un altro documento non si riusa', async () => {
    // "2026.json" è del riepilogo ALFA: quello BETA (stessa chiave con la regola di prima) va per conto suo
    await archiviaComePrima('2026.json', ddt('2026.11_ALFA (19 file)', ['8001', '8002', '8003']));
    const r = await salva({ response: JSON.stringify(ddt('2026.11_BETA (3 file)', ['8101'])) });
    const chiave = nomeDi(r).replace(/\.xlsx$/, '.json');
    expect(chiave).toMatch(/^BETA[0-9a-z]{6}\.json$/);
    expect(await carichi('2026.json')).toBe(3);
    expect(await carichi(chiave)).toBe(1);
    // ALFA risalvato resta nella sua riga
    await salva({ response: JSON.stringify(ddt('2026.11_ALFA (19 file)', ['8001', '8002', '8003'])) });
    expect(await carichi('2026.json')).toBe(3);
    expect((await righeArchivio()).filter((n) => /^ALFA/.test(n))).toEqual([]);
  });

  it('dalla scheda Archivio: si aggiorna la riga indicata, anche se il suo nome non viene dal "fileName"', async () => {
    // come i DDT dimostrativi: riga "DDT 1180 Cave.json", "fileName" «Cave DDT 1180.pdf»
    const dati = ddt('Cave Etna S.r.l. DDT 1180.pdf', ['1180']);
    await archiviaComePrima('DDT 1180 Cave Etna S.r.l..json', dati);
    const prima = await righeArchivio();
    const r = await salva({ response: JSON.stringify(dati), pdfFileName: 'Cave Etna S.r.l. DDT 1180.pdf', nomeArchivio: 'DDT 1180 Cave Etna S.r.l..json' });
    expect(nomeDi(r)).toMatch(/^CAVE[0-9a-z]{6}\.xlsx$/);
    expect(await righeArchivio()).toEqual(prima);
    expect(await carichi('DDT 1180 Cave Etna S.r.l..json')).toBe(1);
    // una riga indicata che è di un altro documento (o che non esiste) non si tocca
    const altro = await salva({ response: JSON.stringify(ddt('Tutt’altro documento di maggio.pdf', ['9001'])), nomeArchivio: 'DDT 1180 Cave Etna S.r.l..json' });
    expect(await carichi('DDT 1180 Cave Etna S.r.l..json')).toBe(1);
    expect(await carichi(nomeDi(altro).replace(/\.xlsx$/, '.json'))).toBe(1);
    const assente = await salva({ response: JSON.stringify(ddt('Documento di giugno senza riga.pdf', ['9002'])), nomeArchivio: 'non esiste.json' });
    expect(await carichi(nomeDi(assente).replace(/\.xlsx$/, '.json'))).toBe(1);
  });

  it('doppioni: l’export che si rifà non è un doppione di se stesso, con il nome corto e con quello lungo', async () => {
    const cerca = (corpo: Record<string, unknown>) => luca.post('/ddt-check-duplicates').send(corpo).then((r) => r.body.duplicates.map((x: { file: string }) => x.file));
    // nome corto (salvato nel primo test) e nome lungo di prima: esclusi mandando il "fileName" così com'è
    expect(await cerca({ ddtNumbers: ['4100'], excludeName: DICIANNOVE })).toEqual([]);
    expect(await cerca({ ddtNumbers: ['7001'], excludeName: LUNGO })).toEqual([]);
    // riaperto dall'Archivio: esclusa la sua riga
    expect(await cerca({ ddtNumbers: ['1180'], excludeName: 'Cave Etna S.r.l. DDT 1180.pdf', archiveName: 'DDT 1180 Cave Etna S.r.l..json' })).toEqual([]);
    // senza indicare niente, o da un altro documento, il doppione si vede
    expect(await cerca({ ddtNumbers: ['7001'] })).toEqual([VECCHIA]);
    expect(await cerca({ ddtNumbers: ['7001'], excludeName: 'Un altro DDT di ottobre.pdf' })).toEqual([VECCHIA]);
    // "2026.json" è di ALFA: rifacendo BETA resta un doppione da segnalare
    expect(await cerca({ ddtNumbers: ['8001'], excludeName: '2026.11_BETA (3 file)' })).toEqual(['2026.json']);
  });
});

describe('Magazzino, «Carica un export»: stesso nome corto', () => {
  it('il file caricato a mano prende il nome corto; quello già caricato con il nome lungo si aggiorna', async () => {
    const dati = ddt('2026.09.15_Vinci_F_T_Pietrisco__CS_01.07.pdf', ['3001']);
    const file = '2026.09.15_Vinci_F_T_Pietrisco__CS_01.07.json';
    const r = await admin.post('/magazzino/api/importazioni/upload').send({ nome: file, commessa: COMMESSA, dati });
    expect(r.status).toBe(200);
    const chiave = r.body.esiti[0].export;
    // lo stesso nome che darebbe il Lettore DDT al documento
    expect(chiave).toBe(`${nomeExportSicuro('2026.09.15_Vinci_F_T_Pietrisco__CS_01.07.pdf')}.json`);
    expect(await carichi(chiave)).toBe(1);
    // caricato prima dei nomi corti: la riga ha ancora il nome del file
    const datiVecchi = ddt('2026.09.16_Vinci_F_T_Pietrisco__CS_01.08.pdf', ['3002']);
    const fileVecchio = '2026.09.16_Vinci_F_T_Pietrisco__CS_01.08.json';
    await archiviaComePrima(fileVecchio, datiVecchi);
    const v = await admin.post('/magazzino/api/importazioni/upload').send({ nome: fileVecchio, commessa: COMMESSA, dati: datiVecchi });
    expect(v.body.esiti[0].export).toBe(fileVecchio);
    expect(await carichi(fileVecchio)).toBe(1);
  });
});
