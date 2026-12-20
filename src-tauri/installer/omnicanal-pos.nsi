; Omnicanal POS — Instalador nativo NSIS (Tauri v2 + Rust)
; Compatible con auto-actualización de omnicanal-desktop-core/src/updater.rs (/S)
; y con migración limpia desde instalaciones previas de Electron (com.omnicanal.pos).
; Conserva intacta la base de datos local %APPDATA%\eskinboots-pos\pos.db.

Unicode True

!ifndef APP_VERSION
  !define APP_VERSION "0.4.0"
!endif
!ifndef REPO_ROOT
  !define REPO_ROOT "..\.."
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\..\release\Omnicanal.POS.Setup.${APP_VERSION}.exe"
!endif
!ifndef INCLUDE_SEED_DB
  !define INCLUDE_SEED_DB "1"
!endif

!define APP_NAME "Omnicanal POS"
!define APP_ID "com.omnicanal.pos"
!define APP_PUBLISHER "Omnicanal"
!define APP_EXE "Omnicanal POS.exe"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
!define WEBVIEW2_CLIENT_GUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define WEBVIEW2_BOOTSTRAPPER_URL "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

SetCompressor /SOLID lzma
SetCompressorDictSize 32
RequestExecutionLevel user

Name "${APP_NAME} ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\omnicanal-pos"
InstallDirRegKey HKCU "${UNINSTALL_KEY}" "InstallLocation"
BrandingText "${APP_NAME} v${APP_VERSION} · Tauri v2 + Rust"

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=1034 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=1034 "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de ${APP_NAME} (Tauri v2 + Rust)"
VIAddVersionKey /LANG=1034 "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey /LANG=1034 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1034 "LegalCopyright" "© ${APP_PUBLISHER}"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!insertmacro GetParameters
!insertmacro GetOptions
!insertmacro GetSize

!define MUI_ABORTWARNING
!define MUI_ICON "${REPO_ROOT}\src-tauri\icons\icon.ico"
!define MUI_UNICON "${REPO_ROOT}\src-tauri\icons\icon.ico"

!define MUI_WELCOMEPAGE_TITLE "Instalación de ${APP_NAME} v${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará ${APP_NAME} (motor nativo Rust + Tauri v2) en tu equipo.$\r$\n$\r$\nSi ya tenías instalada una versión anterior de Electron, los archivos antiguos serán reemplazados conservando intacta tu base de datos y configuración local.$\r$\n$\r$\nHaz clic en Siguiente para continuar."
!insertmacro MUI_PAGE_WELCOME

!macro EnsureTargetClosed
  nsExec::ExecToLog 'taskkill /F /IM "Omnicanal POS.exe" /T'
  Pop $0
  nsExec::ExecToLog 'taskkill /F /IM "omnicanal-pos-tauri.exe" /T'
  Pop $0
  Sleep 600
!macroend

!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "${APP_NAME} instalado correctamente"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${APP_NAME} ahora"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Spanish"

Var IsSmoke
Var NoLaunch
Var Wv2Version
Var InstalledSizeKB

Function .onInit
  StrCpy $IsSmoke "0"
  StrCpy $NoLaunch "0"

  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/SMOKE" $R1
  ${IfNot} ${Errors}
    StrCpy $IsSmoke "1"
  ${EndIf}

  ClearErrors
  ${GetOptions} $R0 "/NOLAUNCH" $R1
  ${IfNot} ${Errors}
    StrCpy $NoLaunch "1"
  ${EndIf}
FunctionEnd

