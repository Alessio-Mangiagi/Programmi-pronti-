// "><(((º> sabusabu <º)))><"
// Scansione di una cartella sul server (23/11/2026, server/cartella.ts): impostazioni
// controllate (percorsi completi ed esistenti, cartelle diverse) e un giro completo su
// cartelle temporanee con un modulo contratto, che si legge alla lettera senza OCR:
// Excel e modulo nella destinazione, originale in «elaborati», modulo sbagliato in «da
// controllare» col motivo nel registro, file che il server non legge lasciati dove sono,
// firma staccata .p7s respinta col motivo (la firma di buste e PDF: server/__tests__/firma.test.ts).
// I PDF passano dai lavori lato server (OCR): provati dal vivo, non qui.
// Dalle prove di sicurezza del 30/12/2026 le due cartelle passano dal recinto di
// server/recinto-cartella.ts, al salvataggio e a ogni scansione: qui si prova che cartella.ts
// lo applica davvero (le regole una per una: recinto-cartella.test.ts).
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import os from 'os'
import path from 'path'
import fs from 'fs'
import XLSX from 'xlsx'
import { IMPOSTAZIONI_SERVER_INIZIALI, _perTest, scansiona, validaImpostazioni, type ImpostazioniServer } from '../cartella.ts'
import { ROOT } from '../config.ts'
import { VAR_PERMESSE, ambienteRecinto, risolviSuDisco, type AmbienteRecinto } from '../recinto-cartella.ts'
import { moduloDaRisultato } from '../../src/lib/modulo-contratto.ts'

// scansiona() salva le impostazioni a ogni giro (ultima scansione, ultimo esito). Senza questa
// riga le salvava in _cartella/impostazioni.json dell'APP: ogni `npm test` sostituiva le
// cartelle vere configurate su quel PC con quelle temporanee della prova (trovato il
// 30/12/2026). vi.hoisted gira prima degli import: cartella.ts legge OCR_CARTELLA_DIR quando
// viene caricato.
const DIR_IMPOSTAZIONI = await vi.hoisted(async () => {
  const [{ mkdtempSync }, { tmpdir }, { join }] = await Promise.all([import('node:fs'), import('node:os'), import('node:path')])
  const dir = mkdtempSync(join(tmpdir(), 'cartella-impostazioni-'))
  process.env.OCR_CARTELLA_DIR = dir
  return dir
})
afterAll(() => { delete process.env.OCR_CARTELLA_DIR; fs.rmSync(DIR_IMPOSTAZIONI, { recursive: true, force: true }) })

const RISULTATO = JSON.stringify({
  testata: {
    codice: '208-148_042/2026', codice_progetto: '193-136_6', fornitore: 'Edil Rossi S.r.l.', fornitore_piva: '01234567890',
    tipologia_contratto: 'Subappalto', data_contratto: '12/03/2026', oggetto: 'Opere in c.a.',
  },
  importi: { importo_lavori: '11.460,00' },
  righe: [{ progressivo: '1', codice_epu: 'B.03.025.a', descrizione: 'Conglomerato C25/30', udm: 'mc', quantita: '120,00', prezzo_lordo: '95,50', importo: '11.460,00' }],
})

// Recinto di prova: un PC senza cartelle di sistema né profili, dove l'unica zona vietata è
// <tmp>/vietata. Quello vero rifiuterebbe ogni cartella di questi test: su Windows le cartelle
// temporanee stanno in AppData, dentro il profilo. I collegamenti si risolvono sul disco vero.
const recintoDiProva = (vietata: string, permesse: string[] | null = null): AmbienteRecinto => ({
  windows: process.platform === 'win32', vietate: [{ cartella: vietata, cosa: 'una cartella vietata per prova' }],
  profilo: '', caseProfili: [], permesse, risolvi: risolviSuDisco,
})

