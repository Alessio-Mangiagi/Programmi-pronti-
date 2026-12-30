// "><(((º> sabusabu <º)))><"
// Recinto delle cartelle della scansione sul server (server/recinto-cartella.ts, prove di
// sicurezza del 30/12/2026): prima bastava «percorso completo ed esistente», e l'amministratore
// dell'app poteva far leggere, spostare e scrivere in qualunque cartella del PC del server o su
// `\\host\condivisione` di un host a sua scelta.
// Le regole si provano su un PC finto (ambiente costruito a mano, `risolvi` finto: nessun disco,
// nessuna rete), con i percorsi di Windows anche quando i test girano su Linux. In fondo, su
// disco vero: una giunzione verso una cartella vietata e il recinto di questo PC.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { ROOT } from '../config.ts'
import { VAR_PERMESSE, ambienteRecinto, cartellaPermessa, descriviRecinto, radiciPermesse, risolviSuDisco, type AmbienteRecinto } from '../recinto-cartella.ts'

// Il PC finto: Windows su C:, la suite in D:\Suite, il server gira come mrossi.
const ENV = {
  SystemRoot: 'C:\\Windows', SystemDrive: 'C:', ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData',
}
/** `risolvi` finto: i percorsi che iniziano con una chiave di `mappa` portano al suo valore (come una giunzione). */
const collegamenti = (mappa: Record<string, string> = {}) => (p: string): string => {
  for (const [da, a] of Object.entries(mappa)) {
    if (p.toLowerCase() === da.toLowerCase() || p.toLowerCase().startsWith(da.toLowerCase() + '\\')) return a + p.slice(da.length)
  }
  return p
}
const pc = (permesse?: string, mappa: Record<string, string> = {}, env: Record<string, string> = ENV): AmbienteRecinto =>
  ambienteRecinto({ ...env, ...(permesse === undefined ? {} : { [VAR_PERMESSE]: permesse }) },
    { windows: true, profilo: 'C:\\Users\\mrossi', app: 'D:\\Suite\\ocr-documenti', risolvi: collegamenti(mappa) })

const passa = (p: string, amb: AmbienteRecinto) => expect(cartellaPermessa(p, amb), p).toMatchObject({ ok: true })
const rifiuta = (p: string, amb: AmbienteRecinto, motivo: string | RegExp) => {
  const e = cartellaPermessa(p, amb)
  expect(e.ok, `${p} doveva essere rifiutata`).toBe(false)
  if (!e.ok) expect(e.motivo, p).toMatch(motivo)
}

