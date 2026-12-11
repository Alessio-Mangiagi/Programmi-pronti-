<!-- "><(((º> sabusabu <º)))><" -->

# Migliorie di interfaccia di dicembre 2026: come portarle online

Le migliorie di visualizzazione e di interfaccia proposte il 10/12/2026 sono state fatte l'11/12/2026
**solo sul Copilota di questo PC** (ramo `feat/estrazione-dms`). Il sito online
(copilota-cosedil.vercel.app) **non le ha**.

> **Aggiornamento dell'11/12/2026: pubblicate online tutte e 13.** L'utente le ha approvate tutte
> («implementa anche la visualizzazione nuova che adesso esiste solo nel locale») e sono state
> portate su `main` con la procedura qui sotto, cherry-pick dei 16 commit nell'ordine indicato. La guida non
> dice più «versione su questo PC». Il documento resta come traccia di cosa è stato portato e come.

Questo documento serve a portarle online **solo dopo averle provate e approvate**. Si possono
approvare tutte insieme oppure solo alcune.

Riguardano solo l'interfaccia, più una rotta di sola lettura. Non cambiano il database: nessuna
migrazione, nessuna variabile d'ambiente nuova, nessuna libreria nuova.

> La **stampa del progetto** e i **dati del progetto nei Riepiloghi**, chiesti lo stesso giorno
> «per entrambe le versioni», sono già online dall'11/12/2026: non vanno ripresi da qui.

## 1. Le migliorie

| N. | Cosa cambia | Chi la vede | Commit |
|---|---|---|---|
| 1 | **Approva / Rifiuta** sulla riga, in Assenze → Da approvare e nel pannello della Dashboard. Rifiuta chiede il motivo | HR | `c4dab06` |
| 5 | Le colonne senza nessun valore spariscono dalle tabelle (Note, Allegato, Note HR in Assenze) | tutti | `0c9e57d` |
| 12 | Dashboard e timbrature **si aggiornano da sole**: ogni 5 minuti e quando si torna su Copilota. Sottotitolo «aggiornata alle HH:MM» | tutti | `f6ab0f3` |
| 11 | Timbratura più veloce: progetto dell'ultima timbratura già scelto, pulsanti grandi con 2-4 progetti | dipendenti | `d79660b` |
| 10 | **Barra fissa in basso** sul telefono con le pagine di tutti i giorni e «Menu» | tutti, sotto i 768px | `149a38f`, `da8e405` (fuori dalle stampe) |
| 13 | **Ricerca veloce**: Ctrl+K o pulsante «Cerca», trova pagine, progetti e (HR) dipendenti | tutti | `a969186` |
| 2 | Pagina del progetto: **fascia di indicatori** (ore, manodopera, costo totale, dipendenti, avanzamento, giorni alla fine) e dati dietro **Modifica** | HR | `5d09d1b` |
| 3 | Elenco progetti: **Ore del mese** e barra **Andamento** (avanzamento contro tempo, rossa se indietro) | HR | `a8afe3a` |
| 4 | Elenco dipendenti: **Ore del mese**, **Ferie residue**, segno degli **attestati** scaduti o in scadenza | HR | `7fc6f3f` |
| 6 | **Elenchi vuoti** che spiegano cosa fare, con il pulsante per cominciare; «Cancella la ricerca» | tutti | `6276a84` |
| 7 | Nuova pagina **Presenze**: dipendenti per giorni del mese, con ore, assenze, richieste in attesa e giorni vuoti | HR | `a65e2c7` |
| 8 | Nuova pagina **Cronoprogramma**: i progetti nel tempo, con avanzamento e ritardi | HR | `2370fdf` |
| 9 | **Grafici in Dashboard**: ore lavorate e attese degli ultimi 12 mesi, ore e costo per progetto | HR | `629d44a` (server), `1050d7a` (interfaccia) |
| 14 | Segnaposto animati durante il caricamento | tutti | già presenti prima: nessun commit |