let tmp: string, contratti: string, destinazione: string, vietata: string
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cartella-'))
  contratti = path.join(tmp, 'Da leggere')
  destinazione = path.join(tmp, 'Excel')
  vietata = path.join(tmp, 'vietata')
  fs.mkdirSync(contratti)
  fs.mkdirSync(destinazione)
  fs.mkdirSync(vietata)
  _perTest.azzera()
  _perTest.recinto(recintoDiProva(vietata))
})
afterEach(() => { _perTest.recinto(null); fs.rmSync(tmp, { recursive: true, force: true }) })

describe('impostazioni della scansione sul server', () => {
  const base = IMPOSTAZIONI_SERVER_INIZIALI
  it('vuole due percorsi completi, esistenti e diversi', () => {
    expect(validaImpostazioni({ contratti: '', destinazione }, base)).toEqual({ errore: expect.stringContaining('due cartelle') })
    expect(validaImpostazioni({ contratti: 'relativa', destinazione }, base)).toEqual({ errore: expect.stringContaining('percorso completo') })
    expect(validaImpostazioni({ contratti: path.join(tmp, 'non-c-e'), destinazione }, base)).toEqual({ errore: expect.stringContaining('non esiste') })
    expect(validaImpostazioni({ contratti, destinazione: contratti }, base)).toEqual({ errore: expect.stringContaining('diverse') })
  })
  it('pulisce i valori fuori scala e tiene quelli buoni', () => {
    const v = validaImpostazioni({ contratti, destinazione, avvio: 'arrivo', ogniMinuti: 999, giorni: [1, 9, 1], orario: 'boh' }, base)
    expect('imp' in v && v.imp).toMatchObject({ avvio: 'arrivo', ogniMinuti: 240, giorni: [1], orario: '20:00' })
    expect(validaImpostazioni({ contratti, destinazione, avvio: 'orario', giorni: [] }, base)).toEqual({ errore: expect.stringContaining('giorno') })
    expect('imp' in validaImpostazioni({ contratti, destinazione, avvio: 'xyz' as never }, base)
      && (validaImpostazioni({ contratti, destinazione, avvio: 'xyz' as never }, base) as { imp: ImpostazioniServer }).imp.avvio).toBe('mano')
  })
})

describe('il recinto delle cartelle al salvataggio (prove di sicurezza del 30/12/2026)', () => {
  const base = IMPOSTAZIONI_SERVER_INIZIALI
  const errore = (v: ReturnType<typeof validaImpostazioni>): string => ('errore' in v ? v.errore : '')

  it('contratti o destinazione in una cartella vietata: rifiutate col motivo, tutte e due', () => {
    expect(errore(validaImpostazioni({ contratti: vietata, destinazione }, base))).toMatch(/Cartella dei contratti non ammessa\. .*cartella vietata per prova/)
    expect(errore(validaImpostazioni({ contratti, destinazione: path.join(vietata, 'sotto') }, base))).toMatch(/Cartella di destinazione non ammessa\. .*cartella vietata per prova/)
    // il recinto viene prima di «esiste»: per una cartella vietata non si guarda nemmeno se c'è
    expect(errore(validaImpostazioni({ contratti: path.join(vietata, 'non-c-e'), destinazione }, base))).not.toContain('non esiste')
  })

  it('una giunzione verso la cartella vietata non la fa passare', () => {
    const comoda = path.join(tmp, 'comoda')
    fs.symlinkSync(vietata, comoda, 'junction')
    expect(errore(validaImpostazioni({ contratti: comoda, destinazione }, base))).toMatch(/non ammessa.*che porta a/)
  })

  it('due scritture della stessa cartella (una giunzione) non passano per cartelle diverse', () => {
    const doppione = path.join(tmp, 'doppione')
    fs.symlinkSync(destinazione, doppione, 'junction')
    expect(validaImpostazioni({ contratti: doppione, destinazione }, base)).toEqual({ errore: expect.stringContaining('diverse') })
  })

  it('elenco chiuso (OCR_CARTELLE_PERMESSE): passa solo ciò che sta sotto una radice elencata', () => {
    const chiuso = recintoDiProva(vietata, [contratti, destinazione])
    expect('imp' in validaImpostazioni({ contratti, destinazione }, base, chiuso)).toBe(true)
    const altrove = path.join(tmp, 'Altrove')
    fs.mkdirSync(altrove)
    expect(errore(validaImpostazioni({ contratti: altrove, destinazione }, base, chiuso))).toMatch(new RegExp(`fuori dalle cartelle autorizzate.*${VAR_PERMESSE}`))
  })

  it('il recinto vero di questo PC rifiuta la cartella dell\'app e quella del profilo', () => {
    const vero = ambienteRecinto()
    expect(errore(validaImpostazioni({ contratti: ROOT, destinazione }, base, vero))).toMatch(/non ammessa.*suite Cosedil/)
    expect(errore(validaImpostazioni({ contratti, destinazione: os.homedir() }, base, vero))).toContain('non ammessa')
  })

  it.runIf(process.platform === 'win32')('cartella di rete non autorizzata: rifiutata senza andare a vedere se esiste', () => {
    // 127.0.0.1 = questo PC, nessun host vero; col recinto la risposta arriva prima di aprire qualunque cosa
    const e = errore(validaImpostazioni({ contratti: '\\\\127.0.0.1\\condivisione-che-non-esiste\\Contratti', destinazione }, base))
    expect(e).toMatch(/cartella di rete/)
    expect(e).toContain(VAR_PERMESSE)
    expect(e).not.toContain('non esiste')
  })
})

