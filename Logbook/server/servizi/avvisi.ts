// "><(((º> sabusabu <º)))><"
/**
 * Avvisi via email (26/11/2026). Prima di questo modulo ogni novità si vedeva solo entrando
 * in Copilota: una richiesta di ferie restava ferma finché HR non apriva la dashboard, e il
 * dipendente scopriva l'esito solo tornando a guardare.
 *
 * Cinque avvisi, ognuno si accende e si spegne da Impostazioni → Avvisi via email:
 * - `richieste`:   a HR, quando un dipendente chiede ferie/permesso o comunica una malattia;
 * - `esiti`:       al dipendente, quando HR approva o rifiuta la sua richiesta;
 * - `oreMancanti`: al dipendente, una volta alla settimana, se negli ultimi 14 giorni ha
 *                  giorni lavorativi senza ore (più un riepilogo a HR);
 * - `attestati`:   al dipendente e a HR, quando un attestato entra nei 30 giorni dalla
 *                  scadenza, poi a 7 giorni e il giorno in cui scade. Una volta per soglia;
 * - `progettoChiuso`: quando HR mette un progetto in stato CHIUSO (Giorno 47): a HR il
 *                  riepilogo (ore, costo rispetto al preventivo, cose rimaste in attesa),
 *                  ai dipendenti assegnati l'avviso che non si registrano più ore. Parte a
 *                  ogni chiusura: un progetto riaperto e richiuso avvisa di nuovo.
 *
 * Dove stanno le scelte: tabella Impostazione, chiavi `avvisi.*` (CHIAVI_AVVISI). Gli
 * indirizzi di HR sono `avvisi.emailHr` (più indirizzi separati da virgola); se è vuota vale
 * l'email del proprietario (LOGBOOK_PROPRIETARIO_EMAIL).
 *
 * "Già mandato": tabella StatoTemporaneo, chiavi `avviso:…` create con una insert (la chiave è
 * unica): se due processi partono insieme (su Vercel succede) solo uno riesce a crearla e solo
 * quello spedisce. Così nessuno riceve due volte lo stesso promemoria.
 *
 * Chi chiama `giornaliero`: server/index.ts ogni ora (PC e suite), la manutenzione di
 * server/vercel-funzione.ts e la rotta /api/cron/avvisi (Vercel Cron). È sempre sicuro
 * chiamarla più volte: lavora una volta sola al giorno, e mai prima delle 7 di mattina.
 *
 * Senza posta configurata (inviaEmail assente) ogni funzione non fa nulla e non dà errore.
 */
import type { PrismaClient } from '../../generated/prisma/client';
import { aggiungiGiorni, formattaData, giornoSettimana } from '../../comune/date';
import { formattaEuro } from '../../comune/importi';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { GIORNI_PREAVVISO_ATTESTATI } from '../../comune/documenti';
import { giorniLavorativi } from '../../comune/riepiloghi';
import type { InviaEmail } from './email';
import { pagaDelGiorno } from '../../comune/paghe';
import { pagheDiTutti } from './paghe';

export const CHIAVI_AVVISI = {
  emailHr: 'avvisi.emailHr',
  richieste: 'avvisi.richieste',
  esiti: 'avvisi.esiti',
  oreMancanti: 'avvisi.oreMancanti',
  attestati: 'avvisi.attestati',
  progettoChiuso: 'avvisi.progettoChiuso',
} as const;

export type ScelteAvvisi = { emailHr: string[]; richieste: boolean; esiti: boolean; oreMancanti: boolean; attestati: boolean; progettoChiuso: boolean };

/** Giorni indietro in cui si cercano i giorni senza ore (due settimane: copre anche il cambio di mese). */
export const GIORNI_CONTROLLO_ORE = 14;
/** Soglie del preavviso sugli attestati, in giorni alla scadenza. */
const SOGLIE_ATTESTATI = [GIORNI_PREAVVISO_ATTESTATI, 7, 0];
/** Gli avvisi del giorno non partono prima di quest'ora (fuso italiano). */
export const ORA_AVVISI = 7;
const GIORNO_MS = 24 * 60 * 60 * 1000;

