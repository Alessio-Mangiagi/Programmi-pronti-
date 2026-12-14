// "><(((º> sabusabu <º)))><"
/**
 * PDF della stampa riassuntiva di Esporta (12/12/2026 sera, risposta 4c: «un PDF unico fatto da Copilota, prima i
 * progetti poi i dipendenti»). Dati da servizi/stampa-riassuntiva.ts; qui solo il disegno, con pdf-lib (solo
 * JavaScript: gira uguale in sede e su Vercel, niente browser né programmi esterni).
 *
 * Fogli A4 orizzontali, in quest'ordine:
 * 1. indice: periodo, chi l'ha stampata, ogni progetto e ogni dipendente con ore, importo del periodo e pagina;
 * 2. per ogni progetto: riepilogo del periodo (costo e ore di ogni dipendente mese per mese, preventivo) e, per ogni
 *    mese con dipendenti, il timesheet del progetto (ore giorno per giorno, costo del giorno, progressivo);
 * 3. per ogni dipendente: ore e costo per progetto del periodo e, per ogni mese, il timesheet e pagamenti (come la
 *    sezione della scheda) e l'estratto mensile giorno per giorno con le fasce orarie.
 * In testa a ogni pagina la sezione, in fondo «Pagina X di N». Una tabella che non sta in una pagina continua nella
 * successiva con l'intestazione ripetuta.
 *
 * I caratteri sono quelli standard del PDF (Helvetica, codifica WinAnsi): quelli che non ci sono (es. «−», «→»)
 * si sostituiscono con equivalenti (pulisci), così il testo dei dati non fa mai fallire la stampa.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { formattaData } from '../../comune/date';
import { ETICHETTE_GIORNI } from '../../comune/estratto-mese';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { descriviOrario } from '../../comune/orario-contratto';
import { meseLeggibile } from '../../comune/paghe';
import { costruisciAnniProgetto } from '../../comune/timesheet-progetto';
import type { DatiStampa, DipendenteStampa, ProgettoStampa } from './stampa-riassuntiva';

// ── Misure e colori ─────────────────────────────────────────────────────────────────────

// Misure, colori e Impaginatore sono esportati dal 14/12/2026: li usa anche il PDF delle metriche dei dipendenti
// (servizi/metriche-dipendenti-pdf.ts), così le due stampe hanno la stessa testata, lo stesso piè di pagina e le
// stesse tabelle che continuano nella pagina dopo.
const LARGHEZZA = 841.89;
export const ALTEZZA = 595.28;
export const MARGINE = 24;
export const UTILE = LARGHEZZA - 2 * MARGINE;
/** Sotto questa altezza la pagina è piena (resta il posto per il piè di pagina). */
const FONDO = MARGINE + 18;

export const BLU = rgb(12 / 255, 69 / 255, 119 / 255);
const TESTO = rgb(0.13, 0.15, 0.18);
export const GRIGIO = rgb(0.42, 0.45, 0.5);
const LINEA = rgb(0.85, 0.87, 0.9);
const SFONDO_TOTALE = rgb(0.91, 0.933, 0.96);
const SFONDO_FESTIVO = rgb(0.992, 0.906, 0.824);
const SFONDO_BLOCCATO = rgb(0.953, 0.957, 0.965);
export const ROSSO = rgb(0.72, 0.11, 0.11);

const ore = (m: number | undefined | null) => (m ? formattaOre(m) : '');
const euro = (c: number | null | undefined) => (c ? formattaEuro(Math.round(c)) : '');
/**
 * Euro senza simbolo per le celle strette dei giorni e dei mesi. Stesso formato di formattaEuro (punto delle migliaia
 * sempre, «3.559,50»): toLocaleString('it-IT') da solo lo mette solo da 10.000 e accanto ai totali stonava.
 */
const NUMERO = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const euroBreve = (c: number) => (Math.round(c) ? NUMERO.format(Math.round(c) / 100) : '');
const tariffa = (c: number | null) => (c != null ? NUMERO.format(c / 100) : '—');
const INIZIALI = ['D', 'L', 'M', 'M', 'G', 'V', 'S'];

// ── Impaginatore ────────────────────────────────────────────────────────────────────────

type Allinea = 'sx' | 'dx' | 'centro';
export type ColonnaPdf = { titolo: string; sopra?: string; larghezza: number; allinea?: Allinea; sfondo?: RGB | null };
export type RigaPdf = { celle: string[]; stile?: 'normale' | 'totale' | 'titolo'; sfondi?: (RGB | null)[]; colore?: (RGB | null)[] };

export class Impaginatore {
  pagine: { pagina: PDFPage; sezione: string }[] = [];
  pagina!: PDFPage;
  y = 0;
  private sezione = '';
  private titolo = '';

  constructor(
    readonly doc: PDFDocument,
    readonly f: PDFFont,
    readonly fb: PDFFont,
    readonly fi: PDFFont,
    readonly testata: string,
  ) {}

