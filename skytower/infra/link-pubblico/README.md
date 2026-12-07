<!-- "><(((º> sabusabu <º)))>< -->
# Link delle cartelle condivise raggiungibili da Internet

Le cartelle condivise (ADR-60, guida cap. 16) danno a clienti e fornitori un link per guardare e scaricare i documenti
**senza account**. Perché il link si apra da fuori dall'ufficio serve un indirizzo pubblico. Qui si pubblica **solo
la pagina del link**: login, commesse, resto dell'API e archivio dei file (MinIO) restano nella rete interna.

## Stato al 07/12/2026

**Obiettivo dell'utente**: i file delle cartelle condivise devono essere consultabili da utenti fuori dall'ufficio,
per dare documenti a clienti e fornitori **senza inserirli a sistema** (niente account né inviti: basta il link).

**Fatto nel codice** (ADR-60):

- i file del link passano dall'API in streaming, mai dagli URL firmati di MinIO: da fuori basta un indirizzo;
- «Guarda» per PDF (PDF.js a tutto schermo) e immagini nel browser, «Scarica», «Scarica tutto (ZIP)»;
- `CDE_SHARE_PUBLIC_URL` → «Copia link» usa l'indirizzo pubblico; senza, la scheda «Condivisi con link» avvisa
  «Questo link si apre solo dalla rete dell'ufficio»;
- `CDE_SHARE_CLIENT_IP_HEADER` → IP vero di chi apre il link (limite di richieste e registro);
- `cloudflared.yml.esempio` lascia passare solo i tre percorsi del link, 404 per tutto il resto;
- `docker-compose.yml` già pronto: `LINK_PUBBLICO` nel `.env`, header IP preimpostato a `cf-connecting-ip`;
- test: `tests/test_api_shares.py::test_link_da_fuori_ufficio`, e2e `link-condivisi.spec.ts`;
- in più (migrazione 0049): password facoltativa sul link, avviso a chi condivide quando qualcuno apre o scarica,
  invio del link per email dal programma (servono le variabili SMTP, `CDE_MAILER=smtp`, perché le email partano davvero);
- in più (migrazione 0050, ADR-61): link per **ricevere** file da clienti e fornitori (`/ricevi/<segreto>`), già
  previsto nelle regole del tunnel. Da Internet il caricamento è al massimo 100 MB a file (tetto di Cloudflare gratuito).