describe('senza OCR_CARTELLE_PERMESSE: le cartelle locali restano ammesse, tranne quelle vietate', () => {
  const amb = pc()

  it('una cartella di contratti qualunque passa, e torna il percorso vero', () => {
    for (const p of ['D:\\Contratti\\Da leggere', 'C:\\Contratti', 'C:\\Users\\mrossi\\Documents\\Contratti', 'C:\\Users\\mrossi\\OneDrive - COSEDIL SPA\\Contratti']) passa(p, amb)
    expect(cartellaPermessa('  D:/Contratti/Da leggere/  ', amb)).toEqual({ ok: true, risolto: 'D:/Contratti/Da leggere/' })
  })

  it('la radice di un disco no', () => {
    for (const p of ['C:\\', 'c:/', 'D:\\', 'D:\\Contratti\\..', 'E:\\.']) rifiuta(p, amb, /radice di un disco/)
  })

  it('le cartelle di sistema no, sottocartelle comprese', () => {
    for (const p of ['C:\\Windows', 'C:\\Windows\\System32\\config', 'C:\\Program Files\\Qualcosa', 'C:\\Program Files (x86)', 'C:\\ProgramData\\ssh']) {
      rifiuta(p, amb, /cartella di sistema di Windows|programmi installati/)
    }
    // un nome che comincia allo stesso modo non è la cartella di sistema
    passa('C:\\Windows-vecchio\\Contratti', amb)
    passa('C:\\ProgramDataContratti', amb)
  })

  it('valgono anche se il processo è partito senza le variabili di Windows (servizio, ambiente ridotto)', () => {
    const spoglio = pc(undefined, {}, {})
    for (const p of ['C:\\Windows\\Temp', 'C:\\Program Files\\x', 'C:\\Program Files (x86)\\x', 'C:\\ProgramData']) rifiuta(p, spoglio, /sistema|programmi/)
    // e con le variabili che puntano altrove valgono tutte e due le forme
    const altrove = pc(undefined, {}, { SystemRoot: 'E:\\WinNT', SystemDrive: 'E:' })
    rifiuta('E:\\WinNT\\System32', altrove, /sistema/)
    rifiuta('E:\\Windows', altrove, /sistema/)
  })

  it('il profilo di un utente: no la radice, no AppData, no le cartelle col punto', () => {
    rifiuta('C:\\Users\\mrossi', amb, /cartella del profilo/)
    rifiuta('C:\\Users\\mrossi\\', amb, /cartella del profilo/)
    for (const p of ['C:\\Users\\mrossi\\AppData', 'C:\\Users\\mrossi\\AppData\\Local\\Temp\\x', 'C:\\Users\\mrossi\\.ssh', 'C:\\Users\\mrossi\\.aws\\sso', 'C:\\Users\\mrossi\\.claude']) {
      rifiuta(p, amb, /cartella interna del profilo/)
    }
    // anche i profili degli altri utenti del PC
    rifiuta('C:\\Users\\lbianchi', amb, /cartella del profilo/)
    rifiuta('C:\\Users\\Administrator\\.ssh', amb, /cartella interna del profilo/)
    rifiuta('C:\\Users\\Public\\AppData\\x', amb, /cartella interna del profilo/)
    // le cartelle normali del profilo restano buone, anche con un punto più in basso o nel nome
    passa('C:\\Users\\mrossi\\Documents\\.archivio', amb)
    passa('C:\\Users\\mrossi\\Contratti.2026', amb)
    passa('C:\\Users\\Public\\Documents\\Contratti', amb)
  })

  it('la suite che contiene ocr-documenti: no, in nessuna sua parte', () => {
    for (const p of ['D:\\Suite', 'D:\\Suite\\ocr-documenti', 'D:\\Suite\\ocr-documenti\\_lavori\\abc', 'D:\\Suite\\ocr-documenti\\.ocr-cache', 'D:\\Suite\\shared\\suite', 'D:\\Suite\\portale\\data']) {
      rifiuta(p, amb, /suite Cosedil/)
    }
    // accanto alla suite sì: «D:\Suite2» comincia come «D:\Suite» ma è un'altra cartella
    passa('D:\\Suite2\\Contratti', amb)
    passa('D:\\Suite-contratti', amb)
  })

  it('app da sola nella radice di un disco: vietate l\'app e shared, non il disco intero', () => {
    const sola = ambienteRecinto(ENV, { windows: true, profilo: 'C:\\Users\\mrossi', app: 'D:\\ocr-documenti', risolvi: p => p })
    rifiuta('D:\\ocr-documenti\\server', sola, /suite Cosedil/)
    rifiuta('D:\\shared\\suite', sola, /suite Cosedil/)
    passa('D:\\Contratti', sola)
  })

  it('le cartelle dei dati dell\'app spostate altrove (LAVORI_DIR, OCR_CARTELLA_DIR…): no', () => {
    const conDati = pc(undefined, {}, { ...ENV, LAVORI_DIR: 'E:\\ocr\\lavori', OCR_DIR_BANCO: 'E:\\ocr\\banco' })
    rifiuta('E:\\ocr\\lavori\\abc', conDati, /cartella di lavoro di OCR Documenti/)
    rifiuta('E:\\ocr\\banco', conDati, /cartella di lavoro di OCR Documenti/)
    passa('E:\\ocr\\contratti', conDati)
  })

  it('maiuscole, barre e «..» non cambiano la risposta', () => {
    rifiuta('c:\\WINDOWS\\system32', amb, /sistema/)
    rifiuta('C:/Windows/Temp', amb, /sistema/)
    rifiuta('d:\\suite\\OCR-Documenti', amb, /suite Cosedil/)
    rifiuta('C:\\USERS\\MROSSI\\appdata\\Roaming', amb, /cartella interna del profilo/)
    rifiuta('D:\\Contratti\\..\\Suite\\shared', amb, /suite Cosedil/)
    rifiuta('C:\\Users\\mrossi\\Documents\\..\\.ssh', amb, /cartella interna del profilo/)
    // i «..» oltre la radice si fermano alla radice: resta C:\Windows
    rifiuta('C:\\Contratti\\..\\..\\..\\Windows', amb, /sistema/)
    rifiuta('C:\\Contratti\\.\\..\\Windows\\.\\System32', amb, /sistema/)
  })

  it('punti e spazi in coda a un nome (Windows li ignora) non fanno passare', () => {
    rifiuta('C:\\Windows.\\System32', amb, /sistema/)
    rifiuta('C:\\Windows \\System32', amb, /sistema/)
    rifiuta('C:\\Users\\mrossi\\AppData...', amb, /cartella interna del profilo/)
    rifiuta('D:\\Suite. .\\shared', amb, /suite Cosedil/)
  })

  it('percorsi di dispositivo, senza lettera di disco o con «:» in mezzo: rifiutati per forma', () => {
    for (const p of ['\\\\?\\C:\\Windows', '\\\\.\\C:\\Contratti', '//?/C:/Contratti', '\\\\?\\UNC\\server\\contratti', '\\??\\C:\\Contratti']) {
      rifiuta(p, amb, /percorso di dispositivo/)
    }
    for (const p of ['\\Windows', 'C:Contratti', 'Contratti', '..\\Contratti', '\\\\server']) rifiuta(p, amb, /deve iniziare con la lettera del disco/)
    rifiuta('C:\\Windows::$INDEX_ALLOCATION', amb, /contiene «:»/)
    rifiuta('D:\\Contratti:flusso', amb, /contiene «:»/)
    rifiuta('', amb, /Manca il percorso/)
    rifiuta('   ', amb, /Manca il percorso/)
  })
})

