<!-- "><(((º> sabusabu <º)))><" -->

# Copilota — guida passo passo per gli amministratori

Questa guida è per chi gestisce Copilota (ufficio personale, amministrazione): dice **cosa fare e in
che ordine**, dal primo accesso alla chiusura del mese. Per i dettagli di ogni pagina rimanda alla
[guida d'uso completa](README.md); per i problemi c'è la pagina **Aiuto** nel menu di Copilota.

Copilota online: **https://copilota-cosedil.vercel.app** (si apre da qualsiasi browser aggiornato:
Firefox, Chrome, Edge, Safari; anche dal telefono). Questa guida si legge anche dentro Copilota, nel
menu alla voce **Guida amministratori** (la vedono solo gli amministratori).

---

## Chi fa cosa

| Chi | Cosa può fare | Chi lo decide |
|---|---|---|
| **Dipendente** | vede solo i suoi dati; timbra, chiede ferie e permessi, inserisce note spese, segnala le ore che non tornano | l'amministratore, creando il suo account |
| **Caposquadra** | come il dipendente, più le ore dei colleghi del suo progetto, per oggi e i sette giorni prima | l'amministratore, con la spunta nella pagina del progetto |
| **Amministratore** (in questa guida anche «HR») | tutto il menu e i dati di tutti: ore, dipendenti, progetti, assenze, note spese, report, chiusura del mese | solo un proprietario |
| **Proprietario** | quello che fa l'amministratore, più **Dati del programma**: dati di esempio, cancellazione di tutti i dati, nomina degli amministratori | la configurazione del server (i nomi li conosce chi gestisce il server) |

Le ore le inserisce **l'amministratore** (o il caposquadra per la sua squadra, o la timbratura dopo la
conferma): il dipendente le vede ma non le scrive.

---

## Passo 1 — Il primo accesso

1. Aprire l'indirizzo di Copilota e scrivere **nome utente** e **password provvisoria** ricevuti.
2. Copilota chiede subito una **password nuova**. Per gli amministratori: almeno **12 caratteri**, con
   lettere e numeri, non una password comune, diversa da quella provvisoria.

   ![Scelta della password al primo accesso](img/36-password-provvisoria.png)

3. **Codice via email**: la prima volta da ogni PC (o telefono) arriva un codice di 6 cifre. Vale
   10 minuti e una volta sola. Dopo, quel PC resta «fidato» per 30 giorni.
   - ai proprietari arriva all'indirizzo scritto nella configurazione;
   - agli altri amministratori all'**email della loro scheda dipendente**.

   ![Codice di accesso via email](img/44-codice-accesso.png)

4. Da sapere:
   - dopo **15 minuti** senza toccare mouse o tastiera Copilota chiude la sessione; in ogni caso
     dopo 12 ore si rientra. Un modulo lasciato a metà va salvato prima di allontanarsi;
   - dopo **10 password sbagliate** si aspetta 5 minuti, poi 10, 20, 40…: non c'è un pulsante per
     sbloccare, si aspetta. Vale anche per **30 errori sullo stesso nome utente da PC diversi**
     (qualcuno che prova password da fuori): anche il titolare dell'account aspetta;
   - sui PC condivisi usare sempre **Esci** (in alto a destra) a fine lavoro.

> **Importante per la sicurezza.** Un amministratore **senza email nella sua scheda** entra senza
> codice: con la sola password. Ogni amministratore deve avere la sua email in anagrafica (passo 5).

---

## Passo 2 — Impostazioni: la posta prima di tutto

Menu **Impostazioni**.

1. **Avvisi via email**: scrivere a chi arrivano gli avvisi per l'ufficio personale (più indirizzi
   separati da virgola; vuoto = al proprietario) e spuntare gli avvisi da mandare (richieste di
   assenza, esiti, giorni senza ore, attestati in scadenza, progetto chiuso). **Salva**.
2. **Invia email di prova**: deve arrivare entro un minuto. Se in alto c'è scritto *Posta non
   configurata*, nessuna email parte (né avvisi, né codici, né «password dimenticata»): avvisare chi
   segue il programma.

   ![Avvisi via email](img/47-avvisi-email.png)

