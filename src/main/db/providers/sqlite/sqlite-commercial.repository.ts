import type { ICommercialRepository } from '../../../core/persistence/ports/commercial.repository.port'
import {
  getCreditConfig,
  getCustomerById,
  listCustomers,
  removeCustomer,
  saveCreditConfig,
  saveCustomer
} from '../../repositories/customers.repo'
import {
  adjustInventoryStock,
  getInventoryBySku,
  listByWarehouse
} from '../../repositories/inventory.repo'
import {
  getProductById,
  listProducts,
  saveProductLabel,
  setProductBarcode,
  syncBucketImages,
  toggleProductClearance,
  updateProductDetails
} from '../../repositories/products.repo'
import {
  cancelPurchase,
  getPurchase,
  listPurchases,
  receivePurchase,
  savePurchase
} from '../../repositories/purchases.repo'
import {
  closeSession,
  getOpenSession,
  getSessionDetail,
  listSessions,
  openSession
} from '../../repositories/sessions.repo'
import {
  getSupplierById,
  listSuppliers,
  removeSupplier,
  saveSupplier
} from '../../repositories/suppliers.repo'
import {
  cancelTransfer,
  createTransfer,
  listTransfers,
  receiveTransfer
} from '../../repositories/transfers.repo'
import { listVariants, removeVariant, saveVariant } from '../../repositories/variants.repo'
import { listWarehouses, saveWarehouse } from '../../repositories/warehouses.repo'

/**
 * Adaptador SQLite para el dominio Comercial y Logístico (`ICommercialRepository`).
 */
export class SqliteCommercialRepository implements ICommercialRepository {
  public readonly inventory: ICommercialRepository['inventory'] = {
    listByWarehouse: async (params) => listByWarehouse(params),
    getBySku: async (params) => getInventoryBySku(params),
    adjust: async (params) => adjustInventoryStock(params)
  }

  public readonly products: ICommercialRepository['products'] = {
    list: async (params) => listProducts(params),
    getById: async (params) => getProductById(params),
    variantsList: async (params) => listVariants(params),
    variantSave: async (params) => saveVariant(params),
    variantRemove: async (params) => removeVariant(params),
    setBarcode: async (params) => setProductBarcode(params),
    saveLabel: async (params) => saveProductLabel(params),
    toggleClearance: async (params) => toggleProductClearance(params),
    updateDetails: async (params) => updateProductDetails(params),
    syncBucketImages: async (params) => syncBucketImages(params)
  }

  public readonly warehouses: ICommercialRepository['warehouses'] = {
    list: async (params) => listWarehouses(params),
    save: async (params) => saveWarehouse(params)
  }

  public readonly transfers: ICommercialRepository['transfers'] = {
    list: async (params) => listTransfers(params),
    create: async (params) => createTransfer(params),
    receive: async (params) => receiveTransfer(params),
    cancel: async (params) => cancelTransfer(params)
  }

  public readonly sessions: ICommercialRepository['sessions'] = {
    list: async (params) => listSessions(params),
    getOpen: async (params) => getOpenSession(params),
    open: async (params) => openSession(params),
    close: async (params) => closeSession(params),
    detail: async (params) => getSessionDetail(params)
  }

  public readonly customers: ICommercialRepository['customers'] = {
    list: async (params) => listCustomers(params),
    getById: async (params) => getCustomerById(params),
    save: async (params) => saveCustomer(params),
    remove: async (params) => removeCustomer(params),
    getCreditConfig: async (params) => getCreditConfig(params),
    saveCreditConfig: async (params) => saveCreditConfig(params)
  }

  public readonly suppliers: ICommercialRepository['suppliers'] = {
    list: async (params) => listSuppliers(params),
    getById: async (params) => getSupplierById(params),
    save: async (params) => saveSupplier(params),
    remove: async (params) => removeSupplier(params)
  }

  public readonly purchases: ICommercialRepository['purchases'] = {
    list: async (params) => listPurchases(params),
    getById: async (params) => getPurchase(params),
    save: async (params) => savePurchase(params),
    receive: async (params) => receivePurchase(params),
    cancel: async (params) => cancelPurchase(params)
  }
}
