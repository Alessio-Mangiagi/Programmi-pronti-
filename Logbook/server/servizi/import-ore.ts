// "><(((º> sabusabu <º)))><"
/**
 * Import delle ore da Excel: modello scaricabile e controllo riga per riga.
 *
 * Formato del foglio "Ore" (riga 1 = intestazioni, l'ordine delle colonne può cambiare
 * perché si riconoscono dal nome):
 *   Matricola | Data (gg/mm/aaaa) | Ora inizio (HH:MM) | Ora fine (HH:MM) | Codice progetto | Note
 *
 * Il modello contiene una riga di esempio con la nota "RIGA DI ESEMPIO": all'import viene
 * ignorata (e segnalata), così dimenticarsi di cancellarla non crea ore finte.
 *
 * L'import è "tutto o niente": `analizzaFile` restituisce ogni riga con i suoi errori; si
 * importa solo se nessuna riga ha errori (scelta della specifica: un file con errori viene
 * rifiutato indicando le righe sbagliate).
 *
 * Dal 03/12/2026 si ricarica anche il foglio «Dati» dei riepiloghi (servizi/riepiloghi-excel.ts),
 * scaricato, modificato in Excel e riportato in Copilota. Le sue colonne in più:
 * - «ID Copilota»: la fascia già registrata. Riga con ID e valori cambiati = correzione; con valori
 *   uguali = invariata (non si tocca); senza ID = ora nuova, come nel modello;
 * - «Elimina»: X = cancella la fascia con quell'ID (togliere la riga dal file non cancella nulla);
 * - «Versione» (nascosta): quando la fascia è stata salvata l'ultima volta. Se in Copilota è cambiata
 *   dopo l'esportazione e il file la modifica, la riga è un errore: non si sovrascrive il lavoro altrui.
 * Le regole sono le stesse delle ore nuove, controllate sullo stato finale: le fasce che il file
 * cancella o sposta non contano più nelle sovrapposizioni e nei massimi del giorno.
 */
import ExcelJS from 'exceljs';
import type { PrismaClient } from '../../generated/prisma/client';
import { inTransazione, type ClientDb } from './transazioni';
import { aggiungiGiorni, DATA_MINIMA, formattaData, isFineSettimana, MESSAGGIO_DATA_MINIMA } from '../../comune/date';
import { numeroMatricola } from '../../comune/matricola';
import { durataMinuti } from '../../comune/orari';
import { messaggioMassimo, messaggioTettoGiorno, minutiMassimiGiorno, siSovrappongono } from '../../comune/registrazioni';
import { caricaContestoOre, chiavePermesso, erroriRegole, messaggioTettoPermesso } from './regole-ore';
import { caricaLibro, dataCella, orarioCella, stileIntestazione, testoCella } from './excel';
import { controllaMesiAperti, nomeMese } from './mesi-chiusi';

const MARCATORE_ESEMPIO = 'RIGA DI ESEMPIO';
/** Righe al massimo per file: il foglio «Dati» di un periodo lungo porta anche le righe invariate. */
const MAX_RIGHE = 20000;

/** Colonne del modello: chiave interna, intestazione nel modello, nomi riconosciuti all'import. */
const COLONNE = [
  { chiave: 'matricola', titolo: 'Matricola', alias: ['matricola', 'matr'] },
  { chiave: 'data', titolo: 'Data (gg/mm/aaaa)', alias: ['data', 'giorno'] },
  { chiave: 'oraInizio', titolo: 'Ora inizio (HH:MM)', alias: ['ora inizio', 'inizio', 'dalle'] },
  { chiave: 'oraFine', titolo: 'Ora fine (HH:MM)', alias: ['ora fine', 'fine', 'alle'] },
  { chiave: 'codiceProgetto', titolo: 'Codice progetto', alias: ['codice progetto', 'progetto', 'commessa'] },
  { chiave: 'note', titolo: 'Note', alias: ['note', 'descrizione'] },
] as const;

/** Colonne in più del foglio «Dati» dei riepiloghi (03/12/2026), facoltative. */
const COLONNE_RICARICA = [
  { chiave: 'id', alias: ['id copilota', 'id'] },
  { chiave: 'elimina', alias: ['elimina', 'cancella'] },
  { chiave: 'versione', alias: ['versione'] },
] as const;

