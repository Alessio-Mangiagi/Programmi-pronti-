<!-- "><(((º> sabusabu <º)))><" -->
# Firma digitale (.p7m, .p7s, .tsd, .m7m, PDF firmati) per tutta la suite

Richiesta del 06/11/2026: i programmi che aprono PDF devono leggere anche i **PDF firmati digitalmente in
busta `.p7m` (CAdES)** e fare la **verifica completa** della firma con i certificati degli enti riconosciuti.

Un solo motore, qui, usato da tutti:

| Programma | Come lo chiama |
|---|---|
| Lettore DDT, OCR Documenti, Verifica Requisiti, Ponte Trimble (Node) | `shared/firma/firma.js` (o `firma.mjs`) |
| SkyTower, Confronto Documenti (Python) | `shared/firma/busta.py` |

I due client non hanno dipendenze: eseguono `firma.py` con l'ambiente Python di `shared/firma/.venv` (o di
`.venv-<NOMEPC>`, vedi sotto), dove stanno le librerie di verifica (`pyhanko-certvalidator`, `asn1crypto`,
`cryptography`, `requests`).

## Installazione

`shared\firma\installa.bat` (una volta, serve la rete): crea `.venv` con Python 3.12, installa
`requirements.txt` e scarica gli elenchi ufficiali. Gli `avvia.bat` dei programmi lo lanciano da soli se `.venv`
manca. Se più programmi partono insieme al primo avvio, la cartella `.installazione.lock` fa installare uno alla
volta (gli altri aspettano; un lock abbandonato da un'installazione interrotta si scavalca dopo 5 minuti). Su Linux/Docker: un Python con `requirements.txt` e la variabile `FIRMA_PYTHON` che punta a lui.
Lo lancia anche `InstallaSuite.exe` / `installa-suite.py` insieme ai programmi che lo usano.

**Installazione alla prima busta.** Se un programma riceve un `.p7m` e il motore c'è ma `.venv` manca (programma
avviato senza il suo `avvia.bat`, exe copiato su un altro PC), il client lancia da solo `installa.bat` in disparte
(solo Windows, solo senza `FIRMA_PYTHON`) e risponde "in installazione, riprovare fra qualche minuto". Al massimo
un tentativo ogni 10 minuti per processo: se finisce senza `.venv` (manca Python 3.12, niente rete) il messaggio
dice quale `installa.bat` lanciare a mano.

**Stessa cartella su due PC (OneDrive, copia): `.venv-<NOMEPC>`.** Un `.venv` contiene il percorso assoluto del
Python con cui è stato creato: portato su un altro PC, dove Python sta altrove, `python.exe` risponde
`No Python at '...'` e nessuna busta si apre. Rifarlo sul secondo PC lo romperebbe sul primo, quindi ogni PC può
avere il suo ambiente, col nome della macchina (`%COMPUTERNAME%`, es. `.venv-WS-SVILUPPOIA`):

- `installa.bat` usa `.venv-<NOMEPC>` se c'è; altrimenti `.venv`, se manca (lo crea) o se parte; se `.venv` c'è ma
  non parte lo lascia com'è e crea `.venv-<NOMEPC>` accanto;
- `firma.js` (`pythonFirma`) e `busta.py` (`python_firma`) scelgono nell'ordine `FIRMA_PYTHON`, `.venv-<NOMEPC>`,
  `.venv`; se l'interprete scelto risponde `No Python at` l'errore è `FIRMA_NON_INSTALLATA` e parte `installa.bat`,
  come per un `.venv` che manca.

Su un PC solo non cambia niente: resta `.venv`. Gli ambienti `.venv-*` non vanno in git (`.gitignore` della suite).

**Dove si cerca il motore** (stesso ordine in `firma.js` e `busta.py`, vince la prima cartella con `firma.py`):

1. `FIRMA_DIR`, se impostata (un motore installato altrove);
2. `<cartella dell'eseguibile>\shared\firma`: per i programmi impacchettati in un `.exe`, dove il client sta dentro
   l'eseguibile e Python non potrebbe leggere `firma.py` né creare `.venv`;
