// "><(((º> sabusabu <º)))><"
// Client della firma digitale nel browser (src/lib/firma.ts): riconoscimento delle buste (.p7m, .tsd,
// .m7m), dei PDF firmati dentro e delle firme staccate .p7s, sostituzione in coda col PDF estratto
// (rapporto e originale agganciati al File), verifica dei PDF firmati che non blocca mai, errori per
// l'utente, colori del badge. Il server è finto (fetch sostituita); il riconoscimento del PDF firmato
// si prova anche sul pades.pdf vero del motore comune, se è installato (shared/firma/.venv, o
// .venv-<NOMEPC> quando la cartella è condivisa fra due PC: lo sceglie pythonFirma del client).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  apriFirmato, aspettoEsito, avvisoFirmaDi, contenutoFirmato, daPreparare, eFirmaStaccata, firmaDi, notaFirma, originaleDi,
  pdfFirmato, preparaFile, registraFirma, sembraFirmato, verificaPdfFirmati,
} from '../firma'
import { MSG_FIRMA_STACCATA } from '../formati-firma'
import { pythonFirma } from '../../../../shared/firma/firma.mjs'

const PDF = new TextEncoder().encode('%PDF-1.4\n%%EOF\n')
// PDF con il dizionario di una firma (PAdES): /ByteRange come lo scrivono i programmi di firma
const PDF_FIRMATO = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Sig /ByteRange [0 479        12481      72        ] >> endobj\n%%EOF\n')
const rapporto = { firmato: true, esito: 'valida', riepilogo: 'Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2024', firme: [{ firmatario: 'Mario Rossi', esito: 'valida', motivi: [] }], livelli: 1 }
// testa DER di una busta SignedData: SEQUENCE + OID 1.2.840.113549.1.7.2
const DER = new Uint8Array([0x30, 0x82, 0x01, 0x00, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02, 0xa0])
// testa DER di una busta .tsd: SEQUENCE + OID 1.2.840.113549.1.9.16.1.31 (TimeStampedData)
const DER_TSD = new Uint8Array([0x30, 0x82, 0x0c, 0x6c, 0x06, 0x0b, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x10, 0x01, 0x1f, 0xa0])

const risposta = (status: number, corpo: unknown) =>
  (async () => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch
// fetch finta che conta le chiamate: i file che non c'entrano non devono arrivare al server
const contata = (status: number, corpo: unknown) => {
  const conto = { chiamate: 0 }
  const fn = (async () => {
    conto.chiamate++
    return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })
  }) as unknown as typeof fetch
  return { fn, conto }
}

