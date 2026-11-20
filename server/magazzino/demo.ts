/**
 * Dati di esempio di DDT e Magazzino, per far vedere al cliente come si presentano i dati (porting di
 * crea_demo.py del Magazzino Operativo). Si lanciano con `npm run demo` (vedi scripts/demo.ts) e solo
 * sul database locale del PC: il programma online contiene solo dati reali (vedi soloLocale).
 *
 * Cosa mette (tutto inventato, ma verosimile per un'impresa edile):
 *  - le tre commesse della demo della suite (101-003, C-2024-015, 102-011) nel registro delle commesse;
 *  - ubicazioni: deposito centrale, officina mezzi e un cantiere per commessa;
 *  - 26 articoli di materiale edile, 12 mezzi propri e a nolo con lo storico degli spostamenti;
 *  - 16 DDT salvati nell'archivio delle commesse (si vedono nel Lettore DDT: archivio, fornitori) che
 *    caricano il magazzino esattamente come un DDT salvato dalla pagina (stesse chiavi: risalvarli non
 *    raddoppia niente);
 *  - sei settimane di trasferimenti verso i cantieri, prelievi del materiale usato a nome dei capocantiere,
 *    rettifiche e un inventario; le giacenze non vanno mai sotto zero e qualche articolo resta sotto scorta;
 *  - il registro attività del magazzino, con quattro persone (solo nomi: nessun account viene creato).
 *
 * Gli eventi si generano, si ordinano per data e si applicano uno alla volta: un prelievo non può mai
 * attingere a una consegna che arriva dopo. Deterministico (stesso seme): rilanciata, la demo è uguale,
 * a parte le date, che si contano all'indietro da oggi.
 */
import type { Db } from '../db/index';
import { UBICAZIONE_DEFAULT } from '../db/schema';
import { normalizza, prossimoCodice } from './codici';

const SEME = 20261113;
const UTENTI = ['marta.colombo', 'fabio.restivo', 'salvatore.grasso', 'a.mangiagi'];
const IP: Record<string, string> = {
  'marta.colombo': '93.41.12.21',
  'fabio.restivo': '151.38.4.12',
  'salvatore.grasso': '151.38.9.31',
  'a.mangiagi': '93.41.12.57',
};
/** Chi salva i DDT in ufficio: i carichi restano a suo nome. */
const UTENTE_DDT = 'marta.colombo';
const GIORNI = 45;

type Chiave = 'deposito' | 'officina' | '101-003' | 'C-2024-015' | '102-011';

export const COMMESSE_DEMO = [
  { codice: '101-003', nome: 'Sede Acireale', cliente: 'Cosedil S.p.A.', indirizzo: 'Via Nazionale 210, Acireale (CT)', note: 'Demo: ampliamento sede, scavi e fondazioni' },
  { codice: 'C-2024-015', nome: 'Scuola Via Roma', cliente: 'Comune di Catania', indirizzo: 'Via Roma 88, Catania', note: 'Demo: adeguamento sismico' },
  { codice: '102-011', nome: 'Rotatoria SS114', cliente: 'Città Metropolitana di Catania', indirizzo: 'SS114 km 93, Catania', note: 'Demo: opere stradali e sottoservizi' },
];

const DEPOSITO = { indirizzo: "Via dell'Industria 12, Acireale (CT)", lat: 37.6121, lng: 15.1581, note: 'Magazzino principale: materiale, minuteria e DPI' };

const UBICAZIONI: Array<[string, string, Chiave, string | null, string, number, number, string]> = [
  // nome, tipo, chiave, commessa, indirizzo, lat, lng, note
  ['Officina mezzi', 'officina', 'officina', null, "Via dell'Industria 14, Acireale (CT)", 37.6124, 15.1587, 'Manutenzione e ricovero dei mezzi fermi'],
  ['Cantiere Sede Acireale', 'cantiere', '101-003', '101-003', 'Via Nazionale 210, Acireale (CT)', 37.6098, 15.1664, 'Ampliamento sede: scavi e fondazioni in corso'],
  ['Cantiere Scuola Via Roma', 'cantiere', 'C-2024-015', 'C-2024-015', 'Via Roma 88, Catania', 37.5079, 15.083, 'Adeguamento sismico: strutture e impianti'],
  ['Cantiere Rotatoria SS114', 'cantiere', '102-011', '102-011', 'SS114 km 93, Catania', 37.4612, 15.0661, 'Opere stradali: sottoservizi e pavimentazione'],
];

