import type { IOperationsRepository } from '../../core/persistence/ports/operations.repository.port'
import { resolveDomainRepository } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import { SqliteOperationsRepository } from '../../db/providers/sqlite/sqlite-operations.repository'

/**
 * Servicio de Aplicación para Operaciones Industriales y Servicios (SRP + DIP):
 * Lavandería, Tenería, Recursos Humanos y Biometría.
 */
export class OperationsApplicationService {
  constructor(private readonly repo: IOperationsRepository) {}

  public get laundry() {
    return this.repo.laundry
  }

  public get tannery() {
    return this.repo.tannery
  }

  public get hr() {
    return this.repo.hr
  }

  public get biometric() {
    return this.repo.biometric
  }
}

export function resolveOperationsService(): OperationsApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const repo = resolveDomainRepository('operations', () => new SqliteOperationsRepository())
  return new OperationsApplicationService(repo)
}
