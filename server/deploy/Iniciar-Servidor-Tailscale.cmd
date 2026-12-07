@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Iniciar-Servidor-Tailscale.ps1" %*
echo.
pause