const ARTICOLI: Array<[string, string, string, string, number | null, string | null]> = [
  // descrizione, um, categoria, fornitore, scorta minima, EAN
  ['Cemento Portland 42.5 R, sacco 25 kg', 'sacchi', 'Leganti e inerti', 'Buzzi Unicem', 80, '8001234000011'],
  ['Calce idraulica NHL 3.5, sacco 25 kg', 'sacchi', 'Leganti e inerti', 'Buzzi Unicem', 30, null],
  ['Sabbia lavata 0/4', 'm³', 'Leganti e inerti', 'Cave Etna Srl', 10, null],
  ['Ghiaia 8/16', 'm³', 'Leganti e inerti', 'Cave Etna Srl', 10, null],
  ['Malta premiscelata M10, sacco 25 kg', 'sacchi', 'Leganti e inerti', 'Fassa Bortolo', 40, '8001234000028'],
  ['Tondino B450C Ø12', 'kg', 'Ferro e carpenteria', 'Siderurgica Catanese', 1500, null],
  ['Tondino B450C Ø16', 'kg', 'Ferro e carpenteria', 'Siderurgica Catanese', 1000, null],
  ['Rete elettrosaldata Ø8 20×20, pannello 2×4 m', 'pz', 'Ferro e carpenteria', 'Siderurgica Catanese', 40, null],
  ['Filo ricotto per legature, matassa 5 kg', 'pz', 'Ferro e carpenteria', 'Siderurgica Catanese', null, null],
  ['Distanziatore copriferro 30 mm, conf. 100', 'conf', 'Ferro e carpenteria', 'Edil Sud Forniture', 10, null],
  ['Pannello cassero multistrato 27 mm 250×50 cm', 'pz', 'Casseforme', 'Edil Sud Forniture', 60, null],
  ['Puntello telescopico 2,0-3,5 m', 'pz', 'Casseforme', 'Edil Sud Forniture', 50, null],
  ['Disarmante per casseri, tanica 20 l', 'pz', 'Casseforme', 'Mapei', 4, '8001234000035'],
  ['Tavola abete 25×200 mm, 4 m', 'pz', 'Legname', 'Legnami Jonici', 80, null],
  ['Travetto abete 8×8 cm, 4 m', 'pz', 'Legname', 'Legnami Jonici', 40, null],
  ['Tubo PVC Ø125 SN4, barra 3 m', 'pz', 'Idraulica', 'Idrotermica Sud', 20, '8001234000042'],
  ['Tubo PEAD Ø63 PN16, rotolo 100 m', 'rotoli', 'Idraulica', 'Idrotermica Sud', 2, null],
  ['Pozzetto in cls 50×50×50', 'pz', 'Idraulica', 'Prefabbricati Ionici', 6, null],
  ['Cavo FG16OR16 3G2,5, matassa 100 m', 'pz', 'Elettrico', 'Elettroforniture Catania', 4, '8001234000059'],
  ['Corrugato Ø25, rotolo 50 m', 'rotoli', 'Elettrico', 'Elettroforniture Catania', 6, null],
  ['Guaina bituminosa 4 mm, rotolo 10 m²', 'rotoli', 'Impermeabilizzazione', 'Index', 15, '8001234000066'],
  ['Primer bituminoso, tanica 10 l', 'pz', 'Impermeabilizzazione', 'Index', 3, null],
  ['Casco di protezione EN 397', 'pz', 'DPI', 'Safety Point', 10, '8001234000073'],
  ['Guanti antitaglio taglia 9, paio', 'pz', 'DPI', 'Safety Point', 30, null],
  ['Gilet alta visibilità', 'pz', 'DPI', 'Safety Point', 10, null],
  ['Blocco in laterizio 25×30×19', 'pz', 'Murature', 'Fornaci Sicule', 300, null],
];

/** Partita IVA inventata ma con la cifra di controllo giusta (il Lettore DDT la verifica). */
function piva(base: string): string {
  let somma = 0;
  for (let i = 0; i < 10; i++) {
    let c = Number(base[i]);
    if (i % 2 === 1) {
      c *= 2;
      if (c > 9) c -= 9;
    }
    somma += c;
  }
  return base + ((10 - (somma % 10)) % 10);
}
const PIVA: Record<string, string> = {
  'Buzzi Unicem': piva('0091234087'),
  'Siderurgica Catanese': piva('0354312087'),
  'Edil Sud Forniture': piva('0412378087'),
  'Safety Point': piva('0298811087'),
  'Legnami Jonici': piva('0377125087'),
  'Cave Etna Srl': piva('0298814087'),
  'Idrotermica Sud': piva('0455501087'),
  'Elettroforniture Catania': piva('0311190087'),
  Index: piva('0160443023'),
  'Fornaci Sicule': piva('0266710087'),
};

// Consegne con DDT: [giorni fa, fornitore, destinazione, [(indice articolo, quantità)]]
const CONSEGNE: Array<[number, string, Chiave, Array<[number, number]>]> = [
  [44, 'Buzzi Unicem', 'deposito', [[0, 240], [1, 60], [4, 120]]],
  [43, 'Siderurgica Catanese', '101-003', [[5, 4200], [6, 2800], [7, 90], [8, 20], [9, 30]]],
  [41, 'Edil Sud Forniture', 'deposito', [[10, 160], [11, 120], [12, 8]]],
  [40, 'Safety Point', 'deposito', [[22, 24], [23, 60], [24, 20]]],
  [38, 'Legnami Jonici', 'C-2024-015', [[13, 200], [14, 90]]],
  [36, 'Cave Etna Srl', '102-011', [[2, 48], [3, 36]]],
  [33, 'Idrotermica Sud', 'deposito', [[15, 60], [16, 6], [17, 14]]],
  [31, 'Elettroforniture Catania', 'deposito', [[18, 10], [19, 16]]],
  [27, 'Index', 'deposito', [[20, 36], [21, 8]]],
  [24, 'Fornaci Sicule', 'C-2024-015', [[25, 1800]]],
  [20, 'Buzzi Unicem', 'deposito', [[0, 200], [4, 80]]],
  [16, 'Siderurgica Catanese', 'deposito', [[5, 2000], [7, 60]]],
  [12, 'Cave Etna Srl', '101-003', [[2, 30], [3, 24]]],
  [8, 'Edil Sud Forniture', 'deposito', [[11, 60], [10, 40]]],
  [4, 'Safety Point', 'deposito', [[23, 40]]],
  [1, 'Idrotermica Sud', '102-011', [[15, 36], [17, 8]]],
];

