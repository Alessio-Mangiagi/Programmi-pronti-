// Elenchi ufficiali Alyante (cartella Elenchi/) e aggancio dei valori estratti ai
// codici esatti: divisione, condizioni di pagamento, commessa, conto, FAM/SFAM.
import path from 'path'
import * as XLSX from 'xlsx'
import { readdirSync, readFileSync, watch } from 'fs'
import { createRequire } from 'module'
import { ROOT } from './config.ts'
import {
  COMMESSA_RE, HA_FORMA_COMMESSA, candidatiCommessa, commessaDaCandidati, famSfamDaTipologia,
  type Elenchi, type VoceElenco, type VoceFamiglia,
} from '../src/lib/elenchi.ts'

export { COMMESSA_RE, HA_FORMA_COMMESSA }
export type { Elenchi, VoceElenco, VoceFamiglia }

export const ELENCHI_DIR = path.join(ROOT, 'Elenchi')

export const trovaFileElenco = (pattern: RegExp): string | null => {
  try {
    const nome = readdirSync(ELENCHI_DIR).find(n => pattern.test(n))
    return nome ? path.join(ELENCHI_DIR, nome) : null
  } catch { return null }
}

export const righeFoglio = (file: string, nomeFoglio?: string): unknown[][] => {
  // XLSX.read su buffer: readFile non è disponibile con import ESM (nessun binding fs)
  const wb = XLSX.read(readFileSync(file))
  const foglio = nomeFoglio && wb.SheetNames.includes(nomeFoglio) ? nomeFoglio : wb.SheetNames[0]
  return XLSX.utils.sheet_to_json(wb.Sheets[foglio], { header: 1, defval: '' }) as unknown[][]
}

export const loadElenchi = (): Elenchi => {
  const el: Elenchi = { divisioni: [], condPagamento: [], ditte: [], commesse: [], pianoConti: [], famiglie: [] }
  const s = (v: unknown) => String(v ?? '').trim()
  const carica = (nome: string, pattern: RegExp, fn: (file: string) => void) => {
    const file = trovaFileElenco(pattern)
    if (!file) { console.warn(`[Elenchi] file "${nome}" non trovato in ${ELENCHI_DIR}`); return }
    try { fn(file) } catch (e) { console.warn(`[Elenchi] errore su ${nome}:`, (e as Error).message) }
  }

  carica('DIVISIONE', /^DIVISIONE.*\.xlsx$/i, file => {
    for (const r of righeFoglio(file)) {
      if (!s(r[0]) || /^codice$/i.test(s(r[0]))) continue
      el.divisioni.push({ codice: s(r[0]).padStart(2, '0'), descrizione: s(r[1]) })
    }
  })

  carica('DITTA', /^DITTA.*\.xlsx$/i, file => {
    for (const r of righeFoglio(file)) {
      const m = s(r[0]).match(/^(\d+)\s*-\s*(.+)$/)   // righe tipo "2 - COSEDIL S.p.A."
      if (m) el.ditte.push({ codice: Number(m[1]), nome: m[2].trim() })
    }
  })

  carica('RIPARTIZIONE COMMESSE', /RIPARTIZIONE\s+COMMESSE.*\.xlsx$/i, file => {
    for (const r of righeFoglio(file, 'Foglio1')) {
      const cod = s(r[4])
      if (!cod || /^cod/i.test(cod)) continue                 // salta header ripetuti
      el.commesse.push({ codice: cod, descrizione: s(r[5]) })
    }
  })

  carica('Piano dei conti', /Piano\s+dei\s+conti.*\.xlsx$/i, file => {
    for (const r of righeFoglio(file, 'Ordine Alfabetico VdS')) {
      const cod = s(r[1])
      if (!/^\d{3}$/.test(cod) || !s(r[2])) continue          // solo voci con codice a 3 cifre e descrizione
      el.pianoConti.push({ codice: cod, descrizione: s(r[2]) })
    }
  })

  carica('famiglia e sottofamiglia', /famiglia.*\.xlsx$/i, file => {
    for (const r of righeFoglio(file)) {
      if (!s(r[0]) || /^fam\.?$/i.test(s(r[0]))) continue
      el.famiglie.push({ fam: s(r[0]), descrFam: s(r[1]), sfam: s(r[2]), descrSfam: s(r[3]) })
    }
  })

  carica('cond_pagamento.json', /^cond_pagamento\.json$/i, file => {
    const dati = JSON.parse(readFileSync(file, 'utf8')) as VoceElenco[]
    el.condPagamento = dati.map(v => ({ codice: String(v.codice), descrizione: String(v.descrizione ?? '') }))
  })

  return el
}