describe('cartelle di rete: solo sotto OCR_CARTELLE_PERMESSE', () => {
  it('variabile non impostata: ogni \\\\host\\… è rifiutato, e il messaggio dice come autorizzarlo', () => {
    const amb = pc()
    for (const p of ['\\\\server\\contratti', '\\\\server\\contratti\\2026\\Da leggere', '//server/contratti', '\\\\192.168.1.50\\c$\\Users', '\\\\127.0.0.1\\c$\\Windows', '\\\\host@8080\\dav\\x']) {
      rifiuta(p, amb, /cartella di rete/)
      rifiuta(p, amb, new RegExp(VAR_PERMESSE))
      rifiuta(p, amb, /separato da «;»/)
    }
  })

  it('una cartella di rete non autorizzata si rifiuta SENZA toccare disco né rete', () => {
    // è l'apertura di \\host\… a mandare all'host le credenziali di Windows del server
    const risolvi = vi.fn((p: string) => p)
    const amb = { ...pc(), risolvi }
    rifiuta('\\\\host-di-un-altro\\esca', amb, /cartella di rete/)
    const chiuso = { ...pc('\\\\server\\contratti'), risolvi }
    rifiuta('\\\\host-di-un-altro\\esca\\x', chiuso, /cartella di rete fuori dalle cartelle autorizzate/)
    expect(risolvi).not.toHaveBeenCalled()
  })

  it('con la variabile: passa ciò che sta sotto una radice elencata, e solo quello', () => {
    const amb = pc('\\\\server\\contratti;\\\\nas\\archivio\\ocr')
    for (const p of ['\\\\server\\contratti', '\\\\server\\contratti\\2026\\Da leggere', '\\\\SERVER\\Contratti\\Excel', '//server/contratti/x', '\\\\nas\\archivio\\ocr\\in']) passa(p, amb)
    rifiuta('\\\\server\\contratti-riservati', amb, /fuori dalle cartelle autorizzate/)   // comincia uguale, è un'altra condivisione
    rifiuta('\\\\server\\altro', amb, /fuori dalle cartelle autorizzate/)
    rifiuta('\\\\altro\\contratti', amb, /fuori dalle cartelle autorizzate/)
    rifiuta('\\\\nas\\archivio', amb, /fuori dalle cartelle autorizzate/)                 // sopra la radice
    rifiuta('\\\\nas\\archivio\\ocr\\..\\paghe', amb, /fuori dalle cartelle autorizzate/)
    // i «..» non salgono sopra la condivisione (nemmeno per Windows): si resta sotto la radice autorizzata
    passa('\\\\server\\contratti\\..\\..\\2026', amb)
  })
})

