# Especificación de Meta Autónoma (`/goal`): Módulo OmniAsistente (Voz Nativa + Texto)

## 1. Contexto y Alcance Arquitectónico
Integrar el **OmniAsistente** en el proyecto `omnicanal-pos` (`C:\Users\gela6\2026\omnicanal`) como un copiloto operativo inteligente que coexiste en **Escritorio (Electron)**, **Web** y futuro entorno **Móvil**, utilizando el SDK oficial `@google/genai` (`gemini-2.5-flash`).

### Restricciones Clave de Diseño
- **Sin uso de cámara en nodos de escritorio:** Solo entrada por **Voz (Push-to-Talk / nota de voz en memoria `.webm`/`.ogg`)** y **Texto**, dado que no todos los nodos POS/CEDIS de los clientes cuentan con cámara.
- **Aislamiento estricto Multi-tenant (`tenant_id`) y por Rol:** Toda consulta o acción ejecutada por el asistente debe respetar el `tenant_id` y el almacén/sucursal activo de la sesión (`AuthProvider`).
- **Confirmación de Acciones de Escritura (Human-in-the-Loop):** Las consultas (stock, ventas, reportes) se ejecutan y responden de inmediato; las acciones mutables (crear transferencia entre almacenes, ajustar stock) devuelven una tarjeta de previsualización/confirmación antes de impactar SQLite.
- **Puente Desacoplado (`OmniAssistantBridge`):** Diseñado para funcionar por IPC en Electron (`src/main/ipc/`) y preparado para consumirse vía HTTP/WebSockets en Web/Móvil y futuros canales externos (WhatsApp / Meta Commerce).

---

## 2. Backlog de Implementación Paso a Paso (Criterio de Completitud para `/goal`)

- [x] **Fase 1: Dependencias y Configuración Segura de API Key**
  - Instalar `@google/genai` en `C:\Users\gela6\2026\omnicanal`.
  - Permitir configurar la `GEMINI_API_KEY` por tenant o globalmente desde `ConfigPage.tsx` (guardada en SQLite / variables de entorno) sin exponerla en el `renderer`.

- [x] **Fase 2: Motor Backend del OmniAsistente en Main Process (`src/main/assistant/`)**
  - Crear `src/main/assistant/omni-assistant.service.ts` usando `gemini-2.5-flash`.
  - Soportar entrada multimodal de **Audio nativo (`inlineData` en base64 `audio/webm` o `audio/ogg` sin Whisper/ffmpeg)** y **Texto**.
  - Definir `responseSchema` y *Function Declarations* conectadas a los repositorios existentes:
    1. `consultarStockMultialmacen` -> conectado a `src/main/db/repositories/inventory.repo.ts` y `warehouses.repo.ts`.
    2. `buscarProductoOSku` -> conectado a `src/main/db/repositories/products.repo.ts` y `variants.repo.ts`.
    3. `prepararBorradorTransferencia` -> valida origen, destino y existencias con `src/main/db/repositories/transfers.repo.ts`.
    4. `resumenVentasYReportes` -> conectado a `src/main/db/repositories/sales.repo.ts` y `reports.repo.ts`.

- [x] **Fase 3: Canal IPC y Tipos Compartidos (`src/shared/` y `src/preload/`)**
  - Registrar los canales `assistant:ask-text` y `assistant:ask-audio` en `src/shared/ipc-channels.ts`.
  - Crear el handler `src/main/ipc/assistant.handler.ts` y registrarlo en `src/main/ipc/registry.ts`.
  - Exponer `window.api.assistant` en `src/preload/index.ts` y tiparlo en `src/shared/types/pos-api.ts`.

- [x] **Fase 4: Interfaz Flotante "Walkie-Talkie Operativo" en React (`src/renderer/`)**
  - Crear el componente `src/renderer/src/components/assistant/OmniAssistantDock.tsx` e integrarlo en `src/renderer/src/app/AppLayout.tsx`.
  - Incluir captura de voz con `MediaRecorder` activable con botón Push-to-Talk o atajo de teclado (`F2` integrado con `useFunctionShortcuts.ts`).
  - Mostrar transcripción de lo que dijo el operador, respuesta estructurada del asistente y botón de confirmación en un clic cuando el asistente proponga una acción (ej. transferencia entre almacenes).

- [x] **Fase 5: Verificación y Pruebas (`typecheck` + `smoke`)**
  - Ejecutar `npm run typecheck` (`tsc --noEmit`) y `npm run prebuild` (`electron-vite build`) verificando cero errores de compilación.
  - Marcar todas las casillas de este archivo con `[x]` únicamente cuando la compilación pase limpia.
