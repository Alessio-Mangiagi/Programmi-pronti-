// "><(((º> sabusabu <º)))><"
/**
 * Test di carico di import ed export (04/12/2026, richiesta: «fai un test per capire se importa ed esporta
 * funzionano bene e dimmi se posso caricare dati in maniera massiva»).
 *
 * Tutto su un database SQLite TEMPORANEO (struttura dalle migrazioni vere), mai su data/logbook.db né su
 * Vercel: 300 dipendenti, 12 progetti, assegnazioni, festività. Server vero (creaApp) su una porta libera,
 * chiamate HTTP come dal browser. Misura tempi e dimensioni e controlla che i numeri tornino.
 *
 * A. Import del modello: 1.000, 5.000 e 19.800 righe (ore nuove), poi un file da 20.000 righe con un solo
 *    errore (deve essere rifiutato senza salvare nulla) e uno da 20.001 righe (oltre il limite).
 * B. Export su tutto il database (~26.000 fasce): riepilogo, calendario lavorato, ore per progetto,
 *    consulente (Excel e CSV), estratti mensili, riepiloghi (dati ed Excel).
 * C. Giro completo dei Riepiloghi su un mese: 100 orari cambiati, 50 X in Elimina, 50 righe nuove.
 * D. Import massivo (04/12/2026) al massimo di ogni scheda: 5.000 dipendenti, 5.000 progetti, 20.000
 *    assegnazioni, 10.000 assenze, 20.000 ore; più 5.000 dipendenti con un solo errore (nulla salvato).
 *
 * Uso, dalla cartella Logbook (lettera del disco maiuscola, come per vitest):  npx tsx scripts/carico/import-export.mts
 */
import ExcelJS from 'exceljs';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { RADICE_APP } from '../../server/database-url';
import { creaPrisma } from '../../server/db';
import { creaApp } from '../../server/app';
import { creaImpronta } from '../../server/auth/password';
import { aggiungiFestivitaNazionali } from '../../server/servizi/festivita';
import { intervalloDate, isFineSettimana } from '../../comune/date';
import { durataMinuti } from '../../comune/orari';
import { carattereControllo } from '../../comune/codiceFiscale';

const OGGI = '2026-12-04';
const N_DIP = 300;
const N_PROG = 12;
const PASSWORD = 'CaricoImport2026!';

// ── database temporaneo ──
const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'carico-import-'));
const file = path.join(cartella, 'carico.db').replace(/\\/g, '/');
const sqlite = new Database(file);
const migrazioni = path.join(RADICE_APP, 'prisma', 'migrations');
for (const m of fs.readdirSync(migrazioni, { withFileTypes: true }).filter((v) => v.isDirectory()).map((v) => v.name).sort()) {
  sqlite.exec(fs.readFileSync(path.join(migrazioni, m, 'migration.sql'), 'utf8'));
}
sqlite.close();
const prisma = creaPrisma(`file:${file}`);

await aggiungiFestivitaNazionali(prisma, 2026);
const festivi = new Set((await prisma.festivita.findMany()).map((f) => f.data));
await prisma.progetto.createMany({
  data: Array.from({ length: N_PROG }, (_, i) => ({ codice: `CAR-${String(i + 1).padStart(2, '0')}`, nome: `Cantiere di carico ${i + 1}`, cliente: `Cliente ${(i % 4) + 1}`, dataInizio: '2026-01-01' })),
});
const progetti = await prisma.progetto.findMany({ orderBy: { id: 'asc' } });
await prisma.dipendente.createMany({
  data: Array.from({ length: N_DIP }, (_, i) => {
    const n = String(i + 1).padStart(4, '0');
    return {
      matricola: `IND-${n}`, nome: `Nome${n}`, cognome: `Carico${n}`, codiceFiscale: `CRCNMO80A01C${n.slice(1)}X`,
      dataAssunzione: '2020-01-01', tipoContratto: 'INDETERMINATO' as const, oreSettimanali: 40, reparto: ['Produzione', 'Ufficio tecnico', 'Magazzino'][i % 3],
    };
  }),
});
const dipendenti = await prisma.dipendente.findMany({ orderBy: { id: 'asc' } });
await prisma.pagaOraria.createMany({ data: dipendenti.map((d, i) => ({ dipendenteId: d.id, dalMese: '2020-01', lordoCent: 2000 + (i % 10) * 100, nettoCent: 1100 })) });
await prisma.assegnazioneProgetto.createMany({
  data: dipendenti.flatMap((d, i) => [{ dipendenteId: d.id, progettoId: progetti[i % N_PROG].id }, { dipendenteId: d.id, progettoId: progetti[(i + 5) % N_PROG].id }]),
});
await prisma.utente.create({ data: { username: 'hr.carico', passwordHash: await creaImpronta(PASSWORD), ruolo: 'ADMIN', passwordDaCambiare: false } });

