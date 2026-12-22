// "><(((º> sabusabu <º)))><"
// API del protocollo automatico (src/protocollo.js): documenti del protocollo in entrata e in
// uscita del DMS -> progetti Viewpoint della loro commessa, in 04_Segreteria/Protocollo Entrata|Uscita.
//   GET  /api/protocollo/stato   impostazioni, prossimo giro automatico, giro in corso, ultimo giro
//   POST /api/protocollo/prova   giro di prova: dice cosa porterebbe, non carica niente
//   POST /api/protocollo/avvia   giro vero, subito (oltre a quello automatico di PROTOCOLLO_ORA)
// Le due POST rispondono subito (202) e il giro continua in sottofondo: lo si segue con /stato.
// Come tutto il Ponte, solo l'amministratore entra (adminOnly in server.js).
import express from 'express';
import * as vfp from '../trimble/vfp.js';
import { ErroreRichiesta } from './errori.js';
import { eseguiProtocollo, statoProtocollo } from '../protocollo.js';
import { log } from '../log.js';

export const rotteProtocollo = express.Router();

rotteProtocollo.get('/protocollo/stato', (req, res) => res.json(statoProtocollo()));

/** Avvia un giro in sottofondo; 409 se ce n'e' gia' uno, 503 se Viewpoint non e' collegato. */
function avvia(prova) {
  return (req, res) => {
    if (statoProtocollo().inCorso) throw new ErroreRichiesta('il protocollo automatico sta già girando: aspettare che finisca', 409);
    if (!vfp.vfpConfigurato()) throw new ErroreRichiesta('Viewpoint non è collegato: ' + vfp.motivoVfp(), 503);
    const chi = req.cosedil?.email || req.cosedil?.username || null;   // utente del portale (SSO)
    eseguiProtocollo({ vfp, prova, motivo: (prova ? 'prova' : 'a mano') + (chi ? ' da ' + chi : '') })
      .catch((e) => log.avviso('protocollo: ' + e.message));
    res.status(202).json(statoProtocollo());
  };
}

rotteProtocollo.post('/protocollo/prova', avvia(true));
rotteProtocollo.post('/protocollo/avvia', avvia(false));
