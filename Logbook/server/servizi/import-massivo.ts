// "><(((º> sabusabu <º)))><"
/**
 * Import massivo (04/12/2026): dipendenti, progetti, assegnazioni, assenze e ore da una griglia di testo
 * (incollata da Excel o scritta nella pagina Importa) o dal modello .xlsx con un foglio per tipo.
 * Colonne in comune/import-massivo.ts. Lo vedono solo gli account di LOGBOOK_IMPORT_MASSIVO (richiesta:
 * «rendila visibile solo a me, Gaetano e admin»; vedi `autorizzatiImportMassivo`).
 *
 * Regole, le stesse delle schede di Copilota:
 * - dipendenti: schemaDipendente (codice fiscale, matricola con la sigla del contratto, date…), numero di
 *   matricola e codice fiscale unici; chi c'è già (stesso numero e stesso codice fiscale, o stesso nome se il codice
 *   fiscale manca nel file o nella scheda: è facoltativo dal 28/12/2026) si salta;
 * - progetti: schemaProgetto, codice unico; quelli già presenti si saltano;
 * - assegnazioni: dipendente e progetto esistenti, progetto non chiuso; dal 04/12/2026 anche i dipendenti
 *   cessati (risposta dell'utente: «permetti i cessati»), per caricare le ore del loro periodo di lavoro
 *   (quelle dopo la cessazione restano rifiutate dalle regole delle ore); la scheda del progetto no; già
 *   presenti = saltate;
 * - assenze: schemaAssenza, salvate come APPROVATE da chi importa (malattia e infortunio solo dopo la convalida
 *   di HR con la password, dal 14/12/2026: il conteggio `sanitarie` dell'analisi serve alla rotta per chiederla); niente sovrapposizioni con altre
 *   assenze (ferie e malattia coprono il giorno intero), niente ore già registrate nei giorni di ferie e
 *   malattia, niente mesi chiusi; un'assenza identica già presente si salta;
 * - ore: le regole dell'import classico (servizi/import-ore.ts, `analizzaFoglio`), riusate così come sono.
 * Tutto o niente: con anche un solo errore non si salva nulla; il salvataggio è una transazione.
 */
import ExcelJS from 'exceljs';
import type { PrismaClient, TipoContratto } from '../../generated/prisma/client';
import { assenzaSanitaria, periodiSovrapposti, schemaAssenza } from '../../comune/assenze';
import { daDataItaliana, formattaData, isDataValida } from '../../comune/date';
import {
  COLONNE_MASSIVO, ETICHETTE_MASSIVO, MAX_RIGHE_MASSIVO, normalizzaIntestazione, rigaVuota, TIPI_MASSIVO,
  type EsitoMassivo, type EsitoRigaMassiva, type TipoMassivo,
} from '../../comune/import-massivo';
import { numeroMatricola, SIGLE_CONTRATTO } from '../../comune/matricola';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { minutiMassimiGiorno } from '../../comune/registrazioni';
import { contaGiorniLavorativi } from '../../comune/riepiloghi';
import { ETICHETTE_CONTRATTO, schemaDipendente, schemaProgetto, TIPI_CONTRATTO, type DatiDipendente, type DatiProgetto } from '../../comune/schemi';
import { proprietariDi, type ConfigProprietario } from '../rotte/proprietario';
import { stileIntestazione, testoCella } from './excel';
import { analizzaFoglio, salvaOre, type EsitoAnalisi } from './import-ore';
import { meseDi } from './mesi-chiusi';
import { inTransazione, type ClientDb } from './transazioni';

// ── chi può usarlo ───────────────────────────────────────────────────────────────────────────

/**
 * Nomi utente autorizzati: LOGBOOK_IMPORT_MASSIVO (elenco separato da virgole) oppure, se manca, i
 * proprietari (LOGBOOK_PROPRIETARIO) e l'amministratore dell'installazione (LOGBOOK_ADMIN_USERNAME).
 * Serve comunque il ruolo di amministratore (HR).
 */
export function autorizzatiImportMassivo(env: NodeJS.ProcessEnv, proprietario: ConfigProprietario | undefined): string[] {
  const elenco = (env.LOGBOOK_IMPORT_MASSIVO ?? '').split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (elenco.length) return elenco;
  return [...new Set([...proprietariDi(proprietario).map((p) => p.username), (env.LOGBOOK_ADMIN_USERNAME ?? '').trim().toLowerCase()].filter(Boolean))];
}

export const puoImportMassivo = (utente: { ruolo: string; username: string } | undefined, autorizzati: string[]) =>
  !!utente && utente.ruolo === 'ADMIN' && autorizzati.includes(utente.username.toLowerCase());

// ── lettura del testo ────────────────────────────────────────────────────────────────────────

/** "05/11/2026", "5/11/2026", "05.11.2026", "05-11-2026", "2026-11-05" → ISO, oppure null. */
export function dataDaTesto(testo: string): string | null {
  const t = testo.trim();
  if (!t) return null;
  if (isDataValida(t)) return t;
  return daDataItaliana(t.replace(/[.-]/g, '/'));
}

/** "2", "2,5", "2.5", "2:30" → minuti, oppure null. */
export function minutiDaTesto(testo: string): number | null {
  const t = testo.trim().replace(',', '.');
  if (!t) return null;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (hm) return Number(hm[2]) < 60 ? Number(hm[1]) * 60 + Number(hm[2]) : null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 60) : null;
}

/** "1.234,50 €", "22,5", "30000" → numero, oppure null (vuoto = null, non valido = NaN). */
export function numeroDaTesto(testo: string): number | null {
  let t = testo.trim().replace(/€/g, '').replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  return Number(t);
}

const confronta = (s: string) => normalizzaIntestazione(s).replace(/[^a-z0-9]/g, '');

function contrattoDaTesto(testo: string): TipoContratto | null {
  const t = confronta(testo);
  if (!t) return null;
  for (const tipo of TIPI_CONTRATTO) {
    if (confronta(tipo) === t || confronta(ETICHETTE_CONTRATTO[tipo]) === t || confronta(SIGLE_CONTRATTO[tipo]) === t) return tipo;
  }
  // "indeterminato", "determinato" senza "tempo"
  return TIPI_CONTRATTO.find((tipo) => confronta(ETICHETTE_CONTRATTO[tipo]).endsWith(t) && t.length >= 5) ?? null;
}

function siNoDaTesto(testo: string): boolean | null {
  const t = confronta(testo);
  if (['', 'no', 'n', '0', 'false', 'falso'].includes(t)) return false;
  if (['si', 's', 'x', '1', 'true', 'vero'].includes(t)) return true;
  return null;
}

/** Id per query al massimo: i database hanno un limite di parametri per singola query. */
const BLOCCO_ID = 500;
function* aBlocchi<T>(elenco: T[], dimensione: number): Generator<T[]> {
  for (let i = 0; i < elenco.length; i += dimensione) yield elenco.slice(i, i + dimensione);
}

