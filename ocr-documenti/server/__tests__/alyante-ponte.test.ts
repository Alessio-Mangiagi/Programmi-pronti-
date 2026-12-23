// "><(((º> sabusabu <º)))><"
/**
 * Commesse di Alyante dal Ponte Trimble (server/alyante.ts, 23/12/2026): il Ponte e' finto (_usaPonte).
 * Si verifica cosa gli si chiede, l'unione con l'elenco Excel (prima il Ponte, poi le righe che il Ponte
 * non ha) e che un Ponte spento lascia l'elenco com'era senza sollevare errori.
 */
import { describe, it, expect, afterEach } from 'vitest'
import {
  ELENCHI, _usaPonte, aggiornaCommesseDalPonte, matchCommessa, ricaricaElenchi, statoCommesse, unisciCommesse,
} from '../alyante.ts'

afterEach(() => { delete process.env.OCR_COMMESSE_PONTE })

describe('commesse dal Ponte Trimble', () => {
  it('unisciCommesse: vince la prima lista, niente doppioni per maiuscole o spazi', () => {
    const r = unisciCommesse([{ codice: '195-137_4', descrizione: 'Ponte' }, { codice: '195-137_4', descrizione: 'altra ditta' }],
      [{ codice: ' 195-137_4', descrizione: 'Excel' }, { codice: '101-003', descrizione: 'Sede' }])
    expect(r).toEqual([{ codice: '195-137_4', descrizione: 'Ponte' }, { codice: '101-003', descrizione: 'Sede' }])
  })

  it('aggiorna ELENCHI.commesse sul posto e riconosce le commesse nuove', async () => {
    const chiamate: unknown[] = []
    _usaPonte(async (percorso, opzioni) => {
      chiamate.push([percorso, opzioni])
      return { commesse: [{ codice: '999-901_2', descrizione: 'Commessa nuova solo in Alyante' }, { codice: '999-901_2', descrizione: 'x' }] }
    })
    const excel = ELENCHI.commesse.length
    expect(await aggiornaCommesseDalPonte()).toBe(true)
    expect(chiamate).toEqual([['commesse', expect.objectContaining({ parametri: { aperte: 1, max: 5000 }, accendiSeSpento: false })]])
    expect(ELENCHI.commesse[0]).toEqual({ codice: '999-901_2', descrizione: 'Commessa nuova solo in Alyante' })
    expect(ELENCHI.commesse.length).toBe(excel + 1)  // l'Excel resta tutto (codici diversi)
    expect(statoCommesse).toMatchObject({ fonte: 'ponte+excel', dalPonte: 1, errore: '' })
    expect(matchCommessa({ codice_progetto: '999-901_2' } as never)).toBe('999-901_2')
    ricaricaElenchi()  // l'Excel riletto non cancella le commesse avute dal Ponte
    expect(ELENCHI.commesse[0].codice).toBe('999-901_2')
  })

  it('Ponte spento o escluso: elenco invariato, nessuna eccezione', async () => {
    const prima = ELENCHI.commesse
    _usaPonte(async () => { throw Object.assign(new Error('Ponte Trimble non raggiungibile'), { stato: 503 }) })
    expect(await aggiornaCommesseDalPonte()).toBe(false)
    expect(statoCommesse.errore).toBe('Ponte Trimble non raggiungibile')
    expect(ELENCHI.commesse).toBe(prima)
    process.env.OCR_COMMESSE_PONTE = '0'
    let chiamato = false
    _usaPonte(async () => { chiamato = true; return { commesse: [] } })
    expect(await aggiornaCommesseDalPonte()).toBe(false)
    expect(chiamato).toBe(false)
  })
})
