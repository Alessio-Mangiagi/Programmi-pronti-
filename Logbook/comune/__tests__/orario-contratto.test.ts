// "><(((º> sabusabu <º)))><"
/**
 * Ripartizione delle ore da contratto da lunedì a venerdì (comune/orario-contratto.ts, 14/12/2026): ore intere, al
 * massimo 8 al giorno, somma = ore settimanali; senza ripartizione scritta quella automatica con le ore in più sui
 * primi giorni (risposta 1a); il tetto del giorno sono le ore di quel giorno (risposta 3a). Più la validazione della
 * scheda (schemaDipendente) che la usa.
 */
import { describe, expect, it } from 'vitest';
import { carattereControllo } from '../codiceFiscale';
import {
  descriviOrario,
  erroreRipartizione,
  leggiRipartizione,
  minutiContrattoGiorni,
  minutiContrattoGiorno,
  minutiTettoGiorno,
  orarioSettimana,
  ripartizioneAutomatica,
  ripartizioneDaSalvare,
} from '../orario-contratto';
import { minutiMassimiGiorno } from '../registrazioni';
import { schemaDipendente } from '../schemi';

const h = (ore: number) => ore * 60;
const ore = (minuti: number[]) => minuti.map((m) => m / 60);

describe('ripartizione automatica', () => {
  it('ore intere, le ore in più sui primi giorni', () => {
    expect(ore(ripartizioneAutomatica(40))).toEqual([8, 8, 8, 8, 8]);
    expect(ore(ripartizioneAutomatica(36))).toEqual([8, 7, 7, 7, 7]);
    expect(ore(ripartizioneAutomatica(33))).toEqual([7, 7, 7, 6, 6]);
    expect(ore(ripartizioneAutomatica(30))).toEqual([6, 6, 6, 6, 6]);
    expect(ore(ripartizioneAutomatica(3))).toEqual([1, 1, 1, 0, 0]);
  });

  it('schede vecchie: mezze ore e più di 40 ore danno comunque la somma giusta', () => {
    expect(ripartizioneAutomatica(37.5)).toEqual([h(8), h(8), h(7) + 30, h(7), h(7)]);
    expect(ore(ripartizioneAutomatica(45))).toEqual([9, 9, 9, 9, 9]);
    for (const x of [1, 17, 24, 36, 37.5, 39, 40, 45]) expect(ripartizioneAutomatica(x).reduce((s, m) => s + m, 0)).toBe(Math.round(x * 60));
  });
});

describe('ripartizione scritta', () => {
  it('si legge con +, virgole o spazi; 5 numeri interi o niente', () => {
    expect(leggiRipartizione('5+5+6+7+7')).toEqual([5, 5, 6, 7, 7]);
    expect(leggiRipartizione(' 5, 5 ,6;7 7 ')).toEqual([5, 5, 6, 7, 7]);
    expect(leggiRipartizione('5+5+6+7')).toBeNull();
    expect(leggiRipartizione('5+5+6+7+7,5')).toBeNull();
    expect(leggiRipartizione('')).toBeNull();
    expect(leggiRipartizione(null)).toBeNull();
  });

  it('massimo 8 al giorno e somma uguale alle ore settimanali', () => {
    expect(erroreRipartizione(30, [5, 5, 6, 7, 7])).toBeNull();
    expect(erroreRipartizione(35, [5, 5, 6, 7, 7])).toMatch(/somma fa 30 ore, le ore settimanali sono 35/);
    expect(erroreRipartizione(35, [9, 5, 7, 7, 7])).toMatch(/Lun 9 ore, al massimo 8/);
    expect(erroreRipartizione(35, [8, 8, 8, 8, 3])).toBeNull();
  });

  it('vale se torna con le ore settimanali, altrimenti quella automatica', () => {
    expect(ore(orarioSettimana({ oreSettimanali: 30, oreGiorni: '5+5+6+7+7' })!)).toEqual([5, 5, 6, 7, 7]);
    // ore settimanali cambiate da un'altra strada: la ripartizione scritta non torna più → automatica
    expect(ore(orarioSettimana({ oreSettimanali: 36, oreGiorni: '5+5+6+7+7' })!)).toEqual([8, 7, 7, 7, 7]);
    expect(orarioSettimana({ oreSettimanali: 0 })).toBeNull();
    expect(orarioSettimana(null)).toBeNull();
  });

  it('si salva vuota se è quella automatica (così segue le ore settimanali)', () => {
    expect(ripartizioneDaSalvare(30, [6, 6, 6, 6, 6])).toBeNull();
    expect(ripartizioneDaSalvare(30, [5, 5, 6, 7, 7])).toBe('5+5+6+7+7');
    expect(ripartizioneDaSalvare(30, null)).toBeNull();
  });
});

