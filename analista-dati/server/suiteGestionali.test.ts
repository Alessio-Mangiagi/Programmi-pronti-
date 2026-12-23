// "><(((º> sabusabu <º)))><"
/**
 * Tool dei gestionali (gestionali_commesse, _commessa, _documenti, _protocollo, _anagrafiche): i dati di
 * Alyante e del DMS arrivano dal Ponte Trimble con suite.gestionali (qui finto). Si verifica cosa chiedono,
 * come raccontano la risposta, che rispondono solo agli admin e che un errore del Ponte non diventa eccezione.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const gestionali = vi.fn()
vi.mock('./suiteLink.ts', () => ({
  suite: {
    chiama: vi.fn(),
    gestionali: (...a: unknown[]) => gestionali(...a),
    commesse: () => [],
    trovaCommessa: () => null,
    normalizzaCommessa: (c: string) => c,
    urlPubblico: (app: string) => `http://localhost/${app}`,
    SuiteError: class extends Error {},
  },
}))

import './suiteToolDefs.ts'
import { getTool } from './suiteTools.ts'

const admin = { user: 'mrossi', admin: true }
const utente = { user: 'lbianchi', admin: false }
const NOMI = ['gestionali_commesse', 'gestionali_commessa', 'gestionali_documenti', 'gestionali_protocollo', 'gestionali_anagrafiche']

beforeEach(() => gestionali.mockReset())

describe('tool dei gestionali via Ponte Trimble', () => {
  it('sono tutti in sola lettura e rispondono solo agli admin', async () => {
    for (const n of NOMI) {
      const t = getTool(n)!
      expect(t.kind).toBe('read')
      const r = await t.run({ commessa: '195-137', piva: '01234567897' }, utente)
      expect(r.ok).toBe(false)
      expect(r.error).toBe('forbidden')
    }
    expect(gestionali).not.toHaveBeenCalled()
  })

  it('gestionali_commesse: filtri passati al Ponte e commesse raccontate', async () => {
    gestionali.mockResolvedValue({ commesse: [
      { ditta: 2, codice: '195-137_4', codice_suite: '195-137-4', descrizione: 'A19 lotto 4', cliente: 'ANAS', aperta: true },
      { ditta: 31, codice: '101', codice_suite: '101', descrizione: 'Sede', cliente: '', aperta: false },
    ], troncato: false })
    const r = await getTool('gestionali_commesse')!.run({ cerca: 'anas', aperte: true }, admin)
    expect(gestionali).toHaveBeenCalledWith('commesse', expect.objectContaining({
      parametri: { cerca: 'anas', aperte: 1, max: 200 }, utente: 'mrossi', email: 'mrossi@cosedilspa.com' }))
    expect(r.summary).toContain('195-137-4 — A19 lotto 4 · ANAS (ditta 2)')
    expect(r.summary).toContain('101 — Sede [chiusa]')
  })

  it('gestionali_commessa: scheda e riepilogo, codice nel percorso codificato', async () => {
    gestionali.mockImplementation(async (p: string) => String(p).endsWith('/riepilogo')
      ? { tipi: [{ tipo: 'FTA', documento: 'Fattura acquisto', documenti: 3, primo: '2026-01-02', ultimo: '2026-06-30', imponibile: 1000, totale: 1220 }] }
      : { codice_suite: 'UFFICI ROMA', ditte: [{ ditta: 2, descrizione: 'Uffici', cliente: 'Cosedil', aperta: true }] })
    const r = await getTool('gestionali_commessa')!.run({ commessa: 'UFFICI ROMA' }, admin)
    expect(gestionali.mock.calls.map(c => c[0])).toEqual(['commesse/UFFICI%20ROMA', 'commesse/UFFICI%20ROMA/riepilogo'])
    expect(r.ok).toBe(true)
    expect(r.summary).toContain('ditta 2: Uffici · cliente Cosedil')
    expect(r.summary).toMatch(/Fattura acquisto: 3 documenti \(2026-01-02 → 2026-06-30\), imponibile 1\.?000,00\s€/)  // in it-IT 1000 non ha il punto delle migliaia (CLDR: raggruppa da 5 cifre)
  })

  it('commessa sconosciuta e Ponte spento: risultato con errore, mai eccezione', async () => {
    gestionali.mockRejectedValueOnce(Object.assign(new Error('x'), { stato: 404, messaggio: 'commessa non trovata in Alyante: 999-999' }))
    const r = await getTool('gestionali_commessa')!.run({ commessa: '999-999' }, admin)
    expect(r).toMatchObject({ ok: false, error: 'not_found' })
    expect(r.summary).toContain('commessa non trovata in Alyante')
    gestionali.mockRejectedValueOnce(Object.assign(new Error('Ponte Trimble non raggiungibile'), { stato: 503 }))
    expect(await getTool('gestionali_protocollo')!.run({ commessa: '195-137-4' }, admin)).toMatchObject({ ok: false, error: 'app_offline' })
  })

  it('documenti, protocollo e anagrafiche', async () => {
    gestionali.mockResolvedValueOnce({ documenti: [{ data: '2026-05-04T00:00:00.000Z', documento: 'DDT', numero: 12, cliente_fornitore: 'Noli Etna', totale: 50 }] })
    const d = await getTool('gestionali_documenti')!.run({ commessa: '195-137', tipo: 'DDT' }, admin)
    expect(gestionali).toHaveBeenLastCalledWith('commesse/195-137/documenti', expect.objectContaining({ parametri: { tipo: 'DDT', max: 200 } }))
    expect(d.summary).toContain('2026-05-04 · DDT n. 12 · Noli Etna')

    gestionali.mockResolvedValueOnce({ protocollo: [{ data: '2026-03-01', direzione: 'entrata', protocollo: 'E/123', azienda: 'ANAS', oggetto: 'Verbale' }] })
    const p = await getTool('gestionali_protocollo')!.run({ commessa: '195-137-4', direzione: 'entrata' }, admin)
    expect(p.summary).toContain('2026-03-01 · entrata · prot. E/123 · ANAS — Verbale')

    expect((await getTool('gestionali_anagrafiche')!.run({}, admin)).error).toBe('bad_request')
    gestionali.mockResolvedValueOnce({ anagrafiche: [{ ragione_sociale: 'Noli Etna S.r.l.', partita_iva: '01234567897', citta: 'Catania', provincia: 'CT', pec: 'noli@pec.it', fornitore: true, cliente: false }] })
    const a = await getTool('gestionali_anagrafiche')!.run({ piva: 'IT01234567897', cerca: 'ignorato' }, admin)
    expect(gestionali).toHaveBeenLastCalledWith('anagrafiche', expect.objectContaining({ parametri: { piva: 'IT01234567897', max: 50 } }))
    expect(a.summary).toContain('Noli Etna S.r.l. · P.IVA 01234567897 · Catania (CT) · PEC noli@pec.it · fornitore')
  })
})