const FABBISOGNI: Record<string, Array<[number, number]>> = {
  '101-003': [[0, 40], [4, 20], [10, 30], [11, 24], [12, 1], [22, 3], [23, 8], [20, 6], [5, 600], [7, 12]],
  'C-2024-015': [[0, 30], [1, 10], [18, 2], [19, 3], [16, 1], [23, 6], [24, 3], [15, 8], [13, 30], [25, 250]],
  '102-011': [[0, 20], [17, 2], [15, 6], [24, 2], [23, 4], [21, 1], [20, 4], [10, 12], [2, 6], [3, 5]],
};
const CAPI: Record<string, string> = { '101-003': 'salvatore.grasso', 'C-2024-015': 'fabio.restivo', '102-011': 'salvatore.grasso' };
const CAUSALI = ['', '', 'Getto fondazioni', 'Posa sottoservizi', 'Armatura solaio', 'Muratura piano terra', 'Consegna squadra'];

type Mezzo = [string, string, string, string | null, string | null, 'proprio' | 'nolo', string | null, string | null, number | null, number | null, string, Chiave | null, string | null, string | null];
const MEZZI: Mezzo[] = [
  // tipo, marca, modello, targa, matricola, proprietà, ditta, piva, nolo dal/al (giorni da oggi), stato, dove, assegnato, note
  ['Escavatore cingolato', 'Caterpillar', '320 GC', null, 'CAT0320GCHKA10247', 'proprio', null, null, null, null, 'in_uso', '101-003', 'Salvatore Grasso', 'Tagliando 500 h fatto il mese scorso'],
  ['Miniescavatore', 'Kubota', 'U27-4', null, 'KBCU274C1234', 'proprio', null, null, null, null, 'in_uso', 'C-2024-015', 'Fabio Restivo', null],
  ['Pala gommata', 'Komatsu', 'WA270-8', null, 'KMTWA270K0012', 'proprio', null, null, null, null, 'disponibile', 'deposito', null, null],
  ['Autocarro ribaltabile', 'Iveco', 'Eurocargo 120E', 'FX123KL', 'ZCFA1LD0202567890', 'proprio', null, null, null, null, 'in_uso', '102-011', 'Giuseppe Leotta', 'Revisione a febbraio'],
  ['Furgone', 'Fiat', 'Ducato', 'GA456MN', null, 'proprio', null, null, null, null, 'disponibile', 'deposito', null, 'Attrezzato per i DPI e la minuteria'],
  ['Rullo compattatore', 'Bomag', 'BW 120 AD-5', null, 'BW120AD5-77821', 'proprio', null, null, null, null, 'manutenzione', 'officina', null, 'Perdita olio idraulico: ricambio ordinato'],
  ['Betoniera', 'Imer', 'Syntesi 350', null, 'IMR350-5541', 'proprio', null, null, null, null, 'disponibile', '101-003', null, null],
  ['Gruppo elettrogeno 30 kVA', 'Pramac', 'GSW30', null, 'PRM30-2024-118', 'proprio', null, null, null, null, 'fermo', 'officina', null, 'Non parte: alternatore da verificare'],
  ['Piattaforma aerea', 'Haulotte', 'HA16 RTJ', null, 'HA16-220931', 'nolo', 'Noleggi Etna Srl', '04567890871', -30, 20, 'in_uso', 'C-2024-015', 'Giuseppe Leotta', 'Nolo mensile, consegnata con libretto'],
  ['Escavatore gommato', 'JCB', 'Hydradig 110W', 'EA789CD', null, 'nolo', 'Noleggi Etna Srl', '04567890871', -18, 42, 'in_uso', '102-011', 'Salvatore Grasso', null],
  ['Martello demolitore idraulico', 'Indeco', 'HP 750', null, 'IND750-3341', 'nolo', 'Tecnonoleggi Sicilia', '05678901234', -10, 5, 'disponibile', 'deposito', null, 'Attacco per escavatore 20 t'],
  ['Gru a torre', 'Potain', 'Igo 50', null, 'IGO50-88112', 'nolo', 'Tecnonoleggi Sicilia', '05678901234', -44, -14, 'restituito', null, null, 'Restituita a fine getti del secondo solaio'],
];

// --------------------------------------------------------------------------- tempo e caso

/** Generatore deterministico (mulberry32): stessa demo a ogni lancio. */
function casuale(seme: number) {
  let s = seme >>> 0;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randint = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
  return {
    random,
    randint,
    uniform: (a: number, b: number) => a + random() * (b - a),
    choice: <T>(l: readonly T[]) => l[randint(0, l.length - 1)],
    sample: <T>(l: readonly T[], k: number) => {
      const c = [...l];
      for (let i = c.length - 1; i > 0; i--) {
        const j = randint(0, i);
        [c[i], c[j]] = [c[j], c[i]];
      }
      return c.slice(0, k);
    },
  };
}

/**
 * Le ore si ragionano "da orologio" all'ora italiana: un Date usato come UTC finto (12:00 Z = le 12 a
 * Roma) e scritto in testo "AAAA-MM-GG HH:MM:SS"; nel database entra con AT TIME ZONE 'Europe/Rome'.
 */
const testoOra = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
function adessoRoma(): Date {
  const s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'medium' }).format(new Date());
  return new Date(s.replace(' ', 'T') + 'Z');
}
const TS = `($1::timestamp AT TIME ZONE 'Europe/Rome')`;
const tsRoma = (n: number) => `($${n}::timestamp AT TIME ZONE 'Europe/Rome')`;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')).replace('.', ',');
const dataIt = (giorno: string) => giorno.split('-').reverse().join('/');

interface Movimento {
  tipo: string;
  art: number;
  qta: number;
  da?: number | null;
  a?: number | null;
  origine?: string;
  utente: string;
  riferimento?: string | null;
  fornitore?: string | null;
  chiaveImport?: string | null;
  chiaveRiga?: string | null;
  note?: string | null;
  data?: string | null;
  /** Etichetta nel registro attività: "(prelievo)" come la pagina Prelievo. */
  etichetta?: string;
}
type Evento =
  | ({ genere: 'movimento' } & Movimento)
  | { genere: 'inventario'; art: number; ubi: number; differenza: number; utente: string }
  | { genere: 'sotto_scorta'; art: number; lascia: number };

