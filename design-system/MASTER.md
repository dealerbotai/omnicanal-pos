# Omnicanal ERP & POS — Master Design System (`UI/UX Pro Max`)

> **Global Source of Truth** para decisiones visuales, tipográficas, de accesibilidad, densidad operativa e interacción en **Omnicanal ERP & POS** (Electron + React + Tailwind CSS + SQLite Local + PocketBase).

---

## 1. Identidad de Producto y Estilo Arquitectónico

- **Categoría:** Enterprise B2B ERP, Manufacturing (Calzado/Tenería) & High-Speed Retail POS (Offline-First Desktop).
- **Estilo Rector:** *Clean Enterprise Precision* — superficies sobrias en escala Slate, acento institucional único en **Azul Cobalto Ejecutivo (`#2563eb`)**, colores semánticos reservados exclusivamente para estado real de negocio (`success`, `warning`, `danger`, `info`) y **cero emojis como iconos estructurales** (uso estricto de iconos vectoriales `lucide-react` con trazo consistente).

---

## 2. Tokens Semánticos de Color (Light & Dark Mode WCAG AA+)

| Token CSS | Rol Semántico | Modo Claro (`:root`) | Modo Oscuro (`.dark`) | Contraste Mínimo |
| :--- | :--- | :--- | :--- | :--- |
| `--surface-sunken` | Lienzo base de la aplicación | `#f1f5f9` (Slate-100) | `#090e17` (Deep Slate) | Separación clara de tarjetas |
| `--surface-default` | Superficie de tarjetas, modales y tablas | `#ffffff` | `#0f172a` (Slate-900) | >= 4.5:1 con `--ink-default` |
| `--surface-muted` | Cabeceras de tabla, toolbars y barras secundarias | `#f8fafc` (Slate-50) | `#1e293b` (Slate-800) | >= 4.5:1 con `--ink-default` |
| `--line-default` | Bordes de contenedores y divisores | `#e2e8f0` (Slate-200) | `#1e293b` (Slate-800) | Visibilidad en ambos temas |
| `--line-strong` | Bordes de inputs y controles interactivos | `#cbd5e1` (Slate-300) | `#334155` (Slate-700) | Delimitación nítida |
| `--ink-default` | Texto primario y cifras contables | `#0f172a` (Slate-900) | `#f1f5f9` (Slate-100) | >= 12:1 (AAA) |
| `--ink-soft` | Texto secundario y descripciones | `#475569` (Slate-600) | `#94a3b8` (Slate-400) | >= 4.8:1 (AA) |
| `--ink-muted` | Metadatos, etiquetas auxiliares y atajos `<kbd>` | `#64748b` (Slate-500) | `#94a3b8` / `#64748b` | >= 4.5:1 en texto funcional |
| `--focus-blue` / `--brand-600` | Acción primaria (1 CTA por vista) y anillo de foco | `#2563eb` (Blue-600) | `#3b82f6` / `#2563eb` | Anillo `:focus-visible` 2px |

### Reglas de Color y Contraste
- **Prohibido transmitir estado solo con color:** Todo indicador de estado (`Sincronizado`, `Modo local`, `Remate`, `En tránsito`, `Vencida`) combina **icono vectorial + texto explícito + badge semántico**.
- **Paridad Light/Dark:** Nunca usar fondos pastel fijos (`bg-amber-50 text-amber-900`) sin su par oscuro (`dark:bg-amber-950/40 dark:border-amber-800/60 dark:text-amber-200`).

---

## 3. Tipografía y Cifras Tabulares

- **Familia Tipográfica:** `'Inter Variable'`, `-apple-system`, `BlinkMacSystemFont`, `'Segoe UI'`, `sans-serif` (`font-feature-settings: "cv02", "cv03", "cv04", "cv11"`).
- **Base y Escala:** Base `15px` en escritorio denso ERP (`line-height: 1.5`), encabezados `font-semibold` / `font-bold` con `text-wrap: balance`.
- **Alineación Numérica Obligatoria (`tabular-nums`):** Precios, existencias, tallas, contadores KPI, folios, relojes y columnas numéricas aplican siempre `font-variant-numeric: tabular-nums` (`.nums` / `.data-cell-num`) alineados a la derecha en tablas para evitar saltos horizontales (*CLS = 0*).

---

## 4. Navegación, Teclado y Ergonomía Cero-Mouse

1. **Estructura Persistente:**
   - **Sidebar Lateral Colapsable (`Ctrl + B`):** Agrupa las 8 áreas operativas; en `/pos` colapsa automáticamente a `56px` para maximizar el área de cobro.
   - **Cabecera Compacta (`44px`):** Miga de pan contextual (`Área > Módulo`), buscador global `Ctrl + K`, sucursal activa, estado de red en lenguaje de negocio, ayuda contextual (`? Ayuda`), selector de tema y perfil.
   - **Paleta Global de Comandos (`Ctrl + K`):** Salto instantáneo a cualquier módulo, búsqueda en vivo de SKUs y acciones rápidas con teclado (`↑`/`↓`/`Enter`/`Esc`).
2. **Accesibilidad Crítica (Priority 1):**
   - **Skip Link:** Enlace `Saltar al contenido principal` visible al tabular desde el inicio del documento hacia `<main id="main-content">`.
   - **Focus Ring Visible:** Anillo `:focus-visible` de `2px` en todos los botones, enlaces y controles sin eliminar el foco de teclado.
   - **Aria Labels & Live Regions:** Todo botón de solo icono declara `aria-label`; notificaciones `ToastViewport` usan `aria-live="polite"` sin robar el foco del lector de código de barras; errores de formulario usan `role="alert"`.

---

## 5. Movimiento, Carga y Retroalimentación

- **Micro-interacciones:** `150ms–200ms` usando propiedades no bloqueantes (`opacity`, `transform`, `color`, `background-color`).
- **Respeto a `prefers-reduced-motion`:** Regla global CSS que desactiva animaciones decorativas y reduce transiciones cuando el sistema operativo solicita movimiento reducido.
- **Estados Asíncronos:** Botones con `loading` deshabilitan doble envío (`aria-busy="true"`) mostrando spinner vectorial; tablas usan `SkeletonRows` en carga inicial y `EmptyState` accionable cuando no hay registros; confirmaciones no intrusivas vía `toast` auto-descartable (`3.4s–5.5s`).