type ChiaveColonna = (typeof COLONNE)[number]['chiave'] | (typeof COLONNE_RICARICA)[number]['chiave'];

/** Cosa succede alla riga confermando: senza ID è sempre "nuova". */
export type AzioneRiga = 'nuova' | 'modificata' | 'eliminata' | 'invariata';

/** Una riga del file dopo il controllo. `riga` è il numero di riga di Excel (1 = intestazioni). */
export type RigaImport = {
  riga: number;
  matricola: string;
  data: string | null;
  oraInizio: string | null;
  oraFine: string | null;
  codiceProgetto: string;
  note: string | null;
  dipendente: string | null;
  progetto: string | null;
  minuti: number | null;
  errori: string[];
  ignorata?: string;
  /** Dal 03/12/2026: ID della fascia in Copilota (foglio «Dati»), azione e com'era prima. */
  idFascia?: number | null;
  azione?: AzioneRiga;
  prima?: string;
  /** Id risolti, usati solo dalla conferma (non servono all'interfaccia). */
  dipendenteId?: number;
  progettoId?: number;
  /** Data della fascia com'è ora in Copilota (righe modificate o eliminate): conta per i mesi chiusi. */
  dataPrima?: string;
};

export type EsitoAnalisi = {
  righe: RigaImport[];
  riepilogo: {
    totali: number; valide: number; conErrori: number; ignorate: number; minuti: number;
    nuove: number; modificate: number; eliminate: number; invariate: number;
  };
  importabile: boolean;
  /** Errore del file nel suo insieme (foglio vuoto, intestazioni mancanti...). */
  erroreFile?: string;
};

/** Nome colonna normalizzato: minuscole, senza accenti, senza parentesi. */
const normalizza = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();

