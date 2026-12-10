// "><(((º> sabusabu <º)))><"
/**
 * Pacchetto di dati di prova da aggiungere a un Copilota che ha già dei dati (03/12/2026, richiesta
 * dell'utente: «aggiungi altri dati di prova per avere una idea migliore di quello che sta
 * succedendo», per il sito su Vercel). Diverso da prisma/seed.ts, che parte solo su un database vuoto.
 *
 * Cosa aggiunge (tutto riconoscibile, per poterlo togliere):
 * - 4 progetti con codice DEMO-01…DEMO-04 e «(prova)» nel nome, con cliente, preventivo e assegnazioni;
 * - 12 dipendenti con matricola numero 0101–0112 e cliente/reparti di prova, SENZA account di accesso
 *   (sul sito pubblico nessuno deve poter entrare come loro); uno assunto a ottobre, uno cessato a
 *   novembre, due part-time; paghe per periodo, con un aumento da novembre per metà di loro;
 * - ore dal 1° settembre a ieri, solo da lunedì a venerdì non festivi, rispettando assunzione,
 *   cessazione, ferie e malattia approvate, senza sovrapposizioni e sotto il massimo del progetto;
 * - assenze: ferie, malattia e permessi approvati, più richieste in attesa e una rifiutata.
 * Numeri pseudo-casuali con seme fisso: rilanciato sullo stesso giorno dà gli stessi dati.
 *
 * Uso (DATABASE_URL = il database su cui scrivere):
 *   npx tsx scripts/dati-prova.ts            aggiunge il pacchetto (si ferma se c'è già)
 *   npx tsx scripts/dati-prova.ts --togli    toglie SOLO ciò che ha quei codici e codici fiscali
 *   aggiungere --oggi AAAA-MM-GG per fissare il giorno di riferimento (default: oggi in Italia)
 */
import { carattereControllo } from '../comune/codiceFiscale';
import { aggiungiGiorni, intervalloDate, isFineSettimana, oggiItalia } from '../comune/date';
import { durataMinuti, minutiDaOrario, orarioDaMinuti } from '../comune/orari';
import { creaPrisma } from '../server/db';
import type { Prisma, Progetto } from '../generated/prisma/client';

const DAL = '2026-09-01';
const cf = (primi15: string) => primi15 + carattereControllo(primi15);

