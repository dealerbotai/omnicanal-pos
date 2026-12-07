---
name: documentacion-tecnica
description: Mantiene actualizada la Guía de Arquitectura y Desarrollo Técnico (docs/GUIA_TECNICA_DESARROLLADORES.md) documentando el flujo Electron (main/preload/renderer), canales IPC, repositorios SQLite multitenant, ACL y sistema de diseño.
---

# Skill: Documentación Técnica y Arquitectura para Desarrolladores

## Objetivo
Mantener al día `docs/GUIA_TECNICA_DESARROLLADORES.md` para que cualquier desarrollador o colaborador externo comprenda de inmediato cómo está construido **Omnicanal ERP & POS**, cómo agregar un nuevo módulo de principio a fin y cuáles son las reglas innegociables de arquitectura.

## Reglas de Ejecución
1. **Cobertura Arquitectónica Obligatoria:**
   - **Arquitectura de 3 Procesos Electron (`electron-vite`):** `src/main` (Node.js + `better-sqlite3` + `@google/genai`), `src/preload` (`contextBridge`), `src/renderer` (React 18 + Tailwind CSS + React Router) y `src/shared` (contratos IPC, tipos y ACL).
   - **Aislamiento Multitenant Estricto:** Explicación de cómo cada tabla en `src/main/db/schema.sql` y cada repositorio en `src/main/db/repositories/*.repo.ts` filtra por `tenant_id`.
   - **Receta Paso a Paso para Crear o Modificar un Módulo:**
     1. Migración / Tabla en `schema.sql` y `client.ts`
     2. Repositorio en `src/main/db/repositories/`
     3. Canal en `src/shared/ipc-channels.ts`
     4. Handler IPC con `requirePermission(...)` en `src/main/ipc/` y registro en `registry.ts`
     5. Exposición tipada en `src/preload/index.ts` y `src/shared/types/pos-api.ts`
     6. Vista React en `src/renderer/src/pages/` usando los componentes de `src/renderer/src/components/ui/`
   - **Integración con OmniAsistente:** Cómo declarar nuevas herramientas (`FunctionDeclaration`) en `src/main/assistant/omni-assistant.service.ts`.
2. **No Bloquear el Desarrollo:** Trabaja de forma aislada sobre `docs/GUIA_TECNICA_DESARROLLADORES.md`.