/** Raggruppa per chiave (confronti per dipendente senza scorrere ogni volta tutto l'elenco). */
function perChiave<T>(elenco: T[], chiave: (x: T) => number): Map<number, T[]> {
  const m = new Map<number, T[]>();
  for (const x of elenco) m.set(chiave(x), [...(m.get(chiave(x)) ?? []), x]);
  return m;
}

/** Messaggi di un errore Zod, senza ripetizioni. */
const messaggi = (issues: { message: string }[]) => [...new Set(issues.map((i) => i.message))];

// ── Excel → griglie di testo ─────────────────────────────────────────────────────────────────

const due = (n: number) => String(n).padStart(2, '0');

const COLONNE_DATA = new Set(['dataAssunzione', 'dataCessazione', 'dataInizio', 'dataFine', 'data']);
const COLONNE_ORA = new Set(['oraInizio', 'oraFine']);

/**
 * Valore di una cella come lo scriverebbe una persona: date gg/mm/aaaa, orari HH:MM, numeri con la virgola.
 * Nelle colonne di date e orari un numero è il seriale di Excel (data vera in una cella formattata come
 * testo, o incollata): si riporta a data o orario.
 */
function testoDaCella(cella: ExcelJS.Cell, chiave: string): string {
  let v = cella.value as unknown;
  if (v && typeof v === 'object' && !(v instanceof Date) && 'result' in (v as object)) v = (v as { result: unknown }).result;
  if (typeof v === 'number' && COLONNE_DATA.has(chiave) && v > 20000 && v < 80000) v = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000); // floor: l'ora dopo la virgola non sposta il giorno
  if (typeof v === 'number' && COLONNE_ORA.has(chiave) && v >= 0 && v < 1) {
    const minuti = Math.round(v * 1440);
    return `${due(Math.floor(minuti / 60))}:${due(minuti % 60)}`;
  }
  if (v instanceof Date) {
    // Le date di Excel prima del 1900 sono orari (frazione di giorno): ExcelJS le dà come Date del 1899.
    if (v.getUTCFullYear() < 1900) return `${due(v.getUTCHours())}:${due(v.getUTCMinutes())}`;
    return `${due(v.getUTCDate())}/${due(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  }
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'boolean') return v ? 'sì' : 'no';
  return testoCella(cella);
}

/**
 * Legge un .xlsx: per ogni foglio che si chiama come un tipo (Dipendenti, Progetti, Assegnazioni, Assenze,
 * Ore) le righe nell'ordine delle colonne della griglia, riconosciute dal nome dell'intestazione.
 */
export function grigliaDaLibro(libro: ExcelJS.Workbook): { fogli: Partial<Record<TipoMassivo, string[][]>>; avvisi: string[] } {
  const fogli: Partial<Record<TipoMassivo, string[][]>> = {};
  const avvisi: string[] = [];
  for (const foglio of libro.worksheets) {
    const tipo = TIPI_MASSIVO.find((t) => confronta(ETICHETTE_MASSIVO[t]) === confronta(foglio.name));
    if (!tipo) continue;
    const colonne = COLONNE_MASSIVO[tipo];
    const posizioni = new Map<number, number>(); // colonna Excel → indice nella griglia
    foglio.getRow(1).eachCell((cella, n) => {
      const nome = normalizzaIntestazione(testoCella(cella));
      const i = colonne.findIndex((c) => c.alias.some((a) => normalizzaIntestazione(a) === nome));
      if (i >= 0 && ![...posizioni.values()].includes(i)) posizioni.set(n, i);
    });
    const mancanti = colonne.filter((c, i) => c.obbligatoria && ![...posizioni.values()].includes(i)).map((c) => c.titolo);
    if (mancanti.length) avvisi.push(`Foglio «${foglio.name}»: mancano le colonne ${mancanti.join(', ')}`);
    const righe: string[][] = [];
    for (let r = 2; r <= foglio.rowCount; r++) {
      const riga = colonne.map(() => '');
      for (const [n, i] of posizioni) riga[i] = testoDaCella(foglio.getRow(r).getCell(n), colonne[i].chiave);
      if (!rigaVuota(riga)) righe.push(riga);
    }
    fogli[tipo] = righe;
  }
  if (!Object.keys(fogli).length) avvisi.push('Nessun foglio riconosciuto: i fogli devono chiamarsi Dipendenti, Progetti, Assegnazioni, Assenze o Ore (usa il modello)');
  return { fogli, avvisi };
}

/** Modello .xlsx: un foglio per tipo con intestazioni, una riga d'esempio in grigio e note, Istruzioni ed Elenchi. */
export async function creaModelloMassivo(prisma: PrismaClient): Promise<ExcelJS.Workbook> {
  const [dipendenti, progetti] = await Promise.all([
    prisma.dipendente.findMany({ where: { stato: 'ATTIVO' }, orderBy: [{ cognome: 'asc' }, { nome: 'asc' }], select: { matricola: true, cognome: true, nome: true } }),
    prisma.progetto.findMany({ where: { stato: { not: 'CHIUSO' } }, orderBy: { codice: 'asc' }, select: { codice: true, nome: true } }),
  ]);
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Copilota';
  const ist = libro.addWorksheet('Istruzioni');
  ist.columns = [{ width: 22 }, { width: 110 }];
  ist.addRow(['Copilota — import massivo']).font = { bold: true, size: 14, color: { argb: 'FF0C4577' } };
  ist.addRow([]);
  for (const r of [
    ['Ordine', 'Dipendenti → Progetti → Assegnazioni → Assenze → Ore: ogni foglio usa le matricole e i codici dei fogli prima, che devono essere già salvati.'],
    ['Come', 'In Copilota: Importa → Import massivo → Carica Excel. Ogni foglio riempie la sua scheda; poi Controlla e Salva, una scheda alla volta.'],
    ['Riga d\'esempio', 'La riga 2 di ogni foglio (in grigio) è un esempio: cancellala o sovrascrivila.'],
    ['Codici', 'Dipendenti e progetti si indicano con matricola e codice: gli id interni li trova Copilota.'],
    ['Già presenti', 'Dipendenti, progetti, assegnazioni e assenze già in Copilota vengono saltati, non modificati: per cambiarli usa la loro scheda.'],
    ['Tutto o niente', 'Se anche una sola riga ha un errore non si salva nulla: Copilota indica la riga e il motivo.'],
    ['Formati', 'Date gg/mm/aaaa, orari HH:MM, importi con la virgola (22,50).'],
  ] as [string, string][]) {
    const riga = ist.addRow(r);
    riga.getCell(1).font = { bold: true };
    riga.alignment = { wrapText: true, vertical: 'top' };
  }
  for (const tipo of TIPI_MASSIVO) {
    const foglio = libro.addWorksheet(ETICHETTE_MASSIVO[tipo], { views: [{ state: 'frozen', ySplit: 1 }] });
    const colonne = COLONNE_MASSIVO[tipo];
    foglio.columns = colonne.map((c) => ({ header: c.titolo + (c.obbligatoria ? ' *' : ''), width: Math.max(12, c.larghezza * 1.6), style: { numFmt: '@' } }));
    stileIntestazione(foglio.getRow(1));
    colonne.forEach((c, i) => {
      if (c.aiuto) foglio.getRow(1).getCell(i + 1).note = c.aiuto;
    });
    const esempio = foglio.addRow(colonne.map((c) => c.esempio));
    esempio.font = { italic: true, color: { argb: 'FF9CA3AF' } };
  }
  const el = libro.addWorksheet('Elenchi');
  el.columns = [{ width: 12 }, { width: 28 }, { width: 3 }, { width: 14 }, { width: 34 }];
  stileIntestazione(el.addRow(['Matricola', 'Dipendente', '', 'Codice progetto', 'Progetto']));
  for (let i = 0; i < Math.max(dipendenti.length, progetti.length); i++) {
    const d = dipendenti[i];
    const p = progetti[i];
    el.addRow([d?.matricola ?? null, d ? `${d.cognome} ${d.nome}` : null, null, p?.codice ?? null, p?.nome ?? null]);
  }
  return libro;
}

// ── controllo ────────────────────────────────────────────────────────────────────────────────

type RigaTesto = Record<string, string>;
/** Riga letta: valori per chiave di colonna, numero di riga nella griglia (da 1). */
type RigaLetta = { n: number; v: RigaTesto };

/**
 * Esito del controllo con ciò che serve per salvare (non esce verso l'interfaccia). `sanitarie`: quante righe di
 * malattia o infortunio verrebbero salvate (solo per le assenze): se ce ne sono, la conferma chiede la password di HR
 * (14/12/2026, rotte/import-massivo.ts). Lo stesso numero è nell'esito (`esito.sanitarie`) per l'interfaccia.
 */
export type AnalisiMassiva = { esito: EsitoMassivo; sanitarie?: number; salva: (db: ClientDb, utenteId: number) => Promise<{ salvate: number }> };

/** Le righe della griglia come oggetti per chiave; quelle vuote si tolgono (contano nella numerazione). */
function leggiGriglia(tipo: TipoMassivo, righe: string[][]): RigaLetta[] {
  const colonne = COLONNE_MASSIVO[tipo];
  return righe.flatMap((riga, i) => (rigaVuota(riga) ? [] : [{ n: i + 1, v: Object.fromEntries(colonne.map((c, k) => [c.chiave, String(riga[k] ?? '').trim()])) }]));
}

function chiudi(tipo: TipoMassivo, righe: EsitoRigaMassiva[]): EsitoMassivo {
  const conta = (a: EsitoRigaMassiva['azione']) => righe.filter((r) => r.azione === a && !r.errori.length).length;
  const conErrori = righe.filter((r) => r.errori.length).length;
  const nuove = conta('nuova');
  const esito: EsitoMassivo = {
    tipo,
    righe,
    riepilogo: { totali: righe.length, nuove, presenti: conta('presente'), ignorate: conta('ignorata'), conErrori },
    importabile: conErrori === 0 && nuove > 0,
  };
  if (!righe.length) esito.erroreGenerale = 'Nessuna riga da controllare';
  else if (!conErrori && !nuove) esito.erroreGenerale = 'Niente di nuovo da salvare: le righe sono già tutte in Copilota';
  return esito;
}

/** Riga d'esempio del modello (uguale all'esempio delle colonne): si ignora. */
const eEsempio = (tipo: TipoMassivo, r: RigaLetta) => COLONNE_MASSIVO[tipo].every((c) => (r.v[c.chiave] ?? '') === c.esempio);

export async function analizzaMassivo(prisma: ClientDb, tipo: TipoMassivo, griglia: string[][], oggi: string): Promise<AnalisiMassiva> {
  if (griglia.length > MAX_RIGHE_MASSIVO[tipo]) {
    return { esito: { ...chiudi(tipo, []), erroreGenerale: `Troppe righe: massimo ${MAX_RIGHE_MASSIVO[tipo]} per ${ETICHETTE_MASSIVO[tipo].toLowerCase()}` }, salva: async () => ({ salvate: 0 }) };
  }
  const tutte = leggiGriglia(tipo, griglia);
  const righe = tutte.filter((r) => !eEsempio(tipo, r));
  const esempi: EsitoRigaMassiva[] = tutte.filter((r) => eEsempio(tipo, r)).map((r) => ({ riga: r.n, errori: [], azione: 'ignorata', nota: 'Riga d\'esempio del modello' }));
  const conEsempi = (a: AnalisiMassiva): AnalisiMassiva => {
    const tutteLeRighe = [...esempi, ...a.esito.righe].sort((x, y) => x.riga - y.riga);
    return {
      ...a,
      esito: {
        ...chiudi(tipo, tutteLeRighe),
        ...(a.esito.erroreGenerale && !a.esito.righe.length ? { erroreGenerale: a.esito.erroreGenerale } : {}),
        // chiudi() ricostruisce l'esito: il conteggio di malattie e infortuni da salvare va riportato
        ...(a.sanitarie ? { sanitarie: a.sanitarie } : {}),
      },
    };
  };
  switch (tipo) {
    case 'dipendenti': return conEsempi(await analizzaDipendenti(prisma, righe));
    case 'progetti': return conEsempi(await analizzaProgetti(prisma, righe));
    case 'assegnazioni': return conEsempi(await analizzaAssegnazioni(prisma, righe));
    case 'assenze': return conEsempi(await analizzaAssenze(prisma, righe));
    case 'ore': return conEsempi(await analizzaOre(prisma, righe, oggi));
  }
}

/** Il dipendente di una matricola (anche solo il numero o con la sigla vecchia, come l'import delle ore). */
function trovaDipendente<T extends { matricola: string }>(dipendenti: T[]) {
  const perNumero = new Map(dipendenti.flatMap((d) => (numeroMatricola(d.matricola) !== null ? [[numeroMatricola(d.matricola)!, d] as const] : [])));
  const perTesto = new Map(dipendenti.map((d) => [d.matricola.toUpperCase(), d]));
  return (matricola: string) => {
    const numero = numeroMatricola(matricola);
    return (numero !== null ? perNumero.get(numero) : undefined) ?? perTesto.get(matricola.trim().toUpperCase());
  };
}

async function analizzaDipendenti(prisma: ClientDb, righe: RigaLetta[]): Promise<AnalisiMassiva> {
  const esistenti = await prisma.dipendente.findMany({ select: { matricola: true, codiceFiscale: true, cognome: true, nome: true } });
  const esiti: EsitoRigaMassiva[] = [];
  const daCreare: DatiDipendente[] = [];
  const numeriFile = new Map<number, number>();
  const cfFile = new Map<string, number>();
  for (const r of righe) {
    const errori: string[] = [];
    const contratto = contrattoDaTesto(r.v.tipoContratto);
    if (r.v.tipoContratto && !contratto) errori.push(`Contratto "${r.v.tipoContratto}" non riconosciuto`);
    const dataAssunzione = dataDaTesto(r.v.dataAssunzione);
    const dataCessazione = dataDaTesto(r.v.dataCessazione);
    if (r.v.dataAssunzione && !dataAssunzione) errori.push(`Data di assunzione non valida: "${r.v.dataAssunzione}" (gg/mm/aaaa)`);
    if (r.v.dataCessazione && !dataCessazione) errori.push(`Data di cessazione non valida: "${r.v.dataCessazione}" (gg/mm/aaaa)`);
    const lorda = numeroDaTesto(r.v.pagaLorda);
    const netta = numeroDaTesto(r.v.pagaNetta);
    if (lorda !== null && !(lorda > 0)) errori.push(`Costo lordo non valido: "${r.v.pagaLorda}"`);
    if (netta !== null && !(netta >= 0)) errori.push(`Paga netta non valida: "${r.v.pagaNetta}"`);
    if (netta !== null && lorda === null) errori.push('La paga netta va insieme al costo lordo');
    const ore = numeroDaTesto(r.v.oreSettimanali);
    const letto = schemaDipendente.safeParse({
      matricola: r.v.matricola, nome: r.v.nome, cognome: r.v.cognome, codiceFiscale: r.v.codiceFiscale, email: r.v.email, telefono: r.v.telefono,
      mansione: r.v.mansione, reparto: r.v.reparto, dataAssunzione: dataAssunzione ?? undefined, dataCessazione: dataCessazione ?? '',
      tipoContratto: contratto ?? undefined, oreSettimanali: ore === null ? undefined : ore,
      paghe: lorda && dataAssunzione ? [{ dalMese: dataAssunzione.slice(0, 7), alMese: null, lordoCent: Math.round(lorda * 100), nettoCent: netta === null ? null : Math.round(netta * 100) }] : [],
      stato: dataCessazione ? 'CESSATO' : 'ATTIVO',
    });
    // Campi già segnalati sopra (data o contratto non leggibili): lo schema non li ripete.
    const giaSegnalati = new Set([...(r.v.tipoContratto && !contratto ? ['tipoContratto'] : []), ...(r.v.dataAssunzione && !dataAssunzione ? ['dataAssunzione'] : []), ...(r.v.dataCessazione && !dataCessazione ? ['dataCessazione'] : [])]);
    if (!letto.success) errori.push(...messaggi(letto.error.issues.filter((i) => !giaSegnalati.has(String(i.path[0])))));
    let azione: EsitoRigaMassiva['azione'] = 'nuova';
    let nota: string | undefined;
    if (letto.success && !errori.length) {
      const d = letto.data;
      const numero = numeroMatricola(d.matricola);
      const stessoCf = d.codiceFiscale ? esistenti.find((e) => e.codiceFiscale === d.codiceFiscale) : undefined;
      const stessoNumero = esistenti.find((e) => numero !== null && numeroMatricola(e.matricola) === numero);
      // Senza codice fiscale da una delle due parti la persona si riconosce da numero di matricola + cognome e nome:
      // così un file senza codici ricaricato due volte dà «già presente» e non un errore a ogni riga.
      const stessaPersona =
        stessoNumero && !stessoCf && (!d.codiceFiscale || !stessoNumero.codiceFiscale) && confronta(`${stessoNumero.cognome} ${stessoNumero.nome}`) === confronta(`${d.cognome} ${d.nome}`);
      if (stessoNumero && (stessoNumero === stessoCf || stessaPersona)) {
        azione = 'presente';
        nota = `C'è già: ${stessoNumero.cognome} ${stessoNumero.nome} (${stessoNumero.matricola})`;
      } else {
        if (stessoCf) errori.push(`Codice fiscale già registrato per ${stessoCf.cognome} ${stessoCf.nome} (${stessoCf.matricola})`);
        if (stessoNumero) errori.push(`Numero di matricola già usato da ${stessoNumero.cognome} ${stessoNumero.nome} (${stessoNumero.matricola})`);
      }
      if (numero !== null && numeriFile.has(numero)) errori.push(`Numero di matricola ripetuto: è già alla riga ${numeriFile.get(numero)}`);
      if (d.codiceFiscale && cfFile.has(d.codiceFiscale)) errori.push(`Codice fiscale ripetuto: è già alla riga ${cfFile.get(d.codiceFiscale)}`);
      if (numero !== null && !numeriFile.has(numero)) numeriFile.set(numero, r.n);
      if (d.codiceFiscale && !cfFile.has(d.codiceFiscale)) cfFile.set(d.codiceFiscale, r.n);
      if (azione === 'nuova' && !errori.length) daCreare.push(d);
      if (!nota) nota = `${d.cognome} ${d.nome} · ${d.matricola}`;
    }
    esiti.push({ riga: r.n, errori, azione, nota });
  }
  return {
    esito: chiudi('dipendenti', esiti),
    salva: async (p) => {
      // Mansioni nell'elenco (si arricchisce, come dalla scheda): quella scritta con altre maiuscole usa il nome già presente.
      const elenco = await p.mansione.findMany();
      const nuoveMansioni = new Map<string, string>();
      for (const d of daCreare) {
        if (!d.mansione) continue;
        const uguale = elenco.find((m) => m.nome.toLocaleLowerCase('it') === d.mansione!.toLocaleLowerCase('it'));
        if (uguale) d.mansione = uguale.nome;
        else nuoveMansioni.set(d.mansione.toLocaleLowerCase('it'), nuoveMansioni.get(d.mansione.toLocaleLowerCase('it')) ?? d.mansione);
      }
      for (const d of daCreare) if (d.mansione) d.mansione = nuoveMansioni.get(d.mansione.toLocaleLowerCase('it')) ?? d.mansione;
      // Inserimenti in blocco (test di carico del 04/12/2026): uno per dipendente erano 5.000 viaggi al database.
      // Prima le schede, poi gli id ritrovati dalla matricola (unica e sempre presente), poi le paghe; tutto in una transazione.
      await inTransazione(p, async (tx) => {
        if (nuoveMansioni.size) await tx.mansione.createMany({ data: [...nuoveMansioni.values()].map((nome) => ({ nome })) });
        await tx.dipendente.createMany({
          data: daCreare.map(({ paghe, ...scheda }) => ({ ...scheda, costoOrarioLordoCent: paghe?.[0]?.lordoCent ?? null, costoOrarioNettoCent: paghe?.[0]?.nettoCent ?? null })),
        });
        const conPaga = daCreare.filter((d) => d.paghe?.length);
        const idPerMatricola = new Map<string, number>();
        for (const blocco of aBlocchi(conPaga.map((d) => d.matricola), BLOCCO_ID)) {
          for (const d of await tx.dipendente.findMany({ where: { matricola: { in: blocco } }, select: { id: true, matricola: true } })) idPerMatricola.set(d.matricola, d.id);
        }
        if (conPaga.length) await tx.pagaOraria.createMany({ data: conPaga.map((d) => ({ ...d.paghe![0], dipendenteId: idPerMatricola.get(d.matricola)! })) });
      });
      return { salvate: daCreare.length };
    },
  };
}

