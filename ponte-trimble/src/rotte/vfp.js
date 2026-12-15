// Documenti da Viewpoint For Projects: il pulsante dell'estensione (estensione-vfp/)
// porta qui il codice del documento; il server lo scarica e lo mette nella stessa
// pipeline dell'upload, come fa "Da SkyTower".
import express from 'express';
import * as archivio from '../archivio.js';
import { accoda, statoCoda } from '../coda.js';
import { prendiTraduttore } from '../pipeline/traduci.js';
import { FORMATI } from '../pipeline/rendi.js';
import { CONFIG } from '../config.js';
import { log } from '../log.js';
import { eBustaFirmata } from '../firma.js';
import { ErroreRichiesta } from './errori.js';
import { scaricaDocumento, vfpConfigurato, mancanzeVfp, FileTroppoGrande, UUID } from '../trimble/vfp.js';

export const rotteVfp = express.Router();

rotteVfp.get('/vfp/stato', (req, res) => {
  res.json({
    configurato: vfpConfigurato(),
    motivo: vfpConfigurato() ? null : 'manca ' + mancanzeVfp().join(' e ') + ' in .env',
  });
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
      throw new ErroreRichiesta('Viewpoint For Projects non è collegato: manca ' + mancanzeVfp().join(' e ') + ' in .env', 503);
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
