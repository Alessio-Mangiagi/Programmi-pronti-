// "><(((º> sabusabu <º)))><"
/**
 * Aiuto (04/12/2026, richiesta dell'utente: «il manuale da consultare nell'app in caso di problemi»).
 *
 * Una pagina per tutti, con i problemi più comuni: per ognuno cosa succede, perché e cosa fare. Le sezioni
 * per HR (ore, import, export, mesi chiusi…) le vede solo chi è amministratore; quella dell'import massivo
 * solo chi lo può usare. Si cerca per parola (anche il testo di un messaggio d'errore) e ogni sezione ha un
 * indirizzo proprio (#import, #import-massivo…) per i collegamenti dalle altre pagine.
 * I valori (tentativi, durate, limiti) sono quelli del codice: se cambiano lì, vanno cambiati anche qui.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { IntestazionePagina } from '../componenti/ui';

type Voce = { problema: string; risposta: ReactNode; testo?: string };
type Sezione = { id: string; titolo: string; per: 'tutti' | 'hr' | 'massivo'; voci: Voce[] };

const b = (t: string) => <b>{t}</b>;

const SEZIONI: Sezione[] = [
  {
    id: 'accesso',
    titolo: 'Entrare in Copilota',
    per: 'tutti',
    voci: [
      { problema: '«Nome utente o password non corretti»', risposta: <>Controlla maiuscole e tasto Bloc Maiusc. Nome utente e password sono quelli di Copilota (non del Portale né del PC). Se non la ricordi usa {b('Password dimenticata?')} nella pagina di accesso: arriva un codice all'email della tua scheda.</> },
      // 30 errori per nome utente da qualunque indirizzo: TENTATIVI_PER_ACCOUNT in servizi/limitatore.ts (10/12/2026).
      { problema: '«Troppi tentativi, riprova fra…»', risposta: <>Dopo 10 password sbagliate l'accesso si blocca per 5 minuti, poi per tempi sempre più lunghi (fino a 24 ore). Lo stesso succede dopo 30 errori sullo stesso nome utente da PC diversi: se non sei stato tu, avvisa HR. Aspetta il tempo indicato; se non ricordi la password usa «Password dimenticata?» invece di riprovare.</> },
      { problema: 'Gli amministratori devono scrivere un codice ricevuto via email', risposta: <>È il secondo controllo dell'accesso. Il codice vale {b('10 minuti')}, una volta sola, con al massimo 5 tentativi; guarda anche nello spam. Se non arriva, ricomincia l'accesso per averne uno nuovo. Dopo il codice quel PC resta riconosciuto: per 30 giorni lì non viene più chiesto (su un altro PC sì).</> },
      { problema: 'Al primo accesso Copilota chiede di cambiare la password', risposta: <>La password data da HR è provvisoria. Quella nuova deve avere almeno 8 caratteri (12 per gli amministratori), lettere e numeri, non essere comune ed essere diversa dalla provvisoria.</> },
      { problema: 'Mi ritrovo nella pagina di accesso mentre lavoravo', risposta: <>La sessione si chiude dopo {b('15 minuti')} senza usare Copilota e comunque dopo 12 ore. È una protezione: rientra. Quello che non era stato salvato va riscritto.</> },
      { problema: '«La data di questo computer è diversa da quella di Copilota»', risposta: <>Copilota usa la data del server per decidere cos'è «oggi» (ore di oggi, giorni futuri). La striscia gialla avvisa che l'orologio del PC è sbagliato: correggi data e ora del PC.</> },
    ],
  },
  {
    id: 'dipendenti',
    titolo: 'Per i dipendenti',
    per: 'tutti',
    voci: [
      { problema: 'Non riesco a inserire o correggere le mie ore', risposta: <>Le ore le scrive HR (o il caposquadra per la sua squadra). Se qualcosa non torna, usa {b('Segnala un problema')} dal calendario: HR riceve la segnalazione.</> },
      { problema: 'La richiesta di ferie o permesso viene rifiutata subito', risposta: <>Il periodo si sovrappone a un'altra assenza, tocca un mese già chiuso da HR, oppure il permesso non è di un giorno solo (va da 15 minuti a 10 ore). Per la malattia si scrive solo il protocollo del certificato, mai note sulla salute.</> },
      { problema: 'La timbratura non compare nelle mie ore', risposta: <>Entrata e uscita da telefono diventano ore solo quando HR le conferma. Finché non le conferma restano «da confermare».</> },
    ],
  },
  {
    id: 'ore',
    titolo: 'Ore e calendario (HR)',
    per: 'hr',
    voci: [
      // 10/12/2026: la guida passo passo è una pagina a sé, solo amministratori (pagine/GuidaAmministratori.tsx).
      { problema: 'Da dove comincio? La guida passo passo per gli amministratori', risposta: <>È nel menu, alla voce <Link to="/guida-amministratori" className="text-marchio underline">Guida amministratori</Link>: primo accesso, preparazione di Copilota (posta, festività, progetti, dipendenti), lavoro di ogni giorno, fine mese, regole di sicurezza e il giro di prova per il collaudo, con le immagini.</> },
      { problema: '«…niente ore nel fine settimana» / «…è festivo»', risposta: <>Sabato, domenica e festività (nazionali, del paese, chiusure aziendali) non ricevono ore. Se una festività è sbagliata si corregge da Assenze → Festività.</> },
      { problema: '«…risulta in ferie (o malattia) approvata»', risposta: <>Nei giorni di ferie o malattia approvate non si registrano ore. Prima correggi o cancella l'assenza, poi inserisci le ore. Il permesso invece convive con le ore.</> },
      { problema: '«…non è assegnato al progetto…»', risposta: <>Le ore si registrano solo sui progetti a cui il dipendente è assegnato: aggiungilo dalla pagina del progetto (o in blocco con l'Import massivo → Assegnazioni).</> },
      { problema: '«Il progetto … è chiuso» / «…non è aperto il…»', risposta: <>Un progetto chiuso non riceve ore nuove, e nessun progetto riceve ore prima della sua data di inizio o dopo quella di fine. Cambia stato o date nella scheda del progetto.</> },
      { problema: '«Si sovrappone…»', risposta: <>Due fasce dello stesso dipendente nello stesso giorno non possono accavallarsi. Una fascia non attraversa la mezzanotte: il turno di notte sono due fasce.</> },
      { problema: '«…oltre il massimo di … ore al giorno»', risposta: <>Il progetto ha un limite di ore per dipendente al giorno (scheda del progetto, «Ore massime»). Dividi le ore su un altro progetto o alza il limite.</> },
      { problema: '«Non si possono registrare ore per giorni futuri» / «…prima del 01/01/2020»', risposta: <>Le ore si scrivono da oggi indietro, fino al 01/01/2020. La data di assunzione invece può essere anche più vecchia (dal 1950).</> },
      { problema: '«Il mese di … è chiuso»', risposta: <>HR ha chiuso il mese dopo averlo controllato: ore, assenze e festività di quel mese non si toccano. Per correggere, riaprilo da {b('Esporta → Estratti mensili')}, correggi e richiudi: resta traccia nel registro attività.</> },
    ],
  },
  {
    id: 'import',
    titolo: 'Importare le ore da Excel (HR)',
    per: 'hr',
    voci: [
      { problema: '«Il file non è un Excel .xlsx valido»', risposta: <>Copilota legge solo .xlsx. Un vecchio .xls va aperto in Excel e salvato come «Cartella di lavoro di Excel (.xlsx)». Un file protetto da password va prima sbloccato.</> },
      { problema: '«Mancano le colonne: …»', risposta: <>Il foglio deve avere le intestazioni del modello (Matricola, Data, Ora inizio, Ora fine, Codice progetto; Note facoltativa) in riga 1. L'ordine non conta. Scarica il modello da Importa.</> },
      { problema: '«Troppe righe: massimo 20000 per file»', risposta: <>Dividi il file, per esempio un file per mese.</> },
      { problema: '«Data non valida» / «Ora inizio non valida»', risposta: <>Date gg/mm/aaaa (es. 05/11/2026), orari HH:MM a 24 ore (es. 08:00, 17:30). Vanno bene anche le date e gli orari veri di Excel. Il 31/11 o il 30/02 non esistono.</> },
      { problema: '«Dipendente inesistente: matricola …» / «Progetto inesistente: codice …»', risposta: <>La matricola o il codice non sono in Copilota. Vale anche solo il numero della matricola («4» = IND-0004). I fogli «Dipendenti» e «Progetti» del modello elencano quelli validi.</> },
      { problema: 'Una riga con errori e il file viene rifiutato tutto', risposta: <>È voluto: o si importa tutto o niente, così non restano file importati a metà. Correggi le righe indicate (il filtro «solo righe con errori» aiuta) e ricarica lo stesso file.</> },
      { problema: '«La riga di esempio… viene ignorata»', risposta: <>La riga del modello con la nota «RIGA DI ESEMPIO» non si importa mai: cancellala o sovrascrivila.</> },
      { problema: 'Ricaricare l\'Excel dei Riepiloghi: «cambiata in Copilota dopo che hai scaricato il file»', risposta: <>Qualcuno ha modificato quella fascia in Copilota dopo che hai scaricato il file: per non sovrascrivere il suo lavoro la riga è bloccata. Riscarica l'Excel dai Riepiloghi e rifai la modifica.</> },
      { problema: '«La fascia con ID … non c\'è più» / «ID ripetuto» / «scrivi X»', risposta: <>Nel foglio Dati dei Riepiloghi l'ID Copilota non si cambia: vuoto per le ore nuove, quello della fascia per correggerla, una volta sola. Per cancellare si scrive X nella colonna Elimina (togliere la riga non cancella nulla).</> },
      { problema: 'L\'anteprima mostra solo 2.000 righe', risposta: <>Con i file grandi la tabella mostra prima le righe con errori e quelle che cambiano: i numeri in alto contano comunque tutte le righe.</> },
    ],
  },
  {
    id: 'import-massivo',
    titolo: 'Import massivo (dipendenti, progetti, assegnazioni, assenze, ore)',
    per: 'massivo',
    voci: [
      { problema: 'Da dove si comincia', risposta: <>{b('Importa → Import massivo')}. Scarica il modello, compila i fogli e usa {b('Carica Excel')}: ogni foglio riempie la sua scheda. Oppure incolla le righe copiate da Excel nella prima cella di una scheda (Ctrl+V).</> },
      { problema: 'Meglio «Controlla tutto il documento» o una scheda alla volta?', risposta: <>Con un file che contiene tutto, usa {b('Controlla tutto il documento')}: ogni scheda viene controllata con i dati delle precedenti anche se non sono ancora salvati (le ore trovano i dipendenti e i progetti nuovi del file). Poi {b('Salva tutto il documento')}: tutto insieme o niente. Una scheda alla volta, invece, va salvata nell'ordine Dipendenti → Progetti → Assegnazioni → Assenze → Ore.</> },
      { problema: '«Dipendente inesistente … (salva prima i dipendenti)»', risposta: <>Stai controllando una scheda da sola mentre i dipendenti (o i progetti) sono ancora nel file e non in Copilota. Usa «Controlla tutto il documento», oppure salva prima la scheda Dipendenti (o Progetti).</> },
      { problema: '«…controllata senza le righe di …, che hanno errori»', risposta: <>Una scheda precedente ha errori e le sue righe non sono state considerate: gli errori delle schede dopo possono dipendere da quelli. Correggi prima la scheda indicata e ricontrolla.</> },
      { problema: 'Al salvataggio chiede la mia password', risposta: <>Tra le assenze da salvare ci sono malattie o infortuni, che entrano già approvati: come nella pagina Assenze e nel timesheet, li convalida chi salva scrivendo la {b('propria password')}, quella con cui è entrato in Copilota. Con la password sbagliata non si salva nessuna riga. Ferie e permessi da soli non la chiedono.</> },
      { problema: '«già presente» / «Niente di nuovo da salvare»', risposta: <>Dipendenti (stesso numero di matricola e stesso codice fiscale, o stesso nome se il codice manca), progetti (stesso codice), assegnazioni e assenze identiche già in Copilota si saltano: l'import non modifica nulla. Per cambiarli usa la loro scheda.</> },
      { problema: '«Codice fiscale già registrato per…» / «Numero di matricola già usato da…»', risposta: <>Il codice fiscale o il numero di matricola appartengono a un'altra persona già in Copilota (il numero è unico qualunque sia la sigla: IND-0004 e DET-0004 sono lo stesso numero). Controlla il dato o usa un numero libero.</> },
      { problema: '«Contratto … non riconosciuto»', risposta: <>Scrivi Tempo indeterminato, Tempo determinato, Apprendistato, Somministrazione, Collaborazione o Tirocinio (vanno bene anche le sigle IND, DET, APP…). La sigla della matricola la mette Copilota dal contratto.</> },
      { problema: 'Assunzioni vecchie e dipendenti cessati', risposta: <>La data di assunzione si accetta dal 01/01/1950. I dipendenti cessati si possono assegnare ai progetti per caricare le ore del loro periodo di lavoro; le ore dopo la cessazione restano rifiutate.</> },
      { problema: '«…è chiuso» sulle assegnazioni o sulle ore', risposta: <>Su un progetto chiuso non si assegna nessuno e non si caricano ore. Caricalo come «Attivo» con la sua data di fine, carica le ore, poi chiudilo dalla sua scheda.</> },
      { problema: 'Limiti', risposta: <>5.000 righe per dipendenti e progetti, 10.000 per le assenze, 20.000 per assegnazioni e ore; celle fino a 500 caratteri. Oltre, dividi il file.</> },
      { problema: 'Il file è stato fatto con un altro programma (Python, Google Fogli, LibreOffice)', risposta: <>Va bene se è un .xlsx con i fogli chiamati Dipendenti, Progetti, Assegnazioni, Assenze, Ore e le intestazioni del modello in riga 1. Le note delle celle vengono ignorate.</> },
    ],
  },
  {
    id: 'esporta',
    titolo: 'Esporta e Riepiloghi (HR)',
    per: 'hr',
    voci: [
      { problema: '«Periodo troppo lungo (massimo 400 giorni)»', risposta: <>I report coprono al massimo 400 giorni: per un periodo più lungo scarica più file.</> },
      { problema: 'L\'Excel dei Riepiloghi non si ricarica', risposta: <>Si ricaricano al massimo 20.000 fasce: la pagina lo avvisa. Scarica un periodo più corto (un mese) o meno dipendenti.</> },
      { problema: 'In stampa le tabelle sono tagliate', risposta: <>Stampa in orizzontale (A4) da «Stampa / PDF» della pagina Riepiloghi o degli estratti. Con molti giorni conviene scegliere meno colonne o un periodo più corto.</> },
      { problema: 'I costi sono vuoti', risposta: <>Il dipendente non ha una paga per quel mese: aggiungila nella sua scheda (paga per periodo). Nell'Excel si può anche provare una paga nel foglio «Paghe»: i costi si ricalcolano, ma Copilota non legge quel foglio.</> },
      { problema: 'Sabato e domenica non compaiono', risposta: <>È voluto: le estrazioni mostrano solo i giorni da lunedì a venerdì.</> },
    ],
  },
  {
    id: 'file-email',
    titolo: 'File, email e avvisi',
    per: 'tutti',
    voci: [
      { problema: 'Un allegato viene rifiutato', risposta: <>I file arrivano fino a 20 MB. Tipi ammessi: PDF, P7M, JPG, PNG, WEBP, DOCX, XLSX, ODT, ODS, DOC, XLS, TXT (per le assenze solo PDF, P7M e immagini). Copilota controlla anche il contenuto: un file rinominato non passa.</> },
      { problema: 'Le email di Copilota non arrivano', risposta: <>Guarda nello spam. Gli avvisi partono solo se l'indirizzo è nella scheda e se il server di posta è configurato (Impostazioni → Avvisi via email, solo amministratori). Senza posta configurata codici e avvisi non partono.</> },
    ],
  },
  {
    id: 'ancora',
    titolo: 'Se il problema resta',
    per: 'tutti',
    voci: [
      { problema: 'Cosa comunicare a chi gestisce Copilota', risposta: <>Il messaggio esatto (anche uno screenshot), la pagina, l'ora e cosa stavi facendo. Gli amministratori trovano chi ha fatto cosa e quando in {b('Registro attività')}.</> },
    ],
  },
];

/** Testo semplice di una risposta, per la ricerca. */
function testoDi(n: ReactNode): string {
  if (n == null || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(testoDi).join(' ');
  if (typeof n === 'object' && 'props' in n) return testoDi((n as { props: { children?: ReactNode } }).props.children);
  return '';
}

const normalizza = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Aiuto() {
  const { admin, utente } = useAuth();
  const posizione = useLocation();
  const [cerca, setCerca] = useState('');
  const visibili = SEZIONI.filter((s) => s.per === 'tutti' || (s.per === 'hr' && admin) || (s.per === 'massivo' && utente?.importMassivo));
  // Tutte le parole cercate, in qualsiasi ordine («mese chiuso» trova «Il mese di … è chiuso»).
  const parole = normalizza(cerca).split(/\s+/).filter(Boolean);
  const trovate = useMemo(
    () =>
      visibili
        .map((s) => ({ ...s, voci: parole.length ? s.voci.filter((v) => { const t = normalizza(`${s.titolo} ${v.problema} ${testoDi(v.risposta)}`); return parole.every((p) => t.includes(p)); }) : s.voci }))
        .filter((s) => s.voci.length),
    [visibili, cerca],
  );

  // Arrivando da un collegamento (/aiuto#import) si va alla sezione.
  useEffect(() => {
    const id = posizione.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [posizione.hash]);

  return (
    <>
      <IntestazionePagina titolo="Aiuto" sottotitolo="I problemi più comuni: cosa succede, perché e cosa fare. Cerca anche il testo del messaggio che vedi." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          autoFocus
          aria-label="Cerca nell'aiuto"
          placeholder="Cerca: es. «mese chiuso», «non è assegnato», password…"
          className="w-full max-w-xl rounded border border-gray-300 bg-white px-3 py-2 text-sm focus:border-marchio focus:outline-none"
          value={cerca}
          onChange={(e) => setCerca(e.target.value)}
        />
        <nav className="flex flex-wrap gap-2 text-sm">
          {visibili.map((s) => (
            <Link key={s.id} to={`#${s.id}`} className="text-marchio hover:underline">{s.titolo.split(' (')[0]}</Link>
          ))}
        </nav>
      </div>
      {!trovate.length && <p className="text-sm text-gray-500">Nessun argomento contiene «{cerca}». Prova con un'altra parola.</p>}
      <div className="space-y-4">
        {trovate.map((s) => (
          <section key={s.id} id={s.id} className="scroll-mt-20 scheda p-4">
            <h2 className="mb-2 font-display text-lg font-medium text-marchio">{s.titolo}</h2>
            <dl className="divide-y divide-gray-100">
              {s.voci.map((v) => (
                <div key={v.problema} className="py-2.5">
                  <dt className="font-semibold text-testo-forte">{v.problema}</dt>
                  <dd className="mt-0.5 text-sm text-gray-700">{v.risposta}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </>
  );
}
