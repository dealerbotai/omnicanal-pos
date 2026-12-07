@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Publicar-Updates.ps1" %*
echo.
pause