export interface EsitoDemo {
  conteggi: Record<string, number>;
  sottoZero: number;
  sottoScorta: number;
}

class Demo {
  private r = casuale(SEME);
  private oggi: Date; // mezzanotte di oggi (ora italiana, come UTC finto)
  private tetto: Date; // niente orari nel futuro: chi guarda alle 10 non deve vedere un movimento delle 14
  private ubi = {} as Record<Chiave, number>;
  private nomiUbi = new Map<number, string>();
  private art: number[] = [];
  private codiciArt = new Map<number, string>();
  private stock = new Map<string, number>();
  private eventi: Array<[string, number, Evento]> = [];
  private spostamenti: Array<[string, number, unknown[]]> = [];
  private attivitaBuf: Array<[string, number, unknown[]]> = [];
  private movimentiScritti: unknown[][] = [];

  constructor(private d: Db) {
    const ora = adessoRoma();
    this.oggi = new Date(Date.UTC(ora.getUTCFullYear(), ora.getUTCMonth(), ora.getUTCDate()));
    this.tetto = new Date(ora.getTime() - 5 * 60_000);
  }

  /** Timestamp di un giorno lavorativo, in orario di cantiere. */
  private quando(giorniFa: number, ora?: [number, number]): string {
    const g = new Date(this.oggi.getTime() - giorniFa * 86_400_000);
    while (g.getUTCDay() === 0 || g.getUTCDay() === 6) g.setUTCDate(g.getUTCDate() - 1);
    const [h, m] = ora || [this.r.randint(6, 14), this.r.randint(0, 59)];
    let dt = new Date(g.getTime() + ((h * 60 + m) * 60 + this.r.randint(0, 59)) * 1000);
    if (dt > this.tetto) {
      const sei = new Date(g.getTime() + 6 * 3_600_000);
      const prima = new Date(this.tetto.getTime() - this.r.randint(0, 150) * 60_000);
      dt = prima > sei ? prima : sei;
      if (dt > this.tetto) dt = this.tetto; // demo caricata prima delle 6: meglio un orario strano che uno nel futuro
    }
    return testoOra(dt);
  }
  private giorno(giorniFa: number) {
    return testoOra(new Date(this.oggi.getTime() - giorniFa * 86_400_000)).slice(0, 10);
  }

  private attivita(ts: string, utente: string, azione: string, oggetto: string | null, oggettoId: number | null, descrizione: string, programma = 'magazzino', commessa: string | null = null) {
    this.attivitaBuf.push([ts, this.attivitaBuf.length, [ts, programma, utente, IP[utente] || null, azione, oggetto, oggettoId, commessa, descrizione.slice(0, 300)]]);
  }
  private evento(ts: string, e: Evento) {
    this.eventi.push([ts, this.eventi.length, e]);
  }
  private movimento(ts: string, m: Movimento) {
    this.evento(ts, { genere: 'movimento', ...m });
  }
  private spostaMezzo(ts: string, mezzo: number, da: number | null, a: number | null, stato: string, origine: string, utente: string, nota: string) {
    this.spostamenti.push([ts, this.spostamenti.length, [ts, mezzo, da, a, stato, origine, utente, nota]]);
  }

  // ------------------------------------------------------------------- anagrafiche (scritte subito)
  async commesse() {
    for (const c of COMMESSE_DEMO) {
      await this.d.esegui(
        `INSERT INTO commesse (codice, nome, cliente, indirizzo, note) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (codice) DO NOTHING`,
        [c.codice, c.nome, c.cliente, c.indirizzo, c.note]
      );
    }
  }

