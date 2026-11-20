/**
 * Lettura diretta del DDT con Claude (20/11/2026): il PDF arriva dalla pagina, lo legge Claude con lo
 * stesso prompt dei bottoni "tipo di documento" e torna il JSON con i fogli ("sheets"), che la pagina
 * mostra nell'anteprima di sempre. Prima si copiava il prompt in Claude.ai e si incollava la risposta.
 *
 *   ANTHROPIC_API_KEY       chiave dell'API (senza: la lettura diretta non c'è, resta il flusso manuale)
 *   DDT_MODELLO             modello (predefinito claude-opus-5-5)
 *   LETTURE_GIORNO_UTENTE   letture al giorno per persona (predefinito 60)
 *   LETTURE_GIORNO_TOTALE   letture al giorno per tutti (predefinito 400): tetto alla spesa
 *
 * La chiave resta sul server: il browser non la vede mai.
 */
import Anthropic from '@anthropic-ai/sdk';

export const MODELLO_PREDEFINITO = 'claude-opus-5-5';
/** PDF decodificato: Vercel accetta richieste fino a 4,5 MB e il base64 pesa un terzo in più. */
export const MAX_PDF_BYTE = 3 * 1024 * 1024;

// Prezzi per milione di token di claude-opus-5-5 (in dollari): solo per la stima nel registro.
const PREZZO = { input: 4, output: 20, cacheScrittura: 5, cacheLettura: 0.2 };

export const letturaAttiva = () => Boolean(String(process.env.ANTHROPIC_API_KEY || '').trim());
export const limiteUtente = () => Number(process.env.LETTURE_GIORNO_UTENTE || 60);
export const limiteTotale = () => Number(process.env.LETTURE_GIORNO_TOTALE || 400);

export class ErroreLettura extends Error {
  constructor(messaggio: string, public status = 502) {
    super(messaggio);
  }
}

export interface EsitoLettura {
  json: string;
  modello: string;
  token: { input: number; output: number; cacheScrittura: number; cacheLettura: number };
  costoStimato: number;
}

/** Il PDF dalla pagina (base64): controlla che sia davvero un PDF e non troppo grande. */
export function controllaPdf(base64: unknown): string {
  const b64 = String(base64 ?? '').replace(/^data:application\/pdf;base64,/, '').replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new ErroreLettura('PDF mancante o non leggibile', 400);
  const byte = Buffer.from(b64, 'base64');
  if (byte.length > MAX_PDF_BYTE) {
    throw new ErroreLettura(`PDF troppo grande (${(byte.length / 1048576).toFixed(1)} MB, massimo 3 MB): usa il flusso con Claude.ai qui sotto`, 413);
  }
  if (byte.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new ErroreLettura('Il file non è un PDF (un .p7m firmato va prima estratto: allega il PDF non firmato)', 400);
  }
  return b64;
}

/** Dal testo di Claude all'oggetto JSON con i fogli: toglie i ``` e quello che sta fuori dalle graffe. */
export function estraiJson(testo: string): string {
  const pulito = testo.replace(/```(?:json)?/gi, '').trim();
  const inizio = pulito.indexOf('{');
  const fine = pulito.lastIndexOf('}');
  if (inizio < 0 || fine <= inizio) throw new ErroreLettura('Claude non ha restituito un JSON: riprova o usa il flusso con Claude.ai');
  const candidato = pulito.slice(inizio, fine + 1);
  let oggetto: { sheets?: unknown };
  try {
    oggetto = JSON.parse(candidato);
  } catch (e) {
    throw new ErroreLettura(`JSON di Claude non valido (${(e as Error).message}): riprova o usa il flusso con Claude.ai`);
  }
  if (!oggetto || !Array.isArray(oggetto.sheets)) throw new ErroreLettura('Nel JSON di Claude manca "sheets": riprova o usa il flusso con Claude.ai');
  return JSON.stringify(oggetto);
}

let cliente: Anthropic | null = null;
/** Il client dell'API (sostituibile nei test). */
export function clienteApi(): Anthropic {
  if (!cliente) cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 240_000, maxRetries: 1 });
  return cliente;
}
export function _impostaCliente(c: Anthropic | null): void {
  cliente = c;
}

/**
 * Legge il PDF con il prompt del tipo di documento. Il prompt va nel system (uguale per tutti i DDT
 * dello stesso tipo: si riusa dalla cache), il PDF nel messaggio. Se Claude rifiuta la richiesta, il
 * ripiego automatico ("fallbacks") la fa rifare a un altro modello nella stessa chiamata.
 */
export async function leggiDdt(pdfBase64: string, prompt: string, nomeFile: string): Promise<EsitoLettura> {
  const modello = process.env.DDT_MODELLO || MODELLO_PREDEFINITO;
  let risposta: Anthropic.Beta.BetaMessage;
  try {
    risposta = await clienteApi().beta.messages.create({
      model: modello,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: [{ type: 'text', text: prompt, cache_control: { type: 'ephemeral' } }],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
            {
              type: 'text',
              text: `Estrai i dati da questo documento (file "${nomeFile.replace(/["\n\r]/g, ' ').slice(0, 150)}") seguendo le istruzioni. Rispondi solo con il JSON.`,
            },
          ],
        },
      ],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ErroreLettura('Chiave ANTHROPIC_API_KEY non valida: avvisa l’amministratore', 503);
    if (e instanceof Anthropic.RateLimitError) throw new ErroreLettura('Troppe letture in questo momento: riprova fra un minuto', 429);
    if (e instanceof Anthropic.BadRequestError) throw new ErroreLettura(`Claude non ha accettato il documento: ${e.message.slice(0, 200)}`, 400);
    if (e instanceof Anthropic.APIError) throw new ErroreLettura(`Servizio di Claude non disponibile (${e.status ?? 'rete'}): riprova o usa il flusso con Claude.ai`);
    throw e;
  }
  if (risposta.stop_reason === 'refusal') throw new ErroreLettura('Claude ha rifiutato di leggere questo documento: usa il flusso con Claude.ai', 422);
  if (risposta.stop_reason === 'max_tokens') throw new ErroreLettura('Documento troppo lungo per una lettura sola: dividi il PDF o usa il flusso con Claude.ai', 422);
  const testo = risposta.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('\n');
  const u = risposta.usage;
  const token = {
    input: u.input_tokens || 0,
    output: u.output_tokens || 0,
    cacheScrittura: u.cache_creation_input_tokens || 0,
    cacheLettura: u.cache_read_input_tokens || 0,
  };
  const costoStimato =
    (token.input * PREZZO.input + token.output * PREZZO.output + token.cacheScrittura * PREZZO.cacheScrittura + token.cacheLettura * PREZZO.cacheLettura) / 1_000_000;
  return { json: estraiJson(testo), modello: risposta.model, token, costoStimato };
}
