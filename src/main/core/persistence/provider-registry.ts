import type { IChannelsAndReportsRepository } from './ports/channels-and-reports.repository.port'
import type { ICommercialRepository } from './ports/commercial.repository.port'
import type { DataProviderKind, ISyncOutboxPort, IUnitOfWork } from './ports/data-provider.port'
import type { IOperationsRepository } from './ports/operations.repository.port'
import type { IPlatformRepository } from './ports/platform.repository.port'
import type { IProductionRepository } from './ports/production.repository.port'
import type { ISalesRepository } from './ports/sales.repository.port'
import type { ITechnicalSheetsRepository } from './ports/technical-sheets.repository.port'

export interface DomainRepositoryMap {
  commercial: ICommercialRepository
  channelsAndReports: IChannelsAndReportsRepository
  operations: IOperationsRepository
  platform: IPlatformRepository
}

/**
 * Contenedor central de repositorios por proveedor de datos (DIP + OCP + LSP).
 * Desacopla todos los dominios del ERP/POS del motor físico (`sqlite`, `postgres`, `http-api`, `memory`).
 */
export interface DataProviderContainer {
  readonly kind: DataProviderKind
  readonly unitOfWork: IUnitOfWork
  readonly syncOutbox: ISyncOutboxPort
  readonly sales: ISalesRepository
  readonly technicalSheets: ITechnicalSheetsRepository
  readonly production: IProductionRepository
  readonly domainRepositories?: Partial<DomainRepositoryMap> & Record<string, unknown>
}

export type DataProviderFactory = () => DataProviderContainer

const providerFactories = new Map<DataProviderKind, DataProviderFactory>()
const providerInstances = new Map<DataProviderKind, DataProviderContainer>()
const fallbackSqliteDomainRepos = new Map<string, unknown>()
let activeProviderKind: DataProviderKind = 'sqlite'

export function hasDataProvider(kind: DataProviderKind): boolean {
  return providerFactories.has(kind)
}

export function registerDataProvider(kind: DataProviderKind, factory: DataProviderFactory): void {
  providerFactories.set(kind, factory)
  providerInstances.delete(kind)
}

export function setActiveDataProvider(kind: DataProviderKind): void {
  if (!providerFactories.has(kind)) {
    throw new Error(
      `[DataProviderRegistry] El proveedor "${kind}" no está registrado. Registrados: ${Array.from(providerFactories.keys()).join(', ') || 'ninguno'}`
    )
  }
  activeProviderKind = kind
}

export function getActiveDataProviderKind(): DataProviderKind {
  return activeProviderKind
}

export function getDataProvider(kind: DataProviderKind = activeProviderKind): DataProviderContainer {
  const existing = providerInstances.get(kind)
  if (existing) return existing

  const factory = providerFactories.get(kind)
  if (!factory) {
    throw new Error(
      `[DataProviderRegistry] No existe fábrica registrada para el proveedor de datos "${kind}".`
    )
  }
  const instance = factory()
  providerInstances.set(kind, instance)
  return instance
}

export function resolveDomainRepository<K extends keyof DomainRepositoryMap>(
  domainKey: K,
  defaultSqliteFactory?: () => DomainRepositoryMap[K]
): DomainRepositoryMap[K]
export function resolveDomainRepository<TRepo>(
  domainKey: string,
  defaultSqliteFactory?: () => TRepo
): TRepo
export function resolveDomainRepository<TRepo>(
  domainKey: keyof DomainRepositoryMap | (string & {}),
  defaultSqliteFactory?: () => TRepo
): TRepo {
  const provider = getDataProvider()
  const custom = provider.domainRepositories?.[domainKey] as TRepo | undefined
  if (custom) return custom

  if (provider.kind === 'sqlite' && defaultSqliteFactory) {
    if (!fallbackSqliteDomainRepos.has(domainKey)) {
      fallbackSqliteDomainRepos.set(domainKey, defaultSqliteFactory())
    }
    return fallbackSqliteDomainRepos.get(domainKey) as TRepo
  }

  throw new Error(
    `[DataProviderRegistry] El proveedor activo "${provider.kind}" no provee implementación para el dominio "${domainKey}".`
  )
}

export function resetDataProviderInstances(): void {
  providerInstances.clear()
  fallbackSqliteDomainRepos.clear()
}