/** Crea il modello .xlsx: foglio Ore con esempio, Istruzioni, elenchi validi con menu a tendina. */
export async function creaModello(prisma: PrismaClient, oggi: string): Promise<ExcelJS.Workbook> {
  const [dipendenti, progetti] = await Promise.all([
    prisma.dipendente.findMany({ where: { stato: 'ATTIVO' }, orderBy: [{ cognome: 'asc' }, { nome: 'asc' }] }),
    prisma.progetto.findMany({ where: { stato: { not: 'CHIUSO' } }, orderBy: { codice: 'asc' } }),
  ]);
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Copilota';

  const ore = libro.addWorksheet('Ore', { views: [{ state: 'frozen', ySplit: 1 }] });
  ore.columns = COLONNE.map((c) => ({ header: c.titolo, key: c.chiave, width: c.chiave === 'note' ? 40 : 20, style: { numFmt: '@' } }));
  stileIntestazione(ore.getRow(1));
  // Riga di esempio: ultimo giorno feriale prima di oggi, primo dipendente e progetto.
  let giorno = aggiungiGiorni(oggi, -1);
  while (isFineSettimana(giorno)) giorno = aggiungiGiorni(giorno, -1);
  const esempio = ore.addRow({
    matricola: dipendenti[0]?.matricola ?? '0001',
    data: formattaData(giorno),
    oraInizio: '08:00',
    oraFine: '12:30',
    codiceProgetto: progetti[0]?.codice ?? 'PRG-001',
    note: `${MARCATORE_ESEMPIO} - viene ignorata, sostituiscila con le ore vere`,
  });
  esempio.font = { italic: true, color: { argb: 'FF6B7280' } };
  // Menu a tendina su matricola e codice progetto (righe 2-1000), dagli elenchi validi.
  for (let r = 2; r <= 1000; r++) {
    ore.getCell(`A${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Dipendenti!$A$2:$A$${Math.max(2, dipendenti.length + 1)}`] };
    ore.getCell(`E${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Progetti!$A$2:$A$${Math.max(2, progetti.length + 1)}`] };
  }

  const istruzioni = libro.addWorksheet('Istruzioni');
  istruzioni.columns = [{ width: 24 }, { width: 90 }];
  istruzioni.addRow(['Copilota — import delle ore']).font = { bold: true, size: 14 };
  istruzioni.addRow([]);
  const righeIstruzioni: [string, string][] = [
    ['Foglio', 'Compila il foglio "Ore": una riga per ogni fascia oraria lavorata.'],
    ['Matricola', 'Matricola del dipendente (vedi foglio "Dipendenti"). Obbligatoria.'],
    ['Data', 'Giorno lavorato, formato gg/mm/aaaa (es. 05/11/2026). Non sono ammessi giorni futuri.'],
    ['Ora inizio / fine', 'Formato HH:MM a 24 ore (es. 08:00, 17:30). La fine deve essere dopo l\'inizio; una fascia non attraversa la mezzanotte.'],
    ['Codice progetto', 'Codice del progetto (vedi foglio "Progetti"). Obbligatorio.'],
    ['Note', 'Facoltative, massimo 500 caratteri.'],
    ['Più fasce', 'Per lo stesso giorno si possono inserire più righe (es. mattina e pomeriggio), purché non si sovrappongano fra loro né con ore già registrate.'],
    ['Riga di esempio', `La riga con la nota "${MARCATORE_ESEMPIO}" viene ignorata: puoi cancellarla o sovrascriverla.`],
    ['Import', 'In Copilota: Importa → scegli il file → controlla l\'anteprima. Se una riga ha errori il file viene rifiutato e si vedono le righe da correggere; altrimenti si conferma e si importa tutto.'],
  ];
  for (const r of righeIstruzioni) {
    const riga = istruzioni.addRow(r);
    riga.getCell(1).font = { bold: true };
    riga.alignment = { wrapText: true, vertical: 'top' };
  }

  const fogliElenco: [string, string[], string[][]][] = [
    ['Dipendenti', ['Matricola', 'Cognome', 'Nome'], dipendenti.map((d) => [d.matricola, d.cognome, d.nome])],
    ['Progetti', ['Codice progetto', 'Nome', 'Cliente'], progetti.map((p) => [p.codice, p.nome, p.cliente ?? ''])],
  ];
  for (const [nome, intestazioni, righe] of fogliElenco) {
    const foglio = libro.addWorksheet(nome);
    foglio.columns = intestazioni.map((h) => ({ header: h, width: 24, style: { numFmt: '@' } }));
    stileIntestazione(foglio.getRow(1));
    foglio.addRows(righe);
  }
  return libro;
}


/** Una fascia come la mostra l'anteprima: "02/12/2026 08:00-12:00 PRG-001 · Rossi Mario". */
function descriviFascia(f: { data: string; oraInizio: string; oraFine: string; progetto: { codice: string }; dipendente: { cognome: string; nome: string } }) {
  return `${formattaData(f.data)} ${f.oraInizio}-${f.oraFine} ${f.progetto.codice} · ${f.dipendente.cognome} ${f.dipendente.nome}`;
}

/**
 * Legge il file e controlla ogni riga: forma dei dati, esistenza di dipendente e progetto,
 * regole di contesto (servizi/regole-ore.ts), sovrapposizioni con le ore già registrate e
 * con le altre righe del file. Con le colonne del foglio «Dati» anche ID, Elimina e Versione.
 */
const esitoVuoto = (erroreFile: string): EsitoAnalisi => ({
  righe: [],
  riepilogo: { totali: 0, valide: 0, conErrori: 0, ignorate: 0, minuti: 0, nuove: 0, modificate: 0, eliminate: 0, invariate: 0 },
  importabile: false,
  erroreFile,
});

export async function analizzaFile(prisma: PrismaClient, dati: Buffer, oggi: string): Promise<EsitoAnalisi> {
  let libro: ExcelJS.Workbook;
  try {
    libro = await caricaLibro(dati);
  } catch (e) {
    return esitoVuoto((e as Error).message);
  }
  const foglio = libro.getWorksheet('Ore') ?? libro.getWorksheet('Dati') ?? libro.worksheets[0];
  if (!foglio) return esitoVuoto('Il file non contiene fogli');
  return analizzaFoglio(prisma, foglio, oggi);
}

/**
 * Controlla un foglio già letto (riga 1 = intestazioni). Lo usano il file di Importa e, dal 04/12/2026,
 * la griglia delle ore dell'import massivo (servizi/import-massivo.ts), che costruisce il foglio dal testo.
 */
