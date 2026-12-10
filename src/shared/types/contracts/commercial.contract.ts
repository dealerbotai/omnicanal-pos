/**
 * Contratos segregados del dominio Comercial, Catálogo, Inventario y Logística (ISP).
 */

export interface InventoryStockRow {
  inventoryId: string
  tenantId: string
  warehouseId: string
  productId: string
  variantId: string
  sku: string
  barcode: string | null
  productName: string
  quantityOnHand: number
  quantityReserved: number
  quantityAvailable: number
  minStock: number
  isActive: number
  trackInventory: number
  hasVariants: number
  imageUrl: string | null
  salePrice: number
  costPrice: number
  description: string | null
  taxRate: number
  location: string | null
  priceOverride: number | null
  isClearance: number
  clearancePrice: number | null
  variantSku: string | null
  size: string | null
  color: string | null
  labelLine: string | null
  labelSubline: string | null
  styleCode: string | null
  sizeRange: string | null
  materialUpper: string | null
  materialLining: string | null
  materialSole: string | null
  modelCode: string | null
  internalCode: string | null
}

export interface InventorySkuRow {
  inventoryId: string
  sku: string
  productName: string
  quantityAvailable: number
}

export interface InventoryApiContract {
  listByWarehouse: (params: {
    tenantId: string
    warehouseId: string
    q?: string
    limit?: number
    offset?: number
  }) => Promise<InventoryStockRow[]>
  getBySku: (params: {
    tenantId: string
    warehouseId: string
    sku: string
  }) => Promise<InventorySkuRow | null>
  adjust: (params: {
    tenantId: string
    warehouseId: string
    productId: string
    variantId?: string | null
    delta: number
  }) => Promise<{ ok: boolean; newQty?: number }>
}

export interface CatalogProductRow {
  id: string
  sku: string
  barcode: string | null
  name: string
  salePrice: number
  costPrice: number
  taxRate: number
  trackInventory: number
  hasVariants: number
  imageUrl: string | null
  labelLine: string | null
  labelSubline: string | null
  styleCode: string | null
  sizeRange: string | null
  materialUpper: string | null
  materialLining: string | null
  materialSole: string | null
  modelCode: string | null
  internalCode: string | null
  isClearance: number
  clearancePrice: number | null
  meta: string | null
  quantityOnHand: number | null
  quantityAvailable: number | null
}

export interface ProductVariantRow {
  id: string
  productId: string
  size: string | null
  color: string | null
  sku: string
  priceOverride: number | null
  imageUrl?: string | null
  isActive: number
  quantityAvailable: number | null
  quantityOnHand: number | null
}

export interface ProductsApiContract {
  list: (params: {
    tenantId: string
    warehouseId?: string
    q?: string
    limit?: number
    offset?: number
  }) => Promise<CatalogProductRow[]>
  getById: (params: {
    tenantId: string
    id: string
    warehouseId?: string
  }) => Promise<CatalogProductRow | null>
  variantsList: (params: {
    tenantId: string
    productId: string
    warehouseId?: string
  }) => Promise<ProductVariantRow[]>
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
  }) => Promise<CatalogProductRow | null>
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
  }) => Promise<{ ok: boolean; productId: string; product: CatalogProductRow | null }>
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

export interface WarehouseRow {
  id: string
  tenantId: string
  code: string
  name: string
  roleType: 'warehouse' | 'pos' | 'mixed'
  isDefault: number
  isActive: number
  address: string | null
  phone: string | null
  email: string | null
  createdAt: string
  updatedAt: string
  skus?: number
  units?: number
}

export interface WarehousesApiContract {
  list: (params: { tenantId: string; includeInactive?: boolean }) => Promise<WarehouseRow[]>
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
  }) => Promise<WarehouseRow>
}

export interface StockTransferItemRow {
  productId: string
  variantId: string | null
  sku: string
  name: string
  quantity: number
  size: string | null
  color: string | null
}

export interface StockTransferRow {
  id: string
  transferNumber: string
  status: 'transit' | 'received' | 'cancelled'
  fromWarehouseId: string
  fromCode: string
  fromName: string
  toWarehouseId: string
  toCode: string
  toName: string
  notes: string | null
  createdAt: string
  receivedAt: string | null
  cancelledAt: string | null
  items: StockTransferItemRow[]
}

export interface TransfersApiContract {
  list: (params: {
    tenantId: string
    status?: string
    limit?: number
  }) => Promise<StockTransferRow[]>
  create: (params: {
    tenantId: string
    fromWarehouseId: string
    toWarehouseId: string
    items: { productId: string; qty: number; variantId?: string | null }[]
    notes?: string | null
  }) => Promise<StockTransferRow>
  receive: (params: {
    tenantId: string
    id: string
  }) => Promise<StockTransferRow>
  cancel: (params: {
    tenantId: string
    id: string
  }) => Promise<StockTransferRow>
}

export interface PosCashSessionSaleSummary {
  id: string
  saleNumber: string
  status: string
  paymentMethod: string | null
  subtotal: number
  taxAmount: number
  totalAmount: number
  soldAt: string
}

