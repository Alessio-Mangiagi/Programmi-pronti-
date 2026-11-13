/**
 * Funzione Vercel: tutte le richieste che non sono file statici arrivano qui (vedi vercel.json).
 * L'app Express si crea una volta per istanza e si riusa fra le richieste.
 */
import { creaApp } from '../server/app';

const app = creaApp();
export default app;