export async function analizzaFoglio(prisma: ClientDb, foglio: ExcelJS.Worksheet, oggi: string): Promise<EsitoAnalisi> {
  const vuoto = esitoVuoto;

  // Riconosce le colonne dall'intestazione; le altre (Ore, Dipendente, costi, colonne aggiunte a mano) si ignorano.
  const posizioni = new Map<ChiaveColonna, number>();
  const tutte = [...COLONNE, ...COLONNE_RICARICA];
  foglio.getRow(1).eachCell((cella, numero) => {
    const nome = normalizza(testoCella(cella));
    const colonna = tutte.find((c) => (c.alias as readonly string[]).includes(nome));
    if (colonna && !posizioni.has(colonna.chiave)) posizioni.set(colonna.chiave, numero);
  });
  const mancanti = COLONNE.filter((c) => c.chiave !== 'note' && !posizioni.has(c.chiave)).map((c) => c.titolo);
  if (mancanti.length) return vuoto(`Mancano le colonne: ${mancanti.join(', ')}. Usa il modello scaricabile da Copilota.`);
  const conNote = posizioni.has('note');

  // Prima passata: lettura e controlli di forma.
  const righe: RigaImport[] = [];
  const versioni = new Map<RigaImport, string>();
  const cella = (r: ExcelJS.Row, chiave: ChiaveColonna) => r.getCell(posizioni.get(chiave) ?? 999);
  for (let n = 2; n <= foglio.rowCount; n++) {
    const r = foglio.getRow(n);
    const matricola = testoCella(cella(r, 'matricola'));
    const codiceProgetto = testoCella(cella(r, 'codiceProgetto')).toUpperCase();
    const testoData = testoCella(cella(r, 'data'));
    const testoInizio = testoCella(cella(r, 'oraInizio'));
    const testoFine = testoCella(cella(r, 'oraFine'));
    const note = testoCella(cella(r, 'note')) || null;
    const testoId = posizioni.has('id') ? testoCella(cella(r, 'id')) : '';
    const testoElimina = posizioni.has('elimina') ? testoCella(cella(r, 'elimina')) : '';
    if (!matricola && !codiceProgetto && !testoData && !testoInizio && !testoFine && !note && !testoId && !testoElimina) continue; // riga vuota
    if (righe.length >= MAX_RIGHE) return vuoto(`Troppe righe: massimo ${MAX_RIGHE} per file`);

    const riga: RigaImport = {
      riga: n, matricola, codiceProgetto, note,
      data: dataCella(cella(r, 'data')),
      oraInizio: orarioCella(cella(r, 'oraInizio')),
      oraFine: orarioCella(cella(r, 'oraFine')),
      dipendente: null, progetto: null, minuti: null, errori: [],
      idFascia: null, azione: 'nuova',
    };
    if (note?.toUpperCase().startsWith(MARCATORE_ESEMPIO)) {
      riga.ignorata = 'Riga di esempio del modello';
      righe.push(riga);
      continue;
    }
    if (testoId) {
      const id = Number(testoId);
      if (Number.isInteger(id) && id > 0) riga.idFascia = id;
      else riga.errori.push(`ID Copilota non valido: "${testoId}" (lascialo vuoto per le ore nuove)`);
    }
    if (posizioni.has('versione')) versioni.set(riga, testoCella(cella(r, 'versione')));
    if (testoElimina) {
      if (testoElimina.toUpperCase() !== 'X') riga.errori.push('Nella colonna Elimina scrivi X per cancellare la fascia, oppure lasciala vuota');
      else if (!testoId) riga.ignorata = "X in Elimina su una riga senza ID Copilota: non c'è nulla da cancellare";
      else riga.azione = 'eliminata';
      // Per cancellare basta l'ID: gli altri campi della riga non contano.
      if (riga.ignorata || riga.azione === 'eliminata') {
        righe.push(riga);
        continue;
      }
    }
    if (!matricola) riga.errori.push('Matricola mancante');
    if (!codiceProgetto) riga.errori.push('Codice progetto mancante');
    if (!testoData) riga.errori.push('Data mancante');
    else if (!riga.data) riga.errori.push(`Data non valida: "${testoData}" (usa gg/mm/aaaa)`);
    else if (riga.data < DATA_MINIMA) riga.errori.push(MESSAGGIO_DATA_MINIMA);
    if (!testoInizio) riga.errori.push('Ora inizio mancante');
    else if (!riga.oraInizio) riga.errori.push(`Ora inizio non valida: "${testoInizio}" (usa HH:MM)`);
    if (!testoFine) riga.errori.push('Ora fine mancante');
    else if (!riga.oraFine) riga.errori.push(`Ora fine non valida: "${testoFine}" (usa HH:MM)`);
    if (riga.oraInizio && riga.oraFine) {
      if (riga.oraFine <= riga.oraInizio) riga.errori.push("L'ora di fine deve essere dopo l'ora di inizio");
      else riga.minuti = durataMinuti(riga.oraInizio, riga.oraFine);
    }
    if (note && note.length > 500) riga.errori.push('Note troppo lunghe (massimo 500 caratteri)');
    righe.push(riga);
  }

  // Lo stesso ID due volte: vale la prima riga, le altre sono errori.
  const primaConId = new Map<number, number>();
  for (const r of righe) {
    if (r.ignorata || !r.idFascia) continue;
    const prima = primaConId.get(r.idFascia);
    if (prima) r.errori.push(`ID ripetuto: la stessa fascia è già alla riga ${prima} del file`);
    else primaConId.set(r.idFascia, r.riga);
  }

  // Fasce di Copilota citate dagli ID.
  const ids = [...primaConId.keys()];
  const salvate = ids.length
    ? await prisma.registrazioneOraria.findMany({
        where: { id: { in: ids } },
        include: { dipendente: { select: { matricola: true, cognome: true, nome: true } }, progetto: { select: { codice: true, nome: true } } },
      })
    : [];
  const perId = new Map(salvate.map((s) => [s.id, s]));
  for (const r of righe) {
    if (r.ignorata || !r.idFascia || primaConId.get(r.idFascia) !== r.riga) continue;
    const s = perId.get(r.idFascia);
    if (!s) {
      if (r.azione === 'eliminata') r.ignorata = 'Fascia già cancellata in Copilota';
      else r.errori.push(`La fascia con ID ${r.idFascia} non c'è più in Copilota (cancellata dopo che hai scaricato il file): svuota l'ID per inserirla di nuovo`);
      continue;
    }
    r.prima = descriviFascia(s);
    r.dataPrima = s.data;
    if (r.azione === 'eliminata') {
      // L'anteprima mostra la fascia che si cancella com'è in Copilota.
      Object.assign(r, {
        matricola: s.dipendente.matricola, data: s.data, oraInizio: s.oraInizio, oraFine: s.oraFine, codiceProgetto: s.progetto.codice,
        note: s.note, dipendente: `${s.dipendente.cognome} ${s.dipendente.nome}`, progetto: s.progetto.nome, minuti: durataMinuti(s.oraInizio, s.oraFine),
      });
    } else {
      r.azione = 'modificata'; // diventa "invariata" se tutti i valori coincidono (sotto)
      if (!conNote) r.note = s.note; // senza la colonna Note, le note restano quelle di Copilota
    }
  }

  const daControllare = righe.filter((r) => !r.ignorata);
  if (!daControllare.length) {
    const esito = vuoto(righe.length ? 'Il file contiene solo la riga di esempio: aggiungi le ore da importare' : 'Il file non contiene ore da importare');
    return { ...esito, righe, riepilogo: { ...esito.riepilogo, totali: righe.length, ignorate: righe.length } };
  }

  // Seconda passata: dipendenti e progetti per matricola/codice, regole e sovrapposizioni.
  // Giorno 26: il dipendente si riconosce dal NUMERO di matricola (unico fra tutti), così
  // valgono anche i file vecchi con "0004" o con la sigla del contratto di prima ("DET-0004"
  // per chi ora è IND-0004). Le matricole senza numero si confrontano com'erano.
  const attive = daControllare.filter((r) => r.azione === 'nuova' || r.azione === 'modificata');
  const [tuttiDip, progetti] = await Promise.all([
    prisma.dipendente.findMany(),
    prisma.progetto.findMany({ where: { codice: { in: [...new Set(attive.map((r) => r.codiceProgetto))] } } }),
  ]);
  const perNumero = new Map(tuttiDip.flatMap((d) => (numeroMatricola(d.matricola) !== null ? [[numeroMatricola(d.matricola)!, d] as const] : [])));
  const perTesto = new Map(tuttiDip.map((d) => [d.matricola.toUpperCase(), d]));
  const trova = (matricola: string) => {
    const numero = numeroMatricola(matricola);
    return (numero !== null ? perNumero.get(numero) : undefined) ?? perTesto.get(matricola.trim().toUpperCase());
  };
  const perCodice = new Map(progetti.map((p) => [p.codice, p]));
  for (const r of attive) {
    const dip = r.matricola ? trova(r.matricola) : undefined;
    const prog = perCodice.get(r.codiceProgetto);
    // Da qui la riga usa la matricola attuale: "0004" e "IND-0004" nello stesso file sono la stessa persona.
    if (dip) {
      r.matricola = dip.matricola;
      r.dipendente = `${dip.cognome} ${dip.nome}`;
      r.dipendenteId = dip.id;
    } else if (r.matricola) r.errori.push(`Dipendente inesistente: matricola "${r.matricola}"`);
    if (prog) {
      r.progetto = prog.nome;
      r.progettoId = prog.id;
    } else if (r.codiceProgetto) r.errori.push(`Progetto inesistente: codice "${r.codiceProgetto}"`);
  }

  // Righe con ID: uguali a Copilota → invariate; cambiate → controllo della versione.
  for (const r of attive) {
    if (r.azione !== 'modificata' || !r.idFascia) continue;
    const s = perId.get(r.idFascia);
    if (!s) continue;
    const uguale =
      r.dipendenteId === s.dipendenteId && r.progettoId === s.progettoId && r.data === s.data && r.oraInizio === s.oraInizio && r.oraFine === s.oraFine && (r.note ?? '') === (s.note ?? '');
    if (uguale && !r.errori.length) {
      r.azione = 'invariata';
      continue;
    }
    const versione = versioni.get(r);
    if (versione && versione !== s.aggiornatoIl.toISOString()) {
      r.errori.push(`Questa fascia è stata cambiata in Copilota dopo che hai scaricato il file (ora è ${r.prima}): riscarica il file e rifai la modifica`);
    }
  }

  // Stato finale: le fasce di Copilota che il file cambia o cancella non contano più come "già registrate".
  const daScrivere = attive.filter((r) => r.azione !== 'invariata');
  const toccate = new Set(daControllare.flatMap((r) => ((r.azione === 'modificata' || r.azione === 'eliminata') && r.idFascia ? [r.idFascia] : [])));
  const dipendenteIds = [...new Set(daScrivere.flatMap((r) => (r.dipendenteId ? [r.dipendenteId] : [])))];
  const date = daScrivere.map((r) => r.data).filter((d): d is string => !!d).sort();
  const contesto = date.length && dipendenteIds.length
    ? await caricaContestoOre(prisma, { dipendenteIds, da: date[0], a: date[date.length - 1], oggi })
    : null;
  const esistenti = contesto
    ? await prisma.registrazioneOraria.findMany({
        where: { dipendenteId: { in: dipendenteIds }, data: { gte: date[0], lte: date[date.length - 1] } },
        include: { progetto: { select: { codice: true } } },
      })
    : [];
  const restanti = esistenti.filter((e) => !toccate.has(e.id));

  // Indici per dipendente e giorno (04/12/2026, test di carico): con 20.000 righe i confronti di ogni riga
  // con tutte le altre costavano secondi. Stessi controlli, stesso ordine dei messaggi.
  const giorno = (dipendenteId: number | undefined, data: string | null) => `${dipendenteId}|${data}`;
  const indice = <T,>(elenco: T[], chiave: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of elenco) {
      const k = chiave(x);
      const g = m.get(k);
      if (g) g.push(x);
      else m.set(k, [x]);
    }
    return m;
  };
  const esistentiDelGiorno = indice(esistenti, (e) => giorno(e.dipendenteId, e.data));
  const restantiDelGiorno = indice(restanti, (e) => giorno(e.dipendenteId, e.data));
  const fileDelGiorno = indice(daScrivere, (x) => giorno(x.dipendenteId, x.data));
  const progettoPerId = new Map(progetti.map((p) => [p.id, p]));
  for (const r of daScrivere) {
    const dip = r.dipendenteId;
    const prog = r.progettoId ? progettoPerId.get(r.progettoId) : undefined;
    if (!dip || !prog || !r.data || !contesto) continue;
    // Correggendo una fascia vecchia, un progetto chiuso o tolto già presente quel giorno resta ammesso (come nel calendario).
    const giaPresenti = r.azione === 'modificata' ? new Set((esistentiDelGiorno.get(giorno(dip, r.data)) ?? []).map((e) => e.progettoId)) : undefined;
    for (const e of erroriRegole(contesto, { dipendenteId: dip, data: r.data, progettoId: prog.id }, giaPresenti)) r.errori.push(e.messaggio);
    if (r.oraInizio && r.oraFine && r.minuti) {
      const fascia = { oraInizio: r.oraInizio, oraFine: r.oraFine };
      const restantiOggi = restantiDelGiorno.get(giorno(dip, r.data)) ?? [];
      const fileOggi = fileDelGiorno.get(giorno(dip, r.data)) ?? [];
      const giaInDb = restantiOggi.find((e) => siSovrappongono(fascia, e));
      if (giaInDb) {
        r.errori.push(`Si sovrappone alle ore già registrate ${giaInDb.oraInizio}-${giaInDb.oraFine} (${giaInDb.progetto.codice}) del ${formattaData(r.data)}`);
      }
      const nelFile = fileOggi.find(
        (altra) => altra !== r && altra.riga < r.riga && altra.oraInizio && altra.oraFine && altra.minuti && siSovrappongono(fascia, { oraInizio: altra.oraInizio, oraFine: altra.oraFine }),
      );
      if (nelFile) r.errori.push(`Si sovrappone alla riga ${nelFile.riga} del file (${nelFile.oraInizio}-${nelFile.oraFine})`);

      // Ore massime giornaliere del progetto: ore che restano nel database + righe precedenti del
      // file per lo stesso dipendente, giorno e progetto + questa riga.
      if (prog.maxMinutiGiorno != null) {
        const giaInDbMinuti = restantiOggi
          .filter((e) => e.progettoId === prog.id)
          .reduce((s, e) => s + durataMinuti(e.oraInizio, e.oraFine), 0);
        const precedentiNelFile = fileOggi
          .filter((x) => x.riga < r.riga && x.progettoId === prog.id && x.minuti)
          .reduce((s, x) => s + (x.minuti ?? 0), 0);
        const totale = giaInDbMinuti + precedentiNelFile + r.minuti;
        if (totale > prog.maxMinutiGiorno) r.errori.push(messaggioMassimo(prog.codice, totale, prog.maxMinutiGiorno));
      }

      // Tetto giornaliero da contratto (11/12/2026, risposta 2b): come sopra ma su TUTTI i progetti del
      // dipendente in quel giorno (ore che restano nel database + righe precedenti del file + questa riga).
      const persona = contesto.dipendenti.get(dip);
      // ore da contratto di quel giorno (ripartizione lunedì → venerdì della scheda, 14/12/2026)
      const massimoGiorno = minutiMassimiGiorno(persona, r.data);
      if (persona && massimoGiorno != null) {
        const totaleGiorno =
          restantiOggi.reduce((s, e) => s + durataMinuti(e.oraInizio, e.oraFine), 0) +
          fileOggi.filter((x) => x.riga < r.riga && x.minuti).reduce((s, x) => s + (x.minuti ?? 0), 0) +
          r.minuti;
        // 15/12/2026: un permesso approvato quel giorno abbassa il tetto (ore + permesso entro le ore da contratto)
        const permesso = contesto.permessi.get(chiavePermesso(dip, r.data)) ?? 0;
        if (totaleGiorno + permesso > massimoGiorno) {
          const nome = `${persona.nome} ${persona.cognome}`;
          r.errori.push(permesso ? messaggioTettoPermesso(nome, r.data, totaleGiorno, permesso, massimoGiorno) : messaggioTettoGiorno(nome, totaleGiorno, massimoGiorno));
        }
      }
    }
  }

  // Mesi chiusi da HR (Giorno 37): né ore nuove, né correzioni, né cancellazioni.
  const chiusi = new Set((await prisma.meseChiuso.findMany({ select: { mese: true } })).map((m) => m.mese));
  if (chiusi.size) {
    for (const r of daControllare) {
      if (r.azione === 'invariata') continue;
      const mesi = new Set([...(r.azione !== 'eliminata' && r.data ? [r.data.slice(0, 7)] : []), ...(r.dataPrima ? [r.dataPrima.slice(0, 7)] : [])]);
      for (const m of mesi) if (chiusi.has(m)) r.errori.push(`Il mese di ${nomeMese(m)} è chiuso: HR deve prima riaprirlo`);
    }
  }

  const conErrori = daControllare.filter((r) => r.errori.length).length;
  const conta = (azione: AzioneRiga) => daControllare.filter((r) => r.azione === azione).length;
  const riepilogo = {
    totali: righe.length,
    valide: daControllare.length - conErrori,
    conErrori,
    ignorate: righe.length - daControllare.length,
    minuti: daScrivere.reduce((s, r) => s + (r.errori.length ? 0 : (r.minuti ?? 0)), 0),
    nuove: conta('nuova'),
    modificate: conta('modificata'),
    eliminate: conta('eliminata'),
    invariate: conta('invariata'),
  };
  const daFare = riepilogo.nuove + riepilogo.modificate + riepilogo.eliminate;
  return {
    righe,
    riepilogo,
    importabile: conErrori === 0 && daFare > 0,
    ...(conErrori === 0 && daFare === 0 ? { erroreFile: "Il file non ha differenze con Copilota: non c'è nulla da salvare" } : {}),
  };
}