  /** Il testo con i soli caratteri che il font sa scrivere: gli altri sostituiti o tolti. */
  pulisci(t: string): string {
    const insieme = PULITI.get(this.f) ?? new Set(this.f.getCharacterSet());
    PULITI.set(this.f, insieme);
    let s = '';
    for (const c of t.replace(/−/g, '-').replace(/→/g, '->').replace(/[  ]/g, ' ')) s += insieme.has(c.codePointAt(0)!) ? c : '?';
    return s;
  }

  /** Il testo tagliato con «…» se è più largo di `max`. */
  taglia(t: string, font: PDFFont, dim: number, max: number): string {
    let s = this.pulisci(t);
    if (font.widthOfTextAtSize(s, dim) <= max) return s;
    while (s.length > 1 && font.widthOfTextAtSize(`${s}…`, dim) > max) s = s.slice(0, -1);
    return `${s}…`;
  }

  scrivi(t: string, x: number, y: number, opz: { dim?: number; font?: PDFFont; colore?: RGB; max?: number; allinea?: Allinea } = {}) {
    const dim = opz.dim ?? 9;
    const font = opz.font ?? this.f;
    const testo = opz.max != null ? this.taglia(t, font, dim, opz.max) : this.pulisci(t);
    const w = font.widthOfTextAtSize(testo, dim);
    const x0 = opz.allinea === 'dx' && opz.max != null ? x + opz.max - w : opz.allinea === 'centro' && opz.max != null ? x + (opz.max - w) / 2 : x;
    this.pagina.drawText(testo, { x: x0, y, size: dim, font, color: opz.colore ?? TESTO });
  }

  /** Pagina nuova della sezione, con la testata e il titolo; `segue` per la continuazione di una tabella. */
  nuova(sezione: string, titolo: string, sottotitolo?: string, segue = false) {
    this.sezione = sezione;
    this.titolo = titolo;
    this.pagina = this.doc.addPage([LARGHEZZA, ALTEZZA]);
    this.pagine.push({ pagina: this.pagina, sezione });
    const top = ALTEZZA - MARGINE;
    this.scrivi('COPILOTA', MARGINE, top - 8, { dim: 8, font: this.fb, colore: BLU });
    this.scrivi(this.testata, MARGINE + 52, top - 8, { dim: 8, colore: GRIGIO, max: UTILE - 52 - 180 });
    this.scrivi(sezione, LARGHEZZA - MARGINE - 180, top - 8, { dim: 8, colore: GRIGIO, max: 180, allinea: 'dx' });
    this.pagina.drawLine({ start: { x: MARGINE, y: top - 13 }, end: { x: LARGHEZZA - MARGINE, y: top - 13 }, thickness: 0.6, color: BLU });
    this.scrivi(segue ? `${titolo} (segue)` : titolo, MARGINE, top - 32, { dim: 14, font: this.fb, colore: TESTO, max: UTILE });
    this.y = top - 40;
    if (sottotitolo && !segue) {
      this.scrivi(sottotitolo, MARGINE, this.y - 8, { dim: 9, colore: GRIGIO, max: UTILE });
      this.y -= 14;
    }
    this.y -= 6;
  }

  /** Riquadri degli indicatori in una riga: etichetta piccola sopra, valore grande sotto. */
  indicatori(voci: [string, string, RGB?][]) {
    if (!voci.length) return;
    const gap = 6;
    const w = (UTILE - gap * (voci.length - 1)) / voci.length;
    const h = 30;
    voci.forEach(([etichetta, valore, colore], i) => {
      const x = MARGINE + i * (w + gap);
      this.pagina.drawRectangle({ x, y: this.y - h, width: w, height: h, borderColor: LINEA, borderWidth: 0.6 });
      this.scrivi(etichetta.toUpperCase(), x + 5, this.y - 9, { dim: 6, font: this.fb, colore: GRIGIO, max: w - 10 });
      this.scrivi(valore, x + 5, this.y - 23, { dim: 11, font: this.fb, colore: colore ?? TESTO, max: w - 10 });
    });
    this.y -= h + 8;
  }

  /** Titolo piccolo di una tabella o di un paragrafo. */
  sottotitolo(t: string, nota?: string) {
    if (this.y - 40 < FONDO) this.nuova(this.sezione, this.titolo, undefined, true);
    this.scrivi(t, MARGINE, this.y - 9, { dim: 9.5, font: this.fb, colore: TESTO });
    if (nota) this.scrivi(nota, MARGINE + this.fb.widthOfTextAtSize(this.pulisci(t), 9.5) + 8, this.y - 9, { dim: 7.5, font: this.fi, colore: GRIGIO, max: UTILE - 200 });
    this.y -= 14;
  }

  nota(t: string) {
    if (this.y - 12 < FONDO) return;
    this.scrivi(t, MARGINE, this.y - 8, { dim: 7, font: this.fi, colore: GRIGIO, max: UTILE });
    this.y -= 11;
  }

