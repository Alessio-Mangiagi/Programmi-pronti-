// API di lettura verso Trimble: dicono alla UI dove va a finire il file e
// permettono di verificare le credenziali senza consegnare niente.
import express from 'express';
import { CONFIG, trimbleConfigurato } from '../config.js';
import multer from 'multer';
import { token, elencaProgetti, elencaCartelle, caricaFile, connectAutorizzato, indirizzoAccesso, completaAccesso } from '../trimble/client.js';
import { ErroreRichiesta } from './errori.js';
import { log } from '../log.js';
import { OPERAZIONI, fieldviewConfigurato } from '../trimble/fieldview.js';
import { statoDestinazione } from '../destinazione.js';

export const rotteTrimble = express.Router();

// Destinazione attiva: e' quella che la UI mostra nel badge in alto.
rotteTrimble.get('/destinazione', (req, res) => res.json(statoDestinazione()));

// Operazioni SOAP note di Field View: elenco vivo del telaio, dice cosa si puo'
// gia' chiamare e (per differenza col WSDL) cosa manca ancora.
rotteTrimble.get('/fieldview/operazioni', (req, res) => {
  res.json({
    configurato: fieldviewConfigurato(),
    url: CONFIG.fieldview.url,
    soap: CONFIG.fieldview.soap,
    operazioni: Object.entries(OPERAZIONI).map(([nome, o]) => ({
      nome, descrizione: o.descrizione, campi: o.campi, risultato: o.risultato,
    })),
  });
});

// ── Trimble Connect (deposito file) ───────────────────────────────────────
rotteTrimble.get('/trimble/stato', async (req, res) => {
  const base = {
    configurato: trimbleConfigurato(),
    apiBase: CONFIG.trimble.apiBase,
    projectId: CONFIG.trimble.projectId || null,
    folderId: CONFIG.trimble.folderId || null,
  };
  if (!base.configurato) {
    return res.json({ ...base, autenticato: false, motivo: 'credenziali mancanti in .env' });
  }
  if (!connectAutorizzato()) {
    return res.json({ ...base, autenticato: false, motivo: 'manca il login: aprire /api/trimble/accesso dal browser', accesso: '/api/trimble/accesso' });
  }
  try {
    await token();
    res.json({ ...base, autenticato: true });
  } catch (e) {
    res.json({ ...base, autenticato: false, motivo: e.message });
  }
});

/** I controlli sui parametri lanciano RangeError: e' un 400, non un guasto di Trimble. */
const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

// Login a Trimble, una volta: /accesso manda il browser da Trimble, che dopo il login lo
// rimanda a /ritorno con un codice. Il Ponte lo scambia con il permesso e lo salva su disco.
rotteTrimble.get('/trimble/accesso', (req, res, next) => {
  try {
    res.redirect(indirizzoAccesso());
  } catch (e) {
    next(new ErroreRichiesta(e.message, 503));
  }
});

rotteTrimble.get('/trimble/ritorno', async (req, res, next) => {
  try {
    // l'utente ha annullato, o Trimble ha rifiutato l'applicazione: lo dice con ?error=
    if (req.query.error) throw new ErroreRichiesta('Trimble ha rifiutato il login: ' + String(req.query.error_description || req.query.error).slice(0, 200));
    await completaAccesso({ code: req.query.code, state: req.query.state });
    log.info('Trimble Connect collegato', { utente: req.cosedil?.username ?? null });
    res.type('text/plain; charset=utf-8').send('Trimble Connect è collegato. Questa scheda si può chiudere.');
  } catch (e) {
    next(daRichiesta(e));
  }
});

// multipart: campo "file" + cartella_id? (predefinita: TRIMBLE_FOLDER_ID). Un file con lo
// stesso nome nella stessa cartella diventa una nuova versione. 201 con fileId e versionId.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: CONFIG.trimble.maxUploadByte, files: 1 } });
rotteTrimble.post('/trimble/file', upload.single('file'), async (req, res, next) => {
  try {
    if (!connectAutorizzato()) throw new ErroreRichiesta('Trimble Connect non è collegato: servono le credenziali in .env e il login da /api/trimble/accesso', 503);
    if (!req.file) throw new ErroreRichiesta('manca il file nel campo "file"');
    const esito = await caricaFile({
      // multer legge il nome del file come latin1: i nomi con lettere accentate vanno riportati a UTF-8
      nome: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
      contenuto: req.file.buffer,
      folderId: req.body.cartella_id || CONFIG.trimble.folderId,
    });
    res.status(201).json(esito);
  } catch (e) {
    next(daRichiesta(e));
  }
});

rotteTrimble.get('/trimble/progetti', async (req, res, next) => {
  try {
    res.json({ progetti: await elencaProgetti() });
  } catch (e) {
    // "><(((º> sabusabu <º)))><"
    next(e);
  }
});

// ?projectId= parte dalla radice del progetto; ?parentId= entra in una cartella.
// Restituisce cartelle e file: "type" li distingue (FOLDER | FILE).
rotteTrimble.get('/trimble/cartelle', async (req, res, next) => {
  try {
    res.json({ cartelle: await elencaCartelle(req.query.projectId, req.query.parentId) });
  } catch (e) {
    next(daRichiesta(e));
  }
});
