@echo off
setlocal
if "%~1"=="" (
  echo Uso: Importar-Docs-Locales.cmd "C:\ruta\docs-local-YYYYMMDD-HHMMSS.json"
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Importar-Docs-Locales.ps1" "%~1"
pause