// Oggetto UNICO e stabile: gli altri moduli lo importano per riferimento, quindi una
// ricarica lo aggiorna sul posto (Object.assign) invece di sostituirlo.
export const ELENCHI: Elenchi = loadElenchi()
const logElenchi = () => console.log(`[Elenchi] divisioni:${ELENCHI.divisioni.length} condPag:${ELENCHI.condPagamento.length} ditte:${ELENCHI.ditte.length} commesse:${ELENCHI.commesse.length} (${statoCommesse.fonte}) pianoConti:${ELENCHI.pianoConti.length} famiglie:${ELENCHI.famiglie.length}`)

// ── Commesse di Alyante dal Ponte Trimble (23/12/2026, shared/suite CONTRATTI § 16) ──
// L'elenco delle commesse non dipende piu' solo dall'Excel «RIPARTIZIONE COMMESSE»
// (aggiornato a mano, ogni tanto): le commesse APERTE arrivano da Alyante attraverso il
// Ponte Trimble, l'unica app della suite collegata a SQL Server, in sola lettura. Codici
// nella forma di Alyante (195-137_4), come nell'Excel e nei contratti. L'elenco usato e'
// l'unione: prima quelle del Ponte, poi le righe dell'Excel che il Ponte non ha (una
// commessa chiusa in Alyante ma ancora nei contratti in lavorazione resta riconosciuta).
// Ponte spento o irraggiungibile = resta l'Excel, senza errori; OCR non accende il Ponte.
// OCR_COMMESSE_PONTE=0 lo esclude; OCR_COMMESSE_PONTE_MIN (default 30) = ogni quanto riprovare.
type ChiediGestionali = (percorso: string, opzioni?: Record<string, unknown>) => Promise<{ commesse?: Array<{ codice?: unknown; descrizione?: unknown }> }>
const richiedi = createRequire(import.meta.url)
let chiediAlPonte: ChiediGestionali = (percorso, opzioni) =>
  (richiedi('../../shared/suite/suite_link.js') as { gestionali: ChiediGestionali }).gestionali(percorso, opzioni)
/** Solo per i test: sostituisce la chiamata al Ponte. */
export const _usaPonte = (fn: ChiediGestionali): void => { chiediAlPonte = fn }

/** Da dove vengono le commesse in uso: 'excel' oppure 'ponte+excel', con l'ora dell'ultimo aggiornamento riuscito. */
export const statoCommesse: { fonte: 'excel' | 'ponte+excel'; dalPonte: number; aggiornate: string | null; errore: string } =
  { fonte: 'excel', dalPonte: 0, aggiornate: null, errore: '' }
let commesseExcel: VoceElenco[] = ELENCHI.commesse
let commesseDalPonte: VoceElenco[] = []

/** Unione senza doppioni (codice senza differenze di maiuscole): vince la prima lista. */
export const unisciCommesse = (prima: VoceElenco[], poi: VoceElenco[]): VoceElenco[] => {
  const visti = new Set<string>()
  const out: VoceElenco[] = []
  for (const c of [...prima, ...poi]) {
    const k = c.codice.trim().toUpperCase()
    if (!k || visti.has(k)) continue
    visti.add(k)
    out.push(c)
  }
  return out
}

