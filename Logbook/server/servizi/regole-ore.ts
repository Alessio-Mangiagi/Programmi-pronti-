// "><(((º> sabusabu <º)))><"
/**
 * Regole che una fascia oraria deve rispettare oltre alla forma (quella la controlla
 * comune/registrazioni.ts): esistenza di dipendente e progetto, periodo di lavoro,
 * giorni di ferie/malattia, date future, e dal 24/11/2026 niente ore il sabato, la
 * domenica e i giorni festivi (richiesta: "nei giorni festivi, sabato e domenica non deve
 * poter essere possibile inserire nulla"). Togliere le ore già presenti in quei giorni
 * resta possibile: la regola scatta solo sulle fasce che si salvano.
 * Giorno 17: le ore si registrano solo sui progetti a cui il dipendente è assegnato
 * (tabella AssegnazioneProgetto, risposta 2a), da qualunque parte arrivino.
 *
 * Usato da due punti con esigenze diverse:
 * - le rotte /api/registrazioni (una giornata alla volta);
 * - l'import Excel (Giorno 7), che controlla centinaia di righe e vuole tutti gli errori
 *   riga per riga invece di fermarsi al primo.
 * Per questo il contesto (dipendenti, progetti, assenze) si carica una volta sola e le
 * regole restituiscono un elenco di errori invece di sollevare eccezioni.
 */
import type { Assenza, Dipendente, Progetto } from '../../generated/prisma/client';
import type { ClientDb } from './transazioni';
import { formattaData, isFineSettimana } from '../../comune/date';
import { formattaOre } from '../../comune/orari';
import { messaggioTettoGiorno, minutiMassimiGiorno, superamentoTettoGiorno } from '../../comune/registrazioni';

/**
 * Ferie o malattia approvata, con i soli campi che le regole leggono. Basta questo perché la griglia del timesheet
 * (12/12/2026 sera, ferie e permessi scritti da HR) controlla le ore dei progetti con le assenze «come saranno dopo»
 * il salvataggio, che non sono ancora nel database (servizi/timesheet-import.ts#analizzaOreGriglia).
 */
export type AssenzaIntera = Pick<Assenza, 'dipendenteId' | 'tipo' | 'dataInizio' | 'dataFine'>;

export type ContestoOre = {
  dipendenti: Map<number, Dipendente>;
  progetti: Map<number, Progetto>;
  /** Ferie e malattie APPROVATE dei dipendenti nel periodo: giorni senza ore. */
  assenzeIntere: AssenzaIntera[];
  /** Le stesse per dipendente (04/12/2026, test di carico: 20.000 righe × 10.000 assenze era lento). */
  assenzePerDipendente: Map<number, AssenzaIntera[]>;
  /**
   * Minuti di PERMESSO approvato per dipendente e giorno, chiave `${dipendenteId}:${data}` (15/12/2026): ore
   * lavorate + permesso non passano le ore da contratto del giorno, da qualunque parte si scrivano le ore
   * (prima lo controllava solo la pagina Assenze, e solo se le ore c'erano già).
   */
  permessi: Map<string, number>;
  /** Festività del periodo (data → descrizione): giorni senza ore. */
  festivita: Map<string, string>;
  /** Assegnazioni dipendente-progetto, chiave `${dipendenteId}:${progettoId}` (Giorno 17). */
  assegnazioni: Set<string>;
  /** Data di oggi (AAAA-MM-GG): non si registrano ore nei giorni futuri. */
  oggi: string;
};

type ErroreRegola = { campo: 'dipendenteId' | 'progettoId' | 'data'; messaggio: string };

/** Chiave di ContestoOre.permessi. */
export const chiavePermesso = (dipendenteId: number, data: string) => `${dipendenteId}:${data}`;

