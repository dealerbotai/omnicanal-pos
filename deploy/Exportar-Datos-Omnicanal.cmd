@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Exportar-Datos-Omnicanal.ps1" %*
echo.
pause
