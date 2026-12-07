@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar-Servidor-Tailscale.ps1" %*
echo.
pause
