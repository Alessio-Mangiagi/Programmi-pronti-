// "><(((º> sabusabu <º)))><"
// Scelta dell'interprete Python del worker (server/config.ts: venvParte, pythonDelVenv, pythonOcr).
// La cartella del programma può stare su due PC insieme (OneDrive): un venv creato sull'altro PC
// arriva qui ma non parte, e il server deve prendere quello di questo PC (<nome>-<NOMEPC>) senza
// lanciare niente. Qui i venv sono finti, in una cartella temporanea: Scripts/python.exe vuoto e
// un pyvenv.cfg con `home = ...` che punta a un Python che c'è (venv di questo PC) o che non c'è
// (venv di un altro PC). Nessun Python vero viene avviato.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import { nomePc, pythonDelVenv, pythonOcr, venvParte } from '../config.ts'

let radice = ''
let pythonVero = ''   // cartella con un python.exe: il "Python installato su questo PC"
const PC = 'PC-PROVA'

/** Crea il venv finto `nome` sotto `radice`. `home` è la cartella del Python da cui dice di venire. */
function venvFinto(nome: string, home: string | null): string {
  const dir = path.join(radice, nome)
  mkdirSync(path.join(dir, 'Scripts'), { recursive: true })
  writeFileSync(path.join(dir, 'Scripts', 'python.exe'), '')
  if (home !== null) writeFileSync(path.join(dir, 'pyvenv.cfg'), `home = ${home}\r\ninclude-system-site-packages = false\r\nversion = 3.12.10\r\n`)
  return path.join(dir, 'Scripts', 'python.exe')
}

beforeAll(() => {
  radice = mkdtempSync(path.join(os.tmpdir(), 'ocr-config-'))
  pythonVero = path.join(radice, 'Python312')
  mkdirSync(pythonVero)
  writeFileSync(path.join(pythonVero, 'python.exe'), '')
})
afterAll(() => { rmSync(radice, { recursive: true, force: true }) })

describe('venvParte', () => {
  it('venv di questo PC: il Python di «home» c\'è', () => {
    venvFinto('buono', pythonVero)
    expect(venvParte(path.join(radice, 'buono'))).toBe(true)
  })
  it('venv di un altro PC: «home» punta a un Python che qui non esiste', () => {
    venvFinto('altro-pc', path.join(radice, 'Programs', 'Python312'))
    expect(venvParte(path.join(radice, 'altro-pc'))).toBe(false)
  })
  it('cartella senza Scripts/python.exe: non è un venv', () => {
    mkdirSync(path.join(radice, 'vuota'))
    expect(venvParte(path.join(radice, 'vuota'))).toBe(false)
    expect(venvParte(path.join(radice, 'non-esiste'))).toBe(false)
  })
  it('pyvenv.cfg che manca: si dà per buono (file di OneDrive non ancora scaricato)', () => {
    venvFinto('senza-cfg', null)
    expect(venvParte(path.join(radice, 'senza-cfg'))).toBe(true)
  })
})

describe('pythonDelVenv e pythonOcr', () => {
  let r = ''
  const nuova = () => { r = mkdtempSync(path.join(radice, 'caso-')); return r }
  const venv = (nome: string, home: string) => {
    mkdirSync(path.join(r, nome, 'Scripts'), { recursive: true })
    writeFileSync(path.join(r, nome, 'Scripts', 'python.exe'), '')
    writeFileSync(path.join(r, nome, 'pyvenv.cfg'), `home = ${home}\n`)
    return path.join(r, nome, 'Scripts', 'python.exe')
  }
  const ALTROVE = 'Z:\\non\\esiste\\Python312'

  it('un PC solo: vale il nome comune, come sempre', () => {
    nuova()
    const gpu = venv('.venv-gpu', pythonVero)
    expect(pythonDelVenv('.venv-gpu', r, PC)).toBe(gpu)
    expect(pythonOcr(r, PC)).toBe(gpu)
  })
  it('l\'ambiente di questo PC passa davanti a quello comune', () => {
    nuova()
    venv('.venv-gpu', pythonVero)
    const mio = venv(`.venv-gpu-${PC}`, pythonVero)
    expect(pythonDelVenv('.venv-gpu', r, PC)).toBe(mio)
  })
  it('.venv-gpu di un altro PC e .venv-cu129 di questo: si usa il secondo', () => {
    nuova()
    venv('.venv-gpu', ALTROVE)
    const mio = venv(`.venv-cu129-${PC}`, pythonVero)
    expect(pythonDelVenv('.venv-gpu', r, PC)).toBeUndefined()
    expect(pythonOcr(r, PC)).toBe(mio)
  })
  it('l\'ambiente con il nome di un altro PC non si guarda', () => {
    nuova()
    venv('.venv-cu129-ALTRO-PC', pythonVero)
    const cpu = venv('.venv', pythonVero)
    expect(pythonDelVenv('.venv-cu129', r, PC)).toBeUndefined()
    expect(pythonOcr(r, PC)).toBe(cpu)
  })
  it('ordine: CUDA 12.9, poi CUDA 12.6, poi CPU', () => {
    nuova()
    venv('.venv', pythonVero)
    const gpu = venv('.venv-gpu', pythonVero)
    expect(pythonOcr(r, PC)).toBe(gpu)
    const cu129 = venv('.venv-cu129', pythonVero)
    expect(pythonOcr(r, PC)).toBe(cu129)
  })
  it('nessun ambiente che parte: resta il percorso di .venv, quello che avvia.bat crea', () => {
    nuova()
    venv('.venv-gpu', ALTROVE)
    expect(pythonOcr(r, PC)).toBe(path.join(r, '.venv', 'Scripts', 'python.exe'))
  })
  it('nomePc: maiuscolo, come %COMPUTERNAME% nei .bat', () => {
    expect(nomePc()).toBe(nomePc().toUpperCase())
    expect(nomePc()).not.toBe('')
  })
})