3. **Collegamento a SkyTower**: sulla versione online **lasciarlo vuoto**. Funziona solo quando
   SkyTower è raggiungibile da internet; l'indirizzo `http://127.0.0.1:8100` vale solo sul server
   dell'ufficio.

Dettagli: [Impostazioni](README.md#impostazioni-solo-amministratori) e
[Avvisi via email](README.md#avvisi-via-email).

---

## Passo 3 — Festività

Menu **Festività**. Le festività nazionali dell'anno in corso e del successivo ci sono già.
Aggiungere a mano, scegliendo il tipo:

- il **santo patrono** del paese;
- le **chiusure aziendali** (es. ponti, chiusura estiva).

Nei giorni festivi non si registrano ore e le ferie non si contano.

---

## Passo 4 — Progetti

Menu **Progetti** → **+ Nuovo progetto**.

1. **Codice** (unico, es. la commessa), **nome**, **cliente**, date di inizio e fine.
2. **Ore massime al giorno** per dipendente, se c'è un limite (vuoto = nessun limite).
3. Colore nel calendario: **Automatico** va bene.
4. **Preventivo**, se c'è: euro lordi della manodopera e ore preventivate.
5. **Crea progetto**. Si apre la pagina del progetto: i dati sono riassunti in fondo e si cambiano con
   **Modifica dati** in alto (accanto c'è **Chiudi progetto**); nella pagina si assegnano i dipendenti e
   si scrivono le note interne.

![Pagina del progetto](img/26-progetto-hr.png)

---

## Passo 5 — Dipendenti

Pochi dipendenti: uno alla volta. Tanti: vedi il passo 5 bis.

Menu **Dipendenti** → **+ Nuovo dipendente**.

1. **Anagrafica**: nome, cognome, **codice fiscale** (facoltativo; se scritto Copilota lo controlla), **email** (serve per
   «password dimenticata», per gli avvisi e, per gli amministratori, per il codice di accesso).
2. **Matricola**: Copilota propone il prossimo numero libero; la sigla dipende dal contratto
   (IND, DET, APP, SOM, COL, TIR). **Mansione** dall'elenco.
3. **Contratto**: tipo, data di assunzione, **ore settimanali** (servono per le ore attese e i saldi):
   ore intere, al massimo 40 (8 al giorno). Con meno di 40, dal 14/12/2026, le **ore di ogni giorno da
   lunedì a venerdì**: Copilota propone la ripartizione automatica (36 → 8+7+7+7+7), si può scrivere a
   mano (30 → 5+5+6+7+7) e la somma deve fare le ore settimanali. Vale per timesheet, ferie, malattia
   e massimo del giorno, anche nei mesi passati
   ([dettagli](README.md#dipendenti)).
4. **Paga oraria per periodo**: almeno un periodo con il **costo lordo** (costo aziendale all'ora);
   la netta è facoltativa. Senza paga le ore contano, i costi no.
5. **Crea dipendente**. Si apre la scheda con le altre sezioni: in cima il timesheet, sotto account,
   progetti, attestati e documenti.
6. **Account di accesso** (sotto il timesheet): **Nome utente** e **Password** provvisoria (almeno 8 caratteri, lettere e
   numeri), spunta **Account attivo (può entrare)**, **Crea account**.

![Scheda dipendente](img/06-scheda-dipendente.png)

Per cambiare in seguito anagrafica, contratto o paga oraria: pulsante **Modifica anagrafica** in alto
nella scheda. Il modulo si apre da solo; **Salva modifiche** o **Annulla** riportano alla scheda.

Dettagli: [Dipendenti](README.md#dipendenti).

### Passo 5 bis — Tanti dipendenti insieme: import massivo

Menu **Importa** → scheda **Import massivo** (la vedono i proprietari e gli account autorizzati).

1. **Scarica il modello**, compilare i fogli oppure incollare le righe da Excel nella griglia.
2. Ordine obbligato: **Dipendenti → Progetti → Assegnazioni → Assenze → Ore**.
3. **Controlla tutto il documento**: il riquadro dice, scheda per scheda, quante righe vanno bene e
   dove sono gli errori.
4. **Salva tutto il documento**: con anche un solo errore non si salva nulla. Se nel foglio Assenze ci
   sono malattie o infortuni, prima di salvare Copilota chiede **la tua password** (convalida di HR).

Gli account dei dipendenti non nascono con l'import: si creano dalla scheda di ciascuno (punto 6
del passo 5). Dettagli: [Import massivo](README.md#import-massivo-solo-account-autorizzati).

---

## Passo 6 — Assegnare i dipendenti ai progetti

**Solo chi è assegnato a un progetto può averci ore**, anche quando le inserisce l'amministratore.

1. Aprire il progetto → riquadro **Dipendenti assegnati**.
2. Scrivere alcune lettere del nome (o matricola o codice fiscale), scegliere, **Assegna**.
3. Per il **caposquadra**: spunta **Caposquadra** sulla sua riga.

![Assegnare un dipendente](img/27-assegna-dipendente.png)

Nell'elenco dei progetti la colonna **Dipendenti** in rosso («nessuno») segnala i progetti su cui
nessuno può ancora registrare ore.

---

## Passo 7 — Ferie e permessi: le quote

Menu **Assenze** → riquadro **Saldi ferie e permessi** → **Quota** su ogni dipendente:

- giorni di ferie e ore di permesso che maturano in un anno;
- **Conta dal** (di solito il 1° gennaio);
- ferie e permessi **residui** a quella data.

Senza quota Copilota non mostra il saldo: non inventa i numeri del contratto.

![Quota di ferie e permessi](img/50-quota-ferie.png)

---

## Passo 8 — Altri amministratori (solo i proprietari)

Da sapere: l'account di un amministratore (password, nome utente), l'**email della sua scheda** e la
sua cessazione li cambia **solo un proprietario**. Gli altri amministratori modificano il resto della
scheda (contratto, paghe, progetti…) e il proprio account.

1. La persona deve avere una scheda dipendente **con la sua email** e un account (passo 5).
2. **Impostazioni** → **Dati del programma** → **Amministratori**: rendere amministratore l'account.
3. Chi cambia ruolo viene scollegato e rientra con i poteri nuovi. La password che aveva da
   dipendente resta valida anche se è più corta di 12 caratteri: appena entra, la cambi da
   **Cambia password** (in alto a destra) con una di almeno 12.

![Amministratori](img/46-amministratori-copia.png)

---

## Passo 9 — Consegnare gli accessi ai dipendenti

A ogni dipendente servono: l'**indirizzo** di Copilota, il **nome utente** e la **password
provvisoria**.

- Consegnare la password **di persona o per telefono**, non nello stesso messaggio con il nome utente.
- Al primo accesso il dipendente sceglie la sua password (finché non lo fa, la scheda lo dice).
- Dal telefono può mettere Copilota sulla schermata Home come un'app: Android **Aggiungi a schermata
  Home**, iPhone **Condividi → Aggiungi alla schermata Home**.

---

## Ogni giorno

Aprire la **Dashboard**: il riquadro **Da fare** mostra solo quello che aspetta, con il numero; un
clic porta all'elenco giusto. Se è tutto a posto c'è scritto **Tutto in ordine**.

1. **Timbrature da confermare** (in cima alla dashboard): correggere gli orari se serve, poi
   **Conferma** (diventano ore) o **Rifiuta** con il motivo. Una timbratura senza uscita va
   completata prima di confermarla.
2. **Segnalazioni** (campanella in alto): **Apri il giorno →**, correggere le ore, scrivere la
   risposta, **Segna risolta**.
3. **Richieste di assenza**: **Assenze** → **Da approvare** → **Approva** o **Rifiuta** (motivo nelle
   note HR). Ferie, malattia o infortunio su giorni che hanno già ore non si approvano: prima si tolgono
   le ore.
4. **Note spese**: aprire lo scontrino, **Approva** o **Rifiuta**; quando è stata pagata, **Segna
   rimborsata**.
5. **Ore mancanti**: dal **Calendario**, clic su un giorno (Ctrl + clic per più giorni) → nel pannello
   a destra progetto, dipendenti e fasce → **Inserisci**. Tutto o niente: se una giornata non va,
   il pannello dice chi, quale giorno e perché.
6. **Orari da convalidare** (dall'11/12/2026): per chi ha un **orario generale** su un progetto,
   **Presenze** → scegliere il progetto (oppure il clic sulla voce in **Da fare**) → **✓** sopra il
   giorno, oppure **Convalida tutti**. Clic su una casella per correggere le fasce o **Scarta il
   giorno** se quel giorno la persona non c'era. L'orario si imposta una volta sola, dalla stessa
   griglia: **+ Orario** sulla riga della persona.

Nessuno supera mai le sue ore da contratto in un giorno (8 con 40 ore settimanali; part-time le ore
di quel giorno nella sua ripartizione, es. 6 il mercoledì con 5+5+6+7+7), sommando tutti i progetti:
oltre, le ore non si salvano da nessuna parte.

![Dashboard HR](img/02-dashboard-hr.png)

Dettagli: [Registrare le ore](README.md#registrare-le-ore), [Dashboard HR](README.md#dashboard-hr),
[Presenze partendo dal progetto](README.md#presenze-partendo-dal-progetto-orario-generale-e-convalida).

---

## A fine mese

Dal primo giorno del mese dopo:

1. **Dashboard → Giorni senza ore**: sistemare i giorni lavorativi rimasti vuoti (ore o assenza).
2. **Assenze → Da approvare**: decidere tutte le richieste del mese. Quelle in attesa **bloccano la
   chiusura**. Per approvare una **malattia** o un **infortunio** Copilota chiede **la tua password**
   (dal 14/12/2026; ferie e permessi si approvano con un clic).
3. **Esporta → Estratti mensili** → scegliere il mese → **Chiudi mese**: la finestra elenca malattie e
   infortuni del mese e chiede **la tua password** (convalida di HR, resta nel registro attività). Da
   quel momento ore, assenze e festività del mese non si modificano più.

   ![Chiusura del mese](img/48-chiusura-mese.png)

4. **Esporta → Presenze per il consulente paghe**: **Scarica Excel** o **Scarica CSV** e mandarlo al
   consulente. A mese chiuso i numeri non cambiano più.
5. Se servono: estratti mensili (Excel o **Stampa / PDF**), **Riepiloghi**, **Costo della
   manodopera** nella pagina di ogni progetto e, dalla stessa pagina, **Stampa progetto**: un PDF
   con i dati del progetto, le ore, la manodopera, le note spese e il costo totale.
6. Una correzione su un mese chiuso: **Riapri mese** (con la tua password), correzione, di nuovo **Chiudi mese**. Restano
   entrambe nel registro attività.
7. **Timesheet e pagamenti** (dal 12/12/2026), in cima alla scheda di ogni dipendente: la riga
   **PRES** sono le **ore giornaliere da contratto meno le assenze** (la calcola Copilota); nelle righe
   dei progetti scrivere (o incollare da Excel) le **ore su ogni progetto**, che insieme non superano la
   riga PRES (sabati, domeniche e festivi sono bloccati; il pagamento del mese si aggiorna mentre si
   scrive, e in fondo a destra dice per ogni riga il totale in euro e la **% sul mese**); nella riga **Ferie e permessi** le ore da contratto del giorno = ferie, meno = permesso.
   Un giorno di **ferie** non prende ore lavorate; un **permesso** sì, ma ore e permesso insieme non
   passano le ore da contratto (le celle in rosso segnalano i giorni fuori regola; la pagina Assenze
   ferma già la richiesta). Nelle righe **Malattia** e **Infortunio** si scrive la giornata intera (ore da
   contratto); al salvataggio Copilota chiede **la tua password** e, se c'è, il protocollo del
   certificato: diventano assenze approvate convalidate da te. Cliccando sul nome del mese si apre il **calendario dei mesi** (fino a
   gennaio 2020).
   **Salva le ore** (le ore vanno nel calendario dalle 08:00 con le regole di Copilota, ferie e permessi
   diventano assenze approvate), controllare che la **quadratura** sia 0,
   **Scarica Excel** per il foglio con quadratura e pagamenti. Le **tariffe per progetto** si scrivono
   una volta nella stessa sezione. Prima di chiudere il mese: un mese chiuso non si modifica.
   Per più mesi insieme (anche lo storico di prima di Copilota): **Scarica maschera**, compilarla in
   Excel (anche ferie e permessi, malattia e infortunio), **Importa da Excel**, controllare
   l'anteprima (le celle da correggere sono in rosso) e **Conferma import** (con malattia o infortunio
   chiede la tua password).
   In fondo, il **riepilogo per anno** ha gli anni dal 2020 (a 0 quelli senza dati): con i pulsanti
   degli anni sopra la tabella si sceglie quali vedere (dal 14/12/2026; **Tutti**, **Solo anni con
   dati**; la scelta resta su quel computer, l'Excel li ha sempre tutti).
8. **Timesheet e costi del progetto** (dal 12/12/2026 sera), in fondo alla pagina di ogni progetto
   (pulsante **Timesheet** in alto): lo stesso timesheet letto per progetto, una riga per dipendente.
   Le ore si scrivono anche da qui, con lo stesso massimo del giorno e gli stessi giorni bloccati;
   **Salva le ore** le mette nel calendario di ogni dipendente (tutte o nessuna). Sotto: costi giorno
   per giorno, andamento, **tariffe dei dipendenti** sul progetto (le stesse della
   scheda del dipendente) e **Scarica Excel** con le formule.
   Dal 14/12/2026 il riepilogo per anno del progetto è in **cima** alla pagina, sezione **Totale per
   anno**: un dipendente per riga, gli anni sempre tutti in fila dal 2020 (costo sopra, ore sotto),
   senza selettore. Lì ci sono **PDF metriche dei dipendenti** (quattro pagine per dipendente, una
   tabella per pagina; il menu accanto sceglie l'anno del mese per mese) ed **Excel con formule**.
9. **Stampa riassuntiva** (dal 12/12/2026 sera), nella pagina **Esporta**: scegliere il periodo (mesi
   interi, al massimo 12) ed eventualmente dipendenti o progetti, poi **Scarica PDF da stampare** (indice,
   prima i progetti, poi i dipendenti con timesheet ed estratto di ogni mese) o **Scarica Excel con
   formule** (un foglio per progetto e uno per dipendente). Per una sola pagina invece basta il pulsante
   **Stampa** in alto, che c'è in ogni schermata.
10. **Metriche dei dipendenti** (dal 14/12/2026), nella pagina **Esporta** sotto la stampa
    riassuntiva: stesso periodo e stesse spunte, poi **Scarica PDF delle metriche** (per ogni
    dipendente totale per anno, ore e costo per progetto anno per anno, mese per mese del periodo,
    presenze e assenze: una tabella per pagina) o **Scarica Excel con formule**. Per i soli dipendenti
    di un progetto si scarica dalla sezione **Totale per anno** del progetto.

Dettagli: [Chiusura del mese](README.md#chiusura-del-mese-solo-amministratori),
[Presenze per il consulente](README.md#presenze-per-il-consulente-paghe),
[Timesheet e pagamenti](README.md#timesheet-e-pagamenti-dal-12122026-solo-hr),
[Timesheet e costi del progetto](README.md#timesheet-e-costi-del-progetto-dal-12122026-solo-hr),
[Stampa riassuntiva](README.md#stampa-riassuntiva-pdf-ed-excel-dal-12122026),
[Metriche dei dipendenti](README.md#metriche-dei-dipendenti-pdf-ed-excel-dal-14122026-solo-hr),
[Stampare una schermata](README.md#stampare-una-schermata).

---

## Casi frequenti

| Succede che… | Cosa fare |
|---|---|
| Un dipendente ha dimenticato la password | Da solo: **Password dimenticata?** nella pagina di accesso (serve l'email in scheda). Altrimenti: scheda → **Account di accesso** → **Nuova password** → **Aggiorna account**: è di nuovo provvisoria |
| Qualcuno è bloccato per troppi tentativi | Aspettare (5 minuti, poi il doppio a ogni nuovo blocco). Non c'è sblocco manuale. Un amministratore entra comunque dal suo PC già riconosciuto con il codice via email |
| Un dipendente lascia l'azienda | Scheda → **Disattiva dipendente** con la data: le ore restano nei report, l'account si blocca |
| Torna un dipendente cessato | **Riattiva dipendente**, poi riattivare l'account a mano (spunta **Account attivo**) |
| Un amministratore non riceve il codice | Controllare l'email nella sua scheda e la cartella spam; **Invia email di prova** in Impostazioni |
| Un import dà errori | Il collegamento «cosa significano gli errori» porta alla pagina **Aiuto**, sezione giusta |
| Chi ha fatto cosa? | Menu **Registro attività**: accessi, blocchi, ore salvate, esportazioni, ruoli, chiusure |

---

## Regole di sicurezza per gli amministratori

- **Un account per persona**, mai condiviso. Ognuno entra con il suo nome: il registro attività
  scrive chi ha fatto cosa.
- **Email in scheda** per ogni amministratore: senza, il codice di accesso non viene chiesto.
- Password provvisorie consegnate **a voce** o separate dal nome utente.
- **Niente dati sanitari**: per malattia e infortunio solo il numero di protocollo del certificato; per le
  visite mediche solo l'esito («idoneo»). Mai referti né diagnosi negli allegati.
- Guardare ogni tanto il **Registro attività**, filtrando gli esiti negativi: accessi falliti e
  blocchi ripetuti sullo stesso nome vanno segnalati.
- **Esci** a fine lavoro sui PC condivisi.
- **Cancella tutti i dati** (solo proprietari) sulla versione online **non** fa una copia prima: il
  database permette di tornare indietro solo di poche ore. Non usarlo dopo aver inserito dati veri.

---

## Collaudo: giro di prova consigliato

Per provare Copilota prima di usarlo con i dati veri. Servono un amministratore e almeno due persone
con il telefono (un dipendente e un caposquadra). Segnare per ogni punto **OK** o cosa non va.

**Preparazione** (un proprietario): se Copilota è vuoto, **Impostazioni → Dati del programma → Carica
dati di esempio** (5 dipendenti, 3 progetti, ore dal mese scorso a ieri). Online gli account di
esempio nascono **spenti**: per usarne uno, nella sua scheda scrivere una **Nuova password**, spuntare
**Account attivo** e **Aggiorna account** (senza password nuova Copilota rifiuta: quella di esempio è
pubblica). In alternativa creare 2-3 dipendenti di prova con i passi
4-6.

| # | Prova | Risultato atteso |
|---|---|---|
| 1 | Accesso amministratore da un PC nuovo | password, poi codice via email; dashboard |
| 2 | **Invia email di prova** | l'email arriva |
| 3 | Nuovo progetto e nuovo dipendente con email e account | salvati; il dipendente compare in elenco |
| 4 | Il dipendente entra dal telefono | chiede la password nuova, poi la sua dashboard |
| 5 | Il dipendente **Timbra entrata** e **Timbra uscita** | in dashboard HR compare la timbratura da confermare |
| 6 | L'amministratore la **Conferma** | le ore compaiono nel calendario del dipendente |
| 7 | Il dipendente chiede un permesso con un PDF allegato | email all'ufficio personale; richiesta in **Da approvare** |
| 8 | L'amministratore la approva | email di esito al dipendente; saldo aggiornato |
| 9 | Il dipendente inserisce una nota spese con la foto dello scontrino | l'amministratore la vede, la approva e la segna rimborsata |
| 10 | Il dipendente manda una segnalazione su un giorno | campanella per l'amministratore; risposta visibile al dipendente |
| 11 | Il caposquadra inserisce le ore di un collega da **La mia squadra** | ore visibili nel calendario, origine «caposquadra» |
| 12 | Dal calendario, ore a più dipendenti e più giorni insieme | inserite tutte, oppure nessuna con l'elenco dei motivi |
| 13 | **Importa** con il modello Excel delle ore | anteprima, poi **Conferma e importa** |
| 14 | **Esporta**: calendario lavorato, ore per progetto, presenze per il consulente, estratto mensile in PDF | file che si aprono, ore uguali al calendario |
| 15 | **Riepiloghi**: scaricare l'Excel, cambiare un orario nel foglio Dati, ricaricarlo | anteprima con la riga «modificata», poi salvata |
| 16 | Chiudere il mese scorso e provare a cambiare un'ora di quel mese | messaggio «Il mese di … è chiuso»; poi **Riapri mese** |
| 17 | **Password dimenticata?** dal dipendente | codice via email, password cambiata |
| 18 | **Registro attività** | si trovano gli accessi e le azioni fatte nella prova |

Finita la prova, prima di caricare i dati veri: un proprietario usa **Cancella tutti i dati** (restano
il suo account e le festività nazionali). Ogni problema va scritto con **cosa**, **in che pagina**,
**a che ora** e, se si può, una foto dello schermo, e mandato a chi segue il programma.