describe('un giro della scansione', () => {
  it('impostazioni salvate prima del recinto, su una cartella oggi vietata: la scansione non parte e non tocca niente', async () => {
    const modulo = moduloDaRisultato(RISULTATO, { origine: 'Contratto Rossi.pdf' }).testo
    fs.writeFileSync(path.join(vietata, 'Contratto Rossi.txt'), modulo, 'utf8')
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti: vietata, destinazione })

    await scansiona(false)

    expect(_perTest.stato.errore).toMatch(/Scansione non partita, cartella non ammessa\. .*cartella vietata per prova/)
    expect(_perTest.stato.inCorso).toBe(false)
    expect(fs.readdirSync(vietata)).toEqual(['Contratto Rossi.txt'])       // né letto né spostato
    expect(fs.readdirSync(destinazione)).toEqual([])                        // né Excel né registro
  })

  it('destinazione diventata una giunzione verso la cartella vietata: niente scritto lì', async () => {
    const modulo = moduloDaRisultato(RISULTATO, { origine: 'Contratto Rossi.pdf' }).testo
    fs.writeFileSync(path.join(contratti, 'Contratto Rossi.txt'), modulo, 'utf8')
    fs.rmdirSync(destinazione)
    fs.symlinkSync(vietata, destinazione, 'junction')
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti, destinazione })

    await scansiona(true)

    expect(_perTest.stato.errore).toContain('cartella non ammessa')
    expect(fs.readdirSync(vietata)).toEqual([])
    expect(fs.readdirSync(contratti)).toEqual(['Contratto Rossi.txt'])
  })

  it('modulo buono → Excel e modulo nella destinazione, originale in «elaborati»; modulo sbagliato → «da controllare»', async () => {
    const modulo = moduloDaRisultato(RISULTATO, { origine: 'Contratto Rossi.pdf' }).testo
    fs.writeFileSync(path.join(contratti, 'Contratto Rossi.txt'), modulo, 'utf8')
    // stessa riga di riconoscimento, voce col conto che non torna: il modulo va respinto
    fs.writeFileSync(path.join(contratti, 'Contratto Bianchi.txt'), modulo.replaceAll('11.460,00', '99,00'), 'utf8')
    fs.writeFileSync(path.join(contratti, 'appunti.txt'), 'telefonare a Rossi', 'utf8')
    fs.writeFileSync(path.join(contratti, 'foto cantiere.jpg'), 'non è una foto vera')
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti, destinazione })

    await scansiona(false)

    const usciti = fs.readdirSync(destinazione).sort()
    expect(usciti).toEqual(['Contratto Rossi_Import_Contratti.xlsx', 'Contratto Rossi_modulo.txt', 'registro_scansioni.csv'])
    const wb = XLSX.read(fs.readFileSync(path.join(destinazione, 'Contratto Rossi_Import_Contratti.xlsx')))
    const righe = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Contratti, { header: 1 })
    expect(righe[0]).toContain('PROGETTO')
    expect(righe.length).toBe(2)                                  // intestazione + la voce
    expect(fs.readdirSync(path.join(contratti, 'elaborati'))).toEqual(['Contratto Rossi.txt'])
    expect(fs.readdirSync(path.join(contratti, 'da controllare'))).toEqual(['Contratto Bianchi.txt'])
    // l'appunto e la foto restano dove sono, elencati come file che il server non legge
    expect(fs.readdirSync(contratti).filter(n => fs.statSync(path.join(contratti, n)).isFile()).sort()).toEqual(['appunti.txt', 'foto cantiere.jpg'])
    expect(_perTest.stato.lasciati.sort()).toEqual(['appunti.txt', 'foto cantiere.jpg'])

    const registro = fs.readFileSync(path.join(destinazione, 'registro_scansioni.csv'), 'utf8')
    expect(registro.startsWith('﻿Data;Ora;File;Esito;Voci;Note')).toBe(true)
    expect(registro).toMatch(/Contratto Rossi\.txt;elaborato;1;/)
    expect(registro).toMatch(/Contratto Bianchi\.txt;da controllare;;Modulo contratto non valido/)
    expect(_perTest.stato.ultimi.map(e => e.esito).sort()).toEqual(['da controllare', 'elaborato'])
    expect(_perTest.stato.inCorso).toBe(false)
    // l'esito del giro è finito nelle impostazioni di prova, non in quelle dell'app
    const salvate = JSON.parse(fs.readFileSync(path.join(DIR_IMPOSTAZIONI, 'impostazioni.json'), 'utf8')) as ImpostazioniServer
    expect(salvate).toMatchObject({ contratti, destinazione, ultimoEsito: expect.stringContaining('1 elaborato, 1 da controllare') })
  })

  it('firma staccata .p7s: «da controllare» col motivo, senza portarsi dietro gli Excel del contratto', async () => {
    const modulo = moduloDaRisultato(RISULTATO, { origine: 'Contratto Rossi.pdf' }).testo
    fs.writeFileSync(path.join(contratti, 'Contratto Rossi.txt'), modulo, 'utf8')
    fs.writeFileSync(path.join(contratti, 'Contratto Rossi.pdf.p7s'), 'solo le firme')
    fs.writeFileSync(path.join(contratti, 'Contratto Rossi allegato.xlsx'), 'excel finto')
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti, destinazione })

    await scansiona(false)

    // il .p7s non conta fra i documenti: col solo modulo, l'Excel è suo e va con lui
    expect(fs.readdirSync(path.join(contratti, 'elaborati')).sort()).toEqual(['Contratto Rossi allegato.xlsx', 'Contratto Rossi.txt'])
    expect(fs.readdirSync(path.join(contratti, 'da controllare'))).toEqual(['Contratto Rossi.pdf.p7s'])
    const registro = fs.readFileSync(path.join(destinazione, 'registro_scansioni.csv'), 'utf8')
    expect(registro).toMatch(/Contratto Rossi\.pdf\.p7s;da controllare;;Firma staccata \.p7s: serve anche il documento firmato/)
  })

  it('un secondo giro automatico non rifà i file rimasti nella cartella', async () => {
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti, destinazione })
    fs.writeFileSync(path.join(contratti, 'appunti.txt'), 'niente', 'utf8')
    await scansiona(true)
    await scansiona(true)
    expect(fs.existsSync(path.join(destinazione, 'registro_scansioni.csv'))).toBe(false)   // nessun contratto, nessun registro
  })

  it('cartella sparita: la scansione non parte e lo dice', async () => {
    _perTest.imposta({ ...IMPOSTAZIONI_SERVER_INIZIALI, contratti: path.join(tmp, 'sparita'), destinazione })
    await scansiona(false)
    expect(_perTest.stato.errore).toContain('non raggiungibile')
  })
})
