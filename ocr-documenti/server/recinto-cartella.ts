// "><(((º> sabusabu <º)))><"
/**
 * RECINTO DELLE CARTELLE DA SCANSIONARE — quali cartelle del PC del server può leggere e
 * scrivere la «scansione di una cartella sul server» (server/cartella.ts).
 *
 * Perché (prove di sicurezza del 30/12/2026): gli unici controlli erano «percorso completo ed
 * esistente». Poi il server legge i file della cartella, li sposta (`fs.rename`), ci scrive
 * Excel, moduli e registro, e i PDF letti si riscaricano dai lavori (server/lavori.ts). Un
 * amministratore dell'app, o chi lo diventava per la falla dell'identità (server/identita.ts),
 * poteva puntarla su qualunque cartella: quelle di sistema, il profilo di Windows con chiavi e
 * credenziali, la cartella della suite con codice e token, oppure `\\host\condivisione` su un
 * host scelto da lui, verso cui il PC del server si autentica in SMB.
 *
 * Le regole, in `cartellaPermessa`:
 *  1. SEMPRE rifiutati, anche se elencati in OCR_CARTELLE_PERMESSE: la radice di un disco;
 *     le cartelle di sistema (%SystemRoot%, %ProgramFiles%, %ProgramFiles(x86)%, %ProgramData%);
 *     la radice del profilo di un utente e, lì dentro, `AppData` e le cartelle che iniziano con
 *     un punto (`.ssh`, `.aws`…); la cartella della suite che contiene `ocr-documenti` (codice,
 *     .env, token) e le cartelle dei dati dell'app spostate altrove (LAVORI_DIR,
 *     OCR_CARTELLA_DIR, OCR_CACHE_DIR, OCR_DIR_BANCO). Sottocartelle comprese.
 *  2. Le cartelle di rete (`\\host\…`, anche raggiunte da una lettera di unità collegata)
 *     passano SOLO sotto una delle radici di OCR_CARTELLE_PERMESSE (elenco separato da «;»).
 *  3. Se OCR_CARTELLE_PERMESSE è impostata vale da elenco chiuso anche per le cartelle locali;
 *     se non lo è, le cartelle locali non vietate restano ammesse come prima.
 *
 * Il controllo si fa due volte: sul percorso com'è scritto, SENZA toccare disco né rete (un
 * `\\host\…` non autorizzato si rifiuta prima che Windows provi ad aprirlo: è quell'apertura a
 * mandare le credenziali), e poi sul percorso vero (`fs.realpathSync.native`: collegamenti,
 * giunzioni, nomi corti come `PROGRA~1`, lettere di unità di rete). Il confronto non distingue
 * maiuscole e risolve i `..`.
 * Si applica quando si salvano le impostazioni (`validaImpostazioni`: contratti E destinazione)
 * e di nuovo a ogni scansione (`scansiona`), così vale anche per le impostazioni salvate prima.
 *
 * L'app gira su Windows; i test girano anche su Linux (CI), dove valgono le stesse regole con
 * i percorsi di lì. `ambiente.windows` sceglie la forma dei percorsi, così le regole di Windows
 * si provano dappertutto.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { ROOT } from './config.ts'

/** Variabile d'ambiente con le radici autorizzate, separate da «;». */
export const VAR_PERMESSE = 'OCR_CARTELLE_PERMESSE'

/** Una cartella dove la scansione non entra mai, e che cos'è (per il messaggio d'errore). */
export interface ZonaVietata { cartella: string; cosa: string }

/** Tutto ciò da cui dipende la risposta: nei test si costruisce a mano, senza disco né rete. */
export interface AmbienteRecinto {
  windows: boolean                  // forma dei percorsi: Windows (lettere di disco, `\\host\…`) o POSIX
  vietate: ZonaVietata[]            // cartelle di sistema, della suite e dei dati dell'app
  profilo: string                   // profilo dell'utente con cui gira il server ('' = regola spenta)
  caseProfili: string[]             // cartelle che contengono i profili (C:\Users)
  permesse: string[] | null         // radici di OCR_CARTELLE_PERMESSE; null = variabile non impostata
  risolvi: (percorso: string) => string   // percorso vero su disco (realpath); l'unica parte che tocca il disco
}