describe('OCR_CARTELLE_PERMESSE come elenco chiuso anche per le cartelle locali', () => {
  const amb = pc('D:\\Contratti; \\\\server\\contratti')

  it('locale sotto una radice sì, locale altrove no (col nome della variabile)', () => {
    passa('D:\\Contratti', amb)
    passa('d:\\contratti\\2026\\Da leggere', amb)
    rifiuta('D:\\ContrattiVecchi', amb, /fuori dalle cartelle autorizzate/)
    rifiuta('E:\\Contratti', amb, new RegExp(`fuori dalle cartelle autorizzate.*${VAR_PERMESSE}`))
    rifiuta('C:\\Users\\mrossi\\Documents\\Contratti', amb, /fuori dalle cartelle autorizzate/)
  })

  it('i rifiuti «sempre» restano anche se la cartella è elencata', () => {
    const largo = pc('C:\\;D:\\;C:\\Windows;C:\\Users\\mrossi;D:\\Suite')
    rifiuta('C:\\', largo, /radice di un disco/)
    rifiuta('C:\\Windows\\Temp', largo, /sistema/)
    rifiuta('C:\\Users\\mrossi', largo, /cartella del profilo/)
    rifiuta('C:\\Users\\mrossi\\.ssh', largo, /cartella interna del profilo/)
    rifiuta('D:\\Suite\\shared', largo, /suite Cosedil/)
    passa('D:\\Contratti', largo)
    passa('C:\\Users\\mrossi\\Documents', largo)
  })

  it('la variabile si legge con spazi, virgolette e voci vuote; maiuscole del nome comprese', () => {
    expect(radiciPermesse(undefined)).toBeNull()
    expect(radiciPermesse('')).toBeNull()
    expect(radiciPermesse(' ; ;')).toBeNull()
    expect(radiciPermesse(' "\\\\server\\a b" ; D:\\Contratti ;; D:\\Contratti')).toEqual(['\\\\server\\a b', 'D:\\Contratti'])
    const minuscola = ambienteRecinto({ ...ENV, ocr_cartelle_permesse: 'D:\\Contratti' }, { windows: true, profilo: 'C:\\Users\\mrossi', app: 'D:\\Suite\\ocr-documenti', risolvi: p => p })
    rifiuta('E:\\Altro', minuscola, /fuori dalle cartelle autorizzate/)
  })

  it('una voce che non è un percorso completo non autorizza niente, e il log di avvio lo dice', () => {
    const sbagliata = pc('Contratti;..\\x')
    rifiuta('D:\\Contratti', sbagliata, /fuori dalle cartelle autorizzate/)
    rifiuta('\\\\server\\contratti', sbagliata, /cartella di rete/)
    expect(descriviRecinto(sbagliata)).toMatch(/nessuna cartella.*voci ignorate.*«Contratti»/)
    expect(descriviRecinto(amb)).toMatch(/solo in «D:\\Contratti», «\\\\server\\contratti»$/)
    expect(descriviRecinto(pc())).toMatch(/non impostata.*cartelle di rete rifiutate/)
  })
})

