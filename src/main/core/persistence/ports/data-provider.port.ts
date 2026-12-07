/**
 * Puertos base de infraestructura de datos (DIP / LSP / OCP).
 * Permiten que los servicios de aplicación trabajen indistintamente contra:
 *  - SQLite local (`better-sqlite3`)
 *  - PostgreSQL / Supabase remoto
 *  - API HTTP / Servidor puente Omnicanal
 *  - Memoria (`memory`) para pruebas unitarias instantáneas
 */

export type DataProviderKind = 'sqlite' | 'postgres' | 'http-api' | 'memory' | (string & {})

/**
 * Contexto opaco de transacción. Cada proveedor (SQLite savepoint, cliente PG `BEGIN/COMMIT`,
 * sesión en memoria, etc.) adjunta su propio handle interno sin filtrarlo a la capa de negocio.
 */
export interface TransactionContext {
  readonly provider: DataProviderKind
  readonly txId: string
}

/**
 * Unidad de Trabajo asíncrona (Unit of Work).
 * Todas las operaciones son `Promise<T>` para soportar tanto motores locales síncronos
 * como bases de datos en red o APIs REST sin cambiar las firmas del dominio.
 */
export interface IUnitOfWork {
  readonly provider: DataProviderKind
  runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T>
}

export interface SyncOutboxEvent {
  tenantId: string
  entityType: string
  entityId: string
  operation: 'create' | 'update' | 'delete'
  payload: Record<string, unknown>
}

/**
 * Puerto de bandeja de salida (Transactional Outbox) para réplica offline-first o eventos de dominio.
 * Un proveedor directo en la nube puede implementarlo como no-op o disparar webhooks directamente.
 */
export interface ISyncOutboxPort {
  enqueue(event: SyncOutboxEvent, tx?: TransactionContext): Promise<void>
}
