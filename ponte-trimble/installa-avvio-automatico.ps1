# "><(((º> sabusabu <º)))><"
# installa-avvio-automatico.ps1 - fa partire il Ponte Trimble da solo, senza finestre, appena si
# entra in Windows, e lo tiene acceso: un'Attivita' pianificata lancia guardiano.vbs all'accesso
# e poi ogni 5 minuti; il guardiano avvia il Ponte solo se la porta 3011 non e' in ascolto.
# Perche': il protocollo automatico (src/protocollo.js) parte appena possibile dopo PROTOCOLLO_ORA,
# quindi serve il Ponte su appena il PC e' acceso, anche se nessuno apre il programma a mano.
#
# Uso (PowerShell, nella cartella del Ponte; non servono privilegi di amministratore):
#   powershell -ExecutionPolicy Bypass -File installa-avvio-automatico.ps1           installa
#   powershell -ExecutionPolicy Bypass -File installa-avvio-automatico.ps1 -Remove   toglie
#
# L'attivita' gira con l'utente che la installa (solo quando e' collegato): cosi' il Ponte vede le
# stesse cartelle di rete e le stesse credenziali dell'utente, come quando lo si avvia a mano.
param([switch]$Remove)

$nomeAttivita = 'Ponte Trimble Cosedil'
$qui = $PSScriptRoot
$io = [Security.Principal.WindowsIdentity]::GetCurrent().Name

if ($Remove) {
    Unregister-ScheduledTask -TaskName $nomeAttivita -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Avvio automatico del Ponte Trimble rimosso. Il Ponte, se acceso, resta acceso fino al prossimo riavvio."
    return
}

$guardiano = Join-Path $qui 'guardiano.vbs'
if (-not (Test-Path $guardiano)) { throw "manca $guardiano" }
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'

$azione = New-ScheduledTaskAction -Execute $wscript -Argument ('"' + $guardiano + '"') -WorkingDirectory $qui

# Due inneschi: all'accesso (PC appena acceso) e ogni 5 minuti per sempre (Ponte chiuso o caduto).
$allAccesso = New-ScheduledTaskTrigger -AtLogOn -User $io
$ogni5 = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
# Durata vuota = ripeti per sempre ([TimeSpan]::MaxValue produce un XML che Windows rifiuta).
$ogni5.Repetition.Duration = ''

$chi = New-ScheduledTaskPrincipal -UserId $io -LogonType Interactive -RunLevel Limited
# StartWhenAvailable: se l'orario e' passato a PC spento, parte appena puo'. Nessun limite di durata,
# e un controllo non si accavalla al precedente.
$regole = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $nomeAttivita -Action $azione -Trigger @($allAccesso, $ogni5) `
    -Principal $chi -Settings $regole -Description 'Tiene acceso il Ponte Trimble (porta 3011) per il protocollo automatico.' -Force | Out-Null

Write-Host "Avvio automatico installato: '$nomeAttivita' per $io (all'accesso e ogni 5 minuti)."
Write-Host "Registro degli avvii: $qui\data\avvio-automatico.log"