const applicaCommesse = () => {
  ELENCHI.commesse = commesseDalPonte.length ? unisciCommesse(commesseDalPonte, commesseExcel) : commesseExcel
  statoCommesse.fonte = commesseDalPonte.length ? 'ponte+excel' : 'excel'
}

/**
 * Chiede al Ponte le commesse aperte di Alyante e aggiorna ELENCHI.commesse sul posto.
 * true = aggiornate; false = Ponte escluso o non raggiungibile (resta l'elenco di prima).
 * Non solleva mai: l'OCR deve funzionare anche senza il Ponte.
 */
export const aggiornaCommesseDalPonte = async (): Promise<boolean> => {
  if (process.env.OCR_COMMESSE_PONTE === '0') return false
  try {
    const r = await chiediAlPonte('commesse', { parametri: { aperte: 1, max: 5000 }, accendiSeSpento: false, timeout: 20_000 })
    const lista = (r?.commesse ?? [])
      .map(c => ({ codice: String(c.codice ?? '').trim(), descrizione: String(c.descrizione ?? '').trim() }))
      .filter(c => c.codice)
    if (!lista.length) throw new Error('il Ponte non ha restituito commesse')
    commesseDalPonte = unisciCommesse(lista, [])  // una commessa compare una volta per ditta
    statoCommesse.dalPonte = commesseDalPonte.length
    statoCommesse.aggiornate = new Date().toISOString()
    statoCommesse.errore = ''
    applicaCommesse()
    return true
  } catch (e) {
    // si tengono le ultime commesse avute dal Ponte (se c'erano): meglio un elenco di 30 minuti fa che il solo Excel
    statoCommesse.errore = (e as Error).message || String(e)
    return false
  }
}

applicaCommesse()
logElenchi()
// All'avvio e poi a intervalli: mai nei test (VITEST), che usano _usaPonte.
if (!process.env.VITEST && process.env.OCR_COMMESSE_PONTE !== '0') {
  const giro = () => aggiornaCommesseDalPonte().then(ok => {
    if (ok) logElenchi()
    else if (statoCommesse.errore) console.warn(`[Elenchi] commesse dal Ponte Trimble non disponibili (${statoCommesse.errore}): uso ${statoCommesse.fonte}`)
  })
  void giro()
  const minuti = Math.max(5, Number(process.env.OCR_COMMESSE_PONTE_MIN) || 30)
  setInterval(giro, minuti * 60_000).unref()
}

// Cache dei calcoli derivati dagli elenchi (token per il fuzzy, caratteristiche delle
// condizioni di pagamento): si svuotano a ogni ricarica.
const cacheTokens = new WeakMap<VoceElenco[], Set<string>[]>()
let cacheCondFeatures = new Map<string, ReturnType<typeof condFeatures>>()

// Rilegge gli xlsx della cartella Elenchi/ senza riavviare il server: prima un file
// aggiornato (nuova commessa, nuova ditta) restava invisibile fino al riavvio.
export const ricaricaElenchi = (): Elenchi => {
  Object.assign(ELENCHI, loadElenchi())
  commesseExcel = ELENCHI.commesse
  applicaCommesse()  // le commesse avute dal Ponte restano: l'Excel riletto si aggiunge
  cacheCondFeatures = new Map()
  logElenchi()
  return ELENCHI
}

// Ricarica automatica quando cambia un file in Elenchi/ (debounce: Excel scrive in più
// passi). fs.watch può non essere disponibile (cartella su rete): in tal caso resta la
// ricarica manuale via POST /api/elenchi/ricarica.
let timerRicarica: ReturnType<typeof setTimeout> | null = null
try {
  watch(ELENCHI_DIR, { persistent: false }, () => {
    if (timerRicarica) clearTimeout(timerRicarica)
    timerRicarica = setTimeout(() => { timerRicarica = null; ricaricaElenchi() }, 1500)
  })
} catch { /* nessun watch: ricarica manuale */ }

// ── Matching fuzzy generico su descrizione (token Dice, senza accenti/punteggiatura) ──
export const normTxt = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFD')
  .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