3. la cartella del client stesso (programmi lanciati dal repo o da una copia della suite).

**Programmi impacchettati.** `copia-motore.bat DESTINAZIONE` copia qui i soli sorgenti (niente `.venv`, che ha
percorsi assoluti e si crea sul PC di destinazione, niente cache, lock e test). Lo usano
`confronto-documenti\build-exe.bat` (ConfrontaPDF.exe con `shared\firma` accanto) e
`lettore-ddt\installer-pkg\build-installer-pkg.bat` (server.exe; l'installer copia il motore in
`{app}\shared\firma`, lo prepara a fine installazione e il watchdog ci riprova a ogni avvio). Sul PC di
destinazione per i `.p7m` serve Python 3.12; il resto del programma funziona anche senza.

## Formati

| Formato | Cos'è | Come si apre |
|---|---|---|
| `.p7m` (CAdES) | busta con dentro il documento e le firme | `apri(busta, nome)` |
| `.p7s` (CAdES staccata) | solo le firme: il documento è un file a parte | `apri(firme, nome, documento=…)` |
| `.tsd` (RFC 5544) | documento (di solito un `.p7m`) con la marca temporale accanto | `apri(busta, nome)` |
| `.m7m` | messaggio MIME con il `.p7m` e la marca (`.tsr`), formato di Dike/ArubaSign | `apri(busta, nome)` |
| PDF firmato (PAdES) | firma dentro il PDF, anche più firme e la marca del documento | `apri(pdf, nome)`: il PDF torna com'è |

Voce 122 (01/12/2026) per `.p7s`, `.tsd`, `.m7m` e PAdES. La **marca esterna** (della `.tsd`/`.m7m`, o la marca
del documento in un PDF) copre anche le firme che stanno dentro: una firma senza marca sua prende quella data come
data di riferimento (nel rapporto `marca_temporale.esterna = true`), così una firma con certificato oggi scaduto
resta valida se la marca è del periodo di validità, come in Dike. Il rapporto ha in più `formato`
(`p7m`/`p7s`/`tsd`/`m7m`/`pades`) e `marche` (le marche esterne verificate).

**PDF firmati.** Le firme si trovano cercando `/ByteRange [0 b c d]` nel file così com'è (il valore della firma sta
fra `b` e `c` e non può stare in uno stream compresso); i byte firmati sono `[0, b)` + `[c, c+d)`. Ogni firma copre
la revisione del file fino alla sua fine:
- firme in revisioni successive (più firmatari, più campi): nota «aggiornato e firmato di nuovo», esito invariato;
- dopo l'ultima firma, **soltanto** le informazioni di verifica nel tempo (`/DSS`, PAdES-LT): nota, esito invariato;
- altre aggiunte dopo l'ultima firma (note, campi, pagine): «modificato dopo l'ultima firma», mai `valida`;
- `/Contents` che non è un CMS (vecchio `adbe.x509.rsa_sha1`): quella firma «da verificare», il PDF resta leggibile.

**Cosa vuol dire «soltanto il `/DSS`»** (dal 30/12/2026, `_controlla_coda_dss` in `firma_digitale.py`). Prima
bastava che nei byte aggiunti comparisse la scritta `/DSS`: un PDF firmato a cui si accodava una pagina con un altro
importo e il commento `% /DSS` restava «Firma valida» (falla trovata nelle prove di sicurezza). Adesso l'aggiunta
si legge come la legge un lettore di PDF e passa solo se ogni suo pezzo è riconosciuto:
- contiene solo oggetti, tabelle xref (classiche o a flusso, anche con oggetti compressi), trailer, `startxref`,
  `%%EOF`: niente commenti né altro testo;
- la tabella prosegue quella firmata (`/Prev`), tiene lo stesso catalogo (`/Root`), non cancella oggetti e ogni voce
  porta a un oggetto dell'aggiunta (non può «spostare» un oggetto firmato);
