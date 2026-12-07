@echo off
if "%~1"=="" (
  echo Uso: Instalar-Desde-Paquete.cmd "C:\ruta\paquete-tailscale-YYYYMMDD-HHMMSS"
  echo Tambien puedes arrastrar la carpeta del paquete sobre este archivo.
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar-Servidor-Tailscale.ps1" -PackagePath "%~1" %*
echo.
pause