  /**
   * Tabella: intestazione (con una riga piccola `sopra`, es. l'iniziale del giorno) e righe. Il testo che non sta
   * nella cella si rimpicciolisce fino a 4,5 punti e poi si taglia. Se le righe non stanno nella pagina, si continua
   * nella successiva con l'intestazione ripetuta.
   */
  tabella(colonne: ColonnaPdf[], righe: RigaPdf[], opz: { dim?: number; alt?: number } = {}) {
    const dim = opz.dim ?? 7;
    const alt = opz.alt ?? 11.5;
    const conSopra = colonne.some((c) => c.sopra);
    const altInt = conSopra ? alt + 7 : alt + 2;
    const scala = UTILE / colonne.reduce((s, c) => s + c.larghezza, 0);
    const larghezze = colonne.map((c) => c.larghezza * Math.min(1, scala));
    const xs = larghezze.reduce<number[]>((acc, _, i) => [...acc, i ? acc[i - 1] + larghezze[i - 1] : MARGINE], []);
    const larghezzaTot = larghezze.reduce((s, w) => s + w, 0);

    const cella = (testo: string, i: number, y: number, font: PDFFont, colore: RGB, d = dim) => {
      if (!testo) return;
      const w = larghezze[i] - 4;
      let size = d;
      const pulito = this.pulisci(testo);
      while (size > 4.5 && font.widthOfTextAtSize(pulito, size) > w) size -= 0.25;
      this.scrivi(testo, xs[i] + 2, y, { dim: size, font, colore, max: w, allinea: colonne[i].allinea ?? 'sx' });
    };
    const intestazione = () => {
      const y0 = this.y;
      this.pagina.drawRectangle({ x: MARGINE, y: y0 - altInt, width: larghezzaTot, height: altInt, color: SFONDO_TOTALE });
      colonne.forEach((c, i) => {
        if (c.sfondo) this.pagina.drawRectangle({ x: xs[i], y: y0 - altInt, width: larghezze[i], height: altInt, color: c.sfondo });
        if (c.sopra) cella(c.sopra, i, y0 - 7, this.f, GRIGIO, 5.5);
        cella(c.titolo, i, y0 - altInt + 3.5, this.fb, TESTO, dim);
      });
      this.pagina.drawLine({ start: { x: MARGINE, y: y0 - altInt }, end: { x: MARGINE + larghezzaTot, y: y0 - altInt }, thickness: 0.6, color: BLU });
      this.y = y0 - altInt;
    };

    if (this.y - altInt - alt < FONDO) this.nuova(this.sezione, this.titolo, undefined, true);
    intestazione();
    for (const r of righe) {
      if (this.y - alt < FONDO) {
        this.nuova(this.sezione, this.titolo, undefined, true);
        intestazione();
      }
      const y0 = this.y;
      const forte = r.stile === 'totale' || r.stile === 'titolo';
      if (r.stile === 'totale') this.pagina.drawRectangle({ x: MARGINE, y: y0 - alt, width: larghezzaTot, height: alt, color: SFONDO_TOTALE });
      colonne.forEach((c, i) => {
        const sfondo = r.sfondi?.[i] ?? (r.stile !== 'totale' ? c.sfondo : null);
        if (sfondo) this.pagina.drawRectangle({ x: xs[i], y: y0 - alt, width: larghezze[i], height: alt, color: sfondo });
        cella(r.celle[i] ?? '', i, y0 - alt + 3, forte ? this.fb : this.f, r.colore?.[i] ?? TESTO);
      });
      this.pagina.drawLine({ start: { x: MARGINE, y: y0 - alt }, end: { x: MARGINE + larghezzaTot, y: y0 - alt }, thickness: 0.3, color: LINEA });
      this.y = y0 - alt;
    }
    this.y -= 8;
  }

  /** Piè di pagina su tutte le pagine: sezione a sinistra, «Pagina X di N» a destra. */
  chiudi() {
    const n = this.pagine.length;
    this.pagine.forEach(({ pagina, sezione }, i) => {
      this.pagina = pagina;
      pagina.drawLine({ start: { x: MARGINE, y: MARGINE + 10 }, end: { x: LARGHEZZA - MARGINE, y: MARGINE + 10 }, thickness: 0.4, color: LINEA });
      this.scrivi(sezione, MARGINE, MARGINE, { dim: 7, colore: GRIGIO, max: 400 });
      this.scrivi(`Pagina ${i + 1} di ${n}`, LARGHEZZA - MARGINE - 120, MARGINE, { dim: 7, colore: GRIGIO, max: 120, allinea: 'dx' });
    });
  }
}
/** Caratteri che ogni font sa scrivere (calcolati una volta). */
const PULITI = new WeakMap<PDFFont, Set<number>>();