export const tokenSet = (v: unknown) => new Set(normTxt(v).split(' ').filter(w => w.length > 2))
export const diceSim = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0
  let hit = 0
  for (const t of a) if (b.has(t)) hit++
  return 2 * hit / (a.size + b.size)
}
// I token delle descrizioni d'elenco si calcolano una volta per lista (WeakMap: una
// lista sostituita dalla ricarica sparisce da sola). Prima si rifacevano a ogni chiamata
// per ogni voce: sul piano dei conti erano migliaia di normalizzazioni per campo.
const tokensDi = (lista: VoceElenco[]): Set<string>[] => {
  let t = cacheTokens.get(lista)
  if (!t || t.length !== lista.length) { t = lista.map(v => tokenSet(v.descrizione)); cacheTokens.set(lista, t) }
  return t
}
export const migliorePerDescrizione = (valore: unknown, lista: VoceElenco[], soglia: number): VoceElenco | null => {
  const t = tokenSet(valore)
  const tl = tokensDi(lista)
  let best: VoceElenco | null = null, bs = 0
  for (let i = 0; i < lista.length; i++) {
    const sc = diceSim(t, tl[i])
    if (sc > bs) { bs = sc; best = lista[i] }
  }
  return bs >= soglia ? best : null
}

// ── COMMESSA dalle premesse del contratto ──
// Molti contratti non scrivono il codice commessa da nessuna parte: lo dicono con le
// parole nelle premesse ("…l'esecuzione dei lavori per la costruzione dei depositi di
// Staglieno e Gavette…") e l'elenco RIPARTIZIONE COMMESSE ha la stessa descrizione,
// abbreviata ("Comune GE - COSTRUZ. DEI DEPOSITI DI STAGLIENO E GAVETTE"). Misura del
// 09/11/2026: 4 PROGETTO vuoti su 31 si recuperano così (Staglieno ×2, Polo della
// memoria, Ragusana Lotto 4).
// Punteggio = quota del "peso" delle parole della descrizione ritrovate nel testo. Il
// peso è l'IDF sull'elenco: "ANAS" o "LOTTO" stanno in decine di commesse e contano poco,
// "STAGLIENO" o "RAGUSANA" in una sola e decidono. Una parola dell'elenco vale ritrovata
// anche come inizio di una parola del testo, perché l'elenco tronca ("COSTRUZ.", "Sicili").
// Si accetta solo una vincitrice netta: meglio PROGETTO vuoto da compilare che una
// commessa sbagliata, che in Alyante sposta i costi su un altro cantiere.
const SOGLIA_PREMESSE = 0.7
const MARGINE_PREMESSE = 0.2
const paroleCommessa = (descrizione: string): string[] =>
  [...new Set(normTxt(descrizione).split(' ').filter(w => w.length >= 4 && !/^\d+$/.test(w)))]
