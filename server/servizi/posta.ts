/**
 * Email del programma (richieste di account), con Resend: una chiamata HTTP, nessuna libreria, adatta a
 * Vercel. Variabili:
 *
 *   RESEND_API_KEY   chiave dell'account Resend (senza: niente email, le richieste restano nel pannello)
 *   ADMIN_EMAIL      a chi arrivano le richieste (con il mittente di prova di Resend deve essere l'email
 *                    con cui si è aperto l'account Resend)
 *   MAIL_FROM        mittente; predefinito il mittente di prova di Resend. Per scrivere anche a chi ha
 *                    chiesto l'account (approvato / rifiutato) serve un dominio verificato su Resend.
 *   APP_URL          indirizzo del programma nei link; su Vercel si ricava da solo
 *
 * I link nelle email NON si costruiscono dall'intestazione Host della richiesta: chi compila il modulo
 * potrebbe falsarla e far arrivare all'amministratore un link verso un sito suo.
 */

export interface Messaggio {
  a: string;
  oggetto: string;
  testo: string;
  html: string;
}

const MITTENTE_PROVA = 'DDT e Magazzino <onboarding@resend.dev>';

export const postaAttiva = () => Boolean(process.env.RESEND_API_KEY && process.env.ADMIN_EMAIL);
export const emailAdmin = () => String(process.env.ADMIN_EMAIL || '').trim();

/** Indirizzo pubblico del programma, per i link nelle email. */
export function indirizzoProgramma(): string {
  const esplicito = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (esplicito) return esplicito;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return `http://127.0.0.1:${process.env.PORT || 3000}`;
}

/** Testo che finisce nell'HTML dell'email: niente markup da chi compila il modulo. */
export const escHtml = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Una riga sola, senza caratteri di controllo (oggetto, intestazioni). */
export const unaRiga = (s: unknown, max = 150) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

/** Invia; true se Resend l'ha accettata. Mai un'eccezione: l'email è un avviso, non deve far fallire la richiesta. */
export async function invia(m: Messaggio): Promise<boolean> {
  const chiave = process.env.RESEND_API_KEY;
  if (!chiave || !m.a) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || MITTENTE_PROVA,
        to: [m.a],
        subject: unaRiga(m.oggetto),
        text: m.testo,
        html: m.html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      // il corpo dell'errore di Resend dice il perché (es. dominio non verificato); la chiave non c'è
      console.warn(`[posta] email a ${m.a} non inviata: ${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.warn(`[posta] email a ${m.a} non inviata: ${(e as Error).message}`);
    return false;
  }
}

/** Pagina HTML semplice dell'email, con i colori Cosedil. `righe` sono già sicure (passate da escHtml). */
export function corpoHtml(titolo: string, righe: string[], bottone?: { testo: string; url: string }): string {
  return `<!doctype html><html lang="it"><body style="margin:0;padding:24px;background:#f4f6f9;font-family:Segoe UI,Arial,sans-serif;color:#212326">
<div style="max-width:560px;margin:0 auto;background:#fff;border-top:3px solid #0c4577;border-radius:6px;padding:28px">
<div style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#0c4577">Cosedil · DDT e Magazzino</div>
<h1 style="font-size:20px;font-weight:500;margin:6px 0 18px">${escHtml(titolo)}</h1>
${righe.map((r) => `<p style="font-size:14px;line-height:1.6;margin:0 0 10px">${r}</p>`).join('\n')}
${bottone ? `<p style="margin:22px 0 6px"><a href="${escHtml(bottone.url)}" style="display:inline-block;background:#0c4577;color:#fff;text-decoration:none;padding:11px 20px;border-radius:4px;font-size:14px">${escHtml(bottone.testo)}</a></p>` : ''}
</div></body></html>`;
}
