@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Exportar-Docs-Locales.ps1" %*
pause
