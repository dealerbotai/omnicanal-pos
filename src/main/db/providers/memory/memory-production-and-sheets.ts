import { v4 as uuidv4 } from 'uuid'
import type { IProductionRepository } from '../../../core/persistence/ports/production.repository.port'
import type {
  ITechnicalSheetsRepository,
  PersistTechnicalSheetRecord
} from '../../../core/persistence/ports/technical-sheets.repository.port'
import { calculateProductionLineTotals } from '../../../../shared/domain/production'
import type {
  ProductionCardRow,
  ProductionDepartmentStage,
  ProductionMaterialDispatchRow,
  ProductionMaterialRow,
  ProductionOrderDetail,
  ProductionScheduleDetail
} from '../../../../shared/types/contracts/production.contract'
import type { TechnicalSheetRow } from '../../../../shared/types/contracts/technical-sheets.contract'

export interface MemoryManufacturingState {
  technicalSheets: TechnicalSheetRow[]
  productionMaterials: ProductionMaterialRow[]
  productionOrders: ProductionOrderDetail[]
  productionSchedules: ProductionScheduleDetail[]
  productionCards: ProductionCardRow[]
  materialDispatches: ProductionMaterialDispatchRow[]
}

export function createEmptyManufacturingState(
  seed?: Partial<MemoryManufacturingState>
): MemoryManufacturingState {
  return {
    technicalSheets: structuredClone(seed?.technicalSheets ?? []),
    productionMaterials: structuredClone(seed?.productionMaterials ?? []),
    productionOrders: structuredClone(seed?.productionOrders ?? []),
    productionSchedules: structuredClone(seed?.productionSchedules ?? []),
    productionCards: structuredClone(seed?.productionCards ?? []),
    materialDispatches: structuredClone(seed?.materialDispatches ?? [])
  }
}