Guida d'uso aggiornata, con 9 foto nuove (da `69-indicatori-progetto.png` a
`77-stato-vuoto.png`): commit `4d22a89`, che segue
questi. Le frasi della guida dicono «versione su questo PC»: quando si porta online vanno
sistemate (vedi il passo 6 della procedura).

## 2. Cosa provare prima di approvare

Copilota di questo PC: `http://ws-sviluppoia/copilota`, oppure l'icona sul desktop.
Accedere una volta da amministratore e una volta da dipendente.

| N. | Prova | Risultato atteso |
|---|---|---|
| 1 | Dashboard HR → Richieste da approvare → **Approva** su una richiesta di prova | la richiesta sparisce; esito via email al dipendente |
| 1 | **Rifiuta** senza scrivere il motivo, poi con il motivo | senza motivo non si può confermare; con il motivo è rifiutata |
| 12 | Lasciare la Dashboard aperta, cambiare scheda del browser e tornare | l'ora nel sottotitolo cambia |
| 11 | Dal telefono, da dipendente con 2-4 progetti: **Timbra entrata** | pulsanti grandi; il giorno dopo è proposto lo stesso progetto |
| 10 | Dal telefono: la barra in basso porta a Home, Calendario, Assenze…; «Menu» apre il menu | nessuna voce sotto la barra resta coperta |
| 13 | Ctrl+K, scrivere parte di un nome, Invio | si apre la scheda giusta |
| 2 | Aprire un progetto: controllare i numeri della fascia, poi **Modifica** → cambiare la data di fine → **Salva** | i numeri sono quelli della stampa del progetto; «giorni alla fine» si aggiorna |
| 3 | Progetti: colonna Andamento di un progetto con avanzamento dichiarato | rossa solo se il tempo passato supera l'avanzamento di oltre 10 punti |
| 4 | Dipendenti: confrontare «Ore del mese» con la Dashboard e «Ferie residue» con la scheda | stessi numeri |
| 6 | Cercare un nome che non esiste in un elenco | «Nessun risultato per…» e «Cancella la ricerca» |
| 7 | Presenze: mese in corso, spunta «Solo chi ha giorni vuoti» | gli stessi giorni della Dashboard «Giorni senza ore»; frecce per i mesi passati |
| 8 | Progetti → **Cronoprogramma**: frecce e «Tutto il periodo» | barre dalle date giuste, bordo rosso sui progetti indietro |
| 9 | Dashboard HR: grafici in fondo alla colonna, passare sulle barre, «Mostra la tabella» | numeri uguali ai Riepiloghi dello stesso mese |

Dal dipendente: niente indicatori del progetto, niente Presenze, Cronoprogramma o grafici; scrivendo
`/presenze` o `/cronoprogramma` a mano si torna alla Dashboard.

## 3. Da sapere prima di approvare

- **Più lavoro per il server online.** Gli elenchi di progetti e dipendenti leggono anche
  `/api/dashboard`, per le ore del mese e l'avanzamento. I grafici leggono 12 mesi di ore in una
  volta (`/api/andamento/mesi`). Su questo PC è immediato. Online (Vercel + Neon) va guardato il
  tempo di risposta con i dati veri: se è lento, i grafici si possono spostare dietro un pulsante.
- **Registro attività.** La pagina Presenze usa la stessa richiesta dei Riepiloghi, quindi ogni
  cambio di mese lascia nel registro una riga «Riepiloghi: dati consultati».
- **Menu.** Gli amministratori hanno una voce in più (Presenze). Il Cronoprogramma si apre dal
  pulsante nella pagina Progetti.

## 4. Approvare solo alcune migliorie

I commit si applicano **nell'ordine della tabella**. Alcuni dipendono da altri:

- **2 → 3 → 4**: 3 usa il calcolo del tempo trascorso di 2; 4 usa `src/andamento.ts` di 3.
- **6** tocca le pagine di 1, 3 e 4: senza di loro serve sistemare i conflitti a mano.
- **7** e **8** usano gli elenchi vuoti di 6; 8 usa anche 2 e 3 e va dopo 7 (stesse righe in
  `App.tsx` e `icone.tsx`).
