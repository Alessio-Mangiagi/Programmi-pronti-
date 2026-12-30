@echo off
rem "><(((º> sabusabu <º)))><"
rem Cifra una password del Ponte Trimble nel .env (DPAPI di Windows), senza scriverla in chiaro.
rem   cripta-segreto.bat                      -> TRAVASO_SQL_PASSWORD
rem   cripta-segreto.bat VFP_PASSWORD         -> un'altra chiave
rem   cripta-segreto.bat TRAVASO_SQL_PASSWORD -Macchina   -> decifrabile da ogni account di questo PC (servizi)
rem Se questo PC ha il suo profilo (.env.NOMEPC) la password va scritta li', altrimenti nel .env.
rem Dettagli: tools\cripta-segreto.ps1 e src\config.js (decifraSegreti, fileProfiloPc).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\cripta-segreto.ps1" %*
pause