export interface PosCashSessionRow {
  id: string
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  cashierName: string
  status: 'open' | 'closed'
  openingFloat: number
  cashTotal: number
  cardTotal: number
  transferTotal: number
  otherTotal: number
  salesCount: number
  salesTotal: number
  expectedCash: number | null
  countedCash: number | null
  difference: number | null
  notes: string | null
  openedAt: string
  closedAt: string | null
}

export interface PosCashSessionDetail extends PosCashSessionRow {
  sales: PosCashSessionSaleSummary[]
}

export interface SessionsApiContract {
  list: (params: {
    tenantId: string
    warehouseId?: string
    limit?: number
  }) => Promise<PosCashSessionRow[]>
  getOpen: (params: {
    tenantId: string
    warehouseId: string
  }) => Promise<PosCashSessionRow | null>
  open: (params: {
    tenantId: string
    warehouseId: string
    cashierName: string
    openingFloat: number
  }) => Promise<PosCashSessionDetail>
  close: (params: {
    tenantId: string
    id: string
    countedCash: number
    notes?: string | null
  }) => Promise<PosCashSessionDetail>
  detail: (params: { tenantId: string; id: string }) => Promise<PosCashSessionDetail | null>
}

export interface CustomerCreditConfigDto {
  creditTerms: number[]
  defaultCreditDays: number
  generalDiscountPercent: number
  wholesaleDiscountPercent: number
}

export interface CustomerRow {
  id: string
  tenantId: string
  code: string | null
  name: string
  type: 'individual' | 'business'
  customerTier: 'general' | 'wholesale'
  discountPercent: number
  taxId: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  creditLimit: number
  creditDays: number
  notes: string | null
  isActive: number
  createdAt: string
  updatedAt: string
  creditBalance: number
  openCreditSales: number
  totalSales: number
  salesCount: number
  availableCredit: number
}

export interface CustomerRecentSaleSummary {
  id: string
  saleNumber: string
  status: string
  paymentMethod: string | null
  subtotal: number
  discountPercent: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  isCredit: number
  creditDays: number
  dueAt: string | null
  paidAmount: number
  balanceDue: number
  soldAt: string
}

export interface CustomerDetail extends CustomerRow {
  recentSales: CustomerRecentSaleSummary[]
}

export interface CustomersApiContract {
  list: (params: {
    tenantId: string
    q?: string
    customerTier?: string
    includeInactive?: boolean
    limit?: number
    offset?: number
  }) => Promise<CustomerRow[]>
  getById: (params: { tenantId: string; id: string }) => Promise<CustomerDetail | null>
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
  }) => Promise<CustomerDetail>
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

export interface SupplierRow {
  id: string
  tenantId: string
  code: string
  name: string
  contactName: string | null
  taxId: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  website: string | null
  notes: string | null
  isActive: number
  createdAt: string
  updatedAt: string
}

export interface SuppliersApiContract {
  list: (params: {
    tenantId: string
    q?: string
    includeInactive?: boolean
    limit?: number
    offset?: number
  }) => Promise<SupplierRow[]>
  getById: (params: { tenantId: string; id: string }) => Promise<SupplierRow | null>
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
  }) => Promise<SupplierRow>
  remove: (params: { tenantId: string; id: string }) => Promise<{ ok: boolean; id: string }>
}

export interface PurchaseOrderItemRow {
  id: string
  productId: string | null
  variantId: string | null
  sku: string | null
  productName: string | null
  size: string | null
  color: string | null
  labelLine: string | null
  labelSubline: string | null
  styleCode: string | null
  sizeRange: string | null
  materialUpper: string | null
  materialLining: string | null
  materialSole: string | null
  internalCode: string | null
  modelCode: string | null
  productMeta: string | null
  lineNumber: number
  description: string | null
  packSize: number | null
  quantity: number
  quantityReceived: number
  unitCost: number
  discountAmount: number
  taxRate: number
  taxAmount: number
  lineSubtotal: number
  lineTotal: number
  notes: string | null
}

export interface PurchaseOrderRow {
  id: string
  tenantId: string
  orderNumber: string
  supplierId: string | null
  supplierName: string | null
  supplierCode: string | null
  supplierEmail: string | null
  supplierPhone: string | null
  supplierAddress: string | null
  supplierCity: string | null
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  warehouseAddress: string | null
  warehousePhone: string | null
  warehouseEmail: string | null
  status: 'draft' | 'ordered' | 'partial' | 'received' | 'cancelled'
  currency: string
  subtotal: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  expectedAt: string | null
  receivedAt: string | null
  cancelledAt: string | null
  notes: string | null
  meta: string | null
  syncStatus: string
  createdAt: string
  updatedAt: string
}

export interface PurchaseOrderDetail extends PurchaseOrderRow {
  items: PurchaseOrderItemRow[]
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
  }) => Promise<PurchaseOrderRow[]>
  getById: (params: { tenantId: string; id: string }) => Promise<PurchaseOrderDetail | null>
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
  }) => Promise<PurchaseOrderDetail>
  receive: (params: {
    tenantId: string
    id: string
  }) => Promise<PurchaseOrderDetail>
  cancel: (params: {
    tenantId: string
    id: string
  }) => Promise<PurchaseOrderDetail>
}
