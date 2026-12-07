import type Database from 'better-sqlite3'
import type {
  ISyncOutboxPort,
  IUnitOfWork,
  SyncOutboxEvent,
  TransactionContext
} from '../../../core/persistence/ports/data-provider.port'
import { enqueueSync } from '../../repositories/sync.repo'

export interface SqliteTransactionContext extends TransactionContext {
  readonly provider: 'sqlite'
  readonly db: Database.Database
}

export function isSqliteTx(tx?: TransactionContext): tx is SqliteTransactionContext {
  return Boolean(tx && tx.provider === 'sqlite' && 'db' in tx)
}

/**
 * Unidad de trabajo sobre `better-sqlite3` compatible con interfaces `async/await` (`Promise<T>`).
 * Usa `SAVEPOINT` numerados y una cola de exclusión mutua a nivel de raíz para garantizar
 * atomicidad real incluso cuando el caso de uso hace múltiples `await` intermedios.
 */
export class SqliteUnitOfWork implements IUnitOfWork {
  public readonly provider = 'sqlite' as const
  private seq = 0
  private mutex: Promise<void> = Promise.resolve()

  constructor(private readonly resolveDb: () => Database.Database) {}

  public async runInTransaction<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const release = await this.acquireLock()
    const db = this.resolveDb()
    const spName = `sp_uow_${++this.seq}`
    const tx: SqliteTransactionContext = {
      provider: 'sqlite',
      txId: spName,
      db
    }

    db.exec(`SAVEPOINT ${spName}`)
    try {
      const result = await work(tx)
      db.exec(`RELEASE SAVEPOINT ${spName}`)
      return result
    } catch (err) {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${spName}`)
        db.exec(`RELEASE SAVEPOINT ${spName}`)
      } catch {
        // Si la conexión abortó la transacción subyacente, conservar el error original
      }
      throw err
    } finally {
      release()
    }
  }

  private acquireLock(): Promise<() => void> {
    let releaseFn!: () => void
    const next = new Promise<void>((resolve) => {
      releaseFn = resolve
    })
    const prev = this.mutex
    this.mutex = prev.then(() => next)
    return prev.then(() => releaseFn)
  }
}

export class SqliteSyncOutboxAdapter implements ISyncOutboxPort {
  constructor(private readonly resolveDb: () => Database.Database) {}

  public async enqueue(event: SyncOutboxEvent, tx?: TransactionContext): Promise<void> {
    const db = isSqliteTx(tx) ? tx.db : this.resolveDb()
    enqueueSync(db, {
      tenantId: event.tenantId,
      entityType: event.entityType,
      entityId: event.entityId,
      operation: event.operation,
      payload: event.payload
    })
  }
}