**Manca (da fare sul server, quando c'è il dominio)**: l'utente **non ha ancora un dominio** su Cloudflare. Finché
manca, i link funzionano solo nella rete dell'ufficio. Passi rimasti, in ordine:

1. Dominio (o sottodominio, es. `file.cosedil.it`) gestito da Cloudflare, account Cloudflare gratuito.
2. `cloudflared` sul server, tunnel `skytower-link`, record DNS (sezione «Passi» qui sotto).
3. `config.yml` da `cloudflared.yml.esempio` con ID del tunnel e nome di dominio.
4. `CDE_SHARE_PUBLIC_URL` e `CDE_SHARE_CLIENT_IP_HEADER`, riavvio di SkyTower.
5. Prova da telefono con la rete mobile (sezione «Prova»), poi `cloudflared service install`.
6. Collaudo con un cliente vero: scenario U61 in `docs/uat.md`.

Il tunnel vero non è ancora stato provato: serve l'account Cloudflare.

Strada consigliata: **Cloudflare Tunnel**.

- Nessuna porta da aprire sul router.
- HTTPS lo fa Cloudflare.
- Gratis.
- Serve un dominio gestito da Cloudflare (anche solo un sottodominio, es. `file.cosedil.it`).

## Cosa serve

1. Un account Cloudflare (gratuito) con il dominio aggiunto (i DNS del dominio puntano a Cloudflare).
2. Sul server della suite: `cloudflared` (`winget install --id Cloudflare.cloudflared`).

## Passi (una volta sola, sul server)

```powershell
cloudflared tunnel login                         # si apre il browser: scegliere il dominio
cloudflared tunnel create skytower-link          # stampa l'ID del tunnel e crea il file .json delle credenziali
cloudflared tunnel route dns skytower-link file.esempio.it
```

1. Copiare `cloudflared.yml.esempio` in `C:\Users\<utente>\.cloudflared\config.yml` e mettere ID del tunnel, percorso
   del file `.json` e il nome scelto (`file.esempio.it`) nelle tre regole.
2. Provare: `cloudflared tunnel run skytower-link`.
3. Dire a SkyTower l'indirizzo pubblico e da dove leggere l'IP vero di chi apre il link (variabili di sistema, poi
   riavviare SkyTower):

   ```powershell
   setx /M CDE_SHARE_PUBLIC_URL https://file.esempio.it
   setx /M CDE_SHARE_CLIENT_IP_HEADER cf-connecting-ip
   ```

   Con Docker vanno invece nel `.env` di `infra/docker`: `LINK_PUBBLICO=https://file.esempio.it` (la seconda è già
   impostata nel `docker-compose.yml`). Poi `docker compose up -d api`.
4. Servizio di Windows, perché il tunnel riparta da solo: `cloudflared service install` (prima copiare `config.yml` e
   il `.json` in `C:\Windows\System32\config\systemprofile\.cloudflared\` e correggere il percorso nel file).

## Prova

- Dalla scheda «Condivisi con link» di una commessa, «Copia link»: deve iniziare con `https://file.esempio.it/condiviso/`
  e l'avviso «si apre solo dalla rete dell'ufficio» non deve più comparire.
- Da un telefono con la rete mobile (Wi-Fi spento) aprire il link, premere «Guarda» e «Scarica».
- Sempre da fuori: `https://file.esempio.it/` e `https://file.esempio.it/login` devono dare **404**.
- Nel registro attività della commessa le aperture hanno l'IP del telefono, non `127.0.0.1`.

## Sicurezza

- Da Internet arrivano al server solo le richieste dei link, filtrate da Cloudflare prima del server: le pagine
  `/condiviso/<segreto>` (scaricare) e `/ricevi/<segreto>` (mandare file), i file statici `/assets/…` e le API dei
  link `/api/public/share/<segreto>…` e `/api/public/request/<segreto>…`. I file mandati da fuori passano
  dall'antivirus all'arrivo e restano in una casella separata finché qualcuno non li accetta nel CDE.
- Il segreto del link è di 256 bit. In più ci sono il limite di 120 richieste al minuto per IP, la scadenza e lo
  spegnimento del link, e il registro di ogni apertura e download.
- `CDE_SHARE_CLIENT_IP_HEADER` vale solo sulle rotte del link. Dalla rete interna qualcuno potrebbe scriverci un IP
  falso, ma cambierebbe solo il proprio conteggio nel limite e la riga del registro, nessun permesso.
- Per spegnere tutto in un colpo: fermare il servizio `cloudflared` (i link tornano a funzionare solo in ufficio).

## Alternativa senza Cloudflare

Porta 443 aperta sul router verso il server e un Caddy con certificato pubblico (Let's Encrypt) che inoltra alla 5195
solo gli stessi tre percorsi:

```
file.esempio.it {
	@link path_regexp ^/(condiviso/[A-Za-z0-9_-]{43}|ricevi/[A-Za-z0-9_-]{43}|assets/[A-Za-z0-9._-]+|api/public/share/[A-Za-z0-9_-]{43}(/zip|/files/[0-9a-f-]{36}|/unlock)?|api/public/request/[A-Za-z0-9_-]{43}(/files)?)$
	handle @link {
		reverse_proxy 127.0.0.1:5195 {
			header_up X-Forwarded-For {remote_host}
		}
	}
	respond 404
}
```

In questo caso `CDE_SHARE_CLIENT_IP_HEADER=x-forwarded-for`. Serve un IP pubblico fisso (o un DNS dinamico), e la
porta aperta espone il server: per questo il tunnel resta la scelta consigliata.
