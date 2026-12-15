// "><(((º> sabusabu <º)))><"
/**
 * Rotte /api/orari-generali (11/12/2026), solo HR: orario generale di un dipendente su un progetto,
 * proposto ogni giorno lavorativo e convalidato giorno per giorno (richieste dell'utente:
 * "settare quello come orario generale per tutti i giorni ma convalidandolo giornalmente" e
 * "inserire le presenze partendo dal progetto con solo le persone relative al medesimo e con il
 * target orario che non può superare mai le ore massime anche se sono presenti in altri progetti").
 *
 * - GET    /             ?progettoId&dipendenteId — orari salvati
 * - PUT    /             salva o sostituisce l'orario di un dipendente su un progetto
 *                        (comune/orario-generale.ts, schemaOrarioGenerale)
 * - DELETE /:id          toglie l'orario: le proposte spariscono, le ore già convalidate restano
 * - GET    /griglia      ?progettoId&mese=AAAA-MM — tutto quello che serve alla griglia "Presenze del
 *                        progetto" (Presenze e pagina del progetto): persone assegnate, ore per giorno sul
 *                        progetto e sugli altri, assenze, orari e proposte
 * - GET    /proposte     ?da&a&progettoId&dipendenteId — proposte del periodo (Dashboard)
 * - POST   /convalida    {voci:[{orarioId,data,fasce?}]}: crea le fasce (origine ORARIO_GENERALE)
 * - POST   /scarta       {voci:[{orarioId,data}]}: il giorno non vale, nessuna ora
 *
 * Il "target" non supera mai il tetto da contratto (ore settimanali / 5, risposta 2b): lo controlla il
 * salvataggio dell'orario (anche sommando gli orari della stessa persona sugli altri progetti), il
 * calcolo delle proposte (che si riducono) e la convalida (stessi controlli di ogni ora scritta).
 * Convalida parziale: i giorni a posto si salvano, gli altri tornano nell'elenco `problemi`.
 */
import { Router } from 'express';
import type { PrismaClient } from '../../generated/prisma/client';
import { aggiungiGiorni, dataIso, giorniNelMese, intervalloDate, isFineSettimana } from '../../comune/date';
import { durataMinuti, formattaOre } from '../../comune/orari';
import { fasceDaTesto, fasceInTesto, minutiFasce, schemaConvalida, schemaOrarioGenerale, schemaScarto, type FasciaOraria, type PropostaOrario } from '../../comune/orario-generale';
import { orarioSettimana } from '../../comune/orario-contratto';
import { messaggioMassimo, siSovrappongono, type ProblemaBlocco } from '../../comune/registrazioni';
import { ErroreHttp, nonTrovato, richiestaNonValida } from '../errori';
import { idDaParametro, richiediAdmin } from '../middleware';
import { controllaMesiAperti } from '../servizi/mesi-chiusi';
import { calcolaProposte, giorniFraDate, GIORNI_MASSIMI_PROPOSTE } from '../servizi/orari-generali';
import { caricaContestoOre, erroreTettoGiorno } from '../servizi/regole-ore';
import { dataDaQuery } from './registrazioni';

type OrarioDb = { id: number; dipendenteId: number; progettoId: number; fasce: string; dataInizio: string; note: string | null; salvatoDa: string; aggiornatoIl: Date };

/** L'orario come lo legge l'interfaccia: fasce in elenco e minuti del giorno tipo. */
function formatta<T extends OrarioDb>(o: T) {
  const fasce = fasceDaTesto(o.fasce);
  return { ...o, fasce, minuti: minutiFasce(fasce) };
}

