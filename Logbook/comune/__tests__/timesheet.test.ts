// "><(((º> sabusabu <º)))><"
/**
 * Calcolo del timesheet (comune/timesheet.ts, 12/12/2026). Il caso principale rifà l'esempio del foglio Excel
 * dell'utente: dicembre 2026, PRJ-01 34 h a 45 €, PRJ-02 25 h a 40 €, PRJ-03 5 h a 35 €, un giorno di ferie (8 h)
 * a 20 € → 2.705 € sui progetti, 160 € di assenze, 2.865 € in tutto. Qui le ore vengono da fasce di Copilota, le
 * tariffe dai periodi per progetto e le ferie dal costo lordo del mese.
 * Dal 12/12/2026 sera la riga PRES sono le ore giornaliere da contratto meno le assenze (non più il cartellino):
 * 21 giorni lavorativi (8 e 25 festivi) meno il 14 di ferie = 20 × 8 h = 160 h, di cui 64 sui progetti.
 */
import { describe, expect, it } from 'vitest';
import {
  chiudiMese,
  costruisciAnni,
  costruisciAnno,
  costruisciMese,
  erroriGiorniMeseAMano,
  giorniOreEFerie,
  incongruenzaOreFerie,
  MESSAGGIO_ORE_E_FERIE,
  minutiDaTestoOre,
  minutiDelGiorno,
  rigaConMinuti,
  primoAnno,
  scegliPeriodi,
  quotaDelMese,
  schemaMeseStorico,
  schemaTariffe,
  tariffaDelMese,
  type DatiTimesheet,
  type RigaStorico,
} from '../timesheet';

const h = (ore: number) => ore * 60;

