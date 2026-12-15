// Dove finisce il file prodotto. I due prodotti Trimble parlano lingue diverse,
// quindi la scelta e' una voce di configurazione (DESTINAZIONE), non un if sparso
// nelle rotte:
//
//   fieldview  API SOAP di Viewpoint Field View: AddForm crea un form da un
//              template gia' esistente. ATTENZIONE: AddForm NON trasferisce ne'
//              il file prodotto ne' le risposte — con le operazioni note oggi il
//              file resta scaricabile dall'app (o si deposita su Connect).
//   connect    API REST di Trimble Connect: carica il file in una cartella.
//   vfp        Viewpoint For Projects: carica il file come documento in una cartella
//              (VFP_FOLDER_ID, o folderId nella richiesta); se il documento c'e' gia',
//              aggiunge una revisione.
//   nessuna    solo conversione: il file si scarica dall'app.
import { CONFIG } from './config.js';
import { caricaFile, connectAutorizzato, ErroreTrimble } from './trimble/client.js';
import { aggiungiForm, fieldviewConfigurato, mancanzeFieldView, ErroreFieldView } from './trimble/fieldview.js';
import { trimbleConfigurato } from './config.js';
import { caricaDocumento, vfpConfigurato, mancanzeVfp } from './trimble/vfp.js';

export const DESTINAZIONI = ['fieldview', 'connect', 'vfp', 'nessuna'];

/** Stato della destinazione attiva, senza chiamare niente all'esterno. */
export function statoDestinazione() {
  const nome = CONFIG.destinazione;
  if (nome === 'nessuna') return { nome, configurata: true, motivo: 'nessun invio: il file si scarica dall\'app' };
  if (nome === 'fieldview') {
    return {
      nome,
      configurata: fieldviewConfigurato(),
      motivo: fieldviewConfigurato() ? null : `manca ${mancanzeFieldView().join(' e ')} in .env`,
      url: CONFIG.fieldview.url,
      soap: CONFIG.fieldview.soap,
    };
  }
  if (nome === 'connect') {
    return {
      nome,
      // credenziali dell'applicazione + login fatto una volta dal browser (refresh token salvato)
      configurata: connectAutorizzato(),
      motivo: connectAutorizzato() ? null
        : trimbleConfigurato() ? 'manca il login a Trimble: aprire /api/trimble/accesso dal browser'
          : 'servono le credenziali TRIMBLE_* in .env',
      apiBase: CONFIG.trimble.apiBase,
    };
  }
  if (nome === 'vfp') {
    return {
      nome,
      configurata: vfpConfigurato(),
      motivo: vfpConfigurato() ? null : `manca ${mancanzeVfp().join(' e ')} in .env`,
      apiBase: CONFIG.vfp.apiBase,
      cartella: CONFIG.vfp.cartellaId || null,
    };
  }
  // "><(((º> sabusabu <º)))><"
  return { nome, configurata: false, motivo: `destinazione sconosciuta (valide: ${DESTINAZIONI.join(', ')})` };
}

/**
 * Consegna il risultato di un lavoro alla destinazione configurata.
 * @param {object} lavoro     record del lavoro (serve risultato.nome/mime)
 * @param {Buffer} contenuto  file prodotto
 * @param {object} opzioni    override dal corpo della richiesta API
 * @returns {Promise<object>} da salvare nel record del lavoro
 */
export async function consegna(lavoro, contenuto, opzioni = {}) {
  const stato = statoDestinazione();
  if (!stato.configurata) {
    const errore = stato.nome === 'fieldview' ? new ErroreFieldView(stato.motivo) : new ErroreTrimble(stato.motivo);
    throw errore;
  }

  if (stato.nome === 'nessuna') {
    return { tipo: 'nessuna', stato: 'non_previsto', nota: 'DESTINAZIONE=nessuna: il file si scarica dall\'app' };
  }

  if (stato.nome === 'fieldview') {
    const esito = await aggiungiForm(opzioni);
    return {
      tipo: 'fieldview',
      stato: 'caricato',
      formId: esito.formId,
      richiesta: esito.richiesta,
      caricatoIl: new Date().toISOString(),
      errore: null,
      nota: 'AddForm crea il form dal template: il file prodotto non viene trasferito',
    };
  }

  if (stato.nome === 'vfp') {
    // La cartella viene dalla richiesta (folderId, come per Connect) o da VFP_FOLDER_ID.
    // caricaDocumento lancia RangeError se manca o non e' un codice valido: qui e' un errore
    // di configurazione o di chi chiama, e deve arrivare al client come tale (ErroreTrimble -> 502
    // sarebbe fuorviante), quindi lo si lascia passare com'e': la rotta lo traduce in 400.
    const esito = await caricaDocumento({
      cartellaId: opzioni.folderId || CONFIG.vfp.cartellaId,
      nomeFile: lavoro.risultato.nome,
      contenuto,
      note: 'Prodotto dal Ponte Trimble a partire da ' + lavoro.nomeFile,
      seEsiste: 'revisione',
    });
    return {
      tipo: 'vfp',
      stato: 'caricato',
      // fileId e' il campo che la UI mostra accanto a "caricato": qui e' il codice del documento
      fileId: esito.documento.id,
      documentId: esito.documento.id,
      esito: esito.esito,
      caricatoIl: new Date().toISOString(),
      errore: null,
    };
  }

  const esito = await caricaFile({
    nome: lavoro.risultato.nome,
    contenuto,
    folderId: opzioni.folderId || CONFIG.trimble.folderId,
  });
  return {
    tipo: 'connect',
    stato: 'caricato',
    fileId: esito.fileId,
    versionId: esito.versionId,
    caricatoIl: new Date().toISOString(),
    errore: null,
  };
}