describe('buste firmate nel browser', () => {
  it('riconosce la busta da nome, tipo o contenuto (.p7m, .tsd, .m7m)', async () => {
    expect(sembraFirmato(new File(['x'], 'contratto.pdf.P7M'))).toBe(true)
    expect(sembraFirmato(new File(['x'], 'contratto.pdf.p7m.tsd'))).toBe(true)
    expect(sembraFirmato(new File(['x'], 'contratto.pdf.m7m'))).toBe(true)
    expect(sembraFirmato(new File(['x'], 'allegato', { type: 'application/pkcs7-mime' }))).toBe(true)
    expect(sembraFirmato(new File(['x'], 'contratto.pdf'))).toBe(false)
    expect(sembraFirmato(new File(['x'], 'contratto.pdf.p7s'))).toBe(false)
    expect(await contenutoFirmato(new File([DER], 'senza-estensione'))).toBe(true)
    expect(await contenutoFirmato(new File([DER_TSD], 'senza-estensione'))).toBe(true)
    expect(await contenutoFirmato(new File([PDF], 'senza-estensione'))).toBe(false)
  })

  it('passano da preparaFile buste, .p7s e file senza estensione; i PDF no (entrano subito)', () => {
    for (const n of ['a.pdf.p7m', 'a.pdf.p7m.tsd', 'a.pdf.m7m', 'a.pdf.p7s', 'allegato']) expect(daPreparare(new File(['x'], n))).toBe(true)
    for (const n of ['a.pdf', 'a.docx', 'a.xlsx']) expect(daPreparare(new File(['x'], n))).toBe(false)
  })

  it('apre la busta: in coda va il PDF, con rapporto e originale agganciati', async () => {
    const busta = new File([DER], 'Contratto fornitura.pdf.p7m', { lastModified: 1_700_000_000_000 })
    const fetchFinta = risposta(200, { firmato: true, nomeContenuto: 'Contratto fornitura.pdf', tipo: 'application/pdf',
      contenuto: Buffer.from(PDF).toString('base64'), rapporto })
    const pdf = await apriFirmato(busta, fetchFinta)
    expect(pdf.name).toBe('Contratto fornitura.pdf')
    expect(pdf.type).toBe('application/pdf')
    expect(pdf.lastModified).toBe(busta.lastModified)
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF)
    expect(firmaDi(pdf)?.esito).toBe('valida')
    expect(firmaDi(pdf)?.nomeOriginale).toBe('Contratto fornitura.pdf.p7m')
    expect(originaleDi(pdf)).toBe(busta)
    // rapporto senza formato (come quelli salvati prima del 01/12/2026): era un .p7m
    expect(notaFirma(firmaDi(pdf))).toBe('Firmato .p7m — Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2024')
  })

  it('busta .tsd: nome pulito anche senza nomeContenuto, nota col formato', async () => {
    const busta = new File([DER_TSD], 'Contratto.pdf.p7m.tsd')
    const { pronti, errori } = await preparaFile([busta], risposta(200, { firmato: true, tipo: 'application/pdf',
      contenuto: Buffer.from(PDF).toString('base64'), rapporto: { ...rapporto, formato: 'tsd' } }))
    expect(errori).toEqual([])
    expect(pronti[0].name).toBe('Contratto.pdf')
    expect(originaleDi(pronti[0])).toBe(busta)
    expect(notaFirma(firmaDi(pronti[0]))).toMatch(/^Firmato \.tsd — Firma valida/)
  })

  it('non era una busta: il file resta quello', async () => {
    const f = new File([PDF], 'strano.p7m')
    expect(await apriFirmato(f, risposta(200, { firmato: false }))).toBe(f)
  })

  it('motore non installato o busta rotta: messaggio del server, il file non entra in coda', async () => {
    const f = new File([DER], 'contratto.pdf.p7m')
    await expect(apriFirmato(f, risposta(503, { error: 'Componente firma digitale non installato: lanciare shared\\firma\\installa.bat' })))
      .rejects.toThrow('Componente firma digitale non installato')
    const { pronti, errori } = await preparaFile([new File([PDF], 'normale.pdf'), f], risposta(422, { error: 'contratto.pdf.p7m: busta illeggibile' }))
    expect(pronti.map(x => x.name)).toEqual(['normale.pdf'])
    expect(errori).toEqual(['contratto.pdf.p7m: busta illeggibile'])
  })

  it('.p7s da solo: non entra, col motivo, e il server non si chiama', async () => {
    const { fn, conto } = contata(200, { firmato: false })
    const { pronti, errori } = await preparaFile([new File([DER], 'Contratto.pdf.p7s')], fn)
    expect(pronti).toEqual([])
    expect(errori).toEqual([`Contratto.pdf.p7s: ${MSG_FIRMA_STACCATA}`])
    expect(conto.chiamate).toBe(0)
    expect(eFirmaStaccata(new File(['x'], 'firme', { type: 'application/pkcs7-signature' }))).toBe(true)
  })

  it('il rapporto salvato nella sessione si riaggancia al File ripreso', () => {
    const f = new File([PDF], 'ripreso.pdf')
    registraFirma(f, rapporto)
    expect(firmaDi(f)?.riepilogo).toContain('Mario Rossi')
    const g = new File([PDF], 'altro.pdf')
    registraFirma(g, undefined)
    expect(firmaDi(g)).toBeUndefined()
  })

  it('colori del badge: verde, rosso, giallo, grigio', () => {
    expect(aspettoEsito('valida').colore).toBe('#1e8e3e')
    expect(aspettoEsito('non valida').etichetta).toBe('Firma NON valida')
    expect(aspettoEsito('da verificare').etichetta).toBe('Firma da verificare')
    expect(aspettoEsito(null).etichetta).toBe('Firmato (non verificato)')
  })
})

