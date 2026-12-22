// "><(((º> sabusabu <º)))><"
// Da Field View verso la suite: elenco dei form di un progetto e PDF del form.
// Sono le rotte dietro la pagina "Scarica da Field View" (public/fieldview.html)
// e il punto d'ingresso per le altre app della suite.
// Nel verso opposto: allegare un file a un form o a una sua risposta.
import express from 'express';
import multer from 'multer';
import { log } from '../log.js';
import { allegaDocumento, fieldviewConfigurato, mancanzeFieldView } from '../trimble/fieldview.js';
import { CONFIG } from '../config.js';
import { ErroreRichiesta } from './errori.js';
import {
  elencoForm, pdfForm, elencoProgetti, letturaConfigurata, mancanzeLettura, CRITERI,
} from '../trimble/fieldview-lettura.js';

export const rotteFieldView = express.Router();

const vero = (v) => ['1', 'true', 'si', 'on'].includes(String(v ?? '').toLowerCase());

/** Senza token la richiesta non parte nemmeno: 503, non un 502 "di Trimble". */
function esigiConfigurato() {
  if (!letturaConfigurata()) {
    throw new ErroreRichiesta('Field View non è collegato: manca ' + mancanzeLettura().join(' e ') + ' in .env', 503);
  }
}

/** I controlli sui parametri lanciano RangeError: e' un 400, non un guasto del servizio. */
const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

rotteFieldView.get('/fieldview/stato', (req, res) => {
  res.json({
    configurato: letturaConfigurata(),
    motivo: letturaConfigurata() ? null : 'manca ' + mancanzeLettura().join(' e ') + ' in .env',
    progettoPredefinito: CONFIG.fieldview.projectId || null,
  });
});

rotteFieldView.get('/fieldview/progetti', async (req, res, next) => {
  try {
    esigiConfigurato();
    res.json({ progetti: await elencoProgetti({ nome: req.query.nome }) });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ?progetto=&dal=AAAA-MM-GG&al=AAAA-MM-GG&criterio=creato|stato|modificato&soloNc=1&soloAperti=1
rotteFieldView.get('/fieldview/form', async (req, res, next) => {
  try {
    esigiConfigurato();
    const progetto = String(req.query.progetto || CONFIG.fieldview.projectId || '').trim();
    const criterio = String(req.query.criterio || 'creato');
    if (!progetto) throw new ErroreRichiesta('manca il progetto');
    if (!CRITERI[criterio]) throw new ErroreRichiesta('criterio sconosciuto: ' + criterio);

    const tutti = await elencoForm({ progetto, dal: String(req.query.dal || ''), al: String(req.query.al || ''), criterio });
    const form = tutti
      .filter((f) => !vero(req.query.soloNc) || f.nonConformita)
      .filter((f) => !vero(req.query.soloAperti) || f.aperto)
      .sort((a, b) => String(b.dataStato || b.creato || '').localeCompare(String(a.dataStato || a.creato || '')));

    res.json({ progetto, dal: req.query.dal, al: req.query.al, criterio, totale: tutti.length, form });
  } catch (e) {
    next(daRichiesta(e));
  }
});

rotteFieldView.get('/fieldview/form/:id/pdf', async (req, res, next) => {
  try {
    esigiConfigurato();
    const id = String(req.params.id);
    // L'id finisce nel nome del file e nella busta SOAP: solo i caratteri di un id vero (es. F1.13338).
    if (!/^[\w.-]{1,64}$/.test(id)) throw new ErroreRichiesta('id del form non valido');
    const pdf = await pdfForm(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="FieldView-${id}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf);
  } catch (e) {
    next(daRichiesta(e));
  }
});

// ── allegati: un file dentro un form che esiste gia' ──────────────────────
// Usano la variante XML del servizio (FIELDVIEW_URL), come AddForm, non quella JSON delle letture.
const allegato = multer({ storage: multer.memoryStorage(), limits: { fileSize: CONFIG.fieldview.maxDocByte, files: 1 } });

/** Rotta comune ai due allegati: `campo` dice a cosa si attacca il file (formId o formAnswerId). */
const allega = (campo) => async (req, res, next) => {
  try {
    if (!fieldviewConfigurato()) {
      throw new ErroreRichiesta('Field View non è collegato: manca ' + mancanzeFieldView().join(' e ') + ' in .env', 503);
    }
    if (!req.file) throw new ErroreRichiesta('manca il file nel campo "file"');
    const esito = await allegaDocumento({
      [campo]: req.params.id,
      // multer legge il nome del file come latin1: i nomi con lettere accentate vanno riportati a UTF-8
      nomeFile: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
      contenuto: req.file.buffer,
    });
    log.info('allegato a Field View', { [campo]: req.params.id, file: esito.file.nome, utente: req.cosedil?.username ?? null });
    res.status(201).json(esito);
  } catch (e) {
    next(daRichiesta(e));
  }
};

// multipart, campo "file". 201 allegato · 400 id o file sbagliati · 413 oltre FIELDVIEW_MAX_DOC_MB
// · 503 senza token · 502 errore di Field View (form inesistente, token rifiutato).
rotteFieldView.post('/fieldview/form/:id/documenti', allegato.single('file'), allega('formId'));
rotteFieldView.post('/fieldview/risposte/:id/documenti', allegato.single('file'), allega('formAnswerId'));