const pesiCommesse = new WeakMap<VoceElenco[], { parole: string[][]; idf: Map<string, number> }>()
const indiceCommesse = (commesse: VoceElenco[]) => {
  let x = pesiCommesse.get(commesse)
  if (!x || x.parole.length !== commesse.length) {
    const parole = commesse.map(c => paroleCommessa(c.descrizione))
    const df = new Map<string, number>()
    for (const ps of parole) for (const p of ps) df.set(p, (df.get(p) ?? 0) + 1)
    const idf = new Map([...df].map(([p, n]) => [p, Math.log((commesse.length + 1) / n)]))
    x = { parole, idf }
    pesiCommesse.set(commesse, x)
  }
  return x
}
export const commessaDaPremesse = (testo: string, commesse: VoceElenco[] = ELENCHI.commesse): string => {
  if (!commesse.length || !testo) return ''
  const parole = new Set(normTxt(testo).split(' '))
  const lunghe = [...parole].filter(w => w.length >= 5)
  const presente = (p: string) => parole.has(p) || (p.length >= 5 && lunghe.some(w => w.startsWith(p)))
  const { parole: perCommessa, idf } = indiceCommesse(commesse)
  // Serve almeno una parola RARA (in non più di 2 commesse dell'elenco) ritrovata: due
  // parole comuni bastavano a dare il 100% ("CATANIA - C.SO SICILIA" su ogni contratto
  // siciliano che nomina Catania e la Sicilia, misurato su MADA).
  const rara = Math.log((commesse.length + 1) / 2)
  const punti = perCommessa.map(ps => {
    const trovate = ps.filter(presente)
    if (!trovate.some(p => (idf.get(p) ?? 0) >= rara)) return 0
    const tot = ps.reduce((s, p) => s + (idf.get(p) ?? 0), 0)
    const trovato = trovate.reduce((s, p) => s + (idf.get(p) ?? 0), 0)
    return tot > 0 ? trovato / tot : 0
  })
  const ordine = punti.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0])
  const [primo, secondo] = ordine
  if (!primo || primo[0] < SOGLIA_PREMESSE) return ''
  if (secondo && primo[0] - secondo[0] < MARGINE_PREMESSE) return ''
  return commesse[primo[1]].codice
}

// ── DIVISIONE → codice esatto a 2 cifre (es. "03") ──
// Prima la tipologia contratto (mappa deterministica), poi codice già presente, poi fuzzy.
// L'ORDINE conta: "prestazion" è l'ultimo perché compare anche dentro le altre
// tipologie ("prestazioni in subappalto" è un subappalto, 03, non un 06).
export const DIVISIONE_BY_TIPOLOGIA: [RegExp, string][] = [
  // "Passivo a Misura" è la tipologia dei servizi (trasporti, consulenze, incarichi):
  // la loro divisione è 08, come nei moduli compilati dal PDF (TMT, Contratto_fornitura)
  [/passivo\s+a\s+misura/i, '08'],
  [/fornitura\s+e\s+posa/i, '02'],
  [/subappalt/i, '03'],
  [/nolo\s+a\s+caldo/i, '04'],
  [/nolo\s+a\s+freddo|nolo\s+infragrupp/i, '05'],
  [/cottim/i, '07'],
  [/subaffid/i, '08'],
  [/progettist/i, '09'],
  [/prestazion/i, '06'],
]
export const matchDivisione = (divisione: unknown, tipologia: unknown): string => {
  const cur = String(divisione ?? '').trim()
  if (cur) {
    const comeCodice = ELENCHI.divisioni.find(d => Number(d.codice) === Number(cur))
    if (comeCodice && /^\d+$/.test(cur)) return comeCodice.codice
  }
  for (const [re, code] of DIVISIONE_BY_TIPOLOGIA) {
    if (re.test(String(tipologia ?? '')) || re.test(cur)) return code
  }
  const fz = migliorePerDescrizione(cur, ELENCHI.divisioni, 0.5)
  return fz ? fz.codice : cur
}

