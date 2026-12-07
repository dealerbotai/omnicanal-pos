import type {
  CustomersApiContract,
  InventoryApiContract,
  ProductsApiContract,
  PurchasesApiContract,
  SessionsApiContract,
  SuppliersApiContract,
  TransfersApiContract,
  WarehousesApiContract
} from '../../../../shared/types/contracts/commercial.contract'

/**
 * Puertos segregados de persistencia del dominio Comercial y Logístico (DIP / ISP / LSP).
 */
export interface ICommercialRepository {
  readonly inventory: InventoryApiContract
  readonly products: ProductsApiContract
  readonly warehouses: WarehousesApiContract
  readonly transfers: TransfersApiContract
  readonly sessions: SessionsApiContract
  readonly customers: CustomersApiContract
  readonly suppliers: SuppliersApiContract
  readonly purchases: PurchasesApiContract
}