  async ubicazioni() {
    const d = this.d;
    await d.esegui('UPDATE ubicazioni SET indirizzo = $1, lat = $2, lng = $3, note = $4 WHERE nome = $5', [
      DEPOSITO.indirizzo, DEPOSITO.lat, DEPOSITO.lng, DEPOSITO.note, UBICAZIONE_DEFAULT,
    ]);
    const dep = (await d.valore<number>('SELECT id FROM ubicazioni WHERE nome = $1', [UBICAZIONE_DEFAULT]))!;
    this.ubi.deposito = dep;
    this.nomiUbi.set(dep, UBICAZIONE_DEFAULT);
    for (const [nome, tipo, chiave, commessa, indirizzo, lat, lng, note] of UBICAZIONI) {
      const ts = this.quando(GIORNI, [7, 30]);
      const codice = await prossimoCodice(d, 'ubicazioni', 'UBI');
      const id = (await d.valore<number>(
        `INSERT INTO ubicazioni (creato_il, codice, nome, tipo, commessa, indirizzo, lat, lng, note)
         VALUES (${TS}, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [ts, codice, nome, tipo, commessa, indirizzo, lat, lng, note]
      ))!;
      this.ubi[chiave] = id;
      this.nomiUbi.set(id, nome);
      this.attivita(ts, 'marta.colombo', 'crea', 'ubicazione', id, nome);
    }
  }

  async articoli() {
    const ts = this.quando(GIORNI, [8, 0]);
    for (const [descrizione, um, categoria, fornitore, scorta, ean] of ARTICOLI) {
      const codice = await prossimoCodice(this.d, 'articoli', 'MAG');
      const id = (await this.d.valore<number>(
        `INSERT INTO articoli (creato_il, codice, codice_esterno, descrizione, descrizione_norm, um, categoria, fornitore, scorta_minima)
         VALUES (${TS}, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [ts, codice, ean, descrizione, normalizza(descrizione), um, categoria, fornitore, scorta]
      ))!;
      this.art.push(id);
      this.codiciArt.set(id, codice);
    }
    this.attivita(ts, 'marta.colombo', 'crea', 'articolo', this.art[0], `${ARTICOLI.length} articoli dal listino`);
  }

  async mezzi() {
    for (const [tipo, marca, modello, targa, matricola, prop, ditta, pivaDitta, dal, al, stato, dove, assegnato, note] of MEZZI) {
      const ubi = dove ? this.ubi[dove] : null;
      const registrato = prop === 'proprio' ? GIORNI - 1 : -(dal as number);
      const ts = this.quando(registrato, [8, this.r.randint(0, 59)]);
      const iso = (n: number | null) => (n === null ? null : this.giorno(-n));
      const codice = await prossimoCodice(this.d, 'mezzi', 'MEZ');
      const id = (await this.d.valore<number>(
        `INSERT INTO mezzi (creato_il, codice, tipo_mezzo, marca, modello, targa, matricola, proprieta, ditta, piva, nolo_dal, nolo_al, stato, ubicazione_id, assegnato_a, note)
         VALUES (${TS}, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [ts, codice, tipo, marca, modello, targa, matricola, prop, ditta, pivaDitta, iso(dal), iso(al), stato, ubi, stato === 'in_uso' ? assegnato : null, note]
      ))!;
      const utente = prop === 'proprio' ? 'marta.colombo' : 'a.mangiagi';
      // arrivo in anagrafica: i propri al deposito, i noli direttamente dove servono
      const prima = prop === 'proprio' ? this.ubi.deposito : ubi || this.ubi.deposito;
      this.spostaMezzo(ts, id, null, prima, 'disponibile', 'manuale', utente, prop === 'proprio' ? 'Registrazione in anagrafica' : `Nolo da ${ditta}`);
      this.attivita(ts, utente, 'crea', 'mezzo', id, tipo);
      const passi: Array<[number, number | null, string, string]> = [];
      if (stato === 'in_uso') passi.push([this.r.randint(3, 12), ubi, 'in_uso', `in uso da ${assegnato}`]);
      else if (stato === 'manutenzione') {
        passi.push([this.r.randint(15, 25), this.ubi['101-003'], 'in_uso', 'in uso da Fabio Restivo']);
        passi.push([this.r.randint(2, 6), ubi, 'manutenzione', note || '']);
      } else if (stato === 'fermo') {
        passi.push([this.r.randint(20, 30), this.ubi['C-2024-015'], 'in_uso', 'in uso da Giuseppe Leotta']);
        passi.push([this.r.randint(7, 12), ubi, 'fermo', note || '']);
      } else if (stato === 'restituito') {
        passi.push([-(dal as number) - 2, this.ubi['C-2024-015'], 'in_uso', 'in uso da Salvatore Grasso']);
        passi.push([-(al as number), null, 'restituito', 'Ritirata dal noleggiatore']);
      } else if (stato === 'disponibile' && ubi !== prima) {
        passi.push([this.r.randint(5, 15), ubi, 'disponibile', 'Spostata per il getto']);
      }
      let da: number | null = prima;
      for (const [giorniFa, a, st, nota] of passi) {
        const t = this.quando(giorniFa);
        const chi = this.r.choice(UTENTI);
        this.spostaMezzo(t, id, da, a, st, this.r.choice(['manuale', 'scansione']), chi, nota);
        this.attivita(t, chi, 'sposta', 'mezzo', id, st + (a ? ` a ${this.nomiUbi.get(a)}` : '') + (nota.startsWith('in uso') ? `, ${nota}` : ''));
        da = a;
      }
    }
  }

  // ------------------------------------------------------------------- DDT: archivio + carichi
  /**
   * Ogni consegna è un DDT salvato nella commessa (tabella ddt_export, come dalla pagina del Lettore DDT)
   * e i suoi carichi hanno le stesse chiavi che darebbe caricaRighe: risalvarlo non li raddoppia.
   */
  async consegne() {
    let n = 1180;
    for (const [giorniFa, fornitore, dove, righe] of CONSEGNE) {
      const ts = this.quando(giorniFa, [9, 15]);
      const giorno = ts.slice(0, 10);
      const commessa = dove === 'deposito' || dove === 'officina' ? '101-003' : dove; // il DDT è sempre di una commessa
      const nome = `DDT ${n} ${fornitore}.json`;
      const chiaveImport = `${commessa}/${nome}`;
      const pivaF = PIVA[fornitore];
      const destinazione = this.nomiUbi.get(this.ubi[dove])!;
      const rif = `DDT ${n} del ${dataIt(giorno)}`;
      const dati = {
        summary: `${rif} di ${fornitore}: ${righe.length} ${righe.length === 1 ? 'riga' : 'righe'}`,
        fileName: `${fornitore} DDT ${n}.pdf`,
        sheets: [
          {
            name: 'F1-Dettaglio DDT',
            headers: ['Fornitore', 'P.IVA Fornitore', 'N°DDT', 'Data', 'Destinazione', 'Descrizione', 'Quantità', 'u.m.'],
            rows: righe.map(([i, q]) => [fornitore, pivaF, String(n), dataIt(giorno), destinazione, ARTICOLI[i][0], fmt(q), ARTICOLI[i][1]]),
          },
        ],
      };
      await this.d.esegui(
        `INSERT INTO ddt_export (salvato_il, commessa, nome, dati, utente) VALUES (${TS}, $2, $3, $4, $5)
         ON CONFLICT (commessa, nome) DO NOTHING`,
        [ts, commessa, nome, JSON.stringify(dati), UTENTE_DDT]
      );
      righe.forEach(([i, q], k) => {
        this.movimento(ts, {
          tipo: 'carico', art: this.art[i], qta: q, a: this.ubi[dove], origine: 'ddt', utente: UTENTE_DDT,
          riferimento: rif, fornitore, chiaveImport, chiaveRiga: `${chiaveImport}#${pivaF}#${n}#${k}`, data: giorno,
          note: `destinazione ${destinazione}`,
        });
      });
      await this.d.esegui(
        `INSERT INTO importazioni (ts, sorgente, file, chiave, impronta, righe, nuove, esito) VALUES (${TS}, 'ddt', $2, $3, $4, $5, $5, 'ok')`,
        [ts, nome, chiaveImport, ts.replace(' ', 'T'), righe.length]
      );
      this.attivita(ts, UTENTE_DDT, 'ddt_salvato', null, null, `${nome} · ${righe.length} righe in magazzino`, 'ddt', commessa);
      n++;
    }
  }

  /** Ogni settimana il magazziniere porta ai cantieri quello che serve (dal deposito). */
  trasferimenti() {
    for (let settimana = 6; settimana > 0; settimana--) {
      for (const [commessa, fabbisogno] of Object.entries(FABBISOGNI)) {
        const ts = this.quando(settimana * 7 - this.r.randint(1, 3), [7, this.r.randint(0, 50)]);
        const utente = this.r.choice(['marta.colombo', 'a.mangiagi']);
        for (const [i, q] of this.r.sample(fabbisogno, this.r.randint(4, 6))) {
          this.movimento(ts, {
            tipo: 'trasferimento', art: this.art[i], qta: q, da: this.ubi.deposito, a: this.ubi[commessa as Chiave],
            origine: 'scansione', utente, riferimento: `Consegna in cantiere ${commessa}`,
          });
        }
      }
    }
  }

  /** I prelievi del materiale usato: il capocantiere, dalla pagina Prelievo, qualche articolo alla volta. */
  prelievi() {
    for (let giorniFa = GIORNI - 3; giorniFa >= 0; giorniFa--) {
      const g = new Date(this.oggi.getTime() - giorniFa * 86_400_000).getUTCDay();
      if (g === 0 || g === 6) continue;
      for (const [commessa, fabbisogno] of Object.entries(FABBISOGNI)) {
        // oggi ogni cantiere ha i suoi prelievi: la plancia ("movimenti oggi") non deve restare a zero
        if (giorniFa > 0 && this.r.random() < 0.35) continue;
        const ts = this.quando(giorniFa);
        const quando = `${dataIt(ts.slice(0, 10)).replace(/\/(\d{2})(\d{2})$/, '/$2')}, ${ts.slice(11, 16)}`;
        const causale = this.r.choice(CAUSALI);
        const origine = this.r.random() < 0.6 ? 'scansione' : 'manuale';
        for (const [i, q] of this.r.sample(fabbisogno, this.r.randint(1, 3))) {
          this.movimento(ts, {
            tipo: 'scarico', art: this.art[i], qta: Math.max(1, Math.round(q * this.r.uniform(0.15, 0.6))), da: this.ubi[commessa as Chiave],
            origine, utente: CAPI[commessa], riferimento: `Prelievo del ${quando}`, note: causale || null, etichetta: ' (prelievo)',
          });
        }
      }
    }
  }

  rettifiche() {
    const dep = this.ubi.deposito;
    this.movimento(this.quando(22, [16, 5]), { tipo: 'rettifica', art: this.art[23], qta: 4, da: dep, utente: 'marta.colombo', note: 'Due paia rovinate e due mancanti al conteggio' });
    this.movimento(this.quando(14, [15, 40]), { tipo: 'rettifica', art: this.art[14], qta: 3, a: this.ubi['C-2024-015'], utente: 'fabio.restivo', note: 'Travetti trovati dietro la baracca, mai scaricati' });
    this.movimento(this.quando(9, [16, 20]), { tipo: 'rettifica', art: this.art[2], qta: 2, da: this.ubi['102-011'], utente: 'salvatore.grasso', note: 'Sabbia dilavata dalla pioggia' });
    // inventario di fine mese al deposito: il conteggio reale si decide quando si applica
    for (const [i, differenza] of [[0, -3], [11, -2], [22, 1]]) {
      this.evento(this.quando(5, [17, 10]), { genere: 'inventario', art: this.art[i], ubi: dep, differenza, utente: 'a.mangiagi' });
    }
  }

  /** Qualche articolo resta sotto la scorta minima: è quello che la plancia segnala. */
  sottoScorta() {
    for (const [i, lascia] of [[12, 2], [20, 9], [22, 6], [18, 1]]) {
      this.evento(this.quando(2, [10, this.r.randint(0, 59)]), { genere: 'sotto_scorta', art: this.art[i], lascia });
    }
  }

  // ------------------------------------------------------------------- applicazione in ordine di data
  /** Un movimento con la giacenza in pari: mai sotto zero, si sposta quello che c'è. */
  private scriviMovimento(ts: string, m: Movimento): number {
    let qta = m.qta;
    const k = (u: number) => `${m.art}:${u}`;
    if (m.da != null) {
      const disponibile = this.stock.get(k(m.da)) || 0;
      qta = Math.min(qta, disponibile);
      if (qta <= 0) return 0;
      this.stock.set(k(m.da), disponibile - qta);
    }
    if (m.a != null) this.stock.set(k(m.a), (this.stock.get(k(m.a)) || 0) + qta);
    this.movimentiScritti.push([
      ts, m.data ?? ts.slice(0, 10), m.tipo, m.art, qta, m.da ?? null, m.a ?? null, m.riferimento ?? null, m.fornitore ?? null,
      m.origine || 'manuale', m.chiaveImport ?? null, m.chiaveRiga ?? null, m.utente, m.note ?? null,
    ]);
    if (m.origine !== 'ddt') {
      const dove = [m.da ? `da ${this.nomiUbi.get(m.da)}` : '', m.a ? `a ${this.nomiUbi.get(m.a)}` : ''].filter(Boolean).join(' ');
      if (m.origine === 'scansione') this.attivita(ts, m.utente, 'scansione', 'articolo', m.art, this.codiciArt.get(m.art)!);
      this.attivita(ts, m.utente, 'movimento', 'articolo', m.art, `${m.tipo} ${fmt(qta)} ${dove}${m.etichetta || ''}`);
    }
    return qta;
  }

  private applica(ts: string, e: Evento) {
    if (e.genere === 'movimento') {
      const { genere: _g, ...m } = e;
      this.scriviMovimento(ts, m);
    } else if (e.genere === 'inventario') {
      const giacenza = this.stock.get(`${e.art}:${e.ubi}`) || 0;
      const contato = Math.max(0, giacenza + e.differenza);
      const delta = contato - giacenza;
      if (delta) {
        this.scriviMovimento(ts, {
          tipo: 'inventario', art: e.art, qta: Math.abs(delta), da: delta < 0 ? e.ubi : null, a: delta > 0 ? e.ubi : null,
          utente: e.utente, note: `Inventario di fine mese: contati ${fmt(contato)}`,
        });
      }
    } else {
      let daTogliere = -e.lascia;
      const dove: Array<[number, number]> = [];
      for (const [k, q] of this.stock) {
        const [a, u] = k.split(':').map(Number);
        if (a !== e.art) continue;
        daTogliere += q;
        if (q > 0) dove.push([u, q]);
      }
      // prima dal deposito, poi dai cantieri dove ce n'è di più: "consegnato alle squadre"
      dove.sort((x, y) => Number(x[0] !== this.ubi.deposito) - Number(y[0] !== this.ubi.deposito) || y[1] - x[1]);
      const capi = new Map(Object.entries(CAPI).map(([c, u]) => [this.ubi[c as Chiave], u]));
      for (const [u, q] of dove) {
        if (daTogliere <= 0) break;
        daTogliere -= this.scriviMovimento(ts, {
          tipo: 'scarico', art: e.art, qta: Math.min(q, daTogliere), da: u, origine: 'scansione', utente: capi.get(u) || 'a.mangiagi',
          note: 'Consegnato alle squadre',
        });
      }
    }
  }

  /** INSERT di molte righe in blocchi (su Neon ogni andata e ritorno costa: meglio poche e grosse). */
  private async inserisci(tabella: string, colonne: string[], righe: unknown[][], tsCol = 0) {
    const BLOCCO = 400;
    for (let i = 0; i < righe.length; i += BLOCCO) {
      const blocco = righe.slice(i, i + BLOCCO);
      const params: unknown[] = [];
      const valori = blocco.map((r) => {
        const segnaposti = r.map((v, j) => {
          params.push(v);
          return j === tsCol ? tsRoma(params.length) : `$${params.length}`;
        });
        return `(${segnaposti.join(', ')})`;
      });
      await this.d.esegui(`INSERT INTO ${tabella} (${colonne.join(', ')}) VALUES ${valori.join(', ')}`, params);
    }
  }

  async scrivi() {
    const ordina = <T>(l: Array<[string, number, T]>) => [...l].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]));
    for (const [ts, , e] of ordina(this.eventi)) this.applica(ts, e);
    await this.inserisci(
      'movimenti',
      ['ts', 'data', 'tipo', 'articolo_id', 'quantita', 'da_ubicazione_id', 'a_ubicazione_id', 'riferimento', 'fornitore', 'origine', 'chiave_import', 'chiave_riga', 'utente', 'note'],
      this.movimentiScritti
    );
    await this.inserisci('movimenti_mezzi', ['ts', 'mezzo_id', 'da_ubicazione_id', 'a_ubicazione_id', 'stato', 'origine', 'utente', 'note'], ordina(this.spostamenti).map((x) => x[2] as unknown[]));
    await this.inserisci('attivita', ['ts', 'programma', 'utente', 'ip', 'azione', 'oggetto', 'oggetto_id', 'commessa', 'descrizione'], ordina(this.attivitaBuf).map((x) => x[2] as unknown[]));
  }

  /** Scadenze dei mezzi (20/11/2026): qualcosa di scaduto, qualcosa in arrivo, il resto in regola. */
  async scadenze() {
    const id = async (codiceMarcaModello: string) =>
      (await this.d.valore<number>(`SELECT id FROM mezzi WHERE concat_ws(' ', marca, modello) = $1`, [codiceMarcaModello]))!;
    const data = (giorni: number) => this.giorno(-giorni);
    const voci: Array<[string, string, string | null, string | null, number | null, number | null, number | null, number | null]> = [
      // mezzo (marca modello), tipo, descrizione, data, ore scadenza, ore motore attuali, ogni mesi, ogni ore
      ['Iveco Eurocargo 120E', 'revisione', null, data(-4), null, null, 12, null],
      ['Iveco Eurocargo 120E', 'assicurazione', null, data(75), null, null, 12, null],
      ['Caterpillar 320 GC', 'tagliando', 'Tagliando 500 h', null, 4500, 4462, null, 500],
      ['Komatsu WA270-8', 'tagliando', 'Tagliando 500 h', null, 3000, 2710, null, 500],
      ['Fiat Ducato', 'revisione', null, data(18), null, null, 24, null],
      ['Haulotte HA16 RTJ', 'verifica', 'Verifica periodica INAIL', data(160), null, null, 12, null],
    ];
    for (const [mezzo, tipo, descrizione, scade, ore, oreMotore, mesi, ogniOre] of voci) {
      const m = await id(mezzo);
      if (!m) continue;
      if (oreMotore != null) await this.d.esegui('UPDATE mezzi SET ore_motore = $2, ore_aggiornate_il = now() WHERE id = $1', [m, oreMotore]);
      await this.d.esegui(
        `INSERT INTO scadenze_mezzi (mezzo_id, tipo, descrizione, data_scadenza, ore_scadenza, ogni_mesi, ogni_ore, creato_da) VALUES ($1, $2, $3, $4, $5, $6, $7, 'marta.colombo')`,
        [m, tipo, descrizione, scade, ore, mesi, ogniOre]
      );
    }
  }

  async carica() {
    await this.commesse();
    await this.ubicazioni();
    await this.articoli();
    await this.mezzi();
    await this.scadenze();
    await this.consegne();
    this.trasferimenti();
    this.prelievi();
    this.rettifiche();
    this.sottoScorta();
    await this.scrivi();
  }
}