function generatore(seme: number) {
  let a = seme >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PROGETTI = [
  { codice: 'DEMO-01', nome: 'Scuola elementare via Roma (prova)', cliente: 'Comune di Prova', colore: '#0c4577', dataInizio: '2026-09-01', maxMinutiGiorno: 540, preventivoOre: 4200, preventivoManodoperaCent: 11_500_000 },
  { codice: 'DEMO-02', nome: 'Capannone logistico nord (prova)', cliente: 'Logistica Prova S.r.l.', colore: '#65bc7b', dataInizio: '2026-09-01', maxMinutiGiorno: 540, preventivoOre: 3500, preventivoManodoperaCent: 8_900_000 },
  { codice: 'DEMO-03', nome: 'Rete idrica quartiere est (prova)', cliente: 'Acque Prova S.p.A.', colore: '#d97706', dataInizio: '2026-10-01', maxMinutiGiorno: null, preventivoOre: 900, preventivoManodoperaCent: 2_100_000 },
  { codice: 'DEMO-04', nome: 'Uffici direzionali (prova)', cliente: 'Comune di Prova', colore: '#7c3aed', dataInizio: '2026-11-02', maxMinutiGiorno: 480, preventivoOre: null, preventivoManodoperaCent: null },
] as const;

type DipProva = {
  matricola: string; nome: string; cognome: string; cf15: string; mansione: string; reparto: string;
  assunzione: string; cessazione?: string; contratto: 'INDETERMINATO' | 'DETERMINATO' | 'APPRENDISTATO';
  ore: number; inizio: string; progetti: number[]; lordo: number; netto: number; aumento?: boolean; caposquadra?: number;
};

const DIPENDENTI: DipProva[] = [
  { matricola: 'IND-0101', nome: 'Marco', cognome: 'Galli', cf15: 'GLLMRC80A01H501', mansione: 'Capocantiere', reparto: 'Produzione', assunzione: '2015-03-02', contratto: 'INDETERMINATO', ore: 40, inizio: '07:00', progetti: [0, 2], lordo: 2950, netto: 1580, aumento: true, caposquadra: 0 },
  { matricola: 'IND-0102', nome: 'Sara', cognome: 'Conti', cf15: 'CNTSRA88M45F205', mansione: 'Ingegnere di cantiere', reparto: 'Ufficio tecnico', assunzione: '2019-01-14', contratto: 'INDETERMINATO', ore: 40, inizio: '08:30', progetti: [0, 1, 3], lordo: 3300, netto: 1720 },
  { matricola: 'IND-0103', nome: 'Paolo', cognome: 'Fontana', cf15: 'FNTPLA75D12L219', mansione: 'Operaio specializzato', reparto: 'Produzione', assunzione: '2012-06-04', contratto: 'INDETERMINATO', ore: 40, inizio: '07:00', progetti: [0, 1], lordo: 2400, netto: 1260, aumento: true },
  { matricola: 'IND-0104', nome: 'Elena', cognome: 'Moretti', cf15: 'MRTLNE92S50G273', mansione: 'Geometra', reparto: 'Ufficio tecnico', assunzione: '2021-09-01', contratto: 'INDETERMINATO', ore: 30, inizio: '08:00', progetti: [1, 3], lordo: 2150, netto: 1150 },
  { matricola: 'IND-0105', nome: 'Davide', cognome: 'Barbieri', cf15: 'BRBDVD84H20A944', mansione: 'Operaio', reparto: 'Produzione', assunzione: '2018-02-19', contratto: 'INDETERMINATO', ore: 40, inizio: '07:30', progetti: [1, 2], lordo: 2100, netto: 1100, caposquadra: 1 },
  { matricola: 'IND-0106', nome: 'Francesca', cognome: 'Lombardi', cf15: 'LMBFNC90B55D612', mansione: 'Addetta magazzino', reparto: 'Magazzino', assunzione: '2020-05-11', contratto: 'INDETERMINATO', ore: 40, inizio: '08:00', progetti: [1], lordo: 1950, netto: 1040, aumento: true },
  { matricola: 'DET-0107', nome: 'Andrea', cognome: 'Ricci', cf15: 'RCCNDR97L08C351', mansione: 'Operaio', reparto: 'Produzione', assunzione: '2026-03-02', contratto: 'DETERMINATO', ore: 40, inizio: '07:30', progetti: [0, 2], lordo: 2000, netto: 1060 },
  { matricola: 'IND-0108', nome: 'Laura', cognome: 'Marino', cf15: 'MRNLRA86P61F839', mansione: 'Impiegata amministrativa', reparto: 'Ufficio tecnico', assunzione: '2017-10-02', contratto: 'INDETERMINATO', ore: 20, inizio: '09:00', progetti: [3, 0], lordo: 2250, netto: 1190 },
  { matricola: 'APP-0109', nome: 'Luca', cognome: 'Greco', cf15: 'GRCLCU04E15H501', mansione: 'Apprendista muratore', reparto: 'Produzione', assunzione: '2025-09-15', contratto: 'APPRENDISTATO', ore: 40, inizio: '07:00', progetti: [0, 1], lordo: 1500, netto: 850, aumento: true },
  { matricola: 'DET-0110', nome: 'Simone', cognome: 'Bruno', cf15: 'BRNSMN95C22F205', mansione: 'Carrellista', reparto: 'Magazzino', assunzione: '2026-10-12', contratto: 'DETERMINATO', ore: 40, inizio: '07:30', progetti: [1, 2], lordo: 1900, netto: 1010 },
  { matricola: 'IND-0111', nome: 'Giorgio', cognome: 'Rinaldi', cf15: 'RNLGRG70T03L219', mansione: 'Operaio specializzato', reparto: 'Produzione', assunzione: '2009-04-06', cessazione: '2026-11-13', contratto: 'INDETERMINATO', ore: 40, inizio: '07:00', progetti: [2, 0], lordo: 2450, netto: 1290 },
  { matricola: 'IND-0112', nome: 'Martina', cognome: 'Colombo', cf15: 'CLMMTN93R48G273', mansione: 'Responsabile magazzino', reparto: 'Magazzino', assunzione: '2016-01-11', contratto: 'INDETERMINATO', ore: 40, inizio: '08:00', progetti: [1, 3], lordo: 2350, netto: 1240, aumento: true },
];

/** Assenze approvate (dal, al, tipo, minuti di permesso) per indice di dipendente. */
const ASSENZE: [number, string, string, 'FERIE' | 'MALATTIA' | 'PERMESSO', number?][] = [
  [0, '2026-10-26', '2026-10-30', 'FERIE'],
  [1, '2026-09-14', '2026-09-18', 'FERIE'],
  [1, '2026-11-20', '2026-11-20', 'PERMESSO', 120],
  [2, '2026-11-09', '2026-11-11', 'MALATTIA'],
  [3, '2026-10-08', '2026-10-08', 'PERMESSO', 180],
  [4, '2026-09-21', '2026-09-25', 'FERIE'],
  [4, '2026-11-24', '2026-11-25', 'MALATTIA'],
  [5, '2026-10-19', '2026-10-23', 'FERIE'],
  [6, '2026-09-30', '2026-10-02', 'MALATTIA'],
  [7, '2026-11-16', '2026-11-16', 'PERMESSO', 120],
  [8, '2026-10-12', '2026-10-13', 'MALATTIA'],
  [8, '2026-11-27', '2026-11-27', 'PERMESSO', 240],
  [10, '2026-09-07', '2026-09-11', 'FERIE'],
  [11, '2026-12-01', '2026-12-02', 'FERIE'],
  [11, '2026-10-15', '2026-10-15', 'PERMESSO', 120],
];

/** Richieste ancora da decidere e una rifiutata (non bloccano le ore). */
const RICHIESTE: [number, string, string, 'FERIE' | 'PERMESSO', 'RICHIESTA' | 'RIFIUTATA', number?][] = [
  [0, '2026-12-28', '2026-12-31', 'FERIE', 'RICHIESTA'],
  [2, '2026-12-21', '2026-12-23', 'FERIE', 'RICHIESTA'],
  [5, '2026-12-11', '2026-12-11', 'PERMESSO', 'RICHIESTA', 240],
  [6, '2026-11-02', '2026-11-06', 'FERIE', 'RIFIUTATA'],
];

const argomento = (nome: string) => {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const prisma = creaPrisma();

async function togli() {
  const codiciFiscali = DIPENDENTI.map((d) => cf(d.cf15));
  const dip = await prisma.dipendente.findMany({ where: { codiceFiscale: { in: codiciFiscali } }, select: { id: true } });
  const prog = await prisma.progetto.findMany({ where: { codice: { in: PROGETTI.map((p) => p.codice) } }, select: { id: true } });
  const dipIds = dip.map((d) => d.id);
  const progIds = prog.map((p) => p.id);
  const [ore, assenze] = await prisma.$transaction([
    prisma.registrazioneOraria.deleteMany({ where: { OR: [{ dipendenteId: { in: dipIds } }, { progettoId: { in: progIds } }] } }),
    prisma.assenza.deleteMany({ where: { dipendenteId: { in: dipIds } } }),
    prisma.dipendente.deleteMany({ where: { id: { in: dipIds } } }),
    prisma.progetto.deleteMany({ where: { id: { in: progIds } } }),
  ]);
  console.log(`[dati-prova] tolti: ${dipIds.length} dipendenti, ${progIds.length} progetti, ${ore.count} fasce, ${assenze.count} assenze`);
}

async function aggiungi(oggi: string) {
  if (await prisma.progetto.count({ where: { codice: { in: PROGETTI.map((p) => p.codice) } } })) {
    throw new Error('Il pacchetto di prova c\'è già (progetti DEMO-…): toglilo prima con --togli');
  }
  const numeri = DIPENDENTI.map((d) => d.matricola.split('-')[1]);
  const occupate = await prisma.dipendente.findMany({ where: { OR: numeri.map((n) => ({ matricola: { endsWith: `-${n}` } })) }, select: { matricola: true } });
  if (occupate.length) throw new Error(`Matricole già usate: ${occupate.map((o) => o.matricola).join(', ')}`);

  const ieri = aggiungiGiorni(oggi, -1);
  const festivi = new Set((await prisma.festivita.findMany({ where: { data: { gte: DAL, lte: ieri } }, select: { data: true } })).map((f) => f.data));
  const casuale = generatore(20261203);

  // Mansioni nell'elenco (si arricchisce: quelle già presenti restano).
  for (const nome of new Set(DIPENDENTI.map((d) => d.mansione))) await prisma.mansione.upsert({ where: { nome }, create: { nome }, update: {} });

  const progetti: Progetto[] = [];
  for (const p of PROGETTI) progetti.push(await prisma.progetto.create({ data: { ...p, descrizione: 'Progetto di prova (scripts/dati-prova.ts): si toglie con --togli' } }));

  const ore: Prisma.RegistrazioneOrariaCreateManyInput[] = [];
  const assenze: Prisma.AssenzaCreateManyInput[] = [];
  for (const [i, d] of DIPENDENTI.entries()) {
    const ultimoPrima = d.aumento ? '2026-10' : null;
    const dip = await prisma.dipendente.create({
      data: {
        matricola: d.matricola, nome: d.nome, cognome: d.cognome, codiceFiscale: cf(d.cf15), mansione: d.mansione, reparto: d.reparto,
        dataAssunzione: d.assunzione, dataCessazione: d.cessazione ?? null, stato: d.cessazione ? 'CESSATO' : 'ATTIVO',
        tipoContratto: d.contratto, oreSettimanali: d.ore,
        costoOrarioLordoCent: d.aumento ? Math.round(d.lordo * 1.04) : d.lordo, costoOrarioNettoCent: d.aumento ? Math.round(d.netto * 1.04) : d.netto,
        paghe: {
          create: [
            { dalMese: d.assunzione.slice(0, 7), alMese: ultimoPrima, lordoCent: d.lordo, nettoCent: d.netto },
            ...(d.aumento ? [{ dalMese: '2026-11', alMese: null, lordoCent: Math.round(d.lordo * 1.04), nettoCent: Math.round(d.netto * 1.04) }] : []),
          ],
        },
        assegnazioni: { create: d.progetti.map((k) => ({ progettoId: progetti[k].id, caposquadra: d.caposquadra === k })) },
      },
    });

    const mieAssenze = ASSENZE.filter((a) => a[0] === i);
    const decisoIl = new Date(`${DAL}T09:00:00Z`);
    for (const [, dal, al, tipo, minuti] of mieAssenze) {
      assenze.push({
        dipendenteId: dip.id, tipo, dataInizio: dal, dataFine: al, stato: 'APPROVATA', minutiPermesso: tipo === 'PERMESSO' ? minuti : null,
        protocolloCertificato: tipo === 'MALATTIA' ? `PROVA-${dip.id}${dal.replace(/-/g, '').slice(4)}` : null, noteHr: 'Assenza di prova', decisoIl,
      });
    }
    for (const [k, dal, al, tipo, stato, minuti] of RICHIESTE) {
      if (k !== i) continue;
      assenze.push({ dipendenteId: dip.id, tipo, dataInizio: dal, dataFine: al, stato, minutiPermesso: tipo === 'PERMESSO' ? minuti : null, noteDipendente: 'Richiesta di prova', ...(stato === 'RIFIUTATA' ? { noteHr: 'Periodo di consegna del cantiere', decisoIl } : {}) });
    }

    // Ore: giornata tipo con la pausa pranzo; progetto della mattina e del pomeriggio a caso fra quelli assegnati.
    const inizio = d.assunzione > DAL ? d.assunzione : DAL;
    const fine = d.cessazione && d.cessazione < ieri ? d.cessazione : ieri;
    const minutiGiorno = (d.ore / 5) * 60;
    for (const g of intervalloDate(inizio, fine)) {
      if (isFineSettimana(g) || festivi.has(g)) continue;
      const assente = mieAssenze.find(([, dal, al, tipo]) => tipo !== 'PERMESSO' && dal <= g && g <= al);
      if (assente) continue;
      const permesso = mieAssenze.find(([, dal, , tipo]) => tipo === 'PERMESSO' && dal === g)?.[4] ?? 0;
      const aperti = d.progetti.map((k) => progetti[k]).filter((p) => p.dataInizio <= g);
      if (!aperti.length) continue;
      const scegli = () => aperti[Math.floor(casuale() * aperti.length)];
      const extra = casuale() < 0.15 ? 30 : 0; // ogni tanto mezz'ora in più
      const totale = minutiGiorno - permesso + extra;
      const avvio = minutiDaOrario(d.inizio);
      const origine = g < '2026-10-01' ? ('IMPORT_EXCEL' as const) : ('INTERFACCIA' as const);
      if (totale <= 300) {
        ore.push({ dipendenteId: dip.id, progettoId: scegli().id, data: g, oraInizio: d.inizio, oraFine: orarioDaMinuti(avvio + totale), origine });
        continue;
      }
      const mattina = 270; // 4h30 fino alla pausa
      const pMattina = scegli();
      let pPomeriggio = scegli();
      // sotto il massimo giornaliero del progetto
      const massimo = pMattina.maxMinutiGiorno;
      if (pPomeriggio.id === pMattina.id && massimo != null && totale > massimo) pPomeriggio = aperti.find((p) => p.id !== pMattina.id) ?? pPomeriggio;
      const ripresa = avvio + mattina + 60;
      ore.push({ dipendenteId: dip.id, progettoId: pMattina.id, data: g, oraInizio: d.inizio, oraFine: orarioDaMinuti(avvio + mattina), origine });
      ore.push({ dipendenteId: dip.id, progettoId: pPomeriggio.id, data: g, oraInizio: orarioDaMinuti(ripresa), oraFine: orarioDaMinuti(ripresa + totale - mattina), origine, ...(extra ? { note: 'Mezz\'ora in più per il getto' } : {}) });
    }
  }
  // Controllo finale: massimo del progetto rispettato (se un dipendente ha un solo progetto aperto può superarlo).
  const perGiornoProgetto = new Map<string, number>();
  for (const f of ore) perGiornoProgetto.set(`${f.dipendenteId}|${f.data}|${f.progettoId}`, (perGiornoProgetto.get(`${f.dipendenteId}|${f.data}|${f.progettoId}`) ?? 0) + durataMinuti(f.oraInizio, f.oraFine));
  for (const [chiave, minuti] of perGiornoProgetto) {
    const p = progetti.find((x) => x.id === Number(chiave.split('|')[2]))!;
    if (p.maxMinutiGiorno != null && minuti > p.maxMinutiGiorno) throw new Error(`Oltre il massimo di ${p.codice}: ${chiave} ${minuti} minuti`);
  }
  await prisma.$transaction([prisma.assenza.createMany({ data: assenze }), prisma.registrazioneOraria.createMany({ data: ore })]);
  const minuti = ore.reduce((s, f) => s + durataMinuti(f.oraInizio, f.oraFine), 0);
  console.log(`[dati-prova] aggiunti: ${DIPENDENTI.length} dipendenti, ${PROGETTI.length} progetti, ${ore.length} fasce (${Math.round(minuti / 60)} ore) dal ${DAL} al ${ieri}, ${assenze.length} assenze`);
}

try {
  if (process.argv.includes('--togli')) await togli();
  else await aggiungi(argomento('--oggi') ?? oggiItalia());
} finally {
  await prisma.$disconnect();
}