async function analizzaProgetti(prisma: ClientDb, righe: RigaLetta[]): Promise<AnalisiMassiva> {
  const esistenti = new Map((await prisma.progetto.findMany({ select: { codice: true, nome: true } })).map((p) => [p.codice, p]));
  const esiti: EsitoRigaMassiva[] = [];
  const daCreare: (DatiProgetto & { preventivoOre: number | null; preventivoManodoperaCent: number | null })[] = [];
  const codiciFile = new Map<string, number>();
  const stati: Record<string, string> = { attivo: 'ATTIVO', sospeso: 'SOSPESO', chiuso: 'CHIUSO', '': 'ATTIVO' };
  for (const r of righe) {
    const errori: string[] = [];
    const stato = stati[confronta(r.v.stato)];
    if (!stato) errori.push(`Stato "${r.v.stato}" non riconosciuto (Attivo, Sospeso, Chiuso)`);
    const dataInizio = dataDaTesto(r.v.dataInizio);
    const dataFine = dataDaTesto(r.v.dataFine);
    if (r.v.dataInizio && !dataInizio) errori.push(`Data di inizio non valida: "${r.v.dataInizio}" (gg/mm/aaaa)`);
    if (r.v.dataFine && !dataFine) errori.push(`Data di fine non valida: "${r.v.dataFine}" (gg/mm/aaaa)`);
    const massimo = r.v.oreMassime ? minutiDaTesto(r.v.oreMassime) : null;
    if (r.v.oreMassime && massimo === null) errori.push(`Ore massime non valide: "${r.v.oreMassime}" (es. 9 o 8:30)`);
    const prevOre = numeroDaTesto(r.v.preventivoOre);
    const prevEuro = numeroDaTesto(r.v.preventivoEuro);
    if (prevOre !== null && !(prevOre >= 0 && prevOre <= 10_000_000)) errori.push(`Preventivo ore non valido: "${r.v.preventivoOre}"`);
    if (prevEuro !== null && !(prevEuro >= 0 && prevEuro <= 1_000_000_000)) errori.push(`Preventivo € non valido: "${r.v.preventivoEuro}"`);
    const letto = schemaProgetto.safeParse({
      codice: r.v.codice, nome: r.v.nome, cliente: r.v.cliente, dataInizio: dataInizio ?? undefined, dataFine: dataFine ?? '',
      stato: stato ?? 'ATTIVO', colore: '', maxMinutiGiorno: massimo === null ? '' : massimo, descrizione: r.v.descrizione, commessaSkytower: '',
    });
    const giaSegnalati = new Set([...(r.v.dataInizio && !dataInizio ? ['dataInizio'] : []), ...(r.v.dataFine && !dataFine ? ['dataFine'] : [])]);
    if (!letto.success) errori.push(...messaggi(letto.error.issues.filter((i) => !giaSegnalati.has(String(i.path[0])))));
    let azione: EsitoRigaMassiva['azione'] = 'nuova';
    let nota: string | undefined;
    if (letto.success && !errori.length) {
      const p = letto.data;
      const presente = esistenti.get(p.codice);
      if (presente) {
        azione = 'presente';
        nota = `C'è già: ${presente.codice} · ${presente.nome}`;
      }
      if (codiciFile.has(p.codice)) errori.push(`Codice ripetuto: è già alla riga ${codiciFile.get(p.codice)}`);
      else codiciFile.set(p.codice, r.n);
      if (azione === 'nuova' && !errori.length) daCreare.push({ ...p, preventivoOre: prevOre, preventivoManodoperaCent: prevEuro === null ? null : Math.round(prevEuro * 100) });
      nota ??= `${p.codice} · ${p.nome}`;
    }
    esiti.push({ riga: r.n, errori, azione, nota });
  }
  return {
    esito: chiudi('progetti', esiti),
    salva: async (p) => {
      await inTransazione(p, (tx) => tx.progetto.createMany({ data: daCreare }));
      return { salvate: daCreare.length };
    },
  };
}