describe('collegamenti: conta dove porta il percorso, non com\'è scritto', () => {
  it('giunzione da una cartella ammessa verso una vietata: rifiutata, col percorso vero nel messaggio', () => {
    const amb = pc(undefined, { 'D:\\Contratti\\collegamento': 'C:\\Users\\mrossi\\.ssh', 'D:\\Comodo': 'D:\\Suite\\shared\\suite' })
    rifiuta('D:\\Contratti\\collegamento', amb, /cartella interna del profilo/)
    rifiuta('D:\\Contratti\\collegamento', amb, /che porta a «C:\\Users\\mrossi\\\.ssh»/)
    rifiuta('D:\\Comodo\\token', amb, /suite Cosedil/)
    passa('D:\\Contratti\\vera', amb)
  })

  it('nome corto di Windows (PROGRA~1) verso la cartella dei programmi: rifiutato', () => {
    rifiuta('C:\\PROGRA~1\\Qualcosa', pc(undefined, { 'C:\\PROGRA~1': 'C:\\Program Files' }), /programmi installati/)
  })

  it('lettera di un\'unità di rete: è una cartella di rete, passa solo se autorizzata', () => {
    const z = { 'Z:': '\\\\server\\contratti' }
    rifiuta('Z:\\2026', pc(undefined, z), /cartella di rete.*nessuna cartella di rete è autorizzata/)
    rifiuta('Z:\\2026', pc(undefined, z), /che porta a «\\\\server\\contratti\\2026»/)
    // autorizzata scrivendo la radice di rete, o la lettera (che porta lì)
    expect(cartellaPermessa('Z:\\2026', pc('\\\\server\\contratti', z))).toEqual({ ok: true, risolto: '\\\\server\\contratti\\2026' })
    passa('Z:\\2026', pc('Z:\\', z))
    passa('Z:\\2026', pc('Z:\\2026', z))
    rifiuta('Z:\\2026', pc('\\\\server\\altro', z), /fuori dalle cartelle autorizzate/)
    rifiuta('Z:\\2026', pc('D:\\Contratti', z), /fuori dalle cartelle autorizzate/)
  })

  it('collegamento dentro una radice autorizzata che porta fuori: rifiutato', () => {
    const amb = pc('D:\\Contratti', { 'D:\\Contratti\\fuori': 'E:\\Paghe', 'D:\\Contratti\\rete': '\\\\host-di-un-altro\\esca' })
    rifiuta('D:\\Contratti\\fuori', amb, /fuori dalle cartelle autorizzate/)
    rifiuta('D:\\Contratti\\rete\\x', amb, /cartella di rete fuori dalle cartelle autorizzate/)
    passa('D:\\Contratti\\dentro', amb)
  })

  it('la suite dietro una giunzione o le variabili col nome corto: vietata anche la forma vera', () => {
    const amb = ambienteRecinto({ ...ENV, ProgramFiles: 'C:\\PROGRA~1' }, {
      windows: true, profilo: 'C:\\Users\\mrossi', app: 'S:\\Suite\\ocr-documenti',
      risolvi: collegamenti({ 'S:\\Suite': 'E:\\Vera\\Suite', 'C:\\PROGRA~1': 'C:\\Program Files' }),
    })
    rifiuta('E:\\Vera\\Suite\\shared', amb, /suite Cosedil/)
    rifiuta('S:\\Suite\\portale', amb, /suite Cosedil/)
    rifiuta('C:\\Program Files\\x', amb, /programmi installati/)
    passa('E:\\Vera\\Contratti', amb)
  })

  it('se `risolvi` fallisce vale il percorso com\'è scritto, già controllato', () => {
    const amb = { ...pc(), risolvi: () => { throw new Error('disco non pronto') } }
    passa('D:\\Contratti', amb)
    rifiuta('C:\\Windows', amb, /sistema/)
  })
})

describe('le stesse regole con i percorsi POSIX (i test girano anche su Linux)', () => {
  const amb = ambienteRecinto({}, { windows: false, profilo: '/home/mrossi', app: '/opt/suite/ocr-documenti', risolvi: p => p })
  it('radice, sistema, profilo e suite no; il resto sì', () => {
    rifiuta('/', amb, /radice di un disco/)
    rifiuta('/etc/ssl', amb, /cartella di sistema/)
    rifiuta('/home/mrossi', amb, /cartella del profilo/)
    rifiuta('/home/mrossi/.ssh', amb, /cartella interna del profilo/)
    rifiuta('/home/altro/.aws', amb, /cartella interna del profilo/)
    rifiuta('/opt/suite/shared', amb, /suite Cosedil/)
    rifiuta('/srv/contratti/../../etc', amb, /cartella di sistema/)
    rifiuta('contratti', amb, /non è un percorso completo/)
    passa('/srv/contratti', amb)
    passa('/home/mrossi/Documenti/contratti', amb)
    passa('/opt/suite2', amb)
  })
})

