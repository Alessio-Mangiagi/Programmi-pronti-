// "><(((º> sabusabu <º)))><"
/**
 * PDF delle metriche dei dipendenti (14/12/2026, risposte 1a 2b 3a 4c: «il pdf da stampare per ognuno di loro con una
 * metrica o tabella per pagina»). Dati da servizi/metriche-dipendenti.ts; il disegno usa l'Impaginatore della stampa
 * riassuntiva (servizi/stampa-riassuntiva-pdf.ts: A4 orizzontale, testata, «Pagina X di N», tabelle che continuano
 * nella pagina dopo con l'intestazione ripetuta), con pdf-lib: gira uguale in sede e su Vercel.
 *
 * Ordine delle pagine:
 * 1. indice: ogni dipendente con ore, importo e pagina;
 * 2. solo dalla pagina del progetto: totale per anno del progetto, una riga per dipendente (costo e ore di ogni anno);
 * 3. per ogni dipendente, sempre da una pagina nuova, una tabella per pagina:
 *    a. totale per anno (dal 2020, anni senza dati a 0): righe del progetto (se c'è), compensi, assenze retribuite,
 *       pagamento, progressivo, ore su progetti, costo medio orario;
 *    b. ore e costo per progetto, anno per anno (il progetto della pagina in grassetto);
 *    c. mese per mese (anno scelto o mesi del periodo): costo per progetto, assenze, pagamento, ore e quadratura;
 *    d. presenze e assenze, anno per anno: ore da contratto, ore su progetti, quadratura, copertura del contratto,
 *       ferie e permessi, malattia, infortunio.
 * Gli zeri si scrivono (risposta 3a: anni in fila, quelli senza dati a 0); le quote senza un totale restano «—».
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formattaData } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { formattaOre } from '../../comune/orari';
import { descriviOrario, orarioSettimana } from '../../comune/orario-contratto';
import { meseLeggibile } from '../../comune/paghe';
import type { RiepilogoPeriodi } from '../../comune/timesheet';
import type { RiepilogoProgetto } from '../../comune/timesheet-progetto';
import { nomeMetriche, pagineIndice, type DatiMetriche, type MetricheDipendente } from './metriche-dipendenti';
import { ALTEZZA, BLU, GRIGIO, Impaginatore, MARGINE, ROSSO, UTILE, type ColonnaPdf, type RigaPdf } from './stampa-riassuntiva-pdf';

// ── Formati ─────────────────────────────────────────────────────────────────────────────

/** Euro senza simbolo per le celle strette, con lo zero scritto («0,00») e il punto delle migliaia sempre. */
const NUMERO = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const eur = (cent: number) => NUMERO.format(Math.round(cent) / 100);
/** Costo medio orario: senza ore 0,00 (come le colonne a 0 della pagina), non la cella vuota. */
const medio = (cent: number | null) => eur(cent ?? 0);
/** Quota in percento con un decimale; senza un totale «—» (0 su 0 non è una quota). */
const pct = (parte: number, totale: number) => (totale > 0 ? `${((parte / totale) * 100).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : '—');
const somma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
/** Tinta delle colonne degli anni dispari nelle tabelle a coppie (costo | ore): l'occhio segue l'anno. */
const TINTA = rgb(0.965, 0.973, 0.984);
const TITOLO_PROGETTI = 'Ore e costo per progetto, anno per anno';

/** Minuti e importi della riga del progetto `progettoId` in un riepilogo del dipendente (zeri se non ci ha lavorato). */
function vocePr(r: RiepilogoPeriodi, progettoId: number) {
  const v = r.voci.find((x) => x.chiave === `P:${progettoId}`);
  const n = r.periodi.length;
  return { minuti: v?.minuti ?? Array<number>(n).fill(0), importi: v?.importi ?? Array<number>(n).fill(0) };
}

/** Intestazione «mese»: nome breve sotto, anno sopra («nov» / «2026»). */
const colonnaMese = (mese: string, larghezza: number): ColonnaPdf => ({ titolo: meseLeggibile(mese).slice(0, 3), sopra: mese.slice(0, 4), larghezza, allinea: 'dx' });

/** Colonne a coppie per gli anni (Costo | Ore), più la coppia del totale. */
function colonneCoppie(prima: ColonnaPdf, anni: string[]): ColonnaPdf[] {
  const w = (UTILE - prima.larghezza) / ((anni.length + 1) * 2);
  return [
    prima,
    ...anni.flatMap((a, i) => {
      const sfondo = i % 2 ? TINTA : null;
      return [
        { titolo: 'Costo', sopra: a, larghezza: w, allinea: 'dx' as const, sfondo },
        { titolo: 'Ore', sopra: a, larghezza: w, allinea: 'dx' as const, sfondo },
      ];
    }),
    { titolo: 'Costo', sopra: 'Totale', larghezza: w, allinea: 'dx' },
    { titolo: 'Ore', sopra: 'Totale', larghezza: w, allinea: 'dx' },
  ];
}
/** Celle a coppie: per ogni periodo costo e ore, poi i totali. */
const coppie = (importi: number[], minuti: number[]) => [...importi.flatMap((c, i) => [eur(c), formattaOre(minuti[i])]), eur(somma(importi)), formattaOre(somma(minuti))];

// ── Pagine ──────────────────────────────────────────────────────────────────────────────

/** Dati del contratto nel sottotitolo: «8 ore al giorno · assunto il 01/03/2024 · cessato il …». */
function contratto(x: MetricheDipendente) {
  const orario = descriviOrario(orarioSettimana({ oreSettimanali: x.dip.oreSettimanali, oreGiorni: x.dip.oreGiorni }));
  return [`${x.dip.oreSettimanali} ore settimanali${orario ? ` (${orario})` : ''}`, `assunto il ${formattaData(x.dip.dataAssunzione)}`, x.dip.dataCessazione ? `cessato il ${formattaData(x.dip.dataCessazione)}` : null].filter(Boolean).join(' · ');
}

/** Totale per anno del progetto: una riga per dipendente, costo e ore di ogni anno (la sezione in cima alla pagina). */
function paginaProgetto(imp: Impaginatore, pr: NonNullable<DatiMetriche['progetto']>) {
  const p = pr.p;
  const a = pr.anni;
  const anni = a.periodi.map((x) => x.periodo);
  imp.nuova(`Progetto ${p.codice}`, `${p.codice} · ${p.nome}`, `Totale per anno, dal ${anni[0]} al ${anni[anni.length - 1]}${p.cliente ? ` · ${p.cliente}` : ''} · progetto dal ${formattaData(p.dataInizio)}${p.dataFine ? ` al ${formattaData(p.dataFine)}` : ''}`);
  imp.indicatori([
    ['Costo fino a oggi', formattaEuro(a.totale.importo), BLU],
    ['Ore fino a oggi', `${formattaOre(a.totale.minuti)} h`],
    ['Dipendenti con ore', String(a.voci.length)],
    ['Costo medio orario', a.totale.costoMedioOrarioCent != null ? `${formattaEuro(a.totale.costoMedioOrarioCent)}/h` : '—'],
    [
      'Preventivo usato',
      p.preventivoManodoperaCent ? `${pct(a.totale.importo, p.preventivoManodoperaCent)} di ${formattaEuro(p.preventivoManodoperaCent)}` : 'nessun preventivo',
      p.preventivoManodoperaCent && a.totale.importo > p.preventivoManodoperaCent ? ROSSO : undefined,
    ],
  ]);
  imp.sottotitolo('Totale per anno del progetto', 'costo (€) e ore di ogni dipendente, anni in fila dal 2020: quelli senza ore segnano 0');
  imp.tabella(colonneCoppie({ titolo: 'Dipendente', larghezza: 160 }, anni), [
    ...a.voci.map((v) => ({ celle: [`${v.descrizione} (${v.codice})`, ...coppie(v.importi, v.minuti)] })),
    { celle: ['Totale del progetto', ...coppie(a.periodi.map((x) => x.importo), a.periodi.map((x) => x.minuti))], stile: 'totale' },
    {
      celle: ['Costo medio orario (€/h)', ...a.periodi.flatMap((x) => [medio(x.costoMedioOrarioCent), '']), medio(a.totale.costoMedioOrarioCent), ''],
    },
    { celle: ['Dipendenti con ore', ...a.periodi.flatMap((x) => ['', String(x.dipendenti)]), '', String(a.voci.length)] },
  ]);
}

/** Righe del progetto in testa alle tabelle per periodo del dipendente (solo dalla pagina del progetto). */
function righeProgetto(r: RiepilogoPeriodi, pr: RiepilogoProgetto, codice: string, progettoId: number): RigaPdf[] {
  const v = vocePr(r, progettoId);
  return [
    { celle: [`Ore sul progetto ${codice}`, ...v.minuti.map(formattaOre), formattaOre(somma(v.minuti))], stile: 'titolo' },
    { celle: [`Costo sul progetto ${codice} (€)`, ...v.importi.map(eur), eur(somma(v.importi))], stile: 'titolo' },
    { celle: ['Quota del costo del progetto', ...v.importi.map((x, i) => pct(x, pr.periodi[i].importo)), pct(somma(v.importi), pr.totale.importo)] },
    { celle: ['Quota delle sue ore su progetti', ...v.minuti.map((x, i) => pct(x, r.periodi[i].progetti)), pct(somma(v.minuti), r.totale.progetti)] },
  ];
}

/** Progressivo: vuoto nei periodi dopo oggi (i mesi che devono ancora venire ripeterebbero lo stesso numero). */
const progressivo = (r: RiepilogoPeriodi, oggi: string) => r.periodi.map((p) => (p.periodo > oggi.slice(0, p.periodo.length) ? '' : eur(p.progressivo)));

/** a. Totale per anno del dipendente. */
function paginaAnni(imp: Impaginatore, x: MetricheDipendente, dati: DatiMetriche) {
  const r = x.anni;
  const anni = r.periodi.map((p) => p.periodo);
  const pr = dati.progetto;
  imp.nuova(`Dipendente ${nomeMetriche(x.dip)}`, `${nomeMetriche(x.dip)} (${x.dip.matricola})`, `Totale per anno, dal ${anni[0]} al ${anni[anni.length - 1]}${pr ? ` · progetto ${pr.p.codice}` : ''} · ${contratto(x)}`);
  const v = pr ? vocePr(r, pr.p.id) : null;
  imp.indicatori(
    pr && v
      ? [
          ['Ore sul progetto', `${formattaOre(somma(v.minuti))} h`],
          ['Costo sul progetto', formattaEuro(somma(v.importi)), BLU],
          ['Quota del costo del progetto', pct(somma(v.importi), pr.anni.totale.importo)],
          ['Totale pagamento', formattaEuro(r.totale.importoTotale)],
          ['Anni con dati', String(r.periodi.filter((p) => p.conDati).length)],
        ]
      : [
          ['Totale pagamento', formattaEuro(r.totale.importoTotale), BLU],
          ['Compenso su progetti', formattaEuro(r.totale.importoProgetti)],
          ['Ore su progetti', `${formattaOre(r.totale.progetti)} h`],
          ['Costo medio orario', r.totale.costoMedioOrarioCent != null ? `${formattaEuro(r.totale.costoMedioOrarioCent)}/h` : '—'],
          ['Anni con dati', String(r.periodi.filter((p) => p.conDati).length)],
        ],
  );
  imp.sottotitolo('Totale per anno', 'anni in fila dal 2020: quelli senza dati segnano 0');
  const w = Math.min(70, (UTILE - 190 - 70) / anni.length);
  imp.tabella(
    [{ titolo: 'Voce', larghezza: 190 }, ...anni.map((a) => ({ titolo: a, larghezza: w, allinea: 'dx' as const })), { titolo: 'Totale', larghezza: 70, allinea: 'dx' }],
    [
      ...(pr ? righeProgetto(r, pr.anni, pr.p.codice, pr.p.id) : []),
      { celle: ['Compenso su progetti (€)', ...r.periodi.map((p) => eur(p.importoProgetti)), eur(r.totale.importoProgetti)] },
      { celle: ['Assenze retribuite (€)', ...r.periodi.map((p) => eur(p.importoAssenze)), eur(r.totale.importoAssenze)] },
      { celle: ['Totale pagamento (€)', ...r.periodi.map((p) => eur(p.importoTotale)), eur(r.totale.importoTotale)], stile: 'totale' },
      { celle: ['Progressivo cumulato (€)', ...progressivo(r, dati.oggi), ''] },
      { celle: ['Ore su progetti', ...r.periodi.map((p) => formattaOre(p.progetti)), formattaOre(r.totale.progetti)] },
      { celle: ['Costo medio orario progetti (€/h)', ...r.periodi.map((p) => medio(p.costoMedioOrarioCent)), medio(r.totale.costoMedioOrarioCent)] },
    ],
    { dim: 7.5, alt: 13 },
  );
}

/** b. Ore e costo per progetto, anno per anno (il progetto della pagina in grassetto). */
function paginaProgetti(imp: Impaginatore, x: MetricheDipendente, dati: DatiMetriche) {
  const r = x.anni;
  const anni = r.periodi.map((p) => p.periodo);
  const progetti = r.voci.filter((v) => v.voce === 'PROGETTO');
  imp.nuova(`Dipendente ${nomeMetriche(x.dip)}`, `${nomeMetriche(x.dip)} (${x.dip.matricola})`, `${TITOLO_PROGETTI}, dal ${anni[0]} al ${anni[anni.length - 1]}`);
  const piuOre = [...progetti].sort((a, b) => b.totaleMinuti - a.totaleMinuti)[0];
  imp.indicatori([
    ['Progetti lavorati', String(progetti.length)],
    ['Ore su progetti', `${formattaOre(r.totale.progetti)} h`],
    ['Compenso su progetti', formattaEuro(r.totale.importoProgetti), BLU],
    ['Progetto con più ore', piuOre ? `${piuOre.codice} · ${formattaOre(piuOre.totaleMinuti)} h` : '—'],
  ]);
  imp.sottotitolo(TITOLO_PROGETTI, dati.progetto ? `in grassetto il progetto ${dati.progetto.p.codice}` : 'tutti i progetti del dipendente');
  imp.tabella(
    colonneCoppie({ titolo: 'Progetto', larghezza: 170 }, anni),
    [
      ...progetti.map((v) => ({ celle: [`${v.codice} · ${v.descrizione}`, ...coppie(v.importi, v.minuti)], stile: dati.progetto && v.chiave === `P:${dati.progetto.p.id}` ? ('titolo' as const) : undefined })),
      { celle: ['Totale progetti', ...coppie(r.periodi.map((p) => p.importoProgetti), r.periodi.map((p) => p.progetti))], stile: 'totale' },
    ],
    { dim: 7, alt: 12.5 },
  );
  if (!progetti.length) imp.nota('Nessuna ora su progetti dal 2020 a oggi.');
}

/** c. Mese per mese: anno scelto (progetto) o mesi del periodo (Esporta). */
function paginaMesi(imp: Impaginatore, x: MetricheDipendente, dati: DatiMetriche) {
  const r = x.mesi;
  const pr = dati.progetto;
  imp.nuova(`Dipendente ${nomeMetriche(x.dip)}`, `${nomeMetriche(x.dip)} (${x.dip.matricola})`, `Mese per mese · ${dati.periodoMesi}${pr ? ` · progetto ${pr.p.codice}` : ''}`);
  const t = r.totale;
  imp.indicatori([
    ['Totale pagamento', formattaEuro(t.importoTotale), BLU],
    ['Ore da contratto', `${formattaOre(t.presenze)} h`],
    ['Ore su progetti', `${formattaOre(t.progetti)} h`],
    ['Quadratura', `${formattaOre(t.quadratura)} h`, t.quadratura < 0 ? ROSSO : undefined],
    ['Ore di assenza', `${formattaOre(t.assenze)} h`],
  ]);
  imp.sottotitolo(`Mese per mese · ${dati.periodoMesi}`, 'importi in euro, ore in ore:minuti; quadratura = ore da contratto meno ore su progetti');
  const w = (UTILE - 180 - 64) / r.periodi.length;
  const progetti = r.voci.filter((v) => v.voce === 'PROGETTO');
  const assenze = r.voci.filter((v) => v.voce !== 'PROGETTO');
  imp.tabella(
    [{ titolo: 'Voce', larghezza: 180 }, ...r.periodi.map((p) => colonnaMese(p.periodo, w)), { titolo: 'Totale', larghezza: 64, allinea: 'dx' }],
    [
      ...(pr ? righeProgetto(r, pr.mesi, pr.p.codice, pr.p.id).slice(0, 3) : []),
      ...progetti.map((v) => ({ celle: [`${v.codice} · ${v.descrizione} (€)`, ...v.importi.map(eur), eur(v.totaleImporto)] })),
      { celle: ['Subtotale compensi su progetti (€)', ...r.periodi.map((p) => eur(p.importoProgetti)), eur(t.importoProgetti)], stile: 'totale' },
      ...assenze.map((v) => ({ celle: [`${v.codice} · ${v.descrizione} (€)`, ...v.importi.map(eur), eur(v.totaleImporto)] })),
      { celle: ['Totale pagamento (€)', ...r.periodi.map((p) => eur(p.importoTotale)), eur(t.importoTotale)], stile: 'totale' },
      { celle: ['Progressivo cumulato (€)', ...progressivo(r, dati.oggi), ''] },
      { celle: ['Ore da contratto (meno assenze)', ...r.periodi.map((p) => formattaOre(p.presenze)), formattaOre(t.presenze)] },
      { celle: ['Ore su progetti', ...r.periodi.map((p) => formattaOre(p.progetti)), formattaOre(t.progetti)] },
      {
        celle: ['Quadratura (contratto − progetti)', ...r.periodi.map((p) => formattaOre(p.quadratura)), formattaOre(t.quadratura)],
        colore: [null, ...r.periodi.map((p) => (p.quadratura < 0 ? ROSSO : null)), t.quadratura < 0 ? ROSSO : null],
      },
      { celle: ['Ore di assenza', ...r.periodi.map((p) => formattaOre(p.assenze)), formattaOre(t.assenze)] },
      { celle: ['Costo medio orario progetti (€/h)', ...r.periodi.map((p) => medio(p.costoMedioOrarioCent)), medio(t.costoMedioOrarioCent)] },
    ],
    { dim: 7, alt: 12 },
  );
}

/** d. Presenze e assenze, anno per anno. */
function paginaPresenze(imp: Impaginatore, x: MetricheDipendente) {
  const r = x.anni;
  const anni = r.periodi.map((p) => p.periodo);
  const t = r.totale;
  imp.nuova(`Dipendente ${nomeMetriche(x.dip)}`, `${nomeMetriche(x.dip)} (${x.dip.matricola})`, `Presenze e assenze, anno per anno, dal ${anni[0]} al ${anni[anni.length - 1]} · ${contratto(x)}`);
  imp.indicatori([
    ['Ore da contratto', `${formattaOre(t.presenze)} h`],
    ['Ore su progetti', `${formattaOre(t.progetti)} h`],
    ['Quadratura', `${formattaOre(t.quadratura)} h`, t.quadratura < 0 ? ROSSO : undefined],
    ['Copertura del contratto', pct(t.progetti, t.presenze)],
    ['Ore di assenza', `${formattaOre(t.assenze)} h`],
  ]);
  imp.sottotitolo('Presenze e assenze, anno per anno', 'ore da contratto = ore dei giorni lavorativi meno le assenze; copertura = ore su progetti / ore da contratto');
  const w = Math.min(70, (UTILE - 190 - 70) / anni.length);
  const assenze = r.voci.filter((v) => v.voce !== 'PROGETTO');
  imp.tabella(
    [{ titolo: 'Voce', larghezza: 190 }, ...anni.map((a) => ({ titolo: a, larghezza: w, allinea: 'dx' as const })), { titolo: 'Totale', larghezza: 70, allinea: 'dx' }],
    [
      { celle: ['Ore da contratto (meno assenze)', ...r.periodi.map((p) => formattaOre(p.presenze)), formattaOre(t.presenze)] },
      { celle: ['Ore su progetti', ...r.periodi.map((p) => formattaOre(p.progetti)), formattaOre(t.progetti)] },
      {
        celle: ['Quadratura (contratto − progetti)', ...r.periodi.map((p) => formattaOre(p.quadratura)), formattaOre(t.quadratura)],
        colore: [null, ...r.periodi.map((p) => (p.quadratura < 0 ? ROSSO : null)), t.quadratura < 0 ? ROSSO : null],
      },
      { celle: ['Copertura del contratto', ...r.periodi.map((p) => pct(p.progetti, p.presenze)), pct(t.progetti, t.presenze)], stile: 'totale' },
      ...assenze.map((v) => ({ celle: [`${v.codice} · ${v.descrizione} (ore)`, ...v.minuti.map(formattaOre), formattaOre(v.totaleMinuti)] })),
      { celle: ['Totale ore di assenza', ...r.periodi.map((p) => formattaOre(p.assenze)), formattaOre(t.assenze)], stile: 'totale' },
    ],
    { dim: 7.5, alt: 13 },
  );
}

// ── Documento ───────────────────────────────────────────────────────────────────────────

/** Righe dell'indice che stanno in una pagina: come pagineIndice di metriche-dipendenti.ts. */
const RIGHE_INDICE = 32;

/**
 * Il PDF completo. `stampatoDa`: nome utente di chi lo scarica (testata e indice); `adesso`: data e ora della stampa
 * (da fuori per i test).
 */
export async function creaPdfMetriche(dati: DatiMetriche, stampatoDa: string, adesso = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const [f, fb, fi] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold), doc.embedFont(StandardFonts.HelveticaOblique)]);
  const quando = `${adesso.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' })} alle ${adesso.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })}`;
  const pr = dati.progetto;
  const cosa = pr ? `Metriche dei dipendenti sul progetto ${pr.p.codice}` : 'Metriche dei dipendenti';
  doc.setTitle(`Copilota - ${cosa.toLowerCase()} (${dati.periodoMesi})`);
  doc.setAuthor(stampatoDa);
  doc.setCreator('Copilota');
  doc.setProducer('Copilota (pdf-lib)');
  doc.setLanguage('it-IT');
  const imp = new Impaginatore(doc, f, fb, fi, `${cosa} · mese per mese ${dati.periodoMesi} · stampate il ${quando} da ${stampatoDa}`);

  // Pagine dell'indice tenute da parte all'inizio: si scrivono alla fine, quando si conoscono le pagine.
  const nIndice = pagineIndice(dati.dipendenti.length);
  for (let k = 0; k < nIndice; k++) imp.nuova('Indice', cosa, undefined, k > 0);

  let paginaPr = 0;
  if (pr) {
    paginaPr = imp.pagine.length + 1;
    paginaProgetto(imp, pr);
  }
  const inizio = new Map<number, number>();
  for (const x of dati.dipendenti) {
    inizio.set(x.dip.id, imp.pagine.length + 1);
    paginaAnni(imp, x, dati);
    paginaProgetti(imp, x, dati);
    paginaMesi(imp, x, dati);
    paginaPresenze(imp, x);
  }

  // Indice: nel progetto ore e costo sul progetto, da Esporta ore su progetti e pagamento di tutti gli anni.
  const righe: RigaPdf[] = [
    ...(pr ? [{ celle: [`Totale per anno del progetto ${pr.p.codice} · ${pr.p.nome}`, formattaOre(pr.anni.totale.minuti), formattaEuro(pr.anni.totale.importo), String(paginaPr)], stile: 'totale' as const }] : []),
    { celle: [`Dipendenti (${dati.dipendenti.length})`, pr ? 'Ore sul progetto' : 'Ore su progetti', pr ? 'Costo sul progetto' : 'Totale pagamento', ''], stile: 'totale' },
    ...dati.dipendenti.map((x) => {
      const v = pr ? vocePr(x.anni, pr.p.id) : null;
      return {
        celle: [
          `${nomeMetriche(x.dip)} (${x.dip.matricola})`,
          formattaOre(v ? somma(v.minuti) : x.anni.totale.progetti),
          formattaEuro(Math.round(v ? somma(v.importi) : x.anni.totale.importoTotale)),
          String(inizio.get(x.dip.id)),
        ],
      };
    }),
  ];
  const colonne: ColonnaPdf[] = [{ titolo: 'Voce', larghezza: 500 }, { titolo: 'Ore', larghezza: 100, allinea: 'dx' }, { titolo: 'Importo', larghezza: 120, allinea: 'dx' }, { titolo: 'Pagina', larghezza: 60, allinea: 'dx' }];
  for (let k = 0; k < nIndice; k++) {
    imp.pagina = imp.pagine[k].pagina;
    imp.y = ALTEZZA - MARGINE - 46;
    if (k === 0) {
      const anni = dati.dipendenti[0]?.anni.periodi.map((p) => p.periodo) ?? [];
      imp.scrivi(`Totale per anno dal ${anni[0]} al ${anni[anni.length - 1]} (anni senza dati a 0), mese per mese ${dati.periodoMesi}. Stampate il ${quando} da ${stampatoDa}.`, MARGINE, imp.y - 8, { dim: 9, colore: GRIGIO, max: UTILE });
      imp.scrivi(
        `Per ogni dipendente quattro pagine, una tabella per pagina: totale per anno, ore e costo per progetto, mese per mese, presenze e assenze.${pr ? ' Ore e importi qui sotto: tutti gli anni, sul progetto.' : ' Ore e importi qui sotto: tutti gli anni.'}`,
        MARGINE,
        imp.y - 20,
        { dim: 8, font: fi, colore: GRIGIO, max: UTILE },
      );
      imp.y -= 30;
    }
    // L'impaginatore non deve aprire pagine nuove qui: ogni pagina d'indice ha al massimo RIGHE_INDICE righe.
    imp.tabella(colonne, righe.slice(k * RIGHE_INDICE, (k + 1) * RIGHE_INDICE), { dim: 8, alt: 13 });
  }
  imp.chiudi();
  return doc.save();
}