// ── COND. PAGAMENTO → codice esatto dall'elenco Alyante ──
// Confronto per caratteristiche: scadenze in giorni, strumento (BB/RB/TR/RD/RID), DF/FM.
// Match accettato solo se giorni + strumento coincidono (score ≥ 5) — altrimenti si
// conserva il testo estratto (meglio testo originale che codice sbagliato).
export const condFeatures = (testo: string) => {
  const giorni = new Set<number>()
  for (const m of testo.matchAll(/(\d{1,3})(?!\s*%|\d)/g)) {
    const n = Number(m[1])
    if (n >= 5 && n <= 400 && n % 5 === 0) giorni.add(n)
  }
  const strumento =
    /\brb\b|ri\.?\s?ba|ricevut[ae]\s+bancari/i.test(testo) ? 'RB' :
    /\btr\b|tratt[ae]\b/i.test(testo) ? 'TR' :
    /\brid\b|interbancario/i.test(testo) ? 'RID' :
    /\brd\b|rimessa\s+dirett/i.test(testo) ? 'RD' :
    /\bbb\b|b\.b\.|bonific/i.test(testo) ? 'BB' : ''
  const fm = /fm\b|fine\s*mese/i.test(testo)
  const df = /df\b|data\s*fattura|d\.f\./i.test(testo)
  const scadenza = /dffm|d\.f\.f\.m/i.test(testo) || (fm && df) ? 'DFFM' : fm ? 'FM' : df ? 'DF' : ''
  const acconto = /\bacc\b|acc\.|acconto|anticip|\d\s*%/i.test(testo)
  const pctAcconto = Number(testo.match(/(\d{1,2})\s*%/)?.[1] ?? 0)   // % del primo acconto (0 = nessuno)
  return { giorni, strumento, scadenza, acconto, pctAcconto }
}
export const matchCondPagamento = (valore: unknown): string => {
  const cur = String(valore ?? '').trim()
  if (!cur) return cur
  const comeCodice = ELENCHI.condPagamento.find(c => c.codice.toUpperCase() === cur.toUpperCase())
  if (comeCodice) return comeCodice.codice
  const f = condFeatures(cur)
  if (!f.giorni.size) {
    // niente scadenze in giorni ("pagamento anticipato", "contanti"…) → fuzzy su descrizione
    const fz = migliorePerDescrizione(cur, ELENCHI.condPagamento, 0.6)
    return fz ? fz.codice : cur
  }
  // solo giorni, senza strumento né scadenza ("30 GG" pescato in una clausola qualsiasi):
  // troppo poco per scegliere fra bonifico, ricevuta e tratta → resta il testo, da
  // completare a mano, invece di un codice a caso (prima "30 GG" diventava 111 = tratta)
  if (!f.strumento && !f.scadenza) return cur
  let best: VoceElenco | null = null, bs = 0
  for (const c of ELENCHI.condPagamento) {
    let g = cacheCondFeatures.get(c.codice)
    if (!g) { g = condFeatures(c.descrizione); cacheCondFeatures.set(c.codice, g) }
    let sc = 0
    const stessiGiorni = f.giorni.size === g.giorni.size && [...f.giorni].every(n => g.giorni.has(n))
    if (stessiGiorni) sc += 4
    else if (g.giorni.size && [...f.giorni].every(n => g.giorni.has(n))) sc += 2
    if (f.strumento && f.strumento === g.strumento) sc += 2
    if (f.scadenza && f.scadenza === g.scadenza) sc += 1
    // acconto presente/assente deve coincidere (evita "BB 60 DFFM" → "acc. 20% BB 60 DFFM"),
    // e a parità di presenza vince la stessa percentuale (acc. 30% ≠ acc. 50%)
    sc += f.acconto === g.acconto ? 1 : -2
    if (f.pctAcconto && f.pctAcconto === g.pctAcconto) sc += 1
    if (sc > bs) { bs = sc; best = c }
  }
  return best && bs >= 5 ? best.codice : cur
}

// ── COMMESSA/PROGETTO → codice esatto dall'elenco RIPARTIZIONE COMMESSE ──
// Candidati "NNN-NNN[_suffisso]" da codice_progetto / codice contratto / oggetto,
// agganciati all'elenco (regole in src/lib/elenchi.ts). Fallback: fuzzy su descrizione.
export const matchCommessa = (t: Record<string, unknown>): string => {
  // "><(((º> sabusabu <º)))><"
  // codice dell'elenco scritto per intero, anche senza la forma NNN-NNN ("101" = sede di
  // Acireale): prima veniva svuotato perché non aveva la forma di una commessa
  const esatta = ELENCHI.commesse.find(c => c.codice.toUpperCase() === String(t.codice_progetto ?? '').trim().toUpperCase())
  if (esatta) return esatta.codice
  const hit = commessaDaCandidati(candidatiCommessa(t.codice_progetto, t.codice, t.oggetto), ELENCHI.commesse)
  if (hit) return hit
  const fz = migliorePerDescrizione(t.oggetto, ELENCHI.commesse, 0.5)
  return fz ? fz.codice : ''
}