// ── Colonne dei giorni ──────────────────────────────────────────────────────────────────

/** Colonne di un giorno per giorno: iniziale sopra, numero sotto, festivi in arancio. */
function colonneGiorni(giorni: { data: string; giornoSettimana: number; festivita: string | null }[], larghezza: number): ColonnaPdf[] {
  return giorni.map((g) => ({ titolo: String(Number(g.data.slice(8))), sopra: INIZIALI[g.giornoSettimana], larghezza, allinea: 'dx', sfondo: g.festivita ? SFONDO_FESTIVO : null }));
}

// ── Progetti ────────────────────────────────────────────────────────────────────────────

function paginaPeriodoProgetto(imp: Impaginatore, p: ProgettoStampa, dati: DatiStampa) {
  const pr = p.d.progetto;
  const sezione = `Progetto ${pr.codice}`;
  imp.nuova(sezione, `${pr.codice} · ${pr.nome}`, `Riepilogo ${dati.periodo}${pr.cliente ? ` · ${pr.cliente}` : ''} · progetto dal ${formattaData(pr.dataInizio)}${pr.dataFine ? ` al ${formattaData(pr.dataFine)}` : ''}`);
  const r = p.periodo;
  const anni = costruisciAnniProgetto(p.d);
  imp.indicatori([
    ['Ore del periodo', `${formattaOre(r.totale.minuti)} h`],
    ['Costo del periodo', formattaEuro(r.totale.importo), BLU],
    ['Dipendenti', String(r.voci.length)],
    ['Costo medio orario', r.totale.costoMedioOrarioCent != null ? `${formattaEuro(r.totale.costoMedioOrarioCent)}/h` : '—'],
    ['Costo fino a oggi', formattaEuro(anni.totale.importo)],
    [
      'Preventivo usato',
      pr.preventivoManodoperaCent ? `${((anni.totale.importo / pr.preventivoManodoperaCent) * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}% di ${formattaEuro(pr.preventivoManodoperaCent)}` : 'nessun preventivo',
      pr.preventivoManodoperaCent && anni.totale.importo > pr.preventivoManodoperaCent ? ROSSO : undefined,
    ],
  ]);
  const n = r.periodi.length;
  const w = Math.min(60, (UTILE - 170 - 40 - 70) / Math.max(1, n));
  const intest = (ultima: string): ColonnaPdf[] => [
    { titolo: 'Dipendente', larghezza: 170 },
    { titolo: '€/h oggi', larghezza: 40, allinea: 'dx' },
    ...r.periodi.map((x) => ({ titolo: meseLeggibile(x.periodo).replace(/ (\d{4})$/, ' $1'), larghezza: w, allinea: 'dx' as const })),
    { titolo: ultima, larghezza: 70, allinea: 'dx' },
  ];
  imp.sottotitolo('Costo per dipendente, mese per mese (€)');
  imp.tabella(intest('Totale'), [
    ...r.voci.map((v) => ({ celle: [`${v.descrizione} (${v.codice})`, tariffa(v.tariffaAttualeCent), ...v.importi.map(euroBreve), euro(v.totaleImporto)] })),
    { celle: ['Costo del progetto', '', ...r.periodi.map((x) => euroBreve(x.importo)), euro(r.totale.importo)], stile: 'totale' },
    { celle: ['Progressivo', '', ...r.periodi.map((x, i) => (dati.mesi[i] > dati.oggi.slice(0, 7) ? '' : euroBreve(x.progressivo))), ''] },
  ]);
  imp.sottotitolo('Ore per dipendente, mese per mese');
  imp.tabella(intest('Totale'), [
    ...r.voci.map((v) => ({ celle: [`${v.descrizione} (${v.codice})`, '', ...v.minuti.map(ore), ore(v.totaleMinuti)] })),
    { celle: ['Ore sul progetto', '', ...r.periodi.map((x) => ore(x.minuti)), ore(r.totale.minuti)], stile: 'totale' },
    { celle: ['Costo medio orario (€/h)', '', ...r.periodi.map((x) => (x.costoMedioOrarioCent != null ? euroBreve(x.costoMedioOrarioCent) : '')), r.totale.costoMedioOrarioCent != null ? euroBreve(r.totale.costoMedioOrarioCent) : ''] },
  ]);
  if (!r.voci.length) imp.nota('Nessun dipendente con ore sul progetto nel periodo.');
}