// ── Su disco vero ────────────────────────────────────────────────────────────
describe('su disco vero', () => {
  let tmp = ''
  let amb: AmbienteRecinto
  beforeEach(() => {
    // realpath: su macOS e su certi Windows la cartella temporanea è già dietro un collegamento
    tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'recinto-')))
    for (const d of ['contratti', 'vietata/segreti']) fs.mkdirSync(path.join(tmp, d), { recursive: true })
    // PC senza profili né cartelle di sistema: l'unica zona vietata è <tmp>/vietata (le cartelle
    // temporanee su Windows stanno in AppData, che il recinto vero rifiuterebbe in blocco)
    amb = { windows: process.platform === 'win32', vietate: [{ cartella: path.join(tmp, 'vietata'), cosa: 'una cartella vietata per prova' }], profilo: '', caseProfili: [], permesse: null, risolvi: risolviSuDisco }
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('cartella vera ammessa; una giunzione verso la zona vietata no, nemmeno una sua sottocartella che non esiste ancora', () => {
    expect(cartellaPermessa(path.join(tmp, 'contratti'), amb)).toEqual({ ok: true, risolto: path.join(tmp, 'contratti') })
    const giunzione = path.join(tmp, 'contratti', 'comoda')
    // 'junction': su Windows non chiede privilegi; altrove è un collegamento simbolico
    fs.symlinkSync(path.join(tmp, 'vietata', 'segreti'), giunzione, 'junction')
    rifiuta(giunzione, amb, /cartella vietata per prova/)
    rifiuta(path.join(giunzione, 'non-ancora'), amb, /cartella vietata per prova/)
    rifiuta(path.join(tmp, 'contratti', '..', 'vietata'), amb, /cartella vietata per prova/)
  })

  it('elenco chiuso su disco: la giunzione dentro la radice autorizzata che porta fuori è rifiutata', () => {
    fs.mkdirSync(path.join(tmp, 'altrove'))
    fs.symlinkSync(path.join(tmp, 'altrove'), path.join(tmp, 'contratti', 'esce'), 'junction')
    const chiuso = { ...amb, permesse: [path.join(tmp, 'contratti')] }
    passa(path.join(tmp, 'contratti'), chiuso)
    rifiuta(path.join(tmp, 'contratti', 'esce'), chiuso, /fuori dalle cartelle autorizzate/)
    rifiuta(path.join(tmp, 'altrove'), chiuso, /fuori dalle cartelle autorizzate/)
  })

  it('risolviSuDisco: la cartella che non esiste si risolve dal primo antenato che esiste', () => {
    expect(risolviSuDisco(path.join(tmp, 'contratti', 'a', 'b'))).toBe(path.join(tmp, 'contratti', 'a', 'b'))
    fs.symlinkSync(path.join(tmp, 'vietata'), path.join(tmp, 'g'), 'junction')
    expect(risolviSuDisco(path.join(tmp, 'g', 'segreti', 'x'))).toBe(path.join(tmp, 'vietata', 'segreti', 'x'))
  })

  it('il recinto di QUESTO PC: la cartella dell\'app, la suite e il profilo di chi lancia i test sono fuori', () => {
    const vero = ambienteRecinto()
    for (const p of [ROOT, path.join(ROOT, 'server'), path.join(ROOT, '_lavori'), path.dirname(ROOT), path.join(path.dirname(ROOT), 'shared', 'suite')]) {
      rifiuta(p, vero, /suite Cosedil|cartella del profilo|cartella interna del profilo|sistema|programmi installati/)
    }
    rifiuta(os.homedir(), vero, /cartella del profilo|sistema/)
    rifiuta(path.join(os.homedir(), '.ssh'), vero, /cartella interna del profilo|sistema/)
  })

  it.runIf(process.platform === 'win32')('Windows vero: sistema, AppData, nome corto e maiuscole', () => {
    const vero = ambienteRecinto({ ...process.env, [VAR_PERMESSE]: undefined })
    const sistema = process.env.SystemRoot || 'C:\\Windows'
    rifiuta(sistema, vero, /sistema/)
    rifiuta(path.join(sistema.toUpperCase(), 'system32'), vero, /sistema/)
    // nome corto di «Program Files»: c'è solo sui dischi con i nomi 8.3 accesi
    const corto = `${sistema[0]}:\\PROGRA~1`
    if (fs.existsSync(corto)) rifiuta(corto, vero, /programmi installati/)
    rifiuta(path.join(os.homedir(), 'AppData', 'Local', 'Temp'), vero, /cartella interna del profilo|sistema/)
    rifiuta(`${sistema[0]}:\\`, vero, /radice di un disco/)
    // nessun host vero: 127.0.0.1 è questo PC, e il rifiuto arriva prima di aprire qualunque cosa
    rifiuta('\\\\127.0.0.1\\condivisione-che-non-esiste\\x', vero, /cartella di rete/)
  })
})
