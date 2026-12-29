/**
 * Lettura diretta del DDT con Claude: al posto dell'API vera un client finto (niente costi, niente rete).
 * Si controllano la richiesta mandata a Claude, il JSON che torna alla pagina, i limiti e gli errori.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../server/db/index';
import { _impostaCliente } from '../server/servizi/letturaDdt';
import { app, comeAdmin, comeUtente } from './aiuti';

type Parametri = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let chiamate: Parametri[] = [];
let prossima: () => Parametri = () => risposta('{"sheets":[{"name":"F1","headers":["N°DDT"],"rows":[["12"]]}]}');

function risposta(testo: string, stop = 'end_turn'): Parametri {
  return {
    model: 'claude-opus-5-5',
    stop_reason: stop,
    content: [{ type: 'text', text: testo }],
    usage: { input_tokens: 3000, output_tokens: 800, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  };
}
const finto = { beta: { messages: { create: async (p: Parametri) => { chiamate.push(p); return prossima(); } } } } as unknown as Anthropic;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF').toString('base64');
let a: Awaited<ReturnType<typeof app>>;
let mario: Awaited<ReturnType<typeof comeUtente>>['agente'];

beforeAll(async () => {
  a = await app();
  const admin = await comeAdmin(a);
  mario = (await comeUtente(a, admin, 'mario.bianco', ['208-148'])).agente;
});
beforeEach(async () => {
  chiamate = [];
  prossima = () => risposta('{"sheets":[{"name":"F1","headers":["N°DDT"],"rows":[["12"]]}]}');
  process.env.ANTHROPIC_API_KEY = 'chiave-finta';
  _impostaCliente(finto);
  await (await db()).esegui("DELETE FROM attivita WHERE azione = 'ddt_letto_claude'");
});
afterAll(() => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.LETTURE_GIORNO_UTENTE;
  _impostaCliente(null);
});

const leggi = (corpo: Record<string, unknown>) => mario.post('/ddt/leggi').send({ pdf: PDF, promptId: 'ddt', nomeFile: 'Buzzi 1190.pdf', ...corpo });

describe('lettura diretta del DDT con Claude', () => {
  it('senza chiave non c’è: la pagina lo sa e la rotta risponde 503', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect((await mario.get('/prompts')).body.letturaDiretta.attiva).toBe(false);
    expect((await leggi({})).status).toBe(503);
    expect(chiamate).toHaveLength(0);
  });

  it('con la chiave: manda PDF e prompt a Claude e torna il JSON per l’anteprima', async () => {
    expect((await mario.get('/prompts')).body.letturaDiretta).toEqual({ attiva: true, maxMb: 3 });
    const r = await leggi({});
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.json).sheets[0].rows[0][0]).toBe('12');
    const p = chiamate[0];
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.fallbacks).toBe('default');
    expect(p.betas).toContain('server-side-fallback-2026-07-01');
    expect(p.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(p.system[0].text.length).toBeGreaterThan(200); // il prompt del tipo "ddt"
    expect(p.messages[0].content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf', data: PDF } });
    // nel registro, con il costo stimato (3000 in * $4 + 800 out * $20 per milione = $0.028)
    const riga = await (await db()).uno<{ utente: string; descrizione: string }>("SELECT utente, descrizione FROM attivita WHERE azione = 'ddt_letto_claude'");
    expect(riga!.utente).toBe('mario.bianco');
    expect(riga!.descrizione).toContain('~$0.028');
  });

  it('accetta la risposta anche con testo e ``` attorno al JSON', async () => {
    prossima = () => risposta('Ecco i dati:\n```json\n{"summary":"x","sheets":[]}\n```\nFatto.');
    const r = await leggi({});
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.json)).toEqual({ summary: 'x', sheets: [] });
  });

  it('rifiuta file che non sono PDF e PDF troppo grandi, senza chiamare Claude', async () => {
    expect((await leggi({ pdf: Buffer.from('non un pdf').toString('base64') })).status).toBe(400);
    const grande = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024 + 10, 32)]).toString('base64');
    const r = await mario.post('/ddt/leggi').send({ pdf: grande, promptId: 'ddt' });
    expect([413]).toContain(r.status); // oltre 3 MB: troppo grande (oltre 4 MB lo ferma già il limite del corpo)
    expect((await leggi({ promptId: 'non-esiste' })).status).toBe(400);
    expect(chiamate).toHaveLength(0);
  });

  it('errori di Claude: rifiuto, risposta troncata, JSON senza "sheets"', async () => {
    prossima = () => risposta('', 'refusal');
    expect((await leggi({})).status).toBe(422);
    prossima = () => risposta('{"sheets": [', 'max_tokens');
    expect((await leggi({})).status).toBe(422);
    prossima = () => risposta('{"riepilogo": "manca sheets"}');
    const r = await leggi({});
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/manca "sheets"/);
    const fallite = await (await db()).valore("SELECT COUNT(*) FROM attivita WHERE azione = 'ddt_lettura_fallita'");
    expect(Number(fallite)).toBeGreaterThanOrEqual(3);
  });

  it('tetto di letture al giorno per persona', async () => {
    process.env.LETTURE_GIORNO_UTENTE = '2';
    expect((await leggi({})).status).toBe(200);
    expect((await leggi({})).status).toBe(200);
    const terza = await leggi({});
    expect(terza.status).toBe(429);
    expect(chiamate).toHaveLength(2);
    delete process.env.LETTURE_GIORNO_UTENTE;
  });

  it('serve l’accesso e una commessa', async () => {
    const anonimo = (await import('supertest')).default(a);
    expect((await anonimo.post('/ddt/leggi').send({ pdf: PDF, promptId: 'ddt' })).status).toBe(401);
  });
});