// ── server ──
const server = creaApp(prisma, { oggi: () => OGGI, codiceAccesso: false, importMassivo: ['hr.carico'], cartellaDocumenti: path.join(cartella, 'doc'), cartellaBackup: path.join(cartella, 'bk'), inviaEmail: null }).listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Logbook': '1' }, body: JSON.stringify({ username: 'hr.carico', password: PASSWORD }) });
if (!login.ok) throw new Error(`login ${login.status} ${await login.text()}`);
const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];

async function chiama(metodo: string, percorso: string, corpo?: object | Buffer) {
  const grezzo = Buffer.isBuffer(corpo);
  const inizio = performance.now();
  const r = await fetch(base + percorso, {
    method: metodo,
    headers: { 'X-Logbook': '1', Cookie: cookie, ...(corpo ? { 'Content-Type': grezzo ? 'application/octet-stream' : 'application/json' } : {}) },
    body: corpo ? (grezzo ? new Uint8Array(corpo) : JSON.stringify(corpo)) : undefined,
  });
  const dati = Buffer.from(await r.arrayBuffer());
  const ms = Math.round(performance.now() - inizio);
  const tipo = r.headers.get('content-type') ?? '';
  return { stato: r.status, ms, byte: dati.length, json: tipo.includes('json') ? JSON.parse(dati.toString('utf8')) : null, dati };
}

