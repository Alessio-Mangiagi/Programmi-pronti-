<!-- "><(((º> sabusabu <º)))>< -->
# 8. Appendice — Per l'amministratore di sistema

[← Indice](README.md)

Note brevi. I dettagli tecnici sono in `vfp-transfer/README.md`, `CLAUDE.md` e
`COLLEGAMENTO_CARTELLE_TRIMBLE.md`.

## Avvio

- Serve Python 3.11+ con le librerie di `requirements.txt` (`pip install -r requirements.txt`; su un PC già
  installato, per aggiornarle: `python -m pip install -U -r requirements.txt`, poi riavviare il programma).
- Avvio a mano: `avvia_interfaccia.bat` (apre il browser; se il programma è già attivo apre solo la pagina).
- **Sempre attivo**: `installa_avvio_automatico.ps1` crea l'operazione pianificata "Cosedil - Trasferimento VFP"
  (parte all'accesso a Windows, controllo ogni 5 minuti, riavvio dopo un errore). La toglie
  `rimuovi_avvio_automatico.ps1`. Il PC non deve andare in sospensione.
- Primo amministratore, dalla cartella `vfp-transfer`:
  `python auth.py aggiungi nome.cognome --ruolo admin` (la password viene chiesta a video).
- Di serie il programma risponde solo sullo stesso PC; per gli altri PC serve HTTPS con certificato (Impostazioni ›
  Accesso dalla rete). Sul firewall aprire solo la porta del programma e solo verso la rete dell'ufficio.
- Controllo dello stato per un monitoraggio esterno: `/api/salute`, solo dallo stesso PC.

## Dove stanno i dati

Tutto nella cartella `vfp-transfer`:

| File / cartella | Contenuto |
|---|---|
| `.env` | impostazioni (senza password) |
| `cassaforte.dat` | utenti, password e chiavi, cifrati con l'utente Windows che esegue il programma |
| `.vfp_token.json` | accesso a Viewpoint, cifrato |
| `report_trasferimento.csv`, `stato_trasferimento.json` | esito di ogni file e ripresa dei trasferimenti |
| `registro_posta.csv`, `stato_posta.json`, `posta_in_arrivo/` | registro delle email, stato della posta, copia degli allegati |
| `protocolli_manuali.json` | protocolli corretti a mano |
| `moduli_compilati/` | pratiche dei mezzi e anagrafica delle ditte |
| `modelli_compilati/` | pratiche dei modelli Word: copia intatta dell'originale, copia compilata, `record.json` (pagina Modelli Word e contratti dei mezzi) |
| `registro_attivita.jsonl` | registro delle attività utenti |
| `confronti/` | confronti di documenti (30 giorni) |
| `logs/` | registri del programma (`vfp_servizio.log`) |

## Backup

- Salvare regolarmente la cartella del programma (con il programma fermo o almeno senza trasferimenti in corso),
  in particolare i file della tabella sopra.
- **`cassaforte.dat` e `.vfp_token.json` si leggono solo sullo stesso PC e con lo stesso utente Windows.** Su un
  altro PC, o se la password Windows di quell'utente viene *reimpostata* da un amministratore, vanno reinseriti
  utenti e credenziali (`python cassaforte.py imposta CHIAVE`, `python auth.py aggiungi …`).
- La cartella contiene segreti: permessi NTFS solo per l'utente che esegue il programma e per gli amministratori,
  disco cifrato.

## Cambiamenti del 4 novembre 2026 (revisione di sicurezza)

- Con la posta attiva **`MAIL_ALLOWED_SENDERS` è obbligatorio**: vuoto, il controllo posta non parte.
- Allegati **zip, 7z, rar, doc, xls, ppt** (e relativi modelli) non sono più ammessi né per la posta né per i
  documenti dei mezzi.
- I PDF arrivati per posta si scaricano invece di aprirsi nel browser.
- Dopo l'aggiornamento il programma va riavviato.

## Posta delle commesse (ricevitore di posta, dal 7 dicembre 2026)

Gli indirizzi `<codice>@documenti.cosedilspa.com` delle commesse (capitolo 11) arrivano a questo programma, che li
mette nelle cartelle delle commesse. È spento finché non si fanno questi passi, una volta sola:

1. **Server**: IP pubblico fisso e un nome DNS (record A), es. `suite.cosedilspa.com`.
2. **DNS del dominio** `cosedilspa.com`: record **MX** `documenti.cosedilspa.com` → `suite.cosedilspa.com`, priorità
   10. La posta di `@cosedilspa.com` non cambia.
3. **Router**: porta **25** TCP inoltrata al server. **Windows**: `firewall-suite.ps1 -PostaCommesse` apre la porta 25
   (unica regola aperta a tutta Internet).
4. **Cartella condivisa**: `condividi-documenti.ps1` (lo lancia anche l'installatore della suite) crea
   `Documenti commesse` e la condivide in rete.
5. **Certificato** per STARTTLS: file PEM in `POSTA_DOCUMENTI_TLS_CERT` e `POSTA_DOCUMENTI_TLS_KEY`; senza, la posta
   arriva in chiaro.
6. Nel `.env`: `POSTA_DOCUMENTI_ATTIVA=true`, poi riavviare il programma. Le librerie (`requirements.txt`) le installa
   l'avvio.
7. **Prova**: un'email da un indirizzo esterno (es. dal cellulare) a un indirizzo di commessa deve comparire entro un
   minuto nella cartella della commessa e nella scheda «Posta delle commesse» della pagina Moduli.

Consigliato: DMARC di `cosedilspa.com` almeno `p=quarantine` (oggi `p=none`), così anche un falso «@cosedilspa.com»
finisce in quarantena. Coda, quarantena e `registro.csv` stanno in `posta_documenti\` nella cartella del programma
(`POSTA_DOCUMENTI_CODA`), fuori dalla cartella condivisa. Se l'antivirus non risponde, le email restano in coda e
arriva un avviso al portale.

## Altro

- **Estrazione dal vecchio DMS**: `python estrai_dms.py …` (sola lettura, freno sulle richieste, ripresa); con
  `--tipo skytower` legge le commesse da SkyTower. Produce cartella e `manifest.csv` per la pagina Trasferimento.
- `DMS_TIPO=skytower` nel `.env` fa archiviare i mezzi in SkyTower; `MAIL_SKYTOWER` manda in SkyTower gli allegati
  delle email che citano una commessa nell'oggetto.
- Gli avvisi del programma (errori, modelli Word cambiati) arrivano agli amministratori del Portale, pagina
  Avvisi: vedi la [guida del Portale](../../../portale/docs/guida/README.md).

[← Problemi frequenti](07-problemi-frequenti.md) · [Indice](README.md)
