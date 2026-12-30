# "><(((º> sabusabu <º)))><"
<#
  Cifra un segreto del Ponte Trimble (password SQL, password Viewpoint, token...) e lo scrive nel .env
  al posto del valore in chiaro, come  CHIAVE=dpapi:utente:<base64>  (richiesta dell'utente del 18/12/2026:
  "possiamo criptarla per non inserirla in chiaro?").

  Come funziona: DPAPI di Windows (ProtectedData). Il valore cifrato lo puo' decifrare solo
    - lo stesso utente Windows sullo stesso PC (predefinito, "utente"), oppure
    - qualunque processo dello stesso PC (-Macchina, "macchina": serve se il Ponte gira come servizio
      con un altro account).
  Il Ponte lo decifra all'avvio (src/config.js, decifraSegreti). Copie del .env, OneDrive, backup e git
  vedono solo il testo cifrato. Non protegge da chi riesce a eseguire programmi come quell'utente.

  Uso (da un terminale, scrivendo il valore quando lo chiede; non compare a schermo e non viene salvato in chiaro):
    cripta-segreto.bat                          -> TRAVASO_SQL_PASSWORD
    cripta-segreto.bat VFP_PASSWORD
    cripta-segreto.bat TRAVASO_SQL_PASSWORD -Macchina
  Dove scrive: nel profilo di questo PC (.env.<NOMEPC>) se quel file esiste, altrimenti nel .env. Con la
  cartella del Ponte su due PC ognuno cifra la sua copia senza rovinare quella dell'altro.
  Le stringhe a schermo sono senza accenti: PowerShell 5.1 legge questo file come ANSI.
#>
param(
  [Parameter(Position = 0)][string]$Chiave = 'TRAVASO_SQL_PASSWORD',
  [switch]$Macchina,
  [string]$FileEnv = ''
)
$ErrorActionPreference = 'Stop'
# Predefinito: il .env nella cartella sopra tools\. Si calcola qui e non nel param(): in PowerShell 5.1
# $PSScriptRoot e' vuoto mentre si valutano i valori predefiniti dei parametri (errore di Split-Path).
# Se questo PC ha il suo profilo (.env.<NOMEPC>, vedi fileProfiloPc in src/config.js) il valore va li':
# si decifra solo qui, e nel .env comune resta quello cifrato dall'altro PC che usa la stessa cartella.
if (-not $FileEnv) {
  $radice = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
  $FileEnv = Join-Path $radice '.env'
  $nomePc = ([string]$env:COMPUTERNAME).Trim().ToUpper() -replace '[^A-Z0-9._-]', ''
  if ($nomePc -and $nomePc -ne 'EXAMPLE') {
    $delPc = Join-Path $radice ('.env.' + $nomePc)
    if (Test-Path -LiteralPath $delPc) { $FileEnv = $delPc }
  }
}
if ($Chiave -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { Write-Host "Nome di variabile non valido: $Chiave" -ForegroundColor Red; exit 1 }
Add-Type -AssemblyName System.Security

# Da SecureString a testo solo in memoria, per il tempo della cifratura.
function ConvertFrom-Segreto([Security.SecureString]$s) {
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}

Write-Host "Cifro $Chiave nel file $FileEnv"
$uno = ConvertFrom-Segreto (Read-Host "Valore di $Chiave (non si vede mentre scrivi)" -AsSecureString)
$due = ConvertFrom-Segreto (Read-Host 'Ripetilo per conferma' -AsSecureString)
if (-not $uno) { Write-Host 'Valore vuoto: niente e'' stato scritto.' -ForegroundColor Red; exit 1 }
if ($uno -cne $due) { Write-Host 'I due valori non coincidono: niente e'' stato scritto.' -ForegroundColor Red; exit 1 }

# Stessa "entropia" (sale) di src/config.js: un valore cifrato da un altro programma con DPAPI non vale qui.
$entropia = [Text.Encoding]::UTF8.GetBytes('PonteTrimble/Cosedil')
$ambito = if ($Macchina) { [Security.Cryptography.DataProtectionScope]::LocalMachine } else { [Security.Cryptography.DataProtectionScope]::CurrentUser }
$cifrato = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($uno), $entropia, $ambito)
$uno = $null; $due = $null
$valore = 'dpapi:' + $(if ($Macchina) { 'macchina' } else { 'utente' }) + ':' + [Convert]::ToBase64String($cifrato)

# Riscrive solo la riga di quella chiave (o la aggiunge in fondo). UTF-8 senza BOM: con il BOM il parser
# del Ponte non riconoscerebbe la prima chiave del file. Le righe che vanno a capo restano come erano.
$utf8 = New-Object Text.UTF8Encoding($false)
$testo = if (Test-Path -LiteralPath $FileEnv) { [IO.File]::ReadAllText($FileEnv, $utf8) } else { '' }
$aCapo = if ($testo -match "`r`n") { "`r`n" } else { "`n" }
$righe = if ($testo) { @($testo -split "`r?`n") } else { @() }
$trovata = $false
$righe = @(foreach ($r in $righe) {
  if ($r -match ('^\s*' + [regex]::Escape($Chiave) + '\s*=')) { $trovata = $true; "$Chiave=$valore" } else { $r }
})
if (-not $trovata) { $righe += "$Chiave=$valore" }
[IO.File]::WriteAllText($FileEnv, ($righe -join $aCapo), $utf8)

$chi = if ($Macchina) { 'da questo PC' } else { "dall'utente $env:USERNAME su questo PC" }
Write-Host "$Chiave scritta cifrata in $(Split-Path -Leaf $FileEnv): si decifra solo $chi. Riavvia il Ponte." -ForegroundColor Green
