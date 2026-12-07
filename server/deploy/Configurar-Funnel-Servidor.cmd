@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Configurar-Funnel-Servidor.ps1" %*
echo.
pause
