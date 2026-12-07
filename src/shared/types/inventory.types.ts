export type TenantScoped = { tenantId: string }
export type WarehouseScoped = TenantScoped & { warehouseId: string }

export interface InventoryItem {
  inventoryId: string
  tenantId: string
  warehouseId: string
  productId: string
  sku: string
  barcode: string | null
  productName: string
  quantityOnHand: number
  quantityReserved: number
  quantityAvailable: number
  minStock: number
  isActive: number
  trackInventory: number
}

export interface InventoryListParams extends WarehouseScoped {
  q?: string
  limit?: number
  offset?: number
  onlyLowStock?: boolean
}