async function analizzaAssegnazioni(prisma: ClientDb, righe: RigaLetta[]): Promise<AnalisiMassiva> {
  const [dipendenti, progetti, assegnazioni] = await Promise.all([
    prisma.dipendente.findMany({ select: { id: true, matricola: true, cognome: true, nome: true, stato: true, dataCessazione: true } }),
    prisma.progetto.findMany({ select: { id: true, codice: true, nome: true, stato: true } }),
    prisma.assegnazioneProgetto.findMany({ select: { progettoId: true, dipendenteId: true } }),
  ]);
  const trova = trovaDipendente(dipendenti);
  const perCodice = new Map(progetti.map((p) => [p.codice, p]));
  const gia = new Set(assegnazioni.map((a) => `${a.progettoId}:${a.dipendenteId}`));
  const nelFile = new Map<string, number>();
  const esiti: EsitoRigaMassiva[] = [];
  const daCreare: { progettoId: number; dipendenteId: number; caposquadra: boolean }[] = [];
  for (const r of righe) {
    const errori: string[] = [];
    const codice = r.v.codiceProgetto.toUpperCase();
    if (!codice) errori.push('Codice progetto mancante');
    if (!r.v.matricola) errori.push('Matricola mancante');
    const p = codice ? perCodice.get(codice) : undefined;
    const d = r.v.matricola ? trova(r.v.matricola) : undefined;
    if (codice && !p) errori.push(`Progetto inesistente: codice "${codice}" (salva prima i progetti)`);
    if (r.v.matricola && !d) errori.push(`Dipendente inesistente: matricola "${r.v.matricola}" (salva prima i dipendenti)`);
    const capo = siNoDaTesto(r.v.caposquadra);
    if (capo === null) errori.push(`Caposquadra: scrivi sì o no, non "${r.v.caposquadra}"`);
    let azione: EsitoRigaMassiva['azione'] = 'nuova';
    let nota: string | undefined;
    if (p && d) {
      nota = `${d.cognome} ${d.nome} → ${p.codice}`;
      const chiave = `${p.id}:${d.id}`;
      if (gia.has(chiave)) {
        azione = 'presente';
        nota = `${nota}: già assegnato`;
      } else {
        // Cessato: ammesso qui (storico), con una nota; dalla scheda del progetto resta vietato.
        if (d.stato === 'CESSATO') nota = `${nota} (cessato${d.dataCessazione ? ` il ${formattaData(d.dataCessazione)}` : ''}: per le ore del suo periodo di lavoro)`;
        if (p.stato === 'CHIUSO') errori.push(`Il progetto ${p.codice} è chiuso`);
      }
      if (nelFile.has(chiave)) errori.push(`Assegnazione ripetuta: è già alla riga ${nelFile.get(chiave)}`);
      else nelFile.set(chiave, r.n);
      if (azione === 'nuova' && !errori.length) daCreare.push({ progettoId: p.id, dipendenteId: d.id, caposquadra: capo === true });
    }
    esiti.push({ riga: r.n, errori, azione, nota });
  }
  return {
    esito: chiudi('assegnazioni', esiti),
    salva: async (p) => {
      await inTransazione(p, (tx) => tx.assegnazioneProgetto.createMany({ data: daCreare }));
      return { salvate: daCreare.length };
    },
  };
}