function paginaMeseProgetto(imp: Impaginatore, p: ProgettoStampa, i: number) {
  const pr = p.d.progetto;
  const m = p.mesi[i];
  if (!m.righe.length) return;
  imp.nuova(`Progetto ${pr.codice}`, `${pr.codice} · ${pr.nome}`, `Timesheet del progetto · ${meseLeggibile(m.mese)}${pr.cliente ? ` · ${pr.cliente}` : ''}`);
  const t = m.totali;
  imp.indicatori([
    ['Ore del mese', `${formattaOre(t.minuti)} h`],
    ['Costo del mese', formattaEuro(t.importoCent), BLU],
    ['Dipendenti con ore', String(t.dipendenti)],
    ['Costo medio orario', t.costoMedioOrarioCent != null ? `${formattaEuro(t.costoMedioOrarioCent)}/h` : '—'],
  ]);
  const fisse = 150 + 30 + 36 + 52;
  const w = (UTILE - fisse) / Math.max(1, m.giorni.length);
  const colonne: ColonnaPdf[] = [{ titolo: 'Dipendente', larghezza: 150 }, { titolo: '€/h', larghezza: 30, allinea: 'dx' }, ...colonneGiorni(m.giorni, w), { titolo: 'Totale', larghezza: 36, allinea: 'dx' }, { titolo: 'Importo', larghezza: 52, allinea: 'dx' }];
  const vuote = ['', ''];
  imp.sottotitolo('Ore dei dipendenti sul progetto', 'ore del timesheet di ogni dipendente; tariffa del dipendente sul progetto o, dove manca, il suo costo orario lordo');
  imp.tabella(colonne, [
    ...m.righe.map((r) => ({
      celle: [`${r.descrizione} (${r.codice})${r.origine === 'storico' ? ' · a mano' : ''}`, tariffa(r.tariffaCent), ...m.giorni.map((g) => ore(r.minuti[g.data])), ore(r.totaleMinuti), euro(r.importoCent)],
    })),
    { celle: ['Ore del giorno', '', ...m.giorni.map((g) => ore(m.perGiorno[g.data]?.minuti)), ore(t.minuti), euro(t.importoCent)], stile: 'totale' },
    { celle: ['Costo del giorno (€)', '', ...m.giorni.map((g) => euroBreve(m.perGiorno[g.data]?.importo ?? 0)), ...vuote] },
    // Progressivo fermo a oggi: nei giorni futuri ripeteva lo stesso numero fino a fine mese.
    { celle: ['Progressivo (€)', '', ...m.giorni.map((g) => (g.data > p.d.oggi ? '' : euroBreve(m.perGiorno[g.data]?.progressivo ?? 0))), '', euro(t.importoCent)] },
  ]);
  if (t.importiIncompleti) imp.nota('Attenzione: qualche dipendente con ore non ha né tariffa né paga oraria: il suo importo non è contato.');
}

// ── Dipendenti ──────────────────────────────────────────────────────────────────────────

const nomeDipendente = (x: DipendenteStampa) => `${x.dip.cognome} ${x.dip.nome}`;

function paginaPeriodoDipendente(imp: Impaginatore, x: DipendenteStampa, dati: DatiStampa) {
  const sezione = `Dipendente ${nomeDipendente(x)}`;
  imp.nuova(sezione, `${nomeDipendente(x)} (${x.dip.matricola})`, `Ore e costo per progetto · ${dati.periodo} · ${x.dip.oreSettimanali} ore settimanali · assunto il ${formattaData(x.dip.dataAssunzione)}${x.dip.dataCessazione ? ` · cessato il ${formattaData(x.dip.dataCessazione)}` : ''}`);
  const r = x.periodo;
  imp.indicatori([
    ['Ore da contratto', `${formattaOre(r.totale.presenze)} h`],
    ['Ore su progetti', `${formattaOre(r.totale.progetti)} h`],
    ['Quadratura', `${formattaOre(r.totale.quadratura)} h`, r.totale.quadratura === 0 ? undefined : r.totale.quadratura < 0 ? ROSSO : undefined],
    ['Assenze', `${formattaOre(r.totale.assenze)} h`],
    ['Compenso progetti', formattaEuro(r.totale.importoProgetti)],
    ['Totale pagamento', formattaEuro(r.totale.importoTotale), BLU],
  ]);
  const n = r.periodi.length;
  const w = Math.min(60, (UTILE - 170 - 40 - 70) / Math.max(1, n));
  const intest: ColonnaPdf[] = [
    { titolo: 'Progetto / voce', larghezza: 170 },
    { titolo: '€/h oggi', larghezza: 40, allinea: 'dx' },
    ...r.periodi.map((p) => ({ titolo: meseLeggibile(p.periodo), larghezza: w, allinea: 'dx' as const })),
    { titolo: 'Totale', larghezza: 70, allinea: 'dx' },
  ];
  const progetti = r.voci.filter((v) => v.voce === 'PROGETTO');
  const assenze = r.voci.filter((v) => v.voce !== 'PROGETTO');
  const voce = (v: (typeof r.voci)[number], tipo: 'importi' | 'minuti') => ({
    celle: [`${v.codice} · ${v.descrizione}`, tipo === 'importi' ? tariffa(v.tariffaAttualeCent) : '', ...(tipo === 'importi' ? v.importi.map(euroBreve) : v.minuti.map(ore)), tipo === 'importi' ? euro(v.totaleImporto) : ore(v.totaleMinuti)],
  });
  imp.sottotitolo('Costo per progetto, mese per mese (€)');
  imp.tabella(intest, [
    ...progetti.map((v) => voce(v, 'importi')),
    { celle: ['Subtotale progetti', '', ...r.periodi.map((p) => euroBreve(p.importoProgetti)), euro(r.totale.importoProgetti)], stile: 'totale' },
    ...assenze.map((v) => voce(v, 'importi')),
    { celle: ['Totale pagamento', '', ...r.periodi.map((p) => euroBreve(p.importoTotale)), euro(r.totale.importoTotale)], stile: 'totale' },
    { celle: ['Progressivo', '', ...r.periodi.map((p, i) => (dati.mesi[i] > dati.oggi.slice(0, 7) ? '' : euroBreve(p.progressivo))), ''] },
  ]);
  imp.sottotitolo('Ore per progetto, mese per mese');
  imp.tabella(intest, [
    { celle: ['PRES · ore da contratto (meno assenze)', '', ...r.periodi.map((p) => ore(p.presenze)), ore(r.totale.presenze)] },
    ...progetti.map((v) => voce(v, 'minuti')),
    { celle: ['Ore su progetti', '', ...r.periodi.map((p) => ore(p.progetti)), ore(r.totale.progetti)], stile: 'totale' },
    { celle: ['Quadratura (PRES − progetti)', '', ...r.periodi.map((p) => (p.presenze || p.progetti ? formattaOre(p.quadratura) : '')), formattaOre(r.totale.quadratura)] },
    ...assenze.map((v) => voce(v, 'minuti')),
  ]);
}

