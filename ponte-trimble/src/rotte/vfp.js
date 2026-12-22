// "><(((º> sabusabu <º)))><"
// Viewpoint For Projects, nei due sensi.
// In entrata: il pulsante dell'estensione (estensione-vfp/) porta qui il codice del
// documento; il server lo scarica e lo mette nella stessa pipeline dell'upload, come fa
// "Da SkyTower" (POST /api/lavori/da-vfp).
// In uscita: GET /api/vfp/cartelle fa scegliere la cartella e POST /api/vfp/documenti ci
// carica un file qualsiasi. E' la porta per le altre app e per gli archivi esterni (per
// esempio il DMS di TeamSystem CPM) che devono far confluire documenti in Viewpoint.
import express from 'express';
import multer from 'multer';
import * as archivio from '../archivio.js';
import { accoda, statoCoda } from '../coda.js';
import { prendiTraduttore } from '../pipeline/traduci.js';
import { FORMATI } from '../pipeline/rendi.js';
import { CONFIG } from '../config.js';
import { log } from '../log.js';
import { eBustaFirmata } from '../firma.js';
import { ErroreRichiesta } from './errori.js';
import {
  scaricaDocumento, caricaDocumento, cartellaPerPercorso, sfoglia, vfpConfigurato, motivoVfp, indirizzoAccessoVfp, completaAccessoVfp, FileTroppoGrande, DocumentoEsistente, UUID,
} from '../trimble/vfp.js';

export const rotteVfp = express.Router();

/** Senza credenziali (o senza il login Trimble ID) la richiesta non parte nemmeno: 503, non un 502 "di Viewpoint". */
function esigiConfigurato() {
  if (!vfpConfigurato()) {
    throw new ErroreRichiesta('Viewpoint For Projects non è collegato: ' + motivoVfp(), 503);
  }
}

/** Errori di chi chiede (parametri, dimensione, documento già presente) -> 4xx; il resto resta 502. */
function daRichiesta(e) {
  if (e instanceof FileTroppoGrande) return new ErroreRichiesta('file troppo grande', 413);
  if (e instanceof DocumentoEsistente) return new ErroreRichiesta(e.message, 409);
  return e instanceof RangeError ? new ErroreRichiesta(e.message) : e;
}

rotteVfp.get('/vfp/stato', (req, res) => {
  res.json({
    configurato: vfpConfigurato(),
    motivo: motivoVfp(),
    // sts (utente e password) o trimble (login Trimble ID dal browser); con trimble, la mail
    // dell'account e l'indirizzo che fa partire il login
    accesso: CONFIG.vfp.accesso,
    email: CONFIG.vfp.email || null,
    login: CONFIG.vfp.accesso === 'trimble' ? '/api/vfp/accesso' : null,
    // cartella usata da POST /api/vfp/documenti e da DESTINAZIONE=vfp quando la richiesta non la indica
    cartellaPredefinita: CONFIG.vfp.cartellaId || null,
  });
});

// Login con Trimble ID (VFP_ACCESSO=trimble), una volta: /vfp/accesso manda il browser alla
// pagina di login di Trimble/Viewpoint, che dopo il login lo rimanda a /vfp/ritorno con un codice.
// Il Ponte lo scambia con il permesso e conserva il refresh token. La password di Trimble si
// scrive solo nella pagina di Trimble: non passa mai dal Ponte.
rotteVfp.get('/vfp/accesso', (req, res, next) => {
  try {
    res.redirect(indirizzoAccessoVfp());
  } catch (e) {
    next(new ErroreRichiesta(e.message, 503));
  }
});

rotteVfp.get('/vfp/ritorno', async (req, res, next) => {
  try {
    // login annullato, o applicazione rifiutata: arriva con ?error=
    if (req.query.error) throw new ErroreRichiesta('Viewpoint ha rifiutato il login: ' + String(req.query.error_description || req.query.error).slice(0, 200));
    await completaAccessoVfp({ code: req.query.code, state: req.query.state });
    log.info('Viewpoint collegato con Trimble ID', { utente: req.cosedil?.username ?? null });
    res.type('text/plain; charset=utf-8').send('Viewpoint For Projects è collegato. Questa scheda si può chiudere e la pagina del Ponte ricaricare.');
  } catch (e) {
    next(daRichiesta(e));
  }
});

