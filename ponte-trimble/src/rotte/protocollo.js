// "><(((º> sabusabu <º)))><"
// API del protocollo automatico (src/protocollo.js): documenti del protocollo in entrata e in
// uscita del DMS -> progetti Viewpoint della loro commessa, in 04_Segreteria/Protocollo Entrata|Uscita.
//   GET  /api/protocollo/stato   impostazioni, prossimo giro automatico, giro in corso, ultimo giro
//   POST /api/protocollo/prova   giro di prova: dice cosa porterebbe, non carica niente
//   POST /api/protocollo/avvia   giro vero, subito (oltre a quelli automatici agli orari di PROTOCOLLO_ORA)
//   POST /api/protocollo/destinazione  {sistema: vfp|skytower}  dove vanno i giri (anche quelli automatici);
//                                verso SkyTower lavorano a nome di chi la sceglie (28/12/2026)
//   POST /api/protocollo/quali   {quali: giorno|tutto}  quali documenti: caricati nell'ultimo giorno, o tutti
//                                (vale per prova, avvio a mano e giri automatici, 29/12/2026)
//   GET  /api/protocollo/richiamo           file del DMS che mancano, con il link KnoS (src/richiamo.js)
//   POST /api/protocollo/richiamo/:chiave   i byte di uno di quei file, mandati da estensione-dms/ (422 se non
//                                sono quelli del DMS)
//   GET  /api/protocollo/rapporto/:id[?prova=1]  CSV file per file dell'ultimo giro di quel progetto
//                                (id = UUID del progetto Viewpoint, oppure skytower-<codice commessa>)
// Le due POST rispondono subito (202) e il giro continua in sottofondo: lo si segue con /stato.
// Come tutto il Ponte, solo l'amministratore entra (adminOnly in server.js).
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { CONFIG } from '../config.js';
import * as vfp from '../trimble/vfp.js';
import { ErroreRichiesta } from './errori.js';
import { eseguiProtocollo, statoProtocollo, scegliDestinazioneProtocollo, scegliQualiProtocollo, destinazioneProtocollo } from '../protocollo.js';
import { daRichiamare, ricevi, FileNonValido } from '../richiamo.js';
import { chiE } from './travaso.js';
import * as skytower from '../destinazioni/skytower.js';
import { log } from '../log.js';

export const rotteProtocollo = express.Router();

rotteProtocollo.get('/protocollo/stato', (req, res) => res.json(statoProtocollo()));

/** Avvia un giro in sottofondo; 409 se ce n'e' gia' uno, 503 se Viewpoint non e' collegato. */
function avvia(prova) {
  return (req, res) => {
    if (statoProtocollo().inCorso) throw new ErroreRichiesta('il protocollo automatico sta già girando: aspettare che finisca', 409);
    // Viewpoint serve sempre: l'elenco delle commesse sono i suoi progetti, anche quando si carica su SkyTower
    if (!vfp.vfpConfigurato()) throw new ErroreRichiesta('Viewpoint non è collegato: ' + vfp.motivoVfp(), 503);
    const chi = req.cosedil?.email || req.cosedil?.username || null;   // utente del portale (SSO)
    const { sistema, chi: scelto } = destinazioneProtocollo();
    // Lanciato dalla pagina, verso SkyTower si lavora a nome di chi preme il pulsante. Con SSO spento
    // (test, sviluppo) non c'e' un utente: vale chi ha scelto la destinazione, se no l'utente tecnico.
    let sky;
    if (sistema === 'skytower') sky = req.cosedil ? skytower.conUtente(chiE(req)) : scelto ? undefined : skytower.conUtente({});
    const avviaGiro = async () => {
      if (sistema === 'skytower' && !(await skytower.raggiungibile())) throw new ErroreRichiesta('SkyTower non risponde: è accesa? Aprila dal portale.', 503);
      eseguiProtocollo({ vfp, prova, sistema, skytower: sky, motivo: (prova ? 'prova' : 'a mano') + (chi ? ' da ' + chi : '') })
        .catch((e) => log.avviso('protocollo: ' + e.message));
      res.status(202).json(statoProtocollo());
    };
    return avviaGiro();
  };
}

// La destinazione dei giri: la pagina la cambia, il giro automatico la usa. Si salva chi l'ha scelta.
rotteProtocollo.post('/protocollo/destinazione', (req, res) => {
  try {
    scegliDestinazioneProtocollo(String(req.body?.sistema || ''), chiE(req));
  } catch (e) {
    throw new ErroreRichiesta(e.message, statoProtocollo().inCorso ? 409 : 400);
  }
  res.json(statoProtocollo());
});

// Quali documenti portare: stessa logica della destinazione, 409 se un giro e' in corso.
rotteProtocollo.post('/protocollo/quali', (req, res) => {
  try {
    scegliQualiProtocollo(String(req.body?.quali || ''), chiE(req));
  } catch (e) {
    throw new ErroreRichiesta(e.message, statoProtocollo().inCorso ? 409 : 400);
  }
  res.json(statoProtocollo());
});

// Richiamo dei file dal DMS attraverso il browser dell'utente (estensione-dms/).
rotteProtocollo.get('/protocollo/richiamo', async (req, res, next) => {
  try {
    if (statoProtocollo().inCorso) throw new ErroreRichiesta('il protocollo automatico sta girando: aspettare che finisca', 409);
    if (!vfp.vfpConfigurato()) throw new ErroreRichiesta('Viewpoint non è collegato: ' + vfp.motivoVfp(), 503);
    res.setHeader('Cache-Control', 'no-store');
    res.json(await daRichiamare(vfp));
  } catch (e) {
    next(e instanceof RangeError ? new ErroreRichiesta(e.message) : e);
  }
});
rotteProtocollo.post('/protocollo/richiamo/:chiave', async (req, res, next) => {
  try {
    res.status(201).json(await ricevi(req.params.chiave, req));
  } catch (e) {
    next(e instanceof FileNonValido ? new ErroreRichiesta(e.message, 422) : e instanceof RangeError ? new ErroreRichiesta(e.message, 404) : e);
  }
});

rotteProtocollo.post('/protocollo/prova', avvia(true));
rotteProtocollo.post('/protocollo/avvia', avvia(false));

// Rapporto CSV di un progetto, scritto da eseguiProtocollo accanto al registro
// (<cartellaDati>/protocollo/<id>[-prova]-rapporto.csv). L'id deve essere un UUID Viewpoint o
// "skytower-" (o "dms-", progetto Viewpoint ancora da creare) + codice commessa (195-137-4): cosi' nessun ".." o percorso arbitrario puo' uscire
// dalla cartella dei registri.
const ID_SKYTOWER = /^(?:skytower|dms)-\d{3}-\d{3}(-\d+)?$/;
rotteProtocollo.get('/protocollo/rapporto/:id', (req, res) => {
  const { id } = req.params;
  if (!vfp.UUID.test(id) && !ID_SKYTOWER.test(id)) throw new ErroreRichiesta('progetto non valido', 400);
  const prova = req.query.prova === '1';
  const file = path.join(CONFIG.cartellaDati, 'protocollo', id + (prova ? '-prova' : '') + '-rapporto.csv');
  if (!fs.existsSync(file)) throw new ErroreRichiesta('nessun rapporto per questo progetto: fare prima un giro', 404);
  res.download(file, 'protocollo-' + (ID_SKYTOWER.test(id) ? id : id.slice(0, 8)) + (prova ? '-prova' : '') + '.csv');
});
