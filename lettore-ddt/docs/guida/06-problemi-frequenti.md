<!-- "><(((º> sabusabu <º)))>< -->
# 6. Problemi frequenti e messaggi

[← Indice](README.md)

| Messaggio o situazione | Cosa significa | Cosa fare |
|---|---|---|
| Vengo mandato alla pagina di login del Portale / *"Accesso richiesto: entra dal Portale Suite Cosedil"* | Il Lettore DDT si apre solo dal Portale | Entra nel Portale e clicca la scheda Lettore DDT ([guida del Portale](../../../portale/docs/guida/README.md)) |
| Nel Portale non c'è la scheda DDT e Magazzino | Non sei abilitato né al Lettore DDT né al Magazzino | Chiedi l'abilitazione all'amministratore del Portale |
| Si apre la finestra **In che commessa lavori?** | È l'inizio della sessione: la commessa si sceglie una volta | Scegli la commessa e **CONFERMA**; la cambi quando vuoi da **CAMBIA COMMESSA** nella barra in alto |
| *"Il registro delle commesse della suite è vuoto"* | Nel Portale non ci sono ancora commesse | Chiedi a un amministratore di aggiungerle (*Portale › Commesse*); intanto **CONTINUA** lavora nella cartella del tuo account |
| *"Il magazzino li registrerà appena acceso"* | In quel momento il Magazzino non rispondeva | Niente: i carichi li prende da solo appena riparte (al massimo dopo due minuti) |
| *"Sto avviando il magazzino…"* (sezione Magazzino) | Il Magazzino si sta accendendo | Aspetta qualche secondo: la pagina si ricarica da sola |
| *"Il magazzino non è acceso. Avvisa un amministratore."* | Il Magazzino non parte da solo su questo server | Avvisa l'amministratore di sistema (capitolo 7) |
| **Credenziali non valide** | Solo in un'installazione senza Portale: nome utente o password del Lettore DDT sbagliati | Ricontrolla maiuscole/minuscole. Dopo 5 errori attendi 15 minuti |
| *"Nessuna commessa abilitata sul tuo account del Lettore DDT"* | Nessun amministratore ti ha ancora abilitato una commessa (tipico di un utente appena creato dal Portale) | Chiedi a un amministratore (*Admin › Account › Commesse*); intanto usa il Magazzino |
| *"La commessa … non è abilitata sul tuo account"* | Un amministratore ti ha tolto la commessa che stavi usando | Scegline un'altra dalla barra in alto (*CAMBIA COMMESSA*) |
| *"Lettore DDT non disponibile"* con *VAI AL MAGAZZINO* | Il tuo utente del Lettore DDT è disattivato | Chiedi a un amministratore di riattivarlo |
| **Account disabilitato** | L'amministratore ha sospeso l'account | Chiedi di riattivarlo |
| **Errore di connessione al server** | Il Lettore DDT non risponde | Ricarica la pagina; se persiste riaprilo dal Portale o avvisa l'amministratore |
| **Errore: NetworkError when attempting to fetch resource** / **Failed to fetch** | Il browser non riesce a parlare con il Lettore DDT: il programma si è spento o si sta riavviando | Riapri il Lettore DDT dal Portale e ripeti l'operazione (se la pagina si è ricaricata, incolla di nuovo la risposta di Claude). Se succede sempre nello stesso punto avvisa l'amministratore: la causa è scritta in `error.log` |
| L'Excel scaricato si chiama con una sigla e un codice (es. *VINC6u60h6.xlsx*) e non con il nome del PDF | I nomi non superano mai i 10 caratteri: un nome più lungo diventa sigla di 4 lettere + codice di 6 | Normale: vedi il [capitolo 2](02-convertire-un-ddt.md), *Come è fatto il nome dell'Excel*. Il nome intero è nell'Archivio DDT |
| **Incolla prima la risposta di Claude** | Il riquadro è vuoto | Incolla la risposta di Claude |
| **JSON non valido: …** / **Campo "sheets" mancante** | Hai incollato solo una parte della risposta, o del testo in più | In Claude usa il pulsante *Copia* del blocco e incolla di nuovo tutto |
| **Copia il prompt manualmente** | Il browser non ha dato accesso agli appunti | Riprova il pulsante; se continua, consenti gli appunti al sito |
| La finestra di Claude non si apre | Il browser blocca i popup | Consenti i popup per il Lettore DDT o apri claude.ai a mano |
| Controllo rosso **DDT già estratti in …** | Quel DDT è già stato convertito | Verifica: se è un doppione, non scaricare di nuovo |
| Controllo rosso **Conteggio DDT incoerente** o **Totale m³ incoerente** | Claude ha saltato o letto male una riga | Confronta con il PDF; chiedi a Claude di ricontrollare o rifai la chat |
| **Solo file PDF consentiti** / **Solo file PDF (anche firmati digitalmente .p7m, .tsd, .m7m) sono consentiti** | Hai trascinato un file che non è né PDF né una busta firmata | Trascina solo PDF o DDT firmati `.p7m`, `.tsd`, `.m7m` |
| **Firma staccata .p7s: serve anche il documento firmato…** | Il `.p7s` contiene solo le firme, il documento è un altro file | Trascina il PDF (o la busta `.p7m`); per conservare PDF e firma insieme caricali in SkyTower |
| **File firmato illeggibile: …** | La busta (`.p7m`, `.tsd`, `.m7m`) è rotta, troncata o contiene solo la firma senza il documento | Chiedi al fornitore di rimandarla |
| **Il file firmato non contiene un PDF** | Dentro la busta c'è un altro tipo di file (per esempio una fattura XML) | Non è un DDT da convertire qui |
| **Documento firmato digitalmente: il componente per verificarlo non è pronto sul server…** | Sul server manca (o si sta installando) il motore della firma digitale | Riprova fra qualche minuto; se continua avvisa l'amministratore di sistema (capitolo 7) |
| Avviso **Firma dentro il PDF non verificata…** al posto del bollino | Il PDF ha la firma dentro ma il motore della firma non ha potuto verificarla | Il DDT si converte lo stesso; per l'esito della firma vedi la riga qui sopra |
| Bollino rosso **Firma NON valida** | Il documento è stato modificato dopo la firma, o il certificato è revocato o scaduto | La conversione va avanti; segnala la cosa a chi ha mandato il DDT |
| Bollino giallo **Firma da verificare** | Ente non negli elenchi ufficiali, certificato non qualificato o stato del certificato non controllabile (rete) | Passa il mouse sul bollino per il motivo; se è la rete, riprova più tardi |
| **Foglio 'Output C.D.' non trovato!** | L'Excel non è nel formato di progetto | Usa il file con il foglio *Output C.D.* |
| Non vedo le schede Archivio, Fornitori, Conversione automatica | Sono riservate agli amministratori | Normale per un utente |
| **Accesso amministratore richiesto** | Sei admin nel Lettore DDT ma non nel Portale (o viceversa) | Fatti abilitare come amministratore del Lettore DDT nel Portale |
| **API key Anthropic mancante** (Conversione automatica) | Manca la chiave dell'API | Inseriscila in Admin › Chiave API |
| Password dimenticata | Entrando dal Portale vale la password del Portale | Si recupera dal Portale; senza Portale l'amministratore fa *Reset password*, poi la cambi tu |

[← Pannello di amministrazione](05-pannello-admin.md) · [Avanti: appendice per l'amministratore di sistema →](07-amministratore-di-sistema.md)
