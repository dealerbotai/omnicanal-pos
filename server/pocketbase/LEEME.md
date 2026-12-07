# Omnicanal ERP & POS — Nodo Central PocketBase (Tailscale)

Todas las instancias de **Omnicanal ERP & POS** son 100% idénticas y operan localmente sobre `better-sqlite3` (`pos.db`).
Esta carpeta contiene únicamente lo necesario para el equipo o VPS conectado a **Tailscale**.

## ¿Qué copiar al equipo con Tailscale?
Copia la carpeta completa `server\pocketbase` (contiene `pocketbase.exe`, `pb_migrations`, `pb_hooks` y los scripts de arranque).

## ¿Qué ejecutar?

### En Windows (ej. Nodo Tailscale `100.87.226.30`):
Haz doble clic en **`Iniciar-PocketBase.cmd`** (recomendado: clic derecho -> *Ejecutar como administrador* la primera vez para abrir el puerto `4580` en el Firewall y registrar el arranque automático con Windows).

El script automáticamente:
1. Instala/actualiza PocketBase en `C:\OmnicanalPocketBase` (puerto `4580` por defecto).
2. Ejecuta las migraciones automáticas (`omnicanal_licenses` y `omnicanal_records` con índices por secuencia `seq`).
3. Conserva las carpetas `pb_public\app-updates` y `pb_public\botas` para actualizaciones e imágenes.
4. Muestra la URL Tailscale lista para pegar en **Sincronización** de cualquier terminal (por defecto ya viene preconfigurada `http://100.87.226.30:4580`).

### En Linux / VPS Ubuntu o Debian:
```bash
chmod +x iniciar-pocketbase-linux.sh
./iniciar-pocketbase-linux.sh
```
