// "><(((º> sabusabu <º)))><"
// Segreti cifrati nel .env (18/12/2026): tools/cripta-segreto.ps1 scrive "CHIAVE=dpapi:utente:<base64>"
// al posto della password in chiaro e src/config.js (decifraSegreti) la decifra all'avvio con DPAPI.
// Il giro completo si prova davvero (script vero, .env di prova, decifratura); Read-Host dello script
// e' sostituito da una funzione con lo stesso nome, che in PowerShell vince sul cmdlet.
// Solo su Windows: DPAPI c'e' solo li'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ambientePowerShell, decifraSegreti } from '../src/config.js';

const QUI = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(QUI, '..', 'tools', 'cripta-segreto.ps1');
const suWindows = { skip: process.platform !== 'win32' && 'DPAPI solo su Windows' };

test('cripta-segreto.ps1 scrive la password cifrata nel .env e il Ponte la decifra', suWindows, () => {
  // copia dello script in <tmp>/tools/: cosi' si prova anche il .env predefinito (cartella sopra tools\),
  // senza -FileEnv, come quando lo lancia cripta-segreto.bat (in PowerShell 5.1 era rotto)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ponte-dpapi-'));
  fs.mkdirSync(path.join(tmp, 'tools'));
  const copia = path.join(tmp, 'tools', 'cripta-segreto.ps1');
  fs.copyFileSync(SCRIPT, copia);
  const fileEnv = path.join(tmp, '.env');
  // .env con a capo Windows, un commento e la chiave vuota come in .env.example
  fs.writeFileSync(fileEnv, 'TRAVASO_SQL_SERVER=192.168.100.5\r\nTRAVASO_SQL_PASSWORD=           # vuota\r\nALTRA=1\r\n');
  const segreto = 'Pr0va#Segreta;con=simboli è €';
  // la password arriva dall'ambiente del processo, non dalla riga di comando
  const comando = [
    "function Read-Host { param($Prompt, [switch]$AsSecureString) ConvertTo-SecureString $env:SEGRETO_DI_PROVA -AsPlainText -Force }",
    '& $env:SCRIPT_DI_PROVA -Chiave TRAVASO_SQL_PASSWORD | Out-Null',
  ].join('; ');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', comando], {
    env: { ...ambientePowerShell(), SEGRETO_DI_PROVA: segreto, SCRIPT_DI_PROVA: copia }, windowsHide: true, encoding: 'utf8',
  });
  const scritto = fs.readFileSync(fileEnv, 'utf8');
  try {
    assert.ok(!scritto.includes('Pr0va'), 'la password non deve stare in chiaro nel .env');
    assert.ok(scritto.startsWith('TRAVASO_SQL_SERVER=192.168.100.5\r\n'), 'le altre righe restano com\'erano (e niente BOM)');
    assert.match(scritto, /\r\nALTRA=1\r\n$/);
    const valore = /^TRAVASO_SQL_PASSWORD=(dpapi:utente:[A-Za-z0-9+/=]+)\r$/m.exec(scritto)?.[1];
    assert.ok(valore, 'riga cifrata: ' + scritto);

    const ambiente = { TRAVASO_SQL_PASSWORD: valore, NORMALE: 'chiaro' };
    const esito = decifraSegreti(ambiente);
    assert.deepEqual(esito, { decifrate: ['TRAVASO_SQL_PASSWORD'], fallite: [] });
    assert.equal(ambiente.TRAVASO_SQL_PASSWORD, segreto, 'caratteri speciali e accenti intatti');
    assert.equal(ambiente.NORMALE, 'chiaro');

    // testo cifrato rovinato: valore vuoto e motivo, mai il valore
    const rovinato = { TRAVASO_SQL_PASSWORD: valore.slice(0, -12) + 'AAAAAAAAAAA=' };
    const male = decifraSegreti(rovinato);
    assert.equal(rovinato.TRAVASO_SQL_PASSWORD, '');
    assert.equal(male.fallite[0].chiave, 'TRAVASO_SQL_PASSWORD');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('ambientePowerShell toglie PSModulePath, comunque sia scritta, e lascia il resto', () => {
  assert.deepEqual(ambientePowerShell({ PSModulePath: 'x', PSMODULEPATH: 'y', Path: 'z' }), { Path: 'z' });
});

test('senza valori dpapi: non si chiama PowerShell e niente cambia', () => {
  const ambiente = { A: '1', B: 'dpapi' };
  assert.deepEqual(decifraSegreti(ambiente), { decifrate: [], fallite: [] });
  assert.deepEqual(ambiente, { A: '1', B: 'dpapi' });
});