// Albero dell'archivio, un livello per chiamata: senza parametri le aziende, poi
// ?tipo=azienda&id=… le sedi, ?tipo=sede… i progetti, ?tipo=progetto… le cartelle,
// ?tipo=cartella… le sottocartelle. Solo le voci con destinazione:true ricevono documenti.
rotteVfp.get('/vfp/cartelle', async (req, res, next) => {
  try {
    esigiConfigurato();
    res.json(await sfoglia(String(req.query.tipo || 'radice'), String(req.query.id || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// Il file resta in memoria (come per i PDF dei lavori): va solo rimandato a Viewpoint.
// Qui non c'e' filtro sul tipo: in Viewpoint finiscono anche tavole e fogli di calcolo.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: CONFIG.vfp.maxUploadByte, files: 1 } });

// multipart: campo "file" + cartella_id? (predefinita: VFP_FOLDER_ID), sottocartella?, titolo?,
// descrizione?, revisione?, note?, se_esiste? (revisione | salta | errore).
// sottocartella = percorso sotto cartella_id ("Strutture/Fondazioni"): i pezzi che mancano vengono creati.
// 201 documento creato, revisionato o completato · 200 saltato (c'era già) · 409 c'era già e
// se_esiste=errore · 413 troppo grande · 503 senza credenziali · 502 errore di Viewpoint.
rotteVfp.post('/vfp/documenti', upload.single('file'), async (req, res, next) => {
  try {
    esigiConfigurato();
    if (!req.file) throw new ErroreRichiesta('manca il file nel campo "file"');
    const cartellaId = String(req.body.cartella_id || CONFIG.vfp.cartellaId || '').trim();
    if (!cartellaId) throw new ErroreRichiesta('manca cartella_id (e in .env non c\'è VFP_FOLDER_ID)');

    const destinazione = req.body.sottocartella ? await cartellaPerPercorso('cartella', cartellaId, req.body.sottocartella) : cartellaId;

    const esito = await caricaDocumento({
      cartellaId: destinazione,
      // multer legge il nome del file come latin1: i nomi con lettere accentate vanno riportati a UTF-8
      nomeFile: Buffer.from(req.file.originalname, 'latin1').toString('utf8'),
      contenuto: req.file.buffer,
      titolo: req.body.titolo,
      descrizione: req.body.descrizione,
      revisione: req.body.revisione,
      note: req.body.note,
      seEsiste: req.body.se_esiste || 'revisione',
    });
    log.info('caricamento in Viewpoint: ' + esito.esito, { documento: esito.documento.id, utente: req.cosedil?.username ?? null });
    res.status(esito.esito === 'saltato' ? 200 : 201).json(esito);
  } catch (e) {
    next(daRichiesta(e));
  }
});

// JSON {document_id, traduttore?, formato?, opzioni?} -> 202 con il lavoro, come l'upload.
rotteVfp.post('/lavori/da-vfp', async (req, res, next) => {
  try {
    const { document_id: documentId, traduttore = CONFIG.traduttoreDefault, formato = CONFIG.formatoDefault, opzioni = {} } = req.body || {};
    if (!UUID.test(String(documentId || '').trim())) throw new ErroreRichiesta('manca document_id, o non è un codice documento di Viewpoint');
    if (!await prendiTraduttore(traduttore)) throw new ErroreRichiesta('traduttore sconosciuto: ' + traduttore);
    if (!FORMATI[formato]) throw new ErroreRichiesta('formato sconosciuto: ' + formato);
    if (opzioni && typeof opzioni !== 'object') throw new ErroreRichiesta('campo "opzioni" non valido');
    if (!vfpConfigurato()) {
      throw new ErroreRichiesta('Viewpoint For Projects non è collegato: ' + motivoVfp(), 503);
    }

    const { dati, nome, tipo, documento } = await scaricaDocumento(documentId);
    // come per SkyTower: si accettano PDF e PDF firmati in busta .p7m
    const busta = eBustaFirmata(dati, nome);
    if (!busta && !(/pdf/i.test(tipo) || /\.pdf$/i.test(nome) || dati.subarray(0, 5).toString() === '%PDF-')) {
      throw new ErroreRichiesta('il documento di Viewpoint non è un PDF: "' + nome + '"', 415);
    }

    const lavoro = await archivio.creaLavoro({
      nomeFile: nome, contenuto: dati, traduttore, formato, opzioni, utente: req.cosedil?.username ?? null, busta,
    });
    await archivio.aggiorna(lavoro.id, { vfp: { document_id: documento.id, revision_id: documento.revisionId, file_id: documento.fileId, revisione: documento.revisione } });
    accoda(lavoro.id);
    log.info('lavoro ' + lavoro.id + ' da Viewpoint ' + documento.id, { traduttore, formato });
    res.status(202).json({ lavoro: await archivio.leggi(lavoro.id), coda: statoCoda() });
  } catch (e) {
    if (e instanceof FileTroppoGrande) return next(new ErroreRichiesta('PDF troppo grande', 413));
    next(e instanceof RangeError ? new ErroreRichiesta(e.message) : e);
  }
});
