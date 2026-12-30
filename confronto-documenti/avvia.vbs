' Avvia il server Confronto Documenti (nascosto) e apre il browser.
' Doppio click per avviare. Per fermare il server: Gestione Attivita -> python.exe

Option Explicit

Dim shell, fso, http, scriptDir, pythonExe, serverUrl, i, ready
Set shell = CreateObject("WScript.Shell")
Set fso   = CreateObject("Scripting.FileSystemObject")
Set http  = CreateObject("MSXML2.XMLHTTP")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
serverUrl = "http://localhost:5001"

' Ambiente virtuale creato da Installa.bat; senza, il python nel PATH.
' Con la cartella della suite su due PC (OneDrive) un .venv creato sull'altro esiste ma non parte
' ("No Python at ...": dentro ha percorsi assoluti). Per questo si prova prima l'ambiente di questo PC,
' .venv-NOMEPC (lo crea Installa.bat quando .venv non parte), poi .venv solo se parte davvero.
' Stessa regola di shared\avvia\ambiente-python.bat, usata dai .bat.
Function PythonParte(exe)
    PythonParte = False
    If fso.FileExists(exe) Then
        ' 0 = finestra nascosta, True = aspetta: codice di uscita 0 se l'interprete parte
        PythonParte = (shell.Run("""" & exe & """ -c ""pass""", 0, True) = 0)
    End If
End Function

Dim venvPy, venvPc
venvPc = scriptDir & "\.venv-" & UCase(shell.ExpandEnvironmentStrings("%COMPUTERNAME%")) & "\Scripts\python.exe"
venvPy = scriptDir & "\.venv\Scripts\python.exe"
If PythonParte(venvPc) Then
    pythonExe = venvPc
ElseIf PythonParte(venvPy) Then
    pythonExe = venvPy
Else
    pythonExe = "python"
End If

' Istanza precedente rimasta appesa sulla porta 5001? Chiusura forzata prima
' di partire (helper condiviso della suite; True = aspetta che finisca).
shell.CurrentDirectory = scriptDir
shell.Run "cmd /c call """ & scriptDir & "\..\shared\avvia\libera-porta.bat"" 5001", 0, True

' Motore della firma digitale (PDF firmati .p7m, shared\firma): se il suo ambiente Python manca lo installa
' installa.bat, in una finestra nascosta e senza aspettarlo (serve la rete, circa un minuto la prima volta).
' Intanto il confronto parte lo stesso: solo i .p7m danno "componente non installato" finché non ha finito.
Dim firmaDir
firmaDir = scriptDir & "\..\shared\firma"
' (un .venv del motore arrivato da un altro PC esiste ma non parte: anche allora serve installa.bat)
Dim firmaPc
firmaPc = firmaDir & "\.venv-" & UCase(shell.ExpandEnvironmentStrings("%COMPUTERNAME%")) & "\Scripts\python.exe"
If Not fso.FileExists(firmaPc) And Not PythonParte(firmaDir & "\.venv\Scripts\python.exe") And fso.FileExists(firmaDir & "\installa.bat") Then
    shell.Run "cmd /c """ & firmaDir & "\installa.bat""", 0, False
End If

' Avvia il server con finestra nascosta (0 = hidden, False = non aspettare)
shell.Run """" & pythonExe & """ """ & scriptDir & "\server.py""", 0, False

' Aspetta finche il server risponde (max 30 secondi). Si controlla "/" e non
' un'/api: le API stanno dietro il gate SSO e senza login rispondono 401, che
' qui sembrerebbe "server spento" anche a server perfettamente su.
ready = False
For i = 1 To 30
    WScript.Sleep 1000
    On Error Resume Next
    http.Open "GET", serverUrl & "/", False
    ' "><(((º> sabusabu <º)))><"
    http.Send
    If Err.Number = 0 And http.Status = 200 Then
        ready = True
        Exit For
    End If
    On Error GoTo 0
Next

If ready Then
    shell.Run serverUrl
Else
    MsgBox "Server non avviato dopo 30 secondi. Controlla che Python e i pacchetti siano installati.", 48, "Confronto Documenti"
End If