// ── CONTO → codice voce di spesa dal Piano dei conti ──
export const matchConto = (valore: unknown): string => {
  const cur = String(valore ?? '').trim()
  if (!cur) return cur
  const cifre = cur.replace(/\D/g, '')
  const codice = cifre.length >= 3 ? cifre.slice(-3) : ''   // "1.101" → "101"
  const perCodice = ELENCHI.pianoConti.find(c => c.codice === codice)
  if (perCodice) return perCodice.codice
  const fz = migliorePerDescrizione(cur, ELENCHI.pianoConti, 0.6)
  return fz ? fz.codice : cur
}

// ── FAM/SFAM → validazione contro l'elenco ufficiale famiglie/sottofamiglie ──
// Sottofamiglia valida → famiglia coerente dall'elenco. Codici non in elenco → svuotati
// (in Alyante un codice inventato blocca l'import; meglio cella vuota da compilare).
export const matchFamSfam = (fam: unknown, sfam: unknown): [string, string] => {
  const f = String(fam ?? '').trim().toUpperCase()
  const sf = String(sfam ?? '').trim().toUpperCase()
  const perSfam = ELENCHI.famiglie.find(x => x.sfam.toUpperCase() === sf)
  if (perSfam) return [perSfam.fam, perSfam.sfam]
  const famValida = ELENCHI.famiglie.some(x => x.fam.toUpperCase() === f)
  return [famValida ? f : '', '']
}

// Applica tutte le normalizzazioni a un oggetto ALYANTE. Ogni elenco agisce solo se
// caricato (file mancante → il campo resta com'è, nessun dato azzerato).
export const normalizzaConElenchi = (a: Record<string, unknown>): void => {
  const t = a.testata as Record<string, unknown> | undefined
  if (t) {
    if (ELENCHI.divisioni.length && (t.divisione || t.tipologia_contratto)) {
      t.divisione = matchDivisione(t.divisione, t.tipologia_contratto)
    }
    if (ELENCHI.condPagamento.length && t.cond_pagamento) {
      t.cond_pagamento = matchCondPagamento(t.cond_pagamento)
    }
    if (ELENCHI.commesse.length) {
      const commessa = matchCommessa(t)
      // Nessuna corrispondenza E il valore letto non ha nemmeno la forma di una
      // commessa ("NNN-NNN") → non è un progetto: la sigla del modello ("FORPOS-2025-0")
      // o un frammento di scansione. Come per FAM/SFAM, cella vuota da compilare è
      // meglio di un codice inventato che in Alyante blocca l'import.
      if (commessa) t.codice_progetto = commessa
      else if (t.codice_progetto && !HA_FORMA_COMMESSA.test(String(t.codice_progetto))) t.codice_progetto = ''
    }
    // Regola maschera ufficiale: EPU (elenco prezzi) = PROGETTO, sempre.
    if (t.codice_progetto) t.elenco_prezzi = t.codice_progetto
  }
  if (ELENCHI.pianoConti.length && Array.isArray(a.righe)) {
    for (const r of a.righe as Record<string, unknown>[]) if (r.conto) r.conto = matchConto(r.conto)
  }
  if (ELENCHI.famiglie.length && Array.isArray(a.anagrafiche_articoli)) {
    for (const an of a.anagrafiche_articoli as Record<string, unknown>[]) {
      const [f, sf] = matchFamSfam(an.famiglia, an.sottofamiglia)
      an.famiglia = f
      an.sottofamiglia = sf
    }
  }
}

// Normalizza il risultato JSON (oggetto singolo o array multipagina). Non parsabile → invariato.
export const normalizzaRisultatoAlyante = (result: string): string => {
  try {
    const parsed = JSON.parse(result) as Record<string, unknown> | Record<string, unknown>[]
    if (Array.isArray(parsed)) parsed.forEach(p => normalizzaConElenchi(p))
    else normalizzaConElenchi(parsed)
    return JSON.stringify(parsed, null, 2)
  } catch { return result }
}

