/**
 * Contratos segregados del dominio Comercial, Catálogo, Inventario y Logística (ISP).
 */

export interface InventoryApiContract {
  listByWarehouse: (params: {
    tenantId: string
    warehouseId: string
    q?: string
    limit?: number
    offset?: number
  }) => Promise<any[]>
  getBySku: (params: { tenantId: string; warehouseId: string; sku: string }) => Promise<any | null>
  adjust: (params: {
    tenantId: string
    warehouseId: string
    productId: string
    variantId?: string | null
    delta: number
  }) => Promise<{ ok: boolean; newQty?: number }>
}

export interface ProductsApiContract {
  list: (params: {
    tenantId: string
    warehouseId?: string
    q?: string
    limit?: number
    offset?: number
  }) => Promise<any[]>
  getById: (params: { tenantId: string; id: string; warehouseId?: string }) => Promise<any | null>
  variantsList: (params: {
    tenantId: string
    productId: string
    warehouseId?: string
  }) => Promise<any[]>
  variantSave: (params: {
    tenantId: string
    productId: string
    size?: string | null
    color?: string | null
    sku?: string | null
    price?: number | null
  }) => Promise<string>
  variantRemove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean; id: string }>
  setBarcode: (params: {
    tenantId: string
    productId: string
    barcode: string
  }) => Promise<{ ok: boolean; productId: string; barcode: string }>
  saveLabel: (params: {
    tenantId: string
    productId: string
    labelLine?: string | null
    labelSubline?: string | null
    styleCode?: string | null
    sizeRange?: string | null
    materialUpper?: string | null
    materialLining?: string | null
    modelCode?: string | null
    internalCode?: string | null
    barcode?: string | null
  }) => Promise<{ ok: boolean; productId: string }>
  toggleClearance: (params: {
    tenantId: string
    productId: string
    isClearance: boolean
    clearancePrice?: number | null
  }) => Promise<any>
  updateDetails: (params: {
    tenantId: string
    productId: string
    name?: string
    description?: string | null
    sku?: string
    barcode?: string | null
    salePrice?: number
    costPrice?: number
    taxRate?: number
    imageUrl?: string | null
    labelLine?: string | null
    labelSubline?: string | null
    styleCode?: string | null
    sizeRange?: string | null
    materialUpper?: string | null
    materialLining?: string | null
    materialSole?: string | null
    modelCode?: string | null
    internalCode?: string | null
    location?: string | null
    warehouseId?: string
  }) => Promise<{ ok: boolean; productId: string; product: any }>
  syncBucketImages: (params: {
    tenantId: string
    bucketBaseUrl?: string
  }) => Promise<{
    ok: boolean
    matchedCount: number
    totalCount: number
    bucketBaseUrl: string
    message: string
  }>
}

export interface WarehousesApiContract {
  list: (params: { tenantId: string }) => Promise<any[]>
  save: (params: {
    tenantId: string
    id?: string
    code: string
    name: string
    roleType: 'warehouse' | 'pos' | 'mixed'
    isDefault?: boolean
    isActive?: boolean
    address?: string | null
    phone?: string | null
    email?: string | null
  }) => Promise<any>
}

export interface TransfersApiContract {
  list: (params: { tenantId: string; status?: string; limit?: number }) => Promise<any[]>
  create: (params: {
    tenantId: string
    fromWarehouseId: string
    toWarehouseId: string
    items: { productId: string; qty: number; variantId?: string | null }[]
    notes?: string | null
  }) => Promise<any>
  receive: (params: { tenantId: string; id: string }) => Promise<any>
  cancel: (params: { tenantId: string; id: string }) => Promise<any>
}

export interface SessionsApiContract {
  list: (params: { tenantId: string; warehouseId?: string; limit?: number }) => Promise<any[]>
  getOpen: (params: { tenantId: string; warehouseId: string }) => Promise<any | null>
  open: (params: {
    tenantId: string
    warehouseId: string
    cashierName: string
    openingFloat: number
  }) => Promise<any>
  close: (params: {
    tenantId: string
    id: string
    countedCash: number
    notes?: string | null
  }) => Promise<any>
  detail: (params: { tenantId: string; id: string }) => Promise<any>
}

export interface CustomerCreditConfigDto {
  creditTerms: number[]
  defaultCreditDays: number
  generalDiscountPercent: number
  wholesaleDiscountPercent: number
}

export interface CustomersApiContract {
  list: (params: {
    tenantId: string
    q?: string
    customerTier?: string
    includeInactive?: boolean
    limit?: number
    offset?: number
  }) => Promise<any[]>
  getById: (params: { tenantId: string; id: string }) => Promise<any | null>
  save: (params: {
    tenantId: string
    id?: string
    code?: string | null
    name: string
    type?: 'individual' | 'business'
    customerTier?: 'general' | 'wholesale'
    discountPercent?: number
    taxId?: string | null
    email?: string | null
    phone?: string | null
    address?: string | null
    city?: string | null
    creditLimit?: number
    creditDays?: number
    notes?: string | null
    isActive?: boolean
  }) => Promise<any>
  remove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean; id: string }>
  getCreditConfig: (params: { tenantId: string }) => Promise<CustomerCreditConfigDto>
  saveCreditConfig: (params: {
    tenantId: string
    creditTerms: number[]
    defaultCreditDays?: number
    generalDiscountPercent?: number
    wholesaleDiscountPercent?: number
  }) => Promise<CustomerCreditConfigDto>
}

export interface SuppliersApiContract {
  list: (params: {
    tenantId: string
    q?: string
    includeInactive?: boolean
    limit?: number
    offset?: number
  }) => Promise<any[]>
  getById: (params: { tenantId: string; id: string }) => Promise<any | null>
  save: (params: {
    tenantId: string
    id?: string
    name: string
    contactName?: string | null
    taxId?: string | null
    email?: string | null
    phone?: string | null
    address?: string | null
    city?: string | null
    website?: string | null
    notes?: string | null
    isActive?: boolean
  }) => Promise<any>
  remove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean; id: string }>
}

export interface PurchasesApiContract {
  list: (params: {
    tenantId: string
    supplierId?: string
    warehouseId?: string
    status?: string
    from?: string
    to?: string
    q?: string
    limit?: number
    offset?: number
  }) => Promise<any[]>
  getById: (params: { tenantId: string; id: string }) => Promise<any | null>
  save: (params: {
    tenantId: string
    id?: string
    orderNumber?: string | null
    supplierId?: string | null
    warehouseId: string
    status?: 'draft' | 'ordered'
    expectedAt?: string | null
    notes?: string | null
    meta?: string | null
    items: {
      productId?: string
      variantId?: string | null
      size?: string | null
      color?: string | null
      quantity: number
      unitCost?: number
      discountAmount?: number
      taxRate?: number
      packSize?: number | null
      description?: string | null
      notes?: string | null
      shoeMeta?: {
        rowKey?: string
        marca?: string
        tipo?: string
        estilo?: string
        color?: string
        corte?: string
        suela?: string
        cajas?: number
        size?: string
        pairsPerBox?: number
        precioSD?: number
        descPorPar?: number
        precioCD?: number
        sizeRange?: string
      } | null
    }[]
  }) => Promise<any>
  receive: (params: { tenantId: string; id: string }) => Promise<any>
  cancel: (params: { tenantId: string; id: string }) => Promise<any>
}
