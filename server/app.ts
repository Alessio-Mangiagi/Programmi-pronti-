/**
 * L'applicazione Express: la stessa in locale (server/locale.ts) e su Vercel (api/index.ts).
 *
 * Ordine: intestazioni di sicurezza → corpo JSON (4 MB: il limite di Vercel è 4,5) → sessione dal
 * database → chi è l'utente → controllo dell'origine sulle scritture → rotte → file statici → errori.
 */
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { caricaUtente, controlloOrigine } from './sicurezza/accesso';
import { middlewareSessione } from './sicurezza/sessioni';
import rotteAccesso from './rotte/accesso';
import rotteAdmin from './rotte/admin';
import rotteDdt from './rotte/ddt';
import rotteRichieste from './rotte/richieste';
import rotteMagazzino from './magazzino/rotte';

export const RADICE = path.resolve(__dirname, '..');
export const PUBBLICA = path.join(RADICE, 'public');

// Dai CDN solo le cartelle delle librerie usate, non tutto il CDN: con un eventuale XSS non si potrebbe
// caricare un pacchetto qualsiasi. Lettore di codici (html5-qrcode) e OCR delle targhe (tesseract.js, che
// scarica worker e motore da jsdelivr: percorsi fissati in web/magazzino/static/js/targa.js).
const CDN_SCRIPT = [
  'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/',
  'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.1/',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/',
];
const CDN_WORKER = ['https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/'];
const CDN_DATI = ['https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/', 'https://tessdata.projectnaptha.com'];

export function creaApp() {
  const app = express();
  app.disable('x-powered-by');
  // dietro il proxy di Vercel: IP vero e cookie Secure
  if (process.env.VERCEL || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'wasm-unsafe-eval'", ...CDN_SCRIPT],
          workerSrc: ["'self'", 'blob:', ...CDN_WORKER],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", ...CDN_DATI],
          mediaSrc: ["'self'", 'blob:'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          // su Vercel è tutto HTTPS; in locale (http://127.0.0.1) forzare https romperebbe la pagina
          upgradeInsecureRequests: process.env.VERCEL ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'same-origin' },
    })
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(middlewareSessione());
  app.use(caricaUtente);
  app.use(controlloOrigine);
  // nessuna risposta delle API in cache: contengono dati delle commesse
  app.use((req, res, next) => {
    if (!/\.(js|css|png|svg|ico|woff2?|webmanifest)$/.test(req.path)) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(rotteAccesso);
  app.use(rotteRichieste);
  app.use(rotteAdmin);
  app.use('/magazzino', rotteMagazzino);
  app.use(rotteDdt);

  // ----------------------------------------------------------------- file statici
  // Su Vercel li serve la rete di Vercel prima ancora di arrivare qui; in locale (e come riserva) Express.
  app.use(express.static(PUBBLICA, { index: false, maxAge: '1h' }));
  const indice = (file: string) => (_req: Request, res: Response, next: NextFunction) => {
    const p = path.join(PUBBLICA, file);
    if (!fs.existsSync(p)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(p);
  };
  app.get('/admin', indice('admin.html'));
  app.get('/', indice('index.html'));

  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: 'Non trovato', errore: 'Non trovato' });
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error & { status?: number; statusCode?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Dati troppo grandi (massimo 4 MB per invio)', errore: 'Dati troppo grandi (massimo 4 MB per invio)' });
    }
    if (status >= 500) console.error(`[errore] ${req.method} ${req.path}:`, err);
    const messaggio = status >= 500 ? 'Errore interno: riprova, e se si ripete avvisa l’amministratore' : err.message;
    if (!res.headersSent) res.status(status).json({ error: messaggio, errore: messaggio });
  });
  return app;
}

export default creaApp;
