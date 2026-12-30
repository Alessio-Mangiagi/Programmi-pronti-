// "><(((º> sabusabu <º)))><"
// Profilo del PC (30/12/2026): la cartella del Ponte puo' stare su due PC insieme (OneDrive), ma password
// cifrate con DPAPI, cartella dati e protocollo automatico valgono per una macchina sola. Quelle righe stanno
// in .env.<NOMEPC>, letto prima del .env comune (src/config.js: nomePc, fileProfiloPc, caricaEnv), e
// tools/cripta-segreto.ps1 scrive li' quando il file esiste.
// Qui si prova la regola su cartelle temporanee: i file veri del Ponte (.env, .env.<questo PC>) non si toccano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ambientePowerShell, caricaEnv, fileProfiloPc, nomePc } from '../src/config.js';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(QUI, '..', 'tools', 'cripta-segreto.ps1');

test('nomePc: COMPUTERNAME in maiuscolo, senza caratteri che non stanno in un nome di file', () => {
  assert.equal(nomePc({ COMPUTERNAME: 'ws-sviluppoia' }), 'WS-SVILUPPOIA');
  assert.equal(nomePc({ COMPUTERNAME: ' Pc\\di/prova ' }), 'PCDIPROVA');
  // senza COMPUTERNAME (Linux, Docker) vale il nome dell'host: mai vuoto su una macchina vera
  assert.equal(nomePc({}), os.hostname().trim().toUpperCase().replace(/[^A-Z0-9._-]/g, ''));
});

test('fileProfiloPc: .env.<NOMEPC> nella cartella del Ponte, mai .env.example', () => {
  assert.equal(fileProfiloPc('C:\\ponte', { COMPUTERNAME: 'pc-uno' }), path.join('C:\\ponte', '.env.PC-UNO'));
  assert.equal(fileProfiloPc('C:\\ponte', { COMPUTERNAME: 'example' }), '', 'un PC di nome EXAMPLE non legge il modello');
});

test('il profilo del PC si legge prima del .env: le sue righe vincono, il resto arriva dal comune', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-profilo-'));
  try {
    fs.writeFileSync(path.join(tmp, '.env'),
      'PORT=3011\r\nDATA_DIR=\r\nTRAVASO_SQL_PASSWORD=dpapi:utente:AAAA\r\nPROTOCOLLO_AUTOMATICO=1\r\nVFP_USERNAME=comune\r\n');
    fs.writeFileSync(path.join(tmp, '.env.PC-PROVA'),
      '# solo cio\' che cambia su questo PC\r\nDATA_DIR=data-PC-PROVA\r\nTRAVASO_SQL_PASSWORD=        # da cifrare qui\r\nPROTOCOLLO_AUTOMATICO=0\r\n');
    // stesso ordine di src/config.js; l'ambiente reale (qui PORT) resta sopra a tutti e due i file
    const ambiente = { COMPUTERNAME: 'pc-prova', PORT: '4000' };
    assert.equal(caricaEnv(fileProfiloPc(tmp, ambiente), ambiente), true);
    assert.equal(caricaEnv(path.join(tmp, '.env'), ambiente), true);
    assert.equal(ambiente.DATA_DIR, 'data-PC-PROVA');
    assert.equal(ambiente.PROTOCOLLO_AUTOMATICO, '0');
    assert.equal(ambiente.TRAVASO_SQL_PASSWORD, '', 'vuota nel profilo = vuota: la password dell\'altro PC non si prova nemmeno');
    assert.equal(ambiente.VFP_USERNAME, 'comune');
    assert.equal(ambiente.PORT, '4000');

    // un PC senza profilo legge solo il .env, come prima
    const altro = { COMPUTERNAME: 'pc-altro' };
    assert.equal(caricaEnv(fileProfiloPc(tmp, altro), altro), false);
    caricaEnv(path.join(tmp, '.env'), altro);
    assert.equal(altro.PROTOCOLLO_AUTOMATICO, '1');
    assert.equal(altro.DATA_DIR, '');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('cripta-segreto.ps1 scrive nel profilo del PC quando c\'e\', e lascia stare il .env comune',
  { skip: process.platform !== 'win32' && 'DPAPI solo su Windows' }, () => {
    // copia dello script in <tmp>/tools/, come in segreti-dpapi.test.js: senza -FileEnv sceglie lui il file
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-profilo-dpapi-'));
    try {
      fs.mkdirSync(path.join(tmp, 'tools'));
      const copia = path.join(tmp, 'tools', 'cripta-segreto.ps1');
      fs.copyFileSync(SCRIPT, copia);
      const comune = 'TRAVASO_SQL_PASSWORD=dpapi:utente:CifrataSullAltroPc\r\n';
      fs.writeFileSync(path.join(tmp, '.env'), comune);
      fs.writeFileSync(path.join(tmp, '.env.PC-PROVA'), 'DATA_DIR=data-PC-PROVA\r\nTRAVASO_SQL_PASSWORD=\r\n');
      const comando = [
        "function Read-Host { param($Prompt, [switch]$AsSecureString) ConvertTo-SecureString $env:SEGRETO_DI_PROVA -AsPlainText -Force }",
        '& $env:SCRIPT_DI_PROVA -Chiave TRAVASO_SQL_PASSWORD | Out-Null',
      ].join('; ');
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', comando], {
        env: { ...ambientePowerShell(), COMPUTERNAME: 'pc-prova', SEGRETO_DI_PROVA: 'SegretaDiProva1', SCRIPT_DI_PROVA: copia },
        windowsHide: true, encoding: 'utf8',
      });
      assert.equal(fs.readFileSync(path.join(tmp, '.env'), 'utf8'), comune, 'il .env comune resta quello dell\'altro PC');
      const profilo = fs.readFileSync(path.join(tmp, '.env.PC-PROVA'), 'utf8');
      assert.match(profilo, /^DATA_DIR=data-PC-PROVA\r\nTRAVASO_SQL_PASSWORD=dpapi:utente:[A-Za-z0-9+/=]+\r\n$/);
      assert.ok(!profilo.includes('SegretaDiProva1'), 'mai in chiaro');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
