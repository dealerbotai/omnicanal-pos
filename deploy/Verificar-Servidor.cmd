@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Verificar-Servidor.ps1" %*
set "CODE=%ERRORLEVEL%"
echo.
if not "%CODE%"=="0" (
  echo Verificacion con fallas. Revisa los mensajes [FALLA] arriba.
) else (
  echo Verificacion completada sin fallas.
)
pause
exit /b %CODE%
