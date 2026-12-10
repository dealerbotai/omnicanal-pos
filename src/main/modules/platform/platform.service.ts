import type { IPlatformRepository } from '../../core/persistence/ports/platform.repository.port'
import { resolveDomainRepository } from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'

/**
 * Servicio de Aplicación de Plataforma, Seguridad, Licencias, Sync y Configuración (SRP + DIP).
 */
export class PlatformApplicationService {
  constructor(private readonly repo: IPlatformRepository) {}

  public get users() {
    return this.repo.users
  }

  public get licenses() {
    return this.repo.licenses
  }

  public get audit() {
    return this.repo.audit
  }

  public get sync() {
    return this.repo.sync
  }

  public get system() {
    return this.repo.system
  }

  public get tickets() {
    return this.repo.tickets
  }
}

export function resolvePlatformService(): PlatformApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const repo = resolveDomainRepository('platform')
  return new PlatformApplicationService(repo)
}
