---
name: manual-usuario-rag
description: Mantiene actualizado el Manual de Usuario Operativo (docs/MANUAL_USUARIO.md) y sincroniza la base de conocimiento funcional para que el módulo OmniAsistente pueda responder dudas de operación de cualquier pantalla, flujo o atajo del sistema.
---

# Skill: Manual de Usuario & Base de Conocimiento del OmniAsistente

## Objetivo
Garantizar que cada módulo, pantalla, flujo operativo y atajo de teclado (`F1`–`F12`, `Ctrl+1`, `Ctrl+2`, `Ctrl+Espacio`) de **Omnicanal ERP & POS** esté documentado de forma clara, estructurada por secciones (`## Módulo: ...`) y optimizada para ser consultada tanto por operadores humanos como por el servicio `OmniAssistantService` (RAG local).

## Reglas de Ejecución
1. **Inspección del Código Real:** Antes de documentar, revisa `src/renderer/src/app/navigation.ts`, `src/renderer/src/app/workspaces.ts` y las páginas en `src/renderer/src/pages/*.tsx`.
2. **Estructura compatible con RAG del OmniAsistente:**
   - Usa encabezados Markdown `## [MÓDULO]` claros con palabras clave, atajo de teclado, permisos requeridos y pasos numerados (`1.`, `2.`, `3.`).
   - Incluye una sección de **Preguntas Frecuentes Operativas (FAQ)** al final de cada módulo (ej. *"¿Cómo reimprimo un ticket?"*, *"¿Cómo imprimo etiquetas Code-128 de calzado?"*, *"¿Cómo recibo una transferencia en tránsito?"*).
3. **No Bloquear el Desarrollo:** Escribe únicamente en `docs/MANUAL_USUARIO.md` sin alterar componentes visuales activos salvo que se solicite actualizar la herramienta `consultarManualOperativo` en `src/main/assistant/omni-assistant.service.ts`.
