import type { ICommercialRepository } from '../../core/persistence/ports/commercial.repository.port'
import type { IUnitOfWork } from '../../core/persistence/ports/data-provider.port'
import {
  getDataProvider,
  resolveDomainRepository
} from '../../core/persistence/provider-registry'
import { ensureDefaultSqliteProviderRegistered } from '../../db/providers/sqlite'
import { SqliteCommercialRepository } from '../../db/providers/sqlite/sqlite-commercial.repository'

export interface CommercialServiceDeps {
  readonly unitOfWork: IUnitOfWork
  readonly commercialRepo: ICommercialRepository
}

/**
 * Servicio de Aplicación Comercial y Logístico (SRP + DIP).
 * Desacopla Productos, Inventario, Almacenes, Traspasos, Turnos de Caja,
 * Clientes, Proveedores y Pedidos de Compra del motor físico de datos.
 */
export class CommercialApplicationService {
  constructor(private readonly deps: CommercialServiceDeps) {}

  public get inventory() {
    return this.deps.commercialRepo.inventory
  }

  public get products() {
    return this.deps.commercialRepo.products
  }

  public get warehouses() {
    return this.deps.commercialRepo.warehouses
  }

  public get transfers() {
    return this.deps.commercialRepo.transfers
  }

  public get sessions() {
    return this.deps.commercialRepo.sessions
  }

  public get customers() {
    return this.deps.commercialRepo.customers
  }

  public get suppliers() {
    return this.deps.commercialRepo.suppliers
  }

  public get purchases() {
    return this.deps.commercialRepo.purchases
  }
}

export function resolveCommercialService(): CommercialApplicationService {
  ensureDefaultSqliteProviderRegistered()
  const provider = getDataProvider()
  const commercialRepo = resolveDomainRepository(
    'commercial',
    () => new SqliteCommercialRepository()
  )
  return new CommercialApplicationService({
    unitOfWork: provider.unitOfWork,
    commercialRepo
  })
}