/** Il mese del dipendente si stampa se ha dati o se il dipendente era in rapporto. */
const meseDaStampare = (x: DipendenteStampa, i: number) => {
  const m = x.mesi[i];
  return m.totali.generale > 0 || m.giorni.some((g) => !g.fuoriRapporto);
};

function paginaMeseDipendente(imp: Impaginatore, x: DipendenteStampa, i: number) {
  const m = x.mesi[i];
  imp.nuova(`Dipendente ${nomeDipendente(x)}`, `${nomeDipendente(x)} (${x.dip.matricola})`, `Timesheet e pagamenti · ${meseLeggibile(m.mese)}${m.origine === 'storico' ? ' · mese inserito a mano' : ''}${m.orario ? ` · ${descriviOrario(m.orario)} da contratto` : ''}`);
  const t = m.totali;
  imp.indicatori([
    ['Ore da contratto', `${formattaOre(t.presenze)} h`],
    ['Ore su progetti', `${formattaOre(t.progetti)} h`],
    ['Quadratura', `${formattaOre(t.quadratura)} h`, t.quadratura < 0 ? ROSSO : undefined],
    ['Assenze', `${formattaOre(t.assenze)} h`],
    ['Compenso progetti', formattaEuro(t.importoProgetti)],
    ['Assenze retribuite', formattaEuro(t.importoAssenze)],
    ['Totale mese (lordo)', formattaEuro(t.importoTotale), BLU],
  ]);
  const fisse = 44 + 126 + 30 + 36 + 52;
  const w = (UTILE - fisse) / Math.max(1, m.giorni.length);
  const bloccato = m.giorni.map((g) => (g.lavorativo ? null : SFONDO_BLOCCATO));
  const colonne: ColonnaPdf[] = [
    { titolo: 'Codice', larghezza: 44 },
    { titolo: 'Progetto / voce', larghezza: 126 },
    { titolo: '€/h', larghezza: 30, allinea: 'dx' },
    ...colonneGiorni(m.giorni, w),
    { titolo: 'Totale', larghezza: 36, allinea: 'dx' },
    { titolo: 'Importo', larghezza: 52, allinea: 'dx' },
  ];
  const sfondi = [null, null, null, ...bloccato];
  const riga = (r: (typeof m.progetti)[number]) => ({ celle: [r.codice, r.descrizione, tariffa(r.tariffaCent), ...m.giorni.map((g) => ore(r.minuti[g.data])), ore(r.totaleMinuti), euro(r.importoCent)], sfondi });
  imp.sottotitolo('Ore del mese e pagamento', 'PRES = ore giornaliere da contratto meno le assenze; quadratura = PRES − ore sui progetti (a mese in ordine fa 0)');
  imp.tabella(colonne, [
    { celle: ['PRES', 'Ore da contratto (meno assenze)', '', ...m.giorni.map((g) => ore(m.presenze[g.data])), ore(t.presenze), ''], sfondi },
    ...m.progetti.map(riga),
    { celle: ['TOT-PRJ', 'Totale ore su progetti', '', ...m.giorni.map((g) => ore(m.perGiorno[g.data]?.progetti)), ore(t.progetti), euro(t.importoProgetti)], stile: 'totale' },
    {
      celle: ['SUBTOT', 'Quadratura (PRES − progetti)', '', ...m.giorni.map((g) => (m.perGiorno[g.data]?.presenze || m.perGiorno[g.data]?.progetti ? formattaOre(m.perGiorno[g.data].quadratura) : '')), formattaOre(t.quadratura), ''],
      colore: [null, null, null, ...m.giorni.map((g) => ((m.perGiorno[g.data]?.quadratura ?? 0) < 0 ? ROSSO : null)), t.quadratura < 0 ? ROSSO : null, null],
    },
    ...m.assenze.map(riga),
    { celle: ['TOTALE', 'Totale giornata (progetti + assenze)', '', ...m.giorni.map((g) => ore(m.perGiorno[g.data]?.generale)), ore(t.generale), euro(t.importoTotale)], stile: 'totale' },
    { celle: ['€', 'Pagamento del giorno (€)', '', ...m.giorni.map((g) => euroBreve(m.perGiorno[g.data]?.importo ?? 0)), '', euro(t.importoTotale)] },
    { celle: ['PROG.', 'Progressivo cumulato (€)', '', ...m.giorni.map((g) => (g.data > x.dati.oggi ? '' : euroBreve(m.perGiorno[g.data]?.progressivo ?? 0))), '', ''] },
  ]);
  if (t.importiIncompleti) imp.nota('Attenzione: alcune righe con ore non hanno né tariffa né costo orario lordo: i loro importi mancano dai totali.');
}

