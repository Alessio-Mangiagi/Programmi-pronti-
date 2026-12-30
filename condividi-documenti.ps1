# "><(((º> sabusabu <º)))><"
# condividi-documenti.ps1 - Crea la cartella dei documenti delle commesse e la condivide in rete
# (shared/suite/CONTRATTI.md par. 14). Da eseguire UNA volta sul server della suite; lo lancia anche
# installa-suite.py (voce "Documenti delle commesse").
#
#   Tasto destro > Esegui con PowerShell        (chiede i permessi di amministratore)
#   powershell -ExecutionPolicy Bypass -File condividi-documenti.ps1
#   ... -Cartella "D:\Documenti commesse"       (default: SUITE_DOCUMENTI_DIR, altrimenti "Documenti commesse"
#                                                accanto a questo script, cioe' nella radice della suite)
#   ... -Gruppo "COSEDIL\Dipendenti"            (chi legge e scrive dalla rete; default: utenti autenticati)
#   ... -Rimuovi                                (toglie la condivisione e il permesso NTFS dato al gruppo: cartella
#                                                e file restano; con un gruppo scelto ripetere -Gruppo)
#
# Dentro ci sono le cartelle delle commesse (una per codice, o quella scelta nel portale): ci salvano i colleghi
# dalla rete e ci arriva la posta di <codice>@documenti.cosedilspa.com (ricevitore di VFP Transfer). I colleghi la
# aprono come \\<server>\Documenti commesse.
# Permessi: lettura e scrittura al gruppo, sia sulla condivisione sia sui permessi NTFS della cartella (servono
# tutti e due); controllo completo agli amministratori. Elenco "AccessBased": ognuno vede solo quello che puo' aprire.
# Rieseguibile: la condivisione si ricrea, i permessi NTFS si aggiungono.
#
# NOTA per chi edita: file ASCII (a parte la firma). PowerShell 5.1 legge gli script senza BOM come ANSI.

param(
    [string]$Cartella = '',
    [string]$Gruppo = '',
    [string]$Nome = 'Documenti commesse',
    [switch]$Rimuovi,
    [switch]$SenzaPausa
)

$ErrorActionPreference = 'Stop'

# Senza diritti di amministratore non si condivide: si rilancia elevato e si aspetta (l'installatore legge l'esito).
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $argomenti = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"", '-Nome', "`"$Nome`"")
    if ($Cartella) { $argomenti += @('-Cartella', "`"$Cartella`"") }
    if ($Gruppo) { $argomenti += @('-Gruppo', "`"$Gruppo`"") }
    if ($Rimuovi) { $argomenti += '-Rimuovi' }
    if ($SenzaPausa) { $argomenti += '-SenzaPausa' }
    $p = Start-Process powershell.exe -Verb RunAs -ArgumentList $argomenti -Wait -PassThru
    exit $p.ExitCode
}

function Fine([string]$messaggio, [int]$codice = 0) {
    Write-Host $messaggio
    if (-not $SenzaPausa) { Read-Host 'Invio per chiudere' | Out-Null }
    exit $codice
}

try {
    if (-not $Cartella) {
        # stessa regola di suite_link.cartella_documenti(): variabile di sistema, altrimenti accanto allo script
        $Cartella = if ($env:SUITE_DOCUMENTI_DIR) { $env:SUITE_DOCUMENTI_DIR } else { Join-Path $PSScriptRoot 'Documenti commesse' }
    }
    $esistente = Get-SmbShare -Name $Nome -ErrorAction SilentlyContinue
    if ($esistente) {
        Remove-SmbShare -Name $Nome -Force
        Write-Host "Tolta la condivisione precedente '$Nome' ($($esistente.Path))."
    }
    if ($Rimuovi) {
        # Si toglie anche il permesso NTFS di modifica dato al gruppo da questo script (30/12/2026): prima restava,
        # e chi entrava sul server per un'altra via (un'altra condivisione sopra la cartella, il desktop remoto)
        # continuava a leggere e scrivere i documenti delle commesse. Solo la voce esplicita di quel gruppo su
        # questa cartella: i permessi ereditati e quelli degli altri non si toccano.
        $tolto = ''
        if (Test-Path -LiteralPath $Cartella) {
            $g = if ($Gruppo) { $Gruppo } else { (New-Object Security.Principal.SecurityIdentifier('S-1-5-11')).Translate([Security.Principal.NTAccount]).Value }
            & icacls.exe "$Cartella" /remove:g "$g" | Out-Null
            if ($LASTEXITCODE -eq 0) { $tolto = " Tolto anche il permesso di modifica di '$g' sulla cartella." }
            else { $tolto = " ATTENZIONE: il permesso NTFS di '$g' sulla cartella non e' stato tolto (icacls codice $LASTEXITCODE): toglilo a mano." }
        }
        Fine "Condivisione '$Nome' tolta.$tolto La cartella $Cartella e i file restano."
    }

    New-Item -ItemType Directory -Force -Path $Cartella | Out-Null
    # nomi dei gruppi dai SID: su Windows in italiano "Utenti autenticati" e "Administrators" hanno nomi diversi
    if (-not $Gruppo) {
        $Gruppo = (New-Object Security.Principal.SecurityIdentifier('S-1-5-11')).Translate([Security.Principal.NTAccount]).Value
    }
    $admin = (New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')).Translate([Security.Principal.NTAccount]).Value
    New-SmbShare -Name $Nome -Path $Cartella -ChangeAccess $Gruppo -FullAccess $admin `
        -FolderEnumerationMode AccessBased -Description 'Suite Cosedil - documenti delle commesse' | Out-Null
    # NTFS: modifica (leggere, scrivere, cancellare) sulla cartella e su tutto quello che conterra'
    & icacls.exe "$Cartella" /grant "${Gruppo}:(OI)(CI)M" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "icacls non ha dato i permessi a $Gruppo (codice $LASTEXITCODE)" }
    Fine ("Fatto: $Cartella condivisa come \\$env:COMPUTERNAME\$Nome, lettura e scrittura per '$Gruppo'.")
} catch {
    Fine "ERRORE: $($_.Exception.Message)" 1
}
