' "><(((º> sabusabu <º)))><"
' guardiano.vbs - tiene acceso il Ponte Trimble, senza finestre e senza aprire il browser.
' Lo lancia l'attivita' pianificata "Ponte Trimble Cosedil" (installa-avvio-automatico.ps1):
' all'accesso a Windows e poi ogni 5 minuti. Se la porta 3011 e' gia' in ascolto esce subito
' (costa nulla); altrimenti avvia "node server.js" nella cartella del Ponte, con il suo .env.
' Serve al protocollo automatico (src/protocollo.js): il giro parte appena possibile dopo
' PROTOCOLLO_ORA, quindi il Ponte deve essere su appena il PC si accende.
' Uscita del server in data\avvio-automatico.log (aggiunta in coda, per capire un avvio fallito).
Option Explicit

Dim sh, fso, qui, q, nodo, log, comando
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
q = Chr(34)
qui = fso.GetParentFolderName(WScript.ScriptFullName)

' 1. Il Ponte e' gia' acceso? netstat + findstr: codice 0 = trovata una riga in ascolto sulla 3011.
'    Terzo parametro True = aspetta la risposta; 0 = nessuna finestra.
If sh.Run("cmd /c netstat -ano -p TCP | findstr /R /C:"":3011 .*LISTENING"" >nul", 0, True) = 0 Then
  WScript.Quit 0
End If

' 2. Node: quello installato per l'utente (%LOCALAPPDATA%\Programs\nodejs) se c'e', altrimenti il PATH.
nodo = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
If Not fso.FileExists(nodo) Then nodo = "node"

If Not fso.FolderExists(fso.BuildPath(qui, "data")) Then fso.CreateFolder fso.BuildPath(qui, "data")
log = fso.BuildPath(qui, "data\avvio-automatico.log")

' 3. Avvio nascosto (0) e senza aspettare (False): il server resta su finche' il PC e' acceso.
sh.CurrentDirectory = qui
comando = "cmd /c " & q & q & nodo & q & " server.js >> " & q & log & q & " 2>&1" & q
sh.Run comando, 0, False
