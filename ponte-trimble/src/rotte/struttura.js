// "><(((º> sabusabu <º)))><"
// API della copia della struttura delle commesse da Viewpoint a SkyTower (src/struttura.js):
//   GET  /api/struttura/stato   giro in corso e ultimo giro con i conteggi per commessa
//   POST /api/struttura/prova   {codici?: string[]}  legge Viewpoint e SkyTower, dice cosa creerebbe
//   POST /api/struttura/avvia   {codici?: string[]}  crea progetti, cartelle, workflow, ruoli e campi che mancano
// Le POST rispondono subito (202) e il giro continua in sottofondo: lo si segue con /stato.
// Verso SkyTower si lavora a nome di chi preme il pulsante (utente del portale): creare un progetto
// vuole un amministratore dell'organizzazione SkyTower. Solo l'amministratore entra (adminOnly in server.js).
import express from 'express';
import * as vfp from '../trimble/vfp.js';
import * as skytower from '../destinazioni/skytower.js';
import { ErroreRichiesta } from './errori.js';
import { chiE } from './travaso.js';
import { eseguiStruttura, statoStruttura } from '../struttura.js';
import { log } from '../log.js';

export const rotteStruttura = express.Router();

rotteStruttura.get('/struttura/stato', (req, res) => res.json(statoStruttura()));

function avvia(prova) {
  return async (req, res) => {
    if (statoStruttura().inCorso) throw new ErroreRichiesta('la copia della struttura sta già girando: aspettare che finisca', 409);
    if (!vfp.vfpConfigurato()) throw new ErroreRichiesta('Viewpoint non è collegato: ' + vfp.motivoVfp(), 503);
    if (!(await skytower.raggiungibile())) throw new ErroreRichiesta('SkyTower non risponde: è accesa? Aprila dal portale.', 503);
    const codici = Array.isArray(req.body?.codici) ? req.body.codici.map(String).slice(0, 200) : [];
    const chi = req.cosedil?.email || req.cosedil?.username || null;
    // con SSO spento (test, sviluppo) non c'e' un utente: vale l'utente tecnico di SkyTower
    const sky = skytower.conUtente(req.cosedil ? chiE(req) : {});
    eseguiStruttura({ vfp, skytower: sky, prova, codici, motivo: (prova ? 'prova' : 'a mano') + (chi ? ' da ' + chi : '') })
      .catch((e) => log.avviso('struttura: ' + e.message));
    res.status(202).json(statoStruttura());
  };
}

rotteStruttura.post('/struttura/prova', avvia(true));
rotteStruttura.post('/struttura/avvia', avvia(false));