// --------------------------------------------------------------------------- comandi

/**
 * Online esistono solo i dati reali (16/11/2026): demo e svuotamento lavorano solo sul database locale
 * (PGlite), mai sul Postgres del programma online, anche se qualcuno li chiamasse da altro codice.
 */
function soloLocale(d: Db): void {
  if (d.motore !== 'pglite' || process.env.VERCEL) {
    throw new Error('Dati di esempio: solo sul database locale del PC, mai sul programma online');
  }
}

const TABELLE_CONTATE = ['commesse', 'ubicazioni', 'articoli', 'mezzi', 'movimenti', 'movimenti_mezzi', 'importazioni', 'ddt_export', 'attivita'];

export async function conta(d: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABELLE_CONTATE) out[t] = Number(await d.valore(`SELECT COUNT(*) FROM ${t}`));
  return out;
}

/** C'è già del magazzino? (oltre al deposito che c'è sempre) */
export async function magazzinoPieno(d: Db): Promise<boolean> {
  const n = await conta(d);
  return Boolean(n.articoli || n.mezzi || n.movimenti || n.ubicazioni > 1);
}

/**
 * Svuota il magazzino (anagrafiche, movimenti, foto, importazioni, attività del magazzino) e i DDT della
 * demo. Restano account, commesse, accessi e i DDT salvati dalle persone.
 */