Section "Instalar ${APP_NAME}" SecMain
  SectionIn RO

  ; 1. Cerrar instancias previas para evitar bloqueo de archivos en actualizaciones
  ${If} $IsSmoke == "0"
    !insertmacro EnsureTargetClosed
  ${EndIf}

  ; 2. Limpiar artefactos obsoletos de Electron si existían en $INSTDIR
  Delete "$INSTDIR\chrome_*.pak"
  Delete "$INSTDIR\resources.pak"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\ffmpeg.dll"
  Delete "$INSTDIR\d3dcompiler_47.dll"
  Delete "$INSTDIR\libEGL.dll"
  Delete "$INSTDIR\libGLESv2.dll"
  Delete "$INSTDIR\vk_swiftshader.dll"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\vulkan-1.dll"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\resources\app.asar"
  Delete "$INSTDIR\resources\app-update.yml"
  Delete "$INSTDIR\resources\elevate.exe"
  RMDir /r "$INSTDIR\resources\app.asar.unpacked"
  RMDir /r "$INSTDIR\locales"

  ; 3. Copiar archivos nativos de la aplicación
  SetOutPath "$INSTDIR"
  File "/oname=${APP_EXE}" "${REPO_ROOT}\resources\bin\omnicanal-pos-tauri.exe"

  SetOutPath "$INSTDIR\docs"
  File "${REPO_ROOT}\docs\MANUAL_USUARIO.md"

  SetOutPath "$INSTDIR\resources"
  File "${REPO_ROOT}\src-tauri\icons\icon.ico"
  !if "${INCLUDE_SEED_DB}" == "1"
    File "${REPO_ROOT}\resources\seed-database.db"
  !endif

  ; 4. Verificar Microsoft Edge WebView2 Runtime (solo descarga si falta en el equipo)
  ${If} $IsSmoke == "0"
    StrCpy $Wv2Version ""
    ReadRegStr $Wv2Version HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT_GUID}" "pv"
    ${If} $Wv2Version == ""
      ReadRegStr $Wv2Version HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT_GUID}" "pv"
    ${EndIf}
    ${If} $Wv2Version == ""
      ReadRegStr $Wv2Version HKCU "Software\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT_GUID}" "pv"
    ${EndIf}

    ${If} $Wv2Version == ""
      DetailPrint "Descargando Microsoft Edge WebView2 Runtime..."
      nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri ''${WEBVIEW2_BOOTSTRAPPER_URL}'' -OutFile ''$TEMP\MicrosoftEdgeWebview2Setup.exe'' -UseBasicParsing; exit 0 } catch { exit 1 }"'
      Pop $0
      ${If} $0 == 0
        DetailPrint "Instalando Microsoft Edge WebView2 Runtime..."
        ExecWait '"$TEMP\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
        Delete "$TEMP\MicrosoftEdgeWebview2Setup.exe"
      ${Else}
        DetailPrint "Aviso: no se pudo descargar WebView2 Runtime. Instálalo manualmente si la ventana no abre."
      ${EndIf}
    ${Else}
      DetailPrint "Microsoft Edge WebView2 Runtime detectado (v$Wv2Version)."
    ${EndIf}
  ${EndIf}

  ; 5. Generar desinstalador
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\Uninstall ${APP_NAME}.exe"

  ; 6. Accesos directos y registro en Panel de Control (omitidos en modo /SMOKE)
  ${If} $IsSmoke == "0"
    CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\resources\icon.ico" 0
    CreateShortcut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\resources\icon.ico" 0

    ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
    IntFmt $InstalledSizeKB "0x%08X" $0

    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\resources\icon.ico"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall ${APP_NAME}.exe"'
    WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall ${APP_NAME}.exe" /S'
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
    WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" $InstalledSizeKB
  ${EndIf}

  ; 7. En instalación silenciosa (auto-updater /S), relanzar automáticamente salvo /NOLAUNCH o /SMOKE
  IfSilent 0 +4
  ${If} $NoLaunch == "0"
    ${AndIf} $IsSmoke == "0"
    Exec '"$INSTDIR\${APP_EXE}"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  ; Cerrar instancias activas antes de borrar archivos
  !insertmacro EnsureTargetClosed

  ; Borrar archivos instalados (NUNCA tocar %APPDATA%\eskinboots-pos\pos.db)
  Delete "$INSTDIR\${APP_EXE}"
  Delete "$INSTDIR\Uninstall ${APP_NAME}.exe"
  Delete "$INSTDIR\docs\MANUAL_USUARIO.md"
  RMDir "$INSTDIR\docs"
  Delete "$INSTDIR\resources\icon.ico"
  Delete "$INSTDIR\resources\seed-database.db"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR"

  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
SectionEnd
