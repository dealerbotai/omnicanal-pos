@echo off
setlocal
title Omnicanal ERP - Servidor Central PocketBase (Tailscale)
set "PB_DIR=%~dp0"
if "%PB_DIR:~-1%"=="\" set "PB_DIR=%PB_DIR:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -File "%PB_DIR%\Instalar-PocketBase-Tailscale.ps1" -SourceDir "%PB_DIR%" %*
echo.
pause
