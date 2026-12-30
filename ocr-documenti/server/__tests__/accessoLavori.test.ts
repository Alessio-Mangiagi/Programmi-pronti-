// "><(((º> sabusabu <º)))><"
// Lavori OCR per utente (revisione di sicurezza del 03/11/2026): un lavoro lo vedono chi
// l'ha creato e gli admin dell'app. Senza identità resta tutto visibile SOLO nello sviluppo
// locale; su un server esposto (produzione, ascolto in rete, gate passato con COSEDIL_SSO=off
// o COSEDIL_SSO_FAIL=open) chi non ha identità non vede niente (prove di sicurezza del
// 30/12/2026; la regola e i suoi test: server/identita.ts, identita.test.ts).
import { describe, it, expect } from 'vitest'
import { puoVedere } from '../accessoLavori.ts'
import { chiDa } from '../identita.ts'

describe('identità dalla richiesta', () => {
  it('legge username e admin messi dal gate SSO', () => {
    expect(chiDa({ cosedil: { username: 'mrossi', admin: false } })).toEqual({ identificato: true, utente: 'mrossi', admin: false, tuttoPermesso: false })
    expect(chiDa({ cosedil: { username: 'capo', admin: true } }).admin).toBe(true)
  })

  it('senza `req.cosedil` non c\'è identità, e non si è admin del Portale', () => {
    expect(chiDa({}).identificato).toBe(false)
    expect(chiDa({ cosedil: { username: null } }).identificato).toBe(false)
    expect(chiDa({ cosedil: { username: null, admin: true } }).admin).toBe(false)
  })
})

describe('chi vede un lavoro', () => {
  const mrossi = chiDa({ cosedil: { username: 'mrossi' } })
  const lbianchi = chiDa({ cosedil: { username: 'lbianchi' } })
  const admin = chiDa({ cosedil: { username: 'capo', admin: true } })

  it('il proprietario sì, un collega no', () => {
    expect(puoVedere({ utente: 'mrossi' }, mrossi)).toBe(true)
    expect(puoVedere({ utente: 'mrossi' }, lbianchi)).toBe(false)
  })

  it('l\'admin dell\'app vede tutto, anche i lavori senza proprietario (creati prima)', () => {
    expect(puoVedere({ utente: 'mrossi' }, admin)).toBe(true)
    expect(puoVedere({}, admin)).toBe(true)
  })

  it('un lavoro senza proprietario non lo vede un utente qualsiasi', () => {
    expect(puoVedere({}, mrossi)).toBe(false)
  })

  it('sviluppo locale, senza identità: tutto resta visibile come prima', () => {
    const locale = chiDa({}, true)
    expect(puoVedere({ utente: 'mrossi' }, locale)).toBe(true)
    expect(puoVedere({}, locale)).toBe(true)
  })

  it('server esposto, senza identità: nessun lavoro, nemmeno quelli senza proprietario', () => {
    // è il caso del gate passato senza `req.cosedil` (SSO spento o fail-open col portale giù)
    const anonimo = chiDa({}, false)
    expect(puoVedere({ utente: 'mrossi' }, anonimo)).toBe(false)
    expect(puoVedere({}, anonimo)).toBe(false)
    // un lavoro senza proprietario e un chiamante senza nome non «coincidono»
    expect(puoVedere({ utente: undefined }, anonimo)).toBe(false)
  })
})