const risultati: string[] = [];
const kb = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(2)} MB` : `${Math.round(b / 1024)} KB`);
const annota = (riga: string) => {
  risultati.push(riga);
  console.log(riga);
};
let problemi = 0;
const controlla = (ok: boolean, cosa: string) => {
  if (!ok) {
    problemi++;
    annota(`   ✗ ${cosa}`);
  }
};

// ── A. import del modello ──
// Coppie (dipendente, giorno) lun-ven non festivi da giugno a fine novembre: una fascia 08:00-16:00 ciascuna.
const giorni = intervalloDate('2026-06-01', '2026-11-30').filter((g) => !isFineSettimana(g) && !festivi.has(g));
// Due fasce possibili al giorno (08:00-16:00 e 17:00-18:00): bastano per tutti i file della prova.
const FASCE = [['08:00', '16:00', '07:00'], ['17:00', '18:00', '16:59']] as const;
const coppie = FASCE.flatMap((f) => giorni.flatMap((g) => dipendenti.map((d, i) => ({ g, d, p: progetti[i % N_PROG], f }))));
let prossima = 0;
const italiano = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function fileModello(n: number, errore = false): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  const foglio = libro.addWorksheet('Ore');
  foglio.addRow(['Matricola', 'Data (gg/mm/aaaa)', 'Ora inizio (HH:MM)', 'Ora fine (HH:MM)', 'Codice progetto', 'Note']);
  for (let k = 0; k < n; k++) {
    const c = coppie[prossima + k];
    foglio.addRow([c.d.matricola, italiano(c.g), c.f[0], errore && k === n - 1 ? c.f[2] : c.f[1], c.p.codice, k % 50 === 0 ? 'nota di carico' : '']);
  }
  return Buffer.from(await libro.xlsx.writeBuffer());
}

annota('A. Import del modello (ore nuove)');
for (const n of [1000, 5000, 19800]) {
  const corpo = await fileModello(n);
  const prima = await prisma.registrazioneOraria.count();
  const a = await chiama('POST', '/api/importa/anteprima', corpo);
  const c = await chiama('POST', '/api/importa/conferma', corpo);
  const dopo = await prisma.registrazioneOraria.count();
  annota(`   ${n} righe · file ${kb(corpo.length)} · anteprima ${a.ms} ms (risposta ${kb(a.byte)}) · conferma ${c.ms} ms · salvate ${dopo - prima}`);
  controlla(a.byte < 4.5 * 1024 * 1024, `risposta dell'anteprima ${kb(a.byte)}: oltre i 4,5 MB che Vercel accetta`);
  controlla(a.json?.riepilogo?.valide === n && a.json.righe.length + (a.json.righeNonMostrate ?? 0) === n, `anteprima: righe mostrate + non mostrate ≠ ${n}`);
  controlla(a.json?.importabile === true && c.stato === 200 && dopo - prima === n, `import di ${n} righe: anteprima ${a.json?.riepilogo?.conErrori} errori, conferma ${c.stato} ${JSON.stringify(c.json)?.slice(0, 200)}`);
  prossima += n;
}
{
  const corpo = await fileModello(20000, true);
  const prima = await prisma.registrazioneOraria.count();
  const c = await chiama('POST', '/api/importa/conferma', corpo);
  const dopo = await prisma.registrazioneOraria.count();
  annota(`   20000 righe con UN errore (ultima riga) · conferma ${c.ms} ms → stato ${c.stato}, errori ${c.json?.riepilogo?.conErrori}, salvate ${dopo - prima}`);
  controlla(c.stato === 400 && dopo === prima && c.json?.riepilogo?.conErrori === 1, 'il file con un errore doveva essere rifiutato senza salvare nulla');
}
{
  const corpo = await fileModello(20001);
  const a = await chiama('POST', '/api/importa/anteprima', corpo);
  annota(`   20001 righe · file ${kb(corpo.length)} · anteprima ${a.ms} ms → «${a.json?.erroreFile}»`);
  controlla(/Troppe righe/.test(a.json?.erroreFile ?? ''), 'oltre il limite doveva rispondere «Troppe righe»');
}

