<!-- "><(((º> sabusabu <º)))><" -->

# Logbook — avanzamento lavori

Gestionale ore e presenze dipendenti (ore per fasce e progetti, ferie, permessi,
malattia, festività, import/export Excel). Questo file si legge all'inizio di ogni
sessione per riprendere da dove si era rimasti.

## Stato

- **Giorno corrente:** 10 — Test e consegna ✅ completato: **piano di 10 giorni concluso**
- **Modalità:** il 23/11 l'utente ha chiesto di proseguire coi giorni successivi senza fermarsi ("continua fino a che non finisci i crediti")
- **Giorno 11 (23/11):** richieste aggiuntive ✅ (data minima 2020, ore massime per progetto, estratti mensili)
- **Giorno 12 (23/11):** nuova estetica Cosedil ✅
- **Giorno 13 (24/11):** interfaccia adattabile in flexbox, dal cellulare agli schermi ultra wide ✅
- **Giorno 14 (24/11):** produzione senza dati di esempio, porta 5210 in firewall e installer, dashboard cliccabile, menu dei colori ✅
- **Giorno 15 (24/11):** file, attestati, documenti del dipendente a schede, Impostazioni con collegamento a SkyTower ✅
- **Giorno 16 (24/11):** calendario Lun–Ven e niente ore il sabato, la domenica e i festivi ✅
- **Giorno 17 (24/11):** assegnazione dei dipendenti ai progetti, pagina del progetto con documentazione di avanzamento, grafico e note ✅
- **Giorno 18 (24/11):** scheda dipendente in una sola pagina, omonimi distinti dal codice fiscale, scelte con ricerca a caratteri, assenze in pagina ✅
- **Giorno 19 (24/11):** il dipendente registra solo oggi, i giorni passati solo HR; "oggi" è la data del server, avviso se il PC ha un'altra data ✅
- **Giorno 20 (24/11):** le ore e la documentazione le inserisce solo HR; segnalazioni dei dipendenti con finestra a HR all'accesso e campanella ✅
- **Giorno 21 (24/11):** menu laterale fermo durante lo scorrimento, voci sempre visibili ✅
- **Giorno 22 (24/11):** allegato facoltativo alle assenze ✅
- **Giorno 23 (24/11):** verifica di codice, librerie e sicurezza; corrette le falle confermate, tranne la password dell'admin predefinito (da decidere) ✅
- **Giorno 24 (24/11):** password provvisoria da cambiare al primo accesso, tolte le rotte mai usate (HR elimina la singola fascia), better-sqlite3 dichiarato ✅
- **Giorno 25 (24/11):** sabato e domenica esclusi da tutte le estrazioni (report, estratti, Excel, stampa) ✅
- **Giorno 26 (24/11):** matricola sigla del contratto + numero, mansioni da elenco che si arricchisce ✅
- **Giorno 27 (24/11):** pannello a destra del calendario: più giorni (Ctrl/Maiusc) e più dipendenti insieme, tutto o niente ✅
- **Giorno 28 (24/11):** documentazione del giorno (file, nota, avanzamento) dalla finestra delle ore, nella documentazione del progetto ✅
- **Giorno 29 (24/11):** grafici dell'avanzamento dei progetti in dashboard ✅
- **Giorno 30 (25/11):** copia dimostrativa separata provata e tolta su richiesta (un solo database); restano le festività nazionali caricate da sole su un database nuovo ✅
- **Giorno 31 (25/11):** proprietario (LOGBOOK_PROPRIETARIO): dati di esempio e "Cancella tutti i dati" con codice via email ✅ (manca il server di posta nel .env)
- **Giorno 32 (25/11):** Logbook dentro e fuori dalla suite: InstallaLogbook.exe (installa-logbook.py), InstallaSuite.exe ricompilato, .env col proprietario anche dalla suite ✅
- **Posta (25/11):** casella Aruba, smtps.aruba.it porta 465 SSL nel .env locale; password scritta dall'utente nel file. Provati l'accesso al server e l'invio di un'email di prova con la funzione di Logbook ✅
- **Codice via email provato dall'utente (25/11):** arrivato ✅
- **Giorno 33 (25/11):** seconda verifica di sicurezza su tutta l'app, quattro correzioni ✅
- **Giorno 34 (25/11):** copie di sicurezza con SQL, blocco progressivo, sessioni a 15 minuti, codice via email per gli amministratori, primo admin all'installazione e ruolo dato solo dal proprietario, registro attività nel menu ✅
- **Giorno 35 (25/11):** Logbook pubblicabile su Vercel: PostgreSQL esterno, file/codici/blocchi nel database, pacchetto con scripts/vercel-build.mjs ✅ (provato in locale, da pubblicare con l'account dell'utente)
- **26/11:** Logbook online su https://programmi-pronti.vercel.app (pubblica solo `main`); recupero amministratore con LOGBOOK_ADMIN_REIMPOSTA ✅
- **Giorno 36 (26/11):** avvisi via email: richieste a HR, esiti al dipendente, giorni senza ore, attestati in scadenza ✅
- **Giorno 37 (26/11):** chiusura del mese: HR blocca ore, assenze e festività di un mese finito; riapertura ✅
- **Giorno 38 (26/11):** saldo ferie e permessi: quota per dipendente scritta da HR, maturato/goduto/residuo calcolati ✅
- **Giorno 39 (26/11):** Logbook installabile sulla schermata del telefono (manifest e icone) ✅
- **Giorno 40 (26/11):** password dimenticata: codice via email e password nuova dalla pagina di accesso ✅
- **Giorno 41 (26/11):** costo della manodopera per commessa con preventivo (euro e ore), solo HR ✅
- **Giorno 42 (26/11):** timbratura da telefono con conferma di HR (risposta 2a) ✅
- **Giorno 43 (26/11):** caposquadra: nominato da HR sul progetto, scrive le ore della squadra (risposta 3a) ✅
- **Giorno 44 (26/11):** file per il consulente paghe, una riga per dipendente e giorno, Excel e CSV (risposta 5a) ✅
- **Giorno 45 (26/11):** note spese con foto dello scontrino, approvate e rimborsate da HR (risposta 4c, prima parte) ✅
- **Giorno 46 (26/11):** file fino a 20 MB anche su Vercel: archivio Vercel Blob privato e caricamento a parti (risposta 6b) ✅
- **Fermo:** straordinari (4c, seconda parte): servono le regole dall'utente (soglie e maggiorazioni)
- **Risposte dell'utente del 26/11:** `1c 2a 3a 4c 5a 6b` (nome anche su immagini, installatori e indirizzo; timbratura con ok di HR; caposquadra sui suoi progetti; note spese e straordinari; file per il consulente in Excel/CSV; file grandi con Vercel Blob)
- **In coda (vecchia riga):** 4 timbratura da telefono (serve una decisione dell'utente: dal Giorno 20 le ore le inserisce solo HR), 6 caposquadra, 7 straordinari/trasferte/rimborsi, 8 esportazione per il consulente paghe, 9 costo manodopera per commessa, 10 password dimenticata, 11 file oltre 4 MB su Vercel
- **Fatto prima:** pubblicazione su Vercel seguendo docs/vercel.md (progetto, database Neon a Francoforte, variabili); poi prova dal vivo sull'indirizzo pubblico
- **Risposte del 25/11 (1a 2a 3a):** indirizzo del proprietario corretto nel .env (quello con la n, scritto solo lì); copia vecchia in Documents\suite cosedil lasciata com'è
- **Conferma dell'utente (24/11):** Giorni 11 e 12 accettati; confermate le tre scelte aperte (festività del paese = città della sede, 4 ottobre festa nazionale, festività senza costo negli estratti)
- **30/11:** paga oraria per periodo, Excel con le formule e foglio «Paghe», più proprietari; pubblicato su Vercel solo `Logbook/` (commit `1ec98b4`) ✅
- **03/12:** riepiloghi personalizzabili (calendario, per dipendente, per progetto, incrocio) a schermo, in stampa e in Excel da modificare e ricaricare ✅ (pubblicato online, c7dea53 su main)
- **04/12:** import massivo, test di carico di import ed export, Aiuto, pagine adattate al telefono ✅
- **10-11/12:** verifica prima del collaudo online, guida per gli amministratori dentro Copilota, stampa del progetto, presenze dal progetto con orario generale e massimo da contratto ✅
- **12/12:** timesheet e pagamenti per dipendente (griglia, maschera, import da Excel), timesheet del progetto, stampa riassuntiva, malattia e infortunio con la password di HR, due controlli di sicurezza ✅
- **14/12:** password di HR anche da Assenze e import massivo, «Costo lordo», percentuali sul mese, 0 nei mesi senza dati, ore da contratto da lunedì a venerdì, riepilogo per anno dal 2020, totale per anno nel progetto, PDF ed Excel delle metriche dei dipendenti ✅ (tutto pubblicato online; 523 test)
- **15/12:** correzioni dalla caccia ai bug (ore e permessi, assenze, timesheet, Excel, accessi) ✅
- **17-18/12:** password del Portale valida anche in Copilota (in locale chiedendo al Portale, online con biglietto d'ingresso e copia degli utenti firmati); proprietario della suite = proprietario di Copilota; revisione di sicurezza dell'accesso ✅ (561 test)
- **22/12:** log dei codici via email e `LOGBOOK_EMAIL_ACCOUNT` per gli account senza scheda dipendente ✅
- **Dal 15/12 si lavora su `main`**; il 22/12 `main` è stato unito nel ramo `feat/estrazione-dms` (merge `656b86b`), per Logbook vale la versione di `main`
- **Pacchetto da consegnare** (`Documenti\Copilota - distribuzione`, `scripts/crea-distribuzione.py`): rigenerato il 14/12 sera, non ancora rifatto con il lavoro dal 15/12
- **Ultimo aggiornamento:** 22/12/2026

## Cosa c'era nella cartella

- `Logbook/` era **vuota**: nessun modello Excel, logo o codice da riusare.
- Sta dentro il monorepo della Suite Cosedil (`Programmi-pronti-`). Riusati solo i colori
  del marchio Cosedil (blu `#0c4577`, verde `#65bc7b`); il login del Portale (`shared/sso`)
  NON si usa per scelta (1c).

## Decisioni prese

| Data | Decisione | Perché |
|---|---|---|
| 23/11 | **Login proprio** di Logbook (utenti e password nel suo DB), nessun legame col Portale | Risposta 1c |
| 23/11 | App **autonoma** (`npm run dev` / `avvia.bat`) **e** card nel Portale al Giorno 10 | Risposta 2 "entrambe" |
| 23/11 | Commit **"Giorno N: <descrizione>"**, uno al giorno, sul branch corrente (`feat/estrazione-dms`) | Risposta 3b (nessun branch nuovo) |
| 23/11 | Precaricate solo le festività **nazionali**; HR aggiunge a mano quelle del paese (tipo `LOCALE`, es. patrono) e le chiusure (`AZIENDALE`) | Risposta 4b; aggiunto il tipo `LOCALE` allo schema |
| 23/11 | **Costo orario netto e lordo** nella scheda dipendente, in centesimi, visibili solo a HR | Richiesta del 23/11; "solo HR" è una mia scelta (dati retributivi) |
| 23/11 | Stack: React 19 + Vite 7 + TS + Tailwind 4, Express 5 + TS, SQLite via Prisma 7.10 (adapter better-sqlite3), ExcelJS, Vitest | Specifica + baseline della suite (Vite 7). Prisma 8 su npm è ancora release candidate |
| 23/11 | Porte: interfaccia **5210**, API **3012** (solo 127.0.0.1) | Libere nella suite |
| 23/11 | Date `AAAA-MM-GG` come testo, orari `HH:MM`, ore **calcolate** e non salvate | Niente slittamenti di fuso; ore mai in disaccordo con gli orari |
| 23/11 | Fasce che non attraversano la mezzanotte (turno notturno = due fasce) | Semplifica calcolo e sovrapposizioni |
| 23/11 | Festività nazionali calcolate (Pasqua con algoritmo), 4 ottobre dal 2026 | Nessuna lista da aggiornare a mano |
| 23/11 | `npm run dev` prepara il DB da solo (migrazioni + seed solo se vuoto) | "Un solo comando"; non tocca mai dati esistenti |
| 23/11 | Override npm `effect` ≥3.22.5 e `uuid` ≥11.1.1 | `npm audit` a 0 vulnerabilità (venivano da Prisma CLI ed ExcelJS) |
| 23/11 | Sessioni lato server (tabella `Sessione`, solo impronta SHA-256 del token), cookie HttpOnly 12 h, scrypt per le password | Revocabili (logout, utente disattivato), niente dipendenze esterne |
| 23/11 | CSRF: intestazione `X-Logbook: 1` obbligatoria su POST/PUT/PATCH/DELETE | Un sito esterno non può aggiungerla senza CORS |
| 23/11 | Limite login: 5 errori in 15 min per IP+utente → 429 | Contro i tentativi a forza bruta |
| 23/11 | Menu dipendente: Dashboard, Calendario, Le mie assenze | Il resto è HR; i permessi veri sono nelle API |
| 23/11 | Regole dei moduli in `comune/schemi.ts` (Zod), usate da server e interfaccia | Stessi messaggi d'errore ovunque; il server resta l'unico controllo vincolante |
| 23/11 | Niente cancellazione di dipendenti e progetti: "disattiva" = CESSATO / CHIUSO | Le ore storiche restano nei report |
| 23/11 | Dipendente cessato → account disattivato e sessioni chiuse; la riattivazione NON riapre l'account | Scelta prudente: HR riapre l'accesso esplicitamente |
| 23/11 | Costo lordo ≥ costo netto (controllo) | Evita inversioni dei due campi |
| 23/11 | Tabelle con ricerca/ordinamento/paginazione lato browser | Anagrafiche di poche centinaia di righe: immediato e senza API in più |
| 23/11 | Fasce contigue (12:00 e 12:00) ammesse; sovrapposizione = almeno un minuto in comune | Pausa pranzo e cambi progetto senza buchi |
| 23/11 | Niente ore nei giorni futuri, nei giorni di ferie/malattia approvate, fuori dal periodo di assunzione o di apertura del progetto; progetti CHIUSI solo se già presenti quel giorno | Dati coerenti; si possono ancora correggere ore vecchie |
| 23/11 | L'editor salva la giornata intera in modo atomico (`PUT /api/registrazioni/giornata`) | Nessun giorno lasciato a metà se una riga è sbagliata |
| 23/11 | Regole di contesto in `server/servizi/regole-ore.ts` con errori in elenco | Riusate dall'import Excel per gli errori riga per riga |
| 23/11 | Totali sempre da `comune/riepiloghi.ts#calcolaTotali` (calendario oggi, report Excel al Giorno 8) | I totali dei report coincidono per costruzione con quelli del calendario |
| 23/11 | Calendario: assenze APPROVATE piene, RICHIESTE tratteggiate "(in attesa)", RIFIUTATE mai | La richiesta in attesa è utile da vedere; la rifiutata no (criterio del Giorno 6) |
| 23/11 | Vista HR "Tutti i dipendenti": clic sul giorno → riepilogo per dipendente → editor | Con un dipendente filtrato il clic apre subito l'editor |
| 23/11 | Permesso = un solo giorno con durata (15 min – 10 h); ferie/malattia = giorni interi | Modello semplice e chiaro per chi compila |
| 23/11 | Malattia: niente note del dipendente (solo protocollo) | Evita che si scrivano informazioni sanitarie nel campo libero |
| 23/11 | Rifiuto sempre con motivo; HR può cambiare decisione e registrare assenze già approvate | Tracciabilità; malattia comunicata a voce |
| 23/11 | Non si approvano ferie/malattia su giorni con ore registrate (409 con l'elenco dei giorni) | Niente giorni con ore e assenza insieme |
| 23/11 | Festività "del paese" = tipo LOCALE inserito da HR, una festività per giorno | Interpretazione di "paese specifico" come città della sede, confermata dall'utente il 24/11 |
| 23/11 | Import "tutto o niente": con un solo errore non si importa nulla | Criterio della specifica; niente file importati a metà |
| 23/11 | Il file viaggia due volte (anteprima e conferma), nessuno stato sul server | La conferma ricontrolla sui dati aggiornati |
| 23/11 | Riga di esempio del modello marcata "RIGA DI ESEMPIO" e ignorata all'import | Dimenticarsi di cancellarla non crea ore finte |
| 23/11 | Colonne riconosciute per nome (anche in ordine diverso); date/orari accettati come testo o valori Excel | File compilati a mano o esportati da altri programmi |
| 23/11 | Import solo per HR | Il menu Importa è di HR; i dipendenti inseriscono dal calendario |
| 23/11 | Ore nei report come durate Excel `[h]:mm` (minuti/1440) | Si leggono come nel calendario (7:30) e si sommano in Excel |
| 23/11 | Report: solo assenze APPROVATE; dipendenti = scelti, oppure attivi nel periodo o con ore | Le richieste in attesa non sono assenze |
| 23/11 | Report progetti con costo lordo (ore × costo orario lordo della scheda) e foglio dipendenti × progetti | Usa i costi chiesti il 23/11; utile a HR per le commesse |
| 23/11 | Calendario lavorato con ore contrattuali attese (giorni lavorativi × ore sett. / 5) | Confronto rapido lavorato/atteso; nessuna "differenza" calcolata per non dare numeri ambigui |
| 23/11 | Dashboard: "giorni senza ore" fino a ieri (oggi può essere in corso); ore attese = giorni lavorativi a oggi × ore sett./5, meno ferie/malattia e permessi | HR vede subito chi deve ancora registrare |
| 23/11 | Il dipendente registra i giorni mancanti direttamente dalla dashboard | Un clic dal promemoria all'editor della giornata |
| 23/11 | Produzione = un solo server sulla 5210 (`npm start`: prepara DB + build + Express serve `dist/`); `avvia.bat`/`avvia.vbs` usano questa modalità | Una porta, nessun Vite in esercizio; il Portale avvia le app con un .vbs |
| 23/11 | Card nel Portale: id `logbook`, `dir: 'logbook'` minuscolo, blocco Caddy `logbook.{$SUITE_DOMINIO}` | `sottodominio()` del Portale vuole la cartella in minuscolo; su Windows il percorso la trova lo stesso |
| 23/11 | `allowScripts` in package.json per better-sqlite3, esbuild, prisma, @prisma/engines | npm 11 avvisa (e in futuro bloccherà) gli script d'installazione non approvati: senza, il modulo nativo SQLite non si compilerebbe |
| 23/11 | Nessun inserimento prima del 01/01/2020, ovunque (risposta 1b): ore, assenze, festività, import, assunzione/cessazione, date dei progetti. `DATA_MINIMA` in `comune/date.ts` | Richiesta dell'utente; la lettura di dati vecchi resta possibile |
| 23/11 | Ore massime giornaliere sul progetto (`maxMinutiGiorno`), per dipendente, salvataggio bloccato oltre il limite (risposta 2b) da interfaccia, API e import | Richiesta dell'utente; visibili in scheda progetto, calendario ed editor |
| 23/11 | Estratti mensili "mese a calendario" e "giorni e costi" in Excel + anteprima + stampa/PDF dal browser (risposta 3abc) | Un solo calcolo (`comune/estratto-mese.ts`) per tutte e tre le uscite; PDF dalla stampa per avere lo stesso aspetto dell'anteprima senza librerie in più |
| 23/11 | Costo del giorno netto e lordo; ferie/malattia valorizzate a ore di contratto nei giorni lavorativi, permessi alla loro durata, festività senza costo (risposta 4c) | Richiesta dell'utente; festività senza costo confermata dall'utente il 24/11 |
| 23/11 | Estetica secondo la skill Cosedilfrontend: palette del marchio, grigi di Tailwind ridefiniti coi neutri Cosedil, font Ubuntu/Inter/Open Sans, schede con ombra blu, bottoni maiuscoli, icone SVG al posto delle emoji, logo della Suite Cosedil | Richiesta dell'utente ("ristruttura l'estetica usando /Cosedilfrontend") |
| 23/11 | Font del marchio installati in locale (@fontsource) invece di Google Fonts | Funzionano su rete aziendale chiusa e non mandano richieste a servizi esterni |
| 23/11 | Festività in verde (prima viola) e tavolozza progetti senza viola/magenta | Il design system vieta il viola |
| 23/11 | Cartella lasciata `Logbook/` (maiuscola) | È la cartella aperta in VS Code: rinominarla ora romperebbe la sessione. Da decidere al Giorno 10 con la card del Portale |
| 24/11 | 4 ottobre (San Francesco) festa nazionale dal 2026 in `comune/festivita.ts` | Legge approvata a ottobre 2025; confermato dall'utente |
| 24/11 | Layout in flexbox con a capo automatico (base per blocco, nessuna colonna fissa), `<main>` senza larghezza massima, tabelle a schede sotto i 640px | Richiesta dell'utente: cellulare e ultra wide; la base per blocco evita di scrivere un layout per ogni punto di rottura |
| 24/11 | Sul telefono restano a scorrimento orizzontale (dentro il riquadro) solo l'anteprima dell'import e la tabella "giorni e costi" | Hanno 9-10 colonne da confrontare riga per riga: a schede si leggerebbero peggio; la pagina non sfora |
| 24/11 | Dati di esempio su DB vuoto: sì in sviluppo, no in produzione, `LOGBOOK_DATI_DEMO` per forzare | Uso vero per HR senza dati finti, ma chi sviluppa o prova da una copia nuova ha ancora qualcosa da guardare |
| 24/11 | Dashboard: collegamenti con parametri nell'indirizzo (`?apri=`, `?dipendente=&data=&giorno=`), tolti dopo l'apertura | Link normali (anche apribili in una nuova scheda); chiudendo la finestra non si riapre |
| 24/11 | Ore del mese per dipendente → calendario del dipendente (non la scheda anagrafica) | Dal numero di ore ci si aspetta il dettaglio delle ore |
| 24/11 | Menu dei colori con 10 colori del marchio con nome + Automatico + Altro colore | Uniforme alla piattaforma; il codice libero resta possibile ma secondario |
| 24/11 | Assegnazione dipendente-progetto **obbligatoria** per registrare ore (calendario, import, anche HR), semplice dentro/fuori senza date; la migrazione assegna chi aveva già ore | Risposte 1a 2a 3a 4a del 24/11 |
| 24/11 | Togliere un'assegnazione lascia le ore fatte e le lascia correggibili nella loro giornata | Stessa tolleranza dei progetti chiusi: niente ore "bloccate" da correggere |
| 24/11 | Progetto in **pagina** (non finestra), tutto visibile senza schede: dati, assegnati, note interne, avanzamento, documentazione | "l'inserimento progetto deve aprire una nuova pagina…" + "tutte le aree nella stessa pagina" |
| 24/11 | Documentazione: il dipendente carica sui progetti ATTIVI assegnati, elimina il suo finché HR non l'ha visto; la risposta di HR segna anche "visto" | Risposta 2c; scelte mie sui casi limite |
| 24/11 | "Invia a SkyTower" solo per documenti con file, una volta sola | Mia scelta: SkyTower archivia file; nessun doppione |
| 24/11 | Scheda dipendente senza schede: sezioni sempre visibili, modulo dell'attestato dentro la sezione | "tutte le aree devono essere nella stessa pagina, senza cambiare sezione e perdere la visualizzazione dei dati precedenti" |
| 24/11 | Omonimi: al nome si aggiunge il prefisso più corto (≥ 6) del codice fiscale che li distingue, in interfaccia e dashboard; avviso nella scheda nuova | "se ci sono omonimie il sistema distingue partendo dal codice fiscale" |
| 24/11 | Assenze in una pagina (/assenze/nuova, /assenze/:id) con le altre assenze del dipendente a destra; nessun allegato alle assenze per ora | "vale ugualmente per assenze e ferie"; allegati non chiesti (domanda aperta) |
| 24/11 | Il dipendente scrive ore e documentazione solo con la data di oggi; i giorni passati (aggiungere, modificare, togliere) solo HR; i futuri nessuno | "solo gli admin devono poter inserire i dati nelle giornate già passate … per evitare pagamenti errati" (precisa il messaggio "solo gli admin possono inserire elementi nelle giornate") |
| 24/11 | "Oggi" = data del server (GET /api/oggi); l'interfaccia la usa e avvisa se il PC ha un'altra data | "sincronizzando il calendario del pc con quello dell'app": cambiare la data del PC non deve aprire i giorni passati |
| 24/11 | Le ore le inserisce **solo HR**, anche oggi; il dipendente vede in sola lettura | Risposta 1b (supera la regola "solo oggi" del Giorno 19) |
| 24/11 | Documentazione di progetto solo HR, nasce già "vista"; il dipendente vede i suoi progetti senza documentazione | Risposta 2 "tutti i dati li inserisce HR" |
| 24/11 | Segnalazioni del dipendente su un suo giorno (mai futuro); HR le vede in una finestra all'accesso (una volta per sessione e dopo ogni login), nella campanella e in dashboard; le chiude con una risposta | Risposta 4 "HR decide e interviene su segnalazione ma il sistema notifica a HR quando accede" |
| 24/11 | Le richieste di ferie/permessi/malattia restano al dipendente | Flusso di richiesta e approvazione, non dati nelle giornate (detto all'utente) |
| 24/11 | Allegato facoltativo alle assenze; il dipendente lo cambia solo a richiesta in attesa; lo aprono HR, chi l'ha caricato e il dipendente dell'assenza | Risposta 3b; per la malattia avviso "mai diagnosi" (GDPR art. 9) |
| 24/11 | Giorni 11 e 12 accettati dall'utente insieme alle tre scelte aperte (festività del paese = città della sede, 4 ottobre nazionale, festività senza costo negli estratti) | Conferma esplicita: "confermo giorno 11 e 12 e le tre integrazioni" |

## Problemi aperti

- Il branch `feat/estrazione-dms` contiene anche lavoro OCR (5 commit non ancora in `main`
  e modifiche non committate non mie): nei commit di Logbook si aggiungono **solo** file
  di `Logbook/`.
- `InstallaSuite.exe` (radice del repo) non include ancora Logbook: va ricostruito da
  `installa-suite.py` con PyInstaller.
- Il DB demo in uso (`data/logbook.db`) ha ancora i dati di esempio: per l'uso vero va
  spostato e Logbook riavviato (parte vuoto con il solo admin).
- Portale: le modifiche al registro sono nel repository; il portale in esercizio gira da
  una copia esterna (`Documents\suite cosedil`) e va aggiornato per vedere la card.
- Cartella `Logbook/` → `logbook/`: si può rinominare quando nessun programma la tiene
  aperta (VS Code, server); non è necessario su Windows.
- `prisma migrate reset` lanciato da un assistente AI viene bloccato da Prisma finché
  l'utente non dà il consenso: il DB di sviluppo del Giorno 1 è stato aggiornato senza
  reset (account aggiunti, nessun dato cancellato).

## Registro giornaliero

### Giorno 1 — Fondamenta (23/11/2026) ✅

Fatto:
- Struttura del progetto: `comune/` (logica pura), `server/` (Express), `src/` (React),
  `prisma/` (schema, migrazione `iniziale`, seed), `scripts/prepara-db.ts`, `avvia.bat`.
- Schema DB: `Utente`, `Dipendente` (con costo orario netto/lordo), `Progetto`,
  `RegistrazioneOraria`, `Assenza` (solo protocollo per la malattia), `Festivita`
  (nazionale/locale/aziendale).
- Logica comune con test: date ISO ↔ gg/mm/aaaa, orari e durate, validazione codice
  fiscale (con omocodia), festività nazionali con Pasqua.
- Dati di esempio: 5 dipendenti (CF validi, uno part-time 30h), 3 progetti, ore dal
  01 del mese scorso a ieri (oggi: 323 fasce, 01/10 → 20/11), 6 assenze (approvate,
  richieste, rifiutata), 13 festività 2026.
- API: `GET /api/salute`, `GET /api/stato-dati`; pagina provvisoria che mostra i conteggi.
- README iniziale.

Verifiche:
- `npm test`: 29/29 test passati (4 file).
- `npm run typecheck`: nessun errore.
- Prova dal vivo: cancellato `data/logbook.db`, `npm run dev` → DB ricreato e popolato,
  API su 3012, interfaccia su 5210, `/api/stato-dati` tramite Vite: 5 dipendenti,
  3 progetti, 323 fasce, 6 assenze, 13 festività, 1377 ore totali.

### Giorno 2 — Accesso e layout (23/11/2026) ✅

Fatto:
- Migrazione `sessioni`; `server/auth/` (password scrypt, sessioni), `server/middleware.ts`
  (caricaUtente, richiediLogin, richiediAdmin, dipendenteAmmesso, controlloCsrf),
  `server/errori.ts` (risposte d'errore uniformi con errori per campo).
- API: `/api/auth/login|logout|io|password`; `/api/dipendenti` e `/api/registrazioni` in
  lettura con filtro per ruolo; `/api/stato-dati` solo HR.
- Seed: account `admin` + uno per dipendente; `prepara-db` crea un admin se manca.
- Interfaccia: login, layout con menu laterale diverso per ruolo, intestazione con utente,
  cambio password e logout, pagine segnaposto per i giorni successivi.

Verifiche:
- `npm test`: 42/42 (nuovo `accesso.test.ts`: 401 senza login, 403 sui dati altrui,
  CSRF, blocco dopo 5 tentativi, logout, utente disattivato, cambio password).
- Dal vivo tramite Vite: mario.rossi vede 1 dipendente, 403 su scheda e ore di un collega
  e su `/api/stato-dati`; admin vede 5 dipendenti.

### Giorno 3 — Anagrafiche (23/11/2026) ✅

Fatto:
- `comune/schemi.ts` (dipendente, account, progetto) e `comune/importi.ts` (euro ↔ centesimi).
- API dipendenti: crea, modifica, disattiva/riattiva, account di accesso (crea, reimposta
  password, attiva/disattiva); unicità di matricola e CF con errore sul campo (409).
- API progetti: elenco (anche ai dipendenti, per scegliere il progetto), crea, modifica,
  chiusura via stato; codice unico in maiuscolo.
- Interfaccia: componente `Tabella` (ricerca su più parole senza accenti, ordinamento,
  paginazione), elenco e scheda dipendente con costi in euro e blocchi account/stato,
  pagina progetti con finestra di modifica e colore nel calendario.

Verifiche:
- `npm test`: 60/60 (nuovi `schemi.test.ts` e `anagrafiche.test.ts`).
- Dal vivo: POST di un dipendente con CF sbagliato → 400 con l'errore sul campo `codiceFiscale`.

### Giorno 4 — Registrazione ore (23/11/2026) ✅

Fatto:
- `comune/registrazioni.ts`: sovrapposizioni, totali, schemi di fascia e giornata.
- `server/servizi/regole-ore.ts`: regole di contesto (dipendente/progetto esistenti, date,
  ferie/malattia, giorni futuri).
- API `/api/registrazioni`: POST, PUT /:id, DELETE /:id, PUT /giornata; 409 con messaggio
  che indica la fascia in conflitto; il dipendente lavora solo sulle proprie.
- `creaApp(prisma, { oggi })`: la data corrente si può fissare nei test.
- Interfaccia: `EditorGiornata` (più fasce, ore per riga e totale, righe sovrapposte in
  rosso, salvataggio della giornata intera); si apre dal calendario (Giorno 5).

Verifiche:
- `npm test`: 84/84 (nuovi `registrazioni.test.ts` sulla logica e `ore.test.ts` sulle API).
- Dal vivo: mario.rossi prova 10:00-11:00 il 20/11 → "La fascia 10:00-11:00 si sovrappone a
  quella già registrata 07:30-12:30 (progetto PRG-001) del 20/11/2026".

### Giorno 5 — Calendario (23/11/2026) ✅

Fatto:
- `comune/riepiloghi.ts`: `calcolaTotali` (per giorno, progetto, dipendente,
  dipendente+progetto), giorni lavorativi, inizio settimana.
- API `GET /api/calendario?da&a&dipendenteId&progettoId&tipoAssenza` (max 62 giorni):
  fasce, assenze (approvate e in attesa), festività e totali sulle fasce filtrate.
- Pagina Calendario: vista mese e settimana, navigazione, filtri dipendente/progetto/tipo
  di assenza, colori per progetto, assenze e festività, legenda, totali del mese per
  progetto, clic sul giorno → editor della giornata (Giorno 4) con gli avvisi del giorno.

Verifiche:
- `npm test`: 91/91 (nuovo `calendario.test.ts`: col filtro progetto solo quel progetto e
  totali del giorno uguali a quelli ricalcolati dal database).
- Screenshot reale (Edge headless) del mese di novembre come admin: totali giornalieri,
  progetti colorati, Ognissanti, ferie in attesa tratteggiate, totale mese 576:00.

### Giorno 6 — Assenze e festività (23/11/2026) ✅

Fatto:
- `comune/assenze.ts`: schemi di assenza, decisione e festività; sovrapposizione di periodi.
- API `/api/assenze`: elenco (con giorni lavorativi coperti), richiesta, modifica, decisione
  HR (`POST /:id/decisione`), ritiro/eliminazione; controlli di sovrapposizione e di ore
  già registrate.
- API `/api/festivita`: elenco per anno, crea/modifica/elimina (HR), `carica-nazionali`.
- Pagina Assenze: per il dipendente le sue richieste; per HR schede "Da approvare",
  "Tutte", "Festività" con approva/rifiuta/modifica e gestione delle festività.

Verifiche:
- `npm test`: 106/106 (nuovo `assenze.test.ts`: approvata → nel calendario come APPROVATA,
  rifiutata → assente dal calendario; controlli su malattia, permessi, sovrapposizioni).
- Screenshot reale della scheda "Da approvare" (2 richieste demo).

### Giorno 7 — Importazione Excel (23/11/2026) ✅

Fatto:
- `server/servizi/excel.ts`: stile intestazioni, download, lettura tollerante di testo,
  date e orari dalle celle.
- `server/servizi/import-ore.ts`: modello (fogli Ore con esempio e menu a tendina,
  Istruzioni, Dipendenti, Progetti) e analisi riga per riga: campi mancanti, date e orari
  non validi, dipendente/progetto inesistenti, regole di contesto (riuso di regole-ore),
  sovrapposizioni con il database e fra righe del file.
- API `/api/importa/modello`, `/anteprima`, `/conferma` (solo HR).
- Pagina Importa: modello, scelta del file, anteprima con errori per riga, conferma.

Verifiche:
- `npm test`: 112/112 (nuovo `importa.test.ts`: file con 8 righe sbagliate su 9 rifiutato
  con l'errore giusto per ogni riga e nessuna scrittura; file corretto con date/orari come
  valori Excel e colonne in altro ordine importato e visibile nel calendario).
- Dal vivo: modello scaricato tramite Vite; la sua anteprima ignora la riga di esempio.

### Giorno 8 — Estrazioni (23/11/2026) ✅

Fatto:
- `server/servizi/report.ts`: filtri (periodo max 400 giorni, dipendenti, progetti),
  caricamento dati con `calcolaTotali`, report "Calendario lavorato" (un foglio per
  dipendente: anagrafica, giorno per giorno con fasce/progetto/ore/assenze/festività,
  totali per progetto, giorni lavorativi, ore attese, ferie, malattia, permessi) e report
  "Ore per progetto" (blocchi per dipendente con costo lordo + foglio Riepilogo).
- API `/api/esporta/riepilogo`, `/calendario`, `/progetti` (solo HR).
- Pagina Esporta: periodo con scorciatoie, scelta di dipendenti e progetti, riepilogo
  aggiornato in automatico, due pulsanti di download.

Verifiche:
- `npm test`: 119/119 (nuovo `esporta.test.ts`: totali di entrambi i report riletti dal
  file .xlsx e confrontati con `/api/calendario`, anche col filtro progetto).
- Dal vivo, ottobre 2026: riepilogo report 48060 minuti = totale calendario 48060.

### Giorno 9 — Dashboard e rifiniture (23/11/2026) ✅

Fatto:
- API `GET /api/dashboard`: ore del mese lavorate e attese per dipendente, giorni senza
  ore, richieste in attesa, assenze dei prossimi 14 giorni, prossime festività, ore per
  progetto (HR: tutti gli attivi; dipendente: sé stesso).
- Dashboard HR: quattro riquadri (ore del mese, richieste da approvare, giorni senza ore,
  assenti oggi) evidenziati quando serve intervenire; pannelli con richieste, giorni
  mancanti per dipendente, avanzamento lavorate/attese, assenze e festività in arrivo.
- Dashboard dipendente: le proprie ore e i giorni da registrare con "Registra ore".
- `BloccoErrori`: un errore in una pagina mostra un messaggio con "Riprova" invece della
  pagina bianca. Stati di caricamento ed errore già presenti in tutte le pagine (`usaDati`).

Verifiche:
- `npm test`: 123/123 (nuovo `dashboard.test.ts`: totali uguali al calendario, giorni
  mancanti, ore attese anche part-time, visibilità per ruolo).
- Screenshot reale della dashboard HR: 2 richieste da approvare evidenziate, 576:00 ore
  su 608:00 attese, nessun giorno mancante.

### Giorno 10 — Test e consegna (23/11/2026) ✅

Fatto:
- Modalità produzione: `npm start` (prestart: prepara DB + build) e `--produzione` in
  `server/index.ts`; Express serve `dist/` con ritorno a index.html per le pagine.
- `avvia.bat` (produzione, rispetta `PORTALE_APRE_BROWSER`, `HOST`, `SUITE_DOMINIO`) e
  `avvia.vbs` (avvio senza finestra, launcher del Portale).
- Portale: voce `logbook` nel registro (`portale/server.js`), icona (`assets/js/common.js`),
  sigla in plancia, blocco Caddy, righe nel README della suite.
- `allowScripts` per gli script d'installazione necessari (npm 11).
- README completo (installazione, avvio, credenziali, modello Excel, configurazione,
  suite) e guida d'uso con 14 screenshot in `docs/guida/`.

Verifiche:
- `npm test`: 124/124; `npm run typecheck` pulito; test del Portale 125/125.
- **Installazione da zero**: copia pulita della cartella (senza node_modules, data,
  generated, dist) → `npm install` (0 vulnerabilità, nessun avviso sugli script) →
  `npm start` → DB creato e popolato, login admin, pagine e dashboard ok.
- **Prova dell'interfaccia** su quell'istanza (Edge headless): 14 schermate di tutte le
  pagine; mario.rossi ha solo Dashboard / Calendario / Le mie assenze; nell'editor una
  fascia sovrapposta blocca il salvataggio; corretta, le due fasce vengono salvate
  (07:30-12:30 e 13:30-16:30 del 23/11, verificate via API).

### Giorno 11 — Richieste aggiuntive (23/11/2026) ✅

Richiesta: niente inserimenti prima del 01/01/2020; ore massime giornaliere visibili in
calendario e scheda progetto; estratto del mese a calendario con anagrafica a destra e
progetti in basso; estratto con giorni in verticale, ore, costo del giorno, ferie e malattia.
Risposte: 1b 2b 3abc 4c.

Fatto:
- `DATA_MINIMA` (01/01/2020) in tutti gli schemi di inserimento, import, disattivazione,
  festività nazionali; `min` sui campi data dei moduli.
- Migrazione `ore_massime_progetto` (`Progetto.maxMinutiGiorno`); controllo in
  `PUT /giornata`, `POST`/`PUT` fascia e import (`superamentiMassimo`, `messaggioMassimo`);
  campo e colonna in Progetti, riepilogo per progetto e blocco nell'editor, limite nel
  calendario (caselle con dipendente filtrato, tooltip, legenda).
- `comune/estratto-mese.ts` (calcolo puro), `server/servizi/estratto-mese.ts` (due Excel),
  `POST /api/esporta/mese`, `/mese/calendario`, `/mese/giorni`; componente
  `EstrattiMensili` con anteprima dei due layout e stampa (regole `@media print`).
- Seed: assunzioni dal 2020, PRG-001/PRG-002 con massimo 9:00; DB demo in uso aggiornato
  senza cancellare nulla.
- Guida (nuove sezioni e screenshot 15-16) e README.

Verifiche:
- `npm test`: 138/138 (nuovi `regole-giorno11.test.ts` ed `estratto-mese.test.ts`: date
  prima del 2020 rifiutate ovunque, giornata/fascia/import oltre il massimo bloccati,
  ore dell'estratto = calendario, ferie e permessi valorizzati, struttura dei due Excel).
- Anteprima reale e PDF di stampa generato da Edge: una pagina A4 orizzontale per
  dipendente, menu nascosti, colori di ferie e festivi stampati.

### Giorno 12 — Estetica Cosedil (23/11/2026) ✅

Fatto:
- `src/index.css`: token del marchio (@theme), scala dei grigi Cosedil, classi `scheda`,
  `scheda-attiva`, `sopratitolo`, `intestazione-tabella`, `scheletro` (caricamento).
- Font Ubuntu/Inter/Open Sans da @fontsource in `src/main.tsx`; logo e favicon della
  Suite Cosedil (`public/`, copiati da `portale/assets/icon`).
- `ui.tsx` (bottoni, campi, avvisi, etichette, modale, caricamento a segnaposto),
  `icone.tsx` (icone SVG), `Layout.tsx` (menu blu con logo e icone, intestazione
  bianca), `Login.tsx` (pannello del marchio), colori di calendario e assenze, schede e
  tabelle in tutte le pagine; nessuna emoji.
- Screenshot della guida rifatti.

Verifiche: `npm test` 138/138, typecheck ok, controllo a vista di login, dashboard,
calendario, progetti, estratti mensili. Nota: lo script degli screenshot salva sul DB
demo due fasce di Mario Rossi del 23/11 (07:30-12:30 e 13:30-16:30, PRG-001).

### Giorno 13 — Interfaccia adattabile: cellulare e ultra wide (24/11/2026) ✅

Richiesta: "l'interfaccia deve adattarsi anche da cellulare e deve essere in flexbox per
adattarsi anche a schermi ultra wide".

Fatto:
- Regola unica, spiegata in `src/index.css` ("Layout adattabile"): blocchi affiancati in
  contenitori `flex flex-wrap`, ogni blocco con una base (`flex-[1_1_30rem]`…) che cresce
  per riempire la riga. Nessun numero fisso di colonne: uno per riga sul telefono, due o
  tre su un monitor, tutti affiancati su un ultra wide. Tolte tutte le `grid` delle pagine.
- `<main>` senza larghezza massima (era 1400px): a 3440px il contenuto usa 3200px invece di
  1400. Punti di rottura nuovi `3xl` (1920px) e `4xl` (2560px) solo per margini e altezze.
- Telefono: intestazione con il nome del programma e utente troncato; finestre modali
  quasi a tutto schermo; `Tabella` diventa un elenco di schede sotto i 640px (colonna
  `principale` come titolo, menu "Ordina per"); calendario del mese con numero, totale e
  pallini colorati, settimana come elenco verticale; editor della giornata con una fascia
  per riquadro (progetto, orari, note); login con fascia del marchio.
- Ultra wide: dashboard con i pannelli affiancati, scheda dipendente con anagrafica,
  contratto e costi affiancati, estratti mensili due o tre per riga (in stampa `print:block`
  e `print:flex-nowrap`: sempre un dipendente per pagina A4, calendario e anagrafica
  affiancati).
- Guida: capitolo 4 "Dal cellulare e sugli schermi grandi" con le immagini 17-20.

Verifiche:
- Script Playwright (Edge) su tutte le pagine, HR e dipendente, a 360, 768, 1440 e 3440 px:
  nessuna pagina sfora in orizzontale e nessun elemento esce dalla finestra. Prima della
  modifica non sforava nulla, ma a 3440px il contenuto restava a 1400px e sul telefono
  settimana ed editor della giornata erano illeggibili (colonne da 40px, menu dei progetti
  largo un carattere).
- Controllo a vista delle schermate (telefono: calendario, editor, elenco dipendenti;
  1440: scheda dipendente; 3440: dashboard ed estratti).
- PDF di stampa degli estratti rifatto da Edge: stessa impaginazione di prima.
- `npm test` 138/138, typecheck ok, build ok.

### Giorno 14 — Avvio senza dati di esempio, dashboard cliccabile, menu dei colori (24/11/2026) ✅

Richiesta: "fai entrambe" (partenza senza dati finti; porta 5210 in firewall e installer),
"la scelta del colore deve avere un menù più simile esteticamente alla piattaforma",
"cliccando sugli elementi della dashboard devo poter andare all'elemento". La parte su
sezioni, attestati, documenti e note è in attesa delle risposte alle domande del 24/11.

Fatto:
- `server/dati-demo.ts` (`decidiDatiDemo`): su database vuoto i dati di esempio si
  caricano di default in sviluppo e NON in produzione; `LOGBOOK_DATI_DEMO=1/0` forza la
  scelta. `prepara-db.ts --produzione` (da `prestart`), README, `.env.example`, `avvia.bat`.
- Fuori da Logbook: porta 5210 in `firewall-suite.ps1`, `installa_logbook` in
  `installa-suite.py` (npm ci + .env da .env.example). `InstallaSuite.exe` in radice va
  ricostruito con PyInstaller per includerlo.
- Dashboard: richieste e assenze in arrivo → `/assenze?apri=<id>`; giorni senza ore →
  `/calendario?dipendente=&data=` e, sul singolo giorno, `&giorno=` che apre l'editor;
  ore del mese → calendario del dipendente; progetti → `/progetti?apri=<id>` (HR) o
  calendario filtrato (dipendente); festività → scheda Festività o calendario sul giorno;
  tessere "Giorni senza ore" (scorre al pannello) e "Assenti oggi" cliccabili. Assenze,
  Calendario e Progetti leggono i parametri e li tolgono dopo l'apertura.
- `componenti/SceltaColore.tsx`: menu a scheda con i 10 colori del marchio con nome
  (`COLORI_PROGETTO` in `src/colori.ts`), "Automatico" e "Altro colore…"; Esc chiude il
  menu e non la finestra del progetto.

Verifiche:
- `npm test` 143/143 (5 nuovi in `dati-demo.test.ts`), typecheck e build ok.
- `prepara-db` su quattro database nuovi nello scratchpad: produzione → vuoto + admin;
  sviluppo → dati di esempio; `LOGBOOK_DATI_DEMO=1` in produzione → dati di esempio;
  `=0` in sviluppo → vuoto + admin.
- `installa-suite.py --dry-run --app logbook` ok; `firewall-suite.ps1` analizzato dal
  parser di PowerShell senza errori (non eseguito: tocca il firewall del PC).
- Playwright su Edge (HR e dipendente): 12 verifiche sui collegamenti della dashboard e
  sul menu dei colori, tutte ok; nessun dato salvato (progetto chiuso con Annulla).

### Giorno 15 — File, attestati, documenti del dipendente, Impostazioni (24/11/2026) ✅

Richiesta: "dividi in sezioni l'inserimento dei nuovi dipendenti e dei progetti aggiungendo
una sezione di inserimento attestati e documenti", risposte 1c (attestati con tipo da
elenco e avviso 30 giorni prima), 4a + "b come pulsante" (file in Logbook; invio a SkyTower
solo se un admin registra il collegamento in Impostazioni).

Fatto:
- Migrazione `20261124100000_documenti`: FileCaricato, Attestato (TipoAttestato),
  DocumentoDipendente, DocumentoProgetto (OrigineDocumento), NotaProgetto, Impostazione;
  Progetto.descrizione e Progetto.commessaSkytower. Solo tabelle e colonne nuove.
- `server/servizi/archivio-file.ts`: file in `data/documenti` (o `LOGBOOK_DOCUMENTI_DIR`),
  20 MB, estensione + primi byte controllati, nome su disco casuale, pulizia dei file mai
  collegati all'avvio. `POST/GET/DELETE /api/file` (lettura: HR o chi ha caricato).
- `/api/attestati` (stato a oggi con `statoAttestato`), `/api/documenti-dipendente`,
  `/api/impostazioni` (+ `/skytower`, `/skytower/prova`, `/skytower/commesse`; il token non
  esce mai), `server/servizi/skytower.ts` (contratto della suite: X-Suite-Token,
  X-Suite-Email, X-Suite-App, POST /suite/commesse/{codice}/documenti). Dashboard HR:
  `attestatiDaRinnovare`.
- Interfaccia: `Schede` (ui.tsx), `CaricaFile`/`LinkFile` (File.tsx), scheda dipendente
  in cinque schede (Anagrafica, Contratto e costi, Account, Attestati, Documenti; le ultime
  tre dopo il primo salvataggio; `?scheda=`), pagina Impostazioni nel menu degli admin,
  riquadro e pannello "Attestati da rinnovare" in dashboard.

Verifiche:
- `npm test` 161/161 (18 nuovi in `documenti.test.ts`, con un finto SkyTower in ascolto).
- Migrazione applicata al DB demo all'avvio di produzione, dati intatti.
- Playwright su Edge: 9 verifiche (schede, attestato con file in scadenza, apertura del
  file, documento, dashboard → scheda Attestati, Impostazioni con errore "non
  raggiungibile"), con pulizia dei dati di prova a inizio e fine.

### Giorno 16 — Calendario: solo lunedì-venerdì, niente ore nel fine settimana e nei festivi (24/11/2026) ✅

Richiesta (arrivata durante il Giorno 15): "il calendario deve avere anche la possibilità di
selezionare solo la settimana lavorativa e nei giorni festivi, sabato e domenica non deve
poter essere possibile inserire nulla". Il resto della stessa richiesta (pannello a destra
con progetti e dipendenti filtrati, assegnazione dei dipendenti ai progetti) aspetta le
risposte alle domande del 24/11.

Fatto:
- `server/servizi/regole-ore.ts`: il contesto carica le festività del periodo; errore per
  sabato, domenica e festivi (con il nome della festa). Vale per giornata, fascia singola e
  import Excel; togliere ore già presenti resta possibile (giornata vuota).
- Calendario: interruttore **Lun–Ven** (mese e settimana, preferenza in localStorage);
  celle dei giorni non lavorativi senza ore non cliccabili, con il motivo nel suggerimento;
  l'editor in quei giorni permette solo di togliere le ore rimaste (`nonLavorativo`).
- Guida (immagine 25).

Verifiche: `npm test` 166/166 (5 nuovi in `giorni-lavorativi.test.ts`), typecheck e build
ok; Playwright su Edge 8/8 (sabato e domenica chiusi, Lun–Ven a cinque colonne e
ricordato, venerdì normale).

### Giorno 17 — Assegnazioni, pagina del progetto, documentazione di avanzamento (24/11/2026) ✅

Risposte dell'utente: 1a 2a 3a 4a; in più "l'inserimento progetto deve aprire una nuova
pagina in cui sono presenti anche le note e la documentazione del progetto" e "quando sono
presenti più soggetti dobbiamo poter filtrare tramite filtro a inserimento di caratteri".

Fatto:
- Schema: tabella `AssegnazioneProgetto` (progetto, dipendente, unica per coppia).
  Migrazione `20261124120000_assegnazioni` che assegna chi ha già ore (4a). Seed: ognuno
  ai suoi due progetti.
- `server/servizi/regole-ore.ts`: niente ore su progetti non assegnati (giornata, fascia,
  import, anche HR); tolleranza per le ore già presenti nel giorno.
- `server/rotte/progetti.ts`: `?assegnatiA=`, conteggio `assegnati`, GET/POST/DELETE
  `/:id/dipendenti`; il dipendente legge solo i progetti a cui è assegnato. Schema progetto
  con `descrizione` e `commessaSkytower`.
- `server/rotte/documentazione-progetto.ts`: `/api/documenti-progetto` (elenco, carica,
  revisione HR, elimina, invio a SkyTower) e `/api/note-progetto` (solo HR). Dashboard HR:
  `documentazioneDaVedere`.
- Interfaccia: `pagine/SchedaProgetto.tsx` (dati, assegnati, note, avanzamento,
  documentazione), `Progetti.tsx` apre la pagina e per il dipendente è "I miei progetti",
  `componenti/SceltaConRicerca.tsx` (scelta con ricerca a caratteri),
  `componenti/GraficoAvanzamento.tsx` (SVG fatto a mano, regole dataviz),
  `componenti/DocumentazioneProgetto.tsx`, `omonimi.ts` (nome + codice fiscale per gli
  omonimi); l'editor della giornata propone solo i progetti assegnati; dashboard con riquadro
  e pannello "Documentazione da vedere".
- Guida (immagini 26, 27, 28).

Verifiche: `npm test` 179/179 (13 nuovi in `progetti-giorno17.test.ts`, due test vecchi
spostati su progetti assegnati), typecheck e build ok; Playwright su Edge 21/21 (sezioni
della pagina, ricerca "ros" con codice fiscale, assegnazione, "I miei progetti",
documentazione con grafico, dashboard, risposta HR letta dal dipendente, telefono senza
scorrimento orizzontale). Corretto durante la prova: la tabella per i lettori di schermo
del grafico allargava la pagina sul telefono.

### Giorno 18 — Scheda dipendente in una pagina, omonimi, ricerca a caratteri, assenze in pagina (24/11/2026) ✅

Richieste del 24/11: "l'inserimento dei dati del dipendente tutte le aree devono essere nella
stessa pagina", "se ci sono omonimie il sistema distingue partendo dal codice fiscale",
"vale ugualmente per assenze e ferie", "filtrare tramite filtro a inserimento di caratteri".

Fatto:
- `pagine/SchedaDipendente.tsx` senza schede: modulo anagrafica/contratto/costi, poi
  account, stato, **progetti assegnati** (nuova sezione, stessa API del Giorno 17), attestati
  e documenti; collegamenti alle sezioni in cima; `?scheda=` scorre alla sezione; avviso
  degli omonimi con matricola e codice fiscale. Tolto il componente `Schede` da ui.tsx.
- `componenti/DocumentiDipendente.tsx`: modulo dell'attestato dentro la sezione (non più
  finestra), Esc lo chiude.
- `comune/omonimi.ts` (spostato da src/): usato in calendario, assenze, esporta, pagina
  del progetto e nella dashboard del server.
- `SceltaConRicerca` nei filtri dipendente/progetto del calendario e nella scelta del
  dipendente delle assenze; filtro a caratteri nelle liste di Esporta (oltre 6 voci).
- `pagine/SchedaAssenza.tsx` (/assenze/nuova, /assenze/:id) con le altre assenze del
  dipendente; `GET /api/assenze/:id`; elenco assenze che apre la pagina, ricerca anche per
  codice fiscale.
- Guida (immagini 06 e 22 rifatte, 29, 30, 31).

Verifiche: `npm test` 185/185 (4 in `comune/__tests__/omonimi.test.ts`, 2 in
`giorno18.test.ts`), typecheck e build ok; Playwright su Edge 23/23 (sezioni tutte
visibili, attestato senza finestra, progetto assegnato e tolto dalla scheda, `?scheda=`,
omonimo con CF, filtro "bian" nel calendario, assenza in pagina con le altre assenze,
ricerca per matricola, telefono senza scorrimento orizzontale).

### Giorno 19 — Giorni passati solo a HR, data di Logbook dal server (24/11/2026) ✅

Richieste del 24/11: "solo gli admin possono inserire elementi nelle giornate", precisata
subito dopo: "solo gli admin devono poter inserire i dati nelle giornate già passate
sincronizzando il calendario del pc con quello dell'app, per evitare che chiunque possa
inserire nei giorni passati lavorazioni che potrebbero non essere avvenute a scopo di
evitare pagamenti errati".

Fatto:
- `server/rotte/registrazioni.ts`: `soloOggiPerDipendente` → 403 per il dipendente su
  giornata, fascia nuova, modifica (anche spostando a oggi una fascia vecchia) e
  cancellazione di un giorno passato. I futuri restano 400 per tutti (regole-ore).
- `server/rotte/documentazione-progetto.ts`: il dipendente documenta solo con la data di oggi.
- `GET /api/oggi` (data e ora del server); `src/auth.tsx` la espone come `oggi`, si
  riallinea ogni 5 minuti e al ritorno sulla finestra; `Layout` mostra l'avviso giallo se
  il PC ha un'altra data.
- Calendario: "oggi" del server; i giorni passati per il dipendente (e i futuri per tutti)
  si aprono in sola lettura (`EditorGiornata` con `solaLettura`: niente Salva, campi spenti).
- Dashboard del dipendente: "Giorni passati senza ore" da segnalare a HR (via "Registra
  ore" sui giorni passati) e "Registra le ore di oggi".
- Documentazione di progetto: per il dipendente la data è fissa a oggi.
- Guida aggiornata (sezioni dipendente e HR).

Verifiche: `npm test` 191/191 (6 nuovi in `giorno19.test.ts`; nei test precedenti le
scritture nei giorni passati ora le fa l'admin), typecheck e build ok; Playwright su Edge
11/11 (giorno passato del dipendente in sola lettura, oggi scrivibile, 403 dal server, dashboard
senza "Registra ore" sul passato, HR scrive il passato, PC con data 10/11: avviso con le due
date e calendario sul 24/11 di Logbook). Guida: immagini 32 e 33.

### Giorno 20 — Ore e documentazione solo HR, segnalazioni con notifica all'accesso (24/11/2026) ✅

Risposte del 24/11: "1b 2 tutti i dati li inserisce hr 3 b 4 hr decide e interviene su
segnalazione ma il sistema notifica a hr quando accede".

Fatto:
- `server/rotte/registrazioni.ts`: scritture (giornata, fascia, modifica, cancellazione) con
  `richiediAdmin`; tolta la regola "solo oggi" del Giorno 19. La lettura resta al dipendente
  per le sue ore.
- `server/rotte/documentazione-progetto.ts`: carica ed elimina solo HR; il documento di HR
  nasce "visto".
- Segnalazioni: modello `Segnalazione` (migrazione `20261124140000_segnalazioni`),
  `comune/segnalazioni.ts`, `server/rotte/segnalazioni.ts` (elenco, conteggio, nuova,
  chiusura con risposta, ritiro), dashboard con `segnalazioni`.
- Interfaccia: `componenti/Segnalazioni.tsx` — `SegnalazioniGiorno` nella finestra della
  giornata (il dipendente segnala, HR chiude) e `Notifiche` (campanella nell'intestazione,
  finestra all'accesso); calendario sempre in sola lettura per il dipendente; dashboard con
  "Segnalazioni aperte" (HR) e "Le mie segnalazioni" (dipendente); pagina del progetto senza
  documentazione per il dipendente; `DocumentazioneProgetto` senza i rami del dipendente.
- `ui.tsx`: `Modale` disegnata in un portale su <body>: dentro l'intestazione sfocata
  (backdrop-filter) la finestra delle segnalazioni restava chiusa nell'intestazione.
- Guida riscritta per dipendenti e HR (immagini 12, 28, 32 rifatte, 34 nuova).

Verifiche: `npm test` 195/195 (4 in `giorno20.test.ts`, `giorno19.test.ts` riscritto per
la regola "solo HR"; nei test vecchi le scritture di ore le fa l'admin), typecheck e build
ok; Playwright su Edge 13/13 (giornata del dipendente in sola lettura anche oggi,
segnalazione inviata, progetto senza documentazione, finestra a HR all'accesso e non al
ricaricamento, campanella, chiusura con risposta letta dal dipendente).

### Giorno 21 — Menu laterale fermo (24/11/2026) ✅

Richiesta: "quando scrollo le pagine la barra di sinistra deve rimanere ferma e con tutte le
scelte ben visibili". `componenti/Layout.tsx`: da 768px il menu è sticky in alto e alto
quanto la finestra; le voci scorrono dentro il menu se lo schermo è basso. Sul telefono
resta il menu a scomparsa. Verifica Playwright su Edge 6/6 (1440×900, 1280×560 e
3440×1440: menu fermo in alto e «Impostazioni» visibile con la pagina scorsa in fondo).

### Giorno 22 — Allegato alle assenze (24/11/2026) ✅

Risposta 3b: allegato facoltativo alle assenze, mai certificati con diagnosi.

Fatto:
- Schema: `Assenza.fileId` (migrazione `20261124160000_allegato_assenze`, tabella ricreata
  da Prisma copiando le righe); `schemaAssenza` con `fileId`.
- `server/rotte/assenze.ts`: collega il file (`fileCollegabile`), lo sostituisce cancellando
  il vecchio, lo cancella con l'assenza; risposte con il file "pulito" (`vistaFile`).
- `server/rotte/file.ts`: il dipendente apre l'allegato della sua assenza anche se l'ha
  caricato HR; `archivio-file.ts`: un file di un'assenza conta come "usato" (niente riuso,
  niente pulizia degli orfani).
- Interfaccia: "Allegato" nella pagina dell'assenza con l'avviso per la malattia;
  graffetta nell'elenco. Guida aggiornata.

Verifiche: `npm test` 200/200 (5 in `giorno22.test.ts`), typecheck e build ok; migrazione
applicata al database demo all'avvio; Playwright su Edge 6/6 (avviso per la malattia,
richiesta con allegato, il dipendente apre il file, graffetta e allegato per HR, ritiro).
Guida: immagine 35.

### Giorno 23 — Verifica del codice e della sicurezza (24/11/2026) ✅

Richiesta: "una volta finito di implementare avvia una verifica per trovare le falle di
sicurezza e le parti di codice che non vengono chiamate e le librerie non in uso".

**Parte 1, codice e librerie** (commit `5d2cc3d`):
- `npm audit` non trova vulnerabilità, né nelle librerie di produzione né in quelle di sviluppo.
- knip 5 segnala come inutilizzata solo `@prisma/client`: è un falso allarme, perché la importa il client generato.
- Codice morto eliminato: `oreDecimali`, `InArrivo`, la rotta `/api/segnalazioni/conteggio` e quattro tipi.
- Duplicati unificati: la ricerca delle tabelle usa `corrisponde()`, poi il prefisso delle notifiche, le etichette e il link al giorno.
- Tolti 36 `export` inutili.

**Parte 2, sicurezza.** Una revisione indipendente in sola lettura ha trovato 14 punti, tutti ricontrollati sul codice.

Corretti:
- **Assenze fino al 9999.** Un dipendente poteva bloccare il server per secondi e rompere l'elenco di HR. Ora:
  - le date oltre il 31/12/2100 non sono valide (`isDataValida`);
  - i giorni lavorativi di un'assenza si contano senza ciclo (`contaGiorniLavorativi`).
- **Login.**
  - Il tentativo si conta prima di ogni `await`: prima, 500 richieste in parallelo valevano come una.
  - Il nome utente ha un massimo di 60 caratteri e il registro dei tentativi ha un tetto, per non riempire la memoria.
  - Per un utente inesistente si verifica una password finta, così il tempo di risposta è lo stesso.
  - Il cambio password ha lo stesso limite di 5 tentativi.
- **Cookie malformato.** Prima ogni chiamata dava 500, ora vale come "non collegato".
- **SkyTower.**
  - L'indirizzo non può contenere `?`, `#` o credenziali.
  - Se cambia il server, il token va reinserito.
  - URL composto con `URL` e `redirect: 'error'`.
  - Il token viene oscurato nei messaggi d'errore, tagliati a 200 caratteri.
  - Il link restituito da SkyTower si salva solo se è http(s).
- **Progetti.** Il dipendente vede solo quelli assegnati o con sue ore, senza commessa SkyTower e numero di assegnati.
- **File.**
  - Al massimo 20 file caricati e non ancora collegati per utente, controllati prima di leggere il corpo.
  - La pulizia degli orfani gira anche ogni 6 ore.
  - Il download usa `pipeline`: prima un errore di lettura faceva cadere il server.
- **Allegati delle assenze.** Solo PDF, .p7m e immagini (`ESTENSIONI_ALLEGATO_ASSENZA`): niente .doc/.xls con macro aperti da HR.
- **Limiti di quantità.**
  - Al massimo 20 segnalazioni aperte per dipendente.
  - La nota di HR sulle assenze ha un massimo di 500 caratteri.
- **Intestazioni.**
  - Su ogni risposta: `nosniff` e `Referrer-Policy`.
  - Sull'interfaccia: Content-Security-Policy con `frame-ancestors 'none'` e `X-Frame-Options: DENY`.

Non corretti, e perché:
- **Amministratore `admin` / `Admin2026!`.** Viene creato all'avvio se manca un admin e la password è scritta nel README. È una domanda aperta all'utente: obbligare il cambio al primo accesso, oppure esigere `LOGBOOK_ADMIN_PASSWORD`. Il database demo ha anche gli account di prova.
- **`trust proxy 'loopback'`.** Il limite dei tentativi si può aggirare solo dietro un proxy sullo stesso PC che inoltra `X-Forwarded-For` senza riscriverlo. Vale per Vite in sviluppo, raggiungibile solo in locale.
- **Cookie senza `Secure` su HTTP in rete.** È un tema di configurazione, da risolvere con HTTPS e `LOGBOOK_COOKIE_SECURE=1`.
- **Email di SkyTower.** Chi è admin di Logbook sceglie con quale utente SkyTower agire. È così per contratto della suite.

Verifiche:
- `npm test` 216/216, di cui 16 nuovi in `sicurezza-giorno23.test.ts`. Fra questi: 20 login in parallelo, di cui 5 rifiutati con 401 e 15 con 429, e un finto SkyTower che ripete il token o reindirizza.
- Typecheck ok.
- Nel database demo nessuna data oltre il 2100.
- Playwright su Edge 7/7: nessun blocco della CSP su 11 pagine (HR e dipendente), font caricati, Mario vede solo PRG-001 e PRG-003, e l'allegato delle assenze accetta solo PDF e immagini.

### Giorno 24 — Password provvisoria, rotte non usate, dipendenza dei test (24/11/2026) ✅

Risposte dell'utente alle domande del Giorno 23: "1a 2 tengo solo la cancellazione della
fascia oraria e le altre le tolgo inserendo la possibilità di usarla per HR 3a".

**1a, password provvisoria da cambiare al primo accesso.**
- `Utente.passwordDaCambiare`, aggiunto con la migrazione `20261124180000_password_da_cambiare`.
- Il segno viene messo:
  - quando HR crea un account o ne reimposta la password;
  - sull'amministratore creato all'avvio (`assicuraAdmin`);
  - a ogni avvio in produzione, sugli account che hanno ancora le password del README (`segnaPasswordPubblicate`, con admin e `USERNAME_DEMO`).
- Il codice sta in `server/auth/password-provvisorie.ts`.
- Finché il segno c'è, `richiediPasswordCambiata` (`server/middleware.ts`) risponde 403 a ogni API tranne `/api/auth`. L'interfaccia mostra solo `src/pagine/PasswordProvvisoria.tsx`, che usa il `ModuloPassword` estratto da `CambiaPassword.tsx`.
- La nuova password deve essere diversa da quella attuale.
- HR vede nella scheda se la password è ancora provvisoria.

**2, rotte mai chiamate dall'interfaccia.**
- Tolte:
  - `POST /api/registrazioni` e `PUT /api/registrazioni/:id`, con `schemaRegistrazione`, `primaSovrapposizione` e `messaggioSovrapposizione`;
  - `PUT /api/festivita/:id`;
  - `DELETE /api/file/:id`;
  - `GET /api/stato-dati`.
- Resta `DELETE /api/registrazioni/:id`, che ora è un pulsante per HR: nell'editor della giornata la ✕ di una fascia già salvata la elimina subito, dopo una conferma. Le altre righe e le modifiche in corso restano, e il calendario si aggiorna con `onModificato`.
- I test che usavano le rotte tolte ora passano dalla giornata intera.

**3a.** `better-sqlite3` è dichiarato tra le dipendenze di sviluppo (`^12.11.1`, la versione già installata), perché lo importa `server/__tests__/db-prova.ts`.

Verifiche:
- `npm test` 219/219, di cui 6 nuovi in `giorno24.test.ts`; typecheck ok.
- knip segnala solo il falso allarme di `@prisma/client`.
- Playwright su Edge 8/8, su una copia del database su un'altra porta, per non cambiare la password vera:
  - admin e mario vedono solo la pagina della password e le API rispondono 403;
  - con la stessa password il server rifiuta;
  - cambiata, Logbook si apre;
  - HR elimina 07:30-12:30 del 20/11 e resta 13:30-16:30.
- Avvio sulla copia: segnati admin e i 5 account di esempio.
- Guida aggiornata con le immagini 36 e 37; README aggiornato.

**Da sapere.** Sul Logbook dimostrativo, al prossimo accesso `admin` e gli account di esempio devono scegliere una password nuova.

**Domande aperte** (nuove richieste dello stesso messaggio):
- la matricola alfanumerica con riferimento al tipo di contratto;
- il tipo di mansione da scegliere da un elenco, con le mansioni nuove che restano disponibili.

### Giorno 25 — Estrazioni senza sabato e domenica (24/11/2026) ✅

Richiesta: "nelle estrazioni per la stampa deve sempre essere escluso sabato e domenica".
- `costruisciEstratto` (`comune/estratto-mese.ts`) restituisce solo i giorni da lunedì a venerdì. Vale per i due Excel mensili, l'anteprima e la stampa/PDF.
- La griglia "mese a calendario" ha cinque colonne (`GIORNI_GRIGLIA`, `settimaneDelMese`). In Excel anagrafica e riepilogo sono passati in G-H.
- Il report "calendario lavorato" non ha più righe di sabato e domenica.
- I totali restano calcolati su tutto il periodo: dal Giorno 16 nel fine settimana non si registrano ore.

Commit `5f72a70` e `27adc99` (guida, immagini 15 e 16 rifatte). Test 219/219. Playwright su Edge, a schermo e in stampa: griglia Lun-Ven e 22 righe in ottobre 2026.

### Giorno 26 — Matricola legata al contratto, mansioni da elenco (24/11/2026) ✅

Richiesta: "la matricola deve essere alfanumerica con riferimento al tipo di contratto per identificare prima il personale; deve essere possibile inserire il tipo di mansione e anche segnalarla come nuovo campo disponibile dopo l'inserimento". Risposte "tutti i suggeriti" (1a 2a 3a 4a).

**Matricola** (`comune/matricola.ts`):
- forma SIGLA-NUMERO: IND, DET, APP, SOM, COL, TIR, più un numero di almeno 4 cifre;
- il numero è unico fra tutti i dipendenti, qualunque sia la sigla;
- `schemaDipendente` accetta anche il solo numero ("7" diventa "IND-0007") e mette sempre la sigla del contratto;
- `GET /api/dipendenti/prossima-matricola` propone il prossimo numero libero;
- nella scheda, cambiando il contratto cambia subito la sigla;
- l'import delle ore riconosce il dipendente dal numero: valgono anche "0004" e "DET-0004" per chi ora è IND-0004.

**Mansioni**:
- nuova tabella `Mansione`;
- `GET /api/dipendenti/mansioni`;
- nella scheda la mansione si sceglie da un `datalist` con ricerca; per una mansione nuova compare l'avviso e al salvataggio entra nell'elenco;
- una mansione già presente scritta con altre maiuscole prende la grafia dell'elenco.

**Migrazione `20261124200000_matricola_contratto_mansioni`**:
- crea `Mansione` e la riempie con le mansioni già presenti, senza doppioni per maiuscole;
- converte le matricole solo numeriche nella forma nuova;
- salta quelle non numeriche e quelle che darebbero un numero doppio.

Seed: IND-0001, IND-0002, IND-0003, DET-0004, IND-0005 e l'elenco delle mansioni.

Verifiche:
- `npm test` 228/228, di cui 9 nuovi in `giorno26.test.ts`; fra questi c'è la migrazione eseguita sul database di prova;
- typecheck ok;
- Playwright su Edge, su una copia del database:
  - matricole convertite (Ferrari DET-0004);
  - proposta IND-0006, che diventa DET-0006 cambiando contratto;
  - elenco delle mansioni e avviso per "Gruista".
- Guida: immagine 38.

### Giorno 27 — Pannello a destra del calendario: più giorni e più dipendenti insieme (24/11/2026) ✅

Risposta 1a del 24/11: "clic su un giorno, oppure su più giorni tenendo premuto Ctrl o Maiusc; nel pannello a destra scegli progetto, dipendenti e orari, che vengono inseriti su tutti i giorni scelti". Le ore le inserisce solo HR (Giorno 20).

**Server**
- `POST /api/registrazioni/blocco`, solo HR, con `schemaBlocco` in `comune/registrazioni.ts`: progetto, da 1 a 200 dipendenti, da 1 a 62 giorni, da 1 a 6 fasce che non si sovrappongono fra loro, e una nota.
- Per ogni dipendente e ogni giorno si controllano le regole della giornata (`erroriRegole`): assegnazione, giorni futuri, festivi, ferie e malattia. Si controllano anche la sovrapposizione con le ore già registrate e il massimo del progetto.
- Tutto o niente: con anche un solo problema la risposta è 400, con `problemi` (chi, quale giorno, perché) e nessuna riga inserita. Altrimenti le fasce si aggiungono a quelle esistenti, in una transazione.

**Interfaccia**
- Calendario, solo per HR: clic sceglie un giorno, Ctrl+clic ne aggiunge o toglie uno, Maiusc+clic sceglie l'intervallo (solo i giorni che ricevono ore). Le celle scelte sono evidenziate.
- `src/componenti/PannelloGiorni.tsx`: affiancato da 1280px, sotto il calendario sugli schermi più stretti. Contiene:
  - i giorni scelti, con i giorni esclusi (futuri, non lavorativi) indicati;
  - progetto con ricerca, dipendenti assegnati e attivi (Tutti, Nessuno, filtro), fasce, nota e il conto delle ore;
  - l'elenco dei problemi del server;
  - con un solo giorno, "Ore del giorno" con "Apri" verso l'editor della giornata.
- Il pannello sostituisce la vecchia finestra "riepilogo del giorno". Il collegamento `?giorno=` della dashboard apre ancora l'editor.
- `ErroreApi` porta anche il corpo della risposta (`dati`).

**Verifiche**
- `npm test` 233/233, di cui 5 nuovi in `giorno27.test.ts`: inserimento, tutto o niente con tre motivi diversi, assegnazione, massimo del progetto, forma e 403 per il dipendente. Typecheck ok.
- Playwright su Edge 10/10, su una copia del database:
  - clic, Ctrl+clic e Maiusc+clic;
  - giorno futuro escluso;
  - inserimento di PRG-003 08:00-12:00 per Mario, visibile subito nella cella;
  - doppione rifiutato con il motivo;
  - "Apri" verso l'editor.
- Guida: immagine 39.

### Giorno 28 — Documentazione del giorno nella finestra delle ore (24/11/2026) ✅

Risposta 3c del 24/11 (allegati e nota nella finestra delle ore, "che finiscono anche nella documentazione del progetto della fascia"). Dal Giorno 20 la inserisce solo HR.
- `GET /api/documenti-progetto?data=` restituisce la documentazione di un giorno.
- `src/componenti/DocumentazioneGiorno.tsx`, nell'editor della giornata per chi può scrivere:
  - elenco della documentazione del giorno per i progetti delle fasce, con file ed "Elimina";
  - "+ Aggiungi documentazione": progetto (solo se nel giorno ce n'è più d'uno), titolo proposto, avanzamento facoltativo, nota e file;
  - si salva come documentazione del progetto con origine GIORNATA, e nella pagina del progetto compare "dalla giornata".
- La documentazione va sul progetto SALVATO della fascia (`progettoSalvato` in `EditorGiornata`), non su quello appena cambiato nel menu e non ancora salvato. È un difetto trovato dalla prova dal vivo e corretto.

Verifiche:
- `npm test` 235/235, di cui 2 nuovi in `giorno28.test.ts`: filtro per giorno, origine, file, il dipendente non vede né crea. Typecheck ok.
- Playwright su Edge 6/6, su una copia del database: titolo proposto, salvataggio con file, progetto salvato anche dopo un cambio non salvato, "dalla giornata" nella pagina del progetto.
- Guida: immagine 40.

### Giorno 29 — Grafici dell'avanzamento in dashboard (24/11/2026) ✅

Dal piano: "grafici di avanzamento in dashboard" (risposte del 24/11 sulla documentazione dei progetti, 2c).
- `GET /api/dashboard`, solo HR: `avanzamentoProgetti`. Per ogni progetto attivo o sospeso dà le percentuali dichiarate nella documentazione, in ordine di data, un punto per giorno (vale l'ultimo caricato). Al dipendente arriva vuoto.
- `src/componenti/AvanzamentoProgetti.tsx`, riquadro "Avanzamento dei progetti" in dashboard. Una riga per progetto, cliccabile verso la pagina del progetto, con:
  - un grafico a linea piccolo con asse 0-100% uguale per tutti, nel colore del progetto e con l'ultimo punto marcato;
  - un suggerimento su ogni punto e una descrizione per i lettori di schermo;
  - l'ultima percentuale con barra 0-100 e la data;
  - per i progetti senza dati, "nessun avanzamento dichiarato".
- SVG fatto a mano, regole della skill dataviz: una serie per riga senza legenda, testi nei colori del testo.

Verifiche:
- `npm test` 237/237, di cui 2 nuovi in `giorno29.test.ts`: ordine, un punto per giorno, documenti senza percentuale esclusi, progetti chiusi esclusi, niente per il dipendente. Typecheck ok.
- Playwright su Edge 5/5, su una copia del database con dichiarazioni di prova poi tolte. La prova ha portato a spostare la data sotto la percentuale, perché a riquadro stretto andava a capo.
- Guida: immagine 41.

### Giorno 30 — Un solo database, festività nel database nuovo (25/11/2026) ✅

Prima richiesta: "quello d'esempio tienilo solo per fare vedere come si visualizzano i dati e creane uno vuoto per quando andrà in produzione". Fatto con due database separati (commit 751bbd5, 45e1a0c, dad2fa9):
- copia dimostrativa in `data/demo`, porta 5211, `avvia-demo.bat`;
- fascia "Copia dimostrativa" nell'interfaccia.

Subito dopo l'utente ha cambiato idea: "il programma deve potersi popolare con i dati per farmi capire come sta funzionando, all'occorrenza devo poter cancellare tutto. Quindi avere 2 copie distinte non serve a nulla". Le tre modifiche sono state tolte con un revert. Il database con i dati di esempio è tornato a essere l'unico (`data/logbook.db`); quello vuoto è stato messo da parte fuori dal progetto.

Resta, perché serve comunque:
- `server/servizi/festivita.ts`, `aggiungiFestivitaNazionali`, usata dal pulsante di HR e da `prepara-db`;
- quando il database parte vuoto e senza festività, `prepara-db` carica quelle nazionali dell'anno in corso e del successivo. Senza, il calendario e il conteggio delle ferie tratterebbero i festivi come giorni lavorativi.

Verifiche: `npm test` 238/238, di cui 1 nuovo in `giorno30.test.ts` (festività aggiunte una volta sola, quelle di HR non toccate). Typecheck ok.

Prossimo, con domande aperte all'utente:
- comando riservato al proprietario per caricare i dati di esempio;
- comando per cancellare tutti i dati, con codice inviato via email;
- Logbook avviabile dentro e fuori dalla suite.

### Giorno 31 — Dati di esempio e "Cancella tutti i dati" con codice via email (25/11/2026) ✅

Richiesta: "il programma deve potersi popolare con i dati per farmi capire come sta funzionando, all'occorrenza devo poter cancellare tutto … un comando … usabile solo da me … invio di un codice via mail".

Risposte dell'utente:
- 1b: il codice va a un suo indirizzo, scritto solo nel `.env`;
- 2a: lo spedisce la casella aziendale, la password la scrive lui nel `.env`;
- 3a: restano il suo account, il collegamento a SkyTower e le festività nazionali;
- 4b: Logbook deve partire dentro e fuori dalla suite.

Cosa è stato fatto:
- **Proprietario** = account di `LOGBOOK_PROPRIETARIO` nel `.env`, amministratore e attivo. Logbook non lo chiede al Portale, perché deve funzionare anche fuori dalla suite. Non si cambia dall'interfaccia. Il codice va a `LOGBOOK_PROPRIETARIO_EMAIL`.
- **`server/rotte/proprietario.ts`**, rotte sotto `/api/proprietario`:
  - `GET /stato`: agli altri risponde solo `{ proprietario: false }`;
  - `POST /dati-esempio`: solo con Logbook vuoto; account di esempio con password provvisoria;
  - `POST /cancellazione/codice`;
  - `POST /cancellazione` con `{ codice, conferma: "CANCELLA" }`, poi un'email di avviso a cose fatte.
- **`server/servizi/codice-conferma.ts`**: 6 cifre da `crypto.randomInt`. In memoria resta solo l'impronta SHA-256, confrontata a tempo costante. Valido 10 minuti, una volta sola, 5 tentativi, al massimo 5 codici all'ora.
- **`server/servizi/cancella-dati.ts`**: una sola transazione nell'ordine dei vincoli. Poi i file sul disco, solo quelli elencati nel database, e le festività nazionali dell'anno in corso e del successivo.
- **`server/servizi/email.ts`**: `nodemailer` 10.4.1 (nuova dipendenza, con versione fissa), variabili `LOGBOOK_SMTP_*`. Con starttls la cifratura è obbligatoria. Senza server di posta non c'è una strada di riserva: la cancellazione resta spenta.
- **`prisma/seed.ts`**: usa l'amministratore che c'è già e aggiunge solo festività e mansioni mancanti.
- **Interfaccia**: `src/componenti/DatiProgramma.tsx`, riquadro "Dati del programma" in Impostazioni, solo per il proprietario.
- **`.env`** locale creato (non nel repository): proprietario `admin`, indirizzo del codice, campi del server di posta da completare.

Verifiche:
- `npm test` 249/249, di cui 11 nuovi in `giorno31.test.ts`:
  - solo il proprietario: un altro amministratore e un dipendente ricevono 403;
  - senza server di posta il codice non si chiede;
  - codice sbagliato, scaduto, esaurito, usato due volte; limite di 5 all'ora;
  - cosa resta e cosa va via, file sul disco compresi;
  - dati di esempio dopo la cancellazione.
- Typecheck ok.
- Playwright su Edge 8/8, su una copia del database con un finto server di posta locale: l'email passa davvero da `nodemailer`.
- Guida: immagini 42 e 43.

### Giorno 32 — Logbook dentro e fuori dalla suite (25/11/2026) ✅

Richiesta: "mi serve che il programma possa funzionare fuori dalla suite e quindi si deve poter avviare sia dentro che fuori". Risposta 4b: oltre alla suite, un installatore solo per Logbook.

Cosa è stato fatto:
- **Fuori dalla suite**: `installa-logbook.py`, compilato in `InstallaLogbook.exe` (PyInstaller 6.22.3 in un ambiente separato, niente installato nel sistema; l'exe è in `.gitignore`). Passi:
  - controlla Node.js 20.19+, ma non lo installa;
  - `npm ci`;
  - crea il `.env` con `LOGBOOK_PROPRIETARIO=admin` e chiede email del proprietario e accesso dalla rete;
  - `npm run prestart`: database vuoto con admin e festività, interfaccia compilata;
  - icona "Logbook" sul desktop verso `avvia.bat`.
  - Opzioni: `--si`, `--senza-collegamento`, `--dry-run`.
- **Dentro la suite**:
  - `installa-suite.py` (radice del repository): il `.env` di Logbook nasce con `LOGBOOK_PROPRIETARIO=admin`;
  - `InstallaSuite.exe` ricompilato nella radice della suite; il vecchio (9/11) è in `Documents\suite cosedil\_backup-installer\InstallaSuite-20261109.exe`;
  - la card Logbook del Portale c'era già.
- **Copia `Documents\suite cosedil`**: Logbook NON è stato copiato lì. La suite vera gira dal repository: il Portale parte da `Programmi-pronti-\portale\avvia.bat` e da quella copia prende solo i dati, con `PORTALE_DATA_DIR`. Il codice del Portale in quella copia è di settembre. Una seconda cartella Logbook avrebbe avuto un secondo database. Risposta dell'utente 3a: la copia resta com'è.

Verifiche:
- Fuori dalla suite: copia di Logbook in una cartella vuota (senza `node_modules`, `data`, `.env`), poi `InstallaLogbook.exe --si --senza-collegamento`, in 1 minuto e mezzo. Server avviato su una porta di prova: interfaccia servita, `admin`/`Admin2026!` entra con la password da cambiare.
  - Nota di metodo: in PowerShell in background `Set-Location` non vale. La prima prova era partita dal repository e aveva fallito per questo, non per l'installatore; rifatta con bash.
- Dentro la suite: Logbook avviato come fa il Portale (`wscript avvia.vbs` con `PORTALE_APRE_BROWSER=1` e `HOST`); risponde in 5 secondi.
- `InstallaSuite.exe --dry-run --app logbook` ok; controllata la riga `LOGBOOK_PROPRIETARIO` del `.env`.

### Giorno 33 — Seconda verifica di sicurezza (25/11/2026) ✅

Richiesta: "dobbiamo lavorare sulla sicurezza. Scandaglia tutta l'app e verifica se ci sono dei problemi e chiudili".

Cosa è stato guardato:
- librerie: `npm audit`, 0 vulnerabilità;
- tutte le rotte di `server/rotte` con i loro controlli di accesso (chi non è HR vede solo i propri dati, costi e commessa SkyTower nascosti);
- accesso, sessioni, password, protezione CSRF, gestore degli errori;
- file caricati e scaricati;
- il codice nuovo dei Giorni 24-32 (proprietario, codice via email, cancellazione, inserimento a blocchi, installatori);
- interfaccia: nessun HTML inserito a mano, collegamenti esterni solo http(s);
- repository: nessun segreto versionato (`.env` e database sono in `.gitignore`).

Problemi trovati e chiusi:
- **Login senza limite per indirizzo** (`server/rotte/auth.ts`). Il limite era per coppia indirizzo+utente: si poteva provare la stessa password su tanti nomi, o tenere occupato il server cambiando nome a ogni richiesta (ogni verifica costa 16 MB). Ora 30 tentativi falliti in 15 minuti fermano l'indirizzo; i login riusciti non contano.
- **Cookie di sessione in chiaro dietro HTTPS se si dimenticava `LOGBOOK_COOKIE_SECURE`** (`server/auth/sessioni.ts`). Ora è Secure da solo quando la richiesta arriva in HTTPS. In HTTPS si manda anche `Strict-Transport-Security` (`server/app.ts`).
- **Risposte delle API conservabili da browser e proxy** (`server/app.ts`): ora `Cache-Control: no-store` su tutte le API.
- **Account del proprietario modificabile da un altro amministratore** se collegato a una scheda dipendente (`server/rotte/dipendenti.ts`, `proteggiProprietario`): reimpostare la password o disattivarlo ora risponde 403. Il nome del proprietario nel `.env` si legge in minuscolo, come gli username.

Lasciati come sono, con il motivo:
- `Admin2026!` su un'installazione nuova: provvisoria e da cambiare al primo accesso, ma fino ad allora chi è in rete può entrare per primo. Su un PC nuovo conviene scrivere `LOGBOOK_ADMIN_PASSWORD` nel `.env` prima del primo avvio.
- La password della casella di posta sta in chiaro in `Logbook\.env`: il file è fuori dal repository e lo legge solo chi accede a questo PC. Aruba non offre una password separata per le applicazioni.
- Sulla rete locale senza il proxy HTTPS della suite il traffico è in chiaro, come per gli altri programmi della suite.

Verifiche: `npm test` 252/252, di cui 3 nuovi in `giorno33.test.ts` (blocco dell'indirizzo, cookie Secure e HSTS in HTTPS e non in HTTP, niente cache, proprietario protetto). Typecheck ok.

### Giorno 34 — Rafforzamento della sicurezza (25/11/2026) ✅

Richiesta: "implementa tutto e come credenziali admin fai in modo che durante l'installazione venga creato il primo admin con le credenziali inserite e poi solo lui possa dare quel ruolo. Parti dal primo punto e crea il db utilizzando sql. Le password dopo 10 tentativi fai aspettare 5 minuti e dopo sali a 10 e così via. Registro attività deve essere visibile nella barra sinistra solo ad admin. Sessioni solo 15 minuti se l'utente non sta facendo nulla".

Interpretazione di "crea il db utilizzando sql": la copia di sicurezza del database è creata con il comando SQL `VACUUM INTO`. Segnalato all'utente perché la corregga se intendeva altro.

Cosa è stato fatto:
- **Copie di sicurezza** (`server/servizi/backup.ts`): `VACUUM INTO` una volta al giorno (all'avvio e ogni ora, `server/index.ts`), file caricati copiati accanto, 30 giorni; cartella `LOGBOOK_BACKUP_DIR` o `data/backup`. Una copia `prima-cancellazione-…` parte prima di "Cancella tutti i dati": se non riesce non si cancella niente. Copia a mano dal riquadro del proprietario.
- **Blocco progressivo** (`server/rotte/auth.ts`): 10 password sbagliate per coppia indirizzo+utente, poi 5 minuti, 10, 20… fino a 24 ore; vale anche per il cambio password. Resta il limite di 30 per indirizzo.
- **Sessioni a 15 minuti** (`server/auth/sessioni.ts`, `src/api.ts`, `src/auth.tsx`): `Sessione.ultimoUsoIl` si aggiorna solo con le richieste che portano `X-Logbook-Attivo: 1`, aggiunta dall'interfaccia se l'utente ha mosso mouse o tastiera nell'ultimo minuto. Le chiamate automatiche non tengono aperta la sessione. La pagina di accesso spiega la chiusura.
- **Codice via email per gli amministratori**: da un PC non fidato, dopo la password serve il codice (`POST /api/auth/codice`); PC fidato 30 giorni (tabella `DispositivoFidato`), dimenticato al cambio o al reset della password. Solo con posta configurata e indirizzo noto; `LOGBOOK_CODICE_ACCESSO=0` lo spegne.
- **Primo amministratore** (`server/auth/password-provvisorie.ts`, `scripts/prepara-db.ts`, i due installatori): credenziali chieste all'installazione e passate solo al comando che crea il database; è il proprietario (`LOGBOOK_PROPRIETARIO` nel `.env`). Senza, `admin` con password casuale mostrata una volta. Via `Admin2026!` dalle installazioni vere.
- **Ruolo di amministratore** (`server/rotte/proprietario.ts`, `src/componenti/AccountAmministratori.tsx`): solo il proprietario lo dà e lo toglie.
- **Password**: 12 caratteri per gli amministratori, rifiutate le più comuni.
- **Registro attività** (`server/servizi/registro.ts`, `src/pagine/Registro.tsx`): tabella `RegistroAttivita`, voce del menu solo per gli amministratori, 400 giorni. "Cancella tutti i dati" non lo cancella.
- Migrazione SQL `20261125120000_registro_dispositivi_inattivita`.

Verifiche:
- `npm test` 260/260, di cui 8 nuovi in `giorno34.test.ts`; aggiornati i test dei vecchi limiti. Typecheck ok.
- Playwright su Edge 10/10 su una copia del database con finto server di posta: accesso in due passi, codice sbagliato rifiutato, PC fidato, registro, ruolo dato e tolto, copia a mano.
- Installatori: controllo sintattico e prova a secco. La domanda delle credenziali è interattiva e va provata a mano su un PC nuovo.
- Guida: immagini 44, 45, 46.

### Giorno 35 — Logbook su Vercel (25/11/2026) ✅

Richiesta: "il programma verrà caricato su Vercel per il momento", confermato dopo l'avviso che serviva cambiare struttura (risposta 1b: Vercel con database esterno; 2b: accesso da fuori per HR e dipendenti). Scadenza: il giorno dopo.

Scelta di fondo: **uno schema, due database**. In locale e nella suite resta SQLite con tutti i test; su Vercel PostgreSQL. `scripts/schema-postgres.mjs` copia `prisma/schema.prisma` cambiando solo il provider (`prisma/postgres/schema.prisma`, generato e non versionato); `prisma.config.ts` e `server/db.ts` scelgono dal `DATABASE_URL` (`suPostgres()` in `server/database-url.ts`).

Cosa è stato fatto:
- **Database**: `server/db.ts` usa l'adapter `pg` con PostgreSQL (nuove dipendenze `@prisma/adapter-pg` 7.10.1, `pg` 8.23.1). Su PostgreSQL la struttura si allinea con `prisma db push` (`scripts/prepara-db.ts`).
- **Niente memoria che dura**: tre tabelle nuove (migrazione SQLite `20261125150000_stato_per_vercel`).
  - `StatoTemporaneo` (`servizi/stato-temporaneo.ts`): codici via email e accessi in attesa del codice, ora sempre nel database anche in locale;
  - `TentativoAccesso` (`servizi/limitatore.ts`): blocco progressivo con incremento in un'operazione sola; in locale resta la versione in memoria;
  - `ContenutoFile` (`servizi/archivio-file.ts`): contenuto dei file caricati, massimo 4 MB (limite delle richieste su Vercel).
- **Funzione Vercel**: `server/vercel-funzione.ts` esporta l'app Express; `server/vercel.ts` con `tieniVivo` (waitUntil di `@vercel/functions` 3.11.0) per registro ed email scritti a risposta già inviata; pulizia periodica alla prima richiesta di ogni processo.
- **Build**: `scripts/vercel-build.mjs` produce `.vercel/output` (Build Output API v3): interfaccia statica, server in un file con esbuild, instradamento e intestazioni di sicurezza; `vercel.json` con regione `fra1`. `scripts/vercel-prova.mjs` lo serve in locale.
- **Dettagli**: data di oggi nel fuso italiano (`oggiItalia`, su Vercel l'orologio è UTC); `trust proxy` adatto a Vercel; su PostgreSQL niente copia locale (la fa il servizio del database) e il riquadro del proprietario lo dice.
- `docs/vercel.md`: passi di pubblicazione, variabili, limiti.

Verifiche:
- `npm test` 264/264 su SQLite, di cui 4 nuovi in `giorno35.test.ts` (file nel database, blocco su database anche in parallelo, stato a scadenza, fuso italiano). Typecheck ok.
- Prova completa del percorso Vercel in una cartella pulita, contro un PostgreSQL incorporato (PGlite, perché Docker su questo PC non partiva): `npm ci`, `vercel-build` (tabelle, amministratore, festività), poi il pacchetto servito da `vercel-prova`. 14 verifiche su 14 utili: accesso, sessione, dati di esempio (341 fasce), dashboard, calendario, esportazione Excel, file nel database, limite di 4 MB, registro, blocco dopo 10 errori, uscita.
- NON provato: la pubblicazione vera su Vercel (serve l'account dell'utente) e l'invio email da lì.

### Giorno 36 — Avvisi via email (26/11/2026) ✅

Richiesta: dopo l'elenco di 11 funzioni consigliate, "implementa tutto partendo dal primo punto". Questo è il punto 1.

Cosa è stato fatto:
- `server/servizi/avvisi.ts` (`creaAvvisi`): `nuovaRichiesta` (a HR), `esitoRichiesta` (al dipendente), `giornaliero(oggi)` (ore mancanti una volta alla settimana sugli ultimi 14 giorni; attestati a 30 e 7 giorni e alla scadenza), `prova`. Mai un errore verso chi chiama: un avviso non partito non blocca il lavoro.
- "Già mandato": righe `avviso:…` in `StatoTemporaneo` create con una insert sulla chiave unica, così due processi insieme non spediscono due volte. Nessuna migrazione nuova.
- Scelte in `Impostazione` (`avvisi.*`): indirizzi di HR (vuoto = email del proprietario) e quattro interruttori, tutti accesi finché nessuno li tocca. API `PUT /api/impostazioni/avvisi`, `POST /api/impostazioni/avvisi/prova`; riquadro `src/componenti/AvvisiEmail.tsx`.
- Agganci: `server/rotte/assenze.ts` (richiesta del dipendente e decisione di HR, a risposta inviata con `tieniVivo`).
- Pianificazione: ogni ora dopo le 7 in `server/index.ts`; su Vercel cron `0 6 * * *` su `/api/cron/avvisi` (scritto da `scripts/vercel-build.mjs`, protetto da `CRON_SECRET`) più la riserva nella manutenzione di `server/vercel-funzione.ts`.
- `server/servizi/email.ts`: `invioDaAmbiente` salta gli indirizzi dei dati di esempio (`@esempio.it`).

Verifiche:
- `npm test` 271/271, di cui 6 nuovi in `avvisi.test.ts` (posta finta): destinatari e testi, interruttori, indirizzo non valido, una volta al giorno anche con due chiamate insieme, soglie degli attestati, cron con e senza segreto. Typecheck ok.
- Prova dal vivo sulla copia senza posta (`scratchpad/giorno36.mjs`, 7 su 7): riquadro, salvataggio, messaggio d'errore, telefono. Immagine 47 della guida.
- NON provato dal vivo: l'arrivo vero di un avviso in una casella (in locale e su Vercel la posta è quella vera: lo prova l'utente con "Invia email di prova").

### Giorno 37 — Chiusura del mese (26/11/2026) ✅

Punto 2 della richiesta "implementa tutto partendo dal primo punto".

Cosa è stato fatto:
- Modello `MeseChiuso` (mese "AAAA-MM", chiusoIl, chiusoDa come testo) e migrazione SQLite `20261126090000_mese_chiuso`; su PostgreSQL arriva con `prisma db push` alla build.
- `server/servizi/mesi-chiusi.ts`: `controllaMesiAperti` / `controllaPeriodoAperto` (409 con il nome del mese) e `rotteMesiChiusi` (`GET /`, `GET /:mese/controllo`, `POST /`, `DELETE /:mese`). Si chiude solo un mese finito e senza richieste di assenza in attesa; i giorni senza ore sono un avviso.
- Controllo aggiunto in `rotte/registrazioni.ts` (giornata, blocco, cancellazione), `rotte/importa.ts` (conferma), `rotte/assenze.ts` (richiesta, modifica su periodo vecchio e nuovo, decisione, cancellazione), `rotte/festivita.ts` (aggiunta, cancellazione). "Carica festività nazionali" non è bloccato: aggiunge solo quelle mancanti.
- `servizi/cancella-dati.ts` toglie anche le chiusure; `servizi/registro.ts` con le etichette "Mese chiuso" / "Mese riaperto".
- Interfaccia: `src/componenti/ChiusuraMese.tsx` dentro `EstrattiMensili.tsx` (stato, finestra con i controlli, riapertura); lucchetto "Mese chiuso" in `src/pagine/Calendario.tsx`; icona `lucchetto`.

Verifiche:
- `npm test` 274/274, di cui 3 nuovi in `mesi-chiusi.test.ts` (chi può chiudere, mese non finito, richieste in attesa, ogni scrittura rifiutata nel mese chiuso, mese dopo libero, riapertura, cancellazione dati). Typecheck ok.
- Prova dal vivo sulla copia (`scratchpad/giorno37.mjs`, 8 su 8): chiusura di ottobre 2026 dalla finestra, novembre non chiudibile, lucchetto nel calendario, cancellazione di un'ora rifiutata con il messaggio, riapertura, telefono. Immagini 48 e 49 della guida.

### Giorno 38 — Saldo ferie e permessi (26/11/2026) ✅

Punto 3 della richiesta "implementa tutto partendo dal primo punto". Alla domanda "quanto matura ogni dipendente" l'utente non aveva ancora risposto: fatta la strada che non inventa numeri (quota scritta da HR per ogni dipendente, vuota di partenza), che copre anche il caso "uguale per tutti".

Cosa è stato fatto:
- Modello `QuotaAssenze` (uno per dipendente: giorni di ferie e ore di permesso all'anno, `contaDal`, residui di partenza) e migrazione SQLite `20261126110000_quota_assenze`; su PostgreSQL con `prisma db push`.
- `comune/saldi.ts`: `mesiMaturati` (un mese conta se coperto almeno 15 giorni) e `calcolaSaldo` (di partenza, maturato, goduto, residuo, programmato, in attesa, disponibile). Il saldo non si salva: si ricalcola dalle assenze.
- `server/rotte/saldi.ts` su `/api/saldi`: GET (HR tutti gli attivi, dipendente solo il suo), PUT e DELETE della quota (HR). `cancella-dati.ts` toglie anche le quote; etichette nel registro attività.
- Interfaccia: `src/componenti/SaldiAssenze.tsx` in cima a `src/pagine/Assenze.tsx` (tessere per il dipendente, riquadro richiudibile e modulo "Quota" per HR).

Verifiche:
- `npm test` con 4 test nuovi in `saldi.test.ts`: mesi che maturano (soglia dei 15 giorni, cavallo d'anno), conto completo con ferie a cavallo di oggi e di una festività, assunto dopo e cessato, API (permessi, validazione, richiesta nuova che entra "in attesa", quota tolta). Typecheck ok.
- Prova dal vivo sulla copia (`scratchpad/giorno38.mjs`, 7 su 7): quota di Rossi Mario dal modulo, saldo 21,5 giorni = 2,5 + 22 − 3, tessere del dipendente da telefono. Immagini 50, 51, 52 della guida.
- Regola da confermare con l'utente: la soglia dei 15 giorni per far maturare un mese è la prassi usuale delle buste paga, non una scelta dichiarata dall'utente.

### Giorno 39 — Logbook sulla schermata del telefono (26/11/2026) ✅

Punto 5 della richiesta "implementa tutto partendo dal primo punto" (il punto 4, timbratura, aspetta una decisione dell'utente).

- `public/logbook.webmanifest` (nome, colori, `display: standalone`, icone 192 e 512 anche "maskable"), `public/icona-192.png`, `icona-512.png`, `icona-180.png` create dal logo chiaro della suite su fondo blu Cosedil; richiami in `index.html` (manifest, apple-touch-icon, meta per iPhone).
- Nessun service worker: Logbook non lavora senza connessione, e i browser attuali non lo chiedono più per proporre l'installazione.
- Verifiche: `installabile.test.ts` (manifest valido, misure vere dei PNG, richiami nella pagina); prova nel browser (`scratchpad/giorno39.mjs`, 7 su 7): manifest letto senza errori, nessun ostacolo all'installazione, icone servite, nessun errore di sicurezza in console. NON provato su un telefono vero.

### Giorno 40 — Password dimenticata (26/11/2026) ✅

Punto 10 della richiesta "implementa tutto partendo dal primo punto" (fatto prima dei punti 4, 6, 7, 8, che aspettano risposte dell'utente).

- `server/rotte/auth.ts`: `POST /api/auth/dimenticata` (codice a 6 cifre all'email dell'account, risposta identica in ogni caso, invio a risposta già partita) e `POST /api/auth/reimposta` (codice + password nuova; la password si controlla prima del codice, così una password debole non lo consuma). Codici con scopo `reimposta` in `StatoTemporaneo`, nessuna migrazione.
- Dopo il cambio: password non più provvisoria, sessioni e PC fidati dimenticati, blocco del login azzerato; nessuna sessione aperta (si rientra dal login, gli amministratori ripassano dal codice di accesso).
- Interfaccia: `src/componenti/PasswordDimenticata.tsx` e collegamento "Password dimenticata?" in `src/pagine/Login.tsx`.
- Verifiche: `password-dimenticata.test.ts` (4 test: stessa risposta per account esistente, inesistente e senza email; codice sbagliato, di un altro account, già usato; password debole; sessioni chiuse; 12 caratteri per gli amministratori; 5 codici all'ora; senza posta). Prova dal vivo sulla copia con finta posta (`scratchpad/giorno40.mjs`, 7 su 7). Immagine 53 della guida.

### Giorno 41 — Costo della manodopera per commessa (26/11/2026) ✅

Punto 9 della richiesta "implementa tutto partendo dal primo punto".

- `Progetto.preventivoManodoperaCent` e `preventivoOre` (migrazione SQLite `20261126140000_preventivo_manodopera`; PostgreSQL con `prisma db push`).
- `server/rotte/costi-progetti.ts` su `/api/costi-progetti`, solo amministratori: elenco di tutti i progetti, dettaglio per dipendente e per mese, `PUT /:id/preventivo`. Chi non ha il costo orario è contato nelle ore e segnalato (`senzaCosto`).
- `server/rotte/progetti.ts`: i preventivi sono tolti dalle risposte ai dipendenti (elenco e scheda), come già la commessa SkyTower.
- Interfaccia: `src/componenti/CostoManodopera.tsx` nella scheda del progetto (totali, barre di consumo, modulo del preventivo, due tabelle).
- Limite dichiarato: si usa il costo orario attuale anche per le ore passate (non c'è storico dei costi).
- Verifiche: `costi-progetti.test.ts` (conti a mano su un progetto nuovo: 810 minuti, 291,00 € lordi, 190,00 € netti, 29,1% e 67,5% del preventivo; permessi; preventivo tolto; nessun preventivo ai dipendenti). Prova dal vivo sulla copia (`scratchpad/giorno41.mjs`, 8 su 8). Immagine 54 della guida. Trovato e corretto durante la prova: un importo scritto male nel preventivo non mostrava nessun messaggio.

### 26/11/2026 — L'app si chiama Copilota

Richiesta dell'utente: "cambia il nome della app in 'copilota'". Da qui in avanti il nome che si legge è **Copilota** (interfaccia, titolo, icona sul telefono, email, messaggi, guida, scheda nel Portale, domande degli installatori). In questo file le voci precedenti restano scritte com'erano, con il nome Logbook.

Non sono cambiati i nomi tecnici, perché cambiarli romperebbe installazioni e pubblicazione: cartella `Logbook/` (è la Root Directory su Vercel), variabili `LOGBOOK_*`, cookie `logbook_*`, intestazione `X-Logbook`, etichetta `[logbook]` nei log, `data/logbook.db`, `InstallaLogbook.exe`, `logbook.webmanifest`, progetto Vercel `programmi-pronti`. La password degli account di esempio resta `Logbook2026!`.

Come: sostituzione della parola con regola (mai dopo `X-` o `Installa`, mai dentro un percorso) su 74 file, poi controllo a mano dei riferimenti alla cartella. Verifica: typecheck, 285 test su 285 (i test che controllano oggetto e testo delle email ora aspettano "Copilota: …").

### Giorno 42 — Timbratura da telefono (26/11/2026) ✅

Punto 4, risposta dell'utente 2a: "il dipendente timbra, la fascia vale solo dopo l'ok di HR".

- Modello `Timbratura` (APERTA, DA_CONFERMARE, CONFERMATA, RIFIUTATA) e valore `TIMBRATURA` in `OrigineRegistrazione`; migrazione SQLite `20261126160000_timbrature`.
- `server/rotte/timbrature.ts` su `/api/timbrature`: `GET /mie`, `POST /entrata`, `POST /uscita` (dipendente); `GET /`, `POST /:id/conferma`, `POST /:id/rifiuta` (HR). La conferma crea la `RegistrazioneOraria` in transazione dopo i controlli di `regole-ore.ts`, sovrapposizioni, massimo del progetto e mese chiuso.
- Casi curati: una sola entrata aperta; uscita dimenticata (il giorno dopo la vecchia va a HR senza orario di uscita); uscita nello stesso minuto dell'entrata (senza orario, lo completa HR); HR non timbra.
- Interfaccia: `src/componenti/Timbratura.tsx` (`TimbraturaDipendente`, `TimbratureDaConfermare`) in cima a `src/pagine/Dashboard.tsx`.
- Verifiche: `timbrature.test.ts` con orologio finto (3 test); prova dal vivo sulla copia (`scratchpad/giorno42.mjs`, 7 su 7): entrata e uscita da telefono, nessuna ora prima della conferma, conferma di HR con orario corretto, fascia nata con origine "timbratura". Immagini 55, 56, 57.
- Non fatto: posizione del telefono (non richiesta), avviso email a HR per ogni timbratura.

### Giorno 43 — Caposquadra (26/11/2026) ✅

Punto 6, risposta dell'utente 3a: "inserisce le ore solo per i dipendenti dei suoi progetti; HR vede e corregge tutto".

- `AssegnazioneProgetto.caposquadra` e valore `CAPOSQUADRA` in `OrigineRegistrazione`; migrazione SQLite `20261126180000_caposquadra` (ricrea la tabella copiando i dati).
- `server/rotte/squadra.ts` su `/api/squadra`: `GET /` (i miei progetti con la squadra), `GET /giornata`, `PUT /giornata` (sostituisce le fasce di un dipendente su quel progetto in quel giorno). `server/rotte/progetti.ts`: nomina con `PUT …/caposquadra`. `/api/auth/io` restituisce `caposquadra`.
- Limiti: solo progetti attivi di cui si è caposquadra, solo dipendenti assegnati, solo oggi e 7 giorni indietro (`GIORNI_INDIETRO`), più tutte le regole delle ore. Degli altri progetti si vedono solo gli orari occupati.
- Scelta mia da confermare con l'utente: il limite dei 7 giorni indietro.
- Interfaccia: `src/pagine/Squadra.tsx`, voce di menu "La mia squadra" solo per i capisquadra (`Layout.tsx`), spunta "Caposquadra" in "Dipendenti assegnati" (`SchedaProgetto.tsx`).
- Verifiche: `squadra.test.ts` (nomina, permessi, salvataggio, origine, sovrapposizioni, massimo, fuori squadra, futuro, troppo vecchio, mese chiuso, nomina tolta); prova dal vivo sulla copia (`scratchpad/giorno43.mjs`, 8 su 8). Immagini 58 e 59.

### Giorno 44 — File per il consulente paghe (26/11/2026) ✅

Punto 8, risposta dell'utente 5a: "Excel/CSV con una riga per dipendente e giorno, da adattare dopo".

- `server/servizi/report-consulente.ts`: `righeConsulente` (una riga per dipendente e giorno in cui è in forza), `creaExcelConsulente`, `creaCsvConsulente` (separatore `;`, virgola decimale, CRLF, BOM; i testi che iniziano con = + - @ sono disinnescati perché Excel non li legga come formule), `inviaCsv`.
- Rotte `POST /api/esporta/consulente` e `/consulente-csv` in `server/rotte/esporta.ts` (solo HR); riquadro con due pulsanti in `src/pagine/Esporta.tsx`.
- Ferie e malattia valgono 1 solo nei giorni lavorativi; ore contrattuali = ore settimanali / 5 nei giorni lavorativi.
- Verifiche: `report-consulente.test.ts` (settimana costruita a mano: ore, permesso, malattia, ferie a cavallo di festa e fine settimana, richiesta non approvata esclusa, testo con `;` e virgolette, Excel con numeri veri, dipendente assunto a metà periodo); prova dal vivo (`scratchpad/giorno44.mjs`, 6 su 6): scaricati CSV e Excel di ottobre, 155 righe per 5 dipendenti. Immagine 60.
- Da fare quando l'utente saprà il programma del consulente: adattare colonne e formato.

### Giorno 45 — Note spese (26/11/2026) ✅

Punto 7, risposta dell'utente 4c ("tutti e due: prima le note spese, poi mi dai le regole degli straordinari"). Qui la prima parte.

- Modello `NotaSpesa` (categoria, importo in centesimi, progetto facoltativo, scontrino come `FileCaricato`, stati RICHIESTA/APPROVATA/RIFIUTATA/RIMBORSATA); migrazione SQLite `20261126200000_note_spese`.
- `server/rotte/note-spese.ts` su `/api/note-spese`: elenco con totali per stato, inserimento, modifica e ritiro finché è in attesa, decisione e "rimborsata" (HR). Scontrino obbligatorio per il dipendente, facoltativo per HR.
- Allegati: `archivio-file.ts` e `rotte/file.ts` sanno che un file può appartenere a una nota spese (non è orfano, non si riusa, lo aprono il dipendente e HR). `cancella-dati.ts` toglie anche le note.
- Interfaccia: `src/pagine/NoteSpese.tsx`, voce di menu "Note spese" / "Le mie note spese", icona `scontrino`.
- Verifiche: `note-spese.test.ts` (giro completo, permessi fra colleghi, limiti, file sostituito e file orfani); prova dal vivo sulla copia (`scratchpad/giorno45.mjs`, 7 su 7): inserimento da telefono con una foto, HR apre lo scontrino, approva, rimborsa. Immagini 61 e 62.
- Non fatto: le note spese non entrano ancora nel file per il consulente; straordinari fermi in attesa delle regole.

### Giorno 46 — File grandi su Vercel (26/11/2026) ✅

Punto 11, risposta dell'utente 6b: "uso l'archivio file di Vercel (Blob)".

- Store **privato** `copilota-documenti` creato a Francoforte e collegato alla produzione (`vercel blob create-store … --access private --region fra1 --environment production`): i file non hanno indirizzo pubblico.
- `server/servizi/archivio-blob.ts`: unico punto che usa `@vercel/blob` (2.4.0: la 2.9.0 porta una dipendenza segnalata da `npm audit`), sostituibile nei test. `archivio-file.ts`: terzo archivio `blob:`, scelto su PostgreSQL quando c'è `BLOB_READ_WRITE_TOKEN`; lettura con ripiego sul database per i file caricati prima.
- Caricamento a parti in `server/rotte/file.ts` (`/api/file/parti…`, `/api/file/limiti`): parti da 3 MB nella tabella `ContenutoFile`, ricomposte e passate da `salvaFile` (stessi controlli). Scelta rispetto al caricamento diretto dal browser allo store: restano i controlli sul contenuto e non serve aprire la CSP verso altri indirizzi. Lo scaricamento esce a pezzi da 1 MB (risposta in streaming, non soggetta al limite di 4,5 MB).
- Interfaccia: `api.carica` in `src/api.ts` manda a parti i file oltre 3 MB.
- Verifiche: `file-grandi.test.ts` con store finto (7 MB in tre parti anche in disordine, impronta, lettura, cancellazione, incompleto, dimensione diversa, contenuto falso, troppo grande, file vecchi nel database, pulizia delle parti); prova sullo store VERO (`scratchpad/prova-blob.mts`: 6 MB scritti, riletti identici, 403 senza token, cancellati); prova dal browser sulla copia (`scratchpad/giorno46.mjs`, 4 su 4: 5 chiamate per 7 MB, riscaricato con la stessa impronta).
- NON provato: il giro completo dentro Vercel (caricare e riscaricare un file grande dal sito pubblico), perché l'accesso da amministratore chiede il codice via email dell'utente.

### Prova sul sito pubblico (26/11/2026) ✅

Chiude il "NON provato" del Giorno 46. Fatta su https://copilota-cosedil.vercel.app con un account dipendente di prova dato dall'utente (`paolino.paperino`).

- Riuscito: accesso senza codice email e cambio della password provvisoria; PDF da 7 MB caricato in tre parti e riscaricato identico (archivio Blob, limite 20 MB); nota spese con allegato; timbratura di entrata e uscita con l'ora italiana giusta; "La mia squadra" con 4 ore scritte dal caposquadra a un collega; funzioni di HR vietate al dipendente (403).
- Dati di prova scritti direttamente nel database del sito, perché l'accesso da amministratore chiede il codice via email dell'utente: progetto `PROVA-01`, dipendente finto Gastone Paperone (`PROVA-0002`). Da togliere a prove finite.
- Conferma della timbratura e approvazione della nota spese fatte dall'utente come amministratore.

### Giorno 47 — Email alla chiusura di un progetto (26/11/2026) ✅

Richiesta dell'utente, risposte 1a 2a 3a 4a: a HR e ai dipendenti assegnati, con riepilogo per HR, subito alla chiusura, di nuovo a ogni chiusura.

- `server/servizi/avvisi.ts`: quinto avviso `progettoChiuso(progettoId)` e chiave `avvisi.progettoChiuso`. A HR ore, costo lordo (stesso calcolo di `costi-progetti.ts`), percentuali sul preventivo, periodo lavorato, timbrature e note spese rimaste in attesa; ai dipendenti assegnati attivi e con email solo l'avviso. Nessun segno "già mandato": ogni chiusura avvisa.
- `server/rotte/progetti.ts`: `PUT /:id` chiama l'avviso solo nel passaggio a `CHIUSO` (con `tieniVivo`, per Vercel). `server/rotte/impostazioni.ts`: interruttore facoltativo nel `PUT /avvisi`, così una pagina non aggiornata non lo cambia.
- Interfaccia: quinta voce "Progetto chiuso" in *Impostazioni → Avvisi via email* (`src/componenti/AvvisiEmail.tsx`).
- Verifiche: `progetto-chiuso.test.ts` (riepilogo e avviso, niente costi al dipendente, nessuna email risalvando un progetto chiuso, di nuovo dopo riapertura, interruttore spento); 299 test passati; prova dal vivo sulla copia con posta finta (`scratchpad/giorno47.mjs`): chiuso `PRG-001`, arrivate l'email a HR con "646:45 su 580 preventivate (111,5%)" e quelle ai tre assegnati.
- Non fatto: l'Excel delle ore in allegato e il promemoria prima della data di fine (opzioni 2c e 3c, non scelte).

### Giorno 48 — Giro di prova e correzioni (26/11/2026) ✅

Giro completo sulla copia (`scratchpad/giro48.mjs`): tutte le pagine come HR e come dipendente, su schermo grande e telefono (nessun errore, nessuna pagina più larga dello schermo), dodici funzioni di HR vietate al dipendente, incroci fra timbratura, progetto chiuso, note spese, squadra, file per il consulente, password dimenticata. Trovate e corrette due cose (risposte dell'utente 1a 2a 3c):

- **Timbratura e progetto chiuso**: HR non riusciva a confermare una timbratura se il progetto era stato chiuso dopo ("Il progetto … è chiuso"). Ora il progetto della timbratura è sempre tollerato alla conferma (`server/rotte/timbrature.ts`).
- **Caposquadra**: il salvataggio cancellava e ricreava tutte le fasce del progetto, anche quelle di HR e delle timbrature, che diventavano "del caposquadra" e perdevano la nota. Ora tocca solo le fasce con origine `CAPOSQUADRA`, le altre le vede come `fisse`; le fasce rimaste uguali tengono id e nota; non scrive più le proprie ore e non compare nella sua squadra (`server/rotte/squadra.ts`, `src/pagine/Squadra.tsx`).
- Lasciato com'è per scelta (3c): di sabato, domenica e festivi non si timbra.
- Pulizia: `knip` e `tsc --noUnusedLocals` non trovano codice mai chiamato (solo costanti esportate e usate nel loro file). Tolte `pg` e `@types/pg` dalle dipendenze dirette: nessun file le importa, il driver arriva con `@prisma/adapter-pg` alla stessa versione.

### Giorno 49 — Revisione di sicurezza (26/11/2026) ✅

Revisione in sola lettura di tutto il server fatta da un revisore indipendente; nessuna falla grave (niente accesso anonimo ai dati, niente lettura di dati altrui, niente passaggio da dipendente ad amministratore). Chiuse quelle trovate:

- **Codici a 6 cifre** (`servizi/codice-conferma.ts`, `servizi/stato-temporaneo.ts`): i 5 tentativi si contavano leggendo e riscrivendo il contatore, quindi una raffica di richieste in parallelo ne otteneva molti di più. Ora ogni tentativo prenota uno di 5 posti con una riga a chiave unica prima del confronto. In più un freno per account su `/api/auth/codice` e `/api/auth/reimposta`.
- **Password dimenticata** (`rotte/auth.ts`): la regola dei 12 caratteri si applica solo a codice giusto (prima il messaggio rivelava chi è amministratore); `/dimenticata` risponde subito e lavora dopo (il tempo di risposta non dice più se l'account esiste).
- **Caricamento a parti** (`rotte/file.ts`): al massimo 5 caricamenti lasciati a metà per utente nelle 24 ore (prima si potevano aprire all'infinito e riempire il database).
- **Registro** (`servizi/registro.ts`): le richieste anonime respinte non scrivono più righe. Contatori dei tentativi di accesso puliti dopo un giorno (`pulisciTentativi`, all'avvio e nella manutenzione su Vercel).
- **Tetti per dipendente**: 30 richieste di assenza in attesa, 30 note spese in attesa, 12 timbrature al giorno.
- **Proprietario** (`rotte/dipendenti.ts`): un altro amministratore non può più disattivarne l'account mettendo "Cessato" sulla sua scheda.
- **Dati di esempio su Vercel** (`rotte/proprietario.ts`): gli account di esempio nascono spenti, perché la loro password è pubblica.
- Verifiche: `sicurezza-2611.test.ts` (7 test che riproducono gli attacchi), 306 test passati, `npm audit` senza segnalazioni.
- Non chiuso, per scelta: il limite di 30 tentativi per indirizzo resta nella memoria del processo, quindi su Vercel vale per singola istanza (restano i blocchi per account, che stanno nel database); un amministratore può far chiamare al server l'indirizzo di SkyTower che scrive nelle impostazioni (conta solo in rete locale, ed è una funzione riservata agli amministratori).

### Email di chiusura progetto provata sul sito pubblico (27/11/2026)

Chiude il "non provato sul sito pubblico" del Giorno 47. La chiusura l'ha fatta l'utente da amministratore (l'accesso chiede il codice via email, che arriva solo a lui); prima e dopo, controllo in sola lettura sul database del sito.

- Prima: `PROVA-01` attivo, nessuna riga `avvisi.*` nelle impostazioni (quindi tutti gli avvisi accesi e HR = indirizzo del proprietario), una timbratura ancora da confermare sul progetto.
- Trovato un errore nei dati di prova: l'email di Paolino Paperino finiva con `.conm`, quindi l'avviso al dipendente non sarebbe mai arrivato. Corretta dall'utente dalla scheda dipendente prima della chiusura.
- L'utente ha anche inserito un preventivo della manodopera e una documentazione su `PROVA-01`, poi ha messo lo stato "Chiuso" (registro attività: "Progetto modificato", 27/11 ore 9:19).
- Dopo: `PROVA-01` in stato `CHIUSO`; nei log della funzione su Vercel nessuna riga `[logbook] avviso … non inviato` (è quella che scrive `spedisci` in `server/servizi/avvisi.ts` quando la posta rifiuta).
- Confermato dall'utente il 27/11: arrivate in casella tutte e due le email "Copilota: progetto PROVA-01 chiuso" (riepilogo a HR, avviso a Paolino Paperino). Gastone Paperone non ha email in anagrafica e non riceve nulla, come previsto.
- Notato nei log, non urgente: su `POST /api/documenti-progetto` il driver `pg` avvisa "Calling client.query() when the client is already executing a query is deprecated" (sarà un errore in pg 9). Oggi funziona; da guardare prima di aggiornare `@prisma/adapter-pg` a una versione che porta pg 9.
- Il piano gratuito di Vercel tiene i log della funzione per circa 30 minuti: le prove sul sito pubblico vanno controllate subito.
- Ancora da togliere a prove finite, quando l'utente lo dice: `PROVA-01`, Gastone Paperone, nota spese di prova.

### Copilota di questo PC aperto alla rete dell'ufficio e tunnel di prova (27/11/2026)

Risposte dell'utente `1a+b 2b`: aprirlo ai PC e ai telefoni dell'ufficio, più un tunnel temporaneo per provarlo da fuori; niente avvio automatico all'accensione.

- **Rete dell'ufficio (fatto, attivo).** Nel `.env` locale `LOGBOOK_API_HOST=0.0.0.0` (non `HOST`: il Portale lo passa alle app che avvia e avrebbe la precedenza). Regola del firewall di Windows "Copilota 5210 (rete locale)": TCP 5210 in entrata, solo dalla stessa sottorete (`LocalSubnet`), tutti i profili perché la rete dell'ufficio su questo PC risulta "Pubblica". Copilota riavviato con `avvia.vbs`; risponde su `http://192.168.101.176:5210` (indirizzo di oggi, dato dal router: può cambiare).
- **Limiti senza HTTPS**: la password viaggia in chiaro sulla rete interna e il telefono non propone l'installazione sulla schermata.
- **Tunnel di prova (pronto, da lanciare a mano).** `cloudflared` installato con winget; `tunnel-prova.bat` apre un tunnel veloce verso `127.0.0.1:5210` e mostra l'indirizzo `https://….trycloudflare.com`, che cambia a ogni avvio e vive finché la finestra resta aperta. Nessuna modifica al codice: cookie `Secure` e indirizzo del client arrivano già giusti dietro un proxy locale. Non ancora provato dal telefono.
- **Attenzione ai dati.** Il database di questo PC è quello dimostrativo: 5 dipendenti di esempio con account attivi e la password provvisoria scritta nel README. Finché Copilota è raggiungibile da altri, chi la conosce entra come uno di loro (dati finti). Da spegnere o cambiare prima di metterci dati veri.
- Per tornare al solo PC: togliere `LOGBOOK_API_HOST` dal `.env`, riavviare, cancellare la regola del firewall.

### Installatore con rete dell'ufficio, firewall e tunnel di prova (27/11/2026)

Richiesta dell'utente: "metti tutte le nuove istruzioni nell'installer". Quello fatto a mano la mattina su questo PC ora lo fa `InstallaLogbook.exe`.

- `installa-logbook.py`: la domanda sulla rete scrive `LOGBOOK_API_HOST=0.0.0.0` (prima `HOST`, che il Portale sovrascrive). Passo 6 nuovo, solo se il `.env` apre alla rete: `apri_firewall` crea la regola "Copilota 5210 (rete locale)" (TCP, porta da `LOGBOOK_PORT`, `LocalSubnet`, tutti i profili) in un PowerShell elevato e non la ricrea se c'è; `installa_cloudflared` (a richiesta) lo installa con winget; il riepilogo finale mostra l'indirizzo di rete del PC (`indirizzo_di_rete`), i limiti senza HTTPS, come tornare indietro e come usare `tunnel-prova.bat`.
- Opzioni nuove: `--rete` (senza domande; su un `.env` già presente aggiunge solo quella riga) e `--tunnel`.
- `.env.example`: spiegato `LOGBOOK_API_HOST` rispetto a `HOST`. README: passo 3 dell'installazione fuori dalla suite.
- Verifiche: prova a vuoto dal sorgente e dall'exe ricompilato (`--dry-run --si --rete --tunnel`); su una copia in scratchpad `.env` nuovo con la riga giusta, `.env` già presente a cui viene aggiunta solo quella, porta letta dal `.env`; su questo PC `apri_firewall` riconosce la regola già presente e `installa_cloudflared` lo trova installato.
- NON provato: la creazione vera della regola dall'installatore (qui c'era già, creata a mano con lo stesso comando) e l'installazione di cloudflared da zero; servirebbe un PC pulito.
- Non toccato: `installa-suite.py`. Nella suite l'indirizzo di ascolto lo decide il Portale e le porte le apre `firewall-suite.ps1`.
- `InstallaLogbook.exe` ricompilato il 27/11 (PyInstaller 6.22, fuori dal repository come sempre).

### Test di carico della versione su PC (27/11/2026)

Richiesta dell'utente: "verificare quanti utenti in simultanea può supportare e fare un test di carico". Fatto su una copia del database (porta 5299, posta spenta), 300 dipendenti e sei mesi di ore. Numeri, metodo e come rifarla in `docs/test-di-carico.md`; programmi in `scripts/carico/` (`semina.cjs`, `carico.mjs`).

- **Regge fino a 600 utenti insieme** in uso normale (pagine entro 375 ms, zero errori); a 1000 le pagine passano i 4 secondi e il 7% delle richieste è rifiutato. Il server non cade.
- Tetto: circa 295 richieste al secondo (un core solo), 65 login al secondo, 70 scritture al secondo. 300 timbrature nello stesso istante: 4,3 secondi, nessuna persa.
- Trovato: più di 30 login nello stesso istante dallo stesso indirizzo vengono respinti con 429 anche a password giusta (`registraIndirizzo` in `server/rotte/auth.ts` conta prima e scala dopo). In rete locale non capita; da internet, dietro un solo router, sì.
- Trovato: un Excel di HR ferma tutti per la sua durata (0,5 s un mese, 1,5 s tre mesi con 300 dipendenti).
- Non toccato il codice: i quattro limiti non pesano alle dimensioni attese. Migliorie possibili scritte in fondo al documento (WAL, contare solo i login falliti, Excel fuori dal filo principale).

### Icona sul desktop che apre Copilota come un programma, e account del proprietario in locale (27/11/2026)

Richieste dell'utente: "vorrei che il programma potesse essere chiamato via nome e non via porta… o tramite tasto a schermo come programma tradizionale" e "le mie credenziali devono essere alessio_mangiagi".

- **`apri-copilota.vbs`** (nuovo): controlla `/api/salute`; se Copilota è spento lancia `avvia.bat` nascosto e aspetta fino a tre minuti; poi apre Copilota in una finestra propria (Edge o Chrome con `--app=`, altrimenti il browser predefinito). La porta la legge dal `.env`.
- **`public/favicon.ico`** (nuovo, 16–256 px dal logo `icona-512.png`): l'installatore lo cercava già per l'icona del collegamento ma il file non esisteva.
- **`installa-logbook.py`**: `crea_collegamento` punta a `wscript.exe apri-copilota.vbs` (ripiega su `avvia.bat` se il file manca). `InstallaLogbook.exe` ricompilato.
- Provato su questo PC: icona "Copilota" creata sul desktop; con Copilota acceso il launcher apre la finestra "Copilota - ore e presenze" in Edge. NON provato il ramo "Copilota spento" (avvio nascosto e attesa).
- **Per nome invece che per porta, dagli altri PC**: oggi funziona già `http://ws-sviluppoia:5210` (nome di questo PC) dai PC Windows della rete. Per togliere anche la porta e avere un nome come `copilota` servono scelte dell'utente (porta 80, nome nella rete): chieste, in attesa.
- **Account in locale**: l'utente `admin` del database di questo PC è stato rinominato `alessio_mangiagi` (stessa riga, stesso storico) e `LOGBOOK_PROPRIETARIO` nel `.env` aggiornato; Copilota riavviato. La password chiesta dall'utente ha 11 caratteri e la regola degli amministratori ne vuole 12 (`PASSWORD_MIN_ADMIN` in `server/auth/password.ts`): non impostata, chiesto all'utente come procedere.

### Copilota aperto per nome: `http://ws-sviluppoia/copilota` (27/11/2026)

Risposte dell'utente `1c 2 http://ws-sviluppoia/copilota 3b`.

- **Percorso.** Variabile nuova `LOGBOOK_PERCORSO` (regola in `comune/percorso.ts`, `normalizzaPercorso`). `server/app.ts` toglie il prefisso dall'indirizzo prima di tutto il resto, quindi rotte, file e API restano scritti come alla radice; le pagine chieste senza prefisso vengono mandate (302) a quelle col prefisso, API e file no. `vite.config.ts` usa lo stesso valore come `base` (letto anche dal `.env`); nel browser `src/percorso.ts` (`PERCORSO`, `conPercorso`) lo antepone alle chiamate di `src/api.ts`, al link dei file e ai loghi, e `App.tsx` lo passa al router come `basename`. Manifest con indirizzi relativi, validi in tutti e due i casi.
- **Porta.** Variabile nuova `LOGBOOK_PORTA_WEB`: `server/index.ts` apre un secondo ascolto sulla stessa app; se la porta è occupata avvisa e continua. La 5210 resta per Portale, icona e controlli di avvio.
- **Senza le due variabili non cambia nulla** (anche su Vercel): `percorso.test.ts` lo controlla.
- **Installatore**: domanda "per nome" e opzione `--nome`, regola del firewall "Copilota 80 (rete locale)", indirizzo col nome nel riepilogo. `InstallaLogbook.exe` ricompilato.
- **Su questo PC**: `.env` con `/copilota` e porta 80, regola del firewall creata, Copilota riavviato.
- Verifiche: 312 test passati (6 nuovi in `percorso.test.ts`), typecheck pulito; da browser vero (Edge, `scratchpad/prova-nome.mjs`) 11 controlli su 11: pagina di accesso su `http://ws-sviluppoia/copilota/`, tutte le richieste sotto il prefisso, login rifiutato col messaggio del server, `/calendario` portato sotto il prefisso, porta 5210 ancora valida.
- NON provato: l'uso da collegato sotto il prefisso nel browser (l'accesso dell'amministratore chiede il codice via email; le API da collegato sono coperte dai test) e l'apertura da un altro PC o da un telefono. I telefoni di solito non risolvono il nome di un PC Windows.
- Nota per i test: `vitest` va lanciato da un percorso con la lettera del disco maiuscola (`C:/…`); da `c:\…` fallisce con "Vitest failed to find the runner".
- **Password del proprietario in locale** impostata come chiesto (risposta 1c), definitiva. **Limite dei 30 accessi per indirizzo** lasciato com'è (risposta 3b).

### Progetto finito: istruzioni, pacchetto di distribuzione e avanzamenti (27/11/2026)

Richiesta dell'utente: "metti in un file .md le info che servono per avviare questo programma e crea una cartella con installer e questo file per distribuirlo. poi aggiorna gli avanzamenti delle app e questo progetto è finito".

- **`AVVIO.md`** (nuovo): foglio per chi installa, senza termini da sviluppatore. Cosa serve, domande dell'installatore, avvio dal PC e dagli altri dispositivi, primo accesso, posta, dati e copie di sicurezza, spegnere e aggiornare, problemi comuni, limiti.
- **`scripts/crea-distribuzione.py`** (nuovo): crea fuori dal repository `Documenti\Copilota - distribuzione` con `AVVIO.md`, la cartella `Copilota` (file dell'ultimo commit da `git archive`, senza test, diario e file di Vercel, più `InstallaLogbook.exe` e `VERSIONE.txt`) e `Copilota.zip` (13 MB). Si ferma se l'exe manca o è più vecchio del sorgente.
- **Provato da zero**: zip estratto in una cartella di prova, `InstallaLogbook.exe --si --senza-collegamento` (dipendenze, database vuoto con le festività, amministratore con password provvisoria, interfaccia compilata), server avviato su una porta a parte, pagina servita e accesso dell'amministratore riuscito. Non provate su un PC pulito le domande a mano, l'icona e la parte di rete.
- **Avanzamenti**: `Stato avanzamento programmi.xlsx` al 27/11. Copilota al 100%, stato "Finito il 27/11/2026". Restano tre voci segnate "dopo la consegna": dati veri e un mese con HR, e gli straordinari (decisione e sviluppo) solo se il committente li chiede. Suite al 92,7%, 75 attività aperte, fine stimata 09/04/2027.
- Da qui in poi su Copilota: solo richieste nuove dell'utente o del committente. Il sito su Vercel resta fermo alla versione del 26/11 finché l'utente non riapre le pubblicazioni su `main`.

### Paga per periodo, Excel con le formule, più proprietari (30/11/2026)

Scritto qui il 03/12 (il lavoro del 30/11 era solo nel commit `1ec98b4` e nel README). Paga oraria per
periodo nella scheda dipendente (`PagaOraria`, `comune/paghe.ts`); tutti gli Excel con le formule e il
foglio «Paghe» (`server/servizi/excel-formule.ts`); `LOGBOOK_PROPRIETARIO` a elenco. Su Vercel entra
solo la cartella `Logbook/` (risposta 1a del 30/11).

### Riepiloghi personalizzabili ed Excel da ricaricare (03/12/2026)

Richiesta dell'utente: «lavorare agli output per la visualizzazione a calendario e quella riassuntiva
per utente e per progetto»; «l'output deve essere personalizzabile e modificabile su excel e
ricaricabile sul programma per inserire i dati». Risposte: schermo + Excel + stampa/PDF; periodo da data
a data; ore totali e per giorno, incrocio, costi, assenze; si modifica il foglio «Dati»; si ricaricano
solo le ore; si cancella con la colonna «Elimina»; personalizzabile = fogli e colonne, modelli salvati,
raggruppa e ordina, libertà in Excel.

- **Pagina Riepiloghi** (menu, solo HR): periodo, dipendenti e progetti, scelte (viste, righe del
  calendario, colonne di tempo per settimana o mese, assenze, costi lordo/netto con preventivo,
  anagrafica, dettaglio, raggruppa per reparto/mansione e cliente/stato, ordina per nome o ore),
  modelli salvati con nome (`ModelloRiepilogo`, comuni agli amministratori). Stampa/PDF una vista per
  pagina (`.stampa-riepilogo` in `src/index.css`: niente scorrimento e caratteri piccoli su carta).
- **Excel**: viste come formule su «Dati»; «Dati» con ID, Elimina, Versione nascosta, menu a tendina,
  300 righe libere; fogli Assenze (solo lettura), Paghe (con i costi), Elenchi, Istruzioni.
- **Importa**: stesso file, anteprima con azione per riga (nuova, modificata con il «prima», da
  cancellare, invariata), conflitto se la fascia è cambiata in Copilota dopo l'esportazione, ID ripetuti,
  X sbagliata, fascia sparita, mesi chiusi; conferma in una transazione. Modello classico invariato.
- `src/componenti/Selezione.tsx`: filtri di periodo e caselle spostati da Esporta per usarli in tutte e due.
- Registro attività: etichette per Riepiloghi e Import.
- **Verifiche**: 344 test (10 nuovi in `riepiloghi.test.ts`), typecheck pulito. Formule ricalcolate da
  Microsoft Excel via COM: 3.964 su 3.964 uguali ai numeri di Copilota (configurazione completa e
  semplice). File salvato da Excel senza modifiche → 323 righe invariate, nessun errore; file modificato
  in Excel (X, orario, riga nuova) → riconosciuti. Prova dal browser (Chromium, server di prova su DB
  con i dati di esempio): login, scelte, modello salvato, stampa in PDF, Excel scaricato, modificato e
  ricaricato da Importa, salvato. Immagini 64–66 nella guida.
- NON fatto: pubblicazione su Vercel e aggiornamento dell'installazione di questo PC (servono la tua
  conferma). Su Vercel un file da ricaricare oltre 4,5 MB verrebbe rifiutato (limite delle richieste):
  con i dati attesi (qualche migliaio di fasce) il file resta sotto il mega.


### Dati di prova in più sul sito online (03/12/2026)

Richiesta dell'utente: «aggiungi altri dati di prova per avere una idea migliore». `scripts/dati-prova.ts`
(nuovo) aggiunge a un database che ha già dei dati: 12 dipendenti (matricole 0101–0112, senza account di
accesso, uno assunto a ottobre, uno cessato il 13/11, due part-time, aumento da novembre per cinque), 4
progetti DEMO-01…04 con cliente e preventivo, 1.381 fasce (5.435 ore) dal 01/09 al 02/12 e 19 assenze
(approvate, in attesa, una rifiutata). `--togli` toglie solo quei codici. Provato prima su un SQLite
temporaneo: ogni fascia passa `erroriRegole` e non si sovrappone, codici fiscali validi, secondo lancio
rifiutato, `--togli` completo. Poi lanciato sul database di Vercel (Neon): online ora 14 dipendenti.

### Test di carico di import ed export (04/12/2026)

Richiesta: «fai un test per capire se importa ed esporta funzionano bene e dimmi se posso caricare dati in
maniera massiva». `scripts/carico/import-export.mts`, risultati in `docs/test-di-carico.md`: 19.800 righe
importate in circa 8 s, un file con un solo errore rifiutato senza salvare nulla, tutti gli export su
25.800 fasce entro 3 s, giro completo dei Riepiloghi con 200 modifiche applicate. Corretto: l'anteprima di
Importa manda al massimo 2.000 righe (era 4,9 MB, oltre il limite di Vercel); la pagina Riepiloghi avvisa
quando il periodo supera le 20.000 fasce ricaricabili. Visto due volte un crash nativo di un processo di
vitest su Windows (0xC0000409) su file diversi, non riprodotto lanciando il file da solo.

### Import massivo (04/12/2026)

Richiesta: «crea una maschera per import massive dove gli id si possono compilare», poi «inserisci la
maschera in import e rendila visibile solo a me, Gaetano e admin». Risposte: codici leggibili (matricola,
codice progetto), cinque tipi (dipendenti, progetti, assegnazioni, assenze, ore), pagina con griglia più
Excel. Scheda di Importa per `LOGBOOK_IMPORT_MASSIVO` (default: proprietari + `LOGBOOK_ADMIN_USERNAME`).
`analizzaFile` diviso in `analizzaFile` + `analizzaFoglio`, salvataggio in `salvaOre` (riusati dalla
griglia delle ore). Trovato dai test e corretto: date vere in celle formattate come testo arrivavano come
numero seriale. Verifiche: 352 test (8 nuovi), prova dal browser (un altro HR non vede la scheda; incolla
di tre righe, una con tre errori elencati, corretta, due dipendenti salvati).
Nota: sul sito Vercel l'account `admin` oggi ha ruolo dipendente, quindi non vede Importa finché non
gli si dà il ruolo HR.


### Test di carico dell'import massivo, file dell'utente, cessati (04/12/2026)

- Sezione D del test di carico (`scripts/carico/import-export.mts`): ogni scheda al massimo. Corretti un
  errore 500 (10.000 assenze di 5.000 persone: troppi parametri in una query, ora a blocchi) e la lentezza
  dei controlli (indici per dipendente e giorno; dipendenti salvati in blocco). Numeri in `docs/test-di-carico.md`.
- File dell'utente «modello import ore (20k righe)»: letto bene, rifiutato per i dati (ore dal 2023 prima
  dell'apertura dei progetti e delle assunzioni, sovrapposizioni con le ore di prova, assegnazioni mancanti).
- File «modello import massivo (20k righe ore)», scritto con openpyxl: ExcelJS non trovava le note delle celle
  (indirizzi assoluti) e Copilota diceva «non è un Excel valido». `caricaLibro` ora riprova senza le note
  (JSZip, dipendenza dichiarata); test nuovo.
- Risposta dell'utente «permetti i cessati»: nell'import massivo un cessato si assegna ai progetti (per le ore
  del suo periodo di lavoro, quelle dopo la cessazione restano rifiutate); dalla scheda del progetto no.
  Simulazione del file dell'utente nell'ordine giusto: 25 dipendenti, 8 progetti, 57 assegnazioni, 201
  assenze e 20.000 ore, tutto senza errori. 354 test.

### Assunzioni prima del 2020, controllo dell'intero documento, Aiuto (04/12/2026)

Richiesta: «togli il limite sulla data di assunzione, abilita nell'import un controllo che valga per tutto
il documento e scrivi il readme.md e il manuale da consultare nell'app in caso di problemi».

- **Assunzione dal 1950** (`DATA_MINIMA_ASSUNZIONE` in `comune/schemi.ts`, scheda e import massivo); ore,
  assenze, festività e progetti restano dal 2020. Test del Giorno 11 aggiornato.
- **Documento intero** (`documentoMassivo`, rotte `/api/import-massivo/documento/anteprima|conferma`,
  pulsanti «Controlla tutto il documento» e «Salva tutto il documento»): schede in ordine dentro un'unica
  transazione, annullata alla fine del controllo o se c'è un errore. Le funzioni di controllo e salvataggio
  accettano anche un client di transazione (`server/servizi/transazioni.ts`). Le ore identiche a fasce già
  registrate ora sono «già presenti» (prima: «si sovrappone», e ricaricare lo stesso file bloccava tutto).
- **Aiuto** (`src/pagine/Aiuto.tsx`, menu per tutti): problemi e messaggi spiegati, ricerca per parole,
  sezioni per HR e per l'import massivo solo a chi le usa, collegamenti da Importa.
- **README**: sezione «Risoluzione dei problemi», import massivo aggiornato, corretto «blocco dopo 5
  tentativi» (sono 10). Guida: documento intero e pagina Aiuto.
- File di prova generato per l'utente (`Downloads/Copilota - prova import massivo (dati inventati).xlsx`:
  30 dipendenti, 8 progetti, 70 assegnazioni, 113 assenze, 16.634 fasce); l'utente l'ha caricato da solo
  sul sito. Verifiche sul database online, solo in controllo con transazione annullata: il file risulta
  tutto «già presente»; un mini-documento nuovo passa e il database resta invariato (anche su PostgreSQL
  scrittura e annullamento funzionano). Prova dal browser: file caricato, documento controllato in 2,4 s,
  salvato in 1,9 s; ricerca «mese chiuso» nell'Aiuto.

### Dashboard più facile da consultare (04/12/2026)

Richiesta: «modifica estetica di UI/UX, la dashboard è difficile da consultare».

- **Da fare** in cima (`src/pagine/Dashboard.tsx`): solo le voci con qualcosa dentro, in evidenza;
  quelle a zero in una riga «In ordine»; riga verde se non c'è nulla. Prima: sei riquadri uguali,
  anche a zero.
- **Riepilogo del mese** in una fascia (ore, in linea, indietro, assenti oggi).
- **Ore per dipendente**: prima chi ha giorni senza ore e chi è più indietro, stato a parole (soglie
  95% e 75%), ricerca, filtro «Da sistemare», ordine, prime 10 righe e «Mostra tutti».
- Colonna destra con gli elenchi da gestire (solo se pieni), prossimi giorni raggruppati per data,
  ore per progetto a barre; avanzamento solo dei progetti che l'hanno dichiarato.
- Vista del dipendente: le sue ore in grande con lo stato e le ore mancanti.
- **Ore attese** (`server/rotte/dashboard.ts`): oggi conta solo se ha già ore. Prima contava sempre
  e al mattino tutti risultavano indietro (barre gialle e rosse senza motivo). Test aggiornati.
- Guida: testo e immagini della dashboard rifatti.

### Ritocchi di UI/UX sulle altre pagine (04/12/2026)

Richiesta: «fai un check delle altre pagine per la UI/UX, solo modifiche migliorative». Controllate dagli
screenshot tutte le pagine di HR e del dipendente, su monitor e telefono. Corretto:

- **Dipendenti**: la tabella usciva a destra (colonna Stato tagliata) e le righe andavano a capo. Codice
  fiscale e reparto compaiono solo da 1536px (`secondaria` in `componenti/Tabella.tsx`, anche fuori dalle
  schede del telefono); nome e contratto su una riga; sul telefono lo stato sta accanto al nome
  (`accantoAlTitolo`).
- **Importi**: `formattaEuro` con `useGrouping: 'always'` (in italiano il punto delle migliaia partiva da
  10.000: «5428,65 €» accanto a «10.500,95 €»).
- **Scheda progetto**: costo della manodopera nella colonna di destra (le colonne erano sbilanciate) e
  titolo nello stile degli altri riquadri.
- **Importa**: riquadro in cui trascinare il file, al posto del campo del browser («Choose File»).
- **Calendario**: nella vista mese i progetti di ogni giorno sono in ordine di codice, alla stessa altezza
  tutti i giorni (prima seguivano l'ordine delle fasce).

### Riepiloghi da telefono (04/12/2026)

- Le scelte (modello, viste, colonne, raggruppamenti, dipendenti, progetti) partono chiuse sotto i 640px,
  con una riga che riassume cosa è scelto; prima erano circa 1.600 pixel da scorrere prima dei risultati.
- A schermo la prima colonna delle tabelle (nomi) resta ferma scorrendo in orizzontale (`index.css`, solo
  `@media screen`: la stampa non cambia); sul telefono i nomi vanno a capo, così la vista «per progetto»
  sta nello schermo. Anche la legenda del calendario resta ferma.


### Calendario da telefono (04/12/2026)

- Frecce, Oggi e periodo restano insieme nella barra (prima la freccia «‹» restava sola sulla prima riga).
- Toccando un giorno il pannello si porta sotto la barra in alto, non più coperto (`scroll-mt-[4.5rem]`).
- Su schermi senza mouse (`pointer: coarse`) HR sceglie più giorni toccandoli: con dei giorni già scelti
  un tocco aggiunge o toglie (prima serviva Ctrl+clic, impossibile sul telefono); il suggerimento del pannello
  cambia di conseguenza (`soloTocco` in `PannelloGiorni.tsx`).
- Vista settimana: le fasce su due colonne regolari (tre da 640px) invece di righe di larghezza variabile.

### Dipendenti da telefono (04/12/2026)

- Scheda dipendente: sotto i 640px i pulsanti «Chiudi» e «Salva modifiche» (o «Crea dipendente») restano
  attaccati in fondo allo schermo finché il modulo è visibile; il modulo è lungo circa 1.300 pixel.
- Schede del telefono di tutte le tabelle (`Tabella.tsx`): le voci senza valore non compaiono più
  (es. «Account —» per chi non ha un account).

### Tutte le pagine da telefono (04/12/2026)

Controllo a 390px di tutte le pagine (HR, dipendente, accesso): nessuna esce dallo schermo. Ritocchi:
- Esporta, estratti mensili: a schermo i primi tre dipendenti e «Mostra tutti (N)»; con tutti i
  dipendenti l'anteprima era lunga quasi 19.000 pixel sul telefono. Stampa / PDF ed Excel restano completi
  (gli altri estratti sono `hidden print:block`).
- Registro attività: sul telefono un elenco compatto (utente · azione, esito, dettaglio, quando · indirizzo)
  al posto della tabella, che nascondeva azione ed esito fuori a destra.
- Schede del telefono (`Tabella.tsx`): non compaiono neanche le voci il cui contenuto è vuoto (es. «Allegato»
  nelle assenze senza file).
- Importa: sugli schermi senza mouse il riquadro dice «Tocca per scegliere il file .xlsx» invece di
  «Trascina qui». `soloTocco` spostato in `src/tocco.ts` (usato anche dal calendario).

### Verifica prima del collaudo della versione online (10/12/2026)

Richiesta: «domani dobbiamo testare il programma: dimmi se tutto gira bene, avvia i test, fai un check
sulle falle di sicurezza e verifica la guida per gli amministratori».
- Stato: sito online in ordine (pubblicazione del 04/12), variabili di Vercel a posto, typecheck pulito,
  test tutti verdi, build ok. `npm audit`: 2 alte e 5 moderate in exceljs (unzipper, glob), non
  raggiungibili da Copilota (nessun file estratto su disco).
- Vercel: le anteprime degli altri rami (Dependabot, `feat/skytower-link-condivisi`) facevano la build
  sul database vero. Ora `ignoreCommand` in `vercel.json` e un controllo in `scripts/vercel-build.mjs`.
- Revisione di sicurezza indipendente, falle confermate e chiuse: freno per account sul login (30
  errori da qualunque indirizzo), registro attività senza una riga per ogni richiesta già bloccata,
  `/reimposta` con il limite per indirizzo e senza righe per nomi inventati, limitatore nel database
  senza tentativi in più nelle raffiche, account di esempio non riattivabili con la password pubblica,
  account/email/cessazione di un altro amministratore solo dal proprietario. Test in
  `server/__tests__/sicurezza-1012.test.ts`.
- Lasciate, da decidere: quota di spazio per utente sui file, «caricato da me» per chi non è più
  amministratore, nomi utente di HR visibili ai dipendenti, `\t`/`\r` iniziali nel CSV del consulente.
- Interfaccia: online «Cancella tutti i dati» non promette più una copia che lì non si fa.
- Guida: nuova `docs/guida/amministratori.md` (passo passo, lavoro di ogni giorno, fine mese, giro di
  collaudo in 18 prove); `docs/guida/README.md` con le note sulla versione online.

### Guida per gli amministratori dentro Copilota (10/12/2026)

Richiesta: «metti la guida amministratori come pagina con le immagini in una sezione apposita nelle impostazioni».
- `src/componenti/GuidaAmministratori.tsx`: sezione in cima a Impostazioni, chiusa di serie, **Apri la guida** /
  **Chiudi la guida**, indice dei capitoli, immagini cliccabili; `/impostazioni#guida` la apre già aperta (collegamento
  da Aiuto, «Da dove comincio?»).
- Un solo testo: `docs/guida/amministratori.md` letto con `?raw` e trasformato da `src/guida-markdown.ts` (titoli,
  paragrafi, elenchi annidati, immagini, citazioni, tabelle, grassetto, codice, collegamenti). Immagini da
  `docs/guida/img` impacchettate da `src/guida-immagini.ts` (solo le 10 citate, 1,5 MB).
- Prove: `src/guida-markdown.test.ts` (forme del markdown, lettura della guida vera senza segni rimasti, ogni immagine
  citata impacchettata); prova dal vivo su un Copilota di prova (database temporaneo, porta 5293): 10 immagini su 10
  caricate, 15 capitoli, nessun errore in console. Foto `docs/guida/img/67-guida-impostazioni.png`.
- Aiuto: voce per HR con il collegamento alla guida; «Troppi tentativi» dice anche dei 30 errori da PC diversi.

**Spostata in una pagina sua (10/12/2026, sera).** Richiesta: «le info mettile in una pagina visibile dagli admin e
non direttamente nelle impostazioni».
- `src/pagine/GuidaAmministratori.tsx` (prima `src/componenti/`): pagina `/guida-amministratori`, in `App.tsx` dentro
  `<SoloAdmin>`; voce di menu **Guida amministratori** (icona `guida`, libro aperto) fra Registro attività e Aiuto,
  solo per gli amministratori. Indice dei capitoli a sinistra, fermo mentre si scorre dai 1024px; sopra il testo sul
  telefono. Si apre sempre dall'inizio (il router non riporta in cima da solo). Niente più Apri/Chiudi.
- Impostazioni non mostra più la guida; Aiuto («Da dove comincio?») porta a `/guida-amministratori`. Guida e README
  dicono «nel menu, alla voce Guida amministratori»; foto rinominata `67-guida-amministratori.png` e rifatta.
- Prove: typecheck, 382 test, build; dal vivo su Copilota di prova (porta 5293): voce nel menu e pagina per l'admin,
  10 immagini su 10, 15 capitoli, indice ancora in vista dopo il salto a un capitolo, Impostazioni senza guida, da Aiuto
  la pagina parte in cima, nessun errore in console; il dipendente non ha la voce e, scrivendo l'indirizzo a mano,
  torna alla Dashboard.

### Stampa del progetto e dati del progetto nei Riepiloghi (11/12/2026)

Richiesta: «Per entrambe le versioni nelle stampe aggiungi i dati del progetto e la possibilità di stampare il
progetto con tutti i dati e i costi».
- `GET /api/costi-progetti/:id/scheda` (solo amministratori, `server/rotte/costi-progetti.ts`): in una risposta dati
  del progetto, assegnati, manodopera (lorda, netta, per dipendente, per mese), preventivo, note spese con i totali per
  stato, costo totale (manodopera lorda + note spese approvate o rimborsate), avanzamento, documentazione e note.
- `src/pagine/StampaProgetto.tsx`, pagina `/progetti/:id/stampa` dentro `<SoloAdmin>`, pulsante **Stampa progetto**
  nella scheda del progetto. Foglio A4 verticale (`@page scheda` in `src/index.css`, le altre stampe restano in
  orizzontale); spunte per togliere documentazione e note dalla stampa. L'intestazione è un `div`: la stampa nasconde
  ogni `<header>` della pagina.
- Riepiloghi: colonna **Dati del progetto** (`colonne.datiProgetto`, accesa di partenza) nella vista per progetto, a
  schermo, in stampa e nel foglio «Per progetto» dell'Excel: cliente, inizio, fine, stato, commessa SkyTower.
- Prove: `server/__tests__/stampa-progetto.test.ts` (numeri calcolati a mano, 403 al dipendente, 404; colonne
  nell'Excel e senza con la spunta tolta); typecheck, 384 test, build; dal vivo su Copilota di prova: PDF di 2 pagine
  A4 verticali, Riepiloghi in PDF con le colonne nuove, dipendente senza pulsante e rimandato alla Dashboard.
- Guida: README «Stampa del progetto» (foto `68-stampa-progetto.png`) e colonna nei Riepiloghi; amministratori.md
  «A fine mese».

### Migliorie di interfaccia, solo sulla versione di questo PC (11/12/2026)

Richiesta: «implementa nella versione offline e scrivi un documento per fare la stessa implementazione
successivamente solo se approvate», sulle 14 proposte di visualizzazione e UI/UX del 10/12.
- Fatte, un commit ciascuna:
  - 1 Approva/Rifiuta sulla riga (`DecisioneRapida`);
  - 5 colonne vuote nascoste;
  - 12 aggiornamento automatico della Dashboard;
  - 11 timbratura veloce;
  - 10 barra in basso sul telefono, fuori dalle stampe;
  - 13 ricerca Ctrl+K;
  - 2 indicatori della pagina del progetto e dati dietro Modifica;
  - 3 elenco progetti con ore del mese e andamento;
  - 4 elenco dipendenti con ore del mese, ferie residue e attestati;
  - 6 elenchi vuoti che spiegano (`StatoVuoto`);
  - 7 pagina Presenze;
  - 8 Cronoprogramma;
  - 9 grafici della Dashboard con la rotta nuova `GET /api/andamento/mesi`.
- La 14 (segnaposto di caricamento) c'era già.
- Nessuna migrazione e nessuna libreria nuova. L'unica rotta nuova è di sola lettura, solo HR; il
  resto legge rotte esistenti (`/api/dashboard`, `/api/saldi`, `/api/riepiloghi/dati`).
- **Non online.** Come portarle su Vercel, solo se approvate, anche in parte:
  `docs/migliorie-interfaccia-2026-12.md`. Contiene l'elenco dei commit, le dipendenze fra commit,
  le prove da fare e la procedura con worktree e cherry-pick.
- Prove:
  - `server/__tests__/andamento.test.ts`;
  - typecheck, 60 file di test e 385 test, build;
  - giro dal vivo su un Copilota di prova, con database temporaneo: tutte le pagine nuove, telefono,
    dipendente senza le pagine di HR, nessun errore in console.
- Guida: README con le novità segnate «versione su questo PC» e le foto da 69 a 77.
- **Pubblicate online lo stesso giorno, tutte e 13**, su richiesta («implementa anche la
  visualizzazione nuova che adesso esiste solo nel locale»):
  - cherry-pick dei 16 commit su `main` dal worktree, senza conflitti;
  - tolto «versione su questo PC» dalla guida;
  - typecheck, test e build nel worktree, poi prova del sito pubblicato.

### Presenze partendo dal progetto: orario generale, convalida giornaliera e massimo da contratto (11/12/2026)

Richieste: «dalla visualizzazione del calendario devo poter aggiungere la persona singolarmente con
la possibilità di settare quello come orario generale per tutti i giorni ma convalidandolo
giornalmente» e «inserisci la possibilità di inserire le presenze partendo dal progetto con solo le
persone relative al medesimo e con il target orario che non può superare mai le ore massime anche se
sono presenti in altri progetti». Risposte alle domande: 1c (in Presenze e nella pagina del
progetto), 2b (ore massime = ore settimanali / 5, su tutti i progetti). Il resto come da proposta:
convalida HR, giorni non convalidati elencati in Dashboard, prima solo su questo PC.

- **Database** (migrazione `20261211150000_orario_generale`): `OrarioGenerale` (uno per dipendente
  e progetto: fasce in testo, `dataInizio`, nota, chi l'ha salvato), `ConvalidaOrario` (decisione
  di HR per giorno: CONVALIDATA o SCARTATA, minuti), origine `ORARIO_GENERALE` delle ore.
- **Massimo da contratto** su ogni ora scritta (`minutiMassimiGiorno`, `superamentoTettoGiorno`,
  `messaggioTettoGiorno` in `comune/registrazioni.ts`; `erroreTettoGiorno` in
  `server/servizi/regole-ore.ts`): giornata e blocco del calendario, caposquadra, timbrature
  confermate, import Excel, convalida. L'editor della giornata mostra "/ max 8:00 da contratto" e
  spegne Salva oltre il massimo. Le ore già salvate prima non si toccano.
- **Proposte** (`server/servizi/orari-generali.ts`, mai salvate): ogni giorno lavorativo dal
  `dataInizio`, saltando quelli che non passano le regole di ogni ora, i giorni già decisi, quelli
  con ore già sul progetto e i mesi chiusi. Le fasce si adattano (`adattaFasce` in
  `comune/orario-generale.ts`): via i tratti già occupati, taglio dalla fine oltre il massimo
  (meno ore già fatte e permessi) o il massimo del progetto.
- **Rotte** `/api/orari-generali` (solo HR): GET, PUT, DELETE, `GET /griglia`, `GET /proposte`,
  `POST /convalida` (parziale: i giorni a posto si salvano, gli altri tornano con il motivo),
  `POST /scarta`. Voci nuove nel registro attività.
- **Interfaccia**:
  - `src/componenti/PresenzeProgetto.tsx`: griglia persone × giorni, finestre orario, giorno
    da convalidare e aggiungi persona;
  - in Presenze con la scelta del progetto (`?progetto=&mese=`) e in fondo alla pagina del progetto
    (pulsante Presenze);
  - in Dashboard la voce «Orari da convalidare».
- **Test**:
  - `server/__tests__/orari-generali.test.ts` (7);
  - due test vecchi provavano 9-13 ore al giorno per un 40 ore: lì Mario ha più ore settimanali,
    con il motivo scritto, così provano ancora la loro regola (massimo del progetto, assegnazioni);
  - typecheck, 61 file e 392 test, build;
  - giro dal vivo su Copilota di prova (`scratchpad/prova_orari.mts`): tetto respinto per il
    part-time, proposta ridotta il giorno con 3 ore altrove, festivo saltato, convalida singola e di
    colonna, aggiungi persona, Dashboard, pagina del progetto, telefono, 0 errori in console.
- Guida: README (regole delle ore, Dashboard HR, Presenze partendo dal progetto, Progetti), foto
  78-81; guida amministratori, «Ogni giorno» punto 6.
- **Pubblicata online lo stesso giorno** su richiesta («sì, portala online»): cherry-pick dei 4
  commit su `main` dal worktree, senza conflitti; tabelle nuove su Neon create da `prisma db push`
  durante la build di Vercel (scripts/prepara-db.ts).

### Timesheet e pagamenti per dipendente, come il foglio Excel di HR (12/12/2026)

Richiesta: «implementa per dipendente le informazioni basandoti sul foglio excel che ti sto passando.
Deve essere interconnesso alle informazioni di ogni dipendente» (file «timesheet progetti, quadratura e
pagamenti»: presenze da cartellino, ore per progetto con tariffa, quadratura presenze − progetti = 0,
assenze, importi giorno per giorno col progressivo, sintesi, andamento dei 12 mesi, riepilogo per anno,
archivi mesi e anni). Risposte: 1b (tariffa per progetto a periodi) più «devo inserire anche le schermate
passate per costruire lo storico»; 2 (le presenze le scrive sempre HR); 3b (tipi di assenza di oggi); 4
(sezione in più con l'esportazione, senza togliere niente).

- **Database** (migrazione `20261212100000_timesheet`): `TariffaProgetto` (dipendente, progetto, dal/al
  mese, centesimi all'ora), `PresenzaCartellino` (dipendente, giorno, minuti), `MeseStorico` (dipendente,
  mese, righe in JSON, nota).
- **Calcolo** `comune/timesheet.ts` (puro): `costruisciMese` (righe da ore e assenze di Copilota o dal
  mese a mano; tariffa: riga, periodo del progetto, paga lorda del mese; quadratura, importi, progressivo;
  colonne lun-ven più sabati/domeniche con dati), `costruisciAnno`, `costruisciAnni`, schemi zod di
  tariffe, presenze e mese a mano, `minutiDaTestoOre` (8, 7,5, 7:30). Regola delle assenze condivisa con
  gli estratti (`minutiAssenzaGiorno` in `comune/estratto-mese.ts`).
- **Rotte** `/api/timesheet` (solo HR, `server/rotte/timesheet.ts`, dati da `server/servizi/timesheet.ts`):
  GET del mese con anno, anni, tariffe e progetti; PUT presenze; PUT tariffe (sostituzione completa);
  PUT/DELETE mese a mano (solo mesi passati o in corso, non dove Copilota ha già ore); GET excel. Mesi
  chiusi bloccati per presenze e mese a mano. Voci nuove nel registro attività.
- **Excel** `server/servizi/timesheet-excel.ts`: i sette fogli del file dell'utente, con le formule vive
  (archivi riempiti da Copilota, colonna del mese e dell'anno collegate al timesheet).
- **Interfaccia**: `src/componenti/TimesheetDipendente.tsx` in fondo alla scheda dipendente (sezione
  «Timesheet e pagamenti»): mese, indicatori, griglia delle ore con presenze modificabili e incolla da
  Excel, quadratura colorata, importi del giorno, peso dei progetti, andamento dell'anno, riepilogo per
  anno; `src/componenti/TariffeProgetto.tsx` per le tariffe; mese a mano con righe di progetti di
  Copilota o scritti a mano. `CampoMese` di `PagheDipendente.tsx` ora è esportato.
- **Test**: `comune/__tests__/timesheet.test.ts` (rifà l'esempio del foglio: 64 h, quadratura 0,
  2.705 € + 160 € = 2.865 €) e `server/__tests__/timesheet.test.ts` (10); suite completa 63 file, 417
  test; typecheck e build. Excel ricalcolato con LibreOffice: 1.016 formule, 0 errori, 0 differenze con
  i risultati di Copilota. Giro dal vivo (`scratchpad/prova_timesheet.mts`): presenze scritte e
  incollate, Excel scaricato, marzo 2025 inserito a mano, telefono, 0 errori in console.
- Guida: README (sezione «Timesheet e pagamenti»), foto 82-85; guida amministratori, «A fine mese»
  punto 7.
- **Pubblicato online il 12/12/2026** insieme a maschera e import (voce sotto).

### Timesheet: maschera da compilare e import da Excel (12/12/2026)

Richiesta: «l'esportazione deve dare un foglio excel con i dati inseriti e devo poter scaricare la
maschera da usare come import per i medesimi dati». Risposte: 1b (si importano presenze, mesi a mano
con la tariffa della riga e tariffe per progetto; nei mesi gestiti da Copilota le ore dei progetti del
file diventano ore in calendario, fasce dalle 08:00 con tutte le regole); 2a (un file per dipendente da
un mese a un altro, un foglio per mese già compilato, più Tariffe, Progetti, Istruzioni; si reimporta
anche il «Timesheet Mensile» esportato); 3b (cella vuota = dato invariato, si importa solo lo scritto).

- **Servizio** `server/servizi/timesheet-import.ts`: `creaMaschera` (fogli mese con lo schema del
  «Timesheet Mensile», `foglioTimesheet` di `timesheet-excel.ts` ora esportato con opzioni per la
  maschera: nome, righe vuote, colori, nota sul modo del mese); lettura dei fogli (`leggiOre`: numero
  decimale, orario di Excel, testo 8/7,5/7:30; matricola in B2; righe fino a TOTALE); `modoMese`
  (inserito a mano se lo è già o se il mese viene prima della prima ora mai registrata in Copilota,
  altrimenti calendario); `fasceDaMinuti` (giornata tipo 08–12, 13–23:59, poi pausa e notte, intorno
  alle ore degli altri progetti, con `adattaFasce`); `analizzaImportTimesheet` (anteprima e piano) e
  `salvaImportTimesheet` (una transazione, origine IMPORT_EXCEL per le fasce, controllo mesi chiusi).
  Regole sulle fasce nuove: `erroriRegole`, `erroreTettoGiorno`, `superamentiMassimo` sulla giornata
  come sarà dopo l'import. Mesi chiusi: differenze segnalate e lasciate fuori, senza bloccare il resto.
- **Rotte** in `server/rotte/timesheet.ts`: GET `/:id/maschera?da&a` (al massimo 36 mesi, fino al mese
  in corso), POST `/:id/importa/anteprima` e `/:id/importa/conferma` (file grezzo, come `/api/importa`).
  Voci nuove nel registro attività. `valoreGrezzo` (excel.ts) e `tariffaRiga` (comune/timesheet.ts)
  ora esportate.
- **Interfaccia** `src/componenti/ImportTimesheet.tsx` nella barra della sezione: «Scarica maschera»
  (dal mese, al mese), «Importa da Excel» con anteprima mese per mese (presenze, ore con fasce nuove,
  righe dei mesi a mano, tariffe, errori con foglio e cella, avvisi) e «Conferma import».
- **Correzione dalla prova dal vivo**: una maschera scaricata prima di cambiare le tariffe ha in colonna
  C quelle di allora; reimportata creava un mese a mano fatto solo di una tariffa vecchia. Ora la tariffa
  della riga non conta su righe senza ore, e per i progetti di Copilota si cambia solo dal foglio
  Tariffe (avviso). Le istruzioni consigliano una maschera nuova per ogni giro di modifiche.
- **Test** `server/__tests__/timesheet-import.test.ts` (15): fasce dalle 08:00, maschera e limiti,
  file rimandato senza modifiche, calendario (fasce, presenze, tetto, giorno futuro, progetto non
  assegnato, nulla salvato con errori), assenze e tariffa solo avviso, mese a mano nuovo e corretto
  cella per cella, tariffa della riga, foglio Tariffe con sovrapposizioni, mese chiuso, altro
  dipendente, file non Excel, «Timesheet Mensile» reimportato. Suite completa 64 file, 432 test;
  typecheck. **LibreOffice con ricalcolo forzato** (profilo con `OOXMLRecalcMode` = sempre: la
  conversione normale tiene i risultati salvati e non ricalcola): maschera 344 formule, 0 errori, 0
  differenze; rifatto anche sull'Excel del timesheet (534 e 482 formule, 0 errori, 0 differenze).
  Giro dal vivo (`scratchpad/prova_import_ts.mts`): maschera settembre-dicembre, settembre a mano,
  novembre in calendario (08:00–12:00, 13:00–17:00), tariffa, anteprima con errori, telefono 390 px
  senza sbordi, 0 errori in console.
- Guida: README («Maschera e import da Excel»), foto 86-88; guida amministratori punto 7.
- **Pubblicato online lo stesso giorno** su richiesta («sì, si importa tutto anche su vercel»):
  - worktree da `origin/main`, cherry-pick dei 7 commit del timesheet senza conflitti (la cartella
    Logbook di main era identica a quella del ramo);
  - nel worktree: typecheck, 64 file e 432 test, schema per PostgreSQL validato;
  - push fast-forward su `main`. Build di Vercel pronta; `prisma db push` ha creato su Neon le tabelle
    `TariffaProgetto`, `PresenzaCartellino` e `MeseStorico`, senza toccare i dati di esempio;
  - sul sito pubblico: pagine 200, rotte nuove 401 senza login, interfaccia con «Scarica maschera» e
    «Importa da Excel». La prova da loggato la fa l'utente (l'accesso admin chiede il codice via email).

### Scheda dipendente: le sezioni da una parte, «Modifica anagrafica» dall'altra (12/12/2026)

Richiesta: «quando clicco su dipendente mi devi mostrare le parti implementate e in alto modifica
anagrafica. non insieme. implementalo su entrambe le versioni» (Copilota di questo PC e versione online).

- `src/pagine/SchedaDipendente.tsx`, due viste che non si mostrano mai insieme:
  - `/dipendenti/:id` è la **scheda**: account e stato del rapporto, progetti, attestati, documenti,
    timesheet e pagamenti, tutte nella stessa pagina come prima. Sotto il nome c'è un riassunto
    (matricola, CF, mansione, contratto, ore settimanali). In alto il pulsante **Modifica anagrafica**;
  - `/dipendenti/:id?vista=anagrafica` mostra **solo il modulo** con anagrafica, contratto e paga oraria.
    **Salva modifiche** («Anagrafica salvata») e **Annulla** / **← Torna alla scheda** riportano alla
    scheda. Se il modulo è stato aperto dalla scheda si torna indietro nella cronologia, così il tasto
    Indietro del browser non lo ripropone; con un link diretto si sostituisce l'indirizzo. Riaprendo il
    modulo si riparte dai dati salvati;
  - dipendente nuovo: solo il modulo; dopo «Crea dipendente» si apre la scheda.
- Subito dopo, seconda richiesta: «prima i Timesheet e dopo gli altri elementi». Ora la scheda comincia
  con **Timesheet e pagamenti**; sotto ci sono account, stato e progetti, in fondo attestati e documenti.
  Lo stesso ordine vale per i collegamenti in cima. Foto 06 rifatta con il timesheet in alto.
  Il timesheet in cima carica i suoi dati dopo la pagina e si allunga. Per questo il collegamento della
  dashboard agli attestati ora riporta la sezione in vista finché la pagina cresce: al massimo 4 secondi,
  e si ferma con rotella, tastiera o dito (ResizeObserver). Senza, su una connessione lenta gli attestati
  sarebbero finiti fuori schermo.
- Verifica dell'ordine: 26 controlli dal vivo tutti ok (ordine delle sezioni e dei collegamenti,
  attestati visibili dopo 4,7 s, rotella libera); 0 errori in console.
- Il collegamento della dashboard `?scheda=attestati` scorre agli attestati come prima.
- Guida: README (sezione Dipendenti, foto 06 rifatta e foto 89 nuova), guida amministratori passo 5.
- **Verifica**: typecheck; giro dal vivo `scratchpad/prova_scheda_viste.mts` (porta 5297, database di
  prova) con 21 controlli tutti ok:
  - clic in elenco → scheda senza modulo, 5 sezioni;
  - «Modifica anagrafica» → solo il modulo;
  - Annulla non salva; Salva salva (38 ore nel database) e torna alla scheda; Indietro porta all'elenco;
  - link diretto a `?vista=anagrafica` e collegamento agli attestati funzionano;
  - con un dipendente nuovo si vede solo il modulo, e dopo la creazione si apre la scheda;
  - telefono 390 px senza sbordi nelle due viste; 0 errori in console.

### Timesheet: ore dei progetti scritte nella griglia, scalate dalle presenze (12/12/2026 sera)

Richiesta, con un'immagine della griglia di dicembre (presenze 8 e 8, progetti vuoti): «le ore devo inserirle
nei progetti e si devono scalare dal computo totale. riferito sempre all'anagrafica di inserimento».

- **Interfaccia** (`src/componenti/TimesheetDipendente.tsx`):
  - nei mesi gestiti da Copilota (aperti e già cominciati) le righe dei progetti hanno le celle da
    scrivere, come la riga PRES. Le righe sono i progetti assegnati nella scheda del dipendente, più
    quelli con ore;
  - celle scrivibili solo nei giorni lavorativi fino a oggi (no fine settimana, festivi, futuri, fuori
    rapporto); si incolla anche una riga da Excel;
  - mentre si scrive, totale della riga, TOT-PRJ e **quadratura** si aggiornano: le ore si scalano dalle
    presenze;
  - **Salva le ore** manda presenze e ore insieme; le celle che il server rifiuta tornano in rosso.
    «Inserisci questo mese a mano» ora compare solo nei mesi di prima di Copilota.
- **Server**:
  - rotta `PUT /api/timesheet/:id/ore` (`server/rotte/timesheet.ts`, schema `schemaOreGriglia` in
    `comune/timesheet.ts`);
  - `analizzaOreGriglia` in `server/servizi/timesheet-import.ts` usa la stessa analisi del calendario
    dell'import da Excel: per ogni progetto e giorno cambiato le sue fasce si sostituiscono con fasce
    dalle 08:00, intorno a quelle degli altri progetti, con tutte le regole (progetto assegnato e aperto,
    giorno, assenze, tetto da contratto, massimo del progetto). Con un errore non si salva nulla: 400 con
    l'errore di ogni cella in `campi`. Fasce con origine `INTERFACCIA`;
  - mesi futuri, chiusi, inseriti a mano o di prima di Copilota rifiutati;
  - la GET dice `oreNeiProgetti`;
  - il registro attività ha la voce della rotta nuova.
- Guida: README («Ore sui progetti dalla griglia», foto 90 e 91; «in cima alla scheda»), guida
  amministratori punto 7.
- **Verifica**: `server/__tests__/timesheet-griglia.test.ts` (6 test):
  - GET per mese;
  - ore in calendario dalle 08:00 con quadratura a 0, valore uguale senza cambi;
  - errori per cella (futuro, progetto non assegnato, tetto) senza salvare nulla;
  - mesi rifiutati; permessi.

  Giro dal vivo `scratchpad/prova_griglia_ore.mts` (porta 5298), il caso dell'immagine: 19 controlli ok.
  - Presenze 8 + 5 h PRG-001 + 3 h PRG-003 → quadratura 8:00 → 3:00 → 0:00 mentre si scrive.
  - Salvato: fasce 08:00–12:00, 13:00–14:00, 14:00–17:00.
  - 12 h → tetto da contratto in rosso, nulla salvato. 0 toglie. Telefono 390 px senza sbordi.

### Timesheet: PRES = ore giornaliere da contratto, massimo del giorno, festivi bloccati, pagamento dal vivo (12/12/2026 sera)

Richiesta: «Pagamento del mese, giorno per giorno (€) si deve aggiornare in automatico all'inserimento delle ore
e le ore nel riquadro Ore presenza (cartellino) sostituiscile con le ore giornaliere da contratto. rendi
impossibile inserire più ore di quelle massime e blocca le celle dei giorni festivi, sabati e domeniche»; poi
«fai le modifiche anche alla maschera excel che viene generata».

- **Calcolo comune** (`comune/timesheet.ts`):
  - riga PRES = ore settimanali ÷ 5 (`minutiMassimiGiorno`) nei giorni lavorativi, meno ferie, permessi e
    malattia; vuota in sabati, domeniche, festivi e fuori dal rapporto. Il cartellino (`PresenzaCartellino`)
    resta nel database ma non si usa più; la rotta `PUT /api/timesheet/:id/presenze` è tolta;
  - `chiudiMese` e `rigaConMinuti`: lo stesso calcolo di PRES, totali, quadratura e pagamento sul server e
    nell'interfaccia (mese «dal vivo» mentre si scrive); `TimesheetMese` ha `minutiGiorno` e `pagaCent`;
  - `erroriGiorniMeseAMano`: nei mesi a mano progetti + assenze del giorno ≤ ore da contratto, niente ore
    nei festivi e fuori rapporto (solo i giorni cambiati);
  - riepiloghi dell'anno: le ore da contratto contano solo nei mesi con dati.
- **Server**: `analizzaCalendario` (`server/servizi/timesheet-import.ts`) controlla il massimo del giorno =
  riga PRES (ore da contratto meno assenze approvate) prima delle altre regole, per griglia e import;
  `PUT /storico` rifiuta con 400 e celle in rosso; la riga PRES dei file importati dà solo un avviso.
  `valoreGrezzo` (`server/servizi/excel.ts`): una formula senza risultato salvato vale cella vuota
  (ExcelJS non salva il risultato 0).
- **Maschera ed Excel** (`server/servizi/timesheet-excel.ts`): C6 = ore giornaliere da contratto, riga PRES
  in formula `MAX(0,$C$6-assenze)`; celle gialle sbloccate, giorni bloccati in grigio (festivi, fine
  settimana, fuori rapporto, futuri nei mesi di Copilota); convalida Excel «Troppe ore nel giorno»
  (progetti + assenze ≤ C6); foglio protetto senza password. Etichette «ore da contratto» anche negli
  archivi; istruzioni aggiornate.
- **Interfaccia** (`src/componenti/TimesheetDipendente.tsx`): riga PRES in sola lettura con «8:00/g»;
  celle oltre il massimo ridotte alle ore che restano con un avviso giallo (anche incollando); giorni
  bloccati grigi con il motivo al passaggio del mouse; indicatori, totali, quadratura, pagamento giorno per
  giorno, peso dei progetti calcolati mentre si scrive; un solo pulsante «Salva le ore».
- Guida: README (PRES, massimo, festivi, pagamento dal vivo, mese a mano, maschera; foto 82, 83, 84 rifatte,
  91 sostituita da `91-timesheet-ore-massimo.png`, nuove 92 e 93), guida amministratori punto 7.
- **Verifica**: `npm run typecheck` ok; vitest 65 file, 443 test ok (nuovi: PRES con permesso, cessazione e
  part-time, `chiudiMese`, `erroriGiorniMeseAMano`, massimo con permesso nella griglia, festivo e massimo nel
  mese a mano, maschera protetta con convalida, avviso PRES all'import).

  Giro dal vivo `scratchpad/prova_griglia_ore.mts` (porta 5298), 33 controlli ok, 0 errori in console:
  - PRES 8:00, 6:00 con permesso di 2 ore, vuota nel festivo (cella grigia con il motivo);
  - quadratura 8:00 → 3:00 → 0:00 e pagamento del 2/12 330,00 € mentre si scrive, totali uguali dopo il
    salvataggio;
  - 10 → 8, giornata piena → cella vuota, incolla 5/5 → 5 e 3;
  - mese a mano di giugno: festivo bloccato, ferie 4 → 2;
  - maschera: C6 = 8, foglio protetto, convalida, festivo e futuri bloccati; telefono 390 px.

### Timesheet: ferie e permessi scritti nella griglia, come assenze approvate (12/12/2026 sera)

Richiesta: «sì, pubblica online e nelle shermate rendi inseribili i dati anche in ferie e permessi». Pubblicato
online prima (main 959b543: ore nei progetti, PRES da contratto, massimo, festivi bloccati, maschera), poi questo.

- **Server** (`server/servizi/timesheet-assenze.ts`, nuovo): `pianoAssenzeGriglia` trasforma le celle della riga
  ASS-01 in assenze della pagina Assenze: ore da contratto del giorno = FERIE, meno = PERMESSO (almeno 15 minuti),
  0 = niente. Assenze nuove APPROVATE da chi salva, nota «Scritta da HR nella griglia del timesheet»; un periodo
  di ferie con un giorno cambiato si divide (il primo pezzo tiene id, note e allegato); un'assenza di un giorno
  cambia tipo o durata sul posto; ferie nuove di fila (anche col fine settimana in mezzo) in un periodo solo.
  Errori per cella `F.<data>`: giorno non lavorativo, oltre le ore da contratto, permesso corto, malattia,
  richiesta in attesa, giorno già pieno di ore sui progetti.
- `analizzaOreGriglia` (`server/servizi/timesheet-import.ts`): analizza prima le assenze e rifà mese e regole
  delle ore con le assenze «dopo», così nello stesso salvataggio si tolgono ore e si mettono ferie (o il
  contrario); `salvaImportTimesheet` scrive le assenze nella stessa transazione delle fasce. `schemaOreGriglia`
  (`comune/timesheet.ts`) ha `assenze: [{data, minuti}]`. Rotta `PUT /api/timesheet/:id/ore` risponde anche
  `assenze` e cancella l'allegato delle assenze tolte (`rotteTimesheet` riceve la cartella dei file).
  `ContestoOre` (`server/servizi/regole-ore.ts`) usa il tipo ristretto `AssenzaIntera`.
- **Interfaccia** (`src/componenti/TimesheetDipendente.tsx`): riga «Ferie e permessi» scrivibile nei mesi di
  Copilota, ogni giorno lavorativo anche futuro; massimo del giorno condiviso con i progetti (celle ridotte con
  avviso), PRES, quadratura, pagamento e indicatori dal vivo; incolla; malattia di sola lettura.
- Guida: README «Ferie e permessi dalla griglia» con la foto 94; guida amministratori punto 7.
- **Verifica**: typecheck ok; `server/__tests__/timesheet-griglia.test.ts` 12 test (5 nuovi: ferie e permesso con
  le ore nello stesso salvataggio, periodo diviso e cambio sul posto, periodo unico, errori per cella senza
  salvare, mesi rifiutati). Giro dal vivo `scratchpad/prova_ferie_griglia.mts` (porta 5299) 20/20, 0 errori in
  console: festivo bloccato, malattia sola lettura, giorno pieno → cella vuota con avviso, ferie 10/12 → PRES
  vuota e 222,40 € nel pagamento, permesso 2 ore → PRES 6:00 e progetto fermato a 6, ferie future incollate,
  salvato FERIE 10, PERMESSO 11, FERIE 15→16, PERMESSO 17; 0 toglie; telefono 390 px.

### Timesheet del progetto: il timesheet dei dipendenti letto per progetto (12/12/2026 sera)

Richiesta: «aggiungi la possibilità di stampare tutte le schermate o importa il pulsante stampa riassuntiva su
esporta…», risposte «1c 2 tutto 3 trasponi il lavoro che abbiamo fatto per i dipendenti nei progetti per eseguire le
medesime operazioni ma sui progetti 4 c prevedi anche excel con formule». Questo è il blocco 1 (risposta 3); la
stampa riassuntiva di Esporta (PDF unico + Excel) e il pulsante Stampa su ogni schermata vengono dopo.

- **Calcolo** (`comune/timesheet-progetto.ts`, nuovo): `costruisciMeseProgetto` prende per ogni dipendente la riga
  del progetto dal suo `costruisciMese` (ore, tariffa, importo: costo del progetto e pagamenti tornano sempre, mesi
  a mano compresi), più `massimi` (riga PRES − altri progetti, non oltre le ore massime del progetto) e `bloccati`
  col motivo; `chiudiMeseProgetto` (ore e costo del giorno, progressivo, totali), `costruisciAnnoProgetto`,
  `costruisciAnniProgetto`; schemi `schemaOreProgetto` e `schemaTariffeProgetto`. In `comune/timesheet.ts` le regole
  dei periodi di tariffa sono diventate `controllaPeriodiTariffe` (per progetto o per dipendente) ed esportati
  `controllaGiorno` e `minutiGiorno`.
- **Server**: `caricaDatiTimesheetMolti` (`server/servizi/timesheet.ts`) carica più dipendenti con una query per
  tabella; `server/servizi/timesheet-progetto.ts` trova i dipendenti del progetto (assegnati, con ore, nei mesi a
  mano); `salvaPianiTimesheet` (`timesheet-import.ts`) salva più dipendenti in una transazione. Rotte
  `/api/timesheet-progetti` (`server/rotte/timesheet-progetti.ts`): GET, PUT ore (ogni dipendente passa da
  `analizzaOreGriglia`, errori per cella `D<dipendente>.<data>`, tutto o niente), PUT tariffe, GET excel. Registro
  attività per le due PUT. Excel (`server/servizi/timesheet-progetto-excel.ts`): Timesheet Progetto (SUM,
  SUMPRODUCT per il costo del giorno, progressivo), Riepilogo Sintetico col preventivo, Andamento Mensile collegato
  al foglio 1, Riepilogo Annuale collegato all'andamento; `bloccoMeseProgetto` servirà anche alla stampa riassuntiva.
- **Interfaccia**: `src/componenti/TimesheetProgetto.tsx` nella pagina del progetto (sezione «Timesheet e costi del
  progetto», pulsante «Timesheet» in testa): indicatori, griglia scrivibile col massimo e i giorni grigi, costi del
  giorno dal vivo, peso dei dipendenti, andamento, riepilogo per anno, tariffe. `TariffeProgetto.tsx` ora ha un
  modulo comune per le tariffe di un dipendente (per progetto) e di un progetto (per dipendente).
- Guida: README «Timesheet e costi del progetto» con le foto 95 e 96; guida amministratori punto 8.
- **Verifica**: typecheck ok; `server/__tests__/timesheet-progetto.test.ts` 9 test (stessi numeri dei timesheet dei
  dipendenti, massimo e bloccati, solo HR, ore scritte in calendario, oltre il massimo e non assegnato → 400 senza
  salvare nulla, mesi rifiutati, tariffe condivise, Excel con le formule); test del timesheet 47/47. Giro dal vivo
  `scratchpad/prova_timesheet_progetto.mts` (porta 5298) 18/18, 0 errori in console: festivo e futuro bloccati col
  motivo, 10 → 8 con avviso, costo dal vivo, incolla 8 e 6, salvate 3 celle in calendario dalle 08:00, Excel a
  quattro fogli, tariffa 31,50 nella griglia, gennaio 2027 senza celle, telefono 390 px.

### Stampa riassuntiva in Esporta (PDF + Excel con formule) e pulsante «Stampa» in ogni schermata (12/12/2026 sera)

Blocchi 2 e 3 della richiesta «aggiungi la possibilità di stampare tutte le schermate o importa il pulsante stampa
riassuntiva su esporta per stampare in automatico tutto sempre diviso per progetto e per dipendente» (risposte 1c:
tutte e due; 2 «tutto»: timesheet e pagamenti, estratto mensile, ore e costo per progetto; 4c: PDF unico dal server e
anche Excel con formule).

- **Dati** (`server/servizi/stampa-riassuntiva.ts`): `schemaStampaRiassuntiva` (da, a, dipendenteIds, progettoIds;
  mesi interi, al massimo 12), `caricaStampaRiassuntiva` sceglie progetti (scelti, o tutti quelli con ore nel periodo,
  ristretti ai dipendenti scelti) e dipendenti (scelti, o chi ha ore sui progetti scelti, o chi ha ore, assenze o mesi
  a mano), stima le pagine (oltre 600 → 400) e carica timesheet dei progetti, dei dipendenti ed estratti mensili.
  Nuovi `costruisciMesi` (`comune/timesheet.ts`) e `costruisciMesiProgetto` (`comune/timesheet-progetto.ts`): il
  riepilogo con una colonna per mese del periodo.
- **PDF** (`server/servizi/stampa-riassuntiva-pdf.ts`, libreria nuova **pdf-lib**, niente browser sul server: va
  anche su Vercel): A4 orizzontale, impaginatore con intestazione ripetuta, tabelle che si stringono e ripetono la
  testata a cambio pagina, «Pagina X di N»; indice con le pagine, poi per progetto riepilogo del periodo e timesheet di
  ogni mese, per dipendente riepilogo, timesheet e pagamenti ed estratto di ogni mese. Progressivi fermi a oggi.
- **Excel** (`server/servizi/stampa-riassuntiva-excel.ts`): foglio Indice (collegamenti ai fogli, ore e importi
  presi con formule dai riepiloghi), un foglio per progetto (riepilogo in alto con formule sui blocchi dei mesi,
  sotto `bloccoMeseProgetto` per mese), uno per dipendente (riepilogo, poi per mese `bloccoMeseDipendente` con PRES =
  MAX(0, ore da contratto − assenze), quadratura, pagamento del giorno con SUMPRODUCT, progressivo, ed estratto con le
  fasce). PRES e quadratura nel riepilogo puntano ai blocchi solo nei mesi con dati, come `riepiloga`.
- **Rotte**: POST `/api/esporta/stampa-riassuntiva/pdf` e `/excel` (solo HR, `server/rotte/esporta.ts`, ora riceve
  `oggi` da `app.ts`); registro attività «Stampa riassuntiva scaricata».
- **Interfaccia**: in Esporta il riquadro «Stampa riassuntiva» (mesi toccati, cosa entra, avviso oltre 12 mesi,
  pulsanti PDF ed Excel). In ogni schermata il pulsante **Stampa** nell'intestazione
  (`src/componenti/StampaSchermata.tsx`, `Layout.tsx`): mette la classe `stampa-schermata` su `<html>` e chiama la
  stampa; le regole in `src/index.css` valgono solo con quella classe (tabelle intere e strette, colonna ferma
  normale, intestazioni ripetute, riga «Copilota · pagina · stampata il … da …»), così le stampe dedicate già esistenti
  non cambiano.
- Guida: README «Stampare una schermata» (foto 98) e «Stampa riassuntiva: PDF ed Excel» (foto 97); guida
  amministratori punto 9.
- **Verifica**: typecheck e build ok; `server/__tests__/stampa-riassuntiva.test.ts` 5 test (scelte di progetti e
  dipendenti, stessi numeri dei timesheet, PDF vero con le pagine attese, Excel con indice collegato e formule sui
  blocchi, 400 oltre 12 mesi / date al contrario / periodo vuoto, 403 per i dipendenti); tutti i test 67 file / 462.
  Giro dal vivo `scratchpad/prova_stampa_riassuntiva.mts` 21/21, 0 errori in console (PDF di 48 pagine in 0,5 s per 3
  progetti e 5 dipendenti su 3 mesi, Excel a 9 fogli, solo un dipendente 12 pagine, 23 mesi bloccato, Stampa in 5
  pagine con la classe tolta dopo, telefono 390 px). Excel ricalcolato con LibreOffice (profilo con ricalcolo al
  caricamento): 3331 formule, 0 errori, 0 differenze; +10 ore in un mese di PRG-001 → indice +315 € (10 × 31,50).

### Timesheet: o ore lavorate o ferie/permessi; ferie nella maschera e celle rosse nell'import (12/12/2026 sera)

Richiesta: «ferie anche nella maschera. se ho inserito ore lavorate non devo poter inserire ferie o permessi. se nei
file caricati appare questa incongruenza segnala la cella in rosso».

- **Regola** (`comune/timesheet.ts`: `MESSAGGIO_ORE_E_FERIE`, `giorniOreEFerie`): un giorno ha o ore sui progetti o
  ferie/permessi. Vale nei due sensi, nella griglia del dipendente, nel mese a mano (`erroriGiorniMeseAMano`), nella
  griglia del progetto, nella maschera e nell'import. Solo sui giorni che cambiano: un giorno già così in Copilota
  (permesso approvato nella pagina Assenze in un giorno con ore) si segnala in rosso senza bloccare.
- **Server** (`server/servizi/timesheet-import.ts`): nuovo `analizzaMeseCalendario`, usato da griglia e import per i
  mesi gestiti da Copilota: prima ferie e permessi (`pianoAssenzeGriglia`, assenze approvate), poi la regola sulle
  celle scritte (errori su ferie e progetti di quel giorno), poi le regole delle ore (`analizzaCalendario`) sul mese
  rifatto con le assenze di dopo; `segnalaOreEFerie` per i giorni già così (avviso e `avvisiCelle`). `MeseAnalizzato`
  ha `erroriCelle` anche per il file (`R<riga Excel>.<data>`), `avvisiCelle`, `assenze` e `griglia` (il foglio come
  letto, per l'anteprima); il riepilogo conta i giorni di ferie. I piani delle assenze di più mesi si uniscono
  (`unisciPianiAssenze`: un periodo di ferie a cavallo cambiato in due fogli è un errore). Le assenze nate
  dall'import hanno la nota `NOTA_IMPORT_EXCEL` («Scritta da HR con l'import Excel del timesheet»,
  `timesheet-assenze.ts`). La conferma salva le assenze con chi importa come approvatore e cancella gli allegati
  delle assenze tolte; la risposta conta anche `assenze`.
- **Maschera** (`server/servizi/timesheet-excel.ts#coloraMaschera`): nei mesi di Copilota la riga ASS-01 è gialla
  (anche giorni futuri del mese, non i mesi futuri), la malattia resta grigia; la convalida aggiunge
  `OR(N(cella)=0, N(riga ferie)=0)` sulle ore e `OR(N(cella)=0, SUM(progetti)=0)` sulle ferie; formattazione
  condizionale rossa sui giorni con tutte e due.
- **Interfaccia**: `TimesheetDipendente.tsx` celle ferme grigie tratteggiate col motivo, celle rosse per i giorni già
  incongruenti, avviso incollando; `TimesheetProgetto.tsx` giorno di ferie/permesso fermo (`ferie` nella riga, motivo
  in `bloccati`), cella rossa se già incongruente; `ImportTimesheet.tsx` ferie che cambiano e `FoglioSegnato` (il
  foglio con lettere di colonna e numeri di riga di Excel, rosso = da correggere, giallo = già così).
- Guida: README (griglia, mese a mano, maschera, import, timesheet del progetto; foto 93, 94, 88 rifatte, 99
  nuova), amministratori punto 7.
- **Verifica**: typecheck e build ok; test aggiornati e nuovi (comune: regola e `giorniOreEFerie`; griglia: ore e
  ferie nello stesso giorno, scambio nello stesso salvataggio, permesso approvato; import: ASS-01 → assenze
  approvate con nota, errore con `R<riga>.<data>` e foglio, già così → avviso; maschera: convalida, ASS-01 sbloccata,
  formattazione condizionale; mese a mano; griglia del progetto); tutti i test 67 file. Giro dal vivo
  `scratchpad/prova_ore_ferie.mts` 23/23, 0 errori in console; maschera aperta con LibreOffice: rosso sui giorni
  giusti.

### Timesheet: ferie intere senza ore, permessi fino al contratto; calendario dei mesi; blocco nella pagina Assenze (12/12/2026 sera)

Richiesta: «1b 2b, quando clicco su dicembre nel foglio di timesheet apri un calendario per selezionare il mese che non
va a ritroso oltre il gennaio 2020, blocca anche nella pagina Assenze e pubblica». 1b = la pagina Assenze non colora
in rosso (resta com'è per la segnalazione); 2b = un permesso convive con le ore fino alle ore da contratto, solo le
ferie di tutto il giorno escludono le ore.

- **Regola 2b** (`comune/timesheet.ts`): `ferieIntere(ferie, massimo)` (ferie ≥ ore da contratto, o senza contratto
  ogni ferie) e `incongruenzaOreFerie(ferie, ore, massimo)` (ferie intere con ore → `MESSAGGIO_ORE_E_FERIE`; permesso
  + ore oltre il contratto → testo del permesso oltre); `giorniOreEFerie` prende il massimo. Nel mese a mano la regola
  delle ferie vale solo per le ferie intere, il resto lo copre il massimo del giorno.
- **Server**: `analizzaMeseCalendario` (`timesheet-import.ts`) dà errore su ferie intere scritte in un giorno lavorato,
  ore scritte in un giorno di ferie e permesso scritto che porta il giorno oltre il contratto; `segnalaOreEFerie` ha
  il testo per giorno. Maschera (`timesheet-excel.ts`): con C6 la convalida è solo `progetti + assenze ≤ C6` (basta
  per le ferie intere), senza C6 resta l'esclusione; formattazione rossa solo quando i due insieme passano C6.
  Griglia del progetto (`comune/timesheet-progetto.ts`): il permesso non ferma più la cella (il massimo del giorno lo
  copre), senza contratto le ferie fermano il giorno.
- **Pagina Assenze** (`server/rotte/assenze.ts#controllaOreNelPeriodo`): il controllo delle ore vale già alla
  richiesta di ferie e permessi (prima solo all'approvazione); ferie in giorni con ore → 409 sul campo `dataInizio`;
  permesso con ore oltre il contratto → 409 sul campo `minutiPermesso` col massimo possibile. La malattia resta
  controllata all'approvazione. Il modulo (`SchedaAssenza.tsx`) mostra già messaggio e campo.
- **Calendario dei mesi** (`src/componenti/SceltaMese.tsx`, nuovo): clic sul nome del mese nel timesheet del
  dipendente e del progetto → finestra con anno e 12 mesi, da gennaio 2020 (`MESE_MINIMO` da `DATA_MINIMA`) fino
  all'anno dopo oggi; Esc o clic fuori la chiude; disattivato con modifiche non salvate. Anche «Mese prima» si ferma
  a gennaio 2020.
- **Interfaccia**: `TimesheetDipendente.tsx` ferma le ore in un giorno di ferie intere e le ferie in un giorno pieno,
  il permesso si ferma alle ore libere (e le ore alle ore da contratto meno il permesso) con l'avviso giallo;
  `TimesheetProgetto.tsx` rosso solo per i giorni oltre il massimo con ferie.
- Guida: README (calendario dei mesi con foto 100, regola nella griglia, maschera, import, progetto; richiesta di
  assenza con foto 101; HR Assenze), amministratori punto 7; foto 93, 94, 88, 99 rifatte.
- **Verifica**: typecheck e build ok; test aggiornati e nuovi (comune: `incongruenzaOreFerie`; griglia: ferie intere,
  permesso oltre e permesso con ore; import e maschera: convalida, formattazione, errori, già così; progetto: permesso
  fino a 6:00 e ferie intere ferme; assenze: ferie alla richiesta e permesso oltre il contratto → 409, nel contratto →
  201 e approvato) — 67 file, 471 test. Giro dal vivo `scratchpad/prova_2b.mts` 34/34, 0 errori in console;
  maschera vista con LibreOffice: rosso su 1, 4, 7, 10, non sull'11 (permesso 2 + 6 ore).

### Pagina del progetto come la scheda dipendente: «Modifica dati» in alto, preventivo nei dati, riepilogo in fondo (12/12/2026 sera)

Richiesta: «queste informazioni una volta inserite alla creazione del progetto poi devono essere visualizzate come
riassunto a piè di pagina e modificate tramite pulsante in alto come per modifica info dipendente», risposte 1b (anche
il preventivo nei dati), 2b (riepilogo in fondo e riga breve in testa), 3b («Chiudi progetto» in alto), 4a (riepilogo
anche per il dipendente).

- **Pagina** (`src/pagine/SchedaProgetto.tsx`): due viste come `SchedaDipendente.tsx`: `/progetti/:id` e
  `/progetti/:id?vista=dati` (solo HR; `daPagina` nello stato della cronologia per tornare con un passo indietro).
  In alto «Modifica dati» e «Chiudi progetto» (conferma, salva i dati con lo stato CHIUSO); esito in cima. Il
  riquadro «Dati del progetto» esce dalla colonna di sinistra e diventa `RiepilogoProgetto` in fondo (`#dati-progetto`),
  con preventivo per HR. `corpoDaModulo` costruisce il corpo (euro all'italiana con `centesimiDaEuro`) e lo controlla
  con `schemaProgetto`.
- **Schema** (`comune/schemi.ts`): `schemaProgetto` ha `preventivoManodoperaCent` e `preventivoOre` facoltativi:
  chiave assente = invariato (import massivo, client vecchi), '' = tolto. La rotta `PUT /api/costi-progetti/:id/preventivo`
  resta per compatibilità.
- **Costo della manodopera** (`CostoManodopera.tsx`): niente più modulo, il preventivo si legge con il rimando a
  «Modifica dati».
- Guida: README (I miei progetti, pagina del progetto, dati, costo; foto 26, 28, 54 rifatte, 102 e 103 nuove),
  amministratori «Creare un progetto».
- **Verifica**: typecheck e build ok; test nuovi in `progetti-giorno17.test.ts` (preventivo alla creazione e in
  modifica, salvataggio senza chiavi che non lo tocca, vuoto che lo toglie, 400 sui campi, dipendente 403 e senza
  preventivo). Giro dal vivo `scratchpad/prova_progetto_dati.mts` 20/20, 0 errori in console.

### Malattia e infortunio dal timesheet con la password di HR; infortunio tipo a sé (12/12/2026 sera)

Richiesta: «nei dipendenti malattie e infortuni devono poter essere inseriti dal timesheet ma alla chiusura chiedi la
convalida con la password del hr che sta lavorando in quel momento», risposte 1c (password a «Salva le ore» quando
malattia o infortunio cambiano e a «Chiudi mese»), 2a (protocollo facoltativo nella stessa finestra), 3a (ASS-02 e
ASS-03 scrivibili anche nella maschera, password a «Conferma import»), 4b (infortunio tipo di assenza a sé, riga
ASS-03 e conteggi suoi).

- **Tipo INFORTUNIO** (`prisma/schema.prisma`, `comune/assenze.ts`): enum, etichetta, `assenzaSanitaria(tipo)` per
  le regole comuni a malattia e infortunio (giornata intera, protocollo, niente note), `schemaProtocollo` condiviso.
  Estratti, stampa riassuntiva, riepiloghi (sigla IN, viola), presenze, calendario, avvisi, import massivo e
  report del consulente (colonna «Infortunio (giorni)» dopo la malattia: le colonne dopo si spostano di una).
- **Griglia** (`comune/timesheet.ts`, `server/servizi/timesheet-assenze.ts`): righe ASS-02 Malattia e ASS-03
  Infortunio; celle `M.<data>`/`I.<data>` con `voce` nel corpo di PUT /ore. `pianoAssenzeTimesheet` concatena le voci
  con l'occupazione incrociata (un giorno sanitario non prende ore né altre assenze); sanitarie solo 0 o giornata
  intera; giorni consecutivi in un periodo, il protocollo si copia sui pezzi di un periodo diviso.
- **Convalida di HR** (`server/auth/convalida.ts`, nuovo): `creaConvalida(prisma, limitatore)` → senza password
  428 `{serveConvalida, conferma:{cambi, periodi}}`, sbagliata 400 `passwordHr` + registro NEGATO (limitatore
  `convalida|<id>`, lo stesso dell'accesso), giusta registro «Convalida HR con password» OK con cosa si convalida.
  `ErroreHttp` ha `dati` aggiunti al corpo JSON. Griglia: `convalida:{password, protocolli}` nel corpo; import:
  intestazione `X-Convalida-Hr` (JSON in `encodeURIComponent`) perché il corpo è il file; chiusura del mese:
  `{mese, password}` sempre, con l'elenco `malattieInfortuni` nel controllo.
- **Maschera e import** (`timesheet-excel.ts`, `timesheet-import.ts`): ASS-02/ASS-03 gialle nei mesi di Copilota,
  convalida `AND(somma ≤ C6, OR(N(x)=0, N(x)=C6))`, rosso per sanitarie con altro; l'import le legge come la griglia,
  errori sulle celle, `conferma` nell'esito per aprire la finestra.
- **Interfaccia**: `ConvalidaHr.tsx` (nuovo: periodi nuovi con protocollo, giorni tolti, password; errore di password
  nella finestra), `TimesheetDipendente.tsx` (celle sanitarie che diventano le ore da contratto con avviso, celle
  ferme nei giorni occupati, celle vuote dei progetti ferme nei giorni di malattia/infortunio), `ImportTimesheet.tsx`,
  `ChiusuraMese.tsx` (elenco e password), `SchedaAssenza.tsx` (tipo Infortunio col protocollo). Pagina Assenze e
  mese a mano senza password (la convalida arriva alla chiusura del mese).
- Guida: README (richiesta di infortunio foto 107, griglia foto 104 e 105, maschera, import foto 106, Assenze HR,
  chiusura del mese foto 108, legende), amministratori (fine mese, timesheet, regole).
- **Verifica**: typecheck e build ok; `server/__tests__/timesheet-malattia.test.ts` nuovo (428/400/200 con protocollo
  e registro, regole, periodo diviso, solo HR, totali dell'estratto, maschera con l'intestazione, malattia parziale),
  aggiornati mesi-chiusi (428/400/201 e registro), report-consulente, timesheet-import, comune — 68 file, 480 test.
  Giro dal vivo `scratchpad/prova_malattia.mts` 30/30, 0 errori in console.

### Controllo di sicurezza sul lavoro del 12/12: «Riapri mese» con la password (12/12/2026 sera)

Richiesta: «fai un controllo per trovare delle falle di sicurezza e sistema tutto». Riviste le rotte nuove del
12/12 (timesheet, timesheet dei progetti, stampa riassuntiva, mesi chiusi, convalida): tutte solo HR, password mai
nel registro, limitatore sui tentativi, lunghezze limitate.
- **Falla corretta**: `DELETE /api/mesi-chiusi/:mese` riapriva senza password un mese chiuso con la password; ora
  passa da `convalida` (corpo `{password}`: 428 senza, 400 sbagliata, registro «Riapertura di …»). `ChiusuraMese.tsx`
  apre una finestra con la password al posto della conferma del browser; `api.delete` accetta un corpo.
- **Restano, da decidere**: la pagina Assenze e l'import massivo registrano malattia e infortunio approvati senza
  password (si convalidano alla chiusura del mese); `npm audit` segnala `unzipper` e `glob` dentro ExcelJS, senza
  correzione che non rompa ExcelJS (i file Excel li carica solo HR).
- **Verifica**: typecheck ok; test di mesi-chiusi esteso (428/400/200 alla riapertura); 480 test ok.

### Controllo di sicurezza della versione online: tre revisioni indipendenti e correzioni (12/12/2026 sera)

Richiesta: «controlla copilota nella parte online e chiudi le falle di sicurezza». Sito provato da fuori (senza
login ogni /api risponde 401, guardia CSRF, CSP, HSTS, nessun file del server raggiungibile, credenziali di esempio
del seed rifiutate, nessun segreto nel bundle, variabili di Vercel a posto: niente LOGBOOK_DATI_DEMO né
LOGBOOK_ADMIN_REIMPOSTA) e codice riletto da tre revisori separati (accesso e sessioni; permessi di ogni rotta; file,
Excel, email, interfaccia). Nessuna falla grave: nessun modo di entrare senza credenziali, di leggere dati altrui o
paghe, di diventare amministratore. Corretti i punti medi e bassi confermati:

- **Registro attività** (`servizi/registro.ts`): al massimo 30 righe NEGATO per utente ogni 10 minuti; prima un
  dipendente collegato poteva riempire il database ripetendo una richiesta vietata.
- **Email a raffica** (`servizi/avvisi.ts`): al massimo 10 email «nuova richiesta» per dipendente in 24 ore (prima:
  chiedi e ritira in ciclo, senza limite, dalla stessa casella dei codici di accesso); la nota del dipendente va su
  una riga fra virgolette, non può imitare il piede dell'email.
- **Blocco dell'account da fuori** (`rotte/auth.ts`): chi entra da un PC fidato dell'account ha un conto a parte
  (`account-fidato|<nome>`): 31 password sbagliate di un estraneo non chiudono più fuori l'amministratore dal suo PC.
  `reimpostaAdmin` azzera i blocchi di quel nome e toglie i PC fidati; il cambio di ruolo toglie i PC fidati.
- **Password dimenticata** (`rotte/auth.ts`): un solo messaggio per codice sbagliato, scaduto o nome inventato (prima
  si capiva quali nomi utente esistono); il motivo preciso resta nel registro.
- **Mesi chiusi**: «Carica festività nazionali» salta i mesi chiusi (`servizi/festivita.ts`, risposta con `saltate`);
  l'elenco dei mesi chiusi non dà al dipendente il nome utente di chi ha chiuso.
- **Caposquadra** (`rotte/squadra.ts`): la lettura della giornata vale solo nella finestra dei giorni scrivibili
  (prima, cambiando la data, tutto lo storico degli orari della squadra).
- **Allegati** (`servizi/archivio-file.ts#eliminaFile`): un file ancora collegato a un'altra scheda non si cancella
  (due richieste insieme potevano collegarlo a un'assenza e a una nota spese, e ritirando la prima spariva lo
  scontrino di una nota approvata).
- **Documenti del progetto**: commessa e collegamenti SkyTower solo a HR. **Excel**: i nomi dei fogli reggono
  apostrofi in testa o in coda e nomi uguali a parte le maiuscole (prima un solo nome dava errore 500 all'export).
- **Guida**: tolti i nomi dei proprietari (la guida è nei file pubblici del sito).
- **Restano, dichiarati**: malattia e infortunio approvati dalla pagina Assenze e dall'import massivo senza
  password (convalida alla chiusura del mese: scelta da confermare); codice a 6 cifre della password dimenticata
  (indovinabile solo in anni, con email alla vittima); tetto dei file in sospeso non atomico; `.p7m` ammesso negli
  allegati (richiesto per la firma digitale); `npm audit` su `unzipper`/`glob` dentro ExcelJS; nomi utente di HR
  visibili al dipendente in «Approvata da …» (voluto).
- **Verifica**: `server/__tests__/sicurezza-1212.test.ts` nuovo (8 test, uno per correzione); typecheck ok; 69 file,
  488 test.

### Convalida di HR con la password anche dalla pagina Assenze e dall'import massivo (14/12/2026)

Richiesta: «1b e pubblica», cioè il punto rimasto aperto dal controllo di sicurezza: malattia e infortunio
approvati si salvavano senza password dalla pagina Assenze e dall'import massivo (da un PC lasciato aperto
bastava un clic). Ora passano dalla stessa convalida del timesheet e della chiusura del mese
(`server/auth/convalida.ts`: 428 senza password, 400 `campi.passwordHr` se sbagliata, blocco dei tentativi,
registro «Convalida HR con password» OK/NEGATO).
- **Assenze** (`server/rotte/assenze.ts`, `convalidaSanitaria`): `password` nel corpo per POST già approvata,
  `POST /:id/decisione` (approvare, o rifiutare un'assenza già approvata), PUT e DELETE di una malattia o un
  infortunio approvati (anche quando un'assenza approvata lo diventa o smette di esserlo). Niente password per
  ferie, permessi, richieste in attesa e rifiuto di una richiesta in attesa. La convalida è l'ultimo controllo.
- **Import massivo** (`server/rotte/import-massivo.ts`, `server/servizi/import-massivo.ts`): `password` nel JSON
  di `/conferma` e `/documento/conferma`; le anteprime e gli esiti dicono quante malattie e infortuni si
  salverebbero (`sanitarie`). Nel documento intero la password si controlla prima della transazione; senza
  password la transazione si annulla e la risposta è 428 (`serveConvalida`), niente salvato.
- **Interfaccia**: finestra nuova `src/componenti/PasswordHr.tsx`, usata da `SchedaAssenza.tsx` (registra,
  salva, approva, rifiuta, elimina), `DecisioneRapida.tsx` («Approva» in «Da approvare» e Dashboard) e
  `ImportMassivo.tsx` («Salva» e «Salva tutto il documento»).
- **Guida**: testo e foto 109, 110, 111; voce nuova nell'Aiuto dell'import massivo.
- **Verifica**: `server/__tests__/convalida-assenze.test.ts` nuovo (10 test); typecheck ok; 70 file, 498 test;
  prova dal vivo nel browser 25/25 (`prova_convalida_assenze.mts`), nessun errore in console.

### «Paga lorda» diventa «Costo lordo» (14/12/2026)

Richiesta: «modifica da paga lorda a costo lordo». La cifra è il costo aziendale all'ora, non la paga in busta;
«Paga netta» resta com'è. Cambiano **solo i testi**: periodo di paga (`PagheDipendente.tsx`, messaggi di
`comune/paghe.ts`), colonna «Costo lordo in corso» in Dipendenti, tariffe, timesheet del dipendente e del progetto,
grafici, stampa del progetto, intestazioni degli Excel (estratto del mese, report, foglio «Paghe») e dei PDF.
- **Nomi tecnici invariati** (`lordoCent`, `pagaLorda`, `costoOrarioLordoCent`): nessuna migrazione, API e JSON
  identici. Nell'import massivo la colonna si chiama «Costo lordo €/h», ma «Paga lorda €/h» resta fra gli alias: i
  modelli già compilati si importano ancora.
- Guida con le foto rifatte (584243a). **Verifica**: typecheck, 498 test, build; prova dal vivo, 0 errori in console.

### Riga «% sul totale del mese» nel pagamento giorno per giorno (14/12/2026)

Richiesta: nella scheda dipendente, in «Pagamento del mese, giorno per giorno», la percentuale di ogni giorno sul
totale del mese. Riga nuova «%» fra «Totale pagamento maturato» e «Progressivo cumulato», un decimale, 100% in
fondo; calcolo in `comune/timesheet.ts#quotaDelMese` (vuota se il mese o il giorno non hanno importo, niente
divisioni per zero). Usa il mese «dal vivo»: si ricalcola mentre si scrivono le ore. Solo a schermo (l'Excel del
timesheet si reimporta e le sue righe sono contate dall'import).
- **Verifica**: test di `quotaDelMese`; 499 test; prova dal vivo (1/12 = 23,9%, poi 19,6% dopo 8 ore scritte il 2/12).

### Mesi e anni senza dati a 0 nell'andamento e nel riepilogo annuale (14/12/2026)

Richiesta: «sui mesi che non abbiamo a sistema nel riepilogo annuale deve segnare 0». Prima la cella restava
vuota; ora scrive 0,00 € o 0:00 a schermo (andamento mese per mese e riepilogo per anno, del dipendente e del
progetto, compreso il costo medio orario) e negli Excel (fogli «Andamento Mensile» e «Riepilogo Annuale», nuovo
`FORMATO_ORE_CON_ZERO`; foglio dei periodi del progetto). Archivi e griglie dei giorni restano come prima (cella
vuota = nessuna ora). Nota: ExcelJS non salva un risultato di formula uguale a 0; il valore compare all'apertura
grazie a `fullCalcOnLoad`.
- **Verifica**: test nuovi su dipendente e progetto; 499 test; prova dal vivo (gennaio 2026 senza dati = 0,00 €).

### Ore da contratto ripartite da lunedì a venerdì (14/12/2026)

Richiesta di HR: «le ore vanno al massimo 8 e con meno di 40 ore settimanali devo poter configurare manualmente
(es. 5+5+6+7+7), mantenendo sempre un numero intero». Risposte 1a (ripartizione automatica modificabile), 2a (vale
anche nei mesi passati), 3a (il massimo del giorno è la sua quota), 4b (niente colonna nuova nell'import massivo).
- **Regole** in `comune/orario-contratto.ts`: ore settimanali intere da 1 a 40, al massimo 8 al giorno,
  ripartizione automatica a parti uguali con le ore in più sui primi giorni (36 → 8+7+7+7+7), lettura e scrittura
  del testo «5+5+6+7+7», controllo della somma.
- **Database**: campo nuovo `Dipendente.oreGiorni` (migrazione `20261214120000_ripartizione_ore`; null =
  automatica, e se la ripartizione scritta è uguale all'automatica si salva null).
- **Server**: il massimo del giorno (`erroreTettoGiorno`, ora con la data) vale in tutte le strade che scrivono ore
  (calendario, squadra, timbrature, orario generale, import, timesheet); ferie, permessi, malattia e infortunio
  valgono le ore di quel giorno; ore attese per giorno in riepiloghi, report, file del consulente, dashboard,
  andamento e stampa riassuntiva. Excel del timesheet e maschera: con giorni diversi la riga 3 ha le ore di ogni
  giorno e PRES, convalida e celle rosse leggono `X$3` (a giorni uguali il foglio resta com'era).
- **Interfaccia**: nella scheda del dipendente, sotto le ore settimanali, cinque caselle Lun-Ven con la somma
  accanto e «Torna automatica»; nel timesheet accanto a PRES «8:00/g» o «5+5+6+7+7».
- I dipendenti con ore non intere o oltre 40 si correggono al prossimo salvataggio della scheda.
- **Verifica**: `comune/__tests__/orario-contratto.test.ts` (12 test) e casi nuovi nei test di timesheet e
  anagrafiche; 71 file, 514 test; prova dal vivo 18/18 (venerdì 8 ore rifiutate col massimo a 7).

### Riepilogo per anno dal 2020 e selettore degli anni (14/12/2026)

Richiesta: «sul riepilogo per anno devo poter vedere anche gli anni passati segnati come 0 e poter decidere quali
anni vedere». Risposte 1a (anni dal 2020), 2a (un pulsante per anno), 4a (solo a schermo: gli Excel hanno sempre
tutti gli anni).
- `costruisciAnni` e `costruisciAnniProgetto` partono da `PRIMO_ANNO_RIEPILOGO` (2020); gli anni prima dei dati
  sono a 0 senza calcolare mesi a vuoto; `TotaliPeriodo.conDati` dice se l'anno ha dati. `scegliPeriodi` rifà
  totale, media e progressivo sulle sole colonne scelte.
- `src/componenti/SceltaAnni.tsx`: un pulsante per anno, «Tutti», «Solo anni con dati»; all'apertura gli anni con
  dati; la scelta resta nel browser per scheda (localStorage `logbook.riepilogoAnni.<dipendente|progetto>.<id>`).
- Nel progetto il selettore è durato poco: dalla sera dello stesso giorno il riepilogo per anno del progetto è la
  sezione «Totale per anno» in cima alla pagina, con tutti gli anni (vedi sotto). Nel dipendente resta.
- **Verifica**: 515 test; prova dal vivo 19/19.

### Colonna «% sul mese» nel pagamento e nei costi del mese (14/12/2026)

Richiesta: «in Pagamento del mese, giorno per giorno dammi il tot in valore assoluto e %». Risposte 1a (colonna
accanto al totale in €), 2a (un decimale), 3b (anche negli Excel, con la formula), 4b (anche nel progetto).
- **Schermo**: nella scheda dipendente colonna «% sul mese» dopo Ore e Pagamento (quota di ogni progetto, assenza e
  subtotale sul totale del mese, totale 100,0%); nel timesheet del progetto la stessa colonna per ogni dipendente
  sul costo del mese. `IntestazioneGiorni` e `RigaTotale` accettano una terza colonna facoltativa.
- **Excel**: foglio «Riepilogo Pagamento» con l'ultima colonna «% sul totale del mese» =
  `IF($X$tot>0,Xriga/$X$tot,"")` (formato con lo zero nascosto); nel blocco del mese del progetto «% sul costo del
  mese», anche negli Excel della stampa riassuntiva.
- Guida con la foto 115. **Verifica**: 515 test; prova dal vivo 16/16. Pubblicato online (main 5d6b207).

### Totale per anno in cima al progetto e metriche dei dipendenti in PDF ed Excel (14/12/2026)

Richiesta: «da inserire nei progetti e non nella scheda dipendente il totale per anno con gli anni in sequenza e
dopo gli export con le metriche dei dipendenti per poter creare il PDF da stampare per ognuno di loro con una
metrica o tabella per pagina». Risposte 1a (sezione propria in cima al progetto, dipendente × anno), 2b (la scheda
dipendente resta com'è), 3a (anni sempre tutti in fila dal 2020, nessun selettore), 4c (PDF dal progetto e da
Esporta).
- **Pagina del progetto** (solo HR): `src/componenti/TotalePerAnnoProgetto.tsx` sotto gli indicatori, una riga per
  dipendente con ore sul progetto, una colonna per anno dal 2020 (costo sopra, ore sotto), totale del progetto,
  costo medio orario e dipendenti con ore; si ricarica dopo «Salva le ore» e dopo le tariffe (prop `onCambio` di
  `TimesheetProgetto`). Nel timesheet del progetto il vecchio riepilogo per anno è tolto (resta il rimando «vai al
  totale per anno»). Rotta `GET /api/timesheet-progetti/:id/anni`.
- **PDF** (`server/servizi/metriche-dipendenti-pdf.ts`): indice, dal progetto la pagina del totale per anno del
  progetto, poi quattro pagine per dipendente con una tabella ciascuna: totale per anno; ore e costo per progetto
  anno per anno; mese per mese (dell'anno scelto dal progetto, del periodo da Esporta); presenze e assenze con la
  copertura del contratto. Limite di 600 pagine.
- **Excel** (`metriche-dipendenti-excel.ts`): le stesse tabelle in un foglio per dipendente, tenute insieme da
  formule (cambiando un costo nella seconda tabella si rifanno totale per anno, foglio «Totale per anno» del
  progetto e indice), interruzioni di pagina fra le tabelle, A4 orizzontale.
- **Rotte**: `GET /api/timesheet-progetti/:id/metriche/pdf|excel?anno=AAAA` (dipendenti con ore sul progetto) e
  `POST /api/esporta/metriche/pdf|excel` (stessi filtri e stesso limite di 12 mesi della stampa riassuntiva,
  tutti i progetti; la scelta dei coinvolti è `coinvoltiNelPeriodo` di `stampa-riassuntiva.ts`).
- Guida: README (foto 116, 117, 118) e amministratori (punti 8 e 10).
- **Verifica**: `server/__tests__/metriche-dipendenti.test.ts` (8 test); typecheck; 72 file, 523 test; prova dal
  vivo 22/22 (Excel ricalcolati con LibreOffice: 0 differenze, 0 errori). Pubblicato online (main b640657).

> Dal 15/12 il lavoro su Copilota è fatto direttamente su `main` (il ramo che pubblica su Vercel). Il 22/12 `main` è
> stato unito nel ramo `feat/estrazione-dms` (merge `656b86b`): i commit qui sotto ora ci sono anche lì.

### Correzioni dalla caccia ai bug (15/12/2026)

Giro di ricerca dei difetti su tutto Copilota, un commit solo (main `587b615`).
- **Ore e permessi**: ore + permesso approvato entro le ore da contratto su ogni percorso (calendario, blocchi,
  caposquadra, timbrature, orari generali, import Excel, import massivo).
- **Assenze**: permessi dello stesso giorno sommati, niente giorni non lavorativi, niente periodi fuori dal rapporto di
  lavoro; dipendente inesistente = 400.
- **Caposquadra e convalida**: togliere ore da un giorno oltre il tetto resta possibile; «Scarta» rispetta mesi chiusi
  e giorni proponibili; il salvataggio della giornata di HR tiene id e origine delle fasce.
- **Timesheet**: totale del mese = importo esatto arrotondato una volta sola (coincide col progressivo e con Excel);
  maschera reimportabile anche con ripartizione non uniforme.
- **Excel**: niente #VALORE! con una riga sola, file del consulente con h:mm esatte, mesi vuoti senza ore da
  contratto, date con l'ora nel giorno giusto.
- **Accessi**: file e documentazione di HR chiusi a un amministratore tornato dipendente (colonna
  `DocumentoProgetto.daHr`), password nuova di HR toglie il blocco dei tentativi, Excel/PDF scaricati nel registro
  attività, password al massimo 200 caratteri.
- **Errori interni diventati 400/404/502**: id enormi, mesi fuori intervallo, date impossibili, risposta non valida
  di SkyTower, riferimenti inesistenti (P2003).
- **Verifica**: `correzioni-1512.test.ts` (14 prove), tre test delle formule Excel aggiornati.

### Password del Portale anche in Copilota (17/12/2026)

Decisione dell'utente: «le password inserite sul portale devono valere ovunque l'utente sia autorizzato ad entrare»
(supera la scelta del 23/11 di un login proprio e scollegato).
- `server/auth/password-portale.ts`: se la password non è quella dell'account di Copilota, il server chiede al
  Portale (`POST /api/verifica-password` con `X-Suite-Token`, app `logbook`). Si entra solo con lo **stesso nome
  utente** di un account attivo di Copilota; ruoli, permessi e codice via email degli amministratori restano di
  Copilota. Registro attività: «Accesso riuscito con la password del Portale».
- Variabili: `LOGBOOK_PASSWORD_PORTALE=0` la spegne, `COSEDIL_PORTAL` (predefinito `http://127.0.0.1:8080`); anche
  `COSEDIL_SSO=off`. Senza token della suite (fuori dalla suite, Vercel) è spenta.
- **Verifica**: `password-portale.test.ts` (8 test); 545 test; prova dal vivo contro il Portale locale (main `20ee7f4`).

### Copilota online: biglietto d'ingresso e password del Portale (18/12/2026)

Su Vercel Copilota non raggiunge il Portale: si capovolge il verso (contratto in `shared/suite/CONTRATTI.md` § 13).
- `server/auth/portale-online.ts`: apre le buste firmate dal Portale con la chiave pubblica in
  `PORTALE_CHIAVE_PUBBLICA` (Ed25519). `GET /accesso/portale?b=<biglietto>`: ingresso già entrati, 60 secondi, una
  volta sola. `POST /api/portale/utenti`: copia degli utenti consegnata dal Portale, salvata in `Impostazione`
  (chiave `portale.utenti`, nessuna migrazione); il login la usa al posto della chiamata al Portale.
- **Proprietario della suite = proprietario di Copilota** (decisione del 18/12): la copia porta il segno
  `proprietario`, che apre l'account di `LOGBOOK_PROPRIETARIO`; con più proprietari sceglie
  `LOGBOOK_PROPRIETARIO_PORTALE`. Se non si sa quale account aprire, la pagina di rifiuto dice quale variabile
  sistemare.
- **Revisione di sicurezza dello stesso giorno**: password cambiata nel Portale o persona tolta dall'elenco → sessioni
  chiuse e PC fidati dimenticati; nomi inesistenti con lo stesso tempo di risposta (scrypt su impronta finta);
  richieste che modificano dati partite da un altro sito (`Sec-Fetch-Site: cross-site`) → 403.
- Il Portale non crea account in Copilota; un amministratore da un PC non fidato passa comunque dal codice via email.
- Guida: `docs/vercel.md`. **Verifica**: `portale-online.test.ts` (14 prove); 561 test (main `c78d8b2`, `561dc64`,
  `2fbc218`, `895c519`, `fedf017`, `c714df6`).

### Codici via email: log e indirizzo per gli account senza scheda (22/12/2026)

Su Vercel non si capiva perché una mail di «Password dimenticata» non arrivava (indirizzi dei proprietari scambiati in
`LOGBOOK_PROPRIETARIO_EMAIL`).
- Righe di log per ogni richiesta di codice: inviato (indirizzo mascherato), account inesistente o disattivato,
  account senza indirizzo, limite orario. Il codice non si scrive mai (main `847d2c4`).
- Nuova variabile `LOGBOOK_EMAIL_ACCOUNT` (coppie `nome-utente:indirizzo`) per gli account senza scheda dipendente;
  l'email della scheda viene prima. Sta nell'ambiente e non nell'interfaccia, così nessuno può dirottare il codice
  di un altro (main `51ae0ba`).
- Gli account elencati lì valgono solo per «Password dimenticata»: entrano con la sola password, senza codice
  all'accesso (main `6b834b4`).

### Codice fiscale facoltativo in anagrafica (28/12/2026)

- Scheda e import massivo si salvano senza codice fiscale (vuoto = NULL); se scritto resta controllato e unico.
- Omonimi senza codice distinti dalla matricola; l'import riconosce «già presente» da numero di matricola + nome.
- Migrazione `20261228120000_codice_fiscale_facoltativo` (SQLite ricrea la tabella; su Vercel la fa `prisma db push`).
- **Verifica**: `codice-fiscale-facoltativo.test.ts`; migrazione provata su un database con dati, conteggi invariati.