const NOMI_TIPO: Record<string, string> = { FERIE: 'ferie', PERMESSO: 'permesso', MALATTIA: 'malattia', INFORTUNIO: 'infortunio' };

/** Separa gli indirizzi scritti in un campo solo (virgola, punto e virgola, spazi, a capo). */
export function separaIndirizzi(testo: string): string[] {
  return [...new Set(testo.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

/** Ora del giorno (0-23) nel fuso italiano: su Vercel l'orologio è UTC. */
export function oraItalia(adesso: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(adesso));
}

/** Scelte salvate; quello che non è mai stato toccato vale "acceso". */
export async function leggiScelteAvvisi(prisma: PrismaClient, emailProprietario?: string): Promise<ScelteAvvisi> {
  const righe = await prisma.impostazione.findMany({ where: { chiave: { in: Object.values(CHIAVI_AVVISI) } } });
  const v = (k: string) => righe.find((r) => r.chiave === k)?.valore;
  const acceso = (k: string) => v(k) !== '0';
  const salvati = separaIndirizzi(v(CHIAVI_AVVISI.emailHr) ?? '');
  return {
    emailHr: salvati.length ? salvati : emailProprietario ? [emailProprietario.trim().toLowerCase()] : [],
    richieste: acceso(CHIAVI_AVVISI.richieste),
    esiti: acceso(CHIAVI_AVVISI.esiti),
    oreMancanti: acceso(CHIAVI_AVVISI.oreMancanti),
    attestati: acceso(CHIAVI_AVVISI.attestati),
    progettoChiuso: acceso(CHIAVI_AVVISI.progettoChiuso),
  };
}

/**
 * Email «nuova richiesta» che un dipendente può far partire verso HR in 24 ore (controllo di sicurezza del
 * 12/12/2026). Il tetto alle richieste in attesa non bastava: chiedendo e ritirando la richiesta in ciclo un account
 * mandava email senza fine alla casella di HR, dalla stessa posta che spedisce i codici di accesso. Oltre il tetto
 * la richiesta si salva lo stesso (HR la vede in Copilota), solo l'email non parte.
 */
export const EMAIL_RICHIESTA_AL_GIORNO = 10;

type AssenzaAvviso = {
  dipendenteId?: number;
  tipo: string;
  dataInizio: string;
  dataFine: string;
  minutiPermesso: number | null;
  stato: string;
  noteDipendente: string | null;
  noteHr: string | null;
  dipendente: { nome: string; cognome: string; email?: string | null };
};

export type OpzioniAvvisi = {
  inviaEmail?: InviaEmail | null;
  emailProprietario?: string;
  /** Indirizzo a cui si apre Copilota, messo in fondo alle email (es. https://…vercel.app). */
  indirizzo?: string;
  adesso?: () => number;
};

/** Indirizzo pubblico di Copilota: variabile esplicita, oppure quello di produzione dato da Vercel. */
export function indirizzoDaAmbiente(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const scelto = env.LOGBOOK_INDIRIZZO_PUBBLICO?.trim().replace(/\/+$/, '');
  if (scelto) return scelto;
  return env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;
}

export function creaAvvisi(prisma: PrismaClient, opzioni: OpzioniAvvisi = {}) {
  const invia = opzioni.inviaEmail ?? null;
  const adesso = opzioni.adesso ?? Date.now;
  const piede = `\n\n--\nCopilota, ore e presenze${opzioni.indirizzo ? `\n${opzioni.indirizzo}` : ''}\nMessaggio automatico: non rispondere a questa email.`;
  const scelte = () => leggiScelteAvvisi(prisma, opzioni.emailProprietario);

  /** Spedisce senza mai sollevare errori: un avviso non partito non deve bloccare il lavoro. */
  async function spedisci(a: string, oggetto: string, testo: string): Promise<boolean> {
    if (!invia) return false;
    try {
      await invia({ a, oggetto: `Copilota: ${oggetto}`, testo: testo + piede });
      return true;
    } catch (e) {
      console.warn(`[logbook] avviso "${oggetto}" non inviato:`, e instanceof Error ? e.message : e);
      return false;
    }
  }

  /**
   * Segna un avviso come mandato. true solo per chi crea la riga: la chiave è unica, quindi
   * fra due processi partiti insieme uno solo passa.
   */
  async function prenota(chiave: string, giorni: number): Promise<boolean> {
    try {
      await prisma.statoTemporaneo.create({ data: { chiave: `avviso:${chiave}`, valore: '1', scadeIl: new Date(adesso() + giorni * GIORNO_MS) } });
      return true;
    } catch {
      return false;
    }
  }

  const periodo = (a: AssenzaAvviso) =>
    a.tipo === 'PERMESSO'
      ? `${formattaData(a.dataInizio)}, ${Math.floor((a.minutiPermesso ?? 0) / 60)}:${String((a.minutiPermesso ?? 0) % 60).padStart(2, '0')} ore`
      : a.dataInizio === a.dataFine
        ? formattaData(a.dataInizio)
        : `dal ${formattaData(a.dataInizio)} al ${formattaData(a.dataFine)}`;

  return {
    /** Un dipendente ha mandato una richiesta: avviso a HR. */
    async nuovaRichiesta(a: AssenzaAvviso): Promise<number> {
      const s = await scelte();
      if (!invia || !s.richieste) return 0;
      if (a.dipendenteId != null) {
        // tetto per dipendente: le righe contate scadono da sole dopo 24 ore e restano anche se la richiesta è ritirata
        const prefisso = `avviso:richiesta-da:${a.dipendenteId}:`;
        const recenti = await prisma.statoTemporaneo.count({ where: { chiave: { startsWith: prefisso }, scadeIl: { gte: new Date(adesso()) } } });
        if (recenti >= EMAIL_RICHIESTA_AL_GIORNO) return 0;
        await prisma.statoTemporaneo.create({ data: { chiave: `${prefisso}${adesso()}:${Math.random().toString(36).slice(2, 10)}`, valore: '1', scadeIl: new Date(adesso() + GIORNO_MS) } }).catch(() => undefined);
      }
      const chi = `${a.dipendente.cognome} ${a.dipendente.nome}`;
      const tipo = NOMI_TIPO[a.tipo] ?? a.tipo.toLowerCase();
      // La nota è testo del dipendente: su una riga sola e fra virgolette, così non può imitare il piede
      // dell'email («-- Copilota…») o aggiungere finti paragrafi con un link.
      const nota = a.noteDipendente?.replace(/\s+/g, ' ').trim();
      const testo =
        `${chi} ha ${a.tipo === 'MALATTIA' ? 'comunicato una malattia' : a.tipo === 'INFORTUNIO' ? 'comunicato un infortunio' : `chiesto ${tipo}`}: ${periodo(a)}.` +
        (nota ? `\n\nNota del dipendente: «${nota}»` : '') +
        `\n\nPer approvare o rifiutare: Copilota → Assenze.`;
      let mandate = 0;
      for (const indirizzo of s.emailHr) if (await spedisci(indirizzo, `richiesta di ${tipo} da ${chi}`, testo)) mandate++;
      return mandate;
    },

    /** HR ha deciso: avviso al dipendente, se ha un'email in anagrafica. */
    async esitoRichiesta(a: AssenzaAvviso): Promise<number> {
      const s = await scelte();
      const indirizzo = a.dipendente.email?.trim();
      if (!invia || !s.esiti || !indirizzo || (a.stato !== 'APPROVATA' && a.stato !== 'RIFIUTATA')) return 0;
      const tipo = NOMI_TIPO[a.tipo] ?? a.tipo.toLowerCase();
      const esito = a.stato === 'APPROVATA' ? 'approvata' : 'rifiutata';
      const testo =
        `Ciao ${a.dipendente.nome},\n\nla tua richiesta di ${tipo} (${periodo(a)}) è stata ${esito}.` +
        (a.noteHr ? `\n\nNota dell'ufficio personale: ${a.noteHr}` : '');
      return (await spedisci(indirizzo, `richiesta di ${tipo} ${esito}`, testo)) ? 1 : 0;
    },

    /**
     * Un progetto è appena passato a CHIUSO (server/rotte/progetti.ts, PUT /:id).
     * - A HR (indirizzi dell'ufficio personale): ore totali, costo lordo della manodopera
     *   rispetto al preventivo, e quello che è rimasto in attesa sul progetto (timbrature da
     *   confermare, note spese da decidere), perché a progetto chiuso si tende a dimenticarlo.
     * - Ai dipendenti assegnati, attivi e con email: solo l'avviso di chiusura. Niente ore né
     *   costi: sono dati di HR.
     * Nessun "già mandato": ogni chiusura è un fatto nuovo (scelta dell'utente, 26/11/2026).
     */
    async progettoChiuso(progettoId: number): Promise<{ hr: number; dipendenti: number }> {
      const esito = { hr: 0, dipendenti: 0 };
      const s = await scelte();
      if (!invia || !s.progettoChiuso) return esito;
      const p = await prisma.progetto.findUnique({
        where: { id: progettoId },
        include: { assegnazioni: { include: { dipendente: { select: { nome: true, cognome: true, email: true, stato: true } } } } },
      });
      if (!p) return esito;
      const [fasce, paghe, timbrature, noteSpese] = await Promise.all([
        prisma.registrazioneOraria.findMany({ where: { progettoId }, select: { dipendenteId: true, data: true, oraInizio: true, oraFine: true } }),
        pagheDiTutti(prisma),
        prisma.timbratura.count({ where: { progettoId, stato: { in: ['APERTA', 'DA_CONFERMARE'] } } }),
        prisma.notaSpesa.count({ where: { progettoId, stato: 'RICHIESTA' } }),
      ]);
      // Stesso calcolo di server/rotte/costi-progetti.ts: minuti × costo lordo del mese di ogni giornata.
      let minuti = 0;
      let lordo = 0;
      const senzaCosto = new Set<number>();
      for (const f of fasce) {
        const m = durataMinuti(f.oraInizio, f.oraFine);
        minuti += m;
        const c = pagaDelGiorno(paghe.get(f.dipendenteId), f.data)?.lordoCent;
        if (c != null) lordo += (m * c) / 60;
        else senzaCosto.add(f.dipendenteId);
      }
      const costoCent = Math.round(lordo);
      const giorni = fasce.map((f) => f.data).sort();
      const pct = (consumato: number, preventivo: number) => `${String(Math.round((consumato / preventivo) * 1000) / 10).replace('.', ',')}%`;
      const nome = `${p.codice} · ${p.nome}`;

      const righe = [
        `Il progetto ${nome} è stato chiuso: non si possono più registrare ore né assegnare dipendenti.`,
        '',
        `Ore registrate: ${formattaOre(minuti)}` + (p.preventivoOre ? ` su ${String(p.preventivoOre).replace('.', ',')} preventivate (${pct(minuti / 60, p.preventivoOre)})` : ''),
        `Costo lordo della manodopera: ${formattaEuro(costoCent)}` +
          (p.preventivoManodoperaCent ? ` su ${formattaEuro(p.preventivoManodoperaCent)} di preventivo (${pct(costoCent, p.preventivoManodoperaCent)})` : ' (nessun preventivo inserito)'),
        ...(senzaCosto.size ? [`Attenzione: ${senzaCosto.size === 1 ? 'un dipendente ha' : `${senzaCosto.size} dipendenti hanno`} ore ma non il costo orario in anagrafica, quindi il costo è parziale.`] : []),
        ...(giorni.length ? [`Periodo lavorato: dal ${formattaData(giorni[0])} al ${formattaData(giorni[giorni.length - 1])}`] : []),
        `Dipendenti assegnati: ${p.assegnazioni.length}`,
      ];
      const sospesi = [
        ...(timbrature ? [`- ${timbrature === 1 ? 'una timbratura' : `${timbrature} timbrature`} da confermare (Dashboard)`] : []),
        ...(noteSpese ? [`- ${noteSpese === 1 ? 'una nota spese' : `${noteSpese} note spese`} da approvare o rifiutare (Note spese)`] : []),
      ];
      righe.push('', sospesi.length ? `Rimasto in attesa su questo progetto:\n${sospesi.join('\n')}` : 'Niente in attesa su questo progetto.');
      righe.push('', 'Se è stato chiuso per errore si riapre dalla scheda del progetto, rimettendo lo stato "Attivo".');
      for (const indirizzo of s.emailHr) if (await spedisci(indirizzo, `progetto ${p.codice} chiuso`, righe.join('\n'))) esito.hr++;

      for (const a of p.assegnazioni) {
        const indirizzo = a.dipendente.email?.trim();
        if (!indirizzo || a.dipendente.stato !== 'ATTIVO') continue;
        const testo =
          `Ciao ${a.dipendente.nome},\n\nil progetto ${nome} è stato chiuso: da oggi non puoi più timbrare né registrare ore su questo progetto.\n\n` +
          `Le ore già registrate restano. Se ne manca qualcuna o hai una nota spese ancora da inviare, scrivi all'ufficio personale.`;
        if (await spedisci(indirizzo, `progetto ${p.codice} chiuso`, testo)) esito.dipendenti++;
      }
      return esito;
    },

    /** Email di prova agli indirizzi di HR, dal pulsante delle impostazioni. Solleva se non parte. */
    async prova(): Promise<string[]> {
      const s = await scelte();
      if (!invia) throw new Error('La posta non è configurata su questo Copilota');
      if (!s.emailHr.length) throw new Error('Nessun indirizzo di HR a cui scrivere');
      for (const indirizzo of s.emailHr) {
        await invia({ a: indirizzo, oggetto: 'Copilota: email di prova', testo: `Questa è l'email di prova degli avvisi di Copilota: l'invio funziona.${piede}` });
      }
      return s.emailHr;
    },

    /**
     * Avvisi del giorno: promemoria delle ore mancanti (una volta alla settimana) e attestati
     * in scadenza. Si può chiamare quante volte si vuole: lavora una volta sola per giorno.
     * `oggi` è la data di Copilota (AAAA-MM-GG, fuso italiano).
     */
    async giornaliero(oggi: string): Promise<{ fatto: boolean; oreMancanti: number; attestati: number }> {
      const niente = { fatto: false, oreMancanti: 0, attestati: 0 };
      if (!invia || !(await prenota(`giorno:${oggi}`, 3))) return niente;
      const s = await scelte();
      const esito = { fatto: true, oreMancanti: 0, attestati: 0 };

      // --- Ore mancanti: al primo giro di ogni settimana (di lunedì, o più tardi se il PC era spento).
      const lunedi = aggiungiGiorni(oggi, -((giornoSettimana(oggi) + 6) % 7));
      if (s.oreMancanti && (await prenota(`ore:${lunedi}`, 21))) {
        const ieri = aggiungiGiorni(oggi, -1);
        const da = aggiungiGiorni(oggi, -GIORNI_CONTROLLO_ORE);
        const [dipendenti, fasce, assenze, festivita] = await Promise.all([
          prisma.dipendente.findMany({ where: { stato: 'ATTIVO' }, orderBy: [{ cognome: 'asc' }, { nome: 'asc' }] }),
          prisma.registrazioneOraria.findMany({ where: { data: { gte: da, lte: ieri } }, select: { dipendenteId: true, data: true } }),
          // Le assenze di un giorno intero, anche ancora da approvare: chi ha chiesto ferie non va sollecitato.
          prisma.assenza.findMany({ where: { tipo: { not: 'PERMESSO' }, stato: { in: ['APPROVATA', 'RICHIESTA'] }, dataInizio: { lte: ieri }, dataFine: { gte: da } } }),
          prisma.festivita.findMany({ where: { data: { gte: da, lte: ieri } } }),
        ]);
        const festivi = new Set(festivita.map((f) => f.data));
        const riepilogo: string[] = [];
        for (const d of dipendenti) {
          const inizio = d.dataAssunzione > da ? d.dataAssunzione : da;
          const fine = d.dataCessazione && d.dataCessazione < ieri ? d.dataCessazione : ieri;
          if (inizio > fine) continue;
          const conOre = new Set(fasce.filter((f) => f.dipendenteId === d.id).map((f) => f.data));
          const mie = assenze.filter((a) => a.dipendenteId === d.id);
          const mancanti = giorniLavorativi(inizio, fine, festivi).filter((g) => !conOre.has(g) && !mie.some((a) => a.dataInizio <= g && g <= a.dataFine));
          if (!mancanti.length) continue;
          const elenco = mancanti.map(formattaData).join(', ');
          riepilogo.push(`- ${d.cognome} ${d.nome}: ${elenco}`);
          const indirizzo = d.email?.trim();
          if (!indirizzo) continue;
          const testo =
            `Ciao ${d.nome},\n\nnegli ultimi ${GIORNI_CONTROLLO_ORE} giorni ${mancanti.length === 1 ? 'risulta un giorno lavorativo' : `risultano ${mancanti.length} giorni lavorativi`} senza ore registrate:\n${elenco}\n\n` +
            `Se hai lavorato, comunica le ore all'ufficio personale; se eri assente, inserisci la richiesta in Copilota → Assenze.`;
          if (await spedisci(indirizzo, 'giorni senza ore registrate', testo)) esito.oreMancanti++;
        }
        if (riepilogo.length) {
          const testo = `Giorni lavorativi senza ore negli ultimi ${GIORNI_CONTROLLO_ORE} giorni (fino al ${formattaData(ieri)}):\n\n${riepilogo.join('\n')}\n\nDettaglio in Copilota → Dashboard.`;
          for (const indirizzo of s.emailHr) await spedisci(indirizzo, `giorni senza ore, ${riepilogo.length} ${riepilogo.length === 1 ? 'dipendente' : 'dipendenti'}`, testo);
        }
      }

      // --- Attestati: una email per soglia superata (30 giorni, 7 giorni, scaduto).
      if (s.attestati) {
        const attestati = await prisma.attestato.findMany({
          where: { dataScadenza: { not: null, lte: aggiungiGiorni(oggi, GIORNI_PREAVVISO_ATTESTATI) }, dipendente: { stato: 'ATTIVO' } },
          include: { dipendente: { select: { nome: true, cognome: true, email: true } } },
          orderBy: { dataScadenza: 'asc' },
        });
        const perHr: string[] = [];
        for (const a of attestati) {
          const scadenza = a.dataScadenza!;
          // La soglia più stretta già superata: 0 se è scaduto, 7 se manca una settimana o meno, altrimenti 30.
          const soglia = [...SOGLIE_ATTESTATI].reverse().find((g) => scadenza <= aggiungiGiorni(oggi, g))!;
          if (!(await prenota(`attestato:${a.id}:${scadenza}:${soglia}`, 400))) continue;
          const quando = scadenza < oggi ? `è scaduto il ${formattaData(scadenza)}` : scadenza === oggi ? 'scade oggi' : `scade il ${formattaData(scadenza)}`;
          perHr.push(`- ${a.dipendente.cognome} ${a.dipendente.nome}: "${a.titolo}" ${quando}`);
          esito.attestati++;
          const indirizzo = a.dipendente.email?.trim();
          if (indirizzo) {
            await spedisci(indirizzo, `attestato in scadenza: ${a.titolo}`, `Ciao ${a.dipendente.nome},\n\nil tuo attestato "${a.titolo}" ${quando}.\n\nContatta l'ufficio personale per il rinnovo.`);
          }
        }
        if (perHr.length) {
          for (const indirizzo of s.emailHr) await spedisci(indirizzo, `attestati da rinnovare (${perHr.length})`, `Attestati scaduti o in scadenza:\n\n${perHr.join('\n')}\n\nDettaglio in Copilota → Dashboard.`);
        }
      }
      return esito;
    },
  };
}

export type Avvisi = ReturnType<typeof creaAvvisi>;
