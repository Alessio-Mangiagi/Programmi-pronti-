// "><(((º> sabusabu <º)))><"
// API della pagina Trasferimento (public/trasferimento.html): scegliere una cartella di
// partenza dentro TRAVASO_RADICE, vedere cosa partirebbe, avviare il travaso verso una
// cartella o un progetto di Viewpoint For Projects e seguirne l'avanzamento.
// Il motore e il lavoro in corso stanno in src/travaso.js; la destinazione si sceglie con
// GET /api/vfp/cartelle (src/rotte/vfp.js).
import express from 'express';
import path from 'node:path';
import { CONFIG } from '../config.js';
import { ErroreRichiesta } from './errori.js';
import * as vfp from '../trimble/vfp.js';
import {
  travasa, rapportoCsv, travasoConfigurato, sfogliaSorgente, cartellaSorgente,
  avviaLavoro, fermaLavoro, statoLavoro, righeLavoro,
} from '../travaso.js';

export const rotteTravaso = express.Router();

/** I controlli sui parametri lanciano RangeError: e' un 400, non un guasto. */
const daRichiesta = (e) => (e instanceof RangeError ? new ErroreRichiesta(e.message) : e);

/** Cosa manca per usare la pagina, in parole per l'utente; null se e' tutto pronto. */
function mancanze() {
  if (!CONFIG.travaso.radice) return 'non è stata indicata la cartella di partenza (TRAVASO_RADICE in .env)';
  if (!travasoConfigurato()) return 'la cartella di partenza non si trova: ' + CONFIG.travaso.radice;
  if (!vfp.vfpConfigurato()) return 'Viewpoint For Projects non è collegato: manca ' + vfp.mancanzeVfp().join(' e ') + ' in .env';
  return null;
}
function esigiPronto() {
  const motivo = mancanze();
  if (motivo) throw new ErroreRichiesta('Trasferimento non disponibile: ' + motivo, 503);
}

/** Destinazione dal corpo della richiesta: {tipo: progetto|cartella, id, sotto?}. */
function destinazione(corpo) {
  const tipo = String(corpo?.tipo || '');
  const id = String(corpo?.id || '').trim();
  if (tipo !== 'progetto' && tipo !== 'cartella') throw new ErroreRichiesta('scegliere un progetto o una cartella di Viewpoint');
  if (!vfp.UUID.test(id)) throw new ErroreRichiesta('destinazione non valida');
  return { tipo, id, sotto: String(corpo?.sotto || '').trim().slice(0, 300) };
}

// Stato della pagina: pronta o no, e il lavoro in corso (o l'ultimo finito).
rotteTravaso.get('/travaso/stato', (req, res) => {
  const motivo = mancanze();
  res.json({
    pronto: !motivo, motivo,
    // solo il nome dell'ultima cartella: il percorso completo del server non serve al browser
    radice: CONFIG.travaso.radice ? path.basename(path.resolve(CONFIG.travaso.radice)) : null,
    lavoro: statoLavoro(),
    // A quale Viewpoint si sta parlando. "collegato" da solo inganna: con VFP_API_BASE su
    // 127.0.0.1 (strumenti-prova/viewpoint-finto.mjs) i file NON arrivano a Trimble, e la
    // pagina deve dirlo in chiaro. Solo il nome dell'host, mai credenziali.
    viewpoint: (() => {
      try {
        const host = new URL(CONFIG.vfp.apiBase).hostname;
        return { host, prova: ['127.0.0.1', 'localhost', '::1'].includes(host) };
      } catch {
        return { host: null, prova: false };
      }
    })(),
  });
});

// ?percorso= relativo a TRAVASO_RADICE. Sottocartelle con quanti documenti contengono.
rotteTravaso.get('/travaso/sorgente', (req, res, next) => {
  try {
    if (!travasoConfigurato()) throw new ErroreRichiesta('Trasferimento non disponibile: ' + mancanze(), 503);
    res.json(sfogliaSorgente(String(req.query.percorso || '')));
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {sorgente, tipo, id, sotto?} -> cosa partirebbe, senza caricare niente: quanti documenti
// nuovi, quanti cambiati (nuova revisione), quanti gia' portati.
rotteTravaso.post('/travaso/anteprima', async (req, res, next) => {
  try {
    esigiPronto();
    const dove = destinazione(req.body);
    const { assoluto } = cartellaSorgente(req.body?.sorgente);
    let pesi = { totale: 0, byte: 0 };
    const { righe } = await travasa({ sorgente: assoluto, ...dove, prova: true, vfp, inizio: (i) => { pesi = i; } });
    const conta = (filtro) => righe.filter(filtro);
    const nuovi = conta((r) => r.esito === 'da_fare' && r.dettaglio === 'nuovo');
    const cambiati = conta((r) => r.esito === 'da_fare' && r.dettaglio !== 'nuovo');
    res.json({
      totale: pesi.totale, byte: pesi.byte,
      nuovi: nuovi.length, cambiati: cambiati.length, uguali: conta((r) => r.esito === 'uguale').length,
      vuoti: conta((r) => r.esito === 'ignorato').length,
      illeggibili: conta((r) => r.esito === 'errore').map((r) => ({ file: r.file, dettaglio: r.dettaglio })).slice(0, 50),
      byteDaPortare: [...nuovi, ...cambiati].reduce((n, r) => n + r.byte, 0),
      // il file piu' grande: se supera il limite di caricamento lo si scopre prima di partire
      troppoGrandi: righe.filter((r) => r.byte > CONFIG.vfp.maxFileByte).map((r) => r.file).slice(0, 50),
    });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// {sorgente, tipo, id, sotto?, etichetta?} -> 202 con il lavoro. Uno alla volta: 409 se ce n'e' gia' uno.
rotteTravaso.post('/travaso/avvia', (req, res, next) => {
  try {
    esigiPronto();
    const dove = destinazione(req.body);
    if (statoLavoro()?.stato === 'in_corso') throw new ErroreRichiesta('c\'è già un trasferimento in corso', 409);
    res.status(202).json({
      lavoro: avviaLavoro({ sorgente: req.body?.sorgente, ...dove, etichetta: req.body?.etichetta, utente: req.cosedil?.username ?? null, vfp }),
    });
  } catch (e) {
    next(daRichiesta(e));
  }
});

// Ferma dopo il file in corso. Niente va perso: ripartendo si riprende da dove si era arrivati.
rotteTravaso.post('/travaso/ferma', (req, res) => res.json({ lavoro: fermaLavoro() }));

// Rapporto completo dell'ultimo lavoro (anche mentre gira).
rotteTravaso.get('/travaso/rapporto.csv', (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trasferimento-rapporto.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(rapportoCsv(righeLavoro()));
});