async function analizzaAssenze(prisma: ClientDb, righe: RigaLetta[]): Promise<AnalisiMassiva> {
  const [dipendenti, chiusi, feste] = await Promise.all([
    prisma.dipendente.findMany({ select: { id: true, matricola: true, cognome: true, nome: true, dataAssunzione: true, dataCessazione: true, oreSettimanali: true, oreGiorni: true } }),
    prisma.meseChiuso.findMany({ select: { mese: true } }),
    prisma.festivita.findMany({ select: { data: true } }),
  ]);
  const festivi = new Set(feste.map((f) => f.data));
  const meseChiuso = new Set(chiusi.map((m) => m.mese));
  const perIdDip = new Map(dipendenti.map((d) => [d.id, d]));
  const trova = trovaDipendente(dipendenti);
  type Letta = { r: RigaLetta; dipendenteId: number; tipo: 'FERIE' | 'PERMESSO' | 'MALATTIA' | 'INFORTUNIO'; dataInizio: string; dataFine: string; minutiPermesso: number | null; protocolloCertificato: string | null; noteHr: string | null; errori: string[] };
  const lette: (Letta | { r: RigaLetta; errori: string[] })[] = [];
  const tipi: Record<string, Letta['tipo']> = { ferie: 'FERIE', permesso: 'PERMESSO', malattia: 'MALATTIA', infortunio: 'INFORTUNIO' };
  for (const r of righe) {
    const errori: string[] = [];
    const d = r.v.matricola ? trova(r.v.matricola) : undefined;
    if (!r.v.matricola) errori.push('Matricola mancante');
    else if (!d) errori.push(`Dipendente inesistente: matricola "${r.v.matricola}"`);
    const tipo = tipi[confronta(r.v.tipo)];
    if (!tipo) errori.push(r.v.tipo ? `Tipo "${r.v.tipo}" non riconosciuto (Ferie, Permesso, Malattia, Infortunio)` : 'Tipo mancante');
    const dal = dataDaTesto(r.v.dataInizio);
    const al = dataDaTesto(r.v.dataFine);
    if (!r.v.dataInizio) errori.push('Data «Dal» mancante');
    else if (!dal) errori.push(`Data «Dal» non valida: "${r.v.dataInizio}"`);
    if (!r.v.dataFine) errori.push('Data «Al» mancante');
    else if (!al) errori.push(`Data «Al» non valida: "${r.v.dataFine}"`);
    const minuti = r.v.orePermesso ? minutiDaTesto(r.v.orePermesso) : null;
    if (r.v.orePermesso && minuti === null) errori.push(`Ore di permesso non valide: "${r.v.orePermesso}" (es. 2 o 2:30)`);
    if (r.v.noteHr.length > 500) errori.push('Note HR: massimo 500 caratteri');
    if (errori.length || !d || !tipo || !dal || !al) {
      lette.push({ r, errori });
      continue;
    }
    const letto = schemaAssenza.safeParse({ tipo, dataInizio: dal, dataFine: al, minutiPermesso: minuti ?? '', protocolloCertificato: r.v.protocollo, noteDipendente: '', fileId: '' });
    if (!letto.success) errori.push(...messaggi(letto.error.issues));
    if (dal < d.dataAssunzione) errori.push(`${d.cognome} ${d.nome} è stato assunto il ${formattaData(d.dataAssunzione)}`);
    if (d.dataCessazione && al > d.dataCessazione) errori.push(`${d.cognome} ${d.nome} è cessato il ${formattaData(d.dataCessazione)}`);
    // 15/12/2026, come nella pagina Assenze: un'assenza copre almeno un giorno lavorativo
    if (letto.success && contaGiorniLavorativi(dal, al, festivi) === 0) errori.push('Il periodo non contiene giorni lavorativi (solo sabati, domeniche o festivi)');
    for (let m = meseDi(dal); m <= meseDi(al); m = m.slice(5) === '12' ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, '0')}`) {
      if (meseChiuso.has(m)) errori.push(`Il mese ${m.slice(5)}/${m.slice(0, 4)} è chiuso: HR deve prima riaprirlo`);
    }
    lette.push({ r, dipendenteId: d.id, tipo, dataInizio: dal, dataFine: al, minutiPermesso: tipo === 'PERMESSO' ? minuti : null, protocolloCertificato: r.v.protocollo || null, noteHr: r.v.noteHr || null, errori });
  }
  const valide = lette.filter((l): l is Letta => 'tipo' in l);
  const ids = [...new Set(valide.map((l) => l.dipendenteId))];
  const date = valide.flatMap((l) => [l.dataInizio, l.dataFine]).sort();
  // A blocchi di dipendenti (test di carico del 04/12/2026): 10.000 assenze di 5.000 persone superavano il
  // limite di parametri di una sola query («The query parameter limit supported by your database is exceeded»).
  const altre: Awaited<ReturnType<typeof prisma.assenza.findMany>> = [];
  const ore: { dipendenteId: number; data: string }[] = [];
  for (const blocco of aBlocchi(ids, BLOCCO_ID)) {
    const [a, o] = await Promise.all([
      prisma.assenza.findMany({ where: { dipendenteId: { in: blocco }, stato: { not: 'RIFIUTATA' }, dataInizio: { lte: date[date.length - 1] }, dataFine: { gte: date[0] } } }),
      prisma.registrazioneOraria.findMany({ where: { dipendenteId: { in: blocco }, data: { gte: date[0], lte: date[date.length - 1] } }, select: { dipendenteId: true, data: true }, distinct: ['dipendenteId', 'data'] }),
    ]);
    altre.push(...a);
    ore.push(...o);
  }
  // 15/12/2026: minuti lavorati nei giorni dei permessi del file, per la regola «ore + permessi entro le ore da
  // contratto» che la pagina Assenze applica già (prima l'import salvava come approvato un permesso di 4 ore su
  // una giornata già lavorata per intero).
  const permessiFile = valide.filter((l) => l.tipo === 'PERMESSO');
  const lavorati = new Map<string, number>();
  if (permessiFile.length) {
    const giorniPermesso = new Set(permessiFile.map((l) => `${l.dipendenteId}|${l.dataInizio}`));
    const dateP = permessiFile.map((l) => l.dataInizio).sort();
    for (const blocco of aBlocchi([...new Set(permessiFile.map((l) => l.dipendenteId))], BLOCCO_ID)) {
      const fasce = await prisma.registrazioneOraria.findMany({
        where: { dipendenteId: { in: blocco }, data: { gte: dateP[0], lte: dateP[dateP.length - 1] } },
        select: { dipendenteId: true, data: true, oraInizio: true, oraFine: true },
      });
      for (const f of fasce) {
        const k = `${f.dipendenteId}|${f.data}`;
        if (giorniPermesso.has(k)) lavorati.set(k, (lavorati.get(k) ?? 0) + durataMinuti(f.oraInizio, f.oraFine));
      }
    }
  }
  const intere = (t: string) => t === 'FERIE' || t === 'MALATTIA' || t === 'INFORTUNIO';
  const altrePer = perChiave(altre, (a) => a.dipendenteId);
  const orePer = perChiave(ore, (o) => o.dipendenteId);
  const createPer = new Map<number, Letta[]>();
  const periodo = (a: { dataInizio: string; dataFine: string }) => (a.dataInizio === a.dataFine ? `il ${formattaData(a.dataInizio)}` : `dal ${formattaData(a.dataInizio)} al ${formattaData(a.dataFine)}`);
  const esiti: EsitoRigaMassiva[] = [];
  const daCreare: Letta[] = [];
  for (const l of lette) {
    if (!('tipo' in l)) {
      esiti.push({ riga: l.r.n, errori: l.errori, azione: 'nuova' });
      continue;
    }
    let azione: EsitoRigaMassiva['azione'] = 'nuova';
    const d = perIdDip.get(l.dipendenteId)!;
    let nota = `${d.cognome} ${d.nome} · ${l.tipo.toLowerCase()} ${periodo(l)}`;
    const identica = (altrePer.get(l.dipendenteId) ?? []).find((a) => a.tipo === l.tipo && a.dataInizio === l.dataInizio && a.dataFine === l.dataFine && (a.minutiPermesso ?? null) === l.minutiPermesso);
    if (identica) {
      azione = 'presente';
      nota += ': c\'è già';
    } else {
      const conflitto = (altrePer.get(l.dipendenteId) ?? []).find((a) => periodiSovrapposti(l, a) && (intere(l.tipo) || intere(a.tipo)));
      if (conflitto) l.errori.push(`Si sovrappone a ${conflitto.tipo.toLowerCase()} già presente ${periodo(conflitto)}`);
      const nelFile = (createPer.get(l.dipendenteId) ?? []).find((a) => periodiSovrapposti(l, a) && (intere(l.tipo) || intere(a.tipo)));
      if (nelFile) l.errori.push(`Si sovrappone alla riga ${nelFile.r.n} (${nelFile.tipo.toLowerCase()} ${periodo(nelFile)})`);
      if (intere(l.tipo)) {
        const conOre = (orePer.get(l.dipendenteId) ?? []).filter((o) => o.data >= l.dataInizio && o.data <= l.dataFine).map((o) => formattaData(o.data));
        if (conOre.length) l.errori.push(`Ci sono ore registrate nel periodo (${conOre.slice(0, 5).join(', ')}${conOre.length > 5 ? '…' : ''}): toglile prima`);
      } else {
        // permesso: ore lavorate + altri permessi del giorno (già in Copilota o nelle righe precedenti) + questo
        const delGiorno = (a: { tipo: string; dataInizio: string }) => a.tipo === 'PERMESSO' && a.dataInizio === l.dataInizio;
        const ore = lavorati.get(`${l.dipendenteId}|${l.dataInizio}`) ?? 0;
        const altriPermessi =
          (altrePer.get(l.dipendenteId) ?? []).filter(delGiorno).reduce((s, a) => s + (a.minutiPermesso ?? 0), 0) +
          (createPer.get(l.dipendenteId) ?? []).filter(delGiorno).reduce((s, a) => s + (a.minutiPermesso ?? 0), 0);
        const massimo = minutiMassimiGiorno(d, l.dataInizio);
        const totale = ore + altriPermessi + (l.minutiPermesso ?? 0);
        if (massimo == null ? ore + altriPermessi > 0 : totale > massimo) {
          const gia = [ore ? `${formattaOre(ore)} ore lavorate` : '', altriPermessi ? `${formattaOre(altriPermessi)} di altri permessi` : ''].filter(Boolean).join(' e ');
          l.errori.push(
            massimo == null
              ? `Il ${formattaData(l.dataInizio)} ci sono già ${gia}: senza ore da contratto in anagrafica un permesso vale un giorno intero`
              : `Il ${formattaData(l.dataInizio)} ${gia ? `ci sono già ${gia}: con questo permesso` : 'con questo permesso'} si arriva a ${formattaOre(totale)}, oltre le ore da contratto (${formattaOre(massimo)})`,
          );
        }
      }
      if (!l.errori.length) {
        daCreare.push(l);
        createPer.set(l.dipendenteId, [...(createPer.get(l.dipendenteId) ?? []), l]);
      }
    }
    esiti.push({ riga: l.r.n, errori: l.errori, azione, nota });
  }
  return {
    esito: chiudi('assenze', esiti),
    // malattie e infortuni che verrebbero salvati come approvati: la conferma li fa convalidare con la password di HR
    sanitarie: daCreare.filter((l) => assenzaSanitaria(l.tipo)).length,
    salva: async (p, utenteId) => {
      const decisoIl = new Date();
      await inTransazione(p, (tx) =>
        tx.assenza.createMany({
          data: daCreare.map((l) => ({
            dipendenteId: l.dipendenteId, tipo: l.tipo, dataInizio: l.dataInizio, dataFine: l.dataFine, minutiPermesso: l.minutiPermesso,
            protocolloCertificato: l.protocolloCertificato, noteHr: l.noteHr, stato: 'APPROVATA' as const, decisoDaId: utenteId, decisoIl,
          })),
        }),
      );
      return { salvate: daCreare.length };
    },
  };
}

/** Le ore passano dalle regole dell'import classico: dalla griglia si costruisce il foglio «Ore». */
/** "8:00", "08.00" → "08:00", oppure null. */
const oraDaTesto = (t: string) => {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(t.trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
};

/**
 * Righe identiche a fasce già registrate (stesso dipendente, giorno, orari e progetto): «già presenti»,
 * come per le altre schede (04/12/2026: ricaricando lo stesso file le ore risultavano tutte sovrapposte e
 * bloccavano il documento). Restituisce i numeri di riga.
 */
async function orePresenti(prisma: ClientDb, righe: RigaLetta[]): Promise<Set<number>> {
  const [dipendenti, progetti] = await Promise.all([
    prisma.dipendente.findMany({ select: { id: true, matricola: true } }),
    prisma.progetto.findMany({ select: { id: true, codice: true } }),
  ]);
  const trova = trovaDipendente(dipendenti);
  const perCodice = new Map(progetti.map((p) => [p.codice, p.id]));
  const lette = righe.flatMap((r) => {
    const d = r.v.matricola ? trova(r.v.matricola) : undefined;
    const progettoId = perCodice.get(r.v.codiceProgetto.toUpperCase());
    const data = dataDaTesto(r.v.data);
    const inizio = oraDaTesto(r.v.oraInizio);
    const fine = oraDaTesto(r.v.oraFine);
    return d && progettoId && data && inizio && fine ? [{ n: r.n, chiave: `${d.id}|${data}|${inizio}|${fine}|${progettoId}`, dipendenteId: d.id, data }] : [];
  });
  if (!lette.length) return new Set();
  const date = lette.map((l) => l.data).sort();
  const esistenti = new Set<string>();
  for (const blocco of aBlocchi([...new Set(lette.map((l) => l.dipendenteId))], BLOCCO_ID)) {
    const fasce = await prisma.registrazioneOraria.findMany({
      where: { dipendenteId: { in: blocco }, data: { gte: date[0], lte: date[date.length - 1] } },
      select: { dipendenteId: true, data: true, oraInizio: true, oraFine: true, progettoId: true },
    });
    for (const f of fasce) esistenti.add(`${f.dipendenteId}|${f.data}|${f.oraInizio}|${f.oraFine}|${f.progettoId}`);
  }
  return new Set(lette.filter((l) => esistenti.has(l.chiave)).map((l) => l.n));
}

async function analizzaOre(prisma: ClientDb, righe: RigaLetta[], oggi: string): Promise<AnalisiMassiva> {
  const presenti = await orePresenti(prisma, righe);
  const libro = new ExcelJS.Workbook();
  const foglio = libro.addWorksheet('Ore');
  foglio.addRow(['Matricola', 'Data (gg/mm/aaaa)', 'Ora inizio (HH:MM)', 'Ora fine (HH:MM)', 'Codice progetto', 'Note']);
  // Riga del foglio = n della griglia + 1 (le righe vuote della griglia restano vuote anche nel foglio).
  for (const r of righe) if (!presenti.has(r.n)) foglio.getRow(r.n + 1).values = [r.v.matricola, r.v.data, r.v.oraInizio, r.v.oraFine, r.v.codiceProgetto, r.v.note];
  const daControllare = righe.length - presenti.size;
  const analisi: EsitoAnalisi = daControllare ? await analizzaFoglio(prisma, foglio, oggi) : { righe: [], riepilogo: { totali: 0, valide: 0, conErrori: 0, ignorate: 0, minuti: 0, nuove: 0, modificate: 0, eliminate: 0, invariate: 0 }, importabile: false };
  // Il foglio ha l'intestazione in riga 1: «riga N del file» dell'import classico è la riga N−1 della griglia
  // (04/12/2026: i messaggi indicavano la riga sbagliata, una in più della colonna # della griglia).
  const rigaDellaGriglia = (m: string) => m.replace(/alla riga (\d+) del file/g, (_, n: string) => `alla riga ${Number(n) - 1}`);
  const esiti: EsitoRigaMassiva[] = analisi.righe.map((r) => ({
    riga: r.riga - 1,
    errori: r.errori.map(rigaDellaGriglia),
    azione: r.ignorata ? 'ignorata' : 'nuova',
    nota: r.ignorata ?? (r.dipendente && r.data ? `${r.dipendente} · ${formattaData(r.data)} ${r.oraInizio ?? ''}-${r.oraFine ?? ''}` : undefined),
  }));
  for (const r of righe) if (presenti.has(r.n)) esiti.push({ riga: r.n, errori: [], azione: 'presente', nota: `${r.v.matricola} · ${r.v.data} ${r.v.oraInizio}-${r.v.oraFine}: già registrata` });
  esiti.sort((x, y) => x.riga - y.riga);
  const esito = chiudi('ore', esiti);
  if (analisi.erroreFile && daControllare && !esiti.some((e) => e.errori.length)) esito.erroreGenerale = analisi.erroreFile;
  return {
    esito,
    salva: async (p) => ({ salvate: (await salvaOre(p, analisi)).nuove }),
  };
}

export { TIPI_MASSIVO };

// ── tutto il documento ───────────────────────────────────────────────────────────────────────

export type EsitoDocumento = {
  /** Esito di ogni scheda con righe, nell'ordine di carico. */
  esiti: Partial<Record<TipoMassivo, EsitoMassivo>>;
  /** Righe salvate per scheda (con salva = false: quante se ne salverebbero). */
  salvate: Partial<Record<TipoMassivo, number>>;
  /** Avvisi sul documento, es. schede controllate senza i dati di una scheda precedente con errori. */
  avvisi: string[];
  importabile: boolean;
  /** true se i dati sono stati salvati davvero. */
  salvato: boolean;
  /** Malattie e infortuni che il documento salva (o salverebbe) come approvati: con più di 0 serve la password di HR. */
  sanitarie: number;
  /** true se il salvataggio si è fermato perché manca la convalida di HR (niente è stato scritto). */
  serveConvalida?: boolean;
};

class FineControllo extends Error {}

/**
 * Controllo (e, con `salva`, salvataggio) dell'intero documento (04/12/2026, richiesta dell'utente
 * «abilita nell'import un controllo che valga per tutto il documento»). Le schede si eseguono nell'ordine
 * di carico DENTRO UN'UNICA TRANSAZIONE: ogni scheda senza errori viene scritta, così quelle dopo la
 * vedono (le ore trovano i dipendenti, i progetti e le assegnazioni del file, e le assenze appena lette).
 * Alla fine si annulla tutto se è solo un controllo o se anche una sola scheda ha errori; altrimenti si
 * conferma: il documento si salva tutto insieme o niente.
 *
 * `convalidato` (14/12/2026): false = chi salva non ha ancora dato la password di HR. Se il documento contiene
 * malattie o infortuni da salvare ci si ferma prima di confermare (`serveConvalida`, niente scritto) e la rotta
 * risponde 428. La password si controlla FUORI da qui, prima di aprire la transazione: dentro, una scrittura da
 * un'altra connessione (registro attività, contatore dei tentativi) resterebbe in attesa della transazione stessa.
 */
export async function documentoMassivo(
  prisma: PrismaClient,
  fogli: Partial<Record<TipoMassivo, string[][]>>,
  oggi: string,
  utenteId: number,
  salva: boolean,
  convalidato = true,
): Promise<EsitoDocumento> {
  let risultato: EsitoDocumento | undefined;
  try {
    await prisma.$transaction(
      async (tx) => {
        const esiti: EsitoDocumento['esiti'] = {};
        const salvate: EsitoDocumento['salvate'] = {};
        const avvisi: string[] = [];
        const conErrori: TipoMassivo[] = [];
        let sanitarie = 0;
        for (const tipo of TIPI_MASSIVO) {
          const righe = fogli[tipo];
          if (!righe?.some((r) => !rigaVuota(r))) continue;
          const analisi = await analizzaMassivo(tx, tipo, righe, oggi);
          esiti[tipo] = analisi.esito;
          if (analisi.esito.riepilogo.conErrori || (analisi.esito.erroreGenerale && !analisi.esito.righe.length)) {
            conErrori.push(tipo);
            continue;
          }
          if (conErrori.length) avvisi.push(`${ETICHETTE_MASSIVO[tipo]}: controllata senza le righe di ${conErrori.map((t) => ETICHETTE_MASSIVO[t]).join(', ')}, che hanno errori: corretti quelli, ricontrolla`);
          if (analisi.esito.riepilogo.nuove) salvate[tipo] = (await analisi.salva(tx, utenteId)).salvate;
          sanitarie += analisi.sanitarie ?? 0;
        }
        const daSalvare = Object.values(salvate).reduce((s, n) => s + (n ?? 0), 0);
        if (!Object.keys(esiti).length) avvisi.push('Il documento non ha righe');
        else if (!conErrori.length && !daSalvare) avvisi.push('Niente di nuovo da salvare: le righe sono già tutte in Copilota');
        risultato = { esiti, salvate, avvisi, importabile: !conErrori.length && daSalvare > 0, salvato: false, sanitarie };
        if (!salva || !risultato.importabile) throw new FineControllo();
        if (sanitarie > 0 && !convalidato) {
          // malattie o infortuni senza la password di HR: si annulla tutto, la rotta chiede la convalida
          risultato.serveConvalida = true;
          throw new FineControllo();
        }
        risultato.salvato = true;
      },
      { timeout: 300_000, maxWait: 20_000 },
    );
  } catch (e) {
    if (!(e instanceof FineControllo)) throw e;
  }
  return risultato!;
}