// ── B. export ──
const tutte = await prisma.registrazioneOraria.findMany({ select: { oraInizio: true, oraFine: true, data: true } });
const minutiDb = tutte.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
const date = tutte.map((f) => f.data).sort();
const periodo = { da: date[0], a: date[date.length - 1] };
annota(`\nB. Export su ${tutte.length} fasce (${Math.round(minutiDb / 60)} ore) dal ${periodo.da} al ${periodo.a}`);
const meseNov = { da: '2026-07-01', a: '2026-07-31' };
const ricca = { righeCalendario: 'dipendenteProgetto', colonneTempo: 'mese', dettaglio: true, raggruppaDipendenti: 'reparto', raggruppaProgetti: 'cliente', colonne: { anagrafica: true, assenze: true, costi: true, costiNetti: true, note: true } };
const prove: [string, string, object][] = [
  ['Riepilogo di Esporta (6 mesi)', '/api/esporta/riepilogo', periodo],
  ['Calendario lavorato .xlsx (1 mese)', '/api/esporta/calendario', meseNov],
  ['Calendario lavorato .xlsx (6 mesi)', '/api/esporta/calendario', periodo],
  ['Ore per progetto .xlsx (6 mesi)', '/api/esporta/progetti', periodo],
  ['Consulente .xlsx (1 mese)', '/api/esporta/consulente', meseNov],
  ['Consulente .csv (1 mese)', '/api/esporta/consulente-csv', meseNov],
  ['Estratti mensili, dati (luglio)', '/api/esporta/mese', { mese: '2026-07' }],
  ['Estratti mensili .xlsx a calendario', '/api/esporta/mese/calendario', { mese: '2026-07' }],
  ['Estratti mensili .xlsx giorni e costi', '/api/esporta/mese/giorni', { mese: '2026-07' }],
  ['Riepiloghi, dati a schermo (6 mesi, tutto acceso)', '/api/riepiloghi/dati', { ...periodo, config: ricca }],
  ['Riepiloghi .xlsx (1 mese, tutto acceso)', '/api/riepiloghi/excel', { ...meseNov, config: ricca }],
  ['Riepiloghi .xlsx (6 mesi, predefinito)', '/api/riepiloghi/excel', periodo],
];
const scaricati: Record<string, Buffer> = {};
for (const [nome, percorso, corpo] of prove) {
  const r = await chiama('POST', percorso, corpo);
  annota(`   ${nome}: ${r.stato} · ${r.ms} ms · ${kb(r.byte)}`);
  controlla(r.stato === 200, `${nome} ha risposto ${r.stato}`);
  scaricati[nome] = r.dati;
  if (percorso === '/api/esporta/riepilogo') controlla(r.json.minuti === minutiDb, `riepilogo Esporta ${r.json.minuti} ≠ database ${minutiDb}`);
  if (percorso === '/api/riepiloghi/dati') {
    controlla(r.json.totale.minuti === minutiDb, `riepiloghi ${r.json.totale.minuti} ≠ database ${minutiDb}`);
    const sommaDip = r.json.dipendenti.reduce((s: number, d: { minuti: number }) => s + d.minuti, 0);
    controlla(sommaDip === minutiDb, `somma per dipendente ${sommaDip} ≠ ${minutiDb}`);
  }
}

// ── C. giro completo dei Riepiloghi (luglio) ──
annota('\nC. Riepiloghi di luglio: modifica in blocco e ricarica');
const libro = new ExcelJS.Workbook();
await libro.xlsx.load(scaricati['Riepiloghi .xlsx (1 mese, tutto acceso)'] as unknown as ExcelJS.Buffer);
const dati = libro.getWorksheet('Dati')!;
const col: Record<string, number> = {};
dati.getRow(1).eachCell((c, n) => (col[String(c.value)] = n));
let righeConId = 0;
dati.eachRow((r, n) => {
  if (n > 1 && r.getCell(col['ID Copilota']).value) righeConId++;
});
const cambiate: number[] = [];
const eliminate: number[] = [];
for (let k = 0; k < 100; k++) {
  const r = dati.getRow(2 + k * 7);
  r.getCell(col['Alle']).value = '15:30';
  cambiate.push(Number(r.getCell(col['ID Copilota']).value));
}
for (let k = 0; k < 50; k++) {
  const r = dati.getRow(1000 + k * 11);
  r.getCell(col['Elimina']).value = 'X';
  eliminate.push(Number(r.getCell(col['ID Copilota']).value));
}
// 50 righe nuove: pomeriggio 16:30-18:00 di giorni già lavorati (nessuna sovrapposizione)
let libera = righeConId + 2;
for (let k = 0; k < 50; k++) {
  const sorgente = dati.getRow(3000 + k * 13);
  const r = dati.getRow(libera++);
  r.getCell(col['Matricola']).value = sorgente.getCell(col['Matricola']).value;
  r.getCell(col['Data']).value = sorgente.getCell(col['Data']).value;
  r.getCell(col['Dalle']).value = '16:30';
  r.getCell(col['Alle']).value = '18:00';
  r.getCell(col['Codice progetto']).value = sorgente.getCell(col['Codice progetto']).value;
  r.getCell(col['Note']).value = 'nuova in blocco';
}
const modificato = Buffer.from(await libro.xlsx.writeBuffer());
const a = await chiama('POST', '/api/importa/anteprima', modificato);
const rie = a.json?.riepilogo;
annota(`   file ${kb(modificato.length)}, ${righeConId} righe con ID · anteprima ${a.ms} ms → nuove ${rie?.nuove}, modificate ${rie?.modificate}, da cancellare ${rie?.eliminate}, invariate ${rie?.invariate}, errori ${rie?.conErrori}`);
controlla(rie?.nuove === 50 && rie?.modificate === 100 && rie?.eliminate === 50 && rie?.conErrori === 0, 'conteggi dell\'anteprima diversi da 50/100/50/0');
const c = await chiama('POST', '/api/importa/conferma', modificato);
annota(`   conferma ${c.ms} ms → ${JSON.stringify(c.json)}`);
const fasceCambiate = await prisma.registrazioneOraria.findMany({ where: { id: { in: cambiate } } });
controlla(fasceCambiate.length === 100 && fasceCambiate.every((f) => f.oraFine === '15:30'), 'non tutte le 100 fasce hanno fine 15:30');
controlla((await prisma.registrazioneOraria.count({ where: { id: { in: eliminate } } })) === 0, 'alcune delle 50 fasce da cancellare ci sono ancora');
controlla((await prisma.registrazioneOraria.count({ where: { note: 'nuova in blocco' } })) === 50, 'le 50 righe nuove non ci sono tutte');