/** Dati di base: 40 ore settimanali, costo lordo 20 €/h da gennaio 2026, tre progetti con tariffa. */
function datiEsempio(): DatiTimesheet {
  const fasce: DatiTimesheet['fasce'] = [];
  const ore = (data: string, progettoId: number, n: number) => fasce.push({ data, progettoId, minuti: h(n) });
  // PRJ-01: 5+8+8+8+5 = 34
  ore('2026-12-01', 1, 5);
  ore('2026-12-02', 1, 8);
  ore('2026-12-03', 1, 8);
  ore('2026-12-04', 1, 8);
  ore('2026-12-07', 1, 5);
  // PRJ-02: 3+8+8+6 = 25
  ore('2026-12-01', 2, 3);
  ore('2026-12-09', 2, 8);
  ore('2026-12-10', 2, 8);
  ore('2026-12-11', 2, 6);
  // PRJ-03: 3+2 = 5
  ore('2026-12-07', 3, 3);
  ore('2026-12-11', 3, 2);
  const presenze = new Map(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-09', '2026-12-10', '2026-12-11'].map((d) => [d, h(8)]));
  return {
    oggi: '2026-12-12',
    dipendente: { oreSettimanali: 40, dataAssunzione: '2024-01-01', dataCessazione: null },
    paghe: [{ dalMese: '2026-01', alMese: null, lordoCent: 2000, nettoCent: null }],
    tariffe: [
      { progettoId: 1, dalMese: '2026-01', alMese: null, tariffaCent: 4500 },
      { progettoId: 2, dalMese: '2026-01', alMese: null, tariffaCent: 4000 },
      { progettoId: 3, dalMese: '2026-01', alMese: null, tariffaCent: 3500 },
    ],
    progetti: new Map(
      [
        { id: 1, codice: 'PRJ-01', nome: 'Progetto Alpha' },
        { id: 2, codice: 'PRJ-02', nome: 'Progetto Beta' },
        { id: 3, codice: 'PRJ-03', nome: 'Progetto Gamma' },
        { id: 4, codice: 'PRJ-04', nome: 'Attività interne' },
        { id: 5, codice: 'PRJ-05', nome: 'Chiuso da anni' },
      ].map((p) => [p.id, { ...p, dataInizio: '2024-01-01', dataFine: p.id === 5 ? '2025-06-30' : null }]),
    ),
    assegnati: [1, 2, 3, 4, 5],
    fasce,
    assenze: [{ tipo: 'FERIE', dataInizio: '2026-12-14', dataFine: '2026-12-14', minutiPermesso: null }],
    festivita: new Map([['2026-12-08', 'Immacolata Concezione'], ['2026-12-25', 'Natale'], ['2026-12-26', 'Santo Stefano']]),
    presenze,
    storico: new Map(),
  };
}

describe('costruisciMese: l\'esempio del foglio dell\'utente', () => {
  const m = costruisciMese(datiEsempio(), '2026-12');

  it('ore, quadratura e importi come nel foglio Excel', () => {
    expect(m.origine).toBe('copilota');
    // PRES = ore da contratto dei giorni lavorativi meno le ferie del 14: restano da allocare i giorni senza ore
    expect(m.totali.presenze).toBe(h(160));
    expect(m.totali.progetti).toBe(h(64));
    expect(m.totali.quadratura).toBe(h(96));
    expect(m.orario).toEqual([h(8), h(8), h(8), h(8), h(8)]);
    expect(m.pagaCent).toBe(2000);
    expect(m.totali.assenze).toBe(h(8));
    expect(m.totali.generale).toBe(h(72));
    expect(m.totali.importoProgetti).toBe(270500);
    expect(m.totali.importoAssenze).toBe(16000);
    expect(m.totali.importoTotale).toBe(286500);
    expect(m.totali.importiIncompleti).toBe(false);
  });

  it('una riga per progetto con la sua tariffa; gli assegnati senza ore compaiono, quelli chiusi prima del mese no', () => {
    expect(m.progetti.map((r) => [r.codice, r.totaleMinuti / 60, r.tariffaCent, r.importoCent])).toEqual([
      ['PRJ-01', 34, 4500, 153000],
      ['PRJ-02', 25, 4000, 100000],
      ['PRJ-03', 5, 3500, 17500],
      ['PRJ-04', 0, 2000, 0],
    ]);
    expect(m.progetti[0].origineTariffa).toBe('progetto');
    // PRJ-04 non ha tariffa propria: costo lordo del mese
    expect(m.progetti[3].origineTariffa).toBe('paga');
  });

  it('assenze: ferie al costo lordo, ore del contratto del giorno', () => {
    expect(m.assenze.map((r) => [r.codice, r.totaleMinuti, r.tariffaCent, r.importoCent])).toEqual([
      ['ASS-01', h(8), 2000, 16000],
      ['ASS-02', 0, 2000, 0],
      ['ASS-03', 0, 2000, 0], // infortunio, riga a sé dal 12/12/2026 sera
    ]);
  });

  it('colonne da lunedì a venerdì, festività segnate, progressivo che finisce sul totale', () => {
    expect(m.giorni).toHaveLength(23);
    expect(m.giorni.some((g) => g.data === '2026-12-05')).toBe(false);
    expect(m.giorni.find((g) => g.data === '2026-12-08')).toMatchObject({ festivita: 'Immacolata Concezione', lavorativo: false });
    expect(m.perGiorno['2026-12-01']).toMatchObject({ presenze: h(8), progetti: h(8), quadratura: 0, importo: 5 * 4500 + 3 * 4000 });
    const ultimo = m.giorni[m.giorni.length - 1].data;
    expect(Math.round(m.perGiorno[ultimo].progressivo)).toBe(286500);
  });

  it('% sul totale del mese (14/12/2026): quota di ogni giorno, vuota senza importo, in tutto 100', () => {
    // 1 dicembre: 5 h a 45 € + 3 h a 40 € = 345 € su 2.865 € → 12,04%
    expect(quotaDelMese(m.perGiorno['2026-12-01'].importo, m.totali.importoTotale)).toBeCloseTo((34500 / 286500) * 100, 6);
    // festivo dell'8 senza ore: cella vuota
    expect(quotaDelMese(m.perGiorno['2026-12-08'].importo, m.totali.importoTotale)).toBeNull();
    const somma = m.giorni.reduce((s, g) => s + (quotaDelMese(m.perGiorno[g.data].importo, m.totali.importoTotale) ?? 0), 0);
    expect(somma).toBeCloseTo(100, 6);
    // mese senza importi (nessuna tariffa né paga): nessuna percentuale, niente divisioni per zero
    expect(quotaDelMese(0, 0)).toBeNull();
    expect(quotaDelMese(1000, 0)).toBeNull();
    // meno di mezzo centesimo: come la cella in euro, vuota
    expect(quotaDelMese(0.4, 286500)).toBeNull();
  });
});

describe('costruisciMese: casi', () => {
  it('PRES: ore da contratto del giorno meno le assenze; niente nei festivi e fuori rapporto; il cartellino non conta', () => {
    const dati = datiEsempio();
    dati.presenze.set('2026-12-02', h(9)); // cartellino scritto prima del 12/12/2026 sera: ignorato
    dati.assenze.push({ tipo: 'PERMESSO', dataInizio: '2026-12-15', dataFine: '2026-12-15', minutiPermesso: 90 });
    dati.dipendente.dataCessazione = '2026-12-29';
    const m = costruisciMese(dati, '2026-12');
    expect(m.presenze['2026-12-02']).toBe(h(8));
    expect(m.presenze['2026-12-08']).toBeUndefined(); // festivo
    expect(m.presenze['2026-12-14']).toBeUndefined(); // tutto di ferie
    expect(m.presenze['2026-12-15']).toBe(h(8) - 90); // permesso di un'ora e mezza
    expect(m.presenze['2026-12-30']).toBeUndefined(); // dopo la cessazione
    expect(m.perGiorno['2026-12-15'].quadratura).toBe(h(8) - 90);
    // 14/12/2026: contratto da 36 ore senza ripartizione scritta → automatica 8+7+7+7+7 (prima 7:12 ogni giorno)
    dati.dipendente.oreSettimanali = 36;
    const m36 = costruisciMese(dati, '2026-12');
    expect(m36.orario).toEqual([h(8), h(7), h(7), h(7), h(7)]);
    expect(m36.presenze['2026-12-07']).toBe(h(8)); // lunedì
    expect(m36.presenze['2026-12-02']).toBe(h(7)); // mercoledì
  });

  it('ripartizione scritta (30 = 5+5+6+7+7): PRES, ferie e massimo seguono il giorno della settimana', () => {
    const dati = datiEsempio();
    dati.dipendente.oreSettimanali = 30;
    dati.dipendente.oreGiorni = '5+5+6+7+7';
    // ferie di venerdì 04/12: valgono le 7 ore di quel venerdì
    dati.assenze.push({ tipo: 'FERIE', dataInizio: '2026-12-04', dataFine: '2026-12-04', minutiPermesso: null });
    const m = costruisciMese(dati, '2026-12');
    expect(m.orario).toEqual([h(5), h(5), h(6), h(7), h(7)]);
    expect(minutiDelGiorno(m, '2026-12-07')).toBe(h(5)); // lunedì
    expect(minutiDelGiorno(m, '2026-12-02')).toBe(h(6)); // mercoledì
    expect(minutiDelGiorno(m, '2026-12-05')).toBe(0); // sabato
    expect(m.presenze['2026-12-07']).toBe(h(5));
    expect(m.presenze['2026-12-02']).toBe(h(6));
    expect(m.presenze['2026-12-04']).toBeUndefined(); // tutto di ferie
    expect(m.assenze.find((r) => r.voce === 'FERIE_PERMESSI')!.minuti['2026-12-04']).toBe(h(7));
    // mese a mano: il massimo del giorno è quello del suo giorno della settimana (mercoledì 6, giovedì 7)
    const riga = (minuti: Record<string, number>): RigaStorico => ({ voce: 'PROGETTO', progettoId: 1, codice: 'PRJ-01', descrizione: '', tariffaCent: null, minuti });
    const errori = erroriGiorniMeseAMano(dati, [riga({ '2026-12-02': h(7), '2026-12-03': h(7) })], null);
    expect(errori.map((e) => e.data)).toEqual(['2026-12-02']);
    expect(errori[0].messaggio).toMatch(/al massimo a 6:00 ore/);
  });

  it('chiudiMese e rigaConMinuti: lo stesso calcolo rifatto con ore non salvate (la griglia dal vivo)', () => {
    const m = costruisciMese(datiEsempio(), '2026-12');
    // con le stesse righe torna lo stesso mese
    expect(chiudiMese(m, m.progetti, m.assenze)).toEqual(m);
    // un'ora in più su PRJ-01 il 01/12 (6 invece di 5): +45 € sul giorno, sul progressivo e sul mese, quadratura −1
    const prj1 = m.progetti[0];
    const vivo = chiudiMese(m, [rigaConMinuti(prj1, { ...prj1.minuti, '2026-12-01': h(6) }), ...m.progetti.slice(1)], m.assenze);
    expect(vivo.progetti[0]).toMatchObject({ totaleMinuti: h(35), importoCent: 35 * 4500 });
    expect(vivo.perGiorno['2026-12-01']).toMatchObject({ progetti: h(9), quadratura: -h(1), importo: 6 * 4500 + 3 * 4000 });
    expect(vivo.totali.importoTotale).toBe(286500 + 4500);
    expect(Math.round(vivo.perGiorno['2026-12-31'].progressivo)).toBe(286500 + 4500);
    // uno zero toglie il giorno dalla riga
    expect(rigaConMinuti(prj1, { ...prj1.minuti, '2026-12-01': 0 }).minuti['2026-12-01']).toBeUndefined();
  });

  it('senza tariffa né paga l\'importo resta vuoto e il mese lo segnala', () => {
    const dati = datiEsempio();
    dati.paghe = [];
    dati.tariffe = dati.tariffe.filter((t) => t.progettoId !== 3);
    const m = costruisciMese(dati, '2026-12');
    expect(m.progetti.find((r) => r.codice === 'PRJ-03')).toMatchObject({ tariffaCent: null, origineTariffa: null, importoCent: null });
    expect(m.totali.importiIncompleti).toBe(true);
    expect(m.totali.importoProgetti).toBe(270500 - 17500);
  });

  it('tariffa per periodi: un aumento da dicembre non cambia novembre', () => {
    const dati = datiEsempio();
    dati.tariffe = [
      { progettoId: 1, dalMese: '2026-01', alMese: '2026-11', tariffaCent: 4000 },
      { progettoId: 1, dalMese: '2026-12', alMese: null, tariffaCent: 4500 },
    ];
    expect(tariffaDelMese(dati.tariffe, 1, '2026-11')?.tariffaCent).toBe(4000);
    expect(tariffaDelMese(dati.tariffe, 1, '2026-12')?.tariffaCent).toBe(4500);
    expect(tariffaDelMese(dati.tariffe, 2, '2026-12')).toBeNull();
  });

  it('un sabato con ore (di prima del Giorno 16) diventa una colonna, così i totali sono la somma della griglia', () => {
    const dati = datiEsempio();
    dati.fasce.push({ data: '2026-12-05', progettoId: 1, minuti: h(2) });
    const m = costruisciMese(dati, '2026-12');
    expect(m.giorni.some((g) => g.data === '2026-12-05')).toBe(true);
    expect(m.totali.progetti).toBe(h(66));
  });

  it('permesso: vale la sua durata; malattia nei giorni lavorativi, non nel festivo', () => {
    const dati = datiEsempio();
    dati.assenze.push({ tipo: 'PERMESSO', dataInizio: '2026-12-15', dataFine: '2026-12-15', minutiPermesso: 90 });
    dati.assenze.push({ tipo: 'MALATTIA', dataInizio: '2026-12-07', dataFine: '2026-12-09', minutiPermesso: null });
    const m = costruisciMese(dati, '2026-12');
    expect(m.assenze[0].totaleMinuti).toBe(h(8) + 90);
    // 7 e 9 sì, l'8 è festivo
    expect(m.assenze[1].minuti).toEqual({ '2026-12-07': h(8), '2026-12-09': h(8) });
  });

  it('mese inserito a mano: valgono le sue righe, non le ore di Copilota', () => {
    const dati = datiEsempio();
    dati.storico.set('2026-12', [
      { voce: 'PROGETTO', progettoId: 1, codice: '', descrizione: '', tariffaCent: null, minuti: { '2026-12-01': h(4) } },
      { voce: 'PROGETTO', progettoId: null, codice: 'OLD-7', descrizione: 'Cantiere vecchio', tariffaCent: 3000, minuti: { '2026-12-02': h(2) } },
      { voce: 'FERIE_PERMESSI', progettoId: null, codice: '', descrizione: '', tariffaCent: 2500, minuti: { '2026-12-03': h(8) } },
    ]);
    const m = costruisciMese(dati, '2026-12');
    expect(m.origine).toBe('storico');
    expect(m.minutiCopilota).toBe(h(64));
    expect(m.progetti.map((r) => [r.chiave, r.codice, r.descrizione, r.totaleMinuti, r.tariffaCent, r.origineTariffa])).toEqual([
      ['S:OLD-7|cantiere vecchio', 'OLD-7', 'Cantiere vecchio', h(2), 3000, 'riga'],
      ['P:1', 'PRJ-01', 'Progetto Alpha', h(4), 4500, 'progetto'],
    ]);
    expect(m.assenze[0]).toMatchObject({ totaleMinuti: h(8), tariffaCent: 2500, importoCent: 20000 });
    expect(m.totali.importoTotale).toBe(4 * 4500 + 2 * 3000 + 8 * 2500);
  });
});

describe('anno e anni', () => {
  it('andamento: dodici mesi, voci con ore nell\'anno più le assenze, media sui mesi con un importo', () => {
    const dati = datiEsempio();
    dati.fasce.push({ data: '2026-11-10', progettoId: 4, minuti: h(10) });
    const a = costruisciAnno(dati, 2026);
    expect(a.periodi).toHaveLength(12);
    expect(a.periodi[11]).toMatchObject({ periodo: '2026-12', origine: 'copilota', importoTotale: 286500, costoMedioOrarioCent: Math.round((270500 * 60) / h(64)) });
    expect(a.periodi[10]).toMatchObject({ importoTotale: 20000 });
    expect(a.periodi[0].origine).toBe('vuoto');
    // PRES (ore da contratto) conta solo nei mesi con dati: un mese vuoto non ha ore da allocare
    expect(a.periodi[0]).toMatchObject({ presenze: 0, quadratura: 0 });
    expect(a.periodi[11]).toMatchObject({ presenze: h(160), quadratura: h(96) });
    expect(a.voci.map((v) => v.codice)).toEqual(['PRJ-01', 'PRJ-02', 'PRJ-03', 'PRJ-04', 'ASS-01', 'ASS-02', 'ASS-03']);
    expect(a.totale.importoTotale).toBe(306500);
    expect(a.media.importoTotale).toBe(Math.round(306500 / 2));
    expect(a.periodi[11].progressivo).toBe(306500);
    expect(a.voci[0].tariffaAttualeCent).toBe(4500);
  });

  it('anni: dal 2020 a quello di oggi, a 0 quelli senza dati, mesi a mano compresi', () => {
    const dati = datiEsempio();
    dati.storico.set('2024-05', [{ voce: 'PROGETTO', progettoId: null, codice: 'OLD-1', descrizione: 'Vecchio', tariffaCent: 1000, minuti: { '2024-05-02': h(5) } }]);
    expect(primoAnno(dati)).toBe(2024);
    const anni = costruisciAnni(dati);
    // 14/12/2026: «vedere anche gli anni passati segnati come 0» → dal 2020 (DATA_MINIMA), non dal primo con dati
    expect(anni.periodi.map((p) => p.periodo)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
    expect(anni.periodi.map((p) => p.conDati)).toEqual([false, false, false, false, true, false, true]);
    expect(anni.periodi[0]).toMatchObject({ importoTotale: 0, presenze: 0, progetti: 0, progressivo: 0, costoMedioOrarioCent: null });
    expect(anni.periodi[4].importoTotale).toBe(5000);
    expect(anni.periodi[6].importoTotale).toBe(286500);
    expect(anni.periodi[6].progressivo).toBe(291500);
    expect(anni.voci.find((v) => v.codice === 'OLD-1')).toMatchObject({ tariffaAttualeCent: 1000, totaleMinuti: h(5) });
  });

  it('scegliPeriodi: solo gli anni scelti, totale e progressivo rifatti, spariscono i progetti senza ore', () => {
    const dati = datiEsempio();
    dati.storico.set('2024-05', [{ voce: 'PROGETTO', progettoId: null, codice: 'OLD-1', descrizione: 'Vecchio', tariffaCent: 1000, minuti: { '2024-05-02': h(5) } }]);
    const anni = costruisciAnni(dati);
    // 2022 (vuoto) e 2026: il progressivo riparte dagli anni scelti e l'ultimo coincide col totale
    const s = scegliPeriodi(anni, ['2026', '2022']);
    expect(s.periodi.map((p) => p.periodo)).toEqual(['2022', '2026']);
    expect(s.periodi.map((p) => p.progressivo)).toEqual([0, 286500]);
    expect(s.totale.importoTotale).toBe(286500);
    expect(s.media.importoTotale).toBe(286500);
    // OLD-1 ha ore solo nel 2024: sparisce; le assenze restano sempre, con un valore per colonna scelta
    expect(s.voci.some((v) => v.codice === 'OLD-1')).toBe(false);
    expect(s.voci.filter((v) => v.voce !== 'PROGETTO').map((v) => v.importi.length)).toEqual([2, 2, 2]);
    // solo il 2024: c'è OLD-1, totale = i suoi 50 €
    const solo2024 = scegliPeriodi(anni, ['2024']);
    expect(solo2024.voci.find((v) => v.codice === 'OLD-1')).toMatchObject({ minuti: [h(5)], totaleImporto: 5000 });
    expect(solo2024.totale).toMatchObject({ importoTotale: 5000, progetti: h(5), costoMedioOrarioCent: 1000 });
    // nessun anno: tabella vuota, totali a 0
    expect(scegliPeriodi(anni, []).periodi).toEqual([]);
    expect(scegliPeriodi(anni, []).totale.importoTotale).toBe(0);
  });
});

describe('mese a mano: festivi e ore da contratto (erroriGiorniMeseAMano)', () => {
  const progetto = (minuti: Record<string, number>) => ({ voce: 'PROGETTO' as const, progettoId: 1, codice: '', descrizione: '', tariffaCent: null, minuti });
  const ferie = (minuti: Record<string, number>) => ({ voce: 'FERIE_PERMESSI' as const, progettoId: null, codice: '', descrizione: '', tariffaCent: null, minuti });

  it('festivo o fuori rapporto con ore, ore lavorate con ferie, oltre le ore da contratto: un errore per giorno', () => {
    const dati = datiEsempio();
    dati.dipendente.dataAssunzione = '2026-12-02';
    // 03/12: 6 ore di progetto in un giorno di ferie (8 ore: regola del 12/12/2026 sera, risposta 2b);
    // 04/12: 9 ore su due progetti, oltre le 8 da contratto; 07/12: 6 ore e un permesso di 2, va bene
    const righe = [
      progetto({ '2026-12-01': h(4), '2026-12-03': h(6), '2026-12-04': h(5), '2026-12-07': h(6), '2026-12-08': h(2) }),
      ferie({ '2026-12-03': h(8), '2026-12-07': h(2) }),
      { ...progetto({ '2026-12-04': h(4) }), progettoId: 2 },
    ];
    const errori = erroriGiorniMeseAMano(dati, righe, null);
    expect(errori.map((e) => [e.data, e.righe])).toEqual([
      ['2026-12-01', [0]],
      ['2026-12-03', [0, 1]],
      ['2026-12-04', [0, 2]],
      ['2026-12-08', [0]],
    ]);
    expect(errori[0].messaggio).toMatch(/fuori dal rapporto di lavoro/);
    expect(errori[1].messaggio).toBe(`Il 03/12/2026 ${MESSAGGIO_ORE_E_FERIE}`);
    expect(errori[2].messaggio).toMatch(/al massimo a 8:00 ore .*così sarebbero 9:00/);
    expect(errori[3].messaggio).toMatch(/festivo \(Immacolata Concezione\)/);
  });

  it('incongruenzaOreFerie e giorniOreEFerie: ferie intere con ore, permesso oltre le ore da contratto', () => {
    expect(incongruenzaOreFerie(h(8), h(1), h(8))).toBe(MESSAGGIO_ORE_E_FERIE);
    expect(incongruenzaOreFerie(h(2), h(6), h(8))).toBeNull(); // permesso e ore entro il contratto
    expect(incongruenzaOreFerie(h(2), h(7), h(8))).toMatch(/ha 7:00 ore sui progetti e un permesso di 2:00: insieme 9:00, oltre le ore da contratto \(8:00\)/);
    expect(incongruenzaOreFerie(h(2), h(1), null)).toBe(MESSAGGIO_ORE_E_FERIE); // senza contratto ogni ferie è un giorno intero
    expect(incongruenzaOreFerie(0, h(8), h(8))).toBeNull();
    const progetti: { minuti: Record<string, number> }[] = [{ minuti: { '2026-12-03': h(4), '2026-12-04': h(6) } }, { minuti: { '2026-12-04': h(1), '2026-12-05': h(2) } }];
    // 03: 4 ore + 8 di ferie (no); 04: 7 ore + permesso 2 (oltre); 05: 2 ore + permesso 2 (sì); 07: solo ferie
    expect(giorniOreEFerie(progetti, { '2026-12-03': h(8), '2026-12-04': h(2), '2026-12-05': h(2), '2026-12-07': h(8) }, h(8))).toEqual(['2026-12-03', '2026-12-04']);
    expect(giorniOreEFerie(progetti, undefined, h(8))).toEqual([]);
  });

  it('solo i giorni che cambiano: un mese salvato prima delle regole resta com\'è', () => {
    const dati = datiEsempio();
    const prima = [progetto({ '2026-12-08': h(2), '2026-12-09': h(10) })];
    expect(erroriGiorniMeseAMano(dati, [progetto({ '2026-12-08': h(2), '2026-12-09': h(10), '2026-12-10': h(4) })], prima)).toEqual([]);
    expect(erroriGiorniMeseAMano(dati, [progetto({ '2026-12-08': h(2), '2026-12-09': h(9) })], prima).map((e) => e.data)).toEqual(['2026-12-09']);
  });
});

describe('ore scritte a mano e schemi', () => {
  it('minutiDaTestoOre: decimali e ore:minuti', () => {
    expect(minutiDaTestoOre('8')).toBe(480);
    expect(minutiDaTestoOre('7,5')).toBe(450);
    expect(minutiDaTestoOre('7.25')).toBe(435);
    expect(minutiDaTestoOre('7:30')).toBe(450);
    expect(minutiDaTestoOre('  ')).toBeNull();
    expect(() => minutiDaTestoOre('otto')).toThrow(/Ore non valide/);
  });

  it('schemaTariffe: periodi dello stesso progetto senza sovrapposizioni; progetti diversi indipendenti', () => {
    const ok = schemaTariffe.safeParse({
      tariffe: [
        { progettoId: 1, dalMese: '2026-01', alMese: '2026-06', tariffaCent: 4000 },
        { progettoId: 1, dalMese: '2026-07', alMese: null, tariffaCent: 4500 },
        { progettoId: 2, dalMese: '2026-01', alMese: null, tariffaCent: 3000 },
      ],
    });
    expect(ok.success).toBe(true);
    const sovrapposti = schemaTariffe.safeParse({
      tariffe: [
        { progettoId: 1, dalMese: '2026-01', alMese: '2026-08', tariffaCent: 4000 },
        { progettoId: 1, dalMese: '2026-07', alMese: null, tariffaCent: 4500 },
      ],
    });
    expect(sovrapposti.success).toBe(false);
    expect(sovrapposti.error?.issues[0]).toMatchObject({ path: ['tariffe', 1, 'dalMese'] });
    const dueAperti = schemaTariffe.safeParse({
      tariffe: [
        { progettoId: 1, dalMese: '2026-01', alMese: null, tariffaCent: 4000 },
        { progettoId: 1, dalMese: '2026-07', alMese: null, tariffaCent: 4500 },
      ],
    });
    expect(dueAperti.error?.issues[0].message).toMatch(/Solo l'ultimo periodo/);
  });

  it('schemaMeseStorico: giorni del mese feriali, righe non ripetute, non più di 24 ore al giorno', () => {
    const schema = schemaMeseStorico('2025-03');
    expect(schema.safeParse({ righe: [{ voce: 'PROGETTO', progettoId: 1, minuti: { '2025-03-03': 480 } }] }).success).toBe(true);
    const fineSettimana = schema.safeParse({ righe: [{ voce: 'PROGETTO', progettoId: 1, minuti: { '2025-03-01': 480 } }] });
    expect(fineSettimana.error?.issues[0].message).toMatch(/Sabato e domenica/);
    const altroMese = schema.safeParse({ righe: [{ voce: 'PROGETTO', progettoId: 1, minuti: { '2025-04-01': 480 } }] });
    expect(altroMese.error?.issues[0].message).toMatch(/Giorno non valido/);
    const doppia = schema.safeParse({ righe: [{ voce: 'MALATTIA', minuti: {} }, { voce: 'MALATTIA', minuti: {} }] });
    expect(doppia.error?.issues[0].message).toMatch(/già una riga/);
    const senzaNome = schema.safeParse({ righe: [{ voce: 'PROGETTO', minuti: {} }] });
    expect(senzaNome.error?.issues[0].message).toMatch(/Scegli un progetto/);
    const troppe = schema.safeParse({
      righe: [
        { voce: 'PROGETTO', progettoId: 1, minuti: { '2025-03-03': 800 } },
        { voce: 'PROGETTO', progettoId: 2, minuti: { '2025-03-03': 800 } },
      ],
    });
    expect(troppe.error?.issues[0].message).toMatch(/più di 24 ore/);
  });
});
