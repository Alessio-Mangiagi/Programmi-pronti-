// "><(((º> sabusabu <º)))><"
// Punto d'ingresso per esbuild (prepara.py): dal client ufficiale di Vercel Blob serve solo upload(), che chiede il
// token a /api/blob/token (server.py) e manda il file dal browser direttamente allo store, senza passare dal server
// (le funzioni Vercel accettano al massimo 4,5 MB per richiesta). Il risultato è ui/js/vendor/vercel-blob-client.js.
export { upload } from '@vercel/blob/client';