// ── Classificazione FAM/SFAM (da "PROCEDURA INSERIMENTO CONTRATTI ALYANTE", N.B. famiglie/sottofamiglie) ──
// Fallback deterministico quando l'LLM non assegna famiglia/sottofamiglia: prima dalla tipologia
// di contratto, poi (per le forniture) sottofamiglia A4xx da parole chiave. ['',''] se incerto.
export const FAM_BY_KEYWORD: [RegExp, string, string][] = [
  [/acciaio|\bferro\b|tondin|gabbie per arm|rete elettrosald|\bbarre\b|b450/i, 'A', 'A401'],
  [/carpenter|opere in ferro|profilat|lamier/i, 'A', 'A402'],
  [/calce|cemento|conglomerat|calcestruzz|bitum|\bmalt[ae]\b|legant/i, 'A', 'A408'],
  [/inerti|pietrame|ghiaia|sabbia|\bmisto\b|aridi|stabilizzat|tout.?venant/i, 'A', 'A412'],
  [/geotessil|geotessut|tessuto non tessut|\btnt\b|\bteli\b|isolant|impermeabil|guaina/i, 'A', 'A411'],
  [/tubazion|\btubi\b|\btubo\b|pezzi special|pozzett/i, 'A', 'A425'],
  [/legname|\blegno\b|tavolam|fenolic/i, 'A', 'A417'],
  [/\bmarmi\b|pietr[ae] natural|granit|travertin/i, 'A', 'A418'],
  [/infiss|vetr[oi]|serrament/i, 'A', 'A413'],
  [/intonac|rasant/i, 'A', 'A414'],
  [/lateriz|muratur|tramezz|blocch|matton/i, 'A', 'A415'],
  [/vernic|coloritur|pittur|\bsmalt[oi]\b/i, 'A', 'A409'],
  [/segnaletic/i, 'A', 'A404'],
  [/\bdpi\b|anticadut|parapett|imbrag/i, 'A', 'A403'],
  [/impiant|elettric|idraulic|condizionament|antincend/i, 'A', 'A406'],
  [/addittiv|additiv|\bresin|chimic|disarmant/i, 'A', 'A407'],
  [/paviment|rivestiment|piastrell/i, 'A', 'A423'],
  [/prefabbricat/i, 'A', 'A424'],
  [/consolidament|micropal|tirant|jet.?grouting|gabbion/i, 'A', 'A421'],
  [/asfalt|tappet|\bbinder\b|pavimentazione stradal|sovrastruttur/i, 'A', 'A420'],
  [/carburant|gasolio|benzina/i, 'A', 'A405'],
  [/trasport/i, 'C', 'C102'],
  [/smaltiment|rifiut|discaric|conferiment/i, 'C', 'C104'],
  [/\bprove\b|sondagg|carotagg/i, 'C', 'C103'],
  [/indagini geolog|geotecnic/i, 'C', 'C105'],
]
export const classifyFamSfam = (tipologia?: string, descrArticolo?: string, descrContratto?: string): [string, string] => {
  const tip = `${tipologia ?? ''} ${descrContratto ?? ''}`.toLowerCase()
  const daTipologia = famSfamDaTipologia(tip)
  if (daTipologia) return daTipologia
  for (const src of [descrArticolo ?? '', descrContratto ?? '']) {
    for (const [re, fam, sfam] of FAM_BY_KEYWORD) if (re.test(src)) return [fam, sfam]
  }
  if (/fornitur|material|acquist/.test(tip)) return ['A', '']
  return ['', '']
}

// ─────────────────────────────────────────────────────────────────────────────
// STRUCTURING DETERMINISTICO (senza LLM) · testo OCR Tesseract → JSON
// Regex/euristiche su contratti edili italiani. I campi non trovati restano
// vuoti (mai inventati); la normalizzazione sugli elenchi ufficiali fa il resto.
// ─────────────────────────────────────────────────────────────────────────────