describe('ore e tetto di un giorno', () => {
  // dicembre 2026: lunedì 7, mercoledì 9, venerdì 11, sabato 12
  const orario = orarioSettimana({ oreSettimanali: 30, oreGiorni: '5+5+6+7+7' });

  it('ogni giorno le sue ore; sabato e domenica 0 da contratto, tetto = il giorno più lungo', () => {
    expect(minutiContrattoGiorno(orario, '2026-12-07')).toBe(h(5));
    expect(minutiContrattoGiorno(orario, '2026-12-09')).toBe(h(6));
    expect(minutiContrattoGiorno(orario, '2026-12-11')).toBe(h(7));
    expect(minutiContrattoGiorno(orario, '2026-12-12')).toBe(0);
    expect(minutiTettoGiorno(orario, '2026-12-09')).toBe(h(6));
    expect(minutiTettoGiorno(orario, '2026-12-12')).toBe(h(7));
    expect(minutiContrattoGiorno(null, '2026-12-09')).toBeNull();
  });

  it('il tetto delle ore scrivibili (registrazioni) segue il giorno', () => {
    const dip = { oreSettimanali: 30, oreGiorni: '5+5+6+7+7' };
    expect(minutiMassimiGiorno(dip, '2026-12-07')).toBe(h(5));
    expect(minutiMassimiGiorno(dip, '2026-12-11')).toBe(h(7));
    expect(minutiMassimiGiorno({ oreSettimanali: 40 }, '2026-12-09')).toBe(h(8));
    expect(minutiMassimiGiorno({ oreSettimanali: 0 }, '2026-12-09')).toBeNull();
  });

  it('ore attese di un periodo = somma dei suoi giorni', () => {
    expect(minutiContrattoGiorni(orario, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'])).toBe(h(30));
    expect(minutiContrattoGiorni(orario, ['2026-12-09', '2026-12-11'])).toBe(h(13));
  });

  it('descrizione breve per PDF e report', () => {
    expect(descriviOrario(orarioSettimana({ oreSettimanali: 40 }))).toBe('8 ore al giorno');
    expect(descriviOrario(orario)).toBe('5+5+6+7+7 ore (lun-ven)');
    expect(descriviOrario(orarioSettimana({ oreSettimanali: 37.5 }))).toBe('8+8+7:30+7+7 ore (lun-ven)');
  });
});

describe('scheda dipendente (schemaDipendente)', () => {
  // codice fiscale valido: con un campo sbagliato zod non arriva al controllo della ripartizione (superRefine)
  const base = {
    matricola: '0100', nome: 'Anna', cognome: 'Verdi', codiceFiscale: 'VRDNNA92D45L219' + carattereControllo('VRDNNA92D45L219'), dataAssunzione: '2026-01-05',
    tipoContratto: 'INDETERMINATO', stato: 'ATTIVO',
  };
  const campi = (dati: object) => {
    const r = schemaDipendente.safeParse({ ...base, ...dati });
    return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]));
  };

  it('ore settimanali intere da 1 a 40', () => {
    expect(campi({ oreSettimanali: 37.5 }).oreSettimanali).toMatch(/intero/);
    expect(campi({ oreSettimanali: 41 }).oreSettimanali).toMatch(/massimo 40 \(8 ore al giorno\)/);
    expect(campi({ oreSettimanali: 40 }).oreSettimanali).toBeUndefined();
  });

  it('ripartizione controllata e salvata in forma «5+5+6+7+7», vuota se automatica', () => {
    expect(campi({ oreSettimanali: 35, oreGiorni: '5+5+6+7+7' }).oreGiorni).toMatch(/somma fa 30/);
    expect(campi({ oreSettimanali: 30, oreGiorni: '5+5+6+7' }).oreGiorni).toMatch(/5 numeri interi/);
    const ok = schemaDipendente.safeParse({ ...base, oreSettimanali: 30, oreGiorni: '5, 5, 6, 7, 7' });
    expect(ok.success && ok.data.oreGiorni).toBe('5+5+6+7+7');
    const auto = schemaDipendente.safeParse({ ...base, oreSettimanali: 30, oreGiorni: '6+6+6+6+6' });
    expect(auto.success && auto.data.oreGiorni).toBeNull();
    // assente = non toccare quella salvata
    const senza = schemaDipendente.safeParse({ ...base, oreSettimanali: 30 });
    expect(senza.success && senza.data.oreGiorni).toBeUndefined();
  });
});