describe('PDF firmati dentro (PAdES) nel browser', () => {
  it('riconosce il /ByteRange solo nei PDF, anche a cavallo dei pezzi letti', async () => {
    expect(await pdfFirmato(new File([PDF_FIRMATO], 'a.pdf'))).toBe(true)
    expect(await pdfFirmato(new File([PDF], 'a.pdf'))).toBe(false)
    expect(await pdfFirmato(new File([new TextEncoder().encode('testo con /ByteRange [0 1 2 3]')], 'a.txt'))).toBe(false)
    // il /ByteRange comincia 10 byte prima della fine del primo pezzo da 4 MB (9 byte di testa +
    // riempitivo): senza la sovrapposizione fra i pezzi sarebbe tagliato in due e sfuggirebbe
    const riempitivo = new Uint8Array(4 * 1024 * 1024 - 19).fill(0x20)
    const lungo = new File([new TextEncoder().encode('%PDF-1.7\n'), riempitivo, new TextEncoder().encode('/ByteRange [0 1 2 3]\n%%EOF')], 'lungo.pdf')
    expect(await pdfFirmato(lungo)).toBe(true)
  })

  it('verifica: lo stesso File resta in coda col rapporto, nota «Firmato — …»; i PDF senza firma non vanno al server', async () => {
    const firmato = new File([PDF_FIRMATO], 'Contratto firmato.pdf', { type: 'application/pdf' })
    const normale = new File([PDF], 'normale.pdf', { type: 'application/pdf' })
    const { fn, conto } = contata(200, { firmato: true, formato: 'pades', nomeContenuto: 'Contratto firmato.pdf', tipo: 'application/pdf',
      contenuto: Buffer.from(PDF_FIRMATO).toString('base64'), rapporto: { ...rapporto, formato: 'pades' } })
    const { verificati, avvisi } = await verificaPdfFirmati([firmato, normale, new File(['x'], 'bozza.docx')], fn)
    expect(verificati).toBe(1)
    expect(avvisi).toEqual([])
    expect(conto.chiamate).toBe(1)
    expect(firmaDi(firmato)?.esito).toBe('valida')
    expect(firmaDi(firmato)?.nomeOriginale).toBeUndefined()
    expect(originaleDi(firmato)).toBeUndefined()            // nella cartella si sposta lui
    expect(notaFirma(firmaDi(firmato))).toBe('Firmato — Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2024')
    expect(firmaDi(normale)).toBeUndefined()
    // già verificato (o estratto da una busta col suo rapporto): non si rifà
    await verificaPdfFirmati([firmato], fn)
    expect(conto.chiamate).toBe(1)
  })

  it('motore non installato o in errore: niente rapporto, un avviso, il PDF si legge lo stesso', async () => {
    const f = new File([PDF_FIRMATO], 'contratto.pdf')
    const { verificati, avvisi } = await verificaPdfFirmati([f], risposta(503, { error: 'Componente firma digitale non installato' }))
    expect(verificati).toBe(0)
    expect(avvisi).toEqual(['contratto.pdf: firma nel PDF non verificata, il documento si legge lo stesso (Componente firma digitale non installato)'])
    expect(avvisoFirmaDi(f)).toBe(avvisi[0])
    expect(firmaDi(f)).toBeUndefined()
    // rete giù: fetch che solleva, stesso trattamento
    const g = new File([PDF_FIRMATO], 'altro.pdf')
    const giu = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    expect((await verificaPdfFirmati([g], giu)).avvisi[0]).toContain('Failed to fetch')
  })

  it('busta che il server riconosce come PDF firmato dentro (file senza estensione): resta lui', async () => {
    const f = new File([PDF_FIRMATO], 'allegato')
    const r = await apriFirmato(f, risposta(200, { firmato: true, formato: 'pades', contenuto: Buffer.from(PDF_FIRMATO).toString('base64'),
      rapporto: { ...rapporto, formato: 'pades' } }))
    expect(r).toBe(f)
    expect(firmaDi(f)?.formato).toBe('pades')
  })
})

// ── File veri del motore comune (shared/firma test_firma.py fixture) ─────────
const RADICE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
// python del motore scelto come fa il client (FIRMA_PYTHON, .venv-<NOMEPC>, .venv): un percorso
// fisso su .venv, quando quello è di un altro PC, fallirebbe con "No Python at ...".
const PY = pythonFirma()

describe.skipIf(!existsSync(PY))('PDF firmati veri (fixture di shared/firma)', () => {
  let dir = ''
  beforeAll(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'ocr-firma-browser-'))
    const r = spawnSync(PY, [path.join(RADICE, 'shared', 'firma', 'test_firma.py'), 'fixture', dir])
    if (r.status !== 0) throw new Error(`fixture non create: ${r.stderr}`)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('pades.pdf è firmato dentro, documento.pdf no; le buste .tsd e .m7m si riconoscono dal nome', async () => {
    const file = (n: string) => new File([readFileSync(path.join(dir, n))], n)
    expect(await pdfFirmato(file('pades.pdf'))).toBe(true)
    expect(await pdfFirmato(file('documento.pdf'))).toBe(false)
    expect(sembraFirmato(file('firmato.pdf.p7m.tsd'))).toBe(true)
    expect(await contenutoFirmato(new File([readFileSync(path.join(dir, 'firmato.pdf.p7m.tsd'))], 'senza-estensione'))).toBe(true)
    expect(sembraFirmato(file('firmato.pdf.m7m'))).toBe(true)
    expect(eFirmaStaccata(file('documento.pdf.p7s'))).toBe(true)
  })
})