- **9**: prima `629d44a` (server), poi `1050d7a`. In Dashboard va dopo 1 e 12 (stesse righe).
- **10**: `da8e405` va dopo `149a38f`.
- **1, 5, 11, 12, 13** stanno in piedi da sole, ma si applicano senza conflitti solo in ordine.

Scartarne una dal mezzo vuol dire risolvere i conflitti a mano. Va bene anche togliere la guida
corrispondente.

## 5. Procedura per portarle online (solo dopo l'approvazione)

La versione online viene dal ramo `main`: ogni push su `main` pubblica su Vercel. Si lavora in una
copia separata, perché sulla cartella di lavoro di questo PC c'è il ramo `feat/estrazione-dms`.

1. **Copia di lavoro su `main` aggiornato** (cartella temporanea, fuori dal repo):

   ```bash
   git fetch origin
   git worktree add <cartella-temporanea> -b copilota/migliorie-1212 origin/main
   cd <cartella-temporanea>/Logbook && npm ci
   ```

2. **Applicare i commit** (tutti, oppure solo quelli approvati, sempre in quest'ordine):

   ```bash
   git cherry-pick c4dab06 0c9e57d f6ab0f3 d79660b 149a38f a969186 da8e405 \
                   5d09d1b a8afe3a 7fc6f3f 6276a84 a65e2c7 2370fdf 629d44a 1050d7a
   git cherry-pick 4d22a89
   ```

3. **Solo la cartella Logbook**: `git diff --name-only origin/main..HEAD` deve elencare solo file
   `Logbook/…`.

4. **Controlli**, nella cartella `Logbook` della copia:

   ```bash
   npm run build      # typecheck dell'interfaccia e del server, poi vite build
   npx vitest run     # tutti i test, compreso server/__tests__/andamento.test.ts
   ```

5. **Pubblicare**: `git push origin HEAD:main`, poi seguire la pubblicazione fino a «Ready» con
   `npx vercel ls programmi-pronti --prod`.

6. **Guida**: nelle frasi «Dall'11/12/2026 (versione su questo PC)» del README
   (`docs/guida/README.md`) togliere «(versione su questo PC)» e mettere la data di
   pubblicazione. Fare un commit `docs(logbook)` e un nuovo push su `main`.

7. **Prove sul sito**: le pagine `/`, `/presenze` e `/cronoprogramma` rispondono 200; senza accesso
   `/api/andamento/mesi` risponde 401. Rifare le prove della sezione 2 sul sito, con i dati di
   esempio online.

8. Togliere la copia temporanea: `git worktree remove <cartella-temporanea>`.

Se un controllo fallisce, **non** si pubblica: si corregge nella copia temporanea con un commit nuovo
(mai forzare il push su `main`).

## 6. File toccati

- Nuovi:
  - `src/componenti/DecisioneRapida.tsx`, `RicercaVeloce.tsx`, `IndicatoriProgetto.tsx`, `GraficiAndamento.tsx`;
  - `src/andamento.ts`;
  - `src/pagine/Presenze.tsx`, `Cronoprogramma.tsx`;
  - `server/rotte/andamento.ts`, `server/__tests__/andamento.test.ts`.
- Modificati:
  - `src/App.tsx` (rotte `presenze`, `cronoprogramma`);
  - `src/componenti/Layout.tsx`, `Tabella.tsx`, `ui.tsx` (`StatoVuoto`), `icone.tsx`, `Timbratura.tsx`;
  - `src/usaDati.ts` (`usaAggiornamentoAutomatico`);
  - le pagine Dashboard, Assenze, Progetti, SchedaProgetto, Dipendenti e NoteSpese;
  - `server/app.ts` (monta `/api/andamento`).
- Rotta nuova: `GET /api/andamento/mesi`, solo HR, sola lettura. Le altre letture usano rotte che
  c'erano già: `/api/dashboard`, `/api/saldi`, `/api/riepiloghi/dati`, `/api/assenze`,
  `/api/costi-progetti/:id/scheda`.
