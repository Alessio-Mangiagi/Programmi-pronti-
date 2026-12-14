// "><(((º> sabusabu <º)))><"
/** Paga oraria per periodo (30/11/2026): regole comuni a interfaccia e server (comune/paghe.ts). */
import { describe, expect, it } from 'vitest';
import { erroriPerCampo } from '../schemi';
import { aggiungiPeriodo, meseLeggibile, pagaDelGiorno, pagaDelMese, periodoLeggibile, schemaPaghe, spostaMese } from '../paghe';

// l'esempio dell'utente: da gennaio a settembre una paga, da ottobre a febbraio dell'anno dopo un'altra
const PAGHE = [
  { dalMese: '2026-01', alMese: '2026-09', lordoCent: 2500, nettoCent: 1300 },
  { dalMese: '2026-10', alMese: '2027-02', lordoCent: 2800, nettoCent: null },
  { dalMese: '2027-03', alMese: null, lordoCent: 3000, nettoCent: 1600 },
];

describe('paga del mese e del giorno', () => {
  it('ogni mese prende il suo periodo, compresi primo e ultimo mese', () => {
    expect(pagaDelMese(PAGHE, '2026-01')?.lordoCent).toBe(2500);
    expect(pagaDelMese(PAGHE, '2026-09')?.lordoCent).toBe(2500);
    expect(pagaDelMese(PAGHE, '2026-10')?.lordoCent).toBe(2800);
    expect(pagaDelMese(PAGHE, '2027-02')?.lordoCent).toBe(2800);
    expect(pagaDelMese(PAGHE, '2027-03')?.lordoCent).toBe(3000);
    expect(pagaDelMese(PAGHE, '2031-12')?.lordoCent).toBe(3000); // ultimo periodo aperto
    expect(pagaDelMese(PAGHE, '2025-12')).toBeNull(); // prima del primo periodo
    expect(pagaDelGiorno(PAGHE, '2026-09-30')?.lordoCent).toBe(2500);
    expect(pagaDelGiorno(PAGHE, '2026-10-01')?.lordoCent).toBe(2800);
    expect(pagaDelGiorno(undefined, '2026-10-01')).toBeNull();
  });

  it('testi leggibili per schede ed Excel', () => {
    expect(meseLeggibile('2026-10')).toBe('ottobre 2026');
    expect(periodoLeggibile(PAGHE[0])).toBe('da gennaio 2026 a settembre 2026');
    expect(periodoLeggibile(PAGHE[2])).toBe('da marzo 2027, in corso');
  });
});

describe('controlli sui periodi', () => {
  const errori = (paghe: unknown) => {
    const r = schemaPaghe.safeParse(paghe);
    return r.success ? {} : erroriPerCampo(r.error);
  };

  it('accetta i periodi corretti e li mette in ordine', () => {
    const r = schemaPaghe.parse([PAGHE[2], PAGHE[0], PAGHE[1]]);
    expect(r.map((p) => p.dalMese)).toEqual(['2026-01', '2026-10', '2027-03']);
    expect(schemaPaghe.parse([{ dalMese: '2026-01', alMese: '', lordoCent: 2500, nettoCent: '' }])).toEqual([
      { dalMese: '2026-01', alMese: null, lordoCent: 2500, nettoCent: null },
    ]);
    expect(schemaPaghe.parse([])).toEqual([]);
  });

  it('costo lordo obbligatorio, netta non più alta, mesi validi e in ordine', () => {
    expect(errori([{ dalMese: '2026-01', alMese: null, lordoCent: null, nettoCent: 1200 }])['0.lordoCent']).toBe('Costo lordo: campo obbligatorio');
    expect(errori([{ dalMese: '2026-01', alMese: null, lordoCent: 1000, nettoCent: 1200 }])['0.lordoCent']).toMatch(/inferiore alla paga netta/);
    expect(errori([{ dalMese: '2026-13', alMese: null, lordoCent: 1000, nettoCent: null }])['0.dalMese']).toMatch(/mese non valido/);
    expect(errori([{ dalMese: '2026-05', alMese: '2026-04', lordoCent: 1000, nettoCent: null }])['0.alMese']).toMatch(/finisce prima/);
  });

  it('niente sovrapposizioni, solo l\'ultimo periodo aperto', () => {
    const sovrapposti = errori([
      { dalMese: '2026-01', alMese: '2026-09', lordoCent: 2500, nettoCent: null },
      { dalMese: '2026-09', alMese: null, lordoCent: 2800, nettoCent: null },
    ]);
    expect(sovrapposti['1.dalMese']).toBe('Si sovrappone al periodo da gennaio 2026 a settembre 2026');
    const apertoInMezzo = errori([
      { dalMese: '2026-01', alMese: null, lordoCent: 2500, nettoCent: null },
      { dalMese: '2026-10', alMese: null, lordoCent: 2800, nettoCent: null },
    ]);
    expect(apertoInMezzo['0.alMese']).toMatch(/Solo l'ultimo periodo può restare aperto/);
  });
});

describe('«Aggiungi periodo» nella scheda', () => {
  const riga = (dalMese: string, alMese = '') => ({ dalMese, alMese });

  it('mesi spostati avanti e indietro, anche a cavallo dell\'anno', () => {
    expect(spostaMese('2026-12', 1)).toBe('2027-01');
    expect(spostaMese('2026-01', -1)).toBe('2025-12');
    expect(spostaMese('2026-10', 0)).toBe('2026-10');
  });

  it('il primo periodo comincia questo mese; dopo uno chiuso, il mese dopo la sua fine', () => {
    expect(aggiungiPeriodo([], '2026-11', riga)).toEqual([riga('2026-11')]);
    expect(aggiungiPeriodo([riga('2026-01', '2026-09')], '2026-11', riga)).toEqual([riga('2026-01', '2026-09'), riga('2026-10')]);
  });

  it('un ultimo periodo «in corso» si chiude il mese prima di quello nuovo', () => {
    // in corso da gennaio, oggi novembre: il nuovo da novembre, il vecchio fino a ottobre
    expect(aggiungiPeriodo([riga('2026-01')], '2026-11', riga)).toEqual([riga('2026-01', '2026-10'), riga('2026-11')]);
    // in corso da un mese futuro: il nuovo comincia il mese dopo
    expect(aggiungiPeriodo([riga('2027-03')], '2026-11', riga)).toEqual([riga('2027-03', '2027-03'), riga('2027-04')]);
  });
});