export async function azzera(d: Db): Promise<void> {
  soloLocale(d);
  await d.tx(async (t) => {
    await t.script('TRUNCATE documenti_mezzi, interventi_mezzi, scadenze_mezzi, foto_mezzi, movimenti_mezzi, movimenti, importazioni, mezzi, articoli, ubicazioni, presenze RESTART IDENTITY');
    await t.esegui(`DELETE FROM attivita WHERE programma = 'magazzino'`);
    await t.esegui(`DELETE FROM attivita WHERE programma = 'ddt' AND azione = 'ddt_salvato' AND descrizione ~ '^DDT 1[0-9]{3} '`);
    await t.esegui(`DELETE FROM ddt_export WHERE nome ~ '^DDT 1[0-9]{3} .*\\.json$' AND commessa = ANY($1)`, [COMMESSE_DEMO.map((c) => c.codice)]);
    await t.esegui(`INSERT INTO ubicazioni (codice, nome, tipo) VALUES ('UBI-00001', $1, 'deposito') ON CONFLICT DO NOTHING`, [UBICAZIONE_DEFAULT]);
  });
}

/** Giacenze mai negative nel tempo e articoli sotto scorta: i due numeri che dicono se la demo è sana. */
export async function verifica(d: Db): Promise<{ sottoZero: number; sottoScorta: number }> {
  const saldi = new Map<string, number>();
  let sottoZero = 0;
  for (const r of await d.q<{ articolo_id: number; quantita: number; da_ubicazione_id: number | null; a_ubicazione_id: number | null }>(
    'SELECT articolo_id, quantita, da_ubicazione_id, a_ubicazione_id FROM movimenti ORDER BY ts, id'
  )) {
    if (r.da_ubicazione_id != null) {
      const k = `${r.articolo_id}:${r.da_ubicazione_id}`;
      saldi.set(k, (saldi.get(k) || 0) - r.quantita);
      if (saldi.get(k)! < -1e-9) sottoZero++;
    }
    if (r.a_ubicazione_id != null) {
      const k = `${r.articolo_id}:${r.a_ubicazione_id}`;
      saldi.set(k, (saldi.get(k) || 0) + r.quantita);
    }
  }
  const sottoScorta = Number(
    await d.valore(
      `SELECT COUNT(*) FROM (SELECT a.id FROM articoli a LEFT JOIN giacenze g ON g.articolo_id = a.id
       WHERE a.scorta_minima IS NOT NULL GROUP BY a.id HAVING COALESCE(SUM(g.quantita), 0) < MAX(a.scorta_minima)) x`
    )
  );
  return { sottoZero, sottoScorta };
}

/** Carica la demo in una transazione: o tutta o niente. Chi chiama controlla prima che il magazzino sia vuoto. */
export async function caricaDemo(d: Db): Promise<EsitoDemo> {
  soloLocale(d);
  await d.tx((t) => new Demo(t).carica());
  const { sottoZero, sottoScorta } = await verifica(d);
  return { conteggi: await conta(d), sottoZero, sottoScorta };
}