// Il file di 6 mesi supera il limite di righe del ricaricamento?
{
  const r = await chiama('POST', '/api/importa/anteprima', scaricati['Riepiloghi .xlsx (6 mesi, predefinito)']);
  annota(`   Excel dei Riepiloghi di 6 mesi ricaricato: ${r.ms} ms → ${r.json?.erroreFile ?? `${r.json?.riepilogo?.invariate} invariate`}`);
}

// ── D. import massivo al massimo di ogni scheda ──
annota('\nD. Import massivo (griglia, codici leggibili)');
const MESI_CF = 'ABCDEHLMPRST';
const N_MASS = 5000;
const nuoviDip = Array.from({ length: N_MASS }, (_, i) => {
  const primi15 = `MSSVLR${String(50 + (i % 50))}${MESI_CF[Math.floor(i / 50) % 12]}${String(1 + (Math.floor(i / 600) % 28)).padStart(2, '0')}H501`;
  return { matricola: String(10001 + i), cf: primi15 + carattereControllo(primi15) };
});
const progettiMass = Array.from({ length: N_MASS }, (_, i) => `MAS-${String(i + 1).padStart(4, '0')}`);
const griglie: Record<string, string[][]> = {
  dipendenti: nuoviDip.map((d, i) => [d.matricola, `Massivo${i}`, 'Valeria', d.cf, 'Tempo indeterminato', '40', '07/01/2026', '', ['Operaio', 'Geometra', 'Impiegata'][i % 3], ['Produzione', 'Magazzino'][i % 2], '', '', '21,50', '']),
  progetti: progettiMass.map((c, i) => [c, `Cantiere massivo ${i + 1}`, `Cliente ${i % 40}`, '01/01/2026', '', 'Attivo', '9', '1000', '25000', '']),
  // 4 progetti per dipendente
  assegnazioni: nuoviDip.flatMap((d, i) => [0, 1, 2, 3].map((k) => [progettiMass[(i * 4 + k) % N_MASS], d.matricola, k === 0 && i % 25 === 0 ? 'sì' : ''])),
  // 2 assenze per dipendente: ferie 12-16 ottobre e permesso di 2 ore il 20 ottobre
  assenze: nuoviDip.flatMap((d) => [[d.matricola, 'Ferie', '12/10/2026', '16/10/2026', '', '', ''], [d.matricola, 'Permesso', '20/10/2026', '20/10/2026', '2', '', '']]),
  // 4 giorni di ore per dipendente (2-5 novembre)
  // ogni giorno su un progetto diverso fra i suoi 4: 5.000 codici progetto distinti nello stesso invio
  ore: nuoviDip.flatMap((d, i) => ['02/11/2026', '03/11/2026', '04/11/2026', '05/11/2026'].map((g, k) => [d.matricola, g, '08:00', '16:00', progettiMass[(i * 4 + k) % N_MASS], ''])),
};
const contaTabella: Record<string, () => Promise<number>> = {
  dipendenti: () => prisma.dipendente.count({ where: { cognome: { startsWith: 'Massivo' } } }),
  progetti: () => prisma.progetto.count({ where: { codice: { startsWith: 'MAS-' } } }),
  assegnazioni: () => prisma.assegnazioneProgetto.count({ where: { progetto: { codice: { startsWith: 'MAS-' } } } }),
  assenze: () => prisma.assenza.count({ where: { dipendente: { cognome: { startsWith: 'Massivo' } } } }),
  ore: () => prisma.registrazioneOraria.count({ where: { dipendente: { cognome: { startsWith: 'Massivo' } } } }),
};
const massivo = (percorso: string, tipo: string, righe: string[][]) => chiama('POST', `/api/import-massivo/${percorso}`, Buffer.from(JSON.stringify({ tipo, righe })));
{
  // un solo errore su 5.000 (31 febbraio): nulla salvato
  const conErrore = griglie.dipendenti.map((r, i) => (i === N_MASS - 1 ? [...r.slice(0, 6), '31/02/2026', ...r.slice(7)] : r));
  const c = await massivo('conferma', 'dipendenti', conErrore);
  const salvati = await contaTabella.dipendenti();
  annota(`   5000 dipendenti con UN errore · conferma ${c.ms} ms → stato ${c.stato}, errori ${c.json?.riepilogo?.conErrori}, salvati ${salvati}`);
  controlla(c.stato === 400 && c.json?.riepilogo?.conErrori === 1 && salvati === 0, 'il file con un errore doveva essere rifiutato senza salvare nulla');
}
for (const tipo of ['dipendenti', 'progetti', 'assegnazioni', 'assenze', 'ore']) {
  const righe = griglie[tipo];
  const corpo = Buffer.from(JSON.stringify({ tipo, righe }));
  const a = await massivo('anteprima', tipo, righe);
  const c = await massivo('conferma', tipo, righe);
  const salvate = await contaTabella[tipo]();
  annota(`   ${tipo}: ${righe.length} righe · invio ${kb(corpo.length)} · controllo ${a.ms} ms (risposta ${kb(a.byte)}) · salvataggio ${c.ms} ms · nel database ${salvate}`);
  controlla(a.json?.riepilogo?.nuove === righe.length && a.json?.riepilogo?.conErrori === 0, `${tipo}: controllo ${JSON.stringify(a.json?.riepilogo)} ${a.json?.righe?.find((r: { errori: string[] }) => r.errori.length)?.errori ?? ''}`);
  controlla(c.stato === 200 && salvate === righe.length, `${tipo}: salvataggio ${c.stato} ${JSON.stringify(c.json)?.slice(0, 200)}, nel database ${salvate}`);
  controlla(a.byte < 4.5 * 1024 * 1024 && corpo.length < 4.5 * 1024 * 1024, `${tipo}: oltre i 4,5 MB di Vercel (invio ${kb(corpo.length)}, risposta ${kb(a.byte)})`);
}
{
  // gli stessi dipendenti una seconda volta: tutti già presenti, niente da salvare
  const r = await massivo('anteprima', 'dipendenti', griglie.dipendenti);
  annota(`   dipendenti ricaricati una seconda volta · ${r.ms} ms → già presenti ${r.json?.riepilogo?.presenti}, «${r.json?.erroreGenerale}»`);
  controlla(r.json?.riepilogo?.presenti === N_MASS && !r.json?.importabile, 'i dipendenti già salvati dovevano risultare tutti già presenti');
}

annota(`\nEsito: ${problemi ? `${problemi} PROBLEMI` : 'tutti i controlli superati'} · memoria del processo ${kb(process.memoryUsage().rss)}`);
server.close();
await prisma.$disconnect();
fs.rmSync(cartella, { recursive: true, force: true });
process.exit(problemi ? 1 : 0);