/**
 * Salva un esito senza errori in una transazione: cancellazioni, correzioni, ore nuove (origine
 * IMPORT_EXCEL). Prima controlla i mesi chiusi (date nuove e di prima). Usato da Importa e dall'import
 * massivo. Restituisce quante righe di ogni tipo e le date toccate.
 */
export async function salvaOre(prisma: ClientDb, esito: EsitoAnalisi) {
  const valide = esito.righe.filter((r) => !r.ignorata);
  const nuove = valide.filter((r) => r.azione === 'nuova');
  const modificate = valide.filter((r) => r.azione === 'modificata');
  const eliminate = valide.filter((r) => r.azione === 'eliminata');
  // Giorno 37: nessuna riga in un mese chiuso da HR (tutto o niente, come il resto dell'import).
  // Dal 03/12/2026 contano anche le date di prima delle fasce corrette o cancellate.
  const date = [...nuove, ...modificate].map((r) => r.data!).concat([...modificate, ...eliminate].map((r) => r.dataPrima!));
  await controllaMesiAperti(prisma, date);
  // Tutto in una transazione: o si applica l'intero file o nulla (dentro quella del documento, se c'è).
  await inTransazione(prisma, async (tx) => {
    if (eliminate.length) await tx.registrazioneOraria.deleteMany({ where: { id: { in: eliminate.map((r) => r.idFascia!) } } });
    for (const r of modificate) {
      await tx.registrazioneOraria.update({
        where: { id: r.idFascia! },
        data: { dipendenteId: r.dipendenteId!, progettoId: r.progettoId!, data: r.data!, oraInizio: r.oraInizio!, oraFine: r.oraFine!, note: r.note },
      });
    }
    if (nuove.length) {
      await tx.registrazioneOraria.createMany({
        data: nuove.map((r) => ({
          dipendenteId: r.dipendenteId!, progettoId: r.progettoId!, data: r.data!, oraInizio: r.oraInizio!, oraFine: r.oraFine!, note: r.note, origine: 'IMPORT_EXCEL' as const,
        })),
      });
    }
  });
  return { nuove: nuove.length, modificate: modificate.length, eliminate: eliminate.length, date: [...date].sort() };
}

