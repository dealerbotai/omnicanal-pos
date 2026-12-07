@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Finalizar-Instalacion-Servidor.ps1" %*
echo.
pause
endlocal
