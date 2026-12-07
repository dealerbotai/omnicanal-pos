Product Requirements Document (PRD): POS Omnicanal, Multialmacén y Multi-tenant de Escritorio
1. Visión General del Producto
Sistema de Punto de Venta (POS) e Inventario de escritorio nativo desarrollado con Electron, construido bajo una arquitectura Offline-First con base de datos local (SQLite) y soporte Multi-tenant. El software permite operar múltiples sucursales y centros de distribución de forma independiente o conectada, con capacidades de gestión logística avanzadas (multialmacén con roles específicos) y sincronización omnicanal con plataformas de comercio electrónico (Shopify, WooCommerce y Catálogos de Facebook / Meta Commerce).

2. Objetivos Principales
Aislamiento por Tenant (Multi-tenant): Permitir que múltiples empresas o marcas utilicen la misma infraestructura de software de forma completamente independiente y segura.

Flexibilidad Logística (Multialmacén y Multipunto de Venta): Soportar redes de distribución complejas donde coexisten almacenes puros (CEDIS), puntos de venta sin stock propio y tiendas mixtas.

Operación Híbrida y Robusta: Mantener la venta local activa mediante Offline-First y sincronizar existencias de manera centralizada hacia canales digitales.

3. Requisitos Funcionales y Arquitectónicos
A. Arquitectura Multi-tenant (Multi-empresa)
Aislamiento de Datos: Cada Tenant (inquilino/empresa) cuenta con su propio espacio lógico o base de datos aislada, asegurando que los productos, ventas, clientes y configuraciones de API de Shopify/WooCommerce no se crucen entre empresas.

Gestión de Suscripciones y Roles Globales: Panel de control maestro para administrar tenants, licencias de uso y credenciales de acceso por cada organización.

B. Módulo de Multialmacén y Multipunto de Venta (Roles Logísticos)
El sistema permite configurar nodos de red con tres comportamientos distintos:

Almacén Puro (CEDIS / Bodega): Nodos dedicados exclusivamente a la recepción de mercancía, almacenamiento masivo, transferencias y control de stock central. No realizan cobros ni ventas directas al público.

Punto de Venta Puro: Cajas o sucursales de venta que operan sin inventario local físico propio; consultan el stock en tiempo real y despachan o solicitan la mercancía directamente desde un almacén asignado.

Punto de Venta Mixto (Tienda Tradicional): Nodos que funcionan simultáneamente como almacén físico local y punto de venta con caja registradora.

Transferencias de Stock: Capacidad de realizar traslados internos de mercancía entre almacenes y puntos de venta, con registro de estado (En tránsito, Recibido, Cancelado).

C. Módulo de Punto de Venta e Inventario Local
Interfaz rápida optimizada para escáner, búsqueda por SKU/código de barras y operación táctil.

Control de cajas, turnos de cajero, arqueos y métodos múltiples de pago.

Hardware: Soporte para impresoras térmicas, lectores y cajones de dinero mediante Node.js.

D. Sincronización Omnicanal (Shopify, WooCommerce, Meta Commerce)
Mapeo Multi-tienda: Cada tenant puede vincular sus canales digitales (Shopify, WooCommerce, Facebook) de forma independiente.

Gestión de Stock Distribuido: Las ventas online pueden descontar el inventario de un almacén o punto de venta específico configurado como "canal web principal".

Sincronización Bidireccional con Cola (Sync Queue): Registro offline de ventas y actualizaciones de stock sincronizadas automáticamente al recuperar conectividad.

4. Requisitos No Funcionales
Arquitectura Offline-First: SQLite local robusto por nodo y tenant.

Empaquetado Nativo: Compilación multiplataforma para Windows, Linux y macOS mediante electron-builder.

Seguridad y Privacidad: Encriptación de credenciales de API de comercio electrónico y separación estricta de consultas SQL por ID de tenant.