export function createMemoryTechnicalSheetsRepository(
  getState: () => MemoryManufacturingState
): ITechnicalSheetsRepository {
  return {
    async list(params) {
      const q = (params.search || '').trim().toLowerCase()
      return getState()
        .technicalSheets.filter((s) => {
          if (s.tenantId !== params.tenantId) return false
          if (!q) return true
          return (
            s.modelName.toLowerCase().includes(q) ||
            s.folio.toLowerCase().includes(q) ||
            (s.projectName || '').toLowerCase().includes(q) ||
            (s.customerRef || '').toLowerCase().includes(q) ||
            (s.colorName || '').toLowerCase().includes(q)
          )
        })
        .sort((a, b) => a.modelName.localeCompare(b.modelName))
        .map((s) => structuredClone(s))
    },

    async getById(params) {
      const found = getState().technicalSheets.find(
        (s) => s.tenantId === params.tenantId && s.id === params.id
      )
      return found ? structuredClone(found) : null
    },

    async getByModel(params) {
      const target = params.modelName.trim().toLowerCase()
      const found = getState().technicalSheets.find(
        (s) => s.tenantId === params.tenantId && s.modelName.trim().toLowerCase() === target
      )
      return found ? structuredClone(found) : null
    },

    async findLatestFolio(tenantId) {
      const tenantSheets = getState()
        .technicalSheets.filter((s) => s.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return tenantSheets[0]?.folio ?? null
    },

    async upsert(record: PersistTechnicalSheetRecord) {
      const state = getState()
      const idx = state.technicalSheets.findIndex(
        (s) => s.tenantId === record.tenantId && s.id === record.id
      )
      const row: TechnicalSheetRow = {
        id: record.id,
        tenantId: record.tenantId,
        productId: record.productId,
        modelName: record.modelName,
        folio: record.folio,
        projectName: record.projectName,
        stage: record.stage,
        designId: record.designId,
        customerRef: record.customerRef,
        colorName: record.colorName,
        line: record.line,
        lastCode: record.lastCode,
        gender: record.gender,
        photosJson: JSON.stringify(record.photos),
        specificationsJson: JSON.stringify(record.specifications),
        bomItemsJson: JSON.stringify(record.bomItems),
        laborItemsJson: JSON.stringify(record.laborItems),
        indirectCostItemsJson: JSON.stringify(record.indirectCostItems),
        photos: structuredClone(record.photos),
        specifications: structuredClone(record.specifications),
        bomItems: structuredClone(record.bomItems),
        laborItems: structuredClone(record.laborItems),
        indirectCostItems: structuredClone(record.indirectCostItems),
        totalMaterialsCostPerPair: record.totalMaterialsCostPerPair,
        totalLaborCostPerPair: record.totalLaborCostPerPair,
        totalIndirectCostPerPair: record.totalIndirectCostPerPair,
        realizoName: record.realizoName,
        recibioName: record.recibioName,
        notes: record.notes,
        createdAt: idx >= 0 ? state.technicalSheets[idx].createdAt : record.timestamp,
        updatedAt: record.timestamp
      }

      if (idx >= 0) {
        state.technicalSheets[idx] = row
      } else {
        state.technicalSheets.push(row)
      }
      return structuredClone(row)
    },

    async delete(params) {
      const state = getState()
      const before = state.technicalSheets.length
      state.technicalSheets = state.technicalSheets.filter(
        (s) => !(s.tenantId === params.tenantId && s.id === params.id)
      )
      return { success: state.technicalSheets.length < before, id: params.id }
    },

    async findMaterialStockOnHand(params) {
      const mats = getState().productionMaterials.filter((m) => m.tenantId === params.tenantId)
      if (params.materialId) {
        const byId = mats.find((m) => m.id === params.materialId)
        if (byId) return Number(byId.stockOnHand) || 0
      }
      if (params.materialCode && params.materialCode.trim()) {
        const code = params.materialCode.trim().toLowerCase()
        const byCode = mats.find((m) => m.code.toLowerCase() === code)
        if (byCode) return Number(byCode.stockOnHand) || 0
      }
      return 0
    }
  }
}

const emptyByStage = (): Record<ProductionDepartmentStage, { cards: number; pairs: number }> => ({
  programado: { cards: 0, pairs: 0 },
  corte: { cards: 0, pairs: 0 },
  pespunte: { cards: 0, pairs: 0 },
  montado: { cards: 0, pairs: 0 },
  ensuelado: { cards: 0, pairs: 0 },
  adorno_empaque: { cards: 0, pairs: 0 },
  terminado: { cards: 0, pairs: 0 }
})

export function createMemoryProductionRepository(
  getState: () => MemoryManufacturingState
): IProductionRepository {
  return {
    async listOrders(params) {
      return getState()
        .productionOrders.filter((o) => {
          if (o.tenantId !== params.tenantId) return false
          if (params.status && o.status !== params.status) return false
          if (params.scheduleId && o.scheduleId !== params.scheduleId) return false
          return true
        })
        .map(({ items: _items, ...row }) => structuredClone(row))
    },

    async getOrderById(params) {
      const found = getState().productionOrders.find(
        (o) => o.tenantId === params.tenantId && o.id === params.id
      )
      return found ? structuredClone(found) : null
    },

    async saveOrder(input) {
      if (!input.customerName || !input.customerName.trim()) {
        throw new Error('El nombre del cliente es obligatorio')
      }
      if (!input.items || input.items.length === 0) {
        throw new Error('El pedido debe contener al menos una partida')
      }

      const state = getState()
      const now = new Date().toISOString()
      const id = input.id || uuidv4()
      const existingIdx = state.productionOrders.findIndex(
        (o) => o.tenantId === input.tenantId && o.id === id
      )
      const folio =
        input.orderFolio?.trim() ||
        (existingIdx >= 0
          ? state.productionOrders[existingIdx].orderFolio
          : `PED-PROD-${String(state.productionOrders.length + 1).padStart(4, '0')}`)

      let totalLotes = 0
      let totalPairs = 0
      let totalAmount = 0

      const items = input.items.map((it, i) => {
        const calc = calculateProductionLineTotals({
          tallas: it.tallas,
          lotesCount: it.lotesCount,
          unitPrice: it.unitPrice
        })
        totalLotes += calc.lotesCount
        totalPairs += calc.totalPairs
        totalAmount = Math.round((totalAmount + calc.subtotal) * 100) / 100

        return {
          id: uuidv4(),
          tenantId: input.tenantId,
          productionOrderId: id,
          lineNumber: it.lineNumber ?? i + 1,
          productId: it.productId ?? null,
          marca: it.marca,
          modelo: it.modelo,
          estilo: it.estilo,
          color: it.color,
          materialCorte: it.materialCorte,
          materialForro: it.materialForro,
          materialSuela: it.materialSuela,
          horma: it.horma ?? null,
          corrida: it.corrida,
          lotesCount: calc.lotesCount,
          tallasJson: JSON.stringify(calc.cleanTallas),
          tallas: calc.cleanTallas,
          pairsPerLote: calc.pairsPerLote,
          totalPairs: calc.totalPairs,
          unitPrice: calc.unitPrice,
          subtotal: calc.subtotal,
          notes: it.notes ?? null
        }
      })

      const detail: ProductionOrderDetail = {
        id,
        tenantId: input.tenantId,
        orderFolio: folio,
        customerId: input.customerId ?? null,
        customerName: input.customerName.trim(),
        customerCity: input.customerCity ?? null,
        customerPhone: input.customerPhone ?? null,
        scheduleId: input.scheduleId ?? null,
        scheduleCode: null,
        scheduleLabel: null,
        priority: input.priority ?? 'normal',
        status: input.status ?? (input.scheduleId ? 'scheduled' : 'pending'),
        totalLotes,
        totalPairs,
        totalAmount,
        promisedDate: input.promisedDate ?? null,
        notes: input.notes ?? null,
        cardsCount: 0,
        createdAt: existingIdx >= 0 ? state.productionOrders[existingIdx].createdAt : now,
        updatedAt: now,
        items
      }

      if (existingIdx >= 0) {
        state.productionOrders[existingIdx] = detail
      } else {
        state.productionOrders.unshift(detail)
      }
      return structuredClone(detail)
    },

    async updateOrderStatus(params) {
      const found = getState().productionOrders.find(
        (o) => o.tenantId === params.tenantId && o.id === params.id
      )
      if (!found) throw new Error('Pedido de producción no encontrado')
      found.status = params.status
      found.updatedAt = new Date().toISOString()
      return structuredClone(found)
    },

    async deleteOrder(params) {
      const state = getState()
      const before = state.productionOrders.length
      state.productionOrders = state.productionOrders.filter(
        (o) => !(o.tenantId === params.tenantId && o.id === params.id)
      )
      return { ok: state.productionOrders.length < before }
    },

    async listSchedules(params) {
      return getState()
        .productionSchedules.filter((s) => s.tenantId === params.tenantId)
        .map(({ orders: _o, workOrders: _w, cards: _c, ...row }) => structuredClone(row))
    },

    async getScheduleById(params) {
      const found = getState().productionSchedules.find(
        (s) => s.tenantId === params.tenantId && s.id === params.id
      )
      return found ? structuredClone(found) : null
    },

    async saveSchedule(input) {
      const state = getState()
      const now = new Date().toISOString()
      const id = input.id || uuidv4()
      const detail: ProductionScheduleDetail = {
        id,
        tenantId: input.tenantId,
        weekCode: input.weekCode,
        year: input.year,
        weekNumber: input.weekNumber,
        label: input.label,
        startDate: input.startDate,
        endDate: input.endDate,
        capacityPairs: input.capacityPairs,
        scheduledPairs: 0,
        completedPairs: 0,
        ordersCount: 0,
        cardsCount: 0,
        status: input.status ?? 'open',
        supervisorName: input.supervisorName ?? null,
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
        orders: [],
        workOrders: [],
        cards: []
      }
      const idx = state.productionSchedules.findIndex((s) => s.id === id)
      if (idx >= 0) state.productionSchedules[idx] = detail
      else state.productionSchedules.push(detail)
      return structuredClone(detail)
    },

    async assignOrdersToSchedule(params) {
      const found = getState().productionSchedules.find(
        (s) => s.tenantId === params.tenantId && s.id === params.scheduleId
      )
      if (!found) throw new Error('Semana de producción no encontrada')
      return structuredClone(found)
    },

    async listWorkOrders() {
      return []
    },

    async listCards(params) {
      return getState()
        .productionCards.filter((c) => c.tenantId === params.tenantId)
        .map((c) => structuredClone(c))
    },

    async updateCardStage(params) {
      const card = getState().productionCards.find(
        (c) => c.tenantId === params.tenantId && c.id === params.id
      )
      if (!card) throw new Error('Tarjeta viajera no encontrada')
      card.currentStage = params.stage
      card.updatedAt = new Date().toISOString()
      return structuredClone(card)
    },

    async updateCardSpecs(params) {
      const card = getState().productionCards.find(
        (c) => c.tenantId === params.tenantId && c.id === params.cardId
      )
      if (!card) throw new Error('Tarjeta viajera no encontrada')
      if (params.modelo) card.modelo = params.modelo
      if (params.materialCorte) card.materialCorte = params.materialCorte
      if (params.color) card.color = params.color
      return { card: structuredClone(card), updatedOrderItem: false }
    },

    async markCardsPrinted(params) {
      let count = 0
      for (const c of getState().productionCards) {
        if (c.tenantId === params.tenantId && params.cardIds.includes(c.id)) {
          c.printedCount += 1
          c.lastPrintedAt = new Date().toISOString()
          count++
        }
      }
      return { ok: true, count }
    },

    async listMaterials(params) {
      return getState()
        .productionMaterials.filter((m) => {
          if (m.tenantId !== params.tenantId) return false
          if (params.category && m.category !== params.category) return false
          if (params.onlyLowStock && !m.isLowStock) return false
          return true
        })
        .map((m) => structuredClone(m))
    },

    async saveMaterial(input) {
      const state = getState()
      const now = new Date().toISOString()
      const id = input.id || uuidv4()
      const stockOnHand = Number(input.stockOnHand ?? 0)
      const minStock = Number(input.minStock ?? 0)
      const row: ProductionMaterialRow = {
        id,
        tenantId: input.tenantId,
        code: (input.code || `INS-${state.productionMaterials.length + 1}`).trim(),
        name: input.name.trim(),
        category: input.category,
        unit: input.unit,
        color: input.color ?? null,
        sizeRange: input.sizeRange ?? null,
        stockOnHand,
        stockReserved: 0,
        stockAvailable: stockOnHand,
        minStock,
        reorderPoint: Number(input.reorderPoint ?? minStock),
        costUnit: Number(input.costUnit ?? 0),
        yieldPerPair: Number(input.yieldPerPair ?? 1),
        defaultSupplierId: input.defaultSupplierId ?? null,
        defaultSupplierName: null,
        defaultSupplierPhone: null,
        warehouseLocation: input.warehouseLocation ?? null,
        notes: input.notes ?? null,
        isActive: 1,
        isLowStock: stockOnHand <= minStock,
        createdAt: now,
        updatedAt: now
      }
      const idx = state.productionMaterials.findIndex(
        (m) => m.tenantId === input.tenantId && m.id === id
      )
      if (idx >= 0) state.productionMaterials[idx] = row
      else state.productionMaterials.push(row)
      return structuredClone(row)
    },

    async adjustMaterialStock(params) {
      const mat = getState().productionMaterials.find(
        (m) => m.tenantId === params.tenantId && m.id === params.id
      )
      if (!mat) throw new Error('Insumo no encontrado')
      mat.stockOnHand = Math.max(0, Math.round((mat.stockOnHand + params.delta) * 100) / 100)
      mat.stockAvailable = mat.stockOnHand
      mat.isLowStock = mat.stockOnHand <= mat.minStock
      mat.updatedAt = new Date().toISOString()
      return structuredClone(mat)
    },

    async listMaterialSuppliers() {
      return []
    },

    async saveMaterialSupplier(input) {
      const now = new Date().toISOString()
      return {
        id: input.id || uuidv4(),
        tenantId: input.tenantId,
        code: input.code || 'PROV-001',
        name: input.name,
        specialty: input.specialty || '',
        contactName: input.contactName ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        city: input.city ?? null,
        leadTimeDays: input.leadTimeDays ?? 3,
        paymentTerms: input.paymentTerms ?? null,
        notes: input.notes ?? null,
        isActive: 1,
        createdAt: now,
        updatedAt: now
      }
    },

    async listMaterialPurchases() {
      return []
    },

    async saveMaterialPurchase() {
      throw new Error('Not seeded in memory provider')
    },

    async receiveMaterialPurchase() {
      throw new Error('Not seeded in memory provider')
    },

    async calculateMaterialRequirements(params) {
      return {
        scheduleId: params.scheduleId ?? null,
        weekCode: null,
        weekLabel: null,
        totalPairsAnalyzed: 0,
        totalRequirementsCount: 0,
        shortagesCount: 0,
        totalEstimatedPurchaseCost: 0,
        items: []
      }
    },

    async listMaterialDispatches(params) {
      return getState()
        .materialDispatches.filter((d) => d.tenantId === params.tenantId)
        .slice(0, params.limit ?? 50)
        .map((d) => structuredClone(d))
    },

    async createMaterialDispatch(input) {
      const state = getState()
      const now = new Date().toISOString()
      const dispatchId = uuidv4()
      let totalQuantity = 0
      let totalCost = 0

      const items = input.items.map((it) => {
        const mat = state.productionMaterials.find(
          (m) => m.tenantId === input.tenantId && m.id === it.materialId
        )
        if (!mat) {
          throw new Error(`Insumo con ID ${it.materialId} no existe en el catálogo de materiales.`)
        }
        if (it.quantity <= 0) {
          throw new Error(`La cantidad a retirar para "${mat.name}" debe ser mayor a 0.`)
        }
        if (mat.stockOnHand < it.quantity) {
          throw new Error(`Stock insuficiente de "${mat.name}" (disponible: ${mat.stockOnHand})`)
        }
        mat.stockOnHand = Math.round((mat.stockOnHand - it.quantity) * 100) / 100
        mat.stockAvailable = mat.stockOnHand
        mat.isLowStock = mat.stockOnHand <= mat.minStock

        const unitCost = it.unitCost ?? mat.costUnit
        const lineTotal = Math.round(it.quantity * unitCost * 100) / 100
        totalQuantity = Math.round((totalQuantity + it.quantity) * 100) / 100
        totalCost = Math.round((totalCost + lineTotal) * 100) / 100

        return {
          id: uuidv4(),
          tenantId: input.tenantId,
          dispatchId,
          materialId: mat.id,
          materialCode: mat.code,
          materialName: mat.name,
          category: mat.category,
          unit: mat.unit,
          quantity: it.quantity,
          unitCost,
          lineTotal,
          notes: it.notes ?? null,
          createdAt: now,
          updatedAt: now
        }
      })

      const row: ProductionMaterialDispatchRow = {
        id: dispatchId,
        tenantId: input.tenantId,
        dispatchFolio: `VALE-${String(state.materialDispatches.length + 1).padStart(4, '0')}`,
        destinationArea: input.destinationArea,
        reason: input.reason,
        justification: input.justification,
        requestedBy: input.requestedBy ?? null,
        dispatchedBy: input.dispatchedBy ?? null,
        scheduleId: input.scheduleId ?? null,
        workOrderFolio: input.workOrderFolio ?? null,
        totalItems: items.length,
        totalQuantity,
        totalCost,
        status: 'completed',
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
        items
      }

      state.materialDispatches.unshift(row)
      return structuredClone(row)
    },

    async listSupplierInvoices() {
      return {
        rows: [],
        total: 0,
        totalAmount: 0,
        totalInvoiced: 0,
        totalRemision: 0,
        totalPaid: 0,
        totalBalance: 0
      }
    },

    async saveSupplierInvoice() {
      throw new Error('Not seeded in memory provider')
    },

    async registerSupplierInvoicePayment() {
      throw new Error('Not seeded in memory provider')
    },

    async listPieceworkRates() {
      return []
    },

    async listPieceworkLogs() {
      return []
    },

    async listDepartmentProgress() {
      return []
    },

    async listPiochas() {
      return []
    },

    async savePiocha() {
      throw new Error('Not seeded in memory provider')
    },

    async getStats(params) {
      const state = getState()
      const pendingOrders = state.productionOrders.filter(
        (o) => o.tenantId === params.tenantId && o.status === 'pending'
      )
      return {
        pendingOrdersCount: pendingOrders.length,
        pendingPairsTotal: pendingOrders.reduce((s, o) => s + o.totalPairs, 0),
        activeSchedulesCount: state.productionSchedules.filter(
          (s) => s.tenantId === params.tenantId
        ).length,
        workOrdersCount: 0,
        scheduledPairsThisWeek: 0,
        totalCardsActive: state.productionCards.filter((c) => c.tenantId === params.tenantId)
          .length,
        cardsCompletedCount: 0,
        lowStockMaterialsCount: state.productionMaterials.filter(
          (m) => m.tenantId === params.tenantId && m.isLowStock
        ).length,
        shortageMaterialsCount: 0,
        byStage: emptyByStage()
      }
    },

    async getAnalytics() {
      return {
        period: { label: 'Todo' },
        summary: {
          totalCards: 0,
          totalPairs: 0,
          totalLotes: 0,
          uniqueModels: 0,
          uniqueCustomers: 0,
          completedCards: 0,
          inProgressCards: 0,
          scheduledCards: 0,
          completionRatePercent: 0
        },
        byStage: [],
        weeklyVolume: [],
        topModels: [],
        topCustomers: [],
        byMaterialCorte: [],
        sizeCurve: []
      }
    }
  }
}