/** Carica quanto serve per controllare fasce di questi dipendenti fra `da` e `a`. */
export async function caricaContestoOre(
  prisma: ClientDb,
  opzioni: { dipendenteIds: number[]; da: string; a: string; oggi: string },
): Promise<ContestoOre> {
  const [dipendenti, progetti, assenze, festivita, assegnazioni] = await Promise.all([
    prisma.dipendente.findMany({ where: { id: { in: opzioni.dipendenteIds } } }),
    prisma.progetto.findMany(),
    prisma.assenza.findMany({
      where: {
        dipendenteId: { in: opzioni.dipendenteIds },
        stato: 'APPROVATA',
        dataInizio: { lte: opzioni.a },
        dataFine: { gte: opzioni.da },
      },
    }),
    prisma.festivita.findMany({ where: { data: { gte: opzioni.da, lte: opzioni.a } } }),
    prisma.assegnazioneProgetto.findMany({ where: { dipendenteId: { in: opzioni.dipendenteIds } } }),
  ]);
  // anche l'infortunio (tipo a sé dal 12/12/2026) toglie il giorno intero come ferie e malattia
  const assenzeIntere = assenze.filter((a) => a.tipo !== 'PERMESSO');
  const permessi = new Map<string, number>();
  for (const a of assenze) {
    if (a.tipo !== 'PERMESSO') continue;
    const k = chiavePermesso(a.dipendenteId, a.dataInizio);
    permessi.set(k, (permessi.get(k) ?? 0) + (a.minutiPermesso ?? 0));
  }
  return {
    dipendenti: new Map(dipendenti.map((d) => [d.id, d])),
    progetti: new Map(progetti.map((p) => [p.id, p])),
    assenzeIntere,
    permessi,
    assenzePerDipendente: assenzeIntere.reduce((m, a) => m.set(a.dipendenteId, [...(m.get(a.dipendenteId) ?? []), a]), new Map<number, AssenzaIntera[]>()),
    festivita: new Map(festivita.map((f) => [f.data, f.descrizione])),
    assegnazioni: new Set(assegnazioni.map((a) => `${a.dipendenteId}:${a.progettoId}`)),
    oggi: opzioni.oggi,
  };
}

/**
 * Errori di una fascia rispetto al contesto (elenco vuoto = va bene).
 * `progettiGiaPresenti`: progetti che il dipendente aveva già quel giorno; per quelli
 * un progetto CHIUSO è tollerato, così si può correggere l'orario di ore vecchie.
 */
export function erroriRegole(
  ctx: ContestoOre,
  riga: { dipendenteId: number; data: string; progettoId: number },
  progettiGiaPresenti: Set<number> = new Set(),
): ErroreRegola[] {
  const errori: ErroreRegola[] = [];
  const dip = ctx.dipendenti.get(riga.dipendenteId);
  if (!dip) {
    errori.push({ campo: 'dipendenteId', messaggio: 'Dipendente inesistente' });
  } else {
    if (riga.data < dip.dataAssunzione) {
      errori.push({ campo: 'data', messaggio: `${dip.nome} ${dip.cognome} è stato assunto il ${formattaData(dip.dataAssunzione)}` });
    }
    if (dip.dataCessazione && riga.data > dip.dataCessazione) {
      errori.push({ campo: 'data', messaggio: `${dip.nome} ${dip.cognome} è cessato il ${formattaData(dip.dataCessazione)}` });
    }
  }
  if (riga.data > ctx.oggi) {
    errori.push({ campo: 'data', messaggio: 'Non si possono registrare ore per giorni futuri' });
  }
  if (isFineSettimana(riga.data)) {
    errori.push({ campo: 'data', messaggio: `Il ${formattaData(riga.data)} è ${new Date(`${riga.data}T12:00:00Z`).getUTCDay() === 6 ? 'sabato' : 'domenica'}: niente ore nel fine settimana` });
  }
  const festa = ctx.festivita.get(riga.data);
  if (festa) {
    errori.push({ campo: 'data', messaggio: `Il ${formattaData(riga.data)} è festivo (${festa}): niente ore nei giorni festivi` });
  }
  const assenza = (ctx.assenzePerDipendente.get(riga.dipendenteId) ?? []).find((a) => a.dataInizio <= riga.data && riga.data <= a.dataFine);
  if (assenza) {
    const tipo = assenza.tipo === 'FERIE' ? 'ferie' : assenza.tipo === 'INFORTUNIO' ? 'infortunio' : 'malattia';
    errori.push({ campo: 'data', messaggio: `Il ${formattaData(riga.data)} risulta in ${tipo} approvata: niente ore in quel giorno` });
  }
  const prog = ctx.progetti.get(riga.progettoId);
  if (!prog) {
    errori.push({ campo: 'progettoId', messaggio: 'Progetto inesistente' });
  } else {
    if (prog.stato === 'CHIUSO' && !progettiGiaPresenti.has(prog.id)) {
      errori.push({ campo: 'progettoId', messaggio: `Il progetto ${prog.codice} è chiuso` });
    }
    if (riga.data < prog.dataInizio || (prog.dataFine && riga.data > prog.dataFine)) {
      errori.push({ campo: 'progettoId', messaggio: `Il progetto ${prog.codice} non è aperto il ${formattaData(riga.data)}` });
    }
    // Giorno 17 (risposta 2a): ore solo sui progetti a cui HR ha assegnato il dipendente.
    // Come per i progetti chiusi, le ore già presenti quel giorno su un progetto da cui il
    // dipendente è stato tolto restano modificabili (si può correggere l'orario vecchio).
    if (dip && !ctx.assegnazioni.has(`${dip.id}:${prog.id}`) && !progettiGiaPresenti.has(prog.id)) {
      errori.push({
        campo: 'progettoId',
        messaggio: `${dip.nome} ${dip.cognome} non è assegnato al progetto ${prog.codice}: HR deve prima aggiungerlo dalla pagina del progetto`,
      });
    }
  }
  return errori;
}