export type EsitoRecinto = { ok: true; risolto: string } | { ok: false; motivo: string }

const COME_AUTORIZZARE = `Per autorizzare una cartella chi amministra il PC del server la aggiunge alla variabile d'ambiente ${VAR_PERMESSE} `
  + `(elenco separato da «;», es. ${VAR_PERMESSE}=\\\\server\\contratti;D:\\Contratti) e riavvia OCR Documenti.`

// ── Forma di confronto ───────────────────────────────────────────────────────
// `chiave`: il percorso in una forma sola (senza `..`, senza barra finale, minuscolo su Windows),
// così «dentro a» è un confronto di testo. La radice di un disco diventa "c:", quella POSIX "".
interface Forma { chiave: string; rete: boolean }

const forma = (percorso: string, windows: boolean): Forma | { errore: string } => {
  const p = percorso.trim()
  if (!windows) {
    if (!p.startsWith('/')) return { errore: `«${p}» non è un percorso completo.` }
    return { chiave: path.posix.normalize(p).replace(/\/+$/, ''), rete: false }
  }
  const s = p.replace(/\//g, '\\')
  // \\?\C:\…, \\.\C:\…, \??\C:\…: forme «di dispositivo» che scavalcano la normalizzazione di
  // Windows e nominano anche volumi e dispositivi. Nessuno le scrive per una cartella di contratti.
  if (/^\\\\[?.]\\/.test(s) || /^\\\?\?\\/.test(s)) {
    return { errore: `«${p}» è un percorso di dispositivo (\\\\?\\…, \\\\.\\…): scrivi il percorso normale della cartella, es. D:\\Contratti.` }
  }
  const n = path.win32.normalize(s)
  const rete = /^\\\\[^\\]+\\[^\\]+/.test(n)
  if (!rete && !/^[a-z]:\\/i.test(n)) {
    return { errore: `«${p}» deve iniziare con la lettera del disco (es. D:\\Contratti) o essere una cartella di rete (\\\\server\\condivisione\\…).` }
  }
  // «:» oltre la lettera del disco = flusso NTFS: "C:\Windows::$INDEX_ALLOCATION" per Windows è
  // ancora la cartella C:\Windows, ma come testo non ci somiglia.
  if ((rete ? n : n.slice(2)).includes(':')) return { errore: `«${p}» contiene «:» fuori dalla lettera del disco: non è il percorso di una cartella.` }
  // Windows ignora punti e spazi in coda a un nome: "C:\Windows." è C:\Windows
  const pezzi = n.split('\\').map(x => x.replace(/[. ]+$/, ''))
  const testa = rete ? 2 : 0   // i due vuoti iniziali di \\host\…
  const chiave = [...pezzi.slice(0, testa), ...pezzi.slice(testa).filter(Boolean)].join('\\').toLowerCase()
  return { chiave, rete }
}

const chiaveDi = (percorso: string, windows: boolean): string | null => {
  const f = forma(percorso, windows)
  return 'errore' in f ? null : f.chiave
}
const dentro = (chiave: string, cartella: string, windows: boolean): boolean =>
  chiave === cartella || chiave.startsWith(cartella + (windows ? '\\' : '/'))
const eRadiceDisco = (chiave: string, windows: boolean): boolean => windows ? /^[a-z]:$/.test(chiave) : chiave === ''

// ── Percorso vero su disco ───────────────────────────────────────────────────
/**
 * Il percorso vero di `p`: collegamenti e giunzioni seguiti, nomi corti (PROGRA~1) e maiuscole
 * come sono su disco, lettera di un'unità di rete tradotta in `\\host\condivisione`. La
 * versione `.native` (quella di Windows) è l'unica che fa tutte e quattro le cose; su certi
 * dischi virtuali fallisce, e allora si ripiega su quella di Node. Se la cartella non esiste
 * ancora si risolve il primo antenato che esiste e si riattacca il resto.
 */
export const risolviSuDisco = (p: string): string => {
  let attuale = p
  let resto = ''
  for (let i = 0; i < 128; i++) {
    try { return path.join(fs.realpathSync.native(attuale), resto) } catch { /* non esiste, o disco virtuale */ }
    try { return path.join(fs.realpathSync(attuale), resto) } catch { /* non esiste: si sale di un livello */ }
    const su = path.dirname(attuale)
    if (su === attuale) break
    resto = path.join(path.basename(attuale), resto)
    attuale = su
  }
  return p
}

// ── Ambiente di questo PC ────────────────────────────────────────────────────
const unici = (voci: (string | undefined)[]): string[] => [...new Set(voci.map(v => String(v ?? '').trim()).filter(Boolean))]

/** Radici scritte in OCR_CARTELLE_PERMESSE: separate da «;», anche fra virgolette. null = non impostata. */
export const radiciPermesse = (valore: string | undefined): string[] | null => {
  const voci = unici(String(valore ?? '').split(';').map(v => v.trim().replace(/^"(.*)"$/, '$1')))
  return voci.length ? voci : null
}

const POSIX_SISTEMA = ['/etc', '/bin', '/sbin', '/usr', '/lib', '/boot', '/dev', '/proc', '/sys', '/root']

/**
 * L'ambiente del recinto letto dalle variabili d'ambiente di questo processo. `opz` serve ai
 * test (e a chi vuole provare le regole di Windows su un altro sistema): senza, vale il PC vero.
 */
export const ambienteRecinto = (
  env: Record<string, string | undefined> = process.env,
  opz: { windows?: boolean; profilo?: string; app?: string; risolvi?: (p: string) => string } = {},
): AmbienteRecinto => {
  const windows = opz.windows ?? process.platform === 'win32'
  const P = windows ? path.win32 : path.posix
  // process.env su Windows non distingue maiuscole, una sua copia sì: si cerca il nome a mano
  const v = (nome: string): string | undefined => {
    const k = Object.keys(env).find(x => x.toLowerCase() === nome.toLowerCase())
    return k ? env[k] : undefined
  }
  const profilo = opz.profilo ?? os.homedir()
  const app = opz.app ?? ROOT
  const vietate: ZonaVietata[] = []
  const aggiungi = (cartelle: (string | undefined)[], cosa: string) => { for (const cartella of unici(cartelle)) vietate.push({ cartella, cosa }) }

  let caseProfili: string[]
  if (windows) {
    // i nomi fissi accanto alle variabili: un processo avviato con un ambiente ridotto (servizio,
    // attività pianificata) può non averle, e il recinto non deve aprirsi per questo
    const disco = (v('SystemDrive') || 'C:').replace(/[\\/]+$/, '')
    aggiungi([v('SystemRoot'), v('windir'), `${disco}\\Windows`], 'una cartella di sistema di Windows')
    aggiungi([v('ProgramFiles'), v('ProgramFiles(x86)'), v('ProgramW6432'), `${disco}\\Program Files`, `${disco}\\Program Files (x86)`], 'la cartella dei programmi installati')
    aggiungi([v('ProgramData'), v('ALLUSERSPROFILE'), `${disco}\\ProgramData`], 'la cartella dei dati dei programmi installati')
    caseProfili = unici([profilo && P.dirname(profilo), `${disco}\\Users`])
  } else {
    aggiungi(POSIX_SISTEMA, 'una cartella di sistema')
    caseProfili = unici([profilo && P.dirname(profilo)])
  }
  // La suite è la cartella che contiene ocr-documenti (accanto ci sono shared/, il portale, le
  // altre app con i loro .env). Se l'app sta da sola nella radice di un disco non si vieta il
  // disco intero: restano l'app e shared/, dove sta il token di servizio.
  const suite = P.dirname(app)
  const suiteERadice = eRadiceDisco(chiaveDi(suite, windows) ?? '', windows)
  aggiungi(suiteERadice ? [app, P.join(suite, 'shared')] : [suite],
    'la cartella dei programmi della suite Cosedil (codice, impostazioni e chiavi)')
  aggiungi(['LAVORI_DIR', 'OCR_CARTELLA_DIR', 'OCR_CACHE_DIR', 'OCR_DIR_BANCO'].map(n => v(n)).map(d => d && P.resolve(d)),
    'una cartella di lavoro di OCR Documenti (lavori, cache, impostazioni)')

  return {
    windows, vietate, profilo, permesse: radiciPermesse(v(VAR_PERMESSE)),
    // la radice di un disco non è una «casa dei profili»: con un profilo in D:\utente ogni
    // cartella di primo livello di D: passerebbe per un profilo
    caseProfili: caseProfili.filter(c => !eRadiceDisco(chiaveDi(c, windows) ?? '', windows)),
    risolvi: opz.risolvi ?? risolviSuDisco,
  }
}

let predefinito: AmbienteRecinto | null = null
/** L'ambiente di questo processo, letto una volta (le variabili d'ambiente non cambiano a server acceso). */
export const ambientePredefinito = (): AmbienteRecinto => (predefinito ??= ambienteRecinto())

/**
 * Una riga per il log di avvio: che cosa dice OCR_CARTELLE_PERMESSE su questo server. Chi la
 * imposta vede subito se una voce è scritta male (un percorso non completo non autorizza niente).
 */
export const descriviRecinto = (amb: AmbienteRecinto = ambientePredefinito()): string => {
  if (amb.permesse === null) return `${VAR_PERMESSE} non impostata: cartelle locali ammesse (tranne sistema, profili e suite), cartelle di rete rifiutate`
  const scartate = amb.permesse.filter(r => 'errore' in forma(r, amb.windows))
  return `${VAR_PERMESSE}: la scansione entra solo in ${amb.permesse.filter(r => !scartate.includes(r)).map(r => `«${r}»`).join(', ') || 'nessuna cartella'}`
    + (scartate.length ? ` — voci ignorate perché non sono percorsi completi: ${scartate.map(r => `«${r}»`).join(', ')}` : '')
}

// ── La regola ────────────────────────────────────────────────────────────────
// Le zone vietate anche nella loro forma vera (una variabile può dire C:\PROGRA~1, la suite può
// stare dietro una giunzione). Calcolate una volta per ambiente; quelle di rete restano come
// sono scritte, per non andare in rete solo per confrontare.
const zoneVere = new WeakMap<AmbienteRecinto, { vietate: { chiave: string; zona: ZonaVietata }[]; profili: string[]; case: string[] }>()
const zone = (amb: AmbienteRecinto, vere: boolean) => {
  const chiavi = (cartella: string): string[] => {
    const f = forma(cartella, amb.windows)
    if ('errore' in f) return []
    if (!vere || f.rete) return [f.chiave]
    let vera: string | null = null
    try { vera = chiaveDi(amb.risolvi(cartella), amb.windows) } catch { /* resta la forma scritta */ }
    return unici([f.chiave, vera ?? undefined])
  }
  const calcola = () => ({
    vietate: amb.vietate.flatMap(zona => chiavi(zona.cartella).map(chiave => ({ chiave, zona }))),
    profili: amb.profilo ? chiavi(amb.profilo) : [],
    case: amb.caseProfili.flatMap(chiavi).filter(c => !eRadiceDisco(c, amb.windows)),
  })
  if (!vere) return calcola()
  let z = zoneVere.get(amb)
  if (!z) { z = calcola(); zoneVere.set(amb, z) }
  return z
}

/**
 * Il motivo del rifiuto, o '' se la cartella passa. `mostrato` è il percorso come va scritto nel
 * messaggio (già fra virgolette); `vero` = seconda passata, sul percorso risolto.
 */
const motivoRifiuto = (f: Forma, mostrato: string, amb: AmbienteRecinto, vero: boolean): string => {
  const w = amb.windows
  const z = zone(amb, vero)
  if (eRadiceDisco(f.chiave, w)) return `${mostrato} è la radice di un disco: scegli una cartella dedicata ai contratti, non il disco intero.`
  const vietata = z.vietate.find(x => dentro(f.chiave, x.chiave, w))
  if (vietata) return `${mostrato} sta in ${vietata.zona.cosa} («${vietata.zona.cartella}»): lì la scansione non può né leggere né scrivere.`

  // Profili di Windows: la radice e le cartelle interne. Vale per il profilo di chi fa girare
  // il server e per quelli che gli stanno accanto (C:\Users\<chiunque>).
  const interna = (nome: string): boolean => (w && nome === 'appdata') || nome.startsWith('.')
  const sep = w ? '\\' : '/'
  const neiProfili = [
    ...z.profili.filter(p => dentro(f.chiave, p, w)).map(p => f.chiave.slice(p.length + 1).split(sep)),
    ...z.case.filter(c => f.chiave !== c && dentro(f.chiave, c, w)).map(c => f.chiave.slice(c.length + 1).split(sep).slice(1)),
  ]
  for (const sotto of neiProfili) {
    if (!sotto[0]) return `${mostrato} è la cartella del profilo di un utente: scegli una sua sottocartella dedicata ai contratti (es. Documenti\\Contratti).`
    if (interna(sotto[0])) return `${mostrato} sta in una cartella interna del profilo di un utente (AppData, o una che inizia con un punto come .ssh): lì ci sono impostazioni e chiavi, non contratti.`
  }

  // Cartelle di rete ed elenco chiuso. Nella prima passata (percorso com'è scritto) una cartella
  // locale non si giudica ancora: può essere la lettera di un'unità di rete autorizzata.
  if (!f.rete && (amb.permesse === null || !vero)) return ''
  const radici = (amb.permesse ?? []).map(r => ({ scritta: r, f: forma(r, w) }))
    .filter((r): r is { scritta: string; f: Forma } => !('errore' in r.f))
  if (radici.some(r => dentro(f.chiave, r.f.chiave, w))) return ''
  if (vero) {
    // radici scritte con una lettera di unità di rete o dietro una giunzione: si confronta la forma vera
    for (const r of radici) {
      if (r.f.rete) continue
      let vera: string | null = null
      try { vera = chiaveDi(amb.risolvi(r.scritta), w) } catch { /* radice non raggiungibile: non autorizza niente */ }
      if (vera && dentro(f.chiave, vera, w)) return ''
    }
  }
  if (f.rete) {
    return `${mostrato} è una cartella di rete`
      + (amb.permesse === null ? ` e nessuna cartella di rete è autorizzata su questo server. ` : ` fuori dalle cartelle autorizzate (${amb.permesse.join('; ')}). `)
      + COME_AUTORIZZARE
  }
  return `${mostrato} è fuori dalle cartelle autorizzate (${(amb.permesse ?? []).join('; ')}). ${COME_AUTORIZZARE}`
}

/**
 * Dice se la scansione sul server può usare `percorso` (come cartella dei contratti o di
 * destinazione). `risolto` è il percorso vero su disco: è quello che `scansiona` usa per leggere
 * e scrivere, così ciò che si controlla e ciò che si apre sono la stessa cartella.
 * `motivo` è una frase in italiano per l'amministratore, che dice perché e come si autorizza.
 */
export const cartellaPermessa = (percorso: string, amb: AmbienteRecinto = ambientePredefinito()): EsitoRecinto => {
  const scritto = String(percorso ?? '').trim()
  if (!scritto) return { ok: false, motivo: 'Manca il percorso della cartella.' }
  const f = forma(scritto, amb.windows)
  if ('errore' in f) return { ok: false, motivo: f.errore }
  // 1) com'è scritto: niente disco, niente rete
  const subito = motivoRifiuto(f, `«${scritto}»`, amb, false)
  if (subito) return { ok: false, motivo: subito }
  // 2) dov'è davvero
  let risolto = scritto
  try { risolto = amb.risolvi(scritto) } catch { /* resta com'è scritto: già controllato sopra */ }
  const fv = forma(risolto, amb.windows)
  if ('errore' in fv) return { ok: false, motivo: fv.errore }
  const mostrato = fv.chiave === f.chiave ? `«${scritto}»` : `«${scritto}» (che porta a «${risolto}»)`
  const dopo = motivoRifiuto(fv, mostrato, amb, true)
  if (dopo) return { ok: false, motivo: dopo }
  return { ok: true, risolto }
}