function paginaEstratto(imp: Impaginatore, x: DipendenteStampa, i: number) {
  const mese = x.mesi[i].mese;
  const e = x.estratti.find((s) => s.mese === mese);
  if (!e) return;
  imp.nuova(`Dipendente ${nomeDipendente(x)}`, `${nomeDipendente(x)} (${x.dip.matricola})`, `Estratto mensile giorno per giorno · ${meseLeggibile(mese)} · fasce orarie, progetti e assenze`);
  const t = e.totali;
  imp.indicatori([
    ['Ore lavorate', `${formattaOre(t.minutiLavorati)} h`],
    ['Giorni con ore', `${t.giorniConOre} di ${t.giorniLavorativi}`],
    ['Ore attese', `${formattaOre(t.minutiAttesi)} h`],
    ['Ferie', `${t.giorniFerie} gg`],
    ['Permessi', `${formattaOre(t.minutiPermessi)} h`],
    ['Malattia', `${t.giorniMalattia} gg`],
    ['Infortunio', `${t.giorniInfortunio} gg`],
    ['Costo lordo', t.costoLordoCent != null ? formattaEuro(t.costoLordoCent) : '—', BLU],
  ]);
  const nomeAssenza = { FERIE: 'Ferie', PERMESSO: 'Permesso', MALATTIA: 'Malattia', INFORTUNIO: 'Infortunio' } as const;
  const colonne: ColonnaPdf[] = [
    { titolo: 'Giorno', larghezza: 72 },
    { titolo: 'Fasce orarie', larghezza: 270 },
    { titolo: 'Ore per progetto', larghezza: 170 },
    { titolo: 'Assenze e festività', larghezza: 120 },
    { titolo: 'Lavorate', larghezza: 45, allinea: 'dx' },
    { titolo: 'Retribuite', larghezza: 45, allinea: 'dx' },
    { titolo: 'Costo lordo', larghezza: 60, allinea: 'dx' },
  ];
  imp.tabella(
    colonne,
    [
      ...e.giorni.map((g) => ({
        celle: [
          `${ETICHETTE_GIORNI[g.giornoSettimana].slice(0, 3)} ${g.data.slice(8)}/${g.data.slice(5, 7)}`,
          g.fasce.map((f) => `${f.oraInizio}-${f.oraFine} ${f.codice}`).join(' · '),
          g.progetti.map((p) => `${p.codice} ${formattaOre(p.minuti)}`).join(' · '),
          [...(g.festivita ? [g.festivita] : []), ...g.assenze.map((a) => `${nomeAssenza[a.tipo]} ${formattaOre(a.minuti)}`), ...(g.fuoriRapporto ? ['fuori rapporto'] : [])].join(' · '),
          ore(g.minutiLavorati),
          ore(g.minutiRetribuiti),
          euro(g.costoLordoCent),
        ],
        sfondi: g.festivita ? Array(7).fill(SFONDO_FESTIVO) : g.lavorativo ? undefined : Array(7).fill(SFONDO_BLOCCATO),
      })),
      { celle: ['Totale', '', e.progetti.filter((p) => p.minuti).map((p) => `${p.codice} ${formattaOre(p.minuti)}`).join(' · '), '', ore(t.minutiLavorati), ore(t.minutiRetribuiti), euro(t.costoLordoCent)], stile: 'totale' },
    ],
    { dim: 7, alt: 12 },
  );
}

// ── Indice e documento ──────────────────────────────────────────────────────────────────

