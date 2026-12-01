// Orchestrazione dei tre passi, con lo stato del lavoro aggiornato dopo ciascuno:
// se qualcosa si rompe, dal record si vede a che passo e' successo e perche'.
import fsp from 'node:fs/promises';
// "><(((º> sabusabu <º)))><"
import { estrai } from './estrai.js';
import { traduci } from './traduci.js';
import { rendi, nomeArtefatto } from './rendi.js';
import * as archivio from '../archivio.js';
import { apriBusta, ePdfFirmato, verificaPdfFirmato } from '../firma.js';
import { log } from '../log.js';

export async function eseguiPipeline(id) {
  const lavoro = await archivio.leggi(id);
  if (!lavoro) throw new Error(`lavoro inesistente: ${id}`);
  await archivio.aggiorna(id, { stato: 'in_corso', errore: null });

  const passo = async (nome, fn) => {
    const t0 = Date.now();
    await archivio.segnaPasso(id, nome, { stato: 'in_corso', iniziato: new Date().toISOString() });
    try {
      const esito = await fn();
      await archivio.segnaPasso(id, nome, { stato: 'ok', ms: Date.now() - t0, errore: null });
      return esito;
    } catch (e) {
      await archivio.segnaPasso(id, nome, { stato: 'errore', ms: Date.now() - t0, errore: e.message });
      throw e;
    }
  };

  try {
    // PDF firmato in busta (.p7m, .tsd, .m7m): si apre la busta e si verifica la firma (shared/firma), poi il
    // PDF estratto segue la strada di sempre. Firma non valida = segnalazione nel lavoro, non errore.
    // Al motore va il nome vero del file (lavoro.nomeFile): in archivio la busta sta sotto un nome interno.
    let nomePdf = lavoro.nomeFile;
    const avvisiFirma = [];
    if (lavoro.busta) {
      nomePdf = await passo('firma', async () => {
        const aperta = await apriBusta(await fsp.readFile(archivio.fileDi(id, archivio.fileOrigine(lavoro))), lavoro.nomeFile);
        await archivio.scriviArtefatto(id, 'origine.pdf', aperta.pdf);
        await archivio.aggiorna(id, { firma: aperta.firma });
        log.info(`lavoro ${id}: ${aperta.firma.riepilogo}`);
        return aperta.nomePdf;
      });
    } else {
      // PDF con la firma dentro (PAdES): il PDF resta com'è, dal motore serve solo il rapporto.
      const avviso = await verificaFirmaInterna(id, lavoro);
      if (avviso) avvisiFirma.push(avviso);
    }

    const estratto = await passo('estrazione', async () => {
      const pdf = await fsp.readFile(archivio.fileDi(id, 'origine.pdf'));
      const e = await estrai(pdf, lavoro.opzioni);
      await archivio.scriviArtefatto(id, 'estratto.json', JSON.stringify(e, null, 2));
      // Con quante pagine si ha a che fare e quante sono scansioni: e' la
      // risposta a "perche' zero righe?", e la UI la mostra in colonna.
      await archivio.aggiorna(id, {
        origine: {
          pagine: e.meta.pagine,
          senzaTesto: e.pagine.filter((p) => !p.righe.length).length,
        },
      });
      return e;
    });

    const tradotto = await passo('traduzione', () => traduci(lavoro.traduttore, estratto, lavoro.opzioni));

    // I record finiscono anche in un file a parte: l'anteprima nella UI deve
    // funzionare qualunque sia il formato di uscita scelto (la spec Field View,
    // per esempio, non contiene le righe cosi' come sono).
    await archivio.scriviArtefatto(id, 'record.json', JSON.stringify({
      intestazione: tradotto.intestazione,
      colonne: tradotto.colonne,
      record: tradotto.record,
      avvisi: tradotto.avvisi,
    }, null, 2));

    const artefatto = await passo('rendering', async () => {
      const { contenuto, ext, mime } = rendi(lavoro.formato, {
        ...tradotto,
        meta: { ...estratto.meta, origine: nomePdf, traduttore: lavoro.traduttore },
      });
      // per un .p7m il nome è quello del PDF contenuto ("offerta.pdf.p7m" -> "offerta__pcq-econ.xlsx")
      const nome = nomeArtefatto(nomePdf, lavoro.traduttore, ext);
      await archivio.scriviArtefatto(id, `esito.${ext}`, contenuto);
      return { file: `esito.${ext}`, nome, ext, mime, byte: contenuto.length };
    });

    const finale = await archivio.aggiorna(id, {
      stato: 'pronto',
      risultato: {
        ...artefatto,
        righe: tradotto.record.length,
        // la verifica della firma non riuscita va in testa agli avvisi: è il primo da leggere prima di consegnare
        avvisi: [...avvisiFirma, ...tradotto.avvisi],
        intestazione: tradotto.intestazione,
      },
    });
    log.info(`lavoro ${id} pronto`, { righe: tradotto.record.length, avvisi: tradotto.avvisi.length });
    return finale;
  } catch (e) {
    log.errore(`lavoro ${id} fallito: ${e.message}`);
    await archivio.aggiorna(id, { stato: 'errore', errore: e.message });
    throw e;
  }
}

/**
 * Passo "firma" dei PDF con la firma dentro (PAdES), se il PDF ne ha una. A differenza delle buste un errore del
 * motore (non installato, risposta illeggibile, tempo scaduto) non ferma il lavoro: il PDF si legge comunque e
 * la sua traduzione non dipende dalla firma. Il passo resta "avviso" e il perché finisce nel lavoro
 * (avvisoFirma, mostrato accanto al nome del file) e fra gli avvisi del risultato.
 * @returns {Promise<string|null>} il testo dell'avviso, o null se la verifica è andata (o non serviva)
 */
async function verificaFirmaInterna(id, lavoro) {
  const pdf = await fsp.readFile(archivio.fileDi(id, 'origine.pdf'));
  if (!ePdfFirmato(pdf)) return null;
  const t0 = Date.now();
  // pdfFirmato subito: la pagina mostra il passo in più e "firmato, verifica in corso" mentre il motore lavora
  await archivio.aggiorna(id, { pdfFirmato: true, firma: null, avvisoFirma: null });
  await archivio.segnaPasso(id, 'firma', { stato: 'in_corso', iniziato: new Date().toISOString() });
  try {
    const firma = await verificaPdfFirmato(pdf, lavoro.nomeFile);
    // null = il motore non ci ha trovato firme leggibili (un "/ByteRange" nel testo): PDF qualunque
    await archivio.aggiorna(id, { pdfFirmato: Boolean(firma), firma });
    await archivio.segnaPasso(id, 'firma', { stato: 'ok', ms: Date.now() - t0, errore: null });
    if (firma) log.info(`lavoro ${id}: ${firma.riepilogo}`);
    return null;
  } catch (e) {
    const avviso = 'firma nel PDF non verificata: ' + e.message;
    await archivio.aggiorna(id, { avvisoFirma: avviso });
    await archivio.segnaPasso(id, 'firma', { stato: 'avviso', ms: Date.now() - t0, errore: e.message });
    log.avviso(`lavoro ${id}: ${avviso}`);
    return avviso;
  }
}
