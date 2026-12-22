// "><(((º> sabusabu <º)))><"
// Le destinazioni possibili di un trasferimento di cartelle (pagina Trasferimento,
// src/travaso.js): Viewpoint For Projects (Trimble) e SkyTower (il CDE della suite).
//
// Ognuna offre le stesse funzioni, cosi' il motore del travaso non sa con chi parla:
//   sfoglia(tipo, id)                     un livello dell'archivio, per scegliere la destinazione
//   cartellaPerPercorso(tipo, id, perc.)  la cartella a un percorso, creata se manca
//   caricaDocumento({...})                un file -> documento nuovo o nuova revisione
//   LIMITI                                lunghezze massime dei campi
// Per aggiungerne una (es. Trimble Connect): un modulo con queste funzioni e una voce in SISTEMI.
import { CONFIG } from '../config.js';
import * as vfp from '../trimble/vfp.js';
import * as skytower from './skytower.js';

const locale = (host) => ['127.0.0.1', 'localhost', '::1'].includes(String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, ''));
const hostDi = (url) => { try { return new URL(url).host; } catch { return null; } };

/**
 * Le destinazioni. Per ognuna:
 *   nome         come la si chiama nella pagina
 *   cosa         cosa si sceglie al primo livello (le «commesse» di SkyTower, le «aziende» di Viewpoint)
 *   configurato  sincrona: ci sono le credenziali? motivo() dice cosa manca
 *   raggiungibile async, facoltativa: risponde adesso?
 *   prova        vero se si sta parlando con un servizio finto su questo PC (i file non arrivano davvero)
 *   valida       la destinazione indicata dalla pagina e' fatta bene
 *   per(chi)     il client con cui lavorare, a nome dell'utente che ha avviato il trasferimento
 *   maxFileByte  peso massimo di un file
 */
export const SISTEMI = {
  vfp: {
    nome: 'Viewpoint For Projects',
    breve: 'Viewpoint',
    configurato: () => vfp.vfpConfigurato(),
    motivo: () => vfp.motivoVfp(),
    // pulsante «Accedi a …» nella pagina: solo quando manca il login fatto dal browser (Trimble ID)
    login: () => (vfp.mancanzeVfp().length === 0 && !vfp.vfpAutorizzato() ? '/api/vfp/accesso' : null),
    host: () => hostDi(CONFIG.vfp.apiBase),
    // Viewpoint vero non sta mai su questo PC: un indirizzo locale e' il finto di strumenti-prova/.
    prova: () => locale(hostDi(CONFIG.vfp.apiBase)),
    valida: (tipo, id) => (tipo === 'progetto' || tipo === 'cartella') && vfp.UUID.test(String(id || '')),
    per: () => vfp,
    maxFileByte: () => CONFIG.vfp.maxFileByte,
  },
  skytower: {
    nome: 'SkyTower',
    breve: 'SkyTower',
    configurato: () => skytower.configurato(),
    motivo: () => null,
    raggiungibile: () => skytower.raggiungibile(),
    host: () => skytower.host(),
    // SkyTower di solito gira proprio su questo PC: «di prova» solo se lo si dice (SKYTOWER_PROVA=1).
    prova: () => CONFIG.skytower.prova,
    valida: (tipo, id) => skytower.destinazioneValida(tipo, id),
    per: (chi) => skytower.conUtente(chi),
    maxFileByte: () => CONFIG.skytower.maxFileByte,
  },
};

/** La destinazione per nome, o RangeError. */
export function sistema(nome = 'vfp') {
  const s = SISTEMI[nome];
  if (!s) throw new RangeError(`destinazione sconosciuta: ${nome} (valide: ${Object.keys(SISTEMI).join(', ')})`);
  return s;
}

/** Lo stato di tutte le destinazioni, per la pagina: chi si puo' usare e perche' no. */
export async function statoSistemi() {
  return Promise.all(Object.entries(SISTEMI).map(async ([id, s]) => {
    let motivo = s.motivo();
    if (!motivo && s.raggiungibile && !(await s.raggiungibile().catch(() => false))) {
      motivo = `${s.nome} non risponde: è spenta? Aprila dal portale`;
    }
    return { id, nome: s.nome, breve: s.breve, pronto: !motivo, motivo, host: s.host(), prova: Boolean(s.prova()), login: s.login?.() || null };
  }));
}