/** Righe dell'indice che stanno in una pagina (dopo titolo e note). */
const RIGHE_INDICE = 32;

/**
 * Il PDF completo. `stampatoDa`: nome utente di chi stampa (nella testata e nell'indice); `adesso`: data e ora della
 * stampa (passata da fuori per i test).
 */
export async function creaPdfStampaRiassuntiva(dati: DatiStampa, stampatoDa: string, adesso = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [f, fb, fi] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold), doc.embedFont(StandardFonts.HelveticaOblique)]);
  const quando = `${adesso.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })} alle ${adesso.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })}`;
  doc.setTitle(`Copilota - stampa riassuntiva ${dati.periodo}`);
  doc.setAuthor(stampatoDa);
  doc.setCreator('Copilota');
  doc.setProducer('Copilota (pdf-lib)');
  doc.setLanguage('it-IT');
  const imp = new Impaginatore(doc, f, fb, fi, `Stampa riassuntiva · ${dati.periodo} · stampata il ${quando} da ${stampatoDa}`);

  // Pagine dell'indice tenute da parte all'inizio: si scrivono alla fine, quando si conoscono le pagine.
  const vociIndice = dati.progetti.length + dati.dipendenti.length + 4;
  const pagineIndice = Math.max(1, Math.ceil(vociIndice / RIGHE_INDICE));
  for (let k = 0; k < pagineIndice; k++) imp.nuova('Indice', 'Stampa riassuntiva', undefined, k > 0);

  const inizioProgetti = new Map<number, number>();
  for (const p of dati.progetti) {
    inizioProgetti.set(p.d.progetto.id, imp.pagine.length + 1);
    paginaPeriodoProgetto(imp, p, dati);
    p.mesi.forEach((_, i) => paginaMeseProgetto(imp, p, i));
  }
  const inizioDipendenti = new Map<number, number>();
  for (const x of dati.dipendenti) {
    inizioDipendenti.set(x.dip.id, imp.pagine.length + 1);
    paginaPeriodoDipendente(imp, x, dati);
    x.mesi.forEach((_, i) => {
      if (!meseDaStampare(x, i)) return;
      paginaMeseDipendente(imp, x, i);
      paginaEstratto(imp, x, i);
    });
  }

  // Indice sulle pagine tenute da parte.
  const righe: { celle: string[]; stile?: 'totale' }[] = [
    // Le righe di sezione dicono cosa sono ore e importo in quel gruppo (costo del progetto o pagamento del dipendente).
    { celle: [`Progetti (${dati.progetti.length})`, 'Ore del periodo', 'Costo del periodo', ''], stile: 'totale' },
    ...dati.progetti.map((p) => ({ celle: [`${p.d.progetto.codice} · ${p.d.progetto.nome}${p.d.progetto.cliente ? ` · ${p.d.progetto.cliente}` : ''}`, ore(p.periodo.totale.minuti), euro(p.periodo.totale.importo), String(inizioProgetti.get(p.d.progetto.id))] })),
    { celle: [`Dipendenti (${dati.dipendenti.length})`, 'Ore su progetti', 'Totale pagamento', ''], stile: 'totale' },
    ...dati.dipendenti.map((x) => ({ celle: [`${nomeDipendente(x)} (${x.dip.matricola})`, ore(x.periodo.totale.progetti), euro(x.periodo.totale.importoTotale), String(inizioDipendenti.get(x.dip.id))] })),
  ];
  const colonne: ColonnaPdf[] = [{ titolo: 'Voce', larghezza: 500 }, { titolo: 'Ore', larghezza: 100, allinea: 'dx' }, { titolo: 'Importo', larghezza: 120, allinea: 'dx' }, { titolo: 'Pagina', larghezza: 60, allinea: 'dx' }];
  for (let k = 0; k < pagineIndice; k++) {
    imp.pagina = imp.pagine[k].pagina;
    imp.y = ALTEZZA - MARGINE - 46;
    if (k === 0) {
      imp.scrivi(`Periodo: ${dati.periodo} (mesi interi). Stampata il ${quando} da ${stampatoDa}.`, MARGINE, imp.y - 8, { dim: 9, colore: GRIGIO, max: UTILE });
      imp.scrivi('Prima i progetti (riepilogo del periodo e timesheet di ogni mese), poi i dipendenti (ore e costo per progetto, timesheet e pagamenti ed estratto giorno per giorno di ogni mese).', MARGINE, imp.y - 20, { dim: 8, font: fi, colore: GRIGIO, max: UTILE });
      imp.y -= 30;
    }
    // L'impaginatore non deve aprire pagine nuove qui: ogni pagina d'indice ha al massimo RIGHE_INDICE righe.
    imp.tabella(colonne, righe.slice(k * RIGHE_INDICE, (k + 1) * RIGHE_INDICE), { dim: 8, alt: 13 });
  }
  imp.chiudi();
  return doc.save();
}