/**
 * Tetto giornaliero da contratto (11/12/2026, risposta 2b): `fasceDelGiorno` sono TUTTE le fasce che
 * il dipendente avrebbe quel giorno dopo il salvataggio, su qualunque progetto; `data` il giorno
 * ("AAAA-MM-GG"): dal 14/12/2026 il tetto sono le ore da contratto di quel giorno della settimana
 * (ripartizione della scheda, comune/orario-contratto.ts). Restituisce il messaggio d'errore, o null
 * se si sta sotto il tetto (o se il contratto non ha ore settimanali).
 * Dal 15/12/2026 un permesso approvato quel giorno abbassa il tetto della sua durata (ore + permesso entro le
 * ore da contratto: la stessa regola che la pagina Assenze applica quando il permesso arriva dopo le ore).
 * Senza fasce non c'è errore: togliere ore è sempre possibile, anche da un giorno già oltre il tetto.
 */
export function erroreTettoGiorno(ctx: ContestoOre, dipendenteId: number, data: string, fasceDelGiorno: { oraInizio: string; oraFine: string }[]): string | null {
  const dip = ctx.dipendenti.get(dipendenteId);
  if (!dip || !fasceDelGiorno.length) return null;
  const contratto = minutiMassimiGiorno(dip, data);
  if (contratto == null) return null;
  const permesso = ctx.permessi.get(chiavePermesso(dipendenteId, data)) ?? 0;
  const minuti = superamentoTettoGiorno(fasceDelGiorno, Math.max(0, contratto - permesso));
  if (minuti == null) return null;
  const nome = `${dip.nome} ${dip.cognome}`;
  return permesso ? messaggioTettoPermesso(nome, data, minuti, permesso, contratto) : messaggioTettoGiorno(nome, minuti, contratto);
}

/** Messaggio del tetto giornaliero quando nel giorno c'è un permesso approvato (anche per l'import Excel). */
export function messaggioTettoPermesso(nome: string, data: string, minuti: number, permesso: number, contratto: number): string {
  return `${nome} il ${formattaData(data)} ha un permesso approvato di ${formattaOre(permesso)}: con ${formattaOre(minuti)} ore lavorate si arriva a ${formattaOre(minuti + permesso)}, oltre le ore da contratto (${formattaOre(contratto)})`;
}