- il catalogo riscritto è uguale a quello firmato, a parte `/DSS` (e `/Extensions`, `/Version`);
- gli oggetti nuovi sono solo quelli del `/DSS` (dizionari `/DSS` e `/VRI`, liste, flussi), e ogni flusso è davvero
  un certificato, una CRL, una risposta OCSP o una marca in DER, senza byte in più;
- in più è ammesso solo `/Info` riscritto (data di modifica, programma: lo fa pyHanko), senza riferimenti.

Al primo dubbio (sintassi non prevista, PDF cifrato, firma che non arriva alla fine della sua revisione) l'aggiunta
vale come modifica: l'errore possibile è un PAdES-LT insolito dato «da verificare», mai una modifica data «valida».
Provato su PDF PAdES-LT veri scritti da pyHanko 0.38 (tabella classica e a flusso, uno e due giri di firma + DSS):
«valida»; gli stessi con la pagina riscritta dopo: «da verificare».

Limiti noti, da sapere quando si legge l'esito:
- una modifica fatta e poi **firmata da un'altra persona** con un certificato valido non è «dopo l'ultima firma»:
  risultano valide tutte le firme, la prima con la nota «aggiornato e firmato di nuovo» e `copre_tutto: false`.
  Chi ha modificato è il secondo firmatario, ed è scritto nel rapporto; cosa è cambiato fra le due firme non si
  analizza (servirebbe l'analisi DocMDP qui sotto);
- un PDF preparato apposta **prima** della firma con riferimenti a oggetti che non esistono ancora può farli
  comparire con un DSS costruito ad arte; il controllo DER dei flussi lo rende molto difficile, non impossibile.

Non c'è l'analisi fine delle modifiche permesse (DocMDP) che fa Acrobat: la regola qui sopra è più prudente.
Niente librerie nuove (pyHanko completo avrebbe chiesto di reinstallare `.venv` su ogni PC): bastano quelle di prima.
Prova del 01/12/2026 su tre contratti veri firmati con certificati InfoCamere, InfoCert e Namirial (5-6 firme
ciascuno): tutti «valida», 1-2 secondi ciascuno (la catena di uno stesso certificato si verifica una volta per
apertura).

## Cosa fa

1. **Apre la busta** e restituisce il documento contenuto (di solito il PDF), anche se:
   - la busta è in base64 o PEM (frequente nelle PEC);
   - ci sono buste una dentro l'altra (`.p7m.p7m`, più firmatari "a matrioska");
   - il file non ha l'estensione `.p7m` (riconosciuto dal contenuto).
2. **Verifica ogni firma**:
   - **integrità**: l'impronta del documento è quella firmata e la firma crittografica è corretta;
   - **legame col certificato** (attributo ESS signing-certificate, se presente);
   - **catena** fino a un ente certificatore **qualificato** degli elenchi ufficiali eIDAS (Trusted List), nello
     stato "concesso" alla data di riferimento (vale la storia: un ente oggi cessato vale per le firme di allora);
   - **revoca**: OCSP o CRL scaricati dagli indirizzi del certificato;
   - **scadenza** alla data di riferimento;
   - **marca temporale** dentro la firma (CAdES-T): se valida, la data di riferimento è la sua, altrimenti è oggi
     (regola italiana: senza marca la firma vale se il certificato è valido adesso). Se il certificato è scaduto
     senza marca, il rapporto dice anche se era valido alla data di firma dichiarata (non provata);
   - **tipo**: firma digitale (certificato qualificato su dispositivo sicuro), firma elettronica qualificata,
     firma elettronica (certificato non qualificato).

Esito per firma e per busta (il peggiore fra le firme):

| Esito | Quando |
|---|---|
| `valida` | integra, catena fino a un ente qualificato, non revocata, valida alla data di riferimento, certificato qualificato |
| `non valida` | documento modificato dopo la firma, firma crittografica sbagliata, certificato revocato, scaduto senza marca temporale valida, catena falsa |
| `da verificare` | revoca non controllabile (niente rete, ente che non risponde), ente non presente negli elenchi, certificato non qualificato, marca temporale non valida, elenchi non ancora scaricati |

`riepilogo` è una riga pronta per le interfacce, per esempio
«Firma valida: Mario Rossi (InfoCert S.p.A.), 12/03/2024».

## Elenchi ufficiali

`FIRMA_ELENCHI=eu` (default): lista delle liste europea e da lì le Trusted List di tutti gli Stati, compresa
quella italiana di AgID; `it`: solo `https://eidas.agid.gov.it/TL/TSL-IT.xml`. Il risultato, ridotto ai servizi
che servono (enti di certificazione qualificati e di marcatura temporale), sta in `cache/elenchi.json` (fuori da
git, circa 9 MB, rigenerabile). Se manca si scarica subito; se ha più di `FIRMA_ELENCHI_ORE` ore (default 24) si
aggiorna in un processo separato e intanto vale quella vecchia. Prova del 06/11/2026: 28 elenchi su 32, 3.527
servizi, 869 enti di firma qualificati validi oggi, in 10 secondi; Austria, Grecia e altri due non si scaricano
perché la rete aziendale non ne risolve gli indirizzi. Una firma emessa da un ente di quei paesi risulta quindi
"da verificare".

**Limite dichiarato**: gli elenchi arrivano in HTTPS dagli indirizzi ufficiali, ma la firma XML degli elenchi non
è ricontrollata.

## Riga di comando

```
.venv\Scripts\python.exe firma.py apri contratto.pdf.p7m --estrai contratto.pdf   # rapporto JSON su stdout
.venv\Scripts\python.exe firma.py aggiorna-elenchi [--fonte eu|it]
.venv\Scripts\python.exe firma.py controlla FILE                                   # 0 = busta firmata
```

Opzioni di `apri`: `--nome` (nome originale se il file è temporaneo), `--documento FILE` (il file firmato, per un
`.p7s`), `--senza-rete` (niente download: revoca
"da verificare"), `--senza-verifica` (solo estrazione), `--ancore CARTELLA` / `FIRMA_ANCORE_EXTRA` (certificati di
fiducia in più, per test o enti privati). Uscita 0 anche se la firma non è valida (lo dice il rapporto),
2 = busta illeggibile (`{"errore": …}`), 1 = errore inatteso.

### Solo indirizzi pubblici (`FIRMA_SOLO_INTERNET`)

Per verificare una firma il motore scarica revoche e certificati dagli indirizzi scritti dentro i certificati del
documento. Il motore si collega solo a indirizzi pubblici di internet: quelli di questa macchina, delle reti
private e i `169.254.x` vengono rifiutati, e quella revoca risulta "da verificare".

**Dal 30/12/2026 il limite è acceso anche se la variabile manca** (prima valeva solo con `FIRMA_SOLO_INTERNET=1`,
quindi solo in Confronto Documenti online): nella suite in rete locale chi caricava un `.p7m` con un certificato
qualsiasi faceva partire dal server richieste verso gli indirizzi interni scritti nel certificato. Il proxy
aziendale configurato sul server (`HTTP_PROXY` / `HTTPS_PROXY` o le impostazioni di Windows) resta raggiungibile
anche su un indirizzo interno: è l'unica eccezione. Si spegne solo con `FIRMA_SOLO_INTERNET=0`, per esempio se le
revoche di un ente di certificazione aziendale stanno su un server interno.

Come è fatto: `firma.py` (`_solo_internet`) filtra `socket.getaddrinfo`, e `firma_digitale.py`
(`_canale_di_rete`) fa scaricare tutto a pyhanko con `requests`, che passa sempre da lì. Con `aiohttp`, la sua
scelta quando c'è, un indirizzo IP scritto in chiaro salterebbe il filtro. Chi aggiunge un altro modo di andare in
rete lo fa passare dallo stesso punto: lo sorveglia la classe `SoloInternet` di `test_firma.py`.

## Uso dai programmi

```js
const firma = require('../shared/firma/firma.js')
if (firma.eBustaFirmata(buffer, nomeFile)) {            // .p7m, .tsd, .m7m (per nome o contenuto)
  const { contenuto, nomeContenuto, rapporto } = await firma.apri(buffer, nomeFile)
  // contenuto = PDF; rapporto.esito, rapporto.riepilogo, rapporto.firme[], rapporto.marche[]
}
if (firma.ePdfFirmato(buffer)) {                        // PDF con la firma dentro: contenuto = il PDF stesso
  const { rapporto } = await firma.apri(buffer, nomeFile)
}
if (firma.eFirmaStaccata(nomeFile)) {                   // .p7s: serve anche il documento firmato
  const { rapporto } = await firma.apri(firme, nomeFile, { documento })
}
```

```python
from busta import e_busta_firmata, e_pdf_firmato, e_firma_staccata, apri, FirmaNonInstallata, BustaIllegibile
if e_busta_firmata(dati, nome):                          # .p7m, .tsd, .m7m
    pdf, nome_pdf, rapporto = apri(dati, nome)
if e_pdf_firmato(dati):                                  # PDF firmato dentro: torna com'è, col rapporto
    _, _, rapporto = apri(dati, nome)
if e_firma_staccata(nome):                               # .p7s + documento
    _, _, rapporto = apri(firme, nome, documento=pdf)
```

Errori: `FIRMA_NON_INSTALLATA` / `FirmaNonInstallata` (motore non trovato o `.venv` mancante: il messaggio dice
già se l'installazione è partita da sola o cosa fare), `BUSTA_ILLEGGIBILE` / `BustaIllegibile`
(file rotto, `.p7s` senza il documento: messaggio leggibile per l'utente). Per un PDF firmato dentro, un errore
del motore non deve impedire di leggere il PDF: i programmi lo trattano come un PDF qualunque e mostrano l'avviso. Il documento originale firmato va conservato
dove conta il valore legale (SkyTower conserva il `.p7m`); gli altri programmi lavorano sul PDF estratto e
mostrano il riepilogo.

## Test

```
.venv\Scripts\python.exe test_firma.py      # 18 test, ente certificatore di prova creato al volo, niente rete
node --test firma.test.js                   # client Node (4 test)
```

Casi: firma valida, documento alterato, buste annidate e base64, ente sconosciuto, certificato non qualificato,
revocato (CRL), revoca non controllabile, scaduto senza e con marca temporale, marca che non riguarda la firma,
file non firmato, .p7m rotto, storia degli stati negli elenchi, LOTL, client e riga di comando; `.p7s` col
documento giusto, sbagliato e mancante; `.tsd` e `.m7m` che salvano una firma scaduta, marca su un altro documento,
documento solo marcato, `.eml` che non è un `.m7m`; PDF firmato, alterato, con aggiunte non firmate, con due firme
in revisioni diverse, con la marca del documento, con firma non CMS; PDF con tabelle xref vere (classiche, a flusso,
con oggetti compressi) e solo il `/DSS` dopo la firma, uno e due giri; quindici modifiche dopo la firma travestite da
`/DSS` (commento, pagina riscritta, catalogo cambiato, flusso che non è un certificato, tabella xref che sposta o
cancella oggetti, `/Prev` che salta la revisione firmata, resti dopo `%%EOF`), tutte «da verificare».
`python test_firma.py fixture CARTELLA` crea file di prova (ente di prova fuori dagli elenchi ufficiali) per i
test dei programmi: `firmato.pdf.p7m`, `alterato.pdf.p7m`, `documento.pdf`, `documento.pdf.p7s`,
`firmato.pdf.p7m.tsd`, `firmato.pdf.m7m`, `pades.pdf`, `ente.pem`.

Non gestiti: `.tsd` che rimanda a un file esterno (`dataUri`) invece di contenerlo; marche di rinnovo dopo la prima
(la data è quella della prima); analisi DocMDP delle modifiche ammesse nei PDF (vedi sopra).