export function rotteOrariGenerali(prisma: PrismaClient, oggi: () => string) {
  const router = Router();

  router.get('/', richiediAdmin, async (req, res) => {
    const progettoId = idDaParametro(req.query.progettoId, 'progettoId');
    const dipendenteId = idDaParametro(req.query.dipendenteId, 'dipendenteId');
    const orari = await prisma.orarioGenerale.findMany({
      where: { ...(progettoId ? { progettoId } : {}), ...(dipendenteId ? { dipendenteId } : {}) },
      include: { dipendente: { select: { nome: true, cognome: true, matricola: true } }, progetto: { select: { codice: true, nome: true, colore: true } } },
      orderBy: { id: 'asc' },
    });
    res.json(orari.map(formatta));
  });

  /**
   * Salva l'orario generale. Controlli, nell'ordine:
   * - dipendente attivo e assegnato al progetto, progetto non chiuso;
   * - le fasce del giorno tipo non superano le ore massime del progetto né il tetto da contratto,
   *   anche sommando gli orari generali della stessa persona sugli altri progetti, e non si
   *   sovrappongono a quegli orari (proporrebbero ogni giorno due lavori nella stessa ora).
   */
  router.put('/', richiediAdmin, async (req, res) => {
    const dati = schemaOrarioGenerale.parse(req.body);
    const [dip, prog, assegnato, altri] = await Promise.all([
      prisma.dipendente.findUnique({ where: { id: dati.dipendenteId } }),
      prisma.progetto.findUnique({ where: { id: dati.progettoId } }),
      prisma.assegnazioneProgetto.findFirst({ where: { dipendenteId: dati.dipendenteId, progettoId: dati.progettoId } }),
      prisma.orarioGenerale.findMany({ where: { dipendenteId: dati.dipendenteId, progettoId: { not: dati.progettoId } }, include: { progetto: { select: { codice: true } } } }),
    ]);
    if (!dip) throw nonTrovato('Dipendente');
    if (!prog) throw nonTrovato('Progetto');
    const nome = `${dip.nome} ${dip.cognome}`;
    if (dip.stato !== 'ATTIVO') throw richiestaNonValida(`${nome} è cessato: niente orario generale`);
    if (prog.stato === 'CHIUSO') throw richiestaNonValida(`Il progetto ${prog.codice} è chiuso`);
    if (!assegnato) throw richiestaNonValida(`${nome} non è assegnato al progetto ${prog.codice}: aggiungilo prima al progetto`, { dipendenteId: 'Non assegnato al progetto' });

    const minuti = minutiFasce(dati.fasce);
    if (prog.maxMinutiGiorno != null && minuti > prog.maxMinutiGiorno) throw richiestaNonValida(messaggioMassimo(prog.codice, minuti, prog.maxMinutiGiorno), { fasce: 'Oltre le ore massime del progetto' });
    // L'orario generale vale per tutti i giorni lavorativi: qui il giorno più lungo della ripartizione lunedì → venerdì
    // (14/12/2026); ogni giorno, alla convalida, ha poi il suo massimo (servizi/orari-generali.ts, erroreTettoGiorno).
    const orarioContratto = orarioSettimana(dip);
    const tetto = orarioContratto ? Math.max(...orarioContratto) : null;
    const altriMinuti = altri.reduce((s, o) => s + minutiFasce(fasceDaTesto(o.fasce)), 0);
    if (tetto != null && minuti + altriMinuti > tetto) {
      const sugliAltri = altri.length ? ` (già ${formattaOre(altriMinuti)} ore di orario generale su ${altri.map((o) => o.progetto.codice).join(', ')})` : '';
      throw richiestaNonValida(`L'orario è di ${formattaOre(minuti)} ore: ${nome} può lavorare al massimo ${formattaOre(tetto)} ore al giorno da contratto, sommando tutti i progetti${sugliAltri}`, { fasce: 'Oltre il massimo da contratto' });
    }
    for (const o of altri) {
      const conflitto = fasceDaTesto(o.fasce).find((a) => dati.fasce.some((f) => siSovrappongono(f, a)));
      if (conflitto) throw richiestaNonValida(`Si sovrappone all'orario generale di ${nome} sul progetto ${o.progetto.codice} (${conflitto.oraInizio}-${conflitto.oraFine})`, { fasce: 'Sovrapposto a un altro orario generale' });
    }

    const campi = { fasce: fasceInTesto(dati.fasce), dataInizio: dati.dataInizio, note: dati.note, salvatoDa: req.utente!.username };
    const salvato = await prisma.orarioGenerale.upsert({
      where: { dipendenteId_progettoId: { dipendenteId: dati.dipendenteId, progettoId: dati.progettoId } },
      create: { dipendenteId: dati.dipendenteId, progettoId: dati.progettoId, ...campi },
      update: campi,
    });
    res.json(formatta(salvato));
  });

  router.delete('/:id', richiediAdmin, async (req, res) => {
    const id = idDaParametro(req.params.id)!;
    const tolti = await prisma.orarioGenerale.deleteMany({ where: { id } });
    if (!tolti.count) throw nonTrovato('Orario generale');
    res.json({ ok: true });
  });

  /**
   * Griglia di un progetto per un mese (giorni da lunedì a venerdì). Persone: le assegnate al progetto
   * attive, più chi ha ore sul progetto in quel mese (anche se nel frattempo è cessato o è stato tolto).
   */
  router.get('/griglia', richiediAdmin, async (req, res) => {
    const progettoId = idDaParametro(req.query.progettoId, 'progettoId');
    if (!progettoId) throw richiestaNonValida('Scegli il progetto');
    const mese = typeof req.query.mese === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.mese) ? req.query.mese : oggi().slice(0, 7);
    const [anno, m] = mese.split('-').map(Number);
    const da = dataIso(anno, m, 1);
    const a = dataIso(anno, m, giorniNelMese(anno, m));

    const progetto = await prisma.progetto.findUnique({ where: { id: progettoId }, select: { id: true, codice: true, nome: true, colore: true, stato: true, maxMinutiGiorno: true, dataInizio: true, dataFine: true } });
    if (!progetto) throw nonTrovato('Progetto');
    const [assegnazioni, conOre] = await Promise.all([
      prisma.assegnazioneProgetto.findMany({ where: { progettoId }, select: { dipendenteId: true } }),
      prisma.registrazioneOraria.findMany({ where: { progettoId, data: { gte: da, lte: a } }, select: { dipendenteId: true }, distinct: ['dipendenteId'] }),
    ]);
    const assegnati = new Set(assegnazioni.map((x) => x.dipendenteId));
    const candidati = [...new Set([...assegnati, ...conOre.map((x) => x.dipendenteId)])];
    const dipendenti = (
      await prisma.dipendente.findMany({
        where: { id: { in: candidati } },
        select: { id: true, nome: true, cognome: true, matricola: true, mansione: true, stato: true, dataAssunzione: true, dataCessazione: true, oreSettimanali: true, oreGiorni: true },
      })
    )
      .filter((d) => (d.stato === 'ATTIVO' && assegnati.has(d.id)) || conOre.some((x) => x.dipendenteId === d.id))
      .sort((x, y) => `${x.cognome} ${x.nome}`.localeCompare(`${y.cognome} ${y.nome}`, 'it'));
    const ids = dipendenti.map((d) => d.id);

    const [fasce, assenze, festivita, orari, chiuso, proposte] = await Promise.all([
      prisma.registrazioneOraria.findMany({ where: { dipendenteId: { in: ids }, data: { gte: da, lte: a } }, select: { dipendenteId: true, progettoId: true, data: true, oraInizio: true, oraFine: true } }),
      prisma.assenza.findMany({ where: { dipendenteId: { in: ids }, stato: 'APPROVATA', dataInizio: { lte: a }, dataFine: { gte: da } }, select: { dipendenteId: true, tipo: true, dataInizio: true, dataFine: true, minutiPermesso: true } }),
      prisma.festivita.findMany({ where: { data: { gte: da, lte: a } } }),
      prisma.orarioGenerale.findMany({ where: { progettoId, dipendenteId: { in: ids } } }),
      prisma.meseChiuso.findUnique({ where: { mese } }),
      calcolaProposte(prisma, { da, a, oggi: oggi(), dipendenteIds: ids, progettoId }),
    ]);

    type Giorno = { minutiProgetto: number; minutiAltri: number; fasce: FasciaOraria[]; assenza?: 'FERIE' | 'MALATTIA' | 'INFORTUNIO' | 'PERMESSO'; minutiPermesso?: number };
    const persone = dipendenti.map((d) => {
      const giorni: Record<string, Giorno> = {};
      const giorno = (data: string) => (giorni[data] ??= { minutiProgetto: 0, minutiAltri: 0, fasce: [] });
      for (const f of fasce.filter((x) => x.dipendenteId === d.id)) {
        const g = giorno(f.data);
        const minuti = durataMinuti(f.oraInizio, f.oraFine);
        if (f.progettoId === progettoId) {
          g.minutiProgetto += minuti;
          g.fasce.push({ oraInizio: f.oraInizio, oraFine: f.oraFine });
        } else g.minutiAltri += minuti;
      }
      for (const x of assenze.filter((y) => y.dipendenteId === d.id)) {
        for (const data of intervalloDate(x.dataInizio < da ? da : x.dataInizio, x.dataFine > a ? a : x.dataFine)) {
          const g = giorno(data);
          g.assenza = x.tipo;
          if (x.tipo === 'PERMESSO') g.minutiPermesso = (g.minutiPermesso ?? 0) + (x.minutiPermesso ?? 0);
        }
      }
      for (const g of Object.values(giorni)) g.fasce.sort((p, q) => p.oraInizio.localeCompare(q.oraInizio));
      const orario = orari.find((o) => o.dipendenteId === d.id);
      const orarioContratto = orarioSettimana(d);
      return {
        dipendente: d,
        assegnato: assegnati.has(d.id),
        // ore da contratto lunedì → venerdì (14/12/2026): le caselle e le convalide usano quelle del loro giorno,
        // l'orario generale (che vale per tutti i giorni) il giorno più lungo
        orarioMinuti: orarioContratto,
        tettoMinuti: orarioContratto ? Math.max(...orarioContratto) : null,
        orario: orario ? formatta(orario) : null,
        giorni,
        minutiMese: Object.values(giorni).reduce((s, g) => s + g.minutiProgetto, 0),
      };
    });

    res.json({
      oggi: oggi(),
      mese,
      giorni: intervalloDate(da, a).filter((g) => !isFineSettimana(g)),
      festivita: Object.fromEntries(festivita.map((f) => [f.data, f.descrizione])),
      meseChiuso: Boolean(chiuso),
      progetto,
      persone,
      proposte,
    });
  });

  router.get('/proposte', richiediAdmin, async (req, res) => {
    const da = dataDaQuery(req.query.da, 'da') ?? aggiungiGiorni(oggi(), -30);
    const a = dataDaQuery(req.query.a, 'a') ?? oggi();
    if (a < da) throw richiestaNonValida('La data finale è prima di quella iniziale');
    if (giorniFraDate(da, a) > GIORNI_MASSIMI_PROPOSTE) throw richiestaNonValida(`Al massimo ${GIORNI_MASSIMI_PROPOSTE} giorni alla volta`);
    const progettoId = idDaParametro(req.query.progettoId, 'progettoId');
    const dipendenteId = idDaParametro(req.query.dipendenteId, 'dipendenteId');
    const proposte = await calcolaProposte(prisma, { da, a, oggi: oggi(), progettoId, dipendenteIds: dipendenteId ? [dipendenteId] : undefined });
    res.json({ oggi: oggi(), da, a, proposte });
  });

  /**
   * Convalida: per ogni giorno la proposta si ricalcola qui (l'interfaccia può essere vecchia di
   * qualche minuto). Le fasce sono quelle proposte, o quelle corrette da HR; in tutti e due i casi
   * passano gli stessi controlli di ogni ora scritta: sovrapposizioni con la giornata, massimo del
   * progetto, tetto da contratto. Le fasce dello stesso dipendente nello stesso giorno convalidate in
   * questa stessa richiesta (altri progetti) contano come già presenti.
   */
  router.post('/convalida', richiediAdmin, async (req, res) => {
    const { voci } = schemaConvalida.parse(req.body);
    const adesso = oggi();
    const date = voci.map((v) => v.data).sort();
    const da = date[0];
    const a = date[date.length - 1] > adesso ? adesso : date[date.length - 1];
    const orari = await prisma.orarioGenerale.findMany({
      where: { id: { in: [...new Set(voci.map((v) => v.orarioId))] } },
      include: { dipendente: { select: { nome: true, cognome: true } }, progetto: { select: { codice: true, maxMinutiGiorno: true } } },
    });
    const perId = new Map(orari.map((o) => [o.id, o]));
    const dipendenteIds = [...new Set(orari.map((o) => o.dipendenteId))];
    const [proposte, ctx, registrate] = await Promise.all([
      a >= da ? calcolaProposte(prisma, { da, a, oggi: adesso, dipendenteIds }) : Promise.resolve([] as PropostaOrario[]),
      caricaContestoOre(prisma, { dipendenteIds, da, a: a >= da ? a : da, oggi: adesso }),
      prisma.registrazioneOraria.findMany({ where: { dipendenteId: { in: dipendenteIds }, data: { gte: da, lte: a } }, select: { dipendenteId: true, data: true, oraInizio: true, oraFine: true } }),
    ]);
    const proposta = new Map(proposte.map((p) => [`${p.orarioId}|${p.data}`, p]));

    const problemi: ProblemaBlocco[] = [];
    const nuoveFasce: { dipendenteId: number; progettoId: number; data: string; oraInizio: string; oraFine: string; note: string | null; origine: 'ORARIO_GENERALE' }[] = [];
    const decisioni: { orarioId: number; data: string; esito: 'CONVALIDATA'; minuti: number; decisoDa: string }[] = [];
    const visti = new Set<string>();
    for (const v of [...voci].sort((x, y) => x.data.localeCompare(y.data) || x.orarioId - y.orarioId)) {
      const o = perId.get(v.orarioId);
      if (!o) {
        problemi.push({ dipendenteId: 0, dipendente: '?', data: v.data, messaggio: 'Orario generale non trovato (forse è stato tolto)' });
        continue;
      }
      const nome = `${o.dipendente.cognome} ${o.dipendente.nome}`;
      const problema = (messaggio: string) => problemi.push({ dipendenteId: o.dipendenteId, dipendente: nome, data: v.data, messaggio });
      if (visti.has(`${v.orarioId}|${v.data}`)) continue;
      visti.add(`${v.orarioId}|${v.data}`);
      if (v.data > adesso) {
        problema('Giorno futuro: si convalida a giornata fatta');
        continue;
      }
      const p = proposta.get(`${v.orarioId}|${v.data}`);
      if (!p) {
        problema('Non è più da convalidare: già deciso, ore già inserite sul progetto, giorno non lavorativo, assenza o mese chiuso');
        continue;
      }
      const fasce = v.fasce ?? p.fasce;
      const giornata = [...registrate.filter((r) => r.dipendenteId === o.dipendenteId && r.data === v.data), ...nuoveFasce.filter((f) => f.dipendenteId === o.dipendenteId && f.data === v.data)];
      const conflitto = fasce.flatMap((f) => giornata.filter((g) => siSovrappongono(f, g)).map((g) => ({ f, g })))[0];
      if (conflitto) {
        problema(`La fascia ${conflitto.f.oraInizio}-${conflitto.f.oraFine} si sovrappone a ore già presenti (${conflitto.g.oraInizio}-${conflitto.g.oraFine})`);
        continue;
      }
      const minuti = minutiFasce(fasce);
      if (o.progetto.maxMinutiGiorno != null && minuti > o.progetto.maxMinutiGiorno) {
        problema(messaggioMassimo(o.progetto.codice, minuti, o.progetto.maxMinutiGiorno));
        continue;
      }
      // senza fasce da aggiungere («giornata già piena») il tetto non si controlla: non si scrive nessuna ora (15/12/2026)
      const tetto = fasce.length ? erroreTettoGiorno(ctx, o.dipendenteId, v.data, [...giornata, ...fasce]) : null;
      if (tetto) {
        problema(tetto);
        continue;
      }
      nuoveFasce.push(...fasce.map((f) => ({ dipendenteId: o.dipendenteId, progettoId: o.progettoId, data: v.data, oraInizio: f.oraInizio, oraFine: f.oraFine, note: o.note, origine: 'ORARIO_GENERALE' as const })));
      decisioni.push({ orarioId: o.id, data: v.data, esito: 'CONVALIDATA', minuti, decisoDa: req.utente!.username });
    }

    if (!decisioni.length) {
      res.status(400).json({ errore: problemi.length === 1 ? `Niente convalidato: ${problemi[0].messaggio}` : `Niente convalidato: ${problemi.length} giorni non vanno bene`, problemi: problemi.slice(0, 200), totaleProblemi: problemi.length });
      return;
    }
    try {
      // Fasce e decisioni insieme: o tutto questo gruppo o niente.
      await prisma.$transaction([prisma.registrazioneOraria.createMany({ data: nuoveFasce }), prisma.convalidaOrario.createMany({ data: decisioni })]);
    } catch (e) {
      // Due convalide dello stesso giorno nello stesso momento: il vincolo unico (orarioId, data) ferma la seconda.
      if ((e as { code?: string }).code === 'P2002') throw new ErroreHttp(409, 'Qualcun altro ha appena deciso alcuni di questi giorni: ricarica la pagina');
      throw e;
    }
    res.json({ convalidate: decisioni.length, minuti: decisioni.reduce((s, d) => s + d.minuti, 0), problemi: problemi.slice(0, 200), totaleProblemi: problemi.length });
  });

  /** Scarto: il giorno non si propone più e non nasce nessuna ora. Vale anche per i giorni futuri. */
  router.post('/scarta', richiediAdmin, async (req, res) => {
    const { voci } = schemaScarto.parse(req.body);
    // 15/12/2026: come ogni altra decisione sulle ore, lo scarto non tocca un mese chiuso; e si scartano solo giorni
    // che l'orario può proporre (da lunedì a venerdì, dal suo primo giorno in poi), non date qualsiasi.
    await controllaMesiAperti(prisma, voci.map((v) => v.data));
    const inizio = new Map((await prisma.orarioGenerale.findMany({ where: { id: { in: [...new Set(voci.map((v) => v.orarioId))] } }, select: { id: true, dataInizio: true } })).map((o) => [o.id, o.dataInizio]));
    const orari = new Set(inizio.keys());
    const giaDecise = new Set(
      (await prisma.convalidaOrario.findMany({ where: { orarioId: { in: [...orari] }, data: { in: [...new Set(voci.map((v) => v.data))] } }, select: { orarioId: true, data: true } })).map((d) => `${d.orarioId}|${d.data}`),
    );
    const nuove = new Map<string, { orarioId: number; data: string; esito: 'SCARTATA'; decisoDa: string }>();
    for (const v of voci) {
      const k = `${v.orarioId}|${v.data}`;
      const proponibile = orari.has(v.orarioId) && v.data >= inizio.get(v.orarioId)! && !isFineSettimana(v.data);
      if (proponibile && !giaDecise.has(k)) nuove.set(k, { orarioId: v.orarioId, data: v.data, esito: 'SCARTATA', decisoDa: req.utente!.username });
    }
    if (nuove.size) await prisma.convalidaOrario.createMany({ data: [...nuove.values()] });
    res.json({ scartate: nuove.size });
  });

  return router;
}
